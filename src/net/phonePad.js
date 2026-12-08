// TELEFON JAKO PAD, the computer's side: asks the game server for a pairing code (shown as a QR code
// in the start menu), receives the phone's buttons and sticks and keeps them in a Gamepad-API-shaped
// object registered in game/virtualPads.js. The game reads it exactly like a USB / Bluetooth pad
// (Xbox layout), so the menus, the match and every glyph work without knowing about phones.
// The phone's page is pad.html (src/pad/padMain.js); the server side is server/padLink.js.
import { resolveOnlineWsUrl } from './onlineClient.js';
import { virtualPads } from '../game/virtualPads.js';
import { t } from '../i18n.js';

const BUTTONS = 17;
const RETRY_MS = [1000, 2000, 4000, 8000];

function blankButtons() {
  return Array.from({ length: BUTTONS }, () => ({ pressed: false, touched: false, value: 0 }));
}

class PhonePadHost {
  /** index: the pad's index in listGamepads() (90-93, far from the browser's own 0-3); no: 1-4. */
  constructor({ index = 90, no = 1 } = {}) {
    this.no = no;
    // 'off' | 'connecting' | 'waiting' (code shown, no phone yet) | 'linked' | 'error'
    this.status = 'off';
    this.code = '';
    this.key = '';
    this.error = '';
    this.ws = null;
    this._wanted = false;
    this._retry = 0;
    this._retryTimer = 0;
    this._listeners = new Set();
    this.gamepad = {
      id: no > 1 ? t('Telefon {n}', { n: no }) : t('Telefon'),
      index,
      connected: false,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: blankButtons(),
      vibrationActuator: {
        type: 'dual-rumble',
        playEffect: (_type, p = {}) => {
          this._send({ type: 'pad_rumble', ms: p.duration ?? 120, s: Math.max(p.strongMagnitude ?? 0, p.weakMagnitude ?? 0) });
          return Promise.resolve('complete');
        },
      },
    };
    virtualPads.add(this.gamepad);
  }

  /** fn(host) on every status change. Returns an unsubscribe function. */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    for (const fn of this._listeners) {
      try {
        fn(this);
      } catch (err) {
        console.warn('[phonePad] listener failed', err);
      }
    }
  }

  _set(status, error = '') {
    this.status = status;
    this.error = error;
    this._emit();
  }

  /** The address the phone opens (the QR code), with the code in it. */
  get padUrl() {
    if (!this.code) return '';
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    return `${window.location.origin}${base}pad.html?c=${encodeURIComponent(this.code)}`;
  }

  /** Short address to type in by hand (the code is entered on the page). */
  get shortUrl() {
    // the game's own page with ?pad: index.html sends the phone on to pad.html
    return `${window.location.host}${window.location.pathname.replace(/index.html$/, '')}?pad`;
  }

  start() {
    this._wanted = true;
    if (this.ws && this.ws.readyState <= 1) return;
    this._connect();
  }

  /** Unpair: the server forgets the code, the phone is told, the pad disappears from the game. */
  stop() {
    this._wanted = false;
    clearTimeout(this._retryTimer);
    this._send({ type: 'pad_close' });
    try {
      this.ws?.close(1000, 'pad off');
    } catch {
      /* already closed */
    }
    this.ws = null;
    this.code = '';
    this.key = '';
    this._release();
    this._set('off');
  }

  _send(payload) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  _connect() {
    clearTimeout(this._retryTimer);
    if (this.status !== 'linked') this._set('connecting');
    let ws;
    try {
      ws = new WebSocket(resolveOnlineWsUrl());
    } catch {
      this._scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.addEventListener('open', () => {
      this._retry = 0;
      // the same code again after a dropped connection (the phone stays paired)
      ws.send(JSON.stringify({ type: 'pad_host', code: this.code || undefined, key: this.key || undefined }));
    });
    ws.addEventListener('message', (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this._onMessage(msg);
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this._release();
      if (this._wanted) {
        this._set('connecting');
        this._scheduleRetry();
      }
    });
    ws.addEventListener('error', () => {
      /* 'close' follows */
    });
  }

  _scheduleRetry() {
    if (!this._wanted) return;
    const ms = RETRY_MS[Math.min(this._retry, RETRY_MS.length - 1)];
    this._retry++;
    if (this._retry > 6) this._set('error', t('Nie udało się połączyć z serwerem gry.'));
    this._retryTimer = setTimeout(() => this._connect(), ms);
  }

  _onMessage(msg) {
    switch (msg?.type) {
      case 'pad_code':
        if (typeof msg.code !== 'string' || typeof msg.key !== 'string') return;
        this.code = msg.code;
        this.key = msg.key;
        if (msg.connected) this._link();
        else this._set('waiting');
        return;
      case 'pad_status':
        if (msg.connected === true) this._link();
        else if (msg.connected === false) {
          this._release();
          this._set('waiting');
        }
        return;
      case 'pad_state':
        this._apply(msg);
        return;
      case 'error':
        this._set('error', msg.code === 'SERVER_FULL' ? t('Serwer jest pełny, spróbuj za chwilę.') : t('Błąd połączenia z serwerem gry.'));
        return;
    }
  }

  _link() {
    this.gamepad.connected = true;
    this.gamepad.timestamp = performance.now();
    this._set('linked');
  }

  /** Every button up, sticks centred, pad gone from the game (InputController sees it disconnect). */
  _release() {
    this.gamepad.connected = false;
    this.gamepad.axes = [0, 0, 0, 0];
    this.gamepad.buttons = blankButtons();
  }

  _apply(msg) {
    if (!this.gamepad.connected) this._link();
    const b = Number.isInteger(msg.b) ? msg.b : 0;
    const buttons = this.gamepad.buttons;
    for (let i = 0; i < BUTTONS; i++) {
      const down = Boolean(b & (1 << i));
      buttons[i].pressed = down;
      buttons[i].touched = down;
      buttons[i].value = down ? 1 : 0;
    }
    const ax = Array.isArray(msg.ax) ? msg.ax : [];
    for (let i = 0; i < 4; i++) this.gamepad.axes[i] = Number.isFinite(ax[i]) ? ax[i] : 0;
    this.gamepad.timestamp = performance.now();
  }
}

export const phonePad = new PhonePadHost({ index: 90, no: 1 });
// MECZ WE DWÓCH: a second phone, a link of its own (the server needs nothing new: one link per socket)
export const phonePad2 = new PhonePadHost({ index: 91, no: 2 });
// MECZ WE CZWORO (2 na 2): phones 3 and 4, the same way
export const phonePad3 = new PhonePadHost({ index: 92, no: 3 });
export const phonePad4 = new PhonePadHost({ index: 93, no: 4 });
export const phonePads = [phonePad, phonePad2, phonePad3, phonePad4];
