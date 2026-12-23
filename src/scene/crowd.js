// Stadium crowd: ~2k Wisła fans (~1.3k at low density, ~2.3k packed on strong cards) built from a low-poly
// version of the players' Klocuch figure (klocuchFan.js, procedural, no GLB), drawn with a handful of InstancedMeshes.
// Every fan gets a seeded random look: Wisła home / away / blue shirts, black hoodies (hood up or
// down), the odd jacket or ultras tee, jeans / dark trousers, players' faces & hairstyles, caps and
// beanies. Shirt prints and faces come from two small runtime canvas atlases; the cell is chosen per
// instance through an instanced `aCell` attribute (onBeforeCompile UV offset), hands are tinted with
// the instance skin colour through an instanced `aSkin` attribute. FanKit is shared with the intro
// gate walkers (introFans.js). Most of the Młyn ultras stand (walker legs, body lifted by kit.lift);
// the corner fans sit on the corner tiers' own seat bricks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATCH_CAMERA_SIDE } from './camera.js';
import { FAN_RIG, SCARF_HOLD, buildKlocuchFanParts, drawKlocuchFanFace } from './klocuchFan.js';
import { GPU_INFO, LOW_END, STRONG_MOBILE, ULTRA_GPU, supportsUltra2 } from './perfTier.js';
import { FlatFans } from './flatFans.js';
import { buildWheelchairs, onWheelDeck, wheelSeats } from './wheelchairs.js';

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
  fitText(ctx, 'SUPER', x + 128, y + 118, 200, `900 30px ${FONT}`, '#ffffff');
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
    fitText(ctx, 'SUPER', x + 128, y + 112, 200, `900 30px ${FONT}`, '#0B2A6B');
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
      fitText(ctx, 'SUPER', x + 128, y + 112, 200, `900 30px ${FONT}`, '#ffffff');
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

// cheering / shouting crowd faces (white skin, tinted per instance)
const CHEER_LOOKS = [
  { expr: 'cheer', browStyle: 'raised' },
  { expr: 'shout', browStyle: 'stern', browHex: '#3B2618' },
  { expr: 'grin', beard: 'stubble_very_light', beardHex: '#5a4030' },
  { expr: 'cheer', beard: 'short_beard', beardHex: '#3a2a1e' },
];

/** Face atlas: 1024 x 1024, 2 x 8 cells of 512 x 128, each [ -X side | front | +X side ] (Klocuch head). */
async function buildFaceAtlas(players) {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W * FACE_COLS;
  canvas.height = FACE_H * FACE_ROWS;
  const ctx = canvas.getContext('2d');
  const total = FACE_COLS * FACE_ROWS;
  let n = 0;
  const cellXY = (i) => [(i % FACE_COLS) * FACE_W, Math.floor(i / FACE_COLS) * FACE_H];
  // players' faces (brows, beards) on white skin
  for (let k = 0; k < players.length && n < total - 4; k++) {
    const [x, y] = cellXY(n++);
    drawKlocuchFanFace(ctx, x, y, FACE_W, FACE_H, players[k]);
  }
  // cheering / shouting fan faces fill the rest
  for (let v = 0; n < total; v++) {
    const [x, y] = cellXY(n++);
    drawKlocuchFanFace(ctx, x, y, FACE_W, FACE_H, CHEER_LOOKS[v % CHEER_LOOKS.length]);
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

// Młyn flags: 3 designs stacked in one canvas (cell v = FLAG_CELL_V), white strip at the bottom
// for the poles. Generic red-white-blue club colours, no crests.
const FLAG_W = 512;
const FLAG_H = 1024;
const FLAG_CELL = 336;
const FLAG_CELL_V = FLAG_CELL / FLAG_H;
const FLAG_POLE_V = 1016 / FLAG_H;

function buildFlagTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = FLAG_W;
  canvas.height = FLAG_H;
  const ctx = canvas.getContext('2d');
  const W = FLAG_W;
  const C = FLAG_CELL;
  // 0: red / white / blue stripes, white star on the red
  ctx.fillStyle = '#C8102E';
  ctx.fillRect(0, 0, W, C / 3);
  ctx.fillStyle = '#F1F3F6';
  ctx.fillRect(0, C / 3, W, C / 3);
  ctx.fillStyle = '#0A3FB0';
  ctx.fillRect(0, (2 * C) / 3, W, C - (2 * C) / 3);
  ctx.fillStyle = '#F1F3F6';
  starPath(ctx, 86, C / 6, 40);
  ctx.fill();
  // 1: blue field, big white star, red + white edge bands
  {
    const y = C;
    ctx.fillStyle = '#0A3FB0';
    ctx.fillRect(0, y, W, C);
    ctx.fillStyle = '#F1F3F6';
    ctx.fillRect(0, y + C - 62, W, 18);
    ctx.fillStyle = '#C8102E';
    ctx.fillRect(0, y + C - 44, W, 44);
    ctx.fillStyle = '#F1F3F6';
    starPath(ctx, W / 2, y + C * 0.42, 96);
    ctx.fill();
  }
  // 2: white field, red WISŁA, blue 1906 band
  {
    const y = 2 * C;
    ctx.fillStyle = '#F1F3F6';
    ctx.fillRect(0, y, W, C);
    ctx.fillStyle = '#0A3FB0';
    ctx.fillRect(0, y + C - 86, W, 86);
    fitText(ctx, 'WISŁA', W / 2, y + 116, 460, `900 132px ${FONT}`, '#C8102E');
    fitText(ctx, '1906', W / 2, y + C - 43, 300, `900 60px ${FONT}`, '#F1F3F6');
  }
  // pole strip
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, FLAG_H - 16, W, 16);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // v = 0 at the canvas top
  tex.anisotropy = 4;
  return tex;
}

/**
 * Flag on a pole in the bearer's local frame (+z forward, body base at y = 0): pole held in front
 * of the raised hands, cloth hanging from its top toward -x. aWave: 0 at the pole .. 1 at the
 * fly end, -1 on the pole.
 */
function createFlagGeometry() {
  const FW = 2.2;
  const FH = 1.45;
  const SEG = 12;
  const pos = [];
  const nrm = [];
  const uv = [];
  const col = [];
  const wave = [];
  const idx = [];
  const zc = 0.42;
  const top = 3.72;
  for (let j = 0; j <= 4; j++) {
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const v = j / 4;
      pos.push(-0.04 - u * FW, top - v * FH, zc);
      nrm.push(0, 0, 1);
      uv.push(u, v * FLAG_CELL_V);
      col.push(1, 1, 1);
      wave.push(u);
    }
  }
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i;
      idx.push(a, a + SEG + 1, a + 1, a + 1, a + SEG + 1, a + SEG + 2);
    }
  }
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  base.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  base.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  base.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  base.setAttribute('aWave', new THREE.Float32BufferAttribute(wave, 1));
  base.setIndex(idx);
  // pole (+ round knob on top)
  const pole = new THREE.CylinderGeometry(0.045, 0.045, 3.45, 6).translate(0, 0.42 + 3.45 / 2, zc);
  const knob = new THREE.SphereGeometry(0.1, 8, 6).translate(0, 3.9, zc);
  const parts = [base];
  for (const g of [pole, knob]) {
    const ng = g.toNonIndexed();
    const n = ng.attributes.position.count;
    ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(n * 2).fill(0).map((_, k) => (k % 2 ? FLAG_POLE_V : 0.5)), 2));
    ng.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(g === knob ? 0.85 : 0.42), 3));
    ng.setAttribute('aWave', new THREE.Float32BufferAttribute(new Array(n).fill(-1), 1));
    parts.push(ng);
    g.dispose();
  }
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  return merged;
}

function flagMaterial(map, timeUniform) {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWave;\nattribute float aFlagPhase;\nattribute float aFlagDesign;\nattribute float aFlagMirror;\nuniform float uFlagTime;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
  float flagW = max( aWave, 0.0 );
  float flagS = -position.x;
  float flagPh = uFlagTime * 5.2 + aFlagPhase - flagS * 2.3;
  float flagAmp = ( 0.12 + 0.16 * flagW ) * flagW;
  if ( aWave > -0.5 ) objectNormal = normalize( vec3( flagAmp * 2.3 * cos( flagPh ), 0.0, 1.0 ) );`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if ( aWave > -0.5 ) {
    transformed.z += flagAmp * sin( flagPh );
    transformed.y -= flagW * flagW * 0.16 * ( 0.7 + 0.3 * sin( flagPh * 0.5 ) );
  }`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
#ifdef USE_MAP
  if ( aWave > -0.5 && aFlagMirror < 0.0 ) vMapUv.x = 1.0 - vMapUv.x; // mirrored flags still read right
  if ( aWave > -0.5 ) vMapUv.y += aFlagDesign * ${f6(FLAG_CELL_V)};
#endif`
      );
    // WISŁA on the flag reads right whichever side faces the camera: the texture's own orientation on screen decides
    // (u should run to the right while v, top to bottom on the canvas, runs down: a positive determinant of the
    // screen gradients is the mirror image -> flip u). Covers the back of the cloth and the mirrored bearers alike.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
  vec2 flagUv = vMapUv;
  float flagDet = dFdx( flagUv.x ) * dFdy( flagUv.y ) - dFdy( flagUv.x ) * dFdx( flagUv.y );
  if ( flagDet > 0.0 ) flagUv.x = 1.0 - flagUv.x;
  diffuseColor *= texture2D( map, flagUv );
#endif`
    );
  };
  m.customProgramCacheKey = () => 'fanFlags2';
  return m;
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

export class FanKit {
  constructor() {
    this.parts = {}; // key -> { geometry, material, pivotY }
    this.farParts = {}; // key -> far-LOD geometry (same material / pivot as parts[key])
    this.hairKeys = [];
    this.faceCount = 16;
    this.lift = FAN_RIG.lift; // standing hips - seated hips (fan units)
    this.hipStandY = FAN_RIG.hipStandY;
    this.shoulderY = FAN_RIG.shoulderY;
    this.owned = [];
  }

  /** @returns {Promise<FanKit>} */
  static async load(gltfLoader, manifest) {
    // gltfLoader is unused since the fan figure is built in code (kept for the call signature)
    const kit = new FanKit();
    const rosterPath = manifest?.paths?.roster || `${import.meta.env.BASE_URL}assets/roster.json`;
    const roster = await fetch(rosterPath)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);

    // Shirt backs (names / numbers) + faces from the squad
    const named = Array.isArray(roster) ? roster.filter((p) => p?.surname && p?.num) : [];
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
    const withFaces = Array.isArray(roster) ? roster.filter((p) => p?.texKey && p?.skinHex) : [];
    const step = Math.max(1, Math.floor(withFaces.length / 12));
    for (let i = 0; i < withFaces.length && facePlayers.length < 12; i += step) facePlayers.push(withFaces[i]);

