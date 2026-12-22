// Perimeter LED advertising boards: one continuous system around all four sides of the pitch
// (both touchlines, behind both goals, angled corner pieces), replacing the static printed boards
// of stadium-night.glb.
//
// - Layout: south touchline + both goal ends sit where the GLB boards were (2.7 m off the touchline,
//   1.1 m behind the nets); the north (main stand) side only runs outside the dugouts / technical
//   areas and the players' tunnel (|x| > 15), so the walkout, benches and intro cameras stay clear.
// - Rendering: 2 draw calls in total. All LED faces are one mesh with an unlit, fogged shader that
//   samples one canvas atlas (2 × 8 cells, 1024 × 166 each) by shifting UVs: the whole ring shows the
//   same campaign in sync, rolls to the next one every ~8 s with a wave travelling round the bowl,
//   club slogans scroll; on a goal the ring flashes a scrolling "GOOOL!" in Wisła colours; during a
//   Klockowy VAR review (game/varCore.js) it shows "VAR · SPRAWDZANIE", then the call (setVar). After the
//   "GOOOL!" the ring scrolls the scorer: shirt number, surname and the minute (setScorer, drawn into a small
//   canvas texture of its own, so the big atlas is never uploaded again).
//   Close up, the content is quantised to an LED pixel grid with dark gaps; further away the grid
//   fades into its average so it never shimmers. The housings are one merged lit mesh.
// - Sponsor marks are cut out of the kit textures in public/assets/tex (SUPER, WIENKRA, JD roundel,
//   synerise); Kappa (omini + wordmark) is vector (kappaMarks.js); the rest are clean canvas wordmarks.
import * as THREE from 'three';
import { t } from '../i18n.js';
import { KAPPA_OMINI, KAPPA_WORD } from './kappaMarks.js';

const BOARD_Y0 = 0.03;
const BOARD_H = 0.85;
const BOARD_TILT = 0.14; // top edge leans back (m)
const BOARD_DEPTH = 0.36;
const CABINET = 5.25; // nominal cabinet length (m)
const CAB_GAP = 0.05;
const TILE = 5.25; // one creative per cabinet: ~6.2:1 at board height
const LED_ROWS = 64; // LED pixel rows over the board height

// Atlas: 2 columns × 8 rows of 1024 × 166 cells (cell aspect = TILE : BOARD_H)
const CELL_W = 1024;
const CELL_H = 166;
const COLS = 2;
const ROWS = 8;

export const LED_CELLS = Object.freeze({
  SUPER: 0,
  WIENKRA: 1,
  JD: 2,
  SYNERISE: 3,
  KAPPA: 4,
  TS_WISLA: 5,
  WISLA_KRAKOW: 6,
  HEJ_WISLA: 7,
  GOAL_RED: 8,
  GOAL_BLUE: 9,
  GOAL_WHITE: 10,
  VAR_CHECK: 11,
  VAR_STANDS: 12,
  VAR_CANCELLED: 13,
  VAR_DIVE: 14,
});
const VAR_CELLS = {
  check: LED_CELLS.VAR_CHECK,
  stands: LED_CELLS.VAR_STANDS,
  cancelled: LED_CELLS.VAR_CANCELLED,
  dive: LED_CELLS.VAR_DIVE,
};

// Campaign loop (all boards in sync); scroll in m/s
const PLAYLIST = [
  { cell: LED_CELLS.SUPER, scroll: 0 },
  { cell: LED_CELLS.TS_WISLA, scroll: 1.4 },
  { cell: LED_CELLS.SYNERISE, scroll: 0 },
  { cell: LED_CELLS.WIENKRA, scroll: 0 },
  { cell: LED_CELLS.WISLA_KRAKOW, scroll: -1.2 },
  { cell: LED_CELLS.JD, scroll: 0 },
  { cell: LED_CELLS.KAPPA, scroll: 0 },
  { cell: LED_CELLS.HEJ_WISLA, scroll: 1.4 },
];
const SLOT_SEC = 8;
const TRANSITION_SEC = 1.1;
const GOAL_SEC = 6;
// STRZELEC NA BANDACH: with a scorer set, the takeover runs longer: "GOOOL!" first, then the scorer's line
export const LED_SCORER = Object.freeze({
  GOOOL_SEC: 2.6, // "GOOOL!" flashes this long...
  TOTAL_SEC: 9.5, // ...then the scorer scrolls until the takeover ends
  SCROLL: 2.2, // m/s: slow enough to read from the stands
  SWAP_SEC: 1.6, // team colour <-> white board every this many seconds
});
// sentinel cell index: the shader samples the scorer texture instead of the atlas
const SCORER_CELL = 99;

