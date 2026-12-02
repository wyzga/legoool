// HUD for the post-foul scuffle (src/game/scuffle.js): "ZWARCIE!" flag, a heat bar and the two choices
// USPOKÓJ / ODEPCHNIJ with the key / pad glyph of the device in use (the panel buttons are clickable too;
// on touch the action buttons are relabelled by touchControls.js).
import './scuffle.css';
import { keyCap, padGlyph } from './playerHelpers.js';

export class ScuffleHud {
  constructor({ onCalm = null, onShove = null } = {}) {
    this.onCalm = onCalm;
    this.onShove = onShove;
    this._heatShown = -1;
    this._hideTimer = null;

    const el = document.createElement('div');
    el.className = 'sc-layer';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="sc-panel">
        <div class="sc-flag"><span>Zwarcie!</span></div>
        <div class="sc-heat" role="meter" aria-label="Napięcie" aria-valuemin="0" aria-valuemax="100">
          <span class="sc-heat-label">Napięcie</span>
          <span class="sc-bar"><i data-sc="fill"></i></span>
        </div>
        <div class="sc-choices">
          <button type="button" class="sc-choice sc-calm" data-sc="calm">
            <span class="sc-key" data-sc="key-calm"></span>
            <span class="sc-copy"><b>Uspokój</b><small>wciskaj szybko</small></span>
          </button>
          <button type="button" class="sc-choice sc-shove" data-sc="shove">
            <span class="sc-key" data-sc="key-shove"></span>
            <span class="sc-copy"><b>Odepchnij</b><small>kartka · +1 super odbiór</small></span>
          </button>
        </div>
        <div class="sc-result" data-sc="result"></div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    this.$ = {};
    el.querySelectorAll('[data-sc]').forEach((n) => {
      this.$[n.dataset.sc] = n;
    });
    this.$.calm.addEventListener('click', () => this.onCalm?.());
    this.$.shove.addEventListener('click', () => this.onShove?.());
  }

  show({ input = null, isPlayStation = false } = {}) {
    clearTimeout(this._hideTimer);
    const src = input?.lastInputSource || 'keyboard';
    this.el.dataset.device = src;
    if (src === 'gamepad') {
      this.$['key-calm'].innerHTML = padGlyph('a', isPlayStation);
      this.$['key-shove'].innerHTML = padGlyph('x', isPlayStation);
    } else {
      this.$['key-calm'].innerHTML = keyCap('S');
      this.$['key-shove'].innerHTML = keyCap('D');
    }
    this.$.result.textContent = '';
    this.el.classList.remove('is-result', 'is-locked', 'is-calm', 'is-shove', 'is-ref');
    this._heatShown = -1;
    this.el.classList.add('is-visible');
  }

  setHeat(h) {
    const q = Math.round(Math.max(0, Math.min(1, h)) * 100);
    if (q === this._heatShown) return;
    this._heatShown = q;
    this.$.fill.style.transform = `scaleX(${q / 100})`;
    this.el.querySelector('.sc-heat').setAttribute('aria-valuenow', String(q));
    this.el.classList.toggle('is-hot', q >= 80);
  }

  /** Feedback on a press. */
  pulse(kind) {
    const b = this.$[kind];
    if (!b) return;
    b.classList.remove('is-hit');
    void b.offsetWidth;
    b.classList.add('is-hit');
  }

  /** ODEPCHNIJ picked: the other choice greys out. */
  lock(kind) {
    this.el.classList.add('is-locked', `is-${kind}`);
  }

  result(outcome) {
    const text = { calm: 'Spokój!', shove: 'Odepchnięty!', ref: 'Sędzia!' }[outcome] || '';
    this.$.result.textContent = text;
    this.el.classList.add('is-result', `is-${outcome}`);
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => this.hide(), 900);
  }

  hide() {
    clearTimeout(this._hideTimer);
    this.el.classList.remove('is-visible');
  }

  dispose() {
    clearTimeout(this._hideTimer);
    this.el.remove();
  }
}
