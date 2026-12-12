// TRENING (game/trainingMode.js): the brick targets hung in the goal mouth — two in the top corners
// ("okienko", gold and red) and two low by the posts (white and red). Each is a ring of LEGO bricks just
// behind the goal line with a faint disc inside, so it reads from the stand camera and the ball is seen going
// through it. A target struck pops out (its bricks fly: brickBurst.targetBurst) and comes back for the next go.
// Visual only: the hit itself is judged in trainingMode.js from where the ball crossed the line.
//
// KRÓL POPRZECZKI: a strip of five segments along the front of the crossbar (showBar). A segment the ball has
// hit lights up gold and stays lit for the session (lightBar); all five lit flash white and go dark again
// (flashBar). Visual only as well: the bar itself is physics.js's.
//
// SLALOM NA OŚRODKU: four gates of orange brick cones (the training ground's own cones, trainingGround.js) with
// a glowing strip on the grass between each pair, and a yellow brick mannequin before the box (setSlalom).
// The next gate to take pulses; a clean pass flashes it green (passGate); a cone run into falls and vanishes
// in its bricks (knockCone + brickBurst.coneBurst), the mannequin tips over (knockDummy). All back up for the
// next run. Visual only: the course is judged in trainingMode.js.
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

export const SLALOM_LOOK = Object.freeze({
  CONE: 0xf06a1a,
  BAND: 0xf2f3f2,
  GLOW: 0.35, // cones' emissive at rest...
  NEXT_GLOW: 1.1, // ...and on the next gate to take (pulsing)
  STRIP_W: 0.16, // the glowing strip between the cones (m)
  STRIP_OPACITY: 0.55,
  PASS: 0x3ddc6a, // a clean pass flashes green
  MISS: 0x8a93a6, // a gate taken dirty / gone round: grey
  PASS_SEC: 0.7,
  KNOCK_SEC: 0.2, // a cone tipping before it vanishes in its bricks
  DUMMY: 0xf2cd37,
  DUMMY_BASE: 0x2b2d31,
  DUMMY_FALL_SEC: 0.45,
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
    this.slalom = null; // { group, gates: [{ cones: [{ root, mat, state, t }], strip, stripMat, state, t }], dummy, next }
    this._parent = parent;
  }

  // ---------------------------------------------------------------- SLALOM NA OŚRODKU
  _box(w, h, d, mat, y, parent) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.y = y;
    parent.add(m);
    return m;
  }

  _buildCone() {
    const S = SLALOM_LOOK;
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: S.CONE, roughness: 0.45, metalness: 0.02, emissive: S.CONE, emissiveIntensity: S.GLOW });
    const band = this._mat(S.BAND);
    this._box(0.46, 0.07, 0.46, mat, 0.035, root);
    this._box(0.3, 0.24, 0.3, mat, 0.19, root);
    this._box(0.18, 0.1, 0.18, band, 0.36, root);
    this._box(0.12, 0.12, 0.12, mat, 0.47, root);
    return { root, mat, state: 'on', t: 0 };
  }

  _buildDummy() {
    const S = SLALOM_LOOK;
    const root = new THREE.Group();
    const body = new THREE.Group(); // pivots at the base: it tips over
    root.add(body);
    const mat = new THREE.MeshStandardMaterial({ color: S.DUMMY, roughness: 0.5, metalness: 0.02, emissive: S.DUMMY, emissiveIntensity: 0.18 });
    const base = this._mat(S.DUMMY_BASE);
    this._box(0.62, 0.1, 0.52, base, 0.05, root);
    this._box(0.2, 1.25, 0.52, mat, 0.1 + 0.625, body);
    this._box(0.2, 0.32, 0.38, mat, 1.35 + 0.16, body);
    this._box(0.18, 0.24, 0.26, mat, 1.67 + 0.12, body);
    return { root, body, mat, state: 'on', t: 0, side: 1 };
  }

  /**
   * The course of a run: gates [{ x, z, halfW }] (cones at z ± halfW, the strip between) and the mannequin
   * { x, z } (or null). Everything stands up again.
   */
  setSlalom({ gates = [], dummy = null } = {}) {
    const S = SLALOM_LOOK;
    if (!this.slalom) {
      const group = new THREE.Group();
      group.name = 'training-slalom';
      (this._parent || this.group.parent)?.add?.(group);
      this.slalom = { group, gates: [], dummy: null, next: 0, t: 0 };
    }
    const sl = this.slalom;
    while (sl.gates.length < gates.length) {
      const cones = [this._buildCone(), this._buildCone()];
      const stripMat = new THREE.MeshBasicMaterial({ color: S.CONE, transparent: true, opacity: S.STRIP_OPACITY, depthWrite: false });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), stripMat);
      strip.rotation.x = -Math.PI / 2;
      strip.renderOrder = 2;
      for (const c of cones) sl.group.add(c.root);
      sl.group.add(strip);
      sl.gates.push({ cones, strip, stripMat, state: 'on', t: 0 });
    }
    sl.gates.forEach((g, i) => {
      const def = gates[i];
      const on = Boolean(def);
      g.strip.visible = on;
      g.cones.forEach((c, k) => {
        c.root.visible = on;
        c.state = 'on';
        c.t = 0;
        c.root.rotation.set(0, 0, 0);
        c.root.scale.setScalar(1);
        if (on) c.root.position.set(def.x, 0, def.z + (k ? 1 : -1) * def.halfW);
      });
      if (!on) return;
      g.state = 'on';
      g.t = 0;
      g.strip.position.set(def.x, 0.03, def.z);
      g.strip.scale.set(S.STRIP_W, Math.max(0.2, def.halfW * 2 - 0.5), 1);
      g.stripMat.color.setHex(S.CONE);
      g.stripMat.opacity = S.STRIP_OPACITY;
    });
    if (dummy) {
      if (!sl.dummy) {
        sl.dummy = this._buildDummy();
        sl.group.add(sl.dummy.root);
      }
      sl.dummy.root.position.set(dummy.x, 0, dummy.z);
      sl.dummy.root.rotation.y = Number.isFinite(dummy.yaw) ? dummy.yaw : 0;
      sl.dummy.body.rotation.set(0, 0, 0);
      sl.dummy.root.visible = true;
      sl.dummy.state = 'on';
      sl.dummy.t = 0;
    } else if (sl.dummy) sl.dummy.root.visible = false;
    sl.next = 0;
    sl.group.visible = true;
  }

  /** Gate i taken: clean (green flash) or not (grey); the next one starts pulsing. */
  passGate(i, clean = true) {
    const g = this.slalom?.gates[i];
    if (!g) return;
    g.state = clean ? 'pass' : 'miss';
    g.t = 0;
    g.stripMat.color.setHex(clean ? SLALOM_LOOK.PASS : SLALOM_LOOK.MISS);
    this.slalom.next = Math.max(this.slalom.next, i + 1);
  }

  /** Cone k (0 = the -z one) of gate i run into: it tips and vanishes (its bricks are brickBurst.coneBurst's). */
  knockCone(i, k) {
    const c = this.slalom?.gates[i]?.cones[k];
    if (!c || c.state !== 'on') return;
    c.state = 'knock';
    c.t = 0;
  }

  /** The mannequin run into: it tips over away from the man (side +1 / -1 along its local x). */
  knockDummy(side = 1) {
    const d = this.slalom?.dummy;
    if (!d || d.state !== 'on') return;
    d.state = 'fall';
    d.t = 0;
    d.side = side >= 0 ? 1 : -1;
  }

  hideSlalom() {
    if (this.slalom) this.slalom.group.visible = false;
  }

  _updateSlalom(dt) {
    const sl = this.slalom;
    if (!sl?.group.visible) return;
    const S = SLALOM_LOOK;
    sl.t += dt;
    const pulse = 0.5 + 0.5 * Math.sin(sl.t * 6.5);
    sl.gates.forEach((g, i) => {
      if (!g.strip.visible) return;
      g.t += dt;
      const isNext = i === sl.next && g.state === 'on';
      for (const c of g.cones) {
        if (c.state === 'knock') {
          c.t += dt;
          const k = Math.min(1, c.t / S.KNOCK_SEC);
          c.root.rotation.z = k * 1.3;
          c.root.scale.setScalar(Math.max(0.001, 1 - k * k));
          if (k >= 1) {
            c.state = 'down';
            c.root.visible = false;
          }
          continue;
        }
        if (c.state !== 'on') continue;
        c.mat.emissiveIntensity = g.state === 'pass' ? S.GLOW + 1.4 * Math.max(0, 1 - g.t / S.PASS_SEC) : isNext ? S.GLOW + (S.NEXT_GLOW - S.GLOW) * pulse : S.GLOW;
      }
      if (g.state === 'on') g.stripMat.opacity = isNext ? S.STRIP_OPACITY * (0.65 + 0.6 * pulse) : S.STRIP_OPACITY * 0.5;
      else g.stripMat.opacity = S.STRIP_OPACITY * (g.state === 'pass' ? 0.6 + 0.4 * Math.max(0, 1 - g.t / S.PASS_SEC) : 0.35);
    });
    const d = sl.dummy;
    if (d?.root.visible && d.state === 'fall') {
      d.t += dt;
      const k = Math.min(1, d.t / S.DUMMY_FALL_SEC);
      d.body.rotation.z = -d.side * (Math.PI / 2) * k * k;
      if (k >= 1) d.state = 'down';
    }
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
    this.hideSlalom();
    this.group.visible = false;
    for (const it of this.items.values()) {
      it.root.visible = false;
      it.state = 'off';
    }
  }

  update(dt) {
    this._updateBar(dt);
    this._updateSlalom(dt);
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
    if (this.slalom) {
      this.slalom.group.parent?.remove(this.slalom.group);
      this.slalom.group.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        if (o.material && ![...this._mats.values()].includes(o.material)) o.material.dispose();
      });
      this.slalom = null;
    }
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
