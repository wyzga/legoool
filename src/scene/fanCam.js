// KAMERA KIBICA: at the half-time whistle the hung scoreboard turns into a fan cam.
//
// At the half-time whistle (engine phase 'halftime', 1st half only: not before extra time or the shootout)
// the match camera cuts to the far hung scoreboard and slowly pushes in on it, while the board shows a live
// close-up from the stands: a fan holding his scarf up, a random fan, or the Młyn (sector C) in a wide shot,
// with a KAMERA KIBICA header and a caption belt ("POZDRAWIAMY SEKTOR C!").
//
// Offline (hooks.extended: main.js) the half-time pause waits for it (engine.holdHalftime): first the
// players leave for the dressing room (whistleWindDown.js) for LONG.DELAY s on the match camera, then the
// board shot runs LONG.SHOT s with two different pictures; POMIŃ (a key, the pad, a tap) ends it and the
// pause with it (engine.releaseHalftime). Online the server keeps the 2.5 s pause: the short shot below.
//
// The picture comes from a small helper camera (FAN_CAM.W x FAN_CAM.H) rendered into its own target a few
// times a second (world._render calls renderFrame when frameDue), read back and painted onto the scoreboard
// canvas (stadium.setFanCam). Nothing runs outside those two seconds. Visual only, driven by the match
// snapshot (phase, half), so it is the same offline and online.
import * as THREE from 'three';
import { LOW_END } from './perfTier.js';
import { t } from '../i18n.js';
import { keyCap, padGlyph } from '../ui/playerHelpers.js';
import '../ui/replay.css';

export const FAN_CAM = Object.freeze({
  DELAY: 0.3, // s after the whistle before the cut
  SHOT_SEC: 2.05, // the board shot (the half-time pause is MATCH_TIMINGS.HALFTIME_PAUSE_SEC 2.5 s)
  W: 256, // helper camera picture
  H: 144,
  FPS: 8, // picture updates per second (phones: LOW_FPS)
  LOW_FPS: 4,
  // the match camera's shot of the far hung scoreboard
  BOARD_Z: 24.2, // |z| of the hung boards (stadium.js Scoreboard_Main, both long sides)
  BOARD_Y: 18.4,
  SHOT_DIST: [13.5, 11.2], // from the board, pushing in over the shot
  SHOT_Y: 10.2,
  SHOT_X: [-1.6, -0.6], // a slight drift
  SHOT_FOV: 38,
  // the helper camera on a fan
  FAN_DIST: 2.5, // in front of his face
  FAN_UP: 0.35,
  FAN_FOV: 34,
  HEAD_OVER_SHOULDER: 0.32, // fan units: head centre over the shoulder pivot
  BLANK_SPREAD: 6, // a picture flatter than this (brightness std dev) is the inside of a flag
  // offline: the long version (the engine's half-time pause waits for it)
  LONG: Object.freeze({
    DELAY: 2.2, // the players set off for the tunnel on the match camera first
    SHOT: 5.8, // the board shot
    SWITCH: 2.9, // the second picture from here
    TAIL: 0.4, // the pause runs on this long after the shot, if nobody skipped
    SHOT_DIST: [15.5, 10.2],
  }),
});

const KINDS = ['scarf', 'fan', 'mlyn'];

/** Fans the helper camera may visit: not on the match camera's side (its upper tier and roof are cut away). */
function candidateSeats(crowd, side) {
  const seats = crowd?.mainSeats || [];
  return seats.filter((s) => s.z * side < 4);
}

