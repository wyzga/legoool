// FootSplash: on a wet pitch (rain) every running boot that lands flicks up a few droplets and leaves a ring
// spreading on the water film; a player who slips (game/slips.js) throws up a proper splash. Strong devices
// only (world.js creates it unless perfTier LOW_END). Presentation only, online included (the steps come from
// the visuals, not from the engine).
//
// Both pools live on the GPU: a spawn writes one slot (start position, velocity, start time) and the shaders
// fly the droplet / grow the ring from the clock, so a frame costs nothing on the CPU. The clock (uTime) runs
// on the match step: slow motion slows the splashes, the pause freezes them.
//
//   footSplash.step(x, z, fx, fz, k, wet)   a boot landed at (x, z) running along (fx, fz), k 0..1 speed
//   footSplash.burst(x, z, fx, fz, k)       a slip
//   footSplash.update(step, viewportH)      every frame
import * as THREE from 'three';

export const FOOT_SPLASH = Object.freeze({
  DROPS: 768, // droplet pool (ring buffer)
  RINGS: 160, // ripple pool
  GRAVITY: 19,
  DROP_LIFE: 0.7, // s at most (most land well before)
  STEP_DROPS: [3, 6], // per landing boot, from a jog to a sprint
  STEP_UP: [1.2, 2.6], // u/s up
  STEP_OUT: [0.5, 1.6], // u/s outward (mostly back and to the side of the run)
  DROP_SIZE: [0.035, 0.065], // world size
  RING_LIFE: 0.55,
  RING_SIZE: [0.28, 0.5], // radius at the end
  SLIP_DROPS: 34,
  SLIP_RINGS: 3,
  ALPHA: 0.62,
  RING_ALPHA: 0.34,
  MIN_WET: 0.3, // the pitch's wetness (weather.js uWxWet) under which nothing splashes
});

const F = FOOT_SPLASH;

const DROP_VERT = /* glsl */ `
uniform float uTime;
uniform float uGravity;
uniform float uLife;
uniform float uViewH;
attribute vec4 aP0;   // xyz start, w start time
attribute vec4 aV;    // xyz velocity, w size
varying float vA;
void main() {
  float t = uTime - aP0.w;
  vec3 p = aP0.xyz + aV.xyz * t;
  p.y -= 0.5 * uGravity * t * t;
  bool on = t >= 0.0 && t < uLife && p.y > 0.0;
  vA = on ? 1.0 - smoothstep(0.55, 1.0, t / uLife) : 0.0;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = on ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = on ? max(1.5, aV.w * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 0.1)) : 0.0;
}`;

const DROP_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, r)) * (0.75 + 0.25 * step(r, 0.45));
  a *= vA * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;

