// The coaches in the technical areas: the gap in the LED boards on the north touchline (ledBoards.js,
// |x| < 15). Only the coaches: no bench, no substitutes in bibs. Wisła's is Mariusz Jop as a Klocuch:
// clearly BALD (no hair pieces, no painted hairline) in a red Wisła club jacket with navy trousers. The
// visitors' coach stands in the other half of the area, in the rival side's colours.
//
// Presentation only: built by PlayerMeshFactory like the referee (refereeVisual.js), dressed over the kit
// (long-sleeved jacket, trousers, own shoes), with the players' gait and the gesture layer over it. He walks
// along the line after the play and reacts to match events (offline and online events alike come in
// through world.handleBrickFxEvent, so nothing new crosses the network):
//   tactic          his side changes the plan: conducting, both arms directing the team
//   near miss       his side hit the woodwork / was cleared off the line: hands on the (bald) head
//   foul            his player fouled: arms out, protesting, head shaking
//   goal            his side scored: fist pumps, hops, arms up; the other one: hands on hips, head down
//   full time       winner applauds, loser slumps
// BLIND FUTBOL: both coaches stand together by the halfway line (the coach guides the middle third there).
// Idle: hands on hips now and then, or a shout with a pointing arm. perfTier.js: on LOW_END only Jop is
// built and neither casts a shadow.
//
// attachCoach({ world, roster }) wraps world.spawnMatchTeams / syncState / handleBrickFxEvent / dispose (like
// attachReferee), so world.js stays untouched.
import * as THREE from 'three';
import { refreshKlocuchSkin } from './klocuchFigure.js';
import { isLowEnd } from './perfTier.js';
import { nearMissOf } from '../game/nearMiss.js';
import { eraOfWorld, showsCoach } from '../game/retroEra.js';
import { BF_COACHES, BF_STAFF, isBfSquad } from '../game/bfSquad.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export const COACH_TUNING = Object.freeze({
  Z: -20.55, // between the touchline (-19) and where the boards would stand (-21.74)
  CENTER_X: 7.5, // his half of the technical area: Wisła -X, the visitors +X
  RANGE_X: 3.6, // how far either way he walks after the play
  BLIND_X: 1.7, // BLIND FUTBOL: this far either side of the halfway line (the fourth official's board between them)
  BLIND_RANGE: 0.35,
  BALL_FOLLOW: 0.2, // target x = centre + (ball x - centre) * this
  DEADBAND: 0.7, // he sets off when the target is this far, stops within STOP
  STOP: 0.18,
  WALK: 1.55, // u/s
  JOG: 3.4, // goal joy: a few jogging steps
  TURN_RATE: 5,
  FACE_LIMIT: 1.25, // standing: faces the ball, at most this far off facing the pitch
  IDLE_MIN: 5.5, // s between idle gestures
  IDLE_MAX: 10,
  OCC_DIST: 6.5, // film / replay cameras: hidden when right in front of the lens (as the referee)
  SHOT_MEMORY: 3.5, // s: a woodwork hit this soon after a shot is that side's near miss
});

const JOP_RED = '#A60615'; // Wisła red (KIT_BASE_HEX.red)
const RIVAL_BLUE = '#0340A8'; // the friendly's blue (KIT_BASE_HEX.blue)
export const BF_NAVY = '#2B3F7E'; // BLIND FUTBOL: the coaches' navy Wisła tracksuits
export const BF_TROUSERS = '#1F2C57';

/** Mariusz Jop as a Klocuch: face shapes from a roster entry, but bald and clean-shaven. */
export function jopData(roster = [], red = [], blue = []) {
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const base = pool[0] || roster?.[0] || {};
  return {
    ...base,
    display: 'Mariusz Jop',
    surname: 'JOP',
    num: '',
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    hairStyle: 'bald',
    hairHex: null,
    beard: 'none',
    beardHex: null,
    browHex: '#5A4330',
    browStyle: 'stern',
    expr: 'confident_neutral',
  };
}

