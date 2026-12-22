// Shared gameplay constants, pitch geometry, 6v6 formations, difficulty presets, and squad helpers.
// Coordinate contract (Three.js right-handed Y-up):
// - Pitch grass at Y = 0, centered at (0, 0, 0)
// - X in [-30, +30] (length 60): RED (user) defends X = -30, attacks X = +30; BLUE (AI) defends X = +30, attacks X = -30
// - Z in [-19, +19] (width 38)
// - Goals: Z in [-3.8, +3.8], Y in [0, 3.0], net depth 2.4 behind goal lines (X in [-32.4, -30] and [+30, +32.4])
// - Player yaw: 0 = facing +Z, +PI/2 = facing +X, -PI/2 = facing -X (matches Three.js rotation.y for +Z-facing rig)

export const PITCH = Object.freeze({
  LENGTH: 60,
  WIDTH: 38,
  HALF_LENGTH: 30,
  HALF_WIDTH: 19,
  GOAL_WIDTH: 7.6,
  GOAL_HALF_WIDTH: 3.8,
  GOAL_HEIGHT: 3.0,
  GOAL_DEPTH: 2.4,
  POST_RADIUS: 0.14,
  PENALTY_DEPTH: 10.5, // matches painted pitch lines in scene/brickPitch.js (PEN_DEPTH)
  PENALTY_HALF_WIDTH: 9.5, // matches painted pitch lines in scene/brickPitch.js (PEN_HALF_W)
  GOAL_AREA_DEPTH: 4.0,
  GOAL_AREA_HALF_WIDTH: 5.4,
  CENTER_CIRCLE_RADIUS: 5.5,
  PENALTY_SPOT_X: 22.5,
});

export const BALL_RADIUS = 0.44;
export const PLAYER_RADIUS = 0.85;
export const PLAYER_HEIGHT = 2.35;

export const SLOTS_6V6 = Object.freeze(['GK', 'DEF_L', 'DEF_R', 'MID_L', 'MID_R', 'FWD']);

export const SLOT_ROLES = Object.freeze({
  GK: 'GK',
  DEF_L: 'DEF',
  DEF_R: 'DEF',
  MID_L: 'MID',
  MID_R: 'MID',
  FWD: 'FWD',
});

// Exact 6v6 home formation anchors (1 GK + 2 DEF + 2 MID + 1 FWD)
export const FORMATIONS_6V6 = Object.freeze({
  red: Object.freeze([
    Object.freeze({ slot: 'GK', role: 'GK', x: -28.0, z: 0.0 }),
    Object.freeze({ slot: 'DEF_L', role: 'DEF', x: -16.5, z: -7.5 }),
    Object.freeze({ slot: 'DEF_R', role: 'DEF', x: -16.5, z: 7.5 }),
    Object.freeze({ slot: 'MID_L', role: 'MID', x: -5.5, z: -8.5 }),
    Object.freeze({ slot: 'MID_R', role: 'MID', x: -5.5, z: 8.5 }),
    Object.freeze({ slot: 'FWD', role: 'FWD', x: 5.5, z: 0.0 }),
  ]),
  blue: Object.freeze([
    Object.freeze({ slot: 'GK', role: 'GK', x: 28.0, z: 0.0 }),
    Object.freeze({ slot: 'DEF_L', role: 'DEF', x: 16.5, z: 7.5 }),
    Object.freeze({ slot: 'DEF_R', role: 'DEF', x: 16.5, z: -7.5 }),
    Object.freeze({ slot: 'MID_L', role: 'MID', x: 5.5, z: 8.5 }),
    Object.freeze({ slot: 'MID_R', role: 'MID', x: 5.5, z: -8.5 }),
    Object.freeze({ slot: 'FWD', role: 'FWD', x: -5.5, z: 0.0 }),
  ]),
});

// Kickoff placements (1st-half ends; mirrored for the 2nd half by sides.js): the kicking team's FWD on the
// ball with its MID_L (slot 3) beside / behind him as the kickoff partner, the defending team outside the centre circle
export const KICKOFF_POSITIONS_6V6 = Object.freeze({
  redKickoff: Object.freeze({
    red: Object.freeze([
      Object.freeze({ x: -28.0, z: 0.0 }),
      Object.freeze({ x: -16.0, z: -6.8 }),
      Object.freeze({ x: -16.0, z: 6.8 }),
      Object.freeze({ x: -2.8, z: -3.2 }), // kickoff partner
      Object.freeze({ x: -5.2, z: 7.2 }),
      Object.freeze({ x: -1.15, z: 0.0 }),
    ]),
    blue: Object.freeze([
      Object.freeze({ x: 28.0, z: 0.0 }),
      Object.freeze({ x: 18.0, z: 6.8 }),
      Object.freeze({ x: 18.0, z: -6.8 }),
      Object.freeze({ x: 9.8, z: 7.4 }),
      Object.freeze({ x: 9.8, z: -7.4 }),
      Object.freeze({ x: 6.5, z: 0.0 }),
    ]),
  }),
  blueKickoff: Object.freeze({
    red: Object.freeze([
      Object.freeze({ x: -28.0, z: 0.0 }),
      Object.freeze({ x: -18.0, z: -6.8 }),
      Object.freeze({ x: -18.0, z: 6.8 }),
      Object.freeze({ x: -9.8, z: -7.4 }),
      Object.freeze({ x: -9.8, z: 7.4 }),
      Object.freeze({ x: -6.5, z: 0.0 }),
    ]),
    blue: Object.freeze([
      Object.freeze({ x: 28.0, z: 0.0 }),
      Object.freeze({ x: 16.0, z: 6.8 }),
      Object.freeze({ x: 16.0, z: -6.8 }),
      Object.freeze({ x: 2.8, z: 3.2 }), // kickoff partner
      Object.freeze({ x: 5.2, z: -7.2 }),
      Object.freeze({ x: 1.15, z: 0.0 }),
    ]),
  }),
});

// The computer's team on each level. 0.80.0: stronger on every level (players had won 84 % / 66 % / 83 % of
// their matches on Łatwy / Normalny / Trudny). 0.142.0: much stronger again, each level about a step up and
// Trudny past the old one (players still won 79 % / 62 % / 85 %, 11-16.12.2026). Only the computer's side:
// the human's AI mates keep MATE_DIFFICULTY (below, the levels as they were), and so do the online match
// (server/room.js PVP_DIFFICULTY) and MECZ WE DWÓCH. [values up to 0.141 in brackets]
export const DIFFICULTY = Object.freeze({
  easy: Object.freeze({
    id: 'easy',
    label: 'Łatwy',
    aiReactionSec: 0.19, // [0.31]
    aiDecisionInterval: 0.24, // [0.36]
    aiSpeedMult: 0.97, // [0.86]
    aiSprintChance: 0.62, // [0.4]
    aiPassAccuracy: 0.9, // [0.82]
    aiShotAccuracy: 0.71, // [0.6]
    aiShotPowerMult: 0.96, // [0.88]
    // Pressing / tackling (ai.js aiPressCarrier, see PRESS_TUNING): sprint-to-press range, lunge range
    // (to the carrier), cooldown after a lunge, chance per lunge check, time the presser must jockey
    // the carrier before he may lunge, and the chance to cut out a fast pass he reaches.
    // aiTackleChance is only the defender's "reading" of a feint now (skillMoves.js wrong-foot chance).
    aiPressRange: 14.0, // [11]
    aiTackleRange: 2.0, // [1.75]
    aiTackleCooldown: 2.05, // [2.7]
    aiTackleChance: 0.74, // [0.56]
    aiLungeChance: 0.8, // [0.65]
    aiEngageSec: 0.58, // [0.9]
    aiInterceptChance: 0.57, // [0.46]
    gkReactionMult: 1.0, // [0.9] Blue GK reaction speed multiplier (higher = faster)
    gkSkillBonus: -0.06, // [-0.24] added to Blue GK normalized rating (0..1)
    gkLearn: 0.6, // BRAMKARZ SIĘ UCZY (keeperLearn.js): how fast the computer keeper reads repeated finishes
    redGkSkillBonus: 0.06, // user's own keeper gets a small helping hand on easy
    gkLongShotAssist: 0.5, // both keepers: shots from 16+ m are read early, no premature dive (ai.js)
    aiShotSelectivity: 0.56, // [0.62] min chance quality for AI to shoot (higher = fewer, better shots)
    aiPatienceSec: 2.4, // team possession time before AI accepts ordinary chances
  }),
  normal: Object.freeze({
    id: 'normal',
    label: 'Normalny',
    aiReactionSec: 0.11, // [0.17]
    aiDecisionInterval: 0.15, // [0.23]
    aiSpeedMult: 1.04, // [0.98]
    aiSprintChance: 0.8, // [0.66]
    aiPassAccuracy: 0.95, // [0.91]
    aiShotAccuracy: 0.81, // [0.73]
    aiShotPowerMult: 1.04, // [0.98]
    aiPressRange: 17.0, // [14.5]
    aiTackleRange: 2.2, // [2.05]
    aiTackleCooldown: 1.6, // [2.0]
    aiTackleChance: 0.88, // [0.78]
    aiLungeChance: 0.9, // [0.84]
    aiEngageSec: 0.38, // [0.55]
    aiInterceptChance: 0.7, // [0.58]
    gkReactionMult: 1.1, // [0.98]
    gkSkillBonus: 0.04, // [-0.1]
    gkLearn: 0.85,
    redGkSkillBonus: 0.0,
    gkLongShotAssist: 0.5,
    aiShotSelectivity: 0.5, // [0.58]
    aiPatienceSec: 2.4, // [3.0] (calmer build-up than Trudny: longer possessions before ordinary chances)
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Trudny',
    aiReactionSec: 0.045, // [0.07]
    aiDecisionInterval: 0.075, // [0.1]
    aiSpeedMult: 1.14, // [1.08]
    aiSprintChance: 0.95, // [0.92]
    aiPassAccuracy: 0.985, // [0.97]
    aiShotAccuracy: 0.91, // [0.86]
    aiShotPowerMult: 1.12, // [1.08]
    aiPressRange: 22.0, // [19]
    aiTackleRange: 2.4, // [2.3]
    aiTackleCooldown: 1.1, // [1.35]
    aiTackleChance: 0.97, // [0.95]
    aiLungeChance: 0.97, // [0.95]
    aiEngageSec: 0.18, // [0.28]
    aiInterceptChance: 0.88, // [0.78]
    gkReactionMult: 1.36, // [1.2]
    gkSkillBonus: 0.3, // [0.14]
    gkLearn: 1,
    redGkSkillBonus: 0.0,
    gkLongShotAssist: 0.5,
    aiShotSelectivity: 0.4, // [0.44]
    aiPatienceSec: 1.3, // [1.5]
  }),
});

