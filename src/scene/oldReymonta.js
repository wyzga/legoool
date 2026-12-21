// STARY STADION PRZY REYMONTA (1979): the venue of the Powroty na Reymonta goal of Kazimierz Kmiecik against
// Malmö FF (stadium.setVenue('reymonta1979')). Instead of today's stadium the match is played in the old bowl:
//
//   the pitch     the same pitch, goals and corner flags, worn to a dull winter green and churned to mud in
//                 both penalty areas and round the centre circle (brickPitch.js uBpMud, set by the stadium);
//   the track     a cinder running track round it (dark red-brown studs, a white kerb), the infield behind
//                 the goals in the same tired grass, heaps of shovelled snow along the touchlines;
//   the bowl      a low concrete wall with white advertising cloths of the time, then open terraces on the
//                 embankment: tall along both straights, lower round the clock end's curve, only four steps in
//                 front of the colonnade (a white parapet, then people standing at the foot of the columns), and
//                 none at the gate end - a grass bank there; snow lying on the upper rows and the aisles;
//   the crest     a row of advertising boards on legs along the top of the stand by Park Jordan and of both
//                 curves (the bank's top too), as in the photos of the time;
//   main stand    behind the match camera: open colonnade, projecting press cabin and flagpoles;
//   opposite end  facing the clock, two separate pavilions on the bank either side of the open marathon gate:
//                 the way in runs down between them to the track, not up through the terraces;
//   the clock     on the roof of the colonnade behind the left goal, the bulb board of the time: one lamp box
//                 per letter, the score, the names and the minute in amber bulbs ("1 MALMÖ 85 WISŁA 1", the
//                 guests on the left);
//   floodlights   four tall, slender masts at the corners, painted sky blue: a tapering tube with a long narrow
//                 head of lamps along its top, a column of tilted reflectors turned to the pitch;
//   round it      a winter park: bare trees, dark pines, snowy lawns, 1970s blocks of flats on the skyline.
//
// The fans (StadiumCrowd with the seats and looks below, sharing the main crowd's FanKit) stand on the terraces
// in winter coats, fur hats and caps, with the odd red and white scarf; the rows the 3D figures leave are
// filled with flat fans (flatFans.js), so the bowl looks packed (45 000 that day).
//
// Game axes as everywhere: x along the pitch, the match cameras on the -Z side. Everything on the camera's side
// that rises into the picture (the near terraces, the near masts) hides while the match camera's cutaway is on
// (setNearVisible, from stadium.setMatchCutaway), with the fans standing there (their cutaway group).
// Built once on the first use (lazily), static: two merged brick meshes, the ad cloths, the lamp panels,
// instanced trees. Day / night like the city (setDaylight).
import * as THREE from 'three';
import { isEn } from '../i18n.js';
import { BrickBuilder, MAT_SIDE, MAT_TOP, SURROUND, brickTexture, mergeBoxGeos, mulberry, studTexture } from './surroundings.js';

export const OLD_REYMONTA = Object.freeze({
  GY: -0.02, // top of the ground (the pitch overlay is at +0.004)
  RADIUS: 300,
  S: 26, // half length of the track's straights (the oval: two straights and two half circles round x = ±S)
  TRACK_IN: 22.2, // the track's inner edge (the pitch overlay's corners stay inside it)
  TRACK_OUT: 27,
  WALL_IN: 27.2, // the low wall round the track
  WALL_OUT: 27.7,
  WALL_H: 1.05,
  ROW0: 28.0, // the first terrace step...
  ROW_D: 0.95, // ...each row this deep...
  ROW_RISE: 0.42, // ...and this much higher
  ROWS: 20,
  ROWS_LOW: 20,
  // the curves behind the goals: lower terraces with a colonnade on top (from this far into the curve, in
  // radians from where it leaves the straight: 0 .. PI/2 at the apex behind the goal)
  CURVE_ROWS: 9,
  CURVE_FROM: Math.PI / 7,
  // the clock end's middle, in front of the portico (from this far into the curve): only a few steps, then a
  // standing deck at the foot of the columns behind a white parapet (the Malmö photos)
  PORTICO_ROWS: 4,
  PORTICO_FROM: 1.1,
  // the gate end: no terraces, a grass bank (turf steps up to a flat top with the pavilions, then down outside)
  BANK_TOP: 37, // the flat top from here...
  BANK_TOP_OUT: 43, // ...to here
  BANK_OUT: 49, // the outer foot
  BANK_H: 2.8,
  CREST_BOARD_H: 1.9, // the advertising boards along the crest
  STAND_HALF: 30, // the main stand: half its length...
  STAND_VIP: 10, // ...half its middle (the VIP box and the press box)
  STAND_H: 7.1, // clearance below the main stand roof
  ROOF_H: 0.92,
  TUNNEL_HALF: 3.2, // the tunnel block down the main stand's terraces (half its width)...
  TUNNEL_ROWS: 6, // ...up to this row
  GATE_HALF: Math.PI / 14, // two segments either side of the axis
  CURVE_SEG: 28, // segments of each half circle
  NEAR_Z: -9, // terrace segments with their middle below this are on the camera's side (cutaway)
  CLOCK: Object.freeze({ CELLS: 20, CELL: 1.13, H: 1.5, COLUMN_H: 6.5 }),
  MAST_H: 36,
  MAST_HEAD: 10.6, // the column of lamps along the top of each mast
  MAST_LAMPS: 13,
  MASTS: [
    [-58, -39],
    [58, -39],
    [-58, 39],
    [58, 39],
  ],
  TREES: 420,
  TREES_LOW: 180,
  NIGHT_WALL: 0.42,
  // the fans: 3D figures on this share of the terrace places (the rest flat fans), at most this many
  FAN_STEP: 1.12, // places along a row
  FAN_3D: 0.42,
  FAN_3D_LOW: 0.24,
  FAN_3D_PACKED: 0.7, // (strong cards: crowd.js detectCrowdDensity)
  FAN_EMPTY: 0.05,
});

const O = OLD_REYMONTA;
const GY = O.GY;

const COL = {
  grass: 0x67703f, // tired winter grass
  grassB: 0x5d6739,
  mud: 0x5b4532,
  cinder: 0x5e3b30,
  cinderB: 0x553429,
  kerb: 0xe3e1da,
  vipSeat: 0x9b1c24, // the VIP box's red seats
  concrete: 0xa5a297,
  concreteB: 0x9a978b,
  concreteDark: 0x7d7a70,
  aisle: 0x8c897e,
  snow: 0xeef1f4,
  snowDirty: 0xd3d6d4,
  cream: 0xe6dfcc,
  creamDark: 0xcfc7b2,
  roof: 0xb9b3a3,
  glass: 0x465765,
  frame: 0x403e39,
  bench: 0x7a5b3c,
  mast: 0x5e6266,
  mastBlue: 0x86c1ea, // the floodlight masts: painted sky blue
  mastCollar: 0x6aa0c8,
  earth: 0x6b6150,
  trunk: 0x4b3a2c,
  branch: 0x5a4838,
  pine: 0x2a4630,
  block: 0xd9d5cb,
  blockB: 0xbdb7a9,
  window: 0x3d4a57,
  clockBox: 0x3a3d40,
};

