// ŚWIĄTECZNA SCENA, its score: the shots, the flares and every rocket, all of it as plain numbers. The picture
// (xmasFilm.js, xmasPyro.js) and the soundtrack (scripts/build_xmas_music.mjs) are both made from this file, so a
// bang in the mp3 is the burst on the screen. No three.js here.
//
// The scene follows "Wiślacka Wigilia 2016" (the club's film, from 0:22): Reymonta 22 in the dark, red flares
// along every stand, a figure on the centre circle, the blaze in the stand behind the goal, then the
// fireworks. The film's cuts are kept in their order and set to the bars of "Cicha noc" (a bar = 3 s).
//
// World: the pitch x ±30, z ±19; stand A north (z < 0), E south, C (Młyn) east, G west; a metre is a metre.

export const BAR = 3; // seconds
export const FILM_END = 47.5;

/** [id, from, to] in seconds. The comments: the same shot in the club's film. */
export const SHOTS = Object.freeze(
  [
    ['naroznik', 0, 3], // 0:22 from over the corner: the two stands in flares, the lads on the pitch
    ['druzyny', 3, 6], // 0:24 the centre circle (there: a man with a flare; here: Wisła's three teams)
    ['zdaleka', 6, 9], // 0:26 from far outside, the bowl glowing
    ['gwiazda', 9, 12], // 0:28 from the pitch: the blaze in the end stand (ours is a White Star of flares)
    ['trybuna', 12, 15], // 0:30 along the long stand, people in front of it
    ['zgory', 15, 18], // 0:33 from over the end: the whole U of lights
    ['mlyn', 18, 21], // 0:35 the end stand from afar, through the smoke
    ['niebo', 21, 24], // 0:37 the first fireworks
    ['trybuna2', 24, 25.5], // 0:39 the long stand again
    ['ludzie', 25.5, 27], // 0:45 people in the dark on the pitch, looking up
    ['maszty', 27, 30], // 0:50 the V of comets behind the floodlight masts
    ['zloto', 30, 33], // 0:52 gold columns and the big bursts
    ['fontanny', 33, 36], // 0:55 the flare columns on the pitch, the people
    ['zyczenia', 36, FILM_END], // 0:57 the wishes: here stars in the sky
  ].map(([id, from, to]) => Object.freeze({ id, from, to }))
);

export const shotAt = (t) => SHOTS.find((s) => t < s.to) || SHOTS[SHOTS.length - 1];

/** A small seeded generator: the same show every time. */
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------------------------------------
// The flares
// ------------------------------------------------------------------------------------------------
const clothY = 2.05; // a flare held up over the row it stands on
/** The star of flares in the Młyn: its middle (row, z) and size in metres along the slope. */
export const STAR = Object.freeze({ ROW: 5.1, R: 8.8, IN: 0.42, STEP: 1.12, ROW_LEN: 2.21 });
const mlyn = (row) => ({ x: 37.05 + row * 1.76, y: 1.65 + row * 1.34 });
const gRow = (row) => ({ x: -37.05 - row * 1.76, y: 1.63 + row * 1.315 });