// The human's side: its AI mates (and the online match, MECZ WE DWÓCH) play the levels as they were up to
// 0.141, so the stronger computer above makes only the rival stronger (ai.js: ctx.mateDifficulty).
export const MATE_DIFFICULTY = Object.freeze({
  easy: Object.freeze({
    id: 'easy',
    label: 'Łatwy',
    aiReactionSec: 0.31,
    aiDecisionInterval: 0.36,
    aiSpeedMult: 0.86,
    aiSprintChance: 0.4,
    aiPassAccuracy: 0.82,
    aiShotAccuracy: 0.6,
    aiShotPowerMult: 0.88,
    aiPressRange: 11.0,
    aiTackleRange: 1.75,
    aiTackleCooldown: 2.7,
    aiTackleChance: 0.56,
    aiLungeChance: 0.65,
    aiEngageSec: 0.9,
    aiInterceptChance: 0.46,
    gkReactionMult: 0.9,
    gkSkillBonus: -0.24,
    gkLearn: 0, // the mates' keeper and the comebacks' rival never learn (keeperLearn.js)
    redGkSkillBonus: 0.06, // user's own keeper gets a small helping hand on easy
    gkLongShotAssist: 0.5, // both keepers: shots from 16+ m are read early, no premature dive (ai.js)
    aiShotSelectivity: 0.62, // min chance quality for AI to shoot (higher = fewer, better shots)
    aiPatienceSec: 2.4, // team possession time before AI accepts ordinary chances
  }),
  normal: Object.freeze({
    id: 'normal',
    label: 'Normalny',
    aiReactionSec: 0.17,
    aiDecisionInterval: 0.23,
    aiSpeedMult: 0.98,
    aiSprintChance: 0.66,
    aiPassAccuracy: 0.91,
    aiShotAccuracy: 0.73,
    aiShotPowerMult: 0.98,
    aiPressRange: 14.5,
    aiTackleRange: 2.05,
    aiTackleCooldown: 2.0,
    aiTackleChance: 0.78,
    aiLungeChance: 0.84,
    aiEngageSec: 0.55,
    aiInterceptChance: 0.58,
    gkReactionMult: 0.98,
    gkSkillBonus: -0.1,
    gkLearn: 0,
    redGkSkillBonus: 0.0,
    gkLongShotAssist: 0.5,
    aiShotSelectivity: 0.58,
    aiPatienceSec: 3.0,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Trudny',
    aiReactionSec: 0.07,
    aiDecisionInterval: 0.1,
    aiSpeedMult: 1.08,
    aiSprintChance: 0.92,
    aiPassAccuracy: 0.97,
    aiShotAccuracy: 0.86,
    aiShotPowerMult: 1.08,
    aiPressRange: 19.0,
    aiTackleRange: 2.3,
    aiTackleCooldown: 1.35,
    aiTackleChance: 0.95,
    aiLungeChance: 0.95,
    aiEngageSec: 0.28,
    aiInterceptChance: 0.78,
    gkReactionMult: 1.2,
    gkSkillBonus: 0.14,
    gkLearn: 0,
    redGkSkillBonus: 0.0,
    gkLongShotAssist: 0.5,
    aiShotSelectivity: 0.44,
    aiPatienceSec: 1.5,
  }),
});
// MECZ WE DWÓCH (two players on one computer): the same level for both sides, no AI-rival bonuses (the
// online match's PVP_DIFFICULTY in server/room.js; both teams' AI mates run at the red side's 0.98, ai.js)
export const VERSUS_DIFFICULTY = Object.freeze({
  ...MATE_DIFFICULTY.normal,
  id: 'normal',
  gkSkillBonus: 0,
  redGkSkillBonus: 0,
  gkReactionMult: 1.0,
  aiSpeedMult: 0.98,
  gkLongShotAssist: 0.5,
});

export const MATCH_TIMINGS = Object.freeze({
  MAX_DT: 0.05,
  SHOT_CHARGE_DURATION: 0.65,
  SHOT_AUTO_RELEASE_DURATION: 1.15,
  KICKOFF_HOLD_SEC: 0.7,
  // Kickoff = a pass on the centre spot: human can play it after KICKOFF_MIN_SEC (auto-pass at
  // KICKOFF_AUTO_PASS_SEC so it never stalls); the AI plays it after a random beat MIN..MAX
  KICKOFF_MIN_SEC: 0.18,
  KICKOFF_AUTO_PASS_SEC: 4.0,
  KICKOFF_AI_PASS_MIN: 0.6,
  KICKOFF_AI_PASS_MAX: 1.0,
  // End of a half: the whistle waits (stoppage time) until the ball is within WHISTLE_ZONE_X of the
  // halfway line with no shot in flight; STOPPAGE_MAX_SEC of added time at most
  WHISTLE_ZONE_X: 8.0,
  STOPPAGE_MAX_SEC: 20.0,
  SET_PIECE_RESET_SEC: 0.8,
  GOAL_CELEBRATION_SEC: 2.8,
  HALFTIME_PAUSE_SEC: 2.5,
  GK_HOLD_SEC: 0.8,
  TACKLE_DURATION: 0.32,
  TACKLE_COOLDOWN: 0.68,
  TACKLE_STUN_SEC: 0.42,
  KICK_ANIM_SEC: 0.28,
});

// ---------------------------------------------------------------------------
// GAMEPLAY TUNING (goalkeepers, shooting, passing, feel). All distances in pitch units, times in seconds.
// GK rating norm = clamp((gk - 60) / 35, 0, 1) + difficulty bonus.
// ---------------------------------------------------------------------------
// A keeper with the ball in his hands gets room: no rival may stand closer than RADIUS (a striker parked
// right in front of him used to block the punt / throw and the rebound went in). Anyone inside is eased
// out at PUSH_SPEED, so it is a wall you slide along, not a teleport.
export const KEEPER_HANDS_ROOM = Object.freeze({
  RADIUS: 6.0,
  PUSH_SPEED: 11,
});

