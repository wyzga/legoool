#!/usr/bin/env node
/**
 * Wisła Kraków Authentic Neon Pink + Electric Lime-Yellow Goalkeeper Kit Pipeline
 *
 * Generates:
 *  1. 512px web PNG textures in public/assets/gk/ (exact UV layout of generate_squad_textures.mjs):
 *     - sleeve_left.png, sleeve_right.png
 *     - torso_front_<skin>.png & legs_back_<skin>.png (all 5 skin tones)
 *     - torso_back_<idx>_<slug>.png & legs_front_<idx>_<slug>.png (all 4 GKs + all 24 outfielders for slot-0 safety)
 *  2. 4 Blender 5.2 Cycles-rendered high-res pink GK LEGO minifigure portrait cards (480x600 PNG)
 *     in C:\GitHub\R22\blender\druzyna\bramkarze\ with dark charcoal GK glove hands (#1B2028)
 *  3. 4 web-optimized 240x300 WebP thumbnails in public/assets/gk/portraits/
 *  4. gk-manifest.json in public/assets/gk/gk-manifest.json
 *
 * Usage:
 *   node scripts/build_gk_kit.mjs [--skipBlender] [--samples 24] [--debugPreview <dir>]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

const BLENDER_EXE = "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe";
const BLENDER_DIR = "C:\\GitHub\\R22\\blender";
const ROSTER_PATH = path.join(BLENDER_DIR, "squad_roster.json");
const OUT_GK_DIR = "C:\\GitHub\\R22\\lego-wisla-gra\\public\\assets\\gk";
const OUT_PORTRAITS_DIR = path.join(OUT_GK_DIR, "portraits");
const OUT_HIRES_CARDS_DIR = path.join(BLENDER_DIR, "druzyna", "bramkarze");

const GK_COLORS = {
  baseHex: "#FF1B8D",
  camoLightHex: "#FF66B3",
  camoBrightHex: "#FF85C2",
  camoDarkHex: "#CC0869",
  seamDarkHex: "#99054E",
  accentLimeHex: "#D4FF28",
  accentLimeShade: "#9EC70A",
  sponsorYellowHex: "#EEFF2A",
  goldHex: "#FFD54A",
  shortsHex: "#FF1B8D",
  shortsDarkHex: "#CF096B",
  shortsLineHex: "#9E0550",
  sockHex: "#FF1B8D",
  sockRibHex: "#CC0869",
  gloveHex: "#1B2028",
  cleatBaseHex: "#161920",
  cleatTongueHex: "#232833",
  cleatSoleHex: "#0B0D12",
  jdTextHex: "#240814",
};

const SKIN_PALETTE = {
  fair_nougat:     { base: "#F6D0AE", shade: "#D4A47D", line: "#C4926B" },
  light_nougat:    { base: "#F2C89E", shade: "#CC9C73", line: "#BC8C63" },
  warm_tan:        { base: "#E7B78C", shade: "#BF8D63", line: "#AE7D54" },
  deep_brown:      { base: "#6A3F28", shade: "#4E2B19", line: "#3E2012" },
  very_deep_brown: { base: "#52301E", shade: "#391F12", line: "#2C160C" },
};

function parseArgs() {
  const args = process.argv.slice(2);
  let skipBlender = false;
  let samples = 24;
  let debugPreview = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--skipBlender") skipBlender = true;
    if (args[i] === "--samples" && args[i + 1]) samples = parseInt(args[++i], 10);
    if (args[i] === "--debugPreview" && args[i + 1]) debugPreview = args[++i];
  }
  return { skipBlender, samples, debugPreview };
}

// ---------------------------------------------------------------------------
// Exact geometric SVG helpers matching generate_squad_textures.mjs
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

function kappaOminiSvg(cx, cy, width, fill = "#FFFFFF", shadow = null) {
  const scale = width / 200;
  const rightFigure = [
    `M 12,-54 C 21,-54 27,-47 26,-38 C 25,-29 18,-23 11,-24 C 5,-25 3,-32 4,-40 C 5,-48 7,-54 12,-54 Z`,
    `M 3,-19 C 14,-19 22,-13 28,-2 L 42,-16 C 49,-23 58,-21 63,-11 L 83,28 L 98,35`,
    `C 101,37 101,42 97,44 L 81,50 C 75,52 70,48 67,41 L 53,12 L 42,27 L 66,35 L 63,46`,
    `L 23,46 C 10,46 3,39 3,26 L 3,-19 Z`,
    `M 25,10 L 40,-3 L 36,20 L 23,22 Z`,
  ].join(" ");
  const sh = shadow
    ? `<g transform="translate(${(cx + 3).toFixed(1)}, ${(cy + 4).toFixed(1)}) scale(${scale.toFixed(5)})" fill="${shadow}" opacity="0.42" fill-rule="evenodd"><path d="${rightFigure}"/><path d="${rightFigure}" transform="scale(-1, 1)"/></g>`
    : "";
  return `${sh}<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale.toFixed(5)})" fill="${fill}" fill-rule="evenodd"><path d="${rightFigure}"/><path d="${rightFigure}" transform="scale(-1, 1)"/></g>`;
}

function superbetSvg(cx, cy, fontSize, fill = "#EEFF2A", shadow = "#9B0850") {
  const mk = (dx, dy, f, op = 1) =>
    `<text x="${cx + dx}" y="${cy + dy}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${(fontSize * 0.015).toFixed(1)}" fill="${f}" opacity="${op}" text-anchor="middle" dominant-baseline="central" transform="translate(${cx + dx}, ${cy + dy}) scale(0.86, 1.02) translate(${-(cx + dx)}, ${-(cy + dy)})">SUPERBET</text>`;
  return `<g>${shadow ? mk(4, 5, shadow, 0.52) : ""}${mk(0, 0, fill, 1)}</g>`;
}

function wienkraSvg(cx, cy, fontSize, fill = "#EEFF2A", shadow = "#9B0850") {
  const barW1 = fontSize * 1.40;
  const barW2 = fontSize * 0.92;
  const barH  = fontSize * 0.175;
  const barRightX = cx + fontSize * 2.26;
  const barY1 = cy - fontSize * 0.56;
  const barY2 = cy - fontSize * 0.82;
  const mk = (dx, dy, f, op = 1) => `<g fill="${f}" opacity="${op}">
    <text x="${cx + dx}" y="${cy + dy + fontSize * 0.06}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${(fontSize * 0.01).toFixed(1)}" text-anchor="middle" dominant-baseline="central" transform="translate(${cx + dx}, ${cy + dy}) scale(0.87, 1.00) translate(${-(cx + dx)}, ${-(cy + dy)})">WIENKRA</text>
    <rect x="${(barRightX - barW1 + dx).toFixed(1)}" y="${(barY1 + dy).toFixed(1)}" width="${barW1.toFixed(1)}" height="${barH.toFixed(1)}" rx="1.5"/>
    <rect x="${(barRightX - barW2 + dx).toFixed(1)}" y="${(barY2 + dy).toFixed(1)}" width="${barW2.toFixed(1)}" height="${barH.toFixed(1)}" rx="1.5"/>
  </g>`;
  return `<g>${shadow ? mk(3, 4, shadow, 0.50) : ""}${mk(0, 0, fill, 1)}</g>`;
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

function jdBadgeNeonSvg(cx, cy, radius, bgFill = "#EEFF2A", textColor = "#240814") {
  const clipId = `jdClipGk_${Math.round(cx)}_${Math.round(cy)}`;
  return `<g>
    <circle cx="${cx + 3}" cy="${cy + 4}" r="${radius + 2}" fill="#8F064B" opacity="0.45"/>
    <circle cx="${cx}" cy="${cy}" r="${radius}" fill="${bgFill}" stroke="#D4FF28" stroke-width="4"/>
    <clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${radius - 3}"/></clipPath>
    <g clip-path="url(#${clipId})">
      <g transform="translate(${cx + radius * 0.08}, ${cy + radius * 0.06}) skewX(-15) scale(0.92, 1.06)">
        <text x="0" y="0" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${(radius * 1.24).toFixed(1)}" letter-spacing="-12" fill="${textColor}" text-anchor="middle" dominant-baseline="central">JD</text>
      </g>
    </g>
  </g>`;
}

function syneriseSvg(cx, cy, width, color = "#EEFF2A", shadow = "#9B0850") {
  const s = width / 470;
  const paths = `
    <path d="M -182,-26 C -218,-26 -222,-2 -196,2 C -170,6 -174,30 -212,30"/>
    <path d="M -154,-26 L -154,-6 C -154,10 -122,10 -122,-6 L -122,-26"/><line x1="-138" y1="6" x2="-138" y2="30"/>
    <path d="M -94,30 L -94,-4 C -94,-28 -54,-28 -54,-4 L -54,30"/>
    <path d="M 10,27 C -24,33 -36,12 -32,-6 C -28,-24 -8,-29 8,-22 C 20,-16 20,-2 6,-2 L -28,-2"/>
    <path d="M 46,30 L 46,-6 C 46,-24 62,-28 74,-22"/>
    <line x1="98" y1="-8" x2="98" y2="30"/><path d="M 92,-25 Q 98,-29 104,-25"/>
    <path d="M 158,-26 C 122,-26 118,-2 144,2 C 170,6 166,30 128,30"/>
    <path d="M 224,27 C 190,33 178,12 182,-6 C 186,-24 206,-29 222,-22 C 234,-16 234,-2 220,-2 L 186,-2"/>
  `;
  const sh = shadow
    ? `<g transform="translate(${(cx + 3).toFixed(1)}, ${(cy + 4).toFixed(1)}) scale(${s.toFixed(5)})" fill="none" stroke="${shadow}" stroke-width="15" opacity="0.48" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
    : "";
  return `${sh}<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${s.toFixed(5)})" fill="none" stroke="${color}" stroke-width="13.5" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
}

function archedSurnameSvg(text, cx, cy, baseFontSize, radius = 1150, fill = "#EEFF2A", shadow = "#9B0850") {
  const chars = [...text];
  const n = chars.length;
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
    if (shadow) {
      out += `<text x="0" y="0" font-family="Arial Narrow, Arial, sans-serif" font-weight="900" font-size="${fontSize}" fill="${shadow}" opacity="0.50" text-anchor="middle" dominant-baseline="central" transform="translate(${(x + 3).toFixed(1)}, ${(y + 4).toFixed(1)}) rotate(${deg.toFixed(2)}) scale(0.86, 1.06)">${chars[i]}</text>`;
    }
    out += `<text x="0" y="0" font-family="Arial Narrow, Arial, sans-serif" font-weight="900" font-size="${fontSize}" fill="${fill}" text-anchor="middle" dominant-baseline="central" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${deg.toFixed(2)}) scale(0.86, 1.06)">${chars[i]}</text>`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Organic Wavy Lighter-Pink Camo Patches (#FF66B3 + subtle tonal depth)
// Balanced ~35% lighter camo over rich ~65% vibrant Hot Neon Pink (#FF1B8D)
// so the jersey stays electric hot-pink under AgX & Three.js tone mapping!
// ---------------------------------------------------------------------------
function makeTorsoCamoSvg(opacityScale = 1.0) {
  const opLight = (0.78 * opacityScale).toFixed(2);
  const opHi = (0.36 * opacityScale).toFixed(2);
  const opDark = (0.58 * opacityScale).toFixed(2);
  return `<g>
    <!-- Deeper hot-magenta organic wavy camo pools for bold depth -->
    <g fill="${GK_COLORS.camoDarkHex}" opacity="${opDark}">
      <path d="M -50,235 C 95,180 185,295 315,260 C 425,230 480,335 415,415 C 345,500 185,435 80,505 C -25,575 -75,410 -50,235 Z"/>
      <path d="M 1110,165 C 1255,105 1425,205 1590,155 L 1590,415 C 1445,445 1350,350 1235,388 C 1105,430 1015,280 1110,165 Z"/>
      <path d="M 460,555 C 615,490 775,585 935,540 C 1065,505 1130,615 1045,700 C 955,790 770,715 625,765 C 480,815 350,660 460,555 Z"/>
      <path d="M 140,885 C 295,825 465,915 600,875 C 715,840 775,955 695,1045 C 610,1140 435,1065 295,1120 C 155,1175 45,1005 140,885 Z"/>
      <path d="M 1030,860 C 1195,795 1395,895 1600,845 L 1600,1155 C 1435,1190 1285,1085 1135,1135 C 995,1180 915,965 1030,860 Z"/>
    </g>
    <!-- Signature organic wavy lighter-pink (#FF66B3) fluid camo ribbons & patches -->
    <g fill="${GK_COLORS.camoLightHex}" opacity="${opLight}">
      <path d="M 275,165 C 365,110 475,180 565,150 C 635,126 675,205 605,260 C 530,320 420,255 330,295 C 245,332 195,245 275,165 Z"/>
      <path d="M 835,140 C 940,85 1055,165 1165,130 C 1245,105 1290,185 1225,245 C 1155,310 1035,240 945,275 C 855,310 765,215 835,140 Z"/>
      <path d="M -45,495 C 95,435 205,535 335,495 C 435,465 495,555 425,630 C 350,710 215,635 110,680 C 15,720 -80,625 -45,495 Z"/>
      <path d="M 1240,465 C 1365,415 1485,505 1605,460 L 1605,675 C 1485,710 1390,630 1285,665 C 1175,700 1135,535 1240,465 Z"/>
      <path d="M 655,395 C 755,345 875,420 975,390 C 1055,365 1095,445 1030,505 C 960,568 845,505 750,535 C 660,565 575,470 655,395 Z"/>
      <path d="M 155,795 C 265,735 385,815 495,785 C 575,762 615,845 550,910 C 480,978 355,910 255,945 C 165,978 85,880 155,795 Z"/>
      <path d="M 925,775 C 1040,720 1165,800 1275,770 C 1355,748 1395,830 1330,895 C 1260,962 1135,895 1035,930 C 945,962 855,860 925,775 Z"/>
      <path d="M 485,1120 C 615,1065 765,1145 900,1110 C 1005,1082 1085,1165 1040,1290 L 425,1290 C 395,1215 415,1152 485,1120 Z"/>
      <path d="M -45,1095 C 75,1050 185,1135 280,1120 C 345,1110 370,1205 320,1290 L -45,1290 Z"/>
      <path d="M 1225,1095 C 1345,1045 1475,1125 1600,1085 L 1600,1290 L 1165,1290 C 1140,1205 1160,1125 1225,1095 Z"/>
    </g>
    <!-- Subtle inner tonal highlights on select camo waves -->
    <g fill="${GK_COLORS.camoBrightHex}" opacity="${opHi}">
      <path d="M 335,195 C 405,165 485,208 545,192 C 585,182 590,228 540,252 C 485,278 400,242 340,260 C 295,274 285,218 335,195 Z"/>
      <path d="M 65,555 C 145,518 235,570 315,552 C 365,540 375,595 320,622 C 258,652 165,610 95,628 C 40,642 20,578 65,555 Z"/>
      <path d="M 1005,825 C 1090,788 1185,840 1260,822 C 1310,810 1315,865 1260,892 C 1198,922 1105,882 1035,898 C 980,912 955,848 1005,825 Z"/>
    </g>
  </g>`;
}

function makeSleeveCamoSvg() {
  return `<g>
    <g fill="${GK_COLORS.camoDarkHex}" opacity="0.55">
      <path d="M -40,230 C 145,170 315,275 495,228 C 655,188 770,315 690,435 C 605,560 390,485 225,545 C 70,600 -80,445 -40,230 Z"/>
      <path d="M 780,615 C 955,545 1155,650 1370,600 L 1370,925 C 1190,960 1030,855 860,905 C 710,950 665,705 780,615 Z"/>
    </g>
    <g fill="${GK_COLORS.camoLightHex}" opacity="0.78">
      <path d="M 120,145 C 265,92 435,175 595,140 C 715,112 795,210 725,295 C 650,385 485,315 350,355 C 215,395 65,295 85,205 Z"/>
      <path d="M 885,175 C 1040,120 1205,205 1375,160 L 1375,380 C 1230,410 1095,330 960,365 C 830,400 785,245 885,175 Z"/>
      <path d="M -35,545 C 135,490 295,580 455,545 C 585,515 665,615 595,705 C 520,795 345,725 205,770 C 70,815 -70,695 -35,545 Z"/>
      <path d="M 710,495 C 875,445 1040,535 1205,495 C 1305,470 1365,565 1305,655 C 1240,750 1060,680 915,725 C 775,768 625,655 655,565 Z"/>
      <path d="M 175,895 C 345,840 505,930 665,895 C 795,865 875,960 805,1045 C 730,1135 545,1065 405,1105 C 265,1145 110,1035 135,950 Z"/>
      <path d="M 895,915 C 1055,865 1215,945 1375,905 L 1375,1126 L 855,1126 C 815,1045 825,950 895,915 Z"/>
    </g>
    <g fill="${GK_COLORS.camoBrightHex}" opacity="0.35">
      <path d="M 240,205 C 350,170 475,222 575,205 C 640,192 650,255 585,285 C 505,322 380,278 290,298 C 210,315 185,232 240,205 Z"/>
      <path d="M 95,620 C 215,580 340,638 445,615 C 515,602 530,668 465,698 C 385,735 255,690 160,710 C 80,728 50,645 95,620 Z"/>
    </g>
  </g>`;
}

// ---------------------------------------------------------------------------
// 1. TORSO FRONT (per skin tone)
// ---------------------------------------------------------------------------
function makeGkTorsoFrontSvg(skin) {
  const W = 1540, H = 1280;

  // Unified bold Electric Neon Lime-Yellow (#D4FF28) curved raglan shoulder panels extending cleanly to x=0 / x=1540!
  const raglanPanels = `<g>
    <!-- Left unified sweeping raglan shoulder panel -->
    <path d="M 0,0 L 522,0 C 446,124 318,242 0,378 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 522,0 C 446,124 318,242 0,378" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="8" opacity="0.52"/>
    <path d="M 490,0 C 418,112 296,220 0,344" fill="none" stroke="${GK_COLORS.accentLimeShade}" stroke-width="5.5" opacity="0.58"/>
    <!-- Dynamic hot-pink shoulder accent cutout inside upper outer corner for pro Kappa look -->
    <path d="M 0,0 L 310,0 C 245,58 145,112 0,165 Z" fill="${GK_COLORS.baseHex}" opacity="0.96"/>
    <path d="M 310,0 C 245,58 145,112 0,165" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="5" opacity="0.38"/>

    <!-- Right unified sweeping raglan shoulder panel (mirrored) -->
    <path d="M 1540,0 L 1018,0 C 1094,124 1222,242 1540,378 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 1018,0 C 1094,124 1222,242 1540,378" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="8" opacity="0.52"/>
    <path d="M 1050,0 C 1122,112 1244,220 1540,344" fill="none" stroke="${GK_COLORS.accentLimeShade}" stroke-width="5.5" opacity="0.58"/>
    <path d="M 1540,0 L 1230,0 C 1295,58 1395,112 1540,165 Z" fill="${GK_COLORS.baseHex}" opacity="0.96"/>
    <path d="M 1230,0 C 1295,58 1395,112 1540,165" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="5" opacity="0.38"/>
  </g>`;

  const collarBlock = `<g>
    <path d="M 548,0 Q 770,224 992,0 Z" fill="${GK_COLORS.seamDarkHex}" opacity="0.62"/>
    <path d="M 560,0 Q 770,210 980,0 L 912,0 Q 770,142 628,0 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 594,0 Q 770,174 946,0" fill="none" stroke="${GK_COLORS.accentLimeShade}" stroke-width="5.5" opacity="0.65"/>
    <path d="M 628,0 Q 770,142 912,0 Z" fill="${skin.base}"/>
    <path d="M 628,0 Q 770,142 912,0" fill="none" stroke="${skin.shade}" stroke-width="6.5"/>
  </g>`;

  const torsoSeams = `<g stroke="${GK_COLORS.seamDarkHex}" stroke-linecap="round" fill="none">
    <path d="M 175,1105 Q 335,1086 475,1108" stroke-width="6.5" opacity="0.30"/>
    <path d="M 1365,1105 Q 1205,1086 1065,1108" stroke-width="6.5" opacity="0.30"/>
    <path d="M 270,1195 Q 770,1216 1270,1195" stroke-width="5.5" opacity="0.28"/>
    <line x1="55" y1="1244" x2="1485" y2="1244" stroke-width="5" stroke-dasharray="16,12" opacity="0.28"/>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${GK_COLORS.baseHex}"/>
  ${makeTorsoCamoSvg(1.0)}
  ${raglanPanels}
  ${torsoSeams}
  ${collarBlock}
  ${kappaOminiSvg(475, 388, 225, "#FFFFFF", GK_COLORS.seamDarkHex)}
  <g>
    <polygon points="${starPoints(1079, 401, 128)}" fill="${GK_COLORS.seamDarkHex}" opacity="0.48"/>
    <polygon points="${starPoints(1075, 396, 128)}" fill="#FFFFFF"/>
    <polygon points="${starPoints(1077, 225, 36)}" fill="${GK_COLORS.seamDarkHex}" opacity="0.50"/>
    <polygon points="${starPoints(1075, 222, 36)}" fill="${GK_COLORS.goldHex}"/>
  </g>
  ${superbetSvg(770, 698, 198, GK_COLORS.sponsorYellowHex, GK_COLORS.seamDarkHex)}
  ${wienkraSvg(770, 968, 152, GK_COLORS.sponsorYellowHex, GK_COLORS.seamDarkHex)}
</svg>`;
}

// ---------------------------------------------------------------------------
// 2. TORSO BACK (per player: neon-yellow arched surname + number + SYNERISE)
// ---------------------------------------------------------------------------
function makeGkTorsoBackSvg(player) {
  const W = 1540, H = 1280;

  // Clean sweeping raglan panels kept clear of arched surname!
  const backRaglan = `<g>
    <path d="M 0,0 L 478,0 C 402,102 276,204 0,318 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 478,0 C 402,102 276,204 0,318" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="8" opacity="0.48"/>
    <path d="M 0,0 L 302,0 C 238,54 140,104 0,152 Z" fill="${GK_COLORS.baseHex}" opacity="0.96"/>

    <path d="M 1540,0 L 1062,0 C 1138,102 1264,204 1540,318 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 1062,0 C 1138,102 1264,204 1540,318" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="8" opacity="0.48"/>
    <path d="M 1540,0 L 1238,0 C 1302,54 1400,104 1540,152 Z" fill="${GK_COLORS.baseHex}" opacity="0.96"/>
  </g>`;

  const backCollar = `<g>
    <path d="M 548,0 Q 770,90 992,0 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 594,0 Q 770,48 946,0 Z" fill="${GK_COLORS.baseHex}"/>
  </g>`;

  const numStr = player.num || "";
  const numScaleX = numStr.length > 1 ? 0.78 : 0.88;
  const numSize = numStr.length > 1 ? 550 : 585;

  const numBlock = numStr
    ? `<g>
        <text x="774" y="661" font-family="Arial Narrow, Arial Black, Arial, sans-serif" font-weight="900" font-size="${numSize}" fill="${GK_COLORS.seamDarkHex}" opacity="0.52" text-anchor="middle" dominant-baseline="central" transform="translate(774, 661) scale(${numScaleX}, 1.08) translate(-774, -661)">${numStr}</text>
        <text x="770" y="655" font-family="Arial Narrow, Arial Black, Arial, sans-serif" font-weight="900" font-size="${numSize}" fill="${GK_COLORS.sponsorYellowHex}" text-anchor="middle" dominant-baseline="central" transform="translate(770, 655) scale(${numScaleX}, 1.08) translate(-770, -655)">${numStr}</text>
      </g>`
    : `<g>
        <polygon points="${starPoints(774, 656, 165)}" fill="${GK_COLORS.seamDarkHex}" opacity="0.48"/>
        <polygon points="${starPoints(770, 650, 165)}" fill="${GK_COLORS.sponsorYellowHex}" opacity="0.98"/>
      </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${GK_COLORS.baseHex}"/>
  ${makeTorsoCamoSvg(0.62)}
  ${backRaglan}
  ${backCollar}
  ${archedSurnameSvg(player.surname, 770, 250, 170, 1150, GK_COLORS.sponsorYellowHex, GK_COLORS.seamDarkHex)}
  ${numBlock}
  ${syneriseSvg(770, 1084, 740, GK_COLORS.sponsorYellowHex, GK_COLORS.seamDarkHex)}
  <line x1="90" y1="1248" x2="1450" y2="1248" stroke="${GK_COLORS.seamDarkHex}" stroke-width="5" stroke-dasharray="16,12" opacity="0.30"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// 3. SLEEVES (left with NEON YELLOW JD badge + lime cuff; right with lime cuff)
// ---------------------------------------------------------------------------
function makeGkSleeveSvg(side) {
  const W = 1320, H = 1260;
  const kappaX = side === "left" ? 590 : 730;
  const jdBlock = side === "left"
    ? jdBadgeNeonSvg(545, 560, 174, GK_COLORS.sponsorYellowHex, GK_COLORS.jdTextHex)
    : "";

  // Bold electric lime-yellow shoulder raglan stripe at top dome + lime cuff accent at wrist
  const shoulderStripe = `<g>
    <path d="M 0,0 L ${W},0 L ${W},98 Q ${W * 0.5},134 0,98 Z" fill="${GK_COLORS.accentLimeHex}"/>
    <path d="M 0,98 Q ${W * 0.5},134 ${W},98" fill="none" stroke="${GK_COLORS.seamDarkHex}" stroke-width="7" opacity="0.42"/>
  </g>`;

  const cuffBlock = `<g>
    <rect x="0" y="1126" width="${W}" height="134" fill="${GK_COLORS.accentLimeHex}"/>
    <rect x="0" y="1224" width="${W}" height="36" fill="${GK_COLORS.baseHex}"/>
    <line x1="0" y1="1126" x2="${W}" y2="1126" stroke="${GK_COLORS.seamDarkHex}" stroke-width="7" opacity="0.48"/>
    <line x1="0" y1="1224" x2="${W}" y2="1224" stroke="${GK_COLORS.accentLimeShade}" stroke-width="6" opacity="0.65"/>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${GK_COLORS.baseHex}"/>
  ${makeSleeveCamoSvg()}
  <line x1="660" y1="0" x2="660" y2="1260" stroke="${GK_COLORS.camoDarkHex}" stroke-width="4" opacity="0.22"/>
  ${shoulderStripe}
  ${kappaOminiSvg(kappaX, 245, 220, "#FFFFFF", GK_COLORS.seamDarkHex)}
  ${jdBlock}
  ${cuffBlock}
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. LEGS FRONT (Neon Pink shorts w/ lime+white hem, pink ribbed socks, sleek black/lime cleats!)
// ---------------------------------------------------------------------------
function makeGkLegsFrontSvg(player, skin) {
  const W = 1540, H = 1790;
  let sockRibs = "";
  for (let rx = 20; rx < W; rx += 22) {
    sockRibs += `<line x1="${rx}" y1="945" x2="${rx}" y2="1270" stroke="${GK_COLORS.sockRibHex}" stroke-width="5" opacity="0.38"/>`;
  }

  function bootFront(legCx) {
    const x0 = legCx - 385, w = 770;
    let laces = "";
    for (let i = 0; i < 4; i++) {
      const ly = 1308 + i * 36;
      laces += `<line x1="${legCx - 92}" y1="${ly}" x2="${legCx + 92}" y2="${ly + 14}" stroke="${GK_COLORS.accentLimeHex}" stroke-width="10" stroke-linecap="round"/>`;
      laces += `<line x1="${legCx + 92}" y1="${ly}" x2="${legCx - 92}" y2="${ly + 14}" stroke="${GK_COLORS.accentLimeHex}" stroke-width="10" stroke-linecap="round"/>`;
    }
    let studs = "";
    for (const dx of [-245, -122, 0, 122, 245]) {
      studs += `<rect x="${legCx + dx - 32}" y="1726" width="64" height="64" rx="8" fill="${GK_COLORS.cleatSoleHex}"/>`;
      studs += `<rect x="${legCx + dx - 18}" y="1742" width="36" height="32" rx="4" fill="${GK_COLORS.accentLimeHex}"/>`;
    }
    return `<g>
      <rect x="${x0}" y="1268" width="${w}" height="522" fill="${GK_COLORS.cleatBaseHex}"/>
      <!-- Electric lime ankle collar accent -->
      <rect x="${x0}" y="1268" width="${w}" height="34" fill="${GK_COLORS.accentLimeHex}"/>
      <!-- Sporty electric lime upper chevrons -->
      <polygon points="${x0},1382 ${x0 + 195},1478 ${x0 + 158},1522 ${x0},1448" fill="${GK_COLORS.accentLimeHex}"/>
      <polygon points="${x0 + w},1382 ${x0 + w - 195},1478 ${x0 + w - 158},1522 ${x0 + w},1448" fill="${GK_COLORS.accentLimeHex}"/>
      <!-- Subtle hot-pink speed stripe beneath lime chevron -->
      <polygon points="${x0},1496 ${x0 + 205},1586 ${x0 + 178},1622 ${x0},1548" fill="${GK_COLORS.baseHex}" opacity="0.92"/>
      <polygon points="${x0 + w},1496 ${x0 + w - 205},1586 ${x0 + w - 178},1622 ${x0 + w},1548" fill="${GK_COLORS.baseHex}" opacity="0.92"/>
      <!-- Sleek charcoal tongue + electric lime laces -->
      <rect x="${legCx - 122}" y="1294" width="244" height="184" rx="26" fill="${GK_COLORS.cleatTongueHex}" stroke="#394152" stroke-width="6"/>
      ${laces}
      <path d="M ${x0 + 40},1684 Q ${legCx},1618 ${x0 + w - 40},1684" fill="none" stroke="#363E4D" stroke-width="9" opacity="0.72"/>
      <rect x="${x0}" y="1696" width="${w}" height="44" fill="${GK_COLORS.cleatSoleHex}"/>
      <rect x="${x0}" y="1680" width="${w}" height="17" fill="${GK_COLORS.accentLimeHex}"/>
      ${studs}
    </g>`;
  }

  const numStr = player.num || "";
  const numScaleX = numStr.length > 1 ? 0.82 : 1.05;
  const numText = numStr
    ? `<g>
        <text x="388" y="412" font-family="Arial Black, Arial Narrow, Arial, sans-serif" font-weight="900" font-size="184" fill="${GK_COLORS.seamDarkHex}" opacity="0.48" text-anchor="middle" dominant-baseline="central" transform="translate(388, 412) scale(${numScaleX}, 1.08) translate(-388, -412)">${numStr}</text>
        <text x="385" y="408" font-family="Arial Black, Arial Narrow, Arial, sans-serif" font-weight="900" font-size="184" fill="${GK_COLORS.sponsorYellowHex}" text-anchor="middle" dominant-baseline="central" transform="translate(385, 408) scale(${numScaleX}, 1.08) translate(-385, -408)">${numStr}</text>
      </g>`
    : "";

  // Subtle wavy lighter-pink camo accents on outer shorts panels
  const shortsCamo = `<g fill="${GK_COLORS.camoLightHex}" opacity="0.52">
    <path d="M -20,240 C 80,210 175,275 190,365 C 205,460 115,525 140,615 C 155,660 60,676 -20,676 Z"/>
    <path d="M 1560,240 C 1460,210 1365,275 1350,365 C 1335,460 1425,525 1400,615 C 1385,660 1480,676 1560,676 Z"/>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="735" fill="${GK_COLORS.shortsHex}"/>
  ${shortsCamo}
  <rect x="0" y="0" width="${W}" height="145" fill="${GK_COLORS.shortsDarkHex}" opacity="0.48"/>
  <line x1="0" y1="145" x2="${W}" y2="145" stroke="${GK_COLORS.shortsLineHex}" stroke-width="7" opacity="0.65"/>
  <path d="M 738,84 Q 726,162 694,202" fill="none" stroke="${GK_COLORS.accentLimeHex}" stroke-width="11" stroke-linecap="round" opacity="0.95"/>
  <path d="M 802,84 Q 814,162 846,202" fill="none" stroke="${GK_COLORS.accentLimeHex}" stroke-width="11" stroke-linecap="round" opacity="0.95"/>
  <path d="M 110,255 Q 385,282 645,255" fill="none" stroke="${GK_COLORS.shortsLineHex}" stroke-width="6" opacity="0.38"/>
  <path d="M 895,255 Q 1165,282 1430,255" fill="none" stroke="${GK_COLORS.shortsLineHex}" stroke-width="6" opacity="0.38"/>

  <!-- Viewer-left thigh: neon-yellow number + gold star + white Biała Gwiazda -->
  <g>
    ${numText}
    <polygon points="${starPoints(385, 508, 19)}" fill="${GK_COLORS.goldHex}"/>
    <polygon points="${starPoints(388, 598, 72)}" fill="${GK_COLORS.seamDarkHex}" opacity="0.40"/>
    <polygon points="${starPoints(385, 594, 72)}" fill="#FFFFFF"/>
  </g>
  <!-- Viewer-right thigh: white Szubryt + white Kappa -->
  <g>
    ${szubrytSvg(1165, 466, 350, "#FFFFFF", "#FFFFFF")}
    ${kappaOminiSvg(1165, 598, 200, "#FFFFFF", GK_COLORS.seamDarkHex)}
  </g>

  <!-- Lime-yellow + white shorts hem trim -->
  <rect x="0" y="674" width="695" height="24" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="698" width="695" height="20" fill="#FFFFFF"/>
  <rect x="0" y="718" width="695" height="17" fill="${GK_COLORS.shortsDarkHex}"/>
  <rect x="845" y="674" width="695" height="24" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="845" y="698" width="695" height="20" fill="#FFFFFF"/>
  <rect x="845" y="718" width="695" height="17" fill="${GK_COLORS.shortsDarkHex}"/>

  <!-- Knees (skin tone) -->
  <rect x="0" y="735" width="${W}" height="210" fill="${skin.base}"/>
  <rect x="0" y="735" width="${W}" height="24" fill="${skin.shade}" opacity="0.52"/>
  <path d="M 305,848 Q 385,872 465,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>
  <path d="M 1085,848 Q 1165,872 1245,848" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.68"/>

  <!-- Neon pink ribbed socks w/ lime-yellow + white top stripes -->
  <rect x="0" y="945" width="${W}" height="325" fill="${GK_COLORS.sockHex}"/>
  ${sockRibs}
  <rect x="0" y="978" width="${W}" height="36" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="1034" width="${W}" height="24" fill="#FFFFFF"/>
  <line x1="0" y1="945" x2="${W}" y2="945" stroke="#000000" stroke-width="6" opacity="0.22"/>
  <polygon points="${starPoints(385, 1152, 36)}" fill="${GK_COLORS.accentLimeHex}" opacity="0.96"/>
  <polygon points="${starPoints(1165, 1152, 36)}" fill="${GK_COLORS.accentLimeHex}" opacity="0.96"/>

  <!-- Full-width dark cleat backing so zero seam appears between left/right boots -->
  <rect x="0" y="1268" width="${W}" height="522" fill="${GK_COLORS.cleatBaseHex}"/>
  <rect x="0" y="1268" width="${W}" height="34" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="1680" width="${W}" height="17" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="1696" width="${W}" height="94" fill="${GK_COLORS.cleatSoleHex}"/>
  ${bootFront(385)}${bootFront(1165)}
</svg>`;
}

// ---------------------------------------------------------------------------
// 5. LEGS BACK (per skin tone)
// ---------------------------------------------------------------------------
function makeGkLegsBackSvg(skin) {
  const W = 1540, H = 1580;
  let sockRibs = "";
  for (let rx = 20; rx < W; rx += 22) {
    sockRibs += `<line x1="${rx}" y1="945" x2="${rx}" y2="1270" stroke="${GK_COLORS.sockRibHex}" stroke-width="5" opacity="0.38"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="735" fill="${GK_COLORS.shortsHex}"/>
  <rect x="0" y="0" width="${W}" height="145" fill="${GK_COLORS.shortsDarkHex}" opacity="0.38"/>
  <rect x="0" y="674" width="695" height="24" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="698" width="695" height="20" fill="#FFFFFF"/>
  <rect x="0" y="718" width="695" height="17" fill="${GK_COLORS.shortsDarkHex}"/>
  <rect x="845" y="674" width="695" height="24" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="845" y="698" width="695" height="20" fill="#FFFFFF"/>
  <rect x="845" y="718" width="695" height="17" fill="${GK_COLORS.shortsDarkHex}"/>
  <rect x="0" y="735" width="${W}" height="210" fill="${skin.base}"/>
  <rect x="0" y="735" width="${W}" height="22" fill="${skin.shade}" opacity="0.45"/>
  <rect x="0" y="945" width="${W}" height="325" fill="${GK_COLORS.sockHex}"/>
  ${sockRibs}
  <rect x="0" y="978" width="${W}" height="36" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="1034" width="${W}" height="24" fill="#FFFFFF"/>
  <!-- Black/lime cleats heel & sole -->
  <rect x="0" y="1270" width="${W}" height="310" fill="${GK_COLORS.cleatBaseHex}"/>
  <rect x="0" y="1270" width="${W}" height="34" fill="${GK_COLORS.accentLimeHex}"/>
  <rect x="0" y="1386" width="${W}" height="24" fill="${GK_COLORS.accentLimeHex}" opacity="0.90"/>
  <rect x="0" y="1428" width="${W}" height="18" fill="${GK_COLORS.baseHex}" opacity="0.88"/>
  <rect x="0" y="1508" width="${W}" height="72" fill="${GK_COLORS.cleatSoleHex}"/>
  <rect x="0" y="1492" width="${W}" height="18" fill="${GK_COLORS.accentLimeHex}"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// 6. FACE SVG (for Blender GK portrait renders — identical to generate_squad_textures.mjs)
// ---------------------------------------------------------------------------
function makePlayerFaceSvg(player, skin) {
  const W = 3204, H = 860;
  const cx = W / 2;
  const eyeDX = 166;
  const eyeY = 398;
  const bCol = player.beardHex || player.browHex;

  let beardBlock = "";
  switch (player.beard) {
    case "thin_mustache_goatee":
      beardBlock = `<g>
        <path d="M ${cx - 148},558 Q ${cx - 56},522 ${cx},538 Q ${cx + 56},522 ${cx + 148},558 Q ${cx + 136},580 ${cx},564 Q ${cx - 136},580 ${cx - 148},558 Z" fill="${bCol}" opacity="0.72"/>
        <path d="M ${cx - 108},708 Q ${cx},774 ${cx + 108},708 Q ${cx + 76},746 ${cx},748 Q ${cx - 76},746 ${cx - 108},708 Z" fill="${bCol}" opacity="0.65"/>
      </g>`;
      break;
    case "mustache_stubble":
      beardBlock = `<g>
        <path d="M ${cx - 405},482 C ${cx - 398},660 ${cx - 255},774 ${cx},780 C ${cx + 255},774 ${cx + 398},660 ${cx + 405},482 L ${cx + 354},482 C ${cx + 340},592 ${cx + 266},658 ${cx + 195},664 C ${cx + 178},596 ${cx + 114},552 ${cx},552 C ${cx - 114},552 ${cx - 178},596 ${cx - 195},664 C ${cx - 266},658 ${cx - 340},592 ${cx - 354},482 Z" fill="${bCol}" opacity="0.34"/>
        <path d="M ${cx - 152},558 Q ${cx - 56},518 ${cx},536 Q ${cx + 56},518 ${cx + 152},558 Q ${cx + 140},584 ${cx},566 Q ${cx - 140},584 ${cx - 152},558 Z" fill="${bCol}" opacity="0.82"/>
      </g>`;
      break;
    default:
      beardBlock = "";
  }

  let brows = "";
  if (player.browStyle === "thick") {
    brows = `<g fill="${player.browHex}">
      <path d="M ${cx - 290},284 Q ${cx - 176},238 ${cx - 66},276 Q ${cx - 72},318 ${cx - 178},290 Q ${cx - 246},304 ${cx - 288},316 Z"/>
      <path d="M ${cx + 290},284 Q ${cx + 176},238 ${cx + 66},276 Q ${cx + 72},318 ${cx + 178},290 Q ${cx + 246},304 ${cx + 288},316 Z"/>
    </g>`;
  } else if (player.browStyle === "straight") {
    brows = `<g fill="${player.browHex}">
      <path d="M ${cx - 278},280 Q ${cx - 172},264 ${cx - 74},282 Q ${cx - 78},308 ${cx - 174},294 Q ${cx - 242},300 ${cx - 276},304 Z"/>
      <path d="M ${cx + 278},280 Q ${cx + 172},264 ${cx + 74},282 Q ${cx + 78},308 ${cx + 174},294 Q ${cx + 242},300 ${cx + 276},304 Z"/>
    </g>`;
  } else {
    brows = `<g fill="${player.browHex}">
      <path d="M ${cx - 276},292 Q ${cx - 172},242 ${cx - 74},284 Q ${cx - 78},310 ${cx - 174},284 Q ${cx - 240},298 ${cx - 274},312 Z"/>
      <path d="M ${cx + 276},292 Q ${cx + 172},242 ${cx + 74},284 Q ${cx + 78},310 ${cx + 174},284 Q ${cx + 240},298 ${cx + 274},312 Z"/>
    </g>`;
  }

  function legoEye(ex, ey) {
    return `<g>
      <ellipse cx="${ex}" cy="${ey}" rx="54" ry="66" fill="#0D0F13"/>
      <circle cx="${ex - 16}" cy="${ey - 21}" r="19.5" fill="#FFFFFF"/>
      <circle cx="${ex + 15}" cy="${ey + 21}" r="7.5" fill="#FFFFFF" opacity="0.85"/>
      <path d="M ${ex - 44},${ey + 76} Q ${ex},${ey + 88} ${ex + 44},${ey + 76}" fill="none" stroke="${skin.line}" stroke-width="5.5" stroke-linecap="round" opacity="0.58"/>
    </g>`;
  }

  let mouth = "";
  if (player.expr === "slight_smile") {
    mouth = `<g>
      <path d="M ${cx - 126},606 Q ${cx},664 ${cx + 126},606" fill="none" stroke="#161416" stroke-width="16" stroke-linecap="round"/>
      <path d="M ${cx - 56},680 Q ${cx},696 ${cx + 56},680" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.72"/>
      <path d="M ${cx - 154},596 Q ${cx - 144},614 ${cx - 134},626" fill="none" stroke="${skin.line}" stroke-width="6" stroke-linecap="round" opacity="0.55"/>
      <path d="M ${cx + 154},596 Q ${cx + 144},614 ${cx + 134},626" fill="none" stroke="${skin.line}" stroke-width="6" stroke-linecap="round" opacity="0.55"/>
    </g>`;
  } else {
    mouth = `<g>
      <path d="M ${cx - 118},622 Q ${cx + 12},648 ${cx + 126},604" fill="none" stroke="#161416" stroke-width="16" stroke-linecap="round"/>
      <path d="M ${cx - 52},678 Q ${cx},692 ${cx + 52},678" fill="none" stroke="${skin.line}" stroke-width="7.5" stroke-linecap="round" opacity="0.7"/>
    </g>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${skin.base}"/>
  ${beardBlock}
  ${brows}
  ${legoEye(cx - eyeDX, eyeY)}
  ${legoEye(cx + eyeDX, eyeY)}
  ${mouth}
</svg>`;
}

// ---------------------------------------------------------------------------
// Embedded Blender 5.2 Python renderer for the 4 Pink GK Cards (w/ GK Gloves!)
// ---------------------------------------------------------------------------
function makeBlenderGkPythonScript() {
  return `
import os
import sys
import json
import math
import argparse
import bpy
from mathutils import Vector

BLENDER_DIR = r"${BLENDER_DIR}"
if BLENDER_DIR not in sys.path:
    sys.path.insert(0, BLENDER_DIR)

import build_lego_player as base
import build_lego_squad as squad


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--roster", required=True)
    p.add_argument("--texDir", required=True)
    p.add_argument("--outCardsDir", required=True)
    p.add_argument("--samples", type=int, default=24)
    p.add_argument("--cardW", type=int, default=480)
    p.add_argument("--cardH", type=int, default=600)
    p.add_argument("--debugPreview", default="")
    return p.parse_args(argv)


def build_gk_player(player, mat_lib, parent_col):
    skin_key = player["skin"]
    skin_hex = squad.SKIN_HEX[skin_key]
    pkey = f"{player['idx']:02d}_{player['slug']}"
    col_name = f"{player['idx']:02d}_{player['num'] or '00'}_{player['slug']}_gk"

    pcol = bpy.data.collections.new(col_name)
    parent_col.children.link(pcol)

    class GkMatProxy:
        def make_abs(self, name, hex_col, **kw):
            key = f"ABS_GK_{name}_{hex_col.lstrip('#')}"
            return mat_lib.make_abs(key, hex_col, **kw)

        def make_printed(self, name, png_file, **kw):
            if png_file == "torso_front.png":
                real_png = f"torso_front_{skin_key}.png"
                mname = f"PRT_GK_TF_{skin_key}"
            elif png_file == "legs_back.png":
                real_png = f"legs_back_{skin_key}.png"
                mname = f"PRT_GK_LB_{skin_key}"
            elif png_file in ("sleeve_left.png", "sleeve_right.png"):
                real_png = png_file
                mname = f"PRT_GK_{png_file}"
            elif png_file == "torso_back.png":
                real_png = f"torso_back_{pkey}.png"
                mname = f"PRT_GK_TB_{pkey}"
            elif png_file == "legs_front.png":
                real_png = f"legs_front_{pkey}.png"
                mname = f"PRT_GK_LF_{pkey}"
            elif png_file == "head_face.png":
                real_png = f"face_{pkey}.png"
                mname = f"PRT_GK_FACE_{pkey}"
            else:
                real_png = png_file
                mname = f"PRT_GK_{pkey}_{name}"
            return mat_lib.make_printed(mname, real_png, **kw)

    proxy = GkMatProxy()
    colors = {
        "jersey": "${GK_COLORS.baseHex}",
        "shorts": "${GK_COLORS.shortsHex}",
        "skin":   skin_hex,
        "hair":   player["hairHex"],
        "hair_style": player["hairStyle"],
        "has_3d_polo_collar": False,
    }

    mat_glove = mat_lib.make_abs(
        "LEGO_GK_Glove", "${GK_COLORS.gloveHex}",
        roughness=0.26, coat=0.14, bevel_r=0.00018, sss=0.0
    )

    base.build_hips(pcol, proxy, colors)
    base.build_leg(f"{pkey}_Leg_R", -1, pcol, proxy, colors)
    base.build_leg(f"{pkey}_Leg_L", +1, pcol, proxy, colors)
    base.build_torso(pcol, proxy, colors)
    _, hand_r = base.build_arm_and_hand(-1, pcol, proxy, colors)
    _, hand_l = base.build_arm_and_hand(+1, pcol, proxy, colors)
    # Apply dark charcoal GK gloves to both C-claw hands!
    hand_r.data.materials[0] = mat_glove
    hand_l.data.materials[0] = mat_glove

    base.build_head(pcol, proxy, colors)
    squad.build_custom_hairpiece(pcol, mat_lib, player["hairStyle"], player["hairHex"], name=f"{pkey}_Hair")

    root = bpy.data.objects.new(f"Root_{pkey}", None)
    pcol.objects.link(root)
    for o in list(pcol.objects):
        if o is not root:
            o.parent = root
    return pcol, root


def main():
    args = parse_args()
    with open(args.roster, "r", encoding="utf-8") as f:
        roster = json.load(f)
    gks = [p for p in roster if p.get("pos") == "Bramkarze"]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat_lib = base.LegoMaterialLib(args.texDir)

    gk_col = bpy.data.collections.new("Wisla_GK_Pink")
    bpy.context.scene.collection.children.link(gk_col)

    built = []
    for p in gks:
        pcol, root = build_gk_player(p, mat_lib, gk_col)
        pcol.hide_render = True
        built.append((p, pcol, root))

    scene, scol, _, cam_card = squad.setup_squad_studio(samples=args.samples)
    scene.view_settings.exposure = -0.34
    scene.camera = cam_card
    scene.cycles.samples = args.samples
    scene.render.resolution_x = args.cardW
    scene.render.resolution_y = args.cardH

    os.makedirs(args.outCardsDir, exist_ok=True)
    for idx, (p, pcol, root) in enumerate(built):
        pcol.hide_render = False
        root.location = (0.0, 0.0, 0.0)
        root.rotation_euler = (0.0, 0.0, 0.0)
        fname = f"{p['idx']:02d}_{p['num'] or '00'}_{p['slug']}.png"
        out_card = os.path.join(args.outCardsDir, fname)
        scene.render.filepath = out_card
        bpy.ops.render.render(write_still=True)
        print(f"  [GK {idx + 1}/{len(built)}] Rendered pink GK card -> {out_card}", flush=True)

        # Optional back-view preview of #28 Letkiewicz for visual QA!
        if args.debugPreview and idx == 0:
            os.makedirs(args.debugPreview, exist_ok=True)
            root.rotation_euler = (0.0, 0.0, math.radians(180.0))
            back_path = os.path.join(args.debugPreview, f"{p['idx']:02d}_{p['num'] or '00'}_{p['slug']}_back.png")
            scene.render.filepath = back_path
            bpy.ops.render.render(write_still=True)
            print(f"  [GK QA] Rendered back preview -> {back_path}", flush=True)
            root.rotation_euler = (0.0, 0.0, 0.0)

        pcol.hide_render = True


if __name__ == "__main__":
    main()
`;
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------
async function main() {
  const { skipBlender, samples, debugPreview } = parseArgs();
  const roster = JSON.parse(fs.readFileSync(ROSTER_PATH, "utf8"));
  const gks = roster.filter((p) => p.pos === "Bramkarze");
  const allSkins = Object.keys(SKIN_PALETTE);

  fs.mkdirSync(OUT_GK_DIR, { recursive: true });
  fs.mkdirSync(OUT_PORTRAITS_DIR, { recursive: true });
  fs.mkdirSync(OUT_HIRES_CARDS_DIR, { recursive: true });

  console.log(`Building Pink GK Kit textures for ${gks.length} GKs (+ all ${roster.length} players for slot-0 safety)...`);

  // 1. Build SVG tasks for web textures (512px PNG in public/assets/gk/)
  const webTasks = [];
  webTasks.push(["sleeve_left.png", makeGkSleeveSvg("left")]);
  webTasks.push(["sleeve_right.png", makeGkSleeveSvg("right")]);

  for (const sk of allSkins) {
    const skin = SKIN_PALETTE[sk];
    webTasks.push([`torso_front_${sk}.png`, makeGkTorsoFrontSvg(skin)]);
    webTasks.push([`legs_back_${sk}.png`, makeGkLegsBackSvg(skin)]);
  }

  for (const p of roster) {
    const skin = SKIN_PALETTE[p.skin];
    const key = `${String(p.idx).padStart(2, "0")}_${p.slug}`;
    webTasks.push([`torso_back_${key}.png`, makeGkTorsoBackSvg(p)]);
    webTasks.push([`legs_front_${key}.png`, makeGkLegsFrontSvg(p, skin)]);
  }

  const batchSize = 12;
  for (let i = 0; i < webTasks.length; i += batchSize) {
    await Promise.all(
      webTasks.slice(i, i + batchSize).map(([fname, svg]) =>
        sharp(Buffer.from(svg))
          .resize(512, 512, { fit: "inside" })
          .png({ compressionLevel: 7 })
          .toFile(path.join(OUT_GK_DIR, fname))
      )
    );
  }
  console.log(`Generated ${webTasks.length} web PNG textures (<=512px) -> ${OUT_GK_DIR}`);

  // 2. Render 4 Blender pink GK portraits + convert to 240x300 WebP!
  if (!skipBlender) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wisla-gk-"));
    const tmpTexDir = path.join(tmpDir, "tex");
    const tmpPyPath = path.join(tmpDir, "render_gk_cards.py");
    fs.mkdirSync(tmpTexDir, { recursive: true });

    try {
      // Write full-res textures for the 4 GKs so Cycles renders razor-sharp!
      const hiResTasks = [];
      hiResTasks.push(["sleeve_left.png", makeGkSleeveSvg("left")]);
      hiResTasks.push(["sleeve_right.png", makeGkSleeveSvg("right")]);
      const gkSkins = [...new Set(gks.map((p) => p.skin))];
      for (const sk of gkSkins) {
        const skin = SKIN_PALETTE[sk];
        hiResTasks.push([`torso_front_${sk}.png`, makeGkTorsoFrontSvg(skin)]);
        hiResTasks.push([`legs_back_${sk}.png`, makeGkLegsBackSvg(skin)]);
      }
      for (const p of gks) {
        const skin = SKIN_PALETTE[p.skin];
        const key = `${String(p.idx).padStart(2, "0")}_${p.slug}`;
        hiResTasks.push([`face_${key}.png`, makePlayerFaceSvg(p, skin)]);
        hiResTasks.push([`torso_back_${key}.png`, makeGkTorsoBackSvg(p)]);
        hiResTasks.push([`legs_front_${key}.png`, makeGkLegsFrontSvg(p, skin)]);
      }
      await Promise.all(
        hiResTasks.map(([fname, svg]) =>
          sharp(Buffer.from(svg)).png({ compressionLevel: 4 }).toFile(path.join(tmpTexDir, fname))
        )
      );

      fs.writeFileSync(tmpPyPath, makeBlenderGkPythonScript(), "utf8");
      console.log(`Launching Blender 5.2 Cycles (${samples} samples) to render ${gks.length} pink GK cards...`);
      const blenderArgs = [
        "--background",
        "--python", tmpPyPath,
        "--",
        "--roster", ROSTER_PATH,
        "--texDir", tmpTexDir,
        "--outCardsDir", OUT_HIRES_CARDS_DIR,
        "--samples", String(samples),
        "--cardW", "480",
        "--cardH", "600",
      ];
      if (debugPreview) {
        blenderArgs.push("--debugPreview", debugPreview);
      }
      execFileSync(BLENDER_EXE, blenderArgs, { stdio: "inherit" });

      // Convert high-res 480x600 PNGs -> crisp 240x300 WebP thumbnails!
      for (const p of gks) {
        const baseName = `${String(p.idx).padStart(2, "0")}_${p.num || "00"}_${p.slug}`;
        const srcPng = path.join(OUT_HIRES_CARDS_DIR, `${baseName}.png`);
        const dstWebp = path.join(OUT_PORTRAITS_DIR, `${baseName}.webp`);
        await sharp(srcPng)
          .resize(240, 300, { fit: "cover" })
          .webp({ quality: 90 })
          .toFile(dstWebp);
        console.log(`  Converted WebP portrait -> ${dstWebp}`);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // 3. Write gk-manifest.json
  const torsoFrontMap = {};
  const legsBackMap = {};
  for (const sk of allSkins) {
    torsoFrontMap[sk] = `/assets/gk/torso_front_${sk}.png`;
    legsBackMap[sk] = `/assets/gk/legs_back_${sk}.png`;
  }

  const portraitsBySlug = {};
  const portraitsByTexKey = {};
  const gkEntries = gks.map((p) => {
    const texKey = `${String(p.idx).padStart(2, "0")}_${p.slug}`;
    const cardBase = `${String(p.idx).padStart(2, "0")}_${p.num || "00"}_${p.slug}`;
    const portraitPath = `/assets/gk/portraits/${cardBase}.webp`;
    portraitsBySlug[p.slug] = portraitPath;
    portraitsByTexKey[texKey] = portraitPath;
    return {
      idx: p.idx,
      num: p.num,
      display: p.display,
      surname: p.surname,
      slug: p.slug,
      skin: p.skin,
      texKey,
      portrait: portraitPath,
      torsoFront: `/assets/gk/torso_front_${p.skin}.png`,
      torsoBack: `/assets/gk/torso_back_${texKey}.png`,
      legsFront: `/assets/gk/legs_front_${texKey}.png`,
      legsBack: `/assets/gk/legs_back_${p.skin}.png`,
    };
  });

  const manifest = {
    kit: "gk_pink_2025_26",
    description: "Wisła Kraków Authentic Neon Pink + Electric Lime-Yellow Goalkeeper Kit",
    basePath: "/assets/gk",
    texExt: "png",
    portraitExt: "webp",
    baseHex: GK_COLORS.baseHex,
    shortsHex: GK_COLORS.shortsHex,
    gloveHex: GK_COLORS.gloveHex,
    poloCollar: false,
    colors: {
      baseHex: GK_COLORS.baseHex,
      camoLightHex: GK_COLORS.camoLightHex,
      camoDarkHex: GK_COLORS.camoDarkHex,
      accentLimeHex: GK_COLORS.accentLimeHex,
      sponsorYellowHex: GK_COLORS.sponsorYellowHex,
      shortsHex: GK_COLORS.shortsHex,
      gloveHex: GK_COLORS.gloveHex,
      cleatHex: GK_COLORS.cleatBaseHex,
    },
    rules: {
      appliesWhen: "slot === 0 (isGK) || player.pos === 'Bramkarze'",
      blueTeamGkUsesPink: true,
      faceTextureSource: "/assets/tex/red/",
    },
    textures: {
      sleeveLeft: "/assets/gk/sleeve_left.png",
      sleeveRight: "/assets/gk/sleeve_right.png",
      torsoFront: torsoFrontMap,
      legsBack: legsBackMap,
      torsoBackPattern: "/assets/gk/torso_back_{texKey}.png",
      legsFrontPattern: "/assets/gk/legs_front_{texKey}.png",
      allPlayersCovered: true,
    },
    goalkeepers: gkEntries,
    portraitsBySlug,
    portraitsByTexKey,
  };

  const manifestPath = path.join(OUT_GK_DIR, "gk-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`Wrote manifest -> ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
