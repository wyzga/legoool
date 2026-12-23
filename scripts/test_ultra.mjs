// node scripts/test_ultra.mjs
import assert from 'node:assert/strict';
import { initPerfTier, supportsUltra, supportsUltra2, ultra2Brand } from '../src/scene/perfTier.js';
import { PostFX, LENS_TUNING, ULTRA2_LENS } from '../src/scene/postfx.js';
import { PitchReflection } from '../src/scene/pitchReflection.js';
import { UltraMatch } from '../src/scene/ultra2.js';
import { bakeStands, STAND_DEPTH } from '../src/scene/standDepth.js';
import { STAND_BAKE } from '../src/scene/sectorLamps.js';
import { generateSeatPlacements } from '../src/scene/crowd.js';
import { Color, Group, Object3D, PointLight, Scene, Vector2, Vector4 } from 'three';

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

// Ultra 2.0 is a manual choice tied to the adapter actually drawing the match.
const profile = (name, query = '') => {
  globalThis.window = { location: { search: query } };
  const gl = { getParameter: () => name, getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 123 }) };
  initPerfTier(gl);
  return new PostFX({ ...renderer, getContext: () => gl });
};
assert.equal(supportsUltra2('NVIDIA RTX A4000'), true);
assert.equal(supportsUltra2('NVIDIA Quadro RTX 6000'), true);
assert.equal(ultra2Brand(gpu), 'RTX');
// Strong Radeons (about an RTX 2060 and up) get it too, as the browsers name them (Windows, Linux, Mac)
for (const name of [
  'ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon(TM) RX 7900 XTX Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 9070 XT (0x00007550) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'AMD Radeon RX 6600', 'AMD Radeon RX 5700 XT', 'AMD Radeon RX 6800M', 'AMD Radeon RX 7600S',
  'AMD Radeon RX 6950 XT', 'AMD Radeon RX 9060 XT', 'AMD Radeon VII', 'AMD Radeon PRO W7800',
  'AMD Radeon Pro W6800X', 'AMD Radeon RX 6700 XT (radeonsi, navi22, LLVM 17.0.6, DRM 3.54)',
  'ANGLE (AMD, ANGLE Metal Renderer: AMD Radeon Pro W6800X, Unspecified Version)']) {
  assert.equal(ultra2Brand(name), 'Radeon', name);
}
// ... but not the weaker ones, integrated Radeons, nor the Radeon Pro 5000 series in Macs
for (const name of ['AMD Radeon RX 6500 XT', 'AMD Radeon RX 6400', 'AMD Radeon RX 6550M', 'AMD Radeon RX 5600 XT',
  'AMD Radeon RX 5500M', 'AMD Radeon RX 7500', 'AMD Radeon RX 580', 'AMD Radeon RX 590', 'AMD Radeon RX Vega 64',
  'AMD Radeon(TM) Graphics', 'AMD Radeon 780M Graphics', 'AMD Radeon(TM) 8060S Graphics', 'AMD Radeon Pro 5500M',
  'AMD Radeon PRO W5700', 'AMD Radeon PRO W6400', 'Radeon R9 200 Series', 'AMD Radeon RX 66000',
  'SwiftShader AMD Radeon RX 7900 XT', 'VMware SVGA AMD Radeon RX 7900 XT']) {
  assert.equal(supportsUltra2(name), false, name);
}
memory.clear();
const rtx = profile(gpu);
assert.equal(rtx.ultra2, false);
assert.equal(rtx.canUltra2, true);
let changes = 0;
rtx.onQualityChange = () => changes++;
assert.equal(rtx.setUltra2(true), true);
assert.equal(rtx.autoQuality, false);
assert.equal(rtx.quality, 'ultra');
assert.equal(rtx.getStatus().quality, 'ultra2');
assert.equal(changes, 1);
const stored = profile(gpu);
assert.equal(stored.ultra2, true);
stored.dispose();
{
  const radeon = profile('ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)');
  assert.equal(radeon.canUltra2, true);
  assert.equal(radeon.ultra2Brand, 'Radeon');
  assert.equal(radeon.ultra2, true, 'the stored choice');
  assert.equal(radeon.getStatus().quality, 'ultra2');
  radeon.dispose();
  assert.equal(rtx.ultra2Brand, 'RTX');
}
// Ultra 2.0's anamorphic lens, pushed hard: streaks far brighter (in play too), longer and bluer, the drawn
// streak through each lamp brighter, more glare, a narrower oval bokeh, more of the frame as a light source
{
  const cam = { aspect: 16 / 9 };
  rtx.cinematic = 0;
  const play2 = rtx._computeAmounts(cam, 1 / 60, true);
  rtx.ultra2 = false;
  const play1 = rtx._computeAmounts(cam, 1 / 60, true);
  rtx.ultra2 = true;
  assert.ok(play2.streakAmt >= play1.streakAmt * 4, `streak in play ${play2.streakAmt} vs ${play1.streakAmt}`);
  assert.ok(play2.streak >= play1.streak * 2 && play2.veil > play1.veil, 'brighter drawn streak, more glare');
  // a flare by the line must not draw a white bar over the match: a low ceiling in play, none to speak of in
  // replays; the other tiers have none
  rtx.cinematic = 1;
  const film2 = rtx._computeAmounts(cam, 1 / 60, true);
  rtx.cinematic = 0;
  assert.ok(play2.streakMax > 0 && play2.streakMax <= 0.35, `ceiling in play ${play2.streakMax}`);
  assert.ok(film2.streakMax >= 10 * play2.streakMax, `in a replay ${film2.streakMax}`);
  assert.equal(play1.streakMax, 0);
  // the finer depth of field, Ultra's too
  assert.ok(rtx.mat.dof2Prep && rtx.mat.dof2Blur && rtx.mat.dof2Composite);
  assert.ok(ULTRA2_LENS.STREAK_LEVELS > LENS_TUNING.STREAK_LEVELS && ULTRA2_LENS.STREAK_STRETCH > LENS_TUNING.STREAK_STRETCH, 'longer streaks');
  assert.ok(ULTRA2_LENS.STREAK_TINT_MIX > LENS_TUNING.STREAK_TINT_MIX && ULTRA2_LENS.BOKEH_SQUEEZE < LENS_TUNING.BOKEH_SQUEEZE, 'bluer, a narrower oval');
  assert.ok(ULTRA2_LENS.THRESHOLD < LENS_TUNING.THRESHOLD && ULTRA2_LENS.THRESHOLD >= 1.5, 'more light sources (the towers too)');
}
for (const name of ['', 'WebKit WebGL', 'NVIDIA GeForce GTX 1080 Ti', 'Apple M3 Max',
  'AMD Radeon RX 6500 XT', 'Intel Arc A770', 'RTX', 'SwiftShader NVIDIA RTX 4050']) {
  assert.equal(supportsUltra2(name), false, name);
  for (const query of ['', '?postfx=ultra2&perf=high']) {
    const other = profile(name, query);
    assert.equal(other.canUltra2, false, name);
    assert.equal(Boolean(other.mat.dof2Blur), other.quality === 'ultra', name); // (the finer blur: Ultra too)
    assert.equal(other.ultra2, false, name);
    assert.equal(other.setUltra2(true), false, name);
    other.setQuality('ultra2');
    assert.equal(other.ultra2, false, name);
    other.dispose();
  }
}
for (const query of ['?postfx=ultra', '?postfx=auto', '?perf=low', '?postfx=off']) {
  const regular = profile(gpu, query);
  assert.equal(regular.ultra2, false);
  regular.dispose();
}
initPerfTier({ getParameter: () => gpu });
assert.equal(rtx.setUltra2(false), false);
assert.equal(changes, 2);
assert.equal(rtx.autoQuality, true);
rtx.dispose();
const reset = profile(gpu);
assert.equal(reset.ultra2, false);
reset.dispose();

