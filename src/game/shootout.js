// Rzuty karne (seria jedenastek) after a level match: Twierdza (after one golden-goal period), friendly and
// online when the "Karne" setting is on (MatchEngine `shootout` option).
//
// Every kick is an ordinary penalty set piece (setPieces.js: the taker aims with the reticle and charges the
// power, the human keeper picks a side, the AI guesses), so the controls are the ones the player already
// knows. This module only runs the series around it:
//   phase 'shootout'  — intro / the beat between kicks: everybody stands, the next kick is set up;
//   phase 'set_piece' — the kick itself is lined up (engine -> updateSetPiece);
//   phase 'playing'   — the ball is struck: only the keeper, the ball and the goal frame move, no rebounds;
//                       the kick is over on a goal, a save / catch, the ball going out or dying.
// Kicks alternate ends (each keeper stays in his own goal), five each, then sudden death in pairs.
// Who kicks first is a coin toss (unless the match sets engine.shootoutPlan: OSTATNIA SZANSA, lateStart.js).

import { PITCH, BALL_RADIUS } from './constants.js';
import { stepBallPhysics, resetBallAt, updateDribbleMagnetism } from './physics.js';
import { updateGoalkeeperAI, yawFromDir, lerpAngle } from './ai.js';
import { beginSetPiece, clearLiveSetPiece, updateLiveSetPiece } from './setPieces.js';
import { attackDir, areSidesSwapped, setSidesSwapped } from './sides.js';

export const SHOOTOUT_TUNING = Object.freeze({
  ROUNDS: 5,
  INTRO_SEC: 2.6, // "Rzuty karne" card before the first kick
  BETWEEN_SEC: 0.7, // after a result before the next kick is placed
  RESULT_SEC: 1.9, // the result stays on screen (ball in the net / keeper on the floor)
  KICK_MAX_SEC: 3.4, // a kick is over by then whatever happens
  DEAD_SPEED: 1.0, // ball slower than this (after DEAD_AFTER) = it's over
  DEAD_AFTER: 0.9,
  CENTRE_SPACING: 2.1, // the others stand along the halfway line, this far apart
});
const T = SHOOTOUT_TUNING;

const other = (team) => (team === 'red' ? 'blue' : 'red');

/** Kick order: best finishers first, the keeper last (cycles if it goes that long). */
function takerOrder(engine, team) {
  const mates = engine.players.filter((p) => p.team === team);
  const outfield = mates.filter((p) => !p.isGK).sort((a, b) => (b.stats?.sho ?? 0) - (a.stats?.sho ?? 0));
  const gk = mates.filter((p) => p.isGK);
  return [...outfield, ...gk].map((p) => p.id);
}

function tally(so) {
  const t = { red: 0, blue: 0, redTaken: 0, blueTaken: 0 };
  for (const k of so.kicks) {
    t[`${k.team}Taken`] += 1;
    if (k.scored) t[k.team] += 1;
  }
  return t;
}

/** 'red' | 'blue' once the series is decided, else null. */
function decided(so) {
  const t = tally(so);
  const R = T.ROUNDS;
  if (t.redTaken <= R && t.blueTaken <= R) {
    if (t.red > t.blue + (R - t.blueTaken)) return 'red';
    if (t.blue > t.red + (R - t.redTaken)) return 'blue';
    if (t.redTaken === R && t.blueTaken === R && t.red !== t.blue) return t.red > t.blue ? 'red' : 'blue';
    return null;
  }
  // sudden death: after each pair
  if (t.redTaken === t.blueTaken && t.red !== t.blue) return t.red > t.blue ? 'red' : 'blue';
  return null;
}

function nextTeam(so) {
  return so.kicks.length % 2 === 0 ? so.first : other(so.first);
}

/** Halfway-line spot for everyone not involved in this kick (and the kicking team's keeper). */
function standSpots(engine, sp) {
  const spots = new Map();
  const idle = engine.players.filter((p) => p.id !== sp.takerId && !(p.isGK && p.team !== sp.team));
  idle.sort((a, b) => (a.team === b.team ? a.id.localeCompare(b.id) : a.team === 'red' ? -1 : 1));
  const n = idle.length;
  idle.forEach((p, i) => {
    const z = (i - (n - 1) / 2) * T.CENTRE_SPACING;
    spots.set(p.id, { x: 0, z, label: 'shootout' });
  });
  return spots;
}

