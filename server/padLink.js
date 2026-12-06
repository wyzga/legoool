// TELEFON JAKO PAD: the game open in a computer's browser (the host) and a phone showing pad.html,
// paired by a short code. The phone sends its buttons and sticks, the server passes them to that one
// host, the host may send a vibration back. Nothing of a match goes through here and no seat is taken:
// a link is two sockets and a code.
//
//   host  pad_host  { code?, key? }  -> pad_code { code, key, connected }  (code + key = the same link again
//                                       after the host's socket dropped, within HOST_GRACE_MS)
//   host  pad_close                  -> the link is gone, the phone gets pad_closed
//   phone pad_join  { code }         -> pad_linked { code }; the host gets pad_status { connected: true }
//   phone pad_state { b, ax }        -> the host gets pad_state { b, ax } (17 buttons as bits, 4 axes)
//   host  pad_rumble { ms, s }       -> the phone gets pad_rumble { ms, s }
import crypto from 'node:crypto';

const CODE_LEN = 5;
const HOST_GRACE_MS = 90_000; // a host whose socket dropped (sleep, network) may take its link back
const MAX_LINKS = 600;
const BUTTON_MASK = (1 << 17) - 1; // the Standard Gamepad's 17 buttons

const round3 = (v) => Math.round(v * 1000) / 1000;
const axis = (v) => (typeof v === 'number' && Number.isFinite(v) ? round3(Math.max(-1, Math.min(1, v))) : 0);

export class PadLinks {
  constructor({ send, alphabet }) {
    this.send = send;
    this.alphabet = alphabet;
    this.links = new Map(); // code -> { code, key, host, pad, hostGoneAt }
  }

  get size() {
    return this.links.size;
  }

  _wellFormed(code) {
    return code.length === CODE_LEN && [...code].every((c) => this.alphabet.includes(c));
  }

  _newCode() {
    for (let tries = 0; tries < 50; tries++) {
      let code = '';
      for (let i = 0; i < CODE_LEN; i++) code += this.alphabet[crypto.randomInt(this.alphabet.length)];
      if (!this.links.has(code)) return code;
    }
    return null;
  }

  /** A browser with the game asks for a code (or its old one back). false = no room for another link. */
  host(ws, msg) {
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase().slice(0, 8) : '';
    const key = typeof msg.key === 'string' ? msg.key.slice(0, 64) : '';
    let link = ws._padHostOf && ws._padHostOf.host === ws ? ws._padHostOf : null;
    if (!link && code && key) {
      const old = this.links.get(code);
      if (old && old.key.length === key.length && crypto.timingSafeEqual(Buffer.from(old.key), Buffer.from(key))) {
        if (old.host && old.host !== ws) old.host._padHostOf = null;
        link = old;
      }
    }
    // after a server restart the code is gone: the game that held it (it has the code and its key) gets
    // it back, so the phone paired with it can join again with the same code
    if (!link && code && key && !this.links.has(code) && this._wellFormed(code) && /^[0-9a-f]{24}$/.test(key) && this.links.size < MAX_LINKS) {
      if (ws._padHostOf) this.close(ws);
      link = { code, key, host: null, pad: null, hostGoneAt: 0 };
      this.links.set(code, link);
    }
    if (!link) {
      if (ws._padHostOf) this.close(ws);
      if (this.links.size >= MAX_LINKS) return false;
      const fresh = this._newCode();
      if (!fresh) return false;
      link = { code: fresh, key: crypto.randomBytes(12).toString('hex'), host: null, pad: null, hostGoneAt: 0 };
      this.links.set(fresh, link);
    }
    link.host = ws;
    link.hostGoneAt = 0;
    ws._padHostOf = link;
    this.send(ws, { type: 'pad_code', code: link.code, key: link.key, connected: Boolean(link.pad) });
    if (link.pad) this.send(link.pad, { type: 'pad_status', host: true });
    return true;
  }

  /** The phone enters a code. false = no such code (counted against the address like a wrong room code). */
  join(ws, msg) {
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase().slice(0, 8) : '';
    const link = code ? this.links.get(code) : null;
    if (!link) return false;
    if (ws._padOf && ws._padOf !== link) this._dropPad(ws);
    if (link.pad && link.pad !== ws) {
      // a second phone (or the same one on a new socket) takes over
      this.send(link.pad, { type: 'pad_closed', reason: 'replaced' });
      link.pad._padOf = null;
    }
    link.pad = ws;
    ws._padOf = link;
    this.send(ws, { type: 'pad_linked', code: link.code, host: Boolean(link.host) });
    if (link.host) this.send(link.host, { type: 'pad_status', connected: true });
    return true;
  }

  /** The phone's buttons and sticks, cleaned, to its host only. */
  state(ws, msg) {
    const link = ws._padOf;
    if (!link || link.pad !== ws || !link.host) return;
    const b = Number.isInteger(msg.b) ? msg.b & BUTTON_MASK : 0;
    const ax = Array.isArray(msg.ax) ? msg.ax : [];
    this.send(link.host, { type: 'pad_state', b, ax: [axis(ax[0]), axis(ax[1]), axis(ax[2]), axis(ax[3])] });
  }

  /** A vibration from the game to its phone. */
  rumble(ws, msg) {
    const link = ws._padHostOf;
    if (!link || link.host !== ws || !link.pad) return;
    const ms = Math.max(10, Math.min(800, Math.round(Number(msg.ms) || 0)));
    const s = Math.max(0, Math.min(1, Number(msg.s) || 0));
    this.send(link.pad, { type: 'pad_rumble', ms, s: round3(s) });
  }

  /** The host ends the link (the phone is told). */
  close(ws) {
    const link = ws._padHostOf;
    ws._padHostOf = null;
    if (!link || link.host !== ws) return;
    this.links.delete(link.code);
    if (link.pad) {
      this.send(link.pad, { type: 'pad_closed', reason: 'host' });
      link.pad._padOf = null;
    }
  }

  _dropPad(ws) {
    const link = ws._padOf;
    ws._padOf = null;
    if (!link || link.pad !== ws) return;
    link.pad = null;
    if (link.host) this.send(link.host, { type: 'pad_status', connected: false });
  }

  /** A socket closed: a phone frees its place, a host keeps its link for HOST_GRACE_MS. */
  dropSocket(ws, now = Date.now()) {
    this._dropPad(ws);
    const link = ws._padHostOf;
    ws._padHostOf = null;
    if (link && link.host === ws) {
      link.host = null;
      link.hostGoneAt = now;
      if (link.pad) this.send(link.pad, { type: 'pad_status', host: false });
    }
  }

  /** Links whose host never came back. */
  sweep(now = Date.now()) {
    for (const [code, link] of this.links) {
      if (!link.host && now - link.hostGoneAt > HOST_GRACE_MS) {
        this.links.delete(code);
        if (link.pad) {
          this.send(link.pad, { type: 'pad_closed', reason: 'host' });
          link.pad._padOf = null;
        }
      }
    }
  }
}
