// Fouls, cards and sendings-off.
//
// A lunge (tackleTimer > 0) that reaches the ball carrier is checked here before the normal steal / body
// tackle resolution in MatchEngine._resolveBallInteractions:
//   - from behind (the tackler comes from >= BEHIND_ANGLE_DEG off the carrier's facing / run) AND he gets
//     the man before the ball (closer to the carrier than to the ball)  -> foul with BEHIND_FOUL_P;
//   - a clumsy lunge that reaches the carrier but not the ball              -> foul with CLUMSY_FOUL_P.
// Chances scale with the tackle kind (slide / poke), the tackler's DEF rating and AI_FOUL_MULT for AI
// tacklers (both teams' AI players; the human's controlled player is not scaled).
// A foul: whistle, the fouled team gets a direct free kick at the spot (setPieces.js decides direct with a
// wall / quick restart) or a penalty when it happened inside the fouling team's own penalty area.
// Cards: yellow for a reckless foul (a slide from behind through the man) or a repeat offender (3rd foul+), red for
// a second yellow or (rarely) a very late lunge. A red card removes the player for the rest of the match
// (sendOffPlayer): he walks off, his team plays a man short and its formation is re-slotted.
//
// Ends change at half time: everything here uses ownGoalX / oppGoalX (sides.js).
//
// PRZYWILEJ KORZYŚCI (advantage): a foul outside the box where the fouled side keeps the ball (the victim rides
// it) or it runs on to a team-mate already going forward is not whistled at once. engine.advantage runs for
// ADVANTAGE_TUNING.WINDOW_SEC: the referee spreads both arms forward (referee.js 'advantage'), the HUD counts it
// down under the scorebug (matchHud.js, state.advantage). The fouled side loses the ball inside the window ->
// the referee whistles and brings it back: the free kick from the spot of the original foul (+ its card). The
// window runs out with the move still on, or a goal / a corner comes of it -> play on; a card the foul earned
// waits (engine.pendingCards) for the next stoppage (flushPendingCards: a set piece, a goal, the end of a half).
// Penalties (a foul in the box) and straight reds are always whistled at once. Events: 'advantage' (the foul,
// counted like any foul), 'advantage_end' { outcome: 'played' | 'back' } and, when it comes back, the usual 'foul'
// with advantageBack: true (no second count). Engine-side only: online the server runs it and the clients get
// the events and state.advantage like everything else.

import { PITCH, FORMATIONS_6V6, SLOT_ROLES, TACKLE_TUNING, PRESS_TUNING, BLIND_PITCH } from './constants.js';
import { BLIND, blindTeamFoul } from './blindFootball.js';
import { clamp } from './physics.js';
import { ownGoalX, oppGoalX, attackDir } from './sides.js';
import { SHIELD_TUNING } from './shielding.js';

export const FOUL_TUNING = Object.freeze({
  // Geometry
  BEHIND_ANGLE_DEG: 102, // angle between the carrier's facing / run and the carrier->tackler direction
  MAN_FIRST_MARGIN: 0.04, // tackler this much closer to the carrier than to the ball = "man before ball"
  CARRIER_RUN_SPEED: 1.5, // above this the carrier's velocity defines "facing", below it his yaw
  // Foul chances (per lunge that reaches the carrier)
  BEHIND_FOUL_P: 0.86,
  BEHIND_SLIDE_CLIP_P: 0.56, // slide from behind even when grazing the ball (through the legs)
  CLUMSY_FOUL_P: 0.58, // reaches the carrier, not the ball, not from behind (slides scale up via SLIDE_MULT)
  SLIDE_RECKLESS_P: 0.34, // side / diagonal slide that scythes into the carrier's body while reaching the ball
  SLIDE_RECKLESS_DIST: 1.55, // max tackler->carrier distance to count as scything into the legs
  // A slide from behind into the man: players never overlap (physics.js resolvePlayerCollisions keeps them
  // ~1.55 apart, more than SLIDE_BODY_REACH), so going through his legs from behind is contact at that gap
  SLIDE_BEHIND_CONTACT: 1.68, // tackler <-> carrier distance that counts as taking the man from behind
  SLIDE_BEHIND_CLOSING: 2.0, // ...while the slide still closes on him at this speed (u/s), not sliding past
  SLIDE_MULT: 1.35,
  POKE_MULT: 0.55,
  // The human's slide that took the ball cleanly can still take the man with it (the follow-through): within
  // FOLLOW_DIST of the carrier, FOLLOW_FRONT_P head-on / FOLLOW_SIDE_P from the side, x clamp(speed / 9, 0.6,
  // 1.2), then x SLIDE_MULT like every slide [was 0: a clean front slide never fouled, sim 6-8% fouls head-on]
  FOLLOW_DIST: 2.0,
  FOLLOW_FRONT_P: 0.2,
  FOLLOW_SIDE_P: 0.2,
  // ...and slides in a row: the human's next slide within SERIES_SEC of the last one fouls SERIES_MULT[n] as often
  SERIES_SEC: 4,
  SERIES_MULT: [1, 1.5, 1.8],
  AI_FOUL_MULT: 0.72, // AI tacklers stay slightly more disciplined than a human spamming slide
  BOOKED_AI_MULT: 0.5, // ...and a booked AI player even more so
  BOX_AI_MULT: 0.78, // ...and so is an AI defender in his own penalty area
  DEF_SKILL_K: 0.006, // chance * (1 - (def - 70) * K): good defenders foul a little less
  // Cards
  // reckless (yellow) = a slide from behind through the man at >= this speed (a slide meets the legs at
  // ~5.5-8 u/s from 3+ m, ~12 from close in; was 8.25, when slides from behind could not reach the man)
  RECKLESS_SPEED: 4.5,
  RECKLESS_LATE: 0.6, // ...that gets the man at least this much before the ball
  YELLOW_RECKLESS_P: 0.88, // a reckless slide through the man from behind: (almost) always booked
  YELLOW_REPEAT_P: Object.freeze([0, 0, 0.35, 1.0]), // by the player's foul count (index = count, last repeats)
  SECOND_YELLOW_P: 0.1, // a booked player's non-reckless foul -> second yellow (+ the repeat chance above)
  VERY_LATE_SPEED: 9.4, // straight red: a slide from behind at this speed... [12.0; scaled with the lunge speed]
  VERY_LATE_MARGIN: 0.82, // ...that goes clean through the man (lateBy tops out ~0.85: ball at his feet)
  STRAIGHT_RED_P: 0.1,
  // Restart
  VICTIM_STUN_SEC: 0.9,
  FOULER_STOP: 0.25, // fouler keeps this share of his lunge speed
  // Sent-off walk: down the players' tunnel in the main stand (Stand A, north = -Z, the arch at x 0, z ~ -23.3;
  // scene/introShots.js TUNNEL): first to the apron in front of it, then in under the arch, then gone
  WALK_OFF_SPEED: 3.4,
  TUNNEL_X: 0,
  TUNNEL_APRON_Z: -(19 + 1.6), // in front of the arch, past the north touchline (PITCH.HALF_WIDTH 19)
  TUNNEL_IN_Z: -24.4, // inside the arch: out of sight
});

