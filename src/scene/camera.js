import * as THREE from 'three';
import { createLiveCam, liveFrame } from './liveCamera.js'; // KAMERA „NA ŻYWO”

export const MODES = ['broadcast', 'live', 'action', 'tactical', 'pitch', 'top'];

// Which long side of the pitch the match cameras sit on.
// -1 = North stand side (negative Z, looking toward +Z / South stand),
// +1 = South stand side (positive Z, looking toward -Z / North stand).
export const MATCH_CAMERA_SIDE = -1;

const MATCH_FOV = 44;
const TENSION_ZOOM_RATE = 1.4; // 1/s: the close-finish push in eases over ~1.5 s (closingTension.js)
const GLIDE_OUT_SEC = 1.1; // setCinematic(null, { glide: true }): ease out of the film pose over this
// Camera kick when a shot is struck (StadiumCameraController._updateShotKick)
const SHOT_KICK = Object.freeze({
  FROM_SPEED: 21, // ball pace (u/s) where the kick starts: a tap shot leaves at ~22...
  FULL_SPEED: 45, // ...a thunderbolt at ~46
  PUSH: 1.5, // peak shove along the shot (pitch units)
  PUNCH_FOV: 1.3, // peak punch-in (degrees of FOV)
  OMEGA: 10.5, // spring rate: peaks 1 / OMEGA s after the strike, gone in ~0.6 s
  OTHER_SIDE: 0.5, // share for a shot by the team the viewer does not control
});

// 'pitch' (Murawa): a low camera on the grass behind the human's player, looking down the pitch at the goal
// he attacks, like the goal replays. Stays behind both him and the ball so neither leaves the shot; the
// arrows / stick follow it (screen-up = toward that goal). Depth of field on the ball (postfx.js).
const PITCH_CAM = Object.freeze({
  BACK: 7.2, // metres behind the rearmost of him / the ball...
  BACK_SPREAD: 0.38, // ...plus this per metre between them (up to SPREAD_MAX)
  HEIGHT: 2.9, // lens height...
  HEIGHT_SPREAD: 0.13, // ...plus this per metre between them
  SPREAD_MAX: 20,
  LOOK_AHEAD: 2.6, // look this far ahead of the player / ball blend toward the goal
  LOOK_BALL: 0.5, // share of the ball in where it looks (rest: the player)
  LOOK_Y: 0.55, // aimed low: he stands in the upper half of the picture, clear of the HUD
  SIDE_BALL: 0.3, // share of the ball in the lens' lateral position
  MAX_X: 33.0, // behind the goal line at most this far (back of the net 32.4, boards 33.54)
  MAX_Z: 21.0, // touchline boards at 21.74
  // near the goal line it slides out past the post instead of filming through the goal frame and net
  GOAL_SLIDE_FROM: 23.5, // |x| where the slide starts (a long ramp: a gentle sideways drift)...
  GOAL_SLIDE_TO: 30.0, // ...and where it is at least GOAL_CLEAR_Z off the centre line
  GOAL_CLEAR_Z: 8.0, // goal half width 3.8 + side net + room to look past the frame
  FOV_MIN: 46, // vertical FOV, opened up so both stay in frame
  FOV_MAX: 64,
  FOV_MARGIN: 0.32, // extra horizontal angle (rad) around the two
  // Smoothness: everything rides critically damped springs (no lerp: a lerp starts moving at full speed
  // the frame the target jumps, e.g. control passing to the receiver 20 m away). The man and the ball are
  // springs, the lens and its aim are springs on top. The springs' lag on a steady run is fed forward
  // (velocity lead), so a sprinting man does not drift away from the lens.
  MAN_OMEGA: 3.6, // 1/s: a control switch glides over in ~1 s
  BALL_OMEGA: 4.5,
  BALL_LEAD_SPEED: 11, // ball pace (m/s) fed forward at most: a dribble yes, a shot no
  CAM_OMEGA: 6.5,
  LOOK_OMEGA: 7.5,
  FOV_OMEGA: 3.0,
  ENTRY_SEC: 1.3, // switching to this camera / back after a goal: springs ease up from soft over this
  ENTRY_OMEGA_K: 0.35, // ...starting at this share of their stiffness
  SHAKE_K: 0.3, // screen shake / shot kick are in metres: a lens 3 m off the grass feels them far more
  KICK_K: 0.5,
});

