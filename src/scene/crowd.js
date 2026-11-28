// Stadium crowd: ~1.3k Wisła fans built from the players' own minifig (fans.glb is exported from
// minifig-base.glb + hairs.glb by scripts/export_fans.py), drawn with a handful of InstancedMeshes.
// Every fan gets a seeded random look: Wisła home / away / blue shirts, black hoodies (hood up or
// down), the odd jacket or ultras tee, jeans / dark trousers, players' faces & hairstyles, caps and
// beanies. Shirt prints and faces come from two small runtime canvas atlases; the cell is chosen per
// instance through an instanced `aCell` attribute (onBeforeCompile UV offset), hands are tinted with
// the instance skin colour through an instanced `aSkin` attribute. FanKit is shared with the intro
// gate walkers (introFans.js).
import * as THREE from 'three';
import { MATCH_CAMERA_SIDE } from './camera.js';

function createRng(seed = 190606) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------------------------

// Torso atlas cells (4 x 2 grid, each cell: front print / back print / plain side strip)
export const OUTFIT = {
  HOME: 0,
  HOME_B: 1,
  AWAY: 2,
  BLUE: 3,
  HOODIE: 4,
  HOODIE_B: 5,
  JACKET: 6,
  TEE: 7,
};
const TORSO_COLS = 4;
const TORSO_ROWS = 2;
const CELL_W = 256;
const CELL_H = 512;
const FRONT_H = 213;
const SIDE_Y = 426;

const KIT_RED = '#A60615';
const KIT_BLUE = '#0340A8';
const AWAY_WHITE = '#EEF0F3';
const HOODIE_BLACK = '#1A1C22';
const TEE_BLACK = '#15171C';
const JACKET_BASE = '#E4E6E9';

// Sleeve colour per outfit (null = tinted jacket colour)
const OUTFIT_SLEEVE = [0xa60615, 0xa60615, 0xeef0f3, 0x0340a8, 0x1a1c22, 0x1a1c22, null, 0x15171c];

// ~48% shirts (home / away / blue), ~31% black hoodies, rest jackets + ultras tees
const OUTFIT_WEIGHTS = [
  [OUTFIT.HOME, 0.25], [OUTFIT.HOME_B, 0.13], [OUTFIT.AWAY, 0.06], [OUTFIT.BLUE, 0.04],
  [OUTFIT.HOODIE, 0.17], [OUTFIT.HOODIE_B, 0.14], [OUTFIT.JACKET, 0.15], [OUTFIT.TEE, 0.06],
];
// Młyn (East stand ultras): red / white / black
const ULTRA_OUTFIT_WEIGHTS = [
  [OUTFIT.HOME, 0.24], [OUTFIT.HOME_B, 0.14], [OUTFIT.AWAY, 0.05],
  [OUTFIT.HOODIE, 0.22], [OUTFIT.HOODIE_B, 0.18], [OUTFIT.TEE, 0.13], [OUTFIT.JACKET, 0.04],
];

const JACKET_TINTS = [0x1f2d4a, 0x1f2d4a, 0x3a3f47, 0x4a4f36, 0x6b1420, 0xb9a78a, 0xe8ebef, 0xb01226, 0x1d4fb8];

const LEG_COLORS = [
  0x2a4a73, 0x1e3a5f, 0x335a8a, 0x2b4c7e, // jeans
  0x181c24, 0x232832, 0x14161b, // dark trousers
  0x363e4a, 0x4a4f58, // charcoal / grey
];

// Effective skin colours (same range as before: cream base #FFF3E6 x old tints)
const SKIN_TINTS = [0xfff3e6, 0xf8dcc0, 0xf0caa6, 0xe2b386, 0xc89265, 0xf8dcc0, 0xf0caa6];

const HAIR_COLORS = [
  0x241712, 0x3d281c, 0x141418, 0x6b472b, 0xc89e52, 0x8b929e, 0x241712, 0x141418,
];

const HAT_COLORS = [0xc8102e, 0xc8102e, 0x0a4bc4, 0xf1f5f9, 0x1b2028, 0x1b2028, 0x152847];

function pickWeighted(rand, table) {
  let r = rand();
  for (const [v, w] of table) {
    if ((r -= w) <= 0) return v;
  }
  return table[table.length - 1][0];
}

/**
 * Seeded random fan look.
 * @param {() => number} rand
 * @param {{ isUltra?: boolean, hairStyles?: number, faces?: number }} [opts]
 */
export function createFanLook(rand, { isUltra = false, hairStyles = 6, faces = 16 } = {}) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const outfit = pickWeighted(rand, isUltra ? ULTRA_OUTFIT_WEIGHTS : OUTFIT_WEIGHTS);
  const tint = outfit === OUTFIT.JACKET ? pick(JACKET_TINTS) : 0xffffff;
  const hoodie = outfit === OUTFIT.HOODIE || outfit === OUTFIT.HOODIE_B;
  const hoodUp = hoodie && rand() < 0.36;
  const rHead = rand();
  const headgear = hoodUp ? 'hood' : rHead < 0.58 ? 'hair' : rHead < 0.74 ? 'cap' : 'beanie';
  const hasRaisedScarf = rand() < (isUltra ? 0.32 : 0.12);
  const hasNeckScarf = !hasRaisedScarf && !hoodUp && rand() < (isUltra ? 0.38 : 0.2);
  return {
    outfit,
    torsoHex: tint,
    sleeveHex: OUTFIT_SLEEVE[outfit] ?? tint,
    hoodHex: hoodie ? 0x1a1c22 : tint,
    hoodDown: (hoodie && !hoodUp) || (outfit === OUTFIT.JACKET && rand() < 0.3),
    legHex: pick(LEG_COLORS),
    skinHex: pick(SKIN_TINTS),
    face: Math.floor(rand() * faces),
    hairStyle: Math.floor(rand() * hairStyles),
    hairHex: pick(HAIR_COLORS),
    hatHex: pick(HAT_COLORS),
    headgear,
    hasNeckScarf,
    hasRaisedScarf,
  };
}

// ---------------------------------------------------------------------------------------------
// Canvas atlases
// ---------------------------------------------------------------------------------------------

