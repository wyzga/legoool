// Marks on the pitch: what the match leaves behind on it.
//
//   scuffs   a slide tackle drags a dark streak the length of the slide, a keeper's dive leaves the patch
//            he landed on, a boot dug in for a hard cut a small scar; on a dry pitch they are lighter
//            and close up again a few seconds later, in the rain and the snow they stay;
//   wear     where the players spend the match the turf slowly loses its colour: by the last minutes the
//            goalmouths and the middle are visibly worked in the rain and the snow (faster in the rain);
//            a dry pitch barely shows it (the pitch shader, weather.js);
//   tracks   on a snowy pitch every runner and the rolling ball clear a trail down to the green; fresh
//            snow slowly fills them in again (in the heavy snowfall of the winter match within seconds).
//
// All of it is one small render target the size of the pitch plane (R = scuff, G = cleared snow, B = wear).
// New marks are queued and drawn into it as a single instanced batch on the frames that have any; the pitch
// shader (weather.js patch) reads it with one texture lookup. Nothing is drawn per mark afterwards, so a
// pitch full of marks costs the same as a clean one. The marks stay for the whole match (replays included;
// dry-weather scuffs apart) and are wiped when a new match starts.
import * as THREE from 'three';

export const PITCH_MARKS = {
  TEXELS_PER_UNIT: 20, // 1 unit ~ 1.75 m: a 0.5-wide slide streak is 10 texels across
  MAX_BATCH: 160, // marks drawn in one frame (more wait for the next)
  // wear and snow tracks are drawn in batches (each draw refreshes the texture's mip chain); a scuff at once
  BATCH_MIN: 40,
  BATCH_SEC: 0.45,
  // slide tackle
  SLIDE_WIDTH: 0.34, // half width of the streak
  SLIDE_SCUFF: 0.62, // per stamped stretch (the stretches overlap a little)
  SLIDE_MIN_STEP: 0.22, // stamp every this far along the slide
  // keeper's dive
  DIVE_LEN: 0.95, // half length of the landing patch (along the dive)
  DIVE_WIDTH: 0.42,
  DIVE_SCUFF: 0.5,
  // a boot dug in (world.js plantFx)
  PLANT_SIZE: 0.2,
  PLANT_SCUFF: 0.34,
  // a dry pitch (no rain on it, no snow): every scuff fades from the moment it is made
  DRY_WET: 0.1, // pitch wetness below which it counts as dry
  DRY_FADE: 0.11, // scuff gone per second of play: a slide streak lasts 5-6 s, a dug-in boot about 3 s
  DRY_TICK: 0.3,
  // wear
  WEAR_STEP: 1.1, // a wear patch every this far a man runs (standing still wears nothing)
  WEAR_RADIUS: 1.25,
  WEAR_INK: 0.024, // per patch in a 2 x 120 s match (a longer match wears as much in total, not more)
  WEAR_REF_SEC: 240,
  WEAR_RAIN: 1.7, // times faster on a wet pitch
  // snow
  TRACK_STEP: 0.3, // a footprint patch every this far
  TRACK_RADIUS: 0.27,
  TRACK_CLEAR: 0.5, // how much snow one pass clears
  BALL_TRACK_RADIUS: 0.2,
  BALL_TRACK_CLEAR: 0.6,
  SNOW_REFILL_SEC: 150, // steady snowfall fills a fully cleared track in this long
  REFILL_TICK: 2.5,
  REFILL_TICK_FAST: 0.4, // the same in the winter match (env.refillSec), so the tracks whiten smoothly
  SNOW_FROM: 0.03, // settled snow (weather.snowCover) from which tracks are left
};

