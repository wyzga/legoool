// OPRAWA NA MŁYNIE: the Twierdza Reymonta intro before the first match of an attempt dresses sector C (the
// Młyn, east stand, the capo's nest at its foot) in a full choreo, built for the intro and gone with it:
//   - KARTONIADA: every fan of the Młyn holds up a card; together a red / blue chequerboard of big blocks;
//   - SEKTORÓWKA: on the right (as seen from the pitch) a painted sheet over the rows: a bearded king in a
//     crown and an ermine cloak with the Wisła star on his chain;
//   - FLAGA: a pennant with the Wisła star, pointed at the bottom, hung straight from the roof on ropes,
//     square to the pitch, in front of the cards;
//   - TWIERDZA REYMONTA: a long red banner with gold letters along the front of the stand;
//   - a moment into the shot the race (pyroFx.js bengals) go up round the stand, one by one, and their red
//     light falls on the cards (heat).
// The stand (crowd.js seats): row r at x = 37.05 + 1.76 r, seat y = 1.65 + 1.34 r, z ∈ [-22.35, 22.4], fans
// facing -x; no fans in rows 0..1 at |z| < 2.2 (the tunnel arch with the capo's nest over it). The roof
// deck over the Młyn is at y ≈ 17.36. Each row's cards are one vertical strip just in front of its fans,
// tall enough to hide them (raised scarves too); the next row's strip shows above it.
import * as THREE from 'three';

export const TIFO = Object.freeze({
  ROWS: 11,
  ROW_X0: 37.05,
  ROW_DX: 1.76,
  ROW_Y0: 1.65,
  ROW_DY: 1.34,
  Z0: -22.6,
  Z1: 22.6,
  SEAT: 1.24, // card width (one fan)
  CARD_AHEAD: 0.55, // the strip stands this far in front of the row's seats
  CARD_LOW: 0.7, // strip bottom over the seat
  CARD_TOP: 2.6, // strip top over the seat (a raised scarf stays behind it)
  TUNNEL_Z: 2.2, // rows 0..1: no cards over the tunnel arch / under the capo
  CARDS: 36, // cards (fans) along a row
  KING_COL: 20, // the painted king (sektorówka) from this card column to the right end, rows 0..10
  BLOCK_ROWS: 3, // chequerboard block: 3 rows x 5 cards
  BLOCK_CARDS: 5,
  BANNER: Object.freeze({ x: 35.05, y0: 0.98, y1: 3.0 }), // along the front wall, over the LED boards
  // the pennant: between the first two rows' cards (its point clears the front row's), under the roof
  FLAG: Object.freeze({ x: 37.75, z: -3.6, w: 8.4, h: 10.5, top: 15.9, roof: 17.36 }),
  RED: '#c8102e',
  BLUE: '#1f4fd6',
});

const CANVAS_W = 2048;
const CANVAS_H = 1024;

/** z (world) -> canvas x of the card mosaic (left of the canvas = left as seen from the pitch = -z). */
const zToU = (z) => (z - TIFO.Z0) / (TIFO.Z1 - TIFO.Z0);
const CARD_W = (TIFO.Z1 - TIFO.Z0) / TIFO.CARDS;
const KING_Z0 = TIFO.Z0 + TIFO.KING_COL * CARD_W;

function rowY(r) {
  return TIFO.ROW_Y0 + r * TIFO.ROW_DY;
}
function rowX(r) {
  return TIFO.ROW_X0 + r * TIFO.ROW_DX - TIFO.CARD_AHEAD;
}

// ---------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------

/** The card mosaic: chequerboard blocks of single cards, the king painted over the right part. */
function drawMosaic() {
  const cv = document.createElement('canvas');
  cv.width = CANVAS_W;
  cv.height = CANVAS_H;
  const g = cv.getContext('2d');
  const rowH = CANVAS_H / TIFO.ROWS;
  const cards = TIFO.CARDS;
  const cardW = CANVAS_W / cards;
  g.fillStyle = '#1a0a10';
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let r = 0; r < TIFO.ROWS; r++) {
    const y = CANVAS_H - (r + 1) * rowH; // row 0 at the bottom
    for (let c = 0; c < cards; c++) {
      const block = Math.floor(r / TIFO.BLOCK_ROWS) + Math.floor(c / TIFO.BLOCK_CARDS);
      const base = block % 2 === 0 ? TIFO.RED : TIFO.BLUE;
      g.fillStyle = base;
      g.fillRect(c * cardW + 1.5, y + 2, cardW - 3, rowH - 4);
      // every card held a little differently: a touch lighter / darker
      const k = rnd();
      g.fillStyle = k < 0.5 ? `rgba(0,0,0,${(0.5 - k) * 0.28})` : `rgba(255,255,255,${(k - 0.5) * 0.16})`;
      g.fillRect(c * cardW + 1.5, y + 2, cardW - 3, rowH - 4);
      // a sheen across the top of the card
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(c * cardW + 1.5, y + 2, cardW - 3, rowH * 0.18);
    }
  }
  return cv;
}

