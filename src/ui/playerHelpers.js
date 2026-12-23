import { TEAM_IDENTITY } from '../game/teamIdentity.js';
import { t } from '../i18n.js';
import { padFace } from '../game/padLayout.js';
import { kbFace } from '../game/inputBindings.js';

// Official TS Wisła crest (1200×1706, taller than wide). Loaded as an image so the
// 70 KB of traced path data is fetched once and cached, never inlined per use.
export const WISLA_CREST_URL = `${import.meta.env.BASE_URL}assets/brand/wisla-crest.svg`;
/** The game's own logo: the HWG star and the name, white letters, for a dark ground. */
export const GAME_LOGO_URL = `${import.meta.env.BASE_URL}assets/brand/logo-hej-wisla-gwiazda.svg`;
export const WISLA_CREST_IMG = `<img class="crest" src="${WISLA_CREST_URL}" alt="" width="1200" height="1706" decoding="async" />`;
// Back-compat alias for older imports
export const WISLA_CREST_SVG = WISLA_CREST_IMG;

// --------------------------------------------------------------------------
// Line icons (20×20 grid, 1.75 stroke, currentColor) — one family for the whole UI
// --------------------------------------------------------------------------
const ICON_PATHS = {
  sound: '<path d="M3.5 7.75h3L10.5 4.5v11l-4-3.25h-3z"/><path d="M13.5 7.4a3.6 3.6 0 0 1 0 5.2"/><path d="M15.9 5a7 7 0 0 1 0 10"/>',
  mute: '<path d="M3.5 7.75h3L10.5 4.5v11l-4-3.25h-3z"/><path d="M13.5 8l4 4M17.5 8l-4 4"/>',
  camera: '<rect x="2.75" y="5.75" width="10.5" height="8.5" rx="1"/><path d="M13.25 9l4-2.25v6.5l-4-2.25"/>',
  pause: '<path d="M7 4.5v11M13 4.5v11" stroke-width="2.5"/>',
  play: '<path d="M6.5 4.25l9.5 5.75-9.5 5.75z" fill="currentColor"/>',
  eyeOff: '<path d="M1.75 10S4.75 4.75 10 4.75 18.25 10 18.25 10 15.25 15.25 10 15.25 1.75 10 1.75 10z"/><circle cx="10" cy="10" r="2.5"/><path d="M3.5 17L16.5 3" stroke-width="2.2"/>',
  eye: '<path d="M1.75 10S4.75 4.75 10 4.75 18.25 10 18.25 10 15.25 15.25 10 15.25 1.75 10 1.75 10z"/><circle cx="10" cy="10" r="2.5"/>',
  back: '<path d="M8 5l-5 5 5 5"/><path d="M3.5 10h13"/>',
  pad: '<path d="M6.25 5.75h7.5a4.25 4.25 0 0 1 4.2 3.6l.55 3.6a2.4 2.4 0 0 1-4.3 1.8l-1.1-1.5H6.9l-1.1 1.5a2.4 2.4 0 0 1-4.3-1.8l.55-3.6a4.25 4.25 0 0 1 4.2-3.6z"/><path d="M6.25 8.5v3M4.75 10h3"/><path d="M13.25 9.25h.01M15 11h.01" stroke-width="2.4"/>',
  bolt: '<path d="M11.25 2.5L4.75 11h5l-1 6.5 6.5-8.5h-5z"/>',
  phone: '<rect x="5.75" y="2.25" width="8.5" height="15.5" rx="1.75"/><path d="M8.75 14.75h2.5"/>',
  shield: '<path d="M10 2.5l6.25 2.4v4.85c0 3.9-2.65 6.55-6.25 7.75-3.6-1.2-6.25-3.85-6.25-7.75V4.9z"/>',
  shuffle: '<path d="M2.75 6h3c2.2 0 3.1 1.4 4.25 4s2.05 4 4.25 4h2.5"/><path d="M2.75 14h3c1.3 0 2.1-.5 2.75-1.3M11.5 7.3c.65-.8 1.45-1.3 2.75-1.3h2.5"/><path d="M15 3.75L17.25 6 15 8.25M15 11.75L17.25 14 15 16.25"/>',
  clear: '<path d="M3.5 5.75h13M8 5.75V3.75h4v2"/><path d="M5.25 5.75l.75 10.5h8l.75-10.5"/>',
  rematch: '<path d="M16 10a6 6 0 1 1-1.76-4.24"/><path d="M15.5 2.75v3.5H12"/>',
  shirt: '<path d="M7.25 3.25L3 5.5l1.6 3.25 1.65-.6v8.6h7.5v-8.6l1.65.6L17 5.5l-4.25-2.25c-.45 1.25-1.5 2-2.75 2s-2.3-.75-2.75-2z"/>',
  ball: '<circle cx="10" cy="10" r="7"/><path d="M10 6.6l2.7 1.95-1.03 3.2H8.33L7.3 8.55z" fill="currentColor" stroke-width="1"/>',
  close: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
  gear: '<circle cx="10" cy="10" r="2.5"/><circle cx="10" cy="10" r="5.25"/><path d="M10 2.25v2.5M10 15.25v2.5M2.25 10h2.5M15.25 10h2.5M4.5 4.5l1.8 1.8M13.7 13.7l1.8 1.8M15.5 4.5l-1.8 1.8M6.3 13.7l-1.8 1.8"/>',
  clock: '<circle cx="10" cy="10" r="7.25"/><path d="M10 5.75V10l2.75 2"/>',
  lock: '<rect x="4.5" y="9" width="11" height="8"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
  check: '<path d="M4 10.5l3.75 3.75L16 6"/>',
  warn: '<path d="M10 3.25l7.5 13H2.5z"/><path d="M10 8.25v3.5M10 14h.01"/>',
  tower: '<path d="M4.5 17V8.5h11V17z"/><path d="M4.5 8.5V4h2v2h2V4h3v2h2V4h2v4.5"/><path d="M8.5 17v-3.5a1.5 1.5 0 0 1 3 0V17"/>',
  trophy: '<path d="M6 3.5h8v4a4 4 0 0 1-8 0z"/><path d="M6 5H3.5c0 2.2 1.2 3.5 3 3.6M14 5h2.5c0 2.2-1.2 3.5-3 3.6"/><path d="M10 11.5v3M7 16.5h6"/>',
  globe: '<circle cx="10" cy="10" r="7.25"/><path d="M2.75 10h14.5M10 2.75a10.5 10.5 0 0 1 0 14.5M10 2.75a10.5 10.5 0 0 0 0 14.5"/>',
  book: '<path d="M3.25 4.25h4.5A2.25 2.25 0 0 1 10 6.5v10a1.75 1.75 0 0 0-1.75-1.75h-5z"/><path d="M16.75 4.25h-4.5A2.25 2.25 0 0 0 10 6.5v10a1.75 1.75 0 0 1 1.75-1.75h5z"/>',
  fullscreen: '<path d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5"/>',
  install: '<path d="M10 2.75v9.5M6 8.5l4 4 4-4"/><path d="M3.5 13.5v3h13v-3"/>',
  share: '<path d="M10 12.25V2.75M6.75 6L10 2.75 13.25 6"/><path d="M7 8.25H4.75v8.5h10.5v-8.5H13"/>',
};

