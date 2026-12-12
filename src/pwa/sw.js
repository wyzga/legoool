/* eslint-env serviceworker */
// HEJ WISŁA GOOOL! — service worker (installable app + offline play).
// Not bundled by Vite: vite.config.js (pwaServiceWorker) copies this file to dist/sw.js at build time and
// fills in SW_CONFIG below with the build's facts:
//   version / build  package.json "version" + the commit (cache names)
//   base             the build's base path (/hejwislagoool/): where its files live
//   shell            the app shell: '' (index.html = the scope URL), the manifest and every hashed JS/CSS file
//   revs             public/assets/** -> short content hash (runtime-cache keys; an unchanged GLB survives a deploy)
//   sizes            public/assets/** -> bytes (the offline pack's progress)
//
// Two places: SCOPE is where the page (index.html) is served, FILES where the build's files are. Under the
// base path (web.wyzga.com/hejwislagoool/) they are the same. A domain that serves the game at its root
// (gol.wislakrakow.com, hejwislagoool.pl) registers this worker as /sw.js (nginx) with scope "/": the page
// is "/" there, the files stay under /hejwislagoool/ (and "/assets/…", the root manifest's icons, are the
// same files).
//
// Strategies:
//   the page (index.html)      network first (a new deploy shows up at once), the cached shell when offline
//   shell files                precache, cache first (hashed names never change)
//   assets/**                  cache first, filled on first use (and from what the page loaded before the SW
//                              took over, see the 'cache-urls' message)
//   everything else            not touched: cross-origin, non-GET, the WebSocket (/ws), /ws-health, pad.html
//
// Offline pack (the installed app, src/pwa/pwa.js): 'offline-pack-list' answers which public/assets files
// the game can use and which of them are cached; the page then fetches the missing ones through this worker
// (assetFirst stores them), so the whole game runs without a network afterwards.
//
// A new version waits (no skipWaiting on its own): the page shows "Nowa wersja – odśwież", the click sends
// 'skip-waiting', the page reloads on controllerchange. Old caches of this scope go on activate; an asset
// whose content hash did not change is carried over to the new asset cache instead of re-downloaded.

const SW_CONFIG = __SW_CONFIG__;

const SCOPE = new URL(self.registration.scope);
const FILES = (() => {
  const base = SW_CONFIG.base || '/';
  if (!base.startsWith('/') || SCOPE.pathname.startsWith(base)) return SCOPE;
  return new URL(base, SCOPE.origin);
})();
// prod (/hejwislagoool/) and test (/hejwislagoool-test/) share an origin, so the cache names carry the scope
const PREFIX = `hwg${SCOPE.pathname}`;
const SHELL_CACHE = `${PREFIX}shell-v${SW_CONFIG.version}+${SW_CONFIG.build || 'dev'}`;
const ASSET_CACHE = `${PREFIX}assets-v${SW_CONFIG.version}+${SW_CONFIG.build || 'dev'}`;
const INDEX_URL = SCOPE.href;
const NAV_TIMEOUT_MS = 6000; // a stalled network (stadium wifi) falls back to the cached shell after this
const NEVER = new Set(['sw.js', 'ws', 'ws-health']);
// not part of the offline pack: link-preview images (og:image), never loaded by the game itself
const PACK_SKIP = /^assets\/keyart\//;

const SHELL_URLS = new Set(SW_CONFIG.shell.map((rel) => (rel === '' ? INDEX_URL : new URL(rel, FILES).href)));

/** This scope's own caches (a worker at "/" must not touch those of a worker at /hejwislagoool/). */
const ownCache = (name) => name.startsWith(PREFIX) && /^(shell|assets)-v/.test(name.slice(PREFIX.length));

function isIndex(url) {
  return url.origin === SCOPE.origin && (url.pathname === SCOPE.pathname || url.pathname === `${SCOPE.pathname}index.html`);
}

/** Path of a build file ('assets/ball.glb', 'manifest.webmanifest'), or null for anything else. */
function relPath(url) {
  if (url.origin !== SCOPE.origin) return null;
  if (url.pathname.startsWith(FILES.pathname)) return url.pathname.slice(FILES.pathname.length);
  if (FILES !== SCOPE && url.pathname.startsWith(SCOPE.pathname)) {
    // a site-root domain's "/assets/…" (nginx serves the base's files there)
    const rel = url.pathname.slice(SCOPE.pathname.length);
    return rel.startsWith('assets/') ? rel : null;
  }
  return null;
}

/** Runtime-cache key: a public asset with its content hash (?rev=, one key whichever URL asked), any other file as it is. */
function assetKey(url) {
  const rel = relPath(url);
  const rev = rel && SW_CONFIG.revs[rel];
  if (!rev) return url.origin + url.pathname + url.search;
  return `${new URL(rel, FILES).href}?rev=${rev}`;
}

