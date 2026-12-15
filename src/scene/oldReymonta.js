// STARY STADION PRZY REYMONTA (1979): the venue of the Powroty na Reymonta goal of Kazimierz Kmiecik against
// Malmö FF (stadium.setVenue('reymonta1979')). Instead of today's stadium the match is played in the old bowl:
//
//   the pitch     the same pitch, goals and corner flags, worn to a dull winter green and churned to mud in
//                 both penalty areas and round the centre circle (brickPitch.js uBpMud, set by the stadium);
//   the track     a cinder running track round it (dark red-brown studs, a white kerb), the infield behind
//                 the goals in the same tired grass, heaps of shovelled snow along the touchlines;
//   the bowl      a low concrete wall with white advertising cloths of the time, then one ring of open
//                 terraces on the embankment, row on row of grey concrete steps all round the oval, snow
//                 lying on the upper rows and the aisles;
//   main stand    on the far side (the top of the match picture), on top of the terraces: a long covered
//                 stand under a flat roof slab on a row of tall square cream columns (the colonnade), its
//                 left end a glazed press box, bench rows under the roof; at both ends a tall portal tower;
//   the clock     on the roof of the colonnade behind the left goal, the bulb board of the time: one lamp box
//                 per letter, the score, the names and the minute in amber bulbs ("1 MALMÖ 85 WISŁA 1", the
//                 guests on the left);
//   floodlights   four tall lattice masts at the corners, each with a wide panel of lamps turned to the pitch;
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
  CURVE_FROM: 0.42,
  STAND_HALF: 30, // the main stand: half its length...
  STAND_VIP: 8.5, // ...half its middle (the VIP box and the press box)
  TUNNEL_HALF: 3.2, // the tunnel block down the main stand's terraces (half its width)...
  TUNNEL_ROWS: 6, // ...up to this row
  COLONNADE_HALF: 0.5, // the colonnade: the middle of each curve only (this many radians either side of the apex)
  CURVE_SEG: 26, // segments of each half circle
  NEAR_Z: -9, // terrace segments with their middle below this are on the camera's side (cutaway)
  CLOCK: Object.freeze({ CELLS: 20, CELL: 1.0, H: 1.4 }), // the bulb clock: lamp boxes, each this wide; its height
  MAST_H: 36,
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
  glass: 0x4f6576,
  frame: 0xe9e6dc,
  bench: 0x7a5b3c,
  mast: 0x5e6266,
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

/** Terrace rows at a point of the oval (the straights full height, the curves lower). */
export function rowsAt(x, z, rows = O.ROWS) {
  return onLowCurve(x, z) ? Math.min(rows, O.CURVE_ROWS) : rows;
}

/** True on the middle of a curve, where the colonnade stands behind the low terraces. */
function onColonnade(x, z) {
  const ax = Math.abs(x);
  return ax > O.S && Math.atan2(ax - O.S, Math.abs(z)) > Math.PI / 2 - O.COLONNADE_HALF;
}