const F = FOUL_TUNING;
const COS_BEHIND = Math.cos((F.BEHIND_ANGLE_DEG * Math.PI) / 180);

/** Match minute 1..90 for the current clock (same formula as goals). */
export function matchMinute(engine) {
  if (typeof engine.matchMinute === 'function') return engine.matchMinute(); // incl. extra time
  const total = engine.halfDurationSec * 2;
  return clamp(Math.ceil((Math.max(1, engine.clockSec) / total) * 90), 1, 90);
}

/** Carrier's facing: his run direction when moving, otherwise where he looks (also foulRisk.js). */
export function carrierFacing(carrier) {
  const sp = Math.hypot(carrier.vel.x, carrier.vel.z);
  if (sp > F.CARRIER_RUN_SPEED) return { x: carrier.vel.x / sp, z: carrier.vel.z / sp };
  return { x: Math.sin(carrier.yaw), z: Math.cos(carrier.yaw) };
}

/**
 * A slide from behind (>= BEHIND_ANGLE_DEG off the carrier's facing) that has reached the man: within
 * SLIDE_BEHIND_CONTACT and still closing on him. MatchEngine counts it as a body hit (the ball is beyond
 * him), checkTackleFoul then judges it as a foul from behind (man before ball).
 */
export function slideThroughFromBehind(tackler, carrier, distToCarrier) {
  if (!tackler || !carrier || tackler.tackleKind !== 'slide' || !(distToCarrier <= F.SLIDE_BEHIND_CONTACT)) return false;
  const tx = tackler.pos.x - carrier.pos.x;
  const tz = tackler.pos.z - carrier.pos.z;
  const tl = Math.hypot(tx, tz) || 1;
  const face = carrierFacing(carrier);
  if ((face.x * tx + face.z * tz) / tl > COS_BEHIND) return false;
  const closing = -((tackler.vel.x - carrier.vel.x) * tx + (tackler.vel.z - carrier.vel.z) * tz) / tl;
  return closing >= F.SLIDE_BEHIND_CLOSING;
}

/**
 * What a lunge touches right now: the ball (wonBall), only the man (bodyHit) or nothing yet.
 * `tackler` mid-lunge { pos, vel, yaw, tackleKind }, `carrier` { pos, vel, yaw }, the ball at his feet.
 * One reading for MatchEngine._resolveBallInteractions and for the AI weighing a lunge (ai.js lungeOutlook).
 */
export function tackleContact(tackler, carrier, ballPos) {
  const isSlide = tackler.tackleKind === 'slide';
  const distToBall = Math.hypot(ballPos.x - tackler.pos.x, ballPos.z - tackler.pos.z);
  const distToCarrier = Math.hypot(carrier.pos.x - tackler.pos.x, carrier.pos.z - tackler.pos.z);
  // Sweeping slide tackle requires real aim & timing: ball must be in front of the slide path,
  // and crashing into the carrier's body substantially before the ball counts as a bodyHit!
  const reach = isSlide ? TACKLE_TUNING.SLIDE_REACH : TACKLE_TUNING.POKE_REACH;
  let slideAligned = true;
  if (isSlide && distToBall > 0.85) {
    const sv = Math.hypot(tackler.vel.x, tackler.vel.z);
    const sfx = sv > 0.5 ? tackler.vel.x / sv : Math.sin(tackler.yaw);
    const sfz = sv > 0.5 ? tackler.vel.z / sv : Math.cos(tackler.yaw);
    const bdx = (ballPos.x - tackler.pos.x) / Math.max(distToBall, 1e-3);
    const bdz = (ballPos.z - tackler.pos.z) / Math.max(distToBall, 1e-3);
    slideAligned = sfx * bdx + sfz * bdz >= -0.05;
  }
  const manClearlyFirst = isSlide && distToCarrier <= TACKLE_TUNING.SLIDE_MAN_FIRST && distToBall - distToCarrier > 0.14;
  const wonBall = slideAligned && !manClearlyFirst && distToBall <= reach;
  // (a slide from behind meets the legs at the collision gap, slideThroughFromBehind)
  const bodyHit =
    !wonBall &&
    (distToCarrier <= (isSlide ? TACKLE_TUNING.SLIDE_BODY_REACH : 1.68) || (isSlide && slideThroughFromBehind(tackler, carrier, distToCarrier)));
  return { distToBall, distToCarrier, wonBall, bodyHit };
}