export function icon(name, cls = '') {
  const body = ICON_PATHS[name] || '';
  return `<svg class="ico${cls ? ` ${cls}` : ''}" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// --------------------------------------------------------------------------
// Input glyphs: keyboard keycaps and gamepad buttons (Xbox / PlayStation)
// --------------------------------------------------------------------------
const ARROW_SVG = {
  up: '<path d="M6 9.5V2.5M3 5.5l3-3 3 3"/>',
  down: '<path d="M6 2.5v7M3 6.5l3 3 3-3"/>',
  left: '<path d="M9.5 6h-7M5.5 3l-3 3 3 3"/>',
  right: '<path d="M2.5 6h7M6.5 3l3 3-3 3"/>',
};

export function keyCap(label) {
  const key = String(label);
  const lower = key.toLowerCase();
  if (ARROW_SVG[lower]) {
    const names = { up: t('Strzałka w górę'), down: t('Strzałka w dół'), left: t('Strzałka w lewo'), right: t('Strzałka w prawo') };
    return `<kbd class="kc kc-arrow" aria-label="${names[lower]}"><svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ARROW_SVG[lower]}</svg></kbd>`;
  }
  const wide = key.length > 2 ? ' kc-wide' : '';
  return `<kbd class="kc${wide}">${escapeHtml(key)}</kbd>`;
}

export function arrowKeys() {
  return `<span class="kc-cluster" aria-label="${t('Strzałki')}">${keyCap('left')}${keyCap('up')}${keyCap('down')}${keyCap('right')}</span>`;
}

/**
 * Key cap of a match action named by its default key ('D' = shoot, 'Spacja', 'Shift', 'left'...): shows the
 * key the player set (WŁASNE KLAWISZE, game/inputBindings.js). '' = a second default key that no longer works.
 */
export function actionKeyCap(label) {
  const k = kbFace(label);
  return k == null ? '' : keyCap(k);
}

/** The four run keys as set (the arrows by default). */
export function actionArrowKeys() {
  const dirs = ['left', 'up', 'down', 'right'];
  if (dirs.every((d) => kbFace(d) === d)) return arrowKeys();
  return `<span class="kc-cluster" aria-label="${t('Bieg')}">${dirs.map((d) => actionKeyCap(d)).join('')}</span>`;
}

const PS_FACE_SVG = {
  a: '<path d="M5 5l8 8M13 5l-8 8"/>',
  b: '<circle cx="9" cy="9" r="4.6"/>',
  x: '<rect x="4.6" y="4.6" width="8.8" height="8.8"/>',
  y: '<path d="M9 4l5.2 9H3.8z"/>',
};

const PAD_LABELS = {
  xbox: { lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', start: 'Start', back: 'Back', ls: 'L', rs: 'R', r3: 'R3', l3: 'L3' },
  ps: { lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', start: 'Options', back: 'Share', ls: 'L', rs: 'R', r3: 'R3', l3: 'L3' },
};

/**
 * Glyph of the pad button that does a match action, the action named by its button in the default
 * (alternative) layout: 'x' = shoot, 'b' = lob. With the classic (PES) layout they swap
 * (game/padLayout.js). Combos ('rb+x') too. Menu buttons (B = back) use padGlyph.
 */
export function actionPadGlyph(btn, isPlayStation = false) {
  return String(btn)
    .split('+')
    .map((part) => padGlyph(padFace(part), isPlayStation))
    .join('<span class="or">+</span>');
}

/**
 * Gamepad button glyph. `btn` is the logical (Xbox-layout) name:
 * a, b, x, y, lb, rb, lt, rt, start, back, ls, rs (right stick), r3, dpad.
 */
export function padGlyph(btn, isPlayStation = false) {
  const b = String(btn).toLowerCase();
  const family = isPlayStation ? 'ps' : 'xbox';
  if (['a', 'b', 'x', 'y'].includes(b)) {
    if (isPlayStation) {
      const psNames = { a: t('Krzyżyk'), b: t('Kółko'), x: t('Kwadrat'), y: t('Trójkąt') };
      return `<span class="pb pb-face pb-ps-${b}" role="img" aria-label="${psNames[b]}"><svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${PS_FACE_SVG[b]}</svg></span>`;
    }
    return `<span class="pb pb-face pb-xb-${b}" role="img" aria-label="${b.toUpperCase()}">${b.toUpperCase()}</span>`;
  }
  if (b === 'dpad') {
    return `<span class="pb pb-dpad" role="img" aria-label="${t('Krzyżak')}"><svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M6.5 1.5h5v5h5v5h-5v5h-5v-5h-5v-5h5z" fill="currentColor"/></svg></span>`;
  }
  if (b === 'ls' || b === 'rs' || b === 'r3' || b === 'l3') {
    const aria = b === 'ls' ? t('Lewy drążek') : b === 'rs' ? t('Prawy drążek') : b.toUpperCase();
    return `<span class="pb pb-stick" role="img" aria-label="${aria}">${PAD_LABELS[family][b]}</span>`;
  }
  if (['lb', 'rb', 'lt', 'rt'].includes(b)) {
    const trig = b === 'lt' || b === 'rt' ? ' pb-trigger' : '';
    return `<span class="pb pb-shoulder${trig}">${PAD_LABELS[family][b]}</span>`;
  }
  if (b === 'start' || b === 'back') {
    return `<span class="pb pb-menu">${PAD_LABELS[family][b]}</span>`;
  }
  return `<span class="pb">${escapeHtml(btn)}</span>`;
}