export const GK_TUNING = Object.freeze({
  // Ball at his feet (a back pass: no hands, ai.js): settle time before he plays it on, and with a man within 6 m
  FAR_OUT_SAVE_M: 4, // further than this beyond his box edge he makes no save attempts (racing back instead)
  FEET_SETTLE_SEC: 0.45,
  FEET_SETTLE_PRESSED_SEC: 0.15,
  // Reaction delay after the shot is struck: lerp(REACT_SLOW, REACT_FAST, norm) / difficulty.gkReactionMult
  REACT_SLOW: 0.27,
  REACT_FAST: 0.14,
  REACT_JITTER: 0.05,
  // Reading the striker's body: chance to react almost at the strike (READ_REACT) instead of the full delay
  READ_CHANCE_BASE: 0.1,
  READ_CHANCE_SKILL: 0.25,
  READ_REACT: 0.09,
  // Keeper still shuffling across when the shot is struck -> slower reaction (rewards shooting early / across)
  UNSET_SPEED: 3.2,
  UNSET_REACT_PENALTY: 0.07,
  // Rare wrong-footed moment (late + misread). Chance = MISTAKE_CHANCE * (1.4 - norm)
  MISTAKE_CHANCE: 0.05,
  MISTAKE_EXTRA_REACT: 0.12,
  // Anticipation error on where the ball will cross (std-dev, units, at 35 u/s, worst keeper)
  READ_ERROR: 0.5,
  // How much of a curling shot's bend the keeper reads (0..1): lerp(min, max, norm)
  CURVE_READ_MIN: 0.45,
  CURVE_READ_MAX: 0.9,
  // Dive: lateral burst speed lerp by rating, exponential decay; body length feet->fingertips when stretched
  DIVE_SPEED_MIN: 7.4,
  DIVE_SPEED_MAX: 9.8,
  DIVE_DECAY: 2.15,
  DIVE_STRETCH_SEC: 0.24, // time to reach full horizontal stretch (snappy fingertip extension)
  DIVE_DURATION: 0.64,
  DIVE_DOWN_SEC: 0.38, // lying on the grass after a dive (rebound window)
  BODY_REACH: 2.02,
  HAND_RADIUS: 0.33,
  // Standing / set keeper body capsule
  STAND_RADIUS: 0.5,
  STAND_TOP: 2.45,
  BLOCK_RADIUS: 0.6, // set "spread" stance when ball comes straight at him
  BLOCK_REACH: 0.7, // |dz| at the keeper plane he can cover without diving
  BLOCK_SHUFFLE_SPEED: 6.5,
  // Chip / lob over him (ai.js): the ball passes his plane above LOB_REACH_Y and drops under the bar behind him;
  // no dive under it, he backpedals (speed lerp by rating, accel cap) to where it comes down into reach and
  // saves there in the last LOB_SAVE_T s; reading the loop roots him for LOB_READ_DELAY * (1.25 - 0.5 * rating) s
  LOB_READ_DELAY: 0.2,
  LOB_REACH_Y: 2.75,
  LOB_MAX_HSPEED: 21, // a looping ball (chips fly ~8-17 u/s); a drive is faster and gets the dive
  LOB_BACK_SPEED_MIN: 4.0,
  LOB_BACK_SPEED_MAX: 5.0,
  LOB_BACK_ACCEL: 14,
  LOB_SAVE_T: 0.3,
  // Handling: catch chance falls between these shot speeds (u/s)
  CATCH_SPEED_EASY: 24,
  CATCH_SPEED_HARD: 40,
  FUMBLE_CHANCE: 0.07, // * (1.2 - norm) * speedFactor — spills into the six-yard box
  HOWLER_CHANCE: 0.012, // * (1.3 - norm): ball squirms through the gloves
  SAFE_PARRY_BASE: 0.55, // chance a parry goes wide/over (to safety) = base + norm * SAFE_PARRY_SKILL
  SAFE_PARRY_SKILL: 0.3,
  // Parry straight back to the shooter's feet for a first-time rebound: chance = base + (1 - norm) * weak,
  // only with the shooter 2.5..18 units from the save; the ball is his for REBOUND_RESERVE_SEC
  REBOUND_TO_SHOOTER: 0.2,
  REBOUND_TO_SHOOTER_WEAK: 0.12,
  REBOUND_MIN_DIST: 2.5,
  REBOUND_MAX_DIST: 18,
  REBOUND_RESERVE_SEC: 0.7,
  SAVE_COOLDOWN: 0.38,
  // Positioning (angle narrowing on the ball-goal centre line)
  OUT_DIST_FAR: 1.5, // ball far away
  OUT_DIST_NEAR: 2.6, // ball at ~8 units central
  OUT_DIST_WIDE_SHRINK: 0.55, // shrink when ball is at a tight angle (hug near post)
  POST_INSET: 0.55,
  SHUFFLE_SPEED_MULT: 0.95,
  // Positioning feel: the set spot is low-pass filtered (TARGET_SMOOTH 1/s) so the carrier's touches and
  // possession flips do not jerk him about; within FACE_LOCK_ON of the spot he shuffles / backpedals facing the
  // ball, beyond FACE_LOCK_OFF he turns and runs. Velocity changes are capped at MOVE_MAX_ACCEL, yaw at TURN_RATE.
  TARGET_SMOOTH: 20,
  LEAD_MAX: 4.5, // u/s: cap on the spot's drift speed that he follows without lag
  FACE_LOCK_ON: 3.2,
  FACE_LOCK_OFF: 4.6,
  MOVE_MAX_ACCEL: 50,
  TURN_RATE: 9,
  SET_EXIT_DIST: 0.95, // 'set' stance on within 0.6 of the spot, off beyond this
  SET_LATCH_SEC: 0.5, // a threat keeps him set this long through a pass / loose touch
  SUPPORT_LATCH_SEC: 0.8, // own team's possession is remembered this long through a pass (no dash back and forth)
  READY_BALL_DIST: 34, // ball within this of his goal: on his toes ('ready' stance) while shuffling
  RECOVER_SEC: 0.32, // after getting up from a dive: speed ramps from RECOVER_SPEED back to full
  RECOVER_SPEED: 0.45,
  LAND_SLIDE_DECAY: 9, // after a dive he slides on the grass to a stop (1/s) instead of halting dead
  BLOCK_VEL_RATE: 26, // block shuffle: velocity eases to the intercept speed at this rate (1/s)
  // 1v1: come off the line and smother at the attacker's feet
  RUSH_TRIGGER_DIST: 11.5, // carrier distance to goal centre
  RUSH_MAX_OUT: 6.2,
  // WYJŚCIE BRAMKARZA NA ŻĄDANIE: W / Y (touch ZMIANA) held in defence while a rival outfielder has the ball calls
  // him off his line at the carrier (matchEngine._stepKeeperCall -> ai.js updateGoalkeeperAI), let go: back he goes
  CALL_HOLD_SEC: 0.25, // a shorter press is still the switch (made on release)
  CALL_MAX_DIST: 34, // the carrier further than this from the goal: no call (nothing to come out for)
  CALL_BOX_PAD: 0.6, // he comes out no further than this inside his penalty area (hands: a smother stays legal)
  CALL_SPEED_MULT: 1.04,
  SMOTHER_RANGE: 2.7,
  SMOTHER_SPEED: 9.0,
  SMOTHER_REACH: 1.9,
  SMOTHER_WIN_BASE: 0.55, // + norm * 0.3 when the smother reaches the ball at the attacker's feet
  // Crosses: punch when an opponent is within this range of the ball, otherwise claim
  PUNCH_CONTEST_RANGE: 2.6,
  CLAIM_MIN_HEIGHT: 1.6,
  // ---- Save repertoire (gkSaves.js: picked by ai.js from the ball's flight, posed by playerMesh.js) ----
  // Dive style by the ball's height at his plane: low along the turf / side / robinsonada (top) / tip over
  LOW_SAVE_Y: 0.78,
  TOP_SAVE_Y: 1.62,
  TIP_SAVE_Y: 2.2, // ...and within TIP_SAVE_DZ of him: up and back, a hand pushes it over the bar
  TIP_SAVE_DZ: 1.7,
  FULL_STRETCH: 0.86, // |dz| / reachable share above which it is a one-handed, full-length save
  // Dive flight: push-off, then a parabola (share of the dive in the air), touch-down and a slide
  DIVE_TAKEOFF_SEC: 0.05,
  DIVE_AIR_SHARE: 0.8,
  LOW_LIFT_MAX: 0.2, // low dive: hips barely leave the turf
  // Leg save (parada nogą): a low ball arriving fast just beside him, no time to get down: the boot goes out
  LEG_SAVE_Y: 0.7,
  LEG_SAVE_T: 0.34,
  LEG_SAVE_DZ_MIN: 0.3,
  LEG_SAVE_DZ_MAX: 1.8,
  LEG_REACH: 1.6,
  LEG_RADIUS: 0.27,
  LEG_SAVE_SEC: 0.5,
  LEG_OUT_SEC: 0.09, // boot fully out after this
  // Gwiazda: a close-range strike with no time to dive: he spreads arms and legs into a big X
  STAR_SAVE_DIST: 7, // shot struck within this of him...
  STAR_SAVE_T: 0.26, // ...arriving within this...
  STAR_SAVE_DZ: 1.55, // ...this far across
  STAR_SAVE_SEC: 0.55,
  STAR_ARM: 1.2, // hand reach sideways
  STAR_LEG: 0.95,
  STAR_RADIUS: 0.24,
  STAR_OUT_SEC: 0.08,
  STAR_SET_RANGE: 4.6, // 1v1 rush: the attacker this close -> he sets big (pose 'spread')
  // Caught in the air: he keeps the flight with the ball in his gloves, lands on it, then gets up
  CATCH_DOWN_SEC: 0.38,
  // A fingertip on a thunderbolt is not always enough: chance it carries on (deflected) =
  // FINGERTIP_BEAT * (speed - FINGERTIP_BEAT_FROM) / 14 * (1.15 - norm)
  FINGERTIP_BEAT: 0.18,
  FINGERTIP_BEAT_FROM: 32,
});

export const SHOT_TUNING = Object.freeze({
  SPEED_MIN: 20, // at power 0 (u/s)
  SPEED_MAX: 44, // at power 1
  SHO_SPEED_SPREAD: 0.14, // speed * (0.93 + shoNorm * spread)
  // Lateral placement error std-dev (goal-plane units)
  ERR_BASE: 0.12,
  ERR_ACCURACY: 2.2, // * (1 - accuracy)
  ERR_DIST: 0.95, // * (dist / 30) ^ 1.5
  ERR_POWER: 1.4, // * max(0, power - POWER_SAFE)
  POWER_SAFE: 0.72,
  ERR_PRESSURE: 0.45, // opponent within PRESSURE_RANGE
  PRESSURE_RANGE: 2.4,
  ERR_MOVING: 0.18,
  // AI-only finishing penalties (rushed by a closing defender / shooting on the run)
  AI_PRESSURE_RANGE: 3.4,
  AI_PRESSURE_ERR: 0.55,
  AI_MOVING_ERR: 0.15, // shooter sprinting
  AI_GK_RUSH_RANGE: 8.0, // keeper charging at the AI shooter from within this range...
  AI_GK_RUSH_ERR: 1.2, // ...adds this much error (scaled by closing speed / 8)
  AI_PLACE_MIN: 1.4, // AI aims |z| in [MIN, MIN + SPREAD] (post = 3.8)
  AI_PLACE_SPREAD: 1.4,
  ERR_SHO_SKILL: 0.45, // error * (1.2 - shoNorm * skill)
  // Height: target crossing height at the goal = LOW + power * POWER_LIFT, overcharge skies it
  HEIGHT_LOW: 0.55,
  HEIGHT_POWER_LIFT: 1.05,
  HEIGHT_ERR: 0.32,
  OVERCHARGE_FROM: 0.95,
  OVERCHARGE_LIFT: 2,
  // Finesse curl for placed (non-full-power) shots aimed at a side: lateral accel u/s^2
  FINESSE_CURVE: 7.0,
  FINESSE_MAX_POWER: 0.8,
  // User aim: stick Z -> target Z across the goal mouth
  USER_AIM_Z: 3.05,
  USER_ACCURACY: 0.95,
  // STRZAŁ Z PIERWSZEJ PIŁKI: a team-mate's pass struck first time (pressed while it travels, or tapped within
  // FIRST_TIME_LATE_SEC of it reaching him) goes at least this hard without waiting for the bar: the ball's
  // own pace does the work. Held longer it still charges up to full; a finesse one-timer keeps its placed range.
  FIRST_TIME_POWER: 0.8,
  FIRST_TIME_FINESSE_POWER: 0.6,
  FIRST_TIME_LATE_SEC: 0.3,
  HIT_STOP_POWER: 0.84, // shots from this power up get the full hit-stop / shake (FEEL_TUNING.HIT_STOP_SHOT_MAX)
});

