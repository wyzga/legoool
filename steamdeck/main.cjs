// HEJ WISŁA GOOOL! na Steam Decka (i każdego Linuksa): okno Electrona bez paska przeglądarki, które otwiera
// grę z gol.wislakrakow.com. Gra w oknie to ta sama gra co na stronie, z tym samym service workerem
// (src/pwa/): nowe wersje przychodzą same z każdym deployem, pakiet offline pobiera się przy pierwszym
// uruchomieniu. "HWGDesktop/<wersja>" w user agencie mówi grze, że to zainstalowana aplikacja (pwa.js
// isDesktopShell): pakiet offline, bez przycisku „Zainstaluj grę”, nowa wersja wczytuje się sama w menu.
//
//   HWG_URL=http://127.0.0.1:4173/ npm start    inna wersja gry (np. vite preview), do testów
//   HWG_DEBUG=1                                  narzędzia deweloperskie pod Ctrl+Shift+I
'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, powerSaveBlocker, session, shell } = require('electron');

const GAME_URL = process.env.HWG_URL || 'https://gol.wislakrakow.com/';
const GAME_ORIGIN = new URL(GAME_URL).origin;
const OFFLINE_PAGE = path.join(__dirname, 'offline.html');
const DEBUG = process.env.HWG_DEBUG === '1';
// what the game may ask for; everything else (camera, microphone, location, notifications…) is refused
const PERMISSIONS = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'screen-wake-lock', 'persistent-storage']);

// the game's sound starts with the first press on the controller (a gamepad button is no "user gesture"
// for the browser's autoplay rule, so a game played only on a controller would stay silent)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// the Steam Deck's GPU (AMD "Van Gogh", Mesa) is fine for WebGL: no software fallback
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.userAgentFallback = `${app.userAgentFallback} HWGDesktop/${app.getVersion()}`;


if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    win = createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

function isGameUrl(url) {
  try {
    return new URL(url).origin === GAME_ORIGIN;
  } catch {
    return false;
  }
}

function isOfflinePage(url) {
  return url.startsWith('file://') && url.includes('offline.html');
}

/** Links out of the game (the club's site, the rules' sources…) go to the system browser. */
function openOutside(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, done, details) => {
    done(PERMISSIONS.has(permission) && isGameUrl(details.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => PERMISSIONS.has(permission) && isGameUrl(origin || ''));

  const win = new BrowserWindow({
    width: 1280,
    height: 800, // the Steam Deck's screen
    minWidth: 800,
    minHeight: 500,
    fullscreen: true,
    show: false,
    backgroundColor: '#06142e',
    title: 'HEJ WISŁA GOOOL!',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: DEBUG,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  win.once('ready-to-show', () => win.show());

  // the screen stays on while the game runs (a match played on the controller alone has no touches)
  const blocker = powerSaveBlocker.start('prevent-display-sleep');
  win.on('closed', () => {
    if (powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker);
  });

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (isGameUrl(url) || isOfflinePage(url)) return;
    e.preventDefault();
    openOutside(url);
  });
  // no internet on the very first start (later starts come out of the service worker's cache): a page
  // that says so and tries again by itself
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ERR_ABORTED: a reload, the worker's hand-over */ || !isGameUrl(url)) return;
    win.loadFile(OFFLINE_PAGE, { query: { url: GAME_URL } }).catch(() => {});
  });
  wc.on('render-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit') wc.loadURL(GAME_URL).catch(() => {});
  });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      wc.reload();
      e.preventDefault();
    } else if (DEBUG && input.control && input.shift && input.key.toLowerCase() === 'i') {
      wc.toggleDevTools();
      e.preventDefault();
    }
  });

  win.loadURL(GAME_URL).catch(() => {}); // a failed load goes to did-fail-load above
  return win;
}