// Live team names ({ full, short, code, ... }): "Czerwoni" / "Niebiescy" in a friendly, Wisła and the
// visiting club in Twierdza Reymonta (src/game/teamIdentity.js mutates the objects in place)
export const TEAM_NAMES = TEAM_IDENTITY;

export const SLOT_ROLES = [
  { index: 0, code: t('BR'), label: t('Bramkarz'), isGK: true },
  { index: 1, code: t('OBR'), label: t('Obrońca L'), isGK: false },
  { index: 2, code: t('OBR'), label: t('Obrońca P'), isGK: false },
  { index: 3, code: t('POM'), label: t('Pomocnik L'), isGK: false },
  { index: 4, code: t('POM'), label: t('Pomocnik P'), isGK: false },
  { index: 5, code: t('NAP'), label: t('Napastnik'), isGK: false },
];

/** The BLIND FUTBOL draft's filters: its squad has keepers and outfield players, no other positions. */
export const BF_POSITION_FILTERS = [
  { key: 'Wszyscy', label: t('Wszyscy') },
  { key: 'Bramkarze', label: t('Bramkarze') },
  { key: 'Z pola', label: t('Z pola') },
];

export const POSITION_FILTERS = [
  { key: 'Wszyscy', label: t('Wszyscy') },
  { key: 'Bramkarze', label: t('Bramkarze') },
  { key: 'Obrońcy', label: t('Obrońcy') },
  { key: 'Pomocnicy', label: t('Pomocnicy') },
  { key: 'Napastnicy', label: t('Napastnicy') },
];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getPlayerKey(player) {
  if (!player) return '';
  if (player.texKey) return String(player.texKey);
  if (player.idx != null && player.slug) {
    return `${String(player.idx).padStart(2, '0')}_${player.slug}`;
  }
  return String(player.id ?? player.slug ?? player.surname ?? '');
}

