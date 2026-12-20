// Installable app (PWA), the page side: registers the service worker (src/pwa/sw.js, built to sw.js under
// the base path, or as /sw.js on a domain that serves the game at its root), keeps the browser's install
// prompt for the "Zainstaluj grę" button, tells the start screen when a new version waits and, in the
// installed app (home-screen PWA, the Android or the iOS app), downloads the offline pack. Imported early by
// main.js: `beforeinstallprompt` can fire before the game has loaded, and a prompt nobody listened for is gone.
//
// State for the UI (subscribe() calls back on every change):
//   canInstall    the browser offered an install prompt (Chrome / Edge / Samsung Internet on Android, desktop)
//   iosHint       iPhone / iPad Safari, not installed: no prompt exists, show "Udostępnij → Do ekranu początkowego"
//   installed     running as the installed app, or just installed from here
//   updateReady   a new service worker waits: "Nowa wersja – odśwież" (applyUpdate reloads into it)
//   offline       the offline pack's first download: { phase: 'downloading' | 'ready' | 'paused', done, total }

const UPDATE_CHECK_MS = 30 * 60 * 1000; // an app left open (installed games often are) looks for a deploy this often
const PACK_START_MS = 6000; // the offline pack waits this long after the worker is ready (the game's own loading first)
const PACK_FLAG = 'hwg-offline-pack'; // localStorage: 'ready' once the whole pack was in the cache
const PACK_TWA = 'hwg-twa'; // sessionStorage: this tab was opened by the Android app (Trusted Web Activity)
const PACK_WORKERS = 4;
const PACK_DONE_SHOW_MS = 6000; // "Gotowa do gry bez internetu" stays this long
// the desktop app (isDesktopShell): a new version found this soon after the start goes in at once (the
// player is still at the white star or the intro cards, no match yet); later, in the start menu
const DESKTOP_EARLY_UPDATE_MS = 15000;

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
  // offline pack of the installed app: null, or { phase: 'downloading' | 'ready' | 'paused', done, total } (bytes)
  offline: null,
};

const mq = (q) => Boolean(window.matchMedia?.(q).matches);

/**
 * The desktop app (steamdeck/: Electron on the Steam Deck and other Linux machines) opens this page with
 * "HWGDesktop/<version>" in its user agent. It counts as the installed app (the offline pack, no install
 * button) and takes a new version by itself, in the start menu (startScreen.js).
 */
export function isDesktopShell() {
  try {
    return /\bHWGDesktop\//.test(navigator.userAgent || '');
  } catch {
    return false;
  }
}

/**
 * The iOS app (ios/: a WKWebView on gol.wislakrakow.com, App Store) adds "HWGiOS/<version>" to its user
 * agent. It counts as the installed app: the offline pack (its domain is an App-Bound Domain, so the service
 * worker runs there), no install button and no "add to the home screen" hint (mobileFullscreen.js).
 */
export function isIosShell() {
  try {
    return /\bHWGiOS\//.test(navigator.userAgent || '');
  } catch {
    return false;
  }
}

export function isStandaloneApp() {
  // a browser tab put full screen by mobileFullscreen.js (Fullscreen API) matches display-mode: fullscreen
  // in Chrome too: that tab is not the installed app and keeps its install button
  const tabFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  return (
    isDesktopShell() ||
    isIosShell() ||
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
    if (isDesktopShell() && performance.now() < DESKTOP_EARLY_UPDATE_MS) applyUpdate();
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

/** The Android app (Trusted Web Activity) opened this tab: its first page load has an android-app:// referrer. */
function openedByAndroidApp() {
  try {
    if (document.referrer.startsWith('android-app://')) sessionStorage.setItem(PACK_TWA, '1');
    return sessionStorage.getItem(PACK_TWA) === '1';
  } catch {
    return document.referrer.startsWith('android-app://');
  }
}

function readFlag() {
  try {
    return localStorage.getItem(PACK_FLAG);
  } catch {
    return null;
  }
}

function writeFlag(v) {
  try {
    localStorage.setItem(PACK_FLAG, v);
  } catch {
    /* private mode: the pack is checked again next start anyway */
  }
}

/** The worker's list of the offline pack: [{ url, bytes, cached }], or null (no answer). */
function askPackList(worker) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 8000);
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve(Array.isArray(e.data?.files) ? e.data.files : null);
    };
    try {
      worker.postMessage({ type: 'offline-pack-list' }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

let packRunning = false;
let packDoneTimer = 0;
// Never during a match: 46 MB through the page (network, disk writes, GC) made the Android app stutter badly
// in its first minutes. The first start downloads it all behind the loading screen (downloadOfflinePackNow);
// what is left after that (skipped, a deploy's changed files) goes on only while the start menu is up.
let packAllowed = false; // the start menu is up (setOfflinePackAllowed)
let packArmed = false; // the start delay is over (startOfflinePack)
let packRerun = false; // allowed again while the last run was still winding down
let packForeground = null; // the loading screen's download: { skipped, onProgress }

/** The start menu is up (true) or gone (false): the offline pack carries on, or stops after the files in flight. */
export function setOfflinePackAllowed(on) {
  packAllowed = !!on;
  if (!packAllowed || !packArmed) return;
  if (packRunning) packRerun = true;
  else runOfflinePack();
}

/** The installed app's first start (no complete pack yet, online): the loading screen downloads the game first. */
export function offlinePackPending() {
  if (import.meta.env.DEV || typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (!(state.installed || openedByAndroidApp()) || navigator.onLine === false) return false;
  return readFlag() !== 'ready';
}

/** The service worker that controls this page, waiting for it up to `ms` (the very first start installs it now). */
function controllerWithin(ms) {
  const now = navigator.serviceWorker?.controller;
  if (now || !navigator.serviceWorker) return Promise.resolve(now || null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(navigator.serviceWorker.controller || null), ms);
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        clearTimeout(timer);
        resolve(navigator.serviceWorker.controller || null);
      },
      { once: true }
    );
  });
}

