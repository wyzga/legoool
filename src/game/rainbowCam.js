// TĘCZA w filmowej kamerze: a rainbow flick that wrong-foots the defender (skill_move with beatId) is shown
// in slow motion from a low side-on camera that follows the ball over the defender's head, then hands the
// match back when the player meets the ball (or the flick is lost). Offline only: the client owns the time
// scale here (online the server runs the clock).
import * as THREE from 'three';
import { t } from '../i18n.js';

export const RAINBOW_CAM_TUNING = Object.freeze({
  WAIT_MAX_SEC: 0.9, // event -> ball launched (the heel flick wind-up), else give up
  SLOW_SCALE: 0.3, // match time scale while the ball flies
  EASE_IN_SEC: 0.14, // real seconds into the slow motion
  LAND_SEC: 0.5, // real seconds still in slow motion after he meets the ball (the ball settles at his feet)
  EASE_OUT_SEC: 0.55, // ... then back to full speed while the camera rises and pulls back
  MAX_SEC: 2.8, // real seconds of slow motion at most
  SIDE_DIST: 7.4, // camera off to the side of the flick line
  HEIGHT: 1.35, // low, about head height
  ORBIT_RAD: 0.5, // camera swings this far round the move during the shot
  FOV: 34,
  CLEAR_R: 1.3, // a body this close to the camera -> focus line blocks the shot
  PULL_BACK: 6, // exit: the camera backs off this much further ...
  RISE: 5.5, // ... and climbs this much, then the game camera glides on from there
});

const T = RAINBOW_CAM_TUNING;

export class RainbowCam {
  constructor({ engine, world, isBusy = null, onToast = null, onSuccess = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.isBusy = isBusy;
    this.onToast = onToast;
    this.onSuccess = onSuccess;
    this.phase = 'idle'; // 'idle' | 'wait' | 'slow' | 'land' | 'out'
    this.t = 0;
    this.timeScale = 1;
    this.playerId = null;
    this.success = false;
    this._side = 1;
    this._dir = new THREE.Vector2(1, 0);
    this._pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: T.FOV, roll: 0 };
    this._look = new THREE.Vector3();
    this._camSet = false;
    try {
      if (new URLSearchParams(window.location.search).get('debug') === '1') window.__rainbowCam = this;
    } catch {
      /* no window */
    }
  }

  get active() {
    return this.phase === 'slow' || this.phase === 'land' || this.phase === 'out';
  }

  handleEvent(evt) {
    if (!evt || evt.type !== 'skill_move' || evt.kind !== 'rainbow' || !evt.beatId) return;
    if (this.phase !== 'idle' || this.isBusy?.()) return;
    if (!this.engine.isControlledId?.(evt.playerId)) return; // the human's own move
    this.phase = 'wait';
    this.t = 0;
    this.playerId = evt.playerId;
    this.success = false;
  }

  preUpdate() {
    return this.phase === 'idle' ? 1 : this.timeScale;
  }

  _player() {
    return this.engine.players?.find((p) => p.id === this.playerId) || null;
  }

  update(state, dt) {
    if (this.phase === 'idle') return;
    if (state?.paused) return;
    const d = Math.min(Math.max(dt || 0, 0), 0.05);
    this.t += d;
    const p = this._player();
    if (state?.phase !== 'playing' || !p) {
      this.cancel();
      return;
    }
    const sm = p.skillMove;
    const ball = this.engine.ball;

    if (this.phase === 'wait') {
      if (!sm || sm.kind !== 'rainbow' || this.t > T.WAIT_MAX_SEC) {
        this.cancel();
        return;
      }
      if (!sm.launched) return;
      // the ball is up: cut to the side-on slow motion
      this.phase = 'slow';
      this.t = 0;
      const l = Math.hypot(sm.dirX, sm.dirZ) || 1;
      this._dir.set(sm.dirX / l, sm.dirZ / l);
      // the side with fewer bodies between the camera and the move (ties: away from the nearer touchline)
      this._side = this._pickSide(p);
      this._camSet = false;
      this._slowT = 0;
      this.world.hideDecor = true; // clean picture: no rings / name tags
      this.world.postfx?.setCinematic?.(1, { duration: 0.25 });
      this.world.postfx?.setGrade?.({ saturation: 1.12, tint: [1.04, 1.0, 1.06] }, { rate: 8 });
      this.world.postfx?.pulse?.('cut', 1);
    }

    if (this.phase === 'slow') {
      const u = Math.min(1, this.t / T.EASE_IN_SEC);
      this.timeScale = 1 + (T.SLOW_SCALE - 1) * u;
      this._aim(p, ball);
      const caught = p.hasBall;
      const lost = (ball.ownerId && ball.ownerId !== p.id) || !p.skillMove;
      if (caught || lost || this._slowT > T.MAX_SEC) {
        this.success = Boolean(caught);
        // met it: hold the slow motion a beat longer (the ball drops to his feet, he runs on); lost: leave now
        this.phase = this.success ? 'land' : 'out';
        this.t = 0;
        if (this.success) {
          this.onToast?.(t('Tęcza!'), 1400);
          this.world.triggerCrowdExcitement?.(0.8);
          this.onSuccess?.(p);
        }
      }
      this._slowT += d;
      return;
    }

    if (this.phase === 'land') {
      this.timeScale = T.SLOW_SCALE;
      this._aim(p, ball);
      if (this.t >= T.LAND_SEC) {
        this.phase = 'out';
        this.t = 0;
      }
      return;
    }

    if (this.phase === 'out') {
      const u = Math.min(1, this.t / T.EASE_OUT_SEC);
      this.timeScale = T.SLOW_SCALE + (1 - T.SLOW_SCALE) * u * u;
      this._aim(p, ball, u);
      if (u >= 1) this._finish(true);
    }
  }