    const [torsoTex, face, scarfTex] = await Promise.all([
      buildTorsoAtlas(manifest, backs),
      buildFaceAtlas(facePlayers),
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
      if (key === 'beanie' || key === 'hat' || key === 'hoodDown') return mats.cloth;
      if (key.startsWith('hair') || key === 'cap') return mats.hair;
      return mats.body;
    };

    const built = buildKlocuchFanParts();
    kit.hairKeys = built.hairKeys;
    for (const [key, part] of Object.entries(built.parts)) {
      kit.owned.push(part.geometry);
      kit.parts[key] = { geometry: part.geometry, material: matFor(key), pivotY: part.pivotY };
    }
    // distant-fan LOD: same keys / pivots / UVs / materials, ~1/4 of the triangles
    for (const [key, part] of Object.entries(buildKlocuchFanParts({ far: true }).parts)) {
      kit.owned.push(part.geometry);
      kit.farParts[key] = part.geometry;
    }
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
      case 'hat':
        return look.headgear === 'hat'; // (1932: park1932.js createParkFanLook)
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
  makeMesh(key, looks, name, { far = false } = {}) {
    const part = this.parts[key];
    const n = looks.length;
    if (!part || n === 0) return null;
    const geometry = ((far && this.farParts[key]) || part.geometry).clone();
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
      hat: (l) => l.hatHex,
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
    this.farParts = {};
  }
}

// ---------------------------------------------------------------------------------------------
// Seat placement
// ---------------------------------------------------------------------------------------------

// Corner seats (NE / SE / SW; the NW corner is the Okrąglak): the round 1x1 seat bricks of the
// corner tiers, extracted from stadium-night.glb (03_Stands_Bowl_Blue) in folded |x|, |z|
// coordinates, one row per tier step [stud-top y, [x, z, x, z, ...]] ordered along the row
// (long-side run, 45° chamfer, end-side run). Every corner is a mirror of the SE one.
const CORNER_SEAT_ROWS = [
  [1.89, [32.45, 24.83, 34.02, 24.83, 35.6, 24.83]],
  [2.73, [32.58, 26.48, 34.41, 26.48, 36.23, 26.48, 37.87, 25.8]],
  [3.56, [32.45, 28.12, 34.01, 28.12, 35.56, 28.12, 37.12, 28.13, 38.52, 27.55, 39.66, 26.43]],
  [4.39, [32.54, 29.77, 34.29, 29.77, 36.04, 29.77, 37.79, 29.77, 39.24, 29.23, 40.31, 28.19, 41.38, 27.14]],
  [5.23, [32.64, 31.42, 34.58, 31.42, 36.51, 31.42, 38.45, 31.42, 40.16, 30.73, 41.54, 29.38, 42.92, 28.03, 43.63, 26.53]],
  [10.54, [32.56, 34.1, 34.36, 34.1, 36.16, 34.1, 37.96, 34.1, 39.76, 34.1, 41.27, 33.53, 42.4, 32.42, 43.53, 31.32, 44.66, 30.22, 45.78, 29.12, 46.37, 27.66, 46.37, 25.93, 46.37, 24.21]],
  [11.69, [32.48, 35.75, 34.1, 35.75, 35.73, 35.75, 37.35, 35.75, 38.98, 35.75, 40.6, 35.75, 42.12, 35.09, 43.44, 33.8, 44.75, 32.52, 46.06, 31.23, 47.38, 29.95, 48.06, 28.27, 48.06, 26.3, 48.05, 24.33]],
  [12.84, [32.54, 37.39, 34.29, 37.39, 36.05, 37.39, 37.8, 37.39, 39.55, 37.39, 41.3, 37.39, 42.85, 36.76, 44.1, 35.54, 45.35, 34.32, 46.6, 33.1, 47.85, 31.88, 49.1, 30.66, 49.74, 29.17, 49.74, 27.51, 49.74, 25.84, 49.74, 24.18]],
  [13.98, [32.61, 39.04, 34.48, 39.04, 36.36, 39.04, 38.24, 39.04, 40.12, 39.04, 41.99, 39.04, 43.58, 38.43, 44.79, 37.26, 45.99, 36.08, 47.2, 34.91, 48.4, 33.73, 49.6, 32.55, 50.81, 31.38, 51.43, 29.82, 51.43, 27.97, 51.43, 26.12, 51.43, 24.27]],
  [15.13, [32.53, 40.69, 34.24, 40.69, 35.96, 40.69, 37.68, 40.69, 39.4, 40.69, 41.12, 40.69, 42.83, 40.69, 44.33, 40.1, 45.49, 38.96, 46.66, 37.81, 47.83, 36.67, 49.0, 35.53, 50.17, 34.39, 51.34, 33.24, 52.51, 32.1, 53.12, 30.67, 53.12, 29.04, 53.12, 27.41, 53.12, 25.79, 53.12, 24.16]],
  [16.28, [32.58, 42.34, 34.41, 42.34, 36.23, 42.34, 38.06, 42.34, 39.89, 42.34, 41.71, 42.34, 43.54, 42.34, 45.14, 41.69, 46.43, 40.44, 47.71, 39.18, 49.0, 37.92, 50.28, 36.67, 51.57, 35.41, 52.86, 34.16, 54.14, 32.9, 54.8, 31.34, 54.8, 29.56, 54.8, 27.79, 54.8, 26.01, 54.8, 24.23]],
];

/**
 * Every seat brick of the 3 open corners (NE [+1,-1], SE [+1,+1], SW [-1,+1]), facing the pitch square to its row.
 * Upper tier (y > 8) on the match-camera side is cut together with the stadium cutaway. buried: inside the solid
 * back block of the chamfer, nobody can sit there. (Also the seat plan of miejsca.html: src/seats/seatMap.js.)
 */
export function cornerSeats() {
  const out = [];
  for (const { sx, sz } of [{ sx: 1, sz: -1 }, { sx: 1, sz: 1 }, { sx: -1, sz: 1 }]) {
    for (const [y, pts] of CORNER_SEAT_ROWS) {
      const n = pts.length / 2;
      for (let i = 0; i < n; i++) {
        // row tangent from the neighbouring seats; face along its normal toward the pitch
        const a = Math.max(0, i - 1);
        const b = Math.min(n - 1, i + 1);
        const tx = pts[b * 2] - pts[a * 2];
        const tz = pts[b * 2 + 1] - pts[a * 2 + 1];
        const len = Math.hypot(tx, tz) || 1;
        let nx = -tz / len;
        let nz = tx / len;
        if (nx + nz > 0) {
          nx = -nx;
          nz = -nz;
        }
        out.push({
          x: sx * pts[i * 2],
          y,
          z: sz * pts[i * 2 + 1],
          yaw: Math.atan2(sx * nx, sz * nz),
          upperSide: y > 8 ? sz : 0,
          buried: pts[i * 2] > 46.9 && pts[i * 2 + 1] > 32.9 && y < 16,
        });
      }
    }
  }
  return out;
}

/** Stand A, the 6th row of the upper tier: the white balcony in front of the lounges stands where its fans would sit. */
const inBalcony = (p) => p.z < -41.8 && p.y > 16 && p.y < 16.6 && Math.abs(p.x) < 31.2;

/** Corner D (SE, between the Młyn and stand E), upper tier, 2nd row, on stand E's side: a bald, clean-shaven fan in a red shirt. */
const BALD_FAN = Object.freeze({ x: 37.35, y: 11.69, z: 35.75 });
const onBaldFan = (p) => Math.abs(p.y - BALD_FAN.y) < 0.1 && Math.hypot(p.x - BALD_FAN.x, p.z - BALD_FAN.z) < 0.7;
const baldFan = (kit) => ({
  ...BALD_FAN,
  yaw: Math.PI,
  scale: 1.06,
  upperSide: 1,
  isUltra: false,
  standing: false,
  bald: true,
  phase: 2.2,
  bobSpeed: 2.6,
  jumpAmp: 0.5,
  look: {
    outfit: OUTFIT.HOME,
    torsoHex: 0xffffff,
    sleeveHex: OUTFIT_SLEEVE[OUTFIT.HOME],
    hoodHex: 0xffffff,
    hoodDown: false,
    legHex: 0x2a4a73,
    skinHex: 0xf8dcc0,
    face: kit.faceCount - CHEER_LOOKS.length, // (the cheering one: no beard)
    hairStyle: 0,
    hairHex: 0x3d281c,
    hatHex: 0xc8102e,
    headgear: 'none',
    hasNeckScarf: false,
    hasRaisedScarf: false,
  },
  hasRaisedScarf: false,
});

/**
 * Crowd density: 'high' (derby night, ~2k fans) or 'low' (~1.3k, phones / ?postfx=off|low); 'packed' on strong
 * desktop cards (the ones that get Ultra or Ultra 2.0): nearly every seat taken, fans standing on the stairways,
 * more 3D figures on the old grounds, and the livelier fans (LIVELY: each one their own temper, claps, chats to a
 * neighbour, gets up, follows the ball, reacts a moment late).
 * Phones with a flagship-class GPU (perfTier.js, STRONG_MOBILE) get the 'high' stands too.
 * URL ?crowd=low|high|packed overrides.
 */
export function detectCrowdDensity() {
  try {
    const q = new URLSearchParams(window.location.search);
    const c = q.get('crowd');
    if (c === 'low' || c === 'high' || c === 'packed') return c;
    const pf = q.get('postfx');
    if (pf === 'off' || pf === 'low') return 'low';
    if (LOW_END) return 'low';
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse && Math.min(window.screen.width, window.screen.height) < 820 && !STRONG_MOBILE) return 'low';
    if (!coarse && (ULTRA_GPU || supportsUltra2(GPU_INFO.renderer)) && !(pf && pf !== 'ultra' && pf !== 'ultra2')) return 'packed';
  } catch {
    // no window (tests): full crowd
  }
  return 'high';
}

// 'packed' stands: the share of the seats left empty (of the usual one), the share of the stairway places with a fan
// on their feet, and in the Młyn's standing rows a second ultra on this share of the gaps, MLYN_FRONT nearer the pitch
export const PACKED = Object.freeze({ EMPTY: 0.25, STAIRS: 0.55, STAIRS_MLYN: 0.8, MLYN_SECOND: 0.7, MLYN_FRONT: 0.62 });

const LOW_DENSITY_KEEP = 0.64;

