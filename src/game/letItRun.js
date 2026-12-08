// PUŚĆ! — przepuszczenie piłki między nogami (a dummy). A team-mate's pass is rolling along the grass to the
// human's controlled player and another team-mate is out on the ball's line behind him: the zwód button
// (R / right stick / ZWÓD) tapped in the last LET_RUN_TUNING.WINDOW_SEC before the ball gets to him makes him
// open his legs and let it run through. The pass becomes the man behind's (ball.passTargetId, the human's
// control goes with it), the receiver cannot touch it for a moment (ball.letRun), and the defender marking him,
// who came in for the first touch, may buy it (feintedTimer / a short stumble, as a zwód in skillMoves.js;
// he cannot cut the pass out as it runs past him either). The ball itself is not touched: its line and pace
// stay exactly as the pass left them.
//
// Engine side (the online server runs the same code; the press is the zwód edge every client already sends, so
// there is no protocol change). The pose is a skill move of kind 'dummy' (snapshot `skillMove`, playerMesh.js
// SKILLS.dummy); 'dummy' event -> PUŚĆ! badge (playCues.js), doping (momentum.js), crowd, pad.
import { clamp, GROUND_FRICTION, GROUND_COULOMB } from './physics.js';
import { SKILL_MOVE_TUNING } from './skillMoves.js';
import { WEATHER_RULES } from './weatherRules.js';

export const LET_RUN_TUNING = Object.freeze({
  WINDOW_SEC: 0.35, // s before the ball reaches him: the press has to come inside this
  MAX_BALL_Y: 0.75, // a pass along the grass (centre height), not a lob / a bouncing ball
  MIN_BALL_SPEED: 4.5, // u/s: a live pass (= PASS_TUNING.LET_RUN_SPEED), not a dying one
  LINE_LAT: 1.8, // the ball's line passes this close to him (it really is coming to his feet)
  // the man behind: along the ball's line beyond the receiver...
  PARTNER_MIN: 3.5,
  PARTNER_MAX: 22,
  PARTNER_LANE: 2.4, // ...this far either side of it (plus LANE_K per metre further on)
  PARTNER_LANE_K: 0.16,
  PARTNER_LEAD_SEC: 0.35, // where he will be (his run) when judging his spot
  PARTNER_ROLL_SLACK: 4, // the ball has to roll at least to (his distance - this): he runs onto the rest
  FREE_CAP: 5, // m: space around him counts up to this in the pick
  IGNORE_SEC: 0.55, // the dummy cannot take the ball this long (it runs through his legs)
  POSE_SEC: 0.55, // the open-legs pose (skill move 'dummy')
  COOLDOWN: 1.0,
  STAMINA: 0.02,
  // the marker who came in for the first touch
  DEFENDER_RANGE: 4.2,
  WRONG_FOOT: 0.62, // chance factor, the same formula as a zwód (SKILL_MOVE_TUNING.WRONG_FOOT_*)
  FEINT_STUN: 0.4,
  FEINT_OUT: 1.1,
  INTERCEPT_BLOCK: 0.75, // s: the beaten marker cannot cut the pass out as it runs past him
});

const T = LET_RUN_TUNING;

/** Distance a ball rolling at v (u/s) still covers on the grass (exponential + coulomb friction, physics.js). */
export function rollDistance(v) {
  const k = GROUND_FRICTION * (WEATHER_RULES.friction ?? 1);
  const c = GROUND_COULOMB * (WEATHER_RULES.coulomb ?? 1);
  if (!(v > 0) || !(k > 0)) return 0;
  return v / k - (c / (k * k)) * Math.log(1 + (k * v) / Math.max(1e-3, c));
}

/**
 * The man the ball would run on to: a team-mate out on its line beyond `dummy`, or null.
 * ux, uz = the ball's (unit) direction along the grass.
 */
export function findLetRunPartner(engine, dummy, ux, uz, ballSpeed) {
  const reach = rollDistance(ballSpeed);
  let best = null;
  let bestScore = -Infinity;
  for (const q of engine.players) {
    if (q === dummy || q.team !== dummy.team || q.isGK || q.sentOff || q.offPitch || q.scripted) continue;
    if (q.stunTimer > 0 || q.aerial) continue;
    const qx = q.pos.x + (q.vel?.x || 0) * T.PARTNER_LEAD_SEC;
    const qz = q.pos.z + (q.vel?.z || 0) * T.PARTNER_LEAD_SEC;
    const rx = qx - dummy.pos.x;
    const rz = qz - dummy.pos.z;
    const along = rx * ux + rz * uz;
    if (along < T.PARTNER_MIN || along > T.PARTNER_MAX) continue;
    if (along > reach + T.PARTNER_ROLL_SLACK) continue; // the ball dies before he can get to it
    const lat = Math.abs(rx * uz - rz * ux);
    const lane = T.PARTNER_LANE + T.PARTNER_LANE_K * along;
    if (lat > lane) continue;
    let free = T.FREE_CAP;
    for (const o of engine.players) {
      if (o.team === q.team || o.offPitch || o.sentOff) continue;
      free = Math.min(free, Math.hypot(o.pos.x - qx, o.pos.z - qz));
    }
    // on the line, in space, not miles away
    const score = (1 - lat / lane) * 1.4 + (free / T.FREE_CAP) * 1.2 - along * 0.03;
    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }
  return best;
}

