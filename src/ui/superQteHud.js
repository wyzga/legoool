// HUD for the super shot's own QTEs (game/superQte.js), offline (game/superShot.js) and online
// (net/onlineCinematics.js):
//   - ATOMOWE UDERZENIE timing: a ring closing in on a gold sweet spot, pinned over the ball, with the shoot
//     key / pad X / a square touch "Strzał" button — on touch the ring itself is the button (the touch layer is
//     hidden in the cinematic); the grade pop ("Idealnie!" / "Dobrze!" / "Za wcześnie" / "Za późno") and the
//     outcome banner ("Nie do obrony!", "Słupek!", "Poprzeczka!", "Obronił!").
//   - RAJD LEGENDY: the arrow to push before each defender (← ↑ ↓ →, screen space) on a square tile with a
//     shrinking time bar, a row of pips (one per defender: waiting / clean / stumble), "Czysto!" /
//     "Potknięcie!", and the finale banner ("Rajd idealny!"). Touch: tap the arrow tile or swipe anywhere.
//   watch = the online defender: the same prompts, no buttons / hints (he only sees how the rival does).
// Taps press the same controls a keyboard / pad would (setTouchButton('shoot') / a short setTouchMove in
// that screen direction), so the online server reads them like any other press.
import './superQte.css';
import { keyCap, actionKeyCap, actionPadGlyph, padGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';

const ARROW_PATH = {
  up: 'M12 3 L21 13 H15.5 V21 H8.5 V13 H3 Z',
  down: 'M12 21 L3 11 H8.5 V3 H15.5 V11 H21 Z',
  left: 'M3 12 L13 3 V8.5 H21 V15.5 H13 V21 Z',
  right: 'M21 12 L11 21 V15.5 H3 V8.5 H11 V3 Z',
};
const DIR_VEC = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const DIR_NAME = { left: t('w lewo'), right: t('w prawo'), up: t('w górę'), down: t('w dół') };
const arrowSvg = (dir) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW_PATH[dir] || ARROW_PATH.up}"/></svg>`;
const SWIPE_MIN = 34; // px
const TAP_HOLD_MS = 170; // a tapped / swiped direction is held this long (the server reads it off the packets)

export class SuperQteHud {
  constructor() {
    this.input = null;
    this._device = '';
    this._ringOn = false;
    this._ringWatch = false;
    this._dirsOn = false;
    this._dirsWatch = false;
    this._dir = null;
    this._tapTimer = null;
    this._swipe = null;
    this._swipeOn = false;

    const layer = document.createElement('div');
    layer.className = 'sq-layer';
    layer.innerHTML = `
      <div class="sq-ring" data-sq="ring" aria-live="assertive">
        <div class="sq-ring-tag" data-sq="ring-tag">${t('Atomowe uderzenie')}</div>
        <div class="sq-ring-rings">
          <i class="sq-ring-target"></i>
          <i class="sq-ring-closer" data-sq="closer"></i>
          <button type="button" class="sq-ring-btn" data-sq="ring-btn" aria-label="${t('Strzał')}"></button>
        </div>
        <div class="sq-ring-hint" data-sq="ring-hint">${t('Wciśnij, gdy kręgi się zejdą')}</div>
      </div>
      <div class="sq-dir" data-sq="dir" aria-live="assertive">
        <div class="sq-dir-tag" data-sq="dir-tag">${t('Rajd legendy')}</div>
        <button type="button" class="sq-dir-tile" data-sq="tile" aria-label="${t('Kierunek')}"></button>
        <div class="sq-dir-track"><i data-sq="dir-fill"></i></div>
        <div class="sq-dir-hint" data-sq="dir-hint"></div>
        <div class="sq-pips" data-sq="pips"></div>
      </div>
      <div class="sq-pop" data-sq="pop"></div>
      <div class="sq-banner" data-sq="banner"><span data-sq="banner-text"></span></div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-sq]').forEach((n) => {
      this.el[n.dataset.sq] = n;
    });

    this.el['ring-btn'].addEventListener('pointerdown', (e) => {
      if (!this._ringOn || this._ringWatch) return;
      e.preventDefault();
      this._press('shoot', e.pointerType);
    });
    this.el.tile.addEventListener('pointerdown', (e) => {
      if (!this._dirsOn || this._dirsWatch || !this._dir) return;
      e.preventDefault();
      e.stopPropagation();
      this._push(this._dir, e.pointerType);
    });
    this._onDown = (e) => this._swipeDown(e);
    this._onUp = (e) => this._swipeUp(e);
  }

  /** The controller taps / swipes press on (offline engine.input, online the local InputController). */
  setInput(input) {
    if (input) this.input = input;
  }

  setDevice(device, isPlayStation = false) {
    const d = device || 'keyboard';
    const key = `${d}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    this.layer.classList.toggle('is-touch', d === 'touch');
    this.el['ring-btn'].innerHTML = d === 'touch' ? `<span class="sq-touch-btn">${t('Strzał')}</span>` : d === 'gamepad' ? actionPadGlyph('x', isPlayStation) : actionKeyCap('D');
    this._dirHint();
  }

