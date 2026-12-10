// POWROTY NA REYMONTA (game/comebackMode.js): the overlay of the mode — the scenario picker (two cards:
// the rival's crest, the date, the minute, 1:1, what happens and the hero, a tick once it is won), the
// scenario card before the free kick (any key / tap / pad button skips it), a small chip while the action
// runs and the result card: UDAŁO SIĘ 2:1 with the scorer, or NIE UDAŁO SIĘ 1:1 with why, and its buttons —
// again (Enter / A), the other scenario (N / → / X) and the main menu (Esc / B).
// Keys are taken in the capture phase while a card is up (as trainingHud.js), so the match's own keys
// never see them; the pad comes in through handleNav (main.js handleUiNav).
import './comeback.css';
import { escapeHtml, keyCap, padGlyph, actionPadGlyph, icon, WISLA_CREST_URL } from './playerHelpers.js';
import { t } from '../i18n.js';
import { COMEBACK_SCENARIOS, getComebackScenario, otherComebackScenario } from '../game/comebackMode.js';
import { getClub } from '../fortress/clubs.js';

/** The texts of a scenario (this client's language). */
export function comebackInfo(id) {
  const sc = getComebackScenario(id) || COMEBACK_SCENARIOS[0];
  const club = getClub(sc.clubId);
  const base = {
    sc,
    club,
    clubName: club?.name || '',
    minute: `${sc.minute}'`,
  };
  if (sc.id === 'rakow') {
    return {
      ...base,
      side: t('Rzut wolny przy dalszej linii bocznej'),
      desc: t('Ertlthaler dośrodkowuje na Urygę, Uryga zgrywa głową na 11. metr, a tam czeka Kacper Duda.'),
      heroName: 'Kacper Duda',
      heroRole: t('dobitka z 11 metrów'),
    };
  }
  return {
    ...base,
    side: t('Rzut wolny przy bliższej linii bocznej'),
    desc: t('Ertlthaler dośrodkowuje w pole karne, a Alan Uryga idzie do główki.'),
    heroName: 'Alan Uryga',
    heroRole: t('główka w polu karnym'),
  };
}

const REASONS = {
  out: () => t('Piłka wyszła poza boisko i sędzia zakończył mecz.'),
  cleared: () => t('Rywale wybili piłkę spod bramki.'),
  keeper: () => t('Bramkarz złapał piłkę.'),
  lost: () => t('Rywale przejęli piłkę.'),
  foul: () => t('Faul w ataku: koniec akcji.'),
  time: () => t('Akcja wygasła i sędzia odgwizdał koniec.'),
  conceded: () => t('Rywale strzelili gola w ostatniej akcji.'),
};

const crestImg = (url, cls = '') => (url ? `<img class="cb-crest ${cls}" src="${url}" alt="" decoding="async" />` : '');

const hasPad = () => document.body.classList.contains('has-pad') || Boolean(navigator.getGamepads?.()?.some?.((g) => g));
const isTouch = () => document.body.classList.contains('is-touch') || Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

