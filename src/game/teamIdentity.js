// Team identity: names, codes, crest and UI colours of the two sides, read by the HUD, the stadium
// scoreboard, the LED boards, the intro captions and the announcer.
//
// Friendly (default): two Wisła squads, "Czerwoni" vs "Niebiescy" (both with the Wisła crest).
// Twierdza Reymonta (src/fortress): red = Wisła Kraków, blue = a fictional Ekstraklasa club
// (setOpponentClub(club)); clearOpponentClub() restores the friendly identity exactly.
//
// The objects are mutated in place, so modules holding a reference (TEAM_NAMES in playerHelpers.js)
// always read the current names.
import { t } from '../i18n.js';

const FRIENDLY = {
  red: {
    full: t('Czerwoni'),
    short: t('Czerwoni'),
    code: t('CZE'),
    board: t('CZERWONI'),
    boardLong: t('WISŁA CZERWONI'),
    title: t('Wisła Czerwoni'),
    ui: '#c8102e',
    uiHover: '#dc1a3a',
    uiInk: '#ff6b7e',
    boardColor: '#c8102e',
    boardInk: '#ffffff', // text on boardColor (stadium scoreboard)
    boardSub: '#ffe156', // second line of the scoreboard "GOOOOL!" flash
    led: { bg: '#c8102e', fg: '#ffffff', band: '#0b2a8c' },
    flash: 0xff2a44,
  },
  blue: {
    full: t('Niebiescy'),
    short: t('Niebiescy'),
    code: t('NIE'),
    board: t('NIEBIESCY'),
    boardLong: t('WISŁA NIEBIESCY'),
    title: t('Wisła Niebiescy'),
    ui: '#2563d9',
    uiHover: '#3271e6',
    uiInk: '#8fb4ff',
    boardColor: '#0a4bc4',
    boardInk: '#ffffff',
    boardSub: '#ffe156',
    led: { bg: '#0b3aa8', fg: '#ffffff', band: '#c8102e' },
    flash: 0x2684ff,
  },
};

// --- contrast helpers: a light club colour (e.g. yellow) must not carry white text ---------------
function hexRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function relLum(hex) {
  const [r, g, b] = hexRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function darken(hex, k) {
  const [r, g, b] = hexRgb(hex).map((v) => Math.round(v * (1 - k)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
// white bold text needs about 3:1 -> background luminance at most ~0.30
const WHITE_TEXT_MAX_LUM = 0.3;
/** The colour itself, or a darker shade of it that still carries white text. */
function forWhiteText(hex) {
  let c = hex;
  for (let i = 0; i < 12 && relLum(c) > WHITE_TEXT_MAX_LUM; i++) c = darken(c, 0.08);
  return c;
}
const isLight = (hex) => relLum(hex) > WHITE_TEXT_MAX_LUM;

function fresh(team) {
  const base = FRIENDLY[team];
  return { ...base, led: { ...base.led }, crestUrl: null, club: null };
}

/** Live identity objects ({ full, code, board, boardLong, title, crestUrl, ui, uiInk, boardColor, led, flash, club }). */
export const TEAM_IDENTITY = { red: fresh('red'), blue: fresh('blue') };

const listeners = new Set();

/** Called with (TEAM_IDENTITY) every time the identity changes. Returns an unsubscribe function. */
export function onTeamIdentityChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) {
    try {
      fn(TEAM_IDENTITY);
    } catch (err) {
      console.warn('[teamIdentity] listener failed', err);
    }
  }
}

function assign(team, values) {
  const target = TEAM_IDENTITY[team];
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, values);
}

export function getTeamIdentity(team) {
  return TEAM_IDENTITY[team === 'blue' ? 'blue' : 'red'];
}

// AMP FUTBOL: Wisła's seven (red) against Calcio Amp Football (blue, in green: game/ampSquad.js). Its own
// name and crest, but not a club match: the stands and the announcer stay as in a friendly.
const CALCIO_CREST_URL = `${import.meta.env?.BASE_URL || '/'}assets/brand/calcio-crest.svg`;

export function setGuestSides() {
  assign('red', { ...fresh('red'), full: 'Wisła', short: 'Wisła', code: 'WIS', board: 'WISŁA', boardLong: 'WISŁA KRAKÓW', title: 'Wisła Kraków' });
  assign('blue', {
    ...fresh('blue'),
    full: 'Calcio Amp Football',
    short: 'Calcio',
    code: 'CAL',
    board: 'CALCIO',
    boardLong: 'CALCIO AMP FOOTBALL',
    title: 'Calcio Amp Football',
    ui: '#0e7a3b',
    uiHover: '#139148',
    uiInk: '#b4f5cc',
    boardColor: '#0e7a3b',
    led: { bg: '#0e7a3b', fg: '#ffffff', band: '#ce2b37' },
    flash: 0x2fd471,
    crestUrl: CALCIO_CREST_URL,
    guest: true,
  });
  applyCssVars();
  emit();
}

/** Red is "Wisła" (a club match, or AMP against Calcio), not "Czerwoni". */
export function isWislaSide() {
  return isClubMatch() || Boolean(TEAM_IDENTITY.blue.guest);
}

/** True while blue is a fictional club (Twierdza Reymonta). */
export function isClubMatch() {
  return Boolean(TEAM_IDENTITY.blue.club);
}

/**
 * Twierdza Reymonta: red is Wisła Kraków, blue the given club (src/fortress/clubs.js).
 */
export function setOpponentClub(club) {
  if (!club) {
    clearOpponentClub();
    return;
  }
  assign('red', {
    ...fresh('red'),
    full: 'Wisła',
    short: 'Wisła',
    code: 'WIS',
    board: 'WISŁA',
    boardLong: 'WISŁA KRAKÓW',
    title: 'Wisła Kraków',
  });
  // UI (HUD bars, benches, goal banner) prints white on --blue: a light club colour gets a darker
  // shade of itself; the scoreboard / LED keep the real colour with dark lettering instead
  const ui = forWhiteText(club.ui.color);
  const lightBoard = isLight(club.ui.color);
  const led = { ...club.led };
  if (isLight(led.bg)) led.fg = '#15171c';
  assign('blue', {
    full: club.name,
    short: club.short,
    code: club.code,
    board: club.board,
    boardLong: club.boardLong || club.board,
    title: club.name,
    ui,
    uiHover: ui === club.ui.color ? club.ui.hover : darken(ui, -0.12),
    uiInk: club.ui.ink,
    boardColor: club.ui.color,
    boardInk: lightBoard ? '#0a1430' : '#ffffff',
    boardSub: lightBoard ? '#0a1f44' : '#ffe156',
    led,
    flash: club.ui.flash,
    crestUrl: club.crestUrl,
    club,
  });
  applyCssVars();
  emit();
}

export function clearOpponentClub() {
  const was = isWislaSide();
  assign('red', fresh('red'));
  assign('blue', fresh('blue'));
  applyCssVars();
  if (was) emit();
}

// The UI (styles.css) themes the blue side with --blue / --blue-hover / --blue-ink: in a club match
// they take the club's UI colours; cleared again for the friendly.
function applyCssVars() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const b = TEAM_IDENTITY.blue;
  if (b.club || b.guest) {
    root.style.setProperty('--blue', b.ui);
    root.style.setProperty('--blue-hover', b.uiHover);
    root.style.setProperty('--blue-ink', b.uiInk);
    root.classList.toggle('is-club-match', Boolean(b.club));
  } else {
    root.style.removeProperty('--blue');
    root.style.removeProperty('--blue-hover');
    root.style.removeProperty('--blue-ink');
    root.classList.remove('is-club-match');
  }
}
