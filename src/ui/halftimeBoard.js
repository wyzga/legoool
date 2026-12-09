// ZMIANY W PRZERWIE: the line-up board between the halves (the engine waits on it: game/halftimeSubs.js).
// Each human team has a panel: its six on the pitch (slot order, the keeper first) next to the bench
// (everyone from the roster who is on neither pitch). No limit: pick a man on the pitch, then one on the
// bench (or the other way round) and they swap; two men on the pitch trade places. A man sent off is
// locked. GOTOWE closes a team's panel; the 2nd half starts once every human team is ready.
// Input: the mouse / touch anywhere; the keyboard for the player against the computer; every pad and phone
// (game/virtualPads.js) on its own team's panel (MECZ WE DWÓCH / WE CZWORO: the devices of WYBÓR STRON),
// read here in a frame loop of its own while the board is open (main.js keeps the HUD quiet meanwhile).
import './halftimeBoard.css';
import { listGamepads } from '../game/virtualPads.js';
import { detectPlayStation } from '../game/controls.js';
import {
  SLOT_ROLES,
  escapeHtml,
  icon,
  keyCap,
  arrowKeys,
  padGlyph,
  getPositionMeta,
  getOverallRating,
  getShirtNumber,
  getSurname,
  getPlayerPortraitUrl,
  getTeamPortraitUrl,
  isGoalkeeperPlayer,
} from './playerHelpers.js';
import { TRAITS, traitOf } from '../game/traits.js';
import { t } from '../i18n.js';

const STICK_ON = 0.6;
const STICK_OFF = 0.35;
const REPEAT_DELAY = 0.38; // s held before a direction repeats
const REPEAT_EVERY = 0.11;

// bench filter chips (LB / RB on a pad)
const FILTERS = [
  { key: 'all', label: t('Wszyscy') },
  { key: 'Bramkarze', label: t('BR') },
  { key: 'Obrońcy', label: t('OBR') },
  { key: 'Pomocnicy', label: t('POM') },
  { key: 'Napastnicy', label: t('NAP') },
];
const POS_ORDER = { Bramkarze: 0, Obrońcy: 1, Pomocnicy: 2, Napastnicy: 3 };

const UP_ARROW = '<svg viewBox="0 0 12 12" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10V2M2.75 5.25L6 2l3.25 3.25"/></svg>';

function pressed(btn) {
  return Boolean(btn && (btn.pressed || (typeof btn.value === 'number' && btn.value > 0.5)));
}

export class HalftimeBoard {
  constructor({ onDone = null } = {}) {
    this.onDone = onDone;
    this.el = null;
    this.open = false;
    this._raf = 0;
    this._last = 0;
    this._prev = new Map(); // pad index -> last frame's buttons
    this._held = new Map(); // pad index -> { dir, t } direction held (auto-repeat)
    this._sig = '';
    this._onKey = this._handleKey.bind(this);
    this._onClick = this._handleClick.bind(this);
    this._onImgError = (e) => {
      const img = e.target;
      if (img?.tagName === 'IMG' && img.dataset.fallback && img.src !== img.dataset.fallback) {
        img.dataset.orig = img.getAttribute('src'); // (_patch still knows it as this portrait)
        img.src = img.dataset.fallback;
        img.removeAttribute('data-fallback');
      }
    };
  }

  get isOpen() {
    return this.open;
  }

