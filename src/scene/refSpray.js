// KLOCKOWA PIANKA SĘDZIEGO (the referee's vanishing spray): at a direct free kick with a wall (and a quick one
// near goal, e.g. POWROTY NA REYMONTA) white foam goes down on the turf: a horseshoe round the ball and an arc
// in front of the wall's boots (game/setPieces.js freeKickSprayLine: the wall's own line, WALL_DIST). The foam
// is made of thin white LEGO tiles (smooth, no studs, like the painted lines of scene/brickPitch.js).
//
//   painting  with the referee on the pitch it follows him (game/referee.js 'spray', gPart 'dot' / 'line'):
//             each tile pops up as his can passes it; with no referee (TRENING: world.noReferee, a film that
//             hid him) the foam paints itself a moment after the wall is set; a kick taken mid-spray finishes
//             the rest at once, a kick taken before he started leaves none (a quick restart);
//   fading    fresh until the kick, then it stays through the play and dissolves tile by tile, gone ~20 s
//             later; a new spray hurries an older one off;
//   flakes    a player running over fresh foam kicks up a few white flakes (strong devices only: perfTier);
//   snow      on a snowy pitch every tile gets a cool blue-grey edge so the white still reads.
//
// Purely visual and client side: nothing goes over the network (the snapshot already carries the set piece),
// physics never sees it. world.js: update() every frame (hidden in replays and on the full-time films),
// clear() on a new match / half, back to the menu. onSpray(part) plays the can's hiss (game/audio.js).
import * as THREE from 'three';
import { freeKickSprayLine, sameSprayLine, sprayLinePoint } from '../game/setPieces.js';

export const REF_SPRAY = Object.freeze({
  // tiles
  TILE_STEP: 0.3, // one tile every this far along the arc
  TILE_STEP_LOW: 0.42, // weak devices: fewer, longer tiles
  TILE_LEN: 0.24,
  TILE_W: 0.095,
  TILE_H: 0.02,
  Y: 0.007, // bottom of a tile above the pitch plane (its stud tops at +0.004)
  DOT_R: 0.58, // the horseshoe round the ball (ball radius 0.44)
  DOT_OPEN: 1.25, // rad left open toward the taker
  POP_SEC: 0.12, // a tile grows in this fast
  // painting
  AUTO_DELAY: 0.4, // no referee: after this...
  AUTO_DOT_SEC: 0.3, // ...the dot, then...
  AUTO_LINE_SEC: 0.8, // ...the line
  REF_WAIT_MAX: 6.5, // the referee never started: it paints itself
  FINISH_SEC: 0.35, // kick taken mid-spray: the rest this fast
  // fading
  LIFE: 20, // seconds after the kick
  HOLD: 3.5, // untouched this long, then tile by tile
  TILE_FADE: 0.8,
  OLD_FADE: 2.5, // a new spray: an older one is gone within this
  MAX_SPRAYS: 2,
  MAX_TILES: 96,
  // snow: the edge
  EDGE_GROW: 0.035,
  EDGE_COLOR: 0x7fa3cc,
  // flakes
  FLAKE_MAX: 60,
  FLAKE_LIFE: 0.65,
  FLAKE_SIZE: 0.055,
  FLAKE_FRESH: 8, // foam this young (since the kick) still flakes
  FLAKE_SPEED_MIN: 2.8, // a runner this fast (u/s)
  FLAKE_HIT_R: 0.38, // ...this close to a tile
  FLAKE_PER_STEP: 3,
  FLAKE_COOLDOWN: 0.3, // per player
  GRAVITY: 9,
});

const S = REF_SPRAY;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Tiles of one spray: [{ part: 'dot' | 'line', x, z, yaw, len, u }] (u: 0..1, the order they are painted in;
 * a line is painted from its -halfAngle end, reversed when the referee starts at the other end). Pure.
 */
