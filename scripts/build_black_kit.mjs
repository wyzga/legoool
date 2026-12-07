#!/usr/bin/env node
/**
 * Wisła's third match kit: black, with a tonal geometric weave, white marks and red-white-blue trims
 * on the collar, the cuffs, the shorts hem and the socks. Worn in Twierdza Reymonta against the
 * club whose data says so (src/fortress/clubs.js, wislaKit: 'black').
 *
 * Same SVG pad prints and file names as the red and blue sets (public/assets/tex/{red,blue}), written
 * straight at the web size (512 px wide) to public/assets/tex/black.
 *
 * Usage:
 *   node scripts/build_black_kit.mjs [--outDir <dir>] [--roster <roster.json>]
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const sharp = require("C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_WIDTH = 512;

function parseArgs() {
  const args = process.argv.slice(2);
  let outDir = path.join(ROOT, "public/assets/tex/black");
  let rosterPath = path.join(ROOT, "public/assets/roster.json");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--outDir" && args[i + 1]) outDir = args[++i];
    if (args[i] === "--roster" && args[i + 1]) rosterPath = args[++i];
  }
  return { outDir, rosterPath };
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

function kappaOminiSvg(cx, cy, width, fill = "#FFFFFF") {
  const scale = width / 200;
  const rightFigure = [
    `M 12,-54 C 21,-54 27,-47 26,-38 C 25,-29 18,-23 11,-24 C 5,-25 3,-32 4,-40 C 5,-48 7,-54 12,-54 Z`,
    `M 3,-19 C 14,-19 22,-13 28,-2 L 42,-16 C 49,-23 58,-21 63,-11 L 83,28 L 98,35`,
    `C 101,37 101,42 97,44 L 81,50 C 75,52 70,48 67,41 L 53,12 L 42,27 L 66,35 L 63,46`,
    `L 23,46 C 10,46 3,39 3,26 L 3,-19 Z`,
    `M 25,10 L 40,-3 L 36,20 L 23,22 Z`,
  ].join(" ");
  return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale.toFixed(5)})" fill="${fill}" fill-rule="evenodd"><path d="${rightFigure}"/><path d="${rightFigure}" transform="scale(-1, 1)"/></g>`;
}

function superbetSvg(cx, cy, fontSize, fill = "#FFFFFF") {
  return `<text x="${cx}" y="${cy}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${(fontSize * 0.015).toFixed(1)}" fill="${fill}" text-anchor="middle" dominant-baseline="central" transform="translate(${cx}, ${cy}) scale(0.86, 1.02) translate(${-cx}, ${-cy})">SUPERBET</text>`;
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
// Kit specification: black shirt, shorts and socks; white marks; red-white-blue trims
// ---------------------------------------------------------------------------
const TRI = { red: "#D21F2B", white: "#FFFFFF", blue: "#1F4FC4" };

const KIT = {
  jerseyHex: "#15161A",
  jerseyDarkHex: "#0A0B0E",
  jerseyLineHex: "#454954", // seams are lighter than the cloth: a dark line does not show on black
  weaveHex: "#2B2E36",
  weaveLightHex: "#393D48",
  goldHex: "#E8C86E",
  shortsHex: "#15161A",
  shortsDarkHex: "#0A0B0E",
  shortsLineHex: "#454954",
  shortsLogoHex: "#FFFFFF",
  shortsMountainHex: "#FFFFFF",
  shortsDrawstringHex: "#FFFFFF",
  hemBand1: TRI.blue,
  hemBand2: TRI.white,
  hemBand3: TRI.red,
  sockHex: "#15161A",
  sockRibHex: "#2C2F37",
  sockStarHex: "#FFFFFF",
  bootBaseHex: "#F2F3F5",
  bootAccentHex: "#C8102E",
  bootSoleHex: "#15181E",
  jdTextHex: "#101114",
};

/**
 * The tonal weave of the shirt: a lattice of tall diamonds made of wide bands split down the middle,
 * with a thinner line running beside every band that leans one way (so the cloth reads as woven,
 * not as a plain grid). The tile is 220 px wide, so it repeats exactly 7 times across the torso
 * (1540) and 6 times around the sleeve (1320): the print closes on the side seams without a step.
 */