// 'top' (Z góry): the old-school top-down view of the 2D arcade footie games. High over the ball, the pitch
// standing up the screen (the human's side attacks up the screen; ends change at half time with a cut), a
// narrow lens so it reads almost flat, a tight follow of the ball. The arrows / stick follow it (screen-up =
// toward the goal he attacks), like the 'pitch' camera.
const TOP_CAM = Object.freeze({
  HEIGHT: 42, // lens height over the grass...
  BACK: 13, // ...and this far behind the framed point (down the screen): ~73° down, nearly straight down
  FOV: 32, // vertical FOV: ~26 m of pitch length on screen, the whole width (38 m) on 16:9
  LEAD: 0.22, // s of ball travel framed ahead (capped at LEAD_SPEED): a long ball does not leave the picture
  LEAD_SPEED: 14,
  OMEGA: 4.2, // 1/s: the framed point's spring (tighter than the TV cameras: the ball stays near the centre)
  MAX_X: 23, // the framed point stays this far from the centre spot along the pitch (goal line at 30)...
  MAX_Z: 5, // ...and across it (touchline at 19)
});

// DŁUGA PIŁKA: a long ball in flight (a keeper's punt / goal kick, a long pass, not a shot) under the TV cameras
// (Transmisja, Akcja, Taktyczna): the framing leads the ball along its flight, leans less on the man the human
// controls (he is left behind) and its springs stiffen, so the picture keeps up with the ball instead of trailing it.
const LONG_BALL = Object.freeze({
  FROM: 13, // free ball pace (m/s, along the grass) where it starts...
  TO: 21, // ...and is in full
  LEAD_SEC: 0.32, // framed this far ahead along the flight...
  LEAD_MAX: 7.5, // ...at most (m)
  MAN_K: 0.75, // share of the controlled man's weight taken off
  OMEGA_K: 0.7, // focus spring stiffer by this share
  RATE_K: 0.6, // lens / aim follow faster by this share
  IN_RATE: 9, // 1/s: how fast it takes over (the strike)...
  OUT_RATE: 2.2, // ...and lets go (the ball is controlled / dies)
});

/** Critically damped spring, exact step (frame-rate independent). s: { x, v } scalar state. */
function springTo(s, target, omega, dt) {
  const e = Math.exp(-omega * dt);
  const d = s.x - target;
  const t1 = (s.v + omega * d) * dt;
  s.x = target + (d + t1) * e;
  s.v = (s.v - omega * t1) * e;
}

// ---------------------------------------------------------------------------------------------------------
// POWTÓRKA: the angles the viewer can pick during a goal replay (C / the pad's camera button / the on-screen
// button; game/replay.js). 'auto' keeps the replay's own TV cut (stand -> behind the net -> slow motion).
// 'tv' and 'behind' are the replay's own angles held for the whole replay; 'post' and 'ball' are worked out
// here by replayAngle().
// ---------------------------------------------------------------------------------------------------------
export const REPLAY_CAMERAS = Object.freeze(['auto', 'tv', 'behind', 'post', 'ball']);

export const REPLAY_ANGLE_TUNING = Object.freeze({
  POST_HEIGHT: 0.38, // the lens at the foot of the post, just inside the pitch
  POST_IN: 0.35, // in front of the goal line
  POST_OUT: 0.55, // beyond the post, out from the goal mouth
  POST_FOV: [24, 62],
  BALL_BACK: 4.6, // behind the ball (towards its own half) …
  BALL_SIDE: 2.2, // … a little to the broadcast side …
  BALL_HEIGHT: 1.9, // … at a minifig's head height
  BALL_LEAD: 1.6, // looks this far ahead of the ball, towards the goal
  BALL_FOV: 36,
});

/**
 * One of the viewer-picked replay angles that is not one of the replay's own ('post' | 'ball').
 * ctx: { look: {x,y,z} (the eased play head), ball: {x,y,z}, sign (the goal being attacked: ±1), goalPos: {x,y,z},
 * side (broadcast side: ±1), aspect, halfLength, halfWidth, goalHalfWidth }. Writes outPos / outLook (THREE.Vector3)
 * and returns { fov, rate } or null for a mode it does not draw.
 */
export function replayAngle(mode, ctx, outPos, outLook) {
  const A = REPLAY_ANGLE_TUNING;
  const { look, ball, sign, goalPos, side = -1, aspect = 16 / 9, halfLength: HL, halfWidth: HW, goalHalfWidth: GHW } = ctx;
  if (mode === 'post') {
    // the post the ball went in further from: the view goes across the goal mouth and out to the play
    const pz = (goalPos.z >= 0 ? -1 : 1) * (GHW + A.POST_OUT);
    outPos.set(sign * (HL - A.POST_IN), A.POST_HEIGHT, pz);
    // never look back over the goal line
    const lx = sign > 0 ? Math.min(look.x, HL - 1.2) : Math.max(look.x, -HL + 1.2);
    outLook.set(lx, THREE.MathUtils.clamp(look.y * 0.7 + 0.45, 0.4, 3.2), look.z);
    const d = Math.max(2, Math.hypot(outLook.x - outPos.x, outLook.z - outPos.z));
    const width = 5 + 0.55 * d;
    const hfov = 2 * Math.atan(width / 2 / d);
    const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect)), A.POST_FOV[0], A.POST_FOV[1]);
    return { fov, rate: 3.4 };
  }
  if (mode === 'ball') {
    // over the shoulder of the play: behind the ball on its way to the goal, close, low
    const bx = THREE.MathUtils.clamp(ball.x - sign * A.BALL_BACK, -HL - 2, HL + 2);
    const bz = THREE.MathUtils.clamp(ball.z + side * A.BALL_SIDE, -HW - 2, HW + 2);
    outPos.set(bx, Math.max(A.BALL_HEIGHT, ball.y * 0.6 + 1.2), bz);
    outLook.set(ball.x + sign * A.BALL_LEAD, THREE.MathUtils.clamp(ball.y * 0.8 + 0.4, 0.4, 3.5), ball.z * 0.9 + goalPos.z * 0.1);
    return { fov: A.BALL_FOV, rate: 5.5 };
  }
  return null;
}

