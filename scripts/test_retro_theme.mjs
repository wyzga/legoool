// MECZE Z KRONIKI: the whole interface in the look of the day (ui/retroTheme.js: the game's CSS rewritten for the
// era; retroHud.css: the hand-tuned pieces; scene/playerMesh.js and scene/playCues.js: the canvas-drawn tags), and
// the 1932 replay's film frames no longer read as slow frames by the post FX speed watch (scene/postfx.js).
// node scripts/test_retro_theme.mjs
import { readFileSync } from 'node:fs';
import {
  RETRO_THEME,
  parseColor,
  formatColor,
  eraColor,
  remapColors,
  splitSelectors,
  scopeSelector,
  subjectClasses,
  eraDeclaration,
  buildEraCss,
  eraClass,
} from '../src/ui/retroTheme.js';

let failed = 0;
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const rgb = (s) => {
  const c = parseColor(s);
  return c ? [c.r, c.g, c.b].map(Math.round) : null;
};
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hue = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b); // (chroma)

// ---- colours
ok(JSON.stringify(rgb('#fff')) === '[255,255,255]' && JSON.stringify(rgb('#c8102e')) === '[200,16,46]', 'parse: hex 3 / 6');
ok(parseColor('#0a1f44cc')?.a.toFixed(2) === '0.80' && parseColor('#0a1f')?.a.toFixed(2) === '1.00', 'parse: hex 8 / 4 (alpha)');
ok(JSON.stringify(rgb('rgba(10, 31, 68, 0.92)')) === '[10,31,68]' && parseColor('rgba(10, 31, 68, 0.92)').a === 0.92, 'parse: rgba()');
ok(parseColor('rgb(10 31 68 / 50%)')?.a === 0.5, 'parse: rgb() with spaces and a slash');
ok(parseColor('white')?.r === 255 && parseColor('black')?.g === 0, 'parse: white / black');
ok(parseColor('var(--x)') === null && parseColor('transparent') === null && parseColor('#12') === null, 'not colours: var(), transparent, bad hex');
ok(formatColor({ r: 1.4, g: 300, b: -2, a: 1 }) === 'rgb(1, 255, 0)' && formatColor({ r: 0, g: 0, b: 0, a: 0.5 }) === 'rgba(0, 0, 0, 0.5)', 'format: clamped, alpha kept');

const navy = parseColor('rgba(10, 31, 68, 0.92)');
const red = parseColor('#c8102e');
const blue = parseColor('#2563d9');
const white = parseColor('#ffffff');
for (const era of [1932, 1979]) {
  const n = eraColor(era, navy);
  ok(n.a === 0.92, `${era}: alpha kept`);
  ok(n.b <= n.r + 12 && Math.abs(n.r - n.b) < 24, `${era}: the navy panels lose their blue (${formatColor(n)})`);
  const r = eraColor(era, red);
  ok(r.r > r.g + 50 && r.r > r.b + 50, `${era}: Wisła's red stays red (${formatColor(r)})`);
  const b = eraColor(era, blue);
  ok(b.b >= b.r, `${era}: the blue side keeps a hint of blue (${formatColor(b)})`);
}
const w32 = eraColor(1932, white);
ok(w32.r > w32.b + 25 && lum([w32.r, w32.g, w32.b]) > 220, `1932: white is the intertitle's cream (${formatColor(w32)})`);
const n32 = eraColor(1932, navy);
ok(n32.r > n32.b, `1932: dark is warm, not blue (${formatColor(n32)})`);
const r32 = eraColor(1932, red);
const r79 = eraColor(1979, red);
ok(hue([r32.r, r32.g, r32.b]) < hue([200, 16, 46]) && hue([r79.r, r79.g, r79.b]) < hue([200, 16, 46]), 'both eras: colours paler than today');
ok(hue([r32.r, r32.g, r32.b]) < hue([r79.r, r79.g, r79.b]), '1932 paler than 1979 (sepia film vs colour TV)');
ok(eraColor(null, red) === red && eraColor(2026, red) === red, 'no era: unchanged');

