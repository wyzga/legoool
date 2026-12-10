// KLOCKOWA ŻONGLERKA (EN: Lobby Juggle) — a tiny 2D keepy-uppy for the online waiting moments: the quick
// match's search, the room before a friend comes in, the pick clock / the rival's "ready", the breaks between
// matches in the Strefa. A LEGO ball falls over a LEGO boot; a click / tap near the ball (Space, Enter, the
// pad's A while it is low enough) knocks it back up with a little spin and a natural sideways drift.
// The run's count, the local best in localStorage (legoool.lobbyJuggleBest), a flash on a new best and a
// soft kick sound through the game's audio (so the game's mute applies).
//
// The physics (createJuggle / stepJuggle / kickJuggle) is pure: no DOM, testable in Node
// (scripts/test_lobby_juggle.mjs). LobbyJuggle is the widget: a launcher pill and a panel with a 2D canvas.
// onlineScreen.js moves the one widget into a slot of whatever it draws (the DOM node survives re-renders),
// closes it when the player list opens, and detaches it when the screen hides (the match starts).
// Open = one requestAnimationFrame loop + key listener; closed = nothing runs.
import { t } from '../i18n.js';

export const JUGGLE_BEST_KEY = 'legoool.lobbyJuggleBest';

export const JUGGLE_TUNING = Object.freeze({
  W: 100, // world width (the widget sets it to the stage's aspect: walls at 0 and W)
  H: 150, // world height; the ground is y = 0, up is +y
  R: 9, // ball radius
  G: 240, // gravity (units / s²)
  G_PER_KICK: 0.012, // each kick of the run: a little more gravity (and kick), so the rhythm quickens
  G_MAX_MULT: 1.45,
  KICK_VY: 192, // the kick's upward speed at the start of a run (apex ≈ 77 units above the kick)
  KICK_VY_JITTER: 0.05, // ± share of the kick's speed
  KICK_ZONE_Y: 50, // the ball's centre must be this low (or lower) to be reached
  REACH_X: 26, // a tap / click this far (sideways) from the ball still reaches it
  NUDGE: 2.2, // sideways speed per unit the tap is off the ball's centre (tap left of it: it goes right)
  JITTER_VX: 16, // natural sideways drift of every kick (±half)
  CENTRE_PULL: 0.55, // keyboard / pad kicks: the drift leans back towards the middle
  MAX_VX: 70,
  CARRY_VX: 0.35, // share of the sideways speed the kick keeps
  SPIN_PER_VX: 0.09, // spin (rad / s) per unit of sideways speed
  WALL_BOUNCE: 0.72,
  GROUND_BOUNCE: 0.42,
  DROP_RESET_SEC: 1.1, // after the ball hits the ground: then a new ball from the top
  SERVE_Y: 128,
  COOLDOWN_SEC: 0.1,
  EARLY_COOLDOWN_SEC: 0.22, // a swing at a ball still too high: a short lockout (no spamming)
  RECORD_FLASH_MIN: 3, // the "new best" flash from a run of at least this many
  MAX_STEP: 1 / 120,
});

const J = JUGGLE_TUNING;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A fresh game (the first ball already falling from the top). */
export function createJuggle({ rng = Math.random, best = 0, width = J.W } = {}) {
  const s = {
    W: Math.max(40, Number(width) || J.W),
    x: 0,
    y: J.SERVE_Y,
    vx: 0,
    vy: 0,
    angle: 0,
    spin: 0,
    count: 0,
    last: 0, // the last run's count (shown after the drop)
    best: Math.max(0, Math.floor(Number(best) || 0)),
    runBest: 0, // the best when this run started (the flash goes off once the run passes it)
    flashed: false,
    phase: 'play', // 'play' | 'dropped'
    dropT: 0,
    cooldown: 0,
    bootX: 0,
    bootKick: 0, // 1 -> 0 after a kick (the boot's swing)
    time: 0,
    rng,
  };
  serve(s);
  s.bootX = s.x;
  return s;
}

function serve(s) {
  s.x = s.W * (0.35 + s.rng() * 0.3);
  s.y = J.SERVE_Y;
  s.vx = (s.rng() - 0.5) * 10;
  s.vy = 0;
  s.spin = (s.rng() - 0.5) * 2;
  s.count = 0;
  s.runBest = s.best;
  s.flashed = false;
  s.phase = 'play';
  s.dropT = 0;
}