function loadImage(url) {
  return new Promise((resolve) => {
    if (!url || typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function starPath(ctx, cx, cy, R, r = R * 0.42) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? R : r;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function fitText(ctx, text, x, y, maxW, font, fill) {
  ctx.font = font;
  ctx.fillStyle = fill;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y, maxW);
}

const FONT = '"Arial Black", "Segoe UI", Arial, sans-serif';

function drawShirtBack(ctx, x, y, base, ink, name, num) {
  ctx.fillStyle = base;
  ctx.fillRect(x, y, CELL_W, FRONT_H);
  fitText(ctx, name, x + 128, y + 42, 200, `900 24px ${FONT}`, ink);
  fitText(ctx, num, x + 128, y + 112, 160, `900 96px ${FONT}`, ink);
}

function drawProceduralHome(ctx, x, y) {
  ctx.fillStyle = KIT_RED;
  ctx.fillRect(x, y, CELL_W, FRONT_H);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.beginPath();
  ctx.moveTo(x + 150, y);
  ctx.lineTo(x + 256, y);
  ctx.lineTo(x + 256, y + 40);
  ctx.lineTo(x + 70, y + 213);
  ctx.lineTo(x + 0, y + 213);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  starPath(ctx, x + 176, y + 66, 26);
  ctx.fill();
  fitText(ctx, 'SUPERBET', x + 128, y + 118, 200, `900 30px ${FONT}`, '#ffffff');
}

/** Torso atlas: 1024 x 1024, 4 x 2 cells of 256 x 512 (front 213, back 213, side strip 86). */
async function buildTorsoAtlas(manifest, backs) {
  const redDir = manifest?.kits?.red?.texDir || `${import.meta.env.BASE_URL}assets/tex/red`;
  const blueDir = manifest?.kits?.blue?.texDir || `${import.meta.env.BASE_URL}assets/tex/blue`;
  const [redFront, blueFront] = await Promise.all([
    loadImage(`${redDir}/torso_front_light_nougat.png`),
    loadImage(`${blueDir}/torso_front_light_nougat.png`),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * TORSO_COLS;
  canvas.height = CELL_H * TORSO_ROWS;
  const ctx = canvas.getContext('2d');
  const cell = (i) => [(i % TORSO_COLS) * CELL_W, Math.floor(i / TORSO_COLS) * CELL_H];
  const side = (i, color) => {
    const [x, y] = cell(i);
    ctx.fillStyle = color;
    ctx.fillRect(x, y + SIDE_Y, CELL_W, CELL_H - SIDE_Y);
  };
  const front = (i) => {
    const [x, y] = cell(i);
    return [x, y];
  };
  const back = (i) => {
    const [x, y] = cell(i);
    return [x, y + FRONT_H];
  };

  // 0 / 1: Wisła home (real kit print), two different names on the back
  for (const i of [OUTFIT.HOME, OUTFIT.HOME_B]) {
    const [fx, fy] = front(i);
    if (redFront) ctx.drawImage(redFront, fx, fy, CELL_W, FRONT_H);
    else drawProceduralHome(ctx, fx, fy);
    const b = backs[i === OUTFIT.HOME ? 0 : 1];
    const [bx, by] = back(i);
    drawShirtBack(ctx, bx, by, KIT_RED, '#ffffff', b.name, b.num);
    side(i, KIT_RED);
  }

  // 2: white away shirt
  {
    const [x, y] = front(OUTFIT.AWAY);
    ctx.fillStyle = AWAY_WHITE;
    ctx.fillRect(x, y, CELL_W, FRONT_H);
    ctx.fillStyle = KIT_RED;
    ctx.fillRect(x, y + 150, CELL_W, 10);
    ctx.fillStyle = KIT_BLUE;
    ctx.fillRect(x, y + 160, CELL_W, 6);
    ctx.strokeStyle = KIT_RED;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x + 100, y);
    ctx.lineTo(x + 128, y + 26);
    ctx.lineTo(x + 156, y);
    ctx.stroke();
    ctx.fillStyle = KIT_RED;
    starPath(ctx, x + 176, y + 62, 24);
    ctx.fill();
    fitText(ctx, 'SUPERBET', x + 128, y + 112, 200, `900 30px ${FONT}`, '#0B2A6B');
    const [bx, by] = back(OUTFIT.AWAY);
    drawShirtBack(ctx, bx, by, AWAY_WHITE, KIT_RED, backs[2].name, backs[2].num);
    side(OUTFIT.AWAY, AWAY_WHITE);
  }

  // 3: blue shirt
  {
    const [x, y] = front(OUTFIT.BLUE);
    if (blueFront) ctx.drawImage(blueFront, x, y, CELL_W, FRONT_H);
    else {
      ctx.fillStyle = KIT_BLUE;
      ctx.fillRect(x, y, CELL_W, FRONT_H);
      ctx.fillStyle = '#ffffff';
      starPath(ctx, x + 176, y + 62, 24);
      ctx.fill();
      fitText(ctx, 'SUPERBET', x + 128, y + 112, 200, `900 30px ${FONT}`, '#ffffff');
    }
    const [bx, by] = back(OUTFIT.BLUE);
    drawShirtBack(ctx, bx, by, KIT_BLUE, '#ffffff', backs[3].name, backs[3].num);
    side(OUTFIT.BLUE, KIT_BLUE);
  }

  // 4 / 5: black hoodies (drawstrings, kangaroo pocket, grey print)
  const hoodieBase = (x, y) => {
    ctx.fillStyle = HOODIE_BLACK;
    ctx.fillRect(x, y, CELL_W, FRONT_H);
    // neck opening of the hood
    ctx.fillStyle = '#0C0D10';
    ctx.beginPath();
    ctx.moveTo(x + 92, y);
    ctx.quadraticCurveTo(x + 128, y + 46, x + 164, y);
    ctx.fill();
    // drawstrings
    ctx.strokeStyle = '#C9CDD3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x + 112, y + 18);
    ctx.lineTo(x + 108, y + 72);
    ctx.moveTo(x + 144, y + 18);
    ctx.lineTo(x + 148, y + 72);
    ctx.stroke();
    // kangaroo pocket
    ctx.strokeStyle = '#2E323A';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x + 48, y + 210);
    ctx.lineTo(x + 70, y + 148);
    ctx.lineTo(x + 186, y + 148);
    ctx.lineTo(x + 208, y + 210);
    ctx.stroke();
    // waistband rib
    ctx.fillStyle = '#121318';
    ctx.fillRect(x, y + 198, CELL_W, 15);
  };
  {
    const [x, y] = front(OUTFIT.HOODIE);
    hoodieBase(x, y);
    ctx.fillStyle = '#9CA2AB';
    starPath(ctx, x + 128, y + 86, 26);
    ctx.fill();
    fitText(ctx, 'WISŁA', x + 128, y + 128, 150, `900 30px ${FONT}`, '#9CA2AB');
    const [bx, by] = back(OUTFIT.HOODIE);
    ctx.fillStyle = HOODIE_BLACK;
    ctx.fillRect(bx, by, CELL_W, FRONT_H);
    fitText(ctx, 'WISŁA', bx + 128, by + 70, 210, `900 48px ${FONT}`, '#8E949C');
    fitText(ctx, 'KRAKÓW', bx + 128, by + 122, 190, `900 34px ${FONT}`, '#8E949C');
    side(OUTFIT.HOODIE, HOODIE_BLACK);
  }
  {
    const [x, y] = front(OUTFIT.HOODIE_B);
    hoodieBase(x, y);
    // red-white-blue chest band with a white star
    ctx.fillStyle = '#C8102E';
    ctx.fillRect(x, y + 84, CELL_W, 16);
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(x, y + 100, CELL_W, 10);
    ctx.fillStyle = '#0A4BC4';
    ctx.fillRect(x, y + 110, CELL_W, 16);
    ctx.fillStyle = '#F1F5F9';
    starPath(ctx, x + 128, y + 104, 30);
    ctx.fill();
    const [bx, by] = back(OUTFIT.HOODIE_B);
    ctx.fillStyle = HOODIE_BLACK;
    ctx.fillRect(bx, by, CELL_W, FRONT_H);
    fitText(ctx, '1906', bx + 128, by + 96, 210, `900 80px ${FONT}`, '#8E949C');
    side(OUTFIT.HOODIE_B, HOODIE_BLACK);
  }

  // 6: casual jacket (light base, tinted per instance)
  {
    const [x, y] = front(OUTFIT.JACKET);
    ctx.fillStyle = JACKET_BASE;
    ctx.fillRect(x, y, CELL_W, FRONT_H);
    ctx.fillStyle = '#C3C6CB';
    ctx.beginPath();
    ctx.moveTo(x + 78, y);
    ctx.lineTo(x + 128, y + 58);
    ctx.lineTo(x + 178, y);
    ctx.fill();
    ctx.fillStyle = '#6E7279';
    ctx.fillRect(x + 125, y + 30, 6, 183);
    ctx.strokeStyle = '#9EA2A8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x + 40, y + 150);
    ctx.lineTo(x + 92, y + 150);
    ctx.moveTo(x + 164, y + 150);
    ctx.lineTo(x + 216, y + 150);
    ctx.stroke();
    ctx.fillStyle = '#B8BBC0';
    ctx.fillRect(x, y + 200, CELL_W, 13);
    const [bx, by] = back(OUTFIT.JACKET);
    ctx.fillStyle = JACKET_BASE;
    ctx.fillRect(bx, by, CELL_W, FRONT_H);
    ctx.fillStyle = '#C9CCD0';
    ctx.fillRect(bx, by + 60, CELL_W, 4);
    ctx.fillStyle = '#B8BBC0';
    ctx.fillRect(bx, by + 200, CELL_W, 13);
    side(OUTFIT.JACKET, JACKET_BASE);
  }

  // 7: black ultras tee (white star, red WISŁA)
  {
    const [x, y] = front(OUTFIT.TEE);
    ctx.fillStyle = TEE_BLACK;
    ctx.fillRect(x, y, CELL_W, FRONT_H);
    ctx.strokeStyle = '#3A3E46';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x + 128, y - 4, 34, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#F4F6F8';
    starPath(ctx, x + 128, y + 82, 44);
    ctx.fill();
    fitText(ctx, 'WISŁA', x + 128, y + 160, 210, `900 44px ${FONT}`, '#D7142F');
    const [bx, by] = back(OUTFIT.TEE);
    ctx.fillStyle = TEE_BLACK;
    ctx.fillRect(bx, by, CELL_W, FRONT_H);
    fitText(ctx, 'KRAKÓW', bx + 128, by + 60, 190, `900 34px ${FONT}`, '#F4F6F8');
    side(OUTFIT.TEE, TEE_BLACK);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // glTF UVs: v = 0 at the top
  tex.anisotropy = 4;
  return tex;
}

const FACE_COLS = 2;
const FACE_ROWS = 8;
const FACE_W = 512;
const FACE_H = 128;

function drawCheerFace(ctx, x, y, variant) {
  // white base (tinted by the instance skin colour), drawn in the player-face style
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, FACE_W, FACE_H);
  const cx = x + FACE_W / 2;
  const eyeY = y + 54;
  const eyeDx = variant === 2 ? 26 : 28;
  ctx.fillStyle = '#121212';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + s * eyeDx, eyeY, 8.5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + s * eyeDx - 2, eyeY - 4, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // brows (raised when cheering, angled when shouting)
  ctx.strokeStyle = '#3B2618';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    const tilt = variant === 1 ? 7 : -3;
    ctx.moveTo(cx + s * (eyeDx - 12), eyeY - 20 + (variant === 1 ? 4 : 0));
    ctx.lineTo(cx + s * (eyeDx + 12), eyeY - 20 - tilt + (variant === 1 ? 4 : 0));
    ctx.stroke();
  }
  // mouth
  const my = y + 84;
  ctx.fillStyle = '#2A0B0B';
  ctx.beginPath();
  if (variant === 0) {
    // big open cheering smile
    ctx.moveTo(cx - 30, my - 6);
    ctx.quadraticCurveTo(cx, my - 2, cx + 30, my - 6);
    ctx.quadraticCurveTo(cx + 26, my + 30, cx, my + 32);
    ctx.quadraticCurveTo(cx - 26, my + 30, cx - 30, my - 6);
  } else if (variant === 1) {
    // shouting "O"
    ctx.ellipse(cx, my + 10, 15, 19, 0, 0, Math.PI * 2);
  } else {
    // wide grin
    ctx.moveTo(cx - 34, my - 4);
    ctx.quadraticCurveTo(cx, my + 4, cx + 34, my - 4);
    ctx.quadraticCurveTo(cx, my + 26, cx - 34, my - 4);
  }
  ctx.fill();
  if (variant !== 1) {
    ctx.fillStyle = '#F7F7F7';
    ctx.fillRect(cx - 20, my - 3, 40, 6);
  }
  ctx.fillStyle = '#B23A48';
  ctx.beginPath();
  ctx.ellipse(cx, my + (variant === 1 ? 22 : 20), 11, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  if (variant === 3) {
    // stubble shadow
    ctx.fillStyle = 'rgba(70,50,40,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, my + 18, 54, 26, 0, 0, Math.PI);
    ctx.fill();
  }
}

function hexToRgb(hex) {
  const n = parseInt(String(hex || '#F2C89E').replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Face atlas: 1024 x 1024, 2 x 8 cells of 512 x 128 (full cylinder wrap, front at u = 0.5). */
async function buildFaceAtlas(manifest, players) {
  const faceDir = manifest?.kits?.red?.texDir || manifest?.paths?.texRedDir || `${import.meta.env.BASE_URL}assets/tex/red`;
  const ext = manifest?.texExtension || 'png';
  const imgs = await Promise.all(players.map((p) => loadImage(`${faceDir}/face_${p.texKey}.${ext}`)));
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W * FACE_COLS;
  canvas.height = FACE_H * FACE_ROWS;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const total = FACE_COLS * FACE_ROWS;
  let n = 0;
  const cellXY = (i) => [(i % FACE_COLS) * FACE_W, Math.floor(i / FACE_COLS) * FACE_H];
  // players' faces with the skin divided out (-> white skin, tinted per instance)
  for (let k = 0; k < players.length && n < total - 4; k++) {
    const img = imgs[k];
    if (!img) continue;
    const [x, y] = cellXY(n++);
    ctx.drawImage(img, x, y, FACE_W, FACE_H);
    const [sr, sg, sb] = hexToRgb(players[k].skinHex);
    const data = ctx.getImageData(x, y, FACE_W, FACE_H);
    const d = data.data;
    for (let p = 0; p < d.length; p += 4) {
      d[p] = Math.min(255, (d[p] * 255) / sr);
      d[p + 1] = Math.min(255, (d[p + 1] * 255) / sg);
      d[p + 2] = Math.min(255, (d[p + 2] * 255) / sb);
    }
    ctx.putImageData(data, x, y);
  }
  // cheering / shouting fan faces fill the rest
  for (let v = 0; n < total; v++) {
    const [x, y] = cellXY(n++);
    drawCheerFace(ctx, x, y, v % 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  return { tex, count: total };
}

function buildScarfTexture() {
  const W = 256;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const band = (v0, v1, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, v0 * H, W, (v1 - v0) * H);
  };
  band(0, 1, '#C8102E');
  band(0.15, 0.18, '#E0B030');
  band(0.18, 0.34, '#F1F3F6');
  band(0.34, 0.66, '#0A3FB0');
  band(0.66, 0.82, '#F1F3F6');
  band(0.82, 0.85, '#E0B030');
  ctx.fillStyle = '#C8102E';
  ctx.fillRect(W * 0.26, H * 0.22, W * 0.48, H * 0.56);
  ctx.fillStyle = '#F1F3F6';
  ctx.fillRect(W * 0.26, H * 0.2, W * 0.48, H * 0.04);
  ctx.fillRect(W * 0.26, H * 0.76, W * 0.48, H * 0.04);
  starPath(ctx, W / 2, H / 2, 24);
  ctx.fill();
  for (let y = 0; y < H; y += 12) {
    ctx.fillRect(0, y, W * 0.05, 6);
    ctx.fillRect(W * 0.95, y, W * 0.05, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Materials with per-instance atlas cell / skin
// ---------------------------------------------------------------------------------------------

const f6 = (n) => n.toFixed(6);

function atlasMaterial(map, cols, rows, key, params = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughness: 0.32, metalness: 0.0, ...params });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv = ( vMapUv + vec2( mod( aCell, ${f6(cols)} ), floor( ( aCell + 0.5 ) / ${f6(cols)} ) ) ) * vec2( ${f6(1 / cols)}, ${f6(1 / rows)} );
#endif`
      );
  };
  m.customProgramCacheKey = () => `fanAtlas_${key}`;
  return m;
}

function handMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSkin;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.xyz = mix( vColor.xyz, aSkin, step( 0.5, uv.x ) );');
  };
  m.customProgramCacheKey = () => 'fanHands';
  return m;
}

// ---------------------------------------------------------------------------------------------
// FanKit: geometries + materials + atlases shared by the stands and the intro walkers
// ---------------------------------------------------------------------------------------------

const GLB_PARTS = {
  Fan_LegsSeated: 'legsSeated',
  Fan_Hips: 'hips',
  Fan_Leg_L: 'legL',
  Fan_Leg_R: 'legR',
  Fan_Torso: 'torso',
  Fan_Arms: 'arms',
  Fan_Head: 'head',
  Fan_Cap: 'cap',
  Fan_Beanie: 'beanie',
  Fan_Hood_Up: 'hoodUp',
  Fan_Hood_Down: 'hoodDown',
  Fan_Scarf_Neck: 'neckScarf',
  Fan_Raised_Scarf: 'raisedScarf',
};

function fallbackGeometry(key) {
  const box = (w, h, d, y, z = 0) => new THREE.BoxGeometry(w, h, d).translate(0, y, z);
  switch (key) {
    case 'legsSeated': return box(0.62, 0.3, 0.6, 0.15, 0.12);
    case 'hips': return box(0.62, 0.28, 0.33, 0.27);
    case 'legL': return box(0.28, 0.42, 0.3, -0.21).translate(0.17, 0, 0);
    case 'legR': return box(0.28, 0.42, 0.3, -0.21).translate(-0.17, 0, 0);
    case 'torso': return box(0.6, 0.53, 0.32, 0.68);
    case 'arms': return box(0.86, 0.5, 0.18, -0.24);
    case 'head': return new THREE.CylinderGeometry(0.216, 0.216, 0.46, 14).translate(0, 1.18, 0);
    case 'cap':
    case 'beanie':
    case 'hoodUp':
    case 'hair0': return new THREE.SphereGeometry(0.235, 12, 8).translate(0, 1.35, 0);
    case 'hoodDown': return box(0.5, 0.14, 0.16, 0.92, 0.16);
    case 'neckScarf': return new THREE.CylinderGeometry(0.24, 0.26, 0.1, 12).translate(0, 0.96, 0);
    case 'raisedScarf': return box(1.2, 0.24, 0.04, 0.47, 0.2);
    default: return box(0.3, 0.3, 0.3, 1.2);
  }
}

export class FanKit {
  constructor() {
    this.parts = {}; // key -> { geometry, material, pivotY }
    this.hairKeys = [];
    this.faceCount = 16;
    this.lift = 0.257; // standing hips - seated hips (fan units)
    this.hipStandY = 0.416;
    this.shoulderY = 0.827;
    this.owned = [];
  }

  /** @returns {Promise<FanKit>} */
  static async load(gltfLoader, manifest) {
    const kit = new FanKit();
    const glbPath = manifest?.paths?.fans || `${import.meta.env.BASE_URL}assets/fans.glb`;
    const rosterPath = manifest?.paths?.roster || `${import.meta.env.BASE_URL}assets/roster.json`;
    const [gltfRes, rosterRes] = await Promise.allSettled([
      gltfLoader.loadAsync(glbPath),
      fetch(rosterPath).then((r) => (r.ok ? r.json() : [])),
    ]);
    const roster = rosterRes.status === 'fulfilled' && Array.isArray(rosterRes.value) ? rosterRes.value : [];
    if (gltfRes.status === 'rejected') console.warn('[StadiumCrowd] fans.glb failed, using box fallback:', gltfRes.reason);

    // Shirt backs (names / numbers) + faces from the squad
    const named = roster.filter((p) => p?.surname && p?.num);
    const backPick = (i, fallback) => {
      const p = named.length ? named[(i * 7 + 3) % named.length] : null;
      return p ? { name: p.surname, num: String(p.num) } : fallback;
    };
    const backs = [
      backPick(0, { name: 'WISŁA', num: '9' }),
      backPick(1, { name: 'KRAKÓW', num: '10' }),
      backPick(2, { name: 'WISŁA', num: '7' }),
      backPick(3, { name: 'WISŁA', num: '19' }),
    ];
    const facePlayers = [];
    const withFaces = roster.filter((p) => p?.texKey && p?.skinHex);
    const step = Math.max(1, Math.floor(withFaces.length / 12));
    for (let i = 0; i < withFaces.length && facePlayers.length < 12; i += step) facePlayers.push(withFaces[i]);

    const [torsoTex, face, scarfTex] = await Promise.all([
      buildTorsoAtlas(manifest, backs),
      buildFaceAtlas(manifest, facePlayers),
      Promise.resolve(buildScarfTexture()),
    ]);
    kit.faceCount = face.count;
    kit.owned.push(torsoTex, face.tex, scarfTex);

    const mats = {
      body: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.0 }),
      cloth: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.0 }),
      // open hood shell: its inside shows around the face
      hood: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, side: THREE.DoubleSide }),
      hair: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.02 }),
      arms: handMaterial(),
      torso: atlasMaterial(torsoTex, TORSO_COLS, TORSO_ROWS, 'torso', { roughness: 0.3 }),
      head: atlasMaterial(face.tex, FACE_COLS, FACE_ROWS, 'face', { roughness: 0.24 }),
      scarf: new THREE.MeshStandardMaterial({ map: scarfTex, roughness: 0.6, side: THREE.DoubleSide }),
    };
    kit.owned.push(...Object.values(mats));
    const matFor = (key) => {
      if (key === 'torso') return mats.torso;
      if (key === 'head') return mats.head;
      if (key === 'arms') return mats.arms;
      if (key === 'neckScarf' || key === 'raisedScarf') return mats.scarf;
      if (key === 'hoodUp') return mats.hood;
      if (key === 'beanie' || key === 'hoodDown') return mats.cloth;
      if (key.startsWith('hair') || key === 'cap') return mats.hair;
      return mats.body;
    };

    if (gltfRes.status === 'fulfilled') {
      const root = gltfRes.value.scene;
      root.updateMatrixWorld(true);
      root.traverse((node) => {
        if (!node.isMesh) return;
        let key = GLB_PARTS[node.name];
        if (!key && node.name.startsWith('Fan_Hair_')) key = `hair${kit.hairKeys.length}`;
        if (!key) return;
        if (key.startsWith('hair')) kit.hairKeys.push(key);
        const geometry = node.geometry;
        geometry.computeBoundingSphere();
        kit.owned.push(geometry);
        kit.parts[key] = { geometry, material: matFor(key), pivotY: node.position.y || 0 };
        if (key === 'hips' && Number.isFinite(node.userData?.lift)) kit.lift = node.userData.lift;
      });
    }
    // Fill whatever is missing from the fallback boxes
    if (!kit.hairKeys.length) kit.hairKeys.push('hair0');
    for (const key of [...Object.values(GLB_PARTS), ...kit.hairKeys]) {
      if (kit.parts[key]) continue;
      const geometry = fallbackGeometry(key);
      kit.owned.push(geometry);
      const pivotY = key === 'arms' || key === 'raisedScarf' ? 0.827 : key === 'legL' || key === 'legR' ? 0.416 : 0;
      kit.parts[key] = { geometry, material: matFor(key), pivotY };
    }
    kit.shoulderY = kit.parts.arms.pivotY || kit.shoulderY;
    kit.hipStandY = kit.parts.legL.pivotY || kit.hipStandY;
    return kit;
  }

  /** Does this look use the part? */
  hasPart(look, key) {
    switch (key) {
      case 'legsSeated':
      case 'hips':
      case 'legL':
      case 'legR':
      case 'torso':
      case 'arms':
      case 'head':
        return true;
      case 'cap':
        return look.headgear === 'cap';
      case 'beanie':
        return look.headgear === 'beanie';
      case 'hoodUp':
        return look.headgear === 'hood';
      case 'hoodDown':
        return Boolean(look.hoodDown);
      case 'neckScarf':
        return Boolean(look.hasNeckScarf);
      case 'raisedScarf':
        return Boolean(look.hasRaisedScarf);
      default:
        if (key.startsWith('hair')) {
          return look.headgear === 'hair' && this.hairKeys[look.hairStyle % this.hairKeys.length] === key;
        }
        return false;
    }
  }

  /**
   * InstancedMesh for one part over the given looks (own geometry clone carrying the instanced
   * aCell / aSkin attributes; material shared). Caller owns + disposes mesh and mesh.geometry.
   */
  makeMesh(key, looks, name) {
    const part = this.parts[key];
    const n = looks.length;
    if (!part || n === 0) return null;
    const geometry = part.geometry.clone();
    const im = new THREE.InstancedMesh(geometry, part.material, n);
    im.name = name;
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const color = new THREE.Color();
    const colorOf = {
      torso: (l) => l.torsoHex,
      arms: (l) => l.sleeveHex,
      head: (l) => l.skinHex,
      cap: (l) => l.hatHex,
      beanie: (l) => l.hatHex,
      hoodUp: (l) => l.hoodHex,
      hoodDown: (l) => l.hoodHex,
      legsSeated: (l) => l.legHex,
      hips: (l) => l.legHex,
      legL: (l) => l.legHex,
      legR: (l) => l.legHex,
    }[key] || (key.startsWith('hair') ? (l) => l.hairHex : null);
    if (colorOf) {
      for (let i = 0; i < n; i++) im.setColorAt(i, color.setHex(colorOf(looks[i])));
      im.instanceColor.needsUpdate = true;
    }
    if (key === 'torso' || key === 'head') {
      const cells = new Float32Array(n);
      for (let i = 0; i < n; i++) cells[i] = key === 'torso' ? looks[i].outfit : looks[i].face % this.faceCount;
      geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    }
    if (key === 'arms') {
      const skin = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        color.setHex(looks[i].skinHex);
        skin[i * 3] = color.r;
        skin[i * 3 + 1] = color.g;
        skin[i * 3 + 2] = color.b;
      }
      geometry.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
    }
    return im;
  }

  dispose() {
    for (const d of this.owned) d?.dispose?.();
    this.owned.length = 0;
    this.parts = {};
  }
}

