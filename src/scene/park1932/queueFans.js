// PARK GIER TS WISŁA 1932: the queue at the gate walking in, in the film before the match (game/parkFilm1932.js).
// The game's Klocuch fans as the crowd (FanKit: the shared parts of crowd.js, looks of park1932.js
// createParkFanLook), on their feet with the walk cycle of the gate walkers of today's intro (introFans.js): the
// legs swing from the hip, the arms against them, the body rides each step. They shuffle on together towards the
// gate (three places a cycle, so the rows repeat; the jump back falls after the queue's shot). Owns only its
// InstancedMeshes (+ their geometry clones).
import * as THREE from 'three';
import { createParkFanLook, parkQueuePlaces, PARK_1932 } from '../park1932.js';

export const QUEUE_WALK = Object.freeze({
  speed: 0.6 * PARK_1932.SCALE, // m/s in the game (the makieta's 0.6)
  cycle: 5.34 * PARK_1932.SCALE, // the walk forward before the rows repeat (three places of 1.78)
  stride: 4.4, // rad/s of the walk cycle at that pace
  swing: 0.42, // the legs' swing (rad)
});

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Where a walker of the queue is t s into the film (pure: the test runs it). */
export function queueWalkerAt(f, t, out = {}) {
  const d = (Math.max(0, t) * QUEUE_WALK.speed) % QUEUE_WALK.cycle;
  out.x = f.x + Math.sin(f.yaw) * d;
  out.z = f.z + Math.cos(f.yaw) * d;
  out.stride = Math.max(0, t) * QUEUE_WALK.stride + f.phase;
  return out;
}

export class ParkQueueFans {
  /**
   * places: { x, y, z, yaw, scale, child } in the game's world (default: the queue at the gate); walk: false
   * keeps them standing where they are (1936: the people either side of the players' way out of the tunnel).
   */
  constructor(kit, parent, { places = null, walk = true, name = 'Park1932QueueFans', seed = 1932 } = {}) {
    this.kit = kit;
    this.walk = walk;
    this.group = new THREE.Group();
    this.group.name = name;
    this.owned = [];
    this.meshes = {};
    this._obj = new THREE.Object3D();
    this._p = {};
    const rand = rng(seed);
    const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
    this.fans = (places || parkQueuePlaces()).map((p) => ({ ...p, phase: rand() * Math.PI * 2, look: createParkFanLook(rand, lookOpts, p.child) }));
    const looks = this.fans.map((f) => f.look);
    const keys = ['legL', 'legR', 'hips', 'torso', 'arms', 'head', ...kit.hairKeys, 'cap', 'beanie', 'hat', 'hoodUp', 'hoodDown', 'neckScarf'];
    for (const key of keys) {
      const indices = [];
      for (let i = 0; i < looks.length; i++) if (kit.hasPart(looks[i], key)) indices.push(i);
      const im = kit.makeMesh(key, indices.map((i) => looks[i]), `${name}_${key}`);
      if (!im) continue;
      this.group.add(im);
      this.owned.push(im, im.geometry);
      this.meshes[key] = { mesh: im, indices, pivot: kit.parts[key]?.pivotY || 0 };
    }
    parent.add(this.group);
    this.update(0);
  }

  setVisible(v) {
    this.group.visible = Boolean(v);
  }

  /** t: the film's clock (s). */
  update(t) {
    if (!this.group.visible) return;
    const o = this._obj;
    const lift = this.kit.lift;
    const p = this._p;
    for (const key of Object.keys(this.meshes)) {
      const { mesh, indices, pivot } = this.meshes[key];
      for (let k = 0; k < indices.length; k++) {
        const f = this.fans[indices[k]];
        if (this.walk) queueWalkerAt(f, t, p);
        else {
          p.x = f.x;
          p.z = f.z;
          p.stride = 0;
        }
        const sc = f.scale;
        const sw = Math.sin(p.stride);
        const bob = Math.abs(Math.cos(p.stride)) * 0.04 * sc;
        let py = f.y + bob;
        let rx = 0;
        if (key === 'legL' || key === 'legR') {
          py += pivot * sc; // (the node's origin: the hip pivot)
          rx = (key === 'legL' ? -1 : 1) * sw * QUEUE_WALK.swing;
        } else if (key === 'arms') {
          py += (pivot + lift) * sc;
          rx = sw * 0.3;
        } else {
          py += lift * sc; // the seated-pose upper body lifted onto the standing legs
        }
        o.position.set(p.x, py, p.z);
        o.rotation.set(rx, f.yaw, 0, 'YXZ');
        o.scale.setScalar(sc);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.owned) d?.dispose?.();
    this.owned.length = 0;
    this.meshes = {};
    this.fans.length = 0;
  }
}
