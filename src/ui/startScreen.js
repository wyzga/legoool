// StartScreen — full-bleed plansza startowa with a large broadcast menu on the left:
//   1. WIŚLACKI MECZ      (friendly 6v6 squad selection -> DraftScreen)
//   2. TWIERDZA REYMONTA  (17-match home ladder -> FortressScreen)
//   3. GRA ONLINE         (dimmed / disabled for now: "Wkrótce")
//   4. STEROWANIE         (keyboard + Xbox/PlayStation controls reference modal)
import './startScreen.css';
import { WISLA_CREST_URL, escapeHtml, icon, keyCap, padGlyph } from './playerHelpers.js';
import { renderControlsTableHtml } from './controlsReference.js';
import { menuArtName } from './menuArt.js';
import { applyUpdate, promptInstall, subscribePwa } from '../pwa/pwa.js';
import { t, LANG, setLang } from '../i18n.js';

// game version, bottom-right (vite.config.js: package.json "version" + the commit it was built from)
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const APP_BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '';
// key art behind the menu: Christmas season art until 26 December, then the rain celebration (menuArt.js)
const MENU_ART = menuArtName();

// PL / EN flags for the language switch (top-right tools); inline SVG, since Windows has no emoji flags
const FLAG_SVG = {
  pl: '<svg viewBox="0 0 16 10" aria-hidden="true"><rect width="16" height="5" fill="#fff"/><rect y="5" width="16" height="5" fill="#dc143c"/></svg>',
  en:
    '<svg viewBox="0 0 60 30" aria-hidden="true"><clipPath id="sm-uk-t"><path d="M30,15h30v15zv15h-30zh-30v-15zv-15h30z"/></clipPath>' +
    '<path d="M0,0v30h60v-30z" fill="#012169"/><path d="M0,0L60,30M60,0L0,30" stroke="#fff" stroke-width="6"/>' +
    '<path d="M0,0L60,30M60,0L0,30" clip-path="url(#sm-uk-t)" stroke="#c8102e" stroke-width="4"/>' +
    '<path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#c8102e" stroke-width="6"/></svg>',
};
const LANG_BUTTONS = [
  { lang: 'pl', label: 'PL', title: 'Polski' },
  { lang: 'en', label: 'EN', title: 'English' },
];

const MENU_ITEMS = [
  {
    id: 'friendly',
    label: t('WIŚLACKI MECZ'),
    sub: t('Mecz towarzyski 6 na 6 · wybierz składy Czerwonych i Niebieskich'),
    icon: 'ball',
    cls: 'is-primary',
    disabled: false,
  },
  {
    id: 'fortress',
    label: t('TWIERDZA REYMONTA'),
    sub: t('17 meczów u siebie · jedna porażka kończy serię'),
    icon: 'tower',
    cls: 'is-fortress',
    disabled: false,
  },
  {
    id: 'online',
    label: t('GRA ONLINE'),
    sub: t('Mecze 1v1 przez internet · pokoje na link, szybki mecz i Super Moce PvP'),
    badge: '1v1 PvP',
    badgeCls: 'is-online',
    icon: 'globe',
    cls: 'is-online',
    disabled: false,
  },
  {
    id: 'controls',
    label: t('STEROWANIE'),
    sub: t('Klawiatura, pad Xbox / PlayStation i zagrania specjalne'),
    icon: 'pad',
    cls: '',
    disabled: false,
  },
];