// Match effects only touch the visual scene. Include a switch to an old ground and teardown mid-impact.
const waves = Array.from({ length: 8 }, () => new Vector4());
const goal = { side: 1, group: new Group(), setThickNet(on) { this.thick = on; } };
// a player with his left boot on the turf and the right one swung high
const boots = { ankleL: new Object3D(), ankleR: new Object3D() };
boots.ankleL.position.set(1.8, 0.25, 0);
boots.ankleR.position.set(2.2, 1.4, 0);
const accent = new PointLight(0xffbb33, 38);
const scene = new Scene();
const world = {
  scene, playerById: new Map([['red_1', { root: { visible: true }, nodes: boots }]]), ballVisual: {}, dayLight: { lampK: 1 },
  postfx: { ultraLook: new Vector4(), pulse() {} },
  stadium: {
    venue: 'stadium', crowd: {}, goals: [goal], accentLights: [null, null, accent],
    pitchUniforms: { uBpFilter: { value: 0 }, uBpMud: { value: 0 } },
  },
  stadiumProbe: { uniforms: { uAbsLight: { value: new Vector2() }, uBoardColor: { value: new Color() } } },
  weather: { rainfall: 1, pitchU: { uWxBoard: { value: new Color(0, 0, 0) }, uWxWaves: { value: waves }, uWxWet: { value: 1 } } },
  pyro: {
    flares: { s: 1, list: [{ x: -18, y: 1, z: 23 }], t: 1 },
    smokeMat: { uniforms: { uFlareLight: { value: new Vector4() } } },
  },
};
const match = new UltraMatch(world);
const state = {
  players: [{ id: 'red_1', pos: { x: 2, z: 0 } }],
  ball: { pos: { x: 3, y: 0.44, z: 1 }, vel: { x: 10, z: 0 } },
};
match.update(state, 0.016);
assert.equal(match.shadows.count, 4);
assert.equal(match.contacts.count, 1, 'a dark patch under the boot on the turf, none under the raised one');
assert.equal(goal.thick, true);
// what costs more stays in Ultra 2.0: people by the line, chairs, lightning (switched without a rebuild)
{
  const calls = [];
  const shadows = match.shadows;
  assert.equal(match.full, false);
  match.stormIn = 0;
  match.update(state, 0.016);
  assert.equal(match.lightning, 0, 'no lightning on Ultra');
  match.kit = {};
  match.stands = { setChairs: (on) => calls.push(on), update() {}, dispose() {} };
  match.crew = { update() {}, dispose: () => calls.push('crew gone') };
  match.setFull(true);
  match.stormIn = 0;
  match.update(state, 0.016);
  assert.equal(match.lightning, 1, 'lightning on Ultra 2.0');
  match.setFull(false);
  assert.deepEqual(calls, [true, false, 'crew gone']);
  assert.equal(match.crew, null);
  assert.equal(match.shadows, shadows);
  match.lightning = 0;
  match.stands = match.kit = null;
}
assert.equal(match.modern.visible, true);
assert.ok(waves[0].w > 0);
assert.equal(match.lightFlare(), true);
assert.ok(accent.intensity > 38);
match.restoreLight();
assert.equal(accent.intensity, 38);
assert.equal(accent.position.length(), 0);
world.stadium.venue = 'park1932';
match.woodwork({ x: 30, z: 3 });
match.update(state, 0.016);
assert.equal(match.modern.visible, false);
assert.equal(match.shadows.count, 0);
assert.equal(match.lightFlare(), false);
assert.ok(goal.group.position.length() > 0);
match.dispose();
assert.equal(goal.group.position.length(), 0);
assert.equal(scene.children.length, 0);
assert.equal(world.ballVisual.ultra2, false);
assert.equal(goal.thick, false);
assert.equal(world.postfx.ultraLook.x, 0);
assert.ok(waves.every(v => v.w === 0));

