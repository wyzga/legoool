// The savings that must not change the picture: the pitch lamps' short glint (scene/softLamps.js), the crutches drawn
// as one mesh (scene/ampFutbol.js). node scripts/test_fps_savers.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';

const ctx = new Proxy({}, {
  get: (t, k) => (k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : k === 'measureText' ? () => ({ width: 10 })
    : /create.*Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}),
  set: () => true,
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };

let n = 0;
const ok = (what, v) => { assert.ok(v, what); n++; console.log('ok  ', what); };

// --- the lamps: this three.js still has the code the patch looks for, and only the spot lights are changed
const { installSoftLamps } = await import('../src/scene/softLamps.js');
const before = THREE.ShaderChunk.lights_fragment_begin;
ok('the lamps\' patch fits this three.js', installSoftLamps());
const after = THREE.ShaderChunk.lights_fragment_begin;
const spot = after.slice(after.indexOf('getSpotLightInfo'), after.indexOf('getDirectionalLightInfo'));
ok('the pitch lamps have the short glint', spot.includes('lampGlint') && !before.includes('lampGlint'));
ok('the main lamp is as it was', after.slice(after.indexOf('getDirectionalLightInfo')) === before.slice(before.indexOf('getDirectionalLightInfo')));

// the short formula against three.js' own (GGX, Smith, Schlick), over the angles of the match cameras
const glint = (short, rough, nl, nv, nh, lh) => {
  const a = rough * rough;
  const d = nh * nh * (a * a - 1) + 1;
  if (short) return (a * a) / ((d + 1e-5) ** 2 * Math.max(0.1, lh * lh) * (a * 4 + 2)) / Math.PI * 0.04;
  const D = (a * a) / (d * d) / Math.PI;
  const V = 0.5 / (nl * Math.sqrt(a * a + (1 - a * a) * nv * nv) + nv * Math.sqrt(a * a + (1 - a * a) * nl * nl));
  return D * V * (0.04 + 0.96 * 2 ** ((-5.55473 * lh - 6.98316) * lh));
};
let worst = 0;
let sum = 0;
let angles = 0;
for (let el = 20; el <= 70; el += 5) {
  for (let turn = 0; turn <= 180; turn += 15) {
    const N = new THREE.Vector3(0, 1, 0);
    const L = new THREE.Vector3(0.5, 0.87, 0).normalize();
    const e = (el * Math.PI) / 180;
    const t = (turn * Math.PI) / 180;
    const V = new THREE.Vector3(Math.cos(e) * Math.cos(t), Math.sin(e), Math.cos(e) * Math.sin(t));
    const H = L.clone().add(V).normalize();
    const args = [0.55, N.dot(L), N.dot(V), N.dot(H), L.dot(H)];
    // (next to the plastic's own colour, about 0.25 of the light over pi)
    const off = Math.abs(glint(true, ...args) - glint(false, ...args)) / (0.25 / Math.PI);
    worst = Math.max(worst, off);
    sum += off;
    angles++;
  }
}
ok(`the short glint is close: ${((sum / angles) * 100).toFixed(1)}% of the turf's own light off on average, ${(worst * 100).toFixed(1)}% at the worst angle`, sum / angles < 0.05 && worst < 0.2);

// --- the crutches
const { createAmpFigure } = await import('../src/scene/ampFutbol.js');
const man = createAmpFigure({ role: 'player', side: 'R', crutch: { lower: '#c8102e' } });
man.frame((await import('../src/scene/ampAnims.js')).AMP_CLIPS.run.sample(0.1));
man.group.updateMatrixWorld(true);
const drawn = [];
man.group.traverse((o) => { if (o.isMesh && /Crutch/.test(`${o.name} ${o.parent?.name}`)) drawn.push(o); });
ok('both crutches are one mesh', drawn.length === 1 && drawn[0].isSkinnedMesh && drawn[0].skeleton.bones.length === 10);
const m = drawn[0];
m.skeleton.update();
const v = new THREE.Vector3();
const low = [Infinity, Infinity];
const tall = [-Infinity, -Infinity];
for (let i = 0; i < m.geometry.attributes.position.count; i++) {
  const bone = m.geometry.attributes.skinIndex.getX(i);
  v.fromBufferAttribute(m.geometry.attributes.position, i);
  m.applyBoneTransform(i, v);
  const side = bone < 5 ? 0 : 1;
  low[side] = Math.min(low[side], v.y);
  tall[side] = Math.max(tall[side], v.y);
}
ok(`each reaches from the grass to the forearm (${low.map((y) => y.toFixed(2))} .. ${tall.map((y) => y.toFixed(2))})`, low.every((y) => y > -0.1 && y < 0.6) && tall.every((y, i) => y - low[i] > 0.6));
const other = createAmpFigure({ role: 'player', side: 'L', crutch: { lower: '#c8102e' } });
let mate = null;
other.group.traverse((o) => { if (o.name === 'Crutches') mate = o; });
ok('men of one team share the geometry and the material', mate.geometry === m.geometry && mate.material === m.material);
const keeper = createAmpFigure({ role: 'keeper' });
let none = true;
keeper.group.traverse((o) => { if (o.name === 'Crutches') none = false; });
ok('a keeper has none', none);
console.log(`${n} checks ok`);
