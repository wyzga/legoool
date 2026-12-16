// BRAMKARZ SIĘ UCZY: the computer's keeper remembers how the human finishes in this match.
//
// Every shot a human takes at the computer's goal from inside LEARN_DIST is filed under a finish:
//   style  chip | finesse | drive (power >= DRIVE_FROM) | placed
//   side   near | far   (the shooter wide: same side of the goal as him, or across)
//          a | b        (the shooter central: one side or the other, as the keeper sees it)
//          mid          (at the keeper)
// A shot adds W_SHOT to its finish, a goal from it W_GOAL more; everything fades with DECAY_SEC of play.
// Familiarity (0..1) of a finish = (weight - FAM_FROM) / FAM_SPAN, with NEIGHBOUR of the weight of the other
// styles into the same corner (he has learnt the corner, not only the technique), times the level's gkLearn
// (DIFFICULTY in constants.js; missing = 0: the human team's own keeper, online, local versus, comebacks).
//
// What it changes (ai.js updateGoalkeeperAI, read from the ball at the shot: ball.learnF):
//   - a quicker reaction and a truer read of a familiar finish (REACT_CUT, ERR_CUT), a familiar curler read
//     sooner (CURVE_READ), a familiar chip read without the rooted beat (LOB_READ_CUT);
//   - before the shot: with a human carrier through on goal he leans toward the corner that has been
//     beating him (gk.gkLearnShade, up to SHADE_M), which in turn leaves the other one a little more open;
//   - SAM NA SAM (oneOnOneCore.aiKeeperChoice): he expects the finish the human keeps picking.
// One familiar finish crossing TOAST_AT is announced once (snapshot gkLearnSeq -> HUD toast).
// Engine only (no THREE / DOM): runs the same offline and on the server (where nobody has gkLearn).
import { attackDir, ownGoalX } from './sides.js';

export const KEEPER_LEARN_TUNING = Object.freeze({
  LEARN_DIST: 26, // shots from within this of the goal centre are remembered
  DRIVE_FROM: 0.72, // power from which a strike is a "drive" (SHOT_TUNING.POWER_SAFE)
  MID_Z: 0.9, // aimed this close to the middle of the goal: at the keeper
  WIDE_Z: 1.6, // shooter this far off the middle: near / far post finishes
  W_SHOT: 0.4,
  W_GOAL: 1.0,
  DECAY_SEC: 300, // memory time constant (s of play)
  FAM_FROM: 0.6,
  FAM_SPAN: 2.6, // 1 goal ~0.3, 2 goals ~0.85, 3 goals: full
  NEIGHBOUR: 0.45,
  // effects at full familiarity
  REACT_CUT: 0.15,
  ERR_CUT: 0.22,
  CURVE_READ: 0.35,
  FINESSE_FREEZE_CUT: 0.4, // the curler from outside the post freezes him less once he knows it
  LOB_READ_CUT: 0.6,
  SHADE_M: 0.25,
  SHADE_DIST: 22, // the carrier within this of the goal centre
  // SAM NA SAM: chance he expects the finish picked most often: DUEL_K per pick beyond the first
  DUEL_K: 0.2,
  DUEL_MAX: 0.7,
  DUEL_GOAL_W: 0.5, // an open-play goal of the same kind counts this much toward it
  TOAST_AT: 0.6,
});