export function generateSeatPlacements(lookRand, kit, { density = 'high' } = {}) {
  const rand = createRng(19062026);
  const seats = [];
  const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
  const keep = density === 'low' ? LOW_DENSITY_KEEP : 1;
  const packed = density === 'packed';
  // PEŁNE TRYBUNY: the seats the low density thins out get a flat fan (FlatFans) instead; their own rng, so
  // the 3D fans' places and looks are the same as before
  const fills = [];
  // every seat of the four straight stands, taken or not (Ultra 2.0 puts chairs there: standDepth.js)
  const places = [];
  const fillRand = createRng(13041906);
  const addFill = (x, y, z, yaw, { upperSide = 0, isUltra = false, standing = false, jitter = 1 } = {}) => {
    fills.push({
      x: x + (fillRand() - 0.5) * 0.14 * jitter,
      y,
      z: z + (fillRand() - 0.5) * 0.12 * jitter,
      yaw,
      scale: 0.95 + fillRand() * 0.1,
      upperSide,
      isUltra,
      standing,
      phase: fillRand() * Math.PI * 2,
      bobSpeed: 1.9 + fillRand() * 1.6,
      jumpAmp: 0.34 + fillRand() * 0.26,
      pick: fillRand(), // the look (FlatFans.bake)
    });
  };

  // upperSide: -1 = North upper tier (AU + NE upper corner), +1 = South upper tier (EU + SE/SW
  // upper corners), 0 = never cut. Fans on the match-camera side's upper tier are hidden in
  // Match mode together with the stadium cutaway.
  // standing: Młyn ultras on their feet (standing legs, body lifted by kit.lift).
  const addFan = (x, y, z, yaw, { upperSide = 0, isUltra = false, standing = false, jitter = 1 } = {}) => {
    // Micro-jitter so crowd feels organic like hand-placed LEGO minifigures
    const jx = (rand() - 0.5) * 0.14 * jitter;
    const jz = (rand() - 0.5) * 0.12 * jitter;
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
      standing,
      phase: lookRand() * Math.PI * 2,
      bobSpeed: 1.9 + lookRand() * 1.6,
      jumpAmp: 0.34 + lookRand() * 0.26,
      look,
      hasRaisedScarf: look.hasRaisedScarf,
    });
  };
  // One draw per candidate (always, so both densities share the same seeded sequence):
  // ~4% random empty seats, plus the low-density thinning. 0: empty seat, 1: a fan, 2: thinned out (a flat fan)
  const take = (empty) => {
    const r = rand();
    const lod = rand();
    return r < empty * (packed ? PACKED.EMPTY : 1) ? 0 : lod < keep ? 1 : 2;
  };
  // 'packed': fans on their feet in the stairways too
  const stairRand = createRng(16041906);
  const stairs = (x, y, z, yaw, share, opts) => {
    if (!packed || stairRand() >= share) return;
    addFan(x + (stairRand() - 0.5) * 0.5, y, z, yaw + (stairRand() - 0.5) * 0.5, { ...opts, standing: true, jitter: 0.6 });
  };

  // Long stands: 5 lower rows (AL / EL) + 6 upper rows (AU / EU) on the printed seat ramps,
  // stairways at x = 0, ±15.2; rows staggered by half a seat. The upper tier stops a bit short
  // of its end walls.
  const SEAT = 1.3;
  const longStand = (sz, { rows, z0, y0, dz, dy, upperSide, xMax = 30.9 }) => {
    for (let r = 0; r < rows; r++) {
      const z = sz * (z0 + r * dz);
      const y = y0 + r * dy;
      for (const sx of [-15.2, 0, 15.2]) stairs(sx, y, z, sz < 0 ? 0 : Math.PI, PACKED.STAIRS, { upperSide });
      for (let x = -xMax + (r % 2) * SEAT * 0.5; x <= xMax; x += SEAT) {
        if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue; // stairways
        places.push({ x, y, z, yaw: sz < 0 ? 0 : Math.PI, upperSide });
        const k = take(0.04);
        if (k === 2) addFill(x, y, z, sz < 0 ? 0 : Math.PI, { upperSide });
        if (k !== 1) continue;
        addFan(x, y, z, sz < 0 ? 0 : Math.PI, { upperSide });
      }
    }
  };
  longStand(-1, { rows: 5, z0: 25.15, y0: 1.28, dz: 1.715, dy: 0.835, upperSide: 0 }); // North lower (AL)
  longStand(-1, { rows: 6, z0: 34.05, y0: 9.95, dz: 1.716, dy: 1.274, upperSide: -1, xMax: 30.3 }); // North upper (AU)
  longStand(1, { rows: 5, z0: 25.15, y0: 1.28, dz: 1.715, dy: 0.835, upperSide: 0 }); // South lower (EL)
  longStand(1, { rows: 6, z0: 34.05, y0: 9.95, dz: 1.716, dy: 1.274, upperSide: 1, xMax: 30.3 }); // South upper (EU)

  // East Stand (C — Młyn / Ultras!): 11 rows packed tight, most of the first 9 rows on their feet
  for (let r = 0; r < 11; r++) {
    const x = 37.05 + r * 1.76;
    const y = 1.65 + r * 1.34;
    const step = 1.24;
    if (r <= 8) for (const sz of [-10.5, 10.5]) stairs(x, y, sz, -Math.PI / 2, PACKED.STAIRS_MLYN, { isUltra: true });
    for (let z = -22.35 + (r % 2) * step * 0.5; z <= 22.4; z += step) {
      if (r <= 1 && Math.abs(z) < 2.2) continue; // players tunnel arch!
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue; // stairways
      places.push({ x, y, z, yaw: -Math.PI / 2, upperSide: 0 });
      const k = take(0.025);
      if (k === 2) addFill(x, y, z, -Math.PI / 2, { isUltra: true, standing: r <= 8 && fillRand() < 0.72 });
      // 'packed': the standing rows crammed, a second ultra on the front of the step between two places
      const z2 = z + step * 0.5;
      if (r <= 8 && r > 0 && z2 <= 22.4 && Math.abs(Math.abs(z2) - 10.5) >= 0.82) {
        stairs(x - PACKED.MLYN_FRONT, y, z2, -Math.PI / 2, PACKED.MLYN_SECOND, { isUltra: true });
      }
      if (k !== 1) continue;
      addFan(x, y, z, -Math.PI / 2, { isUltra: true, standing: r <= 8 && rand() < 0.72 });
    }
  }

  // West Stand (G): 11 rows
  for (let r = 0; r < 11; r++) {
    const x = -37.05 - r * 1.76;
    const y = 1.63 + r * 1.315;
    for (const sz of [-10.5, 10.5]) stairs(x, y, sz, Math.PI / 2, PACKED.STAIRS);
    for (let z = -22.35 + (r % 2) * SEAT * 0.5; z <= 22.4; z += SEAT) {
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue;
      places.push({ x, y, z, yaw: Math.PI / 2, upperSide: 0 });
      const k = take(0.04);
      if (k === 2) addFill(x, y, z, Math.PI / 2);
      if (k !== 1) continue;
      addFan(x, y, z, Math.PI / 2);
    }
  }

  // 3 open corners (NE, SE, SW; NW hosts the Okrąglak!): one fan on every corner seat brick (cornerSeats)
  for (const c of cornerSeats()) {
    const k = take(0.04);
    if (!k || c.buried) continue;
    const where = [c.x, c.y, c.z, c.yaw, { upperSide: c.upperSide, jitter: 0.4 }];
    if (k === 2) addFill(...where);
    else addFan(...where);
  }

  // the deck for the fans in wheelchairs (stand E), the bald fan in corner D and the row that the balcony of stand A
  // is built over: their places taken out at the end,
  // so everybody else stays who and where they were
  const kept = (s) => !onWheelDeck(s) && !onBaldFan(s) && !inBalcony(s);
  const out = seats.filter(kept);
  out.push(...wheelSeats(OUTFIT, OUTFIT_SLEEVE, kit), baldFan(kit));
  out.fills = fills.filter(kept);
  out.places = places.filter((s) => !onWheelDeck(s) && !inBalcony(s));
  return out;
}

// Parts that ride on the (bobbing, leaning) upper body
const BODY_KEYS = ['torso', 'head', 'cap', 'beanie', 'hat', 'hoodUp', 'hoodDown', 'neckScarf'];
// Standing fans: walker hips (ride with the body) + legs (instead of the seated legs)
const STANDING_KEYS = ['hips', 'legL', 'legR'];

// The club anthem (pre-match intro): every stand gets up and holds a scarf overhead. The seated
// fans get standing legs and everyone without a raised scarf gets one for its duration (extra
// instanced parts that are empty, so not drawn, the rest of the match). The stands do not rise as
// one: each fan starts within STAGGER seconds and takes RISE to get up.
// MEKSYKAŃSKA FALA: once round the bowl at a real wave's pace (about 20 m/s at the stands: 0.52 rad/s), each fan up
// for about a second (SHARP: the width of the crest); it grows on its way in and dies away at the end (RAMP s) instead
// of popping up and vanishing in the middle of a stand. Every 34-50 s (flatFans.js shares SHARP in its shader).
export const WAVE = Object.freeze({ SEC: 13, SPEED: 0.52, SHARP: 6, RAMP: 1.6, EVERY_MIN: 34, EVERY_MAX: 50 });
const smooth01 = (x) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

// STADION, KTÓRY REAGUJE NA GRĘ (game/crowdPlay.js): how the fans show it. The common clap goes from CLAP_HZ claps a
// second to CLAP_FASTER more at the full swell, joined by up to CLAPPERS of them; RISERS get up for a man through on goal.
export const PLAY = Object.freeze({ CLAP_HZ: 1.5, CLAP_FASTER: 1.5, CLAPPERS: 0.6, RISERS: 0.78 });
/** How far fan h (0..1, his own keenness) at x is up: the stand behind that goal first, then round the ground (flatFans.js too). */
const riseAt = (play, x, h) => smooth01((play.rise * 1.5 - Math.abs(play.endX - x) * 0.01 - h * 0.33) / 0.35);

const ANTHEM = { STAGGER: 1.5, RISE: 0.55, SIT: 1.6, ARMS: SCARF_HOLD.ARM, SWAY: 0.07, SWAY_HZ: 1.45, SCARF_FROM: 0.45 };
const ANTHEM_TOTAL = ANTHEM.STAGGER + ANTHEM.RISE;
// [mesh key, kit part, who gets it]
const ANTHEM_PARTS = [
  ['anthemHips', 'hips', (s) => !s.standing && !s.wheel],
  ['anthemLegL', 'legL', (s) => !s.standing && !s.wheel],
  ['anthemLegR', 'legR', (s) => !s.standing && !s.wheel],
  ['anthemScarf', 'raisedScarf', (s) => !s.hasRaisedScarf],
];

const GOAL_SEC = 4.2; // the stands celebrating a goal

