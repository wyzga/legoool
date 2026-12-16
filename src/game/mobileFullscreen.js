// Mobile: full screen + landscape, in the menus and in the match.
// Browsers only allow requestFullscreen() inside a user gesture, so we ask on the very first tap
// (and on every later one while the page isn't full screen, e.g. after a swipe out of it), then lock
// the screen sideways. Where the lock is not available (iPhone Safari, browsers without the API) a phone
// held upright gets a full-screen "Obróć telefon poziomo" card instead (CSS, .wl-rotate) and an offline
// match pauses (onPhonePortrait). Tablets keep both orientations.
// iPhone Safari has no element Fullscreen API: there we show a one-time hint to add the game to the
// home screen (manifest.webmanifest + apple-mobile-web-app-capable give a chrome-less app from there).

import { t } from '../i18n.js';
import { isIosShell } from '../pwa/pwa.js';

const isTouchDevice = () =>
  (navigator.maxTouchPoints || 0) > 0 && window.matchMedia?.('(pointer: coarse)').matches;

// the iOS app (ios/) is full screen and landscape by itself, though its page reports display-mode: browser
const isStandalone = () =>
  isIosShell() ||
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

/**
 * iPhone / iPod (any browser there is WebKit): no element Fullscreen API, so the only way to a game without
 * the browser bars is the home-screen app. Returns 'safari' | 'chrome' | 'other' (whose menu the steps point
 * at), or null where full screen works (Android, iPad, a computer) or the app is already installed.
 */
export function iosFullscreenHelp() {
  if (typeof navigator === 'undefined' || isStandalone()) return null;
  const el = document.documentElement;
  if (el.requestFullscreen || el.webkitRequestFullscreen) return null;
  const ua = navigator.userAgent || '';
  if (!/iPhone|iPod|iPad/.test(ua) && !(/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1)) return null;
  if (/CriOS/.test(ua)) return 'chrome';
  if (/FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)) return 'other';
  return /Safari\//.test(ua) ? 'safari' : 'other';
}

/** A phone held upright (the short side under ~540 px): the game is played sideways. */
export const PHONE_PORTRAIT_MQ = '(orientation: portrait) and (max-width: 540px) and (pointer: coarse)';

function requestFs() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return Promise.reject(new Error('no-fullscreen-api'));
  try {
    const r = req.call(el, { navigationUI: 'hide' });
    return r && typeof r.then === 'function' ? r : Promise.resolve();
  } catch (err) {
    return Promise.reject(err);
  }
}

function lockLandscape() {
  try {
    const p = screen.orientation?.lock?.('landscape');
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* not supported (iOS): the rotate card covers an upright phone instead */
  }
}

const ROTATE_ICON =
  '<svg viewBox="0 0 64 64" aria-hidden="true"><rect class="wl-rot-phone" x="20" y="8" width="24" height="44" rx="4"/><path class="wl-rot-arrow" d="M50 40a20 20 0 0 1-14 14" /><path class="wl-rot-arrow" d="M36 50l0 5 5 -1"/></svg>';

function installRotateCard() {
  const el = document.createElement('div');
  el.className = 'wl-rotate';
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div class="wl-rotate-card">
      <span class="wl-rotate-ico">${ROTATE_ICON}</span>
      <strong>${t('Obróć telefon poziomo')}</strong>
      <span class="wl-rotate-sub">${t('Gra na telefonie działa w poziomie')}</span>
    </div>`;
  document.body.appendChild(el);
  return el;
}

function showHomeScreenHint() {
  try {
    if (localStorage.getItem('wl-fs-hint') === '1') return;
    localStorage.setItem('wl-fs-hint', '1');
  } catch {
    /* storage blocked: show it anyway, it is dismissible */
  }
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText = [
    'position:fixed',
    'left:50%',
    'bottom:max(16px, env(safe-area-inset-bottom))',
    'transform:translateX(-50%)',
    'z-index:9999',
    'max-width:min(92vw, 420px)',
    'padding:12px 16px',
    'background:#0a1f44',
    'color:#fff',
    'border-left:4px solid #c8102e',
    'font:600 14px/1.35 system-ui, sans-serif',
    'box-shadow:0 8px 24px rgba(0,0,0,.45)',
  ].join(';');
  el.textContent =
    t('Pełny ekran: stuknij „Udostępnij”, potem „Do ekranu początkowego” i uruchom grę z ikony.');
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 9000);
}

// ---------------------------------------------------------------------------------------------------
// Mobile landscape menus: always keep the native `width=device-width` viewport so mobile browsers
// never zoom / clip menus on dynamic viewport mutations and all `@media (max-height: 540px)` rules
// apply consistently across Start, Draft, Twierdza, Online, Pause, Summary and Match HUD.
// ---------------------------------------------------------------------------------------------------
const DEFAULT_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
let viewportEnsured = false;

/** Kept for callers (main.js): guarantees native device-width viewport on touch devices. */
export function syncMenuViewport(_inMenu) {
  if (viewportEnsured || !isTouchDevice()) return;
  viewportEnsured = true;
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta && meta.getAttribute('content') !== DEFAULT_VIEWPORT) {
    meta.setAttribute('content', DEFAULT_VIEWPORT);
  }
}

/** cb(true) when a phone is turned upright (the rotate card is up), cb(false) when it is sideways again. */
export function onPhonePortrait(cb) {
  const mq = window.matchMedia?.(PHONE_PORTRAIT_MQ);
  if (!mq) return () => {};
  const h = () => cb(mq.matches);
  mq.addEventListener?.('change', h);
  return () => mq.removeEventListener?.('change', h);
}

export function installMobileFullscreen() {
  if (!isTouchDevice()) return () => {};
  const card = installRotateCard();
  const cleanups = [() => card.remove()];

  if (isStandalone()) {
    lockLandscape(); // installed app: the manifest asks for landscape already; the lock covers older Androids
    return () => cleanups.forEach((f) => f());
  }

  const hasApi = Boolean(
    document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen
  );
  if (!hasApi) {
    // iPhone Safari: no API — one-time hint on the first tap
    const once = () => showHomeScreenHint();
    window.addEventListener('pointerup', once, { once: true, capture: true });
    cleanups.push(() => window.removeEventListener('pointerup', once, { capture: true }));
    return () => cleanups.forEach((f) => f());
  }

  let busy = false;
  const onGesture = () => {
    if (fsElement() || busy) return;
    busy = true;
    requestFs()
      .then(lockLandscape)
      .catch(() => {})
      .finally(() => {
        busy = false;
      });
  };
  // pointerup/touchend/click count as user activation in all mobile browsers: the first tap anywhere
  for (const type of ['pointerup', 'touchend', 'click']) {
    window.addEventListener(type, onGesture, { capture: true, passive: true });
    cleanups.push(() => window.removeEventListener(type, onGesture, { capture: true }));
  }
  return () => cleanups.forEach((f) => f());
}
