// BRAMKARZ W POLE KARNE — the desperate late keeper-up (engine side only: no THREE, no DOM; it also runs on
// the server, online both sides are human).
//
// Offer: the team taking a corner, or a long free kick in the opposing half ('free_kick_quick': not the
// direct free kick, whose Q / LB is the curl), is ONE goal down in the last WINDOW_SEC of the second half
// (stoppage time included; on short halves at most WINDOW_HALF_FRAC of the half) and its keeper is on the
// pitch -> sp.keeperUp = 'offer' (snapshot setPiece.ku = 1; setPieceHud shows the pulsing button).
// Human taker: Q / Tab (pad LB, touch: the button itself) = the switch press, which does nothing else at a
// corner / quick free kick, so the call travels online as the switch edge bit (remoteInput.js): no
// protocol change. AI taker (offline rival): AI_P of the time, after AI_DELAY.
// Called: engine.keeperUp = { team, id, phase: 'up' | 'back', ... }, sp.keeperUp = 'on' (ku = 2), event
// 'keeper_up'. The keeper (p.keeperUp = true) sprints the length of the pitch to his spot in the box; the
// restart waits for him (WAIT_MAX_SEC at most). He is a cross target like an outfielder: the corner /
// free-kick routines play the lob to him, the header duel (setPieceQte.js) and aerials.js let him go up,
// a ball at his feet is played with the feet (never caught: he is far outside his own box).
// After the delivery he attacks the loose ball in the box; once it is cleared / lost (or after STAY_MAX_SEC)
// he turns back ('keeper_back') and sprints flat out to his own goal; inside his own box he is a keeper
// again ('keeper_home', the normal goalkeeper AI takes over). A new restart for his side that is still
// eligible keeps him up; any other restart sends him back. A kickoff / the end of a half clears it.
//
// Hooks: setPieces.js (offerKeeperUp, stepKeeperUpOffer, keeperUpHoldsRestart, keeperUpTarget),
// matchEngine.js (stepKeeperUpPlay instead of updateGoalkeeperAI while p.keeperUp, clearKeeperUp,
// keeperUpSnapshot -> state.keeperUp).
import { PITCH } from './constants.js';
import { clamp } from './physics.js';
import { movePlayerToward, findBestPassTarget } from './ai.js';
import { attackDir, ownGoalX, oppGoalX } from './sides.js';

export const KEEPER_UP_TUNING = Object.freeze({
  WINDOW_SEC: 30, // the last this many seconds of the second half (+ its stoppage time)...
  WINDOW_HALF_FRAC: 0.25, // ...but never more than this share of the half (30 s halves)
  TYPES: Object.freeze(['corner', 'free_kick_quick']),
  WAIT_MAX_SEC: 8.5, // the restart waits at most this long for him after the call
  ARRIVE_R: 1.7, // in place
  SPOT_DEPTH: 5.6, // his spot: this far in from the goal line attacked...
  SPOT_Z: 1.1, // ...this far to the far-post side of the middle
  RUN_MULT: 1.12, // sprint (x the normal sprint): across the whole pitch
  BACK_MULT: 1.2, // flat out back to the empty goal
  STAY_MAX_SEC: 6, // after the delivery he stays up at most this long
  BOX_MARGIN: 4, // the ball this far beyond the box edge (toward midfield): the chance is gone
  LOOSE_BALL_Y: 1.3, // a loose ball in the box below this: he goes for it
  SHOOT_RANGE: 22, // AI keeper with the ball at his feet: shoots from inside this, else lays it off
  AI_P: 0.55, // an AI side one goal down sends its keeper this often...
  AI_DELAY: Object.freeze([0.35, 0.9]), // ...this long into the restart
});

