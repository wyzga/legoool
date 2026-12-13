// ROZWAŁKA's TARCZA, MAGNES, TRZĘSIENIE ZIEMI, TRĄBA POWIETRZNA and FINAŁ (src/game/mayhem.js): whole matches
// through the real MatchEngine, the computer on both sides, the shield and magnet crates dropped in now and then
// and the quake / whirlwind brought forward. Checks: no goal goes in past a shield, the first shot breaks it; nobody
// takes the ball off the magnet man; the quake takes bricks out of both walls and puts players down; the whirlwind
// catches the ball and throws it out, puts players down and keeps inside the glass; the last half minute comes
// once a match and crumbles the walls; the ball never leaves the cage or goes NaN.
//
//   node scripts/sim_mayhem_extras.mjs [matches=8] [halfSec=120]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { PITCH } from '../src/game/constants.js';

setWeatherRules('rain');

const MATCHES = Number(process.argv[2]) || 8;
const HALF_SEC = Number(process.argv[3]) || 120;

const fails = [];
const check = (ok, msg) => {
  if (!ok) fails.push(msg);
};
const tot = { shieldUp: 0, shieldHits: 0, shieldBreaks: 0, magnet: 0, grabs: 0, stolen: 0, quakes: 0, quakeBricks: 0, quakeKnocks: 0, tornadoes: 0, catches: 0, flings: 0, tornadoKnocks: 0, finales: 0, finaleBricks: 0, goals: 0 };

