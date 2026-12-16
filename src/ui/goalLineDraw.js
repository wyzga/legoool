// KLOCKOWE OKO JASTRZĘBIA: the side cut of the goal line drawn on a 2D canvas. Shared by the corner panel
// (ui/goalLineHud.js) and the hung scoreboard (scene/stadium.js setGoalLine). No DOM, no CSS: a canvas
// context in, pixels out. Also the panel's timeline (goalLineTimeline), so node tests reach it.
//
// The view looks along the goal line: the pitch on the left, the goal (its net) on the right whichever end it
// was. Depth d = x·side − HALF_LENGTH (+ = into the goal). The white tiles of the line and the post sit just in
// front of the measuring plane d = 0, so "the whole ball past the line" reads as "the whole ball past the
// white": margin = the ball's trailing edge (d − R) against d = 0 (game/nearMiss.js ballLineMargin).
import { PITCH, BALL_RADIUS } from '../game/constants.js';
import { t } from '../i18n.js';
import { formatLineCm, GOAL_LINE_TUNING } from '../game/nearMiss.js';

const R = BALL_RADIUS;
const LINE_W = PITCH.POST_RADIUS * 2; // the line is as wide as the post
const H_SPAN = PITCH.GOAL_HEIGHT + 0.45; // ground to just over the bar
export const GOAL_LINE_COLORS = Object.freeze({
  goal: '#5fd48a',
  goalInk: '#06142e',
  noGoal: '#ff4d5e',
  noGoalInk: '#ffffff',
  plane: '#f5b833',
});

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// the panel's timeline (real s)
export const GOAL_LINE_HUD = Object.freeze({
  SHOW_SEC: GOAL_LINE_TUNING.SHOW_SEC,
  RUN_FROM: 0.18, // the ball runs to its spot...
  RUN_SEC: 0.68,
  REVEAL_SEC: 0.2, // ...then the bracket, the number and the beep
  OUT_SEC: 0.26, // slides out before the end
  W: 232, // CSS px
  CUT_H: 124,
  GAP: 10, // from the HUD boxes around it
});

const G = GOAL_LINE_HUD;

/** The panel's timeline at time t (s): { k (ball run 0..1), reveal (0..1), beep (due), out (sliding out), done }. */
export function goalLineTimeline(time) {
  const tt = Math.max(0, Number(time) || 0);
  const k = Math.min(1, Math.max(0, (tt - G.RUN_FROM) / G.RUN_SEC));
  const revealAt = G.RUN_FROM + G.RUN_SEC;
  const reveal = Math.min(1, Math.max(0, (tt - revealAt) / G.REVEAL_SEC));
  return { k, reveal, beep: tt >= revealAt, out: tt >= G.SHOW_SEC - G.OUT_SEC, done: tt >= G.SHOW_SEC };
}

/**
 * Where the panel goes (CSS px from the top right): under the boxes at the top right (rects in the right half),
 * under the minimap there or, when that leaves it too small (a phone in landscape), beside it; above the touch
 * buttons. boxes: { top, beside, bottom: DOMRect-like lists, panelH }. Returns { top, right, scale (0.6..1) }.
 */
export function placeGoalLinePanel(W, H, { top = [], beside = [], bottom = [], panelH = 185 } = {}) {
  const right0 = (list) => list.filter((r) => r.left >= W * 0.5);
  let t0 = 16;
  let r0 = 16;
  for (const r of right0(top)) {
    t0 = Math.max(t0, r.bottom + G.GAP);
    r0 = Math.max(r0, W - r.right);
  }
  const fit = (tp, rt) => {
    let bt = H - 12;
    for (const r of bottom) if (r.right > W - rt - G.W && r.left < W - rt) bt = Math.min(bt, r.top - G.GAP);
    const scale = Math.max(0.6, Math.min(1, (bt - tp) / panelH, (W * 0.42) / G.W));
    return { top: tp, right: rt, scale };
  };
  const side = right0(beside);
  if (!side.length) return fit(t0, r0);
  const under = fit(Math.max(t0, ...side.map((r) => r.bottom + G.GAP)), r0);
  const by = fit(t0, Math.max(r0, ...side.map((r) => W - r.left + G.GAP)));
  return by.scale > under.scale + 0.05 ? by : under;
}

const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);

/** "GOL" / "BRAK GOLA" (EN: GOAL / NO GOAL). */
export function goalLineWord(verdict) {
  return verdict === 'goal' ? t('GOL') : t('BRAK GOLA');
}

/**
 * Draw the cut into (x0, y0, w, h). v: { verdict, cm, margin (game units), y (ball centre height) }.
 * k: 0..1 the ball's run to the measured spot; reveal: 0..1 the measuring bracket and its number.
 */