/**
 * The picture of a lunge that reached the ball (wonBall) or only the man (bodyHit): { p, kind, fromBehind,
 * lateBy, slide, speed } with p = the foul chance before the tackler's own multipliers (0 = a fair challenge).
 * No dice, no engine: the referee (checkTackleFoul) and the AI's judgement of a lunge share it.
 */
export function tackleFoulPicture(tackler, carrier, { distToBall, distToCarrier, bodyHit }) {
  const face = carrierFacing(carrier);
  const tx = tackler.pos.x - carrier.pos.x;
  const tz = tackler.pos.z - carrier.pos.z;
  const tl = Math.hypot(tx, tz) || 1;
  const cosA = (face.x * tx + face.z * tz) / tl; // -1 = straight behind him
  const fromBehind = cosA <= COS_BEHIND;
  const lateBy = distToBall - distToCarrier; // > 0: the man first
  const manFirst = lateBy > F.MAN_FIRST_MARGIN;
  const slide = tackler.tackleKind === 'slide';
  const speed = Math.hypot(tackler.vel.x, tackler.vel.z);

  let p = 0;
  let kind = null;
  if (fromBehind && manFirst) {
    p = F.BEHIND_FOUL_P;
    kind = 'behind';
  } else if (bodyHit) {
    p = F.CLUMSY_FOUL_P;
    kind = 'clumsy';
  } else if (slide && fromBehind && lateBy > -0.18) {
    // Sliding from behind through the carrier's legs — even a slight touch on the ball is risky
    p = F.BEHIND_SLIDE_CLIP_P;
    kind = 'behind';
  } else if (slide && distToCarrier <= F.SLIDE_RECKLESS_DIST && lateBy > -0.14 && cosA < 0.35) {
    // Reckless side / diagonal slide crashing into the player's body (clean front ball-first slides stay 0%)
    p = F.SLIDE_RECKLESS_P * clamp(speed / 9.0, 0.75, 1.3);
    kind = 'clumsy';
  }
  return { p, kind, fromBehind, lateBy, slide, speed, cosA };
}

/**
 * Was this lunge a foul? Called for a tackler mid-lunge that reached the ball (wonBall) or only the
 * carrier (bodyHit). Returns null (fair) or { fromBehind, slide, speed, lateBy, kind }.
 */
export function checkTackleFoul(engine, tackler, carrier, { distToBall, distToCarrier, wonBall, bodyHit }) {
  if (!tackler || !carrier || tackler.isGK || carrier.isGK) return null;
  if (engine.mayhem) return null; // ROZWAŁKA: no referee, no fouls (mayhem.js)
  if (!wonBall && !bodyHit) return null;
  const pic = tackleFoulPicture(tackler, carrier, { distToBall, distToCarrier, bodyHit });
  const { fromBehind, lateBy, slide, speed } = pic;
  let { p, kind } = pic;
  const human = engine.isControlledId ? engine.isControlledId(tackler.id) : tackler.id === engine.controlledId;
  // the human's clean slide: the follow-through may still take the man (FOLLOW_*)
  if (p <= 0 && human && slide && wonBall && !fromBehind && distToCarrier <= F.FOLLOW_DIST) {
    p = followThroughP(pic);
    kind = 'clumsy';
  }
  if (p <= 0) return null;
  if (human && slide) p *= seriesMult(tackler);
  p *= slide ? F.SLIDE_MULT : F.POKE_MULT;
  // ZASTAWIENIE (shielding.js): through a man holding the ball up with his back to you is a foul more often
  if (carrier.shield && fromBehind) p *= SHIELD_TUNING.FOUL_BEHIND_MULT;
  p *= clamp(1 - ((tackler.stats?.def ?? 70) - 70) * F.DEF_SKILL_K, 0.75, 1.25);
  if (!human) {
    p *= F.AI_FOUL_MULT * ((tackler.yellowCards || 0) > 0 ? F.BOOKED_AI_MULT : 1);
    if (foulRestartType(tackler.team, carrier.pos, Boolean(engine.blind)) === 'penalty') p *= F.BOX_AI_MULT;
  }
  if (Math.random() >= clamp(p, 0, 0.97)) return null;
  return { fromBehind, slide, speed, lateBy, kind, human };
}

const followThroughP = (pic) => (pic.cosA > 0.35 ? F.FOLLOW_FRONT_P : F.FOLLOW_SIDE_P) * clamp(pic.speed / 9, 0.6, 1.2);
const seriesMult = (tackler) => F.SERIES_MULT[Math.min(tackler.slideSeries || 0, F.SERIES_MULT.length - 1)];

/**
 * The human's slide that cut out a pass right at the passer's feet: the follow-through may take the passer
 * (FOLLOW_*; from behind BEHIND_SLIDE_CLIP_P), slides in a row more often (SERIES_MULT). null = a clean block.
 */
