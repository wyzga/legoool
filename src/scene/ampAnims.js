/*
 * AMP FUTBOL animations (played by scene/ampFutbol.js `frame()`): the run on crutches, four ways of
 * shooting and four one-handed saves.
 *
 * A clip: { role, duration, sample(t) -> frame, contact?, hit?: 'boot'|'glove', speed? }.
 * A frame: { p: applyKlocuchPose channels, h: hip height, g: 0..1 how much the standing sole is locked to
 * the grass instead, pitch / roll / yaw: the whole body about the hips, x / z: its shift, tips: where the
 * crutch tips are }. Unscaled figure units; +Z = forward, +X = the figure's left.
 * Written for a missing RIGHT leg / RIGHT arm: the player kicks with the left, the keeper saves with the
 * left (ampFutbol mirrors them for the other side).
 */

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => {
  const u = clamp01(v);
  return u * u * (3 - 2 * u);
};
const lerp = (a, b, w) => a + (b - a) * w;

/** Monotone cubic through (xs, ys): no overshoot between keys, still where the keys turn. */
function curve(xs, ys, x) {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0;
  while (x > xs[i + 1]) i++;
  const slope = (k) => (ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]);
  const tangent = (k) => {
    if (k === 0 || k === n - 1) return 0;
    const a = slope(k - 1);
    const b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = xs[i + 1] - xs[i];
  const u = (x - xs[i]) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    ys[i] * (2 * u3 - 3 * u2 + 1) + tangent(i) * h * (u3 - 2 * u2 + u) + ys[i + 1] * (-2 * u3 + 3 * u2) + tangent(i + 1) * h * (u3 - u2)
  );
}

const BODY = ['h', 'g', 'pitch', 'roll', 'yaw', 'x', 'z'];
const TIPS = ['tLx', 'tLy', 'tLz', 'tRx', 'tRy', 'tRz'];

/** Keys [[time, {channels}], ...]; a channel a key leaves out is the clip's `base` value (or 0). */
function keyed({ role, duration, base, keys, contact, hit }) {
  const full = keys.map(([t, k]) => [t, { ...base, ...k }]);
  const names = [...new Set(full.flatMap(([, k]) => Object.keys(k)))];
  const times = full.map(([t]) => t);
  const columns = names.map((name) => full.map(([, k]) => k[name] ?? 0));
  const sample = (t) => {
    const f = { p: {} };
    const tips = {};
    names.forEach((name, i) => {
      const v = curve(times, columns[i], t);
      if (BODY.includes(name)) f[name] = v;
      else if (TIPS.includes(name)) tips[name] = v;
      else f.p[name] = v;
    });
    if (role === 'player') f.tips = { L: [tips.tLx, tips.tLy, tips.tLz], R: [tips.tRx, tips.tRy, tips.tRz] };
    return f;
  };
  return { role, duration, sample, contact, hit };
}

// ---------------------------------------------------------------------------------------------
// The run: the crutches plant ahead, the body swings through between them and the leg lands in front;
// the leg then carries it while the crutches come forward again. Planted tips and sole do not slide
// when the figure moves at `speed`.
// ---------------------------------------------------------------------------------------------
const RUN = { period: 0.72, stride: 1.3, crutch: 0.55, plantZ: 0.55, landZ: 0.36, wide: 0.66, leg: 0.6 };

