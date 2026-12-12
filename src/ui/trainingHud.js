// TRENING (game/trainingMode.js): the overlay of a session — the five drills as tabs (1 – 5, a click or
// a tap), the clock, the points, the streak multiplier and the drill's record; a call in the middle after
// every go ("+150 OKIENKO!", "Obrona"…), the "3 · 2 · 1" before the clock runs and the end card with the
// result (record or not) and its buttons: again (Enter / A), the next drill (N / X / ← →) and the menu
// (Esc / B). Sits over the match HUD, whose scorebug / minimap / tactic chip are hidden while training.
import './training.css';
import { escapeHtml, keyCap, padGlyph, icon } from './playerHelpers.js';
import { t } from '../i18n.js';
import { DRILLS, TRAINING_TUNING } from '../game/trainingMode.js';
import { KB_SETS } from '../game/inputBindings.js';

export const DRILL_INFO = {
  freekick: {
    label: t('Rzuty wolne'),
    hint: t('Podkręć piłkę nad murem albo obok niego: klocki w okienkach to 150 punktów, przy słupkach 100.'),
  },
  volley: {
    label: t('Złoty wolej'),
    hint: t('Strzelaj z pierwszej piłki po dośrodkowaniu. Strzał, gdy pierścień jest złoty, daje ×1,5.'),
  },
  feint: {
    label: t('Zwody 1 na 1'),
    hint: t('Miń obrońcę zwodem (R / prawa gałka): każdy nabrany rywal to +25, potem wykończ akcję.'),
  },
  crossbar: {
    label: t('Król poprzeczki'),
    hint: t('Traf w poprzeczkę: każde trafienie cofa piłkę o 3 m, od 16 do 28 m, potem bomba z połowy. Mocny strzał leci wyżej.'),
  },
  slalom: {
    label: t('Slalom na Ośrodku'),
    hint: t('Prowadź piłkę przez cztery bramki z pachołków, obiegnij manekina i strzel. Czysta bramka podnosi serię, potrącony pachołek ją zeruje.'),
  },
};

const CALLS = {
  corner: () => t('OKIENKO!'),
  post: () => t('PRZY SŁUPKU!'),
  goal: () => t('GOL!'),
  feint: () => t('ZWÓD!'),
  save: () => t('Obrona'),
  miss: () => t('Pudło'),
  woodwork: () => t('Obramowanie'),
  lost: () => t('Strata'),
  foul: () => t('Faul: od nowa'),
  streak_end: () => t('Koniec serii'),
  bar: () => t('POPRZECZKA!'),
  king: () => t('KRÓL POPRZECZKI!'),
  net: () => t('W siatce, nie w poprzeczce'),
  creep: () => t('Strzelaj z miejsca'),
  // SLALOM NA OŚRODKU
  gate: () => t('BRAMKA!'),
  dummy: () => t('MANEKIN MINIĘTY!'),
  cone: () => t('Pachołek!'),
  dummy_hit: () => t('Manekin!'),
  gate_miss: () => t('Obok bramki'),
};
const GOOD_CALLS = new Set(['corner', 'post', 'goal', 'feint', 'bar', 'king', 'gate', 'dummy']);

