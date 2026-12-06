// Cinematic post-processing for the night stadium.
//
//   scene ─► HDR target (MSAA + depth)
//            ├─ [DOF]    half-res CoC prep ─► half-res bokeh gather ─► full-res composite
//            ├─ [bloom]  half-res threshold ─► dual-filter down/up chain
//            ├─ [flare]  N×1 depth-occlusion probe ─► half-res ghosts / starburst / anamorphic streak
//            └─ final:   camera motion blur (depth reprojection) + bloom + flare + chromatic
//                        aberration + vignette + exposure flash ─► ACES + sRGB (same as the
//                        renderer's own output) + grain / dither ─► screen
//
// Every optional pass is skipped while its amount is 0, so normal play costs one HDR scene
// render + a small bloom chain + the final pass. 'off' quality renders straight to the canvas
// exactly like before.
//
// Driving it (world.postfx):
//   postfx.setCinematic(amount 0..1 | null, { duration })  override the auto "cinematic" amount
//   postfx.setFocus(Vector3 | Object3D | {x,y,z} | distance | null, strength = 1)  DOF focus
//   postfx.pulse('goal' | 'hit' | 'flash' | 'cut', strength = 1)
//   postfx.setGrade({ saturation, tint: [r, g, b] } | null, { rate })  colour grade (super shot)
//   postfx.setQuality('auto' | 'high' | 'medium' | 'low' | 'lite' | 'off')
//   postfx.getStatus()
// Without any calls it reads the camera controller every frame: intro cinematic pose
// (cameraController.cinematic, optional .shot), goal-celebration shot provider, goal focus,
// camera-mode switches and the draft orbit, and derives cinematic amount, focus and DOF.
// Motion blur always follows the real camera velocity (reprojected through depth).
import * as THREE from 'three';
import { LOW_END, SOFTWARE_GPU } from './perfTier.js';

const MAX_LIGHTS = 10;
const MAX_MB_SAMPLES = 16;
const MAX_DOF_SAMPLES = 32;

// pixelRatioCap: the scene (4x MSAA, half float) renders at most at this device-pixel ratio and the
// final pass upscales it to the canvas. 1.5 instead of 2 on Retina / 4K screens shades ~44% fewer
// pixels; under bloom, grading and MSAA the difference is hard to spot.
const QUALITY = Object.freeze({
  high: { samples: 4, bloomLevels: 5, mbSamples: 12, dofSamples: 24, pixelRatioCap: 1.5 },
  medium: { samples: 4, bloomLevels: 5, mbSamples: 8, dofSamples: 16, pixelRatioCap: 1.35 },
  low: { samples: 2, bloomLevels: 4, mbSamples: 6, dofSamples: 12, pixelRatioCap: 1.25 },
  // last automatic step (phones still slow on 'low'): the scene at 1x DPR, a shorter bloom chain
  lite: { samples: 2, bloomLevels: 3, mbSamples: 4, dofSamples: 8, pixelRatioCap: 1.0 },
});
const QUALITY_ORDER = ['high', 'medium', 'low', 'lite', 'off'];
const OFF_STAGES = 2; // automatic steps after 'off' (see _watchPerfOff)
const AUTO_MEMORY_KEY = 'hwg-gfx-auto';
const AUTO_MEMORY_DAYS = 21;

const clamp = THREE.MathUtils.clamp;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (cur, target, step, up, down) =>
  cur + (target - cur) * (1 - Math.exp(-(target > cur ? up : down) * step));

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const DEPTH_FN = /* glsl */ `
uniform float uNear;
uniform float uFar;
float linearDepth(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }
`;

const SAFE_FN = /* glsl */ `
// NaN / Inf / negative guard (max() returns the non-NaN operand on GPUs; isnan() gets optimised away on D3D)
vec3 safe3(vec3 c) { return min(max(c, vec3(0.0)), vec3(60000.0)); }
`;

const BLOOM_PREFILTER = /* glsl */ `
${SAFE_FN}
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
uniform float uCap;
varying vec2 vUv;
float bright(vec3 c) { return max(c.r, max(c.g, c.b)); }
void main() {
  vec3 a = safe3(texture2D(tSrc, vUv + vec2(-uTexel.x, -uTexel.y)).rgb);
  vec3 b = safe3(texture2D(tSrc, vUv + vec2( uTexel.x, -uTexel.y)).rgb);
  vec3 c = safe3(texture2D(tSrc, vUv + vec2(-uTexel.x,  uTexel.y)).rgb);
  vec3 d = safe3(texture2D(tSrc, vUv + vec2( uTexel.x,  uTexel.y)).rgb);
  // Karis average: tames single-pixel fireflies (specular sparkles) before they bloom
  float wa = 1.0 / (1.0 + bright(a));
  float wb = 1.0 / (1.0 + bright(b));
  float wc = 1.0 / (1.0 + bright(c));
  float wd = 1.0 / (1.0 + bright(d));
  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  float br = bright(col);
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  col *= contrib;
  // soft cap: broad specular hot spots (stand roofs under the spots reach 50+) glow like a lamp, not a blob
  float m = max(col.r, max(col.g, col.b));
  col *= uCap / max(uCap, m);
  gl_FragColor = vec4(col, 1.0);
}`;

const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv - uTexel).rgb;
  s += texture2D(tSrc, vUv + uTexel).rgb;
  s += texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb;
  s += texture2D(tSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  gl_FragColor = vec4(s * 0.125, 1.0);
}`;

const BLOOM_UP = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec2 h = uTexel;
  vec3 s = texture2D(tSrc, vUv + vec2(-2.0 * h.x, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(2.0 * h.x, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0, -2.0 * h.y)).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0, 2.0 * h.y)).rgb;
  s += texture2D(tSrc, vUv + vec2(-h.x, h.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(h.x, h.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb * 2.0;
  gl_FragColor = vec4(s * (uWeight / 12.0), 1.0);
}`;