function weaveDefs(kit, id) {
  const TW = 220, TH = 300, HX = TW / 2, HY = TH / 2;
  const zig = (y, up) => {
    // one zigzag across the tile (with a margin so the miter joins are whole at the tile edge)
    const a = up ? y + HY : y, b = up ? y : y + HY;
    const k = HY / HX;
    return `M ${-20},${a + (up ? 20 * k : -20 * k)} L 0,${a} L ${HX},${b} L ${TW},${a} L ${TW + 20},${a + (up ? 20 * k : -20 * k)}`;
  };
  let d = "";
  for (const oy of [-TH, 0, TH]) {
    // wide bands, both ways: the diamond lattice
    d += `<path d="${zig(oy, false)}" fill="none" stroke="${kit.weaveHex}" stroke-width="42"/>`;
    d += `<path d="${zig(oy + HY, true)}" fill="none" stroke="${kit.weaveHex}" stroke-width="42"/>`;
    // the thinner companion lines
    d += `<path d="${zig(oy + 76, false)}" fill="none" stroke="${kit.weaveLightHex}" stroke-width="11"/>`;
    d += `<path d="${zig(oy + HY - 76, true)}" fill="none" stroke="${kit.weaveLightHex}" stroke-width="11" opacity="0.55"/>`;
    // the split down the middle of every wide band
    d += `<path d="${zig(oy, false)}" fill="none" stroke="${kit.jerseyDarkHex}" stroke-width="7"/>`;
    d += `<path d="${zig(oy + HY, true)}" fill="none" stroke="${kit.jerseyDarkHex}" stroke-width="7"/>`;
  }
  return `<defs><pattern id="${id}" width="${TW}" height="${TH}" patternUnits="userSpaceOnUse">${d}</pattern></defs>`;
}

// ---------------------------------------------------------------------------
// 1. TORSO FRONT (per kit + skin tone for neck opening!)
// ---------------------------------------------------------------------------
function makeTorsoFrontSvg(kit, skin) {
  const W = 1540, H = 1280;

  // V collar: black rib, the three colours on both sides where it meets the shoulders
  const triStripe = (k, col, mirror) => {
    const x0 = 556 + 24 * k;
    const pts = [[x0, 0], [x0 + 24, 0], [x0 + 24 + 96, 96], [x0 + 96, 96]]
      .map(([x, y]) => `${mirror ? W - x : x},${y}`).join(" ");
    return `<polygon points="${pts}" fill="${col}"/>`;
  };
  const collarBlock = `<g>
    <path d="M 556,0 L 770,214 L 984,0 L 912,0 L 770,142 L 628,0 Z" fill="${kit.jerseyDarkHex}"/>
    <path d="M 556,0 L 770,214 L 984,0" fill="none" stroke="${kit.jerseyLineHex}" stroke-width="5" opacity="0.75"/>
    ${triStripe(0, TRI.red, false)}${triStripe(1, TRI.white, false)}${triStripe(2, TRI.blue, false)}
    ${triStripe(0, TRI.red, true)}${triStripe(1, TRI.white, true)}${triStripe(2, TRI.blue, true)}
    <path d="M 628,0 L 770,142 L 912,0 Z" fill="${skin.base}"/>
    <path d="M 628,0 L 770,142 L 912,0" fill="none" stroke="${skin.shade}" stroke-width="6" stroke-linejoin="round"/>
  </g>`;

  const torsoDetails = `<g stroke="${kit.jerseyLineHex}" stroke-linecap="round" fill="none">
    <path d="M 480,10 Q 385,185 245,315" stroke-width="7" opacity="0.55"/>
    <path d="M 1060,10 Q 1155,185 1295,315" stroke-width="7" opacity="0.55"/>
    <path d="M 270,1195 Q 770,1216 1270,1195" stroke-width="6" opacity="0.40"/>
    <line x1="55" y1="1244" x2="1485" y2="1244" stroke-width="5" stroke-dasharray="16,12" opacity="0.45"/>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${weaveDefs(kit, "weave")}
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  <rect width="${W}" height="${H}" fill="url(#weave)"/>
  ${torsoDetails}${collarBlock}
  ${kappaOminiSvg(475, 388, 225, "#FFFFFF")}
  <g>
    <polygon points="${starPoints(1075, 396, 128)}" fill="#FFFFFF"/>
    <polygon points="${starPoints(1075, 222, 34)}" fill="${kit.goldHex}"/>
  </g>
  ${superbetSvg(770, 698, 198, "#FFFFFF")}
  ${wienkraSvg(770, 968, 152, "#FFFFFF")}
</svg>`;
}