  /**
   * teams: [{ team: 'red' | 'blue', name, devices: [pad index] | null (any pad), keyboard }] the human
   *   teams, in panel order
   * lineups: { red: [data x6], blue: [data x6] } now on the pitch (slot order)
   * locked: { red: [bool x6], blue: [...] } sent off (stays, cannot be moved)
   * pool: every man who may come on (the roster); the men on either pitch are left out of the bench
   * names: { red, blue } for the score line; score: { red, blue }
   * info(team, slot): { rating, goals, yellow } for a man's card (the first half so far), optional
   */
  show({ teams = [], lineups, locked = {}, pool = [], names = {}, score = { red: 0, blue: 0 }, info = null, gkManifest = null } = {}) {
    if (this.open || !teams.length) return;
    this.open = true;
    this.gkManifest = gkManifest;
    this.names = names;
    this.score = score;
    this.info = info;
    this.pool = pool.filter(Boolean);
    this.lineups = { red: (lineups?.red || []).slice(), blue: (lineups?.blue || []).slice() };
    this.start = { red: this.lineups.red.slice(), blue: this.lineups.blue.slice() };
    this.locked = { red: locked.red || [], blue: locked.blue || [] };
    this.panels = teams.map((p) => ({
      team: p.team,
      name: p.name || '',
      devices: Array.isArray(p.devices) ? p.devices : null,
      keyboard: Boolean(p.keyboard),
      cursor: { zone: 'six', i: this._firstFree(p.team) },
      pick: null, // { zone: 'six' | 'bench', i } (bench: the man, by reference)
      filter: 'all',
      ready: false,
      flash: 0,
    }));
    this.solo = this.panels.length === 1;

    this.el = document.createElement('div');
    this.el.className = `htb-backdrop${this.solo ? ' is-solo' : ' is-duo'}`;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-labelledby', 'htb-title');
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('error', this._onImgError, true);
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this._onKey, true);
    // a button held through the whistle is not a fresh press here
    this._prev.clear();
    this._held.clear();
    for (const p of listGamepads()) this._prev.set(p.index, this._read(p, null));
    this._sig = '';
    this._last = performance.now();
    this._render();
    this._frame();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    cancelAnimationFrame(this._raf);
    window.removeEventListener('keydown', this._onKey, true);
    this.el?.remove();
    this.el = null;
  }

  dispose() {
    this.hide();
  }

  // ------------------------------------------------------------------------------------------------
  // Model
  // ------------------------------------------------------------------------------------------------
  _firstFree(team) {
    const lock = this.locked[team] || [];
    const i = [0, 1, 2, 3, 4, 5].find((k) => !lock[k]);
    return i ?? 0;
  }

  _onPitch() {
    return new Set([...this.lineups.red, ...this.lineups.blue].filter(Boolean));
  }

  /** The bench of a panel: the pool minus both pitches, by position then rating, filtered. */
  _bench(panel) {
    const on = this._onPitch();
    return this.pool
      .filter((p) => !on.has(p) && (panel.filter === 'all' || p.pos === panel.filter))
      .sort((a, b) => (POS_ORDER[a.pos] ?? 9) - (POS_ORDER[b.pos] ?? 9) || getOverallRating(b) - getOverallRating(a));
  }

  _panelOf(team) {
    return this.panels.find((p) => p.team === team) || null;
  }

  /** A, Enter or a click on (zone, i) of a panel. */
  _activate(panel, zone, i) {
    panel.cursor = { zone, i };
    if (zone === 'go') {
      this._setReady(panel, !panel.ready);
      return;
    }
    if (zone === 'filter') {
      panel.filter = FILTERS[i]?.key || 'all';
      this._fixCursor(panel);
      return;
    }
    const lineup = this.lineups[panel.team];
    const lock = this.locked[panel.team];
    const bench = this._bench(panel);
    if (zone === 'six' && lock[i]) {
      this._nudge(panel);
      return;
    }
    panel.ready = false;
    const pick = panel.pick;
    if (!pick) {
      panel.pick = zone === 'six' ? { zone, i } : { zone, man: bench[i] };
      return;
    }
    if (pick.zone === 'six' && zone === 'six') {
      if (pick.i !== i) [lineup[pick.i], lineup[i]] = [lineup[i], lineup[pick.i]];
      panel.pick = null;
      return;
    }
    if (pick.zone === 'six' && zone === 'bench') {
      if (bench[i]) lineup[pick.i] = bench[i];
      panel.pick = null;
      this._fixCursor(panel);
      panel.cursor = { zone: 'six', i: pick.i };
      return;
    }
    if (pick.zone === 'bench' && zone === 'six') {
      if (pick.man && !this._onPitch().has(pick.man)) lineup[i] = pick.man;
      panel.pick = null;
      return;
    }
    // bench, then bench: the second one is the pick now (or none, the same one twice)
    panel.pick = pick.man === bench[i] ? null : { zone, man: bench[i] };
  }

  _cancel(panel) {
    if (panel.pick) panel.pick = null;
    else if (panel.ready) panel.ready = false;
  }

  _setReady(panel, ready) {
    panel.ready = ready;
    panel.pick = null;
    if (ready) panel.cursor = { zone: 'go', i: 0 };
    if (this.panels.every((p) => p.ready)) this._finish();
  }

  _finish() {
    const out = {};
    for (const p of this.panels) out[p.team] = this.lineups[p.team].slice();
    this.hide();
    this.onDone?.(out);
  }

  _nudge(panel) {
    panel.flash = performance.now();
  }

  _fixCursor(panel) {
    if (panel.cursor.zone !== 'bench') return;
    const n = this._bench(panel).length;
    if (!n) panel.cursor = { zone: 'six', i: 0 };
    else if (panel.cursor.i >= n) panel.cursor.i = n - 1;
  }

  _cycleFilter(panel, dir) {
    const k = FILTERS.findIndex((f) => f.key === panel.filter);
    panel.filter = FILTERS[(k + dir + FILTERS.length) % FILTERS.length].key;
    this._fixCursor(panel);
  }

  /** Columns of a panel's bench grid as laid out now (1 in a narrow panel). */
  _benchCols(panel) {
    const items = this.el?.querySelectorAll(`.htb-team[data-team="${panel.team}"] .htb-bench-item`);
    if (!items?.length) return 1;
    const top = items[0].offsetTop;
    let n = 0;
    for (const it of items) {
      if (it.offsetTop !== top) break;
      n++;
    }
    return Math.max(1, n);
  }

  /** d-pad / stick / arrows: dx, dy in -1..1. */
  _move(panel, dx, dy) {
    const c = panel.cursor;
    const benchN = this._bench(panel).length;
    if (c.zone === 'six') {
      if (dx > 0 && benchN) panel.cursor = { zone: 'bench', i: Math.min(benchN - 1, 0) };
      else if (dy > 0) panel.cursor = c.i >= 5 ? { zone: 'go', i: 0 } : { zone: 'six', i: c.i + 1 };
      else if (dy < 0 && c.i > 0) panel.cursor = { zone: 'six', i: c.i - 1 };
      else if (dy < 0) panel.cursor = { zone: 'filter', i: FILTERS.findIndex((f) => f.key === panel.filter) };
    } else if (c.zone === 'bench') {
      const cols = this._benchCols(panel);
      const col = c.i % cols;
      if (dx < 0 && col === 0) panel.cursor = { zone: 'six', i: Math.min(5, Math.floor(c.i / cols)) };
      else if (dx < 0) panel.cursor = { zone: 'bench', i: c.i - 1 };
      else if (dx > 0 && col < cols - 1 && c.i + 1 < benchN) panel.cursor = { zone: 'bench', i: c.i + 1 };
      else if (dy > 0 && c.i + cols < benchN) panel.cursor = { zone: 'bench', i: c.i + cols };
      else if (dy > 0) panel.cursor = { zone: 'go', i: 0 };
      else if (dy < 0 && c.i - cols >= 0) panel.cursor = { zone: 'bench', i: c.i - cols };
      else if (dy < 0) panel.cursor = { zone: 'filter', i: FILTERS.findIndex((f) => f.key === panel.filter) };
    } else if (c.zone === 'filter') {
      if (dx) panel.cursor = { zone: 'filter', i: (c.i + dx + FILTERS.length) % FILTERS.length };
      else if (dy > 0) panel.cursor = benchN ? { zone: 'bench', i: 0 } : { zone: 'six', i: 0 };
    } else if (c.zone === 'go') {
      if (dy < 0) panel.cursor = { zone: 'six', i: 5 };
    }
  }

  // ------------------------------------------------------------------------------------------------
  // Input
  // ------------------------------------------------------------------------------------------------
  _read(p) {
    const b = p.buttons || [];
    const x = Number.isFinite(p.axes?.[0]) ? p.axes[0] : 0;
    const y = Number.isFinite(p.axes?.[1]) ? p.axes[1] : 0;
    const prev = this._prev.get(p.index);
    const on = (was, v) => (was ? v > STICK_OFF : v > STICK_ON);
    return {
      l: pressed(b[14]) || on(prev?.l, -x),
      r: pressed(b[15]) || on(prev?.r, x),
      u: pressed(b[12]) || on(prev?.u, -y),
      d: pressed(b[13]) || on(prev?.d, y),
      a: pressed(b[0]),
      b: pressed(b[1]),
      s: pressed(b[9]),
      lb: pressed(b[4]),
      rb: pressed(b[5]),
    };
  }

  _panelForPad(index) {
    return this.panels.find((p) => p.devices?.includes(index)) || this.panels.find((p) => !p.devices) || null;
  }

  _frame() {
    if (!this.open) return;
    this._raf = requestAnimationFrame(() => this._frame());
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    let ps = false;
    let any = false;
    for (const pad of listGamepads()) {
      if (!pad?.connected) continue;
      any = true;
      ps ||= detectPlayStation(pad.id || '');
      const cur = this._read(pad);
      const was = this._prev.get(pad.index) || {};
      this._prev.set(pad.index, cur);
      const panel = this._panelForPad(pad.index);
      if (!panel) continue;
      // direction: on the press, then repeating while held
      const dx = cur.l ? -1 : cur.r ? 1 : 0;
      const dy = cur.u ? -1 : cur.d ? 1 : 0;
      const dir = dx || dy ? `${dx},${dy}` : '';
      const held = this._held.get(pad.index);
      if (!dir) this._held.delete(pad.index);
      else if (!held || held.dir !== dir) {
        this._held.set(pad.index, { dir, t: -REPEAT_DELAY });
        this._move(panel, dx, dy);
      } else {
        held.t += dt;
        if (held.t >= REPEAT_EVERY) {
          held.t = 0;
          this._move(panel, dx, dy);
        }
      }
      if (cur.lb && !was.lb) this._cycleFilter(panel, -1);
      if (cur.rb && !was.rb) this._cycleFilter(panel, 1);
      if (cur.b && !was.b) this._cancel(panel);
      if (cur.s && !was.s) {
        this._setReady(panel, !panel.ready);
        if (!this.open) return;
      }
      if (cur.a && !was.a) {
        const c = panel.cursor;
        this._activate(panel, c.zone, c.i);
        if (!this.open) return;
      }
    }
    this.ps = ps;
    this.hasPad = any;
    this._render();
  }

  _handleKey(e) {
    if (!this.open) return;
    const panel = this.panels.find((p) => p.keyboard);
    const code = e.code;
    const nav = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[code];
    const ours = nav || ['Enter', 'NumpadEnter', 'Space', 'Escape', 'Backspace', 'Tab', 'KeyP'].includes(code);
    if (!ours) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the match HUD (pause) and the engine's keys stay out of it
    if (!panel) return;
    if (nav) this._move(panel, nav[0], nav[1]);
    else if (e.repeat) return;
    else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') this._activate(panel, panel.cursor.zone, panel.cursor.i);
    else if (code === 'Escape' || code === 'Backspace') this._cancel(panel);
    if (this.open) this._render();
  }

  _handleClick(e) {
    const btn = e.target.closest?.('[data-htb]');
    if (!btn || !this.el?.contains(btn)) return;
    const panel = this._panelOf(btn.dataset.team);
    if (!panel) return;
    const i = Number(btn.dataset.i) || 0;
    this._activate(panel, btn.dataset.htb, i);
    if (this.open) this._render();
  }

  // ------------------------------------------------------------------------------------------------
  // View
  // ------------------------------------------------------------------------------------------------
  _portrait(man, team, cls) {
    const src = getPlayerPortraitUrl(man, team, this.gkManifest);
    const fb = getTeamPortraitUrl(man, team);
    return src
      ? `<img class="${cls}" src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async"${fb && fb !== src ? ` data-fallback="${escapeHtml(fb)}"` : ''} />`
      : `<span class="${cls} is-empty" aria-hidden="true"></span>`;
  }

  _sixHtml(panel) {
    const team = panel.team;
    const lineup = this.lineups[team];
    const lock = this.locked[team];
    const start = this.start[team];
    return SLOT_ROLES.map((role) => {
      const i = role.index;
      const man = lineup[i];
      if (!man) return '';
      const cur = panel.cursor.zone === 'six' && panel.cursor.i === i;
      const picked = panel.pick?.zone === 'six' && panel.pick.i === i;
      const isNew = !start.includes(man); // came on from the bench
      const moved = !isNew && man !== start[i]; // traded places with a team-mate
      const inf = this.info?.(team, man) || null;
      const marks = [];
      if (inf?.goals) marks.push(`<span class="htb-goals" title="${escapeHtml(t('Gole: {n}', { n: inf.goals }))}">${icon('ball')}${inf.goals > 1 ? `<b>${inf.goals}</b>` : ''}</span>`);
      if (inf?.yellow) marks.push(`<span class="htb-card is-y" title="${t('Żółta kartka')}"></span>`);
      const outOfPos = role.isGK !== isGoalkeeperPlayer(man);
      const cls = ['htb-six-item', cur ? 'is-cursor' : '', picked ? 'is-picked' : '', lock[i] ? 'is-locked' : '', isNew ? 'is-new' : '', moved ? 'is-moved' : '', outOfPos ? 'is-off-pos' : '']
        .filter(Boolean)
        .join(' ');
      const label = lock[i]
        ? t('{name}: czerwona kartka, nie może grać', { name: man.display || getSurname(man) })
        : t('{role}: {name}', { role: role.label, name: man.display || getSurname(man) });
      return `
        <li>
          <button type="button" class="${cls}" data-htb="six" data-team="${team}" data-i="${i}" aria-label="${escapeHtml(label)}" aria-pressed="${picked}">
            <span class="htb-role">${escapeHtml(role.code)}</span>
            ${this._portrait(man, team, 'htb-face')}
            <span class="htb-num">${escapeHtml(getShirtNumber(man))}</span>
            <span class="htb-name">${escapeHtml(getSurname(man))}${marks.join('')}</span>
            ${
              lock[i]
                ? `<span class="htb-card is-r" title="${t('Czerwona kartka')}"></span>`
                : isNew
                ? `<span class="htb-in" title="${t('Wchodzi na drugą połowę')}">${UP_ARROW}</span>`
                : inf?.rating != null
                ? `<span class="htb-rating" title="${t('Ocena za pierwszą połowę')}">${inf.rating.toFixed(1)}</span>`
                : ''
            }
            <span class="htb-ovr">${getOverallRating(man)}</span>
          </button>
        </li>`;
    }).join('');
  }

  _benchHtml(panel) {
    const team = panel.team;
    const bench = this._bench(panel);
    if (!bench.length) return `<p class="htb-bench-empty">${t('Nikt nie czeka na ławce.')}</p>`;
    return bench
      .map((man, i) => {
        const cur = panel.cursor.zone === 'bench' && panel.cursor.i === i;
        const picked = panel.pick?.zone === 'bench' && panel.pick.man === man;
        const pos = getPositionMeta(man.pos);
        const trait = TRAITS[traitOf(man)] || null;
        const wasOn = this.start[team].includes(man);
        const cls = ['htb-bench-item', cur ? 'is-cursor' : '', picked ? 'is-picked' : '', wasOn ? 'was-on' : ''].filter(Boolean).join(' ');
        return `
          <li>
            <button type="button" class="${cls}" data-htb="bench" data-team="${team}" data-i="${i}" aria-pressed="${picked}"
              aria-label="${escapeHtml(`${man.display || getSurname(man)}, ${pos.label}, ${t('ocena {n}', { n: getOverallRating(man) })}${trait ? `, ${trait.label}` : ''}`)}">
              ${this._portrait(man, team, 'htb-face')}
              <span class="htb-num">${escapeHtml(getShirtNumber(man))}</span>
              <span class="htb-who">
                <span class="htb-name">${escapeHtml(getSurname(man))}</span>
                <span class="htb-sub">${escapeHtml(pos.code)}${trait ? ` · <i class="htb-trait is-${trait.key}" title="${escapeHtml(`${trait.label}: ${trait.desc}`)}">${escapeHtml(trait.label)}</i>` : ''}${wasOn ? ` · ${escapeHtml(t('1. połowa'))}` : ''}</span>
              </span>
              <span class="htb-ovr">${getOverallRating(man)}</span>
            </button>
          </li>`;
      })
      .join('');
  }

  _teamHtml(panel) {
    const team = panel.team;
    const changes = this.lineups[team].filter((m) => !this.start[team].includes(m)).length;
    const filters = FILTERS.map((f, k) => {
      const on = panel.filter === f.key;
      const cur = panel.cursor.zone === 'filter' && panel.cursor.i === k;
      return `<button type="button" class="htb-chip${on ? ' is-on' : ''}${cur ? ' is-cursor' : ''}" data-htb="filter" data-team="${team}" data-i="${k}" aria-pressed="${on}">${escapeHtml(f.label)}</button>`;
    }).join('');
    const pickMsg = panel.pick
      ? panel.pick.zone === 'six'
        ? t('Wybierz zmiennika z ławki albo zawodnika z boiska, żeby zamienić ich miejscami.')
        : t('Wybierz zawodnika na boisku, za którego wejdzie.')
      : panel.ready
      ? t('Gotowe. Czekamy na drugą drużynę.')
      : t('Wybierz zawodnika na boisku albo na ławce.');
    const goCur = panel.cursor.zone === 'go';
    const goLabel = this.solo ? t('Graj drugą połowę') : panel.ready ? t('Gotowe') : t('Gotowe?');
    const flash = performance.now() - panel.flash < 420;
    return `
      <section class="htb-team is-${team}${panel.ready ? ' is-ready' : ''}${flash ? ' is-nudge' : ''}" data-team="${team}" aria-label="${escapeHtml(panel.name)}">
        <header class="htb-team-head">
          <span class="htb-team-name">${escapeHtml(panel.name)}</span>
          <span class="htb-team-meta">${changes ? t('Zmiany: {n}', { n: changes }) : t('Bez zmian')}</span>
        </header>
        <div class="htb-team-body">
          <div class="htb-six-col">
            <span class="htb-col-label">${t('Na boisku')}</span>
            <ol class="htb-six">${this._sixHtml(panel)}</ol>
          </div>
          <div class="htb-bench-col">
            <div class="htb-bench-head">
              <span class="htb-col-label">${t('Ławka')}</span>
              <span class="htb-chips"><span class="htb-padonly">${padGlyph('lb', this.ps)}</span>${filters}<span class="htb-padonly">${padGlyph('rb', this.ps)}</span></span>
            </div>
            <ol class="htb-bench">${this._benchHtml(panel)}</ol>
          </div>
        </div>
        <footer class="htb-team-foot">
          <p class="htb-msg" role="status" aria-live="polite">${escapeHtml(pickMsg)}</p>
          <button type="button" class="htb-go${goCur ? ' is-cursor' : ''}${panel.ready ? ' is-ready' : ''}" data-htb="go" data-team="${team}" aria-pressed="${panel.ready}">
            ${icon(panel.ready ? 'check' : 'play')}<span>${escapeHtml(goLabel)}</span><span class="htb-padonly">${padGlyph('start', this.ps)}</span>
          </button>
        </footer>
      </section>`;
  }

  /**
   * Every press redraws the board, but the panel stays (a new one would replay its rise-in animation: the
   * whole board blinked on each pad press) and the portraits already on it are reused (a new <img> decodes
   * again and shows empty for a moment). Only the panel's contents are swapped.
   */
  _patch(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    const fresh = tpl.content.firstElementChild;
    const panel = this.el.querySelector(':scope > .htb-panel');
    if (!panel || !fresh) {
      this.el.replaceChildren(tpl.content);
      return;
    }
    const pool = new Map();
    panel.querySelectorAll('img').forEach((img) => {
      const k = img.dataset.orig || img.getAttribute('src');
      if (!pool.has(k)) pool.set(k, []);
      pool.get(k).push(img);
    });
    fresh.querySelectorAll('img').forEach((img) => {
      const old = pool.get(img.getAttribute('src'))?.shift();
      if (!old) return;
      old.className = img.className;
      img.replaceWith(old);
    });
    panel.replaceChildren(...fresh.childNodes);
  }

  _render() {
    if (!this.el) return;
    const sig = JSON.stringify([
      this.panels.map((p) => [p.cursor, p.pick?.zone, p.pick?.i, p.pick?.man?.slug, p.pick?.man?.num, p.filter, p.ready, performance.now() - p.flash < 420]),
      this.lineups.red.map((m) => m?.slug + m?.num),
      this.lineups.blue.map((m) => m?.slug + m?.num),
      this.ps,
      this.hasPad,
    ]);
    if (sig === this._sig) return;
    this._sig = sig;
    const scroll = new Map();
    this.el.querySelectorAll('.htb-bench').forEach((b) => scroll.set(b.closest('.htb-team')?.dataset.team, b.scrollTop));
    const s = this.score || { red: 0, blue: 0 };
    const kb = this.panels.some((p) => p.keyboard);
    this.el.classList.toggle('has-pad', Boolean(this.hasPad));
    const pad = (b) => (this.hasPad ? padGlyph(b, this.ps) : '');
    const html = `
      <div class="htb-panel">
        <header class="htb-head">
          <div class="htb-title-wrap">
            <span class="htb-kicker">${t('Przerwa')}</span>
            <h2 class="htb-title" id="htb-title">${t('Zmiany w składzie')}</h2>
          </div>
          <div class="htb-score" aria-label="${escapeHtml(t('Wynik do przerwy {score}', { score: `${s.red}:${s.blue}` }))}">
            <span class="htb-score-team is-red">${escapeHtml(this.names.red || t('Czerwoni'))}</span>
            <b>${s.red}<i>:</i>${s.blue}</b>
            <span class="htb-score-team is-blue">${escapeHtml(this.names.blue || t('Niebiescy'))}</span>
          </div>
        </header>
        <p class="htb-lead">${t('Bez limitu zmian: każdy może zejść i wejść, także po wcześniejszym zejściu. Dwóch zawodników z boiska zamienia się pozycjami.')}</p>
        <div class="htb-teams">${this.panels.map((p) => this._teamHtml(p)).join('')}</div>
        <div class="htb-hints">
          <span class="htb-hint">${pad('dpad')}${kb ? arrowKeys() : ''}<span>${t('Wybór')}</span></span>
          <span class="htb-hint">${pad('a')}${kb ? keyCap('Enter') : ''}<span>${t('Zaznacz i zamień')}</span></span>
          <span class="htb-hint">${pad('b')}${kb ? keyCap('Esc') : ''}<span>${t('Cofnij')}</span></span>
          ${this.hasPad ? `<span class="htb-hint">${pad('lb')}${pad('rb')}<span>${t('Pozycje na ławce')}</span></span>` : ''}
          ${this.hasPad ? `<span class="htb-hint">${pad('start')}<span>${this.solo ? t('Graj drugą połowę') : t('Gotowe')}</span></span>` : ''}
        </div>
      </div>`;
    this._patch(html);
    this.el.querySelectorAll('.htb-bench').forEach((b) => {
      const top = scroll.get(b.closest('.htb-team')?.dataset.team);
      if (top) b.scrollTop = top;
    });
    this.el.querySelectorAll('.is-cursor').forEach((c) => c.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
  }
}
