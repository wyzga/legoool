// OŚRODEK TRENINGOWY: the venue of the Trening mode (stadium.setVenue('training')). Instead of the empty
// stadium the drills are played on Wisła's training ground: the club's natural-grass pitch with mowing
// stripes, a run-off in the same greens, a green mesh fence with tall ball-stop nets behind both goals and
// red TS WISŁA KRAKÓW windbreak banners on it, eight slim floodlight masts, two benches with clear roofs on
// the far touchline, training kit on the run-off (a cone slalom, an agility ladder, poles, a wall of free-kick
// mannequins, mini goals, a ball cart, a drinks table), a small stand and the analysts' camera tower behind
// the near touchline, three flagpoles (red, white, blue) at the clubhouse. Behind the far fence the
// club buildings stand side by side: the clubhouse (cream walls on a brick plinth, a row of windows, a dark
// blue gabled roof, the crest over the door) and the low gym hall clad in vertical brown boards. Around it:
// an artificial pitch behind the left goal with the two white water tanks, a second grass pitch behind the
// right goal, a small car park, paths, hedges round the grounds, lawns in patches, and a ring of autumn trees
// and poplars to the horizon. By day (Trening is a sunny late afternoon: main.js); the stadium's kickoff smoke
// flares stay off here (world.js).
//
// Game axes as everywhere: x along the pitch, the match cameras on the -Z side. Everything on the camera's
// side that rises into the picture (the near masts and nets) hides while the match camera's cutaway is on,
// like the main stand does (setNearVisible, from stadium.setMatchCutaway).
//
// Built once on the first Trening (lazily), static: a merged brick mesh (studded tops + brick sides, the
// city's materials and textures: surroundings.js), one mesh for the nets, one for the lamp heads, instanced
// trees, the crest sign, the banners: ~13 meshes, ~35 000 triangles, ~30 ms to build, nothing per frame.
// Day / night like the city (setDaylight).
import * as THREE from 'three';
import { isEn } from '../i18n.js';
import { BrickBuilder, C, MAT_SIDE, MAT_TOP, boxAt, brickTexture, mergeBoxGeos, mulberry, studTexture } from './surroundings.js';

export const TRAINING_GROUND = Object.freeze({
  GY: -0.02, // top of the ground (the pitch overlay is at +0.004, its goal pockets at +0.003)
  RADIUS: 300,
  RUN_X: 37, // run-off in the pitch's greens: |x| < RUN_X, |z| < RUN_Z
  RUN_Z: 26,
  FENCE_X: 37.6,
  FENCE_Z: 26.6,
  FENCE_H: 3.2,
  BALLSTOP_H: 8.5, // the nets behind the goals
  BALLSTOP_HALF_Z: 21,
  MAST_H: 17,
  MASTS_X: [-28, -9.5, 9.5, 28],
  MAST_Z: 28.6,
  TREES: 380,
  TREES_LOW: 170,
  NIGHT_WALL: 0.42,
});

const T = TRAINING_GROUND;
const GY = T.GY;

const COL = {
  stripeA: 0x2a8f45, // the pitch overlay's greens (#1f833b / #1a7535) lifted for the stud map's grey
  stripeB: 0x23803d,
  grass: 0x4f8f3c,
  grassDark: 0x427f34,
  walk: 0xb9b2a2,
  path: 0xd9c49a,
  asphalt: 0x55585c,
  track: 0x7a3a2c,
  cream: 0xe9dcc0,
  plinth: 0x8b3a2a,
  roof: 0x34445e,
  roofDark: 0x2a3850,
  board: 0x6b3f24,
  boardDark: 0x55301b,
  window: 0x2c4a6b,
  frame: 0xf2f3f2,
  mastGrey: 0x9aa0a6,
  fencePost: 0x2e5a3c,
  tank: 0xe8eaec,
  tankTop: 0xb9bec4,
  bench: 0x23262b,
  seat: 0xc8102e,
};

function netTexture(aniso) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(58, 116, 78, 0.85)';
  g.lineWidth = 1.5;
  for (let i = 0; i <= 64; i += 8) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 64);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(64, i);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Vertical net panels (one merged mesh): [x0, z0, x1, z1, y0, y1] each, uv in metres. */