/** The stage got a new aspect: the walls move, the ball stays inside. */
export function setJuggleWidth(s, width) {
  s.W = Math.max(40, Number(width) || J.W);
  s.x = clamp(s.x, J.R, s.W - J.R);
  s.bootX = clamp(s.bootX, J.R, s.W - J.R);
}

/** Gravity of the run so far (the rhythm quickens a little with every kick). */
export function juggleGravity(s) {
  return J.G * Math.min(J.G_MAX_MULT, 1 + s.count * J.G_PER_KICK);
}

/** Can a kick reach the ball now (low enough, in play, not locked out)? */
export function inReach(s) {
  return s.phase === 'play' && s.cooldown <= 0 && s.y <= J.KICK_ZONE_Y;
}

/**
 * A kick. tapX: the tap / click in world units (null: keyboard / pad, aimed at the ball).
 * -> { ok, reason?: 'dropped' | 'early' | 'far' | 'cooldown', count, newBest, record }
 */
export function kickJuggle(s, tapX = null) {
  const res = { ok: false, count: s.count, newBest: false, record: false };
  if (s.phase !== 'play') return { ...res, reason: 'dropped' };
  if (s.cooldown > 0) return { ...res, reason: 'cooldown' };
  if (s.y > J.KICK_ZONE_Y) {
    s.cooldown = J.EARLY_COOLDOWN_SEC;
    s.bootKick = 0.6; // a swing at the air
    return { ...res, reason: 'early' };
  }
  const tap = Number.isFinite(tapX) ? tapX : null;
  if (tap != null && Math.abs(tap - s.x) > J.REACH_X) return { ...res, reason: 'far' };

  const g = juggleGravity(s) / J.G;
  const jitter = (s.rng() - 0.5) * J.JITTER_VX;
  const aim = tap != null ? (s.x - tap) * J.NUDGE : (s.W / 2 - s.x) * J.CENTRE_PULL * 0.1 * J.NUDGE;
  s.vx = clamp(s.vx * J.CARRY_VX + aim + jitter, -J.MAX_VX, J.MAX_VX);
  // the kick grows with the gravity, so the ball still rises about as high (only quicker)
  s.vy = J.KICK_VY * Math.sqrt(g) * (1 + (s.rng() - 0.5) * 2 * J.KICK_VY_JITTER);
  s.y = Math.max(s.y, J.R);
  s.spin = s.vx * J.SPIN_PER_VX + (s.rng() - 0.5) * 3;
  s.cooldown = J.COOLDOWN_SEC;
  s.bootKick = 1;
  s.bootX = s.x;
  s.count += 1;
  res.ok = true;
  res.count = s.count;
  if (s.count > s.best) {
    s.best = s.count;
    res.newBest = true;
    if (!s.flashed && s.count > s.runBest && s.count >= J.RECORD_FLASH_MIN) {
      s.flashed = true;
      res.record = true;
    }
  }
  return res;
}

/** Advance the game by dt seconds. -> { dropped: count | null, served: boolean } */
export function stepJuggle(s, dt) {
  const out = { dropped: null, served: false };
  let left = clamp(Number(dt) || 0, 0, 0.25);
  while (left > 1e-6) {
    const h = Math.min(J.MAX_STEP, left);
    left -= h;
    s.time += h;
    s.cooldown = Math.max(0, s.cooldown - h);
    s.bootKick = Math.max(0, s.bootKick - h * 4);
    if (s.phase === 'dropped') {
      s.dropT += h;
      if (s.dropT >= J.DROP_RESET_SEC) {
        serve(s);
        out.served = true;
      }
    }
    const g = juggleGravity(s);
    s.vy -= g * h;
    s.x += s.vx * h;
    s.y += s.vy * h;
    s.angle += s.spin * h;
    // the side walls
    if (s.x < J.R) {
      s.x = J.R;
      s.vx = Math.abs(s.vx) * J.WALL_BOUNCE;
      s.spin *= -0.6;
    } else if (s.x > s.W - J.R) {
      s.x = s.W - J.R;
      s.vx = -Math.abs(s.vx) * J.WALL_BOUNCE;
      s.spin *= -0.6;
    }
    // the ground: in play the run is over; dropped, it bounces down to rest
    if (s.y <= J.R && s.vy < 0) {
      s.y = J.R;
      if (s.phase === 'play') {
        s.last = s.count;
        out.dropped = s.count;
        s.phase = 'dropped';
        s.dropT = 0;
      }
      s.vy = Math.abs(s.vy) * J.GROUND_BOUNCE;
      if (s.vy < 20) s.vy = 0;
      s.vx *= 0.7;
      s.spin *= 0.7;
    }
    // the boot follows the ball along the ground (a bit behind it)
    s.bootX += (s.x - s.bootX) * Math.min(1, h * 9);
  }
  return out;
}