// ---------------------------------------------------------------------------
// 2. TORSO BACK (per player: surname + number + SYNERISE!)
// ---------------------------------------------------------------------------
function makeTorsoBackSvg(kit, player) {
  const W = 1540, H = 1280;
  // the back of the collar carries the three colours all the way round
  const backCollar = `<path d="M 536,0 Q 770,188 1004,0 Z" fill="${TRI.red}"/><path d="M 553,0 Q 770,150 987,0 Z" fill="${TRI.white}"/><path d="M 570,0 Q 770,112 970,0 Z" fill="${TRI.blue}"/><path d="M 588,0 Q 770,74 952,0 Z" fill="${kit.jerseyDarkHex}"/>`;

  const numStr = player.num || "";
  const numScaleX = numStr.length > 1 ? 0.78 : 0.88;
  const numSize   = numStr.length > 1 ? 550 : 585;

  const numBlock = numStr
    ? `<text x="770" y="655" font-family="Arial Narrow, Arial Black, Arial, sans-serif" font-weight="900" font-size="${numSize}" fill="#FFFFFF" text-anchor="middle" dominant-baseline="central" transform="translate(770, 655) scale(${numScaleX}, 1.08) translate(-770, -655)">${numStr}</text>`
    : `<polygon points="${starPoints(770, 650, 165)}" fill="#FFFFFF" opacity="0.95"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${weaveDefs(kit, "weave")}
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  <rect width="${W}" height="${H}" fill="url(#weave)"/>
  <path d="M 465,12 Q 380,175 245,305" fill="none" stroke="${kit.jerseyLineHex}" stroke-width="6" opacity="0.5"/>
  <path d="M 1075,12 Q 1160,175 1295,305" fill="none" stroke="${kit.jerseyLineHex}" stroke-width="6" opacity="0.5"/>
  ${backCollar}
  ${archedSurnameSvg(player.surname, 770, 262, 170, 1150, "#FFFFFF")}
  ${numBlock}
  ${syneriseSvg(770, 1084, 740, "#FFFFFF")}
  <line x1="90" y1="1248" x2="1450" y2="1248" stroke="${kit.jerseyLineHex}" stroke-width="5" stroke-dasharray="16,12" opacity="0.45"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// 3. SLEEVES (shared per kit)
// ---------------------------------------------------------------------------
function makeSleeveSvg(kit, side) {
  const W = 1320, H = 1260;
  // cuff: a black rib and the three colours at the very edge
  const cuffBlock = `<g>
    <rect x="0" y="1120" width="${W}" height="140" fill="${kit.jerseyDarkHex}"/>
    <rect x="0" y="1152" width="${W}" height="34" fill="${TRI.blue}"/>
    <rect x="0" y="1186" width="${W}" height="34" fill="${TRI.white}"/>
    <rect x="0" y="1220" width="${W}" height="40" fill="${TRI.red}"/>
  </g>`;
  const kappaX = side === "left" ? 590 : 730;
  const jdBlock = side === "left" ? jdBadgeSvg(545, 560, 174, kit.jdTextHex) : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${weaveDefs(kit, "weave")}
  <rect width="${W}" height="${H}" fill="${kit.jerseyHex}"/>
  <rect width="${W}" height="${H}" fill="url(#weave)"/>
  ${kappaOminiSvg(kappaX, 235, 220, "#FFFFFF")}
  ${jdBlock}${cuffBlock}
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. LEGS FRONT (per player: exact shorts number + exact skin tone for knees!)
// ---------------------------------------------------------------------------
function makeLegsFrontSvg(kit, player, skin) {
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
    <polygon points="${starPoints(385, 508, 19)}" fill="${kit.goldHex}"/>
    <polygon points="${starPoints(385, 594, 72)}" fill="#FFFFFF"/>
  </g>
  <g>
    ${szubrytSvg(1165, 466, 350, kit.shortsLogoHex, kit.shortsMountainHex)}
    ${kappaOminiSvg(1165, 598, 200, kit.shortsLogoHex)}
  </g>

  <rect x="0" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="0" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="0" y="718" width="695" height="17" fill="${kit.hemBand3}"/>
  <rect x="845" y="676" width="695" height="20" fill="${kit.hemBand1}"/><rect x="845" y="696" width="695" height="22" fill="${kit.hemBand2}"/><rect x="845" y="718" width="695" height="17" fill="${kit.hemBand3}"/>

  <rect x="0" y="735" width="${W}" height="210" fill="${skin.base}"/>
  <rect x="0" y="735" width="${W}" height="24" fill="${skin.shade}" opacity="0.52"/>
  <path d="M 305,848 Q 385,872 465,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>
  <path d="M 1085,848 Q 1165,872 1245,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>

  <rect x="0" y="945" width="${W}" height="325" fill="${kit.sockHex}"/>
  ${sockRibs}
  <rect x="0" y="978" width="${W}" height="28" fill="${TRI.blue}"/>
  <rect x="0" y="1006" width="${W}" height="28" fill="${TRI.white}"/>
  <rect x="0" y="1034" width="${W}" height="28" fill="${TRI.red}"/>
  <line x1="0" y1="945" x2="${W}" y2="945" stroke="${kit.sockRibHex}" stroke-width="6" opacity="0.8"/>
  <polygon points="${starPoints(385, 1152, 36)}" fill="${kit.sockStarHex}" opacity="0.94"/>
  <polygon points="${starPoints(1165, 1152, 36)}" fill="${kit.sockStarHex}" opacity="0.94"/>

  ${bootFront(385)}${bootFront(1165)}
</svg>`;
}

