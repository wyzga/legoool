// Cinematic post-processing for the night stadium.
//
//   scene ─► HDR target (MSAA + depth)
//            ├─ [DOF]    half-res CoC prep ─► half-res bokeh gather ─► full-res composite
//            ├─ [bloom]  half-res threshold ─► dual-filter down/up chain
//            ├─ [flare]  N×1 depth-occlusion probe ─► half-res ghosts / starburst / anamorphic streak
//            ├─ [lens]   'high' only: half-res bright pass of the light sources in frame (lamps, pyro)
//            │           ─► horizontal-only down/up chain (anamorphic streaks)
//            │           ─► wide dual-filter chain (veiling glare: the milky haze a lamp throws over the frame)
//            └─ final:   camera motion blur (depth reprojection) + object motion blur (the ball and the
//                        figures, 'high' / 'medium': see OBJECT_BLUR_TUNING) + bloom + flare + lens + chromatic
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
//   postfx.setQuality('auto' | 'ultra2' | 'ultra' | 'high' | 'medium' | 'low' | 'lite' | 'off')
//   postfx.getStatus()
// Without any calls it reads the camera controller every frame: intro cinematic pose
// (cameraController.cinematic, optional .shot), goal-celebration shot provider, goal focus,
// camera-mode switches and the draft orbit, and derives cinematic amount, focus and DOF.
// Motion blur always follows the real camera velocity (reprojected through depth).
import * as THREE from 'three';
import { LOW_END, SOFTWARE_GPU, ULTRA_GPU, readWebGLRenderer, ultra2Brand } from './perfTier.js';

const ULTRA2_KEY = 'hwg.ultra2';

const defaultQuality = () => SOFTWARE_GPU ? 'off' : LOW_END ? 'low' : ULTRA_GPU ? 'ultra' : 'high';

const MAX_LIGHTS = 10;
const MAX_MB_SAMPLES = 16;
const MAX_MB_OBJECTS = 8;
const MAX_DOF_SAMPLES = 32;

// pixelRatioCap: the scene (4x MSAA, half float) renders at most at this device-pixel ratio and the
// final pass upscales it to the canvas. 1.5 instead of 2 on Retina / 4K screens shades ~44% fewer
// pixels; under bloom, grading and MSAA the difference is hard to spot.
const QUALITY = Object.freeze({
  // lens: the strong-device look (anamorphic streaks, rich lens flares, veiling glare, oval bokeh);
  // 'medium' and below drop it
  // mbObjects: how many moving things (the ball first, then the fastest figures) get their own motion blur
  ultra: { samples: 4, bloomLevels: 5, mbSamples: 12, dofSamples: 32, pixelRatioCap: 1.75, lens: true, mbObjects: 8, ao: true },
  high: { samples: 4, bloomLevels: 5, mbSamples: 12, dofSamples: 24, pixelRatioCap: 1.5, lens: true, mbObjects: 8 },
  medium: { samples: 4, bloomLevels: 5, mbSamples: 8, dofSamples: 16, pixelRatioCap: 1.35, mbObjects: 5 },
  low: { samples: 2, bloomLevels: 4, mbSamples: 6, dofSamples: 12, pixelRatioCap: 1.25 },
  // last automatic step (phones still slow on 'low'): the scene at 1x DPR, a shorter bloom chain
  lite: { samples: 2, bloomLevels: 3, mbSamples: 4, dofSamples: 8, pixelRatioCap: 1.0 },
});
const QUALITY_ORDER = ['ultra', 'high', 'medium', 'low', 'lite', 'off'];
const OFF_STAGES = 3; // automatic steps after 'off' (see _watchPerfOff)
// Frame pacing (see _pace): a device that cannot hold ~45 fps is paced at a steady 30
const PACE_FPS = 30;
const PACE_SLOW_SEC = 0.022; // window average above this, twice in a row: pace
const PACE_FAST_SEC = 0.0185; // an unpaced look-again window under this: stay unpaced
const AUTO_MEMORY_KEY = 'hwg-gfx-auto';
const AUTO_MEMORY_DAYS = 21;

// Object motion blur ('high' / 'medium'): the camera blur above only knows how the camera moved, so a struck
// ball or a sprinting player stayed razor sharp. world.js reports the drawn ball and every figure each frame
// (trackMotion); the final pass smears each moving one along its own movement over the last frame: its own
// pixels are averaged along that line, and the pixels just beside it take on its colour in proportion to how
// much of the line it covers (the background itself is not blurred). Delicate in play, fuller under a film
// camera (replays, celebrations). Whole-body movement only: a swinging leg is not blurred separately.
export const OBJECT_BLUR_TUNING = {
  PLAY: 0.6, // share of the movement over one frame that is smeared in normal play...
  CINE: 1.25, // ...and at full 'cinematic' (replays, celebrations, intro)
  SLOW_BOOST: 2.2, // slow motion moves little per frame: make up for it, at most this many times
  MIN_UV: 0.0012, // slower than this on screen (frame heights per frame): left sharp
  MAX_UV: 0.032, // longest smear
  MAX_JUMP: 1.7, // world units in one 60 Hz frame: a teleport (kickoff reset, replay rewind), not a movement
  BALL_RADIUS: 0.58, // what counts as the ball round its centre (radius 0.44; it stretches when struck hard)
  FIGURE_RADIUS: 0.55, // what counts as a figure round his axis...
  FIGURE_FROM: 0.3, // ...from here above his feet (lower would take the turf under him)...
  FIGURE_TOP: 1.85, // ...to here
};

// Light shafts ('high'): the air between a lamp and the lens is lit, more so in rain, snow and mist. Every
// pixel looks along the line to each lamp in frame through the frame's light sources (the lens bright pass):
// where a lamp shines through, the pixel takes a share of its light; where a player, the goal or the roof
// stands in front of the lamp, the line stays dark. The result is rays fanning out from the lamps with the
// silhouettes of whatever blocks them cut into the haze. Lamps outside the frame give none (the high match
// camera mostly looks under them; film cameras, replays, set pieces and the low camera see them).
export const SHAFT_TUNING = {
  LIGHTS: 4, // lamps that get shafts (the strongest in frame)
  SAMPLES: 22,
  REACH: 0.85, // how far from a lamp its shafts run (frame heights)
  DECAY: 0.955, // weight of each further sample towards the lamp
  FALLOFF: 1.7, // fade with the distance from the lamp
  GAIN: 0.9, // at full weather (mist) under a film camera...
  GAIN_PLAY: 0.6, // ...share of it in normal play
};

// Lens package ('high'): what counts as a light source in the HDR frame and how the glass answers it.
// Normal play tops out near 2 (white kits, lines); lamp heads sit at ~5.5, pyro and speculars above.
export const LENS_TUNING = {
  THRESHOLD: 2.5, // HDR level above which a pixel is a light source
  CAP: 7, // soft cap after the threshold: a specular spark (hundreds) streaks like a lamp, not a laser
  STREAK_LEVELS: 6, // horizontal halvings: the streak reaches ~1/3 of the frame width
  STREAK_STRETCH: 0.8, // how much of each wider level survives on the way up (longer tails)
  STREAK_GAIN: 1.7,
  STREAK_GAIN_PLAY: 0.8, // share of the gain outside cinematic shots
  STREAK_TINT: [0.34, 0.62, 1.55], // coating blue
  STREAK_TINT_MIX: 0.72, // rest keeps the lamp's own colour (amber roof lamps, red flares)
  VEIL_LEVELS: 6, // quarter res down to 1/128: the widest level spans the frame
  VEIL_SPREAD: 1.6, // each wider level weighs this much more: the haze is the far tail, not a second bloom
  VEIL_GAIN: 0.45,
  VEIL_MAX: 0.1, // the haze never adds more than this (linear, before tone mapping)
  VEIL_GAIN_PLAY: 0.7,
  BOKEH_SQUEEZE: 0.62, // oval (anamorphic) bokeh: horizontal radius of the blur disc
  FLARE_PLAY: 0.52, // lens flare strength in play (0.22 without the package)
  GHOSTS_PLAY: 0.7,
};

