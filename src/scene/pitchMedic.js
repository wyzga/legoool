// KLOCKOWY MEDYK Z LODOWYM SPRAYEM: after a foul with a card, or one that popped a LEGO limb off the fouled
// player (game/foulCam.js), a small brick physio runs on from the nearest touchline: the club's red vest, a
// white bag with a red cross in his left mitten, a blue freeze can in the right. He kneels by the man on the
// grass, sprays a short white-blue mist at him with a frosty "psssst!" (audio.playMedicSpray on the Efekty
// slider, wired in main.js through world.onMedicSpray) and exactly then the limb snaps back into its socket
// (foulCam.snapBack) and the player gets up (playerMesh.holdFall(false)); the physio jogs back off.
//
// Presentation only, 100 % client side, offline and online alike: it reads the match snapshot and the events
// that reach world.handleBrickFxEvent, never the physics or the network. Built like the assistant referees
// (assistantReferees.js: PlayerMeshFactory figure, wrapped world.spawnMatchTeams / syncState /
// handleBrickFxEvent / dispose). Skipped on the weakest devices (perfTier.js LOW_END / software GPU): foulCam
// then puts the limb back by itself. Cleared on a new match, a new half, a goal, the menu and in replays.
//
// attachPitchMedic({ world, roster }) -> world.pitchMedic = { summon(info) -> bool, clear(), medic }.
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { isLowEnd, isSoftwareGpu } from './perfTier.js';
import { refreshKlocuchSkin } from './klocuchFigure.js';
import { t } from '../i18n.js';
import { eraOfWorld, medicStyle, showsMedic } from '../game/retroEra.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export const MEDIC_TUNING = Object.freeze({
  OUT: 2.4, // he waits / comes on this far outside the touchline
  RUN: 7.4, // m/s running on (match time: a slow-motion close-up slows him too)
  ACCEL: 14,
  BESIDE: 0.85, // kneels this far from the player, on the touchline's side
  ARRIVE: 0.3,
  KNEEL_SEC: 0.3, // down on one knee...
  SPRAY_AT: 0.32, // ...the spray starts (the limb snaps back, he gets up)...
  SPRAY_SEC: 0.75, // ...and hisses this long...
  UP_SEC: 1.45, // ...then he stands up and jogs off
  JOG: 4.6,
  IN_MAX_SEC: 6, // never got there (the man walked off, a restart): he gives up, the limb snaps back
  YAW_RATE: 10,
  // the mist: white-blue brick flecks out of the can at the man
  MIST_MAX: 56,
  MIST_PER_SEC: 70,
  MIST_SPEED: 2.6,
  MIST_SPREAD: 0.55,
  MIST_LIFE: 0.55,
  MIST_SIZE: 0.05,
});
const T = MEDIC_TUNING;

// kneeling on one knee beside him, the can out at arm's length (PlayerVisual channels, as refereeVisual.js)
const TREAT_POSE = { pitch: 0.34, lean: 0.26, legL: -1.05, kneeL: 1.25, footL: -0.25, legR: -0.2, kneeR: 1.65, footR: -0.75, lift: -0.2, armR: -1.3, sprR: 0.06, elbR: 0.3, armL: -0.15, sprL: 0.22, elbL: 0.55, nod: 0.34 };
const VEST = 0xc8102e;
const SHORTS = 0x0a1f44;
const MIST_COLORS = [0xffffff, 0xeaf6ff, 0xbfe3ff, 0x8fcaff];
// MECZE Z KRONIKI (retroEra.js medicStyle 'sponge'): the trainer of the day - a long white coat over dark trousers,
// a tin bucket in the left hand and the "magic sponge" in the right; water drips and splashes instead of the mist
const SPONGE = Object.freeze({ coat: 0xf1eee6, trousers: 0x2a2a2d, bucket: 0x8f979e, water: 0x6f8f9f, sponge: 0xe2bd4a });
const WATER_COLORS = [0xe8f4fa, 0xcde5f0, 0xa8cfe0, 0xf6fbfd];
const WATER_GRAVITY = 7.5; // the drops fall (the spray's cold puff floats: 1.2)

/** A face for the physio: a roster player in neither squad (not the linesmen's picks). */
export function medicData(roster = [], red = [], blue = []) {
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const base = pool[Math.floor(pool.length * 0.5)] || roster?.[2] || {};
  return { ...base, kitVariant: undefined, display: t('Fizjoterapeuta'), surname: '', num: '', hairStyle: base.hairStyle };
}