function makeLegsBackSvg(kit, skin) {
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
  <rect x="0" y="978" width="${W}" height="28" fill="${TRI.blue}"/>
  <rect x="0" y="1006" width="${W}" height="28" fill="${TRI.white}"/>
  <rect x="0" y="1034" width="${W}" height="28" fill="${TRI.red}"/>
  <rect x="0" y="1270" width="${W}" height="310" fill="${kit.bootBaseHex}"/>
  <rect x="0" y="1270" width="${W}" height="32" fill="${kit.bootAccentHex}"/>
  <rect x="0" y="1388" width="${W}" height="24" fill="${kit.bootAccentHex}" opacity="0.85"/>
  <rect x="0" y="1428" width="${W}" height="18" fill="${kit.bootSoleHex}" opacity="0.72"/>
  <rect x="0" y="1508" width="${W}" height="72" fill="${kit.bootSoleHex}"/>
  <rect x="0" y="1494" width="${W}" height="16" fill="${kit.bootAccentHex}"/>
</svg>`;
}

async function main() {
  const { outDir, rosterPath } = parseArgs();
  const kit = KIT;
  const roster = JSON.parse(fs.readFileSync(rosterPath, "utf8"));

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
      tasks.slice(i, i + batchSize).map(([fname, svg]) =>
        sharp(Buffer.from(svg))
          .resize({ width: OUT_WIDTH, kernel: "lanczos3" })
          .flatten({ background: "#000000" })
          // a dark tonal print with a few flat inks: an indexed palette keeps a file near the size of the red set
          .png({ compressionLevel: 9, palette: true, colors: 96, dither: 0 })
          .toFile(path.join(outDir, fname))
      )
    );
  }
  console.log(`Generated ${tasks.length} textures for the black kit (${roster.length} players) -> ${outDir}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
