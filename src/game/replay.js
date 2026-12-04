// POWTÓRKA — goal replays.
//
// Recording: every match frame the engine snapshot (getState()) is packed into a preallocated ring
// buffer (typed arrays, ~6.5 s of game time, ≤ SAMPLE_HZ samples / s). The layout is built from the
// snapshot itself: every primitive field of the match, the ball and each player (one level of nested
// objects such as pos / vel / score is flattened) gets a Float32 value + Uint16 tag (number / bool /
// null / undefined / interned string), so fields other modules add later are replayed too. Player
// `data` (roster objects) are kept by reference. Recording pauses while paused, ~1 s after a goal
// and for the whole replay; the buffer is cleared at every kickoff / half time.
//
// Playback: after a goal, when the 'goal' phase is about to end (the celebration is over or was
// skipped), the engine is held (main.js does not call engine.update) and the replay plays:
//   brick wipe in -> A "zza bramki": low camera behind the net looking out at the play, real speed
//   -> flash cut -> B "zwolnienie": reverse-side tracking camera, slow motion (SLOW) around the moment
//   the ball crosses the line -> brick wipe out -> engine released -> the normal kickoff / whistle.
// Snapshots are interpolated (positions / velocities / yaw / speed) or held (timers, states, flags:
// rising edges such as kickTimer still trigger the minifig kick timelines) and rendered through
// world.syncState with world.timeScale = playback speed, so the procedural animation is the real one.
//
// HIPER STRZAŁ goals get their own replay. While a hyper sequence runs the snapshots keep going (at up
// to HYPER_HZ, plus a forced frame on the strike, which is a freeze in game time) and every frame also
// stores the sequence state from hyperShot.replayFrame(): stage (QTE / keyframed run-in at u / after
// the strike at postT), stride phase, trail on / off, ball glow, sequence id; replayClip() gives the
// constants (kind, receiver, keeper, contact plan). The keeper's scripted dive is plain engine state
// (gkPose / diveDir / gkDiveElapsed…) so the snapshots carry it. Playback re-poses the striker through
// hyperShot.poseReplay() — the same keyframes and rig code as the live cinematic — and borrows its FX
// (toned-down ribbon trail, small ring flash on contact, net ripple on the goal):
//   wipe -> A "z boku": low side-on broadcast angle, cross / lob to the net, near real speed (eases
//   down through the take-off and contact) -> flash cut -> B "super zwolnienie" at ~H_B_SLOW: a low
//   camera looking up at a bicycle / scissor kick / volley, or behind the header, following the ball
//   into the net (a near-freeze on contact) -> wipe out -> kickoff / half time / full time as usual.
//
// Not replayed: super shot goals (their cinematic is the replay and their outro owns the keeper pose /
// camera until the kickoff), and when "Powtórki" is off (pause menu toggle, localStorage
// 'legoool.replays'). Skip: D / S / Space / Enter / Esc, pad A / X / B / Start, touch tap — or any
// action button while it plays.
//
// main.js: preUpdate(simDt) -> true = hold the engine this frame; record(state, simDt) after
// engine.update; view(state, dt) -> snapshot to render instead of the live one (or null);
// timeScale; handlePauseRequest(); cancel(); dispose(). world.js: world.hideDecor hides rings / tags.
//
// Debug (?debug=1): window.__replay — status(), skip(), setEnabled(bool).
import * as THREE from 'three';
import '../ui/replay.css';
import { PITCH } from './constants.js';
import { attackDir } from './sides.js';
import { keyCap, padGlyph, icon } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

export const REPLAY_TUNING = Object.freeze({
  BUFFER_SEC: 6.5, // game time kept in the ring buffer
  SAMPLE_HZ: 64, // max recording rate (game time); playback interpolates between samples
  POST_GOAL_SEC: 0.95, // keep recording this long after the ball crosses the line
  MIN_SEC: 1.0, // less recorded build-up than this -> no replay

  A_PRE: 2.1, // angle A (behind the goal, real speed) starts this long before the goal…
  A_POST: 0.4, // …and ends this long after it
  B_LEAD: 0.3, // angle B (reverse, slow motion) starts this long before the shot…
  B_MAX_PRE: 0.85, // …but no earlier than this before the goal
  B_MIN_PRE: 0.45, // …and no later than this before the goal
  B_POST: 0.45, // B ends this long after the goal
  SLOW: 0.35, // slow-motion time scale around the goal line
  B_ENTRY_SPEED: 0.62, // B eases from this speed into SLOW over B_RAMP game seconds
  B_RAMP: 0.22,

  A_BEHIND: 1.25, // A camera: metres behind the back of the net
  A_HEIGHT: 1.45,
  B_HEIGHT: 3.6, // B camera: height / distance beyond the far touchline
  B_OFFSET: 2.2,

  WIPE_SEC: 0.56, // brick wipe in / out (the scene cuts when the last band covers the screen)
  SKIP_GRACE: 0.25, // s of replay before skip presses count (a double tap that skipped the celebration)

  // --- HIPER STRZAŁ goal replay (game seconds unless noted)
  HYPER_HZ: 180, // recording rate while a hyper sequence runs (its slow motion: ~1 frame / real frame)
  HYPER_EXTRA: 360, // extra ring slots for those dense frames
  H_A_LEAD: 1.15, // angle A starts this long before the QTE (the cross / lob on its way in)…
  H_A_POST: 0.6, // …and ends this long after the goal (net bulge)
  H_A_SLOW: 0.62, // A eases down to this speed from the run-in through the contact
  H_A_HEIGHT: 2.3, // A camera: low on the near touchline…
  H_A_OFFSET: 1.6, // …this far beyond it
  H_B_PRE: 0.34, // angle B starts this long before the contact…
  H_B_POST: 0.28, // …and ends this long after the goal (behind the header)…
  H_B_LAND: 0.5, // …or this long after the contact (low angle on a bicycle / scissor kick / volley)
  H_B_SLOW: 0.25, // super slow motion
  H_B_ENTRY: 0.5, // B eases from this speed into H_B_SLOW over H_B_RAMP
  H_B_RAMP: 0.1,
  H_B_HIT: 0.07, // speed at the instant of contact (a near-freeze)…
  H_B_HIT_W: 0.024, // …gaussian width around it
  H_TRAIL_GAIN: 0.5, // replayed ribbon trail / ball glow, toned down
  H_IGNITE: 0.45,
});

const T = REPLAY_TUNING;
const STORAGE_KEY = 'legoool.replays';
const HL = PITCH.HALF_LENGTH;

// value tags
const TAG_NUM = 0;
const TAG_FALSE = 1;
const TAG_TRUE = 2;
const TAG_NULL = 3;
const TAG_UNDEF = 4;
const TAG_STR = 5; // + interned string index
const MAX_STRINGS = 4000;

// group keys never recorded (objects / arrays the renderer does not need, or handled separately)
const SKIP_MATCH = new Set(['players', 'ball', 'stats', 'scorers', 'lastGoal', 'setPiece', 'fx']);
const SKIP_BALL = new Set(['lastTouchPlayer', 'path']);
const SKIP_PLAYER = new Set(['data']);
const INTERP_KEYS = new Set(['pos', 'vel', 'speed', 'gkDiveElapsed']);
// state.referee (game/referee.js): position / motion / gesture clock interpolated, yaw + pointing as angles
const REF_INTERP = new Set(['x', 'z', 'vx', 'vz', 'yaw', 'speed', 'gT', 'gDir']);
// hyper sequence frame (hyperShot.replayFrame): stage, u, runPhase, postT, trail, ignite, seq, swirl
const HF = 8;
const HYPER_NAMES = {
  bicycle: t('Przewrotka'),
  scissors: t('Nożyce'),
  volley: t('Wolej'),
  header_jump: t('Strzał głową'),
  header_dive: t('Szczupak'),
};

