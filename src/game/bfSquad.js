// BLIND FUTBOL: Wisła's blind football squad and its two coaches, as Klocuchy (faces and hair from their
// photos). Their shirts and portraits are baked by scripts/build_bf_kit.mjs and scripts/render_portraits.mjs
// into public/assets/bf. Everyone has the same skills: the game does not rank real people.
//
// Shirt numbers: read off the team's photos after a tournament. Bednarkiewicz is not on it: his 1 is a
// placeholder (change it here, then bake and render again).

const SKIN = { light_nougat: '#F2C89E', warm_tan: '#E7B78C' };
const STATS = Object.freeze({ pac: 76, sho: 76, pas: 76, def: 76, gk: 60 });
const GK_STATS = Object.freeze({ pac: 68, sho: 40, pas: 72, def: 60, gk: 80 });

/** The position of everyone who is not a keeper (the draft's filter; no defenders or forwards here). */
export const BF_FIELD_POS = 'Z pola';

function player(idx, slug, num, display, surname, look, { gk = false, skin = 'light_nougat' } = {}) {
  const texKey = `bf_${slug}`;
  const card = (kit) => `./assets/bf/portraits/${kit}/${texKey}.webp`;
  return Object.freeze({
    bf: true,
    idx,
    slug,
    texKey,
    num,
    display,
    surname,
    pos: gk ? 'Bramkarze' : BF_FIELD_POS,
    isGK: gk,
    skin,
    skinHex: SKIN[skin],
    browHex: look.hairHex || '#4A3A30',
    browStyle: 'normal',
    ...look,
    stats: gk ? GK_STATS : STATS,
    ovr: 76,
    portraitRed: card('red'),
    portraitBlue: card('blue'),
    ...(gk ? { portraitGk: card('gk') } : null),
  });
}

const look = (hairStyle, hairHex, beard, expr, beardHex = hairHex) => ({
  hairStyle,
  hairHex,
  beard,
  beardHex: beard === 'none' ? null : beardHex,
  expr,
});

export const BF_PLAYERS = Object.freeze([
  player(101, 'spytkowski', '99', 'K. Spytkowski', 'SPYTKOWSKI', look('side_part_swept', '#5A3A22', 'none', 'slight_smile'), { gk: true }),
  player(102, 'bednarkiewicz', '1', 'K. Bednarkiewicz', 'BEDNARKIEWICZ', { ...look('bald', null, 'stubble_very_light', 'slight_smile', '#4A3A30') }, { gk: true }),
  player(103, 'ryszka', '3', 'M. Ryszka', 'RYSZKA', look('short_textured_crop', '#3A2A1E', 'none', 'big_smile')),
  player(104, 'jung', '10', 'M. Jung', 'JUNG', look('short_textured_crop', '#33231A', 'stubble_light', 'warm_smirk')),
  player(105, 'suchocki', '81', 'K. Suchocki', 'SZPENIO', look('short_crop', '#2E2119', 'stubble_light', 'confident_neutral')),
  player(106, 'olech', '14', 'G. Olech', 'OLECH', look('thick_curly_fringe', '#6B3F24', 'none', 'big_smile')),
  player(107, 'pajor', '8', 'M. Pajor', 'PAJOR', look('receding_short_buzz', '#4A3222', 'goatee_mustache', 'slight_smile')),
  player(108, 'krzyszkowski', '68', 'M. Krzyszkowski', 'KRZYSZKOWSKI', look('messy_fluffy_top', '#2E1F16', 'full_beard', 'confident_neutral')),
  player(109, 'lukasiewicz', '7', 'I. Łukasiewicz', 'ŁUKASIEWICZ', look('short_side_slick', '#15100C', 'none', 'confident_neutral'), { skin: 'warm_tan' }),
  player(110, 'zinkow', '4', 'P. Zinkow', 'ZINKOW', look('side_part_swept', '#7A5636', 'short_beard', 'slight_smile')),
  player(111, 'domagala', '11', 'K. Domagała', 'DOMAGAŁA', look('receding_short_buzz', '#4E3A2A', 'stubble_very_light', 'slight_smile')),
]);

/** The two coaches by the halfway line: the first one with the reds, the second with the blues. */
export const BF_COACHES = Object.freeze({
  red: Object.freeze({
    display: 'Rafał Kurlit',
    surname: 'KURLIT',
    num: '',
    skin: 'light_nougat',
    skinHex: '#EBBB90',
    browHex: '#4E3522',
    browStyle: 'straight',
    ...look('short_textured_crop', '#6B4A2E', 'short_beard', 'slight_smile', '#5A3C25'),
  }),
  blue: Object.freeze({
    display: 'Radosław Wójcik',
    surname: 'WÓJCIK',
    num: '',
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    browHex: '#2C1C12',
    browStyle: 'normal',
    ...look('side_part_swept', '#2C1C12', 'stubble_light', 'slight_smile'),
  }),
});

/**
 * The team's staff (faces from their photos): each walks out with one side and is that side's guide behind the
 * goal (scene/blindFootballFx.js). role: the caption in the walk out.
 */
export const BF_STAFF = Object.freeze({
  red: Object.freeze({
    display: 'Marek Żychowski',
    surname: 'ŻYCHOWSKI',
    role: 'physio',
    num: '',
    skin: 'light_nougat',
    skinHex: '#F0BD94',
    browHex: '#5A3520',
    browStyle: 'normal',
    ...look('curly_top_fade', '#6E4024', 'short_beard', 'big_smile', '#7A4628'),
  }),
  blue: Object.freeze({
    display: 'Dominik Jurasiński',
    surname: 'JURASIŃSKI',
    role: 'gkcoach',
    num: '',
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    browHex: '#2A1B11',
    browStyle: 'normal',
    ...look('short_quiff', '#2E1E13', 'none', 'big_smile'),
  }),
});

/**
 * The draft's line-ups (two arrays of six, the engine's slots): a keeper and four outfield players a side on
 * the slots that take the field (BLIND.SLOTS), the ninth outfield player left over. random: shuffled.
 */
export function pickBfSquads(slots, random = false) {
  const shuffle = (list) => {
    const copy = list.slice();
    for (let i = copy.length - 1; random && i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const keepers = shuffle(BF_PLAYERS.filter((p) => p.isGK));
  const field = shuffle(BF_PLAYERS.filter((p) => !p.isGK));
  const side = (keeper) => {
    const six = Array(6).fill(null);
    for (const slot of slots) six[slot] = slot === 0 ? keeper : field.shift();
    return six;
  };
  return { red: side(keepers[0]), blue: side(keepers[1]) };
}

/** Is this a BLIND FUTBOL line-up (its own shirts, coaches and draft)? */
export const isBfSquad = (squad) => (squad || []).some((p) => p?.bf);
