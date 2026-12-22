// Low-poly Klocuch figure for the crowd (stands + intro gate walkers), instanced by FanKit in
// crowd.js. Same proportions as the players' Klocuch (klocuchFigure.js, 'standard' preset) at
// fan scale, built from cheap chamfered blocks (44 tris each) so ~2k fans stay inside the old
// crowd triangle budget of the previous figure. Part keys, pivots and UV conventions are the ones FanKit expects:
//   - body parts (torso, head, hair*, cap, beanie, hat, hoodUp, hoodDown, neckScarf, hips, legsSeated)
//     live in the seated body frame (y = 0 at the seat, standing fans are lifted by FAN_RIG.lift);
//   - legL / legR hang from the standing hip pivot, arms + raisedScarf from the shoulder axle;
//   - torso UVs point into one 4 x 2 torso atlas cell (front band, back band, side texel);
//   - head UVs point into one 2 x 8 face atlas cell laid out [ -X side | front | +X side ];
//   - arms: uv.x < 0.5 = sleeve (instance colour), uv.x > 0.5 = skin (instanced aSkin).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roundedBox, klocuchDims, createKlocuchFaceTexture } from './klocuchFigure.js';

const D = klocuchDims('standard');
const K = 0.786; // Klocuch units -> fan units (a standing fan is ~1.7 tall, like the old minifig fan)
const SEAT_HIP = D.thighD / 2; // seated hip pivot height (thighs resting on the seat)
const DROP = D.hipY - SEAT_HIP; // standing -> seated body offset (Klocuch units)

/** Pivots / offsets in fan units (FanKit: lift, hipStandY, shoulderY). */
export const FAN_RIG = {
  lift: DROP * K,
  hipStandY: D.hipY * K,
  shoulderY: (D.shoulderY - DROP) * K,
};

/**
 * A scarf held up in both hands: arms and scarf turn together about the shoulder axle, in the body's own frame
 * (so the head never leans into the cloth). ARM: the arms' angle the scarf is cut for; STRETCH: the short Klocuch
 * arms reach this much further with it; BACK: at most this far (rad) past ARM towards the head.
 */
export const SCARF_HOLD = Object.freeze({ ARM: -2.62, STRETCH: 1.22, BACK: 0.03 });

// ---------------------------------------------------------------------------------------------
// Chamfered box: 6 flat faces + 12 bevel strips + 8 corner triangles (24 verts, 44 tris).
// Face order and UV orientation as roundedBox (0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z); a face's UV
// rect covers its flat part. `skip` drops faces (and the bevels touching them): open hood.
// ---------------------------------------------------------------------------------------------
const FACES = [
  { n: [0, 1], s: [2, -1], t: [1, -1] },
  { n: [0, -1], s: [2, 1], t: [1, -1] },
  { n: [1, 1], s: [0, 1], t: [2, 1] },
  { n: [1, -1], s: [0, 1], t: [2, -1] },
  { n: [2, 1], s: [0, 1], t: [1, -1] },
  { n: [2, -1], s: [0, -1], t: [1, -1] },
];

// Far LOD (buildKlocuchFanParts({ far: true })): chamfered blocks collapse to plain boxes
// (6 faces, 24 verts, 12 tris) with the same face UV rects, spheres get fewer segments.
let FLAT = false;
const sphere = (r, w, h) => (FLAT ? new THREE.SphereGeometry(r, 4, 3) : new THREE.SphereGeometry(r, w, h));

