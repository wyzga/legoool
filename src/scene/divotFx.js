// KĘPKI MURAWY: the pictures of the tufts slide tackles tear out of the pitch (game/divots.js has the rules).
// A torn tuft is a green 2 x 2 plate on a thick slab of brown soil, tipped up on one edge (the grass up, the soil
// showing along the raised edge), lying by the brown hole it came out of (a 2 x 3 tile flush with the pitch, in the
// slide's direction). When the ball clips it ('divot_hit') the tuft hops on to its new place, somersaulting once.
// When it settles back in ('divot_gone', DIVOT_TUNING.LIFE s on) it lies down, sinks into the pitch and shrinks away
// with its hole over FADE_SEC. Two instanced meshes (tufts, holes), cleared with the engine's on 'kickoff' /
// 'second_half'. On every device: a ball's rykoszet should be seen to come from something.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DIVOT_TUNING } from '../game/divots.js';

export const DIVOT_LOOK = Object.freeze({
  STUD: 0.25, // a stud (the pitch's)
  HOP_SEC: 0.42, // the tuft's hop when the ball hits it
  HOP_H: 0.55,
  FADE_SEC: 1.6, // settling back in: lying down, sinking into the pitch and shrinking away
  HOLE_BACK: 0.55, // the hole: this far behind the tuft, along the slide
  GREEN: '#3a9b3a', // torn grass: a shade lighter than the pitch's plates, so it stands out on them
  TILT: 0.42, // rad tipped up on its edge (+ up to TILT_RND more)
  TILT_RND: 0.45,
  SOIL: '#5b3f2a',
  HOLE: '#3d2a1c',
});

function paint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A 2 x 2 green plate with its studs, a slab of soil under it (origin: the middle of the plate's underside). */
function tuftGeometry() {
  const S = DIVOT_LOOK.STUD;
  const parts = [];
  const plate = new THREE.BoxGeometry(2 * S, 0.09, 2 * S);
  plate.translate(0, 0.045, 0);
  parts.push(paint(plate, DIVOT_LOOK.GREEN));
  for (const ox of [-0.5, 0.5]) {
    for (const oz of [-0.5, 0.5]) {
      const stud = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10);
      stud.translate(ox * S, 0.09 + 0.025, oz * S);
      parts.push(paint(stud, DIVOT_LOOK.GREEN));
    }
  }
  const soil = new THREE.BoxGeometry(2 * S - 0.03, 0.13, 2 * S - 0.03);
  soil.translate(0, -0.065, 0);
  parts.push(paint(soil, DIVOT_LOOK.SOIL));
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  return merged;
}

const ease = (x) => x * x * (3 - 2 * x);

