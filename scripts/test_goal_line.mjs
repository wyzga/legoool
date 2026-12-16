// KLOCKOWE OKO JASTRZĘBIA (game/nearMiss.js GoalLineWatch, ui/goalLineDraw.js, lineClearCore.js lineMargin):
// the margin is the whole ball against the line (x·side − HALF_LENGTH − BALL_RADIUS) in ball-scale cm; a goal
// shows when it went in by at most GOAL_MAX_CM, a ball kept out when it still overlapped the line; never in
// TRENING / ROZWAŁKA / the 1979 match; a kickoff, a reset and a teleport forget everything; online the call
// waits for the delayed picture; a "kept out" call waits until the ball has left the line, so it never
// precedes a goal of the same play. Then a real MatchEngine: shots at a keeper (no contradictions, the cm
// match the ball) and line clearances (LineClearCore keeps the ball's smallest reserve, not in the snapshot).
//   node scripts/test_goal_line.mjs
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';
import {
  GOAL_LINE_TUNING as GL,
  GoalLineWatch,
  ballLineMargin,
  marginToCm,
  formatLineCm,
  goalLineAllowed,
  goalLineVerdict,
} from '../src/game/nearMiss.js';
import { goalLineTimeline, GOAL_LINE_HUD, goalLineWord, drawGoalLineCut, drawGoalLineBoard, placeGoalLinePanel } from '../src/ui/goalLineDraw.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { computeKeeperSetPosition } from '../src/game/ai.js';
import { LineClearCore } from '../src/game/lineClearCore.js';
import { launchBall } from '../src/game/physics.js';

let seed = 11;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = (a, b) => a + Math.random() * (b - a);

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const HL = PITCH.HALF_LENGTH;
const R = BALL_RADIUS;
const DT = 1 / 60;
const U = 1 / GL.CM_PER_UNIT; // one centimetre in game units

// ---- the margin: the whole ball against the line
{
  ok(Math.abs(GL.CM_PER_UNIT * R - 11) < 1e-9, 'ball scale: the radius is 11 cm');
  ok(Math.abs(ballLineMargin({ x: HL + R }, 1)) < 1e-9, 'trailing edge on the line: margin 0 (+X goal)');
  ok(Math.abs(ballLineMargin({ x: -HL - R }, -1)) < 1e-9, 'trailing edge on the line: margin 0 (-X goal)');
  ok(Math.abs(ballLineMargin({ x: HL }, 1) + R) < 1e-9, 'centre on the line: half the ball short (-R)');
  ok(Math.abs(ballLineMargin({ x: -(HL + R + 0.2) }, -1) - 0.2) < 1e-9, '-X goal mirrors +X');
  ok(ballLineMargin({ x: HL + R + 0.1 }, -1) < -50, 'the other goal: far away');
  ok(ballLineMargin(null, 1) === -Infinity, 'no ball: -Infinity');
  ok(marginToCm(3 * U) === 3 && marginToCm(-12 * U) === -12, 'units -> cm (3, -12)');
  ok(marginToCm(0.2 * U) === 1 && marginToCm(-0.2 * U) === -1, 'never "0 cm": rounded away from zero, sign kept');
  ok(formatLineCm(3) === '+3 cm' && formatLineCm(-12) === '−12 cm', 'labels: "+3 cm", "−12 cm"');
}

// ---- the verdict: a goal by centimetres, a ball kept out on the line
{
  const g = goalLineVerdict(3 * U, true);
  ok(g?.verdict === 'goal' && g.cm === 3, 'goal by 3 cm: GOL · +3 cm');
  ok(goalLineVerdict(GL.GOAL_MAX_CM * U, true)?.verdict === 'goal', `goal by ${GL.GOAL_MAX_CM} cm: still shown`);
  ok(goalLineVerdict((GL.GOAL_MAX_CM + 1) * U, true) === null, 'goal by more: no graphic (not close)');
  ok(goalLineVerdict(-2 * U, true) === null, 'a goal the rule would not give (the engine credits at 0.55 R): no graphic, no contradiction');
  const n = goalLineVerdict(-8 * U, false);
  ok(n?.verdict === 'no_goal' && n.cm === -8, 'kept out at -8 cm: BRAK GOLA · −8 cm');
  ok(goalLineVerdict(0, false) === null && goalLineVerdict(2 * U, false) === null, 'no goal with the whole ball over: never a "kept out" graphic');
  ok(goalLineVerdict(-(GL.NO_GOAL_MAX_CM + 1) * U, false) === null, 'a save well short of the line: none');
  ok(goalLineVerdict(-(GL.NO_GOAL_MAX_CM + 10) * U, false, 'clear')?.verdict === 'no_goal', `a clearance off the line: up to ${GL.CLEAR_MAX_CM} cm`);
  ok(goalLineVerdict(-(GL.CLEAR_MAX_CM + 1) * U, false, 'clear') === null, 'a clearance further out: none');
  ok(goalLineWord('goal') === 'GOL' && goalLineWord('no_goal') === 'BRAK GOLA', 'words (PL): GOL / BRAK GOLA');
}

