// LEGO baseplate pitch: the playing surface is a grid of green 32×32-stud baseplates with narrow
// seams and rounded corners; the markings are white 1-stud-wide smooth tiles set into the grid.
//
// Everything is drawn by one shader on the existing flat pitch plane (no extra geometry, same
// draw call count): MeshStandardMaterial + onBeforeCompile, so floodlights, shadows, fog and the
// weather patch (weather.js: wet sheen, puddles, snow) keep working on top of it.
//
//   near   analytic relief trace per pixel: the view ray is marched from the stud-top plane down
//          to the plate through an analytic heightfield (cylinder studs with a rounded top edge),
//          so studs have real silhouettes, sides, bevel highlights and contact AO in close-ups;
//   far    once a stud gets smaller than ~3 px the relief fades into its filtered average (plate
//          colour × mean AO, mip-mapped line mask, anti-aliased seams): no moiré, no shimmer.
//
// Stud grid: 1 stud = 0.25 game units, cell centres on multiples of 0.25, so the touchlines
// (x = ±30, z = ±19), halfway line, boxes and spots fall on stud rows. Plates are 8 × 8 units
// (8 columns along the pitch = mowing stripes in two shades, ±4 % tint per plate).
// Purely visual: physics still sees a flat pitch at Y = 0.
import * as THREE from 'three';
import { BLIND_PITCH } from '../game/constants.js';

export const BRICK_PITCH = Object.freeze({
  stud: 0.25, // game units per stud
  plate: 32, // studs per plate side
  // line-mask texture covers cells [originX, originX + resX) × [originZ, originZ + resZ)
  originX: -136,
  originZ: -88,
  resX: 272,
  resZ: 176,
});

// ŻYWA MURAWA: today's green pitch is not one even green. Mown in a plaid, like a big club's pitch: stripes across
// the pitch (BAND_X wide: 16 between the goal lines, the halfway line on an edge) crossed by stripes along it (BAND_Z:
// 10 between the touchlines), each the light or the dark way, so four greens (LIGHT where both are light, DARK where
// both dark, the two halfway ones between), drawn stud by stud instead of by plate. TURF: broad lighter / darker
// drifts and, close up, studs of a brighter and a darker green in patches; WEAR: the goalmouths, the penalty spots
// and the centre worn to a yellower green (uBpWorn) with a few studs down to the soil. Far off every stud detail fades
// into its average (no shimmer); phones (LOW_END) get no wear.
export const PITCH_TURF = Object.freeze({
  TURF: 0.8,
  WEAR: 0.3,
  BAND_X: 3.75,
  BAND_Z: 3.8,
  LIGHT: 1.14,
  DARK: 0.55,
});

// Reymonta BY DAY: an olive green, nearer real grass than the night's emerald, which looks bluish in the sun
// (stadium.js _applyPitchLook; the training ground keeps the greens of createBrickPitchMaterial)
export const PITCH_DAY = Object.freeze({ a: '#5b8c36', b: '#517e30', worn: '#809a44' });
// ...at night: olive too (the lamps are cool: it reads greener than it is written here)
export const PITCH_NIGHT = Object.freeze({ a: '#58822f', b: '#4e7429', worn: '#7b953c' });
// ...and at night in the rain: a step further toward the olive as it gets wet
export const PITCH_RAIN = Object.freeze({ a: '#6c8a2e', b: '#607b28', worn: '#8b9a40' });

// Marking geometry (same layout the old canvas pitch texture had)
const HALF_X = 30;
const HALF_Z = 19;
const PEN_DEPTH = 10.5;
const PEN_HALF_W = 9.5;
const SIX_DEPTH = 3.8;
const SIX_HALF_W = 5.4;
const PEN_SPOT = 22.5; // from centre (constants.js PENALTY_SPOT_X)
const PEN_ARC_R = 5.2;
const CENTER_R = 5.8;
const CORNER_R = 1.15;

function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

