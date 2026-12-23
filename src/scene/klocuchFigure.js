import * as THREE from 'three';
import { patchStadiumReflection } from './stadiumProbe.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { richFxTier } from './richFx.js';

/*
 * "Klocuch" - the game's own block-figure (replacement for the minifig-style body).
 *
 * Shape language (deliberately NOT a minifigure):
 *   - big head: a wide, soft-cornered cube (wider than tall), no stud on top, hair as soft blocks
 *   - torso: a straight rounded box with a slight waist and a hem over the shorts (no trapezoid)
 *   - arms: round shoulder pads standing a little off the torso, chunky sleeve + forearm,
 *     cartoon mitten hands with a separate thumb (no "C" grip)
 *   - legs: short and stocky, thigh + narrower shin with a knee, round hip joint, chunky boots
 *     that stick out in front
 *
 * Units are game units, +Z = forward, +Y = up, soles at y = 0.
 * Rig nodes follow the conventions of playerMesh.js so the existing pose system can drive it:
 *   legL / legR, armL / armR   rotation.x (negative = swing forward / up), arms also rotation.z (spread),
 *                              legs also rotation.z (abduction, + = toward +X)
 *   kneeL / kneeR              rotation.x (+ = flex: the shin swings back); shin, knee cap and boot hang on it
 *   ankleL / ankleR            rotation.x (+ = toe down); the boot hangs on it
 *   elbowL / elbowR            rotation.x (negative = flex: the forearm swings forward / up), rotation.z
 *                              (forearm in / out); null with long sleeves (keepers keep a straight arm)
 *   hips                       rotation.y (pelvis yaw; legs and torso ride on it)
 *   torso                      rotation.y (twist), rotation.x (+ = lean forward at the waist)
 *   head                       rotation.y (yaw), rotation.x (nod)
 *   handL / handR              wrist pivots (free for future use)
 * In the rest pose every joint is 0 and the figure looks exactly as a single-piece limb would: the knee
 * cap and the elbow ball sit fully inside the overlapping limb blocks until the joint bends.
 * "L" = the figure's own left = +X.
 *
 * Proportions are a parameter: `preset: 'standard' | 'bighead'` and / or `headScale` plus any
 * dimension override (see KLOCUCH_PRESETS / klocuchDims).
 *
 * Textures are the kit prints already used by the game (torso_front_*, torso_back_*, legs_front_*,
 * legs_back_*, sleeve_left / right). UVs here use image space (v = 0 at the top of the image),
 * i.e. the textures must have flipY = false, exactly as the game already loads them.
 */

// ---------------------------------------------------------------------------------------------
// Dimensions
// ---------------------------------------------------------------------------------------------
const BASE = {
  // boots
  bootW: 0.33,
  bootH: 0.17,
  bootD: 0.52,
  bootZ: 0.075, // boot centre z (sticks out in front)
  soleH: 0.05,
  // legs (leg node = hip joint)
  hipY: 0.64,
  hipX: 0.185,
  thighW: 0.32,
  thighD: 0.33,
  kneeY: 0.37,
  shinW: 0.28,
  shinD: 0.29,
  legBottomY: 0.15, // shin bottom (inside the boot)
  // shorts waist block
  hipsW: 0.72,
  hipsH: 0.2,
  hipsD: 0.38,
  // torso
  torsoW: 0.82,
  torsoH: 0.74,
  torsoD: 0.45,
  waistPinch: 0.08, // how much narrower the waist is than chest / hem
  // arms
  shoulderGap: 0.115, // torso side -> shoulder pivot
  shoulderDrop: 0.11, // torso top -> shoulder pivot
  armSplay: 0.09, // rest angle: arms stand a little off the body
  padW: 0.27,
  padH: 0.25,
  padD: 0.3,
  sleeveW: 0.23,
  sleeveH: 0.25,
  sleeveD: 0.25,
  foreW: 0.19,
  foreH: 0.27,
  foreD: 0.21,
  // cartoon mitten hand (palm block + separate thumb), pivot at the wrist
  mitW: 0.15, // thickness across the palm (x)
  mitH: 0.23, // wrist -> fingertips (y)
  mitD: 0.25, // width of the hand (z)
  // head (before headScale)
  headW: 0.78,
  headH: 0.64,
  headD: 0.68,
  headRad: 0.17,
  headScale: 1,
};

export const KLOCUCH_PRESETS = {
  standard: {},
  // chibi: head about a third of the height, shorter torso and legs, shoulders a bit wider
  bighead: {
    headScale: 1.32,
    hipY: 0.6,
    kneeY: 0.35,
    torsoH: 0.64,
    torsoW: 0.86,
    shoulderGap: 0.13,
    shoulderDrop: 0.1,
    armSplay: 0.13,
  },
};

/** All dimensions for a preset (+ overrides), including derived positions. */
export function klocuchDims(preset = 'standard', overrides = {}) {
  const D = { ...BASE, ...(KLOCUCH_PRESETS[preset] || {}), ...overrides };
  const k = D.headScale;
  D.headW *= k;
  D.headH *= k;
  D.headD *= k;
  D.headRad *= k;
  D.hipsY = D.hipY + 0.02; // shorts block centre
  D.torsoBottomY = D.hipY + 0.04; // the hem overlaps the shorts
  D.torsoTopY = D.torsoBottomY + D.torsoH;
  D.shoulderY = D.torsoTopY - D.shoulderDrop;
  D.shoulderX = D.torsoW / 2 + D.shoulderGap;
  D.headY = D.torsoTopY + 0.004;
  D.height = D.headY + D.headH + 0.1;
  // joints: knee pivot in the thigh / shin overlap, ankle inside the boot, elbow in the sleeve / forearm overlap
  D.kneePivotY = D.kneeY + 0.005;
  D.ankleY = D.soleH + D.bootH * 0.65;
  D.elbowY = -0.04 - D.sleeveH + 0.025; // relative to the shoulder pivot
  return D;
}

/** Ground-lock helper data in the same shape as RIG / BODY_PTS of playerMesh.js. */
export function klocuchRig(D, scale = 1) {
  const r = {
    HIP_Y: D.hipY,
    HIP_X: D.hipX,
    TOE_Z: D.bootZ + D.bootD / 2,
    HEEL_Z: D.bootZ - D.bootD / 2,
    BODY_PTS: [
      [D.hipsW / 2, D.hipsY - D.hipsH / 2, D.hipsD / 2],
      [-D.hipsW / 2, D.hipsY - D.hipsH / 2, D.hipsD / 2],
      [D.hipsW / 2, D.hipsY - D.hipsH / 2, -D.hipsD / 2],
      [-D.hipsW / 2, D.hipsY - D.hipsH / 2, -D.hipsD / 2],
      [D.shoulderX + D.padW / 2, D.shoulderY, 0],
      [-D.shoulderX - D.padW / 2, D.shoulderY, 0],
      [0, D.height, 0],
    ],
    HEIGHT: D.height,
    // leg chain (knee / ankle pivots, boot centre z) and the torso pivot (upper-body lean)
    KNEE_Y: D.kneePivotY,
    ANKLE_Y: D.ankleY,
    BOOT_Z: D.bootZ,
    TORSO_Y: D.torsoBottomY,
    UPPER_PTS: 3, // the last 3 BODY_PTS (shoulders, head top) ride on the torso
  };
  if (scale === 1) return r;
  return {
    HIP_Y: r.HIP_Y * scale,
    HIP_X: r.HIP_X * scale,
    TOE_Z: r.TOE_Z * scale,
    HEEL_Z: r.HEEL_Z * scale,
    BODY_PTS: r.BODY_PTS.map((p) => p.map((v) => v * scale)),
    HEIGHT: r.HEIGHT * scale,
    KNEE_Y: r.KNEE_Y * scale,
    ANKLE_Y: r.ANKLE_Y * scale,
    BOOT_Z: r.BOOT_Z * scale,
    TORSO_Y: r.TORSO_Y * scale,
    UPPER_PTS: r.UPPER_PTS,
  };
}

// ---------------------------------------------------------------------------------------------
// Rounded box with per-face UV rectangles (material groups: 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z)
// ---------------------------------------------------------------------------------------------
const FACES = [
  // n: normal axis/sign; s: axis + direction of image-left -> image-right; t: axis + direction top -> bottom
  { n: [0, 1], s: [2, -1], t: [1, -1] }, // +X (seen from +X: left = front)
  { n: [0, -1], s: [2, 1], t: [1, -1] }, // -X
  { n: [1, 1], s: [0, 1], t: [2, 1] }, // +Y (top: image top = back)
  { n: [1, -1], s: [0, 1], t: [2, -1] }, // -Y
  { n: [2, 1], s: [0, 1], t: [1, -1] }, // +Z front (image left = figure's right = -X)
  { n: [2, -1], s: [0, -1], t: [1, -1] }, // -Z back
];

function edgeStops(len, r, seg, mid) {
  const h = len / 2;
  const rr = Math.min(r, h * 0.999);
  const out = [];
  for (let i = 0; i <= seg; i++) out.push(-h + (rr * i) / seg);
  for (let i = 1; i < mid; i++) out.push(-h + rr + ((len - 2 * rr) * i) / mid);
  for (let i = 0; i <= seg; i++) out.push(h - rr + (rr * i) / seg);
  return out;
}

const _geoCache = new Map();

// Figure detail (world.js: 0.5 on phones / weak GPUs): scales the segments of every rounded edge, cylinder
// and sphere of a figure built from now on. Half detail is about a third of the triangles; at the size a
// figure has on a small or low-resolution screen the rounder edges cannot be told apart.
let DETAIL = 1;
export function setKlocuchDetail(k) {
  DETAIL = Math.max(0.4, Math.min(1, Number(k) || 1));
}
export function getKlocuchDetail() {
  return DETAIL;
}

// Kit atlas (world.js: phones / weak GPUs): a figure's kit prints (torso front and back, legs front and
// back, both sleeves, the boot side) are copied into ONE texture and drawn as one skinned mesh instead of
// seven. Each draw call costs a slow CPU more than its triangles cost the GPU, and a match has 13 figures.
// The value is the atlas scale against the prints' own size (0 = off: every print keeps its own texture).
let KIT_ATLAS_SCALE = 0;
export function setKlocuchKitAtlas(scale) {
  KIT_ATLAS_SCALE = scale > 0 ? Math.max(0.25, Math.min(1, Number(scale))) : 0;
}
export function getKlocuchKitAtlas() {
  return KIT_ATLAS_SCALE;
}

// Game detail (world.js): a match figure is drawn from far away nearly all the time, a hundred pixels
// tall, where the 4-segment edges cannot be told from 2-segment ones. So it also carries a lighter copy
// of its skinned meshes, built with this share of the edge segments (a third of the triangles at 0.5),
// and setKlocuchLod(root, true) draws that copy; close-ups (replays, celebrations, the intro) switch
// back to the full one. 0 = no lighter copy (figures already built with fewer segments, GUI figures).
let LOD_DETAIL = 0;
export function setKlocuchLodDetail(k) {
  LOD_DETAIL = k > 0 ? Math.max(0.4, Math.min(1, Number(k))) : 0;
}
const _lodSkins = new WeakMap();
/** Draw the lighter (low = true) or the full copy of a built figure; false when it has no lighter copy. */
export function setKlocuchLod(root, low) {
  let skin = _lodSkins.get(root);
  if (skin === undefined) {
    skin = null;
    root?.traverse((o) => {
      if (!skin && o.userData?.klocuchSkin) skin = o.userData.klocuchSkin;
    });
    if (root) _lodSkins.set(root, skin);
  }
  return skin ? skin.setLow(low) : false;
}
// slot -> [x, y, w, h] in the atlas at scale 1 (three columns of 512)
const KIT_ATLAS_W = 1536;
const KIT_ATLAS_H = 1024;
const KIT_ATLAS_PAD = 6; // a gutter round every print (filled with its own edge): no bleeding in the mipmaps
const KIT_ATLAS_SLOTS = {
  torsoF: [0, 0, 512, 426],
  legsF: [0, 426, 512, 598],
  torsoB: [512, 0, 512, 426],
  legsB: [512, 426, 512, 502],
  boot: [512, 928, 416, 96],
  white: [928, 928, 96, 96], // plain parts (skin, boots, hands) on the atlas mesh: white x their vertex colour
  sleeveL: [1024, 0, 512, 512],
  sleeveR: [1024, 512, 512, 512],
};

/**
 * The atlas of one figure. setSlots(Map(slot -> material)) names the print materials it copies from;
 * sync() (called before the atlas mesh is drawn) redraws the slots whose source texture arrived, was
 * swapped or was repainted (the LEGEND's back print wipes itself every frame), so code that re-dresses
 * a figure keeps working on the part materials as before.
 */
