// The replacement stand after the August 1935 storm. Front elevation after NAC 2-12100,
// 2-11950 and 2-11939. Dimensions are scaled to the park model, not survey measurements.
import { CylinderGeometry, Quaternion, Vector3 } from 'three';
import { Bricks, decal, paint, random, star } from './bricks.js';

const FRONT = -29.8;
const BACK = -40.4;
const CENTRE = 7.8;
const RISE = 0.34;
const ROW = 0.88;
const ROWS = 12;
const COURSE = 0.36;
const wood = 0x684433, frame = 0xa57951, dark = 0x382820, cream = 0xedd9af;
const roof = 0x554847, edging = 0x796054;
// Brick colours vary a little from piece to piece, as on the 1932 stand.
const creams = [0xedd9af, 0xe6cfa1, 0xf2e1bd, 0xe1c89a];
const boards = [0x684433, 0x5e3c2d, 0x714a37, 0x63402f];
const frames = [0xa57951, 0x9a6e48, 0xb0845b, 0xa07450];
const walls = [0x382820, 0x3f2d24, 0x31231c, 0x433129];
const tiles = [0x554847, 0x625250, 0x5a4a49, 0x4f4241];
const pick = (b, list) => list[Math.floor(b.rng() * list.length)];

// Lay x0..x1 in bricks of 2.4 (four studs), the joints offset row by row.
function run(x0, x1, row, lay) {
  const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
  let u = lo, len = row % 2 ? 1.2 : 2.4;
  while (u < hi - 0.01) {
    const l = Math.min(len, hi - u);
    lay(u + l / 2, l);
    u += l;
    len = 2.4;
  }
}

// One layout for the stepped decking, bench ends, aisles and seated crowd.
// Keep the middle open up to the directors' balcony over the passage.
function benches(visit) {
  for (let r = 0; r < ROWS; r++) {
    const z = FRONT - r * ROW;
    const y = 0.67 + r * RISE;
    for (const side of [-1, 1]) {
      visit(side, 3.65, 13.05, y, z, r);
      visit(side, 14.45, 27.1, y, z, r);
      if (r >= 9) visit(side, 0, 3.65, y, z, r);
    }
  }
}

export function standSeats1936(person) {
  const rand = random(240536);
  benches((side, lo, hi, y, z, row) => {
    const n = Math.floor((hi - lo) / 0.94);
    for (let i = 0; i < n; i++) {
      if (rand() < 0.035) continue;
      const x = side * (lo + (i + 0.5) * (hi - lo) / n);
      person(x, y, z, -x * 0.009 + rand() * 0.12 - 0.06, 0.81 + rand() * 0.07, 'sit', row < 2 && rand() < 0.08);
    }
  });
  for (let r = 0; r < 2; r++) {
    for (let i = -2; i <= 2; i++) person(i * 1.07, 3.27 + r * RISE, -34.4 - r * ROW, 0, 0.86, 'sit');
  }
}

function terraces(b, pin) {
  benches((side, lo, hi, y, z, r) => {
    const x = side * (hi + lo) / 2, w = hi - lo;
    b.box(x, z, w, ROW, 0, y - 0.45, dark);
    // Each bench is a row of studded plates on its own riser board.
    run(side * lo, side * hi, r + (side > 0 ? 1 : 0), (u, l) => {
      b.box(u, z, l - 0.02, ROW - 0.02, y - 0.45, 0.12, pick(b, boards));
      b.box(u, z - 0.09, l - 0.025, 0.16, y - 0.33, 0.22, pick(b, frames));
      b.box(u, z, l - 0.035, 0.53, y - 0.11, 0.11, pick(b, creams), true, 0, 0.86 + b.rng() * 0.12);
    });
  });
  for (const s of [-1, 1]) {
    for (const x of [3.04, 13.75, 27.9]) {
      const n = x === 3.04 ? 9 : ROWS;
      for (let i = 0; i < n * 2; i++) {
        const z = FRONT + ROW * (0.25 - i / 2), y = 0.24 + i * RISE / 2;
        const c = i % 2 ? frame : 0xb88a59;
        b.box(s * x, z, x === 3.04 ? 1.21 : 1.4, ROW / 2 - 0.012, 0, y, c);
        for (const offset of [-0.3, 0.3]) pin(s * x + offset, y + 0.045, z, 0.3, c, true);
      }
    }
    b.beam([s * 28.55, 1, FRONT + 0.3], [s * 28.55, 5, BACK], 0.14, 0.14, cream);
    for (let r = 0; r < ROWS; r += 2) b.box(s * 28.55, FRONT - ROW * r, 0.1, 0.1, RISE * r, 1.1, frame);
  }
  // White trackside rail with a break at the players' entrance: posts, thin pickets, three rails.
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 16; i++) {
      const x = s * (2.4 + i * 1.65);
      b.box(x, -28, 0.13, 0.13, 0, 0.97, cream);
      b.box(x, -28, 0.17, 0.17, 0.97, 0.06, cream, false, 0, 0.94);
      if (i < 16) for (const k of [1, 2]) b.box(x + s * k * 0.55, -28, 0.06, 0.06, 0.05, 0.86, cream, false, 0, 0.95);
    }
    for (const y of [0.24, 0.56, 0.89]) b.box(s * 15.6, -28, 26.5, 0.1, y, y > 0.8 ? 0.09 : 0.06, cream);
  }
}