/** The sektorówka's canvas (its own: the sheet lies flat over the fans, see buildSheetGeometry). */
function drawSheet() {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = Math.round((1024 * SHEET.length) / (TIFO.Z1 - KING_Z0));
  drawKing(cv.getContext('2d'), 0, 0, cv.width, cv.height);
  return cv;
}

/** The sektorówka: a bearded king (blocky, in the game's style) on deep red, gold outline round him. */
function drawKing(g, x0, y0, w, h) {
  g.save();
  g.translate(x0, y0);
  // the sheet
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#5e0a14');
  bg.addColorStop(1, '#8f1020');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // a few folds of the cloth
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 1; i < 6; i++) g.fillRect((w * i) / 6 - 3, 0, 6, h);
  const cx = w * 0.5;
  const s = Math.min(w / 820, h / 1024); // design units: 820 x 1024
  const P = (x, y) => [cx + x * s, y * s];
  const poly = (pts, fill, stroke = null, lw = 0) => {
    g.beginPath();
    pts.forEach(([x, y], i) => {
      const [px, py] = P(x, y);
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    });
    g.closePath();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = lw * s;
      g.lineJoin = 'round';
      g.stroke();
    }
  };
  const rect = (x, y, rw, rh, fill, radius = 0) => {
    const [px, py] = P(x, y);
    g.fillStyle = fill;
    g.beginPath();
    if (g.roundRect) g.roundRect(px, py, rw * s, rh * s, radius * s);
    else g.rect(px, py, rw * s, rh * s);
    g.fill();
  };
  const GOLD = '#f2c14e';
  // the cloak: shoulders out to the sheet's edges, the ermine collar
  poly([[-410, 1024], [-400, 760], [-250, 640], [250, 640], [400, 760], [410, 1024]], '#b3141f', GOLD, 14);
  poly([[-260, 650], [-120, 610], [120, 610], [260, 650], [200, 760], [0, 720], [-200, 760]], '#f4f1ea');
  g.fillStyle = '#16161a';
  for (const [ex, ey] of [[-190, 670], [-120, 650], [-40, 640], [40, 640], [120, 650], [190, 670], [-150, 705], [-70, 690], [70, 690], [150, 705]]) {
    const [px, py] = P(ex, ey);
    g.fillRect(px - 5 * s, py - 9 * s, 10 * s, 18 * s);
  }
  // the gold chain and the star medallion
  poly([[-150, 700], [0, 860], [150, 700], [135, 690], [0, 835], [-135, 690]], GOLD);
  {
    const [mx, my] = P(0, 880);
    g.fillStyle = '#1f4fd6';
    g.beginPath();
    g.arc(mx, my, 58 * s, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 10 * s;
    g.strokeStyle = GOLD;
    g.stroke();
    star(g, mx, my, 40 * s, 17 * s, '#ffffff');
  }
  // the neck and the head (a Klocuch block with rounded corners)
  rect(-80, 520, 160, 120, '#d99c74', 20);
  rect(-175, 230, 350, 330, '#e8b48a', 46);
  // the beard: a big dark spade down to the collar
  poly([[-178, 400], [-170, 520], [-110, 640], [0, 700], [110, 640], [170, 520], [178, 400], [120, 440], [60, 470], [0, 478], [-60, 470], [-120, 440]], '#3b2416');
  // the moustache over it
  poly([[-120, 455], [-60, 425], [0, 440], [60, 425], [120, 455], [70, 470], [0, 458], [-70, 470]], '#2a170d');
  // the mouth gap in the beard
  rect(-34, 478, 68, 16, '#5a1a14', 6);
  // the nose
  poly([[-16, 340], [16, 340], [26, 420], [-26, 420]], '#cf8f66');
  // stern eyes under heavy brows
  rect(-120, 320, 70, 26, '#ffffff', 8);
  rect(50, 320, 70, 26, '#ffffff', 8);
  rect(-98, 322, 26, 24, '#1b1b22', 6);
  rect(72, 322, 26, 24, '#1b1b22', 6);
  poly([[-140, 300], [-40, 290], [-36, 308], [-138, 318]], '#2a170d');
  poly([[140, 300], [40, 290], [36, 308], [138, 318]], '#2a170d');
  // the crown: a red cap in a gold band with points and jewels
  poly([[-170, 240], [-150, 120], [150, 120], [170, 240]], '#9e0f1c');
  rect(-190, 200, 380, 60, GOLD, 10);
  poly([[-190, 205], [-190, 90], [-130, 150], [-65, 60], [0, 140], [65, 60], [130, 150], [190, 90], [190, 205]], GOLD, '#b8861d', 8);
  for (const [jx, jy, jc] of [[-120, 230, '#1f4fd6'], [0, 230, '#c8102e'], [120, 230, '#1f4fd6']]) {
    const [px, py] = P(jx, jy);
    g.fillStyle = jc;
    g.beginPath();
    g.arc(px, py, 16 * s, 0, Math.PI * 2);
    g.fill();
  }
  {
    const [px, py] = P(0, 40);
    g.fillStyle = GOLD;
    g.beginPath();
    g.arc(px, py, 22 * s, 0, Math.PI * 2);
    g.fill();
  }
  // the gold outline round the whole figure (as painted sheets have)
  g.strokeStyle = GOLD;
  g.lineWidth = 12 * s;
  g.strokeRect(10, 10, w - 20, h - 20);
  g.restore();
}

