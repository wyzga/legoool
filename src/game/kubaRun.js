// KUBA BŁASZCZYKOWSKI — the comeback cinematic (offline, the human side, game/superShot.js drives it).
//
// When: a match against the computer (not the two-player one, not ROZWAŁKA), the 2nd half, once a match. A
// goal of theirs that puts us three behind arms it; at our kickoff the moment the man the kickoff pass goes to
// touches the ball it starts (no stars needed, none spent).
//
//   legend  the dragon on the roof roars and breathes fire (scene/legendDragon.js), then he turns into Kuba
//           (#16, BŁASZCZYKOWSKI on his back, his face and beard: scene/legendLook.js KUBA_LOOK).
//   rajd    a run down the RIGHT wing (legendRun.js kubaRunLayout): out to the wing, past every one of them
//           on the way like cones (zwód, siatka, sombrero, ruletka, and always the przeskok over a slide),
//           then in towards the corner of their box. Nothing to press: it is his run.
//   kfoul   the last of them slides in from the inside and takes his legs at full tilt, just outside the corner
//           of the box: slow motion, Kuba flies and lands face down, the referee's whistle (this file: the
//           tumble, the slide, their poses, the camera).
//   kset    the free kick is set up at once from that spot (setPieces.js, then superFreeKick.js takes it over,
//           the wall frozen): a look past him at the wall and the goal, "Hiper wolny!".
//   fkrun   the super free kick's run-up (superFreeKick.js) on this file's clock (kubaRunClock): it slows down
//           towards the ball while a ring closes over it — one very short press. In the window (KUBA_FK.GOOD of
//           the sweet spot, the kicking leg drawn back) the shot is perfect: through the wall (heads off), past
//           the keeper (his arms break) and through the net — the goal. Early / late / none: the keeper saves
//           it or it hits the post (the wall still goes).
//   goal    his goal: the Silver Wisła Cards card of Kuba (cards/catalog.js, player.star 'kuba'); he stays Kuba
//           through the celebration and the replay, the kickoff brings the man back.
//
// Pure (no THREE / DOM): positions, poses (Klocuch channels, scene/legendRunFx.js applyRajdPose), the camera.
import { BALL_RADIUS, PITCH } from './constants.js';
import { legendRunFrame } from './legendRun.js';
import { SUPER_FK_TUNING } from './superFreeKickCore.js';
import { t } from '../i18n.js';

const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;

// the titles over the film
export const KUBA = Object.freeze({
  word: t('KUBA!'),
  name: 'Jakub Błaszczykowski',
  rajd: t('Rajd Kuby!'),
  fk: t('Hiper wolny!'),
});

export const KUBA_FOUL = Object.freeze({
  LEAD: 0.6, // run s before the contact at which the foul's own film starts (the slide on its way)
  SLIDE_FROM: -0.42, // foul clock s: the slide starts...
  SLIDE_TO: 0.45, // ...and stops (he lies there)
  SLOW: 0.42, // foul clock per real s round the contact
  SLOW_A: -0.3, // the slow motion from...
  SLOW_B: 0.5, // ...to (foul clock s)
  BASE: 0.85, // the rate outside it
  V: 7.2, // his pace when he is hit (legendRun.js RAJD_TUNING.V_RUN)
  FLY_K: 2.2, // how fast the tumble eats it (he goes V / FLY_K m on)
  FLY_Y: 0.7, // how high he flies
  WHISTLE_AT: 0.32, // foul clock s
  BANNER_AT: 0.8,
  END_AT: 1.95, // then the cut to the free kick
});

export const KUBA_FK = Object.freeze({
  SET_SEC: 1.7, // real s: the look past him at the wall, "Hiper wolny!"
  RUN_SEC: SUPER_FK_TUNING.RUN_SEC, // the run-up's own length (superFreeKickCore.js)
  FROM: 1.0, // run-up s at which it starts slowing down towards the ball
  RAMP: 0.12, // real s to slow down
  RATE: 0.45, // run-up s per real s after that
  OPEN: 1.2, // run-up s: the ring opens
  SWEET: 1.52, // run-up s: the sweet spot (the leg drawn right back), the strike at RUN_SEC
  ARM: 0.06, // real s after the ring opens before a press counts (a mashed button)
  PERFECT: 0.05, // |press − sweet spot| (real s): perfect...
  GOOD: 0.1, // ...good: either is the perfect shot (the goal)
  MISS_SPLIT: Object.freeze({ save: 0.55, post: 0.45 }), // early / late / no press
  AIM_Y: 2.05, // the top corner he goes for (the far one from the corner of the box)
  AIM_Z: 2.55,
});

