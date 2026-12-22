// PRZYJĘCIE KIERUNKOWE: what the receiver does with the first touch decides the duel.
//
//   - the stick pushed the way he wants to go just before the pass arrives (PERFECT_MIN..PERFECT_MAX s ahead of
//     it): the ball goes out of his feet that way, he sets off with it, and the man marking him may be left
//     standing (feintedTimer, as after a zwód);
//   - a direction held for longer still takes the ball that way, but the marker has read it;
//   - changed in the very last moment, on a hard ball, turning it square, under pressure or with a poor
//     technique: the ball may bounce off him and is anybody's;
//   - no stick: he kills it where he stands, as before.
// The computer's players do it too: with a marker on their back they take the ball away from him, and they too
// may miscontrol a hard one. A human's man is never put off balance by it, only the ball is taken away from him.
//
// OFFLINE ONLY: MatchEngine.firstTouch (main.js sets it; the online server never does).
// Tested by scripts/test_first_touch.mjs, balance: scripts/sim_rhythm.mjs.
import { clamp } from './physics.js';
import { technique } from './dribbleTouch.js';
import { SKILL_MOVE_TUNING } from './skillMoves.js';

export const FIRST_TOUCH = Object.freeze({
  PERFECT_MIN: 0.07, // s: the direction was chosen this long before the ball came...
  PERFECT_MAX: 0.45,
  SAME_COS: 0.8, // the stick still means the same direction
  MIN_SPEED: 4, // u/s: a slower ball just arrives
  PUSH_JOG: 0.75, // u: how far the touch puts the ball beyond his feet
  PUSH_SPRINT: 1.15, // (SPOT + this x BURST stays inside TOUCH.LOSE)
  BURST: 1.15, // the perfect one: more of the way at once
  RUN_JOG: 3.4, // u/s: he goes with it
  RUN_SPRINT: 5.6,
  // the marker
  MARK_DIST: 3.0,
  MARK_COS: 0.72, // the touch has to go past him, not into him
  WRONG_PERFECT: 0.72, // chance factors (the formula of a zwód, SKILL_MOVE_TUNING.WRONG_FOOT_*)
  WRONG_HELD: 0.2,
  FEINT_STUN: 0.3,
  FEINT_OUT: 0.8,
  // it bounces off him
  HEAVY_BASE: 0.012,
  HEAVY_TECH: 0.2, // worst technique on a ball struck at HARD
  SOFT: 9, // u/s
  HARD: 21,
  HEAVY_LATE: 0.07, // the direction changed too late
  HEAVY_PRESS: 0.05, // a rival within PRESS_DIST
  PRESS_DIST: 1.7,
  HEAVY_PERFECT: 0.2, // x
  HEAVY_TRAP: 0.5, // x, no direction asked for
  HEAVY_AI: 0.8, // x
  HEAVY_MAX: 0.3,
  BOUNCE_MIN: 4.2, // u/s
  BOUNCE_MAX: 7.5,
  BOUNCE_COOLDOWN: 0.38, // s before he can have it back
  // the computer: chance to take it away from a marker (by difficulty)
  AI_TURN: Object.freeze({ easy: 0.15, normal: 0.32, hard: 0.5 }),
  AI_MARK: 2.6,
});
const T = FIRST_TOUCH;

export const firstTouchOn = (engine) => Boolean(engine.firstTouch && !engine.mayhem && !engine.blind && !engine.amp);

/** Per frame for a human's controlled player: how long has the stick meant this direction (stale = not at all). */
export function stepTouchStick(track, move, dt) {
  if (!move?.active || track.stale) {
    track.dir = null;
    track.dirT = 0;
    return;
  }
  const l = Math.hypot(move.x, move.z) || 1;
  const x = move.x / l;
  const z = move.z / l;
  if (!track.dir || track.dir.x * x + track.dir.z * z < T.SAME_COS) {
    track.dir = { x, z }; // (kept as first pushed: a slow roll of the stick is a new direction sooner or later)
    track.dirT = 0;
  } else track.dirT += dt;
}

function marker(engine, p, range) {
  let best = null;
  let bd = range;
  for (const o of engine.players) {
    if (o.team === p.team || o.isGK || o.offPitch || o.sentOff) continue;
    const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (d < bd) [best, bd] = [o, d];
  }
  return best && { o: best, d: bd };
}

/** The computer's choice: away from the marker, rather up the pitch than back. */
function aiDirection(engine, p) {
  const m = marker(engine, p, T.AI_MARK);
  if (!m || Math.random() >= (T.AI_TURN[engine.difficultyKey] ?? T.AI_TURN.normal)) return null;
  const up = engine.attackDir(p.team);
  const ax = (p.pos.x - m.o.pos.x) / (m.d || 1);
  const az = (p.pos.z - m.o.pos.z) / (m.d || 1);
  // square of him on the side that leads up the pitch, a little away
  let sx = -az;
  let sz = ax;
  if (sx * up < 0 || (Math.abs(sx) < 0.15 && sz * p.pos.z > 0)) [sx, sz] = [-sx, -sz];
  const x = sx + ax * 0.45;
  const z = sz + az * 0.45;
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l, held: T.PERFECT_MIN, sprint: false, mag: 1 };
}