// LIVELY ('packed' stands): every fan their own temper (energy), rhythm and moments. A fan's time is cut into slots of
// SLOT_MIN..SLOT_MAX s; in a slot they may clap, chat to a neighbour (turned to them), pump a fist, get up for a moment
// (the seated ones) or put their hands on their head (the shares below), eased in and out over EASE s; otherwise as
// usual. They follow the ball (the upper body turns up to LOOK rad; the ball eased over LOOK_TAU s), get up for the
// wave, a near miss and a goal, each up to LAG_MAX s late.
export const LIVELY = Object.freeze({
  SLOT_MIN: 3.5,
  SLOT_MAX: 9,
  EASE: 0.45,
  LOOK: 0.55,
  LOOK_TAU: 0.7,
  LAG_MAX: 0.5,
  CLAP: 0.12,
  CHAT: 0.13,
  FIST: 0.07,
  RISE: 0.08,
  HEAD: 0.03,
});
// (cumulative: a slot's pick below CLAP claps, below CHAT chats, ...)
const MOMENT = (() => {
  const L = LIVELY;
  const chat = L.CLAP + L.CHAT;
  const fist = chat + L.FIST;
  const rise = fist + L.RISE;
  return { CLAP: L.CLAP, CHAT: chat, FIST: fist, RISE: rise, HEAD: rise + L.HEAD };
})();
const hash01 = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ---------------------------------------------------------------------------------------------
// Per-frame view culling + LOD (StadiumCrowd.prepareRender)
// ---------------------------------------------------------------------------------------------
// A fan gets the near (full) figure while it stands at least LOD_NEAR_PX tall in the drawing
// buffer, the far figure (klocuchFan far LOD) below that; fans outside the view frustum are not
// drawn at all. Visible fans are packed into the front of each part's near / far InstancedMesh
// (an empty one is hidden, so a part costs a second draw only while both LODs are on screen) and
// only the used instance range is uploaded.
const FAN_SCREEN_H = 1.7; // standing fan height (fan units, scale 1)
const LOD_NEAR_PX = 80;
const LOD_HYSTERESIS = 1.12;
/** up to this many near fans the stands count as "far away" (a strong card then moves them every second frame at 60 fps) */
const CALM_NEAR_FANS = 40;
// cull sphere around the seat: covers raised arms / scarves, goal jumps and the seated legs
const FAN_CULL_CY = 1.0;
const FAN_CULL_R = 2.0;

// The per-instance attributes (colour, cell, skin) only move when the set of visible fans or their
// LOD changes (the packing order follows vis[]): while it holds they are neither re-packed nor
// re-uploaded, only the matrices are (set per bucket in _updateBucketTransforms).
let packAttrs = true;

/** Copy fan `k` (part order) with matrix src[off..off+16] into the next free slot of its LOD mesh. */
function packInstance(e, k, lod, src, off) {
  const near = lod === 1;
  const j = near ? e.nNear++ : e.nFar++;
  const dst = (near ? e.near : e.far).instanceMatrix.array;
  const o = j * 16;
  for (let c = 0; c < 16; c++) dst[o + c] = src[off + c];
  if (!packAttrs) return;
  const attrs = e.attrs;
  for (let a = 0; a < attrs.length; a++) {
    const at = attrs[a];
    const n = at.size;
    const t = (near ? at.near : at.far).array;
    for (let c = 0; c < n; c++) t[j * n + c] = at.src[k * n + c];
  }
}

/**
 * out[o..o+15] = what Object3D.updateMatrix() gives for position (x, y, z), Euler (rx, yaw, rz)
 * in 'YXZ' order and uniform scale s, with the seat's yaw cosine / sine precomputed: the stands
 * build ~4k of these per update, without the Euler -> quaternion -> compose round trip.
 */
function composeFan(out, o, x, y, z, rx, cosYaw, sinYaw, rz, s) {
  const a = rx === 0 ? 1 : Math.cos(rx);
  const b = rx === 0 ? 0 : Math.sin(rx);
  const e = rz === 0 ? 1 : Math.cos(rz);
  const f = rz === 0 ? 0 : Math.sin(rz);
  const ce = cosYaw * e;
  const cf = cosYaw * f;
  const de = sinYaw * e;
  const df = sinYaw * f;
  out[o] = (ce + df * b) * s;
  out[o + 1] = a * f * s;
  out[o + 2] = (cf * b - de) * s;
  out[o + 3] = 0;
  out[o + 4] = (de * b - cf) * s;
  out[o + 5] = a * e * s;
  out[o + 6] = (df + ce * b) * s;
  out[o + 7] = 0;
  out[o + 8] = a * sinYaw * s;
  out[o + 9] = -b * s;
  out[o + 10] = a * cosYaw * s;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/**
 * out = a part held by the body `m` (composeFan): turned by rx about the shoulder axle (pivotY up the body),
 * scaled sx / sy along its own axes.
 */
function composeHeld(out, m, pivotY, rx, sx, sy) {
  const c = Math.cos(rx);
  const s = Math.sin(rx);
  for (let i = 0; i < 3; i++) {
    const y = m[4 + i];
    const z = m[8 + i];
    out[12 + i] = m[12 + i] + y * pivotY;
    out[i] = m[i] * sx;
    out[4 + i] = (y * c + z * s) * sy;
    out[8 + i] = z * c - y * s;
  }
  out[3] = out[7] = out[11] = 0;
  out[15] = 1;
}

function flagRange(attr, n) {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, n * attr.itemSize);
  attr.needsUpdate = true;
}

/** Instance counts + upload ranges of both LOD meshes after packing. */
function commitPacked(e) {
  for (let lod = 1; lod <= 2; lod++) {
    const near = lod === 1;
    const im = near ? e.near : e.far;
    const n = near ? e.nNear : e.nFar;
    im.count = n;
    im.visible = n > 0;
    if (!n) continue;
    flagRange(im.instanceMatrix, n);
    if (packAttrs) for (const at of e.attrs) flagRange(near ? at.near : at.far, n);
  }
}

export class StadiumCrowd {
  // (for FlatFans: its bake set uses the same looks and the anthem pose)
  static createLook = createFanLook;
  static ANTHEM_TOTAL = ANTHEM_TOTAL;

  /**
   * @param {{ cutawaySide?: number, density?: 'high' | 'low', seats?: Function, createLook?: Function }} [opts]
   *   cutawaySide: long side (-1 North, +1 South) whose upper tier hides in Match mode; density: see
   *   detectCrowdDensity(); seats / createLook: another ground's places and looks (oldReymonta.js: seats(kit,
   *   { density }) returns the seats with their looks and seats.fills, as generateSeatPlacements; createLook
   *   is what its flat fans are baked from), built with initWithKit() on a FanKit shared with the main crowd
   */
  constructor({ cutawaySide = MATCH_CAMERA_SIDE, density = detectCrowdDensity(), seats = null, createLook = null } = {}) {
    this.cutawaySide = cutawaySide < 0 ? -1 : 1;
    this.density = density === 'low' ? 'low' : density === 'packed' ? 'packed' : 'high';
    /** LIVELY: every fan their own temper and moments (the 'packed' stands, strong cards) */
    this.lively = this.density === 'packed';
    /** world.js: the ball ({ x, z }) the lively fans follow, null: none */
    this.watch = null;
    // STADION, KTÓRY REAGUJE NA GRĘ (game/crowdPlay.js): the moods this frame, each 0..1
    this.play = { rise: 0, endX: 0, hush: 0, whistle: 0, swell: 0 };
    this._clapPh = 0; // the stands' common clap (its beat quickens with `swell`)
    this._look = { x: 0, z: 0, w: 0 };
    this._excTotal = 0;
    this.seatsFn = seats;
    this.createLook = createLook || createFanLook;
    this.sharedKit = false; // (initWithKit: the kit is the main crowd's, not disposed here)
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
    // Twierdza Reymonta, rival goal: the stands go still (triggerSilence)
    this.gloomTimer = 0;
    this.gloomTotal = 1;
    this.gloomReturn = 1;
    this._flagPivot = new THREE.Matrix4();
    this._flagTilt = new THREE.Matrix4();
    this._flagUnpivot = new THREE.Matrix4();
    this.nextWaveIn = 11.0;
    this.waveTimer = 0;
    this.anthemMode = false;
    this.anthemT = 0; // 0 = seated as usual .. ANTHEM_TOTAL = every stand on its feet
    this.matchCutawayActive = false;
    this.empty = false; // TRENING: every stand empty (setEmpty)

    this._shoulderPivotY = 0.827;
    this._scarfPivotY = 0.827;

    // Młyn flags (main bucket)
    this.flags = null;
    this._flagTime = { value: 0 };

    // Reusable scratch transform objects (zero per-frame GC churn!)
    this._tmpObj = new THREE.Object3D();
    this._fanMatrix = new Float64Array(16);
    this._heldMatrix = new Float64Array(16); // (the body a held scarf hangs on)
    this._cullMatrix = new THREE.Matrix4();
    this._frustum = new THREE.Frustum();
    this._camLocal = new THREE.Vector3();

    // phones / weak GPUs: the fans' bobbing is sampled at <= ~45 Hz (see prepareRender)
    this.throttle = LOW_END;
    this.throttleHz = 45; // (world.js lowers it on the last automatic graphics step)
    this._lastPrepMs = -1;
    this._lastCamWorld = new THREE.Matrix4();
    this._lastCamProj = new THREE.Matrix4();
    /** strong cards: the same saving while every fan on screen is a small one (the match cameras) */
    this.calmHz = 45;
    this._nearFans = 0;
    /** did the last prepareRender() move the fans (world.js draws the pitch mirror on the other frames) */
    this.moved = false;
  }

  async init(parentGroup, gltfLoader, manifest) {
    parentGroup.add(this.mainGroup);
    parentGroup.add(this.cutawayGroup);

    this._build(await FanKit.load(gltfLoader, manifest));
  }

  /** Another ground's crowd (the seats / createLook options) on the main crowd's FanKit, built at once. */
  initWithKit(parentGroup, kit) {
    parentGroup.add(this.mainGroup);
    parentGroup.add(this.cutawayGroup);
    this.sharedKit = true;
    this._build(kit);
  }

