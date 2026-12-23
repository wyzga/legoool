// Match weather visuals: rain, snow and floodlight mist for the night stadium.
//
//   world.weather.set('clear' | 'rain' | 'snow' | 'mist')
//   world.weather.blend(from, to, p)   Zmienna: part way (p 0..1) through a change (game/weatherShift.js)
//
// Cost budget (all additive, nothing changes while 'clear'):
//   - ONE instanced draw call for every particle (two only while a Zmienna change crosses from one
//     particle weather to another, e.g. rain -> snow): rain streaks + splash flecks on the pitch,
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
import { FROST_LOOK, WINTER_TUNING } from '../game/winterPitch.js';

const MAX_MASTS = 10;
const MAX_INSTANCES = 10000;
const PITCH_HALF_X = 31.2; // pitch + a little run-off (splashes only land here)
const PITCH_HALF_Z = 19.8;

// Visual tunables per weather (gameplay multipliers live in game/weatherRules.js).
// day: what changes for an afternoon match (dayLight.js): a grey daylight deck instead of a dark one,
// pale haze instead of night fog, drops that catch the daylight (not just the floodlight beams).
export const WEATHER_LOOKS = Object.freeze({
  clear: {
    particles: 0, cloud: 0, fogDensity: null, fogColor: null, cone: 1, halo: 1, wet: 0, snow: 0,
    grade: { sat: 1, tint: [1, 1, 1], exposure: 1, bloom: 1 },
    day: { fogColor: 0xcfc6b8 },
  },
  rain: {
    particles: 9000, mode: 0, fall: 17, wind: [1.6, 0.7], streak: 0.034, width: 0.0075, alpha: 0.5,
    color: [0.72, 0.8, 0.95], fogK: 0.006,
    cloud: 0.92, cloudZenith: [0.018, 0.022, 0.03], cloudHorizon: [0.075, 0.08, 0.095],
    fogDensity: 0.0058, fogColor: 0x1d2532, cone: 1.75, halo: 1.18, wet: 1, snow: 0,
    grade: { sat: 0.8, tint: [0.93, 0.97, 1.06], exposure: 0.93, bloom: 1.25 },
    day: {
      cloudZenith: [0.3, 0.33, 0.38], cloudHorizon: [0.5, 0.53, 0.58], fogColor: 0x8d959f, amb: 0.42, alpha: 0.42,
      grade: { sat: 0.82, tint: [0.95, 0.98, 1.04], exposure: 0.96, bloom: 1.05 },
    },
  },
  snow: {
    particles: 6500, mode: 1, fall: 1.35, wind: [0.45, 0.2], flake: 0.085, alpha: 0.85,
    color: [0.93, 0.96, 1.0], fogK: 0.008,
    cloud: 0.9, cloudZenith: [0.03, 0.034, 0.045], cloudHorizon: [0.11, 0.115, 0.135],
    fogDensity: 0.0068, fogColor: 0x3a4352, cone: 1.6, halo: 1.15, wet: 0.25, snow: 1,
    grade: { sat: 0.84, tint: [0.93, 0.99, 1.1], exposure: 1.0, bloom: 1.15 },
    day: {
      cloudZenith: [0.52, 0.55, 0.6], cloudHorizon: [0.76, 0.78, 0.82], fogColor: 0xc3c9d1, amb: 0.5, alpha: 0.75,
      grade: { sat: 0.86, tint: [0.96, 0.99, 1.05], exposure: 1.0, bloom: 1.0 },
    },
  },
  // a grey sky without anything falling (the old stadium of 1979, oldReymonta.js): a low deck, a little haze
  overcast: {
    particles: 0, cloud: 0.88, cloudZenith: [0.03, 0.034, 0.042], cloudHorizon: [0.1, 0.105, 0.12],
    fogDensity: 0.0042, fogColor: 0x343b46, cone: 1.3, halo: 1.08, wet: 0.3, snow: 0,
    grade: { sat: 0.8, tint: [0.98, 0.99, 1.02], exposure: 0.97, bloom: 1.05 },
    day: {
      cloudZenith: [0.47, 0.49, 0.53], cloudHorizon: [0.68, 0.7, 0.73], fogColor: 0xa9aeb3, amb: 0.42,
      grade: { sat: 0.74, tint: [0.99, 0.99, 1.01], exposure: 0.96, bloom: 1.0 },
    },
  },
  // winter dusk under a low deck (the 1979 comeback): darker than overcast, the floodlights on
  dusk: {
    particles: 0, cloud: 0.92, cloudZenith: [0.03, 0.034, 0.042], cloudHorizon: [0.1, 0.105, 0.12],
    fogDensity: 0.005, fogColor: 0x2c323c, cone: 1.6, halo: 1.15, wet: 0.35, snow: 0,
    grade: { sat: 0.78, tint: [0.98, 0.99, 1.03], exposure: 0.95, bloom: 1.1 },
    day: {
      cloudZenith: [0.13, 0.14, 0.17], cloudHorizon: [0.27, 0.28, 0.31], fogColor: 0x474c55, amb: 0.22, light: 0.5,
      grade: { sat: 0.72, tint: [0.98, 0.985, 1.03], exposure: 0.9, bloom: 1.35 },
    },
  },
  mist: {
    particles: 2200, mode: 2, fall: 0.18, wind: [0.35, 0.12], flake: 0.03, alpha: 0.8,
    color: [0.85, 0.9, 1.0], fogK: 0.004,
    cloud: 0.8, cloudZenith: [0.04, 0.046, 0.058], cloudHorizon: [0.12, 0.13, 0.15],
    fogDensity: 0.014, fogColor: 0x5a6472, cone: 3.1, halo: 1.4, wet: 0.35, snow: 0,
    grade: { sat: 0.82, tint: [0.97, 0.99, 1.05], exposure: 1.0, bloom: 1.7 },
    day: {
      cloudZenith: [0.48, 0.51, 0.56], cloudHorizon: [0.7, 0.73, 0.78], fogColor: 0xb2b9c1, amb: 0.4, alpha: 0.55,
      grade: { sat: 0.84, tint: [0.98, 0.99, 1.03], exposure: 1.0, bloom: 1.25 },
    },
  },
});

