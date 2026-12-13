// ŻYWE LOŻE (skyboxes.js): how the guests in the VIP boxes feel, from what happened on the pitch. world.js
// feeds the boxes' shader with it every frame (_syncSuites).
//
//   pulse     0..1 after a Wisła goal: the light show's goal envelope (lightShow.js goalShowEnvelope), the
//             same on the devices that have no light show
//   tension   -1..1: the stands' excitement (0..1), or minus the slump of the silence after a rival goal
//             (rivalGoalSilence.js: in over fadeSec, held, back over returnSec, gone at SILENCE_TOTAL)
import { goalShowEnvelope } from './lightShow.js';
import { RIVAL_GOAL_SILENCE, SILENCE_RETURN_AT, SILENCE_TOTAL } from '../game/rivalGoalSilence.js';

const smooth = (a, b, x) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How far the guests have sunk t seconds after a rival goal (0..1). */
export function vipSlump(t) {
  if (!(t >= 0 && t < SILENCE_TOTAL)) return 0;
  return smooth(0, RIVAL_GOAL_SILENCE.fadeSec, t) * (1 - smooth(SILENCE_RETURN_AT, SILENCE_TOTAL, t));
}

/**
 * goalT: seconds since the last Wisła goal show burst; rivalT: seconds since the last rival goal (huge or
 * negative: none); excite: the stands' excitement 0..1. Returns { pulse, tension }.
 */
export function vipBoxMood({ goalT = -1, rivalT = -1, excite = 0 } = {}) {
  const pulse = goalShowEnvelope(goalT);
  const slump = vipSlump(rivalT);
  const tension = slump > 0.001 ? -slump : Math.max(0, Math.min(1, excite));
  return { pulse, tension };
}