export class StadiumCameraController {
  constructor(aspect = 16 / 9, { side = MATCH_CAMERA_SIDE } = {}) {
    this.camera = new THREE.PerspectiveCamera(MATCH_FOV, aspect, 0.25, 650);
    this.camera.position.set(-64, 57, -64);

    this.modeIndex = MODES.indexOf('live'); // default: „Na żywo” (liveCamera.js); „Akcja” is one press further
    this._live = createLiveCam();
    this.liveSway = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 0 : 1;
    this._roll = 0;
    this.draftMode = true;

    // Heavy, inertial follow: the framing focus is a critically damped spring that
    // trails the ball/player instead of snapping to every touch.
    this.focus = { x: 0, z: 0, ax: 0, az: 0, vx: 0, vz: 0, lead: 0, init: false };
    this._long = 0; // DŁUGA PIŁKA: 0..1, eased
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
    this.kick = { o: 0, t: -1, dx: 0, dz: 0, gain: 0, wasShot: false, punch: 0 };
    // ZŁOTY WOLEJ: a very short punch (impulse()): offset along dx, dz (+ a dip), t counts up to dur
    this.punch = { t: -1, dur: 0.035, dx: 0, dz: 0, amp: 0 };
    this._baseFov = MATCH_FOV;

    this.snapNext = true;
    this.side = side < 0 ? -1 : 1;
    this.shotProvider = null;

    // 'pitch' camera: which way it looks (+1 = toward +X), the DOF focus (the ball) and
    // whether its framing is on screen this frame (not a goal focus / celebration / draft)
    this.pitchAxis = 1;
    this.pitchFocus = new THREE.Vector3(0, 1.1, 0);
    this.pitchActive = false;
    this._pitchFov = PITCH_CAM.FOV_MIN;
    // spring states: man, ball (x, z), lens + aim (x, y, z), fov
    const sp = () => ({ x: 0, v: 0 });
    this._ps = { mx: sp(), mz: sp(), bx: sp(), bz: sp(), cx: sp(), cy: sp(), cz: sp(), lx: sp(), ly: sp(), lz: sp(), fov: sp() };
    this._pitchEntry = 0;
    // 'top' camera: screen-up along (topAxis, 0, 0); its framed point (world x, z) rides a spring
    this.topAxis = 1;
    this.topActive = false;
    this._top = { x: sp(), z: sp(), init: false };
    // KOŃCÓWKA NA STYKU: wanted FOV share to take off (0..~0.06) and the eased value in use
    this.tensionZoom = 0;
    this._tz = 0;
  }

  /** KOŃCÓWKA NA STYKU (game/closingTension.js): narrow the match FOV by this share (eased, 0 = off). */
  setTensionZoom(k) {
    this.tensionZoom = Math.min(0.12, Math.max(0, Number(k) || 0));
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
    const steer = this.cinematic?.steer;
    if (steer && Number.isFinite(steer.x) && Number.isFinite(steer.z)) {
      // a film camera the human plays under (our throw-in / corner, setPieceHud): screen-up = steer
      const l = Math.hypot(steer.x, steer.z) || 1;
      const fx = steer.x / l;
      const fz = steer.z / l;
      return { right: { x: -fz, z: fx }, down: { x: -fx, z: -fz } };
    }
    if ((this.mode === 'pitch' || this.mode === 'top') && !this.draftMode) {
      // looking along (axis, 0, 0): screen-right is (0, 0, axis), screen-down back toward the lens
      const a = this.mode === 'top' ? this.topAxis : this.pitchAxis;
      return { right: { x: 0, z: a }, down: { x: -a, z: 0 } };
    }
    return this.getSideBasis();
  }

