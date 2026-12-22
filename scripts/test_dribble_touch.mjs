// PIŁKA ODKLEJONA OD NOGI (src/game/dribbleTouch.js). Checks:
//   - switched off nothing changes: the engine plays the same match, seed for seed, as one that never heard of it
//   - only a plain match has it: the online server never sets it, Rozwałka / blind / AMP futbol ignore it
//   - a run: every touch is a kick, at a sprint the ball runs further out than at a jog, a better technician
//     keeps it closer; a clumsy one loses it in sharp turns at full pace, the best one does not
//   - no jumps; a pass and a shot in the middle of a push leave as fast as with the old magnet
//   - tackles: hard while the ball is at the boot, easy when it is out ahead
//   - the drawn boot: touchPulse peaks at the kick
//   node scripts/test_dribble_touch.mjs
import fs from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, HOLD_SHOOT, EDGE_PASS_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { TOUCH, technique, touchPulse, touchWinMult, touchPassiveMult, canNick, touchExposure } from '../src/game/dribbleTouch.js';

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
const IDLE = { mx: 0, mz: 0, hold: 0, edge: 0 };

// ---- off = the old game; the modes that never have it
function hash(prep, opts = {}, sec = 40) {
  s = 4242;
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ halfDurationSec: 60, difficulty: 'normal', ...opts });
  e.humanTeams = [];
  e.controlledIds.red = null;
  prep(e);
  let h = 0;
  let seq = false;
  for (let i = 0; i < sec * 60; i++) {
    e.update(DT);
    h = (Math.imul(h, 31) + Math.round(e.ball.pos.x * 1e4) + Math.round(e.ball.pos.z * 1e4) * 7) | 0;
    if (i % 30 === 0 && e.getState().ball.touchSeq != null) seq = true;
  }
  return { h, seq };
}
const plain = hash(() => {});
const off = hash((e) => (e.touchDribble = false));
const on = hash((e) => (e.touchDribble = true));
ok(new MatchEngine({ humanTeams: ['red'] }).touchDribble === false, 'the engine starts without it');
ok(plain.h === off.h && !off.seq, 'switched off: the same match, no touch count in the snapshot');
ok(on.h !== off.h && on.seq, 'switched on: another match, the snapshot counts the touches');
for (const [name, opts] of [['Rozwałka', { mayhem: true }], ['blind futbol', { blind: true }], ['AMP futbol', { amp: true }]]) {
  const a = hash(() => {}, opts, 15);
  const b = hash((e) => (e.touchDribble = true), opts, 15);
  ok(a.h === b.h && !b.seq, `${name}: the switch does nothing`);
}
ok(fs.readdirSync('server').filter((f) => f.endsWith('.js')).every((f) => !fs.readFileSync(`server/${f}`, 'utf8').includes('touchDribble')), 'the online server never sets it');

// ---- a man alone with the ball
function runner(stats, useIt = true) {
  const inp = new RemoteInput();
  const ev = [];
  const e = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (v) => ev.push(v) });
  e.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  for (let i = 0; i < 520; i++) {
    inp.applyPacket(IDLE);
    e.update(DT);
  }
  e.touchDribble = useIt;
  const me = e.players.find((p) => p.id === 'red_3');
  me.stats = { ...me.stats, ...stats };
  me.stunTimer = 0;
  Object.assign(me.pos, { x: -16, z: 0 });
  Object.assign(e.ball.pos, { x: -15, z: 0 });
  e._giveBallTo(me);
  e._setControlled(me.id, 'red');
  ev.length = 0;
  const step = (pkt) => {
    for (const p of e.players) {
      if (p === me) continue;
      if (!p.isGK) {
        Object.assign(p.pos, { x: p.team === 'red' ? -28 : 28, z: 17 - 2 * Number(p.id.slice(-1)) });
        p.vel.x = p.vel.z = 0;
        p.stunTimer = 1;
      }
    }
    me.stamina = 1;
    if (Math.abs(me.pos.x) > 23 || Math.abs(me.pos.z) > 14) {
      // back to the middle, the ball with him
      e.ball.pos.x += -14 - me.pos.x;
      e.ball.pos.z += -me.pos.z;
      Object.assign(me.pos, { x: -14, z: 0 });
      step.cut = true;
    } else step.cut = false;
    inp.applyPacket(pkt);
    e.update(DT);
  };
  return { e, me, ev, step };
}
const WEAK = { pas: 55, pac: 62 };
const MID = { pas: 72, pac: 76 };
const BEST = { pas: 90, pac: 92 };
ok(technique({ stats: WEAK }) < 0.1 && technique({ stats: BEST }) > 0.9, 'technique: 0 for the clumsy, 1 for the best');

