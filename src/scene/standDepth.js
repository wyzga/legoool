// Depth in the stands, Ultra (ultra2.js): the shade every fan throws on the steps, darker legs and feet
// between the rows, darker rows under the roof; on Ultra 2.0 also a chair at every place of the four straight
// stands (setChairs).
//
// The shade is drawn once, when Ultra comes on, into a small picture of the bowl seen from above
// (SECTOR_LAMP_UNIFORMS.uStandBake); the stand grade shared by the bricks, the fans and the chairs
// (sectorLamps.js) reads it. The tiers do not overlap seen from above, so one picture serves them all.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SECTOR_LAMP_UNIFORMS, SECTOR_LAMPS, STAND_BAKE, applyStandGrade } from './sectorLamps.js';

export const STAND_DEPTH = {
  AMOUNT: 1, // 0 off .. 1
  AMOUNT_DAY: 0.5, // (afternoon matches: the stands already sit in their own roof's shade)
  SHADE: 0.66, // the shade right behind a fan
  SHADE_BACK: 0.3, // the shade falls away from the pitch: its middle this far behind the seat (m)
  SHADE_W: 0.62, // half width / half depth of the blob (m)
  SHADE_D: 0.62,
  FLOOR_R: 0.62, // the step's height is known this far round a seat (m)
};

const { HALF_X, HALF_Z, TEXELS, MAX_Y } = STAND_BAKE;
const W = 2 * HALF_X * TEXELS;
const H = 2 * HALF_Z * TEXELS;

/**
 * @param {{ x, y, z, yaw }[]} places  chairs and fans (yaw: they look along (sin, cos), towards the pitch)
 * @param {{ x, y, z, yaw }[]} fans  the ones that throw a shade
 * @returns {Uint8Array} W × H × 2: shade, height of the step
 */
export function bakeStands(places, fans) {
  const T = STAND_DEPTH;
  const data = new Uint8Array(W * H * 2);
  const each = (x, z, r, fn) => {
    const i0 = Math.max(0, Math.floor((x - r + HALF_X) * TEXELS));
    const i1 = Math.min(W - 1, Math.ceil((x + r + HALF_X) * TEXELS));
    const j0 = Math.max(0, Math.floor((z - r + HALF_Z) * TEXELS));
    const j1 = Math.min(H - 1, Math.ceil((z + r + HALF_Z) * TEXELS));
    for (let j = j0; j <= j1; j++) {
      const dz = (j + 0.5) / TEXELS - HALF_Z - z;
      for (let i = i0; i <= i1; i++) fn((j * W + i) * 2, (i + 0.5) / TEXELS - HALF_X - x, dz);
    }
  };
  const near = new Float32Array(W * H).fill(Infinity); // (the nearest seat gives the height)
  for (const s of [...places, ...fans]) {
    const g = Math.round(THREE.MathUtils.clamp((s.floorY ?? s.y) / MAX_Y, 1 / 255, 1) * 255);
    each(s.x, s.z, T.FLOOR_R, (k, dx, dz) => {
      const d = dx * dx + dz * dz;
      if (d < T.FLOOR_R * T.FLOOR_R && d < near[k >> 1]) {
        near[k >> 1] = d;
        data[k + 1] = g;
      }
    });
  }
  for (const s of fans) {
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    each(s.x - sin * T.SHADE_BACK, s.z - cos * T.SHADE_BACK, 1.3, (k, dx, dz) => {
      const across = (dx * cos - dz * sin) / T.SHADE_W;
      const along = (dx * sin + dz * cos) / T.SHADE_D;
      const a = T.SHADE * Math.exp(-1.6 * (across * across + along * along));
      data[k] = Math.round(255 - (255 - data[k]) * (1 - a));
    });
  }
  return data;
}

function chairGeometry() {
  // origin: the fan's place; +z towards the pitch (just the back: the seat itself is the step's slope)
  return new RoundedBoxGeometry(0.98, 0.94, 0.13, 1, 0.05).translate(0, 0.36, -0.5);
}