export class ComebackHud {
  /**
   * @param {HTMLElement} parent
   * @param {{ onPick(id: string): void, onBack(): void, onAgain(): void, onOther(): void, onMenu(): void, onSkipIntro(): void }} callbacks
   */
  constructor(parent, { onPick = null, onBack = null, onAgain = null, onOther = null, onMenu = null, onSkipIntro = null } = {}) {
    this.onPick = onPick;
    this.onBack = onBack;
    this.onAgain = onAgain;
    this.onOther = onOther;
    this.onMenu = onMenu;
    this.onSkipIntro = onSkipIntro;
    this.isPlayStation = false;
    this._pickFocus = 0;
    this._scenario = COMEBACK_SCENARIOS[0].id;

    this.root = document.createElement('div');
    this.root.className = 'cb-layer';
    this.root.hidden = true;
    this.root.innerHTML = `
      <section class="cb-pick" data-cb="pick" role="dialog" aria-modal="true" aria-labelledby="cb-pick-title" hidden>
        <div class="cb-pick-bg" aria-hidden="true"></div>
        <div class="cb-pick-inner">
          <header class="cb-pick-head">
            <button type="button" class="cb-back" data-cb-act="back" aria-label="${t('Wróć do menu')}">${icon('back')}<span>${t('Menu')}</span><span class="cb-keys" data-cb="key-back"></span></button>
            <p class="cb-kicker">${t('Wyzwanie solo')}</p>
            <h1 class="cb-pick-title" id="cb-pick-title">${t('POWROTY NA REYMONTA')}</h1>
            <p class="cb-pick-lead">${t('Doliczony czas, 1:1 i jeden rzut wolny. Strzel gola w tej jednej akcji, a Wisła wygra 2:1.')}</p>
          </header>
          <div class="cb-cards" data-cb="cards" role="list"></div>
          <p class="cb-pick-foot" data-cb="pick-foot"></p>
        </div>
      </section>
      <div class="cb-intro" data-cb="intro" role="dialog" aria-modal="true" aria-labelledby="cb-intro-title" hidden>
        <div class="cb-intro-card">
          <p class="cb-intro-kicker"><span>${t('POWROTY NA REYMONTA')}</span><span data-cb="intro-date"></span></p>
          <div class="cb-intro-score">
            <span class="cb-intro-team">${crestImg(WISLA_CREST_URL, 'is-wisla')}<b>Wisła</b></span>
            <span class="cb-intro-mid"><b class="cb-intro-res">1:1</b><span class="cb-minute" data-cb="intro-minute"></span></span>
            <span class="cb-intro-team is-away"><span data-cb="intro-crest"></span><b data-cb="intro-club"></b></span>
          </div>
          <h2 class="cb-intro-title" id="cb-intro-title">${t('Jeden rzut wolny, jedna akcja')}</h2>
          <p class="cb-intro-desc" data-cb="intro-desc"></p>
          <p class="cb-intro-how" data-cb="intro-how"></p>
          <p class="cb-intro-skip" data-cb="intro-skip"></p>
          <i class="cb-intro-bar" data-cb="intro-bar" aria-hidden="true"></i>
        </div>
      </div>
      <div class="cb-chip" data-cb="chip" aria-hidden="true" hidden>
        <span class="cb-chip-tag">${t('Ostatnia akcja')}</span><span data-cb="chip-text"></span>
      </div>
      <div class="cb-results" data-cb="results" role="dialog" aria-modal="true" aria-labelledby="cb-res-title" hidden>
        <div class="cb-card-res">
          <span class="cb-res-tab" data-cb="res-tab"></span>
          <h2 class="cb-res-title" id="cb-res-title" data-cb="res-title"></h2>
          <div class="cb-res-score">
            <span class="cb-res-team">${crestImg(WISLA_CREST_URL, 'is-wisla')}<b>Wisła</b></span>
            <b class="cb-res-num" data-cb="res-score">1:1</b>
            <span class="cb-res-team is-away"><span data-cb="res-crest"></span><b data-cb="res-club"></b></span>
          </div>
          <p class="cb-res-line" data-cb="res-line"></p>
          <p class="cb-res-hero" data-cb="res-hero" hidden></p>
          <p class="cb-res-progress" data-cb="res-progress"></p>
          <div class="cb-res-actions">
            <button type="button" class="modal-btn modal-btn-primary" data-cb-act="again">${icon('rematch')}<span>${t('Spróbuj jeszcze raz')}</span><span class="cb-keys" data-cb="key-again"></span></button>
            <button type="button" class="modal-btn" data-cb-act="other">${icon('shuffle')}<span data-cb="other-label"></span><span class="cb-keys" data-cb="key-other"></span></button>
            <button type="button" class="modal-btn" data-cb-act="menu">${icon('back')}<span>${t('Menu główne')}</span><span class="cb-keys" data-cb="key-menu"></span></button>
          </div>
        </div>
      </div>`;
    parent.appendChild(this.root);
    this.els = {};
    this.root.querySelectorAll('[data-cb]').forEach((n) => (this.els[n.dataset.cb] = n));

    this._onClick = (e) => {
      const card = e.target.closest('[data-cb-pick]');
      if (card) {
        e.preventDefault();
        this.onPick?.(card.dataset.cbPick);
        return;
      }
      const act = e.target.closest('[data-cb-act]')?.dataset.cbAct;
      if (act) {
        e.preventDefault();
        this._act(act);
        return;
      }
      if (this.introOpen) {
        e.preventDefault();
        this.onSkipIntro?.();
      }
    };
    this.root.addEventListener('click', this._onClick);
    this._onKey = (e) => this._key(e);
    window.addEventListener('keydown', this._onKey, true);
  }

  get visible() {
    return !this.root.hidden;
  }

  get pickerOpen() {
    return this.visible && !this.els.pick.hidden;
  }

  get introOpen() {
    return this.visible && !this.els.intro.hidden;
  }

