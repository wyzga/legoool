// Set pieces (throw-ins, corners, goal kicks) without a hard cut.
//
// When the ball goes out, MatchEngine switches to phase 'set_piece' and calls beginSetPiece(). From then on
// updateSetPiece() runs every frame until the ball is played:
//   1. 'out'    — the dead ball keeps rolling / flying for a moment (physics without the rules), the players
//                 coast on their momentum for a short reaction beat;
//   2. 'toss'   — a ball-boy style toss carries it in an arc to the restart spot;
//   3. 'placed' — it waits there (throw-in: the taker picks it up and holds it at chest height).
// Meanwhile everybody jogs (sprints when far) to a set-piece spot computed once per restart
// (computeSetPieceLayout). The set piece is READY once the ball is placed, the taker stands on it and the
// others are roughly in place (or MAX_REGROUP_SEC has passed). Before that the taker holds the ball and
// nothing can happen to it (no AI / ball interactions run in this phase).
// Ready -> red (human): aim with the stick, play it with the normal pass keys (auto-take after
// HUMAN_AUTO_TAKE_SEC of inactivity); blue (AI): takes it after AI_TAKE_MIN..MAX. The ball is live from
// that touch (phase 'playing').
//
// Ends change at half time: every spot here is derived from attackDir / ownGoalX / oppGoalX (sides.js).

import { PITCH, BALL_RADIUS } from './constants.js';
import { clamp, stepBallPhysics, resolvePlayerCollisions } from './physics.js';
import {
  lerpAngle,
  yawFromDir,
  findBestPassTarget,
  movePlayerToward,
  computeKeeperSetPosition,
  computeTacticalTarget,
  resetGoalkeeperState,
} from './ai.js';
import { attackDir, ownGoalX, oppGoalX } from './sides.js';

export const SET_PIECE_TUNING = Object.freeze({
  // Dead ball after it crosses the line: keeps its flight / roll this long, with extra damping (1/s)
  OUT_ROLL_SEC: 0.5,
  OUT_EXTRA_DAMP: 2.4,
  // Ball-boy toss to the restart spot: duration = clamp(MIN + dist * PER_M, MIN, MAX), apex grows with dist
  TOSS_MIN_SEC: 0.45,
  TOSS_MAX_SEC: 0.95,
  TOSS_SEC_PER_M: 0.02,
  TOSS_APEX_BASE: 1.1,
  TOSS_APEX_PER_M: 0.09,
  TOSS_APEX_MAX: 4.2,
  // Players coast on their momentum for a random reaction beat before turning to their spot
  REACT_MIN: 0.12,
  REACT_MAX: 0.42,
  COAST_DAMP: 2.6,
  // Run: sprint when the spot is farther than SPRINT_DIST, ease in over the last metres
  SPRINT_DIST: 7.0,
  // Readiness
  IN_PLACE_RADIUS: 1.3,
  TAKER_RADIUS: 0.55,
  MAX_REGROUP_SEC: 3.5, // others "in place" is waived after this (the taker + placed ball are still needed)
  TAKER_HURRY_SEC: 4.5, // taker still not there: he runs faster (never a teleport)
  // Taking it
  AI_TAKE_MIN: 0.6,
  AI_TAKE_MAX: 1.2,
  HUMAN_AUTO_TAKE_SEC: 6.0, // red: no input for this long after ready -> auto-take
  HUMAN_MAX_WAIT_SEC: 12.0, // red: hard cap even while aiming
  AI_CORNER_SHORT_CHANCE: 0.2,
  // Distances the defending side keeps from the ball
  CORNER_MIN_DIST: 9.15,
  THROW_MIN_DIST: 3.8,
  GOAL_KICK_DEPTH: 3.0, // ball placed this far out from the goal line (inside the 6-yard box, depth 4)
  TAKER_BEHIND: 0.9, // taker stands this far behind a ball on the ground (corner / goal kick)
  THROW_HOLD_Y: 1.18, // ball at chest height in the taker's hands (same cradle as a keeper's catch)
  THROW_HOLD_FWD: 0.82,
});

const T = SET_PIECE_TUNING;

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function norm(x, z, fx = 1, fz = 0) {
  const l = Math.hypot(x, z);
  return l > 1e-5 ? { x: x / l, z: z / l } : { x: fx, z: fz };
}

