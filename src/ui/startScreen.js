// StartScreen — the main menu, laid out like a console sports game's mode select:
//   left:   the brand, then the focused mode in big type (kicker, title, description, its info)
//   right:  a big live 3D Ángel Rodado in the Wisła red kit (src/ui/liveMinifig.js, 'hero' framing) in
//           front of Wisła-coloured graphics: red / white / blue shards, a turning white star, his number
//   bottom: a row of mode tiles (the focused one red); arrows / WSAD, mouse hover, pad d-pad move the focus
//   1. WIŚLACKI MECZ      (friendly 6v6 squad selection -> DraftScreen)
//   2. TWIERDZA REYMONTA  (17-match home ladder -> FortressScreen)
//   3. GRA ONLINE         (1v1 online hub)
//   4. ZASADY             (how a match goes, the rules, the Super Moce and how they charge)
//   5. STEROWANIE         (keyboard + Xbox/PlayStation controls reference modal)
// The backdrop + hero live in a persistent layer (the minifig canvas survives re-renders); the menu markup is
// rebuilt by render(). No live minifigs (weak device, ?minifigs=off): his portrait photo stands in.
import './startScreen.css';
import { WISLA_CREST_URL, escapeHtml, icon, keyCap, padGlyph } from './playerHelpers.js';
import { renderControlsTableHtml } from './controlsReference.js';
import { mountLiveMinifig } from './liveMinifig.js';
import { isSantaSeason } from '../scene/santaHat.js';
import { applyUpdate, promptInstall, subscribePwa } from '../pwa/pwa.js';
import { t, LANG, setLang } from '../i18n.js';

// game version, bottom-right (vite.config.js: package.json "version" + the commit it was built from)
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const APP_BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '';

const COARSE = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
const REDUCED = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const HERO_CELEBRATE_EVERY = 12; // s between the hero's own celebrations (keepy-uppies come in between)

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
    kicker: t('Mecz towarzyski'),
    sub: t('Mecz towarzyski 6 na 6 · wybierz składy Czerwonych i Niebieskich'),
    icon: 'ball',
    disabled: false,
  },
  {
    id: 'fortress',
    label: t('TWIERDZA REYMONTA'),
    kicker: t('Wyzwanie'),
    sub: t('17 meczów u siebie · jedna porażka kończy serię'),
    icon: 'tower',
    disabled: false,
  },
  {
    id: 'online',
    label: t('GRA ONLINE'),
    kicker: t('Multiplayer'),
    sub: t('Mecze 1v1 przez internet · pokoje na link, szybki mecz i Super Moce PvP'),
    badge: '1v1 PvP',
    icon: 'globe',
    disabled: false,
  },
  {
    id: 'rules',
    label: t('ZASADY'),
    kicker: t('Jak grać'),
    sub: t('Przebieg meczu, przepisy, Super Moce i to, jak się ładują'),
    icon: 'book',
    disabled: false,
  },
  {
    id: 'controls',
    label: t('STEROWANIE'),
    kicker: t('Pomoc'),
    sub: t('Klawiatura, pad Xbox / PlayStation i zagrania specjalne'),
    icon: 'pad',
    disabled: false,
  },
];

