// ZWARCIE — the post-foul scuffle, offline (our side is red).
//
// The rules and the movement live in scuffleCore.js + scuffleRhythm.js (shared with the online server,
// where both sides are human). Here: RYTMICZNA PRZEPYCHANKA for the red side — hold pass (S / pad A /
// touch PODANIE / the USPOKÓJ panel button) to calm it down, shoot (D / Space / pad X / touch STRZAŁ /
// the ODEPCHNIJ button or the beat ring) on the beat to shove — the blue side is ScuffleRhythmAi; the HUD,
// the beat drum, the orbiting camera, the poses and the sounds.
// main.js wires it next to the foul cam: preUpdate before engine.update, so the players are placed before
// the engine step; the limbs go through the visuals' poseOverride.

import * as THREE from 'three';
import { ScuffleCore, SCUFFLE_TUNING } from './scuffleCore.js';
import { ScuffleRhythmAi, beatAt, RHYTHM_TUNING } from './scuffleRhythm.js';
import { awardFoul } from './fouls.js';
import { applyLimbs } from './superShotVariants.js';
import { ScuffleHud } from '../ui/scuffleHud.js';
import { t } from '../i18n.js';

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
    if (team === myTeam) return card === 'red' ? t('Druga żółta! Czerwona kartka') : t('Kartka, ale +1 Super odbiór');
    return card === 'red' ? t('Rywal z czerwoną kartką!') : t('Rywal odepchnął: kartka dla niego');
  }
  if (outcome === 'ref') return booked ? t('Sędzia stracił cierpliwość: kartki dla obu stron') : t('Sędzia rozdziela zawodników');
  return t('Spokój! Gramy dalej');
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
    // the panel: hold USPOKÓJ, tap ODEPCHNIJ / the ring (mouse or touch; counted in the next preUpdate)
    this._panel = { held: false, calmEdge: false, shove: false };
    this.hud = new ScuffleHud({
      onPress: (kind, down) => {
        if (!this.core.choosing) {
          this._panel.held = false;
          return;
        }
        if (kind === 'calm') {
          if (down && !this._panel.held) this._panel.calmEdge = true;
          this._panel.held = down;
        } else if (down) this._panel.shove = true;
      },
    });
    this.ai = null; // the blue side's man in the duel
    this._lastBeatIdx = -1;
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
      humans: ['red', 'blue'],
      always: params?.get('scuffle') === 'always',
      hooks: {
        onStart: () => this._onStart(),
        onArrive: (a) => this._onArrive(a),
        onBeat: (team, grade) => {
          if (team !== 'red') return;
          this.hud.grade(grade);
          if (grade === 'perfect' || grade === 'good') this.audio?.playScuffleBeat?.(grade === 'perfect' ? 'perfect' : 'hit');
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
    // Debug (?debug=1): window.__scuffle — status(), foul() (a hard foul now: a scuffle after the close-up),
    // force('calm' | 'shove' | 'ref', team), ai (the blue side's plan)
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
    const step = Math.min(dt, 0.05);
    let inputs = null;
    if (core.choosing) {
      const a = inp?.consumeActions?.() || {};
      const panel = this._panel;
      const duel = core.duel;
      const m = (t) => ({ shove: duel?.shoveM[t] || 0, calm: duel?.calmM[t] || 0 });
      inputs = {
        // the press came some time during the last frame: judge it half a frame back
        red: {
          shove: Boolean(a.shootPressed || panel.shove),
          lag: step * 0.5,
          calmEdge: Boolean(a.passPressed || panel.calmEdge),
          held: Boolean(inp?.isPassHeld?.() || panel.held),
        },
        blue: this.ai ? this.ai.step(core.t + step, step, m('blue'), m('red')) : null,
      };
      panel.shove = false;
      panel.calmEdge = false;
    } else {
      inp?.consumeActions?.();
      this._panel.held = false;
    }
    core.step(step, inputs);
    if (core.choosing) {
      const d = core.duel;
      this.hud.setHeat(core.heat);
      this.hud.setBeat(core.t);
      this.hud.setDevice(inp?.lastInputSource || 'keyboard', Boolean(this.engine.getGamepadInfo?.()?.isPlayStation));
      if (d) {
        this.hud.setMeters({
          mine: { shove: d.shoveM.red, calm: d.calmM.red },
          rival: { shove: d.shoveM.blue, calm: d.calmM.blue },
          holding: d.holding.red,
        });
      }
      this._drum(core.t);
    }
    if (core.phase !== 'idle') this.cam.step(dt);
  }

  /** The beat drum (every beat, a heavier one every 4th). */
  _drum(t) {
    if (t < RHYTHM_TUNING.FIRST_BEAT - 0.02) return;
    const b = beatAt(t + 0.02);
    const idx = b.off >= 0 ? b.idx : b.idx - 1;
    if (idx > this._lastBeatIdx) {
      this._lastBeatIdx = idx;
      this.audio?.playScuffleBeat?.(idx % 4 === 0 ? 'accent' : 'beat');
    }
  }

  /** Debug: a hard foul by blue on the red man nearest the middle (a scuffle follows the close-up). */
  foul() {
    const e = this.engine;
    if (e.phase !== 'playing') return false;
    const free = (p) => !p.isGK && !p.sentOff && !p.hidden;
    const byMid = (a, b) => Math.hypot(a.pos.x, a.pos.z) - Math.hypot(b.pos.x, b.pos.z);
    const victim = e.players.filter((p) => p.team === 'red' && free(p)).sort(byMid)[0];
    const fouler = e.players.filter((p) => p.team === 'blue' && free(p)).sort(byMid)[0];
    if (!victim || !fouler) return false;
    this.core.forceNext();
    awardFoul(e, fouler, victim, { kind: 'behind', slide: true, fromBehind: true, speed: 7.5, lateBy: 0.1, human: false });
    return true;
  }

  force(outcome, team = 'red') {
    return this.core.force(outcome, team);
  }

  _onStart() {
    const e = this.engine;
    e.input?.consumeActions?.(); // presses from before the scuffle don't count
    this._panel = { held: false, calmEdge: false, shove: false };
    this._lastBeatIdx = -1;
    const rival = this.core.mes.blue?.p || null;
    this.ai = rival ? new ScuffleRhythmAi(rival) : null;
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
    if (info.outcome === 'shove' && info.booking && info.team === 'red') this.onShield?.();
    this.onToast?.(scuffleToast({ ...info, card: info.booking?.card }, 'red'), info.outcome === 'calm' ? 1800 : 2400);
    this.hud.result(info.outcome);
  }

  _onRelease() {
    this.ai = null;
    this._panel = { held: false, calmEdge: false, shove: false };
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