export function slideCutFoul(engine, tackler, passer) {
  if (!tackler || !passer || tackler.isGK || passer.isGK || tackler.team === passer.team) return null;
  if (engine.mayhem) return null; // ROZWAŁKA: no fouls
  const d = Math.hypot(passer.pos.x - tackler.pos.x, passer.pos.z - tackler.pos.z);
  if (d > F.FOLLOW_DIST) return null;
  const pic = tackleFoulPicture(tackler, passer, { distToBall: 0, distToCarrier: d, bodyHit: false });
  let p = pic.fromBehind ? F.BEHIND_SLIDE_CLIP_P : followThroughP(pic);
  p *= F.SLIDE_MULT * seriesMult(tackler) * clamp(1 - ((tackler.stats?.def ?? 70) - 70) * F.DEF_SKILL_K, 0.75, 1.25);
  if (Math.random() >= clamp(p, 0, 0.97)) return null;
  return { fromBehind: pic.fromBehind, slide: true, speed: pic.speed, lateBy: pic.lateBy, kind: pic.fromBehind ? 'behind' : 'clumsy', human: true };
}

/** Card for this foul: { card: 'yellow' | 'red' | null, secondYellow, reason }. */
export function decideCard(fouler, info) {
  const n = fouler.fouls || 0; // already counted this one
  const booked = (fouler.yellowCards || 0) > 0;
  const veryLate =
    info.fromBehind && info.slide && info.speed >= F.VERY_LATE_SPEED && info.lateBy >= F.VERY_LATE_MARGIN;
  if (veryLate && Math.random() < F.STRAIGHT_RED_P) return { card: 'red', secondYellow: false, reason: 'late' };

  const reckless =
    info.fromBehind && info.slide && info.speed >= F.RECKLESS_SPEED && info.lateBy >= F.RECKLESS_LATE;
  const rep = F.YELLOW_REPEAT_P;
  let pYellow = rep[Math.min(n, rep.length - 1)];
  let reason = 'persistent';
  if (reckless) {
    pYellow = Math.max(pYellow, F.YELLOW_RECKLESS_P);
    reason = 'reckless';
  } else if (booked) {
    pYellow = Math.max(pYellow, F.SECOND_YELLOW_P);
  }
  if (Math.random() >= pYellow) return { card: null, secondYellow: false, reason: null };
  if (booked) return { card: 'red', secondYellow: true, reason };
  return { card: 'yellow', secondYellow: false, reason };
}

/** Restart for a foul at `pos` by `foulingTeam`: 'penalty' inside or on the line of its own penalty area, else a free kick. */
export function foulRestartType(foulingTeam, pos, blind = false) {
  const og = ownGoalX(foulingTeam);
  // BLIND FUTBOL: the area is round the posts (BLIND_PITCH.AREA_R from the goal mouth), not a box
  if (blind) {
    const beside = Math.max(0, Math.abs(pos.z) - PITCH.GOAL_HALF_WIDTH);
    return Math.hypot(pos.x - og, beside) <= BLIND_PITCH.AREA_R + 0.15 ? 'penalty' : 'free_kick';
  }
  // The white penalty-area line (1 stud = 0.25 wide, centered on PENALTY_DEPTH / PENALTY_HALF_WIDTH) is part of the box.
  const linePad = 0.15;
  const inBox =
    Math.abs(pos.x - og) <= PITCH.PENALTY_DEPTH + linePad &&
    Math.abs(pos.z) <= PITCH.PENALTY_HALF_WIDTH + linePad;
  return inBox ? 'penalty' : 'free_kick';
}

/**
 * Whistle for a foul: stats, cards, the possible sending-off, then the restart set piece.
 * `info` from checkTackleFoul. allowAdvantage (the engine's own tackle fouls only, not the scuffle's / the
 * VAR's): the referee may play PRZYWILEJ KORZYŚCI instead (see the header). Returns 'advantage' | 'whistle'.
 */
