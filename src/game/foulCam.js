// Spectacular Foul Close-Up & LEGO Limb Pop-Off (FoulCam).
//
// When a foul happens:
//   - Hit-stop crunch + slow-motion low close-up camera orbiting the impact with DOF & shake;
//   - One or two LEGO limbs (leg or arm — weighted toward a leg!) pop cleanly off the fouled
//     player's rig (`bone.visible = false`, leveraging klocuchFigure's zero-bone collapse),
//     spawn as matching 3D LEGO parts complete with visible plastic connector pins, tumble &
//     bounce across the turf in slow motion, kick up turf bricks on impact, and magnetically
//     snap back into their sockets as the camera pulls back for the free kick / penalty.
//
// Works offline (full slow-mo + close-up camera + limb pop) and online (`camera: false, slowMo: false`:
// limb pop & bounce in real time without touching the server clock or camera).
//
// KLOCKOWY MEDYK (scene/pitchMedic.js): when onLimbsOff(info) says the physio is coming for the man, the limbs
// stay on the turf after the close-up (`held`, outside `active`, so the scuffle / restart carry on) until
// snapBack(victimId) at his spray, or MEDIC_HOLD_MAX_SEC at the latest; then they zip back as usual.

import * as THREE from 'three';
import { PITCH } from './constants.js';

export const FOUL_CAM_TUNING = Object.freeze({
  HIT_STOP_SEC: 0.085, // brief impact freeze on crunch (real s)
  HIT_STOP_SCALE: 0.05,
  SLOW_SEC: 1.15, // slow-motion close-up window (real s)
  SLOW_SCALE_START: 0.23,
  SLOW_SCALE_END: 0.36,
  OUT_SEC: 0.38, // camera pull-back + timeScale ramp back to 1.0 (real s)
  REATTACH_SEC: 0.24, // detached limbs zip back into their sockets during the final beat
  ONLINE_HOLD_SEC: 1.35, // limb flight duration when playing without slow-mo / camera (online)
  CAM_DIST: 4.65,
  CAM_DIST_OUT: 6.35,
  CAM_HEIGHT: 1.48,
  CAM_HEIGHT_END: 1.85,
  CAM_FOV: 34,
  CAM_FOV_OUT: 41,
  CAM_ORBIT_RAD: 0.38, // ~22 deg cinematic orbit during slow-mo
  CAM_ROLL: 0.052, // subtle Dutch tilt on impact
  LIMB_GRAVITY: 18.5,
  LIMB_BOUNCE_Y: 0.2,
  LIMB_RESTITUTION: 0.46,
  LIMB_FRICTION: 0.76,
  MEDIC_HOLD_MAX_SEC: 7, // the physio never sprayed: the limb goes back by itself after this (real s)
  MEDIC_SNAP_SEC: 0.3, // the snap back at his spray
});

const T = FOUL_CAM_TUNING;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a || 1), 0, 1);
  return k * k * (3 - 2 * k);
};

// Shared cached primitive geometries for detached LEGO limbs (disposed only if never needed; tiny memory footprint)
let SHARED_GEOS = null;
function getLimbGeos() {
  if (SHARED_GEOS) return SHARED_GEOS;
  SHARED_GEOS = {
    // Leg parts (total height ~0.95u, matching Klocuch 2.35u figure)
    hipStud: new THREE.CylinderGeometry(0.085, 0.085, 0.12, 12),
    thigh: new THREE.BoxGeometry(0.24, 0.34, 0.25),
    knee: new THREE.BoxGeometry(0.2, 0.13, 0.21),
    sock: new THREE.BoxGeometry(0.22, 0.3, 0.23),
    sockBand: new THREE.BoxGeometry(0.232, 0.06, 0.242),
    boot: new THREE.BoxGeometry(0.24, 0.16, 0.39),
    bootStripe: new THREE.BoxGeometry(0.252, 0.05, 0.22),
    sole: new THREE.BoxGeometry(0.246, 0.05, 0.4),
    cleat: new THREE.CylinderGeometry(0.028, 0.024, 0.04, 6),
    // Arm parts (total length ~0.82u)
    shoulderPin: new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10),
    sleeve: new THREE.BoxGeometry(0.22, 0.3, 0.22),
    forearm: new THREE.BoxGeometry(0.18, 0.28, 0.19),
    mitten: new THREE.BoxGeometry(0.18, 0.19, 0.22),
    thumb: new THREE.BoxGeometry(0.08, 0.1, 0.09),
  };
  return SHARED_GEOS;
}

