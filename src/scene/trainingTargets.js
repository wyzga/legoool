// TRENING (game/trainingMode.js): the brick targets hung in the goal mouth — two in the top corners
// ("okienko", gold and red) and two low by the posts (white and red). Each is a ring of LEGO bricks just
// behind the goal line with a faint disc inside, so it reads from the stand camera and the ball is seen going
// through it. A target struck pops out (its bricks fly: brickBurst.targetBurst) and comes back for the next go.
// Visual only: the hit itself is judged in trainingMode.js from where the ball crossed the line.
//
// KRÓL POPRZECZKI: a strip of five segments along the front of the crossbar (showBar). A segment the ball has
// hit lights up gold and stays lit for the session (lightBar); all five lit flash white and go dark again
// (flashBar). Visual only as well: the bar itself is physics.js's.
import * as THREE from 'three';
import { isLowEnd } from './perfTier.js';
import { PITCH } from '../game/constants.js';

export const TARGET_LOOK = Object.freeze({
  RING_R: 0.62, // ring radius (m); the hit radius is trainingMode's TARGET_R
  BRICKS: 12, // bricks round the ring
  BRICK: [0.1, 0.17, 0.3], // depth (x), height (y), length along the ring
  DISC_OPACITY: 0.16,
  BOB: 0.035, // idle breathing (scale)
  POP_SEC: 0.28, // a hit: the ring swells and vanishes
  BACK_SEC: 0.35, // a new go: it grows back
});

export const BAR_LOOK = Object.freeze({
  SEGMENTS: 5, // trainingMode.js BAR_SEGMENTS
  GAP: 0.09, // between segments (m)
  DEPTH: 0.05, // the strip's thickness
  HEIGHT: 0.22,
  AHEAD: PITCH.POST_RADIUS + 0.012, // in front of the bar's axis (toward the pitch)
  OFF: 0x4a5873, // unlit: slate blue, so the five slots read on the white bar
  ON: 0xffc21a,
  LIGHT_SEC: 0.45, // a segment lighting up: a bright flash settling to gold
  FLASH_SEC: 1.1, // all lit: white flashes, then dark
});

const COLORS = {
  corner: [0xffc21a, 0xd9102e],
  post: [0xf4f5f7, 0xd9102e],
};

export class TrainingTargets {
  constructor(parent) {
    this.group = new THREE.Group();
    this.group.name = 'training-targets';
    this.group.visible = false;
    parent?.add?.(this.group);
    this.items = new Map(); // id -> { root, kind, state: 'on' | 'pop' | 'off', t }
    this.t = 0;
    const L = TARGET_LOOK;
    this._geo = new THREE.BoxGeometry(L.BRICK[0], L.BRICK[1], L.BRICK[2]);
    this._disc = new THREE.CircleGeometry(L.RING_R * 0.92, isLowEnd() ? 16 : 32);
    this._mats = new Map();
    this._discMats = [];
    this.bar = null; // { group, segs: [{ mesh, mat, lit, t }], flashT }
    this._parent = parent;
  }

  // ---------------------------------------------------------------- KRÓL POPRZECZKI
  _buildBar() {
    const B = BAR_LOOK;
    const group = new THREE.Group();
    group.name = 'training-bar';
    const len = (PITCH.GOAL_WIDTH - B.GAP * (B.SEGMENTS + 1)) / B.SEGMENTS;
    const geo = new THREE.BoxGeometry(B.DEPTH, B.HEIGHT, len);
    const segs = [];
    for (let i = 0; i < B.SEGMENTS; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: B.OFF, roughness: 0.35, metalness: 0.1, emissive: B.ON, emissiveIntensity: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = -PITCH.GOAL_HALF_WIDTH + B.GAP + len / 2 + i * (len + B.GAP);
      group.add(mesh);
      segs.push({ mesh, mat, lit: false, t: 99 });
    }
    (this._parent || this.group.parent)?.add?.(group);
    this.bar = { group, geo, segs, flashT: 99 };
    return this.bar;
  }

  /** The strip on the bar of the goal at x = dir * HALF_LENGTH; lit[i] = segment i already hit this session. */
  showBar(dir, lit = []) {
    const bar = this.bar || this._buildBar();
    bar.group.position.set(dir * (PITCH.HALF_LENGTH - BAR_LOOK.AHEAD), PITCH.GOAL_HEIGHT, 0);
    bar.group.visible = true;
    bar.segs.forEach((sg, i) => {
      sg.lit = Boolean(lit[i]);
      if (!sg.lit) sg.t = 99;
      this._paintSeg(sg);
    });
  }

  lightBar(i) {
    const sg = this.bar?.segs[i];
    if (!sg) return;
    sg.lit = true;
    sg.t = 0;
  }

  /** All five lit: white flashes, then the strip goes dark for the next round. */
  flashBar() {
    if (!this.bar) return;
    this.bar.flashT = 0;
  }

  hideBar() {
    if (this.bar) this.bar.group.visible = false;
  }

