// BRAMKARZ SIĘ UCZY (src/game/keeperLearn.js) + STRZAŁ Z PIERWSZEJ PIŁKI (matchEngine, SHOT_TUNING.FIRST_TIME_*).
// node scripts/test_keeper_learn.mjs
import { DIFFICULTY, MATE_DIFFICULTY, SHOT_TUNING } from '../src/game/constants.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { computeKeeperSetPosition } from '../src/game/ai.js';
import {
  KEEPER_LEARN_TUNING as KL,
  finishSide,
  finishStyle,
  learnLevel,
  familiarity,
  learnDuelPick,
  duelGuess,
  updateKeeperLearn,
} from '../src/game/keeperLearn.js';

let failed = 0;
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}
const DT = 1 / 60;

function newEngine(opts = {}) {
  const events = [];
  const engine = new MatchEngine({
    inputs: { red: new RemoteInput(), blue: new RemoteInput() },
    humanTeams: opts.humanTeams || ['red'],
    onEvent: (e) => events.push(e),
  });
  engine.startMatch({ halfDurationSec: 30000, difficulty: opts.difficulty || 'normal' });
  engine.events = events;
  return engine;
}

// ---- levels: who learns
{
  ok(DIFFICULTY.easy.gkLearn > 0 && DIFFICULTY.easy.gkLearn < DIFFICULTY.normal.gkLearn && DIFFICULTY.normal.gkLearn <= DIFFICULTY.hard.gkLearn,
    `gkLearn grows with the level (${DIFFICULTY.easy.gkLearn} / ${DIFFICULTY.normal.gkLearn} / ${DIFFICULTY.hard.gkLearn})`);
  ok(Object.values(MATE_DIFFICULTY).every((d) => !d.gkLearn), "the human team's keeper / online / versus presets have no gkLearn");
  const e = newEngine();
  ok(learnLevel(e, 'red') === DIFFICULTY.normal.gkLearn, 'vs the computer: the blue keeper learns the human (red) finishes');
  ok(learnLevel(e, 'blue') === 0, "the human's own keeper never learns the computer's shots");
  e.keeperLearnEnabled = false;
  ok(learnLevel(e, 'red') === 0, 'TRENING (keeperLearnEnabled = false): no learning');
  const v = newEngine({ humanTeams: ['red', 'blue'] });
  ok(learnLevel(v, 'red') === 0 && learnLevel(v, 'blue') === 0, 'two humans (local versus / online): nobody learns');
}

// ---- classification
{
  ok(finishStyle({ chip: true }) === 'chip' && finishStyle({ finesse: true }) === 'finesse', 'chip / finesse');
  ok(finishStyle({ power: 0.9 }) === 'drive' && finishStyle({ power: 0.5 }) === 'placed', 'drive / placed by power');
  ok(finishSide('red', 4, 2.8) === 'near' && finishSide('red', 4, -2.8) === 'far', 'wide shooter: near / far post');
  ok(finishSide('red', 0.5, 0.3) === 'mid', 'at the keeper: mid');
  ok(finishSide('red', 0, 2.8) !== finishSide('red', 0, -2.8), 'central shooter: the two corners differ');
}

// ---- SAM NA SAM: he expects the finish the human keeps picking
{
  const e = newEngine({ difficulty: 'hard' });
  ok(duelGuess(e, 'red').p === 0, 'no picks yet: no guess');
  learnDuelPick(e, 'red', 'lob');
  const one = duelGuess(e, 'red');
  learnDuelPick(e, 'red', 'lob');
  learnDuelPick(e, 'red', 'lob');
  learnDuelPick(e, 'red', 'lob');
  const four = duelGuess(e, 'red');
  ok(four.attack === 'lob' && four.p > one.p, `the same pick again and again: he expects the lob, surer (${one.p.toFixed(2)} -> ${four.p.toFixed(2)})`);
  for (let i = 0; i < 20; i++) learnDuelPick(e, 'red', 'lob');
  ok(duelGuess(e, 'red').p <= KL.DUEL_MAX + 1e-9, `never certain (at most ${KL.DUEL_MAX})`);
}