export function isGoalkeeperPlayer(player) {
  return Boolean(player && player.pos === 'Bramkarze');
}

export function getPositionMeta(pos) {
  switch (pos) {
    case 'Bramkarze':
      return { code: t('BR'), cls: 'badge-gk', label: t('Bramkarz') };
    case 'Obrońcy':
      return { code: t('OBR'), cls: 'badge-def', label: t('Obrońca') };
    case 'Pomocnicy':
      return { code: t('POM'), cls: 'badge-mid', label: t('Pomocnik') };
    case 'Napastnicy':
      return { code: t('NAP'), cls: 'badge-fwd', label: t('Napastnik') };
    case 'Z pola':
      return { code: t('POLE'), cls: 'badge-mid', label: t('Z pola') };
    default:
      return { code: t('ZAW'), cls: 'badge-mid', label: t('Zawodnik') };
  }
}

export function getOverallRating(player) {
  if (!player) return 70;
  if (typeof player.ovr === 'number') return Math.round(player.ovr);
  if (typeof player.rating === 'number') return Math.round(player.rating);
  const s = player.stats;
  if (!s) return 75;
  const pac = Number(s.pac ?? 72);
  const sho = Number(s.sho ?? 70);
  const pas = Number(s.pas ?? 72);
  const def = Number(s.def ?? 70);
  const gk = Number(s.gk ?? 60);

  switch (player.pos) {
    case 'Bramkarze':
      return Math.round(gk * 0.62 + pas * 0.16 + def * 0.12 + pac * 0.10);
    case 'Obrońcy':
      return Math.round(def * 0.48 + pac * 0.24 + pas * 0.20 + sho * 0.08);
    case 'Pomocnicy':
      return Math.round(pas * 0.40 + pac * 0.24 + sho * 0.18 + def * 0.18);
    case 'Napastnicy':
      return Math.round(sho * 0.46 + pac * 0.32 + pas * 0.16 + def * 0.06);
    default:
      return Math.round((pac + sho + pas + def) / 4);
  }
}

export function formatPlayerNumber(player) {
  if (!player) return '—';
  const raw = String(player.num ?? '').trim();
  return raw ? `#${raw}` : '#—';
}

export function getShirtNumber(player) {
  const raw = String(player?.num ?? '').trim();
  return raw || '—';
}

export function getSurname(player) {
  if (!player) return '';
  if (player.surname) return String(player.surname);
  const display = String(player.display || '');
  const parts = display.split(' ');
  return (parts.length > 1 ? parts.slice(1).join(' ') : display).toUpperCase();
}

