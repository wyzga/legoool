// WebSocket client for HEJ WISŁA GOOOL! Online (1v1):
//   - Auto-resolves WS URL: ?ws=... override -> localhost:3223 -> wss://web.wyzga.com/<base>ws
//   - Manages room lifecycle, quick-match queue, 2.5 s ping measurement, and mid-match reconnect
import { t } from '../i18n.js';
import { EMOTE_IDS } from '../ui/onlineEmotes.js';

// Server errors arrive with a Polish `message`: show the translated text by `code` (unknown codes: the server's text).
const SERVER_ERRORS = {
  SERVER_FULL: () => t('Serwer jest pełny, spróbuj za chwilę.'),
  TOO_MANY_ATTEMPTS: () => t('Za dużo prób. Odczekaj minutę.'),
  ROOM_NOT_FOUND: (code) => t('Nie znaleziono pokoju {code}.', { code }),
  ROOM_IN_PROGRESS: () => t('Mecz w tym pokoju już trwa.'),
  ROOM_FULL: () => t('Ten pokój jest już pełny (2/2).'),
  ROOM_EXPIRED: () => t('Pokój wygasł po dłuższej bezczynności.'),
  ROOM_ERROR: () => t('Błąd serwera w tym meczu. Pokój został zamknięty.'),
  QUIT_COOLDOWN: () => t('Za opuszczanie meczów masz przerwę od szybkich meczów. Prywatny pokój z kodem działa normalnie.'),
  ONLINE_OFF: (_code, m) => onlineOffText(m),
  VENUE_FULL: () => t('Inni czekają na boisko: wróć do Strefy i kliknij „Szukam rywala”.'),
  WATCH_FULL: (_code, m) => t('Ten mecz ogląda już {n} osób. Spróbuj później.', { n: Number(m?.max) || 6 }),
  // ROZWAŁKA online: only pages that know the mode sit in / watch such a room (server/room.js)
  NEEDS_UPDATE: () => t('W tym pokoju gra się w Rozwałkę. Odśwież stronę, żeby mieć nową wersję gry.'),
  RIVAL_OLD: () => t('Rywal ma starszą wersję gry. Rozwałka online ruszy, gdy odświeży stronę.'),
};

/** ONLY THE STREFA (server/venue.js setOnly): the time online play comes back ('HH:MM'), '' when none was given. */
export function onlineOffUntil(m) {
  return /^\d{2}:\d{2}$/.test(m?.until || '') ? m.until : '';
}

/** ONLY THE STREFA: the whole notice in one line (a refused request). */
export function onlineOffText(m) {
  const until = onlineOffUntil(m);
  return until ? t('Tymczasowo niedostępne, zapraszamy po {until}.', { until }) : t('Tymczasowo niedostępne, zapraszamy wkrótce.');
}

// A seat in a room outlives a reload of this tab (a phone that dropped the page in the background, a back
// gesture, a refresh): code + token in sessionStorage, this tab only (another tab must not take the seat
// over). The fresh page asks to be put back into the match under way (resumeSeat: hello { resume }).
const SEAT_KEY = 'hwg-online-seat';
const SEAT_MAX_MS = 3 * 3600 * 1000;
function saveSeat(code, team, token) {
  try {
    if (code && token) sessionStorage.setItem(SEAT_KEY, JSON.stringify({ code, team, token, at: Date.now() }));
    else sessionStorage.removeItem(SEAT_KEY);
  } catch {
    /* no storage: no resume */
  }
}
function loadSeat() {
  try {
    const s = JSON.parse(sessionStorage.getItem(SEAT_KEY) || 'null');
    if (!s || typeof s.code !== 'string' || typeof s.token !== 'string' || !(Date.now() - Number(s.at) < SEAT_MAX_MS)) return null;
    if (!/^[A-Z0-9]{1,8}$/.test(s.code) || !/^[A-Za-z0-9_-]{1,64}$/.test(s.token)) return null;
    return { code: s.code, team: s.team === 'blue' ? 'blue' : 'red', token: s.token };
  } catch {
    return null;
  }
}

