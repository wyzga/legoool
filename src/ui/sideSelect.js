// MECZ WE DWÓCH: WYBÓR STRON. Before a two-player friendly each device (a pad, or a phone used as a pad:
// game/virtualPads.js) shows as a card in the middle; its player pushes it left to CZERWONI or right to
// NIEBIESCY with the stick / d-pad (or the card's arrows), and A / Start starts the match once each side
// has one. Level chances: a pad plays a pad and a phone plays a phone (the phone's link runs through the
// game server, a pad is wired to the computer). The keyboard only goes back (Esc) or starts (Enter).
// MECZ WE CZWORO (2 na 2): two devices on each side, and both sides made of the same kinds (four phones,
// or a pad and a phone each: there are two pads at most).
// The overlay reads every pad itself (its own frame loop) while it is open; main.js keeps the menus quiet.
import './sideSelect.css';
import { listGamepads, virtualPads } from '../game/virtualPads.js';
import { detectPlayStation, shortenPadName } from '../game/controls.js';
import { icon, keyCap, padGlyph, escapeHtml } from './playerHelpers.js';
import { t } from '../i18n.js';

const STICK_ON = 0.6;
const STICK_OFF = 0.35;

function pressed(btn) {
  return Boolean(btn && (btn.pressed || (typeof btn.value === 'number' && btn.value > 0.5)));
}

export class SideSelect {
  constructor({ onDone = null, onCancel = null } = {}) {
    this.onDone = onDone;
    this.onCancel = onCancel;
    this.el = null;
    this.open = false;
    this.sides = new Map(); // pad index -> -1 (CZERWONI) | 0 (middle) | 1 (NIEBIESCY); kept for the next match
    this._prev = new Map(); // pad index -> { l, r, a, b, s } last frame
    this._raf = 0;
    this._sig = '';
    this._devices = [];
    this.perTeam = 1; // players in each team: 1 (MECZ WE DWÓCH) or 2 (MECZ WE CZWORO)
    this._onKey = this._handleKey.bind(this);
    this._onClick = this._handleClick.bind(this);
  }

  get isOpen() {
    return this.open;
  }

  /** players: 2 (one a side) or 4 (two a side). mayhem: ROZWAŁKA WE DWÓCH (its own heading). */
  show({ players = 2, mayhem = false } = {}) {
    if (this.open) return;
    this.open = true;
    this.perTeam = players >= 4 ? 2 : 1;
    this.mayhem = Boolean(mayhem);
    this.el = document.createElement('div');
    this.el.className = 'sds-backdrop';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-labelledby', 'sds-title');
    this.el.addEventListener('click', this._onClick);
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this._onKey, true);
    // the press that opened the screen (A / Start on the squad picker) is not a fresh one here
    this._prev.clear();
    for (const p of listGamepads()) this._prev.set(p.index, this._read(p));
    this._sig = '';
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

  _read(p) {
    const b = p.buttons || [];
    const x = Number.isFinite(p.axes?.[0]) ? p.axes[0] : 0;
    const prev = this._prev.get(p.index);
    const wasL = prev?.l ?? false;
    const wasR = prev?.r ?? false;
    return {
      l: pressed(b[14]) || (wasL ? x < -STICK_OFF : x < -STICK_ON),
      r: pressed(b[15]) || (wasR ? x > STICK_OFF : x > STICK_ON),
      a: pressed(b[0]),
      b: pressed(b[1]),
      s: pressed(b[9]),
    };
  }

  /** Connected devices, phones by their number, pads numbered by the browser's slot. */
  _list() {
    const out = [];
    let padNo = 0;
    const pads = listGamepads()
      .filter((p) => p?.connected)
      .sort((a, b) => a.index - b.index);
    for (const p of pads) {
      const phone = virtualPads.has(p);
      if (!phone) padNo++;
      out.push({
        index: p.index,
        kind: phone ? 'phone' : 'pad',
        name: phone ? t('Telefon {n}', { n: p.index - 89 }) : t('Pad {n}', { n: padNo }),
        sub: phone ? t('telefon jako pad') : shortenPadName(p.id || ''),
        ps: !phone && detectPlayStation(p.id || ''),
        pad: p,
      });
    }
    return out;
  }

