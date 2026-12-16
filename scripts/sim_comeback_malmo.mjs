// POWROTY NA REYMONTA, Malmö 1979 (the European Cup quarter-final, 7.03.1979, 85' at 1:1): all of it down the
// LEFT - two passes and Motyczka's feint past their keeper, a timing QTE each (comebackMode.js lob.chain: the pass
// key while the meter's marker is in the green window), then Motyczka's cross from the left and Kazimierz Kmiecik's
// volley at a goal with only a defender on the line (the lob's machinery, shot 'volley', lob.keeperOut)
// — on the real match engine, headless.
// Usage: node scripts/sim_comeback_malmo.mjs
//
// Checks: the staging (1:1, the boards at 84:26, Nawałkowicz on the ball, Kapkowski on the left, Kmiecik at the edge of the
// box, their keeper on his line), the chain (a good press moves the ball on, the keeper rushes out at Motyczka in
// the corner of the box and goes down at his feet on a good feint; a pass early runs to theirs, late their man
// takes it; the feint early the keeper gathers it, late he smothers it: all end it), the cross in the air to
// Kmiecik's volley, the man back on the line, then direction x power: only the LEFT (the bottom left corner) with
// the ideal power scores (2:1, the hero's goal, low); the centre / too soft the man on the line clears it, to the
// right wide, too hard to the left off the post, far too hard over; let go too early: sliced wide; no shot =
// late. Also at 30 / 144 Hz.
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT, HOLD_PASS } from '../src/game/remoteInput.js';
import { ComebackMode, getComebackScenario, comebackRedSquad, comebackMatchOptions, depthFromGoal, CHAIN_TUNING } from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

let DT = 1 / 60;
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
const nOf = (p) => -attackDir('red') * p.pos.z; // across, + = Kmiecik's left

/**
 * One go. passAt: the meter's share at which each step is pressed (2 passes + the feint; null = never),
 * dir / hold: the shot (real s of the shoot key from the moment the ball is at his foot; early: from the cross).
 */
