// RYZYKO PRZY WŚLIZGU OD TYŁU — the warning before the human slides through a man from behind.
//
// fouls.js judges a lunge that reaches the carrier: from behind (>= FOUL_TUNING.BEHIND_ANGLE_DEG off his
// facing / run) and man before ball = a foul almost every time, and a slide like that at speed is reckless:
// a yellow card (YELLOW_RECKLESS_P), for a booked player the second yellow = red.
// This is the same geometry, read from a match state (the engine's getState() offline, the interpolated
// snapshot online: positions, velocities, yaw), for the human's controlled defender: when he is behind
// the rival carrier within slide range, slideRiskFromBehind() says so and the client marks it (orange
// control ring + 'OD TYŁU!' card badge over him, src/scene/playCues.js; HUD pill, src/ui/playCuesHud.js).
// Pure function, no engine access: runs on the online client as well.

import { FOUL_TUNING, carrierFacing } from './fouls.js';

export const FOUL_RISK_TUNING = Object.freeze({
  RANGE: 3.6, // a slide gets to the man from ~3.5 m at most (TACKLE_TUNING: ~2.1 m slide + the contact gap)
  MIN_RANGE: 0.25,
});

const COS_BEHIND = Math.cos((FOUL_TUNING.BEHIND_ANGLE_DEG * Math.PI) / 180);

/**
 * { defenderId, carrierId, booked } when `team`'s controlled player stands behind the rival ball carrier
 * within slide range (a slide now = foul + likely card), else null.
 */
export function slideRiskFromBehind(state, team) {
  if (!state || state.phase !== 'playing' || !team) return null;
  const players = state.players;
  if (!Array.isArray(players)) return null;
  const ctrlId = state.controlledIds?.[team] ?? (team === 'red' ? state.controlledId : null) ?? null;
  if (ctrlId == null) return null;
  let me = null;
  let carrier = null;
  for (const p of players) {
    if (p.id === ctrlId) me = p;
    if (p.hasBall) carrier = p;
  }
  if (!me || !carrier || carrier.team === team || carrier.isGK || me.isGK || me.hasBall || me.sentOff) return null;
  if ((me.stunTimer || 0) > 0) return null;
  const tx = me.pos.x - carrier.pos.x;
  const tz = me.pos.z - carrier.pos.z;
  const d = Math.hypot(tx, tz);
  if (d > FOUL_RISK_TUNING.RANGE || d < FOUL_RISK_TUNING.MIN_RANGE) return null;
  const face = carrierFacing(carrier);
  const cosA = (face.x * tx + face.z * tz) / d;
  if (cosA > COS_BEHIND) return null;
  return { defenderId: me.id, carrierId: carrier.id, booked: (me.yellowCards || 0) > 0 };
}