export function sprayTiles(line, { lowEnd = false } = {}) {
  const tiles = [];
  if (!line) return tiles;
  const step = lowEnd ? S.TILE_STEP_LOW : S.TILE_STEP;
  const len = lowEnd ? S.TILE_LEN * 1.35 : S.TILE_LEN;
  const push = (part, x, z, tx, tz, u) => tiles.push({ part, x, z, yaw: Math.atan2(-tz, tx), len, u });
  // the horseshoe round the ball: closed toward the goal, open toward the taker
  const dotSpan = Math.PI - S.DOT_OPEN / 2;
  const dotN = Math.max(5, Math.round((2 * dotSpan * S.DOT_R) / step));
  for (let i = 0; i < dotN; i++) {
    const u = dotN > 1 ? i / (dotN - 1) : 0;
    const a = -dotSpan + 2 * dotSpan * u;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const dx = line.dir.x * c + line.perp.x * s;
    const dz = line.dir.z * c + line.perp.z * s;
    push('dot', line.ball.x + dx * S.DOT_R, line.ball.z + dz * S.DOT_R, -line.dir.x * s + line.perp.x * c, -line.dir.z * s + line.perp.z * c, u);
  }
  // the arc in front of the wall
  const lineN = Math.max(4, Math.round((2 * line.halfAngle * line.radius) / step) + 1);
  for (let i = 0; i < lineN; i++) {
    const u = i / (lineN - 1);
    const a = -line.halfAngle + 2 * line.halfAngle * u;
    const p = sprayLinePoint(line, a);
    const c = Math.cos(a);
    const s = Math.sin(a);
    push('line', p.x, p.z, -line.dir.x * s + line.perp.x * c, -line.dir.z * s + line.perp.z * c, u);
  }
  return tiles;
}

export class RefSpray {
  /**
   * @param {THREE.Object3D} parent the match group (pitch coordinates)
   * @param {{ lowEnd?: boolean, onSpray?: (part: 'dot' | 'line') => void, random?: () => number }} opts
   */
  constructor(parent, { lowEnd = false, onSpray = null, random = Math.random } = {}) {
    this.lowEnd = Boolean(lowEnd);
    this.onSpray = onSpray;
    this.random = random;
    this.group = new THREE.Group();
    this.group.name = 'RefSpray';
    this.group.visible = false;
    parent?.add(this.group);

    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0,
      emissive: 0xffffff,
      emissiveIntensity: 0.14, // reads under the floodlights too
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.edgeMat = new THREE.MeshStandardMaterial({ color: S.EDGE_COLOR, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, S.MAX_TILES);
    this.mesh.name = 'RefSprayFoam';
    this.edge = new THREE.InstancedMesh(this.geo, this.edgeMat, S.MAX_TILES);
    this.edge.name = 'RefSprayEdge';
    for (const m of [this.mesh, this.edge]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false; // (instances anywhere on the pitch)
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.edge.visible = false;

    // flakes kicked up by the boots / a puff off the can (strong devices only)
    this.flakes = null;
    if (!this.lowEnd) {
      this.flakeGeo = new THREE.BoxGeometry(S.FLAKE_SIZE, S.FLAKE_SIZE * 0.45, S.FLAKE_SIZE);
      this.flakes = new THREE.InstancedMesh(this.flakeGeo, this.mat, S.FLAKE_MAX);
      this.flakes.name = 'RefSprayFlakes';
      this.flakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.flakes.count = 0;
      this.flakes.frustumCulled = false;
      this.group.add(this.flakes);
      this._fl = Array.from({ length: S.FLAKE_MAX }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, spin: 0 }));
      this._flN = 0;
    }

    this.sprays = []; // oldest first; the last one may still be being painted
    this.time = 0;
    this._half = null;
    this._clock = null;
    this._flakeCd = new Map();
    this._snow = false;
    this._dirty = false;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._yAxis = new THREE.Vector3(0, 1, 0);
  }

  /** The spray still being painted (or waiting for the referee), else null. */
  get current() {
    const c = this.sprays[this.sprays.length - 1];
    return c && !c.complete ? c : null;
  }

  /** Tiles standing on the pitch now (tests / ?debug). */
  visibleTileCount() {
    let n = 0;
    for (const s of this.sprays) for (const t of s.tiles) if (t.scale > 0.01) n++;
    return n;
  }

  get flakeCount() {
    return this._flN || 0;
  }