export class DivotFx {
  constructor() {
    const M = DIVOT_TUNING.MAX;
    this.group = new THREE.Group();
    this.group.name = 'Divots';
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
    this.tufts = new THREE.InstancedMesh(tuftGeometry(), mat, M);
    this.tufts.castShadow = true;
    this.tufts.receiveShadow = true;
    this.tufts.name = 'Divot tufts';
    const S = DIVOT_LOOK.STUD;
    const holeMat = new THREE.MeshStandardMaterial({ color: DIVOT_LOOK.HOLE, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const holeGeo = new THREE.BoxGeometry(2 * S, 0.02, 3 * S);
    holeGeo.translate(0, 0.005, 0);
    this.holes = new THREE.InstancedMesh(holeGeo, holeMat, M);
    this.holes.receiveShadow = true;
    this.holes.name = 'Divot holes';
    for (const m of [this.tufts, this.holes]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
    /** @type {{ id: number, x: number, z: number, yaw: number, roll: number, spin: number, hole: THREE.Vector3, hop: null | object, fade: number }[]} */
    this.list = [];
    this._obj = new THREE.Object3D();
    this._dirty = false;
  }

  /** The engine's events (world.handleBrickFxEvent). */
  handleEvent(evt) {
    if (!evt) return;
    if (evt.type === 'kickoff' || evt.type === 'second_half') this.clear();
    else if (evt.type === 'divot') this.add(evt);
    else if (evt.type === 'divot_hit') this.hit(evt);
    else if (evt.type === 'divot_gone') this.fade(evt.id);
  }

  add({ id, x, z, yaw = 0, seed = 0.5 }) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const back = DIVOT_LOOK.HOLE_BACK;
    this.list.push({
      id,
      x,
      z,
      yaw: yaw + (seed - 0.5) * 0.9,
      roll: (seed < 0.5 ? 1 : -1) * (DIVOT_LOOK.TILT + DIVOT_LOOK.TILT_RND * ((seed * 3.7) % 1)), // tipped up on an edge
      spin: 0,
      hole: new THREE.Vector3(x - Math.sin(yaw) * back, 0, z - Math.cos(yaw) * back),
      holeYaw: yaw,
      hop: null,
      fade: -1, // 0..1 settling back in (-1: not yet)
    });
    while (this.list.length > DIVOT_TUNING.MAX) this.list.shift();
    this._dirty = true;
  }

  hit({ id, x, z, turn = 0 }) {
    const d = this.list.find((v) => v.id === id);
    if (!d || !Number.isFinite(x) || !Number.isFinite(z)) return;
    d.hop = { t: 0, fx: d.x, fz: d.z, tx: x, tz: z, fromRoll: d.roll, toRoll: -d.roll + Math.PI * 2 * (turn >= 0 ? 1 : -1) }; // a somersault, down on its other edge
    this._dirty = true;
  }

  /** It settles back into the turf: lies down, sinks and shrinks away (then it is gone from the list). */
  fade(id) {
    const d = this.list.find((v) => v.id === id);
    if (d && d.fade < 0) d.fade = 0;
  }

  clear() {
    this.list.length = 0;
    this._dirty = true;
  }

  update(dt) {
    let hopping = false;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i];
      if (d.fade < 0) continue;
      d.fade = Math.min(1, d.fade + dt / DIVOT_LOOK.FADE_SEC);
      if (d.fade >= 1) this.list.splice(i, 1);
      hopping = true;
    }
    for (const d of this.list) {
      if (!d.hop) continue;
      const h = d.hop;
      h.t = Math.min(1, h.t + dt / DIVOT_LOOK.HOP_SEC);
      const k = ease(h.t);
      d.x = h.fx + (h.tx - h.fx) * k;
      d.z = h.fz + (h.tz - h.fz) * k;
      d.y = Math.sin(Math.PI * h.t) * DIVOT_LOOK.HOP_H;
      d.roll = h.fromRoll + (h.toRoll - h.fromRoll) * k;
      if (h.t >= 1) {
        d.hop = null;
        d.roll = Math.atan2(Math.sin(d.roll), Math.cos(d.roll)); // the somersault done: back to -PI..PI
        d.y = 0;
      }
      hopping = true;
    }
    if (!hopping && !this._dirty) return;
    this._dirty = false;
    const o = this._obj;
    let n = 0;
    for (const d of this.list) {
      // lying on its edge-ish: lifted by the plate's half depth so it rests on the turf, not in it
      // settling back in: lying down flat, sinking into the pitch and shrinking (eased in and out)
      const f = d.fade > 0 ? ease(d.fade) : 0;
      const k = 1 - f;
      o.position.set(d.x, (0.12 + Math.abs(Math.sin(d.roll * k)) * 0.12) * k - f * 0.08 + (d.y || 0), d.z);
      o.rotation.set(d.roll * k, d.yaw, 0, 'YXZ');
      o.scale.setScalar(1 - f * 0.55);
      o.updateMatrix();
      this.tufts.setMatrixAt(n, o.matrix);
      o.position.copy(d.hole);
      o.rotation.set(0, d.holeYaw, 0, 'YXZ');
      o.scale.set(Math.max(1e-3, k), 1, Math.max(1e-3, k));
      o.updateMatrix();
      this.holes.setMatrixAt(n, o.matrix);
      n++;
    }
    this.tufts.count = n;
    this.holes.count = n;
    this.tufts.instanceMatrix.needsUpdate = true;
    this.holes.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.tufts, this.holes]) {
      m.geometry.dispose();
      m.material.dispose();
      m.dispose?.();
    }
  }
}
