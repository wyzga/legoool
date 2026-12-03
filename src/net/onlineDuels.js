// SAM NA SAM + RATUNEK NA LINII online, client side. The server (server/duelDirector.js) runs both and
// decides everything; this stages them from the snapshot's `duel` field plus the duel_* / line_clear_*
// events: the SAM NA SAM panel (the attacker's three finishes or the keeper's three answers — whichever
// side this player is on), the line-clearance ring over the defender (only the defending player can press;
// the other one watches it close), the result banners, crowd and sounds, and the slow motion
// (timeScale, x the super director's in main.js). The buttons are the normal ones, sent to the server
// like any press; a tap on the panel / ring queues the same press (input.setTouchButton).
//
// main.js: update(state, dt) before world.syncState, handleEvent(evt), notePacket(pkt) after packInputFrame,
// startMatch(myTeam), stop(), timeScale, touchSequence ('duel' | 'clear' | null).
import * as THREE from 'three';
import { DuelHud } from '../ui/duelHud.js';
import { DUEL_ATTACK, DUEL_KEEP, DUEL_ATTACK_NAMES, DUEL_KEEP_NAMES, ONE_ON_ONE_TUNING } from '../game/oneOnOneCore.js';
import { LINE_CLEAR_TUNING } from '../game/lineClearCore.js';
import { oneOnOneBanner, lineClearBanner } from '../game/duels.js';
import { EDGE_PASS_PRESS, EDGE_LOB_PRESS, EDGE_THROUGH_PRESS } from '../game/remoteInput.js';
import { getSurname } from '../ui/playerHelpers.js';

