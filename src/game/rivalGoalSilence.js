// Twierdza Reymonta: when the visitors score, the stadium goes quiet. The doping fades out, the fans
// stand still (arms down, hands on heads, flags and scarves lowered), the capo waits, then the chant
// comes back with his "dawaj!" and everyone picks it up again. No GOOOL on the scoreboard / LED,
// no stud confetti, no turf bricks, no announcer. AMP FUTBOL's Calcio gets the same: its goal is Wisła's
// sorrow. The friendly (Czerwoni vs Niebiescy) is unchanged.
//
// One timeline (seconds from the goal) shared by audio.js, crowd.js and capo.js:
//   0 ........ fadeSec            doping fades to a murmur
//   fadeSec .. fadeSec + holdSec  silence (quiet murmur, a groan)
//   then ..... + returnSec        doping (and the fans) come back; the capo urges them on
import { isWislaSide } from './teamIdentity.js';

export const RIVAL_GOAL_SILENCE = Object.freeze({
  fadeSec: 0.5,
  holdSec: 5.0,
  returnSec: 2.5,
  /** doping level during the silence (fraction of the normal crowd volume) */
  floor: 0.04,
});

/** Seconds from the goal until the doping starts coming back. */
export const SILENCE_RETURN_AT = RIVAL_GOAL_SILENCE.fadeSec + RIVAL_GOAL_SILENCE.holdSec;
/** Seconds from the goal until everything is back to normal. */
export const SILENCE_TOTAL = SILENCE_RETURN_AT + RIVAL_GOAL_SILENCE.returnSec;

/** True for a goal against Wisła (a Twierdza match, or AMP against Calcio); team = who it counts for. */
export function isRivalGoalSilence(team) {
  return team === 'blue' && isWislaSide();
}
