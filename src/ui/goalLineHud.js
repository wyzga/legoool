// KLOCKOWE OKO JASTRZĘBIA: the TV goal-line graphic. A goal by centimetres or a ball kept out on the line
// (game/nearMiss.js GoalLineWatch measures the ball the screen shows) slides a small panel into the top-right
// corner for ~2.8 s: the side cut of the post, the white tiled line and the ball running to its measured spot
// (ui/goalLineDraw.js), then "GOL · +3 cm" / "BRAK GOLA · −12 cm" with the referee's watch beeping
// (audio.js playGoalLineBeep, the Efekty slider). The hung scoreboard (stadium.js setGoalLine) shows the same
// frame when the stadium has its Scoreboard_Main. Client only: offline and online alike, nothing is sent.
//
// main.js: handleEvent(ev, { delaySec }) for every match event; update(state, dt, { allowed, hold }) per
// frame (allowed: goalLineAllowed(); hold: pause / replay / VAR / a cinematic -> hidden and forgotten);
// reset() on a new match, half, the menu; dispose().
import './goalLine.css';
import { t } from '../i18n.js';
import { GoalLineWatch, formatLineCm } from '../game/nearMiss.js';
import { drawGoalLineCut, goalLineWord, goalLineTimeline, placeGoalLinePanel, GOAL_LINE_HUD } from './goalLineDraw.js';
import { isLowEnd } from '../scene/perfTier.js';

const G = GOAL_LINE_HUD;
// the boxes at the top right the panel goes under, the minimap (top right on phones) it goes under or beside,
// and the touch buttons at the bottom right it keeps above
const TOP_AVOID = ['.hud-icon-controls', '.tc-top'];
const BESIDE_AVOID = ['.hud-minimap-wrap'];
const BOTTOM_AVOID = ['.tc-actions'];

export class GoalLineHud {
  /**
   * @param {object} o
   * @param {object} [o.audio]  AudioManager (playGoalLineBeep)
   * @param {() => object} [o.getStadium]  the NightStadium (setGoalLine), or null
   */
  constructor({ audio = null, getStadium = null } = {}) {
    this.audio = audio;
    this.getStadium = getStadium;
    this.watch = new GoalLineWatch();
    this.lowEnd = isLowEnd();
    this.el = null;
    this.cur = null; // { v, t, beeped, drawnKey }
    this._allowed = false;
    this._onResize = () => this._layout();
  }

  get active() {
    return Boolean(this.cur);
  }

  /** A match event (online: delaySec = the interpolation delay). Ignored while the graphic is not allowed. */
  handleEvent(ev, opts = {}) {
    if (!this._allowed) return;
    this.watch.note(ev, opts);
    if (ev?.type === 'halftime' || ev?.type === 'second_half' || ev?.type === 'fulltime') this.hide();
  }

  /**
   * Per frame. state: the match state the screen shows (or null); dt: real s (the panel's animation).
   * allowed: the mode may show it (nearMiss.js goalLineAllowed); hold: hide and forget now (pause, replay...);
   * simDt: the game time of the frame (slow motion: the watch's windows are in play time), default dt.
   */
  update(state, dt, { allowed = true, hold = false, simDt = null } = {}) {
    if (!allowed) {
      if (this._allowed || this.cur) this.reset();
      this._allowed = false;
      return;
    }
    this._allowed = true;
    if (hold || !state) {
      if (this.cur) this.hide();
      this.watch.clearPending();
      return;
    }
    const held = Array.isArray(state.players) && state.players.some((p) => p?.hasBall);
    this.watch.sample(state.ball, simDt ?? dt, { held });
    const v = this.watch.poll();
    // (a goal overrules a "kept out" graphic still on screen)
    if (v && (!this.cur || (v.verdict === 'goal' && this.cur.v.verdict !== 'goal'))) this.show(v);
    if (this.cur) this._tick(dt);
  }

  show(v) {
    this._build();
    this.cur = { v, t: 0, beeped: false, drawnKey: '' };
    const el = this.el;
    const goal = v.verdict === 'goal';
    el.classList.toggle('is-goal', goal);
    el.classList.toggle('is-nogoal', !goal);
    el.classList.remove('is-revealed', 'is-out');
    this.wordEl.textContent = goalLineWord(v.verdict);
    this.cmEl.textContent = formatLineCm(v.cm);
    this.liveEl.textContent = `${goalLineWord(v.verdict)} · ${formatLineCm(v.cm)}`;
    this._layout();
    this._draw(0, 0);
    // (next frame: the slide-in transition starts from the hidden state)
    void el.offsetWidth;
    el.classList.add('is-on');
    this._board(0, 0);
  }

