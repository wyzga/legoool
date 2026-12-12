// HUD for the rival's super shot and our keeper's SUPER OBRONA (src/game/rivalSuperShot.js):
//   - KeeperStarsChip: "BRAMKARZ ★★☆" (glove + three stars) on the player card, next to the red SUPER
//     meter — one star per save by our keeper, pop on each new star, glow when the super save is armed;
//   - RivalStarsMeter: three small stars in the blue team box of the scorebug — the rival's SUPER meter
//     (ball wins), so the threat is visible while it builds; pulses when blue's super shot is ready;
//   - SuperSaveQteHud: the HIPER STRZAŁ timing ring (same look and timing feel) re-labelled
//     "SUPER OBRONA", pinned over the incoming ball; touch shows the shoot button as "Obrona".
// Markup / class names follow superShotHud.js (stars) and hyperShotHud.js (QTE ring).
import './superSave.css';
import { HyperShotHud } from './hyperShotHud.js';
import { keyCap, actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';

const STAR_PATH =
  'M12 1.8l2.95 6.6 7.2.72-5.42 4.8 1.56 7.08L12 17.36 5.71 21l1.56-7.08L1.85 9.12l7.2-.72z';
const starSvg = (cls) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="${cls}" d="${STAR_PATH}"/></svg>`;
// keeper glove (palm + thumb + cuff), drawn in the HUD's line style
const GLOVE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="kg-glove" d="M7.2 21.2h8.6v-3.1l2.6-3.7c.9-1.3.6-2.6-.6-3l-1.3 1.6V5.4c0-.9-.6-1.5-1.4-1.5s-1.4.6-1.4 1.5V3.9c0-.9-.6-1.5-1.4-1.5S11 3 11 3.9v.9c0-.9-.6-1.5-1.4-1.5s-1.4.6-1.4 1.5v1.3C8.2 5.2 7.6 4.6 6.8 4.6s-1.4.6-1.4 1.5v8.4c0 1.4.6 2.6 1.8 3.5z"/><path class="kg-cuff" d="M7.2 18.6h8.6"/></svg>`;

/** Shared star-row logic: pop on a newly lit star, `ready` class when full. */
class StarRow {
  constructor(el, starEls, max, ariaFmt) {
    this.el = el;
    this.starEls = starEls;
    this.max = max;
    this.ariaFmt = ariaFmt;
    this._n = -1;
    this._ready = null;
  }

  set(n, ready) {
    const c = Math.max(0, Math.min(this.max, n | 0));
    if (c !== this._n) {
      this.starEls.forEach((s, i) => {
        const on = i < c;
        if (on && !s.classList.contains('is-on') && this._n >= 0) {
          s.classList.remove('is-new');
          void s.offsetWidth; // restart the pop animation
          s.classList.add('is-new');
        }
        s.classList.toggle('is-on', on);
      });
      this.el.setAttribute('aria-label', this.ariaFmt(c, this.max));
      this.el.classList.toggle('has-stars', c > 0);
      this._n = c;
    }
    if (ready !== this._ready) {
      this._ready = ready;
      this.el.classList.toggle('is-ready', Boolean(ready));
    }
  }
}

export class KeeperStarsChip {
  constructor({ maxStars = 3 } = {}) {
    const el = document.createElement('div');
    el.className = 'kg-stars';
    el.setAttribute('role', 'img');
    el.innerHTML = `<span class="kg-ico">${GLOVE_SVG}</span><span class="kg-label">${t('Bramkarz')}</span>${Array.from(
      { length: maxStars },
      (_, i) => `<span class="kg-star" data-i="${i}">${starSvg('kg-star-shape')}</span>`
    ).join('')}`;
    this.el = el;
    this.row = new StarRow(el, [...el.querySelectorAll('.kg-star')], maxStars, (c, m) => t('Super obrona bramkarza: {c} z {max} gwiazdek', { c, max: m }));
    this._mount();
  }

  _mount() {
    if (this.el.isConnected) return true;
    const card = document.querySelector('#hud-layer [data-el="player-card"]');
    if (!card) return false;
    card.appendChild(this.el);
    return true;
  }

  set(n, ready) {
    this._mount();
    this.row.set(n, ready);
  }

  dispose() {
    this.el.remove();
  }
}

export class RivalStarsMeter {
  constructor({ maxStars = 3 } = {}) {
    const el = document.createElement('span');
    el.className = 'rs-meter';
    el.setAttribute('role', 'img');
    el.innerHTML = `<span class="rs-label">${t('Super')}</span>${Array.from(
      { length: maxStars },
      (_, i) => `<span class="rs-star" data-i="${i}">${starSvg('rs-star-shape')}</span>`
    ).join('')}`;
    this.el = el;
    this.row = new StarRow(el, [...el.querySelectorAll('.rs-star')], maxStars, (c, m) => t('Super strzał rywala: {c} z {max} gwiazdek', { c, max: m }));
    this._mount();
  }

  _mount() {
    if (this.el.isConnected) return true;
    const box = document.querySelector('#hud-layer .sb-team-blue');
    if (!box) return false;
    box.insertBefore(this.el, box.firstChild);
    return true;
  }

  set(n, ready) {
    this._mount();
    this.row.set(n, ready);
  }

  dispose() {
    this.el.remove();
  }
}

export class SuperSaveQteHud extends HyperShotHud {
  constructor() {
    super();
    this.layer.classList.add('sv-layer');
    const tag = this.layer.querySelector('.hs-qte-tag');
    if (tag) tag.textContent = t('Super obrona');
    // the touch shoot button re-label while the save QTE runs (superSave.css: content: var(--sv-btn-label))
    document.documentElement.style.setProperty('--sv-btn-label', JSON.stringify(t('Obrona')));
  }

  showQte(device, isPlayStation = false) {
    super.showQte(device, isPlayStation);
    document.body.classList.add('sv-qte-on');
  }

  hideQte() {
    super.hideQte();
    document.body.classList.remove('sv-qte-on');
  }

  setDevice(device, isPlayStation = false) {
    const d = device || 'keyboard';
    const key = `${d}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    let html;
    if (d === 'touch') html = `<span class="hs-touch-btn">${t('Obrona')}</span>`;
    else if (d === 'gamepad') html = actionPadGlyph('x', isPlayStation);
    else html = actionKeyCap('D');
    this.el.btn.innerHTML = html;
  }
}