const QUALITY_SCALE = { ultra: 1, high: 1, medium: 0.75, low: 0.42, lite: 0.32, off: 0.32 };
const SNOW_START = 0.25; // dusting at kickoff (0..1), grows to full over SNOW_FULL_SEC of play
const SNOW_FULL_SEC = 300;
const SNOW_DUST_SEC = 40; // a snowfall that starts mid-match (Zmienna) dusts the pitch up to SNOW_START this fast
const SNOW_MELT_SEC = 260; // once it stops the snow melts away slowly (rain washes it off twice as fast)
const FIG_SNOW_START = 0.3; // snow on the minifigs at kickoff (0..1), grows with the pitch's
const SNOW_LINE_COLOR = new THREE.Color('#ff7a14'); // pitch markings in the snow (sRGB, stored linear)
const SNOW_BALL_COLOR = new THREE.Color().setRGB(1.0, 0.28, 0.015); // hi-vis ball in the snow (linear)

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth01 = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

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
uniform float uAmb;       // light the drops catch away from the beams (night: a trace; day: daylight)
uniform float uGlint;     // drops / flakes flash as they catch a lamp (strong devices)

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
  return uAmb + lit * 1.7 + overPitch * 0.2;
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
    // an invisible fleck is never rasterised (every corner shares vA, so the whole quad leaves the clip box)
    gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(wpS, 1.0);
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
    // a drop turning into a lamp's light flashes for an instant
    lit *= 1.0 + uGlint * 6.0 * step(0.965, fract(aSeed.x * 43.7 + aSeed.z * 17.3 + uTime * (1.3 + aSeed.w * 2.2)));
    fade *= smoothstep(0.9, 3.4, dist);
  } else {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + 1e-5);
    vec3 up = cross(toCam, right);
    float size = uFlake * (0.55 + 0.9 * aSeed.w);
    float s = max(size, pix * 1.6);
    thin = (size / s) * (size / s);
    wp = pos + (right * position.x + up * (position.y * 2.0 - 1.0)) * s * 0.5;
    lit = uMode > 1.5 ? lightAt(pos, viewDir, 4.0, 1.8) * 1.6 - 0.12 : lightAt(pos, viewDir, 3.0, 0.7) + 0.12;
    // a tumbling flake glitters now and then
    if (uMode < 1.5) lit *= 1.0 + uGlint * 2.2 * step(0.9, fract(aSeed.x * 43.7 + aSeed.z * 17.3 + uTime * (0.5 + aSeed.w * 0.9)));
    // flakes right at the lens fade out further away: big soft discs filling the screen cost a weak GPU dearly
    fade *= uMode > 1.5 ? smoothstep(0.6, 2.2, dist) : smoothstep(1.1, 3.0, dist);
  }
  vUv = vec2(position.x, position.y);
  vA = uAlpha * fade * thin * max(lit, 0.0) * exp(-dist * uFogK);
  // faded-out particles (box edges, at the lens) are dropped before rasterisation instead of discarded per pixel
  gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(wp, 1.0);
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
// ZIMOWA MURAWA (game/winterPitch.js): the whole pitch under snow, patches of ice (x, z, rx, rz) turned by a
uniform float uWxFull;
// MROŹNA MURAWA (game/winterPitch.js FROST_SURFACE): the turf frozen dead, 0..1
uniform float uWxFrost;
uniform vec4 uWxIce[${WINTER_TUNING.ICE_MAX}];
uniform float uWxIceA[${WINTER_TUNING.ICE_MAX}];
float wxIceK = 0.0;
// marks the match leaves on the pitch (pitchMarks.js): r = scuff, g = cleared snow, b = wear
uniform sampler2D uWxMarks;
uniform float uWxMarkK;
vec3 wxMk = vec3(0.0);
// the mirrored view of the scene (pitchReflection.js): what the wet pitch reflects
uniform sampler2D uWxRefl;
uniform mat4 uWxReflMat;
uniform float uWxReflK;
uniform float uWxUltra;
uniform vec4 uWxWaves[8]; // contact xz, radius, remaining energy
uniform float uWxLampPower;
uniform vec3 uWxBoard; // Ultra 2.0: the light of the LED boards on the turf by the lines (0: none)
float wxSnowMask = 0.0;
float wxPudG = 0.0;
float wxHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float wxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wxHash(i), wxHash(i + vec2(1, 0)), f.x), mix(wxHash(i + vec2(0, 1)), wxHash(i + vec2(1, 1)), f.x), f.y);
}
`;

// map_fragment patch: puddles darken the turf, snow drifts in from the touchlines
const PITCH_MAP_FRAG = /* glsl */ `#include <map_fragment>
{
  vec2 wxP = vWxPos;
  if (uWxMarkK > 0.0) wxMk = texture2D(uWxMarks, wxP / uWxSize + 0.5).rgb * uWxMarkK;
  // (uniform branches: a dry / snowless pitch skips the noise for every pixel)
  if (uWxWet > 0.001) {
    float wxPud = smoothstep(0.52, 0.8, wxNoise(wxP * 0.16) * 0.7 + wxNoise(wxP * 0.55) * 0.3);
    diffuseColor.rgb *= mix(1.0, 0.86 - 0.06 * wxPud, uWxWet);
    wxPudG = wxPud;
  }
  if (uWxFrost > 0.001) {
    // MROŹNA MURAWA: the grass frozen dead under the floodlights - straw and dun in big uneven patches (the mowing
    // stripes still read in it), a bloom of hoarfrost here and there, the white lines left as they are
    float wxFn = wxNoise(wxP * 0.19) * 0.58 + wxNoise(wxP * 0.83) * 0.29 + wxNoise(wxP * 3.4) * 0.13;
    vec3 wxDead = mix(vec3(0.38, 0.3, 0.13), vec3(0.6, 0.49, 0.24), smoothstep(0.25, 0.8, wxFn));
    float wxLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    vec3 wxFc = wxDead * clamp(0.62 + wxLum * 1.35, 0.78, 1.2);
    float wxRime = smoothstep(0.58, 0.86, wxNoise(wxP * 0.31 + 3.1) * 0.7 + wxNoise(wxP * 2.1) * 0.3);
    wxFc = mix(wxFc, vec3(0.72, 0.72, 0.68), wxRime * 0.3);
    // the snow ploughed off before the match (the TV pictures of 5 March 2003): long sweeps down the pitch from
    // goal line to goal line, bent into shallow arcs, each scraped a darker dun of its own width, a pale ridge of
    // snow and rime left at its edge, fine scratches of the blade along them
    float wxPu = wxP.y + 0.0042 * wxP.x * wxP.x + (wxNoise(vec2(wxP.x * 0.06, wxP.y * 0.045) + 5.3) - 0.5) * 5.0;
    float wxPb = wxPu / 2.7;
    float wxPid = floor(wxPb);
    float wxPf = fract(wxPb);
    float wxPw = 0.22 + 0.5 * wxHash(vec2(wxPid, 1.7));
    float wxPlough = smoothstep(0.0, 0.07, wxPf) * (1.0 - smoothstep(wxPw, wxPw + 0.07, wxPf));
    wxPlough *= 0.45 + 0.55 * wxHash(vec2(wxPid, 4.1));
    float wxRidge = exp(-pow((wxPf - wxPw - 0.08) / 0.07, 2.0)) * step(0.5, wxHash(vec2(wxPid, 8.9)));
    float wxScratch = 0.5 + 0.5 * sin(wxPu * 15.0 + wxNoise(wxP * 0.9) * 4.0);
    wxFc *= 1.0 - (${FROST_LOOK.PLOUGH_DARK.toFixed(3)} * wxPlough + 0.05 * wxScratch * wxPlough);
    wxFc = mix(wxFc, vec3(0.7, 0.66, 0.54), wxRidge * ${FROST_LOOK.RIDGE.toFixed(3)});
    float wxFk = uWxFrost;
    #ifdef BP_LINES
    wxFk *= 1.0 - bpLineK;
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, wxFc, wxFk);
  }
  if (uWxMarkK > 0.0) {
    // a dry pitch barely shows the wear and takes a lighter scuff (which pitchMarks.js fades out again
    // after a moment); in the rain and the snow the turf is torn up for the rest of the match
    float wxDryK = 1.0 - max(smoothstep(0.0, 0.2, uWxWet), smoothstep(0.0, 0.04, uWxSnow));
    // wear: the worked turf loses its colour, in patches
    float wxWear = min(1.0, wxMk.b * 1.5) * (0.5 + 0.5 * wxNoise(wxP * 1.7) * (0.6 + 0.8 * wxNoise(wxP * 6.1)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.27, 0.11), wxWear * 0.62 * mix(1.0, 0.16, wxDryK));
    // scuffs: dragged dark (slides, the keeper's landings, dug-in boots)
    float wxScuff = min(1.0, wxMk.r * 1.3);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.4, 0.33, 0.22) + vec3(0.03, 0.021, 0.011), wxScuff * 0.86 * mix(1.0, 0.7, wxDryK));
  }
  if (uWxSnow > 0.001) {
  // snow settles in from the pitch edges, broken into drifts, plus a few clumps inside
  vec2 wxE = uWxSize * 0.5 - abs(wxP);
  float wxEdge = min(wxE.x, wxE.y);
  float wxN = wxNoise(wxP * 0.7) * 0.55 + wxNoise(wxP * 2.3) * 0.3 + wxNoise(wxP * 7.0) * 0.15;
  float wxCover = 1.0 - smoothstep(0.0, 2.0 + 9.0 * uWxSnow, wxEdge + (wxN - 0.5) * 5.0);
  wxCover = max(wxCover, smoothstep(0.74, 0.92, wxN) * 0.35 * uWxSnow);
  if (uWxFull > 0.5) {
    // the whole pitch white, a little uneven; patches of ice trodden flat (grey-blue, glassy, the turf dark under them)
    wxCover = max(wxCover, 0.9 + 0.1 * wxN);
    for (int i = 0; i < ${WINTER_TUNING.ICE_MAX}; i++) {
      vec4 e = uWxIce[i];
      if (e.z <= 0.0) continue;
      vec2 d = wxP - e.xy;
      float c = cos(uWxIceA[i]);
      float s = sin(uWxIceA[i]);
      vec2 l = vec2(d.x * c + d.y * s, -d.x * s + d.y * c) / e.zw;
      float r = length(l) + (wxNoise(wxP * 1.6 + float(i) * 7.3) - 0.5) * 0.16;
      wxIceK = max(wxIceK, 1.0 - smoothstep(${WINTER_TUNING.ICE_EDGE.toFixed(2)}, 1.0, r));
    }
  }
  #ifdef BP_LINES
  wxCover *= 1.0 - bpLineK; // swept lines: the (orange) markings stay readable in the drifts
  #endif
  wxCover *= 1.0 - min(1.0, wxMk.g) * 0.94; // tracks: runners and the ball clear it down to the green
  // the first dusting fades in (a snowfall starting mid-match never pops a white edge in)
  wxSnowMask = clamp(wxCover, 0.0, 0.92) * smoothstep(0.0, ${SNOW_START.toFixed(2)}, uWxSnow);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), wxSnowMask);
  if (wxIceK > 0.0) {
    float wxStreak = wxNoise(wxP * vec2(0.9, 5.0)) * 0.5 + wxNoise(wxP * 3.1) * 0.5;
    vec3 wxIceC = mix(vec3(0.24, 0.34, 0.44), vec3(0.46, 0.58, 0.68), wxStreak);
    #ifdef BP_LINES
    wxIceC = mix(wxIceC, diffuseColor.rgb, bpLineK * 0.7); // the orange lines show through the ice
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, wxIceC, wxIceK * 0.95);
    wxSnowMask *= 1.0 - wxIceK; // (the reflections: ice is not snow)
  }
  }
}`;

// before opaque_fragment: the wet pitch mirrors the scene (pitchReflection.js). Mirror-sharp in the puddles,
// broken up by the studs and smeared down the picture on the merely wet plates; stronger the flatter the view.
const PITCH_REFLECT_FRAG = /* glsl */ `
if (uWxUltra > 1.5 && uWxBoard.r + uWxBoard.g + uWxBoard.b > 0.001) {
  // the boards round the pitch (ledBoards.js RUNS; none in front of the dugouts) light the first metres of it
  vec2 wxD = max(vec2(33.54, 21.74) - abs(vWxPos), 0.05);
  vec2 wxG = 1.0 / (1.0 + wxD * wxD * vec2(0.34));
  wxG = max(wxG - 0.02, 0.0);
  if (vWxPos.y < 0.0) wxG.y *= smoothstep(12.5, 17.5, abs(vWxPos.x));
  vec2 wxSide = sign(vWxPos);
  #ifdef BP_LINES
  // the sides of the studs that face the boards catch most of it
  wxG *= 0.5 + 2.6 * clamp(bpN.xz * wxSide, 0.0, 1.0);
  wxG *= bpAO;
  #endif
  float wxGlow = wxG.x + wxG.y;
  outgoingLight += uWxBoard * wxGlow * (diffuseColor.rgb * 1.8 + 0.23) * (1.0 + 0.5 * uWxWet);
}
if (uWxReflK > 0.0) {
  vec3 wxV = normalize(cameraPosition - vec3(vWxPos.x, 0.0, vWxPos.y));
  float wxF = pow(1.0 - clamp(wxV.y, 0.0, 1.0), 2.2);
  float wxK = uWxReflK * mix(0.46, 1.0, wxPudG) * mix(0.24, 1.0, wxF);
  vec2 wxOff = vec2(0.0);
  #ifdef BP_LINES
  wxOff = bpN.xz * mix(0.6, 0.12, wxPudG); // a stud's rounded edge throws the picture aside
  wxK *= mix(1.0, 0.55, bpLineK); // matt marking tiles
  #endif
  vec4 wxRc = uWxReflMat * vec4(vWxPos.x + wxOff.x, 0.0, vWxPos.y + wxOff.y, 1.0);
  vec2 wxUv = wxRc.xy / wxRc.w;
  if (uWxUltra > 1.5 && uWxWet > 0.2 && wxPudG > 0.04) {
    vec2 ripple = vec2(0.0);
    for (int i = 0; i < 8; ++i) {
      vec4 wave = uWxWaves[i];
      vec2 delta = vWxPos - wave.xy;
      float r2 = dot(delta, delta);
      if (wave.w > 0.0 && r2 < 3.0) {
        float r = sqrt(r2 + 0.0001);
        float s = r - wave.z;
        ripple += delta / r * sin(21.0 * s) * exp(-42.0 * s*s) * wave.w;
      }
    }
    wxUv += ripple * (0.008 * wxPudG * uWxWet);
    outgoingLight += vec3(0.14, 0.21, 0.26) * length(ripple) * wxPudG * uWxWet;
  }
  vec4 wxR;
  if (uWxUltra > 0.0) {
    // Broaden the reflected image on the satin-finish plastic, preserving sharp local
    // details in puddles. Scuffs and settled snow cover the polish.
    float wet = smoothstep(0.05, 0.85, uWxWet);
    float lod = mix(2.45, mix(1.65, 0.15, wxPudG), wet);
    vec2 spread = vec2(0.0, mix(0.006, 0.001, wxPudG));
    wxR = textureLod(uWxRefl, wxUv, lod) * 0.5
      + (textureLod(uWxRefl, wxUv + spread, lod) + textureLod(uWxRefl, wxUv - spread, lod)) * 0.25;
    wxK *= mix(1.8 - 1.08 * wxF, 1.0, wet) * (1.0 - 0.72 * min(1.0, wxMk.r));
    wxK *= 1.0 - wxSnowMask;
    #ifdef BP_LINES
    // Intersect the reflected ray with the roof. The regular spacing of the two banks of
    // five lights lets us find the closest panel without a ten-light loop per pixel.
    vec3 ray = reflect(-wxV, bpN);
    vec2 roof = vWxPos + ray.xz * (33.72 / max(0.15, ray.y));
    vec2 bank = vec2(12.54 * clamp(round(roof.x / 12.54), -2.0, 2.0), sign(roof.y) * 19.57);
    vec2 delta = (roof - bank) / mix(vec2(6.6, 9.0), vec2(2.6, 4.0), wet);
    float glint = exp2(-dot(delta, delta)) * smoothstep(0.25, 0.55, ray.y);
    outgoingLight += vec3(0.74, 0.87, 1.0) * glint * uWxLampPower * bpAO
      * mix(0.043, 0.15, wet) * (1.0 - wxSnowMask) * (1.0 - 0.6 * bpLineK);
    #endif
    vec2 edge = min(wxUv, 1.0 - wxUv);
    wxK *= smoothstep(0.0, 0.018, min(edge.x, edge.y));
  } else {
    float wxSt = mix(0.012, 0.003, wxPudG);
    wxR = texture2D(uWxRefl, wxUv) * 0.34
      + (texture2D(uWxRefl, wxUv + vec2(0.0, wxSt)) + texture2D(uWxRefl, wxUv - vec2(0.0, wxSt))) * 0.22
      + (texture2D(uWxRefl, wxUv + vec2(0.0, wxSt * 2.3)) + texture2D(uWxRefl, wxUv - vec2(0.0, wxSt * 2.3))) * 0.11;
  }
  outgoingLight = outgoingLight * (1.0 - wxK * min(1.0, wxR.a)) + wxR.rgb * wxK;
}`;

// One particle field: the steady weather uses one; a change between two particle weathers (rain ->
// snow, mist -> rain...) briefly draws a second one, which fades out while the first fades in.
function makeParticleLayer(geo, name) {
  const mastPos = Array.from({ length: MAX_MASTS }, () => new THREE.Vector3(0, -999, 0));
  const mastDir = Array.from({ length: MAX_MASTS }, () => new THREE.Vector3(0, -1, 0));
  const mat = new THREE.ShaderMaterial({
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
      uAmb: { value: 0.035 },
      uGlint: { value: 0 },
      uColor: { value: new THREE.Color(0.75, 0.82, 0.95) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;
  return { mesh, geo, mat, look: WEATHER_LOOKS.clear, k: 0 };
}

export class WeatherFx {
  constructor(world) {
    this.world = world;
    // steady weather: from === to, p = 1; a Zmienna change blends from -> to as p goes 0..1
    this.kind = 'clear';
    this.from = 'clear';
    this.to = 'clear';
    this.p = 1;
    this.look = WEATHER_LOOKS.clear;
    this.time = 0;
    this.day = false; // afternoon match (dayLight.js): the looks' day variants
    this.cover = 0; // cloud cover now (0..1); the day light follows it
    this.snowCover = 0; // settled snow on the pitch (0..1, uWxSnow)
    this._snowfall = 0; // how hard it snows now (0..1), set by _apply
    this._rainfall = 0;
    this._active = false; // anything to animate (particles, clouds, wet plastic, snow on the pitch)
    this._attached = false;
    this._v = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();

    this.group = new THREE.Group();
    this.group.name = 'Weather';

    // --- particles: instanced quad fields sharing one set of seeds ---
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
    // the second field shares every buffer (only its instanceCount differs)
    const geo2 = new THREE.InstancedBufferGeometry();
    geo2.setAttribute('position', geo.getAttribute('position'));
    geo2.setIndex(geo.getIndex());
    geo2.setAttribute('aSeed', geo.getAttribute('aSeed'));
    geo2.setAttribute('aKind', geo.getAttribute('aKind'));
    geo2.instanceCount = 0;

    this.layers = [makeParticleLayer(geo, 'WeatherParticles'), makeParticleLayer(geo2, 'WeatherParticlesOut')];
    for (const l of this.layers) this.group.add(l.mesh);
    // kept for older callers (status / tests): the main field
    this.particleGeo = geo;
    this.particleMat = this.layers[0].mat;
    this.particles = this.layers[0].mesh;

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
    this.pitchU = {
      uWxWet: { value: 0 },
      uWxSnow: { value: 0 },
      uWxSize: { value: new THREE.Vector2(64, 42) },
      uWxMarks: { value: null },
      uWxMarkK: { value: 0 },
      uWxRefl: { value: null },
      uWxReflMat: { value: new THREE.Matrix4() },
      uWxReflK: { value: 0 },
      uWxUltra: { value: 0 },
      uWxWaves: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uWxLampPower: { value: 0 },
      uWxBoard: { value: new THREE.Color(0, 0, 0) },
      uWxFull: { value: 0 },
      uWxFrost: { value: 0 }, // MROŹNA MURAWA: setFrozenPitch
      uWxIce: { value: Array.from({ length: WINTER_TUNING.ICE_MAX }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uWxIceA: { value: new Array(WINTER_TUNING.ICE_MAX).fill(0) },
    };
    this.winter = false; // ZIMOWA MURAWA: setWinterPitch
    this._pitchEnv = { wet: 0, snow: 0, snowfall: 0, refillSec: 0 };
    this._ballMats = [];
    this._sprites = [];
    this._base = null;
    this._fogCols = null;
  }

  get rainfall() { return this._rainfall; }

  /** The pitch now, for the marks left on it (pitchMarks.js): wetness, settled snow, snowfall (0..1 each). */
  pitchEnv() {
    const e = this._pitchEnv;
    e.wet = this.pitchU.uWxWet.value;
    e.snow = this.snowCover;
    e.snowfall = this._snowfall;
    // ZIMOWA MURAWA: heavy snowfall closes the tracks within seconds
    e.refillSec = this.winter ? WINTER_TUNING.TRACK_REFILL_SEC : 0;
    return e;
  }

  /** This frame's mirrored view (pitchReflection.js) for the wet pitch; strength 0 = none. */
  setPitchReflection(texture, matrix, strength) {
    const U = this.pitchU;
    U.uWxRefl.value = texture || null;
    if (matrix) U.uWxReflMat.value.copy(matrix);
    U.uWxReflK.value = texture ? strength : 0;
  }

  /** The marks texture (pitchMarks.js) the pitch shader reads; null = none. */
  setPitchMarks(texture) {
    this.pitchU.uWxMarks.value = texture || null;
    this.pitchU.uWxMarkK.value = texture ? 1 : 0;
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
    for (const layer of this.layers) {
      const U = layer.mat.uniforms;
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
    }

    this._base = {
      fogDensity: scene.fog?.density ?? 0.0021,
      fogColor: scene.fog?.color?.clone() ?? new THREE.Color(0x050a18),
      cone: stadium?.coneMat?.uniforms?.uOpacity?.value ?? 0.072,
    };
    // fog colour per weather (the clear night keeps the stadium's own)
    this._fogCols = {};
    this._fogColsDay = {};
    for (const k of Object.keys(WEATHER_LOOKS)) {
      const fc = WEATHER_LOOKS[k].fogColor;
      this._fogCols[k] = fc != null ? new THREE.Color(fc) : this._base.fogColor;
      this._fogColsDay[k] = new THREE.Color(WEATHER_LOOKS[k].day?.fogColor ?? fc ?? this._base.fogColor);
    }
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
          .replace('#include <map_fragment>', PITCH_MAP_FRAG)
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            if (uWxWet > 0.0) {
              float wxPud2 = smoothstep(0.52, 0.8, wxNoise(vWxPos * 0.16) * 0.7 + wxNoise(vWxPos * 0.55) * 0.3);
              roughnessFactor = mix(roughnessFactor, mix(0.32, 0.07, wxPud2), uWxWet);
            }
            {
              roughnessFactor = mix(roughnessFactor, 0.92, min(1.0, wxMk.r) * 0.6 * (1.0 - uWxWet));
              roughnessFactor = mix(roughnessFactor, 0.06, wxIceK); // ice: glassy
            }`
          );
      };
      const prevCompile = pm.onBeforeCompile;
      pm.onBeforeCompile = (shader, renderer) => {
        prevCompile.call(pm, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `${PITCH_REFLECT_FRAG}
#include <opaque_fragment>`);
      };
      const prevKey = pm.customProgramCacheKey?.bind(pm);
      pm.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|wx10`;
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
    this._applySnow();
  }

  /**
   * ZIMOWA MURAWA (game/winterPitch.js): the whole pitch under snow from the first minute, the lines and the ball
   * orange, the layout's patches of ice drawn where the physics has them. null: the pitch as the weather leaves it.
   */
  setWinterPitch(layout) {
    const U = this.pitchU;
    const ice = layout?.ice || [];
    U.uWxIce.value.forEach((v, i) => {
      const p = ice[i];
      if (p) v.set(p.x, p.z, p.rx, p.rz);
      else v.set(0, 0, 0, 0);
      U.uWxIceA.value[i] = p ? p.a : 0;
    });
    this.winter = Boolean(layout);
    U.uWxFull.value = this.winter ? 1 : 0;
    if (this.winter) this.snowCover = 1;
    else if (this.to !== 'snow') this.snowCover = 0;
    this._applySnow();
    this._apply();
  }

  /**
   * MROŹNA MURAWA (game/winterPitch.js FROST_SURFACE): the whole pitch frozen dead from the first minute (Wisła –
   * Biancocelesti Rzym, March 2003), yellowed, frosted in patches, the lines white. false: the pitch as ever.
   */
  setFrozenPitch(on) {
    this.frozen = Boolean(on);
    this.pitchU.uWxFrost.value = this.frozen ? 1 : 0;
  }

  /** 'clear' | 'rain' | 'snow' | 'mist': straight into a steady weather (kickoff, leaving a match). */
  set(kind) {
    const k = WEATHER_LOOKS[kind] ? kind : 'clear';
    const changed = k !== this.to || this.from !== this.to;
    this.kind = this.from = this.to = k;
    this.p = 1;
    // a steady snowy evening keeps its drifts (rematch); anything else starts from a clean pitch
    // (also clears snow still melting after a Zmienna snowfall)
    if (changed || k !== 'snow') this.snowCover = this.winter ? 1 : k === 'snow' ? SNOW_START : 0;
    this.look = WEATHER_LOOKS[k];
    this._apply();
    this._applySnow();
    return k;
  }

  /**
   * Zmienna: the scene part way (p 0..1) from one weather to another. Particles of the new
   * weather thicken (light rain first), the old ones thin out, fog / clouds / grade / wet pitch
   * follow; settled snow keeps its own pace (it settles while it snows and melts afterwards).
   */
  blend(from, to, p) {
    const f = WEATHER_LOOKS[from] ? from : 'clear';
    const t = WEATHER_LOOKS[to] ? to : 'clear';
    this.p = clamp01(p);
    this.from = this.p >= 1 ? t : f;
    this.to = t;
    this.kind = this.p < 0.5 ? f : t;
    this.look = WEATHER_LOOKS[this.kind];
    this._apply();
  }

  /** Afternoon match on / off (dayLight.js): the day variants of the sky deck, fog and drops. */
  setDay(on) {
    this.day = Boolean(on);
    this._apply();
  }

  /** A look's value for the time of day (its day variant when there is one). */
  _lk(look, key) {
    const d = this.day ? look.day : null;
    return d && d[key] !== undefined ? d[key] : look[key];
  }

  _particleCount(look, k) {
    if (!look.particles || !(k > 0)) return 0;
    const q = this.world.postfx?.quality || 'high';
    let f = QUALITY_SCALE[q] ?? 1;
    if (LOW_END) f = Math.min(f, look.mode === 1 ? 0.3 : 0.42); // phones: snow flakes are soft discs (fill-heavy)
    // the high tactical camera sees the whole field of flakes from 40 m up, where they are specks anyway
    const cam = this.world.cameraController;
    if ((cam?.mode === 'tactical' || cam?.mode === 'top') && !cam.cinematic) f *= LOW_END ? 0.5 : 0.7;
    // ZIMOWA MURAWA: it snowed hard that day
    if (this.winter && look.mode === 1) f *= WINTER_TUNING.SNOWFALL_MULT;
    return Math.min(MAX_INSTANCES, Math.round(look.particles * f * k));
  }

  _applyLayer(layer, look, k) {
    layer.look = look;
    layer.k = k;
    const count = this._particleCount(look, k);
    layer.geo.instanceCount = count;
    layer.mesh.visible = count > 0;
    if (count <= 0) return;
    const U = layer.mat.uniforms;
    U.uMode.value = look.mode;
    U.uFall.value = look.fall;
    U.uWind.value.set(look.wind[0], look.wind[1]);
    U.uStreak.value = look.streak ?? 0.03;
    U.uWidth.value = look.width ?? 0.016;
    U.uFlake.value = look.flake ?? 0.08;
    U.uAlpha.value = this._lk(look, 'alpha') * (0.55 + 0.45 * k); // a drizzle is fewer and fainter drops
    U.uAmb.value = this.day ? look.day?.amb ?? 0.4 : 0.035;
    const gq = this.world.postfx?.quality;
    U.uGlint.value = !LOW_END && !this.day && (gq === 'ultra' || gq === 'high' || gq === 'medium') ? 1 : 0;
    U.uFogK.value = look.fogK;
    U.uColor.value.setRGB(look.color[0], look.color[1], look.color[2]);
  }

  _apply() {
    if (!this._attached) return;
    const A = WEATHER_LOOKS[this.from];
    const Z = WEATHER_LOOKS[this.to];
    const p = this.p;
    const steady = this.from === this.to;
    const s = steady ? 1 : smooth01(p); // fog, clouds, grade, beams
    const inK = steady ? 1 : Math.pow(p, 1.5); // the new weather's particles: light at first, then heavier
    const outK = steady ? 0 : Math.pow(1 - p, 1.3);
    // the pitch gets wet fast and dries slowly
    const wk = steady ? 1 : Z.wet >= A.wet ? smooth01(p / 0.7) : p * p;
    const world = this.world;
    const scene = world.scene;
    const B = this._base;

    // particles (the old weather's field only while a change between two particle weathers runs)
    this._applyLayer(this.layers[0], Z, inK);
    this._applyLayer(this.layers[1], A, steady ? 0 : outK);
    this._snowfall = (this.to === 'snow' ? inK : 0) + (this.from === 'snow' && !steady ? outK : 0);
    this._rainfall = (this.to === 'rain' ? inK : 0) + (this.from === 'rain' && !steady ? outK : 0);

    // overcast (a clear sky borrows the other side's colours while the deck rolls in / breaks up)
    const cover = lerp(A.cloud, Z.cloud, s);
    this.cover = cover;
    this.cloudDome.visible = cover > 0.002;
    this.cloudMat.uniforms.uCover.value = cover;
    if (cover > 0.002) {
      const ca = A.cloud > 0 ? A : Z;
      const cz = Z.cloud > 0 ? Z : A;
      const zen = this.cloudMat.uniforms.uZenith.value;
      zen.setRGB(...this._lk(ca, 'cloudZenith'));
      this._c1.setRGB(...this._lk(cz, 'cloudZenith'));
      zen.lerp(this._c1, s);
      const hor = this.cloudMat.uniforms.uHorizon.value;
      hor.setRGB(...this._lk(ca, 'cloudHorizon'));
      this._c1.setRGB(...this._lk(cz, 'cloudHorizon'));
      hor.lerp(this._c1, s);
    }

    // fog
    if (scene.fog && B) {
      scene.fog.density = lerp(A.fogDensity ?? B.fogDensity, Z.fogDensity ?? B.fogDensity, s);
      const fc = this.day ? this._fogColsDay : this._fogCols;
      scene.fog.color.copy(fc[this.from]).lerp(fc[this.to], s);
      if (world.ultra && !this.day) {
        // A little blue air between the lit pitch and the back rows, fading into the weather fog.
        scene.fog.density = Math.max(scene.fog.density, 0.0055);
        scene.fog.color.lerp(this._c1.setHex(0x385588), 1 - cover);
      }
    }

    // floodlight beams & lamp halos
    const cu = world.stadium?.coneMat?.uniforms?.uOpacity;
    if (cu && B) cu.value = B.cone * lerp(A.cone, Z.cone, s);
    const halo = lerp(A.halo, Z.halo, s);
    for (const sp of this._sprites) sp.fs.baseScale = sp.base * halo;

    // pitch surface
    this.pitchU.uWxWet.value = lerp(A.wet, Z.wet, wk);

    // the minifigs: raindrops on the plastic (klocuchFigure.js); snow follows the pitch (_applySnow)
    KLOCUCH_WEATHER.uKfWet.value = lerp(this.from === 'rain' ? 1 : 0, this.to === 'rain' ? 1 : 0, wk);

    // postfx weather grade
    const wg = world.postfx?.weatherGrade;
    if (wg) {
      const ga = this._lk(A, 'grade');
      const gz = this._lk(Z, 'grade');
      wg.sat = lerp(ga.sat, gz.sat, s);
      wg.tint.set(lerp(ga.tint[0], gz.tint[0], s), lerp(ga.tint[1], gz.tint[1], s), lerp(ga.tint[2], gz.tint[2], s));
      wg.exposure = lerp(ga.exposure, gz.exposure, s);
      wg.bloom = lerp(ga.bloom, gz.bloom, s);
      // light shafts (postfx.js SHAFT_TUNING): the thicker the air (the beams' own measure), the more it shows
      const shaftOf = (look) => Math.min(1, 0.14 + (look.cone - 1) * 0.42);
      wg.shaft = lerp(shaftOf(A), shaftOf(Z), s);
    }

    // how much daylight gets through (a look's day.light: dusk under a low deck), dayLight.js scales its rig
    this.dayDim = lerp(A.day?.light ?? 1, Z.day?.light ?? 1, s);

    // time of day (dayLight.js): the sun and the lamps follow the cloud cover; after the beams and
    // the grade above, which it scales
    world.dayLight?.apply(cover);

    this._active =
      this.layers[0].mesh.visible ||
      this.layers[1].mesh.visible ||
      this.cloudDome.visible ||
      this.snowCover > 0 ||
      KLOCUCH_WEATHER.uKfWet.value > 0;
  }

  /** Everything that follows the settled snow: pitch drifts, snow on the minifigs, orange lines / ball. */
  _applySnow() {
    if (!this._attached) return;
    const c = this.snowCover;
    this.pitchU.uWxSnow.value = c;
    KLOCUCH_WEATHER.uKfSnow.value = c <= SNOW_START ? c * (FIG_SNOW_START / SNOW_START) : Math.min(1, c + FIG_SNOW_START - SNOW_START);
    // orange pitch markings / hi-vis ball once the snow lies (white ones vanish in the drifts)
    const o = smooth01((c - 0.02) / (SNOW_START - 0.02));
    if (this._lineU) this._lineU.value.copy(this._lineWhite).lerp(SNOW_LINE_COLOR, o);
    for (const b of this._ballMats) {
      b.m.color.copy(b.color);
      if (o > 0 && b.color.r + b.color.g + b.color.b > 1.5) b.m.color.lerp(SNOW_BALL_COLOR, o);
    }
    if (c > 0) this._active = true;
  }

  /** Per frame, after the camera moved. realStep: wall-clock dt, step: slow-mo scaled dt. */
  update(realStep, step, camera) {
    if (!this._attached || !this._active || !camera) return;
    this.time += step;

    let cam = null;
    let fwd = null;
    for (const layer of this.layers) {
      if (!layer.mesh.visible) continue;
      const U = layer.mat.uniforms;
      const want = this._particleCount(layer.look, layer.k);
      if (want !== layer.geo.instanceCount) layer.geo.instanceCount = want;
      U.uTime.value = this.time;
      U.uTimeScale.value = realStep > 0 ? Math.min(1, step / realStep) : 1;
      if (!cam) {
        cam = camera.getWorldPosition(this._v);
        fwd = camera.getWorldDirection(this._fwd);
      }
      U.uCamPos.value.copy(cam);
      // wide box: centred ahead of the camera, vertically pinned from the plaza to above the masts
      const hx = fwd.x;
      const hz = fwd.z;
      const hl = Math.hypot(hx, hz) || 1;
      const ahead = layer.look.mode === 2 ? 26 : 30;
      U.uFarCenter.value.set(cam.x + (hx / hl) * ahead, 15, cam.z + (hz / hl) * ahead);
      // near box: around the lens, slightly ahead
      U.uNearCenter.value.set(cam.x + fwd.x * 5, cam.y + fwd.y * 5, cam.z + fwd.z * 5);
      const h = this.world.renderer?.domElement?.height || 720;
      U.uPixelK.value = (2 * Math.tan(THREE.MathUtils.degToRad((camera.fov || 50) * 0.5))) / Math.max(1, h);
    }
    if (this.cloudDome.visible) this.cloudMat.uniforms.uTime.value = this.time;

    // snow slowly settles from the touchlines in while it snows, and melts once it has stopped
    const c0 = this.snowCover;
    if (this._snowfall > 0.001) {
      const rate = c0 < SNOW_START ? 1 / SNOW_DUST_SEC : 1 / SNOW_FULL_SEC;
      this.snowCover = Math.min(1, c0 + this._snowfall * rate * step);
    } else if (c0 > 0) {
      this.snowCover = Math.max(0, c0 - (step * (1 + this._rainfall)) / SNOW_MELT_SEC);
    }
    if (this.snowCover !== c0) {
      this._applySnow();
      if (this.snowCover <= 0) this._apply(); // melted away: maybe nothing left to animate
    }
    KLOCUCH_WEATHER.uKfTime.value = this.time;
  }

  /** Compile the particle / dome programs now (call under a black frame). */
  prewarm(renderer, camera) {
    if (!this._attached || !renderer || !camera) return;
    const vis = this.layers.map((l) => l.mesh.visible);
    const cv = this.cloudDome.visible;
    for (const l of this.layers) l.mesh.visible = true;
    this.cloudDome.visible = true;
    try {
      renderer.compile(this.group, camera, this.world.scene);
    } catch {
      // best effort
    }
    this.layers.forEach((l, i) => {
      l.mesh.visible = vis[i];
    });
    this.cloudDome.visible = cv;
  }

  getStatus() {
    const l0 = this.layers[0];
    const l1 = this.layers[1];
    return {
      kind: this.kind,
      from: this.from,
      to: this.to,
      p: +this.p.toFixed(3),
      particles: l0.mesh.visible ? l0.geo.instanceCount : 0,
      particlesOut: l1.mesh.visible ? l1.geo.instanceCount : 0,
      cloud: this.cloudDome.visible,
      cover: +this.cloudMat.uniforms.uCover.value.toFixed(3),
      fog: this.world.scene.fog?.density,
      wet: +this.pitchU.uWxWet.value.toFixed(3),
      snow: +this.pitchU.uWxSnow.value.toFixed(3),
      figWet: +KLOCUCH_WEATHER.uKfWet.value.toFixed(3),
      figSnow: +KLOCUCH_WEATHER.uKfSnow.value.toFixed(3),
    };
  }

  dispose() {
    this.set('clear');
    this.group.parent?.remove(this.group);
    for (const l of this.layers) {
      l.geo.dispose();
      l.mat.dispose();
    }
    this.cloudDome.geometry.dispose();
    this.cloudMat.dispose();
  }
}