export class StartScreen {
  constructor(
    parent,
    {
      onFriendly,
      onFortress,
      onOnline,
      onToggleMute,
      muted = false,
      fortressBadge = '',
      fortressRecord = 0,
    } = {}
  ) {
    this.parent = parent;
    this.onFriendly = onFriendly;
    this.onFortress = onFortress;
    this.onOnline = onOnline;
    this.onToggleMute = onToggleMute;
    this.muted = Boolean(muted);
    this.fortressBadge = fortressBadge || '';
    this.fortressRecord = fortressRecord || 0;

    this.visible = false;
    this.controlsOpen = false;
    this.stadiumPeek = false;
    this.focusIndex = 0; // index into enabled items
    this.gamepadInfo = { connected: false, isPlayStation: false, shortName: '' };
    this._enterTimer = null;

    this.el = document.createElement('div');
    this.el.id = 'start-layer';
    this.el.className = 'sm-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Menu główne'));
    this.parent.appendChild(this.el);

    this._onClick = this._onClick.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this.el.addEventListener('click', this._onClick);
    window.addEventListener('keydown', this._onKeyDown);

    // installable app (src/pwa/pwa.js): "Zainstaluj grę", the iOS hint, "Nowa wersja – odśwież"
    this.pwa = null;
    this._unsubPwa = subscribePwa((s) => {
      this.pwa = s;
      this._syncPwa();
    });
  }

  _enabledItems() {
    return MENU_ITEMS.filter((item) => !item.disabled);
  }

  setFortressMeta({ badge = '', record = 0 } = {}) {
    this.fortressBadge = badge || '';
    this.fortressRecord = record || 0;
    if (this.visible) this.render();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    const btn = this.el.querySelector('[data-action="mute"]');
    if (!btn) return;
    btn.classList.toggle('is-muted', this.muted);
    btn.setAttribute('aria-pressed', String(this.muted));
    const ico = btn.querySelector('.sm-sound-ico');
    if (ico) ico.innerHTML = icon(this.muted ? 'mute' : 'sound');
  }

  setGamepadStatus(info) {
    this.gamepadInfo = info
      ? {
          connected: Boolean(info.connected),
          isPlayStation: Boolean(info.isPlayStation),
          shortName: info.shortName || 'Gamepad',
        }
      : { connected: false, isPlayStation: false, shortName: '' };
    this.el.classList.toggle('has-pad', this.gamepadInfo.connected);
    if (this.visible) this.render();
  }

  show({ animate = true } = {}) {
    this.visible = true;
    this.controlsOpen = false;
    this.stadiumPeek = false;
    this.el.classList.remove('hidden', 'is-stadium-peek');
    if (animate) {
      this.el.classList.add('is-entering');
      clearTimeout(this._enterTimer);
      this._enterTimer = setTimeout(() => this.el?.classList.remove('is-entering'), 900);
    }
    this.render();
  }

  hide() {
    this.visible = false;
    this.controlsOpen = false;
    this.el.classList.add('hidden');
  }

  openControls() {
    if (!this.visible) return;
    this.controlsOpen = true;
    this.render();
  }

  closeControls() {
    if (!this.controlsOpen) return;
    this.controlsOpen = false;
    this.render();
  }

  _activate(id) {
    if (id === 'friendly') {
      this.onFriendly?.();
    } else if (id === 'fortress') {
      this.onFortress?.();
    } else if (id === 'online') {
      this.onOnline?.();
    } else if (id === 'controls') {
      this.openControls();
    }
  }

  _moveFocus(delta) {
    const enabled = this._enabledItems();
    if (!enabled.length) return;
    this.focusIndex = (this.focusIndex + delta + enabled.length) % enabled.length;
    this._syncFocusClass();
  }

  _syncFocusClass() {
    const enabled = this._enabledItems();
    const activeId = enabled[this.focusIndex]?.id;
    this.el.querySelectorAll('.sm-item').forEach((btn) => {
      btn.classList.toggle('is-focused', btn.dataset.menuId === activeId);
    });
  }

  _onClick(e) {
    const target = e.target.closest('[data-action], [data-menu-id]');
    if (!target) {
      if (this.controlsOpen && e.target.classList.contains('sm-controls-backdrop')) {
        this.closeControls();
      }
      return;
    }

    const action = target.dataset.action;
    if (action === 'mute') {
      this.onToggleMute?.();
      return;
    }
    if (action === 'lang') {
      setLang(target.dataset.lang); // saves and reloads (no-op for the current language)
      return;
    }
    if (action === 'peek') {
      this.stadiumPeek = !this.stadiumPeek;
      this.el.classList.toggle('is-stadium-peek', this.stadiumPeek);
      target.classList.toggle('is-active', this.stadiumPeek);
      target.setAttribute('aria-pressed', String(this.stadiumPeek));
      return;
    }
    if (action === 'close-controls') {
      this.closeControls();
      return;
    }
    if (action === 'install') {
      promptInstall();
      return;
    }
    if (action === 'update') {
      target.disabled = true;
      applyUpdate();
      return;
    }

    const menuId = target.dataset.menuId;
    if (menuId) {
      const enabled = this._enabledItems();
      const idx = enabled.findIndex((i) => i.id === menuId);
      if (idx === -1) return; // disabled item (e.g. GRA ONLINE)
      this.focusIndex = idx;
      this._syncFocusClass();
      this._activate(menuId);
    }
  }

  _onKeyDown(e) {
    if (!this.visible) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;

    if (this.controlsOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.closeControls();
      }
      return;
    }

    if (e.code === 'KeyL') {
      e.preventDefault();
      setLang(LANG === 'pl' ? 'en' : 'pl');
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      this._moveFocus(1);
    } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      this._moveFocus(-1);
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      const active = this._enabledItems()[this.focusIndex];
      if (active) this._activate(active.id);
    }
  }

  handleGamepadNav(nav) {
    if (!nav || !this.visible) return;
    if (this.controlsOpen) {
      if (nav.cancel || nav.confirm || nav.start) {
        this.closeControls();
      }
      return;
    }
    if (nav.dy) {
      this._moveFocus(Math.sign(nav.dy));
    } else if (nav.confirm || nav.start) {
      const active = this._enabledItems()[this.focusIndex];
      if (active) this._activate(active.id);
    }
  }

  render() {
    if (!this.visible) return;
    const base = import.meta.env.BASE_URL;
    const enabled = this._enabledItems();
    const activeId = enabled[this.focusIndex]?.id || enabled[0]?.id;
    const isPS = this.gamepadInfo.isPlayStation;
    const padConnected = this.gamepadInfo.connected;

    const menuHtml = MENU_ITEMS.map((item, idx) => {
      let badgeText = item.badge || '';
      let badgeCls = item.badgeCls || '';
      if (item.id === 'fortress') {
        if (this.fortressBadge) {
          badgeText = t('Seria {s}', { s: this.fortressBadge });
        } else if (this.fortressRecord > 0) {
          badgeText = t('Rekord {n}/17', { n: this.fortressRecord });
        }
      }
      const focused = !item.disabled && item.id === activeId;
      return `
        <button
          type="button"
          class="sm-item ${item.cls}${focused ? ' is-focused' : ''}"
          data-menu-id="${item.id}"
          style="--i:${idx}"
          ${item.disabled ? `disabled aria-disabled="true" title="${t('Tryb sieciowy w przygotowaniu')}"` : ''}
        >
          <span class="sm-item-ico">${icon(item.icon)}</span>
          <span class="sm-item-copy">
            <span class="sm-item-label">
              <span>${escapeHtml(item.label)}</span>
              ${badgeText ? `<span class="sm-item-badge ${badgeCls}">${escapeHtml(badgeText)}</span>` : ''}
            </span>
            <span class="sm-item-sub">${escapeHtml(item.sub)}</span>
          </span>
          ${item.disabled ? '' : '<span class="sm-item-arrow" aria-hidden="true">›</span>'}
        </button>`;
    }).join('');

    const controlsHtml = this.controlsOpen
      ? `
        <div class="sm-controls-backdrop" role="dialog" aria-modal="true" aria-labelledby="sm-ctl-title">
          <div class="sm-controls-card">
            <header class="sm-controls-head">
              <div class="sm-controls-title-wrap">
                ${icon('pad')}
                <h2 class="sm-controls-title" id="sm-ctl-title">${t('Sterowanie')}</h2>
              </div>
              <button type="button" class="sm-controls-close" data-action="close-controls">
                <span>${t('Zamknij')}</span>
                ${padConnected ? padGlyph('b', isPS) : keyCap('Esc')}
              </button>
            </header>
            <div class="sm-controls-body">
              ${renderControlsTableHtml({ padActive: padConnected, isPlayStation: isPS })}
              <p class="sm-controls-tip">
                ${t('<b>Wskazówka:</b> gdy podanie leci do Twojego zawodnika, wciśnij wcześniej <b>S</b>/<b>W</b>/<b>A</b> albo przytrzymaj <b>D</b>, żeby zagrać błyskawicznie z pierwszej piłki lub uderzyć z woleja!')}
              </p>
            </div>
          </div>
        </div>`
      : '';

    this.el.classList.toggle('has-pad', padConnected);
    this.el.classList.toggle('is-stadium-peek', this.stadiumPeek);

    this.el.innerHTML = `
      <picture class="sm-art" aria-hidden="true">
        <source media="(orientation: portrait)" srcset="${base}assets/keyart/${MENU_ART}-mobile.webp" type="image/webp" />
        <source media="(orientation: landscape)" srcset="${base}assets/keyart/${MENU_ART}.webp" type="image/webp" />
        <img src="${base}assets/keyart/${MENU_ART}.jpg" alt="" width="1920" height="1080" decoding="async" />
      </picture>
      <div class="sm-scrim" aria-hidden="true"></div>
      <div class="sm-edge-stripe" aria-hidden="true"></div>

      <div class="sm-tools">
        ${
          padConnected
            ? `<span class="gamepad-pill" title="${t('Pad podłączony')}">${icon('pad')}<span>${escapeHtml(this.gamepadInfo.shortName || 'Pad')}</span></span>`
            : ''
        }
        <span class="sm-pwa-slot" data-pwa-slot="install"></span>
        <button
          type="button"
          class="sm-tool-btn ${this.stadiumPeek ? 'is-active' : ''}"
          data-action="peek"
          aria-pressed="${this.stadiumPeek}"
          title="${t('Pokaż obracający się stadion 3D w tle')}"
        >${icon('eye')}<span>${t('Stadion 3D')}</span></button>
        <button
          type="button"
          class="sm-tool-btn ${this.muted ? 'is-muted' : ''}"
          data-action="mute"
          aria-pressed="${this.muted}"
          aria-label="${t('Dźwięk')}"
          title="${t('Wycisz / włącz dźwięk (M)')}"
        ><span class="sm-sound-ico">${icon(this.muted ? 'mute' : 'sound')}</span>${keyCap('M')}</button>
        <div class="sm-lang" role="group" aria-label="${t('Język')}" title="${t('Język (L)')}">
          ${LANG_BUTTONS.map(
            (b) => `<button
            type="button"
            class="sm-lang-btn${b.lang === LANG ? ' is-active' : ''}"
            data-action="lang"
            data-lang="${b.lang}"
            lang="${b.lang}"
            aria-pressed="${b.lang === LANG}"
            aria-label="${b.title}"
            title="${b.title}"
          ><span class="sm-lang-flag">${FLAG_SVG[b.lang]}</span><span class="sm-lang-code">${b.label}</span></button>`
          ).join('')}
        </div>
      </div>

      <aside class="sm-rail">
        <header class="sm-brand">
          <div class="sm-brand-top">
            <img class="sm-crest" src="${WISLA_CREST_URL}" alt="" width="1200" height="1706" decoding="async" />
            <span class="sm-kicker">${t('Stadion im. Henryka Reymana · 6 na 6')}</span>
          </div>
          <img
            class="sm-logo"
            src="${base}assets/brand/logo-hej-wisla-gooool.webp"
            alt="Hej Wisła GOOOL!"
            width="1600"
            height="925"
            decoding="async"
          />
        </header>

        <nav class="sm-nav" aria-label="${t('Tryby gry')}">
          ${menuHtml}
        </nav>

        <footer class="sm-foot">
          <span class="sm-foot-hint sm-kb-only">${keyCap('up')}${keyCap('down')}<span>${t('Nawigacja')}</span></span>
          <span class="sm-foot-hint sm-kb-only">${keyCap('Enter')}<span>${t('Wybierz')}</span></span>
          <span class="sm-foot-hint sm-pad-only">${padGlyph('dpad', isPS)}<span>${t('Nawigacja')}</span></span>
          <span class="sm-foot-hint sm-pad-only">${padGlyph('a', isPS)}<span>${t('Wybierz')}</span></span>
        </footer>
      </aside>

      <div class="sm-version" title="${escapeHtml(APP_BUILD ? t('Wersja {v} (build {b})', { v: APP_VERSION, b: APP_BUILD }) : t('Wersja {v}', { v: APP_VERSION }))}">v${escapeHtml(APP_VERSION)}${
        APP_BUILD ? `<span class="sm-version-build">${escapeHtml(APP_BUILD)}</span>` : ''
      }</div>
      <div class="sm-pwa-note" data-pwa-slot="note"></div>

      ${controlsHtml}
    `;
    this._syncPwa();
  }

  /** Fills the PWA slots (tool bar + bottom-right) without re-rendering the whole screen. */
  _syncPwa() {
    if (!this.visible) return;
    const { canInstall, iosHint, installed, updateReady } = this.pwa || {};
    const installSlot = this.el.querySelector('[data-pwa-slot="install"]');
    if (installSlot) {
      installSlot.innerHTML =
        canInstall && !installed
          ? `<button type="button" class="sm-tool-btn sm-install-btn" data-action="install" title="${t('Dodaj grę do ekranu początkowego / pulpitu')}">${icon('install')}<span>${t('Zainstaluj grę')}</span></button>`
          : '';
    }
    const noteSlot = this.el.querySelector('[data-pwa-slot="note"]');
    if (noteSlot) {
      const parts = [];
      if (updateReady) {
        parts.push(
          `<button type="button" class="sm-update-btn" data-action="update" title="${t('Wczytaj nową wersję gry')}">${icon('rematch')}<span>${t('Nowa wersja – odśwież')}</span></button>`
        );
      }
      if (iosHint && !installed && !canInstall) {
        parts.push(
          `<span class="sm-ios-hint" role="note">${icon('share')}<span><b>${t('Zainstaluj grę:')}</b> ${t('Udostępnij → Do ekranu początkowego')}</span></span>`
        );
      }
      noteSlot.innerHTML = parts.join('');
    }
  }

  dispose() {
    this._unsubPwa?.();
    clearTimeout(this._enterTimer);
    this.el.removeEventListener('click', this._onClick);
    window.removeEventListener('keydown', this._onKeyDown);
    this.el.remove();
  }
}