// Printed tiles over the entrance, as in the photograph of the visitors coming out.
// The 1936 shield: https://www.historiawisly.pl/wiki/index.php?title=Herb
function jubileePrint(g, w, h) {
  g.fillStyle = '#fff3d4';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#322522';
  g.font = '500 182px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('1906', 297, 177, 307);
  g.fillText('1936', w - 297, 177, 307);
  g.save();
  g.translate(w / 2, h / 2);
  g.beginPath();
  g.moveTo(-78, -74); g.lineTo(-29, -93); g.lineTo(0, -85);
  g.lineTo(29, -93); g.lineTo(78, -74);
  g.quadraticCurveTo(83, 42, 0, 96); g.quadraticCurveTo(-83, 42, -78, -74);
  g.closePath();
  g.fillStyle = '#ad1e30'; g.fill();
  g.strokeStyle = '#30272a'; g.lineWidth = 5; g.stroke();
  g.clip();
  g.rotate(-Math.PI / 4);
  g.fillStyle = '#153864'; g.fillRect(-120, -30, 240, 60);
  g.fillStyle = '#fffbee';
  g.font = 'bold 29px Arial'; g.fillText('T.S.', 0, -39);
  g.font = 'bold 24px Arial'; g.fillText('WISŁA', 0, 51, 82);
  g.rotate(Math.PI / 5);
  star(g, 0, 1, 38);
  g.restore();
  g.fillStyle = '#b7a883';
  for (let i = 1; i < 5; i++) g.fillRect(i * w / 5 - 1, 0, 2, h);
}

function balcony(b, pin) {
  // Deep, shaded passage, flanked by steps. The box projects over the first rows.
  b.box(0, -37, 4.9, 0.25, 0, 3.5, 0x201916);
  b.box(0, -33.2, 4.8, 7.6, 0, 0.1, 0x80654c);
  for (const s of [-1, 1]) {
    b.box(s * 2.35, -35.25, 0.2, 4.2, 0, 3.2, dark);
    b.beam([s * 2.35, 0.9, -29.3], [s * 2.35, 2.55, -33.15], 0.14, 0.14, frame);
    for (let i = 0; i < 5; i++) b.box(s * 2.35, -29.6 - i * 0.75, 0.11, 0.12, i * 0.32, 1.04, wood);
    b.box(s * 2.94, -35.12, 0.12, 3.56, 2.68, 0.96, wood);
  }
  b.box(0, -35, 6, 3.7, 2.48, 0.28, dark);
  for (let r = 0; r < 2; r++) b.box(0, -34.4 - r * ROW, 5.75, 0.54, 2.76, 0.51 + r * RISE, wood);
  for (let i = -2; i <= 2; i++) b.box(i * 1.2, -33.13, 1.19, 0.32, 2.5, 1.2, cream, true);
  const badge = paint('1906 · TS Wisła · 1936', 1200, 240, jubileePrint);
  decal(b.root, 'Jubileusz 1906–1936', badge, 6, 1.2, [0, 3.1, -32.96]);
  for (const y of [2.5, 3.7]) {
    for (let i = -10; i <= 10; i++) {
      const green = (i % 2) ? 0x254532 : 0x386033;
      const v = y + 0.035 * Math.cos(i * 2.4);
      b.box(i * 0.3, -32.98, 0.29, 0.3, v - 0.09, 0.18, green);
      pin(i * 0.3, v, -32.81, 0.15, green);
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      b.box(s * 2.4, -33.3, 0.46, 0.58, i * 0.62, 0.6, i % 2 ? frame : wood);
      pin(s * 2.4, i * 0.62 + 0.3, -32.97, 0.29, frame);
    }
  }
}

