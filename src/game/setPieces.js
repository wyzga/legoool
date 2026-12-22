// Set pieces (throw-ins, corners, goal kicks, free kicks, penalties) without a hard cut.
//
// When the ball goes out (or the referee whistles a foul, see fouls.js), MatchEngine switches to phase
// 'set_piece' and calls beginSetPiece(). From then on updateSetPiece() runs every frame until the ball is
// played:
//   1. 'out'    — the dead ball keeps rolling / flying for a moment (physics without the rules), the players
//                 coast on their momentum for a short reaction beat;
//   2. 'toss'   — a ball-boy style toss carries it in an arc to the restart spot;
//   3. 'placed' — it waits there (throw-in: the taker picks it up and holds it at chest height).
// Meanwhile everybody jogs (sprints when far) to a set-piece spot computed once per restart
// (computeSetPieceLayout). The set piece is READY once the ball is placed, the taker stands on it and the
// others are roughly in place (or MAX_REGROUP_SEC has passed). Before that the taker holds the ball and
// nothing can happen to it (no AI / ball interactions run in this phase).
// Ready -> red (human): aim with the stick, play it with the normal pass keys (auto-take after
// HUMAN_AUTO_TAKE_SEC of inactivity); blue (AI): takes it after AI_TAKE_MIN..MAX. The ball is live from
// that touch (phase 'playing').
//
// Fouls (fouls.js) add three restarts:
//   'free_kick_quick' — far from goal: plays exactly like the other set pieces (a pass, opponents 6 m off);
//   'free_kick'       — direct, within DIRECT_FK_RANGE of goal: a wall of 2–3 defenders WALL_DIST from the
//                       ball, the keeper sets up. Red: aim reticle on the goal mouth (stick), curl Q / E
//                       (pad LB / RB, touch "◀ Podkręć" / "Podkręć ▶"), hold-and-release shoot for power, or play
//                       it short (S) / cross it (A); W (pad Y, touch 'Po ziemi') toggles the low drive under the
//                       wall (PŁASKI STRZAŁ POD MUREM). The defending side may lay a KROKODYL behind its wall
//                       (A / pad B / touch 'Krokodyl'). Blue AI: picks a shot that clears the wall, or a cross;
//   'penalty'         — ball on the spot, keeper on his line, everyone else outside the box and the arc.
//                       Red shoots: reticle + hold-and-release power with a sweet spot (too much = over the
//                       bar); the AI keeper guesses a side. Blue shoots: the human picks the red keeper's
//                       dive (left / centre / right) before the kick.
// Shots from these set pieces get a short run-up, are real shots (ball.lastShotTeam / Player = the taker,
// so a deflected goal still credits him) and leave a small "live" state behind (updateLiveSetPiece): the
// wall jumps and can block the ball, and the referee holds the final whistle until the shot is over.
//
// Schematy (routines, SET_PIECE_ROUTINES): a human taking a corner picks one with S / A / W (pad A / B / Y,
// touch: the routine buttons) — 'Bliższy słupek' / 'Dalszy słupek' (a runner attacks that post and the
// cross is played to where he meets it) or 'Krótko' (a team-mate comes short for a one-two / cross); D (pad
// X) still crosses it to the stick-aimed team-mate. Direct free kick: D = 'Strzał' (reticle / curl / power
// as above), A = 'Dośrodkowanie na wbiegającego' (a late run into the box, crossed to him), S = 'Krótko i
// strzał z dystansu' (square to the short man, who strikes it first time). AI takers pick routines too.
// The runner's spot changes (he sprints, his marker follows), the taker plays it when the run is timed.
// A corner / free kick crossed in the air starts the header-duel QTE, a human-run wall the wall-jump QTE
// (setPieceQte.js).
//
// SUPER RZUT WOLNY: a human taker's direct free kick with the three SUPER stars: the power bar held full hands it
// to engine.onSuperFreeKick (offline: game/superFreeKick.js for red; online: server/superDirector.js for either
// player). An AI taker asks engine.onAiSuperFreeKick (offline: the rival, rivalSuperShot.js) before he takes it.
//
// Ends change at half time: every spot here is derived from attackDir / ownGoalX / oppGoalX (sides.js).

import { PITCH, BALL_RADIUS, GK_TUNING, MATCH_TIMINGS, BLIND_PITCH } from './constants.js';
import { BLIND, startBlindRun } from './blindFootball.js';
import { pickDiveStyle } from './gkSaves.js';
import {
  clamp,
  stepBallPhysics,
  resolvePlayerCollisions,
  launchBall,
  setBallTouch,
  predictBallCrossing,
  segmentSegmentDistance,
  computeLobVelocity,
  GRAVITY,
  AIR_DRAG,
  GROUND_FRICTION,
  SKIM_FRICTION_K,
  lateCurl,
  stepCurve,
} from './physics.js';
import {
  lerpAngle,
  yawFromDir,
  findBestPassTarget,
  movePlayerToward,
  computeKeeperSetPosition,
  computeTacticalTarget,
  resetGoalkeeperState,
  gkSkillNorm,
} from './ai.js';
import { attackDir, ownGoalX, oppGoalX } from './sides.js';
import {
  startHeaderDuel,
  predictHeaderContact,
  startWallQte,
  wallQteStrike,
  wallQteJump,
  wallQteJumpOver,
  wallCoverage,
  armFirstTimeShot,
  startDummyWallQte,
  finishDummyWallQte,
} from './setPieceQte.js';
import { offerKeeperUp, stepKeeperUpOffer, keeperUpHoldsRestart, keeperUpTarget } from './keeperUp.js';

export const SET_PIECE_TUNING = Object.freeze({
  // Dead ball after it crosses the line: keeps its flight / roll this long, with extra damping (1/s)
  OUT_ROLL_SEC: 0.5,
  OUT_EXTRA_DAMP: 2.4,
  // Ball-boy toss to the restart spot: duration = clamp(MIN + dist * PER_M, MIN, MAX), apex grows with dist
  TOSS_MIN_SEC: 0.45,
  TOSS_MAX_SEC: 0.95,
  TOSS_SEC_PER_M: 0.02,
  TOSS_APEX_BASE: 1.1,
  TOSS_APEX_PER_M: 0.09,
  TOSS_APEX_MAX: 4.2,
  // Players coast on their momentum for a random reaction beat before turning to their spot
  REACT_MIN: 0.12,
  REACT_MAX: 0.42,
  COAST_DAMP: 2.6,
  // Run: sprint when the spot is farther than SPRINT_DIST, ease in over the last metres
  SPRINT_DIST: 7.0,
  // Readiness
  IN_PLACE_RADIUS: 1.3,
  TAKER_RADIUS: 0.55,
  MAX_REGROUP_SEC: 3.5, // others "in place" is waived after this (the taker + placed ball are still needed)
  TAKER_HURRY_SEC: 4.5, // taker still not there: he runs faster (never a teleport)
  // Taking it
  AI_TAKE_MIN: 0.6,
  AI_TAKE_MAX: 1.2,
  HUMAN_AUTO_TAKE_SEC: 6.0, // red: no input for this long after ready -> auto-take
  HUMAN_MAX_WAIT_SEC: 12.0, // red: hard cap even while aiming
  AI_CORNER_ROUTINE: Object.freeze({ near: 0.4, far: 0.4, short: 0.2 }), // AI corner: routine weights
  // Distances the defending side keeps from the ball
  CORNER_MIN_DIST: 9.15,
  THROW_MIN_DIST: 3.8,
  // throw-in marking (computeSetPieceLayout): each receiver gets a marker this far goal-side of him, tight
  // when he is within THROW_MARK_NEAR of the goal line; the spare man covers THROW_COVER_BEHIND behind the
  // deepest receiver
  THROW_MARK_NEAR: 18,
  THROW_MARK_TIGHT: 1.4,
  THROW_MARK_LOOSE: 3.0,
  THROW_COVER_BEHIND: 3.5,
  GOAL_KICK_DEPTH: 3.0, // ball placed this far out from the goal line (inside the 6-yard box, depth 4)
  TAKER_BEHIND: 0.9, // taker stands this far behind a ball on the ground (goal kick)
  // Corner: he waits a few steps back and runs up to a cross (ROZBIEG); a short one he just steps up to.
  CORNER_RUNUP: 2.3, // he waits this far behind the ball...
  CORNER_BOUNDS_PAD: 1.7, // ...so this much further off the pitch than players may otherwise go (physics.js)
  CORNER_RUN_SEC: 0.54, // the run-up to a cross (accelerating into the ball)...
  CORNER_RUN_END: 1.12, // ...ends this far behind it: the strike's wind-up carries him the rest (to ~0.85)
  CORNER_RUN_EASE: 1.6, // distance ~ u^this (1 = even pace, 2 = from a standstill)
  CORNER_STEP_SEC: 0.36, // stepping up to a short corner
  THROW_HOLD_Y: 1.18, // ball at chest height in the taker's hands (same cradle as a keeper's catch)
  THROW_HOLD_FWD: 0.82,

  // ---- Fouls: free kicks & penalties (pitch units; the pitch is ~0.6 of a real one)
  FOUL_ROLL_SEC: 0.45, // the dead ball rolls this long after the whistle, then it is placed at the spot
  FK_MIN_DIST: 6.0, // opponents keep this far from a free kick ("9.15 m")
  DIRECT_FK_RANGE: 22.0, // direct free kick (wall + shot) within this distance of the goal centre...
  DIRECT_FK_MIN_DEPTH: 5.0, // ...and at least this far out from the goal line
  WALL_DIST: 6.0, // wall this far from the ball, between the ball and the near half of the goal
  WALL_SPACING: 1.58, // centre-to-centre (players never overlap closer than ~1.55)
  WALL_THREE_DIST: 14.5, // 3 in the wall this close and central, else 2
  WALL_AIM_NEAR: 0.85, // the wall lines up on this share of the near half-goal (the keeper takes the rest)
  WALL_BODY_R: 0.42, // wall player's collision capsule radius
  WALL_BODY_BOTTOM: 0.3,
  WALL_TOP: 1.95, // capsule top standing (+ radius = head top ~ PLAYER_HEIGHT)...
  WALL_JUMP_H: 0.45, // ...plus this when they jump at the kick (what blocks; the leap shown: x WALL_JUMP_SHOW)
  WALL_JUMP_SHOW: 1.8,
  WALL_JUMP_DELAY: 0.08,
  WALL_JUMP_SEC: 0.5,
  WALL_RESTITUTION: 0.38,
  FK_RUNUP: 1.8, // run-up distance behind the ball (direct free kick)
  PEN_RUNUP: 2.4, // run-up distance behind the ball (penalty)
  // penalty: the taker waits and runs up on his own line (this far to one side, the side a coin toss), not on
  // the line of the shot, so neither his stance while aiming nor the run-up gives the corner away...
  PEN_APPROACH_Z: Object.freeze([0.3, 0.7]),
  PEN_RUNUP_TURN: 0.7, // ...he opens onto the shot only in the last step (this fraction of the run-up on)
  RUNUP_SEC: 0.4,
  PEN_ARC_R: 6.2, // nobody inside this radius of the spot ("the arc")
  PEN_BOX_CLEAR: 1.2, // ... or this close to the box edge
  // Aim reticle on the goal mouth (posts at ±3.8, bar 3.0, ball r 0.44)
  AIM_Z_MAX: 3.35,
  AIM_Y_MIN: 0.45,
  AIM_Y_MAX: 2.75,
  AIM_RATE: 4.0, // u/s at full stick
  AIM_Y_RATE: 2.6,
  // Power: hold shoot, release in the sweet spot
  CHARGE_SEC: 1.1, // 0 -> 100 %
  OVERHOLD_SEC: 0.15, // held at 100 % this long -> it goes anyway
  PEN_SWEET: Object.freeze([0.5, 0.8]),
  FK_SWEET: Object.freeze([0.45, 0.78]),
  OVER_FROM: 0.9, // above this the shot climbs: + OVER_LIFT at 100 % (over the bar)
  OVER_LIFT: 1.9,
  PEN_SPEED: Object.freeze([15, 31]), // u/s at power 0 / 1
  FK_SPEED: Object.freeze([16, 30]),
  KICK_ERR_BASE: 0.1, // placement error std-dev (goal-plane units) in the sweet spot...
  KICK_ERR_DEV: 2.6, // ... + this per unit of power outside it
  KICK_ERR_AI: 0.28, // extra for the AI taker (scaled by difficulty accuracy)
  CURL_STEP: 9.0, // lateral accel (u/s^2) per curl level
  CURL_MAX: 2,
  // Keepers
  PEN_GK_READ: Object.freeze({ easy: 0.04, normal: 0.08, hard: 0.15 }), // AI keeper reads the kick
  PEN_GK_CENTRE_P: 0.22, // a guessing AI keeper stays in the middle
  PEN_GK_LINE: 0.12, // keeper on a penalty: heels on the goal line (his centre this far in front of it)
  // ...and before the kick he dances on it, side to side, waving at the taker (playerMesh.js taunt)
  PEN_DANCE_AMP: 0.55, // side to side this far
  PEN_DANCE_PERIOD: 1.7, // s for left-right-left
  PEN_DANCE_IN: 0.6, // s to get going
  PEN_DANCE_SETTLE: 9, // 1/s: once the taker runs up he stops and sets
  // PANENKA: the chip down the middle (A / pad B on a penalty), floated over a keeper who dives
  PANENKA_SPEED: 8.6, // u/s along the ground (a struck penalty: 15-31)
  PANENKA_Y: 1.55, // over the line this high: a keeper who stays in the middle takes it
  PANENKA_Z_MAX: 0.9, // down the middle, give or take
  PANENKA_ERR: 0.14, // placement error (std-dev), whatever the power
  PANENKA_AI_P: 0.06, // an AI taker chips one now and then...
  PANENKA_AI_SHO: 76, // ...if he finishes this well
  PEN_GUESS_SPOT: 1.8, // a guessing keeper dives toward |z| = this
  PEN_GUESS_READ_ERR: 0.22, // keeper on the right side (human guess / AI read): error on the crossing
  PEN_DIVE_SPEED: 9.2,
  PEN_GUESS_DIVE_MULT: 0.85, // a pure guess (right side, no read) dives slower / shorter than a read...
  PEN_GUESS_DELAY: 0.17, // ...and commits this long after the strike
  PEN_HUMAN_READ_P: 0.65, // human keeper on the right side: goes straight to the ball (else a late guess)
  FK_GK_SCREEN_REACT: 0.43, // keeper's view blocked by the wall: extra reaction time (with ai.js FK_*: ~45 % of curlers into the top corner that clear the wall go in, normal)
  FK_GK_SHADE: 0.3, // keeper shades this far toward the side the wall does not cover
  // AI takers
  PEN_AI_WAIT: Object.freeze([1.8, 2.6]), // after ready (time for the human keeper to pick a side)
  FK_AI_WAIT: Object.freeze([1.1, 1.8]),
  // KLOCKOWA PIANKA: a free kick the referee sprays (freeKickSprayLine) is not taken before he is done: the kick
  // waits this long from when its line is there (a press meanwhile is kept and played then; referee.js hurries to it)
  SPRAY_HOLD_SEC: 4.3,
  FK_AI_SHOT_RANGE: 22.0,
  HUMAN_SHOT_AUTO_SEC: 10.0, // red penalty / free kick: no input for this long -> AI takes it for him
  HUMAN_SHOT_MAX_WAIT: 16.0,
  // After the kick
  LIVE_MAX_SEC: 3.0,
  WHISTLE_HOLD_SEC: 2.6, // the referee does not end the half while a penalty / free kick shot is on
  // Routines (schematy)
  ROUTINE_RUN_SPEED: 7.2, // run time estimate (u/s) for timing the delivery
  ROUTINE_RUN_LEAD: 0.15, // the runner gets there this long before the ball
  ROUTINE_MIN_DELAY: 0.3, // choice -> delivery (s)
  ROUTINE_MAX_DELAY: 1.3,
  ROUTINE_GROUND_SPEED: 14, // short pass speed estimate (u/s)
  ROUTINE_CONTACT_Y: 2.55, // a lobbed routine is aimed so the ball meets the runner at this height
  BLIND_CONTACT_Y: 1.2, // ...BLIND FUTBOL: no headers, the ball drops to volley height
  BLIND_CORNER: Object.freeze({ tap: 0.6, near: 0.2, far: 0.2 }), // its AI's corners: two at the ball, or a cross
  AI_FK_SHORT_SHOT: 0.18, // a direct free kick the AI would shoot: sometimes the short routine instead
  AI_FK_CROSS_RUN: 0.62, // a direct free kick the AI does not shoot: cross to a runner (else short + shot)
  // vs a human-run wall (setPieceQte.js) the AI mostly tests the jump: a low drive through the wall (goes
  // under a wall that went up too early) or a shot over a standing wall (a well-timed jump blocks it)
  AI_FK_LOW_UNDER: 0.3,
  AI_FK_OVER: 0.5,
  // DWÓCH PRZY PIŁCE (direct free kick): the second man on the ball and his step-over ('Zmyłka', startDummy)
  DUMMY_BACK: 1.25, // the decoy waits this far behind the ball...
  DUMMY_SIDE: 1.9, // ...and this far beside the taker's line (the infield side)
  DUMMY_PAST: 1.4, // his run ends this far past the ball...
  DUMMY_PAST_SIDE: 2.5, // ...and this far across the line (well off the shot's path)
  DUMMY_SPEED: 6.2, // his run (u/s): over the ball at overT, done at dur
  DUMMY_MIN_SEC: 0.6,
  DUMMY_MAX_SEC: 1.1,
  DUMMY_HOP: 0.34, // the hop over the ball (visual)
  DUMMY_HOP_SEC: 0.26,
  DUMMY_REACH: 4.5, // the step-over is on only while the decoy is this close to the ball
  DUMMY_STRIKE_GAP: 0.12, // the real kick waits for the decoy to clear the ball (s after he is over it)
  DUMMY_REVEAL: 0.3, // a human-run wall: the step-over is revealed this long after it (setPieceQte.js)
  DUMMY_FRESH_SEC: 2.6, // a wall that bit stays caught out this long, then it re-sets
  // an AI wall bites on it (by difficulty, + the decoy's shooting threat): jumps too early or splits half a step
  DUMMY_BITE: Object.freeze({ easy: 0.62, normal: 0.5, hard: 0.38 }),
  DUMMY_BITE_STAT: 0.1, // (sho - 70) / 30 * this
  DUMMY_SPLIT_P: 0.45, // of the bites: the wall splits (a gap opens), else it jumps at nothing
  DUMMY_SPLIT: 0.34, // each side of the gap shuffles this far (the gap: 0.74 -> ~1.4 m, a ball is 0.88)
  DUMMY_SPLIT_SPEED: 2.6,
  DUMMY_WALL_HOP_H: 0.9, // the AI wall's jump at nothing (visual; what it covers after: 'stand')
  DUMMY_WALL_HOP_SEC: 0.55,
  DUMMY_WALL_HOP_DELAY: 0.04,
  AI_FK_DUMMY: 0.32, // an AI taker shooting against a human-run wall tries the step-over first
  AI_DUMMY_FOLLOW: Object.freeze([0.2, 0.7]), // ...then strikes this long after the reveal
  // PŁASKI STRZAŁ POD MUREM (direct free kick, the taker's toggle: W / pad Y / touch 'Po ziemi'): driven along the
  // grass (no lift, the ball skids: physics.js SKIM_FRICTION_K). Under a wall that jumps, into the boots of one that
  // stays down, and the KROKODYL behind the wall stops it.
  LOW_CURL_K: 0.5, // side-spin on the ground: this share of the curl
  LOW_OVER_VY: 5.0, // over-hit (power past OVER_FROM): it pops up off the turf, up to this vy at 100 %
  // The AI wall (no human runs it) times its jump on the ball: the top of the jump when the ball gets there
  // (± WALL_JUMP_JITTER), knees tucked (WALL_TUCK: only a ball along the grass clears under it, and only near the
  // top). Or it reads the low one and stays down: WALL_STAND_AI by difficulty + WALL_STAND_MEM per low free kick
  // this side has already tried this match (never with a krokodyl behind it: then it always jumps).
  WALL_TUCK: 0.38,
  WALL_JUMP_JITTER: Object.freeze({ easy: 0.07, normal: 0.05, hard: 0.03 }),
  WALL_STAND_AI: Object.freeze({ easy: 0.1, normal: 0.18, hard: 0.26 }),
  WALL_STAND_MEM: 0.1,
  WALL_STAND_MAX: 0.55,
  WALL_UNDER_Y: 1.0, // 'wall_under': a ball this low that got past a wall in the air
  // KROKODYL ZA MUREM (direct free kick, the defending side's toggle: A / pad B / touch 'Krokodyl'): a spare defender
  // (not in the wall: one of the box markers, his man is left free) lies on his side just behind the wall, head
  // propped on his hand. A capsule along the turf parallel to the wall: a ball along the grass stops on him.
  CROC_BEHIND: 0.95, // his body this far behind the wall's line (away from the ball)
  CROC_HALF: 0.95, // capsule axis half-length along the wall (+ CROC_R: about a two-man wall)
  CROC_R: 0.36,
  CROC_Y: 0.34, // axis height
  CROC_ARRIVE: 0.4, // he gets down once this close to his spot
  CROC_DOWN_SEC: 0.5, // getting down onto the grass...
  CROC_UP_SEC: 0.55, // ...and back up
  CROC_ACTIVE_U: 0.8, // it stops the ball from this much of the way down
  CROC_HOLD_SEC: 1.0, // after a shot he stays down this long at most (up sooner once it is past him)...
  CROC_PASS_UP_SEC: 0.2, // ...a free kick played short / crossed: up after this beat
  CROC_BLOCK_UP_SEC: 0.3, // ...after he stopped it
  CROC_RESTITUTION: 0.3,
  // an AI-defended wall lays one now and then: by difficulty, + per low free kick this taker's side has tried
  CROC_AI: Object.freeze({ easy: 0.12, normal: 0.24, hard: 0.34 }),
  CROC_AI_MEM: 0.18,
  CROC_AI_MAX: 0.8,
  AI_FK_LOW_VS_AI: 0.14, // an AI taker vs an AI wall (no krokodyl): the low drive this often
  AI_FK_CROC_CROSS: 0.42, // a krokodyl down: the AI taker crosses to the man left free this often (else over it)
});

