// Mobile: force full screen + landscape.
// Browsers only allow requestFullscreen() inside a user gesture, so we ask on every tap
// while the page isn't full screen (also after the player swipes out of it).
// iPhone Safari has no element Fullscreen API: there we show a one-time hint to add the
// game to the home screen (manifest.webmanifest + apple-mobile-web-app-capable give a
// chrome-less full-screen app from there).

const isTouchDevice = () =>
  (navigator.maxTouchPoints || 0) > 0 && window.matchMedia?.('(pointer: coarse)').matches;

const isStandalone = () =>
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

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
    /* not supported (iOS) — the touch layer shows the rotate hint instead */
  }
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

export function installMobileFullscreen() {
  if (!isTouchDevice() || isStandalone()) return () => {};

  const hasApi = Boolean(
    document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen
  );
  if (!hasApi) {
    // iPhone Safari: no API — one-time hint on the first tap
    const once = () => showHomeScreenHint();
    window.addEventListener('pointerup', once, { once: true, capture: true });
    return () => window.removeEventListener('pointerup', once, { capture: true });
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
  // pointerup/touchend count as user activation in all mobile browsers
  window.addEventListener('pointerup', onGesture, { capture: true, passive: true });
  window.addEventListener('touchend', onGesture, { capture: true, passive: true });
  return () => {
    window.removeEventListener('pointerup', onGesture, { capture: true });
    window.removeEventListener('touchend', onGesture, { capture: true });
  };
}