  get resultsOpen() {
    return this.visible && !this.els.results.hidden;
  }

  setPadInfo(info) {
    this.isPlayStation = Boolean(info?.isPlayStation);
  }

  _act(act) {
    if (act === 'again') this.onAgain?.();
    else if (act === 'other') this.onOther?.();
    else if (act === 'menu') this.onMenu?.();
    else if (act === 'back') this.onBack?.();
  }

  _key(e) {
    if (!this.visible || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code || '';
    const take = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (this.pickerOpen) {
      if (e.target?.closest?.('input, textarea')) return;
      if (code === 'ArrowLeft' || code === 'ArrowUp' || code === 'KeyA' || code === 'KeyW') {
        take();
        this._movePick(-1);
      } else if (code === 'ArrowRight' || code === 'ArrowDown' || code === 'KeyD' || code === 'KeyS') {
        take();
        this._movePick(1);
      } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
        take();
        if (!e.repeat) this.onPick?.(COMEBACK_SCENARIOS[this._pickFocus].id);
      } else if (code === 'Escape' || code === 'Backspace') {
        take();
        if (!e.repeat) this.onBack?.();
      } else {
        const digit = /^(Digit|Numpad)([1-9])$/.exec(code);
        const sc = digit ? COMEBACK_SCENARIOS[Number(digit[2]) - 1] : null;
        if (sc) {
          take();
          if (!e.repeat) this.onPick?.(sc.id);
        }
      }
      return;
    }
    if (this.introOpen) {
      // any key: the free kick is ours (Esc too: the pause menu can wait a second)
      if (/^(Shift|Control|Alt|Meta|CapsLock|Tab)/.test(code) || e.key === 'Shift') return;
      take();
      if (!e.repeat) this.onSkipIntro?.();
      return;
    }
    if (!this.resultsOpen) return;
    let act = null;
    if (code === 'Enter' || code === 'NumpadEnter') act = 'again'; // (Space: the focused button's own click)
    else if (code === 'Escape' || code === 'Backspace') act = 'menu';
    else if (code === 'KeyN' || code === 'ArrowRight' || code === 'ArrowLeft') act = 'other';
    if (!act) return;
    take();
    if (!e.repeat) this._act(act);
  }

  /** The pad (main.js handleUiNav): picker, scenario card, result card. Returns true when it took it. */
  handleNav(nav) {
    if (!nav) return false;
    if (this.pickerOpen) {
      if (nav.cancel) this.onBack?.();
      else if (nav.confirm || nav.start) this.onPick?.(COMEBACK_SCENARIOS[this._pickFocus].id);
      else if (nav.dx || nav.dy) this._movePick(Math.sign(nav.dx || nav.dy));
      return true;
    }
    if (this.introOpen) {
      if (nav.confirm || nav.cancel || nav.start || nav.altX || nav.altY) this.onSkipIntro?.();
      return true;
    }
    if (!this.resultsOpen) return false;
    if (nav.confirm || nav.start) this._act('again');
    else if (nav.cancel) this._act('menu');
    else if (nav.altX || nav.altY || nav.rb || nav.lb || nav.dx) this._act('other');
    return true;
  }

  // ---- the picker ------------------------------------------------------------------------------
  _movePick(step) {
    const n = COMEBACK_SCENARIOS.length;
    this._pickFocus = (this._pickFocus + step + n) % n;
    this._syncPick();
  }

  _syncPick() {
    const cards = [...this.els.cards.querySelectorAll('[data-cb-pick]')];
    cards.forEach((c, i) => {
      const on = i === this._pickFocus;
      c.classList.toggle('is-focused', on);
      if (on && document.activeElement !== c && this.pickerOpen) c.focus({ preventScroll: true });
    });
  }