const F = KUBA_FOUL;
const K = KUBA_FK;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const bump = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));

const ZERO = () => ({
  legL: 0, legR: 0, legZL: 0, legZR: 0, kneeL: 0, kneeR: 0, footL: 0, footR: 0,
  armL: 0, armR: 0, sprL: 0.1, sprR: -0.1, elbL: 0, elbR: 0,
  pitch: 0, roll: 0, lift: 0, twist: 0, hipYaw: 0, lean: 0, nod: 0, head: 0,
});

/** A plain standing pose (Klocuch channels): the film's people handed back to the animator from it. */
export function kubaNeutralPose() {
  const o = ZERO();
  o.armL = -0.14;
  o.armR = -0.14;
  return o;
}

// ============================================================================
// The foul
// ============================================================================

/** Foul clock s per real s at foul clock fc (slow motion round the contact). */
export function kubaFoulRate(fc) {
  const w = smooth(F.SLOW_A - 0.15, F.SLOW_A, fc) * (1 - smooth(F.SLOW_B, F.SLOW_B + 0.3, fc));
  return lerp(fc > F.SLOW_B ? 1 : F.BASE, F.SLOW, w);
}

/** The world z sign of the wing he runs down (+1 / −1). */
const wing = (plan) => Math.sign(plan.foul?.z || plan.zF) || 1;

/** The fouler's spots (u up the pitch, z): R0 at the start of the run, R where he sets, E the contact, E2 the stop. */
function foulerSpots(plan) {
  const s = wing(plan);
  const u = plan.foul.u;
  const z = plan.foul.z;
  return {
    R0: { u: u + 4.6, z: z - s * 4.8 },
    R: { u: u + 2.7, z: z - s * 3.3 },
    E: { u: u + 0.3, z: z - s * 0.5 },
    E2: { u: u - 0.45, z: z + s * 0.55 },
  };
}

/**
 * Where everybody is at foul clock fc (fc < 0: before the contact, on the run's own clock plan.foul.t + fc):
 * shooter {x, z, airY, face}, ball {x, y, z}, fouler {x, z, face}, run (the run frame before the contact, else null).
 */
export function kubaFoulFrame(plan, fc) {
  const D = plan.D;
  const ft = plan.foul.t;
  let shooter;
  let ball;
  let run = null;
  if (fc < 0) {
    run = legendRunFrame(plan, ft + fc);
    shooter = run.shooter;
    ball = run.ball;
  } else {
    const at = legendRunFrame(plan, ft);
    const go = (F.V * (1 - Math.exp(-F.FLY_K * fc))) / F.FLY_K;
    shooter = {
      x: at.shooter.x + D * go,
      z: at.shooter.z,
      airY: F.FLY_Y * bump(fc, 0.02, 0.5),
      face: { x: D, z: 0 },
    };
    // the ball runs on from his last touch
    const bgo = (5.5 * (1 - Math.exp(-1.3 * fc))) / 1.3;
    ball = { x: at.ball.x + D * bgo, y: BALL_RADIUS, z: at.ball.z + wing(plan) * 0.12 * bgo };
  }
  return { shooter, ball, fouler: kubaFoulerFrame(plan, fc), run };
}

/** The fouler at foul clock fc (any fc: during the run he waits by the box, then sets, then slides). */
export function kubaFoulerFrame(plan, fc) {
  const D = plan.D;
  const sp = foulerSpots(plan);
  let u;
  let z;
  let fu;
  let fz;
  if (fc < F.SLIDE_FROM) {
    const k = smooth(-2.2, F.SLIDE_FROM - 0.1, fc);
    u = lerp(sp.R0.u, sp.R.u, k);
    z = lerp(sp.R0.z, sp.R.z, k);
    fu = sp.E.u - 1.5 - u; // eyes on him coming
    fz = sp.E.z - z;
  } else if (fc < 0) {
    const k = easeOut((fc - F.SLIDE_FROM) / -F.SLIDE_FROM);
    u = lerp(sp.R.u, sp.E.u, k);
    z = lerp(sp.R.z, sp.E.z, k);
    fu = sp.E.u - sp.R.u;
    fz = sp.E.z - sp.R.z;
  } else {
    const k = easeOut(fc / F.SLIDE_TO);
    u = lerp(sp.E.u, sp.E2.u, k);
    z = lerp(sp.E.z, sp.E2.z, k);
    fu = sp.E.u - sp.R.u;
    fz = sp.E.z - sp.R.z;
  }
  const l = Math.hypot(fu, fz) || 1;
  return { x: D * u, z: clamp(z, -HW + 0.5, HW - 0.5), face: { x: (D * fu) / l, z: fz / l } };
}

