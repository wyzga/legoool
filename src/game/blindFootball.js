// BLIND FUTBOL (sekcja Wisły): a match of the rules of blind football on the R22 stadium, one of the offline
// modes (the menu's GRA OFFLINE, or main.js ?blind=1). The engine side; the look is scene/blindFootballFx.js, the
// sound game/blindAudio.js, the "Tryb opaski" view ui/blindView.js.
//
//   5 na 5           four outfield players in blindfolds and a sighted keeper (slots GK, DEF_L, DEF_R, MID_L,
//                    FWD; MID_R sits out, as ROZWAŁKA's benched men)
//   bandy            advertising boards along the two touchlines, BOARD_OFF outside them: no throw-ins (a
//                    ball above their top drops back off an unseen net: NET_BOUNCE), the players stay inside
//                    them. The goal lines are open: corners (no header, so no aerial duel) and goal kicks
//   karne            6 m for a foul in the D-shaped area (fouls.js foulRestartType) and for a keeper who plays
//                    the ball outside his area; 8 m (przedłużony) for a team's ACCUM_FOULS-th foul of a half
//                    and every one after it (the count starts again at the break)
//   bez główek       no headers of any kind, standing, diving or a set-piece duel (aerials.js, setPieceQte.js)
//   VOY!             a man going for the ball carrier calls "VOY!" (Spanish "I'm coming") before he gets
//                    there: VOY_RANGE, once per VOY_CD; every tackle is preceded by one (blindOnTackle)
//   bez wślizgów     no slide tackles: a slide becomes a standing poke (matchEngine _executeTackle)
//   bramkarz         the keeper stays in his small area (GK_DEPTH x 2 GK_HALF_W in front of his goal)
//   przewodnik       each side's guide behind the goal it attacks: with his side's man on the ball in reach
//                    (GUIDE_RANGE) he taps both posts and calls the way ("lewo", "prawo", "środek",
//                    "strzelaj"), every GUIDE_EVERY seconds
//
// Events (to the scene, the sound and the view through matchEngine._emitEvent):
//   blind_voy    { team, playerId, pos }
//   blind_guide  { team, call, end, pos } (end: ±1, the goal's end; pos: the carrier)
//   blind_board  { pos, speed, side }
//   blind_keeper_out { team, playerId, pos } (then the 6 m penalty)
import { PITCH, BALL_RADIUS, BLIND_PITCH } from './constants.js';
import { attackDir, ownGoalX, oppGoalX, teamAttackingEnd } from './sides.js';
import { yawFromDir } from './ai.js';

export const BLIND = Object.freeze({
  SLOTS: Object.freeze([0, 1, 2, 3, 5]), // GK, DEF_L, DEF_R, MID_L, FWD
  BOARD_H: 1.0, // m: the boards' top
  BOARD_OFF: 0.3, // m: the boards' face outside the touchlines
  CORNER_IN: 1.7, // m from the touchline to a corner's ball: its taker's run-up stays inside the boards
  GOAL_KICK_DEPTH: 2.2, // m from the line to a goal kick's ball: the keeper's own area
  BOARD_BOUNCE: 0.62, // of the speed into the board
  NET_BOUNCE: 0.35, // ...into the unseen net above it
  ACCUM_FOULS: 5, // a team's fouls in a half from which each one is an 8 m penalty
  PLAYER_IN: 0.2, // m: the players' centres stay this far inside the lines
  GK_SLACK: 0.7, // m past his area before the keeper's touch is a foul (the ball clearly outside)
  GK_ERR: 0.06, // ...the chance the AI keeper plays such a ball all the same
  BOARD_EVENT_SPEED: 2.2, // m/s into the board: a knock worth a sound
  VOY_RANGE: 4.4, // m from the carrier
  VOY_CLOSING: 0.6, // m/s at least towards the carrier (a man walking away calls nothing)
  VOY_CD: 2.4, // s between two calls of one man
  VOY_TACKLE_SEC: 1.2, // s: a tackle this long after his last call needs no new one
  GK_DEPTH: BLIND_PITCH.GOAL_AREA_DEPTH, // the keeper's area (the drawn box): from his line out
  GK_HALF_W: BLIND_PITCH.GOAL_AREA_HALF_WIDTH,
  GUIDE_RANGE: 20, // m from the goal line he guides towards
  GUIDE_EVERY: 1.7, // s between two calls of one guide
  GUIDE_CENTER: 2.6, // m off the middle: "środek"
  GUIDE_SHOOT: 11, // m from the line, in the middle: "strzelaj"
});