const GOAL_POST_Z = 3.8; // (constants.js GOAL_HALF_WIDTH)
const DASH = 1.0;
const DASH_GAP = 0.75;

/** BLIND FUTBOL's markings (constants.js BLIND_PITCH): the same, as a distance to the nearest stroke. */
function blindMarkingDist(x, z) {
  const B = BLIND_PITCH;
  let d = Infinity;
  const seg = (ax, az, bx, bz) => {
    d = Math.min(d, segDist(x, z, ax, az, bx, bz));
  };
  seg(-HALF_X, -HALF_Z, HALF_X, -HALF_Z);
  seg(-HALF_X, HALF_Z, HALF_X, HALF_Z);
  seg(-HALF_X, -HALF_Z, -HALF_X, HALF_Z);
  seg(HALF_X, -HALF_Z, HALF_X, HALF_Z);
  seg(0, -HALF_Z, 0, HALF_Z);
  d = Math.min(d, Math.abs(Math.hypot(x, z) - B.CENTER_R));
  // the thirds: dashed across the pitch
  for (const tx of [-B.THIRD_X, B.THIRD_X]) {
    for (let a = -HALF_Z + DASH_GAP; a < HALF_Z; a += DASH + DASH_GAP) seg(tx, a, tx, Math.min(HALF_Z, a + DASH));
  }
  for (const side of [-1, 1]) {
    const gx = side * HALF_X;
    // the penalty area: a quarter circle round each post, a straight line between them
    seg(gx - side * B.AREA_R, -GOAL_POST_Z, gx - side * B.AREA_R, GOAL_POST_Z);
    for (const cz of [-GOAL_POST_Z, GOAL_POST_Z]) {
      if ((x - gx) * side <= 0 && (z - cz) * Math.sign(cz) >= 0) d = Math.min(d, Math.abs(Math.hypot(x - gx, z - cz) - B.AREA_R));
    }
    const sx = gx - side * B.GOAL_AREA_DEPTH;
    seg(gx, -B.GOAL_AREA_HALF_WIDTH, sx, -B.GOAL_AREA_HALF_WIDTH);
    seg(gx, B.GOAL_AREA_HALF_WIDTH, sx, B.GOAL_AREA_HALF_WIDTH);
    seg(sx, -B.GOAL_AREA_HALF_WIDTH, sx, B.GOAL_AREA_HALF_WIDTH);
  }
  return Math.min(d, cornerDist(x, z));
}

/** The corner arcs (quarter circles inside the pitch). */
function cornerDist(x, z) {
  let d = Infinity;
  for (const cx of [-HALF_X, HALF_X]) {
    for (const cz of [-HALF_Z, HALF_Z]) {
      const r = Math.hypot(x - cx, z - cz) || 1e-6;
      const projX = cx + ((x - cx) / r) * CORNER_R;
      const projZ = cz + ((z - cz) / r) * CORNER_R;
      if (Math.abs(projX) <= HALF_X && Math.abs(projZ) <= HALF_Z) d = Math.min(d, Math.abs(r - CORNER_R));
    }
  }
  return d;
}