// Ground / through pass speeds (~19 % calmer than the first release: 9.5 / 15 / 34 / 7.5 / 33)
export const PASS_TUNING = Object.freeze({
  ARRIVE_SPEED: 7.8, // ground pass speed when it reaches the receiver
  ARRIVE_PER_UNIT: 0.11,
  MIN_SPEED: 12.2,
  MAX_SPEED: 27.6,
  THROUGH_ARRIVE_SPEED: 6.2,
  THROUGH_MAX_SPEED: 26.8,
  LEAD_MULT: 0.9, // receiver velocity lead * travel time
  // Through ball lead (matchEngine._executeThroughPass): the furthest spot along his run that he reaches no
  // later than THROUGH_SLACK_SEC after the ball (it rolls on past it, slower than he sprints)
  THROUGH_LEAD_MIN: 1.5,
  THROUGH_LEAD_MAX: 12,
  THROUGH_RUN_K: 0.9, // share of his top sprint the timing relies on
  THROUGH_REACT_SEC: 0.25, // getting going from a standstill / a run the other way (0 when already flat out along it)
  THROUGH_SLACK_SEC: 0.1,
  // Through ball power (hold W / Y / PRZEZ, release to play it; a tap = the assisted lead above). The bar runs
  // from the shortest lead (THROUGH_LEAD_MIN / LOFT_LEAD_MIN) to THROUGH_OVER_LEAD beyond the longest, an over-hit
  // that runs on to the keeper; its green window is the assisted lead for that runner (+- THROUGH_SWEET_HALF)
  THROUGH_TAP_SEC: 0.16, // released sooner = a tap
  THROUGH_CHARGE_SEC: 1.0, // empty to full bar (after the tap time)
  THROUGH_AUTO_RELEASE_SEC: 1.8, // held this long: played at full power
  THROUGH_OVER_LEAD: 6,
  THROUGH_SWEET_HALF: 0.07,
  THROUGH_FREE_MIN: 8, // no runner in that direction: into the space ahead, this far (empty bar)...
  THROUGH_FREE_MAX: 30, // ...to this far (full bar); a tap: 18
  // Lofted through ball (Shift+W / RB+Y / PODKRĘĆ + through): dinked over the line into the runner's path; it
  // lands where he gets no later than LOFT_SLACK_SEC after it (the bounce carries it on, he takes it on the run)
  LOFT_VY_BASE: 10.4,
  LOFT_VY_PER_M: 0.12,
  LOFT_VY_MAX: 13.6,
  LOFT_LEAD_MIN: 2.5,
  LOFT_LEAD_MAX: 15,
  LOFT_SLACK_SEC: 0.4,
  LOFT_SPREAD: 2.6, // landing error (m) at accuracy 0
  LOFT_LAND_CHECK: 0.42, // backspin: share of its ground speed the ball keeps at the first bounce
  // ...and its receiver striking it first time (shoot pressed / held before it lands): the press is kept for
  // the whole flight (the 1.6 s first-touch buffer ran out mid-air, so he trapped it), and aerials.js takes
  // it on the full or on the half-volley with a wider window (LOFT_VOLLEY_*) instead of the pickup
  LOFT_FIRST_TIME_BUF_SEC: 3.6,
  LOFT_VOLLEY_Y_MAX: 2.05, // ball centre: a higher contact than the plain volley (1.85)
  LOFT_VOLLEY_REACH: 2.2, // horizontal ball-to-body reach (plain volley 1.7)
  LOFT_VOLLEY_MIN_SPEED: 1.2, // horizontal ball speed (the backspin bounce kills most of it; plain 4.5)
  LOFT_HALF_VOLLEY_Y_MAX: 1.25, // after the bounce: a rising ball struck up to this high (the half-volley)
  LOFT_VOLLEY_GOAL_DIST: 30, // from the goal (plain volley 24)
  LOFT_RECEIVE_MAX_Y: 1.95, // receiver assist: meeting points up to this high count (he runs onto the drop)
  // Driven long pass: when the pass needs more than MAX_SPEED the launch gets lift, up to DRIVEN_VY once it is
  // DRIVEN_SPAN u/s short (kept under the volley height of aerials.js: a low skimming ball, not a lob)
  DRIVEN_VY: 2.2,
  DRIVEN_SPAN: 6,
  // A pass rolling faster than this is left to the man it was played to: his team-mates neither pick it up
  // when it passes them nor (the human's side) chase it. Slower than this it is anybody's ball again.
  LET_RUN_SPEED: 4.5,
});

// How a pass leaves the foot (matchEngine._passFeel / _playPass). It is not a laser on a string: a little
// direction spread and pace variation (less for a good passer) and usually a touch of side-spin, aimed off so
// it bends back onto the man. And it is only struck where he faces: with his back (or side) to the target he
// turns onto it with the ball first.
export const PASS_FEEL_TUNING = Object.freeze({
  SPREAD: 0.06, // direction error, full width (rad) at 16 units for an average passer (x0.55 best, x1.15 worst)
  SPEED_VAR: 0.08, // launch pace varies +- half this (same skill scale)
  CURVE_CHANCE: 0.7, // share of passes struck with side-spin...
  CURVE_MIN: 1.2, // ...lateral accel u/s^2 (physics applyCurve), decaying with FEEL_TUNING.CURVE_DECAY
  CURVE_MAX: 3.4,
  CURVE_MIN_DIST: 7, // a short pass is side-footed straight
  FACE_DEG: 55, // he plays the pass only within this angle of where he faces...
  FIRST_TIME_FACE_DEG: 100, // ...a first-time ball off a moving pass can be redirected further
  TURN_RATE: 11, // rad/s while he turns onto the pass with the ball (180 deg -> ~0.2 s)
  TURN_MAX_SEC: 0.45,
  TURN_BRAKE: 7, // he slows into the turn
  TURN_SPREAD: 0.05, // extra direction error (rad, full width) for a pass played out of a half-turn or more
});

// Klepka bez końca: a move of quick passes gets loose. The first FREE passes of a move are as clean as ever,
// every further one adds direction and pace error (scaled by the passer's skill like PASS_FEEL_TUNING.SPREAD),
// a lofted ball lands further off its spot. A pass played first time / within QUICK_SEC of the ball arriving
// counts QUICK_STEP; a man who puts his foot on it (CALM_AFTER_SEC on the ball) settles the move again. The
// other side winning the ball, a shot or a restart starts a new move. Both teams, human and AI alike.
export const PASS_CHAIN_TUNING = Object.freeze({
  FREE: 2,
  SPREAD_PER: 0.12, // rad, full width, per pass over FREE (PASS_FEEL_TUNING.SPREAD at 16 units is 0.06): the 6th
  // pass of a move misses a man 12 units away by ~0.8 on average instead of 0.25, the 10th by ~2
  SPREAD_MAX: 1.0,
  SPEED_PER: 0.07, // launch pace +- half this per pass over FREE: under-hit or over-hit
  SPEED_MAX: 0.45,
  LOB_PER: 0.9, // lob / lofted through: extra landing scatter (units, full width) per pass over FREE
  LOB_MAX: 6,
  QUICK_SEC: 0.45,
  QUICK_STEP: 1.5,
  CALM_AFTER_SEC: 1.0,
  CALM_PER_SEC: 1.6, // passes the chain drops per second on the ball after that
});

// Who the human's pass goes to (ai.findBestPassTarget with `aimed`): score = -(angle off the stick, deg) *
// ANGLE_W, then smaller terms that only decide between team-mates in about the same direction.
export const PASS_AIM_TUNING = Object.freeze({
  ANGLE_W: 1.0, // per degree off the aim
  CONE_DEG: 60, // beyond this a man is only picked when nobody is nearer the aim...
  OUT_OF_CONE_W: 1.5, // ...extra per degree
  IDEAL_DIST: 12.5, // ground / through: no cost up to here, then DIST_W per unit
  LOB_IDEAL_DIST: 19, // lob: DIST_W per unit either side
  DIST_W: 0.5,
  GROUND_REACH: 19.5, // a rolling pass is spent about here (PASS_TUNING.MAX_SPEED)...
  THROUGH_REACH: 25, // ...while a through ball is struck harder (PASS_TUNING.THROUGH_MAX_SPEED)
  OVERREACH_W: 3, // ...so a man further away costs this much more per unit
  FWD_W: 0.1, // forward gain (units up the pitch, clamped to +-FWD_CLAMP): ground pass
  FWD_LOB_W: 0.3,
  FWD_THROUGH_W: 0.5, // through ball: the runner further up the pitch
  FWD_CLAMP: 20,
  RISK_W: 0.35, // share of the AI's lane / marker risk (see findBestPassTarget)
  RISK_MAX: 14, // an opponent in the lane never outweighs more than this many degrees of aim
  GK_AIM_DEG: 38, // back to the keeper only when pointing at him
  STICKY: 5, // the ringed man keeps the pass against anyone less than this much better (no flicker between two)
});

// Receiver assist (matchEngine._receiveStep): the human's player a team-mate's pass is travelling to runs
// onto the ball by himself (control switches to him the moment the pass is struck, and the stick is still
// pointing wherever the pass was aimed). He takes the first point of the ball's path he can be at in time;
// a fresh held stick only shifts that choice (along the stick = take it in his stride a little later).
export const RECEIVE_TUNING = Object.freeze({
  PRED_SEC: 2.6, // how far ahead the ball's path is walked
  PRED_STEP: 1 / 30,
  REACH: 0.9, // he counts as "there" this far from the ball (the pass target's pickup reach is 1.62)
  REACT_SEC: 0.1, // getting going
  RUN_SPEED_K: 0.92, // share of his top speed the plan relies on
  MAX_Y: 1.7, // ball centre low enough to take down (pickup height is 1.85)
  STICK_BIAS_SEC: 0.12, // a point straight along the held stick may be this much later than the earliest one
  THROUGH_BIAS_SEC: 0.3, // fallback through-ball bias when no explicit target spot is stored
  THROUGH_STICK_SHIFT: 3.5, // fresh stick shifts a through ball's meeting spot earlier / deeper along its path
  SPRINT_DIST: 2.2, // further than this from the meeting point he sprints for it
});

// Klepka (give-and-go): a ground pass played while sprinting sends the passer on a run into space and the
// receiver's next pass prefers him (matchEngine oneTwo, ai.js runner + AI return pass)
export const ONE_TWO_TUNING = Object.freeze({
  RUN_SEC: 2.6, // how long the run waits for the return once the receiver has it (paused while a pass rolls)
  RUN_FWD: 10.5, // run target ahead of where he passed from (attack direction)
  RUN_SIDE_MAX: 3.2, // keeps his lateral drift (velocity), capped
  FAVOR_BONUS: 26, // findBestPassTarget score bonus for the runner (the receiver's next pass)
  FAVOR_MIN_DOT: -0.15, // ... while the stick points roughly his way
  AI_CHANCE: 0.2, // AI forward ground pass outside its own third -> give-and-go
  AI_RETURN_MIN_GAIN: 2.0, // AI receiver gives it back only when the runner is that far ahead of him
  AI_LANE_CLEAR: 1.5, // ... and no opponent within this of the passing lane
});