export function awardFoul(engine, fouler, victim, info, { allowAdvantage = false } = {}) {
  const ball = engine.ball;
  const minute = matchMinute(engine);
  const pos = { x: victim.pos.x, z: victim.pos.z };
  const contactPos = { x: (victim.pos.x + fouler.pos.x) * 0.5, z: (victim.pos.z + fouler.pos.z) * 0.5 };
  let restart =
    foulRestartType(fouler.team, pos, Boolean(engine.blind)) === 'penalty' ||
    foulRestartType(fouler.team, contactPos, Boolean(engine.blind)) === 'penalty'
      ? 'penalty'
      : 'free_kick';

  // a second foul while an advantage is on: that one is over (its card is shown now, at this whistle)
  const nested = Boolean(engine.advantage);
  if (nested) endAdvantage(engine, 'played', 'foul');

  fouler.fouls = (fouler.fouls || 0) + 1;
  engine.stats.fouls[fouler.team] += 1;
  // BLIND FUTBOL: the team's fouls of the half; from ACCUM_FOULS each one outside the area is an 8 m penalty
  const teamFouls = engine.blind ? blindTeamFoul(engine, fouler.team) : 0;
  const double = teamFouls >= BLIND.ACCUM_FOULS && restart !== 'penalty';
  if (double) restart = 'penalty';
  const spotX = engine.blind && restart === 'penalty' ? (double ? BLIND_PITCH.SPOT2_X : BLIND_PITCH.SPOT_X) : null;
  // the fouling side's AI players take the whistle as a warning (ai.js aiPressCarrier; the timers run in live play)
  for (const p of engine.players) {
    if (p.team !== fouler.team) continue;
    p.foulCalm = Math.max(p.foulCalm || 0, p === fouler ? PRESS_TUNING.FOUL_CALM_FOULER_SEC : PRESS_TUNING.FOUL_CALM_SEC);
  }

  const card = decideCard(fouler, info);

  // PRZYWILEJ KORZYŚCI: the fouled side carries on (never a penalty, never a red)
  if (allowAdvantage && !nested && restart === 'free_kick' && card.card !== 'red' && !(card.card === 'yellow' && (fouler.yellowCards || 0) > 0)) {
    const mode = advantageOutlook(engine, fouler, victim);
    if (mode && Math.random() < ADVANTAGE_TUNING.REFEREE_P) {
      beginAdvantage(engine, fouler, victim, info, { mode, pos, card, minute });
      return 'advantage';
    }
  }
  if (engine.pendingCards?.length) flushPendingCards(engine); // (a stoppage: a card still owed is shown first)

  // ball dead: nobody owns it, it rolls on a moment and is placed at the spot (setPieces.js)
  ball.ownerId = null;
  ball.passTargetId = null;
  victim.hasBall = false;
  victim.stunTimer = Math.max(victim.stunTimer || 0, F.VICTIM_STUN_SEC);
  victim.animState = 'idle';
  fouler.tackleTimer = 0;
  fouler.vel.x *= F.FOULER_STOP;
  fouler.vel.z *= F.FOULER_STOP;

  engine._emitEvent({
    type: 'foul',
    team: fouler.team,
    playerId: fouler.id,
    player: fouler.data,
    victimId: victim.id,
    victimTeam: victim.team,
    pos: { x: pos.x, y: 0, z: pos.z },
    kind: info.kind,
    slide: info.slide,
    fromBehind: info.fromBehind,
    speed: Math.round(info.speed * 10) / 10,
    lateBy: Math.round(info.lateBy * 100) / 100,
    human: info.human,
    restart,
    booking: card.card, // not `card`: the separate 'card' event below is the one that counts the booking
    minute,
    ...(engine.blind ? { teamFouls, double, spotX } : {}),
  });

  if (card.card) bookPlayer(engine, fouler, card.card, card.reason, card.secondYellow);

  const spot = double ? { x: oppGoalX(victim.team) - attackDir(victim.team) * (PITCH.HALF_LENGTH - spotX), z: 0 } : pos;
  engine._setupSetPiece({ type: restart, team: victim.team, pos: spot, ...(spotX ? { spotX } : {}), foul: { foulerId: fouler.id, victimId: victim.id } });
  return 'whistle';
}

// ---------------------------------------------------------------------------------------------------
// PRZYWILEJ KORZYŚCI (advantage)
// ---------------------------------------------------------------------------------------------------

export const ADVANTAGE_TUNING = Object.freeze({
  WINDOW_SEC: 3.5, // the referee waits this long for the advantage to come
  REFEREE_P: 0.9, // he sees it and plays on (a referee is not a machine)
  // 'keep': the fouled man rides the challenge and still has the ball
  KEEP_MIN_SPEED: 2.2, // he was running with it (u/s)...
  KEEP_FWD_COS: -0.2, // ...not straight back toward his own goal
  KEEP_CLEAR: 2.4, // no other opponent this close to him
  KEEP_SLOW: 0.55, // his speed after the knock
  KEEP_IMMUNE_SEC: 0.65, // a moment to steady himself (steal-immune)
  // 'loose': knocked over, the ball runs on to a team-mate going forward
  LOOSE_RUN_SPEED: 4.2, // the ball rolls on at least this fast (u/s), along his run
  LOOSE_LOOK_SEC: 0.55, // where it will be after this...
  LOOSE_MATE_RANGE: 11, // ...a team-mate within this of that spot...
  LOOSE_MATE_MARGIN: 1.6, // ...nearer than any opponent by this (the fouler is on the floor)
  LOOSE_MATE_BACK: 3, // ...level with it or ahead (at most this far behind, toward his own goal)
  FOULER_STUN_SEC: 0.55, // the fouler is on the floor after the lunge
  // a promising move: in the other half, or a counter (few opponents goal-side of the ball)
  MIN_PROGRESS: 0.38, // share of the pitch from his own goal line
  COUNTER_GOALSIDE: 3, // or at most this many opponents goal-side
  END_FLASH_SEC: 1.1, // the HUD shows "GRAMY DALEJ" this long after it is played
});

const ADV = ADVANTAGE_TUNING;

/**
 * Can the referee play advantage for this foul (`victim` on the ball, just fouled by `fouler`)? 'keep' (he
 * rides it and keeps the ball), 'loose' (the ball runs on to a team-mate going forward) or null (whistle).
 * Pure reading of the positions; no dice.
 */
