// TABLICA DOLICZONEGO CZASU: the fourth official's LED board at the halfway line, by the technical areas.
// When a half runs into added time the board is lifted up on its handle, the "+N" blinks for a moment and
// it swings slowly from side to side so both ends of the ground see it; after a few seconds it goes down.
//
// Presentation only, read from the match state the scene already gets (offline engine snapshot and online
// snapshot alike: phase, half, stoppageSec, score), so nothing new crosses the network and the match is
// never touched. N (the added minutes on the board) comes from what happened in the half: 1 + the goals
// scored in it, at most STOPPAGE_BOARD.MAX_MIN.
//
// attachStoppageBoard({ world }) wraps world.syncState / dispose (like attachCoach), so world.js stays as it
// is. perfTier.js: a smaller canvas on LOW_END, never any shadows. Hidden under film / replay cameras
// (world.hideDecor, a cinematic camera) and in the menus.
import * as THREE from 'three';
import { isLowEnd } from './perfTier.js';
import { t } from '../i18n.js';
import { eraOfWorld, showsStoppageBoard } from '../game/retroEra.js';

export const STOPPAGE_BOARD = Object.freeze({
  X: 0, // the halfway line...
  Z: -20.25, // ...in front of the technical areas (coach.js COACH_TUNING.Z = -20.55)
  UP_Y: 2.05, // board centre held up
  DOWN_Y: 0.35, // board centre before it is lifted (below the LED boards' top: out of sight)
  RISE_SEC: 0.55,
  HOLD_SEC: 7.5, // held up this long
  BLINK_SEC: 2.4, // the number blinks this long after it is up
  BLINK_HZ: 2.6,
  SWING: 0.55, // rad either way: shown to both ends
  SWING_HZ: 0.16,
  W: 1.2, // board size (m)
  H: 0.68,
  MAX_MIN: 6,
});

const S = STOPPAGE_BOARD;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (x) => {
  const k = clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};

/** Minutes on the board for a half: 1 + the goals scored in it (at most MAX_MIN). */
export function addedMinutes(goalsInHalf = 0) {
  return clamp(1 + Math.max(0, Math.round(goalsInHalf || 0)), 1, S.MAX_MIN);
}