// ---- where it may run
{
  ok(goalLineAllowed({ mode: 'match' }) && goalLineAllowed({ mode: 'online' }), 'match and online: on');
  ok(!goalLineAllowed({ mode: 'training' }), 'TRENING: off');
  ok(!goalLineAllowed({ mode: 'match', mayhem: true }) && !goalLineAllowed({ mode: 'online', mayhem: true }), 'ROZWAŁKA (offline and online): off');
  ok(!goalLineAllowed({ mode: 'match', retro: true }), 'the 1979 match: off');
  ok(!goalLineAllowed({ mode: 'comeback' }) && !goalLineAllowed({ mode: 'menu' }) && !goalLineAllowed(null), 'POWROTY, menus, nothing: off');
}

// ---- the watch on scripted balls
const run = (w, path, { events = {}, held = () => false, dt = DT } = {}) => {
  const out = [];
  path.forEach((pos, i) => {
    w.sample({ pos }, dt, { held: held(i) });
    for (const e of events[i] || []) w.note(e.ev, e.opts);
    const v = w.poll();
    if (v) out.push({ ...v, i });
  });
  return out;
};
// a ball rolling from x0 to x1 over n frames (along z = z, y = R), then resting there for `rest` frames
const roll = (x0, x1, n, rest = 90, z = 0, y = R) => {
  const p = [];
  for (let i = 0; i <= n; i++) p.push({ x: x0 + ((x1 - x0) * i) / n, y, z });
  for (let i = 0; i < rest; i++) p.push({ x: x1, y, z });
  return p;
};
{
  // a goal by 4 cm at +X: it creeps over and stops
  const w = new GoalLineWatch();
  const end = HL + R + 4 * U;
  const path = roll(HL - 2, end, 50);
  const iGoal = path.findIndex((p) => p.x > HL + R * 0.55);
  const v = run(w, path, { events: { [iGoal]: [{ ev: { type: 'goal', pos: path[iGoal] } }] } });
  ok(v.length === 1 && v[0].verdict === 'goal' && v[0].cm === 4 && v[0].side === 1, `goal creeping over (+X): GOL · +4 cm (${JSON.stringify(v.map((x) => x.cm))})`);
  ok(v[0] && v[0].i >= iGoal + Math.round(GL.GOAL_WATCH_SEC / DT) - 1, 'decided after its watch (the deepest point)');
}
{
  // the same at -X, and a clear goal (in by 60 cm) shows nothing
  const w = new GoalLineWatch();
  const path = roll(-HL + 2, -(HL + R + 9 * U), 50).concat(roll(-HL + 2, -(HL + R + 9 * U), 1, 0)); // (back out: a teleport)
  const iGoal = path.findIndex((p) => p.x < -(HL + R * 0.55));
  const v = run(w, path, { events: { [iGoal]: [{ ev: { type: 'goal', pos: path[iGoal] } }] } });
  ok(v.length === 1 && v[0].cm === 9 && v[0].side === -1, `-X goal by 9 cm (${JSON.stringify(v.map((x) => x.cm))})`);
  const w2 = new GoalLineWatch();
  const p2 = roll(HL - 3, HL + R + 60 * U, 20);
  const i2 = p2.findIndex((p) => p.x > HL + R * 0.55);
  ok(run(w2, p2, { events: { [i2]: [{ ev: { type: 'goal', pos: p2[i2] } }] } }).length === 0, 'a goal well in: nothing');
}
{
  // still creeping in past the settle time: no call (it would not be the deepest point)
  const w = new GoalLineWatch();
  const path = roll(HL - 1, HL + R + 14 * U, 200, 10);
  const iGoal = path.findIndex((p) => p.x > HL + R * 0.55);
  const v = run(w, path, { events: { [iGoal]: [{ ev: { type: 'goal', pos: path[iGoal] } }] } });
  ok(v.length === 0 || v[0].cm >= 14, `creeping in for ${(200 * DT).toFixed(1)} s: no early number (${JSON.stringify(v.map((x) => x.cm))})`);
}
{
  // the engine's early goal (the centre at 0.55 R over, then out again): no graphic
  const w = new GoalLineWatch();
  const path = roll(HL - 2, HL + R * 0.7, 30, 0).concat(roll(HL + R * 0.7, HL - 3, 30, 60));
  const iGoal = path.findIndex((p) => p.x > HL + R * 0.55);
  ok(run(w, path, { events: { [iGoal]: [{ ev: { type: 'goal', pos: path[iGoal] } }] } }).length === 0, 'goal credited before the whole ball was over: no graphic');
}
{
  // kept out: a keeper's catch on the line (-6 cm), held -> decided at once after its watch
  const w = new GoalLineWatch();
  const xKeep = HL + R - 6 * U; // the trailing edge 6 cm short of the line
  const path = roll(HL - 3, xKeep, 30, 60);
  const iSave = 30;
  const v = run(w, path, { events: { [iSave]: [{ ev: { type: 'save', pos: { x: HL - 0.6, z: 0 } } }] }, held: (i) => i >= iSave });
  ok(v.length === 1 && v[0].verdict === 'no_goal' && v[0].cm === -6 && v[0].cause === 'save', `save on the line, held: BRAK GOLA · −6 cm (${JSON.stringify(v.map((x) => x.cm))})`);
}
{
  // kept out... but the loose ball stays on the line, then rolls in: the goal is the only graphic
  const w = new GoalLineWatch();
  const xKeep = HL + R - 5 * U;
  const path = roll(HL - 3, xKeep, 30, 60).concat(roll(xKeep, HL + R + 3 * U, 40, 60));
  const iSave = 30;
  const iGoal = path.findIndex((p) => p.x > HL + R * 0.55);
  const v = run(w, path, {
    events: { [iSave]: [{ ev: { type: 'save', pos: { x: HL - 0.6, z: 0 } } }], [iGoal]: [{ ev: { type: 'goal', pos: path[iGoal] } }] },
  });
  ok(v.length === 1 && v[0].verdict === 'goal' && v[0].cm === 3, `a parry that crawls in: only GOL · +3 cm (${JSON.stringify(v.map((x) => `${x.verdict} ${x.cm}`))})`);
}
{
  // kept out and cleared away: decided once it has left the line
  const w = new GoalLineWatch();
  const xKeep = HL + R - 15 * U;
  const path = roll(HL - 3, xKeep, 30, 0).concat(roll(xKeep, HL - 9, 40, 30));
  const v = run(w, path, { events: { 30: [{ ev: { type: 'kick', lineClear: true, pos: { x: HL - 0.5, z: 0.5 } } }] } });
  ok(v.length === 1 && v[0].verdict === 'no_goal' && v[0].cm === -15 && v[0].cause === 'clear', `cleared off the line: BRAK GOLA · −15 cm (${JSON.stringify(v.map((x) => x.cm))})`);
  // the same on the crossbar's underside (a 'post' event with bar) at -X
  const w2 = new GoalLineWatch();
  const p2 = roll(-HL + 3, -(HL + R - 9 * U), 30, 0, 1, 2.4).concat(roll(-(HL + R - 9 * U), -HL + 6, 30, 30, 1, 1));
  const v2 = run(w2, p2, { events: { 30: [{ ev: { type: 'post', bar: true, side: -1, speed: 20, pos: { x: -HL, y: 2.9, z: 1 } } }] } });
  ok(v2.length === 1 && v2[0].cm === -9 && v2[0].cause === 'bar' && v2[0].side === -1, `off the bar, out: BRAK GOLA · −9 cm (-X) (${JSON.stringify(v2.map((x) => x.cm))})`);
  ok(Math.abs(v2[0]?.y - 2.4) < 1e-9, 'the verdict carries the ball height at the deepest point (for the drawing)');
}
{
  // outside the posts / over the bar: no call
  const w = new GoalLineWatch();
  const path = roll(HL - 3, HL + R - 5 * U, 30, 0, PITCH.GOAL_HALF_WIDTH + 0.4).concat(roll(HL + R - 5 * U, HL - 8, 30, 30, PITCH.GOAL_HALF_WIDTH + 0.4));
  ok(run(w, path, { events: { 30: [{ ev: { type: 'post', side: 1, speed: 20, pos: { x: HL, y: 1, z: PITCH.GOAL_HALF_WIDTH } } }] } }).length === 0, 'wide of the post: no call');
  // an event far from the line (a save at the edge of the box): ignored
  const w2 = new GoalLineWatch();
  w2.note({ type: 'save', pos: { x: HL - 8, z: 0 } });
  ok(w2.pending.length === 0, 'a save far from the line: ignored');
  // a kick that is not a line clearance: ignored
  w2.note({ type: 'kick', pos: { x: HL - 0.5, z: 0 } });
  ok(w2.pending.length === 0, 'an ordinary kick: ignored');
}
{
  // online: the events arrive before the (delayed) picture gets there
  const w = new GoalLineWatch();
  const delay = 0.12;
  const end = HL + R + 6 * U;
  const path = roll(HL - 2, end, 50);
  const iGoalPic = path.findIndex((p) => p.x > HL + R * 0.55);
  const iEv = iGoalPic - Math.round(delay / DT);
  const v = run(w, path, { events: { [iEv]: [{ ev: { type: 'goal', pos: path[iGoalPic] }, opts: { delaySec: delay } }, { ev: { type: 'goal_scored', pos: path[iGoalPic] }, opts: { delaySec: delay } }] } });
  ok(v.length === 1 && v[0].cm === 6, `online ('goal' + 'goal_scored', delayed picture): one GOL · +6 cm (${JSON.stringify(v.map((x) => x.cm))})`);
}
{
  // cooldown, kickoff, reset, teleport
  const w = new GoalLineWatch();
  const a = roll(HL - 3, HL + R - 7 * U, 30, 0).concat(roll(HL + R - 7 * U, HL - 9, 30, 10));
  const b = roll(HL - 3, HL + R - 8 * U, 30, 0).concat(roll(HL + R - 8 * U, HL - 9, 30, 10));
  const v = run(w, a.concat(b), { events: { 30: [{ ev: { type: 'save', pos: { x: HL - 0.5 } } }], [a.length + 30]: [{ ev: { type: 'save', pos: { x: HL - 0.5 } } }] } });
  ok(v.length === 1, `two "kept out" calls within ${GL.COOLDOWN_SEC} s: one graphic`);
  const w2 = new GoalLineWatch();
  w2.note({ type: 'save', pos: { x: HL - 0.5 } });
  ok(w2.pending.length === 1, '(a call pending)');
  w2.note({ type: 'kickoff' });
  ok(w2.pending.length === 0 && w2.samples[1].length === 0, 'kickoff: pending calls and samples dropped');
  w2.note({ type: 'save', pos: { x: HL - 0.5 } });
  w2.note({ type: 'second_half' });
  ok(w2.pending.length === 0, 'a new half: dropped');
  run(w2, roll(HL - 2, HL - 1, 5, 0));
  w2.note({ type: 'save', pos: { x: HL - 0.5 } });
  w2.reset();
  ok(w2.pending.length === 0 && w2.samples[1].length === 0 && w2.clock === 0, 'reset(): everything forgotten');
  const w3 = new GoalLineWatch();
  run(w3, roll(HL - 2, HL - 1, 10, 0));
  w3.sample({ pos: { x: 0, y: R, z: 0 } }, DT);
  ok(w3.samples[1].length === 0, 'a teleport (kickoff reset): the samples are dropped');
  // a shootout kick has its own board
  const w4 = new GoalLineWatch();
  w4.note({ type: 'goal', shootout: true, pos: { x: HL + 1, z: 0 } });
  ok(w4.pending.length === 0, 'shootout goals: none');
}

