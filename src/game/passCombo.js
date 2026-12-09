// KRAKOSKA PIŁKA (spelled like that on purpose) — 7 completed passes in a row by our side: a banner across the screen and approving applause.
// Counted from the match state like SUPER ODBIÓR's pass combo: the ball goes from one of ours to another
// of ours; the rivals touching it, or any stoppage (out, foul, goal), starts the count again.
// Again at 14, 21... passes in the same move. Past the 7th, every further pass gets the stands' "OLEEE!"
// (audio.playOle), the 14th / 21st... with the banner too (the applause only at the 7th). The OLE goes off on the
// pass itself, the moment the passer winds up (kickKind in the snapshot, kickWind.js), not when it arrives;
// a pass played without a wind-up off the ball (first time) still gets it on arrival.
import '../ui/scuffle.css';
import { t } from '../i18n.js';

export const PASS_COMBO_TUNING = Object.freeze({
  PASSES: 7,
  OLE_AFTER: 7, // every pass after this many: OLEEE!
  SHOW_MS: 2600,
});

const T = PASS_COMBO_TUNING;
const PASS_KICKS = new Set(['pass', 'through', 'lob']);

export class PassCombo {
  constructor({ audio = null } = {}) {
    this.audio = audio;
    this.reset();
    const el = document.createElement('div');
    el.className = 'kp-layer';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<div class="kp-banner"><div class="kp-flag"><span class="kp-word">Krakoska piłka!</span></div><div class="kp-sub" data-kp="sub"></div></div>`;
    document.body.appendChild(el);
    this.el = el;
    this.subEl = el.querySelector('[data-kp="sub"]');
    this._timer = null;
    try {
      if (new URLSearchParams(window.location.search).get('debug') === '1') window.__passCombo = this;
    } catch {
      // no URL: no debug hook
    }
  }

  reset() {
    this.streak = 0;
    this._prevId = null;
    this._prevTeam = null;
    this._oleFor = null; // the passer whose pass already got its OLE (on the wind-up)
  }

  /** Per frame with the match state; `team` is the human side ('red' offline, our side online). */
  update(state, team = 'red') {
    if (!state || state.phase !== 'playing') {
      this.reset();
      return;
    }
    const owner = state.players?.find((p) => p.hasBall) || null;
    if (owner && owner.id !== this._prevId) {
      if (owner.team === team && this._prevTeam === team && this._prevId != null) {
        this.streak += 1;
        // the OLE went off on the pass already (the wind-up), unless it was a first-time one
        if (this.streak > T.OLE_AFTER && this._oleFor !== this._prevId) this.audio?.playOle?.();
        if (this.streak % T.PASSES === 0) this._show(this.streak);
      } else if (owner.team !== team) {
        this.streak = 0;
      }
      this._prevId = owner.id;
      this._prevTeam = owner.team;
      this._oleFor = null;
    }
    // past the 7th: the OLE on the pass, as he plays it (the press: his wind-up, before the ball has even gone)
    if (owner && owner.team === team && this._oleFor !== owner.id && this.streak >= T.OLE_AFTER && PASS_KICKS.has(owner.kickKind)) {
      this._oleFor = owner.id;
      this.audio?.playOle?.();
    }
  }

  _show(n) {
    const d = n % 10;
    const few = d >= 2 && d <= 4 && (n % 100 < 12 || n % 100 > 14);
    this.subEl.innerHTML = few ? t('<b>{n}</b> podania z rzędu', { n }) : t('<b>{n}</b> podań z rzędu', { n });
    this.el.classList.remove('is-on');
    void this.el.offsetWidth;
    this.el.classList.add('is-on');
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.el.classList.remove('is-on'), T.SHOW_MS);
    if (n <= T.OLE_AFTER) this.audio?.playApplause?.(); // approving applause, not the goal roar (later: the OLE)
  }

  hide() {
    clearTimeout(this._timer);
    this.el.classList.remove('is-on');
    this.reset();
  }

  dispose() {
    clearTimeout(this._timer);
    this.el.remove();
  }
}
