// In-match tactics (taktyka): T / pad LT / the HUD chip cycles the human team's plan; the AI side picks its
// own from the score and the clock. The plan reshapes the AI players of that team (ai.js
// computeTacticalTarget: line height and width; pressing: who closes the carrier down). Engine side, so the
// online server runs it for both humans the same way.
import { t } from '../i18n.js';

export const TACTIC_KEYS = Object.freeze(['balanced', 'press', 'counter', 'bus']);

export const TACTIC_META = Object.freeze({
  balanced: Object.freeze({ label: t('Normalnie'), short: t('Normalnie') }),
  press: Object.freeze({ label: t('Wysoki pressing'), short: t('Pressing') }),
  counter: Object.freeze({ label: t('Kontratak'), short: t('Kontra') }),
  bus: Object.freeze({ label: t('Autobus pod bramką'), short: t('Autobus') }),
});

// Shape per plan. def* = while the other team has the ball, att* = while we have it; shifts in metres along
// our attack direction (+ = higher up the pitch), per role.
export const TACTIC_TUNING = Object.freeze({
  balanced: { defShift: { DEF: 0, MID: 0, FWD: 0 }, attShift: { DEF: 0, MID: 0, FWD: 0 }, defNarrow: 1, ballPull: 0 },
  // whole team steps up and squeezes towards the ball; a second man hunts the carrier anywhere
  press: { defShift: { DEF: 5, MID: 6.5, FWD: 6 }, attShift: { DEF: 1.5, MID: 0, FWD: 0 }, defNarrow: 0.9, ballPull: 0.14 },
  // sit a little deeper, the striker stays up for the out ball; with the ball everyone breaks forward
  counter: { defShift: { DEF: -2.5, MID: -2.5, FWD: 7 }, attShift: { DEF: 1, MID: 3, FWD: 3.5 }, defNarrow: 1, ballPull: 0 },
  // everyone behind the ball, narrow in front of the box; with the ball only a couple go forward
  bus: { defShift: { DEF: -6, MID: -8, FWD: -9 }, attShift: { DEF: -6, MID: -4, FWD: 0 }, defNarrow: 0.62, ballPull: 0 },
});

export const TACTIC_PRESS = Object.freeze({
  PRESS_RANGE_MULT: 1.3, // 'press': AI closes the carrier down from further away
  BUS_PRESS_ZONE: 17, // 'bus': the AI presser only steps out when the carrier is this close to our goal
  HUMAN_HELP_RANGE_MULT: 1.5, // 'press': the human team's AI helper joins in from further, even near the user
});

export const AI_TACTIC_CHECK_SEC = 4;

export function resetTactics(engine) {
  engine.tactics = { red: 'balanced', blue: 'balanced' };
  engine._aiTacticTimer = AI_TACTIC_CHECK_SEC;
  for (const p of engine.players || []) p.tactic = 'balanced';
}

export function setTactic(engine, team, key, { ai = false } = {}) {
  if (!engine.tactics || !TACTIC_META[key] || engine.tactics[team] === key) return;
  engine.tactics[team] = key;
  for (const p of engine.players) if (p.team === team) p.tactic = key;
  engine._emitEvent({ type: 'tactic', team, tactic: key, label: TACTIC_META[key].label, ai });
}

export function cycleTactic(engine, team) {
  const cur = engine.tactics?.[team] || 'balanced';
  const next = TACTIC_KEYS[(TACTIC_KEYS.indexOf(cur) + 1) % TACTIC_KEYS.length];
  setTactic(engine, team, next);
}

/** The AI side's plan: chase a game it is losing late on, park the bus on a late lead. */
export function stepAiTactics(engine, dt) {
  if (!engine.tactics || engine.phase !== 'playing' || engine.shootout) return;
  engine._aiTacticTimer = (engine._aiTacticTimer ?? AI_TACTIC_CHECK_SEC) - dt;
  if (engine._aiTacticTimer > 0) return;
  engine._aiTacticTimer = AI_TACTIC_CHECK_SEC;
  const total = (engine.halfDurationSec || 120) * 2;
  const frac = engine.half >= 3 ? 1 : Math.min(1, (engine.clockSec || 0) / total); // share of the 90 played
  for (const team of ['red', 'blue']) {
    if (engine.isHumanTeam?.(team)) continue;
    const opp = team === 'red' ? 'blue' : 'red';
    const diff = (engine.score?.[team] || 0) - (engine.score?.[opp] || 0);
    let want = 'balanced';
    if (diff < 0 && frac > 0.55) want = 'press';
    else if (diff > 0 && frac > 0.72) want = 'bus';
    else if (diff === 0 && frac > 0.85) want = 'counter';
    setTactic(engine, team, want, { ai: true });
  }
}

export function tacticOf(player) {
  return TACTIC_TUNING[player?.tactic] || TACTIC_TUNING.balanced;
}
