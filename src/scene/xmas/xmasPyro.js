// ŚWIĄTECZNA SCENA: the fire of it. Everything here is drawn from the film's clock alone (uTime): each quad works
// out in the vertex shader where it is at that second, so a hundred thousand sparks cost no CPU, the film can be
// started at any second and the bangs stay on the soundtrack's beats.
//
//   RaceField   the red flares: a white-hot head, a halo, a tongue of flame and a column of smoke lit from below
//   FireShow    the rockets' bursts, the comets, the fountains on the pitch, the powder smoke they light
//   SkyWishes   the stars that fly out of the last burst and gather into the wishes, a White Star over them
import * as THREE from 'three';
import { BURSTS, COMETS, FOUNTAINS, PAL, SKY, burstLight, seeded, starOutline } from './xmasScore.js';

const QUAD = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];

function quads(attrs, count, material, name, order) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(QUAD, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [key, [data, size]] of Object.entries(attrs)) geo.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(data), size));
  geo.instanceCount = count;
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

const additive = (vertexShader, fragmentShader, uniforms, extra = {}) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, ...extra });

// ------------------------------------------------------------------------------------------------
// The flares
// ------------------------------------------------------------------------------------------------
const HEAD_VERT = /* glsl */ `
attribute vec4 iAt;   // xyz, the second it is lit
attribute vec4 iKind; // size, 0 halo / 1 core, seed, gain
uniform float uTime;
varying vec2 vUv;
varying float vKind;
varying float vGain;
void main() {
  float on = smoothstep(0.0, 0.35, uTime - iAt.w);
  float s = iKind.z * 43.0;
  float flick = 0.84 + 0.1 * sin(uTime * 31.0 + s) + 0.08 * sin(uTime * 53.0 + s * 1.7);
  float pop = 1.0 + 0.9 * exp(-max(uTime - iAt.w, 0.0) * 5.0); // it flares up as it catches
  vec4 mv = viewMatrix * vec4(iAt.xyz, 1.0);
  mv.xyz += normalize(-mv.xyz) * 0.9; // clear of whoever holds it
  mv.xy += position.xy * iKind.x * on * pop * mix(1.0, flick, 0.35);
  gl_Position = on <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  vUv = position.xy * 2.0;
  vKind = iKind.y;
  vGain = iKind.w * flick * on;
}
`;
const HEAD_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vKind;
varying float vGain;
void main() {
  float d2 = dot(vUv, vUv);
  if (d2 > 1.0) discard;
  float edge = 1.0 - d2;
  vec3 halo = vec3(1.0, 0.028, 0.02) * exp(-d2 * 6.0) * edge;
  vec3 core = (vec3(1.0, 0.07, 0.045) * exp(-d2 * 5.0) + vec3(1.0, 0.62, 0.42) * exp(-d2 * 26.0) * 1.5) * edge;
  gl_FragColor = vec4(mix(halo, core, vKind) * vGain, 1.0);
}
`;

// smoke and flame: a puff is born at the source again and again and drifts off; uFlash: the fireworks over it
const PUFF_VERT = /* glsl */ `
attribute vec4 iAt;    // xyz, from which second
attribute vec4 iVel;   // xyz, its life in seconds (< 0: born once, not again and again)
attribute vec4 iShape; // size at birth, size at the end, opacity, seed
attribute vec4 iTint;  // rgb, how hot its source is
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uFlash;
varying vec2 vUv;
varying vec4 vColor;
varying float vCell;
varying float vHot;
void main() {
  float life = abs(iVel.w);
  float seed = iShape.w;
  float since = uTime - iAt.w;
  float age = iVel.w > 0.0 ? mod(since + seed * life, life) : since;
  bool off = since <= 0.0 || age > since + 0.001 || age > life;
  float u = clamp(age / life, 0.0, 1.0);
  float ease = (1.0 - exp(-0.6 * age)) / 0.6;
  vec3 p = iAt.xyz + iVel.xyz * ease + uWind * age * (0.35 + 0.65 * u);
  p.x += sin(age * 0.9 + seed * 37.0) * 0.55 * u * iShape.y * 0.35;
  p.z += cos(age * 0.8 + seed * 53.0) * 0.55 * u * iShape.y * 0.35;
  float size = mix(iShape.x, iShape.y, 1.0 - (1.0 - u) * (1.0 - u));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float a = seed * 6.283 + age * (seed - 0.5) * 0.7;
  float c = cos(a), s = sin(a);
  mv.xy += vec2(c * position.x - s * position.y, s * position.x + c * position.y) * size;
  gl_Position = off ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  float near = smoothstep(1.0, 5.0, -mv.z); // no grey card in front of the lens
  float hot = iTint.a * exp(-age * 1.15);
  vColor = vec4(iTint.rgb * (0.3 + hot) + uFlash * 0.06, iShape.z * smoothstep(0.0, 0.12, u) * (1.0 - u) * near);
  vHot = hot;
  vUv = position.xy + 0.5;
  vCell = floor(fract(seed * 7.13) * 4.0);
}
`;
const PUFF_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
varying float vCell;
varying float vHot;
void main() {
  vec4 t = texture2D(uMap, (vUv + vec2(mod(vCell, 2.0), floor(vCell / 2.0))) * 0.5);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  vec3 c = vColor.rgb * mix(1.15, 0.6, t.r);
  gl_FragColor = vec4(c, a);
}
`;
const FLAME_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
varying float vCell;
varying float vHot;
void main() {
  vec4 t = texture2D(uMap, (vUv + vec2(mod(vCell, 2.0), floor(vCell / 2.0))) * 0.5);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vec3(1.0, 0.05, 0.02), vec3(1.0, 0.6, 0.28), clamp(vHot * t.r * 1.5, 0.0, 1.0)) * a * 2.6, 1.0);
}
`;

const puffAttrs = () => ({ iAt: [[], 4], iVel: [[], 4], iShape: [[], 4], iTint: [[], 4] });
const pushPuff = (A, at, vel, shape, tint) => {
  A.iAt[0].push(...at);
  A.iVel[0].push(...vel);
  A.iShape[0].push(...shape);
  A.iTint[0].push(...tint);
};
const n4 = (A) => A.iAt[0].length / 4;

export class RaceField {
  /** @param {{ list: object[], uniforms: object, puffTex: THREE.Texture, low?: boolean }} o list: xmasScore flares() */
  constructor({ list, uniforms, puffTex, low = false }) {
    this.group = new THREE.Group();
    this.group.name = 'XmasRace';
    const r = seeded(77);
    const H = { iAt: [[], 4], iKind: [[], 4] };
    const S = puffAttrs();
    const F = puffAttrs();
    for (const f of list) {
      const at = [f.x, f.y, f.z, f.at];
      const seed = r();
      H.iAt[0].push(...at, ...at);
      H.iKind[0].push((f.star ? 5.2 : 6.4) * f.size, 0, seed, f.star ? 0.2 : 0.3);
      H.iKind[0].push(1.6 * f.size, 1, seed, 1.7);
      const n = low ? 3 : f.star ? 4 : 8;
      for (let i = 0; i < n; i++) {
        const back = Math.sin(f.yaw || 0); // it leans away from the pitch, up the stand
        const backZ = Math.cos(f.yaw || 0);
        const life = 4.6 + r() * 2.4;
        pushPuff(
          S,
          [f.x, f.y + 0.2, f.z, f.at + 0.1],
          [-back * (0.2 + r() * 0.7) + (r() - 0.5) * 0.5, 1.7 + r() * 1.5, -backZ * (0.2 + r() * 0.7) + (r() - 0.5) * 0.5, life],
          [0.9, (6 + r() * 4) * (low ? 1.3 : 1), low ? 0.5 : 0.46, (i + r() * 0.8) / n],
          [0.62, 0.018, 0.02, 2.2]
        );
      }
      const m = f.star ? 3 : low ? 1 : 3;
      for (let i = 0; i < m; i++) {
        pushPuff(F, [f.x, f.y, f.z, f.at], [(r() - 0.5) * 0.6, 0.7 + r() * 0.9, (r() - 0.5) * 0.6, 0.55], [0.5, 1.5, 0.75, (i + r() * 0.6) / m], [1, 0.3, 0.1, 1.5]);
      }
    }
    this.mats = [
      additive(HEAD_VERT, HEAD_FRAG, { uTime: uniforms.uTime }),
      new THREE.ShaderMaterial({ vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, uniforms: { ...uniforms, uMap: { value: puffTex } }, transparent: true, depthWrite: false, fog: false }),
      additive(PUFF_VERT, FLAME_FRAG, { ...uniforms, uMap: { value: puffTex } }),
    ];
    this.meshes = [
      quads(S, n4(S), this.mats[1], 'XmasRaceSmoke', 4),
      quads(F, n4(F), this.mats[2], 'XmasRaceFlame', 5),
      quads(H, H.iAt[0].length / 4, this.mats[0], 'XmasRaceHeads', 6),
    ];
    this.group.add(...this.meshes);
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.meshes) m.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}

// ------------------------------------------------------------------------------------------------
// The fireworks: sparks as streaks along their own flight (drag and gravity solved in closed form)
// ------------------------------------------------------------------------------------------------
const SPARK_VERT = /* glsl */ `
attribute vec4 iAt;    // xyz, born
attribute vec4 iVel;   // xyz, life
attribute vec4 iTint;  // rgb, size
attribute vec4 iPhys;  // drag, gravity, twinkle, how far behind its head (a tail)
uniform float uTime;
varying vec2 vUv;
varying vec3 vTint;
varying float vHeat;
void main() {
  float age = uTime - iAt.w - iPhys.w;
  float life = iVel.w;
  float k = iPhys.x;
  float e = exp(-k * max(age, 0.0));
  vec3 v = iVel.xyz * e + vec3(0.0, -iPhys.y * (1.0 - e) / k, 0.0);
  vec3 p = iAt.xyz + iVel.xyz * (1.0 - e) / k + vec3(0.0, -iPhys.y * (age - (1.0 - e) / k) / k, 0.0);
  float u = clamp(age / life, 0.0, 1.0);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vec2 vv = (viewMatrix * vec4(v, 0.0)).xy * 0.055;
  float len = length(vv);
  vec2 dir = len > 0.001 ? vv / len : vec2(1.0, 0.0);
  float tail = 1.0 - iPhys.w * 2.6; // (a tail's quads are thinner and dimmer)
  float size = iTint.w * (1.0 - 0.55 * u) * max(tail, 0.3);
  mv.xy += dir * (position.x * (size + len) - 0.5 * len) + vec2(-dir.y, dir.x) * position.y * size;
  gl_Position = age < 0.0 || age > life ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  float seed = fract(iAt.w * 13.7 + iVel.x * 3.1 + iVel.y * 7.7);
  float tw = 1.0 - iPhys.z * smoothstep(0.3, 0.6, u) * (0.5 + 0.5 * sin(uTime * (38.0 + 30.0 * seed) + seed * 80.0));
  float fade = (1.0 - u) * (1.0 - u * 0.4);
  vTint = iTint.rgb * fade * tw * max(tail, 0.25) * 4.2;
  vHeat = exp(-age * 9.0);
  vUv = position.xy * 2.0;
}
`;
const SPARK_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vTint;
varying float vHeat;
void main() {
  float d2 = dot(vUv, vUv);
  if (d2 > 1.0) discard;
  float halo = exp(-d2 * 5.0) * (1.0 - d2);
  float core = exp(-d2 * 26.0);
  float l = max(vTint.r, max(vTint.g, vTint.b));
  gl_FragColor = vec4(mix(vTint, vec3(l), vHeat * 0.8) * (halo * 0.8 + core) + vec3(l) * core * 0.12, 1.0);
}
`;
// the flash at the heart of a burst and the glow it leaves in the smoke
const FLASH_VERT = /* glsl */ `
attribute vec4 iAt;    // xyz, when
attribute vec4 iTint;  // rgb, size
attribute vec2 iFade;  // rate, gain
uniform float uTime;
varying vec2 vUv;
varying vec3 vTint;
void main() {
  float age = uTime - iAt.w;
  vec4 mv = viewMatrix * vec4(iAt.xyz, 1.0);
  mv.xy += position.xy * iTint.w * (1.0 + 0.6 * (1.0 - exp(-age * 5.0)));
  float g = age < 0.0 ? 0.0 : exp(-age * iFade.x) * iFade.y;
  gl_Position = g < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  vUv = position.xy * 2.0;
  vTint = iTint.rgb * g;
}
`;
const FLASH_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vTint;
void main() {
  float d2 = dot(vUv, vUv);
  if (d2 > 1.0) discard;
  gl_FragColor = vec4(vTint * exp(-d2 * 4.5) * (1.0 - d2), 1.0);
}
`;

const mixTo = (c, k, to = 1) => c.map((v) => v + (to - v) * k);

export class FireShow {
  constructor({ uniforms, puffTex, low = false }) {
    this.group = new THREE.Group();
    this.group.name = 'XmasFireworks';
    const r = seeded(2412);
    const j = (a, b) => a + r() * (b - a);
    const A = { iAt: [[], 4], iVel: [[], 4], iTint: [[], 4], iPhys: [[], 4] };
    const spark = (at, vel, tint, phys) => {
      A.iAt[0].push(...at);
      A.iVel[0].push(...vel);
      A.iTint[0].push(...tint);
      A.iPhys[0].push(...phys);
    };
    const P = puffAttrs();
    const G = { iAt: [[], 4], iTint: [[], 4], iFade: [[], 2] };
    const tails = low ? [0, 0.09] : [0, 0.055, 0.11, 0.17, 0.24];

    for (const b of BURSTS) {
      const willow = b.kind === 'willow';
      const n = Math.round((b.kind === 'ring' ? 64 : willow ? 90 : b.kind === 'crackle' ? 130 : 150) * (low ? 0.5 : 1) * Math.min(1.3, 0.6 + b.size * 0.5));
      const speed = (willow ? 28 : 41) * b.size;
      const nrm = new THREE.Vector3(j(-0.5, 0.5), 1, j(-0.5, 0.5)).normalize();
      const U = new THREE.Vector3(1, 0, 0).cross(nrm).normalize();
      const V = nrm.clone().cross(U);
      for (let i = 0; i < n; i++) {
        let d;
        if (b.kind === 'ring') {
          const a = (i / n) * Math.PI * 2;
          d = U.clone().multiplyScalar(Math.cos(a)).addScaledVector(V, Math.sin(a)).toArray();
        } else {
          const y = 1 - ((i + 0.5) / n) * 2;
          const q = Math.sqrt(1 - y * y);
          const th = i * 2.39996;
          d = [Math.cos(th) * q, y, Math.sin(th) * q].map((v) => v + j(-0.07, 0.07));
        }
        const sp = speed * (i % 3 === 2 && b.kind !== 'ring' ? j(0.45, 0.65) : j(0.9, 1.08));
        const tint = PAL[b.colors[i % b.colors.length]];
        const life = willow ? j(2.4, 3.3) : j(1.4, 2.1);
        for (const back of willow || b.kind !== 'crackle' ? tails : tails.slice(0, 2)) {
          spark([b.x, b.y, b.z, b.t], [d[0] * sp, d[1] * sp, d[2] * sp, life], [...tint, (willow ? 0.95 : 1.15) * (0.6 + 0.4 * b.size)], [willow ? 1.7 : 1.9, willow ? 9 : 7, b.kind === 'crackle' ? 0.95 : 0.4, back]);
        }
      }
      const c0 = PAL[b.colors[0]];
      G.iAt[0].push(b.x, b.y, b.z, b.t, b.x, b.y, b.z, b.t);
      G.iTint[0].push(...mixTo(c0, 0.5), 20 * b.size, ...c0, 70 * b.size);
      G.iFade[0].push(9, 2, 1.9, 0.09);
      // the powder smoke it leaves, glowing in its colour
      for (let i = 0; i < (low ? 3 : 7); i++) {
        pushPuff(P, [b.x + j(-5, 5) * b.size, b.y + j(-5, 4) * b.size, b.z + j(-5, 5) * b.size, b.t + 0.02], [j(-3, 3), j(-1.5, 1), j(-3, 3), -j(3.5, 5)], [9 * b.size, 24 * b.size, 0.3, r()], [...mixTo(c0, 0.12).map((v) => v * 0.45), 0.9]);
      }
      // the rocket's own tail on the way up
      if (b.y > 40 && b.t > 20 && b.t < 36) {
        const m = low ? 14 : 34;
        for (let i = 0; i < m; i++) {
          const u = i / m;
          const rise = 0.95;
          spark([b.x + j(-0.2, 0.2), b.y - 26 * (1 - u) ** 1.6, b.z + j(-0.2, 0.2), b.t - rise * (1 - u)], [j(-0.6, 0.6), j(-3, -1), j(-0.6, 0.6), j(0.25, 0.5)], [...PAL.gold, 0.4], [1.5, 6, 0.5, 0]);
        }
      }
    }

    for (const c of COMETS) {
      const n = Math.round(420 * c.dur * c.w ** 0.7 * (low ? 0.32 : 1));
      const kd = 0.62; // the comet's own drag
      for (let i = 0; i < n; i++) {
        const s = (i / n) * c.dur;
        const e = Math.exp(-kd * s);
        const q = (1 - e) / kd;
        const at = [c.x + c.vx * q, c.y + c.vy * q - 9.8 * (s - q) / kd, c.z + c.vz * q];
        const w = 1.05 * c.w;
        spark([at[0] + j(-w, w) * 0.6, at[1] + j(-0.5, 0.5), at[2] + j(-w, w) * 0.6, c.t + s], [c.vx * e * 0.18 + j(-1.6, 1.6) * c.w, c.vy * e * 0.12 + j(-2, 1.5), c.vz * e * 0.18 + j(-1.6, 1.6) * c.w, j(0.5, 1.5)], [...PAL[c.color], j(0.7, 1.35) * (low ? 1.5 : 1) * (0.7 + 0.3 * c.w)], [1.3, 9, 0.7, 0]);
      }
      G.iAt[0].push(c.x, c.y + 3, c.z, c.t);
      G.iTint[0].push(...mixTo(PAL[c.color], 0.3), 26 * c.w);
      G.iFade[0].push(1.6, 0.16);
      for (let i = 0; i < (low ? 3 : 8); i++) pushPuff(P, [c.x + j(-0.6, 0.6), c.y + i * 1.6, c.z, c.t + 0.1 + i * 0.05], [c.vx * 0.1 + j(-1, 1), j(1.5, 4), j(-1, 1), -j(3, 4.5)], [2.5, 11, 0.2, r()], [...PAL.gold.map((v) => v * 0.45), 1.1]);
    }

    for (const f of FOUNTAINS) {
      const rate = low ? 34 : 120;
      const tint = PAL[f.color];
      const from = f.from;
      const till = Math.min(f.to, 42); // (the lens is on the sky by then)
      for (let i = 0; i < (till - from) * rate; i++) {
        const sp = j(15, 21) * (f.color === 'red' ? 0.85 : 1);
        const a = r() * 6.283;
        const w = r() * 0.13;
        spark([f.x, 0.3, f.z, from + i / rate], [Math.cos(a) * w * sp, sp, Math.sin(a) * w * sp, j(0.8, 1.5)], [...(r() < 0.75 ? tint : PAL.gold), j(0.28, 0.5) * (low ? 1.5 : 1)], [0.8, 14, 0.6, 0]);
      }
      const m = low ? 6 : 16;
      for (let i = 0; i < m; i++) pushPuff(P, [f.x, 0.4, f.z, from], [j(-0.8, 0.8), j(2.4, 4.4), j(-0.8, 0.8), 4.6], [1.2, 8, 0.42, (i + r() * 0.7) / m], [...tint.map((v) => v * 0.9), 1.6]);
    }

    this.mats = [
      additive(SPARK_VERT, SPARK_FRAG, { uTime: uniforms.uTime }),
      additive(FLASH_VERT, FLASH_FRAG, { uTime: uniforms.uTime }),
      new THREE.ShaderMaterial({ vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, uniforms: { ...uniforms, uMap: { value: puffTex } }, transparent: true, depthWrite: false, fog: false }),
    ];
    this.count = A.iAt[0].length / 4;
    this.meshes = [
      quads(G, G.iAt[0].length / 4, this.mats[1], 'XmasFlashes', 4),
      quads(P, n4(P), this.mats[2], 'XmasPowder', 3),
      quads(A, this.count, this.mats[0], 'XmasSparks', 7),
    ];
    this.group.add(...this.meshes);
  }

  /** The light the bursts throw on the ground at `t`, into `out` (a Color, may go over 1). */
  static flash(t, out) {
    out.setRGB(0, 0, 0);
    for (const b of BURSTS) {
      const k = burstLight(b, t);
      if (k <= 0) continue;
      const c = mixTo(PAL[b.colors[0]], 0.35);
      out.r += c[0] * k;
      out.g += c[1] * k;
      out.b += c[2] * k;
    }
    return out;
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.meshes) m.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}

// ------------------------------------------------------------------------------------------------
// The wishes in stars
// ------------------------------------------------------------------------------------------------
const STAR_VERT = /* glsl */ `
attribute vec4 iTo;    // xyz: its place, when it sets off (after the burst)
attribute vec4 iDir;   // xyz: how it flies out of the burst, how long it takes to its place
attribute vec4 iLook;  // size, seed, warmth, 1: a bright one with rays
uniform float uTime;
uniform float uFrom;
uniform vec3 uBurst;
varying vec2 vUv;
varying vec4 vLook;
varying float vGain;
void main() {
  float age = uTime - uFrom;
  float e = (1.0 - exp(-1.7 * max(age, 0.0))) / 1.7;
  vec3 fly = uBurst + iDir.xyz * e + vec3(0.0, -1.6 * age * age * 0.5, 0.0);
  float k = clamp((age - iTo.w) / iDir.w, 0.0, 1.0);
  k = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
  vec3 p = mix(fly, iTo.xyz, k);
  float s = iLook.y;
  float tw = 0.78 + 0.22 * sin(uTime * (1.5 + 3.0 * fract(s * 9.1)) + s * 60.0);
  float blink = pow(0.5 + 0.5 * sin(uTime * (0.8 + 1.1 * fract(s * 5.3)) + s * 91.0), 14.0); // now and then one flares
  float size = iLook.x * mix(0.75, 1.0, k) * (1.0 + 0.55 * blink);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * size;
  gl_Position = age < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  vUv = position.xy * 2.0;
  vLook = iLook;
  vGain = (tw + 0.9 * blink) * mix(1.25, 1.0, k) * smoothstep(0.0, 0.15, age);
}
`;
const STAR_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vLook;
varying float vGain;
void main() {
  float d2 = dot(vUv, vUv);
  if (d2 > 1.0) discard;
  float edge = 1.0 - d2;
  vec2 a = abs(vUv);
  // a star: a hot point, a soft halo, four thin rays
  float core = exp(-d2 * 60.0) * 2.4;
  float halo = exp(-d2 * 11.0) * 0.28;
  float rays = (exp(-a.x * 42.0) * exp(-a.y * 4.2) + exp(-a.y * 42.0) * exp(-a.x * 4.2)) * mix(0.35, 0.95, vLook.w);
  vec3 tint = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.86, 0.62), vLook.z);
  gl_FragColor = vec4((tint * (halo + rays) + vec3(core)) * edge * vGain * 1.35, 1.0);
}
`;