function chamferBox(w, h, d, r, uvRects = null, skip = null, flat = FLAT) {
  const half = [w / 2, h / 2, d / 2];
  const rad = flat ? 0 : Math.min(r, ...half.map((v) => v * 0.98));
  const inner = half.map((v) => v - rad);
  const pos = [];
  const nor = [];
  const uv = [];
  const vid = new Map(); // `${face}|${sx}${sy}${sz}` -> vertex index
  FACES.forEach((f, fi) => {
    const [na, ns] = f.n;
    const [sa, sd] = f.s;
    const [ta, td] = f.t;
    const rect = uvRects?.[fi] || [0, 0, 1, 1];
    for (const cs of [-1, 1]) {
      for (const ct of [-1, 1]) {
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        p[na] = ns * half[na];
        n[na] = ns;
        p[sa] = cs * inner[sa];
        p[ta] = ct * inner[ta];
        const corner = [0, 0, 0];
        corner[na] = ns;
        corner[sa] = cs;
        corner[ta] = ct;
        vid.set(`${fi}|${corner.join(',')}`, pos.length / 3);
        pos.push(...p);
        nor.push(...n);
        // image-left -> right runs along s * sd, image top -> bottom along t * td
        const s01 = (cs * sd + 1) / 2;
        const t01 = (ct * td + 1) / 2;
        uv.push(rect[0] + s01 * (rect[2] - rect[0]), rect[1] + t01 * (rect[3] - rect[1]));
      }
    }
  });
  const faceOf = (axis, sign) => FACES.findIndex((f) => f.n[0] === axis && f.n[1] === sign);
  const skipSet = new Set(skip || []);
  const tris = [];
  const V = (fi, c) => vid.get(`${fi}|${c.join(',')}`);
  const quad = (a, b, c, e) => tris.push([a, b, c], [a, c, e]);
  // faces
  FACES.forEach((f, fi) => {
    if (skipSet.has(fi)) return;
    const [na, ns] = f.n;
    const [sa] = f.s;
    const [ta] = f.t;
    const c = (s, t) => {
      const k = [0, 0, 0];
      k[na] = ns;
      k[sa] = s;
      k[ta] = t;
      return V(fi, k);
    };
    quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1));
  });
  // bevel strips along the 12 edges
  for (let e = 0; e < 3 && !flat; e++) {
    const [a, b] = [0, 1, 2].filter((x) => x !== e);
    for (const ca of [-1, 1]) {
      for (const cb of [-1, 1]) {
        const fa = faceOf(a, ca);
        const fb = faceOf(b, cb);
        if (skipSet.has(fa) || skipSet.has(fb)) continue;
        const k = (ce) => {
          const c = [0, 0, 0];
          c[a] = ca;
          c[b] = cb;
          c[e] = ce;
          return c;
        };
        quad(V(fa, k(-1)), V(fa, k(1)), V(fb, k(1)), V(fb, k(-1)));
      }
    }
  }
  // corner triangles
  for (const cx of flat ? [] : [-1, 1]) {
    for (const cy of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const c = [cx, cy, cz];
        const fs = [faceOf(0, cx), faceOf(1, cy), faceOf(2, cz)];
        if (fs.some((fi) => skipSet.has(fi))) continue;
        tris.push(fs.map((fi) => V(fi, c)));
      }
    }
  }
  // outward winding (the box is convex and centred on the origin)
  const idx = [];
  const P = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  for (const [i0, i1, i2] of tris) {
    const p0 = P(i0);
    const nrm = new THREE.Vector3().subVectors(P(i1), p0).cross(new THREE.Vector3().subVectors(P(i2), p0));
    const cen = p0.add(P(i1)).add(P(i2));
    if (nrm.dot(cen) >= 0) idx.push(i0, i1, i2);
    else idx.push(i0, i2, i1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// placement helpers (Klocuch units); `rz` rotates about z after the translation of `x`
const at = (g, x, y, z, rx = 0, rz = 0) => {
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  if (rz) g.rotateZ(rz);
  return g;
};
const flatUv = (g, u, v) => {
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, u, v);
  return g;
};
const swapUv = (g) => {
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getY(i), a.getX(i));
  return g;
};
/** Merge parts (Klocuch units), shift by -originY and scale to fan units. */
function finish(parts, originY = 0) {
  const mixed = parts.some((g) => !g.index);
  const list = parts.map((g) => {
    g.clearGroups();
    if (!mixed || !g.index) return g;
    const n = g.toNonIndexed();
    g.dispose();
    return n;
  });
  const g = list.length === 1 ? list[0] : mergeGeometries(list);
  if (list.length > 1) list.forEach((p) => p.dispose());
  g.translate(0, -originY, 0);
  g.scale(K, K, K);
  g.computeBoundingSphere();
  return g;
}

