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
//  - the set-piece QTEs (header duel / wall jump): SetPieceQteHud (setPieceQteHud.js), owned here;
//  - BRAMKARZ W POLE KARNE (game/keeperUp.js): late, one goal down, our corner / long free kick: a pulsing
//    button (Q / pad LB, tappable: the same switch press) sends the keeper up; toasts + the stands' surge.
//  - PŁASKI STRZAŁ POD MUREM (setPieces.js shot.lo): the taker's "Po ziemi" toggle in the aiming panel
//    (W / pad Y, tappable: the same through press), the reticle drops onto the grass; a warning when the rival
//    keeps a krokodyl down behind the wall;
//  - KROKODYL ZA MUREM (setPieces.js shot.cr): the defending human's button (A / pad B, tappable: the same
//    lob press) lays a man down behind the wall / calls him back; toasts, sparks and the stands for a block by
//    the krokodyl and for a ball that went under the jumping wall.
// "The local human" = offline red, online state.myTeam (the defending human's free kick is framed too:
// the wall jump is timed from behind the taker).
//
// main.js: new SetPieceHud({ engine, world, audio, hud, container }), handleEvent(evt) for every match
// event, update(state, dt) once per frame AFTER world.syncState (the overlay projects with the camera the
// frame was rendered with), reset() for a new match.

import * as THREE from 'three';
import './setPiece.css';
import { escapeHtml, getShirtNumber, getSurname, TEAM_NAMES, keyCap, actionKeyCap, actionPadGlyph, padGlyph } from './playerHelpers.js';
import { SET_PIECE_ROUTINES } from '../game/setPieces.js';
import { SetPieceQteHud } from './setPieceQteHud.js';
import { t } from '../i18n.js';
import { bookingWords, currentEra } from '../game/retroEra.js';

const RT_KEYS = { pass: 'S', lob: 'A', through: 'W', shoot: 'D', skill: 'R' };
const RT_PAD = { pass: 'a', lob: 'b', through: 'y', shoot: 'x', skill: 'r3' };
// PŁASKI STRZAŁ POD MUREM / KROKODYL ZA MUREM: the presses they share with the routines' keys
const LOW_KEY = { kb: 'W', pad: 'y', touch: 'through' };
const CROC_KEY = { kb: 'A', pad: 'b', touch: 'lob' };
// corner: D still crosses it to the team-mate picked with the stick
const CORNER_AIM = Object.freeze({ id: 'aim', label: t('Do wskazanego'), key: 'shoot' });
// routine labels shown here, by routine id (setPieces.js keeps its Polish labels: it also runs on the server)
const RT_LABELS = Object.freeze({
  tap: t('Trąć i rusz'), // BLIND FUTBOL: two at the ball
  near: t('Bliższy słupek'),
  far: t('Dalszy słupek'),
  short: t('Krótko'),
  shot: t('Strzał'),
  cross_run: t('Dośrodkowanie na wbiegającego'),
  short_shot: t('Krótko i strzał z dystansu'),
  dummy: t('Zmyłka'), // DWÓCH PRZY PIŁCE: the decoy steps over the ball

});

export const SET_PIECE_HUD_TUNING = Object.freeze({
  PEN_CAM_BACK: 6.2, // red penalty: camera this far behind the ball...
  PEN_CAM_UP: 3.0, // ...this high
  PEN_CAM_SIDE: 2.1, // ...and off to the side, away from the taker's run-up line (never the aimed corner)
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
  // our throw-in / corner: the camera behind the taker, looking the way he plays it in (what is in front of
  // him); it glides in from the match camera and back out after the delivery, the arrows / stick follow it
  TI_CAM_BACK: 5.2, // throw-in: behind the ball along the throw...
  TI_CAM_UP: 4.2,
  TI_CAM_SIDE: 1.5, // ...over his shoulder (up the pitch side), not straight through him
  TI_LOOK_AHEAD: 13, // ...looking at a point this far into the pitch
  TI_FOV: 54,
  CORNER_CAM_BACK: 4.8,
  CORNER_CAM_UP: 4.4,
  CORNER_CAM_SIDE: 1.2,
  CORNER_LOOK_AHEAD: 11, // the penalty spot is ~13.5 off the corner flag
  CORNER_FOV: 50,
  LOOK_Y: 0.7,
  GLIDE_SEC: 1.1, // glide in from the match camera: smootherstep (starts and lands with no jolt)...
  GLIDE_PER_M: 0.018, // ...longer the further it flies (from the far touchline: ~1.9 s)
  GLIDE_MAX: 2.0,
});

