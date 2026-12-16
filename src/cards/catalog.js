// WISŁA CARDS in the game (the OSIĄGNIĘCIA tile): the cards a player earns by scoring, and what earns each one.
//
// The card faces are the Wisła Cards set (public/assets/wislacards; the pack, reverse and stadium copied from the
// wislacards repo's app/public/assets) with one change: no stat tiles in the bottom-left corner. The faces are
// rendered from the set's own card pages by scripts/build_wisla_cards.mjs. The printed "x/29" stays, so the slots keep
// the set's own numbers. Ervin Omić (18/29) is not
// in the game's squad, so his card is left out. Of the rare cards only the ones a match can earn are here:
//   base     a goal by that man for our side (any mode but TRENING); a keeper's only by the SMOCZYCA header
//   golden   G2 Duda against Medaliki (Raków), G3 Carbó against Pasiaki (Cracovia), G4 Uryga against Wojskowi
//            Wrocław (Śląsk): the goals on the real cards, so the right rival is the condition (Twierdza or a
//            POWRÓT NA REYMONTA)
//   silver   S1 Kazimierz Kmiecik: a goal by the LEGENDA (his atomic strike or his RAJD LEGENDY)
//            S2 Henryk Reyman: a goal by Reyman himself (the 1932 match of POWROTY NA REYMONTA, comebackMode.js)
//            S8 Jakub Błaszczykowski: a goal by the shooter turned into Kuba (scene/legendLook.js, star 'kuba'); his card
//            is S8 of the set's Legends (wislacards card/tools/render.mjs)
import { t } from '../i18n.js';

// prettier-ignore
const BASE = [
  // [card id (asset name), game roster slug, set number, first, last, position]
  ['marcel-lubik', 'lubik', 1, 'Marcel', 'Łubik', 'gk'],
  ['patryk-letkiewicz', 'letkiewicz', 2, 'Patryk', 'Letkiewicz', 'gk'],
  ['jakub-stepak', 'stepak', 3, 'Jakub', 'Stępak', 'gk'],
  ['bartosz-neugebauer', 'neugebauer', 4, 'Bartosz', 'Neugebauer', 'gk'],
  ['julian-lelieveld', 'lelieveld', 5, 'Julian', 'Lelieveld', 'def'],
  ['rafal-mikulec', 'mikulec', 6, 'Rafał', 'Mikulec', 'def'],
  ['alan-uryga', 'uryga', 7, 'Alan', 'Uryga', 'def'],
  ['maxence-maisonneuve', 'maisonneuve', 8, 'Maxence', 'Maisonneuve', 'def'],
  ['bartosz-jaroch', 'jaroch', 9, 'Bartosz', 'Jaroch', 'def'],
  ['darijo-grujcic', 'grujcic', 10, 'Darijo', 'Grujčić', 'def'],
  ['raoul-giger', 'giger', 11, 'Raoul', 'Giger', 'def'],
  ['jakub-krzyzanowski', 'krzyzanowski', 12, 'Jakub', 'Krzyżanowski', 'def'],
  ['wiktor-biedrzycki', 'biedrzycki', 13, 'Wiktor', 'Biedrzycki', 'def'],
  ['julius-ertlthaler', 'ertlthaler', 14, 'Julius', 'Ertlthaler', 'mid'],
  ['marc-carbo', 'carbo', 15, 'Marc', 'Carbó', 'mid'],
  ['james-igbekeme', 'igbekeme', 16, 'James', 'Igbekeme', 'mid'],
  ['marko-bozic', 'bozic', 17, 'Marko', 'Božić', 'mid'],
  ['victor-meseguer', 'meseguer', 19, 'Victor', 'Meseguer', 'mid'],
  ['karol-tokarczyk', 'tokarczyk', 20, 'Karol', 'Tokarczyk', 'mid'],
  ['maksym-tsymbaliuk', 'cymbaluk', 21, 'Maksym', 'Tsymbaliuk', 'mid'],
  ['oliwier-plawinski', 'plawinski', 22, 'Oliwier', 'Pławiński', 'mid'],
  ['kacper-duda', 'duda', 23, 'Kacper', 'Duda', 'mid'],
  ['mariusz-kutwa', 'kutwa', 24, 'Mariusz', 'Kutwa', 'def'],
  ['maciej-kuziemka', 'kuziemka', 25, 'Maciej', 'Kuziemka', 'mid'],
  ['angel-rodado', 'rodado', 26, 'Ángel', 'Rodado', 'fwd'],
  ['frederico-duarte', 'duarte', 27, 'Frederico', 'Duarte', 'fwd'],
  ['jeremy-guillemenot', 'guillemenot', 28, 'Jeremy', 'Guillemenot', 'fwd'],
  ['thody-elie-youan', 'youan', 29, 'Thody Élie', 'Youan', 'fwd'],
];

