// ZŁOTY WOLEJ (src/game/goldenVolley.js) is feedback only: this checks that it does not make a single volley
// score more (or less) than before. Crosses / lobs drop onto the human's striker through the real MatchEngine
// and he presses shoot at every moment of the ball's flight (early presses, the gold moment, late ones). Every
// trial records the frame of the strike, the ball's velocity off his boot and whether it went in.
//
//   node scripts/sim_golden_volley.mjs [trials=300] [seed=1] [root=..] [--json out.json]
//
// Run it on this tree and on a copy of the code from before the change (root = that copy's folder): the
// trial records must be identical (same seed, same strikes, same goals), only `volleyPerfect` is new. With
// --compare old.json it does the comparison itself and exits 1 on any difference.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const jsonOut = flag('--json');
const compareWith = flag('--compare');
const TRIALS = Number(args[0]) || 300;
const SEED = Number(args[1]) || 1;
const ROOT = resolve(args[2] || new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const imp = (rel) => import(pathToFileURL(resolve(ROOT, rel)).href);

const { MatchEngine } = await imp('src/game/matchEngine.js');
// (the press moment is picked with this tree's predictor in both runs: the same presses on both trees)
const { predictVolleyContact, GOLDEN_VOLLEY_TUNING } = await import('../src/game/goldenVolley.js');
const { RemoteInput, HOLD_SHOOT, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } = await imp('src/game/remoteInput.js');

let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// the scenario's own dice (layout, press moment): a separate stream, so the engine's draws are its own
let s2 = (SEED * 7919) >>> 0;
const rnd = () => {
  s2 = (s2 * 1664525 + 1013904223) >>> 0;
  return s2 / 4294967296;
};

const DT = 1 / 60;
const byId = (engine, id) => engine.players.find((p) => p.id === id);

function makeMatch() {
  const inp = new RemoteInput();
  const events = [];
  const engine = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  for (let i = 0; i < 200 && engine.phase !== 'playing'; i++) engine.update(DT);
  return { engine, inp, events };
}

function stage(engine, spots) {
  engine.phase = 'playing';
  engine.setPiece = null;
  let k = 0;
  for (const p of engine.players) {
    const sp = spots[p.id];
    const at = sp || (p.isGK ? { x: p.team === 'red' ? -28 : 28, z: 0 } : { x: p.team === 'red' ? -18 : 8, z: (p.team === 'red' ? -12 : 12) + (k++ % 3) * 3 });
    p.pos.x = at.x;
    p.pos.z = at.z;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.stamina = 1;
    p.yaw = p.team === 'red' ? Math.PI / 2 : -Math.PI / 2;
  }
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * kind 'cross': a team-mate's cross from the wing, no pass target (the press arms the attempt, aerials.js);
 * kind 'lob': a lob pass to him (control on him, the press is his first-time buffer).
 */
function trial(i) {
  const kind = i % 2 ? 'lob' : 'cross';
  const { engine, inp, events } = makeMatch();
  const R = byId(engine, 'red_5');
  const A = byId(engine, 'red_4');
  const rz = (rnd() - 0.5) * 6;
  const rx = 19 + rnd() * 4;
  const wz = (rnd() < 0.5 ? -1 : 1) * (11 + rnd() * 4);
  stage(engine, { red_5: { x: rx, z: rz }, red_4: { x: rx - 4 + rnd() * 4, z: wz }, blue_1: { x: 25, z: rz + (rnd() - 0.5) * 8 } });
  const ball = engine.ball;
  if (kind === 'lob') {
    engine._giveBallTo(A);
    engine._setControlled(A.id, 'red');
    engine._firePass('lob', A, R, { accuracy: 1 });
    for (let f = 0; f < 60 && !events.some((e) => e.type === 'kick' || e.type === 'pass'); f++) {
      inp.applyPacket({ mx: 0, mz: 0, hold: 0, edge: 0 });
      engine.update(DT);
    }
  } else {
    engine._giveBallTo(A);
    engine._setControlled(R.id, 'red');
    // the cross: from A's feet to R's head-to-waist height in T s (gravity + drag as physics.js)
    const T = 0.8 + rnd() * 0.25;
    const yEnd = 0.7 + rnd() * 0.9;
    const dx = R.pos.x - A.pos.x;
    const dz = R.pos.z - A.pos.z;
    const boost = 1 + 0.26 * T * 0.5;
    const vy = (yEnd - 0.5 + 0.5 * 24 * T * T) / T;
    ball.ownerId = null;
    A.hasBall = false;
    ball.pos.x = A.pos.x;
    ball.pos.z = A.pos.z;
    ball.pos.y = 0.5;
    ball.vel.x = (dx / T) * boost;
    ball.vel.z = (dz / T) * boost;
    ball.vel.y = vy;
    ball.lastTouchTeam = 'red';
    ball.passTargetId = null;
    ball.flightSeq = (ball.flightSeq || 0) + 1;
    ball.pickupCooldown = 0.3;
    ball.pickupIgnoreId = A.id;
    ball.shotInFlight = false;
  }
  // the press: mostly aimed at a moment before the ball gets into his reach (lead 0..0.6 s, the gold moment
  // is the first 0.18 s of that), now and then at a random frame of the flight
  const aimed = rnd() < 0.8;
  const lead = rnd() * 0.6;
  let pressAt = aimed ? -1 : Math.floor(rnd() * 62);
  const holdFor = 2 + Math.floor(rnd() * 10);
  let strikeF = -1;
  let shotEv = null;
  for (let f = 0; f < 150; f++) {
    if (pressAt < 0 && f < 90) {
      const c = predictVolleyContact(ball, R);
      if (c && c.t <= lead) pressAt = f;
    }
    let edge = 0;
    let hold = 0;
    if (f === pressAt) edge = EDGE_SHOOT_PRESS;
    if (f >= pressAt && f < pressAt + holdFor) hold = HOLD_SHOOT;
    if (f === pressAt + holdFor) edge = EDGE_SHOOT_RELEASE;
    inp.applyPacket({ mx: 0, mz: 0, hold, edge });
    engine.update(DT);
    const ev = events.find((e) => e.type === 'shot');
    if (ev && strikeF < 0) {
      strikeF = f;
      shotEv = ev;
    }
    if (strikeF >= 0 && f > strikeF + 2) break;
  }
  const out = { i, kind, pressAt, strikeF, shotKind: shotEv?.kind ?? null, vel: null, goal: false, perfect: Boolean(shotEv?.volleyPerfect) };
  if (shotEv) {
    out.vel = [r3(ball.vel.x), r3(ball.vel.y), r3(ball.vel.z)];
    for (let f = 0; f < 240 && engine.phase === 'playing'; f++) {
      inp.applyPacket({ mx: 0, mz: 0, hold: 0, edge: 0 });
      engine.update(DT);
    }
    out.goal = events.some((e) => e.type === 'goal' && e.team === 'red');
  }
  return out;
}

const rows = [];
for (let i = 0; i < TRIALS; i++) rows.push(trial(i));

const volleys = rows.filter((r) => r.shotKind === 'volley');
const perfect = volleys.filter((r) => r.perfect);
const plain = volleys.filter((r) => !r.perfect);
// by how long before the strike he pressed (frames)
const buckets = new Map();
for (const r of volleys) {
  const age = (r.strikeF - r.pressAt) * DT;
  const key = age <= GOLDEN_VOLLEY_TUNING.WINDOW_SEC + 1e-6 ? 'gold (<= 0.18 s)' : age <= 0.36 ? '0.18-0.36 s' : '> 0.36 s';
  const b = buckets.get(key) || { n: 0, g: 0, perfect: 0 };
  b.n++;
  if (r.goal) b.g++;
  if (r.perfect) b.perfect++;
  buckets.set(key, b);
}
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) : '-') + '%';
const goals = (arr) => arr.filter((r) => r.goal).length;
console.log(`root ${ROOT}`);
console.log(
  `trials ${TRIALS}: shots ${rows.filter((r) => r.shotKind).length} (volleys ${volleys.length}), goals ${goals(rows)} ` +
    `(${pct(goals(volleys), volleys.length)} of the volleys)`
);
console.log(
  `  volleyPerfect ${perfect.length}: goals ${goals(perfect)} (${pct(goals(perfect), perfect.length)}); ` +
    `the rest ${plain.length}: goals ${goals(plain)} (${pct(goals(plain), plain.length)})`
);

for (const [k, b] of buckets) console.log(`  press ${k} before the strike: ${b.n} volleys, ${b.g} goals (${pct(b.g, b.n)}), flagged perfect ${b.perfect}`);

// the same trials, the same strikes: everything but the flag must match the other tree's run
const strip = (r) => ({ i: r.i, kind: r.kind, pressAt: r.pressAt, strikeF: r.strikeF, shotKind: r.shotKind, vel: r.vel, goal: r.goal });
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows.map(strip)));
if (compareWith) {
  const other = JSON.parse(readFileSync(compareWith, 'utf8'));
  let diff = 0;
  for (let k = 0; k < Math.max(other.length, rows.length); k++) {
    const a = JSON.stringify(strip(rows[k] || {}));
    const b = JSON.stringify(other[k] || {});
    if (a !== b) {
      if (diff < 5) console.log(`DIFF #${k}\n  this : ${a}\n  other: ${b}`);
      diff++;
    }
  }
  const og = other.filter((r) => r.goal).length;
  console.log(`compared with ${compareWith}: ${diff ? `${diff} trial(s) DIFFER` : 'all trials identical'} (goals here ${goals(rows)}, there ${og})`);
  process.exit(diff ? 1 : 0);
}