/** Distance (game units) from a point to the nearest pitch marking stroke. */
function markingDist(x, z) {
  let d = Infinity;
  const seg = (ax, az, bx, bz) => {
    d = Math.min(d, segDist(x, z, ax, az, bx, bz));
  };
  // touchlines, goal lines, halfway line
  seg(-HALF_X, -HALF_Z, HALF_X, -HALF_Z);
  seg(-HALF_X, HALF_Z, HALF_X, HALF_Z);
  seg(-HALF_X, -HALF_Z, -HALF_X, HALF_Z);
  seg(HALF_X, -HALF_Z, HALF_X, HALF_Z);
  seg(0, -HALF_Z, 0, HALF_Z);
  // centre circle
  d = Math.min(d, Math.abs(Math.hypot(x, z) - CENTER_R));
  for (const side of [-1, 1]) {
    const gx = side * HALF_X;
    const px = gx - side * PEN_DEPTH;
    seg(gx, -PEN_HALF_W, px, -PEN_HALF_W);
    seg(gx, PEN_HALF_W, px, PEN_HALF_W);
    seg(px, -PEN_HALF_W, px, PEN_HALF_W);
    const sx = gx - side * SIX_DEPTH;
    seg(gx, -SIX_HALF_W, sx, -SIX_HALF_W);
    seg(gx, SIX_HALF_W, sx, SIX_HALF_W);
    seg(sx, -SIX_HALF_W, sx, SIX_HALF_W);
    // penalty arc: the part of the spot circle outside the box
    const spotX = side * PEN_SPOT;
    const r = Math.hypot(x - spotX, z) || 1e-6;
    const projX = spotX + ((x - spotX) / r) * PEN_ARC_R;
    if (side < 0 ? projX > px : projX < px) d = Math.min(d, Math.abs(r - PEN_ARC_R));
  }
  return Math.min(d, cornerDist(x, z));
}

/**
 * One texel per stud. R: 255 = white tile (marking), 0 = green studded plate (mip-mapped for the far
 * look). G: Chebyshev distance in studs to the nearest marking (capped at 255), so pixels well away
 * from the lines skip every mask lookup in the relief trace.
 */
