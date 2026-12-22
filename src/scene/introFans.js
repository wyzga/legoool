// Intro-only: Wisła fans streaming across the main-gate plaza (ul. Reymonta, north side)
// and queueing at the glass turnstile doors. Same Klocuch fans as the stands: geometry, materials
// and atlases come from the shared FanKit built by StadiumCrowd (klocuchFan.js = a low-poly
// version of the players' figure), looks from createFanLook; the walkers add standing legs with a walk cycle.
// Owns only its InstancedMeshes (+ their geometry clones) and disposes them with the intro.
import * as THREE from 'three';
import { createFanLook } from './crowd.js';
import { SCARF_HOLD } from './klocuchFan.js';

// Turnstile doors in the north facade glass (x∈[-17.5,17.5], z≈-44.3)
const DOOR_Z = -44.9;
const QUEUE_Z = -49.6;
const SLAB_DOORS = [-13.5, -8.5, -3.0, 3.0, 8.5, 13.5];
// a walker starts at most this many seconds before his door (introCinematic shows the plaza ~14 s)
const ENTER_SLACK_SEC = 10;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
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
    this._build(count, seed);
    world.scene.add(this.group);
  }

  _kit() {
    // Shared, already-loaded crowd kit (never disposed here)
    return this.world?.stadium?.crowd?.kit || null;
  }

  _build(count, seed) {
    const rand = rng(seed);
    const kit = this._kit();
    if (!kit) throw new Error('crowd kit not loaded');
    this.kit = kit;
    const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };

    // --- Walker paths -------------------------------------------------------
    // Slab streams (from the street edge of the entrance plaza to one of 6 doors) + two side
    // streams along the facade plaza: approach, stop-and-go queue, in through the door. One pass each, no
    // respawn: at the start of the intro every walker is already somewhere on his way (the far ones out on
    // ul. Reymonta / along the facade, coming in at full size), and one who went in stays inside.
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
        z0 = -66 - rand() * 9; // from the street edge, some still a few steps short of the plaza
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        doorX = side * (16.2 + rand() * 0.8);
        x0 = side * (33 + rand() * 9);
        z0 = -47.6 + (rand() - 0.5) * 1.6;
      }
      const qz = slab ? QUEUE_Z : DOOR_Z - 1.8;
      const approach = Math.hypot(doorX - x0, qz - z0);
      const vWalk = 1.25 + rand() * 0.45;
      const queueLen = DOOR_Z - qz;
      const tWalk = approach / vWalk;
      const tQueue = queueLen / (slab ? 0.42 : 0.6);
      const tIn = 0.9; // through the turnstile door, then gone inside
      const look = createFanLook(rand, lookOpts);
      this.fans.push({
        x0,
        z0,
        doorX,
        qz,
        tWalk,
        tQueue,
        period: tWalk + tQueue + tIn,
        tIn,
        // how far along his way he may be at the start: the plaza must not empty while the drone is outside
        // (~14 s), so only the last few at the doors go in meanwhile
        head: Math.max((tWalk + tQueue + tIn) * 0.4, tWalk + tQueue + tIn - ENTER_SLACK_SEC),
        phase: rand(),
        side: slab ? 0 : Math.sign(doorX),
        jx: (rand() - 0.5) * 0.5,
        // fan-scale Klocuch (klocuchFan.js) scaled up to the size of the players
        scale: 1.3 + rand() * 0.12,
        stride: rand() * Math.PI * 2,
        look,
        raised: look.hasRaisedScarf,
        // live state
        x: x0,
        z: z0,
        yaw: 0,
        speed: 0,
        grow: 1,
      });
    }

    // --- Instanced meshes (kit parts, own geometry clones with the per-instance attributes) ---
    const looks = this.fans.map((f) => f.look);
    const keys = ['legL', 'legR', 'hips', 'torso', 'arms', 'head', ...kit.hairKeys, 'cap', 'beanie', 'hoodUp', 'hoodDown', 'neckScarf', 'raisedScarf'];
    for (const key of keys) {
      const indices = [];
      for (let i = 0; i < looks.length; i++) if (kit.hasPart(looks[i], key)) indices.push(i);
      const im = kit.makeMesh(key, indices.map((i) => looks[i]), `IntroGateFans_${key}`);
      if (!im) continue;
      this.group.add(im);
      this.owned.push(im, im.geometry);
      this.meshes[key] = { mesh: im, indices, pivot: kit.parts[key]?.pivotY || 0 };
    }
  }

  setVisible(v) {
    this.group.visible = Boolean(v);
  }

  /** @param {number} t intro time (s) @param {number} dt */
  update(t, dt) {
    if (!this.group.visible) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    // 1. Simulate positions (deterministic in time: one pass, never looped back to the start)
    for (const f of this.fans) {
      const local = f.phase * f.head + Math.max(0, t);
      if (local >= f.period) {
        f.grow = 0; // inside the stadium
        continue;
      }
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
        f.grow = 1;
      } else if (local < f.tWalk + f.tQueue) {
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
        f.grow = 1;
      } else {
        // through the door into the concourse (behind the facade: no shrinking into the ground)
        const a = (local - f.tWalk - f.tQueue) / f.tIn;
        x = f.doorX + f.jx * 0.3;
        z = DOOR_Z + a * 1.4;
        speed = 0.8;
        f.grow = 1;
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
    const lift = this.kit.lift;
    for (const key of Object.keys(this.meshes)) {
      const { mesh, indices, pivot } = this.meshes[key];
      for (let k = 0; k < indices.length; k++) {
        const f = this.fans[indices[k]];
        const sc = f.scale * f.grow + 1e-4;
        const sw = Math.sin(f.stride) * f.speed;
        const bob = Math.abs(Math.cos(f.stride)) * 0.05 * f.speed * sc;
        let py = bob;
        let rx = 0;
        let stretch = 1;
        if (key === 'legL' || key === 'legR') {
          // leg geometry keeps its hip offset; node origin = hip pivot (swing axis)
          py = bob + pivot * sc;
          rx = (key === 'legL' ? -1 : 1) * sw * 0.55;
        } else if (key === 'arms' || key === 'raisedScarf') {
          py += (pivot + lift) * sc;
          // (the scarf in the hands: both turn together, SCARF_HOLD)
          const rock = 0.06 + Math.sin(t * 3.1 + f.phase * 7) * 0.07;
          rx = key === 'raisedScarf' ? rock : f.raised ? SCARF_HOLD.ARM + rock : sw * 0.22;
          if (key === 'arms' && f.raised) stretch = SCARF_HOLD.STRETCH;
        } else {
          // hips + upper body: seated-pose geometry lifted onto the standing legs
          py += lift * sc;
        }
        o.position.set(f.x, py, f.z);
        o.rotation.set(rx, f.yaw, 0, 'YXZ');
        o.scale.set(sc, sc * stretch, sc);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.owned) d?.dispose?.();
    this.owned.length = 0;
    this.meshes = {};
    this.fans.length = 0;
  }
}
