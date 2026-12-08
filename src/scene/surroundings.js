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
// Built once (stadium.js init), static, no shadows. Draw calls: one merged mesh with three materials
// (studded tops, brick sides, window walls), instanced trees (trunks + crowns), cars (bodies + cabins) and
// street lamps (poles + heads): ~10 in all. LOW_END: fewer trees, cars and lamps. Day / night
// (dayLight.js -> setDaylight): by night the walls dim, windows and lamp heads light up.
import * as THREE from 'three';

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
  CARS: 150,
  CARS_LOW: 50,
});

// LEGO-ish colours
const C = {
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
function studTexture(aniso) {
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
function brickTexture(aniso) {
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

/** Window walls: 4 bays x 4 floors per tile; map (wall / glass) and emissive (lit windows by night). */
function windowTextures(aniso) {
  const N = 4;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lit = [];
  for (let i = 0; i < N * N; i++) lit.push(rnd() < 0.55 ? 0.55 + rnd() * 0.45 : 0);
  const win = (draw) => (g, w, h) => {
    const bw = w / N;
    const fh = h / N;
    for (let fy = 0; fy < N; fy++) for (let bx = 0; bx < N; bx++) draw(g, bx * bw, fy * fh, bw, fh, lit[fy * N + bx]);
  };
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#ededed';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c3c3c3';
    for (let y = 0; y < h; y += h / N / 5) g.fillRect(0, y, w, 1); // brick courses
    win((g2, x, y, bw, fh) => {
      g2.fillStyle = '#d6d6d6'; // sill / frame
      g2.fillRect(x + bw * 0.14, y + fh * 0.2, bw * 0.72, fh * 0.62);
      g2.fillStyle = '#3a4a5e';
      g2.fillRect(x + bw * 0.18, y + fh * 0.24, bw * 0.64, fh * 0.54);
      g2.fillStyle = 'rgba(190,215,240,0.35)'; // glint
      g2.beginPath();
      g2.moveTo(x + bw * 0.18, y + fh * 0.6);
      g2.lineTo(x + bw * 0.45, y + fh * 0.24);
      g2.lineTo(x + bw * 0.58, y + fh * 0.24);
      g2.lineTo(x + bw * 0.18, y + fh * 0.76);
      g2.fill();
    })(g, w, h);
  }, { aniso });
  const emissive = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    win((g2, x, y, bw, fh, k) => {
      if (!k) return;
      const warm = k > 0.8 ? [255, 214, 150] : k > 0.65 ? [255, 236, 200] : [190, 214, 255];
      g2.fillStyle = `rgb(${warm.map((c) => Math.round(c * k)).join(',')})`;
      g2.fillRect(x + bw * 0.18, y + fh * 0.24, bw * 0.64, fh * 0.54);
    })(g, w, h);
  }, { aniso });
  return { map, emissive };
}

// ------------------------------------------------------------------------------------- merged builder
const MAT_TOP = 0;
const MAT_SIDE = 1;
const MAT_WIN = 2;

