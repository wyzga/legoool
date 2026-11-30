// Mobile: full screen + landscape, in the menus and in the match.
// Browsers only allow requestFullscreen() inside a user gesture, so we ask on the very first tap
// (and on every later one while the page isn't full screen, e.g. after a swipe out of it), then lock
// the screen sideways. Where the lock is not available (iPhone Safari, browsers without the API) a phone
// held upright gets a full-screen "Obróć telefon poziomo" card instead (CSS, .wl-rotate) and an offline
// match pauses (onPhonePortrait). Tablets keep both orientations.
// iPhone Safari has no element Fullscreen API: there we show a one-time hint to add the game to the
// home screen (manifest.webmanifest + apple-mobile-web-app-capable give a chrome-less app from there).

const isTouchDevice = () =>
  (navigator.maxTouchPoints || 0) > 0 && window.matchMedia?.('(pointer: coarse)').matches;

const isStandalone = () =>
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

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
      <strong>Obróć telefon poziomo</strong>
      <span class="wl-rotate-sub">Gra na telefonie działa w poziomie</span>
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
    'Pełny ekran: stuknij „Udostępnij”, potem „Do ekranu początkowego” i uruchom grę z ikony.';
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 9000);
}

// ---------------------------------------------------------------------------------------------------
// Menus on a phone held sideways: the screens are laid out for a window at least ~600 px tall (start,
// draft, Twierdza, online lobby, modals). Below that their compact rules stack everything into one tall
// scrolling column with desktop-sized type. Instead, while a menu is up, the page lays itself out as a
// MENU_VIEWPORT_H px tall window (meta viewport width) and the browser scales it down to the screen:
// the same landscape layout as on a laptop, just smaller. The match keeps width=device-width (HUD and
// touch controls are sized for the phone).
// ---------------------------------------------------------------------------------------------------
const DEFAULT_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
const MENU_VIEWPORT_H = 600;
const vp = { content: DEFAULT_VIEWPORT, scale: 1, inMenu: null };

function applyViewport() {
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta || !isTouchDevice()) return;
  // visible size in device-width CSS px (undo our own scale)
  const dw = window.innerWidth * vp.scale;
  const dh = window.innerHeight * vp.scale;
  let content = DEFAULT_VIEWPORT;
  let scale = 1;
  if (vp.inMenu && dw > dh && dh > 0 && dh < MENU_VIEWPORT_H - 20) {
    const w = Math.round(Math.min(1500, Math.max(1100, (MENU_VIEWPORT_H * dw) / dh)) / 10) * 10;
    scale = Math.round((dw / w) * 10000) / 10000;
    content = `width=${w}, initial-scale=${scale}, minimum-scale=${scale}, maximum-scale=${scale}, user-scalable=no, viewport-fit=cover`;
  }
  if (content === vp.content) return;
  vp.content = content;
  vp.scale = scale;
  meta.setAttribute('content', content);
}

/**
 * Call every frame (cheap): inMenu = a menu screen is up (not the match / intro). Switches the layout
 * viewport when that changes; window resizes (rotation, URL bar) re-check on their own.
 */
export function syncMenuViewport(inMenu) {
  if (vp.inMenu === inMenu) return;
  if (vp.inMenu === null && isTouchDevice()) {
    window.addEventListener('resize', applyViewport, { passive: true });
    window.addEventListener('orientationchange', applyViewport, { passive: true });
  }
  vp.inMenu = inMenu;
  applyViewport();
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
