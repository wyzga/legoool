// POWROTY NA REYMONTA (src/game/comebackMode.js) on the real match engine, headless.
// Usage: node scripts/sim_comebacks.mjs [runs per scenario, default 80]
//
// Checks, for the free-kick scenarios:
//   the free kick's spot (halfway into the rival half, by the touchline further from / nearer the match camera,
//   Wisła attacking the goal on the camera's right), Ertlthaler as the named taker, Duda / Uryga on the pitch on
//   their spots, a clear night, 1:1 at the end of the 2nd half;
//   a goal of Wisła's -> success, 2:1, the final whistle, the hero's goal flagged;
//   no whistle while the free kick is in the air on its way (it is taken outside the area);
//   the final whistle at 1:1 when the ball goes out of play, is cleared out of the area, the keeper holds it,
//   or is played back towards our own half;
// then N real goes (the human's cross: the lob key at the aim the mode sets) with their outcomes.
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_LOB_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE, HOLD_SHOOT } from '../src/game/remoteInput.js';
import {
  ComebackMode,
  COMEBACK_SCENARIOS,
  COMEBACK_TUNING,
  comebackRedSquad,
  comebackMatchOptions,
  inComebackZone,
  depthFromGoal,
} from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { attackDir, oppGoalX } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';
import { normalizeDaytime, normalizeWeather } from '../src/game/weatherRules.js';
import { StadiumCameraController, MATCH_CAMERA_SIDE } from '../src/scene/camera.js';

const N = Number(process.argv[2]) || 80;
// the free-kick scenarios (the 'lob' ones: scripts/sim_comeback_lob.mjs, scripts/sim_comeback_volley.mjs)
const FREE_KICKS = COMEBACK_SCENARIOS.filter((s) => !s.kind);
const DT = 1 / 60;
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));

