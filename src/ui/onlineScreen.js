// OnlineScreen — Hub & Room Lobby UI for HEJ WISŁA GOOOL! Online (1v1):
//   - Nickname (persisted in localStorage)
//   - Quick Match 1v1 queue (matchmaking)
//   - Private Room by 4-char code + 1-click Copy Invite Link (?room=XXXX)
//   - Squad & Club selection: Wisła vs Wisła (home/away) OR Wisła vs any Twierdza club
//   - Host match settings (1/2/3 min half, weather, golden goal) + Ready countdown
import '../fortress/fortress.css';
import './online.css';
import {
  WISLA_CREST_IMG,
  keyCap,
  padGlyph,
  escapeHtml,
  getOverallRating,
  getPlayerPortraitUrl,
  getPositionMeta,
  getShirtNumber,
  getSurname,
  getTeamPortraitUrl,
  icon,
} from './playerHelpers.js';
import { CLUBS, getClub } from '../fortress/clubs.js';
import { pickAutoSquads } from '../game/constants.js';
import { MAYHEM } from '../game/mayhem.js';
import { t, isEn } from '../i18n.js';
import { serverText, onlineOffUntil } from '../net/onlineClient.js';
import { openLegal, isLegalOpen } from './legalPanel.js';
import { healthUrl } from '../net/presence.js';
import { isOffensiveName } from '../net/nameFilter.js';
import { renderVenue, venueTitle, tieLeft, TIE_LABELS, venueBlockHtml } from './venueView.js';
import { venueBlock, rememberStrefa, forgetStrefa } from '../net/venueDevice.js';
import { LobbyJuggle } from './lobbyJuggle.js';

const RANKING_MS = 30_000; // the RANKING tab refreshes this often while it is open
const LIVE_MS = 10_000; // the ranking's refresh while the hub is open (at most every RANKING_MS)

const NICK_KEY = 'r22_online_nick';
// the screen's scrolling boxes (kept when the same screen is drawn again)
const SCROLLERS = ['.ol-shell', '.ol-modes', '.vz-main', '.vz-side', '.ol-center', '.ol-picker-list'];
const ALL_PICKED = () => [true, true, true, true, true, true];
const NONE_PICKED = () => [false, false, false, false, false, false];

const mmss = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const WEATHERS = [
  { id: 'clear', label: t('Pogodnie') },
  { id: 'rain', label: t('Deszcz') },
  { id: 'snow', label: t('Śnieg') },
  { id: 'mist', label: t('Mgła') },
  { id: 'variable', label: t('Zmienna') }, // the server rolls when it changes (same moment for both players)
];

const DAYTIMES = [
  { id: 'night', label: t('Noc') },
  { id: 'day', label: t('Dzień') },
  { id: 'sunset', label: t('Zachód') },
];

