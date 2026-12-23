import { defineConfig } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Game version (start screen, bottom-right): package.json "version" + the commit it was built from.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
let build = '';
try {
  build = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  build = '';
}

/** Every file under dir, as paths relative to root with forward slashes. */
function listFiles(dir, root = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, root));
    else out.push(path.relative(root, full).split(path.sep).join('/'));
  }
  return out;
}

// Service worker (src/pwa/sw.js -> dist/sw.js, build only): fills in the precache list (index + every
// hashed JS/CSS file of this build + the manifest) and a content hash per public/assets file, so the
// runtime cache knows which GLBs / textures / sounds a deploy really changed (and which files the offline
// pack of the installed app downloads). The build's base path goes in too: under the base path the worker's
// scope is the base itself, on a domain that serves the game at its root (gol.wislakrakow.com, served /sw.js
// by nginx) the scope is "/" while the files stay under the base.
function pwaServiceWorker() {
  let publicDir = '';
  let base = '/';
  return {
    name: 'hwg-pwa-service-worker',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
      base = config.base || '/';
    },
    generateBundle(_options, bundle) {
      // miejsca.html (the Bricket demo) is unlisted: what only that page loads stays out of the precache
      const used = new Set();
      const walk = (file) => {
        const c = bundle[file];
        if (!c || used.has(file)) return;
        used.add(file);
        for (const f of [...(c.imports || []), ...(c.dynamicImports || []), ...(c.viteMetadata?.importedCss || []), ...(c.viteMetadata?.importedAssets || [])]) walk(f);
      };
      const miejsca = new Set();
      for (const c of Object.values(bundle)) if (c.isEntry && c.name === 'miejsca') walk(c.fileName);
      used.forEach((f) => miejsca.add(f));
      used.clear();
      for (const c of Object.values(bundle)) if (c.isEntry && c.name !== 'miejsca') walk(c.fileName);
      const demoOnly = (f) => f === 'miejsca.html' || (miejsca.has(f) && !used.has(f));
      const shell = [
        '',
        'manifest.webmanifest',
        ...(publicDir ? ['manifest-root.webmanifest'] : []), // written below: the site-root domains' manifest
        // The unlisted panorama and its soundtrack load only on a direct visit.
        ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map') && f !== 'rynek.html' && !f.startsWith('assets/rynek-') && !demoOnly(f)),
      ];
      const revs = {};
      const sizes = {}; // bytes per public/assets file: the offline pack's progress bar
      if (publicDir) {
        for (const rel of listFiles(path.join(publicDir, 'assets'))) {
          const data = readFileSync(path.join(publicDir, 'assets', rel));
          revs[`assets/${rel}`] = createHash('sha1').update(data).digest('hex').slice(0, 10);
          sizes[`assets/${rel}`] = data.length;
        }
      }
      // base: where the build's files live (/hejwislagoool/), for a worker that serves a site root (scope "/")
      const config = { version: pkg.version, build, base, shell, revs, sizes };
      const template = readFileSync(new URL('./src/pwa/sw.js', import.meta.url), 'utf8');
      const slot = 'const SW_CONFIG = __SW_CONFIG__;';
      if (!template.includes(slot)) this.error(`src/pwa/sw.js: "${slot}" not found`);
      // a function as the replacement: no $-patterns read out of file names
      const source = template.replace(slot, () => `const SW_CONFIG = ${JSON.stringify(config)};`);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });

      // hejwislagoool.pl serves the same build at the site root ("/") while its files stay under the
      // base path: there the installed app must own "/" (manifest.webmanifest's scope "./" = the base
      // path, which that domain redirects to "/" -> out of scope -> Chrome shows its URL bar). index.html
      // switches to this copy when the page is not under the base path.
      if (publicDir) {
        const m = JSON.parse(readFileSync(path.join(publicDir, 'manifest.webmanifest'), 'utf8'));
        Object.assign(m, { id: '/', start_url: '/', scope: '/' });
        this.emitFile({ type: 'asset', fileName: 'manifest-root.webmanifest', source: `${JSON.stringify(m, null, 2)}\n` });
      }
    },
  };
}

// Content-Security-Policy as a <meta> in the built index.html (build only: the dev server needs its own
// inline scripts and WebSocket). The page may run only its own script files and the inline scripts that
// are in index.html at build time (allowed by their sha256), so markup that slips into the page (a
// tampered save, a rival's text) cannot run code or send anything to another site.
//   - 'wasm-unsafe-eval': the meshopt decoder of the 3D models is WebAssembly; 'unsafe-eval' is there
//     only for Safari before 16, which knows no other switch for WebAssembly (the game has no eval())
//   - style 'unsafe-inline': the HUD writes style="" attributes (bar widths, kit colours)
//   - blob: / data: the model textures and sounds decoded by three.js / Web Audio
//   - ws://localhost:3223: the local game server when a build is previewed on this machine
// Clickjacking (frame-ancestors) cannot be set from a <meta>: nginx sends it (deploy/vps).
function cspMeta() {
  const WS_HOSTS = ['wss://gol.wislakrakow.com', 'wss://hejwislagoool.pl', 'wss://web.wyzga.com', 'ws://localhost:3223', 'ws://127.0.0.1:3223'];
  return {
    name: 'hwg-csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [];
        // the browser hashes the script text after turning CRLF into LF
        for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
          const hash = createHash('sha256').update(m[1].replace(/\r\n?/g, '\n'), 'utf8').digest('base64');
          hashes.push(`'sha256-${hash}'`);
        }
        const policy = [
          "default-src 'self'",
          `script-src 'self' ${[...new Set(hashes)].join(' ')} 'wasm-unsafe-eval' 'unsafe-eval'`,
          "style-src 'self' 'unsafe-inline'",
          "font-src 'self' data:",
          "img-src 'self' data: blob:",
          "media-src 'self' data: blob:",
          `connect-src 'self' data: blob: ${WS_HOSTS.join(' ')}`,
          "worker-src 'self'",
          "manifest-src 'self'",
          "frame-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ');
        const slot = '<meta charset="UTF-8" />';
        if (!html.includes(slot)) this.error(`index.html: ${slot} not found (the CSP goes right after it)`);
        return html.replace(slot, () => `${slot}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD__: JSON.stringify(build),
  },
  plugins: [pwaServiceWorker(), cspMeta()],
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      // pad.html: the phone's pad page ("Telefon jako pad", src/pad/padMain.js), a small page of its own
      // about.html: the game's story page (src/about/aboutMain.js), served as gol.wislakrakow.com/about
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        pad: fileURLToPath(new URL('./pad.html', import.meta.url)),
        rynek: fileURLToPath(new URL('./rynek.html', import.meta.url)),
        // privacy.html: the privacy policy / terms / licences as a public page (src/legal/legalPage.js), gol.wislakrakow.com/prywatnosc
        privacy: fileURLToPath(new URL('./privacy.html', import.meta.url)),
        about: fileURLToPath(new URL('./about.html', import.meta.url)),
        // miejsca.html: the demo of the Bricket, a fan's own seat (src/seats/seatsMain.js); linked from nowhere
        miejsca: fileURLToPath(new URL('./miejsca.html', import.meta.url)),
      },
    },
  },
});
