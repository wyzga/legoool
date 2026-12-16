// WISŁA CARDS (src/cards): what a goal earns, against the game's real roster, and the sealed packs / album store.
//   node scripts/test_cards.mjs
import { readFileSync, existsSync } from 'node:fs';

// the store keeps its state in localStorage
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { CARDS, CARD_BY_ID, cardsForGoal, cardRule } = await import('../src/cards/catalog.js');
const { cardProgress } = await import('../src/cards/cardProgress.js');

let checks = 0;
const ok = (cond, msg) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks++;
};
const ids = (list) => list.map((c) => c.id).sort().join(',');

const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const bySlug = new Map(roster.map((p) => [p.slug, p]));

// ---- the set: every man of the game's squad has his card and its pictures ----
ok(CARDS.length === 34, `34 cards (28 + G2-G4 + S1 + S2 + S8), got ${CARDS.length}`);
for (const p of roster) ok(CARDS.some((c) => c.rarity === 'base' && c.slug === p.slug), `a base card for ${p.slug}`);
for (const c of CARDS) {
  if (c.slug) ok(bySlug.has(c.slug) || c.slug.startsWith('w32-'), `${c.id}: roster slug ${c.slug}`); // (w32-: the 1932 six, comebackMode.js)
  if (c.rarity === 'base') ok((c.pos === 'gk') === Boolean(bySlug.get(c.slug)?.isGK), `${c.id}: keeper flag matches the roster`);
  for (const ext of ['webp', 'mask.webp', 'thumb.webp']) {
    ok(existsSync(new URL(`../public/assets/wislacards/cards/${c.id}.${ext}`, import.meta.url)), `${c.id}.${ext} is there`);
  }
  ok(cardRule(c).length > 5, `${c.id}: has a rule`);
}
for (const f of ['cards/reverse.webp', 'cards/reverse.mask.webp', 'pack/front.webp', 'pack/back.mask.webp', 'scene/stadium.webp']) {
  ok(existsSync(new URL(`../public/assets/wislacards/${f}`, import.meta.url)), `${f} is there`);
}

const goal = (slug, extra = {}) => ({ team: 'red', isOwnGoal: false, player: bySlug.get(slug), ...extra });

// ---- base cards ----
ok(ids(cardsForGoal(goal('rodado'))) === 'angel-rodado', 'Rodado scores: his card');
ok(ids(cardsForGoal(goal('cymbaluk'))) === 'maksym-tsymbaliuk', 'Cymbaluk (game) = Tsymbaliuk (card)');
ok(cardsForGoal(goal('rodado', { team: 'blue' })).length === 0, "the rival's goal earns nothing");
ok(cardsForGoal(goal('rodado', { team: 'blue' }), { teams: ['red', 'blue'] }).length === 1, 'MECZ WE DWÓCH: either side counts');
ok(cardsForGoal(goal('rodado', { team: 'blue' }), { teams: ['blue'] }).length === 1, 'online as the guest (blue)');
ok(cardsForGoal(goal('rodado', { isOwnGoal: true })).length === 0, 'an own goal earns nothing');
ok(cardsForGoal({ team: 'red', player: null }).length === 0, 'no scorer: nothing');

// ---- keepers: only the SMOCZYCA header ----
ok(cardsForGoal(goal('lubik')).length === 0, "a keeper's goal without SMOCZYCA: nothing");
ok(ids(cardsForGoal(goal('lubik'), { smoczyca: true })) === 'marcel-lubik', "Łubik's SMOCZYCA header: his card");
ok(ids(cardsForGoal(goal('neugebauer'), { smoczyca: true })) === 'bartosz-neugebauer', "Neugebauer's SMOCZYCA header: his card");

// ---- golden: the right man against the right rival ----
ok(ids(cardsForGoal(goal('duda'), { clubId: 'medaliki' })) === 'golden-kacper-duda,kacper-duda', 'Duda v Medaliki: base + G2');
ok(ids(cardsForGoal(goal('duda'), { clubId: 'pasiaki' })) === 'kacper-duda', 'Duda v Pasiaki: base only');
ok(ids(cardsForGoal(goal('carbo'), { clubId: 'pasiaki' })) === 'golden-marc-carbo,marc-carbo', 'Carbó v Pasiaki: base + G3');
ok(ids(cardsForGoal(goal('uryga'), { clubId: 'krasnale' })) === 'alan-uryga,golden-alan-uryga', 'Uryga v Wojskowi Wrocław: base + G4');
ok(ids(cardsForGoal(goal('uryga'), { clubId: 'wojskowi' })) === 'alan-uryga', 'Uryga v Wojskowi Warszawa: base only');
ok(ids(cardsForGoal(goal('uryga'))) === 'alan-uryga', 'Uryga in a friendly: base only');