/** Where he comes on for a man at (x, z): the nearest touchline, level with him. */
export function medicEntry(x, z) {
  const side = z < 0 ? -1 : 1;
  return { x: clamp(x, -PITCH.HALF_LENGTH + 1, PITCH.HALF_LENGTH - 1), z: side * (PITCH.HALF_WIDTH + T.OUT), side };
}

/** Whether this device shows him at all (the weakest tier does without). */
export function medicAllowed() {
  return !isLowEnd() && !isSoftwareGpu();
}

function dressMedic(visual, { vestHex = VEST, shortsHex = SHORTS } = {}) {
  const head = visual.nodes?.head;
  let skinMat = null;
  visual.nodes?.handR?.traverse((c) => {
    if (!skinMat && c.isMesh) skinMat = c.material;
  });
  const vest = new THREE.MeshStandardMaterial({ color: vestHex, roughness: 0.55, metalness: 0.02 });
  const shorts = new THREE.MeshStandardMaterial({ color: shortsHex, roughness: 0.4, metalness: 0.02 });
  visual.ownedMaterials?.push(vest, shorts);
  const legNodes = [visual.nodes?.legL, visual.nodes?.legR].filter(Boolean);
  const under = (node, anc) => {
    for (let p = node; p; p = p.parent) if (p === anc) return true;
    return false;
  };
  visual.root.traverse((c) => {
    if (!c.isMesh || c.isSkinnedMesh || c === visual.shadowMesh) return;
    if (head && under(c, head)) return;
    if (visual.modelAlign && !under(c, visual.modelAlign)) return;
    if (c.material === skinMat) return;
    if (/^(Boot|Sole)/.test(c.name)) return;
    const isLeg = /^Hips/.test(c.name) || legNodes.some((n) => under(c, n));
    c.material = isLeg ? shorts : vest;
  });
  // the figure's skinned meshes are rebuilt from its parts (as dressReferee)
  refreshKlocuchSkin(visual.modelAlign || visual.root);
  if (visual.nodes?.polo) visual.nodes.polo.visible = false;
}