/** The visitors' coach: another roster face (light skin, whoever's face it is), greying short hair, a short beard. */
export function rivalCoachData(roster = [], red = [], blue = []) {
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const base = pool[pool.length - 1] || roster?.[1] || roster?.[0] || {};
  return {
    ...base,
    display: 'Trener',
    surname: '',
    num: '',
    skin: 'light_nougat',
    skinHex: '#EFC39A',
    hairStyle: 'side_part_swept',
    hairHex: '#77706A',
    beard: 'short_beard',
    beardHex: '#6E665F',
    browHex: '#4E4740',
    browStyle: 'stern',
  };
}

/** BLIND FUTBOL's coach of one side (game/bfSquad.js) over a roster entry's face shapes. */
export function bfCoachData(team, roster = []) {
  return { ...rivalCoachData(roster), ...BF_COACHES[team] };
}

/** The same for the man of the staff who goes with that side (the guide behind the goal). */
export function bfStaffData(team, roster = []) {
  return { ...rivalCoachData(roster), ...BF_STAFF[team] };
}

/**
 * Club jacket over the kit: torso and arms (all but the hands) in `jacket`, hips and legs in `trousers`,
 * shoes dark; head and hands keep the skin. Like dressReferee, on the per-pivot meshes, then the skinned
 * meshes are rebuilt.
 */
export function dressCoach(visual, { jacket, trousers = '#141B2D', shoes = '#121316' } = {}) {
  const n = visual.nodes || {};
  const head = n.head;
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacket, roughness: 0.62, metalness: 0.02 });
  const trouserMat = new THREE.MeshStandardMaterial({ color: trousers, roughness: 0.7, metalness: 0.02 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: shoes, roughness: 0.35, metalness: 0.05 });
  visual.ownedMaterials.push(jacketMat, trouserMat, shoeMat);
  const legNodes = [n.legL, n.legR, n.hips].filter(Boolean);
  const hands = [n.handL, n.handR].filter(Boolean);
  const under = (node, anc) => {
    for (let p = node; p; p = p.parent) if (p === anc) return true;
    return false;
  };
  visual.root.traverse((c) => {
    if (!c.isMesh || c.isSkinnedMesh || c === visual.shadowMesh) return;
    if (head && under(c, head)) return;
    if (!under(c, visual.modelAlign)) return;
    if (hands.some((h) => under(c, h))) return; // bare hands
    const names = String(c.name).split('+');
    if (names.some((s) => /^(Boot|Sole)/.test(s))) {
      c.material = shoeMat;
      return;
    }
    // long sleeves and trousers: any skin on the arms / legs is covered too (the jacket is zipped up)
    c.material = legNodes.some((l) => under(c, l)) ? trouserMat : jacketMat;
  });
  refreshKlocuchSkin(visual.modelAlign || visual.root);
  if (n.polo) n.polo.visible = false;
}

// ---- gestures (PlayerVisual channels; arms: x < 0 forward / up, sprL + / sprR - = out to the side)
const HIPS = { armL: 0.38, sprL: 0.62, armR: 0.38, sprR: -0.62, elbL: 0.9, elbR: 0.9, pitch: 0.04 };
const HEAD = { armL: -2.95, armR: -2.95, sprL: -0.12, sprR: 0.12, elbL: 0.25, elbR: 0.25, pitch: -0.07, nod: -0.12 };

