// ZAMACH — the strike lands on the ball.
//
// A pass / through ball / lob / shot / clearance / keeper distribution / set-piece delivery is committed on
// the press, but the ball leaves the boot KICK_WIND_TUNING.<kind> seconds later: in between the passer
// plays a short wind-up (backswing -> strike) whose contact key lands exactly on the launch frame
// (src/scene/playerMesh.js KICKS[kind].contact, time-warped onto the engine's wind-up). Before, the ball was
// launched on the press and the backswing played after it had already gone.
//
// Engine side (matchEngine.js): every _execute* method computes the kick kind and calls windKick() first;
// true = wound, the method returns and is called again by stepKickWinds() with opts.wound = true, which
// launches the ball for real (fresh target lead / aim at that moment). Until then:
//   - he keeps the ball (the dribble magnet holds it at his boot; a keeper distributing from his hands
//     holds it at his chest via dribbleHold), brakes a little and turns onto the strike;
//   - the AI and the human input skip him (no second press, no Q switch; the pass ring stays on the
//     committed receiver);
//   - losing the ball (tackle / steal), a stumble, a tackle of his own, a header, a scripted sequence or
//     the phase leaving 'playing' (foul, out, goal, whistle) cancels it cleanly: no launch, kick timer 0;
//   - a dead ball (set piece: nobody owns it) is pinned at its spot / in the thrower's hands.
// Calls the engine makes without the ball at his feet (first-time volleys on a dropping ball, scripted
// sequences) launch at once, as before; their kick kind is still tagged for the visual.
//
// Snapshot (players[]): kickKind ('pass' | 'through' | 'lob' | 'shot' | 'oneTimer' | 'runStrike' | 'finesse' | 'chip' | 'volley' |
// 'clear' | 'throw' | 'punt' | 'throwin' | 'punch' | null), kickPower (0..1), kickContactIn (s until the
// boot meets the ball, 0 once it has). The online server copies them (server/room.js), the replay records
// them (any primitive snapshot field).

import { MATCH_TIMINGS } from './constants.js';
import { normalizeAngle } from './ai.js';

export const KICK_WIND_TUNING = Object.freeze({
  ENABLED: true,
  // seconds from the press to the ball leaving the boot (= the visual contact)
  PASS: 0.065,
  THROUGH: 0.07, // driven: a fraction longer backswing
  LOB: 0.075,
  CLEAR: 0.075,
  SHOT: 0.05, // human shot: the backswing is already held while charging (playerMesh charge layer)
  FINESSE: 0.055,
  CHIP: 0.055,
  SHOT_AI: 0.075, // AI / uncharged shots wind up from the run
  FIRST_TIME: 0.06, // a buffered first-time shot the moment the pass arrives
  GK_HANDS: 0.08, // keeper throw / punt from his hands
  THROW_IN: 0.08,
  // while winding
  BRAKE: 4.5, // 1/s: velocity damping (plants into the strike without stopping a pass on the run)
  TURN_RATE: 11, // rad/s toward the strike direction
  VOLLEY_MIN_Y: 0.42, // ball above this at a first-time / loose-ball shot: the volley animation
  HANDS_FWD: 0.82, // keeper distribution: ball held at chest height in front (matches the catch cradle)
  HANDS_Y: 1.18,
  // throw-in: the ball rides the hands from the chest hold up behind the head, then forward to the release
  THROW_IN_TOP_Y: 1.98,
  THROW_IN_BACK: -0.12, // (along his facing) at the top of the wind-up
  THROW_IN_RELEASE_FWD: 0.38,
  THROW_IN_RELEASE_Y: 1.92,
});

const W = KICK_WIND_TUNING;

// match time: one of the two runs on every 'playing' tick (a wind-up struck earlier in this very tick, before
// stepKickWinds, e.g. at the end of a turn onto the pass, must not lose its first frame)
const clockNow = (engine) => (engine.clockSec || 0) + (engine.stoppageSec || 0);

/** Tag the kick for the visual (kind / power). Called on the press and again on the launch. */
export function setKickVisual(p, kind, power = 0.5) {
  p.kickKind = kind;
  p.kickPower = Math.max(0, Math.min(1, Number(power) || 0));
}

/**
 * Start the wind-up for `method(...args)` (the last arg is the opts object). Returns true when wound (the
 * caller returns; stepKickWinds calls it again with opts.wound), false when the kick should launch now.
 * spec: { kind, power, dur, faceYaw, targetId, deadBall }
 */
export function windKick(engine, p, method, args, spec) {
  const opts = args[args.length - 1] || {};
  if (opts.wound) return false;
  if (p.kickWind) return true; // a strike already on its way: this press is swallowed
  const ball = engine.ball;
  const owns = p.hasBall && ball.ownerId === p.id;
  const deadBall = Boolean(spec.deadBall) && ball.ownerId === null;
  if (!W.ENABLED || !(spec.dur > 0) || (!owns && !deadBall) || p.scripted || p.aerial || engine.phase !== 'playing') {
    return false;
  }
  p.kickWind = {
    method,
    args,
    kind: spec.kind,
    dur: spec.dur,
    left: spec.dur,
    yaw: Number.isFinite(spec.faceYaw) ? spec.faceYaw : p.yaw,
    targetId: spec.targetId ?? null,
    deadBall,
    hold: deadBall ? { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } : null,
    hands: false,
    born: clockNow(engine),
  };
  // a keeper distributing from his hands keeps it at his chest through the wind-up
  if (owns && p.isGK && (spec.kind === 'throw' || spec.kind === 'punt') && !p.dribbleHold) {
    p.dribbleHold = { fwd: W.HANDS_FWD, y: W.HANDS_Y };
    p.kickWind.hands = true;
  }
  if (deadBall) {
    ball.pickupIgnoreId = p.id; // he does not "pick up" his own dead ball
    ball.pickupCooldown = Math.max(ball.pickupCooldown || 0, spec.dur + 0.1);
  }
  p.passTurn = null;
  setKickVisual(p, spec.kind, spec.power);
  p.kickTimer = spec.dur + MATCH_TIMINGS.KICK_ANIM_SEC;
  p.animState = 'kick';
  return true;
}

