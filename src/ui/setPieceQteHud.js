// Set-piece QTE prompt (engine side: src/game/setPieceQte.js, state.spQte):
//  - GŁÓWKA PRZY ROŻNYM: a ring closes on the moment to jump, pinned over the meeting point of the cross
//    (attack: "Główka!", defence: "Wybij głową!"), key D / pad X / touch: tap the prompt;
//  - SKACZĄCY MUR: the same ring over the wall, closing on the strike ("Skok muru!"), key S / pad A / tap
//    (a krokodyl down behind the wall: the hint says the low drive is covered).
// The grade pops mid-screen ("Idealnie!" / "Dobrze!" / "Za wcześnie" / "Za późno"), the duel's outcome is a
// toast. Only for the local human's side: offline red, online state.myTeam. Owned by SetPieceHud
// (update(state, dt, project) once per frame after world.syncState, reset()).
import './setPieceQte.css';
import { actionKeyCap, actionPadGlyph } from './playerHelpers.js';
import { SP_QTE_TUNING as Q } from '../game/setPieceQte.js';
import { t } from '../i18n.js';

const RING_START = 3.0; // closing ring scale when it appears (1 = the moment)
const GRADE_TEXT = { perfect: t('Idealnie!'), good: t('Dobrze!'), early: t('Za wcześnie'), late: t('Za późno') };

export class SetPieceQteHud {
  constructor({ container, engine = null, hud = null }) {
    this.engine = engine;
    this.hud = hud;
    const root = document.createElement('div');
    root.className = 'spq-root';
    root.innerHTML = `
      <div class="spq-qte" data-el="qte" aria-live="assertive">
        <div class="spq-tag" data-el="tag"></div>
        <div class="spq-rings">
          <i class="spq-target"></i>
          <i class="spq-closer" data-el="closer"></i>
          <button class="spq-btn" type="button" data-el="btn" aria-label="${t('Skacz')}"></button>
        </div>
        <div class="spq-hint" data-el="hint"></div>
      </div>
      <div class="spq-pop" data-el="pop" aria-live="assertive"></div>`;
    container.appendChild(root);
    this.root = root;
    this.el = {};
    root.querySelectorAll('[data-el]').forEach((n) => {
      this.el[n.dataset.el] = n;
    });
    this._key = ''; // which QTE is on screen
    this._look = '';
    this._t = 0;
    this._graded = false;
    this._outcome = false;
    this._touchName = 'shoot';
    // the prompt itself is the button on touch (and a click works too): the same press the keys send,
    // so the online server sees it like any other
    this.el.btn.addEventListener('pointerdown', (e) => {
      const input = this.engine?.input;
      if (!input?.setTouchButton || !this._key) return;
      e.preventDefault();
      const prev = input.lastInputSource;
      input.setTouchButton(this._touchName, true);
      input.setTouchButton(this._touchName, false);
      if (e.pointerType === 'mouse') input.lastInputSource = prev;
    });
  }

  _setLook(kind, attacking, crocOn = false) {
    const input = this.engine?.input;
    const device = input?.lastInputSource || 'keyboard';
    const ps = Boolean(this.engine?.getGamepadInfo?.()?.isPlayStation);
    const look = `${kind}:${attacking}:${device}:${ps}:${crocOn}`;
    if (look === this._look) return;
    this._look = look;
    const wall = kind === 'wj';
    this._touchName = wall ? 'pass' : 'shoot';
    this.el.tag.textContent = wall ? t('Skok muru!') : attacking ? t('Główka!') : t('Wybij głową!');
    let btn;
    if (device === 'touch') btn = `<span class="spq-touch">${wall ? t('Skok') : attacking ? t('Główka') : t('Wybij')}</span>`;
    else if (device === 'gamepad') btn = actionPadGlyph(wall ? 'a' : 'x', ps);
    else btn = actionKeyCap(wall ? 'S' : 'D');
    this.el.btn.innerHTML = btn;
    this.el.btn.setAttribute('aria-label', wall ? t('Skok muru') : attacking ? t('Główka') : t('Wybij głową'));
    const touch = device === 'touch';
    // KROKODYL ZA MUREM: with a man down behind the wall the jump leaves nothing open underneath
    this.el.hint.textContent = wall
      ? crocOn
        ? t('Krokodyl pilnuje dołu — skacz śmiało')
        : touch
        ? t('Stuknij w chwili strzału')
        : t('Wciśnij w chwili strzału')
      : touch
        ? t('Stuknij, gdy kręgi się zejdą')
        : t('Wciśnij, gdy kręgi się zejdą');
    this.root.classList.toggle('is-touch', device === 'touch');
  }