/** The saved best (0 when none / storage blocked). */
export function loadJuggleBest(storage) {
  try {
    const v = Math.floor(Number(storage?.getItem(JUGGLE_BEST_KEY)));
    return Number.isFinite(v) && v > 0 ? Math.min(v, 99999) : 0;
  } catch {
    return 0;
  }
}

/** Save the best if it is higher than the stored one. -> the stored best. */
export function saveJuggleBest(storage, n) {
  const cur = loadJuggleBest(storage);
  const v = Math.floor(Number(n) || 0);
  if (v <= cur) return cur;
  try {
    storage?.setItem(JUGGLE_BEST_KEY, String(v));
  } catch {
    /* storage blocked: the best lives for this page only */
  }
  return v;
}

function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const BALL_ICON =
  '<svg class="lj-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#fff" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.2l3.6 2.6-1.4 4.2H9.8L8.4 9.8z" fill="#0a1f44"/><circle cx="12" cy="3.6" r="1.6" fill="#fff" stroke="currentColor" stroke-width="1.2"/></svg>';

// ---------------------------------------------------------------------------------------------------
// The widget
// ---------------------------------------------------------------------------------------------------
export class LobbyJuggle {
  /**
   * getAudio: () => the game's MatchAudio (playKick respects its mute), or null.
   * onOpenChange(open): the screen keeps its pad focus in step.
   */
  constructor({ getAudio = null, onOpenChange = null, storage = safeStorage() } = {}) {
    this.getAudio = getAudio;
    this.onOpenChange = onOpenChange;
    this.storage = storage;
    this.best = loadJuggleBest(storage);
    this.isOpen = false;
    this.game = null;
    this._raf = 0;
    this._last = 0;
    this._flashTimer = 0;
    this._noteTimer = 0;
    this._keyKickAt = 0;
    this._pointerKickAt = 0;
    this._particles = [];

    const el = document.createElement('div');
    el.className = 'lj';
    el.innerHTML = `
      <button type="button" class="lj-launch" data-action="lj-toggle" aria-expanded="false" aria-controls="lj-panel">
        ${BALL_ICON}<span class="lj-launch-name">${t('Klockowa Żonglerka')}</span>
        <span class="lj-launch-best">${t('Rekord')} <b data-lj="best-pill">${this.best}</b></span>
      </button>
      <div class="lj-panel" id="lj-panel" hidden>
        <div class="lj-head">
          <span class="lj-title">${BALL_ICON}<span class="lj-title-txt">${t('Klockowa Żonglerka')}</span></span>
          <span class="lj-score" aria-live="polite"><span>${t('Podbicia')}</span><b data-lj="count">0</b></span>
          <span class="lj-best"><span>${t('Rekord')}</span><b data-lj="best">${this.best}</b></span>
          <button type="button" class="lj-close" data-action="lj-close" aria-label="${t('Zamknij żonglerkę')}">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
          </button>
        </div>
        <button type="button" class="lj-stage" data-action="lj-kick" aria-label="${t('Podbij piłkę (Spacja / A)')}">
          <canvas class="lj-canvas" aria-hidden="true"></canvas>
          <span class="lj-flash" data-lj="flash" aria-hidden="true">${t('NOWY REKORD!')}</span>
          <span class="lj-note" data-lj="note" aria-hidden="true"></span>
        </button>
        <p class="lj-hint">${t('Klikaj lub tapnij przy piłce, gdy spada nisko. Klawiatura: Spacja, pad: A.')}</p>
      </div>`;
    this.el = el;
    this.launchEl = el.querySelector('.lj-launch');
    this.panelEl = el.querySelector('.lj-panel');
    this.stageEl = el.querySelector('.lj-stage');
    this.canvas = el.querySelector('canvas');
    this.ctx = this.canvas.getContext?.('2d') || null;
    this.countEl = el.querySelector('[data-lj="count"]');
    this.bestEl = el.querySelector('[data-lj="best"]');
    this.bestPillEl = el.querySelector('[data-lj="best-pill"]');
    this.flashEl = el.querySelector('[data-lj="flash"]');
    this.noteEl = el.querySelector('[data-lj="note"]');

    this._onClick = this._onClick.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onKey = this._onKey.bind(this);
    this._frame = this._frame.bind(this);
    el.addEventListener('click', this._onClick);
    this.stageEl.addEventListener('pointerdown', this._onPointerDown);
  }