const T = KEEPER_UP_TUNING;
const other = (team) => (team === 'red' ? 'blue' : 'red');
const isHuman = (engine, team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');

/** The team's keeper on the pitch (not sent off), or null. */
function keeperOf(engine, team) {
  return engine.players.find((p) => p.team === team && p.isGK && !p.sentOff && !p.offPitch) || null;
}

/** True while `p` is a keeper caught up the pitch (an outfielder until he is home). */
export function isKeeperUp(p) {
  return Boolean(p && p.isGK && p.keeperUp);
}

/** The keeper of `team` when he is up for this team's restart (a cross target), else null. */
export function keeperUpTarget(engine, team) {
  const ku = engine.keeperUp;
  if (!ku || ku.team !== team || ku.phase !== 'up') return null;
  const p = engine.players.find((q) => q.id === ku.id);
  return p && p.keeperUp ? p : null;
}

/** True in the last part of the second half (stoppage time included) when the keeper may go up. */
function lateWindow(engine) {
  if ((engine.half || 1) !== 2 || engine.inExtraTime || engine.shootout) return false;
  const H = Number(engine.halfDurationSec) || 120;
  const win = Math.min(T.WINDOW_SEC, H * T.WINDOW_HALF_FRAC);
  const left = engine._halfEndSec() - engine.clockSec; // 0 through stoppage time
  return left <= win;
}

/** Restart `sp` lets its side send the keeper up (late, one goal down, a corner / long free kick in attack). */
export function keeperUpEligible(engine, sp) {
  if (!sp || !T.TYPES.includes(sp.type)) return false;
  if (engine.blind || engine.amp) return false; // BLIND FUTBOL, AMP FUTBOL: the keeper stays in his area
  if (sp.type === 'free_kick_quick') {
    // in the opposing half
    const gx = oppGoalX(sp.team);
    if (Math.abs(gx - sp.restPos.x) > PITCH.HALF_LENGTH) return false;
  }
  const score = engine.score || {};
  if ((score[sp.team] ?? 0) !== (score[other(sp.team)] ?? 0) - 1) return false;
  if (!lateWindow(engine)) return false;
  const gk = keeperOf(engine, sp.team);
  return Boolean(gk && gk.id !== sp.takerId);
}

/** His spot in the box attacked: between the penalty spot and the far post (away from the taker). */
function upSpot(team, restZ) {
  const a = attackDir(team);
  const gx = oppGoalX(team);
  const s = Math.sign(restZ) || 1;
  return { x: gx - a * T.SPOT_DEPTH, z: -s * T.SPOT_Z, label: 'keeper_up', run: true };
}

function setPlayerUp(p, on) {
  p.keeperUp = on;
  if (on) {
    p.gkPose = null;
    p.gkHoldTimer = 0;
    p.trackingShot = false;
  }
}

/** Stop it at once (kickoff, end of a half, new match): the keeper is a keeper again. */
export function clearKeeperUp(engine) {
  const ku = engine.keeperUp;
  engine.keeperUp = null;
  if (!ku) return;
  const p = engine.players.find((q) => q.id === ku.id);
  if (p) setPlayerUp(p, false);
}

function turnBack(engine, ku, p, reason) {
  if (ku.phase === 'back') return;
  ku.phase = 'back';
  ku.t = 0;
  engine._emitEvent?.({ type: 'keeper_back', team: ku.team, playerId: ku.id, reason, pos: p ? { ...p.pos } : null });
}

function finish(engine, ku, p) {
  engine.keeperUp = null;
  if (p) setPlayerUp(p, false);
  engine._emitEvent?.({ type: 'keeper_home', team: ku.team, playerId: ku.id });
}

/**
 * beginSetPiece (after the layout): the offer for this restart, and what a keeper already up does now
 * (stays up for another eligible restart of his side, else heads home: the layout's keeper spot).
 */
export function offerKeeperUp(engine, sp) {
  sp.keeperUp = null;
  sp.keeperUpAt = 0;
  sp.keeperUpAiAt = null;
  const eligible = keeperUpEligible(engine, sp);
  const ku = engine.keeperUp;
  if (ku) {
    const p = engine.players.find((q) => q.id === ku.id);
    if (!p) {
      engine.keeperUp = null;
    } else if (eligible && ku.team === sp.team) {
      // another corner: he stays up, back to his spot (the restart waits for him again)
      if (ku.phase === 'back') {
        ku.phase = 'up';
        engine._emitEvent?.({ type: 'keeper_up', team: ku.team, playerId: ku.id, again: true, pos: { ...p.pos } });
      }
      ku.t = 0;
      ku.playT = 0;
      ku.seenIn = false;
      sp.keeperUp = 'on';
      sp.keeperUpAt = 0;
      sp.spots.set(p.id, upSpot(sp.team, sp.restPos.z));
      return;
    } else {
      turnBack(engine, ku, p, 'restart'); // the layout already sends him to his goal
    }
  }
  if (!eligible) return;
  sp.keeperUp = 'offer';
  if (!isHuman(engine, sp.team) && Math.random() < T.AI_P) {
    sp.keeperUpAiAt = T.AI_DELAY[0] + Math.random() * (T.AI_DELAY[1] - T.AI_DELAY[0]);
  }
}

/** Call the keeper up for this restart (sp.keeperUp must be 'offer'). */
export function activateKeeperUp(engine, sp, { ai = false } = {}) {
  if (sp?.keeperUp !== 'offer' || engine.keeperUp) return false;
  const p = keeperOf(engine, sp.team);
  if (!p || p.id === sp.takerId) return false;
  engine.keeperUp = { team: sp.team, id: p.id, phase: 'up', t: 0, playT: 0, seenIn: false };
  setPlayerUp(p, true);
  sp.keeperUp = 'on';
  sp.keeperUpAt = sp.elapsed;
  sp.spots.set(p.id, upSpot(sp.team, sp.restPos.z));
  sp.react.set(p.id, 0); // no reaction beat: he goes at once
  // the restart waits for him (a press meanwhile is kept and plays it once he is there)
  sp.ready = false;
  sp.readyElapsed = 0;
  sp.idleSec = 0;
  if (sp.aiPlan) sp.aiPlan = null; // the AI re-plans with him in the box
  engine._emitEvent?.({ type: 'keeper_up', team: sp.team, playerId: p.id, ai, pos: { ...p.pos } });
  return true;
}

/** Each set-piece frame before the movement: the human's press (switch edge) or the AI's call. */
export function stepKeeperUpOffer(engine, sp, takerActions, human) {
  if (sp.keeperUp !== 'offer' || sp.routine || sp.runup) return;
  if (human) {
    if (takerActions?.switchPressed) activateKeeperUp(engine, sp);
  } else if (sp.keeperUpAiAt != null && sp.elapsed >= sp.keeperUpAiAt) {
    activateKeeperUp(engine, sp, { ai: true });
  }
}

/** True while the restart should still wait for the keeper running up. */
export function keeperUpHoldsRestart(engine, sp) {
  if (sp.keeperUp !== 'on') return false;
  const p = keeperUpTarget(engine, sp.team);
  if (!p) return false;
  if (sp.elapsed - sp.keeperUpAt >= T.WAIT_MAX_SEC) return false;
  const s = sp.spots.get(p.id);
  return Boolean(s && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) > T.ARRIVE_R);
}

