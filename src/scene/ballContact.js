// Ball <-> body contact, presentation only (the engine, physics and gameplay never see any of this).
//
// Everything here is derived from the state the renderer already gets (offline engine snapshots and
// online interpolated snapshots alike: players' pos / vel / yaw / speed / hasBall / timers, ball pos / vel),
// so it needs no protocol change. world.js runs the director around the player sync:
//
//   preUpdate()   before the players sync: possession changes -> first-touch animations on the receiver,
//                 body contact between players -> shielding / shoulder-to-shoulder targets and bumps,
//                 hands on each other (pushing, grabbing, fending off, jostling in the box, pulling out
//                 of a keeper who has the ball) and men knocked over by a diving keeper
//   ballOffset()  after the players sync: where the RENDERED ball sits relative to the physics ball
//                 (dribble touches phase-locked to the carrier's stride, the first-touch path, shielding)
//
// Coordinates "in the body frame" are relative to the player's visual root and smoothed facing:
// x = his left, y = up (absolute height), z = forward. Poses and ball paths are authored for the right foot
// (ball on his right, x < 0); the left foot mirrors them.

import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { GOLDEN_VOLLEY_TUNING, predictVolleyContact } from '../game/goldenVolley.js';
import { handsBallAt, handsWindSec } from '../game/kickWind.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const EASE = {
  lin: (u) => u,
  io: (u) => u * u * (3 - 2 * u),
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
};

export const BALL_CONTACT_TUNING = {
  // ---- Dribble touches: the rendered ball runs ahead on each strong-foot poke, then eases back
  DRIBBLE_SPEED_MIN: 1.5, // u/s: no touches below this (standing / turning on the spot)
  DRIBBLE_SPEED_JOG: 4.0, // amplitude grows from AMP_JOG here...
  DRIBBLE_SPEED_SPRINT: 10.0, // ...to AMP_SPRINT here
  DRIBBLE_AMP_JOG: 0.12, // u: how far the ball runs ahead of its physics spot after a touch at a jog
  DRIBBLE_AMP_SPRINT: 0.42, // ...and at a sprint (a longer push, he chases it)
  DRIBBLE_PULLBACK: 0.3, // share of the amplitude the ball sits closer to the boot at the moment of the touch
  DRIBBLE_HOP: 0.035, // u: little bobble at a sprint
  DRIBBLE_AMP_RATE: 8, // 1/s: amplitude smoothing (speed changes, shielding, first touch)
  // ---- Hand-overs: a jump in the rendered offset (mode switch, kick, lost ball) decays instead of popping
  RESIDUAL_RATE: 24, // 1/s
  TELEPORT_DIST: 4, // u per frame of physics ball movement treated as a reset (set pieces, replays)
  // ---- First touch (receiving a pass / a loose ball)
  FT_CHEST_Y: 1.0, // ball centre at or above this: chest control
  FT_THIGH_Y: 0.66, // ...at or above this (knee to waist): thigh
  FT_HARD_SPEED: 15, // u/s relative ground speed: a low ball this fast is cushioned
  FT_SOLE_MAX_SPEED: 5.0, // a low ball slower than this from in front is stopped with the sole
  FT_SOLE_MAX_RUN: 3.5, // ...unless he is running faster than this (inside foot then)
  FT_MIN_APPROACH: 4.0, // u/s: the ball travels to the contact point at least this fast
  FT_CONTACT_MIN: 0.035, // s: shortest / longest time to the contact point
  FT_CONTACT_MAX: 0.16,
  FT_MAX_START_DIST: 3.0, // u: no first touch from further away (snapshot gaps, scrambles)
  FT_MIN_FRONT: 0.05, // u: the ball has to come from in front of his hips
  // ---- Shielding: carrier with an opponent close behind / beside him
  SHIELD_RANGE: 2.6, // u: starts here...
  SHIELD_FULL: 1.75, // ...full at this distance
  SHIELD_FRONT_DOT: 0.45, // opponents further in front than this (cos of the angle) are not shielded
  SHIELD_FAST_FADE: 0.45, // shield weight lost at a sprint
  SHIELD_BALL_SHIFT: 0.16, // u: the rendered ball moves away from the opponent...
  SHIELD_BALL_IN: 0.1, // ...and in closer to the boots
  // ---- Shoulder to shoulder: two rivals running side by side
  SHOULDER_LAT_MAX: 2.3, // u lateral gap: starts here...
  SHOULDER_LAT_FULL: 1.7, // ...full here (players never get closer than ~1.55)
  SHOULDER_LONG_MAX: 1.1, // u: no more than this far ahead / behind each other
  SHOULDER_MIN_SPEED: 3.5, // u/s both
  SHOULDER_ALIGN: 0.72, // cos of the angle between their runs
  // ---- Bumps: two players running into each other
  BUMP_DIST: 1.8, // u (the engine keeps them >= 1.55 apart)
  BUMP_MIN_CLOSING: 4.0, // u/s closing speed along the line between them
  BUMP_FULL_CLOSING: 10.0,
  BUMP_MIN_K: 0.3, // weaker shares of a bump get no reaction
  BUMP_RELEASE: 0.35, // u: they count as apart again only this much further than BUMP_DIST
  BUMP_COOLDOWN: 0.9, // s per player
  // ---- Hands on each other: two rivals this close (the engine keeps them >= 1.55 apart)
  GRAPPLE_RANGE: 2.45, // u: starts here...
  GRAPPLE_FULL: 1.8, // ...full here
  GRAPPLE_SLOW: 3.2, // u/s: both slower than this off the ball = jostling for position
  GRAPPLE_LOOSE_W: 0.5, // ...which is light away from the boxes with the ball on the turf (plain marking)
  GRAPPLE_CROSS_W: 0.35, // two men crossing at pace: a hand out, nothing more
  GRAPPLE_HIGH_BALL: 1.6, // u: ball above this = everyone under it fights for position
  GRAPPLE_RATE: 5.4, // rad/s: push / pull rhythm off the ball...
  GRAPPLE_RATE_BALL: 7.6, // ...and in a duel for it
  GRAPPLE_BEHIND_DOT: -0.2, // the carrier's man is this far behind him (cos): he grabs instead of pushing
  // ---- A keeper with the ball in his hands: rivals running at him pull out
  YIELD_RANGE: 3.3,
  YIELD_FULL: 2.1,
  // ---- A diving keeper clatters into whoever is in the way
  GK_CRASH_K: 0.92,
};

/** Grapple modes handed to the visuals (playerMesh.js _grappleLayer). */
export const GRAPPLE = { PUSH: 0, GRAB: 1, FEND: 2, JOSTLE: 3, YIELD: 4 };

