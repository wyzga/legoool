// Świąteczne cieszynki: in a snowy match during the Christmas season (SANTA_SEASON, the player's local
// date) the goal scorer celebrates in a Santa hat. GoalCelebrations (scene/celebrations.js) puts it on
// his head node when the celebration starts and takes it off when the goal sequence ends. In the season
// the start menu's big Rodado (src/ui/liveMinifig.js, opts.hat = 'santa') wears it too.
//
// The hat is built in the head node's local space (the minifig head: ±0.49 wide, hair top ~0.73,
// +Y up, +Z = the way he faces):
//   - the sock: red velvet (sheen), one tapering tube swept along a curve that rises off the head and
//     flops over to the side and back, with soft lengthwise folds; re-swept every frame so the floppy
//     end swings with his moves;
//   - a plump white fur roll (a lumpy torus) and a fluffy bobble (a lumpy ball) at the end;
//   - glitter: tiny cells of the surface twinkle (the shader adds a sparkle to the emissive light;
//     gold flecks on the red, icy white ones on the fur), plus a few four-point star glints that
//     flare around the hat now and then.
// It pops on with a little overshoot.
//
// Debug (?debug=1 or not): ?xmas=1 forces the season on, ?xmas=0 off.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// month 1..12, day: inclusive range of the season
export const SANTA_SEASON = Object.freeze({ from: Object.freeze([12, 3]), to: Object.freeze([12, 26]) });

const POP_SEC = 0.42;

// the sock: a quadratic curve from the fur roll (P0) up (P1) and over to the bobble (P2), hat space
const SOCK = Object.freeze({
  SEGS: 30, // rings along the curve
  SIDES: 28, // vertices per ring
  P0: Object.freeze([0, 0.04, 0]),
  P1: Object.freeze([0.04, 1.02, -0.1]),
  P2: Object.freeze([0.66, 0.52, -0.22]), // the bobble hangs by his ear (seen from the front too)
  R0: 0.5, // radius at the fur roll
  R1: 0.05, // radius at the tip
  SWING: 0.07, // tip sway (hat units)
  FOLDS: 5, // soft lengthwise folds of the cloth
  FOLD_DEPTH: 0.035,
});

const FUR = Object.freeze({ R: 0.5, TUBE: 0.135, LUMPS: 0.028 });
const BOBBLE_R = 0.15;
const GLINTS = 5;

function seasonOverride() {
  try {
    const v = new URLSearchParams(window.location.search).get('xmas');
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    // no URL
  }
  return null;
}

/** Is `date` (local time) inside the Christmas season? */
export function isSantaSeason(date = new Date()) {
  const forced = seasonOverride();
  if (forced != null) return forced;
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  const from = SANTA_SEASON.from[0] * 100 + SANTA_SEASON.from[1];
  const to = SANTA_SEASON.to[0] * 100 + SANTA_SEASON.to[1];
  return md >= from && md <= to;
}

/** The scorer gets the hat: snow on the pitch and the season is on. */
export function wantsSantaHat(weatherKind, date = new Date()) {
  return weatherKind === 'snow' && isSantaSeason(date);
}

// ---------------------------------------------------------------------------
// Glitter: a sparkle term added to the emissive light. The surface (in the hat's local space) is cut
// into small cells; a few of them hold a fleck that twinkles on its own rhythm and flashes brighter
// when it faces the camera. One shared time uniform drives every hat.
// ---------------------------------------------------------------------------
const GLITTER_TIME = { value: 0 };