// ---- the panel's timeline and the drawing
{
  const T = GOAL_LINE_HUD;
  const at = (s) => goalLineTimeline(s);
  ok(at(0).k === 0 && at(0).reveal === 0 && !at(0).beep, 'start: the ball at its start, nothing revealed');
  ok(at(T.RUN_FROM + T.RUN_SEC).k === 1 && at(T.RUN_FROM + T.RUN_SEC).beep, 'the ball at its spot: the beep');
  ok(at(T.RUN_FROM + T.RUN_SEC + T.REVEAL_SEC + 1e-9).reveal === 1, 'then the number in full');
  ok(at(T.SHOW_SEC - 0.1).out && !at(T.SHOW_SEC - 0.1).done && at(T.SHOW_SEC).done, `slides out, gone at ${T.SHOW_SEC} s`);
  ok(Math.abs(T.SHOW_SEC - 2.8) < 1e-9, 'shown for 2.8 s');
  // a recording 2D context: the drawing stays inside its box and puts the ball where it was measured
  const calls = [];
  const ctx = new Proxy(
    { measureText: (s) => ({ width: String(s).length * 8 }), createLinearGradient: () => ({ addColorStop() {} }) },
    {
      get(o, k) {
        if (k in o) return o[k];
        return (...args) => calls.push([k, args]);
      },
      set(o, k, v) {
        o[k] = v;
        return true;
      },
    }
  );
  const v = { verdict: 'goal', cm: 4, margin: 4 * U, y: R };
  drawGoalLineCut(ctx, 0, 0, 232, 124, v, 1, 1);
  const arcs = calls.filter(([k]) => k === 'arc');
  const ball = arcs[0]?.[1]; // (k = 1: no trail; the ball's outline first)
  const fills = calls.filter(([k]) => k === 'fillRect').map(([, a]) => a);
  const clipped = calls.findIndex(([k, a]) => k === 'rect' && a.join() === '0,0,232,124') >= 0 && calls.some(([k]) => k === 'clip');
  const near = fills.every(([x, y, w, h]) => x < 232 && y < 124 && x + w > 0 && y + h > 0);
  ok(clipped && near, 'the drawing is clipped to its box (nothing drawn away from it)');
  const texts = calls.filter(([k]) => k === 'fillText').map(([, a]) => a[0]);
  ok(texts.includes('+4 cm'), 'the cut labels the measurement (+4 cm)');
  // the post / line's back edge is the plane: ball centre - radius = plane + margin (in px)
  const plane = 232 * 0.56;
  const sPx = ball ? ball[2] / R : 0;
  ok(ball && Math.abs(ball[0] - ball[2] - (plane + 4 * U * sPx)) < 0.01, 'the ball is drawn with its trailing edge 4 cm past the plane');
  calls.length = 0;
  drawGoalLineBoard(ctx, 512, 420, { verdict: 'no_goal', cm: -9, margin: -9 * U, y: 2.4 }, 1, 1);
  const bt = calls.filter(([k]) => k === 'fillText').map(([, a]) => a[0]);
  ok(bt.includes('BRAK GOLA · −9 cm') && bt.includes('OKO JASTRZĘBIA'), 'the scoreboard: OKO JASTRZĘBIA, BRAK GOLA · −9 cm');
}

