#!/usr/bin/env node
/**
 * Renders the GUI portrait photos (240x300 WebP, light studio grey) with the in-game Klocuch
 * figure: the game's own modules in a real browser (Three.js WebGL), no Blender.
 *
 *   public/assets/portraits/red/<idx>_<num>_<slug>.webp   28 players, red outfield kit (GKs too)
 *   public/assets/portraits/blue/<idx>_<num>_<slug>.webp  28 players, blue outfield kit (GKs too)
 *   public/assets/portraits/black/<idx>_<num>_<slug>.webp 28 players, black third kit (GKs too)
 *   public/assets/gk/portraits/<idx>_<num>_<slug>.webp    4 goalkeepers, pink GK kit
 *   public/assets/bf/portraits/{red,blue,gk}/bf_<slug>.webp  BLIND FUTBOL's squad (src/game/bfSquad.js):
 *                                                          everybody red and blue, the keepers in pink too
 *
 * Same studio light as the live GUI figures (src/ui/liveMinifig.js). Rendered at 2x, downscaled.
 *
 * Usage (dev server running: npm run dev):
 *   node scripts/render_portraits.mjs [--url http://localhost:5173/] [--out public/assets] [slug ...]
 * Needs playwright-core (resolvable, or PLAYWRIGHT_CORE=<path to playwright-core/index.mjs>) and a
 * Chromium (CHROME=<path to chrome.exe>, default: the newest %LOCALAPPDATA%/ms-playwright/chromium-*).
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { BF_PLAYERS } from "../src/game/bfSquad.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let URL = "http://localhost:5173/";
let OUT = path.join(ROOT, "public", "assets");
const ONLY = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--url") URL = args[++i];
  else if (args[i] === "--out") OUT = path.resolve(args[++i]);
  else ONLY.push(args[i]);
}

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
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-webgl"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
// expose the game's World (and its THREE instance) to the page
await page.route("**/src/scene/world.js*", async (route) => {
  const res = await route.fetch();
  const needle = "this.containerEl = containerEl;";
  let body = await res.text();
  if (!body.includes(needle)) throw new Error("world.js hook point not found");
  body = body.replace(needle, `globalThis.__world = this; globalThis.__THREE = THREE; ${needle}`);
  await route.fulfill({ response: res, body });
});
// past the start gate ("Kliknij na białą gwiazdę"): the same flag a language switch sets before its reload
await page.addInitScript(() => sessionStorage.setItem("hwg-skip-splash", "1"));
const sep = URL.includes("?") ? "&" : "?";
await page.goto(`${URL}${sep}minifigs=off`, { waitUntil: "load" });
await page.waitForSelector("#loading-overlay.is-hidden", { state: "attached", timeout: 120000 });

const roster = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "assets", "roster.json"), "utf8"));
const fileName = (p, idx) => `${String(idx).padStart(2, "0")}_${String(p.num ?? "").trim() || "00"}_${p.slug}.webp`;
const jobs = [];
for (const p of roster) {
  if (ONLY.length && !ONLY.includes(p.slug)) continue;
  jobs.push({ p, kit: "red", file: path.join("portraits", "red", fileName(p, p.idx)) });
  jobs.push({ p, kit: "blue", file: path.join("portraits", "blue", fileName(p, p.idx)) });
  jobs.push({ p, kit: "black", file: path.join("portraits", "black", fileName(p, p.idx)) });
}
roster
  .filter((p) => p.pos === "Bramkarze")
  .forEach((p) => {
    if (!ONLY.length || ONLY.includes(p.slug)) jobs.push({ p, kit: "gk", file: path.join("gk", "portraits", fileName(p, p.idx)) });
  });
for (const p of BF_PLAYERS) {
  if (ONLY.length && !ONLY.includes(p.slug)) continue;
  for (const kit of p.isGK ? ["red", "blue", "gk"] : ["red", "blue"]) jobs.push({ p, kit, file: path.join("bf", "portraits", kit, `${p.texKey}.webp`) });
}