export function getTeamPortraitUrl(player, team = 'red') {
  if (!player) return '';
  // Wisła's black third kit (player.kitVariant, one Twierdza match): its own photo set
  if (team !== 'blue' && player.kitVariant === 'black' && String(player.portraitRed || '').includes('/portraits/red/')) {
    return player.portraitRed.replace('/portraits/red/', '/portraits/black/');
  }
  if (team === 'blue' && player.portraitBlue) return player.portraitBlue;
  if (team !== 'blue' && player.portraitRed) return player.portraitRed;
  if (!player.slug) return ''; // no photo to ask for (a request would only come back 404)
  const idxStr = String(player.idx ?? 0).padStart(2, '0');
  const numStr = String(player.num ?? '').trim() || '00';
  const folder = team === 'blue' ? 'blue' : 'red';
  return `${import.meta.env.BASE_URL}assets/portraits/${folder}/${idxStr}_${numStr}_${player.slug}.webp`;
}

export function getGkPortraitUrl(player, gkManifest = null) {
  if (!player) return '';
  if (typeof player.portraitGk === 'string' && player.portraitGk) {
    return player.portraitGk;
  }
  const texKey = getPlayerKey(player);
  if (gkManifest) {
    if (gkManifest.portraitsByTexKey && typeof gkManifest.portraitsByTexKey[texKey] === 'string') {
      return gkManifest.portraitsByTexKey[texKey];
    }
    if (gkManifest.portraitsBySlug && typeof gkManifest.portraitsBySlug[player.slug] === 'string') {
      return gkManifest.portraitsBySlug[player.slug];
    }
    if (gkManifest.portraits) {
      if (typeof gkManifest.portraits[texKey] === 'string') {
        return gkManifest.portraits[texKey];
      }
      if (typeof gkManifest.portraits[player.slug] === 'string') {
        return gkManifest.portraits[player.slug];
      }
      if (typeof gkManifest.portraits[String(player.idx)] === 'string') {
        return gkManifest.portraits[String(player.idx)];
      }
    }
    if (Array.isArray(gkManifest.goalkeepers)) {
      const found = gkManifest.goalkeepers.find(
        (g) => g.texKey === texKey || g.slug === player.slug || g.idx === player.idx
      );
      if (found?.portrait) return found.portrait;
    }
  }
  if (!player.slug) return '';
  const idxStr = String(player.idx ?? 0).padStart(2, '0');
  const numStr = String(player.num ?? '').trim() || '00';
  return `${import.meta.env.BASE_URL}assets/gk/portraits/${idxStr}_${numStr}_${player.slug}.webp`;
}

export function getPlayerPortraitUrl(player, team = 'red', gkManifest = null) {
  if (!player) return '';
  if (isGoalkeeperPlayer(player)) {
    return getGkPortraitUrl(player, gkManifest);
  }
  return getTeamPortraitUrl(player, team);
}

export function normalizeSquadPair(result) {
  if (!result) return { red: [], blue: [] };
  const red = result.red || result.redSquad || [];
  const blue = result.blue || result.blueSquad || [];
  return {
    red: Array.from({ length: 6 }, (_, i) => red[i] ?? null),
    blue: Array.from({ length: 6 }, (_, i) => blue[i] ?? null),
  };
}

export function pickRandomBalancedSquads(roster) {
  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const used = new Set();
  const take = (pool, count) => {
    const picked = [];
    for (const p of pool) {
      const key = getPlayerKey(p);
      if (!used.has(key) && picked.length < count) {
        used.add(key);
        picked.push(p);
      }
    }
    return picked;
  };

  const gks = shuffle(roster.filter((p) => p.pos === 'Bramkarze'));
  const defs = shuffle(roster.filter((p) => p.pos === 'Obrońcy'));
  const mids = shuffle(roster.filter((p) => p.pos === 'Pomocnicy'));
  const fwds = shuffle(roster.filter((p) => p.pos === 'Napastnicy'));
  const all = shuffle(roster);

  const buildOne = () => {
    const squad = [
      ...take(gks, 1),
      ...take(defs, 2),
      ...take(mids, 2),
      ...take(fwds, 1),
    ];
    while (squad.length < 6) {
      const extra = take(all, 1);
      if (!extra.length) break;
      squad.push(extra[0]);
    }
    return Array.from({ length: 6 }, (_, i) => squad[i] ?? null);
  };

  return {
    red: buildOne(),
    blue: buildOne(),
  };
}

export function formatClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