  /**
   * The minimap's basis: the pitch the way the stands see it, except under the top-down camera, where the
   * map stands up like the picture (our goal at the bottom).
   */
  getMapBasis() {
    if (this.mode === 'top' && !this.draftMode) {
      const a = this.topAxis;
      return { right: { x: 0, z: a }, down: { x: -a, z: 0 } };
    }
    return this.getSideBasis();
  }

  /** The side cameras' basis whatever the mode (the minimap keeps the pitch the way the stands see it). */
  getSideBasis() {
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

  /**
   * A short jolt (PRAWIE GOL, game/nearMiss.js): the view is thrown along (dx, dz) and springs back, the
   * shot kick's spring (_updateShotKick) with its punch-in; gain 0..1 of the kick's push. Not in a film camera.
   */
  jolt(dx, dz, gain = 0.6) {
    if (this.cinematic) return;
    const l = Math.hypot(dx || 0, dz || 0);
    if (l < 1e-3) return;
    this.kick.dx = dx / l;
    this.kick.dz = dz / l;
    this.kick.gain = Math.max(this.kick.t >= 0 ? this.kick.gain : 0, Math.min(1, gain));
    this.kick.t = 0;
  }

  /**
   * A very short, crisp camera punch (ZŁOTY WOLEJ, game/goldenVolley.js): the view is knocked amp units along
   * (dx, dz) with a small dip and is back in place after `sec` (~35 ms, real time). This device's picture
   * only: nothing reaches the engine, the match clock or the online sync. Not in a film camera.
   */
  impulse(dx, dz, amp = 0.22, sec = 0.035) {
    if (this.cinematic) return;
    const l = Math.hypot(dx || 0, dz || 0);
    const p = this.punch;
    p.dx = l > 1e-3 ? dx / l : 0;
    p.dz = l > 1e-3 ? dz / l : 0;
    p.amp = Math.max(0, amp);
    p.dur = Math.max(0.016, sec);
    p.t = 0;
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
   * Pass null to hand control back; the game camera then snaps (no swoop) on its next update,
   * or with { glide: true } eases out of the film pose (GLIDE_OUT_SEC). The 'pitch' camera always glides.
   */
  setCinematic(pose, { glide = false } = {}) {
    if (pose) {
      if (!this.cinematic) {
        // a shot kick still ringing must not leak its punch-in into the film camera (or come back after it)
        this.kick.o = 0;
        this.kick.t = -1;
        this.kick.punch = 0;
        this._preCinematicFov = this._baseFov;
      }
      this.cinematic = pose;
      return;
    }
    if (!this.cinematic) return;
    this.cinematic = null;
    this.goalFocusTimer = 0;
    this.shakeIntensity = 0;
    if (this.mode === 'pitch' && !this.draftMode) {
      // the low pitch camera glides out of the film camera's pose (set pieces, replays) instead of cutting:
      // its springs take over from here at rest (_pitchSpring), the FOV eases from the film one
      this.currentPos.copy(this.camera.position);
      this.camera.getWorldDirection(this._dirTmp || (this._dirTmp = new THREE.Vector3()));
      this.currentLook.copy(this.camera.position).addScaledVector(this._dirTmp, 12);
      this.pitchActiveLast = false;
      this.pitchActive = false;
      return;
    }
    if (glide && !this.draftMode) {
      // the follow lerps start from the film pose with their rates ramped up from 0 (no jolt), the FOV eases
      this.currentPos.copy(this.camera.position);
      this.camera.getWorldDirection(this._dirTmp || (this._dirTmp = new THREE.Vector3()));
      this.currentLook.copy(this.camera.position).addScaledVector(this._dirTmp, 12);
      this._glideOut = { t: 0, fov: this.camera.fov };
      return;
    }
    this._glideOut = null;
    this.camera.fov = this._preCinematicFov ?? 44;
    this.camera.updateProjectionMatrix();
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
    let baseFov = MATCH_FOV;
    const snapped = this.snapNext;
    this.pitchActive = false;
    this._roll = 0; // (the live operator's hands)
    const topWas = this.topActive;
    this.topActive = false;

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
      const players = matchState.players || [];
      const mode = this.mode;
      // DŁUGA PIŁKA: how much a long free ball in flight drives the framing (0..1, eased)
      const bv = matchState.ball?.vel;
      const longOn = bv && matchState.phase === 'playing' && !matchState.ball?.shotInFlight && !players.some((p) => p.hasBall);
      const longWant = longOn ? THREE.MathUtils.smoothstep(Math.hypot(bv.x, bv.z), LONG_BALL.FROM, LONG_BALL.TO) : 0;
      this._long += (longWant - this._long) * (1 - Math.exp(-(longWant > this._long ? LONG_BALL.IN_RATE : LONG_BALL.OUT_RATE) * step));
      if (this.snapNext) this._long = longWant;
      const lk = this._long;
      let leadX = 0;
      let leadZ = 0;
      if (lk > 0.001 && bv) {
        const hs = Math.hypot(bv.x, bv.z) || 1;
        const lead = Math.min(hs * LONG_BALL.LEAD_SEC, LONG_BALL.LEAD_MAX) * lk;
        leadX = (bv.x / hs) * lead;
        leadZ = (bv.z / hs) * lead;
      }
      let focusX = (ball.x || 0) + leadX;
      let focusZ = ((ball.z || 0) + leadZ) * side;

      // Blend with controlled Red player for crisp spatial awareness
      // (MECZ WE DWÓCH: two players on one screen, the ball alone, neither one favoured)
      const controlled = matchState.localVersus ? null : players.find((p) => p.isControlled || p.id === matchState.controlledId);
      if (controlled?.pos) {
        const manK = 1 - LONG_BALL.MAN_K * lk;
        const wx = 0.32 * manK;
        const wz = 0.30 * manK;
        focusX = focusX * (1 - wx) + controlled.pos.x * wx;
        focusZ = focusZ * (1 - wz) + controlled.pos.z * side * wz;
      }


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
        const omega = (mode === 'tactical' ? 2.6 : mode === 'live' ? 3.6 : mode === 'action' ? 3.2 : 2.9) * (1 + LONG_BALL.OMEGA_K * lk);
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

      if (mode === 'top') {
        // world coordinates here, like 'pitch' (the side mirror below is undone); it stays up over the goal too
        const tf = this._topFrame(matchState, controlled, step, topWas);
        camX = tf.camX;
        camY = tf.camY;
        camZ = tf.camZ * side;
        lookX = tf.lookX;
        lookY = tf.lookY;
        lookZ = tf.lookZ * side;
      } else if (this.goalFocusTimer > 0 || matchState.phase === 'goal') {
        const gx = this.goalFocusPos.x || Math.sign(ball.x || 1) * 28;
        const gz = (this.goalFocusPos.z || 0) * side;
        const inward = gx >= 0 ? -1 : 1;
        camX = gx + inward * 15.5;
        camY = 12.0;
        camZ = gz * 0.5 + 19.5;
        lookX = gx * 0.92;
        lookY = 1.6;
        lookZ = gz * 0.5;
      } else if (mode === 'pitch') {
        // world coordinates here; the side mirror below is undone (side * side = 1)
        const pf = this._pitchFrame(matchState, controlled, ball, step);
        camX = pf.camX;
        camY = pf.camY;
        camZ = pf.camZ * side;
        lookX = pf.lookX;
        lookY = pf.lookY;
        lookZ = pf.lookZ * side;
      } else if (mode === 'live') {
        const lf = liveFrame(
          this._live,
          {
            state: matchState, ball, controlled, long: lk,
            shared: Boolean(matchState.localVersus || matchState.mayhem), // (Rozwałka: a second ball may be about)
            side, focusX, focusZ, runLead: this.focus.lead,
            attackX: matchState.attackDir?.red ?? 1, attackDir: matchState.attackDir,
            aspect: this.camera.aspect, snap: this.snapNext, sway: this.liveSway,
          },
          step
        );
        camX = lf.camX;
        camY = lf.camY;
        camZ = lf.camZ;
        lookX = lf.lookX;
        lookY = lf.lookY;
        lookZ = lf.lookZ;
        baseFov = lf.fov;
        this._roll = lf.roll;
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
        baseFov = MATCH_FOV;
        this._roll = 0;
      }

      const pitchOn = mode === 'pitch' && !shot && !(this.goalFocusTimer > 0 || matchState.phase === 'goal');
      if (pitchOn) {
        this.pitchActive = true;
        baseFov = this._pitchFov;
      }
      const topOn = mode === 'top' && !shot;
      if (topOn) {
        this.topActive = true;
        baseFov = TOP_CAM.FOV;
      }
      // (the 'top' framing is already sprung in _topFrame: the lens follows it almost rigidly)
      const longRate = shot || topOn || this.goalFocusTimer > 0 ? 1 : 1 + LONG_BALL.RATE_K * lk;
      const posRate = shot?.posRate ?? (topOn ? 14 : this.goalFocusTimer > 0 ? 4.2 : mode === 'live' ? 6 : mode === 'action' ? 5.2 : 4.6) * longRate;
      const lookRate = shot?.lookRate ?? (topOn ? 14 : this.goalFocusTimer > 0 ? 6.0 : 6.8) * longRate;
      if (pitchOn) {
        this._pitchSpring(step);
      } else {
        const ramp = this._glideOut ? THREE.MathUtils.smoothstep(this._glideOut.t, 0, GLIDE_OUT_SEC) : 1;
        const posAlpha = this.snapNext ? 1.0 : 1 - Math.exp(-posRate * ramp * step);
        const lookAlpha = this.snapNext ? 1.0 : 1 - Math.exp(-lookRate * ramp * step);
        this.currentPos.lerp(this.desiredPos, posAlpha);
        this.currentLook.lerp(this.desiredLook, lookAlpha);
      }
      this.snapNext = false;
    }

    // „Na żywo”: the lens zooms with the play; into and out of a celebration it eases, like the lens itself moves
    if (this.mode === 'live' && !this.draftMode && matchState) {
      this._liveFov = this._liveFov == null || snapped ? baseFov : this._liveFov + (baseFov - this._liveFov) * (1 - Math.exp(-6 * step));
      baseFov = this._liveFov;
    } else this._liveFov = null;
    // base FOV (the pitch camera opens up to keep the man and the ball in) minus the shot kick's punch-in
    const go = this._glideOut;
    if (go) {
      go.t += step;
      if (go.t >= GLIDE_OUT_SEC || this.snapNext || this.cinematic) this._glideOut = null;
      else baseFov = THREE.MathUtils.lerp(go.fov, baseFov, THREE.MathUtils.smootherstep(go.t, 0, GLIDE_OUT_SEC));
    }
    // KOŃCÓWKA NA STYKU (game/closingTension.js): a slow, slight push in while a close finish is played out in
    // a penalty area (the lens only: the screen basis, the input and the match never see it)
    const tzWant = this.draftMode ? 0 : this.tensionZoom;
    this._tz += (tzWant - this._tz) * (1 - Math.exp(-TENSION_ZOOM_RATE * step));
    if (this._tz > 1e-4) baseFov *= 1 - this._tz;
    this._baseFov = baseFov;
    const fov = baseFov - this.kick.punch;
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.pitchActiveLast = this.pitchActive;

    // Damped micro screen-shake
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeIntensity > 0.002) {
      this.shakeTime += step * 44;
      const amp = this.shakeIntensity * (this.pitchActive ? PITCH_CAM.SHAKE_K : 1);
      sx = Math.sin(this.shakeTime * 1.17) * amp * 0.65;
      sy = Math.cos(this.shakeTime * 1.53) * amp * 0.55;
      sz = Math.sin(this.shakeTime * 0.91) * amp * 0.4;
      this.shakeIntensity *= Math.exp(-5.4 * step);
    } else {
      this.shakeIntensity = 0;
    }

    // Shot kick: the whole view is thrown along the shot and springs back (see _updateShotKick)
    const kk = this.pitchActive ? PITCH_CAM.KICK_K : 1;
    let kx = this.kick.dx * this.kick.o * kk;
    let kz = this.kick.dz * this.kick.o * kk;
    // impulse(): a half sine over its ~35 ms (real time), then nothing
    const pu = this.punch;
    if (pu.t >= 0) {
      pu.t += dt || 0.016;
      if (pu.t >= pu.dur) pu.t = -1;
      else {
        const a = Math.sin((Math.PI * pu.t) / pu.dur) * pu.amp * kk;
        kx += pu.dx * a;
        kz += pu.dz * a;
        sy -= a * 0.45;
      }
    }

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
    if (this._roll) this.camera.rotateZ(this._roll);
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
    if (k.t < 0) {
      k.punch = 0;
      return;
    }
    // a critically damped spring struck from rest, in closed form (frame-rate independent):
    // shape = s * e^(1 - s), s = OMEGA * t: 0 -> 1 at t = 1 / OMEGA -> 0
    k.t += step;
    const s = SHOT_KICK.OMEGA * k.t;
    const shape = s < 9 ? s * Math.exp(1 - s) : 0;
    if (shape === 0) k.t = -1;
    k.o = SHOT_KICK.PUSH * k.gain * shape;
    k.punch = SHOT_KICK.PUNCH_FOV * k.gain * shape; // the punch-in rides the same curve (applied in update)
  }