ok(remapColors(1932, '0 0 0 1px #fff, inset 0 2px rgba(0,0,0,.4)') === '0 0 0 1px rgb(242, 232, 206), inset 0 2px rgba(21, 14, 8, 0.4)', 'every colour in a shadow list');
ok(remapColors(1932, 'url(#fff) no-repeat, linear-gradient(90deg, #fff 0, #000 1px)').startsWith('url(#fff)'), 'url() left alone');
ok(remapColors(1979, 'linear-gradient(90deg, #ffd400 0 50%, #e4002b 50% 100%)').includes('50%') && !remapColors(1979, 'linear-gradient(90deg, #ffd400 0 50%, #e4002b 50% 100%)').includes('#'), 'gradient stops mapped, positions kept');

// ---- selectors
ok(JSON.stringify(splitSelectors('.a, .b:is(.c, .d), [x="1,2"]')) === '[".a",".b:is(.c, .d)","[x=\\"1,2\\"]"]', 'split a selector list (not inside brackets)');
ok(scopeSelector('.a .b', 'film-on') === 'body.film-on .a .b', 'scope: a plain selector');
ok(scopeSelector(':root', 'film-on') === 'body.film-on' && scopeSelector('html', 'crt-on') === 'body.crt-on', 'scope: :root / html -> the body');
ok(scopeSelector('body.has-pad .a', 'film-on') === 'body.film-on.has-pad .a' && scopeSelector('body', 'film-on') === 'body.film-on', 'scope: body joined');
ok(scopeSelector('html.is-touch .a > .b', 'film-on') === 'html.is-touch body.film-on .a > .b', 'scope: html class kept above the body');
ok(scopeSelector('*', 'film-on') === 'body.film-on *' && scopeSelector('canvas', 'film-on') === 'body.film-on canvas', 'scope: * and tags');
ok(scopeSelector('&:hover', 'film-on') === null, 'scope: a nested "&" rule left out');
ok(JSON.stringify(subjectClasses('.a > .b.c:hover::after')) === '["b","c"]' && JSON.stringify(subjectClasses('.x :is(.y)')) === '[]', 'the subject compound classes');

// ---- declarations
ok(eraDeclaration(1932, '--font', "'Archivo', sans-serif") === RETRO_THEME.FONT[1932], '1932: the --font token is the serif');
ok(eraDeclaration(1979, '--font', "'Archivo', sans-serif") === null, "1979: the game's own type stays");
ok(eraDeclaration(1932, 'font-family', "'Archivo', 'Arial Narrow'") === RETRO_THEME.FONT[1932] && eraDeclaration(1932, 'font-family', 'Georgia') === null, '1932: a literal Archivo is the serif too (nothing else)');
ok(eraDeclaration(1979, 'font-style', 'italic') === 'normal' && eraDeclaration(1932, 'font-style', 'oblique 10deg') === 'normal' && eraDeclaration(1932, 'font-style', 'normal') === null, 'no italics in either era');
ok(eraDeclaration(1932, 'background-color', '#0a1f44') !== null && eraDeclaration(1932, 'border-top-color', '#fff') !== null && eraDeclaration(1932, 'box-shadow', '0 0 2px #000') !== null, 'colour properties mapped (longhands too)');
ok(eraDeclaration(1932, 'width', '#fff') === null && eraDeclaration(1932, 'background-color', 'transparent') === null, 'not colour properties / no colour: untouched');
ok(eraDeclaration(1932, '--club', '#2a4fb0') !== null && eraDeclaration(1932, '--gap', '12px') === null, 'custom properties: colours only');
ok(eraClass(1932) === 'film-on' && eraClass(1979) === 'crt-on' && eraClass(2026) === null, 'era classes');