function measure(stats, sprint, path, runs = 12) {
  const r = { lost: 0, touches: 0, time: 0, peaks: [], jump: 0, pulse: [] };
  for (let k = 0; k < runs; k++) {
    s = 1000 + k;
    const { e, me, ev, step } = runner(stats);
    let seq = null;
    let peak = 0;
    let prev = null;
    for (let i = 0; i < 360; i++) {
      const [mx, mz] = path(i * DT);
      step({ mx, mz, mag: 1, hold: sprint ? HOLD_SPRINT : 0, edge: 0 });
      if (i < 45) continue;
      r.time += DT;
      if (ev.some((v) => v.type === 'heavy_touch')) r.lost++;
      ev.length = 0;
      if (e.ball.ownerId !== me.id) {
        prev = null;
        continue;
      }
      peak = Math.max(peak, Math.hypot(e.ball.pos.x - me.pos.x, e.ball.pos.z - me.pos.z));
      if (e.ball.touchSeq !== seq) {
        if (seq != null) {
          r.touches++;
          r.peaks.push(peak);
          r.pulse.push(touchPulse(e.ball, me));
        }
        seq = e.ball.touchSeq;
        peak = 0;
      }
      if (prev && !step.cut) r.jump = Math.max(r.jump, Math.hypot(e.ball.pos.x - prev.x, e.ball.pos.z - prev.z) / DT);
      prev = { ...e.ball.pos };
    }
  }
  r.peak = r.peaks.reduce((a, b) => a + b, 0) / Math.max(1, r.peaks.length);
  return r;
}
const straight = () => [1, 0];
const zigzag = (t) => [0.6, Math.floor(t / 0.7) % 2 ? 0.8 : -0.8];
const jog = measure(MID, false, straight);
const spr = measure(MID, true, straight);
ok(jog.touches / jog.time > 1.2 && spr.touches / spr.time > 0.9, `he keeps kicking it: ${(jog.touches / jog.time).toFixed(2)} touches a second at a jog, ${(spr.touches / spr.time).toFixed(2)} at a sprint`);
ok(spr.peak > jog.peak + 0.25, `at a sprint it runs further out: ${spr.peak.toFixed(2)} u against ${jog.peak.toFixed(2)}`);
const sprBest = measure(BEST, true, straight);
const sprWeak = measure(WEAK, true, straight);
ok(sprBest.peak < sprWeak.peak - 0.3, `the best technician keeps it closer: ${sprBest.peak.toFixed(2)} u against ${sprWeak.peak.toFixed(2)}`);
const zW = measure(WEAK, true, zigzag, 24);
const zB = measure(BEST, true, zigzag, 24);
ok(zW.lost >= 2 && zB.lost === 0, `sharp turns at full pace: the clumsy one loses it ${((zW.lost / zW.time) * 60).toFixed(1)} times a minute, the best one ${zB.lost}`);
ok(jog.lost === 0 && measure(WEAK, false, zigzag).lost === 0, 'nobody loses it at a jog');
ok(Math.max(jog.jump, spr.jump) < 20, `no jumps on a straight run: ${Math.max(jog.jump, spr.jump).toFixed(1)} u/s at most`);
// (the first kick of a spell may come with the ball still a little off its spot)
const outAt = spr.pulse.filter((k) => k > 0.85).length / spr.pulse.length;
ok(outAt > 0.95, `the drawn boot is out at the kick (${Math.round(outAt * 100)} % of them)`);

// ---- a pass / a shot in the middle of a push
function release(useIt, press, rel) {
  let sum = 0;
  let n = 0;
  for (let k = 0; k < 24; k++) {
    s = 77 + k;
    const { e, step } = runner(MID, useIt);
    const at = 50 + k;
    for (let i = 0; i < at + 60; i++) {
      step({ mx: 1, mz: 0, mag: 1, hold: HOLD_SPRINT | (rel && i >= at && i < at + 14 ? HOLD_SHOOT : 0), edge: i === at ? press : rel && i === at + 14 ? rel : 0 });
      if (i > at && !e.ball.ownerId) {
        sum += (i - at) * DT;
        n++;
        break;
      }
    }
  }
  return { n, t: sum / Math.max(1, n) };
}
for (const [name, press, rel] of [['pass', EDGE_PASS_PRESS, 0], ['shot', EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE]]) {
  const a = release(false, press, rel);
  const b = release(true, press, rel);
  ok(b.n >= a.n - 1 && Math.abs(a.t - b.t) < 0.03, `a ${name} leaves as before: ${b.n}/24 after ${b.t.toFixed(3)} s (magnet ${a.n}/24, ${a.t.toFixed(3)} s)`);
}

// ---- tackles are about timing
const own = { id: 'a', pos: { x: 0, z: 0 }, isGK: false };
const at = (x) => ({ touchDribble: true, pos: { x, z: 0 } });
ok(touchWinMult(at(1), own) === TOUCH.WIN_NEAR && touchWinMult(at(2.1), own) === TOUCH.WIN_FAR && TOUCH.WIN_FAR > TOUCH.WIN_NEAR * 1.5, 'a tackle: hard with the ball at his boot, easy with it out ahead');
ok(touchPassiveMult(at(1), own) < 1 && touchPassiveMult(at(2.1), own) > 1, 'standing next to him: the same');
ok(canNick(at(2.1), own, { pos: { x: 2.8, z: 0 } }) && !canNick(at(1.1), own, { pos: { x: 1.8, z: 0 } }), 'a rival standing where the ball runs takes it, not from his boot');
const offBall = { pos: { x: 2.1, z: 0 } };
ok(touchWinMult(offBall, own) === 1 && touchPassiveMult(offBall, own) === 1 && !canNick(offBall, own, { pos: { x: 2.8, z: 0 } }) && touchExposure(offBall, own) === 0, 'switched off: the old chances');

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
