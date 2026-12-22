// PRZYJĘCIE KIERUNKOWE (src/game/firstTouch.js). Checks:
//   - switched off nothing changes, seed for seed; Rozwałka / blind / AMP futbol ignore it, the server never sets it
//   - a direction pushed just before the pass arrives beats the marker far more often than one held or none,
//     and takes the man further up the pitch
//   - the ball bounces off a clumsy man under a hard pass, hardly ever off a good one, less with good timing
//   - a direction held since before the pass (stale) is not a first touch; a queued pass is still played first time
//   node scripts/test_first_touch.mjs
import fs from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, EDGE_PASS_PRESS } from '../src/game/remoteInput.js';
import { launchBall } from '../src/game/physics.js';
import { FIRST_TOUCH as T, heavyChance, isPerfect, stepTouchStick } from '../src/game/firstTouch.js';
import { TOUCH } from '../src/game/dribbleTouch.js';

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

// ---- off = the old game
function hash(prep, opts = {}, sec = 30) {
  s = 4242;
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ halfDurationSec: 60, difficulty: 'normal', ...opts });
  e.humanTeams = [];
  e.controlledIds.red = null;
  prep(e);
  let h = 0;
  for (let i = 0; i < sec * 60; i++) {
    e.update(DT);
    h = (Math.imul(h, 31) + Math.round(e.ball.pos.x * 1e4) + Math.round(e.ball.pos.z * 1e4) * 7) | 0;
  }
  return h;
}
ok(new MatchEngine({ humanTeams: ['red'] }).firstTouch === false, 'the engine starts without it');
ok(hash(() => {}) === hash((e) => (e.firstTouch = false)), 'switched off: the same match');
ok(hash(() => {}) !== hash((e) => (e.firstTouch = true)), 'switched on: another one');
for (const [name, opts] of [['Rozwałka', { mayhem: true }], ['blind futbol', { blind: true }], ['AMP futbol', { amp: true }]]) {
  ok(hash(() => {}, opts, 12) === hash((e) => (e.firstTouch = true), opts, 12), `${name}: the switch does nothing`);
}
ok(fs.readdirSync('server').filter((f) => f.endsWith('.js')).every((f) => !fs.readFileSync(`server/${f}`, 'utf8').includes('firstTouch')), 'the online server never sets it');
ok(TOUCH.SPOT + T.PUSH_SPRINT * T.BURST < TOUCH.LOSE, 'the longest first touch is still his ball');

// ---- the stick
{
  const tr = {};
  const st = (x, z, n = 1) => {
    for (let i = 0; i < n; i++) stepTouchStick(tr, { active: true, x, z }, DT);
  };
  st(1, 0, 12);
  ok(isPerfect({ held: tr.dirT }), 'a direction 0.2 s old is on time');
  st(0, 1);
  ok(tr.dirT === 0 && tr.dir.z === 1, 'a new direction starts the count again');
  st(0, 1, 60);
  ok(!isPerfect({ held: tr.dirT }), 'held for a second: the marker has read it');
  stepTouchStick({ ...tr, stale: { x: 0, z: 1 } }, { active: true, x: 0, z: 1 }, DT);
  const t2 = { stale: { x: 0, z: 1 } };
  stepTouchStick(t2, { active: true, x: 0, z: 1 }, DT);
  ok(t2.dir === null, 'a direction held since the previous player does not count');
}

// ---- the chance it bounces off him
const man = (v) => ({ stats: { pas: v, pac: v } });
const hard = { x: 20, z: 0 };
const on = { x: 0.5, z: 0.86, held: 0.25, sprint: false };
const late = { ...on, held: 0.01 };
const pc = (x) => `${(x * 100).toFixed(1)} %`;
ok(heavyChance(man(56), hard, late) > 0.15, `clumsy, hard pass, too late: ${pc(heavyChance(man(56), hard, late))}`);
ok(heavyChance(man(56), hard, on) < heavyChance(man(56), hard, late) / 3, `...on time: ${pc(heavyChance(man(56), hard, on))}`);
ok(heavyChance(man(92), hard, on) < 0.02, `the best technician on time: ${pc(heavyChance(man(92), hard, on))}`);
ok(heavyChance(man(56), { x: 7, z: 0 }, late) === 0, 'a soft pass never bounces off anybody');