// ---- where the panel goes (boxes measured in headless Chrome: desktop 1440 x 900, phone 844 x 390)
{
  const R4 = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b });
  const hit = (p, H, box, W) => {
    const s = p.scale;
    const pr = { left: W - p.right - GOAL_LINE_HUD.W * s, right: W - p.right, top: p.top, bottom: p.top + H * s };
    return !(box.right <= pr.left || box.left >= pr.right || box.bottom <= pr.top || box.top >= pr.bottom);
  };
  const desk = { top: [R4(1002, 22, 1416, 66)], beside: [R4(626, 756, 814, 878)], bottom: [], panelH: 185 };
  const pd = placeGoalLinePanel(1440, 900, desk);
  ok(pd.scale === 1 && pd.top === 76 && pd.right === 24, `desktop: full size under the top-right buttons (${JSON.stringify(pd)})`);
  const deskBoxes = [R4(24, 22, 589, 98), R4(24, 821, 260, 878), R4(626, 756, 814, 878), R4(1002, 22, 1416, 66)];
  ok(deskBoxes.every((b) => !hit(pd, 185, b, 1440)), 'desktop: clear of the scorebug, player card, minimap and buttons');
  const phone = { top: [R4(680, 6, 836, 42)], beside: [R4(742, 47, 836, 107)], bottom: [R4(616, 234, 836, 384)], panelH: 185 };
  const pp = placeGoalLinePanel(844, 390, phone);
  const phoneBoxes = [R4(8, 6, 245, 36), R4(8, 40, 184, 81), R4(742, 47, 836, 107), R4(680, 6, 836, 42), R4(616, 234, 836, 384)];
  ok(pp.scale >= 0.85 && phoneBoxes.every((b) => !hit(pp, 185, b, 844)), `phone (landscape): beside the minimap, above the touch buttons, ${Math.round(pp.scale * 100)}% (${JSON.stringify(pp)})`);
  const small = placeGoalLinePanel(640, 300, { top: [R4(500, 6, 630, 40)], beside: [], bottom: [R4(420, 150, 630, 292)], panelH: 185 });
  ok(small.scale >= 0.6 && small.scale < 1, `a very short screen: scaled down, not below 60% (${Math.round(small.scale * 100)}%)`);
}