  _devName() {
    return (this._device || 'keyboard:false').split(':');
  }

  // ---------------------------------------------------------------- ATOMOWE UDERZENIE ring
  /** tag: the label over the ring (default: the atomic volley's; Kuba's free kick: game/kubaRun.js). */
  showRing(device, isPlayStation = false, { watch = false, tag = null } = {}) {
    this.setDevice(device, isPlayStation);
    this._ringOn = true;
    this._ringWatch = Boolean(watch);
    this.el['ring-tag'].textContent = tag || (watch ? t('Atomowe uderzenie rywala') : t('Atomowe uderzenie'));
    this.layer.classList.toggle('ring-watch', this._ringWatch);
    this.layer.classList.add('is-ring');
    document.body.classList.add('sq-ring-on');
  }

  /** Screen position (px) of the ring (over the ball) and the closing ring's scale (1 = sweet spot). */
  updateRing(x, y, k, hot) {
    if (!this._ringOn) return;
    this.el.ring.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.el.closer.style.transform = `translate(-50%, -50%) scale(${Math.max(0, k).toFixed(3)})`;
    this.layer.classList.toggle('is-hot', Boolean(hot));
  }

  hideRing() {
    this._ringOn = false;
    this.layer.classList.remove('is-ring', 'is-hot', 'ring-watch');
    document.body.classList.remove('sq-ring-on');
  }

  /** 'perfect' | 'good' | 'early' | 'late' — the pop mid-screen. */
  grade(g) {
    const text = { perfect: t('Idealnie!'), good: t('Dobrze!'), early: t('Za wcześnie'), late: t('Za późno') }[g] || '';
    this.pop(text, g === 'perfect' ? 'g-perfect' : g === 'good' ? 'g-good' : 'g-weak');
  }

  pop(text, cls = 'g-good') {
    const p = this.el.pop;
    p.className = 'sq-pop';
    p.textContent = text || '';
    if (!text) return;
    void p.offsetWidth;
    p.classList.add('is-on', cls);
  }

  /** The big banner (outcome / finale); kind: 'gold' | 'red' | 'grey'. text '' hides it. */
  banner(text, kind = 'gold') {
    const b = this.el.banner;
    b.className = 'sq-banner';
    this.el['banner-text'].textContent = text || '';
    if (!text) return;
    void b.offsetWidth;
    b.classList.add('is-on', `b-${kind}`);
  }

  // ---------------------------------------------------------------- RAJD LEGENDY arrows
  /** n defenders (the pips); watch = the online defender. */
  showDirs(n, device, isPlayStation = false, { watch = false } = {}) {
    this.setDevice(device, isPlayStation);
    this._dirsOn = true;
    this._dirsWatch = Boolean(watch);
    this._dir = null;
    this._lastDir = null;
    this.el.pips.innerHTML = Array.from({ length: n }, (_, i) => `<i class="sq-pip" data-i="${i}"></i>`).join('');
    this.el['dir-tag'].textContent = watch ? t('Rajd legendy rywala') : t('Rajd legendy');
    this.layer.classList.toggle('dir-watch', this._dirsWatch);
    this.layer.classList.add('is-dirs');
    this.layer.classList.remove('is-prompt');
    this._enableSwipe(!this._dirsWatch);
  }

