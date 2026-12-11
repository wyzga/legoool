// The stadium's neighbourhood in bricks, so the display model no longer floats over an empty tabletop:
// a studded baseplate city around the plaza, laid out after the real surroundings of the Reymonta 22
// stadium (game axes: +X = north / ul. Reymonta, -X = south / al. 3 Maja and the Błonia, +Z = east /
// Park Jordana, -Z = west / hotels; the main stand and the match cameras face east from the west side).
//
//   north   the training pitches (artificial + grass, fences, floodlight masts), a big car park, the
//           sports halls (SaunaPark, Well Fitness), ul. Reymonta and the university blocks across it
//   west    the hotel and residence blocks with their courtyards, Hotel Kraków, a street, two more pitches
//   south   the car parks along al. 3 Maja (tree rows between the bays), the avenue, the open Błonia
//   east    the road along the east stand, Park Jordana: lawns, tree clumps, paths, the round plaza with
//           its radial alleys, the seasonal ice rink, the round water playground, a pavilion
//
// Built once (stadium.js init), static, no shadows. The buildings are LEGO models: a merged mesh of studded
// tops and brick sides (shop ground floors with awnings, plate bands between floors, parapets one stud wide,
// roof kits: lift rooms, AC boxes, water tanks) plus instanced window parts: frames, glass, lit glass (warm or
// cool tints) and the roof studs. Then instanced trees (trunks + crowns), cars (bodies + cabins; the car parks
// fill first) and street lamps (poles + heads): ~15 draw calls in all. LOW_END: fewer trees, cars and lamps,
// flat parapets, no mullions. Day / night (dayLight.js -> setDaylight): by night the walls dim, windows and
// lamp heads light up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SURROUND = Object.freeze({
  RADIUS: 300, // the city baseplate (inside the sky dome, 310)
  GROUND_Y: -0.06, // its top: the plaza's top is at -0.02, its black rim at +0.36
  STUD: 0.5, // game units per stud (the pitch's studs are 0.25)
  BRICK_H: 0.6, // 1.2 studs
  PLATE: 0.16,
  FLOOR_H: 3, // window rows
  BAY_W: 3,
  NIGHT_WALL: 0.42, // wall / ground colour by night (the floodlights are a stadium away)
  NIGHT_WINDOWS: 1.15,
  NIGHT_LAMPS: 2.4,
  DAY_LAMPS: 0.08,
  TREES: 520,
  TREES_LOW: 210,
  CARS: 620,
  CARS_LOW: 200,
  PARK_FILL: 0.86, // share of car park bays taken (a match day)
});

// LEGO-ish colours
export const C = {
  grass: 0x4c8a3c,
  grassDark: 0x3d7432,
  turf: 0x2f6f3a,
  turfArt: 0x1f5c3a,
  road: 0x4a4d50,
  sidewalk: 0xa0a5a9,
  curb: 0xc9cccf,
  parking: 0x5b5e61,
  white: 0xf2f3f2,
  path: 0xd9c49a,
  plaza: 0xbfb8a8,
  water: 0x3f8fd2,
  ice: 0xdff1fb,
  lbg: 0xa0a5a9,
  dbg: 0x6c6e68,
  tan: 0xe4cd9e,
  darkTan: 0x958a73,
  sand: 0x8aa1b4,
  darkRed: 0x8b2a22,
  brown: 0x6b3b22,
  orange: 0xc9682a,
  black: 0x2b2d31,
  blue: 0x2f5fa8,
  fence: 0x2e5a3c,
  trunk: 0x5a3a22,
  // the brighter LEGO colours of the blocks (walls, trims, awnings)
  brightRed: 0xc91a09,
  brightYellow: 0xf2cd37,
  brightBlue: 0x0055bf,
  darkBlue: 0x0a3463,
  sandBlue: 0x6074a1,
  sandGreen: 0xa0bcac,
  medAzure: 0x36aebf,
  reddishBrown: 0x582a12,
  darkGreen: 0x184632,
  nougat: 0xaa7d55,
  glass: 0x3d5f80,
};

// ------------------------------------------------------------------------------------------- textures
function canvasTex(w, h, draw, { srgb = true, aniso = 8 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One stud per tile (the corners are flat plate: smooth tops sample uv 0.04, 0.04). */
export function studTexture(aniso) {
  return canvasTex(64, 64, (g, w) => {
    g.fillStyle = '#ebebeb';
    g.fillRect(0, 0, w, w);
    const c = w / 2;
    const r = w * 0.3;
    g.fillStyle = 'rgba(0,0,0,0.16)'; // contact shadow, down-right
    g.beginPath();
    g.arc(c + 2, c + 3, r + 1.5, 0, Math.PI * 2);
    g.fill();
    const gr = g.createRadialGradient(c - r * 0.35, c - r * 0.35, r * 0.1, c, c, r);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.75, '#f1f1f1');
    gr.addColorStop(1, '#c9c9c9');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fill();
  }, { aniso });
}

/** Brick courses on the walls: 4 studs wide x 2 bricks tall, staggered vertical joints. */
export function brickTexture(aniso) {
  return canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#ececec';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#b4b4b4';
    g.fillRect(0, 0, w, 2);
    g.fillRect(0, h / 2, w, 2);
    g.fillRect(0, 0, 2, h / 2);
    g.fillRect(w / 2, h / 2, 2, h / 2);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, 2, w, 1);
    g.fillRect(0, h / 2 + 2, w, 1);
  }, { aniso });
}

// ------------------------------------------------------------------------------------- merged builder
export const MAT_TOP = 0;
export const MAT_SIDE = 1;

export class BrickBuilder {
  constructor() {
    this.parts = [0, 1].map(() => ({ pos: [], nor: [], uv: [], col: [] }));
    this._c = new THREE.Color();
  }

  _quad(mat, a, b, c, d, n, uvs, color) {
    const p = this.parts[mat];
    this._c.set(color);
    for (const [v, uv] of [
      [a, uvs[0]],
      [b, uvs[1]],
      [c, uvs[2]],
      [a, uvs[0]],
      [c, uvs[2]],
      [d, uvs[3]],
    ]) {
      p.pos.push(v[0], v[1], v[2]);
      p.nor.push(n[0], n[1], n[2]);
      p.uv.push(uv[0], uv[1]);
      p.col.push(this._c.r, this._c.g, this._c.b);
    }
  }

  _tri(mat, a, b, c, n, color, uvOf = () => [0.04, 0.04]) {
    const p = this.parts[mat];
    this._c.set(color);
    for (const v of [a, b, c]) {
      const uv = uvOf(v);
      p.pos.push(v[0], v[1], v[2]);
      p.nor.push(n[0], n[1], n[2]);
      p.uv.push(uv[0], uv[1]);
      p.col.push(this._c.r, this._c.g, this._c.b);
    }
  }

