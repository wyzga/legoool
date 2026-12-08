// BRAMKARZ W POLE KARNE (src/game/keeperUp.js) through the real MatchEngine, headless: the offer's rules,
// the human call (the switch edge, exactly as it travels online), the run, the delivery, the way back, the
// AI rival's call, and a two-human (server-style) room. Asserts and prints a summary; exits 1 on a failure.
// Deterministic per seed (Math.random is replaced by a seeded PRNG).
//
//   node scripts/sim_keeper_up.mjs [trials=60] [seed=1]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_SWITCH_PRESS, EDGE_PASS_PRESS, EDGE_LOB_PRESS, EDGE_SHOOT_PRESS } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { KEEPER_UP_TUNING } from '../src/game/keeperUp.js';

const TRIALS = Number(process.argv[2]) || 60;
const DEBUG = Number(process.env.KU_DEBUG ?? -1); // trial number: print its events
const SEED = Number(process.argv[3]) || 1;

let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let failures = 0;
const check = (ok, msg) => {
  if (!ok) {
    failures++;
    console.log(`FAIL  ${msg}`);
  }
};
const DT = 1 / 60;

function makeMatch(humans = ['red']) {
  const inputs = {};
  for (const t of humans) inputs[t] = new RemoteInput();
  const events = [];
  const engine = new MatchEngine({ inputs, humanTeams: humans, onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  return { engine, inputs, events };
}

/** Second half, `left` s of it to play, `team` one goal down, a corner for `team` (z side `zs`). */
function lateCorner(engine, team, { left = 12, deficit = 1, zs = 1, type = 'corner' } = {}) {
  engine.half = 2;
  engine.sidesSwapped = false; // (the kickoff layout stands: everybody at his own end)
  engine.clockSec = engine._halfEndSec() - left;
  const other = team === 'red' ? 'blue' : 'red';
  engine.score = { [team]: 0, [other]: deficit };
  engine.update(DT); // a playing frame: syncs the sides
  const gx = engine.oppGoalX(team);
  const endSign = Math.sign(gx);
  const pos =
    type === 'corner'
      ? { x: endSign * (PITCH.HALF_LENGTH - 0.9), y: 0.44, z: zs * (PITCH.HALF_WIDTH - 0.9) }
      : { x: gx - endSign * 26, y: 0.44, z: zs * 8 };
  engine.ball.pos.x = pos.x;
  engine.ball.pos.z = pos.z;
  engine._setupSetPiece({ type, team, pos });
  return engine.setPiece;
}

function press(inp, edge) {
  inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge });
  inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 }); // (edges latch until consumed)
}

function run(engine, sec, until = null) {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) {
    engine.update(DT);
    if (until && until()) return i * DT;
  }
  return null;
}

const keeperOf = (engine, team) => engine.players.find((p) => p.team === team && p.isGK);

// ---------------------------------------------------------------------------------------------------
// 1. The offer's rules
{
  const { engine } = makeMatch();
  let sp = lateCorner(engine, 'red');
  check(sp.keeperUp === 'offer' && engine.getState().setPiece.ku === 1, 'late corner one goal down: offered');
  const m2 = makeMatch();
  sp = lateCorner(m2.engine, 'red', { deficit: 0 });
  check(sp.keeperUp == null && m2.engine.getState().setPiece.ku === 0, 'level score: no offer');
  const m3 = makeMatch();
  sp = lateCorner(m3.engine, 'red', { deficit: 2 });
  check(sp.keeperUp == null, 'two goals down: no offer');
  const m4 = makeMatch();
  sp = lateCorner(m4.engine, 'red', { left: 60 });
  check(sp.keeperUp == null, '60 s left: no offer');
  const m5 = makeMatch();
  sp = lateCorner(m5.engine, 'red', { left: 0 });
  check(sp.keeperUp === 'offer', 'stoppage time: offered');
  const m6 = makeMatch();
  sp = lateCorner(m6.engine, 'red', { type: 'free_kick_quick' });
  check(sp.type === 'free_kick_quick' && sp.keeperUp === 'offer', 'long free kick in their half: offered');
  const m7 = makeMatch();
  m7.engine.half = 1;
  sp = lateCorner(m7.engine, 'red');
  check(sp.keeperUp === 'offer', 'sanity (lateCorner sets half 2)');
}