// head (Klocuch units, standing frame)
const HEAD_BOTTOM = D.headY + 0.005;
const HEAD_CY = HEAD_BOTTOM + D.headH / 2;
const HEAD_TOP = HEAD_BOTTOM + D.headH;
const HW = D.headW;
const HD = D.headD;

function headGeometry() {
  // face atlas cell: [ -X side 0.25 | front 0.5 | +X side 0.25 ], inset from the cell edges
  const v0 = 0.03;
  const v1 = 0.97;
  const rects = [
    [0.75, v0, 0.996, v1],
    [0.004, v0, 0.25, v1],
    [0.5, 0.05, 0.5, 0.05],
    [0.5, 0.95, 0.5, 0.95],
    [0.25, v0, 0.75, v1],
    [0.008, v0, 0.012, v1],
  ];
  // far LOD: one chamfered block (44 tris) keeps the round-headed silhouette, ears dropped
  const head = FLAT
    ? chamferBox(HW, D.headH, HD, D.headRad * 0.75, rects, null, false)
    : roundedBox(HW, D.headH, HD, D.headRad, rects, 1).clone();
  head.translate(0, HEAD_CY, 0);
  const parts = [head];
  for (const sx of FLAT ? [] : [-1, 1]) {
    // small ears (skin texel from the middle of a side strip)
    const ear = flatUv(chamferBox(0.07, 0.13, 0.11, 0.03), sx > 0 ? 0.9 : 0.1, 0.55);
    parts.push(at(ear, sx * (HW / 2 + 0.01), HEAD_BOTTOM + D.headH * 0.43, -0.03));
  }
  return finish(parts, DROP);
}

function torsoGeometry() {
  const side = [0.5, 0.92, 0.5, 0.92];
  const g = chamferBox(D.torsoW, D.torsoH, D.torsoD, 0.07, [side, side, side, side, [0.03, 0.01, 0.97, 0.405], [0.03, 0.425, 0.97, 0.82]]);
  return finish([at(g, 0, D.torsoBottomY + D.torsoH / 2, 0)], DROP);
}

function hipsGeometry() {
  return finish([at(chamferBox(D.hipsW, D.hipsH, D.hipsD, 0.06), 0, D.hipsY, 0)], DROP);
}

/** Standing leg hanging from the hip pivot (geometry relative to the pivot). */
function legGeometry(side) {
  const x = side * D.hipX;
  const thighBottom = D.kneeY - 0.02;
  const shinTop = D.kneeY + 0.03;
  const bootTop = D.soleH + D.bootH;
  const parts = [
    at(chamferBox(D.thighW, D.hipY + 0.05 - thighBottom, D.thighD, 0.06), x, (D.hipY + 0.05 + thighBottom) / 2, 0),
    at(chamferBox(D.shinW, shinTop - bootTop + 0.02, D.shinD, 0.06), x, (shinTop + bootTop - 0.02) / 2, 0),
    at(chamferBox(D.bootW, bootTop, D.bootD, 0.06), x, bootTop / 2, D.bootZ),
  ];
  return finish(parts, D.hipY);
}

/** Seated: hips, thighs forward on the seat, shins down in front of it (seated body frame). */
function legsSeatedGeometry() {
  const parts = [at(chamferBox(D.hipsW, D.hipsH, D.hipsD, 0.06), 0, D.hipsY, 0)];
  const len = 0.5;
  for (const side of [-1, 1]) {
    const x = side * D.hipX;
    parts.push(at(chamferBox(D.thighW, D.thighD, len, 0.06), x, D.hipY, len / 2 - 0.05));
    parts.push(at(chamferBox(D.shinW, 0.36, D.shinD, 0.06), x, D.hipY - 0.16, len - 0.12));
  }
  return finish(parts, DROP);
}

