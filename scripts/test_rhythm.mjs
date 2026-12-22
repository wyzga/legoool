// RYTM MECZU (src/game/rhythm.js). Checks:
//   - switched off nothing changes, seed for seed; the server never sets it, Rozwałka / blind / AMP ignore it
//   - reading a pass: a rival in the way or able to get there cuts it out, one far off or behind does not
//   - the plan: a side that wins the ball with the other one open counters, else it settles and then bursts
//   - the men without the ball have four different jobs, stay on the pitch and offer open lanes
//   - over a few matches: longer moves, more changes of side, passes that arrive, still goals
//   node scripts/test_rhythm.mjs        (balance on all levels: scripts/sim_rhythm.mjs)
import fs from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { PITCH } from '../src/game/constants.js';
import { attackDir } from '../src/game/sides.js';
import { RHYTHM, cutMargin, passValue, supportJobs, segDist } from '../src/game/rhythm.js';

let fails = 0;
const ok = (c, m) => {
  console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`);
  if (!c) fails++;
};
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function match(on, { seed = 4242, sec = 40, opts = {}, each = null } = {}) {
  s = seed;
  const e = new MatchEngine({ humanTeams: ['red'] });
  const passes = [];
  const emit = e._emitEvent.bind(e);
  e._emitEvent = (v) => {
    if (v.type === 'pass') passes.push(v.pos.z);
    emit(v);
  };
  e.startMatch({ halfDurationSec: 60, difficulty: 'normal', ...opts });
  e.humanTeams = [];
  e.controlledIds.red = null;
  if (on != null) e.rhythm = on;
  let h = 0;
  const r = { poss: 0, sec: 0, wide: 0, plans: {} };
  let team = null;
  let last = null;
  for (let i = 0; i < sec * 60; i++) {
    e.update(DT);
    h = (Math.imul(h, 31) + Math.round(e.ball.pos.x * 1e4) + Math.round(e.ball.pos.z * 1e4) * 7) | 0;
    each?.(e, i);
    const o = e.phase === 'playing' ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!o) continue;
    if (e._rhythm) r.plans[e._rhythm.plan] = (r.plans[e._rhythm.plan] || 0) + 1;
    if (o.team !== team) r.poss++;
    else if (last && o !== last && passes.length && Math.abs(o.pos.z - passes.at(-1)) > 13) r.wide++;
    team = o.team;
    last = o;
    r.sec += DT;
  }
  r.goals = e.score.red + e.score.blue;
  return { h, e, r };
}
const plain = match(null);
ok(new MatchEngine({ humanTeams: ['red'] }).rhythm === false, 'the engine starts without it');
ok(match(false).h === plain.h, 'switched off: the same match');
ok(match(true).h !== plain.h, 'switched on: another one');
for (const [name, opts] of [['Rozwałka', { mayhem: true }], ['blind futbol', { blind: true }], ['AMP futbol', { amp: true }]]) ok(match(null, { opts, sec: 15 }).h === match(true, { opts, sec: 15 }).h, `${name}: the switch does nothing`);
ok(fs.readdirSync('server').filter((f) => f.endsWith('.js')).every((f) => !/\.rhythm\s*=/.test(fs.readFileSync(`server/${f}`, 'utf8'))), 'the online server never sets it');

// ---- reading a pass (0,0) -> (12,0)
const man = (x, z, vx = 0, vz = 0) => ({ pos: { x, z }, vel: { x: vx, z: vz }, isGK: false, stunTimer: 0 });
ok(cutMargin([man(6, 0.5)], 0, 0, 12, 0) < 0, 'a man in the lane cuts it out');
ok(cutMargin([man(10, 4, 0, -7)], 0, 0, 12, 0) < cutMargin([man(10, 4, 0, 7)], 0, 0, 12, 0), 'one running into the lane is worse than one running out of it');
ok(cutMargin([man(6, 6)], 0, 0, 12, 0) > 0 && cutMargin([man(-3, 0)], 0, 0, 12, 0) > 0, 'one well off it or behind the passer does not');
const me = { id: 'a', yaw: Math.PI / 2, ...man(0, 0) };
const m1 = { id: 'b', ...man(10, 0) };
ok(passValue(me, m1, [man(5, 0)], 1, null) === 0 && passValue(me, m1, [man(5, 9)], 1, null) > 0.5, 'what it is worth: nothing with a man in the way, a lot when it is on');
ok(passValue(me, m1, [man(5, 9)], 1, 'b') < passValue(me, m1, [man(5, 9)], 1, null), 'straight back to where it came from: worth less');

// ---- jobs and spots during a match
let seen = 0;
let four = 0;
let inside = true;
let open = 0;
let looks = 0;
const run = match(true, {
  sec: 100,
  each: (e, i) => {
    if (i % 20 || e.phase !== 'playing') return;
    const o = e.players.find((p) => p.id === e.ball.ownerId);
    if (!o || o.isGK) return;
    const mates = e.players.filter((p) => p.team === o.team);
    const jobs = supportJobs(o, mates, e._rhythm, attackDir(o.team));
    seen++;
    if (new Set(jobs.values()).size === 4) four++;
    for (const m of mates) {
      if (!m.sup || m.sup.by !== o.id || m === o) continue;
      if (Math.abs(m.sup.x) > PITCH.HALF_LENGTH - 2.9 || Math.abs(m.sup.z) > PITCH.HALF_WIDTH - 2.1) inside = false;
      looks++;
      if (e.players.every((q) => q.team === o.team || q.isGK || segDist(q.pos.x, q.pos.z, o.pos.x, o.pos.z, m.pos.x, m.pos.z) > 1.4)) open++;
    }
  },
});
ok(seen > 50 && four === seen, `four men without the ball, four jobs (${four}/${seen})`);
ok(inside, 'nobody is sent off the pitch');
ok(open / looks > 0.7, `the lane to a team-mate is open ${Math.round((100 * open) / looks)} % of the time`);
ok(run.r.plans.settle > 0 && run.r.plans.burst > 0, `the plans take turns: ${JSON.stringify(run.r.plans)}`);

// ---- over a few matches
const sum = (on) => {
  const t = { poss: 0, sec: 0, wide: 0, goals: 0 };
  for (let k = 0; k < 8; k++) {
    const { r } = match(on, { seed: 900 + k * 77, sec: 130 });
    for (const q of Object.keys(t)) t[q] += r[q];
  }
  return t;
};
const a = sum(false);
const b = sum(true);
ok(b.sec / b.poss > (a.sec / a.poss) * 1.05, `longer moves: ${(b.sec / b.poss).toFixed(2)} s on the ball against ${(a.sec / a.poss).toFixed(2)}`);
ok(b.wide > a.wide * 1.8, `more changes of side: ${b.wide} against ${a.wide}`);
ok(b.goals > a.goals * 0.55 && b.goals < a.goals * 1.5, `still goals: ${b.goals} against ${a.goals}`);
ok(RHYTHM.SETTLE_MAX.hard[1] < RHYTHM.SETTLE_MAX.easy[1], 'the harder the level the sooner they go for it');

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
