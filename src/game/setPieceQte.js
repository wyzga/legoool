// Stałe fragmenty — the two timing QTEs (both offline vs AI and online, server-authoritative):
//
// GŁÓWKA PRZY ROŻNYM — a corner (or a free-kick cross) delivered in the air: the two men who will meet it
// (the attacker it is played to, the nearest defender goal-side of him) are taken over for the flight
// (player.scripted): they run to their take-off spots either side of the predicted meeting point, take off
// and the duel is decided when the ball gets there — stats + luck as before (aerials.js duelScore) plus the
// TIMING of each side: a ring closes on the moment to jump (take-off = contact - AERIAL_TUNING.CONTACT_T)
// and a short slow motion runs around it. Human side: attack D / S / A (pad X / A / B, touch "Strzał"),
// defence any of D / S / A / W; graded perfect / good / early / late, no press = 'miss'. AI side: a grade
// rolled from its stats and the difficulty. The winner heads it (attacker: at goal, defender: clear) through
// aerials.js (aerialDuelTouch), the loser jumps at nothing.
//
// SKACZĄCY MUR — a direct free kick against a HUMAN-defended wall: the run-up is stretched a little and
// slowed, a ring closes on the strike and the human presses S (pad A, touch "Podanie" / the prompt) to send
// the wall up. The grade sets how much the wall covers when the ball reaches it (wallCoverage, used by
// setPieces.js wallCapsules): on time = up to the top corner of a jumping wall, boots off the grass (a low drive
// along it goes under: PŁASKI STRZAŁ POD MUREM, unless a KROKODYL lies behind the wall); too early = coming down,
// a low / driven shot goes under; too late (or no jump) = a ball over the wall goes over, one along the grass not.
// AI-defended walls keep the automatic jump.
//
// DWÓCH PRZY PIŁCE (zmyłka) — the taker's decoy steps over the ball first (setPieces.js startDummy): a human-run
// wall gets the very same ring, closing on the moment the decoy is over the ball (startDummyWallQte). A press
// sends the wall up at nothing ('bit', revealed by finishDummyWallQte): if the real kick follows while it is still
// caught out (DUMMY_FRESH_SEC), its QTE starts graded 'miss' (no jump left: a ball over it goes over). Holding
// firm costs nothing: the real kick gets the ordinary QTE.
//
// State: engine.spQte (one at a time) + engine.spFollow (the 'Krótko i strzał' first-time shot, see
// setPieces.js routines). Engine hooks (matchEngine.js): spQteTimeScale(engine) scales dt at the top of
// update(); preSpQte(engine, dt, allActions) right after the presses are consumed (set_piece and playing:
// a press the QTE takes is removed so it does not also tackle / pass); postSpQte(engine, dt) at the end
// of a 'playing' frame; cancelSpQte(engine) on every reset / restart; spQteSnapshot(engine) -> state.spQte.
// HUD: src/ui/setPieceQteHud.js (offline: red, online: state.myTeam).
import { PITCH } from './constants.js';
import { clamp, advanceFlight } from './physics.js';
import { movePlayerToward, yawFromDir } from './ai.js';
import { attackDir, oppGoalX } from './sides.js';
import { AERIAL_TUNING, aerialDuelTouch, headerStyle } from './aerials.js';

