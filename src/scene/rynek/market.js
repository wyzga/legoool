import * as T from 'three';
import { Bricks, random, paint, decal, star } from '../park1932/bricks.js';

const stone = 0xe7d6b7,
  trim = 0xbfa988,
  copper = 0x345863,
  gold = 0xf6b33d;
const red = 0x953e30,
  black = 0x192331,
  slate = 0x394150;
let rng;
const pick = (colors) => colors[Math.floor(rng() * colors.length)];

function place(b, x, z, angle = 0) {
  const root = b.finish();
  root.position.set(x, 0, z);
  root.rotation.y = angle;
  return root;
}

function lantern(b, x, z, y, radius, height, color, top = radius, sides = 8) {
  const geo = new T.CylinderGeometry(top, radius, height, sides);
  b.solid(geo, x, y + height / 2, z, 1, 1, 1, color, Math.PI / sides);
  geo.dispose();
}

function cross(b, x, z, y, size) {
  b.box(x, z, 0.13, 0.13, y, size, gold);
  b.box(x, z, size * 0.62, 0.13, y + size * 0.64, 0.13, gold);
}

function gothic(b, x, z, y, w, h, glass) {
  const top = y + h - w * 0.62;
  b.box(x, z, w, 0.19, y, top - y, glass);
  b.face(
    [
      [x - w / 2, top, z + 0.1],
      [x + w / 2, top, z + 0.1],
      [x, top + w * 0.62, z + 0.1],
    ],
    glass,
  );
  for (const sign of [-1, 1]) {
    const sx = x + (sign * w) / 2;
    b.box(sx, z + 0.12, 0.15, 0.16, y, top - y, stone);
    b.beam([sx, top, z + 0.12], [x, top + w * 0.62, z + 0.12], 0.16, 0.17, stone);
  }
  b.box(x, z + 0.12, w + 0.38, 0.26, y - 0.14, 0.18, stone);
  if (w > 1) b.box(x, z + 0.12, 0.095, 0.13, y, h - 0.05, trim);
}

