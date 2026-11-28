// Intro-only: Wisła fans streaming across the main-gate plaza (ul. Reymonta, north side)
// and queueing at the glass turnstile doors. Reuses the seated-crowd part geometries/materials
// already loaded by StadiumCrowd (fans.glb), adds blocky standing legs with a walk cycle, and
// draws everything with ~11 InstancedMeshes. Fully owned + disposed by the intro.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TORSO = [0xc8102e, 0xc8102e, 0xc8102e, 0xd91e36, 0xa80b23, 0xf1f5f9, 0xf1f5f9, 0x0a4bc4, 0x175cd3, 0x1d2330, 0x1e3254];
const LEGS = [0x1e3a5f, 0x2b4c7e, 0x181c24, 0x232832, 0x363e4a, 0x1e3a5f];
const SKIN = [0xffffff, 0xf8e4d2, 0xf0d5b8, 0xe2bc95, 0xc89a70];
const HAIR = [0x241712, 0x3d281c, 0x141418, 0x6b472b, 0xc89e52, 0x8b929e];
const HAT = [0xc8102e, 0xc8102e, 0x0a4bc4, 0xf1f5f9, 0x1b2028, 0x152847];

const LIFT = 0.62; // seated-part upper body raised onto standing legs
const HIP_Y = 0.8; // leg pivot height (fan units)
const ARM_PIVOT = 0.74;

// Turnstile doors in the north facade glass (x∈[-17.5,17.5], z≈-44.3)
const DOOR_Z = -44.9;
const QUEUE_Z = -49.6;
const SLAB_DOORS = [-13.5, -8.5, -3.0, 3.0, 8.5, 13.5];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildStandingLegGeometry() {
  const leg = new THREE.BoxGeometry(0.29, 0.8, 0.3);
  leg.translate(0, -0.4, 0);
  const foot = new THREE.BoxGeometry(0.29, 0.12, 0.1);
  foot.translate(0, -0.74, 0.19);
  const g = mergeGeometries([leg, foot]);
  leg.dispose();
  foot.dispose();
  return g;
}

