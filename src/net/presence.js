// "Is anyone playing right now": while the page is open and visible it tells the match server every
// 40 s that it is here and which screen it shows (server/presence.js counts them for /health). The
// id is random, made for this page load and kept in memory only; nothing about the player is sent.
// A change of screen is told at once (the server counts a page entering the match screen as a match
// played, server/presence.js), at most every MIN_GAP_MS.
//
// For the status page (server/statsBook.js) a beat also says which controller is in use (and, online,
// the page's ping); the first beat after loading says what the page runs on (phone / tablet / computer,
// system, browser, browser language, the lighter graphics mode) and whether this is the first visit
// today / ever (the page keeps only the day of its last visit, hwg-last-visit). presenceEvent() reports
// a match begun or ended and a finished training drill. Nothing identifies the player.
import { resolveOnlineWsUrl } from './onlineClient.js';

const BEAT_MS = 40_000;
const WATCH_MS = 1000;
const MIN_GAP_MS = 3000;

/** The server's /health address next to its WebSocket one (…/ws -> …/ws-health behind nginx). */
export function healthUrl() {
  try {
    const u = new URL(resolveOnlineWsUrl());
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    u.pathname = /\/ws\/?$/.test(u.pathname) ? u.pathname.replace(/\/ws\/?$/, '/ws-health') : '/health';
    u.search = '';
    return u.toString();
  } catch {
    return null;
  }
}

function randomId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

const VISIT_KEY = 'hwg-last-visit';

/** What the page runs on, once per page load (server/index.js beatInfo). */
function pageInfo() {
  const ua = navigator.userAgent || '';
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const short = Math.min(screen.width || 0, screen.height || 0);
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const dv = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) || (coarse && short >= 600) ? 'tablet' : coarse || /Mobi|iPhone/.test(ua) ? 'phone' : 'desktop';
  const os = /Android/.test(ua)
    ? 'android'
    : /iPhone|iPad|iPod/.test(ua) || ipad
      ? 'ios'
      : /CrOS/.test(ua)
        ? 'chromeos'
        : /Windows/.test(ua)
          ? 'windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'mac'
            : /Linux/.test(ua)
              ? 'linux'
              : 'other';
  const br = /SamsungBrowser/.test(ua)
    ? 'samsung'
    : /Edg\//.test(ua)
      ? 'edge'
      : /OPR\/|Opera/.test(ua)
        ? 'opera'
        : /Firefox|FxiOS/.test(ua)
          ? 'firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'chrome'
            : /Safari|\bHWGiOS\//.test(ua) // the iOS app (ios/): WKWebView, no "Safari" in its user agent
              ? 'safari'
              : 'other';
  const lg = String(navigator.language || '')
    .slice(0, 2)
    .toLowerCase();
  // first visit today / ever: only the day of the last visit is kept (a page with any saved setting
  // was here before this key existed)
  let fd = 1;
  let nw = 1;
  try {
    const day = new Date().toLocaleDateString('sv-SE');
    const last = localStorage.getItem(VISIT_KEY);
    nw = last == null && localStorage.length === 0 ? 1 : 0;
    fd = last === day ? 0 : 1;
    localStorage.setItem(VISIT_KEY, day);
  } catch {
    /* no storage: every page load counts as a first visit today */
  }
  return `&i=1&dv=${dv}&os=${os}&br=${br}&lg=${/^[a-z]{2}$/.test(lg) ? lg : ''}${fd ? '&fd=1' : ''}${nw ? '&nw=1' : ''}`;
}

let sendEvent = null;

/**
 * Something the status page counts (server/statsBook.js pageEvent): 'ms' a match begun { k, df, hd },
 * 'me' a match ended { k, df, gf, ga }, 'tr' a training drill finished { dr, pt }.
 */
export function presenceEvent(ev, params = {}) {
  sendEvent?.(ev, params);
}

/**
 * @param {() => string} getMode the screen the game shows now (main.js appMode)
 * @param {{ getController?: () => string | null, getPing?: () => number | null, lowEnd?: boolean }} [o]
 */
export function startPresence(getMode, { getController = null, getPing = null, lowEnd = false } = {}) {
  const url = healthUrl();
  if (!url) return;
  let id;
  try {
    id = randomId();
  } catch {
    return;
  }
  let info = null; // the first beat carries what the page runs on
  try {
    info = pageInfo() + (lowEnd ? '&lo=1' : '');
  } catch {
    info = '&i=1';
  }
  const extra = () => {
    let s = '';
    try {
      const c = getController?.();
      if (c) s += `&c=${encodeURIComponent(c)}`;
      if (String(getMode() || '').startsWith('online')) {
        const pg = getPing?.();
        if (Number.isFinite(pg) && pg >= 0) s += `&pg=${Math.round(pg)}`;
      }
    } catch {
      /* the beat goes without it */
    }
    if (info) {
      s += info;
      info = null;
    }
    return s;
  };
  const get = (u) => {
    try {
      fetch(u, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', keepalive: true }).catch(() => {});
    } catch {
      /* offline */
    }
  };
  sendEvent = (ev, params) => {
    const q = Object.entries(params)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('');
    get(`${url}?p=${id}&m=${encodeURIComponent(String(getMode() || 'menu'))}&ev=${encodeURIComponent(ev)}${q}`);
  };
  let timer = null;
  let watch = null;
  let sentMode = null;
  let sentAt = 0;
  const mode = () => String(getMode() || 'menu');
  const send = (bye = false) => {
    sentMode = mode();
    sentAt = Date.now();
    const u = `${url}?p=${id}&m=${encodeURIComponent(sentMode)}${extra()}${bye ? '&bye=1' : ''}`;
    try {
      // a goodbye must survive the page going away
      if (bye && navigator.sendBeacon?.(u)) return;
    } catch {
      /* the fetch below */
    }
    get(u);
  };
  const start = () => {
    if (timer) return;
    send();
    timer = setInterval(() => send(), BEAT_MS);
    watch = setInterval(() => {
      if (mode() === sentMode || Date.now() - sentAt < MIN_GAP_MS) return;
      send();
      clearInterval(timer); // the next regular beat a full BEAT_MS later
      timer = setInterval(() => send(), BEAT_MS);
    }, WATCH_MS);
  };
  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    clearInterval(watch);
    timer = null;
    watch = null;
    send(true);
  };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? start() : stop()));
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', () => document.visibilityState === 'visible' && start());
  if (document.visibilityState === 'visible') start();
}
