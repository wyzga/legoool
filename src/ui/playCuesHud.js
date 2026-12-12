// HUD cues for three small mechanics, read from the match state like the world badges (src/scene/playCues.js),
// so they work offline (engine state) and online (snapshot) alike:
//   - KLEPKA: a team-mate is on a give-and-go run for our player on the ball -> "S — oddaj klepkę"
//     (players[].oneTwoFor, src/game/klepkaCall.js);
//   - OD TYŁU!: our defender is behind the rival carrier within slide range -> a slide now is a card
//     (slideRiskFromBehind, src/game/foulRisk.js);
//   - IDEALNIE!: our shot was released in the power bar's sweet spot (flashPerfect, from the 'shot' event's
//     perfect flag, src/game/shotSweetSpot.js).
// Prompts show the key / pad glyph / touch button of the device in use (input.lastInputSource).
import './playCues.css';
import { keyCap, actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { slideRiskFromBehind } from '../game/foulRisk.js';
import { t } from '../i18n.js';

const PERFECT_MS = 950;

export class PlayCuesHud {
  constructor() {
    const layer = document.createElement('div');
    layer.className = 'pc-layer';
    layer.innerHTML = `
      <div class="pc-pill pc-klepka" data-pc="klepka" role="status" aria-live="polite"></div>
      <div class="pc-pill pc-behind" data-pc="behind" role="status" aria-live="polite"></div>
      <div class="pc-perfect" data-pc="perfect" aria-live="polite"><span>${t('Idealnie!')}</span></div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-pc]').forEach((n) => {
      this.el[n.dataset.pc] = n;
    });
    this._klepkaKey = '';
    this._behindKey = '';
    this._perfectTimer = null;
  }

  /** Per frame. team: the human side; device: 'keyboard' | 'gamepad' | 'touch'. */
  update(state, team, device = 'keyboard', isPlayStation = false) {
    let klepka = false;
    let risk = null;
    if (state && team && state.phase === 'playing' && !state.paused) {
      const ctrlId = state.controlledIds?.[team] ?? state.controlledId ?? null;
      const ctrl = ctrlId != null ? state.players?.find((p) => p.id === ctrlId) : null;
      const onBall = ctrl && (ctrl.hasBall || state.ball?.passTargetId === ctrl.id);
      klepka = Boolean(onBall && state.players.some((p) => p.team === team && p.oneTwoFor === ctrlId && !p.hasBall));
      risk = slideRiskFromBehind(state, team);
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
