// RAJD LEGENDY (game/legendRun.js) on screen: the beaten defenders' poses (they close him down, miss, fall
// over), their Lego legs popping off at the moment they hit the turf (the foulCam.js parts: connector pin,
// sock, boot, cleats) and tumbling on the grass, turf bricks, the word over each trick ("Siatka!") and the
// sounds. Shared by the offline super shot (game/superShot.js) and the online film (net/onlineCinematics.js):
// both hand it the plan and their own clock (real s from the start of the run) every frame.
//
// The legs stay on the grass through the shot, the goal and the net shot; reattach() (the camera hands
// back) zips them back into their sockets, clear() (the kickoff / a cancel) puts everybody back at once.
import * as THREE from 'three';
import { applyKlocuchPose } from './klocuchFigure.js';
import { buildDetachedLeg, defaultPartColors } from '../game/foulCam.js';
import { PITCH } from '../game/constants.js';
import { RAJD, legendRunFrame, legendRunDefPose, storyAt } from '../game/legendRun.js';

const GRAVITY = 18.5;
const RESTITUTION = 0.42;
const FRICTION = 0.74;
const SNAP_SEC = 0.42; // real s: the legs back into their sockets
const GOLD = new THREE.Color('#ffd76a');
const UP = new THREE.Vector3(0, 1, 0);
const TURF = ['#2f7d32', '#3f9a3a', '#276b2a', '#4f8f3a', '#f4f6f9'];
// channels the old poses wrote into the legacy fields (the animator continues from them when we let go)
const LEGACY = [
  ['legL', 'curLegL'], ['legR', 'curLegR'], ['armL', 'curArmL'], ['armR', 'curArmR'], ['sprL', 'curArmSpreadL'],
  ['sprR', 'curArmSpreadR'], ['lift', 'curBodyY'], ['pitch', 'curBodyPitch'], ['roll', 'curBodyRoll'],
];

/** Writes a full Klocuch pose (legendRun.js channels) on a player visual. */
export function applyRajdPose(v, o) {
  if (!v?.nodes?.legL) return;
  applyKlocuchPose(v.nodes, o);
  for (const [k, f] of LEGACY) v[f] = o[k];
  v.curTwist = o.twist || 0;
  v.bodyPivot.rotation.x = o.pitch;
  v.bodyPivot.rotation.z = o.roll;
  v.bodyPivot.rotation.y = 0;
  v.bodyPivot.position.y = o.lift;
}

export class LegendRunFx {
  /** fx = the SuperShotFx (rings, turf bricks), sfx = SuperShotAudio, audio = the match audio. */
  constructor({ world, fx, sfx = null, audio = null }) {
    this.world = world;
    this.fx = fx;
    this.sfx = sfx;
    this.audio = audio;
    this.plan = null;
    this.t = 0;
    this.time = 0;
    this.frame = null;
    this.entries = [];
    this.limbs = [];
    this.snapT = -1;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._c = new THREE.Color();
  }

  get active() {
    return Boolean(this.plan);
  }

  /**
   * getVisual(id) -> the LegoPlayerVisual of a defender (null: not on screen, skipped); pinTo(id) -> {x, z}
   * where to stand him instead of the plan's spot (online: the interpolated snapshot, in step with the ball).
   */
  start(plan, getVisual, { pinTo = null } = {}) {
    this.clear();
    this.plan = plan;
    this.pinTo = pinTo;
    this.t = 0;
    this.time = 0;
    this.snapT = -1;
    this.frame = legendRunFrame(plan, 0);
    this.entries = plan.defs.map((d) => {
      const v = getVisual(d.id) || null;
      const e = { d, v, fn: null, worded: false, popped: false, shocked: false, root: v?.root?.visible };
      if (v) {
        if (v.root) v.root.visible = true;
        e.fn = (vv) => this._poseDef(e, vv);
        v.poseOverride = e.fn;
      }
      return e;
    });
  }

  /** One frame: t = real s from the start of the run, dt = real s since the last frame. */
  update(t, dt) {
    const plan = this.plan;
    if (!plan) return;
    const d = Math.max(0, Math.min(dt || 0, 0.1));
    this.time += d;
    const tau0 = storyAt(plan, this.t);
    this.t = Math.max(this.t, t);
    const tau = storyAt(plan, this.t);
    // the legs fly on the story clock (slow round the beats); after the run they just settle
    const step = this.t < plan.runEnd ? Math.max(0, tau - tau0) : d * 0.5;
    this.frame = legendRunFrame(plan, Math.min(this.t, plan.runEnd));
    for (const e of this.entries) {
      const def = e.d;
      if (!e.shocked && this.t >= def.t - 0.5) {
        e.shocked = true;
        e.v?.triggerExpression?.('shock', 2);
      }
      if (!e.worded && this.t >= def.tWord) {
        e.worded = true;
        this._beat(e);
      }
      if (!e.popped && this.t >= def.tPop) {
        e.popped = true;
        this._pop(e);
      }
    }
    if (this.snapT >= 0) {
      this.snapT += d;
      const k = Math.min(1, this.snapT / SNAP_SEC);
      this._snapLimbs(k * k * (3 - 2 * k));
      if (k >= 1) this._restoreLimbs();
    } else {
      this._stepLimbs(step);
    }
  }

