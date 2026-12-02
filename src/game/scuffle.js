// ZWARCIE — the post-foul scuffle, offline (our side is red).
//
// The rules and the movement live in scuffleCore.js (shared with the online server, which gives both
// sides the choice). Here: the buttons (pass: S / pad A / touch = USPOKÓJ, shoot: D / Space / pad X /
// touch = ODEPCHNIJ, or a click on the panel), the HUD, the orbiting camera, the poses and the sounds.
// main.js wires it next to the foul cam: preUpdate before engine.update, so the players are placed before
// the engine step; the limbs go through the visuals' poseOverride.

import * as THREE from 'three';
import { ScuffleCore, SCUFFLE_TUNING } from './scuffleCore.js';
import { applyLimbs } from './superShotVariants.js';
import { ScuffleHud } from '../ui/scuffleHud.js';

export { SCUFFLE_TUNING };

const T = SCUFFLE_TUNING;

/** The match camera swoops to the pack and slowly orbits it (offline and online). */
export class ScuffleCamera {
  constructor(world) {
    this.world = world;
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: T.CAM_FOV };
    this.center = { x: 0, z: 0 };
    this._yaw = 0;
    this._t = 0;
  }

  get on() {
    return this.world?.cameraController?.cinematic === this.pose;
  }

  start(center) {
    const cc = this.world?.cameraController;
    if (!cc?.camera) return;
    this.center = { x: center.x, z: center.z };
    const cp = cc.camera.position;
    this._yaw = Math.atan2(cp.x - center.x, cp.z - center.z);
    this._t = 0;
    const fwd = new THREE.Vector3();
    cc.camera.getWorldDirection(fwd);
    this.pose.position.copy(cp);
    this.pose.lookAt.copy(cp).addScaledVector(fwd, 10);
    this.pose.fov = cc.camera.fov;
    cc.setCinematic(this.pose);
  }

  step(dt) {
    if (!this.on) return;
    this._t += dt;
    const c = this.center;
    const yaw = this._yaw + Math.sin(this._t * 0.35) * T.CAM_SWAY;
    const k = 1 - Math.exp(-T.CAM_BLEND * dt);
    const p = this.pose.position;
    p.x += (c.x + Math.sin(yaw) * T.CAM_DIST - p.x) * k;
    p.y += (T.CAM_HEIGHT - p.y) * k;
    p.z += (c.z + Math.cos(yaw) * T.CAM_DIST - p.z) * k;
    const l = this.pose.lookAt;
    // aim a little past the pack: it sits in the lower half, clear of the ZWARCIE panel
    l.x += (c.x - Math.sin(yaw) * T.CAM_LOOK_PAST - l.x) * k;
    l.y += (T.CAM_LOOK_Y - l.y) * k;
    l.z += (c.z - Math.cos(yaw) * T.CAM_LOOK_PAST - l.z) * k;
    this.pose.fov += (T.CAM_FOV - this.pose.fov) * k;
  }

  release() {
    const cc = this.world?.cameraController;
    if (cc && cc.cinematic === this.pose) cc.setCinematic(null);
  }
}

/** Toast line after the scuffle, from one side's point of view. */
export function scuffleToast({ outcome, team, card, booked }, myTeam = 'red') {
  if (outcome === 'shove') {
    if (team === myTeam) return card === 'red' ? 'Druga żółta! Czerwona kartka' : 'Kartka, ale +1 Super odbiór';
    return card === 'red' ? 'Rywal z czerwoną kartką!' : 'Rywal odepchnął: kartka dla niego';
  }
  if (outcome === 'ref') return booked ? 'Sędzia stracił cierpliwość: kartki dla obu stron' : 'Sędzia rozdziela zawodników';
  return 'Spokój! Gramy dalej';
}