let failures = 0;
const check = (ok, label, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${extra ? `  (${extra})` : ''}`);
};

function setup(sc) {
  const input = new RemoteInput();
  const ctx = { events: [], result: null, mode: null, input };
  ctx.engine = new MatchEngine({
    inputs: { red: input },
    onEvent: (e) => {
      ctx.events.push(e);
      ctx.mode?.handleEvent(e);
    },
    onGoal: (g) => ctx.mode?.onGoal(g),
  });
  ctx.engine.startMatch(comebackMatchOptions(sc, comebackRedSquad(roster, sc), getClub(sc.clubId).squad));
  ctx.mode = new ComebackMode({ engine: ctx.engine, onResult: (r) => (ctx.result = r) });
  ctx.mode.start(sc.id);
  ctx.mode.skipIntro();
  return ctx;
}

function step(ctx, frames = 1, each = null) {
  for (let i = 0; i < frames; i++) {
    ctx.mode.preUpdate(DT);
    ctx.engine.update(DT * ctx.mode.simScale);
    ctx.mode.update(null, DT);
    if (each && each(i) === false) return false;
  }
  return true;
}

/** Press the lob key once the free kick is ready; run until the ball has left the taker's boot. */
function takeCross(ctx) {
  let pressed = false;
  for (let i = 0; i < 600; i++) {
    const sp = ctx.engine.setPiece;
    if (!pressed && sp?.ready) {
      ctx.input.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge: EDGE_LOB_PRESS });
      pressed = true;
    }
    step(ctx);
    const b = ctx.engine.ball;
    if (ctx.mode.rep.kicked && Math.hypot(b.vel.x, b.vel.z) > 3) return true;
  }
  return false;
}

const byslug = (e, slug) => e.players.find((p) => p.data?.slug === slug);
const verdict = (ctx) => ctx.mode.result?.reason || null;
const fulltime = (ctx) => ctx.events.some((e) => e.type === 'fulltime');

function runOut(ctx, max = 600) {
  step(ctx, max, () => ctx.mode.state !== 'done');
}

// ---------------------------------------------------------------------------------------------------------
console.log('Screen: the match camera');
const cam = new StadiumCameraController(16 / 9);
const basis = cam.getSideBasis();
check(MATCH_CAMERA_SIDE === COMEBACK_TUNING.CAMERA_SIDE, 'comebackMode CAMERA_SIDE = scene/camera.js MATCH_CAMERA_SIDE', `${MATCH_CAMERA_SIDE}`);
const rightX = Math.sign(basis.right.x); // world x of screen-right
const nearZ = Math.sign(basis.down.z); // world z of the near touchline (screen-down)

for (const sc of FREE_KICKS) {
  console.log(`\n${sc.id.toUpperCase()} — ${getClub(sc.clubId).name}, ${sc.dateLabel}, ${sc.minute}'`);
  const ctx = setup(sc);
  const e = ctx.engine;
  const sp = e.setPiece;
  const a = attackDir('red');
  const gx = oppGoalX('red');
  check(e.half === 2 && e.score.red === 1 && e.score.blue === 1, 'the 2nd half at 1:1', `${e.score.red}:${e.score.blue}`);
  check(e.clockSec === e._halfEndSec() && e.matchMinute() === 90, 'the clock at 90:00 (added time)', `${e.clockSec}s, minute ${e.matchMinute()}`);
  check(Math.sign(a) === rightX, 'Wisła attacks the goal on the right of the screen', `attackDir ${a}, screen-right x ${rightX}`);
  check(normalizeWeather(sc.weather) === 'clear' && normalizeDaytime(sc.daytime) === 'night', 'a clear night', `${sc.weather} / ${sc.daytime}`);
  check(sp && sp.team === 'red' && sp.type === 'free_kick_quick' && sp.crossIn === true, 'a free kick for Wisła, played as a cross', sp?.type);
  const ball = sp.restPos;
  const depth = depthFromGoal(ball.x);
  check(Math.abs(depth - PITCH.HALF_LENGTH / 2) < 0.01, 'halfway into the rival half', `${depth.toFixed(2)} m from their goal line, x ${ball.x}`);
  const far = Math.sign(ball.z) === -nearZ;
  check(sc.fkSide > 0 ? far : !far, sc.fkSide > 0 ? 'by the touchline FURTHER from the camera' : 'by the touchline NEARER the camera', `z ${ball.z.toFixed(2)}`);
  check(Math.abs(ball.z) >= PITCH.HALF_WIDTH - 2, 'close to the touchline', `${(PITCH.HALF_WIDTH - Math.abs(ball.z)).toFixed(2)} m in`);
  check(!inComebackZone(ball.x, ball.z), 'the spot is outside the area around the box (the zone rule waits)');
  const taker = e.players.find((p) => p.id === sp.takerId);
  check(taker?.data?.slug === 'ertlthaler', 'Julius Ertlthaler takes it', taker?.data?.display);
  check(e.controlledId === taker?.id || e.isControlledId?.(taker?.id), 'the human has the taker');
  const hero = byslug(e, sc.hero);
  check(Boolean(hero) && !e.sentOff.includes(hero), `${hero?.data?.display} is on the pitch`);
  const hd = depthFromGoal(hero.pos.x);
  if (sc.hero === 'duda') check(Math.abs(hd - 11) < 0.6 && Math.abs(hero.pos.z) < 2.5, 'Duda on the penalty spot, 11 m out (the knock-down drops to him)', `${hd.toFixed(1)} m out, z ${hero.pos.z.toFixed(1)}`);
  else check(hd < PITCH.PENALTY_DEPTH && hd > 4 && Math.abs(hero.pos.z) < PITCH.GOAL_HALF_WIDTH + 1, 'Uryga in the box for the header', `${hd.toFixed(1)} m out, z ${hero.pos.z.toFixed(1)}`);
  if (sc.knockDownTo) check(sc.aimAt === 'uryga' && sc.knockDownTo === 'duda', 'Raków: the cross for Uryga, his knock-down for Duda');
  check(e.players.length === 12, 'six a side', `${e.players.length}`);

  // --- the free kick's flight: no whistle on the way -------------------------------------------------
  let flightOk = true;
  let entered = false;
  let inAirFrames = 0;
  takeCross(ctx);
  const b = e.ball;
  step(ctx, 240, () => {
    const touched = b.lastTouchPlayerId && b.lastTouchPlayerId !== taker.id;
    if (touched || b.ownerId) return false;
    if (inComebackZone(b.pos.x, b.pos.z)) entered = true;
    if (b.pos.y > 0.3) inAirFrames++;
    if (ctx.mode.state !== 'play') {
      flightOk = false;
      return false;
    }
    return true;
  });
  check(flightOk, 'no whistle while the free kick flies in', `${inAirFrames} frames in the air, reached the area: ${entered}`);

  // --- a goal ---------------------------------------------------------------------------------------
  {
    const c = setup(sc);
    takeCross(c);
    step(c, 20);
    const E = c.engine;
    const h = byslug(E, sc.hero);
    const gk = E.players.find((p) => p.team === 'blue' && p.isGK);
    const s = 1;
    gk.pos.x = gx - a * 0.6;
    gk.pos.z = -2.9 * s;
    const B = E.ball;
    B.ownerId = null;
    for (const p of E.players) p.hasBall = false;
    B.pos.x = gx - a * 2.2;
    B.pos.y = 1.9;
    B.pos.z = 2.9 * s;
    B.vel.x = a * 24;
    B.vel.y = 0;
    B.vel.z = 0;
    B.shotInFlight = true;
    B.lastTouchTeam = 'red';
    B.lastTouchPlayer = h.data;
    B.lastTouchPlayerId = h.id;
    B.lastShotTeam = 'red';
    B.lastShotPlayer = h.data;
    runOut(c, 1800);
    check(verdict(c) === 'success' && c.result?.success, 'a goal: success', verdict(c));
    check(E.score.red === 2 && E.score.blue === 1, '2:1', `${E.score.red}:${E.score.blue}`);
    check(fulltime(c), 'the final whistle after the goal');
    check(c.result?.heroGoal === true, `the hero's goal is flagged (${sc.hero})`, c.result?.scorer?.name);
    check(c.mode.progress[sc.id].done === true, 'the scenario is marked done');
  }

  // --- out of play -------------------------------------------------------------------------------------
  for (const kind of ['touchline', 'goal line']) {
    const c = setup(sc);
    takeCross(c);
    step(c, 10);
    const E = c.engine;
    const B = E.ball;
    B.ownerId = null;
    for (const p of E.players) p.hasBall = false;
    if (kind === 'touchline') {
      B.pos.x = gx - a * 8;
      B.pos.y = 0.3;
      B.pos.z = Math.sign(sp.restPos.z) * (PITCH.HALF_WIDTH - 0.4);
      B.vel.x = 0;
      B.vel.y = 0;
      B.vel.z = Math.sign(sp.restPos.z) * 12;
    } else {
      B.pos.x = gx - a * 1.2;
      B.pos.y = 0.3; // wide of the post, past the keeper's reach
      B.pos.z = -Math.sign(sp.restPos.z) * (PITCH.GOAL_HALF_WIDTH + 4.5);
      B.vel.x = a * 16;
      B.vel.y = 0;
      B.vel.z = 0;
    }
    runOut(c, 900);
    check(['out'].includes(verdict(c)) && fulltime(c) && E.score.red === 1 && E.score.blue === 1, `out over the ${kind}: the final whistle at 1:1`, `${verdict(c)}, ${E.score.red}:${E.score.blue}`);
  }

  // --- cleared out of the area -----------------------------------------------------------------------------
  {
    const c = setup(sc);
    takeCross(c);
    step(c, 10);
    const E = c.engine;
    const B = E.ball;
    const def = E.players.find((p) => p.team === 'blue' && !p.isGK);
    B.ownerId = null;
    for (const p of E.players) p.hasBall = false;
    B.pos.x = gx - a * 9;
    B.pos.y = 2.6; // over the heads of the men on the edge
    B.pos.z = 0;
    B.vel.x = -a * 23; // up the pitch, out of the area
    B.vel.y = 10;
    B.vel.z = 2;
    B.lastTouchTeam = 'blue';
    B.lastTouchPlayer = def.data;
    B.lastTouchPlayerId = def.id;
    let whistleDepth = null;
    step(c, 600, () => {
      if (whistleDepth == null && c.mode.state !== 'play') whistleDepth = depthFromGoal(B.pos.x);
      return c.mode.state !== 'done';
    });
    check(verdict(c) === 'cleared' && fulltime(c) && E.score.red === 1, 'cleared by them: the final whistle at 1:1', `${verdict(c)}, whistled ${whistleDepth?.toFixed(1)} m out (area ${COMEBACK_TUNING.ZONE_DEPTH})`);
    check(whistleDepth != null && whistleDepth > COMEBACK_TUNING.ZONE_DEPTH, '…only once the ball is out of the area');
  }

  // --- the keeper holds it ---------------------------------------------------------------------------------
  {
    const c = setup(sc);
    takeCross(c);
    step(c, 10);
    const E = c.engine;
    const gk = E.players.find((p) => p.team === 'blue' && p.isGK);
    E.ball.pos.x = gk.pos.x;
    E.ball.pos.z = gk.pos.z;
    E._giveBallTo(gk, { isGKCatch: true });
    runOut(c, 600);
    check(verdict(c) === 'keeper' && fulltime(c) && E.score.red === 1, 'their keeper holds it: the final whistle', verdict(c));
  }

  // --- played back towards our own half ----------------------------------------------------------------------
  {
    const c = setup(sc);
    takeCross(c);
    const E = c.engine;
    const B = E.ball;
    B.ownerId = null;
    for (const p of E.players) p.hasBall = false;
    B.pos.x = sp.restPos.x;
    B.pos.y = 0.2;
    B.pos.z = sp.restPos.z * 0.9;
    B.vel.x = -a * 20;
    B.vel.y = 0;
    B.vel.z = 0;
    B.lastTouchTeam = 'red';
    runOut(c, 600);
    check(verdict(c) === 'cleared' && fulltime(c), 'kicked back towards our own half: the final whistle', verdict(c));
  }
}