function standStill(p, dt, face) {
  const k = Math.exp(-10 * dt);
  p.vel.x *= k;
  p.vel.z *= k;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (face) p.yaw = lerpAngle(p.yaw, yawFromDir(face.x - p.pos.x, face.z - p.pos.z, p.yaw), 1 - Math.exp(-6 * dt));
  if (p.kickTimer <= 0 && !(p.diveTimer > 0)) p.animState = p.speed < 0.5 ? 'idle' : 'run';
}

/**
 * Who goes through a tie (a second leg: firstLeg = the first leg's score, red's first): more goals over both legs,
 * then more away goals (red's in the first leg against blue's in this one); null = level (penalties), or the
 * score itself with no first leg.
 */
export function tieWinner(score, firstLeg = null) {
  const red = (score?.red || 0) + (firstLeg?.red || 0);
  const blue = (score?.blue || 0) + (firstLeg?.blue || 0);
  if (red !== blue) return red > blue ? 'red' : 'blue';
  if (firstLeg && (firstLeg.red || 0) !== (score?.blue || 0)) return (firstLeg.red || 0) > (score?.blue || 0) ? 'red' : 'blue';
  return null;
}

/** Level after the last period: start the series (called from the half-time beat). */
export function beginShootout(engine) {
  // engine.shootoutPlan (OSTATNIA SZANSA, lateStart.js): who kicks first, and a team's takers of the day (their
  // ids first, in that order, then the rest as usual); end: 'red' | 'blue' - every kick at the goal that team attacks
  // now (Saragossa 2000: all of them at one end, as that day)
  const plan = engine.shootoutPlan || null;
  const orderOf = (team) => {
    const base = takerOrder(engine, team);
    const own = (plan?.order?.[team] || []).filter((id) => base.includes(id));
    return [...own, ...base.filter((id) => !own.includes(id))];
  };
  const so = {
    first: plan?.first === 'red' || plan?.first === 'blue' ? plan.first : Math.random() < 0.5 ? 'red' : 'blue',
    kicks: [], // { team, playerId, scored, saved }
    order: { red: orderOf('red'), blue: orderOf('blue') },
    taken: { red: 0, blue: 0 },
    stage: 'intro', // 'intro' | 'kick' | 'result' | 'between'
    t: T.INTRO_SEC,
    live: null,
    winner: null,
    done: false,
    endDir: plan?.end === 'red' || plan?.end === 'blue' ? attackDir(plan.end) : 0, // (0: each side at the goal it attacks)
  };
  engine.shootout = so;
  engine.phase = 'shootout';
  engine.setPiece = null;
  clearLiveSetPiece(engine);
  engine._resetShotCharge?.();
  // everybody to the halfway line, the keepers in their goals
  resetBallAt(engine.ball, 0, 0, BALL_RADIUS);
  engine.ball.ownerId = null;
  const field = engine.players.filter((p) => !p.isGK);
  field.sort((a, b) => (a.team === b.team ? a.id.localeCompare(b.id) : a.team === 'red' ? -1 : 1));
  field.forEach((p, i) => {
    p.pos.x = 0;
    p.pos.z = (i - (field.length - 1) / 2) * T.CENTRE_SPACING;
  });
  for (const p of engine.players) {
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.hasBall = false;
    p.oneTwo = null;
    p.skillMove = null;
    p.tackleTimer = 0;
    p.stunTimer = 0;
    p.scripted = false;
    p.animState = 'idle';
    if (p.isGK) {
      const own = -attackDir(p.team) * (PITCH.HALF_LENGTH - 0.4);
      p.pos.x = own;
      p.pos.z = 0;
      p.diveTimer = 0;
      p.gkDownTimer = 0;
      p.gkPose = null;
      p.yaw = yawFromDir(attackDir(p.team), 0, p.yaw);
    } else {
      p.yaw = yawFromDir(0, p.pos.z > 0 ? -1 : 1, p.yaw);
    }
  }
  engine._emitEvent({ type: 'shootout_start', first: so.first });
}

