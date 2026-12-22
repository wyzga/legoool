// Sędziowie liniowi: the two assistant referees, one on each touchline, a chequered yellow-red flag in hand.
// Presentation only, like the coaches (coach.js): built by PlayerMeshFactory, dressed like the referee
// (refereeVisual.js dressReferee: black, or fluorescent yellow when Wisła plays in black), driven here from
// the match state and the match events that reach world.handleBrickFxEvent (offline and online alike), so
// nothing new runs in the engine or crosses the network.
//
// Positioning (the classic diagonal system): each one runs his half of the touchline, level with the
// second-last defender of the team defending that end (or the ball, when it is nearer the goal line), never
// past the halfway line. The north one (the touchline of the technical area, the near side for the broadcast
// camera) has the -X half, the right of the screen; the south one (far side) the +X half. He runs just outside the touchline and steps onto the line to pass the coaches / the VAR monitor
// (and out a little for a player), so he never walks through Jop or the visitors' coach.
// Signals (the flag first straight up, then):
//   throw-in     the flag 45° up toward the attacking direction of the side that takes it (the touchline's own)
//   corner       the end's assistant on the goal line, the flag pointed down at the corner arc
//   goal kick    the end's assistant at the goal area line, the flag level, pointed at the goal area
//   goal         both jog back toward the halfway line
// Half time (after the 1st half): they walk off to the tunnel with the players; full time: toward the centre.
// perfTier.js: none on LOW_END; none on the training ground (world.noReferee) or in the draft.
//
// attachAssistantReferees({ world, roster }) wraps world.spawnMatchTeams / syncState / handleBrickFxEvent /
// dispose, like attachCoach.
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { isLowEnd } from './perfTier.js';
import { dressReferee, refereeKitFor } from './refereeVisual.js';
import { t } from '../i18n.js';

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

export const LINESMAN_TUNING = Object.freeze({
  OUT: 0.48, // runs this far outside the touchline
  ON_LINE: -0.12, // stepping round someone on the outside: this far inside it (on the line)
  OUT_MAX: 1.05, // ...and round a player on the inside: at most this far out
  DODGE_X: 1.7, // someone within this along the line...
  DODGE_Z: 1.45, // ...and this across it is in the way
  WALK: 1.5,
  JOG: 4.4,
  SPRINT: 7.6,
  ACCEL: 13,
  GAIN: 2.4, // wanted speed = gap * this (capped)
  FACE_RUN_SPEED: 4.6, // faster than this he faces where he runs, slower he side-steps facing the pitch
  YAW_RATE: 9,
  LINE_X_MAX: PITCH.HALF_LENGTH - 0.6,
  SIGNAL_SEC: 2.3,
  ARRIVE_NEAR: 1.6, // a corner / goal kick: signals once this close to his spot...
  ARRIVE_MAX: 2.6, // ...or after this long on the way
  UP_SEC: 0.45, // the flag straight up first
  CORNER_SAME: 9, // corner on his own touchline: stands this far up the line from the goal line (the taker walks to the
  // flag outside the touchline: at 5.5 he brushed past him, ~1 m; at 9 he passes 2 m off at least)
  GOAL_JOG_X: 2.2, // after a goal: back to this far from the halfway line
  TUNNEL: { x: 0, z: -20.5 }, // whistleWindDown.js
  TUNNEL_DELAY: 0.8,
  OCC_DIST: 6.5,
});
const T = LINESMAN_TUNING;

// the flag: a short stick in the mitten (along the hand's -Y, as the referee's card) and a 4 x 3 check cloth
const FLAG = { STICK: 0.62, R: 0.016, W: 0.4, H: 0.3, FROM: -0.08 };

function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  const cols = 4;
  const rows = 3;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      g.fillStyle = (i + j) % 2 ? '#e3141c' : '#ffd312';
      g.fillRect((i * c.width) / cols, (j * c.height) / rows, c.width / cols + 1, c.height / rows + 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let shared = null;
function sharedParts() {
  if (shared) return shared;
  const stickGeo = new THREE.CylinderGeometry(FLAG.R, FLAG.R, FLAG.STICK, 6);
  stickGeo.translate(0, FLAG.FROM - FLAG.STICK / 2, 0);
  // the cloth hangs off the far half of the stick, out to the hand's +X
  const clothGeo = new THREE.PlaneGeometry(FLAG.W, FLAG.H, 4, 1);
  clothGeo.translate(FLAG.W / 2 + FLAG.R, FLAG.FROM - FLAG.STICK + FLAG.H / 2 + 0.02, 0);
  const tex = flagTexture();
  shared = {
    stickGeo,
    clothGeo,
    tex,
    stickMat: new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.5, metalness: 0.2 }),
    clothMat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0, side: THREE.DoubleSide }),
  };
  return shared;
}

