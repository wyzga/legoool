// KAMERA KIBICA: at the half-time whistle the hung scoreboard turns into a fan cam.
//
// For ~2 s of the 2.5 s half-time pause (engine phase 'halftime', 1st half only: not before extra time or
// the shootout) the match camera cuts to the far hung scoreboard and slowly pushes in on it, while the board
// shows a live close-up from the stands: a fan holding his scarf up, a random fan, or the Młyn (sector C)
// in a wide shot, with a KAMERA KIBICA header and a caption belt ("POZDRAWIAMY SEKTOR C!").
//
// The picture comes from a small helper camera (FAN_CAM.W x FAN_CAM.H) rendered into its own target a few
// times a second (world._render calls renderFrame when frameDue), read back and painted onto the scoreboard
// canvas (stadium.setFanCam). Nothing runs outside those two seconds. Visual only, driven by the match
// snapshot (phase, half), so it is the same offline and online.
import * as THREE from 'three';
import { LOW_END } from './perfTier.js';
import { t } from '../i18n.js';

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
      if (s.t < FAN_CAM.DELAY) return;
      if (this.cc.cinematic) {
        // somebody else's film camera (a replay...): no fan cam this time
        this.shot = null;
        return;
      }
      s.started = true;
      s.t0 = s.t;
      this._placeShot(0);
      this.cc.setCinematic(s.pose);
      s.nextFrame = 0;
      document.body.classList.add('fancam-on'); // a clean picture: no player card / minimap (celebrations.css)
    }
    const k = (s.t - s.t0) / FAN_CAM.SHOT_SEC;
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

  stop() {
    const s = this.shot;
    this.shot = null;
    if (!s) return;
    if (s.started && this.cc.cinematic === s.pose) this.cc.setCinematic(null);
    this.stadium?.setFanCam?.(null);
    document.body.classList.remove('fancam-on');
  }

  dispose() {
    this.stop();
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
    let kind = KINDS[Math.floor(Math.random() * KINDS.length)];
    let pool = kind === 'scarf' ? seats.filter((s) => s.hasRaisedScarf) : kind === 'mlyn' ? seats.filter((s) => s.isUltra) : seats;
    if (!pool.length) {
      kind = 'fan';
      pool = seats;
    }
    // a front-ish row: the camera in front of him stays over the heads of the row below
    const subject = pool[Math.floor(Math.random() * pool.length)];
    const caption =
      kind === 'mlyn' ? t('POZDRAWIAMY SEKTOR C!') : kind === 'scarf' ? t('SZALIK W GÓRĘ!') : t('POMACHAJ DO KAMERY!');
    this.shot = {
      t: 0,
      t0: 0,
      started: false,
      kind,
      caption,
      subject,
      pool,
      side,
      nextFrame: 0,
      seq: 0,
      pose: { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: FAN_CAM.SHOT_FOV, roll: 0, shot: 'fancam' },
    };
  }

  /** The match camera on the far hung board, k = 0..1 over the shot (a push-in with a little drift). */
  _placeShot(k) {
    const s = this.shot;
    const e = k * k * (3 - 2 * k);
    const boardZ = -s.side * FAN_CAM.BOARD_Z; // the far side (the board on the camera's own side is cut away)
    const dist = FAN_CAM.SHOT_DIST[0] + (FAN_CAM.SHOT_DIST[1] - FAN_CAM.SHOT_DIST[0]) * e;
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