// ---- a real MatchEngine: shots at a keeper, measured like the client does
{
  const events = [];
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 30000, difficulty: 'normal' });
  const all = engine.players.slice();
  const shooter = all.find((p) => p.team === 'red' && p.slot === 'FWD');
  const gk = all.find((p) => p.team === 'blue' && p.isGK);
  const goalX = engine.oppGoalX('red');
  const fwd = Math.sign(goalX);
  let goals = 0;
  let shots = 0;
  const shown = { goal: 0, no_goal: 0 };
  let bad = 0;
  for (let i = 0; i < 2500; i++) {
    engine.players = [shooter, gk];
    engine.phase = 'playing';
    engine.setPiece = null;
    engine.setPieceLive = null;
    engine.hitStopTimer = 0;
    engine.windDown = null;
    const d = rnd(6, 25);
    const ang = rnd(-0.85, 0.85) * (d < 10 ? 0.75 : 1);
    shooter.pos.x = goalX - fwd * Math.cos(ang) * d;
    shooter.pos.z = Math.sin(ang) * d;
    shooter.vel.x = shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.kickWind = null;
    shooter.kickTimer = 0;
    shooter.yaw = Math.atan2(goalX - shooter.pos.x, -shooter.pos.z);
    for (const k of Object.keys(gk)) if (k.startsWith('gk') && typeof gk[k] === 'number') gk[k] = 0;
    Object.assign(gk, { diveTimer: 0, diveDir: 0, gkDiveKind: null, gkPose: null, gkThreatKey: null, hasBall: false, kickTimer: 0, kickWind: null, tackleCooldown: 0 });
    const set = computeKeeperSetPosition(gk, shooter.pos.x, shooter.pos.z);
    gk.pos.x = set.x;
    gk.pos.z = set.z;
    gk.vel.x = gk.vel.z = 0;
    engine._giveBallTo(shooter);
    engine.ball.pos.x = shooter.pos.x + Math.sin(shooter.yaw);
    engine.ball.pos.z = shooter.pos.z + Math.cos(shooter.yaw);
    engine.ball.pos.y = 0.22;
    engine.ball.vel.x = engine.ball.vel.y = engine.ball.vel.z = 0;
    for (let f = 0; f < 8; f++) engine.update(DT);
    if (engine.phase !== 'playing' || !shooter.hasBall) continue;
    shots++;
    const w = new GoalLineWatch();
    events.length = 0;
    engine._executeShot(shooter, rnd(-3.9, 3.9), rnd(0.2, 1), { ai: true, accuracy: 0.85, finesse: Math.random() < 0.15 });
    let scored = false;
    const verdicts = [];
    const truth = []; // the ball's in-mouth margins, measured independently
    for (let f = 0; f < 60 * 4; f++) {
      engine.update(DT);
      const st = engine.getState();
      w.sample(st.ball, DT, { held: st.players.some((p) => p.hasBall) });
      const p = st.ball.pos;
      if (Math.abs(p.z) < GL.MOUTH_Z && p.y < GL.MOUTH_Y) truth.push(ballLineMargin(p, fwd));
      for (const e of events) {
        w.note(e);
        if (e.type === 'goal') scored = true;
      }
      events.length = 0;
      const v = w.poll();
      if (v) verdicts.push(v);
      if (engine.phase === 'goal' && f > 200) break;
      if (engine.phase !== 'playing' && engine.phase !== 'goal') break;
    }
    if (engine.phase === 'goal') engine.phase = 'playing';
    if (scored) goals++;
    for (const v of verdicts) {
      shown[v.verdict]++;
      if ((v.verdict === 'goal') !== scored) bad++; // a verdict against what happened
      if (!truth.some((m) => Math.abs(m - v.margin) < 1e-9)) bad++; // the number is the ball's own
      if (v.verdict === 'goal' && truth.some((m) => m > v.margin + 0.02)) bad++; // ...its deepest point
    }
    if (verdicts.length > 1) bad++;
  }
  ok(bad === 0, `${shots} shots, ${goals} goals: every verdict agrees with the play and its number is the ball's deepest point (${bad} bad)`);
  ok(shown.no_goal >= 5, `real close calls happen: ${shown.goal} GOL, ${shown.no_goal} BRAK GOLA (saves / woodwork on the line)`);
  ok(shown.goal + shown.no_goal < shots * 0.04, `rare: ${(((shown.goal + shown.no_goal) / shots) * 100).toFixed(1)}% of shots`);
}

