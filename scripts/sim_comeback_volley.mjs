// POWROTY NA REYMONTA, the volley (Koziołki Lublin, 28.11.2026, 79' at 0:0): Frederico Duarte's cross from the
// right in slow motion, Élie Youan's volley QTE (the lob's machinery, comebackMode.js shot 'volley'), the
// scripted keeper at his near post — on the real match engine, headless.
// Usage: node scripts/sim_comeback_volley.mjs
//
// Checks: the staging (0:0, the boards at 78:09, Duarte wide right by the byline, Youan outside the box, their
// keeper on his line at the near post), the slow motion while the cross flies, the ball dropping to Youan at
// volley height in the box ~12 m out, Youan side-on to the goal (the half-turn volley) and turned to the shot
// after it, then every direction x power: only the CENTRE with the high green power scores
// (1:0, the hero's goal, under the bar); left flies past the far post, right is saved, too weak / too early
// held, too strong off the bar (centre / left) or over; no shot = late.
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT } from '../src/game/remoteInput.js';
import { ComebackMode, getComebackScenario, comebackRedSquad, comebackMatchOptions, depthFromGoal, LOB_TUNING } from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { attackDir, oppGoalX } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';
import { toKmh } from '../src/game/shotRadar.js';

let DT = 1 / 60; // the frame (the browser's: 30..144 Hz and more, checked below)
const LT = LOB_TUNING;
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
let failures = 0;
const check = (ok, label, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${extra ? `  (${extra})` : ''}`);
};
const sc = getComebackScenario('koziolki');
const B = sc.lob.bands;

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
console.log(`KOZIOŁKI — ${getClub(sc.clubId).name}, ${sc.dateLabel}, ${sc.minute}'`);
{
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  check(e.score.red === 0 && e.score.blue === 0, '0:0', `${e.score.red}:${e.score.blue}`);
  check(ctx.mode.viewClockSec === 78 * 60 + 9, 'the boards read 78:09', `${ctx.mode.viewClockSec}`);
  const you = bySlug(e, 'youan');
  const dua = bySlug(e, 'duarte');
  check(Boolean(you && dua), 'Youan and Duarte on the pitch');
  check(e.ball.ownerId === dua.id, 'Duarte on the ball');
  check(-a * dua.pos.z < -PITCH.PENALTY_HALF_WIDTH + 0.5, 'Duarte wide on the right', `n ${(-a * dua.pos.z).toFixed(2)}`);
  check(depthFromGoal(you.pos.x) > PITCH.PENALTY_DEPTH, 'Youan outside the box', `${metres(depthFromGoal(you.pos.x)).toFixed(1)} m out`);
  const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
  const gd = depthFromGoal(gk.pos.x);
  check(gd < 2, 'their keeper on his line', `${metres(gd).toFixed(1)} m out`);
  check(-a * gk.pos.z < -0.8, 'at his near post (Youan\'s right)', `n ${(-a * gk.pos.z).toFixed(2)}`);
  check(e.players.every((p) => p.scripted), 'everybody scripted');
  step(ctx, 2);
  check(ctx.mode.qteOn && ctx.mode.lob.phase === 'setup', 'the QTE opens with the play');
  let scaleMin = 1;
  let passReal = 0;
  let apex = 0;
  step(ctx, 900, () => {
    if (ctx.mode.lob.phase === 'pass') {
      passReal += DT;
      scaleMin = Math.min(scaleMin, ctx.mode.simScale);
      apex = Math.max(apex, e.ball.pos.y);
    }
    return ctx.mode.lob.phase !== 'wait';
  });
  check(ctx.mode.lob.phase === 'wait', 'the cross gets to Youan');
  check(scaleMin <= sc.lob.slow + 0.02, 'slow motion while it flies', `scale ${scaleMin.toFixed(2)}, ${passReal.toFixed(2)} s real`);
  check(passReal > 1.4 && passReal < 2.8, 'a short QTE', `${passReal.toFixed(2)} s`);
  check(apex > 2.2 && apex < 5, 'a cross in the air', `apex ${apex.toFixed(2)}`);
  const b = e.ball;
  const dm = Math.hypot(b.pos.x - ctx.mode.lob.meet.x, b.pos.z - ctx.mode.lob.meet.z);
  check(dm < 1.2, 'the ball on the meeting point', `${dm.toFixed(2)} off`);
  check(b.pos.y > 0.6 && b.pos.y < 1.5, 'at volley height', `${b.pos.y.toFixed(2)}`);
  const dj = Math.hypot(b.pos.x - you.pos.x, b.pos.z - you.pos.z);
  check(dj < 1.2, 'at Youan\'s foot', `${dj.toFixed(2)}`);
  const sd = depthFromGoal(b.pos.x);
  check(sd < PITCH.PENALTY_DEPTH && metres(sd) > 10 && metres(sd) < 14, 'in the box', `${metres(sd).toFixed(1)} m`);
  const g = oppGoalX('red');
  const offGoal = (p) => {
    const gy = Math.atan2(g - p.pos.x, -p.pos.z);
    return Math.abs(Math.atan2(Math.sin(p.yaw - gy), Math.cos(p.yaw - gy))) * 180 / Math.PI;
  };
  check(offGoal(you) > 75 && offGoal(you) < 125, 'Youan side-on to the goal (the half-turn)', `${offGoal(you).toFixed(0)}° off the goal`);
  let waitReal = 0;
  step(ctx, 60 * 8, () => {
    if (ctx.mode.lob.phase === 'wait') waitReal += DT;
    return ctx.mode.state !== 'done';
  });
  check(waitReal < LT.WAIT_MAX + 0.1, 'the window at his foot is short', `${waitReal.toFixed(2)} s`);
  check(ctx.result?.reason === 'late' && !ctx.result.success, 'no shot: too late, 0:0', `${ctx.result?.reason} ${ctx.result?.score?.red}:${ctx.result?.score?.blue}`);
}

// --- every direction x power ----------------------------------------------------------------------------
/** hold: real seconds of the shoot key; dir 'left' | 'right' | 'centre'; early: let go before the ball arrives */
function go(dir, hold, { early = false, screenLeft = false } = {}) {
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  const mz = dir === 'left' ? -a : dir === 'right' ? a : 0;
  // on the TV camera ← is world +X when attacking −X: along the pitch, away from their goal
  const mx = screenLeft ? -a : 0;
  const move = screenLeft || dir !== 'centre' ? { mx: screenLeft ? mx : 0, mz: screenLeft ? 0 : mz, mag: 1 } : { mx: 0, mz: 0, mag: 0 };
  if (screenLeft) ctx.input.screenBasis = { right: { x: a, z: 0 }, down: { x: 0, z: 1 } };
  step(ctx, Math.round(15 / DT), () => ctx.mode.lob.phase !== 'pass');
  let held = 0;
  let pressed = false;
  // in the pass: press after 0.4 s real (early) or wait for the ball at his foot
  let t = 0;
  // the flight: launch pace, apex, the bend (the widest gap to the straight line from the strike to the line)
  const flight = { kmh: 0, apex: 0, bend: 0, path: [], turned: null };
  let P0 = false;
  step(ctx, Math.round(12 / DT), () => {
    t += DT;
    const q = ctx.mode.lob;
    if (q.struck && q.phase === 'flight' && !q.resolved && e.ball.shotInFlight) {
      const b = e.ball;
      if (flight.turned == null && q.turnYaw == null && P0) {
        const you = e.players.find((p) => p.id === q.heroId);
        const sy = Math.atan2(b.vel.x, b.vel.z);
        flight.turned = Math.abs(Math.atan2(Math.sin(you.yaw - sy), Math.cos(you.yaw - sy))) * 180 / Math.PI;
      }
      P0 = true;
      if (!flight.path.length) flight.kmh = toKmh(Math.hypot(b.vel.x, b.vel.y, b.vel.z));
      flight.apex = Math.max(flight.apex, b.pos.y);
      flight.path.push({ x: b.pos.x, z: b.pos.z });
    }
    const ph = ctx.mode.lob.phase;
    const go = early ? ph === 'pass' && t > 0.5 : ph === 'wait';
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
  const P = flight.path;
  if (P.length > 2) {
    const A = P[0];
    const B = P[P.length - 1];
    const L = Math.hypot(B.x - A.x, B.z - A.z) || 1;
    for (const p of P) flight.bend = Math.max(flight.bend, Math.abs(((B.x - A.x) * (p.z - A.z) - (B.z - A.z) * (p.x - A.x)) / L));
  }
  const shot = ctx.events.find((x) => x.type === 'shot');
  return { res: ctx.result, plan: ctx.mode.lob?.plan, bar, save, shot, fl: flight, turned: flight.turned, events: ctx.events.map((x) => x.type) };
}

// --- the cross at any frame rate ------------------------------------------------------------------------
// (it used to be aimed through an x-plane while it flies across the pitch: on 90-144 Hz it bounced short of
// Youan or went 40 m up; and in the TERAZ! window it touched the grass: now it hangs at his volley height)
console.log('\nThe cross at 24 / 30 / 60 / 90 / 144 / 240 Hz');
for (const fps of [24, 30, 60, 90, 144, 240]) {
  DT = 1 / fps;
  const ctx = setup();
  const e = ctx.engine;
  const b = e.ball;
  let launched = false;
  let grounded = false;
  let lowWait = 9;
  let at = null;
  step(ctx, fps * 12, () => {
    const ph = ctx.mode.lob.phase;
    if (ph === 'pass' && b.pos.y > 0.8) launched = true;
    if (launched && (ph === 'pass' || ph === 'wait') && b.pos.y <= 0.5) grounded = true;
    if (ph === 'wait') {
      lowWait = Math.min(lowWait, b.pos.y);
      if (!at) at = { y: b.pos.y, dm: Math.hypot(b.pos.x - ctx.mode.lob.meet.x, b.pos.z - ctx.mode.lob.meet.z) };
    }
    return ph !== 'late' && ctx.mode.state !== 'done';
  });
  check(at && at.y > 0.85 && at.y < 1.3 && at.dm < 0.6 && !grounded && lowWait > 0.85, `${fps} Hz: in the air to Youan, no bounce before TERAZ! is over`, at ? `y ${at.y.toFixed(2)}, ${at.dm.toFixed(2)} off, lowest ${lowWait.toFixed(2)}${grounded ? ', BOUNCED' : ''}` : 'never got there');
}
DT = 1 / 60;

// hold (real s) / CHARGE_SEC = the power: short < .40 < weak < .75 < IDEAL <= .90 < strong <= .97 < over
const CASES = [
  ['centre', 0.45, 'success', 'goal'],
  ['centre', 0.43, 'success', 'goal'],
  ['centre', 0.48, 'success', 'goal'],
  ['centre', 0.45, null, 'catch', { early: true }], // let go while the cross flies: an air shot, theirs
  ['centre', 0.45, 'success', 'goal', { screenLeft: false }],
  ['left', 0.45, 'wide', 'wide'],
  ['right', 0.45, 'parried', 'parry'],
  ['centre', 0.38, 'keeper', 'catch'], // just short of the green field
  ['centre', 0.15, 'keeper', 'catch'],
  ['centre', 0.51, null, 'bar'],
  ['left', 0.51, null, 'bar'],
  ['right', 0.51, 'over', 'over'],
  ['centre', 3.0, 'over', 'over'],
];
console.log('\nThe QTE: direction x power');
for (const [dir, hold, want, kind, opts] of CASES) {
  const r = go(dir, hold, opts || {});
  const label = `${dir}${opts?.screenLeft ? ' (← on the TV camera)' : ''}, held ${hold.toFixed(2)} s${opts?.early ? ' during the pass (too early)' : ''}`;
  const got = r.res?.success ? 'success' : r.res?.reason;
  const okKind = r.plan?.kind === kind;
  const okWant = want == null ? !r.res?.success : got === want;
  check(okKind && okWant, `${label} -> ${kind}`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${got}, ${r.res?.score?.red}:${r.res?.score?.blue}${r.bar ? ', bar' : ''}${r.save ? `, save ${r.save.kind}` : ''}`);
  if (want === 'success') {
    check(r.res?.heroGoal === true && r.res.score.red === 1 && r.res.score.blue === 0, '  1:0, the hero\'s goal');
    check(r.shot?.style === 'volley', '  a volley (the radar: Wolej)');
    check(r.fl.kmh > 95, '  a very hard hit', `${r.fl.kmh.toFixed(0)} km/h, apex ${r.fl.apex.toFixed(2)}`);
    check(r.turned != null && r.turned < 10, '  turned round with the shot', `${r.turned?.toFixed(0)}° off its line`);
  }
  if (kind === 'bar') check(r.bar, '  off the bar');
}
// the goal on a slow and a fast screen
for (const fps of [30, 144]) {
  DT = 1 / fps;
  const r = go('centre', 0.45);
  check(r.res?.success && r.res.score.red === 1, `${fps} Hz: centre, held 0.45 s -> goal`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${r.res?.reason || 'success'}`);
}
DT = 1 / 60;
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
