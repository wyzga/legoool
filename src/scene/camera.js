import * as THREE from 'three';

const MODES = ['broadcast', 'action', 'tactical'];

// Which long side of the pitch the match cameras sit on.
// -1 = North stand side (negative Z, looking toward +Z / South stand),
// +1 = South stand side (positive Z, looking toward -Z / North stand).
export const MATCH_CAMERA_SIDE = -1;

const MATCH_FOV = 44;
// Camera kick when a shot is struck (StadiumCameraController._updateShotKick)
const SHOT_KICK = Object.freeze({
  FROM_SPEED: 21, // ball pace (u/s) where the kick starts: a tap shot leaves at ~22...
  FULL_SPEED: 45, // ...a thunderbolt at ~46
  PUSH: 1.5, // peak shove along the shot (pitch units)
  PUNCH_FOV: 1.3, // peak punch-in (degrees of FOV)
  OMEGA: 10.5, // spring rate: peaks 1 / OMEGA s after the strike, gone in ~0.6 s
  OTHER_SIDE: 0.5, // share for a shot by the team the viewer does not control
});

export class StadiumCameraController {
  constructor(aspect = 16 / 9, { side = MATCH_CAMERA_SIDE } = {}) {
    this.camera = new THREE.PerspectiveCamera(MATCH_FOV, aspect, 0.25, 650);
    this.camera.position.set(-64, 57, -64);

    this.modeIndex = 1; // default: 'action' (Akcja) — the user's favourite
    this.draftMode = true;

    // Heavy, inertial follow: the framing focus is a critically damped spring that
    // trails the ball/player instead of snapping to every touch.
    this.focus = { x: 0, z: 0, ax: 0, az: 0, vx: 0, vz: 0, lead: 0, init: false };
    this.orbitAngle = -2.35;
    this.elapsed = 0;

    this.currentPos = new THREE.Vector3(-64, 57, -64);
    this.currentLook = new THREE.Vector3(0, 4.0, -2.0);
    this.desiredPos = new THREE.Vector3();
    this.desiredLook = new THREE.Vector3();

    this.goalFocusTimer = 0;
    this.goalFocusPos = new THREE.Vector3();

    this.shakeIntensity = 0;
    this.shakeTime = 0;
    // shot kick: offset o (units along dx, dz), time since the strike t (< 0 = at rest), strength 0..1
    this.kick = { o: 0, t: -1, dx: 0, dz: 0, gain: 0, wasShot: false };
    this._baseFov = MATCH_FOV;

    this.snapNext = true;
    this.side = side < 0 ? -1 : 1;
    this.shotProvider = null;
  }

  /** fn(matchState, dt) -> { pos, look, posRate?, lookRate? } | null frames the match camera; null = off. */
  setShotProvider(fn) {
    this.shotProvider = typeof fn === 'function' ? fn : null;
  }

  /** 'north' | 'south' — which stand the match cameras are mounted on. */
  get sideName() {
    return this.side < 0 ? 'north' : 'south';
  }

  /**
   * World-space XZ directions of the screen axes for the match cameras.
   * right: where screen-right points on the pitch; down: where screen-down
   * (toward the camera / near touchline) points. Used to keep player input
   * screen-relative regardless of which side the camera is on.
   */
  getScreenBasis() {
    return {
      right: { x: this.side, z: 0 },
      down: { x: 0, z: this.side },
    };
  }

  get mode() {
    return MODES[this.modeIndex];
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % MODES.length;
    return this.mode;
  }

  setMode(modeName) {
    const idx = MODES.indexOf(modeName);
    if (idx !== -1) this.modeIndex = idx;
    return this.mode;
  }

  setDraftMode(enabled) {
    const next = Boolean(enabled);
    if (this.draftMode !== next) {
      this.draftMode = next;
      this.goalFocusTimer = 0;
      // Smooth swoop into match camera instead of hard cut
      if (!next) {
        this.snapNext = false;
      }
    }
  }

