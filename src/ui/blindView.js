// BLIND FUTBOL, the view: rings of sound drawn over the game (a 2D canvas over the WebGL one, each ring a
// circle on the turf seen through the match camera).
//   'normal'  the whole pitch as ever, soft rings where the sound comes from (the ball's rattle, VOY!, the
//             guide's taps on the posts, the ball on the boards);
//   'blind'   TRYB OPASKI: the screen goes dark, a faint outline of the pitch for bearings, only what can be
//             heard shows: the rattling ball (it vanishes when it lies still), the man you control (a ring at
//             his feet; whoever of yours has the ball at his feet shows faintly, his own shape and the ball), your mates faint, a rival only when he calls VOY! or runs close by, the posts lit by
//             the guide's taps with his call written over the goal.
// B or the button switches (kept in this browser). Replays, films and the breaks are seen as ever.
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { t } from '../i18n.js';
import { icon, keyCap, padGlyph } from './playerHelpers.js';
import './blind.css';

const MODE_KEY = 'hwg-blind-view';
const TEAM_COLOR = { red: '255,82,96', blue: '92,150,255' };
const CALL_TEXT = { left: 'LEWO!', right: 'PRAWO!', center: 'ŚRODEK!', shoot: 'STRZELAJ!' };

export const BLIND_VIEW = Object.freeze({
  DARK: 1, // the blind view's black: full, nothing of the game shows through
  LIGHT: 0.68, // how much of your man with the ball shows through it (0..1)
  RATTLE_EVERY_MIN: 0.16, // s between two rings of a fast ball
  RATTLE_EVERY_MAX: 0.48, // ... of a slow one
  RATTLE_MIN_SPEED: 0.35,
  STEPS_NEAR: 7.5, // m: a rival running this close is heard (his steps)
  STEPS_EVERY: 0.42,
});

// 48 directions spread over the sphere (the outermost point of a brick in each)
const DIRECTIONS = Array.from({ length: 48 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 48;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
});

/** The convex outline of screen points, added to a path: always wound the same way, so overlaps add up. */
function addHull(path, pts) {
  if (pts.length < 3) return;
  const sorted = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  const hull = [...half(sorted), ...half(sorted.reverse())];
  if (hull.length < 3) return;
  path.moveTo(hull[0].x, hull[0].y);
  for (let i = 1; i < hull.length; i++) path.lineTo(hull[i].x, hull[i].y);
  path.closePath();
}

function readMode() {
  try {
    return window.localStorage?.getItem(MODE_KEY) === 'blind' ? 'blind' : 'normal';
  } catch {
    return 'normal';
  }
}

