// KOŃCÓWKA NA STYKU — the tension of a close finish, as PRESENTATION ONLY.
//
// In the last CLOSING_TENSION.WINDOW_SEC of a match (the end of the 2nd half and its added time, the end of
// a golden-goal extra-time period) with the score level or one goal apart, this device:
//   1. breathes a dark vignette in at the screen edges (matchHud.setTension),
//   2. plays a heartbeat (audio.js playHeartbeat) that quickens and swells while the ball is in a
//      penalty area,
//   3. eases the match camera in (ZOOM_CALM of ZOOM anywhere, all of it ≈10 % while the play is in a penalty
//      area; camera.js setTensionZoom),
//   4. pulses a light rhythmic rumble / buzz with the heartbeat (haptics.js tensionPulse).
//
// It READS ONLY the current frame's state — clock, half, added time, score, phase and the ball's position —
// and writes nothing back: no engine field, no input, no random draw (Math.random is never called here), so
// the physics, the AI, the odds of a goal and the online server are exactly as without it
// (scripts/sim_closing_tension.mjs runs seeded matches with and without it and compares every frame).
//
// Settings: "Końcówka na styku" on / off in the pause menu (localStorage 'hwg-closing-tension', on by
// default). perfTier.js: on LOW_END the vignette does not breathe (a static edge, fewer repaints).
import { PITCH } from './constants.js';

export const CLOSING_TENSION = Object.freeze({
  WINDOW_SEC: 25, // the last this many seconds of the match
  MAX_DIFF: 1, // level or one goal apart
  GOLDEN_GOAL_PERIOD_SEC: 60, // = matchEngine.js GOLDEN_GOAL_PERIOD_SEC (golden-goal extra-time period)
  BPM_CALM: 66, // heartbeat out of the boxes...
  BPM_BOX: 92, // ...and with the ball in a penalty area
  BEAT_VOL_CALM: 0.3, // (audio.js playHeartbeat: a thump with a knock on top, audible on laptop / phone speakers)
  BEAT_VOL_BOX: 0.5,
  ZOOM: 0.1, // camera: FOV narrowed by this share (≈ 10 % closer) with the play in a penalty area...
  ZOOM_CALM: 0.35, // ...and this part of it anywhere else (a slow push in from the first second)
  FADE_IN: 1.6, // s: the effect eases in / out (no hard cut)
  FADE_OUT: 0.8,
  BOX_RATE: 2.2, // 1/s: how fast "in the box" follows the ball
  STORAGE_KEY: 'hwg-closing-tension',
});

const C = CLOSING_TENSION;
const LIVE = new Set(['playing', 'set_piece']);