  triggerGoalFocus(goalPos) {
    this.goalFocusTimer = 2.65;
    if (goalPos) {
      this.goalFocusPos.set(
        THREE.MathUtils.clamp(goalPos.x ?? 0, -31, 31),
        THREE.MathUtils.clamp(goalPos.y ?? 1.4, 0.6, 3.0),
        THREE.MathUtils.clamp(goalPos.z ?? 0, -10, 10)
      );
    } else {
      this.goalFocusPos.set(0, 1.4, 0);
    }
    this.addShake(0.48);
  }

  addShake(amount = 0.28) {
    this.shakeIntensity = Math.min(1.1, Math.max(this.shakeIntensity, amount));
  }

  setAspect(aspect) {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Cinematic override (pre-match intro). While set, update() just applies this pose:
   * { position: Vector3, lookAt: Vector3, fov?: number, roll?: number (radians) }.
   * The object is read every frame, so the caller may mutate it in place.
   * Pass null to hand control back; the game camera then snaps (no swoop) on its next update.
   */
  setCinematic(pose) {
    if (pose) {
      if (!this.cinematic) {
        // a shot kick still ringing must not leak its punch-in into the film camera (or come back after it)
        this.kick.o = 0;
        this.kick.t = -1;
        this._preCinematicFov = this._baseFov;
      }
      this.cinematic = pose;
      return;
    }
    if (!this.cinematic) return;
    this.cinematic = null;
    this.camera.fov = this._preCinematicFov ?? 44;
    this.camera.updateProjectionMatrix();
    this.goalFocusTimer = 0;
    this.shakeIntensity = 0;
    this.snapNext = true;
  }

  _applyCinematic() {
    const c = this.cinematic;
    const fov = Number.isFinite(c.fov) ? c.fov : this.camera.fov;
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(c.position);
    this.camera.lookAt(c.lookAt);
    if (c.roll) this.camera.rotateZ(c.roll);
  }

  update(matchState, dt) {
    if (this.cinematic) {
      this._applyCinematic();
      // a shot struck under the film camera is not a new strike when the match camera comes back
      this.kick.wasShot = Boolean(matchState?.ball?.shotInFlight);
      return;
    }
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.elapsed += step;

    // Engine-requested shake (saves, thunderbolt shots): MatchEngine bumps fx.shakeSeq per request
    const fx = matchState?.fx;
    if (fx && Number.isFinite(fx.shakeSeq)) {
      if (this._fxShakeSeq === undefined || fx.shakeSeq < this._fxShakeSeq) {
        this._fxShakeSeq = fx.shakeSeq; // new match / first frame: sync without shaking
      } else if (fx.shakeSeq > this._fxShakeSeq) {
        this._fxShakeSeq = fx.shakeSeq;
        this.addShake(fx.shake || 0.2);
      }
    }

    this._updateShotKick(this.draftMode ? null : matchState, step);

    if (this.goalFocusTimer > 0) {
      this.goalFocusTimer = Math.max(0, this.goalFocusTimer - step);
    }

    if (this.draftMode || !matchState) {
      // High elevated showcase orbit clearing all stadium roofs & floodlight masts
      this.orbitAngle += step * 0.11;
      const radius = 90 + Math.sin(this.elapsed * 0.22) * 3.5;
      const height = 56.5 + Math.sin(this.elapsed * 0.31) * 3.5;

      this.desiredPos.set(
        Math.cos(this.orbitAngle) * radius,
        height,
        Math.sin(this.orbitAngle) * radius * 0.92
      );
      this.desiredLook.set(0, 4.0, -2.0);

      const smooth = this.snapNext ? 1.0 : 1 - Math.exp(-2.8 * step);
      this.currentPos.lerp(this.desiredPos, smooth);
      this.currentLook.lerp(this.desiredLook, smooth);
      this.snapNext = false;
    } else {
      // All framing below is authored in a camera-side local frame where the
      // camera sits at +Z. 'side' mirrors Z into world space (side = -1 -> North).
      const side = this.side;
      const ball = matchState.ball?.pos || { x: 0, y: 0.44, z: 0 };
      let focusX = ball.x || 0;
      let focusZ = (ball.z || 0) * side;

      // Blend with controlled Red player for crisp spatial awareness
      const players = matchState.players || [];
      const controlled = players.find((p) => p.isControlled || p.id === matchState.controlledId);
      if (controlled?.pos) {
        focusX = focusX * 0.68 + controlled.pos.x * 0.32;
        focusZ = focusZ * 0.70 + controlled.pos.z * side * 0.30;
      }

      const mode = this.mode;

      // Inertia: spring the focus toward its target (omega = stiffness; lower = lazier camera)
      const f = this.focus;
      if (!f.init || this.snapNext) {
        f.x = focusX;
        f.z = focusZ;
        f.vx = 0;
        f.vz = 0;
        f.lead = 0;
        f.ax = focusX;
        f.az = focusZ;
        f.init = true;
      } else {
        // Dead zone: small touches / jostling inside it don't move the camera at all (no idle drift);
        // beyond it the anchor is dragged along by the excess only.
        const DZX = 1.4;
        const DZZ = 0.9;
        const ex = focusX - f.ax;
        const ez = focusZ - f.az;
        if (Math.abs(ex) > DZX) f.ax += ex - Math.sign(ex) * DZX;
        if (Math.abs(ez) > DZZ) f.az += ez - Math.sign(ez) * DZZ;
        // Critically damped spring toward the anchor: still weighty, but settles quickly (no float)
        const omega = mode === 'tactical' ? 2.6 : mode === 'action' ? 3.2 : 2.9;
        const k = omega * omega;
        const c = 2 * omega;
        f.vx += (k * (f.ax - f.x) - c * f.vx) * step;
        f.vz += (k * (f.az - f.z) - c * f.vz) * step;
        f.x += f.vx * step;
        f.z += f.vz * step;
        f.lead += ((controlled?.vel?.x || 0) * 0.18 - f.lead) * (1 - Math.exp(-2.4 * step));
      }
      focusX = f.x;
      focusZ = f.z;
      let camX = 0;
      let camY = 22.0;
      let camZ = 34.5;
      let lookX = focusX;
      let lookY = 1.0;
      let lookZ = focusZ * 0.48;

      if (this.goalFocusTimer > 0 || matchState.phase === 'goal') {
        const gx = this.goalFocusPos.x || Math.sign(ball.x || 1) * 28;
        const gz = (this.goalFocusPos.z || 0) * side;
        const inward = gx >= 0 ? -1 : 1;
        camX = gx + inward * 15.5;
        camY = 12.0;
        camZ = gz * 0.5 + 19.5;
        lookX = gx * 0.92;
        lookY = 1.6;
        lookZ = gz * 0.5;
      } else if (mode === 'broadcast') {
        // Wide TV night broadcast angle framing the pitch with the opposite stand, scoreboard & floodlights behind
        const boxZoom = Math.max(0, (Math.abs(focusX) - 16) / 14);
        camX = THREE.MathUtils.clamp(focusX * 0.68, -17.5, 17.5);
        camY = 22.2 - boxZoom * 2.4;
        camZ = 34.8 + focusZ * 0.22 - boxZoom * 3.0;
        lookX = THREE.MathUtils.clamp(focusX * 0.86, -24.5, 24.5);
        lookY = 1.1;
        lookZ = THREE.MathUtils.clamp(focusZ * 0.44 - 1.4, -11.5, 8.5);
      } else if (mode === 'action') {
        const leadX = this.focus.lead;
        // sit a little behind the play from the human side's point of view (ends change at half time)
        const attackX = matchState.attackDir?.red ?? 1;
        camX = THREE.MathUtils.clamp(focusX * 0.86 - 3.5 * attackX, -24.5, 24.5);
        camY = 15.5;
        camZ = 23.5 + focusZ * 0.34;
        lookX = THREE.MathUtils.clamp(focusX + leadX, -28, 28);
        lookY = 1.1;
        lookZ = THREE.MathUtils.clamp(focusZ * 0.62, -13, 13);
      } else {
        // tactical high angle — unobstructed thanks to the camera-side stadium cutaway
        camX = THREE.MathUtils.clamp(focusX * 0.36, -11.5, 11.5);
        camY = 41.5;
        camZ = 27.5 + focusZ * 0.14;
        lookX = THREE.MathUtils.clamp(focusX * 0.46, -15, 15);
        lookY = 0.0;
        lookZ = THREE.MathUtils.clamp(focusZ * 0.22, -6, 6);
      }

      this.desiredPos.set(camX, camY, camZ * side);
      this.desiredLook.set(lookX, lookY, lookZ * side);

      // External shot (goal celebrations): { pos, look, posRate?, lookRate? } replaces the framing
      const shot = this.shotProvider ? this.shotProvider(matchState, step) : null;
      if (shot) {
        this.desiredPos.copy(shot.pos);
        this.desiredLook.copy(shot.look);
      }

      const posRate = shot?.posRate ?? (this.goalFocusTimer > 0 ? 4.2 : mode === 'action' ? 5.2 : 4.6);
      const lookRate = shot?.lookRate ?? (this.goalFocusTimer > 0 ? 6.0 : 6.8);
      const posAlpha = this.snapNext ? 1.0 : 1 - Math.exp(-posRate * step);
      const lookAlpha = this.snapNext ? 1.0 : 1 - Math.exp(-lookRate * step);

      this.currentPos.lerp(this.desiredPos, posAlpha);
      this.currentLook.lerp(this.desiredLook, lookAlpha);
      this.snapNext = false;
    }

    // Damped micro screen-shake
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeIntensity > 0.002) {
      this.shakeTime += step * 44;
      sx = Math.sin(this.shakeTime * 1.17) * this.shakeIntensity * 0.65;
      sy = Math.cos(this.shakeTime * 1.53) * this.shakeIntensity * 0.55;
      sz = Math.sin(this.shakeTime * 0.91) * this.shakeIntensity * 0.4;
      this.shakeIntensity *= Math.exp(-5.4 * step);
    } else {
      this.shakeIntensity = 0;
    }

    // Shot kick: the whole view is thrown along the shot and springs back (see _updateShotKick)
    const kx = this.kick.dx * this.kick.o;
    const kz = this.kick.dz * this.kick.o;

    this.camera.position.set(
      this.currentPos.x + sx + kx,
      this.currentPos.y + sy,
      this.currentPos.z + sz + kz
    );
    this.camera.lookAt(
      this.currentLook.x + sx * 0.35 + kx,
      this.currentLook.y + sy * 0.25,
      this.currentLook.z + kz
    );
  }

