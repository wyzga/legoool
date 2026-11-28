// Ends of the pitch — the single source of truth for which goal each team attacks.
//
// 1st half: red (Wisła, human) attacks +X (goal at x = +PITCH.HALF_LENGTH), blue attacks −X.
// 2nd half: the teams change ends (MatchEngine flips this at the half-time whistle and resets it
// for every new match / rematch / return to the draft).
//
// Layouts authored for the 1st half (formations, kickoff spots) are mirrored with mirrorSpot():
// a 180° turn about the centre spot (x, z) -> (−x, −z), so a team keeps its left / right flanks.
import { PITCH } from './constants.js';

let swapped = false;

/** MatchEngine only: true from the 2nd-half kickoff until the next match starts. */
export function setSidesSwapped(value) {
  swapped = Boolean(value);
}

export function areSidesSwapped() {
  return swapped;
}

/** +1 if `team` attacks the +X goal right now, −1 if it attacks the −X goal. */
export function attackDir(team) {
  const dir = team === 'red' ? 1 : -1;
  return swapped ? -dir : dir;
}

/** x of the goal line `team` attacks (scores into). */
export function oppGoalX(team) {
  return attackDir(team) * PITCH.HALF_LENGTH;
}

/** x of the goal line `team` defends. */
export function ownGoalX(team) {
  return -attackDir(team) * PITCH.HALF_LENGTH;
}

/** Team whose goal is at the end x = endSign · HALF_LENGTH (endSign ±1). */
export function teamDefendingEnd(endSign) {
  return -attackDir('red') === Math.sign(endSign) ? 'red' : 'blue';
}

/** Team that attacks (scores into) the end x = endSign · HALF_LENGTH. */
export function teamAttackingEnd(endSign) {
  return attackDir('red') === Math.sign(endSign) ? 'red' : 'blue';
}

/** Yaw of a player facing the goal `team` attacks (yaw = atan2(dx, dz)). */
export function forwardYaw(team) {
  return attackDir(team) > 0 ? Math.PI / 2 : -Math.PI / 2;
}

/** A 1st-half layout spot for the current ends: unchanged in the 1st half, turned 180° in the 2nd. */
export function mirrorSpot(spot) {
  return swapped ? { x: -spot.x, z: -spot.z } : { x: spot.x, z: spot.z };
}

/** Snapshot block for scene / UI code: { sidesSwapped, attackDir: { red, blue } }. */
export function sidesSnapshot() {
  return { sidesSwapped: swapped, attackDir: { red: attackDir('red'), blue: attackDir('blue') } };
}
