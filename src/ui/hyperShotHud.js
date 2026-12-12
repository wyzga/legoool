// HUD for the HIPER STRZAŁ: the timing QTE (a ring closing in on a gold sweet-spot ring, pinned
// over the receiver on screen, with the shoot key / pad X / touch "Strzał" glyph and the grade
// pop "IDEALNIE!" / "DOBRZE!" / "ZA WCZEŚNIE" / "ZA PÓŹNO"), the title card ("HIPER STRZAŁ" tag +
// shot name such as "PRZEWROTKA!"), the outcome line, cinematic letterbox, impact flash, vignette.
import './hyperShot.css';
import { keyCap, actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';

export class HyperShotHud {
  constructor() {
    this._device = '';
    const layer = document.createElement('div');
    layer.className = 'hs-layer';
    layer.innerHTML = `
      <div class="hs-vignette"></div>
      <div class="hs-bars"><i class="hs-bar-top"></i><i class="hs-bar-bot"></i></div>
      <div class="hs-flash" data-hs="flash"></div>
      <div class="hs-qte" data-hs="qte" aria-live="assertive">
        <div class="hs-qte-tag">${t('Hiper strzał')}</div>
        <div class="hs-qte-rings">
          <i class="hs-qte-target"></i>
          <i class="hs-qte-closer" data-hs="closer"></i>
          <span class="hs-qte-btn" data-hs="btn"></span>
        </div>
        <div class="hs-qte-hint">${t('Wciśnij, gdy kręgi się zejdą')}</div>
        <div class="hs-qte-grade" data-hs="grade"></div>
      </div>
      <div class="hs-grade-pop" data-hs="pop" aria-live="assertive"></div>
      <div class="hs-title" data-hs="title">
        <div class="hs-title-tag"><span>${t('Hiper strzał')}</span></div>
        <div class="hs-title-flag"><span class="hs-title-word" data-hs="word">${t('Przewrotka!')}</span></div>
        <div class="hs-title-sub" data-hs="sub"></div>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-hs]').forEach((n) => {
      this.el[n.dataset.hs] = n;
    });
  }

  // ---------------------------------------------------------------- QTE
  showQte(device, isPlayStation = false) {
    document.body.classList.add('hs-qte-on');
    this.layer.classList.remove('is-graded', 'g-perfect', 'g-good', 'g-weak');
    this.layer.classList.add('is-qte');
    this.el.grade.textContent = '';
    this.setDevice(device, isPlayStation);
  }

  setDevice(device, isPlayStation = false) {
    const d = device || 'keyboard';
    const key = `${d}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    let html;
    if (d === 'touch') html = `<span class="hs-touch-btn">${t('Strzał')}</span>`;
    else if (d === 'gamepad') html = actionPadGlyph('x', isPlayStation);
    else html = actionKeyCap('D');
    this.el.btn.innerHTML = html;
  }

  /**
   * Screen position (px) of the QTE (over the receiver) and the closing ring scale
   * (k = 1 exactly on the sweet spot); hot = inside the good window.
   */
  updateQte(x, y, k, hot) {
    const q = this.el.qte;
    q.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.el.closer.style.transform = `translate(-50%, -50%) scale(${Math.max(0, k).toFixed(3)})`;
    this.layer.classList.toggle('is-hot', Boolean(hot));
  }

  /** grade: 'perfect' | 'good' | 'early' | 'late' | 'miss' (no press). */
  grade(g) {
    const text = { perfect: t('Idealnie!'), good: t('Dobrze!'), early: t('Za wcześnie'), late: t('Za późno'), miss: '' }[g] ?? '';
    this.el.grade.textContent = text;
    this.layer.classList.remove('g-perfect', 'g-good', 'g-weak');
    const cls = g === 'perfect' ? 'g-perfect' : g === 'good' ? 'g-good' : 'g-weak';
    this.layer.classList.add('is-graded', cls);
    // the ring hides as the cinematic cuts in, so the grade also pops mid-screen for a moment
    const pop = this.el.pop;
    pop.textContent = text;
    pop.className = 'hs-grade-pop';
    if (text) {
      void pop.offsetWidth;
      pop.classList.add('is-on', cls);
    }
  }

  hideQte() {
    document.body.classList.remove('hs-qte-on');
    this.layer.classList.remove('is-qte', 'is-hot');
  }

  // ---------------------------------------------------------------- title / outcome
  title(on, word = '', sub = '') {
    if (word) this.el.word.textContent = word;
    if (on) this.el.sub.textContent = sub;
    this.layer.classList.toggle('show-title', on);
  }

  outcome(text) {
    this.el.sub.textContent = text || '';
    this.layer.classList.toggle('has-outcome', Boolean(text));
  }

  // ---------------------------------------------------------------- cinematic
  cine(on) {
    document.body.classList.toggle('hs-cine', on);
    this.layer.classList.toggle('is-cine', on);
  }

  vignette(on) {
    this.layer.classList.toggle('is-vignette', on);
  }

  flash(strength = 1) {
    const f = this.el.flash;
    f.style.setProperty('--hs-flash', String(Math.min(1, strength)));
    f.classList.remove('is-on');
    void f.offsetWidth;
    f.classList.add('is-on');
  }

  reset() {
    this.hideQte();
    this.el.pop.className = 'hs-grade-pop';
    this.title(false);
    this.outcome('');
    this.cine(false);
    this.vignette(false);
  }

  dispose() {
    this.reset();
    this.layer.remove();
  }
}
