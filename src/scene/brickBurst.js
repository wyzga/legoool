// BrickBurst — flying LEGO brick debris for slide tackles, won balls and interceptions.
//
// One pooled particle system (≤ MAX_BRICKS live) drawn with three InstancedMeshes (1×1 brick,
// 1×2 brick, 1×2 plate — each a merged box + studs geometry), a few additive grass shockwave
// rings, and a HUD-style "ODBIÓR!" / "PRZECHWYT!" pop for the human (red) team.
// No per-frame allocations: all particle state lives in typed arrays.
//
// world.js drives it:
//   brickFx.handleEvent(evt)            engine events (tackle start / success, tackle_fail, interception)
//                                       -> returns an impact strength 0..1 (camera shake / postfx pulse)
//   brickFx.update(matchState, step, camera, realStep)   step = slow-mo scaled, 0 while paused
//
// Tunables are in BRICK_FX below.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import '../ui/brickFx.css';
import { t } from '../i18n.js';
import { currentEra, showsCards } from '../game/retroEra.js';
import { LOW_END, SOFTWARE_GPU } from './perfTier.js';

export const BRICK_FX = {
  MAX_BRICKS: 400, // live cap across all three meshes
  POOL_SPLIT: [0.4, 0.3, 0.3], // 1×1 brick, 1×2 brick, 1×2 plate
  GRAVITY: 26,
  BOUNCE: 0.36, // vertical restitution on the pitch
  GROUND_FRICTION: 0.55, // horizontal speed kept per bounce
  SHRINK_SEC: 0.32, // shrink-out at end of life
  // slide tackle spray
  SPRAY_RATE: 118, // bricks / s per sliding player at full slide speed
  SPRAY_MIN_SPEED: 3.6,
  SLIDE_START_COUNT: 14,
  POKE_START_COUNT: 6,
  SKID_STOP_COUNT: 9, // unsuccessful slide comes to rest
  PLANT_COUNT_MIN: 2, // turf kicked up by a boot digging in (cut, hard stop, first step): from a light one...
  PLANT_COUNT_MAX: 7, // ...to a full-speed plant
  // ball won & saves
  TACKLE_COUNT: 42,
  TACKLE_SLIDE_BONUS: 20,
  FOUL_COUNT: 56,
  FOUL_HARD_BONUS: 24,
  INTERCEPT_COUNT: 34,
  BLOCK_COUNT: 24,
  SAVE_COUNT: 20,
  SAVE_SPEC_COUNT: 34,
  FAIL_COUNT: 14, // body tackle that bounced off
  RING_RADIUS_TACKLE: 4.6,
  RING_RADIUS_SLIDE: 5.4,
  RING_RADIUS_FOUL: 5.8,
  RING_RADIUS_INTERCEPT: 3.8,
  RING_RADIUS_SAVE: 4.8,
  RING_SEC: 0.5,
  POP_SEC: 1.15,
  // PRAWIE GOL (game/nearMiss.js): white chips off the woodwork / the line clearance
  CHIP_COUNT: 26, // at a full-speed post / bar hit (CHIP_COUNT_MIN at the hard-shot threshold)
  CHIP_COUNT_MIN: 14,
  LINE_CHIP_COUNT: 18,
  CHIP_TIER_LOW: 0.6, // x on a LOW_END device (on top of the post FX quality's LOW_QUALITY_MULT)
  CHIP_TIER_SOFTWARE: 0.3, // x on a software renderer
  LOW_QUALITY_MULT: 0.55, // ?postfx=low / off and mobile auto
  // ZŁOTY WOLEJ (game/goldenVolley.js): a spray of gold sparks (tiny plates and 1×1s) off the boot
  VOLLEY_SPARK_COUNT: 30,
  VOLLEY_RING_RADIUS: 2.6,
};

// The ground's bricks (slides, tackles, plants, landings) take the pitch's colour: the turf's greens, on a
// snow-covered pitch shades of white (half white, half green while it only starts to settle), on the frozen
// pitch (game/winterPitch.js) the dark frozen turf with rime. world.js picks one (setTurf) from the weather.
export const TURF_PALETTES = Object.freeze({
  grass: Object.freeze([0x1b7a37, 0x166a2f, 0x15622c, 0x2a8f45, 0x1f7f3a]),
  snow: Object.freeze([0xffffff, 0xf5f8fb, 0xe9eff5, 0xdce5ee, 0xcfdbe6]),
  snowy: Object.freeze([0xffffff, 0xeef3f8, 0xdce5ee, 0x1b7a37, 0x2a8f45]),
  frost: Object.freeze([0x2f5c3a, 0x3c6a46, 0x547d5d, 0xc6d6cf, 0xe8eff2]),
});

const PALETTE = {
  turf: TURF_PALETTES.grass,
  line: [0xf4f5f7],
  wood: [0xffffff, 0xf4f5f7, 0xe8eaee, 0xdfe3e8], // painted posts / bar (white chips, a touch of grey)
  red: [0xd9102e, 0xd9102e, 0xa60615, 0xf4f5f7, 0x0a3c9c], // Wisła: red, white, navy-blue stripe
  blue: [0x0340a8, 0x267dff, 0xf4f5f7, 0x0a2a6e],
  gk: [0xff2e93, 0xd4ff28, 0xffffff, 0xff7ec4], // Pink Wisła GK gloves + neon-lime flash
  gold: [0xffd400, 0xffe45c, 0xfff6dc, 0xffb000, 0xffffff], // ZŁOTY WOLEJ sparks
  cone: [0xf06a1a, 0xf06a1a, 0xff8c3a, 0xf2f3f2], // SLALOM NA OŚRODKU: the training cones (trainingTargets.js)
  dummy: [0xf2cd37, 0xf2cd37, 0xffe27a, 0x2b2d31], // ...and the yellow brick mannequin on its dark base
};

const KINDS = [
  { w: 0.2, h: 0.24, d: 0.2, studs: 1 }, // 1×1 brick
  { w: 0.4, h: 0.24, d: 0.2, studs: 2 }, // 1×2 brick
  { w: 0.4, h: 0.08, d: 0.2, studs: 2 }, // 1×2 plate
];

