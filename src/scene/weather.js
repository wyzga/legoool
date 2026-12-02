// Match weather visuals: rain, snow and floodlight mist for the night stadium.
//
//   world.weather.set('clear' | 'rain' | 'snow' | 'mist')
//
// Cost budget (all additive, nothing changes while 'clear'):
//   - ONE instanced draw call for every particle: rain streaks + splash flecks on the pitch,
//     snow flakes, or mist motes. Positions are generated in the vertex shader (seed + time,
//     wrapped inside two boxes that follow the camera: a wide one for the pitch, a small one
//     around the lens for close-ups), so the CPU only writes a few uniforms per frame.
//     Instance count scales with postfx quality (high / medium / low / off) and on mobile.
//   - ONE overcast sky dome draw (hides the stars) while it rains / snows / mists.
//   - No new lights or render passes: the existing floodlight cones get denser (mist),
//     scene fog thickens, the pitch shader gets a wet sheen / snow dusting term (patched once
//     at load, so changing the weather never recompiles anything) and postfx.weatherGrade
//     tints / dims the final image.
// Drops are lit from the 10 floodlight masts (cone falloff + forward scattering toward the
// camera), so the rain reads mostly where the beams cut through it.
import * as THREE from 'three';
import { LOW_END } from './perfTier.js';
import { KLOCUCH_WEATHER } from './klocuchFigure.js';

const MAX_MASTS = 10;
const MAX_INSTANCES = 10000;
const PITCH_HALF_X = 31.2; // pitch + a little run-off (splashes only land here)
const PITCH_HALF_Z = 19.8;

// Visual tunables per weather (gameplay multipliers live in game/weatherRules.js)
export const WEATHER_LOOKS = Object.freeze({
  clear: {
    particles: 0, cloud: 0, fogDensity: null, fogColor: null, cone: 1, halo: 1, wet: 0, snow: 0,
    grade: { sat: 1, tint: [1, 1, 1], exposure: 1, bloom: 1 },
  },
  rain: {
    particles: 9000, mode: 0, fall: 17, wind: [1.6, 0.7], streak: 0.034, width: 0.0075, alpha: 0.5,
    color: [0.72, 0.8, 0.95], fogK: 0.006,
    cloud: 0.92, cloudZenith: [0.018, 0.022, 0.03], cloudHorizon: [0.075, 0.08, 0.095],
    fogDensity: 0.0058, fogColor: 0x1d2532, cone: 1.75, halo: 1.18, wet: 1, snow: 0,
    grade: { sat: 0.8, tint: [0.93, 0.97, 1.06], exposure: 0.93, bloom: 1.25 },
  },
  snow: {
    particles: 6500, mode: 1, fall: 1.35, wind: [0.45, 0.2], flake: 0.085, alpha: 0.85,
    color: [0.93, 0.96, 1.0], fogK: 0.008,
    cloud: 0.9, cloudZenith: [0.03, 0.034, 0.045], cloudHorizon: [0.11, 0.115, 0.135],
    fogDensity: 0.0068, fogColor: 0x3a4352, cone: 1.6, halo: 1.15, wet: 0.25, snow: 1,
    grade: { sat: 0.84, tint: [0.93, 0.99, 1.1], exposure: 1.0, bloom: 1.15 },
  },
  mist: {
    particles: 2200, mode: 2, fall: 0.18, wind: [0.35, 0.12], flake: 0.03, alpha: 0.8,
    color: [0.85, 0.9, 1.0], fogK: 0.004,
    cloud: 0.8, cloudZenith: [0.04, 0.046, 0.058], cloudHorizon: [0.12, 0.13, 0.15],
    fogDensity: 0.014, fogColor: 0x5a6472, cone: 3.1, halo: 1.4, wet: 0.35, snow: 0,
    grade: { sat: 0.82, tint: [0.97, 0.99, 1.05], exposure: 1.0, bloom: 1.7 },
  },
});

const QUALITY_SCALE = { high: 1, medium: 0.75, low: 0.42, lite: 0.32, off: 0.32 };
const SNOW_START = 0.25; // dusting at kickoff (0..1), grows to full over SNOW_FULL_SEC of play
const SNOW_FULL_SEC = 300;
const FIG_SNOW_START = 0.3; // snow on the minifigs at kickoff (0..1), grows with the pitch's
const SNOW_LINE_COLOR = new THREE.Color('#ff7a14'); // pitch markings in the snow (sRGB, stored linear)