  /**
   * Put the widget into `slot` (a node of the screen's latest render); null: take it off the page.
   * refocus: the stage had the focus before the screen re-rendered (give it back).
   */
  attach(slot, { refocus = false } = {}) {
    if (!slot) {
      this.detach();
      return;
    }
    if (this.el.parentNode !== slot) slot.appendChild(this.el);
    if (this.isOpen) {
      this._resize();
      if (refocus) this.stageEl.focus({ preventScroll: true });
    }
  }

  /** Does the widget hold the page's focus (the screen asks before it re-renders)? */
  hasFocus() {
    return this.el.contains(document.activeElement);
  }

  detach() {
    this.close();
    this.el.remove();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    if (this.isOpen || !this.el.isConnected) return;
    this.isOpen = true;
    this.el.classList.add('is-open');
    this.panelEl.hidden = false;
    this.launchEl.setAttribute('aria-expanded', 'true');
    this.best = Math.max(this.best, loadJuggleBest(this.storage));
    this.game = createJuggle({ best: this.best });
    this._particles = [];
    this._resize();
    this._paintScore();
    document.addEventListener('keydown', this._onKey, true);
    this._last = 0;
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(this._frame);
    try {
      this.stageEl.focus({ preventScroll: true });
    } catch {
      /* no focus: fine */
    }
    this.onOpenChange?.(true);
  }