  _pickSide(p) {
    const nx = -this._dir.y;
    const nz = this._dir.x;
    const score = (side) => {
      const cx = p.pos.x + nx * side * T.SIDE_DIST;
      const cz = p.pos.z + nz * side * T.SIDE_DIST;
      let blocked = 0;
      for (const o of this.engine.players) {
        if (o.id === p.id) continue;
        // distance from o to the segment camera -> player
        const sx = p.pos.x - cx;
        const sz = p.pos.z - cz;
        const L2 = sx * sx + sz * sz || 1;
        const k = Math.max(0, Math.min(0.85, ((o.pos.x - cx) * sx + (o.pos.z - cz) * sz) / L2));
        const d = Math.hypot(o.pos.x - (cx + sx * k), o.pos.z - (cz + sz * k));
        if (d < T.CLEAR_R) blocked += 1;
      }
      const inStands = Math.abs(cz) > 18 || Math.abs(cx) > 29 ? 0.5 : 0; // camera outside the pitch: a bit worse
      return blocked + inStands;
    };
    const a = score(1);
    const b = score(-1);
    if (a !== b) return a < b ? 1 : -1;
    return p.pos.z * nz + p.pos.x * nx > 0 ? -1 : 1;
  }

  /**
   * Side-on, low, slowly swinging round: frames the player and the ball over the defender. exit 0..1: the
   * camera backs off and climbs, the lens widens towards the game camera's (the hand-back is a glide).
   */
  _aim(p, ball, exit = 0) {
    const nx = -this._dir.y * this._side;
    const nz = this._dir.x * this._side;
    // focus between the player and the ball, leaning to the ball while it is high
    const bx = ball.pos.x;
    const by = ball.pos.y;
    const bz = ball.pos.z;
    // after the catch the shot is about him: the focus slides onto the player
    const wp = this.phase === 'slow' ? 0.45 : 0.8;
    const fx = p.pos.x * wp + bx * (1 - wp);
    const fz = p.pos.z * wp + bz * (1 - wp);
    const fy = Math.max(0.9, 0.7 + by * 0.55);
    const swing = Math.min(1, (this._slowT || 0) / T.MAX_SEC) * T.ORBIT_RAD - T.ORBIT_RAD * 0.5;
    const c = Math.cos(swing);
    const s = Math.sin(swing);
    // rotate the side offset round the vertical by `swing`
    const pose = this._pose;
    const ox = nx * c - nz * s;
    const oz = nx * s + nz * c;
    const target = this._look.set(fx, fy, fz);
    const e = exit * exit * (3 - 2 * exit);
    const dist = T.SIDE_DIST + T.PULL_BACK * e;
    const want = (this._want ||= new THREE.Vector3()).set(
      fx + ox * dist - this._dir.x * (1.2 + 2 * e),
      T.HEIGHT + by * 0.18 + T.RISE * e,
      fz + oz * dist - this._dir.y * (1.2 + 2 * e)
    );
    const gameFov = this.world.cameraController?._preCinematicFov ?? 44;
    pose.fov = T.FOV + (gameFov - T.FOV) * e;
    if (!this._camSet) {
      pose.position.copy(want);
      pose.lookAt.copy(target);
      this._camSet = true;
      this.world.cameraController?.setCinematic?.(pose);
    } else {
      pose.position.lerp(want, 0.2);
      pose.lookAt.lerp(target, 0.3);
    }
    this.world.postfx?.setFocus?.(target, 1);
  }

  /** glide: the game camera carries on from where the film camera is (no cut) */
  _finish(glide = false) {
    this.phase = 'idle';
    this.t = 0;
    this.timeScale = 1;
    this.playerId = null;
    this.world.hideDecor = false;
    const cc = this.world.cameraController;
    if (this._camSet && cc) {
      cc.setCinematic?.(null);
      if (glide && cc.currentPos && cc.currentLook) {
        cc.currentPos.copy(this._pose.position);
        cc.currentLook.copy(this._pose.lookAt);
        cc.snapNext = false;
      }
    }
    this._camSet = false;
    this.world.postfx?.setCinematic?.(null, { duration: 0.3 });
    this.world.postfx?.setGrade?.(null, { rate: 6 });
    this.world.postfx?.setFocus?.(null);
  }

  cancel() {
    if (this.phase === 'idle') return;
    this._finish();
  }

  dispose() {
    this.cancel();
    if (typeof window !== 'undefined' && window.__rainbowCam === this) delete window.__rainbowCam;
  }
}