export const SP_QTE_TUNING = Object.freeze({
  // --- header duel (sim seconds)
  HD_CONTACT_Y: 2.55, // the contested ball: centre at this height on its way down
  HD_MIN_SWEET: 0.32, // less than this from the delivery to the take-off moment: no QTE (normal aerials)
  HD_RUN_SPEED: 7.4, // how far a duellist can get to his take-off spot in time (+ HD_REACH)
  HD_REACH: 1.6,
  HD_GAP: 0.46, // each duellist this far from the ball line (the defender goal-side)
  HD_TOUCH_R: 2.0, // ball-to-forehead distance at the contact that still counts (else no duel, play on)
  HD_SLOW_LEAD: 0.24, // slow motion from this long before the take-off moment...
  HD_SLOW_AFTER: 0.06, // ...to this long after the contact
  HD_SLOW: 0.4, // (the windows below are sim s: real = sim / HD_SLOW -> ±75 / ±175 ms)
  HD_PERFECT: 0.03, // |press - take-off moment|
  HD_GOOD: 0.07,
  HD_JUMP_CLAMP: 0.12, // a human's take-off follows his press within this of the right moment
  HD_LATE_JUMP: 0.1, // no press yet this long after the moment: he goes up anyway (instinct, graded late / miss)
  HD_BONUS: Object.freeze({ perfect: 0.8, good: 0.35, early: -0.12, late: -0.12, miss: -0.5 }),
  HD_AI_PERFECT: 0.12, // + HD_AI_PERFECT_STAT * stat + difficulty
  HD_AI_PERFECT_STAT: 0.2,
  HD_AI_GOOD: 0.4,
  HD_AI_DIFF: Object.freeze({ easy: -0.1, normal: 0, hard: 0.08 }),
  HD_LINGER: 0.35, // the result stays in the snapshot this long (sim s) for the HUD
  // the duellists' leap: always a big, readable jump (the forced touch covers the extra height), and a
  // late jumper is still in the air for a proper leap (his top comes after the contact: he was late)
  HD_JUMP_MIN: 0.85,
  HD_JUMP_MAX: 1.2,
  HD_MIN_AIR: 0.56, // sim s in the air at least
  // the others under the ball go up too (visual only: airY, no header of their own)
  HOP_RADIUS: 4.2, // outfielders this close to the contact point (horizontal)...
  HOP_MAX: 4, // ...the nearest few
  HOP_H_MIN: 0.6,
  HOP_H_MAX: 0.95,
  HOP_SEC: 0.52, // sim s up and down
  HOP_LEAD: 0.2, // they take off this long before the contact (± HOP_JITTER)
  HOP_JITTER: 0.08,
  // --- wall jump (sim seconds)
  WJ_RUNUP_MIN: 0.48, // the AI taker's run-up is at least this long while a human runs the wall
  WJ_SLOW: 0.5, // (windows in sim s: real = sim / WJ_SLOW -> ±60 / ±140 ms)
  WJ_SLOW_AFTER: 0.36, // after the strike (the ball has passed the wall by then)
  WJ_ARM: 0.06, // presses this early in the run-up are ignored (a mashed button)
  WJ_PERFECT: 0.03,
  WJ_GOOD: 0.07,
  WJ_LATE_MAX: 0.34, // no press this long after the strike: 'miss' (the wall stood still)
  WJ_DUR: 0.6, // the human-timed jump (visual): up and down
  WJ_H: 0.95, // (visual: what it covers is WJ_COVER, by grade)
  WJ_H_EARLY: 1.2, // an early press: a big leap that is already coming down when the ball gets there
  // what the wall covers when the ball reaches it, by grade: capsule axis bottom / top (+ radius). Up in the air
  // (perfect / good / early) the boots are off the grass: a ball driven along it goes under (PŁASKI STRZAŁ POD
  // MUREM, setPieces.js; only a krokodyl behind the wall stops that one); still on the way up / no jump: it does not
  WJ_COVER: Object.freeze({
    perfect: Object.freeze({ bottom: 1.4, top: 2.57, r: 0.47 }),
    good: Object.freeze({ bottom: 1.36, top: 2.37, r: 0.43 }),
    early: Object.freeze({ bottom: 1.95, top: 2.2, r: 0.42 }), // up too soon, knees tucked on the way down: a low drive goes under
    late: Object.freeze({ bottom: 0.3, top: 2.03, r: 0.42 }), // still on the way up: over it goes
    miss: Object.freeze({ bottom: 0.3, top: 1.95, r: 0.42 }),
  }),
  RAMP: 0.06, // slow-motion ramps (sim s)
  // --- 'Krótko i strzał z dystansu': the receiver strikes first time
  FOLLOW_MAX_SEC: 2.4,
  FOLLOW_POWER: 0.8,
});

const Q = SP_QTE_TUNING;
const A = AERIAL_TUNING;
const GRADES = ['perfect', 'good', 'early', 'late', 'miss'];

const isHuman = (engine, team) => (engine.isHumanTeam ? engine.isHumanTeam(team) : team === 'red');
const other = (team) => (team === 'red' ? 'blue' : 'red');
const byId = (engine, id) => engine.players.find((p) => p.id === id) || null;
const smooth = (u) => {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};

function gradeOf(off, perfect, good) {
  if (Math.abs(off) <= perfect) return 'perfect';
  if (Math.abs(off) <= good) return 'good';
  return off < 0 ? 'early' : 'late';
}

/** Ball flight from its state now (same integrator as stepBallPhysics in the air): first point on the way down through y. */
export function predictHeaderContact(ball, y = Q.HD_CONTACT_Y, maxT = 2.4) {
  const step = 1 / 120;
  const probe = { pos: { ...ball.pos }, vel: { ...ball.vel }, curve: ball.curve, curveRise: ball.curveRise, topSpin: ball.topSpin };
  for (let t = step; t <= maxT; t += step) {
    advanceFlight(probe, step);
    if (probe.vel.y < 0 && probe.pos.y <= y) return { t, ...probe.pos };
    if (probe.pos.y < 0.5 && probe.vel.y < 0) return null;
  }
  return null;
}

function canDuel(p) {
  // (a keeper up for a late corner, keeperUp.js, attacks the cross like an outfielder)
  return Boolean(p && (!p.isGK || p.keeperUp) && !p.sentOff && !p.offPitch && !p.scripted && !p.aerial && !(p.stunTimer > 0) && !(p.tackleTimer > 0));
}

/** AI side of the duel: a timing grade from the stats, the difficulty and luck. */
function aiGrade(engine, p, attacking) {
  const s = p.stats || {};
  const stat = attacking ? (s.sho ?? 70) * 0.6 + (s.pac ?? 70) * 0.4 : (s.def ?? 70);
  const sn = clamp((stat - 60) / 35, 0, 1);
  const diff = Q.HD_AI_DIFF[engine.difficultyKey] ?? 0;
  const pp = Q.HD_AI_PERFECT + Q.HD_AI_PERFECT_STAT * sn + diff;
  const r = Math.random();
  if (r < pp) return 'perfect';
  if (r < pp + Q.HD_AI_GOOD) return 'good';
  return Math.random() < 0.5 ? 'early' : 'late';
}

