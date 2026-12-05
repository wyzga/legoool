// WebSocket client for HEJ WISŁA GOOOL! Online (1v1):
//   - Auto-resolves WS URL: ?ws=... override -> localhost:3223 -> wss://web.wyzga.com/<base>ws
//   - Manages room lifecycle, quick-match queue, 2.5 s ping measurement, and mid-match reconnect
import { t } from '../i18n.js';

// Server errors arrive with a Polish `message`: show the translated text by `code` (unknown codes: the server's text).
const SERVER_ERRORS = {
  SERVER_FULL: () => t('Serwer jest pełny, spróbuj za chwilę.'),
  PLAYERS_FULL: (_code, msg) => t('Online gra teraz {n} graczy (limit). Spróbuj za chwilę.', { n: Number.isFinite(msg?.limit) ? msg.limit : 100 }),
  TOO_MANY_ATTEMPTS: () => t('Za dużo prób. Odczekaj minutę.'),
  ROOM_NOT_FOUND: (code) => t('Nie znaleziono pokoju {code}.', { code }),
  ROOM_IN_PROGRESS: () => t('Mecz w tym pokoju już trwa.'),
  ROOM_FULL: () => t('Ten pokój jest już pełny (2/2).'),
  ROOM_EXPIRED: () => t('Pokój wygasł po dłuższej bezczynności.'),
};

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

export class OnlineClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.url = resolveOnlineWsUrl();
    this.connected = false;
    this.connecting = false;
    this.pingMs = null;
    this.onlinePlayers = 0;

    this.code = null;
    this.team = null; // 'red' | 'blue'
    this.token = null;
    this.name = 'Kibic';
    this._seq = 0;
    this._pingTimer = null;
    this._reconnectTimer = null;
    this._connectPromise = null;
    this._intentionalClose = false;
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING && this._connectPromise) {
      return this._connectPromise;
    }
    this._intentionalClose = false;
    this.connecting = true;
    this.url = resolveOnlineWsUrl();

    this._connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.connected = true;
        this.connecting = false;
        this._connectPromise = null;
        this._startPing();
        this.handlers.onConnectionChange?.(true);
        if (this.code && this.token) {
          this.send({ type: 'hello', name: this.name, code: this.code, token: this.token });
        } else {
          this.send({ type: 'hello', name: this.name });
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this._handleMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          this.connecting = false;
          this._connectPromise = null;
          reject(new Error(t('Nie udało się połączyć z serwerem gry online.')));
        }
      });

      ws.addEventListener('close', () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.connecting = false;
        this._connectPromise = null;
        this._stopPing();
        this.handlers.onConnectionChange?.(false);
        if (!settled) {
          settled = true;
          reject(new Error(t('Połączenie z serwerem zostało zamknięte.')));
        }
        // Auto-reconnect if we dropped unexpectedly during an active room/match
        if (!this._intentionalClose && wasConnected && this.code && this.token) {
          clearTimeout(this._reconnectTimer);
          this._reconnectTimer = setTimeout(() => {
            this.connect().catch(() => {});
          }, 1200);
        }
      });
    });
    return this._connectPromise;
  }

  _handleMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'welcome':
        this.onlinePlayers = msg.onlinePlayers || 1;
        this.handlers.onWelcome?.(msg);
        break;
      case 'pong':
        if (typeof msg.t === 'number') {
          this.pingMs = Math.max(1, Math.round(Date.now() - msg.t));
        }
        if (typeof msg.online === 'number') this.onlinePlayers = msg.online;
        this.handlers.onPing?.(this.pingMs, this.onlinePlayers);
        break;
      case 'room_joined':
        this.code = msg.code;
        this.team = msg.team;
        this.token = msg.token;
        this.handlers.onRoomJoined?.(msg);
        break;
      case 'reconnected':
        this.code = msg.code;
        this.team = msg.team;
        this.token = msg.token;
        this.handlers.onReconnected?.(msg);
        break;
      case 'reconnect_failed':
        this.code = null;
        this.team = null;
        this.token = null;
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
        this.handlers.onQueueStatus?.(msg);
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
      case 'rematch_status':
        this.handlers.onRematchStatus?.(msg.votes);
        break;
      case 'error':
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
    await this.connect();
    this.send({ type: 'create_room', name: this.name });
  }

  async joinRoom(code, name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    this._joinCode = String(code || '').trim().toUpperCase();
    await this.connect();
    this.send({ type: 'join_room', code: this._joinCode, name: this.name });
  }

  async quickMatch(name) {
    this.name = String(name || 'Kibic').trim().slice(0, 18) || 'Kibic';
    await this.connect();
    this.send({ type: 'quick_match', name: this.name });
  }

  cancelQueue() {
    this.send({ type: 'cancel_queue' });
  }

  updateLobby(patch) {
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

  leaveRoom() {
    this.send({ type: 'leave_room' });
    this.code = null;
    this.team = null;
    this.token = null;
  }

  _startPing() {
    this._stopPing();
    const fire = () => this.send({ type: 'ping', t: Date.now() });
    fire();
    this._pingTimer = setInterval(fire, 2500);
  }

  _stopPing() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  disconnect() {
    this._intentionalClose = true;
    clearTimeout(this._reconnectTimer);
    this._stopPing();
    this.leaveRoom();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    this.connected = false;
  }
}
