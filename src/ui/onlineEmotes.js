// SZYBKIE REAKCJE Z BOISKA / SZYBKI CZAT: fixed, friendly phrases in an online 1v1 (quick match, private room,
// the Strefa). Four quick reactions on keys 1-4 ("Klasa!", "Ale bomba!", "Sorki!", "Dobry mecz!") and sixteen
// more in four groups (Pochwała, Emocje, Fair play, Po meczu) in the bubble button's panel. No free text, so
// nothing to moderate, no personal data to send, nothing kept: the server passes on a known id only, and each
// side reads the phrase in its own language (PL / EN).
//
//   where     the room's lobby (picking the six / waiting for ready), the match (live, its replays) and the
//             full-time summary; never for a watcher or the Strefa's TV (no seat);
//   sending   keys 1-4 (online only, not while typing, not while the goal's celebration pick is open) send
//             the four quick ones; the small bubble button docked in the lobby's footer / the HUD's corner /
//             the summary's buttons opens the panel of all twenty, a row per group (it hides again after a
//             pick); a pad: L3 (the left stick's click, never used off the pitch) in the lobby / a replay / the
//             summary opens the panel and steps through it, the highlighted one goes 1.4 s after the last click;
//   showing   a brick speech bubble with the sender's side and name for 2.5 s by the scoreboard (match, replay,
//             summary) or by the player's card (lobby), and a light "pop" on the Efekty slider;
//   limits    4 s between two of one's own (here and on the server: server/room.js sendEmote drops faster ones
//             quietly), "Wycisz reakcje rywala" (kept in this browser) hides the rival's bubbles. Clients that do
//             not know { type: 'emote' } ignore it; nothing of it touches the match.
//
// The pure part (EmoteState: ids, cooldown, mute, the keys) runs in node too (scripts/test_online_emotes.mjs);
// OnlineEmotes is the DOM: main.js creates it with getContext() (where we are, see below), onSend(id) and
// getAudio(), and passes every received { id, team, name } to receive(). CSS: onlineEmotes.css (main.js).
import { t } from '../i18n.js';

// the four quick ones first (keys 1-4), then the panel's groups; ids are the wire format: append, never rename
export const EMOTE_IDS = Object.freeze([
  'class', 'rocket', 'sorry', 'gg',
  'nice', 'save', 'goal', 'shot',
  'close', 'unlucky', 'oops', 'hej',
  'noharm', 'thanks', 'gl', 'respect',
  'rematch', 'onemore', 'gotta', 'bye',
]);
export const EMOTE_COOLDOWN_MS = 4000;
export const EMOTE_SHOW_MS = 2500;
export const EMOTE_MUTE_KEY = 'hwg-emotes-mute-rival';
export const EMOTE_TUNING = Object.freeze({
  BAR_IDLE_MS: 9000, // the open panel folds up by itself
  PAD_SEND_MS: 1400, // pad: the highlighted reaction goes this long after the last L3 click
  PAD_BUTTON: 10, // L3 (left stick click): free off the pitch (controls.js uses it nowhere on a real pad)
});