// ---------------------------------------------------------------------------------------------------
// 2. The human's call, the run, the delivery, the way back
const stats = { arrive: [], back: 0, home: 0, headers: 0, keeperTouch: 0, keeperHeaded: 0, goals: 0, catches: 0, errors: 0, holdMax: 0 };
for (let i = 0; i < TRIALS; i++) {
  const { engine, inputs, events } = makeMatch();
  try {
    const sp = lateCorner(engine, 'red', { zs: i % 2 ? 1 : -1, type: i % 4 === 3 ? 'free_kick_quick' : 'corner' });
    const gk = keeperOf(engine, 'red');
    const startX = gk.pos.x;
    run(engine, 0.3);
    press(inputs.red, EDGE_SWITCH_PRESS);
    run(engine, DT * 2);
    check(engine.keeperUp?.phase === 'up' && gk.keeperUp, `#${i} switch press calls him up`);
    check(engine.getState().setPiece?.ku === 2, `#${i} snapshot ku = 2`);
    check(events.some((e) => e.type === 'keeper_up' && e.team === 'red'), `#${i} keeper_up event`);
    // the restart waits for him
    const t0 = engine.setPiece.elapsed;
    const arrived = run(engine, KEEPER_UP_TUNING.WAIT_MAX_SEC + 2, () => engine.setPiece?.ready);
    const waited = engine.setPiece ? engine.setPiece.elapsed - t0 : 0;
    stats.arrive.push(waited);
    stats.holdMax = Math.max(stats.holdMax, waited);
    check(arrived !== null, `#${i} the restart gets ready`);
    const gx = engine.oppGoalX('red');
    check(Math.abs(gk.pos.x - gx) < PITCH.PENALTY_DEPTH + 2 || waited >= KEEPER_UP_TUNING.WAIT_MAX_SEC - 0.1, `#${i} he is in their box when it is ready (x ${gk.pos.x.toFixed(1)} from ${startX.toFixed(1)})`);
    // deliver: corner = far-post routine (A), long free kick = a lob (A) aimed at him
    press(inputs.red, EDGE_LOB_PRESS);
    const before = events.length;
    // every other trial the human times the header duel (D on the sweet spot) when the keeper is in it
    let timed = i % 2 === 1;
    run(engine, 20, () => {
      const q = engine.spQte;
      if (!timed && q?.kind === 'header' && q.attId === gk.id && q.t >= q.sweetT - 0.012) {
        press(inputs.red, EDGE_SHOOT_PRESS);
        timed = true;
      }
      return !engine.keeperUp || engine.phase === 'goal';
    });
    const after = events.slice(before);
    if (after.some((e) => e.type === 'keeper_back')) stats.back++;
    if (after.some((e) => e.type === 'keeper_home')) stats.home++;
    if (after.some((e) => (e.type === 'header_duel_start' && e.attId === gk.id) || (e.type === 'aerial' && e.playerId === gk.id))) stats.headers++;
    if (engine.ball.lastTouchPlayer === gk.data || after.some((e) => e.playerId === gk.id && (e.type === 'kick' || e.type === 'shot' || e.type === 'aerial'))) stats.keeperTouch++;
    if (after.some((e) => e.type === 'goal' && e.team === 'red')) stats.goals++;
    if (after.some((e) => e.type === 'aerial' && e.playerId === gk.id)) stats.keeperHeaded++;
    // never a catch with the hands up the pitch
    if (after.some((e) => e.type === 'save' && e.playerId === gk.id && Math.abs(e.pos?.x - gx) < 20)) stats.catches++;
    if (i === DEBUG) console.log(after.map((e) => `${e.type}${e.kind ? ':' + e.kind : ''}${e.team ? '/' + e.team : ''}${e.reason ? ' ' + e.reason : ''}`).join('  '));
    // (time in play only: restarts on the way pause his run)
    const ku = engine.keeperUp;
    check(!ku || (ku.phase === 'up' ? ku.playT <= KEEPER_UP_TUNING.STAY_MAX_SEC + 0.1 : ku.t < 7), `#${i} keeper heads home in time (phase ${engine.phase}, ku ${JSON.stringify(ku)})`);
  } catch (err) {
    stats.errors++;
    failures++;
    console.log(`ERROR #${i}`, err?.stack || err);
  }
}
check(stats.catches === 0, 'no hand catches up the pitch');
const avg = stats.arrive.reduce((a, b) => a + b, 0) / Math.max(1, stats.arrive.length);
console.log(
  `human call x${TRIALS}: wait avg ${avg.toFixed(2)} s (max ${stats.holdMax.toFixed(2)}), keeper in the duel / up for it ${stats.headers}, ` +
    `headed it ${stats.keeperHeaded}, touched it ${stats.keeperTouch}, goals ${stats.goals}, turned back ${stats.back}, home ${stats.home}, errors ${stats.errors}`
);