function createKitAtlas(scale, like, maxAnisotropy) {
  const W = Math.round(KIT_ATLAS_W * scale);
  const H = Math.round(KIT_ATLAS_H * scale);
  const pad = Math.max(2, Math.round(KIT_ATLAS_PAD * scale));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; // image-space UVs, as the prints
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy || 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const material = like.clone();
  material.name = 'KlocuchKitAtlas';
  material.map = tex;
  material.color.set(0xffffff);
  material.userData = {};
  // colour and roughness per vertex, as the plain-part batch (klocuchVertexColorMaterial): the prints are
  // white x their texture, the plain parts their own colour x the white swatch
  material.vertexColors = true;
  material.roughness = 1;
  material.onBeforeCompile = patchVertexRoughness;
  material.customProgramCacheKey = () => `klocuchVertexColor|wx1${richFxTier() ? '|kd' : ''}`;
  material.addEventListener('dispose', () => tex.dispose());
  const px = {};
  for (const [slot, [x, y, w, h]] of Object.entries(KIT_ATLAS_SLOTS)) {
    px[slot] = { x: Math.round(x * scale), y: Math.round(y * scale), w: Math.round(w * scale), h: Math.round(h * scale) };
  }
  let slots = new Map();
  const state = {};
  {
    const r = px.white;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  const draw = (slot, img) => {
    const r = px[slot];
    ctx.clearRect(r.x, r.y, r.w, r.h); // (no print yet: black, as a texture that has not loaded)
    if (!img) return;
    ctx.drawImage(img, r.x, r.y, r.w, r.h); // the gutter: the print's own edge
    ctx.drawImage(img, r.x + pad, r.y + pad, r.w - 2 * pad, r.h - 2 * pad);
  };
  const atlas = {
    material,
    texture: tex,
    scale,
    setSlots(map) {
      slots = map;
      for (const k of Object.keys(state)) delete state[k];
      atlas.sync();
    },
    /** The middle of the white swatch as a zero-size uv rect: every vertex of a plain part lands on it. */
    whiteRect() {
      const r = px.white;
      return [(r.x + r.w / 2) / W, (r.y + r.h / 2) / H, 0, 0];
    },
    /** [u0, v0, su, sv] of a slot: atlas uv = (u0 + u * su, v0 + v * sv). */
    uvRect(slot) {
      const r = px[slot];
      return [(r.x + pad) / W, (r.y + pad) / H, (r.w - 2 * pad) / W, (r.h - 2 * pad) / H];
    },
    sync() {
      let dirty = false;
      for (const [slot, mat] of slots) {
        const map = mat.map;
        const img = map?.image || null;
        const ok = Boolean(img && (img.naturalWidth || img.width) > 0 && img.complete !== false);
        const s = state[slot] || (state[slot] = {});
        if (s.map === map && s.version === map?.version && s.ok === ok) continue;
        s.map = map;
        s.version = map?.version;
        s.ok = ok;
        try {
          draw(slot, ok ? img : null);
        } catch {
          // an image that cannot be drawn yet: the slot stays in the plain colour
        }
        dirty = true;
      }
      if (dirty) tex.needsUpdate = true;
    },
  };
  return atlas;
}
const dseg = (n, min = 2) => (DETAIL >= 1 ? n : Math.max(min, Math.round(n * DETAIL)));

/**
 * @param {number} w @param {number} h @param {number} d @param {number} r corner radius
 * @param {Array<null|number[]>} [uvRects] per face [u0, v0, u1, v1] in image space (v down)
 * @param {number} [seg] segments per rounded edge
 * @param {number} [mid] segments across the flat middle (more = can be deformed smoothly)
 */
export function roundedBox(w, h, d, r, uvRects = null, seg = 4, mid = 1) {
  seg = dseg(seg);
  const key = [w, h, d, r, seg, mid, JSON.stringify(uvRects)].join('|');
  const hit = _geoCache.get(key);
  if (hit) return hit;

  const size = [w, h, d];
  const half = size.map((v) => v / 2);
  const rad = Math.min(r, ...half.map((v) => v * 0.999));
  const inner = half.map((v) => v - rad);
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const geo = new THREE.BufferGeometry();
  let vbase = 0;
  let ibase = 0;
  const p = [0, 0, 0];
  const c = [0, 0, 0];

  FACES.forEach((f, fi) => {
    const [na, ns] = f.n;
    const [sa, sd] = f.s;
    const [ta, td] = f.t;
    const sStops = edgeStops(size[sa], rad, seg, mid);
    const tStops = edgeStops(size[ta], rad, seg, mid);
    const rect = uvRects?.[fi] || [0, 0, 1, 1];
    for (let j = 0; j < tStops.length; j++) {
      for (let i = 0; i < sStops.length; i++) {
        p[na] = ns * half[na];
        p[sa] = sd * sStops[i];
        p[ta] = td * tStops[j];
        for (let k = 0; k < 3; k++) c[k] = Math.max(-inner[k], Math.min(inner[k], p[k]));
        let nx = p[0] - c[0];
        let ny = p[1] - c[1];
        let nz = p[2] - c[2];
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        pos.push(c[0] + nx * rad, c[1] + ny * rad, c[2] + nz * rad);
        nor.push(nx, ny, nz);
        const s = (sStops[i] + half[sa]) / size[sa];
        const t = (tStops[j] + half[ta]) / size[ta];
        uv.push(rect[0] + s * (rect[2] - rect[0]), rect[1] + t * (rect[3] - rect[1]));
      }
    }
    const ns2 = sStops.length;
    for (let j = 0; j < tStops.length - 1; j++) {
      for (let i = 0; i < ns2 - 1; i++) {
        const a = vbase + j * ns2 + i;
        const b = a + ns2;
        const cc = b + 1;
        const dd = a + 1;
        idx.push(a, b, cc, a, cc, dd);
      }
    }
    const count = (tStops.length - 1) * (ns2 - 1) * 6;
    geo.addGroup(ibase, count, fi);
    ibase += count;
    vbase += sStops.length * tStops.length;
  });

  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  _geoCache.set(key, geo);
  return geo;
}

function cachedGeo(key, make) {
  let g = _geoCache.get(key);
  if (!g) {
    g = make();
    _geoCache.set(key, g);
  }
  return g;
}

/** Torso: rounded box with a soft waist (narrowest about a third up) and full-width hem. */
function torsoGeometry(D, uvRects) {
  const key = `torso|${D.torsoW}|${D.torsoH}|${D.torsoD}|${D.waistPinch}|${DETAIL}`;
  return cachedGeo(key, () => {
    const g = roundedBox(D.torsoW, D.torsoH, D.torsoD, 0.08, uvRects, 4, 8).clone();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const yn = (p.getY(i) + D.torsoH / 2) / D.torsoH;
      const w = Math.exp(-(((yn - 0.3) / 0.17) ** 2));
      const f = 1 - D.waistPinch * w;
      p.setX(i, p.getX(i) * f);
      p.setZ(i, p.getZ(i) * (1 - D.waistPinch * 0.5 * w));
    }
    g.computeBoundingSphere();
    return g;
  });
}

// ---------------------------------------------------------------------------------------------
// Face print (canvas) - wraps the front and both sides of the head
// ---------------------------------------------------------------------------------------------
const FACE_CANVAS_W = 1024;
const FACE_CANVAS_H = 512;
// canvas layout: [ -X side | front | +X side ], side strips 256 px each
const FACE_SIDE_PX = 256;
// The face is authored on a reference head of these proportions; the print scales with the head.
const REF_W = 0.66;
const REF_H = 0.54;
const REF_D = 0.58;

function faceMetrics(width = FACE_CANVAS_W, height = FACE_CANVAS_H) {
  const sidePx = Math.round(width * (FACE_SIDE_PX / FACE_CANVAS_W));
  const fx0 = sidePx;
  const fpw = width - 2 * sidePx;
  return {
    width,
    height,
    sidePx,
    fx0,
    fpw,
    X: (x) => fx0 + (x / REF_W + 0.5) * fpw,
    Y: (y) => (0.5 - y / REF_H) * height,
    SX: (dx) => (dx / REF_W) * fpw,
    SY: (dy) => (dy / REF_H) * height,
    sideX: (z, plusX) => {
      const k = z / REF_D + 0.5;
      return plusX ? width - sidePx + (1 - k) * sidePx : k * sidePx;
    },
  };
}

