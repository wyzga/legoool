#!/usr/bin/env node
/**
 * Wisła's red (home) and blue (away) match kits as pad prints for the Klocuch figures: the shared parts
 * (sleeves, the shirt front and the back of the shorts per skin tone) and the per-player ones (surname +
 * number + SYNERISE on the back, the number on the shorts), written at the web size (512 px wide) to
 * public/assets/tex/{red,blue}. The black third kit and the keeper's kit have their own scripts
 * (build_black_kit.mjs, build_gk_kit.mjs); all three take the Kappa mark from lib/kappa_mark.mjs.
 *
 * The painters are also what the BLIND FUTBOL team's shirts are made of (build_bf_kit.mjs): their last
 * argument takes the few things that differ there (one chest sponsor, their own back sponsor, plain sleeves,
 * shorts with the Kappa mark and the number only).
 *
 * Usage:
 *   node scripts/build_squad_kits.mjs [--variant red|blue] [--outDir <dir>] [--roster <roster.json>]
 *   (no --variant: both sets)
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { kappaOminiSvg } from "./lib/kappa_mark.mjs";

const require = createRequire(import.meta.url);
const sharp = require("C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_WIDTH = 512;

function parseArgs() {
  const args = process.argv.slice(2);
  let variant = null;
  let outDir = null;
  let rosterPath = path.join(ROOT, "public/assets/roster.json");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--variant" && args[i + 1]) variant = args[++i];
    if (args[i] === "--outDir" && args[i + 1]) outDir = args[++i];
    if (args[i] === "--roster" && args[i + 1]) rosterPath = args[++i];
  }
  return { variant, outDir, rosterPath };
}

export const SKIN_PALETTE = {
  fair_nougat:     { base: "#F6D0AE", shade: "#D4A47D", line: "#C4926B" },
  light_nougat:    { base: "#F2C89E", shade: "#CC9C73", line: "#BC8C63" },
  warm_tan:        { base: "#E7B78C", shade: "#BF8D63", line: "#AE7D54" },
  deep_brown:      { base: "#6A3F28", shade: "#4E2B19", line: "#3E2012" },
  very_deep_brown: { base: "#52301E", shade: "#391F12", line: "#2C160C" },
};

// ---------------------------------------------------------------------------
// Exact geometric SVG helpers (from finalized single-player pipeline)
// ---------------------------------------------------------------------------
function starPoints(cx, cy, rOuter, rInner = rOuter * 0.382) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? rOuter : rInner;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

// The chest sponsor reads only "SUPER": a game for children shows no bookmaker's name
function superSvg(cx, cy, fontSize, fill = "#FFFFFF") {
  return `<text x="${cx}" y="${cy}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${(fontSize * 0.015).toFixed(1)}" fill="${fill}" text-anchor="middle" dominant-baseline="central" transform="translate(${cx}, ${cy}) scale(0.86, 1.02) translate(${-cx}, ${-cy})">SUPER</text>`;
}

function wienkraSvg(cx, cy, fontSize, fill = "#FFFFFF") {
  const barW1 = fontSize * 1.40;
  const barW2 = fontSize * 0.92;
  const barH  = fontSize * 0.175;
  const barRightX = cx + fontSize * 2.26;
  const barY1 = cy - fontSize * 0.56;
  const barY2 = cy - fontSize * 0.82;
  return `<g fill="${fill}"><text x="${cx}" y="${cy + fontSize * 0.06}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${(fontSize * 0.01).toFixed(1)}" text-anchor="middle" dominant-baseline="central" transform="translate(${cx}, ${cy}) scale(0.87, 1.00) translate(${-cx}, ${-cy})">WIENKRA</text><rect x="${(barRightX - barW1).toFixed(1)}" y="${barY1.toFixed(1)}" width="${barW1.toFixed(1)}" height="${barH.toFixed(1)}" rx="1.5"/><rect x="${(barRightX - barW2).toFixed(1)}" y="${barY2.toFixed(1)}" width="${barW2.toFixed(1)}" height="${barH.toFixed(1)}" rx="1.5"/></g>`;
}

function szubrytSvg(cx, cy, width, textFill = "#FFFFFF", mountainFill = null) {
  const s = width / 320;
  const mCol = mountainFill || textFill;
  return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${s.toFixed(5)})">
    <path d="M -126,-16 Q -102,-32 -84,-42 L -66,-28 L -42,-58 L -18,-36 L 8,-64 L 32,-38 L 56,-52 L 86,-26 Q 108,-18 128,-16" fill="none" stroke="${mCol}" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M -98,-14 L -48,-36 L -12,-20 L 24,-40 L 66,-18" fill="none" stroke="${mCol}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>
    <text x="0" y="30" font-family="Georgia, Times New Roman, serif" font-weight="700" font-style="italic" font-size="84" letter-spacing="-1.5" fill="${textFill}" text-anchor="middle" dominant-baseline="central">Szubryt</text>
  </g>`;
}

function jdBadgeSvg(cx, cy, radius, textColor = "#32050C") {
  const clipId = `jdClip_${Math.round(cx)}_${Math.round(cy)}`;
  return `<g><circle cx="${cx}" cy="${cy}" r="${radius}" fill="#FFFFFF"/><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${radius - 2}"/></clipPath><g clip-path="url(#${clipId})"><g transform="translate(${cx + radius * 0.08}, ${cy + radius * 0.06}) skewX(-15) scale(0.92, 1.06)"><text x="0" y="0" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${(radius * 1.24).toFixed(1)}" letter-spacing="-12" fill="${textColor}" text-anchor="middle" dominant-baseline="central">JD</text></g></g></g>`;
}

function syneriseSvg(cx, cy, width, color = "#FFFFFF") {
  const s = width / 470;
  return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${s.toFixed(5)})" fill="none" stroke="${color}" stroke-width="13.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M -182,-26 C -218,-26 -222,-2 -196,2 C -170,6 -174,30 -212,30"/>
    <path d="M -154,-26 L -154,-6 C -154,10 -122,10 -122,-6 L -122,-26"/><line x1="-138" y1="6" x2="-138" y2="30"/>
    <path d="M -94,30 L -94,-4 C -94,-28 -54,-28 -54,-4 L -54,30"/>
    <path d="M 10,27 C -24,33 -36,12 -32,-6 C -28,-24 -8,-29 8,-22 C 20,-16 20,-2 6,-2 L -28,-2"/>
    <path d="M 46,30 L 46,-6 C 46,-24 62,-28 74,-22"/>
    <line x1="98" y1="-8" x2="98" y2="30"/><path d="M 92,-25 Q 98,-29 104,-25"/>
    <path d="M 158,-26 C 122,-26 118,-2 144,2 C 170,6 166,30 128,30"/>
    <path d="M 224,27 C 190,33 178,12 182,-6 C 186,-24 206,-29 222,-22 C 234,-16 234,-2 220,-2 L 186,-2"/>
  </g>`;
}

function archedSurnameSvg(text, cx, cy, baseFontSize, radius = 1150, fill = "#FFFFFF") {
  const chars = [...text];
  const n = chars.length;
  // Auto-fit long surnames like KRZYŻANOWSKI (12 chars) or GUILLEMENOT (11 chars) cleanly inside torso!
  let fontSize = baseFontSize;
  let stepDeg = 6.6;
  if (n >= 11) { fontSize = 114; stepDeg = 4.1; radius = 1280; }
  else if (n >= 9) { fontSize = 132; stepDeg = 4.9; radius = 1220; }
  else if (n >= 7) { fontSize = 154; stepDeg = 5.6; radius = 1180; }
  else if (n <= 4) { fontSize = 176; stepDeg = 7.0; radius = 1150; }

  let out = "";
  for (let i = 0; i < n; i++) {
    const deg = (i - (n - 1) / 2) * stepDeg;
    const rad = (deg * Math.PI) / 180;
    const x = cx + radius * Math.sin(rad);
    const y = cy + radius * (1 - Math.cos(rad));
    out += `<text x="0" y="0" font-family="Arial Narrow, Arial, sans-serif" font-weight="900" font-size="${fontSize}" fill="${fill}" text-anchor="middle" dominant-baseline="central" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${deg.toFixed(2)}) scale(0.86, 1.06)">${chars[i]}</text>`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Kit Specifications (Red = Red jersey + White shorts + White socks; Blue = Royal Blue retro polo)
// ---------------------------------------------------------------------------
export const KITS = {
  red: {
    jerseyHex: "#A60615",
    jerseyDarkHex: "#820410",
    jerseyLineHex: "#66020B",
    goldHex: "#E8C86E",
    shortsHex: "#F4F5F7",
    shortsDarkHex: "#D7DCE3",
    shortsLineHex: "#9EA7B5",
    shortsLogoHex: "#A60615",
    shortsMountainHex: "#1E6F43",
    shortsDrawstringHex: "#A60615",
    shortsCrestOnWhite: true,
    hemBand1: "#0B48B8",
    hemBand2: "#FFFFFF",
    hemBand3: "#A60615",
    sockHex: "#F4F5F7",
    sockRibHex: "#D8DEE6",
    sockStripe1: "#A60615",
    sockStripe2: "#0B48B8",
    sockStarHex: "#A60615",
    bootBaseHex: "#F2F3F5",
    bootAccentHex: "#A60615",
    bootSoleHex: "#15181E",
    jdTextHex: "#2F040B",
    hasDiagonal1906: true,
    hasPoloCollar: false,
    hasPatternedCuffs: false,
  },
  blue: {
    jerseyHex: "#0340A8",
    jerseyDarkHex: "#022D7A",
    jerseyLineHex: "#01205C",
    goldHex: "#E8C86E",
    shortsHex: "#0340A8",
    shortsDarkHex: "#022D7A",
    shortsLineHex: "#01205C",
    shortsLogoHex: "#FFFFFF",
    shortsMountainHex: "#FFFFFF",
    shortsDrawstringHex: "#FFFFFF",
    shortsCrestOnWhite: false,
    hemBand1: "#BC0A1B",
    hemBand2: "#FFFFFF",
    hemBand3: "#022566",
    sockHex: "#0340A8",
    sockRibHex: "#023387",
    sockStripe1: "#FFFFFF",
    sockStripe2: "#BC0A1B",
    sockStarHex: "#FFFFFF",
    bootBaseHex: "#F2F3F5",
    bootAccentHex: "#0340A8",
    bootSoleHex: "#15181E",
    jdTextHex: "#0C1832",
    hasDiagonal1906: false,
    hasPoloCollar: true,
    hasPatternedCuffs: true,
  },
};

// ---------------------------------------------------------------------------
// 1. TORSO FRONT (per kit + skin tone for neck opening!)
// ---------------------------------------------------------------------------
export function makeTorsoFrontSvg(kit, skin, { wienkra = true } = {}) {
  const W = 1540, H = 1280;
  let sashBlock = "";
  if (kit.hasDiagonal1906) {
    const txt = "★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ★ 1906 ";
    sashBlock = `<g>
      <polygon points="990,-80 1510,-80 680,1360 160,1360" fill="${kit.jerseyDarkHex}" opacity="0.62"/>
      <line x1="1065" y1="-80" x2="235" y2="1360" stroke="${kit.jerseyLineHex}" stroke-width="18" opacity="0.16"/>
      <line x1="1185" y1="-80" x2="355" y2="1360" stroke="${kit.jerseyLineHex}" stroke-width="18" opacity="0.16"/>
      <line x1="1305" y1="-80" x2="475" y2="1360" stroke="${kit.jerseyLineHex}" stroke-width="18" opacity="0.16"/>
      <line x1="1425" y1="-80" x2="595" y2="1360" stroke="${kit.jerseyLineHex}" stroke-width="18" opacity="0.16"/>
      <text x="575" y="640" font-family="Arial, sans-serif" font-weight="700" font-size="27" letter-spacing="3.5" fill="${kit.goldHex}" opacity="0.95" text-anchor="middle" transform="rotate(-56.8, 575, 640)">${txt}</text>
      <text x="1095" y="640" font-family="Arial, sans-serif" font-weight="700" font-size="27" letter-spacing="3.5" fill="${kit.goldHex}" opacity="0.95" text-anchor="middle" transform="rotate(-56.8, 1095, 640)">${txt}</text>
    </g>`;
  }

  let collarBlock = "";
  if (kit.hasPoloCollar) {
    collarBlock = `<g>
      <path d="M 730,0 L 810,0 L 806,220 L 770,252 L 734,220 Z" fill="${kit.jerseyDarkHex}" opacity="0.72"/>
      <path d="M 625,0 L 915,0 L 770,136 Z" fill="${skin.base}"/>
      <path d="M 522,0 L 758,108 L 716,222 L 474,126 Z" fill="#FFFFFF" stroke="#C8D3E4" stroke-width="7" stroke-linejoin="round"/>
      <path d="M 1018,0 L 782,108 L 824,222 L 1066,126 Z" fill="#FFFFFF" stroke="#C8D3E4" stroke-width="7" stroke-linejoin="round"/>
      <rect x="742" y="102" width="56" height="90" rx="14" fill="#FFFFFF" stroke="#C8D3E4" stroke-width="5"/>
      <circle cx="770" cy="147" r="17" fill="#F2F4F8" stroke="#96A4BA" stroke-width="4"/>
      <circle cx="765" cy="144" r="2.5" fill="#7D8BA0"/><circle cx="775" cy="144" r="2.5" fill="#7D8BA0"/>
      <circle cx="765" cy="152" r="2.5" fill="#7D8BA0"/><circle cx="775" cy="152" r="2.5" fill="#7D8BA0"/>
    </g>`;
  } else {
    collarBlock = `<g>
      <path d="M 560,0 Q 770,212 980,0 Z" fill="${kit.jerseyDarkHex}"/>
      <path d="M 782,126 Q 890,108 972,0 L 934,0 Q 864,84 782,96 Z" fill="#FFFFFF"/>
      <path d="M 592,0 Q 770,178 948,0 L 912,0 Q 770,140 628,0 Z" fill="${kit.jerseyHex}" stroke="${kit.jerseyLineHex}" stroke-width="4"/>
      <path d="M 628,0 Q 770,142 912,0 Z" fill="${skin.base}"/>
      <path d="M 628,0 Q 770,142 912,0" fill="none" stroke="${skin.shade}" stroke-width="6"/>
    </g>`;
  }

  const torsoDetails = `<g stroke="${kit.jerseyLineHex}" stroke-linecap="round" fill="none">
    <path d="M 480,10 Q 385,185 245,315" stroke-width="7" opacity="0.42"/>
    <path d="M 1060,10 Q 1155,185 1295,315" stroke-width="7" opacity="0.42"/>
    <path d="M 175,1105 Q 335,1086 475,1108" stroke-width="7" opacity="0.36"/>
    <path d="M 1365,1105 Q 1205,1086 1065,1108" stroke-width="7" opacity="0.36"/>
    <path d="M 270,1195 Q 770,1216 1270,1195" stroke-width="6" opacity="0.34"/>
    <line x1="55" y1="1244" x2="1485" y2="1244" stroke-width="5" stroke-dasharray="16,12" opacity="0.32"/>
  </g>`;

  const hemVents = kit.hasPoloCollar
    ? `<polygon points="0,1198 108,1280 0,1280" fill="#FFFFFF" opacity="0.95"/><polygon points="1540,1198 1432,1280 1540,1280" fill="#FFFFFF" opacity="0.95"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  ${sashBlock}${torsoDetails}${hemVents}${collarBlock}
  ${kappaOminiSvg(475, 388, 225, "#FFFFFF")}
  <g>
    <polygon points="${starPoints(1078, 400, 128)}" fill="${kit.jerseyLineHex}" opacity="0.38"/>
    <polygon points="${starPoints(1075, 396, 128)}" fill="#FFFFFF"/>
    <polygon points="${starPoints(1075, 222, 34)}" fill="${kit.goldHex}"/>
  </g>
  ${superSvg(770, 698, 198, "#FFFFFF")}
  ${wienkra ? wienkraSvg(770, 968, 152, "#FFFFFF") : ""}
</svg>`;
}

// ---------------------------------------------------------------------------
// 2. TORSO BACK (per player: surname + number + SYNERISE!)
// ---------------------------------------------------------------------------
export function makeTorsoBackSvg(kit, player, { sponsor = null } = {}) {
  const W = 1540, H = 1280;
  const backCollar = kit.hasPoloCollar
    ? `<path d="M 475,0 L 1065,0 L 1022,124 Q 770,158 518,124 Z" fill="#FFFFFF" stroke="#C8D3E4" stroke-width="6"/>`
    : `<path d="M 555,0 Q 770,74 985,0 Z" fill="#FFFFFF"/><path d="M 588,0 Q 770,42 952,0 Z" fill="${kit.jerseyHex}"/>`;

  const numStr = player.num || "";
  const numScaleX = numStr.length > 1 ? 0.78 : 0.88;
  const numSize   = numStr.length > 1 ? 550 : 585;

  const numBlock = numStr
    ? `<text x="770" y="655" font-family="Arial Narrow, Arial Black, Arial, sans-serif" font-weight="900" font-size="${numSize}" fill="#FFFFFF" text-anchor="middle" dominant-baseline="central" transform="translate(770, 655) scale(${numScaleX}, 1.08) translate(-770, -655)">${numStr}</text>`
    : `<polygon points="${starPoints(770, 650, 165)}" fill="#FFFFFF" opacity="0.95"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  <path d="M 465,12 Q 380,175 245,305" fill="none" stroke="${kit.jerseyLineHex}" stroke-width="6" opacity="0.34"/>
  <path d="M 1075,12 Q 1160,175 1295,305" fill="none" stroke="${kit.jerseyLineHex}" stroke-width="6" opacity="0.34"/>
  <polygon points="0,1208 98,1280 0,1280" fill="#FFFFFF" opacity="0.92"/>
  <polygon points="1540,1208 1442,1280 1540,1280" fill="#FFFFFF" opacity="0.92"/>
  ${backCollar}
  ${archedSurnameSvg(player.surname, 770, kit.hasPoloCollar ? 268 : 246, 170, 1150, "#FFFFFF")}
  ${numBlock}
  ${sponsor ?? syneriseSvg(770, 1084, 740, "#FFFFFF")}
  <line x1="90" y1="1248" x2="1450" y2="1248" stroke="${kit.jerseyLineHex}" stroke-width="5" stroke-dasharray="16,12" opacity="0.28"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// 3. SLEEVES (shared per kit)
// ---------------------------------------------------------------------------
export function makeSleeveSvg(kit, side, { marks = true } = {}) {
  const W = 1320, H = 1260;
  let cuffBlock = "";
  if (kit.hasPatternedCuffs) {
    let diamonds = "";
    const step = 44;
    for (let x = -step; x <= W + step; x += step) {
      diamonds += `<polygon points="${x},1062 ${x + step / 2},1038 ${x + step},1062 ${x + step / 2},1086" fill="none" stroke="${kit.jerseyHex}" stroke-width="6"/>`;
      diamonds += `<circle cx="${x + step / 2}" cy="1062" r="5.5" fill="${kit.jerseyHex}"/>`;
    }
    cuffBlock = `<g><rect x="0" y="1028" width="${W}" height="232" fill="#FFFFFF"/><line x1="0" y1="1028" x2="${W}" y2="1028" stroke="#C8D3E4" stroke-width="6"/>${diamonds}<line x1="0" y1="1096" x2="${W}" y2="1096" stroke="${kit.jerseyHex}" stroke-width="5" opacity="0.78"/></g>`;
  } else {
    cuffBlock = `<g><rect x="0" y="1142" width="${W}" height="118" fill="${kit.jerseyDarkHex}" opacity="0.36"/><line x1="0" y1="1142" x2="${W}" y2="1142" stroke="${kit.jerseyLineHex}" stroke-width="6" opacity="0.48"/></g>`;
  }
  const kappaX = side === "left" ? 590 : 730;
  const jdBlock = side === "left" ? jdBadgeSvg(545, 560, 174, kit.jdTextHex) : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  <line x1="660" y1="0" x2="660" y2="1260" stroke="${kit.jerseyDarkHex}" stroke-width="4" opacity="0.20"/>
  ${marks ? kappaOminiSvg(kappaX, 235, 220, "#FFFFFF") + jdBlock : ""}${cuffBlock}
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. LEGS FRONT (per player: exact shorts number + exact skin tone for knees!)
// ---------------------------------------------------------------------------
export function makeLegsFrontSvg(kit, player, skin, { plainShorts = false } = {}) {
  const W = 1540, H = 1790;
  let sockRibs = "";
  for (let rx = 20; rx < W; rx += 22) {
    sockRibs += `<line x1="${rx}" y1="945" x2="${rx}" y2="1270" stroke="${kit.sockRibHex}" stroke-width="5" opacity="0.35"/>`;
  }
  function bootFront(legCx) {
    const x0 = legCx - 385, w = 770;
    let laces = "";
    for (let i = 0; i < 4; i++) {
      const ly = 1308 + i * 36;
      laces += `<line x1="${legCx - 92}" y1="${ly}" x2="${legCx + 92}" y2="${ly + 14}" stroke="#191D24" stroke-width="11" stroke-linecap="round"/>`;
      laces += `<line x1="${legCx + 92}" y1="${ly}" x2="${legCx - 92}" y2="${ly + 14}" stroke="#191D24" stroke-width="11" stroke-linecap="round"/>`;
    }
    let studs = "";
    for (const dx of [-245, -122, 0, 122, 245]) {
      studs += `<rect x="${legCx + dx - 32}" y="1726" width="64" height="64" rx="8" fill="${kit.bootSoleHex}"/>`;
      studs += `<rect x="${legCx + dx - 18}" y="1742" width="36" height="32" rx="4" fill="${kit.bootAccentHex}"/>`;
    }
    return `<g>
      <rect x="${x0}" y="1268" width="${w}" height="522" fill="${kit.bootBaseHex}"/>
      <rect x="${x0}" y="1268" width="${w}" height="32" fill="${kit.bootAccentHex}"/>
      <polygon points="${x0},1382 ${x0 + 185},1478 ${x0 + 150},1520 ${x0},1446" fill="${kit.bootAccentHex}"/>
      <polygon points="${x0 + w},1382 ${x0 + w - 185},1478 ${x0 + w - 150},1520 ${x0 + w},1446" fill="${kit.bootAccentHex}"/>
      <polygon points="${x0},1492 ${x0 + 205},1586 ${x0 + 175},1626 ${x0},1548" fill="${kit.bootSoleHex}" opacity="0.88"/>
      <polygon points="${x0 + w},1492 ${x0 + w - 205},1586 ${x0 + w - 175},1626 ${x0 + w},1548" fill="${kit.bootSoleHex}" opacity="0.88"/>
      <rect x="${legCx - 122}" y="1294" width="244" height="184" rx="26" fill="#E4E8EF" stroke="#B6C0CE" stroke-width="6"/>
      ${laces}
      <path d="M ${x0 + 40},1684 Q ${legCx},1618 ${x0 + w - 40},1684" fill="none" stroke="${kit.bootSoleHex}" stroke-width="9" opacity="0.62"/>
      <rect x="${x0}" y="1696" width="${w}" height="44" fill="${kit.bootSoleHex}"/>
      <rect x="${x0}" y="1682" width="${w}" height="15" fill="${kit.bootAccentHex}"/>
      ${studs}
    </g>`;
  }

  const numStr = player.num || "";
  const numScaleX = numStr.length > 1 ? 0.80 : 0.92;
  const numText = numStr
    ? `<text x="385" y="408" font-family="Arial Narrow, Arial, sans-serif" font-weight="900" font-size="196" fill="${kit.shortsLogoHex}" text-anchor="middle" dominant-baseline="central" transform="translate(385, 408) scale(${numScaleX}, 1.05) translate(-385, -408)">${numStr}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="735" fill="${kit.shortsHex}"/>
  <rect x="0" y="0" width="${W}" height="145" fill="${kit.shortsDarkHex}" opacity="0.45"/>
  <line x1="0" y1="145" x2="${W}" y2="145" stroke="${kit.shortsLineHex}" stroke-width="7" opacity="0.65"/>
  <path d="M 738,84 Q 726,162 694,202" fill="none" stroke="${kit.shortsDrawstringHex}" stroke-width="10" stroke-linecap="round" opacity="0.88"/>
  <path d="M 802,84 Q 814,162 846,202" fill="none" stroke="${kit.shortsDrawstringHex}" stroke-width="10" stroke-linecap="round" opacity="0.88"/>
  <path d="M 110,255 Q 385,282 645,255" fill="none" stroke="${kit.shortsLineHex}" stroke-width="6" opacity="0.42"/>
  <path d="M 895,255 Q 1165,282 1430,255" fill="none" stroke="${kit.shortsLineHex}" stroke-width="6" opacity="0.42"/>

  <g>
    ${numText}
    ${plainShorts ? "" : kit.shortsCrestOnWhite
      ? `<polygon points="${starPoints(385, 502, 17)}" fill="${kit.goldHex}"/>
         <g transform="translate(385, 592)">
           <path d="M 0,-78 C 46,-60 66,-48 66,-18 C 66,34 32,64 0,80 C -32,64 -66,34 -66,-18 C -66,-48 -46,-60 0,-78 Z" fill="#A60615" stroke="${kit.goldHex}" stroke-width="7"/>
           <polygon points="${starPoints(0, 2, 46)}" fill="#FFFFFF"/>
         </g>`
      : `<polygon points="${starPoints(385, 508, 19)}" fill="${kit.goldHex}"/>
         <polygon points="${starPoints(385, 594, 72)}" fill="#FFFFFF"/>`}
  </g>
  <g>
    ${plainShorts
      ? kappaOminiSvg(1165, 420, 220, kit.shortsLogoHex)
      : szubrytSvg(1165, 466, 350, kit.shortsLogoHex, kit.shortsMountainHex) + kappaOminiSvg(1165, 598, 200, kit.shortsLogoHex)}
  </g>

  <rect x="0" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="0" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="0" y="718" width="695" height="17" fill="${kit.hemBand3}"/>
  <rect x="845" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="845" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="845" y="718" width="695" height="17" fill="${kit.hemBand3}"/>

  <rect x="0" y="735" width="${W}" height="210" fill="${skin.base}"/>
  <rect x="0" y="735" width="${W}" height="24" fill="${skin.shade}" opacity="0.52"/>
  <path d="M 305,848 Q 385,872 465,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>
  <path d="M 1085,848 Q 1165,872 1245,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>

  <rect x="0" y="945" width="${W}" height="325" fill="${kit.sockHex}"/>
  ${sockRibs}
  <rect x="0" y="982" width="${W}" height="34" fill="${kit.sockStripe1}"/>
  <rect x="0" y="1038" width="${W}" height="24" fill="${kit.sockStripe2}"/>
  <line x1="0" y1="945" x2="${W}" y2="945" stroke="#000000" stroke-width="6" opacity="0.22"/>
  <polygon points="${starPoints(385, 1152, 36)}" fill="${kit.sockStarHex}" opacity="0.94"/>
  <polygon points="${starPoints(1165, 1152, 36)}" fill="${kit.sockStarHex}" opacity="0.94"/>

  ${bootFront(385)}${bootFront(1165)}
</svg>`;
}

export function makeLegsBackSvg(kit, skin) {
  const W = 1540, H = 1580;
  let sockRibs = "";
  for (let rx = 20; rx < W; rx += 22) {
    sockRibs += `<line x1="${rx}" y1="945" x2="${rx}" y2="1270" stroke="${kit.sockRibHex}" stroke-width="5" opacity="0.35"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="735" fill="${kit.shortsHex}"/>
  <rect x="0" y="0" width="${W}" height="145" fill="${kit.shortsDarkHex}" opacity="0.35"/>
  <rect x="0" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="0" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="0" y="718" width="695" height="17" fill="${kit.hemBand3}"/>
  <rect x="845" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="845" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="845" y="718" width="695" height="17" fill="${kit.hemBand3}"/>
  <rect x="0" y="735" width="${W}" height="210" fill="${skin.base}"/>
  <rect x="0" y="735" width="${W}" height="22" fill="${skin.shade}" opacity="0.45"/>
  <rect x="0" y="945" width="${W}" height="325" fill="${kit.sockHex}"/>
  ${sockRibs}
  <rect x="0" y="982" width="${W}" height="34" fill="${kit.sockStripe1}"/>
  <rect x="0" y="1038" width="${W}" height="24" fill="${kit.sockStripe2}"/>
  <rect x="0" y="1270" width="${W}" height="310" fill="${kit.bootBaseHex}"/>
  <rect x="0" y="1270" width="${W}" height="32" fill="${kit.bootAccentHex}"/>
  <rect x="0" y="1388" width="${W}" height="24" fill="${kit.bootAccentHex}" opacity="0.85"/>
  <rect x="0" y="1428" width="${W}" height="18" fill="${kit.bootSoleHex}" opacity="0.72"/>
  <rect x="0" y="1508" width="${W}" height="72" fill="${kit.bootSoleHex}"/>
  <rect x="0" y="1494" width="${W}" height="16" fill="${kit.bootAccentHex}"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function buildVariant(variant, outDir, roster) {
  const kit = KITS[variant];
  if (!kit) throw new Error(`Unknown variant: ${variant}`);

  fs.mkdirSync(outDir, { recursive: true });
  const tasks = [];

  // 1. Shared sleeves
  tasks.push(["sleeve_left.png",  makeSleeveSvg(kit, "left")]);
  tasks.push(["sleeve_right.png", makeSleeveSvg(kit, "right")]);

  // 2. Shared torso_front & legs_back per skin tone present in the roster
  const skinsUsed = [...new Set(roster.map(p => p.skin))];
  for (const sk of skinsUsed) {
    const skin = SKIN_PALETTE[sk];
    tasks.push([`torso_front_${sk}.png`, makeTorsoFrontSvg(kit, skin)]);
    tasks.push([`legs_back_${sk}.png`,   makeLegsBackSvg(kit, skin)]);
  }

  // 3. Per-player prints (surname + number on the back, number on the shorts)
  for (const p of roster) {
    const skin = SKIN_PALETTE[p.skin];
    const key = p.texKey || `${String(p.idx).padStart(2, "0")}_${p.slug}`;
    tasks.push([`torso_back_${key}.png`, makeTorsoBackSvg(kit, p)]);
    tasks.push([`legs_front_${key}.png`, makeLegsFrontSvg(kit, p, skin)]);
  }

  const batchSize = 12;
  for (let i = 0; i < tasks.length; i += batchSize) {
    await Promise.all(
      tasks.slice(i, i + batchSize).map(async ([fname, svg]) => {
        // full-size raster first, then the web size: the same two steps the sets were first made with
        const full = await sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toBuffer();
        await sharp(full)
          .resize({ width: OUT_WIDTH, kernel: "lanczos3" })
          .png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 })
          .toFile(path.join(outDir, fname));
      })
    );
  }
  console.log(`Generated ${tasks.length} textures for [${variant}] squad (${roster.length} players) -> ${outDir}`);
}

async function main() {
  const { variant, outDir, rosterPath } = parseArgs();
  const roster = JSON.parse(fs.readFileSync(rosterPath, "utf8"));
  for (const v of variant ? [variant] : ["red", "blue"]) {
    await buildVariant(v, outDir || path.join(ROOT, "public/assets/tex", v), roster);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
