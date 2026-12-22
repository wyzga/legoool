// node scripts/test_raised_scarf.mjs
// SZALIK W GÓRZE: a fan's raised scarf never cuts through him (head, hair, cap, hood), whatever the arms do; its ends
// stay in his hands and his eyes stay visible. Checked triangle by triangle on the near and the far figures.
import * as THREE from 'three';
import { FAN_RIG, SCARF_HOLD, buildKlocuchFanParts } from '../src/scene/klocuchFan.js';

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const SEAT_LIFT = FAN_RIG.shoulderY;

/** The part's triangles about the shoulder axle, turned by rx, stretched by sy along itself. */
function tris(part, rx = 0, sy = 1) {
  const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
  const p = g.getAttribute('position');
  const out = [];
  for (let i = 0; i < p.count; i += 3) {
    out.push([0, 1, 2].map((k) => {
      const v = new THREE.Vector3().fromBufferAttribute(p, i + k);
      v.y *= sy;
      if (!part.pivotY) v.y -= SEAT_LIFT;
      return v.applyAxisAngle(new THREE.Vector3(1, 0, 0), rx);
    }));
  }
  return out;
}
const ray = new THREE.Ray();
const hit = new THREE.Vector3();
const edgeHits = (a, b) => {
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
    const len = a[i].distanceTo(a[j]);
    if (len < 1e-6) continue;
    ray.origin.copy(a[i]);
    ray.direction.copy(a[j]).sub(a[i]).divideScalar(len);
    if (ray.intersectTriangle(b[0], b[1], b[2], false, hit) && hit.distanceTo(a[i]) <= len) return true;
  }
  return false;
};
const boxOf = (t) => new THREE.Box3().setFromPoints(t);
function crosses(A, B) {
  const boxes = B.map(boxOf);
  for (const a of A) {
    const ab = boxOf(a);
    for (let j = 0; j < B.length; j++) if (ab.intersectsBox(boxes[j]) && (edgeHits(a, B[j]) || edgeHits(B[j], a))) return true;
  }
  return false;
}

for (const far of [false, true]) {
  const { parts, hairKeys } = buildKlocuchFanParts({ far });
  const name = far ? 'far' : 'near';
  // (no 'hat': the 1932 crowd wears those and holds no scarves, park1932.js)
  const solid = ['head', 'cap', 'beanie', 'hoodUp', 'hoodDown', 'torso', 'legsSeated', ...hairKeys];
  const body = Object.fromEntries(solid.map((k) => [k, tris(parts[k])]));
  const bad = new Set();
  // from pressed back as far as the arms go, down to lowered after a rival's goal (crowd.js: arms at -0.95)
  for (let rx = -SCARF_HOLD.BACK; rx <= -0.95 - SCARF_HOLD.ARM + 0.01; rx += 0.03) {
    const scarf = tris(parts.raisedScarf, rx);
    for (const k of solid) if (crosses(scarf, body[k])) bad.add(`${k} @ ${rx.toFixed(2)}`);
  }
  ok(!bad.size, `${name}: the scarf clears the whole figure (${[...bad].slice(0, 6).join(', ') || 'no crossing'})`);

  // the hands: each mitten reaches the cloth's lower edge at its side
  const scarf = tris(parts.raisedScarf).flat();
  const reach = tris(parts.arms, SCARF_HOLD.ARM, SCARF_HOLD.STRETCH).flat();
  const top = Math.max(...reach.map((v) => v.y));
  for (const side of [-1, 1]) {
    const mit = new THREE.Box3().setFromPoints(reach.filter((v) => v.x * side > 0 && v.y > top - 0.17));
    ok(crosses(tris(parts.raisedScarf), tris(parts.arms, SCARF_HOLD.ARM, SCARF_HOLD.STRETCH).filter((t) => t[0].x * side > 0)), `${name}: the ${side < 0 ? 'right' : 'left'} hand holds it (mitten y ${mit.min.y.toFixed(2)}..${mit.max.y.toFixed(2)}, z ${mit.min.z.toFixed(2)}..${mit.max.z.toFixed(2)})`);
  }
  // the face: in front of the head the cloth stays above the brows
  const low = Math.min(...scarf.filter((v) => Math.abs(v.x) < 0.2).map((v) => v.y));
  ok(low > 0.45, `${name}: the eyes stay visible (cloth from y ${low.toFixed(2)}, head 0.09..0.60)`);
}
console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