// ---- a real MatchEngine: the same finish from the same spot again and again
function sameShotRun({ learn, shots, style, difficulty = 'normal', spot = { d: 12, z: 3.2 }, aimZ = -2.9 }) {
  const e = newEngine({ difficulty });
  if (!learn) e.keeperLearnEnabled = false;
  const all = e.players.slice();
  const shooter = all.find((p) => p.team === 'red' && p.slot === 'FWD');
  const gk = all.find((p) => p.team === 'blue' && p.isGK);
  const goalX = e.oppGoalX('red');
  const fwd = Math.sign(goalX);
  const out = [];
  for (let i = 0; i < shots; i++) {
    e.players = [shooter, gk];
    e.phase = 'playing';
    e.setPiece = null;
    e.setPieceLive = null;
    e.hitStopTimer = 0;
    e.windDown = null;
    shooter.pos.x = goalX - fwd * spot.d;
    shooter.pos.z = spot.z;
    shooter.vel.x = shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.kickWind = null;
    shooter.kickTimer = 0;
    shooter.yaw = Math.atan2(goalX - shooter.pos.x, -shooter.pos.z);
    for (const k of Object.keys(gk)) if (k.startsWith('gk') && typeof gk[k] === 'number') gk[k] = 0;
    Object.assign(gk, { diveTimer: 0, diveDir: 0, gkDiveKind: null, gkPose: null, gkThreatKey: null, gkLobKey: null, hasBall: false, kickTimer: 0, kickWind: null });
    const set = computeKeeperSetPosition(gk, shooter.pos.x, shooter.pos.z);
    gk.pos.x = set.x;
    gk.pos.z = set.z;
    gk.vel.x = gk.vel.z = 0;
    e._giveBallTo(shooter);
    e.ball.pos.x = shooter.pos.x + Math.sin(shooter.yaw);
    e.ball.pos.z = shooter.pos.z + Math.cos(shooter.yaw);
    e.ball.pos.y = 0.22;
    e.ball.vel.x = e.ball.vel.y = e.ball.vel.z = 0;
    // he stands on it a moment (the keeper sets, the learned lean shows)
    for (let f = 0; f < 40; f++) {
      e.update(DT);
      shooter.pos.x = goalX - fwd * spot.d;
      shooter.pos.z = spot.z;
    }
    if (e.phase !== 'playing' || !shooter.hasBall) continue;
    const shade = gk.gkLearnShade || 0;
    e.events.length = 0;
    const opts = { accuracy: SHOT_TUNING.USER_ACCURACY, finesse: style === 'finesse', chip: style === 'chip' };
    const power = style === 'drive' ? 0.86 : style === 'chip' ? 0.55 : 0.6;
    e._executeShot(shooter, aimZ, power, opts);
    const f0 = e.ball.learnF || 0;
    let scored = false;
    for (let f = 0; f < 60 * 4; f++) {
      e.update(DT);
      if (e.events.some((ev) => ev.type === 'goal')) scored = true;
      if (scored || (e.phase !== 'playing' && e.phase !== 'goal')) break;
      if (!e.ball.shotInFlight && f > 30) break;
    }
    if (e.phase === 'goal') e.phase = 'playing';
    out.push({ scored, f: f0, shade });
  }
  return { out, engine: e };
}

function rate(list) {
  return list.length ? list.filter((r) => r.scored).length / list.length : 0;
}

for (const style of ['placed', 'finesse', 'drive']) {
  const N = 40;
  const SHOTS = 12;
  const early = { on: [], off: [] };
  const late = { on: [], off: [] };
  let fMax = 0;
  let shadeSeen = 0;
  let offLeak = 0;
  for (let r = 0; r < N; r++) {
    for (const learn of [true, false]) {
      const { out } = sameShotRun({ learn, shots: SHOTS, style });
      const key = learn ? 'on' : 'off';
      early[key].push(...out.slice(0, 2));
      late[key].push(...out.slice(SHOTS - 5));
      if (learn) {
        for (const o of out) {
          fMax = Math.max(fMax, o.f);
          if (Math.abs(o.shade) > 0.05) shadeSeen++;
        }
      } else if (out.some((o) => o.f !== 0)) offLeak++;
    }
  }
  const eOn = rate(early.on);
  const eOff = rate(early.off);
  const lOn = rate(late.on);
  const lOff = rate(late.off);
  console.log(`  ${style}: goals early ${(eOn * 100).toFixed(0)}% / ${(eOff * 100).toFixed(0)}% (learn / off), shots 8-12 ${(lOn * 100).toFixed(0)}% / ${(lOff * 100).toFixed(0)}%, familiarity up to ${fMax.toFixed(2)}`);
  if (eOff > 0.2) {
    ok(Math.abs(eOn - eOff) < 0.2, `${style}: the first shots are not affected (${(eOn * 100).toFixed(0)}% vs ${(eOff * 100).toFixed(0)}%)`);
    ok(lOn < lOff - 0.1, `${style}: the same finish again and again goes in clearly less often once he has learnt it (${(lOn * 100).toFixed(0)}% vs ${(lOff * 100).toFixed(0)}% without learning)`);
    ok(lOn > 0.05, `${style}: still beatable, never a wall (${(lOn * 100).toFixed(0)}%)`);
  } else console.log(`  (${style}: this spot rarely scores even unlearnt, ${(eOff * 100).toFixed(0)}%: no learning check)`);
  ok(offLeak === 0, `${style}: learning off -> the ball never carries familiarity`);
  ok(fMax > 0.5 && fMax <= 1,`${style}: familiarity builds up (${fMax.toFixed(2)})`);
  if (style === 'placed') ok(shadeSeen > 0, `${style}: the keeper leans toward the corner that keeps beating him (${shadeSeen} times)`);
}