/** Both arms around the shoulder axle (geometry relative to the pivot, arms hanging down). */
function armsGeometry() {
  const parts = [];
  for (const side of [-1, 1]) {
    const splay = side * D.armSplay;
    const x = side * D.shoulderX;
    const sleeve = chamferBox(D.padW, 0.47, D.padD, 0.09);
    parts.push(at(flatUv(sleeve, 0.25, 0.5), 0, 0.145 - 0.235, 0, 0, splay).translate(x, 0, 0));
    const fore = chamferBox(D.foreW, D.foreH, D.foreD, 0.07);
    parts.push(at(flatUv(fore, 0.75, 0.5), 0, -0.04 - D.sleeveH - D.foreH / 2 + 0.06, 0, 0, splay).translate(x, 0, 0));
    const mit = chamferBox(D.mitW + 0.02, D.mitH, D.mitD, 0.07);
    parts.push(at(flatUv(mit, 0.75, 0.5), 0, -0.04 - D.sleeveH - D.foreH + 0.07 - D.mitH / 2 + 0.035, 0, 0, splay).translate(x, 0, 0));
  }
  return finish(parts, 0);
}

// ---- headgear / hair (seated body frame) ----
function crown(h, extra = 0.03, lift = 0.045) {
  return at(chamferBox(HW + extra, h, HD + extra, 0.1), 0, HEAD_TOP - h / 2 + lift, -0.005);
}
function shell(hFrac) {
  const h = D.headH * hFrac;
  return at(chamferBox(HW + 0.035, h, HD * 0.78, 0.08), 0, HEAD_TOP - h / 2 + 0.02, -HD * 0.11 - 0.02);
}

const HAIR_STYLES = [
  // short crop
  () => [crown(0.15), shell(0.46)],
  // quiff
  () => [crown(0.15), shell(0.46), at(chamferBox(HW * 0.6, 0.15, 0.36, 0.06), 0.07, HEAD_TOP + 0.065, HD / 2 - 0.18, -0.24)],
  // curly top: crown + chunky curls
  () => {
    const p = [crown(0.17), shell(0.42)];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const c = sphere(0.12, 6, 4).scale(1, 0.8, 1);
      p.push(at(c, Math.cos(a) * HW * 0.26, HEAD_TOP + 0.08, Math.sin(a) * HD * 0.24));
    }
    return p;
  },
  // afro
  () => [at(chamferBox(HW + 0.14, 0.34, HD + 0.14, 0.14), 0, HEAD_TOP + 0.06, -0.02), shell(0.6)],
  // side part
  () => [crown(0.15), shell(0.46), at(chamferBox(HW * 0.62, 0.08, HD * 0.75, 0.035), 0.08, HEAD_TOP + 0.06, 0)],
  // buzz cut
  () => [crown(0.1, 0.025, 0.03), shell(0.36)],
];

function capGeometry() {
  const top = at(chamferBox(HW + 0.06, 0.2, HD + 0.06, 0.1), 0, HEAD_TOP - 0.03, -0.01);
  const visor = at(chamferBox(HW * 0.8, 0.045, 0.3, 0.02), 0, HEAD_TOP - 0.11, HD / 2 + 0.1, -0.12);
  return finish([top, visor], DROP);
}

function beanieGeometry() {
  const top = at(chamferBox(HW + 0.06, 0.3, HD + 0.06, 0.13), 0, HEAD_TOP - 0.02, -0.005);
  const band = at(chamferBox(HW + 0.09, 0.11, HD + 0.09, 0.05), 0, HEAD_TOP - 0.16, -0.005);
  const pom = at(sphere(0.085, 6, 4), 0, HEAD_TOP + 0.15, -0.01);
  return finish([top, band, pom], DROP);
}

/** A hat of the 1930s (the 1932 crowd: felt hats and straw boaters, one colour): a wide flat brim, a crown. */
function hatGeometry() {
  const brim = at(chamferBox(HW + 0.36, 0.045, HD + 0.36, 0.05), 0, HEAD_TOP - 0.06, -0.01);
  const top = at(chamferBox(HW + 0.05, 0.27, HD + 0.03, 0.09), 0, HEAD_TOP + 0.08, -0.01);
  return finish([brim, top], DROP);
}

function hoodUpGeometry() {
  // shell around the head, open at the front (DoubleSide material) and at the bottom
  const g = chamferBox(HW + 0.12, D.headH + 0.14, HD + 0.1, 0.16, null, [3, 4]);
  return finish([at(g, 0, HEAD_CY + 0.05, -0.04)], DROP);
}