// ---------------------------------------------------------------------------------------------
// Seat placement
// ---------------------------------------------------------------------------------------------

function generateSeatPlacements(lookRand, kit) {
  const rand = createRng(19062026);
  const seats = [];
  const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };

  // upperSide: -1 = North upper tier (AU + NE upper corner), +1 = South upper tier (EU + SE/SW
  // upper corners), 0 = never cut. Fans on the match-camera side's upper tier are hidden in
  // Match mode together with the stadium cutaway.
  const addFan = (x, y, z, yaw, { upperSide = 0, isUltra = false } = {}) => {
    // Micro-jitter so crowd feels organic like hand-placed LEGO minifigures
    const jx = (rand() - 0.5) * 0.14;
    const jz = (rand() - 0.5) * 0.12;
    const jy = (rand() - 0.5) * 0.14;
    const scale = 0.95 + rand() * 0.1;
    const look = createFanLook(lookRand, { ...lookOpts, isUltra });
    seats.push({
      x: x + jx,
      y,
      z: z + jz,
      yaw: yaw + jy,
      scale,
      upperSide,
      isUltra,
      phase: lookRand() * Math.PI * 2,
      bobSpeed: 1.9 + lookRand() * 1.6,
      jumpAmp: 0.34 + lookRand() * 0.26,
      look,
      hasRaisedScarf: look.hasRaisedScarf,
    });
  };

  // North Lower (AL): 5 rows
  for (let r = 0; r < 5; r++) {
    const z = -25.15 - r * 1.715;
    const y = 1.28 + r * 0.835;
    for (let x = -29.6; x <= 29.65; x += 1.54) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue; // stairways
      if (rand() > 0.88) continue;
      addFan(x, y, z, 0);
    }
  }

  // North Upper (AU): 6 rows (hidden in match mode when cameras sit on the North side)
  for (let r = 0; r < 6; r++) {
    const z = -34.05 - r * 1.716;
    const y = 9.95 + r * 1.274;
    for (let x = -29.6; x <= 29.65; x += 1.58) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.84) continue;
      addFan(x, y, z, 0, { upperSide: -1 });
    }
  }

  // East Stand (C — Młyn / Ultras!): 11 rows
  for (let r = 0; r < 11; r++) {
    const x = 37.05 + r * 1.76;
    const y = 1.65 + r * 1.34;
    for (let z = -20.8; z <= 20.85; z += 1.52) {
      if (r <= 1 && Math.abs(z) < 2.2) continue; // players tunnel arch!
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue; // stairways
      if (rand() > 0.92) continue;
      addFan(x, y, z, -Math.PI / 2, { isUltra: true });
    }
  }

  // West Stand (G): 11 rows
  for (let r = 0; r < 11; r++) {
    const x = -37.05 - r * 1.76;
    const y = 1.63 + r * 1.315;
    for (let z = -20.8; z <= 20.85; z += 1.58) {
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue;
      if (rand() > 0.82) continue;
      addFan(x, y, z, Math.PI / 2);
    }
  }

  // South Lower (EL): 5 rows (below match cutaway threshold)
  for (let r = 0; r < 5; r++) {
    const z = 25.15 + r * 1.715;
    const y = 1.28 + r * 0.835;
    for (let x = -29.6; x <= 29.65; x += 1.66) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.77) continue;
      addFan(x, y, z, Math.PI);
    }
  }

  // South Upper (EU): 6 rows (hidden in match mode when cameras sit on the South side)
  for (let r = 0; r < 6; r++) {
    const z = 34.05 + r * 1.716;
    const y = 9.95 + r * 1.274;
    for (let x = -29.6; x <= 29.65; x += 1.72) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.78) continue;
      addFan(x, y, z, Math.PI, { upperSide: 1 });
    }
  }

  // 3 Open Corners (NE [+1,-1], SE [+1,+1], SW [-1,+1]; NW [-1,-1] hosts Okraglak!)
  const corners = [
    { sx: 1, sz: -1 }, // NE
    { sx: 1, sz: 1 }, // SE
    { sx: -1, sz: 1 }, // SW
  ];
  for (const { sx, sz } of corners) {
    // Lower corner rows (4 tiers matching blue seats Y=1.89, 2.73, 3.56, 4.40)
    for (let r = 0; r < 4; r++) {
      const y = 1.89 + r * 0.84;
      const p0x = sx * (35.8 + r * 1.65);
      const p0z = sz * (24.5 + r * 0.45);
      const p1x = sx * (33.4 + r * 0.45);
      const p1z = sz * (25.6 + r * 1.65);
      const count = 6 + r;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        if (rand() > 0.84) continue;
        const fx = THREE.MathUtils.lerp(p0x, p1x, t);
        const fz = THREE.MathUtils.lerp(p0z, p1z, t);
        addFan(fx, y, fz, Math.atan2(-fx, -fz));
      }
    }

    // Upper corner rows (5 tiers Y=10.54..15.13; camera-side corners cut cleanly in match mode)
    for (let r = 0; r < 5; r++) {
      const y = 10.54 + r * 1.15;
      const p0x = sx * (43.6 + r * 1.68);
      const p0z = sz * (28.4 + r * 1.35);
      const p1x = sx * (34.4 + r * 1.35);
      const p1z = sz * (34.4 + r * 1.68);
      const count = 8 + r * 2;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        if (rand() > 0.82) continue;
        const fx = THREE.MathUtils.lerp(p0x, p1x, t);
        const fz = THREE.MathUtils.lerp(p0z, p1z, t);
        addFan(fx, y, fz, Math.atan2(-fx, -fz), { upperSide: sz });
      }
    }
  }

  return seats;
}