// Doping (momentum.js): good moments fill the team's meter, a full one gives the team a short boost
export const MOMENTUM_TUNING = Object.freeze({
  GAIN: Object.freeze({
    SKILL_BEAT: 0.13, // a zwód that wrong-foots a defender
    TACKLE: 0.11, // ball won in a tackle
    INTERCEPTION: 0.07,
    SAVE: 0.12,
    SAVE_SPECTACULAR: 0.2,
    SHOT: 0.04,
    SHOT_HARD: 0.07, // power >= 0.8
    ONE_TWO: 0.15, // klepka completed
    DUMMY: 0.07, // PUŚĆ!: the ball let through the legs to the man behind (letItRun.js)...
    DUMMY_BEAT: 0.13, // ...and the marker bought it
    TOUCH_BEAT: 0.08, // PRZYJĘCIE KIERUNKOWE: past the marker with the first touch (firstTouch.js)
    GOAL: 0.3,
    BLOCK: 0.13, // OFIARNY BLOK: a shot stopped by a man thrown into its way (not a glancing one)
  }),
  OPP_DRAIN: 0.3, // the other team's meter drops by this share of the gain
  GOAL_DRAIN: 1.2, // ... a goal silences them more
  DECAY_PER_SEC: 0.012, // meter drains while play runs
  BOOST_SEC: 7,
  SPEED_MULT: 1.06, // jog / sprint speed while roaring
  REGEN_MULT: 1.6, // stamina recovery
  DRAIN_MULT: 0.8, // sprint stamina drain
});

export const TACKLE_TUNING = Object.freeze({
  // Standing tackle (poke: D / Pad X): quick, controlled stab with fast recovery
  POKE_DURATION: 0.24,
  POKE_COOLDOWN: 0.5,
  POKE_SPEED_MULT: 0.94,
  POKE_REACH: 1.72,
  POKE_DECAY: 6.2,
  POKE_STAMINA: 0.05,
  // Slide tackle (slide: A / Pad B): high-commitment sweeping slide — tighter reach, longer recovery, real foul risk
  SLIDE_DURATION: 0.42,
  SLIDE_COOLDOWN: 1.05,
  // the slide travels ~2.1 m (was ~3.3: speed x1.2, decay 3.3) and wins the ball within 1.05 m of the
  // slider (was 1.78): the ball can be taken from ~3.5 m at most (it was 5.5 m+)
  SLIDE_SPEED_MULT: 1.0,
  SLIDE_REACH: 1.05,
  SLIDE_DECAY: 5.0,
  SLIDE_BODY_REACH: 1.2, // a missed slide still takes the man (body hit / foul) this close
  SLIDE_MAN_FIRST: 1.1, // ...and gets the man before the ball within this distance
  SLIDE_STAMINA: 0.12,
  // First-touch / one-touch input buffering when a friendly pass is travelling toward the controlled player:
  // the press is kept until that pass arrives (or is lost), this long at most
  FIRST_TOUCH_BUFFER_SEC: 1.6,
});

// OSTRE WSTRZELENIE and PRZERZUT (matchEngine._executeLobPass): the two other balls of the lob button.
export const CROSS_TUNING = Object.freeze({
  // OSTRE WSTRZELENIE: Shift / RB + A / pad B out wide in the attacking third: low and hard along the goal mouth
  DRIVEN_ZONE_X: 21, // the man on the ball is within this of the rivals' goal line...
  DRIVEN_MIN_Z: 5.5, // ...and at least this far from the middle of the pitch
  DRIVEN_BOX_X: 16, // who it is for: a team-mate within this of the goal line...
  DRIVEN_BOX_Z: 10.5, // ...and this of the middle (aerials.js ZONE_*: he can meet it first time)
  DRIVEN_INSIDE: 2.5, // ...at least this far inside of the crosser
  DRIVEN_CORRIDOR_X: 5.5, // nobody there: across the goal mouth this far from the line...
  DRIVEN_CORRIDOR_Z: 3.2, // ...to beyond the far post
  DRIVEN_SPEED_BASE: 19, // its pace: BASE + dist * K...
  DRIVEN_SPEED_K: 0.45,
  DRIVEN_SPEED_MIN: 22, // ...within these
  DRIVEN_SPEED_MAX: 29,
  DRIVEN_Y: 0.78, // the ball's height where it gets to him (knee to hip: a volley, a diving header, a tap-in)
  DRIVEN_VY_MIN: 3.4,
  DRIVEN_VY_MAX: 5.8,
  DRIVEN_AI_P: 0.35, // the computer's cross from that zone is the driven one this often
  // PRZERZUT: A / pad B held: a long, flat, fast ball to the man on the other side of the pitch
  SWITCH_TAP_SEC: 0.2, // let go sooner: the ordinary lob
  SWITCH_CHARGE_SEC: 0.6, // empty to full bar (after the tap time): how far ahead of him it is played
  SWITCH_AUTO_RELEASE_SEC: 1.1, // held this long: played at full power
  SWITCH_MIN_WIDTH: 11, // "the other side": a team-mate at least this far across the pitch
  SWITCH_VY_BASE: 6.2, // how much it is lifted: BASE + dist * K...
  SWITCH_VY_K: 0.075,
  SWITCH_VY_MIN: 7, // ...within these (the lob: 9.2 to 12.8)
  SWITCH_VY_MAX: 8.8,
  SWITCH_SPEED_MIN: 25, // its pace over the grass...
  SWITCH_SPEED_MAX: 36, // ...(the lob: 26.5 at most)
  SWITCH_CARRY: 0.84, // it comes down this share of the way and skids on
  SWITCH_LEAD_MIN: 2, // played this far ahead of him (empty bar)...
  SWITCH_LEAD_MAX: 10, // ...to this far (full bar)
});

// OFIARNY BLOK (matchEngine._startBlock / _resolveShotBlock): a man thrown into the way of a rival's shot.
export const BLOCK_TUNING = Object.freeze({
  RANGE: 4.4, // a tackle already on within this of the shooter, in the shot's way, becomes the block
  LANE: 1.9, // ...the shot's line passing within this of him
  FLIGHT_RANGE: 9, // D / A with the shot in flight: the ball this far away at most...
  FLIGHT_LANE: 3.2, // ...and passing within this of him
  DURATION: 0.46,
  COOLDOWN: 0.95,
  SPEED: 8.5, // the dive (u/s at the start; TACKLE_TUNING.SLIDE_DECAY slows it: about 1.5 m)
  STAMINA: 0.08,
  REACH: 1.7, // the ball within this of him is blocked...
  HEIGHT: 1.95, // ...no higher than this
  MIN_SPEED: 12, // (a shot that has slowed to less is just a loose ball)
  GLANCE_BASE: 0.12, // it goes on goalwards on a new line this often (square on the body)...
  GLANCE_EDGE: 0.4, // ...and this much more at the edge of his reach
  LOOP_P: 0.2, // it loops up into the air this often
  AI_RANGE: 7, // the computer's man up to this far down the shot's line...
  AI_LANE: 2.8, // ...and this far off it at most (he dives the rest of the way)...
  AI_CHANCE: Object.freeze({ easy: 0.14, normal: 0.24, hard: 0.34 }), // ...throws himself at it this often
});

// ---------------------------------------------------------------------------
// CONTROL_TUNING: how the human's input is read (not how strong his player is).
// ---------------------------------------------------------------------------
export const CONTROL_TUNING = Object.freeze({
  // Stale stick: the direction still held when control jumps to another player (a pass switches to the
  // receiver while the thumb is still pushing the passer's way). Until the stick moves by more than this
  // angle (cos; 8-way keys change by 45 deg) or is let go, _receiveStep treats it as resting instead of
  // biasing the reception back toward the passer.
  STALE_STICK_COS: 0.766, // 40 deg
  // Presses made a moment too early are remembered instead of swallowed:
  TACKLE_BUFFER_SEC: 0.18, // tackle pressed while stumbling / in the last moments of the tackle cooldown
  EARLY_PASS_SEC: 0.3, // pass pressed just before a loose ball reaches his feet (he is the nearest man)...
  EARLY_PASS_DIST: 3.2, // ...and the ball is within this of him
  // Player switch (MatchEngine._switchOrder): seconds until a man could meet the ball, running straight at
  // SWITCH_RUN_SPEED with SWITCH_REACH of reach, the ball followed along its current velocity in
  // SWITCH_STEP_SEC steps up to SWITCH_HORIZON_SEC; plus SWITCH_UPFIELD_K x the units he is upfield of that
  // meeting point while the other side has the ball (he would be chasing it), as running time
  SWITCH_RUN_SPEED: 8.5,
  SWITCH_REACH: 1.4,
  SWITCH_STEP_SEC: 0.1,
  SWITCH_HORIZON_SEC: 1.5,
  SWITCH_UPFIELD_K: 0.5,
  // PODPOWIEDŹ ZMIANY: without the ball a faint ring sits under the man the switch (LB / L1 / Q) goes to;
  // the man already ringed keeps it while he is no more than this many seconds worse than the best one, so
  // it does not flicker between two equally placed men (and the switch takes the ringed man); for the first
  // SWITCH_HINT_MIN_SEC on a man the ring stays unless somebody is SWITCH_HINT_YOUNG_SEC better
  SWITCH_HINT_KEEP_SEC: 0.35,
  SWITCH_HINT_MIN_SEC: 0.6,
  SWITCH_HINT_YOUNG_SEC: 1.2,
});