// Each opening is actually cut out. The spandrel and curved reveal meet the back
// wall at the spring line, leaving the sky visible through the semicircles.
function arcade(b, x, span, radius, sill) {
  const top = 7.82, z = BACK, rear = z - 0.23;
  b.box(x, z - 0.115, span, 0.23, 0, sill, dark);
  for (const s of [-1, 1]) {
    const w = span / 2 - radius;
    b.box(x + s * (radius + w / 2), z - 0.115, w, 0.23, sill, top - sill, dark);
  }
  const point = (i) => [x + radius * Math.cos(i * Math.PI / 12), sill + radius * Math.sin(i * Math.PI / 12)];
  for (let i = 0; i < 12; i++) {
    const [a, u] = point(i), [c, v] = point(i + 1);
    for (const d of [z, rear]) b.face([[a, u, d], [c, v, d], [c, top, d], [a, top, d]], dark);
    b.face([[a, u, z], [c, v, z], [c, v, rear], [a, u, rear]], frame);
  }
  b.box(x, z, 2 * radius + 0.14, 0.32, sill - 0.09, 0.09, frame);
  // Brick courses on the face (below the benches' top row nothing shows): full bricks on the piers
  // and under the sill, a joint line in the spandrels round the arch.
  for (let k = 10; k * COURSE < top - 0.05; k++) {
    const y0 = k * COURSE, y1 = Math.min(top, y0 + COURSE);
    const lay = (a, c) => run(a, c, k, (u, l) => b.box(u, z + 0.025, l - 0.03, 0.05, y0 + 0.008, y1 - y0 - 0.016, pick(b, walls)));
    if (y1 <= sill + 0.01) lay(x - span / 2, x + span / 2);
    else if (y0 >= sill - 0.01) {
      for (const s of [-1, 1]) if (span / 2 - radius > 0.05) lay(x + s * radius, x + s * span / 2);
      const h = y0 - sill;
      if (h > 0 && h < radius) {
        const hw = Math.sqrt(radius * radius - h * h);
        for (const s of [-1, 1]) b.box(x + s * (hw + radius) / 2, z + 0.006, radius - hw, 0.012, y0 - 0.012, 0.024, 0x261b16);
      } else if (h >= radius) b.box(x, z + 0.006, 2 * radius, 0.012, y0 - 0.012, 0.024, 0x261b16);
    }
  }
}

function canopy(b, pin) {
  for (let i = -2; i <= 2; i++) arcade(b, i * 3.12, 3.12, 1.2, 5.81);
  for (const x of [-0.6, 0, 0.6]) b.box(x, BACK - 0.1, 0.046, 0.06, 5.81, 1.2, dark);
  b.box(0, BACK - 0.1, 2.4, 0.06, 6.32, 0.045, dark);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 10; i++) arcade(b, s * (CENTRE + (i + 0.5) * 2.1), 2.1, 0.69, 6.1);
    // Clear span above the honour box. All the intermediate forked posts are on the wings.
    for (let i = 0; i <= 5; i++) {
      const x = s * (CENTRE + i * 4.14);
      for (let k = 0; k < 7; k++) b.box(x, -28.86, 0.24, 0.26, 0.44 + k * 1.06, 1.045, k % 2 ? frame : 0xae8056);
      b.box(x, -28.86, 0.59, 0.6, 0, 0.44, dark, true);
      b.box(x, -28.86, 0.38, 0.32, 6.34, 0.38, wood);
      pin(x, 6.53, -28.66, 0.26, frame);
      b.box(x, BACK, 0.23, 0.44, 0, 7.85, dark);
      for (const d of [-1, 1]) {
        if (i < 5 || d !== s) b.beam([x, 6.48, -28.86], [x + d * 1.31, 7.86, -28.86], 0.145, 0.15, frame);
      }
      b.beam([x, 6.34, -28.86], [x, 7.76, -30.46], 0.14, 0.14, wood);
      b.box(x, -34.2, 0.21, 12.54, 7.64, 0.22, dark);
    }
  }
  // Low single pitch. Individual plates share a mesh, the studs are instanced.
  for (const s of [-1, 0, 1]) {
    const x = s * 18.3, w = s ? 21 : 15.6, h = s ? 8.08 : 8.96;
    const front = s ? -27.82 : -27.32;
    const n = s ? 14 : 10;
    const slope = (h - 7.93) / (front + 40.95);
    const level = z => h + (z - front) * slope;
    const pw = w / n, nk = Math.max(1, Math.round(pw / 0.6));
    for (let i = 0; i < n; i++) {
      const u = x - w / 2 + w * (i + 0.5) / n;
      for (let j = 0; j < 4; j++) {
        const d = (front + 40.95) / 4;
        const z = front - j * d;
        const c = pick(b, tiles);
        b.beam([u, level(z), z], [u, level(z - d), z - d], pw - 0.018, 0.2, c);
        // Keep a sparse row along each joint on the low-detail model.
        for (let k = 0; k < nk; k++) {
          const o = (k - (nk - 1) / 2) * 0.6;
          for (let r = 0; r < (b.low ? 1 : 5); r++) {
            const v = z - d / 2 + (r - 2) * 0.6;
            if (b.low) pin(u + o, level(v) + 0.15, v, 0.36, c, true);
            else b.stud(u + o, level(v) + 0.095, v, c);
          }
        }
      }
    }
    // Battens under the boards, seen from the pitch under the dark roof.
    for (let z = front - 1.1; z > -40.4; z -= 1.55) b.box(x, z, w - 0.3, 0.11, level(z) - 0.27, 0.13, pick(b, boards));
    b.box(x, front, w, 0.21, 7.8, 0.39, edging);
    if (s) {
      for (let i = 0; i < 7; i++) {
        const u = x + (i - 3) * 3;
        b.box(u, front + 0.12, 2.98, 0.18, 7.84, 0.35, frame);
        for (let j = -2; j <= 2; j++) pin(u + j * 0.6, 8.015, front + 0.24, 0.23, 0xb88a59);
      }
    } else for (let i = -2; i <= 2; i++) b.beam([i * 3.1, h - 0.19, front], [i * 3.1, 7.74, BACK], 0.17, 0.22, wood);
  }
  for (const s of [-1, 1]) {
    const x = s * CENTRE;
    b.face([[x, 7.94, -40.95], [x, 7.94, -27.32], [x, 8.96, -27.32]], edging);
    b.box(x, -27.58, 0.08, 0.08, 8.9, 4.65, 0xb9ac91);
  }
}