// ---------------------------------------------------------------------------
// Particle shader (rain streaks / splash flecks / snow flakes / mist motes)
// ---------------------------------------------------------------------------
const PARTICLE_VERT = /* glsl */ `
uniform float uTime;
uniform float uTimeScale;
uniform float uMode;      // 0 rain, 1 snow, 2 mist motes
uniform float uFall;
uniform vec2 uWind;
uniform float uStreak;
uniform float uWidth;
uniform float uFlake;
uniform float uAlpha;
uniform float uFogK;
uniform float uPixelK;    // world size of one pixel at distance 1
uniform vec3 uCamPos;
uniform vec3 uFarCenter;
uniform vec3 uFarSize;
uniform vec3 uNearCenter;
uniform vec3 uNearSize;
uniform vec3 uMastPos[${MAX_MASTS}];
uniform vec3 uMastDir[${MAX_MASTS}];
uniform int uMastCount;

attribute vec4 aSeed;     // xyz position seed, w size / speed seed
attribute float aKind;    // 0 wide box, 1 near-lens box, 2 splash fleck

varying vec2 vUv;
varying float vA;
varying float vShape;     // 0 streak, 1 soft disc, 2 splash crown

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// floodlight beams + pitch fill; fwd = forward scattering toward the camera
float lightAt(vec3 p, vec3 viewDir, float fwdPow, float fwdGain) {
  float lit = 0.0;
  for (int i = 0; i < ${MAX_MASTS}; i++) {
    if (i >= uMastCount) break;
    vec3 d = p - uMastPos[i];
    float dl = max(length(d), 0.001);
    vec3 dn = d / dl;
    float beam = smoothstep(0.9, 0.978, dot(dn, uMastDir[i]));
    float fall = 1.0 / (1.0 + dl * dl * 0.0011);
    float fwd = pow(max(dot(dn, -viewDir), 0.0), fwdPow);
    lit += beam * fall * (0.55 + fwdGain * fwd);
  }
  vec2 o = max(abs(p.xz) - vec2(30.0, 19.0), 0.0);
  float overPitch = exp(-dot(o, o) * 0.004) * smoothstep(38.0, 6.0, p.y);
  return 0.035 + lit * 1.7 + overPitch * 0.2;
}

void main() {
  float kind = aKind;
  float rain = 1.0 - step(0.5, uMode);
  if (kind > 1.5 && rain < 0.5) kind = 1.0; // splash slots become near flakes / motes

  vec3 pos;
  float fade = 1.0;
  float spd = uFall * (0.8 + 0.4 * aSeed.w);
  vShape = rain > 0.5 ? 0.0 : 1.0;

  if (kind < 1.5) {
    bool isNear = kind > 0.5;
    vec3 c = isNear ? uNearCenter : uFarCenter;
    vec3 s = isNear ? uNearSize : uFarSize;
    vec3 p = aSeed.xyz * s * 5.0;
    p.y -= uTime * spd;
    p.xz += uWind * uTime * (0.75 + 0.5 * aSeed.w);
    if (rain < 0.5) {
      float ph = aSeed.w * 43.0;
      float sway = uMode > 1.5 ? 1.4 : 0.8;
      p.x += sin(uTime * (0.5 + 0.6 * aSeed.x) + ph) * sway;
      p.z += cos(uTime * (0.45 + 0.5 * aSeed.z) + ph * 1.3) * sway;
      p.y += sin(uTime * (0.8 + aSeed.y) + ph) * (uMode > 1.5 ? 0.6 : 0.15);
    }
    vec3 bmin = c - s * 0.5;
    pos = bmin + mod(p - bmin, s);
    vec3 q = abs(pos - c) / s;
    fade = 1.0 - smoothstep(0.34, 0.5, max(q.x, q.z));
    fade *= 1.0 - smoothstep(isNear ? 0.34 : 0.44, 0.5, q.y);
  } else {
    // splash fleck: re-spawns at a random pitch spot every cycle
    float period = 0.42 + aSeed.w * 0.38;
    float tt = uTime / period + aSeed.x * 11.0;
    float cyc = floor(tt);
    float ph = fract(tt);
    vec2 h = hash22(vec2(cyc * 0.731 + aSeed.y * 97.0, aSeed.z * 131.0 + cyc * 0.173));
    bool nearS = aSeed.z < 0.45;
    vec2 area = nearS ? uNearSize.xz * 0.9 : uFarSize.xz * 0.7;
    vec2 ctr = nearS ? uNearCenter.xz : uFarCenter.xz;
    vec2 xz = ctr + (h - 0.5) * area;
    float inPitch = step(abs(xz.x), ${PITCH_HALF_X.toFixed(1)}) * step(abs(xz.y), ${PITCH_HALF_Z.toFixed(1)});
    pos = vec3(xz.x, 0.02, xz.y);
    fade = inPitch * pow(1.0 - ph, 1.6) * smoothstep(0.0, 0.08, ph);
    vShape = 2.0;
    vUv = vec2(position.x, position.y);
    vec3 toCamS = uCamPos - pos;
    float distS = length(toCamS);
    vec3 sideS = normalize(vec3(toCamS.z, 0.0, -toCamS.x) + 1e-5);
    float pixS = distS * uPixelK;
    float w = max(0.05 + 0.1 * ph, pixS * 1.5);
    float hgt = max(0.035 + 0.075 * sin(ph * 3.14159), pixS * 1.5);
    float thinS = min(1.0, (0.05 + 0.1 * ph) / w);
    vec3 wpS = pos + sideS * position.x * w + vec3(0.0, 1.0, 0.0) * position.y * hgt;
    vec3 viewS = -toCamS / max(distS, 0.001);
    vA = uAlpha * 0.6 * fade * thinS * lightAt(pos + vec3(0.0, 0.3, 0.0), viewS, 2.0, 0.4) * exp(-distS * uFogK);
    gl_Position = projectionMatrix * viewMatrix * vec4(wpS, 1.0);
    return;
  }

  vec3 toCam = uCamPos - pos;
  float dist = max(length(toCam), 0.001);
  toCam /= dist;
  vec3 viewDir = -toCam;
  float pix = dist * uPixelK;
  vec3 wp;
  float thin;
  float lit;
  if (rain > 0.5) {
    vec3 axis = normalize(vec3(uWind.x, -spd, uWind.y));
    vec3 side = normalize(cross(axis, toCam) + 1e-5);
    float w = max(uWidth, pix * 1.0);
    thin = uWidth / w;
    float len = max(spd * uStreak * max(uTimeScale, 0.06) + 0.06, pix * 4.0);
    wp = pos + side * position.x * w + axis * (position.y - 0.5) * len;
    lit = lightAt(pos, viewDir, 6.0, 2.6);
    fade *= smoothstep(0.9, 3.4, dist);
  } else {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + 1e-5);
    vec3 up = cross(toCam, right);
    float size = uFlake * (0.55 + 0.9 * aSeed.w);
    float s = max(size, pix * 1.6);
    thin = (size / s) * (size / s);
    wp = pos + (right * position.x + up * (position.y * 2.0 - 1.0)) * s * 0.5;
    lit = uMode > 1.5 ? lightAt(pos, viewDir, 4.0, 1.8) * 1.6 - 0.12 : lightAt(pos, viewDir, 3.0, 0.7) + 0.12;
    fade *= smoothstep(0.6, 2.2, dist);
  }
  vUv = vec2(position.x, position.y);
  vA = uAlpha * fade * thin * max(lit, 0.0) * exp(-dist * uFogK);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vA;
varying float vShape;
void main() {
  float a;
  if (vShape < 0.5) {
    float x = vUv.x;
    a = (1.0 - x * x) * sin(3.14159 * clamp(vUv.y, 0.0, 1.0));
  } else if (vShape < 1.5) {
    float r = length(vec2(vUv.x, vUv.y * 2.0 - 1.0));
    a = 1.0 - smoothstep(0.15, 1.0, r);
  } else {
    // crown: thin bright base + three flicked droplets
    vec2 u = vUv;
    vec2 c0 = vec2(u.x, u.y - 0.62);
    vec2 c1 = vec2(abs(u.x) - 0.62, u.y - 0.36);
    float base = exp(-u.y * u.y * 90.0) * (1.0 - u.x * u.x);
    a = base * 0.7 + exp(-dot(c0, c0) * 40.0) + exp(-dot(c1, c1) * 45.0) * 0.8;
  }
  if (a * vA < 0.002) discard;
  gl_FragColor = vec4(uColor, clamp(a * vA, 0.0, 4.0));
}`;

