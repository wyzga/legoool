// ZWARCIE online, client side. The server (server/scuffleDirector.js + game/scuffleCore.js) runs the
// scuffle and moves the players; this only stages it from the snapshot's `scuffle` field plus the
// scuffle_* events: the ZWARCIE panel with RYTMICZNA PRZEPYCHANKA (my meters, the rival's, the beat
// ring), the beat drum, the orbiting camera, the shoving poses and the sounds. The buttons are the normal
// ones (hold pass = USPOKÓJ: the HOLD_PASS bit; shoot = ODEPCHNIJ: a press), sent to the server like any
// input; the panel queues the same (decoratePacket adds a panel hold and our one-way latency).
//
// The beat: the server's duel clock arrives as snapshot `bt`; we run our pulse AHEAD of the snapshot by
// the one-way latency (ping / 2), so the ring closes when the beat happens on the server's clock; the
// server takes the same latency off the arrival time of our press (scuffleDirector.js).
//
// main.js: onSnapshot(rawState, recvMs) for every received state, update(state, dt) before
// world.syncState, decoratePacket(pkt) on every input packet, handleEvent(evt), startMatch(myTeam), stop().
import { scuffleLimbs } from '../game/scuffleCore.js';
import { beatAt, RHYTHM_TUNING } from '../game/scuffleRhythm.js';
import { HOLD_PASS } from '../game/remoteInput.js';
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
   * @param {() => (number | null)} [o.getPing]  round trip (ms) to the server
   */
  constructor({ world, audio = null, input = null, onToast = null, getPing = null } = {}) {
    this.world = world;
    this.audio = audio;
    this._input = typeof input === 'function' ? input : () => input;
    this.onToast = onToast;
    this.getPing = getPing;
    this.myTeam = 'red';
    this.panelHeld = false;
    this._anchor = null; // { bt, at }: the newest duel clock from the server and when it arrived
    this.beatT = null; // our running estimate of the server's duel clock now
    this._lastBeatIdx = -1;
    this.hud = new ScuffleHud({
      onPress: (kind, down) => {
        if (kind === 'calm') {
          if (down && !this.panelHeld) this._press('passPressed');
          this.panelHeld = Boolean(down) && this.choosing;
        } else if (down) this._press('shootPressed');
      },
    });
    this.cam = new ScuffleCamera(world);
    this.on = false;
    this.snap = null;
    this.t = 0;
    this._actors = new Map(); // id -> { ph, w, pushT, hitT, visual, fn }
    this._locked = false;
    try {
      // Debug (?debug=1): window.__scuffleOnline — the presenter (beatT, snap, oneWay())
      if (new URLSearchParams(window.location.search).get('debug') === '1') window.__scuffleOnline = this;
    } catch {
      // no window
    }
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

  /** One-way latency (s) to the server: half the measured round trip. */
  oneWay() {
    const ping = this.getPing?.();
    const ms = typeof ping === 'number' && Number.isFinite(ping) ? ping / 2 : RHYTHM_TUNING.NET_LAT_DEFAULT * 1000;
    return Math.max(0, Math.min(250, ms)) / 1000;
  }

  /** Every received state (not the interpolated one): the duel clock's anchor. */
  onSnapshot(state, recvMs = performance.now()) {
    const s = state?.scuffle;
    if (s && typeof s.bt === 'number') this._anchor = { bt: s.bt, at: recvMs };
  }

  /** Every input packet while the duel runs: our one-way latency and the panel's USPOKÓJ hold. */
  decoratePacket(pkt) {
    if (!pkt || !this.choosing) return pkt;
    pkt.lat = Math.round(this.oneWay() * 1000);
    if (this.panelHeld) pkt.hold = (pkt.hold | 0) | HOLD_PASS;
    return pkt;
  }

  handleEvent(ev) {
    if (!ev?.type?.startsWith?.('scuffle_')) return;
    const mine = ev.team === this.myTeam;
    switch (ev.type) {
      case 'scuffle_beat':
        if (mine) {
          this.hud.grade(ev.grade);
          if (ev.grade === 'perfect' || ev.grade === 'good') this.audio?.playScuffleBeat?.(ev.grade === 'perfect' ? 'perfect' : 'hit');
        }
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
    if (this.choosing) {
      this.hud.setHeat(snap.heat);
      this._stepBeat(d);
      const inp = this._input();
      this.hud.setDevice(inp?.lastInputSource || 'keyboard', Boolean(inp?.getGamepadInfo?.()?.isPlayStation));
      const du = snap.duel;
      if (du) {
        const me = this.myTeam;
        const foe = me === 'red' ? 'blue' : 'red';
        // my hold shows at once (the server's meter follows a round trip later)
        // (a hold already on when the scuffle started counts after a release, as on the server)
        const held = Boolean(inp?.isPassHeld?.() || this.panelHeld);
        if (!held) this._holdArmed = true;
        this.hud.setMeters({
          mine: { shove: du.sh?.[me], calm: du.co?.[me] },
          rival: { shove: du.sh?.[foe], calm: du.co?.[foe] },
          holding: held && (this._holdArmed || Boolean(du.ho?.[me])),
        });
      }
    } else {
      this.panelHeld = false;
    }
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

  /** Our estimate of the server's duel clock: the newest anchor + its age + the one-way latency, smoothed. */
  _stepBeat(d) {
    const a = this._anchor;
    if (!a) return;
    const est = a.bt + (performance.now() - a.at) / 1000 + this.oneWay();
    if (this.beatT == null || Math.abs(est - this.beatT) > 0.25) this.beatT = est;
    else this.beatT += d + (est - this.beatT) * Math.min(1, d * 5);
    this.hud.setBeat(this.beatT);
    // the drum
    const t = this.beatT;
    if (t >= RHYTHM_TUNING.FIRST_BEAT - 0.02) {
      const b = beatAt(t + 0.02);
      const idx = b.off >= 0 ? b.idx : b.idx - 1;
      if (idx > this._lastBeatIdx) {
        this._lastBeatIdx = idx;
        this.audio?.playScuffleBeat?.(idx % 4 === 0 ? 'accent' : 'beat');
      }
    }
  }

  _begin(snap) {
    this.on = true;
    this.t = 0;
    this.beatT = null;
    this._lastBeatIdx = -1;
    this.panelHeld = false;
    this._holdArmed = false;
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
    this._anchor = null;
    this.beatT = null;
    this.panelHeld = false;
  }

  dispose() {
    this.stop();
    this.hud.dispose();
  }
}