class StoppageBoard {
  constructor({ low = false } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'StoppageBoard';
    this.root.visible = false;
    this.root.position.set(S.X, S.DOWN_Y, S.Z);

    const cw = low ? 256 : 512;
    const ch = Math.round((cw * S.H) / S.W);
    this.canvas = document.createElement('canvas');
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    // the LED face: unlit and a touch over 1, so the post FX bloom makes it glow at night
    this.faceMat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false });
    this.faceMat.color.setScalar(1.25);
    this.caseMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.45, metalness: 0.3 });
    this.studMat = new THREE.MeshStandardMaterial({ color: 0xffd21a, roughness: 0.4, metalness: 0.1 });

    this.board = new THREE.Group();
    this.root.add(this.board);
    const depth = 0.08;
    const box = new THREE.Mesh(new THREE.BoxGeometry(S.W + 0.08, S.H + 0.08, depth), this.caseMat);
    this.board.add(box);
    const faceGeo = new THREE.PlaneGeometry(S.W, S.H);
    const front = new THREE.Mesh(faceGeo, this.faceMat);
    front.position.z = depth / 2 + 0.002;
    const back = new THREE.Mesh(faceGeo, this.faceMat);
    back.position.z = -depth / 2 - 0.002;
    back.rotation.y = Math.PI; // reads the right way round from behind too
    this.board.add(front, back);
    // LEGO touch: yellow studs along the top edge, a handle under it
    const studGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14);
    for (let i = 0; i < 4; i++) {
      const stud = new THREE.Mesh(studGeo, this.studMat);
      stud.position.set(-S.W / 2 + 0.2 + i * ((S.W - 0.4) / 3), S.H / 2 + 0.07, 0);
      this.board.add(stud);
    }
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 10), this.caseMat);
    handle.position.y = -S.H / 2 - 0.3;
    this.board.add(handle);
    this._geos = [box.geometry, faceGeo, studGeo, handle.geometry];

    this.minutes = 0;
    this.t = -1; // < 0: down and hidden
    this.lit = -1;
    this.half = null;
    this.goalsAtHalf = null;
    this.prevStoppage = 0;
  }

  /** The LED face: "+N" in green dots, "MIN" under it. on: lit / dimmed (blink). */
  _draw(n, on) {
    const g = this.canvas.getContext('2d');
    const W = this.canvas.width;
    const H = this.canvas.height;
    const u = W / 512;
    g.fillStyle = '#04060b';
    g.fillRect(0, 0, W, H);
    const ink = on ? '#4dff6e' : '#15461f';
    g.save();
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${Math.round(196 * u)}px "Archivo", "Arial Black", Arial, sans-serif`;
    g.fillText(`+${n}`, W / 2, H * 0.43);
    g.font = `800 ${Math.round(44 * u)}px "Archivo", "Arial Black", Arial, sans-serif`;
    g.fillStyle = on ? '#ffffff' : '#3a3f4a';
    g.fillText(t('MIN'), W / 2, H * 0.84);
    g.restore();
    // LED dot grid over it: dark gaps between the pixels
    g.fillStyle = 'rgba(0, 0, 0, 0.42)';
    const step = Math.max(3, Math.round(6 * u));
    for (let y = 0; y < H; y += step) g.fillRect(0, y, W, Math.max(1, step * 0.3));
    for (let x = 0; x < W; x += step) g.fillRect(x, 0, Math.max(1, step * 0.3), H);
    this.tex.needsUpdate = true;
  }

  /** Lift the board with N minutes on it. */
  raise(n) {
    this.minutes = n;
    this.t = 0;
    this.lit = -1;
    this.root.visible = true;
  }

  hide() {
    this.t = -1;
    this.root.visible = false;
    this.root.position.y = S.DOWN_Y;
  }

  /** Per frame: the match state (null in the menus), the scene step, hidden under film cameras. */
  update(state, step, { hidden = false } = {}) {
    if (!state) {
      this.hide();
      this.half = null;
      this.goalsAtHalf = null;
      this.prevStoppage = 0;
      return;
    }
    const goals = (state.score?.red || 0) + (state.score?.blue || 0);
    // a new half (or a new match): the goals so far are the half's baseline
    if (state.half !== this.half || this.goalsAtHalf == null || goals < this.goalsAtHalf) {
      this.half = state.half;
      this.goalsAtHalf = goals;
    }
    const stop = Number(state.stoppageSec) || 0;
    // the moment the half runs into added time (live play only; extra time has none)
    if (stop > 0 && this.prevStoppage <= 0 && state.phase === 'playing' && (state.half || 1) <= 2) {
      this.raise(addedMinutes(goals - this.goalsAtHalf));
    }
    this.prevStoppage = stop;
    if (this.t < 0) return;
    if (state.phase === 'halftime' || state.phase === 'fulltime' || state.phase === 'idle') {
      // the whistle: it comes down at once
      this.t = Math.max(this.t, S.RISE_SEC + S.HOLD_SEC);
    }
    this.t += Math.max(0, step);
    const end = S.RISE_SEC * 2 + S.HOLD_SEC;
    if (this.t >= end) {
      this.hide();
      return;
    }
    const up = this.t < S.RISE_SEC ? smooth(this.t / S.RISE_SEC) : this.t > S.RISE_SEC + S.HOLD_SEC ? 1 - smooth((this.t - S.RISE_SEC - S.HOLD_SEC) / S.RISE_SEC) : 1;
    this.root.position.y = S.DOWN_Y + (S.UP_Y - S.DOWN_Y) * up;
    // swings slowly towards one end, then the other (the face looks at the pitch, +z)
    this.root.rotation.y = Math.sin(this.t * Math.PI * 2 * S.SWING_HZ) * S.SWING * up;
    this.board.rotation.z = Math.sin(this.t * 2.3) * 0.03 * up; // a held board is never quite still
    const held = this.t - S.RISE_SEC;
    const on = held < 0 || held > S.BLINK_SEC ? 1 : Math.floor(held * S.BLINK_HZ * 2) % 2 === 0 ? 1 : 0;
    if (on !== this.lit) {
      this.lit = on;
      this._draw(this.minutes, Boolean(on));
    }
    this.root.visible = !hidden;
  }

  dispose() {
    this.root.removeFromParent();
    for (const geo of this._geos) geo.dispose();
    this.tex.dispose();
    this.faceMat.dispose();
    this.caseMat.dispose();
    this.studMat.dispose();
  }
}

/** Wraps world.syncState / dispose: the board rides on the match state the scene already gets. */
export function attachStoppageBoard({ world } = {}) {
  if (!world) return null;
  const board = new StoppageBoard({ low: isLowEnd() });
  (world.matchGroup || world.scene)?.add(board.root);

  const sync = world.syncState;
  world.syncState = function stoppageSync(matchState, dt = 0.016, ...rest) {
    try {
      // (MECZE Z KRONIKI: no lit board for added time in 1932 or 1979, retroEra.js)
      if (!matchState || this.draftMode || !showsStoppageBoard(eraOfWorld(this))) board.update(null, 0);
      else {
        const ts = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0, 1) : 1;
        const step = this.frozen ? 0 : clamp(dt || 0.016, 0, 0.05) * ts;
        board.update(matchState, step, { hidden: Boolean(this.hideDecor) || Boolean(this.cameraController?.cinematic) });
      }
    } catch (err) {
      console.warn('[stoppageBoard]', err);
    }
    return sync.call(this, matchState, dt, ...rest);
  };
  const dispose = world.dispose;
  world.dispose = function stoppageDispose(...args) {
    board.dispose();
    return dispose?.apply(this, args);
  };
  world.stoppageBoard = board;
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') window.__stoppageBoard = board;
  return board;
}