// ---- a real MatchEngine: a ball rolled to stop just over the line (bisection on its speed) is GOL · +n cm
{
  const events = [];
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 30000, difficulty: 'normal' });
  const shooter = engine.players.find((p) => p.team === 'red' && p.slot === 'FWD');
  const goalX = engine.oppGoalX('red');
  const fwd = Math.sign(goalX);
  const roll = (speed, watch = null) => {
    engine.players = [shooter];
    engine.phase = 'playing';
    engine.setPiece = null;
    engine.hitStopTimer = 0;
    engine.score.red = 0;
    shooter.pos.x = goalX - fwd * 12;
    shooter.pos.z = 6;
    const b = engine.ball;
    b.ownerId = null;
    shooter.hasBall = false;
    b.pos.x = goalX - fwd * 3;
    b.pos.z = 0.4;
    b.pos.y = R;
    launchBall(b, shooter, fwd * speed, 0, 0, { isShot: true, passTargetId: null, startOffset: 0 });
    b.pos.x = goalX - fwd * 3;
    b.pos.z = 0.4;
    b.pos.y = R;
    b.shotTeam = 'red';
    events.length = 0;
    let deepest = -Infinity;
    let scored = false;
    const out = [];
    for (let f = 0; f < 60 * 4; f++) {
      engine.update(DT);
      const st = engine.getState();
      deepest = Math.max(deepest, ballLineMargin(st.ball.pos, fwd));
      watch?.sample(st.ball, DT, { held: st.players.some((p) => p.hasBall) });
      for (const e of events) {
        watch?.note(e);
        if (e.type === 'goal') scored = true;
      }
      events.length = 0;
      const v = watch?.poll();
      if (v) out.push(v);
      if (engine.phase !== 'playing' && engine.phase !== 'goal') break;
    }
    return { deepest, scored, out };
  };
  for (const wantCm of [3, 9]) {
    let lo = 1;
    let hi = 12;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (roll(mid).deepest * GL.CM_PER_UNIT < wantCm) lo = mid;
      else hi = mid;
    }
    const r = roll((lo + hi) / 2, new GoalLineWatch());
    const cm = marginToCm(r.deepest);
    ok(r.scored && r.out.length === 1 && r.out[0].verdict === 'goal' && r.out[0].cm === cm && Math.abs(cm - wantCm) <= 1,
      `real engine, a ball stopping ${wantCm} cm over: scored, GOL · ${formatLineCm(r.out[0]?.cm ?? 0)} (deepest ${(r.deepest * GL.CM_PER_UNIT).toFixed(2)} cm)`);
  }
  // a little short: the engine gives no goal (and with no event, the watch says nothing)
  const short = roll(1.5, new GoalLineWatch());
  ok(!short.scored && short.out.length === 0, `real engine, a ball stopping short (${(short.deepest * GL.CM_PER_UNIT).toFixed(0)} cm): no goal, no graphic`);
}

