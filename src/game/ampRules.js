// AMP FUTBOL (sekcja Wisły): a match of amputee football on our pitch, one of the offline modes (the menu's
// GRA OFFLINE, or main.js ?amp=1). The engine side; the figures are scene/ampFutbol.js + scene/ampVisual.js.
// Rules: PZ Amp Futbol "Zasady gry w rozgrywkach krajowych" and the WAFF laws, as far as this game goes:
//
//   7 na 7           a one-armed keeper and six one-legged outfield players on two crutches
//   tempo            everyone slower (PACE / ACCEL), passes and shots struck softer
//   wrzut z autu     a kick-in from the touchline, a pass only (it cannot be scored from): setPieces.js
//   rożny            a direct free kick from the corner: the game's ordinary corner
//   bez wślizgów     a slide becomes a standing poke (matchEngine _executeTackle)
//   główki           no header duels or headed finishes in open play; the super strikes have them (hyperShot.js)
//   kula             a ball off a crutch: a free kick, a penalty in the man's own area (ampOnBlock)
//   bramkarz         he does not leave his penalty area
//   sędzia           the referee alone, no linesmen (scene/assistantReferees.js)
//   czas             two halves, goals and cards counted in minutes of 2 x 20 (matchEngine matchMinute)
//
// Events: amp_crutch { team (who gets the kick), playerId, pos }
import { PITCH, FORMATIONS_6V6 } from './constants.js';
import { attackDir, ownGoalX } from './sides.js';

export const AMP = Object.freeze({
  PACE: 0.84, // x run speed of the outfield players
  GK_PACE: 0.9, // ...of the keepers (two good legs)
  ACCEL: 0.9, // x acceleration
  SHOT: 0.92, // x shot speed
  PASS: 0.92, // x the speed a pass is meant to arrive with
  CRUTCH_CHANCE: 0.09, // a blocked ball found a crutch
  CRUTCH_CD: 25, // s of play between two such whistles
  MINUTES: 40, // the minutes a match reads as (halves of 20)
});

export const SLOTS_AMP = Object.freeze(['GK', 'DEF_L', 'DEF_R', 'MID_L', 'MID_R', 'FWD', 'MID_C']);

/** The home formation: the six of the ordinary game plus a playmaker between the midfielders. */
export const FORMATIONS_AMP = Object.freeze({
  red: Object.freeze([...FORMATIONS_6V6.red, Object.freeze({ slot: 'MID_C', role: 'MID', x: -9.5, z: 0 })]),
  blue: Object.freeze([...FORMATIONS_6V6.blue, Object.freeze({ slot: 'MID_C', role: 'MID', x: 9.5, z: 0 })]),
});

/** ...and his place at each side's kickoff (KICKOFF_POSITIONS_6V6). */
export const KICKOFF_AMP_SEVENTH = Object.freeze({
  redKickoff: Object.freeze({ red: Object.freeze({ x: -10.5, z: 0 }), blue: Object.freeze({ x: 12.5, z: 0 }) }),
  blueKickoff: Object.freeze({ red: Object.freeze({ x: -12.5, z: 0 }), blue: Object.freeze({ x: 10.5, z: 0 }) }),
});

/** startMatch, after the players exist: the mode's state and everyone's pace. */
export function beginAmp(engine) {
  engine.amp = { crutch: null, crutchCd: 8 };
  for (const p of engine.players) p.paceMult = p.isGK ? AMP.GK_PACE : AMP.PACE;
}

/** A blocked ball (matchEngine): now and then it came off the crutch. */
export function ampOnBlock(engine, p) {
  const a = engine.amp;
  if (!a || !p || p.isGK || a.crutch || a.crutchCd > 0 || engine.phase !== 'playing' || engine.shootout) return;
  if (Math.random() >= AMP.CRUTCH_CHANCE) return;
  a.crutch = { id: p.id, pos: { x: p.pos.x, y: 0, z: p.pos.z } };
}

function stepCrutchRule(engine) {
  const a = engine.amp;
  const hit = a.crutch;
  if (!hit) return;
  a.crutch = null;
  const p = engine.players.find((q) => q.id === hit.id);
  if (!p || engine.phase !== 'playing') return; // (a goal or another whistle came first)
  a.crutchCd = AMP.CRUTCH_CD;
  const team = p.team === 'red' ? 'blue' : 'red';
  const gx = ownGoalX(p.team);
  const inBox = Math.abs(hit.pos.x - gx) < PITCH.PENALTY_DEPTH && Math.abs(hit.pos.z) < PITCH.PENALTY_HALF_WIDTH;
  engine.stats.fouls[p.team] += 1;
  engine._emitEvent({ type: 'amp_crutch', team, playerId: p.id, penalty: inBox, pos: hit.pos });
  engine.ball.ownerId = null;
  for (const q of engine.players) q.hasBall = false;
  const pos = inBox ? { x: gx + attackDir(team) * (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X), z: 0 } : { x: hit.pos.x, z: hit.pos.z };
  engine._setupSetPiece({ type: inBox ? 'penalty' : 'free_kick', team, pos });
}

/** The keeper of `team` kept inside his penalty area. */
export function clampAmpKeeper(p, team) {
  const gx = ownGoalX(team);
  const dir = Math.sign(gx) || 1;
  const inner = gx - dir * (PITCH.PENALTY_DEPTH - 0.3);
  if (dir > 0 ? p.pos.x < inner : p.pos.x > inner) {
    p.pos.x = inner;
    if (p.vel.x * dir < 0) p.vel.x = 0;
  }
  const hw = PITCH.PENALTY_HALF_WIDTH - 0.3;
  if (Math.abs(p.pos.z) > hw) {
    p.pos.z = Math.sign(p.pos.z) * hw;
    if (p.vel.z * p.pos.z > 0) p.vel.z = 0;
  }
}

/** Every step after the players moved. */
export function stepAmp(engine, dt) {
  const a = engine.amp;
  if (!a) return;
  if (a.crutchCd > 0 && engine.phase === 'playing') a.crutchCd -= dt;
  for (const p of engine.players) if (p.isGK && !p.offPitch && !p.sentOff) clampAmpKeeper(p, p.team);
  stepCrutchRule(engine);
}