/** Faces for the two assistants: roster players in neither squad, not the referee's / coaches' picks. */
export function linesmanData(roster = [], red = [], blue = [], k = 0) {
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const at = pool.length > 4 ? Math.floor(pool.length * (k ? 0.75 : 0.25)) : Math.min(k + 1, pool.length - 1);
  const base = pool[Math.max(0, at)] || roster?.[k] || {};
  return {
    ...base,
    kitVariant: undefined,
    refereeKit: refereeKitFor(red),
    display: t('Sędzia liniowy'),
    surname: '',
    num: '',
    hairStyle: base.hairStyle,
  };
}

/** Which team defends the end x * S > 0: the one whose keeper stands there (else attackDir). */
function defendingTeam(match, S) {
  const dir = match?.attackDir;
  if (dir && (dir.red === 1 || dir.red === -1)) return dir.red === S ? 'blue' : 'red';
  const gk = (match?.players || []).find((p) => p?.isGK && !p.hidden);
  if (!gk) return S > 0 ? 'blue' : 'red';
  return Math.sign(gk.pos.x || 1) === S ? gk.team : gk.team === 'red' ? 'blue' : 'red';
}

function attackSign(match, team) {
  const d = match?.attackDir?.[team];
  if (d === 1 || d === -1) return d;
  return defendingTeam(match, 1) === team ? -1 : 1;
}

export class LinesmanVisual {
  /** zSide: -1 north touchline, +1 south; S: the end (sign of x) whose half he runs. */
  constructor(factory, playerData, zSide, S, { shadows = true } = {}) {
    const v = factory.createPlayerVisual({ id: `linesman_${zSide < 0 ? 'n' : 's'}`, team: 'red', slot: 4, isGK: false, playerData });
    dressReferee(v, playerData?.refereeKit);
    v.official = true;
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    if (!shadows) v.root.traverse((c) => c.isMesh && c !== v.shadowMesh && (c.castShadow = false));
    this.visual = v;
    this.root = v.root;
    this.root.name = zSide < 0 ? 'LinesmanNorth' : 'LinesmanSouth';
    this.zSide = zSide;
    this.S = S;
    this.baseZ = zSide * (PITCH.HALF_WIDTH + T.OUT);

    // a flag in each mitten: the one in use shows (he swaps hands to signal with the near arm)
    const P = sharedParts();
    this.flags = {};
    for (const side of ['L', 'R']) {
      const hand = v.nodes?.[`hand${side}`];
      const g = new THREE.Group();
      g.name = `LinesmanFlag${side}`;
      const stick = new THREE.Mesh(P.stickGeo, P.stickMat);
      const cloth = new THREE.Mesh(P.clothGeo, P.clothMat);
      stick.castShadow = shadows;
      cloth.castShadow = shadows;
      g.add(stick, cloth);
      // the cloth flies to the outside of either hand
      if (side === 'L') g.scale.x = -1;
      g.visible = side === 'R';
      hand?.add(g);
      this.flags[side] = g;
    }
    this.hand = 'R';

    this.gesture = { pose: {}, w: 0 };
    v.gesture = this.gesture;
    this.state = {
      id: this.root.name,
      team: 'ref',
      pos: { x: S * 8, y: 0, z: this.baseZ },
      vel: { x: 0, y: 0, z: 0 },
      yaw: zSide < 0 ? 0 : Math.PI,
      speed: 0,
      animState: 'idle',
      isControlled: false,
      hasBall: false,
      isPassTarget: false,
    };
    this.signal = null; // { kind, t, dur, dir: { x, z }, elev }
    this.hold = null; // { x, until: 'play' | 'kickoff' } stand here until the play restarts
    this.walkOff = null; // { kind: 'tunnel' | 'centre', t }
    this.zOff = 0;
    this.noOcclude = false;
  }

  /** Teleport to his spot (start of a half, into / out of a replay). */
  place(x) {
    const s = this.state;
    s.pos.x = x;
    s.pos.z = this.baseZ;
    s.vel.x = 0;
    s.vel.z = 0;
    s.yaw = this.zSide < 0 ? 0 : Math.PI;
    this.zOff = 0;
    this.visual.hasSynced = false;
  }

