// ZWARCIE online, client side. The server (server/scuffleDirector.js + game/scuffleCore.js) runs the
// scuffle and moves the players; this only stages it from the snapshot's `scuffle` field plus the
// scuffle_* events: the ZWARCIE panel (both players get USPOKÓJ / ODEPCHNIJ), the orbiting camera, the
// shoving poses and the sounds. The buttons are the normal ones (pass = USPOKÓJ, shoot = ODEPCHNIJ, sent
// to the server like any press); a click on the panel queues the same press.
//
// main.js: update(state, dt) before world.syncState, handleEvent(evt), startMatch(myTeam), stop().
import { scuffleLimbs } from '../game/scuffleCore.js';
import { ScuffleCamera, scuffleToast } from '../game/scuffle.js';
import { applyLimbs } from '../game/superShotVariants.js';
import { ScuffleHud } from '../ui/scuffleHud.js';

export class OnlineScuffle {
  /**
   * @param {object} o
   * @param {object} o.world
   * @param {object} [o.audio]
   * @param {() => object} [o.input]  the local InputController (panel clicks queue presses on it)
   * @param {(text: string, ms?: number) => void} [o.onToast]
   */
  constructor({ world, audio = null, input = null, onToast = null } = {}) {
    this.world = world;
    this.audio = audio;
    this._input = typeof input === 'function' ? input : () => input;
    this.onToast = onToast;
    this.myTeam = 'red';
    this.hud = new ScuffleHud({
      onCalm: () => this._press('passPressed'),
      onShove: () => this._press('shootPressed'),
    });
    this.cam = new ScuffleCamera(world);
    this.on = false;
    this.snap = null;
    this.t = 0;
    this._actors = new Map(); // id -> { ph, w, pushT, hitT, visual, fn }
    this._locked = false;
  }

  /** Touch buttons: 'scuffle' while the choice is open. */
  get choosing() {
    const ph = this.snap?.phase;
    return this.on && (ph === 'gather' || ph === 'brawl');
  }

  startMatch(myTeam = 'red') {
    this.stop();
    this.myTeam = myTeam;
  }

  stop() {
    this._end();
    this.hud.hide();
  }

  _press(key) {
    const inp = this._input();
    if (!this.choosing || !inp?.pending) return;
    inp.pending[key] = true;
  }

  handleEvent(ev) {
    if (!ev?.type?.startsWith?.('scuffle_')) return;
    const mine = ev.team === this.myTeam;
    switch (ev.type) {
      case 'scuffle_calm':
        if (mine) this.hud.pulse('calm');
        break;
      case 'scuffle_shove':
        if (mine) this.hud.pulse('shove');
        this.hud.lock('shove');
        this._locked = true;
        break;
      case 'scuffle_hit':
        this.audio?.playBrickCrunch?.(0.55);
        this.audio?.playOoh?.();
        break;
      case 'scuffle_end':
        this._gotResult = true;
        this.audio?.playWhistle?.('short');
        this.hud.result(ev.outcome);
        this.onToast?.(scuffleToast(ev, this.myTeam), ev.outcome === 'calm' ? 1800 : 2400);
        break;
      default:
        break;
    }
  }

  update(state, dt) {
    const snap = state?.scuffle || null;
    const d = Math.min(Math.max(dt || 0, 0), 0.05);
    if (snap && !this.on) this._begin(snap);
    if (!snap) {
      if (this.on) {
        // called off without a result (the restart went another way): no panel left hanging
        if (!this._gotResult) this.hud.hide();
        this._end();
      }
      return;
    }
    this.snap = snap;
    this.t += d;
    if (this.choosing) this.hud.setHeat(snap.heat);
    if (snap.shover && !this._locked) {
      this.hud.lock('shove');
      this._locked = true;
    }
    const seen = new Set();
    for (const row of snap.actors || []) {
      const [id, ph, w, pushT, hitT, arrived] = row;
      seen.add(id);
      let a = this._actors.get(id);
      if (!a) {
        a = { ph, w, pushT: 0, hitT: 0, visual: null, fn: null };
        this._actors.set(id, a);
      }
      // the 25 Hz values step: a fresh push / hit takes the server's, otherwise they run down here
      a.pushT = pushT > a.pushT + 0.05 ? pushT : Math.max(0, a.pushT - d);
      a.hitT = hitT > a.hitT + 0.05 ? hitT : Math.max(0, a.hitT - d);
      if (arrived && !a.fn) this._installPose(id, a);
    }
    for (const [id, a] of this._actors) {
      if (!seen.has(id)) this._releasePose(a);
    }
    this.cam.step(d);
  }

  _begin(snap) {
    this.on = true;
    this.t = 0;
    this._locked = false;
    this._gotResult = false;
    this.snap = snap;
    const inp = this._input();
    this.hud.show({ input: inp, isPlayStation: Boolean(inp?.getGamepadInfo?.()?.isPlayStation) });
    this.hud.setHeat(snap.heat);
    this.cam.start(snap.center);
    this.audio?.playOoh?.();
  }

  _installPose(id, a) {
    const v = this.world?.playerById?.get(id);
    if (!v) return;
    a.visual = v;
    a.fn = (vv) => {
      const s = this.snap;
      if (!s) return;
      const team = Object.keys(s.mes || {}).find((t) => s.mes[t] === id);
      applyLimbs(
        vv,
        scuffleLimbs({
          t: this.t,
          heat: s.heat,
          ph: a.ph,
          w: a.w,
          peace: Boolean(team && s.peace?.[team] && s.phase !== 'shove'),
          pushT: a.pushT,
          hitT: a.hitT,
          big: s.phase === 'shove' && id === s.victimId,
        })
      );
    };
    v.poseOverride = a.fn;
  }

  _releasePose(a) {
    if (a.visual && a.visual.poseOverride === a.fn) {
      a.visual.poseOverride = null;
      a.visual.bodyPivot?.rotation.set(0, 0, 0);
      if (a.visual.bodyPivot) a.visual.bodyPivot.position.y = 0;
    }
    a.fn = null;
    a.visual = null;
  }

  _end() {
    for (const a of this._actors.values()) this._releasePose(a);
    this._actors.clear();
    this.cam.release();
    this.on = false;
    this.snap = null;
  }

  dispose() {
    this.stop();
    this.hud.dispose();
  }
}