const rowTop = (n) => ({ r: O.ROW0 + n * O.ROW_D, y: GY + 0.55 + n * O.ROW_RISE });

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
  ['PUCHAR EUROPY', '#ffffff', '#1d3f8f'],
  ['SPORT TO ZDROWIE', '#ffffff', '#c8102e'],
  ['KRAKÓW WITA GOŚCI', '#ffffff', '#1b1b1b'],
  ['OSZCZĘDZAJ W KASIE', '#ffffff', '#2d6b2d'],
  ['JEDŹ KOLEJĄ', '#f2d34a', '#1b1b1b'],
  ['PIJ MLEKO', '#ffffff', '#1d3f8f'],
  ['BEZPIECZNIE NA DRODZE', '#ffffff', '#c8102e'],
  ['TS WISŁA 1906', '#ffffff', '#c8102e'],
  ['KUPUJ KRAJOWE', '#ffffff', '#1b1b1b'],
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
    g.font = '700 30px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(isEn && ADS_EN[text] ? ADS_EN[text] : text, cw / 2, y + ch / 2 + 1, cw - 30);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, y, cw, 2);
    g.fillRect(0, y + ch - 2, cw, 2);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return { tex: t, count: ADS.length };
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
    // the lane lines, faint chalk
    for (let k = 1; k < 4; k++) {
      const r = O.TRACK_IN + 0.22 + k * ((O.TRACK_OUT - O.TRACK_IN - 0.22) / 4);
      ovalBand(r - 0.04, r + 0.04, GY - 0.01, GY - 0.005, () => 0xbdb3a8, () => b, { inner: false, top: 'smooth' });
    }
    // snow lying on the track's outer edge in places
    ovalBand(O.TRACK_OUT - 0.9, O.TRACK_OUT, GY - 0.01, GY + 0.04, () => COL.snowDirty, (i) => (this.rnd() < 0.45 ? b : null), { inner: false });
    // the wall: concrete, a lighter coping
    ovalBand(O.WALL_IN, O.WALL_OUT, GY - 0.01, GY + O.WALL_H, () => COL.concreteDark, () => b, { top: 'smooth', outer: false });
    ovalBand(O.WALL_IN - 0.06, O.WALL_OUT + 0.06, GY + O.WALL_H, GY + O.WALL_H + 0.12, () => COL.concrete, () => b, { top: 'smooth' });
  }

  // -- the terraces: one ring of concrete steps on the embankment, aisles, snow on the upper rows
  _terraces(far, near) {
    const rnd = this.rnd;
    const side = (mid) => (mid.z < O.NEAR_Z ? near : far);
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
    // the backs: a railing along the top, earth sloping down behind (the curves: the colonnade's deck first)
    this.top = rowTop(rows);
    this.curveTop = rowTop(lowRows);
    for (const lowPart of [false, true]) {
      const { r: rTop, y: yTop } = lowPart ? this.curveTop : this.top;
      const only = (i, mid) => (onLowCurve(mid.x, mid.z) === lowPart ? side(mid) : null);
      ovalBand(rTop, rTop + 0.3, GY - 0.01, yTop + (lowPart ? 0.5 : 0.9), () => COL.concreteDark, only, { top: 'smooth', inner: false, outer: true });
      let r0 = rTop + 0.3;
      if (lowPart) {
        ovalBand(r0, r0 + 5.2, GY - 0.01, yTop, () => COL.concreteB, only, { top: 'smooth', inner: false, outer: true });
        r0 += 5.2;
      }
      for (let k = 0; k < 6; k++) {
        ovalBand(r0 + k * 1.4, r0 + (k + 1) * 1.4, GY - 0.01, yTop - k * (yTop / 6.2), () => (this.rnd() < 0.3 ? COL.snowDirty : COL.earth), only, { inner: false, outer: k === 5 });
      }
    }
    this._curveEnds(far, near, rows, lowRows);
    this._colonnades(far, near);
  }

  // where a curve's low terraces meet the straight's tall ones: a concrete side wall over the step and the bank
  _curveEnds(far, near, rows, lowRows) {
    const hi = rowTop(rows);
    const lo = rowTop(lowRows);
    const ref = ovalPoints(lo.r);
    const n = ref.length;
    const out = (k, r) => ovalPoints(r)[k];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const k = (j + 1) % n;
      const midA = { x: (ref[i].x + ref[j].x) / 2, z: (ref[i].z + ref[j].z) / 2 };
      const midB = { x: (ref[j].x + ref[k].x) / 2, z: (ref[j].z + ref[k].z) / 2 };
      const la = onLowCurve(midA.x, midA.z);
      if (la === onLowCurve(midB.x, midB.z)) continue;
      // the wall stands at point j; it faces the low side
      const lowMid = la ? midA : midB;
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
      // the bank behind the tall part, down to the ground
      quad(bld, MAT_SIDE, [P(hi.r + 0.3, GY), P(hi.r + 0.3 + 8.4, GY), P(hi.r + 0.3 + 8.4, GY + 0.3), P(hi.r + 0.3, hi.y)], nn, COL.earth, uv);
    }
  }

  // -- the curves' colonnades: square cream columns in two rows on a deck behind the low terraces, a flat roof
  _colonnades(far, near) {
    const { r: rTop, y: yTop } = this.curveTop;
    const colH = 5.6;
    const roofY = yTop + colH;
    const rF = rTop + 1.2;
    const rB = rTop + 4.6;
    this.colonnade = { rTop, yTop, roofY };
    const low = (i, mid) => (onColonnade(mid.x, mid.z) ? (mid.z < O.NEAR_Z ? near : far) : null);
    // the roof slab with its fascia, a skin of snow on top
    ovalBand(rTop + 0.55, rTop + 5.4, roofY, roofY + 0.6, () => COL.cream, low, { top: 'smooth', inner: true, outer: true });
    ovalBand(rTop + 0.75, rTop + 5.2, roofY + 0.6, roofY + 0.66, () => COL.snowDirty, low, { top: 'smooth', inner: false, outer: false });
    ovalBand(rTop + 0.5, rTop + 5.45, roofY - 0.35, roofY, () => COL.creamDark, low, { top: false, inner: true, outer: true });
    // a plinth course along the front
    ovalBand(rTop + 0.75, rTop + 1.65, yTop, yTop + 0.35, () => COL.creamDark, low, { top: 'smooth', inner: true });
    // columns: at every point of the curve's polyline and halfway between, where both ends are on the low part
    for (const [r, front] of [
      [rF, true],
      [rB, false],
    ]) {
      const pts = ovalPoints(r);
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const q = pts[(i + 1) % n];
        const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, nx: (p.nx + q.nx) / 2, nz: (p.nz + q.nz) / 2 };
        if (!onColonnade(mid.x, mid.z)) continue;
        for (const c of [p, mid]) {
          const bld = c.z < O.NEAR_Z ? near : far;
          const rot = Math.atan2(c.nx, c.nz);
          bld.box(c.x, c.z, 0.66, 0.66, yTop, colH, COL.cream, { rot, top: false });
          if (front) bld.box(c.x, c.z, 0.95, 0.95, roofY - 0.35, 0.35, COL.creamDark, { rot, top: false });
        }
      }
    }
    // solid piers closing both ends of each colonnade
    const pm = ovalPoints(rTop + 2.95);
    for (let i = 0; i < pm.length; i++) {
      const p = pm[i];
      const prev = pm[(i - 1 + pm.length) % pm.length];
      const next = pm[(i + 1) % pm.length];
      const inA = onColonnade((prev.x + p.x) / 2, (prev.z + p.z) / 2);
      const inB = onColonnade((p.x + next.x) / 2, (p.z + next.z) / 2);
      if (inA === inB) continue;
      const bld = p.z < O.NEAR_Z ? near : far;
      bld.box(p.x, p.z, 1.2, 5.2, yTop, colH + 0.6, COL.cream, { rot: Math.atan2(p.nx, p.nz), top: 'smooth', roof: COL.snowDirty });
    }
  }

  // -- the main stand on the camera's side (-z, behind the match camera), as it stood in the 1970s: a long
  // colonnade on top of the terraces (bench rows under a thin flat roof on tall cream columns) left and right, and
  // in the middle the VIP box (red seats in front of a cream wall) with the glazed press box over it. Below it a
  // cream tunnel block with a sign comes down the terraces to the track. Laid out as if on +z and turned half round
  // (x, z -> -x, -z), so it faces the pitch.
  _mainStand(nb) {
    const b = { box: (x, z, w, d, y0, h, color, opts) => nb.box(-x, -z, w, d, y0, h, color, opts) };
    const { r: rTop, y: yTop } = this.top;
    const z0 = rTop + 0.3; // its front, on top of the terraces' back
    const depth = 7.2;
    const z1 = z0 + depth;
    const xh = O.STAND_HALF; // half its length
    const ch = O.STAND_VIP; // half the middle (the VIP box, the press box over it)
    const colH = 6.4;
    const roofY = yTop + colH;
    this.mainStand = { z0, z1, yTop, roofY };
    // the deck it stands on (solid down to the ground behind the embankment)
    b.box(0, (z0 + z1) / 2, 2 * xh + 2, depth, GY, yTop - GY, COL.creamDark, { top: 'smooth' });
    // left and right: bench rows rising to the back
    const wings = [
      [-xh + 0.4, -ch - 0.4],
      [ch + 0.4, xh - 0.4],
    ];
    for (let r = 0; r < 6; r++) {
      const z = z0 + 0.6 + r * 1.0;
      const y = yTop + r * 0.42;
      for (const [xa, xb] of wings) {
        b.box((xa + xb) / 2, z, xb - xa, 1.0, yTop, y + 0.42 - yTop, r % 2 ? COL.concrete : COL.concreteB, { top: 'smooth' });
        b.box((xa + xb) / 2, z - 0.1, xb - xa, 0.36, y + 0.42, 0.12, COL.bench, { top: 'stud' });
      }
    }
    // back wall with small windows
    b.box(0, z1 - 0.2, 2 * xh + 2, 0.4, yTop, colH, COL.cream, { top: 'smooth' });
    for (let x = -xh + 2; x <= xh - 2; x += 3.2) b.box(x, z1 - 0.42, 1.3, 0.06, yTop + colH - 2.2, 1.1, COL.window, { top: false });
    // the middle, low: the VIP box - a parapet, three rows of red seats, a cream wall with dark doors behind them
    const vipH = 2.7;
    b.box(0, z0 + 0.25, 2 * ch, 0.3, yTop, 0.75, COL.cream, { top: 'smooth' });
    for (let r = 0; r < 3; r++) {
      const z = z0 + 0.9 + r * 0.9;
      const y = yTop + r * 0.32;
      b.box(0, z, 2 * ch - 0.4, 0.9, yTop, y + 0.32 - yTop, COL.concreteB, { top: 'smooth' });
      b.box(0, z - 0.08, 2 * ch - 0.8, 0.34, y + 0.32, 0.16, COL.vipSeat, { top: 'stud' });
    }
    b.box(0, z0 + 3.9, 2 * ch, 0.5, yTop, vipH, COL.cream, { top: 'smooth' });
    for (let x = -ch + 1.6; x <= ch - 1.6; x += 2.4) b.box(x, z0 + 3.62, 1.1, 0.06, yTop + 0.9, 1.6, COL.window, { top: false });
    // ...and over it the glazed press box: two bands of panes on a cream frame, set right under the roof
    const gy0 = yTop + vipH;
    b.box(0, (z0 + 3.4 + z1) / 2, 2 * ch, z1 - z0 - 3.4, gy0, roofY - gy0, COL.cream, { top: 'smooth' });
    b.box(0, z0 + 2.6, 2 * ch + 0.2, 1.6, gy0 - 0.25, 0.3, COL.creamDark, { top: 'smooth' }); // its floor slab, out over the seats
    for (let x = -ch + 0.75; x < ch - 0.3; x += 1.3) {
      for (const [y, h] of [
        [gy0 + 0.35, 1.35],
        [gy0 + 1.95, 1.35],
      ]) {
        b.box(x + 0.55, z0 + 3.38, 1.05, 0.06, y, h, COL.glass, { top: false });
      }
    }
    b.box(0, z0 + 3.36, 2 * ch, 0.1, gy0 + 1.73, 0.18, COL.frame, { top: 'smooth' });
    // left and right: the colonnade, tall slim square columns along the front and the back
    for (const [xa, xb] of wings) {
      const n = Math.round((xb - xa) / 2.1);
      for (let k = 0; k <= n; k++) {
        const x = xa + ((xb - xa) * k) / n;
        b.box(x, z0 + 0.35, 0.5, 0.5, yTop, colH, COL.cream, { top: false });
        b.box(x, z1 - 0.55, 0.5, 0.5, yTop, colH, COL.cream, { top: false });
        b.box(x, z0 + 0.35, 0.72, 0.72, roofY - 0.25, 0.25, COL.creamDark, { top: false });
      }
    }
    // the middle's corners: broad piers
    for (const sx of [-1, 1]) b.box(sx * ch, (z0 + z1) / 2, 0.9, depth - 0.4, yTop, colH, COL.cream, { top: false });
    // the roof slab and its fascia (thin)
    b.box(0, (z0 + z1) / 2 - 0.3, 2 * xh + 3.2, depth + 1.6, roofY, 0.4, COL.roof, { top: 'smooth', roof: COL.snowDirty });
    b.box(0, z0 - 0.45, 2 * xh + 3.2, 0.25, roofY - 0.15, 0.6, COL.cream, { top: false });
    // stairs from the terraces up to the stand
    for (const x of [-xh + 8, -ch - 3, ch + 3, xh - 8]) {
      for (let k = 0; k < 4; k++) b.box(x, z0 - 0.2 - k * 0.5, 2.4, 0.5, yTop - (k + 1) * 0.42, 0.42, COL.concreteB, { top: 'smooth' });
    }
    // the tunnel block down the terraces in the middle: cream, a dark mouth on the track, a white sign over it
    const tr0 = O.WALL_OUT + 0.1;
    const tr1 = O.ROW0 + O.TUNNEL_ROWS * O.ROW_D;
    const th = GY + 0.55 + O.TUNNEL_ROWS * O.ROW_RISE + 0.3;
    b.box(0, (tr0 + tr1) / 2, 2 * O.TUNNEL_HALF, tr1 - tr0, GY, th - GY, COL.cream, { top: 'smooth' });
    b.box(0, tr0 - 0.02, 2.6, 0.06, GY, 2.1, COL.window, { top: false });
    b.box(0, tr0 - 0.06, 2 * O.TUNNEL_HALF - 0.4, 0.1, th - 1.0, 0.75, COL.kerb, { top: false });
    for (const sx of [-1, 1]) b.box(sx * (O.TUNNEL_HALF + 0.6), tr0 + 1.4, 1.2, 2.8, GY, 1.0, COL.concreteB, { top: 'smooth' });
  }

  // -- the tall portal towers at both ends of the far terraces; the bulb clock on the left colonnade (_clockFrame)
  _towers(b) {
    const z0 = this.top.r + 0.3;
    const yTop = this.top.y;
    const tower = (x, z, rot, h, y0 = yTop) => {
      const P = (lx, lz) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];
      // two pylons and a block across the top with a dark opening under it
      for (const s of [-1, 1]) {
        const [px, pz] = P(s * 1.55, 0);
        b.box(px, pz, 0.95, 1.6, GY, y0 - 1 + h - GY, COL.cream, { rot, top: 'smooth' });
      }
      const [cx, cz] = P(0, 0);
      b.box(cx, cz, 4.1, 1.8, y0 - 1 + h, 2.6, COL.cream, { rot, top: 'smooth', roof: COL.snow });
      b.box(cx, cz, 2.0, 1.9, y0 - 1 + h + 0.7, 1.2, COL.window, { rot, top: false });
      b.box(cx, cz, 4.4, 2.1, y0 - 1 + h - 0.25, 0.25, COL.creamDark, { rot, top: false });
    };
    tower(-34.5, z0 + 1.2, 0, 9.5);
    tower(34.5, z0 + 1.2, 0, 9.5);
    this._clockFrame(b);
  }

  // -- the bulb clock: a long dark housing standing on the roof of the colonnade behind the left goal (+x: the
  // match camera looks from -z, so +x is on the left of its picture), over its middle, facing the pitch (-x); the lamp boxes themselves are a canvas on the housing's face (_clockBoard),
  // redrawn when the score / minute change. (Straight, on a curved roof: its ends stay on the slab.)
  _clockFrame(b) {
    const C = O.CLOCK;
    const { rTop, roofY } = this.colonnade;
    const w = C.CELLS * C.CELL + 0.6;
    const y0 = roofY + 0.66;
    const x = O.S + rTop + 1.25;
    b.box(x + 0.3, 0, 0.6, w, y0, C.H + 0.3, COL.clockBox, { top: 'smooth', roof: COL.snow });
    b.box(x - 0.05, 0, 0.12, w + 0.2, y0 - 0.02, 0.12, COL.creamDark, { top: false });
    this.clockAt = { x: x - 0.02, y: y0 + 0.15 };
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
    const on = [];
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

  // -- floodlights: four tall lattice masts at the corners; the panels of lamps: _lampPanels
  _floodlights(far, near) {
    for (const [x, z] of O.MASTS) {
      const b = z < 0 ? near : far;
      const H = O.MAST_H;
      b.box(x, z, 2.4, 2.4, GY, 1.0, COL.concreteDark, { top: 'smooth' });
      // a tapering lattice: four corner legs, cross bars every few units
      const seg = 9;
      for (let k = 0; k < seg; k++) {
        const y0 = GY + 1 + (k * (H - 1)) / seg;
        const h = (H - 1) / seg;
        const w = 1.7 - (k / seg) * 0.9;
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          b.box(x + (sx * w) / 2, z + (sz * w) / 2, 0.18, 0.18, y0, h, COL.mast, { top: false });
        }
        b.box(x, z - w / 2, w, 0.1, y0 + h - 0.1, 0.12, COL.mast, { top: false });
        b.box(x, z + w / 2, w, 0.1, y0 + h - 0.1, 0.12, COL.mast, { top: false });
        b.box(x - w / 2, z, 0.1, w, y0 + h - 0.1, 0.12, COL.mast, { top: false });
        b.box(x + w / 2, z, 0.1, w, y0 + h - 0.1, 0.12, COL.mast, { top: false });
      }
      this.masts.push({ x, z, h: H, near: z < 0 });
    }
  }

  // -- 1970s blocks of flats on the skyline, a few low buildings by the park
  _skyline(b) {
    const blocks = [
      // x, z, w, d, h
      [-150, 120, 46, 12, 34],
      [-95, 150, 40, 12, 40],
      [-30, 175, 54, 12, 30],
      [40, 165, 40, 12, 44],
      [105, 140, 50, 12, 34],
      [165, 90, 14, 44, 38],
      [175, 10, 14, 50, 30],
      [-175, 40, 14, 48, 36],
      [-170, -60, 14, 40, 28],
      [150, -110, 44, 12, 26],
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
    const pts = ovalPoints(O.WALL_IN - 0.02, 20, 10);
    const pos = [];
    const uv = [];
    const nor = [];
    const rnd = mulberry(7);
    const h = 0.8;
    const y0 = GY + 0.12;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 0.5) continue;
      if (rnd() < 0.18) continue; // gaps between the cloths
      const k = Math.floor(rnd() * count);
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
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.adMat);
    mesh.name = 'OldReymontaAds';
    this.group.add(mesh);
  }

  // -- the lamp panels on the masts: a grid of round lamps on a dark frame, turned to the centre spot
  _lampPanels() {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 96;
    const g = cv.getContext('2d');
    g.fillStyle = '#2a2d31';
    g.fillRect(0, 0, 128, 96);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const x = 12 + c * 20.8;
        const y = 13 + r * 23;
        const gr = g.createRadialGradient(x, y, 1, x, y, 9);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(0.6, '#fff1cf');
        gr.addColorStop(1, '#8c826b');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(x, y, 8.5, 0, Math.PI * 2);
        g.fill();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lampTex = tex;
    this.lampMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6 });
    this.housingMat = new THREE.MeshLambertMaterial({ color: 0x3a3d41 });
    this.lampSprites = [];
    this.beams = [];
    const panel = new THREE.PlaneGeometry(6.4, 4.8);
    const back = new THREE.BoxGeometry(6.8, 5.2, 0.35);
    for (const m of this.masts) {
      const head = new THREE.Group();
      head.position.set(m.x, GY + m.h + 2.2, m.z);
      head.lookAt(0, 0, 0);
      const housing = new THREE.Mesh(back, this.housingMat);
      housing.position.z = -0.2;
      const face = new THREE.Mesh(panel, this.lampMat);
      head.add(housing, face);
      const parent = m.near ? this.nearGroup : this.group;
      parent.add(head);
      // lit: a glare round the head and a beam down to the pitch through the damp air
      if (this.flareTex) {
        const mat = new THREE.SpriteMaterial({ map: this.flareTex, color: 0xfff4dc, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        const s = new THREE.Sprite(mat);
        const toC = new THREE.Vector3(-m.x, 0, -m.z).normalize();
        s.position.set(m.x + toC.x * 0.8, GY + m.h + 2.2, m.z + toC.z * 0.8);
        s.scale.set(17, 12, 1);
        s.renderOrder = 3;
        parent.add(s);
        this.lampSprites.push(s);
      }
      if (this.coneMat) {
        const apex = new THREE.Vector3(m.x, GY + m.h + 2.2, m.z);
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
      [0.24, 2.2, 0.24, 0, 7.4, 0, 0, 0],
      [0.2, 1.6, 0.2, 1.6, 7.4, 0, -0.9, 0],
      [0.2, 1.5, 0.2, -1.5, 6.9, 0.3, 0.9, 0],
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

  /** k: 0 = night .. 1 = day (dayLight.js, like the city). */
  setDaylight(k = 1) {
    const wall = O.NIGHT_WALL + (1 - O.NIGHT_WALL) * k;
    for (const m of Object.values(this.mats)) m.color.setScalar(wall);
    for (const m of [...(this.treeMats || []), this.housingMat, this.adMat, this.clockMat].filter(Boolean)) {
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
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of [...Object.values(this.mats), ...(this.treeMats || []), this.lampMat, this.housingMat, this.adMat, this.clockMat]) m?.dispose();
    for (const s of this.lampSprites || []) s.material.dispose(); // (the flare texture and beam shader are the stadium's)
    for (const t of [...Object.values(this.tex), this.adTex, this.lampTex, this.clock?.face.t, this.clock?.glow.t]) t?.dispose?.();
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
  const share = density === 'low' ? O.FAN_3D_LOW : O.FAN_3D;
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
    const y = GY + 0.55 + (r + 1) * O.ROW_RISE + 0.45;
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
      // aisles (as the terraces' darker strips): roughly every 6th segment's first third
      if (r >= rowsAt(x, z, rows)) continue;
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
  for (let r = 0; r < 6; r++) {
    const z = z0 + 0.6 + r * 1.0 - 0.05;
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
  seats.fills = fills;
  return seats;
}
