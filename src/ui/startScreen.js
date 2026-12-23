// StartScreen — the main menu, laid out like a console sports game's mode select:
//   left:   the brand, then the focused mode in big type (kicker, title, description, its info)
//   right:  a big live 3D Ángel Rodado in the Wisła red kit (src/ui/liveMinifig.js, 'hero' framing) in
//           front of Wisła-coloured graphics: red / white / blue shards, a turning white star, his number
//   bottom: a row of mode tiles (the focused one red); arrows / WSAD, mouse hover, pad d-pad move the focus
// Two levels of tiles (MENU_ITEMS `level`):
//   root:     GRA OFFLINE (opens the second level), GRA ONLINE (1v1 online hub),
//             OSIĄGNIĘCIA (gold, a crown: the Wisła Cards earned by goals -> src/cards/cardsScreen.js), and, apart
//             from the games: ZASADY (how a match goes, the Super Moce), STEROWANIE (keyboard and pad reference),
//             USTAWIENIA (sound, language, graphics, frame limit, phone as a pad, privacy)
//   offline:  WIŚLACKI MECZ (6v6 squad selection -> DraftScreen), TWIERDZA REYMONTA (17-match home ladder),
//             POWROTY NA REYMONTA, ROZWAŁKA, BLIND FUTBOL, TRENING; "Menu główne" (Esc, pad B) leads back
// The backdrop + hero live in a persistent layer (the minifig canvas survives re-renders); the menu markup is
// rebuilt by render(). No live minifigs (weak device, ?minifigs=off): his portrait photo stands in.
import './startScreen.css';
import { GAME_LOGO_URL, WISLA_CREST_URL, escapeHtml, icon, keyCap, padGlyph } from './playerHelpers.js';
import { CONTROL_TABS, renderControlsPanel } from './controlsReference.js';
import { getPadLayout, setPadLayout, setRealPadButton } from '../game/padLayout.js';
import { BIND_ACTIONS, codeLabel, kbCodeAllowed, padButtonAllowed, resetKbBindings, resetPadBindings, setKbBinding } from '../game/inputBindings.js';
import { setTouchLayout } from '../game/touchLayout.js';
import { RULE_TABS, renderRulesPanel } from './rulesPanel.js';
import { renderPhonePadPanel } from './phonePadPanel.js';
import { isLegalOpen, openLegal } from './legalPanel.js';
import { phonePad, phonePads } from '../net/phonePad.js';
import { shouldShowPhoneTip, notePhoneTipShown, notePhoneTipSnoozed, notePhoneTipDone, renderPhoneTip } from './phonePadTip.js';
import { mountLiveMinifig } from './liveMinifig.js';
import { isSantaSeason } from '../scene/santaHat.js';
import { applyUpdate, isDesktopShell, promptInstall, setOfflinePackAllowed, subscribePwa } from '../pwa/pwa.js';
import { iosFullscreenHelp } from '../game/mobileFullscreen.js';
import { t, LANG, setLang } from '../i18n.js';
import { cardProgress } from '../cards/cardProgress.js';
import { isFpsLimited, toggleFpsLimit } from '../game/frameLimit.js';
import { isTouchDribble, toggleTouchDribble } from '../game/touchDribblePref.js'; // PIŁKA ODKLEJONA OD NOGI

/**
 * PEŁNY EKRAN on an iPhone (mobileFullscreen.js iosFullscreenHelp): iOS gives a web page no full screen, the
 * game added to the home screen opens without the browser bars. The steps for the browser in use.
 */
function renderFsHelp(browser) {
  const steps =
    browser === 'chrome'
      ? [
          t('Stuknij „Udostępnij” (kwadrat ze strzałką) w pasku adresu u góry.'),
          t('Wybierz „Do ekranu początkowego” (przewiń listę w dół, jeśli jej nie widać), potem „Dodaj”.'),
          t('Uruchom grę z nowej ikony WISŁA GOOOL! na ekranie telefonu.'),
        ]
      : browser === 'safari'
        ? [
            t('Stuknij „Udostępnij” (kwadrat ze strzałką) na pasku Safari.'),
            t('Wybierz „Do ekranu początkowego”, potem „Dodaj”.'),
            t('Uruchom grę z nowej ikony WISŁA GOOOL! na ekranie telefonu.'),
          ]
        : [
            t('W menu przeglądarki stuknij „Udostępnij”.'),
            t('Wybierz „Do ekranu początkowego”. Jeśli tej opcji nie ma, otwórz grę w Safari.'),
            t('Uruchom grę z nowej ikony WISŁA GOOOL! na ekranie telefonu.'),
          ];
  return `
    <div class="sm-tip-backdrop sm-fs-backdrop" data-fs-backdrop>
      <aside class="sm-phone-tip sm-fs-tip" role="dialog" aria-modal="true" aria-labelledby="sm-fs-title">
        <button type="button" class="sm-phone-tip-x" data-action="fs-help-close" aria-label="${t('Zamknij')}">${icon('close')}</button>
        <div class="sm-phone-tip-ico" aria-hidden="true">${icon('fullscreen')}</div>
        <div class="sm-phone-tip-body">
          <span class="sm-phone-tip-kicker">${t('Pełny ekran na iPhonie')}</span>
          <h2 class="sm-phone-tip-title" id="sm-fs-title">${t('Dodaj grę do ekranu początkowego')}</h2>
          <p class="sm-phone-tip-lead">${t('iPhone nie pozwala stronom włączyć pełnego ekranu. Gra uruchomiona z ikony otwiera się bez pasków przeglądarki.')}</p>
          <ol class="sm-fs-steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
          <div class="sm-phone-tip-actions">
            <button type="button" class="pp-btn is-primary" data-action="fs-help-close"><span>${t('Rozumiem')}</span></button>
          </div>
        </div>
      </aside>
    </div>`;
}

// game version, bottom-right (vite.config.js: package.json "version" + the commit it was built from)
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const APP_BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '';

const COARSE = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
const REDUCED = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const HERO_CELEBRATE_EVERY = 12; // s between the hero's own celebrations (keepy-uppies come in between)

// PL / EN flags for the language switch (top-right tools); inline SVG, since Windows has no emoji flags
const FLAG_SVG = {
  pl: '<svg viewBox="0 0 16 10" aria-hidden="true"><rect width="16" height="5" fill="#fff"/><rect y="5" width="16" height="5" fill="#dc143c"/></svg>',
  en:
    '<svg viewBox="0 0 60 30" aria-hidden="true"><clipPath id="sm-uk-t"><path d="M30,15h30v15zv15h-30zh-30v-15zv-15h30z"/></clipPath>' +
    '<path d="M0,0v30h60v-30z" fill="#012169"/><path d="M0,0L60,30M60,0L0,30" stroke="#fff" stroke-width="6"/>' +
    '<path d="M0,0L60,30M60,0L0,30" clip-path="url(#sm-uk-t)" stroke="#c8102e" stroke-width="4"/>' +
    '<path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#c8102e" stroke-width="6"/></svg>',
};
const LANG_BUTTONS = [
  { lang: 'pl', label: 'PL', title: 'Polski' },
  { lang: 'en', label: 'EN', title: 'English' },
];