  _build(kit) {
    this.kit = kit;
    this._shoulderPivotY = this.kit.shoulderY;
    this._scarfPivotY = this.kit.parts.raisedScarf?.pivotY || this.kit.shoulderY;

    const seats = this.seatsFn
      ? this.seatsFn(this.kit, { density: this.density })
      : generateSeatPlacements(createRng(1906), this.kit, { density: this.density });
    this.places = seats.places || [];
    // PEŁNE TRYBUNY: the thinned-out seats get flat fans (baked by bakeFlatFans once the renderer is there)
    this.flatFans = seats.fills?.length ? new FlatFans(this, seats.fills) : null;
    // Upper body base: standing fans carry the seated-pose torso on the walker legs
    for (const s of seats) {
      s.anthemDelay = (s.phase / (Math.PI * 2)) * ANTHEM.STAGGER;
      s.bodyY = s.y + (s.standing ? this.kit.lift * s.scale : 0);
      s.cosYaw = Math.cos(s.yaw);
      s.sinYaw = Math.sin(s.yaw);
    }
    if (this.lively) {
      const lr = createRng(20121906);
      for (const s of seats) {
        s.energy = 0.45 + lr() + (s.isUltra ? 0.25 : 0); // the size of their bob and sway
        s.armHz = 1.5 + lr() * 1.5;
        s.swayHz = 1.8 + lr() * 2;
        s.hopHz = 8.2 + lr() * 3;
        s.lag = lr() * LIVELY.LAG_MAX;
        s.attn = 0.35 + lr() * 0.65; // how closely they follow the ball
        s.slotLen = LIVELY.SLOT_MIN + lr() * (LIVELY.SLOT_MAX - LIVELY.SLOT_MIN);
        s.slotOff = lr() * 100;
        s.seed = lr() * 1000;
        s.nbr = lr() < 0.5 ? -1 : 1; // the neighbour they chat to
        s.waveLag = (lr() - 0.5) * 0.12;
        s.waveJoin = lr() < 0.12 ? 0.3 : 1;
        s.calm = lr() < 0.18;
      }
    }
    const mainSeats = [];
    const cutawaySeats = [];
    for (const s of seats) {
      if (s.upperSide === this.cutawaySide) cutawaySeats.push(s);
      else mainSeats.push(s);
    }

    this.mainSeats = mainSeats; // (the fans the match cameras see: the light show's camera flashes)
    this.buckets.push(this._buildBucket(mainSeats, this.mainGroup));
    this.buckets.push(this._buildBucket(cutawaySeats, this.cutawayGroup));
    this._buildFlags(this.buckets[0]);
    const chairs = buildWheelchairs(mainSeats);
    if (chairs) {
      this.mainGroup.add(chairs);
      this.disposables.push(chairs.geometry, chairs.material);
    }

    this.setMatchCutaway(this.matchCutawayActive);
    // every fan near LOD until the first prepareRender() with a camera
    for (const bucket of this.buckets) this._updateBucketTransforms(bucket, 0);
  }

  /** Flags held overhead by standing ultras spread over the Młyn (East stand). */
  _buildFlags(bucket) {
    const { seats } = bucket;
    // [row, z] targets (rows 1..7 of the 11-row Młyn), nearest free standing ultra takes the flag
    const targets = [
      [1, -19.0], [3, -14.2], [1, -5.6], [5, -17.6], [3, 4.6], [5, -1.0],
      [1, 8.2], [7, 6.2], [3, 16.2], [5, 12.6], [1, 19.6], [7, -8.6], [7, 18.4],
    ];
    const holders = [];
    for (const [r, z] of targets) {
      const x = 37.05 + r * 1.76;
      let best = -1;
      let bestD = 1.6;
      for (let i = 0; i < seats.length; i++) {
        const st = seats[i];
        if (!st.isUltra || !st.standing || st.hasRaisedScarf || st.flagHolder) continue;
        const d = Math.hypot(st.x - x, st.z - z);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) {
        seats[best].flagHolder = true;
        holders.push(best);
      }
    }
    if (!holders.length) return;
    const tex = buildFlagTexture();
    const geometry = createFlagGeometry();
    const material = flagMaterial(tex, this._flagTime);
    const n = holders.length;
    const phase = new Float32Array(n);
    const design = new Float32Array(n);
    const mirror = holders.map((_, k) => (k % 2 ? -1 : 1));
    for (let k = 0; k < n; k++) {
      phase[k] = seats[holders[k]].phase * 3.7;
      design[k] = k % 3;
    }
    geometry.setAttribute('aFlagPhase', new THREE.InstancedBufferAttribute(phase, 1));
    geometry.setAttribute('aFlagDesign', new THREE.InstancedBufferAttribute(design, 1));
    geometry.setAttribute('aFlagMirror', new THREE.InstancedBufferAttribute(new Float32Array(mirror), 1));
    const im = new THREE.InstancedMesh(geometry, material, n);
    im.name = 'StadiumCrowdMain_flags';
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bucket.group.add(im);
    this.disposables.push(im, geometry, material, tex);
    // registered as a kit part so the stadium applies the stand grade to it like the fans
    this.kit.parts.flag = { geometry, material, pivotY: 0 };
    this.flags = { mesh: im, holders, mirror };
    bucket.flags = this.flags;
  }

  _buildBucket(seats, targetGroup) {
    const kit = this.kit;
    const count = seats.length;
    const meshes = {};
    const keys = ['legsSeated', ...STANDING_KEYS, 'torso', 'arms', 'head', ...kit.hairKeys, ...BODY_KEYS.slice(2), 'raisedScarf'];
    const addPart = (meshKey, key, indices) => {
      const looks = indices.map((i) => seats[i].look);
      const near = kit.makeMesh(key, looks, `${targetGroup.name}_${meshKey}`);
      if (!near) return;
      const far = kit.makeMesh(key, looks, `${targetGroup.name}_${meshKey}_far`, { far: true });
      targetGroup.add(near, far);
      this.disposables.push(near, near.geometry, far, far.geometry);
      // Per-frame packing (see _updateBucketTransforms): each visible fan goes into the near or the
      // far mesh at the next free slot, so the per-instance attributes are copied from these
      // part-order source arrays along with the matrix.
      const attrs = [];
      if (near.instanceColor) attrs.push({ src: near.instanceColor.array.slice(), size: 3, near: near.instanceColor, far: far.instanceColor });
      for (const a of ['aCell', 'aSkin']) {
        const na = near.geometry.getAttribute(a);
        if (na) attrs.push({ src: na.array.slice(), size: na.itemSize, near: na, far: far.geometry.getAttribute(a) });
      }
      meshes[meshKey] = { near, far, indices, attrs, nNear: 0, nFar: 0 };
    };
    for (const key of keys) {
      const indices = [];
      for (let i = 0; i < count; i++) {
        const s = seats[i];
        if (key === 'legsSeated' ? s.standing : STANDING_KEYS.includes(key) && !s.standing) continue;
        if (kit.hasPart(s.look, key)) indices.push(i);
      }
      addPart(key, key, indices);
    }
    // the anthem's extra parts (see ANTHEM)
    for (const [meshKey, key, who] of ANTHEM_PARTS) {
      const indices = [];
      for (let i = 0; i < count; i++) if (who(seats[i])) indices.push(i);
      addPart(meshKey, key, indices);
    }
    const bodyKeys = [...BODY_KEYS, 'hips', ...kit.hairKeys].filter((k) => meshes[k]);

    return {
      group: targetGroup,
      seats,
      count,
      meshes,
      bodyKeys,
      // per fan: 0 = outside the view, 1 = near LOD, 2 = far LOD (set in prepareRender)
      vis: new Uint8Array(count).fill(1),
      layoutDirty: true, // vis[] changed since the last packing: per-instance attributes re-packed
      // Per-fan computed animation buffers to map into subset InstancedMeshes effortlessly
      fanDy: new Float32Array(count),
      fanArmRotX: new Float32Array(count),
      fanLeanX: new Float32Array(count),
      fanSwayZ: new Float32Array(count),
      fanHold: new Float32Array(count), // 0 .. 1 = a scarf held up (SCARF_HOLD)
      fanAnthem: new Float32Array(count), // 0 = as usual .. 1 = on their feet, scarf overhead
      fanLift: new Float32Array(count), // a seated fan's body on the way up
      fanStand: new Float32Array(count), // 0 = seated .. 1 = on their feet (the anthem, or LIVELY moments)
      fanUp: new Uint8Array(count), // drawn with the standing legs (fanStand > 0) at the last packing
      fanCos: new Float32Array(count).fill(1), // the upper body's yaw (LIVELY: turned to the ball / a neighbour)
      fanSin: new Float32Array(count),
      bodyMatrices: new Float32Array(count * 16),
    };
  }

  /**
   * PEŁNE TRYBUNY (flatFans.js): bakes the flat fans' pictures and puts them on the thinned-out seats.
   * world.js calls it once after the stadium is built (low density only; a no-op otherwise).
   */
  bakeFlatFans(renderer) {
    const ff = this.flatFans;
    if (!ff) return 0;
    let off = false;
    try {
      off = new URLSearchParams(window.location.search).get('flatfans') === 'off'; // (A / B: the thinned stands)
    } catch {
      /* no location */
    }
    if (off) {
      this.flatFans = null;
      return 0;
    }
    if (!ff.bake(renderer)) {
      ff.dispose();
      this.flatFans = null;
      return 0;
    }
    ff.build();
    return ff.count;
  }

  setMatchCutaway(enabled) {
    this.matchCutawayActive = Boolean(enabled);
    this.cutawayGroup.visible = !this.matchCutawayActive && !this.empty;
  }

  /**
   * Whoever `test(seat)` is true for is gone (somebody else's figure in their place, a free view for a camera).
   * @returns {() => void} brings them back
   */
  hide(test) {
    const gone = [];
    for (const bucket of this.buckets) {
      for (const s of bucket.seats) {
        if (!s.scale || !test(s)) continue;
        gone.push([s, s.scale, bucket]);
        s.scale = 0;
        bucket.layoutDirty = true;
      }
    }
    const flat = this.flatFans?.hide(test);
    this._lastPrepMs = -1;
    return () => {
      for (const [s, scale, bucket] of gone) {
        s.scale = scale;
        bucket.layoutDirty = true;
      }
      flat?.();
      this._lastPrepMs = -1;
    };
  }

  /** TRENING: an empty stadium — no fans (nor the Młyn's flags) in any stand; false brings them back. */
  setEmpty(empty) {
    this.empty = Boolean(empty);
    this.mainGroup.visible = !this.empty;
    this.setMatchCutaway(this.matchCutawayActive);
  }

  triggerGoal() {
    this.celebrationTimer = GOAL_SEC;
    this.excitementTimer = 0;
    this.gloomTimer = 0;
  }

  /**
   * Twierdza Reymonta, the visitors score: nobody celebrates. Fans freeze with arms down or hands on
   * their heads, flags and raised scarves come down; after totalSec - returnSec they pick it up again
   * (blended back over returnSec, with the doping, rivalGoalSilence.js).
   */
  triggerSilence(totalSec = 8, returnSec = 2.5) {
    this.celebrationTimer = 0;
    this.excitementTimer = 0;
    this.waveTimer = 0;
    this.gloomTotal = Math.max(0.1, totalSec);
    this.gloomReturn = Math.min(Math.max(0.1, returnSec), this.gloomTotal);
    this.gloomTimer = this.gloomTotal;
  }