export function readTensionEnabled() {
  try {
    return localStorage.getItem(C.STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeTensionEnabled(on) {
  try {
    localStorage.setItem(C.STORAGE_KEY, on ? '1' : '0');
  } catch {
    /* private mode: on for this session only */
  }
}

/**
 * Seconds of the match left for the tension window, or null when this is not the end of a match: the 2nd
 * half (0 once it is in added time) or a golden-goal extra-time period. Pure: reads the state only.
 */
export function closingSecondsLeft(state) {
  if (!state) return null;
  const half = Number(state.half) || 1;
  const hd = Number(state.halfDurationSec) || 0;
  const clock = Number(state.clockSec) || 0;
  if (hd <= 0 || state.shootout) return null;
  if (half === 2) return Math.max(0, hd * 2 - clock);
  if (half >= 3 && state.goldenGoal) return Math.max(0, hd * 2 + C.GOLDEN_GOAL_PERIOD_SEC * (half - 2) - clock);
  return null;
}

/** Is this frame a close finish? (last WINDOW_SEC, live play, level or one goal apart) Pure. */
export function isClosingTension(state) {
  if (!state || state.paused || !LIVE.has(state.phase)) return false;
  const left = closingSecondsLeft(state);
  if (left == null || left > C.WINDOW_SEC) return false;
  const r = Number(state.score?.red) || 0;
  const b = Number(state.score?.blue) || 0;
  return Math.abs(r - b) <= C.MAX_DIFF;
}

/** The ball inside either penalty area (0 / 1). Pure. */
export function ballInBox(state) {
  const p = state?.ball?.pos;
  if (!p) return false;
  return Math.abs(p.x) >= PITCH.HALF_LENGTH - PITCH.PENALTY_DEPTH && Math.abs(p.z) <= PITCH.PENALTY_HALF_WIDTH;
}

export class ClosingTension {
  /**
   * @param {object} o
   * @param {object} [o.audio] audio.js (playHeartbeat)
   * @param {object} [o.hud] matchHud.js (setTension)
   * @param {() => object | null} [o.getCamera] the StadiumCameraController (setTensionZoom)
   * @param {(level: number) => void} [o.onBeat] a heartbeat landed (haptics)
   * @param {boolean} [o.lowEnd] perfTier.js LOW_END: a static vignette
   */
  constructor({ audio = null, hud = null, getCamera = null, onBeat = null, lowEnd = false } = {}) {
    this.audio = audio;
    this.hud = hud;
    this.getCamera = typeof getCamera === 'function' ? getCamera : () => null;
    this.onBeat = onBeat;
    this.lowEnd = Boolean(lowEnd);
    this.enabled = typeof localStorage === 'undefined' ? true : readTensionEnabled();
    this.level = 0; // 0..1 eased on / off
    this.box = 0; // 0..1 eased "ball in a penalty area"
    this.active = false;
    this._beatAcc = 0;
    this._shown = -1;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') window.__tension = this;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    writeTensionEnabled(this.enabled);
    if (!this.enabled) this.reset();
    return this.enabled;
  }

  /** Off at once (new match, menus, replays). */
  reset() {
    this.level = 0;
    this.box = 0;
    this.active = false;
    this._beatAcc = 0;
    this._apply(0, 0);
  }

  /**
   * Per frame. dt = real seconds (the effect is the viewer's pulse, not the match's: it keeps its own pace in
   * slow motion; 0 while paused). opts.hold = a replay / cinematic owns the screen: fade out.
   */
  update(state, dt, { hold = false } = {}) {
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    const want = this.enabled && !hold && isClosingTension(state);
    this.active = want;
    const target = want ? 1 : 0;
    const rate = want ? 1 / C.FADE_IN : 1 / C.FADE_OUT;
    this.level = target > this.level ? Math.min(target, this.level + step * rate) : Math.max(target, this.level - step * rate);
    const inBox = want && ballInBox(state) ? 1 : 0;
    this.box += (inBox - this.box) * (1 - Math.exp(-C.BOX_RATE * step));
    if (this.level <= 0.001) {
      if (this._shown !== '0:0') this._apply(0, 0);
      this._beatAcc = 0;
      return;
    }
    // heartbeat (and the haptic pulse with it): quicker and louder with the ball in a box
    const bpm = C.BPM_CALM + (C.BPM_BOX - C.BPM_CALM) * this.box;
    this._beatAcc += (step * bpm) / 60;
    if (this._beatAcc >= 1) {
      this._beatAcc -= Math.floor(this._beatAcc);
      if (want && !state?.paused) {
        const vol = (C.BEAT_VOL_CALM + (C.BEAT_VOL_BOX - C.BEAT_VOL_CALM) * this.box) * this.level;
        this.audio?.playHeartbeat?.(vol);
        this.hud?.pulseTension?.(this.box);
        this.onBeat?.(this.box);
      }
    }
    this._apply(this.level, this.box);
  }

  _apply(level, box) {
    const shown = `${Math.round(level * 100)}:${Math.round(box * 20)}`;
    if (shown === this._shown) return;
    this._shown = shown;
    this.hud?.setTension?.(level, { box, still: this.lowEnd });
    this.getCamera()?.setTensionZoom?.(C.ZOOM * level * (C.ZOOM_CALM + (1 - C.ZOOM_CALM) * box));
  }

  dispose() {
    this.reset();
    if (typeof window !== 'undefined' && window.__tension === this) delete window.__tension;
  }
}
