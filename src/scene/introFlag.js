// Intro (introCinematic.js): a giant round red flag with the big white star (Biała Gwiazda) held over the
// centre circle by eight Klocuch fans dressed all in red. Before the anthem they hold it nearly still; while
// it plays they make it billow: the edge rises and falls in waves running round the circle (each holder
// lifts and lowers his arms with the wave at his spot), the cloth between them sags, the middle puffs up
// with the air under it and ripples run across the star. Stronger again from the anthem's climax.
//
// Pure decoration, owned by the intro group and disposed with it: the holders are built with the regular
// PlayerMeshFactory (posed after sync() like introGestures.js), the sheet is one polar-grid mesh whose
// vertices are moved every frame (+ normals) on a canvas texture.
import * as THREE from 'three';
import { refreshKlocuchSkin } from './klocuchFigure.js';

const TAU = Math.PI * 2;
const HOLDERS = 8;
const R = 4.55; // m: the sheet's radius when held flat (the centre circle is 5.5)
const STAND = 0.32; // m: the holders' toes behind the edge of the sheet
const RINGS = 16;
const SEGS = 96;
const SPREAD = 0.42; // m: each hand this far along the edge from the holder's centre
const RED = '#c8102e';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function starPath(ctx, cx, cy, rOut, rIn, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? rIn : rOut;
    const a = rot + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

function flagTexture() {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = RED;
  g.fillRect(0, 0, N, N);
  // a woven look: faint threads, a white hem round the edge
  g.globalAlpha = 0.06;
  g.fillStyle = '#000';
  for (let i = 0; i < N; i += 6) g.fillRect(0, i, N, 2);
  g.globalAlpha = 0.04;
  for (let i = 0; i < N; i += 6) g.fillRect(i, 0, 2, N);
  g.globalAlpha = 1;
  g.strokeStyle = '#ffffff';
  g.lineWidth = N * 0.018;
  g.beginPath();
  g.arc(N / 2, N / 2, N / 2 - g.lineWidth * 0.6, 0, TAU);
  g.stroke();
  // the big white star (a thin darker outline keeps its points crisp on the red)
  starPath(g, N / 2, N / 2 + N * 0.02, N * 0.4, N * 0.16);
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = N * 0.006;
  g.strokeStyle = 'rgba(120, 0, 16, 0.55)';
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const LIGHT_SKINS = new Set(['fair_nougat', 'light_nougat', 'warm_tan']);
/** Light skin only (the roster's skin key, or the luminance of its own skin colour). */
function lightSkin(p) {
  const hex = /^#?([0-9a-f]{6})$/i.exec(String(p.skinHex || ''));
  if (hex) {
    const v = parseInt(hex[1], 16);
    const lum = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
    return lum > 0.62;
  }
  return !p.skin || LIGHT_SKINS.has(p.skin);
}

/** Fans' faces / hair: light-skinned roster players in neither squad (not the referee's either), else none. */
function pickFaces(roster, used, n) {
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze' && lightSkin(p));
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pool.length ? pool[(i * 7 + 3) % pool.length] : null;
    out.push(p ? { ...p, display: '', surname: '', num: '' } : null);
  }
  return out;
}

/** All-red outfit (shirt, shorts, socks), boots and skin kept, no prints. Same walk as dressReferee. */
function dressRed(visual, shirt, shorts) {
  const head = visual.nodes?.head;
  let skinMat = null;
  visual.nodes?.handR?.traverse((c) => {
    if (!skinMat && c.isMesh) skinMat = c.material;
  });
  const legNodes = [visual.nodes?.legL, visual.nodes?.legR, visual.nodes?.hips].filter(Boolean);
  const under = (node, anc) => {
    for (let p = node; p; p = p.parent) if (p === anc) return true;
    return false;
  };
  visual.root.traverse((c) => {
    if (!c.isMesh || c.isSkinnedMesh || c === visual.shadowMesh) return;
    if (head && under(c, head)) return;
    if (!under(c, visual.modelAlign)) return;
    if (c.material === skinMat) return;
    if (/^(Boot|Sole)/.test(c.name)) return;
    c.material = legNodes.some((n) => under(c, n)) ? shorts : shirt;
  });
  return true;
}

export class IntroFlag {
  /**
   * @param {{ factory: any, roster?: any[], usedSlugs?: Set<string> }} opts
   */
  constructor({ factory, roster = [], usedSlugs = new Set() } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'IntroFlag';
    this.holders = [];
    this._owned = [];

    // --- the sheet: centre vertex + RINGS rings of SEGS (+1 seam column for the uv wrap-free grid)
    const cols = SEGS + 1;
    const count = 1 + RINGS * cols;
    const pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    this._polar = new Float32Array(count * 2); // (r / R, θ) per vertex
    uv[0] = 0.5;
    uv[1] = 0.5;
    for (let j = 1; j <= RINGS; j++) {
      for (let i = 0; i < cols; i++) {
        const k = 1 + (j - 1) * cols + i;
        const s = j / RINGS;
        const th = (i / SEGS) * TAU;
        this._polar[k * 2] = s;
        this._polar[k * 2 + 1] = th;
        // seen from the main stand (-z) the star stands upright: up the canvas = +z, its right = -x
        uv[k * 2] = 0.5 - (Math.sin(th) * s) / 2;
        uv[k * 2 + 1] = 0.5 + (Math.cos(th) * s) / 2;
      }
    }
    const idx = [];
    for (let i = 0; i < SEGS; i++) idx.push(0, 1 + i + 1, 1 + i);
    for (let j = 1; j < RINGS; j++) {
      const a0 = 1 + (j - 1) * cols;
      const b0 = 1 + j * cols;
      for (let i = 0; i < SEGS; i++) {
        const a = a0 + i;
        const b = b0 + i;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.tex = typeof document !== 'undefined' ? flagTexture() : null;
    this.mat = new THREE.MeshStandardMaterial({
      map: this.tex,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0,
      side: THREE.DoubleSide,
      emissive: 0x2a0006,
      emissiveIntensity: 0.25,
    });
    this.sheet = new THREE.Mesh(geo, this.mat);
    this.sheet.name = 'IntroFlagSheet';
    this.sheet.castShadow = true;
    this.sheet.receiveShadow = true;
    this.sheet.frustumCulled = false; // vertices move every frame
    this.group.add(this.sheet);
    this._owned.push(geo, this.mat);
    if (this.tex) this._owned.push(this.tex);

    // --- eight fans round it, facing the middle
    const shirt = new THREE.MeshStandardMaterial({ color: 0xdc1530, roughness: 0.5, metalness: 0.02 });
    const shorts = new THREE.MeshStandardMaterial({ color: 0xc0112a, roughness: 0.5, metalness: 0.02 });
    this._owned.push(shirt, shorts);
    const faces = pickFaces(roster, usedSlugs, HOLDERS);
    this.arm = null; // shoulder height / forward offset / arm length, measured on the first figure
    for (let i = 0; i < HOLDERS && factory?.ready; i++) {
      const th = TAU * (i / HOLDERS) + TAU / (HOLDERS * 2); // nobody right on the camera's axis
      const visual = factory.createPlayerVisual({ id: `intro_flag_${i}`, team: 'red', slot: 1 + (i % 5), isGK: false, playerData: faces[i] });
      dressRed(visual, shirt, shorts);
      refreshKlocuchSkin(visual.modelAlign || visual.root);
      if (visual.nodes?.polo) visual.nodes.polo.visible = false;
      for (const k of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) if (visual[k]) visual[k].visible = false;
      this.group.add(visual.root);
      if (!this.arm) this.arm = this._measure(visual);
      this.holders.push({
        visual,
        th,
        phase: Math.random() * TAU,
        state: { id: visual.id, pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false },
      });
    }
    if (!this.arm) this.arm = { S: 1.45, F: 0.05, L: 0.72 };
    const A = this.arm;
    this.holdR = R + STAND + A.F + A.L * 0.62; // where they stand (arms ~forward-down at rest)
    this.amp = 0;
    this._update(0, 0, null);
  }

  /** Shoulder height, its offset ahead of the feet and the shoulder → fist length (figure at rest). */
  _measure(v) {
    const n = v.nodes || {};
    if (!n.armL || !n.handL) return null;
    v.root.position.set(0, 0, 0);
    v.root.rotation.set(0, 0, 0);
    v.root.updateMatrixWorld(true);
    const sh = n.armL.getWorldPosition(new THREE.Vector3());
    const wr = n.handL.getWorldPosition(new THREE.Vector3());
    const L = sh.distanceTo(wr) * 1.12; // the wrist pivot → the middle of the mitten
    if (!(L > 0.2 && sh.y > 0.5)) return null;
    return { S: sh.y, F: sh.z, L };
  }

  /** How strongly they wave at intro time t (0 = held still, 1 = full anthem waves). */
  _targetAmp(t, tl) {
    if (!tl) return 0.15;
    const start = Number.isFinite(tl.anthemStart) && tl.hasCues ? tl.anthemStart : tl.walk0;
    let a = 0.15 + 0.85 * smooth(start, start + 2.5, t);
    if (Number.isFinite(tl.climax)) a *= 1 + 0.25 * smooth(tl.climax - 0.5, tl.climax + 1.5, t);
    return a;
  }

  /** Edge height (m) at angle θ: waves running round the circle, scallops sagging between the holders. */
  _edgeY(th, t, base, a) {
    const w = 2 * Math.PI * 0.5;
    const wave = 0.55 * Math.sin(w * t - 2 * th) + 0.16 * Math.sin(w * 1.7 * t + 3 * th + 1.1);
    const off = th - TAU / (HOLDERS * 2);
    const sag = Math.sin((off * HOLDERS) / 2) ** 2; // 0 at each holder, 1 halfway between two
    return base + a * wave - (0.16 + 0.1 * a) * sag;
  }

  /** Arm angle from hanging (rad) that puts the fist at height y, and how far ahead of the shoulder it is. */
  _reach(y) {
    const A = this.arm;
    const c = clamp((A.S - y) / A.L, -0.97, 0.97);
    const ang = Math.acos(c);
    return { ang, fwd: A.L * Math.sin(ang) };
  }

  /** Pose the holders (call after nothing else touches them) and shape the cloth for intro time t. */
  update(t, step, tl) {
    this._update(t, step, tl);
  }

  _update(t, step, tl) {
    const A = this.arm;
    const target = this._targetAmp(t, tl);
    this.amp += (target - this.amp) * (step > 0 ? 1 - Math.exp(-2.5 * step) : 1);
    const a = this.amp;
    const base = A.S - A.L * 0.5; // fists a bit below the shoulders when held still

    // the edge: height, and its radius (pulled in where the fists are up: a straight arm reaches less far)
    const cols = SEGS + 1;
    if (!this._edge) this._edge = new Float32Array(cols * 2);
    const E = this._edge;
    for (let i = 0; i < cols; i++) {
      const th = (i / SEGS) * TAU;
      const y = this._edgeY(th, t, base, a);
      const rr = this.holdR - A.F - this._reach(y).fwd;
      E[i * 2] = y;
      E[i * 2 + 1] = clamp(rr, R - 0.9, R + 0.35);
    }

    // the middle: puffed up by the air under it, with ripples running across
    const centreY = base + a * (0.45 + 0.6 * Math.sin(2 * Math.PI * 0.25 * t + 0.6)) - 0.12 * (1 - a);
    const pos = this.sheet.geometry.attributes.position;
    const P = pos.array;
    P[0] = 0;
    P[1] = centreY;
    P[2] = 0;
    const PO = this._polar;
    for (let k = 1; k < pos.count; k++) {
      const s = PO[k * 2];
      const th = PO[k * 2 + 1];
      const col = (k - 1) % cols;
      const ey = E[col * 2];
      const er = E[col * 2 + 1];
      const e = s * s * (3 - 2 * s); // edge weight
      const ripple = a * 0.14 * Math.sin(9 * s - 3.4 * t + th) * s * (1 - s) * 4;
      const y = centreY * (1 - e) + ey * e + ripple;
      const r = er * s;
      P[k * 3] = Math.sin(th) * r;
      P[k * 3 + 1] = Math.max(0.05, y);
      P[k * 3 + 2] = Math.cos(th) * r;
    }
    pos.needsUpdate = true;
    this.sheet.geometry.computeVertexNormals();
    this.sheet.geometry.computeBoundingSphere();

    // the holders: at the edge, facing in, fists on the hem (each arm to the edge height at its hand)
    for (const h of this.holders) {
      const v = h.visual;
      const s = h.state;
      s.pos.x = Math.sin(h.th) * this.holdR;
      s.pos.z = Math.cos(h.th) * this.holdR;
      s.yaw = Math.atan2(-s.pos.x, -s.pos.z); // z_forward: facing the middle
      v.sync(s, step || 1 / 60, { elapsed: t, yawConvention: 'z_forward' });
      for (const k of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[k]) v[k].visible = false;
      const n = v.nodes || {};
      const sign = v.limbSwingSign || 1;
      const dth = SPREAD / R;
      // each fist follows the edge height a hand-width either side of him
      const yL = this._edgeY(h.th - dth, t, base, a) + 0.04;
      const yR = this._edgeY(h.th + dth, t, base, a) + 0.04;
      const rl = this._reach(yL);
      const rr = this._reach(yR);
      if (n.armL) {
        n.armL.rotation.x = -rl.ang * sign;
        n.armL.rotation.z = 0.2 * sign;
      }
      if (n.armR) {
        n.armR.rotation.x = -rr.ang * sign;
        n.armR.rotation.z = -0.2 * sign;
      }
      if (n.elbowL) n.elbowL.rotation.x = -0.08;
      if (n.elbowR) n.elbowR.rotation.x = -0.08;
      // a little bounce with the effort, eyes on the cloth
      const lift = Math.max(rl.ang, rr.ang) > 1.9 ? 0.03 * a : 0;
      if (v.bodyPivot) v.bodyPivot.position.y += lift + 0.02 * a * Math.sin(2 * Math.PI * 0.5 * t * 2 + h.phase);
      if (n.head) n.head.rotation.x = 0.12 + 0.08 * a;
      v.faceExprOverride = a > 0.5 ? 'cheer' : 'smile';
    }
  }

  /** Compile helper: the figures' roots (for a prewarm pass). */
  roots() {
    return this.holders.map((h) => h.visual.root);
  }

  dispose() {
    for (const h of this.holders) {
      h.visual.root.parent?.remove(h.visual.root);
      h.visual.dispose();
    }
    this.holders = [];
    this.group.parent?.remove(this.group);
    for (const o of this._owned) o.dispose?.();
    this._owned = [];
  }
}
