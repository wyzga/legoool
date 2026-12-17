// BLIND FUTBOL (sekcja Wisły): a match of the rules of blind football on the R22 stadium, started only from a
// link (main.js ?blind=1, not in the menu). The engine side; the look is scene/blindFootballFx.js, the
// sound game/blindAudio.js, the "Tryb opaski" view ui/blindView.js.
//
//   5 na 5           four outfield players in blindfolds and a sighted keeper (slots GK, DEF_L, DEF_R, MID_L,
//                    FWD; MID_R sits out, as ROZWAŁKA's benched men)
//   bandy            boards along both touchlines (BOARD_H high): a ball below their top bounces back into
//                    play, only one lifted over them goes out (then the usual restart); the ends are as ever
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
import { PITCH, BALL_RADIUS } from './constants.js';
import { attackDir, ownGoalX, oppGoalX } from './sides.js';

export const BLIND = Object.freeze({
  SLOTS: Object.freeze([0, 1, 2, 3, 5]), // GK, DEF_L, DEF_R, MID_L, FWD
  BOARD_H: 1.0, // m: the boards' top
  BOARD_BOUNCE: 0.62, // of the speed into the board
  BOARD_EVENT_SPEED: 2.2, // m/s into the board: a knock worth a sound
  VOY_RANGE: 4.4, // m from the carrier
  VOY_CLOSING: 0.6, // m/s at least towards the carrier (a man walking away calls nothing)
  VOY_CD: 2.4, // s between two calls of one man
  VOY_TACKLE_SEC: 1.2, // s: a tackle this long after his last call needs no new one
  GK_DEPTH: PITCH.GOAL_AREA_DEPTH, // the keeper's area: from his line out
  GK_HALF_W: PITCH.GOAL_AREA_HALF_WIDTH,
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
    cage: null,
  };
  engine.blind.cage = (ball, prevX, prevY, prevZ, dt, events) => blindCage(engine, ball, dt, events);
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

/** stepBallPhysics' cage: the boards along the touchlines. */
export function blindCage(engine, ball, dt, events) {
  const b = engine.blind;
  if (!b) return;
  const r = ball.radius || BALL_RADIUS;
  const maxZ = PITCH.HALF_WIDTH - r;
  if (Math.abs(ball.pos.z) <= maxZ || ball.pos.y > BLIND.BOARD_H + r * 0.5) return;
  // (a ball already past the goal line is the goal's or out over it: the boards stop at the corners)
  if (Math.abs(ball.pos.x) > PITCH.HALF_LENGTH) return;
  const s = Math.sign(ball.pos.z);
  ball.pos.z = s * maxZ;
  if (ball.vel.z * s <= 0) return;
  const sp = Math.abs(ball.vel.z);
  ball.vel.z = -ball.vel.z * BLIND.BOARD_BOUNCE;
  ball.vel.x *= 0.92;
  ball.curve = 0;
  if (ball.ownerId || sp < BLIND.BOARD_EVENT_SPEED || b.boardCd > 0) return;
  b.boardCd = 0.15;
  events.push({ type: 'blind_board', pos: { x: ball.pos.x, y: ball.pos.y, z: s * PITCH.HALF_WIDTH }, speed: sp, side: s });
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

/** Every step after the players moved: the calls, the guides, the keepers in their areas. */
export function stepBlind(engine, dt) {
  const b = engine.blind;
  if (!b) return;
  b.clock += dt;
  if (b.boardCd > 0) b.boardCd = Math.max(0, b.boardCd - dt);
  for (const v of b.voy.values()) if (v.cd > 0) v.cd = Math.max(0, v.cd - dt);
  for (const p of engine.players) {
    if (p.isGK && !p.offPitch && !p.sentOff) clampKeeper(p, p.team);
  }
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
  return b ? { on: true, boardH: BLIND.BOARD_H } : null;
}
