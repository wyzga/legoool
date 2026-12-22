// CIAŁA Z WAGĄ (src/scene/bodyPhysics.js). Checks:
//   - nothing chosen, all of it comes out of the push: a nudge is ridden in stride, a firmer one saved with a hand
//     on the turf or not, a hard one puts him down; he falls the way he was hit (or over the legs that were taken)
//   - every fall ends on his feet, in time, without a jump, a NaN or a body under the turf
//   - no two alike, but the same start gives the same fall (replays), at any frame rate much the same one
//   node scripts/test_body_physics.mjs
import { BODY, createFall, stepFall, fallPose, fallWeight } from '../src/scene/bodyPhysics.js';

let fails = 0;
const ok = (c, m) => {
  console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`);
  if (!c) fails++;
};
const pose = () => new Proxy({}, { get: (t, k) => t[k] ?? 0 });
function run(o, { dt = 1 / 60, moving = false } = {}) {
  const b = createFall(o);
  const r = { hand: 0, lean: 0, jump: 0, bad: false, end: null, path: [], b };
  let pf = b.f;
  let ps = b.s;
  while (b.phase && b.t < 8) {
    stepFall(b, dt, moving && b.t > 0.45);
    r.hand = Math.max(r.hand, b.hand);
    r.lean = Math.max(r.lean, Math.hypot(b.f, b.s));
    r.jump = Math.max(r.jump, Math.hypot(b.f - pf, b.s - ps) / dt);
    [pf, ps] = [b.f, b.s];
    if (b.phase === 'down' && !r.down) r.down = { f: b.f, s: b.s };
    const p = fallPose(b, pose());
    for (const k of ['pitch', 'roll', 'armL', 'armR', 'legL', 'legR', 'kneeL', 'kneeR', 'lift']) if (!Number.isFinite(p[k]) || Math.abs(p[k]) > 4.2) r.bad = k;
    if (p.lift < 0 || !(fallWeight(b) >= 0 && fallWeight(b) <= 1)) r.bad = 'weight';
    r.path.push(b.f, b.s);
  }
  r.sec = b.t;
  r.end = Math.hypot(b.f, b.s);
  return r;
}
const N = 240;
const many = (power, low = false, runF = 5) => {
  const all = [];
  for (let i = 0; i < N; i++) {
    const a = i * 2.399;
    all.push(run({ hitF: Math.cos(a), hitS: Math.sin(a), power, low, runF, seed: (i + 0.5) / N }));
  }
  return { all, fell: all.filter((r) => r.b.fell).length / N, hand: all.filter((r) => !r.b.fell && r.hand > 0.4).length / N };
};
const pc = (x) => `${Math.round(100 * x)} %`;
const nudge = many(0.3);
const firm = many(0.55);
const hard = many(1);
const slide = many(1.02, true);
ok(nudge.fell === 0 && nudge.all.every((r) => r.lean < 0.5), 'a nudge: he rides it, nobody goes down');
ok(firm.fell > 0.1 && firm.fell < 0.9 && firm.hand > 0.08, `a firm one: ${pc(firm.fell)} go down, ${pc(firm.hand)} save themselves with a hand on the turf`);
ok(hard.fell > 0.97, `a hard one: ${pc(hard.fell)} go down`);
ok(slide.fell > 0.75, `legs taken by a slide: ${pc(slide.fell)} go down`);
const dirOf = (hitF, hitS, low, runF = 0) => {
  let f = 0;
  let s = 0;
  for (let i = 0; i < 40; i++) {
    const d = run({ hitF, hitS, power: 1, low, runF, seed: i / 40 }).down;
    if (d) [f, s] = [f + d.f / 40, s + d.s / 40];
  }
  return { f, s };
};
ok(dirOf(1, 0, false).f > 0.9 && dirOf(-1, 0, false).f < -0.9, 'pushed in the back he falls on his front, in the chest on his back');
ok(dirOf(0, 1, false).s > 0.9 && dirOf(0, -1, false).s < -0.9, 'from a side: over to the other one');
ok(dirOf(-1, 0, true, 7).f > 0.9, 'tripped at a run: forward, over the slider');
const every = [...nudge.all, ...firm.all, ...hard.all, ...slide.all];
ok(every.every((r) => !r.bad), `no pose out of range (${every.find((r) => r.bad)?.bad ?? '-'})`);
ok(every.every((r) => r.end < 0.08 && !r.b.phase), 'everybody ends on his feet');
ok(Math.max(...every.map((r) => r.sec)) < 3.3, `...within ${Math.max(...every.map((r) => r.sec)).toFixed(1)} s`);
const quick = Array.from({ length: 60 }, (_, i) => run({ hitF: 1, power: 1, seed: i / 60 }, { moving: true }).sec);
ok(Math.max(...quick) < 1.9, `...running off again already: ${Math.max(...quick).toFixed(1)} s`);
ok(Math.max(...every.map((r) => r.jump)) < 14, `no jumps (${Math.max(...every.map((r) => r.jump)).toFixed(1)} rad/s at most)`);
const A = run({ hitF: 0.6, hitS: 0.8, power: 0.9, runF: 6, seed: 0.37 });
const A2 = run({ hitF: 0.6, hitS: 0.8, power: 0.9, runF: 6, seed: 0.37 });
const C = run({ hitF: 0.6, hitS: 0.8, power: 0.9, runF: 6, seed: 0.62 });
ok(A.path.join() === A2.path.join(), 'the same start: the same fall');
ok(A.path.join() !== C.path.join(), 'another man, another place: another one');
const slow = run({ hitF: 0.6, hitS: 0.8, power: 0.9, runF: 6, seed: 0.37 }, { dt: 1 / 25 });
ok(slow.b.fell === A.b.fell && Math.abs(slow.sec - A.sec) < 0.2, 'at 25 frames a second much the same');
const lying = createFall({ f: -1.1, s: 0, power: 0.4, seed: 0.5 });
stepFall(lying, 1 / 60);
ok(lying.phase === 'down', 'out of his own slide he starts where he lies');
const held = createFall({ hitF: 1, power: 1, seed: 0.2 });
held.hold = true;
for (let i = 0; i < 300; i++) stepFall(held, 1 / 60);
ok(held.phase === 'down', 'held (the physio is with him): he stays down');
held.hold = false;
for (let i = 0; i < 120; i++) stepFall(held, 1 / 60);
ok(held.phase === null, '...and then gets up');
ok(BODY.FLOOR < Math.PI / 2, 'he lies on the turf, not in it');
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