const T = SET_PIECE_TUNING;
// Restarts a human taker may play before the others have regrouped (a press then takes it at once)
const QUICK_RESTARTS = new Set(['throw_in', 'goal_kick']);

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const humanTeam = (engine, team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');

function gauss() {
  const u = Math.max(1e-6, Math.random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function norm(x, z, fx = 1, fz = 0) {
  const l = Math.hypot(x, z);
  return l > 1e-5 ? { x: x / l, z: z / l } : { x: fx, z: fz };
}

/** 0 at a, 1 at b, eased in between. */
function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function clampToPitch(p, margin = 1.0) {
  return {
    ...p,
    x: clamp(p.x, -PITCH.HALF_LENGTH + margin, PITCH.HALF_LENGTH - margin),
    z: clamp(p.z, -PITCH.HALF_WIDTH + margin, PITCH.HALF_WIDTH - margin),
  };
}

/** Push spot `p` out to at least `r` from (cx, cz) (radially; toward the pitch centre if on top of it). */
function keepAway(p, cx, cz, r) {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  if (d >= r) return p;
  const n = d > 0.05 ? { x: dx / d, z: dz / d } : norm(-cx, -cz);
  return { ...p, x: cx + n.x * r, z: cz + n.z * r };
}

/** Optimal (min sum of squared run distances) assignment of players to spots; players.length <= ~6. */
function assignSpots(players, spots) {
  const n = players.length;
  const m = spots.length;
  const result = new Map();
  if (!n) return result;
  let best = null;
  let bestCost = Infinity;
  const used = new Array(m).fill(false);
  const cur = new Array(n).fill(-1);
  const rec = (i, cost) => {
    if (cost >= bestCost) return;
    if (i === n) {
      bestCost = cost;
      best = cur.slice();
      return;
    }
    let any = false;
    for (let j = 0; j < m; j++) {
      if (used[j]) continue;
      any = true;
      used[j] = true;
      cur[i] = j;
      const d = dist2(players[i].pos, spots[j]);
      rec(i + 1, cost + d * d);
      used[j] = false;
    }
    if (!any) {
      cur[i] = -1; // more players than spots: this one keeps a fallback
      rec(i + 1, cost + 1e4);
    }
  };
  rec(0, 0);
  if (best) best.forEach((j, i) => j >= 0 && result.set(players[i].id, spots[j]));
  return result;
}

/** Marker spot: `gap` from the attacker's spot toward the centre of the goal at x = goalX. */
function markSpot(spot, goalX, gap) {
  const n = norm(goalX - spot.x, -spot.z);
  return { x: spot.x + n.x * gap, z: spot.z + n.z * gap, label: 'mark' };
}

/** Penalties and direct free kicks: aimed at the goal with the reticle, struck after a run-up. */
export function isShotSetPiece(sp) {
  return Boolean(sp && (sp.type === 'penalty' || sp.type === 'free_kick'));
}

/** Direct free kick (wall + shot) or a quick one, by distance / angle to the goal `team` attacks. */
function freeKickKind(team, pos) {
  const gx = oppGoalX(team);
  const a = attackDir(team);
  const depth = (gx - pos.x) * a;
  const d = Math.hypot(gx - pos.x, pos.z);
  return d <= T.DIRECT_FK_RANGE && depth >= T.DIRECT_FK_MIN_DEPTH ? 'free_kick' : 'free_kick_quick';
}

const shoNorm = (p) => clamp(((p?.stats?.sho ?? 70) - 60) / 35, 0, 1);

/** Pick the set-piece taker: keeper on goal kicks, otherwise the outfielder closest to the restart spot. */
export function pickSetPieceTaker(players, oob) {
  if (oob.takerId) {
    // named taker (the penalty shootout order, shootout.js)
    const named = players.find((p) => p.id === oob.takerId);
    if (named) return named;
  }
  if (oob.type === 'goal_kick') return players.find((p) => p.team === oob.team && p.isGK) || null;
  const cands = players.filter((p) => p.team === oob.team && !p.isGK);
  if (oob.type === 'penalty' || oob.type === 'free_kick') {
    // the specialist: best finisher (penalty) / finisher + passer (free kick), a little favouring the near ones
    const score = (p) =>
      (oob.type === 'penalty' ? p.stats.sho : p.stats.sho * 0.6 + p.stats.pas * 0.4) - dist2(p.pos, oob.pos) * 0.25;
    cands.sort((a, b) => score(b) - score(a));
    return cands[0] || players.find((p) => p.team === oob.team) || null;
  }
  cands.sort((a, b) => dist2(a.pos, oob.pos) - dist2(b.pos, oob.pos));
  return cands[0] || players.find((p) => p.team === oob.team) || null;
}

/**
 * BLIND FUTBOL (blindFootball.js): its own 6 m spot; a corner's ball a step in from the side boards, a goal
 * kick's inside the keeper's area (outside it his touch would be a foul).
 */
function blindRestart(oob) {
  if (oob.type === 'penalty') return { ...oob, spotX: oob.spotX ?? BLIND_PITCH.SPOT_X };
  if (oob.type === 'corner') return { ...oob, pos: { ...oob.pos, z: Math.sign(oob.pos.z || 1) * (PITCH.HALF_WIDTH - BLIND.CORNER_IN) } };
  if (oob.type === 'goal_kick') return { ...oob, depth: BLIND.GOAL_KICK_DEPTH };
  return oob;
}

/**
 * Restart geometry for a set piece: where the ball rests, the taker's spot and default aim.
 * oob = { type, team, pos } from physics.js (pos = the restart point it computed) or fouls.js.
 */
function restartGeometry(oob) {
  const team = oob.team;
  const a = attackDir(team);
  if (oob.type === 'goal_kick') {
    const og = ownGoalX(team);
    const ball = { x: og + a * (oob.depth ?? T.GOAL_KICK_DEPTH), z: clamp(oob.pos.z, -2.5, 2.5) };
    const aim = { x: a, z: 0 };
    return { ball, aim, taker: { x: ball.x - aim.x * T.TAKER_BEHIND, z: ball.z } };
  }
  if (oob.type === 'corner') {
    const ball = { x: oob.pos.x, z: oob.pos.z };
    const gx = oppGoalX(team);
    const aim = norm(gx - a * (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X) - ball.x, -ball.z);
    return { ball, aim, taker: { x: ball.x - aim.x * T.CORNER_RUNUP, z: ball.z - aim.z * T.CORNER_RUNUP }, runup: T.CORNER_RUNUP };
  }
  if (oob.type === 'penalty') {
    const gx = oppGoalX(team);
    const ball = { x: gx - a * (PITCH.HALF_LENGTH - (oob.spotX ?? PITCH.PENALTY_SPOT_X)), z: 0 }; // (spotX: BLIND FUTBOL's 6 m)
    const aim = { x: a, z: 0 };
    const [z0, z1] = T.PEN_APPROACH_Z;
    const tz = (Math.random() < 0.5 ? -1 : 1) * (z0 + Math.random() * (z1 - z0));
    return { ball, aim, taker: { x: ball.x - a * T.PEN_RUNUP, z: tz }, runup: T.PEN_RUNUP };
  }
  if (oob.type === 'free_kick' || oob.type === 'free_kick_quick') {
    const ball = clampToPitch({ x: oob.pos.x, z: oob.pos.z }, 1.2);
    if (oob.type === 'free_kick') {
      const gx = oppGoalX(team);
      const aim = norm(gx - ball.x, -ball.z);
      return { ball, aim, taker: { x: ball.x - aim.x * T.FK_RUNUP, z: ball.z - aim.z * T.FK_RUNUP }, runup: T.FK_RUNUP };
    }
    const aim = norm(a, -ball.z * 0.03);
    return { ball, aim, taker: { x: ball.x - aim.x * T.TAKER_BEHIND, z: ball.z - aim.z * T.TAKER_BEHIND } };
  }
  // throw-in: the taker stands just outside the touchline, facing in (and a little up the pitch)
  const s = Math.sign(oob.pos.z) || 1;
  const ball = { x: oob.pos.x, z: oob.pos.z };
  const aim = norm(a * 0.55, -s);
  return { ball, aim, taker: { x: oob.pos.x, z: s * (PITCH.HALF_WIDTH + 0.25) } };
}

/**
 * Direct free kick wall: `n` defenders WALL_DIST from the ball on the line to the near half of the goal
 * (the keeper covers the far side). Returns { spots, side, center, dir, perp }.
 */
function computeWall(team, ball, nDefenders) {
  const gx = oppGoalX(team);
  const side = Math.sign(ball.z) || (Math.random() < 0.5 ? -1 : 1); // near-post side (world z sign)
  const { center, dir, perp } = freeKickWallLine(ball, gx, side);
  const dist = Math.hypot(gx - ball.x, ball.z);
  let n = dist <= T.WALL_THREE_DIST && Math.abs(ball.z) < 6 ? 3 : 2;
  n = Math.max(1, Math.min(n, nDefenders - 1));
  const spots = [];
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * T.WALL_SPACING;
    spots.push({ x: center.x + perp.x * o, z: center.z + perp.z * o, label: 'wall' });
  }
  return { spots, side, center, dir, perp, n };
}

/**
 * The direct free kick wall's line (computeWall, and KLOCKOWA PIANKA SĘDZIEGO: game/referee.js and
 * scene/refSpray.js rebuild it from the set piece snapshot): from the ball toward the near half of the goal
 * on the line x = goalX, `side` = the near post's world z sign. { center, dir, perp, dist } (dist: ball to
 * the wall's centre, WALL_DIST or less close to the goal line).
 */
export function freeKickWallLine(ball, goalX, side) {
  const a = Math.sign(goalX) || 1;
  const s = side < 0 ? -1 : 1;
  const aimPt = { x: goalX, z: s * PITCH.GOAL_HALF_WIDTH * T.WALL_AIM_NEAR };
  const dir = norm(aimPt.x - ball.x, aimPt.z - ball.z);
  const depth = (goalX - ball.x) * a;
  const wd = Math.min(T.WALL_DIST, Math.max(2.5, (depth - 1.5) / Math.max(0.2, Math.abs(dir.x))));
  return {
    center: { x: ball.x + dir.x * wd, z: ball.z + dir.z * wd },
    dir,
    perp: { x: -dir.z, z: dir.x },
    dist: wd,
  };
}

// KLOCKOWA PIANKA SĘDZIEGO (vanishing spray): where the referee marks the turf
export const SPRAY_LINE = Object.freeze({
  FRONT: 0.55, // the arc this far in front of the wall's line (the side of the ball: just before the boots)
  MARGIN: 0.7, // past each end of the wall
  QUICK_RANGE: 25, // a quick free kick this close to the goal centre gets its line too (POWROTY: ~23)
  QUICK_MIN_DEPTH: 5,
  QUICK_BACK: 0.35, // ...at the distance the defenders keep (FK_MIN_DIST) less this
  QUICK_HALF: 1.7, // half its length
  SAME_SPOT: 1.5, // the same set piece while its ball stays this close (an online ball jitters a little)
});

/**
 * The spray's line for the set piece in this match state, or null: an arc round the ball (its centre) at
 * `radius`, from -halfAngle to +halfAngle about `dir` (perp = dir turned +90°). A direct free kick: in front
 * of the wall (radius = the wall's distance less FRONT). A quick one near goal: at the distance the defenders
 * keep, toward the goal centre. Built only from the snapshot (setPieceSnapshot, sidesSnapshot, the ball), so
 * offline, online and in a replay it is the same line.
 */
export function freeKickSprayLine(state) {
  const sp = state?.setPiece;
  if (!sp || sp.noSpray || state.phase !== 'set_piece') return null;
  const S = SPRAY_LINE;
  if (sp.type === 'free_kick' && sp.shot?.restPos && Number.isFinite(sp.shot.goalX)) {
    const ball = { x: Number(sp.shot.restPos.x) || 0, z: Number(sp.shot.restPos.z) || 0 };
    const n = clamp(Array.isArray(sp.shot.wallIds) && sp.shot.wallIds.length ? sp.shot.wallIds.length : 2, 1, 3);
    const side = sp.shot.wallSide || Math.sign(ball.z) || 1;
    const w = freeKickWallLine(ball, sp.shot.goalX, side);
    const radius = Math.max(1.8, w.dist - S.FRONT);
    const half = ((n - 1) / 2) * T.WALL_SPACING + T.WALL_BODY_R + S.MARGIN;
    return { kind: 'wall', type: sp.type, team: sp.team, ball, dir: w.dir, perp: w.perp, radius, halfAngle: Math.min(1.2, half / radius), wallDist: w.dist, n };
  }
  if (sp.type === 'free_kick_quick' && sp.stage === 'placed' && state.ball?.pos) {
    const ball = { x: Number(state.ball.pos.x) || 0, z: Number(state.ball.pos.z) || 0 };
    const a = state.attackDir?.[sp.team] ?? (sp.team === 'red' ? 1 : -1);
    const gx = (a < 0 ? -1 : 1) * PITCH.HALF_LENGTH;
    const depth = (gx - ball.x) * (a < 0 ? -1 : 1);
    if (depth < S.QUICK_MIN_DEPTH || Math.hypot(gx - ball.x, ball.z) > S.QUICK_RANGE) return null;
    const dir = norm(gx - ball.x, -ball.z);
    const radius = T.FK_MIN_DIST - S.QUICK_BACK;
    return { kind: 'quick', type: sp.type, team: sp.team, ball, dir, perp: { x: -dir.z, z: dir.x }, radius, halfAngle: S.QUICK_HALF / radius, wallDist: T.FK_MIN_DIST, n: 0 };
  }
  return null;
}

/**
 * KLOCKOWA PIANKA: seconds before this free kick may be taken (the referee still painting its line), 0 = free.
 * The line's moment is noted the first frame it exists (the same snapshot data the referee reads).
 */
function sprayHoldLeft(engine, sp) {
  if (sp.noSpray || (sp.type !== 'free_kick' && sp.type !== 'free_kick_quick')) return 0;
  if (sp.sprayAt == null) {
    const state = {
      phase: 'set_piece',
      setPiece: setPieceSnapshot(sp),
      ball: engine.ball,
      attackDir: { red: attackDir('red'), blue: attackDir('blue') },
    };
    if (!freeKickSprayLine(state)) return 0;
    sp.sprayAt = sp.elapsed;
  }
  return Math.max(0, T.SPRAY_HOLD_SEC - (sp.elapsed - sp.sprayAt));
}

/** Two spray lines of the same set piece (same kind of kick, same side, the ball where it was). */
export function sameSprayLine(a, b) {
  return Boolean(a && b && a.type === b.type && a.team === b.team && Math.hypot(a.ball.x - b.ball.x, a.ball.z - b.ball.z) < SPRAY_LINE.SAME_SPOT);
}

/** A point of a spray line: angle `ang` (rad) along the arc, `back` toward the ball from it. */
export function sprayLinePoint(line, ang, back = 0) {
  const r = line.radius - back;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return {
    x: line.ball.x + (line.dir.x * c + line.perp.x * s) * r,
    z: line.ball.z + (line.dir.z * c + line.perp.z * s) * r,
  };
}

/** Penalty: spots outside the box and the arc, `count` of them, interleaved for the two teams. */
function penaltyRingSpots(team, zs, ballDepth = 0) {
  const gx = oppGoalX(team);
  const a = attackDir(team);
  const spotDepth = PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X;
  const behind = ballDepth > spotDepth + 3 ? ballDepth + 2 : 0; // (BLIND FUTBOL's 8 m: everyone behind the ball)
  return zs.map((z) => {
    const arc = spotDepth + Math.sqrt(Math.max(0, T.PEN_ARC_R * T.PEN_ARC_R - z * z)) + 0.4;
    const depth = Math.max(PITCH.PENALTY_DEPTH + T.PEN_BOX_CLEAR, arc, behind);
    return { x: gx - a * depth, z, label: 'edge' };
  });
}

/**
 * Every player's set-piece spot: Map id -> { x, z, label }.
 * Uses the sides helpers only, so it is correct in both halves.
 */
export function computeSetPieceLayout(players, sp, taker) {
  const team = sp.team;
  const a = attackDir(team);
  const gx = oppGoalX(team); // goal the taking team attacks (= the defending team's own goal)
  const og = ownGoalX(team);
  const spots = new Map();
  const mates = players.filter((p) => p.team === team && !p.isGK && p.id !== taker?.id);
  const opps = players.filter((p) => p.team !== team && !p.isGK);
  const myGK = players.find((p) => p.team === team && p.isGK && p.id !== taker?.id);
  const oppGK = players.find((p) => p.team !== team && p.isGK);
  const ball = sp.restPos;
  if (taker) spots.set(taker.id, { ...sp.takerSpot, label: 'taker' });

  const X = (d) => gx - a * d; // depth d in from the goal line being attacked

  if (sp.type === 'corner') {
    const s = Math.sign(ball.z) || 1;
    const attackSpots = [
      { x: X(2.4), z: s * 2.5, label: 'near_post' },
      { x: X(3.2), z: -s * 3.4, label: 'far_post' },
      { x: X(PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X + 0.2), z: -s * 0.6, label: 'spot' },
      { x: X(PITCH.PENALTY_DEPTH + 2.3), z: s * 1.6, label: 'edge' },
    ];
    const att = assignSpots(mates, attackSpots);
    att.forEach((v, k) => spots.set(k, v));
    // defenders: one guards the near post, the rest mark the box runners goal-side
    const defSpots = [
      { x: X(0.9), z: s * (PITCH.GOAL_HALF_WIDTH - 0.35), label: 'post_guard' },
      ...attackSpots.map((sp2) => markSpot(sp2, gx, 1.25)),
    ];
    const def = assignSpots(opps, defSpots);
    def.forEach((v, k) => spots.set(k, keepAway(v, ball.x, ball.z, T.CORNER_MIN_DIST)));
    if (oppGK) spots.set(oppGK.id, { x: gx - a * 0.55, z: s * 0.9, label: 'gk_line' });
    if (myGK) {
      const k = computeKeeperSetPosition(myGK, ball.x, ball.z);
      spots.set(myGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else if (sp.type === 'throw_in') {
    const s = Math.sign(ball.z) || 1;
    const lim = PITCH.HALF_LENGTH - 2.5;
    const options = [
      { x: clamp(ball.x + a * 7.0, -lim, lim), z: s * (PITCH.HALF_WIDTH - 2.8), label: 'line' },
      { x: clamp(ball.x + a * 1.0, -lim, lim), z: s * (PITCH.HALF_WIDTH - 8.5), label: 'infield' },
      { x: clamp(ball.x - a * 6.5, -lim, lim), z: s * (PITCH.HALF_WIDTH - 4.2), label: 'back' },
    ];
    const opt = assignSpots(mates, options);
    opt.forEach((v, k) => spots.set(k, v));
    const pseudoBall = { pos: { x: ball.x, y: BALL_RADIUS, z: ball.z } };
    const pseudoOwner = { id: taker?.id ?? null, team, pos: { x: sp.takerSpot.x, z: sp.takerSpot.z } };
    const allMates = players.filter((p) => p.team === team);
    const allOpps = players.filter((p) => p.team !== team);
    for (const m of mates) {
      if (spots.has(m.id)) continue;
      const t = computeTacticalTarget(m, pseudoBall, pseudoOwner, allMates, allOpps);
      spots.set(m.id, { x: t.x, z: t.z, label: 'shape' });
    }
    // opponents: every man the throw can go to is marked goal-side, the most dangerous (nearest the goal)
    // first: tight near the goal, looser up the pitch; a spare man covers in front of the goal; all off the
    // taker. (Before, only the three short options were marked: the defenders went to the touchline and the
    // striker waited alone in the middle, quick throw or not.)
    const depth = (q) => (gx - q.x) * a; // from the goal line the throw attacks
    const receivers = mates
      .map((m) => spots.get(m.id))
      .filter(Boolean)
      .sort((p, q) => Math.hypot(gx - p.x, p.z) - Math.hypot(gx - q.x, q.z));
    const marks = receivers
      .slice(0, opps.length)
      .map((r) => markSpot(r, gx, depth(r) < T.THROW_MARK_NEAR ? T.THROW_MARK_TIGHT : T.THROW_MARK_LOOSE));
    const markers = assignSpots(opps, marks);
    const deepest = receivers.length ? depth(receivers[0]) : PITCH.HALF_LENGTH;
    let cover = { x: X(clamp(deepest - T.THROW_COVER_BEHIND, 6.5, 16)), z: ball.z * 0.2, label: 'cover' };
    for (const o of opps) {
      let t = markers.get(o.id);
      if (!t && cover) {
        t = cover; // the spare man covers in front of the goal...
        cover = null;
      } else if (!t) {
        // ...any more of them (a man up) keep their shape
        const tt = computeTacticalTarget(o, pseudoBall, pseudoOwner, allOpps, allMates);
        t = { x: tt.x, z: tt.z, label: 'shape' };
      }
      spots.set(o.id, keepAway(t, sp.takerSpot.x, sp.takerSpot.z, T.THROW_MIN_DIST));
    }
    for (const gk of [myGK, oppGK]) {
      if (!gk) continue;
      const k = computeKeeperSetPosition(gk, ball.x, ball.z);
      spots.set(gk.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else if (sp.type === 'penalty') {
    // keeper on his line, everybody else outside the box and the arc (attackers / defenders interleaved)
    const attackZ = [-1.2, 3.0, -5.2, 7.0, -9.0];
    const defendZ = [1.0, -3.2, 5.2, -7.2, 9.2, -11.0];
    const ballDepth = (gx - ball.x) * a;
    const att = assignSpots(mates, penaltyRingSpots(team, attackZ.slice(0, Math.max(1, mates.length)), ballDepth));
    att.forEach((v, k) => spots.set(k, v));
    const def = assignSpots(opps, penaltyRingSpots(team, defendZ.slice(0, Math.max(1, opps.length)), ballDepth));
    def.forEach((v, k) => spots.set(k, v));
    if (oppGK) spots.set(oppGK.id, { x: gx - a * T.PEN_GK_LINE, z: 0, label: 'gk_line' });
    if (myGK) {
      const k = computeKeeperSetPosition(myGK, ball.x, ball.z);
      spots.set(myGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else if (sp.type === 'free_kick') {
    // the wall: the defenders nearest to its spots; the rest mark the box runners goal-side
    const wall = sp.wall;
    const wallMap = assignSpots(opps, wall.spots);
    wallMap.forEach((v, k) => spots.set(k, v));
    sp.wallIds = Array.from(wallMap.keys());
    const s = wall.side;
    const perpShort = norm(-sp.defaultAim.z, sp.defaultAim.x);
    const shortSide = Math.sign(perpShort.z * -ball.z) || 1; // the short option stands infield
    // DWÓCH PRZY PIŁCE: the nearest outfielder after the taker stands beside the ball on the far side of the
    // taker's line: the decoy for the step-over (startDummy) and the short option. Only with a man to spare.
    sp.decoyId = null;
    const fit = mates.filter((m) => !m.sentOff && !m.offPitch);
    if (fit.length >= 2) {
      const decoy = fit.reduce((b, m) => (dist2(m.pos, ball) < dist2(b.pos, ball) ? m : b));
      sp.decoyId = decoy.id;
      spots.set(decoy.id, { ...dummyGeometry(sp).spot, label: 'decoy' });
    }
    const attackSpots = [
      { x: X(3.6), z: -s * 2.2, label: 'far_post' },
      { x: X(PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X), z: -s * 0.4, label: 'spot' },
      { x: X(4.2), z: s * 1.4, label: 'near_post' },
      {
        x: clamp(ball.x + perpShort.x * shortSide * 3.2 - a * 0.8, -PITCH.HALF_LENGTH + 1.5, PITCH.HALF_LENGTH - 1.5),
        z: clamp(ball.z + perpShort.z * shortSide * 3.2, -PITCH.HALF_WIDTH + 1.5, PITCH.HALF_WIDTH - 1.5),
        label: 'short',
      },
      { x: X(PITCH.PENALTY_DEPTH + 2.0), z: -s * 5.0, label: 'edge' },
    ];
    // (with a decoy he is the short option: the others go into the box)
    const att = sp.decoyId
      ? assignSpots(
          mates.filter((m) => m.id !== sp.decoyId),
          attackSpots.filter((x) => x.label !== 'short')
        )
      : assignSpots(mates, attackSpots);
    att.forEach((v, k) => spots.set(k, v));
    const rest = opps.filter((o) => !wallMap.has(o.id));
    const marks = assignSpots(
      rest,
      attackSpots.filter((x) => x.label !== 'short').map((x) => markSpot(x, gx, 1.1))
    );
    for (const o of rest) {
      const t = marks.get(o.id) || { x: X(2.0), z: -s * 1.0, label: 'post' };
      spots.set(o.id, keepAway(t, ball.x, ball.z, T.FK_MIN_DIST));
    }
    if (oppGK) {
      const k = computeKeeperSetPosition(oppGK, ball.x, ball.z);
      // shade toward the side the wall does not cover
      spots.set(oppGK.id, { x: k.x, z: clamp(k.z - s * T.FK_GK_SHADE, -2.8, 2.8), label: 'gk' });
    }
    if (myGK) {
      const k = computeKeeperSetPosition(myGK, ball.x, ball.z);
      spots.set(myGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else if (sp.type === 'free_kick_quick') {
    // a quick restart: both teams keep their shape, a short option offers himself, opponents 6 m off
    const pseudoBall = { pos: { x: ball.x, y: BALL_RADIUS, z: ball.z } };
    const pseudoOwner = { id: taker?.id ?? null, team, pos: { x: sp.takerSpot.x, z: sp.takerSpot.z } };
    const allMates = players.filter((p) => p.team === team);
    const allOpps = players.filter((p) => p.team !== team);
    const lim = PITCH.HALF_LENGTH - 2.5;
    const sz = ball.z > 0 ? -1 : 1;
    const short = [
      { x: clamp(ball.x + a * 4.5, -lim, lim), z: clamp(ball.z + sz * 6.5, -PITCH.HALF_WIDTH + 2, PITCH.HALF_WIDTH - 2), label: 'short' },
    ];
    const sm = assignSpots(mates, short);
    sm.forEach((v, k) => spots.set(k, v));
    for (const m of mates) {
      if (spots.has(m.id)) continue;
      const t = computeTacticalTarget(m, pseudoBall, pseudoOwner, allMates, allOpps);
      spots.set(m.id, { x: t.x, z: t.z, label: 'shape' });
    }
    for (const o of opps) {
      const tt = computeTacticalTarget(o, pseudoBall, pseudoOwner, allOpps, allMates);
      spots.set(o.id, keepAway({ x: tt.x, z: tt.z, label: 'shape' }, ball.x, ball.z, T.FK_MIN_DIST));
    }
    for (const gk of [myGK, oppGK]) {
      if (!gk) continue;
      const k = computeKeeperSetPosition(gk, ball.x, ball.z);
      spots.set(gk.id, { x: k.x, z: k.z, label: 'gk' });
    }
  } else {
    // goal kick: the team spreads out wide / high, the opponents leave the penalty area
    const D = (d) => og + a * d; // depth d out from the taking team's own goal line
    const spread = [
      { x: D(PITCH.PENALTY_DEPTH + 2.2), z: -12.5, label: 'wide_back' },
      { x: D(PITCH.PENALTY_DEPTH + 2.2), z: 12.5, label: 'wide_back' },
      { x: D(21.5), z: -14.5, label: 'wide_high' },
      { x: D(21.5), z: 14.5, label: 'wide_high' },
      { x: D(PITCH.HALF_LENGTH + 2.5), z: ball.z * 0.5, label: 'high' },
    ];
    const own = assignSpots(mates, spread);
    own.forEach((v, k) => spots.set(k, v));
    const press = { x: D(PITCH.PENALTY_DEPTH + 1.8), z: ball.z * 0.5, label: 'press' };
    const defSpots = [press, ...spread.map((s2) => markSpot(s2, gx, 2.4))];
    const def = assignSpots(opps, defSpots);
    const boxDepth = PITCH.PENALTY_DEPTH + 1.0;
    const boxHalfW = PITCH.PENALTY_HALF_WIDTH + 1.0;
    def.forEach((v, k) => {
      let t = v;
      if ((t.x - og) * a < boxDepth && Math.abs(t.z) < boxHalfW) t = { ...t, x: og + a * (boxDepth + 0.4) };
      spots.set(k, t);
    });
    if (oppGK) {
      const k = computeKeeperSetPosition(oppGK, ball.x, ball.z);
      spots.set(oppGK.id, { x: k.x, z: k.z, label: 'gk' });
    }
  }

  // anyone left without a spot (should not happen): hold the current position
  for (const p of players) {
    if (!spots.has(p.id)) spots.set(p.id, { x: p.pos.x, z: p.pos.z, label: 'hold' });
  }
  // clamp everything except the taker (he may stand outside the lines)
  for (const [id, s2] of spots) {
    if (taker && id === taker.id) continue;
    const c = clampToPitch(s2, 1.0);
    if (s2.label === 'gk_line') c.x = clamp(s2.x, -PITCH.HALF_LENGTH + 0.1, PITCH.HALF_LENGTH - 0.1); // a keeper stands ON his line
    spots.set(id, c);
  }
  return spots;
}

/**
 * Called by MatchEngine._setupSetPiece. Players keep their velocity (no teleport, no freeze);
 * returns the engine's this.setPiece object.
 */
export function beginSetPiece(engine, oob) {
  clearLiveSetPiece(engine);
  const players = engine.players;
  // a foul far from goal is a quick free kick (plays like the other set pieces)
  if (oob.type === 'free_kick') oob = { ...oob, type: freeKickKind(oob.team, oob.pos) };
  const taker = pickSetPieceTaker(players, oob);
  // BLIND FUTBOL: the penalty from 6 m, the accumulated-fouls one from 8 m (oob.spotX, fouls.js)
  const geo = restartGeometry(engine.blind ? blindRestart(oob) : oob);
  const ball = engine.ball;

  ball.ownerId = null;
  ball.shotInFlight = false;
  ball.shotTeam = null;
  ball.lastShotTeam = null; // a restart: earlier shots no longer count for own-goal attribution
  ball.lastShotPlayer = null;
  ball.passTargetId = null;
  ball.curve = 0;

  for (const p of players) {
    p.hasBall = false;
    p.jockey = false;
    p.isPassTarget = false;
    p.gkHoldTimer = 0;
    p.gkPose = null;
    p.boundsPad = 0;
  }
  if (taker && oob.type === 'corner') taker.boundsPad = T.CORNER_BOUNDS_PAD;

  const sp = {
    type: oob.type,
    // In 1979 neither the referee nor the clock should wait for a spray line.
    noSpray: Boolean(engine.retro), // (1979, 1932: no vanishing spray yet)
    team: oob.team,
    takerId: taker ? taker.id : null,
    pos: { x: geo.ball.x, z: geo.ball.z }, // restart spot (where the ball will rest)
    restPos: { x: geo.ball.x, z: geo.ball.z },
    takerSpot: geo.taker,
    runupDist: geo.runup || 0, // penalty / direct free kick: the taker waits this far behind the ball
    defaultAim: geo.aim,
    aim: { ...geo.aim },
    elapsed: 0,
    outRoll: oob.foul ? T.FOUL_ROLL_SEC : T.OUT_ROLL_SEC,
    foul: oob.foul || null,
    stage: 'out', // 'out' -> 'toss' -> 'placed'
    toss: null,
    takerSet: false,
    ready: false,
    readyElapsed: 0,
    idleSec: 0,
    aiTakeAt: T.AI_TAKE_MIN + Math.random() * (T.AI_TAKE_MAX - T.AI_TAKE_MIN),
    aiPlan: null,
    react: new Map(),
    spots: null,
    wall: null,
    wallIds: [],
    // penalty / direct free kick (isShotSetPiece)
    goalX: oppGoalX(oob.team),
    kick: null,
    dive: 0, // blue penalty: the red keeper's pick (world z sign, 0 = stay in the middle)
    diveScreen: 0, // same, as seen on screen (-1 left, +1 right)
    runup: null,
    preview: null,
    previewKey: '',
  };
  if (sp.type === 'free_kick') {
    sp.wall = computeWall(sp.team, sp.restPos, players.filter((p) => p.team !== sp.team && !p.isGK).length);
  }
  if (sp.type === 'penalty') {
    // the line he waits and runs up on (independent of where he shoots: aimTaker / startRunup)
    sp.approach = norm(sp.restPos.x - geo.taker.x, sp.restPos.z - geo.taker.z, geo.aim.x, geo.aim.z);
  }
  if (isShotSetPiece(sp)) {
    const [lo, hi] = sp.type === 'penalty' ? T.PEN_SWEET : T.FK_SWEET;
    sp.kick = {
      z: sp.type === 'penalty' ? 0 : -(sp.wall?.side || 1) * 1.9, // free kick: start on the side the wall leaves open
      y: sp.type === 'penalty' ? 0.9 : 1.6,
      curl: 0,
      charging: false,
      power: 0,
      overT: 0,
      sweet: [lo, hi],
      curlHeld: true, // a button still held from open play is not a curl press
      low: false, // PŁASKI STRZAŁ POD MUREM (free kick): along the grass, under a wall that jumps
    };
    const wait = sp.type === 'penalty' ? T.PEN_AI_WAIT : T.FK_AI_WAIT;
    sp.aiTakeAt = wait[0] + Math.random() * (wait[1] - wait[0]);
  }
  sp.spots = computeSetPieceLayout(players, sp, taker);
  if (engine.blind && sp.type === 'corner') placeCornerPartner(players, sp, taker);
  // KROKODYL ZA MUREM: an AI-defended wall may lay one from the start (he takes his place behind it as they regroup)
  sp.croc = null;
  sp.crocRev = 0;
  if (sp.type === 'free_kick') aiCrocDecide(engine, sp);
  // BRAMKARZ W POLE KARNE (keeperUp.js): late, one goal down — the offer; a keeper already up stays / heads home
  offerKeeperUp(engine, sp);

  for (const p of players) {
    // players mid-tackle / stunned / diving finish that first, everybody else reacts after a short beat
    let r = T.REACT_MIN + Math.random() * (T.REACT_MAX - T.REACT_MIN);
    if (p.id === sp.takerId) r *= 0.5;
    r = Math.max(r, p.tackleTimer || 0, p.stunTimer || 0, p.diveTimer > 0 || p.gkDownTimer > 0 ? 0.55 : 0);
    sp.react.set(p.id, r);
  }

  const isHuman = (team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');
  if (taker && isHuman(taker.team) && !taker.isGK) engine._setControlled(taker.id, taker.team);
  return sp;
}

function startToss(sp, ball) {
  const to = sp.restPos;
  const d = Math.hypot(to.x - ball.pos.x, to.z - ball.pos.z);
  if (d < 0.6 && ball.pos.y < BALL_RADIUS + 0.3) {
    sp.stage = 'placed';
    return;
  }
  sp.stage = 'toss';
  sp.toss = {
    from: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    t: 0,
    dur: clamp(T.TOSS_MIN_SEC + d * T.TOSS_SEC_PER_M, T.TOSS_MIN_SEC, T.TOSS_MAX_SEC),
    apex: Math.min(T.TOSS_APEX_MAX, T.TOSS_APEX_BASE + d * T.TOSS_APEX_PER_M),
  };
}

function stepSetPieceBall(engine, sp, taker, dt) {
  const ball = engine.ball;
  if (sp.stage === 'out') {
    stepBallPhysics(ball, dt, { checkRules: false, owner: null });
    const damp = Math.exp(-T.OUT_EXTRA_DAMP * dt);
    ball.vel.x *= damp;
    ball.vel.z *= damp;
    if (sp.elapsed >= sp.outRoll) startToss(sp, ball);
    return;
  }
  if (sp.stage === 'toss') {
    const tz = sp.toss;
    tz.t = Math.min(tz.dur, tz.t + dt);
    const u = tz.t / tz.dur;
    const to = sp.restPos;
    const px = ball.pos.x;
    const py = ball.pos.y;
    const pz = ball.pos.z;
    ball.pos.x = tz.from.x + (to.x - tz.from.x) * u;
    ball.pos.z = tz.from.z + (to.z - tz.from.z) * u;
    ball.pos.y = Math.max(BALL_RADIUS, tz.from.y + (BALL_RADIUS - tz.from.y) * u + 4 * tz.apex * u * (1 - u));
    // velocity for the ball's visual spin
    ball.vel.x = (ball.pos.x - px) / Math.max(dt, 1e-4);
    ball.vel.y = (ball.pos.y - py) / Math.max(dt, 1e-4);
    ball.vel.z = (ball.pos.z - pz) / Math.max(dt, 1e-4);
    if (u >= 1) {
      sp.stage = 'placed';
      ball.vel.x = 0;
      ball.vel.y = 0;
      ball.vel.z = 0;
    }
    return;
  }
  // placed
  ball.vel.x = 0;
  ball.vel.y = 0;
  ball.vel.z = 0;
  if (sp.type === 'throw_in' && sp.takerSet && taker && !engine.amp) { // (AMP FUTBOL: a kick-in, on the line)
    // in the taker's hands, at chest height in front of him
    const fx = Math.sin(taker.yaw);
    const fz = Math.cos(taker.yaw);
    const k = 1 - Math.exp(-14 * dt);
    ball.pos.x += (taker.pos.x + fx * T.THROW_HOLD_FWD - ball.pos.x) * k;
    ball.pos.y += (T.THROW_HOLD_Y - ball.pos.y) * k;
    ball.pos.z += (taker.pos.z + fz * T.THROW_HOLD_FWD - ball.pos.z) * k;
  } else {
    ball.pos.x = sp.restPos.x;
    ball.pos.y = BALL_RADIUS;
    ball.pos.z = sp.restPos.z;
  }
}

function coast(p, dt) {
  const k = Math.exp(-T.COAST_DAMP * dt);
  p.vel.x *= k;
  p.vel.z *= k;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (p.speed > 0.35) p.yaw = lerpAngle(p.yaw, yawFromDir(p.vel.x, p.vel.z, p.yaw), 1 - Math.exp(-8 * dt));
  if (p.kickTimer <= 0 && p.tackleTimer <= 0 && p.diveTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
}

function stand(p, faceX, faceZ, dt) {
  const k = Math.exp(-14 * dt);
  p.vel.x *= k;
  p.vel.z *= k;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (p.speed < 0.15) {
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
  }
  p.yaw = lerpAngle(p.yaw, yawFromDir(faceX - p.pos.x, faceZ - p.pos.z, p.yaw), 1 - Math.exp(-9 * dt));
  if (p.kickTimer <= 0 && p.tackleTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
  p.stamina = clamp(p.stamina + 0.31 * dt, 0, 1);
}

function movePlayers(engine, sp, taker, dt) {
  const ballPos = engine.ball.pos;
  for (const p of engine.players) {
    if (p.scripted) continue;
    if (p.gkTaunt) continue; // the penalty keeper dancing on his line (stepKeeperDance)
    if (sp.dummy?.running && p.id === sp.dummy.decoyId) continue; // the decoy's step-over (stepDummy)
    const isTaker = taker && p.id === taker.id;
    // keepers caught mid-dive / on the floor get up first
    if (p.diveTimer > 0 || p.gkDownTimer > 0) {
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      p.gkDownTimer = Math.max(0, (p.gkDownTimer || 0) - dt);
      p.gkDiveElapsed = (p.gkDiveElapsed || 0) + dt;
      if (p.diveTimer <= 0 && p.gkDownTimer <= 0) resetGoalkeeperState(p);
      coast(p, dt);
      continue;
    }
    const r = sp.react.get(p.id) || 0;
    if (r > 0) {
      sp.react.set(p.id, r - dt);
      coast(p, dt);
      continue;
    }
    if (isTaker && (sp.takerSet || sp.runup)) continue; // driven by the aim / run-up code
    const spot = sp.spots.get(p.id);
    if (!spot) continue;
    const d = Math.hypot(spot.x - p.pos.x, spot.z - p.pos.z);
    // face the ball once there (taker: his aim)
    const face = isTaker
      ? { x: sp.restPos.x + sp.defaultAim.x * 6, z: sp.restPos.z + sp.defaultAim.z * 6 }
      : { x: ballPos.x, z: ballPos.z };
    if (d < 0.35) {
      stand(p, face.x, face.z, dt);
      continue;
    }
    const hurry = isTaker && sp.elapsed > T.TAKER_HURRY_SEC;
    movePlayerToward(p, spot.x, spot.z, dt, {
      sprint: d > T.SPRINT_DIST || spot.run || (isTaker && d > 2.5),
      speedMult: hurry ? 1.35 : spot.run ? 1.05 : d < 3 ? 0.8 : isTaker ? 1.06 : 1.0,
      arrivalRadius: isTaker ? 0.25 : 0.4,
      facePoint: face,
    });
  }
}

/** Live pass target for the aim (same picker as open play). kind: 'ground' | 'lob' | 'through'. */
function pickTarget(engine, taker, aim, kind) {
  const mates = engine.players.filter((p) => p.team === taker.team);
  const opps = engine.players.filter((p) => p.team !== taker.team);
  return findBestPassTarget(taker, mates, opps, aim.x, aim.z, {
    allowGK: Boolean(keeperUpTarget(engine, taker.team)), // the keeper up in the box is a target too
    isLob: kind === 'lob',
    preferForward: kind === 'through',
    minDist: 2.5,
    // a cross into the box (sp.crossIn, comebackMode.js): the stick picks the man, as in open play
    aimed: Boolean(engine.setPiece?.crossIn),
  });
}

/** Aim must point into the pitch (throw-in / corner); goal kick: anywhere forward-ish; quick free kick: any. */
function constrainAim(sp, x, z) {
  const n = norm(x, z, sp.defaultAim.x, sp.defaultAim.z);
  const d = n.x * sp.defaultAim.x + n.z * sp.defaultAim.z;
  const minDot = sp.type === 'corner' ? 0.05 : sp.type === 'throw_in' ? 0.0 : sp.type === 'free_kick_quick' ? -1.01 : -0.2;
  if (d >= minDot) return n;
  // fold back onto the edge of the allowed cone
  const px = n.x - sp.defaultAim.x * (d - minDot);
  const pz = n.z - sp.defaultAim.z * (d - minDot);
  return norm(px, pz, sp.defaultAim.x, sp.defaultAim.z);
}

/** The taker lines up behind a ball on the ground (corner / goal kick) or turns with it in his hands. */
function aimTaker(sp, taker, aim, dt) {
  taker.yaw = lerpAngle(taker.yaw, yawFromDir(aim.x, aim.z, taker.yaw), 1 - Math.exp(-10 * dt));
  if (sp.type !== 'throw_in') {
    const behind = sp.runupDist || T.TAKER_BEHIND;
    const tx = sp.restPos.x - aim.x * behind;
    const tz = sp.restPos.z - aim.z * behind;
    const k = 1 - Math.exp(-7 * dt);
    const nx = taker.pos.x + (tx - taker.pos.x) * k;
    const nz = taker.pos.z + (tz - taker.pos.z) * k;
    taker.vel.x = (nx - taker.pos.x) / Math.max(dt, 1e-4);
    taker.vel.z = (nz - taker.pos.z) / Math.max(dt, 1e-4);
    taker.pos.x = nx;
    taker.pos.z = nz;
  } else {
    taker.vel.x = 0;
    taker.vel.z = 0;
  }
  taker.speed = Math.hypot(taker.vel.x, taker.vel.z);
  if (taker.kickTimer <= 0) taker.animState = taker.speed < 0.55 ? 'idle' : 'run';
}

/** AI choice (blue, or red's auto-take): mirrors the old instant-release logic, with a little variety. */
function planAiTake(engine, sp, taker) {
  const mates = engine.players.filter((p) => p.team === taker.team && p.id !== taker.id && !p.isGK);
  const opps = engine.players.filter((p) => p.team !== taker.team);
  const a = attackDir(taker.team);
  const upKeeper = keeperUpTarget(engine, taker.team);
  // BLIND FUTBOL: mostly two at the ball (one touches, the other goes), now and then a cross for a volley
  if (sp.type === 'corner' && engine.blind) {
    const w = T.BLIND_CORNER;
    const r = Math.random() * (w.tap + w.near + w.far);
    return { kind: 'routine', id: r < w.tap ? 'tap' : r < w.tap + w.near ? 'near' : 'far' };
  }
  if (sp.type === 'corner') {
    // the keeper came up for it: a post routine, the lob goes to him
    if (upKeeper) return { kind: 'routine', id: Math.random() < 0.5 ? 'near' : 'far' };
    // a routine (near post / far post / short): the human defending sees the variety
    if (!mates.length) return { kind: 'lob', target: null };
    const w = T.AI_CORNER_ROUTINE;
    const r = Math.random() * (w.near + w.far + w.short);
    return { kind: 'routine', id: r < w.near ? 'near' : r < w.near + w.far ? 'far' : 'short' };
  }
  if (sp.type === 'goal_kick') {
    const target = findBestPassTarget(taker, engine.players.filter((p) => p.team === taker.team), opps, a, 0, {
      allowGK: false,
      preferForward: true,
      minDist: 7.0,
      maxDist: 36.0,
    });
    const far = target && dist2(target.pos, taker.pos) > 17;
    return { kind: far ? 'lob' : 'ground', target };
  }
  if (upKeeper && sp.type === 'free_kick_quick') return { kind: 'lob', target: upKeeper };
  const target = findBestPassTarget(
    taker,
    engine.players.filter((p) => p.team === taker.team),
    opps,
    sp.defaultAim.x,
    sp.defaultAim.z,
    { allowGK: false, preferForward: true, minDist: 3.0, maxDist: 26.0 }
  );
  const far = target && dist2(target.pos, taker.pos) > 15;
  return { kind: far ? 'lob' : 'ground', target };
}

/** Hands the defending human the outfielder best placed to defend (never a wall player mid-jump). */
function handControlToDefender(engine, ref, exclude = [], team = 'red') {
  if (engine.isHumanTeam && !engine.isHumanTeam(team)) return;
  let best = null;
  let bestD = Infinity;
  for (const p of engine.players) {
    if (p.team !== team || p.isGK || exclude.includes(p.id)) continue;
    const d = dist2(p.pos, ref);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) engine._setControlled(best.id, team);
}

/** Play the ball: the set piece ends and the ball is live from this touch. */
function takeSetPiece(engine, sp, taker, kind, target, { human = false, aimPoint = null } = {}) {
  releaseDummy(engine, sp);
  handOverCroc(engine, sp, false); // KROKODYL ZA MUREM: no shot after all, up he gets
  engine.setPiece = null;
  engine.phase = 'playing';
  engine.passTargetId = null;
  if (engine.passTargetIds) {
    engine.passTargetIds.red = null;
    engine.passTargetIds.blue = null;
  }
  taker.gkPose = null;
  taker.boundsPad = 0;
  for (const p of engine.players) {
    p.hasBall = false;
    p.isPassTarget = false;
  }
  const ball = engine.ball;
  ball.pickupCooldown = 0;
  if (sp.type !== 'throw_in') {
    ball.pos.y = BALL_RADIUS;
  }
  const isGK = sp.type === 'goal_kick';
  const acc = human ? 0.95 : engine.difficulty?.aiPassAccuracy ?? 0.93;
  // dead ball: the delivery winds up like any kick, the ball pinned on its spot till contact (kickWind.js)
  // A corner / free kick into the box in the air starts the header duel (timing QTE when a human is in it) once
  // the ball is really on its way: with the wind-up it leaves the boot a beat after this call (kickWind.js runs
  // afterLaunch on the contact frame), and the duel is planned from the ball's flight.
  // (sp.crossIn: a quick free kick played as a cross into the box — POWROTY NA REYMONTA, game/comebackMode.js)
  const crossIn = sp.type === 'corner' || sp.type === 'free_kick' || Boolean(sp.crossIn);
  const headerDuel = kind === 'lob' && crossIn;
  const afterLaunch = headerDuel ? () => startHeaderDuel(engine, { setPieceType: sp.type }) : null;
  const dead = { setPiece: true, throwIn: sp.type === 'throw_in' && !engine.amp, afterLaunch }; // (AMP FUTBOL: kicked in)
  if (kind === 'lob') {
    engine._executeLobPass(taker, target, {
      accuracy: acc,
      isCorner: crossIn,
      cornerLoft: sp.routine?.loft,
      isGKDistribution: isGK,
      aimPoint, // a routine: where the runner meets it
      ...dead,
    });
  } else if (kind === 'through') {
    engine._executeThroughPass(taker, target, { accuracy: acc, ...dead });
  } else {
    engine._executeGroundPass(taker, target, { accuracy: human ? 0.96 : acc, isGKDistribution: isGK, ...dead });
  }
  // Hand the defending human(s) the defender best placed for the delivery
  const defTeam = taker.team === 'red' ? 'blue' : 'red';
  handControlToDefender(engine, target ? target.pos : ball.pos, [], defTeam);
  engine._emitEvent({
    type: 'set_piece_taken',
    setPieceType: sp.type,
    team: sp.team,
    kind,
    playerId: taker.id,
    routine: sp.routine ? sp.routine.id : null,
  });
  // no wind-up (launched at once): the header duel starts now, else on the contact frame
  if (afterLaunch && !taker.kickWind) afterLaunch();
}

// ---------------------------------------------------------------------------------------------------
// Routines (schematy): corners and direct free kicks
// ---------------------------------------------------------------------------------------------------

/** Routine menu per set-piece type; key = the action that picks it (S pass / A lob / W through / D shoot). */
export const SET_PIECE_ROUTINES = Object.freeze({
  corner: Object.freeze([
    Object.freeze({ id: 'near', label: 'Bliższy słupek', key: 'pass' }),
    Object.freeze({ id: 'far', label: 'Dalszy słupek', key: 'lob' }),
    Object.freeze({ id: 'short', label: 'Krótko', key: 'through' }),
  ]),
  // BLIND FUTBOL's corner: a team-mate stands at the ball (placeCornerPartner); 'tap' plays it to him and he
  // is away with it, else a cross that drops for a volley
  blind_corner: Object.freeze([
    Object.freeze({ id: 'tap', label: 'Trąć i rusz', key: 'pass' }),
    Object.freeze({ id: 'near', label: 'Bliższy słupek', key: 'through' }),
    Object.freeze({ id: 'far', label: 'Dalszy słupek', key: 'lob' }),
  ]),
  free_kick: Object.freeze([
    Object.freeze({ id: 'shot', label: 'Strzał', key: 'shoot' }),
    Object.freeze({ id: 'cross_run', label: 'Dośrodkowanie na wbiegającego', key: 'lob' }),
    Object.freeze({ id: 'short_shot', label: 'Krótko i strzał z dystansu', key: 'pass' }),
    // DWÓCH PRZY PIŁCE: the decoy steps over the ball (once per free kick; the kick itself is still to come)
    Object.freeze({ id: 'dummy', label: 'Zmyłka', key: 'skill' }),
  ]),
});

export function routineLabel(type, id) {
  const list = type === 'corner' ? [...SET_PIECE_ROUTINES.corner, ...SET_PIECE_ROUTINES.blind_corner] : SET_PIECE_ROUTINES[type];
  return list?.find((r) => r.id === id)?.label || '';
}

// Whip the near-post delivery in earlier. Give the far-post runner
// time to get across his marker and let the ball curl back towards goal.
function lobContact(from, to, loft, curve, contactY = T.ROUTINE_CONTACT_Y) {
  const { vx, vy, vz } = computeLobVelocity(from.x, from.z, to.x, to.z, loft);
  const offset = 0.85 / (Math.hypot(vx, vz) || 1);
  return predictHeaderContact({
    pos: { x: from.x + vx * offset, y: BALL_RADIUS, z: from.z + vz * offset },
    vel: { x: vx, y: vy, z: vz }, curve, topSpin: -1,
  }, contactY) ?? { ...to, t: 0.75 };
}

/** Aim point so the lob meets a runner at `dest` at `contactY` (heading height): { aim, contact }. */
function lobAimFor(from, dest, loft, curve, contactY) {
  let aim = { x: dest.x, z: dest.z };
  let c = lobContact(from, aim, loft, curve, contactY);
  for (let i = 0; i < 5; i++) {
    aim = clampToPitch({ x: aim.x + (dest.x - c.x), z: aim.z + (dest.z - c.z) }, 0.3);
    c = lobContact(from, aim, loft, curve, contactY);
  }
  return { aim, contact: c };
}

/** The team-mate who makes the run: about RUN_D away (a real run), preferring the given layout labels. */
function pickRunner(sp, mates, dest, prefer, short) {
  let best = null;
  let bestS = Infinity;
  for (const m of mates) {
    const lab = sp.spots.get(m.id)?.label;
    const d = dist2(m.pos, dest);
    let s = short ? d : Math.abs(d - 6) + (d < 2.5 ? 4 : 0) + (d > 13 ? 6 : 0);
    if (prefer.includes(lab)) s -= 2.5;
    if (s < bestS) {
      bestS = s;
      best = m;
    }
  }
  return best;
}

/** Start a routine: the runner (and his marker) set off, the taker plays it when the run is timed (stepRoutine). */
function startRoutine(engine, sp, taker, id, { ai = false } = {}) {
  if (id === 'tap') {
    startCornerTouch(engine, sp, taker, { ai });
    return;
  }
  const team = sp.team;
  const a = attackDir(team);
  const gx = oppGoalX(team);
  const X = (d) => gx - a * d;
  const ball = sp.restPos;
  const mates = engine.players.filter((p) => p.team === team && !p.isGK && p.id !== taker.id && !p.sentOff && !p.offPitch);
  if (!mates.length) {
    if (sp.type === 'corner') takeCorner(engine, sp, taker, 'lob', null, { human: !ai });
    else takeSetPiece(engine, sp, taker, 'lob', null, { human: !ai });
    return;
  }
  const s = Math.sign(ball.z) || 1;
  let dest;
  let kind = 'lob';
  let prefer;
  let short = false;
  if (id === 'near') {
    dest = { x: X(2.1), z: s * 1.9 };
    prefer = ['spot', 'edge'];
  } else if (id === 'far') {
    dest = { x: X(3.0), z: -s * 2.6 };
    prefer = ['spot', 'edge'];
  } else if (id === 'short') {
    dest = clampToPitch({ x: ball.x - a * 3.2, z: ball.z - s * 3.8 }, 1.2);
    kind = 'ground';
    prefer = ['edge'];
    short = true;
  } else if (id === 'cross_run') {
    const ws = sp.wall?.side || s;
    dest = { x: X(3.4), z: -ws * 1.2 };
    prefer = ['edge', 'spot', 'far_post'];
  } else {
    // 'short_shot': square to the short man, a step wider and back (room for the first-time strike)
    let base = null;
    for (const m of mates) if (['short', 'decoy'].includes(sp.spots.get(m.id)?.label)) base = sp.spots.get(m.id);
    if (!base) base = { x: ball.x - a * 1.0, z: ball.z - s * 3.2 };
    const side = norm(base.x - ball.x, base.z - ball.z, 0, -s);
    dest = clampToPitch({ x: ball.x + side.x * 4.2 - a * 1.2, z: ball.z + side.z * 4.2 }, 1.5);
    kind = 'ground';
    prefer = ['short', 'decoy'];
    short = true;
  }
  // the keeper up in the box (keeperUp.js) attacks the cross himself
  const runner = (kind === 'lob' && keeperUpTarget(engine, team)) || pickRunner(sp, mates, dest, prefer, short);
  const dir = norm(dest.x - ball.x, dest.z - ball.z, sp.defaultAim.x, sp.defaultAim.z);
  if (sp.type === 'free_kick') sp.runupDist = T.TAKER_BEHIND; // he steps up to the ball to play it
  let aimPoint = null;
  const loft = id === 'near' ? 11.15 : id === 'far' ? 12.8 : 11.4;
  let runTo = dest;
  let flightT;
  if (kind === 'lob') {
    const behind = sp.type === 'corner' ? T.TAKER_BEHIND : sp.runupDist || T.TAKER_BEHIND;
    const contactY = engine.blind ? T.BLIND_CONTACT_Y : T.ROUTINE_CONTACT_Y;
    const l = lobAimFor({ x: ball.x - dir.x * behind, z: ball.z - dir.z * behind }, dest, loft, -s * a * 2.4, contactY);
    aimPoint = l.aim;
    runTo = clampToPitch({ x: l.contact.x, z: l.contact.z }, 1.0);
    flightT = l.contact.t;
  } else {
    flightT = dist2(ball, dest) / T.ROUTINE_GROUND_SPEED;
  }
  sp.spots.set(runner.id, { x: runTo.x, z: runTo.z, label: 'run', run: true });
  // his marker goes with him (goal-side; at a corner still off the ball)
  let marker = null;
  let md = Infinity;
  for (const o of engine.players) {
    if (o.team === team || o.isGK || o.sentOff || o.offPitch || sp.wallIds.includes(o.id)) continue;
    const d = dist2(o.pos, runner.pos);
    if (d < md) {
      md = d;
      marker = o;
    }
  }
  if (marker && md < 7) {
    const minD = sp.type === 'corner' ? T.CORNER_MIN_DIST : T.FK_MIN_DIST;
    const ms = keepAway(markSpot(runTo, gx, short ? 1.6 : 0.9), ball.x, ball.z, minD);
    sp.spots.set(marker.id, { ...clampToPitch(ms, 1.0), label: 'mark', run: true });
  }
  const runT = dist2(runner.pos, runTo) / T.ROUTINE_RUN_SPEED;
  const delay = clamp(runT - flightT + (kind === 'lob' ? T.ROUTINE_RUN_LEAD : 0), T.ROUTINE_MIN_DELAY, T.ROUTINE_MAX_DELAY);
  // (corner: the taker's run-up / step up to the ball ends on the delivery)
  const approach = sp.type === 'corner' ? (kind === 'lob' ? T.CORNER_RUN_SEC : T.CORNER_STEP_SEC) : 0;
  sp.routine = { id, kind, loft, runnerId: runner.id, dest: runTo, aimPoint, t: 0, deliverAt: Math.max(delay, approach), approach, ai };
  sp.aim = sp.type === 'corner' ? constrainAim(sp, dir.x, dir.z) : dir;
  if (sp.kick) sp.kick.charging = false;
  if (engine.passTargetIds) engine.passTargetIds[team] = runner.id;
  engine._emitEvent({
    type: 'set_piece_routine',
    team,
    setPieceType: sp.type,
    routine: id,
    label: routineLabel(sp.type, id),
    playerId: runner.id,
    ai,
  });
}

/** BLIND FUTBOL's corner: the nearest team-mate comes to stand at the ball, a step infield of it. */
function placeCornerPartner(players, sp, taker) {
  const ball = sp.restPos;
  let best = null;
  for (const p of players) {
    if (p.team !== sp.team || p.isGK || p.id === taker?.id || p.sentOff || p.offPitch) continue;
    if (!best || dist2(p.pos, ball) < dist2(best.pos, ball)) best = p;
  }
  if (!best) return;
  const a = attackDir(sp.team);
  const s = Math.sign(ball.z) || 1;
  sp.partnerId = best.id;
  sp.spots.set(best.id, { x: ball.x - a * 1.5, z: ball.z - s * 0.6, label: 'short' });
}

/** 'Trąć i rusz': the taker steps up and rolls it to the man beside the ball, who is away with it. */
function startCornerTouch(engine, sp, taker, { ai }) {
  const partner = engine.players.find((p) => p.id === sp.partnerId && !p.sentOff && !p.offPitch);
  if (!partner) {
    startRoutine(engine, sp, taker, 'near', { ai });
    return;
  }
  const dir = norm(partner.pos.x - sp.restPos.x, partner.pos.z - sp.restPos.z, sp.defaultAim.x, sp.defaultAim.z);
  const dest = { x: partner.pos.x, z: partner.pos.z };
  sp.routine = { id: 'tap', kind: 'ground', runnerId: partner.id, dest, aimPoint: null, t: 0, deliverAt: T.CORNER_STEP_SEC, approach: T.CORNER_STEP_SEC, ai };
  sp.aim = constrainAim(sp, dir.x, dir.z);
  if (sp.kick) sp.kick.charging = false;
  if (engine.passTargetIds) engine.passTargetIds[sp.team] = partner.id;
  engine._emitEvent({ type: 'set_piece_routine', team: sp.team, setPieceType: sp.type, routine: 'tap', label: routineLabel(sp.type, 'tap'), playerId: partner.id, ai });
}

/** A routine under way: the taker lines up on the run and plays it on time. */
function stepRoutine(engine, sp, taker, dt) {
  const r = sp.routine;
  r.t += dt;
  if (sp.runup) {
    stepRunup(engine, sp, taker, dt); // corner: on his way to the ball, plays it when he gets there
    return;
  }
  const dir = norm(r.dest.x - sp.restPos.x, r.dest.z - sp.restPos.z, sp.aim.x, sp.aim.z);
  sp.aim = sp.type === 'corner' ? constrainAim(sp, dir.x, dir.z) : dir;
  const play = () => {
    const runner = engine.players.find((p) => p.id === r.runnerId && !p.sentOff) || null;
    if (r.kind === 'lob') {
      takeSetPiece(engine, sp, taker, 'lob', runner, { human: !r.ai, aimPoint: r.aimPoint });
    } else {
      takeSetPiece(engine, sp, taker, 'ground', runner, { human: !r.ai });
      if (r.id === 'short_shot' && runner) armFirstTimeShot(engine, runner, { human: humanTeam(engine, runner.team) });
      // (two at the ball: yours is the man going with it; the computer's sets off on his run)
      if (r.id === 'tap' && runner) {
        if (humanTeam(engine, runner.team)) engine._setControlled(runner.id, runner.team);
        else startBlindRun(engine, runner);
      }
    }
  };
  if (r.approach > 0) {
    if (r.t >= r.deliverAt - r.approach) startCornerApproach(sp, taker, sp.aim, r.kind === 'lob', play);
    else aimTaker(sp, taker, sp.aim, dt);
    return;
  }
  aimTaker(sp, taker, sp.aim, dt);
  if (r.t < r.deliverAt) return;
  play();
}

// ---------------------------------------------------------------------------------------------------
// DWÓCH PRZY PIŁCE: Przeskok i Zmyłka (direct free kick)
// ---------------------------------------------------------------------------------------------------
// The decoy (sp.decoyId, computeSetPieceLayout) waits beside the ball. Zwód (R / pad R3 / right stick, touch: the
// 'Zmyłka' routine button) sends him on a quick run over the ball (a hop as he crosses it) and on past it; the
// taker keeps the ball and still has his shot / routines to play. Once per free kick. When he is over the ball:
//   - an AI wall may bite (DUMMY_BITE by difficulty, + his shooting threat): it jumps at nothing (and stands
//     flat-footed for the real kick: 'stand') or splits half a step (a gap opens); for DUMMY_FRESH_SEC, then it re-sets;
//   - a human-run wall gets the same ring as a real kick (setPieceQte.js startDummyWallQte): a press sends it up
//     at nothing ("bit": no jump left for the real kick within DUMMY_FRESH_SEC), holding firm ("held") costs nothing.
// An AI taker tries it against a human-run wall (AI_FK_DUMMY) and then shoots over a wall that bit.
// Everything is server-side state: online it travels in state.setPiece.shot.dm, state.spQte and the
// 'free_kick_dummy' event, the press itself through the ordinary input (EDGE_SKILL_PRESS).

/** Where the decoy waits, the point over the ball and where his run ends. */
function dummyGeometry(sp) {
  const ball = sp.restPos;
  const aim = sp.defaultAim;
  const perp = { x: -aim.z, z: aim.x };
  const s = sp.wall?.side || Math.sign(ball.z) || 1;
  const k = Math.sign(perp.z * -s) || 1; // the infield side (away from the near post the wall covers)
  const at = (along, side) => ({ x: ball.x + aim.x * along + perp.x * k * side, z: ball.z + aim.z * along + perp.z * k * side });
  return {
    spot: clampToPitch(at(-T.DUMMY_BACK, T.DUMMY_SIDE), 0.6),
    over: at(-0.1, 0),
    end: clampToPitch(at(T.DUMMY_PAST, -T.DUMMY_PAST_SIDE), 0.6),
  };
}

const byIdSp = (engine, id) => (id ? engine.players.find((p) => p.id === id) || null : null);

/** The step-over can be played now: a direct free kick with a decoy near the ball, not used yet. */
export function dummyAvailable(engine, sp) {
  if (!sp || sp.type !== 'free_kick' || sp.shootout || sp.dummy || sp.routine || sp.runup || !sp.decoyId) return false;
  if (!sp.wallIds?.length) return false;
  const p = byIdSp(engine, sp.decoyId);
  if (!p || p.sentOff || p.offPitch || p.scripted || p.stunTimer > 0) return false;
  return dist2(p.pos, sp.restPos) <= T.DUMMY_REACH;
}

/** A dummy that still holds the real kick back: until the decoy has cleared the ball and the wall's reaction is known. */
function dummyHolds(sp) {
  const d = sp.dummy;
  return Boolean(d && (!d.res || d.t < d.overT + T.DUMMY_STRIKE_GAP));
}

/** A wall caught out by the step-over, still not re-set (the real kick now meets it as it is). */
export function dummyCaughtWall(sp) {
  const d = sp?.dummy;
  return Boolean(d && !d.stale && (d.res === 'jump' || d.res === 'split' || d.res === 'bit'));
}

function startDummy(engine, sp, taker, { ai = false } = {}) {
  const p = byIdSp(engine, sp.decoyId);
  if (!p) return false;
  const g = dummyGeometry(sp);
  const from = { x: p.pos.x, z: p.pos.z };
  const l1 = dist2(from, g.over);
  const l2 = dist2(g.over, g.end);
  const dur = clamp((l1 + l2) / T.DUMMY_SPEED, T.DUMMY_MIN_SEC, T.DUMMY_MAX_SEC);
  const defTeam = sp.team === 'red' ? 'blue' : 'red';
  sp.dummy = {
    decoyId: p.id,
    t: 0,
    dur,
    overT: dur * (l1 / Math.max(1e-3, l1 + l2)),
    from,
    over: g.over,
    end: g.end,
    running: true,
    ai,
    humanWall: humanTeam(engine, defTeam),
    res: null, // 'jump' | 'split' | 'read' (AI wall), 'bit' | 'held' (human-run wall)
    stale: false,
    followAt: 0,
    shift: null, // split: wall id -> { from, to }
    replanned: false,
  };
  sp.idleSec = 0;
  if (sp.kick) sp.kick.charging = false;
  // a human-run wall: the same ring as a real kick, closing on the moment he is over the ball
  if (sp.dummy.humanWall) startDummyWallQte(engine, sp, sp.dummy.overT);
  return true;
}

/** The AI wall's reaction when the decoy is over the ball. */
function aiWallReact(engine, sp, d) {
  const decoy = byIdSp(engine, d.decoyId);
  const base = T.DUMMY_BITE[engine.difficultyKey] ?? T.DUMMY_BITE.normal;
  const sho = decoy?.stats?.sho ?? 70;
  const p = clamp(base + ((sho - 70) / 30) * T.DUMMY_BITE_STAT, 0.15, 0.85);
  if (Math.random() >= p) return 'read';
  const ids = sp.wallIds.filter((id) => byIdSp(engine, id));
  if (Math.random() < T.DUMMY_SPLIT_P && ids.length && sp.wall) {
    // half a step apart at one of the gaps (a lone man steps off the line to one side)
    const perp = sp.wall.perp;
    const c = sp.wall.center;
    const off = (q) => (q.x - c.x) * perp.x + (q.z - c.z) * perp.z;
    const sorted = ids.map((id) => ({ id, o: off(sp.spots.get(id) || byIdSp(engine, id).pos) })).sort((a, b) => a.o - b.o);
    let g;
    if (sorted.length === 1) g = sorted[0].o + (Math.random() < 0.5 ? -0.01 : 0.01);
    else {
      const i = Math.floor(Math.random() * (sorted.length - 1));
      g = (sorted[i].o + sorted[i + 1].o) / 2;
    }
    d.shift = {};
    for (const { id, o } of sorted) {
      const s0 = sp.spots.get(id) || byIdSp(engine, id).pos;
      const sgn = o < g ? -1 : 1;
      d.shift[id] = {
        from: { x: s0.x, z: s0.z },
        to: { x: s0.x + perp.x * sgn * T.DUMMY_SPLIT, z: s0.z + perp.z * sgn * T.DUMMY_SPLIT },
      };
    }
    return 'split';
  }
  return 'jump';
}

/** One frame of the step-over (every set-piece frame while it lasts; the decoy is driven here, not by movePlayers). */
function stepDummy(engine, sp, dt) {
  const d = sp.dummy;
  if (!d) return;
  d.t += dt;
  const p = byIdSp(engine, d.decoyId);
  if (d.running) {
    if (!p || p.sentOff || p.offPitch) d.running = false;
    else {
      const tt = Math.min(d.t, d.dur);
      let x;
      let z;
      if (tt <= d.overT) {
        const u = d.overT > 0 ? tt / d.overT : 1;
        x = d.from.x + (d.over.x - d.from.x) * u;
        z = d.from.z + (d.over.z - d.from.z) * u;
      } else {
        const u = (tt - d.overT) / Math.max(1e-3, d.dur - d.overT);
        x = d.over.x + (d.end.x - d.over.x) * u;
        z = d.over.z + (d.end.z - d.over.z) * u;
      }
      const vx = (x - p.pos.x) / Math.max(dt, 1e-4);
      const vz = (z - p.pos.z) / Math.max(dt, 1e-4);
      p.pos.x = x;
      p.pos.z = z;
      p.vel.x = vx;
      p.vel.z = vz;
      p.speed = Math.hypot(vx, vz);
      if (p.speed > 0.5) p.yaw = lerpAngle(p.yaw, yawFromDir(vx, vz, p.yaw), 1 - Math.exp(-16 * dt));
      p.animState = 'run';
      // the step over: a quick hop as he crosses the ball
      const h = (d.t - d.overT) / T.DUMMY_HOP_SEC;
      p.airY = Math.abs(h) < 0.5 ? T.DUMMY_HOP * Math.cos(Math.PI * h) : 0;
      if (d.t >= d.dur) {
        d.running = false;
        p.airY = 0;
        p.vel.x *= 0.4;
        p.vel.z *= 0.4;
        sp.spots.set(p.id, { x: d.end.x, z: d.end.z, label: 'decoy' });
      }
    }
  }
  const defTeam = sp.team === 'red' ? 'blue' : 'red';
  if (!d.res && !d.humanWall && d.t >= d.overT) {
    d.res = aiWallReact(engine, sp, d);
    d.followAt = d.t;
    engine._emitEvent({ type: 'free_kick_dummy', team: sp.team, defTeam, playerId: d.decoyId, result: d.res, ai: d.ai });
  }
  if (!d.res && d.humanWall && d.t >= d.overT + T.DUMMY_REVEAL) {
    d.res = finishDummyWallQte(engine) ? 'bit' : 'held';
    d.followAt = d.t + T.AI_DUMMY_FOLLOW[0] + Math.random() * (T.AI_DUMMY_FOLLOW[1] - T.AI_DUMMY_FOLLOW[0]);
    engine._emitEvent({ type: 'free_kick_dummy', team: sp.team, defTeam, playerId: d.decoyId, result: d.res, ai: d.ai });
  }
  if (d.res && !d.stale && d.t >= d.overT + T.DUMMY_FRESH_SEC) d.stale = true; // the wall re-sets
  // the AI wall's jump at nothing (visual)
  if (d.res === 'jump') {
    const u = (d.t - d.overT - T.DUMMY_WALL_HOP_DELAY) / T.DUMMY_WALL_HOP_SEC;
    const h = u > 0 && u < 1 ? T.DUMMY_WALL_HOP_H * Math.sin(Math.PI * u) : 0;
    for (const id of sp.wallIds) {
      const w = byIdSp(engine, id);
      if (w && !w.scripted) w.airY = h;
    }
  }
  // the split: half a step apart, back together once it re-sets
  if (d.res === 'split' && d.shift) {
    for (const [id, s] of Object.entries(d.shift)) {
      const w = byIdSp(engine, id);
      if (!w || w.scripted) continue;
      const to = d.stale ? s.from : s.to;
      sp.spots.set(id, { x: to.x, z: to.z, label: 'wall' });
      const dx = to.x - w.pos.x;
      const dz = to.z - w.pos.z;
      const l = Math.hypot(dx, dz);
      if (l < 0.01) continue;
      const step = Math.min(l, T.DUMMY_SPLIT_SPEED * dt);
      w.pos.x += (dx / l) * step;
      w.pos.z += (dz / l) * step;
      w.animState = 'run';
      w.speed = T.DUMMY_SPLIT_SPEED;
    }
  }
}

/** The set piece is played (or dropped): nobody stays in the air from the step-over. */
function releaseDummy(engine, sp) {
  const d = sp?.dummy;
  if (!d) return;
  const p = byIdSp(engine, d.decoyId);
  if (p) p.airY = 0;
  if (d.res === 'jump') {
    for (const id of sp.wallIds) {
      const w = byIdSp(engine, id);
      if (w) w.airY = 0;
    }
  }
  d.running = false;
}

/** The step-over's state for the snapshot (HUD: the routine button, the toasts). */
function dummySnapshot(engine, sp) {
  if (sp.type !== 'free_kick' || !sp.decoyId) return null;
  const d = sp.dummy;
  return {
    id: sp.decoyId,
    a: dummyAvailable(engine, sp) ? 1 : 0,
    on: d ? (d.running || !d.res ? 1 : 0) : 0,
    r: d?.res || null,
    c: dummyCaughtWall(sp) ? 1 : 0,
  };
}

// ---------------------------------------------------------------------------------------------------
// KROKODYL ZA MUREM i PŁASKI STRZAŁ POD MUREM (direct free kick)
// ---------------------------------------------------------------------------------------------------
// The taker may drive it along the grass (sp.kick.low, W / pad Y / touch 'Po ziemi': computeKick's low branch, the
// ball skids, physics.js ball.skim). It goes under a wall that jumps (the AI wall times its jump on the ball,
// WALL_TUCK; a human-run wall that went up on time, setPieceQte.js WJ_COVER) and into the boots of one that stays
// down. The defending side's answer: the krokodyl (sp.croc; A / pad B / touch 'Krokodyl', the AI by difficulty and
// by how often this taker's side has gone low already, engine.fkLowTries): a spare defender — one of the box
// markers, so his man is left free for a cross or the short one — lies on his side just behind the wall, head
// propped on his hand (playerMesh.js croc pose, the snapshot player.croc { u, s }). A capsule along the turf
// (crocGeometry) stops anything along the grass, so the wall can jump at everything else. He can be called back
// up before the run-up. After the kick (engine.fkCroc, stepFkCroc each 'playing' frame) he stays down until the
// ball is past him (or he stopped it: 'croc_block'), then gets up and plays on.
// Server-side like the rest: online it travels in state.setPiece.shot.lo / .cr, player.croc and the events
// ('free_kick_croc', 'croc_block', 'wall_under'); the presses are the ordinary through / lob edges.

const otherTeam = (team) => (team === 'red' ? 'blue' : 'red');

/** Where the krokodyl lies: behind the middle of the wall, his body along it, facing his own goal. */
export function crocGeometry(wall) {
  const c = { x: wall.center.x + wall.dir.x * T.CROC_BEHIND, z: wall.center.z + wall.dir.z * T.CROC_BEHIND };
  return {
    center: c,
    dir: { x: wall.dir.x, z: wall.dir.z },
    perp: { x: wall.perp.x, z: wall.perp.z },
    a: { x: c.x - wall.perp.x * T.CROC_HALF, y: T.CROC_Y, z: c.z - wall.perp.z * T.CROC_HALF },
    b: { x: c.x + wall.perp.x * T.CROC_HALF, y: T.CROC_Y, z: c.z + wall.perp.z * T.CROC_HALF },
    yaw: yawFromDir(wall.dir.x, wall.dir.z, 0),
  };
}

/** The defender who would lie down: not in the wall, not the keeper; the one whose spot is nearest. */
function crocCandidate(engine, sp) {
  const defTeam = otherTeam(sp.team);
  const g = crocGeometry(sp.wall);
  let best = null;
  let bestD = Infinity;
  for (const p of engine.players) {
    if (p.team !== defTeam || p.isGK || p.sentOff || p.offPitch || p.scripted || p.keeperUp) continue;
    if (sp.wallIds.includes(p.id)) continue;
    const d = dist2(sp.spots?.get(p.id) || p.pos, g.center);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** The krokodyl can be laid / called back now (a direct free kick, before the run-up or a routine). */
export function crocAvailable(engine, sp) {
  if (!sp || sp.type !== 'free_kick' || sp.shootout || !sp.wall || !sp.wallIds?.length || sp.runup || sp.routine) return false;
  if (sp.croc) return Boolean(byIdSp(engine, sp.croc.id));
  return Boolean(crocCandidate(engine, sp));
}

/** Lay the krokodyl (on) or call him back up (off). Returns whether anything changed. */
export function setCroc(engine, sp, on, { ai = false } = {}) {
  if (!crocAvailable(engine, sp)) return false;
  if (on) {
    if (sp.croc?.on) return false;
    if (!sp.croc) {
      const p = crocCandidate(engine, sp);
      if (!p) return false;
      sp.croc = { id: p.id, on: true, u: 0, side: sp.wall.side || 1, ai, mark: sp.spots.get(p.id) || null, geo: crocGeometry(sp.wall) };
    }
    sp.croc.on = true;
    sp.croc.ai = ai;
    const g = sp.croc.geo;
    sp.spots.set(sp.croc.id, { x: g.center.x, z: g.center.z, label: 'croc' });
  } else {
    if (!sp.croc?.on) return false;
    sp.croc.on = false;
    // back to the man he marked (his own spot from the layout)
    const m = sp.croc.mark;
    if (m) sp.spots.set(sp.croc.id, m);
  }
  sp.crocRev = (sp.crocRev || 0) + 1;
  engine._emitEvent({ type: 'free_kick_croc', team: otherTeam(sp.team), on: Boolean(on), playerId: sp.croc.id, ai });
  return true;
}

/** An AI-defended wall: a krokodyl now and then (difficulty, + the low ones this taker's side already tried). */
function aiCrocDecide(engine, sp) {
  const defTeam = otherTeam(sp.team);
  if (humanTeam(engine, defTeam) || !crocAvailable(engine, sp)) return;
  const base = T.CROC_AI[engine.difficultyKey] ?? T.CROC_AI.normal;
  const mem = engine.fkLowTries?.[sp.team] || 0;
  if (Math.random() < Math.min(T.CROC_AI_MAX, base + mem * T.CROC_AI_MEM)) setCroc(engine, sp, true, { ai: true });
}

/** Lying (or getting up): pinned to his spot, facing his goal; the pose for playerMesh.js. */
function pinCroc(p, g, u, side, dt) {
  p.scripted = true;
  if (g) {
    const k = 1 - Math.exp(-12 * dt);
    p.pos.x += (g.center.x - p.pos.x) * k;
    p.pos.z += (g.center.z - p.pos.z) * k;
    p.yaw = lerpAngle(p.yaw, g.yaw, 1 - Math.exp(-10 * dt));
  }
  p.vel.x = 0;
  p.vel.z = 0;
  p.speed = 0;
  p.airY = 0;
  p.animState = 'idle';
  p.croc = { u: Math.round(u * 1000) / 1000, s: side < 0 ? -1 : 1 };
}

function releaseCrocPlayer(p) {
  if (!p) return;
  if (p.croc) p.scripted = false;
  p.croc = null;
}

/** Every set-piece frame of a direct free kick: down onto the grass once at his spot, back up when called off. */
function stepCrocSetPiece(engine, sp, dt) {
  const c = sp.croc;
  if (!c) return;
  const p = byIdSp(engine, c.id);
  if (!p || p.sentOff || p.offPitch) {
    releaseCrocPlayer(p);
    sp.croc = null;
    return;
  }
  if (c.on) {
    if (c.u > 0 || dist2(p.pos, c.geo.center) < T.CROC_ARRIVE) {
      c.u = Math.min(1, c.u + dt / T.CROC_DOWN_SEC);
      pinCroc(p, c.geo, c.u, c.side, dt);
    }
  } else if (c.u > 0) {
    c.u = Math.max(0, c.u - dt / T.CROC_UP_SEC);
    pinCroc(p, c.geo, c.u, c.side, dt);
    if (c.u <= 0) releaseCrocPlayer(p); // (up: he runs back to his man)
  }
}

/** The free kick is played (shot or not): the krokodyl stays down for the ball, then gets up (stepFkCroc). */
function handOverCroc(engine, sp, shot) {
  const c = sp.croc;
  sp.croc = null;
  if (!c) return;
  const p = byIdSp(engine, c.id);
  if (!p) return;
  if (c.u <= 0) {
    releaseCrocPlayer(p);
    return;
  }
  engine.fkCroc = {
    id: c.id,
    team: p.team,
    side: c.side,
    u: c.u,
    t: 0,
    on: c.on,
    active: c.on && c.u >= T.CROC_ACTIVE_U,
    hold: c.on ? (shot ? T.CROC_HOLD_SEC : T.CROC_PASS_UP_SEC) : 0,
    rising: !c.on,
    geo: c.geo,
    blocked: false,
    blockT: 0,
    passed: false,
    passT: 0,
  };
}

/** Get every krokodyl up at once (a restart, a goal, the whistle). */
export function releaseCrocs(engine) {
  for (const p of engine.players) if (p.croc) releaseCrocPlayer(p);
  engine.fkCroc = null;
}

/** Ball vs the krokodyl this frame (swept): it stops on him (a ball along the grass, or one that comes down on him). */
function crocContact(engine, c, p, dt) {
  const ball = engine.ball;
  if (ball.ownerId || ball.superShot || ball.hyperShot) return false;
  const g = c.geo;
  const p0 = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
  const p1 = {
    x: ball.pos.x + ball.vel.x * dt,
    y: Math.max(BALL_RADIUS, ball.pos.y + ball.vel.y * dt + 0.5 * GRAVITY * dt * dt),
    z: ball.pos.z + ball.vel.z * dt,
  };
  const hit = segmentSegmentDistance(p0, p1, g.a, g.b);
  if (hit.dist > T.CROC_R + BALL_RADIUS) return false;
  const contact = { x: p0.x + (p1.x - p0.x) * hit.s, y: p0.y + (p1.y - p0.y) * hit.s, z: p0.z + (p1.z - p0.z) * hit.s };
  const onAxis = { x: g.a.x + (g.b.x - g.a.x) * hit.t, y: g.a.y, z: g.a.z + (g.b.z - g.a.z) * hit.t };
  let nx = contact.x - onAxis.x;
  let ny = contact.y - onAxis.y;
  let nz = contact.z - onAxis.z;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const v = ball.vel;
  const vn = v.x * nx + v.y * ny + v.z * nz;
  if (vn < 0) {
    const e = 1 + T.CROC_RESTITUTION;
    v.x -= e * vn * nx;
    v.y -= e * vn * ny;
    v.z -= e * vn * nz;
  }
  v.x *= 0.55;
  v.z *= 0.55;
  v.y = Math.max(v.y * 0.5, 1.2 + Math.random() * 1.6); // up off his ribs
  v.z += (Math.random() - 0.5) * 3;
  const sep = T.CROC_R + BALL_RADIUS + 0.03;
  ball.pos.x = onAxis.x + nx * sep;
  ball.pos.y = Math.max(BALL_RADIUS, onAxis.y + ny * sep);
  ball.pos.z = onAxis.z + nz * sep;
  ball.curve = 0;
  ball.skim = false;
  ball.shotInFlight = false;
  ball.shotTeam = null;
  ball.passTargetId = null;
  setBallTouch(ball, p); // a block: the shooter keeps lastShot* (a deflected goal is still his)
  ball.pickupIgnoreId = p.id;
  ball.pickupCooldown = 0.3;
  c.blocked = true;
  c.blockT = c.t;
  c.active = false;
  const live = engine.setPieceLive;
  const under = Boolean(live?.underPend);
  if (live) {
    live.blocked = true;
    live.wallActive = false;
    live.underPend = false;
  }
  engine._emitEvent({ type: 'kick', kind: 'block', team: p.team, power: 0.45, playerId: p.id, pos: { ...ball.pos } });
  engine._emitEvent({ type: 'croc_block', team: p.team, playerId: p.id, pos: { ...ball.pos }, under });
  return true;
}

/**
 * Every 'playing' frame (matchEngine, next to updateLiveSetPiece): the krokodyl after the kick — still down while the
 * ball comes (it may stop on him), then up and back in the game. A krokodyl nobody owns any more (the restart
 * taken some other way) gets up too.
 */
export function stepFkCroc(engine, dt) {
  for (const p of engine.players) {
    if (!p.croc || engine.fkCroc?.id === p.id || engine.setPiece?.croc?.id === p.id) continue;
    if (engine.fkCroc) releaseCrocPlayer(p);
    else {
      engine.fkCroc = { id: p.id, team: p.team, side: p.croc.s, u: p.croc.u, t: 0, on: false, active: false, hold: 0, rising: true, geo: null };
    }
  }
  const c = engine.fkCroc;
  if (!c) return;
  const p = byIdSp(engine, c.id);
  if (!p || p.sentOff || p.offPitch) {
    releaseCrocPlayer(p);
    engine.fkCroc = null;
    return;
  }
  c.t += dt;
  const ball = engine.ball;
  if (c.active) {
    if (ball.ownerId) c.active = false;
    else if (!crocContact(engine, c, p, dt)) {
      const g = c.geo;
      const along = (ball.pos.x - g.center.x) * g.dir.x + (ball.pos.z - g.center.z) * g.dir.z;
      if (along > T.CROC_R + BALL_RADIUS + 0.4) {
        // past him: through under the wall and over / round him -> under the wall after all
        c.active = false;
        c.passed = true;
        c.passT = c.t;
        const live = engine.setPieceLive;
        if (live?.underPend) {
          live.underPend = false;
          engine._emitEvent({ type: 'wall_under', team: live.team, playerId: live.takerId, pos: { ...ball.pos }, croc: true });
        }
      }
    }
  }
  if (!c.rising) {
    if (c.on && c.u < 1) c.u = Math.min(1, c.u + dt / T.CROC_DOWN_SEC);
    let upAt = c.hold;
    if (c.blocked) upAt = Math.min(upAt, c.blockT + T.CROC_BLOCK_UP_SEC);
    else if (c.passed) upAt = Math.min(upAt, c.passT + 0.15);
    if (c.t >= upAt) c.rising = true;
  }
  if (c.rising) c.u = Math.max(0, c.u - dt / T.CROC_UP_SEC);
  if (c.u <= 0) {
    releaseCrocPlayer(p);
    engine.fkCroc = null;
    return;
  }
  pinCroc(p, null, c.u, c.side, dt);
}

/** Smallest clearance of a sampled flight past the krokodyl (Infinity: none laid). */
function crocClearance(sp, pts) {
  const g = sp.croc?.on ? sp.croc.geo : null;
  if (!g) return Infinity;
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = segmentSegmentDistance(pts[i - 1], pts[i], g.a, g.b).dist - T.CROC_R - BALL_RADIUS;
    if (d < best) best = d;
  }
  return best;
}

/** The krokodyl's state for the snapshot (HUD: his button, the taker's notice). */
function crocSnapshot(engine, sp) {
  if (sp.type !== 'free_kick' || !sp.wall || sp.shootout) return null;
  const c = sp.croc;
  const a = crocAvailable(engine, sp) ? 1 : 0;
  if (!c && !a) return null;
  return { id: c?.id ?? null, on: c?.on ? 1 : 0, u: c ? Math.round(c.u * 100) / 100 : 0, a, ai: c?.ai ? 1 : 0 };
}

/**
 * The AI wall's jump for a flight `pts` (samplePath): the top of the jump when the ball gets to the wall (as soon as it
 * can be: never before the kick). { aiJump: true, t0 } (wallCapsules' mode).
 */
function aiWallJumpFor(sp, pts, jitter = 0) {
  let tA = null;
  const w = sp.wall;
  if (w) {
    const reach = Math.hypot(w.center.x - sp.restPos.x, w.center.z - sp.restPos.z) - (T.WALL_BODY_R + BALL_RADIUS);
    for (const q of pts) {
      if ((q.x - sp.restPos.x) * w.dir.x + (q.z - sp.restPos.z) * w.dir.z >= reach) {
        tA = q.t;
        break;
      }
    }
  }
  const t0 = tA === null ? T.WALL_JUMP_DELAY : Math.max(0, tA - T.WALL_JUMP_SEC / 2 + jitter);
  return { aiJump: true, t0 };
}

/** The AI wall reads the low one and stays down (no krokodyl behind it, by difficulty and the side's low tries). */
function aiWallStands(engine, sp) {
  if (sp.croc?.on && sp.croc.u >= T.CROC_ACTIVE_U) return false;
  const base = T.WALL_STAND_AI[engine.difficultyKey] ?? T.WALL_STAND_AI.normal;
  const mem = engine.fkLowTries?.[sp.team] || 0;
  return Math.random() < Math.min(T.WALL_STAND_MAX, base + mem * T.WALL_STAND_MEM);
}

// ---------------------------------------------------------------------------------------------------
// Penalties & direct free kicks: reticle, curl, power, run-up, the kick, keepers, the wall
// ---------------------------------------------------------------------------------------------------

/** Screen-space stick (x right, y down) from the team's world move vector (orthonormal screen basis). */
function screenStick(engine, move, team = 'red') {
  const inp = engine.getInput ? engine.getInput(team) : engine.input;
  const b = inp?.screenBasis || { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
  return {
    x: move.x * b.right.x + move.z * b.right.z,
    y: move.x * b.down.x + move.z * b.down.z,
    mag: Number.isFinite(move.magnitude) ? move.magnitude : 1,
  };
}

/**
 * Ball flight sampler (same integrator as predictBallCrossing / stepBallPhysics, no frame / players):
 * points until it reaches the goal plane `gx`, every `every` steps.
 */
function samplePath(start, vel, curve, gx, { maxT = 2.4, step = 1 / 60, every = 2, skim = false, rise = 0 } = {}) {
  // (skim: PŁASKI STRZAŁ POD MUREM, the low drive skidding along the grass: its small rolling resistance)
  const skid = skim ? Math.exp(-GROUND_FRICTION * SKIM_FRICTION_K * step) : 1;
  let x = start.x;
  let y = start.y;
  let z = start.z;
  let vx = vel.x;
  let vy = vel.y;
  let vz = vel.z;
  let c = curve;
  let r = rise;
  const side = Math.sign(gx - x) || 1;
  const air = Math.exp(-AIR_DRAG * step);
  const pts = [{ x, y, z, t: 0 }];
  let i = 0;
  for (let t = step; t <= maxT; t += step) {
    vy += GRAVITY * step;
    vx *= air;
    vz *= air;
    if (c) {
      const h = Math.hypot(vx, vz);
      if (h > 3) {
        const ox = vx;
        vx += (vz / h) * c * step;
        vz += (-ox / h) * c * step;
        c = stepCurve(c, r, step);
      }
    }
    x += vx * step;
    y += vy * step;
    z += vz * step;
    if (y <= BALL_RADIUS) {
      y = BALL_RADIUS;
      if (!skim || vy < -1.15) {
        c *= 0.5; // (skidding: the spin only bleeds off on a bounce, as in physics.js)
        r = 0;
      }
      vy = vy < -1.15 ? -vy * 0.55 : 0;
      vx *= skid;
      vz *= skid;
    }
    i++;
    if ((x - gx) * side >= 0) {
      pts.push({ x, y, z, t });
      break;
    }
    if (i % every === 0) pts.push({ x, y, z, t });
  }
  return pts;
}

/**
 * Launch velocity so the ball (with `curve`) crosses the goal plane at (tz, ty).
 * h = horizontal speed. Iterative: aim point / vertical speed corrected from predictBallCrossing.
 */
function solveLaunch(start, gx, tz, ty, h, curve, curveRise = 0) {
  let aimZ = tz;
  let dir = norm(gx - start.x, aimZ - start.z);
  const dist = Math.hypot(gx - start.x, aimZ - start.z);
  let T0 = dist / Math.max(6, h * 0.93);
  let vy = (ty - start.y - 0.5 * GRAVITY * T0 * T0) / T0;
  const bend = -Math.sign(curve) * Math.sign(gx - start.x); // which way along z the curl takes it
  let last = null; // the previous { aim, miss }: a secant step once the curl makes the aim touchy
  for (let i = 0; i < 14; i++) {
    const fake = { pos: { ...start }, vel: { x: dir.x * h, y: vy, z: dir.z * h }, curve, curveRise };
    const c = predictBallCrossing(fake, gx, 3.2);
    if (!c) {
      // lifted too little, or curled away before the goal line: more height, aimed further against the curl
      vy += 1.5;
      aimZ -= bend * 2;
      dir = norm(gx - start.x, aimZ - start.z);
      last = null;
      continue;
    }
    const ez = tz - c.z;
    const ey = ty - c.y;
    if (Math.abs(ez) < 0.02 && Math.abs(ey) < 0.02) break;
    let step = ez * 0.95;
    if (curveRise && last && Math.abs(last.miss - ez) > 1e-3) step = clamp((ez * (aimZ - last.aim)) / (last.miss - ez), -3, 3);
    last = { aim: aimZ, miss: ez };
    aimZ += step;
    dir = norm(gx - start.x, aimZ - start.z);
    vy += (ey / Math.max(0.12, c.t)) * 0.95;
  }
  vy = clamp(vy, -4, 16);
  return { x: dir.x * h, y: vy, z: dir.z * h };
}

/**
 * PŁASKI STRZAŁ POD MUREM: launch velocity of a drive along the grass (vy: only an over-hit's pop) so it reaches the
 * goal plane at z = tz. h = horizontal speed; the aim is corrected from predictBallCrossing (skidding, with curl).
 */
function solveGroundLaunch(start, gx, tz, h, curve, vy = 0, curveRise = 0) {
  let aimZ = tz;
  let dir = norm(gx - start.x, aimZ - start.z);
  for (let i = 0; i < 9; i++) {
    const fake = { pos: { ...start }, vel: { x: dir.x * h, y: vy, z: dir.z * h }, curve, curveRise, skim: true };
    const c = predictBallCrossing(fake, gx, 3.2);
    if (!c) break;
    const ez = tz - c.z;
    if (Math.abs(ez) < 0.02) break;
    aimZ += ez * 0.95;
    dir = norm(gx - start.x, aimZ - start.z);
  }
  return { x: dir.x * h, y: vy, z: dir.z * h };
}

/** Where the ball is launched from (launchBall puts it 0.85 in front of the taker = the rest spot). */
const kickStart = (sp) => ({ x: sp.restPos.x, y: BALL_RADIUS, z: sp.restPos.z });

/**
 * Kick parameters -> realised flight. shot = { z, y, curl, power } (curl: + bends to the right as seen from
 * behind the ball); errors from power outside the sweet spot, the taker's rating and (AI) difficulty.
 */
function computeKick(engine, sp, taker, shot, { ai = false, exact = false } = {}) {
  const pen = sp.type === 'penalty';
  if (pen && shot.panenka) {
    // PANENKA: a soft chip, down the middle, floating in over a keeper who has gone
    const start = kickStart(sp);
    const e = exact ? 0 : T.PANENKA_ERR * (1.2 - shoNorm(taker) * 0.4);
    const tz = clamp(shot.z, -T.PANENKA_Z_MAX, T.PANENKA_Z_MAX) + (exact ? 0 : gauss() * e);
    const ty = T.PANENKA_Y + (exact ? 0 : gauss() * e * 0.6);
    const vel = solveLaunch(start, sp.goalX, tz, ty, T.PANENKA_SPEED, 0);
    return { start, vel, curve: 0, target: { z: tz, y: ty }, power: 0.4, panenka: true };
  }
  const [lo, hi] = pen ? T.PEN_SWEET : T.FK_SWEET;
  const spd = pen ? T.PEN_SPEED : T.FK_SPEED;
  const p = clamp(shot.power, 0, 1);
  const sho = shoNorm(taker);
  const start = kickStart(sp);
  const gx = sp.goalX;
  let tz = shot.z;
  let ty = shot.y;
  if (!pen && shot.low) {
    // PŁASKI STRZAŁ POD MUREM: along the grass (the height of the reticle does not count), side-spin halved; an
    // over-hit pops up off the turf (into the wall)
    let vy = 0;
    if (!exact) {
      const dev = p < lo ? lo - p : p > hi ? p - hi : 0;
      const dist = Math.hypot(gx - start.x, start.z);
      let sigma = (T.KICK_ERR_BASE + dev * T.KICK_ERR_DEV) * (1.2 - sho * 0.4) * (0.75 + dist / 40);
      if (ai) sigma += T.KICK_ERR_AI * (1.15 - (engine.difficulty?.aiShotAccuracy ?? 0.85));
      tz += gauss() * sigma;
      if (p > T.OVER_FROM) vy = ((p - T.OVER_FROM) / (1 - T.OVER_FROM)) * T.LOW_OVER_VY * (0.75 + Math.random() * 0.5);
    }
    const h = (spd[0] + (spd[1] - spd[0]) * p) * (0.96 + sho * 0.08);
    const { curve, curveRise } = lateCurl(-clamp(shot.curl || 0, -T.CURL_MAX, T.CURL_MAX) * T.CURL_STEP * T.LOW_CURL_K, h);
    const vel = solveGroundLaunch(start, gx, tz, h, curve, vy, curveRise);
    return { start, vel, curve, curveRise, target: { z: tz, y: BALL_RADIUS }, power: p, low: true };
  }
  if (!exact) {
    const dev = p < lo ? lo - p : p > hi ? p - hi : 0;
    const dist = Math.hypot(gx - start.x, start.z);
    let sigma = (T.KICK_ERR_BASE + dev * T.KICK_ERR_DEV) * (1.2 - sho * 0.4) * (pen ? 1 : 0.75 + dist / 40);
    if (ai) sigma += T.KICK_ERR_AI * (1.15 - (engine.difficulty?.aiShotAccuracy ?? 0.85));
    tz += gauss() * sigma;
    ty += gauss() * sigma * 0.6;
    if (p > T.OVER_FROM) ty += ((p - T.OVER_FROM) / (1 - T.OVER_FROM)) * T.OVER_LIFT * (0.75 + Math.random() * 0.5);
  }
  ty = Math.max(BALL_RADIUS, ty);
  const h = (spd[0] + (spd[1] - spd[0]) * p) * (0.96 + sho * 0.08);
  const { curve, curveRise } = lateCurl(pen ? 0 : -clamp(shot.curl || 0, -T.CURL_MAX, T.CURL_MAX) * T.CURL_STEP, h);
  const vel = solveLaunch(start, gx, tz, ty, h, curve, curveRise);
  return { start, vel, curve, curveRise, target: { z: tz, y: ty }, power: p };
}

/**
 * Wall capsules at time t after the kick: [{ id, a, b, r }]. mode: null = the automatic jump (AI wall),
 * 'stand' = no jump (the AI plans against a human-run wall), or the wall QTE (setPieceQte.js: what the
 * wall covers follows the human's timing grade).
 */
function wallCapsules(engine, ids, t, mode = null) {
  const out = [];
  let bottom;
  let top;
  let r;
  if (mode && typeof mode === 'object' && !mode.aiJump) {
    const c = wallCoverage(mode);
    bottom = c.bottom;
    top = c.top;
    r = c.r;
  } else {
    // the AI wall ({ aiJump, t0 }: timed on the ball; null: the old fixed timing): up by the jump, the feet by
    // the leap shown and the knees tucked at the top (PŁASKI STRZAŁ POD MUREM: a ball along the grass clears under)
    const jump = mode === 'stand' ? 0 : aiWallJump(mode, t);
    const k = jump / T.WALL_JUMP_H;
    bottom = T.WALL_BODY_BOTTOM + jump * T.WALL_JUMP_SHOW + T.WALL_TUCK * k * k;
    top = T.WALL_TOP + jump;
    r = T.WALL_BODY_R;
  }
  for (const id of ids) {
    const p = engine.players.find((q) => q.id === id);
    if (!p) continue;
    out.push({ id, a: { x: p.pos.x, y: bottom, z: p.pos.z }, b: { x: p.pos.x, y: top, z: p.pos.z }, r });
  }
  return out;
}

function wallJumpHeight(t, t0 = T.WALL_JUMP_DELAY) {
  const u = clamp((t - t0) / T.WALL_JUMP_SEC, 0, 1);
  return T.WALL_JUMP_H * Math.sin(Math.PI * u);
}

/** The AI wall's jump `t` s after the kick (mode { aiJump, t0 }, or null: the fixed WALL_JUMP_DELAY). */
function aiWallJump(mode, t) {
  return wallJumpHeight(t, mode?.aiJump ? mode.t0 : T.WALL_JUMP_DELAY);
}

/** The AI wall's jump is over (the players are free again). */
function aiWallJumpOver(mode, t) {
  return t >= (mode?.aiJump ? mode.t0 : T.WALL_JUMP_DELAY) + T.WALL_JUMP_SEC;
}

/** Smallest clearance of a sampled flight past the wall (negative = it hits the wall). */
function wallClearance(engine, sp, pts, mode = null) {
  if (!sp.wallIds?.length) return Infinity;
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    for (const c of wallCapsules(engine, sp.wallIds, p1.t, mode)) {
      const d = segmentSegmentDistance(p0, p1, c.a, c.b).dist - c.r - BALL_RADIUS;
      if (d < best) best = d;
    }
  }
  return best;
}

/** AI penalty: a corner most of the time, sometimes down the middle; a good finisher now and then chips it. */
function aiPenaltyPlan(taker = null) {
  if ((taker?.stats?.sho ?? 0) >= T.PANENKA_AI_SHO && Math.random() < T.PANENKA_AI_P) {
    return { kind: 'shot', panenka: true, z: (Math.random() - 0.5) * 0.8, y: T.PANENKA_Y, power: 0.4 };
  }
  if (Math.random() < 0.12) return { kind: 'shot', z: (Math.random() - 0.5) * 1.0, y: 0.6 + Math.random() * 1.2, power: 0.6 + Math.random() * 0.15 };
  const s = Math.random() < 0.5 ? -1 : 1;
  return { kind: 'shot', z: s * (1.9 + Math.random() * 1.3), y: 0.5 + Math.random() * 1.7, power: 0.52 + Math.random() * 0.26 };
}

/** AI direct free kick: a shot that clears the wall (tries a few), or a cross into the box. */
function aiFreeKickPlan(engine, sp, taker, { overWall = false } = {}) {
  const ball = sp.restPos;
  const dist = Math.hypot(sp.goalX - ball.x, ball.z);
  const depth = Math.abs(sp.goalX - ball.x);
  const central = Math.abs(ball.z) / Math.max(1, depth) < 1.1;
  const shootP = dist <= T.FK_AI_SHOT_RANGE && central ? 0.78 : 0.22;
  // a human runs the wall (setPieceQte.js): shots that clear it standing (a good jump blocks them) or a
  // low drive along the grass at it (under a wall that goes up: PŁASKI STRZAŁ POD MUREM)
  const humanWall = humanTeam(engine, sp.team === 'red' ? 'blue' : 'red') && sp.wallIds?.length > 0;
  // KROKODYL ZA MUREM: one lying behind the wall shuts the low one out and has left a man free in the box
  const croc = Boolean(sp.croc?.on);
  if (overWall || Math.random() < shootP) {
    if (!overWall && croc && Math.random() < T.AI_FK_CROC_CROSS) return { kind: 'routine', id: 'cross_run' };
    if (!overWall && Math.random() < T.AI_FK_SHORT_SHOT) return { kind: 'routine', id: 'short_shot' };
    const s = sp.wall?.side || 1;
    const tryShots = (gen, ok) => {
      for (let i = 0; i < 18; i++) {
        const shot = gen();
        const k = computeKick(engine, sp, taker, shot, { exact: true });
        const pts = samplePath(k.start, k.vel, k.curve, sp.goalX, { skim: Boolean(k.low), rise: k.curveRise });
        const last = pts[pts.length - 1];
        if ((last.x - sp.goalX) * Math.sign(sp.goalX - ball.x) < -0.1) continue; // never got there
        if (ok(pts)) return { kind: 'shot', ...shot };
      }
      return null;
    };
    // the low drive: into the boots of the wall standing, under it in the air, nowhere near a krokodyl
    const lowShot = () =>
      croc
        ? null
        : tryShots(
            () => ({ low: true, z: s * (0.8 + Math.random() * 2.6), y: BALL_RADIUS, curl: 0, power: 0.55 + Math.random() * 0.25 }),
            (pts) =>
              wallClearance(engine, sp, pts, 'stand') < 0 &&
              wallClearance(engine, sp, pts, humanWall ? { grade: 'perfect' } : aiWallJumpFor(sp, pts)) > 0.03
          );
    if (humanWall) {
      const r = overWall ? T.AI_FK_LOW_UNDER : Math.random(); // (a wall that bit on the step-over: over it)
      let plan = null;
      if (r < T.AI_FK_LOW_UNDER) {
        plan = lowShot();
      } else if (r < T.AI_FK_LOW_UNDER + T.AI_FK_OVER) {
        plan = tryShots(
          () => ({
            z: s * (1.2 + Math.random() * 2.1),
            y: 1.7 + Math.random() * 1.0,
            curl: Math.round((Math.random() * 2 - 1) * T.CURL_MAX),
            power: 0.5 + Math.random() * 0.25,
          }),
          (pts) => wallClearance(engine, sp, pts, 'stand') > 0.12 && wallClearance(engine, sp, pts, { grade: 'perfect' }) < 0
        );
      }
      if (plan) return plan;
    } else if (!overWall && Math.random() < T.AI_FK_LOW_VS_AI) {
      const plan = lowShot();
      if (plan) return plan;
    }
    const plan = tryShots(
      () => {
        const far = Math.random() < 0.62;
        return {
          z: far ? -s * (2.2 + Math.random() * 1.0) : s * (1.5 + Math.random() * 1.7),
          y: 1.0 + Math.random() * 1.6,
          // far side: curled back in round the wall (curve > 0 bends left of travel); else any curl
          curl: far && Math.random() < 0.75 ? s * attackDir(sp.team) * (Math.random() < 0.5 ? 1 : 2) : Math.round((Math.random() * 2 - 1) * T.CURL_MAX),
          power: 0.5 + Math.random() * 0.24,
        };
      },
      (pts) => wallClearance(engine, sp, pts, humanWall ? 'stand' : aiWallJumpFor(sp, pts)) > 0.12
    );
    if (plan) return plan;
  }
  return { kind: 'routine', id: Math.random() < T.AI_FK_CROSS_RUN ? 'cross_run' : 'short_shot' };
}

/** The defending keeper on a penalty: commits at the strike. side: -1 / 0 / +1 (world z sign). */
function penaltyKeeperAct(engine, sp, keeper, side, exactRead) {
  const ball = engine.ball;
  const G = GK_TUNING;
  const cross = predictBallCrossing(ball, keeper.pos.x, 2.0) || predictBallCrossing(ball, sp.goalX, 2.0);
  keeper.gkThreatKey = `s${ball.shotSeq}`; // the AI must not re-decide this shot
  keeper.gkReactTimer = 0;
  keeper.trackingShot = true;
  if (!cross) return { side, right: false };
  const right =
    side === 0 ? Math.abs(cross.z) < 1.0 : Math.sign(cross.z) === side && Math.abs(cross.z) >= 0.35;
  if (side === 0) {
    // stays big in the middle: frozen in the set stance (block capsule) for this shot
    keeper.gkPose = 'set';
    keeper.gkReactTimer = 0.8;
    keeper.vel.x = 0;
    keeper.vel.z = 0;
    return { side, right };
  }
  const fwdX = attackDir(keeper.team);
  const onIt = right && exactRead;
  const tz = onIt ? cross.z + gauss() * T.PEN_GUESS_READ_ERR : side * T.PEN_GUESS_SPOT;
  const ty = onIt ? cross.y : 0.9 + Math.random() * 0.8;
  const tLeft = Math.max(0.12, cross.t);
  const L = G.BODY_REACH;
  const lift = clamp(ty - 1.55, 0, 0.95);
  const cosT = clamp((ty - lift - 0.25) / L, Math.cos(1.45), Math.cos(0.68));
  const theta = Math.acos(cosT);
  const stretch = 0.3 + 0.7 * clamp(tLeft / G.DIVE_STRETCH_SEC, 0, 1);
  const lateral = Math.sin(theta * stretch) * L;
  const dz = tz - keeper.pos.z;
  const need = Math.abs(dz) - lateral * 0.8;
  const k = G.DIVE_DECAY;
  let v = need > 0 ? (need * k) / (1 - Math.exp(-k * Math.min(tLeft, G.DIVE_DURATION))) : 0;
  const vMax = T.PEN_DIVE_SPEED * (onIt ? 1 : T.PEN_GUESS_DIVE_MULT);
  v = clamp(v, vMax * 0.45, vMax);
  keeper.diveDir = side;
  keeper.diveTimer = G.DIVE_DURATION;
  keeper.gkDiveElapsed = 0;
  keeper.gkDiveTheta = theta;
  keeper.gkDiveLift = lift;
  keeper.gkDiveKind = 'dive';
  keeper.gkSaveKind = pickDiveStyle(ty, Math.abs(dz)); // gkSaves.js: low / side / top / tip by the height he goes for
  keeper.gkSaveY = ty;
  keeper.gkSaveReach = clamp(Math.abs(dz) / 3.6, 0, 1);
  keeper.gkPose = 'dive';
  keeper.animState = 'dive';
  keeper.vel.x = fwdX * 0.5;
  keeper.vel.z = side * v;
  keeper.yaw = yawFromDir(fwdX, 0, keeper.yaw);
  return { side, right };
}

/** Direct free kick: the keeper reacts normally, a beat late (the wall screens the strike). */
function freeKickKeeperAct(engine, keeper) {
  const ball = engine.ball;
  const G = GK_TUNING;
  const n = gkSkillNorm(keeper, engine.difficulty);
  const reactMult = keeper.team === 'red' ? 1 : engine.difficulty?.gkReactionMult ?? 1;
  keeper.gkThreatKey = `s${ball.shotSeq}`;
  keeper.gkReactTimer =
    (G.REACT_SLOW + (G.REACT_FAST - G.REACT_SLOW) * n) / Math.max(0.5, reactMult) +
    T.FK_GK_SCREEN_REACT +
    (Math.random() * 2 - 1) * G.REACT_JITTER;
  keeper.gkReadErr = gauss() * G.READ_ERROR * (1.15 - 0.75 * n) * 0.8;
  keeper.trackingShot = true;
  // ai.js reads this as a free kick: he waits on his toes and throws the dive late, reading the curl as it
  // bends (before, the long-shot value was a stale one from the last threat, so he flew out at once on a
  // read without most of the curl and the curler went round him)
  keeper.gkFreeKickSeq = ball.shotSeq;
  keeper.gkLongShot = 0;
}

/** The kick itself (end of the run-up): penalty / direct free kick shot. */
function takeShotPiece(engine, sp, taker, shot, { ai = false } = {}) {
  const k = computeKick(engine, sp, taker, shot, { ai });
  const ball = engine.ball;
  const keeper = engine.players.find((p) => p.team !== sp.team && p.isGK) || null;
  const wallIds = sp.wallIds.slice();
  const wallQte = wallQteStrike(engine); // a human runs the wall: his timing decides what it covers
  // DWÓCH PRZY PIŁCE: an AI wall that jumped at the step-over is still flat-footed: it does not go up again
  let wallMode = !wallQte && sp.dummy?.res === 'jump' && dummyCaughtWall(sp) ? 'stand' : null;
  // PŁASKI STRZAŁ POD MUREM: any other AI wall jumps on the ball (the top of its jump as the ball gets there) or
  // reads the low one and stays down (never with a krokodyl behind it)
  if (!wallQte && !wallMode && wallIds.length && sp.type === 'free_kick') {
    if (aiWallStands(engine, sp)) wallMode = 'stand';
    else {
      const jit = T.WALL_JUMP_JITTER[engine.difficultyKey] ?? T.WALL_JUMP_JITTER.normal;
      wallMode = aiWallJumpFor(sp, samplePath(k.start, k.vel, k.curve, sp.goalX, { skim: Boolean(k.low), rise: k.curveRise }), gauss() * jit);
    }
  }
  if (k.low && !sp.shootout) {
    engine.fkLowTries ||= { red: 0, blue: 0 };
    engine.fkLowTries[sp.team] = (engine.fkLowTries[sp.team] || 0) + 1; // (the AI walls / krokodyl remember it)
  }
  const crocId = sp.croc?.on ? sp.croc.id : null;
  handOverCroc(engine, sp, true); // KROKODYL: down for the ball, then up
  releaseDummy(engine, sp);

  engine.setPiece = null;
  engine.phase = 'playing';
  engine.passTargetId = null;
  for (const p of engine.players) {
    p.hasBall = false;
    p.isPassTarget = false;
    p.gkTaunt = null;
    if (p.isGK && p !== keeper) p.gkPose = null;
  }
  // the taker on the ball: launchBall puts it 0.85 ahead of him = the spot
  const dir = norm(k.vel.x, k.vel.z);
  taker.pos.x = k.start.x - dir.x * 0.85;
  taker.pos.z = k.start.z - dir.z * 0.85;
  taker.vel.x = dir.x * 3;
  taker.vel.z = dir.z * 3;
  taker.hasBall = false;
  taker.gkHoldTimer = 0;
  taker.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
  taker.animState = 'kick';
  taker.yaw = yawFromDir(dir.x, dir.z, taker.yaw);
  ball.pos.x = k.start.x;
  ball.pos.y = BALL_RADIUS;
  ball.pos.z = k.start.z;
  launchBall(ball, taker, k.vel.x, k.vel.y, k.vel.z, {
    isShot: true,
    passTargetId: null,
    pickupCooldown: 0.3,
    curve: k.curve,
    curveRise: k.curveRise,
    shotPower: k.power,
    skim: Boolean(k.low), // PŁASKI STRZAŁ POD MUREM: it skids along the grass
  });

  // stats like any shot (not the shootout kicks: they are not part of the match)
  const cross = predictBallCrossing(ball, sp.goalX, 3.0);
  if (!sp.shootout) {
    engine.stats.shots[taker.team] += 1;
    if (cross && Math.abs(cross.z) <= PITCH.GOAL_HALF_WIDTH - 0.05 && cross.y <= PITCH.GOAL_HEIGHT) {
      engine.stats.onTarget[taker.team] += 1;
    }
  }

  let keeperInfo = null;
  let pendingDive = null;
  if (keeper) {
    if (sp.type === 'penalty') {
      let side;
      let exact;
      const keeperHuman = engine.isHumanTeam ? engine.isHumanTeam(keeper.team) : keeper.team === 'red';
      if (keeperHuman) {
        side = sp.dive; // the defending human's pick
        exact = Math.random() < T.PEN_HUMAN_READ_P; // right side: usually on the ball, sometimes a beat late
      } else {
        const readP = T.PEN_GK_READ[engine.difficultyKey] ?? T.PEN_GK_READ.normal;
        const read = Math.random() < readP;
        const cz = cross ? cross.z : shot.z;
        if (read) side = Math.abs(cz) < 0.9 ? 0 : Math.sign(cz);
        else {
          const r = Math.random();
          side = r < T.PEN_GK_CENTRE_P ? 0 : r < (1 + T.PEN_GK_CENTRE_P) / 2 ? -1 : 1;
        }
        exact = read;
      }
      if (!exact && side !== 0) {
        // a pure guess: he commits a beat after the strike (well-placed corners beat him)
        keeperInfo = penaltyKeeperAct(engine, sp, keeper, 0, false); // set, frozen until the dive
        const cr = predictBallCrossing(ball, sp.goalX, 2.0);
        keeperInfo = { side, right: cr ? Math.sign(cr.z) === side && Math.abs(cr.z) >= 0.35 : false };
        pendingDive = { at: T.PEN_GUESS_DELAY, side, exact: false, goalX: sp.goalX };
      } else {
        keeperInfo = penaltyKeeperAct(engine, sp, keeper, side, exact);
      }
    } else {
      freeKickKeeperAct(engine, keeper);
    }
  }

  // the wall jumps (scripted for a moment) and can block it (updateLiveSetPiece)
  for (const id of wallIds) {
    const p = engine.players.find((q) => q.id === id);
    if (!p) continue;
    p.scripted = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
  }
  engine.setPieceLive = {
    type: sp.type,
    team: sp.team,
    takerId: taker.id,
    keeperId: keeper ? keeper.id : null,
    wallIds,
    wallActive: wallIds.length > 0,
    blocked: false,
    t: 0,
    holdWhistle: true,
    shotSeq: ball.shotSeq,
    pendingDive,
    wallQte,
    wallMode,
    // PŁASKI STRZAŁ POD MUREM: the wall's line and width ('wall_under': a low ball through where it stood)
    wallLine: sp.wall && wallIds.length ? wallLineOf(engine, sp.wall, wallIds) : null,
    low: Boolean(k.low),
    underPend: false,
    underDone: false,
  };

  if (k.power >= 0.84) engine._hitStop?.(0.05);
  const takerHuman = engine.isHumanTeam ? engine.isHumanTeam(taker.team) : taker.team === 'red';
  if (takerHuman) engine._requestShake?.(0.18);
  const defTeam = taker.team === 'red' ? 'blue' : 'red';
  handControlToDefender(engine, { x: sp.goalX, z: 0 }, crocId ? [...wallIds, crocId] : wallIds, defTeam);

  engine._emitEvent({
    type: 'shot',
    kind: sp.type === 'penalty' ? 'penalty' : 'free_kick',
    low: Boolean(k.low),
    panenka: Boolean(k.panenka),
    team: taker.team,
    power: Math.max(0.6, k.power),
    playerId: taker.id,
    pos: { ...taker.pos },
  });
  engine._emitEvent({
    type: 'set_piece_taken',
    setPieceType: sp.type,
    team: sp.team,
    kind: 'shot',
    playerId: taker.id,
    keeper: keeperInfo,
    target: k.target,
    curl: shot.curl || 0,
    power: k.power,
    panenka: Boolean(k.panenka),
    low: Boolean(k.low),
    croc: Boolean(crocId),
  });
}

/** The wall at the kick: its centre, along / across, and how far its bodies reach either side (+ a ball). */
function wallLineOf(engine, wall, ids) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const id of ids) {
    const p = byIdSp(engine, id);
    if (!p) continue;
    const o = (p.pos.x - wall.center.x) * wall.perp.x + (p.pos.z - wall.center.z) * wall.perp.z;
    lo = Math.min(lo, o);
    hi = Math.max(hi, o);
  }
  if (!Number.isFinite(lo)) return null;
  const pad = T.WALL_BODY_R + BALL_RADIUS * 0.5;
  return { center: { ...wall.center }, dir: { ...wall.dir }, perp: { ...wall.perp }, lo: lo - pad, hi: hi + pad };
}

/**
 * Penalty keeper before the kick: on his line, dancing side to side and waving at the taker (playerMesh.js
 * reads gkTaunt = seconds into it). Once the taker runs up (settle) he slows to a stop and sets.
 */
function stepKeeperDance(engine, sp, dt, settle = false) {
  const gk = engine.players.find((p) => p.team !== sp.team && p.isGK && !p.sentOff);
  if (!gk || gk.diveTimer > 0 || gk.gkDownTimer > 0 || gk.keeperUp) return;
  const spot = sp.spots?.get(gk.id);
  if (!spot || spot.label !== 'gk_line') return;
  if (!gk.gkTaunt) {
    if (settle || Math.hypot(spot.x - gk.pos.x, spot.z - gk.pos.z) > 0.4) return; // still on his way
    gk.gkTaunt = { t: 0, z0: spot.z };
  }
  const d = gk.gkTaunt;
  const ball = engine.ball.pos;
  let vz;
  if (settle) {
    vz = gk.vel.z * Math.exp(-T.PEN_DANCE_SETTLE * dt);
    if (Math.abs(vz) < 0.2) {
      gk.gkTaunt = null;
      gk.vel.x = 0;
      gk.vel.z = 0;
      gk.speed = 0;
      gk.gkPose = 'set';
      return;
    }
  } else {
    d.t += dt;
    const ramp = clamp(d.t / T.PEN_DANCE_IN, 0, 1);
    const w = (Math.PI * 2) / T.PEN_DANCE_PERIOD;
    const z = d.z0 + Math.sin(d.t * w) * T.PEN_DANCE_AMP * ramp * ramp;
    vz = (z - gk.pos.z) / Math.max(dt, 1e-3);
  }
  gk.pos.x += (spot.x - gk.pos.x) * (1 - Math.exp(-8 * dt)); // the last step back onto the line
  gk.pos.z += vz * dt;
  gk.vel.x = 0;
  gk.vel.z = vz;
  gk.speed = Math.abs(vz);
  gk.gkPose = 'ready'; // on his toes: the side-step footwork (playerMesh.js)
  gk.animState = gk.speed > 0.3 ? 'run' : 'idle';
  gk.yaw = lerpAngle(gk.yaw, yawFromDir(ball.x - gk.pos.x, ball.z - gk.pos.z, gk.yaw), 1 - Math.exp(-9 * dt));
}

/** Start the run-up; `go` is called on the ball. */
/**
 * Run-up to a penalty / direct free kick, ending on the ball along aimDir. With `approach` (penalty) he runs in
 * on that line and only opens onto aimDir in the last step (PEN_RUNUP_TURN), so the run does not show the corner.
 */
function startRunup(sp, taker, aimDir, go, approach = null) {
  const to = { x: sp.restPos.x - aimDir.x * 0.85, z: sp.restPos.z - aimDir.z * 0.85 };
  const from = { x: taker.pos.x, z: taker.pos.z };
  const d = dist2(from, to);
  const via = approach ? { x: sp.restPos.x - approach.x * 0.85, z: sp.restPos.z - approach.z * 0.85 } : null;
  sp.runup = { t: 0, dur: T.RUNUP_SEC * clamp(d / 2, 0.6, 1.3), from, to, dir: aimDir, go, via, approach };
  if (sp.kick) sp.kick.charging = false;
}

/**
 * Corner: from where he waits (CORNER_RUNUP behind the ball) to the ball, then `go` plays it. A cross gets
 * a real run-up: he accelerates into the ball and is still moving when he strikes it (the kick's wind-up
 * carries him the last steps); a short one he just steps up to. He comes in from where he stands, so a
 * delivery off his line is approached at an angle, as corner takers do.
 */
function startCornerApproach(sp, taker, aimDir, long, go) {
  const end = long ? T.CORNER_RUN_END : T.TAKER_BEHIND;
  const to = { x: sp.restPos.x - aimDir.x * end, z: sp.restPos.z - aimDir.z * end };
  const from = { x: taker.pos.x, z: taker.pos.z };
  const d = dist2(from, to);
  if (d < 0.25) {
    go(); // already on the ball
    return;
  }
  const dur = (long ? T.CORNER_RUN_SEC : T.CORNER_STEP_SEC) * clamp(d / (T.CORNER_RUNUP - end), 0.7, 1.35);
  sp.runup = { t: 0, dur, from, to, dir: aimDir, go, ease: long ? T.CORNER_RUN_EASE : 0 };
}

/** Corner: play it `kind` to `target`, after the run-up / step up to the ball. */
function takeCorner(engine, sp, taker, kind, target, opts = {}) {
  let dir = sp.aim;
  if (target) dir = norm(target.pos.x - sp.restPos.x, target.pos.z - sp.restPos.z, sp.aim.x, sp.aim.z);
  startCornerApproach(sp, taker, dir, kind === 'lob', () => takeSetPiece(engine, sp, taker, kind, target, opts));
}

function stepRunup(engine, sp, taker, dt) {
  const r = sp.runup;
  r.t += dt;
  const u = clamp(r.t / r.dur, 0, 1);
  const e = r.ease ? Math.pow(u, r.ease) : u * u * (3 - 2 * u);
  let nx = r.from.x + (r.to.x - r.from.x) * e;
  let nz = r.from.z + (r.to.z - r.from.z) * e;
  // penalty: in on his approach line, onto the shot line only in the last step (startRunup)
  const turn = r.via ? smooth(T.PEN_RUNUP_TURN, 1, u) : 1;
  if (r.via) {
    nx = r.from.x + (r.via.x - r.from.x) * e + (r.to.x - r.via.x) * turn;
    nz = r.from.z + (r.via.z - r.from.z) * e + (r.to.z - r.via.z) * turn;
  }
  taker.vel.x = (nx - taker.pos.x) / Math.max(dt, 1e-4);
  taker.vel.z = (nz - taker.pos.z) / Math.max(dt, 1e-4);
  taker.pos.x = nx;
  taker.pos.z = nz;
  taker.speed = Math.hypot(taker.vel.x, taker.vel.z);
  let fdx = r.dir.x;
  let fdz = r.dir.z;
  if (r.approach) {
    const m = norm(r.approach.x + (r.dir.x - r.approach.x) * turn, r.approach.z + (r.dir.z - r.approach.z) * turn, r.dir.x, r.dir.z);
    fdx = m.x;
    fdz = m.z;
  } else if (r.ease && u < 0.7) {
    // a corner run-up from an angle: he runs the way he is going, then opens onto the delivery
    const m = norm(r.to.x - r.from.x, r.to.z - r.from.z, r.dir.x, r.dir.z);
    const k = clamp((u - 0.35) / 0.35, 0, 1);
    fdx = m.x + (r.dir.x - m.x) * k;
    fdz = m.z + (r.dir.z - m.z) * k;
  }
  taker.yaw = lerpAngle(taker.yaw, yawFromDir(fdx, fdz, taker.yaw), 1 - Math.exp(-14 * dt));
  taker.animState = 'run';
  if (u >= 1) {
    const go = r.go;
    sp.runup = null;
    go();
  }
}

/** Ground direction from the ball to a goal-mouth point. */
const aimDirTo = (sp, z) => norm(sp.goalX - sp.restPos.x, z - sp.restPos.z);

/** Aim preview (free kick): flight path at the current (or sweet-spot) power, no errors. */
function updatePreview(engine, sp, taker) {
  const k = sp.kick;
  const p = k.charging ? k.power : (k.sweet[0] + k.sweet[1]) / 2;
  const key = `${k.z.toFixed(2)}|${k.y.toFixed(2)}|${k.curl}|${p.toFixed(2)}|${k.low ? 1 : 0}`;
  if (key === sp.previewKey) return;
  sp.previewKey = key;
  const kk = computeKick(engine, sp, taker, { z: k.z, y: k.y, curl: k.curl, power: p, low: Boolean(k.low) }, { exact: true });
  sp.preview = samplePath(kk.start, kk.vel, kk.curve, sp.goalX, { every: 3, skim: Boolean(kk.low), rise: kk.curveRise }).map((q) => [q.x, q.y, q.z]);
}

/** Taker's reticle (penalty / free kick) and curl while lining it up. */
function humanAim(engine, sp, dt, actions) {
  const k = sp.kick;
  const inp = engine.getInput ? engine.getInput(sp.team) : engine.input;
  const move = inp.getMoveVector();
  const a = attackDir(sp.team);
  if (move.active) {
    const s = screenStick(engine, move, sp.team);
    const rate = k.charging ? 0.55 : 1; // finer while charging
    // camera behind the ball looking at goal: screen right = world +z * attackDir
    k.z = clamp(k.z + s.x * a * T.AIM_RATE * s.mag * rate * dt, -T.AIM_Z_MAX, T.AIM_Z_MAX);
    // (the low drive goes along the grass: the reticle stays on the goal line, up / down does nothing)
    if (!k.low) k.y = clamp(k.y - s.y * T.AIM_Y_RATE * s.mag * rate * dt, T.AIM_Y_MIN, T.AIM_Y_MAX);
    sp.idleSec = 0;
  }
  if (sp.type === 'free_kick') {
    // curl: Q / pad LB / touch "◀ Podkręć" (the switch press) one step left, E / pad RB / touch "Podkręć ▶" one step right
    if (actions.switchPressed) {
      k.curl = Math.max(-T.CURL_MAX, k.curl - 1);
      sp.idleSec = 0;
    }
    // PŁASKI STRZAŁ POD MUREM: W / pad Y / touch 'Po ziemi' (the through press) toggles the low drive (not mid-charge)
    if (actions.throughPressed && !k.charging) {
      k.low = !k.low;
      sp.idleSec = 0;
    }
    const right = Boolean(inp.isCurlRightHeld?.());
    if (right && !k.curlHeld) {
      k.curl = Math.min(T.CURL_MAX, k.curl + 1);
      sp.idleSec = 0;
    }
    k.curlHeld = right;
  }
}

/** Penalty defense: the defending human picks their keeper's dive (screen left / right; up or down = stay). */
function humanKeeperPick(engine, sp, defTeam = 'red') {
  const inp = engine.getInput ? engine.getInput(defTeam) : engine.input;
  const move = inp?.getMoveVector?.();
  if (!move?.active) return;
  const s = screenStick(engine, move, defTeam);
  // camera sits behind the penalty taker looking at goal (same framing as shooting):
  // screen right = world +z * attackDir(sp.team)
  const aTaker = attackDir(sp.team);
  if (Math.abs(s.x) > 0.45 && Math.abs(s.x) >= Math.abs(s.y) * 0.8) {
    sp.diveScreen = Math.sign(s.x);
    sp.dive = Math.sign(s.x) * aTaker;
  } else if (Math.abs(s.y) > 0.6) {
    sp.diveScreen = 0;
    sp.dive = 0;
  }
}

/** Fire the current plan: run-up, then the shot (or a pass / cross for a free kick). */
function executePlan(engine, sp, taker, plan, { ai }) {
  if (plan.kind === 'shot') {
    const dir = aimDirTo(sp, plan.z);
    sp.aim = dir;
    startRunup(sp, taker, dir, () => takeShotPiece(engine, sp, taker, plan, { ai }), sp.approach);
    startWallQte(engine, sp); // a human runs the wall: the jump is his to time (stretches the run-up a little)
    return;
  }
  if (plan.kind === 'routine') {
    startRoutine(engine, sp, taker, plan.id, { ai });
    return;
  }
  // free kick played short / crossed: an ordinary set-piece pass
  takeSetPiece(engine, sp, taker, plan.kind, plan.target, { human: !ai });
}

/** One frame of a penalty / direct free kick once the taker is on the ball. Returns true when handled. */
function updateShotSetPiece(engine, sp, taker, dt, actions) {
  const isHumanTeam = (team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');
  const human = isHumanTeam(taker.team);
  const defTeam = taker.team === 'red' ? 'blue' : 'red';
  const defHuman = isHumanTeam(defTeam);
  const takerInp = engine.getInput ? engine.getInput(taker.team) : engine.input;
  const k = sp.kick;
  if (human) humanAim(engine, sp, dt, actions);
  if (defHuman && sp.type === 'penalty') humanKeeperPick(engine, sp, defTeam);

  // line up behind the ball along the aim (free kick); a penalty taker keeps to his own approach line, so
  // the keeper cannot read the corner off where he stands
  if (human) sp.aim = aimDirTo(sp, k.z);
  else if (sp.aiPlan?.kind === 'shot') sp.aim = aimDirTo(sp, sp.aiPlan.z);
  aimTaker(sp, taker, sp.approach || sp.aim, dt);
  if (human && sp.type === 'free_kick') updatePreview(engine, sp, taker);

  // keeper on his line once it is on: dancing on it, waving at the taker (stepKeeperDance)
  if (sp.ready && sp.type === 'penalty') stepKeeperDance(engine, sp, dt);
  if (!sp.ready) return;
  sp.readyElapsed += dt;
  sp.idleSec += dt;
  // KLOCKOWA PIANKA: the referee still paints the line: the kick waits for him (a routine picked meanwhile is kept)
  // (DWÓCH PRZY PIŁCE: and while the decoy steps over the ball: the real kick follows him)
  const hold = sprayHoldLeft(engine, sp) > 0 || dummyHolds(sp);
  if (hold) sp.idleSec = 0;

  if (human) {
    if (sp.heldPlan) {
      // released (or a routine picked) while he painted: played the moment he is done
      if (!hold) {
        const plan = sp.heldPlan;
        sp.heldPlan = null;
        executePlan(engine, sp, taker, plan, { ai: false });
      }
      return;
    }
    const play = (plan) => {
      if (hold) {
        sp.heldPlan = plan;
        k.charging = false;
      } else executePlan(engine, sp, taker, plan, { ai: false });
    };
    // (pressed while he paints: the bar starts filling when he is done, if the button is still held)
    if (!k.charging && hold && actions.shootPressed) k.waitPress = true;
    if (k.waitPress && !takerInp.isShootHeld()) k.waitPress = false;
    if (!k.charging && !hold && (actions.shootPressed || k.waitPress)) {
      k.waitPress = false;
      k.charging = true;
      k.power = 0;
      k.overT = 0;
      sp.idleSec = 0;
    }
    if (k.charging) {
      k.power = Math.min(1, k.power + dt / T.CHARGE_SEC);
      if (k.power >= 1) k.overT += dt;
      // SUPER RZUT WOLNY: the bar held full with the three SUPER stars lit is the super free kick instead of the
      // over-hit. The hook decides (stars, the side): offline the local red SuperShot's (superFreeKick.js), online
      // the server's director (server/superDirector.js, both players).
      if (k.power >= 1 && !hold && sp.type === 'free_kick' && !sp.shootout && takerInp.isShootHeld() && !engine.localVersus && engine.onSuperFreeKick?.(taker, sp)) {
        return;
      }
      const release = actions.shootReleased || !takerInp.isShootHeld() || k.overT >= T.OVERHOLD_SEC;
      if (release) play({ kind: 'shot', z: k.z, y: k.y, curl: k.curl, power: k.power, low: sp.type === 'free_kick' && Boolean(k.low) });
      return;
    }
    if (sp.type === 'penalty' && actions.lobPressed) {
      // PANENKA: A (pad B) chips it softly down the middle, roughly where he aims
      executePlan(engine, sp, taker, { kind: 'shot', panenka: true, z: clamp(k.z, -T.PANENKA_Z_MAX, T.PANENKA_Z_MAX), y: T.PANENKA_Y, power: 0.4 }, { ai: false });
      return;
    }
    // DWÓCH PRZY PIŁCE: Zwód (R / pad R3, touch 'Zmyłka') sends the decoy over the ball; the kick is still his
    // (pressed while the referee paints: he goes the moment the line is done)
    if (sp.type === 'free_kick' && actions.skillPressed && !k.charging && dummyAvailable(engine, sp)) sp.dummyQueued = true;
    if (sp.dummyQueued && !hold) {
      sp.dummyQueued = false;
      if (!k.charging && dummyAvailable(engine, sp)) {
        startDummy(engine, sp, taker, { ai: false });
        return;
      }
    }
    if (sp.type === 'free_kick' && (actions.passPressed || actions.lobPressed)) {
      // routines: S 'Krótko i strzał z dystansu', A 'Dośrodkowanie na wbiegającego'
      play({ kind: 'routine', id: actions.passPressed ? 'short_shot' : 'cross_run' });
      return;
    }
    if (!hold && (sp.idleSec >= T.HUMAN_SHOT_AUTO_SEC || sp.readyElapsed >= T.HUMAN_SHOT_MAX_WAIT)) {
      const plan = sp.type === 'penalty' ? aiPenaltyPlan(taker) : aiFreeKickPlan(engine, sp, taker);
      executePlan(engine, sp, taker, plan, { ai: true });
    }
    return;
  }

  // (KROKODYL ZA MUREM: laid or called back since he planned it: he looks again)
  const crocRev = sp.crocRev || 0;
  if (!sp.aiPlan || (sp.type === 'free_kick' && sp.aiPlanCroc !== crocRev && !sp.dummy)) {
    sp.aiPlan = sp.type === 'penalty' ? aiPenaltyPlan(taker) : aiFreeKickPlan(engine, sp, taker);
    sp.aiPlanCroc = crocRev;
  }
  if (sp.readyElapsed >= sp.aiTakeAt && !hold) {
    // SUPER RZUT WOLNY: the AI's super shot may take this one instead (asked once per free kick; rivalSuperShot.js)
    if (sp.type === 'free_kick' && !sp.shootout && !sp.superFkAsked && engine.onAiSuperFreeKick && !engine.localVersus) {
      sp.superFkAsked = true;
      if (engine.onAiSuperFreeKick(taker, sp)) return;
    }
    // DWÓCH PRZY PIŁCE: against a human-run wall the AI may try the step-over first (asked once per free kick)
    if (sp.type === 'free_kick' && !sp.dummyAsked) {
      sp.dummyAsked = true;
      const humanWall = humanTeam(engine, sp.team === 'red' ? 'blue' : 'red');
      if (humanWall && sp.aiPlan?.kind === 'shot' && dummyAvailable(engine, sp) && Math.random() < T.AI_FK_DUMMY) {
        startDummy(engine, sp, taker, { ai: true });
        return;
      }
    }
    if (sp.dummy) {
      if (sp.dummy.t < sp.dummy.followAt) return; // a beat after the reveal
      // the wall bit: it will not jump now, so over it
      if (sp.dummy.res === 'bit' && !sp.dummy.stale && !sp.dummy.replanned) {
        sp.dummy.replanned = true;
        sp.aiPlan = aiFreeKickPlan(engine, sp, taker, { overWall: true });
      }
    }
    executePlan(engine, sp, taker, sp.aiPlan, { ai: true });
  }
}

/**
 * One frame of the 'set_piece' phase. `actions` = this frame's consumed input edges (for taker's team).
 */
/**
 * A post-foul scuffle (scuffle.js) holds the restart: the ball still rolls out / is tossed back to the
 * spot, nobody else moves (the scuffle places the players itself) and the regroup clock waits.
 */
export function holdSetPiece(engine, dt) {
  const sp = engine.setPiece;
  if (!sp) return;
  if (sp.stage === 'out') sp.elapsed += dt; // only the roll-out timer runs (it starts the toss)
  const taker = engine.players.find((p) => p.id === sp.takerId) || null;
  stepSetPieceBall(engine, sp, taker, dt);
}

/** The scuffle is over: everybody heads for his restart spot after a short, staggered beat. */
export function releaseSetPieceHold(engine) {
  const sp = engine.setPiece;
  if (!sp) return;
  for (const p of engine.players) sp.react.set(p.id, 0.1 + Math.random() * 0.45);
  sp.idleSec = 0;
}

export function updateSetPiece(engine, dt, actions) {
  const sp = engine.setPiece;
  if (!sp) {
    engine.phase = 'playing';
    return;
  }
  sp.elapsed += dt;
  sprayHoldLeft(engine, sp); // (notes when the referee's spray line is there: the hold counts from it)
  const taker = engine.players.find((p) => p.id === sp.takerId) || null;
  if (!taker) {
    engine.setPiece = null;
    engine.phase = 'playing';
    return;
  }

  const isHumanTeam = (team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');
  const isCtrl = (id) => (engine.isControlledId ? engine.isControlledId(id) : id === engine.controlledId);
  let takerActions = actions && (actions.red || actions.blue) ? actions[taker.team] || actions.red : actions;
  const takerInp = engine.getInput ? engine.getInput(taker.team) : engine.input;

  // Bramkarz w pole karne: the human's call (Q / Tab, pad LB, the HUD button) or the AI's
  stepKeeperUpOffer(engine, sp, takerActions, isHumanTeam(taker.team));

  movePlayers(engine, sp, taker, dt);
  resolvePlayerCollisions(engine.players);
  stepDummy(engine, sp, dt); // DWÓCH PRZY PIŁCE: the decoy's step-over (after the collisions: his run is exact)
  if (sp.type === 'free_kick') {
    // KROKODYL ZA MUREM: the defending human lays him / calls him back (A / pad B / touch 'Krokodyl': the lob press)
    const defT = otherTeam(taker.team);
    const da = actions && (actions.red || actions.blue) ? actions[defT] : null;
    if (da?.lobPressed && isHumanTeam(defT) && crocAvailable(engine, sp)) {
      da.lobPressed = false;
      setCroc(engine, sp, !sp.croc?.on, { ai: false });
    }
    stepCrocSetPiece(engine, sp, dt);
  }

  // the taker reaches the ball once it is there: he now holds it
  if (!sp.takerSet && sp.stage === 'placed' && dist2(taker.pos, sp.takerSpot) < T.TAKER_RADIUS) {
    sp.takerSet = true;
    taker.hasBall = true;
    if (sp.type === 'throw_in' && !engine.amp) taker.gkPose = 'hold'; // same cradle pose as a keeper's catch
  }

  stepSetPieceBall(engine, sp, taker, dt);

  // a routine under way (schematy): the runs are on, the taker plays it on time
  if (sp.routine) {
    stepRoutine(engine, sp, taker, dt);
    if (engine.setPiece) {
      for (const p of engine.players) {
        p.isControlled = isCtrl(p.id);
        p.isPassTarget = engine.passTargetIds ? p.id === engine.passTargetIds[p.team] : p.id === engine.passTargetId;
      }
    }
    return;
  }

  // run-up to a penalty / free kick: nothing else moves the taker
  if (sp.runup) {
    if (sp.type === 'penalty') stepKeeperDance(engine, sp, dt, true); // the keeper stops dancing and sets
    stepRunup(engine, sp, taker, dt);
    if (engine.setPiece) {
      for (const p of engine.players) {
        p.isControlled = isCtrl(p.id);
        p.isPassTarget = false;
      }
    }
    return;
  }

  const human = isHumanTeam(taker.team);
  const defTeam = taker.team === 'red' ? 'blue' : 'red';
  const defHuman = isHumanTeam(defTeam);
  const shotPiece = isShotSetPiece(sp);
  let aim = sp.aim;
  if (sp.takerSet && !shotPiece && !human && !sp.aiPlan) sp.aiPlan = planAiTake(engine, sp, taker); // lines up on his pick
  if (sp.takerSet && !shotPiece) {
    if (human) {
      const move = takerInp.getMoveVector();
      if (move.active) {
        aim = constrainAim(sp, move.x, move.z);
        sp.idleSec = 0;
      } else {
        aim = sp.aim; // keep the last aim
      }
      sp.aim = aim;
      const primary = sp.type === 'corner' ? 'lob' : 'ground';
      const target = pickTarget(engine, taker, aim, primary);
      if (engine.passTargetIds) engine.passTargetIds[taker.team] = target ? target.id : null;
      if (taker.team === 'red') engine.passTargetId = target ? target.id : null;
    } else if (sp.aiPlan?.target) {
      const t = sp.aiPlan.target;
      aim = constrainAim(sp, t.pos.x - sp.restPos.x, t.pos.z - sp.restPos.z);
      sp.aim = aim;
    }
    aimTaker(sp, taker, aim, dt);
  }

  // ready: ball placed, taker on it, the rest in place (or the regroup time is up)
  if (!sp.ready && sp.takerSet) {
    let allIn = true;
    for (const p of engine.players) {
      if (p.id === taker.id) continue;
      const s2 = sp.spots.get(p.id);
      if (s2 && Math.hypot(s2.x - p.pos.x, s2.z - p.pos.z) > T.IN_PLACE_RADIUS) {
        allIn = false;
        break;
      }
    }
    // (a keeper called up: the restart waits for him, keeperUp.js WAIT_MAX_SEC at most)
    if ((allIn || sp.elapsed >= T.MAX_REGROUP_SEC) && !keeperUpHoldsRestart(engine, sp)) {
      sp.ready = true;
      sp.readyElapsed = 0;
      sp.idleSec = 0;
    }
  }

  // flags for the snapshot (pass-target ring, controlled marker)
  for (const p of engine.players) {
    p.isControlled = isCtrl(p.id);
    p.isPassTarget = engine.passTargetIds
      ? p.id === engine.passTargetIds[p.team]
      : p.id === engine.passTargetId;
  }

  if (shotPiece) {
    if (sp.takerSet) updateShotSetPiece(engine, sp, taker, dt, takerActions);
    else if (defHuman && sp.type === 'penalty') humanKeeperPick(engine, sp, defTeam); // pick a side early
    return;
  }

  // A human taker who presses before the restart is "ready" (the others still regrouping, or he is still
  // walking up to the placed ball): the press is kept, and a throw-in or goal kick is then taken as soon as he
  // has the ball (a quick restart); any other restart plays it the moment it is ready. Before, such a press
  // was simply dropped ("nie mogę wyrzucić").
  if (human && !sp.ready && sp.stage === 'placed') {
    const a = takerActions || {};
    if (a.passPressed || a.throughPressed || a.lobPressed || a.shootPressed) {
      sp.queuedPress = {
        passPressed: Boolean(a.passPressed),
        throughPressed: Boolean(a.throughPressed),
        lobPressed: Boolean(a.lobPressed),
        shootPressed: Boolean(a.shootPressed),
      };
    }
    if (sp.queuedPress && sp.takerSet && QUICK_RESTARTS.has(sp.type)) {
      sp.ready = true;
      sp.readyElapsed = 0;
      sp.idleSec = 0;
    }
  }

  if (!sp.ready) return;
  sp.readyElapsed += dt;
  sp.idleSec += dt;
  // KLOCKOWA PIANKA (a quick free kick near goal): nobody plays it while the referee paints; a press is kept
  if (sprayHoldLeft(engine, sp) > 0) {
    sp.idleSec = 0;
    const a = human ? takerActions || {} : null;
    if (a && (a.passPressed || a.throughPressed || a.lobPressed || a.shootPressed)) {
      sp.queuedPress = {
        passPressed: Boolean(a.passPressed),
        throughPressed: Boolean(a.throughPressed),
        lobPressed: Boolean(a.lobPressed),
        shootPressed: Boolean(a.shootPressed),
      };
    }
    return;
  }

  if (human) {
    // a press kept from the regroup counts as this frame's
    if (sp.queuedPress) {
      const q = sp.queuedPress;
      sp.queuedPress = null;
      takerActions = { ...(takerActions || {}), ...q };
    }
    // corner routines: S 'Bliższy słupek', A 'Dalszy słupek', W 'Krótko' (D: cross to the aimed team-mate)
    if (sp.type === 'corner' && (takerActions.passPressed || takerActions.lobPressed || takerActions.throughPressed)) {
      const keys = engine.blind ? ['tap', 'far', 'near'] : ['near', 'far', 'short']; // (S / A / W)
      const id = keys[takerActions.passPressed ? 0 : takerActions.lobPressed ? 1 : 2];
      startRoutine(engine, sp, taker, id, { ai: false });
      return;
    }
    const pressed = takerActions.passPressed || takerActions.throughPressed || takerActions.lobPressed || takerActions.shootPressed;
    const take = sp.type === 'corner' ? takeCorner : takeSetPiece; // (corner: after the run-up)
    if (pressed) {
      const kind = takerActions.passPressed ? 'ground' : takerActions.throughPressed ? 'through' : 'lob';
      take(engine, sp, taker, kind, pickTarget(engine, taker, sp.aim, kind), { human: true });
      return;
    }
    if (sp.idleSec >= T.HUMAN_AUTO_TAKE_SEC || sp.readyElapsed >= T.HUMAN_MAX_WAIT_SEC) {
      const plan = planAiTake(engine, sp, taker);
      if (plan.kind === 'routine') startRoutine(engine, sp, taker, plan.id, { ai: true });
      else take(engine, sp, taker, plan.kind, plan.target);
    }
    return;
  }

  if (!sp.aiPlan) sp.aiPlan = planAiTake(engine, sp, taker);
  if (sp.readyElapsed >= sp.aiTakeAt) {
    if (sp.aiPlan.kind === 'routine') startRoutine(engine, sp, taker, sp.aiPlan.id, { ai: true });
    else if (sp.type === 'corner') takeCorner(engine, sp, taker, sp.aiPlan.kind, sp.aiPlan.target);
    else takeSetPiece(engine, sp, taker, sp.aiPlan.kind, sp.aiPlan.target);
  }
}

// ---------------------------------------------------------------------------------------------------
// After the kick (phase 'playing'): the wall jumps / blocks, the whistle waits for the shot
// ---------------------------------------------------------------------------------------------------

/** Restore everything the live state touched (wall players scripted / in the air). */
export function clearLiveSetPiece(engine, { keepCroc = false } = {}) {
  if (!keepCroc) releaseCrocs(engine); // KROKODYL: a restart / goal / the whistle: up at once
  const live = engine.setPieceLive;
  if (!live) return;
  for (const id of live.wallIds || []) {
    const p = engine.players.find((q) => q.id === id);
    if (p) {
      p.scripted = false;
      p.airY = 0;
    }
  }
  engine.setPieceLive = null;
}

/** Ball vs the jumping wall this frame (swept, before the keeper contact test). */
function wallContact(engine, live, dt) {
  const ball = engine.ball;
  if (ball.ownerId || ball.superShot || ball.hyperShot) return;
  const p0 = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
  const p1 = {
    x: ball.pos.x + ball.vel.x * dt,
    y: Math.max(BALL_RADIUS, ball.pos.y + ball.vel.y * dt + 0.5 * GRAVITY * dt * dt),
    z: ball.pos.z + ball.vel.z * dt,
  };
  for (const c of wallCapsules(engine, live.wallIds, live.t, live.wallQte || live.wallMode || null)) {
    const hit = segmentSegmentDistance(p0, p1, c.a, c.b);
    if (hit.dist > c.r + BALL_RADIUS) continue;
    const p = engine.players.find((q) => q.id === c.id);
    const contact = { x: p0.x + (p1.x - p0.x) * hit.s, y: p0.y + (p1.y - p0.y) * hit.s, z: p0.z + (p1.z - p0.z) * hit.s };
    const onAxis = { x: c.a.x, y: c.a.y + (c.b.y - c.a.y) * hit.t, z: c.a.z };
    let nx = contact.x - onAxis.x;
    let ny = contact.y - onAxis.y;
    let nz = contact.z - onAxis.z;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const v = ball.vel;
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn < 0) {
      const e = 1 + T.WALL_RESTITUTION;
      v.x -= e * vn * nx;
      v.y -= e * vn * ny;
      v.z -= e * vn * nz;
    }
    v.x *= 0.62;
    v.z *= 0.62;
    v.y = Math.max(v.y * 0.6, 1.5 + Math.random() * 2.5);
    v.z += (Math.random() - 0.5) * 4;
    const sep = c.r + BALL_RADIUS + 0.03;
    ball.pos.x = onAxis.x + nx * sep;
    ball.pos.y = Math.max(BALL_RADIUS, onAxis.y + ny * sep);
    ball.pos.z = onAxis.z + nz * sep;
    ball.curve = 0;
    ball.skim = false;
    ball.shotInFlight = false;
    ball.shotTeam = null;
    ball.passTargetId = null;
    if (p) setBallTouch(ball, p); // a block: the shooter keeps lastShot* (a deflected goal is still his)
    ball.pickupIgnoreId = c.id;
    ball.pickupCooldown = 0.25;
    live.blocked = true;
    live.wallActive = false;
    engine._emitEvent({ type: 'kick', kind: 'block', team: p ? p.team : null, power: 0.5, playerId: c.id, pos: { ...ball.pos } });
    engine._emitEvent({ type: 'wall_block', team: p ? p.team : null, playerId: c.id, pos: { ...ball.pos } });
    return;
  }
}

/** Called every 'playing' frame before the keeper contacts while a penalty / free kick shot is on. */
export function updateLiveSetPiece(engine, dt) {
  const live = engine.setPieceLive;
  if (!live) return;
  live.t += dt;
  const ball = engine.ball;
  // the wall: in the air for WALL_JUMP_SEC (a human-run wall: when he sent it up), then the players are free again
  // (the AI wall: timed on the ball, { aiJump, t0 }; 'stand': it stays down)
  const jump = live.wallQte ? wallQteJump(live.wallQte, live.t) : live.wallMode === 'stand' ? 0 : aiWallJump(live.wallMode, live.t);
  const jumpOver = live.wallQte ? wallQteJumpOver(live.wallQte, live.t) : aiWallJumpOver(live.wallMode, live.t);
  for (const id of live.wallIds) {
    const p = engine.players.find((q) => q.id === id);
    if (!p) continue;
    if (jumpOver) {
      p.scripted = false;
      p.airY = 0;
    } else {
      p.airY = live.wallQte ? jump : jump * T.WALL_JUMP_SHOW;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
    }
  }
  if (live.wallActive) {
    // only while the ball has not passed the wall line yet
    const anyAhead = live.wallIds.some((id) => {
      const p = engine.players.find((q) => q.id === id);
      return p && (p.pos.x - ball.pos.x) * Math.sign(ball.vel.x || 1) > -0.8;
    });
    if (!anyAhead || ball.ownerId) live.wallActive = false;
    else wallContact(engine, live, dt);
  }
  // PŁASKI STRZAŁ POD MUREM: a low ball through where the wall stands while it is in the air -> 'wall_under'
  // (with a krokodyl down behind it: only once it is past him too, stepFkCroc)
  const wl = live.wallLine;
  if (wl && !live.underDone && !live.blocked && !ball.ownerId && ball.shotSeq === live.shotSeq) {
    const along = (ball.pos.x - wl.center.x) * wl.dir.x + (ball.pos.z - wl.center.z) * wl.dir.z;
    if (along > T.WALL_BODY_R + BALL_RADIUS) {
      live.underDone = true;
      const across = (ball.pos.x - wl.center.x) * wl.perp.x + (ball.pos.z - wl.center.z) * wl.perp.z;
      if (across >= wl.lo && across <= wl.hi && ball.pos.y < T.WALL_UNDER_Y && jump > 0.12) {
        if (engine.fkCroc?.active) live.underPend = true;
        else engine._emitEvent({ type: 'wall_under', team: live.team, playerId: live.takerId, pos: { ...ball.pos }, croc: false });
      }
    }
  }
  // penalty: a guessing keeper commits a beat after the strike
  if (live.pendingDive && live.t >= live.pendingDive.at) {
    const pd = live.pendingDive;
    live.pendingDive = null;
    const keeper = engine.players.find((q) => q.id === live.keeperId);
    if (keeper && !ball.ownerId && ball.shotSeq === live.shotSeq) {
      penaltyKeeperAct(engine, { goalX: pd.goalX }, keeper, pd.side, pd.exact);
    }
  }
  if (live.holdWhistle && (live.t >= T.WHISTLE_HOLD_SEC || ball.ownerId)) live.holdWhistle = false;
  if (live.t >= T.LIVE_MAX_SEC && jumpOver) clearLiveSetPiece(engine, { keepCroc: true });
}

/** Snapshot block for HUD / touch controls. */
export function setPieceSnapshot(sp, engine = null) {
  if (!sp) return null;
  const snap = {
    type: sp.type,
    team: sp.team,
    takerId: sp.takerId,
    stage: sp.stage,
    takerSet: sp.takerSet,
    ready: sp.ready,
    rt: sp.routine ? sp.routine.id : null, // routine under way (schematy)
    ku: sp.keeperUp === 'on' ? 2 : sp.keeperUp === 'offer' ? 1 : 0, // Bramkarz w pole karne: 1 offered, 2 called (keeperUp.js)
  };
  // KLOCKOWA PIANKA: seconds the kick still waits for the referee's spray (referee.js fits his painting into it)
  if (sp.noSpray) snap.noSpray = true;
  if (sp.sprayAt != null) snap.sh = Math.round(Math.max(0, T.SPRAY_HOLD_SEC - (sp.elapsed - sp.sprayAt)) * 100) / 100;
  if (sp.type === 'throw_in' || sp.type === 'corner') {
    // the taker's camera (setPieceHud): behind him, looking the way he plays it in
    snap.spot = { x: sp.restPos.x, z: sp.restPos.z };
    snap.dir = { x: sp.defaultAim.x, z: sp.defaultAim.z };
  }
  if (isShotSetPiece(sp)) {
    const k = sp.kick;
    snap.shot = {
      goalX: sp.goalX,
      restPos: { x: sp.restPos.x, z: sp.restPos.z },
      aim: { z: k.z, y: k.y },
      curl: k.curl,
      curlMax: T.CURL_MAX,
      charging: k.charging,
      power: k.power,
      sweet: k.sweet.slice(),
      over: T.OVER_FROM,
      runup: Boolean(sp.runup),
      dive: sp.dive,
      diveScreen: sp.diveScreen,
      preview: sp.preview,
      wallIds: sp.wallIds.slice(),
      wallSide: sp.wall ? sp.wall.side : 0,
    };
    const dm = engine ? dummySnapshot(engine, sp) : null; // DWÓCH PRZY PIŁCE (the step-over)
    if (dm) snap.shot.dm = dm;
    if (sp.type === 'free_kick') {
      snap.shot.lo = k.low ? 1 : 0; // PŁASKI STRZAŁ POD MUREM: the taker's low drive is on
      const cr = engine ? crocSnapshot(engine, sp) : null; // KROKODYL ZA MUREM: { id, on, u, a, ai }
      if (cr) snap.shot.cr = cr;
    }
  }
  return snap;
}