const MAX_PAIR = 32; // players per snapshot the pair table has room for (12 + the sent off)

/** Pose amounts of the contact layers (playerMesh.js _contactLayer). */
export const CONTACT_POSE = {
  RATE: 7, // 1/s: shield / shoulder weights ease in and out
  SIDE_RATE: 6, // 1/s: the shielding side swaps through the middle
  SHIELD_CROUCH: 0.3, // knee bend (rad) that lowers the body
  SHIELD_PITCH: 0.06,
  SHIELD_LEAN: 0.1,
  SHIELD_ARM: -0.4, // arm out toward the opponent beside him: forward (armX)...
  SHIELD_ARM_BACK: 0.5, // ...reaching back when he is behind

  SHIELD_SPR: 1.1, // ...out to the side...
  SHIELD_ELB: 0.35, // ...elbow a little bent
  SHIELD_TWIST: 0.26, // shoulders turn his back toward the opponent
  SHIELD_HIPYAW: 0.1,
  SHIELD_ROLL: 0.07, // weight into him
  SHOULDER_ROLL: 0.13, // lean into the rival running beside him
  SHOULDER_TWIST: 0.07,
  SHOULDER_TUCK: 0.6, // the arm on his side tucks in (share of the arm splay removed)
  BUMP_DUR: 0.42, // s
  BUMP_ROLL: 0.26, // tip away from the hit
  BUMP_PITCH: 0.32,
  BUMP_DIP: 0.3, // knees give (rad)
  BUMP_ARMS: 0.45, // arms flare out
  BUMP_HEAD: 0.3,
  // the engine stops two players 1.55 apart (a gap between the bodies): on the hit the figure is thrown
  // BUMP_IN into the other man, then knocked BUMP_SHIFT back the way he was hit, and comes back
  BUMP_IN: 0.42,
  BUMP_SHIFT: 0.3,
  BUMP_HARD: 0.5, // strength from which he staggers: longer (x BUMP_HARD_DUR), arms wheeling
  BUMP_HARD_DUR: 1.55,
  // hands on a rival (GRAPPLE modes): rates, arm heights, how far the shoves move the bodies
  GRAPPLE_RATE: 8, // 1/s: weight
  GRAPPLE_DIR_RATE: 10, // 1/s: where the rival is
  GRAPPLE_ELEV: -0.18, // rad: hand at chest height
  GRAPPLE_ROLL: 0.09, // leans into him
  GRAPPLE_SHOVE: 0.07, // u: body rocked away when the rival shoves
  // ...and the same gap is closed while they have hold of each other: the figure steps this far toward a
  // rival in front of / behind him (the carrier less: his ball stays at his feet), a little toward one beside
  GRAPPLE_CLOSE: 0.34,
  GRAPPLE_CLOSE_FEND: 0.1,
  GRAPPLE_CLOSE_SIDE: 0.06,
  GRAPPLE_CROUCH: 0.16,
  GRAB_PITCH: 0.12, // the man chasing leans in to get hold of him
  GRAB_TUG: 0.08, // rad: the carrier's shoulders pulled back on each tug
  YIELD_PITCH: -0.14, // pulling out of the keeper: leans back, arms up and away
  YIELD_CROUCH: 0.22,
};

