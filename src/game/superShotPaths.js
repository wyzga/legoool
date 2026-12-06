// SUPER STRZAŁ variants — the pure maths (no THREE, no DOM), shared by:
//   - superShotVariants.js (offline: placement, poses, camera, FX on top of this),
//   - server/superDirector.js (online: the server places the ball / shooter / team-mate),
//   - net/onlineCinematics.js (online: the same limb poses and camera geometry on the client).
//
//   juggle — ATOMOWE UDERZENIE: two keepy-ups, the second one high; he leaps and volleys it at the top.
//   one2   — KLEPKA Z WOLEJA: a ground pass to the nearest team-mate, a first-time chip back, a volley.
//
// Times are real seconds from the start of the variant (the world sits in slow motion meanwhile).
import { PITCH } from './constants.js';

const HL = PITCH.HALF_LENGTH;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
/** 0 -> 1 -> 0 over [a, b]. */
const bump = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));

export const VARIANT_TUNING = Object.freeze({
  // juggle
  J_HOP1: 0.6, // first keepy-up: up to ~1.8 m, back down to the knee
  J_TAKEOFF: 1.3,
  J_STRIKE: 1.9,
  J_STRIKE_FWD: 0.78, // the volley point ahead of him (the struck right boot reaches ~0.6 m)…
  J_STRIKE_SIDE: 0.42, // …to his right (where that boot is)…
  J_STRIKE_UP: 0.92, // …and over his feet
  J_JUMP: 2.7, // feet off the grass at the top of the leap
  J_BALL_TOP: 6.0, // the second touch sends it this high
  J_FWD: 1.2, // he leaps this far towards goal
  J_FALL_SEC: 0.75, // back down to earth after the strike
  // one-two
  O_PASS_AT: 0.22,
  O_PASS_SEC: 0.5, // ground pass to the team-mate
  O_CHIP_SEC: 1.0, // his first-time chip back
  O_CHIP_TOP: 2.6, // arc height over the straight line
  O_SIDE: 7, // the team-mate stands this far to the side...
  O_AHEAD: 1.5, // ...and this far ahead
  O_RUN: 3.2, // the shooter runs this far onto the return
  O_MIN_GOAL_DIST: 8, // not when he is already almost on the goal line
});
const V = VARIANT_TUNING;

export const VARIANT_WORDS = Object.freeze({ juggle: 'Atomowe uderzenie!', one2: 'Klepka z woleja!' });

// The ball beats the keeper: his arms always break into bricks, this often his head pops off too
// (scene/superShotFx.js popHead). Offline it is a dice roll; online both clients derive it from the
// server's super-shot id (headPopFor), so both see the same keeper.
export const HEAD_POP_P = 0.3;

// The shooter picks the look while he aims (the keys of the goal-celebration chooser; the shot itself
// stays on D / Space / pad X): option i is pressed with SHOT_CHOICE_KEYS[i]. Shared by the offline
// super shot (game/superShot.js) and the server (server/superDirector.js), which reads the same presses.
export const SHOT_CHOICE_KEYS = Object.freeze([
  Object.freeze({ action: 'passPressed', key: 'S', pad: 'a', touch: 'pass' }),
  Object.freeze({ action: 'lobPressed', key: 'A', pad: 'b', touch: 'lob' }),
  Object.freeze({ action: 'throughPressed', key: 'W', pad: 'y', touch: 'through' }),
]);

export const SHOT_CHOICE_NAMES = Object.freeze({
  classic: 'Klasyczny',
  juggle: 'Atomowe uderzenie',
  one2: 'Klepka z woleja',
  atom: 'Atomowe uderzenie',
  rajd: 'Rajd legendy',
});

/** The looks on offer: the LEGENDA's two, or the super shot's (one2 only with a team-mate around). */
export function shotChoices(players, shooter, D, legend) {
  return legend ? ['atom', 'rajd'] : variantKinds(players, shooter, D);
}

/** Index of the option pressed in this frame's actions (-1: none). */
export function choicePressed(acts, n) {
  if (!acts) return -1;
  for (let i = 0; i < Math.min(n, SHOT_CHOICE_KEYS.length); i++) if (acts[SHOT_CHOICE_KEYS[i].action]) return i;
  return -1;
}