export class GateFans {
  /** @param {import('./world.js').LegoNightWorld} world */
  constructor(world, { count = 108, seed = 31415 } = {}) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'IntroGateFans';
    this.owned = [];
    this.meshes = {};
    this.fans = [];
    this._obj = new THREE.Object3D();
    this._color = new THREE.Color();
    this._build(count, seed);
    world.scene.add(this.group);
  }

  _parts() {
    // Shared, already-loaded crowd parts (never disposed here)
    const m = this.world?.stadium?.crowd?.buckets?.[0]?.meshes || {};
    const get = (key, fallbackGeo, pivot = 0) => {
      const im = m[key]?.mesh;
      if (im) return { geometry: im.geometry, material: im.material, pivot };
      const geometry = fallbackGeo();
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
      this.owned.push(geometry, material);
      return { geometry, material, pivot };
    };
    return {
      torso: get('torso', () => new THREE.BoxGeometry(0.62, 0.57, 0.34).translate(0, 0.565, 0)),
      arms: get('arms', () => new THREE.BoxGeometry(0.8, 0.5, 0.2).translate(0, -0.22, 0), ARM_PIVOT),
      head: get('head', () => new THREE.CylinderGeometry(0.22, 0.22, 0.5, 12).translate(0, 1.08, 0)),
      hair: get('hair', () => new THREE.SphereGeometry(0.25, 10, 8).translate(0, 1.3, 0)),
      cap: get('cap', () => new THREE.SphereGeometry(0.25, 10, 8).translate(0, 1.28, 0)),
      beanie: get('beanie', () => new THREE.SphereGeometry(0.26, 10, 8).translate(0, 1.32, 0)),
      neckScarf: get('neckScarf', () => new THREE.CylinderGeometry(0.25, 0.27, 0.12, 10).translate(0, 0.85, 0)),
      raisedScarf: get('raisedScarf', () => new THREE.BoxGeometry(1.16, 0.26, 0.04).translate(0, 0.64, 0.3), ARM_PIVOT),
    };
  }

  _build(count, seed) {
    const rand = rng(seed);
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const parts = this._parts();

    // --- Walker paths -------------------------------------------------------
    // Slab streams (from the street edge of the entrance plaza to one of 6 doors) + two side
    // streams along the facade plaza. Each walker loops: fast approach, stop-and-go queue.
    const nSide = Math.round(count * 0.22);
    const nSlab = count - nSide;
    for (let i = 0; i < count; i++) {
      const slab = i < nSlab;
      let doorX;
      let x0;
      let z0;
      if (slab) {
        doorX = SLAB_DOORS[i % SLAB_DOORS.length];
        x0 = THREE.MathUtils.clamp(doorX * 0.9 + (rand() - 0.5) * 7, -13.6, 13.6);
        z0 = -65.8;
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        doorX = side * (16.2 + rand() * 0.8);
        x0 = side * (33 + rand() * 4);
        z0 = -47.6 + (rand() - 0.5) * 1.6;
      }
      const qz = slab ? QUEUE_Z : DOOR_Z - 1.8;
      const approach = Math.hypot(doorX - x0, qz - z0);
      const vWalk = 1.25 + rand() * 0.45;
      const queueLen = DOOR_Z - qz;
      const tWalk = approach / vWalk;
      const tQueue = queueLen / (slab ? 0.42 : 0.6);
      const torsoHex = pick(TORSO);
      const rHead = rand();
      const raised = rand() < 0.13;
      this.fans.push({
        x0,
        z0,
        doorX,
        qz,
        tWalk,
        tQueue,
        period: tWalk + tQueue,
        phase: rand(),
        side: slab ? 0 : Math.sign(doorX),
        jx: (rand() - 0.5) * 0.5,
        scale: 1.06 + rand() * 0.12,
        stride: rand() * Math.PI * 2,
        torsoHex,
        legHex: rand() < 0.12 ? 0xe8edf5 : pick(LEGS),
        skinHex: pick(SKIN),
        headgear: rHead < 0.42 ? 'hair' : rHead < 0.72 ? 'cap' : 'beanie',
        hairHex: pick(HAIR),
        hatHex: pick(HAT),
        neckScarf: !raised && rand() < 0.62,
        raised,
        // live state
        x: x0,
        z: z0,
        yaw: 0,
        speed: 0,
        grow: 1,
      });
    }

    // --- Instanced meshes ---------------------------------------------------
    const legGeo = buildStandingLegGeometry();
    const hipGeo = new THREE.BoxGeometry(0.62, 0.13, 0.3);
    hipGeo.translate(0, HIP_Y + 0.035, 0);
    const legMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.02 });
    this.owned.push(legGeo, hipGeo, legMat);

    const all = this.fans.map((_, i) => i);
    const subset = (fn) => all.filter((i) => fn(this.fans[i]));
    const make = (key, geometry, material, indices, colorOf) => {
      if (!indices.length) return;
      const im = new THREE.InstancedMesh(geometry, material, indices.length);
      im.name = `IntroGateFans_${key}`;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      if (colorOf) {
        indices.forEach((fi, k) => im.setColorAt(k, this._color.setHex(colorOf(this.fans[fi]))));
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      this.group.add(im);
      this.owned.push(im);
      this.meshes[key] = { mesh: im, indices, pivot: parts[key]?.pivot || 0 };
    };

    make('legL', legGeo, legMat, all, (f) => f.legHex);
    make('legR', legGeo, legMat, all, (f) => f.legHex);
    make('hips', hipGeo, legMat, all, (f) => f.legHex);
    make('torso', parts.torso.geometry, parts.torso.material, all, (f) => f.torsoHex);
    make('arms', parts.arms.geometry, parts.arms.material, all, (f) => f.torsoHex);
    make('head', parts.head.geometry, parts.head.material, all, (f) => f.skinHex);
    make('hair', parts.hair.geometry, parts.hair.material, subset((f) => f.headgear === 'hair'), (f) => f.hairHex);
    make('cap', parts.cap.geometry, parts.cap.material, subset((f) => f.headgear === 'cap'), (f) => f.hatHex);
    make('beanie', parts.beanie.geometry, parts.beanie.material, subset((f) => f.headgear === 'beanie'), (f) => f.hatHex);
    make('neckScarf', parts.neckScarf.geometry, parts.neckScarf.material, subset((f) => f.neckScarf), null);
    make('raisedScarf', parts.raisedScarf.geometry, parts.raisedScarf.material, subset((f) => f.raised), null);
  }

  setVisible(v) {
    this.group.visible = Boolean(v);
  }

  /** @param {number} t intro time (s) @param {number} dt */
  update(t, dt) {
    if (!this.group.visible) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    // 1. Simulate positions (deterministic loop in time)
    for (const f of this.fans) {
      const local = (((t / f.period + f.phase) % 1) + 1) % 1 * f.period;
      let x;
      let z;
      let speed;
      if (local < f.tWalk) {
        const a = local / f.tWalk;
        // gentle S-curve toward the door lane, lateral jitter fades in the queue
        const bend = a * a * (3 - 2 * a);
        x = THREE.MathUtils.lerp(f.x0, f.doorX + f.jx * 0.3, bend) + Math.sin(a * 5 + f.phase * 9) * 0.25 * (1 - a);
        z = THREE.MathUtils.lerp(f.z0, f.qz, a);
        speed = 1;
        f.grow = Math.min(1, local / 0.35);
      } else {
        // Stop-and-go queue: 5 shuffles toward the turnstile, then through the door
        const q = (local - f.tWalk) / f.tQueue;
        const steps = 5;
        const k = Math.floor(q * steps);
        const fr = q * steps - k;
        const move = fr < 0.45 ? 0.5 - 0.5 * Math.cos((fr / 0.45) * Math.PI) : 1;
        const qa = (k + move) / steps;
        x = f.doorX + f.jx * 0.3;
        z = THREE.MathUtils.lerp(f.qz, DOOR_Z, qa);
        speed = fr < 0.45 ? 0.75 : 0;
        // fade into the doorway on the last shuffle
        f.grow = q > 0.96 ? Math.max(0, (1 - q) / 0.04) : 1;
      }
      const dx = x - f.x;
      const dz = z - f.z;
      if (dx * dx + dz * dz > 1e-6 && dx * dx + dz * dz < 4) {
        f.yaw = Math.atan2(dx, dz);
      } else if (dx * dx + dz * dz >= 4) {
        f.yaw = Math.atan2(f.doorX - f.x0, f.qz - f.z0);
      }
      f.x = x;
      f.z = z;
      f.speed = THREE.MathUtils.lerp(f.speed, speed, 1 - Math.exp(-10 * step));
      f.stride += step * (2.2 + 4.6 * f.speed);
    }

    // 2. Write instance matrices
    const o = this._obj;
    for (const key of Object.keys(this.meshes)) {
      const { mesh, indices, pivot } = this.meshes[key];
      for (let k = 0; k < indices.length; k++) {
        const f = this.fans[indices[k]];
        const sc = f.scale * f.grow + 1e-4;
        const sw = Math.sin(f.stride) * f.speed;
        const bob = Math.abs(Math.cos(f.stride)) * 0.05 * f.speed * sc;
        const cy = Math.cos(f.yaw);
        const sy = Math.sin(f.yaw);
        let px = f.x;
        let py = bob;
        let pz = f.z;
        let rx = 0;
        if (key === 'legL' || key === 'legR') {
          const lx = (key === 'legL' ? 0.155 : -0.155) * sc;
          px += cy * lx;
          pz += -sy * lx;
          py = bob + HIP_Y * sc;
          rx = (key === 'legL' ? -1 : 1) * sw * 0.55;
        } else if (key === 'hips') {
          // geometry already sits at hip height
        } else if (key === 'arms' || key === 'raisedScarf') {
          py += (pivot + LIFT) * sc;
          rx = f.raised ? -2.38 + Math.sin(t * 3.1 + f.phase * 7) * 0.12 : sw * 0.22;
          if (key === 'raisedScarf') rx = Math.sin(t * 3.1 + f.phase * 7) * 0.1;
        } else {
          py += LIFT * sc;
        }
        o.position.set(px, py, pz);
        o.rotation.set(rx, f.yaw, 0, 'YXZ');
        o.scale.setScalar(sc);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.owned) {
      if (d.isInstancedMesh) d.dispose();
      else d?.dispose?.();
    }
    this.owned.length = 0;
    this.meshes = {};
    this.fans.length = 0;
  }
}