  /**
   * A box: centre (x, z), size w (along x) x d (along z), from y0 up h, turned rot about Y.
   * top: 'stud' | 'smooth' | false; sides: 'brick' | false; roof: top colour (default color).
   */
  box(x, z, w, d, y0, h, color, { rot = 0, top = 'stud', sides = 'brick', roof = null } = {}) {
    const S = SURROUND;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const P = (lx, lz, y) => [x + lx * cs + lz * sn, y, z - lx * sn + lz * cs];
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    const c = [P(-hw, -hd, 0), P(hw, -hd, 0), P(hw, hd, 0), P(-hw, hd, 0)].map((q) => [q[0], 0, q[2]]);
    if (top) {
      const tc = roof ?? color;
      const v = c.map((q) => [q[0], y1, q[2]]);
      const uvs = top === 'stud' ? v.map((q) => [q[0] / S.STUD, q[2] / S.STUD]) : v.map(() => [0.04, 0.04]);
      // (counter-clockwise from above: normal up)
      this._quad(MAT_TOP, v[0], v[3], v[2], v[1], [0, 1, 0], [uvs[0], uvs[3], uvs[2], uvs[1]], tc);
    }
    if (!sides || h < 0.02) return;
    for (let i = 0; i < 4; i++) {
      const a = c[i];
      const b = c[(i + 1) % 4];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const nx = (b[2] - a[2]) / len;
      const nz = -(b[0] - a[0]) / len;
      const u0 = (a[0] + a[2]) / (S.STUD * 4);
      const u1 = u0 + len / (S.STUD * 4);
      const v0 = y0 / (S.BRICK_H * 2);
      const v1 = y1 / (S.BRICK_H * 2);
      // (b, a, a-top, b-top: counter-clockwise seen from outside)
      this._quad(
        MAT_SIDE,
        [b[0], y0, b[2]],
        [a[0], y0, a[2]],
        [a[0], y1, a[2]],
        [b[0], y1, b[2]],
        [nx, 0, nz],
        [
          [u1, v0],
          [u0, v0],
          [u0, v1],
          [u1, v1],
        ],
        color
      );
    }
  }