export class Scuffle {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {object} o.world  the scene (playerById -> visuals)
   * @param {object} [o.audio]
   * @param {() => boolean} [o.isBusy]  the foul close-up etc. still running
   * @param {() => void} [o.onShield]  ODEPCHNIJ reward: +1 SUPER ODBIÓR shield
   * @param {(text: string, ms?: number) => void} [o.onToast]
   */
  constructor({ engine, world, audio = null, isBusy = null, onShield = null, onToast = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.isBusy = isBusy;
    this.onShield = onShield;
    this.onToast = onToast;
    this.hud = new ScuffleHud({ onCalm: () => this._calm(), onShove: () => this._startShove() });
    this.cam = new ScuffleCamera(world);
    this.pose = this.cam.pose;

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    this.core = new ScuffleCore({
      engine,
      humans: ['red'],
      always: params?.get('scuffle') === 'always',
      hooks: {
        onStart: () => this._onStart(),
        onArrive: (a) => this._onArrive(a),
        onCalm: () => {
          this.hud.pulse('calm');
          this.hud.setHeat(this.core.heat);
        },
        onShove: () => {
          this.hud.pulse('shove');
          this.hud.lock('shove');
        },
        onShoveHit: () => {
          this.audio?.playBrickCrunch?.(0.55);
          this.audio?.playOoh?.();
        },
        onEnd: (info) => this._onEnd(info),
        onRelease: () => this._onRelease(),
      },
    });
    this._visuals = new Map(); // actor -> { visual, fn }
    if (params?.get('debug') === '1') window.__scuffle = this;
  }

  get phase() {
    return this.core.phase;
  }

  get heat() {
    return this.core.heat;
  }

  get active() {
    return this.core.active;
  }

  /** Touch buttons: 'scuffle' while the choice is open. */
  get choosing() {
    return this.core.choosing;
  }

  status() {
    return this.core.status();
  }

  resetMatch() {
    this.core.resetMatch();
  }

  handleEvent(evt) {
    this.core.handleEvent(evt);
  }

  /** Per frame before engine.update: real dt, 0 while paused. */
  preUpdate(dt) {
    const core = this.core;
    if (core.phase === 'idle' || !(dt > 0)) return;
    if (core.phase === 'armed') {
      core.tickArmed(dt, Boolean(this.isBusy?.()));
      return;
    }
    // buttons (the engine leaves them alone while it holds the restart)
    const inp = this.engine.input;
    if (inp?.pending && core.choosing) {
      const calm = Boolean(inp.pending.passPressed);
      const shove = Boolean(inp.pending.shootPressed);
      inp.consumeActions();
      if (shove) this._startShove();
      else if (calm) this._calm();
    } else {
      inp?.consumeActions?.();
    }
    core.step(Math.min(dt, 0.05));
    if (core.choosing) this.hud.setHeat(core.heat);
    if (core.phase !== 'idle') this.cam.step(dt);
  }

  _calm() {
    this.core.calm('red');
  }

  _startShove() {
    this.core.shove('red');
  }

  _onStart() {
    const e = this.engine;
    e.input?.consumeActions?.(); // presses from before the scuffle don't count
    this.cam.start(this.core.center);
    this.hud.show({ input: e.input, isPlayStation: Boolean(e.getGamepadInfo?.()?.isPlayStation) });
    this.hud.setHeat(this.core.heat);
    this.audio?.playOoh?.();
  }

  _onArrive(a) {
    const v = this.world?.playerById?.get(a.p.id);
    if (!v) return;
    const fn = (vv) => {
      if (this.core.phase === 'idle') return;
      applyLimbs(vv, this.core.limbs(a));
    };
    this._visuals.set(a, { visual: v, fn });
    v.poseOverride = fn;
  }

  _onEnd(info) {
    this.audio?.playWhistle?.('short');
    if (info.outcome === 'shove' && info.booking) this.onShield?.();
    this.onToast?.(scuffleToast({ ...info, card: info.booking?.card }, 'red'), info.outcome === 'calm' ? 1800 : 2400);
    this.hud.result(info.outcome);
  }

  _onRelease() {
    for (const { visual, fn } of this._visuals.values()) {
      if (visual.poseOverride === fn) visual.poseOverride = null;
    }
    this._visuals.clear();
    this.cam.release();
  }

  cancel() {
    if (this.core.phase === 'idle') return;
    this.core.cancel();
    this.hud.hide();
  }

  dispose() {
    this.cancel();
    this.hud.dispose();
    if (window.__scuffle === this) delete window.__scuffle;
  }
}