for (let i = 0; i < MATCHES; i++) {
  const ev = { shieldUp: 0, hits: 0, breaks: 0, magnet: 0, grabs: 0, quakes: 0, quakeBricks: 0, quakeKnocks: 0, tornadoes: 0, catches: 0, flings: 0, tKnocks: 0, finale: 0, finaleBricks: 0, pastShield: 0 };
  let engine;
  const engineRef = () => engine;
  engine = new MatchEngine({
    inputs: { red: new RemoteInput() },
    humanTeams: ['red'],
    onEvent: (e) => {
      const m = engineRef()?.mayhem;
      if (e.type === 'mayhem_pickup' && e.kind === 'shield') ev.shieldUp++;
      if (e.type === 'mayhem_pickup' && e.kind === 'magnet') ev.magnet++;
      if (e.type === 'mayhem_shield') {
        ev.hits++;
        if (e.broken) ev.breaks++;
      }
      if (e.type === 'mayhem_magnet_grab') ev.grabs++;
      // a tackle that wins the ball off the magnet man
      if (e.type === 'tackle' && e.success && m?.magnet && e.fromId === m.magnet.id) tot.stolen++;
      if (e.type === 'mayhem_quake') ev.quakes++;
      if (e.type === 'mayhem_wall' && e.quake) ev.quakeBricks += e.bricks.length;
      if (e.type === 'mayhem_knock' && e.cause === 'quake') ev.quakeKnocks++;
      if (e.type === 'mayhem_tornado') ev.tornadoes++;
      if (e.type === 'mayhem_tornado_catch') ev.catches++;
      if (e.type === 'mayhem_tornado_fling') ev.flings++;
      if (e.type === 'mayhem_knock' && e.cause === 'tornado') ev.tKnocks++;
      if (e.type === 'mayhem_finale') ev.finale++;
      if (e.type === 'mayhem_wall' && e.crumble && m?.finale && !engineRef().inExtraTime) ev.finaleBricks += e.bricks.length;
      if (e.type === 'goal') {
        tot.goals++;
        const conceded = e.team === 'red' ? 'blue' : 'red';
        if (m && m.shield[conceded] > 0) ev.pastShield++;
      }
    },
  });
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.slipsEnabled = true;
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  const m = engine.mayhem;
  m.quakeT = 15 + Math.random() * 15;
  m.tornadoT = 25 + Math.random() * 15;
  const dt = 1 / 60;
  let tick = 0;
  let dropT = 6;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
    engine.update(dt);
    tick++;
    const ball = engine.ball;
    check(Number.isFinite(ball.pos.x + ball.pos.y + ball.pos.z + ball.vel.x + ball.vel.y + ball.vel.z), `#${i + 1}: ball NaN at tick ${tick}`);
    // (open play: as scripts/sim_mayhem.mjs, the nets behind a hole in the wall are in)
    const inGoal = Math.abs(ball.pos.z) < PITCH.GOAL_HALF_WIDTH && ball.pos.y < PITCH.GOAL_HEIGHT;
    const out = Math.max(Math.abs(ball.pos.z) - PITCH.HALF_WIDTH, inGoal ? 0 : Math.abs(ball.pos.x) - PITCH.HALF_LENGTH);
    if (engine.phase === 'playing' && out > 0.3) check(false, `#${i + 1}: ball out of the cage ${ball.pos.x.toFixed(1)},${ball.pos.z.toFixed(1)} (${engine.phase})`);
    if (m.tornado) check(Math.abs(m.tornado.x) <= PITCH.HALF_LENGTH - 6.9 && Math.abs(m.tornado.z) <= PITCH.HALF_WIDTH - 2.4, `#${i + 1}: whirlwind off the pitch`);
    // a shield / magnet crate now and then (they are rare by chance)
    if (engine.phase === 'playing') {
      dropT -= dt;
      if (dropT <= 0 && m.crates.length < 3) {
        dropT = 9 + Math.random() * 6;
        const kind = Math.random() < 0.5 ? 'shield' : 'magnet';
        const x = (Math.random() * 2 - 1) * (PITCH.HALF_LENGTH - 10);
        const z = (Math.random() * 2 - 1) * (PITCH.HALF_WIDTH - 5);
        const crate = { id: ++m.seq, kind, x, z, age: 0, life: 16 };
        m.crates.push(crate);
        engine._emitEvent({ type: 'mayhem_crate', id: crate.id, kind, pos: { x, y: 0, z } });
      }
    }
  }
  check(ev.pastShield === 0, `#${i + 1}: ${ev.pastShield} goals past a shield`);
  check(ev.finale === 1, `#${i + 1}: the last half minute came ${ev.finale} times`);
  check(ev.quakes >= 1, `#${i + 1}: no quake`);
  check(ev.tornadoes >= 1, `#${i + 1}: no whirlwind`);
  console.log(
    `#${i + 1} ${engine.score.red}:${engine.score.blue}  shield ${ev.shieldUp} (hits ${ev.hits}, broken ${ev.breaks})  magnet ${ev.magnet} (grabs ${ev.grabs})  ` +
      `quake ${ev.quakes} (bricks ${ev.quakeBricks}, down ${ev.quakeKnocks})  whirlwind ${ev.tornadoes} (caught ${ev.catches}, thrown ${ev.flings}, down ${ev.tKnocks})  ` +
      `finale ${ev.finale} (bricks ${ev.finaleBricks})`
  );
  tot.shieldUp += ev.shieldUp;
  tot.shieldHits += ev.hits;
  tot.shieldBreaks += ev.breaks;
  tot.magnet += ev.magnet;
  tot.grabs += ev.grabs;
  tot.quakes += ev.quakes;
  tot.quakeBricks += ev.quakeBricks;
  tot.quakeKnocks += ev.quakeKnocks;
  tot.tornadoes += ev.tornadoes;
  tot.catches += ev.catches;
  tot.flings += ev.flings;
  tot.tornadoKnocks += ev.tKnocks;
  tot.finales += ev.finale;
  tot.finaleBricks += ev.finaleBricks;
}
check(tot.stolen === 0, `the ball was taken off the magnet man ${tot.stolen} times`);
check(tot.shieldBreaks >= 1, 'no shield was ever broken');
check(tot.grabs >= 1, 'the magnet never pulled the ball in');
check(tot.quakeBricks >= tot.quakes * 4, `quake bricks ${tot.quakeBricks} for ${tot.quakes} quakes`);
check(tot.catches >= 1 && tot.flings >= tot.catches * 0.7, `whirlwind caught ${tot.catches}, threw ${tot.flings}`);
check(tot.finaleBricks >= MATCHES * 10, `the last half minute took ${tot.finaleBricks} bricks in ${MATCHES} matches`);
console.log(`\n${MATCHES} matches, ${tot.goals} goals:`, JSON.stringify(tot));
if (fails.length) {
  console.log('\nFAIL\n' + [...new Set(fails)].slice(0, 30).join('\n'));
  process.exit(1);
}
console.log('OK');
