// node scripts/test_vip_boxes.mjs
// ŻYWE LOŻE: the VIP boxes' mood timeline (vipBoxMood.js) and the shader's uniforms (skyboxes.js).
import assert from 'node:assert/strict';
import { buildSkyboxes } from '../src/scene/skyboxes.js';
import { vipBoxMood, vipSlump } from '../src/scene/vipBoxMood.js';
import { goalShowEnvelope } from '../src/scene/lightShow.js';
import { RIVAL_GOAL_SILENCE, SILENCE_RETURN_AT, SILENCE_TOTAL } from '../src/game/rivalGoalSilence.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- calm: no goal yet, the guests follow the stands' excitement ---
assert.deepEqual(vipBoxMood(), { pulse: 0, tension: 0 });
assert.deepEqual(vipBoxMood({ goalT: 1e9, rivalT: 1e9, excite: 0.4 }), { pulse: 0, tension: 0.4 });
assert.equal(vipBoxMood({ excite: 3 }).tension, 1, 'tension clamps to 1');
assert.equal(vipBoxMood({ excite: -2 }).tension, 0, 'excitement never makes the guests slump');

// --- Wisła goal: the pulse is the light show's goal envelope (in and out, gone after it) ---
for (const t of [-1, 0, 0.1, 0.35, 1, 4, 6.5, 7.9, 8, 30]) {
  assert.ok(near(vipBoxMood({ goalT: t }).pulse, goalShowEnvelope(t)), `pulse at ${t}s`);
}
assert.equal(vipBoxMood({ goalT: 0 }).pulse, 0, 'starts from 0, no pop');
assert.equal(vipBoxMood({ goalT: 2 }).pulse, 1, 'full celebration');
assert.ok(vipBoxMood({ goalT: 7.5 }).pulse < 0.3, 'fading at the end');
assert.equal(vipBoxMood({ goalT: 8.1 }).pulse, 0, 'over');
assert.ok(Number.isNaN(goalShowEnvelope(NaN)) === false && goalShowEnvelope(NaN) === 0, 'NaN-safe');

// --- rival goal: the guests slump with the silence in the stands, then come back ---
const { fadeSec } = RIVAL_GOAL_SILENCE;
assert.equal(vipSlump(-0.1), 0);
assert.equal(vipSlump(0), 0);
assert.ok(vipSlump(fadeSec * 0.5) > 0.2 && vipSlump(fadeSec * 0.5) < 0.8, 'sinking in');
assert.equal(vipSlump(fadeSec), 1);
assert.equal(vipSlump(SILENCE_RETURN_AT - 0.01), 1, 'held for the whole silence');
assert.ok(vipSlump((SILENCE_RETURN_AT + SILENCE_TOTAL) / 2) < 1, 'coming back');
assert.equal(vipSlump(SILENCE_TOTAL), 0, 'gone with the silence');
let prev = 0;
for (let t = 0; t <= fadeSec; t += 0.05) {
  assert.ok(vipSlump(t) >= prev - 1e-9, 'monotonic sink');
  prev = vipSlump(t);
}
// the slump wins over excitement while it lasts, excitement returns after
assert.equal(vipBoxMood({ rivalT: 2, excite: 0.9 }).tension, -1);
assert.ok(vipBoxMood({ rivalT: 7.5, excite: 0.9 }).tension < 0);
assert.equal(vipBoxMood({ rivalT: SILENCE_TOTAL + 0.1, excite: 0.9 }).tension, 0.9);
// both goals at once (a Wisła goal right after a rival one): the pulse is independent of the slump
const both = vipBoxMood({ goalT: 2, rivalT: 2 });
assert.equal(both.pulse, 1);
assert.equal(both.tension, -1);

// --- the shader: one shared glass material, the new uniforms with calm defaults, no new meshes ---
for (const side of [-1, 1]) {
  const { main, cutaway, glass } = buildSkyboxes(side);
  assert.ok(glass?.isShaderMaterial, 'glass is the shared shader material');
  const u = glass.uniforms;
  for (const [k, v] of Object.entries({ uTime: 0, uGoalPulse: 0, uTension: 0, uVipDetail: 1 })) {
    assert.ok(u[k], `uniform ${k}`);
    assert.equal(u[k].value, v, `${k} default`);
    assert.ok(new RegExp(`uniform float ${k};`).test(glass.fragmentShader), `${k} declared in the fragment shader`);
  }
  const panes = [...main.children, ...cutaway.children].filter((m) => m.material === glass);
  assert.equal(panes.length, 2, 'both rows draw with the one glass material');
  assert.equal(main.children.length + cutaway.children.length, 5, 'no new draw calls');
}

console.log('VIP box checks passed');