// First-touch animations. keys: player pose (playerMesh.js sampleKeys format), ball: the rendered ball's path
// in the body frame from the contact on (the first key is the contact; it starts from wherever the ball was
// drawn when he got it; `p` = hand over to the dribble spot). contact = authored time of the contact (the real
// one follows the ball's approach, everything after it keeps its timing). legs: which legs get only part of
// the weight when he receives on the run ('support' = the standing leg, 'both' = chest control).
const K = (t, p, e = 'io') => ({ t, p, e });
export const FIRST_TOUCH = {
  // low & slow: sole on the ball, eyes down
  sole: {
    dur: 0.36,
    contact: 0.09,
    fade: 0.2,
    legs: 'support',
    keys: [
      K(0, { legR: -0.25, kneeR: 0.35, legL: 0.02, kneeL: 0.14, nod: 0.22, armL: -0.15, sprL: 0.2, sprR: -0.2 }),
      K(0.09, { legR: -0.9, kneeR: 0.6, footR: -0.45, legL: 0.1, kneeL: 0.34, footL: -0.1, pitch: -0.05, lean: 0.06, armL: -0.4, sprL: 0.5, armR: 0.15, sprR: -0.38, elbL: 0.3, elbR: 0.3, nod: 0.45 }, 'out'),
      K(0.2, { legR: -0.72, kneeR: 0.8, footR: -0.3, legL: 0.12, kneeL: 0.36, pitch: -0.03, lean: 0.05, armL: -0.3, sprL: 0.4, sprR: -0.3, elbL: 0.25, elbR: 0.25, nod: 0.42 }),
      K(0.36, { legR: -0.1, kneeR: 0.2, nod: 0.2, sprL: 0.1, sprR: -0.1 }),
    ],
    ball: [
      { t: 0.09, x: -0.08, y: 0.44, z: 0.82, e: 'out' },
      { t: 0.2, x: -0.06, y: 0.44, z: 0.76, e: 'io' },
      { t: 0.36, p: 1, e: 'io' },
    ],
  },
  // low & slow from the side / on the run: inside of the boot, foot turned out
  inside: {
    dur: 0.34,
    contact: 0.08,
    fade: 0.18,
    legs: 'support',
    keys: [
      K(0, { legR: -0.2, kneeR: 0.3, hipYaw: -0.1, nod: 0.2, sprL: 0.2, sprR: -0.2 }),
      K(0.08, { legR: -0.6, legZR: 0.12, kneeR: 0.38, footR: -0.15, hipYaw: -0.34, twist: 0.12, legL: 0.08, kneeL: 0.3, armL: -0.35, sprL: 0.5, armR: 0.1, sprR: -0.42, elbL: 0.3, elbR: 0.25, nod: 0.4, head: -0.2, lean: 0.05 }, 'out'),
      K(0.18, { legR: -0.32, kneeR: 0.32, hipYaw: -0.2, twist: 0.06, legL: 0.06, kneeL: 0.24, armL: -0.25, sprL: 0.36, sprR: -0.3, nod: 0.32, head: -0.1 }),
      K(0.34, { nod: 0.15, sprL: 0.1, sprR: -0.1 }),
    ],
    ball: [
      { t: 0.08, x: -0.26, y: 0.44, z: 0.74, e: 'out' },
      { t: 0.16, x: -0.2, y: 0.44, z: 0.76, e: 'io' },
      { t: 0.34, p: 1, e: 'io' },
    ],
  },
  // low & hard: meet it, then give with it (boot withdraws, the body sits back a little)
  cushion: {
    dur: 0.42,
    contact: 0.06,
    fade: 0.24,
    legs: 'support',
    keys: [
      K(0, { legR: -0.3, kneeR: 0.2, armL: -0.3, sprL: 0.35, sprR: -0.35, nod: 0.2 }),
      K(0.06, { legR: -0.78, kneeR: 0.25, footR: -0.2, hipYaw: -0.25, legL: 0.1, kneeL: 0.36, pitch: -0.06, lean: -0.04, armL: -0.5, sprL: 0.72, armR: -0.2, sprR: -0.62, elbL: 0.4, elbR: 0.4, nod: 0.4 }, 'out'),
      K(0.2, { legR: -0.22, kneeR: 0.6, footR: -0.08, hipYaw: -0.12, legL: 0.16, kneeL: 0.5, footL: -0.12, pitch: -0.1, lean: -0.07, armL: -0.42, sprL: 0.62, armR: -0.15, sprR: -0.52, elbL: 0.35, elbR: 0.35, nod: 0.38 }, 'out'),
      K(0.42, { nod: 0.15, sprL: 0.1, sprR: -0.1 }),
    ],
    ball: [
      { t: 0.06, x: -0.16, y: 0.44, z: 0.98, e: 'lin' },
      { t: 0.2, x: -0.12, y: 0.44, z: 0.74, e: 'out' },
      { t: 0.42, p: 1, e: 'io' },
    ],
  },
  // knee to waist height: thigh up, it drops off in front of him
  thigh: {
    dur: 0.46,
    contact: 0.1,
    fade: 0.26,
    legs: 'support',
    keys: [
      K(0, { legR: -0.55, kneeR: 0.65, armL: -0.3, sprL: 0.4, sprR: -0.4, nod: 0.25 }),
      K(0.1, { legR: -1.38, kneeR: 1.45, footR: 0.35, legL: 0.05, kneeL: 0.28, pitch: -0.08, lean: -0.04, armL: -0.55, sprL: 0.78, armR: -0.45, sprR: -0.78, elbL: 0.45, elbR: 0.45, nod: 0.42 }, 'out'),
      K(0.22, { legR: -0.85, kneeR: 1.05, footR: 0.25, legL: 0.05, kneeL: 0.26, pitch: -0.05, armL: -0.4, sprL: 0.6, armR: -0.35, sprR: -0.6, elbL: 0.35, elbR: 0.35, nod: 0.48 }),
      K(0.46, { nod: 0.2, sprL: 0.1, sprR: -0.1 }),
    ],
    ball: [
      { t: 0.1, x: -0.1, y: 0.88, z: 0.8, e: 'out' },
      { t: 0.15, x: -0.08, y: 0.94, z: 0.86, e: 'out' },
      { t: 0.3, x: -0.04, y: 0.44, z: 1.0, e: 'io', ey: 'in' },
      { t: 0.46, p: 1, e: 'io' },
    ],
  },
  // chest height: lean back, arms wide, it drops down in front of him
  chest: {
    dur: 0.54,
    contact: 0.1,
    fade: 0.3,
    legs: 'both',
    keys: [
      K(0, { pitch: -0.06, lean: -0.03, armL: -0.4, sprL: 0.5, armR: -0.4, sprR: -0.5, nod: 0.15 }),
      K(0.1, { pitch: -0.22, lean: -0.14, nod: 0.42, armL: -0.7, sprL: 0.95, armR: -0.7, sprR: -0.95, elbL: 0.5, elbR: 0.5, legL: -0.12, legR: -0.12, kneeL: 0.32, kneeR: 0.32, footL: -0.12, footR: -0.12 }, 'out'),
      K(0.24, { pitch: -0.1, lean: -0.06, nod: 0.5, armL: -0.55, sprL: 0.8, armR: -0.55, sprR: -0.8, elbL: 0.45, elbR: 0.45, legL: -0.15, legR: -0.15, kneeL: 0.38, kneeR: 0.38, footL: -0.14, footR: -0.14 }),
      K(0.54, { nod: 0.2, sprL: 0.1, sprR: -0.1 }),
    ],
    ball: [
      { t: 0.1, x: 0, y: 1.12, z: 0.5, e: 'out' },
      { t: 0.2, x: 0, y: 1.02, z: 0.8, e: 'out', ey: 'out' },
      { t: 0.34, x: 0, y: 0.44, z: 1.0, e: 'io', ey: 'in' },
      { t: 0.54, p: 1, e: 'io' },
    ],
  },
};

/** Map real time since the gain to authored timeline time (the contact follows the ball's approach). */
export function firstTouchTime(def, t, tc) {
  return t < tc ? (t / tc) * def.contact : def.contact + (t - tc);
}

const PLAYING = 'playing';

/** Either penalty area. */
function inBox(x, z) {
  return Math.abs(x) > PITCH.HALF_LENGTH - PITCH.PENALTY_DEPTH && Math.abs(z) < PITCH.PENALTY_HALF_WIDTH;
}

/** cos of the angle between the carrier's run (his facing when he stands) and the unit direction (nx, nz) to a rival. */
function behindOf(p, nx, nz) {
  const vx = p.vel?.x || 0;
  const vz = p.vel?.z || 0;
  const sp = Math.hypot(vx, vz);
  const fx = sp > 1.5 ? vx / sp : Math.sin(p.yaw || 0);
  const fz = sp > 1.5 ? vz / sp : Math.cos(p.yaw || 0);
  return fx * nx + fz * nz;
}

/** Per player bookkeeping (one record per id, created once). */
function newRec() {
  return { bumpCd: 0, shieldSide: 1, shield: 0, shieldBehind: 0, shoulder: 0, shoulderSide: 0, g: 0, gx: 0, gz: 1, gMode: 0, gPhase: 0 };
}

