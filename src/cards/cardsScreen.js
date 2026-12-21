// OSIĄGNIĘCIA: the WISŁA CARDS screen behind the start menu's gold tile.
//
//   stage   (a sealed pack is waiting) the Wisła Cards pack opening as it is in its own app (cardsStage.js):
//           the pack drops in, a tap / Enter / A tears it open, the card flies out and spins, another tap puts it in
//           the album (it flies into the KOLEKCJA button). The next sealed pack follows; after the last one the album.
//   album   every card of the set (catalog.js): the ones opened as their pictures (a tap shows the card in 3D), the
//           sealed ones as a gold NOWA KARTA pack (a tap opens it), the rest dark with what earns them.
//   inspect one card from the album in 3D: turn it, zoom it; Esc / B / WRÓĆ DO KOLEKCJI goes back.
// The frame (top bar, album, hints) is the game's own broadcast look; the cards and the pack stay the set's.
// A pack torn open counts as collected even if the player leaves before the card reaches the album.
// No WebGL 2: the album alone, and a sealed pack goes straight into it.
import './cardsScreen.css';
import { CARDS, CARD_BY_ID, cardRule, rarityName } from './catalog.js';
import { cardProgress } from './cardProgress.js';
import { escapeHtml, icon, keyCap, padGlyph } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

const asset = (path) => `${import.meta.env.BASE_URL}assets/wislacards/${path}`;

export const CROWN_SVG =
  '<svg class="wc-crown-svg" viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="M5.5 16.5l9.6 8.8L24 11.2l8.9 14.1 9.6-8.8-3.3 18.3H8.8Z"/><circle fill="currentColor" cx="5.5" cy="14" r="3.4"/><circle fill="currentColor" cx="24" cy="8.4" r="3.4"/><circle fill="currentColor" cx="42.5" cy="14" r="3.4"/><path fill="currentColor" d="M8.6 37.6h30.8v4.9H8.6Z"/></svg>';

const SECTIONS = [
  { rarity: 'base', title: () => t('Kadra Wisły'), note: () => t('Gol tym zawodnikiem w meczu') },
  { rarity: 'golden', title: () => t('Golden'), note: () => t('Gol z konkretnym rywalem') },
  { rarity: 'silver', title: () => t('Silver · Legenda'), note: () => t('Gol Kazimierza Kmiecika, Henryka Reymana albo Kuby Błaszczykowskiego') },
];