// Parts that ride on the (bobbing, leaning) upper body
const BODY_KEYS = ['torso', 'head', 'cap', 'beanie', 'hoodUp', 'hoodDown', 'neckScarf'];

export class StadiumCrowd {
  /** @param {{ cutawaySide?: number }} [opts] long side (-1 North, +1 South) whose upper tier hides in Match mode */
  constructor({ cutawaySide = MATCH_CAMERA_SIDE } = {}) {
    this.cutawaySide = cutawaySide < 0 ? -1 : 1;
    this.mainGroup = new THREE.Group();
    this.mainGroup.name = 'StadiumCrowdMain';

    this.cutawayGroup = new THREE.Group();
    this.cutawayGroup.name = this.cutawaySide < 0 ? 'StadiumCrowdNorthCutaway' : 'StadiumCrowdSouthCutaway';

    /** @type {FanKit | null} shared with the intro gate walkers */
    this.kit = null;
    this.buckets = [];
    this.disposables = [];

    this.elapsed = 0;
    this.celebrationTimer = 0;
    this.excitementTimer = 0;
    this.nextWaveIn = 11.0;
    this.waveTimer = 0;
    this.matchCutawayActive = false;

    this._shoulderPivotY = 0.827;
    this._scarfPivotY = 0.827;

    // Reusable scratch transform objects (zero per-frame GC churn!)
    this._tmpObj = new THREE.Object3D();
  }