export class BallContactDirector {
  constructor(ballVisual) {
    this.ballVisual = ballVisual;
    this.enabled = true;
    this._recs = new Map();
    this._pairIn = new Uint8Array(MAX_PAIR * MAX_PAIR); // pairs (i, j) in contact last frame
    this._prevOwnerId = null;
    this._ownerVisual = null;
    this._ownerState = null;
    this._ownerShield = 0; // carrier's shield target this frame (drops the dribble touches)
    this._time = 0; // push / pull rhythm clock
    this.onBump = null; // (strength 0..1) => void: the player the human controls was bumped (haptics)
    this._shieldSide = 0;
    // previous frame's physics ball (the state the ball was in when it was received)
    this._pbx = 0;
    this._pby = 0;
    this._pbz = 0;
    this._pvx = 0;
    this._pvy = 0;
    this._pvz = 0;
    this._hasPrev = false;
    // first touch in progress
    this._ft = null;
    this._ftRec = { kind: null, def: null, t: 0, tc: 0.1, sx: 0, sy: 0, sz: 0, mirror: false, ownerId: null };
    // rendered ball offset (world) = target + residual
    this._amp = 0;
    this._lead = 0;
    this._tx = 0;
    this._ty = 0;
    this._tz = 0;
    this._rx = 0;
    this._ry = 0;
    this._rz = 0;
    this._modeOwner = null; // carrier / first touch the target was computed for (switch detection)
    this._modeFt = null;
    this._grip = { x: 0, y: 0, z: 0 }; // a keeper's throwing hand (playerMesh handGrip) / the ball of his punt
    this._hb = { fwd: 0, right: 0, y: 0 };
    this.offset = { x: 0, y: 0, z: 0 };
    this._body = { x: 0, y: 0, z: 0 };
    // debug (?debug=1): last few events, for tests
    this.log = null;
    try {
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
        this.log = [];
        window.__ballContact = this;
      }
    } catch {
      /* no window */
    }
  }

  _rec(id) {
    let r = this._recs.get(id);
    if (!r) {
      r = newRec();
      this._recs.set(id, r);
    }
    return r;
  }

  _note(evt) {
    if (!this.log) return;
    this.log.push(evt);
    if (this.log.length > 40) this.log.shift();
  }

  reset() {
    this._ft = null;
    this._prevOwnerId = null;
    this._hasPrev = false;
    this._amp = 0;
    this._lead = 0;
    this._pairIn.fill(0);
    this._tx = this._ty = this._tz = 0;
    this._rx = this._ry = this._rz = 0;
    this._modeOwner = null;
    this._modeFt = null;
    this.offset.x = this.offset.y = this.offset.z = 0;
  }

  /**
   * Before the players sync: first touches and body contact. findVisual(pState) -> LegoPlayerVisual | null.
   */
  preUpdate(match, step, findVisual) {
    const T = BALL_CONTACT_TUNING;
    const players = match?.players;
    const ball = match?.ball;
    if (!this.enabled || !players || !ball?.pos) {
      this._ownerVisual = null;
      this._ownerState = null;
      return;
    }
    const live = match.phase === PLAYING && !match.paused;

    // ---- Ball owner
    let owner = null;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.hasBall && !p.hidden) {
        owner = p;
        break;
      }
    }
    const ownerVisual = owner ? findVisual(owner) : null;
    const ownerId = owner ? owner.id : null;

    // the physics ball jumped (kickoff, set piece, replay cut): nothing carries over
    const bx = ball.pos.x;
    const by = ball.pos.y;
    const bz = ball.pos.z;
    if (this._hasPrev && Math.hypot(bx - this._pbx, bz - this._pbz) > T.TELEPORT_DIST) this.reset();

    // ---- First touch: possession gained from a free ball (a pass, a loose ball)
    if (owner && ownerId !== this._prevOwnerId) {
      this._ft = null;
      if (live && this._hasPrev && this._prevOwnerId == null && ownerVisual) this._tryFirstTouch(owner, ownerVisual);
      else if (this._prevOwnerId != null) this._note({ type: 'ftSkip', reason: 'won off a player' });
    } else if (!owner) {
      this._ft = null;
    }
    if (this._ft && (this._ft.ownerId !== ownerId || !ownerVisual || ownerVisual._ft == null)) this._ft = null;
    this._prevOwnerId = ownerId;
    this._ownerVisual = ownerVisual;
    this._ownerState = owner;

    // ---- Body contact
    this._bodyContact(players, findVisual, step, live, owner, match);

    this._pbx = bx;
    this._pby = by;
    this._pbz = bz;
    this._pvx = ball.vel?.x || 0;
    this._pvy = ball.vel?.y || 0;
    this._pvz = ball.vel?.z || 0;
    this._hasPrev = true;
  }

  _tryFirstTouch(owner, visual) {
    const T = BALL_CONTACT_TUNING;
    if (owner.isGK || owner.gkPose) return this._skip('keeper'); // keepers' catches / saves have their own handling
    if (owner.skillMove || owner.aerial) return this._skip('move');
    if ((owner.kickTimer || 0) > 0 || (owner.tackleTimer || 0) > 0 || (owner.stunTimer || 0) > 0) return this._skip('action');
    if (visual.poseOverride) return this._skip('pose');

    // where the ball was drawn last frame, in his body frame
    const bp = this.ballVisual?.ballPivot?.position;
    const sxw = bp ? bp.x : this._pbx;
    const syw = bp ? bp.y : this._pby;
    const szw = bp ? bp.z : this._pbz;
    const root = visual.root.position;
    const yaw = visual.curYaw;
    const sn = Math.sin(yaw);
    const cs = Math.cos(yaw);
    const dx = sxw - root.x;
    const dz = szw - root.z;
    const fz = dx * sn + dz * cs;
    const lx = dx * cs - dz * sn;
    if (Math.hypot(dx, dz) > T.FT_MAX_START_DIST || fz < T.FT_MIN_FRONT) return this._skip('behind / far');

    // the ball as it arrived: height and speed relative to him
    const y = this._pby;
    const pvx = owner.vel?.x || 0;
    const pvz = owner.vel?.z || 0;
    const rel = Math.hypot(this._pvx - pvx, this._pvz - pvz);
    const run = Math.hypot(pvx, pvz);
    let kind;
    if (y >= T.FT_CHEST_Y) kind = 'chest';
    else if (y >= T.FT_THIGH_Y) kind = 'thigh';
    else if (rel >= T.FT_HARD_SPEED) kind = 'cushion';
    else if (rel < T.FT_SOLE_MAX_SPEED && run < T.FT_SOLE_MAX_RUN && Math.abs(lx) < fz * 0.8) kind = 'sole';
    else kind = 'inside';
    const def = FIRST_TOUCH[kind];

    // touching foot: the side the ball comes in on, else his strong foot
    const mirror = kind === 'chest' ? false : lx > 0.3 ? true : lx < -0.3 ? false : Boolean(visual.leftFooted);
    const c = def.ball[0];
    const cx = mirror ? -c.x : c.x;
    const dist = Math.hypot(lx - cx, syw - c.y, fz - c.z);
    const tc = Math.min(T.FT_CONTACT_MAX, Math.max(T.FT_CONTACT_MIN, dist / Math.max(rel, T.FT_MIN_APPROACH)));

    const ft = this._ftRec;
    ft.kind = kind;
    ft.def = def;
    ft.t = 0;
    ft.tc = tc;
    ft.sx = lx;
    ft.sy = syw;
    ft.sz = fz;
    ft.mirror = mirror;
    ft.ownerId = owner.id;
    this._ft = ft;
    visual.playFirstTouch(kind, mirror, tc);
    this._note({ type: 'firstTouch', kind, id: owner.id, y: Math.round(y * 100) / 100, rel: Math.round(rel * 10) / 10, tc: Math.round(tc * 1000) / 1000 });
  }

  _skip(reason) {
    this._note({ type: 'ftSkip', reason });
  }

  _bodyContact(players, findVisual, step, live, owner, match) {
    const T = BALL_CONTACT_TUNING;
    const n = Math.min(players.length, MAX_PAIR);
    this._time += step;
    // a dead ball (corner, free kick, throw-in): no bumps or shielding, but they still fight for position
    const dead = !live && match?.phase === 'set_piece' && !match.paused;
    const takerId = dead ? match.setPiece?.takerId ?? null : null;
    const ballHigh = (match?.ball?.pos?.y || 0) > T.GRAPPLE_HIGH_BALL;
    // cooldowns + clear this frame's targets
    for (let i = 0; i < n; i++) {
      const r = this._rec(players[i].id);
      if (r.bumpCd > 0) r.bumpCd -= step;
      r.shield = 0;
      r.shoulder = 0;
      r.shoulderSide = 0;
      r.g = 0;
    }
    this._ownerShield = 0;
    if (live) {
      // Shielding: the carrier's nearest opponent close behind / beside him
      if (owner && !owner.hidden && !(owner.isGK && owner.gkPose === 'hold')) {
        const ox = owner.pos.x;
        const oz = owner.pos.z;
        const fx = Math.sin(owner.yaw || 0);
        const fz = Math.cos(owner.yaw || 0);
        let best = Infinity;
        let bestLat = 0;
        let bestDot = 0;
        for (let i = 0; i < n; i++) {
          const q = players[i];
          if (q.team === owner.team || q.hidden || q.sentOff) continue;
          const dx = q.pos.x - ox;
          const dz = q.pos.z - oz;
          const d = Math.hypot(dx, dz);
          if (d >= T.SHIELD_RANGE || d < 1e-3 || d >= best) continue;
          const dot = (dx * fx + dz * fz) / d;
          if (dot > T.SHIELD_FRONT_DOT) continue; // in front of him: a duel, not shielding
          best = d;
          bestLat = (dx * fz - dz * fx) / d; // + = on his left
          bestDot = dot;
        }
        if (best < Infinity) {
          const r = this._rec(owner.id);
          const near = smoothstep(T.SHIELD_RANGE, T.SHIELD_FULL, best);
          const front = 1 - smoothstep(T.SHIELD_FRONT_DOT - 0.35, T.SHIELD_FRONT_DOT, bestDot);
          const fast = 1 - T.SHIELD_FAST_FADE * smoothstep(5, 9.5, owner.speed || 0);
          // ZASTAWIENIE PIŁKI (players[].shield, shielding.js): held on purpose, the full crouch whenever a man is near
          const w = owner.shield ? Math.max(near * front * fast, near) : near * front * fast;
          // side with hysteresis (straight behind him: keep the side he had)
          if (bestLat > 0.22) r.shieldSide = 1;
          else if (bestLat < -0.22) r.shieldSide = -1;
          r.shield = w;
          r.shieldBehind = clamp01(-bestDot);
          this._ownerShield = w;
          this._shieldSide = r.shieldSide;
        }
      }
    }
    if (live || dead) {
      // A keeper with the ball in his hands: rivals closing on him pull out
      if (live && owner && owner.isGK && owner.gkPose === 'hold' && !owner.hidden) {
        for (let i = 0; i < n; i++) {
          const q = players[i];
          if (q.team === owner.team || q.isGK || q.hidden || q.sentOff) continue;
          const dx = owner.pos.x - q.pos.x;
          const dz = owner.pos.z - q.pos.z;
          const d = Math.hypot(dx, dz);
          if (d >= T.YIELD_RANGE || d < 1e-3) continue;
          const r = this._rec(q.id);
          r.g = smoothstep(T.YIELD_RANGE, T.YIELD_FULL, d);
          r.gx = dx / d;
          r.gz = dz / d;
          r.gMode = GRAPPLE.YIELD;
          r.gPhase = 0;
        }
      }
      // Pairs: hands on each other, shoulder to shoulder, bumps
      for (let i = 0; i < n; i++) {
        const a = players[i];
        if (a.hidden || a.sentOff) continue;
        for (let j = i + 1; j < n; j++) {
          const b = players[j];
          if (b.hidden || b.sentOff) continue;
          const dx = b.pos.x - a.pos.x;
          const dz = b.pos.z - a.pos.z;
          const d2 = dx * dx + dz * dz;
          const pi = i * MAX_PAIR + j;
          if (d2 > T.SHOULDER_LAT_MAX * T.SHOULDER_LAT_MAX + T.SHOULDER_LONG_MAX * T.SHOULDER_LONG_MAX) {
            this._pairIn[pi] = 0;
            continue;
          }
          const d = Math.sqrt(d2) || 1e-4;
          // in contact (hysteresis): a bump only when they run into each other, not while they stay together
          const wasIn = this._pairIn[pi] === 1;
          const isIn = d < (wasIn ? T.BUMP_DIST + T.BUMP_RELEASE : T.BUMP_DIST);
          this._pairIn[pi] = isIn ? 1 : 0;
          const nx = dx / d;
          const nz = dz / d;
          const avx = a.vel?.x || 0;
          const avz = a.vel?.z || 0;
          const bvx = b.vel?.x || 0;
          const bvz = b.vel?.z || 0;
          // a diving / smothering keeper goes through whoever is in his way
          if (live && isIn && !wasIn && a.isGK !== b.isGK) {
            const gk = a.isGK ? a : b;
            const other = a.isGK ? b : a;
            if (this._gkFlying(gk) && this._bumpable(other)) {
              const ro = this._rec(other.id);
              if (ro.bumpCd <= 0) {
                ro.bumpCd = T.BUMP_COOLDOWN;
                const sgn = a.isGK ? 1 : -1; // away from the keeper
                findVisual(other)?.triggerBump?.(nx * sgn, nz * sgn, T.GK_CRASH_K);
                if (other.isControlled) this.onBump?.(T.GK_CRASH_K);
                this._note({ type: 'gkCrash', id: other.id });
              }
            }
          }
          // hands on each other: two rivals within reach
          if (a.team !== b.team && !a.isGK && !b.isGK && d < T.GRAPPLE_RANGE && a.id !== takerId && b.id !== takerId) {
            const sa0 = a.speed || Math.hypot(avx, avz);
            const sb0 = b.speed || Math.hypot(bvx, bvz);
            const onBall = Boolean(a.hasBall || b.hasBall);
            const slow = sa0 < T.GRAPPLE_SLOW && sb0 < T.GRAPPLE_SLOW;
            let ctx;
            if (onBall) ctx = 1;
            else if (slow) ctx = dead || ballHigh || inBox((a.pos.x + b.pos.x) * 0.5, (a.pos.z + b.pos.z) * 0.5) ? 1 : T.GRAPPLE_LOOSE_W;
            else ctx = (avx * bvx + avz * bvz) / (sa0 * sb0 || 1) > 0.6 ? 0.9 : T.GRAPPLE_CROSS_W;
            const w = smoothstep(T.GRAPPLE_RANGE, T.GRAPPLE_FULL, d) * ctx;
            if (w > 0.02) {
              const phase = this._time * (onBall ? T.GRAPPLE_RATE_BALL : T.GRAPPLE_RATE) + ((i * 7 + j * 13) % 9) * 0.7;
              let ma = slow && !onBall ? GRAPPLE.JOSTLE : GRAPPLE.PUSH;
              let mb = ma;
              if (a.hasBall) {
                ma = GRAPPLE.FEND;
                mb = behindOf(a, nx, nz) < T.GRAPPLE_BEHIND_DOT ? GRAPPLE.GRAB : GRAPPLE.PUSH;
              } else if (b.hasBall) {
                mb = GRAPPLE.FEND;
                ma = behindOf(b, -nx, -nz) < T.GRAPPLE_BEHIND_DOT ? GRAPPLE.GRAB : GRAPPLE.PUSH;
              }
              const ra = this._rec(a.id);
              const rb = this._rec(b.id);
              if (w > ra.g) {
                ra.g = w;
                ra.gx = nx;
                ra.gz = nz;
                ra.gMode = ma;
                ra.gPhase = phase;
              }
              if (w > rb.g) {
                rb.g = w;
                rb.gx = -nx;
                rb.gz = -nz;
                rb.gMode = mb;
                rb.gPhase = phase + Math.PI; // they shove in turns
              }
            }
          }
          if (!live) continue;
          // bump: running into each other (closing speed along the line between them)
          const closing = (avx - bvx) * nx + (avz - bvz) * nz;
          if (isIn && !wasIn && closing > T.BUMP_MIN_CLOSING) {
            const ra = this._rec(a.id);
            const rb = this._rec(b.id);
            const strength = 0.3 + 0.7 * smoothstep(T.BUMP_MIN_CLOSING, T.BUMP_FULL_CLOSING, closing);
            // the one who was run into takes more of it
            const inA = Math.max(0, -(bvx * nx + bvz * nz)) + 0.5;
            const inB = Math.max(0, avx * nx + avz * nz) + 0.5;
            const sum = inA + inB;
            const ka = strength * (0.35 + 0.65 * (inA / sum));
            const kb = strength * (0.35 + 0.65 * (inB / sum));
            if (ka >= T.BUMP_MIN_K && ra.bumpCd <= 0 && this._bumpable(a)) {
              ra.bumpCd = T.BUMP_COOLDOWN;
              const va = findVisual(a);
              const k = ka;
              va?.triggerBump?.(-nx, -nz, k);
              if (a.isControlled) this.onBump?.(k);
              this._note({ type: 'bump', id: a.id, k: Math.round(k * 100) / 100 });
            }
            if (kb >= T.BUMP_MIN_K && rb.bumpCd <= 0 && this._bumpable(b)) {
              rb.bumpCd = T.BUMP_COOLDOWN;
              const vb = findVisual(b);
              const k = kb;
              vb?.triggerBump?.(nx, nz, k);
              if (b.isControlled) this.onBump?.(k);
              this._note({ type: 'bump', id: b.id, k: Math.round(k * 100) / 100 });
            }
          }
          // shoulder to shoulder: rivals running the same way, side by side
          if (a.team === b.team || a.isGK || b.isGK) continue;
          const sa = a.speed || Math.hypot(avx, avz);
          const sb = b.speed || Math.hypot(bvx, bvz);
          if (sa < T.SHOULDER_MIN_SPEED || sb < T.SHOULDER_MIN_SPEED) continue;
          const align = (avx * bvx + avz * bvz) / (sa * sb || 1);
          if (align < T.SHOULDER_ALIGN) continue;
          // run direction (mean of both)
          let mx = avx / sa + bvx / sb;
          let mz = avz / sa + bvz / sb;
          const ml = Math.hypot(mx, mz) || 1;
          mx /= ml;
          mz /= ml;
          const along = dx * mx + dz * mz;
          const lat = dx * mz - dz * mx; // b on a's left (+) / right (-) of the run
          const alat = Math.abs(lat);
          if (Math.abs(along) > T.SHOULDER_LONG_MAX || alat > T.SHOULDER_LAT_MAX) continue;
          const w =
            smoothstep(T.SHOULDER_LAT_MAX, T.SHOULDER_LAT_FULL, alat) *
            (1 - smoothstep(T.SHOULDER_LONG_MAX * 0.5, T.SHOULDER_LONG_MAX, Math.abs(along))) *
            smoothstep(T.SHOULDER_MIN_SPEED, T.SHOULDER_MIN_SPEED + 2.5, Math.min(sa, sb));
          if (w <= 0.01) continue;
          const ra = this._rec(a.id);
          const rb = this._rec(b.id);
          const side = lat >= 0 ? 1 : -1; // relative to the run; facing ~ run while sprinting
          if (w > ra.shoulder) {
            ra.shoulder = w;
            ra.shoulderSide = side;
          }
          if (w > rb.shoulder) {
            rb.shoulder = w;
            rb.shoulderSide = -side;
          }
        }
      }
    }
    // hand the targets to the visuals
    for (let i = 0; i < n; i++) {
      const p = players[i];
      if (p.hidden) continue;
      const v = findVisual(p);
      if (!v?.setBodyContact) continue;
      const r = this._rec(p.id);
      v.setBodyContact(r.shield, r.shieldSide, r.shoulder, r.shoulderSide, r.shieldBehind);
      v.setGrapple?.(r.g, r.gx, r.gz, r.gMode, r.gPhase);
    }
  }

  /** A keeper in the air or going down at someone's feet. */
  _gkFlying(p) {
    return (p.diveTimer || 0) > 0 || p.gkPose === 'dive' || p.gkPose === 'smother' || p.animState === 'dive';
  }

  _bumpable(p) {
    if (p.isGK && (p.gkPose || (p.diveTimer || 0) > 0)) return false;
    return !((p.tackleTimer || 0) > 0 || (p.stunTimer || 0) > 0 || p.skillMove || p.aerial);
  }

  /**
   * After the players sync: the rendered ball's offset from the physics ball (world units). The returned
   * object is reused every frame.
   */
  ballOffset(match, step) {
    const T = BALL_CONTACT_TUNING;
    const out = this.offset;
    const ball = match?.ball;
    if (!this.enabled || !ball?.pos) {
      out.x = out.y = out.z = 0;
      return out;
    }
    const owner = this._ownerState;
    const v = this._ownerVisual;

    // ---- Target offset in the carrier's body frame: dribble touches + shielding
    let tx = 0;
    let ty = 0;
    let tz = 0;
    const ft = this._ft;
    // A keeper winding up a throw / roll (kickWind.js): the drawn ball sits in his throwing hand, wherever
    // the smoothed pose has it (the physics ball rides HANDS_PATH close by). A punt: the same path as the
    // physics ball, but about the drawn body (his smoothed facing), so it stays between his hands and drops
    // onto his boot while he is still turning onto the kick
    const handsKind = owner && v && owner.isGK && (owner.kickContactIn || 0) > 0 ? owner.kickKind : null;
    let grip = null;
    if ((handsKind === 'throw' || handsKind === 'roll') && v.handGrip) {
      grip = v.handGrip(this._grip, ball.radius || 0.44);
    } else if (handsKind === 'punt') {
      const hb = handsBallAt('punt', clamp01(1 - owner.kickContactIn / handsWindSec('punt')), this._hb);
      const sn = Math.sin(v.curYaw);
      const cs = Math.cos(v.curYaw);
      grip = this._grip;
      grip.x = v.root.position.x + sn * hb.fwd - cs * hb.right;
      grip.y = hb.y;
      grip.z = v.root.position.z + cs * hb.fwd + sn * hb.right;
    }
    if (grip) {
      tx = grip.x - ball.pos.x;
      ty = grip.y - ball.pos.y;
      tz = grip.z - ball.pos.z;
    }
    const carried = Boolean(
      owner && v && !grip && !(owner.isGK && owner.gkPose) && !owner.skillMove && !owner.aerial
    );
    if (carried) {
      const speed = owner.speed || Math.hypot(owner.vel?.x || 0, owner.vel?.z || 0);
      // PIŁKA ODKLEJONA (game/dribbleTouch.js): the ball already runs ahead and comes back by itself, drawn as it is
      const rolls = ball.touchSeq != null && !owner.isGK && speed >= 2;
      const touchOn = v.dribbleTouchK > 0 && !ft && !rolls;
      const ampT = touchOn
        ? (T.DRIBBLE_AMP_JOG + (T.DRIBBLE_AMP_SPRINT - T.DRIBBLE_AMP_JOG) * smoothstep(T.DRIBBLE_SPEED_JOG, T.DRIBBLE_SPEED_SPRINT, speed)) *
          smoothstep(T.DRIBBLE_SPEED_MIN, T.DRIBBLE_SPEED_JOG, speed) *
          (1 - clamp01(this._ownerShield))
        : 0;
      this._amp += (ampT - this._amp) * (1 - Math.exp(-T.DRIBBLE_AMP_RATE * step));
      const u = v.dribbleTouchU || 0;
      // g: kicked away at the touch (u = 0), rolls out, eased back by the next one (mean 0.5625, peak 1 at u = 1/3)
      const g = 6.75 * u * (1 - u) * (1 - u);
      const bodyZ = this._amp * (g - T.DRIBBLE_PULLBACK);
      const hop = T.DRIBBLE_HOP * (this._amp / T.DRIBBLE_AMP_SPRINT) * smoothstep(0.6, 1, this._amp / T.DRIBBLE_AMP_SPRINT) * Math.sin(Math.PI * Math.min(1, u * 2));
      // shielding: ball away from the opponent, in closer to the boots
      const sw = clamp01(v._contact ? v._contact.shield : this._ownerShield);
      const side = v._contact ? v._contact.shieldSide : this._shieldSide;
      const bodyX = -side * T.SHIELD_BALL_SHIFT * sw;
      const bodyZ2 = bodyZ - T.SHIELD_BALL_IN * sw;
      const yaw = v.curYaw;
      const sn = Math.sin(yaw);
      const cs = Math.cos(yaw);
      tx = bodyZ2 * sn + bodyX * cs;
      tz = bodyZ2 * cs - bodyX * sn;
      ty = hop;
      // running a curve, the drawn body faces the run ahead of the engine yaw that places the physics ball
      // (playerMesh.js YAW_TRACK_*): the drawn ball comes round with it and stays in front of his boots
      const leadT = rolls ? 0 : Math.max(-0.6, Math.min(0.6, v.yawLead || 0));
      this._lead = ball.touchSeq != null ? this._lead + (leadT - this._lead) * (1 - Math.exp(-T.DRIBBLE_AMP_RATE * step)) : leadT;
      const lead = Math.abs(this._lead) > 1e-3 ? this._lead : 0;
      if (lead) {
        const rx = ball.pos.x - v.root.position.x;
        const rz = ball.pos.z - v.root.position.z;
        const cl = Math.cos(lead);
        const sl = Math.sin(lead);
        tx += rx * cl + rz * sl - rx;
        tz += rz * cl - rx * sl - rz;
      }

      // ---- First touch: the ball's own path, handed over to the dribble spot at the end
      if (ft) {
        ft.t += step;
        const def = ft.def;
        const ta = firstTouchTime(def, ft.t, ft.tc);
        if (ta >= def.dur) {
          this._ft = null;
        } else {
          const root = v.root.position;
          // dribble spot (physics + touches) in the body frame
          const pdx = ball.pos.x + tx - root.x;
          const pdz = ball.pos.z + tz - root.z;
          const px = pdx * cs - pdz * sn;
          const pz = pdx * sn + pdz * cs;
          const py = Math.max(ball.radius || 0.44, ball.pos.y + ty);
          const b = this._sampleBall(ft, ta, px, py, pz);
          // back to world, as an offset from the physics ball
          tx = root.x + b.z * sn + b.x * cs - ball.pos.x;
          tz = root.z + b.z * cs - b.x * sn - ball.pos.z;
          ty = b.y - ball.pos.y;
        }
      }
    } else {
      this._amp = 0;
      this._ft = null;
    }

    // ---- A switch (new carrier, ball played / lost, skill move, first touch over) would make the drawn ball
    // jump: the difference fades out through the residual instead. Within one mode the target is continuous.
    const modeOwner = carried ? owner.id : grip ? 'grip' : null;
    const modeFt = this._ft ? this._ft : null;
    if (modeOwner !== this._modeOwner || modeFt !== this._modeFt) {
      if (modeFt && modeFt.t <= step + 1e-6) {
        // a first touch starts from where the ball was drawn (old residual included)
        this._rx = this._ry = this._rz = 0;
      } else {
        this._rx += this._tx - tx;
        this._ry += this._ty - ty;
        this._rz += this._tz - tz;
      }
      this._modeOwner = modeOwner;
      this._modeFt = modeFt;
    }
    const k = Math.exp(-T.RESIDUAL_RATE * step);
    this._rx *= k;
    this._ry *= k;
    this._rz *= k;
    this._tx = tx;
    this._ty = ty;
    this._tz = tz;
    out.x = tx + this._rx;
    out.y = ty + this._ry;
    out.z = tz + this._rz;
    return out;
  }

  /** Rendered ball on the first-touch path at authored time ta (body frame); (px, py, pz) = the dribble spot. */
  _sampleBall(ft, ta, px, py, pz) {
    const keys = ft.def.ball;
    const o = this._body;
    const m = ft.mirror ? -1 : 1;
    // segment: start (where it was drawn) -> contact -> ... -> dribble spot
    let ax = ft.sx;
    let ay = ft.sy;
    let az = ft.sz;
    let at = 0;
    for (let i = 0; i < keys.length; i++) {
      const kk = keys[i];
      const bx = kk.p ? px : kk.x * m;
      const by = kk.p ? py : kk.y;
      const bz = kk.p ? pz : kk.z;
      if (ta <= kk.t || i === keys.length - 1) {
        const u = clamp01((ta - at) / Math.max(1e-4, kk.t - at));
        const e = EASE[kk.e] || EASE.io;
        const ey = EASE[kk.ey] || e;
        const uxz = e(u);
        const uy = ey(u);
        o.x = ax + (bx - ax) * uxz;
        o.y = ay + (by - ay) * uy;
        o.z = az + (bz - az) * uxz;
        return o;
      }
      ax = bx;
      ay = by;
      az = bz;
      at = kk.t;
    }
    o.x = px;
    o.y = py;
    o.z = pz;
    return o;
  }
}

