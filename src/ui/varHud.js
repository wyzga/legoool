// Klockowy VAR — the overlay (logic: game/varCore.js, presenter: game/varReview.js).
//
//  - the caption chip under the HUD bar: a VAR brick + "VAR sprawdza…" (check) / "Analiza VAR" (monitor);
//  - the VAR feed frame over the replay: cyan corner brackets, scan lines, the VAR brick bug with the
//    camera name, a running timecode with a REC dot, the "Sprawdzanie: rzut karny" strap, the freeze-frame
//    stamp and the "KONTAKT?" tag pinned to the contact point (projected by the presenter);
//  - the call: a LEGO plate slammed onto the screen ("RZUT KARNY PODTRZYMANY" / "BRAK RZUTU KARNEGO" /
//    "SYMULACJA!") with the team colour;
//  - the skip button (square, like every button here) with the device's keys.
import './var.css';
import { keyCap, padGlyph, escapeHtml } from './playerHelpers.js';
import { t } from '../i18n.js';

const CALLS = {
  stands: { kicker: t('Decyzja VAR'), title: t('Rzut karny podtrzymany'), sub: t('Sędzia wskazuje na wapno') },
  cancelled: { kicker: t('Decyzja VAR'), title: t('Brak rzutu karnego'), sub: t('Decyzja zmieniona — piłka dla bramkarza') },
  dive: { kicker: t('Decyzja VAR'), title: t('Symulacja!'), sub: t('Żółta kartka za nurkowanie') },
};

export class VarHud {
  constructor({ onSkip } = {}) {
    this.onSkip = onSkip;
    const root = document.createElement('div');
    root.className = 'var-layer';
    root.setAttribute('aria-live', 'polite');
    root.innerHTML = `
      <div class="var-feed" data-el="feed" aria-hidden="true">
        <i class="var-corner is-tl"></i><i class="var-corner is-tr"></i><i class="var-corner is-bl"></i><i class="var-corner is-br"></i>
        <div class="var-scan"></div>
        <div class="var-feed-bug">
          <span class="var-brick"><b>VAR</b></span>
          <span class="var-feed-title">${t('Powtórka VAR')}</span>
          <span class="var-feed-cam" data-el="cam"></span>
        </div>
        <div class="var-feed-rec"><i class="var-rec-dot"></i><span>REC</span><span class="var-tc" data-el="tc">00:00:00:00</span></div>
        <div class="var-feed-strap"><span class="var-strap-k">${t('Sprawdzanie')}</span><span class="var-strap-v" data-el="strap">${t('Rzut karny — możliwe przewinienie')}</span></div>
        <div class="var-freeze" data-el="freeze">${t('Stop-klatka')}</div>
        <div class="var-tag" data-el="tag"><span>${t('Kontakt?')}</span></div>
      </div>
      <div class="var-chip" data-el="chip">
        <span class="var-brick"><b>VAR</b></span>
        <span class="var-chip-text" data-el="chip-text">${t('VAR sprawdza…')}</span>
        <i class="var-chip-dot"></i>
      </div>
      <div class="var-call" data-el="call" role="status">
        <span class="var-call-studs" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
        <span class="var-call-kicker" data-el="call-kicker"></span>
        <span class="var-call-title" data-el="call-title"></span>
        <span class="var-call-sub" data-el="call-sub"></span>
      </div>
      <div class="var-cut" data-el="cut" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <button type="button" class="var-skip" data-el="skip" aria-label="${t('Pomiń analizę VAR')}">
        <span>${t('Pomiń')}</span><span class="var-skip-arrow" aria-hidden="true">▶▶</span>
        <span class="var-skip-keys" data-el="keys" aria-hidden="true"></span>
      </button>`;
    document.body.appendChild(root);
    this.root = root;
    this.els = {};
    root.querySelectorAll('[data-el]').forEach((n) => {
      this.els[n.dataset.el] = n;
    });
    this._onPointer = (e) => {
      if (!e.target.closest?.('.var-skip')) return;
      e.preventDefault();
      e.stopPropagation();
      this.onSkip?.();
    };
    root.addEventListener('pointerdown', this._onPointer);
    this._tc = '';
  }

  /** Layer on (any VAR stage); skippable: the skip button with the device's keys. */
  show({ input = null, skippable = true } = {}) {
    const src = input?.lastInputSource;
    const device = src === 'gamepad' ? 'gamepad' : src === 'touch' || (src == null && document.body.classList.contains('is-touch')) ? 'touch' : 'keyboard';
    const isPS = Boolean(input?.getGamepadInfo?.().isPlayStation);
    this.root.dataset.device = device;
    this.els.keys.innerHTML =
      device === 'gamepad' ? `${padGlyph('a', isPS)}${padGlyph('start', isPS)}` : device === 'touch' ? '' : `${keyCap(t('Spacja'))}${keyCap('Esc')}`;
    this.root.classList.add('is-on');
    this.root.classList.toggle('can-skip', Boolean(skippable));
    document.body.classList.add('var-on');
  }

  setStage(stage) {
    this.root.dataset.stage = stage || '';
  }

  setChip(text) {
    if (this.els['chip-text'].textContent !== text) this.els['chip-text'].textContent = text;
  }

  /** The VAR feed frame over the replay. */
  setFeed(on, { strap = null } = {}) {
    this.root.classList.toggle('is-feed', Boolean(on));
    if (strap) this.els.strap.textContent = strap;
    if (!on) this.setFreeze(false);
  }

  setCamera(label) {
    if (this.els.cam.textContent !== label) this.els.cam.textContent = label;
  }

  /** Feed timecode from the replay head (game seconds). */
  setTimecode(sec, minute = 0) {
    const s = Math.max(0, sec);
    const f = Math.floor((s % 1) * 25);
    const tc = `00:${String(minute).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
    if (tc !== this._tc) {
      this._tc = tc;
      this.els.tc.textContent = tc;
    }
  }

  setFreeze(on) {
    this.root.classList.toggle('is-freeze', Boolean(on));
  }

  /** The "KONTAKT?" tag at screen point p ({ x, y } px) or hidden (null). */
  setTag(p) {
    const el = this.els.tag;
    if (!p) {
      el.classList.remove('is-on');
      return;
    }
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    el.classList.add('is-on');
  }

  /** Quick broadcast cut (cyan bars sweeping over a flash). */
  cut() {
    const el = this.els.cut;
    el.classList.remove('is-on');
    void el.offsetWidth;
    el.classList.add('is-on');
  }

  /** The call. good: the home stands like it (Wisła colours) — else the visitors' navy. */
  showCall(outcome, { player = null, good = true } = {}) {
    const c = CALLS[outcome] || CALLS.stands;
    const el = this.els.call;
    this.els['call-kicker'].textContent = c.kicker;
    this.els['call-title'].textContent = c.title;
    this.els['call-sub'].innerHTML = outcome === 'dive' && player ? t('Żółta kartka — {player}', { player: escapeHtml(player) }) : escapeHtml(c.sub);
    el.dataset.outcome = outcome;
    el.classList.toggle('is-good', Boolean(good));
    el.classList.remove('is-on');
    void el.offsetWidth;
    el.classList.add('is-on');
  }

  hide() {
    this.root.classList.remove('is-on', 'is-feed', 'is-freeze', 'can-skip');
    this.els.call.classList.remove('is-on');
    this.els.tag.classList.remove('is-on');
    this.root.dataset.stage = '';
    document.body.classList.remove('var-on');
  }

  dispose() {
    this.hide();
    this.root.removeEventListener('pointerdown', this._onPointer);
    this.root.remove();
  }
}