/** Drop a wind-up without launching (lost the ball, stopped play...). */
export function cancelKickWind(p) {
  const w = p.kickWind;
  if (!w) return;
  if (w.hands) p.dribbleHold = null;
  p.kickWind = null;
  p.kickTimer = 0;
  p.kickKind = null;
  if (p.animState === 'kick') p.animState = p.speed < 0.5 ? 'idle' : 'run';
}

/** Per tick in the 'playing' phase, before the human input / AI: wind, then launch on the contact frame. */
export function stepKickWinds(engine, dt) {
  const ball = engine.ball;
  for (const p of engine.players) {
    const w = p.kickWind;
    if (!w) continue;
    const ok =
      engine.phase === 'playing' &&
      !(p.stunTimer > 0) &&
      !(p.tackleTimer > 0) &&
      !p.aerial &&
      !p.scripted &&
      !p.offPitch &&
      !p.sentOff &&
      (w.deadBall
        ? ball.ownerId === null && Math.hypot(ball.vel.x, ball.vel.z) < 0.5
        : p.hasBall && ball.ownerId === p.id);
    if (!ok) {
      cancelKickWind(p);
      continue;
    }
    // plant into the strike: bleed a little pace, turn onto the line
    const k = Math.exp(-W.BRAKE * dt);
    p.vel.x *= k;
    p.vel.z *= k;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    p.speed = Math.hypot(p.vel.x, p.vel.z);
    const d = normalizeAngle(w.yaw - p.yaw);
    const s = W.TURN_RATE * dt;
    p.yaw = Math.abs(d) <= s ? w.yaw : normalizeAngle(p.yaw + Math.sign(d) * s);
    p.animState = 'kick';
    if (w.hold && w.kind === 'throwin') {
      // over the head with both hands: chest -> behind the head -> forward to the release point
      const u = Math.min(1, Math.max(0, 1 - (w.left - dt) / w.dur));
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      const h0 = (w.hold.x - p.pos.x) * fx + (w.hold.z - p.pos.z) * fz;
      const a = Math.min(1, u / 0.55);
      const b = Math.max(0, (u - 0.55) / 0.45);
      const ease = (t) => t * t * (3 - 2 * t);
      // (up in front of the face first, then back over the head: the ball never passes through it)
      const fwd = b > 0
        ? W.THROW_IN_BACK + (W.THROW_IN_RELEASE_FWD - W.THROW_IN_BACK) * ease(b)
        : h0 + (W.THROW_IN_BACK - h0) * ease(Math.max(0, (a - 0.45) / 0.55));
      const y = b > 0
        ? W.THROW_IN_TOP_Y + (W.THROW_IN_RELEASE_Y - W.THROW_IN_TOP_Y) * ease(b)
        : w.hold.y + (W.THROW_IN_TOP_Y - w.hold.y) * ease(Math.min(1, a * 1.5));
      ball.pos.x = p.pos.x + fx * fwd;
      ball.pos.y = y;
      ball.pos.z = p.pos.z + fz * fwd;
      ball.vel.x = 0;
      ball.vel.y = 0;
      ball.vel.z = 0;
    } else if (w.hold) {
      ball.pos.x = w.hold.x;
      ball.pos.y = w.hold.y;
      ball.pos.z = w.hold.z;
      ball.vel.x = 0;
      ball.vel.y = 0;
      ball.vel.z = 0;
    }
    if (w.born === clockNow(engine)) continue; // started earlier this tick: its first frame is the next one
    w.left -= dt;
    if (w.left > 1e-4) continue;
    // contact: launch for real
    if (w.hands) p.dribbleHold = null;
    p.kickWind = null;
    const args = w.args.slice();
    // (woundKind: the launch keeps the kind named on the press, e.g. a volley whose ball dropped meanwhile)
    args[args.length - 1] = { ...(args[args.length - 1] || {}), wound: true, woundKind: w.kind };
    if (w.deadBall) ball.pickupCooldown = 0;
    engine[w.method](...args);
    // what the caller wanted done once the ball is away (setPieces.js: the corner header duel)
    const after = args[args.length - 1]?.afterLaunch;
    if (typeof after === 'function') after();
  }
}

/** Per player per tick (all phases): stale wind-ups outside open play are dropped, the tag clears with the timer. */
export function tickKickWind(engine, p) {
  if (p.kickWind && engine.phase !== 'playing') cancelKickWind(p);
  if (!p.kickWind && !(p.kickTimer > 0)) p.kickKind = null;
}

/** Snapshot fields for the visual (players[]). */
export function kickWindSnapshot(p) {
  const live = p.kickTimer > 0 || Boolean(p.kickWind);
  return {
    kickKind: live ? p.kickKind || null : null,
    kickPower: live ? Math.round((p.kickPower || 0) * 100) / 100 : 0,
    kickContactIn: p.kickWind ? Math.round(Math.max(0, p.kickWind.left) * 1000) / 1000 : 0,
  };
}
