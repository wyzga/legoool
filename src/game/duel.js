// OBRONA JAKO POJEDYNEK: the human's own jockeying (hold pass, S / A, while a rival is on the ball).
//
// It used to walk him straight onto the carrier. Now he stands off him, goal-side, and moves with him sideways;
// the stick closes one side (left / right) or drops off / steps in. After SET_SEC of that he is "set": he reads the
// carrier. From then on the moment the ball runs off the rival's foot within reach is shown (duelNow: the ring
// under him turns green, TERAZ!), and a tackle pressed in it is nearly always won. A poke at a ball still at the
// boot is what it was (hard: dribbleTouch.js touchWinMult). Set, he also cuts out more passes.
//
// OFFLINE ONLY: MatchEngine.duel (main.js sets it; the online server never does). Needs the detached ball for the
// "out ahead" moments; with the magnet the cue comes when the rival sprints or turns.
// Tested by scripts/test_duel.mjs, balance: scripts/sim_duels.mjs.
import { clamp } from './physics.js';
import { touchExposure } from './dribbleTouch.js';

export const DUEL = Object.freeze({
  STAND_OFF: 1.95, // u from the carrier (it was 1.5)
  STEP_IN: 1.0, // sprint held: right onto him, as before
  LEAD: 0.22, // s of his run the point is ahead by
  SIDE: 1.0, // u: how far the stick shifts him to the side he closes...
  DEPTH: 1.6, // ...and up / back
  SPEED: 0.9, // share of a run he shuffles at (0.72 before): he keeps up with a jogging rival
  SPEED_FAR: 1.0,
  FAR: 4,
  RANGE: 3.8, // u: near enough to read him
  SET_SEC: 0.22,
  LOSE_SEC: 0.25, // out of the stance this long: not set any more
  // the moment
  EXPOSED: 0.2, // touchExposure
  REACH: 2.7, // u from him to the ball
  TURN_COS: 0.35, // with the magnet: the carrier's run has just turned this much (or he sprints at him)
  LATCH: 0.36, // s it stays shown, and counts, after it has passed (an eye and a finger need that long)
  CHASE: 0.3, // s the computer's carrier needs to get back to it before he can pass or shoot
  LEAD_BALL: 0.16, // s of the ball's run he aims ahead by
  TOE: 1.9, // u: ...and his boot gets to the ball from this far (a poke, else fouls.js tackleContact)
  WIN: 0.95, // the chance such a tackle wins the ball
  CUT_BONUS: 0.1, // set: added to the chance to cut out a pass
});
const D = DUEL;

export const duelOn = (engine) => Boolean(engine.duel && !engine.mayhem && !engine.blind && !engine.amp);

/** The point he shuffles to. carrier = the rival on the ball, gx/gz = unit vector from him to the defender's goal. */
export function duelPoint(carrier, gx, gz, move, sprinting) {
  const off = sprinting ? D.STEP_IN : D.STAND_OFF;
  let x = carrier.pos.x + gx * off + carrier.vel.x * D.LEAD;
  let z = carrier.pos.z + gz * off + carrier.vel.z * D.LEAD;
  if (move.active) {
    const deep = move.x * gx + move.z * gz; // toward his own goal
    const side = move.x * -gz + move.z * gx;
    x += gx * deep * D.DEPTH - gz * side * D.SIDE;
    z += gz * deep * D.DEPTH + gx * side * D.SIDE;
  }
  return { x, z };
}

/** Each step, for every player: `holding` = the human's man who is jockeying the carrier now (else null). */
export function stepDuel(engine, holding, carrier, team, dt) {
  const ball = engine.ball;
  for (const p of engine.players) {
    if (p.team !== team) continue;
    if (p.duelLatch > 0) p.duelLatch = Math.max(0, p.duelLatch - dt);
    if (p !== holding || !carrier) {
      p.duelNow = false;
      if (!carrier) p.duelLatch = 0;
      if (p.duelT > 0) {
        p.duelOut = (p.duelOut || 0) + dt;
        if (p.duelOut > D.LOSE_SEC) p.duelT = 0;
      }
      continue;
    }
    const dx = p.pos.x - carrier.pos.x;
    const dz = p.pos.z - carrier.pos.z;
    if (Math.hypot(dx, dz) > D.RANGE) {
      p.duelT = 0;
      p.duelNow = false;
      continue;
    }
    p.duelOut = 0;
    p.duelT = Math.min(5, (p.duelT || 0) + dt);
    const reach = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
    const free = !(carrier.stealImmuneTimer > 0) && !carrier.shield && !carrier.kickWind && !carrier.passTurn && !(p.tackleCooldown > 0) && !(p.stunTimer > 0);
    if (free && duelSet(p) && reach < D.REACH && exposed(ball, carrier)) {
      // the computer's man cannot play a ball that has run off his foot: first he has to get to it
      if (!(p.duelLatch > 0) && !carrier.isControlled) carrier.aiDecisionTimer = Math.max(carrier.aiDecisionTimer || 0, D.CHASE);
      p.duelLatch = D.LATCH;
    }
    p.duelNow = free && p.duelLatch > 0 && reach < D.REACH + 0.4;
  }
}

function exposed(ball, carrier) {
  // (or he is only just getting it under control after a sharp turn: it lies beside him, not at his boot)
  if (ball.touchDribble) return touchExposure(ball, carrier) > D.EXPOSED || Boolean(ball.touchGather && ball.touchOwner === carrier.id && carrier.speed > 2.5);
  // the old magnet: no ball out ahead, so it is his turn that shows it
  const sp = Math.hypot(carrier.vel.x, carrier.vel.z);
  if (sp < 3) return false;
  return (Math.sin(carrier.yaw) * carrier.vel.x + Math.cos(carrier.yaw) * carrier.vel.z) / sp < 1 - D.TURN_COS;
}

export const duelSet = (p) => (p.duelT || 0) >= D.SET_SEC;

/** A tackle begins: was it the moment? (kept on the tackle until it is resolved) */
export function markDuelTackle(p) {
  p.duelHit = p.duelLatch > 0;
}
/** The chance of the tackle now that it has got to the ball. */
export const duelWinP = (p, winP) => (p.duelHit ? Math.max(winP, D.WIN) : winP);
export const duelCut = (p, base) => (duelSet(p) ? clamp(base + D.CUT_BONUS, 0, 0.98) : base);