const GESTURES = {
  // conducting the team: the right arm sweeps the new shape, the left points ahead
  conduct: {
    dur: 2.4,
    expr: 'shout',
    pose(t, o, c) {
      o.armR = -1.5 + 0.55 * Math.sin(t * 7.5);
      o.sprR = -0.45 - 0.35 * Math.sin(t * 3.7);
      o.elbR = 0.35 + 0.25 * Math.sin(t * 7.5 + 1);
      o.armL = -1.55 + 0.12 * Math.sin(t * 5);
      o.sprL = 0.25 + 0.2 * Math.sin(t * 2.3);
      o.elbL = 0.1;
      o.twist = 0.16 * Math.sin(t * 3.7);
      o.lean = 0.08;
      o.head = 0.2 * Math.sin(t * 2.5 + c.seed);
    },
  },
  // so close: hands on his head, leaning back
  head: {
    dur: 2.0,
    expr: 'shock',
    pose(t, o) {
      Object.assign(o, HEAD);
      o.lean = -0.1 - 0.04 * Math.sin(t * 3);
    },
  },
  // the referee gave a foul against his player: arms out, palms up, head shaking
  protest: {
    dur: 2.2,
    expr: 'shout',
    pose(t, o) {
      const b = Math.sin(t * 8);
      o.armL = -0.95 + 0.25 * b;
      o.armR = -0.95 + 0.25 * b;
      o.sprL = 0.95;
      o.sprR = -0.95;
      o.elbL = 0.55;
      o.elbR = 0.55;
      o.head = 0.28 * Math.sin(t * 6.5);
      o.lean = 0.1;
      o.lift = 0.012 * Math.max(0, b);
    },
  },
  // his side scored: fist pumps and hops, then both arms up
  joy: {
    dur: 3.6,
    expr: 'cheer',
    jog: 2.4,
    pose(t, o) {
      if (t < 1.7) {
        const p = Math.sin(t * 10.5);
        o.armR = -2.55 + 0.4 * p;
        o.sprR = -0.22;
        o.elbR = 1.0 - 0.45 * p;
        o.armL = -0.75 - 0.3 * p;
        o.sprL = 0.2;
        o.elbL = 1.55;
        o.lift = 0.07 * Math.max(0, Math.sin(t * 10.5 - 0.6));
        o.lean = -0.06;
      } else {
        const w = 0.5 + 0.5 * Math.sin(t * 9);
        o.armL = -2.85;
        o.armR = -2.85;
        o.sprL = 0.45 + 0.15 * w;
        o.sprR = -0.45 - 0.15 * w;
        o.elbL = 0.15;
        o.elbR = 0.15;
        o.lift = 0.05 * Math.max(0, Math.sin(t * 9));
        o.lean = -0.1;
        o.nod = -0.15;
      }
    },
  },
  // his side conceded: hands on hips, head down, turning away a little
  slump: {
    dur: 3.2,
    expr: 'dejected',
    pose(t, o) {
      Object.assign(o, HIPS);
      o.nod = 0.38;
      o.lean = 0.08;
      o.head = -0.25;
    },
  },
  // full time, a win: applause for the team and the fans
  applaud: {
    dur: 3.0,
    expr: 'smile',
    pose(t, o) {
      const c = Math.abs(Math.sin(t * 11));
      o.armL = -1.25;
      o.armR = -1.25;
      o.sprL = 0.06 + 0.22 * c;
      o.sprR = -0.06 - 0.22 * c;
      o.elbL = 0.65;
      o.elbR = 0.65;
    },
  },
  // idle: hands on hips, watching
  hips: {
    dur: 2.6,
    expr: null,
    pose(t, o) {
      Object.assign(o, HIPS);
    },
  },
  // idle: a shout with a pointing arm toward the ball
  shout: {
    dur: 1.6,
    expr: 'shout',
    pose(t, o, c) {
      const L = c.rel >= 0;
      o[L ? 'armL' : 'armR'] = -1.55 + 0.1 * Math.sin(t * 9);
      o[L ? 'sprL' : 'sprR'] = (L ? 1 : -1) * Math.min(1.3, Math.abs(c.rel) + 0.25);
      o[L ? 'elbL' : 'elbR'] = 0.06;
      o[L ? 'armR' : 'armL'] = 0.1;
      o.lean = 0.1;
      o.head = clamp(c.rel, -0.8, 0.8);
    },
  },
};