  /** A flat ring (or a disc with r0 = 0): plaza paths, the rink, the water playground. */
  ring(x, z, r0, r1, y0, h, color, seg = 48, top = 'smooth') {
    const S = SURROUND;
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const o0 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
      const o1 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
      const uvOf = (q) => (top === 'stud' ? [q[0] / S.STUD, q[2] / S.STUD] : [0.04, 0.04]);
      if (r0 > 0.01) {
        const i0 = [x + Math.cos(a0) * r0, y1, z + Math.sin(a0) * r0];
        const i1 = [x + Math.cos(a1) * r0, y1, z + Math.sin(a1) * r0];
        this._quad(MAT_TOP, i0, i1, o1, o0, [0, 1, 0], [uvOf(i0), uvOf(i1), uvOf(o1), uvOf(o0)], color);
        // inner wall (the rink's boards are seen from inside too)
        const vb = [0, y0 / (S.BRICK_H * 2)];
        const vt = [0, y1 / (S.BRICK_H * 2)];
        this._quad(
          MAT_SIDE,
          [i0[0], y0, i0[2]],
          [i1[0], y0, i1[2]],
          i1,
          i0,
          [-Math.cos((a0 + a1) / 2), 0, -Math.sin((a0 + a1) / 2)],
          [vb, [0.5, vb[1]], [0.5, vt[1]], vt],
          color
        );
      } else {
        this._tri(MAT_TOP, [x, y1, z], o1, o0, [0, 1, 0], color, uvOf);
      }
      // outer wall
      const nx = Math.cos((a0 + a1) / 2);
      const nz = Math.sin((a0 + a1) / 2);
      this._quad(
        MAT_SIDE,
        [o1[0], y0, o1[2]],
        [o0[0], y0, o0[2]],
        o0,
        o1,
        [nx, 0, nz],
        [
          [0, y0 / (S.BRICK_H * 2)],
          [0.5, y0 / (S.BRICK_H * 2)],
          [0.5, y1 / (S.BRICK_H * 2)],
          [0, y1 / (S.BRICK_H * 2)],
        ],
        color
      );
    }
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    // typed arrays copied part by part: push(...hugeArray) passes every number as an argument and
    // overflows the call stack on phones (Chrome on Android: "Maximum call stack size exceeded")
    const join = (key) => {
      const out = new Float32Array(this.parts.reduce((n, p) => n + p[key].length, 0));
      let at = 0;
      for (const p of this.parts) {
        out.set(p[key], at);
        at += p[key].length;
      }
      return out;
    };
    let start = 0;
    this.parts.forEach((p, i) => {
      const n = p.pos.length / 3;
      if (n) geo.addGroup(start, n, i);
      start += n;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(join('pos'), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(join('nor'), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(join('uv'), 2));
    geo.setAttribute('color', new THREE.BufferAttribute(join('col'), 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

// ------------------------------------------------------------------------------------------- layout
// (game units; x = north, z = east; the plaza covers x in [-68.5, 68.5], z in [-68.7, 49.7])
const GY = SURROUND.GROUND_Y;
const ROAD_TOP = GY + 0.1;
const WALK_TOP = GY + 0.26;

// streets: { a: [x, z], b: [x, z], w: carriageway, walk: sidewalk width each side, dash }
const STREETS = [
  { name: 'Reymonta', a: [142, -262], b: [142, 262], w: 8, walk: 2.2, dash: true },
  { name: '3 Maja', a: [-130, -262], b: [-130, 262], w: 11, walk: 2.6, dash: true, median: true },
  { name: 'east', a: [-124, 63], b: [137, 63], w: 6.5, walk: 1.8 },
  { name: 'west', a: [-124, -82], b: [137, -82], w: 7, walk: 1.8, dash: true },
  { name: 'Chodowieckiego', a: [-124, -206], b: [137, -206], w: 6.5, walk: 1.8 },
];

// car parks: x0..x1, z0..z1, bays along x or z, tree rows between lots
const PARKS = [
  { x0: 74, x1: 131, z0: -6, z1: 57, rows: 'z' }, // north-east, by the training ground
  { x0: -122, x1: -75, z0: -74, z1: -16, rows: 'x' }, // south, three lots
  { x0: -122, x1: -75, z0: -12, z1: 54, rows: 'x' },
];

// training / club pitches: centre, length (along x), width, artificial
const PITCHES = [
  { x: 101, z: -58, len: 34, wid: 22, art: true, masts: true },
  { x: 101, z: -27, len: 34, wid: 22, art: false, masts: true },
  { x: 40, z: -248, len: 40, wid: 26, art: false },
  { x: -32, z: -252, len: 24, wid: 16, art: true, masts: true },
];

// buildings: x, z, w (along x), d (along z), h, kind ('block' | 'court' | 'hall'); LEGO colours: c walls, r roof,
// t trim (the plate bands, the parapet and its studs), f window frames, g ground floor, a shop awnings
const BUILDINGS = [
  // west: the residence / hotel complex with courtyards (by the main stand)
  { x: 8, z: -122, w: 44, d: 50, h: 18, c: C.white, r: C.lbg, t: C.brightRed, f: C.dbg, kind: 'court' },
  { x: -38, z: -128, w: 36, d: 40, h: 15, c: C.sandBlue, r: C.dbg, t: C.white, f: C.white, kind: 'court' },
  { x: -48, z: -95, w: 18, d: 14, h: 27, c: C.white, r: C.dbg, t: C.brightBlue, f: C.dbg, a: C.brightBlue, kind: 'block' }, // the hotel tower
  { x: -98, z: -158, w: 30, d: 32, h: 21, c: C.tan, r: C.dbg, t: C.reddishBrown, f: C.reddishBrown, kind: 'court' },
  { x: -98, z: -112, w: 22, d: 18, h: 12, c: C.brightYellow, r: C.dbg, t: C.white, f: C.white, a: C.brightRed, kind: 'block' },
  // north-west: sports halls by ul. Reymonta
  { x: 112, z: -150, w: 34, d: 26, h: 15, c: C.black, r: C.dbg, t: C.medAzure, f: C.lbg, a: C.medAzure, kind: 'block' },
  { x: 120, z: -106, w: 16, d: 34, h: 9, c: C.sandBlue, r: C.dbg, t: C.white, f: C.white, kind: 'hall' },
  { x: 92, z: -104, w: 18, d: 22, h: 8, c: C.lbg, r: C.orange, t: C.orange, f: C.white, kind: 'hall' },
  { x: 54, z: -112, w: 20, d: 16, h: 10, c: C.tan, r: C.dbg, t: C.darkRed, f: C.white, g: C.reddishBrown, a: C.darkGreen, kind: 'block' },
  // north-east corner of the park: the pavilion / club building
  { x: 104, z: 86, w: 22, d: 26, h: 11, c: C.white, r: C.sandGreen, t: C.darkGreen, f: C.darkGreen, a: C.darkGreen, kind: 'block' },
  // across ul. Reymonta: university and student blocks
  { x: 162, z: -228, w: 22, d: 30, h: 20, c: C.tan, r: C.dbg, t: C.reddishBrown, f: C.white, a: C.brightYellow, kind: 'block' },
  { x: 164, z: -170, w: 24, d: 28, h: 26, c: C.white, r: C.dbg, t: C.brightRed, f: C.dbg, a: C.brightRed, kind: 'block' },
  { x: 160, z: -118, w: 18, d: 36, h: 17, c: C.darkRed, r: C.dbg, t: C.tan, f: C.tan, a: C.tan, kind: 'block' },
  { x: 166, z: -66, w: 26, d: 30, h: 30, c: C.lbg, r: C.dbg, t: C.brightBlue, f: C.white, a: C.brightBlue, kind: 'block' },
  { x: 160, z: -18, w: 18, d: 40, h: 22, c: C.white, r: C.dbg, t: C.darkBlue, f: C.darkBlue, a: C.brightYellow, kind: 'block' },
  { x: 170, z: 34, w: 30, d: 34, h: 34, c: C.nougat, r: C.dbg, t: C.white, f: C.white, a: C.brightRed, kind: 'block' },
  { x: 162, z: 86, w: 20, d: 38, h: 24, c: C.tan, r: C.dbg, t: C.darkGreen, f: C.white, a: C.darkGreen, kind: 'block' },
  { x: 168, z: 140, w: 28, d: 40, h: 28, c: C.white, r: C.dbg, t: C.brightYellow, f: C.dbg, a: C.brightYellow, kind: 'block' },
  { x: 160, z: 196, w: 20, d: 34, h: 20, c: C.darkRed, r: C.dbg, t: C.white, f: C.white, a: C.brightBlue, kind: 'block' },
  { x: 206, z: -120, w: 26, d: 50, h: 22, c: C.lbg, r: C.dbg, t: C.brightRed, f: C.white, kind: 'court' },
  { x: 210, z: -40, w: 24, d: 40, h: 36, c: C.white, r: C.dbg, t: C.medAzure, f: C.medAzure, a: C.medAzure, kind: 'block' },
  { x: 206, z: 40, w: 30, d: 44, h: 26, c: C.tan, r: C.dbg, t: C.reddishBrown, f: C.reddishBrown, kind: 'court' },
  { x: 208, z: 120, w: 26, d: 40, h: 30, c: C.sandGreen, r: C.dbg, t: C.white, f: C.white, a: C.brightRed, kind: 'block' },
  { x: 236, z: -10, w: 20, d: 60, h: 18, c: C.darkTan, r: C.dbg, t: C.tan, f: C.tan, a: C.darkGreen, kind: 'block' },
  { x: 240, z: 70, w: 22, d: 40, h: 22, c: C.brightYellow, r: C.dbg, t: C.white, f: C.white, a: C.brightBlue, kind: 'block' },
  // far west, between the streets
  { x: 96, z: -238, w: 30, d: 26, h: 16, c: C.lbg, r: C.dbg, t: C.brightRed, f: C.white, a: C.brightRed, kind: 'block' },
  { x: -86, z: -236, w: 34, d: 28, h: 14, c: C.tan, r: C.brown, t: C.brightBlue, f: C.white, a: C.brightBlue, kind: 'block' },
  { x: -40, z: -168, w: 16, d: 20, h: 9, c: C.white, r: C.dbg, t: C.brightRed, f: C.dbg, kind: 'hall' },
];

// Park Jordana: round plaza with radial alleys, the ice rink, the water playground, paths
const PARK = {
  x0: -124,
  x1: 136,
  z0: 69,
  plaza: { x: 2, z: 206, r: 21, w: 3.4, spokes: 8, spokeLen: 58 },
  rink: { x: 14, z: 104, r: 10 },
  splash: { x: -88, z: 92, r: 13 },
  // (x, z) polylines, 2.6 wide
  paths: [
    [[-124, 72], [-60, 120], [2, 185]],
    [[136, 70], [80, 130], [17, 191]],
    [[14, 70], [14, 92]],
    [[14, 116], [6, 185]],
    [[-124, 160], [-60, 190], [-19, 203]],
    [[60, 260], [20, 222]],
    [[-60, 262], [-14, 222]],
    [[-75, 92], [-42, 120]],
  ],
};

// -------------------------------------------------------------------------------------- building it
export function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};

// The seating bowl as the camera's blinkers (outOfView): the back of the top rows of the stands
// behind the goals (x) and of the long stands (z), and heights safely below those rows' tops
// (15.1 / 16.7; the facades behind them go up to 19.4).
const BOWL = { X: 55, Z: 43, TOP_X: 13.5, TOP_Z: 15 };

function plazaHit(x, z, m = 0) {
  return x > -68.5 - m && x < 68.5 + m && z > -68.7 - m && z < 49.7 + m;
}

export class Surroundings {
  constructor({ maxAnisotropy = 8, low = false } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'StadiumSurroundings';
    this.low = low;
    this.rnd = mulberry(1906); // Wisła's founding year: the same city every time
    this.blockers = []; // [x0, x1, z0, z1] footprints trees / cars keep off
    this.lampSpots = [];
    this.carSpots = [];
    this.treeSpots = [];
    // each part on its own: one that fails on some device (logged, ?diag=1 shows it) leaves the rest standing
    this.errors = [];
    const step = (name, fn) => {
      try {
        fn();
      } catch (err) {
        this.errors.push(`${name}: ${err?.message || err}`);
        console.warn(`[Surroundings] ${name} not built:`, err);
      }
    };
    const aniso = Math.min(8, maxAnisotropy);
    this.tex = {};
    step('textures', () => {
      this.tex = { stud: studTexture(aniso), brick: brickTexture(aniso) };
    });

    const b = new BrickBuilder();
    // (the ground is a mesh of its own: it stays in the picture when the rest is switched off, see setInView)
    const bg = new BrickBuilder();
    step('ground', () => this._ground(bg));
    step('streets', () => this._streets(b));
    step('carParks', () => this._carParks(b));
    step('pitches', () => this._pitches(b));
    step('buildings', () => this._buildings(b));
    step('park', () => this._park(b));
    step('verges', () => this._verges(b));

    this.mats = {
      top: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.stud || null }),
      side: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.brick || null }),
    };
    step('groundMesh', () => {
      const mesh = new THREE.Mesh(bg.geometry(), [this.mats.top, this.mats.side]);
      mesh.name = 'SurroundingsGround';
      mesh.receiveShadow = false;
      mesh.castShadow = false;
      this.group.add(mesh);
      this.groundMesh = mesh;
    });
    step('city', () => {
      const mesh = new THREE.Mesh(b.geometry(), [this.mats.top, this.mats.side]);
      mesh.name = 'SurroundingsCity';
      mesh.receiveShadow = false;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.cityMesh = mesh;
    });

    step('trees', () => this._trees());
    step('cars', () => this._cars());
    step('lamps', () => this._lamps());
    step('buildingParts', () => this._buildingParts());
    this.group.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
    this.setDaylight(0);
  }

  // -- ground: one round studded baseplate (grass) under everything
  _ground(b) {
    const R = SURROUND.RADIUS;
    b.ring(0, 0, 0, R, GY - 3.2, 3.2, C.grass, 96, 'stud');
  }

  _streets(b) {
    for (const s of STREETS) {
      const [ax, az] = s.a;
      const [bx, bz] = s.b;
      const len = Math.hypot(bx - ax, bz - az);
      const rot = Math.atan2(-(bz - az), bx - ax); // box local x along the street
      const cx = (ax + bx) / 2;
      const cz = (az + bz) / 2;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      const nx = -uz; // across
      const nz = ux;
      // carriageway (smooth asphalt), sidewalks (studded, raised), curbs
      b.box(cx, cz, len, s.w, GY, ROAD_TOP - GY, C.road, { rot, top: 'smooth', sides: false });
      for (const side of [-1, 1]) {
        const off = s.w / 2 + s.walk / 2;
        b.box(cx + nx * off * side, cz + nz * off * side, len, s.walk, GY, WALK_TOP - GY, C.sidewalk, { rot, top: 'stud' });
        b.box(cx + nx * (s.w / 2 + 0.15) * side, cz + nz * (s.w / 2 + 0.15) * side, len, 0.3, GY, WALK_TOP - GY + 0.04, C.curb, { rot, top: 'smooth' });
        // lamps along the far edge of the sidewalk, staggered
        for (let t = 8 + (side > 0 ? 8 : 0); t < len - 4; t += 30) {
          const lx = ax + ux * t + nx * (s.w / 2 + s.walk - 0.5) * side;
          const lz = az + uz * t + nz * (s.w / 2 + s.walk - 0.5) * side;
          if (!plazaHit(lx, lz, 1)) this.lampSpots.push({ x: lx, z: lz, y: WALK_TOP, face: Math.atan2(-nx * side, -nz * side) });
        }
      }
      if (s.median) {
        b.box(cx, cz, len, 2.4, GY, WALK_TOP - GY + 0.1, C.grassDark, { rot, top: 'stud' });
        for (let t = 6; t < len - 4; t += 9) this.treeSpots.push({ x: ax + ux * t, z: az + uz * t, s: 0.85, planted: true });
      }
      // lane markings: white tiles
      if (s.dash) {
        for (let t = 2; t < len - 2; t += 6) {
          const off = s.median ? 2.2 : 0;
          for (const side of s.median ? [-1, 1] : [0]) {
            b.box(ax + ux * (t + 1.5) + nx * off * side, az + uz * (t + 1.5) + nz * off * side, 3, 0.28, ROAD_TOP, 0.02, C.white, { rot, top: 'smooth', sides: false });
          }
        }
      }
      // parked cars along the kerb (one side), here and there
      for (let t = 12; t < len - 10; t += 7) {
        if (this.rnd() < 0.45) continue;
        const off = s.w / 2 - 1.2;
        const x = ax + ux * t + nx * off;
        const z = az + uz * t + nz * off;
        if (!plazaHit(x, z, 2)) this.carSpots.push({ x, z, y: ROAD_TOP, rot: Math.atan2(-uz, ux) });
      }
      this.blockers.push({ seg: [ax, az, bx, bz], r: s.w / 2 + s.walk + 0.8 });
    }
  }

  _carParks(b) {
    for (const p of PARKS) {
      const w = p.x1 - p.x0;
      const d = p.z1 - p.z0;
      b.box((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, w, d, GY, ROAD_TOP - GY + 0.02, C.parking, { top: 'smooth', sides: 'brick' });
      const y = ROAD_TOP + 0.02;
      // rows of bays: pairs of rows facing each other, an aisle between pairs
      const along = p.rows === 'x'; // the rows run along x (cars point along z)
      const rowLen = along ? w : d;
      const across = along ? d : w;
      const base = along ? p.z0 : p.x0;
      for (let r0 = 1.5; r0 + 10 < across; r0 += 15) {
        for (const [ro, dir] of [
          [r0 + 2.5, 1],
          [r0 + 7.5, -1],
        ]) {
          const rowC = base + ro;
          for (let t = 1.6; t < rowLen - 1.6; t += 2.6) {
            const a = (along ? p.x0 : p.z0) + t;
            // bay line
            if (along) b.box(a - 1.3, rowC, 0.12, 4.4, y, 0.02, C.white, { top: 'smooth', sides: false });
            else b.box(rowC, a - 1.3, 4.4, 0.12, y, 0.02, C.white, { top: 'smooth', sides: false });
            if (this.rnd() < SURROUND.PARK_FILL) {
              const x = along ? a : rowC;
              const z = along ? rowC : a;
              this.carSpots.push({ x, z, y, rot: (along ? Math.PI / 2 : 0) + (dir > 0 ? 0 : Math.PI), park: true });
            }
          }
        }
        // a tree row on a planted island after each pair (not past the far edge)
        const isl = r0 + 12;
        if (isl + 1.5 < across) {
          if (along) b.box((p.x0 + p.x1) / 2, base + isl, w - 2, 2, GY, WALK_TOP - GY, C.grassDark, { top: 'stud' });
          else b.box(base + isl, (p.z0 + p.z1) / 2, 2, d - 2, GY, WALK_TOP - GY, C.grassDark, { top: 'stud' });
          for (let t = 3; t < rowLen - 3; t += 7) {
            const x = along ? p.x0 + t : base + isl;
            const z = along ? base + isl : p.z0 + t;
            this.treeSpots.push({ x, z, s: 0.75, planted: true });
          }
        }
      }
      this.blockers.push({ rect: [p.x0, p.x1, p.z0, p.z1] });
      // lamps at the corners
      for (const [x, z] of [
        [p.x0 + 1, p.z0 + 1],
        [p.x1 - 1, p.z1 - 1],
        [p.x0 + 1, p.z1 - 1],
        [p.x1 - 1, p.z0 + 1],
      ]) {
        this.lampSpots.push({ x, z, y: ROAD_TOP, face: Math.atan2((p.x0 + p.x1) / 2 - x, (p.z0 + p.z1) / 2 - z) });
      }
    }
  }

  _pitches(b) {
    for (const p of PITCHES) {
      const L = p.len;
      const W = p.wid;
      const y = GY + 0.12;
      const turf = p.art ? C.turfArt : C.turf;
      // surround (a little wider), the turf, white tile lines
      b.box(p.x, p.z, L + 6, W + 6, GY, 0.1, p.art ? 0x6b2d2a : C.grassDark, { top: 'stud', sides: 'brick' });
      b.box(p.x, p.z, L, W, GY, y - GY, turf, { top: 'stud', sides: 'brick' });
      const line = (x, z, w, d) => b.box(x, z, w, d, y, 0.025, C.white, { top: 'smooth', sides: false });
      const t = 0.3;
      line(p.x, p.z - W / 2 + t / 2, L, t);
      line(p.x, p.z + W / 2 - t / 2, L, t);
      line(p.x - L / 2 + t / 2, p.z, t, W);
      line(p.x + L / 2 - t / 2, p.z, t, W);
      line(p.x, p.z, t, W);
      b.ring(p.x, p.z, W * 0.16 - t, W * 0.16, y, 0.025, C.white, 28);
      for (const s of [-1, 1]) {
        // penalty box: three lines
        line(p.x + s * (L / 2 - L * 0.16), p.z, t, W * 0.5);
        line(p.x + s * (L / 2 - L * 0.08), p.z - W * 0.25, L * 0.16, t);
        line(p.x + s * (L / 2 - L * 0.08), p.z + W * 0.25, L * 0.16, t);
        // goal: white posts and bar (bricks)
        const gx = p.x + s * (L / 2 + 0.4);
        b.box(gx, p.z - 2.4, 0.3, 0.3, y, 1.8, C.white, { top: 'smooth' });
        b.box(gx, p.z + 2.4, 0.3, 0.3, y, 1.8, C.white, { top: 'smooth' });
        b.box(gx, p.z, 0.3, 5.1, y + 1.8, 0.3, C.white, { top: 'smooth' });
      }
      // fence: low green wall with posts
      const fx = L / 2 + 3;
      const fz = W / 2 + 3;
      const fh = 2.4;
      b.box(p.x, p.z - fz, 2 * fx, 0.25, GY, fh, C.fence, { top: 'smooth' });
      b.box(p.x, p.z + fz, 2 * fx, 0.25, GY, fh, C.fence, { top: 'smooth' });
      b.box(p.x - fx, p.z, 0.25, 2 * fz, GY, fh, C.fence, { top: 'smooth' });
      b.box(p.x + fx, p.z, 0.25, 2 * fz, GY, fh, C.fence, { top: 'smooth' });
      if (p.masts) {
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const mx = p.x + sx * (fx - 1);
          const mz = p.z + sz * (fz + 0.8);
          b.box(mx, mz, 0.5, 0.5, GY, 14, C.lbg, { top: 'smooth' });
          this.lampSpots.push({ x: mx, z: mz, y: GY + 14, face: Math.atan2(p.x - mx, p.z - mz), mast: true });
        }
      }
      this.blockers.push({ rect: [p.x - fx - 1, p.x + fx + 1, p.z - fz - 1.5, p.z + fz + 1.5] });
    }
  }

  // -- the blocks, built like LEGO sets: brick walls with real window parts (frame, sill, mullion, glass), a plate
  // band in the trim colour at every floor, shop windows with awnings on the ground floor, a one-stud parapet
  // with real studs round the roof, roof boxes and tanks. Windows and studs are instanced (_buildingParts).
  _buildings(b) {
    this.wins = []; // { x, y, z, yaw, sx, sy, frame, lit }
    this.studs = []; // { x, y, z, color }
    for (const bd of BUILDINGS) {
      const { x, z, w, d, h } = bd;
      const y0 = GY + 0.3;
      b.box(x, z, w + 2, d + 2, GY, 0.3, C.lbg, { top: 'stud' }); // the plinth plate
      if (bd.kind === 'court') {
        const t = Math.min(11, Math.min(w, d) * 0.32);
        const wings = [
          [x - w / 2 + t / 2, z, t, d, h],
          [x + w / 2 - t / 2, z, t, d, h],
          [x, z - d / 2 + t / 2, w - 2 * t, t, h - SURROUND.FLOOR_H],
          [x, z + d / 2 - t / 2, w - 2 * t, t, h - SURROUND.FLOOR_H],
        ];
        const rects = wings.map(([cx, cz, ww, dd]) => [cx - ww / 2, cx + ww / 2, cz - dd / 2, cz + dd / 2]);
        wings.forEach(([cx, cz, ww, dd, hh], i) => this._wing(b, bd, cx, cz, ww, dd, y0, hh, { others: rects.filter((_, j) => j !== i) }));
        b.box(x, z, w - 2 * t, d - 2 * t, y0, 0.12, C.grassDark, { top: 'stud', sides: false }); // courtyard
        this.treeSpots.push({ x, z, s: 0.8, planted: true });
      } else if (bd.kind === 'hall') {
        // a sports hall: plain brick walls, one long row of wide windows, a stepped roof
        b.box(x, z, w, d, y0, h, bd.c, { roof: bd.r });
        b.box(x, z, w + 0.24, d + 0.24, y0 + h * 0.42 - 0.1, 0.2, bd.t ?? C.white, { top: 'smooth' });
        this._facadeRow(x, z, w, d, y0 + h * 0.66, SURROUND.BAY_W * 1.7, 1.6, 1.15, bd.f ?? C.white, []);
        this._parapet(b, x, z, w, d, y0 + h, bd.t ?? C.white);
        b.box(x, z, w * 0.78, d * 0.78, y0 + h, 0.9, bd.r, { roof: bd.r }); // roof step
      } else {
        const top = this._wing(b, bd, x, z, w, d, y0, h, { shops: true });
        this._roofKit(b, bd, x, z, w, d, top);
      }
      this.blockers.push({ rect: [x - w / 2 - 2, x + w / 2 + 2, z - d / 2 - 2, z + d / 2 + 2] });
    }
  }

  /** The four outward faces of an axis-aligned footprint: fn(ax, az, ux, uz, nx, nz, len). */
  _faces(cx, cz, w, d, fn) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    fn(x0, z0, 1, 0, 0, -1, w);
    fn(x0, z1, 1, 0, 0, 1, w);
    fn(x0, z0, 0, 1, -1, 0, d);
    fn(x1, z0, 0, 1, 1, 0, d);
  }