  /**
   * The run's camera at pos looking at look: defenders that are not in this set-up (keep: their indices) and
   * stand right in front of the lens step out of the picture.
   */
  occlude(pos, look, keep = []) {
    const fr = this.frame;
    const vx = look.x - pos.x;
    const vz = look.z - pos.z;
    const vl = Math.hypot(vx, vz) || 1;
    for (const e of this.entries) {
      const v = e.v;
      const me = fr?.defs?.[e.d.i];
      if (!v?.root || !me) continue;
      const dx = me.x - pos.x;
      const dz = me.z - pos.z;
      const along = (dx * vx + dz * vz) / vl;
      const across = Math.abs((dx * -vz + dz * vx) / vl);
      // the shot's own defenders stay, unless a whip drags the lens right through one
      const hide = keep.includes(e.d.i)
        ? along > -0.6 && along < 1.6 && across < 0.9
        : along > -1 && along < 5 && across < 1.3 + along * 0.3;
      v.root.visible = !hide;
    }
  }

  /** Everybody back in the picture (the strike: the freeze-frame cameras hide their own). */
  unocclude() {
    for (const e of this.entries) if (e.v?.root) e.v.root.visible = true;
  }

  /** The camera hands back: the legs zip back into their sockets, the defenders are free again. */
  reattach() {
    if (!this.plan) return;
    this._releasePoses();
    if (this.limbs.length) this.snapT = 0;
    else this.plan = null;
  }

  /** Everything back at once (kickoff, cancel). */
  clear() {
    this._releasePoses();
    this._restoreLimbs();
    this.snapT = -1;
    this.plan = null;
  }

  // ---------------------------------------------------------------------------
  /** The trick: the word over it, a gold ring at his boots, the whoosh, the crowd's "ooh". */
  _beat(e) {
    const fr = this.frame;
    const sh = fr?.shooter;
    if (!sh) return;
    this.world.brickFx?._pop?.(RAJD.words[e.d.kind] || 'Ole!', sh.x, 2.35, sh.z, 'red');
    this.fx?.ring?.(this._v.set(sh.x, 0.06, sh.z), UP, { from: 0.3, to: 3.6, dur: 0.6, color: GOLD });
    this.fx?.shake?.(0.12);
    this.sfx?.whoosh?.(0.55, { from: 700, to: 2600, vol: 0.14 });
    this.audio?.playKick?.(0.3);
    this.audio?.playOoh?.();
  }

  /** He hits the turf: his leg(s) pop off and fly, bricks out of the grass, the plastic crunch. */
  _pop(e) {
    const v = e.v;
    const fr = this.frame;
    const sh = fr?.shooter;
    const me = fr?.defs?.[e.d.i];
    const parent = this.world.matchGroup || this.world.scene;
    const x = me?.x ?? sh?.x ?? 0;
    const z = me?.z ?? sh?.z ?? 0;
    v?.triggerExpression?.('wince', 30);
    // turf bricks where he lands
    for (let i = 0; i < 14; i++) {
      const p = this._v.set(x + (Math.random() - 0.5) * 1.2, 0.1, z + (Math.random() - 0.5) * 1.2);
      const vel = this._v2.set((Math.random() - 0.5) * 4, 2.5 + Math.random() * 3.5, (Math.random() - 0.5) * 4);
      this._c.set(TURF[i % TURF.length]);
      this.fx?.turf?.spawn(p, vel, 0.07 + Math.random() * 0.08, this._c, { life: 2.4 + Math.random(), spin: 16 });
    }
    this.fx?.ring?.(this._v.set(x, 0.05, z), UP, { from: 0.2, to: 2.6, dur: 0.5, color: GOLD });
    this.fx?.shake?.(0.22);
    this.sfx?.crunch?.();
    this.audio?.playBrickCrunch?.(0.7);
    if (!v?.nodes || !parent) return;
    v.root?.updateMatrixWorld?.(true);
    const colors = defaultPartColors(v, v.team);
    const keys = e.d.legs >= 2 ? ['legL', 'legR'] : [e.d.leg || 'legR'];
    // away from where he was beaten, up the pitch
    const ax = sh ? x - sh.x : 1;
    const az = sh ? z - sh.z : 0;
    const al = Math.hypot(ax, az) || 1;
    keys.forEach((key, idx) => {
      const node = v.nodes[key];
      if (!node || !node.visible) return;
      const built = buildDetachedLeg(colors);
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      node.getWorldPosition(pos);
      node.getWorldQuaternion(quat);
      pos.y = Math.max(0.35, pos.y - 0.3);
      built.group.position.copy(pos);
      built.group.quaternion.copy(quat);
      parent.add(built.group);
      node.visible = false;
      const side = idx === 0 ? 1 : -1;
      const vel = new THREE.Vector3(
        (ax / al) * (2.4 + Math.random() * 1.6) + -az / al * side * (1.2 + Math.random()),
        5.2 + Math.random() * 2.2,
        (az / al) * (2.4 + Math.random() * 1.6) + ax / al * side * (1.2 + Math.random())
      );
      const spin = new THREE.Vector3(
        (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 6),
        (Math.random() - 0.5) * 10,
        (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 6)
      );
      this.limbs.push({ node, mesh: built.group, mats: built.mats, radius: built.radius, pos, vel, spin, bounced: 0, from: null, fromQ: null });
    });
  }