// Front of St Mary's. The tall octagonal belfry and the lower baroque dome
// have different silhouettes even through the smoke at the end of the pan.
function mariacki(scene) {
  const b = new Bricks(scene, 'Bazylika Mariacka');
  b.box(0, -11, 19, 17, 0, 20, red);
  for (let i = 0; i < 16; i++) b.box(0, -10, 17 - i, 17, 20 + i * 0.68, 0.69, slate, i === 15);
  cross(b, 0, -1.7, 30.9, 1.8);
  b.box(0, -1.65, 7, 2.4, 0, 18, red);
  gothic(b, 0, -0.39, 7, 3.8, 11, 0x243b51);
  for (let i = -3; i <= 3; i++) b.box(i * 0.46, -0.2, 0.09, 0.16, 7, 10.7 - Math.abs(i) * 0.56, trim);
  for (let i = 8; i < 16; i += 1.2) b.box(0, -0.18, 3.7, 0.16, i, 0.07, trim);
  for (let i = 0; i < 4; i++) b.box(0, 0.1, 7 - i * 0.8, 4 - i * 0.45, 5 + i * 0.53, 0.54, copper, true);
  b.box(0, 0.2, 6.6, 3.55, 0, 5, trim);
  for (let i = -1; i <= 1; i++) gothic(b, i * 1.95, 2, 0, 1.45, 4.2, black);
  for (const sign of [-1, 1]) {
    const x = sign * 5.45,
      high = sign < 0,
      h = high ? 31 : 32.2;
    for (let row = 0; row < Math.ceil(h / 0.6); row++) {
      const n = row % 2 ? 3 : 4;
      for (let j = 0; j < n; j++)
        b.box(
          x + ((j + 0.5) / n - 0.5) * 6.8,
          -3.4,
          6.8 / n - 0.026,
          6.8,
          row * 0.6,
          0.585,
          red,
          false,
          0,
          0.8 + rng() * 0.33,
        );
    }
    for (let i = 0; i < 6; i++) {
      const y = 5.2 + i * 4.3;
      b.box(x, -3.4, 7.15, 7.15, y - 0.32, 0.28, trim);
      const n = i >= 4 ? 1 : 3;
      for (let j = 0; j < n; j++)
        gothic(
          b,
          x + (j - (n - 1) / 2) * 1.53,
          0.1,
          y + 0.25,
          n === 1 ? 1.42 : 0.78,
          3.12,
          j === 1 || n === 1 ? black : 0x71352e,
        );
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) b.box(x + 3.36 * s, 0.15, 1.03 - i * 0.13, 1.6 - i * 0.2, i * 5.3, 5.3, red, true);
      gothic(b, x + 1.66 * s, 0.75, 0.3, 0.85, 3.5, black);
    }
    b.box(x, -3.4, 7.15, 7.15, h, 0.55, stone, true);
    if (high) {
      lantern(b, x, -3.4, 31.4, 3.65, 5.65, red);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4,
          dx = Math.sin(a),
          dz = Math.cos(a);
        const xx = x + dx * 3.35,
          zz = -3.4 + dz * 3.35;
        b.box(xx, zz, 1.02, 0.16, 32, 4.4, black, false, a);
        for (const s of [-1, 1]) b.box(xx + s * 0.64 * dz, zz - s * 0.64 * dx, 0.22, 0.28, 31.6, 5.4, stone, false, a);
        lantern(b, xx, zz, 37.5, 0.67, 4.3, copper, 0.04);
        lantern(b, xx, zz, 41.8, 0.14, 0.3, gold);
      }
      for (let i = 0; i < 3; i++) lantern(b, x, -3.4, 37 + i * 0.48, 3.86 - i * 0.15, 0.5, i === 1 ? black : copper);
      lantern(b, x, -3.4, 38.4, 2.84, 8.35, copper, 0.22);
      lantern(b, x, -3.4, 44.1, 0.89, 0.75, gold, 0.99);
      lantern(b, x, -3.4, 46.6, 0.24, 2.55, slate, 0.06);
      cross(b, x, -3.4, 49, 1.24);
    } else {
      for (const dx of [-2.7, 2.7]) {
        lantern(b, x + dx, -0.7, 32.6, 0.91, 1.52, copper, 0.25);
        cross(b, x + dx, -0.7, 34.1, 0.98);
      }
      for (const [y, r, h2, to] of [
        [32.6, 3.5, 0.65, 3.5],
        [33.2, 3.35, 1.45, 2.6],
        [34.6, 2.6, 1.1, 1.16],
        [35.7, 1.3, 1.55, 1.3],
        [37.25, 1.64, 0.42, 1.64],
        [37.67, 1.54, 1.56, 0.36],
        [39.23, 0.46, 1.05, 0.46],
        [40.28, 0.96, 0.93, 0.91],
        [41.21, 0.91, 0.7, 0.15],
      ])
        lantern(b, x, -3.4, y, r, h2, copper, to);
      cross(b, x, -3.4, 41.9, 1.7);
    }
  }
  place(b, 7.8, -83, -0.18).scale.y = 0.957;
}

function wojciech(scene) {
  const b = new Bricks(scene, 'Św. Wojciech');
  b.box(0, 0, 8.4, 8.4, 0, 7.8, 0xffe6ca);
  b.box(0, 0, 8.7, 8.7, 0, 1.36, trim, true);
  for (let y = 1.5; y < 7.5; y += 0.6) b.box(0, 0, 8.43, 8.43, y, 0.567, 0xffe6ca);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2,
      dx = Math.sin(a),
      dz = Math.cos(a);
    for (const s of [-1, 1])
      for (let j = 0; j < 12; j++)
        b.box(dx * 4 + dz * s * 3.91, dz * 4 - dx * s * 3.91, j % 2 ? 0.72 : 1.04, 0.8, j * 0.62, 0.58, stone, false, a);
    for (const [r, d, c] of [
      [1, 4.23, trim],
      [0.83, 4.29, stone],
      [0.65, 4.36, black],
    ]) {
      const g = new T.CylinderGeometry(r, r, 0.13, 12).rotateX(Math.PI / 2);
      b.solid(g, dx * d, 5.23, dz * d, 1, 1, 1, c, a);
      g.dispose();
    }
  }
  for (let j = 0; j < 3; j++)
    b.box(0, 0, 8.65 + j * 0.34, 8.65 + j * 0.34, 7.48 + j * 0.21, 0.22, j === 2 ? copper : stone, true);
  for (let i = 0; i < 6; i++)
    lantern(b, 0, 0, 8 + i * 0.49, 4.75 * Math.cos(i * 0.22), 0.5, copper, 4.75 * Math.cos((i + 1) * 0.22), 12);
  lantern(b, 0, 0, 10.93, 1.12, 1.45, stone);
  lantern(b, 0, 0, 12.37, 1.33, 1.45, copper, 0.18);
  cross(b, 0, 0, 13.7, 1.38);
  b.box(-5.1, 0, 2.4, 5.6, 0, 4.3, stone);
  for (let i = 0; i < 5; i++) b.box(-5.1, 0, 3.5 - i * 0.36, 6.2 - i * 0.6, 4.3 + i * 0.42, 0.43, copper, true);
  place(b, 42, -12, -0.71);
}