// the rival names as the game calls them (src/fortress/clubs.js ids)
const CLUB_NAME = { medaliki: 'Medaliki', pasiaki: 'Pasiaki', krasnale: 'Wojskowi Wrocław' };

/** Every card of the collection, in the order the album shows them. */
export const CARDS = Object.freeze([
  ...BASE.map(([id, slug, no, first, last, pos]) =>
    Object.freeze({ id, slug, no: String(no), first, last, pos, rarity: 'base', club: null })
  ),
  Object.freeze({ id: 'golden-kacper-duda', slug: 'duda', no: 'G2', first: 'Kacper', last: 'Duda', pos: 'mid', rarity: 'golden', club: 'medaliki' }),
  Object.freeze({ id: 'golden-marc-carbo', slug: 'carbo', no: 'G3', first: 'Marc', last: 'Carbó', pos: 'mid', rarity: 'golden', club: 'pasiaki' }),
  Object.freeze({ id: 'golden-alan-uryga', slug: 'uryga', no: 'G4', first: 'Alan', last: 'Uryga', pos: 'def', rarity: 'golden', club: 'krasnale' }),
  Object.freeze({ id: 'silver-kazimierz-kmiecik', slug: null, no: 'S1', first: 'Kazimierz', last: 'Kmiecik', pos: 'fwd', rarity: 'silver', club: null, legend: true }),
  Object.freeze({ id: 'silver-henryk-reyman', slug: 'w32-reyman', no: 'S2', first: 'Henryk', last: 'Reyman', pos: 'fwd', rarity: 'silver', club: null }),
  Object.freeze({ id: 'silver-jakub-blaszczykowski', slug: null, no: 'S8', first: 'Jakub', last: 'Błaszczykowski', pos: 'mid', rarity: 'silver', club: null, star: 'kuba' }),
]);

export const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));

/** What earns the card, for its empty slot in the album (the name stands above it). */
export function cardRule(card) {
  if (card.star === 'kuba') return t('Gol Kuby Błaszczykowskiego');
  if (card.id === 'silver-henryk-reyman') return t('Gol Reymanem w meczu z 1932');
  if (card.rarity === 'silver') return t('Gol LEGENDY: strzał albo rajd');
  if (card.rarity === 'golden') return t('Gol z rywalem: {club}', { club: CLUB_NAME[card.club] || card.club });
  if (card.pos === 'gk') return t('Gol głową po SMOCZYCY');
  return t('Strzel nim gola');
}

/** The rarity's name, for the toast and the screen reader. */
export function rarityName(card) {
  if (card.rarity === 'golden') return t('Karta Golden');
  if (card.rarity === 'silver') return t('Karta Silver · Legenda Wisły');
  return t('Karta zawodnika');
}

/**
 * The cards a goal earns (owned or not: the caller drops what the player already has).
 *   goal   the engine's goal record: { team, isOwnGoal, player } (player: roster entry, or the LEGENDA's look
 *          with legend: true while Kmiecik scored)
 *   ctx    { teams: our side(s), clubId: the rival club or null, smoczyca: the goal is SMOCZYCA's header }
 */
export function cardsForGoal(goal, ctx = {}) {
  if (!goal || goal.isOwnGoal || goal.shootout) return [];
  const teams = ctx.teams || ['red'];
  if (!teams.includes(goal.team)) return [];
  const p = goal.player || null;
  // the shooter had become Kuba Błaszczykowski: the goal is his (not the man he was)
  if (p?.star === 'kuba') return [CARD_BY_ID.get('silver-jakub-blaszczykowski')];
  // the shooter had become Kmiecik: the goal is the legend's (not the man he was)
  if (p?.legend) return [CARD_BY_ID.get('silver-kazimierz-kmiecik')];
  const out = [];
  const slug = String(p?.slug || '').toLowerCase();
  if (!slug) return out;
  // (the silver cards of real men: Reyman's goal in 1932 is his card, whoever the rival)
  for (const card of CARDS) {
    if (card.slug !== slug) continue;
    if (card.rarity === 'base') {
      // a keeper's card: only his SMOCZYCA header (the dragon clears the pitch, he heads it into the empty net)
      if (card.pos === 'gk' && !ctx.smoczyca) continue;
      out.push(card);
    } else if (card.rarity === 'golden' && ctx.clubId && ctx.clubId === card.club) {
      out.push(card);
    } else if (card.rarity === 'silver') {
      out.push(card);
    }
  }
  return out;
}