/**
 * ZŁOTY WOLEJ (game/goldenVolley.js), presentation only: a ball dropping into the controlled man's volley
 * reach gets a ring on the grass under the spot where it will be hit. The ring shrinks onto a thin target
 * circle as the ball comes in and turns gold for the last GOLDEN_VOLLEY_TUNING.WINDOW_SEC: a shoot press then
 * is a "złoty wolej" (feedback only, the strike is the same). Predicted from the snapshot (pos / vel), so it
 * works offline and online alike; `lead` (s) moves the gold window earlier online, where the picture runs
 * behind the server by the interpolation delay + half the ping. Several rings for local co-op.
 */
export class VolleyRing {
  constructor(parent, max = 2) {
    this.group = new THREE.Group();
    this.group.name = 'volleyRings';
    parent.add(this.group);
    this.rings = [];
    for (let i = 0; i < max; i++) {
      const outerGeo = new THREE.RingGeometry(0.86, 1, 48);
      outerGeo.rotateX(-Math.PI / 2);
      const outerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const outer = new THREE.Mesh(outerGeo, outerMat);
      outer.renderOrder = 4;
      const targetGeo = new THREE.RingGeometry(0.4, 0.46, 40);
      targetGeo.rotateX(-Math.PI / 2);
      const targetMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const target = new THREE.Mesh(targetGeo, targetMat);
      target.renderOrder = 4;
      const g = new THREE.Group();
      g.add(outer, target);
      g.visible = false;
      this.group.add(g);
      this.rings.push({ g, outer, target, x: 0, z: 0, a: 0, live: false, gold: 0 });
    }
    this._gold = new THREE.Color(0xffc21a);
    this._white = new THREE.Color(0xffffff);
  }

