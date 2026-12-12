// HUD for the super shot: three SUPER stars on the player card (one per ball win), the armed
// state of the shot-power bar, the "SUPER STRZAŁ!" title card, the aim hint with keycaps / pad
// glyphs / touch text + auto-fire countdown, cinematic letterbox, impact flash and speed lines.
// Touch: while aiming, a drag anywhere on screen (except the action buttons) moves the reticle.
import './superShot.css';
import { keyCap, actionKeyCap, actionPadGlyph, actionArrowKeys, escapeHtml } from './playerHelpers.js';
import { SHOT_CHOICE_KEYS, SHOT_CHOICE_NAMES } from '../game/superShotPaths.js';
import { t } from '../i18n.js';

const STAR_PATH =
  'M12 1.8l2.95 6.6 7.2.72-5.42 4.8 1.56 7.08L12 17.36 5.71 21l1.56-7.08L1.85 9.12l7.2-.72z';
const starSvg = () =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ss-star-shape" d="${STAR_PATH}"/></svg>`;

export class SuperShotHud {
  constructor({ maxStars = 3 } = {}) {
    this.maxStars = maxStars;
    this._stars = -1;
    this._ready = null;
    this._inZone = false;
    this._zoneDevice = '';
    this._armed = false;
    this._device = '';
    this.drag = { id: null, x: 0, y: 0, dx: 0, dy: 0, active: false };

    const layer = document.createElement('div');
    layer.className = 'ss-layer';
    layer.innerHTML = `
      <div class="ss-speed" data-ss="speed"></div>
      <div class="ss-bars"><i class="ss-bar-top"></i><i class="ss-bar-bot"></i></div>
      <div class="ss-flash" data-ss="flash"></div>
      <div class="ss-title" data-ss="title" aria-live="assertive">
        <div class="ss-title-flag"><span class="ss-title-word">${t('Super strzał!')}</span></div>
        <div class="ss-title-sub" data-ss="title-sub">${t('Celownik ucieka — trzymaj go!')}</div>
      </div>
      <div class="ss-zone-pill" data-ss="zone-pill" aria-live="polite">
        <span class="ss-zone-star">${starSvg()}</span>
        <span class="ss-zone-text">${t('Super strzał gotowy')}</span>
        <span class="ss-zone-prompt" data-ss="zone-prompt"></span>
      </div>
      <div class="ss-hint" data-ss="hint">
        <div class="ss-choices" data-ss="choices" role="group" aria-label="${t('Wybierz strzał')}" hidden></div>
        <div class="ss-hint-row" data-ss="hint-row"></div>
        <div class="ss-hint-track"><i data-ss="hint-fill"></i></div>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-ss]').forEach((n) => {
      this.el[n.dataset.ss] = n;
    });

    this.starsEl = document.createElement('div');
    this.starsEl.className = 'ss-stars';
    this.starsEl.setAttribute('role', 'img');
    this.starsEl.innerHTML = `<span class="ss-stars-label">${t('Super')}</span>${Array.from(
      { length: maxStars },
      (_, i) => `<span class="ss-star" data-i="${i}">${starSvg()}</span>`
    ).join('')}`;
    this.starEls = [...this.starsEl.querySelectorAll('.ss-star')];
    this._mountStars();

    this._onDown = this._handleDown.bind(this);
    this._onMove = this._handleMove.bind(this);
    this._onUp = this._handleUp.bind(this);
    this._dragOn = false;

    this._choiceKey = '';
    this._choiceInput = null;
    // a tap / click on an option = that option's button (the same press keyboard and pad send, so the
    // online server sees it too)
    this.el.choices.addEventListener('pointerdown', (e) => {
      const btn = e.target?.closest?.('[data-choice]');
      const k = btn && SHOT_CHOICE_KEYS[Number(btn.dataset.choice)];
      const input = this._choiceInput;
      if (!k || !input?.setTouchButton) return;
      e.preventDefault();
      const prev = input.lastInputSource;
      input.setTouchButton(k.touch, true);
      input.setTouchButton(k.touch, false);
      if (e.pointerType === 'mouse') input.lastInputSource = prev; // keep the keyboard / pad hints
    });
  }

  _mountStars() {
    if (this.starsEl.isConnected) return true;
    const card = document.querySelector('#hud-layer [data-el="player-card"]');
    if (!card) return false;
    card.appendChild(this.starsEl);
    return true;
  }

  // ---------------------------------------------------------------- stars / armed bar
  setStars(n, ready) {
    this._mountStars();
    const c = Math.max(0, Math.min(this.maxStars, n | 0));
    if (c !== this._stars) {
      this.starEls.forEach((el, i) => {
        const on = i < c;
        if (on && !el.classList.contains('is-on') && this._stars >= 0) {
          el.classList.remove('is-new');
          void el.offsetWidth; // restart the pop animation
          el.classList.add('is-new');
        }
        el.classList.toggle('is-on', on);
      });
      this.starsEl.setAttribute('aria-label', t('Super strzał: {c} z {max} gwiazdek', { c, max: this.maxStars }));
      this._stars = c;
    }
    if (ready !== this._ready) {
      this._ready = ready;
      this.starsEl.classList.toggle('is-ready', Boolean(ready));
    }
  }

  /**
   * Player has 3 stars AND ball inside valid Super Shot firing range -> unmistakable live signal!
   * mode 'fk': our direct free kick with the stars lit (game/superFreeKick.js): "Super rzut wolny gotowy ·
   * Przytrzymaj D do pełna" (the free kick's power bar held full).
   */
  setInZone(on, device = 'keyboard', isPlayStation = false, mode = null) {
    const active = Boolean(on);
    if (active) {
      const d = device || 'keyboard';
      const fk = mode === 'fk';
      const key = `${d}:${isPlayStation}:${fk}`;
      if (key !== this._zoneDevice) {
        this._zoneDevice = key;
        const text = this.layer.querySelector('.ss-zone-text');
        if (text) text.textContent = fk ? t('Super rzut wolny gotowy') : t('Super strzał gotowy');
        this.el['zone-pill']?.classList.toggle('is-fk', fk);
        const prompt = this.el['zone-prompt'];
        const full = fk ? ` ${t('do pełna')}` : '';
        if (prompt) {
          if (d === 'touch') {
            prompt.innerHTML = `<span class="ss-zone-sep">·</span>${t('Przytrzymaj')} <span class="ss-touch-btn">${t('Strzał')}</span>${full}`;
          } else if (d === 'gamepad') {
            prompt.innerHTML = `<span class="ss-zone-sep">·</span>${t('Przytrzymaj')} ${actionPadGlyph('x', isPlayStation)}${full}`;
          } else {
            prompt.innerHTML = `<span class="ss-zone-sep">·</span>${t('Przytrzymaj')} ${actionKeyCap('D')}${full}`;
          }
        }
      }
    }
    if (active === this._inZone) return;
    this._inZone = active;
    document.body.classList.toggle('ss-in-zone', active);
    this.starsEl.classList.toggle('is-in-zone', active);
    this.el['zone-pill']?.classList.toggle('is-on', active);
  }

  /** Shot-power bar shows the super state (meter full + in range while charging). */
  setArmed(on) {
    if (on === this._armed) return;
    this._armed = on;
    const row = document.querySelector('#hud-layer [data-el="power-row"]');
    if (!row) return;
    row.classList.toggle('ss-armed', on);
    const label = row.querySelector('.hud-meter-label span');
    if (label) {
      if (on) {
        if (this._labelText == null) this._labelText = label.textContent;
        label.textContent = t('Super strzał');
      } else if (this._labelText != null) {
        label.textContent = this._labelText;
      }
    }
  }

  // ---------------------------------------------------------------- aim
  showAim(device, isPlayStation = false) {
    document.body.classList.add('ss-aim');
    this.layer.classList.add('is-aim');
    this.setDevice(device, isPlayStation);
    this.title(true, t('Celownik ucieka — trzymaj go!'));
    this._enableDrag(true);
  }

  setDevice(device, isPlayStation = false) {
    const d = device || 'keyboard';
    const key = `${d}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    let html;
    if (d === 'touch') {
      html = `<span>${t('Przeciągnij, by celować')}</span><span class="ss-dot">·</span><span>${t('Zatwierdź')}</span><span class="ss-touch-btn">${t('Strzał')}</span>`;
    } else if (d === 'gamepad') {
      html = `<span>${t('Celuj')}</span>${actionPadGlyph('ls', isPlayStation)}<span class="ss-dot">·</span><span>${t('Zatwierdź strzał')}</span>${actionPadGlyph('x', isPlayStation)}`;
    } else {
      html = `<span>${t('Celuj')}</span>${actionArrowKeys()}<span class="ss-dot">·</span><span>${t('Zatwierdź strzał')}</span>${actionKeyCap('D')}`;
    }
    this.el['hint-row'].innerHTML = html;
  }

