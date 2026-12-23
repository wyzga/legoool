// AMP FUTBOL: the goal celebrations on crutches. celebrations.js runs the sequence as ever (who runs
// where, the camera, the pick); here are the four moves and the figures' frames for them (ampFutbol
// `frame()`; drawn by scene/ampVisual.js poseCelebration).
//
// Frames are composed as in ampAnims.js (the missing leg on the figure's right, the other side is
// mirrored). Where the move needs a real side (the crest is on the left chest) it is written for the
// figure as it stands and turned back with mirrorFrame.
import * as THREE from 'three';
import { t } from '../i18n.js';
import { AMP_CLIPS } from './ampAnims.js';
import { mirrorFrame } from './ampFutbol.js';

/** The same keys as the ordinary three (the touch buttons too), and SALTO on the fourth. */
export const AMP_CELEBRATIONS = Object.freeze([
  Object.freeze({ id: 'ampSlide', amp: true, name: t('Ślizg na kolanie'), key: 'S', pad: 'a', action: 'passPressed', duration: 4.6 }),
  Object.freeze({ id: 'ampPlane', amp: true, name: t('Samolot'), key: 'D', pad: 'x', action: 'shootPressed', duration: 4.6 }),
  Object.freeze({ id: 'ampKiss', amp: true, name: t('Całus herbu'), key: 'A', pad: 'b', action: 'lobPressed', duration: 4.8 }),
  Object.freeze({ id: 'ampFlip', amp: true, name: t('Salto na kulach'), key: 'W', pad: 'y', action: 'throughPressed', duration: 4.6 }),
]);

const HIP = 0.64; // the figure's standing hip height (klocuchFigure.js, standard)
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const lerp = (a, b, w) => a + (b - a) * w;
const pair = (x, y, z) => ({ L: [x, y, z], R: [-x, y, z] });

const KEYS = ['g', 'pitch', 'roll', 'yaw', 'x', 'z'];
/** Frame `a` turning into `b` (w 0..1). */
export function blend(a, b, w) {
  if (w <= 0) return a;
  if (w >= 1) return b;
  const out = { p: {}, free: w > 0.5 ? b.free : a.free };
  for (const k of new Set([...Object.keys(a.p), ...Object.keys(b.p)])) out.p[k] = lerp(a.p[k] || 0, b.p[k] || 0, w);
  for (const k of KEYS) out[k] = lerp(a[k] || 0, b[k] || 0, w);
  out.h = lerp(a.h ?? HIP, b.h ?? HIP, w);
  out.tips = {};
  for (const s of ['L', 'R']) out.tips[s] = a.tips[s].map((v, i) => lerp(v, b.tips[s][i], w));
  return out;
}

const _e = new THREE.Euler();
const _v = new THREE.Vector3();
/** The crutches go round with the body (a somersault): their tips turned about the hips. */
function carried(f) {
  _e.set(f.pitch || 0, f.yaw || 0, f.roll || 0, 'YXZ');
  const tips = {};
  for (const s of ['L', 'R']) {
    const [x, y, z] = f.tips[s];
    _v.set(x, y - HIP, z).applyEuler(_e);
    tips[s] = [_v.x, _v.y + f.h, _v.z];
  }
  return { ...f, tips, carry: true };
}

// ---- the poses -------------------------------------------------------------------------------------
export const STAND = { p: { lean: 0.02, nod: -0.1, legZL: -0.08, legR: 0.08 }, g: 1, h: 0.62, tips: pair(0.66, 0, 0.3) };
const CROUCH = { p: { legL: -0.55, kneeL: 1.15, footL: -0.5, lean: 0.34, nod: -0.25, legR: 0.3 }, g: 1, h: 0.46, tips: pair(0.72, 0, 0.42) };
// both crutches to the sky, up on the one leg
const SKY = { p: { lean: -0.14, nod: -0.32, legR: 0.14 }, g: 1, h: 0.66, tips: pair(1.05, 2.05, 0.1) };

const run = (phase) => AMP_CLIPS.run.sample(phase * AMP_CLIPS.run.duration);

/** Hops on the one leg with the crutches up (u: any phase, radians). */
function hops(u) {
  const hop = Math.max(0, Math.sin(u));
  const sway = Math.sin(u * 0.5);
  return {
    p: { lean: -0.12 - 0.05 * hop, nod: -0.3, legL: -0.45 * hop, kneeL: 0.9 * hop + 0.35 * Math.max(0, -Math.sin(u)), legR: 0.12, twist: 0.12 * sway },
    g: 0,
    h: 0.6 + 0.42 * hop - 0.07 * Math.max(0, -Math.sin(u)),
    roll: 0.07 * sway,
    tips: { L: [1.1, 2.0 + 0.2 * Math.sin(u * 2), 0.1], R: [-1.1, 2.0 - 0.2 * Math.sin(u * 2), 0.1] },
  };
}