// One fragment per light: fraction of a small disc around the lamp that is not hidden by
// geometry in front of it (stands, roof, players) and lies on screen.
const FLARE_VIS = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 uLights[${MAX_LIGHTS}];
uniform vec2 uRadius;
${DEPTH_FN}
void main() {
  int i = int(gl_FragCoord.x);
  vec4 L = uLights[i];
  float vis = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 uv = L.xy + vec2(float(x), float(y)) * uRadius * 0.5;
      float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
      float z = linearDepth(texture2D(tDepth, clamp(uv, 0.0, 1.0)).x);
      vis += inside * step(L.z - L.w, z);
    }
  }
  gl_FragColor = vec4(vec3(vis / 25.0), 1.0);
}`;

const FLARE = /* glsl */ `
uniform sampler2D tVis;
uniform vec4 uLights[${MAX_LIGHTS}];
uniform vec3 uLightCol[${MAX_LIGHTS}];
uniform int uCount;
uniform float uAspect;
uniform float uStrength;
uniform float uStreak;
uniform float uGhosts;
varying vec2 vUv;
const float GK[6] = float[6](0.42, 1.28, 1.55, 1.9, 2.35, 0.8);
const float GR[6] = float[6](0.022, 0.055, 0.016, 0.085, 0.035, 0.012);
const vec3 GT[6] = vec3[6](
  vec3(1.0, 0.72, 0.35), vec3(0.35, 0.9, 0.6), vec3(0.55, 0.65, 1.0),
  vec3(0.75, 0.45, 1.0), vec3(1.0, 0.85, 0.55), vec3(0.4, 0.8, 1.0));
void main() {
  vec3 acc = vec3(0.0);
  vec2 asp = vec2(uAspect, 1.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uCount) break;
    float vis = texture2D(tVis, vec2((float(i) + 0.5) / ${MAX_LIGHTS}.0, 0.5)).r;
    vec3 lc = uLightCol[i] * vis;
    if (lc.r + lc.g + lc.b < 1e-3) continue;
    vec2 lp = uLights[i].xy;
    vec2 d = (vUv - lp) * asp;
    float r = length(d);
    // core + 6-ray starburst (aperture blades)
    float ang = atan(d.y, d.x);
    float star = pow(abs(cos(ang * 3.0 + 0.4)), 48.0) * exp(-r * 11.0) * 0.55;
    float glow = exp(-r * 40.0) * 0.5;
    // anamorphic horizontal streak, cool blue
    float streak = exp(-abs(d.y) * 300.0) * (exp(-abs(d.x) * 2.6) * 0.55 + exp(-abs(d.x) * 9.0) * 0.6);
    vec3 col = lc * (star + glow) + lc * streak * uStreak * vec3(0.45, 0.7, 1.35);
    // ghosts on the axis through the frame centre
    vec2 axis = vec2(0.5) - lp;
    for (int g = 0; g < 6; g++) {
      vec2 gp = lp + axis * GK[g];
      float gr = length((vUv - gp) * asp);
      float disk = 1.0 - smoothstep(GR[g] * 0.55, GR[g], gr);
      float rim = exp(-pow((gr - GR[g] * 0.92) / (GR[g] * 0.12 + 0.001), 2.0)) * 0.6;
      col += lc * GT[g] * (disk * 0.55 + rim) * 0.1 * uGhosts;
    }
    // faint halo ring around the lamp
    col += lc * vec3(0.6, 0.8, 1.0) * exp(-pow((r - 0.16) / 0.018, 2.0)) * 0.035 * uGhosts;
    acc += col;
  }
  gl_FragColor = vec4(acc * uStrength, 1.0);
}`;

const COC_FN = /* glsl */ `
uniform float uFocus;
uniform float uRange;
uniform float uAperture;
float coc(float z) {
  float d = max(abs(z - uFocus) - uRange, 0.0);
  return clamp(d / max(z, 0.1) * uAperture, 0.0, 1.0);
}`;

const DOF_PREP = /* glsl */ `
${SAFE_FN}
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
varying vec2 vUv;
${DEPTH_FN}
${COC_FN}
void main() {
  vec3 c = texture2D(tColor, vUv + vec2(-0.5, -0.5) * uTexel).rgb;
  c += texture2D(tColor, vUv + vec2(0.5, -0.5) * uTexel).rgb;
  c += texture2D(tColor, vUv + vec2(-0.5, 0.5) * uTexel).rgb;
  c += texture2D(tColor, vUv + vec2(0.5, 0.5) * uTexel).rgb;
  float z = linearDepth(texture2D(tDepth, vUv).x);
  // clamp keeps broad specular hot spots from turning into huge white bokeh discs
  gl_FragColor = vec4(min(safe3(c * 0.25), vec3(8.0)), coc(z));
}`;

// Scatter-as-gather bokeh: a sample only contributes if its own blur disc reaches this pixel,
// so the sharp subject never smears a halo over the blurred stands behind it.
const DOF_BLUR = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uMaxRadius;
uniform int uSamples;
varying vec2 vUv;
void main() {
  vec4 c0 = texture2D(tSrc, vUv);
  float rc = c0.a * uMaxRadius;
  vec3 acc = c0.rgb;
  float wsum = 1.0;
  float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float n = float(uSamples);
  for (int k = 0; k < ${MAX_DOF_SAMPLES}; k++) {
    if (k >= uSamples) break;
    float fk = float(k) + 0.5;
    float rr = sqrt(fk / n);
    float a = fk * 2.39996323 + rot;
    float dist = rr * uMaxRadius;
    vec4 s = texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * dist * uTexel);
    float w = clamp(s.a * uMaxRadius - dist + 1.0, 0.0, 1.0) * clamp(rc - dist + 1.0, 0.0, 1.0);
    acc += s.rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, c0.a);
}`;

const DOF_COMPOSITE = /* glsl */ `
${SAFE_FN}
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tBlur;
uniform vec2 uHalfTexel;
varying vec2 vUv;
${DEPTH_FN}
${COC_FN}
void main() {
  vec3 sharp = safe3(texture2D(tColor, vUv).rgb);
  float c = coc(linearDepth(texture2D(tDepth, vUv).x));
  vec3 b = texture2D(tBlur, vUv + vec2(-0.5, -0.5) * uHalfTexel).rgb;
  b += texture2D(tBlur, vUv + vec2(0.5, -0.5) * uHalfTexel).rgb;
  b += texture2D(tBlur, vUv + vec2(-0.5, 0.5) * uHalfTexel).rgb;
  b += texture2D(tBlur, vUv + vec2(0.5, 0.5) * uHalfTexel).rgb;
  gl_FragColor = vec4(mix(sharp, b * 0.25, smoothstep(0.04, 0.3, c)), 1.0);
}`;

