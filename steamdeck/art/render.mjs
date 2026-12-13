// The Steam library artwork pack: renders steamdeck/art/art.html into PNGs and packs them, with the icon and a
// short how-to, into public/steamdeck/HejWislaGol-grafiki-Steam.zip (the "Pobierz grafiki" button of the Steam
// Deck dialog on the story page, about.html).
//
//   npm run dev -- --port 5199            (in the repository's root: the page needs the dev server)
//   node steamdeck/art/render.mjs [http://localhost:5199]
//
// Needs Chrome (CHROME=path to another one) and Node 22+ (zlib.crc32). No packages: Chrome is driven over its
// DevTools protocol, the zip is written here (stored, PNGs do not shrink). The PNGs stay in steamdeck/art/out/
// (not in git).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OUT = path.join(HERE, 'out');
const ZIP = path.join(ROOT, 'public/steamdeck/HejWislaGol-grafiki-Steam.zip');
const ORIGIN = (process.argv[2] || 'http://localhost:5199').replace(/\/$/, '');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const SHOTS = [
  { v: 'cover', w: 600, h: 900, file: '2-okladka-600x900.png' },
  { v: 'wide', w: 920, h: 430, file: '3-okladka-szeroka-920x430.png' },
  { v: 'hero', w: 1920, h: 620, file: '4-tlo-1920x620.png' },
  { v: 'logo', w: 1280, h: 727, file: '5-logo-1280x727.png', transparent: true },
];
const ICON = { from: path.join(ROOT, 'steamdeck/build/icon.png'), file: '1-ikona-512.png' };

const README = `HEJ WISŁA GOOOL! – grafiki do biblioteki Steama (Steam Deck)

Ustawiasz je w trybie pulpitu, w Steamie, po dodaniu gry jako gry spoza Steama.

1-ikona-512.png
   Prawy przycisk na grze -> Właściwości. Kliknij kwadrat ikony obok nazwy i wskaż plik.

2-okladka-600x900.png
   Biblioteka -> prawy przycisk na grze -> Zarządzaj -> Ustaw własną grafikę (Set custom artwork).

3-okladka-szeroka-920x430.png
   Uruchom grę raz, żeby pojawiła się na półce „Ostatnie gry” na stronie głównej biblioteki.
   Tam prawy przycisk na grze -> Zarządzaj -> Ustaw własną grafikę.

4-tlo-1920x620.png
   Otwórz stronę gry w bibliotece. Prawy przycisk na dużym obrazie u góry -> Ustaw własne tło
   (Set custom background).

5-logo-1280x727.png
   W tym samym miejscu: prawy przycisk na obrazie u góry -> Ustaw własne logo (Set custom logo).
   Położenie logo zmienisz przez: prawy przycisk -> Dostosuj położenie logo.

Gra: https://gol.wislakrakow.com
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Chrome over the DevTools protocol
const port = 9300 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hwg-art-'));
const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--mute-audio', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-first-run', 'about:blank'],
  { stdio: 'ignore' }
);
let ws;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) {
            pending.get(m.id)(m);
            pending.delete(m.id);
          }
        };
        return;
      }
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

// ---- a zip of stored files
function zip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x5c21, 12); // date: 2026-01-01 (the same zip from the same pictures)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    local.copy(head, 6, 4, 30); // version needed ... name length, extra length
    head.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(head, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

try {
  fs.mkdirSync(OUT, { recursive: true });
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  // "reduced motion": the figure stands on his card at once and does not juggle
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const entries = [{ name: ICON.file, data: fs.readFileSync(ICON.from) }];
  for (const s of SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: false });
    if (s.transparent) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    else await send('Emulation.setDefaultBackgroundColorOverride');
    await send('Page.navigate', { url: `${ORIGIN}/steamdeck/art/art.html?v=${s.v}` });
    await sleep(1200);
    const ready = await send('Runtime.evaluate', { expression: 'window.__ready', awaitPromise: true, returnByValue: true });
    if (ready.result?.value) await sleep(Number(process.env.SETTLE) || 6500); // his kit prints load, he settles on the card
    else if (s.v !== 'logo') console.warn(`${s.v}: no figure (WebGL off?)`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const data = Buffer.from(shot.data, 'base64');
    fs.writeFileSync(path.join(OUT, s.file), data);
    entries.push({ name: s.file, data });
    console.log(s.file, `${(data.length / 1024).toFixed(0)} kB`);
  }
  entries.push({ name: 'CZYTAJ.txt', data: Buffer.from(README, 'utf8') });
  fs.copyFileSync(ICON.from, path.join(OUT, ICON.file));
  fs.mkdirSync(path.dirname(ZIP), { recursive: true });
  const packed = zip(entries);
  fs.writeFileSync(ZIP, packed);
  console.log(path.relative(ROOT, ZIP), `${(packed.length / 1024 / 1024).toFixed(2)} MB`);
} finally {
  try {
    ws?.close();
  } catch {
    /* closed */
  }
  chrome.kill();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