function runSample(t) {
  const u = (((t / RUN.period) % 1) + 1) % 1;
  const C = RUN.crutch;
  const liftZ = RUN.plantZ - RUN.stride * C; // where the tips leave the grass
  const toeZ = RUN.landZ - RUN.stride * (1 - C); // where the sole leaves the grass
  const landA = -Math.asin(RUN.landZ / RUN.leg);
  const offA = -Math.asin(toeZ / RUN.leg);
  const lean = 0.3 + 0.07 * Math.cos(2 * Math.PI * u);
  let tipZ;
  let tipY = 0;
  let legL;
  let kneeL;
  let footL;
  let h;
  let g;
  if (u < C) {
    // on the crutches: the leg swings through, clear of the grass
    const w = u / C;
    tipZ = RUN.plantZ - RUN.stride * u;
    legL = curve([0, 0.3, 1], [offA, 0.66, landA], w);
    kneeL = curve([0, 0.35, 0.75, 1], [0.12, 1.25, 0.55, 0.1], w);
    footL = curve([0, 0.4, 1], [-offA - 0.12, 0.3, -landA - 0.1], w);
    h = lerp(0.57, 0.54, w) + 0.17 * Math.sin(Math.PI * w);
    g = Math.max(1 - smooth(w / 0.14), smooth((w - 0.86) / 0.14));
  } else {
    // on the leg: the crutches travel forward
    const w = (u - C) / (1 - C);
    tipZ = lerp(liftZ, RUN.plantZ, smooth(w));
    tipY = 0.2 * Math.sin(Math.PI * w);
    legL = -Math.asin((RUN.landZ - RUN.stride * (u - C)) / RUN.leg);
    kneeL = 0.1 + 0.2 * Math.sin(Math.PI * w);
    footL = -legL - kneeL;
    h = 0.6;
    g = 1;
  }
  return {
    p: { legL, kneeL, footL, legZL: -0.08, legR: 0.35 - 0.35 * legL, lean, nod: -0.75 * lean, twist: 0.05 * Math.sin(2 * Math.PI * u) },
    h,
    g,
    tips: { L: [RUN.wide, tipY, tipZ], R: [-RUN.wide, tipY, tipZ] },
  };
}

// ---------------------------------------------------------------------------------------------
// Shots. The crutches never touch the ball: they carry the body while the one leg strikes.
// ---------------------------------------------------------------------------------------------
const STANCE = { h: 0.66, g: 0, lean: 0.07, tLx: 0.72, tLz: 0.26, tRx: -0.72, tRz: 0.26 };
const down = { g: 1 };
const shot = (duration, contact, keys) => keyed({ role: 'player', duration, contact, hit: 'boot', base: STANCE, keys });

/** Laces, full power. */
const drive = shot(1.6, 0.68, [
  [0, down],
  [0.4, { h: 0.75, legL: 0.95, kneeL: 1.55, footL: 0.5, lean: 0.24, twist: -0.22, nod: 0.25, z: -0.06 }],
  [0.68, { h: 0.75, legL: -0.62, kneeL: 0.12, footL: 0.6, lean: -0.02, twist: 0.06, nod: 0.32, z: 0.08 }],
  [0.94, { h: 0.86, legL: -1.6, kneeL: 0.1, footL: 0.3, lean: -0.26, twist: 0.24, nod: 0.05, z: 0.17 }],
  [1.6, down],
]);

/** Inside of the boot, round the wall: the hips open, the leg comes across the body. */
const curl = shot(1.6, 0.68, [
  [0, down],
  [0.4, { h: 0.75, legL: 0.6, kneeL: 1.05, legZL: 0.6, hipYaw: 0.42, twist: 0.1, lean: 0.16, nod: 0.25 }],
  [0.68, { h: 0.74, legL: -0.68, kneeL: 0.22, footL: 0.2, legZL: 0.04, hipYaw: 0.05, lean: 0, bend: 0.1, nod: 0.3 }],
  [0.96, { h: 0.82, legL: -1.2, kneeL: 0.3, legZL: -0.6, hipYaw: -0.5, yaw: -0.22, twist: -0.1, lean: -0.1, bend: 0.14 }],
  [1.6, down],
]);

