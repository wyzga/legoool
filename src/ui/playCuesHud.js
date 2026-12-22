// HUD cues for three small mechanics, read from the match state like the world badges (src/scene/playCues.js),
// so they work offline (engine state) and online (snapshot) alike:
//   - KLEPKA: a team-mate is on a give-and-go run for our player on the ball -> "S — oddaj klepkę"
//     (players[].oneTwoFor, src/game/klepkaCall.js);
//   - OD TYŁU!: our defender is behind the rival carrier within slide range -> a slide now is a card
//     (slideRiskFromBehind, src/game/foulRisk.js);
//   - IDEALNIE!: our shot was released in the power bar's sweet spot (flashPerfect, from the 'shot' event's
//     perfect flag, src/game/shotSweetSpot.js);
//   - ZASTAW: our man on the ball has a rival right on his back -> "F — zastaw piłkę" (shielding.js). Only
//     until he has shielded once (then the player knows it; for the rest of the session).
//   - POMOC: a rival holds the ball up (shielding) with our man right there -> "F (przytrzymaj) — zawołaj kolegę"
//     (PODWOJENIE, shielding.js). The first HELP_HINT.TIMES times in a session.
//   - WYJŚCIE: a rival outfielder runs at our goal with nobody goal-side of him -> "W (przytrzymaj) — wyjście
//     bramkarza" (matchEngine._stepKeeperCall). Only until our keeper has been called out once (state gkCalled).
//   - RETRO (camera.js 'top', Z góry): after 5 s of live play in the top-down camera, a wink at the old 16-bit
//     top-down footie: a floppy and "Amiga się nie przegrzeje. Graj dalej!". Once a session, gone at once when
//     the camera changes. (getCameraMode is set by main.js.)
//   - STRZAŁKI DO PARTNERÓW: on the close cameras, while we have the ball, team-mates out of frame get an arrow
//     with their number at the screen edge, green when worth the pass (offscreenPips.js; getCameraController
//     is set by main.js). Hidden with the rest of the cues (replays, VAR, pause, menus).
// Prompts show the key / pad glyph / touch button of the device in use (input.lastInputSource).
import './playCues.css';
import { getTouchLayout } from '../game/touchLayout.js';
import { keyCap, actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { slideRiskFromBehind } from '../game/foulRisk.js';
import { t } from '../i18n.js';
import { currentEra, showsCards } from '../game/retroEra.js';
import { OffscreenPips } from './offscreenPips.js';

const PERFECT_MS = 950;
// ZASTAW hint: a rival this close (m) behind / beside our carrier (cos vs his facing below BEHIND_COS), our
// man not running away from him (speed below MAX_SPEED)
const SHIELD_HINT = { RANGE: 2.8, BEHIND_COS: 0.25, MAX_SPEED: 5.5 };
// POMOC hint: our man this close (m) to the shielding rival; how many times it is shown
const HELP_HINT = { RANGE: 8, TIMES: 4 };
// WYJŚCIE hint: the rival carrier between NEAR and FAR m of our goal, none of ours within LANE m of his line to it
const KEEPER_HINT = { NEAR: 7, FAR: 22, LANE: 1.6 };
// RETRO: live play (s) in the top-down camera before the wink, and how long it stays (ms)
const RETRO = { AFTER_SEC: 5, SHOW_MS: 4600, OUT_MS: 420 };

export class PlayCuesHud {
  constructor() {
    const layer = document.createElement('div');
    layer.className = 'pc-layer';
    layer.innerHTML = `
      <div class="pc-pill pc-klepka" data-pc="klepka" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-behind" data-pc="behind" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-shield" data-pc="shield" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-help" data-pc="help" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-keeper" data-pc="keeper" role="status" aria-live="polite"></div>
      <div class="pc-perfect" data-pc="perfect" aria-live="polite"><span>${t('Idealnie!')}</span></div>
      <div class="pc-retro" data-pc="retro" role="status" aria-live="polite">
        <span class="pcr-disk" aria-hidden="true"><i class="pcr-shutter"></i><i class="pcr-label"></i><i class="pcr-led"></i></span>
        <span class="pcr-text">${t('Amiga się nie przegrzeje.')} <b>${t('Graj dalej!')}</b></span>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-pc]').forEach((n) => {
      this.el[n.dataset.pc] = n;
    });
    this._klepkaKey = '';
    this._behindKey = '';
    this._shieldKey = '';
    this._shieldLearned = false; // he has shielded once: the hint is not needed any more
    this._helpKey = '';
    this._helpShown = 0; // times the POMOC hint has come up
    this._keeperKey = '';
    this._keeperLearned = false; // he has called his keeper out once
    this._perfectTimer = null;
    // RETRO
    this.getCameraMode = null; // () => 'broadcast' | ... | 'top' (main.js)
    this._retroSec = 0;
    this._retroLast = 0;
    this._retroShown = false; // once a session
    this._retroTimer = null;
    // STRZAŁKI DO PARTNERÓW (offscreenPips.js)
    this.getCameraController = null; // () => world.cameraController (main.js)
    this.pips = new OffscreenPips();
  }

  /** Per frame. team: the human side; device: 'keyboard' | 'gamepad' | 'touch'. */
  update(state, team, device = 'keyboard', isPlayStation = false) {
    this._updateRetro(state);
    let camCtl = null;
    try {
      camCtl = this.getCameraController?.() ?? null;
    } catch {
      camCtl = null;
    }
    this.pips.update(state, team, camCtl);
    let klepka = false;
    let risk = null;
    let shieldHint = false;
    let keeperHint = false;
    let helpHint = false;
    if (state && team && state.phase === 'playing' && !state.paused) {
      const ctrlId = state.controlledIds?.[team] ?? state.controlledId ?? null;
      const ctrl = ctrlId != null ? state.players?.find((p) => p.id === ctrlId) : null;
      const onBall = ctrl && (ctrl.hasBall || state.ball?.passTargetId === ctrl.id);
      klepka = Boolean(onBall && state.players.some((p) => p.team === team && p.oneTwoFor === ctrlId && !p.hasBall));
      risk = state.amp ? null : slideRiskFromBehind(state, team); // (AMP FUTBOL: no slides)
      if (ctrl?.shield) this._shieldLearned = true;
      // (the simple touch layout has no ZASTAW button: no hint for a button that is not there)
      else if (!this._shieldLearned && ctrl?.hasBall && !ctrl.isGK && !(device === 'touch' && getTouchLayout() === 'simple')) shieldHint = this._rivalOnBack(state, ctrl);
      const ourGk = state.players?.find((p) => p.team === team && p.isGK && !p.hidden && !p.sentOff);
      if (ourGk?.gkCalled) this._keeperLearned = true;
      else if (!this._keeperLearned && ourGk && !onBall && !state.blind) keeperHint = this._rivalThrough(state, team, ourGk);
      if (ctrl && !onBall && !keeperHint && (this._helpKey || this._helpShown < HELP_HINT.TIMES) && !(device === 'touch' && getTouchLayout() === 'simple')) {
        helpHint = state.players.some(
          (p) => p.shield && p.hasBall && p.team !== team && Math.hypot(p.pos.x - ctrl.pos.x, p.pos.z - ctrl.pos.z) < HELP_HINT.RANGE
        );
      }
    }
    const dev = device || 'keyboard';
    const kKey = klepka ? `${dev}:${isPlayStation}` : '';
    if (kKey !== this._klepkaKey) {
      this._klepkaKey = kKey;
      const el = this.el.klepka;
      if (klepka) {
        el.innerHTML = `<span class="pc-tag">${t('Klepka')}</span>${this._glyph(dev, isPlayStation, 'S', 'a', t('Podanie'))}<span>${t('— oddaj klepkę')}</span>`;
      }
      el.classList.toggle('is-on', klepka);
    }
    // MECZ Z 1932 (retroEra.js): no cards - the referee books a name (Upomnienie), a second one sends him off
    const cards = showsCards(currentEra());
    const bKey = risk ? `${dev}:${isPlayStation}:${risk.booked ? 1 : 0}:${cards ? 1 : 0}` : '';
    if (bKey !== this._behindKey) {
      this._behindKey = bKey;
      const el = this.el.behind;
      if (risk) {
        el.innerHTML = `<i class="pc-card${risk.booked ? ' is-second' : ''}" aria-hidden="true"></i><span class="pc-tag">${t('Od tyłu!')}</span>${this._glyph(
          dev,
          isPlayStation,
          'A',
          'b',
          t('Wślizg')
        )}<span>${cards ? (risk.booked ? t('= druga żółta') : t('= kartka')) : risk.booked ? t('= wykluczenie') : t('= upomnienie')}</span>`;
      }
      el.classList.toggle('is-on', Boolean(risk));
    }
    const sKey = shieldHint ? `${dev}:${isPlayStation}` : '';
    if (sKey !== this._shieldKey) {
      this._shieldKey = sKey;
      const el = this.el.shield;
      if (shieldHint) {
        el.innerHTML = `<span class="pc-tag">${t('Rywal na plecach')}</span>${this._glyph(dev, isPlayStation, 'F', 'lt', t('Zastaw'))}<span>${t('— zastaw piłkę')}</span>`;
      }
      el.classList.toggle('is-on', shieldHint);
    }
    const hKey = helpHint ? `${dev}:${isPlayStation}` : '';
    if (hKey !== this._helpKey) {
      if (hKey && !this._helpKey) this._helpShown++;
      this._helpKey = hKey;
      const el = this.el.help;
      if (helpHint) {
        el.innerHTML = `<span class="pc-tag">${t('Rywal zastawia')}</span>${this._glyph(dev, isPlayStation, 'F', 'lt', t('Pomoc'))}<span>${t('(przytrzymaj) — zawołaj kolegę')}</span>`;
      }
      el.classList.toggle('is-on', helpHint);
    }
    const gKey = keeperHint ? `${dev}:${isPlayStation}` : '';
    if (gKey !== this._keeperKey) {
      this._keeperKey = gKey;
      const el = this.el.keeper;
      if (keeperHint) {
        el.innerHTML = `<span class="pc-tag">${t('Sam na sam')}</span>${this._glyph(dev, isPlayStation, 'W', 'y', t('Zmiana'))}<span>${t('(przytrzymaj) — wyjście bramkarza')}</span>`;
      }
      el.classList.toggle('is-on', keeperHint);
    }
  }

  /** A rival outfielder on the ball running at our goal, nobody of ours goal-side of him (the WYJŚCIE hint). */
  _rivalThrough(state, team, gk) {
    const c = state.players.find((p) => p.hasBall && p.team !== team && !p.isGK);
    if (!c) return false;
    const goalX = Math.sign(gk.pos.x || 1) * 30; // (his goal: the keeper stands in front of it)
    const d = Math.hypot(c.pos.x - goalX, c.pos.z);
    if (d < KEEPER_HINT.NEAR || d > KEEPER_HINT.FAR) return false;
    const ux = (goalX - c.pos.x) / d;
    const uz = -c.pos.z / d;
    return !state.players.some((p) => {
      if (p.team !== team || p.isGK || p.hidden || p.sentOff) return false;
      const along = (p.pos.x - c.pos.x) * ux + (p.pos.z - c.pos.z) * uz;
      if (along < 0.3 || along > d) return false;
      return Math.abs((p.pos.x - c.pos.x) * uz - (p.pos.z - c.pos.z) * ux) < KEEPER_HINT.LANE;
    });
  }

  /** RETRO: counts live play in the top-down camera (set pieces / replays / pauses do not count, nor reset). */
  _updateRetro(state) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this._retroLast ? Math.min(0.1, Math.max(0, (now - this._retroLast) / 1000)) : 0;
    this._retroLast = now;
    let mode = null;
    try {
      mode = this.getCameraMode?.() ?? null;
    } catch {
      mode = null;
    }
    if (mode !== 'top') {
      this._retroSec = 0;
      if (this.el.retro.classList.contains('is-on')) this._hideRetro(true);
      return;
    }
    if (this._retroShown || !state || state.paused || state.replay || state.phase !== 'playing') return;
    this._retroSec += dt;
    if (this._retroSec >= RETRO.AFTER_SEC) this._showRetro();
  }

  _showRetro() {
    this._retroShown = true;
    const el = this.el.retro;
    el.classList.remove('is-out');
    void el.offsetWidth; // restart the pop
    el.classList.add('is-on');
    clearTimeout(this._retroTimer);
    this._retroTimer = setTimeout(() => this._hideRetro(false), RETRO.SHOW_MS);
  }

  /** now = the camera changed (gone at once); else it bows out. */
  _hideRetro(now) {
    const el = this.el.retro;
    clearTimeout(this._retroTimer);
    if (now || !el.classList.contains('is-on')) {
      el.classList.remove('is-on', 'is-out');
      return;
    }
    el.classList.add('is-out');
    this._retroTimer = setTimeout(() => el.classList.remove('is-on', 'is-out'), RETRO.OUT_MS);
  }

  /** A rival right on the back of our carrier (the ZASTAW hint). */
  _rivalOnBack(state, ctrl) {
    if ((ctrl.speed ?? 0) > SHIELD_HINT.MAX_SPEED) return false;
    const fx = Math.sin(ctrl.yaw || 0);
    const fz = Math.cos(ctrl.yaw || 0);
    return state.players.some((p) => {
      if (p.team === ctrl.team || p.hidden || p.sentOff || p.isGK) return false;
      const dx = p.pos.x - ctrl.pos.x;
      const dz = p.pos.z - ctrl.pos.z;
      const d = Math.hypot(dx, dz);
      return d > 1e-3 && d < SHIELD_HINT.RANGE && (dx * fx + dz * fz) / d < SHIELD_HINT.BEHIND_COS;
    });
  }

  _glyph(device, isPlayStation, key, pad, touch) {
    if (device === 'touch') return `<span class="pc-touch">${touch}</span>`;
    if (device === 'gamepad') return actionPadGlyph(pad, isPlayStation);
    return actionKeyCap(key);
  }

  /** Our shot was released in the sweet spot. */
  flashPerfect() {
    const el = this.el.perfect;
    el.classList.remove('is-on');
    void el.offsetWidth; // restart the animation
    el.classList.add('is-on');
    clearTimeout(this._perfectTimer);
    this._perfectTimer = setTimeout(() => el.classList.remove('is-on'), PERFECT_MS);
  }

  hide() {
    this.update(null, null);
    clearTimeout(this._perfectTimer);
    this.el.perfect.classList.remove('is-on');
    this._hideRetro(true);
  }

  dispose() {
    clearTimeout(this._perfectTimer);
    clearTimeout(this._retroTimer);
    this.pips.dispose();
    this.layer.remove();
  }
}
