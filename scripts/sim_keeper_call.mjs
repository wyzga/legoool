// WYJŚCIE BRAMKARZA NA ŻĄDANIE (matchEngine._stepKeeperCall -> ai.js updateGoalkeeperAI): W / Y held in defence
// while a rival outfielder has the ball calls the keeper off his line. Through the real MatchEngine, red "human"
// standing still, the blue AI attacking:
//   hold  past CALL_HOLD_SEC with blue on the ball in red's half: the keeper comes off his line toward the carrier
//         (state gkCalled, no switch), never out of his penalty area; let go: no more gkCalled
//   tap   a short press: the switch (on release), no call
//   full  matches with red holding W every time blue gets near: no NaN, keeper always inside his area while called,
//         gkCalled never on the AI side (blue has no human) and never with red on the ball
//
//   node scripts/sim_keeper_call.mjs [matches=3] [seed=1] [halfSec=90]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_THROUGH, EDGE_THROUGH_PRESS } from '../src/game/remoteInput.js';
import { GK_TUNING, PITCH } from '../src/game/constants.js';
import { ownGoalX } from '../src/game/sides.js';

const MATCHES = Number(process.argv[2]) || 3;
const SEED = Number(process.argv[3]) || 1;
const HALF_SEC = Number(process.argv[4]) || 90;
const dt = 1 / 60;

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

const redGk = (e) => e.players.find((p) => p.team === 'red' && p.isGK);
const blueCarrier = (e) => {
  const o = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
  return o && o.team === 'blue' && !o.isGK ? o : null;
};
const depth = (gk) => (gk.pos.x - ownGoalX('red')) * Math.sign(-ownGoalX('red')); // metres off his goal line
const dGoal = (p) => Math.hypot(p.pos.x - ownGoalX('red'), p.pos.z);

/** Run until blue has the ball this far from red's goal (outside the auto rush), with the input idle. */
function waitForAttack(e, input, seqRef, lo, hi) {
  for (let i = 0; i < 60 * 400; i++) {
    const c = blueCarrier(e);
    if (e.phase === 'playing' && c && dGoal(c) > lo && dGoal(c) < hi && !e.ball.shotInFlight) return c;
    input.applyPacket({ seq: ++seqRef.n, mx: 0, mz: 0, hold: 0, edge: 0 });
    e.update(dt);
    if (e.phase === 'fulltime') return null;
  }
  return null;
}

// ---- hold / tap, scripted moments
{
  Math.random = mulberry(SEED);
  const input = new RemoteInput();
  const e = new MatchEngine({ inputs: { red: input }, humanTeams: ['red'], onEvent: () => {} });
  e.startMatch({ halfDurationSec: 600, difficulty: 'normal' });
  const seq = { n: 0 };
  let holds = 0;
  let outs = 0;
  let calledSeen = 0;
  let switchedOnHold = 0;
  let afterRelease = 0;
  let taps = 0;
  let tapSwitched = 0;
  let tapCalled = 0;
  for (let round = 0; round < 45; round++) {
    const c = waitForAttack(e, input, seq, GK_TUNING.RUSH_TRIGGER_DIST + 3, 30);
    if (!c) break;
    const tap = round % 3 === 2;
    const gk = redGk(e);
    const d0 = depth(gk);
    const ctrl0 = e.controlledIds.red;
    const frames = tap ? 6 : 36; // 0.1 s / 0.6 s
    let called = false;
    let lost = false;
    for (let f = 0; f < frames; f++) {
      input.applyPacket({ seq: ++seq.n, mx: 0, mz: 0, hold: HOLD_THROUGH, edge: f === 0 ? EDGE_THROUGH_PRESS : 0 });
      e.update(dt);
      if (!blueCarrier(e) || e.phase !== 'playing') lost = true;
      const st = e.getState();
      if (st.players.find((p) => p.team === 'red' && p.isGK)?.gkCalled) called = true;
    }
    const d1 = depth(gk);
    const ctrlHeld = e.controlledIds.red;
    input.applyPacket({ seq: ++seq.n, mx: 0, mz: 0, hold: 0, edge: 0 }); // let go
    e.update(dt);
    const ctrlAfter = e.controlledIds.red;
    for (let f = 0; f < 10; f++) {
      input.applyPacket({ seq: ++seq.n, mx: 0, mz: 0, hold: 0, edge: 0 });
      e.update(dt);
      if (e.getState().players.find((p) => p.team === 'red' && p.isGK)?.gkCalled) afterRelease++;
    }
    if (lost) continue; // the moment changed under us (tackle, shot, pass): not a clean case
    if (tap) {
      taps++;
      if (ctrlAfter !== ctrl0) tapSwitched++;
      if (called) tapCalled++;
    } else {
      holds++;
      if (called) calledSeen++;
      // (off his line toward him, or already out and stopped at the edge of his area)
      if (d1 > d0 + 1.0 || d1 > PITCH.PENALTY_DEPTH - GK_TUNING.CALL_BOX_PAD - 2.5) outs++;
      if (ctrlHeld !== ctrl0) switchedOnHold++;
    }
  }
  console.log(`  holds ${holds} (called ${calledSeen}, came out >1 m ${outs}, switched ${switchedOnHold}); taps ${taps} (switched ${tapSwitched}, called ${tapCalled})`);
  ok(holds >= 4, `enough clean holds (${holds})`);
  ok(calledSeen === holds, 'a hold past CALL_HOLD_SEC calls the keeper (state gkCalled)');
  ok(outs >= holds * 0.8, `he comes off his line toward the carrier (${outs}/${holds})`);
  ok(switchedOnHold === 0, 'a hold is not the switch');
  ok(afterRelease === 0, 'let go: no more gkCalled');
  ok(taps >= 2, `enough clean taps (${taps})`);
  ok(tapSwitched === taps && tapCalled === 0, 'a tap is the switch (on release), never a call');
}