function startKick(engine, so) {
  const team = nextTeam(so);
  const order = so.order[team].filter((id) => engine.players.some((p) => p.id === id));
  if (!order.length) {
    // nobody left to kick (cannot really happen): the other side wins it
    finish(engine, so, other(team));
    return;
  }
  const takerId = order[so.taken[team] % order.length];
  so.taken[team] += 1;
  // one end for everybody (shootoutPlan.end): the sides turned so the kicking team attacks that goal (the keeper
  // facing it is then the one in it; the kicking side's keeper waits on the halfway line)
  if (so.endDir && attackDir(team) !== so.endDir) {
    setSidesSwapped(!areSidesSwapped());
    engine.sidesSwapped = areSidesSwapped();
  }
  const sp = beginSetPiece(engine, { type: 'penalty', team, pos: { x: 0, z: 0 }, takerId });
  sp.shootout = true;
  // no toss, no regroup: the ball is on the spot, the taker behind it, the rest on the halfway line
  sp.stage = 'placed';
  sp.outRoll = 0;
  const ball = engine.ball;
  resetBallAt(ball, sp.restPos.x, sp.restPos.z, BALL_RADIUS);
  ball.ownerId = null;
  const stand = standSpots(engine, sp);
  for (const [id, s] of stand) sp.spots.set(id, s);
  for (const p of engine.players) {
    const s = sp.spots.get(p.id);
    if (p.id === sp.takerId) {
      p.pos.x = sp.takerSpot.x;
      p.pos.z = sp.takerSpot.z;
      p.yaw = yawFromDir(sp.aim.x, sp.aim.z, p.yaw);
    } else if (s) {
      p.pos.x = s.x;
      p.pos.z = s.z;
      if (p.isGK && p.team !== team) p.yaw = yawFromDir(-attackDir(team), 0, p.yaw);
    }
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.diveTimer = 0;
    p.gkDownTimer = 0;
    p.gkPose = null;
    p.animState = 'idle';
    sp.react.set(p.id, 0);
  }
  sp.takerSet = true;
  const taker = engine.players.find((p) => p.id === sp.takerId);
  if (taker) taker.hasBall = true;
  engine.setPiece = sp;
  engine.phase = 'set_piece';
  so.stage = 'kick';
  so.live = null;
  engine._emitEvent({ type: 'shootout_next', team, playerId: sp.takerId, round: Math.ceil((so.kicks.length + 1) / 2) });
}

function finish(engine, so, winner) {
  so.winner = winner;
  so.done = true;
  so.stage = 'done';
  engine.setPiece = null;
  clearLiveSetPiece(engine);
  const t = tally(so);
  engine._emitEvent({ type: 'shootout_end', winner, tally: { red: t.red, blue: t.blue } });
  engine._finishMatch();
}

function record(engine, so, { scored, saved }) {
  const live = so.live;
  so.kicks.push({ team: live.team, playerId: live.takerId, scored, saved });
  so.stage = 'result';
  so.t = T.RESULT_SEC;
  clearLiveSetPiece(engine);
  const t = tally(so);
  engine._emitEvent({
    type: 'shootout_kick',
    team: live.team,
    playerId: live.takerId,
    scored,
    saved,
    tally: { red: t.red, blue: t.blue },
  });
}

/** The struck ball: keeper, ball, frame. */
function stepKick(engine, so, dt) {
  const ball = engine.ball;
  const live = so.live;
  live.t += dt;
  if (engine.setPieceLive) updateLiveSetPiece(engine, dt);
  const keeper = engine.players.find((p) => p.id === live.keeperId) || null;
  const aiCtx = {
    ball,
    players: engine.players,
    owner: null,
    roles: engine._aiRoles || {},
    humanTeams: engine.humanTeams,
    possessionSec: 0,
    difficulty: engine.difficulty,
    actions: engine._aiActions,
  };
  for (const p of engine.players) {
    if (p === keeper && !p.hasBall) updateGoalkeeperAI(p, aiCtx, dt);
    else standStill(p, dt, ball.pos);
  }
  engine._resolveGoalkeeperContacts(dt);
  const phys = stepBallPhysics(ball, dt, { checkRules: true, owner: null });
  for (const evt of phys.events) engine._emitEvent(evt);
  if (phys.goalScored) {
    if (phys.goalScored === live.team) {
      engine.stats.goalsFromShootout = (engine.stats.goalsFromShootout || 0) + 1;
      engine._emitEvent({ type: 'shootout_goal', team: live.team, playerId: live.takerId, pos: { ...ball.pos } });
    }
    record(engine, so, { scored: phys.goalScored === live.team, saved: false });
    return;
  }
  const keeperTouched = keeper && ball.lastTouchPlayerId === keeper.id;
  if (ball.ownerId) {
    record(engine, so, { scored: false, saved: true });
    return;
  }
  if (phys.outOfBounds) {
    record(engine, so, { scored: false, saved: Boolean(keeperTouched) });
    return;
  }
  const speed = Math.hypot(ball.vel.x, ball.vel.z);
  if (live.t >= T.KICK_MAX_SEC || (live.t >= T.DEAD_AFTER && speed < T.DEAD_SPEED && ball.pos.y < 0.6)) {
    record(engine, so, { scored: false, saved: Boolean(keeperTouched) });
  }
}