  async init(parentGroup, gltfLoader, manifest) {
    parentGroup.add(this.mainGroup);
    parentGroup.add(this.cutawayGroup);

    this.kit = await FanKit.load(gltfLoader, manifest);
    this._shoulderPivotY = this.kit.shoulderY;
    this._scarfPivotY = this.kit.parts.raisedScarf?.pivotY || this.kit.shoulderY;

    const seats = generateSeatPlacements(createRng(1906), this.kit);
    const mainSeats = [];
    const cutawaySeats = [];
    for (const s of seats) {
      if (s.upperSide === this.cutawaySide) cutawaySeats.push(s);
      else mainSeats.push(s);
    }

    this.buckets.push(this._buildBucket(mainSeats, this.mainGroup));
    this.buckets.push(this._buildBucket(cutawaySeats, this.cutawayGroup));

    this.setMatchCutaway(this.matchCutawayActive);
    this._updateBucketTransforms(this.buckets[0], 0);
    this._updateBucketTransforms(this.buckets[1], 0);
  }

  _buildBucket(seats, targetGroup) {
    const kit = this.kit;
    const count = seats.length;
    const meshes = {};
    const keys = ['legsSeated', 'torso', 'arms', 'head', ...kit.hairKeys, ...BODY_KEYS.slice(2), 'raisedScarf'];
    for (const key of keys) {
      const indices = [];
      for (let i = 0; i < count; i++) if (kit.hasPart(seats[i].look, key)) indices.push(i);
      const im = kit.makeMesh(key, indices.map((i) => seats[i].look), `${targetGroup.name}_${key}`);
      if (!im) continue;
      targetGroup.add(im);
      this.disposables.push(im, im.geometry);
      meshes[key] = { mesh: im, indices };
    }
    const bodyKeys = [...BODY_KEYS, ...kit.hairKeys].filter((k) => meshes[k]);

    return {
      group: targetGroup,
      seats,
      count,
      meshes,
      bodyKeys,
      // Per-fan computed animation buffers to map into subset InstancedMeshes effortlessly
      fanDy: new Float32Array(count),
      fanArmRotX: new Float32Array(count),
      fanLeanX: new Float32Array(count),
      fanSwayZ: new Float32Array(count),
      bodyMatrices: new Float32Array(count * 16),
    };
  }

