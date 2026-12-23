// The scene's own matrix walk (scene/fastMatrices.js) against three.js's: the same world matrices for everything that is
// drawn, whatever happens between two frames - objects moved, turned, hidden and shown again, hung on another parent, taken out and
// put back, a matrix written by hand, one object asked for its place out of turn, skinned meshes and cameras.
//
//   node scripts/test_fast_matrices.mjs
import * as THREE from 'three';
import { installFastMatrices } from '../src/scene/fastMatrices.js';

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (a) => a[Math.floor(rnd() * a.length)];

/** Two equal trees; every change is made to both. */
function build() {
  const make = (i) => {
    const o = i % 23 === 0 ? new THREE.PerspectiveCamera() : i % 17 === 0 ? new THREE.SkinnedMesh(new THREE.BufferGeometry()) : i % 5 === 0 ? new THREE.Mesh() : new THREE.Group();
    if (i % 19 === 0) o.matrixAutoUpdate = false;
    return o;
  };
  const a = [new THREE.Scene()];
  const b = [new THREE.Scene()];
  for (let i = 1; i < 400; i++) {
    const p = Math.floor(rnd() * i);
    for (const l of [a, b]) l.push(l[p].add(make(i)) && l[p].children.at(-1));
  }
  return [a, b];
}

const [mine, theirs] = build();
installFastMatrices(mine[0]);
const both = (i, fn) => {
  fn(mine[i], mine);
  fn(theirs[i], theirs);
};
const shown = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};
const under = (o, top) => {
  for (let p = o; p; p = p.parent) if (p === top) return true;
  return false;
};
let worst = 0;
let compared = 0;
const compare = () => {
  mine.forEach((o, i) => {
    if (!shown(o) || !under(o, mine[0])) return;
    compared++;
    const keys = o.isCamera ? ['matrixWorld', 'matrixWorldInverse'] : o.isSkinnedMesh ? ['matrixWorld', 'bindMatrixInverse'] : ['matrixWorld'];
    for (const k of keys) for (let e = 0; e < 16; e++) worst = Math.max(worst, Math.abs(o[k].elements[e] - theirs[i][k].elements[e]));
  });
};

const out = []; // taken out of the scene for a while: [index, parent index]
for (let f = 0; f < 600; f++) {
  for (let n = Math.floor(rnd() * 12); n > 0; n--) {
    const i = 1 + Math.floor(rnd() * (mine.length - 1));
    const v = [rnd() * 4 - 2, rnd() * 4 - 2, rnd() * 4 - 2];
    const what = pick(['move', 'move', 'turn', 'scale', 'hide', 'show', 'show', 'hand', 'ask', 'parent', 'out', 'back']);
    if (what === 'move') both(i, (o) => o.position.set(...v));
    else if (what === 'turn') both(i, (o) => o.rotation.set(...v));
    else if (what === 'scale') both(i, (o) => o.scale.setScalar(1 + v[0] * 0.1));
    else if (what === 'hide') both(i, (o) => (o.visible = false));
    else if (what === 'show') both(i, (o) => (o.visible = true));
    else if (what === 'hand') both(i, (o) => { if (!o.matrixAutoUpdate) { o.matrix.makeTranslation(...v); o.matrixWorldNeedsUpdate = true; } });
    else if (what === 'ask') {
      const at = [new THREE.Vector3(), new THREE.Vector3()];
      mine[i].getWorldPosition(at[0]);
      theirs[i].getWorldPosition(at[1]);
      worst = Math.max(worst, at[0].distanceTo(at[1]));
    } else if (what === 'parent') {
      const to = Math.floor(rnd() * mine.length);
      if (mine[i].parent && !under(mine[to], mine[i])) both(i, (o, l) => l[to].add(o));
    } else if (what === 'out' && mine[i].parent) {
      out.push([i, mine.indexOf(mine[i].parent)]);
      both(i, (o) => o.removeFromParent());
    } else if (what === 'back' && out.length) {
      const [k, to] = out.shift();
      if (!mine[k].parent && !under(mine[to], mine[k])) both(k, (o, l) => l[to].add(o));
    }
  }
  mine[0].updateMatrixWorld();
  // (three.js itself keeps an old world matrix for a still object put under another parent; a drawn frame should not)
  theirs[0].updateMatrixWorld(true);
  compare();
}
ok(compared > 20000, `${compared} matrices compared over 600 frames of changes`);
ok(worst < 1e-9, `the same as three.js's (worst difference ${worst.toExponential(1)})`);

// nothing moved: nothing is worked out
let composed = 0;
const compose = THREE.Matrix4.prototype.compose;
THREE.Matrix4.prototype.compose = function (...a) {
  composed++;
  return compose.apply(this, a);
};
mine[0].updateMatrixWorld();
ok(composed === 0, 'a still scene composes no matrix');
const still = mine.find((o, i) => i > 0 && o.matrixAutoUpdate && !o.isCamera && !o.isSkinnedMesh && !o.children.length && shown(o) && under(o, mine[0]));
still.position.x += 1;
mine[0].updateMatrixWorld();
ok(composed === 1, 'one object moved: one matrix');
THREE.Matrix4.prototype.compose = compose;

console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