const RING_VERT = /* glsl */ `
uniform float uTime;
uniform float uLife;
attribute vec4 aRing; // x, z, start time, end radius
varying vec2 vUv;
varying float vK;
void main() {
  float t = uTime - aRing.z;
  float k = t / uLife;
  bool on = t >= 0.0 && k < 1.0;
  vK = clamp(k, 0.0, 1.0);
  float r = aRing.w * (0.2 + 0.8 * (1.0 - (1.0 - vK) * (1.0 - vK)));
  vUv = position.xz;
  vec3 p = vec3(aRing.x + position.x * 2.0 * r, 0.035, aRing.y + position.z * 2.0 * r);
  gl_Position = on ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying float vK;
void main() {
  float r = length(vUv) * 2.0;
  float w = 0.07 + 0.05 * vK;
  float a = exp(-pow((r - 0.86) / w, 2.0)) + 0.35 * exp(-pow((r - 0.6) / (w * 0.8), 2.0)) * (1.0 - vK);
  a *= pow(1.0 - vK, 1.4) * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;

const rnd = (a, b) => a + Math.random() * (b - a);

export class FootSplash {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this._d = 0;
    this._r = 0;

    // droplets
    const dg = new THREE.BufferGeometry();
    this.dP0 = new Float32Array(F.DROPS * 4).fill(-1e4);
    this.dV = new Float32Array(F.DROPS * 4);
    // (a dummy position attribute: three.js wants one to count the vertices)
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(F.DROPS * 3), 3));
    this.aP0 = new THREE.BufferAttribute(this.dP0, 4).setUsage(THREE.DynamicDrawUsage);
    this.aV = new THREE.BufferAttribute(this.dV, 4).setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute('aP0', this.aP0);
    dg.setAttribute('aV', this.aV);
    this.dropU = {
      uTime: { value: 0 },
      uGravity: { value: F.GRAVITY },
      uLife: { value: F.DROP_LIFE },
      uViewH: { value: 1080 },
      uColor: { value: new THREE.Color(0xe6eef8) },
      uAlpha: { value: F.ALPHA },
    };
    this.drops = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        uniforms: this.dropU,
        vertexShader: DROP_VERT,
        fragmentShader: DROP_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 6;

    // ripples: one flat quad per ring, instanced
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    const rg = new THREE.InstancedBufferGeometry();
    rg.index = quad.index;
    rg.setAttribute('position', quad.getAttribute('position'));
    this.rData = new Float32Array(F.RINGS * 4).fill(-1e4);
    this.aRing = new THREE.InstancedBufferAttribute(this.rData, 4).setUsage(THREE.DynamicDrawUsage);
    rg.setAttribute('aRing', this.aRing);
    rg.instanceCount = F.RINGS;
    this.ringU = {
      uTime: this.dropU.uTime,
      uLife: { value: F.RING_LIFE },
      uColor: { value: new THREE.Color(0xdfe8f2) },
      uAlpha: { value: F.RING_ALPHA },
    };
    this.rings = new THREE.Mesh(
      rg,
      new THREE.ShaderMaterial({
        uniforms: this.ringU,
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 5;

    scene.add(this.rings);
    scene.add(this.drops);
  }

  _drop(x, y, z, vx, vy, vz, size) {
    const i = this._d;
    this._d = (this._d + 1) % F.DROPS;
    const o = i * 4;
    this.dP0[o] = x;
    this.dP0[o + 1] = y;
    this.dP0[o + 2] = z;
    this.dP0[o + 3] = this.time;
    this.dV[o] = vx;
    this.dV[o + 1] = vy;
    this.dV[o + 2] = vz;
    this.dV[o + 3] = size;
    this._dirtyD = true;
  }

  _ring(x, z, radius, delay = 0) {
    const i = this._r;
    this._r = (this._r + 1) % F.RINGS;
    const o = i * 4;
    this.rData[o] = x;
    this.rData[o + 1] = z;
    this.rData[o + 2] = this.time + delay;
    this.rData[o + 3] = radius;
    this._dirtyR = true;
  }

  /** A running boot landed at (x, z) (fx, fz = his run, unit), k 0..1 how fast, wet 0..1 the pitch's water. */
  step(x, z, fx, fz, k = 0.6, wet = 1) {
    if (wet < F.MIN_WET) return;
    const w = Math.min(1, (wet - F.MIN_WET) / (1 - F.MIN_WET) + 0.35);
    const n = Math.round((F.STEP_DROPS[0] + (F.STEP_DROPS[1] - F.STEP_DROPS[0]) * k) * w);
    for (let j = 0; j < n; j++) {
      // thrown back off the heel and out to the sides, a few forward with the toe
      const a = Math.PI + (Math.random() * 2 - 1) * 1.9;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const out = rnd(F.STEP_OUT[0], F.STEP_OUT[1]) * (0.6 + 0.6 * k);
      const dx = fx * ca - fz * sa;
      const dz = fz * ca + fx * sa;
      this._drop(x, 0.04, z, dx * out + fx * 0.8 * k, rnd(F.STEP_UP[0], F.STEP_UP[1]) * (0.7 + 0.4 * k), dz * out + fz * 0.8 * k, rnd(F.DROP_SIZE[0], F.DROP_SIZE[1]));
    }
    this._ring(x, z, rnd(F.RING_SIZE[0], F.RING_SIZE[1]) * (0.75 + 0.35 * k) * w);
  }

  /** A player slipped (game/slips.js): a sheet of water off his boots and rings where he lands. */
  burst(x, z, fx, fz, k = 1) {
    for (let j = 0; j < F.SLIP_DROPS; j++) {
      const a = (Math.random() * 2 - 1) * 1.4; // mostly ahead, the way he slides
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const out = rnd(1.2, 4.2) * (0.7 + 0.5 * k);
      const dx = fx * ca - fz * sa;
      const dz = fz * ca + fx * sa;
      this._drop(x + fx * 0.3, 0.06, z + fz * 0.3, dx * out, rnd(2.2, 4.8), dz * out, rnd(0.045, 0.09));
    }
    for (let j = 0; j < F.SLIP_RINGS; j++) {
      this._ring(x + fx * (0.4 + j * 0.45), z + fz * (0.4 + j * 0.45), rnd(0.6, 1.0), j * 0.08);
    }
  }

  /** step = match time (slow motion scaled, 0 paused); viewportH = drawing buffer height (px). */
  update(step, viewportH) {
    this.time += step;
    this.dropU.uTime.value = this.time;
    if (viewportH) this.dropU.uViewH.value = viewportH;
    if (this._dirtyD) {
      this.aP0.needsUpdate = true;
      this.aV.needsUpdate = true;
      this._dirtyD = false;
    }
    if (this._dirtyR) {
      this.aRing.needsUpdate = true;
      this._dirtyR = false;
    }
  }

  /** Everything gone at once (a new match, a replay cut). */
  clear() {
    this.dP0.fill(-1e4);
    this.rData.fill(-1e4);
    this._dirtyD = true;
    this._dirtyR = true;
  }

  dispose() {
    this.scene.remove(this.drops);
    this.scene.remove(this.rings);
    this.drops.geometry.dispose();
    this.drops.material.dispose();
    this.rings.geometry.dispose();
    this.rings.material.dispose();
  }
}