// --------------------------------------------------------------------------------------------- geometry
/** The oval (two straights + two half circles round x = ±S) at radius r: points with their outward normals. */
function ovalPoints(r, seg = O.CURVE_SEG, straightSeg = 8) {
  const pts = [];
  const S = O.S;
  // far straight (+z), x from -S to S
  for (let i = 0; i < straightSeg; i++) pts.push({ x: -S + (2 * S * i) / straightSeg, z: r, nx: 0, nz: 1 });
  // right half circle round (S, 0), from +z down to -z
  for (let i = 0; i < seg; i++) {
    const a = Math.PI / 2 - (Math.PI * i) / seg;
    pts.push({ x: S + Math.cos(a) * r, z: Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
  }
  // near straight (-z), x from S to -S
  for (let i = 0; i < straightSeg; i++) pts.push({ x: S - (2 * S * i) / straightSeg, z: -r, nx: 0, nz: -1 });
  // left half circle round (-S, 0), from -z up to +z
  for (let i = 0; i < seg; i++) {
    const a = -Math.PI / 2 - (Math.PI * i) / seg;
    pts.push({ x: -S + Math.cos(a) * r, z: Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
  }
  return pts;
}

/** True where the terraces are the curves' lower ones (with the colonnade behind them). */
export function onLowCurve(x, z) {
  const ax = Math.abs(x);
  return ax > O.S && Math.atan2(ax - O.S, Math.abs(z)) > O.CURVE_FROM;
}

/**
 * What stands at a point of the oval: 'gate' (the cut), 'tall' (the straights' full terraces), 'flank' (the clock
 * end's lower curve), 'apex' (the few steps in front of the clock's portico), 'bank' (the gate end's grass bank).
 */
export function endKind(x, z) {
  if (inGate(x, z)) return 'gate';
  if (!onLowCurve(x, z)) return 'tall';
  if (x < 0) return 'bank';
  return Math.atan2(x - O.S, Math.abs(z)) >= O.PORTICO_FROM ? 'apex' : 'flank';
}

/** Terrace rows at a point of the oval (the straights full height, the clock end lower, the gate end none). */
export function rowsAt(x, z, rows = O.ROWS) {
  const kind = endKind(x, z);
  if (kind === 'gate' || kind === 'bank') return 0;
  if (kind === 'apex') return Math.min(rows, O.PORTICO_ROWS);
  return kind === 'flank' ? Math.min(rows, O.CURVE_ROWS) : rows;
}

const inGate = (x, z) => x < -O.S && Math.abs(z) < (-x - O.S) * Math.tan(O.GATE_HALF);

/** The gate end's grass bank: [r0, r1, top] turf steps from the walkway up, the flat top, then down outside. */
const BANK_BANDS = (() => {
  const out = [];
  const y0 = GY + 0.55;
  const yTop = GY + O.BANK_H;
  const up = 6;
  for (let k = 0; k < up; k++) {
    const r0 = O.ROW0 + ((O.BANK_TOP - O.ROW0) * k) / up;
    const r1 = O.ROW0 + ((O.BANK_TOP - O.ROW0) * (k + 1)) / up;
    out.push([r0, r1, y0 + ((yTop - y0) * (k + 1)) / up]);
  }
  out.push([O.BANK_TOP, O.BANK_TOP_OUT, yTop]);
  const down = 4;
  const run = O.BANK_OUT - O.BANK_TOP_OUT;
  for (let k = 0; k < down; k++) {
    out.push([O.BANK_TOP_OUT + (run * k) / down, O.BANK_TOP_OUT + (run * (k + 1)) / down, GY + 0.05 + ((O.BANK_H - 0.05) * (down - 1 - k)) / down]);
  }
  return out;
})();
const AISLES = [-24, -12, 0, 12, 24];
const FLAG_POLES = [-9.5, 9.5];

// Club names in seven-bit lamp rows. Bold browser fonts lose the openings in
// M and W at this scale. Keep the score and minute heavier than the names.
const CLOCK_LETTERS = {
  A: [0x08, 0x14, 0x22, 0x41, 0x41, 0x7f, 0x41, 0x41, 0x41],
  I: [0x3e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x3e],
  L: [0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x3f],
  M: [0x41, 0x63, 0x63, 0x55, 0x55, 0x49, 0x41, 0x41, 0x41],
  S: [0x3e, 0x41, 0x40, 0x20, 0x1c, 0x02, 0x01, 0x41, 0x3e],
  W: [0x41, 0x41, 0x41, 0x49, 0x49, 0x55, 0x55, 0x22, 0x22],
  Ö: [0x22, 0, 0x3e, 0x41, 0x41, 0x41, 0x41, 0x41, 0x3e],
  Ł: [0x20, 0x20, 0x24, 0x28, 0x30, 0x60, 0x20, 0x20, 0x3f],
};

const rowTop = (n) => ({ r: O.ROW0 + n * O.ROW_D, y: GY + 0.55 + n * O.ROW_RISE });

// One target for the board, the bulb mesh and both opening films.
export function oldClockCentre() {
  const { r } = rowTop(O.CURVE_ROWS);
  const { y } = rowTop(O.PORTICO_ROWS); // (the columns stand on the low deck in front of the curve)
  return { x: O.S + r + 0.88, y: y + O.CLOCK.COLUMN_H + 1.05 + O.CLOCK.H / 2, z: 0 };
}

/** How far a point lies from the oval's centre line (the radius of the oval through it). */
export function ovalRadius(x, z) {
  const ax = Math.abs(x);
  return ax <= O.S ? Math.abs(z) : Math.hypot(ax - O.S, z);
}

/** A quad of the builder, turned so its face points along n (the builder's materials are one-sided). */
function quad(b, mat, p, n, color, uvs) {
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
  if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
    b._quad(mat, p[0], p[3], p[2], p[1], n, [uvs[0], uvs[3], uvs[2], uvs[1]], color);
  } else {
    b._quad(mat, p[0], p[1], p[2], p[3], n, uvs, color);
  }
}

const studUv = (q) => [q[0] / SURROUND.STUD, q[2] / SURROUND.STUD];

// BrickBuilder boxes are open underneath. The camera looks up through the porticoes.
function soffit(b, x, z, width, depth, y) {
  const w = width / 2;
  const d = depth / 2;
  const corners = [[x-w,y,z-d], [x+w,y,z-d], [x+w,y,z+d], [x-w,y,z+d]];
  quad(b, MAT_TOP, corners, [0, -1, 0], COL.concreteDark, Array(4).fill([0.04, 0.04]));
}

/**
 * A band of the oval between radii r0 and r1, top at y1 (studded or smooth), with its inner riser down to y0
 * (facing the pitch) and, if outer, its outer wall. colorOf(i, mid) picks each segment's colour; pick(i, mid)
 * which builder it goes to (null: none).
 */
function ovalBand(r0, r1, y0, y1, colorOf, pick, { top = 'stud', inner = true, outer = false, seg = O.CURVE_SEG } = {}) {
  const a = ovalPoints(r0, seg);
  const c = ovalPoints(r1, seg);
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mid = { x: (a[i].x + c[j].x) / 2, z: (a[i].z + c[j].z) / 2 };
    const b = pick(i, mid);
    if (!b) continue;
    const color = colorOf(i, mid);
    const t0 = [a[i].x, y1, a[i].z];
    const t1 = [a[j].x, y1, a[j].z];
    const t2 = [c[j].x, y1, c[j].z];
    const t3 = [c[i].x, y1, c[i].z];
    const uvs = top === 'stud' ? [t0, t1, t2, t3].map(studUv) : [[0.04, 0.04], [0.04, 0.04], [0.04, 0.04], [0.04, 0.04]];
    quad(b, MAT_TOP, [t0, t1, t2, t3], [0, 1, 0], color, uvs);
    const wall = (p, q, nn) => {
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const u0 = (p.x + p.z) / (SURROUND.STUD * 4);
      const u1 = u0 + len / (SURROUND.STUD * 4);
      const v0 = y0 / (SURROUND.BRICK_H * 2);
      const v1 = y1 / (SURROUND.BRICK_H * 2);
      quad(b, MAT_SIDE, [[p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z], [p.x, y1, p.z]], nn, color, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    };
    const nm = (p, q, s) => {
      const nx = (p.nx + q.nx) / 2;
      const nz = (p.nz + q.nz) / 2;
      const l = Math.hypot(nx, nz) || 1;
      return [(s * nx) / l, 0, (s * nz) / l];
    };
    if (inner && y1 - y0 > 0.01) wall(a[i], a[j], nm(a[i], a[j], -1));
    if (outer && y1 - y0 > 0.01) wall(c[i], c[j], nm(c[i], c[j], 1));
  }
}

// ----------------------------------------------------------------------------------------------- ad cloths
const ADS = [
  ['WISŁA KRAKÓW', '#c8102e', '#ffffff'],
  ['PUCHAR EUROPY', '#f4efdf', '#1d3f8f'],
  ['SPORT TO ZDROWIE', '#ffffff', '#c8102e'],
  ['KRAKÓW WITA GOŚCI', '#ffffff', '#1b1b1b'],
  ['OSZCZĘDZAJ W KASIE', '#ffffff', '#2d6b2d'],
  ['JEDŹ KOLEJĄ', '#f2d34a', '#1b1b1b'],
  ['PIJ MLEKO', '#ffffff', '#1d3f8f'],
  ['zakłady gastronomiczne', '#f3eddf', '#382c27'],
  ['TS WISŁA 1906', '#ffffff', '#c8102e'],
  ['książeczki lokacyjne', '#a53830', '#fff8e6'],
  ['Sport', '#f3eddf', '#ae3126'],
  ['KRAKÓW', '#f3eddf', '#252836'],
];
const ADS_EN = {
  'WISŁA KRAKÓW': 'WISŁA KRAKÓW',
  'PUCHAR EUROPY': 'EUROPEAN CUP',
};

function adTexture(aniso) {
  const cw = 512;
  const ch = 48;
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch * ADS.length;
  const g = cv.getContext('2d');
  ADS.forEach(([text, bg, ink], i) => {
    const y = i * ch;
    g.fillStyle = bg;
    g.fillRect(0, y, cw, ch);
    // the cloth's sag and folds: a few soft vertical shadows
    for (let k = 1; k < 4; k++) {
      const gx = (k * cw) / 4;
      const gr = g.createLinearGradient(gx - 18, 0, gx + 18, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.5, 'rgba(0,0,0,0.09)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(gx - 18, y, 36, ch);
    }
    g.fillStyle = ink;
    g.font = text === 'Sport' ? 'italic 900 39px Georgia, serif' : '700 30px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save();
    g.translate(cw / 2, y + ch / 2 + 1);
    // The short boards over the two entrances are almost square.
    const stretch = text === 'Sport' ? 4.1 : 1;
    g.scale(stretch, 1);
    g.fillText(isEn && ADS_EN[text] ? ADS_EN[text] : text, 0, 0, (cw - 30) / stretch);
    g.restore();
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, y, cw, 2);
    g.fillRect(0, y + ch - 2, cw, 2);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return { tex: t, count: ADS.length };
}

// The boards on the crest: painted panels, taller than the cloths (about 2.8 : 1), one or two lines of plain
// period slogans (no brands).
const CREST_ADS = [
  ['ZAKŁADY PIŁKARSKIE', '#ffffff', '#1d3f8f'],
  ['WISŁA KRAKÓW', '#c8102e', '#ffffff'],
  ['PRASA SPORTOWA', '#ffffff', '#1b1b1b'],
  ['BIURO PODRÓŻY', '#f2d34a', '#1d3f8f'],
  ['KOSMETYKI KRAKOWSKIE', '#f3eddf', '#ae3126'],
  ['UBEZPIECZ MIENIE', '#ffffff', '#2d6b2d'],
  ['RADIO I TELEWIZJA', '#1d3f8f', '#ffffff'],
  ['NAPOJE CHŁODZĄCE', '#ffffff', '#c8102e'],
  ['PIJ MLEKO', '#ffffff', '#1d3f8f'],
  ['OSZCZĘDZAJ W KASIE', '#f3eddf', '#2d6b2d'],
  ['SPORT TO ZDROWIE', '#ffffff', '#c8102e'],
  ['JEDŹ KOLEJĄ', '#1b1b1b', '#f2d34a'],
];

function crestTexture(aniso) {
  const cw = 512;
  const ch = 184;
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch * CREST_ADS.length;
  const g = cv.getContext('2d');
  CREST_ADS.forEach(([text, bg, ink], i) => {
    const y = i * ch;
    g.fillStyle = bg;
    g.fillRect(0, y, cw, ch);
    // a painted border and the weather on the boards
    g.strokeStyle = ink;
    g.globalAlpha = 0.55;
    g.lineWidth = 6;
    g.strokeRect(12, y + 12, cw - 24, ch - 24);
    g.globalAlpha = 1;
    const words = (isEn && ADS_EN[text]) || text;
    const parts = words.split(' ');
    let lines = [words];
    g.font = '800 70px "Arial Narrow", Arial, sans-serif';
    if (g.measureText(words).width > cw - 60 && parts.length > 1) {
      const cut = Math.ceil(parts.length / 2);
      lines = [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')];
    }
    const size = lines.length > 1 ? 56 : 70;
    g.font = `800 ${size}px "Arial Narrow", Arial, sans-serif`;
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((line, k) => {
      const ly = y + ch / 2 + (k - (lines.length - 1) / 2) * (size + 6) + 2;
      g.fillText(line, cw / 2, ly, cw - 50);
    });
    const dirt = g.createLinearGradient(0, y, 0, y + ch);
    dirt.addColorStop(0, 'rgba(0,0,0,0)');
    dirt.addColorStop(1, 'rgba(60,50,40,0.18)');
    g.fillStyle = dirt;
    g.fillRect(0, y, cw, ch);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return { tex: t, count: CREST_ADS.length };
}

// ------------------------------------------------------------------------------------------------ the venue
export class OldReymonta {
  constructor({ maxAnisotropy = 8, low = false, coneMat = null, flareTex = null } = {}) {
    this.coneMat = coneMat; // the stadium's floodlight beam shader (shared: weather / dayLight scale it)
    this.flareTex = flareTex;
    this.lampK = 1;
    this.dayK = 1;
    this.group = new THREE.Group();
    this.group.name = 'OldReymonta';
    this.low = low;
    this.rnd = mulberry(1979);
    const aniso = Math.min(8, maxAnisotropy);
    this.tex = { stud: studTexture(aniso), brick: brickTexture(aniso) };
    this.mats = {
      top: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.stud }),
      side: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.brick }),
    };
    this.masts = [];

    const far = new BrickBuilder();
    const near = new BrickBuilder();
    this._ground(far);
    this._infield(far);
    this._track(far);
    this._terraces(far, near);
    this._mainStand(near);
    this._towers(far);
    this._crestFrames(far, near);
    this._floodlights(far, near);
    this._skyline(far);

    const mk = (b, name) => {
      const mesh = new THREE.Mesh(b.geometry(), [this.mats.top, this.mats.side]);
      mesh.name = name;
      return mesh;
    };
    this.farMesh = mk(far, 'OldReymontaFar');
    this.nearGroup = new THREE.Group();
    this.nearGroup.name = 'OldReymontaNear';
    this.nearGroup.add(mk(near, 'OldReymontaNearBricks'));
    this.group.add(this.farMesh, this.nearGroup);

    this._adCloths(aniso);
    this._flags();
    this._pressWindows(aniso);
    this._clockBoard();
    this._lampPanels();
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

  // -- the ground: a round baseplate of wintry grass with snow lying in patches
  _ground(b) {
    b.ring(0, 0, 0, O.RADIUS, GY - 3, 3 - 0.08, COL.grassB, 96, 'stud');
    const rnd = this.rnd;
    let n = 0;
    for (let i = 0; i < 600 && n < (this.low ? 60 : 140); i++) {
      const a = rnd() * Math.PI * 2;
      const r = 62 + rnd() * 220;
      const x = Math.cos(a) * r * 1.1;
      const z = Math.sin(a) * r;
      if (Math.hypot(x, z) > O.RADIUS - 10) continue;
      // a patch of old snow: a few overlapping slabs, not one sheet
      const rot = rnd() * Math.PI;
      const col = rnd() < 0.5 ? COL.snow : COL.snowDirty;
      for (let k = 0; k < 3; k++) {
        const w = 2 + rnd() * 6;
        const d = 1.5 + rnd() * 4;
        b.box(x + (rnd() - 0.5) * 5, z + (rnd() - 0.5) * 4, w, d, GY - 0.08, 0.05 + k * 0.02, col, { rot: rot + (rnd() - 0.5) * 0.6, top: 'stud', sides: false });
      }
      n++;
    }
  }

  // -- inside the track: the grass round the pitch (worn), heaps of shovelled snow along the touchlines
  _infield(b) {
    // the grass band inside the track (the pitch overlay covers |x| < 31.55, |z| < 20.45 above it)
    ovalBand(0.01, O.TRACK_IN, GY - 0.07, GY - 0.02, (i) => (i % 2 ? COL.grass : COL.grassB), () => b, { inner: false });
    const rnd = this.rnd;
    const heap = (x, z, s, rot) => {
      const c = rnd() < 0.5 ? COL.snow : COL.snowDirty;
      b.box(x, z, 2.2 * s, 0.9 * s, GY - 0.02, 0.32 * s, c, { rot, top: 'stud' });
      b.box(x + 0.1, z, 1.5 * s, 0.6 * s, GY - 0.02 + 0.32 * s, 0.22 * s, COL.snow, { rot, top: 'stud' });
      if (s > 0.9) b.box(x - 0.1, z, 0.8 * s, 0.4 * s, GY - 0.02 + 0.54 * s, 0.16 * s, COL.snow, { rot, top: 'stud' });
    };
    // along both touchlines, between the pitch and the track
    for (const sz of [-1, 1]) {
      for (let x = -29; x <= 29; x += 2.6 + rnd() * 2.4) {
        if (rnd() < 0.22) continue;
        heap(x, sz * (21.2 + rnd() * 0.5), 0.75 + rnd() * 0.45, (rnd() - 0.5) * 0.25);
      }
    }
    // behind the goals (round the infield's ends), clear of the goal frames
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 18; k++) {
        const a = (rnd() - 0.5) * Math.PI * 0.9;
        const r = 18.5 + rnd() * 2.6;
        const x = sx * (O.S + Math.cos(a) * r);
        const z = Math.sin(a) * r;
        if (Math.abs(x) < 34 && Math.abs(z) < 6) continue;
        if (Math.abs(x) < 32 && Math.abs(z) < 21) continue;
        heap(x, z, 0.7 + rnd() * 0.6, a + Math.PI / 2);
      }
    }
    // the corner of the infield behind each goal: a shovelled pile of snow on the grass
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) heap(sx * 36.5, sz * 12, 1.25, sz * 0.6);
  }

  // -- the cinder track with its kerbs, the low wall round it
  _track(b) {
    ovalBand(O.TRACK_IN, O.TRACK_IN + 0.22, GY - 0.02, GY + 0.1, () => COL.kerb, () => b, { top: 'smooth' });
    ovalBand(O.TRACK_IN + 0.22, O.TRACK_OUT, GY - 0.06, GY - 0.01, (i) => (i % 3 ? COL.cinder : COL.cinderB), () => b, { inner: false });
    const lane = (O.TRACK_OUT - O.TRACK_IN - 0.22) / 6;
    for (let k = 1; k <= 6; k++) {
      const r = O.TRACK_IN + 0.22 + k * lane;
      ovalBand(r - 0.032, r + 0.032, GY - 0.01, GY + 0.006, () => 0xd7cec0, () => b, { inner: false, top: 'smooth' });
      for (const s of [-1, 1]) {
        const z = s * (r - lane / 2);
        for (const x of [19.5, 20, -23 + 2.4 * k]) b.box(s * x, z, 0.09, lane, GY, 0.012, COL.kerb, { sides: false, top: 'smooth' });
      }
    }
    // snow lying on the track's outer edge in places
    ovalBand(O.TRACK_OUT - 0.9, O.TRACK_OUT, GY - 0.01, GY + 0.04, () => COL.snowDirty, (i) => (this.rnd() < 0.45 ? b : null), { inner: false });
    // the wall: concrete, a lighter coping
    const wall = (i, p) => inGate(p.x, p.z) ? null : b;
    ovalBand(O.WALL_IN, O.WALL_OUT, GY - 0.01, GY + O.WALL_H, () => COL.concreteDark, wall, { top: 'smooth', outer: true });
    ovalBand(O.WALL_IN - 0.06, O.WALL_OUT + 0.06, GY + O.WALL_H, GY + O.WALL_H + 0.12, () => COL.concrete, wall, { top: 'smooth' });
  }

  // -- the terraces: one ring of concrete steps on the embankment, aisles, snow on the upper rows
  _terraces(far, near) {
    const rnd = this.rnd;
    const side = (mid) => inGate(mid.x, mid.z) ? null : (mid.z < O.NEAR_Z ? near : far);
    const pick = (i, mid) => side(mid);
    // the walkway behind the wall, then the steps
    ovalBand(O.WALL_OUT, O.ROW0, GY - 0.01, GY + 0.55, () => COL.concreteB, pick, { inner: false });
    const rows = this.low ? O.ROWS_LOW : O.ROWS;
    const lowRows = Math.min(rows, O.CURVE_ROWS);
    const snowy = new Map();
    for (let r = 0; r < rows; r++) {
      const r0 = O.ROW0 + r * O.ROW_D;
      const y1 = GY + 0.55 + (r + 1) * O.ROW_RISE;
      ovalBand(
        r0,
        r0 + O.ROW_D,
        y1 - O.ROW_RISE - 0.2,
        y1,
        (i, mid) => {
          // aisles: every ~9 units along the oval a darker strip; snow lies in drifts on the upper rows
          const n = rowsAt(mid.x, mid.z, rows);
          const key = `${Math.round(mid.x / 3)},${Math.round(mid.z / 3)}`;
          if (!snowy.has(key)) snowy.set(key, rnd());
          const s = snowy.get(key);
          const up = r - n * 0.55;
          if (up > 0 && s < 0.08 + up * 0.035) return COL.snow;
          if (r > n * 0.75 && s > 0.92) return COL.snowDirty;
          return Math.floor(i / 3) % 6 === 0 ? COL.aisle : r % 2 ? COL.concrete : COL.concreteB;
        },
        (i, mid) => (r < rowsAt(mid.x, mid.z, rows) ? side(mid) : null)
      );
    }
    // the backs, per kind: a railing along the top, earth sloping down behind; round the clock end the
    // colonnade's deck first (in front of the portico the deck is low: a white parapet after the fourth step,
    // people standing on it up to the columns); the gate end is a grass bank instead
    this.top = rowTop(rows);
    this.curveTop = rowTop(lowRows);
    this.porticoTop = rowTop(Math.min(rows, O.PORTICO_ROWS));
    this.deckOut = this.curveTop.r + 0.3 + 5.2;
    const earth = () => (this.rnd() < 0.3 ? COL.snowDirty : COL.earth);
    for (const kind of ['tall', 'flank', 'apex']) {
      const { r: rTop, y: yTop } = kind === 'tall' ? this.top : kind === 'flank' ? this.curveTop : this.porticoTop;
      const only = (i, mid) => (endKind(mid.x, mid.z) === kind ? side(mid) : null);
      const rail = kind === 'tall' ? 0.9 : kind === 'apex' ? 1.05 : 0.5;
      ovalBand(rTop, rTop + 0.3, GY - 0.01, yTop + rail, () => (kind === 'apex' ? COL.cream : COL.concreteDark), only, { top: 'smooth', inner: kind === 'apex', outer: true });
      let r0 = rTop + 0.3;
      if (kind !== 'tall') {
        ovalBand(r0, this.deckOut, GY - 0.01, yTop, () => COL.concreteB, only, { top: 'smooth', inner: false, outer: true });
        r0 = this.deckOut;
      }
      for (let k = 0; k < 6; k++) {
        ovalBand(r0 + k * 1.4, r0 + (k + 1) * 1.4, GY - 0.01, yTop - k * (yTop / 6.2), earth, only, { inner: false, outer: k === 5 });
      }
    }
    // the gate end: turf steps up to the flat top (old snow lying in patches), then down outside
    const bank = (i, mid) => (endKind(mid.x, mid.z) === 'bank' ? side(mid) : null);
    BANK_BANDS.forEach(([r0, r1, y], k) => {
      const down = r0 >= O.BANK_TOP_OUT;
      const turf = () => (this.rnd() < 0.24 ? (this.rnd() < 0.5 ? COL.snow : COL.snowDirty) : k % 2 ? COL.grass : COL.grassB);
      ovalBand(r0, r1, GY - 0.01, y, turf, bank, { inner: !down, outer: down });
    });
    this._curveEnds(far, near, rows);
    this._ends(far, near);
    this._aisles(far, near);
  }

  // wherever the rows change round the oval (the straights' tall terraces, the clock end's lower curve, the four
  // steps before the portico, the gate end's bank): a concrete side wall over the higher steps and their back
  _curveEnds(far, near, rows) {
    const ref = ovalPoints(O.ROW0 + 1);
    const n = ref.length;
    const cache = new Map();
    const out = (k, r) => {
      if (!cache.has(r)) cache.set(r, ovalPoints(r));
      return cache.get(r)[k];
    };
    const rowsOf = (m) => (endKind(m.x, m.z) === 'gate' ? -1 : rowsAt(m.x, m.z, rows));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const k = (j + 1) % n;
      const midA = { x: (ref[i].x + ref[j].x) / 2, z: (ref[i].z + ref[j].z) / 2 };
      const midB = { x: (ref[j].x + ref[k].x) / 2, z: (ref[j].z + ref[k].z) / 2 };
      const ra = rowsOf(midA);
      const rb = rowsOf(midB);
      if (ra === rb || ra < 0 || rb < 0) continue;
      // the wall stands at point j; it faces the low side
      const lowMid = ra < rb ? midA : midB;
      const highMid = ra < rb ? midB : midA;
      const lo = rowTop(Math.min(ra, rb));
      const hi = rowTop(Math.max(ra, rb));
      const p = ref[j];
      const tn = [lowMid.x - p.x, 0, lowMid.z - p.z];
      const tl = Math.hypot(tn[0], tn[2]) || 1;
      const nn = [tn[0] / tl, 0, tn[2] / tl];
      const bld = p.z < O.NEAR_Z ? near : far;
      const P = (r, y) => {
        const q = out(j, r);
        return [q.x, y, q.z];
      };
      const uv = [[0.04, 0.04], [0.04, 0.04], [0.04, 0.04], [0.04, 0.04]];
      // over the steps: from the low top up to the high railing
      quad(bld, MAT_SIDE, [P(lo.r, GY), P(hi.r + 0.3, GY), P(hi.r + 0.3, hi.y + 0.9), P(lo.r, lo.y)], nn, COL.concreteDark, uv);
      // the higher side's deck (round the clock end), then its bank down to the ground
      let back = hi.r + 0.3;
      if (endKind(highMid.x, highMid.z) === 'flank') {
        quad(bld, MAT_SIDE, [P(back, GY), P(this.deckOut, GY), P(this.deckOut, hi.y), P(back, hi.y)], nn, COL.concreteDark, uv);
        back = this.deckOut;
      }
      quad(bld, MAT_SIDE, [P(back, GY), P(back + 8.4, GY), P(back + 8.4, GY + 0.3), P(back, hi.y)], nn, COL.earth, uv);
    }
  }

  // The aerial view shows two very different ends. At +X a straight portico crosses
  // the arc. At -X the track opens out between two small free-standing pavilions.
  _ends(far, near) {
    const { r } = this.curveTop;
    const y = this.porticoTop.y; // the portico stands on the low deck, at the foot of the people standing there
    const x = O.S + r;
    const h = O.CLOCK.COLUMN_H;
    const roof = y + h;
    const slab = { top: 'smooth' };
    const cap = { ...slab, roof: COL.snowDirty };
    const pier = { top: false };
    // Rectangular apron over the bank (the floor of the portico, level with the standing deck in front).
    far.box(x + 2.4, 0, 5.2, 32, GY, y - GY, COL.concreteB, slab);
    for (const s of [-1, 1]) {
      // Paired piers framing a recessed entrance at each end.
      for (const z of [12, 15.45]) {
        far.box(x + 2.5, s * z, 4.75, 0.82, y, h + 0.25, COL.cream, pier);
        far.box(x + 0.1, s * z, 0.55, 1.05, y, 0.58, COL.creamDark, slab);
      }
      far.box(x + 2.45, s * 13.72, 5, 3.6, roof - 0.85, 1.56, COL.creamDark, slab);
    }
    for (let k = -5; k <= 5; k++) {
      for (const dx of [0.55, 4.35]) {
        far.box(x + dx, k * 2, 0.58, 0.47, y, h, dx < 1 ? COL.cream : COL.concreteB, pier);
        far.box(x + dx, k * 2, 0.74, 0.66, roof - 0.48, 0.48, COL.creamDark, pier);
      }
    }
    far.box(x + 2.5, 0, 5.1, 32.2, roof - 0.35, 1.04, COL.creamDark, slab);
    soffit(far, x + 2.5, 0, 5.1, 32.2, roof - 0.35);
    far.box(x + 2.5, 0, 5.55, 32.7, roof + 0.69, 0.21, COL.cream, cap);
    // Opposite gate: no terraces at this end, a grass bank (_terraces). The two pavilions stand on its flat
    // top either side of the cut; the way in runs down between them to the track at ground level. Low
    // retaining walls line the cut, stepping with the bank.
    const a = O.GATE_HALF;
    const yb = GY + O.BANK_H;
    const roofB = yb + h;
    far.box(-x - 3.5, 0, 25.8, 12, GY - 0.08, 0.075, COL.concreteB, slab);
    for (const s of [-1, 1]) {
      const b = s < 0 ? near : far;
      const rot = s * a;
      for (const [r0, r1, top] of BANK_BANDS) {
        const rad = (r0 + r1) / 2;
        b.box(-O.S - rad * Math.cos(a), s * rad * Math.sin(a), r1 - r0 + 0.02, 0.32, GY, top + 0.32 - GY, COL.creamDark, { rot, top: 'smooth' });
      }
      const z = s * 11.7;
      b.box(-x - 1.6, z, 5.7, 6.7, GY, yb + 0.3 - GY, COL.concrete, slab);
      for (const dz of [-2.7, 0, 2.7]) {
        for (const dx of [-0.55, 3.85]) b.box(-x - dx, z + dz, 0.7, 0.64, yb + 0.3, h, COL.cream, pier);
      }
      b.box(-x - 1.6, z, 5.4, 6.3, roofB - 0.12, 0.82, COL.creamDark, slab);
      soffit(b, -x - 1.6, z, 5.4, 6.3, roofB - 0.12);
      b.box(-x - 1.6, z, 5.9, 6.8, roofB + 0.7, 0.25, COL.cream, cap);
      // steps from each pavilion's plinth down into the cut
      for (let k = 0; k < 8; k++) {
        b.box(-x - 1.7 + k * 0.82, s * 7.55, 0.83, 1.65, GY, (yb + 0.3 - GY) * (1 - k / 8), COL.concrete, slab);
      }
    }
  }

  _aisles(far, near) {
    // White-painted handrails running down the stairways, cross rails at mid-height.
    for (const s of [-1, 1]) {
      const b = s < 0 ? near : far;
      for (const x of AISLES) {
        if (s < 0 && !x) continue;
        const at = (i) => [GY + 0.55 + i * O.ROW_RISE, s * (O.ROW0 + (i - 0.5) * O.ROW_D)];
        for (let i = 1; i <= O.ROWS; i++) {
          const [y, z] = at(i);
          b.box(x, z, 1.42, O.ROW_D, y, 0.045, COL.concreteDark, { top: 'smooth' });
          if (i % 3 === 1 || i === O.ROWS) b.box(x, z, 0.085, 0.085, y, 1.02, COL.kerb, { top: false });
        }
        const [y0, z0] = at(1);
        const [y1, z1] = at(O.ROWS);
        const uv = Array(4).fill([0.04, 0.04]);
        for (const sign of [-1, 1]) {
          const xx = x + sign * 0.055;
          quad(b, MAT_SIDE, [[xx,y0+0.93,z0], [xx,y1+0.93,z1], [xx,y1+1.04,z1], [xx,y0+1.04,z0]], [sign,0,0], COL.kerb, uv);
        }
        quad(b, MAT_TOP, [[x-0.055,y0+1.04,z0], [x-0.055,y1+1.04,z1], [x+0.055,y1+1.04,z1], [x+0.055,y0+1.04,z0]], [0,1,0], COL.kerb, uv);
      }
      for (let x = -30; x <= 30; x += 12) {
        const { r, y } = rowTop(11);
        const z = s * r;
        b.box(x, z, 10.1, 0.11, y + 0.98, 0.12, COL.cream, { top: 'smooth' });
        for (let j = -5; j <= 5; j += 2.5) b.box(x + j, z, 0.09, 0.1, y, 1, COL.cream, { top: false });
      }
    }
  }

  // The colonnade is open to the sky behind the benches. Only the projecting
  // glazed cabin in the middle has a back wall. Local depth increases away from the pitch.
  _mainStand(b) {
    const { r, y } = this.top;
    const front = r + 0.3;
    const depth = 6.4;
    const roof = y + O.STAND_H;
    const ch = O.STAND_VIP;
    const xh = O.STAND_HALF;
    const box = (x, d, w, l, base, height, colour, top = 'smooth') =>
      b.box(x, -front - d, w, l, base, height, colour, { top });
    box(0, depth / 2, 2 * xh + 1, depth, GY, y - GY, COL.creamDark);
    for (const s of [-1, 1]) {
      const centre = s * (ch + xh) / 2;
      for (let i = 0; i < 4; i++) {
        const d = 1.4 + i;
        box(centre, d, xh - ch - 1, 1, y, (i + 1) * 0.42, COL.concreteB);
        box(centre, d - 0.1, xh - ch - 1, 0.38, y + (i + 1) * 0.42, 0.12, COL.bench, 'stud');
      }
      for (let k = 0; k <= 7; k++) {
        const x = s * (ch + (xh - ch) * k / 7);
        const w = k === 7 || !k ? 0.85 : 0.48;
        for (const d of [0.35, depth - 0.5]) {
          box(x, d, w, 0.65, y, roof - y, d < 1 ? COL.cream : COL.concrete, false);
          box(x, d, w + 0.22, 0.85, roof - 0.45, 0.45, COL.creamDark, false);
        }
        box(x, depth / 2, w, depth, roof - 0.32, 0.35, COL.concreteB, false);
      }
    }
    box(0, depth / 2, 2 * xh + 1.2, depth + 0.6, roof, 0.76, COL.cream);
    soffit(b, 0, -front - depth / 2, 2 * xh + 1.2, depth + 0.6, roof);
    box(0, depth / 2, 2 * xh + 1.8, depth + 1.05, roof + 0.76, O.ROOF_H - 0.76, COL.snowDirty);
    // VIP rows below the cantilever. The glazed bay projects beyond the front columns.
    for (let i = 0; i < 3; i++) {
      box(0, 0.9 + i * 0.9, 2 * ch - 1, 0.9, y, 0.32 * (i + 1), COL.concreteB);
      box(0, 0.82 + i * 0.9, 2 * ch - 1, 0.34, y + 0.32 * (i + 1), 0.16, COL.vipSeat, 'stud');
    }
    const sill = y + 2.85;
    box(0, 4.7, 2 * ch, 3.4, y, roof - y, COL.concreteDark);
    box(0, 1.05, 2 * ch + 0.4, 4.5, sill - 0.22, 0.22, COL.creamDark);
    box(0, 0.95, 2 * ch + 0.2, 4.7, sill, 0.68, COL.frame);
    box(0, 0.95, 2 * ch + 0.3, 4.85, roof - 0.68, 0.78, COL.frame);
    // Dark steel mullions and side returns. The panes sit just behind the bars.
    const panes = 16;
    const pane = 2 * ch / panes;
    for (let i = 0; i <= panes; i++) {
      const x = -ch + i * pane;
      box(x, -1.32, 0.085, 0.16, sill, roof - sill, 0x282825, false);
    }
    for (const s of [-1, 1]) {
      box(s * ch, 0.95, 0.12, 4.5, sill + 0.68, roof - sill - 1.36, COL.glass);
      for (let j = 0; j < 4; j++) box(s * ch, -1.3 + j * 1.12, 0.18, 0.09, sill, roof - sill, COL.frame, false);
      // Rooftop aerials and paired horn loudspeakers on squat brackets.
      box(s * 5, 1.25, 0.055, 0.055, roof + 0.92, 3.1, COL.mast);
      for (const x of [s * 13, s * 14]) {
        box(x, 0.32, 0.12, 0.14, roof + 0.92, 0.65, COL.mast);
        box(x, 0.38, 0.42, 0.66, roof + 1.38, 0.38, COL.mast);
        box(x, 0, 0.68, 0.22, roof + 1.25, 0.62, COL.frame);
      }
    }
    box(0, -1.35, 2 * ch, 0.1, roof - 1.46, 0.08, COL.frame);
    this.pressAt = { z: -front + 1.28, y: (sill + roof) / 2, height: roof - sill - 1.34 };
    for (const x of FLAG_POLES) {
      b.box(x, -O.WALL_IN, 0.12, 0.12, GY, 14.35, COL.mast, { top: 'smooth' });
      b.box(x, -O.WALL_IN, 0.22, 0.22, 14.33, 0.2, COL.cream, { top: 'smooth' });
    }
    const tr0 = O.WALL_OUT + 0.1;
    const tr1 = rowTop(O.TUNNEL_ROWS).r;
    const th = rowTop(O.TUNNEL_ROWS).y + 0.45;
    b.box(0, -(tr0 + tr1) / 2, 2 * O.TUNNEL_HALF, tr1 - tr0, GY, th - GY, COL.cream, { top: 'smooth' });
    b.box(0, -tr0 + 0.04, 4, 0.1, GY, th - 0.75, 0x262525, { top: false });
    b.box(0, -tr0 + 0.45, 8, 1.7, th - 0.66, 0.69, COL.concreteDark, { top: 'smooth' });
  }

  _pressWindows(aniso) {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 144;
    const g = cv.getContext('2d');
    const glass = g.createLinearGradient(0, 0, 0, cv.height);
    glass.addColorStop(0, '#243039');
    glass.addColorStop(0.55, '#617180');
    glass.addColorStop(1, '#363639');
    g.fillStyle = glass;
    g.fillRect(0, 0, cv.width, cv.height);
    const rnd = mulberry(197903);
    for (let x = 0; x < cv.width; x += 64) {
      g.fillStyle = 'rgba(0,0,0,' + 0.26 * rnd() + ')';
      g.fillRect(x, 0, 64, cv.height);
      if (rnd() < 0.67) {
        const dx = x + 8 + rnd() * 26;
        const dy = 85 + rnd() * 13;
        g.fillStyle = '#24262a';
        g.fillRect(dx + 6, dy - 4, 10, 4);
        g.fillRect(dx, dy, 22, 21);
        g.fillRect(dx + 5, dy + 20, 12, 6);
        g.fillRect(dx - 7, dy + 25, 36, 36);
      }
    }
    g.shadowColor = '#ffe4aa';
    g.shadowBlur = 14;
    g.fillStyle = '#ffefcb';
    for (let x = 80; x < cv.width; x += 256) g.fillRect(x, 50, 34, 5);
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(210,225,230,0.12)';
    g.transform(1, 0, -0.75, 1, 0, 0);
    for (const x of [115, 185, 554, 924]) g.fillRect(x, 0, 20 + rnd() * 40, cv.height);
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = aniso;
    this.tex.press = map;
    this.pressMat = new THREE.MeshBasicMaterial({ map });
    const { height, y, z } = this.pressAt;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2 * O.STAND_VIP, height), this.pressMat);
    pane.position.set(0, y, z);
    pane.name = 'OldReymontaPress';
    this.nearGroup.add(pane);
  }

  // Two vertical standards at the track. The hoist edge remains pinned to the mast.
  _flags() {
    this.flags = FLAG_POLES.map((x, i) => {
      const cv = document.createElement('canvas');
      cv.width = 192;
      cv.height = 384;
      const g = cv.getContext('2d');
      g.fillStyle = '#c51c2a';
      g.fillRect(0, 0, 192, 384);
      g.fillStyle = '#fffaf0';
      if (!i) {
        g.beginPath();
        for (let j = 0; j < 10; j++) {
          const a = j * Math.PI / 5;
          const r = j % 2 ? 31 : 79;
          g.lineTo(96 + Math.sin(a) * r, 192 - Math.cos(a) * r);
        }
        g.fill();
      } else {
        g.fillRect(64, 0, 64, 384);
        g.fillStyle = '#254583';
        g.fillRect(128, 0, 64, 384);
      }
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.22 });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.8, 12, 8), mat);
      flag.position.set(x, 14.1, -O.WALL_IN);
      flag.name = 'OldReymontaFlag';
      this.nearGroup.add(flag);
      return flag;
    });
    this.updateFlags(0);
  }

  updateFlags(time) {
    if (!this.nearGroup.visible) return;
    for (const flag of this.flags) {
      const geo = flag.geometry;
      const { uv, position } = geo.attributes;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = 1 - uv.getY(i);
        const phase = 7 * u + 2 * v - time * 2.8 + flag.position.x;
        position.setXYZ(i, u * (2.24 + 0.12 * Math.cos(phase)), -4.8 * v - 0.27 * u * u, u * (0.25 + 0.32 * Math.sin(phase)));
      }
      position.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }

  // Low masonry stair towers at the ends of the uncovered straight.
  _towers(b) {
    for (const s of [-1, 1]) {
      const x = s * 35;
      const z = this.top.r - 0.12;
      const y = this.top.y;
      b.box(x, z, 4.1, 3.5, GY, y + 3.65 - GY, COL.cream, { top: 'smooth' });
      b.box(x, z - 1.8, 2.85, 0.16, y + 2.85, 1.6, COL.window, { top: false });
      for (const dx of [-1.75, 0, 1.75]) b.box(x + dx, z - 1.9, 0.21, 0.23, y, 4.55, COL.cream, { top: false });
      b.box(x, z, 4.1, 3.5, y + 3.65, 0.86, COL.window, { top: false });
      b.box(x, z, 4.65, 4.35, y + 4.51, 0.28, COL.creamDark, { top: 'smooth', roof: COL.snowDirty });
    }
    const C = O.CLOCK;
    const { x, y } = oldClockCentre();
    const w = C.CELLS * C.CELL;
    this.clockAt = { x, y: y - C.H / 2 };
    b.box(x + 0.37, 0, 0.67, w + 0.12, this.clockAt.y - 0.08, C.H + 0.18, COL.clockBox, { top: 'smooth', roof: COL.snow });
    b.box(x + 0.35, 0, 0.94, w + 0.45, this.clockAt.y - 0.15, 0.13, COL.creamDark, { top: 'smooth' });
  }

  // Advertising boards on legs along the crest, facing the pitch: over the whole stand by Park Jordan and round
  // both curves (behind the top railing; on the gate end's bank along the front of its flat top), none along the
  // main stand, the portico or the gate. Their backs and legs here, the painted faces in _adCloths.
  _crestFrames(far, near) {
    const H = O.CREST_BOARD_H;
    const rnd = mulberry(1903);
    const ref = ovalPoints(O.ROW0 + 1);
    const n = ref.length;
    const cache = new Map();
    const pts = (r) => {
      if (!cache.has(r)) cache.set(r, ovalPoints(r));
      return cache.get(r);
    };
    const towerZ = this.top.r - 0.12;
    this.crestBoards = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const mid = { x: (ref[i].x + ref[j].x) / 2, z: (ref[i].z + ref[j].z) / 2 };
      const kind = endKind(mid.x, mid.z);
      if (kind === 'gate' || kind === 'apex') continue;
      if (mid.z < 0 && Math.abs(mid.x) < O.STAND_HALF + 3) continue; // the main stand
      const bank = kind === 'bank';
      const top = kind === 'tall' ? this.top : this.curveTop;
      const r = bank ? O.BANK_TOP + 0.8 : top.r + 0.75;
      const base = bank ? GY + O.BANK_H : top.y;
      const p = pts(r)[i];
      const q = pts(r)[j];
      const cx0 = (p.x + q.x) / 2;
      const cz0 = (p.z + q.z) / 2;
      if (kind === 'tall' && cz0 > 0 && Math.hypot(Math.abs(cx0) - 35, cz0 - towerZ) < 4.4) continue; // the stair towers
      if (bank && Math.abs(cz0) < 15.6) continue; // the pavilions
      if (rnd() < 0.07) continue;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const ux = (q.x - p.x) / len;
      const uz = (q.z - p.z) / len;
      const ol = Math.hypot(p.nx + q.nx, p.nz + q.nz) || 1;
      const ox = (p.nx + q.nx) / ol;
      const oz = (p.nz + q.nz) / ol;
      const y0 = base + (bank ? 0.4 : 0.95);
      const nearSide = mid.z < O.NEAR_Z;
      const b = nearSide ? near : far;
      const rot = Math.atan2(-uz, ux);
      const w = len - 0.3;
      b.box(cx0 + ox * 0.09, cz0 + oz * 0.09, w + 0.08, 0.1, y0 - 0.06, H + 0.12, COL.frame, { rot, top: 'smooth' });
      for (const s of [-1, 1]) {
        const lx = cx0 + ux * s * (w / 2 - 0.45) + ox * 0.2;
        const lz = cz0 + uz * s * (w / 2 - 0.45) + oz * 0.2;
        b.box(lx, lz, 0.14, 0.14, base - 0.5, y0 - base + 0.5, COL.mast, { top: false });
      }
      this.crestBoards.push({ p, q, y0, h: H, near: nearSide, pick: rnd() });
    }
  }

  _clockBoard() {
    if (typeof document === 'undefined' || !this.clockAt) return;
    const C = O.CLOCK;
    const PX = 64; // canvas px per lamp box
    const W = C.CELLS * PX;
    const H = Math.round((C.H / C.CELL) * PX);
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return { c, ctx: c.getContext('2d'), t };
    };
    this.clock = { face: mk(), glow: mk(), PX, W, H, key: '' };
    this.clockMat = new THREE.MeshLambertMaterial({ map: this.clock.face.t, emissive: 0xffffff, emissiveMap: this.clock.glow.t, emissiveIntensity: 1.35 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(C.CELLS * C.CELL, C.H), this.clockMat);
    mesh.name = 'OldReymontaClock';
    mesh.rotation.y = -Math.PI / 2; // faces the pitch (-x)
    mesh.position.set(this.clockAt.x, this.clockAt.y + C.H / 2, 0);
    this.group.add(mesh);
    this.updateClock({ red: 0, blue: 0 }, 0, null, true);
  }

  /** The bulbs of one letter: the glyph drawn small, each lit pixel a lamp (cached per letter). */
  _glyphBulbs(ch) {
    this._glyphs ??= new Map();
    if (this._glyphs.has(ch)) return this._glyphs.get(ch);
    const GW = 9;
    const GH = 13;
    const on = [];
    if (CLOCK_LETTERS[ch]) {
      CLOCK_LETTERS[ch].forEach((bits, y) => {
        for (let x = 0; x < 7; x++) if (bits & (64 >> x)) on.push([x + 1, y + 3]);
      });
      this._glyphs.set(ch, { GW, GH, on });
      return this._glyphs.get(ch);
    }
    const c = document.createElement('canvas');
    c.width = GW;
    c.height = GH;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.font = 'bold 11px Arial, Helvetica, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(ch, GW / 2, GH - 1);
    const d = g.getImageData(0, 0, GW, GH).data;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (d[(y * GW + x) * 4 + 3] > 110) on.push([x, y]);
    const out = { GW, GH, on };
    this._glyphs.set(ch, out);
    return out;
  }

  /**
   * The board's text from the match: guests' score, their name, the minute, Wisła, Wisła's score, centred
   * in the row of lamp boxes. ids: TEAM_IDENTITY ({ red, blue }). Cheap when nothing changed (a key).
   */
  updateClock(score, clockSec = 0, ids = null, force = false) {
    const K = this.clock;
    if (!K) return;
    const C = O.CLOCK;
    const name = (id, fb) => String(id?.club?.bulb || id?.board || fb).toUpperCase().slice(0, 7);
    const rName = name(ids?.red, isEn ? 'REDS' : 'WISŁA');
    const bName = name(ids?.blue, isEn ? 'BLUES' : 'GOŚCIE');
    const mm = String(Math.min(99, Math.max(0, Math.floor((clockSec || 0) / 60)))).padStart(2, '0');
    const r = String((score?.red ?? 0) % 10);
    const b = String((score?.blue ?? 0) % 10);
    const text = `${b} ${bName} ${mm} ${rName} ${r}`.slice(0, C.CELLS);
    if (!force && text === K.key) return;
    K.key = text;
    const lead = Math.floor((C.CELLS - text.length) / 2);
    const { PX, W, H } = K;
    const f = K.face.ctx;
    const g = K.glow.ctx;
    f.fillStyle = '#26292c';
    f.fillRect(0, 0, W, H);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < C.CELLS; i++) {
      const x = i * PX;
      // the lamp box: a pale metal frame round a black face
      f.fillStyle = '#9da1a1';
      f.fillRect(x + 3, 3, PX - 6, H - 6);
      f.fillStyle = '#101214';
      f.fillRect(x + 8, 8, PX - 16, H - 16);
      const ch = text[i - lead];
      // every lamp hole, dark; the letter's lamps lit
      const gl = ch && ch !== ' ' ? this._glyphBulbs(ch) : null;
      const cw = (PX - 18) / 9;
      const chh = (H - 18) / 13;
      const rr = Math.min(cw, chh) * 0.36;
      f.fillStyle = '#2a2c2e';
      for (let gy = 0; gy < 13; gy++) {
        for (let gx = 0; gx < 9; gx++) {
          f.beginPath();
          f.arc(x + 9 + (gx + 0.5) * cw, 9 + (gy + 0.5) * chh, rr, 0, Math.PI * 2);
          f.fill();
        }
      }
      if (!gl) continue;
      for (const ctx of [f, g]) {
        ctx.fillStyle = '#ffb53a';
        ctx.shadowColor = '#ff9a1a';
        ctx.shadowBlur = ctx === g ? 6 : 3;
        for (const [gx, gy] of gl.on) {
          ctx.beginPath();
          ctx.arc(x + 9 + (gx + 0.5) * cw, 9 + (gy + 0.5) * chh, rr * 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.shadowBlur = 0;
      }
    }
    K.face.t.needsUpdate = true;
    K.glow.t.needsUpdate = true;
  }

  // -- floodlights: four slender sky-blue masts at the corners, as in the photos of the time: a tube tapering
  // from the footing to a collar, above it the long head of lamps (_lampPanels) in line with the tube
  _floodlights(far, near) {
    for (const [x, z] of O.MASTS) {
      const b = z < 0 ? near : far;
      const top = GY + O.MAST_H + 4.4;
      const headY = top - O.MAST_HEAD; // the collar: the head of lamps from here up
      b.box(x, z, 1.9, 1.9, GY, 0.8, COL.concreteDark, { top: 'smooth' });
      // the tube: square sections with a quarter-turned twin, so it reads round (octagonal), 1.05 -> 0.5 wide
      const seg = 10;
      for (let k = 0; k < seg; k++) {
        const y0 = GY + 0.8 + (k * (headY - GY - 0.8)) / seg;
        const h = (headY - GY - 0.8) / seg + 0.02;
        const w = 1.05 - (k / seg) * 0.55;
        b.box(x, z, w, w, y0, h, COL.mastBlue, { top: false });
        b.box(x, z, w, w, y0, h, COL.mastBlue, { top: false, rot: Math.PI / 4 });
      }
      b.box(x, z, 0.78, 0.78, headY - 0.3, 0.42, COL.mastCollar, { top: 'smooth' });
      this.masts.push({ x, z, h: O.MAST_H, headY, top, near: z < 0 });
    }
  }

  // -- 1970s blocks of flats on the skyline, a few low buildings by the park
  _skyline(b) {
    const blocks = [
      // x, z, w, d, h
      [-150, 120, 46, 12, 12],
      [-95, 170, 40, 12, 18],
      [-30, 175, 54, 12, 10],
      [40, 165, 40, 12, 14],
      [105, 140, 50, 12, 12],
      [165, 90, 14, 44, 10],
      [-170, -60, 14, 40, 9],
      [150, -110, 44, 12, 9],
    ];
    for (const [x, z, w, d, h] of blocks) {
      b.box(x, z, w, d, GY - 0.05, h, COL.block, { top: 'smooth', roof: COL.snowDirty });
      // window bands: dark strips on both long faces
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
      // staircase strips
      if (along) for (let sx = -w / 2 + 8; sx < w / 2 - 4; sx += 12) b.box(x + sx, z - d / 2 - 0.08, 1.4, 0.12, GY, h - 0.5, COL.blockB, { top: false });
    }
    // the swimming pool's buildings behind the near terraces (low, out of the match picture)
    b.box(-20, -70, 30, 10, GY - 0.05, 5, COL.blockB, { top: 'smooth', roof: COL.snow });
    b.box(25, -74, 20, 8, GY - 0.05, 4, COL.block, { top: 'smooth', roof: COL.snow });
  }

  // -- the advertising cloths on the wall round the track (facing the pitch)
  _adCloths(aniso) {
    const { tex, count } = adTexture(aniso);
    this.adTex = tex;
    this.adMat = new THREE.MeshLambertMaterial({ map: tex });
    const pts = ovalPoints(O.WALL_IN - 0.07, O.CURVE_SEG, 10);
    const pos = [];
    const uv = [];
    const nor = [];
    const rnd = mulberry(7);
    const board = (p, q, y0, h, k) => {
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const v0 = 1 - (k + 1) / count;
      const v1 = 1 - k / count;
      const nx = -(p.nx + q.nx) / 2;
      const nz = -(p.nz + q.nz) / 2;
      // a little in from each end
      const ix = (q.x - p.x) / len;
      const iz = (q.z - p.z) / len;
      const a = { x: p.x + ix * 0.15, z: p.z + iz * 0.15 };
      const c = { x: q.x - ix * 0.15, z: q.z - iz * 0.15 };
      const quadV = [
        [a.x, y0, a.z, 1, v0],
        [c.x, y0, c.z, 0, v0],
        [c.x, y0 + h, c.z, 0, v1],
        [a.x, y0, a.z, 1, v0],
        [c.x, y0 + h, c.z, 0, v1],
        [a.x, y0 + h, a.z, 1, v1],
      ];
      // facing the pitch (inward): check the winding against the inward normal
      const ux = c.x - a.x;
      const uz = c.z - a.z;
      const fx = -uz;
      const fz = ux;
      const flip = fx * nx + fz * nz < 0;
      const order = flip ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
      for (const o of order) {
        const [x, y, z, u, v] = quadV[o];
        pos.push(x, y, z);
        uv.push(u, v);
        nor.push(nx, 0, nz);
      }
    };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      if (inGate((p.x + q.x) / 2, (p.z + q.z) / 2) || rnd() < 0.18) continue;
      board(p, q, GY + 0.12, 0.8, Math.floor(rnd() * (count - 2)));
    }
    // Painted panels spanning the end piers and signs on the crest of the opposite bank.
    const end = (z) => ({ x: this.clockAt.x - 0.98, z, nx: 1, nz: 0 });
    for (const z of [-13.7, 13.7]) board(end(z + 1.7), end(z - 1.7), this.clockAt.y - 2.3, 1.54, count - 2);
    board(end(5.1), end(-5.1), this.clockAt.y - 1.38, 1.03, count - 1);
    this._crestFaces(aniso);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.adMat);
    mesh.name = 'OldReymontaAds';
    this.group.add(mesh);
  }

  // the painted faces of the crest boards (_crestFrames): one mesh beyond the camera's side, one on it (cutaway)
  _crestFaces(aniso) {
    const { tex, count } = crestTexture(aniso);
    this.crestTex = tex;
    this.crestMat = new THREE.MeshLambertMaterial({ map: tex });
    const bufs = [
      { pos: [], uv: [], nor: [], parent: this.group },
      { pos: [], uv: [], nor: [], parent: this.nearGroup },
    ];
    for (const { p, q, y0, h, near, pick } of this.crestBoards || []) {
      const out = bufs[near ? 1 : 0];
      const k = Math.floor(pick * count) % count;
      const v0 = 1 - (k + 1) / count;
      const v1 = 1 - k / count;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const ix = (q.x - p.x) / len;
      const iz = (q.z - p.z) / len;
      const a = { x: p.x + ix * 0.15, z: p.z + iz * 0.15 };
      const c = { x: q.x - ix * 0.15, z: q.z - iz * 0.15 };
      const nl = Math.hypot(p.nx + q.nx, p.nz + q.nz) || 1;
      const nx = -(p.nx + q.nx) / nl;
      const nz = -(p.nz + q.nz) / nl;
      const v = [
        [a.x, y0, a.z, 1, v0],
        [c.x, y0, c.z, 0, v0],
        [c.x, y0 + h, c.z, 0, v1],
        [a.x, y0, a.z, 1, v0],
        [c.x, y0 + h, c.z, 0, v1],
        [a.x, y0 + h, a.z, 1, v1],
      ];
      const flip = -(c.z - a.z) * nx + (c.x - a.x) * nz < 0;
      for (const o of flip ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5]) {
        const [x, y, z, u, vv] = v[o];
        out.pos.push(x, y, z);
        out.uv.push(u, vv); // (u = 1 at a: the text reads left to right from the pitch, as the cloths)
        out.nor.push(nx, 0, nz);
      }
    }
    bufs.forEach((bf, i) => {
      if (!bf.pos.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bf.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bf.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(bf.uv, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.crestMat);
      mesh.name = i ? 'OldReymontaCrestAdsNear' : 'OldReymontaCrestAds';
      bf.parent.add(mesh);
    });
  }

  // -- the heads of lamps on the masts: a narrow spine in line with the tube, a column of reflector boxes on
  // its pitch side, each tilted down to the pitch (the saw-tooth edge of the photos), one round lamp in each
  _lampPanels() {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 40;
    const g = cv.getContext('2d');
    g.fillStyle = '#2b3036';
    g.fillRect(0, 0, 64, 40);
    g.fillStyle = '#5d646b';
    g.fillRect(4, 3, 56, 34);
    const gr = g.createRadialGradient(32, 20, 1, 32, 20, 17);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.55, '#fff1cf');
    gr.addColorStop(1, '#8c826b');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(32, 20, 23, 15, 0, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lampTex = tex;
    this.lampMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6 });
    this.housingMat = new THREE.MeshLambertMaterial({ color: COL.mastBlue });
    // the glare along a head: a soft round glow (stretched tall on the sprite), no streaks - the stadium's flare
    // with its cross streak would turn the narrow head into a glowing cross
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gg = gc.getContext('2d');
    const glow = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgba(255,255,255,0.7)');
    glow.addColorStop(0.3, 'rgba(255,255,255,0.36)');
    glow.addColorStop(0.62, 'rgba(255,255,255,0.1)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = glow;
    gg.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(gc);
    this.glowTex.colorSpace = THREE.SRGBColorSpace;
    this.lampSprites = [];
    this.beams = [];
    // one head, built round its middle, facing +z: the spine, the reflector boxes, their lamp faces
    const HEAD = O.MAST_HEAD;
    const n = O.MAST_LAMPS;
    const step = (HEAD - 0.5) / n;
    const tilt = 0.42; // the reflectors look down to the pitch
    const at = (geo, y, zOff) => geo.applyMatrix4(new THREE.Matrix4().makeRotationX(tilt).premultiply(new THREE.Matrix4().makeTranslation(0, y, zOff)));
    const shell = [new THREE.BoxGeometry(0.62, HEAD, 0.5).translate(0, 0, -0.05)];
    const faces = [];
    for (let i = 0; i < n; i++) {
      const y = -HEAD / 2 + 0.35 + step * (i + 0.5);
      shell.push(at(new THREE.BoxGeometry(1.18, step * 0.86, 0.5), y, 0.42));
      faces.push(at(new THREE.PlaneGeometry(1.06, step * 0.76).translate(0, 0, 0.26), y, 0.42));
    }
    shell.push(new THREE.BoxGeometry(0.74, 0.22, 0.74).translate(0, HEAD / 2 + 0.11, 0)); // the cap
    const shellGeo = mergeBoxGeos(shell);
    const faceGeo = mergeBoxGeos(faces);
    for (const m of this.masts) {
      const midY = (m.headY + m.top) / 2;
      const head = new THREE.Group();
      head.position.set(m.x, midY, m.z);
      head.rotation.y = Math.atan2(-m.x, -m.z); // +z to the centre spot
      head.add(new THREE.Mesh(shellGeo, this.housingMat), new THREE.Mesh(faceGeo, this.lampMat));
      const parent = m.near ? this.nearGroup : this.group;
      parent.add(head);
      // lit: a tall glare along the head and a beam down to the pitch through the damp air
      if (this.flareTex) {
        const mat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff4dc, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        const s = new THREE.Sprite(mat);
        const toC = new THREE.Vector3(-m.x, 0, -m.z).normalize();
        s.position.set(m.x + toC.x * 1.1, midY, m.z + toC.z * 1.1);
        s.scale.set(7, 16, 1);
        s.renderOrder = 3;
        parent.add(s);
        this.lampSprites.push(s);
      }
      if (this.coneMat) {
        const apex = new THREE.Vector3(m.x, midY, m.z);
        const aim = new THREE.Vector3(m.x * 0.3, 0, m.z * 0.2);
        const len = apex.distanceTo(aim);
        const geo = new THREE.ConeGeometry(len * 0.26, len, 18, 1, true);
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

  // -- trees: bare winter trees (a trunk and a few stubby branches) and dark pines, in the park round the bowl
  _trees() {
    const max = this.low ? O.TREES_LOW : O.TREES;
    const rnd = this.rnd;
    const spots = [];
    const tryAdd = (x, z, s, pine) => {
      if (spots.length >= max) return;
      if (Math.hypot(x, z) > O.RADIUS - 8) return;
      if (ovalRadius(x, z) < 60) return;
      spots.push({ x, z, s, pine });
    };
    // Break up the horizon just beyond the banks. Leave the gate approach clear.
    for (let i = 0; i < Math.floor(max * 0.45); i++) {
      const a = i * 2.4;
      const x = Math.cos(a) * (92 + rnd() * 18);
      const z = Math.sin(a) * (66 + rnd() * 19);
      if ((x < 0 && Math.abs(z) < 10) || (z < -60 && Math.abs(x) < 37)) continue;
      tryAdd(x, z, 1 + rnd() * 1.02, rnd() < 0.38);
    }
    let guard = 0;
    while (spots.length < max && guard++ < 8000) {
      const a = rnd() * Math.PI * 2;
      const r = 66 + Math.pow(rnd(), 0.8) * 190;
      tryAdd(Math.cos(a) * r * 1.2, Math.sin(a) * r, 0.9 + rnd() * 0.7, rnd() < 0.2);
    }
    const trunkGeo = new THREE.BoxGeometry(0.7, 5.2, 0.7);
    trunkGeo.translate(0, 2.6, 0);
    const parts = [];
    for (const [w, h, d, x, y, z, rz, rx] of [
      [0.32, 3.2, 0.32, 0.8, 5.6, 0, -0.55, 0],
      [0.32, 3.0, 0.32, -0.75, 5.2, 0.2, 0.6, 0],
      [0.28, 2.6, 0.28, 0, 6.2, 0.8, 0, 0.55],
      [0.26, 2.4, 0.26, 0.1, 5.8, -0.8, 0, -0.6],
      [0.24, 3.5, 0.24, 0, 6.8, 0, 0, 0],
      [0.2, 1.6, 0.2, 2.1, 7.3, 0, -0.9, 0],
      [0.2, 1.5, 0.2, -2.04, 6.8, 0.2, 0.9, 0],
      [0.16, 1.9, 0.16, -1.45, 7.1, 0.2, 0.08, 0],
      [0.16, 1.8, 0.16, 1.46, 7.45, 0, 0.14, 0],
      [0.18, 1.7, 0.18, 0, 7.45, -1.8, 0, -0.76],
      [0.18, 1.8, 0.18, 0, 7.78, 2.1, 0, 0.84],
    ]) {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateZ(rz);
      g.rotateX(rx);
      g.translate(x, y, z);
      parts.push(g);
    }
    const branchGeo = mergeBoxGeos(parts);
    const pineParts = [];
    for (const [w, h, y] of [
      [3.6, 1.6, 1.6],
      [2.8, 1.6, 3.2],
      [2.0, 1.6, 4.8],
      [1.2, 1.4, 6.4],
      [0.5, 0.8, 7.8],
    ]) {
      const g = new THREE.BoxGeometry(w, h, w);
      g.translate(0, y + h / 2, 0);
      pineParts.push(g);
    }
    const pineGeo = mergeBoxGeos(pineParts);
    const trunkMat = new THREE.MeshLambertMaterial({ color: COL.trunk });
    const branchMat = new THREE.MeshLambertMaterial({ color: COL.branch });
    const pineMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const bare = spots.filter((t) => !t.pine);
    const pines = spots.filter((t) => t.pine);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const branches = new THREE.InstancedMesh(branchGeo, branchMat, Math.max(1, bare.length));
    const pineMesh = new THREE.InstancedMesh(pineGeo, pineMat, Math.max(1, pines.length));
    branches.count = bare.length;
    pineMesh.count = pines.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    let bi = 0;
    let pi = 0;
    spots.forEach((t, i) => {
      q.setFromAxisAngle(up, rnd() * Math.PI);
      const k = t.s;
      sc.set(k, k * (0.9 + rnd() * 0.35), k);
      p.set(t.x, GY, t.z);
      m.compose(p, q, sc);
      if (t.pine) {
        // a pine: its trunk is short (the crown starts low)
        const mm = m.clone().multiply(new THREE.Matrix4().makeScale(1, 0.35, 1));
        trunks.setMatrixAt(i, mm);
        pineMesh.setMatrixAt(pi, m);
        pineMesh.setColorAt(pi++, col.set(rnd() < 0.5 ? COL.pine : 0x23402b));
      } else {
        trunks.setMatrixAt(i, m);
        branches.setMatrixAt(bi++, m);
      }
    });
    for (const im of [trunks, branches, pineMesh]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    this.treeMats = [trunkMat, branchMat, pineMat];
  }

  /** Camera-side terraces / masts: off while the match camera's cutaway is on (stadium.setMatchCutaway). */
  setNearVisible(show) {
    this.nearGroup.visible = Boolean(show);
  }

  /**
   * ZIMOWA MURAWA (game/winterPitch.js, the January derby of 1979): snow over the grass inside the track too (the
   * pitch itself is the weather's: weather.js setWinterPitch). Built on the first use; off for Malmö's March dusk.
   */
  setWinter(on) {
    if (on && !this.winterMesh) {
      const w = new BrickBuilder();
      ovalBand(0.01, O.TRACK_IN, GY - 0.02, GY - 0.012, (i) => (i % 5 ? COL.snow : COL.snowDirty), () => w, { inner: false });
      this.winterMesh = new THREE.Mesh(w.geometry(), [this.mats.top, this.mats.side]);
      this.winterMesh.name = 'OldReymontaWinter';
      this.group.add(this.winterMesh);
    }
    if (this.winterMesh) this.winterMesh.visible = Boolean(on);
  }

  /** k: 0 = night .. 1 = day (dayLight.js, like the city). */
  setDaylight(k = 1) {
    const wall = O.NIGHT_WALL + (1 - O.NIGHT_WALL) * k;
    for (const m of Object.values(this.mats)) m.color.setScalar(wall);
    for (const m of [...(this.treeMats || []), this.housingMat, this.adMat, this.crestMat, this.clockMat, this.pressMat].filter(Boolean)) {
      m.userData.base ??= m.color.clone();
      m.color.copy(m.userData.base).multiplyScalar(wall);
    }
    this.dayK = k;
    this._applyLamps();
  }

  /** Floodlights 0 (off: grey glass) .. 1 (on: glowing heads, beams) - dayLight.js passes its lamp level. */
  setLamps(k = 1) {
    this.lampK = Math.max(0, Math.min(1, k));
    this._applyLamps();
  }

  _applyLamps() {
    const k = this.lampK;
    if (this.lampMat) this.lampMat.emissiveIntensity = 0.12 + k * (2.4 + 0.8 * (1 - this.dayK));
    for (const s of this.lampSprites || []) {
      s.material.opacity = 0.9 * k;
      s.visible = k > 0.02;
    }
    for (const c of this.beams || []) c.visible = k > 0.02;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.pressMat.dispose();
    for (const flag of this.flags) {
      flag.material.map.dispose();
      flag.material.dispose();
    }
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of [...Object.values(this.mats), ...(this.treeMats || []), this.lampMat, this.housingMat, this.adMat, this.crestMat, this.clockMat]) m?.dispose();
    for (const s of this.lampSprites || []) s.material.dispose(); // (the flare texture and beam shader are the stadium's)
    for (const t of [...Object.values(this.tex), this.adTex, this.crestTex, this.lampTex, this.glowTex, this.clock?.face.t, this.clock?.glow.t]) t?.dispose?.();
  }
}

// ------------------------------------------------------------------------------------------------- the fans
// Winter 1979: coats (the crowd's tinted jacket), fur hats and knitted hats (its beanie), flat caps (its cap),
// dark trousers; now and then a red and white scarf round the neck or held up.
const COAT_TINTS = [0x2b2926, 0x3b3833, 0x4a3f34, 0x5a5146, 0x33373e, 0x6f6553, 0x2f3442, 0x7b6c58, 0x4e2a24, 0x262a2f, 0x55504a, 0x3e4a3a];
const HAT_TINTS = [0x2a2420, 0x4a3a2c, 0x5e4a36, 0x3a3a3c, 0x1f2023, 0x6b5a45, 0x2c3340, 0x3d3127, 0x55504a, 0x2a2420, 0x4a3a2c, 0x1f2023, 0xc8102e, 0xe9e6e0];
const TROUSER_TINTS = [0x1c1d21, 0x26282d, 0x2f2b27, 0x3a3833, 0x22252c, 0x34302b];
const SKIN = [0xfff3e6, 0xf8dcc0, 0xf0caa6, 0xf8dcc0, 0xe2b386];
const HAIR = [0x241712, 0x3d281c, 0x141418, 0x6b472b, 0x8b929e, 0x5a4a3a];

/** A fan's look in the crowd's terms (crowd.js createFanLook): see the note above. */
export function createOldFanLook(rand, { hairStyles = 6, faces = 16 } = {}) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const coat = pick(COAT_TINTS);
  const r = rand();
  const headgear = r < 0.4 ? 'beanie' : r < 0.68 ? 'cap' : 'hair';
  const hasRaisedScarf = rand() < 0.04;
  const hasNeckScarf = !hasRaisedScarf && rand() < 0.12;
  return {
    outfit: 6, // OUTFIT.JACKET: the tinted jacket
    torsoHex: coat,
    sleeveHex: coat,
    hoodHex: coat,
    hoodDown: rand() < 0.35, // a coat's collar
    legHex: pick(TROUSER_TINTS),
    skinHex: pick(SKIN),
    face: Math.floor(rand() * faces),
    hairStyle: Math.floor(rand() * hairStyles),
    hairHex: pick(HAIR),
    hatHex: pick(HAT_TINTS),
    headgear,
    hasNeckScarf,
    hasRaisedScarf,
  };
}

/**
 * The places on the terraces and under the main stand roof (crowd.js seats: x, y, z, yaw, ... look), the 3D
 * figures' share by density; seats.fills: the flat fans' places. upperSide −1 (the camera's side) hides with the
 * cutaway, like the near terraces.
 */
export function oldReymontaSeats(kit, { density = 'high', rows = O.ROWS } = {}) {
  const rand = mulberry(19790307);
  const lookRand = mulberry(1906);
  const fillRand = mulberry(1979);
  const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
  const share = density === 'low' ? O.FAN_3D_LOW : density === 'packed' ? O.FAN_3D_PACKED : O.FAN_3D;
  const seats = [];
  const fills = [];
  const place = (x, y, z, yaw, standing, upperSide) => {
    const r = rand();
    if (r < O.FAN_EMPTY) return;
    const jx = (rand() - 0.5) * 0.22;
    const jz = (rand() - 0.5) * 0.22;
    const common = {
      x: x + jx,
      y,
      z: z + jz,
      yaw: yaw + (rand() - 0.5) * 0.3,
      upperSide,
      isUltra: false,
      standing,
    };
    if (rand() < share) {
      const look = createOldFanLook(lookRand, lookOpts);
      seats.push({
        ...common,
        scale: 0.95 + rand() * 0.1,
        phase: lookRand() * Math.PI * 2,
        bobSpeed: 1.6 + lookRand() * 1.4,
        jumpAmp: 0.3 + lookRand() * 0.24,
        look,
        hasRaisedScarf: look.hasRaisedScarf,
      });
    } else {
      fills.push({
        ...common,
        scale: 0.95 + fillRand() * 0.1,
        phase: fillRand() * Math.PI * 2,
        bobSpeed: 1.6 + fillRand() * 1.4,
        jumpAmp: 0.3 + fillRand() * 0.24,
        pick: fillRand(),
      });
    }
  };
  const S = O.S;
  for (let r = 0; r < rows; r++) {
    const rad = O.ROW0 + r * O.ROW_D + O.ROW_D * 0.45;
    const y = rowTop(r + 1).y;
    const per = 4 * S + 2 * Math.PI * rad;
    const n = Math.floor(per / O.FAN_STEP);
    const off = (r % 2) * 0.5;
    for (let i = 0; i < n; i++) {
      let s = ((i + off) / n) * per;
      let x;
      let z;
      let nx;
      let nz;
      // walk the oval: far straight, right curve, near straight, left curve (as ovalPoints)
      if (s < 2 * S) {
        x = -S + s;
        z = rad;
        nx = 0;
        nz = 1;
      } else if ((s -= 2 * S) < Math.PI * rad) {
        const a = Math.PI / 2 - s / rad;
        x = S + Math.cos(a) * rad;
        z = Math.sin(a) * rad;
        nx = Math.cos(a);
        nz = Math.sin(a);
      } else if ((s -= Math.PI * rad) < 2 * S) {
        x = S - s;
        z = -rad;
        nx = 0;
        nz = -1;
      } else {
        s -= 2 * S;
        const a = -Math.PI / 2 - s / rad;
        x = -S + Math.cos(a) * rad;
        z = Math.sin(a) * rad;
        nx = Math.cos(a);
        nz = Math.sin(a);
      }
      if (r >= rowsAt(x, z, rows)) continue;
      if (Math.abs(x) <= S && AISLES.some((a) => Math.abs(x - a) < 1.05) && (z > 0 || Math.abs(x) > 2)) continue;
      if (x > S + rowTop(O.CURVE_ROWS).r - 4.1 && Math.abs(z) < 6.35) continue; // clock gallery
      if (x < -S && Math.abs(z) < 8.7) continue; // gate stairs
      if (z < 0 && Math.abs(x) < O.TUNNEL_HALF + 0.5 && r < O.TUNNEL_ROWS + 1) continue; // the tunnel block
      const yaw = Math.atan2(-nx, -nz);
      place(x, y, z, yaw, true, z < O.NEAR_Z ? -1 : 0);
    }
  }
  // under the main stand's roof: seated on the benches
  const rTop = O.ROW0 + rows * O.ROW_D;
  const yTop = GY + 0.55 + rows * O.ROW_RISE;
  const z0 = rTop + 0.3;
  const xh = O.STAND_HALF;
  const ch = O.STAND_VIP;
  for (let r = 0; r < 4; r++) {
    const z = z0 + 1.35 + r;
    const y = yTop + r * 0.42 + 0.42 + 0.12;
    for (const [xa, xb] of [
      [-xh + 1, -ch - 0.8],
      [ch + 0.8, xh - 1],
    ]) {
      for (let x = xa + (r % 2) * 0.6; x <= xb; x += 1.2) place(-x, y, -z, 0, false, -1);
    }
  }
  // the VIP box: three rows, a little more room each
  for (let r = 0; r < 3; r++) {
    const z = z0 + 0.9 + r * 0.9 - 0.05;
    const y = yTop + r * 0.32 + 0.32 + 0.16;
    for (let x = -ch + 1 + (r % 2) * 0.7; x <= ch - 1; x += 1.4) place(-x, y, -z, 0, false, -1);
  }
  // The clock end: a crowd standing on the low deck between the white parapet and the columns (the Malmö
  // photos), and the small group visible on the roof above the press windows in the touchline photos.
  const deck = rowTop(O.PORTICO_ROWS);
  const portico = O.S + rowTop(O.CURVE_ROWS).r;
  for (let x = O.S + deck.r + 0.85; x < portico - 0.5; x += 1.05) {
    for (let z = -15.4; z <= 15.4; z += 1.12) {
      if (endKind(x, z) !== 'apex' || ovalRadius(x, z) < deck.r + 0.6) continue;
      place(x, deck.y, z + (rand() - 0.5) * 0.3, -Math.PI / 2, true, 0);
    }
  }
  // the gate end's grass bank: people standing on the turf steps and along the top, thinner than the terraces
  BANK_BANDS.forEach(([r0, r1, top], k) => {
    if (k === 0 || r0 >= O.BANK_TOP_OUT) return;
    const rad = r0 >= O.BANK_TOP ? r0 + 0.55 : (r0 + r1) / 2;
    const n = Math.floor((Math.PI * rad) / O.FAN_STEP);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 - ((i + 0.5 + (k % 2) * 0.5) / n) * Math.PI;
      const x = -S + Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (endKind(x, z) !== 'bank' || Math.abs(z) < 8.7) continue;
      if (x < -60 && Math.abs(Math.abs(z) - 11.7) < 4.2) continue; // (the pavilions)
      if (rand() < (r0 >= O.BANK_TOP ? 0.5 : 0.3)) continue;
      place(x, top, z, Math.atan2(-Math.cos(a), -Math.sin(a)), true, z < O.NEAR_Z ? -1 : 0);
    }
  });
  for (const x of [-4, -2.8, -1.6, 0.5, 1.7, 2.9, 4.1]) {
    place(x, yTop + O.STAND_H + O.ROOF_H, -z0 - 0.65, 0, true, -1);
  }
  seats.fills = fills;
  return seats;
}