const FINAL = /* glsl */ `
#include <tonemapping_pars_fragment>
${SAFE_FN}
uniform sampler2D tBase;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform sampler2D tFlare;
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform float uMotion;
uniform float uMaxVel;
uniform int uMbSamples;
uniform float uBloom;
uniform float uFlareOn;
uniform float uCA;
uniform float uVignette;
uniform float uExposure;
uniform float uLift;
uniform float uGrain;
uniform float uSat;
uniform vec3 uTint;
uniform float uTime;
uniform float uAces;
varying vec2 vUv;


float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 cdir = vUv - 0.5;
  float r2 = dot(cdir, cdir);
  vec2 caOff = cdir * r2 * uCA * 0.024;
  vec3 col;
  if (uMotion > 0.0) {
    // camera-only velocity: reproject this pixel's world position into last frame
    float d = texture2D(tDepth, vUv).x;
    vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    wp /= wp.w;
    vec4 pp = uPrevViewProj * wp;
    vec2 prevUv = pp.w > 0.0 ? pp.xy / pp.w * 0.5 + 0.5 : vUv;
    vec2 vel = (vUv - prevUv) * uMotion;
    float len = length(vel);
    if (len > uMaxVel) vel *= uMaxVel / len;
    float jitter = hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 97.0) - 0.5;
    float n = float(uMbSamples);
    col = vec3(0.0);
    for (int i = 0; i < ${MAX_MB_SAMPLES}; i++) {
      if (i >= uMbSamples) break;
      float t = (float(i) + 0.5 + jitter) / n - 0.5;
      col += safe3(texture2D(tBase, vUv - vel * t).rgb);
    }
    col /= n;
  } else {
    col = safe3(texture2D(tBase, vUv).rgb);
  }
  if (uCA > 0.0) {
    // lateral chromatic aberration: shift red / blue apart toward the frame edges (2 extra taps)
    vec3 c0 = safe3(texture2D(tBase, vUv).rgb);
    col.r += safe3(texture2D(tBase, vUv - caOff).rgb).r - c0.r;
    col.b += safe3(texture2D(tBase, vUv + caOff).rgb).b - c0.b;
    col = max(col, vec3(0.0));
  }
  if (uBloom > 0.0) col += texture2D(tBloom, vUv).rgb * uBloom;
  if (uFlareOn > 0.0) col += texture2D(tFlare, vUv).rgb;
  col = col * uExposure + uLift;
  if (uSat != 1.0 || uTint != vec3(1.0)) {
    float gl = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3(gl), col, uSat), 0.0) * uTint;
  }
  if (uVignette > 0.0) {
    float f = clamp(1.0 - r2 * 1.45, 0.0, 1.0);
    col *= mix(1.0, f * f * (3.0 - 2.0 * f), uVignette);
  }
  if (uAces > 0.5) col = ACESFilmicToneMapping(col);
  else col = clamp(col * toneMappingExposure, 0.0, 1.0);
  vec4 outCol = linearToOutputTexel(vec4(col, 1.0));
  // film grain (cinematic only) + always-on 8-bit dither against banding in the night sky
  float g = hash12(gl_FragCoord.xy + fract(uTime) * 311.0) - 0.5;
  float lum = dot(outCol.rgb, vec3(0.299, 0.587, 0.114));
  outCol.rgb += g * (1.0 / 255.0 + uGrain * (0.35 + 0.65 * (1.0 - abs(lum * 2.0 - 1.0))));
  gl_FragColor = outCol;
}`;

function makeMaterial(fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    ...extra,
  });
}

function makeTarget(w, h, { samples = 0, depth = false, type = THREE.HalfFloatType, filter = THREE.LinearFilter } = {}) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type,
    format: THREE.RGBAFormat,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: depth,
    stencilBuffer: false,
    samples,
    generateMipmaps: false,
  });
  rt.texture.wrapS = THREE.ClampToEdgeWrapping;
  rt.texture.wrapT = THREE.ClampToEdgeWrapping;
  if (depth) {
    rt.depthTexture = new THREE.DepthTexture(Math.max(1, w), Math.max(1, h));
    rt.depthTexture.type = THREE.UnsignedIntType;
  }
  return rt;
}

/**
 * Whether PostFX will draw the frame (WebGL2 + renderable half/float targets, not ?postfx=off).
 * Probed on a throwaway context before the game's renderer exists: when PostFX runs, it does its
 * own MSAA on the scene target, so the canvas itself needs no antialiasing (saves a full-size
 * multisampled back buffer and its resolve every frame).
 */
