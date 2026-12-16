// POWROTY NA REYMONTA, Wieczni (comebackMode.js 'lob' kind): once Jeremy has hit it, a film camera on the
// pitch. Low, just behind him and off his right shoulder, looking down the line of the shot: the ball starts
// at the keeper and bends away into the corner (or on to the bar, into his gloves, over). It dollies after
// the ball and tightens the lens on the way, holds a beat once the shot is settled, then glides back to the
// game camera. A goal celebration that takes the camera (its shot provider) ends it at once.
import * as THREE from 'three';
import { oppGoalX } from './sides.js';

export const SHOT_CAM = Object.freeze({
  BACK: 5.2, // behind the strike, along the line to goal
  SIDE: 2.6, // off his right shoulder
  HEIGHT: 3.3, // over the heads in the line of the shot (Mikulec, their marker)
  HEIGHT_END: 2.8, // ...a little lower as it dollies in (still over the runners' heads)
  DOLLY: 5.5, // follows the ball this far towards goal over the flight (it stops once the shot is settled)
  FLIGHT_SEC: 1.2, // game s the dolly is spread over
  FOV_START: 42,
  FOV_END: 30,
  HOLD_SEC: 0.75, // real s after the shot is settled (held, pushed out, over)
  GOAL_HOLD_SEC: 0.75, // a goal: the net ripples on this camera, then the celebration has it
  LOOK_GOAL: 0.45, // the look point: between the ball (0) and the goal (1)
});
const S = SHOT_CAM;

export class ComebackShotCam {
  constructor({ world, isBusy = null }) {
    this.world = world;
    this.isBusy = isBusy; // a goal celebration has the camera
    this.active = false;
    this._pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: S.FOV_START, roll: 0 };
    this._want = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._seq = null; // the lob sequence this camera ran for (one go per strike)
  }

  /** Each frame in the comeback branch (before world.syncState). dt: real seconds (0 when paused). */
  update(comeback, ball, dt) {
    const q = comeback?.lob;
    // (Malmö's chain: comebackChainCam.js films the whole action, the strike too)
    const playing = Boolean(comeback?.active && comeback.state === 'play' && q && !q.chain);
    if (!this.active) {
      if (!playing || !q.struck || q.plan?.kind === 'late' || this._seq === q || !q.strikeAt) return;
      this._start(q);
    }
    if (!playing || comeback.lob !== this._seq) return this.cancel();
    if (this.isBusy?.()) {
      this._busyT += dt || 0;
      if (this._busyT >= S.GOAL_HOLD_SEC) return this.cancel({ handOver: true });
    }
    const cc = this.world.cameraController;
    if (cc?.cinematic && cc.cinematic !== this._pose) {
      // somebody else took the camera (a replay, a celebration): let go quietly
      this.active = false;
      this._restoreLook();
      return;
    }
    this._aim(q, ball);
    // the beat after the shot is settled, then back to the game camera
    if (q.resolved) {
      this._hold += dt || 0;
      if (this._hold >= S.HOLD_SEC) this.cancel();
    }
  }

  _start(q) {
    this.active = true;
    this._seq = q;
    this._hold = 0;
    this._busyT = 0;
    this._camSet = false;
    const gx = oppGoalX('red');
    const sx = q.strikeAt.x;
    const sz = q.strikeAt.z;
    const dx = gx - sx;
    const dz = -sz;
    const l = Math.hypot(dx, dz) || 1;
    this._u = { x: dx / l, z: dz / l };
    this._from = { x: sx, z: sz };
    this._goal = { x: gx, z: 0 };
    this.world.hideDecor = true; // no rings / name tags
    this.world.postfx?.setCinematic?.(1, { duration: 0.2 });
    this.world.postfx?.pulse?.('cut', 1);
  }

  _aim(q, ball) {
    const u = this._u;
    // right of the line to goal: −(left-perpendicular (uz, −ux))
    const rx = -u.z;
    const rz = u.x;
    const k = Math.min(1, Math.min(q.flightT || 0, q.resolveAt ?? Infinity) / S.FLIGHT_SEC);
    const e = k * k * (3 - 2 * k) * 0.7 + k * 0.3;
    const along = -S.BACK + S.DOLLY * e;
    const want = this._want.set(
      this._from.x + u.x * along + rx * S.SIDE,
      S.HEIGHT + (S.HEIGHT_END - S.HEIGHT) * e,
      this._from.z + u.z * along + rz * S.SIDE
    );
    const g = S.LOOK_GOAL;
    const look = this._look.set(
      ball.pos.x * (1 - g) + this._goal.x * g,
      Math.max(1.0, ball.pos.y * (1 - g) + 1.3 * g),
      ball.pos.z * (1 - g) + this._goal.z * g
    );
    const pose = this._pose;
    pose.fov = S.FOV_START + (S.FOV_END - S.FOV_START) * e;
    if (!this._camSet) {
      pose.position.copy(want);
      pose.lookAt.copy(look);
      this._camSet = true;
      this.world.cameraController?.setCinematic?.(pose);
    } else {
      pose.position.lerp(want, 0.25);
      pose.lookAt.lerp(look, 0.35);
    }
    this.world.postfx?.setFocus?.(ball.pos, 1);
  }

  _restoreLook() {
    this.world.hideDecor = false;
    this.world.postfx?.setCinematic?.(null, { duration: 0.3 });
    this.world.postfx?.setFocus?.(null);
  }

  /** handOver: a celebration's camera takes over (no glide back to the game camera). */
  cancel({ handOver = false } = {}) {
    if (!this.active) return;
    this.active = false;
    const cc = this.world.cameraController;
    if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: !handOver });
    this._restoreLook();
  }

  /** A new go / leaving the mode: forget the last strike too. */
  reset() {
    this.cancel();
    this._seq = null;
  }
}
