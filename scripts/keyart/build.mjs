#!/usr/bin/env node
/**
 * Key art + promo key visual. Plates come either from the game engine itself (default) or from
 * illustrated plates (--plates <dir>, e.g. Nano Banana Pro output of generate_nanobanana.mjs):
 *   1. stages frozen scenes in the running game (stadium, crowd, Klocuch players, ball, super
 *      shot trail, bricks, sparks; stage_lib.js + scenes.mjs) and screenshots the plates
 *   2. composes logo / crest / copy over the plates in HTML (compose.mjs)
 *   3. encodes the files into public/assets/keyart/
 *
 *   keyart-wide.jpg / .webp (1920x1080)   loading screen, landscape (index.html overlays the logo)
 *   keyart-wide-mobile.webp (1080x1350)   loading screen, portrait
 *   keyart-cover.png (1080x1080)          logo top, crest bottom right
 *   keyart-presentation.png (1920x1080)   logo bottom left, crest bottom right
 *   keyvisual-1920x1080.jpg               promo key visual
 *   keyvisual-1080x1350.jpg               promo key visual, social portrait
 *   og-image.jpg (1200x630)               share image (og:image / twitter:image in index.html)
 *
 * Usage (dev server running: npm run dev):
 *   node scripts/keyart/build.mjs [--url http://localhost:5173/] [--work <dir>] [--out <dir>] [--only layout,layout]
 * Illustrated plates instead of the engine (no dev server needed):
 *   node scripts/keyart/build.mjs --plates <dir> [--out <dir>]
 *   <dir> holds keyart_wide, keyart_mobile, keyart_square, poster_1920, poster_og, poster_1080x1350
 *   (.png / .jpg / .webp, any size; cover-fitted to the plate size with sharp).
 *   The shipped files (2026-11-29) use Nano Banana Pro plates: the Klocuch figure is rendered from
 *   the game (klocuchFigure.js) in the key art pose and laid on a painted backdrop, then
 *   generate_nanobanana.mjs --edit builds the stadium, light, ball and bricks around him
 *   (kick: wide / mobile / square; celebrate: poster_1920 + poster_og from one 16:9 plate,
 *   poster_1080x1350 from a 4:5 plate).
 * Needs playwright-core (or PLAYWRIGHT_CORE=<path to playwright-core/index.mjs>), a Chromium
 * (CHROME=<path>, default: newest %LOCALAPPDATA%/ms-playwright/chromium-*) and sharp (SHARP=<path>,
 * default: the copy build_web_assets.mjs uses). Google Fonts (Archivo) is fetched for the copy.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { buildScene } from "./scenes.mjs";
import { layouts } from "./compose.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
let KEYART = path.join(ROOT, "public", "assets", "keyart");
const BRAND = path.join(ROOT, "public", "assets", "brand");

const args = process.argv.slice(2);
let URL = "http://localhost:5173/";
let WORK = path.join(os.tmpdir(), "hejwisla-keyart");
let ONLY = null;
let PLATES_IN = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--url") URL = args[++i];
  else if (args[i] === "--work") WORK = path.resolve(args[++i]);
  else if (args[i] === "--out") KEYART = path.resolve(args[++i]);
  else if (args[i] === "--only") ONLY = args[++i].split(",");
  else if (args[i] === "--plates") PLATES_IN = path.resolve(args[++i]);
}
const PLATES = path.join(WORK, "plates");
const COMP = path.join(WORK, "comp");
fs.mkdirSync(PLATES, { recursive: true });
fs.mkdirSync(COMP, { recursive: true });

// plate name -> scene + framing (the values the shipped files were rendered with)
const PLATES_CFG = [
  ["keyart_wide", "wide", { ay: 3.9, fov: 47, ax: -0.8, seed: 19 }],
  ["keyart_mobile", "mobile", { ax: 0.6, ay: 4.6, fov: 62, seed: 19 }],
  ["keyart_square", "square", { ax: 0.5, ay: 4.7, fov: 60, seed: 19 }],
  ["poster_1920", "poster", { w: 1920, h: 1080, hz: 5.6, ax: -3.6, ay: 4.2, fov: 48 }],
  ["poster_og", "poster", { w: 1200, h: 630, hz: 5.6, ax: -3.8, ay: 4.0, fov: 46 }],
  ["poster_1080x1350", "poster", { w: 1080, h: 1350, fov: 58, ay: 4.1, bx: 2.2 }],
];
// composed layout -> output file + encoder
const OUTPUTS = [
  ["keyart-wide", "keyart-wide.jpg", (s) => s.jpeg({ quality: 80, mozjpeg: true })],
  ["keyart-wide", "keyart-wide.webp", (s) => s.webp({ quality: 72, effort: 6 })],
  ["keyart-wide-mobile", "keyart-wide-mobile.webp", (s) => s.webp({ quality: 74, effort: 6 })],
  ["keyart-cover", "keyart-cover.png", (s) => s.png({ compressionLevel: 9, effort: 10 })],
  ["keyart-presentation", "keyart-presentation.png", (s) => s.png({ compressionLevel: 9, effort: 10 })],
  ["keyvisual-1920x1080", "keyvisual-1920x1080.jpg", (s) => s.jpeg({ quality: 88, mozjpeg: true })],
  ["keyvisual-1080x1350", "keyvisual-1080x1350.jpg", (s) => s.jpeg({ quality: 88, mozjpeg: true })],
  ["og-image", "og-image.jpg", (s) => s.jpeg({ quality: 86, mozjpeg: true })],
];

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_CORE) return import(pathToFileURL(process.env.PLAYWRIGHT_CORE).href);
  return import("playwright-core");
}
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort() : [];
  for (const d of dirs.reverse()) {
    const exe = path.join(base, d, "chrome-win64", "chrome.exe");
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error("Chromium not found: set CHROME=<path to chrome.exe>");
}

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  executablePath: findChrome(),
  headless: true,
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-webgl", "--allow-file-access-from-files"],
});

const require = createRequire(import.meta.url);
const sharp = require(process.env.SHARP || "C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

// ---- 1a. illustrated plates, cover-fitted to the plate sizes
const PLATE_SIZE = { keyart_wide: [1920, 1080], keyart_mobile: [1080, 1350], keyart_square: [1080, 1080], poster_1920: [1920, 1080], poster_og: [1200, 630], poster_1080x1350: [1080, 1350] };
if (PLATES_IN) {
  for (const [name, [w, h]] of Object.entries(PLATE_SIZE)) {
    const src = [".png", ".jpg", ".webp"].map((e) => path.join(PLATES_IN, name + e)).find((f) => fs.existsSync(f));
    if (!src) throw new Error(`plate ${name} missing in ${PLATES_IN}`);
    await sharp(src).resize(w, h, { fit: "cover", kernel: "lanczos3" }).png().toFile(path.join(PLATES, `${name}.png`));
    console.log(`plate ${name} ${w}x${h} <- ${path.basename(src)}`);
  }
}

// ---- 1b. plates from the running game
if (!PLATES_IN) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    let manual = false;
    const realRAF = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => (manual ? 0 : realRAF(cb));
    window.__manual = (on) => { manual = on; };
  });
  const hook = async (glob, needle, inject) => {
    await page.route(glob, async (route) => {
      const res = await route.fetch();
      let body = await res.text();
      if (!body.includes(needle)) throw new Error(`hook point missing in ${glob}`);
      await route.fulfill({ response: res, body: body.replace(needle, inject + needle) });
    });
  };
  await hook("**/src/game/matchEngine.js*", "this.input = new InputController({", "globalThis.__engine = this; ");
  await hook("**/src/scene/world.js*", "this.containerEl = containerEl;", "globalThis.__world = this; globalThis.__THREE = THREE; ");
  const sep = URL.includes("?") ? "&" : "?";
  await page.goto(`${URL}${sep}minifigs=off`, { waitUntil: "load" });
  await page.waitForSelector("#loading-overlay.is-hidden", { state: "attached", timeout: 120000 });
  await page.waitForTimeout(1500);
  // a match has to run once so the stadium, crowd and ball are in the scene
  await page.click('[data-action="start-match"]');
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1000);
    if (await page.evaluate(() => globalThis.__engine?.phase !== "idle")) break;
    await page.keyboard.press("Enter");
  }
  await page.waitForFunction(() => ["playing", "kickoff"].includes(globalThis.__engine?.phase), null, { timeout: 90000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__manual(true)); // freeze the game loop; the stage renders by hand
  await page.evaluate(fs.readFileSync(path.join(HERE, "stage_lib.js"), "utf8"));
  await page.waitForFunction(() => typeof globalThis.__stage === "function");
  for (const [name, scene, opt] of PLATES_CFG) {
    const cfg = buildScene(scene, { ...opt, name });
    await page.setViewportSize({ width: cfg.w, height: cfg.h });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await page.evaluate((c) => globalThis.__stage(c), cfg);
    await page.waitForTimeout(200);
    await page.evaluate(() => globalThis.__render());
    await page.screenshot({ path: path.join(PLATES, `${name}.png`) });
    console.log(`plate ${name} ${cfg.w}x${cfg.h}`);
  }
  if (errors.length) console.log(`page errors: ${errors.join(" | ")}`);
  await page.close();
}

// ---- 2. typography / logo / crest over the plates
const L = layouts(PLATES, BRAND);
for (const [name, lay] of Object.entries(L)) {
  if (ONLY && !ONLY.includes(name)) continue;
  const page = await browser.newPage({ viewport: { width: lay.w, height: lay.h }, deviceScaleFactor: 1 });
  const f = path.join(COMP, `${name}.html`);
  fs.writeFileSync(f, lay.html());
  await page.goto(pathToFileURL(f).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(COMP, `${name}.png`) });
  await page.close();
}
await browser.close();

// ---- 3. encode into public/assets/keyart
fs.mkdirSync(KEYART, { recursive: true });
for (const [layout, file, enc] of OUTPUTS) {
  const src = path.join(COMP, `${layout}.png`);
  if (!fs.existsSync(src) || (ONLY && !ONLY.includes(layout))) continue;
  await enc(sharp(src)).toFile(path.join(KEYART, file));
  console.log(`${file}  ${(fs.statSync(path.join(KEYART, file)).size / 1024).toFixed(0)} KB`);
}