  _side(index) {
    return this.sides.get(index) ?? 0;
  }

  _move(dev, dir) {
    const next = Math.max(-1, Math.min(1, this._side(dev.index) + dir));
    if (next === this._side(dev.index)) return;
    this.sides.set(dev.index, next);
    // a short buzz on the device that moved: its player knows the card is theirs
    try {
      dev.pad?.vibrationActuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: 90, weakMagnitude: 0.5, strongMagnitude: 0.4 })?.catch?.(() => {});
    } catch {
      /* no rumble */
    }
    this._sig = '';
  }

  /** { ok, red: [index], blue: [index], msg } for the devices on the board now. */
  _verdict(devices) {
    const n = this.perTeam;
    const red = devices.filter((d) => this._side(d.index) === -1);
    const blue = devices.filter((d) => this._side(d.index) === 1);
    if (devices.length < 2 * n) {
      return {
        ok: false,
        msg:
          n > 1
            ? t('Mecz we czworo: połącz cztery telefony (menu: Telefon jako pad) albo dwa pady i dwa telefony.')
            : t('Podłącz drugi pad i naciśnij na nim dowolny przycisk albo połącz dwa telefony (menu: Telefon jako pad).'),
      };
    }
    if (red.length > n || blue.length > n) {
      return {
        ok: false,
        msg: n > 1 ? t('Dwóch graczy na drużynę. Przesuń jedno urządzenie z powrotem na środek.') : t('Jedna drużyna, jeden gracz. Przesuń jedno urządzenie z powrotem na środek.'),
      };
    }
    if (red.length < n || blue.length < n) {
      return {
        ok: false,
        msg: n > 1 ? t('Każdy przesuwa swoje urządzenie: dwóch graczy do Czerwonych, dwóch do Niebieskich.') : t('Przesuń swoje urządzenie w lewo do Czerwonych albo w prawo do Niebieskich.'),
      };
    }
    const kinds = (list) => list.map((d) => d.kind).sort().join(',');
    if (kinds(red) !== kinds(blue)) {
      return {
        ok: false,
        msg: n > 1 ? t('Równe szanse: obie drużyny grają na tych samych urządzeniach (dwa telefony albo pad i telefon).') : t('Równe szanse: pad gra z padem, a telefon z telefonem.'),
      };
    }
    return { ok: true, red: red.map((d) => d.index), blue: blue.map((d) => d.index), msg: t('Gotowe! Naciśnij A, żeby zacząć mecz.') };
  }

  _frame() {
    if (!this.open) return;
    this._raf = requestAnimationFrame(() => this._frame());
    const devices = this._list();
    this._devices = devices;
    let go = false;
    let back = false;
    for (const dev of devices) {
      const now = this._read(dev.pad);
      const prev = this._prev.get(dev.index) || { l: false, r: false, a: false, b: false, s: false };
      this._prev.set(dev.index, now);
      if (now.l && !prev.l) this._move(dev, -1);
      if (now.r && !prev.r) this._move(dev, 1);
      if ((now.a && !prev.a) || (now.s && !prev.s)) go = true;
      if (now.b && !prev.b) {
        if (this._side(dev.index) !== 0) this._move(dev, -this._side(dev.index));
        else back = true;
      }
    }
    if (back) {
      this._cancel();
      return;
    }
    if (go && this._tryStart()) return;
    this._render(devices);
  }

  _tryStart() {
    const v = this._verdict(this._devices);
    if (!v.ok) {
      this.el?.querySelector('.sds-msg')?.classList.remove('is-nudge');
      void this.el?.offsetWidth;
      this.el?.querySelector('.sds-msg')?.classList.add('is-nudge');
      return false;
    }
    this.hide();
    this.onDone?.({ red: v.red, blue: v.blue });
    return true;
  }

  _cancel() {
    this.hide();
    this.onCancel?.();
  }

  _handleKey(e) {
    if (!this.open) return;
    if (e.code === 'Escape' || e.code === 'Backspace') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this._cancel();
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this._tryStart();
    } else if (e.code.startsWith('Arrow') || e.code === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  _handleClick(e) {
    const btn = e.target.closest?.('[data-sds]');
    if (!btn) return;
    const what = btn.dataset.sds;
    if (what === 'back') this._cancel();
    else if (what === 'go') this._tryStart();
    else if (what === 'left' || what === 'right') {
      const dev = this._devices.find((d) => String(d.index) === btn.dataset.index);
      if (dev) this._move(dev, what === 'left' ? -1 : 1);
      this._render(this._devices);
    }
  }

  _render(devices) {
    if (!this.el) return;
    const v = this._verdict(devices);
    const ps = devices.some((d) => d.ps);
    const sig = JSON.stringify([devices.map((d) => [d.index, d.name, d.sub, this._side(d.index)]), v.msg, ps, this.perTeam]);
    if (sig === this._sig) return;
    this._sig = sig;
    const card = (d) => {
      const side = this._side(d.index);
      const col = side + 2; // grid column 1..3
      return `
        <div class="sds-row">
          <div class="sds-card is-${side < 0 ? 'red' : side > 0 ? 'blue' : 'mid'}" style="grid-column:${col}">
            <button type="button" class="sds-arrow" data-sds="left" data-index="${d.index}" aria-label="${t('W lewo')}" ${side <= -1 ? 'disabled' : ''}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg></button>
            <span class="sds-dev-ico">${icon(d.kind === 'phone' ? 'phone' : 'pad')}</span>
            <span class="sds-dev-text"><b>${escapeHtml(d.name)}</b><small>${escapeHtml(d.sub)}</small></span>
            <button type="button" class="sds-arrow" data-sds="right" data-index="${d.index}" aria-label="${t('W prawo')}" ${side >= 1 ? 'disabled' : ''}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5L13 10l-5.5 5.5"/></svg></button>
          </div>
        </div>`;
    };
    const rows = devices.length
      ? devices.map(card).join('')
      : `<div class="sds-row"><div class="sds-empty" style="grid-column:2">${icon('pad')}<span>${t('Naciśnij dowolny przycisk na padzie')}</span></div></div>`;
    this.el.innerHTML = `
      <div class="sds-panel">
        <header class="sds-head">
          <div class="sds-title-wrap">
            <span class="sds-kicker">${this.mayhem ? t('Rozwałka we dwóch') : this.perTeam > 1 ? t('Mecz we czworo · 2 na 2') : t('Mecz we dwóch')}</span>
            <h2 class="sds-title" id="sds-title">${t('Wybór stron')}</h2>
          </div>
          <button type="button" class="sds-close" data-sds="back"><span>${t('Wróć')}</span>${padGlyph('b', ps)}${keyCap('Esc')}</button>
        </header>
        <div class="sds-board">
          <div class="sds-col is-red" aria-hidden="true"></div>
          <div class="sds-col is-mid" aria-hidden="true"></div>
          <div class="sds-col is-blue" aria-hidden="true"></div>
          <div class="sds-row sds-heads">
            <span class="sds-team is-red">${t('Czerwoni')}</span>
            <span class="sds-team is-mid">${t('Urządzenia')}</span>
            <span class="sds-team is-blue">${t('Niebiescy')}</span>
          </div>
          ${rows}
        </div>
        <p class="sds-msg${v.ok ? ' is-ok' : ''}" role="status" aria-live="polite">${escapeHtml(v.msg)}</p>
        <div class="sds-foot">
          <span class="sds-hint">${padGlyph('dpad', ps)}<span>${t('Wybierz stronę')}</span></span>
          <button type="button" class="sds-go" data-sds="go" ${v.ok ? '' : 'disabled'}>${icon('play')}<span>${t('Gramy!')}</span>${padGlyph('a', ps)}</button>
        </div>
      </div>`;
  }
}