/** Kuba's limbs after the contact (Klocuch channels): legs taken, the flight, face down, then on his side. */
export function kubaFallLimbs(plan, fc, time = 0) {
  const o = ZERO();
  const hit = smooth(0, 0.12, fc);
  // the legs swept from under him, the arms thrown forward to break the fall
  o.legL = lerp(0.3, 0.95, hit);
  o.legR = lerp(-0.3, 0.55, hit);
  o.kneeL = 0.35 * hit;
  o.kneeR = 0.6 * hit;
  const fly = smooth(0.04, 0.45, fc);
  o.pitch = lerp(0.25, 1.48, fly);
  o.armL = lerp(-0.6, -2.7, smooth(0.0, 0.32, fc));
  o.armR = lerp(0.4, -2.5, smooth(0.02, 0.34, fc));
  o.sprL = 0.25;
  o.sprR = -0.25;
  o.nod = -0.4 * fly;
  o.lift = 0.16 * fly;
  // on the turf: he rolls on to his side holding his shin
  const roll = smooth(0.95, 1.4, fc);
  if (roll > 0) {
    const s = wing(plan) * plan.D > 0 ? 1 : -1;
    o.pitch = lerp(o.pitch, 0.25, roll);
    o.roll = s * 1.45 * roll;
    o.legR = lerp(o.legR, -1.1, roll);
    o.kneeR = lerp(o.kneeR, 1.7, roll);
    o.legL = lerp(o.legL, 0.15, roll);
    o.armL = lerp(o.armL, -0.9, roll);
    o.armR = lerp(o.armR, -1.2, roll);
    o.elbL = 1.2 * roll;
    o.elbR = 1.4 * roll;
    o.lift = lerp(o.lift, 0.12, roll);
    o.legL += 0.12 * Math.sin(time * 7) * roll; // kicking the grass
  }
  return o;
}

/** The fouler's limbs: set, the slide at Kuba's boots, flat out on the grass, then the arm up ("the ball!"). */
export function kubaFoulerLimbs(fc, time = 0) {
  const o = ZERO();
  o.legL = 0.12;
  o.legR = -0.08;
  o.kneeL = 0.45;
  o.kneeR = 0.45;
  o.pitch = 0.14;
  o.lean = 0.12;
  o.sprL = 0.35;
  o.sprR = -0.35;
  o.armL = -0.3;
  o.armR = -0.3;
  o.elbL = 0.5;
  o.elbR = 0.5;
  o.lift = -0.04;
  const jog = bump(fc, -2.2, F.SLIDE_FROM);
  if (jog > 0) {
    const s = Math.sin(time * 15);
    o.legL += 0.6 * s * jog;
    o.legR -= 0.6 * s * jog;
    o.armL -= 0.5 * s * jog;
    o.armR += 0.5 * s * jog;
  }
  const sl = smooth(F.SLIDE_FROM, F.SLIDE_FROM + 0.16, fc);
  o.pitch = lerp(o.pitch, -1.2, sl);
  o.legL = lerp(o.legL, -1.45, sl);
  o.kneeL = lerp(o.kneeL, 0.05, sl);
  o.legR = lerp(o.legR, -0.55, sl);
  o.kneeR = lerp(o.kneeR, 1.25, sl);
  o.armL = lerp(o.armL, 0.6, sl);
  o.armR = lerp(o.armR, 0.4, sl);
  o.sprL = lerp(o.sprL, 0.6, sl);
  o.sprR = lerp(o.sprR, -0.6, sl);
  o.lift += 0.16 * sl;
  // after the stop: the arm up, protesting he got the ball
  const up = smooth(0.75, 1.0, fc);
  o.armR = lerp(o.armR, -2.9 + 0.15 * Math.sin(time * 6), up);
  o.elbR = lerp(o.elbR, 0.1, up);
  return o;
}