/**
 * Phase 'playing', instead of updateGoalkeeperAI for a keeper who is up (not while the human controls
 * him, nor scripted / in the air: the engine skips those). ctx = the engine's AI context.
 */
export function stepKeeperUpPlay(engine, p, ctx, dt) {
  const ku = engine.keeperUp;
  if (!ku || ku.id !== p.id) {
    setPlayerUp(p, false);
    return;
  }
  ku.t += dt;
  const { ball, owner, actions, difficulty } = ctx;
  const team = p.team;
  const a = attackDir(team);
  const gx = oppGoalX(team);
  const home = ownGoalX(team);

  if (p.stunTimer > 0) {
    p.vel.x *= Math.exp(-8 * dt);
    p.vel.z *= Math.exp(-8 * dt);
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    p.speed = Math.hypot(p.vel.x, p.vel.z);
    p.animState = 'idle';
    return;
  }

  // the ball at his feet (an AI side; a human controls him himself): strike it, or lay it off and go home
  if (p.hasBall) {
    const dist = Math.hypot(gx - p.pos.x, p.pos.z);
    if (ku.phase === 'up' && dist < T.SHOOT_RANGE) {
      const z = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.6);
      actions.shoot(p, z, dist < 10 ? 0.62 : 0.85, { accuracy: difficulty?.aiShotAccuracy ?? 0.8, ai: true });
    } else {
      const mates = engine.players.filter((q) => q.team === team);
      const opps = engine.players.filter((q) => q.team !== team);
      const target = findBestPassTarget(p, mates, opps, a, 0, { allowGK: false, preferForward: true, minDist: 4, maxDist: 30 });
      if (target) actions.groundPass(p, target, {});
      else actions.clearBall(p, a, p.pos.z >= 0 ? 0.25 : -0.25);
      turnBack(engine, ku, p, 'played');
    }
    return;
  }

  if (ku.phase === 'up') {
    ku.playT = (ku.playT || 0) + dt;
    const ballDepth = (gx - ball.pos.x) * a; // from the goal line attacked
    const lost = owner && owner.team !== team;
    const cleared = ball.lastTouchTeam && ball.lastTouchTeam !== team && !ball.ownerId;
    // (a long free kick starts out there: only once the ball has been in the box area does leaving it count)
    const near = ballDepth < PITCH.PENALTY_DEPTH + T.BOX_MARGIN;
    if (near) ku.seenIn = true;
    const gone = ku.seenIn && !near;
    if (lost || cleared || gone || ku.playT >= T.STAY_MAX_SEC) {
      turnBack(engine, ku, p, lost ? 'lost' : cleared ? 'cleared' : gone ? 'gone' : 'time');
    } else {
      // a loose ball in the box: he goes for it; else back to his spot for the second ball
      const inBox = ballDepth < PITCH.PENALTY_DEPTH && Math.abs(ball.pos.z) < PITCH.PENALTY_HALF_WIDTH;
      const loose = !ball.ownerId && inBox && ball.pos.y < T.LOOSE_BALL_Y;
      const tx = loose ? ball.pos.x + ball.vel.x * 0.15 : gx - a * T.SPOT_DEPTH;
      const tz = loose ? ball.pos.z + ball.vel.z * 0.15 : clamp(ball.pos.z * 0.4, -2.5, 2.5);
      movePlayerToward(p, tx, tz, dt, { sprint: true, speedMult: T.RUN_MULT, arrivalRadius: 0.4, facePoint: ball.pos });
      return;
    }
  }

  // flat out back to the empty goal; inside his own box he is a keeper again
  const fromHome = (p.pos.x - home) * a;
  if (fromHome < PITCH.PENALTY_DEPTH - 1 && Math.abs(p.pos.z) < PITCH.PENALTY_HALF_WIDTH) {
    finish(engine, ku, p);
    return;
  }
  const tz = clamp(ball.pos.z * 0.2, -PITCH.GOAL_HALF_WIDTH, PITCH.GOAL_HALF_WIDTH);
  movePlayerToward(p, home + a * 1.2, tz, dt, { sprint: true, speedMult: T.BACK_MULT, arrivalRadius: 0.5 });
}

/** state.keeperUp: { team, id, ph } | null (HUD; synced online). */
export function keeperUpSnapshot(engine) {
  const ku = engine.keeperUp;
  return ku ? { team: ku.team, id: ku.id, ph: ku.phase } : null;
}
