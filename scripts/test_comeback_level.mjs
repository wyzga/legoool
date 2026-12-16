// POWROTY NA REYMONTA: POZIOM MECZU, the picker's own level for the whole matches (1932, 1979, CAŁY MECZ after a won
// comeback), kept between visits (game/comebackMode.js readMatchLevel / writeMatchLevel, ui/comebackHud.js, main.js).
// node scripts/test_comeback_level.mjs
import { readFileSync } from 'node:fs';

let failed = 0;
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// a storage that can be switched to refuse (private mode)
const store = new Map();
let refuse = false;
globalThis.localStorage = {
  getItem: (k) => {
    if (refuse) throw new Error('denied');
    return store.has(k) ? store.get(k) : null;
  },
  setItem: (k, v) => {
    if (refuse) throw new Error('denied');
    store.set(k, String(v));
  },
  removeItem: (k) => store.delete(k),
};

const { MATCH_LEVELS, MATCH_LEVEL_KEY, normMatchLevel, readMatchLevel, writeMatchLevel, COMEBACK_TUNING: T } = await import('../src/game/comebackMode.js');

// ---- the store
ok(MATCH_LEVELS.join() === 'easy,normal,hard', 'three levels, the same keys as the friendly match (draftScreen DIFFICULTIES)');
ok(MATCH_LEVEL_KEY === 'hwg-comeback-level' && MATCH_LEVEL_KEY !== T?.STORAGE_KEY, 'its own storage key, apart from the comebacks record');
ok(readMatchLevel() === 'normal', 'nothing stored yet: Normalny');
ok(writeMatchLevel('hard') === 'hard' && store.get(MATCH_LEVEL_KEY) === 'hard', 'Trudny is written');
ok(readMatchLevel() === 'hard', '... and read back (the next visit)');
writeMatchLevel('easy');
ok(readMatchLevel() === 'easy', 'Łatwy is kept too');
ok(writeMatchLevel('insane') === 'normal' && readMatchLevel() === 'normal', 'an unknown level: Normalny');
store.set(MATCH_LEVEL_KEY, 'garbage');
ok(readMatchLevel() === 'normal', 'garbage in the store: Normalny');
ok(normMatchLevel(undefined) === 'normal' && normMatchLevel('hard') === 'hard', 'normMatchLevel');
refuse = true;
ok(writeMatchLevel('hard') === 'hard', 'private mode: the write does not throw');
ok(readMatchLevel() === 'hard', '... and the choice holds for this visit');
refuse = false;

// ---- the picker (comebackHud.js)
const hud = src('ui/comebackHud.js');
ok(/data-cb-level="\$\{k\}"/.test(hud) && hud.includes('MATCH_LEVELS.map'), 'three level buttons in the picker header');
ok(hud.includes("t('Poziom meczu')"), 'labelled "Poziom meczu"');
ok(/aria-pressed/.test(hud) && hud.includes("b.setAttribute('aria-pressed'"), 'the chosen one is pressed (aria-pressed)');
ok(/closest\('\[data-cb-level\]'\)[\s\S]{0,80}setMatchLevel/.test(hud), 'a click sets it');
ok(/code === 'KeyL'[\s\S]{0,80}cycleMatchLevel/.test(hud), 'L cycles it (Shift+L back)');
ok(/nav\.altX\) this\.cycleMatchLevel/.test(hud), 'the pad: X / Square cycles it');
ok(hud.includes("this.matchLevel = writeMatchLevel(level)"), 'every change is written to the store');
ok(/showPicker[\s\S]*this\.matchLevel = readMatchLevel\(\)/.test(hud), 'the picker reads it again when it opens');
ok(hud.includes("keyCap('L')} ${escapeHtml(t('poziom meczu'))}") && hud.includes("padGlyph('x', ps)} ${escapeHtml(t('poziom meczu'))}"), 'the foot hints name the key and the button');
ok(/closest\?\.\('\[data-cb-level\]'\) && \(code === 'Enter'/.test(hud), "a focused level button keeps its own Enter / Space (not the row's START)");

// cycleMatchLevel, without the DOM: the same arithmetic
const cycle = (from, step) => {
  const i = MATCH_LEVELS.indexOf(from);
  const n = MATCH_LEVELS.length;
  return MATCH_LEVELS[(((i < 0 ? 1 : i) + step) % n + n) % n];
};
ok(cycle('easy', 1) === 'normal' && cycle('normal', 1) === 'hard' && cycle('hard', 1) === 'easy', 'L: easy > normal > hard > easy');
ok(cycle('easy', -1) === 'hard' && cycle('hard', -1) === 'normal', 'Shift+L: back');
ok(hud.includes('MATCH_LEVELS[(((i < 0 ? 1 : i) + step) % n + n) % n]'), '(the HUD uses that arithmetic)');

// ---- the match (main.js startComebackMatch)
const main = src('main.js');
const start = main.slice(main.indexOf('const startComebackMatch'), main.indexOf('const startComeback = '));
ok(start.length > 200, 'startComebackMatch found');
ok(/difficulty: comebackHud\?\.matchLevel \|\| readMatchLevel\(\)/.test(start), 'the whole match plays at the picker level');
ok(!/difficulty: menu\.difficulty/.test(start), "not the friendly match's (unsaved) level any more");
ok(/import \{[^}]*readMatchLevel[^}]*\} from '\.\/game\/comebackMode\.js'/.test(main), 'main.js imports readMatchLevel');

// ---- the actions keep their fixed level
const mode = src('game/comebackMode.js');
ok(/difficulty: sc\.difficulty|difficulty: scenario\.difficulty|difficulty:/.test(mode), 'the comeback actions keep their own scenario level');

// ---- EN
const en = src('i18n/en/menus.js');
ok(en.includes("'Poziom meczu': 'Match level'") && en.includes("'poziom meczu': 'match level'"), 'EN: Match level');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