export const FEEL_TUNING = Object.freeze({
  HIT_STOP_SHOT: 0.045, // headers / volleys (aerials.js)
  // Ordinary shots (matchEngine._executeShot): the strike freezes and shakes in proportion to the kick
  // power, from SHOT_FEEL_FROM (taps stay instant) up to SHOT_TUNING.HIT_STOP_POWER (a thunderbolt)
  SHOT_FEEL_FROM: 0.3,
  HIT_STOP_SHOT_MIN: 0.016,
  HIT_STOP_SHOT_MAX: 0.06,
  SHAKE_SHOT_MIN: 0.05,
  SHAKE_SHOT_MAX: 0.2,
  SHOT_FEEL_AI: 0.6, // an AI shooter's strike gets this share (it is not the player's moment)
  HIT_STOP_SAVE: 0.085,
  HIT_STOP_SAVE_SPEC: 0.105,
  HIT_STOP_POST: 0.06,
  HIT_STOP_SLIDE: 0.052,
  HIT_STOP_TACKLE: 0.028,
  HIT_STOP_INTERCEPT: 0.026,
  HIT_STOP_BLOCK: 0.036,
  HIT_STOP_TIMESCALE: 0.07,
  SHAKE_SAVE_DIVE: 0.36,
  SHAKE_SAVE_SPEC: 0.44,
  SHAKE_SAVE_CATCH: 0.17,
  SHAKE_SHOT: 0.11,
  SHAKE_POST: 0.3,
  SHAKE_SLIDE: 0.25,
  SHAKE_TACKLE: 0.14,
  SHAKE_INTERCEPT: 0.12,
  SHAKE_BLOCK: 0.19,
  // (unused now: passive body-contact steals are tuned in PRESS_TUNING.PASSIVE_* — kept for reference)
  CHALLENGE_INTERVAL: 0.3,
  PASSIVE_STEAL_BASE: 0.3,
  BODY_TACKLE_WIN: 0.42, // standing lunge that reaches the carrier but not the ball
  SLIDE_BODY_WIN: 0.22, // missed slide that hits the carrier instead of the ball
  CURVE_DECAY: 0.9,
  // A struck curler (direct free kick, finesse shot) bends LATE: it leaves the boot with a share of the curl and
  // the bend grows as it flies (physics.js lateCurl), so it goes round the wall and breaks in at the goal
  LATE_CURL_START: 0.3, // the share of the curl at the strike
  LATE_CURL_RISE: 1.4, // ...growing by this share of it every second
  LATE_CURL_MAX: 24, // ...up to this lateral accel, u/s^2
  // The curl is that strong at this pace; a slower strike curls with less force over a longer time, so the path
  // over the grass stays much the same whatever the power (a soft one does not loop round on itself)
  LATE_CURL_SPEED: 23,
});

// ---------------------------------------------------------------------------
// PACE_TUNING: how fast the match plays. ~25 % calmer than the first release (first-release values in brackets;
// the second pass took another ~12 % off the run speeds and acceleration).
// Outfield run speed (u/s) = BASE + paceNorm * PACE, paceNorm = clamp((pac - 60) / 35, 0, 1).
// Shots (SHOT_TUNING / SHOT_STYLE_TUNING) are deliberately left punchy.
// ---------------------------------------------------------------------------
export const PACE_TUNING = Object.freeze({
  JOG_BASE: 5.7, // [7.6]
  JOG_PACE: 1.0, // [1.35]
  SPRINT_BASE: 8.3, // [11.1]
  SPRINT_PACE: 1.4, // [1.85]
  DRIBBLE_JOG: 0.92, // running with the ball is slower than without it (x this at a jog...)
  DRIBBLE_SPRINT: 0.86, // ...and x this flat out) so defenders can recover
  ACCEL_CONTROLLED: 27, // [38] the human's player (blend rate, see ai.movePlayerToward)
  ACCEL_AI: 20, // [28]
  GK_SPEED_MULT: 1.17, // keepers keep their old footwork (set position, rush, smother approach)
  LUNGE_SPEED: 11.3, // [14.5] tackle / slide burst = LUNGE_SPEED + defNorm * LUNGE_SPEED_DEF
  LUNGE_SPEED_DEF: 1.7, // [2.2]
  // Movement smoothing (ai.movePlayerToward)
  SPRINT_ROLL_SEC: 0.35, // a dribbling AI re-rolls its random burst (difficulty.aiSprintChance) this often, not every frame
  STAMINA_REST: 0.1, // an AI player under the stamina gate of a sprint call waits for this much more before sprinting again
  FACE_MOVE_ON: 2.6, // u/s: off-ball players turn to face their run above this...
  FACE_MOVE_OFF: 1.9, // ...and back to the ball / point of interest below this
  // smoothArrive (keepers): speed <= sqrt(2 * ARRIVE_DECEL * dist) and <= dist * ARRIVE_GAIN, still at ARRIVE_STOP
  ARRIVE_DECEL: 13,
  ARRIVE_GAIN: 8,
  ARRIVE_STOP: 0.03,
  BACKPEDAL_SLOW: 0.18, // faceLock: stepping straight backwards is this much slower than running forwards
});

// ---------------------------------------------------------------------------
// MOVE_TUNING: the weight of a run (ai.steerRun, every outfielder: the human's and the AI's alike).
// The first step stays instant (below FREE_SPEED he sets off in any direction at once, at the old
// PACE_TUNING.ACCEL_* blend); everything after it depends on how fast he is going:
//   - up to his jog speed he accelerates as before, the sprint on top of it builds up (SPRINT_RATE)
//   - the run direction turns at a limited rate: tight at a jog, a wide arc flat out (more so with the ball)
//   - a sharp change of direction costs speed (CUT_FROM..CUT_FULL); beyond CUT_FULL he plants and brakes
//     (BRAKE_*) before he goes the other way, so a sprinting man overruns a cut by a good metre
//   - his body turns toward where he wants to go ahead of the run itself (FACE_LEAD)
// Jogging is as nimble as it was; sprinting is fast but committed. Top speeds are unchanged (PACE_TUNING).
// ---------------------------------------------------------------------------
export const MOVE_TUNING = Object.freeze({
  FREE_SPEED: 2.4, // u/s
  SPRINT_RATE: 3.4, // 1/s: the share of the speed above the jog closes this fast (x agility): ~0.6 s to full sprint
  EASE_RATE: 6, // 1/s: easing off (sprint released, speed lost in a wide turn)
  BRAKE_CONTROLLED: 32, // u/s^2: hard stop (stick released) / plant before a reversal
  BRAKE_AI: 30,
  TURN_FREE: 30, // rad/s the run direction can turn at FREE_SPEED...
  TURN_JOG: 12, // ...at his jog speed (90 deg in ~0.13 s)...
  TURN_SPRINT: 6.4, // ...and flat out (a ~1.4 u radius: he arcs instead of turning on the spot)
  BALL_TURN_JOG: 0.92, // x with the ball at his feet
  BALL_TURN_SPRINT: 0.8,
  AGILITY_MIN: 0.92, // turn rate / sprint build-up x (AGILITY_MIN + paceNorm * AGILITY_PACE)
  AGILITY_PACE: 0.16,
  CUT_FROM: 0.87, // rad (50 deg): turns sharper than this start to cost speed...
  CUT_FULL: 2.62, // ...at 150 deg and beyond: a full plant (and no turning while he brakes)
  FACE_LEAD: 0.6, // share of the way from the run direction to the wanted one that his body faces
});

// ---------------------------------------------------------------------------
// BLIND FUTBOL's markings (a 40 x 20 m pitch) on ours: its metres x 1.5 (our length / theirs) both ways, so the
// circles stay round. Lines: scene/brickPitch.js; the keeper's area and the penalty area / spot count too.
export const BLIND_PITCH = Object.freeze({
  CENTER_R: 4.5, // 3 m
  AREA_R: 9, // the penalty area: 6 m round each post, joined by a straight line
  SPOT_X: 21, // the 6 m penalty spot, from the centre
  SPOT2_X: 18, // the second spot, 8 m
  THIRD_X: 12, // the dashed lines between the thirds, 12 m from each goal line
  GOAL_AREA_DEPTH: 3, // "pole bramkowe", 2 m x 5 m: the keeper's
  GOAL_AREA_HALF_WIDTH: 4.75,
});

