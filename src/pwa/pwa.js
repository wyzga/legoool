// Installable app (PWA), the page side: registers the service worker (src/pwa/sw.js, built to sw.js under
// the base path), keeps the browser's install prompt for the "Zainstaluj grę" button and tells the start
// screen when a new version waits. Imported early by main.js: `beforeinstallprompt` can fire before the
// game has loaded, and a prompt nobody listened for is gone.
//
// State for the UI (subscribe() calls back on every change):
//   canInstall    the browser offered an install prompt (Chrome / Edge / Samsung Internet on Android, desktop)
//   iosHint       iPhone / iPad Safari, not installed: no prompt exists, show "Udostępnij → Do ekranu początkowego"
//   installed     running as the installed app, or just installed from here
//   updateReady   a new service worker waits: "Nowa wersja – odśwież" (applyUpdate reloads into it)

const UPDATE_CHECK_MS = 30 * 60 * 1000; // an app left open (installed games often are) looks for a deploy this often

const listeners = new Set();
let deferredPrompt = null;
let waitingWorker = null;
let updateRequested = false; // this tab clicked "odśwież" (another tab's click must not reload a match here)
let reloading = false;

const state = {
  canInstall: false,
  iosHint: false,
  installed: false,
  updateReady: false,
};

const mq = (q) => Boolean(window.matchMedia?.(q).matches);

export function isStandaloneApp() {
  // a browser tab put full screen by mobileFullscreen.js (Fullscreen API) matches display-mode: fullscreen
  // in Chrome too: that tab is not the installed app and keeps its install button
  const tabFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  return (
    (mq('(display-mode: fullscreen)') && !tabFullscreen) ||
    mq('(display-mode: standalone)') ||
    mq('(display-mode: minimal-ui)') ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  // iPadOS 13+ reports itself as a Mac: tell it apart by the touch screen
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  // Chrome / Firefox / Edge on iOS can add to the home screen too (iOS 16.4+), but through their own menus
  return ios && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
}

function set(patch) {
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    if (state[k] !== v) {
      state[k] = v;
      changed = true;
    }
  }
  if (!changed) return;
  const snapshot = getPwaState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (err) {
      console.warn('[pwa] listener failed', err);
    }
  });
}

export function getPwaState() {
  return { ...state };
}

/** cb(state) now and on every change; returns the unsubscribe function. */
export function subscribePwa(cb) {
  listeners.add(cb);
  cb(getPwaState());
  return () => listeners.delete(cb);
}

/** Opens the browser's install dialog (only after a user gesture, i.e. from the button's click). */
export async function promptInstall() {
  const prompt = deferredPrompt;
  if (!prompt) return false;
  deferredPrompt = null; // a prompt can be shown once
  set({ canInstall: false });
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice?.outcome === 'accepted') {
      set({ installed: true });
      return true;
    }
  } catch (err) {
    console.warn('[pwa] install prompt failed', err);
  }
  return false;
}

/** "Nowa wersja – odśwież": hands over to the waiting worker, the page reloads when it takes control. */
export function applyUpdate() {
  updateRequested = true;
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'skip-waiting' });
    // the controllerchange reload below; a fallback in case the event never comes
    setTimeout(() => reloadOnce(), 3000);
  } else {
    reloadOnce();
  }
}

function reloadOnce() {
  if (reloading) return;
  reloading = true;
  window.location.reload();
}

function trackWaiting(reg) {
  const offer = (worker) => {
    // an update only when a worker already runs this page (the very first install is not "new")
    if (!worker || !navigator.serviceWorker.controller) return;
    waitingWorker = worker;
    set({ updateReady: true });
  };
  if (reg.waiting) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker);
    });
  });
}

/** Files the page fetched before the worker took control: the worker copies them into its cache. */
function sendLoadedUrls(worker) {
  try {
    const base = new URL(import.meta.env.BASE_URL, window.location.href).href;
    const urls = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => u.startsWith(`${base}assets/`));
    if (urls.length) worker.postMessage({ type: 'cache-urls', urls: [...new Set(urls)] });
  } catch {
    /* nothing to hand over */
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  let reg;
  try {
    reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  } catch (err) {
    console.warn('[pwa] service worker registration failed', err);
    return;
  }
  trackWaiting(reg);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // only a hand-over the player asked for in this tab reloads (the first install just claims the page;
    // another tab keeps running on the new worker, its own files are all loaded already)
    if (updateRequested) reloadOnce();
    else set({ updateReady: false });
  });

  // first visit: once the worker is active, hand it what the loading screen already downloaded (the
  // stadium, the kits, the sounds), so the next start works offline; repeated after the game is in
  // (the start screen's own files load late)
  navigator.serviceWorker.ready.then((ready) => {
    if (!ready.active) return;
    sendLoadedUrls(ready.active);
    setTimeout(() => sendLoadedUrls(ready.active), 15000);
  });

  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_MS) return;
    lastCheck = Date.now();
    reg.update().catch(() => {});
  });
}

export function initPwa() {
  if (typeof window === 'undefined') return;
  const installed = isStandaloneApp();
  set({ installed, iosHint: !installed && isIosSafari() });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // no mini-infobar: the start screen has its own button
    deferredPrompt = e;
    set({ canInstall: !state.installed });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    set({ installed: true, canInstall: false, iosHint: false });
  });
  // the installed app opened from here (Chrome switches display-mode without a reload on desktop)
  for (const q of ['(display-mode: fullscreen)', '(display-mode: standalone)']) {
    window.matchMedia?.(q).addEventListener?.('change', () => {
      if (isStandaloneApp()) set({ installed: true, canInstall: false, iosHint: false });
    });
  }

  if (import.meta.env.DEV) return; // dev server: no worker (it would cache Vite's modules)
  if (document.readyState === 'complete') registerServiceWorker();
  else window.addEventListener('load', () => registerServiceWorker(), { once: true });
}