  /** A clean pitch: a new match / half, back to the menu. */
  clear() {
    this.sprays.length = 0;
    this._flN = 0;
    this._flakeCd.clear();
    this.mesh.count = 0;
    this.edge.count = 0;
    if (this.flakes) this.flakes.count = 0;
    this.group.visible = false;
    this._dirty = false;
  }

  /**
   * Every frame. state: the match snapshot (referee in state.referee); dt: the scene step (slow motion
   * included). refereeOn: the referee is drawn on the pitch; hidden: a replay / a film camera (nothing
   * moves on, nothing is drawn); snow: settled snow on the pitch (the tiles' edge).
   */
  update(state, dt, { refereeOn = false, hidden = false, snow = false } = {}) {
    if (!state) {
      this.group.visible = false;
      return;
    }
    if (hidden || state.replay) {
      this.group.visible = false; // (a replay's earlier clock and old set pieces are not this match's now)
      return;
    }
    const step = state.paused ? 0 : clamp(Number(dt) || 0, 0, 0.1);
    this.time += step;
    // a new half, or a new match on the same minifigs (the clock went back): a clean pitch
    const half = state.half || 1;
    const clock = Number(state.clockSec);
    if ((this._half != null && half !== this._half) || (this._clock != null && Number.isFinite(clock) && clock + 1 < this._clock)) this.clear();
    this._half = half;
    if (Number.isFinite(clock)) this._clock = clock;
    if (snow !== this._snow) {
      this._snow = snow;
      this._dirty = true;
    }

    if (state.phase === 'set_piece') {
      const line = freeKickSprayLine(state);
      const last = this.sprays[this.sprays.length - 1];
      if (line && !(last && !last.kicked && sameSprayLine(line, last.line))) this._begin(line);
    } else {
      for (const s of this.sprays) s.kicked = true; // the kick is taken (or play stopped): the foam starts to go
    }
    const c = this.current;
    if (c) this._paint(c, state, step, refereeOn);
    this._age(state, step);
    if (this.flakes) this._stepFlakes(state, step);
    if (this._dirty) this._writeTiles();
    this.group.visible = this.sprays.length > 0 || this._flN > 0;
  }