function shadeHex(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

/**
 * Renders the static base of a Klocuch face (skin, painted hairline, cheeks, beard/stubble/moustache,
 * nose) onto an offscreen canvas so dynamic blinks & expressions can repaint cheaply on top.
 */
export function createKlocuchFaceBase(look = {}, { width = FACE_CANVAS_W, height = FACE_CANVAS_H } = {}) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const g = cv.getContext('2d');
  const skin = look.skinHex || '#E7B78C';
  g.fillStyle = skin;
  g.fillRect(0, 0, width, height);

  const { X, Y, SX, SY, sideX } = faceMetrics(width, height);
  const resScale = width / FACE_CANVAS_W;
  let seed = 1234567;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // painted hairline: the 3D hair then sits on hair-coloured skin instead of a bare rim
  // (also colours the top / back of the head, which sample the top-centre texel)
  if (look.hairHex && !/bald/.test(String(look.hairStyle || ''))) {
    g.save();
    g.fillStyle = look.hairHex;
    g.filter = `blur(${Math.max(1, 2 * resScale).toFixed(1)}px)`;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(width, 0);
    g.lineTo(width, Y(0.05));
    g.lineTo(sideX(0.12, true), Y(0.05));
    g.lineTo(sideX(0.27, true), Y(0.12));
    g.lineTo(X(0.33), Y(0.17));
    g.quadraticCurveTo(X(0.3), Y(0.2), X(0.22), Y(0.215));
    g.quadraticCurveTo(X(0), Y(0.235), X(-0.22), Y(0.215));
    g.quadraticCurveTo(X(-0.3), Y(0.2), X(-0.33), Y(0.17));
    g.lineTo(sideX(0.27, false), Y(0.12));
    g.lineTo(sideX(0.12, false), Y(0.05));
    g.lineTo(0, Y(0.05));
    g.closePath();
    g.fill();
    g.restore();
  }

  // soft cheeks so a large face does not look empty
  g.save();
  g.fillStyle = shadeHex(skin, 0.93);
  g.filter = `blur(${Math.max(2, 10 * resScale).toFixed(1)}px)`;
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.ellipse(X(sx * 0.19), Y(-0.06), SX(0.05), SY(0.035), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // --- beard / moustache / goatee
  const beard = String(look.beard || 'none');
  const col = look.beardHex || look.hairHex || '#4a3626';
  const hasJaw = /beard|stubble/.test(beard) && !/^goatee/.test(beard);
  const hasMoustache = /mustache|moustache|beard/.test(beard) && !/very_light/.test(beard);
  const hasGoatee = /goatee/.test(beard);
  const heavy = /full|short_beard|thick|black/.test(beard);
  const speckleCount = Math.round(2600 * resScale);
  const speckleSize = Math.max(1.2, 2.4 * resScale);
  const fillSoft = (pathFn, alpha, speckle) => {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = col;
    g.filter = `blur(${Math.max(1, 3 * resScale).toFixed(1)}px)`;
    pathFn();
    g.fill();
    g.restore();
    g.save();
    pathFn();
    g.clip();
    g.fillStyle = col;
    g.globalAlpha = speckle;
    for (let i = 0; i < speckleCount; i++) {
      g.fillRect(rnd() * width, height * 0.25 + rnd() * height * 0.75, speckleSize, speckleSize);
    }
    g.restore();
  };
  if (hasJaw) {
    const top = 0.1;
    fillSoft(
      () => {
        g.beginPath();
        g.moveTo(X(-0.34), Y(top));
        g.lineTo(X(-0.3), Y(top));
        g.bezierCurveTo(X(-0.28), Y(-0.02), X(-0.22), Y(-0.07), X(-0.13), Y(-0.075));
        g.bezierCurveTo(X(-0.06), Y(-0.06), X(0.06), Y(-0.06), X(0.13), Y(-0.075));
        g.bezierCurveTo(X(0.22), Y(-0.07), X(0.28), Y(-0.02), X(0.3), Y(top));
        g.lineTo(X(0.34), Y(top));
        g.lineTo(X(0.34), Y(-0.3));
        g.lineTo(X(-0.34), Y(-0.3));
        g.closePath();
        for (const plusX of [false, true]) {
          g.moveTo(sideX(0.3, plusX), Y(top));
          g.lineTo(sideX(0.2, plusX), Y(top));
          g.lineTo(sideX(0.02, plusX), Y(-0.3));
          g.lineTo(sideX(0.3, plusX), Y(-0.3));
          g.closePath();
        }
      },
      heavy ? 0.85 : /very_light/.test(beard) ? 0.5 : 0.62,
      heavy ? 0.4 : 0.3
    );
  }
  if (hasMoustache || hasGoatee) {
    fillSoft(
      () => {
        g.beginPath();
        if (hasMoustache) g.ellipse(X(0.0), Y(-0.088), SX(0.085), SY(0.022), 0, 0, Math.PI * 2);
        if (hasGoatee) g.ellipse(X(0.0), Y(-0.2), SX(0.06), SY(0.05), 0, 0, Math.PI * 2);
      },
      0.75,
      0.35
    );
  }

  // --- nose (soft shade)
  g.save();
  g.fillStyle = shadeHex(skin, 0.84);
  g.beginPath();
  g.ellipse(X(0), Y(-0.045), SX(0.036), SY(0.023), 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  return cv;
}

/**
 * Draws dynamic mouth, eyes (with blink & subtle gaze) and eyebrows onto a Klocuch face canvas.
 * Expressions: 'neutral' | 'focused' | 'effort' | 'joy' | 'cheer' | 'shock' | 'wince' | 'dejected' | 'shout' | 'smile' |
 * 'menace' (narrowed eyes, a deep frown, a cocky smirk) | 'growl' (the same eyes, a war cry: mouth wide open):
 * ROZWAŁKA's intro close-ups (scene/mayhemIntro.js).
 * Blink: 0 = open, 1 = half-closed eyelid, 2 = fully closed blink.
 * gazeX: -1 | 0 | 1 (subtle glance toward the ball/heading).
 */
export function drawKlocuchFaceFeatures(
  g,
  look = {},
  { expr = 'neutral', blink = 0, gazeX = 0 } = {},
  width = FACE_CANVAS_W,
  height = FACE_CANVAS_H
) {
  const { X, Y, SX, SY } = faceMetrics(width, height);
  const skin = look.skinHex || '#E7B78C';
  const e = String(expr || look.expr || 'neutral').toLowerCase();
  const isJoy = e === 'joy';
  const isCheer = e === 'cheer';
  const isShout = e === 'shout';
  const isEffort = e === 'effort';
  const isFocused = e === 'focused';
  const isShock = e === 'shock';
  const isWince = e === 'wince';
  const isDejected = e === 'dejected';
  const isMenace = e === 'menace';
  const isGrowl = e === 'growl';
  const fierce = isMenace || isGrowl;
  const isWink = e === 'wink'; // a smile and the left eye (screen right) shut: the intro lineup winks at the camera
  const isSmile = isWink || /smile|happy|grin/.test(e);

  // Subtle rosy flush on joyful celebrations / intense effort
  if (isJoy || isCheer || isEffort || fierce) {
    g.save();
    g.fillStyle = fierce ? 'rgba(190, 40, 30, 0.2)' : isEffort ? 'rgba(215, 72, 62, 0.14)' : 'rgba(235, 92, 92, 0.18)';
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.ellipse(X(sx * 0.185), Y(-0.055), SX(0.052), SY(0.032), 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  // --- MOUTH ---
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#2a1712';
  g.lineWidth = SY(0.018);

  if (isJoy || isCheer) {
    // Big beaming open 'D' grin with bright white top teeth & pink tongue
    g.fillStyle = '#3a0f0f';
    g.beginPath();
    const mw = isJoy ? 0.102 : 0.092;
    const myTop = isJoy ? -0.104 : -0.11;
    const myBot = isJoy ? -0.214 : -0.204;
    g.moveTo(X(-mw), Y(myTop));
    g.quadraticCurveTo(X(0), Y(myTop - 0.014), X(mw), Y(myTop));
    g.quadraticCurveTo(X(mw * 0.8), Y(myBot), X(0), Y(myBot));
    g.quadraticCurveTo(X(-mw * 0.8), Y(myBot), X(-mw), Y(myTop));
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    // White top teeth strip
    g.fillStyle = '#fbfbfc';
    g.fillRect(X(-mw), Y(myTop), SX(mw * 2), SY(0.03));
    // Pink tongue at bottom
    g.fillStyle = '#d85a68';
    g.beginPath();
    g.ellipse(X(0), Y(myBot + 0.014), SX(0.045), SY(0.022), 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.stroke();
  } else if (isShout) {
    g.fillStyle = '#3a0f0f';
    g.beginPath();
    g.ellipse(X(0), Y(-0.145), SX(0.044), SY(0.052), 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c4505c';
    g.beginPath();
    g.ellipse(X(0), Y(-0.175), SX(0.032), SY(0.016), 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else if (isGrowl) {
    // A war cry: a wide open mouth, its top arched and the corners pulled down, one clean strip of
    // upper teeth and the tongue (a cartoon roar, not a row of bared fangs)
    const mw = 0.098;
    const top = -0.118;
    const bot = -0.222;
    g.fillStyle = '#3a0f0f';
    g.beginPath();
    g.moveTo(X(-mw), Y(top - 0.016));
    g.quadraticCurveTo(X(0), Y(top + 0.012), X(mw), Y(top - 0.016));
    g.quadraticCurveTo(X(mw * 0.78), Y(bot), X(0), Y(bot));
    g.quadraticCurveTo(X(-mw * 0.78), Y(bot), X(-mw), Y(top - 0.016));
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = '#fbfbfc';
    g.fillRect(X(-mw), Y(top + 0.02), SX(mw * 2), SY(0.044));
    g.fillStyle = '#d85a68';
    g.beginPath();
    g.ellipse(X(0), Y(bot + 0.012), SX(0.046), SY(0.024), 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.lineWidth = SY(0.016);
    g.stroke();
  } else if (isMenace) {
    // A cocky smirk: the mouth shut tight, pulled up on one side with a dimple at that corner
    g.lineWidth = SY(0.02);
    g.beginPath();
    g.moveTo(X(-0.078), Y(-0.158));
    g.quadraticCurveTo(X(0.0), Y(-0.17), X(0.07), Y(-0.134));
    g.stroke();
    g.lineWidth = SY(0.013);
    g.beginPath();
    g.moveTo(X(0.062), Y(-0.118));
    g.quadraticCurveTo(X(0.08), Y(-0.13), X(0.078), Y(-0.15));
    g.stroke();
  } else if (isEffort) {
    // Gritted teeth clenched determination! Reads super clearly from camera distance.
    const gw = SX(0.146);
    const gh = SY(0.058);
    const gx = X(0) - gw / 2;
    const gy = Y(-0.148) - gh / 2;
    g.fillStyle = '#f8f9fb';
    g.beginPath();
    g.roundRect(gx, gy, gw, gh, gh * 0.36);
    g.fill();
    g.lineWidth = SY(0.014);
    g.stroke();
    // Crisp bite line + vertical tooth notches
    g.lineWidth = SY(0.009);
    g.beginPath();
    g.moveTo(gx + gw * 0.1, gy + gh * 0.52);
    g.lineTo(gx + gw * 0.9, gy + gh * 0.52);
    for (const frac of [0.33, 0.5, 0.67]) {
      g.moveTo(gx + gw * frac, gy + gh * 0.14);
      g.lineTo(gx + gw * frac, gy + gh * 0.88);
    }
    g.stroke();
  } else if (isShock) {
    // Wide surprised 'O' mouth
    g.fillStyle = '#3a0f0f';
    g.beginPath();
    g.ellipse(X(0), Y(-0.15), SX(0.046), SY(0.056), 0, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = SY(0.016);
    g.stroke();
  } else if (isWince) {
    // Cartoon wavy grimace
    g.lineWidth = SY(0.019);
    g.beginPath();
    g.moveTo(X(-0.088), Y(-0.155));
    g.quadraticCurveTo(X(-0.045), Y(-0.122), X(0), Y(-0.154));
    g.quadraticCurveTo(X(0.045), Y(-0.184), X(0.088), Y(-0.145));
    g.stroke();
  } else if (isDejected) {
    // Clear downturned sad frown
    g.lineWidth = SY(0.019);
    g.beginPath();
    g.moveTo(X(-0.082), Y(-0.168));
    g.quadraticCurveTo(X(0), Y(-0.118), X(0.082), Y(-0.168));
    g.stroke();
  } else if (isFocused) {
    // Tight determined line
    g.lineWidth = SY(0.019);
    g.beginPath();
    g.moveTo(X(-0.068), Y(-0.142));
    g.quadraticCurveTo(X(0.005), Y(-0.136), X(0.072), Y(-0.138));
    g.stroke();
  } else if (isSmile) {
    g.beginPath();
    g.moveTo(X(-0.084), Y(-0.12));
    g.quadraticCurveTo(X(0), Y(-0.18), X(0.084), Y(-0.12));
    g.stroke();
  } else {
    // Confident half-smile
    g.beginPath();
    g.moveTo(X(-0.075), Y(-0.137));
    g.quadraticCurveTo(X(0.01), Y(-0.153), X(0.082), Y(-0.118));
    g.stroke();
  }
  g.restore();

  // --- EYES ---
  const eyeW = 0.072;
  const eyeH = 0.104;
  const eyeY = 0.045;
  const eyeX = 0.118;
  const gazeShift = !isShock && !isWince && !isJoy && blink === 0 ? gazeX * 0.014 : 0;

  for (const sx of [-1, 1]) {
    const cx = X(sx * eyeX + gazeShift);
    const cy = Y(eyeY);
    const w = SX(eyeW);
    const h = SY(eyeH);

    if (isWince) {
      // Classic cartoon > < tight scrunched wincing eyes
      g.save();
      g.strokeStyle = '#1a1411';
      g.lineWidth = SY(0.024);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const dir = sx < 0 ? 1 : -1; // left eye points right '>', right eye points left '<'
      g.beginPath();
      g.moveTo(cx - dir * w * 0.55, cy - h * 0.34);
      g.lineTo(cx + dir * w * 0.45, cy);
      g.lineTo(cx - dir * w * 0.55, cy + h * 0.34);
      g.stroke();
      g.restore();
      continue;
    }

    if (isJoy) {
      // Happy smiling ^ ^ eyes!
      g.save();
      g.strokeStyle = '#1a1411';
      g.lineWidth = SY(0.026);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - w * 0.62, cy + h * 0.16);
      g.quadraticCurveTo(cx, cy - h * 0.48, cx + w * 0.62, cy + h * 0.16);
      g.stroke();
      g.restore();
      continue;
    }

    if (blink >= 2 || (isWink && sx > 0)) {
      // Fully closed blink eyelid! (a wink: one eye only)
      g.save();
      g.strokeStyle = '#1a1411';
      g.lineWidth = SY(0.022);
      g.lineCap = 'round';
      g.beginPath();
      const curveY = isCheer || isSmile ? -h * 0.16 : h * 0.22;
      g.moveTo(cx - w * 0.62, cy + h * 0.06);
      g.quadraticCurveTo(cx, cy + curveY, cx + w * 0.62, cy + h * 0.06);
      g.stroke();
      g.restore();
      continue;
    }

    if (isShock) {
      // Wide white sclera + crisp dark pupil + bright glint
      const rx = w * 0.68;
      const ry = h * 0.56;
      g.save();
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#1a1411';
      g.lineWidth = SY(0.014);
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#1a1411';
      g.beginPath();
      g.arc(cx, cy, rx * 0.48, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx + rx * 0.16, cy - ry * 0.18, rx * 0.17, 0, Math.PI * 2);
      g.fill();
      g.restore();
      continue;
    }

    // Standard / focused / effort / cheer / dejected eye capsule
    const effH = fierce ? h * 0.64 : isEffort ? h * 0.78 : isFocused ? h * 0.9 : isCheer ? h * 1.06 : h;
    const effCy = fierce ? cy + h * 0.12 : isEffort ? cy + h * 0.08 : cy;
    g.save();
    g.fillStyle = '#1a1411';
    g.beginPath();
    g.roundRect(cx - w / 2, effCy - effH / 2, w, effH, w * 0.45);
    g.fill();

    // Bright specular catchlight (plus secondary micro-glint on cheer/neutral)
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(cx + w * 0.14 + gazeX * w * 0.08, effCy - effH * 0.2, w * (isCheer ? 0.28 : 0.24), 0, Math.PI * 2);
    g.fill();
    if (isCheer || e === 'neutral') {
      g.beginPath();
      g.arc(cx - w * 0.14, effCy + effH * 0.2, w * 0.11, 0, Math.PI * 2);
      g.fill();
    }

    // Half-blink upper eyelid OR dejected/effort upper lid clip
    if (blink === 1) {
      const lidY = effCy - effH * 0.02;
      g.fillStyle = skin;
      g.fillRect(cx - w * 0.72, effCy - effH * 0.65, w * 1.44, lidY - (effCy - effH * 0.65));
      g.strokeStyle = '#1a1411';
      g.lineWidth = SY(0.018);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - w * 0.58, lidY);
      g.quadraticCurveTo(cx, lidY + h * 0.08, cx + w * 0.58, lidY);
      g.stroke();
    } else if (isDejected) {
      // Droopy sad eyelid angled down on outer edge
      g.fillStyle = skin;
      g.beginPath();
      g.moveTo(cx - w * 0.75, effCy - effH * 0.7);
      g.lineTo(cx + w * 0.75, effCy - effH * 0.7);
      g.lineTo(cx + w * 0.75, effCy - effH * (sx < 0 ? 0.02 : 0.34));
      g.lineTo(cx - w * 0.75, effCy - effH * (sx < 0 ? 0.34 : 0.02));
      g.closePath();
      g.fill();
    } else if (isEffort || fierce) {
      // Fierce angled upper lid sloping down inward toward the nose (\ /)
      g.fillStyle = skin;
      g.beginPath();
      g.moveTo(cx - w * 0.75, effCy - effH * 0.7);
      g.lineTo(cx + w * 0.75, effCy - effH * 0.7);
      g.lineTo(cx + w * 0.75, effCy - effH * (sx < 0 ? (fierce ? 0.1 : 0.04) : fierce ? 0.62 : 0.42));
      g.lineTo(cx - w * 0.75, effCy - effH * (sx < 0 ? (fierce ? 0.62 : 0.42) : fierce ? 0.1 : 0.04));
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  // --- EYEBROWS ---
  // In canvas 2D (+X right, +Y down): for left brow (sx=-1) positive rotation tilts inner/nose end DOWN (\);
  // for right brow (sx=+1) negative rotation tilts inner/nose end DOWN (/). So angle = -sx * browTilt
  // makes positive browTilt = fierce inward furrow (\ /), negative browTilt = raised/sad (/ \).
  const browCol = look.browHex || '#2a1a11';
  const stern = /stern|angry|focus/.test(String(look.browStyle || ''));
  let browY = 0.138;
  let browTilt = stern ? 0.18 : -0.05;
  if (fierce) {
    browY = 0.104;
    browTilt = 0.48;
  } else if (isEffort) {
    browY = 0.116;
    browTilt = 0.34;
  } else if (isFocused) {
    browY = 0.126;
    browTilt = 0.2;
  } else if (isJoy || isCheer) {
    browY = 0.16;
    browTilt = -0.14;
  } else if (isShock) {
    browY = 0.172;
    browTilt = -0.16;
  } else if (isWince) {
    browY = 0.118;
    browTilt = 0.28;
  } else if (isDejected) {
    browY = 0.148;
    browTilt = -0.28;
  }

  g.fillStyle = browCol;
  for (const sx of [-1, 1]) {
    g.save();
    g.translate(X(sx * 0.12), Y(browY));
    g.rotate(-sx * browTilt);
    if (sx > 0) g.scale(-1, 1);
    const bw = SX(fierce ? 0.15 : 0.14);
    const bh = SY(fierce ? 0.05 : 0.04) * (look.browK || 1); // (browK: thinner brows, seats/fanFigure.js)
    g.beginPath();
    g.moveTo(-bw / 2, -bh * 0.35);
    g.quadraticCurveTo(0, -bh * 0.75, bw / 2, -bh * 0.5);
    g.lineTo(bw / 2, bh * 0.5);
    g.quadraticCurveTo(0, bh * 0.35, -bw / 2, bh * 0.25);
    g.closePath();
    g.fill();
    g.restore();
  }
}

/**
 * Live animated face controller for a Klocuch figure. Reuses a pre-rendered static base canvas
 * and repaints ONLY the front-face rect when (expr, blink, gazeX) changes -> zero per-frame cost!
 */
export function createKlocuchFaceController(
  look = {},
  { maxAnisotropy = 8, width = FACE_CANVAS_W, height = FACE_CANVAS_H, baseCanvas = null } = {}
) {
  const base = baseCanvas || createKlocuchFaceBase(look, { width, height });
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const g = cv.getContext('2d');
  g.drawImage(base, 0, 0, width, height);

  const { fx0, fpw } = faceMetrics(width, height);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  // Dynamic face textures re-upload on blinks/expressions; skipping mipmaps avoids GPU gl.generateMipmap() stalls on mobile.
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 1;

  let curExpr = String(look.expr || 'neutral');
  let curBlink = 0;
  let curGazeX = 0;
  let lastKey = '';

  const setState = ({ expr = curExpr, blink = curBlink, gazeX = curGazeX } = {}) => {
    const ne = String(expr || 'neutral');
    const nb = blink === 2 ? 2 : blink === 1 ? 1 : 0;
    const ng = gazeX > 0 ? 1 : gazeX < 0 ? -1 : 0;
    const key = `${ne}|${nb}|${ng}`;
    if (key === lastKey) return false;
    lastKey = key;
    curExpr = ne;
    curBlink = nb;
    curGazeX = ng;
    // Restore only the front-face strip from the cached static base, then paint dynamic features
    g.drawImage(base, fx0, 0, fpw, height, fx0, 0, fpw, height);
    drawKlocuchFaceFeatures(g, look, { expr: ne, blink: nb, gazeX: ng }, width, height);
    tex.needsUpdate = true;
    return true;
  };

  setState({ expr: curExpr, blink: 0, gazeX: 0 });

  return {
    texture: tex,
    baseCanvas: base,
    setState,
    getState: () => ({ expr: curExpr, blink: curBlink, gazeX: curGazeX }),
    dispose: () => {
      tex.dispose();
    },
  };
}

/**
 * Draws a cartoon face for the Klocuch head. `look` mirrors the roster fields:
 * skinHex, browHex, beard ('none' | 'stubble_very_light' | 'short_beard' | 'full_beard' |
 * 'mustache_*' | 'goatee_*' ...), beardHex, browStyle ('stern' | ...), expr.
 */
export function createKlocuchFaceTexture(look = {}, maxAnisotropy = 8) {
  const cv = createKlocuchFaceBase(look, { width: FACE_CANVAS_W, height: FACE_CANVAS_H });
  const g = cv.getContext('2d');
  drawKlocuchFaceFeatures(g, look, { expr: look.expr || 'neutral', blink: 0, gazeX: 0 }, FACE_CANVAS_W, FACE_CANVAS_H);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Hair styles - soft blocky pieces in head-local space (head bottom at y = 0, top at headH)
// ---------------------------------------------------------------------------------------------
function addHair(head, D, style, mat, shadows) {
  const hw = D.headW;
  const hh = D.headH;
  const hd = D.headD;
  const k = D.headScale * (BASE.headW / REF_W); // thickness scale vs the reference head
  const parts = [];
  // sy < 1 squashes the piece vertically: the corners seen from above keep the head's roundness
  const add = (w, h, d, r, x, y, z, rx = 0, sy = 1, rz = 0) => {
    const m = new THREE.Mesh(roundedBox(w, h / sy, d, r, null, 4), mat);
    m.scale.y = sy;
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.rotation.z = rz;
    m.castShadow = shadows;
    m.name = 'Hair';
    head.add(m);
    parts.push(m);
    return m;
  };
  const s = String(style || 'short_crop');
  // bald (the Wisła coach, scene/coach.js): no hair pieces at all (the face base paints no hairline either)
  if (/bald/.test(s)) return parts;
  const hr = D.headRad + 0.02 * k;
  const buzz = /buzz/.test(s);

  const curls = (y0, n, r) => {
    // a few soft lumps on top read as curls even from the match camera
    const geo = cachedGeo('k_curl|' + DETAIL, () => new THREE.SphereGeometry(1, dseg(14, 7), dseg(10, 5)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.4;
      const c = new THREE.Mesh(geo, mat);
      c.scale.set(r, r * 0.75, r);
      c.position.set(Math.cos(a) * hw * 0.26, y0, Math.sin(a) * hd * 0.24 - 0.02 * k);
      c.castShadow = shadows;
      c.name = 'Hair';
      head.add(c);
      parts.push(c);
    }
  };
  if (/high_top/.test(s)) {
    // rounded high-top: one soft tall block, a bit narrower than the head
    add(hw + 0.03 * k, 0.2 * k, hd + 0.03 * k, hr, 0, hh - 0.04 * k, -0.004, 0, 0.6);
    add(hw * 0.94, 0.36 * k, hd * 0.9, 0.17 * k, 0, hh + 0.12 * k, -0.02 * k);
    curls(hh + 0.3 * k, 6, 0.075 * k);
    return parts;
  }
  if (/afro|curly_top|thick_curly/.test(s)) {
    add(hw + 0.1 * k, 0.26 * k, hd + 0.08 * k, hr + 0.04 * k, 0, hh + 0.0, -0.02 * k, 0, 0.7);
    add(hw + 0.06 * k, hh * 0.42, hd * 0.6, hr, 0, hh * 0.72, -hd * 0.2);
    if (/fringe/.test(s)) add(hw * 0.9, 0.12 * k, 0.14 * k, 0.05 * k, 0, hh - 0.04 * k, hd / 2 - 0.02 * k, 0.15);
    curls(hh + 0.1 * k, 7, 0.085 * k);
    return parts;
  }
  if (/seventies/.test(s)) {
    // 1970s mop (the LEGEND, game/legend.js): straight hair over the ears down to the jaw, a heavy
    // fringe swept to one side over the forehead, a little volume on top
    const sideW = hw + 0.085 * k;
    // crown over the whole top (its lower edge sinks into the sides block)
    add(sideW - 0.06 * k, 0.15 * k, hd + 0.02 * k, hr + 0.04 * k, 0, hh + 0.025 * k, -0.01 * k, 0, 0.55);
    // back and sides in one block: covers the ears, ends at the jaw (a bit lower at the nape)
    const zf = 0.2 * k;
    const zb = -hd / 2 - 0.04 * k;
    const y0 = -0.05 * k;
    const yt = hh + 0.05 * k;
    add(sideW, yt - y0, zf - zb, hr, 0, (yt + y0) / 2, (zf + zb) / 2);
    // curtains framing the face (flush with the sides), flaring out a touch at the bottom
    for (const sx of [-1, 1]) {
      add(0.08 * k, hh - 0.12 * k, 0.24 * k, 0.04 * k, sx * (sideW / 2 - 0.04 * k), hh / 2 + 0.05 * k, hd / 2 - 0.15 * k, 0, 1, sx * 0.04);
    }
    // the fringe swept across the forehead: a long lock coming down on one side, a shorter one from
    // the parting, both tucked in along the head at the top
    add(hw * 0.68, 0.15 * k, 0.09 * k, 0.045 * k, 0.1 * k, hh - 0.1 * k, hd / 2 - 0.005 * k, -0.15, 1, -0.22);
    add(hw * 0.46, 0.12 * k, 0.085 * k, 0.04 * k, -0.19 * k, hh - 0.045 * k, hd / 2 - 0.01 * k, -0.18, 1, -0.12);
    add(hw * 0.55, 0.09 * k, hd * 0.62, 0.045 * k, -0.12 * k, hh + 0.05 * k, hd * 0.1, 0.06, 1, 0.1);
    return parts;
  }
  // crown: follows the soft head shape, a little bigger than the head
  const crownH = (buzz ? 0.1 : 0.15) * k;
  add(hw + 0.025 * k, crownH, hd + 0.025 * k, hr, 0, hh - crownH / 2 + (buzz ? 0.03 : 0.045) * k, -0.004, 0, 0.5);
  // shell over the back and the sides (stops before the ears and the face)
  const shellH = buzz ? hh * 0.36 : hh * 0.46;
  add(hw + 0.03 * k, shellH, hd * 0.78, hr, 0, hh - shellH / 2 + 0.02 * k, -hd * 0.11 - 0.02 * k);
  if (/quiff|fauxhawk|spiky/.test(s)) {
    // swept tuft on one side of the parting
    const q = add(hw * 0.6, 0.15 * k, 0.36 * k, 0.12 * k, 0.07 * k, hh + 0.065 * k, hd / 2 - 0.18 * k, -0.24, 0.6);
    q.rotation.z = -0.1;
  } else if (/fringe/.test(s)) {
    add(hw + 0.03 * k, 0.1 * k, 0.14 * k, 0.045 * k, 0, hh - 0.02 * k, hd / 2 - 0.04 * k, 0.15);
  } else if (/part|swept|slick|wavy/.test(s)) {
    add(hw * 0.62, 0.08 * k, hd * 0.75, 0.04 * k, 0.08 * k, hh + 0.06 * k, 0.0);
  }
  if (/long/.test(s)) add(hw + 0.04 * k, 0.42 * k, 0.18 * k, 0.06 * k, 0, hh - 0.3 * k, -hd / 2 + 0.05 * k);
  return parts;
}

const _bootTexCache = new Map();
function bootSideTexture(base, s1, s2) {
  const key = base + s1 + s2;
  if (_bootTexCache.has(key)) return _bootTexCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 96);
  // two slanted stripes (image left = toe), like the boot print of the kit textures
  g.lineCap = 'round';
  g.lineWidth = 20;
  g.strokeStyle = s1;
  g.beginPath();
  g.moveTo(84, 84);
  g.lineTo(136, 16);
  g.stroke();
  g.strokeStyle = s2;
  g.beginPath();
  g.moveTo(128, 84);
  g.lineTo(180, 16);
  g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  _bootTexCache.set(key, t);
  return t;
}

/** Geometry with every UV pinned to one texel (solid colour sampled from a kit print). */
function solidUv(geo, u, v) {
  const g = geo.clone();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Figure
// ---------------------------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {object} o.textures  { torsoFront, torsoBack, legsFront, legsBack, sleeveL, sleeveR, face? }
 * @param {object} o.colors    { skin, hair, jersey, glove?, boot?, bootStripe?, sole?, collar? }
 * @param {object} o.look      roster entry fields: hairStyle, beard, beardHex, browHex, browStyle, expr, skinHex
 * @param {'standard'|'bighead'} [o.preset]
 * @param {object} [o.dims]    dimension overrides, e.g. { headScale: 1.2 }
 * @param {boolean} [o.gloves] goalkeeper gloves on the mitten hands
 * @param {boolean} [o.longSleeves] jersey down to the wrists (goalkeepers)
 * @param {boolean} [o.merge] bake each rigid body part into one mesh per material (default true)
 * @param {boolean} [o.skin] draw the merged parts as one rigidly skinned mesh per material across
 *   the whole figure (default true, needs merge; see skinFigureParts)
 * @param {boolean} [o.shadowProxy] with skin: cast the whole figure's shadow from one skinned mesh
 *   instead of every part (default true; see addShadowProxy)
 * @returns {{ root: THREE.Group, nodes: object, materials: THREE.Material[], dims: object, rig: object }}
 */
export function buildKlocuchFigure(options = {}) {
  const {
    textures = {},
    colors = {},
    look = {},
    preset = 'standard',
    dims = {},
    gloves = false,
    longSleeves = false,
    stump = null, // AMP FUTBOL: { leg: 'L'|'R' } ends that leg above the knee, { arm: 'L'|'R' } that arm, its end under the shirt
    castShadow = true,
    merge = true,
    skin = true,
    shadowProxy = true,
    kitAtlas = true, // the kit prints may share one atlas texture (setKlocuchKitAtlas; needs skin)
    lod = false, // also build the lighter game copy (setKlocuchLodDetail, setKlocuchLod; needs skin)
    maxAnisotropy = 8,
    height = 2.35, // final height incl. hair (game units); null = natural size
    reuseMaterials = null, // (internal: the lighter copy is built from the first build's materials, in order)
  } = options;
  const D = klocuchDims(preset, dims);
  const scale = height ? height / D.height : 1;
  const materials = [];
  const envMap = klocuchPlasticEnv();
  let reuseAt = 0;
  const mat = (opts) => {
    if (reuseMaterials) {
      const m = reuseMaterials[reuseAt++];
      materials.push(m);
      return m;
    }
    const m = new THREE.MeshStandardMaterial({
      roughness: 0.13,
      metalness: 0.02,
      envMap,
      envMapIntensity: PLASTIC_ENV_INTENSITY,
      ...opts,
    });
    m.onBeforeCompile = patchKlocuchWeather; // raindrops / settling snow (KLOCUCH_WEATHER)
    materials.push(m);
    return m;
  };
  const skinHex = colors.skin || look.skinHex || '#E7B78C';
  const jerseyHex = colors.jersey || '#A60615';
  // moulded ABS: low roughness everywhere, the stadium lights glint off it (klocuchPlasticEnv)
  const mSkin = mat({ color: skinHex, roughness: 0.14 });
  const mJersey = mat({ color: jerseyHex, roughness: 0.13 });
  const mHair = mat({ color: colors.hair || look.hairHex || '#2a1a10', roughness: 0.2 });
  const mHand = gloves ? mat({ color: colors.glove || '#1B2028', roughness: 0.4 }) : mSkin;
  const mBoot = mat({ color: colors.boot || '#F4F5F7', roughness: 0.12 });
  const mCollar = mat({ color: colors.bootStripe2 || '#2B2F36', roughness: 0.26 });
  const mSole = mat({ color: colors.sole || '#15171c', roughness: 0.45 });
  const mBootSide = mat({
    map: bootSideTexture(colors.boot || '#F4F5F7', colors.bootStripe || '#A60615', colors.bootStripe2 || '#2B2F36'),
    color: 0xffffff,
    roughness: 0.22,
  });
  const tmat = (map, fallback) => (map ? mat({ map, color: 0xffffff, roughness: 0.13 }) : fallback);
  const mTorsoF = tmat(textures.torsoFront, mJersey);
  const mTorsoB = tmat(textures.torsoBack, mJersey);
  const mLegsF = tmat(textures.legsFront, mBoot);
  const mLegsB = tmat(textures.legsBack, mBoot);
  const mSleeveL = tmat(textures.sleeveL, mJersey);
  const mSleeveR = tmat(textures.sleeveR, mJersey);
  // the prints the kit atlas may collect (a missing print falls back to a shared plain material: no slot)
  for (const [slot, m] of [['torsoF', mTorsoF], ['torsoB', mTorsoB], ['legsF', mLegsF], ['legsB', mLegsB], ['sleeveL', mSleeveL], ['sleeveR', mSleeveR], ['boot', mBootSide]]) {
    if (m.map && !m.userData.kitSlot) m.userData.kitSlot = slot;
  }
  const faceTex =
    textures.face || createKlocuchFaceTexture({ ...look, skinHex, hairHex: colors.hair || look.hairHex }, maxAnisotropy);
  const mFace = mat({ map: faceTex, color: 0xffffff, roughness: 0.16 });

  const mesh = (geo, m, name) => {
    const o = new THREE.Mesh(geo, m);
    o.name = name;
    o.castShadow = castShadow;
    o.receiveShadow = true;
    return o;
  };

  const root = new THREE.Group();
  root.name = 'KlocuchRoot';
  root.scale.setScalar(scale);

  // ---- hips (waist of the shorts): front/back print = top band of the legs texture
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.y = D.hipY;
  root.add(hips);
  const hv1 = 0.17;
  const hipsGeo = roundedBox(D.hipsW, D.hipsH, D.hipsD, 0.07, [
    [0.985, 0.03, 1.0, hv1], // +X side: strip at the right edge
    [0.0, 0.03, 0.015, hv1], // -X side
    [0.47, 0.2, 0.53, 0.3], // top (hidden)
    [0.47, 0.2, 0.53, 0.3], // bottom: plain shorts
    [0.0, 0.0, 1.0, hv1], // front
    [1.0, 0.0, 0.0, hv1], // back (mirrored so it lines up with the legs)
  ]);
  const hipsMesh = mesh(hipsGeo, [mLegsF, mLegsF, mLegsF, mLegsF, mLegsF, mLegsB], 'HipsMesh');
  hipsMesh.position.y = D.hipsY - D.hipY;
  hips.add(hipsMesh);

  // ---- legs: round hip joint + thigh (shorts) + narrower shin (knee, sock) + boot
  const hipsBottom = D.hipsY - D.hipsH / 2;
  const thighTop = D.hipY;
  const thighBottom = D.kneeY - 0.02;
  const vKnee = 0.4; // bottom of the shorts in the legs print
  // choose the top v so the print runs on from the bottom of the hips block (v = hv1)
  const fr = (thighTop - hipsBottom) / (thighTop - thighBottom);
  const vThighTop = (hv1 - fr * vKnee) / (1 - fr);
  const shinTop = D.kneeY + 0.03;
  const vSock = 0.71;
  const makeLeg = (side) => {
    // side: +1 = figure's left (+X, right half of the texture), -1 = right
    const leg = new THREE.Group();
    leg.name = side > 0 ? 'Leg_L' : 'Leg_R';
    leg.position.set(side * D.hipX, 0, 0);
    const u0 = side > 0 ? 0.552 : 0.0;
    const u1 = side > 0 ? 1.0 : 0.448;
    const outerEdge = side > 0 ? [0.985, 1.0] : [0.0, 0.015];
    const innerEdge = side > 0 ? [0.552, 0.567] : [0.433, 0.448];
    const pxEdge = side > 0 ? outerEdge : innerEdge;
    const nxEdge = side > 0 ? innerEdge : outerEdge;
    const bu0 = side > 0 ? 0.448 : 1.0;
    const bu1 = side > 0 ? 0.0 : 0.552;
    const rects = (v0, v1, du) => [
      [pxEdge[0], v0, pxEdge[1], v1],
      [nxEdge[0], v0, nxEdge[1], v1],
      [u0 + 0.1, v0, u1 - 0.1, v0 + 0.02],
      [u0 + 0.1, v1 - 0.02, u1 - 0.1, v1],
      [u0 + du, v0, u1 - du, v1],
      [bu0 - (side > 0 ? du : -du), v0, bu1 + (side > 0 ? du : -du), v1],
    ];
    const mats = [mLegsF, mLegsF, mLegsF, mLegsF, mLegsF, mLegsB];
    const amputated = stump?.leg === (side > 0 ? 'L' : 'R');
    // hip joint: a shorts-coloured roller centred on the pivot, so the thigh never pokes out
    const joint = mesh(
      cachedGeo(`k_hipjoint|${D.thighW}|${D.thighD}|${DETAIL}`, () => {
        const c = new THREE.CylinderGeometry(D.thighD / 2, D.thighD / 2, D.thighW - 0.03, dseg(24, 10), 1);
        c.rotateZ(Math.PI / 2);
        return solidUv(c, 0.5, 0.25);
      }),
      mLegsF,
      leg.name + '_Hip'
    );
    leg.add(joint);
    // the residual limb: a shorter shorts leg with the rounded end of the thigh under its hem
    const hem = amputated ? D.kneeY + 0.15 : thighBottom;
    const vHem = vThighTop + (vKnee - vThighTop) * ((thighTop - hem) / (thighTop - thighBottom));
    const prints = rects(vThighTop, vHem, 0);
    if (amputated) prints[3] = prints[4] = prints[2]; // the hem would cut the shorts number in half: plain cloth
    const thigh = mesh(roundedBox(D.thighW, thighTop - hem, D.thighD, 0.07, prints), mats, leg.name + '_Thigh');
    thigh.position.y = (thighTop + hem) / 2 - D.hipY;
    leg.add(thigh);
    if (amputated) {
      // (knee and ankle stay as empty nodes, so the pose code needs no special case)
      const end = mesh(roundedBox(D.thighW - 0.07, 0.25, D.thighD - 0.07, 0.122), mSkin, leg.name + '_Stump');
      end.position.y = hem - 0.07 - D.hipY;
      leg.add(end);
      const knee = new THREE.Group();
      knee.name = leg.name + '_Knee';
      knee.position.y = D.kneePivotY - D.hipY;
      leg.add(knee);
      const ankle = new THREE.Group();
      ankle.name = leg.name + '_Ankle';
      ankle.position.y = D.ankleY - D.kneePivotY;
      knee.add(ankle);
      hips.add(leg);
      return { leg, knee, ankle };
    }
    // knee: pivot in the thigh / shin overlap; the shin, the knee cap and the boot hang on it
    const knee = new THREE.Group();
    knee.name = leg.name + '_Knee';
    knee.position.y = D.kneePivotY - D.hipY;
    leg.add(knee);
    const shin = mesh(roundedBox(D.shinW, shinTop - D.legBottomY, D.shinD, 0.075, rects(vKnee + 0.005, vSock, 0.03)), mats, leg.name + '_Shin');
    shin.position.y = (shinTop + D.legBottomY) / 2 - D.kneePivotY;
    knee.add(shin);
    // knee cap: a skin roller (colour from the knee band of the legs print) hidden inside the thigh /
    // shin overlap while the leg is straight, it fills the front of the knee as it bends
    const capR = Math.min(D.shinD, D.thighD) / 2 - 0.025;
    const kneeCap = mesh(
      cachedGeo(`k_knee|${capR}|${D.shinW}|${side}|${DETAIL}`, () => {
        const c = new THREE.CylinderGeometry(capR, capR, D.shinW - 0.08, dseg(20, 10), 1);
        c.rotateZ(Math.PI / 2);
        return solidUv(c, side > 0 ? 0.9 : 0.1, 0.45);
      }),
      mLegsF,
      leg.name + '_KneeCap'
    );
    knee.add(kneeCap);
    // ankle: inside the boot shaft; the boot hangs on it
    const ankle = new THREE.Group();
    ankle.name = leg.name + '_Ankle';
    ankle.position.y = D.ankleY - D.kneePivotY;
    knee.add(ankle);

    // boot
    const boot = new THREE.Group();
    boot.name = leg.name + '_Boot';
    boot.position.set(0, -D.ankleY, D.bootZ);
    ankle.add(boot);
    const sole = mesh(roundedBox(D.bootW - 0.02, D.soleH, D.bootD - 0.035, 0.022, null, 2), mSole, 'Sole');
    sole.position.y = D.soleH / 2;
    boot.add(sole);
    const bootGeo = roundedBox(D.bootW, D.bootH, D.bootD, 0.065, [[0, 0, 1, 1], [1, 0, 0, 1], null, null, null, null]);
    const body = mesh(bootGeo, [mBootSide, mBootSide, mBoot, mBoot, mBoot, mBoot], 'Boot');
    body.position.y = D.soleH - 0.012 + D.bootH / 2;
    boot.add(body);
    const collar = mesh(roundedBox(D.shinW + 0.025, 0.045, D.shinD + 0.025, 0.022, null, 2), mCollar, 'BootCollar');
    collar.position.set(0, D.soleH + D.bootH - 0.02, -D.bootZ);
    boot.add(collar);
    hips.add(leg);
    return { leg, knee, ankle };
  };
  const { leg: legL, knee: kneeL, ankle: ankleL } = makeLeg(1);
  const { leg: legR, knee: kneeR, ankle: ankleR } = makeLeg(-1);

  // ---- torso
  const torso = new THREE.Group();
  torso.name = 'Torso';
  torso.position.y = D.torsoBottomY - D.hipY;
  hips.add(torso);
  const tGeo = torsoGeometry(D, [null, null, null, null, [0.03, 0.0, 0.97, 0.95], [0.03, 0.0, 0.97, 0.93]]);
  const torsoMesh = mesh(tGeo, [mJersey, mJersey, mJersey, mJersey, mTorsoF, mTorsoB], 'TorsoMesh');
  torsoMesh.position.y = D.torsoH / 2;
  torso.add(torsoMesh);
  // optional polo collar: a thin band on the shoulders line that peeks out under the head
  let polo = null;
  if (colors.collar) {
    polo = mesh(
      roundedBox(D.headW * 0.86, 0.06, D.torsoD + 0.03, 0.028),
      mat({ color: colors.collar, roughness: 0.38 }),
      'PoloCollar'
    );
    polo.position.y = D.torsoH - 0.012;
    torso.add(polo);
  }

  // ---- arms
  const makeArm = (side) => {
    const arm = new THREE.Group();
    arm.name = side > 0 ? 'Arm_L' : 'Arm_R';
    arm.position.set(side * D.shoulderX, D.shoulderY - D.torsoBottomY, 0);
    // rest splay lives on an inner group so poses (rotation.z on the arm node) add on top of it
    const inner = new THREE.Group();
    inner.rotation.z = side * D.armSplay;
    arm.add(inner);
    const sm = side > 0 ? mSleeveL : mSleeveR;
    const plain = side > 0 ? [0.8, 0.0, 0.97, 0.85] : [0.03, 0.0, 0.2, 0.85];
    const cuff = side > 0 ? [0.8, 0.0, 0.97, 1.0] : [0.03, 0.0, 0.2, 1.0];
    const outer = side > 0 ? [0.12, 0.0, 0.74, 1.0] : [0.26, 0.0, 0.88, 1.0];
    // round shoulder pad (carries the sleeve badge on its outer face)
    const pad = mesh(
      roundedBox(D.padW, D.padH, D.padD, 0.11, [
        side > 0 ? [outer[0], 0.0, outer[2], 0.55] : plain,
        side > 0 ? plain : [outer[0], 0.0, outer[2], 0.55],
        plain,
        plain,
        plain,
        plain,
      ]),
      sm,
      arm.name + '_Shoulder'
    );
    pad.position.y = 0.02;
    inner.add(pad);
    if (stump?.arm === (side > 0 ? 'L' : 'R')) {
      // the residual limb stays under the shirt: no sleeve sticks out, only the shoulder pad is left, much smaller
      // and drawn in against the torso; no elbow, no hand (both stay as empty nodes, so the pose code needs
      // no special case)
      pad.scale.set(0.55, 0.84, 0.84);
      pad.position.set(-side * 0.125, -0.005, 0);
      const hand = new THREE.Group();
      hand.name = side > 0 ? 'Hand_L' : 'Hand_R';
      hand.position.y = -D.padH / 2;
      inner.add(hand);
      torso.add(arm);
      return { arm, hand, elbow: null };
    }
    const sleeveH = longSleeves ? D.sleeveH + D.foreH - 0.02 : D.sleeveH;
    const sGeo = roundedBox(D.sleeveW, sleeveH, D.sleeveD, 0.065, [
      side > 0 ? [outer[0], 0.45, outer[2], 1.0] : cuff,
      side > 0 ? cuff : [outer[0], 0.45, outer[2], 1.0],
      plain,
      [plain[0], 0.95, plain[2], 1.0],
      cuff,
      cuff,
    ]);
    const sleeve = mesh(sGeo, sm, arm.name + '_Sleeve');
    sleeve.position.y = -0.04 - sleeveH / 2;
    inner.add(sleeve);
    const wristY = -0.04 - D.sleeveH - D.foreH + 0.07;
    // elbow (short sleeves only): pivot in the sleeve / forearm overlap; forearm, elbow ball and hand
    // hang on it. A long keeper sleeve stays one straight piece (no elbow node).
    let elbow = null;
    let elbowY = 0;
    if (!longSleeves) {
      elbow = new THREE.Group();
      elbow.name = arm.name + '_Elbow';
      elbowY = D.elbowY;
      elbow.position.y = elbowY;
      inner.add(elbow);
      const fore = mesh(roundedBox(D.foreW, D.foreH, D.foreD, 0.075), mSkin, arm.name + '_Forearm');
      fore.position.y = -0.04 - D.sleeveH - D.foreH / 2 + 0.06 - elbowY;
      elbow.add(fore);
      const ball = mesh(
        cachedGeo('k_elbow|' + DETAIL, () => new THREE.SphereGeometry(0.082, dseg(16, 8), dseg(12, 6))),
        mSkin,
        arm.name + '_ElbowBall'
      );
      elbow.add(ball);
    }
    // wrist pivot at the bottom of the forearm; the mitten hangs from it with the palm toward the
    // body and the thumb pointing forward
    const hand = new THREE.Group();
    hand.name = side > 0 ? 'Hand_L' : 'Hand_R';
    hand.position.y = wristY - elbowY;
    const palm = mesh(
      cachedGeo(`k_mitten|${D.mitW}|${D.mitH}|${D.mitD}|${DETAIL}`, () => roundedBox(D.mitW, D.mitH, D.mitD, 0.072, null, 4)),
      mHand,
      hand.name + '_Mitten'
    );
    palm.position.set(-side * 0.005, -D.mitH / 2 + 0.035, -0.01);
    palm.rotation.x = 0.08;
    hand.add(palm);
    const thumb = mesh(
      cachedGeo('k_thumb|' + DETAIL, () => new THREE.CapsuleGeometry(0.05, 0.06, dseg(6, 3), dseg(12, 6))),
      mHand,
      hand.name + '_Thumb'
    );
    thumb.position.set(-side * 0.015, -0.085, D.mitD / 2 - 0.005);
    thumb.rotation.set(0.6, 0, side * 0.22);
    hand.add(thumb);
    (elbow || inner).add(hand);
    torso.add(arm);
    return { arm, hand, elbow };
  };
  const { arm: armL, hand: handL, elbow: elbowL } = makeArm(1);
  const { arm: armR, hand: handR, elbow: elbowR } = makeArm(-1);

  // ---- head
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.y = D.headY - D.torsoBottomY;
  head.rotation.order = 'YXZ'; // nod about the head's own side axis after the yaw
  torso.add(head);
  const sideU = FACE_SIDE_PX / FACE_CANVAS_W;
  const hGeo = roundedBox(D.headW, D.headH, D.headD, D.headRad, [
    [1 - sideU, 0, 1, 1], // +X side (figure's left): image-left = front
    [0, 0, sideU, 1], // -X side: image-right = front
    [0.5, 0.02, 0.5, 0.02], // top: hair colour (painted hairline area)
    [0.5, 0.98, 0.5, 0.98],
    [sideU, 0, 1 - sideU, 1], // front
    [0.004, 0, 0.008, 1], // back: thin strip from the back edge of a side (hair on top, skin at the nape)
  ], 5);
  const headMesh = mesh(hGeo, mFace, 'HeadMesh');
  headMesh.position.y = D.headH / 2 + 0.005;
  head.add(headMesh);
  // small rounded ears, half sunk into the head
  const ek = D.headScale;
  const earGeo = cachedGeo('k_ear|' + DETAIL, () => new THREE.SphereGeometry(1, dseg(16, 8), dseg(12, 6)));
  for (const sx of [-1, 1]) {
    const ear = mesh(earGeo, mSkin, 'Ear');
    ear.scale.set(0.04 * ek, 0.072 * ek, 0.058 * ek);
    ear.position.set(sx * (D.headW / 2 - 0.006), D.headH * 0.43, -0.03 * ek);
    head.add(ear);
  }
  addHair(head, D, look.hairStyle, mHair, castShadow);

  const nodes = { hips, legL, legR, kneeL, kneeR, ankleL, ankleR, torso, polo, armL, armR, elbowL, elbowR, handL, handR, head };
  // every rig node is a pivot of its own (anything the poses rotate); polo stays a separate mesh
  // (the intro hides it on the referee)
  const pivots = [root, ...Object.values(nodes).filter((n) => n && n !== polo)];
  if (merge) mergeRigidParts(root, pivots, [polo]);
  if (merge && skin && lod && !reuseMaterials && LOD_DETAIL > 0 && LOD_DETAIL < DETAIL) {
    // the lighter game copy: the same figure once more with fewer segments, from the same materials;
    // each merged part remembers its lighter geometry and skinFigureParts bakes a second set from them
    const full = DETAIL;
    DETAIL = LOD_DETAIL;
    try {
      const low = buildKlocuchFigure({
        ...options,
        textures: { ...textures, face: faceTex },
        castShadow: false,
        skin: false,
        reuseMaterials: materials.slice(),
      });
      pairLodGeometry(pivots, low.pivots);
    } catch (err) {
      console.warn('[klocuch] no lighter copy of this figure:', err);
    } finally {
      DETAIL = full;
    }
  }
  if (merge && skin) {
    const rig = figureSkeleton(root, pivots);
    if (castShadow && shadowProxy) addShadowProxy(rig, D.height);
    skinFigureParts(rig, [polo], D.height, { kitAtlas, materials, maxAnisotropy });
  }

  return {
    root,
    nodes,
    materials,
    // the materials a re-dress swaps (game/legend.js): skin, hair, the kit prints, the face
    parts: { mSkin, mHair, mTorsoF, mTorsoB, mLegsF, mLegsB, mFace },
    faceTexture: textures.face ? null : faceTex,
    dims: D,
    scale,
    rig: klocuchRig(D, scale), // final (scaled) units, same shape as RIG / BODY_PTS in playerMesh.js
    pivots,
  };
}

/** Each merged part of a figure (one per pivot and material) gets the geometry of the same part of its lighter build. */
function pairLodGeometry(pivots, lowPivots) {
  if (!lowPivots || pivots.length !== lowPivots.length) return;
  pivots.forEach((pivot, i) => {
    const low = new Map();
    for (const c of lowPivots[i].children) {
      if (c.isMesh && c.userData.ownGeometry && !Array.isArray(c.material)) low.set(c.material, c.geometry);
    }
    for (const c of pivot.children) {
      if (!c.isMesh || !c.userData.ownGeometry || Array.isArray(c.material)) continue;
      const g = low.get(c.material);
      if (g) c.userData.lodGeometry = g;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Draw-call merge: the figure is ~75 meshes / material groups (each a draw call, twice with the
// shadow pass). Everything that moves rigidly with one pivot (root + every rig node: hips, legs,
// knees, ankles, torso, arms, elbows, hands, head) is baked into one mesh per material under that
// pivot: same triangles, materials, node hierarchy and names the game code looks at (Boot*,
// Sole*, the hand / skin material).
// ---------------------------------------------------------------------------------------------
const MERGE_ATTRS = ['position', 'normal', 'uv'];

/** Triangles [start, start + count) of `geo` (index order) as a compact indexed geometry. */
function extractRange(geo, start, count) {
  const index = geo.index ? geo.index.array : null;
  const remap = new Map();
  const data = MERGE_ATTRS.map(() => []);
  const attrs = MERGE_ATTRS.map((a) => geo.getAttribute(a));
  const idx = [];
  for (let t = start; t < start + count; t++) {
    const v = index ? index[t] : t;
    let n = remap.get(v);
    if (n === undefined) {
      n = remap.size;
      remap.set(v, n);
      attrs.forEach((a, k) => {
        for (let c = 0; c < a.itemSize; c++) data[k].push(a.array[v * a.itemSize + c]);
      });
    }
    idx.push(n);
  }
  const out = new THREE.BufferGeometry();
  attrs.forEach((a, k) => out.setAttribute(MERGE_ATTRS[k], new THREE.Float32BufferAttribute(data[k], a.itemSize)));
  out.setIndex(idx);
  return out;
}

function mergeRigidParts(root, pivotList, keep = []) {
  const pivots = new Set(pivotList.filter(Boolean));
  const skip = new Set(keep.filter(Boolean));
  root.updateMatrixWorld(true);
  const byPivot = new Map(); // pivot -> Map(material -> { geos, names, cast, receive })
  const merged = [];
  const inv = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || skip.has(o) || !o.geometry) return;
    const geo = o.geometry;
    if (!MERGE_ATTRS.every((a) => geo.getAttribute(a)?.isBufferAttribute && !geo.getAttribute(a).isInterleavedBufferAttribute)) return;
    let pivot = o.parent;
    while (pivot && !pivots.has(pivot)) pivot = pivot.parent;
    if (!pivot) return;
    const rel = new THREE.Matrix4().multiplyMatrices(inv.copy(pivot.matrixWorld).invert(), o.matrixWorld);
    const total = geo.index ? geo.index.count : geo.getAttribute('position').count;
    const pieces =
      Array.isArray(o.material) && geo.groups.length
        ? geo.groups.map((g) => [o.material[g.materialIndex], g.start, Math.min(g.count, total - g.start)])
        : [[Array.isArray(o.material) ? o.material[0] : o.material, 0, total]];
    let mats = byPivot.get(pivot);
    if (!mats) byPivot.set(pivot, (mats = new Map()));
    for (const [m, start, count] of pieces) {
      if (!m || count <= 0) continue;
      const part = extractRange(geo, start, count).applyMatrix4(rel);
      let e = mats.get(m);
      if (!e) mats.set(m, (e = { geos: [], names: [], cast: false, receive: false }));
      e.geos.push(part);
      if (!e.names.includes(o.name)) e.names.push(o.name);
      e.cast ||= o.castShadow;
      e.receive ||= o.receiveShadow;
    }
    merged.push(o);
  });
  for (const o of merged) o.parent.remove(o); // geometries may be shared (cachedGeo): not disposed
  for (const [pivot, mats] of byPivot) {
    for (const [m, e] of mats) {
      const geo = e.geos.length === 1 ? e.geos[0] : mergeGeometries(e.geos);
      if (e.geos.length > 1) e.geos.forEach((g) => g.dispose());
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, m);
      mesh.userData.ownGeometry = true; // per-figure geometry: disposed with the figure
      mesh.name = e.names.join('+');
      mesh.castShadow = e.cast;
      mesh.receiveShadow = e.receive;
      pivot.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Rigid skinning: even merged per pivot, a figure is ~30 meshes (one per pivot and material), each
// a draw call, and every one was drawn a second time into the shadow map: ~750 draw calls for 12
// players, the biggest cost on phones. The pivots the poses rotate become the bones of one
// skeleton (weight 1 per vertex, so it follows every pose with no animation changes):
//   - skinFigureParts: one skinned mesh per material across the whole figure (~14 instead of ~30).
//     The per-pivot meshes stay in the tree, hidden, as the source: code that reads them (hand
//     colour, Boot* / Sole* names) still works, and code that re-dresses them (refereeVisual) calls
//     refreshKlocuchSkin(root) to rebuild the skinned meshes from their current materials.
//   - addShadowProxy: ONE skinned mesh of every shadow-casting part that only draws into the
//     shadow map (its draw range is emptied for the camera pass in onBeforeRender and restored in
//     onBeforeShadow).
// A hidden pivot (keeper arms broken off by the super shot) collapses to a point in the skeleton,
// so its parts and their shadow disappear with it.
// ---------------------------------------------------------------------------------------------
// (also on the stadium's day shadow proxies, dayLight.js: the same "shadow map only" switch covers them)
export const SHADOW_PROXY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
// (their own depth material: with three.js's one shared with the plain casters every switch looked the shader up again)
export const SHADOW_DEPTH_MAT = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

// ---------------------------------------------------------------- weather on the plastic
// Rain: water drops sit on every face (they ride along with the figure: placed in the mesh's own
// space), each one a darker refracting bead with a bright glint and a lit lower rim; they come and
// go, and on the upright faces they are taller. Snow: settles on whatever faces up in the world
// (hair, shoulders, arms, boot tops) with a broken edge, plus stray flakes stuck to the sides.
// One shared set of uniforms (scene/weather.js drives them), patched into every figure material
// once, so changing the weather never recompiles anything.
export const KLOCUCH_WEATHER = {
  uKfWet: { value: 0 },
  uKfSnow: { value: 0 },
  uKfTime: { value: 0 },
};
// ŚWIATŁO KONTUROWE: the lamps behind the play draw a bright edge round every minifig, so he stands out from the
// grass on every device (Ultra's stadium reflection adds its own on top). In view space: whatever the camera, the
// light comes from behind him; left / right have a colour each (dayLight.js sets the mood, world.js switches it off
// in the menus). Zero = the shader skips it.
export const KLOCUCH_RIM = {
  uKfRimL: { value: new THREE.Color(0, 0, 0) },
  uKfRimR: { value: new THREE.Color(0, 0, 0) },
};
const KF_RIM_PARS = /* glsl */ `
uniform vec3 uKfRimL;
uniform vec3 uKfRimR;`;
const KF_RIM_FRAG = /* glsl */ `
if (uKfRimL.g + uKfRimR.g > 0.001) {
  float kfE = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  kfE = kfE * kfE * (0.35 + 0.65 * kfE);
  float kfUp = smoothstep(-0.3, 0.5, normal.y + abs(normal.x) * 0.55);
  outgoingLight += mix(uKfRimL, uKfRimR, smoothstep(-0.45, 0.45, normal.x)) * (kfE * kfUp) * (0.35 + 0.65 * sqrt(clamp(diffuseColor.rgb, 0.0, 1.0)));
}`;
const KF_WX_VERT = /* glsl */ `
varying vec3 vKfP;
varying vec3 vKfN;`;
const KF_WX_FRAG_PARS = /* glsl */ `
uniform float uKfWet;
uniform float uKfSnow;
uniform float uKfTime;
varying vec3 vKfP;
varying vec3 vKfN;
float kfHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float kfHash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float kfNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(kfHash(i), kfHash(i + vec3(1, 0, 0)), f.x), mix(kfHash(i + vec3(0, 1, 0)), kfHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(kfHash(i + vec3(0, 0, 1)), kfHash(i + vec3(1, 0, 1)), f.x), mix(kfHash(i + vec3(0, 1, 1)), kfHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`;
const KF_WX_FRAG = /* glsl */ `
if (uKfWet > 0.001 || uKfSnow > 0.001) {
  vec3 kfNw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); // world-space normal
  if (uKfWet > 0.001) {
    // the face plane in the mesh's own space; upright faces get taller drops
    vec3 an = abs(vKfN);
    float kfSide = step(an.y, max(an.x, an.z));
    vec2 uv = kfSide > 0.5 ? (an.x > an.z ? vKfP.zy : vKfP.xy) : vKfP.xz;
    uv *= 13.0;
    // far away a drop is a pixel or two: fade them out instead of a speckled face
    float kfNear = 1.0 - smoothstep(0.12, 0.3, length(fwidth(uv)));
    #ifdef HWG_ABS
    // Droplets slide down the face in independent channels even when the head turns.
    if (uAbsLight.x > 0.5 && kfSide > 0.5) {
      float lane = kfHash2(vec2(floor(uv.x), 9.0));
      uv.y += (0.16 + lane * lane * 1.3) * uKfTime;
    }
    #endif
    vec2 id = floor(uv);
    vec2 f = fract(uv) - 0.5;
    float h1 = kfHash2(id);
    float h2 = kfHash2(id + 17.3);
    float h3 = kfHash2(id + 41.9);
    vec2 o = (vec2(h1, h2) - 0.5) * 0.45;
    float r = 0.13 + 0.17 * h3;
    vec2 q = (f - o) / r;
    q.y *= mix(1.0, 0.72, kfSide);
    float d = length(q);
    // each drop forms, sits, runs off; about half the cells hold one at a time
    float life = fract(uKfTime * (0.05 + 0.06 * h2) + h1 * 7.0);
    float there = smoothstep(0.0, 0.06, life) * (1.0 - smoothstep(0.82, 1.0, life)) * step(h3, 0.62);
    float bead = (1.0 - smoothstep(0.78, 1.0, d)) * there * uKfWet * kfNear;
    float glint = (1.0 - smoothstep(0.0, 0.34, length(q - vec2(-0.32, 0.36)))) * bead;
    float rim = smoothstep(0.45, 0.9, d) * smoothstep(0.1, -0.7, q.y) * bead;
    diffuseColor.rgb *= 1.0 - 0.32 * bead;
    diffuseColor.rgb += vec3(0.16, 0.18, 0.2) * rim;
    roughnessFactor = mix(roughnessFactor, 0.04, bead);
    totalEmissiveRadiance += vec3(0.85, 0.9, 1.0) * glint * 0.75;
    // the whole surface is wet: a touch darker, slicker
    diffuseColor.rgb *= 1.0 - 0.06 * uKfWet;
    roughnessFactor *= 1.0 - 0.35 * uKfWet;
  }
  if (uKfSnow > 0.001) {
    float n = kfNoise(vKfP * 9.0) * 0.6 + kfNoise(vKfP * 23.0) * 0.4;
    float up = kfNw.y + (n - 0.5) * 0.55;
    // the first snow fades in (Zmienna: a snowfall that starts mid-match)
    float cover = smoothstep(0.62 - 0.3 * uKfSnow, 0.8 - 0.25 * uKfSnow, up) * min(1.0, 0.45 + uKfSnow) * smoothstep(0.0, 0.3, uKfSnow);
    float kfFl = kfNoise(vKfP * 60.0);
    float flakes = smoothstep(0.935 - 0.03 * uKfSnow, 0.96 - 0.03 * uKfSnow, kfFl) * smoothstep(-0.4, 0.3, kfNw.y) * 0.85;
    flakes *= 1.0 - smoothstep(0.2, 0.5, length(fwidth(vKfP * 60.0)));
    float s = clamp(max(cover, flakes * uKfSnow), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.96), s);
    roughnessFactor = mix(roughnessFactor, 0.8, s);
  }
}`;

// ---------------------------------------------------------------- a dirty kit (game/kitDirt.js)
// Mud, grass burns and packed snow on one man's kit, from his own levels (scene/kitDirtFx.js sets them;
// a figure without any reads the shared zero set). Placed in the figure's rest pose (the skinned meshes'
// own space), so a stain stays on the knee it was made on however he moves. Blocky patches in a grid
// about a stud across: knees and shins first, the shorts' sides, then (upper: dives, falls) the shirt's
// sides and the arms; the shirt's back (name and number) and the face stay clean. Same program for every
// figure (the term is skipped by a uniform branch), so nothing recompiles mid-match. Compiled in on strong
// devices only (richFx.js richFxTier): the weak tier's figure shader has no dirt term at all.
export const KLOCUCH_DIRT_NONE = {
  uKdLv: { value: new THREE.Vector4(0, 0, 0, 0) }, // mud, grass, snow, upper
  uKdDim: { value: new THREE.Vector4(0.37, 0.64, 1.42, 0.41) }, // kneeY, hipY, torsoTopY, torso half width
  uKdMisc: { value: new THREE.Vector4(0, 0, 1, 0) }, // wet mud 0..1, seed, detail (1 = speckles too), -
};
const KF_DIRT_FRAG_PARS = /* glsl */ `
uniform vec4 uKdLv;
uniform vec4 uKdDim;
uniform vec4 uKdMisc;
float kdBlocks(vec3 p, float cell, float scale, float salt) {
  return kfNoise(floor(p / cell) * cell * scale + vec3(salt + uKdMisc.y));
}
float kdMask(float n, float cover) {
  // stretch the value noise (mostly 0.2..0.8) so cover 0..1 really spans none..most
  float s = clamp((n - 0.22) / 0.56, 0.0, 1.0);
  return smoothstep(1.0 - cover, 1.0 - cover + 0.05, s);
}`;
const KF_DIRT_FRAG = /* glsl */ `
if (uKdLv.x + uKdLv.y + uKdLv.z > 0.003) {
  vec3 kp = vKfP;
  vec3 kn = normalize(vKfN);
  float ky = kp.y;
  float kHead = step(uKdDim.z + 0.01, ky);
  float kSideArm = smoothstep(uKdDim.w + 0.03, uKdDim.w + 0.08, abs(kp.x)) * step(uKdDim.y, ky) * (1.0 - kHead);
  // the sleeves only (the bare forearms and the hands stay clean)
  float kArm = kSideArm * smoothstep(uKdDim.z - 0.46, uKdDim.z - 0.38, ky);
  float kTorso = step(uKdDim.y + 0.04, ky) * (1.0 - kHead) * (1.0 - kSideArm);
  float kLegs = 1.0 - smoothstep(uKdDim.y - 0.04, uKdDim.y + 0.06, ky);
  float kShin = 1.0 - smoothstep(uKdDim.x - 0.02, uKdDim.x + 0.1, ky);
  float kd = (ky - uKdDim.x) / 0.1;
  float kKnee = exp(-kd * kd) * smoothstep(-0.25, 0.45, kn.z);
  float kBack = smoothstep(-0.12, -0.5, kn.z); // the shirt's back: name and number
  float kSide = smoothstep(0.3, 0.8, abs(kn.x));
  float up = uKdLv.w;
  // where each kind sits, then how much of that area it covers (capped: the kit's colours stay readable)
  float wMud = kShin + kLegs * (0.45 + 0.25 * kSide) + (kTorso * (0.25 + 0.4 * kSide) * (1.0 - 0.92 * kBack) + kArm * 0.75) * up;
  float wGrass = kKnee + kLegs * kSide * 0.75 + kShin * 0.3 + (kTorso * kSide * 0.6 * (1.0 - kBack) + kArm * 0.85) * up;
  float capT = mix(0.62, 0.3, kTorso) * (1.0 - 0.85 * kBack * kTorso);
  float nM = kdBlocks(kp, 0.045, 5.0, 3.1) * 0.7 + kdBlocks(kp, 0.045, 13.0, 9.7) * 0.3;
  float nG = kdBlocks(kp, 0.045, 6.0, 21.3) * 0.75 + kdBlocks(kp, 0.045, 15.0, 4.2) * 0.25;
  float mM = kdMask(nM, min(capT, uKdLv.x * wMud * 0.7));
  float mG = kdMask(nG, min(capT, uKdLv.y * wGrass * 0.7)) * (1.0 - 0.6 * mM);
  if (uKdMisc.z > 0.5) {
    // flicked-up speckles on the socks and the shorts (the wet mud)
    float sp = kfHash(floor(kp / 0.028) + vec3(uKdMisc.y));
    mM = max(mM, step(1.0 - 0.16 * uKdLv.x * uKdMisc.x, sp) * kLegs * (1.0 - kKnee));
  }
  vec3 mudCol = mix(vec3(0.26, 0.16, 0.078), vec3(0.062, 0.028, 0.011), uKdMisc.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.19, 0.022), mG * 0.74);
  diffuseColor.rgb = mix(diffuseColor.rgb, mudCol, mM * mix(0.72, 0.86, uKdMisc.x));
  roughnessFactor = mix(roughnessFactor, mix(0.82, 0.32, uKdMisc.x), max(mM, mG * 0.55));
  if (uKdLv.z > 0.003) {
    // his snow: packed on the boots / shins / knees, dusted over whatever faces up (hair, shoulders, arms)
    vec3 kdNw = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float nS = kdBlocks(kp, 0.04, 7.0, 13.7);
    float topS = smoothstep(0.45, 0.8, kdNw.y + (nS - 0.5) * 0.6) * min(1.0, uKdLv.z * 1.3) * (1.0 - kBack * kTorso * 0.7);
    float packS = kdMask(nS, min(0.6, uKdLv.z * (kShin + kKnee * 0.8 + kLegs * 0.25) * 0.75));
    float mS = clamp(max(topS * 0.9, packS * 0.85), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.96), mS);
    roughnessFactor = mix(roughnessFactor, 0.78, mS);
  }
}`;

/**
 * onBeforeCompile of every figure material: the weather term above (shared uniforms) + his dirt (his own).
 * The dirt term is compiled in on strong devices only (richFx.js): weak ones never pay for it.
 */
function patchKlocuchWeather(sh, renderer) {
  patchStadiumReflection(sh, renderer);
  const dirt = richFxTier();
  Object.assign(sh.uniforms, KLOCUCH_WEATHER, KLOCUCH_RIM);
  if (sh.uniforms.uAbsLight) {
    sh.fragmentShader = '#define HWG_ABS\nuniform vec2 uAbsLight;\nuniform vec3 uBoardColor;\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', KF_ABS + '\n#include <emissivemap_fragment>')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + KF_FLARE_GLINT);
  }
  if (dirt) Object.assign(sh.uniforms, this?.userData?.kitDirt || KLOCUCH_DIRT_NONE);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${KF_WX_VERT}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvKfP = position;\n\tvKfN = normal;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${KF_RIM_PARS}\n${KF_WX_FRAG_PARS}${dirt ? `\n${KF_DIRT_FRAG_PARS}` : ''}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${dirt ? `${KF_DIRT_FRAG}\n` : ''}${KF_WX_FRAG}`)
    .replace('#include <opaque_fragment>', `${KF_RIM_FRAG}\n#include <opaque_fragment>`);
}

// A flare by the line (ultra2.js lightFlare: the only red light) mirrored in a flat shirt drew a glowing red
// disc over the number. White light has as much green as red: only the red on top of that is held down.
const KF_FLARE_GLINT = /* glsl */ `
if (uAbsLight.x > 0.5) {
  float kfRed = max(0.0, reflectedLight.directSpecular.r - 2.0 * reflectedLight.directSpecular.g);
  reflectedLight.directSpecular.r -= kfRed - kfRed / (1.0 + 9.0 * kfRed);
}`;

// kRough preserves the mould finish of each part even in batched figures.
const KF_ABS = /* glsl */ `
if (uAbsLight.x > 0.5) {
  float finish = roughnessFactor;
  float hair = 1.0 - smoothstep(0.001, 0.008, abs(finish - 0.20));
  float skin = 1.0 - smoothstep(0.001, 0.008, abs(finish - 0.14));
  float boot = 1.0 - smoothstep(0.001, 0.008, min(abs(finish - 0.12), abs(finish - 0.22)));
  roughnessFactor = clamp(finish + 0.035 + skin * 0.045 + hair * 0.07 - boot * 0.06, 0.08, 0.68);
  vec3 a = abs(vKfN);
  vec2 uv = a.y > max(a.x, a.z) ? vKfP.xz : (a.x > a.z ? vKfP.zy : vKfP.xy);
  float nearK = 1.0 - smoothstep(0.003, 0.021, length(fwidth(uv)));
  if (nearK > 0.0) {
    float scratch = kfNoise(vec3(uv.x * 17.0, (uv.y + uv.x * 0.27) * 184.0, 3.1));
    roughnessFactor += nearK * 0.13 * smoothstep(0.72, 0.94, scratch);
    // Close-ups and replays: the plastic has been played with. Hairline scratches in two directions, dull
    // finger marks, and a very slight unevenness of the moulding that bends the reflections.
    float closeK = 1.0 - smoothstep(0.0016, 0.0065, length(fwidth(uv)));
    if (closeK > 0.0) {
      vec2 s1 = vec2(uv.x * 0.81 + uv.y * 0.59, uv.y * 0.81 - uv.x * 0.59);
      vec2 s2 = vec2(uv.x * 0.34 - uv.y * 0.94, uv.y * 0.34 + uv.x * 0.94);
      float hair1 = smoothstep(0.8, 0.95, kfNoise(vec3(s1.x * 9.0, s1.y * 420.0, 7.7)));
      float hair2 = smoothstep(0.83, 0.96, kfNoise(vec3(s2.x * 7.0, s2.y * 360.0, 13.1)));
      float lines = max(hair1 * smoothstep(0.4, 0.75, kfNoise(vKfP * 6.0)), hair2 * smoothstep(0.45, 0.8, kfNoise(vKfP * 5.0 + 9.0)));
      float touch = smoothstep(0.6, 0.78, kfNoise(vKfP * 7.5 + 21.0));
      float ridges = 0.6 + 0.4 * sin(length(uv * 95.0 + 3.0 * kfNoise(vKfP * 14.0)) * 3.1);
      roughnessFactor += closeK * (0.2 * lines + 0.11 * touch * ridges);
      diffuseColor.rgb += closeK * 0.03 * lines;
      vec3 bend = vec3(kfNoise(vKfP * 15.0), kfNoise(vKfP * 15.0 + 31.0), kfNoise(vKfP * 15.0 + 57.0)) - 0.5;
      normal = normalize(normal + bend * 0.035 * closeK);
    }
    #if NUM_DIR_LIGHTS > 0
    if (skin > 0.0) {
      // skin-coloured plastic lets a little light through: the shadow's edge is soft and warm
      float lit = dot(normal, directionalLights[0].direction);
      float through = clamp((lit + 0.55) / 1.55, 0.0, 1.0) - clamp(lit, 0.0, 1.0);
      float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.42, 0.26) * directionalLights[0].color
        * (skin * nearK * (0.085 * through + 0.03 * rim * smoothstep(-0.6, 0.4, lit)));
    }
    #endif
    #ifdef USE_MAP
    diffuseColor.rgb *= 1.0 - 0.065 * nearK * smoothstep(0.58, 0.9, kfNoise(vKfP * 110.0));
    #endif
  }
  vec3 nw = inverseTransformDirection(normal, viewMatrix);
  vec3 world = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
  float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
  float underside = smoothstep(0.0, 0.85, -nw.y);
  diffuseColor.rgb *= 1.0 - 0.14 * underside;
  #ifdef USE_SKINNING
  // Contact shade in the moulded seams, in the skinned figure's rest coordinates.
  float joint = min(abs(vKfP.y - 0.37), abs(vKfP.y - 0.64));
  float seam = min(joint, abs(vKfP.y - 1.42));
  float innerArm = abs(abs(vKfP.x) - 0.41);
  if (vKfP.y > 0.78 && vKfP.y < 1.39) seam = min(seam, innerArm);
  diffuseColor.rgb *= 1.0 - 0.18 * nearK * (1.0 - smoothstep(0.002, 0.043, seam));
  #endif
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.055, 0.18, 0.064) * (0.18 + underside);
  vec2 dist = vec2(33.0, 21.0) - abs(world.xz);
  vec2 side = smoothstep(vec2(0.0), vec2(0.95), nw.xz * sign(world.xz));
  float spill = dot(side, 1.0 - smoothstep(vec2(1.0), vec2(7.5), dist));
  totalEmissiveRadiance += uBoardColor * (0.075 + 0.28 * edge) * spill;
  totalEmissiveRadiance += vec3(0.8, 0.91, 1.0) * (0.075 * edge * uAbsLight.y);
}`;

// ---------------------------------------------------------------- plastic shine
// What the minifigs' glossy plastic reflects: a night stadium (dark sky, a ring of bright floodlight
// banks, lit stands, the green pitch below). A small float equirect, not a PMREM target, so every
// renderer (pitch, the menu's live minifigs) prefilters it itself; built once, shared by all figures.
const PLASTIC_ENV_INTENSITY = 1.05;
let PLASTIC_ENV = null;
let PLASTIC_ENV_KEY = 'night';
const PLASTIC_ENV_W = 128;
const PLASTIC_ENV_H = 64;

/**
 * Afternoon matches (dayLight.js): the plastic reflects a blue sky, sunlit stands and the low sun
 * instead of the floodlit night. sunK 0..1 = how much sun gets through the clouds; sunAz = the
 * sun's bearing in the env's own azimuth (atan2(z, x)), sunEl its elevation. Rewrites the shared
 * texture in place (every figure and renderer picks it up); day = false restores the night.
 */
export function setKlocuchPlasticEnvDay(day, sunAz = 0, sunEl = 0.5, sunK = 1) {
  const key = day ? `day:${sunAz.toFixed(2)}:${sunEl.toFixed(2)}:${sunK.toFixed(1)}` : 'night';
  if (key === PLASTIC_ENV_KEY) return;
  PLASTIC_ENV_KEY = key;
  const tex = klocuchPlasticEnv();
  if (day) fillPlasticEnvDay(tex.image.data, sunAz, sunEl, sunK);
  else fillPlasticEnvNight(tex.image.data);
  tex.needsUpdate = true;
}

function fillPlasticEnvDay(data, sunAz, sunEl, sunK) {
  const W = PLASTIC_ENV_W;
  const H = PLASTIC_ENV_H;
  const mix = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;
  let saz = ((sunAz % TAU) + TAU) % TAU;
  // the same azimuth frame as the texture rows below (u = az / 2π)
  saz = (saz + Math.PI) % TAU;
  for (let y = 0; y < H; y++) {
    const el = (0.5 - (y + 0.5) / H) * Math.PI;
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W) * TAU;
      let r;
      let g;
      let b;
      let d = Math.abs(az - saz);
      d = Math.min(d, TAU - d);
      if (el > 0) {
        // afternoon sky: warm haze low down, blue overhead (greyer under cloud)
        const t = Math.min(1, el / 1.1);
        r = mix(0.9, 0.22, t);
        g = mix(0.86, 0.42, t);
        b = mix(0.8, 0.85, t);
        const grey = 0.62;
        r = mix(grey, r, 0.35 + 0.65 * sunK);
        g = mix(grey * 1.03, g, 0.35 + 0.65 * sunK);
        b = mix(grey * 1.08, b, 0.35 + 0.65 * sunK);
        // the stands: a busy band, sunlit away from the sun, shaded under it
        if (el < 0.32) {
          const s = 0.55 + 0.45 * Math.sin(az * 37) * Math.sin(az * 11 + el * 40);
          const lit = 0.35 + 0.65 * Math.min(1, d / 1.6);
          r = mix(r, 0.6 * s * lit + 0.08, 0.7);
          g = mix(g, 0.5 * s * lit + 0.08, 0.7);
          b = mix(b, 0.5 * s * lit + 0.1, 0.7);
        }
        // the sun: a warm glow and a hot core (the glint)
        const e = el - sunEl;
        const glow = Math.exp(-(d * d + e * e) / 0.12);
        const core = Math.exp(-(d * d + e * e) / 0.005);
        r += (1.6 * glow + 60 * core) * sunK;
        g += (1.25 * glow + 50 * core) * sunK;
        b += (0.8 * glow + 36 * core) * sunK;
      } else {
        // the pitch in daylight
        const t = Math.min(1, -el / 0.8);
        r = mix(0.2, 0.07, t);
        g = mix(0.42, 0.2, t);
        b = mix(0.16, 0.06, t);
      }
      const i = (y * W + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 1;
    }
  }
}

function fillPlasticEnvNight(data) {
  const W = PLASTIC_ENV_W;
  const H = PLASTIC_ENV_H;
  const mix = (a, b, t) => a + (b - a) * t;
  for (let y = 0; y < H; y++) {
    const el = (0.5 - (y + 0.5) / H) * Math.PI; // elevation, +up
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W) * Math.PI * 2;
      let r;
      let g;
      let b;
      if (el > 0) {
        // night sky, a touch lighter at the horizon
        const t = Math.min(1, el / 1.2);
        r = mix(0.09, 0.015, t);
        g = mix(0.11, 0.025, t);
        b = mix(0.16, 0.05, t);
        // the stands: a warm, busy band just above the horizon
        if (el < 0.32) {
          const s = 0.55 + 0.45 * Math.sin(az * 37) * Math.sin(az * 11 + el * 40);
          r += 0.12 * s;
          g += 0.09 * s;
          b += 0.09 * s;
        }
        // floodlight banks: 4 corners, high up, very bright (these are the glints)
        for (let k = 0; k < 4; k++) {
          const c = Math.PI / 4 + (k * Math.PI) / 2;
          let d = Math.abs(az - c);
          d = Math.min(d, Math.PI * 2 - d);
          const e = Math.abs(el - 0.62);
          const f = Math.exp(-(d * d) / 0.012 - (e * e) / 0.006);
          r += 26 * f;
          g += 26.6 * f;
          b += 27.5 * f;
        }
        // a soft roof-light strip running round the stadium
        const strip = Math.exp(-((el - 0.45) ** 2) / 0.004);
        r += 1.8 * strip;
        g += 1.9 * strip;
        b += 2.0 * strip;
      } else {
        // the pitch: dark green, brighter near the horizon
        const t = Math.min(1, -el / 0.8);
        r = mix(0.05, 0.015, t);
        g = mix(0.12, 0.04, t);
        b = mix(0.05, 0.015, t);
      }
      const i = (y * W + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 1;
    }
  }
}

export function klocuchPlasticEnv() {
  if (PLASTIC_ENV) return PLASTIC_ENV;
  const W = PLASTIC_ENV_W;
  const H = PLASTIC_ENV_H;
  const data = new Float32Array(W * H * 4);
  fillPlasticEnvNight(data);
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  tex.name = 'KlocuchPlasticEnv';
  PLASTIC_ENV = tex;
  return tex;
}
SHADOW_PROXY_MAT.name = 'KlocuchShadowProxy';

/**
 * The game renderer (world.js) turns the proxies' material off for its camera passes and back on
 * for the shadow map only: three then leaves them out of the render list instead of binding their
 * skinned program for an empty draw (one per figure, every frame). Other renderers keep the
 * empty-draw-range fallback (onBeforeRender below).
 */
export function setKlocuchShadowProxyVisible(visible) {
  SHADOW_PROXY_MAT.visible = visible;
}
const _zeroBone = new THREE.Matrix4().makeScale(0, 0, 0);

// world.js: inside one drawn frame nobody moves between its pictures, so every skeleton is worked out and sent to the
// GPU once. Outside it (-1: the menu's figures, the cards) three.js does it for every render, as ever.
let poseFrame = -1;
let poseCount = 0;
export function holdKlocuchPoses(on) {
  poseFrame = on ? (poseCount = (poseCount + 1) % 1e9) : -1;
}

/** The same for a skeleton of its own (the AMP crutches): one update per drawn frame. */
export function updateOncePerFrame(skeleton) {
  const update = skeleton.update.bind(skeleton);
  let done = -1;
  skeleton.update = () => {
    if (poseFrame >= 0 && done === poseFrame) return;
    done = poseFrame;
    update();
  };
  return skeleton;
}

/**
 * Skeleton over the rig pivots in the current (rest) pose. Also records, for every mesh under the
 * root, its rest transform relative to the root (so the skinned geometry can be rebuilt later in
 * any pose) and the root's rest world matrix (the bind matrix).
 */
function figureSkeleton(root, pivotList) {
  const bones = [...new Set(pivotList.filter(Boolean))];
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); // bone inverses from bone.matrixWorld now
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const rest = new Map();
  root.traverse((o) => {
    if (o.isMesh) rest.set(o, new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld));
  });
  const update = skeleton.update.bind(skeleton);
  let done = -1;
  skeleton.update = () => {
    if (poseFrame >= 0 && done === poseFrame) return; // (this frame's second picture: the pitch's mirror, then the view)
    done = poseFrame;
    update();
    for (let i = 0; i < bones.length; i++) {
      for (let b = bones[i]; b && b !== root; b = b.parent) {
        if (!b.visible) {
          _zeroBone.toArray(skeleton.boneMatrices, i * 16);
          break;
        }
      }
    }
  };
  return { skeleton, root, rest, bindMatrix: root.matrixWorld.clone(), boneIndex: new Map(bones.map((b, i) => [b, i])) };
}

/**
 * Bake `meshes` (each rigid under one bone) into one root-space geometry in the rest pose with
 * skinIndex = that bone. withSurface: also normals + uvs (visible parts); else positions only.
 * withColor (with withSurface): also each part's material colour and roughness per vertex (the
 * shared vertex-colour material, see klocuchVertexColorMaterial).
 */
function bakeSkinnedGeometry(rig, meshes, withSurface, withColor = false, uvRectOf = null) {
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const pos = [];
  const nor = [];
  const uv = [];
  const skinIdx = [];
  const idx = [];
  const col = [];
  const rough = [];
  for (const o of meshes) {
    let pivot = o.parent;
    while (pivot && !rig.boneIndex.has(pivot)) pivot = pivot.parent;
    const m = rig.rest.get(o);
    if (!pivot || !m) continue;
    const bi = rig.boneIndex.get(pivot);
    nm.getNormalMatrix(m);
    const g = o.geometry;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const t = g.getAttribute('uv');
    const base = pos.length / 3;
    const rect = uvRectOf ? uvRectOf(o) : null; // kit atlas: this part's print sits in a slot of the atlas
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      skinIdx.push(bi, 0, 0, 0);
      if (withSurface) {
        if (n) v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
        else v.set(0, 1, 0);
        nor.push(v.x, v.y, v.z);
        const tu = t ? t.getX(i) : 0;
        const tv = t ? t.getY(i) : 0;
        if (rect) uv.push(rect[0] + Math.min(1, Math.max(0, tu)) * rect[2], rect[1] + Math.min(1, Math.max(0, tv)) * rect[3]);
        else uv.push(tu, tv);
      }
      if (withColor) {
        const c = o.material.color;
        col.push(c.r, c.g, c.b);
        rough.push(o.material.roughness);
      }
    }
    const index = g.index;
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (withSurface) {
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
  if (withColor) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('kRough', new THREE.Float32BufferAttribute(rough, 1));
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  const w = new Float32Array((pos.length / 3) * 4);
  for (let i = 0; i < w.length; i += 4) w[i] = 1;
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
  geo.setIndex(idx);
  return geo;
}

function attachSkinned(rig, geo, material, name) {
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = name;
  mesh.userData.ownGeometry = true; // disposed with the figure (playerMesh / capo dispose)
  rig.root.add(mesh);
  // geometry is in root space at rest: bound at the root's rest world matrix
  mesh.bind(rig.skeleton, rig.bindMatrix);
  return mesh;
}

/**
 * Vertex clustering of a rigidly skinned, positions-only geometry: vertices of the same bone that
 * fall into the same `cell` (root units) merge into their average, collapsed triangles go. The
 * shadow proxy keeps ~1/5 of its triangles (28k -> 5.7k per figure). With cell = height / 44
 * (~0.05 units) a vertex moves well under a shadow-map texel at 1024 (76 units / 1024 = 0.074)
 * and about one at 2048, so the cast and self shadows look the same.
 */
function clusterSkinnedGeometry(geo, cell) {
  const pos = geo.getAttribute('position').array;
  const bone = geo.getAttribute('skinIndex').array;
  const index = geo.index.array;
  const n = pos.length / 3;
  const inv = 1 / cell;
  const ids = new Map();
  const remap = new Uint32Array(n);
  const sum = [];
  const cnt = [];
  const bones = [];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    const b = bone[i * 4];
    const key = `${b}|${Math.floor(x * inv)}|${Math.floor(y * inv)}|${Math.floor(z * inv)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = cnt.length;
      ids.set(key, id);
      sum.push(0, 0, 0);
      cnt.push(0);
      bones.push(b);
    }
    sum[id * 3] += x;
    sum[id * 3 + 1] += y;
    sum[id * 3 + 2] += z;
    cnt[id]++;
    remap[i] = id;
  }
  const idx = [];
  const seen = new Set();
  for (let t = 0; t < index.length; t += 3) {
    const a = remap[index[t]];
    const b = remap[index[t + 1]];
    const c = remap[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    // the same triangle twice with the same winding (bevel strips of a rounded box collapsing
    // together); opposite windings both stay (a flattened thin part still casts from both sides)
    const [p, q, r] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b];
    const key = p * 4294967296 + q * 65536 + r;
    if (seen.has(key)) continue;
    seen.add(key);
    idx.push(a, b, c);
  }
  const m = cnt.length;
  const outPos = new Float32Array(m * 3);
  const outIdx = new Uint16Array(m * 4);
  const outW = new Float32Array(m * 4);
  for (let i = 0; i < m; i++) {
    outPos[i * 3] = sum[i * 3] / cnt[i];
    outPos[i * 3 + 1] = sum[i * 3 + 1] / cnt[i];
    outPos[i * 3 + 2] = sum[i * 3 + 2] / cnt[i];
    outIdx[i * 4] = bones[i];
    outW[i * 4] = 1;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(outIdx, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(outW, 4));
  out.setIndex(idx);
  return out;
}

function addShadowProxy(rig, height) {
  const casters = [];
  rig.root.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh && o.castShadow && o.geometry?.getAttribute('position')) casters.push(o);
  });
  let geo = casters.length ? bakeSkinnedGeometry(rig, casters, false) : null;
  if (!geo) return null;
  if (height > 0) {
    const full = geo;
    geo = clusterSkinnedGeometry(full, height / 44);
    full.dispose();
  }
  const proxy = attachSkinned(rig, geo, SHADOW_PROXY_MAT, 'ShadowProxy');
  proxy.castShadow = true;
  proxy.receiveShadow = false;
  proxy.frustumCulled = false; // poses (dives, bicycle kicks) leave the rest-pose bounds
  proxy.userData.shadowProxy = true;
  proxy.customDepthMaterial = SHADOW_DEPTH_MAT;
  proxy.onBeforeShadow = () => {
    geo.drawRange.count = Infinity;
  };
  proxy.onBeforeRender = () => {
    geo.drawRange.count = 0;
  };
  for (const o of casters) o.castShadow = false;
  return proxy;
}

// Plain colour parts (skin, hair, boots, soles, collars, a print-less jersey) differ only in colour
// and roughness: they bake into ONE skinned mesh with both per vertex, drawn with a material shared
// by every figure (5-6 fewer draw calls per figure and no material switches between figures).
const VC_MATERIALS = new Map();
const PLAIN_MAPS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'lightMap',
  'alphaMap', 'bumpMap', 'displacementMap',
];

/** Key of the shared vertex-colour material a part's material can bake into, or null. */
function vertexColorKey(m, receiveShadow, withMap = false) {
  if (!m || m.type !== 'MeshStandardMaterial' || m.vertexColors || m.transparent || m.opacity !== 1) return null;
  if (m.alphaTest > 0 || m.wireframe || !m.visible || m.blending !== THREE.NormalBlending || m.clippingPlanes) return null;
  const obc = m.onBeforeCompile;
  if ((obc !== THREE.Material.prototype.onBeforeCompile && obc !== patchKlocuchWeather) || m.emissive.getHex() !== 0) return null;
  for (const k of PLAIN_MAPS) if (m[k] && !(withMap && k === 'map')) return null;
  // the shared plastic env (klocuchPlasticEnv) is fine: the baked material keeps it
  if (m.envMap && m.envMap !== PLASTIC_ENV) return null;
  return [
    m.side, m.metalness, m.envMapIntensity, m.envMap ? 'env' : '', m.flatShading, m.fog, m.toneMapped,
    m.dithering, m.depthTest, m.depthWrite, m.colorWrite, m.polygonOffset, m.shadowSide, receiveShadow,
  ].join('|');
}

/** Roughness from the kRough vertex attribute (+ the weather patch): materials that batch parts of several plastics. */
function patchVertexRoughness(sh, renderer) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float kRough;\nvarying float vKRough;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvKRough = kRough;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vKRough;')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vKRough;');
  patchKlocuchWeather.call(this, sh, renderer); // (this = the material: its own dirt uniforms, if it has any)
}

function klocuchVertexColorMaterial(key, like) {
  let m = VC_MATERIALS.get(key);
  if (m) return m;
  m = like.clone();
  m.name = 'KlocuchVertexColor';
  m.color.set(0xffffff);
  m.vertexColors = true;
  m.roughness = 1;
  m.onBeforeCompile = patchVertexRoughness;
  m.customProgramCacheKey = () => `klocuchVertexColor|wx1${richFxTier() ? '|kd' : ''}`;
  VC_MATERIALS.set(key, m);
  return m;
}

/** updateMatrixWorld of a part that is drawn through the skinned meshes: nothing while it stays hidden. */
function skipHiddenLeaf(force) {
  if (this.visible || this.children.length) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
}

function skinFigureParts(rig, keep, height, opts = {}) {
  const skip = new Set(keep.filter(Boolean));
  const sources = [];
  rig.root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || skip.has(o) || Array.isArray(o.material) || !rig.rest.has(o)) return;
    if (!o.geometry?.getAttribute('position')) return;
    sources.push(o);
  });
  // around the figure in its own (unscaled) units: generous enough for dives and kicks
  const bounds = new THREE.Sphere(new THREE.Vector3(0, height * 0.5, 0), height * 1.05);
  let meshes = [];
  let lowMeshes = []; // the lighter game copy (setKlocuchLod), one per mesh that has lighter parts
  let fullOfLow = [];
  let lowOn = false;
  const showLod = () => {
    for (const s of lowMeshes) s.visible = lowOn;
    for (const s of fullOfLow) s.visible = !lowOn;
  };
  const build = () => {
    for (const s of [...meshes, ...lowMeshes]) {
      s.parent?.remove(s);
      s.geometry.dispose();
    }
    meshes = [];
    lowMeshes = [];
    fullOfLow = [];
    const byMat = new Map();
    const byKey = new Map(); // vertex-colour key -> Map(material -> parts)
    // kit atlas (weak devices): the parts that carry a kit print become one batch on the atlas material
    let atlas = null;
    const atlasParts = [];
    const slotOf = new Map(); // print material -> slot
    if (KIT_ATLAS_SCALE > 0 && opts.kitAtlas !== false) {
      const slotMats = new Map();
      for (const o of sources) {
        const slot = o.material?.userData?.kitSlot;
        if (slot && o.material.map && KIT_ATLAS_SLOTS[slot] && !slotMats.has(slot)) slotMats.set(slot, o.material);
      }
      if (slotMats.size >= 2) {
        const store = rig.root.userData;
        if (store.kitAtlas && store.kitAtlas.scale !== KIT_ATLAS_SCALE) store.kitAtlas = null; // (its material is disposed with the figure)
        if (!store.kitAtlas) {
          store.kitAtlas = createKitAtlas(KIT_ATLAS_SCALE, slotMats.values().next().value, opts.maxAnisotropy);
          opts.materials?.push(store.kitAtlas.material);
        }
        atlas = store.kitAtlas;
        atlas.setSlots(slotMats);
        for (const [slot, m] of slotMats) slotOf.set(m, slot);
      }
    }
    // the plain plastic parts that differ from the prints only in colour and roughness (skin, hands,
    // boots; not the hair, which takes no shadow) ride on the atlas mesh too
    let atlasKey = null;
    if (atlas) {
      const first = sources.find((o) => slotOf.has(o.material));
      atlasKey = first ? vertexColorKey(first.material, first.receiveShadow, true) : null;
    }
    for (const o of sources) {
      if (atlas && slotOf.has(o.material)) {
        atlasParts.push(o);
        continue;
      }
      const key = vertexColorKey(o.material, o.receiveShadow);
      if (atlasKey && key === atlasKey) {
        atlasParts.push(o);
        continue;
      }
      const groups = key ? byKey.get(key) || byKey.set(key, new Map()).get(key) : byMat;
      if (!groups.has(o.material)) groups.set(o.material, []);
      groups.get(o.material).push(o);
    }
    const batches = [];
    for (const [key, mats] of byKey) {
      if (mats.size < 2) {
        for (const [mat, list] of mats) byMat.set(mat, list);
        continue;
      }
      const list = [...mats.values()].flat();
      batches.push([klocuchVertexColorMaterial(key, list[0].material), list, true]);
    }
    for (const [mat, list] of byMat) batches.push([mat, list, false]);
    if (atlasParts.length) {
      const white = atlas.whiteRect();
      batches.push([atlas.material, atlasParts, true, (o) => (slotOf.has(o.material) ? atlas.uvRect(slotOf.get(o.material)) : white)]);
    }
    const skinned = (geo, mat, list, uvRectOf) => {
      const mesh = attachSkinned(rig, geo, mat, uvRectOf ? 'Skinned:KitAtlas' : 'Skinned:' + [...new Set(list.map((o) => o.name))].join('+'));
      if (uvRectOf) mesh.onBeforeRender = atlas.sync; // late prints, a re-dress, the LEGEND's wipe
      mesh.userData.klocuchSkinned = true;
      mesh.castShadow = false; // the shadow proxy casts for the figure
      mesh.receiveShadow = list.some((o) => o.receiveShadow);
      mesh.boundingSphere = bounds.clone();
      return mesh;
    };
    for (const [mat, list, withColor, uvRectOf] of batches) {
      const geo = bakeSkinnedGeometry(rig, list, true, withColor, uvRectOf || null);
      if (!geo) continue;
      const mesh = skinned(geo, mat, list, uvRectOf);
      meshes.push(mesh);
      if (!list.some((o) => o.userData.lodGeometry)) continue;
      // the same batch from the parts' lighter geometries
      const kept = list.map((o) => o.geometry);
      let lowGeo = null;
      try {
        for (const o of list) if (o.userData.lodGeometry) o.geometry = o.userData.lodGeometry;
        lowGeo = bakeSkinnedGeometry(rig, list, true, withColor, uvRectOf || null);
      } finally {
        list.forEach((o, i) => {
          o.geometry = kept[i];
        });
      }
      if (!lowGeo) continue;
      const low = skinned(lowGeo, mat, list, uvRectOf);
      low.userData.klocuchLod = 'low';
      mesh.userData.klocuchLod = 'full';
      lowMeshes.push(low);
      fullOfLow.push(mesh);
    }
    showLod();
    for (const o of sources) {
      o.visible = false;
      // hidden for good (the skinned meshes are drawn instead): no world matrix to keep up every frame
      if (!o.children.length) o.updateMatrixWorld = skipHiddenLeaf;
    }
  };
  build();
  rig.root.userData.klocuchSkin = {
    rebuild: build,
    /** The lighter copy (true) or the full one; false when the figure has no lighter copy. */
    setLow(low) {
      low = Boolean(low);
      if (low !== lowOn) {
        lowOn = low;
        showLod();
      }
      return lowMeshes.length > 0;
    },
  };
}

/**
 * A new haircut on a built figure (the LEGEND's 1970s mop): the hair pieces under `head` are replaced by
 * `style` in `hairHex`. Merged figures swap the merged hair mesh's geometry (same material and rest
 * transform), then the skinned meshes are rebuilt. `root` = buildKlocuchFigure's root, `D` = its dims.
 */
export function restyleKlocuchHair(root, head, D, style, hairHex = null) {
  const isHair = (o) => o.isMesh && !o.isSkinnedMesh && String(o.name).split('+').includes('Hair');
  const olds = head.children.filter(isHair);
  const src = olds[0];
  if (!src) return false;
  // bald: addHair builds nothing, so the old hair is hidden instead of rebuilt
  const bald = /bald/.test(String(style || ''));
  for (const o of olds) o.visible = !bald;
  if (bald) return true;
  const mat = Array.isArray(src.material) ? src.material[0] : src.material;
  if (hairHex) mat.color.set(hairHex);
  const merged = Boolean(src.userData.ownGeometry);
  if (!merged) {
    for (const o of olds) head.remove(o);
    addHair(head, D, style, mat, src.castShadow);
    return true;
  }
  const tmp = new THREE.Group();
  addHair(tmp, D, style, mat, false);
  tmp.updateMatrixWorld(true);
  const geos = tmp.children.map((m) => {
    const g = m.geometry;
    const total = g.index ? g.index.count : g.getAttribute('position').count;
    return extractRange(g, 0, total).applyMatrix4(m.matrix);
  });
  const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos);
  if (geos.length > 1) geos.forEach((g) => g.dispose());
  geo.computeBoundingSphere();
  src.geometry.dispose();
  src.geometry = geo;
  delete src.userData.lodGeometry; // (the lighter copy takes the new haircut as it is)
  for (const o of olds.slice(1)) head.remove(o);
  refreshKlocuchSkin(root);
  return true;
}

/** After changing the materials of a figure's parts (refereeVisual): rebuild its skinned meshes. */
export function refreshKlocuchSkin(root) {
  let skin = null;
  root?.traverse((o) => {
    if (!skin && o.userData?.klocuchSkin) skin = o.userData.klocuchSkin;
  });
  skin?.rebuild();
}

/**
 * Apply a playerMesh.js style pose to the rig: legL / legR, legZL / legZR (abduction), kneeL / kneeR,
 * footL / footR (ankle, + = toe down), armL / armR, sprL / sprR, elbL / elbR (+ = flex), hipYaw (pelvis),
 * twist (shoulders), lean (waist), head, nod. Missing channels are 0 (= rest pose).
 * Whole-body pitch / roll / lift / spin belong to the parent body pivot, as in LegoPlayerVisual.
 */
export function applyKlocuchPose(nodes, p) {
  const hipYaw = p.hipYaw || 0;
  const twist = p.twist || 0;
  const lean = p.lean || 0;
  nodes.legL.rotation.set(p.legL || 0, 0, p.legZL || 0);
  nodes.legR.rotation.set(p.legR || 0, 0, p.legZR || 0);
  if (nodes.kneeL) nodes.kneeL.rotation.x = p.kneeL || 0;
  if (nodes.kneeR) nodes.kneeR.rotation.x = p.kneeR || 0;
  if (nodes.ankleL) nodes.ankleL.rotation.x = p.footL || 0;
  if (nodes.ankleR) nodes.ankleR.rotation.x = p.footR || 0;
  nodes.armL.rotation.x = p.armL || 0;
  nodes.armL.rotation.z = p.sprL || 0;
  nodes.armR.rotation.x = p.armR || 0;
  nodes.armR.rotation.z = p.sprR || 0;
  const eL = p.elbL || 0;
  const eR = p.elbR || 0;
  // a bent forearm also turns a little in toward the chest (running arms)
  if (nodes.elbowL) nodes.elbowL.rotation.set(-eL, 0, -0.16 * Math.min(1, eL));
  if (nodes.elbowR) nodes.elbowR.rotation.set(-eR, 0, 0.16 * Math.min(1, eR));
  if (nodes.hips) nodes.hips.rotation.y = hipYaw;
  // Lateral flexion above the pelvis lets the feet stay planted under load.
  const bend = p.bend || 0;
  nodes.torso.rotation.set(lean, twist - hipYaw, bend);
  nodes.head.rotation.set(p.nod || 0, (p.head || 0) - twist, (p.tilt || 0) - 0.55 * bend);
}