// ---------------------------------------------------------------------------------------------------------
/**
 * A player who does the obvious: the header duel pressed on its moment (± a human's spread), and a shot
 * (at the far side of the goal) when the man he has gets the ball in or around the box.
 */
function skilledHuman(c) {
  const E = c.engine;
  const q = E.spQte;
  if (q && q.kind === 'header' && q.attTeam === 'red' && !q.grades.red) {
    if (c._hdAt == null) c._hdAt = q.sweetT + (Math.random() - 0.5) * 0.16;
    if (q.t >= c._hdAt) {
      c.input.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge: EDGE_SHOOT_PRESS });
      c._hdAt = Infinity;
    }
    return;
  }
  if (!q) c._hdAt = null;
  const a = attackDir('red');
  if (c._shootT > 0) {
    c._shootT -= DT;
    const done = c._shootT <= 0;
    c.input.applyPacket({ mx: a, mz: c._shootZ, mag: 1, hold: done ? 0 : HOLD_SHOOT, edge: done ? EDGE_SHOOT_RELEASE : 0 });
    return;
  }
  const me = E.players.find((p) => p.id === E.controlledId);
  if (me && E.ball.ownerId === me.id && depthFromGoal(me.pos.x) < PITCH.PENALTY_DEPTH + 2 && !c._shot) {
    c._shot = true;
    c._shootT = 0.28;
    c._shootZ = -Math.sign(me.pos.z || 1) * 0.5;
    c.input.applyPacket({ mx: a, mz: c._shootZ, mag: 1, hold: HOLD_SHOOT, edge: EDGE_SHOOT_PRESS });
  }
}