const T = KEEPER_LEARN_TUNING;
const STYLES = ['chip', 'finesse', 'drive', 'placed'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sgn = (v) => (v < 0 ? -1 : 1);

export function createKeeperLearn() {
  return { w: { red: {}, blue: {} }, duel: { red: {}, blue: {} }, clock: 0, toastSeq: 0, told: { red: {}, blue: {} } };
}

function mem(engine) {
  return engine.keeperLearn || (engine.keeperLearn = createKeeperLearn());
}

/** How strongly the keeper facing `team` learns (0 = never): only a computer keeper against a human. */
export function learnLevel(engine, team) {
  if (!engine || !engine.isHumanTeam?.(team)) return 0;
  const def = team === 'red' ? 'blue' : 'red';
  if (engine.isHumanTeam(def)) return 0;
  if (engine.mayhem || engine.keeperLearnEnabled === false) return 0; // ROZWAŁKA, TRENING
  const lvl = Number((engine.baseDifficulty || engine.difficulty)?.gkLearn);
  return Number.isFinite(lvl) ? clamp(lvl, 0, 1) : 0;
}

export function finishSide(team, shooterZ, targetZ) {
  if (Math.abs(targetZ) < T.MID_Z) return 'mid';
  if (Math.abs(shooterZ) >= T.WIDE_Z) return sgn(targetZ) === sgn(shooterZ) ? 'near' : 'far';
  return targetZ * attackDir(team) > 0 ? 'a' : 'b';
}

export function finishStyle({ chip = false, finesse = false, power = 0 } = {}) {
  return chip ? 'chip' : finesse ? 'finesse' : power >= T.DRIVE_FROM ? 'drive' : 'placed';
}

/** Familiarity 0..1 of one finish for the keeper facing `team` (before the level's gkLearn). */
function rawFam(w, style, side) {
  let best = w[`${style}:${side}`] || 0;
  for (const s of STYLES) if (s !== style) best = Math.max(best, T.NEIGHBOUR * (w[`${s}:${side}`] || 0));
  return clamp((best - T.FAM_FROM) / T.FAM_SPAN, 0, 1);
}

export function familiarity(engine, team, style, side) {
  const lvl = learnLevel(engine, team);
  if (!lvl) return 0;
  return rawFam(mem(engine).w[team], style, side) * lvl;
}

/**
 * MatchEngine._executeShot (human strikes only): files the finish and tags the ball with how familiar it
 * already was (ball.learnF / learnSeq), which the keeper reads when he picks the threat up.
 */
export function learnShot(engine, shooter, { targetZ, chip, finesse, power, goalX }) {
  const ball = engine.ball;
  ball.learnSeq = -1;
  ball.learnF = 0;
  const team = shooter.team;
  const lvl = learnLevel(engine, team);
  if (!lvl || shooter.isGK) return;
  if (Math.hypot(goalX - shooter.pos.x, shooter.pos.z) > T.LEARN_DIST) return;
  const style = finishStyle({ chip, finesse, power });
  const side = finishSide(team, shooter.pos.z, targetZ);
  const m = mem(engine);
  const w = m.w[team];
  const key = `${style}:${side}`;
  ball.learnF = rawFam(w, style, side) * lvl;
  ball.learnSeq = ball.shotSeq;
  ball.learnKey = key;
  ball.learnTeam = team;
  w[key] = (w[key] || 0) + T.W_SHOT;
  note(m, team, style, side, lvl);
}

/** MatchEngine goal: the finish that went in is remembered much harder. */
export function learnGoal(engine, scoringTeam, isOwnGoal) {
  const ball = engine.ball;
  if (isOwnGoal || ball.learnTeam !== scoringTeam || ball.learnSeq == null || ball.learnSeq < 0) return;
  if (ball.learnSeq !== ball.shotSeq) return;
  const lvl = learnLevel(engine, scoringTeam);
  if (!lvl) return;
  const m = mem(engine);
  const w = m.w[scoringTeam];
  w[ball.learnKey] = (w[ball.learnKey] || 0) + T.W_GOAL;
  const [style, side] = ball.learnKey.split(':');
  // an open-play goal also teaches the SAM NA SAM guess (a chip = the lob, anything else = low)
  const d = m.duel[scoringTeam];
  const kind = style === 'chip' ? 'lob' : 'low';
  d[kind] = (d[kind] || 0) + T.DUEL_GOAL_W;
  ball.learnSeq = -1;
  note(m, scoringTeam, style, side, lvl);
}

function note(m, team, style, side, lvl) {
  const key = `${style}:${side}`;
  if (m.told[team][key]) return;
  if (rawFam(m.w[team], style, side) * lvl >= T.TOAST_AT) {
    m.told[team][key] = true;
    m.toastSeq += 1;
    m.toastTeam = team;
  }
}

/** SAM NA SAM: the human's pick (oneOnOneCore._reveal). */
export function learnDuelPick(engine, team, attack) {
  if (!learnLevel(engine, team) || !attack) return;
  const d = mem(engine).duel[team];
  d[attack] = (d[attack] || 0) + 1;
}

/** SAM NA SAM: the finish the keeper expects and how sure he is (0 = no idea). */
export function duelGuess(engine, team) {
  const lvl = learnLevel(engine, team);
  if (!lvl) return { attack: null, p: 0 };
  const d = mem(engine).duel[team];
  let attack = null;
  let n = 0;
  for (const k of ['low', 'lob', 'round']) {
    if ((d[k] || 0) > n) {
      n = d[k];
      attack = k;
    }
  }
  return { attack, p: clamp(T.DUEL_K * (n - 0.5), 0, T.DUEL_MAX) * lvl };
}

/**
 * Per playing frame (MatchEngine): memory fades; the computer keeper facing a human carrier through on goal
 * leans toward the corner that has been beating him (gk.gkLearnShade, goal z, read by ai.js).
 */
export function updateKeeperLearn(engine, dt) {
  const m = mem(engine);
  const step = clamp(Number(dt) || 0, 0, 0.1);
  m.clock += step;
  const fade = Math.exp(-step / T.DECAY_SEC);
  for (const team of ['red', 'blue']) {
    const w = m.w[team];
    for (const k in w) w[k] *= fade;
  }
  const owner = engine.ball?.ownerId != null ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
  for (const gk of engine.players) {
    if (!gk.isGK) continue;
    let shade = 0;
    if (owner && owner.team !== gk.team && !owner.isGK) {
      const lvl = learnLevel(engine, owner.team);
      const goalX = ownGoalX(gk.team);
      if (lvl && Math.hypot(goalX - owner.pos.x, owner.pos.z) < T.SHADE_DIST) {
        const w = m.w[owner.team];
        const wide = Math.abs(owner.pos.z) >= T.WIDE_Z;
        const sides = wide ? ['near', 'far'] : ['a', 'b'];
        let best = 0;
        let bestSide = null;
        let other = 0;
        for (const side of sides) {
          let f = 0;
          for (const s of STYLES) f = Math.max(f, rawFam(w, s, side));
          if (f > best) {
            other = best;
            best = f;
            bestSide = side;
          } else other = Math.max(other, f);
        }
        const lean = (best - other) * lvl;
        if (bestSide && lean > 0.05) {
          const dirZ = wide
            ? (bestSide === 'near' ? 1 : -1) * sgn(owner.pos.z)
            : (bestSide === 'a' ? 1 : -1) * attackDir(owner.team);
          shade = dirZ * T.SHADE_M * lean;
        }
      }
    }
    gk.gkLearnShade = shade;
  }
}

export function keeperLearnSnapshot(engine) {
  const m = engine.keeperLearn;
  return { gkLearnSeq: m ? m.toastSeq : 0, gkLearnTeam: m?.toastTeam || null };
}