// Ultra 2.0: the anamorphic lens pushed hard, the look of a widescreen cinema lens in every shot. The
// streaks run across the frame, are bluer and much brighter, in play nearly as strong as in replays; more of
// the frame counts as a light source; the drawn streak through each lamp is longer; the bokeh is a narrow oval.
export const ULTRA2_LENS = {
  THRESHOLD: 1.6, // (LENS_TUNING 2.5) light sources from here: every lamp in frame, the towers' too, pyro, boards
  STREAK_LEVELS: 8, // (6) two more halvings: a lamp's streak spans the frame
  STREAK_STRETCH: 0.9, // (0.8) longer, fuller tails
  STREAK_GAIN: 4, // times LENS_TUNING.STREAK_GAIN
  STREAK_GAIN_PLAY: 0.9, // (0.8) share of it in normal play
  STREAK_TINT_MIX: 0.84, // (0.72) more of the coating's blue
  FLARE_STREAK: 2.4, // the drawn streak through each lamp (its bright core): this many times
  VEIL_GAIN: 1.35, // times the veiling glare round the lamps
  // the brightest a streak may get on screen (soft ceiling): a flare lit right by the line no longer draws a
  // white bar over the match, while replays and the intro keep the full effect
  STREAK_MAX_PLAY: 0.2,
  STREAK_MAX: 6,
  BOKEH_SQUEEZE: 0.45, // (0.62) a narrower oval
};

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

// Screen-space contact shading. Work in camera units so the radius stays the same on the
// wide match camera and in replays. Use the nearer derivative on either side of a silhouette.
const OCCLUSION = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec2 uInvFocal;
${DEPTH_FN}
vec3 pointAt(vec2 uv) {
  float z = linearDepth(texture2D(tDepth, uv).x);
  return vec3((uv * 2.0 - 1.0) * uInvFocal, -1.0) * z;
}
vec3 slope(vec2 uv, vec2 d, vec3 p) {
  vec3 a = pointAt(uv + d) - p, b = p - pointAt(uv - d);
  return abs(a.z) < abs(b.z) ? a : b;
}
void main() {
  vec2 uv = (floor(vUv / uTexel) + 0.5) * uTexel;
  vec3 p = pointAt(uv);
  float z = -p.z;
  if (z > 85.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  vec3 n = normalize(cross(slope(uv, vec2(uTexel.x, 0.0), p), slope(uv, vec2(0.0, uTexel.y), p)));
  float radius = min(0.72, z * 0.095);
  float px = radius / (2.0 * z * uInvFocal.y * uTexel.y);
  float a = 6.283185 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
  vec2 dir = vec2(cos(a), sin(a));
  float sum = 0.0;
  for (int i = 0; i < 16; ++i) {
    float r = (float(i) + 0.5) / 16.0;
    vec2 sampleUv = uv + round(dir * (1.0 + px * r * r)) * uTexel;
    vec3 v = pointAt(sampleUv) - p;
    float d2 = max(dot(v, v), 1e-7);
    float k = max(0.0, 1.0 - d2 / (radius * radius));
    sum += max(0.0, dot(n, v) * inversesqrt(d2) - 0.075) * k * k;
    dir = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * dir;
  }
  gl_FragColor = vec4(max(0.43, 1.0 - sum * (2.65 / 16.0)), z, 0.0, 1.0);
}`;

// Joint bilateral upsample. Far-side turf must never darken a foreground boot or a flying ball.
const OCCLUSION_RESOLVE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth, tColor, tAO;
uniform vec2 uHalfTexel;
${DEPTH_FN}
void main() {
  float z = linearDepth(texture2D(tDepth, vUv).x);
  vec2 center = (floor(vUv / uHalfTexel) + 0.5) * uHalfTexel;
  float ao = 0.001, weight = 0.001;
  for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) {
    vec2 uv = center + vec2(i, j) * uHalfTexel;
    vec2 s = texture2D(tAO, uv).rg;
    vec2 delta = (uv - vUv) / uHalfTexel;
    float dz = (s.y - z) / (0.014 + z * 0.004);
    float w = exp2(-dot(delta, delta) * 0.8 - dz * dz);
    ao += s.x * w;
    weight += w;
  }
  vec4 c = texture2D(tColor, vUv);
  float emissive = smoothstep(0.9, 2.0, max(c.r, max(c.g, c.b)));
  gl_FragColor = vec4(c.rgb * mix(ao / weight, 1.0, emissive), c.a);
}`;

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
uniform float uRich;
varying vec2 vUv;
// 'high' lens package: big faint iris ghosts with a rainbow rim
const float HK[4] = float[4](0.62, 1.42, 1.72, 2.12);
const float HR[4] = float[4](0.05, 0.11, 0.07, 0.17);
float irisDist(vec2 p) {
  // hexagon (six aperture blades), slightly turned
  p = mat2(0.9659, -0.2588, 0.2588, 0.9659) * p;
  p = abs(p);
  return max(p.x * 0.866 + p.y * 0.5, p.y);
}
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
    if (uRich > 0.0) {
      // fine secondary spikes between the six main rays
      col += lc * pow(abs(cos(ang * 9.0 + 1.1)), 110.0) * exp(-r * 20.0) * 0.16 * uRich;
      // rainbow halo: the ring splits into colours, brighter on the side away from the frame centre
      vec3 hr = vec3(0.168, 0.158, 0.148);
      vec3 halo = exp(-pow((vec3(r) - hr) / 0.011, vec3(2.0)));
      float side = 0.55 + 0.45 * dot(normalize(d + 1e-5), normalize((lp - vec2(0.5)) * asp + 1e-5));
      col += lc * halo * side * 0.05 * uGhosts * uRich;
      // iris ghosts: hexagons on the axis, a soft fill and a colour-split rim
      float off = clamp(length(axis * asp) * 2.2, 0.0, 1.0);
      for (int g = 0; g < 4; g++) {
        vec2 gp = lp + axis * HK[g];
        float gd = irisDist((vUv - gp) * asp);
        float fill = 1.0 - smoothstep(HR[g] * 0.7, HR[g], gd);
        vec3 rim = exp(-pow((vec3(gd) - HR[g] * vec3(0.97, 0.93, 0.89)) / (HR[g] * 0.05 + 0.001), vec3(2.0)));
        col += lc * (GT[g + 1] * fill * 0.3 + rim * 0.55) * 0.07 * off * uGhosts * uRich;
      }
    }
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
}
// < 0: in front of the focus
float cocSigned(float z) { return z < uFocus ? -coc(z) : coc(z); }`;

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
uniform float uSqueeze;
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
    // uSqueeze < 1: the disc is an upright oval (anamorphic bokeh)
    vec4 s = texture2D(tSrc, vUv + vec2(cos(a) * uSqueeze, sin(a)) * dist * uTexel);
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

// Ultra's lens (replays, intro, close-ups). The one above turns its samples by a random angle in every
// pixel, which shows as a fine grid, and leaves ragged outlines where a sharp figure meets a blurred stand.
// Here: signed blur (in front of / behind the focus), a fixed fine spiral, what is behind a sharp figure is
// filled in from its surroundings, and what stands in front of the focus melts over the sharp picture.
const DOF2_SAMPLES = 56;

const DOF2_PREP = /* glsl */ `
${SAFE_FN}
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
varying vec2 vUv;
${DEPTH_FN}
${COC_FN}
void main() {
  vec3 sum = vec3(0.0);
  float wsum = 0.0, a = 0.0, front = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(float(i - (i / 2) * 2), float(i / 2)) - 0.5) * uTexel;
    float c = cocSigned(linearDepth(texture2D(tDepth, uv).x));
    // the blurred ones count: a sharp outline must not colour the blur next to it
    float w = abs(c) + 0.02;
    sum += min(safe3(texture2D(tColor, uv).rgb), vec3(8.0)) * w;
    a += c * w;
    wsum += w;
    front = min(front, c);
  }
  gl_FragColor = vec4(sum / wsum, front < -0.04 ? front : a / wsum);
}`;

const DOF2_BLUR = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uMaxRadius;
uniform float uSqueeze;
varying vec2 vUv;
void main() {
  vec4 c0 = texture2D(tSrc, vUv);
  float R = uMaxRadius;
  float back = max(c0.a, 0.0);
  float r0 = max(back * R, 0.4 * R); // (a sharp pixel looks round itself for what is behind it)
  float w0 = mix(0.02, 1.0, smoothstep(0.02, 0.2, back));
  vec3 far = c0.rgb * w0;
  float farW = w0;
  float n0 = max(-c0.a * R, 0.0);
  float self = n0 > 0.5 ? 1.0 : 0.0;
  vec3 near = c0.rgb * self * 0.02;
  float nearW = self * 0.02;
  float cover = 0.0;
  for (int k = 0; k < ${DOF2_SAMPLES}; k++) {
    float rr = sqrt((float(k) + 0.5) / float(${DOF2_SAMPLES}));
    float a = float(k) * 2.39996323;
    float dist = rr * R;
    vec4 s = texture2D(tSrc, vUv + vec2(cos(a) * uSqueeze, sin(a)) * dist * uTexel);
    float w = clamp(s.a * R - dist + 1.0, 0.0, 1.0) * clamp(r0 - dist + 1.0, 0.0, 1.0) * step(0.02, s.a);
    far += s.rgb * w;
    farW += w;
    float rs = -s.a * R;
    if (rs > 0.5) {
      float wn = clamp(rs - dist + 1.0, 0.0, 1.0) * R * R / (rs * rs);
      near += s.rgb * wn;
      nearW += wn;
      cover += wn;
    }
  }
  float na = clamp(cover / float(${DOF2_SAMPLES}) * 1.15, 0.0, 1.0);
  vec3 b = far / farW;
  if (nearW > 0.0) b = mix(b, near / nearW, na);
  gl_FragColor = vec4(b, na);
}`;