function go({ passAt = [0.7, 0.7, 0.7], dir = 'left', hold = 0.39, shoot = true, early = false } = {}) {
  const ctx = setup();
  const e = ctx.engine;
  const a = attackDir('red');
  const mz = dir === 'left' ? -a : dir === 'right' ? a : 0;
  const move = dir !== 'centre' ? { mx: 0, mz, mag: 1 } : { mx: 0, mz: 0, mag: 0 };
  let held = 0;
  let pressing = 0;
  const seen = { chainSteps: 0, crossY: 0, atFoot: null, scaleChain: 1, rush: null, beaten: false, round: false, strike: null };
  const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
  step(ctx, Math.round(30 / DT), () => {
    const q = ctx.mode.lob;
    let bits = 0;
    if (q?.phase === 'chain') {
      const c = q.chain;
      seen.chainSteps = Math.max(seen.chainSteps, c.i);
      if (c.sub === 'carry') seen.scaleChain = Math.min(seen.scaleChain, ctx.mode.simScale);
      if (c.sub === 'round') seen.round = true;
      if (q.keeperBeaten) seen.beaten = true;
      const want = passAt[c.i];
      if (pressing > 0) {
        bits |= HOLD_PASS; // a short press (a few frames)
        pressing -= 1;
      } else if (c.sub === 'carry' && !c.fail && c.armed && want != null && c.pm >= want) {
        pressing = 3;
        if (c.i === 2) {
          const mot = bySlug(e, 'w79-motycka');
          seen.rush = { d: depthFromGoal(gk.pos.x), gap: Math.hypot(gk.pos.x - mot.pos.x, gk.pos.z - mot.pos.z), motD: depthFromGoal(mot.pos.x), motN: nOf(mot) };
        }
      }
      if (pressing > 0) bits |= HOLD_PASS;
    } else if (q?.phase === 'pass') {
      seen.crossY = Math.max(seen.crossY, e.ball.pos.y);
      if (!seen.crossFrom) seen.crossFrom = { d: depthFromGoal(e.ball.pos.x), n: -a * e.ball.pos.z };
    } else if (q?.phase === 'wait' && !seen.atFoot) {
      const hero = e.players.find((p) => p.id === q.heroId);
      seen.atFoot = { dm: Math.hypot(e.ball.pos.x - q.meet.x, e.ball.pos.z - q.meet.z), dj: Math.hypot(e.ball.pos.x - hero.pos.x, e.ball.pos.z - hero.pos.z), d: depthFromGoal(e.ball.pos.x), y: e.ball.pos.y };
    }
    if (q?.struck && !seen.strike) {
      const liner = e.players.find((p) => p.id === q.linerId);
      seen.strike = { gkDown: gk.diveTimer > 0 || gk.gkDownTimer > 0, gkD: depthFromGoal(gk.pos.x), linerD: depthFromGoal(liner.pos.x), linerN: nOf(liner) };
    }
    const shootNow = early ? q?.phase === 'pass' && q.t > 0.2 : q?.phase === 'wait';
    if (shoot && q && (shootNow || (held > 0 && !q.struck)) && held < hold) {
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
  check(e.score.red === 1 && e.score.blue === 1, '1:1', `${e.score.red}:${e.score.blue}`);
  check(ctx.mode.viewClockSec === 84 * 60 + 26, 'the boards read 84:26', `${ctx.mode.viewClockSec}`);
  const naw = bySlug(e, 'w79-nawalko');
  const kap = bySlug(e, 'w79-kapko');
  const kmi = bySlug(e, 'kmiecik');
  check(Boolean(naw && kmi && kap), 'Nawałkowicz, Kapkowski and Kmiecik on the pitch');
  check(kmi?.data?.num === '10' && kmi?.data?.surname === 'KMIECIK', 'Kmiecik is 10 KMIECIK');
  check(e.ball.ownerId === naw?.id, 'Nawałkowicz on the ball');
  check(nOf(kap) > 8, 'Kapkowski on the left wing', `n ${nOf(kap).toFixed(1)}`);
  check(depthFromGoal(kmi.pos.x) > PITCH.PENALTY_DEPTH, 'Kmiecik outside the box', `${depthFromGoal(kmi.pos.x).toFixed(1)} out`);
  const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
  check(depthFromGoal(gk.pos.x) < 2, 'their keeper on his line', `${depthFromGoal(gk.pos.x).toFixed(1)} out`);
  check(e.players.every((p) => p.scripted), 'everybody scripted');
  check(ctx.filmOn && ctx.cardAfterFilm, 'the opening film first, a key skips it to the card (START waits)');
  step(ctx, 2);
  check(ctx.mode.qteOn && ctx.mode.lob.phase === 'chain', 'the pass QTE opens with the play');
  const v = ctx.mode.passView();
  check(v.kind === 'pass' && v.passes === 2 && v.total === 3, 'the meter: pass 1 of 2, then the feint', `${v.kind} ${v.passes}/${v.total}`);
}

// --- the chain -----------------------------------------------------------------------------------------
console.log('\nThe passes and the feint');
{
  const r = go({ shoot: false });
  const s = r.seen;
  check(s.chainSteps === 2, 'two good passes: the ball at Motyczka for the feint', `step ${s.chainSteps}`);
  check(s.scaleChain <= CT.SLOW + 0.02, 'slow motion while the carrier waits for the press', `scale ${s.scaleChain.toFixed(2)}`);
  check(s.rush && s.rush.motD < PITCH.PENALTY_DEPTH + 1.5 && s.rush.motN > 6, 'Motyczka at the corner of the box', s.rush ? `${s.rush.motD.toFixed(1)} out, n ${s.rush.motN.toFixed(1)}` : 'never');
  check(s.rush && s.rush.d > 5 && s.rush.gap < 2.2, 'their keeper has rushed out at him', s.rush ? `keeper ${s.rush.d.toFixed(1)} out, ${s.rush.gap.toFixed(2)} off Motyczka` : '');
  check(s.beaten && s.round, 'the feint: the keeper goes down, Motyczka goes round him');
  check(s.crossFrom && s.crossFrom.n > 7, 'the cross from the left', s.crossFrom ? `from ${s.crossFrom.d.toFixed(1)} out, n ${s.crossFrom.n.toFixed(1)}` : 'never');
  check(s.crossY > 1.6, 'the cross in the air', `apex ${s.crossY.toFixed(2)}`);
  check(s.atFoot && s.atFoot.dm < 1.2 && s.atFoot.dj < 1.3 && s.atFoot.y > 0.7, 'it drops to Kmiecik\'s volley', s.atFoot ? `${s.atFoot.dm.toFixed(2)} off the spot, ${s.atFoot.dj.toFixed(2)} from him, ${s.atFoot.y.toFixed(2)} up` : 'never');
  check(s.atFoot && s.atFoot.d < PITCH.PENALTY_DEPTH, 'in the box', s.atFoot ? `${s.atFoot.d.toFixed(1)} out` : '');
  check(r.res?.reason === 'late' && !r.res.success, 'no shot: too late', `${r.res?.reason}`);
  for (const [i, at, want] of [
    [0, 0.3, 'pass_early'],
    [1, 0.35, 'pass_early'],
    [0, null, 'pass_late'],
    [1, 0.95, 'pass_late'],
    [2, 0.3, 'dribble_early'],
    [2, 0.95, 'dribble_late'],
    [2, null, 'dribble_late'],
  ]) {
    const passAt = [0.7, 0.7, 0.7];
    passAt[i] = at;
    const g = go({ passAt });
    check(g.res?.reason === want && !g.res.success && g.res.score.red === 1, `${i < 2 ? `pass ${i + 1}` : 'the feint'} ${at == null ? 'never pressed' : `at ${at}`} -> ${want}`, `${g.res?.reason} ${g.res?.score?.red}:${g.res?.score?.blue}`);
  }
}

// --- the volley ----------------------------------------------------------------------------------------
// hold / CHARGE_SEC (0.55) = the power: short < .36 < weak < .62 < IDEAL <= .80 < strong <= .92 < over
const CASES = [
  ['left', 0.39, 'success', 'goal'],
  ['left', 0.35, 'success', 'goal'],
  ['left', 0.43, 'success', 'goal'],
  ['centre', 0.39, 'cleared', 'block'],
  ['right', 0.39, 'wide', 'wide'],
  ['left', 0.27, 'cleared', 'block'],
  ['left', 0.1, 'cleared', 'block'],
  ['left', 0.48, null, 'post'],
  ['right', 0.48, 'over', 'over'],
  ['left', 3.0, 'over', 'over'],
];
console.log('\nThe volley: direction x power');
for (const [dir, hold, want, kind] of CASES) {
  const r = go({ dir, hold });
  const got = r.res?.success ? 'success' : r.res?.reason;
  // (want null: the volley itself does not go in - off the post; after that it is live play, so a rebound goal
  // by somebody following up is a real outcome too)
  const ev = r.ctx.events;
  const stopAt = ev.findIndex((x) => x.type === 'post' || x.type === 'crossbar');
  const goalAt = ev.findIndex((x) => x.type === 'goal');
  const okWant = want == null ? !r.res?.success || (stopAt >= 0 && stopAt < goalAt) : got === want;
  check(r.plan?.kind === kind && okWant, `${dir}, held ${hold.toFixed(2)} s -> ${kind}`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${got}, ${r.res?.score?.red}:${r.res?.score?.blue}${r.bar ? ', post' : ''}`);
  if (want === 'success') {
    check(r.res?.heroGoal === true && r.res.score.red === 2 && r.res.score.blue === 1, '  2:1, Kmiecik\'s goal');
    check(r.shot && r.shot.playerId === bySlug(r.ctx.engine, 'kmiecik').id && r.shot.kind === 'volley', '  his volley');
    const st = r.seen.strike;
    check(st && st.gkDown && st.gkD > 4, '  their keeper still down, out of his goal', st ? `${st.gkD.toFixed(1)} out` : '');
    check(st && st.linerD < 1.5 && st.linerN < 0.5, '  a defender on the line, in the middle', st ? `${st.linerD.toFixed(1)} out, n ${st.linerN.toFixed(1)}` : '');
  }
  if (kind === 'post') check(r.bar, '  off the post');
}
{
  const r = go({ dir: 'left', hold: 0.39, early: true });
  check(r.plan?.band === 'early' && r.plan.kind === 'wide' && !r.res?.success, 'let go during the cross -> sliced wide', `${r.plan?.band} ${r.plan?.kind}, ${r.res?.reason}`);
}
for (const fps of [30, 144]) {
  DT = 1 / fps;
  const r = go({ dir: 'left', hold: 0.39 });
  check(r.res?.success && r.res.score.red === 2, `${fps} Hz: two passes, the feint, left, held 0.39 s -> goal`, `${r.plan?.band}/${r.plan?.zone} ${r.plan?.kind}, ${r.res?.reason || 'success'}`);
  const f = go({ passAt: [0.7, 0.7, 0.3] });
  check(f.res?.reason === 'dribble_early', `${fps} Hz: the feint early -> dribble_early`, `${f.res?.reason}`);
}
DT = 1 / 60;
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