// The stands seen from above (standDepth.js): a shade behind each fan, the height of the step round him
{
  const { HALF_X, HALF_Z, TEXELS, MAX_Y } = STAND_BAKE;
  const W = 2 * HALF_X * TEXELS;
  const at = (d, x, z) => {
    const k = (Math.floor((z + HALF_Z) * TEXELS) * W + Math.floor((x + HALF_X) * TEXELS)) * 2;
    return { shade: d[k] / 255, y: (d[k + 1] / 255) * MAX_Y };
  };
  const fan = { x: 5, y: 2.1, z: -27, yaw: 0 }; // north stand, looks at the pitch (+z)
  const empty = { x: 9, y: 2.1, z: -27, yaw: 0 };
  const d = bakeStands([fan, empty], [fan]);
  assert.equal(d.length, W * 2 * HALF_Z * TEXELS * 2);
  assert.ok(at(d, 5, -27.3).shade > 0.5 && at(d, 5, -27.3).shade <= STAND_DEPTH.SHADE + 0.01);
  assert.ok(at(d, 5, -27.8).shade > at(d, 5, -26.2).shade + 0.1, 'it falls away from the pitch');
  assert.equal(at(d, 9, -27.2).shade, 0, 'an empty seat throws none');
  for (const s of [fan, empty]) assert.ok(Math.abs(at(d, s.x + 0.3, s.z).y - 2.1) < 0.05);
  assert.equal(at(d, 0, 0).shade + at(d, 0, 0).y, 0, 'nothing on the pitch');

  // a chair at every place of the four straight stands, none in the stairways, and the fans as before
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seats = generateSeatPlacements(rnd, { hairKeys: ['a', 'b'], faceCount: 4 }, { density: 'high' });
  assert.ok(seats.places.length > 1500 && seats.places.length < 2000, `${seats.places.length} chairs`);
  assert.ok(seats.places.every((p) => Math.abs(p.x) < 34 ? Math.abs(p.x) > 0.8 : Math.abs(Math.abs(p.z) - 10.5) > 0.8));
}
console.log('Ultra graphics checks passed');
