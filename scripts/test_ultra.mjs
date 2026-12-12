// node scripts/test_ultra.mjs
import assert from 'node:assert/strict';
import { initPerfTier, supportsUltra } from '../src/scene/perfTier.js';
import { PostFX } from '../src/scene/postfx.js';
import { PitchReflection } from '../src/scene/pitchReflection.js';

const gpu = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028E1) Direct3D11, D3D11)';
for (const name of [gpu, 'AMD Radeon RX 6700 XT', 'AMD Radeon RX 9070 XT', 'Intel(R) Arc(TM) A770', 'Apple M3 Max']) {
  assert.equal(supportsUltra(name), true, name);
}
for (const name of ['', 'WebKit WebGL', 'NVIDIA GeForce GTX 1050', 'AMD Radeon 740M Graphics',
  'AMD Radeon RX 6400', 'Apple GPU', 'Adreno (TM) 750', 'SwiftShader']) {
  assert.equal(supportsUltra(name), false, name);
}
assert.equal(supportsUltra(gpu, true), false);

const renderer = { capabilities: { isWebGL2: true }, extensions: { has: () => true } };
const memory = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) },
});
const init = (name, query = '') => {
  globalThis.window = { location: { search: query } };
  initPerfTier({ getParameter: () => name });
  return new PostFX(renderer);
};
for (const [name, query, expected] of [
  [gpu, '?perf=low', 'low'], [gpu, '?perf=high', 'high'], [gpu, '?postfx=off', 'off'],
  ['AMD Radeon 740M Graphics', '', 'low'], ['SwiftShader', '', 'off'], ['WebKit WebGL', '', 'high'],
  ['WebKit WebGL', '?postfx=ultra', 'ultra'],
]) {
  const fx = init(name, query);
  assert.equal(fx.quality, expected);
  fx.dispose();
}

const fx = init(gpu);
assert.equal(fx.quality, 'ultra');
assert.equal(fx.lensActive(), true);
const transitions = [];
fx.onQualityChange = (to, from, meta) => transitions.push([from, to, meta.auto]);
const frames = (n, dt) => { for (let i = 0; i < n; i++) fx._watchPerf(dt); };
frames(600, 1 / 60);
assert.equal(fx.quality, 'ultra');
frames(400, 1 / 45);
assert.deepEqual(transitions, [['ultra', 'high', true]]);
fx.setQuality('ultra');
frames(500, 1 / 25);
assert.equal(fx.quality, 'ultra');
fx.dispose();

const mirror = new PitchReflection(renderer);
for (const [q, dry, wet] of [
  ['high', false, true], ['ultra', true, true], ['high', false, true],
  ['medium', false, true], ['low', false, false], ['off', false, false],
]) {
  mirror.setQuality(q);
  assert.equal(mirror.wanted(0), dry);
  assert.equal(mirror.wanted(1), wet);
  assert.equal(mirror.texture.generateMipmaps, q === 'ultra');
}
mirror.dispose();
console.log('Ultra graphics checks passed');