  /** hold: run there first (the signal waits until he is nearly there, at most ARRIVE_MAX s). */
  startSignal(kind, target, elev, { hold = null } = {}) {
    this.signal = { kind, t: 0, dur: T.SIGNAL_SEC, target, elev, wait: hold != null ? T.ARRIVE_MAX : 0 };
    if (hold != null) this.hold = { x: hold, until: 'play' };
  }

  /** The offside line of his half: the second-last defender or the ball, whichever is nearer the goal line. */
  lineX(match) {
    const S = this.S;
    const ball = match?.ball?.pos;
    const def = defendingTeam(match, S);
    const xs = [];
    for (const p of match?.players || []) {
      if (!p || p.team !== def || p.hidden || p.sentOff) continue;
      xs.push(p.pos.x * S);
    }
    xs.sort((a, b) => b - a);
    let d = xs.length >= 2 ? xs[1] : 0;
    if (ball) d = Math.max(d, ball.x * S);
    return S * clamp(d, 0, T.LINE_X_MAX);
  }

  sync(match, step, { elapsed = 0, camera = null, cinematic = false, obstacles = [] } = {}) {
    const s = this.state;
    const phase = match?.phase;
    const ball = match?.ball?.pos;
    const S = this.S;

    // where to (x along the touchline), how fast
    let tx = s.pos.x;
    let tz = this.baseZ;
    let cap = T.SPRINT;
    let free = true; // free to move along the touchline (no walk-off)
    const replay = Boolean(match?.replay);
    if (replay) {
      // a replay: where the play was (his own plans wait for the live picture)
      tx = this.lineX(match);
    } else if (this.walkOff) {
      this.walkOff.t += step;
      if (this.walkOff.t > T.TUNNEL_DELAY) {
        free = false;
        if (this.walkOff.kind === 'tunnel') {
          tx = T.TUNNEL.x + S * 1.4;
          tz = T.TUNNEL.z;
          // the north one walks along his touchline (past the coaches, in front of them) to the tunnel
          if (this.zSide < 0 && !this.walkOff.in) {
            if (Math.abs(tx - s.pos.x) > 0.6) free = true;
            else this.walkOff.in = true;
          }
        } else {
          tx = S * 1.5;
          tz = this.zSide * (PITCH.CENTER_CIRCLE_RADIUS + 1.2);
        }
        cap = T.WALK * 1.25;
      }
    } else if (this.hold) {
      tx = this.hold.x;
    } else if (this.signal) {
      tx = s.pos.x; // stands still to signal
    } else if (phase === 'playing' || phase === 'set_piece' || phase === 'kickoff') {
      tx = this.lineX(match);
    }

    // movement: along x (and the walk-off across the pitch), eased in with a speed cap
    const dx = tx - s.pos.x;
    if (free) {
      const want = clamp(dx * T.GAIN, -cap, cap);
      const dv = want - s.vel.x;
      s.vel.x += clamp(dv, -T.ACCEL * step, T.ACCEL * step);
      if (Math.abs(dx) < 0.05 && Math.abs(s.vel.x) < 0.2) s.vel.x = 0;
      s.pos.x += s.vel.x * step;
      // across: just outside the line, stepping round whoever stands in the way
      const want0 = this._dodge(obstacles);
      this.zOff += (want0 - this.zOff) * (1 - Math.exp(-7 * step));
      const z = this.baseZ + this.zSide * this.zOff;
      s.vel.z = (z - s.pos.z) / Math.max(step, 1e-4);
      s.pos.z = z;
    } else {
      const dz = tz - s.pos.z;
      const d = Math.hypot(dx, dz);
      const sp = d > 0.25 ? Math.min(cap, d * 2) : 0;
      const k = 1 - Math.exp(-6 * step);
      s.vel.x += ((d > 0 ? (dx / d) * sp : 0) - s.vel.x) * k;
      s.vel.z += ((d > 0 ? (dz / d) * sp : 0) - s.vel.z) * k;
      s.pos.x += s.vel.x * step;
      s.pos.z += s.vel.z * step;
    }
    s.speed = Math.hypot(s.vel.x, s.vel.z);
    s.animState = s.speed > 0.45 ? 'run' : 'idle';

    // facing: the pitch (side-stepping), where he runs when fast or walking off, the signal's way meanwhile
    let yawT = this.zSide < 0 ? 0 : Math.PI;
    if (ball && !this.walkOff) {
      const yb = Math.atan2(ball.x - s.pos.x, ball.z - s.pos.z);
      yawT += clamp(wrapAngle(yb - yawT), -1.0, 1.0);
    }
    if ((s.speed > T.FACE_RUN_SPEED && free) || (!free && s.speed > 0.4)) yawT = Math.atan2(s.vel.x, s.vel.z);
    if (this.signal && !(this.signal.wait > 0) && !replay) yawT = this.zSide < 0 ? 0 : Math.PI;
    const dy = wrapAngle(yawT - s.yaw);
    s.yaw = wrapAngle(s.yaw + clamp(dy * (1 - Math.exp(-T.YAW_RATE * step)), -9 * step, 9 * step));

    // the play restarted: free again
    if (this.hold && phase === 'playing') this.hold = null;

    if (replay) this.gesture.w = 0;
    else this._pose(step);
    this.visual.sync(s, step, { ballPos: ball || null, elapsed, match, yawConvention: 'z_forward' });
    const v = this.visual;
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    this.root.visible = !(camera && (cinematic || match?.replay) && !this.noOcclude && this._occludes(camera));
  }