  _stepLimbs(dt) {
    if (dt <= 0) return;
    const maxX = PITCH.HALF_LENGTH + 2.5;
    const maxZ = PITCH.HALF_WIDTH + 2.5;
    for (const l of this.limbs) {
      l.vel.y -= GRAVITY * dt;
      l.pos.addScaledVector(l.vel, dt);
      if (Math.abs(l.pos.x) > maxX) {
        l.pos.x = Math.sign(l.pos.x) * maxX;
        l.vel.x *= -0.5;
      }
      if (Math.abs(l.pos.z) > maxZ) {
        l.pos.z = Math.sign(l.pos.z) * maxZ;
        l.vel.z *= -0.5;
      }
      if (l.pos.y < l.radius) {
        l.pos.y = l.radius;
        if (l.vel.y < -1.1) {
          l.vel.y = -l.vel.y * RESTITUTION;
          l.vel.x *= FRICTION;
          l.vel.z *= FRICTION;
          l.spin.multiplyScalar(0.7);
          if (l.bounced === 0) {
            for (let i = 0; i < 6; i++) {
              const p = this._v.set(l.pos.x, 0.1, l.pos.z);
              const vel = this._v2.set((Math.random() - 0.5) * 3, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 3);
              this._c.set(TURF[i % TURF.length]);
              this.fx?.turf?.spawn(p, vel, 0.06 + Math.random() * 0.05, this._c, { life: 1.6, spin: 14 });
            }
            this.audio?.playBrickCrunch?.(0.3);
          }
          l.bounced++;
        } else {
          l.vel.y = 0;
          const f = Math.exp(-6 * dt);
          l.vel.x *= f;
          l.vel.z *= f;
          l.spin.multiplyScalar(f);
        }
      }
      l.mesh.position.copy(l.pos);
      l.mesh.rotation.x += l.spin.x * dt;
      l.mesh.rotation.y += l.spin.y * dt;
      l.mesh.rotation.z += l.spin.z * dt;
    }
  }

  _snapLimbs(k) {
    for (const l of this.limbs) {
      if (!l.from) {
        l.from = l.mesh.position.clone();
        l.fromQ = l.mesh.quaternion.clone();
      }
      l.node.getWorldPosition(this._v);
      l.node.getWorldQuaternion(this._q);
      this._v.y = Math.max(0.3, this._v.y - 0.3);
      l.mesh.position.lerpVectors(l.from, this._v, k);
      l.mesh.position.y += Math.sin(k * Math.PI) * 0.6;
      l.mesh.quaternion.slerpQuaternions(l.fromQ, this._q, k);
    }
  }

  _restoreLimbs() {
    for (const l of this.limbs) {
      if (l.node) l.node.visible = true;
      l.mesh?.parent?.remove(l.mesh);
      for (const m of l.mats) m?.dispose?.();
    }
    this.limbs = [];
    if (this.snapT >= 0) {
      this.snapT = -1;
      this.plan = null;
    }
  }

  _releasePoses() {
    for (const e of this.entries) {
      const v = e.v;
      if (!v) continue;
      if (v.poseOverride === e.fn) v.poseOverride = null;
      if (v.bodyPivot) {
        v.bodyPivot.rotation.set(0, 0, 0);
        v.bodyPivot.position.y = 0;
      }
    }
    this.entries = [];
  }

  /** A defender's poseOverride: where the plan puts him, facing, limbs. */
  _poseDef(e, v) {
    const plan = this.plan;
    const me = this.frame?.defs?.[e.d.i];
    if (!plan || !me) return;
    // pin the root (the renderer's smoothing runs in slow motion)
    const at = this.pinTo?.(e.d.id);
    v.root.position.set(at?.x ?? me.x, 0, at?.z ?? me.z);
    const yaw = Math.atan2(me.face.x, me.face.z);
    v.curYaw = yaw;
    v.yawGroup.rotation.y = yaw;
    applyRajdPose(v, legendRunDefPose(plan, e.d.i, this.t, me.face, this.time));
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.teamRingMesh) v.teamRingMesh.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }
}