// The chairs carry the mosaic: the colour printed on the step right under each of them.
export function printedColors(root, places) {
  const out = places.map(() => null);
  const prints = [];
  root.traverse((o) => {
    if (o.isMesh && /^03_Stands_Bowl_Print_Stand_[A-Z]+$/.test(o.name) && o.material.map?.image) prints.push(o);
  });
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const from = new THREE.Vector3();
  const box = new THREE.Box3();
  for (const mesh of prints) {
    const img = mesh.material.map.image;
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    const flip = mesh.material.map.flipY;
    mesh.updateWorldMatrix(true, false);
    box.setFromObject(mesh);
    places.forEach((p, i) => {
      if (out[i] || p.x < box.min.x || p.x > box.max.x || p.z < box.min.z || p.z > box.max.z) return;
      ray.set(from.set(p.x, box.max.y + 1, p.z), down);
      const hit = ray.intersectObject(mesh, false)[0];
      if (!hit?.uv) return;
      const u = THREE.MathUtils.euclideanModulo(hit.uv.x, 1);
      let v = THREE.MathUtils.euclideanModulo(hit.uv.y, 1);
      if (flip) v = 1 - v;
      const k = (Math.min(img.height - 1, Math.floor(v * img.height)) * img.width + Math.min(img.width - 1, Math.floor(u * img.width))) * 4;
      out[i] = [px[k], px[k + 1], px[k + 2]];
    });
  }
  return out;
}

export class StandDepth {
  constructor(stadium, parent) {
    this.stadium = stadium;
    const { crowd } = stadium;
    const fans = (crowd.buckets || []).flatMap((b) => b.seats);
    this.texture = new THREE.DataTexture(bakeStands(crowd.places, fans), W, H, THREE.RGFormat, THREE.UnsignedByteType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.unpackAlignment = 2;
    this.texture.needsUpdate = true;
    SECTOR_LAMP_UNIFORMS.uStandBake.value = this.texture;

    this.group = new THREE.Group();
    this.group.name = 'Stand chairs';
    parent.add(this.group);
  }

  /** Ultra 2.0's chairs. Built once; switched off they are only hidden. */
  setChairs(on) {
    this.group.visible = Boolean(on);
    if (!on || this.geometry) return;
    const { stadium } = this;
    const { crowd } = stadium;
    this.geometry = chairGeometry();
    this.material = applyStandGrade(new THREE.MeshStandardMaterial({ roughness: 0.42 }), SECTOR_LAMPS.standDim);
    const colors = crowd.places.length ? printedColors(stadium.group, crowd.places) : [];
    const all = crowd.places.map((p, i) => ({ ...p, rgb: colors[i] })).filter((p) => p.rgb);
    this.main = this._mesh(all.filter((p) => p.upperSide !== crowd.cutawaySide), 'Chairs');
    this.cutaway = this._mesh(all.filter((p) => p.upperSide === crowd.cutawaySide), 'Chairs, camera side');
  }

  _mesh(list, name) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, list.length);
    mesh.name = name;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const white = new THREE.Color(1, 1, 1);
    list.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.y = p.yaw;
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.setRGB(p.rgb[0] / 255, p.rgb[1] / 255, p.rgb[2] / 255, THREE.SRGBColorSpace)
        .multiplyScalar(1.5).lerp(white, 0.035)); // (a shade lighter than the step, or they melt into it)
    });
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    return mesh;
  }

  update(modern, day = false) {
    const { crowd, matchCutawayActive } = this.stadium;
    SECTOR_LAMP_UNIFORMS.uStandDepth.value.set(!modern ? 0 : day ? STAND_DEPTH.AMOUNT_DAY : STAND_DEPTH.AMOUNT, crowd.empty ? 0 : 1);
    if (this.cutaway) this.cutaway.visible = !matchCutawayActive;
  }

  dispose() {
    SECTOR_LAMP_UNIFORMS.uStandDepth.value.set(0, 0);
    SECTOR_LAMP_UNIFORMS.uStandBake.value = null;
    this.group.removeFromParent();
    this.main?.dispose();
    this.cutaway?.dispose();
    this.geometry?.dispose();
    this.material?.dispose();
    this.texture.dispose();
  }
}