function houses(scene, x, z, angle, widths) {
  const b = new Bricks(scene, 'Kamienice');
  const lamps = new Bricks(scene, 'Światła w oknach');
  let edge = 0;
  for (const [i, w] of widths.entries()) {
    const cx = edge + w / 2,
      floors = 3 + Math.floor(rng() * 2),
      top = 4.5 + floors * 3.55;
    const wall = pick([0xe5ac85, 0xf5dfbd, 0xefe9d9, 0xc0caca, 0xc37a65, 0xecc88e, 0xd7beb4]);
    const roof = pick([slate, 0x7d4237, copper]);
    b.box(cx, -5, w - 0.06, 10, 0, top, wall);
    for (let j = 0; j < 8; j++) b.box(cx, 0, w - 0.05, 0.36, j * 0.51, 0.485, trim);
    for (let k = 0; k < floors; k++) b.box(cx, 0.08, w, 0.25, 4.52 + k * 3.55, 0.11, trim);
    for (let k = 0; k < 6; k++) b.box(cx, -5, w + 0.52, 11 - 1.42 * k, top + k * 0.56, 0.57, roof, k === 5);
    for (const s of [-1, 1]) {
      b.box(cx + s * w * 0.32, -5, 1.08, 1.18, top + 2.7, 1.9, wall, true);
      b.box(cx + s * w * 0.32, -5, 1.32, 1.36, top + 4.4, 0.28, stone, true);
      b.box(cx + s * (w / 2 - 0.4), 0, 0.65, 0.52, 0, top, stone);
    }
    for (const y of [0, 4.16, top - 0.58, top - 0.23]) b.box(cx, 0.08, w, 0.94, y, 0.28, y === 4.16 ? trim : stone, true);
    const cols = Math.floor(w / 3.15);
    for (let col = 0; col < cols; col++) {
      const wx = edge + ((col + 0.5) * w) / cols;
      for (let f = 0; f <= floors; f++) {
        const y = f === 0 ? 0.12 : 5.1 + (f - 1) * 3.55,
          ww = f === 0 ? 2.36 : 1.55,
          h = f === 0 ? 3.3 : 2.13;
        const lit = rng() < (f === 0 ? 0.8 : i === 1 ? 0.71 : 0.29);
        b.box(wx, 0.16, ww + 0.38, 0.32, y - 0.16, h + 0.33, f === 0 ? trim : stone);
        b.box(wx, 0.32, ww + 0.12, 0.18, y - 0.04, h + 0.08, black);
        const glass = lit ? pick([0xffc984, 0xffe7bb, 0xffab5a, 0xffd99d]) : pick([0x263344, 0x44414a, 0x283740]);
        (lit ? lamps : b).box(wx, 0.43, ww, 0.08, y, h, glass);
        b.box(wx, 0.49, 0.092, 0.11, y, h, trim);
        b.box(wx, 0.49, ww, 0.11, y + h * 0.63, 0.096, trim);
        b.box(wx, 0.33, ww + 0.55, 0.67, y - 0.19, 0.18, stone);
        if (f === 1 && i % 3 !== 1)
          for (const s of [-1, 1]) b.beam([wx + s * 1.16, y + h + 0.17, 0.39], [wx, y + h + 0.82, 0.39], 0.22, 0.34, stone);
      }
      if (col % 2 === 0) {
        b.box(wx, -1, 1.8, 2, top + 0.4, 1.65, wall);
        b.box(wx, 0.08, 1, 0.12, top + 0.6, 1.14, black);
        for (let j = 0; j < 3; j++) b.box(wx, -1, 2.4 - j * 0.77, 2.68, top + 2 + j * 0.32, 0.33, roof, true);
      }
    }
    if (i % 3 === 0)
      for (let j = 0; j < 5; j++) {
        b.box(cx, 0.07, w * (1 - j * 0.19), 0.5, top + j * 0.55, 0.56, wall, true);
        b.box(cx, 0.25, w * (1 - j * 0.19), 0.6, top + j * 0.55 + 0.41, 0.16, stone);
      }
    if (i % 2 === 1) {
      b.box(cx, 0.9, w * 0.52, 1.8, 4.5, 0.3, stone, true);
      b.box(cx, 1.78, w * 0.52, 0.14, 5.78, 0.14, black);
      for (let j = -7; j <= 7; j++) b.box(cx + w * 0.036 * j, 1.78, 0.078, 0.1, 4.78, 1, black);
    }
    edge += w;
  }
  place(b, x, z, angle);
  const lit = place(lamps, x, z, angle);
  lit.children[0].material = new T.MeshBasicMaterial({ vertexColors: true });
}

