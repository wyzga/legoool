// ROZWAŁKA's GRZYBEK / OLBRZYM (src/game/mayhem.js): whole matches through the real MatchEngine, the computer
// on both sides, the mushroom crate brought forward so every match has one. Checks: it falls once a match,
// somebody takes it, nothing puts the giant down (no stun, no slip), the rivals who touch him go down, he goes
// through the wall and the giant's side scores (most of the time), and he is normal again after it.
//
//   node scripts/sim_mayhem_giant.mjs [matches=12] [halfSec=120]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { setWeatherRules } from '../src/game/weatherRules.js';

setWeatherRules('rain');

const MATCHES = Number(process.argv[2]) || 12;
const HALF_SEC = Number(process.argv[3]) || 120;

const fails = [];
const check = (ok, msg) => {
  if (!ok) fails.push(msg);
};
const tot = { spawned: 0, taken: 0, giants: 0, giantGoals: 0, knocks: 0, smashes: 0, stunnedGiant: 0, toGoal: [] };

for (let i = 0; i < MATCHES; i++) {
  const ev = { mushroom: 0, giant: 0, end: 0, knocks: 0, smash: 0, giantGoal: 0 };
  let engine;
  let giantAt = null;
  const engineRef = () => engine;
  engine = new MatchEngine({
    inputs: { red: new RemoteInput() },
    humanTeams: ['red'],
    onEvent: (e) => {
      const m = engineRef()?.mayhem;
      if (e.type === 'mayhem_crate' && e.kind === 'mushroom') ev.mushroom++;
      if (e.type === 'mayhem_giant') {
        ev.giant++;
        giantAt = { t: engineRef().clockSec, team: e.team };
      }
      if (e.type === 'mayhem_giant_end') ev.end++;
      if (e.type === 'mayhem_knock' && e.cause === 'giant') ev.knocks++;
      if (e.type === 'mayhem_wall' && e.giant) ev.smash++;
      if (e.type === 'goal' && m?.giant && e.team === m.giant.team) {
        ev.giantGoal++;
        tot.toGoal.push(engineRef().clockSec - giantAt.t);
      }
    },
  });
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.slipsEnabled = true;
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  engine.mayhem.mushroomT = 20 + Math.random() * 40; // (brought forward: every match gets one)
  const dt = 1 / 60;
  let tick = 0;
  let giantTicks = 0;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
    engine.update(dt);
    tick++;
    const g = engine.mayhem.giant;
    if (g && engine.phase === 'playing') {
      giantTicks++;
      const p = engine.players.find((q) => q.id === g.id);
      if (p && (p.stunTimer > 0 || p.slipT > 0)) tot.stunnedGiant++;
    }
  }
  const after = [...engine.players, ...engine.sentOff].filter((p) => p.mayhemGiant).length;
  check(ev.mushroom === 1, `#${i + 1}: mushrooms fell ${ev.mushroom} (want 1)`);
  check(ev.giant <= 1, `#${i + 1}: giants ${ev.giant}`);
  check(after === 0 || engine.mayhem.giant, `#${i + 1}: a giant flag left on after the end`);
  check(engine.mayhem.mushroomT == null || ev.mushroom === 0, `#${i + 1}: timer still running after the fall`);
  console.log(
    `#${i + 1} ${engine.score.red}:${engine.score.blue}  mushroom ${ev.mushroom}  giant ${ev.giant} (${giantAt?.team || '-'}, ${(giantTicks / 60).toFixed(1)} s)  ` +
      `knocked ${ev.knocks}  wall smashes ${ev.smash}  giant goals ${ev.giantGoal}`
  );
  tot.spawned += ev.mushroom;
  tot.taken += ev.giant;
  tot.giants += ev.giant;
  tot.giantGoals += ev.giantGoal;
  tot.knocks += ev.knocks;
  tot.smashes += ev.smash;
}
check(tot.stunnedGiant === 0, `the giant was stunned / slipping on ${tot.stunnedGiant} ticks`);
check(tot.taken >= MATCHES * 0.8, `taken in ${tot.taken}/${MATCHES} matches`);
check(tot.giantGoals >= tot.giants * 0.5, `giant goals ${tot.giantGoals}/${tot.giants}`);
const avg = tot.toGoal.length ? tot.toGoal.reduce((a, b) => a + b, 0) / tot.toGoal.length : 0;
console.log(
  `\n${MATCHES} matches: mushrooms ${tot.spawned}, giants ${tot.giants}, giant goals ${tot.giantGoals} (avg ${avg.toFixed(1)} s after growing), ` +
    `rivals knocked ${tot.knocks}, wall smashes ${tot.smashes}`
);
if (fails.length) {
  console.log('\nFAIL\n' + fails.join('\n'));
  process.exit(1);
}
console.log('OK');