// ---- the other corner is not learnt from one corner's goals (only a little: the neighbour styles, not sides)
{
  const { engine } = sameShotRun({ learn: true, shots: 10, style: 'placed', aimZ: -2.9 });
  const near = familiarity(engine, 'red', 'placed', 'near');
  const far = familiarity(engine, 'red', 'placed', 'far');
  ok(far > 0.3 && near === 0, `a fresh corner is a fresh problem for him (far ${far.toFixed(2)}, near ${near.toFixed(2)})`);
  // memory fades in play
  for (let i = 0; i < 60 * 60 * 8; i++) updateKeeperLearn(engine, DT);
  ok(familiarity(engine, 'red', 'placed', 'far') < far * 0.5, 'and fades over minutes of play');
}

// ---- a fresh match forgets
{
  const { engine } = sameShotRun({ learn: true, shots: 8, style: 'placed' });
  engine.startMatch({ halfDurationSec: 30000, difficulty: 'normal' });
  ok(familiarity(engine, 'red', 'placed', 'far') === 0, 'a new match: a new keeper memory');
}

// ---- STRZAŁ Z PIERWSZEJ PIŁKI: a tap on a team-mate's pass is a hard strike, not a 25% dribbler
function firstTimeCase(when) {
  const e = newEngine();
  const all = e.players.slice();
  const passer = all.find((p) => p.team === 'red' && !p.isGK && p.slot !== 'FWD');
  const striker = all.find((p) => p.team === 'red' && p.slot === 'FWD');
  const gk = all.find((p) => p.team === 'blue' && p.isGK);
  const goalX = e.oppGoalX('red');
  const fwd = Math.sign(goalX);
  const inp = e.inputs.red;
  let launched = null;
  const origExec = e._executeShot.bind(e);
  e._executeShot = (shooter, z, power, opts) => {
    if (!launched && shooter === striker) launched = { power, firstTime: Boolean(opts?.firstTime) };
    return origExec(shooter, z, power, opts);
  };
  e.players = [passer, striker, gk];
  e.phase = 'playing';
  e.setPiece = null;
  e.setPieceLive = null;
  e.windDown = null;
  passer.pos.x = goalX - fwd * 24;
  passer.pos.z = -3;
  striker.pos.x = goalX - fwd * 14;
  striker.pos.z = 1.5;
  for (const p of [passer, striker]) {
    p.vel.x = p.vel.z = 0;
    p.kickTimer = 0;
    p.kickWind = null;
    p.yaw = Math.atan2(goalX - p.pos.x, -p.pos.z);
  }
  gk.pos.x = goalX - fwd * 1.5;
  gk.pos.z = 0;
  e.controlledIds.red = passer.id;
  e._giveBallTo(passer);
  e.ball.pos.x = passer.pos.x + fwd * 0.6;
  e.ball.pos.z = passer.pos.z;
  e.ball.pos.y = 0.22;
  e.ball.vel.x = e.ball.vel.y = e.ball.vel.z = 0;
  for (let f = 0; f < 3; f++) e.update(DT);
  e._playPass('pass', passer, striker, { accuracy: 1 });
  e.controlledIds.red = striker.id;
  const tap = () => {
    inp.applyPacket({ hold: HOLD_SHOOT, edge: EDGE_SHOOT_PRESS });
    e.update(DT);
    inp.applyPacket({ hold: 0, edge: EDGE_SHOOT_RELEASE });
  };
  let got = -1;
  for (let f = 0; f < 60 * 4 && !launched; f++) {
    if (striker.hasBall && got < 0) got = f;
    if (when === 'early' && f === 6) tap();
    if (when === 'late' && got >= 0 && f === got + 4) tap();
    if (when === 'settled' && got >= 0 && f === got + 70) tap();
    e.update(DT);
  }
  return launched;
}
{
  const early = firstTimeCase('early');
  ok(early && early.firstTime && early.power >= SHOT_TUNING.FIRST_TIME_POWER - 1e-9,
    `pressed while the pass travels, a tap: struck first time at ${early ? Math.round(early.power * 100) : '-'}% (was 35%)`);
  const late = firstTimeCase('late');
  ok(late && late.firstTime && late.power >= SHOT_TUNING.FIRST_TIME_POWER - 1e-9,
    `tapped the moment it reaches him: first time at ${late ? Math.round(late.power * 100) : '-'}% (was ~8-15%)`);
  const settled = firstTimeCase('settled');
  ok(settled && !settled.firstTime && settled.power < 0.4,
    `a tap with the ball long at his feet stays the soft touch it was (${settled ? Math.round(settled.power * 100) : '-'}%)`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