const fmtTime = (s) => {
  const v = Math.max(0, Math.ceil(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
const fmtMult = (m) => `×${(Math.round(m * 100) / 100).toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}`;

export class TrainingHud {
  /**
   * @param {HTMLElement} parent
   * @param {{ onDrill(d: string): void, onAgain(): void, onMenu(): void }} callbacks
   */
  constructor(parent, { onDrill = null, onAgain = null, onMenu = null } = {}) {
    this.onDrill = onDrill;
    this.onAgain = onAgain;
    this.onMenu = onMenu;
    this.root = document.createElement('div');
    this.root.className = 'tr-layer';
    this.root.hidden = true;
    const tabs = DRILLS.map(
      (d, i) =>
        `<button type="button" class="tr-tab" role="tab" data-tr-drill="${d}" aria-selected="false"><span class="tr-tab-key" aria-hidden="true">${i + 1}</span><span>${escapeHtml(
          DRILL_INFO[d].label
        )}</span></button>`
    ).join('');
    this.root.innerHTML = `
      <div class="tr-top">
        <div class="tr-kicker">${icon('ball')}<span>${t('Trening')}</span></div>
        <div class="tr-tabs" role="tablist" aria-label="${t('Ćwiczenie')}">${tabs}</div>
        <div class="tr-board" aria-live="off">
          <div class="tr-cell tr-time"><span class="tr-k">${t('Czas')}</span><b data-tr="time">1:00</b></div>
          <div class="tr-cell tr-points"><span class="tr-k">${t('Punkty')}</span><b data-tr="points">0</b></div>
          <div class="tr-cell tr-streak"><span class="tr-k">${t('Seria')}</span><b data-tr="streak">×1</b></div>
          <div class="tr-cell tr-best"><span class="tr-k">${t('Rekord')}</span><b data-tr="best">0</b></div>
        </div>
      </div>
      <p class="tr-hint" data-tr="hint"></p>
      <div class="tr-call" data-tr="call" role="status" aria-live="polite"></div>
      <div class="tr-count" data-tr="count" aria-hidden="true"></div>
      <div class="tr-results" data-tr="results" role="dialog" aria-modal="true" aria-labelledby="tr-res-title" hidden>
        <div class="tr-card">
          <span class="tr-card-tab" data-tr="res-drill"></span>
          <h2 class="tr-card-title" id="tr-res-title" data-tr="res-title"></h2>
          <div class="tr-card-points"><b data-tr="res-points">0</b><span>${t('punktów')}</span></div>
          <p class="tr-card-best" data-tr="res-best"></p>
          <dl class="tr-card-stats" data-tr="res-stats"></dl>
          <div class="tr-card-actions">
            <button type="button" class="modal-btn modal-btn-primary" data-tr-act="again">${icon('rematch')}<span>${t('Jeszcze raz')}</span><span class="tr-keys" data-tr="key-again"></span></button>
            <button type="button" class="modal-btn" data-tr-act="next">${icon('shuffle')}<span>${t('Następne ćwiczenie')}</span><span class="tr-keys" data-tr="key-next"></span></button>
            <button type="button" class="modal-btn" data-tr-act="menu">${icon('back')}<span>${t('Menu')}</span><span class="tr-keys" data-tr="key-menu"></span></button>
          </div>
        </div>
      </div>`;
    parent.appendChild(this.root);
    this.els = {};
    this.root.querySelectorAll('[data-tr]').forEach((n) => (this.els[n.dataset.tr] = n));
    this.tabs = [...this.root.querySelectorAll('[data-tr-drill]')];
    this._last = {};
    this._callTimer = 0;
    this._focus = 0;

    this._onClick = (e) => {
      const tab = e.target.closest('[data-tr-drill]');
      if (tab) {
        e.preventDefault();
        tab.blur();
        this.onDrill?.(tab.dataset.trDrill);
        return;
      }
      const act = e.target.closest('[data-tr-act]')?.dataset.trAct;
      if (act) {
        e.preventDefault();
        this._act(act);
      }
    };
    this.root.addEventListener('click', this._onClick);
    this._onKey = (e) => this._key(e);
    window.addEventListener('keydown', this._onKey, true);
  }

  get visible() {
    return !this.root.hidden;
  }

  get resultsOpen() {
    return this.visible && !this.els.results.hidden;
  }

  _act(act) {
    if (act === 'again') this.onAgain?.();
    else if (act === 'menu') this.onMenu?.();
    else if (act === 'next') this.onDrill?.(this._nextDrill(1));
  }

  _nextDrill(step) {
    const i = DRILLS.indexOf(this._drill);
    return DRILLS[(i + step + DRILLS.length) % DRILLS.length];
  }

  _key(e) {
    if (!this.visible || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.body.classList.contains('match-paused') && !this.resultsOpen) return; // the pause menu has the keys
    const code = e.code || '';
    // (5 = the fifth drill, unless the player made it a match key: WŁASNE KLAWISZE)
    const digit = /^(Digit|Numpad)([1-5])$/.exec(code);
    if (digit && !e.repeat && !Object.values(KB_SETS).some((set) => set.has(code))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.onDrill?.(DRILLS[Number(digit[2]) - 1]);
      return;
    }
    if (!this.resultsOpen) return;
    let act = null;
    if (code === 'Enter' || code === 'NumpadEnter') act = 'again'; // (Space: the focused button's own click)
    else if (code === 'Escape' || code === 'Backspace') act = 'menu';
    else if (code === 'KeyN' || code === 'ArrowRight') act = 'next';
    else if (code === 'ArrowLeft') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.onDrill?.(this._nextDrill(-1));
      return;
    }
    if (!act) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this._act(act);
  }

  /** The pad on the end card (main.js handleUiNav): A again, X / → next drill, ← previous, B menu. */
  handleNav(nav) {
    if (!this.resultsOpen) return false;
    if (nav.confirm || nav.start) this._act('again');
    else if (nav.cancel) this._act('menu');
    else if (nav.altX || nav.altY || nav.rb || nav.dx > 0) this._act('next');
    else if (nav.lb || nav.dx < 0) this.onDrill?.(this._nextDrill(-1));
    return true;
  }

  /** A session starts (or a drill is switched): the tabs, the hint, the board reset. */
  showSession(view) {
    this.root.hidden = false;
    this.root.classList.remove('is-done');
    document.body.classList.add('training-on');
    this.els.results.hidden = true;
    this._drill = view.drill;
    for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.trDrill === view.drill));
    this.els.hint.textContent = DRILL_INFO[view.drill]?.hint || '';
    this.els.hint.classList.remove('is-faded');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => this.els.hint.classList.add('is-faded'), 6500);
    this._last = {};
    this.els.call.className = 'tr-call';
    this.update(view);
  }

  countdown(sec) {
    const el = this.els.count;
    el.classList.remove('is-on');
    void el.offsetWidth;
    el.style.setProperty('--dur', `${sec}s`);
    el.innerHTML = `<span>3</span><span>2</span><span>1</span><span class="is-go">${t('Start!')}</span>`;
    el.classList.add('is-on');
  }

  update(view) {
    if (!this.visible) return;
    const set = (key, text) => {
      if (this._last[key] === text) return;
      this._last[key] = text;
      this.els[key].textContent = text;
    };
    set('time', fmtTime(view.timeLeft));
    set('points', String(view.points));
    set('streak', fmtMult(view.mult));
    set('best', String(Math.max(view.best, view.points)));
    const low = view.state === 'running' && view.timeLeft <= 10 && view.timeLeft > 0;
    if (this._last.low !== low) {
      this._last.low = low;
      this.els.time.parentElement.classList.toggle('is-low', low);
    }
    const hot = view.streak >= 2;
    if (this._last.hot !== hot) {
      this._last.hot = hot;
      this.els.streak.parentElement.classList.toggle('is-hot', hot);
    }
  }

  /** The call after a go: { kind, points, mult, golden, streak, next (m), bomb }. */
  call({ kind, points = 0, golden = false, streak = 0, next = 0, bomb = false }) {
    const el = this.els.call;
    const word = CALLS[kind]?.() || '';
    const good = GOOD_CALLS.has(kind);
    let extra = '';
    if (golden) extra += `<span class="tr-call-tag is-gold">${t('Złoty wolej ×1,5')}</span>`;
    if (kind === 'king') extra += `<span class="tr-call-tag is-gold">${t('Cała poprzeczka +{n}', { n: TRAINING_TUNING.BAR_ALL_BONUS })}</span>`;
    if (good && kind !== 'feint' && streak >= 2) extra += `<span class="tr-call-tag">${t('Seria {n}', { n: streak })}</span>`;
    // Król Poprzeczki: where the next go is from
    if (bomb) extra += `<span class="tr-call-tag is-gold">${t('Teraz bomba z połowy!')}</span>`;
    else if (next && (kind === 'bar' || kind === 'king')) extra += `<span class="tr-call-tag">${t('Teraz {n} m', { n: next })}</span>`;
    el.innerHTML = `${good && points ? `<b class="tr-call-pts">+${points}</b>` : ''}<span class="tr-call-word">${escapeHtml(word)}</span>${extra}`;
    el.className = `tr-call is-${good ? 'good' : 'bad'} is-${kind}`;
    void el.offsetWidth;
    el.classList.add('is-on');
    clearTimeout(this._callTimer);
    this._callTimer = setTimeout(() => el.classList.remove('is-on'), good ? 1500 : 1100);
  }

  /** The 60 s are up: { drill, points, record, prevBest, goals, shots, targetsHit, bestStreak, feints, goldens }. */
  showResults(res) {
    const isPS = false;
    this.els['res-drill'].textContent = DRILL_INFO[res.drill]?.label || '';
    this.els['res-title'].textContent = res.record ? t('Nowy rekord!') : t('Koniec czasu');
    this.els['res-points'].textContent = String(res.points);
    this.els['res-best'].textContent = res.record
      ? res.prevBest
        ? t('Poprzedni rekord: {n}', { n: res.prevBest })
        : t('Pierwszy wynik w tym ćwiczeniu')
      : t('Rekord: {n}', { n: res.best });
    this.els['res-best'].classList.toggle('is-record', Boolean(res.record));
    const rows =
      res.drill === 'crossbar'
        ? [
            [t('Poprzeczki / strzały'), `${res.bars} / ${res.shots}`],
            [t('Najdalej'), res.maxDist ? `${res.maxDist} m` : '–'],
            [t('Najdłuższa seria'), String(res.bestStreak)],
          ]
        : [
            [t('Gole / strzały'), `${res.goals} / ${res.shots}`],
            [t('Trafione klocki'), String(res.targetsHit)],
            [t('Najdłuższa seria'), String(res.bestStreak)],
          ];
    if (res.drill === 'crossbar' && res.kings) rows.push([t('Cała poprzeczka'), String(res.kings)]);
    if (res.drill === 'feint') rows.push([t('Udane zwody'), String(res.feints)]);
    if (res.drill === 'volley') rows.push([t('Złote woleje'), String(res.goldens)]);
    if (res.drill === 'slalom') {
      rows.splice(1, 1, [t('Czyste bramki'), String(res.gates)]);
      rows.push([t('Minięte manekiny'), String(res.dummies)], [t('Potrącone pachołki'), String(res.cones)]);
    }
    this.els['res-stats'].innerHTML = rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');
    const pad = document.body.classList.contains('has-pad') || Boolean(navigator.getGamepads?.()?.some?.((g) => g));
    this.els['key-again'].innerHTML = pad ? padGlyph('a', isPS) : keyCap('Enter');
    this.els['key-next'].innerHTML = pad ? padGlyph('x', isPS) : keyCap('N');
    this.els['key-menu'].innerHTML = pad ? padGlyph('b', isPS) : keyCap('Esc');
    this.els.results.hidden = false;
    this.root.classList.add('is-done');
    requestAnimationFrame(() => this.root.querySelector('[data-tr-act="again"]')?.focus({ preventScroll: true }));
  }

  hide() {
    this.root.hidden = true;
    this.root.classList.remove('is-done');
    this.els.results.hidden = true;
    document.body.classList.remove('training-on');
    clearTimeout(this._callTimer);
    clearTimeout(this._hintTimer);
  }

  dispose() {
    this.hide();
    window.removeEventListener('keydown', this._onKey, true);
    this.root.removeEventListener('click', this._onClick);
    this.root.remove();
  }
}