/** The chance that this touch gets away from him. stick: null | { x, z, held, sprint }. */
export function heavyChance(p, ballVel, stick, { pressed = false, human = true } = {}) {
  const v = Math.hypot(ballVel.x, ballVel.z);
  const hard = clamp((v - T.SOFT) / (T.HARD - T.SOFT), 0, 1.2);
  if (hard <= 0) return 0;
  let c = T.HEAVY_BASE + T.HEAVY_TECH * (1 - technique(p)) * hard;
  if (stick) {
    // square to the ball's line is the hardest turn; along it or straight back is easier
    const square = 1 - Math.abs((stick.x * ballVel.x + stick.z * ballVel.z) / (v || 1));
    c *= 0.6 + 0.7 * square + (stick.sprint ? 0.25 : 0);
    if (stick.held < T.PERFECT_MIN) c += T.HEAVY_LATE * hard;
  } else c *= T.HEAVY_TRAP;
  if (pressed) c += T.HEAVY_PRESS * hard;
  if (stick && isPerfect(stick)) c *= T.HEAVY_PERFECT;
  if (!human) c *= T.HEAVY_AI;
  return clamp(c, 0, T.HEAVY_MAX);
}

export const isPerfect = (stick) => stick.held >= T.PERFECT_MIN && stick.held <= T.PERFECT_MAX;

/**
 * A pass has reached `p`. stick: the human's direction ({ x, z, held, sprint, mag }), null when he asks for none;
 * human = false: the computer's man (he chooses for himself).
 * Returns null (an ordinary trap), { heavy: true, vx, vz } (the ball bounces off him: the caller launches it) or
 * { x, z, push, perfect, beatId } with his run already set; the caller gives him the ball and calls armFirstTouch.
 */
export function firstTouch(engine, p, stick, human) {
  const ball = engine.ball;
  const v = Math.hypot(ball.vel.x, ball.vel.z);
  if (v < T.MIN_SPEED) return null;
  const s = human ? stick : aiDirection(engine, p);
  const near = marker(engine, p, T.MARK_DIST);
  if (Math.random() < heavyChance(p, ball.vel, s, { pressed: Boolean(near && near.d < T.PRESS_DIST), human })) {
    // on along its line, bent toward where he wanted it, with much of its pace gone
    const bx = ball.vel.x / v + (s ? s.x * 0.9 : 0) + (Math.random() - 0.5) * 0.9;
    const bz = ball.vel.z / v + (s ? s.z * 0.9 : 0) + (Math.random() - 0.5) * 0.9;
    const l = Math.hypot(bx, bz) || 1;
    const out = clamp(v * 0.36, T.BOUNCE_MIN, T.BOUNCE_MAX);
    return { heavy: true, vx: (bx / l) * out, vz: (bz / l) * out };
  }
  if (!s) return null;
  const perfect = isPerfect(s);
  const mag = clamp(Number.isFinite(s.mag) ? s.mag : 1, 0.4, 1);
  const k = perfect ? T.BURST : 1;
  const run = (s.sprint ? T.RUN_SPRINT : T.RUN_JOG) * mag * k;
  // his run turns into the touch; what he already had along it he keeps
  const had = p.vel.x * s.x + p.vel.z * s.z;
  const along = Math.max(run, had);
  p.vel.x = s.x * along + (p.vel.x - s.x * had) * 0.25;
  p.vel.z = s.z * along + (p.vel.z - s.z * had) * 0.25;
  p.speed = Math.hypot(p.vel.x, p.vel.z);

  let beatId = null;
  if (near && !near.o.isControlled && !(near.o.stunTimer > 0) && !(near.o.tackleTimer > 0)) {
    const o = near.o;
    const tx = (o.pos.x - p.pos.x) / (near.d || 1);
    const tz = (o.pos.z - p.pos.z) / (near.d || 1);
    if (tx * s.x + tz * s.z < T.MARK_COS) {
      const W = SKILL_MOVE_TUNING;
      const read = engine.difficulty?.aiTackleChance ?? 0.72;
      const closing = clamp(-((o.vel?.x || 0) * tx + (o.vel?.z || 0) * tz) / 5, 0, 1); // the faster he comes in, the easier
      const c = (perfect ? T.WRONG_PERFECT : T.WRONG_HELD) * (W.WRONG_FOOT_AI_K - read * W.WRONG_FOOT_AI_READ);
      if (Math.random() < clamp(c * (0.7 + 0.4 * closing) * (0.75 + 0.4 * technique(p)) * (human ? 1 : 0.6), 0, 0.9)) {
        o.stunTimer = Math.max(o.stunTimer || 0, T.FEINT_STUN);
        o.feintedTimer = Math.max(o.feintedTimer || 0, T.FEINT_OUT);
        o.tackleCooldown = Math.max(o.tackleCooldown || 0, T.FEINT_OUT);
        beatId = o.id;
      }
    }
  }
  return { x: s.x, z: s.z, push: (s.sprint ? T.PUSH_SPRINT : T.PUSH_JOG) * mag * k, perfect: perfect && human, beatId };
}

/** After _giveBallTo: the next kick of the detached ball is this touch (dribbleTouch.js). */
export function armFirstTouch(ball, p, res) {
  ball.touchOwner = p.id;
  ball.touchGather = true;
  ball.touchPush = res.push;
}