export function advantageOutlook(engine, fouler, victim) {
  if (!engine || !fouler || !victim || victim.isGK) return null;
  if (engine.advantageEnabled === false || engine.phase !== 'playing') return null;
  if ((engine.shootout && !engine.shootout.done) || engine.setPieceLive || engine.ball?.ownerId !== victim.id) return null;
  const team = victim.team;
  const fwd = attackDir(team);
  const ball = engine.ball;
  const opps = engine.players.filter((p) => p.team !== team && p !== fouler);
  const mates = engine.players.filter((p) => p.team === team && p !== victim && !p.isGK);
  // a promising move: up the pitch, or a counter with few men back
  const progress = (victim.pos.x * fwd + PITCH.HALF_LENGTH) / (2 * PITCH.HALF_LENGTH);
  const goalside = opps.filter((p) => !p.isGK && (p.pos.x - ball.pos.x) * fwd > 0).length;
  if (progress < ADV.MIN_PROGRESS && goalside > ADV.COUNTER_GOALSIDE) return null;

  // 'keep': running with it, going forward (or across), nobody else on top of him
  const sp = Math.hypot(victim.vel.x, victim.vel.z);
  const fwdCos = sp > 1e-3 ? (victim.vel.x * fwd) / sp : -1;
  const crowd = opps.some((p) => Math.hypot(p.pos.x - victim.pos.x, p.pos.z - victim.pos.z) < ADV.KEEP_CLEAR);
  if (sp >= ADV.KEEP_MIN_SPEED && fwdCos >= ADV.KEEP_FWD_COS && !crowd) return 'keep';

  // 'loose': the ball runs on along his run; a team-mate gets there first, level with it or ahead
  const run = advantageRunOn(victim);
  const at = { x: ball.pos.x + run.vx * ADV.LOOSE_LOOK_SEC, z: ball.pos.z + run.vz * ADV.LOOSE_LOOK_SEC };
  let mateD = Infinity;
  for (const m of mates) {
    if ((m.pos.x - at.x) * fwd < -ADV.LOOSE_MATE_BACK) continue;
    mateD = Math.min(mateD, Math.hypot(m.pos.x - at.x, m.pos.z - at.z));
  }
  if (mateD > ADV.LOOSE_MATE_RANGE) return null;
  let oppD = Infinity;
  for (const o of opps) oppD = Math.min(oppD, Math.hypot(o.pos.x - at.x, o.pos.z - at.z));
  return mateD + ADV.LOOSE_MATE_MARGIN < oppD ? 'loose' : null;
}

/** The ball running on from a knocked-over carrier: along his run (or his facing), at least LOOSE_RUN_SPEED. */
function advantageRunOn(victim) {
  const sp = Math.hypot(victim.vel.x, victim.vel.z);
  const fx = sp > 0.5 ? victim.vel.x / sp : Math.sin(victim.yaw);
  const fz = sp > 0.5 ? victim.vel.z / sp : Math.cos(victim.yaw);
  const v = Math.max(ADV.LOOSE_RUN_SPEED, sp * 0.85);
  return { vx: fx * v, vz: fz * v };
}

/** The referee plays on: engine.advantage, the victim keeps it / the ball runs on, 'advantage' event. */
function beginAdvantage(engine, fouler, victim, info, { mode, pos, card, minute }) {
  const ball = engine.ball;
  fouler.tackleTimer = 0;
  fouler.vel.x *= F.FOULER_STOP;
  fouler.vel.z *= F.FOULER_STOP;
  if (mode === 'keep') {
    victim.vel.x *= ADV.KEEP_SLOW;
    victim.vel.z *= ADV.KEEP_SLOW;
    victim.stealImmuneTimer = Math.max(victim.stealImmuneTimer || 0, ADV.KEEP_IMMUNE_SEC);
  } else {
    // knocked over; the ball runs on (not back to the fouler, who is on the floor too)
    const run = advantageRunOn(victim);
    ball.ownerId = null;
    ball.passTargetId = null;
    victim.hasBall = false;
    victim.stunTimer = Math.max(victim.stunTimer || 0, F.VICTIM_STUN_SEC);
    victim.animState = 'idle';
    fouler.stunTimer = Math.max(fouler.stunTimer || 0, ADV.FOULER_STUN_SEC);
    ball.vel.x = run.vx;
    ball.vel.z = run.vz;
    ball.vel.y = 0;
    ball.lastTouchTeam = victim.team;
    ball.pickupIgnoreId = victim.id;
    ball.pickupCooldown = Math.max(ball.pickupCooldown || 0, 0.35);
  }
  engine.advantage = {
    team: victim.team,
    foulTeam: fouler.team,
    foulerId: fouler.id,
    victimId: victim.id,
    pos: { x: pos.x, z: pos.z },
    mode,
    t: 0,
    dur: ADV.WINDOW_SEC,
    secured: mode === 'keep',
    card: card.card ? { ...card } : null,
    info: { kind: info.kind, slide: info.slide, fromBehind: info.fromBehind, speed: info.speed, lateBy: info.lateBy, human: info.human },
    minute,
  };
  engine.advantageEnd = null;
  engine._emitEvent({
    type: 'advantage',
    team: fouler.team,
    playerId: fouler.id,
    player: fouler.data,
    victimId: victim.id,
    victimTeam: victim.team,
    pos: { x: pos.x, y: 0, z: pos.z },
    kind: info.kind,
    slide: info.slide,
    fromBehind: info.fromBehind,
    speed: Math.round((info.speed || 0) * 10) / 10,
    human: info.human,
    mode,
    booking: card.card,
    window: ADV.WINDOW_SEC,
    minute,
  });
}

/**
 * Per live tick (MatchEngine PLAYING, after the ball interactions): the window runs; the fouled side losing the
 * ball brings it back, the window running out with the move on is play on.
 */