  _pop(text, cls) {
    const pop = this.el.pop;
    pop.textContent = text;
    pop.className = 'spq-pop';
    if (!text) return;
    void pop.offsetWidth;
    pop.classList.add('is-on', cls);
  }

  /** project(x, y, z) -> { x, y } screen px or null. */
  update(state, dt, project, busy = false) {
    const q = state?.spQte || null;
    const me = state?.myTeam || 'red';
    const mine =
      q &&
      !busy &&
      (q.k === 'hd' ? (q.att === me || q.def === me) && q.h?.[me] : q.k === 'wj' && q.team === me) &&
      (state.phase === 'playing' || state.phase === 'set_piece');
    if (!mine) {
      if (this._key) this._hide();
      this._key = '';
      return;
    }
    const key = q.k === 'hd' ? `hd:${q.ids?.join(',')}:${q.c}` : `wj:${q.p?.join(',')}:${q.n ?? ''}`;
    if (key !== this._key) {
      this._key = key;
      this._t = q.t;
      this._graded = false;
      this._outcome = false;
      this._dmShown = false;
      this._pop('', '');
    }
    // the clock: the snapshot's, carried forward smoothly between (online) snapshots at the slow-mo rate
    const slow = Number.isFinite(q.slow) ? q.slow : 1;
    this._t = Math.max(q.t, Math.min(q.t + 0.06, this._t + dt * slow));
    const attacking = q.k === 'hd' && q.att === me;
    this._setLook(q.k, attacking, q.k === 'wj' && Boolean(state.setPiece?.shot?.cr?.on));

    const grade = q.k === 'hd' ? q.g?.[me] : q.g;
    // DWÓCH PRZY PIŁCE: the ring was a step-over (revealed), or the real kick meets a wall that bit on it
    if (q.k === 'wj' && q.dm && !this._dmShown) {
      this._dmShown = true;
      this._graded = true;
      this._pop(q.dm === 'bit' ? t('Zmyłka! Mur w powietrzu') : t('Zimna krew!'), q.dm === 'bit' ? 'g-weak' : 'g-good');
    }
    if (grade && !this._graded) {
      this._graded = true;
      if (grade === 'miss') this._pop(q.k === 'wj' ? t('Mur nie skoczył') : t('Spóźniony skok'), 'g-weak');
      else this._pop(GRADE_TEXT[grade] || '', grade === 'perfect' ? 'g-perfect' : grade === 'good' ? 'g-good' : 'g-weak');
    }
    if (q.k === 'hd' && q.w && !this._outcome) {
      this._outcome = true;
      const won = q.w === me;
      this.hud?.showToast(won ? t('Wygrany pojedynek w powietrzu!') : t('Przegrany pojedynek główkowy'), 1500);
    }

    const showRing = !grade && !q.done && (q.k !== 'wj' || !q.struck || this._t - q.s < Q.WJ_LATE_MAX);
    this.root.classList.toggle('is-on', Boolean(showRing));
    if (!showRing) return;
    const p = q.p ? project(q.p[0], q.p[1], q.p[2]) : null;
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    const x = Math.min(w - 70, Math.max(70, p ? p.x : w / 2));
    const y = Math.min(h - 90, Math.max(110, p ? p.y - (q.k === 'wj' ? 40 : 0) : h * 0.42));
    this.el.qte.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const s = q.s;
    const now = this._t; // (not "t": that is the i18n function this module uses above)
    let k;
    if (now <= s) k = 1 + (RING_START - 1) * Math.max(0, Math.min(1, (s - now) / Math.max(0.2, s)));
    else k = Math.max(0.3, 1 - ((now - s) / 0.25) * 0.7);
    this.el.closer.style.transform = `translate(-50%, -50%) scale(${k.toFixed(3)})`;
    const good = q.k === 'wj' ? Q.WJ_GOOD : Q.HD_GOOD;
    this.root.classList.toggle('is-hot', Math.abs(now - s) <= good);
  }

  _hide() {
    this.root.classList.remove('is-on', 'is-hot');
  }

  reset() {
    this._hide();
    this._key = '';
    this._pop('', '');
  }

  dispose() {
    this.reset();
    this.root.remove();
  }
}
