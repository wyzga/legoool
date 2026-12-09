// BreathVapor: on a frosty night (snow) every player breathes out little white clouds: a puff from the mouth
// every breath, quicker and bigger when he runs. Strong devices only (world.js creates it unless perfTier
// LOW_END). Presentation only, online included (it reads the head of the drawn figure, not the engine).
//
// One GPU pool like footSplash.js: a breath writes a few slots (start, velocity, start time, size) and the
// shaders drift, swell and fade them from the clock, which runs on the match step (slow motion slows the
// breath, the pause freezes it).
//
//   breathVapor.breathe(x, y, z, fx, fy, fz, vx, vz, k)   a breath out of the mouth at (x, y, z), facing
//                                                          (fx, fy, fz), the player moving (vx, vz), k 0..1 effort
//   breathVapor.update(step, viewportH)                    every frame
import * as THREE from 'three';

export const BREATH_VAPOR = Object.freeze({
  PUFFS: 640, // pool (ring buffer)
  LIFE: 1.35, // s
  PER_BREATH: 3, // overlapping blobs make one cloud
  BREATH_SEC: [1.9, 0.75], // between breaths: standing .. sprinting
  OUT: [0.45, 0.85], // u/s out of the mouth
  CARRY: 0.55, // share of the player's own speed the cloud leaves with (then the air stops it)
  DRAG: 2.4, // 1/s
  RISE: 0.12, // u/s up as it warms the air
  SIZE: [0.2, 0.8], // world size at the start .. at the end of its life
  ALPHA: 0.42,
});

const B = BREATH_VAPOR;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uLife;
uniform float uDrag;
uniform float uRise;
uniform float uViewH;
uniform vec2 uSize;
attribute vec4 aP0;   // xyz start, w start time
attribute vec4 aV;    // xyz velocity, w size multiplier
varying float vA;
varying float vSeed;
void main() {
  float t = uTime - aP0.w;
  float k = t / uLife;
  bool on = t >= 0.0 && k < 1.0;
  vec3 p = aP0.xyz + aV.xyz * (1.0 - exp(-uDrag * t)) / uDrag;
  p.y += uRise * t;
  // quick in, long fade
  vA = on ? smoothstep(0.0, 0.08, k) * pow(1.0 - k, 1.6) : 0.0;
  vSeed = fract(aP0.w * 7.31 + aP0.x * 3.7);
  float size = mix(uSize.x, uSize.y, 1.0 - (1.0 - k) * (1.0 - k)) * aV.w;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = on ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = on ? max(1.0, size * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 0.1)) : 0.0;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
varying float vSeed;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  // a soft, slightly lumpy blob (not a perfect disc)
  float ang = atan(d.y, d.x);
  float r = length(d) * 2.0 * (1.0 + 0.12 * sin(ang * 3.0 + vSeed * 6.28) + 0.06 * sin(ang * 5.0 - vSeed * 9.0));
  float a = (1.0 - smoothstep(0.15, 1.0, r));
  a *= a * vA * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;

const rnd = (a, b) => a + Math.random() * (b - a);

export class BreathVapor {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this._i = 0;
    const g = new THREE.BufferGeometry();
    this.p0 = new Float32Array(B.PUFFS * 4).fill(-1e4);
    this.v = new Float32Array(B.PUFFS * 4);
    // (a dummy position attribute: three.js wants one to count the vertices)
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.PUFFS * 3), 3));
    this.aP0 = new THREE.BufferAttribute(this.p0, 4).setUsage(THREE.DynamicDrawUsage);
    this.aV = new THREE.BufferAttribute(this.v, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP0', this.aP0);
    g.setAttribute('aV', this.aV);
    this.u = {
      uTime: { value: 0 },
      uLife: { value: B.LIFE },
      uDrag: { value: B.DRAG },
      uRise: { value: B.RISE },
      uViewH: { value: 1080 },
      uSize: { value: new THREE.Vector2(B.SIZE[0], B.SIZE[1]) },
      uColor: { value: new THREE.Color(0xeef3f8) },
      uAlpha: { value: B.ALPHA },
    };
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    scene.add(this.points);
    this._next = new Map(); // player id -> match time of his next breath
  }

  /** Is it his breath now? (each player his own rhythm; k 0..1 = effort). */
  due(id, k) {
    const at = this._next.get(id);
    const gap = B.BREATH_SEC[0] + (B.BREATH_SEC[1] - B.BREATH_SEC[0]) * k;
    if (at === undefined) {
      this._next.set(id, this.time + Math.random() * gap); // everybody out of step
      return false;
    }
    if (this.time < at) return false;
    this._next.set(id, this.time + gap * rnd(0.8, 1.2));
    return true;
  }

  /** One breath out of the mouth at (x, y, z), facing (fx, fy, fz) (unit), moving (vx, vz), k 0..1 effort. */
  breathe(x, y, z, fx, fy, fz, vx = 0, vz = 0, k = 0) {
    const out = rnd(B.OUT[0], B.OUT[1]) * (0.8 + 0.5 * k);
    for (let j = 0; j < B.PER_BREATH; j++) {
      const i = this._i;
      this._i = (this._i + 1) % B.PUFFS;
      const o = i * 4;
      const s = out * rnd(0.6, 1.1);
      this.p0[o] = x + rnd(-0.02, 0.02);
      this.p0[o + 1] = y + rnd(-0.02, 0.02);
      this.p0[o + 2] = z + rnd(-0.02, 0.02);
      this.p0[o + 3] = this.time + j * 0.05; // a short breath, not a single blob
      this.v[o] = fx * s + vx * B.CARRY + rnd(-0.12, 0.12);
      this.v[o + 1] = fy * s - 0.08 + rnd(-0.05, 0.08); // breathed a little downward, then it rises
      this.v[o + 2] = fz * s + vz * B.CARRY + rnd(-0.12, 0.12);
      this.v[o + 3] = rnd(0.75, 1.15) * (0.85 + 0.35 * k);
    }
    this._dirty = true;
  }

  /** step = match time (slow motion scaled, 0 paused); viewportH = drawing buffer height (px). */
  update(step, viewportH) {
    this.time += step;
    this.u.uTime.value = this.time;
    if (viewportH) this.u.uViewH.value = viewportH;
    if (this._dirty) {
      this.aP0.needsUpdate = true;
      this.aV.needsUpdate = true;
      this._dirty = false;
    }
  }

  /** Everything gone at once (a new match, a replay cut). */
  clear() {
    this.p0.fill(-1e4);
    this._next.clear();
    this._dirty = true;
  }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