function duelScore(p, attacking, grade) {
  const s = p.stats || {};
  const stat = attacking ? (s.sho ?? 70) * 0.6 + (s.pac ?? 70) * 0.4 : (s.def ?? 70);
  return ((stat - 60) / 35) * 0.45 + Math.random() * 0.8 + (Q.HD_BONUS[grade] ?? 0);
}

// ---------------------------------------------------------------------------------------------------
// GŁÓWKA PRZY ROŻNYM
// ---------------------------------------------------------------------------------------------------

/**
 * Called by setPieces.js right after a corner / free-kick cross is played in the air (ball just launched).
 * Starts the duel when a human side is involved and the two men can get there; otherwise nothing changes
 * (the ordinary aerials.js headers).
 */
export function startHeaderDuel(engine, { setPieceType = 'corner' } = {}) {
  if (engine.blind || engine.amp) return false; // BLIND FUTBOL, AMP FUTBOL: no headers
  const ball = engine.ball;
  const attTeam = ball.lastTouchTeam;
  if (attTeam !== 'red' && attTeam !== 'blue') return false;
  const defTeam = other(attTeam);
  if (!isHuman(engine, attTeam) && !isHuman(engine, defTeam)) return false;
  if (engine.spQte) cancelSpQte(engine);
  const c = predictHeaderContact(ball);
  if (!c) return false;
  const sweetT = c.t - A.CONTACT_T;
  if (sweetT < Q.HD_MIN_SWEET) return false;
  const gx = oppGoalX(attTeam);
  // in (or just outside) the box the attackers go for
  if (Math.abs(gx - c.x) > PITCH.PENALTY_DEPTH + 2.5 || Math.abs(c.z) > PITCH.PENALTY_HALF_WIDTH + 1) return false;

  const reach = Q.HD_RUN_SPEED * sweetT + Q.HD_REACH;
  const d2c = (p) => Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
  const nearest = (team, exclude = null) => {
    let best = null;
    let bd = Infinity;
    for (const p of engine.players) {
      if (p.team !== team || p === exclude || !canDuel(p)) continue;
      const d = d2c(p);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best && bd <= reach ? best : null;
  };
  const target = byId(engine, ball.passTargetId);
  const att = target && target.team === attTeam && canDuel(target) && d2c(target) <= reach ? target : nearest(attTeam);
  const def = nearest(defTeam);
  if (!att || !def) return false;

  // take-off spots: the defender goal-side of the ball, the attacker on the other side
  const n = (() => {
    const dx = gx - c.x;
    const dz = -c.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  })();
  const q = {
    kind: 'header',
    setPieceType,
    attTeam,
    defTeam,
    t: 0,
    sweetT,
    contactT: c.t,
    point: { x: c.x, y: c.y, z: c.z },
    seq: ball.flightSeq || 0,
    attId: att.id,
    defId: def.id,
    spots: {
      [att.id]: { x: c.x - n.x * Q.HD_GAP, z: c.z - n.z * Q.HD_GAP },
      [def.id]: { x: c.x + n.x * Q.HD_GAP, z: c.z + n.z * Q.HD_GAP },
    },
    human: { [attTeam]: isHuman(engine, attTeam), [defTeam]: isHuman(engine, defTeam) },
    grades: { [attTeam]: null, [defTeam]: null },
    pressT: { [attTeam]: null, [defTeam]: null },
    aim: { [attTeam]: null, [defTeam]: null },
    aiOff: { [attTeam]: 0, [defTeam]: 0 }, // AI take-off vs the right moment (from its grade)
    jumped: {},
    hold: {},
    done: false,
    winner: null,
    linger: 0,
  };
  for (const [p, team] of [
    [att, attTeam],
    [def, defTeam],
  ]) {
    if (!q.human[team]) {
      const g = aiGrade(engine, p, team === attTeam);
      q.grades[team] = g;
      q.aiOff[team] = g === 'perfect' ? 0 : g === 'good' ? 0.06 * (Math.random() < 0.5 ? -1 : 1) : g === 'early' ? -0.11 : 0.11;
    }
    p.scripted = true;
    p.hdDuel = true;
    p.aerialIntent = null;
    if (engine._firstTouchBuffers?.[team]?.playerId === p.id) engine._firstTouchBuffers[team] = null;
    // the human side controls its duellist (the camera / marker follow him)
    if (q.human[team] && !engine.isControlledId?.(p.id)) engine._setControlled?.(p.id, team);
  }
  engine.spQte = q;
  engine._emitEvent?.({ type: 'header_duel_start', attTeam, defTeam, attId: att.id, defId: def.id, setPieceType });
  return true;
}

function releaseDuellist(engine, q, id, keepScripted = false) {
  const p = byId(engine, id);
  if (!p) return;
  if (!keepScripted) p.scripted = false;
  p.hdDuel = false;
  if (p.aerial?.duel) p.aerial.done = true;
}

function abortDuel(engine, q) {
  // a hiper strzał / super shot took the ball over: its receiver is the attacker it was played to,
  // that one stays scripted (it releases him)
  const takeover = Boolean(engine.ball.hyperShot || engine.ball.superShot || engine.userControlLocks?.[q.attTeam]);
  releaseDuellist(engine, q, q.attId, takeover && engine.ball.passTargetId === q.attId);
  releaseDuellist(engine, q, q.defId);
  engine.spQte = null;
}

function headPoint(p) {
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  return { x: p.pos.x + fx * 0.12, y: A.HEAD_Y + (p.airY || 0), z: p.pos.z + fz * 0.12 };
}

function takeOff(engine, q, p, team) {
  const ball = engine.ball;
  const contactT = Math.max(0.1, q.contactT - q.t);
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  const dx = q.point.x - p.pos.x;
  const dz = q.point.z - p.pos.z;
  const attacking = team === q.attTeam;
  p.aerial = {
    kind: 'header',
    t: 0,
    contactT,
    side: dx * fz - dz * fx >= 0 ? 1 : -1,
    action: attacking ? 'goal' : 'clear',
    style: attacking ? 'hdPower' : 'hdClear', // the look (aerials.js headerStyle)
    intent: null,
    done: false,
    duel: true, // aerials.js: this jump is resolved here, not by its contact test
    seq: q.seq,
    H: clamp(q.point.y - A.HEAD_Y + 0.15, Q.HD_JUMP_MIN, Q.HD_JUMP_MAX),
    headY: q.point.y,
    airSec: Math.max(2 * contactT, Q.HD_MIN_AIR),
    dur: Math.max(2 * contactT, Q.HD_MIN_AIR) + A.LAND_SEC,
  };
  const a = p.aerial;
  if (attacking) {
    const aim = q.aim[team];
    a.style = headerStyle(p, { action: 'goal', intent: aim && { stick: true, aimZ: aim.z } }, a.H, ball, q.point.z);
    if (a.style === 'hdGlance') a.side = -Math.sign(ball.vel.z) * attackDir(team);
  }
  // a little carry toward the ball for the leap
  const spot = q.spots[p.id];
  p.vel.x = (spot.x - p.pos.x) / Math.max(0.15, contactT);
  p.vel.z = (spot.z - p.pos.z) / Math.max(0.15, contactT);
  p.yaw = yawFromDir(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z, p.yaw);
  p.kickTimer = 0;
  p.animState = 'run';
  q.jumped[p.id] = true;
}

/** Human take-off: follows his press (within HD_JUMP_CLAMP of the moment), or late on instinct. */
function wantsTakeOff(q, team) {
  if (!q.human[team]) return q.t >= q.sweetT + q.aiOff[team];
  const pt = q.pressT[team];
  if (pt !== null) return q.t >= clamp(pt, q.sweetT - Q.HD_JUMP_CLAMP, q.sweetT + Q.HD_JUMP_CLAMP);
  return q.t >= q.sweetT + Q.HD_LATE_JUMP;
}

/** The players around the duel go up for the ball too (visual hops, engine.spHops; synced via airY). */
function startHops(engine, q) {
  const near = [];
  for (const p of engine.players) {
    if (p.id === q.attId || p.id === q.defId || p.isGK || p.sentOff || p.offPitch || p.scripted || p.aerial) continue;
    if (p.stunTimer > 0 || p.tackleTimer > 0) continue;
    const d = Math.hypot(p.pos.x - q.point.x, p.pos.z - q.point.z);
    if (d <= Q.HOP_RADIUS) near.push({ p, d });
  }
  near.sort((a, b) => a.d - b.d);
  const lead = Math.max(0, q.contactT - q.t);
  engine.spHops = near.slice(0, Q.HOP_MAX).map(({ p, d }) => ({
    id: p.id,
    t: -Math.max(0, lead - Q.HOP_LEAD + (Math.random() * 2 - 1) * Q.HOP_JITTER), // < 0: not up yet
    H: Q.HOP_H_MIN + (Q.HOP_H_MAX - Q.HOP_H_MIN) * clamp(1 - d / Q.HOP_RADIUS + Math.random() * 0.3, 0, 1),
  }));
}

function stepHops(engine, dt) {
  const hops = engine.spHops;
  if (!hops?.length) return;
  let live = 0;
  for (const h of hops) {
    if (h.t >= Q.HOP_SEC) continue;
    const p = byId(engine, h.id);
    if (!p || p.aerial || p.scripted) {
      h.t = Q.HOP_SEC; // a real header / a script took him over
      continue;
    }
    h.t += dt;
    const u = h.t / Q.HOP_SEC;
    p.airY = u > 0 && u < 1 ? h.H * Math.sin(Math.PI * u) : 0;
    if (u < 1) live++;
  }
  if (!live) engine.spHops = null;
}

function clearHops(engine) {
  for (const h of engine.spHops || []) {
    const p = byId(engine, h.id);
    if (p && !p.aerial) p.airY = 0;
  }
  engine.spHops = null;
}

function stepHeaderDuel(engine, q, dt) {
  const ball = engine.ball;
  if (q.done) {
    q.linger -= dt;
    if (q.linger <= 0) engine.spQte = null;
    return;
  }
  const att = byId(engine, q.attId);
  const def = byId(engine, q.defId);
  if (
    !att ||
    !def ||
    ball.ownerId ||
    (ball.flightSeq || 0) !== q.seq ||
    ball.hyperShot ||
    ball.superShot ||
    engine.userControlLocks?.[q.attTeam] ||
    engine.userControlLocks?.[q.defTeam] ||
    engine.phase !== 'playing'
  ) {
    abortDuel(engine, q);
    return;
  }

  if (!q.hopsOn && q.t >= q.contactT - Q.HOP_LEAD - Q.HOP_JITTER - 0.05) {
    q.hopsOn = true;
    startHops(engine, q);
  }

  for (const [p, team] of [
    [att, q.attTeam],
    [def, q.defTeam],
  ]) {
    if (q.jumped[p.id]) continue;
    // a human's stick moved his controlled duellist this frame: the run is ours
    const h = q.hold[p.id];
    if (h) {
      p.pos.x = h.x;
      p.pos.z = h.z;
    }
    if (wantsTakeOff(q, team)) {
      takeOff(engine, q, p, team);
      continue;
    }
    const spot = q.spots[p.id];
    const left = Math.max(0.05, q.sweetT - q.t);
    const dist = Math.hypot(spot.x - p.pos.x, spot.z - p.pos.z);
    movePlayerToward(p, spot.x, spot.z, dt, {
      sprint: true,
      speedMult: clamp(dist / left / 7.0, 0.6, 1.45),
      arrivalRadius: 0.1,
      facePoint: { x: ball.pos.x, z: ball.pos.z },
    });
  }

  if (q.t < q.contactT) return;

  // the contact: everybody who has not pressed has missed it
  for (const team of [q.attTeam, q.defTeam]) if (!q.grades[team]) q.grades[team] = 'miss';
  for (const [p, team] of [
    [att, q.attTeam],
    [def, q.defTeam],
  ]) {
    if (!q.jumped[p.id]) takeOff(engine, q, p, team);
  }
  const sa = duelScore(att, true, q.grades[q.attTeam]);
  const sd = duelScore(def, false, q.grades[q.defTeam]);
  const winner = sa >= sd ? att : def;
  const loser = winner === att ? def : att;
  const wTeam = winner.team;
  const hp = headPoint(winner);
  const near = Math.hypot(ball.pos.x - hp.x, ball.pos.y - hp.y, ball.pos.z - hp.z);
  if (near > Q.HD_TOUCH_R) {
    abortDuel(engine, q); // the ball is not where it was going to be: play on
    return;
  }
  if (loser.aerial) loser.aerial.done = true;
  const g = q.grades[wTeam];
  if (winner === att) {
    const aim = q.aim[wTeam];
    winner.aerial.action = 'goal';
    winner.aerial.intent = {
      kind: 'shoot',
      aimX: aim ? aim.x : attackDir(wTeam),
      aimZ: aim ? aim.z : 0,
      stick: Boolean(aim),
      charge: g === 'perfect' ? 1 : g === 'good' ? 0.6 : 0.3,
      errMult: g === 'perfect' ? 0.6 : g === 'good' ? 0.85 : 1.15,
    };
  } else {
    winner.aerial.action = 'clear';
    winner.aerial.intent = null;
  }
  // a knock-down instead of the header at goal (q.knockTo: set only by POWROTY NA REYMONTA, game/comebackMode.js)
  const mate = winner === att && q.knockTo ? byId(engine, q.knockTo) : null;
  if (mate && !mate.offPitch && !mate.sentOff) {
    winner.aerial.action = 'flick';
    winner.aerial.style = 'hdFlick';
    winner.aerial.intent = { kind: 'pass', aimX: mate.pos.x - winner.pos.x, aimZ: mate.pos.z - winner.pos.z };
  }
  releaseDuellist(engine, q, att.id);
  releaseDuellist(engine, q, def.id);
  winner.aerial.done = false; // released above; the touch below finishes it
  aerialDuelTouch(engine, winner);
  q.done = true;
  q.winner = wTeam;
  q.linger = Q.HD_LINGER;
  engine._emitEvent?.({
    type: 'header_duel',
    winnerTeam: wTeam,
    attTeam: q.attTeam,
    defTeam: q.defTeam,
    grades: { ...q.grades },
    playerId: winner.id,
    loserId: loser.id,
    pos: { ...ball.pos },
  });
  engine._emitEvent?.({ type: 'aerial_duel', team: wTeam, playerId: winner.id, pos: { ...ball.pos } });
}

// ---------------------------------------------------------------------------------------------------
// SKACZĄCY MUR
// ---------------------------------------------------------------------------------------------------

/**
 * setPieces.js, the run-up to a direct free kick has just started (sp.runup set): a human defends the wall?
 * Then the run-up is stretched to WJ_RUNUP_MIN and the wall QTE starts.
 */
export function startWallQte(engine, sp) {
  if (sp?.type !== 'free_kick' || !sp.runup || !sp.wallIds?.length || sp.shootout) return false;
  const defTeam = other(sp.team);
  if (!isHuman(engine, defTeam)) return false;
  if (engine.spQte?.dummy && !engine.spQte.done) finishDummyWallQte(engine); // (the kick came before the reveal)
  if (engine.spQte) cancelSpQte(engine);
  sp.runup.dur = Math.max(sp.runup.dur, Q.WJ_RUNUP_MIN);
  const q = newWallQte(engine, sp, defTeam, sp.runup.dur);
  // the wall bit on the step-over and is still caught out: no jump left in it
  const d = sp.dummy;
  if (d?.res === 'bit' && !d.stale) {
    q.grade = 'miss';
    q.bitten = true;
  }
  engine.spQte = q;
  return true;
}

let wallSerial = 0;

function newWallQte(engine, sp, defTeam, strikeT) {
  const ids = sp.wallIds.slice();
  let cx = 0;
  let cz = 0;
  for (const id of ids) {
    const p = byId(engine, id);
    if (!p) continue;
    cx += p.pos.x / ids.length;
    cz += p.pos.z / ids.length;
  }
  wallSerial = (wallSerial + 1) % 100000;
  return {
    kind: 'wall',
    n: wallSerial, // (the HUD tells one ring from the next: the step-over's and the real kick's share the spot)
    team: defTeam,
    attTeam: sp.team,
    t: 0,
    strikeT,
    struck: false,
    pressT: null,
    grade: null,
    ids,
    center: { x: cx, z: cz },
    done: false,
    linger: 0,
    dummy: false,
    bitten: false,
    revealed: false,
  };
}

/**
 * setPieces.js startDummy: the decoy is on his way over the ball and a human runs the wall: the same ring as a
 * real kick, closing on the moment he is over it (overT s from now). Nothing on screen says it is a dummy.
 */
export function startDummyWallQte(engine, sp, overT) {
  if (sp?.type !== 'free_kick' || !sp.wallIds?.length || sp.shootout) return false;
  const defTeam = other(sp.team);
  if (!isHuman(engine, defTeam)) return false;
  if (engine.spQte) cancelSpQte(engine);
  const q = newWallQte(engine, sp, defTeam, overT);
  q.dummy = true;
  engine.spQte = q;
  return true;
}

/** The step-over is revealed: did the human-run wall go up for it? (Ends the ring; the jump plays out.) */
export function finishDummyWallQte(engine) {
  const q = engine.spQte;
  if (q?.kind !== 'wall' || !q.dummy) return false;
  if (!q.revealed) {
    q.revealed = true;
    q.done = true;
    // the linger lets a jump in progress come down (stepWallQte)
    const left = q.pressT === null ? 0 : Math.max(0, Q.WJ_DUR - (q.t - q.pressT));
    q.linger = Math.max(0.5, left + 0.05);
  }
  return q.bitten;
}

/** setPieces.js takeShotPiece: the ball is struck now. */
export function wallQteStrike(engine) {
  const q = engine.spQte;
  if (q?.kind !== 'wall') return null;
  q.strikeT = q.t;
  q.struck = true;
  return q;
}

/** Height of the human-timed jump `tAfterStrike` s after the kick (visual + the 'early' cover). */
export function wallQteJump(q, tAfterStrike) {
  if (!q || q.pressT === null) return 0;
  const jt = q.strikeT + tAfterStrike - q.pressT;
  if (jt <= 0 || jt >= Q.WJ_DUR) return 0;
  return (q.grade === 'early' ? Q.WJ_H_EARLY : Q.WJ_H) * Math.sin((Math.PI * jt) / Q.WJ_DUR);
}

/** What a human-timed wall covers (capsule axis bottom / top, radius) — by its grade (no grade yet = standing). */
export function wallCoverage(q) {
  return Q.WJ_COVER[q?.grade] || Q.WJ_COVER.miss;
}

/** The human jump has played out (the wall players are free again). */
export function wallQteJumpOver(q, tAfterStrike) {
  if (!q) return true;
  if (q.pressT === null) return tAfterStrike >= Q.WJ_LATE_MAX + 0.05;
  return q.strikeT + tAfterStrike - q.pressT >= Q.WJ_DUR && tAfterStrike >= 0.3;
}

function stepWallQte(engine, q, dt) {
  if (q.done) {
    q.linger -= dt;
    if (q.dummy) {
      // the jump at nothing comes down (the ring is gone)
      const h = q.linger > 0 ? wallQteJump(q, q.t - q.strikeT) : 0;
      for (const id of q.ids) {
        const p = byId(engine, id);
        if (p && !p.scripted) p.airY = h;
      }
      if (q.linger <= 0) engine.spQte = null;
      return;
    }
    if (q.linger <= 0 && !engine.setPieceLive) engine.spQte = null;
    return;
  }
  // before the strike the wall stands in the set-piece phase: the jump (an early press) shows here,
  // after it setPieces.js updateLiveSetPiece drives the wall
  if (!q.struck) {
    const h = q.pressT === null ? 0 : wallQteJump(q, q.t - q.strikeT);
    for (const id of q.ids) {
      const p = byId(engine, id);
      if (p) p.airY = h;
    }
  }
  if (q.struck && !q.grade && q.t - q.strikeT > Q.WJ_LATE_MAX) {
    q.grade = 'miss';
    engine._emitEvent?.({ type: 'wall_jump', team: q.team, grade: 'miss' });
  }
  if (q.struck && q.t - q.strikeT > Q.WJ_SLOW_AFTER + Q.RAMP && q.grade) {
    q.done = true;
    q.linger = 0.4;
  }
}

// ---------------------------------------------------------------------------------------------------
// Per frame
// ---------------------------------------------------------------------------------------------------

const HEADER_ATT_KEYS = ['shootPressed', 'passPressed', 'lobPressed'];
const HEADER_DEF_KEYS = ['shootPressed', 'passPressed', 'lobPressed', 'throughPressed'];
const WALL_KEYS = ['passPressed'];

function takePress(actions, keys) {
  if (!actions) return false;
  let hit = false;
  for (const k of keys) {
    if (actions[k]) {
      hit = true;
      actions[k] = false; // the QTE took it: no tackle / pass / shot from the same press
    }
  }
  if (hit && keys.includes('shootPressed')) actions.shootReleased = false;
  return hit;
}

/**
 * Right after MatchEngine consumed this frame's presses (phases 'set_piece' and 'playing'): the QTE
 * clock and the human presses. `allActions` = { red: actions, blue: actions } (only human teams).
 */
export function preSpQte(engine, dt, allActions) {
  const q = engine.spQte;
  if (!q) return;
  q.t += dt;
  if (q.kind === 'header') {
    if (q.done) return;
    for (const team of [q.attTeam, q.defTeam]) {
      if (!q.human[team]) continue;
      const acts = allActions?.[team];
      const keys = team === q.attTeam ? HEADER_ATT_KEYS : HEADER_DEF_KEYS;
      const pressed = takePress(acts, keys);
      // keep presses away from his other buttons for the whole duel (no tackle / switch into thin air)
      if (acts) acts.switchPressed = false;
      if (pressed && !q.grades[team]) {
        q.pressT[team] = q.t;
        q.grades[team] = gradeOf(q.t - q.sweetT, Q.HD_PERFECT, Q.HD_GOOD);
        const inp = engine.getInput ? engine.getInput(team) : engine.input;
        const mv = inp?.getMoveVector?.();
        if (team === q.attTeam && mv?.active) q.aim[team] = { x: mv.x, z: mv.z };
        engine._emitEvent?.({ type: 'header_timing', team, grade: q.grades[team] });
      }
    }
    // where the stick moved his duellist this frame is undone in postSpQte (the run is scripted)
    q.hold = {};
    for (const id of [q.attId, q.defId]) {
      const p = byId(engine, id);
      if (p && !q.jumped[id]) q.hold[id] = { x: p.pos.x, z: p.pos.z };
    }
    return;
  }
  if (q.kind === 'wall') {
    const acts = allActions?.[q.team];
    if (q.done || q.grade) {
      return;
    }
    const pressed = takePress(acts, WALL_KEYS);
    if (pressed && q.t >= Q.WJ_ARM) {
      q.pressT = q.t;
      q.grade = gradeOf(q.t - q.strikeT, Q.WJ_PERFECT, Q.WJ_GOOD);
      if (q.dummy) q.bitten = true; // up for the step-over: it looks right, until the reveal
      else engine._emitEvent?.({ type: 'wall_jump', team: q.team, grade: q.grade });
    }
  }
}

/** Set-piece phase frame (the run-up): the wall's early jump. */
export function stepSpQteSetPiece(engine, dt) {
  const q = engine.spQte;
  if (q?.kind === 'wall') stepWallQte(engine, q, dt);
}

/** End of a 'playing' frame: the duel (runs, take-offs, the contact), the wall clock, the first-time shot. */
export function postSpQte(engine, dt) {
  stepFollow(engine, dt);
  stepHops(engine, dt);
  const q = engine.spQte;
  if (!q) return;
  if (q.kind === 'header') stepHeaderDuel(engine, q, dt);
  else if (q.kind === 'wall') stepWallQte(engine, q, dt);
}

/** Engine time scale for the QTE's slow motion (1 = none). */
export function spQteTimeScale(engine) {
  const q = engine.spQte;
  if (!q || engine.paused || (engine.phase !== 'playing' && engine.phase !== 'set_piece')) return 1;
  let from;
  let to;
  let s;
  if (q.kind === 'header') {
    from = q.sweetT - Q.HD_SLOW_LEAD;
    to = q.contactT + Q.HD_SLOW_AFTER;
    s = Q.HD_SLOW;
  } else {
    from = 0;
    to = q.strikeT + Q.WJ_SLOW_AFTER;
    s = Q.WJ_SLOW;
  }
  const t = q.t;
  const kin = q.kind === 'wall' ? smooth(t / Q.RAMP) : smooth((t - (from - Q.RAMP)) / Q.RAMP);
  const kout = 1 - smooth((t - to) / Q.RAMP);
  const k = Math.min(kin, kout);
  return 1 + (s - 1) * k;
}

/** Drop any QTE (restart, goal, reset): players handed back. */
export function cancelSpQte(engine) {
  clearHops(engine);
  const q = engine.spQte;
  if (q?.kind === 'header' && !q.done) {
    releaseDuellist(engine, q, q.attId);
    releaseDuellist(engine, q, q.defId);
  }
  if (q?.kind === 'wall' && q.dummy) {
    for (const id of q.ids) {
      const p = byId(engine, id);
      if (p && !p.scripted) p.airY = 0;
    }
  }
  engine.spQte = null;
  engine.spFollow = null;
}

// ---------------------------------------------------------------------------------------------------
// 'Krótko i strzał z dystansu': the receiver of the short free kick strikes it first time
// ---------------------------------------------------------------------------------------------------

/** setPieces.js: the short pass of the routine has just been played to `receiver`. */
export function armFirstTimeShot(engine, receiver, { human = false } = {}) {
  if (!receiver) return;
  engine.spFollow = { kind: 'first_time_shot', id: receiver.id, team: receiver.team, t: 0, human, seq: engine.ball.flightSeq || 0 };
}

function stepFollow(engine, dt) {
  const f = engine.spFollow;
  if (!f) return;
  f.t += dt;
  const ball = engine.ball;
  const p = byId(engine, f.id);
  if (!p || f.t > Q.FOLLOW_MAX_SEC || (ball.ownerId && ball.ownerId !== f.id) || engine.phase !== 'playing') {
    engine.spFollow = null;
    return;
  }
  if (ball.ownerId !== f.id) {
    // still rolling to him: nobody else touched it?
    if (ball.lastTouchTeam !== f.team) engine.spFollow = null;
    return;
  }
  engine.spFollow = null;
  // first time, toward the side the keeper leaves (a human holding a direction picks the post)
  const gk = engine.players.find((q) => q.isGK && q.team !== f.team);
  let z;
  const inp = f.human ? (engine.getInput ? engine.getInput(f.team) : engine.input) : null;
  const mv = inp?.getMoveVector?.();
  if (mv?.active && Math.abs(mv.z) > 0.25) z = Math.sign(mv.z) * 2.6;
  else z = (gk && Math.abs(gk.pos.z) > 0.2 ? -Math.sign(gk.pos.z) : Math.random() < 0.5 ? -1 : 1) * (2.0 + Math.random() * 0.9);
  if (engine._firstTouchBuffers?.[f.team]?.playerId === p.id) engine._firstTouchBuffers[f.team] = null;
  engine._resetShotCharge?.(f.team);
  engine._executeShot(p, z, Q.FOLLOW_POWER + Math.random() * 0.1, {
    accuracy: f.human ? 0.9 : engine.difficulty?.aiShotAccuracy ?? 0.88,
    ai: !f.human,
  });
  engine._emitEvent?.({ type: 'set_piece_routine_shot', team: f.team, playerId: p.id });
}

// ---------------------------------------------------------------------------------------------------
// Snapshot (state.spQte; the server passes it through as is)
// ---------------------------------------------------------------------------------------------------

const r3 = (v) => Math.round(v * 1000) / 1000;
const r2 = (v) => Math.round(v * 100) / 100;

export function spQteSnapshot(engine) {
  const q = engine.spQte;
  if (!q) return null;
  const slow = r3(spQteTimeScale(engine));
  if (q.kind === 'header') {
    return {
      k: 'hd',
      att: q.attTeam,
      def: q.defTeam,
      t: r3(q.t),
      s: r3(q.sweetT),
      c: r3(q.contactT),
      p: [r2(q.point.x), r2(q.point.y), r2(q.point.z)],
      ids: [q.attId, q.defId],
      h: { red: Boolean(q.human.red), blue: Boolean(q.human.blue) },
      g: { red: q.grades.red ?? null, blue: q.grades.blue ?? null },
      w: q.winner,
      done: q.done,
      slow,
    };
  }
  return {
    k: 'wj',
    n: q.n,
    team: q.team,
    att: q.attTeam,
    t: r3(q.t),
    s: r3(q.strikeT),
    struck: q.struck,
    p: [r2(q.center.x), 1.5, r2(q.center.z)],
    g: q.grade,
    done: q.done,
    slow,
    // DWÓCH PRZY PIŁCE: only once revealed ('bit' / 'held'); a real kick after a bite: 'bit' from the start
    dm: q.dummy ? (q.revealed ? (q.bitten ? 'bit' : 'held') : 0) : q.bitten ? 'bit' : 0,
  };
}

export const SP_QTE_GRADES = GRADES;
