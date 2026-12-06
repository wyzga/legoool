// Goalkeeper save repertoire, shared by the engine and the renderer (pure: no DOM / THREE, runs on the server).
//
// The technique (gk.gkSaveKind, snapshot `gkSave`) is chosen by ai.js from the ball's flight at the moment
// he commits: its height and how far across at his plane, the time left, how close the strike was.
//   dives (gkDiveKind 'dive'):
//     'side'  mid height: the classic full-length dive
//     'top'   robinsonada: high ball to the corner, a flying, arched, full stretch (one glove at full length)
//     'low'   low ball to the corner: he collapses along the turf, hips barely off it, lands on his side
//     'tip'   a ball dropping under the bar near him: up and back, a hand pushes it over
//   on his feet (gkDiveKind is the kind itself):
//     'leg'   parada nogą: a low ball arriving fast just beside him, the boot goes out (splits)
//     'star'  gwiazda: a close-range strike with no time to dive, arms and legs spread into a big X
// matchEngine.js builds the body capsules from the same flight (keeperCapsules) and shapes the contact
// (catch / parry / tip / deflection off the boot), playerMesh.js poses the same timeline (diveArc).

import { GK_TUNING } from './constants.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Dive style from the ball's height at his plane (y) and how far across it is (|dz|). */
export function pickDiveStyle(y, absDz) {
  const T = GK_TUNING;
  if (y < T.LOW_SAVE_Y) return 'low';
  if (y > T.TIP_SAVE_Y && absDz < T.TIP_SAVE_DZ) return 'tip';
  if (y > T.TOP_SAVE_Y) return 'top';
  return 'side';
}

/**
 * Height share (0..1) of a dive's flight `elapsed` s in: a short push-off on the turf, a true parabola
 * through the air (DIVE_AIR_SHARE of the dive), then the touch-down and the slide.
 */
export function diveArc(elapsed, dur, style = 'side') {
  const T = GK_TUNING;
  const air = diveAirEnd(dur, style) - T.DIVE_TAKEOFF_SEC;
  const s = (elapsed - T.DIVE_TAKEOFF_SEC) / air;
  if (s <= 0 || s >= 1) return 0;
  return 4 * s * (1 - s);
}

/** Seconds into the dive when he touches down again (then slides, then lies). */
export function diveAirEnd(dur, style = 'side') {
  const T = GK_TUNING;
  const d = Math.max(0.35, dur || T.DIVE_DURATION);
  return T.DIVE_TAKEOFF_SEC + d * T.DIVE_AIR_SHARE * (style === 'low' ? 0.8 : style === 'tip' ? 0.92 : 1);
}

/** Hip height (u) of the dive's flight: what the engine's capsule and the held ball use. */
export function diveHipY(gk) {
  const T = GK_TUNING;
  const style = gk.gkSaveKind || 'side';
  const arc = diveArc(gk.gkDiveElapsed || 0, gk.gkDiveDuration || T.DIVE_DURATION, style);
  const lift = (0.24 + (gk.gkDiveLift || 0) * 0.88) * arc;
  return style === 'low' ? Math.min(lift, T.LOW_LIFT_MAX) : lift;
}

/**
 * Body capsules (segment a-b + radius r) for the keeper's current action, with the body part each stands
 * for: 'dive' (feet -> fingertips, part read along it), 'leg' (the boot out), 'limb' (star arms / legs),
 * 'body', 'smother', 'down', 'stand' / 'block'.
 */
export function keeperCapsules(gk, fwdX) {
  const T = GK_TUNING;
  const x = gk.pos.x;
  const z = gk.pos.z;
  const t = gk.gkDiveElapsed || 0;
  if (gk.diveTimer > 0 && gk.gkDiveKind === 'dive') {
    const prog = clamp(t / T.DIVE_STRETCH_SEC, 0, 1);
    const theta = gk.gkDiveTheta * (0.28 + 0.72 * prog);
    const ay = 0.25 + diveHipY(gk);
    return [
      {
        a: { x, y: ay, z },
        b: { x: x + fwdX * 0.15, y: ay + Math.cos(theta) * T.BODY_REACH, z: z + gk.diveDir * Math.sin(theta) * T.BODY_REACH },
        r: T.HAND_RADIUS,
        kind: 'dive',
      },
    ];
  }
  if (gk.diveTimer > 0 && gk.gkDiveKind === 'leg') {
    const ext = smooth(t / T.LEG_OUT_SEC);
    const dir = gk.diveDir || 1;
    return [
      {
        a: { x, y: 0.62, z },
        b: { x: x + fwdX * 0.2, y: 0.16, z: z + dir * (0.35 + (T.LEG_REACH - 0.35) * ext) },
        r: T.LEG_RADIUS,
        kind: 'leg',
      },
      { a: { x, y: 0.5, z }, b: { x, y: 1.95, z }, r: T.STAND_RADIUS * 0.85, kind: 'body' },
    ];
  }
  if (gk.diveTimer > 0 && gk.gkDiveKind === 'star') {
    const ext = smooth(t / T.STAR_OUT_SEC);
    const j = 0.26 * Math.sin(Math.PI * clamp(t / T.STAR_SAVE_SEC, 0, 1)); // the little spring off the turf
    const r = T.STAR_RADIUS;
    const caps = [{ a: { x, y: 0.42 + j, z }, b: { x, y: 2.0 + j, z }, r: T.BLOCK_RADIUS * 0.8, kind: 'body' }];
    for (const s of [-1, 1]) {
      caps.push({
        a: { x, y: 1.62 + j, z },
        b: { x: x + fwdX * 0.12, y: 1.62 + j + 0.62 * ext, z: z + s * T.STAR_ARM * ext },
        r,
        kind: 'limb',
      });
      caps.push({
        a: { x, y: 0.82 + j, z },
        b: { x: x + fwdX * 0.1, y: Math.max(0.12, 0.82 + j - 0.66 * ext), z: z + s * T.STAR_LEG * ext },
        r,
        kind: 'limb',
      });
    }
    return caps;
  }
  if (gk.diveTimer > 0 && gk.gkDiveKind === 'smother') {
    const yaw = gk.yaw;
    return [{ a: { x, y: 0.35, z }, b: { x: x + Math.sin(yaw) * 1.8, y: 0.4, z: z + Math.cos(yaw) * 1.8 }, r: 0.55, kind: 'smother' }];
  }
  if (gk.gkDownTimer > 0) {
    return [{ a: { x, y: 0.3, z }, b: { x, y: 0.3 + (gk.gkDiveLift || 0) * 0.3, z: z + (gk.diveDir || 1) * 1.9 }, r: 0.4, kind: 'down' }];
  }
  const block = gk.gkPose === 'block' || gk.gkPose === 'set' || gk.gkPose === 'spread';
  return [{ a: { x, y: 0.3, z }, b: { x, y: T.STAND_TOP, z }, r: block ? T.BLOCK_RADIUS : T.STAND_RADIUS, kind: block ? 'block' : 'stand' }];
}

/** Clears the save technique and its contact record (a new threat, kickoff, set piece). */
export function clearSaveState(gk) {
  gk.gkSaveKind = null;
  gk.gkSaveReach = 0;
}
