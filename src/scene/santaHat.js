// Świąteczne cieszynki: in a snowy match during the Christmas season (SANTA_SEASON, the player's local
// date) the goal scorer celebrates in a Santa hat. GoalCelebrations (scene/celebrations.js) puts it on
// his head node when the celebration starts and takes it off when the goal sequence ends.
//
// The hat is built in the head node's local space (the minifig head: ±0.49 wide, hair top ~0.73,
// +Y up, +Z = the way he faces): a soft red sock — one tapering tube swept along a curve that rises
// off the head and flops over to the side and back — on a round white fur roll, with a bobble at the
// end. The tube is re-swept every frame so the floppy end swings with his moves. It pops on with a
// little overshoot.
//
// Debug (?debug=1 or not): ?xmas=1 forces the season on, ?xmas=0 off.

import * as THREE from 'three';

// month 1..12, day: inclusive range of the season
export const SANTA_SEASON = Object.freeze({ from: Object.freeze([12, 3]), to: Object.freeze([12, 26]) });

const POP_SEC = 0.42;

// the sock: a quadratic curve from the fur roll (P0) up (P1) and over to the bobble (P2), hat space
const SOCK = Object.freeze({
  SEGS: 26, // rings along the curve
  SIDES: 22, // vertices per ring
  P0: Object.freeze([0, 0.02, 0]),
  P1: Object.freeze([0.06, 0.88, -0.08]),
  P2: Object.freeze([0.64, 0.4, -0.2]), // the bobble hangs by his ear (seen from the front too)
  R0: 0.47, // radius at the fur roll
  R1: 0.045, // radius at the tip
  SWING: 0.07, // tip sway (hat units)
});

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

let shared = null;
function parts() {
  if (shared) return shared;
  // soft felt red; the fur stays white under the night floodlights
  const red = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.62, metalness: 0 });
  const fur = new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.95, metalness: 0, emissive: 0x3a3e46 });
  shared = {
    red,
    fur,
    roll: new THREE.TorusGeometry(0.47, 0.115, 14, 36),
    bobble: new THREE.IcosahedronGeometry(0.13, 2),
  };
  return shared;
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
  const { SEGS, SIDES, R0, R1 } = SOCK;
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
    // full near the head, a soft taper, thin at the tip
    const r = R1 + (R0 - R1) * Math.pow(iu, 1.25);
    for (let k = 0; k <= SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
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
  constructor(headNode) {
    const p = parts();
    this.node = headNode;
    this.t = 0;
    this.p0 = new THREE.Vector3(...SOCK.P0);
    this.p1 = new THREE.Vector3(...SOCK.P1);
    this.p2 = new THREE.Vector3(...SOCK.P2);
    this._p1 = this.p1.clone();
    this._p2 = this.p2.clone();

    const g = new THREE.Group();
    g.name = 'SantaHat';
    g.position.set(0, 0.6, -0.03);
    g.rotation.x = -0.1; // sits a little back on the head

    this.sockGeo = sockGeometry();
    sweepSock(this.sockGeo, this.p0, this.p1, this.p2);
    g.add(mesh(this.sockGeo, p.red));

    const roll = mesh(p.roll, p.fur);
    roll.rotation.x = Math.PI / 2;
    roll.scale.set(1, 0.94, 1.15); // the head is a little deeper than wide; a plump roll
    roll.position.y = 0.03;
    g.add(roll);

    this.bobble = mesh(p.bobble, p.fur);
    this.bobble.position.copy(this.p2);
    g.add(this.bobble);

    g.scale.setScalar(0.001);
    this.group = g;
    headNode.add(g);
  }

  update(dt) {
    if (!this.group) return;
    this.t += dt;
    const u = Math.min(1, this.t / POP_SEC);
    // ease-out-back: a little overshoot as it lands on his head
    const k = 1.9;
    const s = 1 + (k + 1) * Math.pow(u - 1, 3) + k * Math.pow(u - 1, 2);
    this.group.scale.setScalar(Math.max(0.001, s));
    // the floppy end swings with his moves (a bigger swing as it lands, then a gentle sway)
    const w = SOCK.SWING;
    const sx = Math.sin(this.t * 7.2) * w * 1.6 * Math.exp(-this.t * 0.8) + Math.sin(this.t * 3.1) * w * 0.5;
    const sy = Math.sin(this.t * 5.3 + 1) * w * 0.4;
    this._p2.set(this.p2.x + sx, this.p2.y + sy, this.p2.z + sx * 0.4);
    this._p1.set(this.p1.x + sx * 0.25, this.p1.y, this.p1.z);
    sweepSock(this.sockGeo, this.p0, this._p1, this._p2);
    this.bobble.position.copy(this._p2);
  }

  remove() {
    if (!this.group) return;
    this.group.removeFromParent();
    this.sockGeo?.dispose();
    this.sockGeo = null;
    this.group = null;
  }
}