const RING_WHITE = new THREE.Color(0.55, 0.55, 0.55); // additive: dimmer = toned-down flash
const RING_GOLD = new THREE.Color(0.6, 0.47, 0.12);

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function readEnabled() {
  try {
    return window.localStorage?.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeEnabled(on) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {
    /* private mode / blocked storage: the toggle still works for this session */
  }
}

// ===========================================================================
// Ring buffer of compact snapshots (also the Klockowy VAR's replay, varReview.js)
// ===========================================================================
export class SnapshotRecorder {
  constructor() {
    this.cap = Math.ceil(T.BUFFER_SEC * T.SAMPLE_HZ) + 8 + T.HYPER_EXTRA;
    this.times = new Float64Array(this.cap);
    this.hyF = new Float32Array(this.cap * HF); // hyper sequence frame per snapshot (zeros = none)
    this.start = 0; // physical index of the oldest frame
    this.count = 0;
    this.stride = 0;
    this.vals = null;
    this.tags = null;
    this.strings = [];
    this.stringIds = new Map();
    this.schema = null;
    this.dataRefs = [];
    this.out = null;
  }

  clear() {
    this.start = 0;
    this.count = 0;
  }

  get oldest() {
    return this.count ? this.times[this.start] : 0;
  }

  get newest() {
    return this.count ? this.times[(this.start + this.count - 1) % this.cap] : 0;
  }

  // ---- schema -------------------------------------------------------------
  _entries(obj, skip) {
    const list = [];
    for (const key in obj) {
      if (skip.has(key)) continue;
      const v = obj[key];
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) continue;
        for (const sub in v) {
          const sv = v[sub];
          if (sv && typeof sv === 'object') continue;
          const ref = key === 'referee';
          list.push({
            key,
            sub,
            interp: INTERP_KEYS.has(key) || (ref && REF_INTERP.has(sub)),
            angle: ref && (sub === 'yaw' || sub === 'gDir'),
          });
        }
      } else {
        list.push({ key, sub: null, interp: INTERP_KEYS.has(key), angle: key === 'yaw' });
      }
    }
    return list;
  }

  static _keyCount(obj) {
    let n = 0;
    for (const k in obj) n++; // eslint-disable-line no-unused-vars
    return n;
  }

  _buildSchema(state) {
    const players = state.players || [];
    const m = this._entries(state, SKIP_MATCH);
    m.push({ key: 'lastGoal', sub: 'team', interp: false, angle: false, special: 'lastGoal' });
    const b = this._entries(state.ball || {}, SKIP_BALL);
    const p = this._entries(players[0] || {}, SKIP_PLAYER);
    const nP = players.length;
    this.schema = {
      m,
      b,
      p,
      nP,
      bOff: m.length,
      pOff: m.length + b.length,
      ballKeys: Object.keys(state.ball || {}).length,
      playerKeys: players[0] ? SnapshotRecorder._keyCount(players[0]) : 0,
    };
    this.stride = m.length + b.length + nP * p.length;
    this.vals = new Float32Array(this.cap * this.stride);
    this.tags = new Uint16Array(this.cap * this.stride);
    this.dataRefs.length = nP;
    for (let i = 0; i < nP; i++) this.dataRefs[i] = players[i]?.data ?? null;
    this.out = this._buildOut();
    this.clear();
    // slot lookups used by the director
    const find = (list, off, key, sub) => {
      const i = list.findIndex((e) => e.key === key && e.sub === sub);
      return i < 0 ? -1 : off + i;
    };
    this.slots = {
      ballX: find(b, m.length, 'pos', 'x'),
      ballShot: find(b, m.length, 'shotInFlight', null),
      phase: find(m, 0, 'phase', null),
    };
  }

  _buildOut() {
    const s = this.schema;
    const make = (list) => {
      const o = {};
      for (const e of list) {
        if (e.special) continue;
        if (e.sub != null) {
          if (!o[e.key] || typeof o[e.key] !== 'object') o[e.key] = {};
          o[e.key][e.sub] = 0;
        } else {
          o[e.key] = 0;
        }
      }
      return o;
    };
    const out = make(s.m);
    out.ball = make(s.b);
    out.players = [];
    for (let i = 0; i < s.nP; i++) out.players.push(make(s.p));
    out.lastGoal = { team: null };
    out.paused = false;
    out.replay = true;
    return out;
  }

  _schemaStale(state) {
    const s = this.schema;
    if (!s) return true;
    const players = state.players || [];
    if (players.length !== s.nP) return true;
    if (state.ball && SnapshotRecorder._keyCount(state.ball) !== s.ballKeys) return true;
    if (players[0] && SnapshotRecorder._keyCount(players[0]) !== s.playerKeys) return true;
    return false;
  }

  // ---- encode / decode ----------------------------------------------------
  _intern(str) {
    let id = this.stringIds.get(str);
    if (id === undefined) {
      if (this.strings.length >= MAX_STRINGS) return TAG_UNDEF;
      id = this.strings.length;
      this.strings.push(str);
      this.stringIds.set(str, id);
    }
    return TAG_STR + id;
  }

  _enc(idx, v) {
    if (typeof v === 'number') {
      this.vals[idx] = v;
      this.tags[idx] = TAG_NUM;
    } else if (v === true) this.tags[idx] = TAG_TRUE;
    else if (v === false) this.tags[idx] = TAG_FALSE;
    else if (v === null) this.tags[idx] = TAG_NULL;
    else if (typeof v === 'string') this.tags[idx] = this._intern(v);
    else this.tags[idx] = TAG_UNDEF;
  }

  _dec(idx) {
    const tag = this.tags[idx];
    if (tag === TAG_NUM) return this.vals[idx];
    if (tag === TAG_TRUE) return true;
    if (tag === TAG_FALSE) return false;
    if (tag === TAG_NULL) return null;
    if (tag === TAG_UNDEF) return undefined;
    return this.strings[tag - TAG_STR];
  }

  _writeGroup(list, obj, base) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      let v;
      if (e.special === 'lastGoal') v = obj.lastGoal ? obj.lastGoal.team : null;
      else if (e.sub != null) {
        const o = obj[e.key];
        v = o && typeof o === 'object' ? o[e.sub] : undefined;
      } else v = obj[e.key];
      this._enc(base + i, v);
    }
  }

  /** Append one snapshot at game time t (seconds, monotonic); hy: hyper frame (HF floats) or null. */
  push(state, t, hy = null) {
    if (this._schemaStale(state)) this._buildSchema(state);
    const s = this.schema;
    let phys;
    if (this.count < this.cap) {
      phys = (this.start + this.count) % this.cap;
      this.count++;
    } else {
      phys = this.start;
      this.start = (this.start + 1) % this.cap;
    }
    // drop frames older than the window
    while (this.count > 2 && t - this.times[this.start] > T.BUFFER_SEC) {
      this.start = (this.start + 1) % this.cap;
      this.count--;
    }
    this.times[phys] = t;
    const hb = phys * HF;
    for (let i = 0; i < HF; i++) this.hyF[hb + i] = hy ? hy[i] : 0;
    const base = phys * this.stride;
    this._writeGroup(s.m, state, base);
    if (state.ball) this._writeGroup(s.b, state.ball, base + s.bOff);
    const players = state.players;
    for (let i = 0; i < s.nP; i++) {
      this._writeGroup(s.p, players[i], base + s.pOff + i * s.p.length);
      this.dataRefs[i] = players[i].data;
    }
  }

  // ---- lookup -------------------------------------------------------------
  _phys(logical) {
    return (this.start + logical) % this.cap;
  }

  /** Logical index of the last frame with time <= t (clamped to the buffer). */
  _floor(t) {
    let lo = 0;
    let hi = this.count - 1;
    if (hi < 0) return -1;
    if (t <= this.times[this._phys(0)]) return 0;
    if (t >= this.times[this._phys(hi)]) return hi;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.times[this._phys(mid)] <= t) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  _readGroup(list, target, baseA, baseB, k) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.special) continue;
      const ia = baseA + i;
      let v;
      if (e.interp && k > 0 && this.tags[ia] === TAG_NUM && this.tags[baseB + i] === TAG_NUM) {
        const a = this.vals[ia];
        const b = this.vals[baseB + i];
        v = e.angle ? a + wrapAngle(b - a) * k : a + (b - a) * k;
      } else {
        v = this._dec(ia);
      }
      if (e.sub != null) target[e.key][e.sub] = v;
      else target[e.key] = v;
    }
  }

  /** Fill and return the preallocated snapshot for game time t (interpolated). */
  sample(t) {
    if (!this.count || !this.out) return null;
    const s = this.schema;
    const la = this._floor(t);
    const lb = Math.min(la + 1, this.count - 1);
    const pa = this._phys(la);
    const pb = this._phys(lb);
    const ta = this.times[pa];
    const tb = this.times[pb];
    const k = tb > ta ? clamp((t - ta) / (tb - ta), 0, 1) : 0;
    const A = pa * this.stride;
    const B = pb * this.stride;
    const out = this.out;
    this._readGroup(s.m, out, A, B, k);
    const lgIdx = A + s.m.length - 1; // the lastGoal.team pseudo field
    out.lastGoal.team = this._dec(lgIdx) ?? null;
    out.paused = false;
    this._readGroup(s.b, out.ball, A + s.bOff, B + s.bOff, k);
    for (let i = 0; i < s.nP; i++) {
      const off = s.pOff + i * s.p.length;
      const p = out.players[i];
      this._readGroup(s.p, p, A + off, B + off, k);
      p.data = this.dataRefs[i];
    }
    return out;
  }

  /** Interpolated value of one numeric slot at time t. */
  value(slot, t) {
    if (!this.count || slot < 0) return 0;
    const la = this._floor(t);
    const lb = Math.min(la + 1, this.count - 1);
    const pa = this._phys(la);
    const pb = this._phys(lb);
    const ta = this.times[pa];
    const tb = this.times[pb];
    const k = tb > ta ? clamp((t - ta) / (tb - ta), 0, 1) : 0;
    const a = this.vals[pa * this.stride + slot];
    const b = this.vals[pb * this.stride + slot];
    return a + (b - a) * k;
  }

  /** Ball position at time t into out (Vector3-like). */
  ballAt(t, out) {
    const sx = this.slots?.ballX ?? -1;
    if (sx < 0) return out.set(0, 0.44, 0);
    return out.set(this.value(sx, t), this.value(sx + 1, t), this.value(sx + 2, t));
  }

  /** Hyper frame at time t into out: u / runPhase / postT interpolated within one stage, the rest held. */
  hyperAt(t, out) {
    if (!this.count) {
      out.fill(0);
      return out;
    }
    const la = this._floor(t);
    const lb = Math.min(la + 1, this.count - 1);
    const pa = this._phys(la);
    const pb = this._phys(lb);
    const ta = this.times[pa];
    const tb = this.times[pb];
    const k = tb > ta ? clamp((t - ta) / (tb - ta), 0, 1) : 0;
    const A = pa * HF;
    const B = pb * HF;
    const h = this.hyF;
    for (let i = 0; i < HF; i++) out[i] = h[A + i];
    if (k > 0 && h[A] === h[B] && h[A + 6] === h[B + 6]) {
      for (let i = 1; i <= 3; i++) out[i] = h[A + i] + (h[B + i] - h[A + i]) * k;
    }
    return out;
  }

  /** Game time of the first frame of hyper sequence seq at stage (or -1). */
  firstStage(seq, stage) {
    const h = this.hyF;
    for (let l = 0; l < this.count; l++) {
      const p = this._phys(l);
      if (h[p * HF] === stage && h[p * HF + 6] === seq) return this.times[p];
    }
    return -1;
  }

  /** Game time of the last rising edge of ball.shotInFlight before tEnd (or -1). */
  lastShotStart(tEnd) {
    const slot = this.slots?.ballShot ?? -1;
    if (slot < 0) return -1;
    const end = this._floor(tEnd);
    for (let l = end; l > 0; l--) {
      const now = this.tags[this._phys(l) * this.stride + slot] === TAG_TRUE;
      const prev = this.tags[this._phys(l - 1) * this.stride + slot] === TAG_TRUE;
      if (now && !prev) return this.times[this._phys(l)];
    }
    return -1;
  }
}

