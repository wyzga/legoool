// POWROTY NA REYMONTA, the 'lob' scenario (Wieczni Kraków, 79', 1:0): Mikulec's heel pass in slow motion,
// Jeremy Guillemenot's lob QTE, the scripted keeper — on the real match engine, headless.
// Usage: node scripts/sim_comeback_lob.mjs
//
// Checks: the staging (1:0, 79', Jeremy ~30 m out, their keeper high in his box nearer Jeremy's right, Mikulec
// on the ball), the slow motion while the heel pass rolls, the ball reaching Jeremy's foot, then every
// direction x power: only LEFT + the ideal power scores (2:0, the hero's goal); the centre is tipped over,
// the right caught, too weak caught, too strong off the bar (left) / over, held too long over; no shot = late.
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT } from '../src/game/remoteInput.js';
import { ComebackMode, getComebackScenario, comebackRedSquad, comebackMatchOptions, depthFromGoal, LOB_TUNING } from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { attackDir, oppGoalX } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

const DT = 1 / 60;
const LT = LOB_TUNING;
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
let failures = 0;
const check = (ok, label, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${extra ? `  (${extra})` : ''}`);
};
const sc = getComebackScenario('wieczni');

function setup() {
  const input = new RemoteInput();
  const ctx = { events: [], result: null, input };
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

const bySlug = (e, s) => e.players.find((p) => p.data?.slug === s);
const metres = (u) => u * LT.M_PER_UNIT;

// --- staging -------------------------------------------------------------------------------------------
console.log(`WIECZNI — ${getClub(sc.clubId).name}, ${sc.dateLabel}, ${sc.minute}'`);
{
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  const gx = oppGoalX('red');
  check(e.score.red === 1 && e.score.blue === 0, 'Wisła 1:0 up', `${e.score.red}:${e.score.blue}`);
  check(ctx.mode.viewClockSec === 79 * 60, 'the boards read 79:00', `${ctx.mode.viewClockSec}`);
  const jer = bySlug(e, 'guillemenot');
  const mik = bySlug(e, 'mikulec');
  check(Boolean(jer && mik), 'Guillemenot and Mikulec on the pitch');
  check(e.ball.ownerId === mik.id, 'Mikulec on the ball');
  const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
  const gd = depthFromGoal(gk.pos.x);
  check(gd > 5.5 && gd < PITCH.PENALTY_DEPTH, 'their keeper high in his box', `${metres(gd).toFixed(1)} m out`);
  check(-a * gk.pos.z < 0, 'nearer Jeremy\'s right-hand post', `n ${(-a * gk.pos.z).toFixed(2)}`);
  check(e.players.every((p) => p.scripted), 'everybody scripted');
  check(e.userControlLocks.red === true, 'the engine\'s controls locked (the QTE reads the input)');
  // the heel pass: slow motion, reaches Jeremy
  let scaleMin = 1;
  let passReal = 0;
  step(ctx, 600, () => {
    if (ctx.mode.lob.phase === 'pass') {
      passReal += DT;
      scaleMin = Math.min(scaleMin, ctx.mode.simScale);
    }
    return ctx.mode.lob.phase !== 'wait';
  });
  check(ctx.mode.lob.phase === 'wait', 'the heel pass gets to Jeremy');
  check(scaleMin < 0.3, 'slow motion while it rolls', `scale ${scaleMin.toFixed(2)}, ${passReal.toFixed(2)} s real`);
  check(passReal > 2.5 && passReal < 6, 'time enough for the QTE', `${passReal.toFixed(2)} s`);
  const b = e.ball;
  const dj = Math.hypot(b.pos.x - jer.pos.x, b.pos.z - jer.pos.z);
  const dm = Math.hypot(b.pos.x - ctx.mode.lob.meet.x, b.pos.z - ctx.mode.lob.meet.z);
  check(dm < 1.2, 'the ball on the meeting point', `${dm.toFixed(2)} off`);
  check(dj < 1.2, 'at Jeremy\'s foot', `${dj.toFixed(2)}`);
  const sd = depthFromGoal(b.pos.x);
  check(metres(sd) > 27 && metres(sd) < 33, 'about 30 m out', `${metres(sd).toFixed(1)} m`);
  // no press at all: too late
  step(ctx, 60 * 8, () => ctx.mode.state !== 'done');
  check(ctx.result?.reason === 'late' && !ctx.result.success, 'no shot: too late, 1:0', `${ctx.result?.reason} ${ctx.result?.score?.red}:${ctx.result?.score?.blue}`);
}

// --- every direction x power ----------------------------------------------------------------------------
/** hold: real seconds of the shoot key; dir 'left' | 'right' | 'centre'; early: let go before the ball arrives */
function go(dir, hold, { early = true, screenLeft = false } = {}) {
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  const mz = dir === 'left' ? -a : dir === 'right' ? a : 0;
  // on the TV camera ← is world +X when attacking −X: along the pitch, away from their goal
  const mx = screenLeft ? -a : 0;
  const move = screenLeft || dir !== 'centre' ? { mx: screenLeft ? mx : 0, mz: screenLeft ? 0 : mz, mag: 1 } : { mx: 0, mz: 0, mag: 0 };
  if (screenLeft) ctx.input.screenBasis = { right: { x: a, z: 0 }, down: { x: 0, z: 1 } };
  step(ctx, 600, () => ctx.mode.lob.phase !== 'pass');
  let held = 0;
  let pressed = false;
  // in the pass: press after 0.6 s real (early) or wait for the ball at his foot
  let t = 0;
  step(ctx, 60 * 12, () => {
    t += DT;
    const ph = ctx.mode.lob.phase;
    const go = early ? ph === 'pass' && t > 0.6 : ph === 'wait';
    let hold = 0;
    if (!ctx.mode.lob.struck && (go || pressed) && held < hold0()) {
      pressed = true;
      hold = HOLD_SHOOT;
      held += DT;
    }
    ctx.input.applyPacket({ ...move, hold, edge: 0 });
    return ctx.mode.state !== 'done';
  });
  function hold0() {
    return hold;
  }
  const bar = ctx.events.some((x) => x.type === 'crossbar' || x.type === 'post');
  const save = ctx.events.find((x) => x.type === 'save');
  return { res: ctx.result, plan: ctx.mode.lob?.plan, bar, save, events: ctx.events.map((x) => x.type) };
}

const CASES = [
  ['left', 0.72, 'success', 'goal'],
  ['left', 0.68, 'success', 'goal', { early: false }],
  ['left', 0.72, 'success', 'goal', { screenLeft: true }],
  ['left', 0.63, 'success', 'goal'],
  ['left', 0.8, 'success', 'goal'],
  ['centre', 0.72, 'tipped', 'tip'],
  ['right', 0.72, 'keeper', 'catch'],
  ['left', 0.35, 'keeper', 'catch'],
  ['left', 0.53, 'keeper', 'catch'],
  ['right', 0.53, 'keeper', 'catch'],
  ['left', 0.87, null, 'bar'],
  ['centre', 0.87, 'over', 'over'],
  ['right', 0.97, 'over', 'over'],
  ['left', 3.0, 'over', 'over'],
];
console.log('\nThe QTE: direction x power');
for (const [dir, hold, want, kind, opts] of CASES) {
  const r = go(dir, hold, opts || {});
  const label = `${dir}${opts?.screenLeft ? ' (← on the TV camera)' : ''}, held ${hold.toFixed(2)} s${opts?.early === false ? ' at his foot' : ''}`;
  const got = r.res?.success ? 'success' : r.res?.reason;
  const okKind = r.plan?.kind === kind;
  const okWant = want == null ? !r.res?.success : got === want;
  check(okKind && okWant, `${label} -> ${kind}`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${got}, ${r.res?.score?.red}:${r.res?.score?.blue}${r.bar ? ', bar' : ''}${r.save ? `, save ${r.save.kind}` : ''}`);
  if (want === 'success') check(r.res?.heroGoal === true && r.res.score.red === 2 && r.res.score.blue === 0, '  2:0, the hero\'s goal');
  if (kind === 'bar') check(r.bar, '  off the bar');
}
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