/** Seconds until a pass reaches `p` (null: it is not coming to him along the grass). Also its line. */
export function letRunArrival(ball, p) {
  if (ball.ownerId || ball.shotInFlight) return null;
  if (ball.pos.y > T.MAX_BALL_Y || ball.vel.y > 2.5) return null;
  const sp = Math.hypot(ball.vel.x, ball.vel.z);
  if (sp < T.MIN_BALL_SPEED) return null;
  const ux = ball.vel.x / sp;
  const uz = ball.vel.z / sp;
  const rx = p.pos.x - ball.pos.x;
  const rz = p.pos.z - ball.pos.z;
  const along = rx * ux + rz * uz;
  const lat = Math.abs(rx * uz - rz * ux);
  if (along < -0.2 || lat > T.LINE_LAT) return null;
  // closing speed: the ball's pace plus his run toward it
  const close = Math.max(1, sp - ((p.vel?.x || 0) * ux + (p.vel?.z || 0) * uz));
  return { eta: Math.max(0, along - 0.6) / close, ux, uz, speed: sp };
}

/**
 * The zwód press of the human whose controlled player `p` is receiving a team-mate's ground pass.
 * Returns true when he let it run (the caller then stops handling this frame's input for him).
 */
export function tryLetRun(engine, p, team) {
  const ball = engine.ball;
  if (!p || p.isGK || p.hasBall || p.aerial || p.stunTimer > 0 || p.tackleTimer > 0 || p.skillMove) return false;
  if (ball.passTargetId !== p.id || ball.lastTouchTeam !== team) return false;
  const cd = p.letRunCd || 0;
  if (cd > 0) return false;
  const arr = letRunArrival(ball, p);
  if (!arr || arr.eta > T.WINDOW_SEC) return false;
  const partner = findLetRunPartner(engine, p, arr.ux, arr.uz, arr.speed);
  if (!partner) return false;

  // the ball runs on to him, untouched; the receiver opens his legs
  ball.passTargetId = partner.id;
  ball.letRun = { id: p.id, seq: ball.flightSeq || 0, t: T.IGNORE_SEC };
  if (engine.isHumanTeam(team)) engine._setControlled(partner.id, team);
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  // which side he sells it to (the pose leans that way): away from the man marking him
  const opp = nearestOpponent(engine, p);
  const oppLat = opp ? (opp.p.pos.x - p.pos.x) * fz - (opp.p.pos.z - p.pos.z) * fx : 0;
  const side = Math.abs(oppLat) > 0.1 ? -Math.sign(oppLat) : 1;
  p.skillMove = { kind: 'dummy', t: 0, dur: T.POSE_SEC, side, fwdX: fx, fwdZ: fz, dirX: fx, dirZ: fz, v0: p.speed || 0 };
  p.letRunCd = T.COOLDOWN;
  p.stamina = clamp(p.stamina - T.STAMINA, 0, 1);
  // he steps out of the ball's way a little (it goes between his feet, he does not stop it with his shins)
  p.vel.x *= 0.6;
  p.vel.z *= 0.6;

  // the marker came in for the first touch: he may buy it
  let beat = null;
  if (opp && opp.dist <= T.DEFENDER_RANGE && opp.p.tackleTimer <= 0 && opp.p.stunTimer <= 0) {
    const W = SKILL_MOVE_TUNING;
    const aiChance = engine.difficulty?.aiTackleChance ?? 0.72;
    const pBeat = clamp(T.WRONG_FOOT * (W.WRONG_FOOT_AI_K - aiChance * W.WRONG_FOOT_AI_READ), 0.15, 0.92);
    if (Math.random() < pBeat) {
      opp.p.stunTimer = Math.max(opp.p.stunTimer || 0, T.FEINT_STUN);
      opp.p.feintedTimer = Math.max(opp.p.feintedTimer || 0, T.FEINT_OUT);
      opp.p.tackleCooldown = Math.max(opp.p.tackleCooldown || 0, T.FEINT_OUT);
      opp.p.interceptMissTimer = Math.max(opp.p.interceptMissTimer || 0, T.INTERCEPT_BLOCK);
      beat = opp.p.id;
    }
  }

  engine._emitEvent({
    type: 'dummy',
    team,
    playerId: p.id,
    partnerId: partner.id,
    beatId: beat,
    side,
    pos: { x: p.pos.x, y: 0, z: p.pos.z },
  });
  return true;
}

/** Pickup check (matchEngine 3.): true while `p` lets this ball run through his legs. */
export function isLettingRun(ball, p) {
  const lr = ball.letRun;
  return Boolean(lr && lr.t > 0 && lr.id === p.id && lr.seq === (ball.flightSeq || 0));
}

/** Per frame (MatchEngine._tickPlayerTimers). */
export function tickLetRun(engine, dt) {
  const lr = engine.ball?.letRun;
  if (lr) {
    lr.t -= dt;
    if (lr.t <= 0 || lr.seq !== (engine.ball.flightSeq || 0)) engine.ball.letRun = null;
  }
  for (const p of engine.players) if (p.letRunCd > 0) p.letRunCd = Math.max(0, p.letRunCd - dt);
}

function nearestOpponent(engine, player) {
  let best = null;
  for (const o of engine.players) {
    if (o.team === player.team || o.isGK || o.offPitch || o.sentOff) continue;
    const d = Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z);
    if (!best || d < best.dist) best = { p: o, dist: d };
  }
  return best;
}