  _tick(dt) {
    const c = this.cur;
    c.t += Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    const tl = goalLineTimeline(c.t);
    if (tl.done) {
      this.hide();
      return;
    }
    if (tl.beep && !c.beeped) {
      c.beeped = true;
      this.el.classList.add('is-revealed');
      this.audio?.playGoalLineBeep?.(c.v.verdict === 'goal');
    }
    if (tl.out) this.el.classList.add('is-out');
    this._draw(tl.k, tl.reveal);
    this._board(tl.k, tl.reveal);
  }

  hide() {
    if (this.el) this.el.classList.remove('is-on', 'is-revealed', 'is-out');
    if (this.cur) this.getStadium?.()?.setGoalLine?.(null);
    this.cur = null;
  }

  /** New match / half / back to the menu: nothing pending, nothing shown. */
  reset() {
    this.hide();
    this.watch.reset();
  }

  dispose() {
    this.reset();
    window.removeEventListener('resize', this._onResize);
    this.el?.remove();
    this.el = null;
  }

  _build() {
    if (this.el) return;
    const el = document.createElement('div');
    el.className = 'gl-hud';
    el.innerHTML =
      '<div class="gl-head"><b class="gl-brand"></b><span class="gl-sub"></span></div>' +
      '<canvas class="gl-cut"></canvas>' +
      '<div class="gl-verdict"><b class="gl-word"></b><i class="gl-dot">·</i><span class="gl-cm"></span></div>' +
      '<span class="gl-live" role="status" aria-live="polite"></span>';
    el.querySelector('.gl-brand').textContent = t('OKO JASTRZĘBIA');
    el.querySelector('.gl-sub').textContent = t('LINIA BRAMKOWA');
    this.canvas = el.querySelector('.gl-cut');
    this.wordEl = el.querySelector('.gl-word');
    this.cmEl = el.querySelector('.gl-cm');
    this.liveEl = el.querySelector('.gl-live');
    // weak devices: a 1x canvas (it is small and redrawn only while the ball runs)
    const dpr = this.lowEnd ? 1 : Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(G.W * dpr);
    this.canvas.height = Math.round(G.CUT_H * dpr);
    this._dpr = dpr;
    this.ctx = this.canvas.getContext('2d');
    (document.getElementById('ui-root') || document.body).appendChild(el);
    this.el = el;
    window.addEventListener('resize', this._onResize);
  }

  _draw(k, reveal) {
    const c = this.cur;
    if (!c || !this.ctx) return;
    // a frame only when the picture changes (weak devices: the run in 8 steps)
    const steps = this.lowEnd ? 8 : 60;
    const key = `${Math.round(k * steps)}:${Math.round(reveal * (this.lowEnd ? 2 : 12))}`;
    if (key === c.drawnKey) return;
    c.drawnKey = key;
    const ctx = this.ctx;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    drawGoalLineCut(ctx, 0, 0, G.W, G.CUT_H, c.v, k, reveal);
  }

  _board(k, reveal) {
    const st = this.getStadium?.();
    if (!st?.setGoalLine || !this.cur) return;
    // weak devices: one still frame (the board's texture is not re-uploaded while the ball runs)
    if (this.lowEnd) st.setGoalLine({ v: this.cur.v, k: 1, reveal: 1 });
    else st.setGoalLine({ v: this.cur.v, k, reveal });
  }

  /** Top right, clear of the HUD boxes there (goalLineDraw.js placeGoalLinePanel); scaled down on short screens. */
  _layout() {
    const el = this.el;
    if (!el) return;
    const rects = (list) => list.map(visibleRect).filter(Boolean);
    const p = placeGoalLinePanel(window.innerWidth || 0, window.innerHeight || 0, {
      top: rects(TOP_AVOID),
      beside: rects(BESIDE_AVOID),
      bottom: rects(BOTTOM_AVOID),
      panelH: el.offsetHeight || 185,
    });
    el.style.setProperty('--gl-top', `${Math.round(p.top)}px`);
    el.style.setProperty('--gl-right', `${Math.round(p.right)}px`);
    el.style.setProperty('--gl-scale', p.scale.toFixed(3));
  }
}

function visibleRect(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
  return r;
}