// The device id the server signed (reputation.js): quick-match quits and finished matches count for it
const DEV_KEY = 'hwg-online-dev';
function loadDev() {
  try {
    const v = localStorage.getItem(DEV_KEY) || '';
    return /^[A-Za-z0-9_.-]{1,64}$/.test(v) ? v : '';
  } catch {
    return '';
  }
}
function saveDev(v) {
  try {
    if (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v)) localStorage.setItem(DEV_KEY, v);
  } catch {
    /* storage blocked: a new id per visit */
  }
}

// Server-generated default names and hyper-shot style labels (Polish on the wire) -> display text.
const SERVER_TEXTS = {
  Gospodarz: t('Gospodarz'),
  Gość: t('Gość'),
  Kibic: t('Kibic'),
  'Wolej!': t('Wolej!'),
  'Przewrotka!': t('Przewrotka!'),
  'Skorpion!': t('Skorpion!'),
  'Latający wolej!': t('Latający wolej!'),
  'Piętka z powietrza!': t('Piętka z powietrza!'),
};

/** Display text for a server-sent default name / style label (anything else is returned as is). */
export function serverText(s) {
  return (s && Object.prototype.hasOwnProperty.call(SERVER_TEXTS, s) && SERVER_TEXTS[s]) || s;
}

export function resolveOnlineWsUrl() {
  try {
    // ?ws= (another game server) only for development: on the real site a crafted link must not
    // point a player's game at someone else's server (whose data then lands in the page)
    const params = new URLSearchParams(window.location.search);
    const custom = params.get('ws');
    const local = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (custom && (import.meta.env.DEV || local)) return custom;
  } catch {
    /* ignore */
  }
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return `ws://${host}:3223`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${proto}//${window.location.host}${base}ws`;
}

const CONNECT_TIMEOUT_MS = 8000; // a handshake that has not opened by then is abandoned
const PONG_TIMEOUT_MS = 9000; // no pong for this long on an open socket = a dead connection
const RETRY_MIN_MS = 1200;
const RETRY_MAX_MS = 10000;