for (const [label, bot] of [
  ['the lob key only, nothing after it', null],
  ['a player who times the header and shoots', skilledHuman],
]) {
  console.log(`\nReal goes: ${N} per scenario — ${label}`);
  realGoes(bot);
}

function realGoes(bot) {
for (const sc of FREE_KICKS) {
  const tally = {};
  let early = 0;
  let heroGoals = 0;
  let maxT = 0;
  for (let i = 0; i < N; i++) {
    const c = setup(sc);
    takeCross(c);
    const B = c.engine.ball;
    const takerId = c.engine.players.find((p) => p.data?.slug === 'ertlthaler').id;
    let firstTouch = false;
    step(c, 60 * 30, () => {
      if (bot && c.mode.state === 'play') bot(c);
      if (!firstTouch && ((B.lastTouchPlayerId && B.lastTouchPlayerId !== takerId) || B.ownerId)) firstTouch = true;
      // a whistle while the free kick is still on its way, untouched and never in the area
      if (c.mode.state !== 'play' && !firstTouch && !c.mode.rep.armed && verdict(c) !== 'out' && verdict(c) !== 'success') early++;
      return c.mode.state !== 'done';
    });
    const r = verdict(c) || 'none';
    tally[r] = (tally[r] || 0) + 1;
    if (c.result?.heroGoal) heroGoals++;
    maxT = Math.max(maxT, c.mode.rep?.t || 0);
  }
  console.log(`  ${sc.id}: ${JSON.stringify(tally)}  hero goals ${heroGoals}  longest action ${maxT.toFixed(1)} s`);
  check(early === 0, `${sc.id}: no premature whistle in ${N} goes`, `${early}`);
  check(!tally.none, `${sc.id}: every go ends with a verdict`);
  // the timed header wins it now and then, and the hero scores (Raków: Uryga's knock-down drops to Duda on
  // the penalty spot; Śląsk: Uryga's header)
  if (bot && N >= 20) {
    check((tally.success || 0) > 0, `${sc.id}: a timed header can win it`, `${tally.success || 0}/${N}`);
    check(heroGoals > 0, `${sc.id}: the hero (${sc.hero}) scores`, `${heroGoals}/${N}`);
  }
}
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