export function stepAdvantage(engine, dt) {
  const a = engine.advantage;
  if (engine.advantageEnd) {
    engine.advantageEnd.t += dt;
    if (engine.advantageEnd.t >= ADV.END_FLASH_SEC) engine.advantageEnd = null;
  }
  if (!a) return;
  a.t += dt;
  const ball = engine.ball;
  const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
  if (owner) {
    if (owner.team !== a.team) {
      callBackAdvantage(engine, 'lost');
      return;
    }
    a.secured = true;
  } else if (ball.shotInFlight && ball.shotTeam === a.team) {
    a.secured = true;
  }
  if (a.t >= a.dur) {
    if (a.secured) endAdvantage(engine, 'played', 'time');
    else callBackAdvantage(engine, 'nothing');
  }
}

/**
 * The ball went out while the advantage was on: a corner for the fouled side is play on (a better restart);
 * anything else brings the free kick back. Returns true when the free kick was set up instead.
 */
export function advantageBallOut(engine, oob) {
  const a = engine.advantage;
  if (!a) return false;
  if (oob?.type === 'corner' && oob.team === a.team) {
    endAdvantage(engine, 'played', 'corner');
    return false;
  }
  callBackAdvantage(engine, 'out');
  return true;
}

/** Play on: the advantage is over (outcome 'played'), its card waits for the next stoppage. */
export function endAdvantage(engine, outcome = 'played', reason = 'time') {
  const a = engine.advantage;
  if (!a) return;
  engine.advantage = null;
  if (a.card) (engine.pendingCards ||= []).push({ foulerId: a.foulerId, ...a.card });
  engine.advantageEnd = { outcome, t: 0, team: a.team };
  engine._emitEvent({ type: 'advantage_end', outcome, reason, team: a.team, foulTeam: a.foulTeam, playerId: a.foulerId, victimId: a.victimId, pos: { x: a.pos.x, y: 0, z: a.pos.z } });
}

/** No advantage came: the whistle, the free kick from the original spot, the card shown now. */
export function callBackAdvantage(engine, reason = 'lost') {
  const a = engine.advantage;
  if (!a) return;
  engine.advantage = null;
  engine.advantageEnd = null; // (the foul's whistle and toast say it: no "play on" flash)
  engine._emitEvent({ type: 'advantage_end', outcome: 'back', reason, team: a.team, foulTeam: a.foulTeam, playerId: a.foulerId, victimId: a.victimId, pos: { x: a.pos.x, y: 0, z: a.pos.z } });
  if (engine.pendingCards?.length) flushPendingCards(engine);
  const ball = engine.ball;
  const fouler = engine.players.find((p) => p.id === a.foulerId) || null;
  ball.ownerId = null;
  ball.passTargetId = null;
  ball.shotInFlight = false;
  for (const p of engine.players) p.hasBall = false;
  engine._emitEvent({
    type: 'foul',
    team: a.foulTeam,
    playerId: a.foulerId,
    player: fouler?.data ?? null,
    victimId: a.victimId,
    victimTeam: a.team,
    pos: { x: a.pos.x, y: 0, z: a.pos.z },
    ...a.info,
    restart: 'free_kick',
    booking: fouler && a.card ? a.card.card : null,
    advantageBack: true, // (counted when it happened: the 'advantage' event)
    minute: a.minute,
  });
  if (fouler && a.card) bookPlayer(engine, fouler, a.card.card, a.card.reason, a.card.secondYellow);
  engine._setupSetPiece({ type: 'free_kick', team: a.team, pos: { x: a.pos.x, z: a.pos.z }, foul: { foulerId: a.foulerId, victimId: a.victimId } });
}

/**
 * A stoppage (set piece, goal, end of a half): an advantage still running is over (played on), and every card
 * it left owing is shown now (bookPlayer: 'card' events, the referee goes to the man). A man already sent off
 * (or gone) is skipped.
 */
export function flushPendingCards(engine) {
  if (engine.advantage) endAdvantage(engine, 'played', 'stoppage');
  const list = engine.pendingCards;
  if (!list?.length) return;
  engine.pendingCards = [];
  for (const c of list) {
    const p = engine.players.find((q) => q.id === c.foulerId);
    if (p && !p.sentOff) bookPlayer(engine, p, c.card, c.reason, c.secondYellow);
  }
}

/** A new match / kick-off: nothing owed, nothing running. */
export function clearAdvantage(engine) {
  engine.advantage = null;
  engine.advantageEnd = null;
  engine.pendingCards = [];
}

/** state.advantage: { team, left, dur, mode } while it runs; { team, ended: 'played' | 'back', t } just after; else null. */
export function advantageSnapshot(engine) {
  const a = engine.advantage;
  if (a) return { team: a.team, left: Math.max(0, Math.round((a.dur - a.t) * 100) / 100), dur: a.dur, mode: a.mode };
  const e = engine.advantageEnd;
  if (e) return { team: e.team, ended: e.outcome, t: Math.round(e.t * 100) / 100 };
  return null;
}

/**
 * Show a card: stats, the 'card' event, and a red sends him off. A yellow for a player already booked is
 * a second yellow = red. Also used by the post-foul scuffle (scuffle.js).
 */