// Hand-lettered, thin geometric lower case as on the slatted fascia. Coordinates in
// tenths of a letter height, including the Polish ł and the descender of the y.
function sign(b) {
  const text = 'towarzystwo sportowe „wisła”';
  const strokes = {
    t: 'M2 0V8Q2 11 5 10M0 3H5',
    o: 'M3 3C-1 3 -1 10 3 10S7 3 3 3',
    w: 'M0 3V8Q1 12 4 9Q7 12 8 8V3M4 3V9',
    a: 'M6 3V10M6 6Q6 3 3 3C-1 3 -1 10 3 10Q6 10 6 7',
    r: 'M0 10V3M0 6Q1 3 5 3',
    z: 'M0 3H6L0 10H6',
    y: 'M0 3V7C0 11 6 11 6 7M6 3V10Q6 14 1 13',
    s: 'M5 4C1 1 -2 5 2 6Q8 8 4 10Q2 11 0 9',
    p: 'M0 13V3M0 6C0 2 6 2 6 6.5S0 11 0 7',
    e: 'M0 6.5H6C6 2 0 2 0 6.5Q0 12 6 9',
    i: 'M0 3V10M0 0V0.6',
    ł: 'M2 0V10M0 7L4 4',
    '„': 'M0 11L0.6 9M2 11L2.6 9',
    '”': 'M0 2L0.6 0M2 2L2.6 0',
  };
  const lettering = paint(text, 2048, 192, (g, w, h) => {
    g.fillStyle = '#f2e4c2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b7a481';
    for (let i = 1; i < 8; i++) g.fillRect(0, i * h / 8, w, 2);
    const advance = (c) => ({ t: 7, w: 10, r: 7, s: 7, i: 2, ł: 5, '„': 4, '”': 4, ' ': 6 })[c] ?? 8;
    g.translate(52, 23);
    g.scale((w - 104) / [...text].reduce((n, c) => n + advance(c), 0), 11.6);
    g.lineWidth = 0.91; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#342827';
    for (const c of text) {
      if (strokes[c]) g.stroke(new Path2D(strokes[c]));
      g.translate(advance(c), 0);
    }
  });
  b.box(0, -27.3, 15.64, 0.21, 7.8, 1.52, frame);
  decal(b.root, text, lettering, 15.6, 1.46, [0, 8.56, -27.18]);
}

export function grandstand1936(parent) {
  const b = new Bricks(parent, 'Trybuna jubileuszowa 1936');
  // Side-facing studs on the exposed brick courses are part of the static mesh.
  const stud = new CylinderGeometry(0.48, 0.5, 1, b.low ? 6 : 10);
  const forward = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const pin = (x, y, z, d, c, up = false) => b.solid(stud, x, y, z, d, d * 0.4, d, c, up ? 0 : forward);
  terraces(b, pin);
  balcony(b, pin);
  canopy(b, pin);
  stud.dispose();
  sign(b);
  return b.finish();
}