  setMatchCutaway(enabled) {
    this.matchCutawayActive = Boolean(enabled);
    this.cutawayGroup.visible = !this.matchCutawayActive;
  }

  triggerGoal() {
    this.celebrationTimer = 4.2;
    this.excitementTimer = 0;
  }

  triggerExcitement(level = 0.85) {
    this.excitementTimer = Math.max(this.excitementTimer, 1.55 * Math.min(1.2, level));
  }

  /** Pre-match anthem (intro): scarves held high & still, no wave, no ultras bouncing. */
  setAnthemMode(enabled) {
    this.anthemMode = Boolean(enabled);
    if (this.anthemMode) this.waveTimer = 0;
  }

  update(dt) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.elapsed += step;

    if (this.celebrationTimer > 0) {
      this.celebrationTimer = Math.max(0, this.celebrationTimer - step);
    }
    if (this.excitementTimer > 0) {
      this.excitementTimer = Math.max(0, this.excitementTimer - step);
    }

    // Periodic Mexican stadium wave every ~22s
    if (this.celebrationTimer <= 0 && !this.anthemMode) {
      if (this.waveTimer > 0) {
        this.waveTimer = Math.max(0, this.waveTimer - step);
      } else {
        this.nextWaveIn -= step;
        if (this.nextWaveIn <= 0) {
          this.waveTimer = 5.5;
          this.nextWaveIn = 20 + Math.random() * 8;
        }
      }
    }