const NET_EXTRA_CHOOSE = 0.15; // server/duelDirector.js NET_TUNING.EXTRA_CHOOSE
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export class OnlineDuels {
  /**
   * @param {object} o
   * @param {object} o.world
   * @param {object} [o.audio]
   * @param {() => object} [o.getInput]  the local InputController (device glyphs, taps)
   * @param {() => object} [o.getPadInfo]
   */
  constructor({ world, audio = null, getInput = null, getPadInfo = null } = {}) {
    this.world = world;
    this.audio = audio;
    this.getInput = getInput || (() => null);
    this.getPadInfo = getPadInfo || (() => null);
    this.hud = new DuelHud();
    this.myTeam = 'red';
    this.snap = null;
    this.timeScale = 1;
    this._id = null;
    this._kind = null;
    this._role = null;
    this._pick = -1;
    this._lt = 0;
    this._lastT = -1;
    this._graded = false;
    this._revealed = false;
    this._state = null;
    this._v = new THREE.Vector3();
  }

  startMatch(myTeam = 'red') {
    this.stop();
    this.myTeam = myTeam;
  }

  stop() {
    this._end();
    this.hud.reset();
  }

  get active() {
    return Boolean(this.snap);
  }

  /** Touch labels while this player still has to press. */
  get touchSequence() {
    const s = this.snap;
    if (!s) return null;
    if (s.k === 'one' && s.ph === 'choose') {
      if (this._role === 'attack' && !s.aL) return 'duel';
      if (this._role === 'keep' && !s.kL) return 'duelgk';
    }
    if (s.k === 'line' && s.ph === 'qte' && this._role === 'defend') return 'clear';
    return null;
  }

  /** The packet just sent: remember which option this player picked (the server keeps it secret). */
  notePacket(pkt) {
    const s = this.snap;
    if (!s || s.k !== 'one' || s.ph !== 'choose' || this._pick >= 0) return;
    if (this._role !== 'attack' && this._role !== 'keep') return;
    const e = pkt?.edge | 0;
    const i = e & EDGE_PASS_PRESS ? 0 : e & EDGE_LOB_PRESS ? 1 : e & EDGE_THROUGH_PRESS ? 2 : -1;
    if (i >= 0 && s.t >= ONE_ON_ONE_TUNING.ARM) this._pick = i;
  }

  _nameOf(id) {
    const p = this._state?.players?.find((x) => x.id === id);
    return p ? getSurname(p.data) || p.data?.display || '' : '';
  }

  handleEvent(ev) {
    if (!ev?.type) return;
    switch (ev.type) {
      case 'duel_start':
        this.audio?.playOoh?.();
        this.world?.triggerCrowdExcitement?.(0.75);
        break;
      case 'duel_reveal':
        this._reveal(ev.attack, ev.keep, ev.autoA, ev.autoK);
        break;
      case 'duel_result': {
        const b = oneOnOneBanner(ev.result, { team: ev.team, attack: ev.attack }, this.myTeam, {
          gk: this._nameOf(ev.gkId),
          att: this._nameOf(ev.attackerId),
        });
        if (b) this.hud.banner(b.word, b.sub, b.tone);
        if (ev.result === 'save' || ev.result === 'claim') {
          this.world?.triggerCrowdExcitement?.(0.9);
          this.audio?.playOoh?.();
        }
        break;
      }
      case 'line_clear_start':
        if (ev.team === this.myTeam) this.audio?.playOoh?.();
        break;
      case 'line_clear_grade':
        if (!this._graded) {
          this._graded = true;
          this.hud.ringGrade(ev.grade);
        }
        break;
      case 'line_clear_result': {
        const b = lineClearBanner(ev.result, { team: ev.team }, this.myTeam, this._nameOf(ev.defenderId));
        if (ev.result === 'clear' || ev.result === 'deflect') {
          this.world?.triggerCrowdExcitement?.(1.1);
          if (ev.team === this.myTeam) this.audio?.playCheer?.();
          else this.audio?.playOoh?.();
          this.audio?.playKick?.(0.8);
        }
        if (b) this.hud.banner(b.word, b.sub, b.tone);
        break;
      }
      default:
        break;
    }
  }

  _reveal(attack, keep, autoA, autoK) {
    if (this._revealed || !attack || !keep) return;
    this._revealed = true;
    this.hud.reveal(DUEL_ATTACK_NAMES[attack], DUEL_KEEP_NAMES[keep], {
      mine: this._role === 'attack' || this._role === 'keep' ? this._role : null,
      autoA,
      autoK,
    });
  }

  update(state, dt) {
    this._state = state;
    const s = state?.duel || null;
    const d = clamp(dt || 0, 0, 0.05);
    if (!s || (this._id != null && s.id !== this._id)) this._end();
    this.snap = s;
    this.timeScale = s?.ts ?? 1;
    if (!s) return;
    if (this._id == null) this._begin(s);
    // a local clock between the 25 Hz values
    if (s.t !== this._lastT) {
      this._lastT = s.t;
      this._lt = Math.max(this._lt, s.t);
    } else this._lt += d;

    const input = this.getInput();
    const pad = this.getPadInfo();
    this.hud.setDevice(input?.lastInputSource || 'keyboard', Boolean(pad?.isPlayStation));
    if (s.k === 'one') {
      if (s.ph === 'choose') {
        this.hud.setTimer(1 - this._lt / (ONE_ON_ONE_TUNING.CHOOSE_SEC + NET_EXTRA_CHOOSE));
        const locked = this._role === 'attack' ? s.aL : this._role === 'keep' ? s.kL : false;
        if (locked && !this._lockShown) {
          this._lockShown = true;
          this.hud.lockChoice(this._pick);
        }
      } else if (s.a && s.kp) this._reveal(s.a, s.kp, s.aA, s.aK);
    } else if (s.k === 'line') {
      if (s.ph === 'qte') this._updateRing(s);
      else if (s.g && !this._graded) {
        this._graded = true;
        this.hud.ringGrade(s.g);
      }
    }
  }

  _begin(s) {
    this._id = s.id;
    this._kind = s.k;
    this._pick = -1;
    this._lt = s.t || 0;
    this._lastT = s.t;
    this._graded = false;
    this._revealed = false;
    this._lockShown = false;
    const input = this.getInput();
    const isPlayStation = Boolean(this.getPadInfo()?.isPlayStation);
    if (s.k === 'one') {
      this._role = s.team === this.myTeam ? 'attack' : s.def === this.myTeam && s.kh ? 'keep' : 'watch';
      const attack = this._role !== 'keep';
      this.hud.showChoice({
        role: this._role,
        names: (attack ? DUEL_ATTACK : DUEL_KEEP).map((k) => (attack ? DUEL_ATTACK_NAMES[k] : DUEL_KEEP_NAMES[k])),
        input,
        isPlayStation,
      });
    } else {
      this._role = s.team === this.myTeam && s.hu ? 'defend' : 'watch';
      if (s.hu) {
        this.hud.showRing({ role: this._role, input, isPlayStation });
        this._updateRing(s);
      }
    }
  }

  _end() {
    if (this._id == null) return;
    if (this._kind === 'one') this.hud.hideChoice();
    else this.hud.hideRing();
    this._id = null;
    this._kind = null;
    this._role = null;
    this.snap = null;
    this.timeScale = 1;
  }

  _updateRing(s) {
    const T = LINE_CLEAR_TUNING;
    const cam = this.world?.cameraController?.camera;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.45;
    if (cam) {
      const v = this.world.playerById?.get(s.dfd);
      const p = this._v;
      const pl = this._state?.players?.find((q) => q.id === s.dfd);
      if (v?.root) p.copy(v.root.position);
      else if (pl) p.set(pl.pos.x, 0, pl.pos.z);
      p.y += 2.6;
      p.project(cam);
      const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
      const W = rect?.width || window.innerWidth;
      const H = rect?.height || window.innerHeight;
      x = clamp((rect?.left || 0) + ((p.x + 1) / 2) * W, 160, W - 160); // the hint under the ring stays on screen
      y = clamp((rect?.top || 0) + ((1 - p.y) / 2) * H - 70, 140, H - 90);
    }
    const t = this._lt;
    const e = t - T.QTE_SEC;
    const k = e <= 0 ? lerp(T.RING_START, 1, t / T.QTE_SEC) : 1 - (e / T.LATE_SEC) * 0.3;
    this.hud.updateRing(x, y, k, Math.abs(e) <= T.GOOD);
  }

  dispose() {
    this.stop();
    this.hud.dispose();
  }
}