  /** 0..1 blend of the silent pose (eased in over 0.7 s, out over the return). */
  _gloomWeight() {
    if (!(this.gloomTimer > 0)) return 0;
    const into = this.gloomTotal - this.gloomTimer;
    const w = Math.min(1, into / 0.7, this.gloomTimer / this.gloomReturn);
    return w * w * (3 - 2 * w);
  }

  triggerExcitement(level = 0.85) {
    // a near miss during the silence after a rival goal does not lift the stands
    if (this.gloomTimer > this.gloomReturn) return;
    const next = 1.55 * Math.min(1.2, level);
    if (!(this.excitementTimer > 0)) this._excTotal = next; // (a new roar; a stronger one on top keeps its start)
    else this._excTotal += Math.max(0, next - this.excitementTimer);
    this.excitementTimer = Math.max(this.excitementTimer, next);
  }

  /** The stands living with the play (game/crowdPlay.js): copied, the caller keeps its object. */
  setPlay(play) {
    const p = this.play;
    p.rise = play?.rise || 0;
    p.endX = play?.endX || 0;
    p.hush = play?.hush || 0;
    p.whistle = play?.whistle || 0;
    p.swell = play?.swell || 0;
  }

  /**
   * Pre-match anthem (intro): every stand rises and holds a scarf stretched overhead, swaying slowly
   * with the song; no wave, no ultras bouncing. Off: they sit back down ({ instant }: at once, for
   * the cut to the match under black).
   */
  setAnthemMode(enabled, { instant = false } = {}) {
    this.anthemMode = Boolean(enabled);
    if (this.anthemMode) this.waveTimer = 0;
    if (instant) {
      this.anthemT = this.anthemMode ? ANTHEM_TOTAL : 0;
      for (const bucket of this.buckets) bucket.layoutDirty = true;
    }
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
    if (this.gloomTimer > 0) {
      this.gloomTimer = Math.max(0, this.gloomTimer - step);
    }
    if (this.lively) {
      // the ball the fans follow, eased (heads do not snap to every pass)
      const w = this.watch;
      const k = 1 - Math.exp(-step / LIVELY.LOOK_TAU);
      const on = w && Number.isFinite(w.x) && Number.isFinite(w.z);
      if (on) {
        if (this._look.w < 0.01) {
          this._look.x = w.x;
          this._look.z = w.z;
        }
        this._look.x += (w.x - this._look.x) * k;
        this._look.z += (w.z - this._look.z) * k;
      }
      this._look.w += ((on ? 1 : 0) - this._look.w) * k;
    }

    this._clapPh = (this._clapPh + step * Math.PI * (PLAY.CLAP_HZ + PLAY.CLAP_FASTER * this.play.swell)) % (Math.PI * 2);

    // the stands getting up for the anthem / sitting back down (which fans are drawn standing
    // changes on the way: the instance attributes are re-packed)
    const anthemTarget = this.anthemMode ? ANTHEM_TOTAL : 0;
    if (this.anthemT !== anthemTarget) {
      this.anthemT = this.anthemMode ? Math.min(anthemTarget, this.anthemT + step) : Math.max(0, this.anthemT - step * ANTHEM.SIT);
      for (const bucket of this.buckets) bucket.layoutDirty = true;
    }

    // Periodic Mexican stadium wave every ~22s
    const busy = this.play.rise > 0.1 || this.play.hush > 0.1 || this.play.whistle > 0.1; // (nobody starts a wave then)
    if (this.celebrationTimer <= 0 && this.gloomTimer <= 0 && !this.anthemMode) {
      if (this.waveTimer > 0) {
        this.waveTimer = Math.max(0, this.waveTimer - step);
      } else {
        this.nextWaveIn -= step;
        if (this.nextWaveIn <= 0 && !busy) {
          this.waveTimer = WAVE.SEC;
          this.nextWaveIn = WAVE.EVERY_MIN + Math.random() * (WAVE.EVERY_MAX - WAVE.EVERY_MIN);
        }
      }
    }

    if (this.flatFans) {
      const goal = this.celebrationTimer > 0 ? Math.min(1, this.celebrationTimer / 0.8) : 0;
      this.flatFans.update({
        t: this.elapsed,
        goal,
        excite: !goal && this.excitementTimer > 0 ? Math.min(1, this.excitementTimer / 0.6) : 0,
        gloom: this._gloomWeight(),
        waveHead: !goal && this.waveTimer > 0 ? this._waveHead() : -100,
        waveAmp: this._waveAmp(),
        anthemT: this.anthemT,
        play: this.play,
        clapPh: this._clapPh,
      });
    }

    const flagRate = this.celebrationTimer > 0 ? 1.9 : this.excitementTimer > 0 ? 1.4 : 1;
    this._flagTime.value += step * flagRate * (1 - 0.9 * this._gloomWeight()); // lowered flags hang still
    // instance data is written in prepareRender(), once the frame's camera is known
  }

  /**
   * Once per rendered frame, after the camera moved: drops fans outside the view, gives each
   * visible fan the near or the far LOD by its on-screen height, and writes the instance data.
   * @param {THREE.Camera | null} camera null: every fan, near LOD
   * @param {number} viewHeightPx drawing-buffer height the LOD threshold is measured against
   */
  prepareRender(camera, viewHeightPx = 1080) {
    if (this.flatFans && camera) this.flatFans.setCamera(camera, this.mainGroup);
    this.moved = false;
    if ((this.throttle || this._nearFans <= CALM_NEAR_FANS) && this._reuseLastFrame(camera)) return;
    this.moved = true;
    this._nearFans = 0;
    this.phones?.begin();
    for (const bucket of this.buckets) {
      if (!bucket.group.visible) continue;
      this._classifyFans(bucket, camera, viewHeightPx);
      this._updateBucketTransforms(bucket, this.elapsed);
    }
    this.phones?.end();
  }

  /**
   * Low tier, and a strong one while the fans are small on screen: a frame that comes < 1/45 s (1 / throttleHz) after the last crowd update keeps its instance
   * data (at 60 fps the stands animate at 30 Hz; the camera still moves every frame, the fans' small bob
   * does not need it). Never across a camera cut, a fast whip or a zoom: the view culling stays
   * that of the frame it is drawn in (the cull spheres' margin covers a slow pan's one frame).
   */
  _reuseLastFrame(camera) {
    const now = performance.now();
    if (!camera?.isPerspectiveCamera || this._lastPrepMs < 0 || now - this._lastPrepMs >= 1000 / (this.throttle ? this.throttleHz : this.calmHz)) {
      this._markPrepared(camera, now);
      return false;
    }
    const a = this._lastCamWorld.elements;
    const b = camera.matrixWorld.elements;
    // moved > 0.25 units, or turned > ~1.5 deg (column dot products of the rotation part)
    const dx = a[12] - b[12];
    const dy = a[13] - b[13];
    const dz = a[14] - b[14];
    const turn = Math.min(
      a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      a[4] * b[4] + a[5] * b[5] + a[6] * b[6],
      a[8] * b[8] + a[9] * b[9] + a[10] * b[10]
    );
    // (the live camera breathes: its zoom changes a hair every frame, only a real zoom or a resize counts)
    const p = this._lastCamProj.elements;
    const q = camera.projectionMatrix.elements;
    const zoom = Math.abs(q[5] / p[5] - 1) + Math.abs(q[0] / p[0] - 1) + Math.abs(q[8] - p[8]) + Math.abs(q[9] - p[9]);
    if (dx * dx + dy * dy + dz * dz > 0.0625 || turn < 0.99966 || !(zoom < 0.02)) {
      this._markPrepared(camera, now);
      return false;
    }
    return true;
  }

  _markPrepared(camera, now) {
    this._lastPrepMs = now;
    if (camera?.isPerspectiveCamera) {
      this._lastCamWorld.copy(camera.matrixWorld);
      this._lastCamProj.copy(camera.projectionMatrix);
    }
  }