const MENU_ITEMS = [
  {
    id: 'offline',
    level: 'root',
    label: t('GRA OFFLINE'),
    kicker: t('Na tym urządzeniu'),
    sub: t('Wiślacki mecz, Twierdza, Powroty, Rozwałka, Blind futbol i Trening'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'friendly',
    level: 'offline',
    label: t('WIŚLACKI MECZ'),
    kicker: t('Mecz towarzyski'),
    sub: t('Mecz towarzyski 6 na 6 · wybierz składy Czerwonych i Niebieskich'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'fortress',
    level: 'offline',
    label: t('TWIERDZA REYMONTA'),
    kicker: t('Wyzwanie'),
    sub: t('17 meczów u siebie · jedna porażka kończy serię'),
    icon: 'tower',
    disabled: false,
  },
  {
    id: 'comeback',
    level: 'offline',
    label: t('POWROTY NA REYMONTA'),
    kicker: t('Wyzwanie solo'),
    sub: t('Od derbów z Pasami (1932) przez mecz z Biancocelesti Rzym (2003) po awans do Ekstraklasy z Bolesławem Głogów (2026) i pięć słynnych akcji Wisły'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'mayhem',
    level: 'offline',
    label: t('ROZWAŁKA'),
    kicker: t('Mecz bez zasad'),
    sub: t('4 na 4 w szklanej klatce · bez sędziego i autów · zamurowane bramki, skrzynki z mocami, smoczyca i pioruny'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'blind',
    level: 'offline',
    label: t('BLIND FUTBOL'),
    kicker: t('Sekcja blind futbolu'),
    sub: t('5 na 5 · zawodnicy z pola w opaskach, piłka grzechocze, przewodnik za bramką podpowiada'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'amp',
    level: 'offline',
    label: t('AMP FUTBOL'),
    kicker: t('Sekcja amp futbolu'),
    sub: t('7 na 7 · zawodnicy z pola na kulach, bramkarze z jedną ręką · wrzut z autu nogą, bez wślizgów i spalonych'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'training',
    level: 'offline',
    label: t('TRENING'),
    kicker: t('Solo'),
    sub: t('60 sekund na Reymonta · rzuty wolne, złote woleje, zwody 1 na 1 i poprzeczka · klocki w okienkach i rekordy'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'online',
    level: 'root',
    label: t('GRA ONLINE'),
    kicker: t('Multiplayer'),
    sub: t('Mecze 1v1 przez internet · pokoje na link, szybki mecz i Super Moce PvP'),
    badge: '1v1 PvP',
    icon: 'globe',
    disabled: false,
  },
  {
    id: 'achievements',
    level: 'root',
    label: t('OSIĄGNIĘCIA'),
    kicker: t('Wisła Cards'),
    sub: t('Strzel gola zawodnikiem Wisły, a dostaniesz jego kartę · otwieraj paczki i zbieraj całą kadrę'),
    icon: 'trophy',
    disabled: false,
  },
  {
    id: 'rules',
    level: 'root',
    util: true,
    label: t('ZASADY'),
    kicker: t('Jak grać'),
    sub: t('Przebieg meczu, przepisy, Super Moce i to, jak się ładują'),
    icon: 'book',
    disabled: false,
  },
  {
    id: 'controls',
    level: 'root',
    util: true,
    label: t('STEROWANIE'),
    kicker: t('Pomoc'),
    sub: t('Klawiatura, pad Xbox / PlayStation i zagrania specjalne'),
    icon: 'pad',
    disabled: false,
  },
  {
    id: 'settings',
    level: 'root',
    util: true,
    label: t('USTAWIENIA'),
    kicker: t('Opcje'),
    sub: t('Dźwięk, język, grafika, limit klatek i telefon jako pad'),
    icon: 'gear',
    disabled: false,
  },
];

// The tiles' pictograms: bold solid shapes cut out with a mask (they read at any size, unlike thin outlines)
const tileSvg = (id, shape, cuts) =>
  `<svg class="sm-tile-svg" viewBox="0 0 48 48" aria-hidden="true"><defs><mask id="smi-${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48"><rect width="48" height="48" fill="#000"/>${shape}${cuts}</mask></defs><rect width="48" height="48" fill="currentColor" mask="url(#smi-${id})"/></svg>`;
const W = 'fill="#fff"';
const K = 'fill="#000"';
const KS = 'fill="none" stroke="#000" stroke-width="2.4" stroke-linecap="round"';
const TILE_ICONS = {
  // GRA OFFLINE: the pitch from above
  offline: tileSvg(
    'pitch',
    `<rect x="3" y="8" width="42" height="32" rx="3" ${W}/>`,
    `<path ${KS} d="M24 8v32M3 16h8v16H3M45 16h-8v16h8"/><circle cx="24" cy="24" r="6.5" ${KS}/>`
  ),
  // BLIND FUTBOL: the rattling ball, heard rather than seen
  blind: tileSvg(
    'rattle',
    `<circle cx="17" cy="24" r="15" ${W}/><path fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" d="M36 16a12 12 0 0 1 0 16M41 9a22 22 0 0 1 0 30"/>`,
    `<path ${K} d="M17 17.5L23.2 22L20.8 29.3L13.2 29.3L10.8 22Z"/><path ${KS} d="M17 17.5V11M23.2 22L29.6 20M20.8 29.3L24.6 34.8M13.2 29.3L9.4 34.8M10.8 22L4.4 20"/>`
  ),
  // AMP FUTBOL: the section's mark, the Wisła star with a leg cut off (public/assets/brand/amp-star.svg)
  amp: tileSvg(
    'ampstar',
    `<path ${W} d="M24 2.5L29.05 18.05H45.4L10.77 43.2L15.83 27.65L2.6 18.05H18.95Z"/><path ${W} d="M33.55 31.9L37.23 43.2L27.6 36.2L31.3 35.5Z"/>`,
    ''
  ),
  // USTAWIENIA: a cog
  settings: tileSvg(
    'cog',
    `<circle cx="24" cy="24" r="15" ${W}/>${[0, 45, 90, 135].map((a) => `<rect x="20" y="3" width="8" height="42" rx="2" ${W} transform="rotate(${a} 24 24)"/>`).join('')}`,
    `<circle cx="24" cy="24" r="7" ${K}/>`
  ),
  // a match ball: the classic black patches and seams
  friendly: tileSvg(
    'ball',
    `<circle cx="24" cy="24" r="21" ${W}/>`,
    `<path ${K} d="M24 16.6L31.04 21.71L28.35 29.99L19.65 29.99L16.96 21.71ZM24 11.4L17.91 6.98L20.24 -0.18L27.76 -0.18L30.09 6.98ZM35.98 20.11L38.31 12.95L45.83 12.95L48.16 20.11L42.07 24.53ZM31.41 34.19L38.93 34.19L41.25 41.35L35.17 45.77L29.08 41.35ZM16.59 34.19L18.92 41.35L12.83 45.77L6.75 41.35L9.07 34.19ZM12.02 20.11L5.93 24.53L-0.16 20.11L2.17 12.95L9.69 12.95Z"/><path ${KS} d="M24 16.6L24 11M31.04 21.71L36.36 19.98M28.35 29.99L31.64 34.52M19.65 29.99L16.36 34.52M16.96 21.71L11.64 19.98"/><circle cx="24" cy="24" r="20" fill="none" stroke="#fff" stroke-width="2.2"/>`
  ),
  // the Reymonta keep: battlements, a gate and the white star
  fortress: tileSvg(
    'tower',
    `<path ${W} d="M10 5h7.5v5h3.5V5h6v5h3.5V5H38v13l-3 3v24H13V21l-3-3Z"/>`,
    `<path ${K} d="M19 45V37a5 5 0 0 1 10 0v8ZM24 19.5L25.37 23.2L29.32 23.37L26.23 25.83L27.29 29.63L24 27.45L20.71 29.63L21.77 25.83L18.68 23.37L22.63 23.2Z"/><path ${KS} d="M13 18h22"/>`
  ),
  // ROZWAŁKA, the one two-colour pictogram: a bolt of lightning smashing a brick wall, bricks flying off
  // (the wall in the chip's colour, the bolt electric yellow; startScreen.css .sm-mh-bolt)
  mayhem: `<svg class="sm-tile-svg sm-mh-ico" viewBox="0 0 48 48" aria-hidden="true"><g fill="currentColor"><path d="M1 38h14v9H1ZM17 38h14v9H17ZM33 38h14v9H33ZM1 27h8v9H1ZM11 27h7v9h-7ZM32 27h5v9h-5ZM39 27h8v9h-8Z"/><path d="M4 13.5l7-2.2 1.9 6-7 2.2Z"/><path d="M38 12.6l7.2 1.4-1.3 6.6-7.2-1.4Z"/></g><path class="sm-mh-bolt" d="M28 1L13.5 23H22l-5.5 19L36 15.5h-9.5L33.5 1Z"/></svg>`,
  // a training cone with a ball beside it
  training: tileSvg(
    'cone',
    `<path ${W} d="M17 6h8l9 30H8Z"/><path ${W} d="M3 36h36v6H3Z"/><circle cx="40" cy="31" r="7" ${W}/>`,
    `<path ${K} d="M14.2 16h13.6l1.5 5H12.7ZM11.2 26h19.6l1.5 5H9.7Z"/><path ${K} d="M40 27.2l3 2.2-1.15 3.5h-3.7L37 29.4Z"/>`
  ),
  // a stopwatch with the added time cut out of its face (POWROTY NA REYMONTA)
  comeback: tileSvg(
    'watch',
    `<circle cx="24" cy="27.5" r="18.5" ${W}/><path ${W} d="M19.5 2.5h9v5h-9ZM21.5 6h5v4h-5ZM37.4 8.6l4.2 4.2-3.2 3.2-4.2-4.2Z"/>`,
    `<circle cx="24" cy="27.5" r="14.6" fill="none" stroke="#000" stroke-width="2.4"/><path ${K} d="M24 27.5V15.4A12.1 12.1 0 0 1 34.48 21.45Z"/><path ${KS} d="M24 27.5L16.5 22"/><circle cx="24" cy="27.5" r="2.6" ${K}/>`
  ),
  // the world: a globe with its grid cut in
  online: tileSvg(
    'globe',
    `<circle cx="24" cy="24" r="21" ${W}/>`,
    `<path ${KS} d="M7 24h34M10 15h28M10 33h28M24 7v34"/><ellipse cx="24" cy="24" rx="9.5" ry="17" ${KS}/>`
  ),
  // a crown with three jewels cut into it (OSIĄGNIĘCIA, the gold tile)
  achievements: tileSvg(
    'crown',
    `<path ${W} d="M5 16.5l9.8 8.6L24 11l9.2 14.1 9.8-8.6-3.4 18.4H8.4Z"/><circle cx="5" cy="13.8" r="3.6" ${W}/><circle cx="24" cy="8" r="3.6" ${W}/><circle cx="43" cy="13.8" r="3.6" ${W}/><path ${W} d="M8.4 37.5h31.2V43H8.4Z"/>`,
    `<circle cx="24" cy="28.6" r="3.2" ${K}/><circle cx="14.6" cy="30" r="2.2" ${K}/><circle cx="33.4" cy="30" r="2.2" ${K}/>`
  ),
  // the referee's whistle
  rules: tileSvg(
    'whistle',
    `<path ${W} d="M19 15h24a3.5 3.5 0 0 1 3.5 3.5v4A3.5 3.5 0 0 1 43 26H31.9A13.5 13.5 0 1 1 19 15Z"/><circle cx="9.5" cy="10" r="5" fill="none" stroke="#fff" stroke-width="3"/><path d="M13 13.5l5 3" stroke="#fff" stroke-width="3"/>`,
    `<circle cx="19" cy="28.5" r="5" ${K}/><path ${K} d="M33 18.5h8v4h-8Z"/>`
  ),
  // a pad: d-pad and face buttons cut out
  controls: tileSvg(
    'pad',
    `<path ${W} d="M14 12h20c6.5 0 10 3.5 11.5 10l2 11c1.2 6.5-4.5 9.5-8.8 5.2L33 32.5H15l-5.7 5.7C5 42.5-.7 39.5.5 33l2-11C4 15.5 7.5 12 14 12Z"/>`,
    `<path ${K} d="M12.2 17h4.6v4.4h4.4V26h-4.4v4.4h-4.6V26H7.8v-4.6h4.4Z"/><circle cx="34" cy="19.5" r="2.9" ${K}/><circle cx="39.5" cy="25" r="2.9" ${K}/><circle cx="28.5" cy="25" r="2.9" ${K}/>`
  ),
};

const STAR_PATH = 'M0 -90 L20.2 -27.8 L85.6 -27.8 L32.7 10.6 L52.9 72.8 L0 34.4 L-52.9 72.8 L-32.7 10.6 L-85.6 -27.8 L-20.2 -27.8 Z';

/** Wisła-coloured shards behind the hero (deterministic, generated once): upright bars, square corners only. */
const SHARDS_SVG = (() => {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const COLORS = [
    ['#c8102e', 0.34],
    ['#ffffff', 0.22],
    ['#2f6bff', 0.26],
    ['#8fb4ff', 0.1],
    ['#ff4a5f', 0.08],
  ];
  const pick = () => {
    let r = rnd();
    for (const [c, w] of COLORS) {
      if ((r -= w) <= 0) return c;
    }
    return COLORS[0][0];
  };
  // two diagonal bands (upper left behind the head, lower right by the hip) plus a few loose ones
  const bands = [
    { x0: 120, y0: 120, x1: 640, y1: 430, n: 16 },
    { x0: 430, y0: 520, x1: 960, y1: 900, n: 15 },
    { x0: 40, y0: 420, x1: 980, y1: 980, n: 9 },
  ];
  const out = [];
  let i = 0;
  for (const b of bands) {
    for (let k = 0; k < b.n; k++, i++) {
      const cx = b.x0 + rnd() * (b.x1 - b.x0);
      const cy = b.y0 + rnd() * (b.y1 - b.y0);
      const len = 50 + rnd() * 190;
      const th = 8 + rnd() * 26;
      rnd(); // the old tilt; kept so the rest of the sequence (and the layout) stays the same
      const a = -Math.PI / 2;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const nx = -uy;
      const ny = ux;
      const h = len / 2;
      rnd();
      rnd();
      const j1 = 0;
      const j2 = 0;
      const pts = [
        [cx - ux * h + nx * th * 0.5 + ux * j1, cy - uy * h + ny * th * 0.5 + uy * j1],
        [cx + ux * h + nx * th * 0.5, cy + uy * h + ny * th * 0.5],
        [cx + ux * (h + j2) - nx * th * 0.5, cy + uy * (h + j2) - ny * th * 0.5],
        [cx - ux * h - nx * th * 0.5, cy - uy * h - ny * th * 0.5],
      ]
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ');
      const op = (0.5 + rnd() * 0.5).toFixed(2);
      const dx = ((rnd() - 0.5) * 18).toFixed(1);
      const dy = ((rnd() - 0.5) * 18).toFixed(1);
      out.push(
        `<polygon points="${pts}" fill="${pick()}" opacity="${op}" style="--d:${(-rnd() * 7).toFixed(2)}s;--dx:${dx}px;--dy:${dy}px;--i:${i}"/>`
      );
    }
  }
  return `<svg class="sm-hero-shards" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${out.join('')}</svg>`;
})();

export class StartScreen {
  constructor(
    parent,
    {
      onFriendly,
      ultra2 = null,
      onFortress,
      onTraining = null,
      onMayhem = null,
      onComeback = null,
      onBlind = null,
      onAmp = null,
      onOnline,
      onAchievements = null,
      onToggleMute,
      muted = false,
      fortressBadge = '',
      fortressRecord = 0,
      heroPlayer = null,
    } = {}
  ) {
    this.parent = parent;
    this.onFriendly = onFriendly;
    this.ultra2 = ultra2;
    this.onFortress = onFortress;
    this.onTraining = onTraining;
    this.onMayhem = onMayhem;
    this.onComeback = onComeback;
    this.onBlind = onBlind;
    this.onAmp = onAmp;
    this.comebackDone = 0; // POWROTY NA REYMONTA: scenarios won (setComebackMeta)
    this.comebackTotal = 2;
    this.onOnline = onOnline;
    this.onAchievements = onAchievements;
    // OSIĄGNIĘCIA's badge and focus line follow the cards (a goal earns one, the screen opens one)
    cardProgress.onChange(() => {
      if (this.visible) this.render();
    });
    this.onToggleMute = onToggleMute;
    this.muted = Boolean(muted);
    this.fortressBadge = fortressBadge || '';
    this.fortressRecord = fortressRecord || 0;
    this.heroPlayer = heroPlayer;

    this.visible = false;
    this.controlsOpen = false;
    this.rulesOpen = false;
    this.rulesTab = 0;
    this.controlsTab = 0;
    // PRZYPISZ tab (WŁASNE KLAWISZE): waiting for a key / pad button, the pad's row and the last change
    this.bindCapture = null; // { kind: 'kb' | 'pad', id }
    this.bindSel = BIND_ACTIONS.findIndex((a) => a.pad !== false);
    this.bindMsg = '';
    this._bindNavBlockUntil = 0;
    this._onBindKey = this._handleBindKey.bind(this);
    this.phoneOpen = false; // TELEFON JAKO PAD pairing panel
    // the link's state shows in the tool bar and the open panel
    for (const host of phonePads) {
      host.onChange(() => {
        if (host.status === 'linked') {
          notePhoneTipDone();
          this.phoneTipOpen = false;
        }
        if (this.visible) this.render();
      });
    }
    this.phoneTipOpen = false; // "Grasz na komputerze?" nudge (phonePadTip.js)
    this.fsHelpOpen = false; // PEŁNY EKRAN on an iPhone: how to get the home-screen app (renderFsHelp)
    this._tipTimer = null;
    this.level = 'root'; // which tiles show: 'root' | 'offline' (_openLevel); kept while a mode is played
    this.lastOffline = 'friendly'; // the offline mode picked last: GRA OFFLINE opens on it
    this.settingsOpen = false; // USTAWIENIA panel
    this.settingsSel = 0;
    this.focusIndex = 0; // index into enabled items
    this.gamepadInfo = { connected: false, isPlayStation: false, shortName: '' };
    this._enterTimer = null;
    this.hero = null;
    this._heroTimer = null;
    this._parallaxRaf = 0;

    this.el = document.createElement('div');
    this.el.id = 'start-layer';
    this.el.className = 'sm-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Menu główne'));
    this.parent.appendChild(this.el);

    // persistent backdrop + hero (outside the re-rendered markup, so the live minifig keeps running)
    this.bgEl = document.createElement('div');
    this.bgEl.className = 'sm-bg';
    this.bgEl.innerHTML = this._backdropHtml();
    this.el.appendChild(this.bgEl);
    this.figEl = this.bgEl.querySelector('.sm-hero-fig');
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'sm-ui';
    this.el.appendChild(this.uiEl);

    this._onClick = this._onClick.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerOver = this._onPointerOver.bind(this);
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('pointermove', this._onPointerMove);
    this.el.addEventListener('pointerover', this._onPointerOver);
    window.addEventListener('keydown', this._onKeyDown);
    // the tile names fitted to their tiles again when the window changes size (_fitTileLabels)
    this._onResizeFit = () => {
      cancelAnimationFrame(this._fitRaf);
      this._fitRaf = requestAnimationFrame(() => this._fitTileLabels());
    };
    window.addEventListener('resize', this._onResizeFit);

    // installable app (src/pwa/pwa.js): "Zainstaluj grę", the iOS hint, "Nowa wersja – odśwież"
    this.pwa = null;
    this._unsubPwa = subscribePwa((s) => {
      this.pwa = s;
      this._syncPwa();
    });
  }

  _levelItems() {
    return MENU_ITEMS.filter((item) => item.level === this.level);
  }

  _enabledItems() {
    return this._levelItems().filter((item) => !item.disabled);
  }

  /** The other level of tiles, with `focusId` focused. */
  _openLevel(level, focusId = null) {
    this.level = level;
    const at = this._enabledItems().findIndex((i) => i.id === focusId);
    this.focusIndex = Math.max(0, at);
    this.render();
    // the new tiles come in with the little entrance of a focus change
    this.uiEl.querySelector('.sm-tiles')?.classList.add('is-swap');
    this.uiEl.querySelector('.sm-focus')?.classList.add('is-swap');
  }

  /** The offline modes (the ?blind=1 link lands here, on its own tile). */
  openOffline(focusId = this.lastOffline) {
    this.lastOffline = focusId;
    this._openLevel('offline', focusId);
  }

  _back() {
    if (this.level !== 'root') this._openLevel('root', 'offline');
  }

  openSettings() {
    if (!this.visible) return;
    this.settingsOpen = true;
    this.settingsSel = 0;
    this.phoneTipOpen = false;
    this.render();
  }

  closeSettings() {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.render();
  }

  _settingsRows() {
    const linked = phonePads.some((h) => h.status === 'linked');
    const rows = [
      {
        action: 'mute',
        name: t('Dźwięk'),
        desc: t('Głośność muzyki, trybun, efektów i głosów'),
        value: this.muted ? t('Wyciszony') : t('Włączony'),
      },
      {
        action: 'lang',
        lang: LANG === 'pl' ? 'en' : 'pl',
        name: t('Język'),
        desc: 'Polski / English',
        value: LANG === 'pl' ? 'Polski' : 'English',
      },
    ];
    if (this.ultra2) {
      rows.push({
        action: 'ultra2',
        name: 'Ultra 2.0',
        desc: `${this.ultra2.brand === 'Radeon' ? 'AMD Radeon' : 'NVIDIA RTX'} · ${t('najwyższa grafika, F8 zapisuje zdjęcie 4K')}`,
        value: this.ultra2.enabled() ? t('Włączone') : t('Wyłączone'),
        on: this.ultra2.enabled(),
      });
    }
    rows.push(
      {
        action: 'touch-dribble',
        name: t('Piłka odklejona od nogi'),
        desc: t('Mecze offline: każdy kontakt to kopnięcie, w sprincie piłka ucieka dalej'),
        value: isTouchDribble() ? t('Włączone') : t('Wyłączone'),
        on: isTouchDribble(),
      },
      {
        action: 'fps',
        name: t('Limit klatek'),
        desc: t('60 na sekundę to cichszy i chłodniejszy komputer'),
        value: isFpsLimited() ? t('60 kl./s') : t('Bez limitu kl./s'),
      },
      {
        action: 'phone-pad',
        name: t('Telefon jako pad'),
        desc: t('Steruj telefonem jak padem'),
        value: linked ? t('Połączony') : t('Połącz'),
        on: linked,
      }
    );
    if (iosFullscreenHelp()) {
      rows.push({ action: 'fs-help', name: t('Pełny ekran'), desc: t('Jak grać na pełnym ekranie'), value: t('Pokaż') });
    }
    rows.push({ action: 'legal', name: t('Prywatność i zasady'), desc: t('Polityka prywatności, regulamin i licencje'), value: t('Otwórz') });
    return rows;
  }

  _settingsHtml(padConnected, isPS) {
    const rows = this._settingsRows();
    this.settingsSel = Math.max(0, Math.min(rows.length - 1, this.settingsSel));
    return `
      <div class="sm-controls-backdrop sm-set-backdrop" role="dialog" aria-modal="true" aria-labelledby="sm-set-title">
        <div class="jg-panel sm-set-panel">
          <header class="jg-head">
            <div>
              <span class="jg-kicker">${t('Opcje')}</span>
              <h2 class="jg-title" id="sm-set-title">${t('Ustawienia')}</h2>
            </div>
            <button type="button" class="sm-controls-close" data-action="close-settings">
              <span>${t('Zamknij')}</span>
              ${padConnected ? padGlyph('b', isPS) : keyCap('Esc')}
            </button>
          </header>
          <div class="sm-set-list">
            ${rows
              .map(
                (row, i) => `<button type="button" class="sm-set-row${i === this.settingsSel ? ' is-sel' : ''}${row.on ? ' is-on' : ''}"
              data-action="${row.action}" data-row="${i}"${row.lang ? ` data-lang="${row.lang}"` : ''}>
              <span class="sm-set-text"><b>${escapeHtml(row.name)}</b><small>${escapeHtml(row.desc)}</small></span>
              <span class="sm-set-val">${escapeHtml(row.value)}</span>
            </button>`
              )
              .join('')}
          </div>
        </div>
      </div>`;
  }

  /** A row's new value in place (a re-render would replay the panel's fade and drop the volume popover's anchor). */
  _syncSettings() {
    if (!this.settingsOpen) return;
    const rows = this._settingsRows();
    this.uiEl.querySelectorAll('.sm-set-row').forEach((btn, i) => {
      btn.querySelector('.sm-set-val').textContent = rows[i]?.value ?? '';
      btn.classList.toggle('is-on', Boolean(rows[i]?.on));
      btn.classList.toggle('is-sel', i === this.settingsSel);
    });
  }

  _moveSetting(delta) {
    const count = this._settingsRows().length;
    this.settingsSel = (this.settingsSel + delta + count) % count;
    this._syncSettings();
    this.uiEl.querySelector(`.sm-set-row[data-row="${this.settingsSel}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  _pickSetting() {
    this.uiEl.querySelector(`.sm-set-row[data-row="${this.settingsSel}"]`)?.click();
  }

  /** POWROTY NA REYMONTA: how many of the scenarios are won (the tile's badge). */
  setComebackMeta({ done = 0, total = 2 } = {}) {
    this.comebackDone = done || 0;
    this.comebackTotal = total || 2;
    if (this.visible) this.render();
  }

  setFortressMeta({ badge = '', record = 0 } = {}) {
    this.fortressBadge = badge || '';
    this.fortressRecord = record || 0;
    if (this.visible) this.render();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._syncSettings();
    const btn = this.el.querySelector('.sm-tools [data-action="mute"]');
    if (!btn) return;
    btn.classList.toggle('is-muted', this.muted);
    btn.setAttribute('aria-pressed', String(this.muted));
    const ico = btn.querySelector('.sm-sound-ico');
    if (ico) ico.innerHTML = icon(this.muted ? 'mute' : 'sound');
  }

  setGamepadStatus(info) {
    this.gamepadInfo = info
      ? {
          connected: Boolean(info.connected),
          isPlayStation: Boolean(info.isPlayStation),
          shortName: info.shortName || 'Gamepad',
        }
      : { connected: false, isPlayStation: false, shortName: '' };
    this.el.classList.toggle('has-pad', this.gamepadInfo.connected);
    if (this.visible) this.render();
  }

  show({ animate = true } = {}) {
    this.visible = true;
    this.controlsOpen = false;
    this.rulesOpen = false;
    this.phoneOpen = false;
    this.settingsOpen = false;
    this.el.classList.remove('hidden', 'is-backdrop');
    if (animate) {
      this.el.classList.add('is-entering');
      clearTimeout(this._enterTimer);
      this._enterTimer = setTimeout(() => this.el?.classList.remove('is-entering'), 1300);
    }
    this._ensureHero();
    this._scheduleHeroCelebration();
    this.render();
    this._schedulePhoneTip();
    setOfflinePackAllowed(true); // what is left of the installed app's offline pack loads in the menu, never in a match
  }

  /** On a computer with no pad and no phone yet: the phone pad nudge, a moment after the menu shows. */
  _schedulePhoneTip() {
    clearTimeout(this._tipTimer);
    this._tipTimer = setTimeout(() => {
      if (!this.visible || this.controlsOpen || this.rulesOpen || this.phoneOpen || this.settingsOpen || isLegalOpen()) return;
      if (this.gamepadInfo.connected || phonePads.some((h) => h.status === 'linked') || !shouldShowPhoneTip()) return;
      notePhoneTipShown();
      this.phoneTipOpen = true;
      this.render();
    }, 1500);
  }

  _closePhoneTip() {
    if (!this.phoneTipOpen) return;
    this.phoneTipOpen = false;
    notePhoneTipSnoozed();
    this.render();
  }


  /** The backdrop and the hero alone, under a screen that wears the menu's look (GRA ONLINE's hub). */
  setBackdrop(on) {
    if (this.visible) return;
    this.el.classList.toggle('hidden', !on);
    this.el.classList.toggle('is-backdrop', Boolean(on));
    if (on) this._ensureHero();
  }

  hide() {
    this._endBind();
    this.visible = false;
    this.el.classList.remove('is-backdrop');
    this.controlsOpen = false;
    this.rulesOpen = false;
    this.phoneOpen = false;
    this.phoneTipOpen = false;
    this.settingsOpen = false;
    clearTimeout(this._tipTimer);
    clearTimeout(this._heroTimer);
    this.el.classList.add('hidden');
    setOfflinePackAllowed(false);
  }

  openControls() {
    if (!this.visible) return;
    this.controlsOpen = true;
    this.phoneTipOpen = false;
    this.render();
  }

  closeControls() {
    if (!this.controlsOpen) return;
    this._endBind();
    this.bindMsg = '';
    this.controlsOpen = false;
    this.render();
  }

  // ---- PRZYPISZ: own keys / pad buttons (game/inputBindings.js) ----
  _bindLabel(id) {
    return BIND_ACTIONS.find((a) => a.id === id)?.label || id;
  }

  /** Wait for the next key ('kb') or pad button ('pad') for this action. */
  _startBind(kind, id) {
    this._endBind();
    const row = BIND_ACTIONS.findIndex((a) => a.id === id);
    if (row < 0 || (kind === 'pad' && BIND_ACTIONS[row].pad === false)) return;
    this.bindSel = row;
    this.bindCapture = { kind, id };
    this.bindMsg = '';
    this._bindTimer = setTimeout(() => this._endBind(true), 10000);
    if (kind === 'kb') {
      window.addEventListener('keydown', this._onBindKey, true);
    } else {
      // pads already held down (the A that asked for this) must be let go first
      const prev = new Map();
      const pads = () => Array.from(navigator.getGamepads?.() || []).filter((p) => p && p.connected);
      for (const p of pads()) prev.set(p.index, p.buttons.map((b) => Boolean(b.pressed || b.value > 0.5)));
      const poll = () => {
        if (!this.bindCapture || this.bindCapture.kind !== 'pad') return;
        for (const p of pads()) {
          const was = prev.get(p.index) || [];
          const now = p.buttons.map((b) => Boolean(b.pressed || b.value > 0.5));
          prev.set(p.index, now);
          const hit = now.findIndex((d, i) => d && !was[i]);
          if (hit < 0) continue;
          if (hit === 9) {
            this._endBind(true); // Start: cancel
            return;
          }
          if (!padButtonAllowed(hit)) continue; // d-pad, home: keep waiting
          const res = setRealPadButton(id, hit);
          this._afterBind(id, res, null);
          return;
        }
        this._bindRaf = requestAnimationFrame(poll);
      };
      this._bindRaf = requestAnimationFrame(poll);
    }
    this.render();
  }

  _afterBind(id, res, keyLabel) {
    const action = keyLabel ? `${this._bindLabel(id)}: ${keyLabel}` : this._bindLabel(id);
    this.bindMsg = res.swapped
      ? t('Zmienione: {action}. Zamiana z: {other}', { action, other: this._bindLabel(res.swapped) })
      : t('Zmienione: {action}', { action });
    this._endBind(false);
    this.render();
  }

  /** Stop waiting (cancelled = show it and re-render). */
  _endBind(cancelled = false) {
    clearTimeout(this._bindTimer);
    cancelAnimationFrame(this._bindRaf);
    window.removeEventListener('keydown', this._onBindKey, true);
    if (!this.bindCapture) return;
    this.bindCapture = null;
    // the press that picked the key must not also close the panel or move to a tab
    this._bindNavBlockUntil = performance.now() + 350;
    if (cancelled) {
      this.bindMsg = '';
      this.render();
    }
  }

  _handleBindKey(e) {
    if (!this.bindCapture || this.bindCapture.kind !== 'kb') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const code = e.code || '';
    if (!code) return;
    if (code === 'Escape') {
      this._endBind(true);
      return;
    }
    if (!kbCodeAllowed(code)) {
      this.bindMsg = t('Tego klawisza nie można przypisać: pauza, wyciszenie, reakcje i menu mają swoje.');
      this.render();
      return;
    }
    const { id } = this.bindCapture;
    const res = setKbBinding(id, code);
    const label = codeLabel(code);
    this._afterBind(id, res, ['up', 'down', 'left', 'right'].includes(label) ? null : label);
  }

  _resetBinds() {
    this._endBind();
    resetKbBindings();
    resetPadBindings();
    this.bindMsg = t('Przywrócone domyślne klawisze i przyciski');
    this.render();
  }

  openRules() {
    if (!this.visible) return;
    this.rulesOpen = true;
    this.phoneTipOpen = false;
    this.render();
  }

  closeRules() {
    if (!this.rulesOpen) return;
    this.rulesOpen = false;
    this.render();
  }

  /** TELEFON JAKO PAD: the pairing panel (asks the server for a code on the first open). */
  openPhonePad() {
    if (!this.visible) return;
    this.phoneOpen = true;
    if (this.phoneTipOpen) notePhoneTipDone();
    this.phoneTipOpen = false;
    phonePad.start();
    this.render();
  }

  closePhonePad() {
    if (!this.phoneOpen) return;
    this.phoneOpen = false;
    this.render();
  }

  /** Next / previous tab of the open rules panel. */
  _switchRulesTab(dir) {
    this.rulesTab = (this.rulesTab + dir + RULE_TABS.length) % RULE_TABS.length;
    this.render();
  }

  /** Next / previous tab of the open controls panel. */
  _switchControlsTab(dir) {
    this._endBind();
    this.bindMsg = '';
    this.controlsTab = (this.controlsTab + dir + CONTROL_TABS.length) % CONTROL_TABS.length;
    this.render();
  }

  /** Arrows / d-pad scroll the open rules panel. */
  _scrollRules(dir) {
    const body = this.uiEl.querySelector('.jg-body');
    body?.scrollBy({ top: dir * 140, behavior: REDUCED ? 'auto' : 'smooth' });
  }

  // ---- the hero ----
  _ensureHero() {
    if (this.hero || !this.heroPlayer || !this.figEl) return;
    this.hero = mountLiveMinifig(this.figEl, {
      player: this.heroPlayer,
      team: 'red',
      framing: 'hero',
      fps: 45,
      idleFps: 30,
      clickable: true,
      maxTile: COARSE ? 900 : 1400,
      hat: isSantaSeason() ? 'santa' : '', // 3-26 December: in a glittering Santa hat
      label: t('Ángel Rodado: kliknij, a się ucieszy'),
    });
    this.bgEl.classList.toggle('has-live-hero', Boolean(this.hero));
  }

  _scheduleHeroCelebration() {
    clearTimeout(this._heroTimer);
    if (REDUCED) return;
    this._heroTimer = setTimeout(() => {
      if (!this.visible) return;
      if (!this.controlsOpen && !this.rulesOpen && !this.phoneOpen && !this.settingsOpen && document.visibilityState !== 'hidden') {
        this.hero?.celebrate?.(undefined, { sound: false });
      }
      this._scheduleHeroCelebration();
    }, HERO_CELEBRATE_EVERY * 1000);
  }

  _backdropHtml() {
    const base = import.meta.env.BASE_URL;
    const p = this.heroPlayer;
    const num = escapeHtml(String(p?.num || '9'));
    const photo = p?.portraitRed ? `${base}${String(p.portraitRed).replace(/^\.\//, '')}` : '';
    return `
      <div class="sm-bg-base"></div>
      <div class="sm-bg-flare sm-bg-flare-a"></div>
      <div class="sm-bg-flare sm-bg-flare-b"></div>
      <div class="sm-bg-beams"></div>
      <div class="sm-hero">
        <div class="sm-hero-fx">
          <div class="sm-hero-plate"></div>
          ${SHARDS_SVG}
          <svg class="sm-hero-star" viewBox="-100 -104 200 200" aria-hidden="true"><path d="${STAR_PATH}" /></svg>
          <span class="sm-hero-num">${num}</span>
        </div>
        <div class="sm-hero-fig">
          ${photo ? `<img class="sm-hero-photo" src="${photo}" alt="" decoding="async" />` : ''}
        </div>
        <div class="sm-hero-tag"><b>${num}</b><span>${escapeHtml(p?.surname || 'RODADO')}</span></div>
      </div>
      <div class="sm-bg-scrim"></div>
      <div class="sm-bg-floor"></div>`;
  }

  // ---- input ----
  _onPointerMove(e) {
    this.mouseAt = `${e.clientX},${e.clientY}`;
    if (REDUCED || COARSE || this._parallaxRaf) return;
    const x = e.clientX / Math.max(1, window.innerWidth) - 0.5;
    const y = e.clientY / Math.max(1, window.innerHeight) - 0.5;
    this._parallaxRaf = requestAnimationFrame(() => {
      this._parallaxRaf = 0;
      this.el.style.setProperty('--px', x.toFixed(3));
      this.el.style.setProperty('--py', y.toFixed(3));
    });
  }

  /** Mouse over a tile focuses it (like the d-pad does). */
  _onPointerOver(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    // a mouse at rest that a tile slid under (the new level coming in, the focused one rising) picks nothing
    if (this.mouseAt === `${e.clientX},${e.clientY}`) return;
    const row = e.target.closest?.('.sm-set-row');
    if (row) {
      const i = Number(row.dataset.row) || 0;
      if (i !== this.settingsSel) {
        this.settingsSel = i;
        this._syncSettings();
      }
      return;
    }
    const tile = e.target.closest?.('[data-menu-id]');
    if (!tile) return;
    const idx = this._enabledItems().findIndex((i) => i.id === tile.dataset.menuId);
    if (idx >= 0 && idx !== this.focusIndex) {
      this.focusIndex = idx;
      this._syncFocus();
    }
  }

  _activate(id) {
    if (this.level === 'offline') this.lastOffline = id;
    if (id === 'offline') {
      this._openLevel('offline', this.lastOffline);
    } else if (id === 'settings') {
      this.openSettings();
    } else if (id === 'blind') {
      this.onBlind?.();
    } else if (id === 'amp') {
      this.onAmp?.();
    } else if (id === 'friendly') {
      this.onFriendly?.();
    } else if (id === 'fortress') {
      this.onFortress?.();
    } else if (id === 'mayhem') {
      this.onMayhem?.();
    } else if (id === 'training') {
      this.onTraining?.();
    } else if (id === 'comeback') {
      this.onComeback?.();
    } else if (id === 'online') {
      this.onOnline?.();
    } else if (id === 'achievements') {
      this.onAchievements?.();
    } else if (id === 'rules') {
      this.openRules();
    } else if (id === 'controls') {
      this.openControls();
    }
  }

  _moveFocus(delta) {
    const enabled = this._enabledItems();
    if (!enabled.length) return;
    this.focusIndex = (this.focusIndex + delta + enabled.length) % enabled.length;
    this._syncFocus();
  }

  /** Up / down: the tile over or under the focused one (round the edge too); in a single row, the next one. */
  _moveRow(dir) {
    const enabled = this._enabledItems();
    const tiles = enabled.map((i) => this.uiEl.querySelector(`.sm-tile[data-menu-id="${i.id}"]`));
    const cur = tiles[this.focusIndex];
    const rows = [...new Set(tiles.map((el) => el?.offsetTop ?? 0))].sort((a, b) => a - b);
    if (!cur || rows.length < 2) return void this._moveFocus(dir);
    const top = rows[(rows.indexOf(cur.offsetTop) + dir + rows.length) % rows.length];
    const mid = (el) => el.offsetLeft + el.offsetWidth / 2;
    let best = -1;
    tiles.forEach((el, i) => {
      if (el?.offsetTop !== top) return;
      if (best < 0 || Math.abs(mid(el) - mid(cur)) < Math.abs(mid(tiles[best]) - mid(cur)) - 1) best = i;
    });
    this.focusIndex = best;
    this._syncFocus();
  }

  _syncFocus() {
    const enabled = this._enabledItems();
    const activeId = enabled[this.focusIndex]?.id;
    this.uiEl.querySelectorAll('.sm-tile').forEach((btn) => {
      btn.classList.toggle('is-focused', btn.dataset.menuId === activeId);
    });
    const focus = this.uiEl.querySelector('.sm-focus');
    if (focus) {
      focus.innerHTML = this._focusHtml(enabled[this.focusIndex]);
      // replay the little entrance on every change
      focus.classList.remove('is-swap');
      void focus.offsetWidth;
      focus.classList.add('is-swap');
    }
  }

  _onClick(e) {
    const target = e.target.closest('[data-action], [data-menu-id]');
    if (!target) {
      if (e.target.hasAttribute?.('data-tip-backdrop')) {
        this._closePhoneTip();
        return;
      }
      if (e.target.hasAttribute?.('data-fs-backdrop')) {
        this.fsHelpOpen = false;
        this.render();
        return;
      }
      if (e.target.classList.contains('sm-controls-backdrop')) {
        if (this.settingsOpen) this.closeSettings();
        else if (this.controlsOpen) this.closeControls();
        else if (this.rulesOpen) this.closeRules();
        else if (this.phoneOpen) this.closePhonePad();
      }
      return;
    }

    const action = target.dataset.action;
    if (target.dataset.row != null) this.settingsSel = Number(target.dataset.row) || 0;
    if (action === 'back') {
      this._back();
      return;
    }
    if (action === 'close-settings') {
      this.closeSettings();
      return;
    }
    if (action === 'mute') {
      this.onToggleMute?.(target);
      return;
    }
    if (action === 'lang') {
      setLang(target.dataset.lang); // saves and reloads (no-op for the current language)
      return;
    }
    if (action === 'ultra2' && this.ultra2) {
      this.ultra2.toggle();
      this._syncSettings();
      return;
    }
    if (action === 'touch-dribble') {
      toggleTouchDribble();
      this._syncSettings();
      return;
    }
    if (action === 'fps') {
      toggleFpsLimit();
      this._syncSettings();
      return;
    }
    if (action === 'phone-pad') {
      this.settingsOpen = false;
      this.openPhonePad();
      return;
    }
    if (action === 'phone-tip-go') {
      notePhoneTipDone();
      this.openPhonePad();
      return;
    }
    if (action === 'phone-tip-close') {
      this._closePhoneTip();
      return;
    }
    if (action === 'fs-help' || action === 'fs-help-close') {
      if (action === 'fs-help') this.settingsOpen = false;
      this.fsHelpOpen = action === 'fs-help';
      this.render();
      return;
    }
    if (action === 'close-phone') {
      this.closePhonePad();
      return;
    }
    if (action === 'phone-add') {
      phonePads.find((h) => h.status === 'off')?.start(); // the next phone's own code (up to 4: 2 na 2)
      return;
    }
    if (action === 'phone-off') {
      for (const host of phonePads) host.stop();
      return;
    }
    if (action === 'close-controls') {
      this.closeControls();
      return;
    }
    if (action === 'close-rules') {
      this.closeRules();
      return;
    }
    if (action === 'pad-layout') {
      setPadLayout(target.dataset.layout);
      this.render();
      return;
    }
    if (action === 'touch-layout') {
      setTouchLayout(target.dataset.layout);
      this.render();
      return;
    }
    if (action === 'bind-kb' || action === 'bind-pad') {
      this._startBind(action === 'bind-kb' ? 'kb' : 'pad', target.dataset.bind);
      return;
    }
    if (action === 'bind-reset') {
      this._resetBinds();
      return;
    }
    if (action === 'controls-tab') {
      this._endBind();
      this.bindMsg = '';
      this.controlsTab = Number(target.dataset.tab) || 0;
      this.render();
      return;
    }
    if (action === 'rules-tab') {
      this.rulesTab = Number(target.dataset.tab) || 0;
      this.render();
      return;
    }
    if (action === 'legal') {
      this.phoneTipOpen = false;
      openLegal('privacy');
      return;
    }
    if (action === 'install') {
      promptInstall();
      return;
    }
    if (action === 'update') {
      target.disabled = true;
      applyUpdate();
      return;
    }

    const menuId = target.dataset.menuId;
    if (menuId) {
      const enabled = this._enabledItems();
      const idx = enabled.findIndex((i) => i.id === menuId);
      if (idx === -1) return;
      if (idx !== this.focusIndex) {
        this.focusIndex = idx;
        this._syncFocus();
      }
      this._activate(menuId);
    }
  }

  _onKeyDown(e) {
    if (!this.visible) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;

    if (this.phoneOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        this.closePhonePad();
      }
      return;
    }
    if (this.fsHelpOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'Enter') {
        e.preventDefault();
        this.fsHelpOpen = false;
        this.render();
      }
      return;
    }
    if (this.phoneTipOpen) {
      // a modal card: Esc = Nie teraz, Enter = Pokaż kod QR, the menu waits
      if (e.code === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        this._closePhoneTip();
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        notePhoneTipDone();
        this.openPhonePad();
      }
      return;
    }

    if (this.settingsOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        this.closeSettings();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        this._moveSetting(e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1);
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
        e.preventDefault();
        this._pickSetting();
      }
      return;
    }

    if (this.controlsOpen) {
      // like the rules panel: left / right = tabs, up / down = scroll
      if (e.code === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        this.closeControls();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        this._switchControlsTab(e.code === 'ArrowRight' || e.code === 'KeyD' ? 1 : -1);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        this._scrollRules(e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1);
      }
      return;
    }

    if (this.rulesOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        this.closeRules();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        this._switchRulesTab(e.code === 'ArrowRight' || e.code === 'KeyD' ? 1 : -1);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        this._scrollRules(e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1);
      }
      return;
    }

    if (e.code === 'KeyL') {
      e.preventDefault();
      setLang(LANG === 'pl' ? 'en' : 'pl');
    } else if ((e.code === 'Escape' || e.code === 'Backspace') && this.level !== 'root') {
      e.preventDefault();
      this._back();
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      e.preventDefault();
      this._moveFocus(1);
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      e.preventDefault();
      this._moveFocus(-1);
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      this._moveRow(e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1);
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      const active = this._enabledItems()[this.focusIndex];
      if (active) this._activate(active.id);
    }
  }

  handleGamepadNav(nav) {
    if (!nav || !this.visible) return;
    if (this.phoneOpen) {
      // the phone itself may be the pad by now: A (Graj) or B closes the panel
      if (nav.cancel || nav.start || nav.confirm) this.closePhonePad();
      return;
    }
    if (this.settingsOpen) {
      if (nav.cancel || nav.start) this.closeSettings();
      else if (nav.dy) this._moveSetting(Math.sign(nav.dy));
      else if (nav.confirm) this._pickSetting();
      return;
    }
    if (this.controlsOpen) {
      if (this.bindCapture || performance.now() < this._bindNavBlockUntil) return; // PRZYPISZ: the pad is picking a button
      if (CONTROL_TABS[this.controlsTab]?.id === 'bind' && (nav.dy || nav.confirm || nav.altX)) {
        if (nav.altX) this._resetBinds();
        else if (nav.confirm) this._startBind('pad', BIND_ACTIONS[this.bindSel]?.id);
        else {
          // only the rows a pad button can take (the run directions are the stick and the d-pad)
          const rows = BIND_ACTIONS.flatMap((a, i) => (a.pad === false ? [] : [i]));
          const at = Math.max(0, rows.indexOf(this.bindSel));
          this.bindSel = rows[(at + Math.sign(nav.dy) + rows.length) % rows.length];
          this.render();
          this.uiEl.querySelector(`[data-bind-row="${this.bindSel}"]`)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (nav.altY) {
        // Y: UKŁAD PADA alternative <-> classic
        setPadLayout(getPadLayout() === 'classic' ? 'alt' : 'classic');
        this.render();
      } else if (nav.cancel || nav.start) this.closeControls();
      else if (nav.lb || nav.rb) this._switchControlsTab(nav.rb ? 1 : -1);
      else if (nav.dx) this._switchControlsTab(Math.sign(nav.dx));
      else if (nav.dy) this._scrollRules(Math.sign(nav.dy));
      return;
    }
    if (this.rulesOpen) {
      if (nav.cancel || nav.start) this.closeRules();
      else if (nav.lb || nav.rb) this._switchRulesTab(nav.rb ? 1 : -1);
      else if (nav.dx) this._switchRulesTab(Math.sign(nav.dx));
      else if (nav.dy) this._scrollRules(Math.sign(nav.dy));
      return;
    }
    if (nav.cancel) {
      this._back();
    } else if (nav.dx) {
      this._moveFocus(Math.sign(nav.dx));
    } else if (nav.dy) {
      this._moveRow(Math.sign(nav.dy));
    } else if (nav.confirm || nav.start) {
      const active = this._enabledItems()[this.focusIndex];
      if (active) this._activate(active.id);
    }
  }

  // ---- markup ----
  _badgeFor(item) {
    if (item.id === 'fortress') {
      if (this.fortressBadge) return t('Seria {s}', { s: this.fortressBadge });
      if (this.fortressRecord > 0) return t('Rekord {n}/17', { n: this.fortressRecord });
      return '';
    }
    if (item.id === 'comeback') return `${this.comebackDone}/${this.comebackTotal}`;
    if (item.id === 'achievements') {
      const packs = cardProgress.packCount;
      return packs ? t('Nowe: {n}', { n: packs }) : `${cardProgress.ownedCount}/${cardProgress.total}`;
    }
    return item.badge || '';
  }

  /** The focused mode, big: kicker, title, description and a line of its own. */
  _focusHtml(item) {
    if (!item) return '';
    let extra = '';
    if (item.id === 'offline') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip is-live">${t('7 trybów')}</span><span class="sm-focus-note">${t('Mecz, wyzwania, zabawa i trening')}</span></div>`;
    } else if (item.id === 'blind') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">5 × 5</span><span class="sm-focus-note">${t('Najlepiej w słuchawkach')}</span></div>`;
    } else if (item.id === 'amp') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">7 × 7</span><span class="sm-focus-note">${t('Mecz przykładowy: Wisła z Calcio Amp Football')}</span></div>`;
    } else if (item.id === 'settings') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">${t('Dźwięk')}</span><span class="sm-focus-chip">${t('Język')}</span><span class="sm-focus-chip">${t('Grafika')}</span></div>`;
    } else if (item.id === 'friendly') {
      extra = `
        <div class="sm-focus-vs">
          <span class="sm-team is-red">${t('Czerwoni')}</span>
          <i>vs</i>
          <span class="sm-team is-blue">${t('Niebiescy')}</span>
          <span class="sm-focus-chip">6 × 6</span>
        </div>`;
    } else if (item.id === 'fortress') {
      const cur = parseInt(String(this.fortressBadge).split('/')[0], 10) || 0;
      const best = this.fortressRecord || 0;
      const segs = Array.from({ length: 17 }, (_, i) => {
        const cls = i < cur ? 'is-won' : i < best ? 'is-best' : '';
        return `<i class="${cls}"></i>`;
      }).join('');
      extra = `
        <div class="sm-focus-ladder">
          <div class="sm-ladder-head">
            <span>${cur ? t('Seria {s}', { s: `${cur}/17` }) : t('Bez aktywnej serii')}</span>
            <span class="sm-ladder-best">${t('Rekord {n}/17', { n: best })}</span>
          </div>
          <div class="sm-ladder-bar" aria-hidden="true">${segs}</div>
        </div>`;
    } else if (item.id === 'comeback') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip is-live">1932</span><span class="sm-focus-chip is-live">1936</span><span class="sm-focus-chip is-live">85' 1979</span><span class="sm-focus-chip is-live">79'</span><span class="sm-focus-chip is-live">90+3'</span><span class="sm-focus-chip is-live">90+10'</span><span class="sm-focus-note">${t('Wygrane: {n}/{total}', { n: this.comebackDone, total: this.comebackTotal })}</span></div>`;
    } else if (item.id === 'online') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip is-live">1v1 PvP</span><span class="sm-focus-note">${t('Pokój na link albo szybki mecz')}</span></div>`;
    } else if (item.id === 'achievements') {
      const packs = cardProgress.packCount;
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip is-gold">${t('Kolekcja {n}/{total}', { n: cardProgress.ownedCount, total: cardProgress.total })}</span>${
        packs ? `<span class="sm-focus-chip is-gold-new">${t('Paczki do otwarcia: {n}', { n: packs })}</span>` : ''
      }<span class="sm-focus-note">${t('Golden: Duda, Carbó, Uryga · Silver: Kmiecik, Błaszczykowski')}</span></div>`;
    } else if (item.id === 'rules') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">${t('Przepisy')}</span><span class="sm-focus-chip is-live">${t('Super Moce')}</span><span class="sm-focus-chip">${t('Twierdza')}</span></div>`;
    } else if (item.id === 'controls') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">${t('Klawiatura')}</span><span class="sm-focus-chip">Xbox</span><span class="sm-focus-chip">PlayStation</span></div>`;
    }
    return `
      <p class="sm-focus-kicker">${escapeHtml(item.kicker || '')}</p>
      <h1 class="sm-focus-title">${escapeHtml(item.label)}</h1>
      <p class="sm-focus-desc">${escapeHtml(item.sub)}</p>
      ${extra}`;
  }

  render() {
    if (!this.visible) return;
    const enabled = this._enabledItems();
    const active = enabled[this.focusIndex] || enabled[0];
    const isPS = this.gamepadInfo.isPlayStation;
    const padConnected = this.gamepadInfo.connected;

    const tilesHtml = this._levelItems().map((item, idx) => {
      const badge = this._badgeFor(item);
      const focused = !item.disabled && item.id === active?.id;
      return `
        <button
          type="button"
          class="sm-tile${focused ? ' is-focused' : ''}${item.util ? ' is-util' : ''}"
          data-menu-id="${item.id}"
          style="--i:${idx}"
          ${item.disabled ? 'disabled aria-disabled="true"' : ''}
        >
          <span class="sm-tile-label">${escapeHtml(item.label)}</span>
          ${badge ? `<span class="sm-tile-badge${(item.id === 'achievements' && cardProgress.packCount) ? ' is-new' : ''}">${escapeHtml(badge)}</span>` : ''}
          <span class="sm-tile-ico" aria-hidden="true">${TILE_ICONS[item.id] || icon(item.icon)}</span>
        </button>`;
    }).join('');

    const controlsHtml = this.controlsOpen ? renderControlsPanel(this.controlsTab, {
          padConnected,
          bind: { capture: this.bindCapture, sel: this.bindSel, msg: this.bindMsg },
          isPlayStation: isPS,
          // STEROWANIE DOTYKIEM: on a touch screen (or a touch used here), not on a desktop with a mouse
          touch: COARSE || document.body.classList.contains('is-touch'),
        }) : '';

    const rulesHtml = this.rulesOpen ? renderRulesPanel(this.rulesTab, { padConnected, isPlayStation: isPS }) : '';
    const phoneHtml = this.phoneOpen ? renderPhonePadPanel(phonePads, { padConnected, isPlayStation: isPS }) : '';
    const phoneLinked = phonePads.some((h) => h.status === 'linked');
    // a pad plugged in meanwhile: no need for the phone nudge
    if (this.phoneTipOpen && (padConnected || phoneLinked)) this.phoneTipOpen = false;
    const tipHtml = this.phoneTipOpen && !this.controlsOpen && !this.rulesOpen && !this.phoneOpen ? renderPhoneTip() : '';
    // iPhone: no full screen in the browser, the button explains the home-screen app (Safari / Chrome steps)
    const fsHelp = iosFullscreenHelp();
    if (!fsHelp) this.fsHelpOpen = false;
    const fsHtml = this.fsHelpOpen ? renderFsHelp(fsHelp) : '';
    const settingsHtml = this.settingsOpen ? this._settingsHtml(padConnected, isPS) : '';
    const inOffline = this.level === 'offline';
    const crumbHtml = inOffline
      ? `<div class="sm-crumb"><button type="button" class="sm-back" data-action="back">${icon('back')}<span>${t('Menu główne')}</span>${
          padConnected ? padGlyph('b', isPS) : keyCap('Esc')
        }</button><span class="sm-crumb-here">${t('GRA OFFLINE')}</span></div>`
      : '';

    this.el.classList.toggle('has-pad', padConnected);

    this.uiEl.innerHTML = `
      <div class="sm-tools">
        ${
          padConnected
            ? `<span class="gamepad-pill" title="${t('Pad podłączony')}">${icon('pad')}<span>${escapeHtml(this.gamepadInfo.shortName || 'Pad')}</span></span>`
            : ''
        }
        <span class="sm-pwa-slot" data-pwa-slot="install"></span>
        ${
          fsHelp
            ? `<button type="button" class="sm-tool-btn sm-fs-btn" data-action="fs-help" title="${t('Jak grać na pełnym ekranie')}">${icon('fullscreen')}<span>${t('Pełny ekran')}</span></button>`
            : ''
        }
        ${
          phoneLinked
            ? `<button type="button" class="sm-tool-btn sm-phone-btn is-linked" data-action="phone-pad" title="${t('Steruj telefonem jak padem')}">${icon('phone')}<span>${t('Telefon połączony')}</span></button>`
            : ''
        }
        <button
          type="button"
          class="sm-tool-btn ${this.muted ? 'is-muted' : ''}"
          data-action="mute"
          aria-pressed="${this.muted}"
          aria-label="${t('Dźwięk')}"
          title="${t('Głośność (M wycisza)')}"
        ><span class="sm-sound-ico">${icon(this.muted ? 'mute' : 'sound')}</span>${keyCap('M')}</button>
        <div class="sm-lang" role="group" aria-label="${t('Język')}" title="${t('Język (L)')}">
          ${LANG_BUTTONS.map(
            (b) => `<button
            type="button"
            class="sm-lang-btn${b.lang === LANG ? ' is-active' : ''}"
            data-action="lang"
            data-lang="${b.lang}"
            lang="${b.lang}"
            aria-pressed="${b.lang === LANG}"
            aria-label="${b.title}"
            title="${b.title}"
          ><span class="sm-lang-flag">${FLAG_SVG[b.lang]}</span><span class="sm-lang-code">${b.label}</span></button>`
          ).join('')}
        </div>
      </div>

      <header class="sm-brand">
        <img class="sm-crest" src="${WISLA_CREST_URL}" alt="" width="1200" height="1706" decoding="async" />
        <img class="sm-logo" src="${GAME_LOGO_URL}" alt="HEJ WISŁA GOOOL!" width="1458" height="533" decoding="async" />
        <span class="sm-kicker">${t('Stadion im. Henryka Reymana · 6 na 6')}</span>
      </header>

      <section class="sm-focus" data-level="${this.level}" aria-live="polite">${this._focusHtml(active)}</section>

      <nav class="sm-tiles" data-level="${this.level}" aria-label="${t('Tryby gry')}">
        ${crumbHtml}
        ${tilesHtml}
      </nav>

      <footer class="sm-foot">
        <span class="sm-foot-hint sm-kb-only">${keyCap('left')}${keyCap('right')}${inOffline ? keyCap('up') + keyCap('down') : ''}<span>${t('Nawigacja')}</span></span>
        <span class="sm-foot-hint sm-kb-only">${keyCap('Enter')}<span>${t('Wybierz')}</span></span>
        <span class="sm-foot-hint sm-pad-only">${padGlyph('dpad', isPS)}<span>${t('Nawigacja')}</span></span>
        <span class="sm-foot-hint sm-pad-only">${padGlyph('a', isPS)}<span>${t('Wybierz')}</span></span>
        ${inOffline ? `<span class="sm-foot-hint sm-kb-only">${keyCap('Esc')}<span>${t('Wstecz')}</span></span><span class="sm-foot-hint sm-pad-only">${padGlyph('b', isPS)}<span>${t('Wstecz')}</span></span>` : ''}
      </footer>

      <div class="sm-version" title="${escapeHtml(APP_BUILD ? t('Wersja {v} (build {b})', { v: APP_VERSION, b: APP_BUILD }) : t('Wersja {v}', { v: APP_VERSION }))}">v${escapeHtml(APP_VERSION)}${
        APP_BUILD ? `<span class="sm-version-build">${escapeHtml(APP_BUILD)}</span>` : ''
      }<button type="button" class="sm-legal-link" data-action="legal" title="${t('Polityka prywatności, regulamin i licencje')}">${t('Prywatność i zasady')}</button></div>
      <div class="sm-pwa-note" data-pwa-slot="note"></div>

      ${tipHtml}
      ${fsHtml}
      ${controlsHtml}
      ${rulesHtml}
      ${phoneHtml}
      ${settingsHtml}
    `;
    this._syncPwa();
    this._fitTileLabels();
    // (once more when the menu's font has come in: its widths are the ones that count)
    document.fonts?.ready?.then(() => this._fitTileLabels());
  }

  /**
   * A tile's name a size down when a word of it does not fit its tile (a long one-word name in some language,
   * ACHIEVEMENTS in English): the CSS sizes were picked for the Polish names, a word cannot break, and it ran out
   * over the tile's edge. Measured at the label's widest allowed width (its max-width in each layout).
   */
  _fitTileLabels() {
    if (!this.visible || !this.uiEl) return;
    for (const label of this.uiEl.querySelectorAll('.sm-tile-label')) {
      label.style.fontSize = '';
      label.style.width = '100%';
      const room = label.clientWidth;
      const need = label.scrollWidth;
      label.style.width = '';
      if (room <= 0 || need <= room + 1) continue;
      const size = parseFloat(getComputedStyle(label).fontSize) || 0;
      // a little under the exact fit: the italic's last letter leans out past its own box
      if (size > 0) label.style.fontSize = `${Math.max(9, Math.floor(size * (room / need) * 0.96 * 10) / 10)}px`;
    }
  }

  /** Fills the PWA slots (tool bar + bottom-right) without re-rendering the whole screen. */
  _syncPwa() {
    if (!this.visible) return;
    const { canInstall, iosHint, installed, updateReady, offline } = this.pwa || {};
    // the desktop app (Steam Deck) takes a new version by itself while the start menu is up (no match to
    // lose): played with a controller, there is no reason to make the player find the button
    if (updateReady && isDesktopShell() && !this._autoUpdating) {
      this._autoUpdating = true;
      applyUpdate();
    }
    const installSlot = this.el.querySelector('[data-pwa-slot="install"]');
    if (installSlot) {
      installSlot.innerHTML =
        canInstall && !installed
          ? `<button type="button" class="sm-tool-btn sm-install-btn" data-action="install" title="${t('Dodaj grę do ekranu początkowego / pulpitu')}">${icon('install')}<span>${t('Zainstaluj grę')}</span></button>`
          : '';
    }
    const noteSlot = this.el.querySelector('[data-pwa-slot="note"]');
    if (noteSlot) {
      const pct = offline?.total ? Math.min(100, Math.floor((offline.done / offline.total) * 100)) : 0;
      // the offline pack's progress ticks several times a second: only the number and the bar change,
      // the note itself is not rebuilt (its fade-in would replay on every tick)
      const sig = [updateReady, iosHint, installed, canInstall, offline?.phase].join('|');
      const bar = noteSlot.querySelector('.sm-offline-note');
      if (noteSlot.dataset.sig === sig && bar && offline?.phase === 'downloading') {
        bar.querySelector('[data-pct]').textContent = `${pct}%`;
        bar.style.setProperty('--pct', `${pct}%`);
        return;
      }
      noteSlot.dataset.sig = sig;
      const parts = [];
      if (updateReady) {
        parts.push(
          `<button type="button" class="sm-update-btn" data-action="update" title="${t('Wczytaj nową wersję gry')}">${icon('rematch')}<span>${t('Nowa wersja – odśwież')}</span></button>`
        );
      }
      // (an iPhone has the PEŁNY EKRAN button with the full steps instead of this line over the tiles)
      if (iosHint && !installed && !canInstall && !iosFullscreenHelp()) {
        parts.push(
          `<span class="sm-ios-hint" role="note">${icon('share')}<span><b>${t('Zainstaluj grę:')}</b> ${t('Udostępnij → Do ekranu początkowego')}</span></span>`
        );
      }
      // the installed app's offline pack (src/pwa/pwa.js): progress, then "ready" for a few seconds
      if (offline?.phase === 'downloading') {
        const mb = Math.max(1, Math.round(offline.total / 1048576));
        parts.push(
          `<span class="sm-offline-note" role="status" style="--pct:${pct}%">${icon('install')}<span>${t('Pobieranie gry do grania bez internetu ({mb} MB)', { mb })} <b data-pct>${pct}%</b></span></span>`
        );
      } else if (offline?.phase === 'ready') {
        parts.push(`<span class="sm-offline-note is-ready" role="status">${icon('check')}<span>${t('Gra gotowa do grania bez internetu')}</span></span>`);
      } else if (offline?.phase === 'paused') {
        parts.push(
          `<span class="sm-offline-note is-paused" role="status" style="--pct:${pct}%">${icon('install')}<span>${t('Pobieranie przerwane ({pct}%), dokończy się po połączeniu z internetem', { pct })}</span></span>`
        );
      }
      noteSlot.innerHTML = parts.join('');
    }
  }

  dispose() {
    this._unsubPwa?.();
    window.removeEventListener('resize', this._onResizeFit);
    cancelAnimationFrame(this._fitRaf);
    clearTimeout(this._enterTimer);
    clearTimeout(this._heroTimer);
    clearTimeout(this._tipTimer);
    if (this._parallaxRaf) cancelAnimationFrame(this._parallaxRaf);
    this.hero?.destroy?.();
    this.hero = null;
    this.el.removeEventListener('click', this._onClick);
    this.el.removeEventListener('pointermove', this._onPointerMove);
    this.el.removeEventListener('pointerover', this._onPointerOver);
    window.removeEventListener('keydown', this._onKeyDown);
    this.el.remove();
  }
}
