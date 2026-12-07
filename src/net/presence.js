// "Is anyone playing right now": while the page is open and visible it tells the match server every
// 40 s that it is here and which screen it shows (server/presence.js counts them for /health). The
// id is random, made for this page load and kept in memory only; nothing about the player is sent.
import { resolveOnlineWsUrl } from './onlineClient.js';

const BEAT_MS = 40_000;

/** The server's /health address next to its WebSocket one (…/ws -> …/ws-health behind nginx). */
function beatUrl() {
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

/** @param {() => string} getMode the screen the game shows now (main.js appMode) */
export function startPresence(getMode) {
  const url = beatUrl();
  if (!url) return;
  let id;
  try {
    id = randomId();
  } catch {
    return;
  }
  let timer = null;
  const send = (bye = false) => {
    const u = `${url}?p=${id}&m=${encodeURIComponent(String(getMode() || 'menu'))}${bye ? '&bye=1' : ''}`;
    try {
      // a goodbye must survive the page going away
      if (bye && navigator.sendBeacon?.(u)) return;
      fetch(u, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', keepalive: true }).catch(() => {});
    } catch {
      /* offline: the next beat tries again */
    }
  };
  const start = () => {
    if (timer) return;
    send();
    timer = setInterval(send, BEAT_MS);
  };
  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    send(true);
  };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? start() : stop()));
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', () => document.visibilityState === 'visible' && start());
  if (document.visibilityState === 'visible') start();
}