// ---- silver: the LEGENDA (the shooter's data carries legend: true while he is Kmiecik) ----
const legend = { ...bySlug.get('duarte'), surname: 'KMIECIK', legend: true };
ok(ids(cardsForGoal({ team: 'red', player: legend })) === 'silver-kazimierz-kmiecik', "Kmiecik's goal: S1 (not the man he was)");
ok(ids(cardsForGoal({ team: 'red', player: { ...bySlug.get('duda'), legend: true } }, { clubId: 'medaliki' })) === 'silver-kazimierz-kmiecik', 'Kmiecik as Duda v Medaliki: S1 only');
// Kuba Błaszczykowski (star: 'kuba'): S8, never S1 or the man he was
const kuba = { ...bySlug.get('duda'), surname: 'BŁASZCZYKOWSKI', star: 'kuba', legend: false };
ok(ids(cardsForGoal({ team: 'red', player: kuba }, { clubId: 'medaliki' })) === 'silver-jakub-blaszczykowski', "Kuba's goal (as Duda v Medaliki): S8 only");
ok(ids(cardsForGoal({ team: 'blue', player: kuba })) === '', "Kuba for the other side: nothing");
// Henryk Reyman (the 1932 match, comebackMode.js WISLA_1932): S2 for his own goal, never S1 (he is legendary, not
// the Kmiecik look), nothing for the other side
const { WISLA_1932 } = await import('../src/game/comebackMode.js');
const rey = WISLA_1932.find((p) => p.slug === 'w32-reyman');
ok(ids(cardsForGoal({ team: 'red', player: rey }, { clubId: 'pasy32' })) === 'silver-henryk-reyman', "Reyman's goal in 1932: S2");
ok(ids(cardsForGoal({ team: 'red', player: WISLA_1932.find((p) => p.slug === 'w32-balcer') }, { clubId: 'pasy32' })) === '', 'Balcer in 1932: no card');
ok(ids(cardsForGoal({ team: 'blue', player: rey })) === '', 'Reyman for the other side: nothing');

// ---- the store: sealed packs, then the album; nothing twice ----
cardProgress.reset();
const tick = [];
cardProgress.onChange(() => tick.push(1));
ok(cardProgress.packCount === 0 && cardProgress.ownedCount === 0, 'a fresh device has nothing');
ok(ids(cardProgress.awardGoal(goal('duda'), { teams: ['red'], clubId: 'medaliki' })) === 'golden-kacper-duda,kacper-duda', 'two packs from one goal');
ok(cardProgress.packCount === 2 && tick.length === 1, 'two sealed packs, one change');
ok(cardProgress.awardGoal(goal('duda'), { teams: ['red'], clubId: 'medaliki' }).length === 0, 'the same goal again: nothing new');
ok(cardProgress.nextPack().id === 'kacper-duda', 'the oldest pack first');
cardProgress.collect('kacper-duda');
ok(cardProgress.isOwned('kacper-duda') && !cardProgress.isPacked('kacper-duda'), 'opened: in the album, the pack gone');
ok(cardProgress.awardGoal(goal('duda'), { teams: ['red'] }).length === 0, 'an owned card is not earned again');
ok(cardProgress.nextPack().id === 'golden-kacper-duda', 'then the Golden');
cardProgress.collect('golden-kacper-duda');
ok(cardProgress.packCount === 0 && cardProgress.ownedCount === 2, 'both in the album');

// it survives a reload (a new store from the same storage), and junk ids are dropped
const saved = JSON.parse(mem.get('hwg-cards-v1'));
ok(saved.owned.length === 2, 'saved');
mem.set('hwg-cards-v1', JSON.stringify({ owned: ['kacper-duda', 'ervin-omic', 42], packs: ['kacper-duda', 'angel-rodado'] }));
const fresh = await import(`../src/cards/cardProgress.js?again=${Date.now()}`);
ok(fresh.cardProgress.ownedCount === 1 && fresh.cardProgress.isOwned('kacper-duda'), 'reload: unknown ids dropped');
ok(fresh.cardProgress.packCount === 1 && fresh.cardProgress.nextPack().id === 'angel-rodado', 'reload: an owned card is no pack');
ok(CARD_BY_ID.get('silver-kazimierz-kmiecik').no === 'S1', 'S1 is Kmiecik');
ok(CARD_BY_ID.get('silver-jakub-blaszczykowski').no === 'S8', 'S8 is Błaszczykowski');
ok(CARD_BY_ID.get('silver-henryk-reyman').no === 'S2' && cardRule(CARD_BY_ID.get('silver-henryk-reyman')).includes('1932'), 'S2 is Reyman (a goal by him in 1932)');

console.log(`test_cards: ${checks} checks OK`);