export class BlindView {
  constructor({ world, container = document.getElementById('canvas-container'), onToggle = null } = {}) {
    this.world = world;
    this.onToggle = onToggle;
    this.mode = readMode();
    this.active = false;
    this.rings = []; // { x, z, age, life, r0, r1, rgb, w, a, label }
    this.labels = [];
    this._dark = 0; // the darkness now (it fades in and out)
    this._rattleT = 0;
    this._steps = new Map();
    this._lit = new Map(); // your man with the ball: id -> his light now (it comes on fast, dies slower)
    this._cornerCache = new WeakMap(); // geometry -> its outermost points
    this._prevBall = null;
    this._v = new THREE.Vector3();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'blind-view';
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', display: 'none' });
    container?.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'hud-tool-btn hud-tool-wide blind-view-toggle';
    this.button.hidden = true;
    this.button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
      this.button.blur();
    });
    this._dockButton();
    this._renderButton();
    this._onKey = (e) => {
      if (!this.active || e.code !== 'KeyB' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      this.toggle();
    };
    window.addEventListener('keydown', this._onKey);
  }

  /** The switch is one of the match's tool buttons (matchHud.js: sound, tactic, camera, pause). */
  _dockButton() {
    const bar = document.querySelector('.hud-icon-controls');
    if (bar && this.button.parentElement !== bar) bar.insertBefore(this.button, bar.querySelector('[data-action="toggle-mute"]'));
  }

  _renderButton() {
    const blind = this.mode === 'blind';
    const label = blind ? t('Zdejmij opaskę') : t('Tryb opaski');
    this.button.classList.toggle('is-blind', blind);
    this.button.innerHTML = `<span class="hud-tool-ico">${icon(blind ? 'eyeOff' : 'eye')}</span><span class="hud-tool-label">${label}</span><span class="hud-tool-key">${keyCap('B')}</span>`;
    this.button.setAttribute('aria-pressed', blind ? 'true' : 'false');
    this.button.setAttribute('aria-label', label);
    this.button.title = label;
  }

  toggle() {
    this.mode = this.mode === 'blind' ? 'normal' : 'blind';
    try {
      window.localStorage?.setItem(MODE_KEY, this.mode);
    } catch {
      // this session only
    }
    this._renderButton();
    this.onToggle?.(this.mode);
  }

  setActive(on) {
    this.active = Boolean(on);
    this.canvas.style.display = this.active ? 'block' : 'none';
    if (this.active) this._dockButton();
    this.button.hidden = !this.active;
    this.rings.length = 0;
    this.labels.length = 0;
    this._dark = 0;
    this._steps.clear();
    this._lit.clear();
    this._prevBall = null;
    document.body.classList.toggle('blind-on', this.active);
    this._darkOn = false;
    document.body.classList.remove('blind-dark');
  }

  _ring(x, z, { life = 0.9, r0 = 0.4, r1 = 3, rgb = '255,255,255', w = 3, a = 0.9 } = {}) {
    if (this.rings.length > 90) this.rings.shift();
    this.rings.push({ x, z, age: 0, life, r0, r1, rgb, w, a });
  }

  _label(x, z, text, rgb, life = 1.2, y = 2.8) {
    this.labels.push({ x, y, z, text, rgb, age: 0, life });
  }

  handleEvent(evt) {
    if (!this.active || !evt) return;
    switch (evt.type) {
      case 'blind_voy': {
        const p = evt.pos || { x: 0, z: 0 };
        const rgb = TEAM_COLOR[evt.team] || TEAM_COLOR.blue;
        this._ring(p.x, p.z, { rgb, r0: 0.6, r1: 4.2, life: 0.8, w: 4 });
        this._ring(p.x, p.z, { rgb, r0: 0.3, r1: 2.4, life: 0.55, w: 2 });
        this._label(p.x, p.z, 'VOY!', rgb, 0.9);
        break;
      }
      case 'blind_guide': {
        const x = (evt.end || 1) * PITCH.HALF_LENGTH;
        const rgb = '255,206,84';
        [PITCH.GOAL_HALF_WIDTH, -PITCH.GOAL_HALF_WIDTH, PITCH.GOAL_HALF_WIDTH].forEach((z, i) => {
          setTimeout(() => this.active && this._ring(x, z, { rgb, r0: 0.2, r1: 2.6, life: 0.7, w: 3 }), i * 170);
        });
        if (CALL_TEXT[evt.call]) this._label(x, 0, t(CALL_TEXT[evt.call]), rgb, 1.3, 4.2);
        break;
      }
      case 'blind_board': {
        const p = evt.pos || { x: 0, z: 0 };
        this._ring(p.x, p.z, { r0: 0.2, r1: 2.2, life: 0.5, w: 2, a: 0.7 });
        break;
      }
      default:
    }
  }

  /** Each frame (fxDt: real time; also while the engine waits, so the rings finish). */
  update(state, dt, { controlledId = null, myTeam = 'red', plain = false, paused = false } = {}) {
    if (!this.active) return;
    this.button.hidden = paused; // (not over the pause menu)
    const cam = this.world?.cameraController?.camera;
    const cv = this.canvas;
    const ctx = this.ctx;
    if (!cam || !ctx || !state) return;
    // the canvas at the screen's size (a half-resolution backing store is plenty for soft rings)
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const live = !plain && (state.phase === 'playing' || state.phase === 'set_piece' || state.phase === 'kickoff');
    const want = this.mode === 'blind' && live ? BLIND_VIEW.DARK : 0;
    this._dark += (want - this._dark) * Math.min(1, dt * 5);
    const blind = this._dark > 0.05;
    // in the dark the minimap would give everybody away: it goes with the light
    if (blind !== this._darkOn) {
      this._darkOn = blind;
      document.body.classList.toggle('blind-dark', blind);
    }
    this._emit(state, dt, { controlledId, myTeam, blind });
    ctx.clearRect(0, 0, W, H);
    if (this._dark > 0.01) {
      ctx.fillStyle = `rgba(3,5,12,${this._dark.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      this._outline(cam, W, H, 0.16 * (this._dark / BLIND_VIEW.DARK));
    }
    // the faint mates and the man you control (blind only)
    if (blind) {
      const k = this._dark / BLIND_VIEW.DARK;
      // the ball at your side's feet lights its man up (the holes go in before the rings are drawn over them)
      for (const p of state.players || []) {
        if (p.team !== myTeam) continue;
        const want1 = p.hasBall && !p.hidden ? 1 : 0;
        const now = this._lit.get(p.id) || 0;
        const lit = now + (want1 - now) * Math.min(1, dt * (want1 ? 8 : 3));
        this._lit.set(p.id, lit);
        if (lit > 0.02 && !p.hidden) this._light(cam, W, H, p, state.ball, lit * k);
      }
      for (const p of state.players || []) {
        if (p.hidden || p.team !== myTeam) continue;
        const me = p.id === controlledId;
        this._circle(cam, W, H, p.pos.x, p.pos.z, me ? 0.95 : 0.7, me ? `rgba(255,255,255,${0.95 * k})` : `rgba(${TEAM_COLOR[myTeam]},${0.32 * k})`, me ? 3.5 : 2);
        if (me) this._circle(cam, W, H, p.pos.x, p.pos.z, 1.5, `rgba(255,255,255,${0.35 * k})`, 1.5);
      }
    }
    // the rings
    const soft = blind ? 1 : 0.5;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.life) {
        this.rings.splice(i, 1);
        continue;
      }
      const u = r.age / r.life;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - u) * (1 - u));
      const a = r.a * (1 - u) * soft;
      this._circle(cam, W, H, r.x, r.z, rad, `rgba(${r.rgb},${a.toFixed(3)})`, r.w * (blind ? 1.4 : 1));
    }
    // the words (VOY!, the guide's call)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.age += dt;
      if (l.age >= l.life) {
        this.labels.splice(i, 1);
        continue;
      }
      const s = this._project(cam, l.x, l.y + l.age * 0.8, l.z, W, H);
      if (!s) continue;
      const a = Math.min(1, (l.life - l.age) / 0.35) * (blind ? 1 : 0.85);
      const px = Math.round(Math.max(16, Math.min(30, H * 0.034)));
      ctx.font = `900 ${px}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(3, px * 0.2);
      ctx.strokeStyle = `rgba(0,0,0,${0.75 * a})`;
      ctx.strokeText(l.text, s.x, s.y);
      ctx.fillStyle = `rgba(${l.rgb},${a})`;
      ctx.fillText(l.text, s.x, s.y);
    }
  }

  /** The sounds that make rings each frame: the rattling ball, a rival's steps close by. */
  _emit(state, dt, { controlledId, myTeam, blind }) {
    const ball = state.ball;
    if (!ball) return;
    const prev = this._prevBall;
    const moved = prev && dt > 0 ? Math.hypot(ball.pos.x - prev.x, ball.pos.z - prev.z) / dt : 0;
    this._prevBall = { x: ball.pos.x, z: ball.pos.z };
    const v = ball.vel || { x: 0, y: 0, z: 0 };
    const speed = Math.max(Math.hypot(v.x, v.z), moved < 40 ? moved : 0);
    this._rattleT -= dt;
    if (speed > BLIND_VIEW.RATTLE_MIN_SPEED && this._rattleT <= 0) {
      const k = Math.min(1, speed / 11);
      this._rattleT = BLIND_VIEW.RATTLE_EVERY_MAX - (BLIND_VIEW.RATTLE_EVERY_MAX - BLIND_VIEW.RATTLE_EVERY_MIN) * k;
      this._ring(ball.pos.x, ball.pos.z, { rgb: '255,244,214', r0: 0.35, r1: 1.6 + 2.2 * k, life: 0.75, w: 2.5, a: 0.55 + 0.4 * k });
    }
    if (!blind) return;
    const me = controlledId ? state.players?.find((p) => p.id === controlledId) : null;
    if (!me) return;
    for (const p of state.players || []) {
      if (p.hidden || p.team === myTeam) continue;
      const d = Math.hypot(p.pos.x - me.pos.x, p.pos.z - me.pos.z);
      const sp = Math.hypot(p.vel?.x || 0, p.vel?.z || 0);
      let tLeft = (this._steps.get(p.id) || 0) - dt;
      if (d < BLIND_VIEW.STEPS_NEAR && sp > 1.5 && tLeft <= 0) {
        tLeft = BLIND_VIEW.STEPS_EVERY;
        this._ring(p.pos.x, p.pos.z, { rgb: TEAM_COLOR[p.team] || TEAM_COLOR.blue, r0: 0.3, r1: 1.4, life: 0.5, w: 2, a: 0.45 * (1 - d / BLIND_VIEW.STEPS_NEAR) + 0.15 });
      }
      this._steps.set(p.id, tLeft);
    }
  }

  _project(cam, x, y, z, W, H) {
    const v = this._v.set(x, y, z).project(cam);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
  }

  /** The dark thins over a man's own shape (and the ball at his feet), with a little warm light in it. */
  _light(cam, W, H, p, ball, k) {
    const visual = this.world?.playerVisuals?.find((v) => v.id === p.id);
    if (!visual?.root?.visible) return;
    const shape = new Path2D();
    this._outlineMeshes(shape, cam, W, H, visual);
    const head = this._project(cam, p.pos.x, 2.2, p.pos.z, W, H);
    const feet = this._project(cam, p.pos.x, 0, p.pos.z, W, H);
    const h = head && feet ? Math.abs(feet.y - head.y) : H * 0.1;
    if (ball) {
      const r = ball.radius || 0.3;
      const round = [];
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const s = this._project(cam, ball.pos.x + Math.cos(a) * r, ball.pos.y + Math.sin(a) * r, ball.pos.z, W, H);
        if (s) round.push(s);
      }
      addHull(shape, round);
    }
    const ctx = this.ctx;
    ctx.save();
    const soft = Math.max(4, h * 0.14); // the halo's reach
    ctx.globalCompositeOperation = 'destination-out';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = soft;
    ctx.fillStyle = `rgba(0,0,0,${(BLIND_VIEW.LIGHT * k).toFixed(3)})`;
    ctx.fill(shape);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'rgb(255,226,160)';
    ctx.shadowBlur = soft * 1.6;
    ctx.fillStyle = `rgba(255,226,160,${(0.13 * k).toFixed(3)})`;
    ctx.fill(shape);
    ctx.restore();
  }

  /** His bricks as the camera sees them: the outline of each, into one path. Not the rings, shadows or tags. */
  _outlineMeshes(shape, cam, W, H, visual) {
    const skip = new Set(['shadowMesh', 'controlRingGroup', 'teamRingMesh', 'passRingMesh', 'hintRingMesh', 'nametagSprite'].map((key) => visual[key]).filter(Boolean));
    const walk = (o) => {
      if (!o.visible || skip.has(o)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (o.isMesh && o.geometry && m && m.visible !== false && !(m.transparent && m.opacity < 0.6) && m.blending !== THREE.AdditiveBlending) {
        const pts = [];
        for (const c of this._corners(o.geometry)) {
          const v = this._v.copy(c).applyMatrix4(o.matrixWorld).project(cam);
          if (v.z > -1 && v.z < 1) pts.push({ x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H });
        }
        addHull(shape, pts);
      }
      for (const child of o.children) walk(child);
    };
    walk(visual.root);
  }

  /** A brick's outermost points (the ones that can be on its outline), found once per geometry. */
  _corners(geometry) {
    let found = this._cornerCache.get(geometry);
    if (found) return found;
    const at = geometry.attributes?.position;
    const best = new Set();
    if (at) {
      for (const [dx, dy, dz] of DIRECTIONS) {
        let top = -Infinity;
        let pick = 0;
        for (let i = 0; i < at.count; i++) {
          const d = at.getX(i) * dx + at.getY(i) * dy + at.getZ(i) * dz;
          if (d > top) {
            top = d;
            pick = i;
          }
        }
        best.add(pick);
      }
    }
    found = at ? [...best].map((i) => new THREE.Vector3().fromBufferAttribute(at, i)) : [];
    this._cornerCache.set(geometry, found);
    return found;
  }

  /** A circle on the turf (y = 0.05) through the camera. */
  _circle(cam, W, H, x, z, r, style, width) {
    const ctx = this.ctx;
    const N = 28;
    ctx.beginPath();
    let open = false;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const s = this._project(cam, x + Math.cos(a) * r, 0.05, z + Math.sin(a) * r, W, H);
      if (!s) {
        open = false;
        continue;
      }
      if (!open) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
      open = true;
    }
    ctx.strokeStyle = style;
    ctx.lineWidth = width * (W / 1400 + 0.4);
    ctx.stroke();
  }

  /** The faint pitch for bearings in the dark: the boards' lines, the goal lines and the goals. */
  _outline(cam, W, H, a) {
    const ctx = this.ctx;
    const L = PITCH.HALF_LENGTH;
    const Z = PITCH.HALF_WIDTH;
    const G = PITCH.GOAL_HALF_WIDTH;
    const line = (pts, style, width) => {
      ctx.beginPath();
      let open = false;
      for (const [x, y, z] of pts) {
        const s = this._project(cam, x, y, z, W, H);
        if (!s) {
          open = false;
          continue;
        }
        if (!open) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
        open = true;
      }
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    const seg = (x0, z0, x1, z1, n = 16) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, 0.05, z0 + ((z1 - z0) * i) / n]);
    const w = Math.max(1, W / 1200);
    for (const s of [-1, 1]) line(seg(-L, s * Z, L, s * Z, 24), `rgba(150,180,255,${a})`, 2 * w); // the boards
    for (const s of [-1, 1]) line(seg(s * L, -Z, s * L, Z, 12), `rgba(150,180,255,${a * 0.7})`, 1.5 * w);
    line(seg(0, -Z, 0, Z, 12), `rgba(150,180,255,${a * 0.5})`, w);
    for (const s of [-1, 1]) {
      line([[s * L, 0, G], [s * L, PITCH.GOAL_HEIGHT, G], [s * L, PITCH.GOAL_HEIGHT, -G], [s * L, 0, -G]], `rgba(255,214,120,${a * 1.6})`, 2.5 * w);
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    this.canvas.remove();
    this.button.remove();
  }
}

