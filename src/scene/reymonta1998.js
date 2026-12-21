// STADION PRZY REYMONTA ~1998 (venue 'reymonta1998' .. 'reymonta2004'): the ground of Wisła's matches of
// 1999-2004 (the UEFA Cup nights, the titles of 1999-2004), between the old bowl of 1979 (oldReymonta.js) and
// today's stadium. From the photos of the time (wislasoccer.com) and the stadium's history:
//
//   the pitch     the running track gone (1998): grass from the touchlines to the stands, a strip of asphalt at
//                 their feet, low advertising boards along the touchlines;
//   main stand    (west, behind the match camera: opened March 1998) blue seats rising steeply, yellow stairways,
//                 red seats of the VIP sector in the middle; above them the blue box of the VIP lounge and the
//                 press with its glass fronts and the club's crest; along the top the old colonnade (square
//                 cream columns under a long beam, the sky seen through it) with the electronic scoreboard on
//                 its roof; a dark fence with yellow gates on the grass in front;
//   east stand    (facing the match camera: renovated, 4 800 plastic seats, 1998) lower, blue seats in eight
//                 blocks between yellow stairways, a row of advertising boards on legs along its top, a square
//                 cream tower at each end (the camera and speaker towers), grass banks beyond them;
//   the ends      1998: the old curved terraces behind the goals (concrete, standing), the colonnade portico
//                 behind the north one and the open gate between two pavilions at the south; from 1999 (the
//                 "artificial hills" demolished in January 1999) only grass, a fence and the boards; from 2000
//                 a small temporary stand for the visitors at the south end (3 Maja street side);
//   floodlights   from 2001 four tall slender grey masts at the corners, a rectangular lattice head of lamps on
//                 each (the UEFA Cup afternoon of 28 September 2000 was played at 15:00: no floodlights yet);
//   the crowd     full, but in 2000 (Królewscy Saragossa, ~7 000): the east stand full in its middle blocks and
//                 upper rows only, the ends by the towers and the front rows nearly empty, the main stand the same;
//   round it      summer: Park Jordan's trees behind the east stand, the AGH blocks and the city's flats.
//
// Game axes as everywhere: x along the pitch, the match cameras on the -Z side. Everything on the camera's side
// that rises into the picture (the main stand, the near masts, the near halves of the ends) hides while the match
// camera's cutaway is on (setNearVisible, from stadium.setMatchCutaway), with the fans sitting there.
// Built once per year on first use (lazily), static: merged brick meshes, the ad faces, the lamp heads, instanced
// trees; the scoreboard redraws only when the score or the minute changes. Day / night like the city.
import * as THREE from 'three';
import { isEn } from '../i18n.js';
import { BrickBuilder, MAT_SIDE, MAT_TOP, SURROUND, brickTexture, mergeBoxGeos, mulberry, studTexture } from './surroundings.js';
import { FROST_LOOK } from '../game/winterPitch.js';
import { PITCH } from '../game/constants.js';

/** 1998 .. 2004 for a venue 'reymonta1998' .. 'reymonta2004', else null. */
export function reymontaYear(venue) {
  const m = /^reymonta(\d{4})$/.exec(venue || '');
  const y = m ? Number(m[1]) : 0;
  return y >= 1998 && y <= 2004 ? y : null;
}

export const REYMONTA_1998 = Object.freeze({
  GY: -0.02, // top of the ground (the pitch overlay is at +0.004)
  RADIUS: 300,
  ROW_D: 0.95, // each row of seats this deep...
  ROW_RISE: 0.45, // ...and this much higher
  Y0: 0.6, // the first row's foot above the ground
  FRONT: 25.2, // both long stands: the front wall's face, this far from the halfway line
  WALL_H: 1.05,
  MAIN_ROWS: 22,
  MAIN_HALF: 44, // the main stand's lower rows run to |x| 44...
  MAIN_TAPER: 0, // ...the upper ones each this much shorter at both ends (from row 6); 0: every row as long, the stand's
  // upper edges level (the player's photo), not cut back at the ends
  MAIN_AISLES: [-36, -27, -18, -10.2, 10.2, 18, 27, 36],
  VIP_HALF: 9.6, // the VIP box (and the red seats below it) between these aisles
  VIP_ROW: 11, // the loge: armchairs under the box's canopy from this row...
  LOUNGE_ROW: 14, // ...the lounge's glass wall at this row's front edge, its floor at this row's foot
  LOUNGE_D: 4.6, // the lounge's depth behind the glass
  GLASS_TOP: 11.6, // the glass (and the canopy's underside) up to here...
  BOX_TOP: 15.6, // ...the canopy's blue face up to here (about level with the colonnade: the photos' 2 : 1 box)
  BOX_LEAN: 0.8, // the face leans out over the loge this much at its top
  BACK_FLOORS: 3, // the white building behind the stand: rows of windows
  COLONNADE: Object.freeze({ DEPTH: 3.4, H: 4.6, STEP: 2.6, BEAM: 0.9, COL: 0.62 }),
  EAST_ROWS: 16,
  EAST_HALF: 36,
  EAST_AISLES: [-36, -27, -18, -9, 0, 9, 18, 27, 36],
  TOWER_IN: 3.4, // the towers: behind the stand's top, this far in from its ends
  TOWER: 4.2,
  TOWER_H: 15, // (the ad panel just over the boards, the windows over it)
  CREST_BOARD_H: 1.7,
  // the ends of 1998: arcs of terraces round (±END_CX, 0), the front row at END_R0, cut where they would meet the
  // long stands' corners (|z| of the front row END_ZMAX)
  END_CX: 10,
  END_R0: 30,
  END_ROWS: 11,
  END_ZMAX: 18,
  END_SEG: 22, // segments of each arc
  GATE_SEGS: 4, // the south end's gate: this many segments in the middle of its arc left open
  END_BOARD_X: 37, // from 1999: the boards behind the goals, straight
  // the streets (the photos and the player's account): Reymonta across the north end (+x), Reymana along the top of
  // the east stand's bank, meeting at the north-east corner; across Reymonta the AGH faculty block, people on its roof
  REYMONTA_X: 66,
  REYMANA_Z: 57,
  STREET_W: 8,
  REYMONTA_END: 190, // Reymonta runs on past the junction with Reymana, along the park, this far (+z)
  AGH: { x: 97, z: -38, w: 36, d: 11, h: 22 }, // (gable end to Reymonta: w along x, the street side at x - w / 2)
  // 1999 on: what was left of the 1979 ends once the terraces had gone (the photos of ~2000): the long portico
  // behind the north goal (+x, with the old scoreboard on its roof), the two pavilions behind the south goal (-x)
  PORTICO_X: 47.5,
  PORTICO_D: 5,
  PORTICO_HALF: 16,
  PAVILION_X: 50.5,
  PAVILION_Z: 11.7,
  COLUMN_H: 6.5,
  NEAR_Z: -9, // parts with their middle below this are on the camera's side (cutaway)
  MAST_H: 34,
  MASTS: [
    [-47, -33],
    [47, -33],
    [-47, 33],
    [47, 33],
  ],
  HEAD_W: 5.4, // the lattice head of lamps
  HEAD_H: 3.9,
  LAMP_COLS: 6,
  LAMP_ROWS: 4,
  TREES: 460,
  TREES_LOW: 200,
  NIGHT_WALL: 0.42,
  FAN_STEP: 1.12,
  FAN_3D: 0.4,
  FAN_3D_LOW: 0.22,
  FAN_3D_PACKED: 0.7, // (strong cards: crowd.js detectCrowdDensity)
  FAN_EMPTY: 0.12,
  FLOODLIGHTS_FROM: 2001,
});

const R = REYMONTA_1998;
const GY = R.GY;

// LEGO colours: Bright Blue, Bright Yellow, Bright Red, Dark Red, Dark Blue, Light / Dark Bluish Gray, Tan, Green,
// Dark Green, Bright Green, Reddish Brown, Black, White
const COL = {
  grass: 0x3f9a3d,
  grassB: 0x388f39,
  bank: 0x2f8a3e,
  bankB: 0x237841,
  asphalt: 0x585b5c,
  seat: 0x0055bf,
  seatB: 0x0a4fb0,
  seatBack: 0x0a3463,
  aisle: 0xf2cd37,
  vip: 0xc91a09,
  vipBack: 0x720e0f,
  concrete: 0xa0a5a9,
  concreteB: 0x979c9f,
  concreteDark: 0x6c6e68,
  stepDark: 0x8a8f8c,
  cream: 0xe4cd9e,
  creamDark: 0xcfb88a,
  tower: 0xf1e8d2,
  box: 0x0055bf,
  boxDark: 0x0a3463,
  glass: 0x3a4e62,
  frame: 0x1b2a34,
  fence: 0x1b2a34,
  gate: 0xf2cd37,
  mast: 0xa0a5a9,
  mastDark: 0x6c6e68,
  earth: 0x6b6150,
  trunk: 0x582a12,
  leaf: 0x237841,
  leafB: 0x184632,
  leafC: 0x4b9f4a,
  block: 0xf4f4f4,
  blockB: 0xa0a5a9,
  window: 0x2f3e4a,
  roof: 0x6c6e68,
  loge: 0xc91a09,
  logeBack: 0x720e0f,
  carpet: 0x720e0f,
  wall: 0xf4f4f4,
  ceiling: 0xf4f4f4,
  mullion: 0xe0e3e5,
  steel: 0x1b2a34,
  boxSide: 0xe8e8e8,
  chair: 0x1b2a34,
  facade: 0xf4f4f4,
  plinth: 0xa0a5a9,
  door: 0x0055bf,
  brick: 0x8f3a22,
  road: 0x4a4d4f,
  kerb: 0xa0a5a9,
  pavement: 0xb5b9bb,
  roadLine: 0xf4f4f4,
  agh: 0xb4b7b4,
  aghBand: 0xd8d9d6,
  lampPost: 0x6c6e68,
};
const CAR_COLS = [0xc91a09, 0x0055bf, 0xf2cd37, 0xf4f4f4, 0x237841, 0x1b2a34, 0xa0a5a9, 0xfe8a18];

// ------------------------------------------------------------------------------------------------ geometry
const mainRowHalf = (r) => R.MAIN_HALF - Math.max(0, r - 5) * R.MAIN_TAPER;
/** The top of row n (n rows up from the front: n = 0 is the foot of the first). */
export const rowY = (n) => GY + R.Y0 + n * R.ROW_RISE;
/** The front edge of row r of a long stand (its distance from the halfway line). */
const rowZ = (r) => R.FRONT + r * R.ROW_D;

/**
 * The VIP box of the main stand, distances from the halfway line (the stand is at -z): the loge's front edge zl, the
 * canopy's face at its foot zc0 and at its top zc1 (leaning out), the glass zg, the lounge's back wall zw, the box's
 * back zb; heights: the lounge floor yf, the glass top yg, the box top yt; the lounge's two rows of chairs [depth
 * behind the glass, step up].
 */
export function vipBox() {
  const zl = rowZ(R.VIP_ROW);
  const zc0 = zl + 0.1;
  const zg = rowZ(R.LOUNGE_ROW);
  return {
    BW: 2 * R.VIP_HALF,
    zl,
    zc0,
    zc1: zc0 - R.BOX_LEAN,
    zg,
    zw: zg + R.LOUNGE_D,
    zb: rowZ(R.MAIN_ROWS) + R.COLONNADE.DEPTH,
    yf: rowY(R.LOUNGE_ROW),
    yg: R.GLASS_TOP,
    yt: R.BOX_TOP,
    chairs: [
      [1.4, 0],
      [3.3, 0.42],
    ],
  };
}

/** BrickBuilder with the LEGO look: a smooth top bigger than a few studs gets studs (tile only when asked: roads). */
class LegoBuilder extends BrickBuilder {
  box(x, z, w, d, y0, h, color, opts = {}) {
    if (opts.top === 'smooth' && !opts.tile && w * d > 3.5) opts = { ...opts, top: 'stud' };
    return super.box(x, z, w, d, y0, h, color, opts);
  }
}

/** What stands behind the goals in a year: 'terraces' (1998), 'open' (1999 on: grass, the fence and the boards). */
export function endsOf(year) {
  return year < 1999 ? 'terraces' : 'open';
}

/** The floodlight masts stand from this year on (none at the 15:00 kick-off of 28 September 2000). */
export function hasFloodlights(year) {
  return year >= REYMONTA_1998.FLOODLIGHTS_FROM;
}

/**
 * A seat's chance to stay empty: the usual few, but in 2000 (the Saragossa afternoon: ~7 000 in a ground of ~10 000)
 * about seven seats in ten are taken (scripts/test_late_start.mjs counts them): the middle blocks full, the ends
 * by the towers and the front rows thinner, never bare; the main stand as full as the east one.
 * stand 'main' | 'east', r the row from the front, x along the stand.
 */
export function seatEmpty(year, stand, r, x) {
  if (year !== 2000) return null;
  const ax = Math.abs(x);
  const across = stand === 'east' ? (ax < 22 ? 1 : ax < 33 ? 1 - ((ax - 22) / 11) * 0.55 : 0.45) : ax < 20 ? 1 : ax < 40 ? 1 - ((ax - 20) / 20) * 0.45 : 0.55;
  const rows = stand === 'east' ? (r < 2 ? 0.5 : r < 4 ? 0.8 : 0.95) : r < 3 ? 0.72 : r < 16 ? 0.93 : 0.85;
  return 1 - across * rows;
}

/** A quad of the builder, turned so its face points along n (the builder's materials are one-sided). */
function quad(b, mat, p, n, color, uvs = Array(4).fill([0.04, 0.04])) {
  const [a, c1, c2] = p;
  const ux = c1[0] - a[0];
  const uy = c1[1] - a[1];
  const uz = c1[2] - a[2];
  const vx = c2[0] - a[0];
  const vy = c2[1] - a[1];
  const vz = c2[2] - a[2];
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  if (cx * n[0] + cy * n[1] + cz * n[2] < 0) b._quad(mat, p[0], p[3], p[2], p[1], n, [uvs[0], uvs[3], uvs[2], uvs[1]], color);
  else b._quad(mat, p[0], p[1], p[2], p[3], n, uvs, color);
}

const studUv = (q) => [q[0] / SURROUND.STUD, q[2] / SURROUND.STUD];

/** Points of an end's arc at radius r (sx: +1 north / -1 south), from z = -zmax to +zmax, with outward normals. */
function arcPoints(sx, r, seg = R.END_SEG) {
  const a = Math.asin(Math.min(0.999, R.END_ZMAX / R.END_R0));
  const out = [];
  for (let i = 0; i <= seg; i++) {
    const t = -a + (2 * a * i) / seg;
    out.push({ x: sx * (R.END_CX + Math.cos(t) * r), z: Math.sin(t) * r, nx: sx * Math.cos(t), nz: Math.sin(t), t });
  }
  return out;
}