function clampToPitch(p, margin = 1.0) {
  return {
    ...p,
    x: clamp(p.x, -PITCH.HALF_LENGTH + margin, PITCH.HALF_LENGTH - margin),
    z: clamp(p.z, -PITCH.HALF_WIDTH + margin, PITCH.HALF_WIDTH - margin),
  };
}

/** Push spot `p` out to at least `r` from (cx, cz) (radially; toward the pitch centre if on top of it). */
function keepAway(p, cx, cz, r) {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  if (d >= r) return p;
  const n = d > 0.05 ? { x: dx / d, z: dz / d } : norm(-cx, -cz);
  return { ...p, x: cx + n.x * r, z: cz + n.z * r };
}

/** Optimal (min sum of squared run distances) assignment of players to spots; players.length <= ~6. */
function assignSpots(players, spots) {
  const n = players.length;
  const m = spots.length;
  const result = new Map();
  if (!n) return result;
  let best = null;
  let bestCost = Infinity;
  const used = new Array(m).fill(false);
  const cur = new Array(n).fill(-1);
  const rec = (i, cost) => {
    if (cost >= bestCost) return;
    if (i === n) {
      bestCost = cost;
      best = cur.slice();
      return;
    }
    let any = false;
    for (let j = 0; j < m; j++) {
      if (used[j]) continue;
      any = true;
      used[j] = true;
      cur[i] = j;
      const d = dist2(players[i].pos, spots[j]);
      rec(i + 1, cost + d * d);
      used[j] = false;
    }
    if (!any) {
      cur[i] = -1; // more players than spots: this one keeps a fallback
      rec(i + 1, cost + 1e4);
    }
  };
  rec(0, 0);
  if (best) best.forEach((j, i) => j >= 0 && result.set(players[i].id, spots[j]));
  return result;
}

/** Marker spot: `gap` from the attacker's spot toward the centre of the goal at x = goalX. */
function markSpot(spot, goalX, gap) {
  const n = norm(goalX - spot.x, -spot.z);
  return { x: spot.x + n.x * gap, z: spot.z + n.z * gap, label: 'mark' };
}

/** Pick the set-piece taker: keeper on goal kicks, otherwise the outfielder closest to the restart spot. */
export function pickSetPieceTaker(players, oob) {
  if (oob.type === 'goal_kick') return players.find((p) => p.team === oob.team && p.isGK) || null;
  const cands = players.filter((p) => p.team === oob.team && !p.isGK);
  cands.sort((a, b) => dist2(a.pos, oob.pos) - dist2(b.pos, oob.pos));
  return cands[0] || players.find((p) => p.team === oob.team) || null;
}

/**
 * Restart geometry for a set piece: where the ball rests, the taker's spot and default aim.
 * oob = { type, team, pos } from physics.js (pos = the restart point it computed).
 */
function restartGeometry(oob) {
  const team = oob.team;
  const a = attackDir(team);
  if (oob.type === 'goal_kick') {
    const og = ownGoalX(team);
    const ball = { x: og + a * T.GOAL_KICK_DEPTH, z: clamp(oob.pos.z, -2.5, 2.5) };
    const aim = { x: a, z: 0 };
    return { ball, aim, taker: { x: ball.x - aim.x * T.TAKER_BEHIND, z: ball.z } };
  }
  if (oob.type === 'corner') {
    const ball = { x: oob.pos.x, z: oob.pos.z };
    const gx = oppGoalX(team);
    const aim = norm(gx - a * (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X) - ball.x, -ball.z);
    return { ball, aim, taker: { x: ball.x - aim.x * T.TAKER_BEHIND, z: ball.z - aim.z * T.TAKER_BEHIND } };
  }
  // throw-in: the taker stands just outside the touchline, facing in (and a little up the pitch)
  const s = Math.sign(oob.pos.z) || 1;
  const ball = { x: oob.pos.x, z: oob.pos.z };
  const aim = norm(a * 0.55, -s);
  return { ball, aim, taker: { x: oob.pos.x, z: s * (PITCH.HALF_WIDTH + 0.25) } };
}

