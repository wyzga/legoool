// Leaving the app mid-match (scene/canvasKeep.js): the system takes the GPU away, WebGL comes back by itself,
// but GPU-backed 2D canvases come back empty and every texture painted on them uploads black (black figures).
// Off-screen 2D canvases ask for a CPU-backed context (willReadFrequently) so nothing outside the page can
// wipe them; the canvases that copy the 3D picture every frame keep the GPU; after the context comes back
// the GPU-only pictures (stadium reflection, flat fans' atlas) are painted again.
// Run: node scripts/test_canvas_keep.mjs
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`  OK  ${msg}`);
  else {
    fails++;
    console.log(`  FAIL ${msg}`);
  }
};

// a stand-in canvas prototype: getContext records the options it was asked with
class FakeCanvas {
  constructor(connected = false) {
    this.isConnected = connected;
  }
  getContext(type, options) {
    this.asked = { type, options };
    return { type, options };
  }
}
globalThis.HTMLCanvasElement = FakeCanvas; // (canvasKeep.js installs itself on import)
const { installCanvasKeep } = await import('../src/scene/canvasKeep.js');

console.log('context options');
ok(installCanvasKeep(FakeCanvas.prototype) === false, 'installed once on import (a second install is a no-op)');
let c = new FakeCanvas();
c.getContext('2d');
ok(c.asked.options?.willReadFrequently === true, 'off-screen 2D canvas (every texture canvas): CPU-backed');
c = new FakeCanvas();
c.getContext('2d', { alpha: false });
ok(c.asked.options?.willReadFrequently === true && c.asked.options.alpha === false, 'its own options are kept');
c = new FakeCanvas();
c.getContext('2d', { alpha: false, willReadFrequently: false });
ok(c.asked.options.willReadFrequently === false, 'a canvas that names willReadFrequently keeps its choice');
c = new FakeCanvas(true);
c.getContext('2d');
ok(c.asked.options === undefined, 'a canvas already in the page: untouched');
c = new FakeCanvas();
c.getContext('webgl2', { antialias: true });
ok(c.asked.options.willReadFrequently === undefined, 'WebGL contexts: untouched');
const opts = { alpha: true };
new FakeCanvas().getContext('2d', opts);
ok(!('willReadFrequently' in opts), "the caller's options object is not changed");

console.log('wiring');
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const main = src('main.js');
const imports = [...main.matchAll(/^import .*$/gm)].map((m) => m[0]);
ok(imports.findIndex((l) => l.includes("'./scene/canvasKeep.js'")) === 1, 'main.js: installed right after debugGate, before any module that makes a canvas');
ok(/_cv\.getContext\('2d', \{ alpha: false, willReadFrequently: false \}\)/.test(src('game/goalClips.js')), 'goal clips (the 3D picture every frame) stay on the GPU');
ok(/cv\.getContext\('2d', \{ alpha: false, willReadFrequently: false \}\)/.test(src('game/highlightReel.js')), 'highlight reel stays on the GPU');
ok(/this\.ctx = c\.getContext\('2d', \{ willReadFrequently: false \}\)/.test(src('ui/liveMinifig.js')), 'live minifig tiles stay on the GPU');
const world = src('scene/world.js');
ok(/addEventListener\('webglcontextrestored', this\._onGlRestored\)/.test(world) && /removeEventListener\('webglcontextrestored', this\._onGlRestored\)/.test(world), 'world: listens for the context coming back (and stops on dispose)');
ok(/stadiumProbe\.key = null/.test(world) && /flatFans\?\.rebake\(this\.renderer\)/.test(world), 'world: stadium reflection captured again, flat fans baked again');

console.log('flat fans rebake');
const { FlatFans } = await import('../src/scene/flatFans.js');
const ff = Object.create(FlatFans.prototype);
let disposed = 0;
const oldTarget = { texture: { id: 'old' }, dispose: () => disposed++ };
const newTarget = { texture: { id: 'new' }, dispose: () => {} };
ff.target = oldTarget;
ff.material = { map: oldTarget.texture, needsUpdate: false };
ff.bake = function () {
  this.target = newTarget;
  return true;
};
ok(ff.rebake({}) === true && ff.material.map === newTarget.texture && disposed === 1, 'the new atlas goes on the quads, the old one is freed');
ff.bake = () => false;
ff.target = oldTarget;
ff.material.map = oldTarget.texture;
ok(ff.rebake({}) === false && ff.material.map === oldTarget.texture && disposed === 1, 'a failed bake leaves things as they were');
const empty = Object.create(FlatFans.prototype);
empty.target = null;
empty.material = null;
ok(empty.rebake({}) === false, 'nothing baked yet: nothing to do');

console.log(fails ? `\n${fails} FAILED` : '\nALL OK');
process.exit(fails ? 1 : 0);
