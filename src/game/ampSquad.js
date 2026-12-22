// AMP FUTBOL (sekcja Wisły): the squad and its looks (from their photos), and the side to play against:
// Calcio Amp Football, made up after Sporting Amp Football of Italy (the 2026 EAFF Champions League
// finalist): an Italian side in green and white, every name invented.
// The missing limb is each man's own (stumpSide: 'L' | 'R'): an outfield player's leg, a keeper's arm.
// Abramczyk and Efe: no captioned photo was found, their looks are placeholders; so is which leg Kaczmarski
// is missing. Shirt numbers 9, 4 and 31 are placeholders too.
import { SLOTS_AMP } from './ampRules.js';

const SKIN = { light_nougat: '#F2C89E', warm_tan: '#E7B78C' };
const STATS = Object.freeze({ pac: 76, sho: 77, pas: 77, def: 75, gk: 60 });
const GK_STATS = Object.freeze({ pac: 68, sho: 40, pas: 72, def: 60, gk: 79 });

/** Kit colours: Wisła all red (or all blue), Calcio green shirts and white shorts; the keepers differ from both. */
export const AMP_KITS = Object.freeze({
  red: Object.freeze({ field: 'red', keeper: '#5B2A86' }),
  blue: Object.freeze({ field: '#0E7A3B', shorts: '#F4F6F9', keeper: '#D97B0F' }),
});

const look = (hairStyle, hairHex, beard = 'none', beardHex = hairHex, expr = 'slight_smile') => ({
  hairStyle,
  hairHex,
  beard,
  beardHex: beard === 'none' ? null : beardHex,
  expr,
});

function player(team, idx, slug, num, display, look_, stumpSide, { gk = false, skin = 'light_nougat', pos = 'Z pola' } = {}) {
  const crest = `${import.meta.env?.BASE_URL ?? '/'}assets/brand/${team === 'blue' ? 'calcio' : 'wisla'}-crest.svg`;
  const surname = display.split(' ').slice(1).join(' ').toUpperCase();
  return Object.freeze({
    amp: team, // 'red' | 'blue': whose kit he wears (scene/ampVisual.js)
    idx,
    slug,
    num,
    display,
    surname,
    pos: gk ? 'Bramkarze' : pos,
    isGK: gk,
    stumpSide,
    skin,
    skinHex: SKIN[skin],
    browHex: look_.hairHex || '#4A3A30',
    browStyle: 'normal',
    ...look_,
    stats: gk ? GK_STATS : STATS,
    ovr: 77,
    portraitRed: crest,
    portraitBlue: crest,
    portraitGk: crest,
  });
}

export const AMP_WISLA = Object.freeze([
  player('red', 201, 'stankowski', '20', 'G. Stańkowski', look('quiff_swept', '#6A4526'), 'L', { gk: true }),
  player('red', 202, 'kowalczyk', '31', 'M. Kowalczyk', look('side_part_swept', '#3B2A1E', 'stubble_very_light'), 'R', { gk: true }),
  player('red', 203, 'rosiek', '7', 'K. Rosiek', look('short_crop', '#A07A52', 'full_beard', '#7C5434', 'confident_neutral'), 'R'),
  player('red', 204, 'tokarski', '5', 'O. Tokarski', look('textured_fringe', '#5B3E2B'), 'R'),
  player('red', 205, 'efe', '4', 'Efe', look('short_textured_crop', '#17120E', 'stubble_light'), 'L', { skin: 'warm_tan' }),
  player('red', 206, 'kozuch', '16', 'J. Kożuch', look('short_textured_crop', '#5E4331', 'full_beard', '#6B4630', 'warm_smirk'), 'L'),
  player('red', 207, 'kaplon', '23', 'K. Kapłon', look('wavy_side_part', '#6E4C33', 'stubble_light'), 'R'),
  player('red', 208, 'guleryuz', '10', 'Ö. Güleryüz', look('short_crop', '#140F0B', 'short_beard', '#1A130E', 'confident_neutral'), 'L', { skin: 'warm_tan' }),
  player('red', 209, 'abramczyk', '9', 'D. Abramczyk', look('short_crop', '#4A3424'), 'L'),
  player('red', 210, 'kaczmarski', '99', 'M. Kaczmarski', look('quiff_swept', '#B7955F', 'mustache_stubble', '#6E5236', 'big_smile'), 'R'),
]);

export const AMP_RIVALS = Object.freeze([
  player('blue', 221, 'rinaldi', '1', 'A. Rinaldi', look('short_crop', '#2E2119'), 'L', { gk: true }),
  player('blue', 222, 'ferretti', '2', 'M. Ferretti', look('side_part_swept', '#5A3A22', 'short_beard'), 'L'),
  player('blue', 223, 'galli', '3', 'L. Galli', look('short_textured_crop', '#15100C'), 'R', { skin: 'warm_tan' }),
  player('blue', 224, 'conti', '6', 'D. Conti', look('messy_fluffy_top', '#8A6A42'), 'R'),
  player('blue', 225, 'moretti', '8', 'S. Moretti', look('receding_short_buzz', '#4A3222', 'goatee_mustache'), 'L'),
  player('blue', 226, 'greco', '9', 'F. Greco', look('short_side_slick', '#33231A', 'stubble_light'), 'R'),
  player('blue', 227, 'villa', '11', 'P. Villa', look('thick_curly_fringe', '#6B3F24'), 'L'),
]);

// who starts, in SLOTS_AMP order (GK, DEF_L, DEF_R, MID_L, MID_R, FWD, MID_C)
const WISLA_SEVEN = ['stankowski', 'rosiek', 'tokarski', 'kozuch', 'guleryuz', 'kaczmarski', 'kaplon'];

/** The line-ups of the example match: two arrays of seven in SLOTS_AMP order. */
export function pickAmpSquads() {
  const bySlug = (slug) => AMP_WISLA.find((p) => p.slug === slug);
  return { red: WISLA_SEVEN.map(bySlug), blue: AMP_RIVALS.slice(0, SLOTS_AMP.length) };
}