export function headPopFor(id) {
  const s = String(id ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000 < HEAD_POP_P;
}

/** Unit direction from (x, z) to the aimed spot (GX, tz) on the goal line. */
export function goalDirXZ(GX, tz, x, z) {
  const fx = GX - x;
  const fz = (tz ?? 0) - z;
  const l = Math.hypot(fx, fz) || 1;
  return { x: fx / l, z: fz / l };
}

/** The nearest outfield team-mate who can take part in the one-two. */
export function findVariantMate(players, s) {
  let best = null;
  let bestD = Infinity;
  for (const p of players) {
    if (p === s || p.id === s.id || p.team !== s.team || p.isGK || p.sentOff || p.hidden || p.aerial) continue;
    const d = Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Looks this shot can take (D: attack direction of the shooter's team). */
export function variantKinds(players, s, D) {
  const list = ['classic', 'juggle'];
  if (HL - D * s.pos.x > V.O_MIN_GOAL_DIST && findVariantMate(players, s)) list.push('one2');
  return list;
}

/** One look from the list, never the last one while there is a choice. */
export function pickFrom(list, last = null, rnd = Math.random) {
  const fresh = list.filter((k) => k !== last);
  const pool = fresh.length ? fresh : list;
  return pool[Math.floor(rnd() * pool.length)];
}

/** Real seconds from the start of the variant to the strike. */
export function variantDuration(kind) {
  if (kind === 'juggle') return V.J_STRIKE;
  if (kind === 'one2') return V.O_PASS_AT + V.O_PASS_SEC + V.O_CHIP_SEC;
  return 0;
}

/**
 * Where everything goes. p0: the shooter's spot, (GX, tz): the aimed spot on the goal line, D: attack
 * direction, mate: the team-mate's current position (one2 only). Plain data (sent online as `vgeo`).
 */
export function variantGeometry(kind, p0, GX, tz, D, mate = null) {
  const f = goalDirXZ(GX, tz, p0.x, p0.z);
  const st = { kind, f, p0: { x: p0.x, z: p0.z } };
  if (kind === 'juggle') {
    st.foot = { x: p0.x + f.x * 0.55, z: p0.z + f.z * 0.55 };
    st.land = { x: p0.x + f.x * V.J_FWD, z: p0.z + f.z * V.J_FWD };
    // the volley meets the ball on his right boot (the struck pose swings it forward ~0.6 m and ~0.45 m to his
    // right of the body's line, ~0.85 m over his feet): in front of that boot, not on his midline, where the
    // ball hung in his belly and seemed to go through him
    st.strike = {
      x: st.land.x + f.x * V.J_STRIKE_FWD - f.z * V.J_STRIKE_SIDE,
      y: V.J_JUMP + V.J_STRIKE_UP,
      z: st.land.z + f.z * V.J_STRIKE_FWD + f.x * V.J_STRIKE_SIDE,
    };
    return st;
  }
  // one2: the team-mate a few metres to the side (towards the middle of the pitch) and a little ahead
  const nx = -f.z;
  const nz = f.x;
  const sign = Math.abs(p0.z + nz * V.O_SIDE) <= Math.abs(p0.z - nz * V.O_SIDE) ? 1 : -1;
  const mx = p0.x + nx * sign * V.O_SIDE + f.x * V.O_AHEAD;
  const mz = p0.z + nz * sign * V.O_SIDE + f.z * V.O_AHEAD;
  st.M = {
    x: D * Math.min(D * mx, HL - 3),
    z: clamp(mz, -PITCH.HALF_WIDTH + 1.5, PITCH.HALF_WIDTH - 1.5),
  };
  const run = clamp(HL - D * p0.x - 5, 0, V.O_RUN);
  st.Vp = { x: p0.x + f.x * run, z: p0.z + f.z * run };
  const fm = { x: st.M.x - p0.x, z: st.M.z - p0.z };
  const ml = Math.hypot(fm.x, fm.z) || 1;
  fm.x /= ml;
  fm.z /= ml;
  st.fm = fm;
  st.foot = { x: p0.x + fm.x * 0.55, z: p0.z + fm.z * 0.55 };
  st.mateFoot = { x: st.M.x - fm.x * 0.55, z: st.M.z - fm.z * 0.55 };
  const fv = goalDirXZ(GX, tz, st.Vp.x, st.Vp.z);
  st.volley = { x: st.Vp.x + fv.x * 0.6, y: 1.0, z: st.Vp.z + fv.z * 0.6 };
  st.hasMate = Boolean(mate);
  return st;
}

/**
 * Positions at time t: ball {x, y, z}, shooter {x, z, airY, face: {x, z}} (face = the direction he looks),
 * mate {x, z, face} (one2). Pure: the caller turns `face` into a yaw.
 */
export function variantFrame(st, t, GX, tz) {
  const ball = { x: 0, y: 0, z: 0 };
  const sh = { x: 0, z: 0, airY: 0, face: { x: 0, z: 0 } };
  let mate = null;
  if (st.kind === 'juggle') {
    if (t < V.J_HOP1) {
      const u = t / V.J_HOP1;
      ball.x = st.foot.x;
      ball.z = st.foot.z;
      ball.y = lerp(0.22, 0.65, u) + 4 * 1.3 * u * (1 - u);
    } else {
      // (past the strike time: a late volley meets it a little lower, dropping past his boot — superQte.js)
      const u = clamp((t - V.J_HOP1) / (V.J_STRIKE - V.J_HOP1), 0, 1.2);
      const A = V.J_BALL_TOP - (0.65 + st.strike.y) / 2;
      ball.x = lerp(st.foot.x, st.strike.x, u);
      ball.z = lerp(st.foot.z, st.strike.z, u);
      ball.y = lerp(0.65, st.strike.y, u) + 4 * A * u * (1 - u);
    }
    const k = clamp((t - V.J_TAKEOFF) / (V.J_STRIKE - V.J_TAKEOFF), 0, 1);
    sh.x = lerp(st.p0.x, st.land.x, easeOut(k));
    sh.z = lerp(st.p0.z, st.land.z, easeOut(k));
    sh.airY = t < V.J_TAKEOFF ? 0 : V.J_JUMP * Math.sin(k * Math.PI * 0.5);
    sh.face.x = GX - sh.x;
    sh.face.z = tz - sh.z;
    return { ball, shooter: sh, mate };
  }
  const t1 = V.O_PASS_AT;
  const t2 = t1 + V.O_PASS_SEC;
  const t3 = t2 + V.O_CHIP_SEC;
  if (t < t1) {
    ball.x = st.foot.x;
    ball.z = st.foot.z;
    ball.y = 0.22;
  } else if (t < t2) {
    const u = (t - t1) / V.O_PASS_SEC;
    ball.x = lerp(st.foot.x, st.mateFoot.x, u);
    ball.z = lerp(st.foot.z, st.mateFoot.z, u);
    ball.y = 0.22;
  } else {
    const u = clamp((t - t2) / V.O_CHIP_SEC, 0, 1);
    ball.x = lerp(st.mateFoot.x, st.volley.x, u);
    ball.z = lerp(st.mateFoot.z, st.volley.z, u);
    ball.y = lerp(0.22, st.volley.y, u) + 4 * V.O_CHIP_TOP * u * (1 - u);
  }
  const k = easeInOut((t - (t1 + 0.12)) / (t3 - 0.14 - (t1 + 0.12)));
  sh.x = lerp(st.p0.x, st.Vp.x, k);
  sh.z = lerp(st.p0.z, st.Vp.z, k);
  if (t < t1 + 0.16) {
    sh.face.x = st.M.x - sh.x;
    sh.face.z = st.M.z - sh.z;
  } else {
    sh.face.x = GX - sh.x;
    sh.face.z = tz - sh.z;
  }
  if (st.hasMate !== false) {
    const lookX = t < t2 - 0.1 ? ball.x : st.volley.x;
    const lookZ = t < t2 - 0.1 ? ball.z : st.volley.z;
    mate = { x: st.M.x, z: st.M.z, face: { x: lookX - st.M.x, z: lookZ - st.M.z } };
  }
  return { ball, shooter: sh, mate };
}

/** The juggler's height while he comes back down after the strike (fall: real s since the strike). */
export function variantFallY(apexY, fall) {
  const k = fall / V.J_FALL_SEC;
  return k >= 1 ? 0 : apexY * (1 - k * k);
}

/** Shooter limbs in the variant's own phase (time: any running clock, for the tremble). */
export function variantShooterLimbs(kind, t, time = 0) {
  const o = { legR: 0, legL: 0, armL: -0.3, armR: -0.3, spreadL: 0.35, spreadR: -0.35, twist: 0, pitch: 0, roll: 0, lift: 0 };
  if (kind === 'juggle') {
    // two flicks of the right foot, a crouch, the leap with knees up, the cocked leg, the volley
    o.legR = -0.6 * bump(t, 0, 0.16) - 1.0 * bump(t, V.J_HOP1 - 0.06, V.J_HOP1 + 0.14);
    o.pitch = 0.08 * bump(t, 0, 0.2) - 0.1 * bump(t, V.J_HOP1 - 0.05, V.J_HOP1 + 0.2);
    const crouch = bump(t, 0.85, V.J_TAKEOFF + 0.06);
    o.lift = -0.16 * crouch;
    o.pitch += 0.28 * crouch;
    o.armL = lerp(o.armL, 0.9, crouch);
    o.armR = lerp(o.armR, 0.9, crouch);
    const air = smooth(V.J_TAKEOFF - 0.04, V.J_TAKEOFF + 0.12, t);
    const cock = smooth(V.J_STRIKE - 0.36, V.J_STRIKE - 0.08, t);
    const hit = smooth(V.J_STRIKE - 0.08, V.J_STRIKE, t);
    if (air > 0) {
      o.legL = lerp(o.legL, -1.0, air);
      o.legR = lerp(o.legR, 0.5, air);
      o.armL = lerp(o.armL, -2.3, air);
      o.armR = lerp(o.armR, -2.1, air);
      o.spreadL = lerp(0.35, 0.6, air);
      o.spreadR = lerp(-0.35, -0.6, air);
    }
    if (cock > 0) {
      o.legR = lerp(o.legR, 1.7, cock);
      o.legL = lerp(o.legL, -0.4, cock);
      o.armL = lerp(o.armL, -1.6, cock);
      o.armR = lerp(o.armR, 0.95, cock);
      o.spreadL = lerp(o.spreadL, 0.9, cock);
      o.spreadR = lerp(o.spreadR, -0.8, cock);
      o.twist = 0.65 * cock + Math.sin(time * 70) * 0.02 * cock;
      o.pitch = lerp(o.pitch, -0.35, cock);
    }
    if (hit > 0) {
      const h = hit * hit;
      o.legR = lerp(o.legR, -1.7, h);
      o.legL = lerp(o.legL, 0.25, h);
      o.armL = lerp(o.armL, 0.7, h);
      o.armR = lerp(o.armR, -1.5, h);
      o.twist = lerp(o.twist, -0.45, h);
      o.pitch = lerp(o.pitch, 0.32, h);
    }
    return o;
  }
  // one-two: the pass, the run onto the return, the volley
  const t1 = V.O_PASS_AT;
  const t3 = t1 + V.O_PASS_SEC + V.O_CHIP_SEC;
  o.legR = 0.9 * smooth(0, t1 - 0.04, t) - 1.6 * smooth(t1 - 0.04, t1 + 0.06, t) * (1 - smooth(t1 + 0.1, t1 + 0.3, t));
  const run = smooth(t1 + 0.12, t1 + 0.3, t) * (1 - smooth(t3 - 0.34, t3 - 0.2, t));
  if (run > 0) {
    const ph2 = (t - t1) * 19;
    o.legR = lerp(o.legR, 0.95 * Math.sin(ph2), run);
    o.legL = lerp(o.legL, -0.95 * Math.sin(ph2), run);
    o.armL = lerp(o.armL, 0.75 * Math.sin(ph2), run);
    o.armR = lerp(o.armR, -0.75 * Math.sin(ph2), run);
    o.pitch = lerp(o.pitch, 0.16, run);
    o.lift = 0.06 * Math.abs(Math.sin(ph2)) * run;
  }
  const cock = smooth(t3 - 0.3, t3 - 0.12, t);
  const hit = smooth(t3 - 0.12, t3, t);
  if (cock > 0) {
    o.legR = lerp(o.legR, 1.55, cock);
    o.legL = lerp(o.legL, -0.15, cock);
    o.armL = lerp(o.armL, -1.6, cock);
    o.armR = lerp(o.armR, 0.95, cock);
    o.spreadL = lerp(o.spreadL, 0.85, cock);
    o.spreadR = lerp(o.spreadR, -0.75, cock);
    o.twist = 0.6 * cock;
    o.pitch = lerp(o.pitch, -0.25, cock);
    o.lift = lerp(o.lift, 0.22, cock); // springs off the grass into the volley
  }
  if (hit > 0) {
    const h = hit * hit;
    o.legR = lerp(o.legR, -1.8, h);
    o.legL = lerp(o.legL, 0.25, h);
    o.armL = lerp(o.armL, 0.7, h);
    o.armR = lerp(o.armR, -1.5, h);
    o.twist = lerp(o.twist, -0.45, h);
    o.pitch = lerp(o.pitch, 0.3, h);
    o.lift = lerp(o.lift, 0.3, h);
  }
  return o;
}

/** The team-mate's limbs (t: one2 time; anything past the chip once it is over): waits, chips it back, watches. */
export function variantMateLimbs(t) {
  const t2 = V.O_PASS_AT + V.O_PASS_SEC;
  const o = { legR: 0, legL: 0, armL: -0.15, armR: -0.15, spreadL: 0.15, spreadR: -0.15, twist: 0, pitch: 0, roll: 0, lift: 0 };
  const cock = smooth(t2 - 0.2, t2 - 0.03, t);
  const hit = smooth(t2 - 0.03, t2 + 0.07, t);
  const rest = smooth(t2 + 0.2, t2 + 0.6, t);
  o.legR = (1.1 * cock - 2.3 * hit) * (1 - rest);
  o.armL = -0.15 - 0.8 * cock * (1 - rest);
  o.spreadL = 0.15 + 0.5 * cock * (1 - rest);
  o.spreadR = -0.15 - 0.4 * cock * (1 - rest);
  o.pitch = -0.2 * hit * (1 - rest); // leaning back under it: a chip, not a drive
  return o;
}