  /** How far out (+) / in (-) of his usual line to stand so nobody is in his way. */
  _dodge(obstacles) {
    const s = this.state;
    let inward = 0;
    let outward = 0;
    for (const o of obstacles) {
      if (!o) continue;
      const ax = Math.abs(o.x - s.pos.x);
      if (ax > T.DODGE_X) continue;
      const across = (o.z - this.baseZ) * this.zSide; // + = further out than his line
      if (Math.abs(across) > T.DODGE_Z) continue;
      const need = (T.DODGE_Z - Math.abs(across)) * smooth(T.DODGE_X, T.DODGE_X * 0.45, ax);
      if (across >= 0 || o.outside) inward = Math.max(inward, need);
      else outward = Math.max(outward, need);
    }
    // someone on the outside (a coach, the monitor) wins: he goes onto the line
    if (inward > 0) return Math.max(-(T.OUT - T.ON_LINE), -inward);
    return Math.min(T.OUT_MAX - T.OUT, outward);
  }

  _pose(step) {
    const g = this.gesture;
    const sig = this.signal;
    const pose = g.pose;
    for (const k in pose) delete pose[k];
    if (!sig) {
      g.w = Math.max(0, g.w - step * 4);
      return;
    }
    if (sig.wait > 0 && this.hold && Math.abs(this.hold.x - this.state.pos.x) > T.ARRIVE_NEAR) {
      sig.wait -= step;
      g.w = Math.max(0, g.w - step * 4);
      return;
    }
    sig.wait = 0;
    sig.t += step;
    if (sig.t >= sig.dur) {
      this.signal = null;
      g.w = 0;
      return;
    }
    const s = this.state;
    const tgt = sig.target;
    const yb = Math.atan2(tgt.x - s.pos.x, tgt.z - s.pos.z);
    const rel = wrapAngle(yb - this.visual.curYaw);
    if (sig.t < 0.05) this._setHand(rel > 0 ? 'L' : 'R');
    const left = this.hand === 'L';
    // the arm along the signal: splay out (rotation.z) first, then swing about the shoulder axis (rotation.x),
    // so for a direction (side share lx, forward fz, up uy): splay = asin(lx), swing = atan2(-fz, -uy)
    const e = sig.elev || 0;
    const phi = Math.abs(rel);
    const lx = Math.cos(e) * Math.sin(phi);
    const fz = Math.cos(e) * Math.cos(phi);
    const uy = Math.sin(e);
    let swing = Math.atan2(-fz, -uy);
    if (swing > 0.5) swing -= Math.PI * 2; // via the front / top, from the flag straight up
    const splay = Math.asin(clamp(lx, -1, 1));
    // up first (flag straight up), then lowered to the signal
    const up = 1 - smooth(T.UP_SEC, T.UP_SEC + 0.3, sig.t);
    const arm = swing + (-3.05 - swing) * up;
    const spr = splay * (1 - up);
    if (left) {
      Object.assign(pose, { armL: arm, sprL: spr, elbL: 0.04, armR: 0.06, sprR: -0.1, elbR: 0.25 });
    } else {
      Object.assign(pose, { armR: arm, sprR: -spr, elbR: 0.04, armL: 0.06, sprL: 0.1, elbL: 0.25 });
    }
    pose.head = clamp(rel, -0.8, 0.8);
    g.w = smooth(0, 0.18, sig.t) * (1 - smooth(sig.dur - 0.3, sig.dur, sig.t));
  }

