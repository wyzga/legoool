// The LEGENDA's dragon cutaway: before the shooter turns into Kazimierz Kmiecik, the camera cuts to the
// brick dragon of the intro (dragon.js) on the roof of the stand opposite the match cameras: it throws its
// head back, roars (the intro's dragon_roar.mp3) and breathes fire over the pitch; then the cut back to
// him and the transformation as before (game/legendPaths.js LT.DRAGON_SEC: the server's intro is that
// much longer, so online both clients see it too).
//
// One dragon per world, built once its model is in (loadDragonAsset is shared with the intro, so after
// the intro it is already cached) and kept hidden in the scene: shown only during the cutaway. Loaded
// when a super shot starts aiming (the LEGENDA is the 3rd super shot, so it is ready by then); if the
// model is missing the offline LEGENDA simply skips the cutaway, online the camera waits on the shooter.
import * as THREE from 'three';
import { IntroDragon, loadDragonAsset } from './dragon.js';
import { DRAGON_PATH, makeDragonState } from './introShots.js';
import { LEGEND_TUNING as LT } from '../game/legendPaths.js';

const ROAR_URL = `${import.meta.env.BASE_URL}assets/audio/dragon_roar.mp3`;

export const LEGEND_DRAGON = Object.freeze({
  ROAR_AT: 0.2, // s into the cutaway: the sound (the pose throws the head back from 0)
  FIRE_AT: 0.8,
  SOUND_SEC: 3.4, // the roar file is 8 s long: its loud start, faded out over the cut back
  SOUND_FADE: 0.9,
  VOL: 0.95,
  // camera on the pitch below the stand, looking up at the perch; a slow push-in
  CAM: { x: 5.5, y: 4.5, z: -25, x1: 4.5, y1: 5.5, z1: -19 },
  LOOK: { dy: 9, dy1: 10.5 },
  FOV: [42, 37],
});

const smooth = (a, b, x) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const lerp = (a, b, k) => a + (b - a) * k;

class LegendDragon {
  constructor(world) {
    this.world = world;
    this.dragon = null;
    this.roar = null; // AudioBuffer
    this.active = false;
    this.t = 0;
    this._loading = false;
    this._roarLoading = false;
    this._state = makeDragonState();
    this._src = null;
    this._gain = null;
  }

  /** The cutaway can play (the model is in). */
  get ready() {
    return Boolean(this.dragon) && !this.world?.disposed;
  }

  /** Start loading the model and the roar (idempotent). @param sfx SuperShotAudio (its context decodes the roar) */
  preload(sfx) {
    const w = this.world;
    if (!this.dragon && !this._loading && w?.gltfLoader) {
      this._loading = true;
      loadDragonAsset(w.gltfLoader).then((asset) => {
        this._loading = false;
        if (asset && !w.disposed && !this.dragon) this._build(asset);
      });
    }
    if (!this.roar && !this._roarLoading) {
      const ctx = sfx?._ready?.();
      if (!ctx) return;
      this._roarLoading = true;
      fetch(ROAR_URL)
        .then((r) => (r.ok && !(r.headers.get('content-type') || '').includes('text/html') ? r.arrayBuffer() : null))
        .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
        .then((b) => {
          if (b) this.roar = b;
        })
        .catch(() => {})
        .finally(() => {
          if (!this.roar) this._roarLoading = false; // retried next time
        });
    }
  }

  _build(asset) {
    try {
      const d = new IntroDragon(asset);
      const parent = this.world.scene;
      parent.add(d.group, ...d.extras);
      this.dragon = d;
      this._compile();
    } catch (err) {
      console.warn('[LegendDragon] unavailable:', err);
      this.dragon = null;
    }
  }

  /** Compile its materials now, in the background, so the cutaway doesn't stall on its first frame. */
  _compile() {
    const w = this.world;
    const r = w.renderer;
    const cam = w.cameraController?.camera;
    const d = this.dragon;
    if (!r || !cam || typeof r.compileAsync !== 'function') return;
    const prev = r.getRenderTarget();
    d.group.visible = true;
    try {
      r.setRenderTarget(w.postfx?.sceneTarget?.() ?? null);
      for (const o of [d.group, ...d.extras]) r.compileAsync(o, cam, w.scene).catch(() => {});
    } catch {
      /* compiled on first use instead */
    } finally {
      r.setRenderTarget(prev);
      d.group.visible = false;
    }
  }

  /** Show it on the roof and roar. */
  start(sfx) {
    if (!this.ready) return false;
    this.active = true;
    this.t = 0;
    this._sfx = sfx;
    this._roared = false;
    this._pose(0, 0);
    return true;
  }

