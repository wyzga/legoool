// MIEJSCA: what a visitor's fan can look like (the maker's options) and the checks on a look that comes from outside:
// storage, or a link (fanLink.js). Plain data, no three.js.
//
// The links carry the options as their places on these lists: new ones only at the END of a list, none taken out.

export const OPTIONS = Object.freeze({
  sex: [
    { id: 'f', label: 'Kobieta' },
    { id: 'm', label: 'Mężczyzna' },
  ],
  size: [
    { id: 'adult', label: 'Dorosły' },
    { id: 'kid', label: 'Dziecko' },
  ],
  skin: ['#FBE3CC', '#F6D0AE', '#E7B78C', '#CF9A6B', '#A9744A', '#7A4E30', '#523322'],
  // (which of them are on offer for whom: HAIR_FOR)
  hair: [
    { id: 'short_crop', label: 'Krótkie' },
    { id: 'receding_short_buzz', label: 'Jeżyk' },
    { id: 'short_quiff', label: 'Z czubem' },
    { id: 'side_part_swept', label: 'Z przedziałkiem' },
    { id: 'fringe_straight', label: 'Z grzywką' },
    { id: 'curly_top_fade', label: 'Kręcone' },
    { id: 'seventies', label: 'Do ramion' },
    { id: 'long', label: 'Długie proste' },
    { id: 'long_fringe', label: 'Długie z grzywką' },
    { id: 'wavy', label: 'Długie falowane' },
    { id: 'curls', label: 'Długie loki' },
    { id: 'bob', label: 'Bob' },
    { id: 'bob_fringe', label: 'Bob z grzywką' },
    { id: 'pixie', label: 'Pixie' },
    { id: 'pony', label: 'Kucyk' },
    { id: 'pony_high', label: 'Wysoki kucyk' },
    { id: 'pigtails', label: 'Dwa kucyki' },
    { id: 'braid', label: 'Warkocz' },
    { id: 'braids', label: 'Dwa warkocze' },
    { id: 'bun', label: 'Kok' },
    { id: 'space_buns', label: 'Dwa koczki' },
    { id: 'high_top_afro', label: 'Afro' },
    { id: 'bald', label: 'Bez włosów' },
    { id: 'slick_back', label: 'Zaczesane do tyłu' },
    { id: 'curtains', label: 'Na dwie strony' },
    { id: 'spiky', label: 'Postawione na żel' },
    { id: 'flat_top', label: 'Płaska góra' },
    { id: 'mohawk', label: 'Irokez' },
    { id: 'man_bun', label: 'Kok i wygolone boki' },
    { id: 'mullet', label: 'Plereza' },
    { id: 'dreads', label: 'Dredy' },
    { id: 'cornrows', label: 'Warkoczyki' },
    { id: 'wreath', label: 'Łysina z wiankiem' },
  ],
  hairHex: ['#17120F', '#3B2417', '#6B452A', '#7E2F1B', '#A8743C', '#DDB464', '#F0E2BE', '#B4491F', '#8D9198', '#E9EAEC', '#C8102E', '#2458D6', '#E56AA6'],
  beard: [
    { id: 'none', label: 'Brak' },
    { id: 'stubble_light', label: 'Zarost' },
    { id: 'mustache_light', label: 'Wąsy' },
    { id: 'goatee_mustache', label: 'Bródka' },
    { id: 'full_beard', label: 'Broda' },
  ],
  expr: [
    { id: 'smile', label: 'Uśmiech' },
    { id: 'cheer', label: 'Radość' },
    { id: 'shout', label: 'Doping' },
    { id: 'neutral', label: 'Spokój' },
    { id: 'focused', label: 'Skupienie' },
    { id: 'wink', label: 'Oczko' },
  ],
  glasses: [
    { id: 'none', label: 'Brak' },
    { id: 'round', label: 'Okrągłe' },
    { id: 'square', label: 'Prostokątne' },
    { id: 'sun', label: 'Słoneczne' },
    { id: 'wire', label: 'Druciane' },
    { id: 'thick', label: 'Grube oprawki' },
    { id: 'cat', label: 'Kocie oko' },
    { id: 'aviator', label: 'Pilotki' },
    { id: 'sport', label: 'Sportowe' },
    { id: 'wisla', label: 'W barwach Wisły' },
    { id: 'star', label: 'Gwiazdy' },
    { id: 'heart', label: 'Serca' },
  ],
  head: [
    { id: 'none', label: 'Brak' },
    { id: 'cap', label: 'Z daszkiem' },
    { id: 'beanie', label: 'Zimowa' },
  ],
  headHex: ['#C8102E', '#0A4BC4', '#F1F5F9', '#1B2028'],
  outfit: [
    { id: 'red', label: 'Czerwona' },
    { id: 'blue', label: 'Niebieska' },
    { id: 'white', label: 'Biała' },
    { id: 'tee', label: 'Czarny T-shirt' },
    { id: 'hoodie', label: 'Bluza' },
    { id: 'jacket', label: 'Kurtka' },
    { id: 'wiernosc', label: 'Wierność' },
    { id: 'wiernosc_pies', label: 'T-shirt Wierność Pies' },
  ],
  legsHex: ['#2A4A73', '#335A8A', '#14161B', '#4A4F58', '#8A7352', '#F1F3F6'],
  scarf: [
    { id: 'none', label: 'Brak' },
    { id: 'neck', label: 'Na szyi' },
    { id: 'up', label: 'W górze' },
  ],
});

