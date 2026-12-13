// ROZWAŁKA (src/game/mayhem.js): whole matches of the mode through the real MatchEngine, the computer on both
// sides (no human), to see that nothing breaks without keepers / with four a side and how the mode plays:
// goals, bricks knocked out, shots at the wall, glass bounces, super shots, crates, dragon landings.
//
//   node scripts/sim_mayhem.mjs [matches=10] [halfSec=120] [difficulty=normal]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';

setWeatherRules('rain'); // the mode is always played in a drizzle (main.js startMayhem)

const MATCHES = Number(process.argv[2]) || 10;
const HALF_SEC = Number(process.argv[3]) || 120;
const DIFF = process.argv[4] || 'normal';

const tot = {};
const add = (k, n = 1) => (tot[k] = (tot[k] || 0) + n);
let worstOut = 0;

for (let i = 0; i < MATCHES; i++) {
  const ev = {};
  const count = (k, n = 1) => (ev[k] = (ev[k] || 0) + n);
  const engine = new MatchEngine({
    inputs: { red: new RemoteInput() },
    humanTeams: ['red'],
    onEvent: (e) => {
      count(e.type);
      if (e.type === 'mayhem_wall') count('bricks', e.bricks.length);
      if (e.type === 'mayhem_wall' && e.super) count('superBlasts');
      if (e.type === 'mayhem_pickup') count(`crate_${e.kind}`);
    },
  });
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: DIFF, goldenGoal: true, mayhem: true });
  engine.slipsEnabled = true; // (as main.js: the slick pitch, slips.js MAYHEM_SLIP)
  engine.humanTeams = []; // the computer plays both sides
  engine.controlledIds.red = null;
  const dt = 1 / 60;
  let tick = 0;
  let live = 0;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
    engine.update(dt);
    tick++;
    if (engine.phase === 'playing') {
      live += dt;
      const b = engine.ball.pos;
      // the ball never leaves the cage (but for the nets behind a hole in the wall)
      const inGoal = Math.abs(b.z) < PITCH.GOAL_HALF_WIDTH && b.y < PITCH.GOAL_HEIGHT;
      const out = Math.max(Math.abs(b.z) - PITCH.HALF_WIDTH, inGoal ? 0 : Math.abs(b.x) - PITCH.HALF_LENGTH);
      if (out > worstOut) worstOut = out;
      // (KLON: a fifth man for the side that took the crate)
      const want = 8 + (engine.mayhem.clone ? 1 : 0);
      if (engine.players.length !== want) throw new Error(`players on the pitch: ${engine.players.length} (should be ${want})`);
    }
    if (engine.phase === 'set_piece') throw new Error(`a set piece in ROZWAŁKA: ${engine.setPiece?.type}`);
  }
  const s = engine.score;
  const st = engine.getState();
  console.log(
    `#${i + 1} ${s.red}:${s.blue}  ${engine.phase}${engine.inExtraTime ? ' (dogrywka)' : ''}  live ${live.toFixed(0)} s  shots ${ev.shot || 0}  wall hits ${ev.mayhem_wall || 0}  bricks ${ev.bricks || 0}  ` +
      `glass ${ev.mayhem_glass || 0}  super ${ev.mayhem_super || 0}  knocks ${ev.mayhem_knock || 0}  crates ${ev.mayhem_crate || 0}/${ev.mayhem_pickup || 0}  dragon ${ev.mayhem_dragon || 0}  ` +
      `slips ${ev.slip || 0}  bolts ${ev.mayhem_bolt || 0}  walls left ${st.mayhem.left.red}/${st.mayhem.left.blue}`
  );
  add('goals', s.red + s.blue);
  add('extra', engine.half > 2 ? 1 : 0);
  for (const k of Object.keys(ev)) add(k, ev[k]);
}
const per = (k) => ((tot[k] || 0) / MATCHES).toFixed(1);
console.log(
  `\n${MATCHES} matches, ${HALF_SEC} s halves, ${DIFF}: goals ${per('goals')} a match, shots ${per('shot')}, wall hits ${per('mayhem_wall')}, bricks ${per('bricks')}, ` +
    `super shots ${per('mayhem_super')}, crates picked ${per('mayhem_pickup')}, dragon ${per('mayhem_dragon')}, slips ${per('slip')}, bolts ${per('mayhem_bolt')}, extra time in ${tot.extra || 0}`
);
console.log(`ball farthest outside the cage: ${worstOut.toFixed(2)}`);
console.log('crates:', Object.keys(tot).filter((k) => k.startsWith('crate_')).map((k) => `${k.slice(6)} ${tot[k]}`).join(', '));
