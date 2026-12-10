// PODPOWIEDŹ ZMIANY (MatchEngine._updateSwitchHints): without the ball a faint ring sits under the man the
// switch goes to. Full matches through the real MatchEngine, red "human" standing still and pressing the
// switch every SWITCH_EVERY s while defending: the hint is there while blue has the ball, never while red
// has it or outside open play, never on the controlled man or a keeper, does not flicker (changes per
// defending minute), and every switch press lands on the man who was ringed.
//
//   node scripts/sim_switch_hint.mjs [matches=4] [seed=1] [halfSec=90]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_SWITCH_PRESS } from '../src/game/remoteInput.js';

const MATCHES = Number(process.argv[2]) || 4;
const SEED = Number(process.argv[3]) || 1;
const HALF_SEC = Number(process.argv[4]) || 90;
const SWITCH_EVERY = 1.7;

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

const fails = [];
const tot = { defSec: 0, hintSec: 0, changes: 0, presses: 0, hits: 0, oursWithHint: 0, offPlayHint: 0 };

for (let i = 0; i < MATCHES; i++) {
  Math.random = mulberry(SEED * 1000 + i);
  const input = new RemoteInput();
  const engine = new MatchEngine({ inputs: { red: input }, humanTeams: ['red'], onEvent: () => {} });
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal' });
  const dt = 1 / 60;
  let tick = 0;
  let prevHint = null;
  let prevCtrl = null;
  let sinceSwitch = 0;
  let seq = 0;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 12) {
    const st = engine.getState();
    const owner = st.players.find((p) => p.hasBall);
    const hintId = st.switchHintIds?.red ?? null;
    const flagged = st.players.filter((p) => p.isSwitchHint);
    if (flagged.length > 1) fails.push(`${flagged.length} players flagged at tick ${tick}`);
    if (hintId) {
      const h = st.players.find((p) => p.id === hintId);
      if (h.team !== 'red' || h.isGK || h.isControlled) fails.push(`bad hint ${hintId} (team ${h.team}, gk ${h.isGK}, ctrl ${h.isControlled})`);
    }
    if (st.phase !== 'playing' && (hintId || flagged.length)) tot.offPlayHint++;
    if (owner?.team === 'red' && hintId) tot.oursWithHint++;
    const defending = st.phase === 'playing' && owner?.team === 'blue';
    if (defending) {
      tot.defSec += dt;
      if (hintId) tot.hintSec += dt;
      // (a switch moves it on by design: only a change with the same man controlled counts)
      if (hintId && prevHint && hintId !== prevHint && st.controlledIds.red === prevCtrl) tot.changes++;
    }
    prevHint = st.phase === 'playing' ? hintId : null;
    prevCtrl = st.controlledIds.red;
    sinceSwitch += dt;
    let edge = 0;
    if (defending && hintId && sinceSwitch > SWITCH_EVERY) {
      edge = EDGE_SWITCH_PRESS;
      sinceSwitch = 0;
    }
    input.applyPacket({ seq: ++seq, mx: 0, mz: 0, hold: 0, edge });
    engine.update(dt);
    if (edge) {
      tot.presses++;
      if (engine.controlledIds.red === hintId) tot.hits++;
      else if (engine.phase !== 'playing' || engine.players.some((q) => q.team === 'red' && q.id === engine.ball.ownerId)) tot.presses--;
      // (the same frame can hand the ball to red, the keeper's catch puts him in control: not a miss)
      else if (engine.phase === 'playing' && !engine.players.some((q) => q.team === 'red' && q.id === engine.ball.ownerId))
        fails.push(`switch went to ${engine.controlledIds.red}, ring was on ${hintId}`);
    }
    tick++;
  }
}

const defMin = tot.defSec / 60;
console.log(`defending ${tot.defSec.toFixed(0)} s, hint shown ${((100 * tot.hintSec) / Math.max(1e-9, tot.defSec)).toFixed(1)}% of it`);
console.log(`hint changes ${tot.changes} (${(tot.changes / Math.max(1e-9, defMin)).toFixed(1)} per defending minute)`);
console.log(`switch presses ${tot.presses}, landed on the ringed man ${tot.hits}`);
console.log(`hint while red had the ball: ${tot.oursWithHint} frames, outside open play: ${tot.offPlayHint} frames`);
const ok = fails.length === 0 && tot.oursWithHint === 0 && tot.offPlayHint === 0 && tot.hintSec / tot.defSec > 0.95;
if (fails.length) console.log(fails.slice(0, 10).join('\n'));
console.log(ok ? 'OK' : 'FAIL');
process.exit(ok ? 0 : 1);