export class CoachVisual {
  /** team: 'red' (Wisła, x < 0) | 'blue' (x > 0). */
  constructor(factory, playerData, team, { jacket, trousers, shadows = true } = {}) {
    const v = factory.createPlayerVisual({ id: `coach_${team}`, team, slot: 5, isGK: false, playerData });
    dressCoach(v, { jacket, trousers });
    v.official = true; // no team reactions of his own: this module drives him
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    if (!shadows) v.root.traverse((c) => c.isMesh && c !== v.shadowMesh && (c.castShadow = false));
    this.visual = v;
    this.root = v.root;
    this.root.name = team === 'red' ? 'CoachJop' : 'CoachRival';
    this.team = team;
    this.side = team === 'red' ? -1 : 1;
    this.gesture = { pose: {}, w: 0 };
    v.gesture = this.gesture;
    const T = COACH_TUNING;
    this.state = {
      id: `coach_${team}`,
      team,
      pos: { x: this.side * T.CENTER_X, y: 0, z: T.Z },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      speed: 0,
      animState: 'idle',
      isControlled: false,
      hasBall: false,
      isPassTarget: false,
    };
    this.walking = false;
    this.blind = false;
    this.act = null; // { kind, t, dur, jogX }
    this.idleT = T.IDLE_MIN * (0.4 + 0.6 * Math.random());
    this.seed = Math.random() * 6;
    this.rel = 0; // ball direction relative to his facing (+ = his left)
    this.noOcclude = false;
  }

  /** Start a reaction (a stronger one is not cut short by a weaker idle one). */
  react(kind) {
    const g = GESTURES[kind];
    if (!g) return;
    if (this.act && (kind === 'hips' || kind === 'shout')) return;
    const jogX = g.jog ? this.state.pos.x + (this.state.pos.x < this.side * COACH_TUNING.CENTER_X ? 1 : -1) * g.jog : null;
    this.act = { kind, t: 0, dur: g.dur, jogX };
    if (g.expr) this.visual.triggerExpression?.(g.expr, g.dur);
  }

  sync(match, step, { elapsed = 0, camera = null, cinematic = false } = {}) {
    const T = COACH_TUNING;
    const s = this.state;
    const ball = match?.ball?.pos;
    const live = match?.phase === 'playing' || match?.phase === 'set_piece' || match?.phase === 'kickoff';
    const blind = Boolean(match?.blind);
    const center = this.side * (blind ? T.BLIND_X : T.CENTER_X);
    const range = blind ? T.BLIND_RANGE : T.RANGE_X;
    const lo = center - range;
    const hi = center + range;
    if (blind !== this.blind) {
      this.blind = blind;
      s.pos.x = center; // (straight to his place, no walk across the area at kick-off)
    }

    // where to: after the play (within his half of the area), or the goal-joy jog
    let tx = s.pos.x;
    let speed = T.WALK;
    if (this.act?.jogX != null && this.act.t < this.act.dur * 0.55) {
      tx = clamp(this.act.jogX, lo, hi);
      speed = T.JOG;
    } else if (ball && live && !this.act) {
      tx = clamp(center + (ball.x - center) * T.BALL_FOLLOW, lo, hi);
    }
    const dx = tx - s.pos.x;
    if (!this.walking && Math.abs(dx) > (speed > T.WALK ? 0.2 : T.DEADBAND)) this.walking = true;
    if (this.walking && Math.abs(dx) < T.STOP) this.walking = false;
    const want = this.walking ? Math.sign(dx) * Math.min(speed, Math.abs(dx) * 3) : 0;
    s.vel.x += (want - s.vel.x) * (1 - Math.exp(-6 * step));
    if (!this.walking && Math.abs(s.vel.x) < 0.05) s.vel.x = 0;
    s.pos.x = clamp(s.pos.x + s.vel.x * step, lo - 0.3, hi + 0.3);
    s.pos.z = T.Z;
    s.vel.z = 0;
    s.speed = Math.abs(s.vel.x);
    s.animState = s.speed > 0.45 ? 'run' : 'idle';

    // facing: along the walk, else the ball (never his back to the pitch)
    let yawT = 0;
    if (ball) yawT = clamp(Math.atan2(ball.x - s.pos.x, ball.z - s.pos.z), -T.FACE_LIMIT, T.FACE_LIMIT);
    if (s.speed > 0.6) yawT = Math.sign(s.vel.x) * (Math.PI / 2) * 0.85;
    if (this.act?.kind === 'slump') yawT = this.side * 0.7; // turns away
    s.yaw += wrapAngle(yawT - s.yaw) * (1 - Math.exp(-T.TURN_RATE * step));
    this.rel = ball ? wrapAngle(Math.atan2(ball.x - s.pos.x, ball.z - s.pos.z) - s.yaw) : 0;

    // reactions / idle gestures
    if (this.act) {
      this.act.t += step;
      if (this.act.t >= this.act.dur) this.act = null;
    } else if (live && s.speed < 0.3) {
      this.idleT -= step;
      if (this.idleT <= 0) {
        this.react(Math.random() < 0.55 ? 'hips' : 'shout');
        this.idleT = T.IDLE_MIN + Math.random() * (T.IDLE_MAX - T.IDLE_MIN);
      }
    }
    this._pose();

    this.visual.sync(s, step, { ballPos: ball || null, elapsed, match, yawConvention: 'z_forward' });
    const v = this.visual;
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    this.root.visible = !(camera && cinematic && !this.noOcclude && this._occludes(camera));
  }