/** The call a guide gives a carrier at (x, z) going for the goal at the end `end` (±1). Pure: the test runs it. */
export function guideCall(x, z, end) {
  const dist = PITCH.HALF_LENGTH - end * x;
  if (Math.abs(z) < BLIND.GUIDE_CENTER) return dist < BLIND.GUIDE_SHOOT ? 'shoot' : 'center';
  // facing the goal (+x with end +1) his left is -z: the goal (z = 0) is to his left when z * end > 0
  return z * end > 0 ? 'left' : 'right';
}

/** startMatch: five a side, the boards, the calls. */
export function beginBlind(engine) {
  engine.blind = {
    voy: new Map(), // playerId -> { cd, at }: the time left to the next call, the clock of the last
    guide: { red: 0, blue: 0 }, // s to the next call
    boardCd: 0,
    clock: 0,
    fouls: { red: 0, blue: 0 }, // team fouls in this half (blindTeamFoul)
    half: engine.half,
    keeperOut: null, // a keeper's touch outside his area, to be whistled (blindKeeperTouch)
    run: null, // the computer's man going off a two-man corner (startBlindRun)
    cage: null,
  };
  engine.blind.cage = (ball, prevX, prevY, prevZ, dt, events) => blindCage(engine, ball, events);
  const all = [...engine.players, ...engine.sentOff];
  const keep = (p) => BLIND.SLOTS.includes(p.slotIndex);
  engine.players = all.filter(keep);
  engine.sentOff = all.filter((p) => !keep(p));
  for (const p of engine.sentOff) {
    p.sentOff = true;
    p.benched = true; // sits out (no red card on the scorebug)
    p.offPitch = true;
    p.hasBall = false;
    p.pos.x = 0;
    p.pos.z = -PITCH.HALF_WIDTH - 8;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
  }
}

/**
 * stepBallPhysics' cage: the boards along the two touchlines. The goal lines are open (corners and goal kicks
 * there, physics.js).
 */
export function blindCage(engine, ball, events) {
  const b = engine.blind;
  if (!b) return;
  const r = ball.radius || BALL_RADIUS;
  const high = ball.pos.y > BLIND.BOARD_H + r * 0.5;
  const keep = high ? BLIND.NET_BOUNCE : BLIND.BOARD_BOUNCE;
  const knock = (speed, x, z, side) => {
    if (high || ball.ownerId || speed < BLIND.BOARD_EVENT_SPEED || b.boardCd > 0) return;
    b.boardCd = 0.15;
    events.push({ type: 'blind_board', pos: { x, y: ball.pos.y, z }, speed, side });
  };

  const maxZ = PITCH.HALF_WIDTH + BLIND.BOARD_OFF - r;
  if (Math.abs(ball.pos.z) > maxZ) {
    const s = Math.sign(ball.pos.z);
    ball.pos.z = s * maxZ;
    if (ball.vel.z * s > 0) {
      const sp = Math.abs(ball.vel.z);
      ball.vel.z = -ball.vel.z * keep;
      ball.vel.x *= 0.92;
      ball.curve = 0;
      knock(sp, ball.pos.x, s * PITCH.HALF_WIDTH, s);
    }
  }
}

/** One more foul by `team`: its count in this half (it starts again at the break). */
export function blindTeamFoul(engine, team) {
  const b = engine.blind;
  if (!b) return 0;
  if (b.half !== engine.half) {
    b.half = engine.half;
    b.fouls.red = 0;
    b.fouls.blue = 0;
  }
  b.fouls[team] += 1;
  return b.fouls[team];
}

/** The ball clearly outside the area of `team`'s keeper (pure). */
export function outsideKeeperArea(pos, team) {
  return (
    Math.abs(pos.x - ownGoalX(team)) > BLIND.GK_DEPTH + BLIND.GK_SLACK ||
    Math.abs(pos.z) > BLIND.GK_HALF_W + BLIND.GK_SLACK
  );
}

/**
 * A ball outside his area is not the keeper's: he waits for it to come in, whoever steers him (a pass back would
 * otherwise be a penalty the moment he reached out for it). Only the computer's keeper still goes for a rival's
 * ball now and then (GK_ERR, rolled once for each flight of the ball): the penalty of the rule.
 */
export function blindKeeperLeaves(engine, gk, pos) {
  if (!engine.blind || !gk.isGK || !outsideKeeperArea(pos, gk.team)) return false;
  if (engine.ball.lastTouchTeam === gk.team || engine.isControlledId?.(gk.id)) return true;
  const seq = engine.ball.flightSeq || 0;
  if (gk._blindRoll?.seq !== seq) gk._blindRoll = { seq, r: Math.random() };
  return gk._blindRoll.r >= BLIND.GK_ERR;
}

