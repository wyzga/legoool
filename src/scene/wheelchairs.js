// MIEJSCA DLA KIBICÓW NA WÓZKACH: a level deck high in the lower tier of stand E (+Z, the one the match cameras
// look at), behind the seats of sector E15 (the "6" of 1906), with four Wisła fans in wheelchairs on it.
//
//   - the fans are the crowd's own (crowd.js puts wheelSeats() among its seats, on every density): they cheer, sway,
//     do the wave, the anthem and the silence like the rest, only always seated (`wheel: true`);
//   - buildWheelchairs(): their chairs, one merged mesh in the crowd's group (gone with the fans in TRENING);
//   - buildWheelDeck(): the deck, its rail and the blue board with the wheelchair signs, in the stadium's group.
//
// The deck takes the last two rows' places between X0 and X1 (onWheelDeck: no seats, fans or chairs there).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SECTOR_LAMPS, applyStandGrade } from './sectorLamps.js';

export const WHEEL_DECK = Object.freeze({ X0: -25.2, X1: -16.3, Z0: 29.22, Z1: 32.42, Y: 5.0, FOOT_Y: 3.3 });
const SEAT_H = 0.44; // the chair's seat over the deck (scale 1)
const D = WHEEL_DECK;

/** A place of the long stand E, lower tier, that the deck covers. */
export const onWheelDeck = (p) => p.y < 5 && p.z > D.Z0 && p.z < D.Z1 + 0.3 && p.x > D.X0 - 0.45 && p.x < D.X1 + 0.45;

// (outfit: a key of crowd.js OUTFIT; turn: from square to the pitch, + = towards its middle)
const FANS = [
  { x: -24.05, turn: 0.42, frame: 0xd01124, outfit: 'HOME', scarf: 'up', headgear: 'hair', hairStyle: 1, hairHex: 0x3d281c, face: 2, skinHex: 0xf8dcc0, legHex: 0x2a4a73 },
  { x: -21.85, turn: 0.18, frame: 0x1450c8, outfit: 'BLUE', scarf: 'neck', headgear: 'beanie', hatHex: 0xc8102e, hairStyle: 0, hairHex: 0x141418, face: 7, skinHex: 0xf0caa6, legHex: 0x181c24 },
  { x: -19.65, turn: 0.38, frame: 0xf1f5f9, outfit: 'HOME_B', scarf: 'neck', headgear: 'hair', hairStyle: 3, hairHex: 0xc89e52, face: 11, skinHex: 0xfff3e6, legHex: 0x335a8a },
  { x: -17.45, turn: 0.12, frame: 0xd01124, outfit: 'AWAY', scarf: 'up', headgear: 'cap', hatHex: 0xc8102e, hairStyle: 0, hairHex: 0x8b929e, face: 5, skinHex: 0xe2b386, legHex: 0x232832 },
];

/** The four fans as crowd seats (OUTFIT, sleeves: crowd.js outfits and their sleeve colours; kit: { hairKeys, faceCount }). */
export function wheelSeats(OUTFIT, sleeves, kit) {
  return FANS.map((f, i) => {
    const scale = 1.12;
    return {
      x: f.x,
      y: D.Y + SEAT_H * scale,
      z: D.Z0 + 0.98,
      yaw: Math.PI - f.turn,
      scale,
      upperSide: 0,
      isUltra: false,
      standing: false,
      wheel: true,
      floorY: D.Y,
      frame: f.frame,
      phase: 0.7 + i * 1.6,
      bobSpeed: 2 + i * 0.35,
      jumpAmp: 0.4,
      look: {
        outfit: OUTFIT[f.outfit],
        torsoHex: 0xffffff,
        sleeveHex: sleeves[OUTFIT[f.outfit]],
        hoodHex: 0xffffff,
        hoodDown: false,
        legHex: f.legHex,
        skinHex: f.skinHex,
        face: f.face % kit.faceCount,
        hairStyle: f.hairStyle % kit.hairKeys.length,
        hairHex: f.hairHex,
        hatHex: f.hatHex ?? 0xc8102e,
        headgear: f.headgear,
        hasNeckScarf: f.scarf === 'neck',
        hasRaisedScarf: f.scarf === 'up',
      },
      hasRaisedScarf: f.scarf === 'up',
    };
  });
}

const BLACK = 0x15171c;
const STEEL = 0xb9c0ca;
const WHITE = 0xf1f3f6;

/** One plain-coloured piece (vertex colours; every piece non-indexed with position / normal / color only). */
function piece(geometry, hex) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, hex) => piece(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const wheel = (r, w, x, y, z, hex, seg = 20) => piece(new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2).translate(x, y, z), hex);