export function drawGoalLineCut(ctx, x0, y0, w, h, v, k = 1, reveal = 1) {
  const goal = v?.verdict === 'goal';
  const accent = goal ? GOAL_LINE_COLORS.goal : GOAL_LINE_COLORS.noGoal;
  const groundH = Math.max(6, h * 0.075);
  const s = Math.min((h - groundH) / H_SPAN, w / 4.6); // px per game unit
  const lineX = x0 + w * 0.56; // d = 0 on screen
  const gy = y0 + h - groundH; // top of the ground
  const X = (d) => lineX + d * s;
  const Y = (y) => gy - y * s;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();

  // the night behind
  const bg = ctx.createLinearGradient(0, y0, 0, y0 + h);
  bg.addColorStop(0, '#0a1f44');
  bg.addColorStop(1, '#06142e');
  ctx.fillStyle = bg;
  ctx.fillRect(x0, y0, w, h);

  // the goal: a darker box with the net's mesh
  const netTop = Y(PITCH.GOAL_HEIGHT);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(X(0), netTop, X(PITCH.GOAL_DEPTH) - X(0), gy - netTop);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const mesh = Math.max(6, s * 0.32);
  for (let x = X(0) + mesh; x < x0 + w; x += mesh) {
    ctx.moveTo(Math.round(x) + 0.5, netTop);
    ctx.lineTo(Math.round(x) + 0.5, gy);
  }
  for (let y = gy - mesh; y > netTop; y -= mesh) {
    ctx.moveTo(X(0), Math.round(y) + 0.5);
    ctx.lineTo(x0 + w, Math.round(y) + 0.5);
  }
  ctx.stroke();

  // the ground: a green plate with its studs (side view)
  ctx.fillStyle = '#2f8a3e';
  ctx.fillRect(x0, gy, w, groundH);
  ctx.fillStyle = '#3ea24e';
  const stud = Math.max(3, s * 0.16);
  const studH = Math.max(2, s * 0.05);
  const pitch = s * 0.4;
  for (let x = lineX - LINE_W * s - pitch * 0.5; x > x0 - stud; x -= pitch) ctx.fillRect(Math.round(x - stud), Math.round(gy - studH), Math.round(stud), Math.round(studH));
  for (let x = lineX + pitch * 0.5; x < x0 + w; x += pitch) ctx.fillRect(Math.round(x), Math.round(gy - studH), Math.round(stud), Math.round(studH));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(x0, gy + groundH * 0.55, w, groundH * 0.45);

  // the goal line: white tiles (smooth, no studs; a groove at the foot)
  const tileH = Math.max(3, s * 0.08);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(X(-LINE_W), gy - tileH, LINE_W * s, tileH);
  ctx.fillStyle = 'rgba(6, 20, 46, 0.35)';
  ctx.fillRect(X(-LINE_W), gy - Math.max(1, tileH * 0.22), LINE_W * s, Math.max(1, tileH * 0.22));

  // the post and the bar's end (white bricks, a shade down one side)
  const postTop = Y(PITCH.GOAL_HEIGHT + PITCH.POST_RADIUS);
  ctx.fillStyle = '#f4f7fc';
  ctx.fillRect(X(-LINE_W), postTop, LINE_W * s, gy - tileH - postTop);
  ctx.fillStyle = 'rgba(6, 20, 46, 0.16)';
  ctx.fillRect(X(-LINE_W * 0.35), postTop, LINE_W * s * 0.35, gy - tileH - postTop);
  ctx.fillStyle = 'rgba(6, 20, 46, 0.3)';
  for (let y = PITCH.GOAL_HEIGHT - 0.6; y > 0.2; y -= 0.6) ctx.fillRect(X(-LINE_W), Math.round(Y(y)), LINE_W * s, 1); // brick seams

  // the measuring plane
  ctx.strokeStyle = GOAL_LINE_COLORS.plane;
  ctx.lineWidth = Math.max(1, s * 0.025);
  ctx.setLineDash([Math.max(3, s * 0.09), Math.max(3, s * 0.07)]);
  ctx.beginPath();
  ctx.moveTo(Math.round(X(0)) + 0.5, Y(PITCH.GOAL_HEIGHT + 0.35));
  ctx.lineTo(Math.round(X(0)) + 0.5, gy);
  ctx.stroke();
  ctx.setLineDash([]);

  // the ball: in from the pitch to the measured spot
  const margin = Number.isFinite(v?.margin) ? v.margin : 0;
  const dEnd = margin + R;
  const yEnd = Math.max(R, Math.min(PITCH.GOAL_HEIGHT - R * 0.2, Number(v?.y) || R));
  const e = easeOut(k);
  const dNow = dEnd - (1 - e) * 1.9;
  const yNow = yEnd + (1 - e) * (yEnd > 1 ? -0.25 : 0.35);
  for (let i = 3; i >= 1; i--) {
    const back = i * 0.22 * (1 - e) * 1.9 * 0.5;
    if (back < 0.02) continue;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.05 * (4 - i)})`;
    ctx.beginPath();
    ctx.arc(X(dNow - back), Y(yNow), R * s, 0, Math.PI * 2);
    ctx.fill();
  }
  drawBall(ctx, X(dNow), Y(yNow), R * s);

  // the measurement: from the plane to the ball's trailing edge, at its height
  const r = clamp01(reveal);
  if (r > 0) {
    ctx.globalAlpha = r;
    const yb = Y(yEnd);
    const xa = X(0);
    const xb = X(margin);
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = Math.max(2, s * 0.05);
    const tick = Math.max(6, s * 0.2);
    ctx.beginPath();
    ctx.moveTo(xb, yb - tick);
    ctx.lineTo(xb, yb + tick);
    ctx.moveTo(Math.min(xa, xb), yb);
    ctx.lineTo(Math.max(xa, xb), yb);
    ctx.stroke();
    // the number over the ball
    const fpx = Math.max(11, Math.round(s * 0.38));
    ctx.font = `900 ${fpx}px Archivo, "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const label = formatLineCm(v?.cm);
    const tw = ctx.measureText(label).width + fpx * 0.6;
    const lx = Math.min(x0 + w - tw / 2 - 2, Math.max(x0 + tw / 2 + 2, X(dEnd)));
    const ly = Math.max(y0 + fpx + 6, Y(yEnd + R) - 4);
    ctx.fillStyle = accent;
    ctx.fillRect(Math.round(lx - tw / 2), Math.round(ly - fpx - 4), Math.round(tw), fpx + 6);
    ctx.fillStyle = goal ? GOAL_LINE_COLORS.goalInk : GOAL_LINE_COLORS.noGoalInk;
    ctx.fillText(label, lx, ly);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** A LEGO ball from the side: white, dark patches, a shine. */