export class FanCam {
  constructor({ renderer, scene, stadium, cameraController }) {
    this.renderer = renderer;
    this.scene = scene;
    this.stadium = stadium;
    this.cc = cameraController;
    this.camera = new THREE.PerspectiveCamera(FAN_CAM.FAN_FOV, FAN_CAM.W / FAN_CAM.H, 0.1, 400);
    this.target = null; // WebGLRenderTarget, made on the first use
    this.pixels = new Uint8Array(FAN_CAM.W * FAN_CAM.H * 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = FAN_CAM.W;
    this.canvas.height = FAN_CAM.H;
    this.ctx = this.canvas.getContext('2d');
    this.image = this.ctx.createImageData(FAN_CAM.W, FAN_CAM.H);
    this.shot = null; // { t, pose, kind, caption, subject, nextFrame, seq }
    this._prevPhase = null;
    /** main.js: { extended(): boolean, hold(sec), release(), input } (the offline long version) */
    this.hooks = null;
    this._skipUi = null;
    this._clear = new THREE.Color();
    this._look = new THREE.Vector3();
  }

  get active() {
    return Boolean(this.shot);
  }

  /** One frame (world.update, before the camera): starts / runs / ends the half-time board shot. */
  update(matchState, dt, { hidden = false } = {}) {
    const phase = matchState?.phase || null;
    const entered = phase === 'halftime' && this._prevPhase !== 'halftime';
    this._prevPhase = phase;
    if (entered && (matchState.half || 1) === 1 && !hidden && !this.shot) this._arm();
    const s = this.shot;
    if (!s) return;
    if (phase !== 'halftime' || hidden || (s.started && this.cc.cinematic !== s.pose)) {
      this.stop();
      return;
    }
    if (matchState.paused) return;
    s.t += dt;
    if (!s.started) {
      if (s.t < s.delay) return;
      if (this.cc.cinematic) {
        // somebody else's film camera (a replay...): no fan cam this time
        this.stop();
        return;
      }
      s.started = true;
      s.t0 = s.t;
      this._placeShot(0);
      this.cc.setCinematic(s.pose);
      s.nextFrame = 0;
      document.body.classList.add('fancam-on'); // a clean picture: no player card / minimap (celebrations.css)
      if (s.ext) this._showSkip(true);
    }
    // the long version: a second, different picture halfway
    if (s.ext && !s.switched && s.t - s.t0 >= FAN_CAM.LONG.SWITCH) {
      s.switched = true;
      this._pick(s, s.kind);
      s.nextFrame = s.t; // the new picture right away
    }
    const k = (s.t - s.t0) / s.dur;
    if (k >= 1) {
      this.stop();
      return;
    }
    this._placeShot(k);
  }

  /** world._render: a new helper picture is due this frame. */
  get frameDue() {
    const s = this.shot;
    return Boolean(s?.started && s.t >= s.nextFrame);
  }

  /** Render the helper camera into its target, read it back and hand it to the scoreboard. */
  renderFrame() {
    const s = this.shot;
    if (!s) return;
    s.nextFrame = s.t + 1 / (LOW_END ? FAN_CAM.LOW_FPS : FAN_CAM.FPS);
    this._aimHelper(s);
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(FAN_CAM.W, FAN_CAM.H, { depthBuffer: true });
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
    }
    // a picture of one flat colour: the camera is inside a flag held up in the row below (the Młyn): another
    // fan from the same group, then the wide shot of the Młyn
    for (let tries = 0; tries < 3; tries++) {
      this._renderHelper();
      if (s.kind === 'mlyn' || this._pictureSpread() >= FAN_CAM.BLANK_SPREAD) break;
      if (tries < 1 && s.pool.length > 1) s.subject = s.pool[Math.floor(Math.random() * s.pool.length)];
      else {
        s.kind = 'mlyn';
        s.caption = t('POZDRAWIAMY SEKTOR C!');
      }
      this._aimHelper(s);
    }
    // GL rows run bottom-up: flip into the canvas
    const W = FAN_CAM.W;
    const H = FAN_CAM.H;
    const src = this.pixels;
    const dst = this.image.data;
    for (let y = 0; y < H; y++) {
      const from = (H - 1 - y) * W * 4;
      dst.set(src.subarray(from, from + W * 4), y * W * 4);
    }
    this.ctx.putImageData(this.image, 0, 0);
    s.seq++;
    this.stadium?.setFanCam?.({ picture: this.canvas, caption: s.caption, seq: s.seq, t: s.t - s.t0 });
  }