  /** Real-time frame of the cutaway (t: s since start). */
  update(dt, t) {
    if (!this.active) return;
    this.t = t;
    if (!this._roared && t >= LEGEND_DRAGON.ROAR_AT) {
      this._roared = true;
      this._playRoar();
    }
    this._pose(dt, t);
  }

  _pose(dt, t) {
    const P = DRAGON_PATH.perch;
    const st = this._state;
    const L = LEGEND_DRAGON;
    st.visible = true;
    st.mode = 'perch';
    st.pos.set(P.x, P.y, P.z);
    st.yaw = P.yaw;
    st.pitch = P.pitch;
    st.bank = 0;
    st.scale = P.scale;
    st.flapRate = 1.15;
    st.flapAmp = 0.45;
    st.phase = null;
    st.glide = 0;
    st.roar = smooth(0, 0.6, t);
    st.fire = smooth(L.FIRE_AT, L.FIRE_AT + 0.3, t);
    st.sweep = Math.sin((t - L.FIRE_AT) * 1.25) * 0.42 * smooth(L.FIRE_AT - 0.4, L.FIRE_AT + 0.6, t);
    this.dragon.update(dt, st, this.world.cameraController?.camera || null);
  }

  _playRoar() {
    const L = LEGEND_DRAGON;
    const v = playRoar(this._sfx, this.roar, { sec: L.SOUND_SEC, fade: L.SOUND_FADE, vol: L.VOL });
    this._src = v?.src || null;
    this._gain = v?.gain || null;
  }

  /** The cutaway's camera at t: writes out.pos / out.look, returns {fov, roll}. */
  camera(t, out) {
    const P = DRAGON_PATH.perch;
    const C = LEGEND_DRAGON.CAM;
    const k = smooth(0, LT.DRAGON_SEC, t);
    const e = k * 0.6 + t / LT.DRAGON_SEC * 0.4; // (never quite still)
    out.pos.x = P.x + lerp(C.x, C.x1, e);
    out.pos.y = lerp(C.y, C.y1, e);
    out.pos.z = lerp(C.z, C.z1, e);
    out.look.x = P.x;
    out.look.y = P.y + lerp(LEGEND_DRAGON.LOOK.dy, LEGEND_DRAGON.LOOK.dy1, e);
    out.look.z = P.z;
    // (the roar shakes the lens a little)
    const sh = 0.05 * smooth(0.2, 0.5, t) * (1 - smooth(1.6, 2.4, t));
    out.look.x += Math.sin(t * 37) * sh;
    out.look.y += Math.sin(t * 29 + 1) * sh;
    return { fov: lerp(LEGEND_DRAGON.FOV[0], LEGEND_DRAGON.FOV[1], e), roll: 0 };
  }

  /** Back to the shooter: hide it (the roar fades out on its own; cut short when hard is set). */
  stop(hard = false) {
    if (!this.active) return;
    this.active = false;
    const d = this.dragon;
    if (d) {
      d.update(0, { visible: false }, null);
      d.fire.age.fill(1); // (the next roar starts with no old flames hanging in the air)
      d.fire.points.visible = false;
      d.glow.visible = false;
    }
    if (hard && this._gain) {
      try {
        const ctx = this._gain.context;
        this._gain.gain.cancelScheduledValues(ctx.currentTime);
        this._gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      } catch {
        /* gone */
      }
    }
    this._src = null;
    this._gain = null;
  }

  dispose() {
    this.stop(true);
    for (const o of this.dragon?.extras || []) o.parent?.remove(o);
    this.dragon?.dispose();
    this.dragon = null;
  }
}

/**
 * Play the roar (an AudioBuffer) through the super shot's own bus (not muffled by its slow motion): its
 * first sec seconds, faded out over the last fade. Returns { src, gain } (to cut it short) or null.
 */
export function playRoar(sfx, buffer, { sec = 3.4, fade = 0.9, vol = 0.95, offset = 0 } = {}) {
  const ctx = sfx?._ready?.();
  if (!ctx || !buffer || sfx.muted) return null;
  try {
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.setValueAtTime(vol, now + Math.max(0, sec - fade));
    g.gain.linearRampToValueAtTime(0.0001, now + sec);
    src.connect(g);
    g.connect(sfx.bus);
    src.start(now, offset);
    src.stop(now + sec + 0.05);
    return { src, gain: g };
  } catch {
    return null;
  }
}

/** The world's dragon (one per world, disposed with it). */
export function legendDragonFor(world) {
  if (!world) return null;
  if (!world.legendDragon) {
    const ld = new LegendDragon(world);
    world.legendDragon = ld;
    const dispose = world.dispose?.bind(world);
    if (dispose) {
      world.dispose = (...args) => {
        ld.dispose();
        return dispose(...args);
      };
    }
  }
  return world.legendDragon;
}