/** A five-pointed star (canvas units), points up. */
function star(g, cx, cy, ro, ri, fill, stroke = null, lw = 0) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? ri : ro;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.lineJoin = 'round';
    g.stroke();
  }
}

/**
 * The flag hung from the roof, a pennant pointed at the bottom: blue / white / red fields, a big white
 * star edged in red. Transparent round the point (the material alpha-tests it).
 */
function drawFlag() {
  const cv = document.createElement('canvas');
  cv.width = 800;
  cv.height = 1000;
  const g = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const E = 7; // half the dark edge
  const pennant = () => {
    g.beginPath();
    g.moveTo(E, E);
    g.lineTo(W - E, E);
    g.lineTo(W - E, H * 0.6);
    g.lineTo(W / 2, H - E * 2);
    g.lineTo(E, H * 0.6);
    g.closePath();
  };
  g.save();
  pennant();
  g.clip();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  // blue over the top left, red down the right, a white band between
  g.fillStyle = TIFO.BLUE;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(W * 0.62, 0);
  g.lineTo(W * 0.18, H);
  g.lineTo(0, H);
  g.closePath();
  g.fill();
  g.fillStyle = TIFO.RED;
  g.beginPath();
  g.moveTo(W * 0.78, 0);
  g.lineTo(W, 0);
  g.lineTo(W, H);
  g.lineTo(W * 0.36, H);
  g.closePath();
  g.fill();
  star(g, W * 0.5, H * 0.42, W * 0.37, W * 0.15, '#ffffff', TIFO.RED, 24);
  g.restore();
  pennant();
  g.strokeStyle = '#11131a';
  g.lineWidth = E * 2;
  g.lineJoin = 'miter';
  g.stroke();
  return cv;
}

/** TWIERDZA REYMONTA: dark red cloth, big gold serif capitals spread over its whole length, gold edging. */
function drawBanner() {
  const cv = document.createElement('canvas');
  cv.width = 4096;
  cv.height = 184; // ~ the banner's 45 m x 2 m
  const g = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  g.fillStyle = '#9c0d1b';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#6b0611';
  g.fillRect(0, H - 16, W, 16);
  g.fillStyle = '#f2c14e';
  g.fillRect(0, 7, W, 6);
  g.fillRect(0, H - 13, W, 6);
  // (the fans' own banner: in Polish in every language)
  const text = 'TWIERDZA REYMONTA';
  g.font = 'bold 146px Georgia, "Times New Roman", serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  const widths = [...text].map((ch) => (ch === ' ' ? 70 : g.measureText(ch).width));
  const track = 34;
  const natural = widths.reduce((x, y) => x + y, 0) + track * (text.length - 1);
  const sx = (W * 0.95) / natural; // stretched out wide over the whole stand
  g.save();
  g.translate(W / 2, H / 2 + 6);
  g.scale(sx, 1);
  let x = -natural / 2;
  g.lineWidth = 7;
  g.strokeStyle = '#4a0309';
  for (let i = 0; i < text.length; i++) {
    const cx = x + widths[i] / 2;
    if (text[i] !== ' ') {
      g.strokeText(text[i], cx, 0);
      g.fillStyle = '#f6cf63';
      g.fillText(text[i], cx, 0);
    }
    x += widths[i] + track;
  }
  g.restore();
  return cv;
}