  /** One helper render into the target, read back into this.pixels. */
  _renderHelper() {
    const cam = this.camera;
    const r = this.renderer;
    cam.updateMatrixWorld();
    // the fans: culling + LOD for this camera (the main view re-classifies right after, its camera moved)
    this.stadium?.crowd?.prepareRender(cam, FAN_CAM.H * 6);
    const prevTarget = r.getRenderTarget();
    const prevShadow = r.shadowMap.autoUpdate;
    const prevAuto = r.autoClear;
    const prevAlpha = r.getClearAlpha();
    r.getClearColor(this._clear);
    r.shadowMap.autoUpdate = false; // the main view's shadow maps serve this one too
    r.autoClear = true;
    r.setClearColor(0x05070d, 1);
    r.setRenderTarget(this.target);
    try {
      r.render(this.scene, cam);
      r.readRenderTargetPixels(this.target, 0, 0, FAN_CAM.W, FAN_CAM.H, this.pixels);
    } finally {
      r.setRenderTarget(prevTarget);
      r.setClearColor(this._clear, prevAlpha);
      r.autoClear = prevAuto;
      r.shadowMap.autoUpdate = prevShadow;
    }
  }

  /** Brightness spread (standard deviation, 0..255) over a sparse sample of the last helper picture. */
  _pictureSpread() {
    const p = this.pixels;
    let sum = 0;
    let sum2 = 0;
    let n = 0;
    for (let j = 0; j < p.length; j += 4 * 37) {
      const l = p[j] * 0.3 + p[j + 1] * 0.59 + p[j + 2] * 0.11;
      sum += l;
      sum2 += l * l;
      n++;
    }
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  }

  stop({ skipped = false } = {}) {
    const s = this.shot;
    this.shot = null;
    if (!s) return;
    if (s.started && this.cc.cinematic === s.pose) this.cc.setCinematic(null);
    this.stadium?.setFanCam?.(null);
    document.body.classList.remove('fancam-on');
    this._showSkip(false);
    // the long version: the half-time pause goes on now (at once when skipped)
    if (s.ext) this.hooks?.release?.(skipped ? 0 : FAN_CAM.LONG.TAIL);
  }

  /** POMIŃ (main.js keys / pad, the tap layer): the long version only; true if it ended a running shot. */
  skip() {
    // (one key press reaches more than one handler in main.js: the later ones see it consumed)
    if (!this.shot?.ext) return performance.now() - (this._skippedAt || -1e9) < 300;
    this._skippedAt = performance.now();
    this.stop({ skipped: true });
    return true;
  }

  /** The POMIŃ hint, bottom right, and a tap anywhere under the HUD bar (the replay's look: replay.css). */
  _showSkip(on) {
    if (!on) {
      if (this._skipUi) {
        this._skipUi.classList.remove('is-on');
        document.body.classList.remove('replay-on');
      }
      return;
    }
    if (!this._skipUi) {
      const el = document.createElement('div');
      el.className = 'replay-layer fancam-skip-layer';
      el.innerHTML = `<div class="replay-catch" data-fancam-skip></div>
        <button type="button" class="replay-skip" data-fancam-skip aria-label="${t('Pomiń kamerę kibica')}">
          <span>${t('Pomiń')}</span><span class="replay-skip-arrow" aria-hidden="true">▶▶</span>
          <span class="replay-skip-keys" aria-hidden="true"></span>
        </button>`;
      el.addEventListener('pointerdown', (e) => {
        if (!e.target.closest?.('[data-fancam-skip]')) return;
        e.preventDefault();
        e.stopPropagation();
        this.skip();
      });
      document.body.appendChild(el);
      this._skipUi = el;
    }
    const input = this.hooks?.input;
    const src = input?.lastInputSource;
    const device = src === 'gamepad' ? 'gamepad' : src === 'touch' || (src == null && document.body.classList.contains('is-touch')) ? 'touch' : 'keyboard';
    const isPS = Boolean(input?.getGamepadInfo?.().isPlayStation);
    this._skipUi.dataset.device = device;
    this._skipUi.querySelector('.replay-skip-keys').innerHTML =
      device === 'gamepad'
        ? `${padGlyph('a', isPS)}${padGlyph('start', isPS)}`
        : device === 'touch'
          ? `<span class="replay-skip-touch">${t('dotknij ekranu')}</span>`
          : `${keyCap(t('Spacja'))}${keyCap('Esc')}`;
    this._skipUi.classList.add('is-on');
    document.body.classList.add('replay-on'); // (the touch buttons step aside: main.js getSequence)
  }

  dispose() {
    this.stop();
    this._skipUi?.remove();
    this._skipUi = null;
    this.target?.dispose();
    this.target = null;
  }

  // -------------------------------------------------------------------------------------------------