  _setHand(h) {
    this.hand = h;
    this.flags.L.visible = h === 'L';
    this.flags.R.visible = h === 'R';
  }

  _occludes(camera) {
    const e = camera.matrixWorld.elements;
    let fx = -e[8];
    let fz = -e[10];
    const fl = Math.hypot(fx, fz);
    if (fl < 0.2) return false;
    fx /= fl;
    fz /= fl;
    const rx = this.root.position.x - camera.position.x;
    const rz = this.root.position.z - camera.position.z;
    const along = rx * fx + rz * fz;
    if (along < -0.3) return false;
    if (along < 0.6) return Math.hypot(rx, rz) < 1.4;
    if (along > T.OCC_DIST) return false;
    return Math.abs(rx * fz - rz * fx) < 0.85 + 0.1 * along;
  }

  dispose() {
    this.root.parent?.remove(this.root);
    for (const f of Object.values(this.flags)) f.parent?.remove(f);
    this.visual.dispose();
  }
}

/** A match event -> the assistants' signals / runs. pair = { north, south }. */
export function linesmanEvents(evt, pair, match) {
  if (!evt?.type) return;
  const all = [pair.north, pair.south].filter(Boolean);
  if (!all.length) return;
  const HL = PITCH.HALF_LENGTH;
  const HW = PITCH.HALF_WIDTH;
  const byEnd = (S) => all.find((l) => l.S === S) || null;
  switch (evt.type) {
    case 'kickoff':
    case 'second_half':
      for (const l of all) {
        l.signal = null;
        l.hold = null;
        l.walkOff = null;
        l._setHand('R');
        l.place(l.S * 9);
      }
      break;
    case 'throw_in': {
      const p = evt.pos;
      if (!p) break;
      const l = all.find((x) => x.zSide === Math.sign(p.z || 1)) || null;
      if (!l) break;
      const a = attackSign(match, evt.team);
      // 45° up toward the side that takes it attacks
      l.startSignal('throw', { x: l.state.pos.x + a * 6, z: l.state.pos.z }, 0.78);
      break;
    }
    case 'corner': {
      const p = evt.pos;
      if (!p) break;
      const S = Math.sign(p.x || 1);
      const l = byEnd(S);
      if (!l) break;
      const zc = Math.sign(p.z || 1);
      const same = zc === l.zSide;
      const hold = S * (same ? HL - T.CORNER_SAME : HL - 0.15);
      l.startSignal('corner', { x: S * HL, z: zc * HW }, -0.62, { hold });
      break;
    }
    case 'goal_kick': {
      const p = evt.pos;
      if (!p) break;
      const S = Math.sign(p.x || 1);
      const l = byEnd(S);
      if (!l) break;
      const hold = S * (HL - PITCH.GOAL_AREA_DEPTH);
      l.startSignal('goal_kick', { x: S * (HL - PITCH.GOAL_AREA_DEPTH / 2), z: 0 }, 0.02, { hold });
      break;
    }
    case 'goal':
      for (const l of all) {
        l.signal = null;
        l.hold = { x: l.S * T.GOAL_JOG_X, until: 'kickoff' };
      }
      break;
    case 'whistle': // kick-off after a goal
      for (const l of all) l.hold = null;
      break;
    case 'halftime':
    case 'fulltime': {
      const tunnel = evt.type === 'halftime' && (match?.half ?? evt.half ?? 1) === 1;
      for (const l of all) {
        l.signal = null;
        l.hold = null;
        l.walkOff = { kind: tunnel ? 'tunnel' : 'centre', t: 0 };
      }
      break;
    }
    default:
      break;
  }
}