const DELIVERY_TYPES = new Set(['throw_in', 'corner']);

const H = SET_PIECE_HUD_TUNING;
const LOW_RETICLE_Y = 0.44; // the low drive's reticle: ball height on the goal line (physics BALL_RADIUS)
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
    this.camMode = null; // null | 'taker' | 'keeper' | 'follow' | 'delivery'
    const sp0 = () => ({ x: 0, v: 0 });
    this._glide = { t: 0, from: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 44 } };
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
        <div class="spk-low" data-el="low">
          <span class="spk-label">${t('Po ziemi')}</span>
          <button type="button" class="spk-low-btn" data-el="low-btn" tabindex="-1" aria-pressed="false">
            <span class="spk-low-key" data-el="low-key"></span>
            <span class="spk-low-state" data-el="low-state"></span>
          </button>
        </div>
        <div class="spk-low-note" data-el="low-note"></div>
      </div>
      <div class="spk-dive" data-el="dive" aria-live="polite">
        <span class="spk-dive-title">${t('Bronisz karnego — wybierz stronę')}</span>
        <span class="spk-dive-opts">
          <span class="spk-dive-opt" data-side="-1">${t('◀ Lewo')}</span>
          <span class="spk-dive-opt" data-side="0">${t('Środek')}</span>
          <span class="spk-dive-opt" data-side="1">${t('Prawo ▶')}</span>
        </span>
      </div>
      <button type="button" class="spk-ku" data-el="ku" tabindex="-1">
        <span class="spk-ku-key" data-el="ku-key"></span>
        <span class="spk-ku-text">
          <span class="spk-ku-title">${t('Bramkarz w pole karne!')}</span>
          <span class="spk-ku-sub" data-el="ku-sub"></span>
        </span>
      </button>
      <button type="button" class="spk-ku spk-croc" data-el="croc" tabindex="-1" aria-pressed="false">
        <span class="spk-ku-key" data-el="croc-key"></span>
        <span class="spk-ku-text">
          <span class="spk-ku-title" data-el="croc-title"></span>
          <span class="spk-ku-sub" data-el="croc-sub"></span>
        </span>
      </button>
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
    // Bramkarz w pole karne: the button is the switch press (Q / pad LB) that calls him up (keeperUp.js)
    this.els.ku.addEventListener('pointerdown', (e) => {
      const input = this.engine?.input;
      if (!input?.setTouchButton || !this.els.ku.classList.contains('is-offer')) return;
      e.preventDefault();
      release();
      const prev = input.lastInputSource;
      this._rtHeld = 'switch';
      input.setTouchButton('switch', true);
      if (e.pointerType === 'mouse') input.lastInputSource = prev;
    });
    this._kuKey = '';
    // the low drive's toggle (the through press) and the krokodyl (the lob press): one tap each
    const tap = (el, key, ok) =>
      el.addEventListener('pointerdown', (e) => {
        const input = this.engine?.input;
        if (!input?.setTouchButton || !ok()) return;
        e.preventDefault();
        release();
        const prev = input.lastInputSource;
        this._rtHeld = key;
        input.setTouchButton(key, true);
        if (e.pointerType === 'mouse') input.lastInputSource = prev;
      });
    tap(this.els['low-btn'], LOW_KEY.touch, () => this.root.classList.contains('is-aiming') && this.root.classList.contains('is-fk'));
    tap(this.els.croc, CROC_KEY.touch, () => this.els.croc.classList.contains('is-on'));
    this._lowKey = '';
    this._crocKey = '';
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
        let text = evt.advantageBack ? t('Brak korzyści — rzut wolny') : evt.restart === 'penalty' ? t('Faul! — rzut karny!') : t('Faul! — rzut wolny');
        // BLIND FUTBOL: the team's fouls of the half, and the 8 m penalty they bring
        if (evt.double) text = t('{n}. faul drużyny — karny przedłużony z 8 m!', { n: evt.teamFouls });
        else if (evt.teamFouls && !evt.advantageBack) text = `${text} · ${t('faul drużyny: {n}', { n: evt.teamFouls })}`;
        this.hud?.showToast(text, evt.teamFouls ? 2400 : 1700);
        if (evt.victimTeam === 'red') this.engine?.rumble?.({ duration: 160, strong: 0.5, weak: 0.3 });
        if (evt.restart === 'penalty') this.world?.triggerCrowdExcitement?.(0.9);
        break;
      }
      case 'blind_keeper_out':
        this.audio?.playWhistle?.('kickoff');
        this.hud?.showToast(t('Bramkarz poza swoim polem — rzut karny z 6 m!'), 2400);
        if (evt.victimTeam === 'red') this.engine?.rumble?.({ duration: 160, strong: 0.5, weak: 0.3 });
        this.world?.triggerCrowdExcitement?.(0.9);
        break;
      case 'card':
        this.showCard(evt);
        break;
      case 'wall_block':
        this.hud?.showToast(t('Zablokowane przez mur'), 1200);
        break;
      case 'free_kick_croc': {
        // KROKODYL ZA MUREM: laid down / called back (the taker sees the rival's; the defender his own)
        const mine = evt.team === this._me;
        const text = evt.on ? (mine ? t('Krokodyl leży za murem') : t('Rywale kładą krokodyla za murem')) : mine ? t('Krokodyl wstaje') : t('Krokodyl rywali wstaje');
        this.hud?.showToast(text, 1300);
        break;
      }
      case 'croc_block': {
        // the low drive into the man lying behind the wall
        const mine = evt.team === this._me;
        this.hud?.showToast(mine ? t('Krokodyl zatrzymał płaski strzał!') : t('Krokodyl za murem zablokował strzał'), 1500);
        if (evt.pos) this.world?.triggerSaveFx?.(evt.pos, evt.team, false);
        this.world?.cameraController?.addShake?.(0.22);
        this.world?.triggerCrowdExcitement?.(mine ? 0.85 : 0.6);
        this.world?.triggerPlayerExpression?.(evt.playerId, 'joy', 1.1);
        if (mine) this.engine?.rumble?.({ duration: 150, strong: 0.55, weak: 0.45 }, evt.team);
        break;
      }
      case 'wall_under': {
        // the low drive went under the jumping wall (evt.team: the taker's side)
        const mine = evt.team === this._me;
        this.hud?.showToast(mine ? t('Pod murem! Płasko pod skaczącymi') : t('Piłka przeszła pod murem!'), 1400);
        if (evt.pos) this.world?.ballVisual?.triggerKickSpark?.(evt.pos, 0.6, evt.team);
        this.world?.triggerCrowdExcitement?.(0.7);
        break;
      }
      case 'free_kick_dummy': {
        // DWÓCH PRZY PIŁCE: the step-over's outcome, from the taker's side or the wall's
        const text =
          evt.team === this._me
            ? { jump: t('Zmyłka! Mur wyskoczył za wcześnie'), split: t('Zmyłka! Mur się rozsunął'), read: t('Mur nie dał się nabrać'), bit: t('Zmyłka! Mur wyskoczył za wcześnie'), held: t('Mur nie dał się nabrać') }[evt.result]
            : { jump: t('Mur dał się nabrać na zmyłkę!'), split: t('Mur dał się nabrać na zmyłkę!'), read: t('Mur czytał zmyłkę'), bit: t('Mur dał się nabrać na zmyłkę!'), held: t('Zimna krew — mur stoi') }[evt.result];
        if (text) this.hud?.showToast(text, 1500);
        if (evt.result === 'jump' || evt.result === 'split' || evt.result === 'bit') this.world?.triggerCrowdExcitement?.(0.45);
        break;
      }
      case 'set_piece_routine':
        if (evt.team === this._me && evt.label) this.hud?.showToast(t('Schemat: {label}', { label: RT_LABELS[evt.routine] || evt.label }), 1300);
        break;
      case 'keeper_up': {
        // the stands get behind the gamble (audio.js plays the surge / the whistles)
        const mine = evt.team === this._me;
        this.world?.triggerCrowdExcitement?.(mine ? 1.05 : 0.7);
        if (!evt.again) {
          this.hud?.showToast(mine ? t('Bramkarz w pole karne!') : t('Bramkarz rywali w polu karnym — pusta bramka!'), 1800);
        }
        break;
      }
      case 'keeper_back':
        if (evt.team === this._me && evt.reason !== 'restart') this.hud?.showToast(t('Bramkarz wraca do bramki!'), 1200);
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
    // (1932: no cards yet - a caution in the notebook / a sending-off: retroEra.js)
    const kind = bookingWords(currentEra(), evt.card, evt.secondYellow) || (red ? (evt.secondYellow ? t('Druga żółta — czerwona kartka') : t('Czerwona kartka')) : t('Żółta kartka'));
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

  _hold(mode, hideDecor = true) {
    const cc = this._cc();
    if (!cc) return;
    this.camMode = mode;
    if (cc.cinematic !== this.pose) cc.setCinematic(this.pose);
    // close-up: no name tags / rings floating in front of the lens (same switch as the goal replay)
    if (hideDecor && this.world && !this.world.hideDecor) {
      this.world.hideDecor = true;
      this._decorHidden = true;
    }
  }

  _release(glide = false) {
    const cc = this._cc();
    if (cc && cc.cinematic === this.pose) cc.setCinematic(null, { glide });
    this.pose.steer = null;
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
    // ball, and goalkeeper are all in frame. The side offset NEVER follows the aim (it used to swing to the
    // corner being aimed at, so anyone watching the screen, e.g. the keeper in MECZ WE DWÓCH, saw it): on a
    // penalty it is the side away from where the taker waits (setPieces.js: a coin toss, independent of the
    // corner), read once when the framing starts and kept, so he does not cover the ball and nothing moves
    // while he aims. (Our direct free kick still leans the way it is aimed.)
    const me = state.myTeam || 'red';
    if (this.camMode !== 'taker' && this.camMode !== 'keeper') this._penSide = 0;
    if (pen && !this._penSide) {
      const taker = (state.players || []).find((p) => p.id === sp.takerId);
      const tz = taker?.pos ? taker.pos.z - rest.z : 0;
      this._penSide = Math.abs(tz) > 0.05 ? Math.sign(tz) * (Math.sign(dx) || 1) : 1;
    }
    const s = pen ? this._penSide : sp.team === me ? Math.sign(shot.aim.z - rest.z) || 1 : 1;
    pose.position.set(rest.x - dx * back - dz * side * -s, up, rest.z - dz * back + dx * side * -s);
    // a point just in front of the goal mouth, on the ball-goal line
    const k = pen ? 1.2 : 3.0;
    pose.lookAt.set(gx - dx * k, pen ? 1.05 : 1.25, -dz * k);
    pose.fov = pen ? H.PEN_FOV : H.FK_FOV;
    this._hold(sp.team === me ? 'taker' : 'keeper');
  }

  /**
   * Our throw-in / corner: the camera behind the taker looking the way he plays it in (sp.dir from the
   * restart geometry: into the pitch and up it / at the penalty spot). It glides there out of the match
   * camera on springs and stays put (fixed direction: the stick's "up" is along it, pose.steer).
   */
  _frameDelivery(state, sp, dt) {
    const cc = this._cc();
    if (!cc) return;
    const corner = sp.type === 'corner';
    const dl = Math.hypot(sp.dir.x, sp.dir.z) || 1;
    const dx = sp.dir.x / dl;
    const dz = sp.dir.z / dl;
    const back = corner ? H.CORNER_CAM_BACK : H.TI_CAM_BACK;
    const ahead = corner ? H.CORNER_LOOK_AHEAD : H.TI_LOOK_AHEAD;
    // over the shoulder: shifted to his side that faces up the pitch (the way a throw-in mostly goes)
    const sideK = corner ? H.CORNER_CAM_SIDE : H.TI_CAM_SIDE;
    let px = -dz;
    let pz = dx;
    const up = this._attackX(state, sp.team);
    if (px * up < 0 || (Math.abs(px) < 0.2 && corner)) {
      px = -px;
      pz = -pz;
    }
    const tx = sp.spot.x - dx * back + px * sideK;
    const ty = corner ? H.CORNER_CAM_UP : H.TI_CAM_UP;
    const tz = sp.spot.z - dz * back + pz * sideK;
    const lx = sp.spot.x + dx * ahead;
    const lz = sp.spot.z + dz * ahead;
    const fov = corner ? H.CORNER_FOV : H.TI_FOV;
    const g = this._glide;
    const pose = this.pose;
    if (this.camMode !== 'delivery') {
      // take over from the camera on screen now
      const cam = cc.camera;
      const dir = (this._dirTmp ||= new THREE.Vector3());
      cam.getWorldDirection(dir);
      g.from.pos.copy(cam.position);
      g.from.look.copy(cam.position).addScaledVector(dir, 12);
      g.from.fov = cam.fov;
      g.t = 0;
      const far = Math.hypot(tx - cam.position.x, ty - cam.position.y, tz - cam.position.z);
      g.dur = Math.min(H.GLIDE_MAX, H.GLIDE_SEC + far * H.GLIDE_PER_M);
    }
    g.t = Math.min(g.dur, g.t + Math.min(Math.max(dt || 0, 0), 0.05));
    const k = THREE.MathUtils.smootherstep(g.t, 0, g.dur); // zero speed and acceleration at both ends
    pose.position.set(tx, ty, tz).sub(g.from.pos).multiplyScalar(k).add(g.from.pos);
    pose.lookAt.set(lx, H.LOOK_Y, lz).sub(g.from.look).multiplyScalar(k).add(g.from.look);
    pose.fov = g.from.fov + (fov - g.from.fov) * k;
    pose.steer = { x: dx, z: dz }; // screen-up for the arrows / stick while this camera holds
    // the rings / name tags stay: they show who the throw / cross goes to
    this._hold('delivery', false);
  }

  /** +1 / -1: the way `team` attacks along x (snapshot attackDir; red +1 if missing). */
  _attackX(state, team) {
    const a = state.attackDir?.[team];
    return Number.isFinite(a) && a < 0 ? -1 : 1;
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
      this._drawKeeperUp(null, me);
      this._drawCroc(null, me);
      this.qteHud.update(state, dt, (x, y, z) => this._project(x, y, z), true);
      return;
    }
    const sp = state.phase === 'set_piece' ? state.setPiece : null;
    const shotPiece = sp && SHOT_TYPES.has(sp.type) && sp.shot;
    // our penalty / free kick, a penalty against us, and a direct free kick at our wall (the jump is ours to time)
    const framed = shotPiece && sp.takerSet && (sp.type === 'penalty' || sp.team === me || sp.type === 'free_kick');

    // our throw-in / corner: behind the taker (from when he is at the ball until it is played)
    const delivery = sp && DELIVERY_TYPES.has(sp.type) && sp.team === me && sp.takerSet && sp.spot && sp.dir;

    if (framed) {
      this.pose.steer = null;
      this._framePiece(state, sp);
      this._lastPiece = { type: sp.type, team: sp.team };
    } else if (delivery) {
      this._frameDelivery(state, sp, dt);
    } else if (this.camMode === 'delivery') {
      // played (or called off): back to the match camera, gliding
      this._release(true);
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
    this._drawKeeperUp(sp, me);
    this._drawCroc(framed ? sp : null, me);
    this.qteHud.update(state, dt, (x, y, z) => this._project(x, y, z), false);
  }

  /**
   * Bramkarz w pole karne (game/keeperUp.js): our restart offers it (sp.ku 1) -> the pulsing button with
   * its key; called (sp.ku 2) -> a calm "on his way" state until the restart is played.
   */
  _drawKeeperUp(sp, me) {
    const el = this.els.ku;
    const ku = sp && sp.team === me && !sp.rt ? sp.ku || 0 : 0;
    el.classList.toggle('is-on', ku > 0);
    el.classList.toggle('is-offer', ku === 1);
    el.classList.toggle('is-called', ku === 2);
    if (!ku) return;
    const input = this.engine?.input;
    const device = input?.lastInputSource || 'keyboard';
    const ps = Boolean(this.engine?.getGamepadInfo?.()?.isPlayStation);
    const key = `${ku}:${device}:${ps}`;
    if (key === this._kuKey) return;
    this._kuKey = key;
    this.els['ku-key'].innerHTML =
      ku === 2 ? '' : device === 'touch' ? '' : device === 'gamepad' ? actionPadGlyph('lb', ps) : actionKeyCap('Q');
    this.els['ku-sub'].textContent = ku === 2 ? t('Biegnie przez całe boisko…') : t('Pusta bramka przy kontrze');
  }

  /** The key glyph of a press for the device in use ('' on touch: the button itself is the press). */
  _glyph(k) {
    const input = this.engine?.input;
    const device = input?.lastInputSource || 'keyboard';
    const ps = Boolean(this.engine?.getGamepadInfo?.()?.isPlayStation);
    return { key: `${device}:${ps}`, html: device === 'touch' ? '' : device === 'gamepad' ? actionPadGlyph(k.pad, ps) : actionKeyCap(k.kb) };
  }

  /**
   * KROKODYL ZA MUREM: the defending human's button on a direct free kick at his wall (setPieces.js shot.cr:
   * a = he can lay one, on = he is down / on his way). Pulses while it is on offer; once down: "call him back".
   */
  _drawCroc(sp, me) {
    const el = this.els.croc;
    const cr = sp && sp.type === 'free_kick' && sp.team !== me && !sp.shot?.runup && !(sp.sh > 0) ? sp.shot?.cr : null;
    const show = Boolean(cr && (cr.a || cr.on) && !cr.ai);
    el.classList.toggle('is-on', show);
    el.classList.toggle('is-offer', show && !cr.on);
    el.classList.toggle('is-called', show && Boolean(cr.on));
    if (!show) return;
    const g = this._glyph(CROC_KEY);
    const key = `${cr.on}:${g.key}`;
    if (key === this._crocKey) return;
    this._crocKey = key;
    el.setAttribute('aria-pressed', cr.on ? 'true' : 'false');
    this.els['croc-key'].innerHTML = g.html;
    this.els['croc-title'].textContent = cr.on ? t('Krokodyl leży') : t('Krokodyl za murem');
    this.els['croc-sub'].textContent = cr.on ? t('Pilnuje dołu · naciśnij, by wstał') : t('Zatrzyma płaski strzał · kosztuje krycie w polu karnym');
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
      !(sp.sh > 0) && // (KLOCKOWA PIANKA: not while the referee paints the line)
      !sp.rt &&
      !sp.shot?.runup &&
      !sp.shot?.charging &&
      !sp.shot?.dm?.on; // (DWÓCH PRZY PIŁCE: not while the decoy steps over it)
    el.classList.toggle('is-on', Boolean(open));
    if (!open) return;
    const input = this.engine?.input;
    const device = input?.lastInputSource || 'keyboard';
    const ps = Boolean(this.engine?.getGamepadInfo?.()?.isPlayStation);
    const dummy = sp.type === 'free_kick' && Boolean(sp.shot?.dm?.a); // the step-over: once, with the decoy by the ball
    const blind = Boolean(this.engine?.blind);
    const key = `${sp.type}:${device}:${ps}:${dummy}:${blind}`;
    if (key === this._rtKey) return;
    this._rtKey = key;
    const corner = blind ? SET_PIECE_ROUTINES.blind_corner : SET_PIECE_ROUTINES.corner;
    const list = sp.type === 'corner' ? [...corner, CORNER_AIM] : SET_PIECE_ROUTINES.free_kick.filter((r) => r.id !== 'dummy' || dummy);
    const glyph = (k) => (device === 'touch' ? '' : device === 'gamepad' ? actionPadGlyph(RT_PAD[k], ps) : actionKeyCap(RT_KEYS[k]));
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
    this.root.classList.toggle('is-ready', Boolean(framed?.ready && !(framed.sh > 0))); // (not while the referee paints)
    this.root.classList.toggle('is-fk', framed?.type === 'free_kick');
    this.root.classList.toggle('is-keeper', keeperPick && !shot.runup);
    // MECZ WE DWÓCH: both players watch one screen, so on a penalty the reticle would show the keeper the
    // corner; the taker aims blind (the power bar stays)
    this.root.classList.toggle('is-blind', Boolean(state?.localVersus && framed?.type === 'penalty'));

    // reticle on the goal mouth (PŁASKI STRZAŁ POD MUREM: down on the grass, the height does not count)
    const ret = this.els.reticle;
    const low = Boolean(humanTaker && framed.type === 'free_kick' && shot.lo);
    if (humanTaker && !shot.runup) {
      const p = this._project(shot.goalX, low ? LOW_RETICLE_Y : shot.aim.y, shot.aim.z);
      if (p) {
        ret.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        ret.classList.toggle('is-charging', shot.charging);
      }
    }
    ret.classList.toggle('is-low', low);
    if (humanTaker && framed.type === 'free_kick') this._drawLow(shot);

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

  /** PŁASKI STRZAŁ POD MUREM: the "Po ziemi" toggle with its key, and the krokodyl warning. */
  _drawLow(shot) {
    const g = this._glyph(LOW_KEY);
    const crocDown = Boolean(shot.cr?.on);
    const key = `${shot.lo ? 1 : 0}:${crocDown}:${g.key}`;
    if (key === this._lowKey) return;
    this._lowKey = key;
    const btn = this.els['low-btn'];
    btn.classList.toggle('is-on', Boolean(shot.lo));
    btn.setAttribute('aria-pressed', shot.lo ? 'true' : 'false');
    this.els['low-key'].innerHTML = g.html;
    this.els['low-state'].textContent = shot.lo ? t('Płasko pod murem') : t('Wyłączone');
    const note = this.els['low-note'];
    note.textContent = crocDown ? t('Krokodyl za murem — płasko nie przejdzie') : shot.lo ? t('Przejdzie pod skaczącym murem') : '';
    note.classList.toggle('is-warn', crocDown);
  }

  reset() {
    this._release();
    this.qteHud?.reset();
    this.els.rt?.classList.remove('is-on');
    this._rtKey = '';
    this.els.ku?.classList.remove('is-on', 'is-offer', 'is-called');
    this._kuKey = '';
    this.els.croc?.classList.remove('is-on', 'is-offer', 'is-called');
    this._crocKey = '';
    this._lowKey = '';
    this.els.reticle?.classList.remove('is-low');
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