class BrickBuilder {
  constructor() {
    this.parts = [0, 1, 2].map(() => ({ pos: [], nor: [], uv: [], col: [] }));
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
   * top: 'stud' | 'smooth' | false; sides: 'brick' | 'window' | false; roof: top colour (default color).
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
    const mat = sides === 'window' ? MAT_WIN : MAT_SIDE;
    for (let i = 0; i < 4; i++) {
      const a = c[i];
      const b = c[(i + 1) % 4];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const nx = (b[2] - a[2]) / len;
      const nz = -(b[0] - a[0]) / len;
      let u0;
      let u1;
      let v0;
      let v1;
      if (mat === MAT_WIN) {
        u0 = 0;
        u1 = len / (S.BAY_W * 4);
        v0 = 0;
        v1 = h / (S.FLOOR_H * 4);
      } else {
        u0 = (a[0] + a[2]) / (S.STUD * 4);
        u1 = u0 + len / (S.STUD * 4);
        v0 = y0 / (S.BRICK_H * 2);
        v1 = y1 / (S.BRICK_H * 2);
      }
      // (b, a, a-top, b-top: counter-clockwise seen from outside)
      this._quad(
        mat,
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
    const pos = [];
    const nor = [];
    const uv = [];
    const col = [];
    let start = 0;
    this.parts.forEach((p, i) => {
      const n = p.pos.length / 3;
      pos.push(...p.pos);
      nor.push(...p.nor);
      uv.push(...p.uv);
      col.push(...p.col);
      if (n) geo.addGroup(start, n, i);
      start += n;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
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

// buildings: x, z, w (along x), d (along z), h, wall colour, roof colour, kind ('block' | 'court' | 'hall')
const BUILDINGS = [
  // west: the residence / hotel complex with courtyards (by the main stand)
  { x: 8, z: -122, w: 44, d: 50, h: 18, c: C.white, r: C.lbg, kind: 'court' },
  { x: -38, z: -128, w: 36, d: 40, h: 15, c: C.lbg, r: C.dbg, kind: 'court' },
  { x: -48, z: -95, w: 18, d: 14, h: 27, c: C.white, r: C.dbg, kind: 'block' }, // the hotel tower
  { x: -98, z: -158, w: 30, d: 32, h: 21, c: C.darkTan, r: C.dbg, kind: 'court' },
  { x: -98, z: -112, w: 22, d: 18, h: 12, c: C.tan, r: C.dbg, kind: 'block' },
  // north-west: sports halls by ul. Reymonta
  { x: 112, z: -150, w: 34, d: 26, h: 15, c: C.black, r: C.dbg, kind: 'block' },
  { x: 120, z: -106, w: 16, d: 34, h: 9, c: C.sand, r: C.dbg, kind: 'hall' },
  { x: 92, z: -104, w: 18, d: 22, h: 8, c: C.lbg, r: C.orange, kind: 'hall' },
  { x: 54, z: -112, w: 20, d: 16, h: 10, c: C.tan, r: C.dbg, kind: 'block' },
  // north-east corner of the park: the pavilion / club building
  { x: 104, z: 86, w: 22, d: 26, h: 11, c: C.lbg, r: C.sand, kind: 'block' },
  // across ul. Reymonta: university and student blocks
  { x: 162, z: -228, w: 22, d: 30, h: 20, c: C.tan, r: C.dbg, kind: 'block' },
  { x: 164, z: -170, w: 24, d: 28, h: 26, c: C.white, r: C.dbg, kind: 'block' },
  { x: 160, z: -118, w: 18, d: 36, h: 17, c: C.darkRed, r: C.dbg, kind: 'block' },
  { x: 166, z: -66, w: 26, d: 30, h: 30, c: C.lbg, r: C.dbg, kind: 'block' },
  { x: 160, z: -18, w: 18, d: 40, h: 22, c: C.white, r: C.dbg, kind: 'block' },
  { x: 170, z: 34, w: 30, d: 34, h: 34, c: C.sand, r: C.dbg, kind: 'block' },
  { x: 162, z: 86, w: 20, d: 38, h: 24, c: C.tan, r: C.dbg, kind: 'block' },
  { x: 168, z: 140, w: 28, d: 40, h: 28, c: C.white, r: C.dbg, kind: 'block' },
  { x: 160, z: 196, w: 20, d: 34, h: 20, c: C.darkRed, r: C.dbg, kind: 'block' },
  { x: 206, z: -120, w: 26, d: 50, h: 22, c: C.lbg, r: C.dbg, kind: 'court' },
  { x: 210, z: -40, w: 24, d: 40, h: 36, c: C.white, r: C.dbg, kind: 'block' },
  { x: 206, z: 40, w: 30, d: 44, h: 26, c: C.tan, r: C.dbg, kind: 'court' },
  { x: 208, z: 120, w: 26, d: 40, h: 30, c: C.lbg, r: C.dbg, kind: 'block' },
  { x: 236, z: -10, w: 20, d: 60, h: 18, c: C.darkTan, r: C.dbg, kind: 'block' },
  { x: 240, z: 70, w: 22, d: 40, h: 22, c: C.white, r: C.dbg, kind: 'block' },
  // far west, between the streets
  { x: 96, z: -238, w: 30, d: 26, h: 16, c: C.lbg, r: C.dbg, kind: 'block' },
  { x: -86, z: -236, w: 34, d: 28, h: 14, c: C.tan, r: C.brown, kind: 'block' },
  { x: -40, z: -168, w: 16, d: 20, h: 9, c: C.white, r: C.dbg, kind: 'hall' },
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
function mulberry(seed) {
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
    const aniso = Math.min(8, maxAnisotropy);
    this.tex = { stud: studTexture(aniso), brick: brickTexture(aniso), ...windowTextures(aniso) };
    this.tex.windows = this.tex.map;

    const b = new BrickBuilder();
    this._ground(b);
    this._streets(b);
    this._carParks(b);
    this._pitches(b);
    this._buildings(b);
    this._park(b);
    this._verges(b);

    this.mats = {
      top: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.stud }),
      side: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.brick }),
      win: new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: this.tex.windows,
        emissive: 0xffffff,
        emissiveMap: this.tex.emissive,
        emissiveIntensity: SURROUND.NIGHT_WINDOWS,
      }),
    };
    const mesh = new THREE.Mesh(b.geometry(), [this.mats.top, this.mats.side, this.mats.win]);
    mesh.name = 'SurroundingsCity';
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.cityMesh = mesh;

    this._trees();
    this._cars();
    this._lamps();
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
            if (this.rnd() < 0.62) {
              const x = along ? a : rowC;
              const z = along ? rowC : a;
              this.carSpots.push({ x, z, y, rot: (along ? Math.PI / 2 : 0) + (dir > 0 ? 0 : Math.PI) });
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

  _buildings(b) {
    for (const bd of BUILDINGS) {
      const { x, z, w, d, h } = bd;
      // a plinth plate, then the walls (windows), the studded roof, a roof box or two
      b.box(x, z, w + 2, d + 2, GY, 0.3, C.lbg, { top: 'stud' });
      if (bd.kind === 'court') {
        const t = Math.min(11, Math.min(w, d) * 0.32);
        b.box(x - w / 2 + t / 2, z, t, d, GY + 0.3, h, bd.c, { sides: 'window', roof: bd.r });
        b.box(x + w / 2 - t / 2, z, t, d, GY + 0.3, h, bd.c, { sides: 'window', roof: bd.r });
        b.box(x, z - d / 2 + t / 2, w - 2 * t, t, GY + 0.3, h * 0.92, bd.c, { sides: 'window', roof: bd.r });
        b.box(x, z + d / 2 - t / 2, w - 2 * t, t, GY + 0.3, h * 0.92, bd.c, { sides: 'window', roof: bd.r });
        b.box(x, z, w - 2 * t, d - 2 * t, GY + 0.3, 0.12, C.grassDark, { top: 'stud', sides: false }); // courtyard
        this.treeSpots.push({ x, z, s: 0.8, planted: true });
      } else if (bd.kind === 'hall') {
        b.box(x, z, w, d, GY + 0.3, h, bd.c, { sides: 'brick', roof: bd.r });
        b.box(x, z, w * 0.9, d * 0.9, GY + 0.3 + h, 0.6, bd.r, { roof: bd.r }); // roof step
        // a band of windows high on the walls
        b.box(x, z, w + 0.05, d + 0.05, GY + 0.3 + h * 0.55, h * 0.3, bd.c, { top: false, sides: 'window' });
      } else {
        b.box(x, z, w, d, GY + 0.3, 3.2, C.dbg, { top: false, sides: 'window' }); // ground floor
        b.box(x, z, w, d, GY + 3.5, h - 3.2, bd.c, { sides: 'window', roof: bd.r });
        if (h > 16) b.box(x + w * 0.15, z - d * 0.1, w * 0.35, d * 0.3, GY + 0.3 + h, 2.4, C.lbg, { roof: C.dbg }); // lift room
      }
      this.blockers.push({ rect: [x - w / 2 - 2, x + w / 2 + 2, z - d / 2 - 2, z + d / 2 + 2] });
    }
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
    const spots = this.carSpots.slice(0, max);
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
    this.mats.win.emissiveIntensity = S.NIGHT_WINDOWS * (1 - k) + 0.02 * k;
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
    ])
      m?.dispose();
    for (const t of Object.values(this.tex)) t?.dispose?.();
  }
}

function boxAt(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Merge non-indexed copies of box geometries (position / normal / uv). */
function mergeBoxGeos(geos) {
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