export const umbrellas = [
  [-4, -17],
  [0.4, -12],
  [4.4, -18],
  [7, -10],
  [7.4, -5.7],
  [8.2, -1.6],
];
export function market(scene, night) {
  rng = random(1370);
  mariacki(scene);
  wojciech(scene);
  houses(scene, -97, -93, 0, [15, 13, 16, 19, 16, 15]);
  houses(scene, 20, -86, 0, [8, 17, 14, 16, 11]);
  houses(scene, 80, -82, -Math.PI / 2, [15, 17, 14, 18]);
  houses(scene, 80, -2, -Math.PI / 2, [14, 18, 16, 13]);
  houses(scene, 89, -18, 0, [14, 14, 15, 12]);
  houses(scene, 143, -2, Math.PI, [14, 14, 15, 12]);
  houses(scene, 138, -30, -Math.PI / 2, [12, 15, 15]);

  const b = new Bricks(scene, 'Rynek Główny');
  b.box(20, -30, 260, 184, -0.54, 0.5, 0x403e48);
  for (let x = -15; x < 80; x += 1.8)
    for (let z = 37; z > -33; z -= 1.2) b.box(x, z, 1.77, 1.17, -0.08, 0.08, pick([0x5c5b61, 0x676567, 0x706c6a]));
  // Café parasols on both sides of the square.
  for (let i = 0; i < 23; i++) {
    const x = i < 10 ? 27 + i * 5.2 : 74,
      z = i < 10 ? -79 : -75 + (i - 10) * 5.45;
    b.box(x, z, 0.15, 0.15, 0, 3.42, trim);
    lantern(b, x, z, 2.95, 2.75, 0.95, stone, 0.22);
  }
  for (const [x, z] of umbrellas) {
    b.box(x, z, 0.16, 0.16, 0, 3.98, trim);
    lantern(b, x, z, 1.34, 0.5, 1.01, stone, 0.33);
    lantern(b, x, z, 2.35, 0.33, 1.31, stone, 0.11);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      b.beam(
        [x + 0.53 * Math.cos(a), 1.27, z + 0.53 * Math.sin(a)],
        [x + 0.11 * Math.cos(a), 3.65, z + 0.11 * Math.sin(a)],
        0.078,
        0.075,
        trim,
      );
    }
    b.box(x, z, 0.31, 0.31, 3.66, 0.22, trim, true);
    lantern(b, x, z, 2.36, 0.39, 0.09, trim, 0.39);
  }
  for (const [x, z] of [
    [-15, -37],
    [37, -14],
    [48, -14],
    [64, -1],
    [-38, -74],
    [54, -28],
  ]) {
    b.box(x, z, 0.94, 0.94, 0, 5, 0x533e33);
    for (let k = 0; k < 38; k++) {
      const a = rng() * 6.28,
        r = rng() * 2.2;
      b.box(
        x + Math.sin(a) * r,
        z + Math.cos(a) * r,
        1.77,
        1.77,
        2.8 + rng() * 3.2 - r * 0.65,
        1.4,
        pick([0x184037, 0x214636, 0x305240, 0x17342f]),
        true,
      );
    }
  }
  // Stone plinth on the axis of the church, with bronze sculptural blocks.
  const px = 5.1,
    pz = -50;
  for (let j = 0; j < 5; j++) b.box(px, pz, 7 - j * 0.8, 7 - j * 0.8, j * 0.33, 0.34, trim, true);
  b.box(px, pz, 2.85, 2.85, 1.63, 3.2, 0x72695e);
  b.box(px, pz, 3.4, 3.4, 4.8, 0.36, stone, true);
  for (let j = 0; j < 5; j++) b.box(px, pz, 1.78 - j * 0.13, 1.18, 5.14 + j * 0.57, 0.58, 0x254344, true);
  b.box(px, pz, 1, 1, 7.99, 1, 0x294638, true);
  b.beam([px - 0.55, 7.46, pz], [px - 1.32, 6.24, pz + 0.45], 0.46, 0.52, 0x254344);
  b.beam([px + 0.54, 7.44, pz], [px + 1.24, 7.12, pz + 0.7], 0.46, 0.52, 0x254344);
  for (const x of [18.5, 23.5]) {
    b.box(x, -59, 4.3, 2.1, 0, 2.69, stone, true);
    b.box(x, -57.91, 3.78, 0.12, 1.2, 1.12, black);
    b.box(x, -57.82, 4.3, 0.09, 0.65, 0.38, red);
  }
  b.box(10.4, -53, 0.28, 0.28, 0, 5.2, black);
  b.box(10.4, -53, 2.44, 0.68, 4.85, 1.27, black, true);
  // Upper balustrade of the Cloth Hall, visible as the camera turns.
  const rail = new Bricks(scene, 'Balustrada Sukiennic');
  for (let i = 0; i < 43; i++) {
    rail.box(1 + i * 1.8, 0, 1.78, 1.12, 0, 7.35, 0x685952);
    rail.box(1 + i * 1.8, 0, 1.78, 1.32, 7.35, 0.32, 0x625e5e, true);
    rail.box(1 + i * 1.8, -0.52, 1.78, 0.34, 6.99, 0.2, trim);
  }
  const balconyView = new T.Group();
  scene.add(balconyView);
  balconyView.add(place(rail, 0, 2.74, -0.457));
  for (let j = 0; j < 12; j++) {
    const x = 19 + j * 3,
      z = 0.49 * x - 1;
    b.box(x, z, 0.58, 0.4, 0, 0.92, black);
    b.box(x, z, 0.76, 0.44, 0.92, 0.72, 0xc3e83c);
    b.box(x, z, 0.78, 0.46, 1.13, 0.14, stone);
    b.box(x, z, 0.52, 0.52, 1.64, 0.52, trim);
    b.box(x, z - 0.12, 0.62, 0.75, 2.14, 0.17, black, true);
  }
  if (night) {
    const balcony = new Bricks(scene, 'Kibice na balkonie');
    balcony.box(-1.35, 0, 2.7, 13, 6.52, 0.47, trim, true);
    balcony.box(0, 0, 0.24, 13, 6.94, 1.05, red);
    balcony.box(0, 0, 0.3, 13, 7.99, 0.1, black);
    for (let i = 0; i < 13; i++) balcony.box(0.13, 6 - i, 0.05, 0.97, 6.43, 1.5, i % 2 ? 0xa50418 : 0xc61020);
    balcony.box(-2.6, 0, 0.8, 13, 6.94, 8, trim);
    balconyView.add(place(balcony, -4.29, -4.94, 0.6));
    scene.traverse((obj) => {
      if (obj.parent?.name === 'Światła w oknach') obj.material.color.setScalar(0.43);
    });
  } else {
    b.box(-8.98, -9.6, 1.9, 1.8, 0, 16, trim);
    for (let j = 0; j < 3; j++) b.box(-8.98, -9.6, 2.36 - j * 0.22, 2.42 - j * 0.2, 7 + j * 0.3, 0.29, stone, true);
    b.beam([-8.75, 7.4, -9.4], [-7.27, 6.58, -9.4], 0.075, 0.075, black);
    b.box(-7.27, -9.4, 0.36, 0.36, 6.06, 0.53, 0xffce81);
    b.box(-7.27, -9.4, 0.53, 0.53, 6.55, 0.09, black);
    b.box(-7.27, -9.4, 0.4, 0.4, 6, 0.1, black);
  }
  b.finish();
  const flag = paint('Biała Gwiazda', 512, 256, (g, w, h) => {
    g.fillStyle = '#be0d26';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#123a85';
    g.fillRect(0, 182, w, 53);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 165, w, 17);
    star(g, 256, 86, 74);
  });
  decal(scene, 'Barwy na cokole', flag, 2.78, 1.39, [px, 3.68, pz + 1.44]);
  return balconyView;
}