/** ZASADY: the rules card (facts from src/game: matchEngine, fouls, varCore, superShot, superTackle, ...). */
function renderRulesHtml() {
  const sec = (ico, title, items) => `
    <section class="sm-rules-sec">
      <h3>${icon(ico)}${title}</h3>
      <ul>${items.map((s) => `<li>${s}</li>`).join('')}</ul>
    </section>`;
  const power = (title, fill, use) => `
    <div class="sm-power">
      <h4>${title}</h4>
      <p class="sm-power-fill">${fill}</p>
      <p>${use}</p>
    </div>`;
  return `
    ${sec('ball', t('Mecz'), [
      t('<b>6 na 6</b>: bramkarz i pięciu zawodników z pola. Grasz zawodnikiem z piłką albo tym, który jest najbliżej niej; bramkarzem tylko wtedy, gdy ma piłkę.'),
      t('<b>Dwie połowy</b> po 1, 2 albo 3 minuty (do wyboru przy składach); zegar na ekranie liczy do 90 minut. Po przerwie drużyny zmieniają strony.'),
      t('Mecz zaczynają <b>Czerwoni</b>, po golu wznawia drużyna, która straciła bramkę. Wygrywa ta, która strzeli więcej goli.'),
      t('<b>Remis</b>: w meczu towarzyskim rzuty karne (albo remis, jeśli je wyłączysz). W Twierdzy i online: złota bramka (pierwszy gol kończy mecz), potem karne.'),
    ])}
    ${sec('warn', t('Przepisy'), [
      t('<b>Nie ma spalonego.</b> Są auty, rzuty rożne, rzuty od bramki i rzuty wolne (blisko bramki z murem).'),
      t('<b>Faul</b> to wejście w nogi przed piłką, zwłaszcza od tyłu. Wślizg jest groźniejszy niż zwykły odbiór; ostrzeżenie <b>OD TYŁU!</b> mówi, że ryzykujesz.'),
      t('Faul w polu karnym to <b>rzut karny</b>. Żółta kartka za brutalny wślizg od tyłu albo kolejne faule, czerwona za drugą żółtą: drużyna gra w osłabieniu.'),
      t('<b>Klockowy VAR</b> sprawdza część karnych: może je podtrzymać, odwołać albo ukarać symulację.'),
      t('<b>Zwarcie</b> po ostrym faulu: przytrzymaj Podanie, żeby uspokoić (bez kartek), albo wciskaj w rytm, żeby odepchnąć (żółta kartka, ale +1 tarcza Super Odbioru).'),
    ])}
    <section class="sm-rules-sec">
      <h3>${icon('bolt')}${t('Super Moce')}</h3>
      <div class="sm-rules-powers">
        ${power(
          t('Super strzał'),
          t('<b>3 gwiazdki.</b> +1 za każdą piłkę odebraną wślizgiem, odbiorem albo przechwytem.'),
          t('Z piłką do 30 m od bramki przytrzymaj Strzał do pełna, wyceluj i potwierdź drugim wciśnięciem; styl wybierasz S / A / W. Trzeci super strzał w meczu budzi <b>LEGENDĘ</b>.')
        )}
        ${power(
          t('Hiper strzał'),
          t('Wymaga <b>3 gwiazdek</b> Super strzału (online bez gwiazdek).'),
          t('Gdy górna piłka spada pod bramką, pojawia się pierścień: wciśnij Strzał w idealnym momencie. Przewrotka, nożyce, wolej albo główka.')
        )}
        ${power(
          t('Super odbiór'),
          t('<b>3 tarcze.</b> +1 za 3 podania z rzędu, +1 za zwód, który minie rywala, +1 za mocny strzał.'),
          t('Blisko rywala z piłką: zawsze czysty odbiór bez faulu, chwila przyspieszenia do kontry i +1 gwiazdka Super strzału.')
        )}
        ${power(
          t('Super obrona'),
          t('<b>3 gwiazdki bramkarza.</b> +1 za każdą obronę.'),
          t('Gdy rywal odpala super strzał, a Twój bramkarz ma komplet, trafiaj w pierścień. Bez gwiazdek taki strzał prawie zawsze wpada.')
        )}
        ${power(
          t('Doping'),
          t('Rośnie za zwody, odbiory, przechwyty, obrony, strzały, klepki i gole; powoli opada, a gol rywala go zbija.'),
          t('Pełny pasek: kibice niosą drużynę, przez 7 sekund wszyscy biegają szybciej i szybciej łapią oddech.')
        )}
      </div>
    </section>
    ${sec('pad', t('Warto wiedzieć'), [
      t('<b>Strzał</b>: przytrzymaj i puść w zielonym polu (<b>IDEALNIE!</b>); za długo = nad bramką. Wciśnij wcześniej, gdy piłka do Ciebie leci, a uderzysz z pierwszej piłki lub z woleja.'),
      t('<b>Sprint</b> zużywa kondycję. <b>Klepka</b>: przytrzymaj Podanie albo podaj w sprincie. Zwody mijają obrońców.'),
      t('<b>Taktyka</b> w trakcie meczu: normalnie, wysoki pressing, kontratak albo autobus pod bramką.'),
      t('<b>Pogoda</b>: w deszczu piłka ucieka dalej, a bramkarze gorzej łapią; na śniegu piłka zwalnia, a zawodnicy wolniej się rozpędzają.'),
    ])}
    ${sec('tower', t('Twierdza Reymonta'), [
      t('17 meczów u siebie z klubami w losowej kolejności. <b>Jedna porażka kończy serię.</b>'),
      t('Remisu nie ma: złota bramka, potem karne. Wyjście z meczu liczy się jak porażka.'),
      t('Pamiętamy obecną serię, rekord i komplet 17/17.'),
    ])}
    ${sec('globe', t('Gra online'), [
      t('Mecz 1 na 1; długość połowy, pogodę, złotą bramkę i karne ustawia gospodarz pokoju.'),
      t('Super Moce działają tak samo dla obu graczy. Rozłączenie na 15 sekund to walkower.'),
    ])}`;
}