const DOF2_COMPOSITE = /* glsl */ `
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
  float c = cocSigned(linearDepth(texture2D(tDepth, vUv).x));
  // small rounded filter: closes the gaps between the spiral's samples
  vec4 b = texture2D(tBlur, vUv) * 2.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0471976;
    b += texture2D(tBlur, vUv + vec2(cos(a), sin(a)) * 1.15 * uHalfTexel);
  }
  b /= 8.0;
  float f = smoothstep(0.04, 0.3, abs(c));
  gl_FragColor = vec4(mix(sharp, b.rgb, 1.0 - (1.0 - f) * (1.0 - b.a)), 1.0);
}`;

// Light shafts (SHAFT_TUNING): march from the pixel towards each lamp through the bright-pass picture
const SHAFT = /* glsl */ `
#define SHAFT_N ${22}
uniform sampler2D tSrc;
uniform vec4 uLights[4]; // u, v, strength
uniform int uCount;
uniform float uAspect;
uniform float uTime;
uniform float uReach;
uniform float uDecay;
uniform float uFalloff;
varying vec2 vUv;
float shaftNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 acc = vec3(0.0);
  float j = shaftNoise(gl_FragCoord.xy + fract(uTime * 7.31) * 53.0);
  for (int l = 0; l < 4; l++) {
    if (l >= uCount) break;
    vec2 toL = uLights[l].xy - vUv;
    float dist = length(toL * vec2(uAspect, 1.0));
    vec2 st = toL * min(1.0, uReach / max(dist, 1e-4)) / float(SHAFT_N);
    vec2 p = vUv + st * j;
    float w = 1.0;
    float wsum = 0.0;
    vec3 s = vec3(0.0);
    for (int i = 0; i < SHAFT_N; i++) {
      s += texture2D(tSrc, p).rgb * w;
      wsum += w;
      w *= uDecay;
      p += st;
    }
    acc += s / wsum * uLights[l].z * exp(-dist * uFalloff);
  }
  gl_FragColor = vec4(acc, 1.0);
}`;

// Lens bright pass: only real light sources survive (lamp heads, pyro, hot speculars), anti-firefly weighted.
const LENS_PREFILTER = /* glsl */ `
${SAFE_FN}
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uCap;
varying vec2 vUv;
float bright(vec3 c) { return max(c.r, max(c.g, c.b)); }
void main() {
  vec3 a = safe3(texture2D(tSrc, vUv + vec2(-uTexel.x, -uTexel.y)).rgb);
  vec3 b = safe3(texture2D(tSrc, vUv + vec2( uTexel.x, -uTexel.y)).rgb);
  vec3 c = safe3(texture2D(tSrc, vUv + vec2(-uTexel.x,  uTexel.y)).rgb);
  vec3 d = safe3(texture2D(tSrc, vUv + vec2( uTexel.x,  uTexel.y)).rgb);
  float wa = 1.0 / (1.0 + bright(a));
  float wb = 1.0 / (1.0 + bright(b));
  float wc = 1.0 / (1.0 + bright(c));
  float wd = 1.0 / (1.0 + bright(d));
  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  float br = bright(col);
  col *= max(br - uThreshold, 0.0) / max(br, 1e-4);
  float m = bright(col);
  col *= uCap / max(uCap, m);
  gl_FragColor = vec4(col, 1.0);
}`;

// Anamorphic streak: blur along x only. Each level halves the width (height stays), so six levels
// reach across a third of the frame for a handful of taps.
const STREAK_DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform float uTexelX;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv - vec2(uTexelX * 5.0, 0.0)).rgb;
  s += texture2D(tSrc, vUv - vec2(uTexelX * 3.0, 0.0)).rgb * 2.0;
  s += texture2D(tSrc, vUv - vec2(uTexelX, 0.0)).rgb * 3.0;
  s += texture2D(tSrc, vUv + vec2(uTexelX, 0.0)).rgb * 3.0;
  s += texture2D(tSrc, vUv + vec2(uTexelX * 3.0, 0.0)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(uTexelX * 5.0, 0.0)).rgb;
  gl_FragColor = vec4(s / 12.0, 1.0);
}`;

const STREAK_UP = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform float uTexelX;
uniform float uStretch;
varying vec2 vUv;
void main() {
  vec3 lo = texture2D(tLow, vUv - vec2(uTexelX * 1.5, 0.0)).rgb * 0.25;
  lo += texture2D(tLow, vUv).rgb * 0.5;
  lo += texture2D(tLow, vUv + vec2(uTexelX * 1.5, 0.0)).rgb * 0.25;
  gl_FragColor = vec4(mix(texture2D(tHigh, vUv).rgb, lo, uStretch), 1.0);
}`;

