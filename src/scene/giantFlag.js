// SEKTORÓWKA (Powroty na Reymonta, Wisła – Biancocelesti Rzym 2003, game/lazioFilm2003.js): the giant flag the
// fans pulled over the whole east stand before the UEFA Cup night of 5 March 2003 (the photo of historiawisly.pl):
// a red cloth from the front rows to the top, WISŁA across it in huge white letters between two white stars, a
// blue band along its top and bottom edges. Seen from the pitch it covers the stand from tower to tower.
//
// The cloth goes up the way the stands do it: rolled at the front rows, its top edge passed up over the heads to the
// back, the rest unrolling behind it (setProgress 0 = rolled up at the front .. 1 = over the whole stand); it
// ripples all the while (the hands under it), most at the moving edge. One mesh, its grid rewritten each frame
// it moves (a few hundred vertices); the texture drawn once on a canvas.
//
// Game axes: x along the pitch, the east stand on +z (reymonta1998.js: its rows from z = FRONT up and back).
import * as THREE from 'three';
import { REYMONTA_1998 as R, rowY } from './reymonta1998.js';

export const GIANT_FLAG = Object.freeze({
  HALF: 33.5, // along the stand: |x| up to this (the stand runs to ±36, its towers just inside)
  ROWS: R.EAST_ROWS, // from the front row to the top one
  LIFT: 1.95, // above the row's step: over the fans' heads, held up by their hands
  LIFT_TOP: 2.3, // ...and over the standing ones at the back
  NX: 48, // the grid
  NV: 20,
  WAVE: 0.16, // the ripple's height (m)...
  WAVE_EDGE: 0.55, // ...and at the moving top edge, held up by the hands
  TEX_W: 2048,
  TEX_H: 512,
  RED: '#c8102e',
  BLUE: '#1d3f93',
  WHITE: '#ffffff',
});
const G = GIANT_FLAG;

function starPath(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
}

/** The cloth: red, the blue bands, the stars and WISŁA (the photo). */
export function drawGiantFlag(cv) {
  const W = G.TEX_W;
  const H = G.TEX_H;
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = G.RED;
  g.fillRect(0, 0, W, H);
  const band = H * 0.085;
  g.fillStyle = G.BLUE;
  g.fillRect(0, 0, W, band);
  g.fillRect(0, H - band, W, band);
  g.fillStyle = G.WHITE;
  g.fillRect(0, band, W, H * 0.012);
  g.fillRect(0, H - band - H * 0.012, W, H * 0.012);
  // the seams between the strips the cloth is sewn from (faint)
  g.fillStyle = 'rgba(0,0,0,0.06)';
  for (let x = W / 16; x < W; x += W / 16) g.fillRect(x, band, 3, H - 2 * band);
  g.fillStyle = G.WHITE;
  starPath(g, W * 0.105, H * 0.5, H * 0.33);
  g.fill();
  starPath(g, W * 0.895, H * 0.5, H * 0.33);
  g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${Math.round(H * 0.6)}px "Arial Black", Arial, sans-serif`;
  const word = 'WISŁA';
  // spread the letters wide (the photo: the word runs between the stars), the gaps even whatever a letter's width
  const widths = [...word].map((ch) => g.measureText(ch).width);
  const span = W * 0.62;
  const gap = Math.max(0, (span - widths.reduce((a, b) => a + b, 0)) / (word.length - 1));
  let x = (W - span) / 2;
  g.textAlign = 'left';
  for (let i = 0; i < word.length; i++) {
    g.fillText(word[i], x, H * 0.53);
    x += widths[i] + gap;
  }
  return cv;
}

export class GiantFlag {
  constructor({ parent, low = false } = {}) {
    this.nx = low ? 28 : G.NX;
    this.nv = low ? 12 : G.NV;
    const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.tex = cv ? new THREE.CanvasTexture(drawGiantFlag(cv)) : null;
    if (this.tex) {
      this.tex.colorSpace = THREE.SRGBColorSpace;
      this.tex.anisotropy = 4;
    }
    this.mat = new THREE.MeshLambertMaterial({ map: this.tex, color: 0xffffff, side: THREE.DoubleSide });
    const geo = new THREE.BufferGeometry();
    const n = (this.nx + 1) * (this.nv + 1);
    this.pos = new Float32Array(n * 3);
    this.uv = new Float32Array(n * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    const idx = [];
    const row = this.nx + 1;
    for (let j = 0; j < this.nv; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = j * row + i;
        idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      }
    }
    geo.setIndex(idx);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = 'GiantFlag2003';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.progress = 0;
    parent?.add(this.mesh);
    this.setProgress(0, 0);
  }

  /** Where on the stand a point of the slope s (0 front row .. 1 the top) lies: { y, z }. */
  static at(s) {
    const r = s * G.ROWS;
    const lift = G.LIFT + (G.LIFT_TOP - G.LIFT) * s;
    return { y: rowY(r + 1) + lift, z: R.FRONT + r * R.ROW_D + R.ROW_D * 0.6 };
  }

  /** p: 0 rolled up at the front .. 1 over the whole stand; t: the clock (the ripple). */
  setProgress(p, t = 0) {
    const k = Math.max(0, Math.min(1, p));
    this.progress = k;
    this.mesh.visible = k > 0.002;
    if (!this.mesh.visible) return;
    const { nx, nv, pos, uv } = this;
    let o = 0;
    let u = 0;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv; // the slope, as unrolled: 0 the front edge .. k the top edge now
      const s = v * k;
      const base = GiantFlag.at(s);
      // the cloth's own coordinate here: its top edge (1) leads, the rest follows from the roll at the front
      const tv = v * k + (1 - k);
      const edge = Math.max(0, 1 - (k - s) / 0.12) * (k < 0.999 ? 1 : 0.35);
      for (let i = 0; i <= nx; i++) {
        const a = i / nx;
        const x = (a * 2 - 1) * G.HALF;
        const w =
          Math.sin(x * 0.42 + t * 2.3 + s * 5.1) * 0.6 +
          Math.sin(x * 0.17 - t * 1.4 + s * 2.3) * 0.4;
        const h = w * (G.WAVE + G.WAVE_EDGE * edge);
        pos[o++] = x;
        pos[o++] = base.y + h;
        pos[o++] = base.z - h * 0.35;
        // (seen from the pitch the flag reads left to right: x falls to the right as the camera faces +z)
        uv[u++] = 1 - a;
        uv[u++] = tv; // (the canvas's top row is v = 1: the blue band at the top of the stand)
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.tex?.dispose();
  }
}
