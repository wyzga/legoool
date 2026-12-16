// Star traits (cechy gwiazd): a few players stand out with one trait each, read from their stats (no list of
// names, so the Twierdza rivals get them by the same rule). Shown on the draft cards; the engine applies them
// (server and offline alike):
//   SNAJPER (sho >= 84)                          tighter shot spread   (matchEngine._executeShot)
//   DRYBLER (pac >= 84, not a defender / keeper) cheaper, quicker zwody that fool defenders more (skillMoves.js)
//   LIDER   (pas >= 87 or def >= 88)             his team's doping meter fills faster (momentum.js)
import { getPlayerStats, getPlayerRole } from './constants.js';
import { t } from '../i18n.js';

export const TRAIT_TUNING = Object.freeze({
  SNAJPER_MIN_SHO: 84,
  DRYBLER_MIN_PAC: 84,
  LIDER_MIN_PAS: 87,
  LIDER_MIN_DEF: 88,
  SNAJPER_ERR_MULT: 0.72, // shot spread (sigma) multiplier
  DRYBLER_STAMINA_MULT: 0.6, // zwód stamina cost
  DRYBLER_COOLDOWN_MULT: 0.7, // zwód cooldown
  DRYBLER_BEAT_BONUS: 0.12, // added to the wrong-foot chance
  LIDER_GAIN_BONUS: 0.1, // doping gains +10% per lider on the pitch
  LIDER_GAIN_MAX: 1.2,
});

export const TRAITS = Object.freeze({
  snajper: Object.freeze({ key: 'snajper', label: t('Snajper'), desc: t('Celniejsze strzały') }),
  drybler: Object.freeze({ key: 'drybler', label: t('Drybler'), desc: t('Tańsze i skuteczniejsze zwody') }),
  lider: Object.freeze({ key: 'lider', label: t('Lider'), desc: t('Doping drużyny rośnie szybciej') }),
});

/**
 * LEGENDA (Henryk Reyman in the 1932 match, comebackMode.js WISLA_1932: data.legendary): the best of everyone at
 * everything on top of his stats of 99: faster than any man in the game (sprint and jog), the hardest and the
 * cleanest shot, a tank that hardly empties and fills right back. Engine: ai.js (pace, stamina),
 * matchEngine._executeShot (power, spread), the pass and through-ball leads (his pace).
 */
export const LEGEND_TUNING = Object.freeze({
  SPEED_MULT: 1.2, // over the top pace of the game (a pac of 95+)
  SHOT_SPEED_MULT: 1.16,
  SHOT_ERR_MULT: 0.7,
  DRAIN_MULT: 0.3, // sprint stamina drain
  REGEN_MULT: 2.6, // stamina recovery
});

/** Is the player a legend (data.legendary)? */
export function legendOf(playerData) {
  return Boolean(playerData?.legendary); // (not .legend: that marks the Kmiecik look, cards/catalog.js)
}

/** Pace multiplier of a match player (the legend: LEGEND_TUNING.SPEED_MULT). */
export function legendSpeed(p) {
  return p?.legend ? LEGEND_TUNING.SPEED_MULT : 1;
}

/** Trait key of a roster player ('snajper' | 'drybler' | 'lider') or null. */
export function traitOf(playerData) {
  if (!playerData) return null;
  const role = getPlayerRole(playerData);
  if (role === 'GK' || playerData.isGK) return null;
  const s = getPlayerStats(playerData);
  const T = TRAIT_TUNING;
  if (s.sho >= T.SNAJPER_MIN_SHO) return 'snajper';
  if (role !== 'DEF' && s.pac >= T.DRYBLER_MIN_PAC) return 'drybler';
  if (s.pas >= T.LIDER_MIN_PAS || s.def >= T.LIDER_MIN_DEF) return 'lider';
  return null;
}

/** Doping gain multiplier for a team: its liders on the pitch. */
export function liderGainMult(engine, team) {
  let n = 0;
  for (const p of engine.players || []) if (p.team === team && p.trait === 'lider' && !p.sentOff) n++;
  return Math.min(TRAIT_TUNING.LIDER_GAIN_MAX, 1 + n * TRAIT_TUNING.LIDER_GAIN_BONUS);
}