function mkPlasticMat(hex, roughness = 0.28) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex || '#d9102e'),
    roughness,
    metalness: 0.04,
  });
}

export function buildDetachedLeg(colors) {
  const G = getLimbGeos();
  const group = new THREE.Group();
  group.name = 'FoulDetachedLeg';
  const mats = [];
  const addPart = (geo, hex, x, y, z, rx = 0, ry = 0, rz = 0, roughness = 0.28) => {
    const mat = mkPlasticMat(hex, roughness);
    mats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Origin near the leg's center of mass so spinning looks natural in slow motion
  // Hip plastic LEGO connector stud on top
  addPart(G.hipStud, colors.shorts || '#f4f6f9', 0, 0.44, 0, 0, 0, 0, 0.24);
  // Shorts thigh block
  addPart(G.thigh, colors.shorts || '#f4f6f9', 0, 0.22, 0);
  // Skin knee joint
  addPart(G.knee, colors.skin || '#f2c89e', 0, 0.0, 0, 0, 0, 0, 0.34);
  // Sock shin + white accent band
  addPart(G.sock, colors.socks || colors.jersey || '#a60615', 0, -0.2, 0);
  addPart(G.sockBand, colors.bootStripe || '#f4f6f9', 0, -0.1, 0);
  // Football boot + stripe + sole + cleats
  addPart(G.boot, colors.boot || '#181c22', 0, -0.39, 0.06, 0, 0, 0, 0.3);
  addPart(G.bootStripe, colors.bootStripe || '#f4f6f9', 0, -0.39, 0.04);
  addPart(G.sole, '#101318', 0, -0.47, 0.06, 0, 0, 0, 0.45);
  const cleatMat = mkPlasticMat('#dfe5ee', 0.35);
  mats.push(cleatMat);
  for (const cx of [-0.07, 0.07]) {
    for (const cz of [-0.06, 0.16]) {
      const c = new THREE.Mesh(G.cleat, cleatMat);
      c.position.set(cx, -0.5, cz);
      group.add(c);
    }
  }

  return { group, mats, radius: 0.22 };
}

function buildDetachedArm(colors, side = 1) {
  const G = getLimbGeos();
  const group = new THREE.Group();
  group.name = 'FoulDetachedArm';
  const mats = [];
  const addPart = (geo, hex, x, y, z, rx = 0, ry = 0, rz = 0, roughness = 0.28) => {
    const mat = mkPlasticMat(hex, roughness);
    mats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Shoulder connector peg sticking inward out of the shoulder socket
  addPart(G.shoulderPin, colors.jersey || '#a60615', -side * 0.13, 0.26, 0, 0, 0, Math.PI / 2, 0.24);
  // Jersey sleeve
  addPart(G.sleeve, colors.jersey || '#a60615', 0, 0.2, 0);
  // Forearm (long sleeve for GK, skin for outfield)
  addPart(G.forearm, colors.longSleeves ? colors.jersey || '#ff1b8d' : colors.skin || '#f2c89e', 0, -0.07, 0, 0, 0, 0, 0.34);
  // Hand / glove
  const handHex = colors.glove || colors.skin || '#f2c89e';
  addPart(G.mitten, handHex, 0, -0.29, 0.01, 0.08, 0, 0, 0.3);
  addPart(G.thumb, handHex, -side * 0.05, -0.27, 0.11, 0.4, 0, 0, 0.3);

  return { group, mats, radius: 0.17 };
}

export function defaultPartColors(visual, team) {
  if (visual?.partColors) return visual.partColors;
  const isRed = team === 'red';
  return {
    jersey: visual?.kitColor ? `#${visual.kitColor.getHexString()}` : isRed ? '#A60615' : '#0340A8',
    shorts: isRed ? '#F4F6F9' : '#0A2C6B',
    socks: isRed ? '#A60615' : '#0340A8',
    skin: '#F2C89E',
    hair: '#2A1810',
    boot: '#181C22',
    bootStripe: '#F4F6F9',
    glove: null,
    longSleeves: false,
  };
}

export class FoulCam {
  /**
   * @param {{ world: any, engine?: any, audio?: any, isBusy?: () => boolean }} opts
   */
  constructor({ world, engine = null, audio = null, isBusy = null }) {
    this.world = world;
    this.engine = engine;
    this.audio = audio;
    this.isBusy = typeof isBusy === 'function' ? isBusy : null;

    this.active = false;
    this.phase = 'idle'; // 'idle' | 'hitstop' | 'slow' | 'out' | 'online_fx'
    this.t = 0; // elapsed real s in current phase
    this.totalT = 0;
    this.timeScale = 1;
    this._cameraActive = false;
    this._decorHidden = false;
    this._severity = 0.5; // 0.5 normal | 0.8 hard/yellow | 1.0 red/penalty

    this.victimId = null;
    this.foulerId = null;
    this.impactPos = new THREE.Vector3();
    this.impactDir = new THREE.Vector3(1, 0, 0);
    this.camSide = 1;
    this.orbitDir = 1;
    this.baseYaw = 0;
    this.shakeAmp = 0;

    this.pose = {
      position: new THREE.Vector3(),
      lookAt: new THREE.Vector3(),
      fov: T.CAM_FOV,
      roll: 0,
    };

    /** @type {Array<{ node: THREE.Object3D, mesh: THREE.Group, mats: THREE.Material[], radius: number, pos: THREE.Vector3, vel: THREE.Vector3, angVel: THREE.Vector3, bounced: number, snapStartPos: THREE.Vector3 | null, snapStartQuat: THREE.Quaternion | null }>} */
    this.limbs = [];
    // KLOCKOWY MEDYK: (info) => true when the physio comes for the man (his limbs then wait for snapBack)
    this.onLimbsOff = null;
    this._holdForMedic = false;
    this.held = null; // { victimId, limbs, t, snapT }

    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
  }

  _findVisual(playerId) {
    if (playerId == null || !this.world) return null;
    return this.world.playerById?.get?.(playerId) || this.world.playerVisuals?.find?.((v) => v.id === playerId) || null;
  }

  /**
   * Trigger spectacular foul FX on a `'foul'` match event.
   * @param {any} evt
   * @param {{ camera?: boolean, slowMo?: boolean }} [opts]
   */
  handleEvent(evt, { camera = true, slowMo = true } = {}) {
    if (!evt || evt.type !== 'foul') return;
    if (!this.world) return;
    // PRZYWILEJ KORZYŚCI brought back (fouls.js): the contact was seconds ago, play has moved on: no close-up
    if (evt.advantageBack) return;
    if (camera && this.isBusy?.()) return;

    // Cleanly restore any previous foul before starting a fresh one
    if (this.active || this.limbs.length) this.cancel();

    const victimVisual = this._findVisual(evt.victimId);
    const foulerVisual = this._findVisual(evt.playerId);

    // Impact anchor: prefer live victim visual position, else event pos
    if (victimVisual?.root) {
      this.impactPos.copy(victimVisual.root.position);
      this.impactPos.y = 0;
    } else if (evt.pos) {
      this.impactPos.set(evt.pos.x || 0, 0, evt.pos.z || 0);
    } else {
      return;
    }

    // Impact vector: from fouler -> victim (so popped limbs fly dramatically away from the crunch!)
    if (foulerVisual?.root && victimVisual?.root) {
      this.impactDir.subVectors(victimVisual.root.position, foulerVisual.root.position);
      this.impactDir.y = 0;
    } else {
      this.impactDir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    }
    if (this.impactDir.lengthSq() < 1e-4) {
      const a = Math.random() * Math.PI * 2;
      this.impactDir.set(Math.cos(a), 0, Math.sin(a));
    } else {
      this.impactDir.normalize();
    }

    // Determine foul spectacle severity
    const isRed = evt.booking === 'red';
    const isYellow = evt.booking === 'yellow';
    const isHard = Boolean(evt.slide || evt.fromBehind || evt.restart === 'penalty');
    this._severity = isRed ? 1.0 : isYellow || (evt.slide && evt.fromBehind) ? 0.85 : isHard ? 0.7 : 0.5;

    // Force a dramatic cartoon LEGO pratfall + wince on the fouled player
    victimVisual?.triggerFoulFall?.(1.3);
    foulerVisual?.triggerExpression?.('shock', 1.2);

    // Pop 1–2 LEGO limbs off the victim!
    if (victimVisual?.nodes) {
      this._detachLimbs(victimVisual, evt);
    }
    this._holdForMedic = false;
    if (this.limbs.length && typeof this.onLimbsOff === 'function') {
      try {
        this._holdForMedic = Boolean(
          this.onLimbsOff({ victimId: evt.victimId, foulerId: evt.playerId, x: this.impactPos.x, z: this.impactPos.z, booking: evt.booking || null, reason: 'limb' })
        );
      } catch {
        this._holdForMedic = false;
      }
    }

    this.victimId = evt.victimId ?? null;
    this.foulerId = evt.playerId ?? null;
    this.active = true;
    this.t = 0;
    this.totalT = 0;
    this.shakeAmp = 0.24 + 0.16 * this._severity;

    if (camera && slowMo) {
      this.phase = 'hitstop';
      this.timeScale = T.HIT_STOP_SCALE;
      this._startCamera();
    } else {
      this.phase = 'online_fx';
      this.timeScale = 1;
      this._cameraActive = false;
    }
  }

  _pickPartKeys(evt) {
    const legFirst = Math.random() < 0.5 ? 'legR' : 'legL';
    const legSecond = legFirst === 'legR' ? 'legL' : 'legR';
    const armFirst = Math.random() < 0.5 ? 'armL' : 'armR';

    // Red card or brutal slide-from-behind penalty: BOTH a leg and another part pop off!
    if (evt.booking === 'red') {
      return Math.random() < 0.45 ? [legFirst, legSecond] : [legFirst, armFirst];
    }
    // Yellow card or hard slide from behind: leg + arm pop off (pure LEGO chaos!)
    if (evt.booking === 'yellow' || (evt.slide && evt.fromBehind)) {
      return [legFirst, armFirst];
    }
    // Standard foul: 72% a leg pops off, 28% an arm pops off
    return Math.random() < 0.72 ? [legFirst] : [armFirst];
  }

  _detachLimbs(victimVisual, evt) {
    const parent = this.world.matchGroup || this.world.scene;
    if (!parent) return;

    victimVisual.root?.updateMatrixWorld?.(true);
    const colors = defaultPartColors(victimVisual, evt.victimTeam || victimVisual.team);
    const keys = this._pickPartKeys(evt);
    const sideAxis = new THREE.Vector3(-this.impactDir.z, 0, this.impactDir.x);

    keys.forEach((key, idx) => {
      const node = victimVisual.nodes?.[key];
      if (!node) return;
      const isLeg = key === 'legL' || key === 'legR';
      const side = key.endsWith('L') ? 1 : -1;
      const built = isLeg ? buildDetachedLeg(colors) : buildDetachedArm(colors, side);

      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      node.getWorldPosition(pos);
      node.getWorldQuaternion(quat);
      // Offset leg center slightly downward from hip pivot so it matches where the visible leg sits
      pos.y = Math.max(0.35, pos.y + (isLeg ? -0.35 : -0.25));

      built.group.position.copy(pos);
      built.group.quaternion.copy(quat);
      parent.add(built.group);

      // Hide the skinned bone (klocuchFigure collapses its vertices & shadow to zero cleanly!)
      node.visible = false;

      // Launch outward & high so it arcs dramatically across the close-up frame in slow motion
      const spread = idx === 0 ? (Math.random() < 0.5 ? 1 : -1) * (0.3 + Math.random() * 0.45) : -side * (0.7 + Math.random() * 0.4);
      const fwdSpd = (3.4 + Math.random() * 2.1) * (0.9 + this._severity * 0.25);
      const sideSpd = (1.6 + Math.random() * 2.0) * spread;
      const upSpd = (5.0 + Math.random() * 2.1) * (isLeg ? 1.05 : 0.95);

      const vel = new THREE.Vector3()
        .copy(this.impactDir)
        .multiplyScalar(fwdSpd)
        .addScaledVector(sideAxis, sideSpd);
      vel.y = upSpd;

      const angVel = new THREE.Vector3(
        (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 6),
        (Math.random() - 0.5) * 10,
        (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 6)
      );

      this.limbs.push({
        node,
        mesh: built.group,
        mats: built.mats,
        radius: built.radius,
        pos,
        vel,
        angVel,
        bounced: 0,
        snapStartPos: null,
        snapStartQuat: null,
      });
    });
  }

  _startCamera() {
    const cc = this.world?.cameraController;
    if (!cc) return;

    // Prefer the broadcast-friendly (+Z) side so orientation stays intuitive, flipping only near the touchline
    const nearSouth = this.impactPos.z > PITCH.HALF_WIDTH - 4.5;
    const nearNorth = this.impactPos.z < -(PITCH.HALF_WIDTH - 4.5);
    this.camSide = nearSouth ? -1 : nearNorth ? 1 : 1;

    // Base angle: slightly oblique to the impact direction so both victim and flying limb sweep across frame
    const baseAngle = Math.atan2(this.impactDir.x, this.impactDir.z);
    // Keep camera predominantly on the chosen sideline hemisphere
    const hemiAngle = this.camSide > 0 ? 0 : Math.PI;
    const delta = Math.atan2(Math.sin(baseAngle - hemiAngle), Math.cos(baseAngle - hemiAngle));
    this.baseYaw = hemiAngle + clamp(delta * 0.45, -0.75, 0.75);
    this.orbitDir = this.impactDir.x >= 0 ? 1 : -1;

    this._updateCameraPose(0, 0);
    cc.setCinematic(this.pose);
    this._cameraActive = true;

    if (!this.world.hideDecor) {
      this.world.hideDecor = true;
      this._decorHidden = true;
    }

    const pfx = this.world.postfx;
    if (pfx) {
      pfx.setCinematic?.(1);
      pfx.setFocus?.(this.pose.lookAt, 1);
      pfx.pulse?.('hit', 0.48 + 0.22 * this._severity);
      if (this._severity >= 0.8) {
        // Subtle dramatic crimson-amber tint on hard / card fouls
        pfx.setGrade?.({ saturation: 1.12, tint: [1.08, 0.94, 0.9] }, { rate: 10 });
      }
    }
  }

  /** Called BEFORE engine.update(simDt) each frame. Returns slow-mo time scale (1 when inactive). */
  preUpdate(realDt = 0) {
    if (!this.active) return 1;
    if (!realDt) return this.timeScale;
    const d = Math.min(realDt, 0.05);
    this.t += d;
    this.totalT += d;

    if (this.phase === 'hitstop') {
      this.timeScale = T.HIT_STOP_SCALE;
      if (this.t >= T.HIT_STOP_SEC) {
        this.phase = 'slow';
        this.t = 0;
      }
    } else if (this.phase === 'slow') {
      const k = smooth(0, T.SLOW_SEC, this.t);
      this.timeScale = lerp(T.SLOW_SCALE_START, T.SLOW_SCALE_END, k);
      if (this.t >= T.SLOW_SEC) {
        this.phase = 'out';
        this.t = 0;
      }
    } else if (this.phase === 'out') {
      const k = smooth(0, T.OUT_SEC, this.t);
      this.timeScale = lerp(T.SLOW_SCALE_END, 1.0, k);
      if (this.t >= T.OUT_SEC) {
        this._finish();
        return 1;
      }
    } else if (this.phase === 'online_fx') {
      this.timeScale = 1;
      if (this.t >= T.ONLINE_HOLD_SEC) {
        this._finish();
        return 1;
      }
    }
    return this.timeScale;
  }

  /** Called AFTER engine.update(simDt) each frame with real-time fxDt. */
  update(state, realDt) {
    if (this.held && realDt > 0) this._updateHeld(state, Math.min(realDt, 0.05));
    if (!this.active) return;
    const d = Math.min(realDt || 0, 0.05);
    if (d <= 0) return;

    // Abort cleanly if the match jumped to goal/halftime/fulltime/kickoff
    const p = state?.phase;
    if (p === 'goal' || p === 'halftime' || p === 'fulltime' || p === 'kickoff') {
      this.cancel();
      return;
    }

    // Track live victim position so camera & snap-back stay locked onto them
    const victimVisual = this._findVisual(this.victimId);
    if (victimVisual?.root) {
      this.impactPos.x = lerp(this.impactPos.x, victimVisual.root.position.x, 1 - Math.exp(-8 * d));
      this.impactPos.z = lerp(this.impactPos.z, victimVisual.root.position.z, 1 - Math.exp(-8 * d));
    }

    // Step popped LEGO limbs (in slow-mo during hitstop/slow, then magnetically snapping back!)
    const simStep = d * (this.phase === 'online_fx' ? 1 : this.timeScale);
    const snapAlpha = this._reattachProgress();
    this._updateLimbs(simStep, snapAlpha);

    if (this._cameraActive) {
      this._updateCameraPose(d, snapAlpha);
    }
  }

  _reattachProgress() {
    if (this._holdForMedic) return 0; // KLOCKOWY MEDYK: they wait on the grass for his spray
    if (this.phase === 'out') {
      const start = Math.max(0, T.OUT_SEC - T.REATTACH_SEC);
      return smooth(start, T.OUT_SEC, this.t);
    }
    if (this.phase === 'online_fx') {
      const start = Math.max(0, T.ONLINE_HOLD_SEC - T.REATTACH_SEC);
      return smooth(start, T.ONLINE_HOLD_SEC, this.t);
    }
    return 0;
  }

  _updateLimbs(simDt, snapAlpha, limbs = this.limbs) {
    if (!limbs.length) return;
    for (const limb of limbs) {
      if (snapAlpha > 0) {
        // Magnetic LEGO snap-back into the player's socket!
        if (!limb.snapStartPos) {
          limb.snapStartPos = limb.pos.clone();
          limb.snapStartQuat = limb.mesh.quaternion.clone();
        }
        limb.node.getWorldPosition(this._v1);
        limb.node.getWorldQuaternion(this._q1);
        this._v1.y = Math.max(0.28, this._v1.y - 0.28);
        // Quick playful arc back to socket
        limb.mesh.position.lerpVectors(limb.snapStartPos, this._v1, snapAlpha);
        limb.mesh.position.y += Math.sin(snapAlpha * Math.PI) * 0.42;
        limb.mesh.quaternion.slerpQuaternions(limb.snapStartQuat, this._q1, snapAlpha);
        continue;
      }

      if (simDt <= 0) continue;
      limb.vel.y -= T.LIMB_GRAVITY * simDt;
      limb.pos.addScaledVector(limb.vel, simDt);

      // Keep inside stadium field bounds
      const maxX = PITCH.HALF_LENGTH + 2.5;
      const maxZ = PITCH.HALF_WIDTH + 2.5;
      if (Math.abs(limb.pos.x) > maxX) {
        limb.pos.x = Math.sign(limb.pos.x) * maxX;
        limb.vel.x *= -0.5;
      }
      if (Math.abs(limb.pos.z) > maxZ) {
        limb.pos.z = Math.sign(limb.pos.z) * maxZ;
        limb.vel.z *= -0.5;
      }

      // Turf bounce!
      const floorY = limb.radius || T.LIMB_BOUNCE_Y;
      if (limb.pos.y < floorY) {
        limb.pos.y = floorY;
        if (limb.vel.y < -1.1) {
          limb.vel.y = -limb.vel.y * T.LIMB_RESTITUTION;
          limb.vel.x *= T.LIMB_FRICTION;
          limb.vel.z *= T.LIMB_FRICTION;
          limb.angVel.multiplyScalar(0.72);
          // First turf bounce kicks up a crisp little puff of LEGO grass bricks + plastic clack!
          if (limb.bounced === 0) {
            this.world?.brickFx?._burst?.({
              x: limb.pos.x,
              z: limb.pos.z,
              y: 0.12,
              count: 7,
              speed: [1.8, 4.8],
              up: [2.2, 5.2],
              palette: [[0x1b7a37, 0x2a8f45, 0x166a2f], [0xf4f5f7]],
              scale: [0.48, 0.78],
              life: [0.5, 0.9],
            });
            this.audio?.playBrickCrunch?.(0.32);
          }
          limb.bounced++;
        } else {
          limb.vel.y = 0;
          limb.vel.x *= Math.exp(-6 * simDt);
          limb.vel.z *= Math.exp(-6 * simDt);
          limb.angVel.multiplyScalar(Math.exp(-6 * simDt));
        }
      }

      limb.mesh.position.copy(limb.pos);
      limb.mesh.rotation.x += limb.angVel.x * simDt;
      limb.mesh.rotation.y += limb.angVel.y * simDt;
      limb.mesh.rotation.z += limb.angVel.z * simDt;
    }
  }

  _updateCameraPose(realDt, snapAlpha) {
    const outK = this.phase === 'out' ? smooth(0, T.OUT_SEC, this.t) : 0;
    const slowTotal = T.HIT_STOP_SEC + T.SLOW_SEC;
    const orbitK = clamp(this.totalT / (slowTotal + T.OUT_SEC), 0, 1);

    const yaw = this.baseYaw + this.orbitDir * T.CAM_ORBIT_RAD * orbitK;
    const dist = lerp(T.CAM_DIST, T.CAM_DIST_OUT, outK);
    const height = lerp(T.CAM_HEIGHT, T.CAM_HEIGHT_END, orbitK) + outK * 1.15;

    // Frame the midpoint biased toward the victim, pulling slightly toward the hero detached LEGO limb!
    let lx = this.impactPos.x;
    let ly = 0.92;
    let lz = this.impactPos.z;
    const heroLimb = this.limbs[0];
    if (heroLimb && snapAlpha < 0.85) {
      const w = 0.28 * (1 - snapAlpha);
      lx = lerp(lx, heroLimb.mesh.position.x, w);
      ly = lerp(ly, clamp(heroLimb.mesh.position.y, 0.45, 2.2), w * 0.85);
      lz = lerp(lz, heroLimb.mesh.position.z, w);
    }

    // Clamp camera safely inside pitch perimeter so it never clips into ad boards
    const cx = clamp(lx + Math.sin(yaw) * dist, -(PITCH.HALF_LENGTH + 3.5), PITCH.HALF_LENGTH + 3.5);
    const cz = clamp(lz + Math.cos(yaw) * dist, -(PITCH.HALF_WIDTH + 3.5), PITCH.HALF_WIDTH + 3.5);

    // Impact micro-shake that decays cleanly over ~0.35s
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeAmp > 0.002) {
      const st = this.totalT * 52;
      sx = Math.sin(st * 1.17) * this.shakeAmp * 0.55;
      sy = Math.cos(st * 1.63) * this.shakeAmp * 0.42;
      sz = Math.sin(st * 0.89) * this.shakeAmp * 0.35;
      if (realDt > 0) this.shakeAmp *= Math.exp(-7.5 * realDt);
    }

    this.pose.position.set(cx + sx, height + sy, cz + sz);
    this.pose.lookAt.set(lx + sx * 0.25, ly + sy * 0.25, lz + sz * 0.25);
    this.pose.fov = lerp(T.CAM_FOV, T.CAM_FOV_OUT, outK);
    this.pose.roll = this.orbitDir * T.CAM_ROLL * (1 - outK) * (1 - 0.5 * orbitK);

    // Keep DOF focus locked onto the falling player & flying LEGO limb
    this.world?.postfx?.setFocus?.(this.pose.lookAt, 1 - outK);
  }

  _restoreLimbs(limbs = this.limbs) {
    for (const limb of limbs) {
      if (limb.node) limb.node.visible = true;
      limb.mesh?.parent?.remove?.(limb.mesh);
      for (const m of limb.mats) m?.dispose?.();
    }
    limbs.length = 0;
  }

  /**
   * KLOCKOWY MEDYK: the physio's spray reached victimId (null = whoever): his held limbs snap back now.
   * True when there was something to put back (held, or still in the close-up: then at its usual beat).
   */
  snapBack(victimId = null) {
    const h = this.held;
    if (h && (victimId == null || h.victimId === victimId)) {
      if (h.snapT < 0) h.snapT = 0;
      return true;
    }
    if (this.active && this._holdForMedic && (victimId == null || this.victimId === victimId)) {
      this._holdForMedic = false;
      return true;
    }
    return false;
  }

  /** Held limbs: lying where they fell until the spray (or the time limit), then the snap back. */
  _updateHeld(state, d) {
    const h = this.held;
    const p = state?.phase;
    if (p === 'goal' || p === 'halftime' || p === 'fulltime' || p === 'kickoff' || state?.replay) {
      this._restoreHeld();
      return;
    }
    h.t += d;
    if (h.snapT < 0 && h.t >= T.MEDIC_HOLD_MAX_SEC) h.snapT = 0;
    let alpha = 0;
    if (h.snapT >= 0) {
      h.snapT += d;
      alpha = Math.max(1e-3, smooth(0, T.MEDIC_SNAP_SEC, h.snapT));
    }
    this._updateLimbs(d, alpha, h.limbs);
    if (alpha >= 1) this._restoreHeld();
  }

  _restoreHeld() {
    if (!this.held) return;
    this._restoreLimbs(this.held.limbs);
    this.held = null;
  }

  _releaseCamera(glide = true) {
    if (!this._cameraActive) return;
    const cc = this.world?.cameraController;
    if (cc && cc.cinematic === this.pose) {
      if (glide) {
        cc.currentPos?.copy?.(this.pose.position);
        cc.currentLook?.copy?.(this.pose.lookAt);
        cc.snapNext = false;
      }
      cc.setCinematic(null);
    }
    if (this._decorHidden && this.world) {
      this.world.hideDecor = false;
    }
    this._decorHidden = false;
    this._cameraActive = false;

    const pfx = this.world?.postfx;
    if (pfx) {
      pfx.setCinematic?.(null);
      pfx.setFocus?.(null, 0);
      pfx.setGrade?.(null, { rate: 8 });
    }
  }

  _finish() {
    if (this._holdForMedic && this.limbs.length && this.victimId != null) {
      // KLOCKOWY MEDYK: the limbs wait on the turf for the physio's spray (snapBack)
      this._restoreHeld();
      this.held = { victimId: this.victimId, limbs: this.limbs, t: 0, snapT: -1 };
      this.limbs = [];
    }
    this._holdForMedic = false;
    this._restoreLimbs();
    this._releaseCamera(true);
    this.active = false;
    this.phase = 'idle';
    this.t = 0;
    this.totalT = 0;
    this.timeScale = 1;
    this.victimId = null;
    this.foulerId = null;
  }

  cancel() {
    this._restoreHeld();
    this._holdForMedic = false;
    if (!this.active && !this.limbs.length && !this._cameraActive) return;
    this._restoreLimbs();
    this._releaseCamera(false);
    this.active = false;
    this.phase = 'idle';
    this.t = 0;
    this.totalT = 0;
    this.timeScale = 1;
    this.victimId = null;
    this.foulerId = null;
  }

  dispose() {
    this.cancel();
  }
}