// ---------------------------------------------------------------------------------------------------
// 3. No call: nothing changes; a call on an ineligible restart does nothing
{
  const { engine, inputs } = makeMatch();
  lateCorner(engine, 'red', { deficit: 0 });
  press(inputs.red, EDGE_SWITCH_PRESS);
  run(engine, 0.5);
  check(!engine.keeperUp, 'switch on an ineligible corner: nothing');
}

// ---------------------------------------------------------------------------------------------------
// 4. The AI rival one goal down (offline: blue)
{
  let called = 0;
  let counterGoals = 0;
  const N = TRIALS;
  for (let i = 0; i < N; i++) {
    const { engine, events } = makeMatch();
    lateCorner(engine, 'blue', { zs: i % 2 ? 1 : -1 });
    run(engine, 10, () => engine.phase === 'playing');
    if (events.some((e) => e.type === 'keeper_up' && e.team === 'blue' && e.ai)) called++;
    run(engine, 10, () => engine.phase === 'goal');
    if (events.some((e) => e.type === 'goal' && e.team === 'red')) counterGoals++;
  }
  const rate = called / N;
  console.log(`AI rival: called ${called}/${N} (${(rate * 100).toFixed(0)} %), red goals after: ${counterGoals}`);
  check(rate > KEEPER_UP_TUNING.AI_P - 0.25 && rate < KEEPER_UP_TUNING.AI_P + 0.25, 'AI call rate near AI_P');
}

// ---------------------------------------------------------------------------------------------------
// 5. Server-style room: both human, blue calls with the switch edge (the online packet path)
{
  const { engine, inputs, events } = makeMatch(['red', 'blue']);
  lateCorner(engine, 'blue');
  run(engine, 0.3);
  press(inputs.blue, EDGE_SWITCH_PRESS);
  run(engine, DT * 2);
  check(engine.keeperUp?.team === 'blue', 'online: blue (human) calls with the switch edge');
  const st = engine.getState();
  check(st.keeperUp?.team === 'blue' && st.setPiece.ku === 2, 'online: state.keeperUp + setPiece.ku in the snapshot');
  check(JSON.parse(JSON.stringify(st)).keeperUp.id === engine.keeperUp.id, 'online: snapshot survives JSON');
  run(engine, 9, () => engine.setPiece?.ready);
  press(inputs.blue, EDGE_PASS_PRESS);
  run(engine, 12, () => !engine.keeperUp || engine.phase === 'goal');
  check(!events.some((e) => e.type === 'error'), 'online: no error events');
}

// ---------------------------------------------------------------------------------------------------
// 6. A kickoff clears it
{
  const { engine, inputs } = makeMatch();
  lateCorner(engine, 'red');
  press(inputs.red, EDGE_SWITCH_PRESS);
  run(engine, 0.2);
  engine._setupKickoff('blue');
  check(!engine.keeperUp && !keeperOf(engine, 'red').keeperUp, 'kickoff clears it');
}

console.log(failures ? `${failures} FAILED` : 'all checks passed');
process.exit(failures ? 1 : 0);