const cacheable = (res) => res && res.status === 200 && res.type === 'basic';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        [...SHELL_URLS].map(async (url) => {
          // index.html past the HTTP cache (it is the one file a deploy rewrites in place)
          const req = new Request(url, { cache: url === INDEX_URL ? 'no-cache' : 'default' });
          const res = await fetch(req);
          if (!cacheable(res)) throw new Error(`precache ${url}: HTTP ${res.status}`);
          await cache.put(url, res);
        })
      );
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = (await caches.keys()).filter(ownCache);
      const fresh = await caches.open(ASSET_CACHE);
      // carry over assets whose content did not change (their key holds the same ?rev=)
      for (const name of names) {
        if (!name.startsWith(`${PREFIX}assets-`) || name === ASSET_CACHE) continue;
        const old = await caches.open(name);
        for (const req of await old.keys()) {
          const url = new URL(req.url);
          const rel = relPath(url);
          const rev = rel && SW_CONFIG.revs[rel];
          if (!rev || url.searchParams.get('rev') !== rev) continue;
          if (await fresh.match(req.url)) continue;
          const res = await old.match(req);
          if (res) await fresh.put(req.url, res);
        }
      }
      await Promise.all(
        names.filter((n) => n !== SHELL_CACHE && n !== ASSET_CACHE).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'skip-waiting') {
    self.skipWaiting();
  } else if (data.type === 'cache-urls' && Array.isArray(data.urls)) {
    // files the page fetched before this worker controlled it (the very first visit): mostly still in
    // the HTTP cache, so this costs no extra download
    event.waitUntil(backfill(data.urls));
  } else if (data.type === 'offline-pack-list' && event.ports && event.ports[0]) {
    event.waitUntil(packList().then((files) => event.ports[0].postMessage({ files })));
  }
});

/** The offline pack: [{ url, bytes, cached }] for every public/assets file the game can load. */
async function packList() {
  const cache = await caches.open(ASSET_CACHE);
  const have = new Set((await cache.keys()).map((req) => req.url));
  return Object.keys(SW_CONFIG.revs)
    .filter((rel) => !PACK_SKIP.test(rel))
    .map((rel) => {
      const url = new URL(rel, FILES).href;
      return { url, bytes: SW_CONFIG.sizes?.[rel] || 0, cached: have.has(assetKey(new URL(url))) };
    });
}

async function backfill(urls) {
  const cache = await caches.open(ASSET_CACHE);
  const queue = urls
    .map((u) => {
      try {
        return new URL(u);
      } catch {
        return null;
      }
    })
    .filter((u) => u && relPath(u)?.startsWith('assets/') && !SHELL_URLS.has(u.href));
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const key = assetKey(url);
      if (await cache.match(key)) continue;
      try {
        const res = await fetch(url.href);
        if (cacheable(res)) await cache.put(key, res);
      } catch {
        /* offline again: next time */
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isIndex(url)) {
    event.respondWith(networkFirstIndex(req));
    return;
  }
  const rel = relPath(url);
  if (rel === null || NEVER.has(rel)) return; // cross-origin, outside the game, the game server
  // other pages (pad.html, status.html): the network as usual; a page of the game's own assets (the intro
  // card assets/brand/wse-intro.html in its iframe) comes out of the cache like any asset
  if (req.mode === 'navigate' && !rel.startsWith('assets/')) return;

  if (SHELL_URLS.has(url.origin + url.pathname)) {
    event.respondWith(shellFirst(req, url));
    return;
  }
  if (rel.startsWith('assets/')) {
    event.respondWith(assetFirst(req, url));
  }
});

async function networkFirstIndex(req) {
  const cache = await caches.open(SHELL_CACHE);
  const network = fetch(req).then(async (res) => {
    // the scope URL is the one key for the page (?debug=1, ?room=… share it)
    if (cacheable(res) && (res.headers.get('content-type') || '').includes('text/html')) {
      await cache.put(INDEX_URL, res.clone());
    }
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch {
    /* offline */
  }
  const cached = await cache.match(INDEX_URL);
  if (cached) {
    network.catch(() => {}); // a late answer still refreshes the cache
    return cached;
  }
  return network; // nothing cached yet: wait for the network after all
}

async function shellFirst(req, url) {
  const cached = await caches.match(url.origin + url.pathname, { cacheName: SHELL_CACHE });
  if (cached) return cached;
  return assetFirst(req, url); // a file that did not make it into the precache: treat it like an asset
}

async function assetFirst(req, url) {
  const cache = await caches.open(ASSET_CACHE);
  const key = assetKey(url);
  const range = req.headers.get('range');
  const cached = await cache.match(key);
  if (cached) return range ? sliceRange(cached, range) : cached;
  if (range) return fetch(req); // <audio> streaming a file not cached yet: straight to the network
  const res = await fetch(req);
  if (cacheable(res)) await cache.put(key, res.clone());
  return res;
}

/** 206 answer for a Range request (the <audio> fallback) out of a whole cached file. */
async function sliceRange(res, range) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  let start = m && m[1] !== '' ? Number(m[1]) : NaN;
  let end = m && m[2] !== '' ? Number(m[2]) : size - 1;
  if (m && m[1] === '' && m[2] !== '') {
    start = Math.max(0, size - Number(m[2])); // suffix range: the last N bytes
    end = size - 1;
  }
  if (!m || !(start >= 0) || start >= size || end < start) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  end = Math.min(end, size - 1);
  const headers = new Headers(res.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}