  _arm() {
    const crowd = this.stadium?.crowd;
    if (!crowd || crowd.empty) return;
    const side = this.cc.side < 0 ? -1 : 1;
    const seats = candidateSeats(crowd, side);
    if (!seats.length) return;
    const ext = Boolean(this.hooks?.extended?.());
    const s = {
      t: 0,
      t0: 0,
      started: false,
      ext,
      switched: false,
      delay: ext ? FAN_CAM.LONG.DELAY : FAN_CAM.DELAY,
      dur: ext ? FAN_CAM.LONG.SHOT : FAN_CAM.SHOT_SEC,
      seats,
      side,
      nextFrame: 0,
      seq: 0,
      pose: { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: FAN_CAM.SHOT_FOV, roll: 0, shot: 'fancam' },
    };
    this._pick(s, null);
    this.shot = s;
    // offline: the half-time pause waits for the whole shot (released in stop)
    if (ext) this.hooks?.hold?.(s.delay + s.dur + FAN_CAM.LONG.TAIL + 0.5);
  }

  /** A subject for the board picture (another kind than `not`, when there is one). */
  _pick(s, not) {
    const seats = s.seats;
    const kinds = KINDS.filter((k) => k !== not);
    let kind = kinds[Math.floor(Math.random() * kinds.length)];
    let pool = kind === 'scarf' ? seats.filter((x) => x.hasRaisedScarf) : kind === 'mlyn' ? seats.filter((x) => x.isUltra) : seats;
    if (!pool.length) {
      kind = 'fan';
      pool = seats;
    }
    s.kind = kind;
    s.pool = pool;
    s.subject = pool[Math.floor(Math.random() * pool.length)];
    s.caption = kind === 'mlyn' ? t('POZDRAWIAMY SEKTOR C!') : kind === 'scarf' ? t('SZALIK W GÓRĘ!') : t('POMACHAJ DO KAMERY!');
  }

  /** The match camera on the far hung board, k = 0..1 over the shot (a push-in with a little drift). */
  _placeShot(k) {
    const s = this.shot;
    const e = k * k * (3 - 2 * k);
    const boardZ = -s.side * FAN_CAM.BOARD_Z; // the far side (the board on the camera's own side is cut away)
    const D = s.ext ? FAN_CAM.LONG.SHOT_DIST : FAN_CAM.SHOT_DIST;
    const dist = D[0] + (D[1] - D[0]) * e;
    const x = FAN_CAM.SHOT_X[0] + (FAN_CAM.SHOT_X[1] - FAN_CAM.SHOT_X[0]) * e;
    s.pose.position.set(x, FAN_CAM.SHOT_Y + e * 0.6, boardZ + s.side * dist);
    s.pose.lookAt.set(x * 0.3, FAN_CAM.BOARD_Y - 0.6, boardZ);
  }

  /** The helper camera on the subject: his face, or the Młyn from the edge of the pitch. */
  _aimHelper(s) {
    const cam = this.camera;
    const seat = s.subject;
    if (s.kind === 'mlyn') {
      // the stand rises away from the pitch (+x): from the corner of the pitch, looking up the rows
      const z = THREE.MathUtils.clamp(seat.z, -12, 12);
      const drift = (s.t - s.t0) * 0.6;
      cam.fov = 44;
      cam.position.set(27.5, 6.2, z - 2 + drift);
      this._look.set(44, 8.2, z + drift * 0.5);
    } else {
      const crowd = this.stadium.crowd;
      const head = (crowd?._shoulderPivotY ?? 0.83) + FAN_CAM.HEAD_OVER_SHOULDER;
      const hy = seat.bodyY + head * (seat.scale || 1);
      const fx = Math.sin(seat.yaw);
      const fz = Math.cos(seat.yaw);
      const sway = Math.sin((s.t - s.t0) * 1.3) * 0.15;
      cam.fov = FAN_CAM.FAN_FOV;
      cam.position.set(seat.x + fx * FAN_CAM.FAN_DIST - fz * sway, hy + FAN_CAM.FAN_UP, seat.z + fz * FAN_CAM.FAN_DIST + fx * sway);
      this._look.set(seat.x, hy - 0.08, seat.z);
    }
    cam.updateProjectionMatrix();
    cam.lookAt(this._look);
  }
}