  /**
   * One wing of a block: (a ground floor of shops,) floors of windows with a plate band between them, the
   * studded parapet. others: footprints of the same building's other wings (no windows into them).
   * Returns the height of the roof.
   */
  _wing(b, bd, cx, cz, w, d, y0, H, { others = [], shops = false } = {}) {
    const F = SURROUND.FLOOR_H;
    const BAY = SURROUND.BAY_W;
    const G = shops ? 3.3 : 0;
    const floors = Math.max(1, Math.round((H - G) / F));
    const top = y0 + G + floors * F;
    const trim = bd.t ?? C.white;
    const frame = bd.f ?? C.white;
    if (shops) b.box(cx, cz, w, d, y0, G, bd.g ?? C.dbg, { top: false });
    b.box(cx, cz, w, d, y0 + G, floors * F, bd.c, { roof: bd.r });
    // the plate bands (a little proud of the wall)
    for (let f = shops ? 0 : 1; f < floors; f++) b.box(cx, cz, w + 0.24, d + 0.24, y0 + G + f * F - 0.1, 0.2, trim, { top: 'smooth' });
    const inOther = (px, pz) => others.some(([a0, a1, b0, b1]) => px > a0 && px < a1 && pz > b0 && pz < b1);
    this._faces(cx, cz, w, d, (ax, az, ux, uz, nx, nz, len) => {
      const n = Math.floor((len - 0.6) / BAY);
      if (n < 1) return;
      const m0 = (len - n * BAY) / 2;
      const yaw = Math.atan2(nx, nz);
      for (let i = 0; i < n; i++) {
        const s = m0 + (i + 0.5) * BAY;
        const px = ax + ux * s;
        const pz = az + uz * s;
        if (inOther(px + nx * 0.6, pz + nz * 0.6)) continue;
        for (let f = 0; f < floors; f++) {
          this.wins.push({ x: px, z: pz, y: y0 + G + f * F + F * 0.5, yaw, sx: 1, sy: 1, frame, lit: this.rnd() < 0.5 });
        }
        if (shops) {
          // a shop window under a striped awning (every other bay in the awning colour, the rest white)
          this.wins.push({ x: px, z: pz, y: y0 + 1.45, yaw, sx: 1.55, sy: 1.25, frame: C.dbg, lit: this.rnd() < 0.7 });
          const along = Math.abs(ux) > 0.5;
          const aw = bd.a ?? trim;
          const col = i % 2 ? (aw === C.white ? trim : C.white) : aw;
          b.box(px + nx * 0.6, pz + nz * 0.6, along ? BAY * 0.9 : 1.2, along ? 1.2 : BAY * 0.9, y0 + 2.75, 0.24, col, { top: 'smooth' });
        }
      }
    });
    this._parapet(b, cx, cz, w, d, top, trim);
    return top;
  }