  /**
   * 'top' framing in world coordinates: the ball (a little of the controlled man, a little ahead along the
   * ball's run) on a spring, clamped inside the pitch, the lens high behind it along the human's attack
   * direction. Also sets topAxis (screen basis).
   */
  _topFrame(matchState, controlled, step, wasActive) {
    const T = TOP_CAM;
    const S = this._top;
    const team = matchState.localVersus ? 'red' : controlled?.team || 'red';
    const axis = (matchState.attackDir?.[team] ?? 1) < 0 ? -1 : 1;
    let reset = !wasActive || this.snapNext || !S.init;
    if (axis !== this.topAxis) {
      this.topAxis = axis;
      reset = true; // ends changed (half time): cut, do not swing round over the pitch
      this.snapNext = true;
    }
    const b = matchState.ball?.pos || { x: 0, z: 0 };
    let bvx = matchState.ball?.vel?.x || 0;
    let bvz = matchState.ball?.vel?.z || 0;
    const bsp = Math.hypot(bvx, bvz);
    if (bsp > T.LEAD_SPEED) {
      bvx *= T.LEAD_SPEED / bsp;
      bvz *= T.LEAD_SPEED / bsp;
    }
    let tx = (b.x || 0) + bvx * T.LEAD;
    let tz = (b.z || 0) + bvz * T.LEAD;
    if (controlled?.pos && !matchState.localVersus) {
      tx = tx * 0.85 + controlled.pos.x * 0.15;
      tz = tz * 0.85 + controlled.pos.z * 0.15;
    }
    tx = THREE.MathUtils.clamp(tx, -T.MAX_X, T.MAX_X);
    tz = THREE.MathUtils.clamp(tz, -T.MAX_Z, T.MAX_Z);
    if (reset) {
      S.x.x = tx;
      S.z.x = tz;
      S.x.v = 0;
      S.z.v = 0;
      S.init = true;
    } else {
      springTo(S.x, tx, T.OMEGA, step);
      springTo(S.z, tz, T.OMEGA, step);
    }
    return {
      camX: S.x.x - axis * T.BACK,
      camY: T.HEIGHT,
      camZ: S.z.x,
      lookX: S.x.x,
      lookY: 0,
      lookZ: S.z.x,
    };
  }

