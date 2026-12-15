// POWROTY NA REYMONTA, Malmö 1979 (the European Cup quarter-final, 7.03.1979, 85' at 1:1): three passes on a
// timing QTE each (comebackMode.js lob.chain: the pass key while the meter's marker is in the green window), then
// Motycka's cut-back and Kazimierz Kmiecik's first-time shot along the ground (the lob's machinery, shot 'ground')
// — on the real match engine, headless.
// Usage: node scripts/sim_comeback_malmo.mjs
//
// Checks: the staging (1:1, the boards at 84:26, Nawałko on the ball, Kmiecik at the edge of the box, their keeper
// at his near post), the chain (a good press moves the ball on; early it runs to theirs, late their man takes it:
// both end it), the cut-back along the ground to Kmiecik's foot, then direction x power: only the LEFT (the far
// post) with the ideal power scores (2:1, the hero's goal, low); right / centre the keeper, too weak held, too
// strong to the left off the post, far too strong wide; no shot = late. Also at 30 / 144 Hz.
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT, HOLD_PASS } from '../src/game/remoteInput.js';
import { ComebackMode, getComebackScenario, comebackRedSquad, comebackMatchOptions, depthFromGoal, LOB_TUNING, CHAIN_TUNING } from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

let DT = 1 / 60;
const LT = LOB_TUNING;
const CT = CHAIN_TUNING;
let failures = 0;
const check = (ok, label, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${extra ? `  (${extra})` : ''}`);
};
const sc = getComebackScenario('malmo');

function setup() {
  const input = new RemoteInput();
  const ctx = { events: [], result: null, input };
  ctx.engine = new MatchEngine({
    inputs: { red: input },
    onEvent: (e) => {
      ctx.events.push(e);
      ctx.mode?.handleEvent(e);
    },
    onGoal: (g) => {
      ctx.events.push({ type: 'goal', team: g?.team });
      ctx.mode?.onGoal(g);
    },
  });
  ctx.engine.startMatch(comebackMatchOptions(sc, comebackRedSquad(null, sc), getClub(sc.clubId).squad));
  ctx.mode = new ComebackMode({ engine: ctx.engine, onResult: (r) => (ctx.result = r) });
  ctx.mode.start(sc.id);
  ctx.filmOn = Boolean(ctx.mode.film);
  ctx.mode.skipIntro(); // the opening film (comebackFilm.js)...
  ctx.cardAfterFilm = ctx.mode.state === 'intro' && !ctx.mode.film;
  ctx.mode.skipIntro(); // ...then the card's START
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

/**
 * One go. passAt: the meter's share at which each pass is pressed (array of 3; null = never), dir / hold: the
 * shot (real s of the shoot key from the moment the ball is at his foot); returns the result and what happened.
 */
function go({ passAt = [0.7, 0.7, 0.7], dir = 'left', hold = 0.38, shoot = true } = {}) {
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  const mz = dir === 'left' ? -a : dir === 'right' ? a : 0;
  const move = dir !== 'centre' ? { mx: 0, mz, mag: 1 } : { mx: 0, mz: 0, mag: 0 };
  let held = 0;
  let pressing = 0;
  const seen = { chainSteps: 0, cutY: 0, atFoot: null, scaleChain: 1 };
  step(ctx, Math.round(30 / DT), () => {
    const q = ctx.mode.lob;
    let bits = 0;
    if (q?.phase === 'chain') {
      const c = q.chain;
      seen.chainSteps = Math.max(seen.chainSteps, c.i);
      if (c.sub === 'carry') seen.scaleChain = Math.min(seen.scaleChain, ctx.mode.simScale);
      const want = passAt[c.i];
      if (pressing > 0) {
        bits |= HOLD_PASS; // a short press (a few frames)
        pressing -= 1;
      } else if (c.sub === 'carry' && !c.fail && c.armed && want != null && c.pm >= want) pressing = 3;
      if (pressing > 0) bits |= HOLD_PASS;
    } else if (q?.phase === 'pass') {
      seen.cutY = Math.max(seen.cutY, e.ball.pos.y);
    } else if (q?.phase === 'wait' && !seen.atFoot) {
      const hero = e.players.find((p) => p.id === q.heroId);
      seen.atFoot = { dm: Math.hypot(e.ball.pos.x - q.meet.x, e.ball.pos.z - q.meet.z), dj: Math.hypot(e.ball.pos.x - hero.pos.x, e.ball.pos.z - hero.pos.z), d: depthFromGoal(e.ball.pos.x) };
    }
    if (shoot && q && (q.phase === 'wait' || (held > 0 && !q.struck)) && held < hold) {
      bits |= HOLD_SHOOT;
      held += DT;
    }
    ctx.input.applyPacket({ ...move, hold: bits, edge: 0 });
    return ctx.mode.state !== 'done';
  });
  const bar = ctx.events.some((x) => x.type === 'crossbar' || x.type === 'post');
  return { ctx, res: ctx.result, plan: ctx.mode.lob?.plan, bar, seen, shot: ctx.events.find((x) => x.type === 'shot') };
}

// --- staging -------------------------------------------------------------------------------------------
console.log(`MALMÖ 1979 — ${getClub(sc.clubId).name}, ${sc.dateLabel}, ${sc.minute}'`);
{
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  check(e.score.red === 1 && e.score.blue === 1, '1:1', `${e.score.red}:${e.score.blue}`);
  check(ctx.mode.viewClockSec === 84 * 60 + 26, 'the boards read 84:26', `${ctx.mode.viewClockSec}`);
  const naw = bySlug(e, 'w79-nawalko');
  const kmi = bySlug(e, 'kmiecik');
  check(Boolean(naw && kmi), 'Nawałko and Kmiecik on the pitch');
  check(kmi?.data?.num === '10' && kmi?.data?.surname === 'KMIECIK', 'Kmiecik is 10 KMIECIK');
  check(e.ball.ownerId === naw?.id, 'Nawałko on the ball');
  check(depthFromGoal(kmi.pos.x) > PITCH.PENALTY_DEPTH, 'Kmiecik outside the box', `${depthFromGoal(kmi.pos.x).toFixed(1)} out`);
  const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
  check(-a * gk.pos.z < -0.8, 'their keeper at his near post (Kmiecik\'s right)', `n ${(-a * gk.pos.z).toFixed(2)}`);
  check(e.players.every((p) => p.scripted), 'everybody scripted');
  check(ctx.filmOn && ctx.cardAfterFilm, 'the opening film first, a key skips it to the card (START waits)');
  step(ctx, 2);
  check(ctx.mode.qteOn && ctx.mode.lob.phase === 'chain', 'the pass QTE opens with the play');
}

// --- the chain -----------------------------------------------------------------------------------------
console.log('\nThe passes');
{
  const r = go({ passAt: [0.7, 0.7, 0.7], shoot: false });
  check(r.seen.chainSteps === 2, 'three good passes: the chain gets to the cut-back', `step ${r.seen.chainSteps}`);
  check(r.seen.scaleChain <= CT.SLOW + 0.02, 'slow motion while the carrier waits for the press', `scale ${r.seen.scaleChain.toFixed(2)}`);
  check(r.seen.cutY < 0.75, 'the cut-back along the ground', `highest ${r.seen.cutY.toFixed(2)}`);
  check(r.seen.atFoot && r.seen.atFoot.dm < 1.2 && r.seen.atFoot.dj < 1.3, 'the cut-back at Kmiecik\'s foot', r.seen.atFoot ? `${r.seen.atFoot.dm.toFixed(2)} off the spot, ${r.seen.atFoot.dj.toFixed(2)} from him` : 'never');
  check(r.seen.atFoot && r.seen.atFoot.d < PITCH.PENALTY_DEPTH, 'in the box', r.seen.atFoot ? `${r.seen.atFoot.d.toFixed(1)} out` : '');
  check(r.res?.reason === 'late' && !r.res.success, 'no shot: too late', `${r.res?.reason}`);
  for (const [i, at, want] of [
    [0, 0.3, 'pass_early'],
    [1, 0.35, 'pass_early'],
    [2, 0.3, 'pass_early'],
    [0, null, 'pass_late'],
    [1, null, 'pass_late'],
    [2, 0.95, 'pass_late'],
  ]) {
    const passAt = [0.7, 0.7, 0.7];
    passAt[i] = at;
    const g = go({ passAt });
    check(g.res?.reason === want && !g.res.success && g.res.score.red === 1, `pass ${i + 1} ${at == null ? 'never pressed' : `at ${at}`} -> ${want}`, `${g.res?.reason} ${g.res?.score?.red}:${g.res?.score?.blue}`);
  }
}

// --- the shot ------------------------------------------------------------------------------------------
// hold / CHARGE_SEC = the power: short < .36 < weak < .60 < IDEAL <= .78 < strong <= .92 < over
const CASES = [
  ['left', 0.38, 'success', 'goal'],
  ['left', 0.34, 'success', 'goal'],
  ['left', 0.4, 'success', 'goal'],
  ['right', 0.38, 'keeper', 'catch'],
  ['centre', 0.38, null, 'parry'],
  ['left', 0.25, 'keeper', 'catch'],
  ['left', 0.1, 'keeper', 'catch'],
  ['left', 0.48, null, 'post'],
  ['left', 3.0, 'wide', 'wide'],
  ['right', 3.0, 'over', 'over'],
];
console.log('\nThe shot: direction x power');
for (const [dir, hold, want, kind] of CASES) {
  const r = go({ dir, hold });
  const got = r.res?.success ? 'success' : r.res?.reason;
  // (want null: the shot itself does not go in - saved / off the post; after that it is live play, so a rebound
  // goal by somebody following up is a real outcome too)
  const ev = r.ctx.events;
  const stopAt = ev.findIndex((x) => (x.type === 'save' && x.team === 'blue') || x.type === 'post' || x.type === 'crossbar');
  const goalAt = ev.findIndex((x) => x.type === 'goal');
  const okWant = want == null ? !r.res?.success || (stopAt >= 0 && stopAt < goalAt) : got === want;
  check(r.plan?.kind === kind && okWant, `${dir}, held ${hold.toFixed(2)} s -> ${kind}`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${got}, ${r.res?.score?.red}:${r.res?.score?.blue}${r.bar ? ', post' : ''}`);
  if (want === 'success') {
    check(r.res?.heroGoal === true && r.res.score.red === 2 && r.res.score.blue === 1, '  2:1, Kmiecik\'s goal');
    check(r.shot && r.shot.playerId === bySlug(r.ctx.engine, 'kmiecik').id, '  his shot');
  }
  if (kind === 'post') check(r.bar, '  off the post');
}
for (const fps of [30, 144]) {
  DT = 1 / fps;
  const r = go({ dir: 'left', hold: 0.38 });
  check(r.res?.success && r.res.score.red === 2, `${fps} Hz: three passes, left, held 0.38 s -> goal`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${r.res?.reason || 'success'}`);
}
DT = 1 / 60;
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
