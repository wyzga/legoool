// node scripts/test_crowd_packed.mjs
// GĘSTE TRYBUNY: on strong cards (the ones that get Ultra or Ultra 2.0) the stands are packed (nearly every seat taken,
// fans standing in the stairways, the Młyn crammed, more 3D figures on the old grounds) and the fans livelier (LIVELY).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initPerfTier } from '../src/scene/perfTier.js';
import { LIVELY, PACKED, StadiumCrowd, detectCrowdDensity, generateSeatPlacements } from '../src/scene/crowd.js';
import { reymonta1998Seats } from '../src/scene/reymonta1998.js';
import { oldReymontaSeats } from '../src/scene/oldReymonta.js';

const rng = (seed = 1906) => {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};
const kitInfo = { hairKeys: ['short', 'long'], faceCount: 16 };

// 1. Who gets the packed stands
const env = (search = '', coarse = false) => {
  globalThis.window = { location: { search }, matchMedia: () => ({ matches: coarse }), screen: { width: 390, height: 844 } };
};
const gpu = (name) => initPerfTier({ getParameter: () => name, getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }) });
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028E1) Direct3D11, D3D11)';
for (const [name, search, coarse, want] of [
  [RTX, '', false, 'packed'],
  ['ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)', '', false, 'packed'],
  ['Apple M3 Max', '', false, 'packed'],
  ['NVIDIA GeForce GTX 1050', '', false, 'high'],
  ['AMD Radeon RX 6500 XT', '', false, 'high'],
  ['AMD Radeon 780M Graphics', '', false, 'low'],
  [RTX, '?crowd=high', false, 'high'],
  [RTX, '?postfx=high', false, 'high'],
  [RTX, '?postfx=ultra', false, 'packed'],
  ['NVIDIA GeForce GTX 1050', '?crowd=packed', false, 'packed'],
  [RTX, '', true, 'low'], // (a touch screen the size of a phone: never packed)
]) {
  env(search, coarse);
  gpu(name);
  assert.equal(detectCrowdDensity(), want, `${name} ${search}`);
}
delete globalThis.window;

// 2. The places: the usual stands as they were, the packed ones fuller, nobody inside anybody
const low = generateSeatPlacements(rng(), kitInfo, { density: 'low' });
const high = generateSeatPlacements(rng(), kitInfo, { density: 'high' });
const packed = generateSeatPlacements(rng(), kitInfo, { density: 'packed' });
assert.equal(low.length, 1231, 'low as before (less the deck of the fans in wheelchairs, plus the four of them, less the row in the balcony of stand A)');
assert.equal(high.length, 1902, 'high as before');
assert.ok(packed.length >= high.length + 100, `packed ${packed.length} vs high ${high.length}`);
assert.equal(packed.fills.length, 0, 'no flat fans: every place a 3D fan');
// stand A, upper tier: nobody in the white balcony that is built over the 6th row
for (const list of [low, low.fills, high, packed, high.places]) assert.ok(!list.some((s) => s.z < -41.8 && Math.abs(s.x) < 31.2 && s.y > 16 && s.y < 16.6), 'somebody sits in the balcony');
const standing = (list) => list.filter((s) => s.standing).length;
assert.ok(standing(packed) >= standing(high) + 40, 'fans on their feet in the stairways and the Młyn');
assert.ok(PACKED.EMPTY < 1, 'fewer empty seats');
// corner D, upper tier: the bald, clean-shaven fan in a red shirt, on every density, alone on his seat
for (const list of [low, high, packed]) {
  const bald = list.filter((s) => s.bald);
  assert.equal(bald.length, 1, 'one bald fan');
  const [b] = bald;
  assert.ok(b.x > 32 && b.z > 33 && b.y > 9 && b.upperSide === 1, 'corner D, upper tier');
  assert.ok(b.look.headgear === 'none' && b.look.outfit === 0 && !b.look.hasNeckScarf && !b.look.hasRaisedScarf, 'bald, red shirt');
  assert.ok([...list, ...list.fills].every((s) => s === b || Math.hypot(s.x - b.x, s.y - b.y, s.z - b.z) > 1), 'nobody else on his seat');
}
let closest = Infinity;
for (let i = 0; i < packed.length; i++) {
  for (let j = i + 1; j < packed.length; j++) {
    const a = packed[i];
    const b = packed[j];
    if (Math.abs(a.y - b.y) > 0.5) continue;
    closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  }
}
assert.ok(closest >= 0.5, `two fans ${closest.toFixed(2)} apart`);

// the old grounds: about the same places, more of them 3D figures
for (const [label, make] of [
  ['1998', (density) => reymonta1998Seats(kitInfo, { density, year: 1998, createLook: StadiumCrowd.createLook })],
  ['1979', (density) => oldReymontaSeats(kitInfo, { density })],
]) {
  const h = make('high');
  const p = make('packed');
  const [tp, th] = [p.length + p.fills.length, h.length + h.fills.length];
  assert.ok(Math.abs(tp - th) < th * 0.03, `${label}: about the same places (${tp} / ${th})`);
  const share = p.length / (p.length + p.fills.length);
  assert.ok(share > 0.6 && p.length > h.length * 1.5, `${label}: 3D share ${share.toFixed(2)}`);
}