/** A wheelchair in the fan's own frame: the fan's seat at y = 0, looking along +z, the floor at y = -SEAT_H. */
function chairPieces(frame) {
  const out = [
    box(0.64, 0.08, 0.6, 0, -0.06, 0.02, BLACK), // seat
    box(0.64, 0.62, 0.07, 0, 0.29, -0.27, frame), // back
  ];
  for (const s of [-1, 1]) {
    const R = 0.43;
    const ay = R - SEAT_H;
    out.push(
      piece(new THREE.TorusGeometry(R - 0.045, 0.045, 6, 24).rotateY(Math.PI / 2).translate(s * 0.45, ay, -0.08), BLACK), // tyre
      wheel(R - 0.07, 0.035, s * 0.45, ay, -0.08, WHITE), // spoke guard
      wheel(0.2, 0.05, s * 0.455, ay, -0.08, frame, 16),
      wheel(0.06, 0.09, s * 0.46, ay, -0.08, STEEL, 10),
      box(0.05, 0.05, 0.46, s * 0.36, 0.26, 0, frame), // armrest
      box(0.05, 0.3, 0.05, s * 0.36, 0.12, 0.2, frame),
      box(0.05, 0.05, 0.2, s * 0.28, 0.58, -0.36, BLACK), // push handle
      box(0.05, 0.24, 0.05, s * 0.29, -0.2, 0.36, frame), // front fork
      wheel(0.1, 0.06, s * 0.29, 0.1 - SEAT_H, 0.36, BLACK, 12) // caster
    );
  }
  out.push(box(0.54, 0.04, 0.24, 0, -0.18, 0.42, STEEL)); // footrest
  return out;
}

function gradedMesh(parts, name, params) {
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(geometry, applyStandGrade(new THREE.MeshStandardMaterial({ vertexColors: true, ...params }), SECTOR_LAMPS.crowdDim));
  mesh.name = name;
  return mesh;
}

/** The chairs under the crowd's `wheel` fans (null: none). */
export function buildWheelchairs(seats) {
  const m = new THREE.Matrix4();
  const parts = [];
  for (const s of seats) {
    if (!s.wheel) continue;
    m.makeRotationY(s.yaw).scale(new THREE.Vector3(s.scale, s.scale, s.scale)).setPosition(s.x, s.y, s.z);
    for (const p of chairPieces(s.frame)) parts.push(p.applyMatrix4(m));
  }
  return parts.length ? gradedMesh(parts, 'Wheelchairs', { roughness: 0.4 }) : null;
}

/** The access sign (white on blue), centred on cx, cy, about h tall. */
function drawSign(g, cx, cy, h) {
  g.save();
  g.translate(cx, cy);
  g.scale(h / 100, h / 100);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineWidth = 9;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.arc(-8, -41, 8.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath(); // back, seat, shin, foot
  g.moveTo(-7, -24);
  g.lineTo(-4, 8);
  g.lineTo(20, 8);
  g.lineTo(30, 36);
  g.lineTo(38, 33);
  g.moveTo(-5, -10);
  g.lineTo(15, -10);
  g.stroke();
  g.lineWidth = 8;
  g.beginPath(); // wheel
  g.arc(-3, 18, 27, -2.2, 0.75, true);
  g.stroke();
  g.restore();
}

function boardTexture() {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 160;
  const g = cv.getContext('2d');
  g.fillStyle = '#0b46b8';
  g.fillRect(0, 0, 1024, 160);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1024, 7);
  g.fillRect(0, 153, 1024, 7);
  for (const x of [90, 934]) drawSign(g, x, 80, 118);
  g.font = '900 84px "Arial Black", "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('WISŁA KRAKÓW', 512, 84, 700);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** The deck, its rail and its board. */
export function buildWheelDeck() {
  const group = new THREE.Group();
  group.name = 'Wheelchair deck';
  const w = D.X1 - D.X0;
  const cx = (D.X0 + D.X1) / 2;
  const d = D.Z1 - D.Z0;
  const parts = [
    box(w, D.Y - D.FOOT_Y, d, cx, (D.Y + D.FOOT_Y) / 2, (D.Z0 + D.Z1) / 2, 0x8d949f),
    box(w, 0.06, 0.12, cx, D.Y + 0.03, D.Z0 + 0.06, 0xf5c518), // the edge
  ];
  // rail: thin, the fans and the chairs stay in full view
  const n = 5;
  for (let i = 0; i < n; i++) parts.push(box(0.05, 0.62, 0.05, D.X0 + 0.05 + ((w - 0.1) * i) / (n - 1), D.Y + 0.31, D.Z0 + 0.06, STEEL));
  parts.push(box(w, 0.05, 0.05, cx, D.Y + 0.62, D.Z0 + 0.06, STEEL));
  for (const x of [D.X0 + 0.05, D.X1 - 0.05]) {
    parts.push(box(0.05, 0.05, d, x, D.Y + 0.62, (D.Z0 + D.Z1) / 2, STEEL), box(0.05, 0.62, 0.05, x, D.Y + 0.31, D.Z1 - 0.05, STEEL));
  }
  group.add(gradedMesh(parts, 'Wheelchair deck, rail', { roughness: 0.55 }));

  const h = 1.3;
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(cx, D.Y - h / 2, D.Z0 - 0.015),
    applyStandGrade(new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.45 }), SECTOR_LAMPS.crowdDim)
  );
  board.name = 'Wheelchair deck, board';
  group.add(board);
  group.traverse((o) => {
    o.matrixAutoUpdate = false;
  });
  return group;
}