function netGeometry(panels) {
  const pos = [];
  const uv = [];
  const nor = [];
  for (const [x0, z0, x1, z1, y0, y1] of panels) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (z1 - z0) / len;
    const nz = -(x1 - x0) / len;
    const quad = [
      [x0, y0, z0, 0, y0],
      [x1, y0, z1, len, y0],
      [x1, y1, z1, len, y1],
      [x0, y0, z0, 0, y0],
      [x1, y1, z1, len, y1],
      [x0, y1, z0, 0, y1],
    ];
    for (const [x, y, z, u, v] of quad) {
      pos.push(x, y, z);
      uv.push(u * 0.9, v * 0.9);
      nor.push(nx, 0, nz);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

export class TrainingGround {
  constructor({ maxAnisotropy = 8, low = false } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'TrainingGround';
    this.low = low;
    this.rnd = mulberry(2026);
    this.blockers = []; // [x0, x1, z0, z1]: trees keep off
    this.masts = []; // { x, z, h, face, near }
    const aniso = Math.min(8, maxAnisotropy);
    this.tex = { stud: studTexture(aniso), brick: brickTexture(aniso), net: netTexture(aniso) };
    this.mats = {
      top: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.stud }),
      side: new THREE.MeshLambertMaterial({ vertexColors: true, map: this.tex.brick }),
    };

    const far = new BrickBuilder(); // everything that may stay in the match camera's picture
    const near = new BrickBuilder(); // camera side, rising into the picture: hidden with the cutaway
    this._ground(far);
    this._mainPitch(far, near);
    this._clubhouse(far);
    this._gymHall(far);
    this._sidePitch(far, -86, -4, 58, 38, true);
    this._sidePitch(far, 88, 6, 52, 34, false);
    this._waterTanks(far);
    this._carPark(far);
    this._paths(far);
    this._equipment(far);
    this._flagpoles(far);
    this._videoTower(near);
    this._bleachers(near);
    this._drinks(far);
    this._meadow(far);

    const mk = (b, name) => {
      const mesh = new THREE.Mesh(b.geometry(), [this.mats.top, this.mats.side]);
      mesh.name = name;
      return mesh;
    };
    this.farMesh = mk(far, 'TrainingGroundFar');
    this.nearGroup = new THREE.Group();
    this.nearGroup.name = 'TrainingGroundNear';
    this.nearGroup.add(mk(near, 'TrainingGroundNearBricks'));
    this.group.add(this.farMesh, this.nearGroup);

    this._nets();
    this._fenceBanners();
    this._lampHeads();
    this._trees();
    this._crestSign();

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

  // -- the ground: a round grass baseplate, the run-off in mowing stripes round the pitch, a paved walk
  _ground(b) {
    b.ring(0, 0, 0, T.RADIUS, GY - 3, 3 - 0.06, COL.grass, 96, 'stud');
    // paved walk outside the fence (a little lower than the run-off)
    b.box(0, 0, 2 * (T.FENCE_X + 2.2), 2 * (T.FENCE_Z + 2.2), GY - 0.06, 0.05, COL.walk, { top: 'smooth', sides: false });
    // run-off: 10 columns of mowing stripes along x (the pitch's own columns are 63.1 / 8 wide)
    const colW = 63.1 / 8;
    const n = Math.ceil(T.RUN_X / colW);
    for (let i = -n; i < n; i++) {
      const x0 = Math.max(-T.RUN_X, i * colW);
      const x1 = Math.min(T.RUN_X, (i + 1) * colW);
      if (x1 <= x0) continue;
      const color = (i & 1) === 0 ? COL.stripeA : COL.stripeB;
      b.box((x0 + x1) / 2, 0, x1 - x0, 2 * T.RUN_Z, GY - 0.06, 0.06, color, { top: 'stud', sides: false });
    }
    this.blockers.push([-T.FENCE_X - 4, T.FENCE_X + 4, -T.FENCE_Z - 4, T.FENCE_Z + 4]);
  }

  // -- the main pitch's furniture: fence posts, ball-stop posts, masts, benches
  _mainPitch(far, near) {
    const P = (b, x, z, h, w = 0.14) => b.box(x, z, w, w, GY, h, COL.fencePost, { top: 'smooth' });
    // fence posts every ~3 m; the near side's posts are low enough to stay
    for (let x = -T.FENCE_X; x <= T.FENCE_X + 0.01; x += T.FENCE_X / 12) {
      P(far, x, T.FENCE_Z, T.FENCE_H);
      P(far, x, -T.FENCE_Z, T.FENCE_H);
    }
    for (let z = -T.FENCE_Z; z <= T.FENCE_Z + 0.01; z += T.FENCE_Z / 8) {
      for (const sx of [-1, 1]) {
        const tall = Math.abs(z) <= T.BALLSTOP_HALF_Z + 0.01;
        // the ball-stop posts: the camera-side half of each end is "near" (it rises into the picture)
        P(tall && z < -6 ? near : far, sx * T.FENCE_X, z, tall ? T.BALLSTOP_H : T.FENCE_H, tall ? 0.2 : 0.14);
      }
    }
    // a top rail on the ball-stop nets
    for (const sx of [-1, 1]) {
      far.box(sx * T.FENCE_X, T.BALLSTOP_HALF_Z / 2 - 3, 0.12, T.BALLSTOP_HALF_Z + 6, GY + T.BALLSTOP_H - 0.12, 0.12, COL.fencePost, { top: 'smooth' });
      near.box(sx * T.FENCE_X, -T.BALLSTOP_HALF_Z / 2 - 3, 0.12, T.BALLSTOP_HALF_Z - 6, GY + T.BALLSTOP_H - 0.12, 0.12, COL.fencePost, { top: 'smooth' });
    }
    // floodlight masts: slim grey poles with a small head (lamp heads: _lampHeads)
    for (const x of T.MASTS_X) {
      for (const sz of [-1, 1]) {
        const z = sz * T.MAST_Z;
        const b = sz < 0 ? near : far;
        b.box(x, z, 0.7, 0.7, GY, 0.5, COL.mastGrey, { top: 'smooth' }); // footing
        b.box(x, z, 0.32, 0.32, GY + 0.5, T.MAST_H - 0.5, COL.mastGrey, { top: 'smooth' });
        this.masts.push({ x, z, h: T.MAST_H, face: Math.atan2(-x * 0.25, -z), near: sz < 0 });
      }
    }
    // the benches on the far touchline: a dark frame, red seats, a clear roof (glass: the window colour)
    for (const bx of [-7.5, 7.5]) {
      const z0 = 22.6;
      far.box(bx, z0 + 1.2, 5.4, 0.12, GY, 2.2, COL.bench, { top: 'smooth' }); // back wall
      for (const ex of [-2.7, 2.7]) far.box(bx + ex, z0 + 0.6, 0.12, 1.3, GY, 2.2, COL.bench, { top: 'smooth' });
      far.box(bx, z0 + 0.55, 5.6, 1.5, GY + 2.2, 0.1, 0x9cc3d5, { top: 'smooth' }); // clear roof
      far.box(bx, z0 + 0.85, 5.0, 0.5, GY, 0.45, COL.seat, { top: 'stud' }); // seat row
      far.box(bx, z0 + 1.08, 5.0, 0.1, GY + 0.45, 0.45, COL.seat, { top: 'smooth' }); // seat backs
    }
  }

  /** A gabled roof over the box (cx, cz, w, d): ridge along x, eaves at y0, rising rise. */
  _gable(b, cx, cz, w, d, y0, rise, color, endColor, over = 0.5) {
    const x0 = cx - w / 2 - over;
    const x1 = cx + w / 2 + over;
    const z0 = cz - d / 2 - over;
    const z1 = cz + d / 2 + over;
    const yr = y0 + rise;
    const half = d / 2 + over;
    const sl = Math.hypot(half, rise);
    const smooth = [
      [0.04, 0.04],
      [0.04, 0.04],
      [0.04, 0.04],
      [0.04, 0.04],
    ];
    // front slope (faces -z) and back slope (faces +z); counter-clockwise seen from outside
    b._quad(MAT_TOP, [x0, y0, z0], [x0, yr, cz], [x1, yr, cz], [x1, y0, z0], [0, half / sl, -rise / sl], smooth, color);
    b._quad(MAT_TOP, [x1, y0, z1], [x1, yr, cz], [x0, yr, cz], [x0, y0, z1], [0, half / sl, rise / sl], smooth, color);
    // a ridge cap
    b.box(cx, cz, w + 2 * over, 0.3, yr - 0.05, 0.12, COL.roofDark, { top: 'smooth' });
    // gable ends (triangles, the wall's colour)
    const ex0 = cx - w / 2;
    const ex1 = cx + w / 2;
    const zA = cz - d / 2;
    const zB = cz + d / 2;
    const yt = y0 + rise * ((d / 2) / half);
    b._tri(MAT_SIDE, [ex0, y0, zB], [ex0, yt, cz], [ex0, y0, zA], [-1, 0, 0], endColor);
    b._tri(MAT_SIDE, [ex1, y0, zA], [ex1, yt, cz], [ex1, y0, zB], [1, 0, 0], endColor);
  }

  /** A row of windows on the wall facing -z at z (white frame, dark glass, a sill). */
  _windowRow(b, x0, x1, z, y, h, step, w) {
    for (let x = x0; x <= x1 + 0.01; x += step) {
      b.box(x, z - 0.06, w + 0.24, 0.12, y - 0.12, h + 0.24, COL.frame, { top: 'smooth' });
      b.box(x, z - 0.13, w, 0.06, y, h, COL.window, { top: 'smooth', sides: false });
      b.box(x, z - 0.2, w + 0.4, 0.28, y - 0.2, 0.12, COL.frame, { top: 'smooth' });
      b.box(x, z - 0.13, 0.1, 0.06, y, h, COL.frame, { top: false }); // mullion
    }
  }

  // -- the clubhouse: cream walls on a brick plinth, windows, a dark blue gabled roof, the entrance + crest
  _clubhouse(b) {
    const cx = 22;
    const cz = 39.5;
    const w = 40;
    const d = 10;
    const H = 4.4;
    this.clubhouse = { cx, cz, w, d, H };
    b.box(cx, cz, w, d, GY, 0.9, COL.plinth, { top: false });
    b.box(cx, cz, w, d, GY + 0.9, H - 0.9, COL.cream, { top: 'smooth' });
    // a white band under the eaves
    b.box(cx, cz, w + 0.2, d + 0.2, GY + H - 0.35, 0.35, COL.frame, { top: false });
    this._gable(b, cx, cz, w, d, GY + H, 2.4, COL.roof, COL.cream);
    const front = cz - d / 2;
    this._windowRow(b, cx - w / 2 + 2.5, cx - 4.5, front, GY + 1.5, 1.7, 3.2, 1.8);
    this._windowRow(b, cx + 5.5, cx + w / 2 - 2, front, GY + 1.5, 1.7, 3.2, 1.8);
    // the entrance: glass doors under a flat canopy, steps
    b.box(cx + 0.5, front - 0.08, 3.6, 0.16, GY, 3.0, COL.frame, { top: 'smooth' });
    b.box(cx + 0.5, front - 0.18, 3.0, 0.06, GY + 0.1, 2.7, COL.window, { top: false, sides: false });
    b.box(cx + 0.5, front - 0.2, 0.12, 0.06, GY + 0.1, 2.7, COL.frame, { top: false });
    b.box(cx + 0.5, front - 1.1, 5.4, 2.2, GY + 3.05, 0.25, COL.roofDark, { top: 'smooth' });
    b.box(cx + 0.5, front - 1.2, 4.6, 2.4, GY - 0.05, 0.2, COL.walk, { top: 'stud' });
    this.crestAt = new THREE.Vector3(cx + 0.5, GY + H + 0.95, front - 0.02);
    this.blockers.push([cx - w / 2 - 3, cx + w / 2 + 3, cz - d / 2 - 4, cz + d / 2 + 3]);
  }

  // -- the gym hall: long and low, clad in vertical brown boards, the same roof
  _gymHall(b) {
    const cx = -21;
    const cz = 41;
    const w = 40;
    const d = 12;
    const H = 4.8;
    b.box(cx, cz, w, d, GY, 0.6, COL.plinth, { top: false });
    b.box(cx, cz, w, d, GY + 0.6, H - 0.6, COL.boardDark, { top: 'smooth' });
    const front = cz - d / 2;
    // boards on the front and the ends
    for (let x = cx - w / 2 + 0.3; x < cx + w / 2; x += 0.6) {
      const k = Math.floor((x - cx) / 0.6) & 1;
      b.box(x, front - 0.05, 0.36, 0.1, GY + 0.6, H - 0.9, k ? COL.board : 0x7a4a2a, { top: false });
    }
    // a strip of high windows and a dark door
    for (let x = cx - w / 2 + 3; x <= cx + w / 2 - 3; x += 4) {
      b.box(x, front - 0.12, 2.6, 0.06, GY + H - 1.5, 0.8, COL.window, { top: false, sides: false });
    }
    b.box(cx + 9, front - 0.12, 2.2, 0.08, GY, 2.4, 0x2b2d31, { top: false });
    b.box(cx, cz, w + 0.2, d + 0.2, GY + H - 0.3, 0.3, COL.roofDark, { top: false });
    this._gable(b, cx, cz, w, d, GY + H, 2.0, COL.roof, COL.boardDark);
    this.blockers.push([cx - w / 2 - 3, cx + w / 2 + 3, cz - d / 2 - 4, cz + d / 2 + 3]);
  }

  // -- the other pitches: turf, white tile lines, small goals, a low fence and four masts
  _sidePitch(b, px, pz, L, W, art) {
    const y = GY + 0.04;
    b.box(px, pz, L + 6, W + 6, GY - 0.06, 0.08, art ? COL.track : COL.grassDark, { top: 'stud', sides: false });
    if (art) {
      b.box(px, pz, L, W, GY, 0.04, C.turfArt, { top: 'stud', sides: false });
    } else {
      const cw = L / 8;
      for (let i = 0; i < 8; i++) b.box(px - L / 2 + cw * (i + 0.5), pz, cw, W, GY, 0.04, (i & 1) === 0 ? COL.stripeA : COL.stripeB, { top: 'stud', sides: false });
    }
    const line = (x, z, w, d) => b.box(x, z, w, d, y, 0.02, C.white, { top: 'smooth', sides: false });
    const t = 0.24;
    line(px, pz - W / 2 + t / 2, L, t);
    line(px, pz + W / 2 - t / 2, L, t);
    line(px - L / 2 + t / 2, pz, t, W);
    line(px + L / 2 - t / 2, pz, t, W);
    line(px, pz, t, W);
    b.ring(px, pz, W * 0.15 - t, W * 0.15, y, 0.02, C.white, 28);
    for (const s of [-1, 1]) {
      line(px + s * (L / 2 - L * 0.15), pz, t, W * 0.5);
      line(px + s * (L / 2 - L * 0.075), pz - W * 0.25, L * 0.15, t);
      line(px + s * (L / 2 - L * 0.075), pz + W * 0.25, L * 0.15, t);
      const gx = px + s * (L / 2 + 0.3);
      b.box(gx, pz - 3.2, 0.22, 0.22, GY, 2.2, C.white, { top: 'smooth' });
      b.box(gx, pz + 3.2, 0.22, 0.22, GY, 2.2, C.white, { top: 'smooth' });
      b.box(gx, pz, 0.22, 6.6, GY + 2.2, 0.22, C.white, { top: 'smooth' });
    }
    // fence: posts and a net (the nets are collected for _nets)
    const fx = L / 2 + 3;
    const fz = W / 2 + 3;
    const fh = 3;
    (this._sideNets ||= []).push(
      [px - fx, pz - fz, px + fx, pz - fz, GY, GY + fh],
      [px + fx, pz + fz, px - fx, pz + fz, GY, GY + fh],
      [px - fx, pz + fz, px - fx, pz - fz, GY, GY + fh + 3],
      [px + fx, pz - fz, px + fx, pz + fz, GY, GY + fh + 3]
    );
    for (let x = -fx; x <= fx + 0.01; x += fx / 8) {
      b.box(px + x, pz - fz, 0.14, 0.14, GY, fh, COL.fencePost, { top: 'smooth' });
      b.box(px + x, pz + fz, 0.14, 0.14, GY, fh, COL.fencePost, { top: 'smooth' });
    }
    for (let z = -fz; z <= fz + 0.01; z += fz / 5) {
      b.box(px - fx, pz + z, 0.14, 0.14, GY, fh + 3, COL.fencePost, { top: 'smooth' });
      b.box(px + fx, pz + z, 0.14, 0.14, GY, fh + 3, COL.fencePost, { top: 'smooth' });
    }
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const mx = px + sx * (fx - 6);
      const mz = pz + sz * (fz + 1);
      b.box(mx, mz, 0.3, 0.3, GY, 15, COL.mastGrey, { top: 'smooth' });
      this.masts.push({ x: mx, z: mz, h: 15, face: Math.atan2(px - mx, pz - mz), near: false });
    }
    this.blockers.push([px - fx - 2, px + fx + 2, pz - fz - 2, pz + fz + 2]);
  }

  // -- two round white water tanks beside the artificial pitch
  _waterTanks(b) {
    for (const [x, z, r, h] of [
      [-74, 46, 8.5, 6.5],
      [-54, 50, 8.5, 6.5],
    ]) {
      b.ring(x, z, 0, r, GY, h, COL.tank, 40, 'smooth');
      b.ring(x, z, 0, r - 0.6, GY + h, 0.6, COL.tankTop, 40, 'smooth');
      b.ring(x, z, r - 0.02, r + 0.05, GY + h - 0.5, 0.18, 0xc9ccd0, 40, 'smooth');
      this.blockers.push([x - r - 2, x + r + 2, z - r - 2, z + r + 2]);
    }
  }

  // -- a small car park east of the clubhouse with a few cars
  _carPark(b) {
    const x0 = 46;
    const x1 = 70;
    const z0 = 30;
    const z1 = 50;
    b.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, GY - 0.05, 0.07, COL.asphalt, { top: 'smooth', sides: false });
    for (let x = x0 + 1.5; x < x1; x += 2.6) {
      b.box(x, z0 + 3.2, 0.12, 5, GY + 0.02, 0.01, C.white, { top: 'smooth', sides: false });
      b.box(x, z1 - 3.2, 0.12, 5, GY + 0.02, 0.01, C.white, { top: 'smooth', sides: false });
    }
    const cols = [0xc91a09, 0xf2f3f2, 0x2b2d31, 0x0055bf, 0xa0a5a9, 0x6c6e68, 0x184632];
    for (let x = x0 + 2.8; x < x1 - 1; x += 2.6) {
      for (const zr of [z0 + 3.2, z1 - 3.2]) {
        if (this.rnd() < 0.35) continue;
        const c = cols[Math.floor(this.rnd() * cols.length)];
        b.box(x, zr, 1.7, 4.0, GY, 0.85, c, { top: 'smooth' });
        b.box(x, zr + 0.2, 1.5, 2.1, GY + 0.85, 0.6, 0x3d5f80, { top: 'smooth', roof: c });
      }
    }
    this.blockers.push([x0 - 2, x1 + 2, z0 - 2, z1 + 2]);
  }

  _paths(b) {
    const seg = (ax, az, bx, bz, w) => {
      const len = Math.hypot(bx - ax, bz - az);
      const rot = Math.atan2(-(bz - az), bx - ax);
      b.box((ax + bx) / 2, (az + bz) / 2, len, w, GY - 0.05, 0.06, COL.path, { rot, top: 'smooth', sides: false });
    };
    seg(-T.FENCE_X - 2.2, T.FENCE_Z + 2.2, T.FENCE_X + 2.2, T.FENCE_Z + 2.2, 3); // along the far fence
    seg(22.5, T.FENCE_Z + 2.2, 22.5, 33, 3); // to the clubhouse door
    seg(42, 34, 46, 40, 3);
    seg(-T.FENCE_X - 2.2, 0, -52, 0, 2.6); // to the artificial pitch
    seg(T.FENCE_X + 2.2, 4, 56, 4, 2.6); // to the second grass pitch
    seg(58, 50, 120, 70, 6); // the access road
    seg(-40, T.FENCE_Z + 2.2, -64, 38, 2.6); // past the water tanks
  }

  // -- the nets: the main pitch's fence + ball-stop nets, the side pitches' fences
  _nets() {
    const F = T.FENCE_X;
    const Z = T.FENCE_Z;
    const B = T.BALLSTOP_HALF_Z;
    const far = [
      [-F, Z, F, Z, GY, GY + T.FENCE_H],
      [F, -Z, -F, -Z, GY, GY + T.FENCE_H],
      [-F, Z, -F, B, GY, GY + T.FENCE_H],
      [F, B, F, Z, GY, GY + T.FENCE_H],
      [-F, -B, -F, -Z, GY, GY + T.FENCE_H],
      [F, -Z, F, -B, GY, GY + T.FENCE_H],
      [-F, B, -F, -6, GY, GY + T.BALLSTOP_H],
      [F, -6, F, B, GY, GY + T.BALLSTOP_H],
      ...(this._sideNets || []),
    ];
    const near = [
      [-F, -6, -F, -B, GY, GY + T.BALLSTOP_H],
      [F, -B, F, -6, GY, GY + T.BALLSTOP_H],
    ];
    this.netMat = new THREE.MeshLambertMaterial({
      map: this.tex.net,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      alphaTest: 0.02,
    });
    const farMesh = new THREE.Mesh(netGeometry(far), this.netMat);
    farMesh.name = 'TrainingGroundNets';
    farMesh.renderOrder = 2;
    const nearMesh = new THREE.Mesh(netGeometry(near), this.netMat);
    nearMesh.name = 'TrainingGroundNearNets';
    nearMesh.renderOrder = 2;
    this.group.add(farMesh);
    this.nearGroup.add(nearMesh);
  }

  // -- printed windbreak banners on the fence along both touchlines (red, the crest, TS WISŁA)
  _fenceBanners() {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 96;
    const g = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    const draw = (img) => {
      g.fillStyle = '#c8102e';
      g.fillRect(0, 0, 1024, 96);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 6, 1024, 4);
      g.fillRect(0, 86, 1024, 4);
      g.fillStyle = '#0a1f44';
      g.fillRect(0, 0, 1024, 6);
      g.fillRect(0, 90, 1024, 6);
      g.textBaseline = 'middle';
      g.fillStyle = '#ffffff';
      const text = 'TS WISŁA KRAKÓW';
      let size = 50;
      g.font = `900 ${size}px Archivo, "Arial Black", sans-serif`;
      const room = 512 - 92 - 30; // after the crest, with a gap before the next one
      const w = g.measureText(text).width;
      if (w > room) {
        size = Math.floor((size * room) / w);
        g.font = `900 ${size}px Archivo, "Arial Black", sans-serif`;
      }
      for (const x0 of [0, 512]) {
        if (img) g.drawImage(img, x0 + 24, 14, 48, 68);
        g.fillText(text, x0 + 92, 50);
      }
      tex.needsUpdate = true;
    };
    draw(null);
    const img = new Image();
    img.onload = () => draw(img);
    img.src = `${import.meta.env?.BASE_URL ?? '/'}assets/brand/wisla-crest.svg`;
    this.bannerMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    this.bannerTex = tex;
    // panels: [x0, x1, z] (the far ones read from the pitch side, -z; the near ones from the far side)
    const H0 = GY + 0.2;
    const H1 = GY + 1.3;
    const unit = 11; // m of fence per texture repeat (two crests)
    const pos = [];
    const uv = [];
    const nor = [];
    const panel = (x0, x1, z, nz) => {
      const u = (x1 - x0) / unit;
      // (u runs to the viewer's right: seen from -z that is toward -x)
      const a = nz < 0 ? [x1, x0] : [x0, x1];
      const quad = [
        [a[0], H0, 0, 0],
        [a[1], H0, u, 0],
        [a[1], H1, u, 1],
        [a[0], H0, 0, 0],
        [a[1], H1, u, 1],
        [a[0], H1, 0, 1],
      ];
      for (const [x, y, uu, vv] of quad) {
        pos.push(x, y, z);
        uv.push(uu, vv);
        nor.push(0, 0, nz);
      }
    };
    for (const [x0, x1] of [
      [-33, -11],
      [-4, 4],
      [11, 33],
    ])
      panel(x0, x1, T.FENCE_Z - 0.05, -1);
    for (const [x0, x1] of [
      [-33, -5.5],
      [5.5, 33],
    ])
      panel(x0, x1, -T.FENCE_Z + 0.05, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.bannerMat);
    mesh.name = 'TrainingGroundBanners';
    this.group.add(mesh);
  }

  // -- the masts' lamp heads (two lamps on a bar, tilted down toward the pitch)
  _lampHeads() {
    this.lampMat = new THREE.MeshLambertMaterial({ color: 0xfff6e0, emissive: 0xfff0d0, emissiveIntensity: 0.05 });
    const housingMat = new THREE.MeshLambertMaterial({ color: 0x3b3f45 });
    const build = (list) => {
      const glass = [];
      const housing = [];
      const m = new THREE.Matrix4();
      const r = new THREE.Matrix4();
      const tilt = new THREE.Matrix4().makeRotationX(0.45);
      for (const s of list) {
        m.makeTranslation(s.x, GY + s.h, s.z);
        r.makeRotationY(s.face);
        m.multiply(r).multiply(tilt);
        const bar = boxAt(2.4, 0.16, 0.16, 0, 0, 0);
        bar.applyMatrix4(m);
        housing.push(bar);
        for (const lx of [-0.7, 0.7]) {
          const h = boxAt(1.0, 0.7, 0.3, lx, 0.1, 0.15);
          h.applyMatrix4(m);
          housing.push(h);
          const g = boxAt(0.86, 0.56, 0.04, lx, 0.1, 0.31);
          g.applyMatrix4(m);
          glass.push(g);
        }
      }
      const grp = new THREE.Group();
      if (housing.length) grp.add(new THREE.Mesh(mergeBoxGeos(housing), housingMat));
      if (glass.length) grp.add(new THREE.Mesh(mergeBoxGeos(glass), this.lampMat));
      return grp;
    };
    this.group.add(build(this.masts.filter((s) => !s.near)));
    this.nearGroup.add(build(this.masts.filter((s) => s.near)));
    this.housingMat = housingMat;
  }

  // -- training kit on the run-off: a cone slalom, an agility ladder, poles, free-kick mannequins, mini goals,
  // a ball cart (all outside the playing area, the drills never reach them)
  _equipment(b) {
    const cone = (x, z, c = 0xf06a1a) => {
      b.box(x, z, 0.42, 0.42, GY, 0.06, c, { top: 'smooth' });
      b.box(x, z, 0.26, 0.26, GY + 0.06, 0.2, c, { top: 'smooth' });
      b.box(x, z, 0.14, 0.14, GY + 0.26, 0.16, 0xf2f3f2, { top: 'smooth' });
    };
    for (let x = -31; x <= -19.5; x += 1.25) cone(x, 24.6 + ((Math.round(x * 0.8) & 1) ? 0.5 : -0.5));
    for (let x = 14; x <= 22; x += 2) cone(x, 22.2, 0xf2cd37);
    // agility ladder: two yellow rails and flat rungs
    b.box(18, 24.2, 8, 0.06, GY, 0.03, 0xf2cd37, { top: 'smooth', sides: false });
    b.box(18, 24.9, 8, 0.06, GY, 0.03, 0xf2cd37, { top: 'smooth', sides: false });
    for (let x = 14.2; x <= 21.9; x += 0.55) b.box(x, 24.55, 0.07, 0.7, GY, 0.03, 0xf2cd37, { top: 'smooth', sides: false });
    // slalom poles (red and yellow) in their bases
    for (let i = 0; i < 6; i++) {
      const x = -16.5 + i * 1.1;
      b.box(x, 23.2, 0.36, 0.36, GY, 0.12, 0x2b2d31, { top: 'smooth' });
      b.box(x, 23.2, 0.08, 0.08, GY + 0.12, 1.7, i & 1 ? 0xf2cd37 : 0xc91a09, { top: 'smooth' });
    }
    // free-kick mannequins: a wall of four and a stacked spare row
    for (let i = 0; i < 4; i++) {
      const x = 29.6 + i * 0.75;
      b.box(x, 23.0, 0.6, 0.5, GY, 0.1, 0x2b2d31, { top: 'smooth' });
      b.box(x, 23.0, 0.5, 0.18, GY + 0.1, 1.25, 0xf2cd37, { top: 'smooth' });
      b.box(x, 23.0, 0.36, 0.18, GY + 1.35, 0.32, 0xf2cd37, { top: 'smooth' });
      b.box(x, 23.0, 0.24, 0.16, GY + 1.67, 0.24, 0xf2cd37, { top: 'smooth' });
    }
    // mini goals behind the left goal line (white frames, nets in _nets via _sideNets)
    for (const [gx, gz] of [
      [-34.6, 13],
      [-34.6, -13],
      [34.6, 12.5],
    ]) {
      const s = gx < 0 ? 1 : -1; // the mouth faces the pitch
      for (const dz of [-0.95, 0.95]) b.box(gx, gz + dz, 0.08, 0.08, GY, 1.2, 0xf2f3f2, { top: 'smooth' });
      b.box(gx, gz, 0.08, 1.98, GY + 1.2, 0.08, 0xf2f3f2, { top: 'smooth' });
      for (const dz of [-0.95, 0.95]) b.box(gx - s * 0.45, gz + dz, 0.9, 0.06, GY, 0.06, 0xf2f3f2, { top: false });
      (this._sideNets ||= []).push([gx - s * 0.9, gz - 0.95, gx - s * 0.9, gz + 0.95, GY, GY + 1.2]);
    }
    // ball cart: a dark wire cage full of balls
    const bx = 1.2;
    const bz = 23.4;
    b.box(bx, bz, 1.6, 1.0, GY + 0.3, 0.06, 0x2b2d31, { top: 'smooth' });
    for (const [dx, dz] of [
      [-0.78, -0.48],
      [0.78, -0.48],
      [-0.78, 0.48],
      [0.78, 0.48],
    ])
      b.box(bx + dx, bz + dz, 0.06, 0.06, GY, 1.1, 0x2b2d31, { top: false });
    for (let i = 0; i < 14; i++) {
      const x = bx - 0.55 + (i % 5) * 0.27;
      const z = bz - 0.3 + Math.floor(i / 5) * 0.3;
      b.box(x, z, 0.24, 0.24, GY + 0.36 + (i % 2) * 0.12, 0.24, i % 4 === 0 ? 0x2b2d31 : 0xf2f3f2, { top: 'smooth' });
    }
    // a few loose balls by the left goal
    for (const [x, z] of [
      [-33.2, 4.5],
      [-33.6, 5.6],
      [-32.9, -6.1],
    ])
      b.box(x, z, 0.24, 0.24, GY, 0.24, 0xf2f3f2, { top: 'smooth' });
  }

  // -- three flagpoles in front of the clubhouse: the club's red, white and blue
  _flagpoles(b) {
    const { cx, cz, d } = this.clubhouse;
    const z = cz - d / 2 - 3.2;
    [0xc8102e, 0xf2f3f2, 0x0a3a8c].forEach((c, i) => {
      const x = cx - 9 + i * 2.2;
      b.box(x, z, 0.4, 0.4, GY, 0.3, 0xa0a5a9, { top: 'smooth' });
      b.box(x, z, 0.1, 0.1, GY + 0.3, 8.6, 0xf2f3f2, { top: 'smooth' });
      b.box(x + 0.85, z, 1.6, 0.04, GY + 7.6, 1.1, c, { top: 'smooth' });
      if (i === 1) b.box(x + 0.85, z - 0.03, 1.6, 0.03, GY + 7.95, 0.4, 0xc8102e, { top: false }); // a red band on the white
    });
  }

  // -- the analysts' camera tower behind the near touchline (scaffold, a platform, a camera under a hood)
  _videoTower(b) {
    const x = 0;
    const z = -T.FENCE_Z - 4.5;
    const h = 9;
    const S = 1.6;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      b.box(x + dx * S, z + dz * S, 0.14, 0.14, GY, h + 1.1, 0xa0a5a9, { top: 'smooth' });
    for (let y = 1.5; y < h; y += 1.8) {
      b.box(x, z - S, 2 * S, 0.08, GY + y, 0.08, 0xa0a5a9, { top: false });
      b.box(x, z + S, 2 * S, 0.08, GY + y, 0.08, 0xa0a5a9, { top: false });
      b.box(x - S, z, 0.08, 2 * S, GY + y, 0.08, 0xa0a5a9, { top: false });
      b.box(x + S, z, 0.08, 2 * S, GY + y, 0.08, 0xa0a5a9, { top: false });
    }
    b.box(x, z, 2 * S + 0.4, 2 * S + 0.4, GY + h, 0.18, 0x6c6e68, { top: 'stud' });
    b.box(x, z + S + 0.15, 2 * S + 0.4, 0.06, GY + h + 0.18, 1.0, 0xc8102e, { top: false });
    b.box(x, z, 0.5, 0.7, GY + h + 0.18, 1.0, 0x2b2d31, { top: 'smooth' });
    b.box(x, z + 0.55, 0.36, 0.5, GY + h + 0.9, 0.3, 0x2b2d31, { top: 'smooth' });
  }

  // -- a small stand behind the near touchline: four rows of red seats on a grey frame, steps at the ends
  _bleachers(b) {
    const z0 = -T.FENCE_Z - 2.6; // front edge
    for (const [x0, x1] of [
      [-24, -9],
      [9, 24],
    ]) {
      const w = x1 - x0;
      const cx = (x0 + x1) / 2;
      for (let r = 0; r < 4; r++) {
        const y = GY + 0.45 + r * 0.5;
        const z = z0 - 0.45 - r * 0.85;
        b.box(cx, z, w, 0.9, GY, y - GY, 0x8a8f94, { top: 'smooth' }); // tread
        for (let x = x0 + 0.45; x < x1 - 0.3; x += 0.6) {
          b.box(x, z, 0.44, 0.4, y, 0.12, COL.seat, { top: 'stud' });
          b.box(x, z - 0.2, 0.44, 0.08, y + 0.12, 0.36, COL.seat, { top: false });
        }
      }
      b.box(cx, z0 - 3.9, w, 0.12, GY, 3.2, 0x6c6e68, { top: 'smooth' }); // back wall
      b.box(cx, z0 - 2.0, w + 0.4, 4.4, GY + 3.2, 0.12, 0x9cc3d5, { top: 'smooth' }); // a clear roof
      for (const x of [x0, x1]) b.box(x, z0 - 0.4, 0.12, 0.12, GY, 3.2, 0x6c6e68, { top: false });
    }
  }

  // -- the drinks table by the benches: a white table, rows of red and white bottles, a cool box
  _drinks(b) {
    const x = -2.6;
    const z = 23.6;
    b.box(x, z, 1.8, 0.7, GY + 0.72, 0.06, 0xf2f3f2, { top: 'smooth' });
    for (const [dx, dz] of [
      [-0.82, -0.28],
      [0.82, -0.28],
      [-0.82, 0.28],
      [0.82, 0.28],
    ])
      b.box(x + dx, z + dz, 0.06, 0.06, GY, 0.72, 0xa0a5a9, { top: false });
    for (let i = 0; i < 10; i++) {
      const bx = x - 0.72 + (i % 5) * 0.36;
      const bz = z - 0.14 + Math.floor(i / 5) * 0.28;
      b.box(bx, bz, 0.14, 0.14, GY + 0.78, 0.32, i % 2 ? 0xf2f3f2 : 0xc8102e, { top: 'smooth' });
      b.box(bx, bz, 0.08, 0.08, GY + 1.1, 0.06, 0x2b2d31, { top: 'smooth' });
    }
    b.box(x + 1.5, z, 0.8, 0.5, GY, 0.5, 0x0a3a8c, { top: 'smooth', roof: 0xf2f3f2 });
  }

  // -- a little life in the lawns: patches of longer and darker grass, low hedges round the club grounds
  _meadow(b) {
    const rnd = this.rnd;
    const greens = [0x5a9a42, 0x467f36, 0x548e3a, 0x3f7a33, 0x63a046];
    let n = 0;
    for (let i = 0; i < 400 && n < (this.low ? 40 : 90); i++) {
      const a = rnd() * Math.PI * 2;
      const r = 60 + rnd() * 210;
      const x = Math.cos(a) * r * 1.1;
      const z = Math.sin(a) * r;
      const w = 6 + rnd() * 18;
      const d = 5 + rnd() * 14;
      if (Math.hypot(x, z) + Math.max(w, d) > T.RADIUS - 6 || this._blocked(x, z, Math.max(w, d) / 2 + 1)) continue;
      b.box(x, z, w, d, GY - 0.06, 0.04, greens[Math.floor(rnd() * greens.length)], { rot: rnd() * Math.PI, top: 'stud', sides: false });
      n++;
    }
    // hedges along the club grounds' edge (gaps for the paths)
    const H = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const rot = Math.atan2(-(z1 - z0), x1 - x0);
      b.box((x0 + x1) / 2, (z0 + z1) / 2, len, 1.1, GY, 1.3, 0x2f6b2c, { rot, top: 'stud' });
    };
    H(-118, 62, -6, 62);
    H(10, 62, 118, 62);
    H(-118, -48, 118, -48);
    H(-118, -48, -118, 62);
    H(118, -48, 118, 44);
    this.blockers.push([-120, 120, 60.5, 63.5], [-120, 120, -49.5, -46.5], [-119.5, -116.5, -48, 62], [116.5, 119.5, -48, 62]);
  }

  _blocked(x, z, pad = 0) {
    for (const [x0, x1, z0, z1] of this.blockers) {
      if (x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad) return true;
    }
    return false;
  }

  // -- trees: autumn crowns (the city's stepped brick crown) and tall poplars, clumps and rows
  _trees() {
    const max = this.low ? T.TREES_LOW : T.TREES;
    const rnd = this.rnd;
    const spots = [];
    const tryAdd = (x, z, s, poplar = false) => {
      if (spots.length >= max) return;
      if (Math.hypot(x, z) > T.RADIUS - 8) return;
      if (this._blocked(x, z, 2.5)) return;
      spots.push({ x, z, s, poplar });
    };
    // a tree row behind the club buildings, poplars among them
    for (let x = -60; x <= 60; x += 4.2) tryAdd(x + (rnd() - 0.5) * 1.5, 52 + rnd() * 3, 0.9 + rnd() * 0.4, rnd() < 0.35);
    // a row along the near side, far enough back to stay out of the match picture
    for (let x = -70; x <= 70; x += 5) tryAdd(x + (rnd() - 0.5) * 2, -38 - rnd() * 4, 0.9 + rnd() * 0.4, rnd() < 0.3);
    // clumps all round, denser toward the horizon
    let guard = 0;
    while (spots.length < max && guard++ < 6000) {
      const a = rnd() * Math.PI * 2;
      const r = 62 + Math.pow(rnd(), 0.7) * 200;
      tryAdd(Math.cos(a) * r * 1.15, Math.sin(a) * r, 0.85 + rnd() * 0.6, rnd() < 0.22);
    }
    const trunkGeo = new THREE.BoxGeometry(0.7, 2.6, 0.7);
    trunkGeo.translate(0, 1.3, 0);
    const crownParts = [];
    for (const [w, h, y] of [
      [4.6, 1.8, 2.4],
      [3.6, 1.8, 4.2],
      [2.4, 1.6, 6.0],
      [1.1, 0.9, 7.6],
    ]) {
      const g = new THREE.BoxGeometry(w, h, w);
      g.translate(0, y + h / 2, 0);
      crownParts.push(g);
    }
    const crownGeo = mergeBoxGeos(crownParts);
    const poplarParts = [];
    for (const [w, h, y] of [
      [1.9, 3.0, 2.0],
      [2.2, 4.0, 5.0],
      [1.8, 3.6, 9.0],
      [1.1, 2.2, 12.6],
    ]) {
      const g = new THREE.BoxGeometry(w, h, w);
      g.translate(0, y + h / 2, 0);
      poplarParts.push(g);
    }
    const poplarGeo = mergeBoxGeos(poplarParts);
    const trunkMat = new THREE.MeshLambertMaterial({ color: C.trunk });
    const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const trees = spots.filter((t) => !t.poplar);
    const poplars = spots.filter((t) => t.poplar);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, Math.max(1, trees.length));
    const popl = new THREE.InstancedMesh(poplarGeo, crownMat, Math.max(1, poplars.length));
    crowns.count = trees.length;
    popl.count = poplars.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    // early autumn (the photo of the training ground): mostly green, yellow and some rust
    const greens = [0x2f6b2c, 0x3f7f33, 0x4c8c37, 0x2a5e30, 0x5a9a3c, 0x376f2a, 0x6f9a35];
    const autumn = [0xd9a520, 0xe0b83a, 0xc98a1e, 0xb8a032, 0xc46a1e];
    const pick = () => (rnd() < 0.3 ? autumn[Math.floor(rnd() * autumn.length)] : greens[Math.floor(rnd() * greens.length)]);
    let ti = 0;
    let pi = 0;
    spots.forEach((t, i) => {
      q.setFromAxisAngle(up, rnd() * Math.PI);
      const k = t.s;
      sc.set(k, k * (0.9 + rnd() * 0.3), k);
      p.set(t.x, GY, t.z);
      m.compose(p, q, sc);
      trunks.setMatrixAt(i, m);
      if (t.poplar) {
        popl.setMatrixAt(pi, m);
        popl.setColorAt(pi++, col.set(rnd() < 0.55 ? autumn[Math.floor(rnd() * 3)] : greens[Math.floor(rnd() * greens.length)]));
      } else {
        crowns.setMatrixAt(ti, m);
        crowns.setColorAt(ti++, col.set(pick()));
      }
    });
    for (const im of [trunks, crowns, popl]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
    this.trees = { mats: [trunkMat, crownMat] };
  }

  // -- the crest over the clubhouse door (and the sign board under it)
  _crestSign() {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const draw = (img) => {
      const g = cv.getContext('2d');
      g.fillStyle = '#0a1f44';
      g.fillRect(0, 0, 512, 256);
      g.fillStyle = '#c8102e';
      g.fillRect(0, 214, 512, 42);
      if (img) {
        const h = 196;
        const w = (img.width / img.height) * h || h * 0.7;
        g.drawImage(img, 26, 10, w, h);
      }
      g.fillStyle = '#ffffff';
      g.font = '900 54px Archivo, "Arial Black", sans-serif';
      g.textBaseline = 'middle';
      g.fillText('WISŁA', 186, 78);
      g.font = '800 30px Archivo, Arial, sans-serif';
      const [l1, l2] = isEn ? ['TRAINING', 'GROUND'] : ['OŚRODEK', 'TRENINGOWY'];
      g.fillText(l1, 188, 132);
      g.fillText(l2, 188, 170);
      g.font = '800 22px Archivo, Arial, sans-serif';
      g.fillText('TS WISŁA 1906', 186, 236);
      tex.needsUpdate = true;
    };
    draw(null);
    const img = new Image();
    img.onload = () => draw(img);
    img.src = `${import.meta.env?.BASE_URL ?? '/'}assets/brand/wisla-crest.svg`;
    this.signMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2), this.signMat);
    sign.position.copy(this.crestAt);
    sign.rotation.y = Math.PI; // faces -z (the pitch)
    sign.name = 'TrainingGroundSign';
    this.group.add(sign);
    this.signTex = tex;
  }

  /** Camera-side masts / nets: off while the match camera's cutaway is on (stadium.setMatchCutaway). */
  setNearVisible(show) {
    this.nearGroup.visible = Boolean(show);
  }

  /** k: 0 = night .. 1 = clear day (dayLight.js, like the city). */
  setDaylight(k = 1) {
    const wall = T.NIGHT_WALL + (1 - T.NIGHT_WALL) * k;
    for (const m of Object.values(this.mats)) m.color.setScalar(wall);
    for (const m of [...(this.trees?.mats || []), this.housingMat, this.netMat, this.bannerMat].filter(Boolean)) {
      m.userData.base ??= m.color.clone();
      m.color.copy(m.userData.base).multiplyScalar(wall);
    }
    if (this.lampMat) this.lampMat.emissiveIntensity = 2.6 * (1 - k) + 0.05 * k;
    if (this.signMat) this.signMat.emissiveIntensity = 0.6 * (1 - k) + 0.12 * k;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of [...Object.values(this.mats), ...(this.trees?.mats || []), this.netMat, this.lampMat, this.housingMat, this.signMat, this.bannerMat]) m?.dispose();
    for (const t of [...Object.values(this.tex), this.signTex, this.bannerTex]) t?.dispose?.();
  }
}