/** Side volley: the body tips away onto one crutch, the leg comes round at hip height. */
const onRight = { tRx: -1.05, tRz: 0.15, tLx: 0.98, tLy: 0.55, tLz: 0.2 };
const volley = shot(1.7, 0.76, [
  [0, down],
  [0.36, { h: 0.76, roll: 0.22, legZL: 0.55, legL: 0.5, kneeL: 1.1, tRx: -0.95, tLx: 0.85, tLy: 0.2 }],
  [0.58, { h: 0.86, roll: 0.55, legZL: 1.2, legL: 0.55, kneeL: 1.55, yaw: 0.35, nod: 0.1, ...onRight }],
  [0.76, { h: 0.9, roll: 0.64, legZL: 1.3, legL: -0.62, kneeL: 0.18, footL: 0.55, yaw: -0.08, nod: 0.2, ...onRight }],
  [1.02, { h: 0.86, roll: 0.48, legZL: 0.85, legL: -1.3, kneeL: 0.3, yaw: -0.48, lean: 0.12, ...onRight }],
  [1.7, down],
]);

/** The overhead kick on crutches: the body lies back over them, the leg goes up and over. */
const behind = { tLz: -0.72, tRz: -0.72, tLx: 0.78, tRx: -0.78 };
const bicycle = shot(2.1, 0.9, [
  [0, down],
  [0.32, { g: 1, lean: 0.28, kneeL: 0.55, legL: -0.28, footL: -0.27 }],
  [0.6, { h: 0.95, pitch: -0.62, legL: -0.95, kneeL: 0.8, nod: 0.2, tLz: -0.3, tRz: -0.3, tLy: 0.12, tRy: 0.12 }],
  [0.9, { h: 1.2, pitch: -1.34, legL: -2.15, kneeL: 0.14, footL: 0.55, nod: 0.5, z: -0.1, ...behind }],
  [1.16, { h: 1.12, pitch: -1.46, legL: -2.45, kneeL: 0.45, nod: 0.6, z: -0.12, ...behind }],
  [1.6, { h: 0.78, pitch: -0.5, legL: -0.9, kneeL: 0.6, nod: 0.25, tLz: -0.3, tRz: -0.3 }],
  [2.1, down],
]);

// ---------------------------------------------------------------------------------------------
// Saves, with the one arm (the left one here; the right ends above the elbow).
// ---------------------------------------------------------------------------------------------
const READY = {
  g: 0, h: 0.56, legL: -0.28, legR: -0.28, kneeL: 0.55, kneeR: 0.55, footL: -0.27, footR: -0.27,
  legZL: 0.22, legZR: -0.22, lean: 0.22, nod: -0.2, armL: -0.55, sprL: 0.62, armR: -0.45, sprR: -0.45,
};
const CROUCH = { g: 1, legL: -0.55, legR: -0.55, kneeL: 1.1, kneeR: 1.1, footL: -0.55, footR: -0.55, lean: 0.34, legZL: 0.3, legZR: -0.3 };
const set = { g: 1 };
const save = (duration, contact, keys) => keyed({ role: 'keeper', duration, contact, hit: 'glove', base: READY, keys });

/** Full stretch to the side of the arm. */
const flying = { legL: 0, legR: -0.2, footL: 0.5, footR: 0.5, lean: 0, nod: 0 };
const far = save(1.45, 0.64, [
  [0, set],
  [0.24, { ...CROUCH, sprL: 0.85 }],
  [0.44, { ...flying, h: 0.86, x: 0.4, roll: -0.7, sprL: 2.2, armL: -0.35, sprR: -1.0, legZL: 0.1, legZR: -0.5, kneeL: 0.2, kneeR: 0.75 }],
  [0.64, { ...flying, h: 1.02, x: 0.95, roll: -1.22, sprL: 2.72, armL: -0.42, sprR: -0.55, legZL: 0.14, legZR: -0.36, kneeL: 0.1, kneeR: 0.55, head: 0.2 }],
  [0.98, { ...flying, h: 0.45, x: 1.4, roll: -1.55, sprL: 2.8, armL: -0.95, sprR: -0.4, legL: -0.3, legR: -0.5, kneeL: 0.45, kneeR: 0.75 }],
  [1.45, { ...flying, h: 0.4, x: 1.48, roll: -1.57, sprL: 2.75, armL: -0.95, sprR: -0.4, legL: -0.35, legR: -0.55, kneeL: 0.55, kneeR: 0.8 }],
]);