// 3. The lively fans (a crowd built on a stand-in kit: boxes for the parts)
const ctx = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const box = new THREE.BoxGeometry(0.5, 0.5, 0.5);
const kit = {
  ...kitInfo,
  shoulderY: 0.827,
  lift: 0.42,
  parts: { raisedScarf: { pivotY: 0.827 }, legL: { pivotY: 0.4 }, legR: { pivotY: 0.4 } },
  hasPart: (look, key) => ['torso', 'arms', 'head', 'legsSeated', 'hips', 'legL', 'legR'].includes(key) || (key === 'raisedScarf' && look.hasRaisedScarf),
  makeMesh: (key, looks) => (looks.length ? new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), looks.length) : null),
};
const build = (density) => {
  const c = new StadiumCrowd({ density, seats: (k, opts) => generateSeatPlacements(rng(), k, opts) });
  c.initWithKit(new THREE.Group(), kit);
  return c;
};
const step = (c, sec, dt = 1 / 30) => {
  for (let t = 0; t < sec; t += dt) {
    c.update(dt);
    c.prepareRender(null);
  }
};
const seated = (c) => {
  const b = c.buckets[0];
  const idx = [];
  for (let i = 0; i < b.count; i++) if (!b.seats[i].standing) idx.push(i);
  return idx;
};
const upShare = (c) => {
  const b = c.buckets[0];
  const idx = seated(c);
  return idx.filter((i) => b.fanStand[i] > 0).length / idx.length;
};

const calm = build('high');
assert.equal(calm.lively, false);
calm.nextWaveIn = 1e9;
step(calm, 8);
assert.equal(upShare(calm), 0, 'the usual stands: nobody gets up in play');

const live = build('packed');
assert.equal(live.lively, true);
live.nextWaveIn = 1e9;
const b = live.buckets[0];
const seatedIdx = seated(live);
const everUp = new Set();
const shares = [];
let raisedArms = 0;
let samples = 0;
for (let k = 0; k < 120; k++) {
  step(live, 0.5);
  shares.push(upShare(live));
  for (const i of seatedIdx) if (b.fanStand[i] > 0) everUp.add(i);
  for (let i = 0; i < b.count; i++) if (!b.seats[i].hasRaisedScarf && !b.seats[i].flagHolder && b.fanArmRotX[i] < -1) raisedArms++;
  samples += b.count;
}
const mean = shares.reduce((a, v) => a + v, 0) / shares.length;
assert.ok(mean > 0.01 && mean < 0.12, `in play ${(mean * 100).toFixed(1)}% of the seated fans up at a time`);
assert.ok(everUp.size > seatedIdx.length * 0.25, `${everUp.size} of ${seatedIdx.length} seated fans got up within a minute`);
assert.ok(raisedArms / samples > 0.08, `clapping / fists / hands on heads: ${((raisedArms / samples) * 100).toFixed(1)}%`);
// the standing legs drawn for exactly the fans on their feet
{
  const legs = b.meshes.anthemLegL;
  const up = seatedIdx.filter((i) => b.fanStand[i] > 0).length;
  assert.equal(legs.nNear + legs.nFar, up, 'standing legs for the fans up');
  assert.equal(b.meshes.legsSeated.nNear + b.meshes.legsSeated.nFar, seatedIdx.length - up, 'seated legs for the rest');
}

// they follow the ball: the North stand (facing +z) turns towards it
const north = [];
for (let i = 0; i < b.count; i++) if (b.seats[i].z < -24 && b.seats[i].z > -33 && !b.seats[i].flagHolder) north.push(i);
const meanSin = () => north.reduce((a, i) => a + b.fanSin[i], 0) / north.length;
live.watch = { x: 28, z: 0 };
step(live, 3);
const right = meanSin();
live.watch = { x: -28, z: 0 };
step(live, 3);
const left = meanSin();
assert.ok(right > 0.15 && left < -0.15, `turned to the ball: ${right.toFixed(2)} / ${left.toFixed(2)}`);
live.watch = null;
step(live, 4);
assert.ok(Math.abs(meanSin()) < 0.08, 'no ball: facing the pitch again');

// a goal: everybody up, but not all at the same moment
live.triggerGoal();
step(live, 0.12);
const early = upShare(live);
step(live, 0.9);
const later = upShare(live);
assert.ok(early < 0.7 && later > 0.95, `goal: ${(early * 100).toFixed(0)}% up at once, ${(later * 100).toFixed(0)}% a second later`);
step(live, LIVELY.LAG_MAX + 5);
assert.ok(upShare(live) < 0.15, 'and back down');

// the wave: up in its crest only
live.waveTimer = 13;
const waveShares = [];
for (let k = 0; k < 24; k++) {
  step(live, 0.5);
  waveShares.push(upShare(live));
}
assert.ok(Math.max(...waveShares) < 0.35 && Math.max(...waveShares) > 0.08, `wave: at most ${(Math.max(...waveShares) * 100).toFixed(0)}% up`);

live.dispose();
calm.dispose();
delete globalThis.document;
console.log('Packed stands checks passed');