  _begin(line) {
    const last = this.sprays[this.sprays.length - 1];
    if (last && !last.kicked && last.dotP + last.lineP <= 0) this.sprays.pop(); // never got painted
    // older foam hurries off
    for (const s of this.sprays) {
      if (s.life <= s.age + S.OLD_FADE) continue;
      s.life = s.age + S.OLD_FADE;
      for (const t of s.tiles) t.dieAt = Math.min(t.dieAt, s.age + this.random() * (S.OLD_FADE - S.TILE_FADE));
      s.kicked = true;
      s.complete = true;
    }
    while (this.sprays.length >= S.MAX_SPRAYS) this.sprays.shift();
    const tiles = sprayTiles(line, { lowEnd: this.lowEnd }).map((t) => ({
      ...t,
      bornAt: -1,
      dieAt: S.HOLD + this.random() * (S.LIFE - S.HOLD - S.TILE_FADE),
      scale: 0,
    }));
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const t of tiles) {
      x0 = Math.min(x0, t.x);
      x1 = Math.max(x1, t.x);
      z0 = Math.min(z0, t.z);
      z1 = Math.max(z1, t.z);
    }
    this.sprays.push({
      line,
      tiles,
      box: { x0: x0 - S.FLAKE_HIT_R, x1: x1 + S.FLAKE_HIT_R, z0: z0 - S.FLAKE_HIT_R, z1: z1 + S.FLAKE_HIT_R },
      dotP: 0,
      lineP: 0,
      dir: 0, // the line's painting direction (+1 from its -halfAngle end)
      waited: 0,
      auto: 0,
      refStarted: false,
      kicked: false,
      complete: false,
      sndDot: false,
      sndLine: false,
      age: 0,
      life: S.LIFE,
    });
    this._dirty = true;
  }

  _paint(c, state, step, refereeOn) {
    c.waited += step;
    if (state.phase !== 'set_piece') c.kicked = true;
    const snap = state.referee;
    if (c.kicked) {
      if (c.dotP + c.lineP <= 0) {
        // taken before anybody sprayed: no foam this time
        this.sprays.pop();
        this._dirty = true;
        return;
      }
      c.dotP = Math.min(1, c.dotP + step / S.FINISH_SEC);
      c.lineP = Math.min(1, c.lineP + step / S.FINISH_SEC);
    } else if (refereeOn && snap && (c.refStarted || c.waited < S.REF_WAIT_MAX)) {
      if (snap.g === 'spray' && snap.gDur > 0) {
        c.refStarted = true;
        const p = clamp(snap.gT / snap.gDur, 0, 1);
        if (snap.gPart === 'line') {
          c.dotP = 1;
          if (!c.dir) {
            // from the end he stands at
            const a = sprayLinePoint(c.line, -c.line.halfAngle);
            const b = sprayLinePoint(c.line, c.line.halfAngle);
            c.dir = Math.hypot(a.x - snap.x, a.z - snap.z) <= Math.hypot(b.x - snap.x, b.z - snap.z) ? 1 : -1;
          }
          c.lineP = Math.max(c.lineP, p);
        } else {
          c.dotP = Math.max(c.dotP, p);
        }
      }
    } else {
      // no referee on the pitch (TRENING) / he never got to it: the foam paints itself
      c.auto += step;
      if (c.auto > S.AUTO_DELAY) {
        c.dotP = Math.min(1, c.dotP + step / S.AUTO_DOT_SEC);
        if (c.dotP >= 1) c.lineP = Math.min(1, c.lineP + step / S.AUTO_LINE_SEC);
      }
    }
    if (!c.dir) c.dir = c.lineP > 0 ? 1 : 0;
    if (c.dotP > 0 && !c.sndDot) {
      c.sndDot = true;
      this.onSpray?.('dot');
    }
    if (c.lineP > 0 && !c.sndLine) {
      c.sndLine = true;
      this.onSpray?.('line');
    }
    for (const t of c.tiles) {
      if (t.bornAt >= 0) continue;
      const on = t.part === 'dot' ? t.u <= c.dotP + 1e-6 : (c.dir < 0 ? 1 - t.u : t.u) <= c.lineP + 1e-6;
      if (on && (t.part === 'dot' ? c.dotP > 0 : c.lineP > 0)) {
        t.bornAt = this.time;
        this._dirty = true;
        if (this.flakes && this.random() < 0.5) this._spawnFlake(t.x, t.z, 0, 0, 0.6); // a puff off the can
      }
    }
    if (c.dotP >= 1 && c.lineP >= 1) c.complete = true;
  }

  _age(state, step) {
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const s = this.sprays[i];
      // fresh until the kick, then it starts to go
      if (s.kicked && s.complete) s.age += step;
      let alive = !s.kicked || !s.complete || s.age < s.life;
      for (const t of s.tiles) {
        let k = 0;
        if (t.bornAt >= 0) {
          const pop = smooth(0, S.POP_SEC, this.time - t.bornAt);
          const gone = smooth(t.dieAt, t.dieAt + S.TILE_FADE, s.age);
          k = pop * (1 - gone);
        }
        if (Math.abs(k - t.scale) > 1e-4) {
          t.scale = k;
          this._dirty = true;
        }
        if (k > 0.001) alive = true;
      }
      if (!alive) {
        this.sprays.splice(i, 1);
        this._dirty = true;
      }
    }
  }

  _writeTiles() {
    this._dirty = false;
    let n = 0;
    const m = this._m;
    const snow = this._snow;
    for (const s of this.sprays) {
      for (const t of s.tiles) {
        if (t.scale <= 0.001 || n >= S.MAX_TILES) continue;
        const k = t.scale;
        this._q.setFromAxisAngle(this._yAxis, t.yaw);
        this._p.set(t.x, S.Y + (S.TILE_H * k) / 2, t.z);
        this._s.set(t.len * (0.35 + 0.65 * k), S.TILE_H * k, S.TILE_W * (0.5 + 0.5 * k));
        m.compose(this._p, this._q, this._s);
        this.mesh.setMatrixAt(n, m);
        if (snow) {
          this._p.y = S.Y + (S.TILE_H * k * 0.8) / 2 - 0.001;
          this._s.set(this._s.x + S.EDGE_GROW * 2, S.TILE_H * k * 0.8, this._s.z + S.EDGE_GROW * 2);
          m.compose(this._p, this._q, this._s);
          this.edge.setMatrixAt(n, m);
        }
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.edge.visible = snow && n > 0;
    this.edge.count = snow ? n : 0;
    if (snow) this.edge.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- flakes
  _spawnFlake(x, z, vx, vz, up = 1) {
    if (!this.flakes || this._flN >= S.FLAKE_MAX) return;
    const f = this._fl[this._flN++];
    const r = this.random;
    f.x = x + (r() - 0.5) * 0.2;
    f.y = 0.05;
    f.z = z + (r() - 0.5) * 0.2;
    f.vx = vx * 0.35 + (r() - 0.5) * 1.2;
    f.vz = vz * 0.35 + (r() - 0.5) * 1.2;
    f.vy = (1.4 + r() * 1.4) * up;
    f.age = 0;
    f.life = S.FLAKE_LIFE * (0.7 + 0.6 * r());
    f.spin = r() * Math.PI * 2;
  }

  _stepFlakes(state, step) {
    // runners over fresh foam
    const players = state.players || [];
    for (const [id, cd] of this._flakeCd) {
      const left = cd - step;
      if (left <= 0) this._flakeCd.delete(id);
      else this._flakeCd.set(id, left);
    }
    if (step > 0) {
      for (const s of this.sprays) {
        if (s.age > S.FLAKE_FRESH) continue;
        for (const p of players) {
          if (!p?.pos || p.hidden || this._flakeCd.has(p.id)) continue;
          const px = p.pos.x;
          const pz = p.pos.z;
          if (px < s.box.x0 || px > s.box.x1 || pz < s.box.z0 || pz > s.box.z1) continue;
          const vx = p.vel?.x || 0;
          const vz = p.vel?.z || 0;
          if (Math.hypot(vx, vz) < S.FLAKE_SPEED_MIN) continue;
          let hit = false;
          for (const t of s.tiles) {
            if (t.scale > 0.5 && Math.hypot(t.x - px, t.z - pz) < S.FLAKE_HIT_R) {
              hit = true;
              break;
            }
          }
          if (!hit) continue;
          this._flakeCd.set(p.id, S.FLAKE_COOLDOWN);
          for (let k = 0; k < S.FLAKE_PER_STEP; k++) this._spawnFlake(px, pz, vx, vz);
        }
      }
    }
    if (!this._flN) {
      if (this.flakes.count) this.flakes.count = 0;
      return;
    }
    const m = this._m;
    let w = 0;
    for (let i = 0; i < this._flN; i++) {
      const f = this._fl[i];
      f.age += step;
      if (f.age >= f.life) continue;
      f.vy -= S.GRAVITY * step;
      f.x += f.vx * step;
      f.y = Math.max(0.012, f.y + f.vy * step);
      f.z += f.vz * step;
      if (f.y <= 0.012) {
        f.vx *= 0.8;
        f.vz *= 0.8;
      }
      f.spin += step * 9;
      if (w !== i) {
        const o = this._fl[w];
        this._fl[w] = f;
        this._fl[i] = o;
      }
      const k = 1 - smooth(0.6, 1, f.age / f.life);
      this._q.setFromAxisAngle(this._yAxis, f.spin);
      this._p.set(f.x, f.y, f.z);
      this._s.set(k, k, k);
      m.compose(this._p, this._q, this._s);
      this.flakes.setMatrixAt(w, m);
      w++;
    }
    this._flN = w;
    this.flakes.count = w;
    this.flakes.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.clear();
    this.group.parent?.remove(this.group);
    this.geo.dispose();
    this.flakeGeo?.dispose();
    this.mat.dispose();
    this.edgeMat.dispose();
    this.mesh.dispose?.();
    this.edge.dispose?.();
    this.flakes?.dispose?.();
  }
}