function canvasTexture(cv, aniso = 8) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------

/**
 * One card per fan: a quad of the row's height at the top (mapped to its cell of the mosaic) and an
 * extension below it (the cell's bottom texels) down to CARD_LOW. Rows 0..1 skip the tunnel gap. aCard:
 * (phase, rate, how much it is waved, 1 = the king's sheet: one cloth, never waved, not glossy).
 */
function buildCardGeometry() {
  const pos = [];
  const uv = [];
  const card = [];
  const idx = [];
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const quad = (x, z0, z1, y0, y1, u0, u1, v0, v1, c) => {
    const b = pos.length / 3;
    pos.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let i = 0; i < 4; i++) card.push(c[0], c[1], c[2], c[3]);
    // counter-clockwise seen from the pitch (-x): the front face looks at the pitch
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (let r = 0; r < TIFO.ROWS; r++) {
    const x = rowX(r);
    const y = rowY(r);
    const top = y + TIFO.CARD_TOP;
    const bandLow = top - TIFO.ROW_DY;
    const v0 = r / TIFO.ROWS;
    const v1 = (r + 1) / TIFO.ROWS;
    const vEdge = v0 + 0.5 / CANVAS_H;
    for (let col = 0; col < TIFO.CARDS; col++) {
      const z0 = TIFO.Z0 + col * CARD_W;
      const z1 = z0 + CARD_W;
      if (col >= TIFO.KING_COL) break; // (the king's sheet lies over the rest: buildSheetGeometry)
      if (r <= 1 && z1 > -TIFO.TUNNEL_Z && z0 < TIFO.TUNNEL_Z) continue;
      const c = [rnd() * 100, 0.7 + rnd() * 1.3, 0.35 + rnd() * 0.65, 0];
      const u0 = col / TIFO.CARDS;
      const u1 = (col + 1) / TIFO.CARDS;
      quad(x, z0, z1, bandLow, top, u0, u1, v0, v1, c);
      quad(x, z0, z1, y + TIFO.CARD_LOW, bandLow, u0, u1, vEdge, vEdge, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * The cards in the fans' hands: each bobs and tips a little on its own beat, and its glossy face catches
 * the floodlights now and then (a glint); the king's sheet only ripples slowly as one cloth.
 */
function animateCards(mat, uTime) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aCard;
uniform float uTime;
varying float vGlint;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float cTT = uTime * aCard.y + aCard.x;
float cWave = (sin(cTT) + 0.5 * sin(cTT * 2.3 + aCard.x * 1.7)) * aCard.z;
objectNormal = normalize(objectNormal + vec3(0.0, sin(cTT * 0.9) * 0.28, cos(cTT * 1.3) * 0.22) * aCard.z);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed.y += cWave * 0.07;
transformed.x += sin(cTT * 0.8 + aCard.x) * aCard.z * 0.06;
float cRip = aCard.w * sin(uTime * 1.1 + position.z * 0.35 + position.y * 0.22) * 0.09;
transformed.x -= cRip * 0.6;
transformed.y += cRip * 0.8;
vGlint = (1.0 - aCard.w) * pow(max(0.0, sin(uTime * (0.5 + aCard.y * 0.35) + aCard.x * 5.0)), 60.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vGlint;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vGlint * 1.2 + vec3(vGlint * 0.3);`,
      );
  };
  mat.customProgramCacheKey = () => 'mlyn-tifo-cards';
}

/**
 * The sektorówka lies flat over the fans of the right part of the stand: one sheet parallel to the
 * stand's rake just over their heads from the front row to the last, its front edge hanging down over
 * the front of the stand behind the banner. Path in (x, y) from the bottom of that drop to the top edge.
 */
const SHEET = (() => {
  const over = TIFO.CARD_TOP + 0.05; // over the heads (and the raised scarves)
  const k = TIFO.ROW_DY / TIFO.ROW_DX;
  const front = { x: TIFO.ROW_X0 - 0.5, y: TIFO.ROW_Y0 + over - 0.5 * k };
  const top = { x: TIFO.ROW_X0 + (TIFO.ROWS - 1) * TIFO.ROW_DX, y: rowY(TIFO.ROWS - 1) + over };
  const drop = { x: front.x - 0.12, y: TIFO.BANNER.y1 - 0.9 };
  const pts = [drop, front, top];
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return { pts, length };
})();

function buildSheetGeometry() {
  const { pts, length } = SHEET;
  const nz = 24;
  const ns = 28;
  // points along the path, evenly by length
  const along = [];
  const seg = [];
  for (let i = 1; i < pts.length; i++) seg.push(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  for (let j = 0; j <= ns; j++) {
    let d = (j / ns) * length;
    let i = 0;
    while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
    const a = Math.min(1, d / seg[i]);
    along.push({ x: pts[i].x + (pts[i + 1].x - pts[i].x) * a, y: pts[i].y + (pts[i + 1].y - pts[i].y) * a, v: j / ns });
  }
  const pos = [];
  const uv = [];
  const card = [];
  const idx = [];
  for (let j = 0; j <= ns; j++) {
    for (let i = 0; i <= nz; i++) {
      const u = i / nz;
      pos.push(along[j].x, along[j].y, KING_Z0 + (TIFO.Z1 - KING_Z0) * u);
      uv.push(u, along[j].v);
      card.push(0, 0, 0, 1); // (one cloth: no card waving, no glints; a slow ripple)
    }
  }
  for (let j = 0; j < ns; j++) {
    for (let i = 0; i < nz; i++) {
      const a = j * (nz + 1) + i;
      const b = a + 1;
      const c = b + nz + 1;
      const d = a + nz + 1;
      idx.push(a, b, c, a, c, d); // facing the pitch (and up)
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A vertical plane facing -x (the pitch), z from z0 to z1, y from y0 to y1. */
function facingPitchPlane(x, z0, z1, y0, y1) {
  const geo = new THREE.PlaneGeometry(z1 - z0, y1 - y0);
  geo.rotateY(-Math.PI / 2); // plane normal +z -> -x; its +x (u) -> +z
  geo.translate(x, (y0 + y1) / 2, (z0 + z1) / 2);
  return geo;
}

// ---------------------------------------------------------------------------------------------

export class MlynTifo {
  /** @param {{ stadium?: any, maxAnisotropy?: number }} opts */
  constructor({ stadium = null, maxAnisotropy = 8 } = {}) {
    this.stadium = stadium;
    this.group = new THREE.Group();
    this.group.name = 'MlynTifo';
    this.mats = [];
    this.disposables = [];

    const mk = (map, { emissive = 0.32, side = THREE.FrontSide, alphaTest = 0 } = {}) => {
      const m = new THREE.MeshStandardMaterial({
        map,
        emissiveMap: map,
        emissive: new THREE.Color(1, 1, 1),
        emissiveIntensity: emissive,
        roughness: 0.88,
        metalness: 0,
        side,
        alphaTest,
      });
      m.userData.baseEmissive = emissive;
      this.mats.push(m);
      this.disposables.push(m, map);
      return m;
    };

    // the cards
    const cardsTex = canvasTexture(drawMosaic(), maxAnisotropy);
    const cardsMat = mk(cardsTex);
    cardsMat.roughness = 0.34; // glossy card stock
    cardsMat.metalness = 0.22;
    this.uTime = { value: 0 };
    animateCards(cardsMat, this.uTime);
    const cards = new THREE.Mesh(buildCardGeometry(), cardsMat);
    cards.frustumCulled = false; // (the vertex shader moves the cards a little past the bounds)
    cards.name = 'MlynTifoCards';
    this.disposables.push(cards.geometry);
    this.group.add(cards);

    // the king's sheet, flat over the fans
    const sheetMat = mk(canvasTexture(drawSheet(), maxAnisotropy), { side: THREE.DoubleSide });
    animateCards(sheetMat, this.uTime);
    const sheet = new THREE.Mesh(buildSheetGeometry(), sheetMat);
    sheet.name = 'MlynTifoSheet';
    sheet.frustumCulled = false;
    this.disposables.push(sheet.geometry);
    this.group.add(sheet);

    // the banner along the front
    const B = TIFO.BANNER;
    const banner = new THREE.Mesh(facingPitchPlane(B.x, TIFO.Z0 + 0.2, TIFO.Z1 - 0.2, B.y0, B.y1), mk(canvasTexture(drawBanner(), maxAnisotropy), { emissive: 0.4 }));
    banner.name = 'MlynTifoBanner';
    this.disposables.push(banner.geometry);
    this.group.add(banner);

    // the pennant hung straight from the roof on four ropes
    const F = TIFO.FLAG;
    const flagGeo = facingPitchPlane(F.x, F.z - F.w / 2, F.z + F.w / 2, F.top - F.h, F.top);
    const flag = new THREE.Mesh(flagGeo, mk(canvasTexture(drawFlag(), maxAnisotropy), { emissive: 0.38, side: THREE.DoubleSide, alphaTest: 0.5 }));
    flag.name = 'MlynTifoFlag';
    this.disposables.push(flagGeo);
    this.group.add(flag);
    const ropeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1f });
    const ropeGeo = new THREE.CylinderGeometry(0.035, 0.035, F.roof - F.top + 0.05, 5);
    this.disposables.push(ropeMat, ropeGeo);
    for (const k of [-0.48, -0.16, 0.16, 0.48]) {
      const rope = new THREE.Mesh(ropeGeo, ropeMat);
      rope.position.set(F.x, (F.roof + F.top) / 2, F.z + k * F.w);
      this.group.add(rope);
    }
    // a pole along the top edge it hangs from
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.07, F.w + 0.4, 8);
    poleGeo.rotateX(Math.PI / 2);
    const pole = new THREE.Mesh(poleGeo, ropeMat);
    pole.position.set(F.x, F.top + 0.02, F.z);
    this.disposables.push(poleGeo);
    this.group.add(pole);

    this._heat = 0;
    this._red = new THREE.Color(1, 0.3, 0.26);
    this._white = new THREE.Color(1, 1, 1);
  }

  /** Hide the Młyn's own flags (crowd.js) so no pole pokes through the cards; back on dispose. */
  attach(scene) {
    scene.add(this.group);
    const flags = this.stadium?.crowd?.flags?.mesh;
    if (flags) {
      this._flagsWere = flags.visible;
      flags.visible = false;
    }
  }

  /**
   * heat 0..1: the race burning round the stand (pyroFx.js heat): their red light on the cloth;
   * time (s): the fans' card waving.
   */
  update(heat = 0, time = 0) {
    this.uTime.value = time;
    const h = Math.max(0, Math.min(1, heat));
    if (Math.abs(h - this._heat) < 0.004) return;
    this._heat = h;
    for (const m of this.mats) {
      m.emissive.copy(this._white).lerp(this._red, Math.min(1, h * 1.1));
      m.emissiveIntensity = m.userData.baseEmissive * (1 + h * 1.6);
    }
  }

  /**
   * Points for the race: along the top of the stand and up both its ends (none at the front), each lit
   * after a random delay. The top row's stay clear of the king's crown.
   */
  static flarePoints(spread = 3.2) {
    const pts = [];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const crownZ = (KING_Z0 + TIFO.Z1) / 2;
    // the top: held up over the last row's cards, under the roof
    const rTop = TIFO.ROWS - 1;
    const yTop = Math.min(rowY(rTop) + TIFO.CARD_TOP + 0.05, TIFO.FLAG.roof - 0.75);
    for (const z of [-20, -15.5, -11, -6.5, -2, 2.5, 7, 18.5]) {
      const zz = z + rnd(-0.7, 0.7);
      if (Math.abs(zz - crownZ) < 3.6) continue;
      pts.push({ x: rowX(rTop) - 0.2, y: yTop, z: zz });
    }
    // the two ends of the stand, all the way up
    for (const sz of [-1, 1]) {
      for (const r of [1, 3, 5, 7, 9]) pts.push({ x: rowX(r) - 0.15, y: rowY(r) + TIFO.CARD_TOP + 0.1, z: sz * (TIFO.Z1 - 0.4) });
    }
    for (const p of pts) p.delay = Math.random() * spread;
    return pts;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    const flags = this.stadium?.crowd?.flags?.mesh;
    if (flags && this._flagsWere !== undefined) flags.visible = this._flagsWere;
    for (const d of this.disposables) d.dispose?.();
    this.disposables.length = 0;
    this.mats.length = 0;
  }
}