// ---- the sheet
const rules = [
  { type: 'style', selectorText: ':root', decls: [['--ink', '#0a1f44', false], ['--font', "'Archivo'", false]] },
  { type: 'style', selectorText: '.btn, .x .btn:hover, .other', decls: [['background-color', '#0a1f44', false], ['box-shadow', '0 0 4px #000', false], ['font-style', 'italic', false], ['width', '10px', false]] },
  { type: 'style', selectorText: '.imp', decls: [['color', '#fff', true]] },
  { type: 'style', selectorText: 'body.film-on .btn', decls: [['box-shadow', 'inset 0 0 0 1px #fff', false]] },
  { type: 'style', selectorText: 'body.crt-on .other', decls: [['background-color', '#000', false]] },
  { type: 'group', prelude: '@media (max-width: 760px)', rules: [{ type: 'style', selectorText: '.m', decls: [['color', '#c8102e', false]] }] },
  { type: 'group', prelude: '@media (min-width: 9000px)', rules: [{ type: 'style', selectorText: '.n', decls: [['gap', '2px', false]] }] },
];
const css32 = buildEraCss(1932, rules);
ok(css32.includes('body.film-on{--ink:') && css32.includes(`--font:${RETRO_THEME.FONT[1932]}`), 'tokens on the body');
ok(/body\.film-on \.btn,body\.film-on \.x \.btn:hover\{background-color:rgb\([^)]*\);font-style:normal;\}/.test(css32), 'the hand-tuned box-shadow on .btn: left out of its generated rules (background kept)');
ok(/body\.film-on \.other\{background-color:[^}]*box-shadow:[^}]*font-style:normal;\}/.test(css32), '.other gets all three (its 1979 tuning is not 1932\'s)');
ok(!/[{;]width:/.test(css32), 'no layout property ever');
ok(css32.includes('body.film-on .imp{color:rgb(242, 232, 206) !important;}'), '!important kept');
ok(css32.includes('@media (max-width: 760px){body.film-on .m{color:'), '@media kept around its rules');
ok(!css32.includes('9000px'), 'a group with nothing to change: left out');
ok(!css32.includes('body.film-on body.film-on') && !css32.includes('inset 0 0 0 1px'), 'the hand-tuned rules are not rewritten');
ok(buildEraCss(1979, rules).includes('body.crt-on .btn') && !buildEraCss(1979, rules).includes('body.crt-on .other{background-color'), '1979: its own tuning respected (.other background)');
ok(buildEraCss(2026, rules) === '', 'no era: no sheet');

// ---- the page
const theme = src('ui/retroTheme.js');
ok(/MutationObserver[\s\S]*attributeFilter: \['class'\]/.test(theme), 'follows the era classes on <body>');
ok(theme.includes('doc.head.insertBefore(style, doc.head.firstChild)'), 'the sheet first in <head>: hand-tuned rules win a tie');
ok(/headObs[\s\S]*STYLE[\s\S]*LINK/.test(theme), 'rebuilt when a stylesheet arrives while an era is on');
ok(/if \(!era\) \{\s*if \(style\) style\.textContent = '';/.test(theme), 'an era off: the sheet is emptied');
ok(theme.includes("ownerNode?.id === RETRO_THEME.STYLE_ID"), 'its own sheet never read back');
const main = src('main.js');
ok(/import \{ installRetroTheme \} from '\.\/ui\/retroTheme\.js'/.test(main) && /\n\s+installRetroTheme\(\);/.test(main), 'main.js installs it once');

// ---- hand-tuned pieces
const hud = src('ui/retroHud.css');
ok(/body\.film-on \.hud-minimap-canvas \{\s*filter: sepia/.test(hud) && /body\.crt-on \.hud-minimap-canvas \{\s*filter: saturate/.test(hud), 'the canvas minimap toned for each era');
ok(/body\.film-on \.hud-tool-btn,[\s\S]{0,200}box-shadow:\s*inset 0 0 0 1px/.test(hud), '1932: the intertitle double frame on the panels');
ok(/body\.film-on \.tc-btn \{[^}]*text-transform: none/.test(hud), '1932: touch buttons in printed lower case (they fit the circles)');
ok(/body\.film-on \.spk-label \{[^}]*text-transform: none/.test(hud), '1932: the set-piece labels fit beside their gauges');
ok(/body\.film-on \.modal-btn\.replay-toggle \.replay-toggle-label \{[^}]*text-overflow: ellipsis/.test(hud), '1932: the pause toggles stay on one line');
ok(!/body\.film-on \.modal-btn \{/.test(hud), "(no fixed pause button size: the phone's own stays)");
ok(/body\.film-on \.pc-card/.test(hud), '1932: the foul hint shows a notebook page, not a card');

// ---- canvas tags
const mesh = src('scene/playerMesh.js');
ok(/const era = currentEra\(\);\s*if \(era\) \{\s*drawRetroNametag/.test(mesh), 'name tags: the era look when an era is on');
ok(/RETRO_NAMETAG = Object\.freeze\(\{\s*1932: \{ paper: '#efe4c8', ink: '#2a1d10', font: '700 25px Georgia/.test(mesh), '1932: cream card, sepia ink, Georgia');
ok(/1979: \{ box: [^}]*amber: '#ffc845', font: '700 24px Consolas/.test(mesh), '1979: dark box, amber number, the caption mono');
const cues = src('scene/playCues.js');
ok(/const era = currentEra\(\);\s*if \(era !== this\._era\) this\.setEra\(era\);/.test(cues), 'badges redrawn when the era changes (and back)');
ok(/if \(era === 1932\) \{[\s\S]{0,200}notebook/.test(cues), '1932: OD TYŁU! with the notebook, not a yellow card');
const cuesHud = src('ui/playCuesHud.js');
ok(/cards \? \(risk\.booked \? t\('= druga żółta'\) : t\('= kartka'\)\) : risk\.booked \? t\('= wykluczenie'\) : t\('= upomnienie'\)/.test(cuesHud), "1932: '= upomnienie' / '= wykluczenie'");
const en = src('i18n/en/supers.js');
ok(en.includes("'= upomnienie': '= caution'") && en.includes("'= wykluczenie': '= sent off'"), 'EN');

// ---- 1932 replay frames vs the post FX speed watch
const world = src('scene/world.js');
const postfx = src('scene/postfx.js');
ok(/syncState\(matchState, dt = 0\.016, perfDt = null\)/.test(world) && /this\.postfx\.perfDt = Number\.isFinite\(perfDt\) \? perfDt : null;/.test(world), 'world.syncState takes the real frame time apart from the scene step');
ok(/const perfStep = Number\.isFinite\(this\.perfDt\) \? clamp\(this\.perfDt, 1 \/ 240, 0\.1\) : step;\s*this\.perfDt = null;\s*if \(step > 0\) this\._watchPerf\(perfStep\);/.test(postfx), 'the speed watch measures the real frame, not the film step');
ok(/const filmStep = Boolean\(replayView && replay\.filmStepDt > 0\);\s*world\.syncState\(replayView \|\| varView \|\| state, filmStep \? replay\.filmStepDt : dt, filmStep \? dt : null\);/.test(main), 'main.js: a film frame steps the scene by its 1/16 s, the watch gets dt');

// ---- 1932: the goal replay in black and white (live play keeps the faded colour)
const film = src('ui/oldFilm.css');
ok(/body\.film-on\.replay-on #canvas-container > canvas \{\s*filter: grayscale\(1\)/.test(film), '1932 replay: grayscale(1) while body.replay-on');
ok(/body\.film-on #canvas-container > canvas \{\s*filter: grayscale\(0\.38\)/.test(film), '1932 live play: still the faded colour');
const rp = src('game/replay.js');
ok(/hide\(\) \{[\s\S]{0,80}classList\.remove\('replay-on'\)/.test(rp) && rp.includes("document.body.classList.add('replay-on')"), 'replay-on comes and goes with the replay');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