// ---- a pass with a marker on him: 60 of each
function lab(on_, lead, n = 60, extra = {}) {
  const r = { kept: 0, beat: 0, gain: 0, jump: 0, first: 0 };
  for (let k = 0; k < n; k++) {
    s = k * 7919 + 5;
    const inp = new RemoteInput();
    const ev = [];
    const e = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (v) => ev.push(v) });
    e.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
    const pk = (o) => inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge: 0, ...o });
    for (let i = 0; i < 500; i++) {
      pk();
      e.update(DT);
    }
    e.touchDribble = true;
    e.firstTouch = on_;
    const P = (id) => e.players.find((p) => p.id === id);
    const me = P('red_5');
    const pas = P('red_3');
    const m = P('blue_3');
    const D = e.attackDir('red');
    for (const p of e.players) {
      if (p.isGK) continue;
      p.vel.x = p.vel.z = 0;
      p.stunTimer = [me, pas, m].includes(p) ? 0 : 9;
      if (p.stunTimer) Object.assign(p.pos, { x: -D * 26, z: 17 });
    }
    Object.assign(pas.pos, { x: -D * 12, z: 0 });
    Object.assign(me.pos, { x: 0, z: 0 });
    Object.assign(m.pos, { x: D * 2.2, z: (k % 2 ? 1 : -1) * 0.5 });
    e._giveBallTo(pas);
    launchBall(e.ball, pas, D * 15, 0, 0, { passTargetId: me.id, pickupCooldown: 0.2 });
    e.ball.ownerId = null;
    pas.hasBall = false;
    pk();
    e._setControlled(me.id, 'red');
    e.update(DT);
    ev.length = 0;
    const a = (k % 2 ? 1 : -1) * 0.9;
    const dir = { mx: D * Math.cos(a), mz: -Math.sin(a), mag: 1, hold: HOLD_SPRINT };
    let t0 = null;
    let lost = false;
    let bx = e.ball.pos.x;
    for (let i = 0; i < 230; i++) {
      const eta = (Math.abs(e.ball.pos.x - me.pos.x) - 1.5) / Math.max(4, Math.abs(e.ball.vel.x));
      const push = lead != null && (e.ball.ownerId === me.id || eta < lead);
      pk({ ...(push ? dir : {}), ...(extra.pass && i === 6 ? { edge: EDGE_PASS_PRESS } : {}) });
      e.update(DT);
      r.jump = Math.max(r.jump, Math.abs(e.ball.pos.x - bx));
      bx = e.ball.pos.x;
      if (t0 == null && e.ball.ownerId === me.id) t0 = i;
      if (e.ball.ownerId && P(e.ball.ownerId).team === 'blue') {
        lost = true;
        break;
      }
      if (t0 != null && i > t0 + 110) break;
    }
    if (ev.some((v) => v.type === 'first_touch')) r.first++;
    if (ev.some((v) => v.type === 'first_touch' && v.beatId === m.id)) r.beat++;
    if (extra.pass && ev.some((v) => v.type === 'pass' && v.playerId === me.id)) r.passed = (r.passed || 0) + 1;
    if (!lost) {
      r.kept++;
      r.gain += me.pos.x * D;
    }
  }
  r.gain /= Math.max(1, r.kept);
  return r;
}
const old = lab(false, 0.3);
const perfect = lab(true, 0.3);
const held = lab(true, 1);
const none = lab(true, null);
const show = (r) => `kept ${r.kept}/60, marker beaten ${r.beat}, ${r.gain.toFixed(1)} u up the pitch`;
console.log(`     before: ${show(old)}\n     on time: ${show(perfect)}\n     held: ${show(held)}\n     no stick: ${show(none)}`);
ok(old.beat === 0 && old.first === 0, 'before: nobody is beaten by a first touch');
ok(perfect.beat > 35, 'on time: the marker is beaten more often than not');
ok(held.beat < perfect.beat / 2, 'held for a second: much less often');
ok(perfect.kept > held.kept && perfect.gain > old.gain + 1, 'on time he keeps it and gets further');
ok(none.beat === 0 && none.kept >= 55, 'no stick: he just traps it');
ok(perfect.jump < 0.6, `the ball never jumps (${perfect.jump.toFixed(2)} u a step)`);
const q = lab(true, 0.3, 20, { pass: true });
ok(q.passed >= 17 && q.first <= 3, `a pass asked for early is still played first time (${q.passed}/20)`);
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