  /** The arrow up now (null: none), progress 1 -> 0 of its window. */
  prompt(dir, left = 1) {
    if (!this._dirsOn) return;
    if (dir !== this._dir) {
      this._dir = dir;
      if (dir) {
        this._lastDir = dir; // the hint keeps it while the tile shows its verdict
        this.el.tile.innerHTML = arrowSvg(dir);
        this.el.tile.setAttribute('aria-label', t('Kierunek {dir}', { dir: DIR_NAME[dir] }));
        this.el.tile.className = 'sq-dir-tile';
        void this.el.tile.offsetWidth;
        this.el.tile.classList.add('is-new');
      }
      this._dirHint();
      this.layer.classList.toggle('is-prompt', Boolean(dir));
    }
    this.el['dir-fill'].style.transform = `scaleX(${Math.max(0, Math.min(1, left)).toFixed(3)})`;
  }

  /** Defender i decided: ok = clean dribble, else a stumble. */
  result(i, ok) {
    const pip = this.el.pips.querySelector(`[data-i="${i}"]`);
    if (pip) pip.className = `sq-pip ${ok ? 'is-hit' : 'is-miss'}`;
    this.el.tile.classList.remove('is-new');
    this.el.tile.classList.add(ok ? 'is-hit' : 'is-miss');
    this.pop(ok ? t('Czysto!') : t('Potknięcie!'), ok ? 'g-good' : 'g-weak');
  }

  hideDirs() {
    this._dirsOn = false;
    this._dir = null;
    this.layer.classList.remove('is-dirs', 'is-prompt', 'dir-watch');
    this._enableSwipe(false);
  }

  _dirHint() {
    const h = this.el['dir-hint'];
    if (!h) return;
    const [d, ps] = this._devName();
    const dir = this._dir || this._lastDir; // none yet: no key to name
    if (this._dirsWatch) h.innerHTML = '';
    else if (d === 'touch') h.innerHTML = `<span>${t('Dotknij strzałki lub przesuń palcem')}</span>`;
    else if (d === 'gamepad') h.innerHTML = `<span>${t('Wychyl')}</span>${padGlyph('ls', ps === 'true')}<span>${t('lub')}</span>${padGlyph('dpad', ps === 'true')}`;
    else h.innerHTML = dir ? `<span>${t('Wciśnij')}</span>${actionKeyCap(dir)}` : '';
  }

  // ---------------------------------------------------------------- touch
  _press(name, pointerType) {
    const input = this.input;
    if (!input?.setTouchButton) return;
    const prev = input.lastInputSource;
    input.setTouchButton(name, true);
    input.setTouchButton(name, false);
    if (pointerType === 'mouse') input.lastInputSource = prev; // keep the keyboard / pad hints
  }

  /** Hold the stick that way for a moment (screen space), like a flick of the touch joystick. */
  _push(dir, pointerType) {
    const input = this.input;
    const v = DIR_VEC[dir];
    if (!input?.setTouchMove || !v) return;
    const prev = input.lastInputSource;
    input.setTouchMove(v[0], v[1], 1);
    if (pointerType === 'mouse') input.lastInputSource = prev;
    clearTimeout(this._tapTimer);
    this._tapTimer = setTimeout(() => {
      this._tapTimer = null;
      input.setTouchMove(0, 0, 0);
    }, TAP_HOLD_MS);
  }

  _enableSwipe(on) {
    if (on === this._swipeOn) return;
    this._swipeOn = on;
    const opt = { capture: true, passive: true };
    if (on) {
      window.addEventListener('pointerdown', this._onDown, opt);
      window.addEventListener('pointerup', this._onUp, opt);
      window.addEventListener('pointercancel', this._onUp, opt);
    } else {
      window.removeEventListener('pointerdown', this._onDown, opt);
      window.removeEventListener('pointerup', this._onUp, opt);
      window.removeEventListener('pointercancel', this._onUp, opt);
      this._swipe = null;
    }
  }

  _swipeDown(e) {
    if (e.pointerType === 'mouse' || this._swipe) return;
    if (e.target?.closest?.('.sq-dir-tile, button')) return;
    this._swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  _swipeUp(e) {
    const s = this._swipe;
    if (!s || e.pointerId !== s.id) return;
    this._swipe = null;
    if (!this._dirsOn || this._dirsWatch || !this._dir) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    this._push(dir, e.pointerType);
  }

  reset() {
    this.hideRing();
    this.hideDirs();
    this.el.pop.className = 'sq-pop';
    this.banner('');
    if (this._tapTimer) {
      clearTimeout(this._tapTimer);
      this._tapTimer = null;
      this.input?.setTouchMove?.(0, 0, 0);
    }
  }

  dispose() {
    this.reset();
    this.layer.remove();
  }
}