/** A teammate on his way to the scorer: on the crutches, one of them up as he gets there. */
export function ampMateRun(phase, near) {
  const f = run(phase);
  if (near <= 0) return f;
  return blend(f, { ...f, tips: { L: f.tips.L, R: [-0.95, 1.9, 0.2] } }, near);
}

/** ...and there: hopping about with both crutches to the sky. */
export function ampMateJoy(time, phase) {
  return hops(time * 7.2 + phase);
}

/** Before the pick: off toward the corner with one crutch up. */
export function ampRunOff(phase) {
  return ampMateRun(phase, 1);
}

/** A keeper who scored (two legs, one arm): the arm out, a skip. */
export function ampKeeperJoy(time) {
  const hop = Math.max(0, Math.sin(time * 7));
  return { p: { lean: -0.1, nod: -0.25, armL: -0.3, sprL: 2.6, armR: -0.3, sprR: -2.6, legL: -0.3 * hop, legR: 0.2 * hop, kneeL: 0.6 * hop }, g: 0, h: 0.64 + 0.3 * hop };
}

/**
 * The anthem line-up (introCinematic.js): in his turn (the walker's gesture: phase, period, on) a man lifts a
 * crutch to the stands, a keeper his arm.
 */
export function applyAmpSalute(w, time, step, active) {
  const g = w.gesture;
  const v = w.visual;
  if (!g || !v) return;
  g.weight = clamp01(g.weight + (active ? step / 0.8 : -step / 0.4));
  const local = (time + g.phase) % g.period;
  const end = g.period * g.on;
  const k = g.weight * smooth(0, 0.5, local) * (1 - smooth(end - 0.5, end, local));
  v.faceExprOverride = k > 0.5 ? 'big_smile' : null;
  if (k <= 0.001) return;
  if (v.isGK) {
    v.poseCelebration({ p: { lean: -0.04, nod: -0.15, armL: -0.3, sprL: 2.5 * k, armR: -0.3, sprR: -2.5 * k, legZL: 0.08, legZR: -0.08 }, g: 1, h: 0.64 });
    return;
  }
  const wave = Math.sin(time * 5 + g.phase) * 0.18;
  const up = { ...STAND, tips: { L: STAND.tips.L, R: [-0.95 + wave, 1.95, 0.2] } };
  v.poseCelebration(blend(STAND, up, k));
}

// ---- the four moves: (ctl: GoalCelebrations, a: the scorer's Actor, tau: s since the pick) ----------

/** Carry on where he is heading, on the crutches. */
function sprint(ctl, a, dt, speed, turn = 3.2) {
  a.steer(ctl.runYaw(a), speed, dt, { turn, accel: 12 });
  a.ampPhase = (a.ampPhase || 0) + dt * clamp01(a.speed / 2) * (0.75 + a.speed * 0.26) ;
  return run(a.ampPhase);
}

