// HUD for SUPER ODBIÓR (src/game/superTackle.js):
//   - 3 cyan shields ("ODBIÓR 🛡🛡🛡") + 3 pass-combo micro-pips on the player card
//   - Live "SUPER ODBIÓR GOTOWY" callout pill + mobile touch button glow when in tackle range
//   - Punchy "SUPER ODBIÓR!" impact flag + cyan flash + speed lines
import './superTackle.css';
import { keyCap, padGlyph } from './playerHelpers.js';

const SHIELD_PATH = 'M12 2L4.2 5.2v6.1c0 4.9 3.3 9.3 7.8 10.7 4.5-1.4 7.8-5.8 7.8-10.7V5.2L12 2z';
const shieldSvg = () =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="st-shield-shape" d="${SHIELD_PATH}"/></svg>`;

export class SuperTackleHud {
  constructor({ maxShields = 3, passCombo = 3 } = {}) {
    this.maxShields = maxShields;
    this.passCombo = passCombo;
    this._shields = -1;
    this._streak = -1;
    this._ready = null;
    this._inZone = false;
    this._zoneDevice = '';
    this._titleTimer = null;

    const layer = document.createElement('div');
    layer.className = 'st-layer';
    layer.innerHTML = `
      <div class="st-speed" data-st="speed"></div>
      <div class="st-flash" data-st="flash"></div>
      <div class="st-zone-pill" data-st="zone-pill" aria-live="polite">
        <span class="st-zone-ico">${shieldSvg()}</span>
        <span class="st-zone-text">Super odbiór gotowy</span>
        <span class="st-zone-prompt" data-st="zone-prompt"></span>
      </div>
      <div class="st-title" data-st="title" aria-live="assertive">
        <div class="st-title-flag"><span class="st-title-word">Super odbiór!</span></div>
        <div class="st-title-sub" data-st="title-sub"></div>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-st]').forEach((n) => {
      this.el[n.dataset.st] = n;
    });

    this.shieldsEl = document.createElement('div');
    this.shieldsEl.className = 'st-shields';
    this.shieldsEl.setAttribute('role', 'img');
    this.shieldsEl.innerHTML = `<span class="st-shields-label">Odbiór</span>${Array.from(
      { length: maxShields },
      (_, i) => `<span class="st-shield" data-i="${i}">${shieldSvg()}</span>`
    ).join('')}<span class="st-pips" aria-hidden="true">${Array.from(
      { length: passCombo },
      (_, i) => `<i class="st-pip" data-p="${i}"></i>`
    ).join('')}</span>`;
    this.shieldEls = [...this.shieldsEl.querySelectorAll('.st-shield')];
    this.pipEls = [...this.shieldsEl.querySelectorAll('.st-pip')];
    this._mountShields();
  }

  _mountShields() {
    if (this.shieldsEl.isConnected) return true;
    const card = document.querySelector('#hud-layer [data-el="player-card"]');
    if (!card) return false;
    card.appendChild(this.shieldsEl);
    return true;
  }

  setShields(n, ready, passStreak = 0) {
    this._mountShields();
    const c = Math.max(0, Math.min(this.maxShields, n | 0));
    if (c !== this._shields) {
      this.shieldEls.forEach((el, i) => {
        const on = i < c;
        if (on && !el.classList.contains('is-on') && this._shields >= 0) {
          el.classList.remove('is-new');
          void el.offsetWidth;
          el.classList.add('is-new');
        }
        el.classList.toggle('is-on', on);
      });
      this.shieldsEl.setAttribute('aria-label', `Super odbiór: ${c} z ${this.maxShields} tarcz`);
      this._shields = c;
    }
    const s = Math.max(0, Math.min(this.passCombo, passStreak | 0));
    if (s !== this._streak) {
      this.pipEls.forEach((el, i) => el.classList.toggle('is-on', i < s));
      this._streak = s;
    }
    if (ready !== this._ready) {
      this._ready = ready;
      this.shieldsEl.classList.toggle('is-ready', Boolean(ready));
    }
  }

  setInZone(on, device = 'keyboard', isPlayStation = false) {
    const active = Boolean(on);
    if (active) {
      const d = device || 'keyboard';
      const key = `${d}:${isPlayStation}`;
      if (key !== this._zoneDevice) {
        this._zoneDevice = key;
        const prompt = this.el['zone-prompt'];
        if (prompt) {
          if (d === 'touch') {
            prompt.innerHTML = `<span class="st-zone-sep">·</span>Dotknij <span class="st-touch-chip">Odbiór</span>`;
          } else if (d === 'gamepad') {
            prompt.innerHTML = `<span class="st-zone-sep">·</span>Naciśnij ${padGlyph('x', isPlayStation)} / ${padGlyph('b', isPlayStation)}`;
          } else {
            prompt.innerHTML = `<span class="st-zone-sep">·</span>Naciśnij ${keyCap('D')} / ${keyCap('A')}`;
          }
        }
      }
    }
    if (active === this._inZone) return;
    this._inZone = active;
    document.body.classList.toggle('st-in-zone', active);
    this.shieldsEl.classList.toggle('is-in-zone', active);
    this.el['zone-pill']?.classList.toggle('is-on', active);
  }

  showImpact(playerName = '') {
    const sub = this.el['title-sub'];
    if (sub) {
      sub.textContent = playerName ? `${playerName} · czysty odbiór!` : 'Czysty odbiór · Kontra!';
    }
    const flash = this.el.flash;
    if (flash) {
      flash.classList.remove('is-on');
      void flash.offsetWidth;
      flash.classList.add('is-on');
    }
    this.layer.classList.add('show-title', 'is-speed');
    clearTimeout(this._titleTimer);
    this._titleTimer = setTimeout(() => {
      this.layer.classList.remove('show-title', 'is-speed');
    }, 1050);
  }

  setSpeedLines(on) {
    this.layer.classList.toggle('is-speed', Boolean(on));
  }

  reset() {
    clearTimeout(this._titleTimer);
    this.layer.classList.remove('show-title', 'is-speed');
    this.el.flash?.classList.remove('is-on');
    this.setInZone(false);
  }

  dispose() {
    this.reset();
    this.layer.remove();
    this.shieldsEl.remove();
  }
}