export class OnlineClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.url = resolveOnlineWsUrl();
    this.connected = false;
    this.connecting = false;
    this.pingMs = null;
    this.onlinePlayers = 0;
    this.waitingCount = 0; // players in the server's waiting line (online is full)

    this.code = null;
    this.team = null; // 'red' | 'blue'
    this.token = null;
    this._resuming = false; // a fresh page asking for its seat back (resumeSeat)
    this.name = 'Kibic';
    this._seq = 0;
    this._pingTimer = null;
    this._reconnectTimer = null;
    this._connectPromise = null;
    this._intentionalClose = false;
    this._keepAlive = false;
    this._retryDelay = 0;
    this._lastPongAt = 0;
    // own quick-match record from the server: { played, done, strikes, until (local ms), elo, stars, games, delta }
    this.record = null;
    // online is full: the place in the server's waiting line { position, total, ask } (null = not waiting)
    this.waiting = null;
    this._lastAsk = null; // the last request for a place (create / join / quick match)
    this._waitAsk = null; // the request the line holds: asked again when the socket comes back
    this.tvToken = null; // STREFA on the big screen (?tv=…): watches, never plays
    this.watchCode = null; // OGLĄDANIE: the room this page watches with its code (no seat)
    this.watchers = 0; // how many watch the room this page plays or watches in
    this.venueToken = null; // STREFA (server/venue.js): the secret link's token; asked in again after a reconnect
    this.onlineOff = null; // ONLY THE STREFA: { until, place } while ordinary online play is off for a tournament
  }

  _setWaiting(w) {
    this.waiting = w;
    if (!w) this._waitAsk = null;
    this.handlers.onWaitLine?.(w);
  }

  /** A request for a place; `wait`: this page can show the server's waiting line when online is full. */
  _ask(payload) {
    // the controller he plays with: the server pairs quick matches by it and shows it to the rival
    const ctl = this.handlers.getController?.();
    this._lastAsk = { ...payload, wait: 1, mh: 1, ...(ctl ? { ctl } : {}) };
    this.send(this._lastAsk);
  }

  /** Seconds until quick matches open again after walking out of some (0 = open). */
  get cooldownSec() {
    const until = this.record?.until || 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  }

  _setRecord(rec, notice = null) {
    const waitSec = Math.max(0, Number(rec?.waitSec) || 0);
    const prevElo = this.record?.elo;
    const elo = Number.isFinite(Number(rec?.elo)) && rec?.elo != null ? Math.round(Number(rec.elo)) : null;
    this.record = {
      played: Math.max(0, Number(rec?.played) || 0),
      done: Math.max(0, Number(rec?.done) || 0),
      strikes: Math.max(0, Number(rec?.strikes) || 0),
      until: waitSec ? Date.now() + waitSec * 1000 : 0,
      // RANKING (server reputation.js): null from a server without it
      elo,
      stars: elo != null ? Math.max(1, Math.min(5, Number(rec?.stars) | 0 || 3)) : null,
      games: Math.max(0, Number(rec?.games) || 0),
      rank: Number(rec?.rank) > 0 ? Math.round(Number(rec.rank)) : null, // place in the RANKING (null: not settled)
      delta: elo != null && Number.isFinite(prevElo) ? elo - prevElo : 0, // after a match: what it moved
    };
    this.handlers.onRecord?.(this.record, notice);
  }

  /** Keep the socket up while the online screen is open (retries with backoff after a drop or a failed connect). */
  setKeepAlive(on) {
    this._keepAlive = Boolean(on);
    if (this._keepAlive) {
      this._retryDelay = 0;
      if (!this.connected && !this.connecting) this._scheduleReconnect(0);
    } else if (!(this.code && this.token) && !this.tvToken && !this.watchCode) {
      clearTimeout(this._reconnectTimer);
    }
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.connected) {
      return Promise.resolve();
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING && this._connectPromise) {
      return this._connectPromise;
    }
    clearTimeout(this._reconnectTimer);
    this._intentionalClose = false;
    this.connecting = true;
    this.url = resolveOnlineWsUrl();

    this._connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const fail = (msg) => {
        if (settled) return;
        settled = true;
        reject(new Error(msg));
      };
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch {
        this.connecting = false;
        this._connectPromise = null;
        fail(t('Nie udało się połączyć z serwerem gry online.'));
        this._scheduleReconnect();
        return;
      }
      this.ws = ws;
      // a handshake that never answers (network switch, a proxy holding the request) must not hang forever
      const timeout = setTimeout(() => {
        if (this.ws !== ws || ws.readyState === WebSocket.OPEN) return;
        fail(t('Serwer gry online nie odpowiada.'));
        this._dropSocket(ws);
      }, CONNECT_TIMEOUT_MS);

      ws.addEventListener('open', () => {
        clearTimeout(timeout);
        if (this.ws !== ws) return;
        this.connected = true;
        this.connecting = false;
        this._connectPromise = null;
        this._retryDelay = 0;
        this._lastPongAt = Date.now();
        this._startPing();
        this.handlers.onConnectionChange?.(true);
        if (this.code && this.token) {
          this.send({ type: 'hello', name: this.name, code: this.code, token: this.token, dev: loadDev(), mh: 1, resume: this._resuming || undefined });
        } else {
          this.send({ type: 'hello', name: this.name, dev: loadDev(), mh: 1 }); // mh: this page knows ROZWAŁKA online
          // the socket dropped while waiting for a place: the server forgot it, so ask again (end of the line)
          if (this._waitAsk) this.send(this._waitAsk);
        }
        if (this.venueToken) this.send({ type: 'venue_join', token: this.venueToken, name: this.name });
        if (this.tvToken) this.send({ type: 'venue_tv', token: this.tvToken });
        // OGLĄDANIE: back on the line, back in the stands (the server forgot this socket)
        if (this.watchCode && !(this.code && this.token)) this.send({ type: 'watch_room', code: this.watchCode, name: this.name, mh: 1 });
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this._handleMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws) return;
        fail(t('Nie udało się połączyć z serwerem gry online.'));
      });

      ws.addEventListener('close', () => {
        clearTimeout(timeout);
        if (this.ws !== ws) return;
        fail(t('Połączenie z serwerem zostało zamknięte.'));
        this._dropSocket(ws);
      });
    });
    return this._connectPromise;
  }

  /** This socket is gone (closed, timed out or silent): forget it and reconnect when wanted. */
  _dropSocket(ws) {
    if (this.ws !== ws) return;
    const wasConnected = this.connected;
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this._connectPromise = null;
    this._stopPing();
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    this.handlers.onConnectionChange?.(false, wasConnected);
    this._scheduleReconnect();
  }

  _scheduleReconnect(delay = null) {
    if (this._intentionalClose) return;
    if (!this._keepAlive && !(this.code && this.token) && !this.tvToken && !this.watchCode) return; // (the TV: always back on)
    clearTimeout(this._reconnectTimer);
    const wait = delay ?? (this._retryDelay = Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, (this._retryDelay || 0) * 2)));
    this._reconnectTimer = setTimeout(() => {
      this.connect().catch(() => {});
    }, wait);
  }

  _handleMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'welcome':
        this.onlinePlayers = msg.onlinePlayers || 1;
        this.serverMayhem = msg.mh === 1; // ROZWAŁKA online on this server (an older one, mid-update, has none)
        // a fresh connection: online play is on unless an 'online_off' follows (it may have changed while away)
        if (this.onlineOff) {
          this.onlineOff = null;
          this.handlers.onOnlineOff?.(null);
        }
        this.handlers.onWelcome?.(msg);
        break;
      case 'pong':
        this._lastPongAt = Date.now();
        if (typeof msg.t === 'number') {
          this.pingMs = Math.max(1, Math.round(Date.now() - msg.t));
        }
        if (typeof msg.online === 'number') this.onlinePlayers = msg.online;
        this.waitingCount = Math.max(0, Number(msg.waiting) || 0);
        this.mayhemWaiting = Math.max(0, Number(msg.mq) || 0); // others waiting for a ROZWAŁKA rival
        this.handlers.onPing?.(this.pingMs, this.onlinePlayers);
        break;
      case 'device':
        saveDev(msg.dev);
        break;
      case 'record': {
        const n = msg.notice;
        const notice =
          n && typeof n === 'object' ? { strikes: Math.max(1, Number(n.strikes) || 1), cooldownSec: Math.max(0, Number(n.cooldownSec) || 0) } : null;
        this._setRecord(msg, notice);
        break;
      }
      case 'watch_joined':
        this.watchCode = msg.code;
        this.watchers = Math.max(0, Number(msg.lobby?.watchers) || 0);
        this.handlers.onWatchJoined?.(msg);
        break;
      case 'watchers':
        this.watchers = Math.max(0, Number(msg.n) || 0);
        this.handlers.onWatchers?.(this.watchers);
        break;
      case 'room_joined':
        if (this.waiting) this._setWaiting(null);
        this.watchCode = null;
        this.watchers = Math.max(0, Number(msg.lobby?.watchers) || 0);
        this.code = msg.code;
        this.team = msg.team;
        this.token = msg.token;
        saveSeat(this.code, this.team, this.token);
        this.handlers.onRoomJoined?.(msg);
        break;
      case 'reconnected': {
        this.code = msg.code;
        this.team = msg.team;
        this.token = msg.token;
        saveSeat(this.code, this.team, this.token);
        const resumed = this._resuming;
        this._resuming = false;
        // a fresh page back in a room whose match is not on (lobby / after the whistle): nothing to go back to
        if (resumed && msg.status !== 'playing') {
          this.leaveRoom();
          this.handlers.onResumeFailed?.();
          break;
        }
        this.handlers.onReconnected?.({ ...msg, resumed });
        break;
      }
      case 'reconnect_failed':
        this.code = null;
        this.team = null;
        this.token = null;
        saveSeat(null);
        if (this._resuming) {
          // (the match a reloaded page belonged to is over: quietly back to the menu)
          this._resuming = false;
          this.handlers.onResumeFailed?.();
          break;
        }
        this.handlers.onError?.(t('Sesja meczu wygasła — wróć do lobby.'));
        break;
      case 'team_assigned':
        this.team = msg.team;
        this.handlers.onTeamAssigned?.(msg.team);
        break;
      case 'lobby':
        this.handlers.onLobby?.(msg.lobby);
        break;
      case 'queue_status':
        if (this.waiting && msg.queued) this._setWaiting(null);
        this.handlers.onQueueStatus?.(msg);
        break;
      case 'wait_line':
        if (msg.waiting) {
          this._waitAsk = this._lastAsk;
          this._setWaiting({
            position: Math.max(1, Number(msg.position) || 1),
            total: Math.max(1, Number(msg.total) || 1),
            ask: this._waitAsk?.type || null,
          });
        } else if (this.waiting) {
          this._setWaiting(null);
        }
        break;
      case 'countdown':
        this.handlers.onCountdown?.(msg.sec);
        break;
      case 'match_start':
        this.handlers.onMatchStart?.(msg);
        break;
      case 'state':
        this.handlers.onState?.(msg.s, msg.e || null, msg.t);
        break;
      case 'peer_disconnected':
        this.handlers.onPeerDisconnected?.(msg);
        break;
      case 'peer_reconnected':
        this.handlers.onPeerReconnected?.(msg);
        break;
      case 'peer_left':
        this.handlers.onPeerLeft?.(msg);
        break;
      case 'match_forfeit':
        this.handlers.onMatchForfeit?.(msg);
        break;
      // AFK (server/room.js): this player warned / back, the rival warned / back
      case 'afk_warn':
        this.handlers.onAfkWarn?.(msg);
        break;
      case 'afk_clear':
        this.handlers.onAfkClear?.(msg);
        break;
      case 'peer_afk':
        this.handlers.onPeerAfk?.(msg);
        break;
      case 'peer_afk_clear':
        this.handlers.onPeerAfkClear?.(msg);
        break;
      case 'rematch_status':
        this.handlers.onRematchStatus?.(msg.votes);
        break;
      case 'venue':
        this.handlers.onVenue?.(msg);
        break;
      case 'venue_note':
        this.handlers.onVenueNote?.(msg);
        break;
      case 'tour_created':
        // TURNIEJ ZNAJOMYCH: the new tournament's code (the server puts its owner in it at once)
        this.venueToken = String(msg.code || '').slice(0, 8) || null;
        this.handlers.onTourCreated?.(msg);
        break;
      case 'venue_tv':
        this.handlers.onVenueTv?.(msg);
        break;
      case 'online_off':
        // ONLY THE STREFA: ordinary online play switched off (or back on) while a venue's tournament runs
        this.onlineOff = msg.on ? { until: msg.until || '', place: msg.place || '' } : null;
        if (this.onlineOff && this.waiting) this._setWaiting(null);
        this.handlers.onOnlineOff?.(this.onlineOff);
        break;
      case 'spectate_end':
        this.handlers.onSpectateEnd?.(msg);
        if (this.watchCode && (!msg.code || msg.code === this.watchCode)) this.watchCode = null; // (the room is gone)
        break;
      case 'emote':
        // SZYBKIE REAKCJE (ui/onlineEmotes.js): only the four known ids from a seat; anything else is dropped
        if (EMOTE_IDS.includes(msg.id) && (msg.team === 'red' || msg.team === 'blue')) {
          this.handlers.onEmote?.({ id: msg.id, team: msg.team, name: String(serverText(typeof msg.name === 'string' ? msg.name : '') || '').slice(0, 18) });
        }
        break;
      case 'room_closed':
        // STREFA: the organiser settled the match (walkover) or set it to be played again
        this.code = null;
        this.team = null;
        this.token = null;
        saveSeat(null);
        this.handlers.onRoomClosed?.(msg);
        break;
      case 'error':
        if (msg.code === 'QUIT_COOLDOWN') this._setRecord({ ...this.record, waitSec: msg.waitSec });
        if (this.waiting) this._setWaiting(null); // let in from the line, but the request failed (or the line is full now)
        this.handlers.onError?.(SERVER_ERRORS[msg.code]?.(this._joinCode || '', msg) || msg.message || t('Błąd połączenia z pokojem.'));
        break;
    }
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  async createRoom(name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this.watchCode = null; // (a seat ends the watching: server leaveSeat)
    await this.connect();
    this._ask({ type: 'create_room', name: this.name });
  }

  async joinRoom(code, name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this._joinCode = String(code || '').trim().toUpperCase();
    this.watchCode = null;
    await this.connect();
    this._ask({ type: 'join_room', code: this._joinCode, name: this.name });
  }

  /** OGLĄDANIE: watch the match in the room with this code (the lobby first; the server answers watch_joined). */
  async watchRoom(code, name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this._joinCode = String(code || '').trim().toUpperCase();
    this.watchCode = null; // (set by watch_joined: a wrong code must not be asked again on every reconnect)
    await this.connect();
    this.send({ type: 'watch_room', code: this._joinCode, name: this.name, mh: 1 });
  }

  /** OGLĄDANIE: out of the stands. */
  stopWatching() {
    if (!this.watchCode) return;
    this.send({ type: 'leave_room' });
    this.watchCode = null;
    this.watchers = 0;
  }

  /** mayhem: the ROZWAŁKA queue (its own: such players meet only each other; no RANKING). */
  async quickMatch(name, { mayhem = false } = {}) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this.watchCode = null;
    await this.connect();
    // (a server still on the old version would put him in the normal queue: not asked)
    if (mayhem && !this.serverMayhem) throw new Error(t('Serwer właśnie się aktualizuje. Rozwałka online ruszy za chwilę.'));
    this._ask({ type: 'quick_match', name: this.name, ...(mayhem ? { mode: 'mayhem' } : {}) });
  }

  // ---- STREFA (server/venue.js)
  async venueJoin(token, name) {
    this.venueToken = String(token || '').slice(0, 40) || null;
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    await this.connect();
    // a fresh socket asked in on open already; an open one asks now (also: the nick changed)
    this.send({ type: 'venue_join', token: this.venueToken, name: this.name });
  }

  async venueTv(token) {
    this.tvToken = String(token || '').slice(0, 40) || null;
    await this.connect();
    this.send({ type: 'venue_tv', token: this.tvToken });
  }

  venueLeave() {
    if (!this.venueToken) return;
    this.send({ type: 'venue_leave' });
    this.venueToken = null;
  }

  venueQueue(on) {
    this.send({ type: 'venue_queue', on: Boolean(on) });
  }

  venueChallenge(id) {
    this.send({ type: 'venue_challenge', to: id || null });
  }

  venueAnswer(id, ok) {
    this.send({ type: 'venue_answer', from: id, ok: Boolean(ok) });
  }

  // ---- TURNIEJ ZNAJOMYCH (server/friendsTournament.js): the Strefa's evening for friends, with a 5-character code
  async tourCreate(name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this.watchCode = null;
    await this.connect();
    this.send({ type: 'tour_create', name: this.name });
  }

  /** The owner: the cup this many minutes after the start. */
  tourSet(min) {
    this.send({ type: 'tour_set', min: Number(min) || 0 });
  }

  /** The owner: the cup now (it waits for table games still being played). */
  tourCup() {
    this.send({ type: 'tour_cup' });
  }

  /** The owner: the tournament ends for everyone. */
  tourEnd() {
    this.send({ type: 'tour_end' });
  }

  cancelQueue() {
    this.send({ type: 'cancel_queue' });
  }

  /** Give up the place in the waiting line (online is full). */
  cancelWait() {
    if (!this.waiting && !this._waitAsk) return;
    this.send({ type: 'cancel_wait' });
    this._setWaiting(null);
  }

  updateLobby(patch) {
    // the server takes a six by slug only (room.js sanitizeSquad): a whole club with its portraits went over
    // the frame limit and the socket was dropped
    if (Array.isArray(patch?.squad)) patch = { ...patch, squad: patch.squad.map((p) => ({ slug: typeof p === 'string' ? p : p?.slug })) };
    this.send({ type: 'update_lobby', ...patch });
  }

  sendInput(pkt, basis = null) {
    if (!this.connected || !this.code) return;
    const payload = { ...pkt, seq: ++this._seq };
    if (basis?.right && basis?.down) {
      payload.basis = {
        rx: Math.round(basis.right.x * 1000) / 1000,
        rz: Math.round(basis.right.z * 1000) / 1000,
        dx: Math.round(basis.down.x * 1000) / 1000,
        dz: Math.round(basis.down.z * 1000) / 1000,
      };
    }
    this.send({ type: 'input', p: payload });
  }

  voteRematch() {
    this.send({ type: 'rematch' });
  }

  /** SZYBKIE REAKCJE: one of the four reactions (ui/onlineEmotes.js) to the room; only with a seat. */
  sendEmote(id) {
    if (!this.code || !this.team || !EMOTE_IDS.includes(id)) return false;
    return this.send({ type: 'emote', id });
  }

  leaveRoom() {
    this.send({ type: 'leave_room' });
    this.code = null;
    this.team = null;
    this.token = null;
    saveSeat(null);
  }

  /**
   * A fresh page (a reload of this tab): back into the seat it had, if any. The server puts the seat back
   * and sends the match under way (match_start); no match on: onResumeFailed. Returns whether it tries.
   */
  resumeSeat() {
    const s = loadSeat();
    if (!s || this.code) return false;
    this.code = s.code;
    this.team = s.team;
    this.token = s.token;
    this._resuming = true;
    this.connect().catch(() => {}); // (a failed connect retries: code + token keep it wanted)
    return true;
  }

  _startPing() {
    this._stopPing();
    const fire = () => {
      // an open socket that stopped answering (sleep, network switch) never fires close by itself
      if (this.connected && Date.now() - this._lastPongAt > PONG_TIMEOUT_MS) {
        this._dropSocket(this.ws);
        return;
      }
      this.send({ type: 'ping', t: Date.now() });
    };
    fire();
    this._pingTimer = setInterval(fire, 2500);
  }

  _stopPing() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  /**
   * keepSeat: the page is going away in the middle of a match (closed, reloaded, a back gesture): the seat
   * is not given up (no instant walkover). The server holds it for its reconnect grace, and a reload of this
   * tab gets back into the match (resumeSeat).
   */
  disconnect({ keepSeat = false } = {}) {
    this._intentionalClose = true;
    clearTimeout(this._reconnectTimer);
    this._stopPing();
    if (!keepSeat) this.leaveRoom();
    this.waiting = null;
    this._waitAsk = null;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.connected = false;
    this.connecting = false;
    this._connectPromise = null;
  }
}