  _classifyFans(bucket, camera, viewH) {
    const { vis, seats, count } = bucket;
    if (!camera?.isPerspectiveCamera) {
      for (let i = 0; i < count && !bucket.layoutDirty; i++) if (vis[i] !== 1) bucket.layoutDirty = true;
      vis.fill(1);
      return;
    }
    const g = bucket.group;
    g.updateWorldMatrix(true, false);
    // frustum + camera position in the crowd group's space (seat coordinates)
    const m = this._cullMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(g.matrixWorld);
    const planes = this._frustum.setFromProjectionMatrix(m).planes;
    const cam = g.worldToLocal(this._camLocal.setFromMatrixPosition(camera.matrixWorld));
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) / (camera.zoom || 1);
    // distance at which a scale-1 fan stands LOD_NEAR_PX tall on screen
    const nearDist = (FAN_SCREEN_H * Math.max(1, viewH)) / (2 * tanHalf * LOD_NEAR_PX);
    for (let i = 0; i < count; i++) {
      const s = seats[i];
      const cy = s.bodyY + FAN_CULL_CY * s.scale;
      const r = FAN_CULL_R * s.scale;
      let inside = true;
      for (let p = 0; p < 6; p++) {
        const pl = planes[p];
        if (pl.normal.x * s.x + pl.normal.y * cy + pl.normal.z * s.z + pl.constant < -r) {
          inside = false;
          break;
        }
      }
      if (!inside) {
        if (vis[i] !== 0) {
          vis[i] = 0;
          bucket.layoutDirty = true;
        }
        continue;
      }
      const dx = s.x - cam.x;
      const dy = cy - cam.y;
      const dz = s.z - cam.z;
      // a near fan stays near a bit longer (no LOD flicker at the threshold)
      const lim = nearDist * s.scale * (vis[i] === 1 ? LOD_HYSTERESIS : 1);
      const v = dx * dx + dy * dy + dz * dz < lim * lim ? 1 : 2;
      if (v === 1) this._nearFans++;
      if (v !== vis[i]) {
        vis[i] = v;
        bucket.layoutDirty = true;
      }
    }
  }

  /** The wave's crest now (radians round the bowl; StadiumCrowd.update / flatFans.js measure from it minus PI). */
  _waveHead() {
    return (WAVE.SEC - this.waveTimer) * WAVE.SPEED;
  }

  /** The wave's strength 0..1: it grows over its first RAMP seconds and dies away over its last. */
  _waveAmp() {
    if (this.waveTimer <= 0) return 0;
    const p = this.play;
    return smooth01((WAVE.SEC - this.waveTimer) / WAVE.RAMP) * smooth01(this.waveTimer / WAVE.RAMP) * (1 - Math.min(1, p.rise + p.hush));
  }

  _updateBucketTransforms(bucket, t) {
    const { seats, count, meshes, vis, fanDy, fanArmRotX, fanLeanX, fanSwayZ, fanAnthem, fanHold, fanLift, bodyMatrices } = bucket;
    const anthemT = this.anthemT;
    const liftBase = this.kit.lift;
    const isGoal = this.celebrationTimer > 0;
    const isExcited = !isGoal && this.excitementTimer > 0;
    const isWave = !isGoal && this.waveTimer > 0;

    packAttrs = bucket.layoutDirty !== false;
    bucket.layoutDirty = false;
    const goalFade = isGoal ? Math.min(1, this.celebrationTimer / 0.8) : 0;
    const excFade = isExcited ? Math.min(1, this.excitementTimer / 0.6) : 0;
    const waveAngleHead = isWave ? this._waveHead() : 0;
    const waveAmp = isWave ? this._waveAmp() : 0;
    const gW = this._gloomWeight();
    const play = this.play;
    const playOn = play.rise > 0 || play.hush > 0 || play.whistle > 0 || play.swell > 0.05;

    const obj = this._tmpObj;
    const armPivotY = this._shoulderPivotY;
    const scarfPivotY = this._scarfPivotY;

    // 1. Compute animation parameters per fan once
    const lively = this.lively;
    const look = this._look;
    const goalAge = GOAL_SEC - this.celebrationTimer;
    const excAge = this._excTotal - this.excitementTimer;
    const { fanStand, fanUp, fanCos, fanSin } = bucket;
    let anyStand = false;
    for (let i = 0; i < count; i++) {
      const s = seats[i];
      // off screen: no pose (it is worked out from the clock alone, so it is right again the frame he is back);
      // the flags' bearers keep theirs, the flags are not culled
      if (!vis[i] && !s.flagHolder) continue;
      const en = lively ? s.energy : 1;
      let dy = Math.sin(t * s.bobSpeed + s.phase) * (s.isUltra ? 0.036 : 0.018) * en;
      let armRotX = -0.1 + Math.sin(t * (lively ? s.armHz : 2.2) + s.phase) * 0.06 * en;
      let leanX = Math.sin(t * s.bobSpeed + s.phase) * 0.03 * en;
      let swayZ = Math.sin(t * (lively ? s.swayHz : 2.8) + s.phase) * 0.04 * en;
      let yawOff = 0; // LIVELY: the upper body turned (to the ball, to a neighbour)
      let rise = 0; // LIVELY: a seated fan on their feet (0..1)

      let aw = 0;
      if (anthemT > 0) {
        const x = (anthemT - s.anthemDelay) / ANTHEM.RISE;
        aw = x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
      }
      fanAnthem[i] = aw;

      if (aw >= 1) {
        // (anthem pose below)
      } else if (s.hasRaisedScarf) {
        // Fans holding up Wisla scarves raise arms & sway scarf rhythmically (damped below)
        armRotX = SCARF_HOLD.ARM + 0.2 + Math.sin(t * 3.1 + s.phase) * 0.2;
        dy += Math.max(0, Math.sin(t * 3.8 + s.phase)) * 0.08;
      } else if (s.isUltra && Math.sin(t * 0.45 + s.phase * 0.25) > 0.2) {
        armRotX = -1.65 - Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.65;
        dy += Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.09;
      }

      if (lively && !s.flagHolder && aw < 1) {
        // the fan's own moment in this slot of their time (LIVELY), eased in and out
        const u = (t + s.slotOff) / s.slotLen;
        const n = Math.floor(u);
        const pick = hash01(s.seed, n);
        const len = (0.35 + 0.45 * hash01(s.seed + 7.3, n)) * s.slotLen;
        const at = (u - n) * s.slotLen - 0.4;
        const m = at <= 0 || at >= len ? 0 : smooth01(at / LIVELY.EASE) * smooth01((len - at) / LIVELY.EASE) * (1 - aw);
        if (m > 0) {
          const free = !s.hasRaisedScarf; // (the scarf holders keep their hands up)
          if (pick < MOMENT.CLAP) {
            if (free) armRotX = THREE.MathUtils.lerp(armRotX, -1.2 + Math.sin(t * 11 + s.phase) * 0.22, m);
          } else if (pick < MOMENT.CHAT) {
            yawOff += s.nbr * 0.6 * m;
            leanX += 0.05 * m;
            if (free) armRotX = THREE.MathUtils.lerp(armRotX, -0.6 + Math.sin(t * 3.4 + s.phase) * 0.25, m * 0.8);
          } else if (pick < MOMENT.FIST) {
            const p = Math.abs(Math.sin(t * 4.6 + s.phase));
            if (free) armRotX = THREE.MathUtils.lerp(armRotX, -2.3 - p * 0.55, m);
            dy += p * 0.05 * m;
          } else if (pick < MOMENT.RISE) {
            rise = m;
          } else if (pick < MOMENT.HEAD) {
            if (free) armRotX = THREE.MathUtils.lerp(armRotX, -2.95, m);
          }
        }
      }
      if (lively && look.w > 0.001 && !s.flagHolder) {
        // following the ball (eased: crowd.update), some more than others
        let d = Math.atan2(look.x - s.x, look.z - s.z) - s.yaw;
        d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
        yawOff += Math.max(-LIVELY.LOOK, Math.min(LIVELY.LOOK, d * 0.8)) * s.attn * look.w * (1 - 0.7 * aw);
      }

      if (aw > 0) {
        // Anthem: on their feet, the scarf stretched overhead in both hands, a slow sway with the song
        dy *= 1 - 0.75 * aw;
        armRotX += (ANTHEM.ARMS + Math.sin(t * 0.8 + s.phase) * 0.04 - armRotX) * aw;
        leanX *= 1 - 0.6 * aw;
        swayZ += (Math.sin(t * ANTHEM.SWAY_HZ + (s.x + s.z) * 0.035) * ANTHEM.SWAY - swayZ) * aw;
      }

      if (s.flagHolder) armRotX = -1.95 + Math.sin(t * 1.3 + s.phase) * 0.05; // both hands on the pole

      if (playOn && aw === 0) {
        // STADION, KTÓRY REAGUJE NA GRĘ (game/crowdPlay.js): each fan their own way, none of them at once
        const h = s.keen ?? (s.keen = hash01(s.seed ?? s.phase, 11.3));
        const free = !s.hasRaisedScarf && !s.flagHolder;
        if (play.swell > 0.05 && free && h > 1 - PLAY.CLAPPERS * play.swell) {
          // clapping along, everybody on the same beat
          const beat = Math.abs(Math.sin(this._clapPh));
          armRotX = THREE.MathUtils.lerp(armRotX, -1.55 + beat * 0.5, Math.min(1, play.swell * 2));
          dy += (1 - beat) * 0.05 * play.swell;
        }
        if (play.whistle > 0) {
          const k = smooth01((play.whistle * 1.4 - h) / 0.3);
          if (k > 0 && free) {
            // fingers in the mouth, or an arm thrown out at them
            const at = hash01(s.seed ?? s.phase, 5.1) < 0.6 ? -2.3 + Math.sin(t * 9 + s.phase) * 0.03 : -1.5 - Math.abs(Math.sin(t * 3.2 + s.phase)) * 0.5;
            armRotX = THREE.MathUtils.lerp(armRotX, at, k);
            leanX += 0.1 * k;
          }
        }
        if (play.hush > 0) {
          // nobody moves: hands on the head, clasped in front, or just standing there
          const k = smooth01(play.hush);
          dy *= 1 - 0.9 * k;
          swayZ *= 1 - 0.9 * k;
          leanX = THREE.MathUtils.lerp(leanX, 0.05, k);
          if (free) armRotX = THREE.MathUtils.lerp(armRotX, h < 0.24 ? -2.95 : h < 0.55 ? -1.0 : -0.05, k);
          if (lively && h > 0.35) rise = Math.max(rise * (1 - k), smooth01((play.hush - 0.55 - h * 0.2) / 0.2));
          else rise *= 1 - k;
        }
        if (play.rise > 0 && h < PLAY.RISERS) {
          // up off their seats: from the stand behind that goal round the ground
          const k = riseAt(play, s.x, h);
          if (k > 0) {
            // (the ones already standing jump and throw their arms up)
            dy += (lively && !s.standing ? 0.03 : 0.1) * k + Math.abs(Math.sin(t * 6.5 + s.phase)) * (s.standing ? 0.14 : 0.04) * k;
            leanX += 0.12 * k;
            if (free) armRotX = THREE.MathUtils.lerp(armRotX, h < (s.standing ? 0.6 : 0.3) ? -2.5 : h < 0.55 ? -1.45 : -0.75, k);
            if (lively) rise = Math.max(rise, k);
          }
        }
      }

      if (isWave) {
        const theta = Math.atan2(s.z, s.x) + (lively ? s.waveLag : 0);
        let delta = theta - (waveAngleHead - Math.PI);
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const waveEnv = waveAmp * Math.exp(-delta * delta * WAVE.SHARP) * (lively ? s.waveJoin : 1);
        if (waveEnv > 0.005) {
          // (LIVELY: the seated ones get up for it, a few only half-heartedly)
          dy += waveEnv * (lively && !s.standing ? 0.12 : 0.34);
          armRotX = THREE.MathUtils.lerp(armRotX, -2.55, waveEnv);
          leanX -= waveEnv * 0.08;
          if (lively) rise = Math.max(rise, smooth01((waveEnv - 0.3) / 0.5)); // (the crest only)
        }
      }

      if (this.closeCall && !isGoal && !s.hasRaisedScarf && !s.flagHolder) {
        const delay = 0.012 * Math.abs(this.closeCall.x - s.x) + 0.042 * s.phase;
        const age = this.closeCall.age - delay;
        if (age > 0 && age < 1.3) {
          const k = Math.min(1, age * 6, (1.3 - age) * 2);
          const up = Math.sin(17 * s.phase) > -0.3;
          leanX += (up ? -0.21 : 0.34) * k;
          dy += (up ? 0.19 : -0.08) * k;
          if (up) armRotX = THREE.MathUtils.lerp(armRotX, -2.94, k);
          if (up && lively) rise = Math.max(rise, k);
        }
      } else if (isExcited) {
        // (LIVELY: each a moment late, about half of them up off their seats)
        const ef = lively ? excFade * smooth01((excAge - s.lag * 0.6) / 0.2) : excFade;
        const bounce = Math.abs(Math.sin(t * (lively ? s.hopHz * 0.85 : 8.5) + s.phase));
        dy += bounce * 0.24 * ef;
        armRotX = THREE.MathUtils.lerp(armRotX, -2.15 - bounce * 0.35, ef);
        if (lively && hash01(s.seed, 3.7) < 0.5) rise = Math.max(rise, ef);
      }

      if (isGoal) {
        // (LIVELY: each up a moment late, at their own pace; a few calmer ones only raise their arms)
        const gf = lively ? goalFade * smooth01((goalAge - s.lag) / 0.25) : goalFade;
        const hz = lively ? s.hopHz : 9.8;
        const hop = Math.abs(Math.sin(t * hz + s.phase));
        dy += hop * s.jumpAmp * gf * (lively && s.calm ? 0.2 : 1);
        armRotX = THREE.MathUtils.lerp(armRotX, -2.42 - Math.sin(t * 11 + s.phase) * 0.28, gf);
        leanX = Math.sin(t * hz + s.phase) * 0.1 * gf + leanX * (1 - gf);
        swayZ = Math.cos(t * 7.5 + s.phase) * 0.09 * gf + swayZ * (1 - gf);
        if (lively) rise = Math.max(rise, gf);
      }

      // a scarf held up: whatever the mood, the arms only rock it a little, and never back into the head
      const hold = s.flagHolder ? 0 : s.hasRaisedScarf ? 1 : aw;
      fanHold[i] = hold;
      if (s.hasRaisedScarf && !s.flagHolder) armRotX = SCARF_HOLD.ARM + Math.max(-SCARF_HOLD.BACK, (armRotX - SCARF_HOLD.ARM) * 0.35);
      swayZ *= 1 + hold; // (the whole upper body sways with it)
      // the hush before our penalty: scarves come down, the poles dip
      if (play.hush > 0 && aw === 0 && (s.hasRaisedScarf || s.flagHolder)) armRotX = THREE.MathUtils.lerp(armRotX, s.flagHolder ? -1.6 : -0.95, smooth01(play.hush));

      if (gW > 0) {
        // rival goal: still, arms down (flag poles dipped, scarves lowered) or hands on heads
        const onHead = !s.flagHolder && !s.hasRaisedScarf && ((s.phase * 1.1637) % 1) < 0.3;
        const gArm = onHead ? -2.95 : s.flagHolder ? -1.35 : s.hasRaisedScarf ? -0.95 : 0.04;
        dy = dy * (1 - gW) - 0.015 * gW;
        armRotX = THREE.MathUtils.lerp(armRotX, gArm, gW);
        leanX = THREE.MathUtils.lerp(leanX, onHead ? -0.05 : 0.13, gW);
        swayZ *= 1 - gW;
        rise *= 1 - gW;
        yawOff *= 1 - gW;
      }

      if (this.phones && vis[i] && !s.hasRaisedScarf && !s.flagHolder && aw === 0 && !gW &&
          !isWave && !this.closeCall && i % 17 === 3 && !s.wheel && (isGoal || Math.sin(t * 0.6 + s.phase) > -0.24)) {
        armRotX = -2.52 + Math.sin(t * 1.8 + s.phase) * 0.09;
        rise = 0;
        yawOff = 0;
        this.phones.hold(s, dy, armRotX);
      }
      // on their feet: the anthem, or (LIVELY) up for a moment; the standing / seated legs swap
      // (in a wheelchair: always seated, they cheer with their arms and the upper body)
      if (s.wheel) {
        dy = Math.max(-0.02, Math.min(0.07, dy * 0.3));
      }
      const stand = s.standing || s.wheel ? 0 : Math.max(aw, rise);
      fanStand[i] = stand;
      fanLift[i] = stand > 0 ? liftBase * s.scale * stand : 0;
      const up = stand > 0 ? 1 : 0;
      if (up) anyStand = true;
      if (up !== fanUp[i]) {
        fanUp[i] = up;
        packAttrs = true; // (which fans the seated / standing legs are drawn for changed)
      }
      fanDy[i] = dy;
      fanArmRotX[i] = armRotX;
      fanLeanX[i] = leanX;
      fanSwayZ[i] = swayZ;
      let cy = s.cosYaw;
      let sy = s.sinYaw;
      if (yawOff !== 0) {
        cy = Math.cos(s.yaw + yawOff);
        sy = Math.sin(s.yaw + yawOff);
      }
      fanCos[i] = cy;
      fanSin[i] = sy;
      if (!vis[i]) continue; // off screen: no matrices (flags still read fanDy)

      // Upper-body matrix, shared by torso / head / hair / hats / hoods / neck scarf
      composeFan(bodyMatrices, i * 16, s.x, s.bodyY + fanLift[i] + dy, s.z, leanX, cy, sy, swayZ * 0.5, s.scale);
    }

    // 2. Pack every visible fan into its part meshes (near or far LOD)
    for (const key in meshes) {
      meshes[key].nNear = 0;
      meshes[key].nFar = 0;
    }
    const el = this._fanMatrix;
    const held = this._heldMatrix;
    // Legs stay grounded on seat (tiny lift when jumping for goals)
    if (meshes.legsSeated) {
      const e = meshes.legsSeated;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (!vis[i] || fanStand[i] > 0) continue; // (on their feet: anthemLegL / R)
        const s = seats[i];
        composeFan(el, 0, s.x, s.y + Math.max(0, fanDy[i]) * 0.35, s.z, 0, s.cosYaw, s.sinYaw, 0, s.scale);
        packInstance(e, k, vis[i], el, 0);
      }
    }
    // Standing ultras: legs hang from the hip pivot and jump with the body
    for (const key of ['legL', 'legR', 'anthemLegL', 'anthemLegR']) {
      if (!meshes[key]) continue;
      const e = meshes[key];
      const anthem = key.startsWith('anthem');
      if (anthem && !anyStand) continue;
      const pivot = this.kit.parts[anthem ? (key === 'anthemLegL' ? 'legL' : 'legR') : key]?.pivotY || 0;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (!vis[i] || (anthem && !(fanStand[i] > 0))) continue;
        const s = seats[i];
        // (a seated fan getting up: the straight legs come up out of the step with the body, not ahead of it)
        const sink = anthem ? (1 - fanStand[i]) * liftBase * s.scale : 0;
        composeFan(el, 0, s.x, s.y + Math.max(0, fanDy[i]) + pivot * s.scale - sink, s.z, 0, s.cosYaw, s.sinYaw, 0, s.scale);
        packInstance(e, k, vis[i], el, 0);
      }
    }

    for (const key of bucket.bodyKeys) {
      const e = meshes[key];
      // (the scarf round the neck is the one held up for the anthem)
      const hideAt = key === 'neckScarf' && anthemT > 0 ? ANTHEM.SCARF_FROM : 2;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (vis[i] && fanAnthem[i] < hideAt) packInstance(e, k, vis[i], bodyMatrices, i * 16);
      }
    }
    if (meshes.anthemHips && anyStand) {
      const e = meshes.anthemHips;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (vis[i] && fanStand[i] > 0) packInstance(e, k, vis[i], bodyMatrices, i * 16);
      }
    }

    // Arms rotate around the shoulder axle pivot
    if (meshes.arms) {
      const e = meshes.arms;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (!vis[i]) continue;
        const s = seats[i];
        const h = fanHold[i];
        if (h > 0) {
          // (with a scarf up: part of the body, a little longer)
          composeFan(held, 0, s.x, s.bodyY + fanLift[i] + fanDy[i], s.z, fanLeanX[i] * h, fanCos[i], fanSin[i], fanSwayZ[i] * 0.5 * h, s.scale);
          composeHeld(el, held, armPivotY, fanArmRotX[i], 1, 1 + (SCARF_HOLD.STRETCH - 1) * h);
        } else composeFan(el, 0, s.x, s.bodyY + fanLift[i] + fanDy[i] + armPivotY * s.scale, s.z, fanArmRotX[i], fanCos[i], fanSin[i], 0, s.scale);
        packInstance(e, k, vis[i], el, 0);
      }
    }

    // Raised Wisla scarves: in the hands, wherever the arms go (never on their own: they would cut into the head)
    if (meshes.raisedScarf) {
      const e = meshes.raisedScarf;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        if (!vis[i]) continue;
        composeFan(held, 0, seats[i].x, seats[i].bodyY + fanLift[i] + fanDy[i], seats[i].z, fanLeanX[i], fanCos[i], fanSin[i], fanSwayZ[i] * 0.5, seats[i].scale);
        composeHeld(el, held, scarfPivotY, fanArmRotX[i] - SCARF_HOLD.ARM, 1, 1);
        packInstance(e, k, vis[i], el, 0);
      }
    }
    // ...and everyone else's scarf for the anthem: it opens out overhead as the arms come up
    if (meshes.anthemScarf && anthemT > 0) {
      const e = meshes.anthemScarf;
      for (let k = 0; k < e.indices.length; k++) {
        const i = e.indices[k];
        const aw = fanAnthem[i];
        if (!vis[i] || aw <= ANTHEM.SCARF_FROM) continue;
        const s = seats[i];
        if (s.flagHolder) continue; // both hands on the pole
        const open = Math.min(1, (aw - ANTHEM.SCARF_FROM) / (1 - ANTHEM.SCARF_FROM));
        // in the hands: it comes up with them and is lowered when the arms leave the anthem pose (a roar, a rival goal)
        composeFan(held, 0, s.x, s.bodyY + fanLift[i] + fanDy[i], s.z, fanLeanX[i], fanCos[i], fanSin[i], fanSwayZ[i] * 0.5, s.scale);
        composeHeld(el, held, scarfPivotY, Math.max(-SCARF_HOLD.BACK, fanArmRotX[i] - SCARF_HOLD.ARM), open, 1);
        packInstance(e, k, vis[i], el, 0);
      }
    }

    for (const key in meshes) commitPacked(meshes[key]);

    // Młyn flags ride on their bearers, poles rocking side to side
    if (bucket.flags) {
      const { mesh: im, holders, mirror } = bucket.flags;
      for (let k = 0; k < holders.length; k++) {
        const i = holders[k];
        const s = seats[i];
        obj.position.set(s.x, s.bodyY + fanDy[i], s.z);
        obj.rotation.set(0, s.yaw, Math.sin(t * 1.7 + s.phase) * 0.09 * (1 - gW), 'YXZ');
        obj.scale.set(s.scale * mirror[k], s.scale, s.scale);
        obj.updateMatrix();
        if (gW > 0) {
          // rival goal: the pole dips forward around the bearer's hands
          this._flagPivot.makeTranslation(0, 1.0, 0.42);
          this._flagTilt.makeRotationX(gW * 1.05);
          this._flagUnpivot.makeTranslation(0, -1.0, -0.42);
          obj.matrix.multiply(this._flagPivot).multiply(this._flagTilt).multiply(this._flagUnpivot);
        }
        im.setMatrixAt(k, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.flatFans?.dispose();
    this.flatFans = null;
    for (const d of this.disposables) {
      d?.dispose?.();
    }
    this.disposables.length = 0;
    this.buckets.length = 0;
    this.flags = null;
    if (!this.sharedKit) {
      if (this.kit?.parts) delete this.kit.parts.flag;
      this.kit?.dispose();
    }
    this.kit = null;
    this.mainGroup.parent?.remove(this.mainGroup);
    this.cutawayGroup.parent?.remove(this.cutawayGroup);
  }
}