function hoodDownGeometry() {
  const roll = at(chamferBox(D.torsoW * 0.78, 0.16, 0.2, 0.07), 0, D.torsoTopY - 0.03, -D.torsoD / 2 - 0.05);
  const flap = at(chamferBox(D.torsoW * 0.55, 0.3, 0.07, 0.03), 0, D.torsoTopY - 0.24, -D.torsoD / 2 - 0.03);
  return finish([roll, flap], DROP);
}

function neckScarfGeometry() {
  // band on the shoulder line + two ends hanging down the chest (scarf texture: length along u)
  const band = chamferBox(D.torsoW + 0.04, 0.1, D.torsoD + 0.06, 0.04, [
    [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 2, 1], [0, 0, 2, 1], [0, 0, 2, 1], [0, 0, 2, 1],
  ]);
  const parts = [at(band, 0, D.torsoTopY - 0.02, 0)];
  for (const sx of [-1, 1]) {
    const end = swapUv(chamferBox(0.13, 0.44, 0.035, 0.012));
    parts.push(at(end, sx * 0.11, D.torsoTopY - 0.27, D.torsoD / 2 + 0.035, 0, 0));
  }
  return finish(parts, DROP);
}

/**
 * Scarf held up over the forehead (relative to the shoulder axle, arms at SCARF_HOLD.ARM): it bows forward round
 * the head, clear of hair, hats and a cap's visor, and comes down to the hands at its ends. The face stays visible.
 */
function raisedScarfGeometry() {
  const W = 1.5;
  const H = 0.33;
  const g = new THREE.PlaneGeometry(W, H, 8, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const xn = p.getX(i) / (W / 2);
    p.setY(i, p.getY(i) - 0.2 * xn * xn);
    p.setZ(i, -0.25 * xn * xn);
  }
  g.computeVertexNormals();
  return finish([at(g, 0, 0.96, 0.57)], 0);
}

/**
 * All FanKit parts: key -> { geometry, pivotY } (fan units) + hair keys.
 * far: the distant-fan LOD (same keys, pivots, UVs and silhouettes; ~1/4 of the triangles).
 */
export function buildKlocuchFanParts({ far = false } = {}) {
  FLAT = far;
  try {
    return buildParts();
  } finally {
    FLAT = false;
  }
}

function buildParts() {
  const parts = {
    legsSeated: { geometry: legsSeatedGeometry(), pivotY: 0 },
    hips: { geometry: hipsGeometry(), pivotY: 0 },
    legL: { geometry: legGeometry(1), pivotY: FAN_RIG.hipStandY },
    legR: { geometry: legGeometry(-1), pivotY: FAN_RIG.hipStandY },
    torso: { geometry: torsoGeometry(), pivotY: 0 },
    arms: { geometry: armsGeometry(), pivotY: FAN_RIG.shoulderY },
    head: { geometry: headGeometry(), pivotY: 0 },
    cap: { geometry: capGeometry(), pivotY: 0 },
    beanie: { geometry: beanieGeometry(), pivotY: 0 },
    hat: { geometry: hatGeometry(), pivotY: 0 },
    hoodUp: { geometry: hoodUpGeometry(), pivotY: 0 },
    hoodDown: { geometry: hoodDownGeometry(), pivotY: 0 },
    neckScarf: { geometry: neckScarfGeometry(), pivotY: 0 },
    raisedScarf: { geometry: raisedScarfGeometry(), pivotY: FAN_RIG.shoulderY },
  };
  const hairKeys = [];
  HAIR_STYLES.forEach((make, i) => {
    const key = `hair${i}`;
    hairKeys.push(key);
    parts[key] = { geometry: finish(make(), DROP), pivotY: 0 };
  });
  return { parts, hairKeys };
}

/**
 * Paint one face atlas cell (w x h, layout [ -X side | front | +X side ]) with a Klocuch face on
 * white skin (the instance skin colour tints it). look: roster fields or { expr, beard }.
 */
export function drawKlocuchFanFace(ctx, x, y, w, h, look = {}) {
  const tex = createKlocuchFaceTexture({
    ...look,
    skinHex: '#ffffff',
    hairHex: null, // fans wear hair meshes / hats in the instance colour, no painted hairline
    beardHex: look.beardHex || look.hairHex || '#4a3626',
  });
  ctx.drawImage(tex.image, x, y, w, h);
  tex.dispose();
}