// ===========================================================================
// HUD: wipe, POWTÓRKA bug, skip hint, pause-menu toggle
// ===========================================================================
class ReplayHud {
  constructor({ onSkip, onToggle, hudRoot }) {
    this.onSkip = onSkip;
    this.root = document.createElement('div');
    this.root.className = 'replay-layer';
    this.root.innerHTML = `
      <div class="replay-catch" data-replay-skip></div>
      <div class="replay-bug" aria-live="polite">
        <span class="replay-bug-mark" aria-hidden="true"><i></i><i></i></span>
        <span class="replay-bug-text">${t('Powtórka')}</span>
        <span class="replay-bug-angle"></span>
        <span class="replay-bug-progress"><i></i></span>
      </div>
      <button type="button" class="replay-skip" data-replay-skip aria-label="${t('Pomiń powtórkę')}">
        <span>${t('Pomiń')}</span><span class="replay-skip-arrow" aria-hidden="true">▶▶</span>
        <span class="replay-skip-keys" aria-hidden="true"></span>
      </button>`;
    this.wipe = document.createElement('div');
    this.wipe.className = 'replay-wipe';
    this.wipe.setAttribute('aria-hidden', 'true');
    this.wipe.innerHTML = `<i class="rw-band rw-red"></i><i class="rw-band rw-white"></i><i class="rw-band rw-navy"><span>${t('Powtórka')}</span></i>`;
    document.body.appendChild(this.root);
    document.body.appendChild(this.wipe);
    this.bands = [...this.wipe.querySelectorAll('.rw-band')];
    this.angleEl = this.root.querySelector('.replay-bug-angle');
    this.titleEl = this.root.querySelector('.replay-bug-text');
    this.progressEl = this.root.querySelector('.replay-bug-progress > i');
    this.keysEl = this.root.querySelector('.replay-skip-keys');
    this._progress = -1;
    this._wipeOn = false;

    this._onPointer = (e) => {
      if (!e.target.closest?.('[data-replay-skip]')) return;
      e.preventDefault();
      e.stopPropagation();
      this.onSkip?.();
    };
    this.root.addEventListener('pointerdown', this._onPointer);

    // "Powtórki: wł. / wył." in the pause menu (matchHud's pad navigation picks up every .modal-btn)
    this.toggleBtn = null;
    const actions = hudRoot?.querySelector?.('[data-el="pause-modal"] .modal-actions');
    if (actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'modal-btn replay-toggle';
      btn.dataset.action = 'toggle-replays';
      btn.innerHTML = `${icon('camera')}<span class="replay-toggle-label">${t('Powtórki')}</span><span class="replay-toggle-state"></span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        onToggle?.();
      });
      actions.appendChild(btn);
      this.toggleBtn = btn;
      this.toggleStateEl = btn.querySelector('.replay-toggle-state');
    }
  }

  setToggle(on) {
    if (!this.toggleBtn) return;
    this.toggleBtn.classList.toggle('is-off', !on);
    this.toggleBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.toggleStateEl.textContent = on ? t('wł.') : t('wył.');
  }

  show(input) {
    const src = input?.lastInputSource;
    const device = src === 'gamepad' ? 'gamepad' : src === 'touch' || (src == null && document.body.classList.contains('is-touch')) ? 'touch' : 'keyboard';
    const isPS = Boolean(input?.getGamepadInfo?.().isPlayStation);
    this.root.dataset.device = device;
    this.keysEl.innerHTML =
      device === 'gamepad'
        ? `${padGlyph('a', isPS)}${padGlyph('start', isPS)}`
        : device === 'touch'
          ? `<span class="replay-skip-touch">${t('dotknij ekranu')}</span>`
          : `${keyCap(t('Spacja'))}${keyCap('Esc')}`;
    this._progress = -1;
    this.root.classList.add('is-on');
    document.body.classList.add('replay-on');
  }

  setAngle(label) {
    this.angleEl.textContent = label;
  }

  /** Bug title ("Powtórka", "Przewrotka — powtórka") + kind ('hyper' = gold mark) */
  setTitle(text, kind = '') {
    this.titleEl.textContent = text;
    if (kind) this.root.dataset.kind = kind;
    else delete this.root.dataset.kind;
  }

  setProgress(p) {
    const v = Math.round(clamp(p, 0, 1) * 200) / 200;
    if (v === this._progress) return;
    this._progress = v;
    this.progressEl.style.transform = `scaleX(${v})`;
  }

  hide() {
    this.root.classList.remove('is-on');
    document.body.classList.remove('replay-on');
  }

  /** Wipe position w in [0, 1]: 0 = off screen left, 0.5 = last band covers the screen, 1 = gone right. */
  setWipe(w) {
    const on = w > 0 && w < 1;
    if (on !== this._wipeOn) {
      this._wipeOn = on;
      this.wipe.classList.toggle('is-on', on);
    }
    if (!on) return;
    const n = this.bands.length;
    const lag = 0.09;
    for (let i = 0; i < n; i++) {
      // the last (top) band is centred at w = 0.5; earlier bands lead it
      const local = clamp((w - 0.5) / (1 - 2 * lag) + 0.5 + (n - 1 - i) * lag, 0, 1);
      const e = local < 0.5 ? 0.5 * (1 - Math.pow(1 - local * 2, 2.2)) : 0.5 + 0.5 * Math.pow((local - 0.5) * 2, 2.2);
      const x = (e - 0.5) * 260; // vw
      this.bands[i].style.transform = `translate3d(${x.toFixed(2)}vw,0,0) skewX(-14deg)`;
    }
  }

  dispose() {
    this.root.removeEventListener('pointerdown', this._onPointer);
    this.root.remove();
    this.wipe.remove();
    this.toggleBtn?.remove();
    document.body.classList.remove('replay-on');
  }
}

// ===========================================================================
// Controller
// ===========================================================================
export class GoalReplay {
  /**
   * @param {object} opts
   * @param {import('../scene/world.js').LegoNightWorld} opts.world
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {{ cancel(): void }} [opts.celebrations]
   * @param {() => boolean} [opts.isBusy] super / hyper shot running -> no replay
   * @param {HTMLElement} [opts.hudRoot] match HUD layer (pause menu toggle)
   * @param {() => void} [opts.onStart] replay takes the screen (hide the goal banner…)
   * @param {import('./hyperShot.js').HyperShot} [opts.hyperShot] its goals get the hyper replay
   * @param {{ active: boolean }} [opts.superShot]
   */
  constructor({ world, engine, celebrations = null, isBusy = null, hudRoot = null, onStart = null, hyperShot = null, superShot = null } = {}) {
    this.world = world;
    this.engine = engine;
    this.celebrations = celebrations;
    this.isBusy = isBusy || (() => false);
    this.hyper = hyperShot;
    this.superShot = superShot;
    this._hyRec = new Float32Array(HF); // this frame's hyper state (recording)
    this._hyF = new Float32Array(HF); // hyper state at the play head (playback)
    this._hyClip = null; // replayClip() of the last hyper sequence that reached the strike
    this._hyStrikeSeq = -1;
    this.hy = null; // hyper replay plan while one plays
    this._hyPoseFn = (v) => this._poseHyperStriker(v);
    this._hyPosed = false;
    this._hyVisual = null;
    this._hyFx = null;
    this._hidden = [];
    this._ballV = new THREE.Vector3();
    this.onStart = onStart;
    this.enabled = readEnabled();
    this.rec = new SnapshotRecorder();
    this.hud = new ReplayHud({ hudRoot, onSkip: () => this.skip(), onToggle: () => this.setEnabled(!this.enabled) });
    this.hud.setToggle(this.enabled);

    this.simTime = 0;
    this.prevPhase = null;
    this.goal = null; // { t, cinematic, sign } pending replay
    this.phase = 'idle'; // 'idle' | 'in' | 'play' | 'out' | 'reveal'
    this.t = 0; // real seconds in the current phase
    this.playT = 0; // real seconds of playback
    this.head = 0; // recorded game time being shown
    this.timeScale = 1;
    this.shots = [];
    this.shotIdx = -1;
    this.skipRequested = false;
    this.replays = 0;

    this.cam = {
      position: new THREE.Vector3(),
      lookAt: new THREE.Vector3(),
      fov: 40,
      roll: 0,
      shot: 'replay',
    };
    this._wantPos = new THREE.Vector3();
    this._wantLook = new THREE.Vector3();
    this._focus = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._snapCam = true;

    this._onKeyDown = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._onKeyDown, true);

    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) {
      window.__replay = this;
    }
  }

  get active() {
    return this.phase !== 'idle';
  }

  /** Engine held: 'in' / 'play' / the cover half of 'out'. */
  get holding() {
    return this.phase === 'in' || this.phase === 'play' || this.phase === 'out';
  }

  status() {
    return {
      phase: this.phase,
      enabled: this.enabled,
      head: +this.head.toFixed(3),
      shot: this.shots[this.shotIdx]?.id || null,
      timeScale: +this.timeScale.toFixed(3),
      buffered: +(this.rec.newest - this.rec.oldest).toFixed(2),
      frames: this.rec.count,
      goal: this.goal ? { t: +this.goal.t.toFixed(2), cinematic: this.goal.cinematic, hyper: this.goal.hyper } : null,
      replays: this.replays,
      hyper: this.hy ? { kind: this.hy.clip.kind, tS: +this.hy.tS.toFixed(3), tg: +this.hy.tg.toFixed(3), stage: this._hyF[0], u: +this._hyF[1].toFixed(3), post: +this._hyF[3].toFixed(3), posed: this._hyPosed } : null,
      hyperClip: this._hyClip ? { seq: this._hyClip.seq, kind: this._hyClip.kind } : null,
    };
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    writeEnabled(this.enabled);
    this.hud.setToggle(this.enabled);
    if (!this.enabled && this.phase === 'play') this.skip();
    return this.enabled;
  }

  // -------------------------------------------------------------------------
  // Recording
  // -------------------------------------------------------------------------
  /** After engine.update: append the snapshot (game time = simDt). */
  record(state, simDt) {
    if (!state || this.holding) return;
    const phase = state.phase;
    const prev = this.prevPhase;
    this.prevPhase = phase;
    if (phase === 'idle' || phase === 'fulltime' || phase === 'halftime') {
      this.rec.clear();
      if (phase !== 'fulltime') this.goal = null;
      return;
    }
    // a new kickoff (start, after a goal / half time): the build-up starts here
    if (phase === 'kickoff' && prev !== 'kickoff') {
      this.rec.clear();
      this.goal = null;
      this._hyClip = null;
    }
    if (state.paused) return;
    const step = Math.min(Math.max(Number(simDt) || 0, 0), 0.05);
    const hy = this._hyperFrame();
    if (phase === 'goal' && prev !== 'goal') {
      this.goal = { t: this.simTime + step, cinematic: Boolean(this.isBusy()), sign: 0, hyper: this._hyperGoal() };
    }
    if (step <= 0) {
      // the hyper strike is a freeze in game time: still record the contact frame (once)
      if (hy === 3 && this._hyStrikeSeq !== this._hyRec[6] && this.rec.count) {
        this._captureHyperClip();
        this.simTime += 1e-4;
        this.rec.push(state, this.simTime, this._hyRec);
      }
      return;
    }
    this.simTime += step;
    if (phase === 'goal' && this.goal && this.simTime - this.goal.t > T.POST_GOAL_SEC) return;
    const hz = hy ? T.HYPER_HZ : T.SAMPLE_HZ;
    if (this.rec.count && this.simTime - this.rec.newest < 1 / hz - 1e-6) return;
    if (hy === 3 && this._hyStrikeSeq !== this._hyRec[6]) this._captureHyperClip();
    this.rec.push(state, this.simTime, hy ? this._hyRec : null);
  }

  /** This frame's hyper sequence state into _hyRec; returns its stage (0 = none). */
  _hyperFrame() {
    const h = this.hyper;
    if (!h || h.phase === 'idle' || typeof h.replayFrame !== 'function') return 0;
    return h.replayFrame(this._hyRec);
  }

  _captureHyperClip() {
    this._hyStrikeSeq = this._hyRec[6];
    const clip = this.hyper?.replayClip?.();
    if (clip) this._hyClip = clip;
  }

  /** At the goal: scored by the hyper shot that is still in flight (its clip recorded)? */
  _hyperGoal() {
    const h = this.hyper;
    const c = this._hyClip;
    if (!h || !c || c.seq !== h.seq) return false;
    return h.phase === 'launch' || h.phase === 'flight' || h.phase === 'result';
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------
  /** Before engine.update(simDt): returns true while the engine must be held. */
  preUpdate(simDt, dt) {
    const e = this.engine;
    if (!e) return false;
    const real = Math.min(Math.max(Number(dt) || 0, 0), 0.05);

    if (this.phase === 'idle') {
      if (!this.goal || e.phase !== 'goal' || e.paused) return false;
      const step = Math.min(Math.max(Number(simDt) || 0, 0), 0.05);
      if (step <= 0 || e.phaseTimer - step > 1e-4) return false;
      // the goal phase ends this frame: replay instead (or let it go)
      const goal = this.goal;
      this.goal = null;
      if (!this.enabled) return false;
      // a hyper shot goal: its own replay (the hyper shot idles in its outro until the kickoff)
      const hyper = Boolean(goal.hyper && this.hyper?.lastResult === 'goal' && !this.superShot?.active);
      if (hyper) {
        if (!this._planHyper(goal)) return false;
      } else if (goal.cinematic || this.isBusy() || !this._plan(goal)) return false;
      this._begin();
      return true;
    }

    if (e.phase !== 'goal' && this.holding) {
      // something else moved the match on (rematch, back to the draft): drop out cleanly
      this.cancel();
      return false;
    }
    if (e.paused) return this.holding;

    this.t += real;
    this._readSkipInput();

    if (this.phase === 'in') {
      this.hud.setWipe(clamp(this.t / T.WIPE_SEC, 0, 1));
      if (this.t >= T.WIPE_SEC * 0.5) {
        if (this.skipRequested) {
          // skipped before the first frame: straight back to the match
          this._restore();
          this._enter('reveal', T.WIPE_SEC * 0.5);
          return false;
        }
        this._cutIn();
      }
      return true;
    }
    if (this.phase === 'play') {
      this.hud.setWipe(clamp(0.5 + this.t / T.WIPE_SEC, 0, 1));
      this._advance(real);
      return true;
    }
    if (this.phase === 'out') {
      this.hud.setWipe(clamp(this.t / T.WIPE_SEC, 0, 1));
      this._advance(real);
      if (this.t >= T.WIPE_SEC * 0.5) {
        this._restore();
        this._enter('reveal', T.WIPE_SEC * 0.5);
        return false;
      }
      return true;
    }
    if (this.phase === 'reveal') {
      this.hud.setWipe(clamp(this.t / T.WIPE_SEC, 0, 1));
      if (this.t >= T.WIPE_SEC) {
        this.hud.setWipe(1);
        this.phase = 'idle';
      }
    }
    return false;
  }

  /** Snapshot to render this frame instead of the live state (null = live). Sets timeScale. */
  view(dt) {
    if (this.phase !== 'play' && this.phase !== 'out') {
      this.timeScale = 1;
      return null;
    }
    const snap = this.rec.sample(this.head);
    if (!snap) return null;
    // the scoreboard keeps the live score / clock (no flicker back to the old score)
    const live = this.engine;
    if (snap.score && live?.score) {
      snap.score.red = live.score.red;
      snap.score.blue = live.score.blue;
    }
    if (live) {
      snap.clockSec = live.clockSec;
      snap.displayClockSec = typeof live.displayClockSec === 'function' ? live.displayClockSec() : live.clockSec;
      snap.half = live.half;
    }
    if (this._snapVisuals) {
      this._snapVisuals = false;
      this._snapTo(snap);
    }
    const frameDt = live?.paused ? 0 : dt;
    if (this.hy) this.rec.hyperAt(this.head, this._hyF);
    this._updateCamera(frameDt);
    if (live?.paused) this.timeScale = 0;
    if (this.hy) this._updateHyperView(snap, frameDt);
    return snap;
  }

  // -------------------------------------------------------------------------
  // Plan / phases
  // -------------------------------------------------------------------------
  _plan(goal) {
    this.hy = null;
    const rec = this.rec;
    if (rec.count < 4) return false;
    const tg = Math.min(goal.t, rec.newest);
    const t0 = rec.oldest;
    if (tg - t0 < T.MIN_SEC) return false;
    const tEnd = rec.newest;
    const ballG = rec.ballAt(tg, this._v);
    const team = this.engine?.lastGoal?.team;
    this.sign = Math.sign(ballG.x) || (team ? attackDir(team) : 1);
    this.goalPos = new THREE.Vector3(ballG.x, ballG.y, ballG.z);
    this.tg = tg;

    const shotStart = rec.lastShotStart(tg);
    const tShot = shotStart >= 0 ? shotStart : tg - 0.75;
    this.shotPos = rec.ballAt(Math.max(t0, tShot), new THREE.Vector3());

    const aStart = Math.max(t0, tg - T.A_PRE);
    const aEnd = Math.min(tEnd, tg + T.A_POST);
    const bStart = Math.max(t0, clamp(tShot - T.B_LEAD, tg - T.B_MAX_PRE, tg - T.B_MIN_PRE));
    const bEnd = Math.min(tEnd, tg + T.B_POST);
    this.shots = [
      { id: 'behind', label: t('Zza bramki'), t0: aStart, t1: aEnd },
      { id: 'reverse', label: t('Zwolnienie'), t0: bStart, t1: bEnd },
    ];
    // total length (for the progress bar): A at 1x, B at ~SLOW
    this.totalReal = aEnd - aStart + (bEnd - bStart) / Math.max(T.SLOW, 0.05);
    return true;
  }

  /** HIPER STRZAŁ goal: side-on broadcast angle, then a super slow-mo close angle of the contact. */
  _planHyper(goal) {
    this.hy = null;
    const rec = this.rec;
    const clip = this._hyClip;
    if (!clip || rec.count < 4) return false;
    const tg = Math.min(goal.t, rec.newest);
    const tS = rec.firstStage(clip.seq, 3);
    if (tS < 0 || tS > tg) return false;
    const t0 = rec.oldest;
    const tEnd = rec.newest;
    let tC = rec.firstStage(clip.seq, 2);
    if (tC < 0 || tC > tS) tC = Math.max(t0, tS - 0.4);
    let tQ = rec.firstStage(clip.seq, 1);
    if (tQ < 0 || tQ > tC) tQ = Math.max(t0, tC - 0.25);
    const ballG = rec.ballAt(tg, this._v);
    this.sign = clip.D || Math.sign(ballG.x) || 1;
    this.goalPos = new THREE.Vector3(ballG.x, ballG.y, ballG.z);
    this.tg = tg;
    this.shotPos = rec.ballAt(tS, new THREE.Vector3()); // the contact point
    const g = clip.g || { x: this.sign, z: 0 };
    const kind = clip.kind;
    this.hy = {
      clip,
      tS,
      tC,
      tQ,
      tg,
      g: new THREE.Vector2(g.x, g.z),
      mode: kind === 'header_jump' || kind === 'header_dive' ? 'behind' : 'low',
      lastHead: -1,
    };
    const aStart = Math.max(t0, tQ - T.H_A_LEAD);
    const aEnd = Math.min(tEnd, tg + T.H_A_POST);
    const bStart = Math.max(t0, tS - T.H_B_PRE);
    // B: the low angle stays on the striker until he has landed; behind the header it runs to the net
    const bEnd = Math.min(tEnd, this.hy.mode === 'low' ? Math.max(tS + T.H_B_LAND, tg) : tg + T.H_B_POST);
    if (aEnd - aStart < 0.3 || bEnd - bStart < 0.15) {
      this.hy = null;
      return false;
    }
    this.shots = [
      { id: 'hyperSide', label: t('Z boku'), t0: aStart, t1: aEnd },
      { id: 'hyperClose', label: t('Super zwolnienie'), t0: bStart, t1: bEnd },
    ];
    // progress bar: integrate the speed curves
    let real = 0;
    const dt = 1 / 240;
    for (const s of this.shots) for (let h = s.t0; h < s.t1; h += dt) real += dt / Math.max(this._speedAt(s, h), 0.02);
    this.totalReal = real;
    return true;
  }

  _enter(phase, t = 0) {
    this.phase = phase;
    this.t = t;
  }

  _begin() {
    this.skipRequested = false;
    this.playT = 0;
    this.shotIdx = -1;
    this.replays++;
    this._enter('in');
    this.hud.setWipe(0);
  }

  /** Under the wipe: hand the screen from the celebration to the replay. */
  _cutIn() {
    const w = this.world;
    this.celebrations?.cancel?.();
    this.onStart?.();
    w.hideDecor = true;
    w.postfx?.setGrade({ saturation: 0.9, tint: [0.97, 1.0, 1.05] }, { rate: 8 });
    w.postfx?.setFocus(this._focus, 0.75);
    w.cameraController?.setCinematic(this.cam);
    const hy = this.hy;
    if (hy) {
      this.hud.setTitle(t('{name} — powtórka', { name: HYPER_NAMES[hy.clip.kind] || t('Hiper strzał') }), 'hyper');
      // the striker: re-posed from the recorded sequence (after the procedural animator each frame)
      const v = w.playerById?.get(hy.clip.receiverId) || null;
      this._hyVisual = v;
      this._hyPosed = false;
      if (v) v.poseOverride = this._hyPoseFn;
      this._hyFx = this.hyper?.lendFx?.(true) || null;
      if (this._hyFx) this._hyFx.trailGain = T.H_TRAIL_GAIN;
    } else {
      this.hud.setTitle(t('Powtórka'));
    }
    this.hud.show(this.engine?.input);
    this._consumeActions();
    this._startShot(0);
    this._enter('play', this.t - T.WIPE_SEC * 0.5); // the wipe keeps running: 'play' clock 0 = cover point
  }

  _startShot(i) {
    this.shotIdx = i;
    const s = this.shots[i];
    this.head = s.t0;
    this._shotT = 0;
    this._snapCam = true;
    this._snapVisuals = true;
    this.hud.setAngle(s.label);
    if (i > 0) {
      // TV cut between angles: a quick flash
      this.world.postfx?.pulse('flash', 0.55);
      this.world.postfx?.pulse('cut', 1);
    }
    this._clearBallTrail();
    // a net the shot tore: whole again while the angle runs up to the shot (the hyper angle tears it again)
    this.world.stadium?.setNetTearHidden?.(true);
    if (this.hy) {
      this.hy.lastHead = -1;
      this._hyFx?.clear();
    }
  }

  _speedAt(shot, head) {
    if (shot.id === 'behind') return 1;
    const hy = this.hy;
    if (shot.id === 'hyperSide') {
      // near real speed; eases down from the run-in through the contact, back up as the ball flies
      const k = smoothstep(hy.tC - 0.12, hy.tC + 0.08, head) * (1 - smoothstep(hy.tS + 0.04, hy.tS + 0.22, head));
      return lerp(1, T.H_A_SLOW, k);
    }
    if (shot.id === 'hyperClose') {
      const base = lerp(T.H_B_ENTRY, T.H_B_SLOW, smoothstep(shot.t0, shot.t0 + T.H_B_RAMP, head));
      const x = (head - hy.tS) / T.H_B_HIT_W;
      return lerp(base, T.H_B_HIT, Math.exp(-x * x));
    }
    const e = smoothstep(shot.t0, shot.t0 + T.B_RAMP, head);
    return lerp(T.B_ENTRY_SPEED, T.SLOW, e);
  }

  _advance(real) {
    const s = this.shots[this.shotIdx];
    if (!s) return;
    const speed = this._speedAt(s, this.head);
    this.timeScale = speed;
    if (this.phase === 'out') {
      this.head = Math.min(s.t1, this.head + real * speed);
      return;
    }
    const headBefore = this.head;
    this.head += real * speed;
    // the ball hits the net again in this angle: ripple it (and tear it again if the shot tore it)
    if (!this.hy && this.goalPos && headBefore < this.tg && this.head >= this.tg) {
      const D = this.sign;
      const torn = this.world.stadium?.goals?.some((g) => g.tear);
      this.world.stadium?.triggerNetRipple?.(D > 0 ? 'right' : 'left', this.goalPos, torn ? 2.4 : 1.2, { tear: 'replay' });
    }
    this.playT += real;
    this._shotT += real;
    this.hud.setProgress(this.playT / Math.max(this.totalReal, 0.1));
    if (this.skipRequested && this.playT >= T.SKIP_GRACE) {
      this._enter('out');
      return;
    }
    if (this.head >= s.t1) {
      if (this.shotIdx + 1 < this.shots.length) this._startShot(this.shotIdx + 1);
      else {
        this.head = s.t1;
        this._enter('out');
      }
    }
  }

  /** Back to the live match (under the wipe); the engine runs again from the next update. */
  _restore() {
    const w = this.world;
    w.hideDecor = false;
    w.cameraController?.setCinematic(null);
    w.postfx?.setFocus(null);
    w.postfx?.setGrade(null, { rate: 8 });
    w.postfx?.pulse('cut', 1);
    this.hud.hide();
    this.timeScale = 1;
    this._snapVisuals = false;
    // live poses snap back (players are teleported to the kickoff spots by the engine anyway)
    for (const v of w.playerVisuals || []) v.hasSynced = false;
    this._clearBallTrail();
    this._endHyper();
    w.stadium?.setNetTearHidden?.(false);
    this.hud.setTitle(t('Powtórka'));
    this.shots = [];
    this.shotIdx = -1;
    this.skipRequested = false;
    this._consumeActions();
  }

  _snapTo(snap) {
    const w = this.world;
    for (const p of snap.players) {
      const v = w.playerById?.get(p.id);
      if (!v) continue;
      v.hasSynced = false;
      if (Number.isFinite(p.yaw)) {
        v.curYaw = p.yaw;
        if (v.yawGroup) v.yawGroup.rotation.y = p.yaw;
      }
    }
    const bv = w.ballVisual;
    if (bv) bv.hasPrev = false;
  }

  _clearBallTrail() {
    const bv = this.world.ballVisual;
    if (bv?.trailSamples) bv.trailSamples.length = 0;
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------
  _updateCamera(dt) {
    const s = this.shots[this.shotIdx];
    if (!s) return;
    if (this.hy) {
      this._hyperCamera(s, dt);
      return;
    }
    const rec = this.rec;
    const head = this.head;
    const sign = this.sign;
    const real = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    const aspect = this.world.cameraController?.camera?.aspect || 16 / 9;

    // anticipating ball path: weighted average around the play head (the whole clip is known)
    const ball = rec.ballAt(head, this._v);
    const ahead = rec.ballAt(Math.min(head + 0.35, rec.newest), this._v2);
    const behind = rec.ballAt(Math.max(head - 0.2, rec.oldest), this._v3);
    const lookX = ball.x * 0.45 + ahead.x * 0.33 + behind.x * 0.22;
    const lookZ = ball.z * 0.45 + ahead.z * 0.33 + behind.z * 0.22;
    const lookY = ball.y * 0.45 + ahead.y * 0.33 + behind.y * 0.22;
    this._focus.copy(ball);

    const wantPos = this._wantPos;
    const wantLook = this._wantLook;
    let fov;
    let rate;
    if (s.id === 'behind') {
      // low, locked off behind the net; pans with the play, the net soft in the foreground
      const camX = sign * (HL + PITCH.GOAL_DEPTH + T.A_BEHIND);
      const z0 = clamp(this.goalPos.z * 0.35, -1.8, 1.8);
      wantPos.set(camX, T.A_HEIGHT, z0 + clamp(lookZ * 0.06, -0.8, 0.8));
      // never look back over the goal line: keep the view out on the pitch as the ball comes in
      const lx = sign > 0 ? Math.min(lookX, HL - 3) : Math.max(lookX, -HL + 3);
      wantLook.set(lx, clamp(lookY * 0.6 + 0.55, 0.7, 2.6), lookZ);
      const d = Math.max(4, Math.hypot(wantLook.x - wantPos.x, wantLook.z - wantPos.z));
      const width = 8.5 + 0.38 * d; // more context when the play is far away
      const hfov = 2 * Math.atan(width / 2 / d);
      fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect));
      fov = clamp(fov, 19, 46);
      rate = 3.2;
    } else {
      // reverse side, beyond the far touchline: tracks the shot in slow motion with a slow push in
      const rev = -(this.world.cameraController?.side ?? -1);
      const sp = this.shotPos;
      const gp = this.goalPos;
      const midX = (sp.x + gp.x) * 0.5;
      const prog = clamp((head - s.t0) / Math.max(s.t1 - s.t0, 0.1), 0, 1);
      const camX = midX - sign * 3 + (ball.x - midX) * 0.35;
      wantPos.set(clamp(camX, -HL + 2, HL - 2), T.B_HEIGHT - prog * 0.5, rev * (PITCH.HALF_WIDTH + T.B_OFFSET));
      wantLook.set(lerp(lookX, gp.x, 0.28), clamp(lerp(lookY, 1.3, 0.5), 0.8, 2.4), lerp(lookZ, gp.z, 0.28));
      const d = Math.max(6, Math.hypot(wantLook.x - wantPos.x, wantLook.z - wantPos.z));
      const span = Math.hypot(sp.x - gp.x, sp.z - gp.z);
      const width = clamp(span * 0.8 + 8, 11, 24) * lerp(1, 0.82, smoothstep(0.2, 1, prog));
      const hfov = 2 * Math.atan(width / 2 / d);
      fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect)), 14, 40);
      rate = 4;
    }

    const cam = this.cam;
    if (this._snapCam) {
      this._snapCam = false;
      cam.position.copy(wantPos);
      cam.lookAt.copy(wantLook);
      cam.fov = fov;
    } else {
      const a = damp(rate, real);
      cam.position.lerp(wantPos, a);
      cam.lookAt.lerp(wantLook, damp(rate * 1.6, real));
      cam.fov += (fov - cam.fov) * damp(2.5, real);
    }
  }

  // -------------------------------------------------------------------------
  // HIPER STRZAŁ replay
  // -------------------------------------------------------------------------
  _fovFor(width, d, aspect, lo, hi) {
    const hfov = 2 * Math.atan(width / 2 / Math.max(d, 1));
    return clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect)), lo, hi);
  }

  _hyperCamera(s, dt) {
    const hy = this.hy;
    const rec = this.rec;
    const head = this.head;
    const D = this.sign;
    const real = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    const aspect = this.world.cameraController?.camera?.aspect || 16 / 9;
    const side = this.world.cameraController?.side ?? -1;
    const M = this.shotPos; // contact point
    const G = this.goalPos; // where the ball crossed the line
    const g = hy.g; // (x, z) toward the goal at the contact
    const ball = rec.ballAt(head, this._v);
    const ahead = rec.ballAt(Math.min(head + 0.12, rec.newest), this._v2);
    this._focus.copy(ball);
    const wantPos = this._wantPos;
    const wantLook = this._wantLook;
    let fov;
    let rate;
    let lookRate;
    if (s.id === 'hyperSide') {
      // low on the near touchline, side-on: the cross comes in, the frame tightens on the striker for
      // the take-off and contact, then opens up to take in the ball hitting the net
      const behind = rec.ballAt(Math.max(head - 0.25, rec.oldest), this._v3);
      const bx = ball.x * 0.5 + ahead.x * 0.3 + behind.x * 0.2;
      const bz = ball.z * 0.5 + ahead.z * 0.3 + behind.z * 0.2;
      const post = smoothstep(hy.tS, hy.tS + 0.25, head);
      const pre = smoothstep(hy.tQ - 0.3, hy.tC, head) * (1 - post);
      let fx = lerp(bx, M.x, pre * 0.8);
      let fz = lerp(bz, M.z, pre * 0.8);
      fx = lerp(fx, (M.x + G.x) * 0.5, post);
      fz = lerp(fz, (M.z + G.z) * 0.5, post);
      let fy = lerp(clamp(ball.y * 0.4 + 0.9, 0.9, 2.2), clamp(M.y * 0.6 + 0.2, 0.9, 2), pre);
      fy = lerp(fy, 1.35, post);
      wantPos.set(clamp(fx - D * 1.2, -HL - 1, HL + 1), T.H_A_HEIGHT, side * (PITCH.HALF_WIDTH + T.H_A_OFFSET));
      wantLook.set(fx, fy, fz);
      const d = Math.hypot(wantLook.x - wantPos.x, wantLook.z - wantPos.z);
      const spanPre = Math.hypot(ball.x - M.x, ball.z - M.z) * (1 - pre * 0.5) + 8 - pre * 1.5;
      const spanPost = Math.hypot(G.x - M.x, G.z - M.z) + 8;
      fov = this._fovFor(clamp(lerp(spanPre, spanPost, post), 9, 28), d, aspect, 9, 40);
      rate = 3;
      lookRate = 4.5;
    } else {
      // close, super slow motion: low looking up at the acrobatic contact, or behind the header,
      // then the camera turns to follow the ball into the net
      const px = -g.y;
      let pz = g.x;
      let pxx = px;
      if (pz * side < 0) {
        pxx = -px;
        pz = -pz;
      }
      const low = hy.mode === 'low';
      const post = smoothstep(hy.tS, hy.tS + (low ? 0.45 : 0.3), head);
      const ay = clamp(ahead.y, 0.6, 2.4);
      if (low) {
        // stays on the striker: the ball rockets out of frame with its trail, he falls and lands
        // (a whip pan after a 29 m/s ball would only smear); the side angle already showed the net
        const fwd = 0.9 + 0.7 * post;
        const fol = post * 0.3;
        const dist = 3.3 + 0.7 * post;
        wantPos.set(M.x + pxx * dist + g.x * fwd, 0.42 + 0.3 * post, M.z + pz * dist + g.y * fwd);
        wantLook.set(lerp(M.x - g.x * 0.25, ahead.x, fol), lerp(M.y * 0.8, Math.min(ay, M.y * 0.8), fol) - 0.45 * post, lerp(M.z - g.y * 0.25, ahead.z, fol));
        // …and keeps him in frame as he falls and lands (posed root from the last frame)
        const sv = this._hyVisual?.root?.position;
        if (sv && post > 0) wantLook.lerp(this._v3.set(sv.x, 0.75, sv.z), post * 0.6);
        if (sv && post > 0.3) this._focus.set(sv.x, 0.8, sv.z); // depth of field on him, not the gone ball
        fov = lerp(46, 50, post);
      } else {
        // a diving header flies on toward the goal: keep the camera back (never through the striker)
        const dive = hy.clip.kind === 'header_dive';
        // (the body lies out flat behind the head: from higher up and further back, looking down the dive)
        const back = dive ? 4.9 - 0.5 * post : 3.1 - 1.0 * post;
        const off = dive ? 2.0 : 1.15;
        wantPos.set(M.x - g.x * back + pxx * off, M.y + (dive ? 1.25 : 0.3) - 0.25 * post, M.z - g.y * back + pz * off);
        wantLook.set(lerp(M.x + g.x * 2, ahead.x, post * 0.8), lerp(M.y * 0.75 + 0.4, ay, post * 0.8), lerp(M.z + g.y * 2, ahead.z, post * 0.8));
        fov = lerp(44, 38, post);
      }
      rate = 5;
      lookRate = 7;
    }
    const cam = this.cam;
    cam.roll = 0;
    if (this._snapCam) {
      this._snapCam = false;
      cam.position.copy(wantPos);
      cam.lookAt.copy(wantLook);
      cam.fov = fov;
    } else {
      cam.position.lerp(wantPos, damp(rate, real));
      cam.lookAt.lerp(wantLook, damp(lookRate, real));
      cam.fov += (fov - cam.fov) * damp(3, real);
    }
  }

  /** Per frame while a hyper replay shows: play-head events, borrowed FX, occluders. */
  _updateHyperView(snap, dt) {
    const hy = this.hy;
    const f = this._hyF;
    const fx = this._hyFx;
    const head = this.head;
    const mine = f[6] === hy.clip.seq;
    const b = snap.ball?.pos || null;
    this._hyBall = b;
    const bp = b ? this._ballV.set(b.x, b.y, b.z) : null;
    // events crossed by the play head this frame (it only moves forward within an angle)
    const prev = hy.lastHead;
    if (prev >= 0 && prev < hy.tS && head >= hy.tS && fx) {
      const n = this._v.subVectors(this.cam.position, this.shotPos);
      fx.ring(this.shotPos, n, { from: 0.2, to: 1.5, dur: 0.42, color: RING_WHITE });
      fx.ring(this.shotPos, n, { from: 0.2, to: 2.1, dur: 0.58, color: RING_GOLD, delay: 0.03 });
      this.world.postfx?.pulse('flash', 0.22);
    }
    if (prev >= 0 && prev < hy.tg && head >= hy.tg) {
      const D = this.sign;
      this.world.stadium?.triggerNetRipple?.(D > 0 ? 'right' : 'left', { x: D * (HL + PITCH.GOAL_DEPTH), y: this.goalPos.y, z: this.goalPos.z }, 2.2, { tear: 'replay' });
    }
    hy.lastHead = head;
    if (fx) {
      const trail = mine && f[4] > 0.5;
      if (trail && !fx.trailOn && bp) fx.startTrail(bp);
      else if (!trail && fx.trailOn) fx.stopTrail();
      fx.setIgnite(mine ? f[5] * T.H_IGNITE : 0);
      fx.update(dt, dt * this.timeScale, bp);
    }
    this._hideOccluders(this.cam.position, this.cam.lookAt, snap);
  }

  /** Hide anyone (but the striker / keepers) standing between the replay camera and what it frames. */
  _hideOccluders(from, to, snap) {
    for (const v of this._hidden) if (v.root) v.root.visible = true;
    this._hidden.length = 0;
    const map = this.world.playerById;
    if (!map || !snap?.players) return;
    const vx = to.x - from.x;
    const vz = to.z - from.z;
    const vv = vx * vx + vz * vz || 1;
    const len = Math.sqrt(vv);
    const rid = this.hy?.clip.receiverId;
    const wide = this.shots[this.shotIdx]?.id === 'hyperClose' ? 1.35 : 0.9; // close camera: a wider corridor
    for (const p of snap.players) {
      if (p.id === rid || p.isGK || p.hidden || !p.pos) continue;
      const t = ((p.pos.x - from.x) * vx + (p.pos.z - from.z) * vz) / vv;
      const d = Math.hypot(from.x + vx * t - p.pos.x, from.z + vz * t - p.pos.z);
      const near = Math.hypot(p.pos.x - from.x, p.pos.z - from.z) < 2.2; // right at the lens
      if (!near && (t < 0 || t > 0.9 || d > wide + 0.06 * len * t)) continue;
      const v = map.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  /** poseOverride of the striker during a hyper replay (runs after the procedural animator). */
  _poseHyperStriker(v) {
    const hy = this.hy;
    const f = this._hyF;
    const stage = hy && f[6] === hy.clip.seq ? f[0] : 0;
    if ((stage === 2 || stage === 3) && this.hyper?.poseReplay(v, hy.clip, stage, f[1], f[2], f[3], this._hyBall)) {
      this._hyPosed = true;
      return;
    }
    if (this._hyPosed) {
      // back to the procedural animator (it eases on from the hand-back values the pose left)
      this._hyPosed = false;
      v.bodyPivot.rotation.y = 0;
      v.bodyPivot.position.x = 0;
      v.bodyPivot.position.z = 0;
    }
  }

  _endHyper() {
    for (const v of this._hidden) if (v.root) v.root.visible = true;
    this._hidden.length = 0;
    const v = this._hyVisual;
    if (v) {
      if (v.poseOverride === this._hyPoseFn) v.poseOverride = null;
      v.bodyPivot.rotation.y = 0;
      v.bodyPivot.position.x = 0;
      v.bodyPivot.position.z = 0;
    }
    this._hyVisual = null;
    this._hyPosed = false;
    this._hyBall = null;
    if (this._hyFx) {
      this._hyFx.trailGain = 1;
      this.hyper?.lendFx?.(false);
      this._hyFx = null;
    }
    this.hy = null;
    this._hyF.fill(0);
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  skip() {
    if (this.phase === 'in' || this.phase === 'play') this.skipRequested = true;
    return this.skipRequested;
  }

  /** main.js: Esc / P / Start while a replay runs skips it instead of pausing. */
  handlePauseRequest() {
    if (!this.holding || this.engine?.paused) return false;
    this.skip();
    return true;
  }

  _consumeActions() {
    const p = this.engine?.input?.pending;
    if (!p) return;
    p.shootPressed = false;
    p.shootReleased = false;
    p.passPressed = false;
    p.lobPressed = false;
    p.throughPressed = false;
    p.switchPressed = false;
  }

  _readSkipInput() {
    const p = this.engine?.input?.pending;
    if (!p) return;
    const pressed = p.shootPressed || p.passPressed || p.lobPressed || p.throughPressed;
    this._consumeActions();
    if (pressed && this.phase === 'play') this.skip();
  }

  _onKeyDown(e) {
    if (!this.holding) return;
    const code = e.code || '';
    const isSkip =
      code === 'Space' || code === 'Enter' || code === 'NumpadEnter' || code === 'Escape' || code === 'KeyD' || code === 'KeyS';
    if (!isSkip) return;
    if (this.engine?.paused) return; // the pause menu owns the keys
    // keep the key away from the match input / pause toggle while the replay owns the screen
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (this.engine?.input) this.engine.input.lastInputSource = 'keyboard';
    this.skip();
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------
  /** Abort without side effects (rematch, back to the draft). */
  cancel() {
    if (this.phase === 'play' || this.phase === 'out' || (this.phase === 'in' && this.world.hideDecor)) this._restore();
    else this.hud.hide();
    this.hud.setWipe(1);
    this.phase = 'idle';
    this.t = 0;
    this.timeScale = 1;
    this.goal = null;
    this.rec.clear();
    this.prevPhase = null;
  }

  dispose() {
    this.cancel();
    window.removeEventListener('keydown', this._onKeyDown, true);
    this.hud.dispose();
    if (window.__replay === this) delete window.__replay;
  }
}
