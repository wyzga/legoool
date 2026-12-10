// RADAR STRZAŁU on the pitch: a thin, see-through ribbon along the arc the ball really flew, from the boot
// (or the head) to the goal line, drawn as the ball flies in the replay (game/shotRadar.js gives the points,
// replay.js the play head).
//
// One mesh, one draw: the points are uploaded once per replay (two vertices each); the vertex shader turns
// the strip to face whichever camera looks at it (TV, behind the goal, by the post, the close-up), a little
// wider far away so it never thins to nothing; the fragment shader shows only the part the ball has
// already flown (uHead) with a soft edge and a bright tip at the ball. Strong devices only (scene/richFx.js:
// replay.js does not make one on the weak tier). The material is in the scene from the start (hidden), so
// world.js compiles it with the rest before the first replay.
import * as THREE from 'three';
import { SHOT_RADAR } from '../game/shotRadar.js';

export const SHOT_RIBBON = Object.freeze({
  HALF_WIDTH: 0.085, // units (the ball's radius is 0.44)
  FAR_FROM: 16, // further from the camera than this the ribbon widens with the distance (stays ~a few pixels)
  OPACITY: 0.72,
  TIP_SEC: 0.18, // game seconds behind the ball that glow
  FADE_SEC: 0.35, // real seconds to fade in / out
  COLOR: 0xffd54a,
});

const VERT = /* glsl */ `
attribute vec3 aNext;
attribute float aSide;
attribute float aT;
attribute float aU;
uniform float uHalfW;
uniform float uFarFrom;
varying float vT;
varying float vSide;
varying float vU;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 mn = modelViewMatrix * vec4(aNext, 1.0);
  vec3 tang = mn.xyz - mv.xyz;
  tang = length(tang) > 1e-5 ? normalize(tang) : vec3(1.0, 0.0, 0.0);
  vec3 toCam = normalize(-mv.xyz);
  vec3 side = cross(tang, toCam);
  side = length(side) > 1e-5 ? normalize(side) : vec3(0.0, 1.0, 0.0);
  float w = uHalfW * max(1.0, -mv.z / uFarFrom);
  mv.xyz += side * aSide * w;
  vT = aT;
  vSide = aSide;
  vU = aU;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform float uHead;
uniform float uTip;
uniform float uOpacity;
uniform vec3 uColor;
varying float vT;
varying float vSide;
varying float vU;
void main() {
  if (vT > uHead) discard;
  float edge = 1.0 - abs(vSide);
  float core = smoothstep(0.15, 0.75, edge);
  float tip = 1.0 - smoothstep(0.0, uTip, uHead - vT);
  float start = smoothstep(0.0, 0.06, vU); // eases out of the boot
  vec3 col = mix(uColor, vec3(1.0), 0.35 * core + 0.55 * tip);
  float a = uOpacity * (0.25 * edge + 0.75 * core) * start * (0.7 + 0.3 * tip);
  gl_FragColor = vec4(col, a);
}`;

export class ShotRibbon {
  constructor(parent) {
    const n = SHOT_RADAR.RIBBON_POINTS;
    this.maxPoints = n;
    const verts = n * 2;
    const geo = new THREE.BufferGeometry();
    this._pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this._next = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this._t = new THREE.BufferAttribute(new Float32Array(verts), 1);
    this._u = new THREE.BufferAttribute(new Float32Array(verts), 1);
    const side = new Float32Array(verts);
    for (let i = 0; i < n; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
    }
    geo.setAttribute('position', this._pos);
    geo.setAttribute('aNext', this._next);
    geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    geo.setAttribute('aT', this._t);
    geo.setAttribute('aU', this._u);
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.uniforms = {
      uHalfW: { value: SHOT_RIBBON.HALF_WIDTH },
      uFarFrom: { value: SHOT_RIBBON.FAR_FROM },
      uHead: { value: -1 },
      uTip: { value: SHOT_RIBBON.TIP_SEC },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(SHOT_RIBBON.COLOR) },
    };
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = 'ShotRibbon';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.count = 0;
    this._fade = 0;
    this._want = false;
    this.t0 = 0;
    parent?.add(this.mesh);
  }

  /** The arc to draw ([{ x, y, z, t }], game time): replaces the last one, nothing shown until show(). */
  setPoints(points) {
    const src = Array.isArray(points) ? points : [];
    // fewer points than the arc has on weak devices: every k-th, the last one always
    let pts = src;
    if (src.length > this.maxPoints) {
      pts = [];
      for (let i = 0; i < this.maxPoints; i++) pts.push(src[Math.round((i * (src.length - 1)) / (this.maxPoints - 1))]);
    }
    const n = pts.length;
    this.count = n >= 2 ? n : 0;
    if (!this.count) {
      this.geo.setDrawRange(0, 0);
      return;
    }
    const P = this._pos.array;
    const N = this._next.array;
    const T = this._t.array;
    const U = this._u.array;
    let len = 0;
    const cum = [0];
    for (let i = 1; i < n; i++) {
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
      cum.push(len);
    }
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      // the direction along the strip: to the next point (the last one: away from the one before)
      const q = i < n - 1 ? pts[i + 1] : { x: 2 * p.x - pts[i - 1].x, y: 2 * p.y - pts[i - 1].y, z: 2 * p.z - pts[i - 1].z };
      for (let s = 0; s < 2; s++) {
        const v = i * 2 + s;
        P[v * 3] = p.x;
        P[v * 3 + 1] = p.y;
        P[v * 3 + 2] = p.z;
        N[v * 3] = q.x;
        N[v * 3 + 1] = q.y;
        N[v * 3 + 2] = q.z;
        T[v] = p.t;
        U[v] = len > 0 ? cum[i] / len : 0;
      }
    }
    for (const a of [this._pos, this._next, this._t, this._u]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 2 * a.itemSize);
      a.needsUpdate = true;
    }
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.t0 = pts[0].t;
  }

  /**
   * Every replay frame: head = the recorded game time on screen (the ribbon reaches as far as the ball),
   * on = whether it should be up at all; dt = real seconds (the fade).
   */
  update(head, on, dt = 1 / 60) {
    this._want = Boolean(on && this.count);
    this.uniforms.uHead.value = head;
    const target = this._want && head >= this.t0 ? 1 : 0;
    const step = Math.max(0, dt) / SHOT_RIBBON.FADE_SEC;
    this._fade = target > this._fade ? Math.min(target, this._fade + step) : Math.max(target, this._fade - step);
    this.uniforms.uOpacity.value = SHOT_RIBBON.OPACITY * this._fade;
    this.mesh.visible = this._fade > 0.001 && this.count > 0;
  }

  /** Gone at once (the replay ended / was cancelled). */
  hide() {
    this._want = false;
    this._fade = 0;
    this.uniforms.uOpacity.value = 0;
    this.uniforms.uHead.value = -1;
    this.mesh.visible = false;
  }

  /** Back to nothing (a new replay). */
  clear() {
    this.hide();
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}