const VERT = /* glsl */ `
attribute vec4 aSeg; // centre x, z, half length, half width
attribute vec4 aDir; // unit direction x, z, kind (0 soft patch, 1 dragged streak, 2 flat fill), seed
attribute vec3 aInk;
uniform vec2 uArea;
varying vec2 vP;
varying vec3 vInk;
varying vec2 vKind;
void main() {
  vP = position.xy;
  vInk = aInk;
  vKind = aDir.zw;
  vec2 w = aSeg.xy + aDir.xy * (position.x * aSeg.z) + vec2(-aDir.y, aDir.x) * (position.y * aSeg.w);
  gl_Position = vec4(w / (uArea * 0.5), 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vP;
varying vec3 vInk;
varying vec2 vKind;
float mkHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float d = length(vP);
  float a = 1.0 - smoothstep(0.45, 1.0, d);
  if (vKind.x > 1.5) {
    gl_FragColor = vec4(vInk, 0.0);
    return;
  }
  if (vKind.x > 0.5) {
    // dragged: stud lines along the slide, ragged across it
    float lane = floor((vP.y * 0.5 + 0.5) * 7.0);
    a = (1.0 - smoothstep(0.55, 1.0, abs(vP.y))) * (1.0 - smoothstep(0.7, 1.0, abs(vP.x)));
    a *= 0.5 + 0.5 * mkHash(vec2(lane, vKind.y));
  } else {
    a *= 0.75 + 0.25 * mkHash(floor(vP * 4.0) + vKind.y);
  }
  // (8-bit target: a random threshold keeps the faint edges of the slow wear from rounding away)
  vec3 ink = vInk * a + (mkHash(gl_FragCoord.xy + vKind.y * 7.0) - 0.5) / 255.0 * step(0.0001, vInk);
  gl_FragColor = vec4(max(ink, 0.0), 0.0);
}`;

