// The dragon's scorch on the turf (game/smoczyca.js): where her fire reaches the pitch it leaves charred brick
// plates (one stud each, on the pitch's 0.8 grid). They glow like embers when laid, cool to charcoal within a
// second or two, and sink back into the turf when the caller says (sink 0..1). One instanced draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PITCH } from '../game/constants.js';

export const SCORCH = Object.freeze({
  MAX: 640,
  CELL: 0.8, // the plates' grid
  FRONT: 26, // how fast the burn runs out along the stream (units / s)
  LENGTH: 15, // from where the stream meets the turf, this far on
  EMBER: 2.4, // the glow's decay (1 / s)
  SINK: 0.2, // how far the plates go down when sunk (below the turf)
});

const _h = new THREE.Vector2();

export class DragonScorch {
  constructor(scene) {
    const plate = new THREE.BoxGeometry(SCORCH.CELL * 0.95, 0.08, SCORCH.CELL * 0.95);
    plate.translate(0, 0.04, 0);
    const stud = new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10);
    stud.translate(0, 0.115, 0);
    const geo = mergeGeometries([plate, stud]);
    plate.dispose();
    stud.dispose();
    this.birth = new Float32Array(SCORCH.MAX).fill(-1e4);
    this.birthAttr = new THREE.InstancedBufferAttribute(this.birth, 1);
    this.birthAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aBirth', this.birthAttr);
    this.uniforms = { uTime: { value: 0 }, uSink: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aBirth;\nuniform float uTime;\nuniform float uSink;\nvarying float vEmber;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed.y -= uSink;\nvEmber = exp(-max(0.0, uTime - aBirth) * ' + SCORCH.EMBER.toFixed(2) + ');'
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vEmber;')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.22, 0.03) * (vEmber * vEmber * 2.2);'
        );
    };
    mat.customProgramCacheKey = () => 'dragon-scorch-1';
    this.mesh = new THREE.InstancedMesh(geo, mat, SCORCH.MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.mesh.name = 'dragonScorch';
    scene.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._c = new THREE.Color();
    this.cells = new Set();
    this.reach = 0;
    this.seed = 1;
  }

  _rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  /** Clears the turf. */
  clear() {
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.cells.clear();
    this.reach = 0;
    this.seed = 1;
    this.uniforms.uSink.value = 0;
  }

  /**
   * A frame of the fire. mouth / dir: the dragon's (scene/dragon.js _mouthPos / _fireDir); fire 0..1; time: the
   * caller's clock (the embers' age runs on it).
   */
  update(dt, time, mouth, dir, fire) {
    this.uniforms.uTime.value = time;
    if (!(fire > 0.35) || !mouth || !dir) {
      this.reach = 0;
      return;
    }
    _h.set(dir.x, dir.z);
    const hl = _h.length();
    if (hl < 1e-3) return;
    _h.divideScalar(hl);
    const slope = -dir.y / hl;
    const hit = slope > 0.02 ? mouth.y / slope : 30;
    const r0 = Math.min(Math.max(hit - 3, 2), 22);
    this.reach = Math.min(this.reach + dt * SCORCH.FRONT, SCORCH.LENGTH);
    const px = -_h.y;
    const pz = _h.x;
    const C = SCORCH.CELL;
    let n = this.mesh.count;
    for (let r = 0; r <= this.reach && n < SCORCH.MAX; r += C * 0.75) {
      const cx = mouth.x + _h.x * (r0 + r);
      const cz = mouth.z + _h.y * (r0 + r);
      const w = 0.7 + r * 0.11; // the burn widens as the stream spreads
      for (let o = -w; o <= w + 1e-6 && n < SCORCH.MAX; o += C * 0.85) {
        const x = cx + px * o;
        const z = cz + pz * o;
        if (Math.abs(x) > PITCH.HALF_LENGTH - 0.4 || Math.abs(z) > PITCH.HALF_WIDTH - 0.4) continue;
        const gx = Math.round(x / C);
        const gz = Math.round(z / C);
        const key = gx * 4096 + gz;
        if (this.cells.has(key)) continue;
        // ragged edges: the rim of the burn misses cells
        if (this._rand() < (Math.abs(o) / w) * 0.55) continue;
        this.cells.add(key);
        this._m.makeTranslation(gx * C, 0.002, gz * C);
        this.mesh.setMatrixAt(n, this._m);
        const k = this._rand();
        // lightly scorched: charcoal at the core, singed brown-green towards the rim
        const rim = Math.abs(o) / w;
        this._c.setRGB(0.08 + k * 0.08 + rim * 0.12, 0.07 + k * 0.06 + rim * 0.16, 0.05 + k * 0.03 + rim * 0.04);
        this.mesh.setColorAt(n, this._c);
        this.birth[n] = time;
        n++;
      }
    }
    if (n !== this.mesh.count) {
      this.mesh.count = n;
      this.mesh.visible = true;
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
      this.birthAttr.needsUpdate = true;
    }
  }

  /** 0 on the turf .. 1 gone below it. */
  sink(k) {
    this.uniforms.uSink.value = Math.min(Math.max(k, 0), 1) * SCORCH.SINK;
    if (k >= 1) this.mesh.visible = false;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