function buildLineMask(maxAnisotropy, blind = false) {
  const { stud, originX, originZ, resX, resZ } = BRICK_PITCH;
  const line = new Uint8Array(resX * resZ);
  const B = BLIND_PITCH;
  const spots = blind
    ? [[0, 0], [-B.SPOT_X, 0], [B.SPOT_X, 0], [-B.SPOT2_X, 0], [B.SPOT2_X, 0]]
    : [[0, 0], [-PEN_SPOT, 0], [PEN_SPOT, 0]];
  const nearest = blind ? blindMarkingDist : markingDist;
  for (let j = 0; j < resZ; j++) {
    const z = (originZ + j) * stud;
    for (let i = 0; i < resX; i++) {
      const x = (originX + i) * stud;
      // a stroke claims every cell whose centre lies within ~half a stud of it: straight lines on
      // stud rows stay exactly 1 stud wide, curves become an unbroken LEGO-mosaic staircase
      let on = nearest(x, z) < stud * 0.55;
      // spots: a plus of 5 tiles
      for (const [sx, sz] of spots) if (Math.hypot(x - sx, z - sz) < stud * 1.05) on = true;
      if (on) line[j * resX + i] = 1;
    }
  }
  // multi-source BFS (8-neighbour) from the marking cells
  const dist = new Uint8Array(resX * resZ).fill(255);
  let queue = [];
  for (let k = 0; k < line.length; k++) if (line[k]) { dist[k] = 0; queue.push(k); }
  for (let d = 1; d < 255 && queue.length; d++) {
    const next = [];
    for (const k of queue) {
      const i = k % resX;
      const j = (k - i) / resX;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= resX || jj >= resZ) continue;
          const kk = jj * resX + ii;
          if (dist[kk] > d) { dist[kk] = d; next.push(kk); }
        }
      }
    }
    queue = next;
  }
  const data = new Uint8Array(resX * resZ * 2);
  for (let k = 0; k < line.length; k++) {
    data[k * 2] = line[k] ? 255 : 0;
    data[k * 2 + 1] = dist[k];
  }
  const tex = new THREE.DataTexture(data, resX, resZ, THREE.RGFormat, THREE.UnsignedByteType);
  tex.unpackAlignment = 2;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const PITCH_PARS = /* glsl */ `
#define BP_LINES 1
uniform sampler2D uBpCells;
uniform vec2 uBpOrigin;
uniform vec2 uBpRes;
uniform float uBpStud;
uniform float uBpDetail;
uniform float uBpFilter;
uniform vec3 uBpGreenA;
uniform vec3 uBpGreenB;
uniform vec3 uBpWhite;
uniform vec3 uBpPool;   // the light on the grass: x = how far it falls off toward the edges, y = level in the middle, z = level at the edges
uniform float uBpMud;   // STARY STADION (oldReymonta.js): 0 = none .. 1 = the churned pitch of March 1979
uniform vec3 uBpMudA;
uniform vec3 uBpMudB;
uniform float uBpScatter; // 1932 (park1932.js): worn bare spots all over the pitch, not only the goalmouths
// ŻYWA MURAWA (today's green pitch, stadium.js _applyPitchLook): see PITCH_TURF
uniform float uBpTurf;  // 0..1: broad lighter / darker drifts and studs of other greens in patches
uniform float uBpWear;  // 0..1: the goalmouths, the penalty spots and the centre worn to a yellower green, a few bare studs
uniform float uBpMow;   // 1: the plaid (PITCH_TURF) instead of the plate-column stripes
uniform vec2 uBpMowBand; // the stripes' widths across / along the pitch
uniform vec2 uBpMowShade; // the green both ways light / both ways dark (times the plate green)
uniform vec3 uBpWorn;
varying vec3 vBpWorld;

#define BP_R 0.3        // stud radius (studs)
#define BP_H 0.21       // stud height (studs)
#define BP_PLATE 32.0   // studs per plate
#define BP_SEAM 0.065   // half width of the seam groove between plates (studs)
#define BP_MAX_STEPS 28

vec2 bpCell(vec2 c) {
  vec2 t = c - uBpOrigin;
  if (t.x < 0.0 || t.y < 0.0 || t.x >= uBpRes.x || t.y >= uBpRes.y) return vec2(0.0, 1.0);
  return texelFetch(uBpCells, ivec2(t), 0).rg;
}
float bpLine(vec2 c) { return bpCell(c).r; }
float bpHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// analytic stud heightfield (stud units): flat-topped cylinder with a rounded top edge of radius b
float bpHeight(vec2 p, float b, bool mask) {
  vec2 c = floor(p + 0.5);
  float r = length(p - c);
  if (r >= BP_R) return 0.0;
  if (mask && bpLine(c) > 0.5) return 0.0;
  float rb = r - (BP_R - b);
  if (rb <= 0.0) return BP_H;
  return BP_H - b + sqrt(max(b * b - rb * rb, 0.0));
}

// rounded-square plate outline: signed distance (< 0 inside), plate id, outward direction
float bpPlate(vec2 u, out vec2 id, out vec2 g) {
  vec2 pu = u + vec2(0.5, 0.5 - 16.0);
  id = floor(pu / BP_PLATE);
  vec2 cp = pu - id * BP_PLATE - 0.5 * BP_PLATE;
  const float rc = 0.7;
  vec2 a = abs(cp) - (0.5 * BP_PLATE - rc);
  float sd = length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - rc;
  vec2 sg = vec2(cp.x < 0.0 ? -1.0 : 1.0, cp.y < 0.0 ? -1.0 : 1.0);
  if (a.x > 0.0 && a.y > 0.0) g = normalize(a) * sg;
  else g = a.x > a.y ? vec2(sg.x, 0.0) : vec2(0.0, sg.y);
  return sd;
}

float bpNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bpHash(i), bpHash(i + vec2(1.0, 0.0)), f.x), mix(bpHash(i + vec2(0.0, 1.0)), bpHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// how churned the pitch is at w (world x, z): the goalmouths and both penalty areas worst, the centre circle,
// a worn strip down the middle, all broken up by noise
float bpMudMask(vec2 w) {
  float ax = abs(w.x);
  float az = abs(w.y);
  float n = bpNoise(w * 0.32) * 0.6 + bpNoise(w * 1.05 + 7.3) * 0.4;
  float box = smoothstep(17.5, 21.0, ax) * (1.0 - smoothstep(8.0, 11.5, az));
  float mouth = 1.0 - smoothstep(3.5, 8.0, length(vec2((30.0 - ax) * 0.85, az * 0.7)));
  float centre = 1.0 - smoothstep(3.0, 8.5, length(w));
  float spine = (1.0 - smoothstep(4.0, 11.0, az)) * 0.42;
  float m = max(max(box * 0.8, mouth), max(centre * 0.7, spine));
  m = max(m, uBpScatter * smoothstep(0.5, 0.78, bpNoise(w * 0.42 + 3.1) * 0.7 + bpNoise(w * 1.3 + 11.7) * 0.3));
  m = m * (0.45 + 1.0 * n) + 0.28 * (n - 0.5);
  float onPitch = (1.0 - smoothstep(30.0, 31.0, ax)) * (1.0 - smoothstep(19.0, 20.0, az));
  return clamp(m, 0.0, 1.0) * onPitch;
}

// a square wave of bands p wide (0, 1, 0, ...) along x; its steps softened over aa (the far look)
float bpBand(float x, float p, float aa) {
  float f = fract(x / (2.0 * p));
  float d = min(abs(f - 0.5), min(f, 1.0 - f)) * 2.0 * p;
  return mix(0.5, step(0.5, f), clamp(d / max(aa, 1e-4), 0.0, 1.0));
}

vec3 bpPlateColor(vec2 id) {
  float h = bpHash(id);
  float h2 = bpHash(id + 17.3);
  // (the plaid: every plate the one green, the pattern drawn stud by stud on top)
  vec3 g = uBpMow > 0.5 ? uBpGreenA : mix(uBpGreenA, uBpGreenB, mod(id.x, 2.0));
  return g * (0.97 + 0.06 * h) * vec3(1.0 + 0.03 * (h2 - 0.5), 1.0, 1.0 - 0.03 * (h2 - 0.5));
}
`;