function makeBrickGeometry({ w, h, d, studs }) {
  const parts = [];
  const body = new THREE.BoxGeometry(w, h, d);
  parts.push(body);
  const studR = 0.06;
  const studH = 0.05;
  for (let i = 0; i < studs; i++) {
    const stud = new THREE.CylinderGeometry(studR, studR, studH, 10, 1, false);
    const x = studs === 1 ? 0 : (i - 0.5) * (w / 2);
    stud.translate(x, h / 2 + studH / 2, 0);
    parts.push(stud);
  }
  // mergeGeometries needs matching index state + attributes
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function createRingTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,0)');
  g.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.55)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFlashTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,250,225,0.6)');
  g.addColorStop(1.0, 'rgba(255,240,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const RING_POOL = 5;
const POP_POOL = 3;
const CALL_POOL = 3;
const CALL_SEC = 1.25;
const CALL_Y = 2.85; // over his head
const MAX_SLIDERS = 16;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export class BrickBurst {
  /**
   * @param {{ container?: HTMLElement, getQuality?: () => string }} [opts]
   */
  constructor({ container = null, getQuality = null } = {}) {
    this.getQuality = getQuality;
    this.group = new THREE.Group();
    this.group.name = 'BrickBurstFx';

    // --- bricks ---------------------------------------------------------------
    const N = BRICK_FX.MAX_BRICKS;
    this.n = N;
    this.px = new Float32Array(N);
    this.py = new Float32Array(N);
    this.pz = new Float32Array(N);
    this.vx = new Float32Array(N);
    this.vy = new Float32Array(N);
    this.vz = new Float32Array(N);
    this.rx = new Float32Array(N);
    this.ry = new Float32Array(N);
    this.rz = new Float32Array(N);
    this.wx = new Float32Array(N);
    this.wy = new Float32Array(N);
    this.wz = new Float32Array(N);
    this.life = new Float32Array(N);
    this.scale = new Float32Array(N);
    this.active = new Uint8Array(N);
    this.kindOf = new Uint8Array(N);
    this.slotOf = new Uint16Array(N);
    this.liveCount = 0;

    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.0 });
    // Night stadium: a touch of self-illumination from the instance colour keeps bricks readable
    this.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance += vColor.rgb * 0.22;\n#endif'
      );
    };

    this.meshes = [];
    this.kindStart = [];
    this.kindSize = [];
    this.kindCursor = [];
    this.halfH = [];
    let start = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    KINDS.forEach((k, ki) => {
      const size = ki === KINDS.length - 1 ? N - start : Math.round(N * BRICK_FX.POOL_SPLIT[ki]);
      const mesh = new THREE.InstancedMesh(makeBrickGeometry(k), this.material, size);
      mesh.name = `BrickBurst_${ki}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      for (let s = 0; s < size; s++) {
        mesh.setMatrixAt(s, zero);
        mesh.setColorAt(s, white);
        this.kindOf[start + s] = ki;
        this.slotOf[start + s] = s;
      }
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      this.meshes.push(mesh);
      this.kindStart.push(start);
      this.kindSize.push(size);
      this.kindCursor.push(0);
      this.halfH.push(k.h / 2);
      start += size;
    });
    this._kindDirty = new Uint8Array(KINDS.length);
    this._colorDirty = new Uint8Array(KINDS.length);

    // --- shockwave rings + flash decals on the grass ---------------------------
    this.ringTex = createRingTexture();
    this.flashTex = createFlashTexture();
    this.ringGeo = new THREE.PlaneGeometry(1, 1);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < RING_POOL; i++) {
      const mk = (map) => {
        const m = new THREE.Mesh(
          this.ringGeo,
          new THREE.MeshBasicMaterial({
            map,
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
            toneMapped: false,
          })
        );
        m.visible = false;
        m.renderOrder = 3;
        m.frustumCulled = false;
        this.group.add(m);
        return m;
      };
      this.rings.push({ ring: mk(this.ringTex), flash: mk(this.flashTex), t: 0, dur: 1, radius: 1, active: false });
    }
    this._ringCursor = 0;

    // --- slide tracking (per player id, preallocated) --------------------------
    this._sliders = Array.from({ length: MAX_SLIDERS }, () => ({ id: null, prevT: 0, acc: 0, won: false, x: 0, z: 0, dx: 0, dz: 1, team: null }));
    this._lastState = null;

    // --- HUD-style pop text ----------------------------------------------------
    this.popLayer = null;
    this.pops = [];
    if (container && typeof document !== 'undefined') {
      const layer = document.createElement('div');
      layer.className = 'bfx-layer';
      layer.setAttribute('aria-hidden', 'true');
      container.appendChild(layer);
      this.popLayer = layer;
      for (let i = 0; i < POP_POOL; i++) {
        const el = document.createElement('div');
        el.className = 'bfx-pop';
        const inner = document.createElement('span');
        inner.className = 'bfx-pop-word';
        el.appendChild(inner);
        layer.appendChild(el);
        this.pops.push({ el, inner, active: false, t: 0, x: 0, y: 0, z: 0 });
      }
      // GŁOS Z BOISKA (game/fieldCalls.js): a small speech bubble over the one who shouts, following him
      this.calls = [];
      for (let i = 0; i < CALL_POOL; i++) {
        const el = document.createElement('div');
        el.className = 'bfx-call';
        const inner = document.createElement('span');
        inner.className = 'bfx-call-word';
        el.appendChild(inner);
        layer.appendChild(el);
        this.calls.push({ el, inner, active: false, t: 0, id: null, x: 0, z: 0 });
      }
    }
    this._callCursor = 0;
    this._popCursor = 0;
    this._proj = new THREE.Vector3();

    // scratch
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  // ===========================================================================
  // Spawning
  // ===========================================================================
  _qualityMult() {
    const q = typeof this.getQuality === 'function' ? this.getQuality() : 'high';
    return q === 'low' || q === 'lite' || q === 'off' ? BRICK_FX.LOW_QUALITY_MULT : 1;
  }

  _alloc(kind) {
    const start = this.kindStart[kind];
    const size = this.kindSize[kind];
    let c = this.kindCursor[kind];
    // first free slot from the cursor; else recycle the slot at the cursor (oldest-ish)
    for (let n = 0; n < size; n++) {
      const i = start + ((c + n) % size);
      if (!this.active[i]) {
        this.kindCursor[kind] = (c + n + 1) % size;
        return i;
      }
    }
    const i = start + c;
    this.kindCursor[kind] = (c + 1) % size;
    return i;
  }

  /** One brick: position, velocity, colour, size multiplier, life (s), mesh kind. */
  _spawn(x, y, z, vx, vy, vz, hex, scale, life, kind) {
    const i = this._alloc(kind);
    if (!this.active[i]) this.liveCount++;
    this.active[i] = 1;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.rx[i] = Math.random() * 6.28;
    this.ry[i] = Math.random() * 6.28;
    this.rz[i] = Math.random() * 6.28;
    this.wx[i] = rand(-16, 16);
    this.wy[i] = rand(-12, 12);
    this.wz[i] = rand(-16, 16);
    this.life[i] = life;
    this.scale[i] = scale;
    this.meshes[kind].setColorAt(this.slotOf[i], this._c.setHex(hex));
    this._colorDirty[kind] = 1;
  }

  _randKind(plateBias = 0) {
    const r = Math.random();
    if (r < 0.42 - plateBias * 0.2) return 0;
    if (r < 0.72 - plateBias * 0.3) return 1;
    return 2;
  }

  /**
   * Radial burst. dir (dx,dz) biases the throw; fwd = how much of it goes along dir (0 = all round).
   */
  /** The ground's colour now: 'grass' | 'snow' | 'snowy' | 'frost' (TURF_PALETTES). */
  setTurf(kind) {
    PALETTE.turf = TURF_PALETTES[kind] || TURF_PALETTES.grass;
    this.turf = TURF_PALETTES[kind] ? kind : 'grass';
  }

  _burst({ x, z, y = 0.25, dx = 0, dz = 0, fwd = 0.5, count, speed = [4, 10], up = [5, 11], palette, scale = [0.8, 1.35], life = [1.1, 1.8], carry = null }) {
    const n = Math.max(1, Math.round(count * this._qualityMult()));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(speed[0], speed[1]);
      let vx = Math.cos(a) * s * (1 - fwd) + dx * s * fwd * rand(0.6, 1.3);
      let vz = Math.sin(a) * s * (1 - fwd) + dz * s * fwd * rand(0.6, 1.3);
      if (carry) {
        vx += carry.x * 0.3;
        vz += carry.z * 0.3;
      }
      this._spawn(
        x + rand(-0.3, 0.3),
        y + rand(0, 0.35),
        z + rand(-0.3, 0.3),
        vx,
        rand(up[0], up[1]),
        vz,
        pick(palette[(Math.random() * palette.length) | 0]),
        rand(scale[0], scale[1]),
        rand(life[0], life[1]),
        this._randKind()
      );
    }
  }

  bootChips(x, z, dx, dz, snow, heavy) {
    this._burst({
      x, z, dx, dz, y: 0.02, fwd: 0.68, count: heavy ? 11 : 3,
      speed: [1.1, 3.8], up: [0.7, heavy ? 3.6 : 1.9],
      palette: [snow ? TURF_PALETTES.snow : [0x553826, 0x7d5639, 0x986944]],
      scale: [0.26, 0.52], life: [0.24, 0.47],
    });
  }

  /** A heavy landing (the dragon, game/smoczyca.js): turf studs flung out all round and two shockwave rings. */
  slam(x, z, k = 1) {
    this._burst({
      x,
      z,
      y: 0.2,
      count: Math.round(110 * k),
      fwd: 0,
      speed: [6, 17],
      up: [7, 17],
      palette: [PALETTE.turf, PALETTE.turf, PALETTE.turf, PALETTE.line],
      scale: [1.0, 1.9],
      life: [1.4, 2.4],
    });
    this._ring(x, z, 10 * k, 0x2a8f45, 1);
    this._ring(x, z, 17 * k, 0xfff6dc, 0);
  }

  /**
   * A boot digs into the turf: a hard cut, a sudden stop or the first step of a run (playerMesh plantFx).
   * A few small turf studs fly the way he was going (dx, dz: unit vector), k 0..1 = how hard.
   */
  footPlant(x, z, dx, dz, k = 1) {
    const n = BRICK_FX.PLANT_COUNT_MIN + (BRICK_FX.PLANT_COUNT_MAX - BRICK_FX.PLANT_COUNT_MIN) * Math.max(0, Math.min(1, k));
    this._burst({
      x: x + dx * 0.35,
      z: z + dz * 0.35,
      y: 0.06,
      dx,
      dz,
      fwd: 0.7,
      count: n,
      speed: [1.6 + 1.6 * k, 3.2 + 3.4 * k],
      up: [1.8 + 1.2 * k, 3.4 + 2.6 * k],
      palette: [PALETTE.turf],
      scale: [0.42, 0.72],
      life: [0.4, 0.75],
    });
  }

  /**
   * PRAWIE GOL (game/nearMiss.js): white brick chips burst off the woodwork where the ball struck it (pos =
   * the contact point on the post / bar, n = out toward the ball), or off the line clearance. k 0..1 =
   * how hard. Fewer on weak devices (perfTier.js) and lower post FX quality.
   */
  nearMissChips(kind, pos, { k = 1, n = null } = {}) {
    if (!pos) return;
    const tier = SOFTWARE_GPU ? BRICK_FX.CHIP_TIER_SOFTWARE : LOW_END ? BRICK_FX.CHIP_TIER_LOW : 1;
    const line = kind === 'line';
    const count = (line ? BRICK_FX.LINE_CHIP_COUNT : BRICK_FX.CHIP_COUNT_MIN + (BRICK_FX.CHIP_COUNT - BRICK_FX.CHIP_COUNT_MIN) * k) * tier;
    // the spray goes out of the frame toward the field (x back from the goal line) and along the normal
    const inX = (pos.x ?? 0) >= 0 ? -1 : 1;
    let dx = n ? n.x : inX;
    let dz = n ? n.z : 0;
    const l = Math.hypot(dx, dz);
    if (l < 0.2) {
      dx = inX;
      dz = 0;
    } else {
      dx /= l;
      dz /= l;
    }
    const y = Math.max(0.1, (pos.y ?? 1) - 0.2);
    this._burst({
      x: pos.x ?? 0,
      z: pos.z ?? 0,
      y,
      dx,
      dz,
      fwd: line ? 0.35 : 0.55,
      count,
      speed: line ? [3, 7] : [3.5 + 2 * k, 8 + 4 * k],
      up: kind === 'bar' ? [1, 5.5] : line ? [4, 8] : [2.5, 7.5],
      palette: line ? [PALETTE.wood, PALETTE.turf, PALETTE.line] : [PALETTE.wood],
      scale: [0.42, 0.8],
      life: [0.75, 1.3],
    });
  }

  /**
   * ZŁOTY WOLEJ (game/goldenVolley.js): a cone of gold sparks off the boot along the strike (dx, dz: the
   * ball's new direction) and a gold flash ring on the grass under it. Fewer on weak devices (perfTier.js)
   * and at lower post FX quality, like the near-miss chips.
   */
  volleySparks(pos, dx = 1, dz = 0) {
    if (!pos) return;
    const tier = SOFTWARE_GPU ? BRICK_FX.CHIP_TIER_SOFTWARE : LOW_END ? BRICK_FX.CHIP_TIER_LOW : 1;
    const l = Math.hypot(dx, dz);
    const ux = l > 0.2 ? dx / l : 1;
    const uz = l > 0.2 ? dz / l : 0;
    this._burst({
      x: pos.x ?? 0,
      z: pos.z ?? 0,
      y: Math.max(0.15, (pos.y ?? 0.9) - 0.25),
      dx: ux,
      dz: uz,
      fwd: 0.72,
      count: BRICK_FX.VOLLEY_SPARK_COUNT * tier,
      speed: [6, 13],
      up: [1.5, 6.5],
      palette: [PALETTE.gold],
      scale: [0.28, 0.55],
      life: [0.35, 0.7],
    });
    this._ring(pos.x ?? 0, pos.z ?? 0, BRICK_FX.VOLLEY_RING_RADIUS, 0xffd400, 1.1);
  }

  /**
   * TRENING (game/trainingMode.js): a brick target in the goal mouth struck: its bricks fly back out of the net
   * (dirX = towards the pitch), a ring on the grass in front of the goal and the points over it.
   */
  targetBurst(pos, { dirX = -1, text = '', team = 'red', gold = false, palette = null } = {}) {
    // palette 'wood': white bricks off the painted bar (TRENING, Król Poprzeczki)
    const wood = palette === 'wood';
    if (!pos) return;
    const tier = SOFTWARE_GPU ? BRICK_FX.CHIP_TIER_SOFTWARE : LOW_END ? BRICK_FX.CHIP_TIER_LOW : 1;
    this._burst({
      x: pos.x ?? 0,
      z: pos.z ?? 0,
      y: Math.max(0.2, (pos.y ?? 1) - 0.2),
      dx: dirX,
      dz: 0,
      fwd: 0.6,
      count: (gold ? 30 : 22) * tier,
      speed: [3, 8],
      up: [2.5, 7],
      palette: wood ? [PALETTE.wood, PALETTE.wood, PALETTE.gold] : gold ? [PALETTE.gold, PALETTE.red] : [PALETTE.red, PALETTE.wood],
      scale: [0.75, 1.25],
      life: [0.9, 1.6],
    });
    this._ring((pos.x ?? 0) + dirX * 0.6, pos.z ?? 0, 1.6, wood ? 0xf4f5f7 : gold ? 0xffd400 : 0xd9102e, 0.9);
    if (text) this._pop(text, pos.x ?? 0, (pos.y ?? 1) + 0.9, pos.z ?? 0, team);
  }

  /**
   * SLALOM NA OŚRODKU (game/trainingMode.js): a cone knocked over scatters its orange-and-white bricks along
   * the knock (dirX, dirZ); dummy = the yellow mannequin before the box (more bricks, higher).
   */
  coneBurst(pos, { dirX = 0, dirZ = 0, dummy = false } = {}) {
    if (!pos) return;
    const tier = SOFTWARE_GPU ? BRICK_FX.CHIP_TIER_SOFTWARE : LOW_END ? BRICK_FX.CHIP_TIER_LOW : 1;
    const l = Math.hypot(dirX, dirZ);
    this._burst({
      x: pos.x ?? 0,
      z: pos.z ?? 0,
      y: dummy ? 0.7 : 0.15,
      dx: l > 1e-3 ? dirX / l : 0,
      dz: l > 1e-3 ? dirZ / l : 0,
      fwd: l > 1e-3 ? 0.55 : 0,
      count: (dummy ? 22 : 12) * tier,
      speed: dummy ? [2.5, 6.5] : [2, 5.5],
      up: dummy ? [3, 7] : [2.5, 5.5],
      palette: [dummy ? PALETTE.dummy : PALETTE.cone],
      scale: dummy ? [0.8, 1.3] : [0.65, 1.05],
      life: [0.9, 1.5],
    });
    this._ring(pos.x ?? 0, pos.z ?? 0, dummy ? 1.5 : 0.9, dummy ? 0xf2cd37 : 0xf06a1a, 0.5);
  }

  _ring(x, z, radius, hex, flash = 1) {
    const r = this.rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % RING_POOL;
    r.active = true;
    r.t = 0;
    r.dur = BRICK_FX.RING_SEC;
    r.radius = radius;
    r.flashK = flash;
    r.ring.position.set(x, 0.035, z);
    r.flash.position.set(x, 0.03, z);
    r.ring.material.color.setHex(hex);
    r.flash.material.color.setHex(0xfff6dc);
    r.ring.visible = true;
    r.flash.visible = flash > 0;
  }

  _pop(text, x, y, z, team) {
    if (!this.pops.length) return;
    const p = this.pops[this._popCursor];
    this._popCursor = (this._popCursor + 1) % POP_POOL;
    p.active = true;
    p.t = 0;
    p.x = x;
    p.y = y;
    p.z = z;
    p.inner.textContent = text;
    p.el.classList.toggle('is-blue', team === 'blue');
    p.el.classList.toggle('is-gk', team === 'gk');
    p.el.classList.remove('is-on');
    void p.el.offsetWidth; // restart the CSS animation
    p.el.classList.add('is-on');
  }

  /** GŁOS Z BOISKA: 'PLECY!' / 'CZAS!' / 'MOJA!' in a bubble over player `playerId` (team: 'red' / 'blue' / 'gk'). */
  call(text, playerId, team) {
    if (!this.calls?.length) return;
    // he shouts again: his bubble restarts instead of a second one
    let c = this.calls.find((q) => q.active && q.id === playerId);
    if (!c) {
      c = this.calls[this._callCursor];
      this._callCursor = (this._callCursor + 1) % CALL_POOL;
    }
    const p = this._player(playerId);
    c.active = true;
    c.t = 0;
    c.id = playerId;
    c.x = p?.pos.x ?? 0;
    c.z = p?.pos.z ?? 0;
    c.inner.textContent = t(text);
    c.el.classList.toggle('is-blue', team === 'blue');
    c.el.classList.toggle('is-gk', team === 'gk');
    c.el.classList.remove('is-on');
    void c.el.offsetWidth; // restart the CSS animation
    c.el.classList.add('is-on');
  }

  _player(id) {
    const ps = this._lastState?.players;
    if (!ps || id == null) return null;
    for (let i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }

  _slider(id, create) {
    let free = null;
    for (const s of this._sliders) {
      if (s.id === id) return s;
      if (!free && s.id === null) free = s;
    }
    if (!create || !free) return null;
    free.id = id;
    free.prevT = 0;
    free.acc = 0;
    free.won = false;
    return free;
  }

  // ===========================================================================
  // Engine events
  // ===========================================================================
  handleEvent(evt) {
    if (!evt || !evt.type) return 0;
    const type = evt.type;
    if (type === 'shot' && evt.panenka) {
      // PANENKA (game/setPieces.js): the chip down the middle off the spot
      const pos = evt.pos;
      if (pos) this._pop(t('Panenka!'), pos.x, 3.2, pos.z, evt.team);
      return 0;
    }
    if (type === 'slip') {
      // POŚLIZG (game/slips.js): snow flies off his boots (white plates), on a wet pitch a few turf chips; the pop
      const pos = evt.pos;
      if (!pos) return 0;
      const dx = evt.dir?.x || 0;
      const dz = evt.dir?.z || 0;
      const snow = evt.surface === 'snow' || evt.surface === 'frost'; // (MROŹNA MURAWA: the hoarfrost flies off the hard turf)
      this._burst({
        x: pos.x + dx * 0.4,
        z: pos.z + dz * 0.4,
        y: 0.08,
        dx,
        dz,
        fwd: 0.75,
        count: snow ? 22 : 7,
        speed: [2, 5.5],
        up: [2.4, 5.6],
        palette: snow ? [PALETTE.line, PALETTE.wood] : [PALETTE.turf],
        scale: [0.45, 0.8],
        life: [0.5, 1.0],
      });
      this._pop(t('Poślizg!'), pos.x, 3.2, pos.z, evt.team);
      return 0;
    }
    if (type === 'ball_snow') {
      // ZIMOWA MURAWA (game/winterPitch.js): the ball digs into the snow and stops dead, snow flies up ahead of it
      const pos = evt.pos;
      if (!pos) return 0;
      const dx = evt.dir?.x || 0;
      const dz = evt.dir?.z || 0;
      const k = Math.min(1, (evt.speed || 6) / 10);
      this._burst({
        x: pos.x + dx * 0.25,
        z: pos.z + dz * 0.25,
        y: 0.12,
        dx,
        dz,
        fwd: 0.85,
        count: Math.round(12 + 14 * k),
        speed: [1.4, 3.6 + 2 * k],
        up: [2.2, 4.4 + 1.6 * k],
        palette: [PALETTE.line],
        scale: [0.4, 0.75],
        life: [0.45, 0.9],
      });
      this._pop(t('W śniegu!'), pos.x, 2.6, pos.z, null);
      return 0;
    }
    if (type === 'tackle' && !evt.success) {
      // slide / poke lunge starts: explosive turf wake for slides, crisp boot puff for standing pokes
      const p = this._player(evt.playerId);
      const pos = evt.pos || p?.pos;
      if (!pos) return 0;
      const yaw = p?.yaw ?? 0;
      const dx = Math.sin(yaw);
      const dz = Math.cos(yaw);
      const isSlide = evt.slide !== false && evt.tackleKind !== 'poke';
      if (isSlide) {
        const s = this._slider(evt.playerId, true);
        if (s) s.won = false;
      }
      this._burst({
        x: pos.x + dx * 0.5,
        z: pos.z + dz * 0.5,
        y: 0.1,
        dx,
        dz,
        fwd: isSlide ? 0.6 : 0.35,
        count: isSlide ? BRICK_FX.SLIDE_START_COUNT : BRICK_FX.POKE_START_COUNT,
        speed: isSlide ? [3, 7] : [2, 4.5],
        up: isSlide ? [3.2, 7.2] : [2.2, 5.0],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line],
        scale: [0.6, 0.98],
        life: [0.6, 1.05],
      });
      return 0;
    }

    if (type === 'tackle' && evt.success) {
      const p = this._player(evt.playerId);
      const loser = this._player(evt.fromId);
      const pos = evt.pos || p?.pos;
      if (!pos) return 0;
      const s = this._slider(evt.playerId, false);
      if (s) s.won = true;
      let dx = p?.vel?.x ?? 0;
      let dz = p?.vel?.z ?? 0;
      const l = Math.hypot(dx, dz);
      if (l > 0.5) {
        dx /= l;
        dz /= l;
      } else {
        dx = Math.sin(p?.yaw ?? 0);
        dz = Math.cos(p?.yaw ?? 0);
      }
      const team = evt.team === 'blue' ? 'blue' : 'red';
      const other = team === 'red' ? 'blue' : 'red';
      const slide = Boolean(evt.slide);
      this._burst({
        x: pos.x,
        z: pos.z,
        y: 0.32,
        dx,
        dz,
        fwd: slide ? 0.52 : 0.38,
        count: BRICK_FX.TACKLE_COUNT + (slide ? BRICK_FX.TACKLE_SLIDE_BONUS : 0),
        speed: slide ? [4.8, 12.8] : [3.8, 10.2],
        up: slide ? [6.2, 13.5] : [5.2, 11.2],
        // the carrier's kit gets knocked off, plus turf and a bit of the winner
        palette: [PALETTE[loser?.team || other], PALETTE[loser?.team || other], PALETTE.turf, PALETTE[team], PALETTE.line],
        carry: p?.vel || null,
      });
      this._ring(
        pos.x,
        pos.z,
        slide ? BRICK_FX.RING_RADIUS_SLIDE : BRICK_FX.RING_RADIUS_TACKLE,
        team === 'red' ? (slide ? 0xff4664 : 0xff7488) : 0x8ab8ff,
        slide ? 1.25 : 0.95
      );
      if (team === 'red') this._pop(slide ? t('Wślizg!') : t('Odbiór!'), pos.x, 3.5, pos.z, team);
      return slide ? 1 : 0.8;
    }

    if (type === 'interception') {
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      const p = this._player(evt.playerId);
      const sl = this._slider(evt.playerId, false);
      if (sl) sl.won = true;
      // bricks fly on along the intercepted ball's path
      let dx = evt.ballVel?.x ?? 0;
      let dz = evt.ballVel?.z ?? 0;
      const l = Math.hypot(dx, dz);
      if (l > 0.5) {
        dx /= l;
        dz /= l;
      }
      const team = evt.team === 'blue' ? 'blue' : 'red';
      const other = team === 'red' ? 'blue' : 'red';
      const sliding = Boolean(evt.sliding || (p?.tackleTimer > 0 && p?.tackleKind === 'slide'));
      this._burst({
        x: pos.x,
        z: pos.z,
        y: Math.max(0.3, Math.min(1.6, pos.y ?? 0.3)),
        dx,
        dz,
        fwd: l > 0.5 ? 0.45 : 0,
        count: BRICK_FX.INTERCEPT_COUNT + (sliding ? BRICK_FX.TACKLE_SLIDE_BONUS : 0),
        speed: sliding ? [4.5, 11.5] : [3.8, 9.8],
        up: sliding ? [5.5, 12.2] : [4.6, 10.5],
        palette: [PALETTE[team], PALETTE[team], PALETTE[other], PALETTE.turf, PALETTE.line],
        carry: p?.vel || null,
      });
      this._ring(
        pos.x,
        pos.z,
        sliding ? BRICK_FX.RING_RADIUS_SLIDE * 0.92 : BRICK_FX.RING_RADIUS_INTERCEPT,
        team === 'red' ? 0xff6b82 : 0x8ab8ff,
        sliding ? 1.05 : 0.78
      );
      if (team === 'red') this._pop(sliding ? t('Wślizg!') : t('Przechwyt!'), pos.x, 3.45, pos.z, team);
      return sliding ? 0.9 : 0.7;
    }

    if (type === 'kick' && evt.block) {
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      const team = evt.team === 'blue' ? 'blue' : 'red';
      this._burst({
        x: pos.x,
        z: pos.z,
        y: Math.max(0.5, pos.y ?? 0.8),
        count: BRICK_FX.BLOCK_COUNT,
        speed: [4, 10],
        up: [5, 11],
        palette: [PALETTE[team], PALETTE.line, PALETTE.turf],
      });
      this._ring(pos.x, pos.z, 3.8, team === 'red' ? 0xff7488 : 0x8ab8ff, 0.85);
      if (team === 'red') this._pop(t('Blok!'), pos.x, 3.4, pos.z, team);
      return 0.65;
    }

    if (type === 'shot' && (evt.power ?? 0) >= 0.72) {
      // Crisp boot turf kick-up on heavy thunderbolt strikes
      const p = this._player(evt.playerId);
      const pos = evt.pos || p?.pos;
      if (!pos) return 0;
      const yaw = p?.yaw ?? 0;
      this._burst({
        x: pos.x + Math.sin(yaw) * 0.45,
        z: pos.z + Math.cos(yaw) * 0.45,
        y: 0.1,
        dx: Math.sin(yaw),
        dz: Math.cos(yaw),
        fwd: 0.5,
        count: evt.power >= 0.88 ? 10 : 6,
        speed: [2.5, 6.2],
        up: [3, 6.8],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line],
        scale: [0.55, 0.85],
        life: [0.55, 0.9],
      });
      return 0;
    }

    if (type === 'gk_dive') {
      // Goalkeeper explosive push-off turf kick-up
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      const dir = Math.sign(evt.dir || 1);
      this._burst({
        x: pos.x,
        z: pos.z - dir * 0.35,
        y: 0.1,
        dx: 0,
        dz: -dir,
        fwd: 0.55,
        count: evt.high ? 11 : 8,
        speed: [2.5, 6.0],
        up: [2.8, 6.4],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line],
        scale: [0.58, 0.9],
        life: [0.55, 0.9],
      });
      return 0;
    }

    if (type === 'gk_land') {
      // Goalkeeper dramatic grass skid splash on dive landing!
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      const dir = Math.sign(evt.dir || 1);
      this._burst({
        x: pos.x,
        z: pos.z + dir * 0.45,
        y: 0.1,
        dx: 0,
        dz: dir,
        fwd: 0.5,
        count: 13,
        speed: [2.4, 6.5],
        up: [3.0, 7.0],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line, PALETTE.gk],
        scale: [0.6, 0.95],
        life: [0.6, 1.0],
      });
      return 0.2;
    }

    if (type === 'save') {
      // Goalkeeper save glove burst, neon shockwave ring & pop!
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      const spec = Boolean(evt.spectacular);
      const diving = Boolean(evt.diving || spec || evt.kind === 'smother');
      const team = evt.team === 'blue' ? 'blue' : 'red';
      this._burst({
        x: pos.x,
        z: pos.z,
        y: Math.max(0.45, pos.y ?? 1.2),
        count: spec ? BRICK_FX.SAVE_SPEC_COUNT : diving ? BRICK_FX.SAVE_COUNT : 12,
        speed: spec ? [5.0, 13.5] : [3.5, 9.5],
        up: spec ? [5.5, 13.0] : [4.0, 9.0],
        palette: [PALETTE.gk, PALETTE.gk, PALETTE.line, PALETTE[team]],
        scale: spec ? [0.75, 1.15] : [0.6, 0.95],
        life: [0.7, 1.25],
      });
      if (diving || spec) {
        this._ring(pos.x, pos.z, spec ? BRICK_FX.RING_RADIUS_SAVE : 3.5, spec ? 0xff4fa8 : 0xd4ff28, spec ? 1.2 : 0.8);
      }
      if (spec) {
        this._pop(t('Co za parada!'), pos.x, Math.max(3.5, (pos.y ?? 1.4) + 1.9), pos.z, 'gk');
      } else if (diving) {
        this._pop(evt.kind === 'smother' ? t('Pewny chwyt!') : t('Parada!'), pos.x, Math.max(3.3, (pos.y ?? 1.2) + 1.8), pos.z, 'gk');
      }
      return spec ? 0.95 : diving ? 0.55 : 0.2;
    }

    // (PRZYWILEJ KORZYŚCI, game/fouls.js: 'advantage' = the contact, play goes on; a foul brought back after it
    // is only the whistle: the contact had its bricks)
    if ((type === 'foul' && !evt.advantageBack) || type === 'advantage') {
      const adv = type === 'advantage';
      const victim = this._player(evt.victimId);
      const fouler = this._player(evt.playerId);
      const pos = victim?.pos || evt.pos || fouler?.pos;
      if (!pos) return 0;
      const foulerTeam = evt.team === 'blue' ? 'blue' : 'red';
      const victimTeam = evt.victimTeam === 'blue' ? 'blue' : 'red';
      const isRed = evt.booking === 'red';
      const isYellow = evt.booking === 'yellow';
      const isHard = Boolean(isRed || isYellow || evt.slide || evt.fromBehind || evt.restart === 'penalty');
      const count = BRICK_FX.FOUL_COUNT + (isHard ? BRICK_FX.FOUL_HARD_BONUS : 0) + (isRed ? 14 : 0);

      // Directional splash pushing bricks outward from the fouler through the victim
      let dx = 0;
      let dz = 0;
      if (victim?.pos && fouler?.pos) {
        dx = victim.pos.x - fouler.pos.x;
        dz = victim.pos.z - fouler.pos.z;
        const l = Math.hypot(dx, dz);
        if (l > 0.05) {
          dx /= l;
          dz /= l;
        } else {
          dx = 0;
          dz = 0;
        }
      }

      // Main torso/kit LEGO brick explosion
      this._burst({
        x: pos.x,
        z: pos.z,
        y: 0.72,
        dx,
        dz,
        fwd: 0.35,
        count,
        speed: isHard ? [4.6, 12.8] : [3.8, 10.6],
        up: isHard ? [6.2, 14.2] : [5.2, 12.0],
        palette: [PALETTE[victimTeam], PALETTE[victimTeam], PALETTE[foulerTeam], PALETTE.line, PALETTE.turf],
        scale: [0.78, 1.24],
        life: [1.05, 1.85],
        carry: victim?.vel || fouler?.vel || null,
      });

      // Low turf splash from the collision / cleats ripping up grass studs
      this._burst({
        x: pos.x,
        z: pos.z,
        y: 0.14,
        dx,
        dz,
        fwd: 0.45,
        count: isHard ? 22 : 14,
        speed: [3.0, 8.2],
        up: [3.4, 8.4],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line],
        scale: [0.6, 1.0],
        life: [0.75, 1.35],
      });

      const ringColor = isRed ? 0xff1e38 : isYellow ? 0xffb81c : 0xff5a2a;
      this._ring(pos.x, pos.z, BRICK_FX.RING_RADIUS_FOUL + (isHard ? 0.9 : 0), ringColor, isHard ? 1.35 : 1.05);
      this._ring(pos.x, pos.z, 3.2, 0xffffff, 0.9);

      const label = adv
        ? t('Korzyść!')
        : evt.restart === 'penalty'
          ? t('Karny!')
          : isRed
            ? showsCards(currentEra()) ? t('Czerwona!') : t('Wykluczony!')
            : isYellow
              ? showsCards(currentEra()) ? t('Żółta kartka!') : t('Upomnienie!')
              : evt.slide && evt.fromBehind
                ? t('Brutalny faul!')
                : t('Faul!');
      this._pop(label, pos.x, 3.65, pos.z, victimTeam);
      return isHard ? 1.0 : 0.85;
    }

    if (type === 'tackle_fail') {
      const pos = evt.pos || this._player(evt.playerId)?.pos;
      if (!pos) return 0;
      this._burst({
        x: pos.x,
        z: pos.z,
        y: 0.2,
        count: BRICK_FX.FAIL_COUNT,
        speed: [2.5, 6],
        up: [3.5, 7],
        palette: [PALETTE.turf, PALETTE.turf, PALETTE.line, PALETTE[evt.team === 'blue' ? 'blue' : 'red']],
        scale: [0.65, 1.0],
        life: [0.7, 1.2],
      });
      return 0.15;
    }
    return 0;
  }

  // ===========================================================================
  // Per frame
  // ===========================================================================
  _updateSlides(matchState, step) {
    const players = matchState?.players;
    // forget players that are no longer sliding (after a skid-stop puff for missed slides)
    for (const s of this._sliders) {
      if (s.id === null) continue;
      let p = null;
      if (players) for (let i = 0; i < players.length; i++) if (players[i].id === s.id) p = players[i];
      const t = p?.tackleTimer || 0;
      if (t <= 0) {
        if (s.prevT > 0 && !s.won && p) {
          this._burst({
            x: p.pos.x + s.dx * 0.6,
            z: p.pos.z + s.dz * 0.6,
            y: 0.08,
            dx: s.dx,
            dz: s.dz,
            fwd: 0.7,
            count: BRICK_FX.SKID_STOP_COUNT,
            speed: [1.5, 4],
            up: [2, 4.5],
            palette: [PALETTE.turf, PALETTE.turf, PALETTE.line],
            scale: [0.55, 0.85],
            life: [0.5, 0.85],
          });
        }
        s.id = null;
        continue;
      }
      s.prevT = t;
    }
    if (!players || step <= 0) return;

    // turf spray along the slide path (sweeping slides only — standing pokes get a crisp boot kick-up)
    const mult = this._qualityMult();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!(p.tackleTimer > 0.02) || p.isGK || p.tackleKind === 'poke') continue;
      const vx = p.vel?.x || 0;
      const vz = p.vel?.z || 0;
      const sp = Math.hypot(vx, vz);
      const s = this._slider(p.id, true);
      if (!s) continue;
      if (s.prevT <= 0) s.prevT = p.tackleTimer;
      if (sp < BRICK_FX.SPRAY_MIN_SPEED) continue;
      const dx = vx / sp;
      const dz = vz / sp;
      s.dx = dx;
      s.dz = dz;
      s.acc += step * BRICK_FX.SPRAY_RATE * mult * Math.min(1, sp / 13);
      while (s.acc >= 1) {
        s.acc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        const lat = rand(1.2, 3.8) * side;
        const fwd = rand(0.25, 0.6);
        this._spawn(
          p.pos.x + dx * 0.75 + rand(-0.2, 0.2),
          0.08,
          p.pos.z + dz * 0.75 + rand(-0.2, 0.2),
          vx * fwd - dz * lat,
          rand(2.5, 6),
          vz * fwd + dx * lat,
          Math.random() < 0.12 ? PALETTE.line[0] : pick(PALETTE.turf),
          rand(0.62, 1.0),
          rand(0.55, 0.95),
          Math.random() < 0.4 ? 2 : this._randKind(1)
        );
      }
    }
  }

  update(matchState, step, camera, realStep = step) {
    if (matchState) this._lastState = matchState;
    this._updateSlides(matchState, step);

    const G = BRICK_FX.GRAVITY;
    const shrink = BRICK_FX.SHRINK_SEC;
    const dirty = this._kindDirty;
    dirty.fill(0);
    if (this.liveCount > 0 && step > 0) {
      const m = this._m;
      const q = this._q;
      const e = this._e;
      const pv = this._p;
      const sv = this._s;
      for (let i = 0; i < this.n; i++) {
        if (!this.active[i]) continue;
        const kind = this.kindOf[i];
        const mesh = this.meshes[kind];
        this.life[i] -= step;
        dirty[kind] = 1;
        if (this.life[i] <= 0) {
          this.active[i] = 0;
          this.liveCount--;
          m.makeScale(0, 0, 0);
          mesh.setMatrixAt(this.slotOf[i], m);
          continue;
        }
        const sc = this.scale[i] * Math.min(1, this.life[i] / shrink);
        const floor = this.halfH[kind] * sc;
        this.vy[i] -= G * step;
        this.px[i] += this.vx[i] * step;
        this.py[i] += this.vy[i] * step;
        this.pz[i] += this.vz[i] * step;
        if (this.py[i] < floor) {
          this.py[i] = floor;
          if (this.vy[i] < -1.6) {
            this.vy[i] = -this.vy[i] * BRICK_FX.BOUNCE;
            this.vx[i] *= BRICK_FX.GROUND_FRICTION;
            this.vz[i] *= BRICK_FX.GROUND_FRICTION;
            this.wx[i] *= 0.5;
            this.wy[i] *= 0.6;
            this.wz[i] *= 0.5;
          } else {
            // resting: slide to a stop and settle flat on a face like a real brick
            this.vy[i] = 0;
            const k = Math.exp(-9 * step);
            this.vx[i] *= k;
            this.vz[i] *= k;
            this.wx[i] = 0;
            this.wz[i] = 0;
            this.wy[i] *= k;
            const h = Math.PI / 2;
            this.rx[i] += (Math.round(this.rx[i] / h) * h - this.rx[i]) * Math.min(1, step * 14);
            this.rz[i] += (Math.round(this.rz[i] / h) * h - this.rz[i]) * Math.min(1, step * 14);
          }
        }
        this.rx[i] += this.wx[i] * step;
        this.ry[i] += this.wy[i] * step;
        this.rz[i] += this.wz[i] * step;
        e.set(this.rx[i], this.ry[i], this.rz[i]);
        q.setFromEuler(e);
        pv.set(this.px[i], this.py[i], this.pz[i]);
        sv.set(sc, sc, sc);
        m.compose(pv, q, sv);
        mesh.setMatrixAt(this.slotOf[i], m);
      }
    }
    for (let k = 0; k < this.meshes.length; k++) {
      const mesh = this.meshes[k];
      if (dirty[k]) mesh.instanceMatrix.needsUpdate = true;
      if (this._colorDirty[k]) {
        mesh.instanceColor.needsUpdate = true;
        this._colorDirty[k] = 0;
        dirty[k] = 1;
      }
    }
    // visibility per mesh (cheap scan only while something is alive)
    if (this.liveCount > 0) {
      for (let k = 0; k < this.meshes.length; k++) {
        const start = this.kindStart[k];
        const end = start + this.kindSize[k];
        let any = false;
        for (let i = start; i < end && !any; i++) any = this.active[i] === 1;
        this.meshes[k].visible = any;
      }
    } else {
      for (const mesh of this.meshes) mesh.visible = false;
    }

    // rings + flashes
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += step;
      const u = Math.min(1, r.t / r.dur);
      const rr = 0.5 + (r.radius - 0.5) * easeOutCubic(u);
      r.ring.scale.set(rr * 2, 1, rr * 2);
      r.ring.material.opacity = (1 - u) ** 1.6 * 0.95;
      const fu = Math.min(1, r.t / (r.dur * 0.45));
      const fr = 1.6 + 1.4 * easeOutCubic(fu);
      r.flash.scale.set(fr * 2, 1, fr * 2);
      r.flash.material.opacity = (1 - fu) ** 2 * 0.8 * r.flashK;
      if (u >= 1) {
        r.active = false;
        r.ring.visible = false;
        r.flash.visible = false;
      }
    }

    // pop text follows its world anchor on screen
    if (this.popLayer) {
      const show = Boolean(matchState);
      if (show !== this._popShown) {
        this._popShown = show;
        this.popLayer.style.visibility = show ? '' : 'hidden';
      }
      // the layer's size is read only while a pop is on screen (reading it forces a layout of the HUD)
      let w = 0;
      let h = 0;
      for (const p of this.pops) {
        if (!p.active) continue;
        if (!w) {
          w = this.popLayer.clientWidth;
          h = this.popLayer.clientHeight;
        }
        p.t += realStep;
        if (p.t >= BRICK_FX.POP_SEC || !camera) {
          p.active = false;
          p.el.classList.remove('is-on');
          continue;
        }
        const v = this._proj.set(p.x, p.y, p.z).project(camera);
        if (v.z > 1) {
          p.el.style.opacity = '0';
          continue;
        }
        p.el.style.opacity = '';
        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        p.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      }
      for (const c of this.calls || []) {
        if (!c.active) continue;
        if (!w) {
          w = this.popLayer.clientWidth;
          h = this.popLayer.clientHeight;
        }
        c.t += realStep;
        if (c.t >= CALL_SEC || !camera) {
          c.active = false;
          c.el.classList.remove('is-on');
          continue;
        }
        const p = this._player(c.id);
        if (p) {
          c.x = p.pos.x;
          c.z = p.pos.z;
        }
        const v = this._proj.set(c.x, CALL_Y, c.z).project(camera);
        if (v.z > 1) {
          c.el.style.opacity = '0';
          continue;
        }
        c.el.style.opacity = '';
        c.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * h).toFixed(1)}px, 0)`;
      }
    }
  }

  /** Live brick count (debug / tests). */
  get live() {
    return this.liveCount;
  }

  clear() {
    const zero = this._m.makeScale(0, 0, 0);
    for (let i = 0; i < this.n; i++) {
      if (!this.active[i]) continue;
      this.active[i] = 0;
      this.meshes[this.kindOf[i]].setMatrixAt(this.slotOf[i], zero);
    }
    this.liveCount = 0;
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.ring.visible = false;
      r.flash.visible = false;
    }
    for (const p of this.pops) {
      p.active = false;
      p.el.classList.remove('is-on');
    }
    for (const c of this.calls || []) {
      c.active = false;
      c.el.classList.remove('is-on');
    }
    for (const s of this._sliders) s.id = null;
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
    for (const r of this.rings) {
      r.ring.material.dispose();
      r.flash.material.dispose();
    }
    this.ringGeo.dispose();
    this.ringTex.dispose();
    this.flashTex.dispose();
    this.popLayer?.remove();
  }
}