  /** The scenario picker (the start menu's POWROTY NA REYMONTA tile). progress: comebackMode.readComebackProgress(). */
  showPicker(progress = {}, focusId = null) {
    this.root.hidden = false;
    this.els.intro.hidden = true;
    this.els.results.hidden = true;
    this.els.chip.hidden = true;
    this.root.classList.remove('is-playing');
    document.body.classList.remove('comeback-on');
    const idx = COMEBACK_SCENARIOS.findIndex((s) => s.id === focusId);
    if (idx >= 0) this._pickFocus = idx;
    this.els.cards.innerHTML = COMEBACK_SCENARIOS.map((s, i) => {
      const info = comebackInfo(s.id);
      const p = progress[s.id] || {};
      const done = Boolean(p.done);
      const status = done
        ? `<span class="cb-done">${icon('check')}<span>${p.hero ? t('Wygrany, z golem bohatera') : t('Wygrany')}</span></span>`
        : p.tries
          ? `<span class="cb-tries">${t('Próby: {n}', { n: p.tries })}</span>`
          : `<span class="cb-tries is-new">${t('Nowe wyzwanie')}</span>`;
      return `
        <button type="button" class="cb-card${done ? ' is-done' : ''}" data-cb-pick="${s.id}" role="listitem" style="--club:${info.club?.ui?.color || '#2a4fb0'}">
          <span class="cb-card-key" aria-hidden="true">${i + 1}</span>
          <span class="cb-card-top">
            <span class="cb-card-crests">${crestImg(WISLA_CREST_URL, 'is-wisla')}<b class="cb-card-score">1:1</b>${crestImg(info.club?.crestUrl, 'is-away')}</span>
            <span class="cb-minute">${escapeHtml(info.minute)}</span>
          </span>
          <span class="cb-card-vs">Wisła – ${escapeHtml(info.clubName)}</span>
          <span class="cb-card-date">${escapeHtml(s.dateLabel)} · ${t('Reymonta, noc')}</span>
          <span class="cb-card-side">${escapeHtml(info.side)}</span>
          <span class="cb-card-desc">${escapeHtml(info.desc)}</span>
          <span class="cb-card-foot">
            <span class="cb-hero">${icon('trophy')}<span>${t('Bohater: {name}', { name: info.heroName })} · ${escapeHtml(info.heroRole)}</span></span>
            ${status}
          </span>
        </button>`;
    }).join('');
    const pad = hasPad();
    const ps = this.isPlayStation;
    this.els['key-back'].innerHTML = pad ? padGlyph('b', ps) : keyCap('Esc');
    this.els['pick-foot'].innerHTML = isTouch() && !pad
      ? escapeHtml(t('Dotknij karty, żeby zagrać'))
      : pad
        ? `${padGlyph('dpad', ps)} ${escapeHtml(t('wybór'))} · ${padGlyph('a', ps)} ${escapeHtml(t('graj'))} · ${padGlyph('b', ps)} ${escapeHtml(t('wróć'))}`
        : `${keyCap('←')}${keyCap('→')} ${escapeHtml(t('wybór'))} · ${keyCap('Enter')} ${escapeHtml(t('graj'))} · ${keyCap('Esc')} ${escapeHtml(t('wróć'))}`;
    this.els.pick.hidden = false;
    requestAnimationFrame(() => this._syncPick());
  }

  hidePicker() {
    this.els.pick.hidden = true;
  }

  // ---- the scenario card -----------------------------------------------------------------------
  /** comebackMode.js start(): the card before the free kick (sec: how long it stays up on its own). */
  showIntro(sc, { retry = false, sec = 3 } = {}) {
    const info = comebackInfo(sc?.id);
    this._scenario = info.sc.id;
    this.root.hidden = false;
    this.els.pick.hidden = true;
    this.els.results.hidden = true;
    this.root.classList.add('is-playing');
    document.body.classList.add('comeback-on');
    this.els['intro-date'].textContent = `${info.sc.dateLabel} · ${t('Reymonta, noc')}`;
    this.els['intro-minute'].textContent = info.minute;
    this.els['intro-crest'].innerHTML = crestImg(info.club?.crestUrl, 'is-away');
    this.els['intro-club'].textContent = info.club?.short || info.clubName;
    this.els['intro-desc'].textContent = `${info.side}. ${info.desc}`;
    const pad = hasPad();
    const ps = this.isPlayStation;
    let how;
    if (pad) {
      how = t('{lob} dośrodkowanie lobem, a gdy piłka leci do Urygi: {head} w dobrym momencie', {
        lob: actionPadGlyph('b', ps),
        head: actionPadGlyph('x', ps),
      });
    } else if (isTouch()) {
      how = escapeHtml(t('LOB: dośrodkowanie, a gdy piłka leci do Urygi: GŁÓWKA w dobrym momencie'));
    } else {
      how = t('{lob} dośrodkowanie lobem, a gdy piłka leci do Urygi: {head} w dobrym momencie', { lob: keyCap('A'), head: keyCap('D') });
    }
    if (info.sc.knockDownTo) how += ` <span class="cb-how-more">${escapeHtml(t('Duda uderza z pierwszej piłki (strzał = dobitka)'))}</span>`;
    this.els['intro-how'].innerHTML = how;
    this.els['intro-skip'].textContent = pad
      ? t('Dowolny przycisk: zaczynamy')
      : isTouch()
        ? t('Dotknij ekranu: zaczynamy')
        : t('Dowolny klawisz: zaczynamy');
    this.els.intro.classList.toggle('is-retry', Boolean(retry));
    this.els['intro-bar'].style.setProperty('--dur', `${Math.max(0.3, sec)}s`);
    this.els.intro.hidden = false;
    // the bar restarts with the card
    this.els['intro-bar'].classList.remove('is-on');
    void this.els['intro-bar'].offsetWidth;
    this.els['intro-bar'].classList.add('is-on');
    this.els['chip-text'].textContent = `${info.minute} · Wisła 1:1 ${info.club?.short || ''}`;
    this.els.chip.hidden = true;
  }