/** Is the mode's start card up (main.js: the pad drives it then)? */
export const isBlindStartOpen = () => Boolean(document.querySelector('.blind-start'));

/** The pad on the start card: A / Start pick the focused button, B leaves, left / right move, up / down scroll. */
export function blindStartHandleNav(nav) {
  const el = document.querySelector('.blind-start');
  if (!el || !nav) return;
  const back = el.querySelector('.blind-start-back');
  const go = el.querySelector('.blind-start-go');
  if (nav.cancel) back?.click();
  else if (nav.confirm || nav.start) (document.activeElement === back ? back : go).click();
  else if (nav.dx) (nav.dx < 0 ? back : go)?.focus();
  else if (nav.dy) el.querySelector('.jg-body').scrollBy({ top: Math.sign(nav.dy) * 120, behavior: 'smooth' });
}

// the Grzechotka rule's picture: the ball and its sound
const RATTLE_SVG = `<svg class="blind-rattle" viewBox="0 0 64 48" aria-hidden="true"><circle cx="20" cy="24" r="17" fill="#fff"/><path fill="#0a1f44" d="M20 16.5l7.1 5.2-2.7 8.4h-8.8l-2.7-8.4z"/><path fill="none" stroke="#ffd76a" stroke-width="4" stroke-linecap="round" d="M42 16a12 12 0 0 1 0 16M50 9a22 22 0 0 1 0 30"/></svg>`;

