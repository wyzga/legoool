#!/usr/bin/env node
/**
 * The BLIND FUTBOL team's shirts (src/game/bfSquad.js), written to public/assets/bf/kits/{red,blue,gk}:
 * Wisła's own Kappa kits (the painters of build_squad_kits.mjs and build_gk_kit.mjs) with
 *   - one sponsor on the chest: SUPER,
 *   - on the back: the surname, the number and a white PRODiM mark under it,
 *   - nothing on the sleeves,
 *   - on the shorts only the Kappa mark and the number.
 *
 * Usage: node scripts/build_bf_kit.mjs [--outDir <dir>]
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as squad from "./build_squad_kits.mjs";
import * as gk from "./build_gk_kit.mjs";
import { BF_PLAYERS } from "../src/game/bfSquad.js";

const require = createRequire(import.meta.url);
const sharp = require("C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const outArg = process.argv.indexOf("--outDir");
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(HERE, "..", "public/assets/bf/kits");
const OUT_WIDTH = 512;

/** The PRODiM mark as a white print: its dark art on white turned into opacity, the margins cut off. */
async function prodimWhite() {
  const { data, info } = await sharp(path.join(HERE, "lib/prodim-logo.png"))
    .flatten({ background: "#FFFFFF" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const rgba = Buffer.alloc(w * h * 4, 255);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = Math.min(255, Math.max(0, Math.round(((250 - data[(y * w + x) * channels]) / 140) * 255)));
      rgba[(y * w + x) * 4 + 3] = a;
      if (a > 20) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  const cut = { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  const png = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).extract(cut).png().toBuffer();
  return { uri: `data:image/png;base64,${png.toString("base64")}`, aspect: cut.width / cut.height };
}

const toPng = (svg, file) =>
  sharp(Buffer.from(svg)).resize(OUT_WIDTH, null, { fit: "inside" }).png({ compressionLevel: 9 }).toFile(file);

async function main() {
  const logo = await prodimWhite();
  const width = 740;
  const sponsor = `<image x="${770 - width / 2}" y="${1084 - width / logo.aspect / 2}" width="${width}" height="${width / logo.aspect}" href="${logo.uri}"/>`;
  const skins = [...new Set(BF_PLAYERS.map((p) => p.skin))];
  const tasks = [];

  for (const variant of ["red", "blue"]) {
    const kit = squad.KITS[variant];
    const dir = path.join(OUT, variant);
    tasks.push([dir, "sleeve_left.png", squad.makeSleeveSvg(kit, "left", { marks: false })]);
    tasks.push([dir, "sleeve_right.png", squad.makeSleeveSvg(kit, "right", { marks: false })]);
    for (const sk of skins) {
      const skin = squad.SKIN_PALETTE[sk];
      tasks.push([dir, `torso_front_${sk}.png`, squad.makeTorsoFrontSvg(kit, skin, { wienkra: false })]);
      tasks.push([dir, `legs_back_${sk}.png`, squad.makeLegsBackSvg(kit, skin)]);
    }
    for (const p of BF_PLAYERS) {
      const skin = squad.SKIN_PALETTE[p.skin];
      tasks.push([dir, `torso_back_${p.texKey}.png`, squad.makeTorsoBackSvg(kit, p, { sponsor })]);
      tasks.push([dir, `legs_front_${p.texKey}.png`, squad.makeLegsFrontSvg(kit, p, skin, { plainShorts: true })]);
    }
  }

  const dir = path.join(OUT, "gk");
  tasks.push([dir, "sleeve_left.png", gk.makeGkSleeveSvg("left", { marks: false })]);
  tasks.push([dir, "sleeve_right.png", gk.makeGkSleeveSvg("right", { marks: false })]);
  for (const sk of skins) {
    const skin = squad.SKIN_PALETTE[sk];
    tasks.push([dir, `torso_front_${sk}.png`, gk.makeGkTorsoFrontSvg(skin, { wienkra: false })]);
    tasks.push([dir, `legs_back_${sk}.png`, gk.makeGkLegsBackSvg(skin)]);
  }
  // only the keepers: nobody else of this squad ever stands in goal
  for (const p of BF_PLAYERS.filter((q) => q.isGK)) {
    tasks.push([dir, `torso_back_${p.texKey}.png`, gk.makeGkTorsoBackSvg(p, { sponsor })]);
    tasks.push([dir, `legs_front_${p.texKey}.png`, gk.makeGkLegsFrontSvg(p, squad.SKIN_PALETTE[p.skin], { plainShorts: true })]);
  }

  for (const d of new Set(tasks.map(([d]) => d))) fs.mkdirSync(d, { recursive: true });
  for (let i = 0; i < tasks.length; i += 12) {
    await Promise.all(tasks.slice(i, i + 12).map(([d, name, svg]) => toPng(svg, path.join(d, name))));
  }
  console.log(`Baked ${tasks.length} textures -> ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