export class CardsScreen {
  constructor(parent, { onBack } = {}) {
    this.onBack = onBack;
    this.visible = false;
    this.mode = 'idle'; // 'loading' | 'stage' | 'album' | 'inspect'
    this.stage = null;
    this._stagePromise = null;
    this.noWebgl = false;
    this.albumFocus = 0;
    this.flashId = null; // the card just collected: it glints in the album
    this.isPlayStation = false;

    this.el = document.createElement('div');
    this.el.className = 'wc-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Osiągnięcia: Wisła Cards'));
    this.el.innerHTML = `
      <canvas class="wc-stage" aria-label="${t('Paczka z kartą Wisły Kraków. Enter otwiera paczkę, strzałki ją obracają.')}"></canvas>
      <div class="wc-vignette" aria-hidden="true"></div>
      <header class="wc-top">
        <button type="button" class="wc-btn wc-back" data-action="back">${icon('back')}<span data-el="back-label">${t('Menu')}</span>${keyCap('Esc')}</button>
        <div class="wc-brand">
          <span class="wc-crown">${CROWN_SVG}</span>
          <span class="wc-brand-text"><span class="wc-kicker">${t('Osiągnięcia')}</span><span class="wc-title">Wisła Cards</span></span>
        </div>
        <button type="button" class="wc-btn wc-album-btn" data-action="album"><span>${t('Kolekcja')}</span><b data-el="count">0/0</b></button>
      </header>
      <div class="wc-packs" data-el="packs" aria-hidden="true"></div>
      <p class="wc-hint" data-el="hint"></p>
      <footer class="wc-foot" data-el="foot"></footer>
      <div class="wc-loading" data-el="loading" hidden><span class="wc-crown wc-spin">${CROWN_SVG}</span><p>${t('Ładuję Wisła Cards…')}</p></div>
      <section class="wc-album" data-el="album" hidden aria-labelledby="wc-album-title"></section>
      <p class="wc-sr" data-el="announcer" aria-live="polite"></p>`;
    parent.appendChild(this.el);

    this.els = {};
    for (const n of this.el.querySelectorAll('[data-el]')) this.els[n.dataset.el] = n;
    this.canvas = this.el.querySelector('.wc-stage');
    this.topEl = this.el.querySelector('.wc-top');
    this.albumBtn = this.el.querySelector('.wc-album-btn');

    this._onClick = this._onClick.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this.el.addEventListener('click', this._onClick);
    window.addEventListener('keydown', this._onKeyDown);
    // a long surname (BŁASZCZYKOWSKI) is one word that can't wrap: shrink it to the card's width
    this._fitRaf = 0;
    this._onResizeFit = () => {
      cancelAnimationFrame(this._fitRaf);
      this._fitRaf = requestAnimationFrame(() => this._fitLockNames());
    };
    window.addEventListener('resize', this._onResizeFit);
    cardProgress.onChange(() => {
      if (this.visible) this._syncTop();
    });
    // Debug (?debug=1): window.__cards.grant('golden-marc-carbo') earns a card without the goal; state() reads it
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__cards = {
        grant: (id) => cardProgress.grant(id),
        reset: () => cardProgress.reset(),
        state: () => ({ mode: this.mode, stage: this.stage?.state || null, packs: cardProgress.packCount, owned: cardProgress.ownedCount }),
        self: this,
      };
    }
  }

  // ---------- show / hide ----------

  show() {
    this.visible = true;
    this.el.classList.remove('hidden');
    this._syncTop();
    this._syncFoot();
    if (cardProgress.packCount) this._toStage(cardProgress.nextPack());
    else this._openAlbum();
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    this._settleOpenPack();
    this.stage?.clear();
    this.stage?.stop();
    this.el.classList.add('hidden');
    this.mode = 'idle';
  }

  /** A pack torn open is the player's even if they leave before tapping the card. */
  _settleOpenPack() {
    const s = this.stage;
    const card = s?.pendingCard;
    if (card && s.state !== 'pack' && s.state !== 'dropping' && s.state !== 'idle') cardProgress.collect(card.id);
  }

  setPadInfo(info) {
    this.isPlayStation = Boolean(info?.isPlayStation);
    this.el.classList.toggle('has-pad', Boolean(info?.connected));
    if (this.visible) this._syncFoot();
  }

  // ---------- the 3D stage ----------

  async _ensureStage() {
    if (this.stage || this.noWebgl) return this.stage;
    if (!this._stagePromise) {
      this._stagePromise = import('./cardsStage.js')
        .then(({ createCardsStage }) =>
          createCardsStage(this.canvas, {
            hint: (text, o) => this._hint(text, o),
            announce: (text) => {
              this.els.announcer.textContent = text;
            },
            insets: () => this._insets(),
            collectTarget: () => this.albumBtn.getBoundingClientRect(),
            onCollected: (card) => this._collected(card),
            onPackReady: () => this._syncFoot(),
            onError: () => this._loadError(),
          })
        )
        .then((stage) => {
          this.stage = stage;
          return stage;
        })
        .catch((e) => {
          console.warn('[cards] no 3D stage:', e);
          this.noWebgl = true;
          return null;
        });
    }
    return this._stagePromise;
  }

  _insets() {
    const top = this.topEl.getBoundingClientRect().bottom + 30; // + the pack counter under the bar
    // the hint sits above the key hints; on a phone they are hidden (no keyboard) and their box is all zeros, which
    // once read as a bottom bar taller than the screen: the pack and the card shrank to nothing, off the top
    const foot = this.els.foot.getBoundingClientRect();
    const footTop = foot.height > 0 ? foot.top : window.innerHeight;
    const bottom = window.innerHeight - footTop + 52;
    // never more than half the screen for the bars together, whatever the layout reports
    const room = window.innerHeight * 0.5;
    const t = Math.max(56, top);
    const b = Math.max(60, bottom);
    const k = t + b > room ? room / (t + b) : 1;
    return { top: t * k, bottom: b * k };
  }

  async _toStage(card) {
    if (!card) return this._openAlbum();
    this._closeAlbum();
    this.mode = 'loading';
    this.els.loading.hidden = Boolean(this.stage);
    const stage = await this._ensureStage();
    this.els.loading.hidden = true;
    if (!this.visible) return;
    if (!stage) {
      // no 3D: the sealed packs go straight into the album
      for (let c = cardProgress.nextPack(); c; c = cardProgress.nextPack()) cardProgress.collect(c.id);
      this.flashId = card.id;
      this._openAlbum();
      return;
    }
    this.mode = 'stage';
    stage.start();
    stage.relayout();
    this._syncTop();
    this._syncFoot();
    stage.spawnPack(card);
  }

  _collected(card) {
    cardProgress.collect(card.id);
    this.albumBtn.classList.remove('is-bump');
    void this.albumBtn.offsetWidth;
    this.albumBtn.classList.add('is-bump');
    this.flashId = card.id;
    const next = cardProgress.nextPack();
    if (next) this._toStage(next);
    else setTimeout(() => this.visible && this.mode === 'stage' && this._openAlbum(), 380);
  }

  _loadError() {
    this._hint(t('Nie udało się wczytać karty. Sprawdź połączenie i spróbuj ponownie.'));
  }

  _hint(text, { overCard = false } = {}) {
    const el = this.els.hint;
    if (text) el.textContent = text;
    el.classList.toggle('is-on', Boolean(text));
    el.classList.toggle('is-over-card', Boolean(text) && overCard);
  }

  // ---------- album ----------

  _openAlbum() {
    this.mode = 'album';
    this.stage?.clear();
    this.stage?.stop();
    this._hint(null);
    this.els.album.innerHTML = this._albumHtml();
    this.els.album.hidden = false;
    this.el.classList.add('is-album');
    this._fitLockNames();
    document.fonts?.ready?.then(() => this._fitLockNames());
    const slots = this._slots();
    const flash = this.flashId ? slots.findIndex((s) => s.dataset.card === this.flashId) : -1;
    const firstPack = slots.findIndex((s) => s.classList.contains('is-pack'));
    this.albumFocus = flash >= 0 ? flash : firstPack >= 0 ? firstPack : Math.min(this.albumFocus, slots.length - 1);
    this._syncAlbumFocus(false);
    if (flash >= 0) slots[flash].scrollIntoView?.({ block: 'center' });
    this.flashId = null;
    this._syncTop();
    this._syncFoot();
  }

  /** Shrink a locked card's surname that is wider than its card (the CSS size suits short names). */
  _fitLockNames() {
    if (this.mode !== 'album' || this.els.album.hidden) return;
    for (const label of this.els.album.querySelectorAll('.wc-lock-name')) {
      label.style.fontSize = '';
      const slot = label.parentElement;
      const cs = getComputedStyle(slot);
      const room = slot.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const need = label.scrollWidth;
      if (room <= 0 || need <= room + 1) continue;
      const size = parseFloat(getComputedStyle(label).fontSize) || 0;
      if (size > 0) label.style.fontSize = `${Math.max(8, Math.floor(size * (room / need) * 0.96 * 10) / 10)}px`;
    }
  }

  _closeAlbum() {
    this.els.album.hidden = true;
    this.el.classList.remove('is-album');
  }

  _albumHtml() {
    const owned = cardProgress.ownedCount;
    const total = cardProgress.total;
    const packs = cardProgress.packCount;
    const segs = CARDS.map((c) => {
      const cls = cardProgress.isOwned(c.id) ? ' is-on' : cardProgress.isPacked(c.id) ? ' is-pack' : '';
      return `<i class="wc-seg${cls} is-${c.rarity}"></i>`;
    }).join('');
    const sections = SECTIONS.map((sec) => {
      const cards = CARDS.filter((c) => c.rarity === sec.rarity);
      const got = cards.filter((c) => cardProgress.isOwned(c.id)).length;
      return `
        <div class="wc-sec is-${sec.rarity}">
          <div class="wc-sec-head">
            <h2>${escapeHtml(sec.title())}</h2>
            <span class="wc-sec-count">${got}/${cards.length}</span>
            <span class="wc-sec-note">${escapeHtml(sec.note())}</span>
          </div>
          <ol class="wc-grid">${cards.map((c) => `<li>${this._slotHtml(c)}</li>`).join('')}</ol>
        </div>`;
    }).join('');
    return `
      <div class="wc-album-inner">
        <header class="wc-album-head">
          <p class="wc-album-kicker">${t('Wisła Cards · Kolekcja')}</p>
          <h1 class="wc-album-title" id="wc-album-title">${owned >= total ? t('Cała kadra zebrana!') : t('Zebrane {n} z {total}', { n: owned, total })}</h1>
          <div class="wc-album-bar" aria-hidden="true">${segs}</div>
          ${
            packs
              ? `<p class="wc-album-new">${CROWN_SVG}<span>${t('Paczki do otwarcia: {n}', { n: packs })}</span></p>`
              : owned
                ? ''
                : `<p class="wc-album-lead">${t('Strzel gola zawodnikiem Wisły w meczu, a jego karta trafi do paczki. Otworzysz ją tutaj.')}</p>`
          }
        </header>
        ${sections}
      </div>`;
  }

  _slotHtml(card) {
    const name = `${card.first} ${card.last}`;
    if (cardProgress.isOwned(card.id)) {
      const isNew = card.id === this.flashId;
      return `<button type="button" class="wc-slot is-owned is-${card.rarity}${isNew ? ' is-new' : ''}" data-card="${card.id}" aria-label="${escapeHtml(
        t('{name}, karta {no}. Pokaż kartę', { name, no: card.no })
      )}"><img src="${asset(`cards/${card.id}.thumb.webp`)}" alt="" loading="lazy" decoding="async" /></button>`;
    }
    if (cardProgress.isPacked(card.id)) {
      return `<button type="button" class="wc-slot is-pack is-${card.rarity}" data-card="${card.id}" data-pack="1" aria-label="${escapeHtml(
        t('Nowa karta w paczce. Otwórz paczkę')
      )}"><span class="wc-pack-art" style="background-image:url('${asset('pack/front.webp')}')"></span><span class="wc-pack-tag">${CROWN_SVG}${t('Nowa karta')}</span><span class="wc-pack-open">${t('Otwórz')}</span></button>`;
    }
    const rule = cardRule(card);
    return `<button type="button" class="wc-slot is-locked is-${card.rarity}" data-card="${card.id}" aria-disabled="true" aria-label="${escapeHtml(
      t('Karta {no}, jeszcze nie zdobyta. {rule}', { no: card.no, rule })
    )}"><span class="wc-lock-no">${escapeHtml(card.no)}</span><span class="wc-lock-name">${escapeHtml(card.last)}</span><span class="wc-lock-rule">${escapeHtml(rule)}</span></button>`;
  }

  _slots() {
    return [...this.els.album.querySelectorAll('.wc-slot')];
  }

  _syncAlbumFocus(scroll = true) {
    const slots = this._slots();
    slots.forEach((s, i) => s.classList.toggle('is-focused', i === this.albumFocus));
    const cur = slots[this.albumFocus];
    if (cur && scroll) cur.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  /** d-pad / arrows across the album: left-right along the row, up-down to the slot above / below. */
  _moveAlbumFocus(dx, dy) {
    const slots = this._slots();
    if (!slots.length) return;
    if (dx) {
      this.albumFocus = Math.max(0, Math.min(slots.length - 1, this.albumFocus + dx));
    } else if (dy) {
      const cur = slots[this.albumFocus].getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      let best = -1;
      let bestScore = Infinity;
      slots.forEach((s, i) => {
        const r = s.getBoundingClientRect();
        const below = r.top > cur.top + cur.height * 0.5;
        const above = r.bottom < cur.bottom - cur.height * 0.5;
        if ((dy > 0 && !below) || (dy < 0 && !above)) return;
        const score = Math.abs(r.top - cur.top) * 3 + Math.abs(r.left + r.width / 2 - cx);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      });
      if (best >= 0) this.albumFocus = best;
    }
    this._syncAlbumFocus();
  }

  _activateSlot(slot) {
    if (!slot) return;
    const card = CARD_BY_ID.get(slot.dataset.card);
    if (!card) return;
    if (slot.classList.contains('is-pack')) {
      this._toStage(card);
    } else if (slot.classList.contains('is-owned')) {
      this._inspect(card);
    } else {
      slot.classList.remove('is-nudge');
      void slot.offsetWidth;
      slot.classList.add('is-nudge');
    }
  }

  async _inspect(card) {
    this.mode = 'loading';
    this.els.loading.hidden = Boolean(this.stage);
    const stage = await this._ensureStage();
    this.els.loading.hidden = true;
    if (!this.visible) return;
    if (!stage) {
      this.mode = 'album';
      return; // no 3D: the album's picture is all there is
    }
    this._closeAlbum();
    this.mode = 'inspect';
    stage.start();
    stage.relayout();
    this._syncTop();
    this._syncFoot();
    this.els.announcer.textContent = `${card.first} ${card.last}, ${rarityName(card)}`;
    const ok = await stage.inspect(card);
    if (!ok && this.visible && this.mode === 'inspect') this._openAlbum();
  }

  // ---------- top bar / foot ----------

  _syncTop() {
    const owned = cardProgress.ownedCount;
    this.els.count.textContent = `${owned}/${cardProgress.total}`;
    const packs = cardProgress.packCount;
    const inStage = this.mode === 'stage';
    this.els.packs.innerHTML = inStage && packs > 1 ? `${CROWN_SVG}<span>${t('Paczki do otwarcia: {n}', { n: packs })}</span>` : '';
    this.els.packs.classList.toggle('is-on', inStage && packs > 1);
    this.els['back-label'].textContent = this.mode === 'inspect' ? t('Kolekcja') : t('Menu');
    this.albumBtn.hidden = this.mode === 'album' || this.mode === 'inspect';
  }

  _syncFoot() {
    const ps = this.isPlayStation;
    const hint = (keys, pad, label) =>
      `<span class="wc-foot-hint"><span class="wc-kb">${keys}</span><span class="wc-pad">${pad}</span><span>${label}</span></span>`;
    const parts = [];
    if (this.mode === 'album') {
      parts.push(hint(`${keyCap('left')}${keyCap('right')}`, padGlyph('dpad', ps), t('Wybierz kartę')));
      parts.push(hint(keyCap('Enter'), padGlyph('a', ps), t('Pokaż / otwórz')));
      parts.push(hint(keyCap('Esc'), padGlyph('b', ps), t('Menu')));
    } else if (this.mode === 'inspect') {
      parts.push(hint(`${keyCap('left')}${keyCap('right')}`, padGlyph('dpad', ps), t('Obróć')));
      parts.push(hint(`${keyCap('+')}${keyCap('-')}`, padGlyph('y', ps), t('Przybliż')));
      parts.push(hint(keyCap('Esc'), padGlyph('b', ps), t('Kolekcja')));
    } else {
      parts.push(hint(`${keyCap('left')}${keyCap('right')}`, padGlyph('dpad', ps), t('Obróć')));
      parts.push(hint(keyCap('Enter'), padGlyph('a', ps), t('Otwórz / zbierz')));
      parts.push(hint(keyCap('Esc'), padGlyph('b', ps), t('Menu')));
    }
    this.els.foot.innerHTML = parts.join('');
  }

  // ---------- input ----------

  _back() {
    if (this.mode === 'inspect') {
      this.stage?.clear();
      this._openAlbum();
      return;
    }
    if (this.mode === 'loading') return;
    this.onBack?.();
  }

  _albumButton() {
    if (this.mode === 'stage') {
      // the card on show goes in first (as in Wisła Cards); a sealed pack waits
      if (this.stage?.state === 'card') this.stage.collect();
      else if (this.stage?.state === 'pack' || this.stage?.state === 'idle') this._openAlbum();
    }
  }

  _onClick(e) {
    const target = e.target.closest('[data-action], .wc-slot');
    if (!target) return;
    if (target.classList.contains('wc-slot')) {
      const slots = this._slots();
      this.albumFocus = Math.max(0, slots.indexOf(target));
      this._syncAlbumFocus(false);
      this._activateSlot(target);
      return;
    }
    const action = target.dataset.action;
    if (action === 'back') this._back();
    else if (action === 'album') this._albumButton();
  }

  _onKeyDown(e) {
    if (!this.visible || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    const dx = code === 'ArrowRight' || code === 'KeyD' ? 1 : code === 'ArrowLeft' || code === 'KeyA' ? -1 : 0;
    const dy = code === 'ArrowDown' || code === 'KeyS' ? 1 : code === 'ArrowUp' || code === 'KeyW' ? -1 : 0;
    if (code === 'Escape' || code === 'Backspace') {
      e.preventDefault();
      if (this.mode === 'stage' && this.stage?.zoom.goal > 1.12) this.stage.resetZoom();
      else this._back();
      return;
    }
    if (this.mode === 'album') {
      if (dx || dy) {
        e.preventDefault();
        this._moveAlbumFocus(dx, dy);
      } else if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this._activateSlot(this._slots()[this.albumFocus]);
      }
      return;
    }
    if (this.mode === 'stage' || this.mode === 'inspect') {
      if (dx || dy) {
        e.preventDefault();
        this.stage?.nudge(dx, dy);
      } else if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.stage?.confirm();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.stage?.zoomBy(1.3);
      } else if (e.key === '-') {
        e.preventDefault();
        this.stage?.zoomBy(1 / 1.3);
      }
    }
  }

  /** main.js handleUiNav: the pad (and the phone pad) while the screen is up. */
  handleGamepadNav(nav) {
    if (!nav || !this.visible) return;
    if (nav.cancel) {
      if ((this.mode === 'stage' || this.mode === 'inspect') && this.stage?.zoom.goal > 1.12) this.stage.resetZoom();
      else this._back();
      return;
    }
    if (this.mode === 'album') {
      if (nav.dx || nav.dy) this._moveAlbumFocus(Math.sign(nav.dx || 0), nav.dx ? 0 : Math.sign(nav.dy || 0));
      else if (nav.confirm || nav.start) this._activateSlot(this._slots()[this.albumFocus]);
      return;
    }
    if (this.mode === 'stage' || this.mode === 'inspect') {
      if (nav.dx || nav.dy) this.stage?.nudge(Math.sign(nav.dx || 0), Math.sign(nav.dy || 0));
      else if (nav.confirm || nav.start) this.stage?.confirm();
      else if (nav.altY) this.stage?.zoomBy(this.stage.zoom.goal > 1.12 ? 0.01 : 1.8);
    }
  }

  dispose() {
    this.hide();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('resize', this._onResizeFit);
    cancelAnimationFrame(this._fitRaf);
    this.el.removeEventListener('click', this._onClick);
    this.el.remove();
  }
}