export class OnlineScreen {
  constructor(parent, { roster = [], client, onBack = null, getAudio = null, onBackdrop = null, getPad = null } = {}) {
    this.parent = parent;
    this.roster = roster;
    this.client = client;
    this.onBack = onBack;
    this.onBackdrop = onBackdrop; // (the main menu's backdrop behind the hub: main.js)
    this.getPad = getPad; // (the pad's glyphs in the hints)
    this.hubFocus = 'quick'; // the hub's lit tile
    this._playStation = false;

    this.visible = false;
    this.view = 'hub'; // 'hub' | 'lobby'
    this.tab = 'play'; // the hub's tab: 'play' (the modes) | 'ranking' (TOP 50)
    this.ranking = null; // /health?ranking=1 (server index.js rankingJson)
    this.rankingFailed = false;
    this._rankingAt = 0;
    this.queued = false;
    this.waitLine = null; // online is full: { position, total, limit, ask } while waiting for a place
    this.errorMsg = '';
    this.copied = false;
    this.countdownSec = 0;
    this.lobby = null;
    this.watch = null; // OGLĄDANIE: watching a room by its code before its match starts: { code, lobby, countdown }
    this.pickSlot = null; // the bench place whose player list is open (0..5), null: closed
    this._pickEnd = null; // performance.now() when the quick match's time to pick runs out
    this._pickTick = null;
    this.connected = false;
    this.onlinePlayers = 0;
    this.waiting = 0; // players in the server's waiting line (shown only when there is one)
    this.pingMs = null;
    this._liveTimer = null;
    this._padKey = null; // pad focus that survives re-renders: 'action|val' or 'field|name'
    this.notice = null; // { strikes, cooldownSec }: just walked out of a quick match (reputation.js)
    this._cdTimer = null; // the quick-match break counting down
    // STREFA (server/venue.js, ui/venueView.js): opened with ?s=TOKEN, the hub is the venue's lobby
    this.venueToken = null;
    this.venue = null; // the server's last venue message
    this.venueAt = 0; // when it came (the cup call's countdown runs on the page)
    this.venueSide = null; // 'table' | 'cup' (the side panel's tab; null: the cup once there is one)
    this.venueNote = '';
    this.venueDrawing = false;
    this._drawSeen = 0;
    this._vzTimer = null;
    this._vzNoteTimer = null;
    this._vzNickTimer = null;
    this._vzAlerted = '';
    this._vzDrawTimer = null;

    let savedNick = '';
    try {
      savedNick = localStorage.getItem(NICK_KEY) || '';
    } catch {
      savedNick = '';
    }
    this.nick = savedNick || t('Kibic R22');
    this.joinCodeInput = '';

    this.el = document.createElement('div');
    this.el.id = 'online-layer';
    this.el.className = 'ol-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Gra Online 1v1'));
    this.parent.appendChild(this.el);

    this._onClick = this._onClick.bind(this);
    this._onChange = this._onChange.bind(this);
    this._onInput = this._onInput.bind(this);
    this._onImgError = this._onImgError.bind(this);
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('change', this._onChange);
    this.el.addEventListener('input', this._onInput);
    this.el.addEventListener('error', this._onImgError, true);
    this.el.addEventListener('pointerover', this._onHubPointer.bind(this));
    this.el.addEventListener('focusin', this._onHubFocusIn.bind(this));
    window.addEventListener('keydown', this._onKeyDown.bind(this));

    this.getAudio = getAudio; // STREFA: the whistle of a cup call
    // KLOCKOWA ŻONGLERKA (lobbyJuggle.js): one widget, moved into the slot of whatever is drawn while waiting
    this.juggle = new LobbyJuggle({
      getAudio,
      onOpenChange: (open) => {
        this._padKey = open ? 'lj-kick|' : 'lj-toggle|';
        this._applyPadFocus();
      },
    });
  }

  show({ autoJoinCode = null, venueToken = null } = {}) {
    if (venueToken) this.venueToken = String(venueToken).slice(0, 40);
    this.visible = true;
    this.errorMsg = '';
    this.hubFocus = 'quick';
    this.el.classList.remove('hidden');
    this.render();
    this.client.connect().catch((err) => {
      if (this.connected) return; // a retry already got through
      this._connError = true;
      this.setError(err?.message || t('Brak połączenia z serwerem online.'));
    });
    this.client.setKeepAlive?.(true); // keeps retrying while the screen is open
    this._startLive();
    if (this.venueToken) {
      this.client.venueJoin(this.venueToken, this._wireNick()).catch(() => {
        /* the connection error is shown already; the client asks in again once connected */
      });
    }
    if (autoJoinCode) {
      this.joinCodeInput = String(autoJoinCode).trim().toUpperCase().slice(0, 6);
      this.client.joinRoom(this.joinCodeInput, this._wireNick()).catch((err) => {
        this.setError(err?.message || t('Nie udało się dołączyć do pokoju.'));
      });
    }
  }

  hide() {
    this.visible = false;
    this.juggle?.detach(); // the match starts / the player leaves: the game stops at once
    this._stopCooldownTick();
    clearInterval(this._pickTick);
    this._pickTick = null;
    clearInterval(this._vzTimer);
    this._vzTimer = null;
    clearInterval(this._vzBlockTimer);
    this._vzBlockTimer = null;
    if (this._wake && !this._wake.released) this._wake.release().catch(() => {});
    this._wake = null;
    this._stopLive();
    this.el.classList.add('hidden');
    this.onBackdrop?.(false);
    this.client.setKeepAlive?.(false);
  }

  setConnection(connected) {
    this.connected = Boolean(connected);
    if (this.connected && this._connError) {
      // the connection error is over once a retry gets through
      this._connError = false;
      this.errorMsg = '';
    }
    if (this.visible) this.render();
  }

  setMeta({ pingMs = this.pingMs, onlinePlayers = this.onlinePlayers, waiting = this.waiting } = {}) {
    this.pingMs = pingMs;
    this.onlinePlayers = onlinePlayers;
    this.waiting = waiting || 0;
    if (this.visible) {
      // ROZWAŁKA: somebody waits for a rival / the server learned the mode (after its update)
      const mq = this.el.querySelector('[data-ol-mq]');
      if (mq) mq.hidden = !(this.client.mayhemWaiting > 0);
      const mb = this.el.querySelector('[data-action="quick-mayhem"]');
      if (mb && this.connected) mb.disabled = !this.client.serverMayhem || this.queued || Boolean(this.client.cooldownSec) || this._hubBusy();
      const pill = this.el.querySelector('[data-ol-status]');
      if (pill) pill.innerHTML = this._statusHtml();
    }
  }

  // the ranking's refresh while the hub is open
  _startLive() {
    this._stopLive();
    const pull = () => this._pullRanking();
    pull();
    this._liveTimer = setInterval(pull, LIVE_MS);
  }

  _stopLive() {
    clearInterval(this._liveTimer);
    this._liveTimer = null;
  }

  /** RANKING: the TOP 50 from the server's /health?ranking=1 (force: now, else at most every RANKING_MS). */
  async _pullRanking(force = false) {
    const url = healthUrl();
    if (!url || !this.visible || this.tab !== 'ranking') return;
    if (!force && Date.now() - this._rankingAt < RANKING_MS) return;
    this._rankingAt = Date.now();
    try {
      const res = await fetch(`${url}?ranking=1`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.ranking = data && Array.isArray(data.top) ? data : { top: [] };
      this.rankingFailed = false;
    } catch {
      this.rankingFailed = !this.ranking;
    }
    if (this.visible && this.tab === 'ranking' && this.view === 'hub') this.render();
  }

  // ---- RANKING: TOP 50 of the quick matches (server: reputation.js Elo + statsBook.js card) ----
  _rankingHtml() {
    const data = this.ranking;
    if (!data) {
      return `<section class="ol-board is-empty" aria-live="polite"><p class="ol-rank-note">${
        this.rankingFailed ? t('Nie udało się pobrać rankingu. Spróbuję za chwilę.') : t('Wczytuję ranking…')
      }</p></section>`;
    }
    const top = data.top || [];
    const rec = this.client.record;
    const nick = (this.nick || '').trim();
    const isMe = (e) => Boolean(rec?.rank ? e.pos === rec.rank : nick && e.name === nick && rec?.elo === e.elo);
    const fmt = (n) => Number(n || 0).toLocaleString(isEn ? 'en-GB' : 'pl-PL');
    const podium = top.slice(0, 3);
    const rest = top.slice(3);
    const order = podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium;
    const podiumHtml = order
      .map((e) => {
        const best = this._rankMatch(e.best, 'best');
        const wild = this._rankMatch(e.wild, 'wild');
        return `
          <li class="ol-pod is-p${e.pos}${isMe(e) ? ' is-me' : ''}">
            ${e.pos === 1 ? `<span class="ol-pod-crown" aria-hidden="true">${icon('trophy')}</span>` : ''}
            <b class="ol-pod-pos">${e.pos}</b>
            <span class="ol-pod-name">${this._rankName(e)}</span>
            <span class="ol-pod-elo"><b>${e.elo}</b><i>Elo</i></span>
            <span class="ol-pod-stars">${this._starsHtml(e.stars)}</span>
            ${this._formHtml(e)}
            <dl class="ol-pod-facts">
              <div><dt>${t('Bilans')}</dt><dd>${this._wdlHtml(e)}</dd></div>
              <div><dt>${t('Bramki')}</dt><dd>${e.gf || e.ga ? `${e.gf}:${e.ga}` : '—'}</dd></div>
              <div><dt>${t('Mecze')}</dt><dd>${fmt(e.games)}</dd></div>
            </dl>
            ${best || wild ? `<div class="ol-pod-best">${best}${wild}</div>` : ''}
          </li>`;
      })
      .join('');
    const rows = rest
      .map(
        (e) => `
          <li class="ol-rrow${isMe(e) ? ' is-me' : ''}">
            <b class="ol-rrow-pos">${e.pos}</b>
            <span class="ol-rrow-who">
              <span class="ol-rrow-name">${this._rankName(e)}</span>
              <span class="ol-rrow-best">${this._rankMatch(e.best, 'best') || this._rankMatch(e.wild, 'wild')}</span>
            </span>
            ${this._formHtml(e)}
            <span class="ol-rrow-wdl"><span>${this._wdlHtml(e)}</span><i>${t('Mecze: {n}', { n: fmt(e.games) })}</i></span>
            <span class="ol-rrow-goals">${e.gf || e.ga ? `${e.gf}:${e.ga}` : '—'}</span>
            <span class="ol-rrow-elo"><b>${e.elo}</b>${this._starsHtml(e.stars)}</span>
          </li>`
      )
      .join('');
    let me = '';
    if (rec?.rank && rec.rank > top.length) me = t('Twoje miejsce: {n}. · {elo} Elo', { n: rec.rank, elo: rec.elo });
    else if (rec && rec.elo != null && !rec.rank) me = t('Rozegraj 5 szybkich meczów, żeby wejść do rankingu ({n}/5).', { n: Math.min(5, rec.games || 0) });
    return `
      <section class="ol-board" aria-label="${t('Ranking online')}">
        <header class="ol-rank-head">
          <div>
            <span class="ol-rank-kicker">${t('Szybkie mecze · Elo')}</span>
            <h2 class="ol-rank-title">${t('Najlepsi gracze')}</h2>
          </div>
          <p class="ol-rank-meta"><b>${fmt(data.rated)}</b><span>${t('graczy w rankingu')}</span></p>
        </header>
        ${top.length ? `<ol class="ol-podium">${podiumHtml}</ol>` : `<p class="ol-rank-note">${t('Ranking jeszcze pusty: zagraj szybki mecz!')}</p>`}
        ${
          rest.length
            ? `<div class="ol-rtable">
          <div class="ol-rrow is-head" aria-hidden="true"><span>#</span><span>${t('Gracz · najciekawszy wynik')}</span><span>${t('Forma')}</span><span>${t('W-R-P')}</span><span>${t('Bramki')}</span><span>${t('Elo')}</span></div>
          <ol class="ol-rlist">${rows}</ol>
        </div>`
            : ''
        }
        ${me ? `<p class="ol-rank-me">${icon('ball')}<span>${me}</span></p>` : ''}
        <p class="ol-rank-note">${t('Elo z szybkich meczów, w rankingu po 5 meczach. „Mecze” to wszystkie szybkie mecze gracza; bilans, bramki i wyniki liczą się od 10 grudnia 2026.')}</p>
      </section>`;
  }

  _rankName(e) {
    return e.name ? escapeHtml(e.name) : `<i class="ol-rank-anon">${t('Gracz bez nicku')}</i>`;
  }

  /** W-R-P (EN: W-D-L), the wins in green. */
  _wdlHtml(e) {
    if (!(e.w || e.d || e.l)) return '—';
    return `<span class="is-w">${e.w}</span>-<span class="is-d">${e.d}</span>-<span class="is-l">${e.l}</span>`;
  }

  /** The last five results, newest first: a chip each, the score and rival on hover / long press. */
  _formHtml(e) {
    const last = Array.isArray(e.last) ? e.last : [];
    const letter = { w: t('W'), d: t('R'), l: t('P') };
    const chips = last
      .map((m) => {
        const score = m.x === 'wo' ? t('walkower') : `${m.x}${m.so ? ` ${t('(karne)')}` : ''}`;
        const title = `${score} · ${m.vs || t('Rywal')}`;
        return `<i class="ol-form-chip is-${m.r}" title="${escapeHtml(title)}">${letter[m.r] || '?'}</i>`;
      })
      .join('');
    return `<span class="ol-form" aria-label="${t('Forma')}">${chips || `<i class="ol-form-none">—</i>`}</span>`;
  }

  /** The best win / the wildest match: "7:1 z Nick" (kind: 'best' | 'wild'). */
  _rankMatch(m, kind) {
    if (!m || !m.x) return '';
    const label = kind === 'best' ? t('Najwyższa wygrana') : t('Najwięcej goli');
    const cls = kind === 'wild' ? ` is-${m.r || 'd'}` : '';
    return `<span class="ol-rmatch is-${kind}${cls}"><i>${label}</i><b>${escapeHtml(m.x)}</b><span>${t('z {name}', { name: escapeHtml(m.vs || t('Rywal')) })}</span></span>`;
  }

  /** Own quick-match record from the server; notice = a quit to explain once. */
  setRecord(_rec, notice = null) {
    if (notice) this.notice = notice;
    if (this.visible) this.render();
  }

  _stopCooldownTick() {
    clearInterval(this._cdTimer);
    this._cdTimer = null;
  }

  /** The break on quick matches counts down on screen; at 0 the button comes back. */
  _syncCooldownTick() {
    const left = this.client.cooldownSec;
    if (!this.visible || !left || this.view !== 'hub') return this._stopCooldownTick();
    if (this._cdTimer) return;
    this._cdTimer = setInterval(() => {
      const sec = this.client.cooldownSec;
      if (!this.visible || this.view !== 'hub' || !sec) {
        this._stopCooldownTick();
        if (this.visible) this.render();
        return;
      }
      this.el.querySelectorAll('[data-ol-cd]').forEach((el) => {
        el.textContent = mmss(sec);
      });
    }, 1000);
  }

  _noticeHtml() {
    const n = this.notice;
    if (!n) return '';
    const text =
      n.strikes <= 1 || !n.cooldownSec
        ? t('Pierwszy walkower w ciągu doby to tylko ostrzeżenie. Następny oznacza przerwę od szybkich meczów.')
        : t('To {n}. walkower w ciągu doby: {min} min przerwy od szybkich meczów. Prywatny pokój z kodem działa normalnie.', {
            n: n.strikes,
            min: Math.round(n.cooldownSec / 60),
          });
    return `<div class="ol-notice" role="alert">
        ${icon('warn')}
        <div class="ol-notice-txt"><b>${t('Przegrana walkowerem: wyjście z meczu albo brak ruchu')}</b><span>${escapeHtml(text)}</span></div>
        <button type="button" class="fx-btn ol-btn-sm ol-notice-x" data-action="notice-close" aria-label="${t('Zamknij')}">${icon('close')}</button>
      </div>`;
  }

  setError(msg) {
    this.errorMsg = msg || '';
    if (this.visible) this.render();
  }

  /** ONLY THE STREFA (server/venue.js): ordinary online play off for a venue's tournament (null: back on). */
  setOnlineOff(off) {
    if (off) {
      this.queued = false;
      this.errorMsg = '';
    }
    if (this.visible) this.render();
  }

  setQueueStatus({ queued }) {
    this.queued = Boolean(queued);
    if (this.visible) this.render();
  }

  /** The place in the server's waiting line (null = not waiting). A new place only swaps the numbers. */
  setWaitLine(w) {
    const was = this.waitLine;
    this.waitLine = w || null;
    if (!this.visible) return;
    const pos = this.el.querySelector('[data-ol-wait-pos]');
    if (w && was && was.ask === w.ask && pos) {
      pos.textContent = String(w.position);
      const total = this.el.querySelector('[data-ol-wait-total]');
      if (total) total.textContent = t('z {total}', { total: w.total });
      return;
    }
    if (w) this.errorMsg = '';
    this.render();
  }

  // ---- STREFA
  /** TURNIEJ ZNAJOMYCH: this page's tournament (a 5-character code; the Strefa's link has 12). */
  _isTour() {
    return this.venue?.kind === 'friends' || /^[A-Z0-9]{5}$/.test(this.venueToken || '');
  }

  /** TURNIEJ ZNAJOMYCH: the tournament just created (server tour_created): its lobby comes next. */
  setTour(code) {
    this.venueToken = String(code || '').slice(0, 8) || null;
    this.venue = null;
    this.errorMsg = '';
    this.watch = null;
    if (this.visible) this.render();
  }

  /** The server's venue message (server/venue.js viewFor). */
  setVenue(msg) {
    if (!this.venueToken) return;
    // TURNIEJ ZNAJOMYCH: the owner ended it (closed) or it is gone: the ordinary hub, with a word why
    const tour = this._isTour();
    if (!msg?.ok || (tour && msg.open === false)) {
      // a wrong or old link: the ordinary online hub, with a word why
      forgetStrefa();
      this.venueToken = null;
      this.venue = null;
      this.client.venueLeave?.();
      this._dropVenueParam();
      this.setError(
        !tour
          ? t('Ten link do Strefy jest nieaktywny. Zeskanuj aktualny kod QR w lokalu.')
          : msg?.full
            ? t('Ten turniej jest pełny.')
            : msg?.ended || msg?.open === false
              ? t('Turniej się zakończył.')
              : t('Nie ma turnieju o tym kodzie. Sprawdź kod.')
      );
      return;
    }
    const prev = this.venue;
    this.venue = msg;
    this.venueAt = Date.now();
    // the way back without the QR code (net/venueDevice.js): kept while the Strefa is open, dropped once it closes
    if (msg.open || msg.opensAt) rememberStrefa(this.venueToken);
    else forgetStrefa();
    const drawnAt = msg.cup?.drawnAt || 0;
    if (drawnAt && drawnAt !== this._drawSeen) {
      // the cup was just drawn: show the bracket with the draw (once)
      const fresh = this._drawSeen === 0 ? prev && !prev.cup : true;
      this._drawSeen = drawnAt;
      this.venueSide = null;
      if (fresh) {
        this.venueDrawing = true;
        clearTimeout(this._vzDrawTimer);
        this._vzDrawTimer = setTimeout(() => {
          this.venueDrawing = false;
          if (this.visible && this.view === 'hub') this.render();
        }, 6500);
      }
    }
    // a challenge or a cup call: a buzz on a phone in the pocket
    const alert = `${(msg.incoming || []).map((c) => c.id).join(',')}|${msg.myTie ? `${msg.myTie.id}${msg.myTie.status}` : ''}`;
    if (alert !== this._vzAlerted) {
      const grew = (msg.incoming?.length || 0) > (prev?.incoming?.length || 0) || (msg.myTie && !prev?.myTie);
      this._vzAlerted = alert;
      if (grew) {
        try {
          navigator.vibrate?.([180, 90, 180]);
        } catch {
          /* no vibration (an iPhone has none) */
        }
        // a cup call: also the referee's whistle (a loud venue, a phone on the table; muted with the game's sound)
        if (msg.myTie && !prev?.myTie) {
          try {
            this.getAudio?.()?.playWhistle?.('fulltime');
          } catch {
            /* no sound */
          }
        }
      }
    }
    if (this.visible && this.view === 'hub') this.render();
  }

  setVenueNote({ key, name } = {}) {
    const who = name || t('Rywal');
    this.venueNote =
      key === 'declined'
        ? t('{name} nie przyjmuje wyzwania.', { name: who })
        : key === 'busy'
          ? t('{name} jest teraz zajęty.', { name: who })
          : key === 'cup'
            ? t('Grasz w pucharze: czekaj na wezwanie na swój mecz.')
            : key === 'alone'
              ? t('Rywal wyszedł z szatni. Poszukaj kolejnego meczu.')
              : key === 'full'
                ? t('Wszystkie boiska są zajęte. Spróbujcie za chwilę albo kliknij „Szukam rywala”, żeby stanąć w kolejce.')
                : key === 'idle'
                  ? t('Za długo w szatni, a inni czekają na boisko. Kliknij „Szukam rywala”, żeby wrócić do kolejki.')
                  : '';
    clearTimeout(this._vzNoteTimer);
    this._vzNoteTimer = setTimeout(() => {
      this.venueNote = '';
      if (this.visible && this.view === 'hub') this.render();
    }, 5000);
    if (this.visible && this.view === 'hub') this.render();
  }

  /** The Strefa was closed for good on this page: the link's ?s= goes from the address bar. */
  _dropVenueParam() {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('s') || u.searchParams.has('t')) {
        u.searchParams.delete('s');
        u.searchParams.delete('t'); // (TURNIEJ ZNAJOMYCH: a friend's link)
        window.history.replaceState(window.history.state, '', u.toString());
      }
    } catch {
      /* ignore */
    }
  }

  _syncVenueTick() {
    const ticking = Boolean(
      this.visible &&
        this.venueToken &&
        this.view === 'hub' &&
        ((this.venue?.myTie?.leftSec != null && !this.venue.myTie.here) || this.venue?.tour?.cupLeftSec > 0) // (TURNIEJ ZNAJOMYCH: the cup's countdown)
    );
    if (!ticking) {
      clearInterval(this._vzTimer);
      this._vzTimer = null;
      return;
    }
    if (this._vzTimer) return;
    this._vzTimer = setInterval(() => {
      const cupEl = this.el.querySelector('[data-vz-cup]');
      if (cupEl) cupEl.textContent = mmss(Math.max(0, (this.venue?.tour?.cupLeftSec || 0) - (Date.now() - this.venueAt) / 1000));
      const el = this.el.querySelector('[data-vz-left]');
      const left = tieLeft(this.venue, this.venueAt);
      if (!cupEl && (!el || left == null)) return this._syncVenueTick();
      if (el && left != null) el.textContent = mmss(left);
    }, 1000);
  }

  setLobby(lobby) {
    this.lobby = lobby;
    this._pickEnd = lobby?.pickLeftMs != null ? performance.now() + lobby.pickLeftMs : null;
    if (!this._canPick()) this.pickSlot = null;
    this.queued = false;
    this.waitLine = null;
    this.errorMsg = '';
    this.view = lobby ? 'lobby' : 'hub';
    if (!lobby || lobby.status !== 'countdown') this.countdownSec = 0;
    if (this.visible) this.render();
  }

  /** SZYBKIE REAKCJE (onlineEmotes.js): where the bubble button docks in the room (its footer), or null. */
  emoteSlot() {
    return this.visible && this.view === 'lobby' && this.lobby ? this.el.querySelector('[data-emote-slot]') : null;
  }

  /** SZYBKIE REAKCJE: the player's card a bubble shows by (the bench's name plate of that side). */
  emoteAnchor(team) {
    if (!this.visible || (team !== 'red' && team !== 'blue')) return null;
    return this.el.querySelector(`.ol-bench.is-${team} .ol-bench-who`);
  }

  setCountdown(sec) {
    this.countdownSec = sec || 0;
    if (this.visible) this.render();
  }

  /** OGLĄDANIE: in the stands of a room (patch: { code, lobby, countdown } merged in; null: out). */
  setWatch(patch) {
    if (!patch) {
      this.watch = null;
    } else {
      if (!this.watch) {
        this.tab = 'play';
        this.queued = false;
        this.waitLine = null;
        this.errorMsg = '';
      }
      this.watch = { ...(this.watch || {}), ...patch };
      if (patch.lobby && patch.lobby.status !== 'countdown') this.watch.countdown = 0;
      this.view = 'hub';
    }
    if (this.visible) this.render();
  }

  /** OGLĄDANIE: how many watch the room (a player's lobby or the watcher's own card). */
  setWatchers(n) {
    if (this.lobby) this.lobby.watchers = n;
    if (this.watch?.lobby) this.watch.lobby.watchers = n;
    if (this.visible && (this.lobby || this.watch)) this.render();
  }

  /** The nick sent to the server: an offensive one (the server refuses it anyway) goes as the default. */
  _wireNick() {
    return this.nick && !isOffensiveName(this.nick) ? this.nick : t('Kibic R22');
  }

  _saveNick(v) {
    this.nick = String(v || '').slice(0, 18);
    const bad = isOffensiveName(this.nick);
    const inp = this.el?.querySelector('#ol-nick-inp');
    inp?.classList.toggle('is-bad', bad);
    inp?.setAttribute('aria-invalid', String(bad));
    const hint = this.el?.querySelector('[data-ol-nick-bad]');
    if (hint) hint.hidden = !bad;
    try {
      localStorage.setItem(NICK_KEY, this.nick);
    } catch {
      /* ignore */
    }
    if (this.venueToken) {
      clearTimeout(this._vzNickTimer);
      this._vzNickTimer = setTimeout(() => this.client.venueJoin(this.venueToken, this._wireNick()).catch(() => {}), 700);
    }
  }

  _randomWislaSquad() {
    const picked = pickAutoSquads(this.roster, { randomize: true });
    return picked.red.slice(0, 6);
  }

  // ---------------------------------------------------------------------------------------------
  // Choosing the six (Wisła only: a Twierdza club has exactly six). A place opens the list of the
  // roster (keepers for the goal); a player already on the bench swaps places. The places not chosen
  // are drawn by the server when the match starts (quick match: after PICK_SEC, room.js).
  // ---------------------------------------------------------------------------------------------
  _bySlug(slug) {
    if (!this._slugIndex) {
      const idx = new Map();
      const add = (pl) => pl?.slug && !idx.has(pl.slug) && idx.set(pl.slug, pl);
      this.roster.forEach(add);
      CLUBS.forEach((c) => c.squad.forEach(add));
      this._slugIndex = idx;
    }
    return this._slugIndex.get(slug) || null;
  }

  /** ROZWAŁKA: a place of the six that only sits out (4 na 4: MAYHEM.SLOTS play); never one to choose. */
  _sitsOut(i) {
    return Boolean(this.lobby?.settings?.mayhem) && !MAYHEM.SLOTS.includes(i);
  }

  /**
   * My six by slug and which places I chose (null: an older server that sends no slugs).
   * (ROZWAŁKA: the two who sit out count as not chosen, so the server draws them.)
   */
  _mySix() {
    const me = this.lobby?.[this.client.team];
    if (!me || !Array.isArray(me.slugs) || me.slugs.length < 6) return null;
    const picked = Array.isArray(me.picked) ? me.picked.slice(0, 6).map(Boolean) : ALL_PICKED();
    return { slugs: me.slugs.slice(0, 6), picked: picked.map((p, i) => p && !this._sitsOut(i)) };
  }

  _canPick() {
    const l = this.lobby;
    if (!l || l.status !== 'lobby' || !this._mySix()) return false;
    return !(this.client.team === 'blue' && l.settings?.blueClubId);
  }

  _sendSix(slugs, picked, extra = {}) {
    const me = this.lobby?.[this.client.team];
    if (me) {
      me.slugs = slugs.slice(); // drawn at once; the server's lobby confirms it
      me.picked = picked.slice();
      me.ready = false;
    }
    this.client.updateLobby({ squad: slugs.map((slug) => ({ slug })), picked, ready: false, ...extra });
  }

  _pickPlayer(i, slug) {
    const six = this._mySix();
    if (!six || !this._bySlug(slug) || i < 0 || i > 5 || this._sitsOut(i)) return;
    const { slugs, picked } = six;
    const j = slugs.indexOf(slug);
    if (j >= 0 && j !== i) {
      [slugs[i], slugs[j]] = [slugs[j], slugs[i]];
      [picked[i], picked[j]] = [picked[j], picked[i]];
    } else {
      slugs[i] = slug;
    }
    picked[i] = true;
    this._sendSix(slugs, picked);
    // the next place still to choose opens by itself (close the list to stop)
    const next = picked.findIndex((p, k) => !p && k > i && !this._sitsOut(k));
    this.pickSlot = next >= 0 ? next : null;
    if (this.pickSlot == null) this._padKey = `pick-slot|${i}`;
    this.render();
  }

  _pickerHtml() {
    const i = this.pickSlot;
    const six = this._mySix();
    if (i == null || !six) return '';
    const team = this.client.team;
    const roles = [t('BR'), t('OBR'), t('OBR'), t('POM'), t('POM'), t('NAP')];
    const list = this.roster
      .filter((p) => p?.slug && Boolean(p.isGK) === (i === 0))
      .sort((a, b) => getOverallRating(b) - getOverallRating(a));
    const items = list
      .map((p) => {
        const at = six.slugs.indexOf(p.slug);
        const here = at === i && six.picked[i];
        const onBench = at >= 0 && six.picked[at] && at !== i;
        const src = getPlayerPortraitUrl(p, team);
        const fb = getTeamPortraitUrl(p, team);
        const pos = getPositionMeta(p.pos);
        return `<button type="button" class="ol-pick-row${here ? ' is-here' : ''}${onBench ? ' is-taken' : ''}" data-action="pick-player" data-val="${escapeHtml(p.slug)}" aria-pressed="${here}">
            <img class="ol-slot-portrait" src="${escapeHtml(src)}" alt="" data-fallback="${escapeHtml(fb)}" />
            <span class="ol-slot-num">${escapeHtml(getShirtNumber(p))} · ${escapeHtml(pos.code)}</span>
            <span class="ol-slot-name">${escapeHtml(getSurname(p))}</span>
            <span class="ol-pick-tag">${here ? `${icon('check')}${t('Na tym miejscu')}` : onBench ? t('Na ławce: {role} (zamiana)', { role: roles[at] }) : ''}</span>
            <span class="ol-slot-ovr">${getOverallRating(p)}</span>
          </button>`;
      })
      .join('');
    return `
      <div class="ol-picker is-${team}" role="dialog" aria-modal="true" aria-label="${t('Wybierz zawodnika')}">
        <div class="ol-picker-card">
          <header class="ol-picker-head">
            <div>
              <span class="fx-next-kicker">${this.lobby?.settings?.mayhem ? t('Miejsce {n} z 4', { n: MAYHEM.SLOTS.indexOf(i) + 1 }) : t('Miejsce {n} z 6', { n: i + 1 })} · ${roles[i]}</span>
              <b>${i === 0 ? t('Wybierz bramkarza') : t('Wybierz zawodnika')}</b>
            </div>
            ${this._pickEnd != null ? `<span class="ol-pick-clock">${icon('clock')}<b data-pick-clock>${mmss(this._pickLeft())}</b></span>` : ''}
            <button type="button" class="fx-btn ol-btn-sm ol-picker-close" data-action="pick-close" aria-label="${t('Zamknij')}">${icon('close')}</button>
          </header>
          <div class="ol-picker-list">${items}</div>
        </div>
      </div>`;
  }

  _pickLeft() {
    return this._pickEnd == null ? 0 : Math.max(0, (this._pickEnd - performance.now()) / 1000);
  }

  /** The pick clock ticks on the page (the server's timer is the real one; the lobby re-sends what is left). */
  _syncPickTick() {
    const on = Boolean(this.visible && this.view === 'lobby' && this._pickEnd != null && this.lobby?.status === 'lobby');
    if (!on) {
      clearInterval(this._pickTick);
      this._pickTick = null;
      return;
    }
    if (this._pickTick) return;
    this._pickTick = setInterval(() => {
      const els = this.el.querySelectorAll('[data-pick-clock]');
      if (!els.length || this._pickEnd == null) return this._syncPickTick();
      const left = this._pickLeft();
      els.forEach((el) => {
        el.textContent = mmss(left);
        el.closest('.ol-pick-clock')?.classList.toggle('is-low', left <= 10);
      });
    }, 250);
  }

  /** TURNIEJ ZNAJOMYCH: the link a friend opens the tournament with (?t=CODE). */
  _tourUrl(code) {
    const u = new URL(window.location.href);
    for (const k of ['room', 's', 'tv']) u.searchParams.delete(k);
    u.searchParams.set('t', String(code || ''));
    return u.toString();
  }

  _inviteUrl(code) {
    const u = new URL(window.location.href);
    u.searchParams.set('room', code);
    return u.toString();
  }

  _statusHtml() {
    const dot = `<span class="ol-dot ${this.connected ? 'is-ok' : ''}"></span>`;
    if (!this.connected) return `${dot}<i>${t('Serwer')}</i><em>${t('łączę…')}</em>`;
    const ping = this.pingMs != null ? `<em>${this.pingMs} ms</em>` : '';
    return `${dot}<i>Online</i><b>${Math.max(1, this.onlinePlayers)}</b>${ping}`;
  }

  async _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action.startsWith('lj-')) return; // KLOCKOWA ŻONGLERKA handles its own buttons

    if (action === 'legal') {
      openLegal(btn.dataset.val || 'terms');
      return;
    }
    if (action === 'back') {
      // STREFA: a cup player who leaves misses the call (3 min, then a walkover): ask first
      if (this.venueToken && this.venue?.me?.inCup && !window.confirm(this._isTour() ? t('Grasz w pucharze. Jeśli wyjdziesz z turnieju, nie dostaniesz wezwania na mecz i po 3 minutach przegrasz walkowerem. Wyjść?') : t('Grasz w pucharze. Jeśli wyjdziesz ze Strefy, nie dostaniesz wezwania na mecz i po 3 minutach przegrasz walkowerem. Wyjść?'))) return;
      if (this.venueToken) {
        this.client.venueQueue(false);
        this.client.venueLeave();
      }
      this.client.stopWatching?.();
      this.watch = null;
      this.client.cancelWait?.();
      this.waitLine = null;
      this.client.cancelQueue();
      this.client.leaveRoom();
      this.lobby = null;
      this.view = 'hub';
      this.queued = false;
      this.onBack?.();
      return;
    }

    // ---- STREFA
    if (action.startsWith('v-')) {
      this._venueAction(action, btn.dataset.val || '');
      return;
    }

    if (action === 'hub-join') {
      this._setHubFocus('join');
      const input = this.el.querySelector('[data-field="join-code"]');
      if (this.el.classList.contains('has-pad')) {
        this._padKey = 'field|join-code';
        this._applyPadFocus(true);
      }
      input?.focus({ preventScroll: true });
      return;
    }

    if (action === 'tab') {
      const tab = btn.dataset.val === 'ranking' ? 'ranking' : 'play';
      if (tab !== this.tab) {
        this.tab = tab;
        this._padKey = null;
        this.render();
        if (tab === 'ranking') this._pullRanking(true);
      }
      return;
    }

    if (action === 'notice-close') {
      this.notice = null;
      this.render();
      return;
    }

    if (action === 'quick' || action === 'quick-mayhem') {
      this.errorMsg = '';
      this.notice = null;
      this.queuedMayhem = action === 'quick-mayhem'; // (the queue's card says which rival is looked for)
      try {
        await this.client.quickMatch(this._wireNick(), { mayhem: this.queuedMayhem });
      } catch (err) {
        this.setError(err?.message || t('Błąd połączenia.'));
      }
      return;
    }

    if (action === 'cancel-wait') {
      this.client.cancelWait?.();
      this.waitLine = null;
      this.render();
      return;
    }

    if (action === 'cancel-queue') {
      this.client.cancelQueue();
      this.queued = false;
      this.render();
      return;
    }

    if (action === 'tour-create') {
      // TURNIEJ ZNAJOMYCH: a new tournament (server tour_created -> setTour, then its lobby)
      this.errorMsg = '';
      try {
        await this.client.tourCreate(this._wireNick());
      } catch (err) {
        this.setError(err?.message || t('Nie udało się założyć turnieju.'));
      }
      return;
    }

    if (action === 'create') {
      this.errorMsg = '';
      try {
        await this.client.createRoom(this._wireNick());
      } catch (err) {
        this.setError(err?.message || t('Błąd tworzenia pokoju.'));
      }
      return;
    }

    if (action === 'join') {
      const code = this.joinCodeInput.trim().toUpperCase();
      if (code.length < 3) {
        this.setError(t('Wpisz 4-znakowy kod pokoju.'));
        return;
      }
      this.errorMsg = '';
      if (/^[A-Z0-9]{5}$/.test(code)) {
        // TURNIEJ ZNAJOMYCH: 5 characters is a tournament's code (a room's has 4)
        this.venueToken = code;
        this.venue = null;
        this.render();
        this.client.venueJoin(code, this._wireNick()).catch(() => {});
        return;
      }
      try {
        await this.client.joinRoom(code, this._wireNick());
      } catch (err) {
        this.setError(err?.message || t('Nie udało się dołączyć.'));
      }
      return;
    }

    if (action === 'watch') {
      const code = this.joinCodeInput.trim().toUpperCase();
      if (code.length < 3) {
        this.setError(t('Wpisz 4-znakowy kod pokoju.'));
        return;
      }
      if (code.length === 5) {
        this.setError(t('To kod turnieju. Kliknij „Wejdź”, a w turnieju obejrzysz mecze znajomych.'));
        return;
      }
      this.errorMsg = '';
      try {
        await this.client.watchRoom(code, this._wireNick());
      } catch (err) {
        this.setError(err?.message || t('Nie udało się dołączyć.'));
      }
      return;
    }

    if (action === 'stop-watch') {
      this.client.stopWatching();
      this.watch = null;
      this.render();
      return;
    }

    if (action === 'copy-link' && this.lobby?.code) {
      const link = this._inviteUrl(this.lobby.code);
      try {
        await navigator.clipboard.writeText(link);
        this.copied = true;
        this.render();
        setTimeout(() => {
          this.copied = false;
          if (this.visible) this.render();
        }, 2000);
      } catch {
        this.setError(t('Link do pokoju: {link}', { link }));
      }
      return;
    }

    if (action === 'leave-room') {
      this.client.leaveRoom();
      this.lobby = null;
      this.view = 'hub';
      this.countdownSec = 0;
      this.render();
      return;
    }

    if (action === 'toggle-ready' && this.lobby) {
      const me = this.lobby[this.client.team];
      if (!me?.ready && this.lobby.venue && venueBlock(this.venue?.phoneOnly !== false)) return this.render(); // STREFA: only a phone, no controller
      this.client.updateLobby({ ready: !me?.ready });
      return;
    }

    if (action === 'captain' && this.lobby) {
      // OPASKA KAPITANA: the armband to one of my outfielders (the server keeps the slug)
      if (btn.dataset.val) this.client.updateLobby({ captain: btn.dataset.val });
      return;
    }

    if (action === 'shuffle-squad' && this.lobby) {
      const squad = this._randomWislaSquad();
      this.pickSlot = null;
      this.client.updateLobby({ squad, picked: ALL_PICKED(), ...(this.client.team === 'blue' ? { blueClubId: null } : {}), ready: false });
      return;
    }

    if (action === 'pick-slot' && this._canPick()) {
      const i = Number(btn.dataset.val);
      this.pickSlot = i >= 0 && i <= 5 && !this._sitsOut(i) ? i : null;
      this.render();
      return;
    }

    if (action === 'pick-player' && this.pickSlot != null && this._canPick()) {
      this._pickPlayer(this.pickSlot, btn.dataset.val || '');
      return;
    }

    if (action === 'pick-close') {
      const i = this.pickSlot;
      this.pickSlot = null;
      if (i != null) this._padKey = `pick-slot|${i}`;
      this.render();
      return;
    }

    if (action === 'pick-club' && this.lobby && this.client.team === 'blue') {
      this._pickClub(btn.dataset.val || null);
      return;
    }

    // ROZWAŁKA: the host's switch in a private room (the server refuses it when the rival's page is old)
    if (action === 'set-mode' && this.client.team === 'red' && !this.lobby?.isQuickMatch) {
      this.client.updateLobby({ mayhem: btn.dataset.val === 'mayhem', ready: false });
      return;
    }

    if (action === 'set-half' && this.client.team === 'red') {
      this.client.updateLobby({ halfDurationSec: Number(btn.dataset.val) || 120, ready: false });
      return;
    }

    if (action === 'set-weather' && this.client.team === 'red') {
      this.client.updateLobby({ weather: btn.dataset.val || 'clear', ready: false });
      return;
    }

    if (action === 'set-daytime' && this.client.team === 'red') {
      this.client.updateLobby({ daytime: DAYTIMES.some((d) => d.id === btn.dataset.val) ? btn.dataset.val : 'night', ready: false });
      return;
    }

    if (action === 'toggle-gg' && this.client.team === 'red') {
      this.client.updateLobby({ goldenGoal: !this.lobby?.settings?.goldenGoal, ready: false });
      return;
    }

    if (action === 'toggle-pens' && this.client.team === 'red') {
      this.client.updateLobby({ shootout: this.lobby?.settings?.shootout === false, ready: false });
      return;
    }
  }

  _venueAction(action, val) {
    this.errorMsg = '';
    // only a phone, never with a controller (net/venueDevice.js): nothing that starts a match
    if ((action === 'v-queue' || action === 'v-challenge' || action === 'v-accept') && venueBlock(this.venue?.phoneOnly !== false)) return this.render();
    if (action === 'v-queue') this.client.venueQueue(true);
    else if (action === 'v-cancel') this.client.venueQueue(false);
    else if (action === 'v-challenge' && val) this.client.venueChallenge(val);
    else if (action === 'v-uncall') this.client.venueChallenge(null);
    else if (action === 'v-accept' && val) this.client.venueAnswer(val, true);
    else if (action === 'v-decline' && val) this.client.venueAnswer(val, false);
    else if (action === 'v-side') {
      this.venueSide = val === 'cup' ? 'cup' : 'table';
      this.render();
    } else if (action === 'v-tmin' && val) {
      this.client.tourSet(Number(val)); // TURNIEJ ZNAJOMYCH: the owner's cup time
    } else if (action === 'v-tcup') {
      if (window.confirm(t('Zacząć puchar teraz? Mecze do tabeli, które trwają, zostaną dokończone. Potem tabela się zamknie.'))) this.client.tourCup();
    } else if (action === 'v-tend') {
      if (window.confirm(t('Zakończyć turniej dla wszystkich? Tabela i puchar znikną.'))) this.client.tourEnd();
    } else if (action === 'v-tcopy') {
      const link = this._tourUrl(this.venue?.tour?.code || this.venueToken);
      navigator.clipboard
        ?.writeText(link)
        .then(() => {
          this.copied = true;
          this.render();
          setTimeout(() => {
            this.copied = false;
            if (this.visible) this.render();
          }, 2000);
        })
        .catch(() => this.setError(t('Link do turnieju: {link}', { link })));
    } else if (action === 'v-watch' && val) {
      this.client.watchRoom(val, this._wireNick()).catch((err) => this.setError(err?.message || t('Nie udało się dołączyć.')));
    } else if (action === 'v-leave') {
      if (this.venue?.me?.inCup && !window.confirm(t('Grasz w pucharze. Jeśli wyjdziesz z turnieju, nie dostaniesz wezwania na mecz i po 3 minutach przegrasz walkowerem. Wyjść?'))) return;
      forgetStrefa();
      this.client.venueQueue(false);
      this.client.venueLeave();
      this.venueToken = null;
      this.venue = null;
      this._dropVenueParam();
      this.render();
    } else if (action === 'v-normal') {
      forgetStrefa(); // ordinary online play chosen: "Gra online" opens the hub again
      this.client.venueLeave();
      this.venueToken = null;
      this.venue = null;
      this._dropVenueParam();
      this.render();
    }
  }

  _onInput(e) {
    const t = e.target;
    if (t.dataset.field === 'nick') {
      this._saveNick(t.value);
    } else if (t.dataset.field === 'join-code') {
      this.joinCodeInput = t.value.toUpperCase().slice(0, 6);
    }
  }

  _onChange(e) {
    const t = e.target;
    if (t.dataset.field === 'blue-club' && this.client.team === 'blue') this._pickClub(t.value || null);
  }

  _pickClub(clubId) {
    this.pickSlot = null;
    if (!clubId) {
      // back to Wisła: six places to choose (the rest drawn at the start)
      this.client.updateLobby({ blueClubId: null, squad: this._randomWislaSquad(), picked: NONE_PICKED(), ready: false });
      return;
    }
    const club = getClub(clubId);
    if (club) this.client.updateLobby({ blueClubId: club.id, squad: club.squad.slice(0, 6), picked: ALL_PICKED(), ready: false });
  }

  _onImgError(e) {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    const fb = img.dataset.fallback;
    if (fb && !img.dataset.triedFallback) {
      img.dataset.triedFallback = '1';
      img.src = fb;
    } else {
      img.classList.add('is-broken');
    }
  }

  render() {
    if (!this.visible) return;
    const active = document.activeElement;
    const focusField = active && this.el.contains(active) ? active.dataset?.field : null;
    const caret = focusField && typeof active.selectionStart === 'number' ? active.selectionStart : null;

    const inLobby = this.view === 'lobby' && this.lobby;
    this._vzBlock = this._inVenue() ? venueBlock(this.venue?.phoneOnly !== false) : null; // STREFA: only a phone, never with a controller
    // the same screen drawn again (a Strefa update, a lobby change, the ranking): no entrance animations
    // again (they would flash on every update) and the scrolled lists stay where they were
    const viewKey = `${inLobby ? `lobby:${this.lobby.code}` : this.venueToken ? `venue:${this.venue ? (this.venue.open ? 'open' : 'closed') : 'wait'}` : `hub:${this.tab}${this.watch ? `:watch:${this.watch.code}` : ''}`}`;
    const steady = this._viewKey === viewKey;
    this._viewKey = viewKey;
    const scrolls = steady ? SCROLLERS.map((sel) => this.el.querySelector(sel)?.scrollTop || 0) : null;
    const juggleFocus = Boolean(this.juggle?.hasFocus());
    const menu = this._isMenuHub();
    // a key-focused button of the menu keeps the focus through a re-render (a live update, the ranking)
    const focusKey = menu && !focusField && active && this.el.contains(active) && active.dataset?.action ? this._keyOf(active) : null;
    this.el.innerHTML = menu
      ? `<div class="ol-shell is-menu${steady ? ' is-steady' : ''}">${this._renderHub()}</div>`
      : `
      <div class="ol-shell ${inLobby ? 'is-lobby' : 'is-hub'}${steady ? ' is-steady' : ''}">
        ${this._renderTop(inLobby)}
        ${inLobby ? this._renderLobby() : this._renderVenue()}
      </div>
    `;
    if (this.visible) this.onBackdrop?.(menu);
    if (focusKey) Array.from(this.el.querySelectorAll('button[data-action]')).find((el) => this._keyOf(el) === focusKey)?.focus({ preventScroll: true });

    this._syncJuggle(juggleFocus);
    if (focusField) {
      const el = this.el.querySelector(`[data-field="${focusField}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        if (caret != null && typeof el.setSelectionRange === 'function') el.setSelectionRange(caret, caret);
      }
    }
    if (scrolls) {
      SCROLLERS.forEach((sel, i) => {
        const el = scrolls[i] ? this.el.querySelector(sel) : null;
        if (el) el.scrollTop = scrolls[i];
      });
    }
    this._applyPadFocus();
    this._syncCooldownTick();
    this._syncVenueTick();
    this._syncPickTick();
    this._syncBlockWatch();
  }

  /** KLOCKOWA ŻONGLERKA: into the drawn slot (waiting for a rival / in the room / the Strefa), else away. */
  _syncJuggle(refocus = false) {
    if (!this.juggle) return;
    const slot = this.el.querySelector('[data-juggle-slot]');
    if (!slot) {
      this.juggle.detach();
      return;
    }
    // the player list is a dialog over the room: the game closes for it (the launcher stays under it)
    if (this.pickSlot != null) this.juggle.close();
    this.juggle.attach(slot, { refocus: refocus && this.pickSlot == null });
  }

  _juggleSlotHtml() {
    return '<div class="lj-slot" data-juggle-slot></div>';
  }

  _renderVenue() {
    return renderVenue(this.venue, {
      juggleHtml: this._juggleSlotHtml(),
      nick: this.nick,
      nickBad: isOffensiveName(this.nick),
      connected: this.connected,
      errorHtml: this._errorHtml(),
      note: this.venueNote,
      side: this.venueSide,
      drawing: this.venueDrawing,
      receivedAt: this.venueAt,
      block: this._vzBlock,
      friends: this._isTour(), // TURNIEJ ZNAJOMYCH
      copied: this.copied,
    });
  }

  /** In the Strefa or its dressing room: playing is only for a phone without a controller (net/venueDevice.js). */
  _inVenue() {
    return Boolean(this.visible && (this.venueToken || this.lobby?.venue));
  }

  /**
   * STREFA: the screen stays on while the phone waits for something (a rival, an answer, a cup call, the dressing
   * room): a phone that sleeps loses the connection and misses the call (3 min, then a walkover).
   */
  _syncWake() {
    const me = this.venue?.me;
    const want = Boolean(
      this._inVenue() &&
        document.visibilityState === 'visible' &&
        (this.view === 'lobby' || me?.queued || me?.out || me?.inCup || this.venue?.myTie || this.venue?.incoming?.length)
    );
    if (want && (!this._wake || this._wake.released) && !this._wakeAsking) {
      this._wakeAsking = true;
      Promise.resolve(navigator.wakeLock?.request?.('screen'))
        .then((lock) => {
          this._wake = lock || null;
        })
        .catch(() => {})
        .finally(() => {
          this._wakeAsking = false;
        });
    } else if (!want && this._wake && !this._wake.released) {
      this._wake.release().catch(() => {});
      this._wake = null;
    }
  }

  /** Watch the device while in the Strefa: a controller plugged in locks the buttons at once, unplugged frees them. */
  _syncBlockWatch() {
    if (!this._inVenue()) {
      if (this._wake && !this._wake.released) this._wake.release().catch(() => {});
      this._wake = null;
      clearInterval(this._vzBlockTimer);
      this._vzBlockTimer = null;
      return;
    }
    if (this._vzBlockTimer) return;
    this._vzBlockTimer = setInterval(() => {
      if (!this._inVenue()) return this._syncBlockWatch();
      this._syncWake();
      const block = venueBlock(this.venue?.phoneOnly !== false);
      if (block === this._vzBlock) return;
      this._vzBlock = block;
      if (block) {
        // a controller just plugged in: out of the search, the challenge and "ready"
        if (this.venue?.me?.queued) this.client.venueQueue(false);
        if (this.venue?.me?.out) this.client.venueChallenge(null);
        if (this.view === 'lobby' && this.lobby?.venue && this.lobby[this.client.team]?.ready) this.client.updateLobby({ ready: false });
      }
      this.render();
    }, 700);
  }

  // ---------------------------------------------------------------------------------------------
  // Gamepad: stick / d-pad moves a focus ring to the nearest control in that direction, A presses it,
  // B goes back (cancel the search / leave the room / main menu), Start = "Gotowy do gry" in the room.
  // ---------------------------------------------------------------------------------------------
  handleGamepadNav(nav) {
    if (!nav || !this.visible) return;
    this.el.classList.add('has-pad');
    const items = this._padItems();
    let cur = items.find((el) => this._keyOf(el) === this._padKey) || null;

    if (nav.cancel && this.juggle?.isOpen) {
      this.juggle.close(); // B folds the game up first (it never leaves the room from inside it)
      return;
    }
    if (nav.cancel && this.pickSlot != null) {
      this.el.querySelector('[data-action="pick-close"]')?.click();
      return;
    }
    if (nav.cancel) {
      this._goBack();
      return;
    }
    if (nav.start && this.view === 'lobby') {
      const ready = this.el.querySelector('[data-action="toggle-ready"]:not([disabled])');
      if (ready) {
        this._padKey = this._keyOf(ready);
        ready.click();
      }
      return;
    }
    // RANKING: 50 places are a long list with nothing to press in it: up / down scroll it (at its top, up goes
    // back to the tabs as anywhere else)
    if (nav.dy && !nav.dx && this.view === 'hub' && this.tab === 'ranking' && this._padScrollRanking(Math.sign(nav.dy))) return;
    if (!items.length) return;
    if (nav.dx || nav.dy) {
      cur = cur ? this._padStep(items, cur, Math.sign(nav.dx || 0), Math.sign(nav.dy || 0)) : this._padDefault(items);
    } else if (nav.confirm || nav.start) {
      if (!cur) {
        cur = this._padDefault(items);
      } else {
        if (cur.tagName === 'INPUT') cur.focus();
        else cur.click();
        return;
      }
    } else if (!cur) {
      cur = this._padDefault(items);
    }
    this._padKey = cur ? this._keyOf(cur) : null;
    this._applyPadFocus(true);
  }

  /** The pad's up / down on the RANKING tab: scroll the board (false: nothing left that way, move the focus). */
  _padScrollRanking(dir) {
    const el = ['.ol-modes', '.ol-shell'].map((sel) => this.el.querySelector(sel)).find((e) => e && e.scrollHeight > e.clientHeight + 4);
    if (!el) return false;
    const room = dir > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
    if (room < 2) return false;
    el.scrollBy({ top: dir * Math.round(el.clientHeight * 0.55), behavior: 'smooth' });
    return true;
  }

  _padItems() {
    // the open player list is a dialog: the pad stays inside it
    const root = this.el.querySelector('.ol-picker') || this.el;
    return Array.from(root.querySelectorAll('button[data-action]:not([disabled]), input[data-field]')).filter(
      (el) => el.getClientRects().length > 0
    );
  }

  _keyOf(el) {
    if (!el) return null;
    return el.dataset.action ? `${el.dataset.action}|${el.dataset.val ?? ''}` : `field|${el.dataset.field}`;
  }

  _padDefault(items) {
    const pick = (sel) => items.find((el) => el.matches(sel));
    return (
      pick('.ol-pick-row.is-here') ||
      pick('[data-action="pick-player"]') ||
      pick('[data-action="toggle-ready"]') ||
      pick('[data-action="cancel-wait"]') ||
      pick('[data-action="stop-watch"]') ||
      pick('[data-action="quick"], [data-action="cancel-queue"]') ||
      pick('.sm-tile.is-focused') ||
      pick('.ol-club.is-on') ||
      items[0]
    );
  }

  /** Nearest control from cur in direction (dx, dy) on screen (stays put when there is none). */
  _padStep(items, cur, dx, dy) {
    const r0 = cur.getBoundingClientRect();
    const cx = r0.left + r0.width / 2;
    const cy = r0.top + r0.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height / 2;
      // how far ahead in the pressed direction, the gap between the edges, and how far off the line it sits
      const along = dx ? (ex - cx) * dx : (ey - cy) * dy;
      const gap = dx ? (dx > 0 ? r.left - r0.right : r0.left - r.right) : dy > 0 ? r.top - r0.bottom : r0.top - r.bottom;
      if (along <= 4 || gap < -Math.min(r.width, r.height) * 0.5) continue;
      const off = dx ? Math.abs(ey - cy) : Math.abs(ex - cx);
      if (off > along * 1.6 + 48) continue; // roughly in that direction, not across the screen
      const score = Math.max(0, gap) + along * 0.25 + off * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    // the hub's tiles reach far to the right of everything above them: up still finds the way there
    if (!best && dy < 0 && cur.classList.contains('sm-tile')) {
      const pick = (sel) => items.find((el) => el.matches(sel));
      best = pick('[data-action="cancel-queue"]') || pick('[data-field="join-code"]') || pick('[data-field="nick"]');
    }
    return best || cur;
  }

  _applyPadFocus(scroll = false) {
    if (!this.el.classList.contains('has-pad')) return;
    for (const el of this.el.querySelectorAll('.is-pad-focus')) el.classList.remove('is-pad-focus');
    const items = this._padItems();
    let target = this._padKey ? items.find((el) => this._keyOf(el) === this._padKey) || null : null;
    if (!target && this._padKey) {
      // the focused control is gone (view changed, button disabled): fall back to the main one
      target = items.length ? this._padDefault(items) : null;
      this._padKey = target ? this._keyOf(target) : null;
    }
    if (!target) return;
    if (target.dataset.hub) this._setHubFocus(target.dataset.hub);
    target.classList.add('is-pad-focus');
    if (scroll) target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  _renderTop(inLobby) {
    const roomChip = inLobby && !this.lobby.venue
      ? `<div class="fx-chip ol-room-chip"><i>${t('Pokój')}</i><b>${escapeHtml(this.lobby.code)}</b></div>
         <button type="button" class="fx-btn ol-copy-btn ${this.copied ? 'is-done' : ''}" data-action="copy-link">
           ${icon(this.copied ? 'check' : 'globe')}<span>${this.copied ? t('Skopiowano') : t('Kopiuj link')}</span>
         </button>`
      : '';
    const vt = this.venueToken && !this.watch
      ? this._isTour()
        ? {
            h1: t('Turniej znajomych'),
            kicker: this.venue?.tour ? t('Kod {code} · organizuje {name}', { code: this.venue.tour.code, name: serverText(this.venue.tour.ownerName) || t('Kibic R22') }) : t('Kod {code}', { code: this.venueToken }),
          }
        : venueTitle(this.venue?.name)
      : null;
    return `
      <header class="fx-top ol-top${vt ? ' is-venue' : ''}">
        <span class="fx-top-crest">${WISLA_CREST_IMG}</span>
        <div class="fx-title">
          <span class="fx-kicker">${vt ? escapeHtml(vt.kicker) : t('1 na 1 · przez internet')}</span>
          <h1 class="fx-h1">${vt ? escapeHtml(vt.h1) : t('Gra online')}</h1>
        </div>
        <div class="fx-chips">
          ${roomChip}
          <div class="fx-chip ol-net-chip" data-ol-status>${this._statusHtml()}</div>
        </div>
        ${
          inLobby
            ? `<button type="button" class="fx-btn fx-btn-exit" data-action="leave-room">${icon('back')}<span>${t('Opuść pokój')}</span></button>`
            : `<button type="button" class="fx-btn fx-btn-exit" data-action="back">${icon('back')}<span>${t('Menu główne')}</span></button>`
        }
      </header>
    `;
  }

  _errorHtml() {
    return this.errorMsg
      ? `<div class="ol-error" role="alert">${icon('warn')}<span>${escapeHtml(this.errorMsg)}</span></div>`
      : '';
  }

  /** Online is full: one card with the place in the line instead of the three modes. */
  _waitHtml() {
    const w = this.waitLine;
    const what = w.ask === 'create_room' ? t('Prywatny pokój') : w.ask === 'join_room' ? t('Dołącz kodem') : t('Szybki mecz');
    return `
          <article class="ol-mode ol-wait" style="--i:0" role="status">
            <span class="ol-mode-ico">${icon('clock')}</span>
            <div class="ol-mode-copy">
              <h2 class="ol-mode-title">${t('Serwer pełny: czekasz w kolejce')}</h2>
              <p class="ol-mode-sub">${t('Gdy zwolni się miejsce, wejdziesz automatycznie.')}
                ${t('Czekasz na: {what}.', { what })}</p>
            </div>
            <div class="ol-mode-act ol-wait-act">
              <div class="ol-wait-place">
                <span>${t('Miejsce w kolejce')}</span>
                <b data-ol-wait-pos>${w.position}</b>
                <i data-ol-wait-total>${t('z {total}', { total: w.total })}</i>
              </div>
              <button type="button" class="fx-btn" data-action="cancel-wait">${icon('close')}<span>${t('Zrezygnuj')}</span></button>
            </div>
          </article>`;
  }

  /** OGLĄDANIE: one card instead of the three modes while the watched room has not started its match. */
  _watchHtml() {
    const w = this.watch;
    const l = w.lobby || {};
    const player = (p, fallback) =>
      p
        ? `<li class="${p.ready ? 'is-ready' : ''}">${icon(p.ready ? 'check' : 'shirt')}<b>${escapeHtml(serverText(p.name) || t('Kibic R22'))}</b><span>${p.ready ? t('czeka na start') : t('wybiera skład')}</span></li>`
        : `<li class="is-empty">${icon('clock')}<b>${fallback}</b></li>`;
    const status = w.countdown > 0
      ? t('Mecz startuje za {n}…', { n: w.countdown })
      : l.red && l.blue
        ? t('Gracze szykują się do meczu. Obraz pojawi się sam, gdy zacznie się mecz.')
        : t('Czekamy na drugiego gracza. Obraz pojawi się sam, gdy zacznie się mecz.');
    return `
          <article class="ol-mode ol-wait ol-watch" style="--i:0" role="status">
            <span class="ol-mode-ico">${icon('eye')}</span>
            <div class="ol-mode-copy">
              <h2 class="ol-mode-title">${t('Oglądasz pokój {code}', { code: escapeHtml(w.code || l.code || '') })}</h2>
              <p class="ol-mode-sub" aria-live="polite">${escapeHtml(status)}</p>
              <ul class="ol-watch-players">
                ${player(l.red, t('Nie ma gospodarza'))}
                ${player(l.blue, t('Czekamy na rywala'))}
              </ul>
              ${l.watchers ? `<p class="ol-note ol-watchers">${icon('eye')}<span>${t('Oglądają: {n}', { n: l.watchers })}</span></p>` : ''}
            </div>
            <div class="ol-mode-act ol-wait-act">
              <button type="button" class="fx-btn" data-action="stop-watch">${icon('close')}<span>${t('Przestań oglądać')}</span></button>
            </div>
          </article>`;
  }

  /** ONLY THE STREFA: one card instead of the three modes while a venue's tournament has the server. */
  _offHtml(o) {
    const until = onlineOffUntil(o);
    return `
          <article class="ol-mode ol-wait ol-off" style="--i:0" role="status">
            <span class="ol-mode-ico">${icon('clock')}</span>
            <div class="ol-mode-copy">
              <h2 class="ol-mode-title">${t('Tymczasowo niedostępne')}</h2>
              <p class="ol-mode-sub">${until ? escapeHtml(t('Zapraszamy po {until}.', { until })) : t('Zapraszamy wkrótce.')}</p>
            </div>
            <div class="ol-mode-act">
              <button type="button" class="fx-btn" data-action="back">${icon('back')}<span>${t('Menu główne')}</span></button>
            </div>
          </article>`;
  }

  // ---- THE HUB: the main menu's look (StartScreen's backdrop behind, a tile per way to play) ----
  _isMenuHub() {
    return !(this.view === 'lobby' && this.lobby) && !(this.venueToken && !this.watch);
  }

  /** The tiles. One click does it, except "Dołącz kodem", which asks for the code first. */
  _hubTiles() {
    const cd = this.client.cooldownSec;
    const busy = this._hubBusy();
    const off = !this.connected || busy;
    const rec = this.client.record;
    return [
      { id: 'quick', action: 'quick', icon: 'play', label: t('Szybki mecz'), badge: t('1 na 1'), disabled: off || this.queued || Boolean(cd), cd },
      { id: 'mayhem', action: 'quick-mayhem', icon: 'bolt', label: t('Rozwałka'), badge: t('4 na 4'), disabled: off || this.queued || Boolean(cd) || !this.client.serverMayhem, cd },
      { id: 'room', action: 'create', icon: 'shirt', label: t('Prywatny pokój'), badge: t('Kod i link'), disabled: off },
      { id: 'tour', action: 'tour-create', icon: 'tower', label: t('Turniej'), badge: t('Z pucharem'), disabled: off },
      { id: 'join', action: 'hub-join', icon: 'globe', label: t('Dołącz kodem'), badge: t('Z kodem'), disabled: off },
      { id: 'ranking', action: 'tab', val: 'ranking', icon: 'trophy', label: t('Ranking'), badge: rec?.rank ? t('{n}. miejsce', { n: rec.rank }) : 'TOP 50', disabled: false },
    ];
  }

  _tileHtml(tile, i) {
    const badge =
      tile.cd && !this.queued
        ? `<span class="sm-tile-badge" data-ol-cd>${mmss(tile.cd)}</span>`
        : `<span class="sm-tile-badge">${escapeHtml(tile.badge)}</span>`;
    const wait =
      tile.id === 'mayhem'
        ? `<span class="ol-tile-wait" data-ol-mq ${this.client.mayhemWaiting > 0 ? '' : 'hidden'}>${t('ktoś czeka')}</span>`
        : '';
    return `<button type="button" class="sm-tile${this._hubId() === tile.id ? ' is-focused' : ''}" data-hub="${tile.id}" data-action="${tile.action}"${
      tile.val ? ` data-val="${tile.val}"` : ''
    } style="--i:${i}"${tile.disabled ? ' disabled' : ''}>
        <span class="sm-tile-label">${tile.label}</span>
        ${badge}${wait}
        <span class="sm-tile-ico">${icon(tile.icon)}</span>
      </button>`;
  }

  /** One card in place of the ways to play: the line, watching, online off for a venue's tournament. */
  _hubBusy() {
    return Boolean(this.client.onlineOff || this.watch || this.waitLine);
  }

  /** The way to play the left side describes. */
  _hubId() {
    if (this._hubBusy()) return null;
    return this.queued ? (this.queuedMayhem ? 'mayhem' : 'quick') : this.hubFocus;
  }

  _focusHead(kicker, title, desc) {
    return `
        <p class="sm-focus-kicker">${kicker}</p>
        <h1 class="sm-focus-title">${title}</h1>
        <p class="sm-focus-desc">${desc}</p>`;
  }

  /** Left side: what the lit tile does (or what is going on: looking for a rival, the line, watching). */
  _hubFocusHtml() {
    const net = t('1 na 1 · przez internet');
    const onlineOff = this.client.onlineOff;
    if (onlineOff) return this._offHtml(onlineOff);
    if (this.watch) return this._watchHtml();
    if (this.waitLine) return this._waitHtml() + this._juggleSlotHtml();
    if (this.queued) {
      return `${this._focusHead(net, this.queuedMayhem ? t('Rozwałka') : t('Szybki mecz'), this.queuedMayhem ? t('Szukam rywala do Rozwałki…') : t('Szukam rywala…'))}
        <div class="ol-queue">
          <span class="ol-queue-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <button type="button" class="fx-btn" data-action="cancel-queue">${icon('close')}<span>${t('Anuluj')}</span></button>
        </div>
        ${this._juggleSlotHtml()}`;
    }
    const cd = this.client.cooldownSec;
    const cooldown = cd
      ? `<div class="ol-cooldown" title="${t('Przerwa za opuszczanie szybkich meczów')}">${icon('clock')}<span>${t('Odczekaj')}</span><b data-ol-cd>${mmss(cd)}</b></div>`
      : '';
    const chips = (...list) => `<div class="sm-focus-vs">${list.join('')}</div>`;
    const chip = (text, live = false) => `<span class="sm-focus-chip${live ? ' is-live' : ''}">${text}</span>`;
    const note = (text) => `<span class="sm-focus-note">${text}</span>`;
    switch (this.hubFocus) {
      case 'mayhem':
        return `${this._focusHead(net, t('Rozwałka'), t('4 na 4 w szklanej klatce: mury w bramkach, skrzynki, bez sędziego i autów. Osobna kolejka, bez rankingu.'))}
          ${cooldown || chips(chip(t('4 na 4'), true), note(t('Bez rankingu')))}`;
      case 'room':
        return `${this._focusHead(net, t('Prywatny pokój'), t('Mecz ze znajomym po kodzie albo linku. Gospodarz gra Wisłą w domowych strojach, gość wybiera Wisłę w wyjazdowych albo jeden z 17 klubów Twierdzy.'))}
          ${chips(chip(t('6 na 6'), true), note(t('Gospodarz może też włączyć Rozwałkę')))}`;
      case 'tour':
        return `${this._focusHead(net, t('Turniej'), t('Turniej znajomych dla całej paczki: kod dla wszystkich, tabela i puchar.'))}
          ${chips(chip(t('Tabela'), true), chip(t('Puchar')))}`;
      case 'join':
        return `${this._focusHead(net, t('Dołącz kodem'), t('Masz kod od znajomego? Wpisz go i zagraj albo tylko oglądaj mecz.'))}
          <div class="ol-join">
            <input class="ol-code-input" data-field="join-code" maxlength="6" value="${escapeHtml(this.joinCodeInput)}"
              placeholder="${t('KOD')}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="${t('Kod pokoju')}" />
            <button type="button" class="fx-btn fx-btn-primary" data-action="join" ${this.connected ? '' : 'disabled'}>${icon('play')}<span>${t('Wejdź')}</span></button>
            <button type="button" class="fx-btn ol-btn-watch" data-action="watch" ${this.connected ? '' : 'disabled'} title="${t('Oglądaj mecz w tym pokoju')}">${icon('eye')}<span>${t('Oglądaj')}</span></button>
          </div>`;
      case 'ranking': {
        const rec = this.client.record;
        return `${this._focusHead(t('Szybkie mecze · Elo'), t('Ranking'), t('Najlepsi gracze szybkich meczów. Do rankingu wchodzi się po 5 meczach.'))}
          ${chips(chip('TOP 50', true), rec?.played ? note(t('Ukończone szybkie mecze: {done} z {played}', { done: rec.done, played: rec.played })) : '')}`;
      }
      default:
        return `${this._focusHead(
          net,
          t('Szybki mecz'),
          cd
            ? t('Za opuszczanie meczów masz chwilę przerwy. Prywatny pokój z kodem działa normalnie.')
            : t('Serwer dobierze wolnego rywala. Wyjście w trakcie meczu to walkower i przerwa od szybkich meczów.')
        )}
          ${cooldown || chips(chip(t('6 na 6'), true), note(t('Liczy się do rankingu')))}`;
    }
  }

  /** The nick the rival sees, the own level, and the terms: under every way to play. */
  _playerHtml() {
    const rec = this.client.record;
    const bad = isOffensiveName(this.nick);
    const rank =
      rec?.elo != null && !this.queued // (no room for it beside the search and the juggling on a phone)
        ? `<p class="ol-player-rank">${this._starsHtml(rec.stars)}<span>${
            rec.rank ? t('Ranking {elo} · {n}. miejsce', { elo: rec.elo, n: rec.rank }) : rec.games ? t('Ranking {elo}', { elo: rec.elo }) : t('Ranking {elo} · pierwsze mecze ustalą Twój poziom', { elo: rec.elo })
          }</span></p>`
        : '';
    return `
      <div class="ol-player">
        <div class="ol-player-row">
          <label class="ol-player-nick">
            <span>${t('Twój nick')}</span>
            <input id="ol-nick-inp" class="ol-text-input${bad ? ' is-bad' : ''}" data-field="nick" maxlength="18" value="${escapeHtml(this.nick)}"
              placeholder="${t('Kibic R22')}" autocomplete="nickname" spellcheck="false"${bad ? ' aria-invalid="true"' : ''} aria-describedby="ol-nick-bad" />
          </label>
          ${rank}
        </div>
        <span id="ol-nick-bad" class="ol-field-bad" data-ol-nick-bad${bad ? '' : ' hidden'}>${t('Ten nick jest obraźliwy. Rywal i ranking zobaczą:')} <b>„${t('Kibic R22')}”</b></span>
        <p class="ol-legal">${t('Nie wpisuj imienia i nazwiska. Grając online, akceptujesz')} <button type="button" data-action="legal" data-val="terms">${t('Regulamin')}</button>. <button type="button" data-action="legal" data-val="privacy">${t('Polityka prywatności')}</button></p>
      </div>`;
  }

  _renderHub() {
    const ranking = this.tab === 'ranking';
    const info = this.getPad?.();
    const pad = Boolean(info?.connected) || this.el.classList.contains('has-pad');
    this._playStation = Boolean(info?.isPlayStation);
    this.el.classList.toggle('has-pad', pad);
    const backKey = pad ? padGlyph('b', this._playStation) : keyCap('Esc');
    const back = ranking
      ? `<button type="button" class="sm-back" data-action="tab" data-val="play">${icon('back')}<span>${t('Gra online')}</span>${backKey}</button>`
      : `<button type="button" class="sm-back" data-action="back">${icon('back')}<span>${t('Menu główne')}</span>${backKey}</button>`;
    const alerts = `<div class="ol-alerts">${this._noticeHtml()}${this.client.onlineOff && !ranking ? '' : this._errorHtml()}</div>`;
    const brand = `
      <div class="sm-brand">
        <span class="fx-top-crest">${WISLA_CREST_IMG}</span>
        <span class="ol-brand-title">${t('Gra online')}</span>
      </div>
      <div class="sm-tools"><div class="sm-tool-btn ol-net-chip" data-ol-status>${this._statusHtml()}</div></div>`;
    if (ranking) {
      return `
      <div class="sm-ui ol-menu is-ranking">
        ${brand}
        ${alerts}
        <div class="ol-board-col">
          <div class="sm-crumb">${back}</div>
          <section class="ol-modes is-ranking" aria-label="${t('Ranking online')}">${this._rankingHtml()}</section>
        </div>
      </div>`;
    }
    const tiles = this._hubTiles();
    return `
      <div class="sm-ui ol-menu">
        ${brand}
        ${alerts}
        <div class="ol-left">
          <section class="sm-focus ol-focus" aria-live="polite">${this._hubFocusHtml()}</section>
          ${this._hubBusy() ? '' : this._playerHtml()}
        </div>
        <nav class="sm-tiles ol-tiles" aria-label="${t('Tryby gry online')}">
          <div class="sm-crumb">${back}</div>
          ${tiles.map((tile, i) => this._tileHtml(tile, i)).join('')}
        </nav>
        <footer class="sm-foot">
          <span class="sm-foot-hint sm-kb-only">${keyCap('left')}${keyCap('right')}<span>${t('Nawigacja')}</span></span>
          <span class="sm-foot-hint sm-kb-only">${keyCap('Enter')}<span>${t('Wybierz')}</span></span>
          <span class="sm-foot-hint sm-pad-only">${padGlyph('dpad', this._playStation)}<span>${t('Nawigacja')}</span></span>
          <span class="sm-foot-hint sm-pad-only">${padGlyph('a', this._playStation)}<span>${t('Wybierz')}</span></span>
        </footer>
      </div>`;
  }

  /** Another tile lit (mouse, keys, pad): only the left side changes. */
  _setHubFocus(id) {
    if (!id || id === this.hubFocus) return;
    this.hubFocus = id;
    if (this.queued) return;
    if (this._hubBusy()) return;
    this.el.querySelectorAll('.ol-tiles .sm-tile').forEach((b) => b.classList.toggle('is-focused', b.dataset.hub === id));
    const focus = this.el.querySelector('.ol-focus');
    if (!focus) return;
    focus.innerHTML = this._hubFocusHtml();
    focus.classList.remove('is-swap');
    void focus.offsetWidth; // (the little entrance again)
    focus.classList.add('is-swap');
  }

  _onHubPointer(e) {
    if (e.pointerType !== 'mouse') return;
    if (document.activeElement?.dataset?.field === 'join-code') return; // typing a code: it stays
    const tile = e.target.closest?.('.ol-tiles .sm-tile:not([disabled])');
    if (tile) this._setHubFocus(tile.dataset.hub);
  }

  _onHubFocusIn(e) {
    const tile = e.target.closest?.('.ol-tiles .sm-tile');
    if (tile) this._setHubFocus(tile.dataset.hub);
  }

  /** Keyboard on the hub: the arrows walk the buttons (as the pad does), Enter presses, Esc goes back. */
  _onKeyDown(e) {
    if (!this.visible || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isLegalOpen()) return;
    if (this.view !== 'hub' || !this._isMenuHub() || this.juggle?.isOpen) return;
    const field = e.target?.closest?.('input, textarea');
    if (field) {
      if (e.code === 'Escape') field.blur();
      else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && field.dataset.field === 'join-code') this.el.querySelector('[data-action="join"]:not([disabled])')?.click();
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
    if (step) {
      if (this.tab === 'ranking' && step[1] && this._padScrollRanking(step[1])) return e.preventDefault();
      const items = this._padItems();
      if (!items.length) return;
      const at = items.includes(document.activeElement) ? document.activeElement : items.find((el) => el.matches('.sm-tile.is-focused'));
      const next = at ? this._padStep(items, at, step[0], step[1]) : this._padDefault(items);
      e.preventDefault();
      next?.focus({ preventScroll: false });
    } else if (e.code === 'Escape' || e.code === 'Backspace') {
      e.preventDefault();
      this._goBack();
    } else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !this.el.contains(document.activeElement)) {
      e.preventDefault();
      this.el.querySelector('.sm-tile.is-focused:not([disabled])')?.click();
    }
  }

  /** B / Esc: out of the queue, the line or the watched room first, then back a screen. */
  _goBack() {
    const back = this.waitLine
      ? this.el.querySelector('[data-action="cancel-wait"]')
      : this.queued
        ? this.el.querySelector('[data-action="cancel-queue"]')
        : this.el.querySelector('[data-action="stop-watch"], [data-action="leave-room"]') ||
          (this.view === 'hub' && this.tab === 'ranking' ? this.el.querySelector('[data-action="tab"][data-val="play"]') : null) ||
          this.el.querySelector('[data-action="back"]');
    back?.click();
  }

  // Lobby squads arrive sanitized by the server (no portrait slug / idx / ovr): match them back to the
  // local Wisła roster or a Twierdza club squad so the lobby shows the same portraits and ratings as the draft.
  _lookupPlayer(p) {
    if (!p) return null;
    if (!this._playerIndex) {
      const idx = new Map();
      const add = (pl) => {
        if (!pl) return;
        const key = `${pl.display}|${pl.surname}`.toUpperCase();
        if (!idx.has(key)) idx.set(key, pl);
      };
      this.roster.forEach(add);
      CLUBS.forEach((c) => c.squad.forEach(add));
      this._playerIndex = idx;
    }
    return this._playerIndex.get(`${p.display}|${p.surname}`.toUpperCase()) || null;
  }

  _renderBench(team, slot, { club = null, isMe = false } = {}) {
    // ROZWAŁKA: 4 na 4, so four places to choose (MAYHEM.SLOTS, as its draft offline). The two who sit out
    // (one of them comes on as KLON) are not shown: the server draws them when the match starts.
    const sitsOut = (i) => this._sitsOut(i);
    const roles = [t('BR'), t('OBR'), t('OBR'), t('POM'), t('POM'), t('NAP')];
    const bySlug = Array.isArray(slot?.slugs) && slot.slugs.length >= 6 ? slot.slugs.slice(0, 6).map((s) => this._bySlug(s)) : null;
    const local = (slot?.squad || []).slice(0, 6).map((p, i) => bySlug?.[i] || this._lookupPlayer(p) || p);
    // a place not chosen yet is drawn when the match starts: "?" for both players
    const chosen = (i) => !Array.isArray(slot?.picked) || Boolean(slot.picked[i]);
    const known = local.filter((_, i) => chosen(i) && !sitsOut(i));
    const avg = known.length ? Math.round(known.reduce((a, p) => a + getOverallRating(p), 0) / known.length) : null;
    const canPick = isMe && this._canPick();
    const teamLabel = team === 'red' ? t('Czerwoni') : t('Niebiescy');
    const clubLabel = team === 'red' ? t('Wisła Kraków · domowe') : club ? club.name : t('Wisła Kraków · wyjazdowe');
    const crest = club
      ? `<img class="ol-bench-crest" src="${club.crestUrl}" alt="" width="100" height="120" />`
      : `<span class="ol-bench-crest">${WISLA_CREST_IMG}</span>`;
    const state = !slot ? t('Wolne') : slot.ready ? t('Gotowy') : t('Wybiera');
    // OPASKA KAPITANA: the server's captain slot (null: none of my places chosen yet); a C on each of my
    // chosen outfielders (lit: the captain), the rival's captain only shows it
    const capSlot = Number.isInteger(slot?.captain) ? slot.captain : -1;
    const canCap = isMe && slot && !slot.ready;
    const capHtml = (p, i) => {
      if (i < 1 || !chosen(i) || p?.pos === 'Bramkarze') return '';
      const on = i === capSlot;
      if (!canCap) return on ? `<span class="ol-slot-cap is-on is-static" title="${escapeHtml(t('Kapitan'))}">C</span>` : '';
      const name = p?.display || getSurname(p);
      return `<button type="button" class="ol-slot-cap${on ? ' is-on' : ''}" data-action="captain" data-val="${escapeHtml(slot.slugs?.[i] || p?.slug || '')}" aria-pressed="${on}" title="${escapeHtml(on ? t('{name}: kapitan', { name }) : t('{name}: daj opaskę kapitana', { name }))}">C</button>`;
    };

    const rows = slot
      ? local
          .map((p, i) => {
            if (sitsOut(i)) return '';
            const hit = canPick
              ? `<button type="button" class="ol-slot-hit" data-action="pick-slot" data-val="${i}" aria-label="${t('Zmień: {role}', { role: roles[i] })}"></button>`
              : '';
            if (!chosen(i)) {
              return `
              <li class="ol-slot is-open ${i === 0 ? 'is-gk' : ''}${canPick ? ' can-pick' : ''}${this.pickSlot === i && isMe ? ' is-picking' : ''}">
                ${hit}
                <span class="ol-slot-role">${roles[i]}</span>
                <span class="ol-slot-portrait ol-slot-q" aria-hidden="true">?</span>
                <span class="ol-slot-num">${canPick ? t('Kliknij, aby wybrać') : ''}</span>
                <span class="ol-slot-name">${t('Losowo')}</span>
                <span class="ol-slot-ovr">–</span>
              </li>`;
            }
            const src = getPlayerPortraitUrl(p, team);
            const fb = getTeamPortraitUrl(p, team);
            const cap = capHtml(p, i);
            return `
              <li class="ol-slot ${i === 0 ? 'is-gk' : ''}${canPick ? ' can-pick' : ''}${this.pickSlot === i && isMe ? ' is-picking' : ''}${cap ? ' has-cap' : ''}">
                ${hit}
                <span class="ol-slot-role">${roles[i]}</span>
                <img class="ol-slot-portrait" src="${escapeHtml(src)}" alt="" data-fallback="${escapeHtml(fb)}" />
                <span class="ol-slot-num">${escapeHtml(getShirtNumber(p))}</span>
                <span class="ol-slot-name">${escapeHtml(getSurname(p))}</span>
                <span class="ol-slot-ovr">${getOverallRating(p)}</span>
                ${cap}
              </li>`;
          })
          .join('')
      : `<li class="ol-slot-empty">
           <span class="ol-wait-ring" aria-hidden="true"></span>
           <span>${team === 'blue' ? t('Czekam na rywala. Wyślij mu link albo kod pokoju.') : t('Czekam na gospodarza…')}</span>
         </li>`;

    const canShuffle = isMe && slot && (team === 'red' || !club);
    return `
      <section class="ol-bench is-${team}${isMe ? ' is-me' : ''}${slot?.ready ? ' is-ready' : ''}" aria-label="${teamLabel}">
        <header class="ol-bench-head">
          <div class="ol-bench-plate">
            <span class="ol-bench-title">${teamLabel}</span>
            <span class="ol-bench-role">${isMe ? t('Ty') : t('Rywal')}</span>
          </div>
          <div class="ol-bench-meta">
            <span class="ol-ready-tag${slot?.ready ? ' is-on' : ''}">${slot?.ready ? icon('check') : ''}${state}</span>
            ${avg != null ? `<span>${t('śr.')} <b>${avg}</b></span>` : ''}
          </div>
        </header>
        <div class="ol-bench-who">
          ${crest}
          <div class="ol-bench-who-txt">
            <b>${escapeHtml(serverText(slot?.name) || (team === 'blue' ? t('Wolne miejsce') : '—'))}</b>
            <span>${escapeHtml(clubLabel)}</span>
            ${slot ? this._rankHtml(slot.rep) : ''}
            ${!isMe && slot ? this._repHtml(slot.rep) : ''}
          </div>
        </div>
        <ol class="ol-slots">${rows}</ol>
        <div class="ol-bench-foot">
          ${
            canShuffle
              ? `<button type="button" class="fx-btn ol-btn-sm" data-action="shuffle-squad">${icon('shuffle')}<span>${t('Losuj skład Wisły')}</span></button>`
              : `<span>${slot ? (club ? `${escapeHtml(club.sponsor)} · ${t('śr.')} ${club.avgOvr}` : t('Kadra Wisły Kraków')) : ''}</span>`
          }
        </div>
      </section>
    `;
  }

  /** RANKING: 1..5 stars (server reputation.js). */
  _starsHtml(stars) {
    const s = Math.max(1, Math.min(5, Number(stars) | 0 || 1));
    return `<span class="ol-stars" role="img" aria-label="${t('{n} z 5 gwiazdek', { n: s })}">${'★'.repeat(s)}<i>${'☆'.repeat(5 - s)}</i></span>`;
  }

  /** A seat's level and controller (both seats): stars, the rating, keyboard / pad / phone. */
  _rankHtml(rep) {
    if (!rep || typeof rep !== 'object' || rep.stars == null) return '';
    const ctl = { kb: t('klawiatura'), pad: t('pad'), touch: t('telefon') }[rep.ctl] || '';
    const elo = Number.isFinite(rep.elo) ? rep.elo : null;
    return `<span class="ol-rank" title="${elo != null ? t('Ranking {elo}', { elo }) : ''}">${this._starsHtml(rep.stars)}${
      elo != null ? `<b>${elo}</b>` : ''
    }${ctl ? `<span class="ol-ctl">${ctl}</span>` : ''}</span>`;
  }

  /** The rival's quick-match reliability (server: reputation.js publicInfo). */
  _repHtml(rep) {
    if (!rep || typeof rep !== 'object') return '';
    const rel = Number.isFinite(rep.rel) ? Math.max(0, Math.min(100, Math.round(rep.rel))) : null;
    if (rel == null) return `<span class="ol-rel is-new">${t('Nowy w szybkich meczach')}</span>`;
    return `<span class="ol-rel${rel < 70 ? ' is-low' : rel >= 90 ? ' is-good' : ''}" title="${t('Ile szybkich meczów dograł do końca')}">${t('Kończy {rel}% meczów', { rel })}</span>`;
  }

  _renderLobby() {
    const l = this.lobby;
    const myTeam = this.client.team;
    const me = l[myTeam];
    const rival = l[myTeam === 'red' ? 'blue' : 'red'];
    const isHost = myTeam === 'red';
    const s = l.settings || {};
    const clubId = s.blueClubId || '';
    const blueClub = clubId ? getClub(clubId) : null;
    const bothIn = Boolean(l.red && l.blue);

    const pills = (action, items, current) =>
      items
        .map(
          (it) =>
            `<button type="button" class="pill-btn ${current === it.val ? 'is-active' : ''}" data-action="${action}" data-val="${it.val}" ${isHost ? '' : 'disabled'} aria-pressed="${current === it.val}">${it.label}</button>`
        )
        .join('');

    const mayhem = Boolean(s.mayhem);
    const canMode = isHost && !l.isQuickMatch;
    const modePill = (val, label) =>
      `<button type="button" class="pill-btn ${mayhem === (val === 'mayhem') ? 'is-active' : ''}" data-action="set-mode" data-val="${val}" ${canMode && mayhem !== (val === 'mayhem') ? '' : 'disabled'} aria-pressed="${mayhem === (val === 'mayhem')}">${label}</button>`;
    const modeRow = `
        <div class="ol-set-row">
          <span class="setting-label">${t('Tryb')}</span>
          <div class="pill-group">${modePill('match', t('Mecz'))}${modePill('mayhem', t('Rozwałka'))}</div>
        </div>`;
    const settingsHtml = mayhem
      ? `
      <div class="ol-settings ol-settings-mayhem">
        ${modeRow}
        <ul class="vz-fixed-list ol-mh-rules">
          <li>${icon('bolt')}<span>${t('4 na 4 w szklanej klatce: wybierasz bramkarza i trzech w polu')}</span></li>
          <li>${icon('tower')}<span>${t('Mury w bramkach, skrzynki, smoczyca. Bez sędziego i bez fauli')}</span></li>
          <li>${icon('clock')}<span>${t('2 × 2 min, remis: złota bramka, bez karnych')}</span></li>
          <li>${icon('trophy')}<span>${t('Bez rankingu')}</span></li>
        </ul>
        ${isHost ? '' : `<p class="ol-note">${l.isQuickMatch ? t('Szybki mecz w Rozwałkę: zasady są stałe.') : t('Ustawienia meczu wybiera gospodarz.')}</p>`}
      </div>`
      : `
      <div class="ol-settings">
        ${l.isQuickMatch ? '' : modeRow}
        <div class="ol-set-row">
          <span class="setting-label">${t('Połowa')}</span>
          <div class="pill-group">${pills('set-half', [60, 120, 180].map((v) => ({ val: v, label: `${v / 60} min` })), s.halfDurationSec)}</div>
        </div>
        <div class="ol-set-row">
          <span class="setting-label">${t('Pogoda')}</span>
          <div class="pill-group">${pills('set-weather', WEATHERS.map((w) => ({ val: w.id, label: w.label })), s.weather)}</div>
        </div>
        <div class="ol-set-row">
          <span class="setting-label">${t('Pora')}</span>
          <div class="pill-group">${pills('set-daytime', DAYTIMES.map((d) => ({ val: d.id, label: d.label })), DAYTIMES.some((d) => d.id === s.daytime) ? s.daytime : 'night')}</div>
        </div>
        <div class="ol-set-row">
          <span class="setting-label">${t('Złota bramka')}</span>
          <div class="pill-group">
            <button type="button" class="pill-btn ${!s.goldenGoal ? 'is-active' : ''}" data-action="toggle-gg" ${isHost && s.goldenGoal ? '' : 'disabled'} aria-pressed="${!s.goldenGoal}">${t('Nie')}</button>
            <button type="button" class="pill-btn ${s.goldenGoal ? 'is-active' : ''}" data-action="toggle-gg" ${isHost && !s.goldenGoal ? '' : 'disabled'} aria-pressed="${Boolean(s.goldenGoal)}">${t('Tak')}</button>
          </div>
        </div>
        <div class="ol-set-row">
          <span class="setting-label">${t('Karne po remisie')}</span>
          <div class="pill-group">
            <button type="button" class="pill-btn ${s.shootout === false ? 'is-active' : ''}" data-action="toggle-pens" ${isHost && s.shootout !== false ? '' : 'disabled'} aria-pressed="${s.shootout === false}">${t('Nie')}</button>
            <button type="button" class="pill-btn ${s.shootout !== false ? 'is-active' : ''}" data-action="toggle-pens" ${isHost && s.shootout === false ? '' : 'disabled'} aria-pressed="${s.shootout !== false}">${t('Tak')}</button>
          </div>
        </div>
        ${isHost ? '' : `<p class="ol-note">${t('Ustawienia meczu wybiera gospodarz.')}</p>`}
      </div>`;

    const clubTiles = [
      `<button type="button" class="ol-club ${!clubId ? 'is-on' : ''}" data-action="pick-club" data-val="" title="${t('Wisła Kraków (stroje wyjazdowe)')}" aria-pressed="${!clubId}">
         <span class="ol-club-crest">${WISLA_CREST_IMG}</span><span class="ol-club-name">Wisła</span>
       </button>`,
      ...CLUBS.map(
        (c) => `<button type="button" class="ol-club ${clubId === c.id ? 'is-on' : ''}" data-action="pick-club" data-val="${escapeHtml(c.id)}" title="${escapeHtml(c.name)}" aria-pressed="${clubId === c.id}" style="--club:${c.ui.color}">
           <img class="ol-club-crest" src="${c.crestUrl}" alt="" width="100" height="120" /><span class="ol-club-name">${escapeHtml(c.code)}</span>
         </button>`
      ),
    ].join('');

    const blueName = blueClub ? blueClub.name : t('Wisła Kraków · wyjazdowe');
    const pickHtml =
      myTeam === 'blue'
        ? `<div class="ol-panel-head"><span class="fx-next-kicker">${t('Twoja drużyna')}</span><b>${escapeHtml(blueName)}</b></div>
           <div class="ol-clubs">${clubTiles}</div>`
        : `<div class="ol-panel-head"><span class="fx-next-kicker">${t('Rywal')}</span><b>${escapeHtml(l.blue ? blueName : t('Jeszcze nikt nie dołączył'))}</b></div>
           <p class="ol-note">${l.blue ? t('Gość wybiera drużynę: Wisłę w strojach wyjazdowych albo klub z Twierdzy Reymonta.') : t('Wyślij znajomemu link z przycisku „Kopiuj link” albo podyktuj mu kod pokoju.')}</p>`;

    const codeChars = String(l.code || '')
      .split('')
      .map((ch, i) => `<span style="--i:${i}">${escapeHtml(ch)}</span>`)
      .join('');

    let statusIco = 'warn';
    let statusCls = 'is-warn';
    let statusTxt = t('Czekam na drugiego gracza…');
    if (this.countdownSec > 0) {
      statusIco = 'play';
      statusCls = 'is-go';
      statusTxt = t('Mecz startuje za {n}…', { n: this.countdownSec });
    } else if (bothIn && me?.ready) {
      statusIco = 'check';
      statusCls = 'is-ready';
      statusTxt = rival?.ready ? t('Obaj gotowi!') : t('Jesteś gotowy. Czekam na rywala…');
    } else if (bothIn && this._canPick() && this._mySix()?.picked.some((p, i) => !p && !this._sitsOut(i))) {
      statusIco = 'shirt';
      statusCls = 'is-ready';
      statusTxt = t('Kliknij miejsce na swojej ławce i wybierz zawodnika. Miejsca bez wyboru dobierzemy losowo.');
    } else if (bothIn) {
      statusIco = 'check';
      statusCls = 'is-ready';
      statusTxt = rival?.ready
        ? t('Rywal jest gotowy. Kliknij „Gotowy do gry”.')
        : t('Obaj gracze w pokoju. Kliknij „Gotowy do gry”, gdy skończysz wybierać.');
    }

    // STREFA: no code to share; a counted (table / cup) match has its settings fixed
    const vz = l.venue || null;
    const vzKind = !vz
      ? ''
      : vz.tour // TURNIEJ ZNAJOMYCH
        ? vz.kind === 'cup'
          ? `${t('Puchar turnieju')} · ${TIE_LABELS()[vz.tie] || ''}`
          : vz.kind === 'league'
            ? t('Mecz do tabeli turnieju')
            : t('Mecz towarzyski w turnieju')
        : vz.kind === 'cup'
          ? `${t('Puchar Strefy')} · ${TIE_LABELS()[vz.tie] || ''}`
          : vz.kind === 'league'
            ? t('Mecz do tabeli Strefy')
            : t('Mecz towarzyski w Strefie');
    const vzFixed = vz?.locked
      ? `<div class="ol-panel vz-fixed">
          <div class="ol-panel-head"><span class="fx-next-kicker">${t('Ustawienia meczu')}</span><b>${t('Takie same dla wszystkich')}</b></div>
          <ul class="vz-fixed-list">
            <li>${icon('clock')}<span>${t('2 × 2 min')}</span></li>
            <li>${icon('shirt')}<span>${t('Obaj gracie Wisłą (gość w strojach wyjazdowych)')}</span></li>
            <li>${icon('ball')}<span>${t('Remis: rzuty karne')}</span></li>
            ${vz.kind === 'cup' ? `<li>${icon('trophy')}<span>${t('Bez rewanżu: zwycięzca idzie dalej')}</span></li>` : ''}
          </ul>
          <p class="ol-note">${t('Wybierz szóstkę i kliknij „Gotowy do gry”.')}${vz.kind === 'cup' ? ` ${t('Kto nie będzie gotowy w 3 minuty, przegrywa walkowerem.')}` : ''}</p>
        </div>`
      : '';
    return `
      <div class="ol-body ol-lobby-body${vz ? ' is-venue' : ''}">
        ${this._renderBench('red', l.red, { isMe: myTeam === 'red' })}
        <section class="ol-center" aria-label="${t('Pokój meczowy')}">
          ${vz ? venueBlockHtml(this._vzBlock) : ''}
          ${this._errorHtml()}
          <div class="ol-code-block${vz ? ' vz-room-head' : ''}">
            <span class="fx-next-kicker">${vz ? escapeHtml(vzKind) : t('Kod pokoju')}</span>
            ${vz ? `<b class="vz-room-vs">${escapeHtml(serverText(l.red?.name) || '')} <i>vs</i> ${escapeHtml(serverText(l.blue?.name) || '')}</b>` : `<div class="ol-code-tiles" aria-label="${t('Kod pokoju {code}', { code: escapeHtml(l.code) })}">${codeChars}</div>`}
            ${
              this.countdownSec > 0
                ? `<div class="ol-countdown" aria-live="assertive"><span>${t('Start za')}</span><b>${this.countdownSec}</b></div>`
                : isHost && !vz
                  ? `<p class="ol-note">${t('Link z kodem otwiera pokój od razu, także na telefonie.')}</p>`
                  : ''
            }
          </div>
          ${l.watchers && !vz ? `<p class="ol-note ol-watchers">${icon('eye')}<span>${t('Ten mecz oglądają: {n}', { n: l.watchers })}</span></p>` : ''}
          ${this._juggleSlotHtml()}
          ${
            vzFixed ||
            `<div class="ol-panel">
            <div class="ol-panel-head"><span class="fx-next-kicker">${t('Ustawienia meczu')}</span></div>
            ${settingsHtml}
          </div>
          <div class="ol-panel ol-pick">${pickHtml}</div>`
          }
        </section>
        ${this._renderBench('blue', l.blue, { club: blueClub, isMe: myTeam === 'blue' })}
      </div>

      <footer class="ol-footer">
        <div class="oemo-slot" data-emote-slot></div>
        <div class="draft-status-msg ${statusCls}" role="status" aria-live="polite">${icon(statusIco)}<span>${escapeHtml(statusTxt)}</span></div>
        ${
          this._pickEnd != null && l.status === 'lobby' && bothIn
            ? `<div class="ol-pick-clock${this._pickLeft() <= 10 ? ' is-low' : ''}" title="${t('Potem mecz rusza sam, a miejsca bez wyboru dobieramy losowo.')}">${icon('clock')}<span>${t('Wybór składu')}</span><b data-pick-clock>${mmss(this._pickLeft())}</b></div>`
            : ''
        }
        <button type="button" class="start-match-cta ol-ready-cta${me?.ready ? ' is-armed' : bothIn ? ' is-ready' : ''}" data-action="toggle-ready" ${bothIn && !(vz && this._vzBlock && !me?.ready) ? '' : 'disabled'}>
          ${me?.ready ? `${icon('check')}<span>${t('Gotowy')}<span class="ol-cta-extra"> · ${t('cofnij')}</span></span>` : `<span>${t('Gotowy do gry')}</span>`}
        </button>
      </footer>
      ${this._pickerHtml()}
    `;
  }

  dispose() {
    clearInterval(this._pickTick);
    clearInterval(this._vzBlockTimer);
    this.juggle?.dispose();
    this.el.removeEventListener('click', this._onClick);
    this.el.removeEventListener('change', this._onChange);
    this.el.removeEventListener('input', this._onInput);
    this.el.removeEventListener('error', this._onImgError, true);
    this.el.remove();
  }
}