// Board runs (front-face line at the bottom edge), in ring order. Each run is split into cabinets.
const HX = 31.61; // south / north board ends
const ZS = 21.74; // touchline boards' front face (|z|)
const XE = 33.54; // goal-end boards' front face (|x|)
const ZE = 20.57; // goal-end boards' ends (|z|)
const NORTH_GAP = 15.0; // north side: no boards for |x| < 15 (tunnel, dugouts, technical areas)
const RUNS = [
  [[-HX, ZS], [HX, ZS]], // south touchline
  [[HX + 0.08, ZS], [XE, ZE + 0.03]], // SE corner
  [[XE, ZE], [XE, -ZE]], // east (behind the goal)
  [[XE, -ZE - 0.03], [HX + 0.08, -ZS]], // NE corner
  [[HX, -ZS], [NORTH_GAP, -ZS]], // north-east
  [[-NORTH_GAP, -ZS], [-HX, -ZS]], // north-west
  [[-HX - 0.08, -ZS], [-XE, -ZE - 0.03]], // NW corner
  [[-XE, -ZE], [-XE, ZE]], // west (behind the goal)
  [[-XE, ZE + 0.03], [-HX - 0.08, ZS]], // SW corner
];

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** White-on-colour print -> white mask with alpha (alpha from the darkest channel vs the background). */
function printMask(img, sx, sy, sw, sh) {
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const d = ctx.getImageData(0, 0, sw, sh);
  const p = d.data;
  const bg = Math.min(p[0], p[1], p[2]);
  for (let i = 0; i < p.length; i += 4) {
    const m = Math.min(p[i], p[i + 1], p[i + 2]);
    const a = Math.max(0, Math.min(1, (m - bg - 12) / (255 - bg - 40)));
    p[i] = 255;
    p[i + 1] = 255;
    p[i + 2] = 255;
    p[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

function fitText(ctx, text, cx, cy, maxW, font, color, { stretch = 'normal', spacing = 0 } = {}) {
  ctx.save();
  ctx.font = font;
  try {
    ctx.fontStretch = stretch;
    ctx.letterSpacing = `${spacing}px`;
  } catch {
    // older canvas: no fontStretch / letterSpacing
  }
  const w = ctx.measureText(text).width;
  const s = w > maxW ? maxW / w : 1;
  ctx.translate(cx, cy);
  ctx.scale(s, 1);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawFit(ctx, src, cx, cy, h) {
  if (!src) return 0;
  const w = (src.width / src.height) * h;
  ctx.drawImage(src, cx - w / 2, cy - h / 2, w, h);
  return w;
}

/** Fill a vector mark ({w, h, d}) at height h, centred on (cx, cy); returns the drawn width. */
function drawMark(ctx, mark, cx, cy, h, color) {
  const s = h / mark.h;
  ctx.save();
  ctx.translate(cx - (mark.w * s) / 2, cy - h / 2);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(mark.d), 'evenodd'); // traced outlines: counters (a, p, the omini's arm gaps) are holes
  ctx.restore();
  return mark.w * s;
}

function star(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

async function buildAtlas(maxAnisotropy) {
  const base = import.meta.env.BASE_URL;
  const [kitFront, kitBack, kitSleeve, crest] = await Promise.all([
    loadImage(`${base}assets/tex/blue/torso_front_fair_nougat.png`),
    loadImage(`${base}assets/tex/red/torso_back_01_letkiewicz.png`),
    loadImage(`${base}assets/tex/blue/sleeve_left.png`),
    loadImage(`${base}assets/brand/wisla-crest.svg`),
  ]);
  // HUD font (public/assets/fonts, index.html); fall back to system faces if it isn't there in time
  try {
    await Promise.race([
      Promise.all([document.fonts.load('900 80px "Archivo"'), document.fonts.load('italic 900 80px "Archivo"')]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  } catch {
    // ignore
  }
  const F = '"Archivo", "Arial Black", "Segoe UI", Arial, sans-serif';

  const superMark = kitFront ? printMask(kitFront, 78, 200, 356, 66) : null;
  const wienkra = kitFront ? printMask(kitFront, 132, 274, 250, 76) : null;
  const synerise = kitBack ? printMask(kitBack, 136, 330, 248, 60) : null;
  let jd = null;
  if (kitSleeve) {
    jd = document.createElement('canvas');
    jd.width = jd.height = 140;
    const j = jd.getContext('2d');
    j.beginPath();
    j.arc(70, 70, 67, 0, Math.PI * 2);
    j.clip();
    j.drawImage(kitSleeve, 212 - 70, 217 - 70, 140, 140, 0, 0, 140, 140);
  }

  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * ROWS;
  const ctx = canvas.getContext('2d');
  const cell = (idx, bg, draw) => {
    const x = (idx % COLS) * CELL_W;
    const y = Math.floor(idx / COLS) * CELL_H;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, CELL_W, CELL_H);
    ctx.clip();
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, CELL_W, CELL_H);
    draw(x, y, x + CELL_W / 2, y + CELL_H / 2);
    ctx.restore();
  };

  cell(LED_CELLS.SUPER, '#d4001f', (x, y, cx, cy) => {
    if (superMark) drawFit(ctx, superMark, cx, cy, 98);
    else fitText(ctx, 'SUPER', cx, cy, 760, `900 106px ${F}`, '#ffffff');
  });
  cell(LED_CELLS.WIENKRA, '#0a1f4e', (x, y, cx, cy) => {
    if (wienkra) drawFit(ctx, wienkra, cx, cy + 2, 124);
    else fitText(ctx, 'WIENKRA', cx, cy, 600, `900 80px ${F}`, '#ffffff');
  });
  cell(LED_CELLS.JD, '#000000', (x, y, cx, cy) => {
    for (const k of [-1, 0, 1]) {
      if (jd) drawFit(ctx, jd, cx + k * 310, cy, 128);
      else fitText(ctx, 'JD', cx + k * 300, cy, 200, `italic 900 90px ${F}`, '#ffffff');
    }
  });
  cell(LED_CELLS.SYNERISE, '#000000', (x, y, cx, cy) => {
    if (synerise) drawFit(ctx, synerise, cx, cy - 5, 112);
    else fitText(ctx, 'synerise', cx, cy, 600, `700 84px ${F}`, '#ffffff');
  });
  cell(LED_CELLS.KAPPA, '#ffffff', (x, y, cx, cy) => {
    // omini + "Kappa", the pair centred on the board
    const oh = 132, wh = 96, gap = 46;
    const ow = (KAPPA_OMINI.w / KAPPA_OMINI.h) * oh, ww = (KAPPA_WORD.w / KAPPA_WORD.h) * wh;
    const x0 = cx - (ow + gap + ww) / 2;
    drawMark(ctx, KAPPA_OMINI, x0 + ow / 2, cy + 2, oh, '#111318');
    drawMark(ctx, KAPPA_WORD, x0 + ow + gap + ww / 2, cy + 6, wh, '#111318');
  });
  cell(LED_CELLS.TS_WISLA, '#0f1c3f', (x, y, cx, cy) => {
    fitText(ctx, 'TS WISŁA · OD 1906', cx, cy + 5, 940, `900 120px ${F}`, '#ffffff', { stretch: 'condensed' });
  });
  cell(LED_CELLS.WISLA_KRAKOW, '#c8102e', (x, y, cx, cy) => {
    fitText(ctx, 'WISŁA KRAKÓW', cx, cy + 5, 920, `900 124px ${F}`, '#ffffff', { stretch: 'condensed' });
  });
  cell(LED_CELLS.HEJ_WISLA, '#ffffff', (x, y, cx, cy) => {
    if (crest) {
      drawFit(ctx, crest, x + 96, cy, 138);
      drawFit(ctx, crest, x + CELL_W - 96, cy, 138);
    }
    fitText(ctx, 'HEJ WISŁA!', cx, cy + 5, 720, `italic 900 124px ${F}`, '#c8102e', { stretch: 'condensed' });
  });
  const goal = (idx, bg, fg, band) => {
    cell(idx, bg, (x, y, cx, cy) => {
      ctx.fillStyle = band;
      ctx.fillRect(x, y, CELL_W, 16);
      ctx.fillRect(x, y + CELL_H - 16, CELL_W, 16);
      star(ctx, x + 84, cy, 44, fg);
      star(ctx, x + CELL_W - 84, cy, 44, fg);
      fitText(ctx, 'GOOOL!', cx, cy + 5, 780, `italic 900 134px ${F}`, fg, { spacing: 4 });
    });
  };
  // Klockowy VAR: a LEGO brick with VAR on it, then the message
  const varBrick = (x, cy, color, ink) => {
    const w = 196;
    const h = 92;
    const top = cy - h / 2 + 10;
    ctx.fillStyle = color;
    for (let i = 0; i < 3; i++) {
      const sx = x + 33 + i * 65;
      ctx.fillRect(sx - 20, top - 18, 40, 20); // studs
    }
    ctx.fillRect(x, top, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, top + h - 10, w, 10);
    fitText(ctx, 'VAR', x + w / 2, top + h / 2 + 2, w - 24, `italic 900 80px ${F}`, ink, { spacing: 3 });
  };
  const varCell = (idx, bg, band, brick, brickInk, text, ink, sub = null) => {
    cell(idx, bg, (x, y, cx, cy) => {
      ctx.fillStyle = band;
      ctx.fillRect(x, y, CELL_W, 12);
      ctx.fillRect(x, y + CELL_H - 12, CELL_W, 12);
      varBrick(x + 40, cy, brick, brickInk);
      varBrick(x + CELL_W - 236, cy, brick, brickInk);
      fitText(ctx, text, cx, cy + (sub ? -14 : 5), 520, `italic 900 ${sub ? 84 : 100}px ${F}`, ink, { stretch: 'condensed' });
      if (sub) fitText(ctx, sub, cx, cy + 50, 500, `800 34px ${F}`, ink, { spacing: 4 });
    });
  };
  varCell(LED_CELLS.VAR_CHECK, '#0a1226', '#19d3e6', '#19d3e6', '#0a1226', t('SPRAWDZANIE'), '#ffffff', t('ANALIZA WIDEO'));
  varCell(LED_CELLS.VAR_STANDS, '#c8102e', '#ffffff', '#ffffff', '#c8102e', t('RZUT KARNY!'), '#ffffff', t('DECYZJA PODTRZYMANA'));
  varCell(LED_CELLS.VAR_CANCELLED, '#0b2a8c', '#ffffff', '#ffffff', '#0b2a8c', t('BRAK KARNEGO'), '#ffffff', t('DECYZJA ZMIENIONA'));
  varCell(LED_CELLS.VAR_DIVE, '#ffd21a', '#111318', '#111318', '#ffd21a', t('SYMULACJA!'), '#111318', t('ŻÓŁTA KARTKA'));

  goal(LED_CELLS.GOAL_RED, '#c8102e', '#ffffff', '#0b2a8c');
  goal(LED_CELLS.GOAL_BLUE, '#0b3aa8', '#ffffff', '#c8102e');
  goal(LED_CELLS.GOAL_WHITE, '#ffffff', '#c8102e', '#0b2a8c');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

const LED_VERT = /* glsl */ `
attribute vec2 aBoard; // x: metres along the ring, y: 0 bottom .. 1 top
attribute vec2 aCab; // x: metres along this cabinet, y: cabinet length
varying vec2 vBoard;
varying vec2 vCab;
#include <common>
#include <fog_pars_vertex>
void main() {
  vBoard = aBoard;
  vCab = aCab;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const LED_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uSlotA; // cell, scroll offset (m)
uniform vec2 uSlotB;
uniform float uP; // 0..1 roll to slot B
uniform float uRing; // ring length (m)
uniform float uGoal; // 0..1 GOOOL! takeover
uniform float uGoalCell;
uniform float uGoalScroll;
uniform float uBright;
uniform sampler2D uScorer; // STRZELEC NA BANDACH: one 1024 x 166 cell of its own
varying vec2 vBoard;
varying vec2 vCab;
#include <common>
#include <fog_pars_fragment>

#define TILE ${TILE.toFixed(3)}
#define LED_ROWS ${LED_ROWS.toFixed(1)}
#define BOARD_H ${BOARD_H.toFixed(3)}

vec2 cellUv(float cell, vec2 lp) {
  float col = mod(cell, ${COLS.toFixed(1)});
  float row = floor(cell / ${COLS.toFixed(1)});
  return vec2((col + lp.x) / ${COLS.toFixed(1)}, 1.0 - (row + 1.0 - lp.y) / ${ROWS.toFixed(1)});
}
// b: (metres along this cabinet, 0..1 up); db*: screen derivatives of b
vec3 ad(float cell, float scroll, vec2 b, vec2 dbx, vec2 dby) {
  float k = max(1.0, floor(vCab.y / TILE + 0.5));
  float seg = vCab.y / k; // one creative per segment
  float s = min(1.0, seg / TILE); // short (corner) cabinets: smaller creative, same aspect
  vec2 lp = vec2(fract((b.x + scroll) / seg), (b.y - 0.5) / s + 0.5);
  if (lp.y < 0.0 || lp.y > 1.0) lp = vec2(0.008, 0.5); // the creative's own background colour
  lp.y = clamp(lp.y, 0.004, 0.996);
  vec2 sc = vec2(1.0 / (seg * ${COLS.toFixed(1)}), 1.0 / (s * ${ROWS.toFixed(1)}));
  return textureGrad(uAtlas, cellUv(cell, lp), dbx * sc, dby * sc).rgb;
}

// the scorer's cell: the same layout rules as ad(), sampled from its own texture
vec3 scorerAd(float scroll, vec2 b, vec2 dbx, vec2 dby) {
  float k = max(1.0, floor(vCab.y / TILE + 0.5));
  float seg = vCab.y / k;
  float s = min(1.0, seg / TILE);
  vec2 lp = vec2(fract((b.x + scroll) / seg), (b.y - 0.5) / s + 0.5);
  if (lp.y < 0.0 || lp.y > 1.0) lp = vec2(0.008, 0.5);
  lp.y = clamp(lp.y, 0.004, 0.996);
  vec2 sc = vec2(1.0 / seg, 1.0 / s);
  return textureGrad(uScorer, lp, dbx * sc, dby * sc).rgb;
}

void main() {
  // LED pixel grid (square pixels); content sampled at the pixel centres while they're > ~2.5 px
  float pitch = BOARD_H / LED_ROWS;
  vec2 px = vec2(vCab.x / pitch, vBoard.y * LED_ROWS);
  vec2 fpx = fwidth(px);
  float far = smoothstep(0.28, 0.55, max(fpx.x, fpx.y));
  vec2 q = (floor(px) + 0.5) * vec2(pitch, 1.0 / LED_ROWS);
  vec2 b = mix(q, vec2(vCab.x, vBoard.y), far);
  vec2 gx = vec2(dFdx(vCab.x), dFdx(vBoard.y));
  vec2 gy = vec2(dFdy(vCab.x), dFdy(vBoard.y));

  // campaign roll: slot A slides up, slot B comes in from below, as a wave round the bowl
  float wave = fract(vBoard.x / uRing);
  float pl = smoothstep(0.0, 1.0, clamp(uP * 1.6 - wave * 0.6, 0.0, 1.0));
  float vy = b.y + pl;
  vec3 col = vy < 1.0 ? ad(uSlotA.x, uSlotA.y, vec2(b.x, vy), gx, gy) : ad(uSlotB.x, uSlotB.y, vec2(b.x, vy - 1.0), gx, gy);
  col *= 1.0 - 0.85 * (1.0 - smoothstep(0.0, 0.03, abs(vy - 1.0))) * step(0.001, pl) * step(pl, 0.999);
  if (uGoal > 0.001) {
    vec3 tk = uGoalCell > 50.0 ? scorerAd(uGoalScroll, b, gx, gy) : ad(uGoalCell, uGoalScroll, b, gx, gy);
    col = mix(col, tk, uGoal);
  }

  // LED dots with dark gaps up close, their average further away
  vec2 f = abs(fract(px) - 0.5) * 2.0;
  float dotMask = 1.0 - smoothstep(0.62, 0.92, max(f.x, f.y));
  float lit = mix(0.25 + 0.75 * dotMask, 0.8, far);
  vec3 c = col * uBright * lit + vec3(0.006, 0.007, 0.01);

  // black cabinet frame: top / bottom rails and the cabinet ends
  float fw = max(fwidth(vCab.x), 1e-4);
  float fv = max(fwidth(vBoard.y), 1e-4);
  float ex = min(vCab.x, vCab.y - vCab.x);
  float frame = max(1.0 - smoothstep(0.025, 0.025 + fw, ex), 1.0 - smoothstep(0.04, 0.04 + fv, min(vBoard.y, 1.0 - vBoard.y)));
  c = mix(c, vec3(0.012, 0.013, 0.016), frame);

  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export class LedBoards {
  constructor({ maxAnisotropy = 8 } = {}) {
    this.maxAnisotropy = maxAnisotropy;
    this.group = new THREE.Group();
    this.group.name = 'LedBoards';
    this.slot = 0;
    this.slotT = 0;
    this.trans = -1; // < 0: no roll in progress
    this.scrollA = 0;
    this.scrollB = 0;
    this.goalT = 0;
    this.goalTeam = 'red';
    this.goalAge = 0;
    this.varMode = null; // Klockowy VAR takeover: 'check' | 'stands' | 'cancelled' | 'dive' | null
    this.varAge = 0;
    this.varFade = 0;
    this.scorer = null; // STRZELEC NA BANDACH: { team, text } for the running goal takeover
    this._scorerKey = -1; // which of the two drawings (team colour / white) is in its texture now
  }

  async init() {
    this.atlas = await buildAtlas(this.maxAnisotropy);
    const { led, housing, ringLength } = buildGeometry();
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uAtlas: { value: null },
        uSlotA: { value: new THREE.Vector2(PLAYLIST[0].cell, 0) },
        uSlotB: { value: new THREE.Vector2(PLAYLIST[1].cell, 0) },
        uP: { value: 0 },
        uRing: { value: ringLength },
        uGoal: { value: 0 },
        uGoalCell: { value: LED_CELLS.GOAL_RED },
        uGoalScroll: { value: 0 },
        uBright: { value: 1.45 },
        uScorer: { value: null },
      },
    ]);
    this.uniforms.uAtlas.value = this.atlas;
    // STRZELEC NA BANDACH: a small canvas of its own, redrawn on a goal (the big atlas is never touched)
    this.scorerCanvas = document.createElement('canvas');
    this.scorerCanvas.width = CELL_W;
    this.scorerCanvas.height = CELL_H;
    this.scorerTex = new THREE.CanvasTexture(this.scorerCanvas);
    this.scorerTex.colorSpace = THREE.SRGBColorSpace;
    this.scorerTex.anisotropy = this.maxAnisotropy;
    this.uniforms.uScorer.value = this.scorerTex;
    this.ledMat = new THREE.ShaderMaterial({
      name: 'LedBoardScreens',
      uniforms: this.uniforms,
      vertexShader: LED_VERT,
      fragmentShader: LED_FRAG,
      fog: true,
    });
    this.housingMat = new THREE.MeshStandardMaterial({
      name: 'LedBoardHousing',
      color: 0x15171d,
      roughness: 0.55,
      metalness: 0.35,
      side: THREE.DoubleSide,
    });
    const ledMesh = new THREE.Mesh(led, this.ledMat);
    ledMesh.name = 'LedBoardScreens';
    const housingMesh = new THREE.Mesh(housing, this.housingMat);
    housingMesh.name = 'LedBoardHousings';
    housingMesh.receiveShadow = true;
    this.group.add(ledMesh, housingMesh);
    return this;
  }

  /**
   * A second ring on other lines (BLIND FUTBOL's boards round the pitch, blindFootballFx.js): the same
   * screens material, so the same campaign, goals and all. Upright, ads on both faces. The caller removes the
   * group and disposes its geometries; the materials stay this ring's.
   */
  buildRing(runs) {
    if (!this.ledMat) return null;
    const { led, housing } = buildGeometry(runs, { tilt: 0, depth: 0.3, twoSided: true });
    const group = new THREE.Group();
    group.name = 'LedBoardRing';
    const ledMesh = new THREE.Mesh(led, this.ledMat);
    ledMesh.name = 'LedRingScreens';
    const housingMesh = new THREE.Mesh(housing, this.housingMat);
    housingMesh.name = 'LedRingHousings';
    housingMesh.castShadow = true;
    housingMesh.receiveShadow = true;
    group.add(ledMesh, housingMesh);
    return group;
  }

  /** "GOOOL!" round the ring for a few seconds (team = scoring side: 'red' | 'blue'). */
  triggerGoal(team) {
    this.goalTeam = team === 'blue' ? 'blue' : 'red';
    this.goalT = GOAL_SEC;
    this.goalAge = 0;
    this.scorer = null;
  }

  /**
   * STRZELEC NA BANDACH: after the "GOOOL!" of the goal just triggered, the ring scrolls the scorer —
   * "9 · RODADO  ·  34'" — the scoring side's colour swapping with a white board. Call it right after
   * triggerGoal (a Twierdza rival goal keeps the boards on the ads: no takeover running, nothing happens).
   * @param {{ team: string, num?: string|number, name?: string, minute?: number|null, own?: boolean }} s
   * @returns {boolean} the scorer is on the boards
   */
  setScorer({ team, num = '', name = '', minute = null, own = false } = {}) {
    if (!this.uniforms || this.goalT <= 0 || !name) return false;
    const n = String(num ?? '').trim();
    const parts = [`${n ? `${n} · ` : ''}${String(name).toUpperCase()}`];
    if (own) parts.push(t('SAMOBÓJ'));
    if (Number.isFinite(minute)) parts.push(`${minute}'`);
    this.scorer = { team: team === 'blue' ? 'blue' : 'red', text: parts.join('  ·  ') };
    this._scorerKey = -1;
    this.goalT = Math.max(this.goalT, LED_SCORER.TOTAL_SEC - this.goalAge);
    return true;
  }

  /** The scorer's line into its canvas: key 0 = the team colour board, 1 = the white one. */
  _drawScorer(key) {
    const sc = this.scorer;
    const c = this.scorerCanvas;
    if (!sc || !c) return;
    const g = c.getContext('2d');
    const teamBg = sc.team === 'blue' ? '#0b3aa8' : '#c8102e';
    const band = sc.team === 'blue' ? '#c8102e' : '#0b2a8c';
    const fg = key === 0 ? '#ffffff' : teamBg;
    g.save();
    g.fillStyle = key === 0 ? teamBg : '#ffffff';
    g.fillRect(0, 0, CELL_W, CELL_H);
    g.fillStyle = band;
    g.fillRect(0, 0, CELL_W, 12);
    g.fillRect(0, CELL_H - 12, CELL_W, 12);
    star(g, 70, CELL_H / 2, 36, fg);
    star(g, CELL_W - 70, CELL_H / 2, 36, fg);
    fitText(g, sc.text, CELL_W / 2, CELL_H / 2 + 5, CELL_W - 200, 'italic 900 104px "Archivo", "Arial Black", Arial, sans-serif', fg, {
      stretch: 'condensed',
    });
    g.restore();
    this.scorerTex.needsUpdate = true;
    this._scorerKey = key;
  }

  /** Klockowy VAR: the whole ring shows the check / the call ('check' | 'stands' | 'cancelled' | 'dive'), null = back to the ads. */
  setVar(mode) {
    const m = VAR_CELLS[mode] != null ? mode : null;
    if (m === this.varMode) return;
    if (m) this.varAge = 0;
    this.varMode = m;
    if (m) this._varCell = VAR_CELLS[m];
  }

  update(dt) {
    const U = this.uniforms;
    if (!U) return;
    const step = Math.min(Math.max(dt || 0, 0), 0.1);
    const cur = PLAYLIST[this.slot];
    const nxt = PLAYLIST[(this.slot + 1) % PLAYLIST.length];
    this.slotT += step;
    this.scrollA += cur.scroll * step;
    if (this.trans < 0 && this.slotT >= SLOT_SEC) {
      this.trans = 0;
      this.scrollB = 0;
    }
    if (this.trans >= 0) {
      this.trans += step / TRANSITION_SEC;
      this.scrollB += nxt.scroll * step;
      if (this.trans >= 1) {
        this.slot = (this.slot + 1) % PLAYLIST.length;
        this.slotT = 0;
        this.trans = -1;
        this.scrollA = this.scrollB;
      }
    }
    const a = PLAYLIST[this.slot];
    const b = PLAYLIST[(this.slot + 1) % PLAYLIST.length];
    U.uSlotA.value.set(a.cell, this.scrollA % 1000);
    U.uSlotB.value.set(b.cell, this.scrollB % 1000);
    U.uP.value = this.trans < 0 ? 0 : Math.min(this.trans, 1);

    // GOOOL!: snap in, team colour alternating with white, fast scroll, fade out at the end
    if (this.goalT > 0) {
      this.goalT = Math.max(0, this.goalT - step);
      this.goalAge += step;
      const fadeIn = Math.min(1, this.goalAge / 0.12);
      const fadeOut = Math.min(1, this.goalT / 0.6);
      U.uGoal.value = fadeIn * fadeOut;
      const since = this.goalAge - LED_SCORER.GOOOL_SEC;
      if (this.scorer && since >= 0) {
        // STRZELEC NA BANDACH: the scorer's line, a slow scroll, the colours swapping now and then
        const key = Math.floor(since / LED_SCORER.SWAP_SEC) % 2;
        if (key !== this._scorerKey) this._drawScorer(key);
        U.uGoalCell.value = SCORER_CELL;
        U.uGoalScroll.value = (since * LED_SCORER.SCROLL) % 1000;
        const cut = 1 - Math.min(1, since / 0.25); // a bright blink at the cut from "GOOOL!" to the name
        U.uBright.value = 1.45 + 0.25 * fadeOut + 0.9 * cut;
      } else {
        const flash = Math.floor(this.goalAge / 0.32) % 2 === 1;
        const teamCell = this.goalTeam === 'blue' ? LED_CELLS.GOAL_BLUE : LED_CELLS.GOAL_RED;
        U.uGoalCell.value = flash ? LED_CELLS.GOAL_WHITE : teamCell;
        U.uGoalScroll.value = (this.goalAge * 9) % 1000;
        U.uBright.value = 1.45 + 0.4 * fadeIn * fadeOut * (0.6 + 0.4 * Math.sin(this.goalAge * 20));
      }
      if (this.goalT <= 0) this.scorer = null;
    } else {
      U.uGoal.value = 0;
      U.uBright.value = 1.45;
    }

    // VAR: snaps in over the ads, the check scrolls slowly, the call pulses; fades back out
    this.varFade = this.varMode ? Math.min(1, this.varFade + step / 0.18) : Math.max(0, this.varFade - step / 0.5);
    if (this.varFade > 0 && this.goalT <= 0) {
      this.varAge += step;
      U.uGoal.value = this.varFade;
      U.uGoalCell.value = this._varCell ?? LED_CELLS.VAR_CHECK;
      const check = this._varCell === LED_CELLS.VAR_CHECK;
      U.uGoalScroll.value = (this.varAge * (check ? 1.6 : 4.5)) % 1000;
      const blink = check ? 0.5 + 0.5 * Math.sin(this.varAge * 6) : 0.6 + 0.4 * Math.sin(this.varAge * 18);
      U.uBright.value = 1.45 + 0.35 * this.varFade * blink;
    }
  }

  dispose() {
    this.atlas?.dispose();
    this.scorerTex?.dispose();
    this.group.traverse((c) => {
      if (c.isMesh) {
        c.geometry?.dispose();
        c.material?.dispose();
      }
    });
  }
}

function buildGeometry(runs = RUNS, { tilt = BOARD_TILT, depth = BOARD_DEPTH, twoSided = false } = {}) {
  const led = { pos: [], board: [], cab: [], idx: [] };
  const box = [];
  const up = new THREE.Vector3(0, 1, 0);
  let ring = 0;
  for (const [a0, b0] of runs) {
    let a = new THREE.Vector3(a0[0], 0, a0[1]);
    let b = new THREE.Vector3(b0[0], 0, b0[1]);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    let t = b.clone().sub(a).normalize();
    const n = new THREE.Vector3(-t.z, 0, t.x);
    if (n.dot(mid.clone().negate()) < 0) n.negate(); // n points at the pitch
    // text runs left -> right for someone on the pitch facing the board
    const right = new THREE.Vector3().crossVectors(up, n);
    if (t.dot(right) < 0) {
      [a, b] = [b, a];
      t.negate();
    }
    const len = a.distanceTo(b);
    const count = Math.max(1, Math.round(len / CABINET));
    const cl = (len - CAB_GAP * (count - 1)) / count;
    for (let k = 0; k < count; k++) {
      const s0 = k * (cl + CAB_GAP);
      const p0 = a.clone().addScaledVector(t, s0).setY(BOARD_Y0);
      const p1 = a.clone().addScaledVector(t, s0 + cl).setY(BOARD_Y0);
      const lean = n.clone().multiplyScalar(-tilt).setY(BOARD_H);
      const p2 = p1.clone().add(lean);
      const p3 = p0.clone().add(lean);
      const u0 = ring + s0;
      const base = led.pos.length / 3;
      for (const [p, u, v, cx] of [
        [p0, u0, 0, 0],
        [p1, u0 + cl, 0, cl],
        [p2, u0 + cl, 1, cl],
        [p3, u0, 1, 0],
      ]) {
        led.pos.push(p.x, p.y, p.z);
        led.board.push(u, v);
        led.cab.push(cx, cl);
      }
      led.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      // housing behind the screen: back, top, both ends, a sliver of plinth at the bottom
      const back = n.clone().multiplyScalar(-depth);
      const backTop = n.clone().multiplyScalar(twoSided ? -depth : -depth * 0.45);
      const q0 = p0.clone().add(back).setY(0);
      const q1 = p1.clone().add(back).setY(0);
      const q2 = p2.clone().add(backTop).setY(BOARD_Y0 + BOARD_H + 0.02);
      const q3 = p3.clone().add(backTop).setY(BOARD_Y0 + BOARD_H + 0.02);
      const f0 = p0.clone().setY(0);
      const f1 = p1.clone().setY(0);
      const f2 = p2.clone().setY(p2.y + 0.02);
      const f3 = p3.clone().setY(p3.y + 0.02);
      const quad = (A, B, C, D) => box.push(A, B, C, A, C, D);
      if (twoSided) {
        // a second screen on the back, reading left -> right from outside (a hair proud of the housing)
        const out = n.clone().multiplyScalar(-0.005);
        const at = led.pos.length / 3;
        for (const [p, y, u, cx] of [
          [q1, BOARD_Y0, u0, 0],
          [q0, BOARD_Y0, u0 + cl, cl],
          [q3, BOARD_Y0 + BOARD_H, u0 + cl, cl],
          [q2, BOARD_Y0 + BOARD_H, u0, 0],
        ]) {
          led.pos.push(p.x + out.x, y, p.z + out.z);
          led.board.push(u, y > BOARD_Y0 ? 1 : 0);
          led.cab.push(cx, cl);
        }
        led.idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
      } else quad(q1, q0, q3, q2); // back
      quad(f3, f2, q2, q3); // top
      quad(f0, f3, q3, q0); // end at p0
      quad(f1, q1, q2, f2); // end at p1
      quad(f0, q0, q1, f1); // underside (mostly hidden)
      quad(f0, f1, p1, p0); // plinth under the screen
    }
    ring += len + 2;
  }
  const ledGeo = new THREE.BufferGeometry();
  ledGeo.setAttribute('position', new THREE.Float32BufferAttribute(led.pos, 3));
  ledGeo.setAttribute('aBoard', new THREE.Float32BufferAttribute(led.board, 2));
  ledGeo.setAttribute('aCab', new THREE.Float32BufferAttribute(led.cab, 2));
  ledGeo.setIndex(led.idx);
  ledGeo.computeBoundingSphere();
  const housing = new THREE.BufferGeometry().setFromPoints(box);
  housing.computeVertexNormals();
  return { led: ledGeo, housing, ringLength: ring };
}