/**
 * The foul's camera: low and side-on from the touchline side of the wing (outside him: the slide comes at him
 * from the inside, beyond him), a push-in and a little roll at the contact. Writes out.pos / out.look.
 */
export function kubaFoulCamera(plan, fc, fr, out) {
  const D = plan.D;
  const s = wing(plan);
  const cx = D * (plan.foul.u + 0.9);
  const cz = plan.foul.z;
  const sh = fr.shooter;
  const k = smooth(-0.6, 0.6, fc);
  const dist = lerp(7.4, 5.6, k);
  out.pos.x = clamp(lerp(sh.x, cx, 0.6) + D * lerp(-1.2, 0.6, k), -(HL + 3), HL + 3);
  out.pos.z = clamp(cz + s * dist, -(HW + 3), HW + 3);
  out.pos.y = lerp(1.05, 0.7, k);
  out.look.x = lerp(sh.x, cx, 0.5) + D * 0.4;
  out.look.z = lerp(sh.z, cz, 0.5) - s * 0.4;
  out.look.y = lerp(0.85, 0.55, k);
  return { fov: lerp(42, 36, k), roll: 0.05 * smooth(-0.05, 0.3, fc) * (fc > 0 ? 1 : 0) * s * D };
}

// ============================================================================
// The free kick's run-up and its press
// ============================================================================

/** Run-up s (superFreeKick.js fkStep's clock) at real s t from the start of Kuba's run-up. */
export function kubaRunClock(t) {
  if (t <= K.FROM) return t;
  const x = t - K.FROM;
  const r = K.RAMP;
  const k = K.RATE;
  if (x < r) return K.FROM + x - ((1 - k) * x * x) / (2 * r);
  return K.FROM + (r * (1 + k)) / 2 + k * (x - r);
}

/** Real s from the start of the run-up at which kubaRunClock reaches run-up s rt. */
export function kubaRunRealAt(rt) {
  if (rt <= K.FROM) return rt;
  const y = rt - K.FROM;
  const r = K.RAMP;
  const k = K.RATE;
  const yr = (r * (1 + k)) / 2;
  if (y >= yr) return K.FROM + r + (y - yr) / k;
  const c = (1 - k) / (2 * r);
  return K.FROM + (1 - Math.sqrt(Math.max(0, 1 - 4 * c * y))) / (2 * c);
}

/** Real s from the start of the run-up: the ring opens / the sweet spot / the strike. */
export const KUBA_OPEN = kubaRunRealAt(K.OPEN);
export const KUBA_SWEET = kubaRunRealAt(K.SWEET);
export const KUBA_STRIKE = kubaRunRealAt(K.RUN_SEC);

/** err = press − sweet spot (real s); null = no press. */
export function kubaGrade(err) {
  if (err == null) return 'late';
  const a = Math.abs(err);
  return a <= K.PERFECT ? 'perfect' : a <= K.GOOD ? 'good' : err < 0 ? 'early' : 'late';
}

/** 'goal' for a perfect / good press, else the keeper's save or the post. */
export function kubaOutcome(grade, rnd = Math.random) {
  if (grade === 'perfect' || grade === 'good') return 'goal';
  return rnd() < K.MISS_SPLIT.save ? 'save' : 'post';
}

/** The closing ring at real s t of the run-up: on, k (scale, 1 = the sweet spot), hot (inside the window). */
export function kubaRing(t) {
  const on = t >= KUBA_OPEN && t <= KUBA_STRIKE;
  const e = t - KUBA_SWEET;
  const k = e <= 0 ? lerp(2.9, 1, clamp((t - KUBA_OPEN) / Math.max(0.1, KUBA_SWEET - KUBA_OPEN), 0, 1)) : 1 - (e / Math.max(0.05, KUBA_STRIKE - KUBA_SWEET)) * 0.3;
  return { on, k, hot: Math.abs(e) <= K.GOOD };
}

/** The spot he aims at: the top corner away from the side of the box he is on. */
export function kubaAim(spotZ) {
  return { y: K.AIM_Y, z: -(Math.sign(spotZ) || 1) * K.AIM_Z };
}