await page.evaluate(() => {
  const THREE = globalThis.__THREE;
  const W = 480;
  const H = 600; // 2x, downscaled to 240x300
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  // studio light of the live GUI figures (liveMinifig.js): warm key, cool fill, red + blue rims
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe6ecff, 0x1b2645, 1.3));
  const key = new THREE.DirectionalLight(0xfff3e2, 2.7);
  key.position.set(2.4, 4.6, 6.2);
  const fill = new THREE.DirectionalLight(0xdce6ff, 0.65);
  fill.position.set(-4.5, 1.6, 4);
  const rimRed = new THREE.DirectionalLight(0xff2b3d, 1.7);
  rimRed.position.set(-5, 3.2, -4.2);
  const rimBlue = new THREE.DirectionalLight(0x6d98ff, 1.35);
  rimBlue.position.set(5, 3.6, -4.2);
  scene.add(key, fill, rimRed, rimBlue);
  const FOV = 18;
  const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.5, 80);
  // full body: 2.35 tall figure (+ tall hairstyles) framed from -0.16 to 2.98
  const top = 2.98;
  const bottom = -0.16;
  const rise = 0.45;
  const halfV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const lookY = (top + bottom) / 2;
  cam.position.set(0, lookY + rise, (top - bottom) / 2 / halfV);
  cam.lookAt(0, lookY, 0);
  cam.updateProjectionMatrix();

  const out = document.createElement("canvas");
  out.width = 240;
  out.height = 300;
  const ctx = out.getContext("2d");
  const MATCH = { phase: "kickoff", players: [] };

  globalThis.__renderPortrait = async (player, kit) => {
    const isGk = kit === "gk";
    const team = kit === "blue" ? "blue" : "red";
    // keepers in the red / blue folders wear the outfield kit (createPlayerVisual forces the
    // GK kit for slot 0 or pos 'Bramkarze')
    const playerData = isGk
      ? player
      : { ...player, pos: player.pos === "Bramkarze" ? "Pomocnicy" : player.pos, kitVariant: kit === "black" ? "black" : undefined };
    const slot = isGk ? 0 : 3;
    const v = globalThis.__world.playerFactory.createPlayerVisual({ id: `portrait_${player.slug}_${kit}`, team, slot, isGK: isGk, playerData });
    const t0 = performance.now();
    for (;;) {
      const ok = (v.ownedMaterials || []).every((m) => !m?.map || (m.map.image && m.map.image.width > 0 && m.map.image.complete !== false));
      if (ok || performance.now() - t0 > 8000) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    v._fidgetAt = 1e9;
    v._fidget = null;
    const state = { id: "portrait", team, slot, isGK: isGk, data: playerData, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, speed: 0, yaw: 0.2, animState: "idle" };
    for (let i = 0; i < 40; i++) v.sync(state, 1 / 60, { elapsed: 1.3 + i / 60, match: MATCH, yawConvention: "z_forward" });
    for (const k of ["controlRingGroup", "passRingMesh", "teamRingMesh", "nametagSprite"]) if (v[k]) v[k].visible = false;
    scene.add(v.root);
    renderer.render(scene, cam);
    scene.remove(v.root);
    // light studio grey + a soft floor shadow, then the figure
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(0, 0, 240, 300);
    const g = ctx.createRadialGradient(120, 279, 4, 120, 279, 92);
    g.addColorStop(0, "rgba(0,0,0,0.10)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.translate(0, 279);
    ctx.scale(1, 0.16);
    ctx.translate(0, -279);
    ctx.fillStyle = g;
    ctx.fillRect(0, 200, 240, 160);
    ctx.restore();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(renderer.domElement, 0, 0, 240, 300);
    v.dispose?.();
    return out.toDataURL("image/webp", 0.88);
  };
});

for (const j of jobs) {
  const dataUrl = await page.evaluate(([p, k]) => globalThis.__renderPortrait(p, k), [j.p, j.kit]);
  const f = path.join(OUT, j.file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.from(dataUrl.split(",")[1], "base64"));
}
console.log(`${jobs.length} portraits -> ${OUT}`);
if (errors.length) console.log(`console errors (${errors.length}):\n  ${[...new Set(errors)].join("\n  ")}`);
await browser.close();