export class PitchMarks {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{ width: number, height: number }} area the pitch plane (world x by z, centred on the origin)
   */
  constructor(renderer, { width, height }) {
    const M = PITCH_MARKS;
    this.renderer = renderer;
    this.area = new THREE.Vector2(width, height);
    const maxTex = Math.min(2048, renderer.capabilities.maxTextureSize || 2048);
    const k = Math.min(M.TEXELS_PER_UNIT, maxTex / width);
    this.target = new THREE.WebGLRenderTarget(Math.round(width * k), Math.round(height * k), {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.target.texture.name = 'PitchMarks';
    this.target.texture.anisotropy = 4;
    this.texture = this.target.texture;

    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.getIndex());
    geo.setAttribute('position', quad.getAttribute('position'));
    this._seg = new THREE.InstancedBufferAttribute(new Float32Array(M.MAX_BATCH * 4), 4);
    this._dir = new THREE.InstancedBufferAttribute(new Float32Array(M.MAX_BATCH * 4), 4);
    this._ink = new THREE.InstancedBufferAttribute(new Float32Array(M.MAX_BATCH * 3), 3);
    for (const a of [this._seg, this._dir, this._ink]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSeg', this._seg);
    geo.setAttribute('aDir', this._dir);
    geo.setAttribute('aInk', this._ink);
    geo.instanceCount = 0;
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uArea: { value: this.area } },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    // fresh snow closing the tracks: the same batch drawn subtracting (one full-area patch)
    this.fadeMat = this.mat.clone();
    this.fadeMat.uniforms.uArea = { value: this.area };
    this.fadeMat.blendEquation = THREE.ReverseSubtractEquation;

    this.count = 0;
    this._fade = 0; // pending G to subtract
    this._fadeR = 0; // pending R to subtract (dry-weather scuffs closing up)
    this._scuffInk = 0; // the most scuff that can still be on the pitch
    this._dryT = 0;
    this._needsClear = true;
    this._urgent = false;
    this._lastFlush = 0;
    this._men = new Map(); // player id -> { x, z, sliding, track }
    this._ball = { x: 0, z: 0, has: false, acc: 0 };
    this._refillT = 0;
    this._clock = -1;
    this.stats = { stamps: 0, flushes: 0 };
  }

  /** Queue one mark. dir = unit (dx, dz); kind 1 = dragged streak, 0 = soft patch. */
  stamp(x, z, dx, dz, halfLen, halfWid, r, g, b, kind = 0) {
    if (this.count >= PITCH_MARKS.MAX_BATCH) return;
    const i = this.count++;
    if (r > 0) {
      this._urgent = true;
      this._scuffInk = 1.05;
    }
    this._seg.setXYZW(i, x, z, halfLen, halfWid);
    this._dir.setXYZW(i, dx, dz, kind, Math.random() * 61);
    this._ink.setXYZ(i, r, g, b);
  }

  /** A fresh pitch (a new match). */
  clear() {
    this.count = 0;
    this._fade = 0;
    this._fadeR = 0;
    this._scuffInk = 0;
    this._needsClear = true;
    this._men.clear();
    this._ball.has = false;
  }

  /** A boot dug in (hard cut, sudden stop). */
  plant(x, z, dx, dz, k = 1, snow = false) {
    const M = PITCH_MARKS;
    this.stamp(x, z, dx, dz, M.PLANT_SIZE * 1.5, M.PLANT_SIZE, M.PLANT_SCUFF * Math.min(1.4, k), snow ? 0.8 : 0, 0, 1);
  }

  /** The keeper comes down after a dive (dir: +1 / -1 along z). */
  dive(x, z, dir, snow = false) {
    const M = PITCH_MARKS;
    this.stamp(x, z + dir * 0.45, 0, dir, M.DIVE_LEN, M.DIVE_WIDTH, M.DIVE_SCUFF, snow ? 1 : 0, 0.12, 0);
  }

  /**
   * Once a frame with the live match state (not in a replay, not paused): slides, wear, snow tracks.
   * @param {object} state match state (players, ball, clockSec, halfDurationSec, half)
   * @param {number} dt game time step
   * @param {{ wet: number, snow: number, snowfall: number, refillSec?: number }} env pitch wetness / settled snow / snowfall now (0..1);
   *   refillSec > 0: a cleared track is white again this fast (the winter match)
   */
  update(state, dt, env) {
    const M = PITCH_MARKS;
    const players = state?.players;
    if (!players || !(dt > 0)) return;
    // a new match: the clock starts again in the first half
    const clock = state.clockSec ?? 0;
    if ((state.half || 1) === 1 && clock < this._clock - 5) this.clear();
    this._clock = clock;

    const snowy = env.snow > M.SNOW_FROM;
    const matchSec = Math.max(60, (state.halfDurationSec || 120) * 2);
    const wearInk = M.WEAR_INK * Math.min(2, M.WEAR_REF_SEC / matchSec) * (1 + (M.WEAR_RAIN - 1) * Math.min(1, env.wet));

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.pos || p.hidden) continue;
      let m = this._men.get(p.id);
      if (!m) {
        m = { x: p.pos.x, z: p.pos.z, sx: p.pos.x, sz: p.pos.z, sliding: false, tx: p.pos.x, tz: p.pos.z, run: Math.random() * M.WEAR_STEP };
        this._men.set(p.id, m);
      }
      const moved = Math.hypot(p.pos.x - m.x, p.pos.z - m.z);
      const jump = moved > 2.5; // placed for a restart, not a run
      m.x = p.pos.x;
      m.z = p.pos.z;
      if (jump) {
        m.sliding = false;
        m.tx = m.x;
        m.tz = m.z;
        continue;
      }
      // slide tackle: a streak stretch by stretch while he is down
      const sliding = p.tackleTimer > 0.02 && !p.isGK && p.tackleKind !== 'poke';
      if (sliding) {
        if (!m.sliding) {
          m.sx = m.x;
          m.sz = m.z;
        }
        const ex = m.x - m.sx;
        const ez = m.z - m.sz;
        const el = Math.hypot(ex, ez);
        if (el >= M.SLIDE_MIN_STEP) {
          const wetK = 1 + 0.5 * Math.min(1, env.wet);
          this.stamp((m.x + m.sx) * 0.5, (m.z + m.sz) * 0.5, ex / el, ez / el, el * 0.5 + 0.1, M.SLIDE_WIDTH, M.SLIDE_SCUFF * wetK, snowy ? 1 : 0, 0.05, 1);
          m.sx = m.x;
          m.sz = m.z;
        }
      }
      m.sliding = sliding;
      // wear: where he is now
      m.run += moved;
      if (m.run >= M.WEAR_STEP) {
        m.run = 0;
        this.stamp(m.x, m.z, 1, 0, M.WEAR_RADIUS, M.WEAR_RADIUS, 0, 0, wearInk, 0);
      }
      // snow: a trail of cleared patches
      if (snowy) {
        const tx = m.x - m.tx;
        const tz = m.z - m.tz;
        const tl = Math.hypot(tx, tz);
        if (tl >= M.TRACK_STEP) {
          this.stamp(m.x, m.z, tx / tl, tz / tl, M.TRACK_RADIUS * 1.25, M.TRACK_RADIUS, 0, M.TRACK_CLEAR, 0, 0);
          m.tx = m.x;
          m.tz = m.z;
        }
      } else {
        m.tx = m.x;
        m.tz = m.z;
      }
    }

    // the ball rolling through the snow
    const b = state.ball;
    const B = this._ball;
    if (b?.pos) {
      const rolling = snowy && b.pos.y < (b.radius || 0.44) + 0.08;
      if (B.has && rolling) {
        const bx = b.pos.x - B.x;
        const bz = b.pos.z - B.z;
        const bl = Math.hypot(bx, bz);
        if (bl > 3) {
          B.x = b.pos.x;
          B.z = b.pos.z;
        } else if (bl >= 0.22) {
          this.stamp((b.pos.x + B.x) * 0.5, (b.pos.z + B.z) * 0.5, bx / bl, bz / bl, bl * 0.5 + M.BALL_TRACK_RADIUS, M.BALL_TRACK_RADIUS, 0, M.BALL_TRACK_CLEAR, 0, 0);
          B.x = b.pos.x;
          B.z = b.pos.z;
        }
      } else {
        B.x = b.pos.x;
        B.z = b.pos.z;
        B.has = true;
      }
    }

    // falling snow fills the tracks in again (ZIMOWA MURAWA: heavy snowfall, within seconds)
    const fast = env.refillSec > 0;
    const fall = fast ? 1 : env.snowfall;
    if (fall > 0.01) {
      this._refillT += dt;
      if (this._refillT >= (fast ? M.REFILL_TICK_FAST : M.REFILL_TICK)) {
        this._fade += (this._refillT / (fast ? env.refillSec : M.SNOW_REFILL_SEC)) * fall;
        this._refillT = 0;
      }
    }
  }

  /**
   * Once a frame whenever the match is not paused (stoppages and set pieces included): on a dry pitch the
   * scuffs close up again, all of them at one steady rate, so each lasts from the moment it was made
   * however many more are made meanwhile. In the rain and on snow they stay.
   */
  settle(dt, env) {
    const M = PITCH_MARKS;
    if (!(this._scuffInk > 0) || !(dt > 0) || env.snow > M.SNOW_FROM || env.wet >= M.DRY_WET) return;
    this._dryT += dt;
    if (this._dryT < M.DRY_TICK) return;
    const d = this._dryT * M.DRY_FADE;
    this._fadeR += d;
    this._scuffInk -= d;
    this._dryT = 0;
  }

  /** Draw what was queued this frame into the target (call before the scene is rendered). */
  flush() {
    const fadeStep = this._fade >= 1 / 255 ? Math.floor(this._fade * 255) / 255 : 0;
    const fadeR = this._fadeR >= 1 / 255 ? Math.floor(this._fadeR * 255) / 255 : 0;
    if (!this._needsClear && this.count === 0 && fadeStep === 0 && fadeR === 0) return;
    const now = performance.now();
    if (!this._needsClear && !this._urgent && fadeR === 0 && this.count < PITCH_MARKS.BATCH_MIN && now - this._lastFlush < PITCH_MARKS.BATCH_SEC * 1000) return;
    this._lastFlush = now;
    this._urgent = false;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.target);
    if (this._needsClear) {
      const prevColor = (this._c ||= new THREE.Color());
      r.getClearColor(prevColor);
      const prevAlpha = r.getClearAlpha();
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.setClearColor(prevColor, prevAlpha);
      this._needsClear = false;
    }
    r.autoClear = false;
    if (fadeStep > 0 || fadeR > 0) {
      // (uses slot 0 of the batch: drawn first, then the batch itself restores the slot)
      this._fade -= fadeStep;
      this._fadeR -= fadeR;
      const s0 = [this._seg.getX(0), this._seg.getY(0), this._seg.getZ(0), this._seg.getW(0)];
      const d0 = [this._dir.getX(0), this._dir.getY(0), this._dir.getZ(0), this._dir.getW(0)];
      const k0 = [this._ink.getX(0), this._ink.getY(0), this._ink.getZ(0)];
      this._seg.setXYZW(0, 0, 0, this.area.x * 0.5, this.area.y * 0.5);
      this._dir.setXYZW(0, 1, 0, 2, 0);
      this._ink.setXYZ(0, fadeR, fadeStep, 0);
      this._upload(1);
      this.mesh.material = this.fadeMat;
      r.render(this.scene, this.camera);
      this._seg.setXYZW(0, s0[0], s0[1], s0[2], s0[3]);
      this._dir.setXYZW(0, d0[0], d0[1], d0[2], d0[3]);
      this._ink.setXYZ(0, k0[0], k0[1], k0[2]);
    }
    if (this.count > 0) {
      this._upload(this.count);
      this.mesh.material = this.mat;
      r.render(this.scene, this.camera);
      this.stats.stamps += this.count;
      this.count = 0;
    }
    this.stats.flushes++;
    r.autoClear = prevAuto;
    r.shadowMap.autoUpdate = prevShadow;
    r.setRenderTarget(prevTarget);
  }

  _upload(n) {
    this.geo.instanceCount = n;
    for (const a of [this._seg, this._dir, this._ink]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.target.dispose();
    this.geo.dispose();
    this.mat.dispose();
    this.fadeMat.dispose();
  }
}
