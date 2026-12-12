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
// Prompts show the key / pad glyph / touch button of the device in use (input.lastInputSource).
import './playCues.css';
import { getTouchLayout } from '../game/touchLayout.js';
import { keyCap, actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { slideRiskFromBehind } from '../game/foulRisk.js';
import { t } from '../i18n.js';

const PERFECT_MS = 950;
// ZASTAW hint: a rival this close (m) behind / beside our carrier (cos vs his facing below BEHIND_COS), our
// man not running away from him (speed below MAX_SPEED)
const SHIELD_HINT = { RANGE: 2.8, BEHIND_COS: 0.25, MAX_SPEED: 5.5 };

export class PlayCuesHud {
  constructor() {
    const layer = document.createElement('div');
    layer.className = 'pc-layer';
    layer.innerHTML = `
      <div class="pc-pill pc-klepka" data-pc="klepka" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-behind" data-pc="behind" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-shield" data-pc="shield" role="status" aria-live="polite"></div>
      <div class="pc-perfect" data-pc="perfect" aria-live="polite"><span>${t('Idealnie!')}</span></div>`;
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
    this._perfectTimer = null;
  }

  /** Per frame. team: the human side; device: 'keyboard' | 'gamepad' | 'touch'. */
  update(state, team, device = 'keyboard', isPlayStation = false) {
    let klepka = false;
    let risk = null;
    let shieldHint = false;
    if (state && team && state.phase === 'playing' && !state.paused) {
      const ctrlId = state.controlledIds?.[team] ?? state.controlledId ?? null;
      const ctrl = ctrlId != null ? state.players?.find((p) => p.id === ctrlId) : null;
      const onBall = ctrl && (ctrl.hasBall || state.ball?.passTargetId === ctrl.id);
      klepka = Boolean(onBall && state.players.some((p) => p.team === team && p.oneTwoFor === ctrlId && !p.hasBall));
      risk = slideRiskFromBehind(state, team);
      if (ctrl?.shield) this._shieldLearned = true;
      // (the simple touch layout has no ZASTAW button: no hint for a button that is not there)
      else if (!this._shieldLearned && ctrl?.hasBall && !ctrl.isGK && !(device === 'touch' && getTouchLayout() === 'simple')) shieldHint = this._rivalOnBack(state, ctrl);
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
    const bKey = risk ? `${dev}:${isPlayStation}:${risk.booked ? 1 : 0}` : '';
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
        )}<span>${risk.booked ? t('= druga żółta') : t('= kartka')}</span>`;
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
  }

  dispose() {
    clearTimeout(this._perfectTimer);
    this.layer.remove();
  }
}
