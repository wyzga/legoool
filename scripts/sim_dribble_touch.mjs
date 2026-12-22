// node scripts/sim_dribble_touch.mjs [matches=40] [seed=1]
// PIŁKA ODKLEJONA OD NOGI (src/game/dribbleTouch.js) against the old magnet: the computer plays both sides, the
// same seeds with the switch off and on. Goals, shots, tackles and how often the ball changes sides should stay
// where the game was balanced; how far the ball runs and how often it gets away is what the switch adds.
import { MatchEngine } from '../src/game/matchEngine.js';

const N = Number(process.argv[2]) || 40;
const SEED = Number(process.argv[3]) || 1;
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function run(on) {
  const r = { min: 0, goals: 0, shots: 0, tackles: 0, fails: 0, fouls: 0, cuts: 0, turnovers: 0, lost: 0, lostKept: 0, touches: 0, gap: [], carry: 0, outs: 0, spells: 0 };
  for (let m = 0; m < N; m++) {
    s = (SEED * 7919 + m * 104729) >>> 0;
    const e = new MatchEngine({ humanTeams: ['red'] });
    const on_ = e._emitEvent.bind(e);
    let lostBy = null;
    e._emitEvent = (v) => {
      if (v.type === 'tackle') r.tackles++;
      else if (v.type === 'tackle_fail') r.fails++;
      else if (v.type === 'interception') r.cuts++;
      else if (v.type === 'goal') r.goals++;
      else if (v.type === 'foul') r.fouls++;
      else if (v.type === 'heavy_touch') {
        r.lost++;
        lostBy = v.team;
      }
      on_(v);
    };
    e.startMatch({ halfDurationSec: 60, difficulty: 'normal' });
    e.humanTeams = []; e.controlledIds.red = null; e.controlledId = null;
    e.mateDifficulty = e.difficulty;
    e.touchDribble = on;
    let team = null;
    let last = null;
    let seq = 0;
    let out = 0;
    for (let i = 0; i < 60 * 170 && e.phase !== 'fulltime'; i++) {
      e.update(DT);
      if (e.phase !== 'playing') continue;
      r.min += DT / 60;
      const o = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
      if (o) {
        if (lostBy) {
          if (o.team === lostBy) r.lostKept++;
          lostBy = null;
        }
        if (team && o.team !== team) r.turnovers++;
        team = o.team;
        if (o.id !== last) r.spells++;
        last = o.id;
        if (!o.isGK) {
          r.carry += DT;
          const d = Math.hypot(e.ball.pos.x - o.pos.x, e.ball.pos.z - o.pos.z);
          if (on && e.ball.touchSeq !== seq) {
            if (out > 0) r.gap.push(out);
            out = 0;
            seq = e.ball.touchSeq;
            r.touches++;
          }
          out = Math.max(out, d);
        }
      }
    }
    r.shots += e.stats.shots.red + e.stats.shots.blue;
  }
  return r;
}
const f = (x, d = 2) => x.toFixed(d);
const row = (name, r) => {
  const pm = (v) => f(v / r.min);
  console.log(`${name.padEnd(9)} per minute of play: goals ${pm(r.goals)}  shots ${pm(r.shots)}  tackles ${pm(r.tackles)} (failed ${pm(r.fails)})  interceptions ${pm(r.cuts)}  fouls ${pm(r.fouls)}  turnovers ${pm(r.turnovers)}  got away ${pm(r.lost)} (kept ${r.lost ? Math.round((100 * r.lostKept) / r.lost) : 0} %)  spell ${f(r.carry / Math.max(1, r.spells))} s`);
};
const a = run(false);
const b = run(true);
row('magnet', a);
row('odklejona', b);
b.gap.sort((x, y) => x - y);
const q = (k) => f(b.gap[Math.floor(b.gap.length * k)] || 0);
console.log(`touches ${f(b.touches / b.carry, 2)} a second of carrying; the ball's furthest between two touches: median ${q(0.5)}, 90 % ${q(0.9)}, 99 % ${q(0.99)} u`);