// ---------------------------------------------------------------------------
// PRESS_TUNING: pressing, tackling and interceptions (calmer, more readable duels).
// Per-difficulty values (aiPressRange, aiTackleRange, aiTackleCooldown, aiLungeChance, aiEngageSec,
// aiInterceptChance) live in DIFFICULTY; adaptiveAi.js nudges them when blue trails.
// ---------------------------------------------------------------------------
export const PRESS_TUNING = Object.freeze({
  // Presser: the blue outfielder nearest the ball. He keeps the job until another one is this much nearer
  // (no two players taking turns to charge in). Everyone else holds shape / covers / marks lanes.
  PRESSER_SWAP_MARGIN: 1.6,
  // Near his own box (carrier within SECOND_PRESS_ZONE of the goal) the cover man becomes a second presser:
  // lunge chance x SECOND_LUNGE_MULT, engage wait x SECOND_ENGAGE_MULT, shadowing SECOND_LATERAL off the goal line
  SECOND_PRESS_ZONE: 22,
  SECOND_LUNGE_MULT: 0.8,
  SECOND_ENGAGE_MULT: 1.0,
  SECOND_LATERAL: 1.7,
  BOX_ENGAGE_MULT: 0.6, // inside SECOND_PRESS_ZONE every presser's engage wait is x this (defenders commit sooner near goal)
  // Jockeying: the presser shadows the carrier goal-side at JOCKEY_DIST, closing to JOCKEY_DIST_CLOSE once
  // he has been engaged (within ENGAGE_RANGE) for aiEngageSec. Out of range the engage clock runs back down.
  JOCKEY_DIST: 2.2,
  JOCKEY_DIST_CLOSE: 1.5,
  JOCKEY_DIST_BOX: 1.45, // ...and never further than this once the carrier is inside SECOND_PRESS_ZONE (shots get pressured)
  JOCKEY_LEAD_SEC: 0.22, // aims this far ahead of the carrier's run while closing down (no lead once engaged)
  JOCKEY_SPEED_MULT: 0.94, // speed while within ENGAGE_RANGE (steady, not charging)
  MATCH_PACE_SPEED: 5.8, // ...unless the carrier runs faster than this: then he drops off at a sprint (no running him over)
  ENGAGE_RANGE: 3.6,
  ENGAGE_DECAY: 1.5, // engage clock falls this many s per s when out of range
  // A carrier who just stands on the ball (slower than STILL_SPEED) gives the presser nothing to wait for:
  // engaged for STILL_WAIT_SEC more, he walks in over STILL_CLOSE_SEC on the ball. The ball is at the
  // carrier's feet in front of him, so a presser beside or behind him first goes round at STILL_ORBIT_DIST
  // (STILL_ORBIT_STEP rad ahead of where he is) and only then steps in to STILL_DIST in front of him, where
  // he pokes at the ball and leans on him (passive contact). He lunges at a standing carrier only from the
  // ball side (within STILL_LUNGE_ANGLE_DEG of his facing: from the side it is the man first, a foul), and
  // a standing carrier gets no close-control shield against that lunge (WIN_SHIELD)
  STILL_SPEED: 1.2,
  STILL_WAIT_SEC: 0.5,
  STILL_CLOSE_SEC: 0.7,
  STILL_DIST: 0.85,
  STILL_ORBIT_DIST: 1.9,
  STILL_ORBIT_STEP: 1.0,
  STILL_FRONT_RAD: 0.6, // within this of straight in front he stops going round and steps in
  STILL_LUNGE_ANGLE_DEG: 60,
  // Lunge decision (AI): rolled every LUNGE_CHECK_SEC once engaged long enough and within aiTackleRange,
  // only from the front / side of the carrier's run (angle from his run direction <= LUNGE_MAX_ANGLE_DEG)
  LUNGE_CHECK_SEC: 0.28,
  LUNGE_MAX_ANGLE_DEG: 125,
  SPRINT_TOUCH_BONUS: 0.08, // + lunge chance when the carrier sprints (heavier touches)
  // ...and only when the lunge reads as fair (ai.js lungeOutlook: the lunge stepped ahead against the carrier's
  // run with the referee's rules, fouls.js): it gets the ball at least LUNGE_BALL_FIRST nearer than the man,
  // not from behind. It is aimed at the ball LUNGE_LEAD_SEC (a slide: LUNGE_LEAD_SLIDE_SEC) ahead of the
  // carrier's run, not at his body. No fair lunge on: MISTIMED_CHANCE of those rolls he dives in anyway, at the
  // man, as he used to every time (the AI's ordinary fouls); otherwise he jockeys on and, for LUNGE_WAIT_SEC,
  // looks again every LUNGE_WAIT_STEP_SEC and goes the moment a fair lunge shows
  LUNGE_BALL_FIRST: 0.1,
  LUNGE_LEAD_SEC: 0.07,
  LUNGE_LEAD_SLIDE_SEC: 0.14,
  LUNGE_WAIT_SEC: 0.45,
  LUNGE_WAIT_STEP_SEC: 0.08,
  MISTIMED_CHANCE: 0.08,
  // After a foul the fouling side's AI players are on a warning: no mistimed and no desperate lunges for
  // FOUL_CALM_SEC of live play (the man who fouled: FOUL_CALM_FOULER_SEC), so one whistle is not followed
  // by the next; fair lunges, jockeying and body contact go on as usual
  FOUL_CALM_SEC: 10,
  FOUL_CALM_FOULER_SEC: 20,
  // In front of its own goal an AI side (not the human's team-mates) goes in harder: with the carrier in its
  // penalty area or within BOX_ZONE_PAD of it, the wait between lunge checks is x BOX_CHECK_MULT, the lunge
  // chance is + BOX_LUNGE_BONUS, a lunge that is not on is thrown anyway with BOX_MISTIMED_CHANCE, a beaten
  // defender brings his man down with BOX_DESPERATE_CHANCE, and the warning after a foul is BOX_CALM_CUT_SEC shorter
  BOX_ZONE_PAD: 4,
  BOX_CALM_CUT_SEC: 6,
  BOX_CHECK_MULT: 0.6,
  BOX_LUNGE_BONUS: 0.15,
  BOX_MISTIMED_CHANCE: 0.45,
  BOX_DESPERATE_CHANCE: 0.4,
  // Desperation: a defender chasing a carrier into his own final third may still lunge from behind
  // (that's where the fouls / penalties come from) — no engage wait, its own small chance
  DESPERATE_ZONE: 20, // carrier within this of the defender's goal line
  DESPERATE_GOALWARD: 0.5, // ...and running at the goal: this share of his speed points at the goal line
  DESPERATE_CHANCE: 0.1, // [0.3] (around the penalty area: BOX_DESPERATE_CHANCE)
  // After a lunge that did not win the ball the AI backs off (jockeys at JOCKEY_DIST, no lunge) for
  // FAIL_RECOVER_SEC and its tackle cooldown is FAIL_COOLDOWN_MULT longer
  FAIL_RECOVER_SEC: 1.4,
  FAIL_COOLDOWN_MULT: 1.5,
  // Lunge resolution (every tackler, matchEngine._resolveBallInteractions): a lunge that reaches the ball wins
  // it with WIN_(AI|USER) + (def - carrier pac) * WIN_DEF_K + frontness * WIN_FRONT_K - shield, where shield =
  // WIN_SHIELD when the carrier is jogging with close control (not sprinting; vs AI tacklers only — the human's
  // timing is his skill). Clamped to WIN_MIN..WIN_MAX.
  WIN_AI: 0.4, // [0.32, when the AI lunged at the man from any angle: now it goes when the ball is there to be won]
  WIN_USER: 0.78,
  WIN_SLIDE_USER: 0.45, // slides require front/clean timing; reckless side/back slides lose reliability & risk fouls
  // [0.58 + front * 0.24: a head-on human slide that reached the ball won it ~80% (sim: 76-81% of slides with contact)]
  WIN_SLIDE_FRONT_K: 0.24, // bonus for clean head-on slide, penalty when chasing from behind (AI slides)
  WIN_SLIDE_FRONT_K_USER: 0.15, // ...the human's: head-on ~60%, from the side ~45%, the rest he rides
  WIN_DEF_K: 0.006,
  WIN_FRONT_K: 0.1,
  WIN_SHIELD: 0.15,
  WIN_MIN: 0.18,
  WIN_MAX: 0.9,
  MISS_STUN_SEC: 0.38, // beaten tackler stumbles...
  MISS_SLIDE_STUN_SEC: 0.52, // ...a missed slide leaves you briefly sprawled on the turf
  MISS_CARRIER_IMMUNE: 0.55, // ...and the carrier is safe from the next challenge this long
  // Passive body contact (no lunge), AI defenders: within PASSIVE_REACH of the ball a challenge roll every
  // PASSIVE_INTERVAL_AI s with chance BASE + (def - pac) * PASSIVE_DEF_K (+ SPRINT bonus), clamped MIN..MAX
  PASSIVE_REACH: 1.0, // [1.05]
  PASSIVE_INTERVAL_AI: 0.45, // [0.3]
  PASSIVE_BASE_AI: 0.14, // [0.3]
  PASSIVE_SPRINT_BONUS: 0.05,
  PASSIVE_DEF_K: 0.006,
  PASSIVE_MIN: 0.04,
  PASSIVE_MAX: 0.45,
  // ...the human's controlled player keeps the original contain-and-press numbers
  PASSIVE_REACH_USER: 1.05,
  PASSIVE_INTERVAL_USER: 0.3,
  PASSIVE_BASE_USER: 0.3,
  PASSIVE_DEF_K_USER: 0.008,
  PASSIVE_MIN_USER: 0.12,
  PASSIVE_MAX_USER: 0.6,
  // Ball winner can't be robbed straight back by anyone for WINNER_IMMUNE_SEC (as before); AI defenders also
  // leave a fresh ball winner (WINNER_GUARD_SEC) and the first touch of a pass (RECEIVE_GUARD_SEC) alone
  WINNER_IMMUNE_SEC: 0.42,
  WINNER_GUARD_SEC: 0.85,
  RECEIVE_GUARD_SEC: 0.3,
  // a keeper who has just caught it: once it is out of his hands (MATCH_TIMINGS.GK_HOLD_SEC) the AI still
  // gives him this long to put it down and look up before anyone may nick it; after that he is pressed
  // like any other man on the ball
  GK_RELEASE_GUARD_SEC: 1.3,
  // Interceptions: an opponent of the passer reaching a live pass controls it with chance
  //   base (AI blue: difficulty.aiInterceptChance, red AI: RED_INTERCEPT, the human: USER_INTERCEPT),
  //   rising to 1 as the ball slows from INTERCEPT_FAST_SPEED to INTERCEPT_SLOW_SPEED; a miss lets it run on
  //   and he can't try again for INTERCEPT_MISS_SEC
  INTERCEPT_REACH: 1.0, // [1.15] (the pass target keeps 1.48)
  INTERCEPT_FAST_SPEED: 17,
  INTERCEPT_SLOW_SPEED: 6,
  INTERCEPT_MISS_SEC: 0.45,
  INTERCEPT_EARLY_MULT: 0.5, // AI x this while the pass is fresh off the boot (ball.pickupCooldown, first 0.24 s)
  USER_INTERCEPT: 0.92,
  // the human's SLIDE into an opponent's pass (it reaches 1.92 instead of INTERCEPT_REACH): SLIDE_CUT_USER on a
  // firm pass, + (1 - it) * slowK * SLIDE_CUT_SLOW_K as it slows [was USER_INTERCEPT: the AI passes away from a
  // slide and ~90% of those passes ended at the slider's boot, most of the "won" slides in the sim]
  SLIDE_CUT_USER: 0.5,
  SLIDE_CUT_SLOW_K: 0.6,
  RED_INTERCEPT: 0.5,
  // AI pass choice (ai.findBestPassTarget avoidBlocked): an opponent within PASS_BLOCK_RADIUS of the lane, between
  // passer and receiver, costs the option up to PASS_BLOCK_PENALTY score (the human's aimed passes are unaffected)
  PASS_BLOCK_RADIUS: 1.3,
  PASS_BLOCK_PENALTY: 45,
  // Red AI team-mates: one helper steps in only while the human is far from the carrier
  RED_HELP_USER_DIST: 7.5,
  RED_HELP_RANGE: 12.5,
  RED_TACKLE_RANGE: 1.85, // [2.1]
  RED_LUNGE_CHANCE: 0.34, // [0.42 per 0.3 s]
  RED_ENGAGE_SEC: 0.45,
  RED_TACKLE_COOLDOWN: 2.4, // [1.6]
  // PODWOJENIE (shielding.js): the team-mate comes in even with the human right there, round to the ball side of
  // the carrier: by himself once a rival has held it up for DOUBLE_AFTER_SEC within DOUBLE_ZONE of our goal, or
  // called (the ZASTAW button held without the ball) from up to DOUBLE_CALL_RANGE
  DOUBLE_AFTER_SEC: 0.9,
  DOUBLE_ZONE: 30,
  DOUBLE_RANGE: 16,
  DOUBLE_CALL_RANGE: 24,
  DOUBLE_ENGAGE_SEC: 0.2,
  DOUBLE_LUNGE_CHANCE: 0.5,
  DOUBLE_SLOW: 2.8, // a carrier slower than this (a shielding walk): straight round to the ball, no jockeying
});