const FINAL = /* glsl */ `
#include <tonemapping_pars_fragment>
${SAFE_FN}
uniform sampler2D tBase;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform sampler2D tFlare;
uniform sampler2D tStreak;
uniform sampler2D tVeil;
uniform float uLens;
uniform float uStreakAmt;
uniform float uStreakMix;
uniform vec3 uStreakTint;
uniform float uStreakMax;
uniform float uVeil;
uniform float uVeilMax;
uniform sampler2D tShaft;
uniform float uShaft;
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform float uMotion;
uniform float uMaxVel;
uniform int uMbSamples;
uniform int uObjCount;
uniform float uObjAspect;
uniform vec3 uObjCam;
uniform vec4 uObjSeg[${MAX_MB_OBJECTS}]; // on screen: the capsule's two ends (uv)
uniform vec4 uObjVel[${MAX_MB_OBJECTS}]; // xy: smear (uv), z: capsule radius on screen (frame heights), w: world height
uniform vec4 uObjPos[${MAX_MB_OBJECTS}]; // xyz: capsule foot (world), w: world radius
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
uniform vec4 uUltraLook; // enabled, daylight, rainfall, replay
varying vec2 vUv;


float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 objWorld(vec2 uv) {
  vec4 w = uInvViewProj * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
  return w.xyz / w.w;
}

float objInside(vec3 w, vec4 pos, float height) {
  vec3 q = w - pos.xyz;
  q.y -= clamp(q.y, 0.0, height);
  return step(dot(q, q), pos.w * pos.w);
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
  if (uObjCount > 0) {
    // object motion blur: which moving thing (if any) is this pixel on or right beside
    float om = 0.0;
    vec4 oVel = vec4(0.0);
    vec4 oPos = vec4(0.0);
    vec2 oAsp = vec2(uObjAspect, 1.0);
    for (int i = 0; i < ${MAX_MB_OBJECTS}; i++) {
      if (i >= uObjCount) break;
      vec2 pa = (vUv - uObjSeg[i].xy) * oAsp;
      vec2 ba = (uObjSeg[i].zw - uObjSeg[i].xy) * oAsp;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
      float mi = 1.0 - smoothstep(0.72, 1.0, length(pa - ba * h) / uObjVel[i].z);
      if (mi > om) {
        om = mi;
        oVel = uObjVel[i];
        oPos = uObjPos[i];
      }
    }
    if (om > 0.0) {
      vec3 w0 = objWorld(vUv);
      float own = objInside(w0, oPos, oVel.w);
      vec3 mid = oPos.xyz + vec3(0.0, oVel.w * 0.5, 0.0);
      // its own pixels, or what lies behind it (never something standing in front of it)
      if (own > 0.5 || distance(w0, uObjCam) > distance(mid, uObjCam) - oPos.w) {
        float oj = hash12(gl_FragCoord.xy + fract(uTime * 5.17) * 61.0) - 0.5;
        float on = float(uMbSamples);
        vec3 sAll = vec3(0.0);
        vec3 sObj = vec3(0.0);
        float cover = 0.0;
        for (int i = 0; i < ${MAX_MB_SAMPLES}; i++) {
          if (i >= uMbSamples) break;
          vec2 suv = vUv + oVel.xy * ((float(i) + 0.5 + oj) / on - 0.5);
          vec3 sc = safe3(texture2D(tBase, suv).rgb);
          float si = objInside(objWorld(suv), oPos, oVel.w);
          sAll += sc;
          sObj += sc * si;
          cover += si;
        }
        if (own > 0.5) col = mix(col, sAll / on, om);
        else if (cover > 0.0) col = mix(col, sObj / cover, om * cover / on);
      }
    }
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
  if (uShaft > 0.0) col += texture2D(tShaft, vUv).rgb * uShaft; // light shafts (SHAFT_TUNING)
  if (uLens > 0.0) {
    // anamorphic streak: mostly the coating's blue, a share of the lamp's own colour
    vec3 st = texture2D(tStreak, vUv).rgb;
    float sl = max(st.r, max(st.g, st.b));
    vec3 sv = mix(st, sl * uStreakTint, uStreakMix) * uStreakAmt;
    col += sv / (1.0 + max(sv.r, max(sv.g, sv.b)) * uStreakMax);
    // veiling glare: stray light inside the lens lifts the whole frame around a lamp
    // (soft ceiling: a whole bank of lamps hazes the sky, it does not turn it grey)
    vec3 vl = texture2D(tVeil, vUv).rgb * uVeil;
    col += vl / (1.0 + max(vl.r, max(vl.g, vl.b)) / uVeilMax);
  }
  if (uUltraLook.x > 0.5) {
    // Droplets near the rim of the replay lens, refracting the sharp HDR picture.
    if (uUltraLook.w * uUltraLook.z > 0.01 && r2 > 0.075) {
      vec2 grid = vec2(23.0, 13.0);
      vec2 uv = vUv * grid;
      float lane = hash12(vec2(floor(uv.x), 5.1));
      uv.y += uTime * (0.13 + 0.54 * lane);
      float seed = hash12(floor(uv));
      vec2 d = fract(uv) - vec2(0.24 + 0.52 * hash12(floor(uv) + 2.7), 0.27 + 0.46 * hash12(floor(uv) + 7.3));
      d.y *= 0.78;
      float radius = 0.065 + 0.12 * seed;
      float mask = (1.0 - smoothstep(radius - 0.02, radius, length(d)))
        * smoothstep(0.08, 0.22, r2) * step(0.73, seed) * uUltraLook.z;
      if (mask > 0.0) {
        vec3 lens = safe3(texture2D(tBase, vUv - 1.65 * d / grid).rgb);
        float spec = length(d / radius - vec2(-0.3, 0.45));
        col = mix(col, lens * 0.83 + vec3(1.2) * exp(-32.0 * spec * spec), mask * 0.82);
      }
    }
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 shade = mix(vec3(0.91, 0.99, 1.10), vec3(0.99, 1.01, 1.04), uUltraLook.y);
    vec3 sun = mix(vec3(1.04, 1.01, 1.0), vec3(1.08, 1.025, 0.95), uUltraLook.y);
    col *= mix(shade, sun, smoothstep(0.04, 0.65, luma));
    col = mix(col, (col * vec3(0.93, 1.0, 1.06) + luma * 0.035) * 0.975, uUltraLook.z);
  }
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
   * @param {{ quality?: string }} [opts] quality: 'auto' (default) | 'ultra' | 'high' | 'medium' | 'low' | 'lite' | 'off'.
   *   URL ?postfx=<quality> overrides it and disables auto-lowering.
   */
  constructor(renderer, { quality = 'auto' } = {}) {
    this.renderer = renderer;
    this.enabled = true;
    const ext = renderer.extensions;
    this.supported = Boolean(
      renderer.capabilities?.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'))
    );

    /** 'RTX' | 'Radeon' on a card that gets Ultra 2.0 (named on its buttons), else ''. */
    this.ultra2Brand = this.supported && !LOW_END ? ultra2Brand(readWebGLRenderer(renderer.getContext?.())) : '';
    this.canUltra2 = this.ultra2Brand !== '';
    this.ultraLook = new THREE.Vector4(0, 0, 0, 0);
    let q = quality;
    try {
      if (q === 'auto' && this.canUltra2 && localStorage.getItem(ULTRA2_KEY) === '1') q = 'ultra2';
    } catch { /* private browsing */ }
    try {
      const p = new URLSearchParams(window.location.search).get('postfx');
      if (p && (p === 'auto' || p === 'ultra2' || QUALITY_ORDER.includes(p))) q = p;
    } catch {
      /* no location */
    }
    // Ultra 2.0 reuses Ultra targets. It is never a step in the automatic ladder.
    this.ultra2 = q === 'ultra2' && this.canUltra2;
    if (q === 'ultra2') q = this.ultra2 ? 'ultra' : 'auto';
    this.autoQuality = q === 'auto';
    this.quality = q === 'auto' ? defaultQuality() : q;
    this.offStage = 0; // automatic scene steps after 'off' (see _watchPerfOff)
    this.frameCap = 0; // 0 | PACE_FPS: the main loop draws at most this many frames a second (see _pace)
    if (q === 'auto') this._restoreAutoLevel();
    if (!this.supported) this.quality = 'off';
    this.onQualityChange = null;
    // lens package: automatic on 'high'; URL ?lens=off | on (on = also below 'high') for testing
    this.lensMode = 'auto';
    try {
      const p = new URLSearchParams(window.location.search).get('lens');
      if (p === 'on' || p === 'off') this.lensMode = p;
    } catch {
      /* no location */
    }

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
    // (shaft: how much the air shows the lamps' light, 0..1: weather.js)
    this.weatherGrade = { sat: 1, tint: new THREE.Vector3(1, 1, 1), exposure: 1, bloom: 1, shaft: 0 };
    this.shaftOn = 0;
    this._forced = {}; // debug: { motion, dof, flare, cinematic, objBlur, shaft }
    this._shaftLights = [];
    // object motion blur: key -> where it is this frame and where it was drawn last frame (trackMotion)
    this._mo = new Map();
    this._moList = [];
    this.objBlurCount = 0;
    this.objTimeScale = 1; // world.js: how much slower than real time the pitch runs (slow motion)
    this._lastMode = null;
    this._lastDraft = null;
    this._lastCtx = 'none';

    // frame-time watchdog (auto quality)
    this._perf = { acc: 0, n: 0, bad: 0, warm: 3.5, slow: 0, look: false, pacedSec: 0, lookIn: 30 };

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
      ao: makeMaterial(OCCLUSION, {
        tDepth: { value: null }, uTexel: { value: new THREE.Vector2() },
        uInvFocal: { value: new THREE.Vector2() }, ...depthU(),
      }),
      aoResolve: makeMaterial(OCCLUSION_RESOLVE, {
        tDepth: { value: null }, tColor: { value: null }, tAO: { value: null },
        uHalfTexel: { value: new THREE.Vector2() }, ...depthU(),
      }),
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
        uRich: { value: 0 },
      }),
      lensPre: makeMaterial(LENS_PREFILTER, {
        tSrc: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uThreshold: { value: LENS_TUNING.THRESHOLD },
        uCap: { value: LENS_TUNING.CAP },
      }),
      shaft: makeMaterial(SHAFT, {
        tSrc: { value: null },
        uLights: { value: Array.from({ length: 4 }, () => new THREE.Vector4(-1, -1, 0, 0)) },
        uCount: { value: 0 },
        uAspect: { value: 1 },
        uTime: { value: 0 },
        uReach: { value: SHAFT_TUNING.REACH },
        uDecay: { value: SHAFT_TUNING.DECAY },
        uFalloff: { value: SHAFT_TUNING.FALLOFF },
      }),
      streakDown: makeMaterial(STREAK_DOWN, { tSrc: { value: null }, uTexelX: { value: 0 } }),
      streakUp: makeMaterial(STREAK_UP, {
        tLow: { value: null },
        tHigh: { value: null },
        uTexelX: { value: 0 },
        uStretch: { value: LENS_TUNING.STREAK_STRETCH },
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
        uSqueeze: { value: 1 },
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
      ...((this.canUltra2 || this.quality === 'ultra') && {
        dof2Prep: makeMaterial(DOF2_PREP, {
          tColor: { value: null },
          tDepth: { value: null },
          uTexel: { value: new THREE.Vector2() },
          ...depthU(),
          ...cocU(),
        }),
        dof2Blur: makeMaterial(DOF2_BLUR, {
          tSrc: { value: null },
          uTexel: { value: new THREE.Vector2() },
          uMaxRadius: { value: 8 },
          uSqueeze: { value: 1 },
          uSamples: { value: DOF2_SAMPLES },
        }),
        dof2Composite: makeMaterial(DOF2_COMPOSITE, {
          tColor: { value: null },
          tDepth: { value: null },
          tBlur: { value: null },
          uHalfTexel: { value: new THREE.Vector2() },
          ...depthU(),
          ...cocU(),
        }),
      }),
      final: makeMaterial(FINAL, {
        tBase: { value: null },
        tDepth: { value: null },
        tBloom: { value: null },
        tFlare: { value: null },
        tStreak: { value: null },
        tVeil: { value: null },
        uLens: { value: 0 },
        uStreakAmt: { value: 0 },
        uStreakMix: { value: LENS_TUNING.STREAK_TINT_MIX },
        uStreakTint: { value: new THREE.Vector3(...LENS_TUNING.STREAK_TINT) },
        uStreakMax: { value: 0 }, // 1 / the ceiling (0: none)
        uVeil: { value: 0 },
        uVeilMax: { value: LENS_TUNING.VEIL_MAX },
        tShaft: { value: null },
        uShaft: { value: 0 },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uMotion: { value: 0 },
        uMaxVel: { value: 0.04 },
        uMbSamples: { value: 12 },
        uObjCount: { value: 0 },
        uObjAspect: { value: 1 },
        uObjCam: { value: new THREE.Vector3() },
        uObjSeg: { value: Array.from({ length: MAX_MB_OBJECTS }, () => new THREE.Vector4()) },
        uObjVel: { value: Array.from({ length: MAX_MB_OBJECTS }, () => new THREE.Vector4(0, 0, 1, 0)) },
        uObjPos: { value: Array.from({ length: MAX_MB_OBJECTS }, () => new THREE.Vector4(0, -999, 0, 1)) },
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
        uUltraLook: { value: this.ultraLook },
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

  /**
   * Object motion blur: report a moving thing once per frame, as drawn (world.js: the ball, every figure).
   * (x, y, z) = the foot of its capsule, `height` up from there (0 = a ball), `radius` round it;
   * `below` = how far under (x, y, z) it still reaches on screen (a figure's legs). Something not
   * reported on a frame starts afresh the next time (no smear across the gap).
   */
  trackMotion(key, x, y, z, height, radius, below = 0) {
    if (!QUALITY[this.quality]?.mbObjects || !this.enabled || !this.supported) return;
    let r = this._mo.get(key);
    if (!r) {
      r = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, h: 0, rad: 1, below: 0, seen: false, has: false, len: 0 };
      this._mo.set(key, r);
    }
    r.x = x;
    r.y = y;
    r.z = z;
    r.h = height;
    r.rad = radius;
    r.below = below;
    r.seen = true;
  }

  /** Pick the fastest tracked objects on screen into the final pass uniforms; returns how many. */
  _collectMotion(camera, step, cfg) {
    const fu = this.mat.final.uniforms;
    const max = Math.min(MAX_MB_OBJECTS, cfg.mbObjects | 0);
    let count = 0;
    if (max > 0 && step > 0 && this._mo.size) {
      const T = OBJECT_BLUR_TUNING;
      const F = this._forced;
      let k = Number.isFinite(F.objBlur) ? F.objBlur : T.PLAY + (T.CINE - T.PLAY) * clamp(this.cinematic, 0, 1);
      const ts = Number.isFinite(this.objTimeScale) ? this.objTimeScale : 1;
      if (ts < 1) k *= Math.min(T.SLOW_BOOST, 1 / Math.max(ts, 0.05));
      const jump = T.MAX_JUMP * Math.max(1, step * 60);
      const vp = this._vp;
      const e = vp.elements;
      const aspect = camera.aspect;
      const pScale = camera.projectionMatrix.elements[5] * 0.5; // frame heights per world unit at depth 1
      const list = this._moList;
      list.length = 0;
      if (k > 0) {
        for (const r of this._mo.values()) {
          if (!r.seen || !r.has) continue;
          const dx = r.x - r.px;
          const dy = r.y - r.py;
          const dz = r.z - r.pz;
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-4 || d > jump) continue;
          // its middle now and a frame ago, both through this frame's camera (its own movement only)
          const my = r.y + r.h * 0.5;
          const w = e[3] * r.x + e[7] * my + e[11] * r.z + e[15];
          if (w <= 0.3) continue; // behind the lens
          if (e[3] * r.px + e[7] * (my - dy) + e[11] * r.pz + e[15] <= 0.3) continue;
          const a = this._v.set(r.x, my, r.z).applyMatrix4(vp);
          if (Math.abs(a.x) > 1.3 || Math.abs(a.y) > 1.3) continue; // out of frame
          const cu = a.x * 0.5 + 0.5;
          const cv = a.y * 0.5 + 0.5;
          const b = this._v2.set(r.px, my - dy, r.pz).applyMatrix4(vp);
          let u = (a.x - b.x) * 0.5 * k;
          let v = (a.y - b.y) * 0.5 * k;
          let len = Math.hypot(u * aspect, v);
          if (len < T.MIN_UV) continue;
          if (len > T.MAX_UV) {
            u *= T.MAX_UV / len;
            v *= T.MAX_UV / len;
            len = T.MAX_UV;
          }
          const rs = (r.rad * pScale) / w; // its radius on screen, in frame heights
          r.u = u;
          r.v = v;
          if (r.h > 0) {
            // a figure: the capsule from his feet to the top of his head, widened by half the smear
            const f = this._v.set(r.x, r.y - r.below, r.z).applyMatrix4(vp);
            r.ax = f.x * 0.5 + 0.5;
            r.ay = f.y * 0.5 + 0.5;
            const t = this._v2.set(r.x, r.y + r.h, r.z).applyMatrix4(vp);
            r.bx = t.x * 0.5 + 0.5;
            r.by = t.y * 0.5 + 0.5;
            r.rs = rs * 1.1 + len * 0.5;
            r.len = len;
          } else {
            // the ball: a capsule along its smear
            r.ax = cu - u * 0.5;
            r.ay = cv - v * 0.5;
            r.bx = cu + u * 0.5;
            r.by = cv + v * 0.5;
            r.rs = rs * 1.2;
            r.len = 9; // the ball always makes the cut
          }
          list.push(r);
        }
      }
      if (list.length > max) list.sort((p, q) => q.len - p.len);
      count = Math.min(max, list.length);
      for (let i = 0; i < count; i++) {
        const r = list[i];
        fu.uObjSeg.value[i].set(r.ax, r.ay, r.bx, r.by);
        fu.uObjVel.value[i].set(r.u, r.v, Math.max(r.rs, 1e-4), r.h);
        fu.uObjPos.value[i].set(r.x, r.y, r.z, r.rad);
      }
      if (count) {
        fu.uObjAspect.value = aspect;
        fu.uObjCam.value.setFromMatrixPosition(camera.matrixWorld);
      }
    }
    fu.uObjCount.value = count;
    this.objBlurCount = count;
    return count;
  }

  /** End of a frame: what was reported becomes "last frame"; anything not reported loses its history. */
  _advanceMotion() {
    for (const r of this._mo.values()) {
      r.has = r.seen;
      if (r.seen) {
        r.px = r.x;
        r.py = r.y;
        r.pz = r.z;
      }
      r.seen = false;
    }
  }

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

  setUltra2(on) {
    if (!this.canUltra2) return false;
    if (on && !this.ultra2) this._previousProfile = this.autoQuality ? 'auto' : this.quality;
    this.setQuality(on ? 'ultra2' : this._previousProfile || 'auto');
    try { localStorage.setItem(ULTRA2_KEY, this.ultra2 ? '1' : '0'); } catch { /* optional */ }
    return this.ultra2;
  }

  setQuality(q) {
    if (q !== 'auto' && q !== 'ultra2' && !QUALITY_ORDER.includes(q)) return this.quality;
    const wasUltra2 = this.ultra2;
    this.ultra2 = q === 'ultra2' && this.canUltra2;
    if (q === 'ultra2') q = this.ultra2 ? 'ultra' : 'auto';
    const prev = this.quality;
    if (q === 'auto') {
      this.autoQuality = true;
      this.quality = defaultQuality();
    } else if (QUALITY_ORDER.includes(q)) {
      this.autoQuality = false;
      this.quality = q;
      this.frameCap = 0; // a fixed quality is not watched: no pacing either
    }
    if (!this.supported) this.quality = 'off';
    this._perf.warm = 2;
    if (this.quality !== prev || this.ultra2 !== wasUltra2) {
      this.onQualityChange?.(this.quality, prev, { auto: false });
    }
    return this.quality;
  }

  /** Whether the lens package (anamorphic streaks, rich flares, veiling glare, oval bokeh) draws this frame. */
  lensActive() {
    if (!this.enabled || this.quality === 'off' || !this.supported || this.lensMode === 'off') return false;
    return this.lensMode === 'on' || Boolean(QUALITY[this.quality]?.lens);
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
      quality: this.ultra2 ? 'ultra2' : this.quality,
      ultra2: this.ultra2,
      autoQuality: this.autoQuality,
      frameCap: this.frameCap,
      context: this._lastCtx,
      cinematic: +this.cinematic.toFixed(3),
      dof: +this.dofAmount.toFixed(3),
      focusDist: +this.focusDist.toFixed(2),
      motion: +(this.final?.motion ?? 0).toFixed(3),
      motionMetric: +this.motionMetric.toFixed(4),
      objBlur: this.objBlurCount,
      flash: +this.flash.toFixed(3),
      flareLights: this._lights.length,
      flareStrength: +(this.final?.flare ?? 0).toFixed(3),
      bloom: +(this.final?.bloom ?? 0).toFixed(3),
      lens: this.lensActive(),
      shaft: this.shaftOn ? +(this.final?.shaft ?? 0).toFixed(3) : 0,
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
    // (perfDt: the real frame time when the scene steps by more, world.syncState - a 1932 replay's film frames)
    const perfStep = Number.isFinite(this.perfDt) ? clamp(this.perfDt, 1 / 240, 0.1) : step;
    this.perfDt = null;
    if (step > 0) this._watchPerf(perfStep);

    if (!this.enabled || this.quality === 'off' || !this.supported) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      this._prevVp.copy(this._vp);
      this._hasPrev = true;
      this.final = null;
      this.objBlurCount = 0;
      this._advanceMotion();
      return;
    }

    this._ensureTargets();
    const T = this.targets;
    const cfg = QUALITY[this.quality];
    const lens = Boolean(T.streak);
    const fx = this._computeAmounts(camera, step, lens);
    this.final = fx;

    const prevAutoClear = renderer.autoClear;

    // 1. HDR scene
    // (the depth is copied out of the multisampled picture only when a pass below reads it)
    T.scene.resolveDepthBuffer = Boolean(cfg.ao || cfg.mbObjects || fx.motion > 0 || fx.dof > 0.002 || (fx.flare > 0.005 && this._lights.length > 0));
    renderer.setRenderTarget(T.scene);
    renderer.render(scene, camera);
    // every pass below overwrites its whole target (bloom upsample adds on purpose): skip clears
    renderer.autoClear = false;

    const near = camera.near;
    const far = camera.far;
    let base = T.scene.texture;

    // Reuse the half-size bokeh scratch texture, and the composite target outside cinematic shots.
    if (cfg.ao) {
      const { ao, aoResolve } = this.mat;
      for (const m of [ao, aoResolve]) {
        m.uniforms.uNear.value = near;
        m.uniforms.uFar.value = far;
        m.uniforms.tDepth.value = T.scene.depthTexture;
      }
      const p = camera.projectionMatrix.elements;
      ao.uniforms.uInvFocal.value.set(1 / p[0], 1 / p[5]);
      ao.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
      this._pass(ao, T.dofA);
      aoResolve.uniforms.tColor.value = base;
      aoResolve.uniforms.tAO.value = T.dofA.texture;
      aoResolve.uniforms.uHalfTexel.value.set(1 / T.hw, 1 / T.hh);
      const dst = fx.dof > 0.002 ? (T.shaded ??= makeTarget(T.w, T.h)) : T.comp;
      this._pass(aoResolve, dst);
      base = dst.texture;
    }

    // 2. depth of field (half res gather, full-res composite)
    if (fx.dof > 0.002) {
      const ap = fx.dof * 1.9;
      const range = Math.max(0.6, this.focusDist * 0.16);
      const fine = this.quality === 'ultra' && this.mat.dof2Prep;
      const prep = fine ? this.mat.dof2Prep : this.mat.dofPrep;
      const blur = fine ? this.mat.dof2Blur : this.mat.dofBlur;
      const comp = fine ? this.mat.dof2Composite : this.mat.dofComposite;
      for (const m of [prep, comp]) {
        m.uniforms.uNear.value = near;
        m.uniforms.uFar.value = far;
        m.uniforms.uFocus.value = this.focusDist;
        m.uniforms.uRange.value = range;
        m.uniforms.uAperture.value = ap;
      }
      prep.uniforms.tColor.value = base;
      prep.uniforms.tDepth.value = T.scene.depthTexture;
      prep.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
      this._pass(prep, T.dofA);
      blur.uniforms.tSrc.value = T.dofA.texture;
      blur.uniforms.uTexel.value.set(1 / T.hw, 1 / T.hh);
      blur.uniforms.uMaxRadius.value = Math.max(2, T.hh * 0.016);
      blur.uniforms.uSqueeze.value = !lens ? 1 : this.ultra2 ? ULTRA2_LENS.BOKEH_SQUEEZE : LENS_TUNING.BOKEH_SQUEEZE;
      blur.uniforms.uSamples.value = cfg.dofSamples;
      this._pass(blur, T.dofB);
      comp.uniforms.tColor.value = base;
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

    // 3b. lens: the light sources in frame -> anamorphic streaks + veiling glare
    let lensOn = 0;
    const shafts = lens && fx.shaft > 0.001 && this._lights.length > 0;
    if (lens && (fx.streakAmt > 0.001 || fx.veil > 0.0005 || shafts)) {
      const pre = this.mat.lensPre;
      pre.uniforms.tSrc.value = base;
      pre.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
      pre.uniforms.uThreshold.value = this.ultra2 ? ULTRA2_LENS.THRESHOLD : LENS_TUNING.THRESHOLD;
      this._pass(pre, T.streak[0]);
      const sd = this.mat.streakDown;
      for (let i = 1; i < T.streak.length; i++) {
        const src = T.streak[i - 1];
        sd.uniforms.tSrc.value = src.texture;
        sd.uniforms.uTexelX.value = 1 / src.width;
        this._pass(sd, T.streak[i]);
      }
      const su = this.mat.streakUp;
      su.uniforms.uStretch.value = this.ultra2 ? ULTRA2_LENS.STREAK_STRETCH : LENS_TUNING.STREAK_STRETCH;
      let low = T.streak[T.streak.length - 1];
      for (let i = T.streak.length - 2; i >= 0; i--) {
        su.uniforms.tLow.value = low.texture;
        su.uniforms.tHigh.value = T.streak[i].texture;
        su.uniforms.uTexelX.value = 1 / low.width;
        this._pass(su, T.streakUp[i]);
        low = T.streakUp[i];
      }
      const down = this.mat.down;
      for (let i = 0; i < T.veil.length; i++) {
        const src = i === 0 ? T.streak[0] : T.veil[i - 1];
        down.uniforms.tSrc.value = src.texture;
        down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this._pass(down, T.veil[i]);
      }
      const up = this.mat.up;
      // gathered into level 1 (1/8 res): level 0 only feeds the chain, so the lamp's own core stays out
      for (let i = T.veil.length - 1; i > 1; i--) {
        const src = T.veil[i];
        up.uniforms.tSrc.value = src.texture;
        up.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        up.uniforms.uWeight.value = LENS_TUNING.VEIL_SPREAD;
        this._pass(up, T.veil[i - 1]);
      }
      lensOn = 1;
    }
    // 3c. light shafts from the lamps in frame, through the same bright pass
    if (shafts) {
      const sh = this.mat.shaft;
      const su2 = sh.uniforms;
      const top = this._shaftLights;
      top.length = 0;
      for (const L of this._lights) top.push(L);
      top.sort((a, b) => b.k - a.k);
      const n = Math.min(SHAFT_TUNING.LIGHTS, top.length);
      for (let i = 0; i < 4; i++) {
        const L = i < n ? top[i] : null;
        if (L) su2.uLights.value[i].set(L.u, L.v, L.k, 0);
        else su2.uLights.value[i].set(-1, -1, 0, 0);
      }
      su2.tSrc.value = T.streak[0].texture;
      su2.uCount.value = n;
      su2.uAspect.value = camera.aspect;
      su2.uTime.value = this.time;
      this._pass(sh, T.shaft);
    }
    this.shaftOn = shafts ? 1 : 0;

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
      fl.uniforms.uRich.value = lens ? 1 : 0;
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
    this._collectMotion(camera, step, cfg);
    this._advanceMotion();
    const wg = this.weatherGrade;
    fu.uBloom.value = fx.bloom * wg.bloom;
    fu.uFlareOn.value = flareOn;
    fu.uLens.value = lensOn;
    fu.tStreak.value = lensOn ? T.streakUp[0].texture : this._blackTex;
    fu.tVeil.value = lensOn ? T.veil[1].texture : this._blackTex;
    fu.uStreakAmt.value = fx.streakAmt;
    fu.uStreakMix.value = this.ultra2 ? ULTRA2_LENS.STREAK_TINT_MIX : LENS_TUNING.STREAK_TINT_MIX;
    fu.uStreakMax.value = fx.streakMax > 0 ? 1 / fx.streakMax : 0;
    fu.uVeil.value = fx.veil;
    fu.tShaft.value = shafts ? T.shaft.texture : this._blackTex;
    fu.uShaft.value = shafts ? fx.shaft : 0;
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
        if ((name === 'ao' || name === 'aoResolve') && !QUALITY[this.quality].ao) continue;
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
    const lens = this.lensActive();
    const key = `${w}x${h}:${this.quality}:${lens ? 1 : 0}:${this.ultra2 ? 1 : 0}`;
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
    if (lens) {
      // streak: half height, the width halves per level; streakUp: the way back up (one target per level)
      const streak = [];
      const streakUp = [];
      let sw = hw;
      const levels = this.ultra2 ? ULTRA2_LENS.STREAK_LEVELS : LENS_TUNING.STREAK_LEVELS; // (Ultra 2.0: across the frame)
      for (let i = 0; i < levels; i++) {
        streak.push(makeTarget(sw, hh));
        if (i < levels - 1) streakUp.push(makeTarget(sw, hh));
        sw = Math.max(1, Math.round(sw / 2));
      }
      const veil = [];
      let vw = Math.max(1, Math.round(hw / 2));
      let vh = Math.max(1, Math.round(hh / 2));
      for (let i = 0; i < LENS_TUNING.VEIL_LEVELS; i++) {
        veil.push(makeTarget(vw, vh));
        vw = Math.max(1, Math.round(vw / 2));
        vh = Math.max(1, Math.round(vh / 2));
      }
      Object.assign(this.targets, { streak, streakUp, veil, shaft: makeTarget(hw, hh) });
    }
  }

  _disposeTargets() {
    const T = this.targets;
    if (!T) return;
    T.shaded?.dispose();
    T.shaft?.dispose();
    for (const rt of [T.scene, T.comp, T.dofA, T.dofB, T.flare, T.flareVis, ...T.bloom, ...(T.streak || []), ...(T.streakUp || []), ...(T.veil || [])]) {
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
      else if (shot === 'tifo') Object.assign(out, { cinematic: 1, dof: 0 }); // the Młyn's choreo: the whole stand sharp
      else if (shot === 'capo') Object.assign(out, { cinematic: 1, dof: 0.8 }); // ?lysy: the capo sharp, the Młyn soft behind
      else if (shot === 'guest') Object.assign(out, { cinematic: 1, dof: 0.6 }); // the fan from a Bricket link: sharp, the stand behind a little softer
      else if (shot === 'spin') Object.assign(out, { cinematic: 1, dof: 0 }); // the look round the bowl: lamps in the lens
      else if (shot === 'wide') Object.assign(out, { cinematic: 0.85, dof: 0.3 });
      else if (shot === 'finale') Object.assign(out, { cinematic: 1, dof: 0 }); // the tilt up to the dragon on the roof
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
      // (and on the cuts to and from the fan of a Bricket link: from the pitch to a face in the stand)
      const cut = ctx.name !== this._focusCtx && (ctx.name === 'intro:guest' || this._focusCtx === 'intro:guest');
      this._focusCtx = ctx.name;
      this.focusDist = cut || this.dofAmount < 0.02 ? focus : approach(this.focusDist, focus, step, 6, 6);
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

  _computeAmounts(camera, step, lens = false) {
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

    out.vignette = this.quality === 'ultra' ? 0.22 + 0.38 * cin : 0.6 * cin;
    out.ca = 0.4 * cin + 0.6 * flash + 0.2 * this.transition;
    out.grain = 0.022 * cin;
    out.exposure = 1 + 0.5 * flash;
    out.lift = 0.012 * flash;
    out.flare = (0.22 + 0.78 * cin) * (1 + 0.6 * flash);
    out.streak = 0.55 + 0.45 * cin;
    out.ghosts = 0.35 + 0.65 * cin;
    out.streakAmt = 0;
    out.streakMax = 0; // (no ceiling)
    out.veil = 0;
    out.shaft = 0;
    if (lens) {
      const L = LENS_TUNING;
      out.flare = (L.FLARE_PLAY + (1 - L.FLARE_PLAY) * cin) * (1 + 0.6 * flash);
      out.ghosts = L.GHOSTS_PLAY + (1 - L.GHOSTS_PLAY) * cin;
      out.streakAmt = L.STREAK_GAIN * (L.STREAK_GAIN_PLAY + (1 - L.STREAK_GAIN_PLAY) * cin) * (1 + 0.5 * flash);
      out.veil = L.VEIL_GAIN * (L.VEIL_GAIN_PLAY + (1 - L.VEIL_GAIN_PLAY) * cin);
      // the image streak carries the lamps now: the drawn one stays as its thin bright core
      out.streak *= 0.5;
      if (this.ultra2) {
        const U = ULTRA2_LENS;
        out.streakAmt = L.STREAK_GAIN * U.STREAK_GAIN * (U.STREAK_GAIN_PLAY + (1 - U.STREAK_GAIN_PLAY) * cin) * (1 + 0.5 * flash);
        out.streakMax = U.STREAK_MAX_PLAY * (U.STREAK_MAX / U.STREAK_MAX_PLAY) ** cin;
        out.streak *= U.FLARE_STREAK;
        out.veil *= U.VEIL_GAIN;
      }
      out.shaft = SHAFT_TUNING.GAIN * (this.weatherGrade.shaft || 0) * (SHAFT_TUNING.GAIN_PLAY + (1 - SHAFT_TUNING.GAIN_PLAY) * cin);
      if (Number.isFinite(F.shaft)) out.shaft = F.shaft;
      if (Number.isFinite(F.streak)) out.streakAmt = F.streak;
      if (Number.isFinite(F.veil)) out.veil = F.veil;
    }
    if (Number.isFinite(F.flare)) out.flare = F.flare;
    this._collectLights(camera, out.flare > 0.005 || out.shaft > 0.001);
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
      // entry.flareK: the source's own strength (a lamp switched off by day = 0, the sun under cloud < 1)
      const power = Number.isFinite(entry?.flareK) ? entry.flareK : 1;
      if (power < 0.02) continue;
      const wp = obj.getWorldPosition(this._v);
      const wx = wp.x;
      const wy = wp.y;
      const wz = wp.z;
      let face = 1;
      if (!entry?.omni) {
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
        face = 0.2 + 0.8 * smoothstep(-0.1, 0.85, facing);
      }
      wp.applyMatrix4(view);
      const depth = -wp.z;
      if (depth < 2) continue;
      wp.applyMatrix4(camera.projectionMatrix);
      const u = wp.x * 0.5 + 0.5;
      const v = wp.y * 0.5 + 0.5;
      if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) continue;
      const edge = smoothstep(-0.05, 0.08, Math.min(u, 1 - u, v, 1 - v));
      const k = edge * face * power;
      if (k < 0.01) continue;
      const fc = entry?.flareColor; // [r, g, b]: the sun is warm; lamps keep the cool white
      this._lights.push({ u, v, depth, tol: 2.5 + depth * 0.03, r: fc ? fc[0] : 1.0, g: fc ? fc[1] : 0.97, b: fc ? fc[2] : 0.92, k });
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
   * Frame pacing on the two last post FX levels ('lite', 'off'), once per 2 s window. A device that draws
   * 30-45 frames a second shows them unevenly (one screen refresh, then two, then one): the same device held
   * at a steady 30 looks calmer, runs cooler and keeps its speed for longer (phones slow down when hot). So
   * two slow windows in a row set frameCap, which main.js obeys by skipping display refreshes. Paced, the
   * frame time no longer tells what the device could do, so now and then one window runs unpaced (after 30 s,
   * then 60, 120, 240): fast enough, and the pacing is dropped (a heavy moment that passed: the intro's
   * fireworks, a camera that saw the whole stadium).
   * @returns {boolean} this window was the unpaced look (not a measure of slowness)
   */
  _pace(avg) {
    const p = this._perf;
    if (this.frameCap) {
      p.pacedSec += 2;
      if (p.pacedSec >= p.lookIn && avg < 0.0345) {
        this.frameCap = 0;
        p.look = true;
        p.warm = 0.5;
      }
      return false;
    }
    if (p.look) {
      p.look = false;
      if (avg > PACE_FAST_SEC) {
        this.frameCap = PACE_FPS;
        p.pacedSec = 0;
        p.lookIn = Math.min(240, p.lookIn * 2);
        p.warm = 0.5;
      } else {
        p.slow = 0;
        p.lookIn = 30;
        console.info(`[postfx] fast again (${(avg * 1000).toFixed(1)} ms) -> frame pacing off`);
      }
      return true;
    }
    p.slow = avg > PACE_SLOW_SEC ? p.slow + 1 : 0;
    if (p.slow >= 2) {
      p.slow = 0;
      p.pacedSec = 0;
      this.frameCap = PACE_FPS;
      console.info(`[postfx] cannot hold ~45 fps (${(avg * 1000).toFixed(1)} ms) -> paced at ${PACE_FPS} fps`);
    }
    return false;
  }

  /** A step down was just taken: the device may be fast now, so the pacing is decided again. */
  _unpace() {
    this.frameCap = 0;
    this._perf.slow = 0;
    this._perf.look = false;
  }

  /**
   * Post FX already off and still slow: up to OFF_STAGES further steps for the scene itself (world.js lowers
   * the canvas resolution, then drops the real-time shadows, then lowers the resolution again), reported
   * through onQualityChange with meta.stage. Slower to trigger (< ~28 fps for 3 windows): these steps are
   * visible. Under ~45 fps the frames are paced at 30 first (_pace), so a step is taken only by a device
   * that cannot hold 30.
   */
  _watchPerfOff(step) {
    const p = this._perf;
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
    if (this._pace(avg)) return;
    if ((this.offStage || 0) >= OFF_STAGES) return;
    if (avg > 0.036) p.bad += 1;
    else {
      p.bad = 0;
      this._stableWindow(2.0);
    }
    if (p.bad < 3) return;
    p.bad = 0;
    p.warm = 3;
    this.offStage = (this.offStage || 0) + 1;
    this._unpace();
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
    if (this.quality === 'lite' && this._pace(avg)) return;
    // On 'lite', drop to 'off' (no bloom / grade at all) only under ~30 fps (paced at 30: when frames are
    // missed, a held 30 averages 33.3 ms). Ultra yields to High below ~53 fps, High to Medium below ~42.
    const threshold = this.quality === 'ultra' ? 0.019 : this.quality === 'lite' ? (this.frameCap ? 0.036 : 0.034) : 0.024;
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
        this._unpace();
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