function addGlitter(mat, { color, density, amount, share }) {
  mat.userData.glitter = { uColor: { value: new THREE.Color(color) }, uDensity: { value: density }, uAmount: { value: amount } };
  mat.onBeforeCompile = (shader) => {
    const g = mat.userData.glitter;
    shader.uniforms.uGlitterTime = GLITTER_TIME;
    shader.uniforms.uGlitterColor = g.uColor;
    shader.uniforms.uGlitterDensity = g.uDensity;
    shader.uniforms.uGlitterAmount = g.uAmount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlitterPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlitterPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGlitterPos;
uniform float uGlitterTime;
uniform vec3 uGlitterColor;
uniform float uGlitterDensity;
uniform float uGlitterAmount;
float glitterHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  vec3 q = vGlitterPos * uGlitterDensity;
  vec3 cell = floor(q);
  vec3 f = fract(q) - 0.5;
  float h = glitterHash(cell);
  float h2 = glitterHash(cell + 17.31);
  float on = step(${(1 - share).toFixed(3)}, h);
  float dotMask = smoothstep(0.42, 0.0, length(f));
  float tw = pow(0.5 + 0.5 * sin(uGlitterTime * (2.2 + h2 * 5.0) + h2 * 40.0), 10.0);
  float facing = pow(clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.0);
  totalEmissiveRadiance += uGlitterColor * (on * dotMask * (0.25 + tw * (0.8 + 1.4 * facing)) * uGlitterAmount);
}`
      );
  };
  mat.customProgramCacheKey = () => `santa-glitter-${share}`;
  return mat;
}

// ---------------------------------------------------------------------------
// Shared materials and static geometry
// ---------------------------------------------------------------------------
let shared = null;
function parts() {
  if (shared) return shared;
  // red velvet: a soft sheen on the edges, gold flecks
  const red = addGlitter(
    new THREE.MeshPhysicalMaterial({
      color: 0xc20c2a,
      roughness: 0.58,
      metalness: 0,
      sheen: 1,
      sheenColor: new THREE.Color(0xff7a8a),
      sheenRoughness: 0.32,
      clearcoat: 0.18,
      clearcoatRoughness: 0.4,
    }),
    { color: 0xffd98a, density: 34, amount: 2.4, share: 0.09 }
  );
  // the fur stays white under the night floodlights; icy flecks like snow crystals
  const fur = addGlitter(
    new THREE.MeshPhysicalMaterial({
      color: 0xf7f9fd,
      roughness: 0.92,
      metalness: 0,
      emissive: 0x3e434d,
      sheen: 1,
      sheenColor: new THREE.Color(0xffffff),
      sheenRoughness: 0.6,
    }),
    { color: 0xdff0ff, density: 40, amount: 2.8, share: 0.12 }
  );
  shared = {
    red,
    fur,
    roll: lumpyTorus(),
    bobble: lumpyBall(),
    glintTex: glintTexture(),
  };
  return shared;
}

/** Cheap 3D value noise for the fur lumps (deterministic). */
function lumpNoise(x, y, z) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  const a = s - Math.floor(s);
  return (
    Math.sin(x * 9.1 + a * 0.6) * 0.45 +
    Math.sin(y * 11.7 + z * 7.3) * 0.35 +
    Math.sin(z * 13.3 + x * 5.9) * 0.3 +
    (a - 0.5) * 0.5
  );
}

/** A plump fur roll: a torus with soft lumps (like tufts) pushed out along the normals. */
function lumpyTorus() {
  const geo = new THREE.TorusGeometry(FUR.R, FUR.TUBE, 20, 64);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.y, v.x);
    c.set(Math.cos(ang) * FUR.R, Math.sin(ang) * FUR.R, 0);
    const n = v.clone().sub(c).normalize();
    const d = lumpNoise(v.x * 3.2, v.y * 3.2, v.z * 3.2) * FUR.LUMPS;
    v.addScaledVector(n, d);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The fluffy bobble: a sphere with lumps. */
function lumpyBall() {
  // merged, so the normals come out smooth (the icosahedron's faces are separate)
  const geo = mergeVertices(new THREE.IcosahedronGeometry(BOBBLE_R, 4).deleteAttribute('normal').deleteAttribute('uv'));
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    v.addScaledVector(n, lumpNoise(n.x * 2.4, n.y * 2.4, n.z * 2.4) * 0.022);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** A four-point star glint (white core, soft rays) for the sprites that flare around the hat. */
function glintTexture() {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d');
  const m = N / 2;
  const halo = g.createRadialGradient(m, m, 0, m, m, m * 0.5);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.25, 'rgba(255,246,220,0.55)');
  halo.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, N, N);
  for (const [w, h] of [
    [N * 0.06, N * 0.98],
    [N * 0.98, N * 0.06],
  ]) {
    const ray = g.createRadialGradient(m, m, 0, m, m, Math.max(w, h) / 2);
    ray.addColorStop(0, 'rgba(255,255,255,1)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.beginPath();
    g.ellipse(m, m, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** The sock's index buffer: SEGS + 1 rings of SIDES (+1 seam) vertices, a cap point at the tip. */
function sockGeometry() {
  const { SEGS, SIDES } = SOCK;
  const ringN = SIDES + 1;
  const count = (SEGS + 1) * ringN + 1;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const idx = [];
  for (let s = 0; s < SEGS; s++) {
    for (let k = 0; k < SIDES; k++) {
      const a = s * ringN + k;
      const b = a + 1;
      const c = a + ringN;
      const d = c + 1;
      idx.push(a, b, c, b, d, c); // outward-facing
    }
  }
  const tip = count - 1;
  const last = SEGS * ringN;
  for (let k = 0; k < SIDES; k++) idx.push(last + k, last + k + 1, tip);
  geo.setIndex(idx);
  return geo;
}

const _p = new THREE.Vector3();
const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _b = new THREE.Vector3();
const _v = new THREE.Vector3();

/** Sweep the tapering tube along P0 -> P1 -> P2 (parallel-transport frames, no twist). */
function sweepSock(geo, p0, p1, p2) {
  const { SEGS, SIDES, R0, R1, FOLDS, FOLD_DEPTH } = SOCK;
  const pos = geo.attributes.position.array;
  let o = 0;
  _n.set(1, 0, 0);
  for (let s = 0; s <= SEGS; s++) {
    const u = s / SEGS;
    const iu = 1 - u;
    _p.copy(p0).multiplyScalar(iu * iu).addScaledVector(p1, 2 * iu * u).addScaledVector(p2, u * u);
    _t.copy(p1).sub(p0).multiplyScalar(2 * iu).addScaledVector(_v.copy(p2).sub(p1), 2 * u).normalize();
    _n.addScaledVector(_t, -_n.dot(_t)).normalize();
    _b.crossVectors(_t, _n);
    // full and round over the head, then a soft taper to a thin tip; the base flares a touch into the fur
    const r = R1 + (R0 - R1) * Math.pow(iu, 1.45) * (1 + 0.05 * Math.exp(-u * 18));
    // soft folds: strongest half way up, gone at the fur and at the tip
    const fold = FOLD_DEPTH * Math.sin(Math.PI * Math.min(1, u * 1.25)) * r;
    for (let k = 0; k <= SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const rr = r + fold * Math.sin(a * FOLDS + u * 2.2) / Math.max(r, 0.12);
      const ca = Math.cos(a) * rr;
      const sa = Math.sin(a) * rr;
      pos[o++] = _p.x + _n.x * ca + _b.x * sa;
      pos[o++] = _p.y + _n.y * ca + _b.y * sa;
      pos[o++] = _p.z + _n.z * ca + _b.z * sa;
    }
  }
  pos[o++] = p2.x;
  pos[o++] = p2.y;
  pos[o++] = p2.z;
  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

/** A hat on a minifig head node; update(dt) pops it on, remove() takes it off. */
export class SantaHat {
  /** @param {THREE.Object3D} headNode @param {{ instant?: boolean, glints?: boolean }} [opts] */
  constructor(headNode, { instant = false, glints = true } = {}) {
    const p = parts();
    this.node = headNode;
    this.t = instant ? POP_SEC : 0;
    this.p0 = new THREE.Vector3(...SOCK.P0);
    this.p1 = new THREE.Vector3(...SOCK.P1);
    this.p2 = new THREE.Vector3(...SOCK.P2);
    this._p1 = this.p1.clone();
    this._p2 = this.p2.clone();

    const g = new THREE.Group();
    g.name = 'SantaHat';
    g.position.set(0, 0.58, -0.02);
    g.rotation.x = -0.12; // sits a little back on the head
    g.rotation.z = -0.05; // and a touch to the side the end flops to

    this.sockGeo = sockGeometry();
    sweepSock(this.sockGeo, this.p0, this.p1, this.p2);
    g.add(mesh(this.sockGeo, p.red));

    const roll = mesh(p.roll, p.fur);
    roll.rotation.x = Math.PI / 2;
    roll.scale.set(1.02, 0.96, 1.14); // the head is a little deeper than wide; a plump roll
    roll.position.y = 0.04;
    g.add(roll);

    this.bobble = mesh(p.bobble, p.fur);
    this.bobble.position.copy(this.p2);
    g.add(this.bobble);

    // star glints flaring on the fur, the sock and the bobble
    this.glints = [];
    if (glints) {
      for (let i = 0; i < GLINTS; i++) {
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: p.glintTex,
            color: 0xfff6e0,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0,
          })
        );
        s.renderOrder = 5;
        s.userData.phase = Math.random() * 10;
        s.userData.period = 1.6 + Math.random() * 1.8;
        this._placeGlint(s);
        g.add(s);
        this.glints.push(s);
      }
    }

    this.group = g;
    this._applyPop();
    headNode.add(g);
  }

  /** Somewhere on the hat's silhouette: the fur roll's front half, along the sock or on the bobble. */
  _placeGlint(s) {
    const r = Math.random();
    if (r < 0.45) {
      const a = (-0.15 + Math.random() * 1.3) * Math.PI; // front half of the roll
      s.position.set(Math.cos(a) * 0.55, 0.06 + (Math.random() - 0.5) * 0.12, Math.abs(Math.sin(a)) * 0.6);
    } else if (r < 0.8) {
      const u = 0.15 + Math.random() * 0.7;
      const iu = 1 - u;
      _p.copy(this.p0).multiplyScalar(iu * iu).addScaledVector(this._p1, 2 * iu * u).addScaledVector(this._p2, u * u);
      s.position.set(_p.x + (Math.random() - 0.5) * 0.3, _p.y, _p.z + 0.22 * iu + 0.05);
    } else {
      s.position.copy(this._p2).add(_v.set((Math.random() - 0.5) * 0.2, (Math.random() - 0.3) * 0.2, 0.12));
    }
  }

  _applyPop() {
    const u = Math.min(1, this.t / POP_SEC);
    // ease-out-back: a little overshoot as it lands on his head
    const k = 1.9;
    const s = 1 + (k + 1) * Math.pow(u - 1, 3) + k * Math.pow(u - 1, 2);
    this.group.scale.setScalar(Math.max(0.001, s));
  }

  update(dt) {
    if (!this.group) return;
    this.t += dt;
    GLITTER_TIME.value = (performance.now() / 1000) % 1000;
    this._applyPop();
    // the floppy end swings with his moves (a bigger swing as it lands, then a gentle sway)
    const w = SOCK.SWING;
    const sx = Math.sin(this.t * 7.2) * w * 1.6 * Math.exp(-this.t * 0.8) + Math.sin(this.t * 3.1) * w * 0.5;
    const sy = Math.sin(this.t * 5.3 + 1) * w * 0.4;
    this._p2.set(this.p2.x + sx, this.p2.y + sy, this.p2.z + sx * 0.4);
    this._p1.set(this.p1.x + sx * 0.25, this.p1.y, this.p1.z);
    sweepSock(this.sockGeo, this.p0, this._p1, this._p2);
    this.bobble.position.copy(this._p2);
    // glints: a quick flare (grow + spin), then rest and move somewhere else
    for (const s of this.glints) {
      const d = s.userData;
      const ph = (this.t + d.phase) / d.period;
      const cyc = Math.floor(ph);
      const f = ph - cyc;
      if (cyc !== d.cyc) {
        d.cyc = cyc;
        this._placeGlint(s);
      }
      const a = f < 0.22 ? Math.sin((f / 0.22) * Math.PI) : 0;
      s.material.opacity = a;
      s.material.rotation = f * 2.4;
      s.scale.setScalar(0.05 + a * 0.24);
      s.visible = a > 0.01;
    }
  }

  remove() {
    if (!this.group) return;
    this.group.removeFromParent();
    this.sockGeo?.dispose();
    for (const s of this.glints) s.material.dispose();
    this.glints = [];
    this.sockGeo = null;
    this.group = null;
  }
}