  /**
   * match: the snapshot the scene draws; lead: seconds the picture runs behind the engine (online);
   * show: false in replays / film cameras / ceremonies (the rings fade out); team: only that side's man
   * (online: this device's side; null = every controlled man, local co-op).
   */
  update(match, dt, lead = 0, show = true, team = null) {
    const G = GOLDEN_VOLLEY_TUNING;
    const ball = match?.ball;
    const players = match?.players || [];
    let free = show && match?.phase === 'playing' && !match.paused && ball && !ball.shotInFlight && ball.pos.y > 0.35;
    if (free) for (let i = 0; i < players.length; i++) if (players[i].hasBall) { free = false; break; }
    let n = 0;
    if (free) {
      for (let i = 0; i < players.length && n < this.rings.length; i++) {
        const p = players[i];
        if (!p.isControlled || p.isGK || p.hidden || p.sentOff || (team && p.team !== team)) continue;
        const hit = predictVolleyContact(ball, p);
        if (!hit) continue;
        this._place(this.rings[n++], hit, G, lead, dt);
      }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (i >= n) r.live = false;
      if (!r.live) {
        r.a = Math.max(0, r.a - dt * 7);
        if (r.a <= 0) {
          r.g.visible = false;
          continue;
        }
        r.outer.material.opacity = 0.8 * r.a;
        r.target.material.opacity = 0.55 * r.a;
      }
    }
  }