  /**
   * 'pitch' framing in world coordinates: the lens low behind whichever of the man / the ball is further
   * back (along the way he attacks), looking at a blend of the two a little ahead; the FOV opens so both
   * stay in. The man and the ball are smoothed first (springs with velocity lead), so the framing built on
   * them moves smoothly too. Also sets pitchAxis (screen basis) and pitchFocus (DOF).
   */
  _pitchFrame(matchState, controlled, ball, step) {
    const P = PITCH_CAM;
    const S = this._ps;
    const players = matchState.players || [];
    const owner = matchState.ball?.ownerId != null ? players.find((p) => p.id === matchState.ball.ownerId) : null;
    const man = controlled?.pos ? controlled : owner?.pos ? owner : null;
    const team = man?.team || 'red';
    const axis = (matchState.attackDir?.[team] ?? 1) < 0 ? -1 : 1;
    const entering = !this.pitchActiveLast;
    if (axis !== this.pitchAxis) {
      this.pitchAxis = axis;
      // ends changed (half time): cut, do not swing round through the players
      if (!entering) this.snapNext = true;
    }
    const rawPx = man?.pos.x ?? ball.x ?? 0;
    const rawPz = man?.pos.z ?? ball.z ?? 0;
    const rawBx = ball.x ?? rawPx;
    const rawBz = ball.z ?? rawPz;
    const reset = entering || this.snapNext;
    if (entering) this._pitchEntry = 0;
    this._pitchEntry = Math.min(P.ENTRY_SEC, this._pitchEntry + step);
    const soft = reset ? P.ENTRY_OMEGA_K : THREE.MathUtils.lerp(P.ENTRY_OMEGA_K, 1, THREE.MathUtils.smoothstep(this._pitchEntry, 0, P.ENTRY_SEC));
    this._pitchSoft = soft;

    // the man and the ball, smoothed; on a steady run the spring lag (2 v / omega per spring) is led away
    const camLag = 2 / P.CAM_OMEGA;
    const mvx = man?.vel?.x || 0;
    const mvz = man?.vel?.z || 0;
    const mLead = 2 / P.MAN_OMEGA + camLag;
    let bvx = matchState.ball?.vel?.x || 0;
    let bvz = matchState.ball?.vel?.z || 0;
    const bsp = Math.hypot(bvx, bvz);
    if (bsp > P.BALL_LEAD_SPEED) {
      bvx *= P.BALL_LEAD_SPEED / bsp;
      bvz *= P.BALL_LEAD_SPEED / bsp;
    }
    const bLead = 2 / P.BALL_OMEGA + camLag;
    if (reset) {
      S.mx.x = rawPx;
      S.mz.x = rawPz;
      S.bx.x = rawBx;
      S.bz.x = rawBz;
      S.mx.v = mvx;
      S.mz.v = mvz;
      S.bx.v = bvx;
      S.bz.v = bvz;
    } else {
      springTo(S.mx, rawPx + mvx * mLead, P.MAN_OMEGA * soft, step);
      springTo(S.mz, rawPz + mvz * mLead, P.MAN_OMEGA * soft, step);
      springTo(S.bx, rawBx + bvx * bLead, P.BALL_OMEGA * soft, step);
      springTo(S.bz, rawBz + bvz * bLead, P.BALL_OMEGA * soft, step);
    }
    const px = S.mx.x;
    const pz = S.mz.x;
    const bx = S.bx.x;
    const bz = S.bz.x;

    const spread = Math.min(Math.hypot(bx - px, bz - pz), P.SPREAD_MAX);
    const back = P.BACK + spread * P.BACK_SPREAD;
    const camU = Math.min(px * axis, bx * axis) - back;
    const camX = THREE.MathUtils.clamp(camU * axis, -P.MAX_X, P.MAX_X);
    let camZ = THREE.MathUtils.clamp(pz * (1 - P.SIDE_BALL) + bz * P.SIDE_BALL, -P.MAX_Z, P.MAX_Z);
    const slide = THREE.MathUtils.smoothstep(Math.abs(camX), P.GOAL_SLIDE_FROM, P.GOAL_SLIDE_TO);
    if (slide > 0) {
      // which side of the goal: kept while it lasts (no flip across the middle)
      if (!this._pitchGoalSide) this._pitchGoalSide = Math.sign(camZ || pz || 1);
      camZ = this._pitchGoalSide * Math.max(camZ * this._pitchGoalSide, P.GOAL_CLEAR_Z * slide);
    } else {
      this._pitchGoalSide = 0;
    }
    const camY = P.HEIGHT + spread * P.HEIGHT_SPREAD;
    const lookX = THREE.MathUtils.clamp(px + (bx - px) * P.LOOK_BALL + axis * P.LOOK_AHEAD, -31, 31);
    const lookZ = pz + (bz - pz) * P.LOOK_BALL;
    const lookY = P.LOOK_Y;
    this.pitchFocus.set(rawBx, Math.max(ball.y ?? 0.5, 0.5), rawBz); // DOF: the ball is what he plays

    // horizontal angle the man and the ball need around the line of sight -> vertical FOV
    const fx = lookX - camX;
    const fz = lookZ - camZ;
    const fl = Math.hypot(fx, fz) || 1;
    let half = 0;
    for (const [x, z] of [
      [px, pz],
      [bx, bz],
    ]) {
      const dx = x - camX;
      const dz = z - camZ;
      const along = (dx * fx + dz * fz) / fl;
      const across = Math.abs((dz * fx - dx * fz) / fl);
      half = Math.max(half, Math.atan2(across + 1.2, Math.max(along, 1.5)));
    }
    const hfov = 2 * half + P.FOV_MARGIN;
    const aspect = this.camera.aspect || 16 / 9;
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect));
    const want = THREE.MathUtils.clamp(vfov, P.FOV_MIN, P.FOV_MAX);
    if (reset && this.snapNext) {
      S.fov.x = want;
      S.fov.v = 0;
    } else {
      if (entering) {
        S.fov.x = this.camera.fov + this.kick.punch; // from the FOV of the camera it takes over from
        S.fov.v = 0;
      }
      springTo(S.fov, want, P.FOV_OMEGA * soft, step);
    }
    this._pitchFov = THREE.MathUtils.clamp(S.fov.x, P.FOV_MIN - 4, P.FOV_MAX + 4);
    return { camX, camY, camZ, lookX, lookY, lookZ };
  }

  /**
   * Lens and aim of the 'pitch' camera ride critically damped springs toward desiredPos / desiredLook:
   * no step in speed anywhere (entering it from another camera it eases out of that camera's pose at rest).
   */
  _pitchSpring(step) {
    const P = PITCH_CAM;
    const S = this._ps;
    const d = this.desiredPos;
    const l = this.desiredLook;
    if (this.snapNext) {
      S.cx.x = d.x; S.cy.x = d.y; S.cz.x = d.z;
      S.lx.x = l.x; S.ly.x = l.y; S.lz.x = l.z;
      for (const k of ['cx', 'cy', 'cz', 'lx', 'ly', 'lz']) S[k].v = 0;
    } else {
      if (!this.pitchActiveLast) {
        // take over from wherever the previous camera stands, at rest
        S.cx.x = this.currentPos.x; S.cy.x = this.currentPos.y; S.cz.x = this.currentPos.z;
        S.lx.x = this.currentLook.x; S.ly.x = this.currentLook.y; S.lz.x = this.currentLook.z;
        for (const k of ['cx', 'cy', 'cz', 'lx', 'ly', 'lz']) S[k].v = 0;
      }
      const soft = this._pitchSoft ?? 1;
      const wc = P.CAM_OMEGA * soft;
      const wl = P.LOOK_OMEGA * soft;
      springTo(S.cx, d.x, wc, step);
      springTo(S.cy, d.y, wc, step);
      springTo(S.cz, d.z, wc, step);
      springTo(S.lx, l.x, wl, step);
      springTo(S.ly, l.y, wl, step);
      springTo(S.lz, l.z, wl, step);
    }
    this.currentPos.set(S.cx.x, S.cy.x, S.cz.x);
    this.currentLook.set(S.lx.x, S.ly.x, S.lz.x);
  }
}