export const AMP_SCRIPTS = {
  // Run, drop onto the one knee and slide with both crutches to the sky, turf bricks flying; then up.
  ampSlide(ctl, a, tau, dt) {
    const RUN = 0.8;
    if (tau < RUN) return sprint(ctl, a, dt, 8.4);
    a.speed = Math.max(0, a.speed - 4.6 * dt);
    a.turnRate = 0;
    a.move(dt);
    if (a.speed > 0.9 && !ctl.noTurf) ctl.turf.emit(a.x, a.z, Math.sin(a.yaw), Math.cos(a.yaw), a.speed, 24 + a.speed * 9, dt);
    const pump = Math.sin(tau * 9) * (a.speed > 0.4 ? 0.04 : 0.22);
    const slide = {
      p: { legL: 0.05, kneeL: 1.65, footL: 0.5, lean: -0.3, nod: -0.35, legR: 0.2 },
      g: 0,
      h: 0.4,
      roll: Math.sin(tau * 3.4) * 0.05,
      tips: { L: [1.35, 1.75 + pump, 0.2], R: [-1.35, 1.75 - pump, 0.2] },
    };
    const f = blend(run(a.ampPhase || 0), slide, smooth(RUN, RUN + 0.24, tau));
    return blend(f, hops(tau * 7), smooth(3.3, 3.8, tau));
  },

  // The crutches out as wings: a weaving, banking round in big hops on the one leg. Every hop: down onto the
  // boot (the knee gives, he all but stops), off it, the leg tucked up in the air, and down again.
  ampPlane(ctl, a, tau, dt, dur) {
    const HOP = 0.52; // s a hop
    const DOWN = 0.3; // the share of it on the grass
    const ending = smooth(dur - 0.9, dur - 0.2, tau);
    if (ctl.planeBase == null) {
      const tx = Math.max(-20, Math.min(20, a.x - ctl.goalSign * 12));
      ctl.planeBase = Math.atan2(tx - a.x, ctl.side * 11.5 - a.z);
    }
    let want = ctl.planeBase + Math.sin((tau / 1.9) * Math.PI * 2) * 0.85;
    if (Math.abs(a.x) > 24 || Math.abs(a.z) > 14) want = Math.atan2(-a.x * 0.5, -a.z);
    const u = (tau % HOP) / HOP;
    const give = u < DOWN ? Math.sin((Math.PI * u) / DOWN) : 0; // on the boot
    const q = u < DOWN ? 0 : (u - DOWN) / (1 - DOWN);
    const air = Math.sin(Math.PI * q); // off it
    // he travels only while in the air
    a.steer(ending > 0 ? a.yaw : want, (u < DOWN ? 1.2 : 7.6) * (1 - ending * 0.95), dt, { turn: 2.8, accel: 60 });
    const k = 1 - ending;
    const bank = Math.max(-0.3, Math.min(0.3, -a.turnRate * 0.25)) * k;
    const wings = {
      p: {
        lean: (0.16 + 0.2 * give) * k,
        nod: -0.3,
        legL: -0.4 * give - 0.55 * air * k,
        kneeL: 0.95 * give + 1.5 * air * k,
        footL: -0.3 * give + 0.35 * air,
        legR: 0.15 + 0.3 * air,
        head: -bank * 0.6,
      },
      g: air > 0 ? 0 : 1,
      h: HIP + 0.85 * air * k,
      roll: bank,
      tips: { L: [1.75, 0.8 + 0.65 * air + bank * 1.2, -0.1], R: [-1.75, 0.8 + 0.65 * air - bank * 1.2, -0.1] },
    };
    return blend(wings, SKY, ending);
  },

  // Stand on the leg and one crutch, the other hand off its grip to the crest, two kisses; then up
  // with both and a hop for the stand behind the camera.
  ampKiss(ctl, a, tau, dt) {
    const faceYaw = ctl.faceCameraYaw(a);
    if (tau < 0.7) {
      a.steer(faceYaw, 3.5 * (1 - tau / 0.7), dt, { turn: 6, accel: 15 });
      a.ampPhase = (a.ampPhase || 0) + dt * 1.2;
      return blend(run(a.ampPhase), STAND, smooth(0.35, 0.7, tau));
    }
    a.speed = 0;
    a.turnRate = 0;
    a.yaw += Math.atan2(Math.sin(faceYaw - a.yaw), Math.cos(faceYaw - a.yaw)) * (1 - Math.exp(-5 * dt));
    const k1 = smooth(1.1, 1.32, tau) * (1 - smooth(1.52, 1.72, tau));
    const k2 = smooth(1.8, 2.02, tau) * (1 - smooth(2.2, 2.42, tau));
    const k = Math.max(k1, k2);
    // as he stands: the left hand is the free one (the crest), the right crutch holds him
    const kiss = {
      p: { armL: -1.05 - 0.45 * k, elbL: 0.6 + 0.6 * k, sprL: -0.8, lean: 0.04 + 0.14 * k, nod: 0.42 * k, head: 0.3 * k, legZL: -0.06, legZR: 0.06 },
      g: 1,
      h: 0.62,
      tips: pair(0.66, 0, 0.3),
      free: 'L',
    };
    const grab = smooth(0.7, 1.05, tau);
    const still = a.visual.stumpRight ? kiss : mirrorFrame(kiss);
    const f = blend(STAND, still, grab);
    return blend(blend(f, SKY, smooth(2.55, 2.9, tau)), hops((tau - 3.2) * 8), smooth(3.2, 3.45, tau));
  },

  // Run, gather, push off the crutches into a back somersault, land, both crutches up.
  ampFlip(ctl, a, tau, dt) {
    const RUN = 0.8;
    const OFF = 1.15; // leaves the grass
    const DOWN = 2.15; // lands
    if (tau < RUN) return sprint(ctl, a, dt, 7.4);
    a.speed = Math.max(0, a.speed - (tau < OFF ? 14 : 5) * dt);
    a.turnRate = 0;
    a.move(dt);
    if (tau < OFF) return blend(run(a.ampPhase || 0), CROUCH, smooth(RUN, OFF - 0.05, tau));
    if (tau < DOWN) {
      const u = (tau - OFF) / (DOWN - OFF);
      const air = Math.sin(Math.PI * u);
      const tuck = smooth(0.08, 0.3, u) * (1 - smooth(0.7, 0.95, u));
      const turn = smooth(0.04, 0.96, u);
      return carried({
        p: { legL: -0.3 - 1.0 * tuck, kneeL: 0.3 + 1.2 * tuck, lean: 0.1 + 0.2 * tuck, nod: -0.1, legR: -0.5 * tuck },
        g: 0,
        h: lerp(0.55, 0.62, u) + 1.45 * air,
        pitch: -Math.PI * 2 * turn,
        // pushing off: down on the tips; over the top: out to the sides
        tips: pair(0.72 + 0.5 * air, air * 0.55, 0.3 * (1 - air)),
      });
    }
    const f = blend(CROUCH, SKY, smooth(DOWN + 0.12, DOWN + 0.45, tau));
    return blend(f, hops((tau - DOWN - 0.6) * 7.5), smooth(DOWN + 0.6, DOWN + 0.9, tau));
  },
};