/**
 * The mode's start card (GRA OFFLINE → BLIND FUTBOL, or the ?blind=1 link), in the game's own panel (ZASADY's:
 * rulesPanel.css): what the mode is, a card for each of its rules, "Wybierz skład" (the tap also lets the browser
 * play sound) and the way back. onStart: main.js openBlindDraft. pad / playStation: whose button hints.
 */
export function showBlindStart(onStart, onBack, { pad = false, playStation = false } = {}) {
  document.querySelector('.blind-start')?.remove();
  const el = document.createElement('div');
  el.className = 'blind-start';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'blind-start-title');
  const hint = (button, key) => (pad ? padGlyph(button, playStation) : keyCap(key));
  const card = (visual, title, text) => `
          <div class="jg-law">
            <div class="jg-law-visual" aria-hidden="true">${visual}</div>
            <div><h4>${title}</h4><p>${text}</p></div>
          </div>`;
  const spot = (m) => `<span class="jg-spot">${m}<small>m</small></span>`;
  el.innerHTML = `
    <div class="jg-panel blind-panel">
      <header class="jg-head">
        <div>
          <span class="jg-kicker">${t('Wisła Kraków · sekcja blind futbolu')}</span>
          <h1 class="jg-title" id="blind-start-title">${t('Blind futbol')}</h1>
        </div>
        <button type="button" class="sm-controls-close blind-start-back">
          <span>${t('Wstecz')}</span>${hint('b', 'Esc')}
        </button>
      </header>
      <div class="jg-body">
        <p class="blind-start-lead">${t('Pięciu na pięciu na stadionie przy Reymonta 22. Czterech zawodników z pola gra z opaskami na oczach, bramkarz widzi. Piłkę słychać: w środku grzechocze.')}</p>
        <div class="jg-laws">
          ${card(RATTLE_SVG, t('Grzechotka'), t('piłka grzechocze, gdy się toczy. Leżącej nie słychać.'))}
          ${card('<span class="jg-warn-chip">VOY!</span>', 'VOY!', t('kto rusza do rywala z piłką, woła „voy” („idę”). Bez tego nie ma odbioru. Wślizgów nie ma.'))}
          ${card(`<span class="jg-warn-chip is-red">${t('LEWO!')}</span>`, t('Przewodnik'), t('stoi za bramką rywali, stuka w słupki i podpowiada: lewo, prawo, środek, strzelaj.'))}
          ${card(`<span class="jg-strike">${t('AUT')}</span>`, t('Bandy'), t('wzdłuż linii bocznych: autów nie ma, piłka od nich wraca.'))}
          ${card('<span class="jg-spot">2</span>', t('Rożne'), t('dwóch przy piłce: jeden trąca, drugi rusza. Albo wrzutka na strzał z powietrza.'))}
          ${card(`<span class="jg-strike">${t('GŁÓWKA')}</span>`, t('Bez główek'), t('górne piłki są dozwolone, ale nikt nie gra głową.'))}
          ${card(spot(6) + spot(8), t('Karne 6 i 8 m'), t('z 6 m za faul w polu karnym i za bramkarza poza jego polem, z 8 m od piątego faulu drużyny w połowie.'))}
          ${card(`<span class="blind-loud">${icon('sound')}</span>`, t('Trybuny'), t('przyciszone, gdy piłka jest w grze, żeby było ją słychać. Na całe gardło po golu.'))}
        </div>
      </div>
      <footer class="blind-start-foot">
        <p>${t('Najlepiej w słuchawkach. B albo przycisk u góry: tryb opaski (widzisz tylko dźwięk).')}</p>
        <button type="button" class="fx-btn fx-btn-primary blind-start-go">${icon('play')}<span>${t('Wybierz skład')}</span>${hint('a', 'Enter')}</button>
      </footer>
    </div>`;
  document.body.appendChild(el);
  const go = el.querySelector('.blind-start-go');
  const back = el.querySelector('.blind-start-back');
  const body = el.querySelector('.jg-body');
  const leave = (then) => {
    el.remove();
    window.removeEventListener('keydown', onKey, true);
    then?.();
  };
  const start = () => leave(onStart);
  const onKey = (e) => {
    const step = { ArrowUp: -1, KeyW: -1, ArrowDown: 1, KeyS: 1 }[e.code];
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
      if (document.activeElement === back) leave(onBack);
      else start();
    } else if (e.code === 'Escape' || e.code === 'Backspace') {
      leave(onBack);
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      (e.code === 'ArrowLeft' ? back : go).focus();
    } else if (step) {
      body.scrollBy({ top: step * 120, behavior: 'smooth' });
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  go.addEventListener('click', start);
  back.addEventListener('click', () => leave(onBack));
  window.addEventListener('keydown', onKey, true);
  setTimeout(() => go.focus(), 50);
  return el;
}