/**
 * A band of an end's arc between radii r0 and r1, top at y1, its inner riser (facing the pitch) down to y0 and,
 * if outer, its outer wall. colorOf(i, mid) and pick(i, mid) (the builder, or null: none) per segment.
 */
function arcBand(sx, r0, r1, y0, y1, colorOf, pick, { top = 'stud', inner = true, outer = false } = {}) {
  const a = arcPoints(sx, r0);
  const c = arcPoints(sx, r1);
  for (let i = 0; i < a.length - 1; i++) {
    const j = i + 1;
    const mid = { x: (a[i].x + c[j].x) / 2, z: (a[i].z + c[j].z) / 2 };
    const b = pick(i, mid);
    if (!b) continue;
    const color = colorOf(i, mid);
    const t = [[a[i].x, y1, a[i].z], [a[j].x, y1, a[j].z], [c[j].x, y1, c[j].z], [c[i].x, y1, c[i].z]];
    quad(b, MAT_TOP, t, [0, 1, 0], color, top === 'stud' ? t.map(studUv) : undefined);
    const wall = (p, q, s) => {
      const nx = (p.nx + q.nx) / 2;
      const nz = (p.nz + q.nz) / 2;
      const l = Math.hypot(nx, nz) || 1;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const u0 = (p.x + p.z) / (SURROUND.STUD * 4);
      const v0 = y0 / (SURROUND.BRICK_H * 2);
      const v1 = y1 / (SURROUND.BRICK_H * 2);
      const uv = [[u0, v0], [u0 + len / (SURROUND.STUD * 4), v0], [u0 + len / (SURROUND.STUD * 4), v1], [u0, v1]];
      quad(b, MAT_SIDE, [[p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z], [p.x, y1, p.z]], [(s * nx) / l, 0, (s * nz) / l], color, uv);
    };
    if (inner && y1 - y0 > 0.01) wall(a[i], a[j], -1);
    if (outer && y1 - y0 > 0.01) wall(c[i], c[j], 1);
  }
}

/** The half angle of the south gate (radians from the axis), and whether a segment i of an arc is in it. */
export const GATE_T = (Math.asin(Math.min(0.999, R.END_ZMAX / R.END_R0)) * R.GATE_SEGS) / R.END_SEG;
const inGate = (i) => Math.abs(i + 0.5 - R.END_SEG / 2) < R.GATE_SEGS / 2;

/** Which way is right for someone looking at a face with outward normal n (horizontal): (nz, -nx). */
const rightOf = (nx, nz) => [nz, -nx];

// --------------------------------------------------------------------------------------------- the adverts
// Boards and cloths of the late 1990s: bright, bold, plain words (no real brands).
const ADS = [
  ['WISŁA KRAKÓW', '#c8102e', '#ffffff'],
  ['PUCHAR UEFA', '#0f2f7a', '#ffffff'],
  ['BIAŁA GWIAZDA', '#ffffff', '#c8102e'],
  ['TELEFONIA GSM', '#f6d21f', '#111111'],
  ['KABLE I PRZEWODY', '#ffffff', '#0f2f7a'],
  ['PIWO JASNE PEŁNE', '#1a6b32', '#ffffff'],
  ['BANK MIEJSKI', '#ffffff', '#1a6b32'],
  ['RADIO SPORT FM', '#e4501b', '#ffffff'],
  ['KRAKÓW 2000', '#0f2f7a', '#f6d21f'],
  ['TS WISŁA 1906', '#ffffff', '#c8102e'],
  ['GAZETA SPORTOWA', '#ffffff', '#111111'],
  ['KOMPUTERY PC', '#2a2a2a', '#5ad1ff'],
  ['STACJA PALIW', '#d8202a', '#ffe14a'],
  ['UBEZPIECZENIA', '#ffffff', '#d8202a'],
];
const ADS_EN = { 'PUCHAR UEFA': 'UEFA CUP', 'BIAŁA GWIAZDA': 'WHITE STAR', 'TELEFONIA GSM': 'GSM PHONES' };