  /** One row of windows round a footprint at height y (halls): bays of width bay, windows scaled sx, sy. */
  _facadeRow(cx, cz, w, d, y, bay, sx, sy, frame, others) {
    this._faces(cx, cz, w, d, (ax, az, ux, uz, nx, nz, len) => {
      const n = Math.floor((len - 1) / bay);
      if (n < 1) return;
      const m0 = (len - n * bay) / 2;
      const yaw = Math.atan2(nx, nz);
      for (let i = 0; i < n; i++) {
        const s = m0 + (i + 0.5) * bay;
        const px = ax + ux * s;
        const pz = az + uz * s;
        if (others.some(([a0, a1, b0, b1]) => px > a0 && px < a1 && pz > b0 && pz < b1)) continue;
        this.wins.push({ x: px, z: pz, y, yaw, sx, sy, frame, lit: this.rnd() < 0.6 });
      }
    });
  }

  /** A one-stud parapet, one brick high, round the roof; real studs on it (not on low-end devices). */
  _parapet(b, cx, cz, w, d, y, color) {
    const T = SURROUND.STUD;
    const H = SURROUND.BRICK_H;
    const topKind = this.low ? 'stud' : 'smooth';
    b.box(cx, cz - d / 2 + T / 2, w, T, y, H, color, { top: topKind });
    b.box(cx, cz + d / 2 - T / 2, w, T, y, H, color, { top: topKind });
    b.box(cx - w / 2 + T / 2, cz, T, d - 2 * T, y, H, color, { top: topKind });
    b.box(cx + w / 2 - T / 2, cz, T, d - 2 * T, y, H, color, { top: topKind });
    if (this.low) return;
    const sy = y + H;
    for (let s = T / 2; s < w; s += T) {
      this.studs.push({ x: cx - w / 2 + s, y: sy, z: cz - d / 2 + T / 2, color });
      this.studs.push({ x: cx - w / 2 + s, y: sy, z: cz + d / 2 - T / 2, color });
    }
    for (let s = T * 1.5; s < d - T; s += T) {
      this.studs.push({ x: cx - w / 2 + T / 2, y: sy, z: cz - d / 2 + s, color });
      this.studs.push({ x: cx + w / 2 - T / 2, y: sy, z: cz - d / 2 + s, color });
    }
  }