export function postfxWillRender() {
  try {
    if ((new URLSearchParams(window.location.search).get('postfx') || '') === 'off') return false;
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const ok = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export class PostFX {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{ quality?: string }} [opts] quality: 'auto' (default) | 'high' | 'medium' | 'low' | 'lite' | 'off'.
   *   URL ?postfx=<quality> overrides it and disables auto-lowering.
   */
  constructor(renderer, { quality = 'auto' } = {}) {
    this.renderer = renderer;
    this.enabled = true;
    const ext = renderer.extensions;
    this.supported = Boolean(
      renderer.capabilities?.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'))
    );

    let q = quality;
    try {
      const p = new URLSearchParams(window.location.search).get('postfx');
      if (p && (p === 'auto' || QUALITY_ORDER.includes(p))) q = p;
    } catch {
      /* no location */
    }
    this.autoQuality = q === 'auto';
    this.quality = q === 'auto' ? (SOFTWARE_GPU ? 'off' : LOW_END ? 'low' : 'high') : q;
    this.offStage = 0; // automatic scene steps after 'off' (see _watchPerfOff)
    if (q === 'auto') this._restoreAutoLevel();
    if (!this.supported) this.quality = 'off';
    this.onQualityChange = null;

    // driving state
    this.cameraController = null;
    this.flareSources = null;
    this.time = 0;
    this.cinematic = 0;
    this.dofAmount = 0;
    this.focusDist = 20;
    this.flash = 0;
    this.kick = 0;
    this.transition = 0;
    this.motionGate = 0;
    this.motionMetric = 0;
    this._cinOverride = null; // { amount, until }
    this._focusOverride = null; // { target, strength }
    this._grade = { sat: 1, tint: new THREE.Vector3(1, 1, 1), wantSat: 1, wantTint: new THREE.Vector3(1, 1, 1), rate: 6 };
    // Weather base grade (scene/weather.js): stacks under setGrade(), which super / hyper shots reset
    this.weatherGrade = { sat: 1, tint: new THREE.Vector3(1, 1, 1), exposure: 1, bloom: 1 };
    this._forced = {}; // debug: { motion, dof, flare, cinematic }
    this._lastMode = null;
    this._lastDraft = null;
    this._lastCtx = 'none';

    // frame-time watchdog (auto quality)
    this._perf = { acc: 0, n: 0, bad: 0, warm: 3.5 };

    // matrices
    this._vp = new THREE.Matrix4();
    this._invVp = new THREE.Matrix4();
    this._prevVp = new THREE.Matrix4();
    this._prevPos = new THREE.Vector3();
    this._hasPrevPos = false;
    this.lastCutAt = -1;
    this._hasPrev = false;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._size = new THREE.Vector2();
    this._lights = [];

    // fullscreen triangle
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this._quadGeo = geo;
    this._quad = new THREE.Mesh(geo);
    this._quad.frustumCulled = false;
    this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const lightsArr = () => Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());
    const depthU = () => ({ uNear: { value: 0.25 }, uFar: { value: 650 } });
    const cocU = () => ({ uFocus: { value: 20 }, uRange: { value: 2 }, uAperture: { value: 0 } });

    this.mat = {
      prefilter: makeMaterial(BLOOM_PREFILTER, {
        tSrc: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uThreshold: { value: 1.0 },
        uKnee: { value: 0.35 },
        uCap: { value: 3 },
      }),
      down: makeMaterial(BLOOM_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }),
      up: makeMaterial(
        BLOOM_UP,
        { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
        {
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          transparent: true,
        }
      ),
      flareVis: makeMaterial(FLARE_VIS, {
        tDepth: { value: null },
        uLights: { value: lightsArr() },
        uRadius: { value: new THREE.Vector2(0.01, 0.01) },
        ...depthU(),
      }),
      flare: makeMaterial(FLARE, {
        tVis: { value: null },
        uLights: { value: lightsArr() },
        uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
        uCount: { value: 0 },
        uAspect: { value: 16 / 9 },
        uStrength: { value: 0 },
        uStreak: { value: 1 },
        uGhosts: { value: 1 },
      }),
      dofPrep: makeMaterial(DOF_PREP, {
        tColor: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2() },
        ...depthU(),
        ...cocU(),
      }),
      dofBlur: makeMaterial(DOF_BLUR, {
        tSrc: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uMaxRadius: { value: 8 },
        uSamples: { value: 24 },
      }),
      dofComposite: makeMaterial(DOF_COMPOSITE, {
        tColor: { value: null },
        tDepth: { value: null },
        tBlur: { value: null },
        uHalfTexel: { value: new THREE.Vector2() },
        ...depthU(),
        ...cocU(),
      }),
      final: makeMaterial(FINAL, {
        tBase: { value: null },
        tDepth: { value: null },
        tBloom: { value: null },
        tFlare: { value: null },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uMotion: { value: 0 },
        uMaxVel: { value: 0.04 },
        uMbSamples: { value: 12 },
        uBloom: { value: 0 },
        uFlareOn: { value: 0 },
        uCA: { value: 0 },
        uVignette: { value: 0 },
        uExposure: { value: 1 },
        uLift: { value: 0 },
        uGrain: { value: 0 },
        uSat: { value: 1 },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uTime: { value: 0 },
        uAces: { value: 1 },
        toneMappingExposure: { value: 1 },
      }),
    };
    this._blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this._blackTex.needsUpdate = true;

    this.targets = null;
    this._targetKey = '';
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** The StadiumCameraController whose state drives the automatic cinematic / focus. */
  attachCamera(controller) {
    this.cameraController = controller || null;
  }

  /** fn() -> array of Object3D (floodlight lamp sprites) or an array; positions are world space. */
  setFlareSources(src) {
    this.flareSources = src || null;
  }

  /** Override the cinematic amount (0..1); null returns to automatic. duration (s) auto-expires. */
  setCinematic(amount, { duration = 0 } = {}) {
    if (amount == null || !Number.isFinite(Number(amount))) {
      this._cinOverride = null;
      return;
    }
    this._cinOverride = {
      amount: clamp(Number(amount), 0, 1),
      until: duration > 0 ? this.time + duration : Infinity,
    };
  }

  /**
   * Depth-of-field focus: Vector3 / {x,y,z} / Object3D (followed every frame) / number (distance
   * from the camera in metres). strength 0..1 scales the background blur. null = automatic.
   */
  setFocus(target, strength = 1) {
    if (target == null) {
      this._focusOverride = null;
      return;
    }
    this._focusOverride = { target, strength: clamp(Number(strength) || 0, 0, 1) };
  }

  /** Colour grade: { saturation (1 = normal), tint: [r, g, b] multiplier }, eased at `rate` (1/s); null = neutral. */
  setGrade(grade, { rate = 6 } = {}) {
    const g = this._grade;
    g.wantSat = grade && Number.isFinite(grade.saturation) ? clamp(grade.saturation, 0, 2) : 1;
    const t = grade?.tint;
    if (Array.isArray(t) && t.length === 3) g.wantTint.set(t[0], t[1], t[2]);
    else g.wantTint.set(1, 1, 1);
    g.rate = Math.max(0.1, Number(rate) || 6);
  }

  /** One-shot accents: 'goal' (exposure flash + cinematic kick), 'hit', 'flash', 'cut' (motion-blur boost). */
  pulse(kind = 'goal', strength = 1) {
    const s = clamp(Number(strength) || 1, 0, 2);
    if (kind === 'goal') {
      this.flash = Math.max(this.flash, 1.0 * s);
      this.kick = Math.max(this.kick, 1.0 * s);
      this.transition = Math.max(this.transition, 0.6 * s);
    } else if (kind === 'hit') {
      this.flash = Math.max(this.flash, 0.35 * s);
      this.transition = Math.max(this.transition, 0.3 * s);
    } else if (kind === 'flash') {
      this.flash = Math.max(this.flash, s);
    } else if (kind === 'cut') {
      this.transition = Math.max(this.transition, s);
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
  }

  setQuality(q) {
    const prev = this.quality;
    if (q === 'auto') {
      this.autoQuality = true;
      this.quality = SOFTWARE_GPU ? 'off' : LOW_END ? 'low' : 'high';
    } else if (QUALITY_ORDER.includes(q)) {
      this.autoQuality = false;
      this.quality = q;
    }
    if (!this.supported) this.quality = 'off';
    this._perf.warm = 2;
    if (this.quality !== prev) {
      this.onQualityChange?.(this.quality, prev, { auto: false });
    }
    return this.quality;
  }

  /** Debug / tests: force effect amounts, e.g. { motion: 0.8, dof: 1, cinematic: 1, focus: 6 }. {} clears. */
  setForced(forced = {}) {
    this._forced = forced || {};
  }

  /** Call after renderer.setSize / setPixelRatio (also auto-detected every frame). */
  setSize() {
    this._targetKey = '';
  }

  getStatus() {
    return {
      supported: this.supported,
      enabled: this.enabled,
      quality: this.quality,
      autoQuality: this.autoQuality,
      context: this._lastCtx,
      cinematic: +this.cinematic.toFixed(3),
      dof: +this.dofAmount.toFixed(3),
      focusDist: +this.focusDist.toFixed(2),
      motion: +(this.final?.motion ?? 0).toFixed(3),
      motionMetric: +this.motionMetric.toFixed(4),
      flash: +this.flash.toFixed(3),
      flareLights: this._lights.length,
      flareStrength: +(this.final?.flare ?? 0).toFixed(3),
      bloom: +(this.final?.bloom ?? 0).toFixed(3),
      size: this.targets ? [this.targets.w, this.targets.h] : null,
    };
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  render(scene, camera, dt = 1 / 60) {
    const renderer = this.renderer;
    // frozen (pause, world.js): grain, flashes, grade and DOF hold still; same picture every frame
    const step = this.frozen ? 0 : clamp(Number.isFinite(dt) ? dt : 1 / 60, 1 / 240, 0.1);
    this.time += step;
    camera.updateMatrixWorld();
    this._vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    this._updateDrive(camera, step);
    if (step > 0) this._watchPerf(step);

    if (!this.enabled || this.quality === 'off' || !this.supported) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      this._prevVp.copy(this._vp);
      this._hasPrev = true;
      this.final = null;
      return;
    }

    this._ensureTargets();
    const T = this.targets;
    const cfg = QUALITY[this.quality];
    const fx = this._computeAmounts(camera, step);
    this.final = fx;

    const prevAutoClear = renderer.autoClear;

    // 1. HDR scene
    renderer.setRenderTarget(T.scene);
    renderer.render(scene, camera);
    // every pass below overwrites its whole target (bloom upsample adds on purpose): skip clears
    renderer.autoClear = false;

    const near = camera.near;
    const far = camera.far;
    let base = T.scene.texture;

    // 2. depth of field (half res gather, full-res composite)
    if (fx.dof > 0.002) {
      const ap = fx.dof * 1.9;
      const range = Math.max(0.6, this.focusDist * 0.16);
      for (const m of [this.mat.dofPrep, this.mat.dofComposite]) {
        m.uniforms.uNear.value = near;
        m.uniforms.uFar.value = far;
        m.uniforms.uFocus.value = this.focusDist;
        m.uniforms.uRange.value = range;
        m.uniforms.uAperture.value = ap;
      }
      const prep = this.mat.dofPrep;
      prep.uniforms.tColor.value = T.scene.texture;
      prep.uniforms.tDepth.value = T.scene.depthTexture;
      prep.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
      this._pass(prep, T.dofA);
      const blur = this.mat.dofBlur;
      blur.uniforms.tSrc.value = T.dofA.texture;
      blur.uniforms.uTexel.value.set(1 / T.hw, 1 / T.hh);
      blur.uniforms.uMaxRadius.value = Math.max(2, T.hh * 0.016);
      blur.uniforms.uSamples.value = cfg.dofSamples;
      this._pass(blur, T.dofB);
      const comp = this.mat.dofComposite;
      comp.uniforms.tColor.value = T.scene.texture;
      comp.uniforms.tDepth.value = T.scene.depthTexture;
      comp.uniforms.tBlur.value = T.dofB.texture;
      comp.uniforms.uHalfTexel.value.set(1 / T.hw, 1 / T.hh);
      this._pass(comp, T.comp);
      base = T.comp.texture;
    }

    // 3. bloom
    let bloomTex = this._blackTex;
    if (fx.bloom > 0.001) {
      const pf = this.mat.prefilter;
      pf.uniforms.tSrc.value = base;
      pf.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
      pf.uniforms.uThreshold.value = fx.bloomThreshold;
      pf.uniforms.uCap.value = fx.bloomCap;
      this._pass(pf, T.bloom[0]);
      const down = this.mat.down;
      for (let i = 1; i < T.bloom.length; i++) {
        const src = T.bloom[i - 1];
        down.uniforms.tSrc.value = src.texture;
        down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this._pass(down, T.bloom[i]);
      }
      const up = this.mat.up;
      for (let i = T.bloom.length - 1; i > 0; i--) {
        const src = T.bloom[i];
        up.uniforms.tSrc.value = src.texture;
        up.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        up.uniforms.uWeight.value = fx.bloomSpread;
        this._pass(up, T.bloom[i - 1]);
      }
      bloomTex = T.bloom[0].texture;
    }

    // 4. lens flare
    let flareOn = 0;
    if (fx.flare > 0.005 && this._lights.length > 0) {
      const n = this._lights.length;
      const vis = this.mat.flareVis;
      const fl = this.mat.flare;
      vis.uniforms.tDepth.value = T.scene.depthTexture;
      vis.uniforms.uNear.value = near;
      vis.uniforms.uFar.value = far;
      vis.uniforms.uRadius.value.set(0.011 / camera.aspect, 0.011);
      for (let i = 0; i < MAX_LIGHTS; i++) {
        const L = this._lights[i];
        const lu = vis.uniforms.uLights.value[i];
        if (L) {
          lu.set(L.u, L.v, L.depth, L.tol);
          fl.uniforms.uLights.value[i].copy(lu);
          fl.uniforms.uLightCol.value[i].set(L.r, L.g, L.b).multiplyScalar(L.k);
        } else {
          lu.set(-1, -1, 0, 0);
          fl.uniforms.uLightCol.value[i].set(0, 0, 0);
        }
      }
      this._pass(vis, T.flareVis);
      fl.uniforms.tVis.value = T.flareVis.texture;
      fl.uniforms.uCount.value = n;
      fl.uniforms.uAspect.value = camera.aspect;
      fl.uniforms.uStrength.value = fx.flare;
      fl.uniforms.uStreak.value = fx.streak;
      fl.uniforms.uGhosts.value = fx.ghosts / Math.sqrt(Math.max(1, n * 0.5));
      this._pass(fl, T.flare);
      flareOn = 1;
    }

    // 5. final composite -> canvas
    const fu = this.mat.final.uniforms;
    fu.tBase.value = base;
    fu.tDepth.value = T.scene.depthTexture;
    fu.tBloom.value = bloomTex;
    fu.tFlare.value = flareOn ? T.flare.texture : this._blackTex;
    this._invVp.copy(this._vp).invert();
    fu.uInvViewProj.value.copy(this._invVp);
    fu.uPrevViewProj.value.copy(this._hasPrev ? this._prevVp : this._vp);
    fu.uMotion.value = fx.motion;
    fu.uMaxVel.value = fx.maxVel;
    fu.uMbSamples.value = cfg.mbSamples;
    const wg = this.weatherGrade;
    fu.uBloom.value = fx.bloom * wg.bloom;
    fu.uFlareOn.value = flareOn;
    fu.uCA.value = fx.ca;
    fu.uVignette.value = fx.vignette;
    fu.uExposure.value = fx.exposure * wg.exposure;
    fu.uLift.value = fx.lift;
    fu.uGrain.value = fx.grain;
    const gr = this._grade;
    const ga = 1 - Math.exp(-gr.rate * step);
    gr.sat += (gr.wantSat - gr.sat) * ga;
    gr.tint.lerp(gr.wantTint, ga);
    if (gr.wantSat === 1 && Math.abs(gr.sat - 1) < 2e-3) gr.sat = 1;
    if (gr.tint.distanceToSquared(gr.wantTint) < 1e-6) gr.tint.copy(gr.wantTint);
    fu.uSat.value = gr.sat * wg.sat;
    fu.uTint.value.copy(gr.tint).multiply(wg.tint);
    fu.uTime.value = this.time;
    fu.uAces.value = renderer.toneMapping === THREE.ACESFilmicToneMapping ? 1 : 0;
    fu.toneMappingExposure.value = renderer.toneMappingExposure;
    this._pass(this.mat.final, null);

    renderer.autoClear = prevAutoClear;
    this._prevVp.copy(this._vp);
    this._hasPrev = true;
  }

  /**
   * Compile every pass shader now (in the background with KHR_parallel_shader_compile): DOF and
   * the cinematic passes otherwise compile on their first use, i.e. mid goal celebration. Each one
   * against the kind of target it draws into (only the final pass draws to the canvas).
   */
  prewarm() {
    if (!this.enabled || this.quality === 'off' || !this.supported) return;
    const renderer = this.renderer;
    this._ensureTargets();
    const prevTarget = renderer.getRenderTarget();
    const prevMat = this._quad.material;
    try {
      for (const [name, m] of Object.entries(this.mat)) {
        this._quad.material = m;
        renderer.setRenderTarget(name === 'final' ? null : this.targets.comp);
        if (typeof renderer.compileAsync === 'function') {
          renderer.compileAsync(this._quad, this._quadCam).catch(() => {});
        } else {
          renderer.compile(this._quad, this._quadCam);
        }
      }
    } finally {
      this._quad.material = prevMat;
      renderer.setRenderTarget(prevTarget);
    }
  }

  /** Render target the scene is drawn into this frame (null = straight to the canvas). */
  sceneTarget() {
    if (!this.enabled || this.quality === 'off' || !this.supported) return null;
    this._ensureTargets();
    return this.targets.scene;
  }

  _pass(material, target) {
    this._quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this._quad, this._quadCam);
  }

  _ensureTargets() {
    const renderer = this.renderer;
    renderer.getDrawingBufferSize(this._size);
    const cfg = QUALITY[this.quality];
    const pr = renderer.getPixelRatio() || 1;
    const scale = Math.min(1, cfg.pixelRatioCap / pr);
    const w = Math.max(2, Math.round(this._size.x * scale));
    const h = Math.max(2, Math.round(this._size.y * scale));
    const key = `${w}x${h}:${this.quality}`;
    if (key === this._targetKey && this.targets) return;
    this._disposeTargets();
    this._targetKey = key;
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    const bloom = [];
    let bw = hw;
    let bh = hh;
    for (let i = 0; i < cfg.bloomLevels; i++) {
      bloom.push(makeTarget(bw, bh));
      bw = Math.max(1, Math.round(bw / 2));
      bh = Math.max(1, Math.round(bh / 2));
    }
    this.targets = {
      w,
      h,
      hw,
      hh,
      scene: makeTarget(w, h, { samples: cfg.samples, depth: true }),
      comp: makeTarget(w, h),
      dofA: makeTarget(hw, hh),
      dofB: makeTarget(hw, hh),
      bloom,
      flare: makeTarget(hw, hh),
      flareVis: makeTarget(MAX_LIGHTS, 1, { filter: THREE.NearestFilter }),
    };
  }

  _disposeTargets() {
    const T = this.targets;
    if (!T) return;
    for (const rt of [T.scene, T.comp, T.dofA, T.dofB, T.flare, T.flareVis, ...T.bloom]) {
      rt.depthTexture?.dispose();
      rt.dispose();
    }
    this.targets = null;
  }

  // -------------------------------------------------------------------------
  // Automatic drive: camera context -> cinematic / focus / motion
  // -------------------------------------------------------------------------

  _detectContext(camera) {
    const c = this.cameraController;
    const out = { name: 'play', cinematic: 0, dof: 0, look: null };
    if (!c) return out;
    // camera cuts / mode switches -> short motion-blur boost
    if (this._lastMode !== null && (c.mode !== this._lastMode || c.draftMode !== this._lastDraft)) {
      this.transition = Math.max(this.transition, 1);
    }
    this._lastMode = c.mode;
    this._lastDraft = c.draftMode;

    if (c.cinematic) {
      const shot = c.cinematic.shot;
      out.name = `intro:${shot || '?'}`;
      out.look = c.cinematic.lookAt || null;
      if (shot === 'orbit') Object.assign(out, { cinematic: 0.75, dof: 0 });
      else if (shot === 'fpv') Object.assign(out, { cinematic: 0.85, dof: 0 });
      else if (shot === 'walkout' || shot === 'lineup') Object.assign(out, { cinematic: 1, dof: 1 });
      else if (shot === 'wide') Object.assign(out, { cinematic: 0.85, dof: 0.3 });
      else if (c.cinematic.steer) Object.assign(out, { cinematic: 0.45, dof: 0.22 }); // our throw-in / corner: the play in front stays legible
      else Object.assign(out, { cinematic: 0.8, dof: 0.5 });
      return out;
    }
    if (c.draftMode) {
      out.name = 'draft';
      out.cinematic = 0.3;
      return out;
    }
    if (c.shotProvider) {
      out.name = 'celebration';
      out.cinematic = 1;
      out.dof = 1;
      out.look = c.currentLook;
      return out;
    }
    if (c.pitchActive) {
      // low 'pitch' camera on the grass: the ball sharp, the stands and the far play soft
      out.name = 'pitch';
      out.cinematic = 0.35;
      out.dof = 0.42;
      out.look = c.pitchFocus;
      return out;
    }
    if (c.goalFocusTimer > 0) {
      out.name = 'goal';
      out.cinematic = 0.7;
      out.dof = 0.45;
      out.look = c.currentLook;
      return out;
    }
    return out;
  }

  _focusDistanceTo(target, camera) {
    if (target == null) return null;
    if (typeof target === 'number') return target;
    const v = this._v2;
    if (target.isObject3D) target.getWorldPosition(v);
    else if (Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z)) v.set(target.x, target.y, target.z);
    else return null;
    // distance along the view axis (what the depth buffer stores)
    v.applyMatrix4(camera.matrixWorldInverse);
    return Math.max(0.3, -v.z);
  }

  _updateDrive(camera, step) {
    const ctx = this._detectContext(camera);
    this._lastCtx = ctx.name;
    let cinTarget = ctx.cinematic;
    let dofTarget = ctx.dof;
    let focus = this._focusDistanceTo(ctx.look, camera);

    if (this._cinOverride) {
      if (this.time > this._cinOverride.until) this._cinOverride = null;
      else cinTarget = this._cinOverride.amount;
    }
    if (this._focusOverride) {
      const d = this._focusDistanceTo(this._focusOverride.target, camera);
      if (d != null) {
        focus = d;
        dofTarget = this._focusOverride.strength;
      }
    }
    const F = this._forced;
    if (Number.isFinite(F.cinematic)) cinTarget = F.cinematic;
    if (Number.isFinite(F.dof)) dofTarget = F.dof;
    if (Number.isFinite(F.focus)) focus = F.focus;
    const cinTargetRaw = cinTarget;

    // camera motion metric: how far a grid of points at the focus depth moved on screen
    this.motionMetric = 0;
    let cut = false;
    if (this._hasPrev) {
      const P = camera.projectionMatrix.elements;
      const D = clamp(focus ?? 25, 5, 60);
      const zNdc = (P[10] * -D + P[14]) / D;
      this._invVp.copy(this._vp).invert();
      let maxD = 0;
      for (let gy = -1; gy <= 1; gy++) {
        for (let gx = -1; gx <= 1; gx++) {
          const v = this._v.set(gx * 0.7, gy * 0.7, zNdc).applyMatrix4(this._invVp);
          v.applyMatrix4(this._prevVp);
          const dx = (v.x - gx * 0.7) * 0.5;
          const dy = (v.y - gy * 0.7) * 0.5;
          maxD = Math.max(maxD, Math.hypot(dx, dy));
        }
      }
      if (!Number.isFinite(maxD) || maxD > 0.2) cut = true;
      else if (step > 0) this.motionMetric = (maxD * (1 / 60)) / step;
    }
    // Hard camera cut: big jump in position or view (celebration -> kickoff TV cut, intro end,
    // snapNext) or a cinematic context being released. Snap DOF / cinematic off instantly
    // instead of fading, and drop motion-blur history so the cut never smears.
    const camPos = this._v.setFromMatrixPosition(camera.matrixWorld);
    if (this._hasPrevPos && camPos.distanceTo(this._prevPos) > 4.0) cut = true;
    this._prevPos.copy(camPos);
    this._hasPrevPos = true;
    const prevCtx = this._prevCtxName || 'none';
    this._prevCtxName = ctx.name;
    const released =
      (prevCtx === 'celebration' || prevCtx.startsWith('intro:')) && ctx.name !== prevCtx && !ctx.name.startsWith('intro:');
    if (cut || released) {
      this.lastCutAt = this.time;
      this.cinematic = Math.min(this.cinematic, cinTargetRaw);
      this.dofAmount = Math.min(this.dofAmount, dofTarget);
      this.kick = 0;
      this.motionGate = 0;
      this._prevVp.copy(this._vp);
    }

    cinTarget = Math.max(cinTarget, this.kick * 0.8);
    this.cinematic = approach(this.cinematic, cinTarget, step, 3.0, 1.4);
    this.dofAmount = approach(this.dofAmount, dofTarget, step, 2.6, 2.2);
    if (this.dofAmount < 0.002 && dofTarget === 0) this.dofAmount = 0;
    if (focus != null) {
      // rack focus; snap when DOF is (nearly) off so it never starts from a stale distance
      this.focusDist = this.dofAmount < 0.02 ? focus : approach(this.focusDist, focus, step, 6, 6);
    }

    this.flash *= Math.exp(-3.2 * step);
    this.kick *= Math.exp(-0.9 * step);
    this.transition *= Math.exp(-2.4 * step);
    if (this.flash < 1e-3) this.flash = 0;

    const sens = clamp(this.cinematic + this.transition, 0, 1);
    const lo = THREE.MathUtils.lerp(0.0065, 0.003, sens);
    const hi = THREE.MathUtils.lerp(0.028, 0.014, sens);
    const gate = cut ? 0 : smoothstep(lo, hi, this.motionMetric);
    this.motionGate = cut ? 0 : Math.max(gate, this.motionGate * Math.exp(-7 * step));
    if (Number.isFinite(F.motion)) this.motionGate = F.motion;
  }

  _computeAmounts(camera, step) {
    const cin = this.cinematic;
    const flash = this.flash;
    const F = this._forced;
    const out = {};
    out.motion = this.motionGate > 0.02 ? this.motionGate * (0.5 + 0.25 * cin + 0.25 * this.transition) : 0;
    out.maxVel = 0.035 + 0.025 * cin;
    out.dof = this.dofAmount;
    out.bloom = 0.13 * (1 + 0.45 * cin) * (1 + 1.6 * flash);
    out.bloomThreshold = 1.05 - 0.15 * cin - 0.25 * flash;
    out.bloomCap = 1.6 + 1.6 * cin + 4 * flash;
    out.bloomSpread = 0.75 + 0.2 * cin + 0.2 * flash; // weight of the wider mip levels

    out.vignette = 0.6 * cin;
    out.ca = 0.4 * cin + 0.6 * flash + 0.2 * this.transition;
    out.grain = 0.022 * cin;
    out.exposure = 1 + 0.5 * flash;
    out.lift = 0.012 * flash;
    out.flare = (0.22 + 0.78 * cin) * (1 + 0.6 * flash);
    out.streak = 0.55 + 0.45 * cin;
    out.ghosts = 0.35 + 0.65 * cin;
    if (Number.isFinite(F.flare)) out.flare = F.flare;
    this._collectLights(camera, out.flare > 0.005);
    return out;
  }

  _collectLights(camera, wanted) {
    this._lights.length = 0;
    if (!wanted || !this.flareSources) return;
    let src = this.flareSources;
    if (typeof src === 'function') src = src();
    if (!Array.isArray(src)) return;
    const view = camera.matrixWorldInverse;
    const camPos = this._v2.setFromMatrixPosition(camera.matrixWorld);
    for (const entry of src) {
      const obj = entry?.sprite || entry;
      if (!obj) continue;
      let visible = true;
      for (let o = obj; o; o = o.parent) {
        if (o.visible === false) {
          visible = false;
          break;
        }
      }
      if (!visible || !obj.isObject3D) continue;
      const wp = obj.getWorldPosition(this._v);
      const wx = wp.x;
      const wy = wp.y;
      const wz = wp.z;
      // floodlight banks aim at the pitch: brighter when the lamp faces the camera
      const ax = wx * 0.72 - wx;
      const ay = -wy;
      const az = -Math.sign(wz || 1) * 5.2 - wz;
      const al = Math.hypot(ax, ay, az) || 1;
      const cx = camPos.x - wx;
      const cy = camPos.y - wy;
      const cz = camPos.z - wz;
      const cl = Math.hypot(cx, cy, cz) || 1;
      const facing = (ax * cx + ay * cy + az * cz) / (al * cl);
      const face = 0.2 + 0.8 * smoothstep(-0.1, 0.85, facing);
      wp.applyMatrix4(view);
      const depth = -wp.z;
      if (depth < 2) continue;
      wp.applyMatrix4(camera.projectionMatrix);
      const u = wp.x * 0.5 + 0.5;
      const v = wp.y * 0.5 + 0.5;
      if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) continue;
      const edge = smoothstep(-0.05, 0.08, Math.min(u, 1 - u, v, 1 - v));
      const k = edge * face;
      if (k < 0.01) continue;
      this._lights.push({ u, v, depth, tol: 2.5 + depth * 0.03, r: 1.0, g: 0.97, b: 0.92, k });
      if (this._lights.length >= MAX_LIGHTS) break;
    }
  }

  /**
   * The level the watchdog settled on last time on this device (localStorage, AUTO_MEMORY_DAYS): this
   * session starts one step above it instead of the tier's default, so a slow phone does not stutter through
   * the first 10-15 s of every visit, and a device that was slow once (a busy moment) climbs back a step per
   * session. world.js applies the matching scene settings (startLevel).
   */
  _restoreAutoLevel() {
    this.startLevel = null;
    try {
      const raw = JSON.parse(localStorage.getItem(AUTO_MEMORY_KEY) || 'null');
      if (!raw || !QUALITY_ORDER.includes(raw.q) || !(Date.now() - raw.t < AUTO_MEMORY_DAYS * 864e5)) return;
      const base = QUALITY_ORDER.indexOf(this.quality);
      // steps below the tier's default, counting the scene steps after 'off'; start one above the memory
      const reached = QUALITY_ORDER.indexOf(raw.q) + (raw.q === 'off' ? Math.min(OFF_STAGES, raw.stage | 0) : 0);
      const start = Math.max(base, reached - 1);
      if (start <= base) return;
      const off = QUALITY_ORDER.length - 1;
      this.quality = QUALITY_ORDER[Math.min(off, start)];
      this.offStage = Math.max(0, start - off);
      this.startLevel = { quality: this.quality, stage: this.offStage };
    } catch {
      /* no storage */
    }
  }

  /** A started-from-memory session that runs fine for a while: remember this (better) level instead. */
  _stableWindow(sec) {
    if (!this.startLevel || this._memConfirmed) return;
    this._stableSec = (this._stableSec || 0) + sec;
    if (this._stableSec < 40) return;
    this._memConfirmed = true;
    this._rememberAutoLevel();
  }

  _rememberAutoLevel() {
    try {
      localStorage.setItem(AUTO_MEMORY_KEY, JSON.stringify({ q: this.quality, stage: this.offStage || 0, t: Date.now() }));
    } catch {
      /* no storage */
    }
  }

  /**
   * Post FX already off and still slow: up to OFF_STAGES further steps for the scene itself (world.js lowers
   * the canvas resolution, then drops the real-time shadows), reported through onQualityChange with
   * meta.stage. Slower to trigger (< ~28 fps for 3 windows): these steps are visible.
   */
  _watchPerfOff(step) {
    const p = this._perf;
    if ((this.offStage || 0) >= OFF_STAGES) return;
    if (p.warm > 0) {
      p.warm -= step;
      return;
    }
    p.acc += step;
    p.n += 1;
    if (p.acc < 2.0) return;
    const avg = p.acc / p.n;
    p.acc = 0;
    p.n = 0;
    if (avg > 0.036) p.bad += 1;
    else {
      p.bad = 0;
      this._stableWindow(2.0);
    }
    if (p.bad < 3) return;
    p.bad = 0;
    p.warm = 3;
    this.offStage = (this.offStage || 0) + 1;
    this._memConfirmed = true;
    this._rememberAutoLevel();
    console.info(`[postfx] still slow with post FX off (${(avg * 1000).toFixed(1)} ms) -> scene step ${this.offStage}`);
    this.onQualityChange?.('off', 'off', { avgFrameMs: avg * 1000, auto: true, stage: this.offStage });
  }

  _watchPerf(step) {
    const p = this._perf;
    if (!this.autoQuality) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.quality === 'off') {
      this._watchPerfOff(step);
      return;
    }
    if (p.warm > 0) {
      p.warm -= step;
      return;
    }
    p.acc += step;
    p.n += 1;
    if (p.acc < 2.0) return;
    const avg = p.acc / p.n;
    p.acc = 0;
    p.n = 0;
    // On 'lite', drop to 'off' (no bloom / grade at all) only under ~30 fps; higher tiers step down below ~42 fps.
    const threshold = this.quality === 'lite' ? 0.034 : 0.024;
    if (avg > threshold) p.bad += 1;
    else {
      p.bad = 0;
      this._stableWindow(2.0);
    }
    if (p.bad >= 2) {
      p.bad = 0;
      const prev = this.quality;
      const i = QUALITY_ORDER.indexOf(prev);
      // Severe slowdown on 'high' (< ~28 fps): jump straight to 'low' so scene shadows/lights step down too.
      const nextIdx =
        prev === 'high' && avg > 0.036
          ? QUALITY_ORDER.indexOf('low')
          : Math.min(QUALITY_ORDER.length - 1, i + 1);
      this.quality = QUALITY_ORDER[nextIdx];
      p.warm = 2.5;
      if (this.quality !== prev) {
        this._memConfirmed = true;
        this._rememberAutoLevel();
        console.info(`[postfx] slow frames (${(avg * 1000).toFixed(1)} ms) -> quality ${this.quality}`);
        this.onQualityChange?.(this.quality, prev, { avgFrameMs: avg * 1000, auto: true });
      }
    }
  }

  dispose() {
    this._disposeTargets();
    for (const m of Object.values(this.mat)) m.dispose();
    this._quadGeo.dispose();
    this._blackTex.dispose();
  }
}
