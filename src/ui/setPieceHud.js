// Fouls, cards, penalties and direct free kicks — presentation (engine side: fouls.js, setPieces.js).
//
//  - whistle + "Faul!" toast on a foul, a broadcast card pop ("Żółta kartka — #6 URYGA") on a booking;
//  - penalty / red direct free kick: a short cinematic framing (behind the taker; for a blue penalty
//    behind the red keeper) through world.cameraController.setCinematic(pose), released ~1.5 s after the
//    kick (at once on a goal so the celebration camera takes over);
//  - overlay: the aim reticle projected onto the goal mouth, the dotted flight preview (free kick), the
//    power bar with its sweet spot, the curl pips and — on a blue penalty — the keeper's side picker;
//  - routines (schematy, setPieces.js SET_PIECE_ROUTINES): the local human's corner / direct free kick
//    shows its options with the keys (tappable on touch: the same press as the key);
//  - the set-piece QTEs (header duel / wall jump): SetPieceQteHud (setPieceQteHud.js), owned here.
// "The local human" = offline red, online state.myTeam (the defending human's free kick is framed too:
// the wall jump is timed from behind the taker).
//
// main.js: new SetPieceHud({ engine, world, audio, hud, container }), handleEvent(evt) for every match
// event, update(state, dt) once per frame AFTER world.syncState (the overlay projects with the camera the
// frame was rendered with), reset() for a new match.

import * as THREE from 'three';
import './setPiece.css';
import { escapeHtml, getShirtNumber, getSurname, TEAM_NAMES, keyCap, padGlyph } from './playerHelpers.js';
import { SET_PIECE_ROUTINES } from '../game/setPieces.js';
import { SetPieceQteHud } from './setPieceQteHud.js';
import { t } from '../i18n.js';

const RT_KEYS = { pass: 'S', lob: 'A', through: 'W', shoot: 'D' };
const RT_PAD = { pass: 'a', lob: 'b', through: 'y', shoot: 'x' };
// corner: D still crosses it to the team-mate picked with the stick
const CORNER_AIM = Object.freeze({ id: 'aim', label: t('Do wskazanego'), key: 'shoot' });
// routine labels shown here, by routine id (setPieces.js keeps its Polish labels: it also runs on the server)
const RT_LABELS = Object.freeze({
  near: t('Bliższy słupek'),
  far: t('Dalszy słupek'),
  short: t('Krótko'),
  shot: t('Strzał'),
  cross_run: t('Dośrodkowanie na wbiegającego'),
  short_shot: t('Krótko i strzał z dystansu'),
});

export const SET_PIECE_HUD_TUNING = Object.freeze({
  PEN_CAM_BACK: 6.2, // red penalty: camera this far behind the ball...
  PEN_CAM_UP: 3.0, // ...this high
  PEN_CAM_SIDE: 2.1, // ...and off to the side (the taker stands in line with the ball)
  PEN_FOV: 40,
  FK_CAM_BACK: 6.2,
  FK_CAM_UP: 3.5,
  FK_CAM_SIDE: 1.6,
  FK_FOV: 42,
  KEEPER_CAM_BEHIND: 1.55, // blue penalty: inside the red goal, behind the keeper
  KEEPER_CAM_UP: 2.65,
  KEEPER_FOV: 52,
  HOLD_AFTER_PEN: 1.45, // the framing follows the ball this long after the kick
  HOLD_AFTER_FK: 1.7,
  FOLLOW_RATE: 5.5,
  CARD_SEC: 2.6,
});

const H = SET_PIECE_HUD_TUNING;
const SHOT_TYPES = new Set(['penalty', 'free_kick']);