  _paintSeg(sg, flash = 0) {
    const B = BAR_LOOK;
    if (flash > 0) {
      sg.mat.color.setHex(0xffffff);
      sg.mat.emissive.setHex(0xffffff);
      sg.mat.emissiveIntensity = 1.6 * flash;
      return;
    }
    sg.mat.emissive.setHex(B.ON);
    if (!sg.lit) {
      sg.mat.color.setHex(B.OFF);
      sg.mat.emissive.setHex(B.OFF);
      sg.mat.emissiveIntensity = 0.25;
      return;
    }
    sg.mat.color.setHex(B.ON);
    const k = Math.min(1, sg.t / B.LIGHT_SEC);
    sg.mat.emissiveIntensity = 0.75 + 2.2 * (1 - k) * (1 - k);
  }

  _updateBar(dt) {
    const bar = this.bar;
    if (!bar?.group.visible) return;
    const B = BAR_LOOK;
    let flash = 0;
    if (bar.flashT < B.FLASH_SEC) {
      bar.flashT += dt;
      // three blinks, fading
      const u = bar.flashT / B.FLASH_SEC;
      flash = Math.max(0, Math.sin(u * Math.PI * 6)) * (1 - u);
      if (bar.flashT >= B.FLASH_SEC) for (const sg of bar.segs) sg.lit = false;
    }
    for (const sg of bar.segs) {
      if (sg.t < 99) sg.t += dt;
      this._paintSeg(sg, flash);
    }
  }

  _mat(hex) {
    let m = this._mats.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.42, metalness: 0.05, emissive: hex, emissiveIntensity: 0.28 });
      this._mats.set(hex, m);
    }
    return m;
  }

  _build(kind) {
    const L = TARGET_LOOK;
    const root = new THREE.Group();
    const [a, b] = COLORS[kind] || COLORS.post;
    for (let i = 0; i < L.BRICKS; i++) {
      const ang = (i / L.BRICKS) * Math.PI * 2;
      const m = new THREE.Mesh(this._geo, this._mat(i % 2 ? b : a));
      // the ring stands in the goal plane (y-z), each brick tangent to it
      m.position.set(0, Math.sin(ang) * L.RING_R, Math.cos(ang) * L.RING_R);
      m.rotation.x = -ang - Math.PI / 2;
      root.add(m);
    }
    const discMat = new THREE.MeshBasicMaterial({ color: a, transparent: true, opacity: L.DISC_OPACITY, depthWrite: false, side: THREE.DoubleSide });
    this._discMats.push(discMat);
    const disc = new THREE.Mesh(this._disc, discMat);
    disc.rotation.y = Math.PI / 2;
    root.add(disc);
    this.group.add(root);
    return root;
  }

  /** The targets of the next go: [{ id, kind: 'corner' | 'post', x, y, z }] (any not listed are hidden). */
  setTargets(list) {
    const seen = new Set();
    for (const tg of list || []) {
      let it = this.items.get(tg.id);
      if (!it || it.kind !== tg.kind) {
        if (it) this.group.remove(it.root);
        it = { root: this._build(tg.kind), kind: tg.kind, state: 'on', t: 0 };
        this.items.set(tg.id, it);
      }
      it.root.position.set(tg.x, tg.y, tg.z);
      it.root.visible = true;
      if (it.state !== 'on') {
        it.state = 'back';
        it.t = 0;
      }
      seen.add(tg.id);
    }
    for (const [id, it] of this.items) {
      if (!seen.has(id)) {
        it.root.visible = false;
        it.state = 'off';
      }
    }
    this.group.visible = seen.size > 0;
  }

  hit(id) {
    const it = this.items.get(id);
    if (!it || it.state === 'off' || it.state === 'pop') return;
    it.state = 'pop';
    it.t = 0;
  }

  hideAll() {
    this.hideBar();
    this.group.visible = false;
    for (const it of this.items.values()) {
      it.root.visible = false;
      it.state = 'off';
    }
  }

  update(dt) {
    this._updateBar(dt);
    if (!this.group.visible) return;
    const L = TARGET_LOOK;
    this.t += dt;
    for (const it of this.items.values()) {
      if (it.state === 'off') continue;
      it.t += dt;
      let s = 1 + Math.sin(this.t * 3.1 + it.root.position.z) * L.BOB;
      if (it.state === 'pop') {
        const k = Math.min(1, it.t / L.POP_SEC);
        s = 1 + k * 0.6;
        if (k >= 1) {
          it.state = 'off';
          it.root.visible = false;
        }
      } else if (it.state === 'back') {
        const k = Math.min(1, it.t / L.BACK_SEC);
        s *= 1 - Math.pow(1 - k, 3);
        if (k >= 1) it.state = 'on';
      }
      it.root.scale.setScalar(Math.max(0.001, s));
    }
  }

  dispose() {
    if (this.bar) {
      this.bar.group.parent?.remove(this.bar.group);
      this.bar.geo.dispose();
      for (const sg of this.bar.segs) sg.mat.dispose();
      this.bar = null;
    }
    this.group.parent?.remove(this.group);
    this._geo.dispose();
    this._disc.dispose();
    for (const m of this._mats.values()) m.dispose();
    for (const m of this._discMats) m.dispose();
    this._discMats = [];
    this.items.clear();
  }
}