/** To the side of the missing arm: the good one reaches across, over the head. */
const across = save(1.5, 0.68, [
  [0, set],
  [0.24, { ...CROUCH, sprL: 1.0 }],
  [0.46, { ...flying, h: 0.84, x: -0.35, roll: 0.7, sprL: 2.6, armL: -0.85, sprR: -0.85, legZL: 0.5, kneeL: 0.75, kneeR: 0.2 }],
  [0.68, { ...flying, h: 0.98, x: -0.9, roll: 1.22, sprL: 3.45, armL: -0.75, sprR: -0.5, legZL: 0.36, legZR: -0.1, kneeL: 0.55, kneeR: 0.12, head: -0.2 }],
  [1.02, { ...flying, h: 0.48, x: -1.3, roll: 1.52, sprL: 3.3, armL: -1.05, legL: -0.45, legR: -0.25, kneeL: 0.75, kneeR: 0.45 }],
  [1.5, { ...flying, h: 0.44, x: -1.4, roll: 1.55, sprL: 3.2, armL: -1.05, legL: -0.5, legR: -0.3, kneeL: 0.8, kneeR: 0.5 }],
]);

/** A low ball: down on the side, the hand along the grass. */
const low = save(1.35, 0.56, [
  [0, set],
  [0.2, { ...CROUCH, h: 0.5, sprL: 0.9 }],
  [0.37, { ...flying, h: 0.5, x: 0.35, roll: -0.72, sprL: 1.6, armL: -0.55, legZL: 0.7, legZR: -0.2, kneeL: 0.3, kneeR: 0.9 }],
  [0.56, { ...flying, h: 0.36, x: 0.75, roll: -1.18, sprL: 2.18, armL: -0.6, sprR: -0.7, legZL: 0.5, legZR: -0.3, kneeL: 0.3, kneeR: 0.85 }],
  [1.0, { ...flying, h: 0.3, x: 0.95, roll: -1.45, sprL: 2.4, armL: -0.95, legZL: 0.3, legZR: -0.3, kneeL: 0.5, kneeR: 0.8 }],
  [1.35, { ...flying, h: 0.3, x: 1.0, roll: -1.48, sprL: 2.4, armL: -0.95, legZL: 0.3, legZR: -0.3, kneeL: 0.6, kneeR: 0.85 }],
]);

/** Up and over the bar with the fingertips. */
const tip = save(1.8, 0.62, [
  [0, set],
  [0.26, { ...CROUCH, legL: -0.68, legR: -0.68, kneeL: 1.35, kneeR: 1.35, footL: -0.67, footR: -0.67, armL: 0.45, sprL: 0.5 }],
  [0.46, { h: 1.1, lean: -0.08, sprL: 2.4, armL: -0.35, legL: 0, legR: 0.1, kneeL: 0.12, kneeR: 0.5, footL: 0.6, footR: 0.6, legZL: 0.1, legZR: -0.1, nod: -0.45 }],
  [0.62, { h: 1.34, pitch: -0.22, lean: -0.2, sprL: 2.92, armL: -0.32, sprR: -1.0, legL: 0.1, legR: 0.25, kneeL: 0.35, kneeR: 0.95, footL: 0.6, footR: 0.6, legZL: 0.08, legZR: -0.1, nod: -0.6 }],
  [0.92, { h: 0.85, g: 0.15, pitch: -0.08, sprL: 2.2, armL: -0.4, kneeL: 0.3, kneeR: 0.4, legL: -0.2, legR: -0.2, footL: 0.2, footR: 0.2 }],
  [1.14, { ...CROUCH, kneeL: 0.95, kneeR: 0.95, sprL: 1.1 }],
  [1.8, set],
]);

export const AMP_CLIPS = Object.freeze({
  run: { role: 'player', duration: RUN.period, speed: RUN.stride / RUN.period, sample: runSample },
  drive,
  curl,
  volley,
  bicycle,
  far,
  across,
  low,
  tip,
});