export function bookPlayer(engine, p, card, reason = null, secondYellow = false) {
  if (!p || (card !== 'yellow' && card !== 'red')) return null;
  if (card === 'yellow' && (p.yellowCards || 0) > 0) {
    card = 'red';
    secondYellow = true;
  }
  if (card === 'yellow') {
    p.yellowCards = (p.yellowCards || 0) + 1;
    engine.stats.yellowCards[p.team] += 1;
  } else {
    if (secondYellow) {
      p.yellowCards = (p.yellowCards || 0) + 1;
      engine.stats.yellowCards[p.team] += 1;
    }
    engine.stats.redCards[p.team] += 1;
  }
  const booking = {
    team: p.team,
    playerId: p.id,
    player: p.data,
    card,
    secondYellow,
    reason,
    minute: matchMinute(engine),
  };
  engine.cards.push(booking);
  engine._emitEvent({ type: 'card', ...booking });
  if (card === 'red') sendOffPlayer(engine, p);
  return booking;
}

// ---------------------------------------------------------------------------------------------------
// Sending off
// ---------------------------------------------------------------------------------------------------

const FILL_ORDER = ['DEF_L', 'DEF_R', 'FWD', 'MID_L', 'MID_R'];
const SLOT_INDEX = Object.fromEntries(FORMATIONS_6V6.red.map((a, i) => [a.slot, i]));
// a vacated slot is refilled from these slots first (same flank)
const REFILL_FROM = {
  DEF_L: ['MID_L', 'MID_R', 'FWD'],
  DEF_R: ['MID_R', 'MID_L', 'FWD'],
  FWD: ['MID_L', 'MID_R'],
  MID_L: ['MID_R'],
  MID_R: ['MID_L'],
};

/**
 * A man short: keep the shape sane. N outfielders keep the first N slots of FILL_ORDER
 * (2 DEF + FWD + MID...), players move into vacated slots from the same flank.
 */
export function reshapeTeam(engine, team) {
  if (engine.amp) return; // AMP FUTBOL: seven a side, the shape stays (a man short)
  const outfield = engine.players.filter((p) => p.team === team && !p.isGK);
  const wanted = FILL_ORDER.slice(0, outfield.length);
  const movers = outfield.filter((p) => !wanted.includes(p.slot));
  const taken = new Set(outfield.filter((p) => wanted.includes(p.slot)).map((p) => p.slot));
  for (const slot of wanted) {
    if (taken.has(slot) || !movers.length) continue;
    const pref = REFILL_FROM[slot] || [];
    movers.sort((a, b) => {
      const ia = pref.indexOf(a.slot);
      const ib = pref.indexOf(b.slot);
      return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
    });
    const m = movers.shift();
    m.slot = slot;
    m.role = SLOT_ROLES[slot];
    m.slotIndex = SLOT_INDEX[slot];
    taken.add(slot);
  }
}

/** Red card: off the pitch for the rest of the match (MatchEngine.sentOff, walks off, then hidden). */
export function sendOffPlayer(engine, p) {
  const i = engine.players.indexOf(p);
  if (i < 0) return;
  engine.players.splice(i, 1);
  p.sentOff = true;
  p.offPitch = false;
  p.hasBall = false;
  p.isControlled = false;
  p.isPassTarget = false;
  p.jockey = false;
  p.scripted = false;
  p.tackleTimer = 0;
  p.stunTimer = 0;
  p.kickTimer = 0;
  // towards the tunnel: the apron in front of it (approached a little from his side), then in under the arch
  const side = clamp(p.pos.x * 0.08, -1.2, 1.2);
  p.walkOff = {
    pts: [
      { x: F.TUNNEL_X + side, z: F.TUNNEL_APRON_Z },
      { x: F.TUNNEL_X, z: F.TUNNEL_IN_Z },
    ],
    i: 0,
  };
  engine.sentOff.push(p);

  const ball = engine.ball;
  if (ball.ownerId === p.id) ball.ownerId = null;
  if (ball.passTargetId === p.id) ball.passTargetId = null;
  if (engine.passTargetId === p.id) engine.passTargetId = null;
  if (engine.passTargetIds) {
    if (engine.passTargetIds.red === p.id) engine.passTargetIds.red = null;
    if (engine.passTargetIds.blue === p.id) engine.passTargetIds.blue = null;
  }
  const teamCtrl = engine.getControlledId ? engine.getControlledId(p.team) : p.team === 'red' ? engine.controlledId : null;
  if (teamCtrl === p.id) {
    let best = null;
    let bestD = Infinity;
    for (const q of engine.players) {
      if (q.team !== p.team || q.isGK) continue;
      const d = Math.hypot(q.pos.x - ball.pos.x, q.pos.z - ball.pos.z);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) engine._setControlled(best.id, p.team);
    else if (engine.controlledIds) engine.controlledIds[p.team] = null;
    else engine.controlledId = null;
  }
  reshapeTeam(engine, p.team);
}

/** Sent-off players walk (head down) to the players' tunnel and disappear down it. */
export function stepSentOff(engine, dt) {
  for (const p of engine.sentOff) {
    if (p.offPitch) continue;
    const w = p.walkOff;
    const t = w.pts ? w.pts[w.i] : w;
    const dx = t.x - p.pos.x;
    const dz = t.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3 && w.pts && w.i < w.pts.length - 1) {
      w.i++;
      continue;
    }
    if (d < 0.3) {
      p.offPitch = true;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.animState = 'idle';
      continue;
    }
    const v = Math.min(F.WALK_OFF_SPEED, d / Math.max(dt, 1e-3));
    p.vel.x = (dx / d) * v;
    p.vel.z = (dz / d) * v;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    p.speed = v;
    p.yaw = Math.atan2(dx, dz);
    p.animState = 'run';
  }
}