/**
 * Where the stars of `lines` stand: along the middles of the letters' strokes, evenly spaced: { pts: [[x, y]],
 * w, h } in units of the first line's height (y up, 0 = the block's middle).
 */
export function lettersOfStars(lines, { font = '600 200px Archivo, "Arial Narrow", Arial, sans-serif', step = 13.5, gap = 1.16 } = {}) {
  const PX = 200;
  const c = document.createElement('canvas');
  const x = c.getContext('2d', { willReadFrequently: true });
  x.font = font;
  if ('letterSpacing' in x) x.letterSpacing = '14px';
  const w = Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width)) + 80);
  const lh = PX * gap;
  const h = Math.ceil(lh * lines.length + 120);
  c.width = w;
  c.height = h;
  x.font = font;
  if ('letterSpacing' in x) x.letterSpacing = '14px';
  x.textAlign = 'center';
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#fff';
  lines.forEach((l, i) => x.fillText(l, w / 2 + 7, 60 + PX * 0.92 + i * lh));
  const data = x.getImageData(0, 0, w, h).data;
  // how deep inside a stroke each pixel lies (a two-pass distance to its edge)
  const D = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) D[i] = data[i * 4 + 3] > 127 ? 1e4 : 0;
  const pass = (i, n, d) => {
    if (D[n] + d < D[i]) D[i] = D[n] + d;
  };
  for (let y = 1; y < h - 1; y++)
    for (let i = y * w + 1; i < y * w + w - 1; i++) {
      pass(i, i - 1, 1);
      pass(i, i - w, 1);
      pass(i, i - w - 1, 1.414);
      pass(i, i - w + 1, 1.414);
    }
  for (let y = h - 2; y > 0; y--)
    for (let i = y * w + w - 2; i > y * w; i--) {
      pass(i, i + 1, 1);
      pass(i, i + w, 1);
      pass(i, i + w + 1, 1.414);
      pass(i, i + w - 1, 1.414);
    }
  // the ridge of that depth is the middle of the stroke
  const ridge = [];
  for (let y = 2; y < h - 2; y++)
    for (let q = 2; q < w - 2; q++) {
      const i = y * w + q;
      const d = D[i];
      if (d < 3) continue;
      if ((d >= D[i - 1] && d >= D[i + 1]) || (d >= D[i - w] && d >= D[i + w])) ridge.push([q, y, d]);
    }
  const r = seeded(1224);
  const deep = ridge.reduce((m, p) => Math.max(m, p[2]), 0);
  // the letters' own ends and corners first (few neighbours on the ridge), then along the strokes
  const key = ridge.map((p) => p[2] + r() * deep * 0.12);
  const order = ridge.map((_, i) => i).sort((a, b) => key[b] - key[a]);
  const cell = step;
  const grid = new Map();
  const pts = [];
  const at = (a, b) => grid.get(a * 10007 + b);
  for (const i of order) {
    const [q, y, d] = ridge[i];
    if (d < deep * 0.5) continue;
    const gx = Math.floor(q / cell);
    const gy = Math.floor(y / cell);
    let ok = true;
    for (let a = gx - 1; a <= gx + 1 && ok; a++)
      for (let b = gy - 1; b <= gy + 1 && ok; b++) for (const p of at(a, b) || []) if ((p[0] - q) ** 2 + (p[1] - y) ** 2 < step * step) ok = false;
    if (!ok) continue;
    const kk = gx * 10007 + gy;
    if (!grid.has(kk)) grid.set(kk, []);
    grid.get(kk).push([q, y]);
    pts.push([(q - w / 2) / PX, (h / 2 - y) / PX]);
  }
  return { pts, w: (w - 80) / PX, h: (lh * lines.length) / PX };
}

