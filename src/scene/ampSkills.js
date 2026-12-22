// AMP FUTBOL: the skill moves (game/skillMoves.js) on the one leg: the crutches plant wide and hold him
// up while the leg does the trick; the roulette spins the whole man on them. The engine moves him.
import { SKILL_MOVE_TUNING as T } from '../game/skillMoves.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const lerp = (a, b, w) => a + (b - a) * w;
const pair = (x, y, z) => ({ L: [x, y, z], R: [-x, y, z] });
const PLANT = pair(0.76, 0, 0.34);

/**
 * The pose of the move at sm.t. `d`: +1 the move goes to the figure's left in the frame's terms.
 * Returns { p, h, roll } (the leg that does it is legL: frames are written with the right one missing).
 */
function pose(sm, d) {
  const { kind, t, dur } = sm;
  const C = T[kind] || {};
  const p = { legL: -0.2, kneeL: 0.2, legZL: 0, lean: 0.16, nod: 0.12, legR: 0.12 };
  let h = 0.68;
  let roll = 0;
  if (kind === 'stepover') {
    const u = clamp01(t / C.feintEnd); // the leg circles over the ball, then away
    p.legL = -0.95 * Math.sin(Math.PI * u) - 0.15;
    p.legZL = d * lerp(-0.4, 0.55, smooth(0, 1, u));
    p.kneeL = 0.35 * Math.sin(Math.PI * u);
    h = 0.66 + 0.1 * Math.sin(Math.PI * u);
    roll = -d * 0.2 * smooth(C.feintEnd * 0.6, C.feintEnd + 0.08, t);
  } else if (kind === 'elastico') {
    // the outside of the boot shows it one way, the inside snaps it back
    const fake = t < C.fakeEnd;
    p.legL = fake ? -0.75 : -0.55;
    p.legZL = d * (t < C.snapEnd ? lerp(-0.65, 0.6, smooth(C.fakeEnd * 0.7, C.snapEnd, t)) : lerp(0.6, 0.2, smooth(C.snapEnd, dur, t)));
    roll = d * (fake ? 0.18 : lerp(0.18, -0.24, smooth(C.fakeEnd, C.snapEnd + 0.06, t)));
    h = 0.69;
  } else if (kind === 'dragback') {
    // the sole over the ball and back under him
    const u = smooth(0.02, C.pullEnd, t);
    p.legL = lerp(-0.95, 0.5, u);
    p.kneeL = lerp(0.15, 1.05, u);
    p.lean = lerp(0.05, 0.32, u);
    p.nod = 0.3;
  } else if (kind === 'roulette') {
    const u = smooth(C.spinFrom, C.spinTo, t);
    const air = Math.sin(Math.PI * u);
    p.legL = lerp(-0.55, 0.25, u);
    p.kneeL = 0.35 + 0.7 * air;
    p.lean = 0.06;
    h = 0.66 + 0.16 * air;
    roll = -d * 0.16 * air;
  } else if (kind === 'rainbow') {
    // up on the crutches, the heel hooks it from behind and flicks it over his head
    const roll0 = smooth(0, C.flickAt, t);
    const flick = smooth(C.flickAt - 0.04, C.flickAt + 0.14, t);
    const down = smooth(C.flickAt + 0.22, C.flickAt + 0.5, t);
    p.legL = lerp(lerp(lerp(-0.3, 0.35, roll0), 1.45, flick), -0.3, down);
    p.kneeL = lerp(lerp(lerp(0.3, 1.1, roll0), 1.9, flick), 0.3, down);
    p.lean = lerp(lerp(0.2, 0.55, flick), 0.15, down);
    p.nod = lerp(lerp(0.25, -0.45, flick), -0.1, down);
    h = 0.7 + 0.2 * flick * (1 - down);
  } else {
    // ZAMACH-ZMYŁKA: the backswing, the swing through the air, the sole drags it across
    const through = smooth(0.07, C.swingEnd, t);
    const drag = smooth(C.swingEnd, C.dragEnd, t);
    p.legL = t < C.swingEnd ? lerp(1.2 * smooth(0, 0.07, t), -1.15, through) : lerp(-1.15, -0.35, drag);
    p.kneeL = t < C.swingEnd ? 1.1 * (1 - through) : 0.2;
    p.lean = lerp(-0.12, 0.2, drag);
    p.legZL = d * lerp(-0.35, 0.55, drag) * smooth(C.swingEnd - 0.03, C.swingEnd, t);
    roll = -d * 0.2 * drag;
  }
  return { p, h, roll };
}

/** The running frame `f` with the move over it. */
export function ampSkillFrame(f, sm, stumpRight) {
  const C = T[sm.kind];
  if (!C) return f;
  const d = (sm.side || 1) * (stumpRight ? 1 : -1);
  // in quickly; out into the run as the move ends
  const w = smooth(0, 0.06, sm.t) * (1 - smooth(sm.dur - 0.12, sm.dur, sm.t)) * (sm.kind === 'rainbow' ? 1 - smooth(C.flickAt + 0.45, C.flickAt + 0.65, sm.t) : 1);
  if (w <= 0) return f;
  const q = pose(sm, d);
  const out = { p: {}, g: lerp(f.g || 0, 0, w), h: lerp(f.h ?? 0.64, q.h, w), pitch: (f.pitch || 0) * (1 - w), roll: lerp(f.roll || 0, q.roll, w), x: (f.x || 0) * (1 - w), z: (f.z || 0) * (1 - w), tips: {} };
  for (const k of new Set([...Object.keys(f.p), ...Object.keys(q.p)])) out.p[k] = lerp(f.p[k] || 0, q.p[k] || 0, w);
  for (const s of ['L', 'R']) out.tips[s] = PLANT[s].map((v, i) => lerp(f.tips[s][i], v, w));
  if (sm.kind === 'roulette') {
    // the whole man round on the crutches (not blended: a full turn ends where it began)
    const a = d * Math.PI * 2 * smooth(C.spinFrom, C.spinTo, sm.t);
    out.yaw = a;
    for (const s of ['L', 'R']) {
      const [x, y, z] = out.tips[s];
      out.tips[s] = [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)];
    }
  }
  return out;
}