// 20 × 20 line icons in the game's icon style (playerHelpers.js icon())
const ICONS = {
  // two hands clapping
  class: '<path d="M7.2 9.6 4.9 7.3a1.2 1.2 0 0 1 1.7-1.7l3.6 3.6"/><path d="m8.6 6.6-.9-.9a1.2 1.2 0 0 1 1.7-1.7l4.8 4.8a4.6 4.6 0 0 1-6.5 6.5L4.6 12.2a1.2 1.2 0 0 1 1.7-1.7l1.7 1.7"/><path d="M14.4 3.2l.7-1.4M16.6 5l1.4-.7M17.1 7.8h1.5"/>',
  // a flame
  rocket: '<path d="M10 18.2c-3.3 0-5.6-2.3-5.6-5.4 0-2.6 1.7-4.2 2.9-5.6.2 1.6.9 2.6 1.9 3 0-3.1 1.4-5.6 3.6-8 .3 2.5 1.2 4 2.4 5.6 1 1.3 1.5 2.7 1.5 4.6 0 3.3-2.6 5.8-6.7 5.8Z"/><path d="M10 18.2c-1.4 0-2.4-1-2.4-2.4 0-1.5 1.2-2.4 2-3.4.6 1.2 2.8 1.8 2.8 3.6 0 1.3-1 2.2-2.4 2.2Z"/>',
  // a raised open hand: my bad (after Lucide's 'hand', ISC)
  sorry: '<g transform="scale(.8333)" stroke-width="2.1"><path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></g>',
  // a handshake
  gg: '<path d="m1.8 9.2 3.4-3.4 3 1.2 2.4-1.4 3.2.9 4.4 3.3"/><path d="m18.2 9.8-3.3 3.3"/><path d="M5 12.8 8.6 9.3a1.3 1.3 0 0 1 1.9 0l.1.1"/><path d="m6.6 14.4 2.8-2.7M8.4 16l2.6-2.5M10.4 17.3l2.4-2.3 2.1-1.9"/><path d="M1.8 9.2 5 12.8"/>',
  // the panel's groups: a star (praise), a bolt (emotions), a heart (fair play), a flag (after the match)
  praise: '<path d="M10 2.6 12.2 7.2l5 .7-3.6 3.5.9 5L10 14l-4.5 2.4.9-5-3.6-3.5 5-.7Z"/>',
  feel: '<path d="M11.4 2.4 4.6 11h4.6l-1 6.6 6.8-8.6h-4.6Z"/>',
  fair: '<path d="M10 16.8s-6.4-3.9-6.4-8.6A3.4 3.4 0 0 1 10 6.3a3.4 3.4 0 0 1 6.4 1.9c0 4.7-6.4 8.6-6.4 8.6Z"/>',
  after: '<path d="M5 17.6V3"/><path d="M5 3.6h10.4L13 7.2l2.4 3.6H5"/>',
  // the dock's button: a speech bubble with two studs
  bubble: '<path d="M3.2 5.6h13.6v8.2H8.6l-3.6 3v-3H3.2Z"/><path d="M6.6 5.6V4.2h2.2v1.4M11.2 5.6V4.2h2.2v1.4"/>',
  // the rival muted / heard
  muted: '<path d="M3 7.6h2.8L9.6 4.4v11.2L5.8 12.4H3Z"/><path d="m13.2 7.6 4.2 4.8M17.4 7.6l-4.2 4.8"/>',
  sound: '<path d="M3 7.6h2.8L9.6 4.4v11.2L5.8 12.4H3Z"/><path d="M13 7.4a3.6 3.6 0 0 1 0 5.2M15.2 5.4a6.5 6.5 0 0 1 0 9.2"/>',
};
const svg = (name, cls = '') =>
  `<svg class="ico oemo-ico${cls ? ` ${cls}` : ''}" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export const EMOTE_GROUPS = Object.freeze([
  Object.freeze({ id: 'quick', label: t('Szybkie') }),
  Object.freeze({ id: 'praise', label: t('Pochwała') }),
  Object.freeze({ id: 'feel', label: t('Emocje') }),
  Object.freeze({ id: 'fair', label: t('Fair play') }),
  Object.freeze({ id: 'after', label: t('Po meczu') }),
]);
const E = (id, group, label, key = null) => Object.freeze({ id, group, key, label, icon: group === 'quick' ? id : group });
export const EMOTES = Object.freeze([
  E('class', 'quick', t('Klasa!'), '1'),
  E('rocket', 'quick', t('Ale bomba!'), '2'),
  E('sorry', 'quick', t('Sorki!'), '3'), // after a foul, an own goal, a slow restart
  E('gg', 'quick', t('Dobry mecz!'), '4'),
  E('nice', 'praise', t('Ładna akcja!')),
  E('save', 'praise', t('Świetna obrona!')),
  E('goal', 'praise', t('Co za gol!')),
  E('shot', 'praise', t('Dobry strzał!')),
  E('close', 'feel', t('Prawie!')),
  E('unlucky', 'feel', t('Ale pech!')),
  E('oops', 'feel', t('Ups!')),
  E('hej', 'feel', t('Hej Wisła!')),
  E('noharm', 'fair', t('Bez urazy')),
  E('thanks', 'fair', t('Dzięki!')),
  E('gl', 'fair', t('Powodzenia!')),
  E('respect', 'fair', t('Szacunek!')),
  E('rematch', 'after', t('Rewanż?')),
  E('onemore', 'after', t('Jeszcze jeden?')),
  E('gotta', 'after', t('Muszę lecieć')),
  E('bye', 'after', t('Do zobaczenia!')),
]);

export const isEmoteId = (id) => typeof id === 'string' && EMOTE_IDS.includes(id);
export const emoteLabel = (id) => EMOTES.find((e) => e.id === id)?.label || '';
export const emoteIcon = (id) => EMOTES.find((e) => e.id === id)?.icon || 'bubble';
const CONTEXTS = new Set(['lobby', 'match', 'summary']);

function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage || null : null;
  } catch {
    return null;
  }
}

function isEditable(el) {
  if (!el || typeof el !== 'object') return false;
  const tag = String(el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The state with no DOM: the ids, the 4 s cooldown, "mute the rival", which key sends what. */
export class EmoteState {
  constructor({ now = () => Date.now(), storage = browserStorage() } = {}) {
    this.now = now;
    this.storage = storage;
    this.lastSentAt = -Infinity;
    let muted = false;
    try {
      muted = storage?.getItem?.(EMOTE_MUTE_KEY) === '1';
    } catch {
      /* storage blocked */
    }
    this._muteRival = muted;
  }

  get muteRival() {
    return this._muteRival;
  }

  /** "Wycisz reakcje rywala": kept in this browser. */
  setMuteRival(on) {
    this._muteRival = Boolean(on);
    try {
      this.storage?.setItem?.(EMOTE_MUTE_KEY, this._muteRival ? '1' : '0');
    } catch {
      /* storage blocked: for this page only */
    }
    return this._muteRival;
  }

  /** ms until the next one may go (0 = now). */
  cooldownLeft(now = this.now()) {
    return Math.max(0, EMOTE_COOLDOWN_MS - (now - this.lastSentAt));
  }

  canSend(now = this.now()) {
    return this.cooldownLeft(now) <= 0;
  }

  /** A known id off cooldown: noted, true (the caller sends it); anything else false. */
  trySend(id, now = this.now()) {
    if (!isEmoteId(id) || !this.canSend(now)) return false;
    this.lastSentAt = now;
    return true;
  }

  /**
   * A reaction from the room -> the bubble to show { id, team, name, mine, label, until }, or null: an unknown
   * id, no side, the echo of one's own (shown already when it was sent), the rival's while muted.
   */
  receive(msg, myTeam, now = this.now()) {
    const id = msg?.id;
    const team = msg?.team;
    if (!isEmoteId(id) || (team !== 'red' && team !== 'blue')) return null;
    if (team === myTeam) return null;
    if (this._muteRival) return null;
    return { id, team, name: String(msg.name || '').slice(0, 18), mine: false, label: emoteLabel(id), until: now + EMOTE_SHOW_MS };
  }

  /** One's own, shown at once. */
  own(id, myTeam, name = '', now = this.now()) {
    if (!isEmoteId(id)) return null;
    return { id, team: myTeam === 'blue' ? 'blue' : 'red', name: String(name || '').slice(0, 18), mine: true, label: emoteLabel(id), until: now + EMOTE_SHOW_MS };
  }

  /**
   * Which reaction a key sends here, or null: 1-4 (digits or the numpad) online only (context lobby / match /
   * summary), not held down, no Ctrl / Alt / Meta, not in a text field, not while the goal's celebration pick
   * is open (its own keys go first).
   */
  keyAction(e, { context = null, celebrationOpen = false } = {}) {
    if (!e || !CONTEXTS.has(context) || celebrationOpen) return null;
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return null;
    if (isEditable(e.target)) return null;
    const m = /^(?:Digit|Numpad)([1-4])$/.exec(String(e.code || ''));
    const k = m ? m[1] : /^[1-4]$/.test(String(e.key || '')) && !e.code ? e.key : null;
    if (!k) return null;
    return EMOTES.find((em) => em.key === k)?.id || null;
  }
}

/**
 * The DOM part. getContext() -> null (nowhere to react) or { kind: 'lobby' | 'match' | 'summary', team,
 * name?, replay?: boolean (a goal replay: the pad shortcut is allowed), slot?: Element (where the bubble
 * button docks), anchor?: (team) => Element | null (what a bubble sits next to) }.
 */
export class OnlineEmotes {
  constructor({ getContext = () => null, onSend = null, getAudio = null, doc = typeof document !== 'undefined' ? document : null, state = null, getPads = null } = {}) {
    this.getContext = getContext;
    this.onSend = onSend;
    this.getAudio = getAudio;
    this.doc = doc;
    this.state = state || new EmoteState();
    this.getPads = getPads;
    this.ctx = null;
    this.open = false;
    this.bubbles = new Map(); // team -> { el, until }
    this._padHi = -1;
    this._padLastAt = 0;
    this._padPrev = new Map();
    this._lastUse = 0;
    this._raf = 0;
    this._disposed = false;
    if (!doc) return;

    // the bubbles: over everything, never catching a click
    this.layer = doc.createElement('div');
    this.layer.className = 'oemo-layer';
    this.layer.setAttribute('aria-live', 'polite');
    doc.body.appendChild(this.layer);

    // the dock: the bubble button and its bar of four (+ the rival's mute)
    this.dock = doc.createElement('div');
    this.dock.className = 'oemo-dock';
    this.dock.innerHTML = `
      <button type="button" class="oemo-toggle" data-oemo="toggle" aria-expanded="false" aria-haspopup="true" title="${escapeHtml(t('Szybki czat (klawisze 1–4: szybkie reakcje)'))}" aria-label="${escapeHtml(t('Szybki czat'))}">
        ${svg('bubble')}<i class="oemo-cd" aria-hidden="true"></i>
      </button>
      <div class="oemo-bar" role="toolbar" aria-label="${escapeHtml(t('Szybki czat'))}" hidden>
        ${EMOTE_GROUPS.map(
          (g) => `<div class="oemo-row is-${g.id}" role="group" aria-label="${escapeHtml(g.label)}">
            <span class="oemo-grp">${svg(g.id === 'quick' ? 'bubble' : g.id)}<span>${escapeHtml(g.label)}</span></span>
            ${EMOTES.map((e, i) => ({ e, i }))
              .filter(({ e }) => e.group === g.id)
              .map(
                ({ e, i }) => `<button type="button" class="oemo-btn" data-oemo="send" data-id="${e.id}" data-i="${i}" title="${escapeHtml(e.label)}${e.key ? ` (${e.key})` : ''}" aria-label="${escapeHtml(e.label)}">
                  ${svg(e.icon)}<span class="oemo-btn-label">${escapeHtml(e.label)}</span>${e.key ? `<kbd class="oemo-key" aria-hidden="true">${e.key}</kbd>` : ''}
                </button>`
              )
              .join('')}
          </div>`
        ).join('')}
        <div class="oemo-foot">
          <button type="button" class="oemo-mute" data-oemo="mute" aria-pressed="false"></button>
          <span class="oemo-padhint" aria-hidden="true">${escapeHtml(t('L3: następna · wysyła sama'))}</span>
        </div>
      </div>`;
    this.toggleEl = this.dock.querySelector('[data-oemo="toggle"]');
    this.barEl = this.dock.querySelector('.oemo-bar');
    this.muteEl = this.dock.querySelector('[data-oemo="mute"]');
    this.btnEls = [...this.dock.querySelectorAll('[data-oemo="send"]')];
    this._syncMute();

    this._onClick = (e) => {
      const b = e.target.closest?.('[data-oemo]');
      if (!b || !this.dock.contains(b)) return;
      e.preventDefault();
      e.stopPropagation();
      const what = b.dataset.oemo;
      if (what === 'toggle') this.setOpen(!this.open);
      else if (what === 'send') this.send(b.dataset.id);
      else if (what === 'mute') {
        this.state.setMuteRival(!this.state.muteRival);
        this._syncMute();
        if (this.state.muteRival) this._dropBubble(this._rivalTeam());
        this._touch();
      }
    };
    this.dock.addEventListener('click', this._onClick);
    // a click anywhere else folds the bar up
    this._onDocDown = (e) => {
      if (this.open && !this.dock.contains(e.target)) this.setOpen(false);
    };
    doc.addEventListener('pointerdown', this._onDocDown, true);
    this._onKey = (e) => this._handleKey(e);
    doc.defaultView?.addEventListener('keydown', this._onKey);

    const loop = () => {
      if (this._disposed) return;
      this.tick();
      this._raf = doc.defaultView?.requestAnimationFrame?.(loop) || 0;
    };
    this._raf = doc.defaultView?.requestAnimationFrame?.(loop) || 0;
  }

  /** Where we are now (the frame loop keeps it fresh; a hidden tab runs no frames, so keys / messages ask too). */
  _ctxNow() {
    let ctx = null;
    try {
      ctx = this.getContext?.() || null;
    } catch {
      ctx = null;
    }
    return ctx && CONTEXTS.has(ctx.kind) ? ctx : null;
  }

  get kind() {
    return this.ctx?.kind || null;
  }

  _rivalTeam() {
    return this.ctx?.team === 'blue' ? 'red' : 'blue';
  }

  _celebrationOpen() {
    return Boolean(this.doc?.querySelector?.('.celeb-layer.is-choosing'));
  }

  _handleKey(e) {
    if (!/^(?:Digit|Numpad)[1-4]$/.test(String(e.code || '')) && !/^[1-4]$/.test(String(e.key || ''))) return;
    this.ctx = this._ctxNow();
    const id = this.state.keyAction(e, { context: this.kind, celebrationOpen: this._celebrationOpen() });
    if (!id) return;
    e.preventDefault();
    this.send(id);
  }

  /** Send a reaction (button, key, pad): false when on cooldown / nowhere to send it. */
  send(id) {
    if (!this.ctx || !isEmoteId(id)) return false;
    if (!this.state.trySend(id)) {
      this.toggleEl?.classList.remove('is-denied');
      void this.toggleEl?.offsetWidth; // (restart the shake)
      this.toggleEl?.classList.add('is-denied');
      return false;
    }
    try {
      this.onSend?.(id);
    } catch (err) {
      console.warn('[emotes] send failed', err);
    }
    this._show(this.state.own(id, this.ctx.team, this.ctx.name || t('Ty')));
    this.setOpen(false);
    return true;
  }

  /** A reaction from the room ({ id, team, name }). */
  receive(msg) {
    this.ctx = this._ctxNow();
    if (!this.ctx) return null;
    const b = this.state.receive(msg, this.ctx.team);
    if (b) this._show(b);
    return b;
  }

  setOpen(on) {
    this.open = Boolean(on) && Boolean(this.ctx);
    if (!this.barEl) return;
    this.barEl.hidden = !this.open;
    this.dock.classList.toggle('is-open', this.open);
    if (this.open) this._fitBar();
    this.toggleEl.setAttribute('aria-expanded', String(this.open));
    if (!this.open) {
      this._padHi = -1;
      this._syncPadHi();
    }
    this._touch();
  }

  _touch() {
    this._lastUse = performance.now();
  }

  /** The panel is wider than the old bar of four: slide it sideways back onto the screen. */
  _fitBar() {
    const bar = this.barEl;
    bar.style.setProperty('--oemo-nudge', '0px');
    const r = bar.getBoundingClientRect?.();
    const vw = this.doc.defaultView?.innerWidth || 0;
    if (!r || !vw || !r.width) return;
    const m = 8;
    let dx = 0;
    if (r.right > vw - m) dx = vw - m - r.right;
    if (r.left + dx < m) dx = m - r.left;
    bar.style.setProperty('--oemo-nudge', `${Math.round(dx)}px`);
  }

  _syncMute() {
    if (!this.muteEl) return;
    const on = this.state.muteRival;
    this.muteEl.setAttribute('aria-pressed', String(on));
    this.muteEl.setAttribute('aria-label', t('Wycisz reakcje rywala'));
    this.muteEl.classList.toggle('is-on', on);
    this.muteEl.title = on ? t('Reakcje rywala wyciszone: kliknij, żeby je widzieć') : t('Wycisz reakcje rywala');
    this.muteEl.innerHTML = `${svg(on ? 'muted' : 'sound')}<span class="oemo-mute-label">${escapeHtml(on ? t('Rywal wyciszony') : t('Wycisz reakcje rywala'))}</span>`;
  }

  _syncPadHi() {
    this.btnEls?.forEach((b, i) => b.classList.toggle('is-pad', i === this._padHi));
    this.dock?.classList.toggle('is-pad', this._padHi >= 0);
  }

  // ------------------------------------------------------------------ bubbles
  _show(b) {
    if (!b || !this.layer) return;
    this._dropBubble(b.team);
    const el = this.doc.createElement('div');
    el.className = `oemo-bubble is-${b.team}${b.mine ? ' is-mine' : ''} is-${this.kind || 'match'}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `<span class="oemo-bubble-ico">${svg(emoteIcon(b.id))}</span><span class="oemo-bubble-txt"><b>${escapeHtml(b.name || (b.team === 'red' ? t('Czerwoni') : t('Niebiescy')))}</b><span>${escapeHtml(b.label)}</span></span>`;
    this.layer.appendChild(el);
    const until = performance.now() + EMOTE_SHOW_MS;
    this.bubbles.set(b.team, { el, until, team: b.team });
    this._place(this.bubbles.get(b.team));
    try {
      this.getAudio?.()?.playEmotePop?.(b.mine);
    } catch {
      /* cosmetic */
    }
  }

  _dropBubble(team) {
    const cur = this.bubbles.get(team);
    if (!cur) return;
    cur.el.remove();
    this.bubbles.delete(team);
  }

  /** Next to the scoreboard (its team's side), or by the player's card in the lobby; else a fixed spot. */
  _place(b) {
    const el = b.el;
    const view = this.doc.defaultView;
    const vw = view?.innerWidth || 1280;
    const anchor = this.ctx?.anchor?.(b.team) || null;
    const r = anchor?.getClientRects?.().length ? anchor.getBoundingClientRect() : null;
    const w = el.offsetWidth || 180;
    const h = el.offsetHeight || 48;
    let x;
    let y;
    if (!r) {
      x = b.team === 'red' ? 12 : vw - w - 12;
      y = 64;
    } else if (this.kind === 'lobby') {
      // in the free right-hand corner of the player's card (the name and the club stay readable)
      x = r.right - w - 10;
      y = r.top + 6;
    } else {
      const gap = 10;
      const roomLeft = r.left - gap - 8;
      const roomRight = vw - r.right - gap - 8;
      if (b.team === 'red' && roomLeft >= w) {
        x = r.left - gap - w;
        y = r.top + (r.height - h) / 2;
      } else if (b.team === 'blue' && roomRight >= w) {
        x = r.right + gap;
        y = r.top + (r.height - h) / 2;
      } else {
        // no room beside it (a phone): under it, at its team's end
        x = b.team === 'red' ? r.left : r.right - w;
        y = r.bottom + 8;
      }
    }
    x = Math.max(6, Math.min(vw - w - 6, x));
    y = Math.max(6, y);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ------------------------------------------------------------------ frame
  tick(now = performance.now()) {
    const ctx = this._ctxNow();
    const prevKind = this.ctx?.kind || null;
    this.ctx = ctx;
    if (!ctx) {
      if (this.open) this.setOpen(false);
      this.dock?.remove();
      for (const team of [...this.bubbles.keys()]) this._dropBubble(team);
      return;
    }
    if (prevKind && prevKind !== ctx.kind && this.open) this.setOpen(false);
    // dock into this screen's slot (the screens re-render: put it back when it fell out)
    const slot = ctx.slot || null;
    if (this.dock) {
      if (slot && this.dock.parentNode !== slot) slot.appendChild(this.dock);
      else if (!slot && this.dock.parentNode) this.dock.remove();
      this.dock.dataset.kind = ctx.kind;
    }
    // the cooldown ring on the button
    const left = this.state.cooldownLeft();
    if (this.toggleEl) {
      this.toggleEl.classList.toggle('is-cooling', left > 0);
      this.toggleEl.style.setProperty('--oemo-cd', String(left / EMOTE_COOLDOWN_MS));
      this.btnEls.forEach((b) => (b.disabled = left > 0));
    }
    if (this.open && now - this._lastUse > EMOTE_TUNING.BAR_IDLE_MS) this.setOpen(false);
    for (const [team, b] of this.bubbles) {
      if (now >= b.until) this._dropBubble(team);
      else this._place(b);
    }
    this._pollPad(now, ctx);
  }

  /** Pad: L3 in the lobby / a replay / the summary (never in live play). */
  _pollPad(now, ctx) {
    const allowed = ctx.kind !== 'match' || ctx.replay;
    let pads = [];
    try {
      pads = this.getPads ? this.getPads() : Array.from(this.doc?.defaultView?.navigator?.getGamepads?.() || []);
    } catch {
      pads = [];
    }
    let rising = false;
    for (const p of pads) {
      if (!p || !p.connected || p.virtual) continue;
      const down = Boolean(p.buttons?.[EMOTE_TUNING.PAD_BUTTON]?.pressed);
      const was = this._padPrev.get(p.index) || false;
      this._padPrev.set(p.index, down);
      if (down && !was) rising = true;
    }
    if (!allowed) {
      if (this._padHi >= 0) this.setOpen(false);
      return;
    }
    if (rising) {
      if (!this.open) this.setOpen(true);
      this._padHi = (this._padHi + 1) % (EMOTES.length + 1); // the step past the last folds it up
      if (this._padHi === EMOTES.length) {
        this.setOpen(false);
      } else {
        this._padLastAt = now;
        this._syncPadHi();
        this._touch();
      }
      return;
    }
    if (this._padHi >= 0 && this.open && now - this._padLastAt >= EMOTE_TUNING.PAD_SEND_MS) {
      const id = EMOTES[this._padHi].id;
      this._padHi = -1;
      this._syncPadHi();
      if (!this.send(id)) this.setOpen(false);
    }
  }

  dispose() {
    this._disposed = true;
    if (this._raf) this.doc?.defaultView?.cancelAnimationFrame?.(this._raf);
    this.dock?.removeEventListener('click', this._onClick);
    this.doc?.removeEventListener('pointerdown', this._onDocDown, true);
    this.doc?.defaultView?.removeEventListener('keydown', this._onKey);
    this.dock?.remove();
    this.layer?.remove();
    this.bubbles.clear();
  }
}
