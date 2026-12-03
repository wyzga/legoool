#!/usr/bin/env node
/**
 * PWA icons for manifest.webmanifest, drawn from public/assets/brand/icon-512.png:
 *   - icon-192.png           the 512 icon scaled down (purpose "any")
 *   - icon-maskable-512.png  the logo shrunk into the maskable safe zone (the centre circle, 80 % of
 *                            the side) on the icon's own navy, its square edge feathered away so the
 *                            launcher's circle / squircle crop never cuts the lettering
 *
 * No image library: the drawing is a <canvas> in headless Chrome, driven over the DevTools protocol
 * with the `ws` package the game server already depends on.
 *
 *   node scripts/build_pwa_icons.mjs            (CHROME=<path to chrome.exe> to pick the browser)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRAND_DIR = path.join(ROOT, 'public/assets/brand');
const SRC = path.join(BRAND_DIR, 'icon-512.png');
const PORT = 9347;

// the logo spans ~x 45-480 / y 115-370 of the 512 icon: at 0.76 its farthest corner stays inside the
// 40 % safe radius (205 px)
const MASKABLE_SCALE = 0.76;
const FEATHER = 34; // px of soft edge round the shrunk icon

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const hit = candidates.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Chrome not found: set CHROME=<path to chrome.exe>');
  return hit;
}

async function waitForJson(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { method: 'PUT' });
      if (res.ok) return await res.json();
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no answer from ${url}`);
}

function cdp(wsUrl) {
  const sock = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  sock.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const p = msg.id && pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  });
  const ready = new Promise((resolve, reject) => {
    sock.once('open', resolve);
    sock.once('error', reject);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      sock.send(JSON.stringify({ id, method, params }));
    });
  return { ready, send, close: () => sock.close() };
}

// runs in the page: returns { icon192, maskable512 } as PNG data URLs
const PAGE_FN = `async (src, scale, feather) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const N = 512;
  const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  // 192: two halving-ish steps keep the edges crisp
  const mid = canvas(384);
  const m = mid.getContext('2d');
  m.imageSmoothingQuality = 'high';
  m.drawImage(img, 0, 0, 384, 384);
  const small = canvas(192);
  const s = small.getContext('2d');
  s.imageSmoothingQuality = 'high';
  s.drawImage(mid, 0, 0, 192, 192);

  // maskable: the icon's border colour as the plate (average of the outer 12 px ring)
  const probe = canvas(N).getContext('2d', { willReadFrequently: true });
  probe.drawImage(img, 0, 0, N, N);
  const px = probe.getImageData(0, 0, N, N).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (x >= 12 && x < N - 12 && y >= 12 && y < N - 12) continue;
      const i = (y * N + x) * 4;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
    }
  }
  const edge = 'rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')';

  const size = Math.round(N * scale);
  const off = Math.round((N - size) / 2);
  // shrunk icon with a feathered square edge (a blurred inset rectangle as the alpha mask)
  const layer = canvas(N);
  const l = layer.getContext('2d');
  l.imageSmoothingQuality = 'high';
  l.drawImage(img, off, off, size, size);
  const mask = canvas(N);
  const mk = mask.getContext('2d');
  mk.filter = 'blur(' + feather / 2.5 + 'px)';
  mk.fillStyle = '#fff';
  mk.fillRect(off + feather * 0.6, off + feather * 0.6, size - feather * 1.2, size - feather * 1.2);
  l.globalCompositeOperation = 'destination-in';
  l.drawImage(mask, 0, 0);

  const out = canvas(N);
  const o = out.getContext('2d');
  o.fillStyle = edge;
  o.fillRect(0, 0, N, N);
  // a faint lift in the middle, like the original's vignette
  const glow = o.createRadialGradient(N / 2, N * 0.45, 0, N / 2, N / 2, N * 0.62);
  glow.addColorStop(0, 'rgba(40, 80, 160, 0.35)');
  glow.addColorStop(1, 'rgba(40, 80, 160, 0)');
  o.fillStyle = glow;
  o.fillRect(0, 0, N, N);
  o.drawImage(layer, 0, 0);

  return JSON.stringify({ icon192: small.toDataURL('image/png'), maskable512: out.toDataURL('image/png'), edge });
}`;

async function main() {
  const src = `data:image/png;base64,${fs.readFileSync(SRC).toString('base64')}`;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwg-icons-'));
  const chrome = spawn(
    findChrome(),
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDir}`,
      '--mute-audio',
      '--no-first-run',
      '--window-size=800,800',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  try {
    const target = await waitForJson(`http://127.0.0.1:${PORT}/json/new?about:blank`);
    const page = cdp(target.webSocketDebuggerUrl);
    await page.ready;
    const res = await page.send('Runtime.evaluate', {
      expression: `(${PAGE_FN})(${JSON.stringify(src)}, ${MASKABLE_SCALE}, ${FEATHER})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'page error');
    const { icon192, maskable512, edge } = JSON.parse(res.result.value);
    const write = (name, dataUrl) => {
      const file = path.join(BRAND_DIR, name);
      fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
      console.log(`${path.relative(ROOT, file)}  ${fs.statSync(file).size} B`);
    };
    write('icon-192.png', icon192);
    write('icon-maskable-512.png', maskable512);
    console.log(`maskable plate colour: ${edge}`);
    page.close();
  } finally {
    chrome.kill();
    setTimeout(() => fs.rmSync(userDir, { recursive: true, force: true }), 500);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