function adAtlas(aniso, { ch = 64, cw = 512, painted = false } = {}) {
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch * ADS.length;
  const g = cv.getContext('2d');
  ADS.forEach(([text, bg, ink], i) => {
    const y = i * ch;
    g.fillStyle = bg;
    g.fillRect(0, y, cw, ch);
    if (painted) {
      g.strokeStyle = ink;
      g.globalAlpha = 0.5;
      g.lineWidth = Math.max(3, ch * 0.035);
      g.strokeRect(ch * 0.07, y + ch * 0.07, cw - ch * 0.14, ch * 0.86);
      g.globalAlpha = 1;
    }
    const words = (isEn && ADS_EN[text]) || text;
    let lines = [words];
    let size = Math.round(ch * (painted ? 0.38 : 0.66));
    g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    if (painted && g.measureText(words).width > cw * 0.86 && words.includes(' ')) {
      const parts = words.split(' ');
      const cut = Math.ceil(parts.length / 2);
      lines = [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')];
      size = Math.round(ch * 0.3);
      g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    }
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((line, k) => {
      g.fillText(line, cw / 2, y + ch / 2 + (k - (lines.length - 1) / 2) * size * 1.12 + 1, cw * 0.9);
    });
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(0, y, cw, 2);
    g.fillRect(0, y + ch - 2, cw, 2);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** One mesh of flat ad faces: boards [{ cx, cz, y0, w, h, nx, nz, k }] (k: the atlas row), u left to right. */
function adFaces(boards, mat, name) {
  const pos = [];
  const uv = [];
  const nor = [];
  const n = ADS.length;
  for (const { cx, cz, y0, w, h, nx, nz, k } of boards) {
    const [rx, rz] = rightOf(nx, nz);
    const l = { x: cx - (rx * w) / 2 + nx * 0.02, z: cz - (rz * w) / 2 + nz * 0.02 };
    const r = { x: cx + (rx * w) / 2 + nx * 0.02, z: cz + (rz * w) / 2 + nz * 0.02 };
    const v0 = 1 - (k + 1) / n;
    const v1 = 1 - k / n;
    // (counter-clockwise seen from the front: left-bottom, right-bottom, right-top)
    const v = [
      [l.x, y0, l.z, 0, v0],
      [r.x, y0, r.z, 1, v0],
      [r.x, y0 + h, r.z, 1, v1],
      [l.x, y0, l.z, 0, v0],
      [r.x, y0 + h, r.z, 1, v1],
      [l.x, y0 + h, l.z, 0, v1],
    ];
    for (const [x, y, z, u, vv] of v) {
      pos.push(x, y, z);
      uv.push(u, vv);
      nor.push(nx, 0, nz);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

// ------------------------------------------------------------------------------------------------ the venue
export class Reymonta1998 {
  constructor({ year = 1998, maxAnisotropy = 8, low = false, coneMat = null, flareTex = null } = {}) {
    this.year = Math.max(1998, Math.min(2004, Math.round(year)));
    this.ends = endsOf(this.year);
    this.coneMat = coneMat; // the stadium's floodlight beam shader (shared: weather / dayLight scale it)
    this.flareTex = flareTex;
    this.lampK = 0;
    this.dayK = 1;
    this.low = low;
    this.rnd = mulberry(19980000 + this.year);
    this.group = new THREE.Group();
    this.group.name = `Reymonta${this.year}`;
    const aniso = Math.min(8, maxAnisotropy);
    this.tex = { stud: studTexture(aniso), brick: brickTexture(aniso) };
    // (ABS plastic: a soft highlight; the low tier keeps the cheaper matt material)
    const Plastic = low ? THREE.MeshLambertMaterial : THREE.MeshPhongMaterial;
    const shine = low ? {} : { shininess: 42, specular: 0x2a2a2a };
    this.mats = {
      top: new Plastic({ vertexColors: true, map: this.tex.stud, ...shine }),
      side: new Plastic({ vertexColors: true, map: this.tex.brick, ...shine }),
    };
    this.masts = [];
    this.boards = { far: [], near: [] }; // pitch-side boards and the stands' front cloths
    this.crestBoards = { far: [], near: [] }; // the painted boards on legs (the east stand's top)

    const far = new LegoBuilder();
    const near = new LegoBuilder();
    const side = (z) => (z < R.NEAR_Z ? near : far);
    this._ground(far, near);
    this._pitchSide(far, near, side);
    this._mainStand(near);
    this._eastStand(far);
    if (this.ends === 'terraces') this._endTerraces(side);
    else this._openEnds(far, near);
    this._corners(far, near);
    if (hasFloodlights(this.year)) this._floodlights(far, near);
    this._skyline(far, near);
    this._streets(far);

    const mk = (b, name) => {
      const mesh = new THREE.Mesh(b.geometry(), [this.mats.top, this.mats.side]);
      mesh.name = name;
      return mesh;
    };
    this.nearGroup = new THREE.Group();
    this.nearGroup.name = 'Reymonta1998Near';
    this.nearGroup.add(mk(near, 'Reymonta1998NearBricks'));
    this.group.add(mk(far, 'Reymonta1998Far'), this.nearGroup);

    this._adMeshes(aniso);
    this._boxFront(aniso);
    this._mural(aniso);
    this._aghSign(aniso);
    this._oldBoard(aniso);
    this._scoreboard();
    this._lampHeads();
    this._trees();

    this.group.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    this.setDaylight(1);
  }

  // -- the ground: a round baseplate of summer grass, the infield mown in stripes, asphalt at the stands' feet
  _ground(far, near) {
    far.ring(0, 0, 0, R.RADIUS, GY - 3, 3 - 0.08, COL.bankB, 96, 'stud');
    // the infield round the pitch overlay (|x| < 31.55, |z| < 20.45 sits above it): mown stripes across
    const X = 52;
    const stripe = 3;
    for (let x = -X; x < X; x += stripe) {
      const c = Math.round((x + X) / stripe) % 2 ? COL.grass : COL.grassB;
      far.box(x + stripe / 2, 0, stripe, 2 * (R.FRONT - 1.7), GY - 0.07, 0.04, c, { top: 'stud', sides: false });
    }
    // the asphalt strip at the foot of both long stands (where the track's outer lanes were)
    for (const s of [-1, 1]) {
      const b = s < 0 ? near : far;
      b.box(0, s * (R.FRONT - 0.85), 2 * R.MAIN_HALF + 4, 1.7, GY - 0.07, 0.05, COL.asphalt, { top: 'smooth' });
    }
  }

  // -- along the touchlines: the low boards on frames (the far ones read from the pitch, the near ones too)
  _pitchSide(far, near, side) {
    const z = 22.7;
    const w = 4.6;
    const h = 0.85;
    let k = 0;
    for (const s of [-1, 1]) {
      for (let x = -34.5 + w / 2; x <= 34.5 - w / 2 + 0.01; x += w + 0.06) {
        const b = side(s * z);
        b.box(x, s * (z + 0.12), w + 0.04, 0.2, GY, h + 0.08, COL.frame, { top: 'smooth' });
        this.boards[s < 0 ? 'near' : 'far'].push({ cx: x, cz: s * z, y0: GY + 0.06, w, h, nx: 0, nz: -s, k: (k++ * 5) % ADS.length });
      }
    }
  }

  // -- the main stand (west, near): steep rows of blue seats, yellow stairways, the red VIP seats, the blue box,
  // the colonnade along the top with the scoreboard on its roof, the fence with yellow gates in front
  _mainStand(b) {
    const D = R.ROW_D;
    const rows = R.MAIN_ROWS;
    // the front wall (its face carries the cloths)
    b.box(0, -(R.FRONT - 0.2), 2 * R.MAIN_HALF, 0.4, GY, R.WALL_H, COL.concreteDark, { top: 'smooth' });
    for (let x = -R.MAIN_HALF + 2.2; x < R.MAIN_HALF - 2; x += 4.4) {
      if (Math.abs(x) < R.VIP_HALF) continue;
      this.boards.near.push({ cx: x, cz: -(R.FRONT - 0.4), y0: GY + 0.12, w: 4.2, h: R.WALL_H - 0.22, nx: 0, nz: 1, k: Math.floor(this.rnd() * ADS.length) });
    }
    for (let r = 0; r < rows; r++) {
      const L = mainRowHalf(r);
      const z0 = rowZ(r);
      const zc = -(z0 + D / 2);
      const y1 = rowY(r + 1);
      // cut the row at the aisles: [x0, x1, kind]
      const cuts = [-L, ...R.MAIN_AISLES.filter((a) => Math.abs(a) < L - 0.7).flatMap((a) => [a - 0.6, a + 0.6]), L];
      for (let i = 0; i < cuts.length - 1; i++) {
        const x0 = cuts[i];
        const x1 = cuts[i + 1];
        if (x1 - x0 < 0.05) continue;
        const aisle = i % 2 === 1;
        const xc = (x0 + x1) / 2;
        const inVip = Math.abs(xc) < R.VIP_HALF;
        if (inVip && r >= R.LOUNGE_ROW) {
          // under the lounge: its carpeted floor
          b.box(xc, zc, x1 - x0, D, GY, rowY(R.LOUNGE_ROW) - GY, COL.carpet, { top: 'smooth' });
          continue;
        }
        const loge = !aisle && inVip && r >= R.VIP_ROW;
        const vip = !aisle && inVip && r >= 2;
        const top = aisle ? COL.aisle : r % 2 ? COL.concrete : COL.concreteB;
        b.box(xc, zc, x1 - x0, D, GY, y1 - GY, top, { top: 'stud' });
        if (!aisle) {
          // the row of seats: a pan and a back (blue, the VIP sector red)
          // (the loge: upholstered armchairs, taller backs)
          const pan = loge ? COL.loge : vip ? COL.vip : r % 3 ? COL.seat : COL.seatB;
          b.box(xc, -(z0 + D * 0.55), x1 - x0 - 0.1, D * 0.62, y1, loge ? 0.2 : 0.14, pan, { top: loge ? 'smooth' : 'stud' });
          b.box(xc, -(z0 + D * 0.92), x1 - x0 - 0.1, loge ? 0.18 : 0.14, y1, loge ? 0.66 : 0.48, loge ? COL.logeBack : vip ? COL.vipBack : COL.seatBack, { top: 'smooth' });
        } else {
          // the stairway's step nosing
          b.box(xc, -(z0 + 0.06), x1 - x0, 0.12, y1, 0.04, 0xd9a90f, { top: 'smooth', sides: false });
        }
      }
      // the stepped end walls (each row's ends: concrete)
      for (const s of [-1, 1]) b.box(s * (L + 0.25), zc, 0.5, D, GY, y1 - GY + 0.5, COL.concreteDark, { top: 'smooth' });
    }
    // the VIP sector's railing round the red seats, the box above them
    b.box(0, -(rowZ(2) - 0.05), 2 * R.VIP_HALF - 1.2, 0.1, rowY(2), 0.9, COL.frame, { top: 'smooth' });
    // the top: a walkway, then the colonnade
    const top = rowY(rows);
    const zTop = rowZ(rows);
    const L = mainRowHalf(rows - 1);
    const C = R.COLONNADE;
    b.box(0, -(zTop + C.DEPTH / 2), 2 * L + 1, C.DEPTH, GY, top - GY, COL.concreteB, { top: 'smooth' });
    b.box(0, -(zTop + 0.05), 2 * L, 0.1, top, 1.0, COL.frame, { top: 'smooth' }); // the railing in front of it
    const colTop = top + C.H;
    for (let x = -L + 0.5; x <= L - 0.5 + 0.01; x += C.STEP) {
      if (Math.abs(x) < R.VIP_HALF + 0.3) continue;
      for (const dz of [0.5, C.DEPTH - 0.45]) {
        b.box(x, -(zTop + dz), C.COL, C.COL, top, C.H, COL.cream, { top: false });
        b.box(x, -(zTop + dz), C.COL + 0.18, C.COL + 0.18, top, 0.3, COL.creamDark, { top: false }); // the plinths
      }
    }
    // the beam over the columns (a cornice along its front), its underside so the camera looking up sees a ceiling
    for (const s of [-1, 1]) {
      const x0 = s * (R.VIP_HALF + 0.3);
      const x1 = s * (L + 0.2);
      const xc = (x0 + x1) / 2;
      const w = Math.abs(x1 - x0);
      b.box(xc, -(zTop + C.DEPTH / 2), w, C.DEPTH + 0.3, colTop, C.BEAM, COL.cream, { top: 'smooth', roof: COL.roof });
      b.box(xc, -(zTop - 0.12), w, 0.2, colTop + C.BEAM - 0.32, 0.32, COL.creamDark, { top: 'smooth' });
      quad(b, MAT_TOP, [[x0, colTop, -zTop + 0.15], [x1, colTop, -zTop + 0.15], [x1, colTop, -(zTop + C.DEPTH + 0.15)], [x0, colTop, -(zTop + C.DEPTH + 0.15)]], [0, -1, 0], COL.creamDark);
      // the stairs down the stand's ends
      b.box(s * (L + 1.3), -(zTop + C.DEPTH / 2), 1.6, C.DEPTH, GY, top - GY - 0.3, COL.concreteDark, { top: 'stud' });
    }
    this._vipBox(b);
    this._backFacade(b, L, zTop + C.DEPTH, top);
    // the fence on the grass in front: posts, two rails, a yellow gate at each stairway
    const zf = -(R.FRONT - 1.75);
    b.box(0, zf, 2 * R.MAIN_HALF, 0.07, GY + 1.85, 0.08, COL.fence, { top: 'smooth' });
    b.box(0, zf, 2 * R.MAIN_HALF, 0.07, GY + 0.95, 0.07, COL.fence, { top: 'smooth' });
    for (let x = -R.MAIN_HALF; x <= R.MAIN_HALF + 0.01; x += 2.2) b.box(x, zf, 0.1, 0.1, GY, 1.95, COL.fence, { top: 'smooth' });
    for (const a of R.MAIN_AISLES) b.box(a, zf - 0.04, 1.8, 0.06, GY + 0.1, 1.7, COL.gate, { top: 'smooth' });
  }

  // -- the VIP box (the photos of 1998-2004): over the loge's armchairs a blue canopy leaning out to the pitch on
  // steel posts (its face with the white star: _boxFront), under it the glazed lounge set back (real panes in light
  // frames, a press desk and two rows of chairs inside, lamps in the ceiling), light side walls, the roof back to
  // the colonnade's back
  _vipBox(b) {
    const V = vipBox();
    const { BW, zl, zc0, zc1, zg, zw, zb, yf, yg, yt } = V;
    const h = BW / 2;
    // the canopy and the roof (open underneath: the soffit below), the lean's sliver on top
    b.box(0, -(zc0 + zb) / 2, BW, zb - zc0, yg, yt - yg, COL.box, { top: 'smooth', roof: COL.roof });
    quad(b, MAT_TOP, [[-h, yt, -zc1], [h, yt, -zc1], [h, yt, -zc0], [-h, yt, -zc0]], [0, 1, 0], COL.roof);
    quad(b, MAT_TOP, [[-h, yg, -zc0], [h, yg, -zc0], [h, yg, -zw], [-h, yg, -zw]], [0, -1, 0], COL.ceiling);
    b.box(0, -(zc0 - 0.06), BW + 0.3, 0.3, yt - 0.02, 0.28, COL.boxDark, { top: 'smooth' }); // the coping
    // behind the lounge: solid to the back, the lounge's back wall its face
    b.box(0, -(zw + zb) / 2, BW, zb - zw, yf, yg - yf, COL.wall, { top: false });
    b.box(0, -(zb - 0.1), BW, 0.2, GY, yt - GY, COL.box, { top: false });
    // the side walls, light, from the canopy's foot to the back, with the lean's wedge on their outer faces
    for (const s of [-1, 1]) {
      const x = s * (h + 0.2);
      b.box(x, -(zc0 + zb) / 2, 0.4, zb - zc0, GY, yt - GY, COL.boxSide, { top: 'smooth' });
      const xo = s * (h + 0.4);
      quad(b, MAT_SIDE, [[xo, yg, -zc0], [xo, yt, -zc1], [xo, yt, -zc0], [xo, yt, -zc0]], [s, 0, 0], COL.boxSide);
      const xi = s * h;
      quad(b, MAT_SIDE, [[xi, yg, -zc0], [xi, yt, -zc1], [xi, yt, -zc0], [xi, yt, -zc0]], [-s, 0, 0], COL.boxSide);
    }
    // the steel posts under the canopy's front edge, the beam along it, the loge's front rail
    const yl = rowY(R.VIP_ROW);
    for (const x of [-h + 0.45, -3.2, 3.2, h - 0.45]) b.box(x, -zc0 - 0.12, 0.24, 0.24, yl, yg - yl, COL.steel, { top: false });
    b.box(0, -zc0 - 0.12, BW, 0.32, yg - 0.38, 0.38, COL.steel, { top: 'smooth' });
    b.box(0, -(zl - 0.08), BW - 0.2, 0.07, yl + 0.86, 0.08, COL.steel, { top: 'smooth' });
    for (let x = -h + 0.6; x <= h - 0.5; x += 1.6) b.box(x, -(zl - 0.08), 0.06, 0.06, yl, 0.9, COL.steel, { top: false });
    // the glass wall's frames (the panes: _boxFront): a sill, a head, a transom, mullions
    const zf = -zg + 0.07;
    b.box(0, zf, BW, 0.16, yf, 0.32, COL.mullion, { top: 'smooth' });
    b.box(0, zf, BW, 0.16, yg - 0.2, 0.2, COL.mullion, { top: false });
    b.box(0, zf, BW, 0.12, yf + (yg - yf) * 0.74, 0.12, COL.mullion, { top: 'smooth' });
    for (let k = 0; k <= 8; k++) b.box(-h + (k * BW) / 8, zf, 0.16, 0.16, yf, yg - yf, COL.mullion, { top: false });
    // inside: the press desk along the glass, two rows of chairs (the back one a step up)
    b.box(0, -(zg + 0.55), BW - 1.2, 0.55, yf, 0.78, COL.wall, { top: 'smooth' });
    b.box(0, -(zg + 2.3 + (R.LOUNGE_D - 2.3) / 2), BW, R.LOUNGE_D - 2.3, yf, 0.42, COL.carpet, { top: 'smooth' });
    for (const [dz, dy] of V.chairs) {
      for (let x = -h + 1.2; x <= h - 1.1; x += 1.4) {
        b.box(x, -(zg + dz - 0.05), 0.8, 0.58, yf + dy, 0.45, COL.chair, { top: 'smooth' });
        b.box(x, -(zg + dz + 0.3), 0.8, 0.12, yf + dy + 0.45, 0.62, COL.chair, { top: 'smooth' });
      }
    }
    this.vip = V;
  }

  // -- the stand's back (the photo from Reymonta street, 1998): a white building with rows of windows and blue
  // doors on a grey plinth, a cornice and a balustrade along its top under the colonnade's back row of columns,
  // brick steps up to the main entrance in the middle
  _backFacade(b, L, zb, top) {
    const z = -zb - 0.04; // (just proud of the stand's back)
    const w = 2 * L + 1;
    b.box(0, z + 0.02, w, 0.08, GY, top - GY, COL.facade, { top: false });
    b.box(0, z - 0.06, w + 0.2, 0.3, GY, 0.9, COL.plinth, { top: 'smooth' });
    b.box(0, z - 0.1, w + 0.3, 0.4, top - 0.45, 0.45, COL.facade, { top: 'smooth' }); // the cornice
    b.box(0, z + 0.1, w, 0.25, top, 0.85, COL.facade, { top: 'smooth' }); // the balustrade between the columns
    const fh = (top - 1.4) / R.BACK_FLOORS;
    for (let f = 0; f < R.BACK_FLOORS; f++) {
      const y0 = GY + 1.2 + f * fh;
      for (let x = -L + 2; x <= L - 1.5; x += 3.1) {
        if (f === 0 && Math.abs(x) < 9) continue; // the entrance
        const door = f === 0 && Math.round((x + L) / 3.1) % 5 === 2;
        const wh = door ? 2.3 : fh * 0.5;
        const wy = door ? GY + 0.9 : y0 + fh * 0.22;
        b.box(x, z - 0.06, door ? 1.2 : 1.25, 0.1, wy, wh, door ? COL.door : COL.window, { top: false });
        if (!door) b.box(x, z - 0.1, 1.5, 0.18, wy - 0.12, 0.12, COL.plinth, { top: 'smooth' }); // the sill
      }
    }
    // the main entrance: three glass doors in a frame, the brick steps up to it
    b.box(0, z - 0.06, 14, 0.1, GY + 0.9, 3.1, COL.window, { top: false });
    for (let x = -6; x <= 6; x += 3) b.box(x, z - 0.11, 0.25, 0.12, GY + 0.9, 3.1, COL.facade, { top: false });
    b.box(0, z - 0.11, 14.4, 0.14, GY + 3.95, 0.3, COL.facade, { top: 'smooth' });
    for (let k = 0; k < 3; k++) b.box(0, z - 0.6 - (2 - k) * 0.8, 18 - k * 1.4, 1.2 + (2 - k) * 1.6, GY, 0.3 * (k + 1), COL.brick, { top: 'stud' });
  }

  // -- the east stand (far): eight blocks of blue seats between yellow stairways, boards on legs along the top,
  // a cream tower at each end, the bank down behind it
  _eastStand(b) {
    const D = R.ROW_D;
    const rows = R.EAST_ROWS;
    const L = R.EAST_HALF;
    b.box(0, R.FRONT - 0.2, 2 * L + 1.2, 0.4, GY, R.WALL_H, COL.concreteDark, { top: 'smooth' });
    for (let x = -L + 2.25; x < L - 2; x += 4.5) {
      this.boards.far.push({ cx: x, cz: R.FRONT - 0.4, y0: GY + 0.12, w: 4.3, h: R.WALL_H - 0.22, nx: 0, nz: -1, k: Math.floor(this.rnd() * ADS.length) });
    }
    for (let r = 0; r < rows; r++) {
      const z0 = rowZ(r);
      const zc = z0 + D / 2;
      const y1 = rowY(r + 1);
      const cuts = R.EAST_AISLES.flatMap((a) => [a - 0.6, a + 0.6]);
      for (let i = 0; i < cuts.length - 1; i++) {
        const x0 = cuts[i];
        const x1 = cuts[i + 1];
        const aisle = i % 2 === 0;
        const xc = (x0 + x1) / 2;
        b.box(xc, zc, x1 - x0, D, GY, y1 - GY, aisle ? COL.aisle : r % 2 ? COL.concrete : COL.concreteB, { top: 'stud' });
        if (aisle) {
          b.box(xc, z0 + 0.06, x1 - x0, 0.12, y1, 0.04, 0xd9a90f, { top: 'smooth', sides: false });
          continue;
        }
        b.box(xc, z0 + D * 0.55, x1 - x0 - 0.1, D * 0.62, y1, 0.14, r % 3 ? COL.seat : COL.seatB, { top: 'stud' });
        b.box(xc, z0 + D * 0.92, x1 - x0 - 0.1, 0.14, y1, 0.48, COL.seatBack, { top: 'smooth' });
      }
    }
    // the top: a walkway with its railing, the boards on legs, then the bank down to the park
    const top = rowY(rows);
    const zTop = rowZ(rows);
    this.eastTop = { y: top, z: zTop };
    b.box(0, zTop + 0.9, 2 * L + 1.2, 1.8, GY, top - GY, COL.concreteB, { top: 'smooth' });
    b.box(0, zTop + 0.05, 2 * L, 0.1, top, 0.95, COL.frame, { top: 'smooth' });
    const H = R.CREST_BOARD_H;
    const bw = 4.6;
    let k = 3;
    for (let x = -L + 1.2 + bw / 2; x <= L - 1.2 - bw / 2 + 0.01; x += bw + 0.3) {
      const zc = zTop + 1.35;
      const yb = top + 0.95;
      b.box(x, zc + 0.08, bw + 0.08, 0.1, yb - 0.06, H + 0.12, COL.frame, { top: 'smooth' });
      for (const s of [-1, 1]) b.box(x + s * (bw / 2 - 0.4), zc + 0.2, 0.14, 0.14, top, yb - top, COL.mastDark, { top: false });
      this.crestBoards.far.push({ cx: x, cz: zc, y0: yb, w: bw, h: H, nx: 0, nz: -1, k: k++ % ADS.length });
    }
    for (let i = 0; i < 6; i++) {
      const z = zTop + 1.8 + i * 1.5;
      this._bankBox(b, 0, z + 0.75, 2 * L + 1.2 + i * 1.2, 1.5, GY, (top - GY) * (1 - (i + 1) / 6.3), i % 2 ? COL.bank : COL.bankB, { top: 'stud' });
    }
    // the ends: no walls, the stand sits on the bank, its grass falling away sideways from each row's end
    for (const s of [-1, 1]) {
      for (let r = 0; r <= rows; r++) {
        const z0 = r < rows ? rowZ(r) : zTop;
        const d = r < rows ? D : 1.8;
        const y1 = r < rows ? rowY(r + 1) : top;
        for (let j = 0; j < 6; j++) {
          const h = (y1 - GY) * (1 - (j + 1) / 6.3);
          this._bankBox(b, s * (L + 0.6 + 0.65 + j * 1.3), z0 + d / 2, 1.3, d, GY - 0.01, h + 0.01, (j + r) % 2 ? COL.bank : COL.bankB, { top: 'stud' });
        }
      }
    }
    // the towers: behind the stand's top near each end, rising over the back rows (the 2000s photos) - cream, a
    // band of dark windows at the top, a flat roof with an overhang, an ad panel on the face over the boards
    for (const s of [-1, 1]) {
      const x = s * (L - R.TOWER_IN);
      const zc = zTop + 1.8 + R.TOWER / 2 + 0.3;
      const T = R.TOWER;
      b.box(x, zc, T, T, GY, R.TOWER_H - GY, COL.tower, { top: 'smooth' });
      b.box(x, zc - T / 2 - 0.03, T - 0.5, 0.08, R.TOWER_H - 1.8, 1.2, COL.window, { top: false });
      b.box(x + s * (T / 2 + 0.03), zc, 0.08, T - 0.5, R.TOWER_H - 1.8, 1.2, COL.window, { top: false });
      b.box(x, zc, T + 0.55, T + 0.55, R.TOWER_H, 0.32, COL.creamDark, { top: 'smooth', roof: COL.roof });
      b.box(x, zc, 0.12, 0.12, R.TOWER_H + 0.32, 2.4, COL.mastDark, { top: false }); // the aerial
      // the ad panel on the face (painted), framed
      const ya = top + H + 1.1;
      b.box(x, zc - T / 2 - 0.06, T - 0.4, 0.1, ya - 0.15, 2.6, COL.frame, { top: 'smooth' });
      this.crestBoards.far.push({ cx: x, cz: zc - T / 2 - 0.12, y0: ya, w: T - 0.7, h: 2.3, nx: 0, nz: -1, k: s < 0 ? 0 : 9 });
      // the left one seen from the pitch: the painted mural on its side wall, facing the left goal (_mural)
      // (low on the wall, just over the bank behind the stand)
      if (s > 0) this.muralSpot = { x: x + T / 2 + 0.02, z: zc, y0: top - 1.1, w: T - 0.5, h: (T - 0.5) * 1.5 };
    }
  }

  // -- 1998: the old curved terraces behind both goals (concrete, standing), the portico at the north end, the
  // gate between two pavilions at the south end
  _endTerraces(side) {
    const rows = R.END_ROWS;
    const pick = (sx) => (i, mid) => (sx < 0 && inGate(i) ? null : side(mid.z));
    for (const sx of [-1, 1]) {
      // the front wall (the cloths on it), the walkway
      arcBand(sx, R.END_R0 - 1.7, R.END_R0 - 1.2, GY - 0.01, GY + R.WALL_H, () => COL.concreteDark, pick(sx), { top: 'smooth', outer: true });
      arcBand(sx, R.END_R0 - 1.2, R.END_R0, GY - 0.01, GY + 0.04, () => COL.asphalt, pick(sx), { top: 'smooth', inner: false });
      for (let r = 0; r < rows; r++) {
        const r0 = R.END_R0 + r * R.ROW_D;
        const y1 = GY + 0.55 + (r + 1) * 0.42;
        arcBand(sx, r0, r0 + R.ROW_D, GY - 0.01, y1, (i) => (i % 6 === 3 ? COL.aisle : r % 2 ? COL.concrete : COL.stepDark), pick(sx));
        // a crush barrier every third row
        if (r % 3 === 2) arcBand(sx, r0 + 0.1, r0 + 0.18, y1, y1 + 0.95, () => COL.fence, (i, mid) => (i % 3 === 1 ? null : pick(sx)(i, mid)), { top: 'smooth', outer: true });
      }
      const rTop = R.END_R0 + rows * R.ROW_D;
      const yTop = GY + 0.55 + rows * 0.42;
      arcBand(sx, rTop, rTop + 0.3, GY - 0.01, yTop + 0.95, () => COL.concreteDark, pick(sx), { top: 'smooth', outer: true });
      for (let k = 0; k < 6; k++) {
        const bank = [sx, rTop + 0.3 + k * 1.5, rTop + 0.3 + (k + 1) * 1.5, GY - 0.01, yTop - (k * yTop) / 6.2];
        arcBand(...bank, () => (k % 2 ? COL.bank : COL.bankB), pick(sx), { inner: false, outer: k === 5 });
        (this._banks ||= []).push({ arc: bank, pick: pick(sx), outer: k === 5 }); // (its snow: setFrozen)
      }
      // the end walls where the arc stops (facing the corners)
      const a = Math.asin(Math.min(0.999, R.END_ZMAX / R.END_R0));
      for (const sz of [-1, 1]) {
        const P = (r, y) => [sx * (R.END_CX + Math.cos(a) * r), y, sz * Math.sin(a) * r];
        const nn = [sx * -Math.sin(a), 0, sz * Math.cos(a)];
        const l = Math.hypot(nn[0], nn[2]);
        quad(side(sz * 20), MAT_SIDE, [P(R.END_R0 - 1.7, GY), P(rTop + 9.3, GY), P(rTop + 0.3, yTop + 0.95), P(R.END_R0, GY + 0.6)], [nn[0] / l, 0, nn[2] / l], COL.concreteDark);
      }
      // cloths along the front wall
      const pts = arcPoints(sx, R.END_R0 - 1.75);
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i];
        const q = pts[i + 1];
        const cz = (p.z + q.z) / 2;
        if (sx < 0 && inGate(i)) continue;
        const cx = (p.x + q.x) / 2;
        const nl = Math.hypot(p.nx + q.nx, p.nz + q.nz) || 1;
        this.boards[cz < R.NEAR_Z ? 'near' : 'far'].push({ cx, cz, y0: GY + 0.14, w: Math.hypot(q.x - p.x, q.z - p.z) - 0.2, h: R.WALL_H - 0.26, nx: -(p.nx + q.nx) / nl, nz: -(p.nz + q.nz) / nl, k: (i * 3 + (sx > 0 ? 1 : 6)) % ADS.length });
      }
    }
    // the north portico: two rows of cream columns under a beam, straight across the top of the curve
    const far = side(0);
    const x = R.END_CX + R.END_R0 + rows * R.ROW_D + 0.6;
    const y = GY + 0.55 + rows * 0.42;
    const h = 6.2;
    far.box(x + 2.4, 0, 5.2, 30, GY, y - GY, COL.concreteB, { top: 'smooth' });
    for (let z = -13; z <= 13.01; z += 2.6) {
      for (const dx of [0.6, 4.2]) far.box(x + dx, z, 0.6, 0.6, y, h, COL.cream, { top: false });
    }
    far.box(x + 2.4, 0, 5.4, 30.4, y + h, 0.95, COL.cream, { top: 'smooth', roof: COL.roof });
    quad(far, MAT_TOP, [[x, y + h, -15], [x + 4.8, y + h, -15], [x + 4.8, y + h, 15], [x, y + h, 15]], [0, -1, 0], COL.creamDark);
    for (const s of [-1, 1]) far.box(x + 2.4, s * 15.8, 5.4, 1.6, y, h + 0.95, COL.creamDark, { top: 'smooth' });
    // the south gate: the way in cut through the terraces (side walls), two cream pillars and a lintel with the
    // club's name over it on the crest, asphalt down to the pitch
    const rTop = R.END_R0 + rows * R.ROW_D;
    const yTop = GY + 0.55 + rows * 0.42;
    const rIn = R.END_R0 - 1.7;
    const rOut = rTop + 9.3;
    for (const sz of [-1, 1]) {
      const t = sz * GATE_T;
      const P = (r, y) => [-(R.END_CX + Math.cos(t) * r), y, Math.sin(t) * r];
      const b = side(sz * 20);
      quad(b, MAT_SIDE, [P(rIn, GY), P(rOut, GY), P(rTop + 0.3, yTop + 0.95), P(rIn, GY + R.WALL_H)], [-Math.sin(GATE_T), 0, -sz * Math.cos(GATE_T)], COL.concreteDark);
      const tp = sz * (GATE_T + 0.03);
      const rp = rTop + 0.9;
      b.box(-(R.END_CX + Math.cos(tp) * rp), Math.sin(tp) * rp, 1.1, 1.1, GY, yTop + 4.2 - GY, COL.cream, { top: 'smooth' });
    }
    const rp = rTop + 0.9;
    const zp = Math.sin(GATE_T + 0.03) * rp;
    const xl = -(R.END_CX + Math.cos(GATE_T + 0.03) * rp);
    far.box(xl, 0, 1.2, 2 * zp + 1.1, yTop + 4.2, 1.15, COL.cream, { top: 'smooth', roof: COL.roof });
    this.boards.far.push({ cx: xl + 0.6, cz: 0, y0: yTop + 4.32, w: 2 * zp - 0.4, h: 0.9, nx: 1, nz: 0, k: 9 });
    far.box(-(R.END_CX + (rIn + rOut) / 2), 0, rOut - rIn, 2 * zp + 1, GY - 0.07, 0.06, COL.asphalt, { top: 'smooth' });
  }

  // -- 1999 on: the hills behind the goals gone - grass, a straight row of boards and a fence
  _openEnds(far, near) {
    const X = R.END_BOARD_X;
    let k = 2;
    for (const sx of [-1, 1]) {
      for (let z = -19.5; z < 19.5; z += 4.7) {
        const zc = z + 2.3;
        const b = zc < R.NEAR_Z ? near : far;
        b.box(sx * (X + 0.12), zc, 0.2, 4.64, GY, 0.93, COL.frame, { top: 'smooth' });
        this.boards[zc < R.NEAR_Z ? 'near' : 'far'].push({ cx: sx * X, cz: zc, y0: GY + 0.06, w: 4.6, h: 0.85, nx: -sx, nz: 0, k: k++ % ADS.length });
      }
      // the fence further back, then the bare ground where the terraces stood
      for (const s of [-1, 1]) {
        const b = s < 0 ? near : far;
        b.box(sx * 44, s * 12, 0.07, 24, GY + 1.9, 0.08, COL.fence, { top: 'smooth' });
        for (let z = 0.5; z <= 24; z += 2.2) b.box(sx * 44, s * z, 0.1, 0.1, GY, 2.0, COL.fence, { top: 'smooth' });
      }
      // the worn ground where the track ran round the end
      far.box(sx * 46, 0, 3.6, 40, GY - 0.07, 0.05, 0x958a73, { top: 'stud', sides: false });
    }
    this._portico(far);
    this._pavilions(far);
  }

  // -- 1999 on, north end (+x): the 1979 portico left standing on its own: a low apron, two rows of square
  // columns, end bays walled in brick to half height, the entablature and a cornice, the old scoreboard on the roof
  // (WISŁA | GOŚCIE between two ad panels, on legs)
  _portico(b) {
    const x = R.PORTICO_X;
    const D = R.PORTICO_D;
    const half = R.PORTICO_HALF;
    const h = R.COLUMN_H;
    const y = GY + 0.4;
    const roof = y + h;
    b.box(x + D / 2, 0, D + 0.4, 2 * half + 0.4, GY - 0.05, y - GY + 0.05, COL.concreteB, { top: 'stud' });
    for (const s of [-1, 1]) {
      // the end bays: paired piers, brick to half height between them
      for (const z of [half - 3.6, half - 0.4]) b.box(x + D / 2, s * z, D - 0.2, 0.8, y, h, COL.cream, { top: false });
      b.box(x + D / 2, s * (half - 2), D - 0.4, 2.4, y, 2.4, COL.brick, { top: 'smooth' });
      b.box(x + D / 2, s * (half - 2), D - 0.1, 2.8, y + 2.4, 0.25, COL.creamDark, { top: 'smooth' });
    }
    for (let k = -5; k <= 5; k++) {
      for (const dx of [0.55, D - 0.55]) {
        b.box(x + dx, k * 2.3, 0.6, 0.5, y, h, COL.cream, { top: false });
        b.box(x + dx, k * 2.3, 0.76, 0.68, roof - 0.48, 0.48, COL.creamDark, { top: false });
      }
    }
    b.box(x + D / 2, 0, D + 0.1, 2 * half + 0.2, roof - 0.35, 1.04, COL.creamDark, { top: 'stud', roof: COL.roof });
    quad(b, MAT_TOP, [[x - 0.05, roof - 0.35, -half - 0.1], [x + D + 0.05, roof - 0.35, -half - 0.1], [x + D + 0.05, roof - 0.35, half + 0.1], [x - 0.05, roof - 0.35, half + 0.1]], [0, -1, 0], COL.creamDark);
    b.box(x + D / 2, 0, D + 0.55, 2 * half + 0.7, roof + 0.69, 0.22, COL.cream, { top: 'stud', roof: COL.roof });
    // the old scoreboard: legs, a black board in the middle, an ad panel either side
    const yb = roof + 0.91;
    const bx = x + D / 2;
    for (const z of [-5.6, -1.9, 1.9, 5.6]) b.box(bx, z, 0.25, 0.25, yb, 1.1, COL.frame, { top: false });
    b.box(bx + 0.12, 0, 0.18, 11.6, yb + 1.0, 2.7, COL.frame, { top: 'smooth' });
    for (const s of [-1, 1]) this.crestBoards.far.push({ cx: bx, cz: s * 3.85, y0: yb + 1.15, w: 3.5, h: 2.4, nx: -1, nz: 0, k: s < 0 ? 5 : 6 });
    this.oldBoardSpot = { x: bx - 0.02, y: yb + 1.15 + 1.2, w: 3.6, h: 2.4 };
  }

  // -- 1999 on, south end (-x): the two 1979 pavilions either side of where the gate was: a plinth, six square
  // columns, a low wall at the back, a flat roof with a cornice (the visitors' little stand left out)
  _pavilions(b) {
    const h = R.COLUMN_H;
    const y = GY + 0.5;
    const roof = y + h;
    for (const s of [-1, 1]) {
      const cx = -R.PAVILION_X;
      const cz = s * R.PAVILION_Z;
      b.box(cx, cz, 5.9, 6.9, GY - 0.05, y - GY + 0.05, COL.concreteB, { top: 'stud' });
      for (const dz of [-2.7, 0, 2.7]) for (const dx of [-2.2, 2.2]) b.box(cx + dx, cz + dz, 0.7, 0.64, y, h, COL.cream, { top: false });
      b.box(cx - 2.2, cz, 0.3, 5.4, y, 2.1, COL.cream, { top: 'smooth' }); // the low wall at the back
      b.box(cx, cz, 5.4, 6.3, roof - 0.12, 0.82, COL.creamDark, { top: 'stud', roof: COL.roof });
      quad(b, MAT_TOP, [[cx - 2.7, roof - 0.12, cz - 3.15], [cx + 2.7, roof - 0.12, cz - 3.15], [cx + 2.7, roof - 0.12, cz + 3.15], [cx - 2.7, roof - 0.12, cz + 3.15]], [0, -1, 0], COL.creamDark);
      b.box(cx, cz, 5.9, 6.8, roof + 0.7, 0.25, COL.cream, { top: 'stud', roof: COL.roof });
    }
  }

  // -- the corners between the long stands and the ends: grass banks stepping up
  _corners(far, near) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const b = sz < 0 ? near : far;
        for (let k = 0; k < 5; k++) {
          const w = 9 - k * 1.4;
          this._bankBox(b, sx * (46 + k * 0.6), sz * (28 + k * 0.9), w, w * 0.9, GY - 0.05, 0.5 + k * 0.55, k % 2 ? COL.bank : COL.bankB, { top: 'stud', rot: sx * sz * 0.5 });
        }
      }
    }
  }

  /** A box of a grass bank (wał), remembered for the snow over it on the frozen pitch (setFrozen). */
  _bankBox(b, ...args) {
    (this._banks ||= []).push({ box: args });
    b.box(...args);
  }

  // -- the floodlights: four slender grey masts, a lattice head of lamps on each (_lampHeads)
  _floodlights(far, near) {
    for (const [x, z] of R.MASTS) {
      const b = z < 0 ? near : far;
      const headY = GY + R.MAST_H;
      b.box(x, z, 1.8, 1.8, GY, 0.7, COL.concreteDark, { top: 'smooth' });
      const seg = 10;
      for (let k = 0; k < seg; k++) {
        const y0 = GY + 0.7 + (k * (headY - GY - 0.7)) / seg;
        const h = (headY - GY - 0.7) / seg + 0.02;
        const w = 0.95 - (k / seg) * 0.45;
        b.box(x, z, w, w, y0, h, COL.mast, { top: false });
        b.box(x, z, w, w, y0, h, COL.mast, { top: false, rot: Math.PI / 4 });
      }
      // the service platform under the head
      const toC = Math.atan2(-x, -z);
      b.box(x, z, 2.2, 2.2, headY - 0.4, 0.22, COL.mastDark, { top: 'smooth', rot: toC });
      this.masts.push({ x, z, headY, near: z < 0 });
    }
  }

  // -- the city: the AGH blocks behind the main stand, flats on the skyline, the swimming pool
  _skyline(far, near) {
    const blocks = [
      // x, z, w, d, h
      [-60, -95, 34, 14, 22], // the tall office block over the main stand's south end
      [-15, -120, 50, 12, 15],
      [45, -110, 40, 14, 18],
      [95, -70, 14, 40, 12],
      [-110, -40, 14, 46, 14],
      [170, 40, 14, 44, 11],
    ];
    for (const [x, z, w, d, h] of blocks) {
      const b = z < -60 ? near : far;
      b.box(x, z, w, d, GY - 0.05, h, COL.block, { top: 'smooth', roof: COL.roof });
      const along = w > d;
      for (let y = GY + 2.2; y < h - 1; y += 2.8) {
        if (along) {
          b.box(x, z - d / 2 - 0.03, w - 1.6, 0.06, y, 1.1, COL.window, { top: false });
          b.box(x, z + d / 2 + 0.03, w - 1.6, 0.06, y, 1.1, COL.window, { top: false });
        } else {
          b.box(x - w / 2 - 0.03, z, 0.06, d - 1.6, y, 1.1, COL.window, { top: false });
          b.box(x + w / 2 + 0.03, z, 0.06, d - 1.6, y, 1.1, COL.window, { top: false });
        }
      }
    }
  }

  // -- Reymonta across the north end, Reymana along the east stand's bank, the AGH block across Reymonta
  _streets(b) {
    const W = R.STREET_W;
    const X = R.REYMONTA_X;
    const Z = R.REYMANA_Z;
    const P = 2.6; // the pavements' width
    const y = GY - 0.07;
    const z0 = -140;
    const z1 = R.REYMONTA_END; // Reymonta runs on past the junction, along the park
    const x0 = -140;
    const xw = X - W / 2; // Reymonta's kerb on the stadium's side (Reymana ends at it: a T-junction)
    // the asphalt (smooth road plates)
    b.box(X, (z0 + z1) / 2, W, z1 - z0, y, 0.06, COL.road, { top: 'smooth', tile: true });
    b.box((x0 + xw) / 2, Z, xw - x0, W, y, 0.06, COL.road, { top: 'smooth', tile: true });
    // the pavements and kerbs: the far side of Reymonta unbroken; the near side broken by Reymana's mouth, the corners
    // squared off where the two pavements meet
    const pave = (x, z, w, d) => b.box(x, z, w, d, y, 0.2, COL.pavement, { top: 'stud' });
    const xp = X + W / 2 + P / 2;
    pave(xp, (z0 + z1) / 2, P, z1 - z0);
    const xn = xw - P / 2;
    const zs = Z - W / 2; // Reymana's kerb on the stadium's side
    const zp = Z + W / 2; // ...and on the park's
    pave(xn, (z0 + zs - P) / 2, P, zs - P - z0); // Reymonta's near pavement up to the corner...
    pave(xn, (zp + P + z1) / 2, P, z1 - zp - P); // ...and on along the park past the junction
    pave((x0 + xw) / 2, zs - P / 2, xw - x0, P); // Reymana's pavements, round the corners to Reymonta's
    pave((x0 + xw) / 2, zp + P / 2, xw - x0, P);
    // the markings: the dashed middle lines (not across the junction), a stop line where Reymana meets Reymonta, and
    // zebra crossings over Reymana's mouth and over Reymonta on both sides of it
    const mark = (x, z, w, d) => b.box(x, z, w, d, y + 0.06, 0.02, COL.roadLine, { top: 'smooth', tile: true, sides: false });
    for (let z = z0 + 2; z < zs - 4.5; z += 4) mark(X, z, 0.22, 2);
    for (let z = zp + 6.5; z < z1 - 2; z += 4) mark(X, z, 0.22, 2);
    for (let x = x0 + 2; x < xw - 6.5; x += 4) mark(x, Z, 2, 0.22);
    mark(xw - 4.6, Z - W / 4, 0.4, W / 2 - 0.3); // the stop line (the lane into the junction)
    const zebra = (cx, cz, along, len) => {
      // stripes across the road: along = the road runs along z (the stripes along x)
      const n = Math.floor(len / 1.1);
      for (let i = 0; i < n; i++) {
        const o = -len / 2 + 0.55 + i * 1.1;
        if (along) mark(cx + o, cz, 0.55, 2.4);
        else mark(cx, cz + o, 2.4, 0.55);
      }
    };
    zebra(xw - 2.4, Z, false, W - 0.4); // over Reymana, by the corner
    zebra(X, zs - 2.6, true, W - 0.4); // over Reymonta, on either side of Reymana's mouth
    zebra(X, zp + 2.6, true, W - 0.4);
    // the street lamps on the stadium's side
    const lamp = (x, z, ax, az) => {
      b.box(x, z, 0.26, 0.26, y + 0.2, 6.2, COL.lampPost, { top: false });
      b.box(x + ax * 0.8, z + az * 0.8, Math.abs(ax) * 1.6 + 0.2, Math.abs(az) * 1.6 + 0.2, y + 6.2, 0.2, COL.lampPost, { top: 'smooth' });
      b.box(x + ax * 1.5, z + az * 1.5, 0.7, 0.7, y + 5.95, 0.25, COL.pavement, { top: 'smooth' });
    };
    for (let z = z0 + 10; z < Z - W; z += 18) lamp(X - W / 2 - 0.6, z, 1, 0);
    for (let z = Z + W + 6; z < z1 - 6; z += 18) lamp(X - W / 2 - 0.6, z, 1, 0);
    for (let x = x0 + 10; x < X - W; x += 18) lamp(x, Z - W / 2 - 0.6, 0, 1);
    // a few cars parked along Reymonta (far side) and Reymana (park side)
    const car = (x, z, along, col) => {
      const [w, d] = along ? [1.8, 4.2] : [4.2, 1.8];
      b.box(x, z, w, d, y + 0.35, 0.75, col, { top: 'smooth' });
      b.box(x, z, along ? 1.6 : 2.2, along ? 2.2 : 1.6, y + 1.1, 0.6, COL.window, { top: 'smooth', roof: col });
      for (const a of [-1, 1]) for (const c of [-1, 1]) {
        const [wx, wz] = along ? [a * 0.85, c * 1.35] : [c * 1.35, a * 0.85];
        b.box(x + wx, z + wz, along ? 0.3 : 0.75, along ? 0.75 : 0.3, y, 0.7, COL.frame, { top: false });
      }
    };
    const rnd = mulberry(2001);
    for (let i = 0; i < 7; i++) car(X + W / 2 - 1.2, -100 + i * 13 + rnd() * 4, true, CAR_COLS[Math.floor(rnd() * CAR_COLS.length)]);
    for (let i = 0; i < 5; i++) car(X + W / 2 - 1.2, Z + 14 + i * 16 + rnd() * 5, true, CAR_COLS[Math.floor(rnd() * CAR_COLS.length)]);
    for (let i = 0; i < 6; i++) car(-90 + i * 19 + rnd() * 5, Z + W / 2 - 1.2, false, CAR_COLS[Math.floor(rnd() * CAR_COLS.length)]);
    this._agh(b);
  }

  // -- the AGH faculty block across Reymonta (the street photo): a grey ten-storey slab standing gable end on to the
  // street, its long faces in bands of windows, the AGH sign and the miners' emblem on the blank gable (_aghSign), a
  // low glazed pavilion along the street in front of it; a parapet round the roof (fans up there: the seats)
  _agh(b) {
    const A = R.AGH;
    const y = GY - 0.05;
    const x0 = A.x - A.w / 2;
    b.box(A.x, A.z, A.w, A.d, y, A.h, COL.agh, { top: 'stud', roof: COL.roof });
    const floors = 10;
    const fh = (A.h - 1.2) / floors;
    for (const s of [-1, 1]) {
      const zf = A.z + s * (A.d / 2 + 0.03);
      for (let f = 0; f < floors; f++) {
        const yb = y + 0.6 + f * fh;
        b.box(A.x + 0.6, zf, A.w - 3.2, 0.06, yb + fh * 0.3, fh * 0.55, COL.window, { top: false });
        b.box(A.x + 0.6, zf + s * 0.05, A.w - 3, 0.08, yb + fh * 0.24, 0.12, COL.aghBand, { top: false });
        for (let x = x0 + 2.2; x <= x0 + A.w - 1.0; x += 1.15) b.box(x, zf + s * 0.04, 0.12, 0.08, yb + fh * 0.3, fh * 0.55, COL.aghBand, { top: false });
      }
    }
    // the street gable (the photos): its left part seen from the street (-z) in the same bands of windows, the right
    // part blank for the sign
    {
      const xg = x0 - 0.03;
      const z0 = A.z - A.d / 2 + 0.5;
      const z1 = A.z - 0.3;
      for (let f = 0; f < floors; f++) {
        const yb = y + 0.6 + f * fh;
        b.box(xg, (z0 + z1) / 2, 0.06, z1 - z0, yb + fh * 0.3, fh * 0.55, COL.window, { top: false });
        b.box(xg - 0.05, (z0 + z1) / 2, 0.08, z1 - z0 + 0.2, yb + fh * 0.24, 0.12, COL.aghBand, { top: false });
        for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / 4) b.box(xg - 0.04, z, 0.08, 0.12, yb + fh * 0.3, fh * 0.55, COL.aghBand, { top: false });
      }
    }
    // the far gable: a column of stair windows
    for (let f = 0; f < floors; f++) b.box(x0 + A.w + 0.03, A.z, 0.06, 1.4, y + 0.6 + f * fh + fh * 0.12, fh * 0.8, COL.window, { top: false });
    // the parapet, a machine room on the roof
    for (const s of [-1, 1]) {
      b.box(A.x + s * (A.w / 2 - 0.12), A.z, 0.24, A.d, y + A.h, 0.9, COL.agh, { top: 'smooth' });
      b.box(A.x, A.z + s * (A.d / 2 - 0.12), A.w, 0.24, y + A.h, 0.9, COL.agh, { top: 'smooth' });
    }
    b.box(A.x + 8, A.z + 1.5, 5, 4, y + A.h, 2.6, COL.agh, { top: 'stud', roof: COL.roof });
    // the pavilion along the street, in front of the gable: two storeys, glazed
    const px = R.REYMONTA_X + R.STREET_W / 2 + 2.6 + 2.8;
    b.box(px, A.z - 4, 5, 22, y, 4.8, COL.concreteDark, { top: 'stud', roof: COL.roof });
    for (const yb of [y + 0.5, y + 2.9]) b.box(px - 2.53, A.z - 4, 0.06, 21, yb, 1.6, COL.window, { top: false });
    this.aghSign = { x: x0 - 0.04, z: A.z + A.d / 4 + 0.1, y: y + A.h - 1.2, w: 5.2 }; // (on the gable's blank right half)
  }

  // -- the ad faces: the boards and cloths (one mesh per side), the painted boards on legs and the towers' panels
  _adMeshes(aniso) {
    this.adTex = adAtlas(aniso);
    this.crestTex = adAtlas(aniso, { ch: 176, painted: true });
    this.adMat = new THREE.MeshLambertMaterial({ map: this.adTex });
    this.crestMat = new THREE.MeshLambertMaterial({ map: this.crestTex });
    if (this.boards.far.length) this.group.add(adFaces(this.boards.far, this.adMat, 'Reymonta1998Ads'));
    if (this.boards.near.length) this.nearGroup.add(adFaces(this.boards.near, this.adMat, 'Reymonta1998AdsNear'));
    if (this.crestBoards.far.length) this.group.add(adFaces(this.crestBoards.far, this.crestMat, 'Reymonta1998Boards'));
  }

  // -- the VIP box's canopy face (blue, a plain white star in the middle: no crest, no lettering, as in the photos),
  // the lounge's panes (see-through: the chairs and the people inside), the lamps in its ceiling and under the canopy
  _boxFront() {
    if (typeof document === 'undefined' || !this.vip) return;
    const { BW, zc0, zc1, zg, zw, yf, yg, yt } = this.vip;
    const H = Math.hypot(yt - yg, zc0 - zc1);
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = Math.round((1024 * H) / BW);
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, cv.height);
    gr.addColorStop(0, '#2a62bb');
    gr.addColorStop(1, '#1d4d9b');
    g.fillStyle = gr;
    g.fillRect(0, 0, cv.width, cv.height);
    // the cladding's panel joints
    g.fillStyle = 'rgba(0,0,0,0.14)';
    for (let k = 1; k < 8; k++) g.fillRect((k * cv.width) / 8 - 2, 0, 4, cv.height);
    g.fillRect(0, cv.height * 0.5 - 1, cv.width, 2);
    // the white star
    const cx = cv.width / 2;
    const cy = cv.height / 2;
    const ro = cv.height * 0.36;
    const ri = ro * 0.4;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? ri : ro;
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#ffffff';
    g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.boxTex = tex;
    this.boxMat = new THREE.MeshLambertMaterial({ map: tex });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(BW, H), this.boxMat);
    face.position.set(0, (yg + yt) / 2, -(zc0 + zc1) / 2 + 0.03);
    face.rotation.x = Math.atan2(zc0 - zc1, yt - yg); // (the top leans out to the pitch)
    face.name = 'Reymonta1998BoxFace';
    // the panes: tinted, see-through
    this.glassMat = new THREE.MeshLambertMaterial({ color: 0x8fb2cc, transparent: true, opacity: 0.34, depthWrite: false });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(BW - 0.1, yg - yf), this.glassMat);
    glass.position.set(0, (yf + yg) / 2, -zg + 0.02);
    glass.renderOrder = 4;
    glass.name = 'Reymonta1998BoxGlass';
    // the lamps: warm panels in the lounge's ceiling and under the canopy
    this.vipLampMat = new THREE.MeshBasicMaterial({ color: 0xfff1d2 });
    const lamps = [];
    for (const z of [zc0 + 1.0, zg + 1.2, zg + 3.3]) {
      for (let x = -BW / 2 + 1.6; x <= BW / 2 - 1.5; x += 2.8) lamps.push(new THREE.BoxGeometry(1.3, 0.06, 0.45).translate(x, yg - 0.04, -z));
    }
    const lampMesh = new THREE.Mesh(mergeBoxGeos(lamps), this.vipLampMat);
    lampMesh.name = 'Reymonta1998BoxLamps';
    void zw;
    this.nearGroup.add(face, glass, lampMesh);
  }

  // -- the mural on the side wall of the east stand's left tower, facing the north goal (the photos of the early
  // 2000s): on whitewash, a blue flag with
  // "Wisła Pany" and a red one with a white star held up over a column of smiling kids, the slogan MŁODZIEŻ Z NAMI
  // WIŚLAKAMI, at the foot two little players in red shirts with the star, one with a ball (drawn here, naive style)
  _mural(aniso) {
    const m = this.muralSpot;
    if (typeof document === 'undefined' || !m) return;
    const W = 512;
    const H = Math.round(W * (m.h / m.w));
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    const rnd = mulberry(1906);
    // the whitewash, weathered
    g.fillStyle = '#ecebe4';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(120,115,100,${0.03 + rnd() * 0.05})`;
      const x = rnd() * W;
      g.fillRect(x, rnd() * H * 0.3, 2 + rnd() * 10, H * (0.2 + rnd() * 0.8)); // the streaks
    }
    g.strokeStyle = 'rgba(90,90,85,0.5)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    const ink = '#2a2522';
    const skin = '#f2c49b';
    // a kid's head: hair, face, eyes, smile
    const head = (cx, cy, r, hair, cap) => {
      g.fillStyle = hair;
      g.beginPath();
      g.arc(cx, cy - r * 0.15, r * 1.08, Math.PI * 0.95, Math.PI * 2.05);
      g.fill();
      g.fillStyle = skin;
      g.strokeStyle = ink;
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(cx, cy + r * 0.08, r * 0.92, r * 0.86, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (cap) {
        g.fillStyle = cap;
        g.beginPath();
        g.ellipse(cx, cy - r * 0.55, r * 0.95, r * 0.42, 0, Math.PI, Math.PI * 2);
        g.fill();
        g.stroke();
      } else {
        g.fillStyle = hair;
        g.beginPath();
        g.ellipse(cx, cy - r * 0.55, r * 0.9, r * 0.35, 0, Math.PI, Math.PI * 2);
        g.fill();
      }
      for (const dx of [-0.33, 0.33]) {
        g.fillStyle = '#fff';
        g.beginPath();
        g.ellipse(cx + dx * r, cy - r * 0.02, r * 0.17, r * 0.22, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.fillStyle = ink;
        g.beginPath();
        g.arc(cx + dx * r + r * 0.03, cy + r * 0.04, r * 0.08, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(cx, cy + r * 0.3, r * 0.32, 0.15 * Math.PI, 0.85 * Math.PI);
      g.stroke();
    };
    const hand = (cx, cy, r) => {
      g.fillStyle = skin;
      g.strokeStyle = ink;
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(cx, cy, r * 0.8, r, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      for (let k = -2; k <= 1; k++) {
        g.beginPath();
        g.moveTo(cx + k * r * 0.35, cy - r * 0.3);
        g.lineTo(cx + k * r * 0.45, cy - r * 1.4);
        g.stroke();
      }
    };
    const star = (cx, cy, ro, col) => {
      g.fillStyle = col;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? ro * 0.4 : ro;
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    };
    const u = W / 427; // (laid out on the photo's 427 wide)
    const S = (v) => v * u;
    // (the drawing a little larger than on the wall, so it reads from the pitch)
    g.save();
    g.translate(W / 2, H * 0.5);
    g.scale(1.22, 1.22);
    g.translate(-S(222), -S(355));
    // the flags on their poles: blue "Wisła Pany", red with the white star
    g.strokeStyle = '#6b5a3a';
    g.lineWidth = S(4);
    g.beginPath();
    g.moveTo(S(215), S(140));
    g.lineTo(S(232), S(330));
    g.moveTo(S(303), S(105));
    g.lineTo(S(312), S(300));
    g.stroke();
    g.save();
    g.translate(S(268), S(158));
    g.rotate(-0.05);
    g.fillStyle = '#c8282a';
    g.fillRect(-S(42), -S(52), S(84), S(104));
    star(0, 0, S(30), '#fff');
    g.restore();
    g.save();
    g.translate(S(195), S(160));
    g.rotate(-0.12);
    g.fillStyle = '#2f7fb8';
    g.fillRect(-S(48), -S(55), S(100), S(110));
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = `italic bold ${S(30)}px "Segoe Script", "Brush Script MT", cursive`;
    g.fillText('Wisła', 0, -S(6));
    g.fillText('Pany', S(4), S(32));
    g.restore();
    // the column of kids
    hand(S(140), S(245), S(16));
    hand(S(318), S(240), S(16));
    head(S(197), S(265), S(36), '#b8542a');
    head(S(262), S(260), S(36), '#7fa8c0');
    head(S(305), S(318), S(32), '#1c1a1a');
    hand(S(230), S(305), S(13));
    head(S(268), S(368), S(36), '#3a2a20');
    hand(S(322), S(400), S(16));
    // the slogan
    g.fillStyle = '#2a5aa0';
    g.textAlign = 'left';
    g.font = `bold ${S(30)}px "Arial Narrow", Arial, sans-serif`;
    g.fillText('MŁODZIEŻ', S(74), S(335), S(150));
    g.fillText('Z NAMI', S(74), S(368), S(110));
    g.fillText('WIŚLAKAMI', S(74), S(400), S(160));
    // the two little players: red shirts with a white star, white shorts, striped socks, one with the ball
    const player = (cx, capCol, hair) => {
      g.fillStyle = '#c8282a';
      g.strokeStyle = ink;
      g.lineWidth = 3;
      g.fillRect(cx - S(36), S(470), S(72), S(70));
      g.strokeRect(cx - S(36), S(470), S(72), S(70));
      star(cx, S(498), S(11), '#fff');
      g.fillStyle = '#f4f4f0';
      g.fillRect(cx - S(30), S(540), S(60), S(24));
      g.strokeRect(cx - S(30), S(540), S(60), S(24));
      for (const dx of [-S(15), S(15)]) {
        for (let k = 0; k < 4; k++) {
          g.fillStyle = k % 2 ? '#fff' : '#c8282a';
          g.fillRect(cx + dx - S(6), S(564) + k * S(9), S(12), S(9));
        }
        g.fillStyle = ink;
        g.beginPath();
        g.ellipse(cx + dx, S(604), S(13), S(7), 0, 0, Math.PI * 2);
        g.fill();
      }
      head(cx, S(440), S(32), hair, capCol);
    };
    player(S(205), '#6aa0c8', '#1c1a1a');
    player(S(262), '#7fb0d0', '#5a3a28');
    hand(S(298), S(430), S(15));
    // the ball in the first one's arms
    g.fillStyle = '#fff';
    g.strokeStyle = ink;
    g.beginPath();
    g.arc(S(185), S(505), S(26), 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(S(160), S(500));
    g.quadraticCurveTo(S(185), S(485), S(210), S(500));
    g.moveTo(S(185), S(480));
    g.quadraticCurveTo(S(200), S(505), S(185), S(530));
    g.stroke();
    g.restore();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso || 4;
    this.muralTex = tex;
    this.muralMat = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(m.w, m.h), this.muralMat);
    mesh.position.set(m.x, m.y0 + m.h / 2, m.z);
    mesh.rotation.y = Math.PI / 2; // (faces +x: the left goal seen from the pitch)
    mesh.name = 'Reymonta1998Mural';
    this.group.add(mesh);
  }

  // -- the portico's old scoreboard (1999 on): the black board with WISŁA and GOŚCIE in white
  _oldBoard(aniso) {
    const m = this.oldBoardSpot;
    if (typeof document === 'undefined' || !m) return;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 170;
    const g = cv.getContext('2d');
    g.fillStyle = '#16191b';
    g.fillRect(0, 0, 256, 170);
    g.strokeStyle = '#3a3f43';
    g.lineWidth = 6;
    g.strokeRect(3, 3, 250, 164);
    g.fillStyle = '#f2f2ee';
    g.textAlign = 'center';
    g.font = 'bold 40px Arial, sans-serif';
    g.fillText('WISŁA', 128, 62, 230);
    g.fillText(isEn ? 'GUESTS' : 'GOŚCIE', 128, 128, 230);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso || 4;
    this.oldBoardTex = tex;
    this.oldBoardMat = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(m.w, m.h), this.oldBoardMat);
    mesh.position.set(m.x, m.y, 0);
    mesh.rotation.y = -Math.PI / 2; // (faces -x: the pitch)
    mesh.name = 'Reymonta1998OldBoard';
    this.group.add(mesh);
  }

  // -- the AGH block's gable (the player's photo): big dark grey letters AGH, under them a small crowned eagle, both
  // mounted on the blank wall
  _aghSign(aniso) {
    const m = this.aghSign;
    if (typeof document === 'undefined' || !m) return;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const g = cv.getContext('2d');
    const ink = '#36393b';
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.font = 'bold 84px "Arial Black", Arial, sans-serif';
    if ('letterSpacing' in g) g.letterSpacing = '6px';
    g.fillText('AGH', 128, 88, 236);
    // the eagle: wings raised in fans of feathers, the head turned to its right with the crown, tail and claws
    const cx = 128;
    const cy = 178;
    const e = 1.05;
    g.save();
    g.translate(cx, cy);
    g.scale(e, e);
    for (const sd of [-1, 1]) {
      // the wing: five feathers fanning out and up from the shoulder
      for (let k = 0; k < 5; k++) {
        const a = (-0.95 + k * 0.33) * sd;
        const len = 46 - k * 3;
        g.save();
        g.translate(sd * 10, -8);
        g.rotate(a + (sd > 0 ? 0 : Math.PI));
        g.beginPath();
        g.moveTo(0, -5);
        g.lineTo(len, -4);
        g.lineTo(len + 6, 1);
        g.lineTo(len, 5);
        g.lineTo(0, 5);
        g.closePath();
        g.fill();
        g.restore();
      }
      // the leg and the claws
      g.beginPath();
      g.moveTo(sd * 6, 18);
      g.lineTo(sd * 16, 34);
      g.lineTo(sd * 24, 32);
      g.lineTo(sd * 20, 38);
      g.lineTo(sd * 10, 38);
      g.closePath();
      g.fill();
    }
    // the body, the tail
    g.beginPath();
    g.ellipse(0, 4, 12, 22, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-9, 22);
    g.lineTo(9, 22);
    g.lineTo(14, 44);
    g.lineTo(4, 40);
    g.lineTo(0, 46);
    g.lineTo(-4, 40);
    g.lineTo(-14, 44);
    g.closePath();
    g.fill();
    // the neck and the head turned right, the beak
    g.beginPath();
    g.ellipse(3, -22, 7, 9, 0.3, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(8, -27);
    g.lineTo(17, -24);
    g.lineTo(10, -19);
    g.closePath();
    g.fill();
    // the crown
    g.beginPath();
    g.moveTo(-5, -31);
    g.lineTo(-6, -41);
    g.lineTo(-1, -36);
    g.lineTo(3, -44);
    g.lineTo(7, -36);
    g.lineTo(12, -41);
    g.lineTo(11, -31);
    g.closePath();
    g.fill();
    g.restore();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso || 4;
    this.aghTex = tex;
    this.aghMat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(m.w, m.w), this.aghMat);
    mesh.position.set(m.x, m.y - m.w / 2, m.z);
    mesh.rotation.y = -Math.PI / 2; // (faces -x: the street and the stadium)
    mesh.name = 'Reymonta1998AghSign';
    this.group.add(mesh);
  }

  // -- the electronic scoreboard on the colonnade's roof, at its right-hand end seen from the pitch (+x; amber dots)
  _scoreboard() {
    if (typeof document === 'undefined') return;
    const zTop = rowZ(R.MAIN_ROWS);
    const y = rowY(R.MAIN_ROWS) + R.COLONNADE.H + R.COLONNADE.BEAM;
    const w = 7.4;
    const h = 2.5;
    const x = mainRowHalf(R.MAIN_ROWS - 1) - w / 2 - 0.75; // (flush with the end of the colonnade, the red side panel inside its edge)
    const zc = -(zTop + 1.2);
    const frame = new THREE.Group();
    frame.name = 'Reymonta1998Scoreboard';
    const dark = new THREE.MeshLambertMaterial({ color: 0x1b1c1e });
    const red = new THREE.MeshLambertMaterial({ color: 0xc8102e });
    const legs = new THREE.Mesh(mergeBoxGeos([new THREE.BoxGeometry(0.25, 1.2, 0.25).translate(-w / 3, 0.6, 0), new THREE.BoxGeometry(0.25, 1.2, 0.25).translate(w / 3, 0.6, 0)]), dark);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, h + 0.3, 0.55).translate(0, 1.2 + h / 2, 0), dark);
    const sides = new THREE.Mesh(mergeBoxGeos([new THREE.BoxGeometry(0.55, h + 0.3, 0.6).translate(-(w / 2 + 0.42), 1.2 + h / 2, 0), new THREE.BoxGeometry(0.55, h + 0.3, 0.6).translate(w / 2 + 0.42, 1.2 + h / 2, 0)]), red);
    const cv = document.createElement('canvas');
    cv.width = 768;
    cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.board = { cv, g: cv.getContext('2d'), tex, key: '' };
    this.boardMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, 1.2 + h / 2, 0.29), this.boardMat);
    frame.add(legs, housing, sides, face);
    frame.position.set(x, y, zc);
    this.scoreboardMats = [dark, red];
    this.nearGroup.add(frame);
    this.updateBoard({ red: 0, blue: 0 }, 0, null, true);
  }

  /** The scoreboard: both names, the score and the minute (redrawn only when they change). */
  updateBoard(score = { red: 0, blue: 0 }, clockSec = 0, ids = null, force = false) {
    const B = this.board;
    if (!B) return;
    const name = (id, fb) => String(id?.short || fb).toUpperCase().slice(0, 9);
    const home = name(ids?.red, 'WISŁA');
    const away = name(ids?.blue, isEn ? 'GUESTS' : 'GOŚCIE');
    const min = Math.min(120, Math.floor(Math.max(0, clockSec) / 60) + 1);
    const key = `${home}|${away}|${score.red}|${score.blue}|${min}`;
    if (key === B.key && !force) return;
    B.key = key;
    const { g, cv } = B;
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#ffb21c';
    g.textBaseline = 'middle';
    g.font = '700 50px "Courier New", monospace';
    g.textAlign = 'left';
    g.fillText(home, 22, 72, 250);
    g.textAlign = 'right';
    g.fillText(away, cv.width - 22, 72, 250);
    g.textAlign = 'center';
    g.font = '700 88px "Courier New", monospace';
    g.fillText(`${score.red}:${score.blue}`, cv.width / 2, 74, 200);
    g.fillStyle = '#ff6a1c';
    g.font = '700 70px "Courier New", monospace';
    g.fillText(`${min}'`, cv.width / 2, 186);
    // the dot matrix: dark gaps between the lamps
    g.fillStyle = 'rgba(0,0,0,0.55)';
    for (let x = 0; x < cv.width; x += 6) g.fillRect(x, 0, 2, cv.height);
    for (let y = 0; y < cv.height; y += 6) g.fillRect(0, y, cv.width, 2);
    B.tex.needsUpdate = true;
  }

  // -- the lattice heads of lamps: a grey frame, a grid of round lamps tilted down to the pitch, glare and beams
  _lampHeads() {
    if (typeof document === 'undefined') return;
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#3a3f45';
    g.fillRect(0, 0, 64, 64);
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 26);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.55, '#fff1cf');
    gr.addColorStop(1, '#7f7765');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(32, 32, 25, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lampTex = tex;
    this.lampMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 });
    this.housingMat = new THREE.MeshLambertMaterial({ color: COL.mastDark });
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gg = gc.getContext('2d');
    const glow = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgba(255,255,255,0.75)');
    glow.addColorStop(0.3, 'rgba(255,255,255,0.36)');
    glow.addColorStop(0.62, 'rgba(255,255,255,0.1)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = glow;
    gg.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(gc);
    this.glowTex.colorSpace = THREE.SRGBColorSpace;
    this.lampSprites = [];
    this.beams = [];
    // one head round its middle, facing +z: the lattice frame (outer bars, inner bars between the lamps) and the
    // lamp faces in front of it
    const W = R.HEAD_W;
    const H = R.HEAD_H;
    const nc = R.LAMP_COLS;
    const nr = R.LAMP_ROWS;
    const cw = W / nc;
    const chh = H / nr;
    const bars = [
      new THREE.BoxGeometry(W + 0.3, 0.16, 0.3).translate(0, H / 2, 0),
      new THREE.BoxGeometry(W + 0.3, 0.16, 0.3).translate(0, -H / 2, 0),
      new THREE.BoxGeometry(0.16, H + 0.3, 0.3).translate(-W / 2, 0, 0),
      new THREE.BoxGeometry(0.16, H + 0.3, 0.3).translate(W / 2, 0, 0),
      new THREE.BoxGeometry(W, H, 0.12).translate(0, 0, -0.18), // the back plate
      new THREE.BoxGeometry(0.22, 1.6, 0.22).translate(0, -H / 2 - 0.8, -0.1), // the stem down to the mast
    ];
    for (let i = 1; i < nc; i++) bars.push(new THREE.BoxGeometry(0.07, H, 0.16).translate(-W / 2 + i * cw, 0, 0.02));
    for (let j = 1; j < nr; j++) bars.push(new THREE.BoxGeometry(W, 0.07, 0.16).translate(0, -H / 2 + j * chh, 0.02));
    const faces = [];
    for (let i = 0; i < nc; i++) {
      for (let j = 0; j < nr; j++) faces.push(new THREE.PlaneGeometry(cw * 0.84, chh * 0.84).translate(-W / 2 + (i + 0.5) * cw, -H / 2 + (j + 0.5) * chh, 0.12));
    }
    const shellGeo = mergeBoxGeos(bars);
    const faceGeo = mergeBoxGeos(faces);
    const tilt = 0.38;
    for (const m of this.masts) {
      const midY = m.headY + 1.6 + H / 2;
      const head = new THREE.Group();
      head.position.set(m.x, midY, m.z);
      head.rotation.set(0, Math.atan2(-m.x, -m.z), 0, 'YXZ');
      head.rotateX(tilt);
      head.add(new THREE.Mesh(shellGeo, this.housingMat), new THREE.Mesh(faceGeo, this.lampMat));
      const parent = m.near ? this.nearGroup : this.group;
      parent.add(head);
      if (this.flareTex) {
        const mat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff4dc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        const s = new THREE.Sprite(mat);
        const toC = new THREE.Vector3(-m.x, 0, -m.z).normalize();
        s.position.set(m.x + toC.x * 0.8, midY, m.z + toC.z * 0.8);
        s.scale.set(11, 9, 1);
        s.renderOrder = 3;
        parent.add(s);
        this.lampSprites.push(s);
      }
      if (this.coneMat) {
        const apex = new THREE.Vector3(m.x, midY, m.z);
        const aim = new THREE.Vector3(m.x * 0.3, 0, m.z * 0.2);
        const len = apex.distanceTo(aim);
        const geo = new THREE.ConeGeometry(len * 0.28, len, 18, 1, true);
        geo.translate(0, -len / 2, 0);
        const cone = new THREE.Mesh(geo, this.coneMat);
        cone.position.copy(apex);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim.sub(apex).normalize());
        cone.renderOrder = 2;
        parent.add(cone);
        this.beams.push(cone);
      }
    }
  }

  // -- trees in leaf: Park Jordan thick behind the east stand, the Błonia side thinner, the city further out
  _trees() {
    const max = this.low ? R.TREES_LOW : R.TREES;
    const rnd = this.rnd;
    const spots = [];
    const clear = (x, z) => {
      if (Math.hypot(x, z) > R.RADIUS - 8) return false;
      if (Math.abs(x) < 62 && Math.abs(z) < 50) return false; // the ground itself
      if (z > 0 && Math.abs(x) < 50 && z < 52) return false; // the bank behind the east stand
      const W = R.STREET_W / 2 + 4;
      if (Math.abs(x - R.REYMONTA_X) < W && z < R.REYMONTA_END + 2) return false; // Reymonta (on past the junction)
      if (Math.abs(z - R.REYMANA_Z) < W && x < R.REYMONTA_X + W) return false; // Reymana
      const A = R.AGH;
      if (Math.abs(x - A.x) < A.w / 2 + 12 && Math.abs(z - A.z) < A.d / 2 + 6) return false; // AGH and its pavilion
      return true;
    };
    const add = (x, z, s) => {
      if (spots.length < max && clear(x, z)) spots.push({ x, z, s });
    };
    // Park Jordan: a dense belt right behind the east stand's bank (the photos' wall of green)
    // (and beyond: nothing but park behind the east stand, no blocks)
    for (let i = 0; i < Math.floor(max * 0.55); i++) add(-130 + rnd() * 190, R.REYMANA_Z + 7 + Math.pow(rnd(), 0.7) * 110, 1.05 + rnd() * 0.6);
    // round the ends and the corners
    for (let i = 0; i < Math.floor(max * 0.2); i++) {
      const a = rnd() * Math.PI * 2;
      add(Math.cos(a) * (70 + rnd() * 20), Math.sin(a) * (55 + rnd() * 20), 0.9 + rnd() * 0.5);
    }
    let guard = 0;
    while (spots.length < max && guard++ < 8000) {
      const a = rnd() * Math.PI * 2;
      const r = 70 + Math.pow(rnd(), 0.8) * 190;
      add(Math.cos(a) * r * 1.2, Math.sin(a) * r, 0.9 + rnd() * 0.7);
    }
    const trunkGeo = new THREE.BoxGeometry(0.7, 4.6, 0.7).translate(0, 2.3, 0);
    const crownGeo = mergeBoxGeos([
      new THREE.BoxGeometry(4.6, 2.2, 4.6).translate(0, 4.6, 0),
      new THREE.BoxGeometry(3.6, 1.8, 3.6).translate(0.3, 6.4, -0.2),
      new THREE.BoxGeometry(2.4, 1.4, 2.4).translate(-0.2, 7.9, 0.3),
      new THREE.BoxGeometry(2.0, 1.2, 1.6).translate(1.9, 5.4, 1.4),
    ]);
    // (LEGO: studs on the tops of the crown's bricks, the sides plain)
    {
      const pos = crownGeo.attributes.position;
      const nor = crownGeo.attributes.normal;
      const uv = crownGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        if (nor.getY(i) > 0.9) uv.setXY(i, pos.getX(i) / SURROUND.STUD, pos.getZ(i) / SURROUND.STUD);
        else uv.setXY(i, 0.04, 0.04);
      }
      uv.needsUpdate = true;
    }
    const trunkMat = new THREE.MeshLambertMaterial({ color: COL.trunk });
    const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: this.tex.stud });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, spots.length));
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, Math.max(1, spots.length));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    const leaves = [COL.leaf, COL.leafB, COL.leafC];
    spots.forEach((t, i) => {
      q.setFromAxisAngle(up, rnd() * Math.PI);
      sc.set(t.s, t.s * (0.9 + rnd() * 0.4), t.s);
      p.set(t.x, GY, t.z);
      m.compose(p, q, sc);
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, col.set(leaves[Math.floor(rnd() * leaves.length)]));
    });
    trunks.count = crowns.count = spots.length;
    for (const im of [trunks, crowns]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    this.treeMats = [trunkMat, crownMat];
  }

  /** Camera-side stand, masts and ends: off while the match camera's cutaway is on (stadium.setMatchCutaway). */
  setNearVisible(show) {
    this.nearGroup.visible = Boolean(show);
  }

  /** k: 0 = night .. 1 = day (dayLight.js, like the city). */
  setDaylight(k = 1) {
    const wall = R.NIGHT_WALL + (1 - R.NIGHT_WALL) * k;
    for (const m of Object.values(this.mats)) m.color.setScalar(wall);
    this._snowLight(k);
    for (const m of [...(this.treeMats || []), ...(this.scoreboardMats || []), this.housingMat, this.adMat, this.crestMat, this.boxMat, this.glassMat, this.muralMat, this.aghMat, this.oldBoardMat].filter(Boolean)) {
      m.userData.base ??= m.color.clone();
      m.color.copy(m.userData.base).multiplyScalar(wall);
    }
    // the lounge lit behind its glass after dark (the dusk photo)
    if (this.glassMat) {
      this.glassMat.emissive.setHex(0xffd49a).multiplyScalar(0.55 * (1 - k));
      this.glassMat.opacity = 0.34 + 0.3 * (1 - k);
    }
    this.dayK = k;
    this._applyLamps();
  }

  /** Floodlights 0 (off) .. 1 (on: glowing heads, glare, beams) - dayLight.js passes its lamp level. */
  setLamps(k = 1) {
    this.lampK = Math.max(0, Math.min(1, k));
    this._applyLamps();
  }

  _applyLamps() {
    const k = this.lampK;
    if (this.lampMat) this.lampMat.emissiveIntensity = 0.12 + k * (2.2 + 0.8 * (1 - this.dayK));
    for (const s of this.lampSprites || []) {
      s.material.opacity = 0.85 * k;
      s.visible = k > 0.02;
    }
    for (const c of this.beams || []) c.visible = k > 0.02;
  }

  /**
   * MROŹNA MURAWA (March 2003, game/winterPitch.js FROST_LOOK): round the ploughed pitch (weather.js
   * setFrozenPitch) the ground under old snow, grey-white and dirty, trodden to slush along the lines; the snow
   * pushed off the pitch in banks between the touchlines and the boards, behind the boards and the goals, in heaps
   * in the corners. A gap left in front of the main stand's middle (the walkout). Built on the first use.
   */
  setFrozen(on) {
    if (on && !this.frozenMesh) {
      const b = new LegoBuilder();
      const rand = mulberry(2003);
      const col = new THREE.Color();
      const SNOW = [new THREE.Color(0xe2e3df), new THREE.Color(0xc7c5bc), new THREE.Color(0xa49d8c), new THREE.Color(0x7a7262)];
      // white .. grey .. dirty .. slush (0..3, in between mixed)
      const snow = (k) => {
        const i = Math.max(0, Math.min(2, Math.floor(k)));
        return col.copy(SNOW[i]).lerp(SNOW[i + 1], Math.max(0, Math.min(1, k - i))).getHex();
      };
      const HL = PITCH.HALF_LENGTH;
      const HW = PITCH.HALF_WIDTH;
      // the ground: cells of old snow (under the pitch overlay none), dirtier the nearer the lines
      const X = 52;
      const Z = R.FRONT - 1.7;
      const cell = 2;
      for (let x = -X; x < X; x += cell) {
        for (let z = -Z; z < Z - 0.01; z += cell) {
          // (the last row only as deep as what is left: shifted back a whole cell it lay over the row before it,
          // two greys at one height, and flickered)
          const dz = Math.min(cell, Z - z);
          const cx = x + cell / 2;
          const cz = z + dz / 2;
          if (Math.abs(cx) + cell / 2 < 31.5 && Math.abs(cz) + dz / 2 < 20.4) continue;
          const edge = Math.max(Math.abs(cx) - HL, Math.abs(cz) - HW, 0);
          const k = (edge < 3 ? 2.2 - edge * 0.45 : 0.25) + rand() * 0.9 + (rand() < 0.12 ? 1.1 : 0);
          // (top at GY − 0.004: clear of the mown stripes, GY − 0.03, and the worn track behind the goals, GY − 0.02,
          // which it used to share the height with and flicker over)
          b.box(cx, cz, cell, dz, GY - 0.05, 0.046, snow(k), { top: 'stud', sides: false });
        }
      }
      // beyond the stands: the old snow over the grass round the ground (the streets, cleared, stand above it)
      b.ring(0, 0, 0, FROST_LOOK.SNOW_RADIUS, GY - 0.075, 0.03, snow(0.7), 96, 'stud');
      // the tops of the banks' plates laid so far ([x0, x1, z0, z1, y]): a plate whose top would lie over another's
      // at (nearly) the same height is lifted clear of it. (The lumps of a bank overlap, the corner heaps lie over
      // the banks: two at full height had their tops in one plane, two greys fighting, and flickered behind the
      // goals; a centimetre or two higher is not to be seen.)
      const tops = [];
      const clearTop = (x0, x1, z0, z1, y) => {
        for (let moved = true, n = 0; moved && n < 12; n++) {
          moved = false;
          for (const t of tops) {
            if (x0 < t[1] && x1 > t[0] && z0 < t[3] && z1 > t[2] && Math.abs(y - t[4]) < FROST_LOOK.TOP_GAP) {
              y = t[4] + FROST_LOOK.TOP_GAP;
              moved = true;
            }
          }
        }
        tops.push([x0, x1, z0, z1, y]);
        return y;
      };
      // a bank: lumps of snow along it, each its own height (a random walk), stepped in plates narrower and cleaner
      // up (the dirt at its foot, grit here and there on top); centre (x, z), len along the bank, dep across it,
      // along x (or along z: alongZ)
      const bank = (x, z, len, dep, h, alongZ = false) => {
        let hh = h * (0.7 + rand() * 0.3);
        for (let u = -len / 2; u < len / 2 - 0.1; ) {
          const l = Math.min(0.55 + rand() * 0.8, len / 2 - u);
          hh = Math.max(h * 0.45, Math.min(h, hh + (rand() - 0.5) * h * 0.55));
          const layers = Math.max(1, Math.round(hh / 0.19));
          const lh = hh / layers;
          const off = (rand() - 0.5) * 0.25 * dep;
          for (let i = 0; i < layers; i++) {
            const f = 1 - (i / layers) * 0.72;
            const ll = l * (1 - (i / layers) * 0.35) * (0.9 + rand() * 0.2);
            const d = dep * f * (0.85 + rand() * 0.2);
            const a = u + l / 2 + (rand() - 0.5) * 0.12;
            const o = off * (i / layers) + (rand() - 0.5) * 0.1;
            const c = snow(rand() < 0.12 ? 2 + rand() : 1.9 - (i / layers) * 1.9 + (rand() - 0.5) * 0.6);
            const [bx, bz, bw, bd] = alongZ ? [x + o, z + a, d, ll] : [x + a, z + o, ll, d];
            const y0 = GY - 0.03 + i * lh;
            const y1 = clearTop(bx - bw / 2, bx + bw / 2, bz - bd / 2, bz + bd / 2, y0 + lh + 0.012);
            b.box(bx, bz, bw, bd, y0, y1 - y0, c, { top: 'stud' });
          }
          u += l * 0.82;
        }
      };
      const H = (r) => r[0] + rand() * (r[1] - r[0]);
      const walk = (x, s) => s < 0 && Math.abs(x) < 3.6; // (the walkout's way out of the main stand)
      // the long sides: banks between the touchlines and the boards, more behind them against the stands' walls
      for (const s of [-1, 1]) {
        for (let x = -32.5; x < 32.5; ) {
          const len = 1.8 + rand() * 1.8;
          const cx = x + len / 2;
          if (!walk(cx, s)) bank(cx, s * 21.75, len, 1.1 + rand() * 0.3, H(FROST_LOOK.BANK_H));
          x += len + (rand() < 0.3 ? 0.4 + rand() * 1.2 : 0.05);
        }
        for (let x = -34; x < 34; ) {
          const len = 2.2 + rand() * 2.4;
          const cx = x + len / 2;
          const h = H(FROST_LOOK.BANK_BACK_H) * (s < 0 ? 0.65 : 1); // (the near side lower: the camera looks over it)
          if (!walk(cx, s)) bank(cx, s * 23.65, len, 1.0 + rand() * 0.25, h);
          x += len + 0.1;
        }
      }
      // the ends: low banks between the goals and the boards, high ones behind the boards
      for (const sx of [-1, 1]) {
        for (let z = -19.5; z < 19.5; ) {
          const len = 1.8 + rand() * 2;
          bank(sx * 35.3, z + len / 2, len, 1.6 + rand() * 0.4, H(FROST_LOOK.BANK_H), true);
          z += len + (rand() < 0.3 ? 0.5 + rand() : 0.05);
        }
        for (let z = -21; z < 21; ) {
          const len = 2.4 + rand() * 2.6;
          bank(sx * 39.8, z + len / 2, len, 2.6 + rand() * 0.6, H(FROST_LOOK.BANK_BACK_H), true);
          z += len + 0.1;
        }
        // the corners: the biggest heaps (the near ones lower)
        for (const s of [-1, 1]) bank(sx * 34.6, s * 21.9, 3.4, 2.4, FROST_LOOK.CORNER_H * (s < 0 ? 0.7 : 1));
      }
      // the grass banks (wały: behind the east stand and at its ends, under the ends' terraces, in the corners): a
      // skin of clean snow over each step, a little wider and higher than its grass (no flicker), grey here and there
      const bankSnow = () => snow(rand() < 0.14 ? 1 + rand() * 0.7 : rand() * 0.55);
      for (const p of this._banks || []) {
        if (p.box) {
          const [x, z, w, d, y0, h, , opts] = p.box;
          const sw = w + 0.05;
          const sd = d + 0.05;
          // (a turned step is left as it is: its neighbours are stepped well apart)
          const y1 = opts?.rot ? y0 + h + 0.035 : clearTop(x - sw / 2, x + sw / 2, z - sd / 2, z + sd / 2, y0 + h + 0.035);
          b.box(x, z, sw, sd, y0, y1 - y0, bankSnow(), { ...opts, top: 'stud' });
        } else {
          const [sx, r0, r1, y0, y1] = p.arc;
          arcBand(sx, r0, r1 + (p.outer ? 0.025 : 0), y0, y1 + 0.035, bankSnow, (i, mid) => (p.pick(i, mid) ? b : null), { inner: false, outer: p.outer });
        }
      }
      // its own plates: the snow under the floodlights stays bright when the stands go dark (setDaylight)
      this.snowMats = { top: this.mats.top.clone(), side: this.mats.side.clone() };
      this._snowLight();
      this.frozenMesh = new THREE.Mesh(b.geometry(), [this.snowMats.top, this.snowMats.side]);
      this.frozenMesh.name = 'Reymonta1998Frozen';
      this.group.add(this.frozenMesh);
    }
    if (this.frozenMesh) this.frozenMesh.visible = Boolean(on);
  }

  /** The snow round the frozen pitch (setFrozen): a little dimmer at night than by day, far less than the stands. */
  _snowLight(k = this.dayK ?? 1) {
    for (const m of Object.values(this.snowMats || {})) m.color.setScalar(FROST_LOOK.SNOW_NIGHT + (1 - FROST_LOOK.SNOW_NIGHT) * k);
  }

  dispose() {
    for (const m of Object.values(this.snowMats || {})) m.dispose();
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of [...Object.values(this.mats), ...(this.treeMats || []), ...(this.scoreboardMats || []), this.lampMat, this.housingMat, this.adMat, this.crestMat, this.boxMat, this.boardMat, this.glassMat, this.vipLampMat, this.muralMat, this.aghMat, this.oldBoardMat]) m?.dispose();
    for (const s of this.lampSprites || []) s.material.dispose(); // (the flare texture and beam shader are the stadium's)
    for (const t of [...Object.values(this.tex), this.adTex, this.crestTex, this.lampTex, this.glowTex, this.boxTex, this.muralTex, this.aghTex, this.oldBoardTex, this.board?.tex]) t?.dispose?.();
  }
}