  _pose() {
    const g = this.gesture;
    const a = this.act;
    if (!a) {
      g.w = Math.max(0, g.w - 0.1);
      return;
    }
    const G = GESTURES[a.kind];
    const pose = g.pose;
    for (const k in pose) delete pose[k];
    G.pose(a.t, pose, this);
    g.w = smooth(0, 0.22, a.t) * (1 - smooth(a.dur - 0.35, a.dur, a.t));
    // walking / jogging: the legs keep their stride (the arms and head carry the gesture)
    if (this.state.speed > 0.6) for (const k of ['lift', 'lean']) delete pose[k];
  }

  /** Film / replay cameras: out of the picture while he stands right in front of the lens. */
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
    if (along > COACH_TUNING.OCC_DIST) return false;
    return Math.abs(rx * fz - rz * fx) < 0.85 + 0.1 * along;
  }

  dispose() {
    this.root.parent?.remove(this.root);
    this.visual.dispose();
  }
}

/** Match event -> reactions of both coaches. coaches = { red, blue } (either may be null). */
export function coachReactions(evt, coaches, memo) {
  if (!evt?.type) return;
  const other = (team) => (team === 'red' ? 'blue' : team === 'blue' ? 'red' : null);
  const at = (team, kind) => coaches[team]?.react(kind);
  switch (evt.type) {
    case 'shot':
      memo.shotTeam = evt.team;
      memo.shotAt = memo.now;
      break;
    case 'tactic':
      at(evt.team, 'conduct');
      break;
    case 'foul':
      at(evt.team, 'protest'); // his player was penalised
      break;
    case 'goal':
      at(evt.team, 'joy');
      at(other(evt.team), 'slump');
      break;
    case 'near_miss':
    case 'nearMiss':
      at(evt.team || memo.shotTeam, 'head');
      break;
    case 'fulltime': {
      const sc = evt.score || memo.score;
      if (sc && sc.red !== sc.blue) {
        const win = sc.red > sc.blue ? 'red' : 'blue';
        at(win, 'applaud');
        at(other(win), 'slump');
      }
      break;
    }
    default: {
      const nm = nearMissOf(evt);
      if (!nm) break;
      // off the line: the clearing side's opponents; woodwork: whoever shot just before
      const team = nm.kind === 'line' ? other(evt.team) : memo.now - memo.shotAt < COACH_TUNING.SHOT_MEMORY ? memo.shotTeam : null;
      if (team) at(team, 'head');
    }
  }
}