const PITCH_MAIN = /* glsl */ `
vec3 bpCol;
float bpAO;
float bpLineK; // 1 on a marking tile (the weather patch keeps the snow off the lines)
vec3 bpN;
float bpRoughK;
{
  vec2 u = vBpWorld.xz / uBpStud;
  float fw = max(length(dFdx(u)), length(dFdy(u))); // studs per pixel
  float detail = (1.0 - smoothstep(0.2, 0.4, fw)) * uBpDetail;
  // Fade subpixel bevels before they sparkle on grazing views. Keep the line mask sharp.
  float bpFilter = uBpFilter * smoothstep(0.06, 0.33, fw);
  detail *= 1.0 - 0.46 * bpFilter;

  // --- far / filtered look (also the base the near relief blends from) ---
  vec2 pid; vec2 pg;
  float psd = bpPlate(u, pid, pg);
  float lineF = texture(uBpCells, (u - uBpOrigin + 0.5) / uBpRes).r;
  float seamF = smoothstep(-BP_SEAM - fw, -BP_SEAM + fw, psd);
  bpCol = mix(bpPlateColor(pid), uBpWhite, lineF);
  bpLineK = lineF;
  bpAO = mix(0.9, 0.97, lineF) * (1.0 - 0.5 * seamF);
  bpN = vec3(0.0, 1.0, 0.0);
  bpRoughK = 1.0;
  vec2 bpStudC = floor(u + 0.5); // the stud this pixel shows (near: the one the view ray hit)

  if (detail > 0.002) {
    vec3 rd = normalize(vBpWorld - cameraPosition);
    float dy = min(rd.y, -0.035); // grazing clamp: at most ~6 studs of travel
    vec2 P = u;
    vec2 E = P - rd.xz * (BP_H / -dy); // where the view ray crosses the stud-top plane
    float L = length(E - P);
    float b = clamp(fw * 0.8, 0.045, 0.12); // bevel widens with distance (pre-filtered edge)
    // markings within reach of this ray? (G = distance to the nearest marking, in studs)
    bool mask = bpCell(floor(P + 0.5)).g * 255.0 <= L + 2.0;
    int steps = int(clamp(ceil(L * 6.0) + 3.0, 4.0, float(BP_MAX_STEPS)));
    float fs = float(steps);
    float s0 = 0.0;
    float s1 = 1.0;
    bool hit = false;
    for (int i = 0; i <= BP_MAX_STEPS; i++) {
      if (i > steps) break;
      float s = float(i) / fs;
      if (BP_H * (1.0 - s) <= bpHeight(mix(E, P, s), b, mask)) { hit = true; s1 = s; break; }
      s0 = s;
    }
    if (hit && s1 > 0.0) {
      int nref = fw > 0.07 ? 3 : 5; // small studs need less precision
      for (int k = 0; k < 5; k++) {
        if (k >= nref) break;
        float sm = 0.5 * (s0 + s1);
        if (BP_H * (1.0 - sm) <= bpHeight(mix(E, P, sm), b, mask)) s1 = sm; else s0 = sm;
      }
    }
    vec2 q = hit ? mix(E, P, s1) : P;
    float yq = hit ? BP_H * (1.0 - s1) : 0.0;
    vec2 c = floor(q + 0.5);
    bpStudC = c;
    vec2 o = q - c;
    float r = length(o);
    vec2 dir = r > 1e-4 ? o / r : vec2(0.0);
    float isLine = mask ? bpLine(c) : 0.0;
    vec2 pid2; vec2 pg2;
    float psd2 = bpPlate(q, pid2, pg2);
    vec3 green = bpPlateColor(pid2);

    vec3 dCol = green;
    vec3 dN = vec3(0.0, 1.0, 0.0);
    float dAO = 1.0;
    float dRough = 1.0;
    if (hit && yq > 0.004 && isLine < 0.5) {
      // stud: flat top / rounded rim / side wall
      if (r < BP_R - b) {
        dN = vec3(0.0, 1.0, 0.0);
      } else if (yq > BP_H - b) {
        float rb = r - (BP_R - b);
        float yb = yq - (BP_H - b);
        dN = normalize(vec3(dir.x * rb, yb, dir.y * rb));
      } else {
        dN = vec3(dir.x, 0.0, dir.y);
        dAO = 0.5 + 0.5 * clamp(yq / (BP_H - b), 0.0, 1.0);
      }
    } else {
      // plate surface / white tile: contact AO from the nearest studs around the point
      vec2 sg = vec2(o.x < 0.0 ? -1.0 : 1.0, o.y < 0.0 ? -1.0 : 1.0);
      float ao = 1.0;
      vec2 cs[4];
      cs[0] = c; cs[1] = c + vec2(sg.x, 0.0); cs[2] = c + vec2(0.0, sg.y); cs[3] = c + sg;
      for (int k = 0; k < 4; k++) {
        if (!mask || bpLine(cs[k]) < 0.5) {
          float dd = max(length(q - cs[k]) - BP_R, 0.0);
          ao *= 1.0 - 0.42 * exp(-dd / 0.085);
        }
      }
      dAO = ao;
      if (isLine > 0.5) {
        dCol = uBpWhite;
        dRough = 0.8;
        // tile outline: groove on edges facing green, and every 4 studs along a line (1×4 tiles)
        float eg = 1.0;
        if (bpLine(c - vec2(1.0, 0.0)) < 0.5 || mod(c.x, 4.0) < 0.5) eg = min(eg, o.x + 0.5);
        if (bpLine(c + vec2(1.0, 0.0)) < 0.5 || mod(c.x + 1.0, 4.0) < 0.5) eg = min(eg, 0.5 - o.x);
        if (bpLine(c - vec2(0.0, 1.0)) < 0.5 || mod(c.y, 4.0) < 0.5) eg = min(eg, o.y + 0.5);
        if (bpLine(c + vec2(0.0, 1.0)) < 0.5 || mod(c.y + 1.0, 4.0) < 0.5) eg = min(eg, 0.5 - o.y);
        float groove = 1.0 - smoothstep(0.025, 0.025 + fw * 1.2, eg);
        dAO *= 1.0 - 0.5 * groove;
      }
      // seam between plates + a light-catching rounded plate rim along it
      float seam = smoothstep(-BP_SEAM - fw * 0.75, -BP_SEAM + fw * 0.75, psd2);
      float rim = smoothstep(-0.24, -BP_SEAM, psd2) * (1.0 - seam);
      dN = normalize(dN + vec3(pg2.x, 0.0, pg2.y) * 0.7 * rim);
      dAO *= 1.0 - 0.72 * seam;
    }
    bpCol = mix(bpCol, dCol, detail);
    bpLineK = mix(bpLineK, isLine, detail);
    bpAO = mix(bpAO, dAO, detail);
    bpN = normalize(mix(bpN, dN, detail * (1.0 - 0.65 * bpFilter)));
    bpRoughK = mix(1.0, dRough, detail) + 0.12 * detail * bpFilter;
  }
  if (uBpTurf > 0.001) {
    // ŻYWA MURAWA: whole studs again (near), their filtered average far off, so nothing shimmers
    vec2 sc = bpStudC;
    vec2 w = mix(vBpWorld.xz, sc * uBpStud, detail);
    vec2 pw = w; // pattern sample: the stud's centre near, the pixel far
    float aa = fw * uBpStud * 1.5 + 0.02;
    vec3 grass = bpCol;
    if (uBpMow > 0.5) {
      // the plaid: a light / dark stripe across the pitch times one along it (0, 1 or 2 dark ways)
      float dk = bpBand(pw.x, uBpMowBand.x, aa) + bpBand(pw.y + 19.0, uBpMowBand.y, aa);
      grass *= mix(uBpMowShade.x, uBpMowShade.y, dk * 0.5);
    }
    // broad drifts, lighter and darker (the turf is never one even green) ...
    float drift = bpNoise(w * 0.075 + 3.0) * 0.65 + bpNoise(w * 0.21 + 8.0) * 0.35 - 0.5;
    grass *= 1.0 + 0.11 * drift * uBpTurf;
    // ... and studs of a brighter and a darker green, in patches
    float t = bpNoise(sc * 0.21 + 5.1) * 0.62 + bpHash(sc * 1.7 + 2.3) * 0.38;
    float light = step(0.75, t);
    float dark = 1.0 - step(0.25, t);
    vec3 studK = mix(vec3(1.0), vec3(1.16, 1.2, 1.04), light) * mix(1.0, 0.8, dark);
    grass *= mix(vec3(1.0), studK, detail * uBpTurf);
    if (uBpWear > 0.001) {
      // worn where the play is: a yellower green, a few studs worn down to the soil
      float m = bpMudMask(w) * uBpWear;
      float studWorn = step(0.5, m + (bpNoise(sc * 0.23 + 1.7) - 0.5) * 0.5 + (bpHash(sc * 1.31 + 6.2) - 0.5) * 0.25);
      float bare = studWorn * step(0.86, m + bpHash(sc * 2.11 + 0.4) * 0.3);
      vec3 worn = mix(uBpWorn * (0.94 + 0.12 * bpHash(sc + 3.3)), uBpMudB, bare);
      grass = mix(mix(grass, uBpWorn, m * 0.6), mix(grass, worn, studWorn), detail);
    }
    bpCol = mix(grass, bpCol, bpLineK);
  }
  if (uBpMud > 0.001) {
    // mud: whole studs of brown among the green (a stud is mud when its hash falls under the mask), far off
    // the mask's share; the markings go a dirty grey-brown where it is muddy
    float m = bpMudMask(vBpWorld.xz) * uBpMud;
    vec2 sc = floor(u + 0.5);
    // patches, not speckles: a coarse noise moves the threshold, a little hash frays the edges stud by stud
    float studMud = step(0.5, m + (bpNoise(sc * 0.19) - 0.5) * 0.6 + (bpHash(sc * 1.37 + 4.1) - 0.5) * 0.16);
    float k = mix(m, studMud, detail);
    vec3 mudC = mix(uBpMudA, uBpMudB, bpHash(sc + 9.7) * detail + 0.5 * (1.0 - detail));
    vec3 dirtyLine = mix(uBpWhite, uBpMudB * 1.6, 0.55);
    vec3 grass = mix(bpCol, mudC, k);
    bpCol = mix(grass, mix(uBpWhite, dirtyLine, smoothstep(0.15, 0.7, m)), bpLineK);
  }
}
// the lamps are aimed at the play: the touchlines and the corners stand in less light, so the figures and the
// boards come forward (dayLight.js drives it)
if (uBpPool.x > 0.001) {
  vec2 bpE = abs(vBpWorld.xz) / vec2(33.0, 21.5);
  float bpOut = smoothstep(0.3, 1.02, length(bpE * bpE));
  bpCol *= mix(1.0, mix(uBpPool.y, uBpPool.z, bpOut), uBpPool.x) * mix(1.0, 1.12, bpLineK * bpOut);
}
diffuseColor.rgb *= bpCol;
`;