/** The outline of a five-armed star (point up), n points a side of each arm: [[u right, v up], …]. */
export function starOutline(R, inner, step) {
  const pts = [];
  const v = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? R * inner : R;
    v.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = 0; i < 10; i++) {
    const [a, b] = [v[i], v[(i + 1) % 10]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return pts;
}

/**
 * Every flare in the stands: { x, y, z (the flame), yaw (who holds it looks at the pitch), at (lit, s), star }.
 * They catch from the Młyn round both long stands in the first seconds.
 */
export function flares({ low = false } = {}) {
  const r = seeded(1906);
  const out = [];
  const j = (k) => (r() - 0.5) * k;
  const add = (x, y, z, yaw, extra = {}) => {
    const far = (46 - x) / 92; // 0 at the Młyn .. 1 at stand G
    out.push({ x: x + j(0.3), y: y + clothY + j(0.25), z: z + j(0.3), yaw, at: 0.15 + far * 1.5 + r() * 0.5, star: false, size: 0.85 + r() * 0.35, ...extra });
  };
  const line = (from, to, step, fn) => {
    for (let a = from; a <= to; a += step) fn(a + j(step * 0.55));
  };
  for (const s of [-1, 1]) {
    const yaw = s < 0 ? 0 : Math.PI;
    line(-30, 30, 2.35, (x) => add(x, 1.28, s * 25.15, yaw)); // along the fence
    line(-28, 28, 7.5, (x) => add(x, 1.28 + 0.835 * 3, s * (25.15 + 1.715 * 3), yaw)); // a few higher up
    line(-29.5, 29.5, 1.95, (x) => add(x, 9.95, s * 34.05, yaw)); // the front of the upper tier
    line(-26, 26, 9, (x) => add(x, 9.95 + 1.274 * 3, s * (34.05 + 1.716 * 3), yaw));
  }
  line(-21.5, 21.5, 2.2, (z) => add(mlyn(0).x, mlyn(0).y, z, -Math.PI / 2));
  line(-21, 21, 3.1, (z) => add(mlyn(10).x, mlyn(10).y, z, -Math.PI / 2));
  line(-21.5, 21.5, 2.3, (z) => add(gRow(0).x, gRow(0).y, z, Math.PI / 2));
  line(-21, 21, 3.4, (z) => add(gRow(10).x, gRow(10).y, z, Math.PI / 2));
  // the White Star
  const S = STAR;
  const star = [...starOutline(S.R, S.IN, S.STEP), ...starOutline(S.R * 0.55, S.IN, S.STEP * 1.5), [0, 0]];
  star.forEach(([u, v]) => {
    const p = mlyn(S.ROW + v / S.ROW_LEN);
    out.push({ x: p.x, y: p.y + clothY, z: u, yaw: -Math.PI / 2, at: 0.1 + r() * 0.8, star: true, size: 1.1 });
  });
  return low ? out.filter((f, i) => f.star || i % 5 !== 0) : out;
}

/** The people on the pitch: dark figures along the long stand (shot 'trybuna'), their backs to the lens. */
export function watchers() {
  const r = seeded(22);
  const out = [];
  for (let x = -23; x <= 19; x += 0.95) if (r() < 0.62) out.push({ x: x + (r() - 0.5) * 0.6, y: 0, z: 16.6 + (r() - 0.5) * 2.4, yaw: (r() - 0.5) * 1.1 });
  return out;
}

// ------------------------------------------------------------------------------------------------
// The fireworks
// ------------------------------------------------------------------------------------------------
export const PAL = Object.freeze({
  red: [1, 0.09, 0.07],
  white: [1, 0.95, 0.88],
  blue: [0.16, 0.36, 1],
  gold: [1, 0.62, 0.2],
  green: [0.3, 1, 0.45],
  pink: [1, 0.35, 0.45],
});

const B = (t, x, y, z, kind, colors, size = 1) => Object.freeze({ t, x, y, z, kind, colors, size });

/**
 * The bursts: t (it opens), where, kind ('peony' | 'willow' | 'ring' | 'crackle'), the colours, size.
 */
export const BURSTS = Object.freeze([
  // over the bowl, seen from outside: small and far
  B(6.9, 40, 48, 6, 'crackle', ['gold', 'red'], 0.45),
  B(8.0, 34, 52, -7, 'peony', ['red'], 0.4),
  // 'niebo': the lens is up among them
  B(21.0, 34, 64, 6, 'peony', ['red', 'pink'], 1.25),
  B(21.45, 52, 72, 22, 'willow', ['gold'], 1.1),
  B(22.1, 60, 78, -20, 'crackle', ['gold', 'white'], 1.0),
  B(22.55, 40, 58, -14, 'peony', ['white'], 1.05),
  B(22.95, 30, 66, 10, 'peony', ['white', 'red'], 1.35),
  B(23.5, 48, 56, 24, 'ring', ['blue', 'white'], 1.0),
  // 'ludzie': one, high and to the right
  B(25.7, 34, 44, 20, 'crackle', ['gold'], 0.7),
  B(26.4, 44, 38, 26, 'willow', ['gold'], 0.6),
  // 'maszty': the climax of the carol: three crowns over the V
  B(27.15, 0, 72, 4, 'peony', ['red', 'white'], 1.15),
  B(27.9, -17, 64, 2, 'peony', ['green', 'white'], 1.0),
  B(28.35, 18, 70, 6, 'crackle', ['white', 'red'], 1.15),
  B(28.95, -4, 60, 8, 'ring', ['blue', 'white'], 0.9),
  B(29.4, 26, 60, 4, 'peony', ['red'], 0.95),
  // 'zloto'
  B(30.0, 6, 42, 34, 'peony', ['white', 'gold'], 1.2),
  B(30.6, -18, 40, 38, 'willow', ['gold'], 1.25),
  B(31.2, 24, 48, 40, 'crackle', ['gold', 'red'], 1.25),
  B(31.75, -4, 52, 36, 'willow', ['gold'], 1.45),
  B(32.3, 14, 40, 32, 'peony', ['red', 'white'], 1.2),
  B(32.65, -24, 50, 40, 'crackle', ['gold', 'white'], 1.2),
  // 'fontanny'
  B(33.5, 56, 40, -16, 'willow', ['gold'], 0.9),
  B(34.5, 60, 44, 14, 'crackle', ['green', 'white'], 0.8),
  B(35.2, 62, 48, -4, 'peony', ['red', 'white'], 1.0),
  // 'zyczenia': the last one: its sparks become the letters (SKY.AT)
  B(36.1, 92, 57, 0, 'peony', ['white', 'gold'], 2.1),
  // ...and quiet ones low on both sides under them
  B(41.2, 84, 34, -52, 'peony', ['red', 'white'], 0.8),
  B(42.4, 84, 32, 54, 'peony', ['white', 'blue'], 0.8),
  B(43.7, 90, 36, -44, 'willow', ['gold'], 0.7),
  B(44.6, 90, 34, 46, 'willow', ['gold'], 0.7),
]);

const C = (t, x, y, z, vx, vy, vz, dur, color = 'gold', w = 1) => Object.freeze({ t, x, y, z, vx, vy, vz, dur, color, w });
/** The comets: thick tails of sparks going up: t (launch), from where, the velocity, how long, colour, width. */
export const COMETS = Object.freeze([
  // the V over the masts (the climax), twice
  C(27.0, -2, 4, 2, -13, 56, 0, 1.7),
  C(27.0, 2, 4, 2, 13, 56, 0, 1.7),
  C(28.3, -2, 4, 2, -20, 54, 0, 1.6, 'gold', 0.9),
  C(28.3, 2, 4, 2, 20, 54, 0, 1.6, 'gold', 0.9),
  // the gold columns
  C(30.0, -15, 2, 22, -2.5, 40, 6, 1.9, 'gold', 1.7),
  C(30.15, 16, 2, 22, 2.5, 41, 6, 1.9, 'gold', 1.7),
  C(30.9, -11, 2, 23, -4.5, 38, 6, 1.7, 'gold', 1.3),
  C(31.5, 13, 2, 22, 1.5, 43, 6, 1.9, 'gold', 1.8),
  C(31.65, -17, 2, 22, -1.5, 42, 6, 1.9, 'gold', 1.8),
  // up to the last burst
  C(34.75, 60, 24, 0, 24, 30, 0, 1.35, 'white', 1.2),
]);

/** The fountains on the pitch ('fontanny'): red flare columns, sparks and smoke: { x, z, from, to, color }. */
export const FOUNTAINS = Object.freeze([
  { x: 13, z: -8.5, from: 32.8, to: 47, color: 'red' },
  { x: 13, z: 8.5, from: 33.3, to: 47, color: 'red' },
  { x: 20, z: -15, from: 33.0, to: 47, color: 'gold' },
  { x: 20, z: 15, from: 33.0, to: 47, color: 'gold' },
]);

/**
 * The Smoczyca (scene/dragon.js, the intro's brick dragon, here in a Santa hat): she comes out of the fireworks at
 * the carol's climax ('maszty'), roars and flies over the masts past the lens. PATH: x, y, z at even times.
 */
export const DRAGON_FLIGHT = Object.freeze({
  FROM: 27.0,
  TO: 30.0,
  ROAR: 27.9,
  FIRE: [28.15, 29.5],
  BEAT: 0.95, // seconds a wing beat
  PATH: Object.freeze([[42, 45, -12], [21, 51, -27], [4, 51.5, -40], [-11, 49.5, -52], [-29, 48, -66]]),
});

/** Where she is at `t`, into `out` ([x, y, z]): a smooth curve through the PATH's points. */
export function dragonAt(t, out = [0, 0, 0]) {
  const { FROM, TO, PATH } = DRAGON_FLIGHT;
  const n = PATH.length - 1;
  const u = ((t - FROM) / (TO - FROM)) * n;
  const i = Math.min(n - 1, Math.max(0, Math.floor(u)));
  const k = u - i;
  const p = (j) => (j < 0 ? PATH[0].map((v, a) => 2 * v - PATH[1][a]) : j > n ? PATH[n].map((v, a) => 2 * v - PATH[n - 1][a]) : PATH[j]);
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  for (let q = 0; q < 3; q++) {
    out[q] = 0.5 * (2 * b[q] + (c[q] - a[q]) * k + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * k * k + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * k * k * k);
  }
  return out;
}

/** The stars of the wishes: the burst they fly out of, when they have gathered, the plane they stand in. */
export const SKY = Object.freeze({ AT: 36.1, GATHER: 38.9, X: 92, Y: 57, WIDTH: 92 });

/** How brightly a burst lights the ground at `t`. */
export const burstLight = (b, t) => {
  const a = t - b.t;
  return a < 0 || a > 2.2 ? 0 : b.size * b.size * (a < 0.05 ? a / 0.05 : Math.exp(-(a - 0.05) * 2.6));
};