/** Hooks the coaches into the world (see the header); returns { coaches, react }. */
export function attachCoach({ world, roster = [] } = {}) {
  if (!world) return null;
  const coaches = { red: null, blue: null };
  const memo = { shotTeam: null, shotAt: -99, now: 0, score: null };
  let lateBlue = null;
  const clear = () => {
    lateBlue = null;
    coaches.red?.dispose();
    coaches.blue?.dispose();
    coaches.red = null;
    coaches.blue = null;
  };

  const spawn = world.spawnMatchTeams;
  world.spawnMatchTeams = function coachSpawn(redSquad = [], blueSquad = [], ...rest) {
    const r = spawn.call(this, redSquad, blueSquad, ...rest);
    clear();
    try {
      // MECZE Z KRONIKI (retroEra.js): no technical area in 1932 or 1979 - nobody on the touchline
      if (this.playerFactory?.ready !== false && showsCoach(eraOfWorld(this))) {
        const low = isLowEnd();
        const bf = isBfSquad(redSquad); // (BLIND FUTBOL has its own two, in navy)
        coaches.red = new CoachVisual(this.playerFactory, bf ? bfCoachData('red', roster) : jopData(roster, redSquad, blueSquad), 'red', {
          jacket: bf ? BF_NAVY : JOP_RED,
          trousers: bf ? BF_TROUSERS : '#141B2D',
          shadows: !low,
        });
        this.playersGroup.add(coaches.red.root);
        const buildBlue = () => {
          // the visitors in their own colours (Twierdza clubs carry their kit on the squad entries)
          const kit = (blueSquad || []).find((p) => p?.kit && !p.isGK)?.kit;
          coaches.blue = new CoachVisual(this.playerFactory, bf ? bfCoachData('blue', roster) : rivalCoachData(roster, redSquad, blueSquad), 'blue', {
            jacket: bf ? BF_NAVY : kit?.jersey || RIVAL_BLUE,
            trousers: bf ? BF_TROUSERS : '#15171C',
            shadows: !low,
          });
          this.playersGroup.add(coaches.blue.root);
        };
        if (!low) buildBlue();
        else lateBlue = buildBlue; // (BLIND FUTBOL has both coaches on phones too: built when the match says so)
      }
    } catch (err) {
      console.warn('[coach] mesh not built:', err);
      clear();
    }
    this.coaches = coaches;
    return r;
  };

  const sync = world.syncState;
  world.syncState = function coachSync(matchState, dt = 0.016, ...rest) {
    const any = coaches.red || coaches.blue;
    if (any && !this.disposed) {
      if (!matchState || this.draftMode) {
        if (coaches.red) coaches.red.root.visible = false;
        if (coaches.blue) coaches.blue.root.visible = false;
      } else if (!this.frozen) {
        const realStep = clamp(dt || 0.016, 0.001, 0.05);
        const ts = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0, 1) : 1;
        const step = Math.max(realStep * ts, 0.0001);
        memo.now += step;
        memo.score = matchState.score || memo.score;
        const cc = this.cameraController;
        const opts = {
          elapsed: this.elapsed,
          camera: cc?.camera || null,
          cinematic: Boolean(cc?.cinematic) || Boolean(this.hideDecor),
        };
        if (matchState.blind && lateBlue && !coaches.blue) {
          try {
            lateBlue();
          } catch (err) {
            console.warn('[coach] mesh not built:', err);
          }
          lateBlue = null;
        }
        for (const c of [coaches.red, coaches.blue]) {
          if (!c) continue;
          c.sync(matchState, step, opts);
          if (this.hideReferee) c.root.visible = false; // films that run through the touchline
        }
      }
    }
    return sync.call(this, matchState, dt, ...rest);
  };

  const fx = world.handleBrickFxEvent;
  world.handleBrickFxEvent = function coachEvent(evt, ...rest) {
    try {
      coachReactions(evt, coaches, memo);
    } catch {
      // cosmetic
    }
    return fx.call(this, evt, ...rest);
  };

  const disp = world.dispose;
  world.dispose = function coachDispose(...args) {
    clear();
    return disp.call(this, ...args);
  };

  return { coaches, react: (evt) => coachReactions(evt, coaches, memo) };
}