function drawBall(ctx, cx, cy, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = '#1b2233';
  const patch = (px, py, pr) => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const x = px + Math.cos(a) * pr;
      const y = py + Math.sin(a) * pr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  };
  patch(cx, cy, r * 0.34);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + Math.PI / 5 + (i * Math.PI * 2) / 5;
    patch(cx + Math.cos(a) * r * 0.98, cy + Math.sin(a) * r * 0.98, r * 0.3);
  }
  ctx.fillStyle = 'rgba(6, 20, 46, 0.16)';
  ctx.beginPath();
  ctx.arc(cx + r * 0.25, cy + r * 0.3, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#06142e';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.arc(cx - r * 0.38, cy - r * 0.42, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * The hung scoreboard's frame (512 x 420, scene/stadium.js): the tri-colour strip, the title, the cut, the
 * verdict belt. k / reveal as drawGoalLineCut.
 */
export function drawGoalLineBoard(ctx, W, H, v, k = 1, reveal = 1) {
  const goal = v?.verdict === 'goal';
  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(0, 0, W / 3, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(W / 3, 0, W / 3, 18);
  ctx.fillStyle = '#0a4bc4';
  ctx.fillRect((W * 2) / 3, 0, W / 3, 18);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 34px "Arial Black", Arial, sans-serif';
  ctx.fillText(t('OKO JASTRZĘBIA'), W / 2, 50, W - 40);
  const px = 16;
  const py = 76;
  const pw = W - 32;
  const ph = H - py - 96;
  drawGoalLineCut(ctx, px, py, pw, ph, v, k, reveal);
  ctx.strokeStyle = '#3f68b5';
  ctx.lineWidth = 3;
  ctx.strokeRect(px - 1.5, py - 1.5, pw + 3, ph + 3);
  const by = py + ph + 12;
  const bh = H - by - 12;
  const r = clamp01(reveal);
  ctx.fillStyle = r > 0 ? (goal ? GOAL_LINE_COLORS.goal : GOAL_LINE_COLORS.noGoal) : '#101d36';
  ctx.fillRect(px - 2, by, pw + 4, bh);
  if (r > 0) {
    ctx.fillStyle = goal ? GOAL_LINE_COLORS.goalInk : GOAL_LINE_COLORS.noGoalInk;
    ctx.font = '900 46px "Arial Black", Arial, sans-serif';
    ctx.fillText(`${goalLineWord(v?.verdict)} · ${formatLineCm(v?.cm)}`, W / 2, by + bh / 2 + 2, pw - 20);
  } else {
    ctx.fillStyle = '#a9c4ee';
    ctx.font = '800 30px Arial, sans-serif';
    ctx.fillText(t('LINIA BRAMKOWA'), W / 2, by + bh / 2 + 2, pw - 20);
  }
}
