// WISŁA CARDS for the game (public/assets/wislacards/cards): the set's own card pages from the wislacards repo,
// rendered without the stat tiles in the bottom-left corner, then made into the app's web assets exactly as its
// app/scripts/build-assets.mjs does (the card on burgundy, a 360 px thumbnail, the foil mask).
//
//   node scripts/build_wisla_cards.mjs [path to the wislacards repo, default ../wislacards] [card ids...]
//
// Needs, in that repo: card/cards-data.js and card/output/matte/*.png (node card/tools/render.mjs --mattes) and
// app/node_modules (sharp). Edge or Chrome renders the pages (headless, through the DevTools protocol).
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { CARDS } from '../src/cards/catalog.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const repoArg = args.find((a) => !a.includes('-') || a.includes('/') || a.includes('\\'));
const REPO = path.resolve(repoArg && existsSync(repoArg) ? repoArg : path.join(HERE, '..', '..', 'wislacards'));
const only = args.filter((a) => a !== repoArg);
const CARD_DIR = path.join(REPO, 'card');
const MATTES = path.join(CARD_DIR, 'output', 'matte');
const OUT = path.join(HERE, '..', 'public', 'assets', 'wislacards', 'cards');
for (const need of [path.join(CARD_DIR, 'cards-data.js'), MATTES, path.join(REPO, 'app', 'node_modules', 'sharp')]) {
  if (!existsSync(need)) throw new Error(`missing ${need}`);
}
const sharp = createRequire(path.join(REPO, 'app', 'package.json'))('sharp');
mkdirSync(OUT, { recursive: true });

// ---- the foil masks: the same as app/scripts/build-assets.mjs ----
const MASK_W = 750;
const MASK_H = 1050;
const clamp = (v) => Math.min(255, Math.max(0, v));
const goldOf = (r, g, b) => clamp(((g - b - 10) / 40) * 255);
const silverOf = (r, g, b) => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 70) return 0;
  return (clamp(((0.2 - (max - min) / max) / 0.1) * 255) * Math.min(1, (max - 70) / 60) * clamp((252 - min) / 10)) / 255;
};
async function writeMask(source, target, matte, foilOf) {
  const { data } = await sharp(source).flatten({ background: '#000' }).resize(MASK_W, MASK_H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const away = matte && (await sharp(matte).resize(MASK_W, MASK_H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
  const mask = Buffer.alloc(MASK_W * MASK_H);
  for (let i = 0; i < mask.length; i++) {
    const foil = foilOf(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
    mask[i] = away ? foil * (1 - away[i * 3] / 255) : foil;
  }
  await sharp(mask, { raw: { width: MASK_W, height: MASK_H, channels: 1 } }).blur(0.5).webp({ quality: 78 }).toFile(target);
}

// ---- a headless browser on the DevTools protocol ----
const browserPath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!browserPath) throw new Error('Edge or Chrome is required to render.');
const profile = mkdtempSync(path.join(os.tmpdir(), 'hwg-wisla-cards-'));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(browserPath, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--no-first-run',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
        await new Promise((r) => ws.once('open', r));
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw);
          const p = msg.id && pending.get(msg.id);
          if (!p) return;
          pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        });
        return;
      }
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error('the browser did not start');
}

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`timed out: ${what}`)), ms))]);
const evaluate = async (expression, ms = 30000) => (await withTimeout(send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), ms, expression.slice(0, 60))).result?.value;

/** One card page as a transparent 1500 x 2100 PNG, with the stat tiles taken off. */
async function shoot(page, query) {
  await send('Page.navigate', { url: `${pathToFileURL(path.join(CARD_DIR, page)).href}${query}` });
  for (let i = 0; i < 200; i++) {
    await sleep(100);
    // a page still navigating can drop the question: ask again
    const state = await evaluate(`document.readyState === 'complete' && (${page === 'golden.html' ? "document.documentElement.dataset.ready === '1'" : 'true'})`, 5000).catch(() => false);
    if (state) break;
  }
  await evaluate(`(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })));
    const s = document.createElement('style');
    s.textContent = '.tiles { display: none !important; }';
    document.head.append(s);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
  await sleep(150);
  const shot = await withTimeout(send('Page.captureScreenshot',{ format: 'png', clip: { x: 0, y: 0, width: 1500, height: 2100, scale: 1 }, captureBeyondViewport: false }), 60000, 'screenshot');
  return Buffer.from(shot.data, 'base64');
}

try {
  await connect();
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 2100, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });

  const list = CARDS.filter((c) => !only.length || only.includes(c.id));
  for (const card of list) {
    const page = card.rarity === 'base' ? 'front.html' : 'golden.html';
    const query = card.rarity === 'base' ? `?player=${card.id}` : `?card=${card.id}`;
    const png = await shoot(page, query);
    const base = path.join(OUT, card.id);
    const matte = path.join(MATTES, `${card.id}.png`);
    await sharp(png).flatten({ background: '#2B0712' }).webp({ quality: 88, effort: 5, smartSubsample: true }).toFile(`${base}.webp`);
    await sharp(png).resize(360).webp({ quality: 76, alphaQuality: 90, effort: 5 }).toFile(`${base}.thumb.webp`);
    await writeMask(png, `${base}.mask.webp`, existsSync(matte) ? matte : null, card.rarity === 'silver' ? silverOf : goldOf);
    console.log(card.no.padStart(3), card.id);
  }
} finally {
  try {
    ws?.close();
  } catch {
    /* gone */
  }
  proc.kill();
  await sleep(400);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    /* the browser may still hold it a moment */
  }
}