/**
 * The loading screen's download of the whole pack: onProgress(done, total) in bytes. Resolves true when the
 * game is all in the cache, false when it stopped (no worker, offline, a failed file, skip()): the menu then
 * finishes it in the background. Returns { done: Promise<boolean>, skip() }.
 */
export function downloadOfflinePackNow(onProgress) {
  const fg = { skipped: false, onProgress };
  const done = (async () => {
    const worker = await controllerWithin(15000);
    if (!worker || fg.skipped) return false;
    packForeground = fg;
    try {
      return await runOfflinePack();
    } finally {
      packForeground = null;
    }
  })();
  return {
    done,
    skip() {
      fg.skipped = true;
    },
  };
}

/**
 * Offline pack (installed app only): every file the game can load goes into the worker's cache, so the
 * app starts and plays without a network (online modes excepted). The files are fetched through the
 * worker, which stores them (assetFirst); an interrupted download carries on at the next start or when
 * the network comes back. After a deploy only the changed files are missing: those load quietly.
 */
async function runOfflinePack() {
  const worker = navigator.serviceWorker?.controller;
  const fg = packForeground;
  if (packRunning || !(fg || packAllowed) || !worker || navigator.onLine === false) return false;
  packRunning = true;
  packRerun = false;
  const keepGoing = () => (fg ? !fg.skipped : packAllowed);
  try {
    navigator.storage?.persist?.().catch(() => {}); // keep Android from clearing the cache when space runs low
    const files = await askPackList(worker);
    if (!files) return false;
    const total = files.reduce((s, f) => s + (f.bytes || 0), 0);
    let done = files.reduce((s, f) => s + (f.cached ? f.bytes || 0 : 0), 0);
    const queue = files.filter((f) => !f.cached);
    if (!queue.length) {
      writeFlag('ready');
      if (state.offline?.phase === 'paused') set({ offline: null });
      return true;
    }
    // the first download shows its progress; after a deploy the few changed files load quietly
    const visible = readFlag() !== 'ready';
    if (visible) set({ offline: { phase: 'downloading', done, total } });
    let failed = 0;
    let lastShown = 0;
    fg?.onProgress?.(done, total);
    const show = () => {
      fg?.onProgress?.(done, total);
      if (!visible || Date.now() - lastShown < 250) return;
      lastShown = Date.now();
      set({ offline: { phase: 'downloading', done, total } });
    };
    const pull = async () => {
      while (queue.length && keepGoing()) {
        const f = queue.shift();
        try {
          // no-cache: revalidated (304 when unchanged), never an old copy out of the HTTP cache
          const res = await fetch(f.url, { cache: 'no-cache' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await res.blob(); // the worker stores its own copy (a blob stays off the JS heap, unlike an ArrayBuffer)
          done += f.bytes || 0;
          show();
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: PACK_WORKERS }, pull));
    if (queue.length) return false; // stopped: a match started, or the loading screen was skipped
    if (failed) {
      if (visible) set({ offline: { phase: 'paused', done, total } });
      return false;
    }
    writeFlag('ready');
    if (visible) {
      set({ offline: { phase: 'ready', done: total, total } });
      clearTimeout(packDoneTimer);
      packDoneTimer = setTimeout(() => {
        if (state.offline?.phase === 'ready') set({ offline: null });
      }, PACK_DONE_SHOW_MS);
    }
    return true;
  } finally {
    packRunning = false;
    if (packRerun && packAllowed) setTimeout(() => runOfflinePack(), 0);
  }
}

function startOfflinePack() {
  if (!(state.installed || openedByAndroidApp())) return; // a browser tab: no 40 MB unasked
  const go = () =>
    setTimeout(() => {
      packArmed = true;
      runOfflinePack();
    }, PACK_START_MS);
  if (navigator.serviceWorker.controller) go();
  else navigator.serviceWorker.addEventListener('controllerchange', go, { once: true }); // first install
  window.addEventListener('online', () => runOfflinePack());
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  let reg;
  // a domain that serves the game at its root (gol.wislakrakow.com): the page is "/", outside the base
  // path, so the worker must own "/" (nginx serves the build's sw.js as /sw.js); an older server without
  // it falls back to the worker of the base path (no offline start there)
  if (base !== '/' && !window.location.pathname.startsWith(base)) {
    try {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    } catch {
      reg = null;
    }
  }
  try {
    if (!reg) reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  } catch (err) {
    console.warn('[pwa] service worker registration failed', err);
    return;
  }
  trackWaiting(reg);
  startOfflinePack();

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