const STAR_PATH = 'M0 -90 L20.2 -27.8 L85.6 -27.8 L32.7 10.6 L52.9 72.8 L0 34.4 L-52.9 72.8 L-32.7 10.6 L-85.6 -27.8 L-20.2 -27.8 Z';

/** Wisła-coloured shards behind the hero (deterministic, generated once): slanted strokes with ragged ends. */
const SHARDS_SVG = (() => {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const COLORS = [
    ['#c8102e', 0.34],
    ['#ffffff', 0.22],
    ['#2f6bff', 0.26],
    ['#8fb4ff', 0.1],
    ['#ff4a5f', 0.08],
  ];
  const pick = () => {
    let r = rnd();
    for (const [c, w] of COLORS) {
      if ((r -= w) <= 0) return c;
    }
    return COLORS[0][0];
  };
  // two diagonal bands (upper left behind the head, lower right by the hip) plus a few loose ones
  const bands = [
    { x0: 120, y0: 120, x1: 640, y1: 430, n: 16 },
    { x0: 430, y0: 520, x1: 960, y1: 900, n: 15 },
    { x0: 40, y0: 420, x1: 980, y1: 980, n: 9 },
  ];
  const out = [];
  let i = 0;
  for (const b of bands) {
    for (let k = 0; k < b.n; k++, i++) {
      const cx = b.x0 + rnd() * (b.x1 - b.x0);
      const cy = b.y0 + rnd() * (b.y1 - b.y0);
      const len = 50 + rnd() * 190;
      const th = 8 + rnd() * 26;
      const a = ((-58 + (rnd() - 0.5) * 18) * Math.PI) / 180;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const nx = -uy;
      const ny = ux;
      const h = len / 2;
      const j1 = (rnd() - 0.5) * th * 1.6;
      const j2 = (rnd() - 0.5) * th * 1.6;
      const pts = [
        [cx - ux * h + nx * th * 0.5 + ux * j1, cy - uy * h + ny * th * 0.5 + uy * j1],
        [cx + ux * h + nx * th * 0.5, cy + uy * h + ny * th * 0.5],
        [cx + ux * (h + j2) - nx * th * 0.5, cy + uy * (h + j2) - ny * th * 0.5],
        [cx - ux * h - nx * th * 0.5, cy - uy * h - ny * th * 0.5],
      ]
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ');
      const op = (0.5 + rnd() * 0.5).toFixed(2);
      const dx = ((rnd() - 0.5) * 18).toFixed(1);
      const dy = ((rnd() - 0.5) * 18).toFixed(1);
      out.push(
        `<polygon points="${pts}" fill="${pick()}" opacity="${op}" style="--d:${(-rnd() * 7).toFixed(2)}s;--dx:${dx}px;--dy:${dy}px;--i:${i}"/>`
      );
    }
  }
  return `<svg class="sm-hero-shards" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${out.join('')}</svg>`;
})();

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
      heroPlayer = null,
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
    this.heroPlayer = heroPlayer;

    this.visible = false;
    this.controlsOpen = false;
    this.rulesOpen = false;
    this.stadiumPeek = false;
    this.focusIndex = 0; // index into enabled items
    this.gamepadInfo = { connected: false, isPlayStation: false, shortName: '' };
    this._enterTimer = null;
    this.hero = null;
    this._heroTimer = null;
    this._parallaxRaf = 0;

    this.el = document.createElement('div');
    this.el.id = 'start-layer';
    this.el.className = 'sm-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Menu główne'));
    this.parent.appendChild(this.el);

    // persistent backdrop + hero (outside the re-rendered markup, so the live minifig keeps running)
    this.bgEl = document.createElement('div');
    this.bgEl.className = 'sm-bg';
    this.bgEl.innerHTML = this._backdropHtml();
    this.el.appendChild(this.bgEl);
    this.figEl = this.bgEl.querySelector('.sm-hero-fig');
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'sm-ui';
    this.el.appendChild(this.uiEl);

    this._onClick = this._onClick.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerOver = this._onPointerOver.bind(this);
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('pointermove', this._onPointerMove);
    this.el.addEventListener('pointerover', this._onPointerOver);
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
    this.rulesOpen = false;
    this.stadiumPeek = false;
    this.el.classList.remove('hidden', 'is-stadium-peek');
    if (animate) {
      this.el.classList.add('is-entering');
      clearTimeout(this._enterTimer);
      this._enterTimer = setTimeout(() => this.el?.classList.remove('is-entering'), 1300);
    }
    this._ensureHero();
    this._scheduleHeroCelebration();
    this.render();
  }

  hide() {
    this.visible = false;
    this.controlsOpen = false;
    this.rulesOpen = false;
    clearTimeout(this._heroTimer);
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

  openRules() {
    if (!this.visible) return;
    this.rulesOpen = true;
    this.render();
  }

  closeRules() {
    if (!this.rulesOpen) return;
    this.rulesOpen = false;
    this.render();
  }

  /** Arrows / d-pad scroll the open rules card. */
  _scrollRules(dir) {
    const body = this.uiEl.querySelector('.sm-rules-card .sm-controls-body');
    body?.scrollBy({ top: dir * 140, behavior: REDUCED ? 'auto' : 'smooth' });
  }

  // ---- the hero ----
  _ensureHero() {
    if (this.hero || !this.heroPlayer || !this.figEl) return;
    this.hero = mountLiveMinifig(this.figEl, {
      player: this.heroPlayer,
      team: 'red',
      framing: 'hero',
      fps: 45,
      idleFps: 30,
      clickable: true,
      maxTile: COARSE ? 900 : 1400,
      hat: isSantaSeason() ? 'santa' : '', // 3-26 December: in a glittering Santa hat
      label: t('Ángel Rodado: kliknij, a się ucieszy'),
    });
    this.bgEl.classList.toggle('has-live-hero', Boolean(this.hero));
  }

  _scheduleHeroCelebration() {
    clearTimeout(this._heroTimer);
    if (REDUCED) return;
    this._heroTimer = setTimeout(() => {
      if (!this.visible) return;
      if (!this.controlsOpen && !this.rulesOpen && !this.stadiumPeek && document.visibilityState !== 'hidden') {
        this.hero?.celebrate?.(undefined, { sound: false });
      }
      this._scheduleHeroCelebration();
    }, HERO_CELEBRATE_EVERY * 1000);
  }

  _backdropHtml() {
    const base = import.meta.env.BASE_URL;
    const p = this.heroPlayer;
    const num = escapeHtml(String(p?.num || '9'));
    const photo = p?.portraitRed ? `${base}${String(p.portraitRed).replace(/^\.\//, '')}` : '';
    return `
      <div class="sm-bg-base"></div>
      <div class="sm-bg-flare sm-bg-flare-a"></div>
      <div class="sm-bg-flare sm-bg-flare-b"></div>
      <div class="sm-bg-beams"></div>
      <div class="sm-hero">
        <div class="sm-hero-fx">
          <div class="sm-hero-plate"></div>
          ${SHARDS_SVG}
          <svg class="sm-hero-star" viewBox="-100 -104 200 200" aria-hidden="true"><path d="${STAR_PATH}" /></svg>
          <span class="sm-hero-num">${num}</span>
        </div>
        <div class="sm-hero-fig">
          ${photo ? `<img class="sm-hero-photo" src="${photo}" alt="" decoding="async" />` : ''}
        </div>
        <div class="sm-hero-tag"><b>${num}</b><span>${escapeHtml(p?.surname || 'RODADO')}</span></div>
      </div>
      <div class="sm-bg-scrim"></div>
      <div class="sm-bg-floor"></div>`;
  }

  // ---- input ----
  _onPointerMove(e) {
    if (REDUCED || COARSE || this._parallaxRaf) return;
    const x = e.clientX / Math.max(1, window.innerWidth) - 0.5;
    const y = e.clientY / Math.max(1, window.innerHeight) - 0.5;
    this._parallaxRaf = requestAnimationFrame(() => {
      this._parallaxRaf = 0;
      this.el.style.setProperty('--px', x.toFixed(3));
      this.el.style.setProperty('--py', y.toFixed(3));
    });
  }

  /** Mouse over a tile focuses it (like the d-pad does). */
  _onPointerOver(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const tile = e.target.closest?.('[data-menu-id]');
    if (!tile) return;
    const idx = this._enabledItems().findIndex((i) => i.id === tile.dataset.menuId);
    if (idx >= 0 && idx !== this.focusIndex) {
      this.focusIndex = idx;
      this._syncFocus();
    }
  }

  _activate(id) {
    if (id === 'friendly') {
      this.onFriendly?.();
    } else if (id === 'fortress') {
      this.onFortress?.();
    } else if (id === 'online') {
      this.onOnline?.();
    } else if (id === 'rules') {
      this.openRules();
    } else if (id === 'controls') {
      this.openControls();
    }
  }

  _moveFocus(delta) {
    const enabled = this._enabledItems();
    if (!enabled.length) return;
    this.focusIndex = (this.focusIndex + delta + enabled.length) % enabled.length;
    this._syncFocus();
  }

  _syncFocus() {
    const enabled = this._enabledItems();
    const activeId = enabled[this.focusIndex]?.id;
    this.uiEl.querySelectorAll('.sm-tile').forEach((btn) => {
      btn.classList.toggle('is-focused', btn.dataset.menuId === activeId);
    });
    const focus = this.uiEl.querySelector('.sm-focus');
    if (focus) {
      focus.innerHTML = this._focusHtml(enabled[this.focusIndex]);
      // replay the little entrance on every change
      focus.classList.remove('is-swap');
      void focus.offsetWidth;
      focus.classList.add('is-swap');
    }
  }

  _onClick(e) {
    const target = e.target.closest('[data-action], [data-menu-id]');
    if (!target) {
      if (e.target.classList.contains('sm-controls-backdrop')) {
        if (this.controlsOpen) this.closeControls();
        else if (this.rulesOpen) this.closeRules();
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
    if (action === 'close-rules') {
      this.closeRules();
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
      if (idx === -1) return;
      if (idx !== this.focusIndex) {
        this.focusIndex = idx;
        this._syncFocus();
      }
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

    if (this.rulesOpen) {
      if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'Enter') {
        e.preventDefault();
        this.closeRules();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        this._scrollRules(e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1);
      }
      return;
    }

    if (e.code === 'KeyL') {
      e.preventDefault();
      setLang(LANG === 'pl' ? 'en' : 'pl');
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      this._moveFocus(1);
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowUp' || e.code === 'KeyW') {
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
    if (this.rulesOpen) {
      if (nav.cancel || nav.confirm || nav.start) this.closeRules();
      else if (nav.dy) this._scrollRules(Math.sign(nav.dy));
      return;
    }
    if (nav.dx) {
      this._moveFocus(Math.sign(nav.dx));
    } else if (nav.dy) {
      this._moveFocus(Math.sign(nav.dy));
    } else if (nav.confirm || nav.start) {
      const active = this._enabledItems()[this.focusIndex];
      if (active) this._activate(active.id);
    }
  }

  // ---- markup ----
  _badgeFor(item) {
    if (item.id === 'fortress') {
      if (this.fortressBadge) return t('Seria {s}', { s: this.fortressBadge });
      if (this.fortressRecord > 0) return t('Rekord {n}/17', { n: this.fortressRecord });
      return '';
    }
    return item.badge || '';
  }

  /** The focused mode, big: kicker, title, description and a line of its own. */
  _focusHtml(item) {
    if (!item) return '';
    let extra = '';
    if (item.id === 'friendly') {
      extra = `
        <div class="sm-focus-vs">
          <span class="sm-team is-red">${t('Czerwoni')}</span>
          <i>vs</i>
          <span class="sm-team is-blue">${t('Niebiescy')}</span>
          <span class="sm-focus-chip">6 × 6</span>
        </div>`;
    } else if (item.id === 'fortress') {
      const cur = parseInt(String(this.fortressBadge).split('/')[0], 10) || 0;
      const best = this.fortressRecord || 0;
      const segs = Array.from({ length: 17 }, (_, i) => {
        const cls = i < cur ? 'is-won' : i < best ? 'is-best' : '';
        return `<i class="${cls}"></i>`;
      }).join('');
      extra = `
        <div class="sm-focus-ladder">
          <div class="sm-ladder-head">
            <span>${cur ? t('Seria {s}', { s: `${cur}/17` }) : t('Bez aktywnej serii')}</span>
            <span class="sm-ladder-best">${t('Rekord {n}/17', { n: best })}</span>
          </div>
          <div class="sm-ladder-bar" aria-hidden="true">${segs}</div>
        </div>`;
    } else if (item.id === 'online') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip is-live">1v1 PvP</span><span class="sm-focus-note">${t('Pokój na link albo szybki mecz')}</span></div>`;
    } else if (item.id === 'rules') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">${t('Przepisy')}</span><span class="sm-focus-chip is-live">${t('Super Moce')}</span><span class="sm-focus-chip">${t('Twierdza')}</span></div>`;
    } else if (item.id === 'controls') {
      extra = `<div class="sm-focus-vs"><span class="sm-focus-chip">${t('Klawiatura')}</span><span class="sm-focus-chip">Xbox</span><span class="sm-focus-chip">PlayStation</span></div>`;
    }
    return `
      <p class="sm-focus-kicker">${escapeHtml(item.kicker || '')}</p>
      <h1 class="sm-focus-title">${escapeHtml(item.label)}</h1>
      <p class="sm-focus-desc">${escapeHtml(item.sub)}</p>
      ${extra}`;
  }

  render() {
    if (!this.visible) return;
    const base = import.meta.env.BASE_URL;
    const enabled = this._enabledItems();
    const active = enabled[this.focusIndex] || enabled[0];
    const isPS = this.gamepadInfo.isPlayStation;
    const padConnected = this.gamepadInfo.connected;

    const tilesHtml = MENU_ITEMS.map((item, idx) => {
      const badge = this._badgeFor(item);
      const focused = !item.disabled && item.id === active?.id;
      return `
        <button
          type="button"
          class="sm-tile${focused ? ' is-focused' : ''}"
          data-menu-id="${item.id}"
          style="--i:${idx}"
          ${item.disabled ? 'disabled aria-disabled="true"' : ''}
        >
          <span class="sm-tile-label">${escapeHtml(item.label)}</span>
          ${badge ? `<span class="sm-tile-badge">${escapeHtml(badge)}</span>` : ''}
          <span class="sm-tile-ico" aria-hidden="true">${icon(item.icon)}</span>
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

    const rulesHtml = this.rulesOpen
      ? `
        <div class="sm-controls-backdrop" role="dialog" aria-modal="true" aria-labelledby="sm-rules-title">
          <div class="sm-controls-card sm-rules-card">
            <header class="sm-controls-head">
              <div class="sm-controls-title-wrap">
                ${icon('book')}
                <h2 class="sm-controls-title" id="sm-rules-title">${t('Zasady gry')}</h2>
              </div>
              <button type="button" class="sm-controls-close" data-action="close-rules">
                <span>${t('Zamknij')}</span>
                ${padConnected ? padGlyph('b', isPS) : keyCap('Esc')}
              </button>
            </header>
            <div class="sm-controls-body sm-rules-body" tabindex="0">${renderRulesHtml()}</div>
          </div>
        </div>`
      : '';

    this.el.classList.toggle('has-pad', padConnected);
    this.el.classList.toggle('is-stadium-peek', this.stadiumPeek);

    this.uiEl.innerHTML = `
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

      <header class="sm-brand">
        <img class="sm-crest" src="${WISLA_CREST_URL}" alt="" width="1200" height="1706" decoding="async" />
        <img
          class="sm-logo"
          src="${base}assets/brand/logo-hej-wisla-gooool.webp"
          alt="Hej Wisła GOOOL!"
          width="1600"
          height="925"
          decoding="async"
        />
        <span class="sm-kicker">${t('Stadion im. Henryka Reymana · 6 na 6')}</span>
      </header>

      <section class="sm-focus" aria-live="polite">${this._focusHtml(active)}</section>

      <nav class="sm-tiles" aria-label="${t('Tryby gry')}">
        ${tilesHtml}
      </nav>

      <footer class="sm-foot">
        <span class="sm-foot-hint sm-kb-only">${keyCap('left')}${keyCap('right')}<span>${t('Nawigacja')}</span></span>
        <span class="sm-foot-hint sm-kb-only">${keyCap('Enter')}<span>${t('Wybierz')}</span></span>
        <span class="sm-foot-hint sm-pad-only">${padGlyph('dpad', isPS)}<span>${t('Nawigacja')}</span></span>
        <span class="sm-foot-hint sm-pad-only">${padGlyph('a', isPS)}<span>${t('Wybierz')}</span></span>
      </footer>

      <div class="sm-version" title="${escapeHtml(APP_BUILD ? t('Wersja {v} (build {b})', { v: APP_VERSION, b: APP_BUILD }) : t('Wersja {v}', { v: APP_VERSION }))}">v${escapeHtml(APP_VERSION)}${
        APP_BUILD ? `<span class="sm-version-build">${escapeHtml(APP_BUILD)}</span>` : ''
      }</div>
      <div class="sm-pwa-note" data-pwa-slot="note"></div>

      ${controlsHtml}
      ${rulesHtml}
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
    clearTimeout(this._heroTimer);
    if (this._parallaxRaf) cancelAnimationFrame(this._parallaxRaf);
    this.hero?.destroy?.();
    this.hero = null;
    this.el.removeEventListener('click', this._onClick);
    this.el.removeEventListener('pointermove', this._onPointerMove);
    this.el.removeEventListener('pointerover', this._onPointerOver);
    window.removeEventListener('keydown', this._onKeyDown);
    this.el.remove();
  }
}