/** A keeper takes or strikes the ball at `pos` (matchEngine): outside his area it is a foul, whistled next step. */
export function blindKeeperTouch(engine, gk, pos) {
  const b = engine.blind;
  if (!b || !gk.isGK || b.keeperOut || engine.phase !== 'playing' || engine.shootout || !outsideKeeperArea(pos, gk.team)) return;
  b.keeperOut = { id: gk.id, pos: { x: pos.x, y: 0, z: pos.z } };
}

/** The keeper's foul, whistled: the 6 m penalty. */
function stepKeeperRule(engine) {
  const b = engine.blind;
  const out = b.keeperOut;
  if (!out) return;
  b.keeperOut = null;
  const gk = engine.players.find((p) => p.id === out.id);
  if (!gk || engine.phase !== 'playing') return; // (a goal or another whistle came first)
  const team = gk.team === 'red' ? 'blue' : 'red';
  engine.stats.fouls[gk.team] += 1;
  engine._emitEvent({ type: 'blind_keeper_out', team: gk.team, playerId: gk.id, victimTeam: team, pos: out.pos });
  engine.ball.ownerId = null;
  gk.hasBall = false;
  gk.gkHoldTimer = 0;
  gk.gkPose = null;
  engine._setupSetPiece({ type: 'penalty', team, pos: { x: oppGoalX(team) - attackDir(team) * (PITCH.HALF_LENGTH - BLIND_PITCH.SPOT_X), z: 0 } });
}

const voyOf = (b, id) => {
  let v = b.voy.get(id);
  if (!v) b.voy.set(id, (v = { cd: 0, at: -99 }));
  return v;
};

function callVoy(engine, p) {
  const b = engine.blind;
  const v = voyOf(b, p.id);
  v.cd = BLIND.VOY_CD;
  v.at = b.clock;
  engine._emitEvent({ type: 'blind_voy', team: p.team, playerId: p.id, pos: { x: p.pos.x, y: 0, z: p.pos.z } });
}

/** The keeper of `team` back into his area (pure on the position). */
export function clampKeeper(p, team) {
  const gx = ownGoalX(team);
  const dir = Math.sign(gx) || 1; // +1: his goal at +x
  const inner = gx - dir * BLIND.GK_DEPTH;
  if (dir > 0 ? p.pos.x < inner : p.pos.x > inner) {
    p.pos.x = inner;
    if (p.vel.x * dir < 0) p.vel.x = 0;
  }
  if (Math.abs(p.pos.z) > BLIND.GK_HALF_W) {
    p.pos.z = Math.sign(p.pos.z) * BLIND.GK_HALF_W;
    if (p.vel.z * p.pos.z > 0) p.vel.z = 0;
  }
}

/** The computer's run off a two-man corner: a feint towards the boards, then round "bananem" at the goal. */
export const BLIND_RUN = Object.freeze({
  SPEED: 5.2, // m/s with the ball
  FEINT_SEC: 0.3, // the step the wrong way first
  SHOOT_DIST: 10, // m from the goal: the run is over, he shoots
  MAX_SEC: 3.4,
});

export function startBlindRun(engine, p) {
  if (!engine.blind) return;
  const a = attackDir(p.team);
  const gx = oppGoalX(p.team);
  const s = Math.sign(p.pos.z) || 1;
  engine.blind.run = {
    id: p.id,
    t: 0, // s with the ball
    wait: 0, // s to get it
    u: 0, // along the curve
    from: { x: p.pos.x, z: p.pos.z },
    bend: { x: gx - a * 12, z: s * 13 },
    to: { x: gx - a * 7.5, z: s * 1.2 },
  };
}