// Position matching helpers for Polish squad_roster.json labels
function normalizePos(pos) {
  const s = String(pos || '').toLowerCase();
  if (s.includes('bramk') || s === 'gk' || s === 'br') return 'GK';
  if (s.includes('obro') || s === 'def' || s === 'obr') return 'DEF';
  if (s.includes('pomoc') || s === 'mid' || s === 'pom') return 'MID';
  if (s.includes('napast') || s === 'fwd' || s === 'nap') return 'FWD';
  return 'MID';
}

export function getPlayerRole(playerData) {
  return normalizePos(playerData?.pos || playerData?.role);
}

// Safely extract numeric football stats (60..95) with sensible position-based defaults
export function getPlayerStats(playerData) {
  const raw = playerData?.stats || {};
  const role = getPlayerRole(playerData);
  const defaults =
    role === 'GK'
      ? { pac: 66, sho: 58, pas: 72, def: 70, gk: 82 }
      : role === 'DEF'
        ? { pac: 75, sho: 64, pas: 73, def: 82, gk: 45 }
        : role === 'MID'
          ? { pac: 78, sho: 74, pas: 82, def: 74, gk: 42 }
          : { pac: 83, sho: 84, pas: 75, def: 58, gk: 40 };

  const clampStat = (v, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(40, Math.min(99, n)) : fb;
  };

  return {
    pac: clampStat(raw.pac, defaults.pac),
    sho: clampStat(raw.sho, defaults.sho),
    pas: clampStat(raw.pas, defaults.pas),
    def: clampStat(raw.def, defaults.def),
    gk: clampStat(raw.gk, defaults.gk),
  };
}

function getPlayerKey(p) {
  return p?.slug || String(p?.idx ?? p?.display ?? '');
}

function getOverallScore(p, targetRole) {
  const s = getPlayerStats(p);
  if (targetRole === 'GK') return s.gk * 1.4 + s.pas * 0.3;
  if (targetRole === 'DEF') return s.def * 1.2 + s.pac * 0.5 + s.pas * 0.4;
  if (targetRole === 'MID') return s.pas * 1.1 + s.pac * 0.6 + s.sho * 0.4 + s.def * 0.4;
  return s.sho * 1.2 + s.pac * 0.8 + s.pas * 0.3;
}

/**
 * Picks balanced, duplicate-free 6 Red + 6 Blue squads from the 28-player roster.
 * Squad order is strictly [GK, DEF, DEF, MID, MID, FWD].
 * Red features iconic Wisła core (Łubik, Uryga, Krzyżanowski, Duda, Carbó, Rodado).
 */
export function pickAutoSquads(roster) {
  if (!Array.isArray(roster) || roster.length === 0) {
    return { red: [], blue: [] };
  }

  const bySlug = new Map();
  for (const p of roster) {
    if (p?.slug) bySlug.set(p.slug.toLowerCase(), p);
  }

  const used = new Set();
  const takePreferred = (slugs, role) => {
    for (const slug of slugs) {
      const cand = bySlug.get(slug);
      if (cand && !used.has(getPlayerKey(cand))) {
        used.add(getPlayerKey(cand));
        return cand;
      }
    }
    return takeBestByRole(role);
  };

  const takeBestByRole = (role) => {
    let best = null;
    let bestScore = -Infinity;
    for (const p of roster) {
      const k = getPlayerKey(p);
      if (used.has(k)) continue;
      const roleBonus = getPlayerRole(p) === role ? 1000 : 0;
      const score = roleBonus + getOverallScore(p, role);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best) used.add(getPlayerKey(best));
    return best;
  };

  // Iconic Red 6: Łubik (GK), Uryga & Krzyżanowski (DEF), Duda & Carbó (MID), Rodado (FWD)
  const redPlan = [
    { role: 'GK', slugs: ['lubik', 'letkiewicz'] },
    { role: 'DEF', slugs: ['uryga', 'biedrzycki'] },
    { role: 'DEF', slugs: ['krzyzanowski', 'mikulec'] },
    { role: 'MID', slugs: ['duda', 'ertlthaler'] },
    { role: 'MID', slugs: ['carbo', 'meseguer'] },
    { role: 'FWD', slugs: ['rodado', 'duarte'] },
  ];

  // Strong, balanced Blue 6 rival squad (zero overlap)
  const bluePlan = [
    { role: 'GK', slugs: ['letkiewicz', 'stepak', 'neugebauer'] },
    { role: 'DEF', slugs: ['jaroch', 'grujcic', 'giger'] },
    { role: 'DEF', slugs: ['biedrzycki', 'lelieveld', 'maisonneuve'] },
    { role: 'MID', slugs: ['igbekeme', 'bozic', 'tokarczyk'] },
    { role: 'MID', slugs: ['ertlthaler', 'kuziemka', 'meseguer'] },
    { role: 'FWD', slugs: ['duarte', 'youan', 'guillemenot'] },
  ];

  const red = [];
  const blue = [];

  for (const slot of redPlan) {
    const p = takePreferred(slot.slugs, slot.role);
    if (p) red.push(p);
  }
  for (const slot of bluePlan) {
    const p = takePreferred(slot.slugs, slot.role);
    if (p) blue.push(p);
  }

  return { red, blue };
}

/**
 * Picks randomized balanced 6v6 squads (1 GK, 2 DEF, 2 MID, 1 FWD per team, no duplicates).
 */
export function pickRandomSquads(roster) {
  if (!Array.isArray(roster) || roster.length === 0) {
    return { red: [], blue: [] };
  }

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const pools = {
    GK: shuffle(roster.filter((p) => getPlayerRole(p) === 'GK')),
    DEF: shuffle(roster.filter((p) => getPlayerRole(p) === 'DEF')),
    MID: shuffle(roster.filter((p) => getPlayerRole(p) === 'MID')),
    FWD: shuffle(roster.filter((p) => getPlayerRole(p) === 'FWD')),
  };
  const allShuffled = shuffle(roster);
  const used = new Set();

  const draw = (role) => {
    while (pools[role].length > 0) {
      const cand = pools[role].pop();
      const k = getPlayerKey(cand);
      if (!used.has(k)) {
        used.add(k);
        return cand;
      }
    }
    for (const cand of allShuffled) {
      const k = getPlayerKey(cand);
      if (!used.has(k)) {
        used.add(k);
        return cand;
      }
    }
    return null;
  };

  const roles = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD'];
  const red = [];
  const blue = [];
  for (const role of roles) {
    const r = draw(role);
    const b = draw(role);
    if (r) red.push(r);
    if (b) blue.push(b);
  }
  return { red, blue };
}

// ---------------------------------------------------------------------------
// Human shot styles (matchEngine._executeShot): finesse curler (Shift / pad RB + shoot) and the
// chip over an advancing keeper (hold shoot, then tap lob: D then A / pad X then B).
// ---------------------------------------------------------------------------
export const SHOT_STYLE_TUNING = Object.freeze({
  // Finesse: placed, curling, far corner. Kick power = MIN + (MAX - MIN) * charge (normal shots use the charge 1:1)
  FINESSE_POWER_MIN: 0.4,
  FINESSE_POWER_MAX: 0.7,
  FINESSE_ERR_MULT: 0.62, // placement error x this (no over-hit error: the kick power stays under POWER_SAFE)
  FINESSE_TARGET_Z: 3.1, // aim |z| (post at 3.8): stick picks the side, no stick = far post
  FINESSE_Z_MIN: 2.5,
  FINESSE_Z_MAX: 3.3,
  FINESSE_CURVE: 13, // lateral curl accel (u/s^2) * (0.8 + 0.3 * shooting skill)
  FINESSE_HEIGHT: 1.05, // crossing height at the goal = HEIGHT + kick power * HEIGHT_POWER (+ noise)
  FINESSE_HEIGHT_POWER: 0.9,
  FINESSE_HEIGHT_ERR: 0.22,
  FINESSE_GK_CURVE_READ: 0.6, // keepers read this share of their usual curve read on a finesse curler
  FINESSE_GK_REACT_EXTRA: 0.05, // ...and react this much later (s): it starts outside the post
  // Chip: apex height = APEX_MIN + (APEX_MAX - APEX_MIN) * charge; the speed is solved so the ball drops
  // through GOAL_Y at the goal line (length error grows with distance and over-charge)
  CHIP_APEX_MIN: 4.6,
  CHIP_APEX_MAX: 6.2,
  CHIP_GOAL_Y: 1.55,
  CHIP_Y_ERR: 0.3,
  CHIP_LEN_ERR: 0.05, // relative horizontal speed error (std-dev) ...
  CHIP_LEN_ERR_DIST: 0.035, // ... + this per 10 units of distance
  CHIP_OVERCHARGE_FROM: 0.85, // charge above this floats it long (over the bar)
  CHIP_OVERCHARGE_LEN: 0.18,
  CHIP_DEFAULT_POWER: 0.3, // A and D pressed in the same frame (no charge yet)
});
