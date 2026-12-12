// HUD for SAM NA SAM (game/oneOnOneCore.js) and RATUNEK NA LINII (game/lineClearCore.js), offline
// (game/duels.js) and online (net/onlineDuels.js):
//   - the "SAM NA SAM!" panel: three square choices with the key / pad glyph of the device in use
//     (attacker: PŁASKO W RÓG / LOB / MINIĘCIE BRAMKARZA, keeper: WYJŚCIE / CZEKAJ / RZUT), a draining
//     timer bar, the locked pick, then both picks side by side ("LOB ✕ WYJŚCIE");
//   - the line-clearance ring: a white ring closing on a red sweet spot over the defender with the tackle
//     key, graded IDEALNIE! / DOBRZE! / ZA WCZEŚNIE / ZA PÓŹNO;
//   - the result flag ("WYBITE Z LINII!", "OBRONIŁ!", ...), slow-motion vignette.
// Every option (and the ring) is tappable: a tap sends the same button press keyboard and pad send
// (input.setTouchButton), so the online server reads it like any press.
import './duel.css';
import { actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { SHOT_CHOICE_KEYS } from '../game/superShotPaths.js';
import { t } from '../i18n.js';

const GRADE_TEXT = { perfect: t('Idealnie!'), good: t('Dobrze!'), early: t('Za wcześnie'), late: t('Za późno'), miss: t('Za późno') };

export class DuelHud {
  constructor() {
    this._device = '';
    this._input = null;
    this._bannerTimer = null;
    this._role = null;
    const layer = document.createElement('div');
    layer.className = 'du-layer';
    layer.innerHTML = `
      <div class="du-vignette"></div>
      <div class="du-panel" data-du="panel" role="group" aria-live="assertive">
        <div class="du-flag"><span data-du="flag">${t('Sam na sam!')}</span></div>
        <div class="du-sub" data-du="sub">${t('Wybierz wykończenie')}</div>
        <div class="du-timer"><i data-du="timer"></i></div>
        <div class="du-choices" data-du="choices">
          ${[0, 1, 2]
            .map(
              (i) => `<button type="button" class="du-choice" data-i="${i}">
                <span class="du-key" data-du="key${i}"></span>
                <span class="du-name" data-du="name${i}"></span>
              </button>`
            )
            .join('')}
        </div>
        <div class="du-reveal" data-du="reveal">
          <span class="du-rv du-rv-a" data-du="rv-a"></span>
          <span class="du-rv-x">✕</span>
          <span class="du-rv du-rv-k" data-du="rv-k"></span>
        </div>
      </div>
      <div class="du-qte" data-du="qte" aria-live="assertive">
        <div class="du-qte-tag">${t('Ratunek na linii!')}</div>
        <div class="du-qte-rings">
          <i class="du-qte-target"></i>
          <i class="du-qte-closer" data-du="closer"></i>
          <button type="button" class="du-qte-btn" data-du="qbtn" aria-label="${t('Wybij')}"></button>
        </div>
        <div class="du-qte-hint" data-du="qhint">${t('Wybij, gdy kręgi się zejdą')}</div>
      </div>
      <div class="du-pop" data-du="pop"></div>
      <div class="du-banner" data-du="banner" aria-live="assertive">
        <div class="du-banner-flag"><span data-du="bword"></span></div>
        <div class="du-banner-sub" data-du="bsub"></div>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-du]').forEach((n) => {
      this.el[n.dataset.du] = n;
    });
    this.choiceEls = [...layer.querySelectorAll('.du-choice')];

    const tap = (touchName, e) => {
      const input = this._input;
      if (!input?.setTouchButton) return;
      e.preventDefault();
      const prev = input.lastInputSource;
      input.setTouchButton(touchName, true);
      input.setTouchButton(touchName, false);
      if (e.pointerType === 'mouse') input.lastInputSource = prev; // keep the keyboard / pad hints
    };
    this.el.choices.addEventListener('pointerdown', (e) => {
      const btn = e.target?.closest?.('[data-i]');
      if (!btn || !this.layer.classList.contains('is-choosing') || this.layer.classList.contains('is-locked')) return;
      const k = SHOT_CHOICE_KEYS[Number(btn.dataset.i)];
      if (k) tap(k.touch, e);
    });
    this.el.qbtn.addEventListener('pointerdown', (e) => {
      if (!this.layer.classList.contains('is-ring') || this._role !== 'defend') return;
      tap('shoot', e);
    });
  }

  _deviceOf(input) {
    return input?.lastInputSource || 'keyboard';
  }

  // ---------------------------------------------------------------- SAM NA SAM
  /**
   * @param {object} o
   * @param {'attack'|'keep'|'watch'} o.role
   * @param {string[]} o.names  the three options
   * @param {object} [o.input]  InputController (device glyphs, taps)
   * @param {boolean} [o.isPlayStation]
   * @param {string} [o.sub]
   */
  showChoice({ role, names, input = null, isPlayStation = false, sub = '' }) {
    clearTimeout(this._bannerTimer);
    this._input = input;
    this._role = role;
    this.layer.classList.remove('is-locked', 'is-revealed', 'is-banner', 'role-attack', 'role-keep', 'role-watch');
    this.layer.classList.add('is-choosing', 'is-vignette', `role-${role}`);
    this.el.flag.textContent = t('Sam na sam!');
    this.el.sub.textContent =
      sub || (role === 'attack' ? t('Wybierz wykończenie') : role === 'keep' ? t('Bramkarz: wybierz') : t('Rywal wybiera…'));
    names.forEach((n, i) => {
      this.el[`name${i}`].textContent = n;
      this.choiceEls[i].classList.remove('is-picked');
    });
    this._device = '';
    this.setDevice(this._deviceOf(input), isPlayStation);
    this.setTimer(1);
  }

  setDevice(device, isPlayStation = false) {
    const d = device || 'keyboard';
    const key = `${d}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    this.layer.dataset.device = d;
    SHOT_CHOICE_KEYS.forEach((k, i) => {
      const el = this.el[`key${i}`];
      if (!el) return;
      el.innerHTML = d === 'gamepad' ? actionPadGlyph(k.pad, isPlayStation) : d === 'touch' ? '' : actionKeyCap(k.key);
    });
    let q;
    if (d === 'gamepad') q = `${actionPadGlyph('x', isPlayStation)}<span class="du-or">/</span>${actionPadGlyph('b', isPlayStation)}`;
    else if (d === 'touch') q = `<span class="du-touch-btn">${t('Wybij')}</span>`;
    else q = `${actionKeyCap('D')}<span class="du-or">/</span>${actionKeyCap('A')}`;
    this.el.qbtn.innerHTML = q;
  }

  setTimer(p) {
    this.el.timer.style.transform = `scaleX(${Math.max(0, Math.min(1, p)).toFixed(3)})`;
  }

  lockChoice(i) {
    this.layer.classList.add('is-locked');
    this.choiceEls.forEach((el, j) => el.classList.toggle('is-picked', j === i));
  }

  /** Both picks, the player's own one highlighted. */
  reveal(attName, keepName, { mine = null, autoA = false, autoK = false } = {}) {
    this.layer.classList.remove('is-choosing');
    this.layer.classList.add('is-revealed');
    this.el.sub.textContent = t('Strzelec ✕ bramkarz');
    this.el['rv-a'].textContent = attName + (autoA ? ' (auto)' : '');
    this.el['rv-k'].textContent = keepName + (autoK ? ' (auto)' : '');
    this.el['rv-a'].classList.toggle('is-mine', mine === 'attack');
    this.el['rv-k'].classList.toggle('is-mine', mine === 'keep');
  }

  hideChoice() {
    this.layer.classList.remove('is-choosing', 'is-revealed', 'is-locked');
    if (!this.layer.classList.contains('is-ring')) this.layer.classList.remove('is-vignette');
  }

  // ---------------------------------------------------------------- RATUNEK NA LINII
  /** @param {{ role: 'defend'|'watch', input?: object, isPlayStation?: boolean }} o */
  showRing({ role, input = null, isPlayStation = false }) {
    clearTimeout(this._bannerTimer);
    this._input = input;
    this._role = role;
    this.layer.classList.remove('is-graded', 'g-perfect', 'g-good', 'g-weak', 'is-banner', 'ring-watch');
    this.layer.classList.add('is-ring', 'is-vignette');
    this.layer.classList.toggle('ring-watch', role !== 'defend');
    this.el.qhint.textContent = role === 'defend' ? t('Wybij, gdy kręgi się zejdą') : t('Rywal ratuje na linii…');
    this._device = '';
    this.setDevice(this._deviceOf(input), isPlayStation);
  }

  /** Screen position (px) and the closing ring scale (1 = on the sweet spot); hot = inside the good window. */
  updateRing(x, y, k, hot) {
    this.el.qte.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.el.closer.style.transform = `translate(-50%, -50%) scale(${Math.max(0, k).toFixed(3)})`;
    this.layer.classList.toggle('is-hot', Boolean(hot));
  }

  ringGrade(g) {
    const text = GRADE_TEXT[g] ?? '';
    const cls = g === 'perfect' ? 'g-perfect' : g === 'good' ? 'g-good' : 'g-weak';
    this.layer.classList.remove('g-perfect', 'g-good', 'g-weak');
    this.layer.classList.add('is-graded', cls);
    const pop = this.el.pop;
    pop.textContent = text;
    pop.className = 'du-pop';
    if (text) {
      void pop.offsetWidth;
      pop.classList.add('is-on', cls);
    }
  }

  hideRing() {
    this.layer.classList.remove('is-ring', 'is-hot', 'is-graded');
    if (!this.layer.classList.contains('is-choosing') && !this.layer.classList.contains('is-revealed')) {
      this.layer.classList.remove('is-vignette');
    }
  }

  // ---------------------------------------------------------------- result
  /** tone: 'good' (white / red) | 'bad' (navy) | 'gold' */
  banner(word, sub = '', tone = 'good', ms = 1900) {
    clearTimeout(this._bannerTimer);
    this.el.bword.textContent = word;
    this.el.bsub.textContent = sub;
    this.el.bsub.hidden = !sub;
    const b = this.el.banner;
    b.className = `du-banner tone-${tone}`;
    void b.offsetWidth;
    b.classList.add('is-on');
    this._bannerTimer = setTimeout(() => b.classList.remove('is-on'), ms);
  }

  reset() {
    clearTimeout(this._bannerTimer);
    this.layer.className = 'du-layer';
    this.el.banner.className = 'du-banner';
    this.el.pop.className = 'du-pop';
    this._role = null;
  }

  dispose() {
    this.reset();
    this.layer.remove();
  }
}
