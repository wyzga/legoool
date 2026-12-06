// Goalkeeper save-rate simulation: many isolated shots at the blue goal through the real MatchEngine
// (shooter + both keepers only, the AI keeper reacts as in a match). Prints goals / saves / misses per
// shot band and the save kinds. Deterministic per seed (Math.random is replaced by a seeded PRNG).
//
//   node scripts/sim_gk_saves.mjs [trials=3000] [seed=1] [difficulty=normal]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { computeKeeperSetPosition } from '../src/game/ai.js';

const TRIALS = Number(process.argv[2]) || 3000;
const SEED = Number(process.argv[3]) || 1;
const DIFF = process.argv[4] || 'normal';

// mulberry32
let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = (a, b) => a + Math.random() * (b - a);

const events = [];
const red = new RemoteInput();
const engine = new MatchEngine({ inputs: { red }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
engine.startMatch({ halfDurationSec: 3000, difficulty: DIFF });
const all = engine.players.slice();
const shooter = all.find((p) => p.team === 'red' && p.slot === 'FWD');
const gk = all.find((p) => p.team === 'blue' && p.isGK);
const goalX = engine.oppGoalX('red');
const fwd = Math.sign(goalX);

const bands = {};
const kinds = {};
const saveKinds = {};
const tot = { n: 0, goal: 0, save: 0, miss: 0, onT: 0 };
const band = (d) => (d < 9 ? 'close <9' : d < 15 ? 'mid 9-15' : d < 21 ? 'edge 15-21' : 'long 21+');

for (let i = 0; i < TRIALS; i++) {
  // fresh scene: shooter on the ball, the keeper on his set spot
  engine.players = [shooter, gk];
  engine.phase = 'playing';
  engine.setPiece = null;
  engine.setPieceLive = null;
  engine.hitStopTimer = 0;
  engine.windDown = null;
  const d = rnd(6, 25);
  const ang = rnd(-0.85, 0.85) * (d < 10 ? 0.75 : 1);
  shooter.pos.x = goalX - fwd * Math.cos(ang) * d;
  shooter.pos.z = Math.sin(ang) * d;
  shooter.vel.x = shooter.vel.z = 0;
  shooter.speed = 0;
  shooter.kickWind = null;
  shooter.kickTimer = 0;
  shooter.yaw = Math.atan2(goalX - shooter.pos.x, -shooter.pos.z);
  for (const k of Object.keys(gk)) if (k.startsWith('gk') && typeof gk[k] === 'number') gk[k] = 0;
  gk.diveTimer = 0;
  gk.diveDir = 0;
  gk.gkDiveKind = null;
  gk.gkPose = null;
  gk.gkThreatKey = null;
  gk.hasBall = false;
  gk.kickTimer = 0;
  gk.kickWind = null;
  gk.tackleCooldown = 0;
  const set = computeKeeperSetPosition(gk, shooter.pos.x, shooter.pos.z);
  gk.pos.x = set.x;
  gk.pos.z = set.z;
  gk.vel.x = gk.vel.z = 0;
  engine._giveBallTo(shooter);
  engine.ball.pos.x = shooter.pos.x + Math.sin(shooter.yaw) * 1;
  engine.ball.pos.z = shooter.pos.z + Math.cos(shooter.yaw) * 1;
  engine.ball.pos.y = 0.22;
  engine.ball.vel.x = engine.ball.vel.y = engine.ball.vel.z = 0;
  // the keeper sets himself
  for (let f = 0; f < 8; f++) engine.update(1 / 60);
  if (engine.phase !== 'playing' || !shooter.hasBall) continue;

  const power = rnd(0.3, 1);
  const tz = rnd(-3.5, 3.5);
  const finesse = Math.random() < 0.15;
  const before = { r: engine.score.red, sv: engine.stats.saves.blue, ot: engine.stats.onTarget.red };
  events.length = 0;
  engine._executeShot(shooter, tz, power, { ai: true, accuracy: 0.9, finesse });
  let outcome = 'miss';
  for (let f = 0; f < 60 * 4; f++) {
    engine.update(1 / 60);
    if (engine.score.red > before.r) {
      outcome = 'goal';
      break;
    }
    if (engine.phase !== 'playing') break;
    // caught, or the ball dead / loose after the save
    if (gk.hasBall) break;
    if (f > 30 && !engine.ball.shotInFlight && Math.hypot(engine.ball.vel.x, engine.ball.vel.z) < 2) break;
  }
  // a parry that is still rolling: let it play out a little (a parry into the net is a goal)
  if (outcome !== 'goal' && engine.phase === 'playing' && !gk.hasBall) {
    for (let f = 0; f < 90 && engine.phase === 'playing'; f++) {
      engine.update(1 / 60);
      if (engine.score.red > before.r) outcome = 'goal';
    }
  }
  if (engine.phase === 'goal') {
    engine.phase = 'playing';
  }
  const saved = engine.stats.saves.blue > before.sv;
  if (outcome !== 'goal' && saved) outcome = 'save';
  const onT = engine.stats.onTarget.red > before.ot || outcome === 'goal' || saved;
  const b = band(d);
  bands[b] ||= { n: 0, goal: 0, save: 0, miss: 0, onT: 0 };
  for (const o of [bands[b], tot]) {
    o.n++;
    o[outcome]++;
    if (onT) o.onT++;
  }
  for (const e of events) {
    if (e.type === 'save') saveKinds[e.kind] = (saveKinds[e.kind] || 0) + 1;
    if (e.type === 'save' && e.style) kinds[e.style] = (kinds[e.style] || 0) + 1;
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1).padStart(5) + '%' : '   - ');
console.log(`trials ${tot.n}  seed ${SEED}  difficulty ${DIFF}`);
console.log('band          n     goal%   save%   miss%   goals/onTarget  saves/onTarget');
for (const [k, o] of [...Object.entries(bands).sort(), ['TOTAL', tot]]) {
  console.log(
    `${k.padEnd(12)} ${String(o.n).padStart(5)}  ${pct(o.goal, o.n)}  ${pct(o.save, o.n)}  ${pct(o.miss, o.n)}      ${pct(o.goal, o.goal + o.save)}         ${pct(o.save, o.goal + o.save)}`
  );
}
console.log('save results:', saveKinds);
if (Object.keys(kinds).length) console.log('save styles:', kinds);