export class SkyWishes {
  /** @param {{ lines: string[], uniforms: object, low?: boolean }} o */
  constructor({ lines, uniforms }) {
    const r = seeded(24);
    const S = SKY;
    const T = lettersOfStars(lines);
    const k = Math.min(S.WIDTH / T.w, 17);
    this.size = { w: T.w * k, h: T.h * k };
    const A = { iTo: [[], 4], iDir: [[], 4], iLook: [[], 4] };
    const put = (u, v, size, warm, bright, early = 0) => {
      const a = r() * 6.283;
      const y = r() * 2 - 1;
      const q = Math.sqrt(1 - y * y);
      const sp = 26 + r() * 46;
      // (the lens looks along +x: right is +z)
      A.iTo[0].push(S.X, S.Y + v, u, 0.75 + r() * 0.6 - early);
      A.iDir[0].push(Math.cos(a) * q * sp * 0.6, y * sp, Math.sin(a) * q * sp, 1.35 + r() * 0.75);
      A.iLook[0].push(size, r(), warm, bright);
    };
    for (const [u, v] of T.pts) {
      const bright = r() < 0.13;
      put(u * k, v * k - 3.5, bright ? 5.4 : 3.3 + r() * 0.7, r() < 0.2 ? 0.8 : 0.1, bright ? 1 : 0);
    }
    // the White Star over the words
    const R = 7.6;
    const top = this.size.h / 2 + 5.6;
    for (const [u, v] of starOutline(R, 0.4, 1.05)) put(u, v + top, 3.5, 0.05, 0);
    put(0, top, 19, 0, 1);
    // loose ones that stay in the sky round them
    for (let i = 0; i < 280; i++) {
      const u = (r() - 0.5) * S.WIDTH * 2.4;
      const v = (r() - 0.3) * 84;
      if (Math.abs(u) < this.size.w / 2 + 3 && v < top + R + 3 && v > -this.size.h / 2 - 7) continue;
      put(u, v, 0.9 + r() * r() * 2.2, r() < 0.3 ? 0.7 : 0, 0);
    }
    this.mat = additive(STAR_VERT, STAR_FRAG, { uTime: uniforms.uTime, uFrom: { value: S.AT }, uBurst: { value: new THREE.Vector3(S.X, S.Y, 0) } }, { depthTest: true });
    this.count = A.iTo[0].length / 4;
    this.mesh = quads(A, this.count, this.mat, 'XmasWishes', 8);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