/** The hair on offer, in the order of the maker; the first one is the start. */
export const HAIR_FOR = Object.freeze({
  f: ['long', 'long_fringe', 'wavy', 'curls', 'bob', 'bob_fringe', 'pixie', 'pony', 'pony_high', 'pigtails', 'braid', 'braids', 'bun', 'space_buns', 'high_top_afro', 'bald'],
  m: [
    'short_crop', 'receding_short_buzz', 'short_quiff', 'side_part_swept', 'slick_back', 'fringe_straight', 'curtains', 'spiky', 'flat_top', 'mohawk', 'curly_top_fade',
    'high_top_afro', 'dreads', 'cornrows', 'mullet', 'seventies', 'long', 'pony', 'bun', 'man_bun', 'wreath', 'bald',
  ],
});

export const DEFAULT_LOOK = Object.freeze({
  sex: 'm', size: 'adult', skin: '#F6D0AE', hair: 'short_crop', hairHex: '#3B2417', beard: 'none', expr: 'smile', glasses: 'none',
  head: 'none', headHex: '#C8102E', outfit: 'red', legsHex: '#2A4A73', scarf: 'neck', name: '', num: '',
});

const LONG_HAIR = new Set(['seventies', 'long', 'pony', 'bun']);
const ids = (list) => list.map((o) => o.id ?? o);

/** A look read from storage: only values that are on offer, a short plain name and a number 0-99. */
export function cleanLook(raw) {
  const out = { ...DEFAULT_LOOK };
  for (const key of Object.keys(OPTIONS)) if (ids(OPTIONS[key]).includes(raw?.[key])) out[key] = raw[key];
  if (!HAIR_FOR[out.sex].includes(out.hair)) [out.hair] = HAIR_FOR[out.sex];
  if (out.sex === 'f') out.beard = 'none';
  out.name = cleanName(raw?.name);
  out.num = cleanNum(raw?.num);
  return out;
}
export const cleanName = (v) => String(v ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').slice(0, 14);
export const cleanNum = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 2);

export function randomLook(keep = {}) {
  const pick = (list, first = 0) => (Math.random() < first ? ids(list)[0] : ids(list)[Math.floor(Math.random() * list.length)]);
  const O = OPTIONS;
  const sex = keep.sex || pick(O.sex);
  const hair = pick(HAIR_FOR[sex]);
  return {
    sex, size: pick(O.size, 0.7), skin: O.skin[Math.floor(Math.random() * Math.random() * O.skin.length)], hair, hairHex: O.hairHex[Math.floor(Math.random() * (Math.random() < 0.85 ? 10 : O.hairHex.length))], // (dyed: now and then)
    beard: sex === 'f' || LONG_HAIR.has(hair) ? 'none' : pick(O.beard, 0.35), expr: pick(O.expr, 0.3), glasses: pick(O.glasses, 0.5),
    head: pick(O.head, 0.55), headHex: pick(O.headHex), outfit: pick(O.outfit, 0.25), legsHex: pick(O.legsHex), scarf: pick(O.scarf, 0.2),
    name: '', num: '', ...keep,
  };
}