// ---------------------------------------------------------------------------
// Overcast dome (rain / snow / mist hide the stars; lit from below by the bowl)
// ---------------------------------------------------------------------------
const CLOUD_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const CLOUD_FRAG = /* glsl */ `
uniform float uCover;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uHorizon;
varying vec3 vDir;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec2 uv = d.xz / max(h + 0.28, 0.12) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
  float n = vnoise(uv) * 0.55 + vnoise(uv * 2.3 + 7.1) * 0.3 + vnoise(uv * 5.1 + 3.7) * 0.15;
  vec3 col = mix(uHorizon, uZenith, smoothstep(-0.05, 0.55, h));
  // underside of the cloud deck catches the stadium glow near the horizon
  col *= 0.7 + 0.6 * n;
  col += uHorizon * 0.6 * exp(-max(h, 0.0) * 7.0) * n;
  gl_FragColor = vec4(col, uCover);
}`;

// Pitch shader patch: wet sheen (puddles, darker turf) + snow dusting from the touchlines in
const PITCH_PARS = /* glsl */ `
uniform float uWxWet;
uniform float uWxSnow;
uniform vec2 uWxSize;
float wxHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float wxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wxHash(i), wxHash(i + vec2(1, 0)), f.x), mix(wxHash(i + vec2(0, 1)), wxHash(i + vec2(1, 1)), f.x), f.y);
}
`;

