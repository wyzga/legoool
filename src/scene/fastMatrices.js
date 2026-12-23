// World matrices, only where something moved.
//
// three.js composes and multiplies the matrix of every object of the scene in every render() call, hidden ones and
// ones that never move included; a frame with the pitch's mirror does it twice. That was 9% of the processor's time in
// a match. installFastMatrices(scene) gives the scene its own updateMatrixWorld, same results:
//   - an object is composed only when its position / rotation / scale changed since the last walk,
//   - a hidden subtree is left out (nothing in it is drawn) and caught up in full the first time it is walked again.
// Everything that asks for one object (getWorldPosition, updateWorldMatrix, updateMatrixWorld) works as ever.
import * as THREE from 'three';

const plain = THREE.Object3D.prototype.updateMatrixWorld;

/** What the walk remembers of one object: when it came by, under which parent, and the pose it saw. */
class Seen {
  constructor() {
    this.walk = -1;
    this.parent = null;
    this.px = NaN; this.py = 0; this.pz = 0;
    this.qx = 0; this.qy = 0; this.qz = 0; this.qw = 0;
    this.sx = 0; this.sy = 0; this.sz = 0;
  }

  /** Whether the pose changed; keeps the new one. */
  moved(o) {
    const p = o.position;
    const q = o.quaternion;
    const s = o.scale;
    if (
      this.px === p.x && this.py === p.y && this.pz === p.z &&
      this.qx === q._x && this.qy === q._y && this.qz === q._z && this.qw === q._w &&
      this.sx === s.x && this.sy === s.y && this.sz === s.z
    ) return false;
    this.px = p.x; this.py = p.y; this.pz = p.z;
    this.qx = q._x; this.qy = q._y; this.qz = q._z; this.qw = q._w;
    this.sx = s.x; this.sy = s.y; this.sz = s.z;
    return true;
  }
}

function visit(o, walk, force) {
  if (!o.visible) return;
  let seen = o._seenPose;
  if (seen === undefined) seen = o._seenPose = new Seen();
  // new here, hidden until now, or under another parent: from scratch
  if (seen.walk !== walk - 1 || seen.parent !== o.parent) force = true;
  seen.walk = walk;
  seen.parent = o.parent;
  if (o.matrixAutoUpdate && seen.moved(o)) o.matrixWorldNeedsUpdate = true;
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.updateMatrixWorld !== plain && !o.isScene) {
      // skinned meshes, cameras: their own way (it does the whole subtree)
      o.updateMatrixWorld(true);
    } else {
      if (o.matrixAutoUpdate) o.updateMatrix();
      if (o.matrixWorldAutoUpdate) {
        if (o.parent === null) o.matrixWorld.copy(o.matrix);
        else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
      }
      o.matrixWorldNeedsUpdate = false;
    }
    force = true;
  }
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) visit(ch[i], walk, force);
}

/** @param {THREE.Scene} scene render() asks it for its matrices once per call */
export function installFastMatrices(scene) {
  let walk = 0;
  scene.updateMatrixWorld = function updateMatrixWorld(force = false) {
    visit(this, ++walk, force);
  };
}
