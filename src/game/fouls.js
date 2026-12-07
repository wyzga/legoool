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

import { PITCH, FORMATIONS_6V6, SLOT_ROLES, TACKLE_TUNING, PRESS_TUNING } from './constants.js';
import { clamp } from './physics.js';
import { ownGoalX } from './sides.js';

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
  if (!wonBall && !bodyHit) return null;
  const pic = tackleFoulPicture(tackler, carrier, { distToBall, distToCarrier, bodyHit });
  const { fromBehind, lateBy, slide, speed, kind } = pic;
  let p = pic.p;
  if (p <= 0) return null;
  p *= slide ? F.SLIDE_MULT : F.POKE_MULT;
  p *= clamp(1 - ((tackler.stats?.def ?? 70) - 70) * F.DEF_SKILL_K, 0.75, 1.25);
  const human = engine.isControlledId ? engine.isControlledId(tackler.id) : tackler.id === engine.controlledId;
  if (!human) {
    p *= F.AI_FOUL_MULT * ((tackler.yellowCards || 0) > 0 ? F.BOOKED_AI_MULT : 1);
    if (foulRestartType(tackler.team, carrier.pos) === 'penalty') p *= F.BOX_AI_MULT;
  }
  if (Math.random() >= clamp(p, 0, 0.97)) return null;
  return { fromBehind, slide, speed, lateBy, kind, human };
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
export function foulRestartType(foulingTeam, pos) {
  const og = ownGoalX(foulingTeam);
  // The white penalty-area line (1 stud = 0.25 wide, centered on PENALTY_DEPTH / PENALTY_HALF_WIDTH) is part of the box.
  const linePad = 0.15;
  const inBox =
    Math.abs(pos.x - og) <= PITCH.PENALTY_DEPTH + linePad &&
    Math.abs(pos.z) <= PITCH.PENALTY_HALF_WIDTH + linePad;
  return inBox ? 'penalty' : 'free_kick';
}

/**
 * Whistle for a foul: stats, cards, the possible sending-off, then the restart set piece.
 * `info` from checkTackleFoul.
 */
export function awardFoul(engine, fouler, victim, info) {
  const ball = engine.ball;
  const minute = matchMinute(engine);
  const pos = { x: victim.pos.x, z: victim.pos.z };
  const contactPos = { x: (victim.pos.x + fouler.pos.x) * 0.5, z: (victim.pos.z + fouler.pos.z) * 0.5 };
  const restart =
    foulRestartType(fouler.team, pos) === 'penalty' || foulRestartType(fouler.team, contactPos) === 'penalty'
      ? 'penalty'
      : 'free_kick';

  fouler.fouls = (fouler.fouls || 0) + 1;
  engine.stats.fouls[fouler.team] += 1;
  // the fouling side's AI players take the whistle as a warning (ai.js aiPressCarrier; the timers run in live play)
  for (const p of engine.players) {
    if (p.team !== fouler.team) continue;
    p.foulCalm = Math.max(p.foulCalm || 0, p === fouler ? PRESS_TUNING.FOUL_CALM_FOULER_SEC : PRESS_TUNING.FOUL_CALM_SEC);
  }

  // ball dead: nobody owns it, it rolls on a moment and is placed at the spot (setPieces.js)
  ball.ownerId = null;
  ball.passTargetId = null;
  victim.hasBall = false;
  victim.stunTimer = Math.max(victim.stunTimer || 0, F.VICTIM_STUN_SEC);
  victim.animState = 'idle';
  fouler.tackleTimer = 0;
  fouler.vel.x *= F.FOULER_STOP;
  fouler.vel.z *= F.FOULER_STOP;

  const card = decideCard(fouler, info);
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
  });

  if (card.card) bookPlayer(engine, fouler, card.card, card.reason, card.secondYellow);

  engine._setupSetPiece({ type: restart, team: victim.team, pos, foul: { foulerId: fouler.id, victimId: victim.id } });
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