  _place(r, hit, G, lead, dt) {
    const fresh = !r.live && r.a <= 0;
    r.live = true;
    r.g.visible = true;
    // (smoothed: the prediction jitters a little frame to frame, and more online)
    const k = fresh ? 1 : 1 - Math.exp(-dt * 22);
    r.x += (hit.x - r.x) * k;
    r.z += (hit.z - r.z) * k;
    r.g.position.set(r.x, 0.035, r.z);
    // t on this device's clock: the engine sees the ball `lead` s further on
    const t = Math.max(0, hit.t - lead);
    const u = Math.min(1, t / G.RING_LOOKAHEAD);
    const s = 0.46 + 1.15 * u; // closes onto the target circle at contact
    r.outer.scale.set(s, 1, s);
    const inGold = t <= G.WINDOW_SEC;
    r.gold += ((inGold ? 1 : 0) - r.gold) * (inGold ? 1 : Math.min(1, dt * 10));
    r.a = Math.min(1, r.a + dt * 6);
    const pulse = inGold ? 0.85 + 0.15 * Math.sin(performance.now() * 0.05) : 1;
    r.outer.material.color.copy(this._white).lerp(this._gold, r.gold);
    r.target.material.color.copy(this._white).lerp(this._gold, r.gold);
    r.outer.material.opacity = (0.55 + 0.4 * r.gold) * r.a * pulse;
    r.target.material.opacity = (0.4 + 0.5 * r.gold) * r.a;
  }

  dispose() {
    for (const r of this.rings) {
      r.outer.geometry.dispose();
      r.outer.material.dispose();
      r.target.geometry.dispose();
      r.target.material.dispose();
    }
    this.group.removeFromParent();
  }
}
