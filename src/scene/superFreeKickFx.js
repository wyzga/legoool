// SUPER RZUT WOLNY — the wall's heads (game/superFreeKick.js): when the super free kick smashes through the
// wall, every wall player's minifig head pops off the neck, flies up tumbling and, a moment later, breaks
// into a handful of LEGO bricks (with the brick crunch). Cartoon LEGO, no gore: the head is a copy of the
// figure's own head pivot (face print, hair), the real head node is only hidden (the skinned figure zeroes a
// hidden bone), and restore() shows it again and drops the copies (kickoff / a miss handed back / cancel).
// Rides on the super shot's FX root and brick look (scene/superShotFx.js: BrickPool, brick geometry).
import * as THREE from 'three';
import { BrickPool } from './superShotFx.js';

const GRAV = -24;
const WHITE = new THREE.Color('#ffffff');
const GOLD = new THREE.Color('#ffd76a');

export const WALL_HEAD_TUNING = Object.freeze({
  BREAK_SEC: 0.95, // head clock s from the pop to the burst into bricks
  BRICKS: 8, // per head (reduced motion: half)
  POP_VY: [6.4, 8.2],
  POP_FWD: [2.2, 3.6],
  POP_SIDE: 3.2,
  SPIN: 15,
});
const H = WALL_HEAD_TUNING;

export class WallSmashFx {
  /** fx: the SuperShotFx (root, brick geometry / material); onBreak(strength): a head burst (the crunch). */
  constructor(fx, { onBreak = null } = {}) {
    this.fx = fx;
    this.onBreak = onBreak;
    this.bricks = new BrickPool(fx.root, fx.brickGeo, fx.debrisMat, 64, 'SuperFkHeadBricks');
    this.heads = []; // { node, holder, v, w, r, age, broken, col, hair }
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._c = new THREE.Color();
  }

  get active() {
    return this.heads.length > 0;
  }

  get popped() {
    return this.heads.length;
  }

  get brokenCount() {
    return this.heads.filter((h) => h.broken).length;
  }

  /**
   * Pop this figure's head: dir = unit horizontal direction it is knocked (Vector3-like {x, z}), side = which
   * way off the ball's path (+1 / -1). reduced: prefers-reduced-motion (calmer spin, fewer bricks).
   */
  popHead(visual, dir, side = 1, { reduced = false } = {}) {
    const node = visual?.nodes?.head;
    if (!node || !node.visible || this.heads.some((h) => h.node === node)) return false;
    node.updateWorldMatrix(true, true);
    const copy = node.clone(true);
    copy.position.set(0, 0, 0);
    copy.quaternion.identity();
    copy.scale.set(1, 1, 1);
    let cy = 0.2;
    let col = null;
    let hair = null;
    copy.traverse((o) => {
      if (o.name === 'HeadMesh') cy = o.position.y;
      if (o.isMesh) {
        o.visible = true;
        o.castShadow = true;
        o.frustumCulled = false;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (m?.color && o.name !== 'HeadMesh' && !hair) hair = m.color.clone();
      }
    });
    // the face is a printed texture: the bricks take the skin colour of his hands
    col = this.fx._firstMaterial?.(visual.nodes.handL || visual.nodes.handR)?.color?.clone() || null;
    copy.position.y = -cy; // spin about the middle of the head, not the neck pin
    const holder = new THREE.Group();
    holder.name = 'SuperFkWallHead';
    holder.add(copy);
    const pos = new THREE.Vector3(0, cy, 0).applyMatrix4(node.matrixWorld);
    const ws = this._v2.setFromMatrixScale(node.matrixWorld);
    node.getWorldQuaternion(holder.quaternion);
    holder.scale.copy(ws);
    this.fx.root.worldToLocal(holder.position.copy(pos));
    this.fx.root.add(holder);
    node.visible = false;

    const r = (lo, hi) => lo + Math.random() * (hi - lo);
    const v = new THREE.Vector3(
      dir.x * r(H.POP_FWD[0], H.POP_FWD[1]) - dir.z * side * r(1, H.POP_SIDE),
      r(H.POP_VY[0], H.POP_VY[1]),
      dir.z * r(H.POP_FWD[0], H.POP_FWD[1]) + dir.x * side * r(1, H.POP_SIDE)
    );
    const spin = reduced ? H.SPIN * 0.4 : H.SPIN;
    const w = new THREE.Vector3((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin * 0.6, (Math.random() - 0.5) * spin);
    this.heads.push({
      node,
      holder,
      v,
      w,
      r: Math.max(0.12, cy * ws.y),
      age: 0,
      broken: false,
      reduced,
      col: col || new THREE.Color('#e7b78c'),
      hair: hair || new THREE.Color('#3a2a1c'),
    });
    // a little puff of plastic at the neck
    for (let i = 0; i < 4; i++) {
      const pv = this._v.set((Math.random() - 0.5) * 3, 2.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3);
      this.bricks.spawn(pos, pv, 0.06 + Math.random() * 0.04, i % 2 ? WHITE : GOLD, { life: 30, spin: 26 });
    }
    return true;
  }

  /** Head clock step (s). */
  update(dt) {
    if (dt > 0) {
      for (const h of this.heads) {
        if (h.broken) continue;
        h.age += dt;
        const p = h.holder.position;
        h.v.y += GRAV * dt;
        p.addScaledVector(h.v, dt);
        if (p.y < h.r) {
          p.y = h.r;
          h.v.y = Math.abs(h.v.y) * 0.42;
          h.v.x *= 0.7;
          h.v.z *= 0.7;
          h.w.multiplyScalar(0.6);
        }
        const wl = h.w.length();
        if (wl > 1e-4) {
          this._q.setFromAxisAngle(this._v.copy(h.w).divideScalar(wl), wl * dt);
          h.holder.quaternion.premultiply(this._q);
        }
        if (h.age >= H.BREAK_SEC) this._break(h);
      }
    }
    this.bricks.update(dt);
  }

  /** The head bursts into bricks (the copy goes; the figure's own head stays hidden until restore()). */
  _break(h) {
    h.broken = true;
    const p = this._v2.copy(h.holder.position);
    this.fx.root.localToWorld(p);
    h.holder.visible = false;
    const n = h.reduced ? Math.ceil(H.BRICKS / 2) : H.BRICKS;
    for (let i = 0; i < n; i++) {
      const v = this._v.set(
        h.v.x * 0.4 + (Math.random() - 0.5) * 5,
        2 + Math.random() * 4,
        h.v.z * 0.4 + (Math.random() - 0.5) * 5
      );
      const c = i % 4 === 3 ? h.hair : i % 5 === 4 ? WHITE : h.col;
      this._c.copy(c);
      this.bricks.spawn(p, v, 0.14 + Math.random() * 0.1, this._c, { life: 30, spin: 18 });
    }
    this.onBreak?.(0.6);
  }

  /** Every head back on its neck, the copies and the bricks gone. */
  restore() {
    for (const h of this.heads) {
      h.node.visible = true;
      h.holder.removeFromParent();
    }
    this.heads = [];
    this.bricks.clear();
  }

  dispose() {
    this.restore();
    this.bricks.dispose();
  }
}