  /** remaining 0..1 of the auto-fire countdown; corner = aiming at a corner. */
  updateAim(remaining, corner) {
    this.el['hint-fill'].style.transform = `scaleX(${Math.max(0, Math.min(1, remaining)).toFixed(3)})`;
    this.layer.classList.toggle('is-corner', Boolean(corner));
  }

  /**
   * The shot looks on offer while aiming (game/superShotPaths.js SHOT_CHOICE_NAMES), the selected one lit;
   * list null / shorter than 2 hides them. input: the controller a tap presses the option's button on.
   */
  setChoices(list, idx = 0, input = null) {
    const box = this.el.choices;
    if (input) this._choiceInput = input;
    if (!list || list.length < 2) {
      if (this._choiceKey) {
        box.hidden = true;
        box.innerHTML = '';
        this._choiceKey = '';
        this.layer.classList.remove('is-choose');
      }
      return;
    }
    this.layer.classList.add('is-choose');
    const key = `${list.join(',')}|${this._device}`;
    if (key !== this._choiceKey) {
      this._choiceKey = key;
      const [device, ps] = (this._device || 'keyboard:false').split(':');
      const isPS = ps === 'true';
      box.innerHTML = list
        .slice(0, SHOT_CHOICE_KEYS.length)
        .map((kind, i) => {
          const k = SHOT_CHOICE_KEYS[i];
          const glyph = device === 'touch' ? '' : device === 'gamepad' ? actionPadGlyph(k.pad, isPS) : actionKeyCap(k.key);
          return `<button type="button" class="ss-choice" data-choice="${i}">${glyph}<span>${SHOT_CHOICE_NAMES[kind] ? t(SHOT_CHOICE_NAMES[kind]) : escapeHtml(kind)}</span></button>`;
        })
        .join('');
      box.hidden = false;
      this._choiceIdx = -1;
    }
    if (idx !== this._choiceIdx) {
      this._choiceIdx = idx;
      box.querySelectorAll('.ss-choice').forEach((b, i) => {
        const on = i === idx;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
  }

  hideAim() {
    this.setChoices(null);
    document.body.classList.remove('ss-aim');
    this.layer.classList.remove('is-aim', 'is-corner');
    this._enableDrag(false);
  }

  title(on, sub = '') {
    if (sub) this.el['title-sub'].textContent = sub;
    this.layer.classList.toggle('show-title', on);
  }

  /**
   * Title card theme for the rival's super shot (rivalSuperShot.js): { word, team: 'blue' | 'red', sub }
   * — blue flag "SUPER STRZAŁ!" + the rival's name, or "SUPER OBRONA!" + our keeper's name; the
   * name line stays visible in the cinematic. null = the red SUPER STRZAŁ card.
   */
  theme(opts = null) {
    const word = this.layer.querySelector('.ss-title-word');
    if (word) word.textContent = opts?.word || t('Super strzał!');
    this.layer.classList.toggle('ss-t-blue', opts?.team === 'blue');
    this.layer.classList.toggle('ss-t-sub', Boolean(opts?.sub));
    if (opts?.sub) this.el['title-sub'].textContent = opts.sub;
  }

  // ---------------------------------------------------------------- cinematic
  cine(on) {
    document.body.classList.toggle('ss-cine', on);
    this.layer.classList.toggle('is-cine', on);
  }

  flash(strength = 1) {
    const f = this.el.flash;
    f.style.setProperty('--ss-flash', String(Math.min(1, strength)));
    f.classList.remove('is-on');
    void f.offsetWidth;
    f.classList.add('is-on');
  }

  speedLines(amount) {
    const a = Math.max(0, Math.min(1, amount));
    this.el.speed.style.opacity = a.toFixed(3);
    this.layer.classList.toggle('is-speed', a > 0.01);
  }

  // ---------------------------------------------------------------- touch drag aim
  _enableDrag(on) {
    if (on === this._dragOn) return;
    this._dragOn = on;
    const opt = { capture: true, passive: true };
    if (on) {
      window.addEventListener('pointerdown', this._onDown, opt);
      window.addEventListener('pointermove', this._onMove, opt);
      window.addEventListener('pointerup', this._onUp, opt);
      window.addEventListener('pointercancel', this._onUp, opt);
    } else {
      window.removeEventListener('pointerdown', this._onDown, opt);
      window.removeEventListener('pointermove', this._onMove, opt);
      window.removeEventListener('pointerup', this._onUp, opt);
      window.removeEventListener('pointercancel', this._onUp, opt);
      this.drag.id = null;
      this.drag.active = false;
      this.drag.dx = 0;
      this.drag.dy = 0;
    }
  }

  _handleDown(e) {
    if (e.pointerType === 'mouse' || this.drag.id != null) return;
    if (e.target?.closest?.('.tc-btn, .tc-top-btn, button')) return;
    this.drag.id = e.pointerId;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
    this.drag.active = true;
  }

  _handleMove(e) {
    if (e.pointerId !== this.drag.id) return;
    this.drag.dx += e.clientX - this.drag.x;
    this.drag.dy += e.clientY - this.drag.y;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
  }

  _handleUp(e) {
    if (e.pointerId !== this.drag.id) return;
    this.drag.id = null;
    this.drag.active = false;
  }

  /** Accumulated drag (px) since the last call; active = a finger is down. */
  takeDrag() {
    const out = { dx: this.drag.dx, dy: this.drag.dy, active: this.drag.active };
    this.drag.dx = 0;
    this.drag.dy = 0;
    return out;
  }

  reset() {
    this.hideAim();
    this.title(false);
    this.theme(null);
    this.cine(false);
    this.speedLines(0);
    this.setInZone(false);
    this.setArmed(false);
  }

  dispose() {
    this.reset();
    this.layer.remove();
    this.starsEl.remove();
  }
}