  /** The card is gone: the free kick is live. */
  showPlay() {
    this.els.intro.hidden = true;
    this.els.chip.hidden = false;
  }

  // ---- the result ------------------------------------------------------------------------------
  /** comebackMode.js onResult: { scenario, success, reason, score, scorer, heroGoal, hero, firstWin, progress }. */
  showResult(res) {
    if (!res) return;
    const info = comebackInfo(res.scenario);
    const other = comebackInfo(otherComebackScenario(res.scenario).id);
    this._scenario = info.sc.id;
    this.root.hidden = false;
    this.els.intro.hidden = true;
    this.els.chip.hidden = true;
    const ok = Boolean(res.success);
    this.els.results.classList.toggle('is-win', ok);
    this.els.results.classList.toggle('is-fail', !ok);
    this.els['res-tab'].textContent = `${info.minute} · ${info.sc.dateLabel}`;
    this.els['res-title'].textContent = ok ? t('UDAŁO SIĘ!') : t('NIE UDAŁO SIĘ');
    this.els['res-score'].textContent = `${res.score?.red ?? 1}:${res.score?.blue ?? 1}`;
    this.els['res-crest'].innerHTML = crestImg(info.club?.crestUrl, 'is-away');
    this.els['res-club'].textContent = info.club?.short || info.clubName;
    if (ok) {
      const s = res.scorer || {};
      const name = s.own ? t('samobój rywala') : s.name || s.surname || '';
      this.els['res-line'].textContent = t('Gol na 2:1: {name} ({minute})', { name, minute: info.minute });
    } else {
      this.els['res-line'].textContent = REASONS[res.reason]?.() || REASONS.time();
    }
    this.els['res-hero'].hidden = !res.heroGoal;
    this.els['res-hero'].innerHTML = res.heroGoal ? `${icon('trophy')}<span>${escapeHtml(t('Bohater tego powrotu: {name}!', { name: info.heroName }))}</span>` : '';
    const wins = Object.values(res.progress || {}).filter((p) => p?.done).length;
    let prog = t('Wygrane powroty: {n}/{total}', { n: wins, total: Object.keys(res.progress || {}).length || 2 });
    if (ok && res.firstWin) prog = `${t('Pierwsza wygrana w tym wyzwaniu!')} · ${prog}`;
    this.els['res-progress'].textContent = prog;
    this.els['other-label'].textContent = t('Drugi powrót: {club}', { club: other.club?.short || other.clubName });
    const pad = hasPad();
    const ps = this.isPlayStation;
    this.els['key-again'].innerHTML = pad ? padGlyph('a', ps) : keyCap('Enter');
    this.els['key-other'].innerHTML = pad ? padGlyph('x', ps) : keyCap('N');
    this.els['key-menu'].innerHTML = pad ? padGlyph('b', ps) : keyCap('Esc');
    this.els.results.hidden = false;
    requestAnimationFrame(() => this.root.querySelector('[data-cb-act="again"]')?.focus({ preventScroll: true }));
  }

  /** Back to play (a restart): the result card and the chip go. */
  clearResult() {
    this.els.results.hidden = true;
  }

  hide() {
    this.root.hidden = true;
    this.els.pick.hidden = true;
    this.els.intro.hidden = true;
    this.els.results.hidden = true;
    this.els.chip.hidden = true;
    this.root.classList.remove('is-playing');
    document.body.classList.remove('comeback-on');
  }

  dispose() {
    this.hide();
    window.removeEventListener('keydown', this._onKey, true);
    this.root.removeEventListener('click', this._onClick);
    this.root.remove();
  }
}