// ------------------------------------------------------------------------------------------------- the fans
/**
 * The places (crowd.js seats: x, y, z, yaw, ... look): seated on both long stands, standing on the ends' terraces
 * (1998) or in the visitors' stand (2000 on); the 3D figures' share by density, the rest the flat fans
 * (seats.fills). createLook: the crowd's look of the day (stadium.js passes crowd.js createFanLook). upperSide −1
 * (the camera's side) hides with the cutaway.
 */
export function reymonta1998Seats(kit, { density = 'high', year = 1998, createLook } = {}) {
  const rand = mulberry(1998 + year);
  const lookRand = mulberry(1906);
  const fillRand = mulberry(2004);
  const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
  const share = density === 'low' ? R.FAN_3D_LOW : density === 'packed' ? R.FAN_3D_PACKED : R.FAN_3D;
  const seats = [];
  const fills = [];
  const place = (x, y, z, yaw, standing, { ultra = false, empty = R.FAN_EMPTY, side = null } = {}) => {
    if (rand() < empty) return;
    const common = {
      x: x + (rand() - 0.5) * (standing ? 0.22 : 0.08),
      y,
      z: z + (rand() - 0.5) * (standing ? 0.22 : 0.06),
      yaw: yaw + (rand() - 0.5) * 0.24,
      upperSide: side ?? (z < R.NEAR_Z ? -1 : 0),
      isUltra: ultra,
      standing,
    };
    if (createLook && rand() < share) {
      const look = createLook(lookRand, { ...lookOpts, isUltra: ultra });
      seats.push({ ...common, scale: 0.95 + rand() * 0.1, phase: lookRand() * Math.PI * 2, bobSpeed: 1.6 + lookRand() * 1.4, jumpAmp: 0.3 + lookRand() * 0.24, look, hasRaisedScarf: look.hasRaisedScarf });
    } else {
      fills.push({ ...common, scale: 0.95 + fillRand() * 0.1, phase: fillRand() * Math.PI * 2, bobSpeed: 1.6 + fillRand() * 1.4, jumpAmp: 0.3 + fillRand() * 0.24, pick: fillRand() });
    }
  };
  const S = R.FAN_STEP;
  const nearAisle = (x, list) => list.some((a) => Math.abs(x - a) < 0.85);
  // the main stand (near, facing +z): seated; nobody in the box
  for (let r = 0; r < R.MAIN_ROWS; r++) {
    const L = mainRowHalf(r) - 0.6;
    const z = -(rowZ(r) + R.ROW_D * 0.6);
    const y = rowY(r + 1) + 0.14;
    for (let x = -L + (r % 2) * 0.4; x <= L; x += S) {
      if (nearAisle(x, R.MAIN_AISLES)) continue;
      if (Math.abs(x) < R.VIP_HALF + 0.3 && r >= R.LOUNGE_ROW) continue;
      place(x, y, z, 0, false, { empty: Math.abs(x) < R.VIP_HALF ? (r >= R.VIP_ROW ? 0.3 : 0.35) : seatEmpty(year, 'main', r, x) ?? R.FAN_EMPTY });
    }
  }
  // on the AGH block's roof across Reymonta, level with the main stand: at its end over the street, standing, facing the pitch
  {
    const A = R.AGH;
    for (const dx of [0.7, 1.9, 3.1]) {
      for (let z = A.z - A.d / 2 + 1.0; z <= A.z + A.d / 2 - 1.0; z += 1.05) place(A.x - A.w / 2 + dx, R.GY - 0.05 + A.h, z, Math.atan2(-(A.x - A.w / 2 + dx), -z), true, { empty: 0.4, side: 0 }); // (facing the pitch; not the cutaway's)
    }
  }
  // the VIP lounge behind the glass: two rows of chairs (the back one a step up)
  const V = vipBox();
  for (const [dz, dy] of V.chairs) {
    for (let x = -V.BW / 2 + 1.2; x <= V.BW / 2 - 1.1; x += 1.4) place(x, V.yf + dy + 0.45, -(V.zg + dz), 0, false, { empty: 0.3 });
  }
  // the east stand (far, facing -z): seated, the young ones standing at the back
  for (let r = 0; r < R.EAST_ROWS; r++) {
    const L = R.EAST_HALF - 0.6;
    const z = rowZ(r) + R.ROW_D * 0.6;
    const y = rowY(r + 1) + 0.14;
    for (let x = -L + (r % 2) * 0.4; x <= L; x += S) {
      if (nearAisle(x, R.EAST_AISLES)) continue;
      const stand = r > R.EAST_ROWS - 4 && rand() < 0.5;
      place(x, stand ? y - 0.14 : y, z, Math.PI, stand, { empty: seatEmpty(year, 'east', r, x) ?? R.FAN_EMPTY });
    }
  }
  const ends = endsOf(year);
  if (ends === 'terraces') {
    // the old terraces behind the goals: standing, the north one the loudest (scarves up)
    for (const sx of [-1, 1]) {
      for (let r = 0; r < R.END_ROWS; r++) {
        const rad = R.END_R0 + r * R.ROW_D + R.ROW_D * 0.45;
        const y = GY + 0.55 + (r + 1) * 0.42;
        const a = Math.asin(Math.min(0.999, R.END_ZMAX / R.END_R0));
        const n = Math.floor((2 * a * rad) / S);
        for (let i = 0; i < n; i++) {
          const t = -a + ((i + 0.5 + (r % 2) * 0.5) / n) * 2 * a;
          const x = sx * (R.END_CX + Math.cos(t) * rad);
          const z = Math.sin(t) * rad;
          if (sx < 0 && Math.abs(t) < GATE_T + 0.02) continue;
          if (i % 9 === 4) continue; // the aisles
          place(x, y, z, Math.atan2(-sx * Math.cos(t), -Math.sin(t)), true, { ultra: sx > 0 && rand() < 0.45, empty: sx > 0 ? 0.1 : 0.3 });
        }
      }
    }
  }
  seats.fills = fills;
  return seats;
}