// ---- a real MatchEngine: line clearances (LineClearCore keeps the ball's smallest reserve)
{
  const events = [];
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 30000, difficulty: 'normal' });
  const all = engine.players.slice();
  const shooter = all.find((p) => p.team === 'red' && p.slot === 'FWD');
  const def = all.find((p) => p.team === 'blue' && p.slot === 'DEF_L');
  const gk = all.find((p) => p.team === 'blue' && p.isGK);
  const goalX = engine.oppGoalX('red');
  const lc = new LineClearCore({ engine, humans: [], aiClears: true });
  let seqs = 0;
  let marginOk = 0;
  let snapClean = true;
  let shown = 0;
  let bad = 0;
  for (let i = 0; i < 160; i++) {
    engine.players = [shooter, def, gk];
    engine.phase = 'playing';
    engine.setPiece = null;
    engine.hitStopTimer = 0;
    lc.resetMatch();
    lc.always = true;
    const w = new GoalLineWatch();
    gk.pos.x = goalX - 6;
    gk.pos.z = 8;
    gk.vel.x = gk.vel.z = 0;
    gk.diveTimer = 0;
    const bz = rnd(-6, 6);
    const bx = goalX - rnd(7, 12);
    const tz = rnd(-3, 3);
    shooter.pos.x = bx - 1;
    shooter.pos.z = bz;
    const ix = goalX - rnd(0.1, 3.5);
    const f = (ix - bx) / (goalX - bx);
    Object.assign(def, { stunTimer: 0, scripted: false });
    def.pos.x = ix;
    def.pos.z = bz + (tz - bz) * f + rnd(-1.5, 1.5);
    def.vel.x = def.vel.z = 0;
    const b = engine.ball;
    b.ownerId = null;
    for (const p of engine.players) p.hasBall = false;
    b.pos.x = bx;
    b.pos.z = bz;
    b.pos.y = R;
    const sp = rnd(14, 24);
    const dd = Math.hypot(goalX - bx, tz - bz);
    launchBall(b, shooter, ((goalX - bx) / dd) * sp, rnd(0, 3), ((tz - bz) / dd) * sp, { isShot: true, passTargetId: null });
    b.shotInFlight = true;
    b.shotTeam = 'red';
    b.lastTouchTeam = 'red';
    b.flightSeq = (b.flightSeq || 0) + 1;
    events.length = 0;
    let seen = false;
    let lastMargin = null;
    let deepest = -Infinity;
    let scored = false;
    const verdicts = [];
    for (let k = 0; k < 240; k++) {
      const sc = lc.preStep(DT, false);
      engine.update(DT * sc);
      lc.postStep(DT, DT * sc);
      const st = engine.getState();
      if (lc.seq) {
        seen = true;
        if (!lc.seq.applied) deepest = Math.max(deepest, ballLineMargin(st.ball.pos, Math.sign(goalX)));
        lastMargin = lc.status().lineMargin;
        const snap = lc.snapshot();
        if (snap && 'lineMargin' in snap) snapClean = false;
      }
      w.sample(st.ball, DT * sc, { held: st.players.some((p) => p.hasBall) });
      for (const e of events) {
        w.note(e);
        if (e.type === 'goal') scored = true;
      }
      events.length = 0;
      const v = w.poll();
      if (v) verdicts.push(v);
    }
    if (!seen) continue;
    seqs++;
    if (Number.isFinite(lastMargin) && lastMargin < 0 && Math.abs(lastMargin - deepest) < 0.35) marginOk++;
    for (const v of verdicts) {
      shown++;
      if ((v.verdict === 'goal') !== scored) bad++;
    }
  }
  ok(seqs > 50, `line clearances played: ${seqs}`);
  ok(marginOk === seqs, `LineClearCore keeps the ball's smallest reserve (seq.lineMargin, < 0 and = the ball's deepest point): ${marginOk}/${seqs}`);
  ok(snapClean, 'the online snapshot does not carry it (no protocol change)');
  ok(shown > 5 && bad === 0, `clearances off the line show BRAK GOLA: ${shown}, against the play: ${bad}`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