  /** Stop and fold up: no frame loop, no key listener (the best is already saved). */
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    document.removeEventListener('keydown', this._onKey, true);
    clearTimeout(this._flashTimer);
    clearTimeout(this._noteTimer);
    this.el.classList.remove('is-open', 'is-record');
    this.panelEl.hidden = true;
    this.launchEl.setAttribute('aria-expanded', 'false');
    if (this.game) this._saveBest(this.game.best);
    this.game = null;
    this.onOpenChange?.(false);
  }

  dispose() {
    this.detach();
    this.el.removeEventListener('click', this._onClick);
    this.stageEl.removeEventListener('pointerdown', this._onPointerDown);
  }

  // ---- input
  _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn || !this.el.contains(btn)) return;
    const a = btn.dataset.action;
    if (a === 'lj-toggle') this.toggle();
    else if (a === 'lj-close') this.close();
    else if (a === 'lj-kick') {
      // a pointer already kicked on pointerdown; a key's click (detail 0) right after a key kick: the same press
      // (the pad's A arrives as a programmatic click: detail 0, no key down)
      if (e.detail > 0 || performance.now() - this._pointerKickAt < 400) return;
      if (performance.now() - this._keyKickAt < 1000) return;
      this.kick(null);
    }
  }

  _onPointerDown(e) {
    if (!this.isOpen || !this.game) return;
    if (e.button != null && e.button > 0) return;
    e.preventDefault(); // no text selection / double-tap zoom; the stage keeps the focus
    this._pointerKickAt = performance.now();
    const r = this.canvas.getBoundingClientRect();
    const tapX = r.width > 0 ? ((e.clientX - r.left) / r.width) * this.game.W : null;
    this.kick(tapX);
  }

  _onKey(e) {
    if (!this.isOpen || e.repeat) return;
    const k = e.key;
    if (k === 'Escape' && this.el.contains(document.activeElement)) {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      this.launchEl.focus?.({ preventScroll: true });
      return;
    }
    if (k !== ' ' && k !== 'Spacebar' && e.code !== 'Space' && !(k === 'Enter' && document.activeElement === this.stageEl)) return;
    // never steal Space from a text field or from another button the player is on
    const a = document.activeElement;
    const tag = a?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || a?.isContentEditable) return;
    if (a && a !== document.body && !this.el.contains(a) && (tag === 'BUTTON' || tag === 'A')) return;
    e.preventDefault();
    e.stopPropagation();
    this._keyKickAt = performance.now();
    this.kick(null);
  }

  /** One kick (tapX in world units, null: keyboard / pad). */
  kick(tapX = null) {
    if (!this.isOpen || !this.game) return null;
    const g = this.game;
    const res = kickJuggle(g, tapX);
    if (res.ok) {
      try {
        const audio = this.getAudio?.();
        audio?.unlock?.();
        audio?.playKick?.(0.28 + Math.min(0.25, g.count * 0.01));
      } catch {
        /* no sound: fine */
      }
      this._burst(g.x, g.y - J.R);
      if (res.newBest) this._saveBest(g.best);
      if (res.record) this._flash();
      this._paintScore();
    } else if (res.reason === 'early') {
      this._note(t('Za wcześnie!'));
    }
    return res;
  }

  _saveBest(n) {
    this.best = saveJuggleBest(this.storage, n);
    if (this.bestEl) this.bestEl.textContent = String(this.best);
    if (this.bestPillEl) this.bestPillEl.textContent = String(this.best);
  }

  _paintScore() {
    const g = this.game;
    if (!g) return;
    this.countEl.textContent = String(g.phase === 'dropped' ? g.last : g.count);
    this.bestEl.textContent = String(Math.max(this.best, g.best));
  }

  _flash() {
    this.el.classList.remove('is-record');
    void this.el.offsetWidth;
    this.el.classList.add('is-record');
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => this.el.classList.remove('is-record'), 1300);
  }

  _note(text) {
    this.noteEl.textContent = text;
    this.noteEl.classList.add('is-on');
    clearTimeout(this._noteTimer);
    this._noteTimer = setTimeout(() => this.noteEl.classList.remove('is-on'), 650);
  }

  _burst(x, y) {
    const g = this.game;
    const colors = ['#c8102e', '#ffffff', '#2563d9', '#f5b833'];
    for (let i = 0; i < 6; i++) {
      this._particles.push({
        x,
        y,
        vx: (g.rng() - 0.5) * 80,
        vy: 30 + g.rng() * 60,
        life: 0.5 + g.rng() * 0.3,
        c: colors[i % colors.length],
        a: g.rng() * Math.PI,
      });
    }
    if (this._particles.length > 40) this._particles.splice(0, this._particles.length - 40);
  }

  // ---- frame
  _resize() {
    const c = this.canvas;
    const r = c.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr);
    const h = Math.round(r.height * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this._scale = h / J.H; // px per world unit
    if (this.game) setJuggleWidth(this.game, w / this._scale);
  }

  _frame(now) {
    if (!this.isOpen) return;
    this._raf = requestAnimationFrame(this._frame);
    if (!this.el.isConnected) return;
    const dt = this._last ? Math.min(0.05, (now - this._last) / 1000) : 0;
    this._last = now;
    const c = this.canvas;
    const r = c.getBoundingClientRect();
    if (Math.abs(r.width * Math.min(2, window.devicePixelRatio || 1) - c.width) > 1) this._resize();
    const g = this.game;
    if (!g) return;
    const ev = stepJuggle(g, dt);
    if (ev.dropped != null) {
      this._saveBest(g.best);
      this._paintScore();
      if (ev.dropped > 0) this._note(t('Upadła! {n}', { n: ev.dropped }));
    }
    if (ev.served) this._paintScore();
    for (const p of this._particles) {
      p.life -= dt;
      p.vy -= 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a += dt * 8;
    }
    this._particles = this._particles.filter((p) => p.life > 0);
    this._draw();
  }

  _draw() {
    const ctx = this.ctx;
    const g = this.game;
    if (!ctx || !g || !this._scale) return;
    const c = this.canvas;
    const S = this._scale;
    const W = c.width;
    const H = c.height;
    const X = (x) => x * S;
    const Y = (y) => H - (y + 12) * S; // the grass band is 12 units tall; y = 0 sits on top of it
    ctx.clearRect(0, 0, W, H);

    // night sky + the floodlight haze
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#071a3a');
    sky.addColorStop(1, '#0f2f5c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.5, -H * 0.2, 0, W * 0.5, -H * 0.2, H * 1.1);
    glow.addColorStop(0, 'rgba(255,255,255,0.18)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // the kick zone (the height the boot reaches), faint
    ctx.fillStyle = inReach(g) ? 'rgba(95,212,138,0.10)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, Y(J.KICK_ZONE_Y), W, Y(0) - Y(J.KICK_ZONE_Y));

    // grass: brick-row stripes with studs
    const gy = Y(0);
    ctx.fillStyle = '#1f7a3f';
    ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = '#25904a';
    const brick = 16 * S;
    for (let x = 0, i = 0; x < W; x += brick, i++) if (i % 2) ctx.fillRect(x, gy, brick, H - gy);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let x = brick * 0.25; x < W; x += brick * 0.5) {
      ctx.beginPath();
      ctx.ellipse(x, gy + 1.5 * S, 2.2 * S, 1 * S, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // the ball's shadow
    const hgt = Math.max(0, g.y - J.R);
    const k = Math.max(0.25, 1 - hgt / 120);
    ctx.fillStyle = `rgba(0,0,0,${(0.35 * k).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(X(g.x), gy + 1 * S, J.R * S * 1.1 * k, J.R * S * 0.32 * k, 0, 0, Math.PI * 2);
    ctx.fill();

    this._drawBoot(ctx, X(g.bootX), gy, S, g);
    this._drawBall(ctx, X(g.x), Y(g.y), J.R * S, g.angle);

    // brick bits from the kick
    for (const p of this._particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life * 2.5);
      ctx.translate(X(p.x), Y(p.y));
      ctx.rotate(p.a);
      ctx.fillStyle = p.c;
      ctx.fillRect(-1.6 * S, -1 * S, 3.2 * S, 2 * S);
      ctx.restore();
    }
  }

  /** A LEGO boot: a red brick with studs, a white sock up out of the frame; it swings up on a kick. */
  _drawBoot(ctx, x, gy, S, g) {
    const lift = (g.bootKick > 0 ? Math.sin(Math.min(1, g.bootKick) * Math.PI) : 0) * 7 * S;
    const w = 20 * S;
    const h = 8 * S;
    const left = x - w * 0.55;
    const top = gy - h - lift;
    ctx.save();
    // sock / leg
    ctx.fillStyle = '#e9eef6';
    ctx.fillRect(x - 5 * S, top - 26 * S, 9 * S, 27 * S);
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(x - 5 * S, top - 20 * S, 9 * S, 3 * S);
    // the boot
    ctx.fillStyle = '#c8102e';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(left, top, w, h, 2.5 * S) : ctx.rect(left, top, w, h);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(left + 1.5 * S, top + 1.2 * S, w - 3 * S, 1.4 * S);
    // studs on top (it is a brick)
    ctx.fillStyle = '#e0233f';
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(left + (3 + i * 6) * S, top - 1.8 * S, 3.6 * S, 1.8 * S);
    }
    // the sole
    ctx.fillStyle = '#0a1f44';
    ctx.fillRect(left, top + h - 1.6 * S, w, 1.6 * S);
    ctx.restore();
  }

  /** A LEGO ball: white with navy patches, a stud on top, turning with its spin. */
  _drawBall(ctx, cx, cy, r, angle) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#0a1f44';
    const patch = (px, py, pr) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        ctx.lineTo(px + Math.cos(a) * pr, py + Math.sin(a) * pr);
      }
      ctx.closePath();
      ctx.fill();
    };
    patch(0, 0, r * 0.36);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      patch(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, r * 0.3);
    }
    // shading
    const sh = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
    sh.addColorStop(0, 'rgba(255,255,255,0.35)');
    sh.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = sh;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = 'rgba(4,12,29,0.6)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    // the stud
    ctx.fillStyle = '#f2f4f8';
    ctx.fillRect(-r * 0.28, -r * 1.16, r * 0.56, r * 0.24);
    ctx.strokeRect(-r * 0.28, -r * 1.16, r * 0.56, r * 0.24);
    ctx.restore();
  }
}