export class PitchMedic {
  constructor(factory, playerData, { shadows = true, style = 'spray' } = {}) {
    const v = factory.createPlayerVisual({ id: 'pitch_medic', team: 'red', slot: 4, isGK: false, playerData });
    this.style = style === 'sponge' ? 'sponge' : 'spray';
    const sponge = this.style === 'sponge';
    try {
      dressMedic(v, sponge ? { vestHex: SPONGE.coat, shortsHex: SPONGE.trousers } : undefined);
    } catch {
      // the club kit then: still reads as one of ours
    }
    v.official = true;
    for (const k of ['controlRingGroup', 'passRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[k]) v[k].visible = false;
    if (!shadows) v.root.traverse((c) => c.isMesh && c !== v.shadowMesh && (c.castShadow = false));
    this.visual = v;
    this.root = v.root;
    this.root.name = 'PitchMedic';
    this.root.visible = false;

    // the white bag with the red cross (left mitten) and the blue freeze can (right)
    this._geos = [new THREE.BoxGeometry(0.38, 0.27, 0.17), new THREE.BoxGeometry(0.03, 0.17, 0.05), new THREE.BoxGeometry(0.03, 0.05, 0.17), new THREE.CylinderGeometry(0.065, 0.065, 0.22, 12), new THREE.CylinderGeometry(0.03, 0.038, 0.05, 8)];
    this._mats = [
      new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0xd9102e, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0x1f6fe0, roughness: 0.3, metalness: 0.25, emissive: 0x0a3a8a, emissiveIntensity: 0.25 }),
      new THREE.MeshStandardMaterial({ color: 0xdfe8f2, roughness: 0.4, metalness: 0.3 }),
    ];
    const [boxG, vG, hG, canG, nozG] = this._geos;
    const [white, red, blue, steel] = this._mats;
    this.bag = new THREE.Group();
    this.bag.name = 'MedicBag';
    this.bag.add(new THREE.Mesh(boxG, white));
    for (const s of [-1, 1]) {
      // the cross on both faces of the bag (across its thin x side)
      const v1 = new THREE.Mesh(vG, red);
      const h1 = new THREE.Mesh(hG, red);
      v1.position.x = s * 0.19;
      h1.position.x = s * 0.19;
      h1.scale.set(1, 1, 0.8);
      v1.scale.set(1, 1, 1);
      this.bag.add(v1, h1);
    }
    this.bag.rotation.y = Math.PI / 2;
    this.bag.position.set(0, -0.3, 0);
    v.nodes?.handL?.add(this.bag);
    this.can = new THREE.Group();
    this.can.name = 'MedicFreezeCan';
    const body = new THREE.Mesh(canG, blue);
    const noz = new THREE.Mesh(nozG, steel);
    noz.position.y = -0.135;
    this.can.add(body, noz);
    this.can.position.set(0, -0.24, 0.03);
    v.nodes?.handR?.add(this.can);
    if (sponge) this._periodKit(v);
    for (const g of [this.bag, this.can]) g.traverse((c) => c.isMesh && (c.castShadow = shadows));

    // the mist (InstancedMesh of tiny flecks, coloured per instance)
    this.mistGeo = new THREE.BoxGeometry(T.MIST_SIZE, T.MIST_SIZE, T.MIST_SIZE);
    this.mistMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    this.mist = new THREE.InstancedMesh(this.mistGeo, this.mistMat, T.MIST_MAX);
    this.mist.name = 'MedicMist';
    this.mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mist.frustumCulled = false;
    this.mist.count = 0;
    const col = new THREE.Color();
    const flecks = sponge ? WATER_COLORS : MIST_COLORS;
    for (let i = 0; i < T.MIST_MAX; i++) this.mist.setColorAt(i, col.setHex(flecks[i % flecks.length]));
    if (this.mist.instanceColor) this.mist.instanceColor.needsUpdate = true;
    this._fl = Array.from({ length: T.MIST_MAX }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s: 1 }));
    this._flN = 0;
    this._emitAcc = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._v = new THREE.Vector3();

    this.gesture = { pose: {}, w: 0 };
    v.gesture = this.gesture;
    this.state = {
      id: 'PitchMedic',
      team: 'ref',
      pos: { x: 0, y: 0, z: PITCH.HALF_WIDTH + T.OUT },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      speed: 0,
      animState: 'idle',
      isControlled: false,
      hasBall: false,
      isPassTarget: false,
    };
    this.job = null; // { victimId, entry, stage: 'in' | 'treat' | 'out', t, sprayed, reason }
    this.onSpray = null; // (victimId) => void: the hiss, the limb back (world.onMedicSpray, main.js)
    this.getVisual = null; // (id) => LegoPlayerVisual
  }

  /** 'sponge': the bag and the freeze can swapped for a tin bucket and a sponge (the same hands, the same poses). */
  _periodKit(v) {
    for (const g of [this.bag, this.can]) g.parent?.remove(g);
    const geos = [new THREE.CylinderGeometry(0.15, 0.115, 0.24, 14, 1, true), new THREE.CircleGeometry(0.135, 14), new THREE.TorusGeometry(0.15, 0.008, 4, 16, Math.PI), new THREE.BoxGeometry(0.13, 0.075, 0.1)];
    const mats = [
      new THREE.MeshStandardMaterial({ color: SPONGE.bucket, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: SPONGE.water, roughness: 0.15, metalness: 0.1 }),
      new THREE.MeshStandardMaterial({ color: SPONGE.sponge, roughness: 0.95, metalness: 0 }),
    ];
    this._geos.push(...geos);
    this._mats.push(...mats);
    const [wallG, waterG, handleG, spongeG] = geos;
    const [tin, water, yellow] = mats;
    this.bag = new THREE.Group();
    this.bag.name = 'MedicBucket';
    const wall = new THREE.Mesh(wallG, tin);
    const bottom = new THREE.Mesh(waterG, tin);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = -0.12;
    bottom.scale.setScalar(0.85);
    const surface = new THREE.Mesh(waterG, water);
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.05;
    surface.scale.setScalar(0.95);
    const handle = new THREE.Mesh(handleG, tin); // the wire handle in the mitten, the bucket hanging under it
    handle.position.y = 0.12;
    this.bag.add(wall, bottom, surface, handle);
    this.bag.position.set(0, -0.36, 0);
    v.nodes?.handL?.add(this.bag);
    this.can = new THREE.Group();
    this.can.name = 'MedicSponge';
    this.can.add(new THREE.Mesh(spongeG, yellow));
    this.can.position.set(0, -0.2, 0.04);
    v.nodes?.handR?.add(this.can);
  }

  get active() {
    return Boolean(this.job);
  }

  /** On for victimId (standing at x, z now). False when busy with someone else. */
  summon({ victimId, x, z, reason = 'card' } = {}) {
    if (victimId == null || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (this.job) return this.job.victimId === victimId && this.job.stage !== 'out';
    const entry = medicEntry(x, z);
    const s = this.state;
    s.pos.x = entry.x;
    s.pos.z = entry.z;
    s.vel.x = 0;
    s.vel.z = 0;
    s.yaw = entry.side > 0 ? Math.PI : 0;
    this.visual.hasSynced = false;
    this.job = { victimId, entry, stage: 'in', t: 0, sprayed: false, reason };
    this.getVisual?.(victimId)?.holdFall?.(true);
    return true;
  }

  /** The spray (or giving up / cleared: silent): the man gets up, his limb goes back (once). */
  _release(silent = false) {
    const j = this.job;
    if (!j || j.sprayed) return;
    j.sprayed = true;
    this.getVisual?.(j.victimId)?.holdFall?.(false);
    try {
      this.onSpray?.(j.victimId, silent ? 'clear' : j.reason);
    } catch {
      // cosmetic
    }
  }

  /** Off at once (a new half, a goal, the menu, a replay): whatever he was doing, the man is whole again. */
  clear() {
    if (this.job) this._release(true);
    this.job = null;
    this.gesture.w = 0;
    for (const k in this.gesture.pose) delete this.gesture.pose[k];
    this.root.visible = false;
    this._flN = 0;
    this.mist.count = 0;
  }

  sync(match, step, { elapsed = 0 } = {}) {
    const j = this.job;
    if (!j) {
      if (this.root.visible) this.root.visible = false;
      this._stepMist(step);
      return;
    }
    const s = this.state;
    const victim = (match?.players || []).find((p) => p?.id === j.victimId) || null;
    const vVis = this.getVisual?.(j.victimId) || null;
    const vx = vVis?.root?.position.x ?? victim?.pos?.x;
    const vz = vVis?.root?.position.z ?? victim?.pos?.z;
    const gone = !victim || victim.hidden || victim.sentOff || !Number.isFinite(vx) || !Number.isFinite(vz);
    j.t += step;

    let tx = j.entry.x;
    let tz = j.entry.z;
    let cap = T.JOG;
    if (j.stage === 'in') {
      if (gone || j.t > T.IN_MAX_SEC) {
        this._release(true);
        j.stage = 'out';
        j.t = 0;
      } else {
        // kneel beside him on the touchline's side
        tx = vx;
        tz = vz + j.entry.side * T.BESIDE;
        cap = T.RUN;
        if (Math.hypot(tx - s.pos.x, tz - s.pos.z) < T.ARRIVE) {
          j.stage = 'treat';
          j.t = 0;
        }
      }
    }
    if (j.stage === 'treat') {
      tx = s.pos.x;
      tz = s.pos.z;
      if (!j.sprayed && j.t >= T.SPRAY_AT) this._release();
      if (j.t >= T.UP_SEC) {
        j.stage = 'out';
        j.t = 0;
      }
    }
    if (j.stage === 'out' && Math.hypot(j.entry.x - s.pos.x, j.entry.z - s.pos.z) < 0.5) {
      this.job = null;
      this.root.visible = false;
      this.gesture.w = 0;
      this._stepMist(step);
      return;
    }

    // run there (eased in, capped)
    const dx = tx - s.pos.x;
    const dz = tz - s.pos.z;
    const d = Math.hypot(dx, dz);
    const sp = j.stage === 'treat' ? 0 : Math.min(cap, d * 3);
    const k = Math.min(1, T.ACCEL * step / Math.max(cap, 1));
    s.vel.x += ((d > 1e-3 ? (dx / d) * sp : 0) - s.vel.x) * Math.max(k, 1 - Math.exp(-8 * step));
    s.vel.z += ((d > 1e-3 ? (dz / d) * sp : 0) - s.vel.z) * Math.max(k, 1 - Math.exp(-8 * step));
    if (j.stage === 'treat') {
      s.vel.x = 0;
      s.vel.z = 0;
    }
    s.pos.x += s.vel.x * step;
    s.pos.z += s.vel.z * step;
    s.speed = Math.hypot(s.vel.x, s.vel.z);
    s.animState = s.speed > 0.45 ? 'run' : 'idle';

    // facing: where he runs; kneeling: the man
    let yawT = s.speed > 0.4 ? Math.atan2(s.vel.x, s.vel.z) : s.yaw;
    if (j.stage === 'treat' && !gone) yawT = Math.atan2(vx - s.pos.x, vz - s.pos.z);
    const dy = wrapAngle(yawT - s.yaw);
    s.yaw = wrapAngle(s.yaw + dy * (1 - Math.exp(-T.YAW_RATE * step)));

    // the kneel / spray pose
    const g = this.gesture;
    if (j.stage === 'treat') {
      Object.assign(g.pose, TREAT_POSE);
      g.pose.armR = TREAT_POSE.armR + Math.sin(j.t * 9) * 0.06 * (j.sprayed ? 1 : 0);
      g.w = smooth(0, T.KNEEL_SEC, j.t) * (1 - smooth(T.UP_SEC - 0.25, T.UP_SEC, j.t));
    } else {
      g.w = Math.max(0, g.w - step * 5);
    }

    this.visual.sync(s, step, { ballPos: match?.ball?.pos || null, elapsed, match, yawConvention: 'z_forward' });
    const v = this.visual;
    for (const key of ['controlRingGroup', 'passRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[key]) v[key].visible = false;
    this.root.visible = true;

    // the mist while he sprays
    const spraying = j.stage === 'treat' && j.sprayed && j.t < T.SPRAY_AT + T.SPRAY_SEC;
    if (spraying && !gone && step > 0) {
      this._emitAcc += step * T.MIST_PER_SEC;
      this.can.updateWorldMatrix(true, false);
      this.can.getWorldPosition(this._v);
      while (this._emitAcc >= 1) {
        this._emitAcc -= 1;
        this._spawnMist(this._v.x, Math.max(0.15, this._v.y - 0.08), this._v.z, vx, 0.35, vz);
      }
    }
    this._stepMist(step);
  }

  _spawnMist(x, y, z, tx, ty, tz) {
    if (this._flN >= T.MIST_MAX) return;
    const f = this._fl[this._flN++];
    let dx = tx - x;
    let dy = ty - y;
    let dz = tz - z;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const sp = T.MIST_SPEED * (0.7 + Math.random() * 0.6);
    const sr = T.MIST_SPREAD;
    f.x = x;
    f.y = y;
    f.z = z;
    f.vx = dx * sp + (Math.random() - 0.5) * sr * 2;
    f.vy = dy * sp + (Math.random() - 0.3) * sr;
    f.vz = dz * sp + (Math.random() - 0.5) * sr * 2;
    f.age = 0;
    f.life = T.MIST_LIFE * (0.7 + Math.random() * 0.6);
    f.s = 0.7 + Math.random() * 0.8;
  }

  _stepMist(step) {
    if (!this._flN) {
      if (this.mist.count) this.mist.count = 0;
      return;
    }
    let w = 0;
    for (let i = 0; i < this._flN; i++) {
      const f = this._fl[i];
      f.age += step;
      if (f.age >= f.life) continue;
      // a cold puff: slows fast, drifts down a little (the sponge's water: drops falling to the grass)
      const water = this.style === 'sponge';
      const drag = Math.exp((water ? -1.2 : -3.2) * step);
      f.vx *= drag;
      f.vy = f.vy * drag - (water ? WATER_GRAVITY : 1.2) * step;
      f.vz *= drag;
      f.x += f.vx * step;
      f.y = Math.max(0.02, f.y + f.vy * step);
      f.z += f.vz * step;
      if (w !== i) {
        const o = this._fl[w];
        this._fl[w] = f;
        this._fl[i] = o;
      }
      const u = f.age / f.life;
      const k = water ? f.s * 0.75 * (1 - smooth(0.7, 1, u)) : f.s * (0.6 + 1.6 * u) * (1 - smooth(0.55, 1, u)); // puffs out, then fades (a drop just falls)
      this._p.set(f.x, f.y, f.z);
      this._s.set(k, k, k);
      this._q.identity();
      this._m.compose(this._p, this._q, this._s);
      this.mist.setMatrixAt(w, this._m);
      w++;
    }
    this._flN = w;
    this.mist.count = w;
    this.mist.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.clear();
    this.root.parent?.remove(this.root);
    this.mist.parent?.remove(this.mist);
    this.bag.parent?.remove(this.bag);
    this.can.parent?.remove(this.can);
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
    this.mist.dispose?.();
    this.visual.dispose();
  }
}

/** A match event -> the physio (a card foul calls him; a new half / goal / full time sends him off). */
export function medicEvent(evt, api) {
  if (!evt?.type || !api) return;
  switch (evt.type) {
    case 'foul':
      // PRZYWILEJ KORZYŚCI brought back: the knock was seconds ago, the man is up and running
      if (evt.advantageBack || (evt.booking !== 'yellow' && evt.booking !== 'red')) break;
      api.summon({ victimId: evt.victimId, x: evt.pos?.x, z: evt.pos?.z, reason: 'card' });
      break;
    case 'goal':
    case 'kickoff':
    case 'second_half':
    case 'halftime':
    case 'fulltime':
      api.clear();
      break;
    default:
      break;
  }
}

/** Hooks the physio into the world (see the header); returns world.pitchMedic. */
export function attachPitchMedic({ world, roster = [] } = {}) {
  if (!world) return null;
  let medic = null;
  // off the scene now; freed once the world's shader warm-up is done (world._disposeVisual, as its minifigs)
  const clear = (now = false) => {
    const m = medic;
    medic = null;
    if (!m) return;
    m.clear();
    m.root.parent?.remove(m.root);
    m.mist.parent?.remove(m.mist);
    if (!now && typeof world._disposeVisual === 'function') world._disposeVisual(m);
    else m.dispose();
  };
  const api = {
    get medic() {
      return medic;
    },
    /** info: { victimId, x?, z?, reason }: true when he is on his way for that man. */
    summon(info = {}) {
      if (!medic || world.draftMode || world.noReferee || world.disposed || !showsMedic(eraOfWorld(world))) return false;
      let { x, z } = info;
      const vis = world.playerById?.get?.(info.victimId);
      if (vis?.root) {
        x = vis.root.position.x;
        z = vis.root.position.z;
      }
      return medic.summon({ ...info, x, z });
    },
    clear() {
      medic?.clear();
    },
  };

  const spawn = world.spawnMatchTeams;
  world.spawnMatchTeams = function medicSpawn(redSquad = [], blueSquad = [], ...rest) {
    const r = spawn.call(this, redSquad, blueSquad, ...rest);
    clear();
    try {
      if (this.playerFactory?.ready !== false && medicAllowed() && showsMedic(eraOfWorld(this))) {
        medic = new PitchMedic(this.playerFactory, medicData(roster, redSquad, blueSquad), { style: medicStyle(eraOfWorld(this)) });
        medic.getVisual = (id) => this.playerById?.get?.(id) || null;
        medic.onSpray = (id, reason) => this.onMedicSpray?.(id, reason);
        this.playersGroup.add(medic.root);
        (this.matchGroup || this.playersGroup).add(medic.mist);
      }
    } catch (err) {
      console.warn('[medic] mesh not built:', err);
      clear();
    }
    return r;
  };

  const setDraft = world.setDraftMode;
  if (typeof setDraft === 'function') {
    world.setDraftMode = function medicDraft(...args) {
      medic?.clear();
      return setDraft.apply(this, args);
    };
  }

  const sync = world.syncState;
  world.syncState = function medicSync(matchState, dt = 0.016, ...rest) {
    if (medic && !this.disposed) {
      if (!matchState || this.draftMode || matchState.phase === 'idle' || matchState.replay) {
        // a replay / the menu: no physio in the picture, the man whole again
        if (medic.active) medic.clear();
        medic.root.visible = false;
      } else if (!this.frozen) {
        const realStep = clamp(dt || 0.016, 0.001, 0.05);
        const ts = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0, 1) : 1;
        const step = Math.max(realStep * ts, 0.0001);
        medic.sync(matchState, step, { elapsed: this.elapsed });
        if (this.hideReferee && !medic.active) medic.root.visible = false;
      }
    }
    return sync.call(this, matchState, dt, ...rest);
  };

  const fx = world.handleBrickFxEvent;
  world.handleBrickFxEvent = function medicFx(evt, ...rest) {
    try {
      medicEvent(evt, api);
    } catch {
      // cosmetic
    }
    return fx.call(this, evt, ...rest);
  };

  const disp = world.dispose;
  world.dispose = function medicDispose(...args) {
    clear(true);
    return disp.call(this, ...args);
  };

  world.pitchMedic = api;
  try {
    if (new URLSearchParams(window.location.search).get('debug') === '1') window.__medic = api;
  } catch {
    // no window
  }
  return api;
}