// ---- full matches: red holds W whenever blue is near
{
  let nan = 0;
  let outOfBox = 0;
  let calledFrames = 0;
  let blueCalled = 0;
  let redBallCalled = 0;
  let smothers = 0;
  let goalsAgainst = 0;
  for (let i = 0; i < MATCHES; i++) {
    Math.random = mulberry(SEED * 1000 + i);
    const input = new RemoteInput();
    const e = new MatchEngine({
      inputs: { red: input },
      humanTeams: ['red'],
      onEvent: (ev) => {
        if (ev.type === 'gk_dive' || ev.type === 'smother') smothers++;
      },
      onGoal: (g) => {
        if (g.team === 'blue') goalsAgainst++;
      },
    });
    e.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal' });
    let seq = 0;
    let wasHeld = false;
    for (let tick = 0; e.phase !== 'fulltime' && tick < 60 * HALF_SEC * 12; tick++) {
      const c = blueCarrier(e);
      const want = !process.env.NOCALL && e.phase === 'playing' && c && dGoal(c) < 24;
      input.applyPacket({ seq: ++seq, mx: 0, mz: 0, hold: want ? HOLD_THROUGH : 0, edge: want && !wasHeld ? EDGE_THROUGH_PRESS : 0 });
      wasHeld = want;
      e.update(dt);
      const st = e.getState();
      for (const p of st.players) {
        if (!Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) nan++;
        if (!p.gkCalled) continue;
        if (p.team === 'blue') blueCalled++;
        const owner = st.players.find((q) => q.hasBall);
        if (owner?.team === 'red') redBallCalled++;
        calledFrames++;
        const gx = ownGoalX('red');
        if ((p.pos.x - gx) * Math.sign(-gx) > PITCH.PENALTY_DEPTH + 0.3 || Math.abs(p.pos.z) > PITCH.PENALTY_HALF_WIDTH + 0.3) outOfBox++;
      }
    }
  }
  console.log(`  ${MATCHES} matches: ${(calledFrames / 60).toFixed(1)} s called, goals against ${goalsAgainst}`);
  ok(nan === 0, 'no NaN positions');
  if (!process.env.NOCALL) ok(calledFrames > 60, 'the call happens in real play');
  ok(outOfBox === 0, `called keeper never out of his area (${outOfBox} frames)`);
  ok(blueCalled === 0, 'never on the AI side');
  ok(redBallCalled === 0, 'never with red on the ball');
}

console.log(fails ? `\n${fails} FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
