// Runtime kit prints for any colours (the fictional Twierdza Reymonta clubs).
//
// Same layout as the baked Wisła textures (C:/GitHub/R22/blender/generate_squad_textures.mjs ->
// public/assets/tex/{red,blue}): torso_front (per skin, neck opening), torso_back (surname + number),
// legs_front (shorts number + knees + socks + boots), legs_back, sleeve_left / right. Drawn on 2D
// canvases in the original 1540-wide coordinate space, scaled to 512 px wide like the shipped PNGs,
// so klocuchFigure.js UV rectangles line up exactly. Image-space UVs: flipY = false.
//
// kit: {
//   id, jersey, pattern: solid|stripes|hoops|halves|sash|band|pinstripes|vstripe|bands2,
//   pattern2, pattern3?, sleeve, trim, ink, inkStroke?, collar: crew|polo|vneck,
//   shorts, shortsInk, socks, sockStripe, sockStripe2, boot, bootAccent, sponsor, crestUrl, glove?,
//   retro?  a 1970s kit (POWROTY 1979): no maker marks, no surname on the back, no number on the shorts;
//           with no crestUrl the chest carries a plain star in the ink colour (Wisła's white star)
// }
import * as THREE from 'three';
import { crestImage } from './crest.js';

export const SKIN_PALETTE = {
  fair_nougat: { base: '#F6D0AE', shade: '#D4A47D', line: '#C4926B' },
  light_nougat: { base: '#F2C89E', shade: '#CC9C73', line: '#BC8C63' },
  warm_tan: { base: '#E7B78C', shade: '#BF8D63', line: '#AE7D54' },
  deep_brown: { base: '#6A3F28', shade: '#4E2B19', line: '#3E2012' },
  very_deep_brown: { base: '#52301E', shade: '#391F12', line: '#2C160C' },
};