/** One step of that run (matchEngine's AI loop): true when it moved him, false leaves him to the AI. */
export function blindRunStep(engine, p, dt) {
  const r = engine.blind?.run;
  if (!r || r.id !== p.id) return false;
  const R = BLIND_RUN;
  const owns = engine.ball.ownerId === p.id;
  r.wait += dt;
  const lost = (r.t > 0 && !owns) || r.wait > R.MAX_SEC || engine.phase !== 'playing' || p.stunTimer > 0 || p.tackleTimer > 0;
  if (lost || r.u >= 1 || Math.hypot(oppGoalX(p.team) - p.pos.x, p.pos.z) < R.SHOOT_DIST) {
    engine.blind.run = null;
    return false;
  }
  if (!owns) return false; // (the touch is still on its way: he takes it as any pass)
  r.t += dt;
  let tx;
  let tz;
  if (r.t < R.FEINT_SEC) {
    tx = p.pos.x;
    tz = p.pos.z + (Math.sign(r.from.z) || 1);
  } else {
    // a quadratic curve from where he took it, round wide, in at the goal
    const len = Math.hypot(r.bend.x - r.from.x, r.bend.z - r.from.z) + Math.hypot(r.to.x - r.bend.x, r.to.z - r.bend.z);
    r.u = Math.min(1, r.u + (R.SPEED * dt) / Math.max(1, len * 0.9));
    const v = Math.min(1, r.u + 0.08); // (he runs at the point a step ahead)
    const k = 1 - v;
    tx = k * k * r.from.x + 2 * k * v * r.bend.x + v * v * r.to.x;
    tz = k * k * r.from.z + 2 * k * v * r.bend.z + v * v * r.to.z;
  }
  const dx = tx - p.pos.x;
  const dz = tz - p.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  p.vel.x = (dx / d) * R.SPEED;
  p.vel.z = (dz / d) * R.SPEED;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = R.SPEED;
  p.yaw = yawFromDir(dx, dz, p.yaw);
  p.animState = 'run';
  return true;
}

/** A player inside the side boards (the goal lines are open). */
export function clampToBoards(p) {
  const maxZ = PITCH.HALF_WIDTH - BLIND.PLAYER_IN;
  if (Math.abs(p.pos.z) > maxZ) p.pos.z = Math.sign(p.pos.z) * maxZ;
}

/** Every step after the players moved: the calls, the guides, the keepers in their areas, the boards. */
export function stepBlind(engine, dt) {
  const b = engine.blind;
  if (!b) return;
  b.clock += dt;
  if (b.boardCd > 0) b.boardCd = Math.max(0, b.boardCd - dt);
  for (const v of b.voy.values()) if (v.cd > 0) v.cd = Math.max(0, v.cd - dt);
  const inPlay = engine.phase === 'playing' || engine.phase === 'set_piece' || engine.phase === 'kickoff';
  for (const p of engine.players) {
    if (p.offPitch || p.sentOff) continue;
    if (inPlay) clampToBoards(p);
    if (p.isGK) clampKeeper(p, p.team);
  }
  stepKeeperRule(engine);
  const live = engine.phase === 'playing';
  const owner = engine.ball.ownerId ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
  if (!live || !owner) {
    b.guide.red = Math.min(b.guide.red, 0.4);
    b.guide.blue = Math.min(b.guide.blue, 0.4);
    return;
  }
  // VOY!: the rivals closing in on the carrier
  for (const p of engine.players) {
    if (p.team === owner.team || p.isGK || p.offPitch || p.sentOff) continue;
    const dx = owner.pos.x - p.pos.x;
    const dz = owner.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > BLIND.VOY_RANGE || d < 1e-3) continue;
    const closing = (p.vel.x * dx + p.vel.z * dz) / d;
    if (closing < BLIND.VOY_CLOSING) continue;
    if (voyOf(b, p.id).cd > 0) continue;
    callVoy(engine, p);
  }
  // the carrier's guide
  for (const team of ['red', 'blue']) {
    b.guide[team] = Math.max(0, b.guide[team] - dt);
    if (owner.team !== team || owner.isGK || b.guide[team] > 0) continue;
    const end = attackDir(team);
    if (Math.abs(oppGoalX(team) - owner.pos.x) > BLIND.GUIDE_RANGE) continue;
    b.guide[team] = BLIND.GUIDE_EVERY;
    const call = guideCall(owner.pos.x, owner.pos.z, end);
    engine._emitEvent({ type: 'blind_guide', team, call, end, pos: { x: owner.pos.x, y: 0, z: owner.pos.z } });
  }
}

/** _executeTackle: no tackle without "VOY!" (the rule): the call goes out with it if he had not called. */
export function blindOnTackle(engine, p) {
  const b = engine.blind;
  if (!b || !p || p.isGK) return;
  const v = voyOf(b, p.id);
  if (b.clock - v.at > BLIND.VOY_TACKLE_SEC) callVoy(engine, p);
}

/** getState: what the scene needs (the rest comes with the events). */
export function blindSnapshot(engine) {
  const b = engine.blind;
  return b ? { on: true, boardH: BLIND.BOARD_H, fouls: { ...b.fouls } } : null;
}