/**
 * Shared material for the pitch overlay and the goal-pocket floors.
 * setLayout(blind): BLIND FUTBOL's lines instead of the usual ones (its mask is built the first time).
 * @returns {{ material: THREE.MeshStandardMaterial, texture: THREE.DataTexture, uniforms: object,
 *   setLayout: (blind: boolean) => void, disposeLayouts: () => void }}
 */
export function createBrickPitchMaterial({ maxAnisotropy = 8 } = {}) {
  const texture = buildLineMask(maxAnisotropy);
  const B = BRICK_PITCH;
  const uniforms = {
    uBpCells: { value: texture },
    uBpOrigin: { value: new THREE.Vector2(B.originX, B.originZ) },
    uBpRes: { value: new THREE.Vector2(B.resX, B.resZ) },
    uBpStud: { value: B.stud },
    uBpDetail: { value: 1 },
    uBpFilter: { value: 0 },
    // two mowing-stripe greens (plate columns) + tile white; THREE.Color converts sRGB -> linear
    uBpGreenA: { value: new THREE.Color('#1f833b') },
    uBpGreenB: { value: new THREE.Color('#1a7535') },
    uBpWhite: { value: new THREE.Color('#eef2f4') },
    uBpPool: { value: new THREE.Vector3(0, 1, 1) },
    uBpMud: { value: 0 },
    uBpMudA: { value: new THREE.Color('#5b4c3b') },
    uBpMudB: { value: new THREE.Color('#7a6850') },
    uBpScatter: { value: 0 },
    // ŻYWA MURAWA (set per venue by stadium.js _applyPitchLook)
    uBpTurf: { value: 0 },
    uBpWear: { value: 0 },
    uBpMow: { value: 0 },
    uBpMowBand: { value: new THREE.Vector2(PITCH_TURF.BAND_X, PITCH_TURF.BAND_Z) },
    uBpMowShade: { value: new THREE.Vector2(PITCH_TURF.LIGHT, PITCH_TURF.DARK) },
    uBpWorn: { value: new THREE.Color('#4a8a35') },
  };
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.name = 'BrickBaseplatePitch';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBpWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBpWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    // keep every #include the weather patch (weather.js) hooks into intact
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PITCH_PARS}`)
      .replace('#include <map_fragment>', `${PITCH_MAIN}\n#include <map_fragment>`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= bpAO;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= bpRoughK;')
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(bpN, 0.0)).xyz);'
      )
      .replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\nreflectedLight.directSpecular *= bpAO;\nreflectedLight.indirectSpecular *= bpAO;'
      );
  };
  material.customProgramCacheKey = () => 'brickPitch4';
  let blindTexture = null;
  const setLayout = (blind) => {
    if (blind && !blindTexture) blindTexture = buildLineMask(maxAnisotropy, true);
    uniforms.uBpCells.value = blind ? blindTexture : texture;
  };
  const disposeLayouts = () => blindTexture?.dispose();
  return { material, texture, uniforms, setLayout, disposeLayouts };
}