export class SetPieceHud {
  constructor({ engine, world, audio = null, hud = null, container, isBusy = null }) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.hud = hud;
    this.container = container;
    this.isBusy = typeof isBusy === 'function' ? isBusy : null;
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 42 };
    this.camMode = null; // null | 'taker' | 'keeper' | 'follow'
    this.followT = 0;
    this._tmp = new THREE.Vector3();
    this._cardTimer = null;
    this._me = 'red';
    this._mount();
    this.qteHud = new SetPieceQteHud({ container, engine, hud });
  }

  _mount() {
    const root = document.createElement('div');
    root.className = 'spk-root';
    root.innerHTML = `
      <svg class="spk-path" data-el="path" aria-hidden="true"></svg>
      <div class="spk-reticle" data-el="reticle" aria-hidden="true"><span class="spk-ret-ring"></span><span class="spk-ret-dot"></span></div>
      <div class="spk-panel" data-el="panel" aria-hidden="true">
        <div class="spk-power" data-el="power">
          <span class="spk-label">${t('Siła')}</span>
          <span class="spk-track">
            <span class="spk-sweet" data-el="sweet"></span>
            <span class="spk-over" data-el="over"></span>
            <span class="spk-fill" data-el="fill"></span>
          </span>
        </div>
        <div class="spk-curl" data-el="curl">
          <span class="spk-label">${t('Podkręcenie')}</span>
          <span class="spk-pips" data-el="pips"></span>
        </div>
      </div>
      <div class="spk-dive" data-el="dive" aria-live="polite">
        <span class="spk-dive-title">${t('Bronisz karnego — wybierz stronę')}</span>
        <span class="spk-dive-opts">
          <span class="spk-dive-opt" data-side="-1">${t('◀ Lewo')}</span>
          <span class="spk-dive-opt" data-side="0">${t('Środek')}</span>
          <span class="spk-dive-opt" data-side="1">${t('Prawo ▶')}</span>
        </span>
      </div>
      <div class="spk-rt" data-el="rt">
        <span class="spk-rt-title" data-el="rt-title">${t('Schemat')}</span>
        <span class="spk-rt-opts" data-el="rt-opts"></span>
      </div>
      <div class="spk-card" data-el="card" role="status" aria-live="assertive">
        <span class="spk-card-shape" data-el="card-shape"></span>
        <span class="spk-card-text">
          <span class="spk-card-kind" data-el="card-kind"></span>
          <span class="spk-card-name" data-el="card-name"></span>
        </span>
      </div>`;
    this.container.appendChild(root);
    this.root = root;
    this.els = {};
    root.querySelectorAll('[data-el]').forEach((n) => {
      this.els[n.dataset.el] = n;
    });
    this.diveOpts = Array.from(root.querySelectorAll('.spk-dive-opt'));
    this._curlShown = null;
    this._rtKey = '';
    // routine buttons: press on pointer down, release on up (D on a free kick is hold-and-release power)
    this._rtHeld = null;
    const release = () => {
      const k = this._rtHeld;
      this._rtHeld = null;
      if (k) this.engine?.input?.setTouchButton?.(k, false);
    };
    this.els['rt-opts'].addEventListener('pointerdown', (e) => {
      const btn = e.target?.closest?.('[data-key]');
      const input = this.engine?.input;
      if (!btn || !input?.setTouchButton) return;
      e.preventDefault();
      release();
      const prev = input.lastInputSource;
      this._rtHeld = btn.dataset.key;
      input.setTouchButton(btn.dataset.key, true);
      if (e.pointerType === 'mouse') input.lastInputSource = prev;
    });
    this._onRtUp = release;
    window.addEventListener('pointerup', this._onRtUp);
    window.addEventListener('pointercancel', this._onRtUp);
  }

  // ------------------------------------------------------------------ events
  handleEvent(evt) {
    if (!evt?.type) return;
    switch (evt.type) {
      case 'foul': {
        this.audio?.playWhistle?.('kickoff');
        this.hud?.showToast(evt.restart === 'penalty' ? t('Faul! — rzut karny!') : t('Faul! — rzut wolny'), 1700);
        if (evt.victimTeam === 'red') this.engine?.rumble?.({ duration: 160, strong: 0.5, weak: 0.3 });
        if (evt.restart === 'penalty') this.world?.triggerCrowdExcitement?.(0.9);
        break;
      }
      case 'card':
        this.showCard(evt);
        break;
      case 'wall_block':
        this.hud?.showToast(t('Zablokowane przez mur'), 1200);
        break;
      case 'set_piece_routine':
        if (evt.team === this._me && evt.label) this.hud?.showToast(t('Schemat: {label}', { label: RT_LABELS[evt.routine] || evt.label }), 1300);
        break;
      case 'goal':
      case 'kickoff':
      case 'second_half':
      case 'halftime':
      case 'fulltime':
        this._release();
        break;
      default:
        break;
    }
  }

  showCard(evt) {
    const el = this.els.card;
    if (!el) return;
    const red = evt.card === 'red';
    const p = evt.player || null;
    const kind = red ? (evt.secondYellow ? t('Druga żółta — czerwona kartka') : t('Czerwona kartka')) : t('Żółta kartka');
    const num = p ? getShirtNumber(p) : '';
    const name = p ? getSurname(p) : TEAM_NAMES[evt.team]?.full || '';
    this.els['card-kind'].textContent = kind;
    this.els['card-name'].innerHTML = `${num ? `<span class="spk-card-num">#${escapeHtml(num)}</span>` : ''}${escapeHtml(name)}`;
    el.classList.toggle('is-red', red);
    el.classList.toggle('is-second', Boolean(evt.secondYellow));
    el.classList.toggle('is-blue-team', evt.team === 'blue');
    el.classList.remove('is-visible');
    void el.offsetWidth;
    el.classList.add('is-visible');
    clearTimeout(this._cardTimer);
    this._cardTimer = setTimeout(() => el.classList.remove('is-visible'), H.CARD_SEC * 1000 + (red ? 600 : 0));
    if (red) {
      this.audio?.playOoh?.();
      setTimeout(() => this.hud?.showToast(t('{team} w osłabieniu', { team: TEAM_NAMES[evt.team]?.full || '' }), 1800), 900);
    }
  }

  // ------------------------------------------------------------------ camera
  _cc() {
    return this.world?.cameraController || null;
  }

  _hold(mode) {
    const cc = this._cc();
    if (!cc) return;
    this.camMode = mode;
    if (cc.cinematic !== this.pose) cc.setCinematic(this.pose);
    // close-up: no name tags / rings floating in front of the lens (same switch as the goal replay)
    if (this.world && !this.world.hideDecor) {
      this.world.hideDecor = true;
      this._decorHidden = true;
    }
  }

  _release() {
    const cc = this._cc();
    if (cc && cc.cinematic === this.pose) cc.setCinematic(null);
    if (this._decorHidden && this.world) this.world.hideDecor = false;
    this._decorHidden = false;
    this.camMode = null;
    this.followT = 0;
  }

  _framePiece(state, sp) {
    const shot = sp.shot;
    const rest = shot.restPos;
    const gx = shot.goalX;
    const pose = this.pose;
    const pen = sp.type === 'penalty';
    const back = pen ? H.PEN_CAM_BACK : H.FK_CAM_BACK;
    const up = pen ? H.PEN_CAM_UP : H.FK_CAM_UP;
    const side = pen ? H.PEN_CAM_SIDE : H.FK_CAM_SIDE;
    let dx = gx - rest.x;
    let dz = -rest.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    // Behind the striker looking at goal for both attacking and defending penalties so the striker,
    // ball, and goalkeeper are all in frame. Keep a fixed side offset when defending so the camera
    // never telegraphs the AI taker's corner.
    const me = state.myTeam || 'red';
    const s = sp.team === me ? Math.sign(shot.aim.z - rest.z) || 1 : 1;
    pose.position.set(rest.x - dx * back - dz * side * -s, up, rest.z - dz * back + dx * side * -s);
    // a point just in front of the goal mouth, on the ball-goal line
    const k = pen ? 1.2 : 3.0;
    pose.lookAt.set(gx - dx * k, pen ? 1.05 : 1.25, -dz * k);
    pose.fov = pen ? H.PEN_FOV : H.FK_FOV;
    this._hold(sp.team === me ? 'taker' : 'keeper');
  }

  // ------------------------------------------------------------------ per frame
  update(state, dt) {
    if (!state) return;
    const me = state.myTeam || 'red';
    this._me = me;
    if (this.isBusy?.()) {
      if (this.camMode) this._release();
      this._drawOverlay(state, null, null);
      this._drawRoutines(null, me);
      this.qteHud.update(state, dt, (x, y, z) => this._project(x, y, z), true);
      return;
    }
    const sp = state.phase === 'set_piece' ? state.setPiece : null;
    const shotPiece = sp && SHOT_TYPES.has(sp.type) && sp.shot;
    // our penalty / free kick, a penalty against us, and a direct free kick at our wall (the jump is ours to time)
    const framed = shotPiece && sp.takerSet && (sp.type === 'penalty' || sp.team === me || sp.type === 'free_kick');

    if (framed) {
      this._framePiece(state, sp);
      this._lastPiece = { type: sp.type, team: sp.team };
    } else if (this.camMode === 'taker' || this.camMode === 'keeper') {
      // the kick: follow the ball a moment from the same spot
      if (state.phase === 'playing') {
        this.camMode = 'follow';
        this.followT = 0;
      } else {
        this._release();
      }
    }
    if (this.camMode === 'follow') {
      this.followT += dt;
      const hold = this._lastPiece?.type === 'penalty' ? H.HOLD_AFTER_PEN : H.HOLD_AFTER_FK;
      const b = state.ball?.pos;
      if (b) {
        this._tmp.set(b.x, Math.max(0.6, b.y), b.z);
        this.pose.lookAt.lerp(this._tmp, 1 - Math.exp(-H.FOLLOW_RATE * dt));
      }
      const keeperHas = state.players?.some((p) => p.isGK && p.hasBall);
      if (this.followT >= hold || state.phase !== 'playing' || (keeperHas && this.followT > 0.7)) this._release();
    }

    this._drawOverlay(state, sp, framed ? sp : null);
    this._drawRoutines(sp, me);
    this.qteHud.update(state, dt, (x, y, z) => this._project(x, y, z), false);
  }

  /** Routine options for the local human's corner / direct free kick (before it is played). */
  _drawRoutines(sp, me) {
    const el = this.els.rt;
    const open =
      sp &&
      sp.team === me &&
      (sp.type === 'corner' || sp.type === 'free_kick') &&
      sp.takerSet &&
      sp.ready &&
      !sp.rt &&
      !sp.shot?.runup &&
      !sp.shot?.charging;
    el.classList.toggle('is-on', Boolean(open));
    if (!open) return;
    const input = this.engine?.input;
    const device = input?.lastInputSource || 'keyboard';
    const ps = Boolean(this.engine?.getGamepadInfo?.()?.isPlayStation);
    const key = `${sp.type}:${device}:${ps}`;
    if (key === this._rtKey) return;
    this._rtKey = key;
    const list = sp.type === 'corner' ? [...SET_PIECE_ROUTINES.corner, CORNER_AIM] : SET_PIECE_ROUTINES.free_kick;
    const glyph = (k) => (device === 'touch' ? '' : device === 'gamepad' ? padGlyph(RT_PAD[k], ps) : keyCap(RT_KEYS[k]));
    this.els['rt-title'].textContent = sp.type === 'corner' ? t('Rzut rożny — schemat') : t('Rzut wolny — schemat');
    this.els['rt-opts'].innerHTML = list
      .map(
        (r) =>
          `<button type="button" class="spk-rt-opt${r.id === 'aim' ? ' is-minor' : ''}" data-key="${r.key}">${glyph(r.key)}<span class="spk-rt-label">${escapeHtml(RT_LABELS[r.id] || r.label)}</span></button>`
      )
      .join('');
  }

  _project(x, y, z) {
    const cam = this._cc()?.camera;
    if (!cam) return null;
    this._tmp.set(x, y, z).project(cam);
    if (this._tmp.z > 1) return null;
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    return { x: (this._tmp.x * 0.5 + 0.5) * w, y: (-this._tmp.y * 0.5 + 0.5) * h };
  }

  _drawOverlay(state, sp, framed) {
    const shot = framed?.shot || null;
    const me = state?.myTeam || 'red';
    const humanTaker = Boolean(shot && framed.team === me);
    const keeperPick = Boolean(shot && framed.team !== me && framed.type === 'penalty');
    this.root.classList.toggle('is-aiming', humanTaker && !shot.runup);
    this.root.classList.toggle('is-ready', Boolean(framed?.ready));
    this.root.classList.toggle('is-fk', framed?.type === 'free_kick');
    this.root.classList.toggle('is-keeper', keeperPick && !shot.runup);

    // reticle on the goal mouth
    const ret = this.els.reticle;
    if (humanTaker && !shot.runup) {
      const p = this._project(shot.goalX, shot.aim.y, shot.aim.z);
      if (p) {
        ret.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        ret.classList.toggle('is-charging', shot.charging);
      }
    }

    // free kick: dotted flight preview (first part only)
    const svg = this.els.path;
    if (humanTaker && framed.type === 'free_kick' && shot.preview && !shot.runup) {
      const pts = shot.preview;
      const n = Math.max(2, Math.ceil(pts.length * 0.58));
      let dots = '';
      for (let i = 1; i < n; i++) {
        const q = this._project(pts[i][0], pts[i][1], pts[i][2]);
        if (!q) continue;
        const o = (1 - i / n).toFixed(2);
        dots += `<circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="${(3.2 - (2 * i) / n).toFixed(2)}" opacity="${o}"/>`;
      }
      svg.innerHTML = dots;
    } else if (svg.innerHTML) {
      svg.innerHTML = '';
    }

    // power bar + curl
    if (humanTaker) {
      const [lo, hi] = shot.sweet;
      this.els.sweet.style.left = `${lo * 100}%`;
      this.els.sweet.style.width = `${(hi - lo) * 100}%`;
      this.els.over.style.left = `${shot.over * 100}%`;
      this.els.over.style.width = `${(1 - shot.over) * 100}%`;
      this.els.fill.style.transform = `scaleX(${shot.charging ? shot.power : 0})`;
      const zone = shot.power > shot.over ? 'over' : shot.power >= lo && shot.power <= hi ? 'sweet' : 'off';
      this.els.power.dataset.zone = shot.charging ? zone : 'idle';
      const curlKey = framed.type === 'free_kick' ? `${shot.curl}/${shot.curlMax}` : '';
      if (curlKey !== this._curlShown) {
        this._curlShown = curlKey;
        let pips = '';
        for (let i = -shot.curlMax; i <= shot.curlMax; i++) {
          const on = shot.curl < 0 ? i < 0 && i >= shot.curl : shot.curl > 0 ? i > 0 && i <= shot.curl : i === 0;
          pips += `<span class="spk-pip${i === 0 ? ' is-mid' : ''}${on ? ' is-on' : ''}"></span>`;
        }
        this.els.pips.innerHTML = `<span class="spk-arrow">◀</span>${pips}<span class="spk-arrow">▶</span>`;
      }
    }

    // blue penalty: the keeper's side
    if (keeperPick) {
      const s = String(shot.diveScreen || 0);
      for (const o of this.diveOpts) o.classList.toggle('is-on', o.dataset.side === s);
    }
  }

  reset() {
    this._release();
    this.qteHud?.reset();
    this.els.rt?.classList.remove('is-on');
    this._rtKey = '';
    if (this._rtHeld) this._onRtUp?.();
    clearTimeout(this._cardTimer);
    this.els.card?.classList.remove('is-visible');
    this.root.classList.remove('is-aiming', 'is-ready', 'is-fk', 'is-keeper');
    if (this.els.path) this.els.path.innerHTML = '';
    this._curlShown = null;
  }

  dispose() {
    this.reset();
    window.removeEventListener('pointerup', this._onRtUp);
    window.removeEventListener('pointercancel', this._onRtUp);
    this.qteHud?.dispose();
    this.root?.remove();
  }
}