    for (const bucket of this.buckets) {
      if (!bucket.group.visible) continue;
      this._updateBucketTransforms(bucket, this.elapsed);
    }
  }

  _updateBucketTransforms(bucket, t) {
    const { seats, count, meshes, fanDy, fanArmRotX, fanLeanX, fanSwayZ, bodyMatrices } = bucket;
    const isGoal = this.celebrationTimer > 0;
    const isExcited = !isGoal && this.excitementTimer > 0;
    const isWave = !isGoal && this.waveTimer > 0;

    const goalFade = isGoal ? Math.min(1, this.celebrationTimer / 0.8) : 0;
    const excFade = isExcited ? Math.min(1, this.excitementTimer / 0.6) : 0;
    const waveAngleHead = isWave ? (5.5 - this.waveTimer) * 1.45 : 0;

    const obj = this._tmpObj;
    const armPivotY = this._shoulderPivotY;
    const scarfPivotY = this._scarfPivotY;

    // 1. Compute animation parameters per fan once
    for (let i = 0; i < count; i++) {
      const s = seats[i];
      let dy = Math.sin(t * s.bobSpeed + s.phase) * (s.isUltra ? 0.036 : 0.018);
      let armRotX = -0.1 + Math.sin(t * 2.2 + s.phase) * 0.06;
      let leanX = Math.sin(t * s.bobSpeed + s.phase) * 0.03;
      let swayZ = Math.sin(t * 2.8 + s.phase) * 0.04;

      if (this.anthemMode) {
        // Anthem: scarves stretched overhead and held still, everyone else stands calm
        if (s.hasRaisedScarf) armRotX = -2.5 + Math.sin(t * 0.8 + s.phase) * 0.04;
      } else if (s.hasRaisedScarf) {
        // Fans holding up Wisla scarves raise arms & sway scarf rhythmically
        armRotX = -2.38 + Math.sin(t * 3.1 + s.phase) * 0.14;
        dy += Math.max(0, Math.sin(t * 3.8 + s.phase)) * 0.08;
      } else if (s.isUltra && Math.sin(t * 0.45 + s.phase * 0.25) > 0.2) {
        armRotX = -1.65 - Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.65;
        dy += Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.09;
      }

      if (isWave) {
        const theta = Math.atan2(s.z, s.x);
        let delta = theta - (waveAngleHead - Math.PI);
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const waveEnv = Math.exp(-delta * delta * 3.8);
        if (waveEnv > 0.04) {
          dy += waveEnv * 0.34;
          armRotX = THREE.MathUtils.lerp(armRotX, -2.55, waveEnv);
          leanX -= waveEnv * 0.08;
        }
      }

      if (isExcited) {
        const bounce = Math.abs(Math.sin(t * 8.5 + s.phase));
        dy += bounce * 0.24 * excFade;
        armRotX = THREE.MathUtils.lerp(armRotX, -2.15 - bounce * 0.35, excFade);
      }

      if (isGoal) {
        const hop = Math.abs(Math.sin(t * 9.8 + s.phase));
        dy += hop * s.jumpAmp * goalFade;
        armRotX = THREE.MathUtils.lerp(armRotX, -2.42 - Math.sin(t * 11 + s.phase) * 0.28, goalFade);
        leanX = Math.sin(t * 9.8 + s.phase) * 0.1 * goalFade;
        swayZ = Math.cos(t * 7.5 + s.phase) * 0.09 * goalFade;
      }

      fanDy[i] = dy;
      fanArmRotX[i] = armRotX;
      fanLeanX[i] = leanX;
      fanSwayZ[i] = swayZ;

      // Upper-body matrix, shared by torso / head / hair / hats / hoods / neck scarf
      obj.position.set(s.x, s.y + dy, s.z);
      obj.rotation.set(leanX, s.yaw, swayZ * 0.5, 'YXZ');
      obj.scale.setScalar(s.scale);
      obj.updateMatrix();
      obj.matrix.toArray(bodyMatrices, i * 16);
    }

    // 2. Write transforms per InstancedMesh
    // Legs stay grounded on seat (tiny lift when jumping for goals)
    if (meshes.legsSeated) {
      const im = meshes.legsSeated.mesh;
      for (let i = 0; i < count; i++) {
        const s = seats[i];
        obj.position.set(s.x, s.y + Math.max(0, fanDy[i]) * 0.35, s.z);
        obj.rotation.set(0, s.yaw, 0, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(i, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    for (const key of bucket.bodyKeys) {
      const { mesh, indices } = meshes[key];
      const arr = mesh.instanceMatrix.array;
      for (let k = 0; k < indices.length; k++) {
        const o = indices[k] * 16;
        arr.set(bodyMatrices.subarray(o, o + 16), k * 16);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Arms rotate around the shoulder axle pivot
    if (meshes.arms) {
      const im = meshes.arms.mesh;
      for (let i = 0; i < count; i++) {
        const s = seats[i];
        obj.position.set(s.x, s.y + fanDy[i] + armPivotY * s.scale, s.z);
        obj.rotation.set(fanArmRotX[i], s.yaw, 0, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(i, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    // Raised Wisla scarves sway gently overhead between hands
    if (meshes.raisedScarf) {
      const im = meshes.raisedScarf.mesh;
      const idxs = meshes.raisedScarf.indices;
      for (let k = 0; k < idxs.length; k++) {
        const i = idxs[k];
        const s = seats[i];
        obj.position.set(s.x, s.y + fanDy[i] + scarfPivotY * s.scale, s.z);
        obj.rotation.set(Math.sin(t * 3.1 + s.phase) * 0.1, s.yaw, fanSwayZ[i] * 1.4, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(k, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const d of this.disposables) {
      d?.dispose?.();
    }
    this.disposables.length = 0;
    this.buckets.length = 0;
    this.kit?.dispose();
    this.kit = null;
    this.mainGroup.parent?.remove(this.mainGroup);
    this.cutawayGroup.parent?.remove(this.cutawayGroup);
  }
}