  /**
   * Camera kick on a struck shot: the instant the engine ball goes shotInFlight (offline state, online
   * snapshot alike) the view is pushed along the shot by up to SHOT_KICK.PUSH units with a small punch-in,
   * then springs back within ~0.5 s. Scales with the ball's pace; half as strong for the other side's shots.
   * An impulse on top of the framing: the follow logic never sees it.
   */
  _updateShotKick(matchState, step) {
    const k = this.kick;
    const ball = matchState?.ball;
    const shot = Boolean(ball?.shotInFlight);
    if (shot && !k.wasShot && ball.vel) {
      const hs = Math.hypot(ball.vel.x, ball.vel.z);
      const u = THREE.MathUtils.smoothstep(hs, SHOT_KICK.FROM_SPEED, SHOT_KICK.FULL_SPEED);
      if (u > 0.02) {
        const players = matchState.players || [];
        const mine = players.find((p) => p.isControlled || p.id === matchState.controlledId)?.team;
        const gain = u * (mine && ball.lastTouchTeam && ball.lastTouchTeam !== mine ? SHOT_KICK.OTHER_SIDE : 1);
        k.dx = ball.vel.x / hs;
        k.dz = ball.vel.z / hs;
        k.gain = gain;
        k.t = 0;
      }
    }
    k.wasShot = shot;
    if (k.t < 0) return;
    // a critically damped spring struck from rest, in closed form (frame-rate independent):
    // shape = s * e^(1 - s), s = OMEGA * t: 0 -> 1 at t = 1 / OMEGA -> 0
    k.t += step;
    const s = SHOT_KICK.OMEGA * k.t;
    const shape = s < 9 ? s * Math.exp(1 - s) : 0;
    if (shape === 0) k.t = -1;
    k.o = SHOT_KICK.PUSH * k.gain * shape;
    const fov = this._baseFov - SHOT_KICK.PUNCH_FOV * k.gain * shape; // the punch-in rides the same curve
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