/** Hooks the assistant referees into the world (see the header); returns { pair, handleEvent }. */
export function attachAssistantReferees({ world, roster = [] } = {}) {
  if (!world) return null;
  const pair = { north: null, south: null };
  let last = null; // the last match state (the events need the ends / half)
  let wasReplay = false;
  const clear = () => {
    pair.north?.dispose();
    pair.south?.dispose();
    pair.north = null;
    pair.south = null;
  };

  const spawn = world.spawnMatchTeams;
  world.spawnMatchTeams = function linesmanSpawn(redSquad = [], blueSquad = [], ...rest) {
    const r = spawn.call(this, redSquad, blueSquad, ...rest);
    clear();
    try {
      if (this.playerFactory?.ready !== false && !isLowEnd()) {
        // north (technical area side, near the camera) runs the -X half (screen right), south the +X half
        pair.north = new LinesmanVisual(this.playerFactory, linesmanData(roster, redSquad, blueSquad, 0), -1, -1);
        pair.south = new LinesmanVisual(this.playerFactory, linesmanData(roster, redSquad, blueSquad, 1), 1, 1);
        for (const l of [pair.north, pair.south]) {
          l.root.visible = false;
          this.playersGroup.add(l.root);
        }
      }
    } catch (err) {
      console.warn('[linesman] mesh not built:', err);
      clear();
    }
    this.linesmen = pair;
    return r;
  };

  const obstaclesFor = (w, match, l) => {
    const out = [];
    const co = w.coaches;
    for (const c of [co?.red, co?.blue]) {
      if (c?.root?.visible !== false && c?.state) out.push({ x: c.state.pos.x, z: c.state.pos.z, outside: true });
    }
    // the fourth official's board at the halfway line while it is up (stoppageBoard.js)
    const sb = w.stoppageBoard?.root;
    if (sb?.visible) out.push({ x: sb.position.x, z: sb.position.z, outside: true });
    // the VAR monitor stands on the touchline away from the broadcast camera, 13.5 from the halfway line
    const far = (w.cameraController?.side ?? 1) < 0 ? 1 : -1;
    if (far === l.zSide) {
      for (const sx of [-1, 1]) out.push({ x: sx * 13.5, z: far * (PITCH.HALF_WIDTH + 1.35), outside: true });
    }
    const ref = match?.referee;
    if (ref) out.push({ x: ref.x, z: ref.z });
    for (const p of match?.players || []) {
      if (!p || p.hidden) continue;
      if (Math.abs(Math.abs(p.pos.z) - PITCH.HALF_WIDTH) < 2.2 && Math.sign(p.pos.z) === l.zSide) out.push({ x: p.pos.x, z: p.pos.z });
    }
    return out;
  };

  const sync = world.syncState;
  world.syncState = function linesmanSync(matchState, dt = 0.016, ...rest) {
    const any = pair.north || pair.south;
    if (any && !this.disposed) {
      // (BLIND FUTBOL, AMP FUTBOL: the referee alone, no linesmen)
      const hide = !matchState || this.draftMode || this.noReferee || matchState.blind || matchState.amp || !matchState.referee || matchState.phase === 'idle';
      if (hide) {
        for (const l of [pair.north, pair.south]) if (l) l.root.visible = false;
      } else if (!this.frozen) {
        last = matchState;
        const realStep = clamp(dt || 0.016, 0.001, 0.05);
        const ts = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0, 1) : 1;
        const step = Math.max(realStep * ts, 0.0001);
        const replay = Boolean(matchState.replay);
        const cc = this.cameraController;
        for (const l of [pair.north, pair.south]) {
          if (!l) continue;
          if (replay !== wasReplay) {
            // cut into / out of a replay: straight to his spot, no slide down the touchline
            l.signal = null;
            if (replay || !l.hold) l.place(l.lineX(matchState));
            else l.place(l.hold.x);
          }
          l.sync(matchState, step, {
            elapsed: this.elapsed,
            camera: cc?.camera || null,
            cinematic: Boolean(cc?.cinematic) || Boolean(this.hideDecor),
            obstacles: obstaclesFor(this, matchState, l),
          });
          if (this.hideReferee) l.root.visible = false;
        }
        wasReplay = replay;
      }
    }
    return sync.call(this, matchState, dt, ...rest);
  };

  const fx = world.handleBrickFxEvent;
  world.handleBrickFxEvent = function linesmanEvent(evt, ...rest) {
    try {
      linesmanEvents(evt, pair, last);
    } catch {
      // cosmetic
    }
    return fx.call(this, evt, ...rest);
  };

  const disp = world.dispose;
  world.dispose = function linesmanDispose(...args) {
    clear();
    return disp.call(this, ...args);
  };

  const api = { pair, handleEvent: (evt) => linesmanEvents(evt, pair, last) };
  try {
    if (new URLSearchParams(window.location.search).get('debug') === '1') window.__linesmen = api;
  } catch {
    // no window
  }
  return api;
}