const IS_MOBILE = (() => {
  try {
    if (typeof navigator === 'undefined') return false;
    if (navigator.userAgentData?.mobile) return true;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
})();
const TEX_W = IS_MOBILE ? 256 : 512;
const FONT_NUM = '"Arial Narrow", "Archivo", "Roboto Condensed", Arial, sans-serif';
const FONT_BLACK = '"Arial Black", "Archivo", Arial, sans-serif';

// ---------------------------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------------------------
export function hexToRgb(hex) {
  const h = String(hex || '#000').replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  return { r: parseInt(v.slice(0, 2), 16), g: parseInt(v.slice(2, 4), 16), b: parseInt(v.slice(4, 6), 16) };
}

export function rgbToHex({ r, g, b }) {
  const c = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function shade(hex, k) {
  // k < 0 darkens toward black, k > 0 lightens toward white
  const { r, g, b } = hexToRgb(hex);
  if (k < 0) return rgbToHex({ r: r * (1 + k), g: g * (1 + k), b: b * (1 + k) });
  return rgbToHex({ r: r + (255 - r) * k, g: g + (255 - g) * k, b: b + (255 - b) * k });
}

export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Readable print colour on `bg` (white or near-black). */
export function contrastInk(bg) {
  return luminance(bg) > 0.42 ? '#141821' : '#FFFFFF';
}

// ---------------------------------------------------------------------------------------------
// Drawing helpers (coordinates in the 1540-wide source space)
// ---------------------------------------------------------------------------------------------
function makeCanvas(srcW, srcH) {
  const cv = document.createElement('canvas');
  const s = TEX_W / srcW;
  cv.width = TEX_W;
  cv.height = Math.round(srcH * s);
  const ctx = cv.getContext('2d');
  ctx.setTransform(s, 0, 0, s, 0, 0);
  return { cv, ctx };
}

function star(ctx, cx, cy, r, color, inner = 0.382) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * inner : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Text scaled to fit maxW (and squashed horizontally by sx), optional outline. */
function fitText(ctx, text, cx, cy, size, maxW, { font = FONT_BLACK, weight = 900, fill = '#fff', stroke = null, strokeW = 0, sx = 0.88, sy = 1.04, italic = false } = {}) {
  ctx.save();
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width * sx;
  const k = w > maxW ? maxW / w : 1;
  ctx.translate(cx, cy);
  ctx.scale(sx * k, sy);
  if (stroke && strokeW > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeW / Math.max(0.4, sx * k);
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// Fictional kit maker mark: two stacked chevrons
function makerMark(ctx, cx, cy, w, color) {
  const s = w / 100;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  for (const dy of [-14, 12]) {
    ctx.beginPath();
    ctx.moveTo(-46, dy - 10);
    ctx.lineTo(0, dy + 14);
    ctx.lineTo(46, dy - 10);
    ctx.lineTo(46, dy + 4);
    ctx.lineTo(0, dy + 28);
    ctx.lineTo(-46, dy + 4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawCrest(ctx, img, cx, cy, h) {
  if (!img) return;
  const w = h / 1.2;
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
}

// Body pattern over the full (W x H) area; `sleeve` = the shared sleeve print (uses its own rules)
function paintPattern(ctx, kit, W, H, { back = false } = {}) {
  ctx.fillStyle = kit.jersey;
  ctx.fillRect(0, 0, W, H);
  const p2 = kit.pattern2 || shade(kit.jersey, -0.3);
  switch (kit.pattern) {
    case 'stripes': {
      const n = 7;
      const sw = W / n;
      ctx.fillStyle = p2;
      for (let i = 1; i < n; i += 2) ctx.fillRect(i * sw, 0, sw, H);
      break;
    }
    case 'pinstripes': {
      ctx.fillStyle = p2;
      const step = W / 11;
      for (let x = step / 2; x < W; x += step) ctx.fillRect(x - 9, 0, 18, H);
      break;
    }
    case 'hoops': {
      ctx.fillStyle = p2;
      const hh = H / 6.4;
      for (let y = hh * 0.9; y < H; y += hh * 2) ctx.fillRect(0, y, W, hh);
      break;
    }
    case 'halves': {
      ctx.fillStyle = p2;
      // front: figure's left = image right; on the back it mirrors so the halves wrap round
      if (back) ctx.fillRect(0, 0, W / 2, H);
      else ctx.fillRect(W / 2, 0, W / 2, H);
      break;
    }
    case 'sash': {
      ctx.fillStyle = p2;
      if (back) poly(ctx, [W * 0.18, -10, W * 0.42, -10, W * 1.02, H, W * 0.78, H], p2);
      else poly(ctx, [W * 0.82, -10, W * 0.58, -10, -W * 0.02, H, W * 0.22, H], p2);
      if (kit.pattern3) {
        const e = 26;
        ctx.strokeStyle = kit.pattern3;
        ctx.lineWidth = e;
        ctx.beginPath();
        if (back) {
          ctx.moveTo(W * 0.18, -10);
          ctx.lineTo(W * 0.78, H);
          ctx.moveTo(W * 0.42, -10);
          ctx.lineTo(W * 1.02, H);
        } else {
          ctx.moveTo(W * 0.82, -10);
          ctx.lineTo(W * 0.22, H);
          ctx.moveTo(W * 0.58, -10);
          ctx.lineTo(-W * 0.02, H);
        }
        ctx.stroke();
      }
      break;
    }
    case 'band': {
      // horizontal chest band (one or two colours)
      const y0 = H * 0.36;
      ctx.fillStyle = p2;
      ctx.fillRect(0, y0, W, H * 0.12);
      if (kit.pattern3) {
        ctx.fillStyle = kit.pattern3;
        ctx.fillRect(0, y0 + H * 0.12, W, H * 0.05);
        ctx.fillRect(0, y0 - H * 0.05, W, H * 0.05);
      }
      break;
    }
    case 'panels': {
      // wide side panels from the armpits down (Królewscy Saragossa 2000: yellow, black sides), both faces
      ctx.fillStyle = p2;
      const pw = W * 0.17;
      ctx.fillRect(0, 0, pw, H);
      ctx.fillRect(W - pw, 0, pw, H);
      break;
    }
    case 'vstripe': {
      ctx.fillStyle = p2;
      ctx.fillRect(W / 2 - W * 0.13, 0, W * 0.26, H);
      if (kit.pattern3) {
        ctx.fillStyle = kit.pattern3;
        ctx.fillRect(W / 2 - W * 0.13 - 28, 0, 28, H);
        ctx.fillRect(W / 2 + W * 0.13, 0, 28, H);
      }
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// 1. Torso front (per kit + skin tone: the neck opening)
// ---------------------------------------------------------------------------------------------
function drawTorsoFront(ctx, kit, skin, crest) {
  const W = 1540;
  const H = 1280;
  paintPattern(ctx, kit, W, H);
  const dark = shade(kit.jersey, -0.22);
  const line = shade(kit.jersey, -0.42);

  // seams
  ctx.save();
  ctx.strokeStyle = line;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.38;
  ctx.lineWidth = 7;
  for (const [a, b, c, d, e, f] of [
    [480, 10, 385, 185, 245, 315],
    [1060, 10, 1155, 185, 1295, 315],
  ]) {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.quadraticCurveTo(c, d, e, f);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.3;
  ctx.setLineDash([16, 12]);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(55, 1244);
  ctx.lineTo(1485, 1244);
  ctx.stroke();
  ctx.restore();

  // hem vents in the trim colour
  poly(ctx, [0, 1198, 108, 1280, 0, 1280], kit.trim);
  poly(ctx, [1540, 1198, 1432, 1280, 1540, 1280], kit.trim);

  // collar
  if (kit.collar === 'polo') {
    ctx.fillStyle = skin.base;
    poly(ctx, [625, 0, 915, 0, 770, 136], skin.base);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = shade(kit.trim, -0.25);
    for (const pts of [
      [522, 0, 758, 108, 716, 222, 474, 126],
      [1018, 0, 782, 108, 824, 222, 1066, 126],
    ]) {
      poly(ctx, pts, kit.trim);
      ctx.stroke();
    }
    ctx.fillStyle = kit.trim;
    ctx.fillRect(742, 102, 56, 90);
  } else if (kit.collar === 'vneck') {
    poly(ctx, [560, 0, 980, 0, 770, 250], kit.trim);
    poly(ctx, [610, 0, 930, 0, 770, 196], skin.base);
  } else {
    ctx.beginPath();
    ctx.moveTo(560, 0);
    ctx.quadraticCurveTo(770, 212, 980, 0);
    ctx.closePath();
    ctx.fillStyle = kit.trim;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(612, 0);
    ctx.quadraticCurveTo(770, 160, 928, 0);
    ctx.closePath();
    ctx.fillStyle = skin.base;
    ctx.fill();
    ctx.strokeStyle = skin.shade;
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  // maker mark (figure's right chest = image left) and crest (figure's left chest = image right)
  if (!kit.retro) makerMark(ctx, 475, 388, 150, kit.ink);
  if (crest) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 10;
    drawCrest(ctx, crest, 1075, 398, 300);
    ctx.restore();
  } else {
    star(ctx, 1075, 396, 110, kit.ink);
  }

  // sponsor
  fitText(ctx, kit.sponsor || '', 770, 760, 196, 1060, {
    fill: kit.sponsorInk || kit.ink,
    stroke: kit.inkStroke,
    strokeW: kit.inkStroke ? 26 : 0,
    sx: 0.86,
    italic: Boolean(kit.sponsorItalic),
  });
  void dark;
}

// ---------------------------------------------------------------------------------------------
// 2. Torso back (per player: arched surname + number)
// ---------------------------------------------------------------------------------------------
function drawTorsoBack(ctx, kit, player) {
  const W = 1540;
  const H = 1280;
  paintPattern(ctx, kit, W, H, { back: true });
  const line = shade(kit.jersey, -0.42);
  poly(ctx, [0, 1208, 98, 1280, 0, 1280], kit.trim);
  poly(ctx, [1540, 1208, 1442, 1280, 1540, 1280], kit.trim);
  if (kit.collar === 'polo') {
    poly(ctx, [475, 0, 1065, 0, 1022, 124, 770, 150, 518, 124], kit.trim);
  } else {
    ctx.beginPath();
    ctx.moveTo(555, 0);
    ctx.quadraticCurveTo(770, 74, 985, 0);
    ctx.closePath();
    ctx.fillStyle = kit.trim;
    ctx.fill();
  }
  ctx.save();
  ctx.strokeStyle = line;
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(465, 12);
  ctx.quadraticCurveTo(380, 175, 245, 305);
  ctx.moveTo(1075, 12);
  ctx.quadraticCurveTo(1160, 175, 1295, 305);
  ctx.stroke();
  ctx.restore();

  drawBackPrint(ctx, { surname: kit.retro ? '' : player.surname, num: kit.bare ? '' : player.num, ink: kit.ink, stroke: kit.inkStroke || null, polo: kit.collar === 'polo' });
  if (kit.backSponsor) {
    const stroke = kit.inkStroke || null;
    fitText(ctx, kit.backSponsor, 770, 1090, 120, 760, { fill: kit.ink, stroke, strokeW: stroke ? 16 : 0, sx: 0.9 });
  }
}

/**
 * The arched surname and the number of a shirt back, in the 1540 x 1280 print space (auto-fit like the
 * baked prints). Also the LEGEND's 10 KMIECIK printed over a baked back (game/legend.js).
 */
export function drawBackPrint(ctx, { surname = '', num = '', ink = '#ffffff', stroke = null, polo = false } = {}) {
  // arched surname (auto-fit like the baked prints)
  const chars = [...String(surname || '').toUpperCase()];
  const n = chars.length;
  let fontSize = 170;
  let stepDeg = 6.6;
  let radius = 1150;
  if (n >= 11) {
    fontSize = 114;
    stepDeg = 4.1;
    radius = 1280;
  } else if (n >= 9) {
    fontSize = 132;
    stepDeg = 4.9;
    radius = 1220;
  } else if (n >= 7) {
    fontSize = 154;
    stepDeg = 5.6;
    radius = 1180;
  } else if (n <= 4) {
    fontSize = 176;
    stepDeg = 7.0;
  }
  const cy0 = polo ? 268 : 246;
  ctx.save();
  ctx.font = `900 ${fontSize}px ${FONT_NUM}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < n; i++) {
    const deg = (i - (n - 1) / 2) * stepDeg;
    const rad = (deg * Math.PI) / 180;
    ctx.save();
    ctx.translate(770 + radius * Math.sin(rad), cy0 + radius * (1 - Math.cos(rad)));
    ctx.rotate(rad);
    ctx.scale(0.86, 1.06);
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = 18;
      ctx.strokeStyle = stroke;
      ctx.strokeText(chars[i], 0, 0);
    }
    ctx.fillStyle = ink;
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();

  const numText = String(num || '');
  if (numText) {
    fitText(ctx, numText, 770, 660, numText.length > 1 ? 550 : 585, 1100, {
      font: FONT_NUM,
      fill: ink,
      stroke,
      strokeW: stroke ? 34 : 0,
      sx: numText.length > 1 ? 0.78 : 0.88,
      sy: 1.08,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// 3. Sleeves (shared per kit)
// ---------------------------------------------------------------------------------------------
function drawSleeve(ctx, kit, side) {
  const W = 1320;
  const H = 1260;
  ctx.fillStyle = kit.sleeve || kit.jersey;
  ctx.fillRect(0, 0, W, H);
  if (kit.pattern === 'hoops' && !kit.sleeve) {
    ctx.fillStyle = kit.pattern2;
    const hh = H / 6.4;
    for (let y = hh * 0.9; y < H; y += hh * 2) ctx.fillRect(0, y, W, hh);
  }
  if (kit.pattern === 'stripes' && !kit.sleeve) {
    ctx.fillStyle = kit.pattern2;
    const sw = W / 7;
    for (let i = 1; i < 7; i += 2) ctx.fillRect(i * sw, 0, sw, H);
  }
  const sleeveBase = kit.sleeve || kit.jersey;
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = shade(sleeveBase, -0.3);
  ctx.fillRect(658, 0, 4, H);
  ctx.restore();
  makerMark(ctx, side === 'left' ? 590 : 730, 235, 170, kit.sleeveInk || contrastInk(sleeveBase));
  if (side === 'left') {
    // fictional league patch: white roundel with a ball star
    ctx.beginPath();
    ctx.arc(545, 560, 150, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = shade(sleeveBase, -0.15);
    ctx.stroke();
    star(ctx, 545, 566, 92, kit.trimDark || '#1B2A4E', 0.45);
  }
  // cuff
  ctx.fillStyle = kit.trim;
  ctx.fillRect(0, 1132, W, 128);
  ctx.fillStyle = kit.cuffStripe || shade(kit.trim, -0.3);
  ctx.fillRect(0, 1166, W, 22);
}

// ---------------------------------------------------------------------------------------------
// 4. Legs front (per player: shorts number + knees in the skin tone) / legs back (per skin)
// ---------------------------------------------------------------------------------------------
function drawSocksAndBoots(ctx, kit, W, front) {
  ctx.fillStyle = kit.socks;
  ctx.fillRect(0, 945, W, 325);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = shade(kit.socks, -0.12);
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let rx = 20; rx < W; rx += 22) {
    ctx.moveTo(rx, 945);
    ctx.lineTo(rx, 1270);
  }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = kit.sockStripe;
  ctx.fillRect(0, 982, W, 34);
  ctx.fillStyle = kit.sockStripe2 || kit.sockStripe;
  ctx.fillRect(0, 1038, W, 24);
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 942, W, 6);
  ctx.restore();
  const boot = kit.boot || '#F2F3F5';
  const accent = kit.bootAccent || kit.jersey;
  const sole = '#15181E';
  if (front) {
    for (const legCx of [385, 1165]) {
      const x0 = legCx - 385;
      const w = 770;
      ctx.fillStyle = boot;
      ctx.fillRect(x0, 1268, w, 522);
      ctx.fillStyle = accent;
      ctx.fillRect(x0, 1268, w, 32);
      poly(ctx, [x0, 1382, x0 + 185, 1478, x0 + 150, 1520, x0, 1446], accent);
      poly(ctx, [x0 + w, 1382, x0 + w - 185, 1478, x0 + w - 150, 1520, x0 + w, 1446], accent);
      ctx.fillStyle = shade(boot, -0.08);
      ctx.fillRect(legCx - 122, 1294, 244, 184);
      ctx.strokeStyle = '#191D24';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const ly = 1308 + i * 36;
        ctx.moveTo(legCx - 92, ly);
        ctx.lineTo(legCx + 92, ly + 14);
        ctx.moveTo(legCx + 92, ly);
        ctx.lineTo(legCx - 92, ly + 14);
      }
      ctx.stroke();
      ctx.fillStyle = sole;
      ctx.fillRect(x0, 1696, w, 44);
      ctx.fillStyle = accent;
      ctx.fillRect(x0, 1682, w, 15);
      for (const dx of [-245, -122, 0, 122, 245]) {
        ctx.fillStyle = sole;
        ctx.fillRect(legCx + dx - 32, 1726, 64, 64);
      }
    }
  } else {
    ctx.fillStyle = boot;
    ctx.fillRect(0, 1270, W, 310);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 1270, W, 32);
    ctx.fillRect(0, 1388, W, 24);
    ctx.fillRect(0, 1494, W, 16);
    ctx.fillStyle = sole;
    ctx.fillRect(0, 1508, W, 72);
  }
}

function drawShortsBase(ctx, kit, W) {
  ctx.fillStyle = kit.shorts;
  ctx.fillRect(0, 0, W, 735);
  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = shade(kit.shorts, -0.18);
  ctx.fillRect(0, 0, W, 145);
  ctx.restore();
  // side / hem trim
  const hem = kit.shortsTrim || kit.trim;
  ctx.fillStyle = hem;
  ctx.fillRect(0, 690, 695, 45);
  ctx.fillRect(845, 690, 695, 45);
  ctx.fillStyle = kit.shortsTrim2 || shade(hem, -0.3);
  ctx.fillRect(0, 704, 695, 12);
  ctx.fillRect(845, 704, 695, 12);
}

function drawKnees(ctx, skin, W) {
  ctx.fillStyle = skin.base;
  ctx.fillRect(0, 735, W, 210);
  ctx.save();
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = skin.shade;
  ctx.fillRect(0, 735, W, 24);
  ctx.globalAlpha = 0.68;
  ctx.strokeStyle = skin.line;
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(305, 848);
  ctx.quadraticCurveTo(385, 872, 465, 848);
  ctx.moveTo(1085, 848);
  ctx.quadraticCurveTo(1165, 872, 1245, 848);
  ctx.stroke();
  ctx.restore();
}

function drawLegsFront(ctx, kit, player, skin, crest) {
  const W = 1540;
  drawShortsBase(ctx, kit, W);
  const ink = kit.shortsInk || contrastInk(kit.shorts);
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(738, 84);
  ctx.quadraticCurveTo(726, 162, 694, 202);
  ctx.moveTo(802, 84);
  ctx.quadraticCurveTo(814, 162, 846, 202);
  ctx.stroke();
  ctx.restore();
  const num = String(player?.num || '');
  if (num && !kit.retro) fitText(ctx, num, 385, 408, 196, 300, { font: FONT_NUM, fill: ink, sx: num.length > 1 ? 0.8 : 0.92, sy: 1.05 });
  if (crest && !kit.retro) drawCrest(ctx, crest, 385, 580, 170);
  if (!kit.retro) makerMark(ctx, 1165, 560, 170, ink);
  drawKnees(ctx, skin, W);
  drawSocksAndBoots(ctx, kit, W, true);
}

function drawLegsBack(ctx, kit, skin) {
  const W = 1540;
  drawShortsBase(ctx, kit, W);
  ctx.fillStyle = skin.base;
  ctx.fillRect(0, 735, W, 210);
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = skin.shade;
  ctx.fillRect(0, 735, W, 22);
  ctx.restore();
  drawSocksAndBoots(ctx, kit, W, false);
}

// ---------------------------------------------------------------------------------------------
// Texture cache
// ---------------------------------------------------------------------------------------------
const cache = new Map(); // key -> { tex, redraw }

function makeTexture(cv, maxAnisotropy, wrapRepeat) {
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function build(key, kit, srcW, srcH, draw, { maxAnisotropy = 8, wrapRepeat = false, usesCrest = false } = {}) {
  let entry = cache.get(key);
  if (entry) return entry.tex;
  const { cv, ctx } = makeCanvas(srcW, srcH);
  draw(ctx, null);
  const tex = makeTexture(cv, maxAnisotropy, wrapRepeat);
  entry = { tex, kitId: kit.id };
  cache.set(key, entry);
  if (usesCrest && kit.crestUrl) {
    crestImage(kit.crestUrl).then((img) => {
      if (!img || !cache.has(key)) return;
      draw(ctx, img);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/**
 * The six kit prints of one player in a procedural kit (same keys as PlayerMeshFactory's textures).
 * @param {object} kit  procedural kit (see top of file)
 * @param {object} player roster-like entry: num, surname, skin, texKey
 */
export function getKitTextures(kit, player, maxAnisotropy = 8) {
  const skinKey = SKIN_PALETTE[player?.skin] ? player.skin : 'light_nougat';
  const skin = SKIN_PALETTE[skinKey];
  const pk = player?.texKey || player?.slug || player?.num || 'p';
  const o = { maxAnisotropy };
  return {
    torsoFront: build(`${kit.id}|tf|${skinKey}`, kit, 1540, 1280, (ctx, crest) => drawTorsoFront(ctx, kit, skin, crest), { ...o, usesCrest: true }),
    torsoBack: build(`${kit.id}|tb|${pk}`, kit, 1540, 1280, (ctx) => drawTorsoBack(ctx, kit, player || {}), o),
    legsFront: build(`${kit.id}|lf|${pk}|${skinKey}`, kit, 1540, 1790, (ctx, crest) => drawLegsFront(ctx, kit, player || {}, skin, crest), { ...o, usesCrest: true }),
    legsBack: build(`${kit.id}|lb|${skinKey}`, kit, 1540, 1580, (ctx) => drawLegsBack(ctx, kit, skin), o),
    sleeveL: build(`${kit.id}|sl`, kit, 1320, 1260, (ctx) => drawSleeve(ctx, kit, 'left'), { ...o, wrapRepeat: true }),
    sleeveR: build(`${kit.id}|sr`, kit, 1320, 1260, (ctx) => drawSleeve(ctx, kit, 'right'), { ...o, wrapRepeat: true }),
  };
}

/** Free the GPU textures of every kit whose id does not start with one of `keepPrefixes`. */
export function releaseKitTextures(keepPrefixes = []) {
  for (const [key, entry] of cache) {
    if (keepPrefixes.some((p) => entry.kitId?.startsWith(p))) continue;
    entry.tex.dispose();
    cache.delete(key);
  }
}

/** Debug / sheet helper: a canvas with one print drawn (no texture upload). */
export function drawKitPreview(kind, kit, player, crestImg = null) {
  const skin = SKIN_PALETTE[player?.skin] || SKIN_PALETTE.light_nougat;
  const dims = { tf: [1540, 1280], tb: [1540, 1280], lf: [1540, 1790], lb: [1540, 1580], sl: [1320, 1260] }[kind];
  const { cv, ctx } = makeCanvas(dims[0], dims[1]);
  if (kind === 'tf') drawTorsoFront(ctx, kit, skin, crestImg);
  else if (kind === 'tb') drawTorsoBack(ctx, kit, player || {});
  else if (kind === 'lf') drawLegsFront(ctx, kit, player || {}, skin, crestImg);
  else if (kind === 'lb') drawLegsBack(ctx, kit, skin);
  else drawSleeve(ctx, kit, 'left');
  return cv;
}

// ---------------------------------------------------------------------------------------------
// Wisła's shirt in the 1. liga (season 2025/26; comebackMode.js scenario.shirt 'liga1', for now the promotion
// match with Bolesław Głogów): red under fine diagonal lines, a V-neck edged in white over blue, Kappa in gold on
// the chest and both shoulders, the white star with the gold one over it, TEXOM across the chest with its mark of
// six squares, the Socios Wisła badge on the left sleeve, white and blue round the cuffs. Only the shirt's
// front and sleeves: the back (name, number) and the legs stay the baked prints (playerMesh.js). The red is the
// baked kit's (manifest kits.red.jerseyHex), so the figure's plain parts match it. The Kappa mark is a
// white-on-clear PNG (public/assets/tex/liga1, cut from the baked prints), tinted here; Socios Wisła's is the
// association's own logo (socioswisla.pl). The prints are drawn without them first and again once they load.
// ---------------------------------------------------------------------------------------------
export const LIGA1_SHIRT = Object.freeze({
  RED: '#A60615',
  LINE: 'rgba(255, 120, 128, 0.13)',
  GOLD: '#D6A54E',
  BLUE: '#1F4FB4',
  WHITE: '#FFFFFF',
  TEXOM_CELLS: Object.freeze([[3, 0], [0, 1], [2, 1], [1, 2], [3, 2], [0, 3]]), // (col, row) of the mark's squares
});

const liga1Marks = { promise: null, kappa: null, socios: null };
function loadLiga1Marks() {
  if (liga1Marks.promise) return liga1Marks.promise;
  const base = import.meta.env?.BASE_URL ?? '/';
  const load = (name) =>
    new Promise((resolve) => {
      if (typeof Image === 'undefined') return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${base}assets/tex/liga1/${name}.png`;
    });
  liga1Marks.promise = Promise.all([load('kappa'), load('socios')]).then(([kappa, socios]) => {
    liga1Marks.kappa = kappa && tintMark(kappa, LIGA1_SHIRT.GOLD);
    liga1Marks.socios = socios;
    return liga1Marks;
  });
  return liga1Marks.promise;
}

/** A white-on-clear mark in another colour (a canvas). */
function tintMark(img, color) {
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth || img.width;
  cv.height = img.naturalHeight || img.height;
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, cv.width, cv.height);
  return cv;
}

function drawMark(ctx, img, cx, cy, w) {
  if (!img) return;
  const h = (w * (img.height || 1)) / (img.width || 1);
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
}

/** The shirt's fine diagonal lines (rising to the right). */
function liga1Lines(ctx, W, H) {
  ctx.fillStyle = LIGA1_SHIRT.RED;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.strokeStyle = LIGA1_SHIRT.LINE;
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let x = -H; x < W + 40; x += 46) {
    ctx.moveTo(x, H);
    ctx.lineTo(x + H * 0.85, 0);
  }
  ctx.stroke();
  ctx.restore();
}

/** TEXOM's mark (six squares on a 4 x 4 checker) and name, centred on (cx, cy); s: the squares' pitch. */
export function drawTexom(ctx, cx, cy, s, color = LIGA1_SHIRT.WHITE) {
  const size = s * 0.84;
  const mark = 4 * s - (s - size);
  const fontPx = Math.round(mark * 0.64);
  ctx.save();
  ctx.font = `600 ${fontPx}px Arial, "Archivo", sans-serif`;
  const textW = ctx.measureText('TEXOM').width * 1.04;
  const gap = s * 0.75;
  const x0 = cx - (mark + gap + textW) / 2;
  const y0 = cy - mark / 2;
  ctx.fillStyle = color;
  for (const [c, r] of LIGA1_SHIRT.TEXOM_CELLS) ctx.fillRect(x0 + c * s, y0 + r * s, size, size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.translate(x0 + mark + gap, cy + fontPx * 0.04);
  ctx.scale(1.04, 1);
  ctx.fillText('TEXOM', 0, 0);
  ctx.restore();
}

function drawLiga1Front(ctx, skin, marks) {
  const W = 1540;
  const H = 1280;
  liga1Lines(ctx, W, H);
  // seams and the hem's stitching (as the procedural fronts)
  ctx.save();
  ctx.strokeStyle = shade(LIGA1_SHIRT.RED, -0.42);
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.38;
  ctx.lineWidth = 7;
  for (const [a, b, c, d, e, f] of [
    [480, 10, 385, 185, 245, 315],
    [1060, 10, 1155, 185, 1295, 315],
  ]) {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.quadraticCurveTo(c, d, e, f);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.3;
  ctx.setLineDash([16, 12]);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(55, 1244);
  ctx.lineTo(1485, 1244);
  ctx.stroke();
  ctx.restore();
  // the V-neck: blue outside, white, a red band, the neck
  poly(ctx, [536, 0, 1004, 0, 770, 270], LIGA1_SHIRT.BLUE);
  poly(ctx, [556, 0, 984, 0, 770, 246], LIGA1_SHIRT.WHITE);
  poly(ctx, [580, 0, 960, 0, 770, 220], shade(LIGA1_SHIRT.RED, -0.08));
  poly(ctx, [612, 0, 928, 0, 770, 184], skin.base);
  // Kappa (figure's right chest = image left), the star with the gold one over it
  drawMark(ctx, marks?.kappa, 475, 392, 250);
  star(ctx, 1075, 404, 112, LIGA1_SHIRT.WHITE);
  star(ctx, 1075, 232, 34, LIGA1_SHIRT.GOLD);
  // TEXOM across the chest
  drawTexom(ctx, 770, 742, 66);
}

function drawLiga1Sleeve(ctx, side, marks) {
  const W = 1320;
  const H = 1260;
  liga1Lines(ctx, W, H);
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = shade(LIGA1_SHIRT.RED, -0.3);
  ctx.fillRect(658, 0, 4, H);
  ctx.restore();
  drawMark(ctx, marks?.kappa, side === 'left' ? 590 : 730, 232, 240);
  // Socios Wisła (the fans' association): its badge and name, on the left sleeve
  if (side === 'left') drawMark(ctx, marks?.socios, 580, 600, 540);
  // the cuff: white and blue at the hem
  ctx.fillStyle = LIGA1_SHIRT.WHITE;
  ctx.fillRect(0, 1136, W, 40);
  ctx.fillStyle = LIGA1_SHIRT.BLUE;
  ctx.fillRect(0, 1176, W, 38);
}

function buildLiga1(key, srcW, srcH, draw, { maxAnisotropy = 8, wrapRepeat = false } = {}) {
  const entry = cache.get(key);
  if (entry) return entry.tex;
  const { cv, ctx } = makeCanvas(srcW, srcH);
  const ready = liga1Marks.kappa || liga1Marks.socios ? liga1Marks : null;
  draw(ctx, ready);
  const tex = makeTexture(cv, maxAnisotropy, wrapRepeat);
  cache.set(key, { tex, kitId: 'wisla-liga1' });
  if (!ready) {
    loadLiga1Marks().then((marks) => {
      if (!marks.kappa && !marks.socios) return;
      draw(ctx, marks);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/** The 1. liga shirt's front (for a skin tone) and sleeves: { torsoFront, sleeveL, sleeveR } (shared, cached). */
export function getWislaLiga1Prints(skinKey = 'light_nougat', maxAnisotropy = 8) {
  const key = SKIN_PALETTE[skinKey] ? skinKey : 'light_nougat';
  const skin = SKIN_PALETTE[key];
  const o = { maxAnisotropy };
  return {
    torsoFront: buildLiga1(`wisla-liga1|tf|${key}`, 1540, 1280, (ctx, m) => drawLiga1Front(ctx, skin, m), o),
    sleeveL: buildLiga1('wisla-liga1|sl', 1320, 1260, (ctx, m) => drawLiga1Sleeve(ctx, 'left', m), { ...o, wrapRepeat: true }),
    sleeveR: buildLiga1('wisla-liga1|sr', 1320, 1260, (ctx, m) => drawLiga1Sleeve(ctx, 'right', m), { ...o, wrapRepeat: true }),
  };
}

/** Load the marks ahead (a 1. liga match being set up): the first figures then get the finished prints. */
export function preloadWislaLiga1Prints() {
  return typeof document === 'undefined' ? Promise.resolve(null) : loadLiga1Marks();
}

/** Debug / sheet helper: the 1. liga front ('tf') or a sleeve ('sl' | 'sr') on a canvas (marks once loaded). */
export function drawLiga1Preview(kind, skinKey = 'light_nougat') {
  const skin = SKIN_PALETTE[skinKey] || SKIN_PALETTE.light_nougat;
  const { cv, ctx } = kind === 'tf' ? makeCanvas(1540, 1280) : makeCanvas(1320, 1260);
  const marks = liga1Marks.kappa || liga1Marks.socios ? liga1Marks : null;
  if (kind === 'tf') drawLiga1Front(ctx, skin, marks);
  else drawLiga1Sleeve(ctx, kind === 'sr' ? 'right' : 'left', marks);
  return cv;
}

// ---------------------------------------------------------------------------------------------
// AMP FUTBOL (scene/ampFutbol.js): Wisła Amp Futbol's Kappa kits, all red or all blue. On the chest
// Socios Wisła with LukTrans under it, on the shorts the city of Kraków's logo, all in white. The
// logos are white-on-clear PNGs in public/assets/tex/amp; Kappa's is liga1's.
// ---------------------------------------------------------------------------------------------
export const AMP_COLORS = Object.freeze({ red: '#A60615', blue: '#163C96' });

const ampKit = (color, shorts = null) => ({
  id: `amp-${color}${shorts ? `-${shorts}` : ''}`, jersey: color, pattern: 'solid', sleeve: color, trim: shade(color, -0.25), ink: '#FFFFFF', collar: 'crew',
  shorts: shorts || color, shortsInk: shorts ? color : '#FFFFFF', socks: color, sockStripe: shade(color, -0.22), boot: '#F4F5F7', bootAccent: color,
});

const ampMarks = { promise: null, ready: null };
function loadAmpMarks() {
  if (ampMarks.promise) return ampMarks.promise;
  const base = import.meta.env?.BASE_URL ?? '/';
  const load = (path) =>
    new Promise((resolve) => {
      if (typeof Image === 'undefined') return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${base}assets/tex/${path}.png`;
    });
  ampMarks.promise = Promise.all(['liga1/kappa', 'amp/socios', 'amp/luktrans', 'amp/krakow'].map(load)).then(([kappa, socios, luktrans, krakow]) => {
    ampMarks.ready = { kappa, socios, luktrans, krakow };
    return ampMarks.ready;
  });
  return ampMarks.promise;
}

function drawAmpFront(ctx, kit, skin, marks, wordmark = null) {
  ctx.fillStyle = kit.jersey;
  ctx.fillRect(0, 0, 1540, 1280);
  // crew neck
  for (const [x0, x1, y, fill] of [
    [560, 980, 212, kit.trim],
    [612, 928, 160, skin.base],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(770, y, x1, 0);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (wordmark) {
    // Calcio's shirt: the Italian tricolour on the chest and the club's name across it
    ['#009246', '#FFFFFF', '#CE2B37'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(985 + i * 66, 300, 66, 120);
    });
    fitText(ctx, wordmark, 770, 720, 300, 1100, { font: FONT_NUM, fill: kit.ink, sx: 0.9 });
  }
  if (!marks) return; // (no sponsors on the rivals' shirt)
  // Kappa (figure's right chest = image left) and the white star
  drawMark(ctx, marks?.kappa, 455, 345, 240);
  star(ctx, 1085, 348, 108, kit.ink);
  drawMark(ctx, marks?.socios, 770, 605, 1180);
  drawMark(ctx, marks?.luktrans, 770, 935, 700);
}

function drawAmpSleeve(ctx, kit, side, marks) {
  ctx.fillStyle = kit.sleeve;
  ctx.fillRect(0, 0, 1320, 1260);
  drawMark(ctx, marks?.kappa, side === 'left' ? 590 : 730, 250, 250);
  ctx.fillStyle = kit.trim;
  ctx.fillRect(0, 1150, 1320, 110);
}

/** `logoLeg`: the figure's own leg that carries the Kraków logo (the one it still has). */
function drawAmpLegs(ctx, kit, skin, num, logoLeg, marks) {
  const W = 1540;
  const logoX = logoLeg === 'L' ? 1165 : 385; // image left = the figure's right leg
  const numX = W + 10 - logoX;
  drawShortsBase(ctx, kit, W);
  if (num) fitText(ctx, String(num), numX, 418, 210, 300, { font: FONT_NUM, fill: kit.shortsInk, sx: 0.9 });
  drawMark(ctx, marks?.kappa, numX, 600, 180);
  drawMark(ctx, marks?.krakow, logoX, 500, 600);
  drawKnees(ctx, skin, W);
  drawSocksAndBoots(ctx, kit, W, true);
}

function buildAmp(key, kit, srcW, srcH, draw, { maxAnisotropy = 8, wrapRepeat = false } = {}) {
  const entry = cache.get(key);
  if (entry) return entry.tex;
  const { cv, ctx } = makeCanvas(srcW, srcH);
  const ready = ampMarks.ready;
  draw(ctx, ready);
  const tex = makeTexture(cv, maxAnisotropy, wrapRepeat);
  cache.set(key, { tex, kitId: kit.id });
  if (!ready) {
    loadAmpMarks().then((marks) => {
      draw(ctx, marks);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/**
 * The six prints of an AMP FUTBOL kit (shared, cached).
 * @param {string} color 'red' | 'blue' (AMP_COLORS) or any hex
 * @param {object} player  { num, surname, skin }
 * `plain`: a rival's shirt (no sponsors, star or Kraków); `shorts`: their own colour; `wordmark`: a name on the chest.
 */
export function getAmpKitTextures(color, player = {}, { logoLeg = 'L', maxAnisotropy = 8, plain = false, shorts = null, wordmark = null } = {}) {
  const kit = ampKit(AMP_COLORS[color] || color, shorts);
  const skinKey = SKIN_PALETTE[player.skin] ? player.skin : 'light_nougat';
  const skin = SKIN_PALETTE[skinKey];
  const num = player.num || '';
  const o = { maxAnisotropy };
  const pl = plain ? `|plain|${wordmark || ''}` : ''; // no sponsors' marks, no star, no Kraków: a rival's shirt
  const mark = (m) => (plain ? null : m);
  return {
    torsoFront: buildAmp(`${kit.id}|tf|${skinKey}${pl}`, kit, 1540, 1280, (ctx, m) => drawAmpFront(ctx, kit, skin, mark(m), wordmark), o),
    torsoBack: build(`${kit.id}|tb|${num}|${player.surname}`, kit, 1540, 1280, (ctx) => drawTorsoBack(ctx, kit, player), o),
    legsFront: buildAmp(`${kit.id}|lf|${num}|${logoLeg}|${skinKey}${pl}`, kit, 1540, 1790, (ctx, m) => drawAmpLegs(ctx, kit, skin, num, logoLeg, mark(m)), o),
    legsBack: build(`${kit.id}|lb|${skinKey}`, kit, 1540, 1580, (ctx) => drawLegsBack(ctx, kit, skin), o),
    sleeveL: buildAmp(`${kit.id}|sl${pl}`, kit, 1320, 1260, (ctx, m) => drawAmpSleeve(ctx, kit, 'left', mark(m)), { ...o, wrapRepeat: true }),
    sleeveR: buildAmp(`${kit.id}|sr${pl}`, kit, 1320, 1260, (ctx, m) => drawAmpSleeve(ctx, kit, 'right', mark(m)), { ...o, wrapRepeat: true }),
  };
}