export class WeatherFx {
  constructor(world) {
    this.world = world;
    this.kind = 'clear';
    this.look = WEATHER_LOOKS.clear;
    this.time = 0;
    this.age = 0;
    this._attached = false;
    this._v = new THREE.Vector3();
    this._fwd = new THREE.Vector3();

    this.group = new THREE.Group();
    this.group.name = 'Weather';

    // --- particles: one instanced quad field ---
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(MAX_INSTANCES * 4);
    const kinds = new Float32Array(MAX_INSTANCES);
    let s = 0x9e3779b9;
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 1000003) / 1000003;
    };
    for (let i = 0; i < MAX_INSTANCES; i++) {
      seeds[i * 4] = rnd();
      seeds[i * 4 + 1] = rnd();
      seeds[i * 4 + 2] = rnd();
      seeds[i * 4 + 3] = rnd();
      // interleaved so a lower instanceCount keeps the mix: 60 % wide box, 30 % near lens, 10 % splashes
      const m = i % 10;
      kinds[i] = m < 6 ? 0 : m < 9 ? 1 : 2;
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
    geo.instanceCount = 0;
    this.particleGeo = geo;

    const mastPos = Array.from({ length: MAX_MASTS }, () => new THREE.Vector3(0, -999, 0));
    const mastDir = Array.from({ length: MAX_MASTS }, () => new THREE.Vector3(0, -1, 0));
    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTimeScale: { value: 1 },
        uMode: { value: 0 },
        uFall: { value: 17 },
        uWind: { value: new THREE.Vector2() },
        uStreak: { value: 0.034 },
        uWidth: { value: 0.016 },
        uFlake: { value: 0.08 },
        uAlpha: { value: 0.5 },
        uFogK: { value: 0.006 },
        uPixelK: { value: 0.001 },
        uCamPos: { value: new THREE.Vector3() },
        uFarCenter: { value: new THREE.Vector3() },
        uFarSize: { value: new THREE.Vector3(84, 40, 84) },
        uNearCenter: { value: new THREE.Vector3() },
        uNearSize: { value: new THREE.Vector3(16, 11, 16) },
        uMastPos: { value: mastPos },
        uMastDir: { value: mastDir },
        uMastCount: { value: 0 },
        uColor: { value: new THREE.Color(0.75, 0.82, 0.95) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.particles = new THREE.Mesh(geo, this.particleMat);
    this.particles.name = 'WeatherParticles';
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 3;
    this.particles.visible = false;
    this.group.add(this.particles);

    // --- overcast dome ---
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      uniforms: {
        uCover: { value: 0 },
        uTime: { value: 0 },
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.cloudDome = new THREE.Mesh(new THREE.SphereGeometry(290, 32, 16), this.cloudMat);
    this.cloudDome.name = 'WeatherOvercast';
    this.cloudDome.renderOrder = -9; // right after the star dome (-10)
    this.cloudDome.visible = false;
    this.group.add(this.cloudDome);

    // pitch shader uniforms (shared with the patched pitch material)
    this.pitchU = { uWxWet: { value: 0 }, uWxSnow: { value: 0 }, uWxSize: { value: new THREE.Vector2(64, 42) } };
    this._ballMats = [];
    this._sprites = [];
    this._base = null;
  }

  /** After world.init(): read the stadium (masts, fog, pitch, cones) and patch the pitch shader once. */
  attach() {
    if (this._attached) return;
    const world = this.world;
    const scene = world.scene;
    const stadium = world.stadium;
    scene.add(this.group);

    const cones = stadium?.floodlightCones || [];
    const q = new THREE.Quaternion();
    const U = this.particleMat.uniforms;
    let n = 0;
    for (const cone of cones) {
      if (n >= MAX_MASTS) break;
      cone.updateWorldMatrix(true, false);
      cone.getWorldPosition(U.uMastPos.value[n]);
      cone.getWorldQuaternion(q);
      U.uMastDir.value[n].set(0, -1, 0).applyQuaternion(q).normalize();
      n++;
    }
    U.uMastCount.value = n;

    this._base = {
      fogDensity: scene.fog?.density ?? 0.0021,
      fogColor: scene.fog?.color?.clone() ?? new THREE.Color(0x050a18),
      cone: stadium?.coneMat?.uniforms?.uOpacity?.value ?? 0.072,
    };
    this._sprites = (stadium?.floodlightSprites || []).map((fs) => ({ fs, base: fs.baseScale }));

    // Pitch: wet sheen + snow dusting (patched once; weather changes only move uniforms)
    const pitch = scene.getObjectByName('PlayablePitchOverlay');
    const pm = pitch?.material;
    if (pm && pm.isMeshStandardMaterial) {
      const gp = pitch.geometry?.parameters;
      if (gp?.width) this.pitchU.uWxSize.value.set(gp.width, gp.height);
      const U2 = this.pitchU;
      const prev = pm.onBeforeCompile;
      pm.onBeforeCompile = (shader, renderer) => {
        prev?.call(pm, shader, renderer);
        Object.assign(shader.uniforms, U2);
        // world-space XZ of the pitch fragment (the pitch texture's UVs may repeat)
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWxPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWxPos = (modelMatrix * vec4(transformed, 1.0)).xz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vWxPos;\n${PITCH_PARS}`)
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            {
              vec2 wxP = vWxPos;
              float wxPud = smoothstep(0.52, 0.8, wxNoise(wxP * 0.16) * 0.7 + wxNoise(wxP * 0.55) * 0.3);
              diffuseColor.rgb *= mix(1.0, 0.86 - 0.06 * wxPud, uWxWet);
              // snow settles in from the pitch edges, broken into drifts, plus a few clumps inside
              vec2 wxE = uWxSize * 0.5 - abs(wxP);
              float wxEdge = min(wxE.x, wxE.y);
              float wxN = wxNoise(wxP * 0.7) * 0.55 + wxNoise(wxP * 2.3) * 0.3 + wxNoise(wxP * 7.0) * 0.15;
              float wxCover = 1.0 - smoothstep(0.0, 2.0 + 9.0 * uWxSnow, wxEdge + (wxN - 0.5) * 5.0);
              wxCover = max(wxCover, smoothstep(0.74, 0.92, wxN) * 0.35 * uWxSnow);
              #ifdef BP_LINES
              wxCover *= 1.0 - bpLineK; // swept lines: the (orange) markings stay readable in the drifts
              #endif
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), clamp(wxCover, 0.0, 0.92) * step(0.001, uWxSnow));
            }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            {
              float wxPud2 = smoothstep(0.52, 0.8, wxNoise(vWxPos * 0.16) * 0.7 + wxNoise(vWxPos * 0.55) * 0.3);
              roughnessFactor = mix(roughnessFactor, mix(0.32, 0.07, wxPud2), uWxWet);
            }`
          );
      };
      const prevKey = pm.customProgramCacheKey?.bind(pm);
      pm.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|wx3`;
      pm.needsUpdate = true;
    }

    // Pitch markings: white tiles, orange in the snow (stadium.pitchUniforms from brickPitch.js)
    this._lineU = world.stadium?.pitchUniforms?.uBpWhite || null;
    this._lineWhite = this._lineU ? this._lineU.value.clone() : null;

    // Ball: remember its colours for the hi-vis orange snow ball
    const ball = world.ballVisual?.ballModel;
    ball?.traverse((c) => {
      if (!c.isMesh) return;
      for (const m of Array.isArray(c.material) ? c.material : [c.material]) {
        if (m?.color && !this._ballMats.some((b) => b.m === m)) this._ballMats.push({ m, color: m.color.clone() });
      }
    });

    this._attached = true;
    this._apply();
  }

  /** 'clear' | 'rain' | 'snow' | 'mist' */
  set(kind) {
    const k = WEATHER_LOOKS[kind] ? kind : 'clear';
    if (k !== this.kind) {
      this.kind = k;
      this.age = 0;
    }
    this.look = WEATHER_LOOKS[k];
    this._apply();
    return k;
  }

  _particleCount() {
    const L = this.look;
    if (!L.particles) return 0;
    const q = this.world.postfx?.quality || 'high';
    let f = QUALITY_SCALE[q] ?? 1;
    if (LOW_END) f = Math.min(f, 0.42);
    return Math.min(MAX_INSTANCES, Math.round(L.particles * f));
  }

  _apply() {
    if (!this._attached) return;
    const L = this.look;
    const world = this.world;
    const scene = world.scene;
    const B = this._base;
    const U = this.particleMat.uniforms;

    // particles
    const count = this._particleCount();
    this.particleGeo.instanceCount = count;
    this.particles.visible = count > 0;
    if (count > 0) {
      U.uMode.value = L.mode;
      U.uFall.value = L.fall;
      U.uWind.value.set(L.wind[0], L.wind[1]);
      U.uStreak.value = L.streak ?? 0.03;
      U.uWidth.value = L.width ?? 0.016;
      U.uFlake.value = L.flake ?? 0.08;
      U.uAlpha.value = L.alpha;
      U.uFogK.value = L.fogK;
      U.uColor.value.setRGB(L.color[0], L.color[1], L.color[2]);
    }

    // overcast
    this.cloudDome.visible = L.cloud > 0;
    this.cloudMat.uniforms.uCover.value = L.cloud;
    if (L.cloud > 0) {
      this.cloudMat.uniforms.uZenith.value.setRGB(...L.cloudZenith);
      this.cloudMat.uniforms.uHorizon.value.setRGB(...L.cloudHorizon);
    }

    // fog
    if (scene.fog && B) {
      scene.fog.density = L.fogDensity ?? B.fogDensity;
      if (L.fogColor != null) scene.fog.color.setHex(L.fogColor);
      else scene.fog.color.copy(B.fogColor);
    }

    // floodlight beams & lamp halos
    const cu = world.stadium?.coneMat?.uniforms?.uOpacity;
    if (cu && B) cu.value = B.cone * L.cone;
    for (const s of this._sprites) s.fs.baseScale = s.base * L.halo;

    // pitch surface
    this.pitchU.uWxWet.value = L.wet;
    this.pitchU.uWxSnow.value = L.snow ? Math.min(1, SNOW_START + this.age / SNOW_FULL_SEC) : 0;

    // the minifigs: raindrops on the plastic / snow settling on them (klocuchFigure.js)
    KLOCUCH_WEATHER.uKfWet.value = this.kind === 'rain' ? 1 : 0;
    KLOCUCH_WEATHER.uKfSnow.value = L.snow ? Math.min(1, FIG_SNOW_START + this.age / SNOW_FULL_SEC) : 0;

    // orange pitch markings in the snow (white ones vanish in the drifts along the touchlines)
    if (this._lineU) this._lineU.value.copy(this.kind === 'snow' ? SNOW_LINE_COLOR : this._lineWhite);

    // hi-vis orange ball in the snow
    for (const b of this._ballMats) {
      if (this.kind === 'snow' && b.color.r + b.color.g + b.color.b > 1.5) b.m.color.setRGB(1.0, 0.28, 0.015);
      else b.m.color.copy(b.color);
    }

    // postfx weather grade
    const wg = world.postfx?.weatherGrade;
    if (wg) {
      wg.sat = L.grade.sat;
      wg.tint.set(L.grade.tint[0], L.grade.tint[1], L.grade.tint[2]);
      wg.exposure = L.grade.exposure;
      wg.bloom = L.grade.bloom;
    }
  }

  /** Per frame, after the camera moved. realStep: wall-clock dt, step: slow-mo scaled dt. */
  update(realStep, step, camera) {
    if (!this._attached || this.kind === 'clear' || !camera) return;
    this.time += step;
    this.age += step;
    const U = this.particleMat.uniforms;

    if (this.particles.visible) {
      const want = this._particleCount();
      if (want !== this.particleGeo.instanceCount) this.particleGeo.instanceCount = want;
      U.uTime.value = this.time;
      U.uTimeScale.value = realStep > 0 ? Math.min(1, step / realStep) : 1;
      const cam = camera.getWorldPosition(this._v);
      U.uCamPos.value.copy(cam);
      const fwd = camera.getWorldDirection(this._fwd);
      // wide box: centred ahead of the camera, vertically pinned from the plaza to above the masts
      const hx = fwd.x;
      const hz = fwd.z;
      const hl = Math.hypot(hx, hz) || 1;
      const ahead = this.look.mode === 2 ? 26 : 30;
      U.uFarCenter.value.set(cam.x + (hx / hl) * ahead, 15, cam.z + (hz / hl) * ahead);
      // near box: around the lens, slightly ahead
      U.uNearCenter.value.set(cam.x + fwd.x * 5, cam.y + fwd.y * 5, cam.z + fwd.z * 5);
      const h = this.world.renderer?.domElement?.height || 720;
      U.uPixelK.value = (2 * Math.tan(THREE.MathUtils.degToRad((camera.fov || 50) * 0.5))) / Math.max(1, h);
    }
    if (this.cloudDome.visible) this.cloudMat.uniforms.uTime.value = this.time;

    // snow slowly settles from the touchlines in over the match
    if (this.look.snow) {
      this.pitchU.uWxSnow.value = Math.min(1, SNOW_START + this.age / SNOW_FULL_SEC);
      KLOCUCH_WEATHER.uKfSnow.value = Math.min(1, FIG_SNOW_START + this.age / SNOW_FULL_SEC);
    }
    KLOCUCH_WEATHER.uKfTime.value = this.time;
  }

  /** Compile the particle / dome programs now (call under a black frame). */
  prewarm(renderer, camera) {
    if (!this._attached || !renderer || !camera) return;
    const pv = this.particles.visible;
    const cv = this.cloudDome.visible;
    this.particles.visible = true;
    this.cloudDome.visible = true;
    try {
      renderer.compile(this.group, camera, this.world.scene);
    } catch {
      // best effort
    }
    this.particles.visible = pv;
    this.cloudDome.visible = cv;
  }

  getStatus() {
    return {
      kind: this.kind,
      particles: this.particles.visible ? this.particleGeo.instanceCount : 0,
      cloud: this.cloudDome.visible,
      fog: this.world.scene.fog?.density,
      wet: this.pitchU.uWxWet.value,
      snow: +this.pitchU.uWxSnow.value.toFixed(3),
      figWet: KLOCUCH_WEATHER.uKfWet.value,
      figSnow: +KLOCUCH_WEATHER.uKfSnow.value.toFixed(3),
    };
  }

  dispose() {
    this.set('clear');
    this.group.parent?.remove(this.group);
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.cloudDome.geometry.dispose();
    this.cloudMat.dispose();
  }
}