/**
 * Every player's set-piece spot: Map id -> { x, z, label }.
 * Uses the sides helpers only, so it is correct in both halves.
 */
export function computeSetPieceLayout(players, sp, taker) {
  const team = sp.team;
  const a = attackDir(team);
  const gx = oppGoalX(team); // goal the taking team attacks (= the defending team's own goal)
  const og = ownGoalX(team);
  const spots = new Map();
  const mates = players.filter((p) => p.team === team && !p.isGK && p.id !== taker?.id);
  const opps = players.filter((p) => p.team !== team && !p.isGK);
  const myGK = players.find((p) => p.team === team && p.isGK && p.id !== taker?.id);
  const oppGK = players.find((p) => p.team !== team && p.isGK);
  const ball = sp.restPos;
  if (taker) spots.set(taker.id, { ...sp.takerSpot, label: 'taker' });

  const X = (d) => gx - a * d; // depth d in from the goal line being attacked

  if (sp.type === 'corner') {
    const s = Math.sign(ball.z) || 1;
    const attackSpots = [
      { x: X(2.4), z: s * 2.5, label: 'near_post' },
      { x: X(3.2), z: -s * 3.4, label: 'far_post' },
      { x: X(PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X + 0.2), z: -s * 0.6, label: 'spot' },
      { x: X(PITCH.PENALTY_DEPTH + 2.3), z: s * 1.6, label: 'edge' },
    ];
    const att = assignSpots(mates, attackSpots);
    att.forEach((v, k) => spots.set(k, v));
    // defenders: one guards the near post, the rest mark the box runners goal-side
    const defSpots = [
      { x: X(0.9), z: s * (PITCH.GOAL_HALF_WIDTH - 0.35), label: 'post_guard' },
      ...attackSpots.map((sp2) => markSpot(sp2, gx, 1.25)),
    ];
    const def = assignSpots(opps, defSpots);
    def.forEach((v, k) => spots.set(k, keepAway(v, ball.x, ball.z, T.CORNER_MIN_DIST)));
    if (oppGK) spots.set(oppGK.id, { x: gx - a * 0.55, z: s * 0.9, label: 'gk_line' });
    if (myGK) {
      const k = computeKeeperSetPosition(myGK, ball.x, ball.z);
      spots.set(myGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else if (sp.type === 'throw_in') {
    const s = Math.sign(ball.z) || 1;
    const lim = PITCH.HALF_LENGTH - 2.5;
    const options = [
      { x: clamp(ball.x + a * 7.0, -lim, lim), z: s * (PITCH.HALF_WIDTH - 2.8), label: 'line' },
      { x: clamp(ball.x + a * 1.0, -lim, lim), z: s * (PITCH.HALF_WIDTH - 8.5), label: 'infield' },
      { x: clamp(ball.x - a * 6.5, -lim, lim), z: s * (PITCH.HALF_WIDTH - 4.2), label: 'back' },
    ];
    const opt = assignSpots(mates, options);
    opt.forEach((v, k) => spots.set(k, v));
    const pseudoBall = { pos: { x: ball.x, y: BALL_RADIUS, z: ball.z } };
    const pseudoOwner = { id: taker?.id ?? null, team, pos: { x: sp.takerSpot.x, z: sp.takerSpot.z } };
    const allMates = players.filter((p) => p.team === team);
    const allOpps = players.filter((p) => p.team !== team);
    for (const m of mates) {
      if (spots.has(m.id)) continue;
      const t = computeTacticalTarget(m, pseudoBall, pseudoOwner, allMates, allOpps);
      spots.set(m.id, { x: t.x, z: t.z, label: 'shape' });
    }
    // opponents: loose marks on the short options, the rest in their defensive shape, all off the taker
    const markers = assignSpots(opps, options.map((o) => markSpot(o, gx, 2.2)));
    for (const o of opps) {
      let t = markers.get(o.id);
      if (!t) {
        const tt = computeTacticalTarget(o, pseudoBall, pseudoOwner, allOpps, allMates);
        t = { x: tt.x, z: tt.z, label: 'shape' };
      }
      spots.set(o.id, keepAway(t, sp.takerSpot.x, sp.takerSpot.z, T.THROW_MIN_DIST));
    }
    for (const gk of [myGK, oppGK]) {
      if (!gk) continue;
      const k = computeKeeperSetPosition(gk, ball.x, ball.z);
      spots.set(gk.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else {
    // goal kick: the team spreads out wide / high, the opponents leave the penalty area
    const D = (d) => og + a * d; // depth d out from the taking team's own goal line
    const spread = [
      { x: D(PITCH.PENALTY_DEPTH + 2.2), z: -12.5, label: 'wide_back' },
      { x: D(PITCH.PENALTY_DEPTH + 2.2), z: 12.5, label: 'wide_back' },
      { x: D(21.5), z: -14.5, label: 'wide_high' },
      { x: D(21.5), z: 14.5, label: 'wide_high' },
      { x: D(PITCH.HALF_LENGTH + 2.5), z: ball.z * 0.5, label: 'high' },
    ];
    const own = assignSpots(mates, spread);
    own.forEach((v, k) => spots.set(k, v));
    const press = { x: D(PITCH.PENALTY_DEPTH + 1.8), z: ball.z * 0.5, label: 'press' };
    const defSpots = [press, ...spread.map((s2) => markSpot(s2, gx, 2.4))];
    const def = assignSpots(opps, defSpots);
    const boxDepth = PITCH.PENALTY_DEPTH + 1.0;
    const boxHalfW = PITCH.PENALTY_HALF_WIDTH + 1.0;
    def.forEach((v, k) => {
      let t = v;
      if ((t.x - og) * a < boxDepth && Math.abs(t.z) < boxHalfW) t = { ...t, x: og + a * (boxDepth + 0.4) };
      spots.set(k, t);
    });
    if (oppGK) {
      const k = computeKeeperSetPosition(oppGK, ball.x, ball.z);
      spots.set(oppGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  }

  // anyone left without a spot (should not happen): hold the current position
  for (const p of players) {
    if (!spots.has(p.id)) spots.set(p.id, { x: p.pos.x, z: p.pos.z, label: 'hold' });
  }
  // clamp everything except the taker (he may stand outside the lines)
  for (const [id, s2] of spots) {
    if (taker && id === taker.id) continue;
    spots.set(id, clampToPitch(s2, 1.0));
  }
  return spots;
}

/**
 * Called by MatchEngine._setupSetPiece. Players keep their velocity (no teleport, no freeze);
 * returns the engine's this.setPiece object.
 */
export function beginSetPiece(engine, oob) {
  const players = engine.players;
  const taker = pickSetPieceTaker(players, oob);
  const geo = restartGeometry(oob);
  const ball = engine.ball;

  ball.ownerId = null;
  ball.shotInFlight = false;
  ball.shotTeam = null;
  ball.lastShotTeam = null; // a restart: earlier shots no longer count for own-goal attribution
  ball.lastShotPlayer = null;
  ball.passTargetId = null;
  ball.curve = 0;

  for (const p of players) {
    p.hasBall = false;
    p.jockey = false;
    p.isPassTarget = false;
    p.gkHoldTimer = 0;
    p.gkPose = null;
  }

  const sp = {
    type: oob.type,
    team: oob.team,
    takerId: taker ? taker.id : null,
    pos: { x: geo.ball.x, z: geo.ball.z }, // restart spot (where the ball will rest)
    restPos: { x: geo.ball.x, z: geo.ball.z },
    takerSpot: geo.taker,
    defaultAim: geo.aim,
    aim: { ...geo.aim },
    elapsed: 0,
    stage: 'out', // 'out' -> 'toss' -> 'placed'
    toss: null,
    takerSet: false,
    ready: false,
    readyElapsed: 0,
    idleSec: 0,
    aiTakeAt: T.AI_TAKE_MIN + Math.random() * (T.AI_TAKE_MAX - T.AI_TAKE_MIN),
    aiPlan: null,
    react: new Map(),
    spots: null,
  };
  sp.spots = computeSetPieceLayout(players, sp, taker);

  for (const p of players) {
    // players mid-tackle / stunned / diving finish that first, everybody else reacts after a short beat
    let r = T.REACT_MIN + Math.random() * (T.REACT_MAX - T.REACT_MIN);
    if (p.id === sp.takerId) r *= 0.5;
    r = Math.max(r, p.tackleTimer || 0, p.stunTimer || 0, p.diveTimer > 0 || p.gkDownTimer > 0 ? 0.55 : 0);
    sp.react.set(p.id, r);
  }

  if (taker && taker.team === 'red' && !taker.isGK) engine._setControlled(taker.id);
  return sp;
}

function startToss(sp, ball) {
  const to = sp.restPos;
  const d = Math.hypot(to.x - ball.pos.x, to.z - ball.pos.z);
  if (d < 0.6 && ball.pos.y < BALL_RADIUS + 0.3) {
    sp.stage = 'placed';
    return;
  }
  sp.stage = 'toss';
  sp.toss = {
    from: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    t: 0,
    dur: clamp(T.TOSS_MIN_SEC + d * T.TOSS_SEC_PER_M, T.TOSS_MIN_SEC, T.TOSS_MAX_SEC),
    apex: Math.min(T.TOSS_APEX_MAX, T.TOSS_APEX_BASE + d * T.TOSS_APEX_PER_M),
  };
}

function stepSetPieceBall(engine, sp, taker, dt) {
  const ball = engine.ball;
  if (sp.stage === 'out') {
    stepBallPhysics(ball, dt, { checkRules: false, owner: null });
    const damp = Math.exp(-T.OUT_EXTRA_DAMP * dt);
    ball.vel.x *= damp;
    ball.vel.z *= damp;
    if (sp.elapsed >= T.OUT_ROLL_SEC) startToss(sp, ball);
    return;
  }
  if (sp.stage === 'toss') {
    const tz = sp.toss;
    tz.t = Math.min(tz.dur, tz.t + dt);
    const u = tz.t / tz.dur;
    const to = sp.restPos;
    const px = ball.pos.x;
    const py = ball.pos.y;
    const pz = ball.pos.z;
    ball.pos.x = tz.from.x + (to.x - tz.from.x) * u;
    ball.pos.z = tz.from.z + (to.z - tz.from.z) * u;
    ball.pos.y = Math.max(BALL_RADIUS, tz.from.y + (BALL_RADIUS - tz.from.y) * u + 4 * tz.apex * u * (1 - u));
    // velocity for the ball's visual spin
    ball.vel.x = (ball.pos.x - px) / Math.max(dt, 1e-4);
    ball.vel.y = (ball.pos.y - py) / Math.max(dt, 1e-4);
    ball.vel.z = (ball.pos.z - pz) / Math.max(dt, 1e-4);
    if (u >= 1) {
      sp.stage = 'placed';
      ball.vel.x = 0;
      ball.vel.y = 0;
      ball.vel.z = 0;
    }
    return;
  }
  // placed
  ball.vel.x = 0;
  ball.vel.y = 0;
  ball.vel.z = 0;
  if (sp.type === 'throw_in' && sp.takerSet && taker) {
    // in the taker's hands, at chest height in front of him
    const fx = Math.sin(taker.yaw);
    const fz = Math.cos(taker.yaw);
    const k = 1 - Math.exp(-14 * dt);
    ball.pos.x += (taker.pos.x + fx * T.THROW_HOLD_FWD - ball.pos.x) * k;
    ball.pos.y += (T.THROW_HOLD_Y - ball.pos.y) * k;
    ball.pos.z += (taker.pos.z + fz * T.THROW_HOLD_FWD - ball.pos.z) * k;
  } else {
    ball.pos.x = sp.restPos.x;
    ball.pos.y = BALL_RADIUS;
    ball.pos.z = sp.restPos.z;
  }
}

function coast(p, dt) {
  const k = Math.exp(-T.COAST_DAMP * dt);
  p.vel.x *= k;
  p.vel.z *= k;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (p.speed > 0.35) p.yaw = lerpAngle(p.yaw, yawFromDir(p.vel.x, p.vel.z, p.yaw), 1 - Math.exp(-8 * dt));
  if (p.kickTimer <= 0 && p.tackleTimer <= 0 && p.diveTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
}

function stand(p, faceX, faceZ, dt) {
  const k = Math.exp(-14 * dt);
  p.vel.x *= k;
  p.vel.z *= k;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (p.speed < 0.15) {
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
  }
  p.yaw = lerpAngle(p.yaw, yawFromDir(faceX - p.pos.x, faceZ - p.pos.z, p.yaw), 1 - Math.exp(-9 * dt));
  if (p.kickTimer <= 0 && p.tackleTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
  p.stamina = clamp(p.stamina + 0.31 * dt, 0, 1);
}

function movePlayers(engine, sp, taker, dt) {
  const ballPos = engine.ball.pos;
  for (const p of engine.players) {
    if (p.scripted) continue;
    const isTaker = taker && p.id === taker.id;
    // keepers caught mid-dive / on the floor get up first
    if (p.diveTimer > 0 || p.gkDownTimer > 0) {
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      p.gkDownTimer = Math.max(0, (p.gkDownTimer || 0) - dt);
      p.gkDiveElapsed = (p.gkDiveElapsed || 0) + dt;
      if (p.diveTimer <= 0 && p.gkDownTimer <= 0) resetGoalkeeperState(p);
      coast(p, dt);
      continue;
    }
    const r = sp.react.get(p.id) || 0;
    if (r > 0) {
      sp.react.set(p.id, r - dt);
      coast(p, dt);
      continue;
    }
    if (isTaker && sp.takerSet) continue; // driven by the aim code
    const spot = sp.spots.get(p.id);
    if (!spot) continue;
    const d = Math.hypot(spot.x - p.pos.x, spot.z - p.pos.z);
    // face the ball once there (taker: his aim)
    const face = isTaker
      ? { x: sp.restPos.x + sp.defaultAim.x * 6, z: sp.restPos.z + sp.defaultAim.z * 6 }
      : { x: ballPos.x, z: ballPos.z };
    if (d < 0.35) {
      stand(p, face.x, face.z, dt);
      continue;
    }
    const hurry = isTaker && sp.elapsed > T.TAKER_HURRY_SEC;
    movePlayerToward(p, spot.x, spot.z, dt, {
      sprint: d > T.SPRINT_DIST || (isTaker && d > 2.5),
      speedMult: hurry ? 1.35 : d < 3 ? 0.8 : isTaker ? 1.06 : 1.0,
      arrivalRadius: isTaker ? 0.25 : 0.4,
      facePoint: face,
    });
  }
}

/** Live pass target for the aim (same picker as open play). kind: 'ground' | 'lob' | 'through'. */
function pickTarget(engine, taker, aim, kind) {
  const mates = engine.players.filter((p) => p.team === taker.team);
  const opps = engine.players.filter((p) => p.team !== taker.team);
  return findBestPassTarget(taker, mates, opps, aim.x, aim.z, {
    allowGK: false,
    isLob: kind === 'lob',
    preferForward: kind === 'through',
    minDist: 2.5,
  });
}

/** Aim must point into the pitch (throw-in / corner); goal kick: anywhere forward-ish. */
function constrainAim(sp, x, z) {
  const n = norm(x, z, sp.defaultAim.x, sp.defaultAim.z);
  const d = n.x * sp.defaultAim.x + n.z * sp.defaultAim.z;
  const minDot = sp.type === 'corner' ? 0.05 : sp.type === 'throw_in' ? 0.0 : -0.2;
  if (d >= minDot) return n;
  // fold back onto the edge of the allowed cone
  const px = n.x - sp.defaultAim.x * (d - minDot);
  const pz = n.z - sp.defaultAim.z * (d - minDot);
  return norm(px, pz, sp.defaultAim.x, sp.defaultAim.z);
}

/** The taker lines up behind a ball on the ground (corner / goal kick) or turns with it in his hands. */
function aimTaker(sp, taker, aim, dt) {
  taker.yaw = lerpAngle(taker.yaw, yawFromDir(aim.x, aim.z, taker.yaw), 1 - Math.exp(-10 * dt));
  if (sp.type !== 'throw_in') {
    const tx = sp.restPos.x - aim.x * T.TAKER_BEHIND;
    const tz = sp.restPos.z - aim.z * T.TAKER_BEHIND;
    const k = 1 - Math.exp(-7 * dt);
    const nx = taker.pos.x + (tx - taker.pos.x) * k;
    const nz = taker.pos.z + (tz - taker.pos.z) * k;
    taker.vel.x = (nx - taker.pos.x) / Math.max(dt, 1e-4);
    taker.vel.z = (nz - taker.pos.z) / Math.max(dt, 1e-4);
    taker.pos.x = nx;
    taker.pos.z = nz;
  } else {
    taker.vel.x = 0;
    taker.vel.z = 0;
  }
  taker.speed = Math.hypot(taker.vel.x, taker.vel.z);
  if (taker.kickTimer <= 0) taker.animState = taker.speed < 0.55 ? 'idle' : 'run';
}

/** AI choice (blue, or red's auto-take): mirrors the old instant-release logic, with a little variety. */
function planAiTake(engine, sp, taker) {
  const mates = engine.players.filter((p) => p.team === taker.team && p.id !== taker.id && !p.isGK);
  const opps = engine.players.filter((p) => p.team !== taker.team);
  const a = attackDir(taker.team);
  if (sp.type === 'corner') {
    const edge = mates.find((m) => sp.spots.get(m.id)?.label === 'edge');
    if (edge && Math.random() < T.AI_CORNER_SHORT_CHANCE) return { kind: 'ground', target: edge };
    const pen = { x: oppGoalX(taker.team) - a * (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X), z: 0 };
    const box = mates
      .filter((m) => m !== edge)
      .sort((m1, m2) => dist2(m1.pos, pen) - dist2(m2.pos, pen))
      .slice(0, 3);
    const target = box.length ? box[Math.floor(Math.random() * box.length)] : edge || null;
    return { kind: 'lob', target };
  }
  if (sp.type === 'goal_kick') {
    const target = findBestPassTarget(taker, engine.players.filter((p) => p.team === taker.team), opps, a, 0, {
      allowGK: false,
      preferForward: true,
      minDist: 7.0,
      maxDist: 36.0,
    });
    const far = target && dist2(target.pos, taker.pos) > 17;
    return { kind: far ? 'lob' : 'ground', target };
  }
  const target = findBestPassTarget(
    taker,
    engine.players.filter((p) => p.team === taker.team),
    opps,
    sp.defaultAim.x,
    sp.defaultAim.z,
    { allowGK: false, preferForward: true, minDist: 3.0, maxDist: 26.0 }
  );
  const far = target && dist2(target.pos, taker.pos) > 15;
  return { kind: far ? 'lob' : 'ground', target };
}

/** Play the ball: the set piece ends and the ball is live from this touch. */
function takeSetPiece(engine, sp, taker, kind, target, { human = false } = {}) {
  engine.setPiece = null;
  engine.phase = 'playing';
  engine.passTargetId = null;
  taker.gkPose = null;
  for (const p of engine.players) {
    p.hasBall = false;
    p.isPassTarget = false;
  }
  const ball = engine.ball;
  ball.pickupCooldown = 0;
  if (sp.type !== 'throw_in') {
    ball.pos.y = BALL_RADIUS;
  }
  const isGK = sp.type === 'goal_kick';
  const acc = human ? 0.95 : engine.difficulty?.aiPassAccuracy ?? 0.93;
  if (kind === 'lob') {
    engine._executeLobPass(taker, target, {
      accuracy: acc,
      isCorner: sp.type === 'corner',
      isGKDistribution: isGK,
    });
  } else if (kind === 'through') {
    engine._executeThroughPass(taker, target, { accuracy: acc });
  } else {
    engine._executeGroundPass(taker, target, { accuracy: human ? 0.96 : acc, isGKDistribution: isGK });
  }
  // the AI played it: hand the human the red player best placed to defend the delivery
  if (taker.team !== 'red') {
    const ref = target ? target.pos : ball.pos;
    let best = null;
    let bestD = Infinity;
    for (const p of engine.players) {
      if (p.team !== 'red' || p.isGK) continue;
      const d = dist2(p.pos, ref);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) engine._setControlled(best.id);
  }
  engine._emitEvent({ type: 'set_piece_taken', setPieceType: sp.type, team: sp.team, kind, playerId: taker.id });
}

/**
 * One frame of the 'set_piece' phase. `actions` = this frame's consumed input edges.
 */
export function updateSetPiece(engine, dt, actions) {
  const sp = engine.setPiece;
  if (!sp) {
    engine.phase = 'playing';
    return;
  }
  sp.elapsed += dt;
  const taker = engine.players.find((p) => p.id === sp.takerId) || null;
  if (!taker) {
    engine.setPiece = null;
    engine.phase = 'playing';
    return;
  }

  movePlayers(engine, sp, taker, dt);
  resolvePlayerCollisions(engine.players);

  // the taker reaches the ball once it is there: he now holds it
  if (!sp.takerSet && sp.stage === 'placed' && dist2(taker.pos, sp.takerSpot) < T.TAKER_RADIUS) {
    sp.takerSet = true;
    taker.hasBall = true;
    if (sp.type === 'throw_in') taker.gkPose = 'hold'; // same cradle pose as a keeper's catch
  }

  stepSetPieceBall(engine, sp, taker, dt);

  const human = taker.team === 'red';
  let aim = sp.aim;
  if (sp.takerSet && !human && !sp.aiPlan) sp.aiPlan = planAiTake(engine, sp, taker); // lines up on his pick
  if (sp.takerSet) {
    if (human) {
      const move = engine.input.getMoveVector();
      if (move.active) {
        aim = constrainAim(sp, move.x, move.z);
        sp.idleSec = 0;
      } else {
        aim = sp.aim; // keep the last aim
      }
      sp.aim = aim;
      const primary = sp.type === 'corner' ? 'lob' : 'ground';
      const target = pickTarget(engine, taker, aim, primary);
      engine.passTargetId = target ? target.id : null;
    } else if (sp.aiPlan?.target) {
      const t = sp.aiPlan.target;
      aim = constrainAim(sp, t.pos.x - sp.restPos.x, t.pos.z - sp.restPos.z);
      sp.aim = aim;
    }
    aimTaker(sp, taker, aim, dt);
  }

  // ready: ball placed, taker on it, the rest in place (or the regroup time is up)
  if (!sp.ready && sp.takerSet) {
    let allIn = true;
    for (const p of engine.players) {
      if (p.id === taker.id) continue;
      const s2 = sp.spots.get(p.id);
      if (s2 && Math.hypot(s2.x - p.pos.x, s2.z - p.pos.z) > T.IN_PLACE_RADIUS) {
        allIn = false;
        break;
      }
    }
    if (allIn || sp.elapsed >= T.MAX_REGROUP_SEC) {
      sp.ready = true;
      sp.readyElapsed = 0;
      sp.idleSec = 0;
    }
  }

  // flags for the snapshot (pass-target ring, controlled marker)
  for (const p of engine.players) {
    p.isControlled = p.id === engine.controlledId;
    p.isPassTarget = p.id === engine.passTargetId;
  }

  if (!sp.ready) return;
  sp.readyElapsed += dt;
  sp.idleSec += dt;

  if (human) {
    const pressed = actions.passPressed || actions.throughPressed || actions.lobPressed || actions.shootPressed;
    if (pressed) {
      const kind = actions.passPressed ? 'ground' : actions.throughPressed ? 'through' : 'lob';
      takeSetPiece(engine, sp, taker, kind, pickTarget(engine, taker, sp.aim, kind), { human: true });
      return;
    }
    if (sp.idleSec >= T.HUMAN_AUTO_TAKE_SEC || sp.readyElapsed >= T.HUMAN_MAX_WAIT_SEC) {
      const plan = planAiTake(engine, sp, taker);
      takeSetPiece(engine, sp, taker, plan.kind, plan.target);
    }
    return;
  }

  if (!sp.aiPlan) sp.aiPlan = planAiTake(engine, sp, taker);
  if (sp.readyElapsed >= sp.aiTakeAt) {
    takeSetPiece(engine, sp, taker, sp.aiPlan.kind, sp.aiPlan.target);
  }
}

/** Snapshot block for HUD / touch controls. */
export function setPieceSnapshot(sp) {
  if (!sp) return null;
  return {
    type: sp.type,
    team: sp.team,
    takerId: sp.takerId,
    stage: sp.stage,
    takerSet: sp.takerSet,
    ready: sp.ready,
  };
}