/**
 * One frame of the series in phases 'shootout' / 'playing' (the 'set_piece' frames go through
 * updateSetPiece as usual). Actions are consumed (no free play).
 */
export function stepShootout(engine, dt) {
  const so = engine.shootout;
  if (!so || so.done) return;
  const ball = engine.ball;

  if (engine.phase === 'playing' && so.stage === 'kick') {
    // the kick was just taken (setPieces.takeShotPiece switched to 'playing')
    if (!so.live) {
      const live = engine.setPieceLive;
      so.live = {
        t: 0,
        team: live?.team || nextTeam(so),
        takerId: live?.takerId || null,
        keeperId: live?.keeperId || null,
      };
    }
    stepKick(engine, so, dt);
    return;
  }

  // result / beat between kicks: the ball settles (in the net, out, at the keeper's feet), nobody plays
  if (so.stage === 'result' || so.stage === 'between' || so.stage === 'intro') {
    if (!ball.ownerId) {
      stepBallPhysics(ball, dt, { checkRules: false, owner: null });
      if (Math.abs(ball.pos.x) > PITCH.HALF_LENGTH + 2.5 || Math.abs(ball.pos.z) > PITCH.HALF_WIDTH + 2.5) {
        ball.vel.x = 0;
        ball.vel.z = 0;
      }
    }
    const keeper = so.live ? engine.players.find((p) => p.id === so.live.keeperId) : null;
    for (const p of engine.players) {
      if (p === keeper && (p.diveTimer > 0 || p.gkDownTimer > 0)) {
        updateGoalkeeperAI(p, { ball, players: engine.players, owner: null, roles: engine._aiRoles || {}, humanTeams: engine.humanTeams, possessionSec: 0, difficulty: engine.difficulty, actions: engine._aiActions }, dt);
        if (p.hasBall) p.gkHoldTimer = 99; // holds it, no distribution
      } else {
        standStill(p, dt, so.stage === 'intro' ? { x: 0, z: 0 } : ball.pos);
      }
    }
    if (ball.ownerId) {
      // caught: the ball rides the keeper's hands / chest (still on the floor after the dive) and its velocity is
      // his, not the shot's (a held ball kept spinning in his hands at the pace of the kick)
      const holder = engine.players.find((p) => p.id === ball.ownerId);
      if (holder) updateDribbleMagnetism(ball, holder, dt);
      else ball.vel.x = ball.vel.y = ball.vel.z = 0;
      ball.curve = 0;
      ball.topSpin = 0;
    }
    so.t -= dt;
    if (so.t > 0) return;
    if (so.stage === 'result') {
      const winner = decided(so);
      if (winner) {
        finish(engine, so, winner);
        return;
      }
      so.stage = 'between';
      so.t = T.BETWEEN_SEC;
      return;
    }
    for (const p of engine.players) p.hasBall = false;
    ball.ownerId = null;
    startKick(engine, so);
  }
}

/** Snapshot for the HUD / online state. */
export function shootoutSnapshot(so) {
  if (!so) return null;
  const t = tally(so);
  return {
    first: so.first,
    kicks: so.kicks.map((k) => ({ team: k.team, scored: k.scored })),
    red: t.red,
    blue: t.blue,
    next: so.done ? null : nextTeam(so),
    stage: so.stage,
    done: so.done,
    winner: so.winner,
    rounds: T.ROUNDS,
  };
}
