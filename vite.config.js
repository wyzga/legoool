import { defineConfig } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { execSync } from 'node:child_process';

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
// runtime cache knows which GLBs / textures / sounds a deploy really changed. Base-path free: the worker
// resolves everything against its registration scope, so the same file works under /hejwislagoool/ and
// /hejwislagoool-test/.
function pwaServiceWorker() {
  let publicDir = '';
  return {
    name: 'hwg-pwa-service-worker',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const shell = [
        '',
        'manifest.webmanifest',
        ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')),
      ];
      const revs = {};
      if (publicDir) {
        for (const rel of listFiles(path.join(publicDir, 'assets'))) {
          const hash = createHash('sha1').update(readFileSync(path.join(publicDir, 'assets', rel)));
          revs[`assets/${rel}`] = hash.digest('hex').slice(0, 10);
        }
      }
      const config = { version: pkg.version, build, shell, revs };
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

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD__: JSON.stringify(build),
  },
  plugins: [pwaServiceWorker()],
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
  },
});