  /** Roof clutter on a block: the lift room, air-con boxes, a round water tank. */
  _roofKit(b, bd, x, z, w, d, top) {
    const r = this.rnd;
    if (bd.h > 16) b.box(x + w * 0.15, z - d * 0.1, w * 0.35, d * 0.3, top, 2.4, C.lbg, { roof: C.dbg }); // lift room
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const ax = x + (r() - 0.5) * (w - 5);
      const az = z + (0.15 + r() * 0.3) * (d - 5) * (i % 2 ? 1 : -1);
      b.box(ax, az, 2, 1.5, top, 1.2, C.lbg, { roof: C.white });
      b.ring(ax, az, 0, 0.45, top + 1.2, 0.15, C.dbg, 10); // the fan
    }
    if (bd.h > 20 && r() < 0.7) {
      const tx = x - w * 0.25;
      const tz = z + d * 0.2;
      b.ring(tx, tz, 0, 1.4, top, 2.6, C.reddishBrown, 14, 'stud');
      b.ring(tx, tz, 0, 1.6, top + 2.6, 0.3, C.dbg, 14, 'stud');
    }
  }

  // -- instanced building parts: window frames (colour per window), glass (dark / lit by night), roof studs
  _buildingParts() {
    const wins = this.wins || [];
    const studs = this.studs || [];
    // (indexed boxes: ~7k windows, keep the vertex count down)
    const frameParts = [
      boxAt(1.5, 0.16, 0.24, 0, 0.82, 0.06), // head
      boxAt(1.8, 0.16, 0.42, 0, -0.86, 0.15), // sill
      boxAt(0.16, 1.8, 0.24, -0.67, 0, 0.06),
      boxAt(0.16, 1.8, 0.24, 0.67, 0, 0.06),
    ];
    if (!this.low) frameParts.push(boxAt(0.09, 1.56, 0.14, 0, 0, 0.06)); // mullion
    const frameGeo = mergeGeometries(frameParts);
    for (const g of frameParts) g.dispose();
    const glassGeo = boxAt(1.22, 1.56, 0.04, 0, 0, 0.03);
    const studGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8);
    studGeo.translate(0, 0.05, 0);
    const frameMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const glassMat = new THREE.MeshLambertMaterial({ color: C.glass });
    const litMat = new THREE.MeshLambertMaterial({ color: C.glass, emissive: 0xffffff, emissiveIntensity: SURROUND.NIGHT_WINDOWS });
    // lit windows: warm, white or a cool TV-blue (the instance colour tints the light, and the glass a little)
    litMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        'vec3 totalEmissiveRadiance = emissive;',
        'vec3 totalEmissiveRadiance = emissive;\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif'
      );
    };
    litMat.customProgramCacheKey = () => 'city-lit-windows-1';
    const tints = [0xffd9a0, 0xffd9a0, 0xffe9c8, 0xfff3e0, 0xbcd4ff];
    const studMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const lit = wins.filter((wi) => wi.lit);
    const dark = wins.filter((wi) => !wi.lit);
    const frames = new THREE.InstancedMesh(frameGeo, frameMat, wins.length);
    const glass = new THREE.InstancedMesh(glassGeo, glassMat, dark.length);
    const glassLit = new THREE.InstancedMesh(glassGeo, litMat, lit.length);
    const studMesh = new THREE.InstancedMesh(studGeo, studMat, studs.length);
    frames.name = 'SurroundingsWindowFrames';
    glass.name = 'SurroundingsWindowGlass';
    glassLit.name = 'SurroundingsWindowGlassLit';
    studMesh.name = 'SurroundingsRoofStuds';
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const col = new THREE.Color();
    const place = (wi) => {
      q.setFromAxisAngle(up, wi.yaw);
      p.set(wi.x, wi.y, wi.z);
      sc.set(wi.sx, wi.sy, 1);
      return m.compose(p, q, sc);
    };
    wins.forEach((wi, i) => {
      frames.setMatrixAt(i, place(wi));
      frames.setColorAt(i, col.set(wi.frame));
    });
    dark.forEach((wi, i) => glass.setMatrixAt(i, place(wi)));
    lit.forEach((wi, i) => {
      glassLit.setMatrixAt(i, place(wi));
      glassLit.setColorAt(i, col.set(tints[Math.floor(this.rnd() * tints.length)]));
    });
    q.identity();
    sc.set(1, 1, 1);
    studs.forEach((st, i) => {
      p.set(st.x, st.y, st.z);
      studMesh.setMatrixAt(i, m.compose(p, q, sc));
      studMesh.setColorAt(i, col.set(st.color));
    });
    for (const im of [frames, glass, glassLit, studMesh]) {
      if (!im.count) continue;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false;
      im.receiveShadow = false;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    this.bparts = { frames, glass, glassLit, studs: studMesh, frameMat, glassMat, litMat, studMat };
    this.wins = null;
    this.studs = null;
  }

  _park(b) {
    const P = PARK;
    const y = GY + 0.05;
    // round plaza: ring path + spokes + an inner lawn with a column
    const pl = P.plaza;
    b.ring(pl.x, pl.z, pl.r - pl.w, pl.r, GY, y - GY + 0.06, C.path, 56);
    b.ring(pl.x, pl.z, 0, 5.5, GY, y - GY + 0.06, C.plaza, 28);
    b.box(pl.x, pl.z, 1.4, 1.4, y + 0.06, 6, C.lbg, { top: 'smooth' });
    b.box(pl.x, pl.z, 2.4, 2.4, y + 0.06, 1.2, C.lbg, { top: 'stud' });
    for (let i = 0; i < pl.spokes; i++) {
      const a = (i / pl.spokes) * Math.PI * 2 + Math.PI / 8;
      const r0 = pl.r;
      const r1 = pl.r + pl.spokeLen * (0.55 + 0.45 * ((i * 7) % 3) / 2);
      const x0 = pl.x + Math.cos(a) * r0;
      const z0 = pl.z + Math.sin(a) * r0;
      let x1 = pl.x + Math.cos(a) * r1;
      let z1 = pl.z + Math.sin(a) * r1;
      const rr = Math.hypot(x1, z1);
      if (rr > SURROUND.RADIUS - 6) {
        x1 *= (SURROUND.RADIUS - 6) / rr;
        z1 *= (SURROUND.RADIUS - 6) / rr;
      }
      this._pathSeg(b, x0, z0, x1, z1, 2.6);
      // inner spokes to the centre lawn
      this._pathSeg(b, pl.x + Math.cos(a) * 5.5, pl.z + Math.sin(a) * 5.5, pl.x + Math.cos(a) * (pl.r - pl.w), pl.z + Math.sin(a) * (pl.r - pl.w), 1.6);
    }
    this.blockers.push({ circle: [pl.x, pl.z, pl.r + 1.5] });
    for (const path of P.paths) {
      for (let i = 0; i + 1 < path.length; i++) this._pathSeg(b, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], 2.6);
    }
    // the seasonal ice rink: white ice in a blue board ring, a hut
    const rk = P.rink;
    b.ring(rk.x, rk.z, rk.r + 1.6, rk.r + 4, GY, y - GY + 0.06, C.path, 40);
    b.ring(rk.x, rk.z, rk.r, rk.r + 0.5, GY, 1.1, C.blue, 40);
    b.ring(rk.x, rk.z, 0, rk.r, GY, 0.2, C.ice, 40);
    b.box(rk.x + rk.r + 6, rk.z, 4, 6, GY, 3.2, C.brown, { roof: C.white });
    this.blockers.push({ circle: [rk.x, rk.z, rk.r + 5] });
    // the round water playground: pale concrete, blue water, little jets
    const sp = P.splash;
    b.ring(sp.x, sp.z, 0, sp.r, GY, 0.35, C.plaza, 44, 'stud');
    b.ring(sp.x, sp.z, 0, sp.r * 0.62, GY + 0.35, 0.06, C.water, 40);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.box(sp.x + Math.cos(a) * sp.r * 0.38, sp.z + Math.sin(a) * sp.r * 0.38, 0.5, 0.5, GY + 0.35, 1.4, C.white, { top: 'smooth' });
    }
    b.ring(sp.x + sp.r * 0.9, sp.z + sp.r * 0.6, 0, 4, GY, 0.3, C.orange, 20, 'stud'); // play area
    this.blockers.push({ circle: [sp.x, sp.z, sp.r + 2] });

    // trees: clumps across the park, thinner on the lawns around the plaza
    const R = SURROUND.RADIUS - 6;
    const want = this.low ? 0.5 : 1;
    const clumps = [
      [-100, 120, 26, 34],
      [-40, 90, 18, 20],
      [60, 100, 20, 22],
      [110, 140, 26, 30],
      [-90, 220, 30, 40],
      [90, 220, 30, 40],
      [-20, 270, 24, 26],
      [40, 150, 14, 14],
      [-60, 160, 16, 16],
      [120, 255, 18, 16],
      [-115, 175, 14, 16],
    ];
    for (const [cx, cz, rad, n] of clumps) {
      for (let i = 0; i < n * want; i++) {
        const a = this.rnd() * Math.PI * 2;
        const r = Math.sqrt(this.rnd()) * rad;
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (x < P.x0 || x > P.x1 || z < P.z0 || Math.hypot(x, z) > R) continue;
        this.treeSpots.push({ x, z, s: 0.85 + this.rnd() * 0.6, park: true });
      }
    }
    // a line of trees between the east stand and the road (as on the map), and along the west road
    for (let x = -64; x <= 64; x += 7) this.treeSpots.push({ x, z: 55.5, s: 0.9 + this.rnd() * 0.3, planted: true });
    for (let x = -120; x <= 135; x += 9) this.treeSpots.push({ x, z: -73.5, s: 0.8 + this.rnd() * 0.3 });
  }

  _pathSeg(b, x0, z0, x1, z1, w) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.1) return;
    const rot = Math.atan2(-(z1 - z0), x1 - x0);
    b.box((x0 + x1) / 2, (z0 + z1) / 2, len + w * 0.6, w, GY, 0.1, C.path, { rot, top: 'smooth', sides: 'brick' });
    this.blockers.push({ seg: [x0, z0, x1, z1], r: w / 2 + 1.2 });
  }

  // loose trees on the grass between things (the Błonia's edge, corners of the blocks)
  _verges() {
    const R = SURROUND.RADIUS - 6;
    const n = this.low ? 60 : 140;
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const r = 75 + Math.sqrt(this.rnd()) * (R - 75);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (x < -140) {
        // the Błonia: open meadow, only its far rim has trees
        if (Math.hypot(x, z) < R - 30) continue;
      }
      this.treeSpots.push({ x, z, s: 0.8 + this.rnd() * 0.5 });
    }
  }

  _blocked(x, z, pad = 0) {
    if (plazaHit(x, z, 3)) return true;
    for (const bl of this.blockers) {
      if (bl.rect) {
        const [x0, x1, z0, z1] = bl.rect;
        if (x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad) return true;
      } else if (bl.circle) {
        if (Math.hypot(x - bl.circle[0], z - bl.circle[1]) < bl.circle[2] + pad) return true;
      } else if (bl.seg) {
        const [ax, az, bx, bz] = bl.seg;
        if (segDist(x, z, ax, az, bx, bz) < bl.r + pad) return true;
      }
    }
    return false;
  }

  // -- instanced trees: brick trunk + a stack of three crowns (LEGO-ish), greens varied per tree
  _trees() {
    const max = this.low ? SURROUND.TREES_LOW : SURROUND.TREES;
    const spots = [];
    for (const t of this.treeSpots) {
      if (spots.length >= max) break;
      // park clumps and verges keep off paths / buildings; the planted rows are placed on purpose
      if (!t.planted && this._treeBlocked(t)) continue;
      spots.push(t);
    }
    const trunkGeo = new THREE.BoxGeometry(0.7, 2.6, 0.7);
    trunkGeo.translate(0, 1.3, 0);
    const parts = [];
    for (const [w, h, y] of [
      [4.6, 1.8, 2.4],
      [3.6, 1.8, 4.2],
      [2.4, 1.6, 6.0],
      [1.1, 0.9, 7.6],
    ]) {
      const g = new THREE.BoxGeometry(w, h, w);
      g.translate(0, y + h / 2, 0);
      parts.push(g);
    }
    const crownGeo = mergeBoxGeos(parts);
    const trunkMat = new THREE.MeshLambertMaterial({ color: C.trunk });
    const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
    trunks.name = 'SurroundingsTreeTrunks';
    crowns.name = 'SurroundingsTreeCrowns';
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    const greens = [0x2f6b2c, 0x3f7f33, 0x4c8c37, 0x2a5e30, 0x5a9a3c, 0x376f2a];
    spots.forEach((t, i) => {
      const k = t.s;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.rnd() * Math.PI);
      s.set(k, k * (0.9 + this.rnd() * 0.3), k);
      p.set(t.x, GY, t.z);
      m.compose(p, q, s);
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, col.set(greens[Math.floor(this.rnd() * greens.length)]));
    });
    for (const im of [trunks, crowns]) {
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = false;
      im.receiveShadow = false;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    this.trees = { trunks, crowns, mats: [trunkMat, crownMat] };
  }

  _treeBlocked(t) {
    if (plazaHit(t.x, t.z, 2.5)) return true;
    if (Math.hypot(t.x, t.z) > SURROUND.RADIUS - 3) return true;
    for (const bl of this.blockers) {
      if (bl.rect) {
        const [x0, x1, z0, z1] = bl.rect;
        if (t.x > x0 && t.x < x1 && t.z > z0 && t.z < z1) return true;
      } else if (bl.circle) {
        if (Math.hypot(t.x - bl.circle[0], t.z - bl.circle[1]) < bl.circle[2]) return true;
      } else if (bl.seg) {
        const [ax, az, bx, bz] = bl.seg;
        if (segDist(t.x, t.z, ax, az, bx, bz) < bl.r) return true;
      }
    }
    return false;
  }

  // -- instanced cars: a body (colour per car) and a glass cabin
  _cars() {
    const max = this.low ? SURROUND.CARS_LOW : SURROUND.CARS;
    // (the car parks first: on a match day they are full; the kerbs get what is left)
    const spots = [...this.carSpots.filter((c) => c.park), ...this.carSpots.filter((c) => !c.park)].slice(0, max);
    const bodyGeo = mergeBoxGeos([boxAt(2.1, 0.62, 1.1, 0, 0.42, 0), boxAt(0.5, 0.36, 1.16, 0.62, 0.18, 0), boxAt(0.5, 0.36, 1.16, -0.62, 0.18, 0)]);
    const cabGeo = boxAt(1.15, 0.5, 1.0, -0.1, 0.98, 0);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const cabMat = new THREE.MeshLambertMaterial({ color: 0x27323f });
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, spots.length);
    const cabs = new THREE.InstancedMesh(cabGeo, cabMat, spots.length);
    bodies.name = 'SurroundingsCars';
    const paints = [0xc91a09, 0x0055bf, 0xf2f3f2, 0xf2cd37, 0x1b2a34, 0xa0a5a9, 0x237841, 0xe4cd9e, 0x6c6e68];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    spots.forEach((c, i) => {
      q.setFromAxisAngle(up, c.rot + (this.rnd() - 0.5) * 0.06);
      p.set(c.x, c.y, c.z);
      m.compose(p, q, one);
      bodies.setMatrixAt(i, m);
      cabs.setMatrixAt(i, m);
      bodies.setColorAt(i, col.set(paints[Math.floor(this.rnd() * paints.length)]));
    });
    for (const im of [bodies, cabs]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    this.cars = { bodies, cabs, mats: [bodyMat, cabMat] };
  }

  // -- instanced street lamps (and the training ground's mast heads)
  _lamps() {
    const spots = this.low ? this.lampSpots.filter((_, i) => i % 2 === 0 || this.lampSpots[i].mast) : this.lampSpots;
    const poleGeo = mergeBoxGeos([boxAt(0.22, 5.2, 0.22, 0, 2.6, 0), boxAt(0.18, 0.18, 1.3, 0, 5.1, 0.55)]);
    const headGeo = boxAt(0.5, 0.22, 0.8, 0, 4.92, 1.05);
    const mastHeadGeo = boxAt(2.4, 1.0, 0.5, 0, 0.5, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x4b4f55 });
    this.lampMat = new THREE.MeshLambertMaterial({ color: 0xfff3d6, emissive: 0xffd9a0, emissiveIntensity: SURROUND.NIGHT_LAMPS });
    const street = spots.filter((s) => !s.mast);
    const masts = spots.filter((s) => s.mast);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, street.length);
    const heads = new THREE.InstancedMesh(headGeo, this.lampMat, street.length);
    const mastHeads = new THREE.InstancedMesh(mastHeadGeo, this.lampMat, masts.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    street.forEach((s, i) => {
      q.setFromAxisAngle(up, s.face);
      p.set(s.x, s.y, s.z);
      m.compose(p, q, one);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
    });
    masts.forEach((s, i) => {
      q.setFromAxisAngle(up, s.face);
      p.set(s.x, s.y, s.z);
      m.compose(p, q, one);
      mastHeads.setMatrixAt(i, m);
    });
    for (const im of [poles, heads, mastHeads]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    this.lamps = { poles, heads, mastHeads, poleMat };
  }

  /**
   * True when nothing of the city can be in the camera's picture: every sight line inside it ends on
   * the ground between the stands or on a stand (the far one or one behind a goal) below its top row.
   * The match cameras are like that nearly all the time, and each of the city's 870 000 triangles
   * would then be drawn only to be covered. Replays, the intro, the low cameras and anything that
   * looks at the main stand or over the roofs keep the city.
   */
  outOfView(camera, nearSide = -1) {
    const B = BOWL;
    const e = camera.matrixWorld.elements;
    const px = e[12];
    const py = e[13];
    const pz = e[14];
    if (!(py > 0.5) || Math.abs(px) > B.X - 1 || Math.abs(pz) > B.Z - 1) return false;
    const v = this._viewRay || (this._viewRay = new THREE.Vector3());
    for (let i = 0; i < 25; i += 1) {
      v.set((i % 5) / 2 - 1, Math.floor(i / 5) / 2 - 1, 0.5).unproject(camera);
      const dx = v.x - px;
      const dy = v.y - py;
      const dz = v.z - pz;
      // where the line leaves the bowl sideways: an end stand (x) or a long stand (z), whichever first
      const tx = dx > 1e-9 ? (B.X - px) / dx : dx < -1e-9 ? (-B.X - px) / dx : Infinity;
      const tz = dz > 1e-9 ? (B.Z - pz) / dz : dz < -1e-9 ? (-B.Z - pz) / dz : Infinity;
      const t = Math.min(tx, tz);
      if (dy < 0 && (GY - py) / dy <= t) continue; // the ground between the stands
      if (!(t < Infinity)) return false; // straight up
      if (tz < tx && dz * nearSide > 0) return false; // towards the main stand (cut away on the match camera)
      if (py + dy * t > (tz < tx ? B.TOP_Z : B.TOP_X)) return false; // over the top row
    }
    return true;
  }

  /** The city on / off (world.js, from outOfView). The ground stays: it shows in the model's seams. */
  setInView(show) {
    if (this._inView === show) return;
    this._inView = show;
    for (const c of this.group.children) {
      if (c !== this.groundMesh) c.visible = show;
    }
  }

  /** k: 0 = night .. 1 = clear day (dayLight.js). */
  setDaylight(k = 0) {
    const S = SURROUND;
    const wall = S.NIGHT_WALL + (1 - S.NIGHT_WALL) * k;
    for (const m of Object.values(this.mats)) m.color.setScalar(wall);
    for (const m of this.trees?.mats || []) m.userData.base ??= m.color.clone();
    for (const m of this.trees?.mats || []) m.color.copy(m.userData.base).multiplyScalar(wall);
    for (const m of this.cars?.mats || []) m.userData.base ??= m.color.clone();
    for (const m of this.cars?.mats || []) m.color.copy(m.userData.base).multiplyScalar(wall);
    if (this.lamps?.poleMat) {
      this.lamps.poleMat.userData.base ??= this.lamps.poleMat.color.clone();
      this.lamps.poleMat.color.copy(this.lamps.poleMat.userData.base).multiplyScalar(wall);
    }
    const bp = this.bparts;
    if (bp) {
      for (const m of [bp.frameMat, bp.studMat]) m.color.setScalar(wall);
      for (const m of [bp.glassMat, bp.litMat]) m.color.setHex(C.glass).multiplyScalar(wall);
      bp.litMat.emissiveIntensity = S.NIGHT_WINDOWS * (1 - k) + 0.02 * k;
    }
    if (this.lampMat) this.lampMat.emissiveIntensity = S.NIGHT_LAMPS * (1 - k) + S.DAY_LAMPS * k;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    for (const m of [
      ...Object.values(this.mats),
      ...(this.trees?.mats || []),
      ...(this.cars?.mats || []),
      this.lamps?.poleMat,
      this.lampMat,
      this.bparts?.frameMat,
      this.bparts?.glassMat,
      this.bparts?.litMat,
      this.bparts?.studMat,
    ])
      m?.dispose();
    for (const t of Object.values(this.tex)) t?.dispose?.();
  }
}

export function boxAt(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Merge non-indexed copies of box geometries (position / normal / uv). */
export function mergeBoxGeos(geos) {
  const pos = [];
  const nor = [];
  const uv = [];
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    uv.push(...g.getAttribute('uv').array);
    if (g !== g0) g.dispose();
    g0.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}
