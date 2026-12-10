// KLOCKOWA ŻONGLERKA (src/ui/lobbyJuggle.js) + MAPA GRY (src/ui/matchTracker.js): the pure logic of both.
//   node scripts/test_lobby_juggle_match_map.mjs
const {
  JUGGLE_TUNING: J,
  JUGGLE_BEST_KEY,
  createJuggle,
  stepJuggle,
  kickJuggle,
  inReach,
  juggleGravity,
  loadJuggleBest,
  saveJuggleBest,
} = await import('../src/ui/lobbyJuggle.js');
const { MatchTracker, TRACKER_TUNING, percentages } = await import('../src/ui/matchTracker.js');

let checks = 0;
const ok = (cond, msg) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks++;
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// a repeatable rng
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const run = (g, sec, step = 1 / 60) => {
  const evs = [];
  for (let t = 0; t < sec - 1e-9; t += step) evs.push(stepJuggle(g, step));
  return evs;
};
const fallIntoReach = (g) => {
  for (let i = 0; i < 2000 && !inReach(g); i++) stepJuggle(g, 1 / 120);
  return inReach(g);
};

// =====================================================================================================
// KLOCKOWA ŻONGLERKA
// =====================================================================================================
{
  // the first ball falls from the top; a swing while it is still high: too early (and a short lockout)
  const g = createJuggle({ rng: seeded(3) });
  ok(g.y === J.SERVE_Y && g.vy === 0 && g.phase === 'play' && g.count === 0, 'a new game serves from the top');
  ok(g.x >= J.R && g.x <= g.W - J.R, 'the serve is inside the walls');
  const early = kickJuggle(g, g.x);
  ok(!early.ok && early.reason === 'early' && g.cooldown > 0, `a kick at a high ball is too early (${early.reason})`);
  run(g, 0.05);
  ok(g.vy < 0, 'gravity pulls the ball down');

  // in reach: the kick sends it up with spin
  ok(fallIntoReach(g), 'the ball falls into the kick zone');
  const yKick = g.y;
  const k1 = kickJuggle(g, g.x);
  ok(k1.ok && k1.count === 1 && g.count === 1, 'a kick in reach counts');
  ok(g.vy > J.KICK_VY * 0.9, `the kick goes up (vy ${g.vy.toFixed(1)})`);
  ok(g.spin !== 0, 'the kick spins the ball');
  ok(kickJuggle(g, g.x).reason === 'cooldown', 'no double kick on the same contact');
  // apex: about KICK_VY² / 2G above the kick, under the top of the world
  let apex = g.y;
  for (let i = 0; i < 600 && g.vy > 0; i++) {
    stepJuggle(g, 1 / 120);
    apex = Math.max(apex, g.y);
  }
  const expected = yKick + (J.KICK_VY * J.KICK_VY) / (2 * J.G);
  ok(near(apex, expected, expected * 0.14), `apex ${apex.toFixed(1)} ≈ ${expected.toFixed(1)}`);
  ok(apex < J.H - J.R, `the ball stays in the picture (apex ${apex.toFixed(1)} < ${J.H - J.R})`);
}

{
  // a tap to the left of the ball sends it right, to the right of it sends it left; too far away: no kick
  const right = createJuggle({ rng: seeded(11), width: 160 });
  fallIntoReach(right);
  right.vx = 0;
  ok(kickJuggle(right, right.x - 12).ok && right.vx > 0, `tap left of the ball: it goes right (vx ${right.vx.toFixed(1)})`);
  const left = createJuggle({ rng: seeded(11), width: 160 });
  fallIntoReach(left);
  left.vx = 0;
  ok(kickJuggle(left, left.x + 12).ok && left.vx < 0, `tap right of the ball: it goes left (vx ${left.vx.toFixed(1)})`);
  const far = createJuggle({ rng: seeded(5), width: 160 });
  fallIntoReach(far);
  ok(kickJuggle(far, far.x + J.REACH_X + 5).reason === 'far' && far.count === 0, 'a tap far from the ball does not reach it');
  // keyboard / pad: no tap position, the kick still works (with a natural drift)
  const key = createJuggle({ rng: seeded(8) });
  fallIntoReach(key);
  ok(kickJuggle(key, null).ok && Math.abs(key.vx) <= J.MAX_VX, 'a keyboard / pad kick (no position) works');
}

{
  // a long rally: walls hold the ball, it never flies out of the top, the rhythm quickens a little (capped)
  const g = createJuggle({ rng: seeded(21), width: 120 });
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  const g0 = juggleGravity(g);
  let droppedAt = null;
  for (let i = 0; i < 40 * 600 && g.count < 40; i++) {
    if (stepJuggle(g, 1 / 120).dropped != null && droppedAt == null) droppedAt = g.last;
    minX = Math.min(minX, g.x);
    maxX = Math.max(maxX, g.x);
    maxY = Math.max(maxY, g.y);
    // kick it from the side a little (a player's taps are never exact)
    if (inReach(g) && g.y < 24) kickJuggle(g, g.x + (i % 2 ? 6 : -6));
  }
  ok(droppedAt == null, `the rally never drops while kicked in time (dropped at ${droppedAt})`);
  ok(g.count === 40, `40 kicks in a row (${g.count})`);
  ok(minX >= J.R - 1e-9 && maxX <= g.W - J.R + 1e-9, `the walls keep the ball in (${minX.toFixed(1)}..${maxX.toFixed(1)})`);
  ok(maxY < J.H - J.R, `never out of the top (${maxY.toFixed(1)})`);
  ok(juggleGravity(g) > g0 && juggleGravity(g) <= J.G * J.G_MAX_MULT + 1e-9, 'gravity grows with the run, capped');
}

{
  // the ground: the run ends, the count is kept for the "dropped" note, then a new ball is served
  const g = createJuggle({ rng: seeded(4) });
  fallIntoReach(g);
  kickJuggle(g, g.x);
  for (let i = 0; i < 400 && !inReach(g); i++) stepJuggle(g, 1 / 120);
  kickJuggle(g, g.x);
  ok(g.count === 2, 'two kicks');
  let dropped = null;
  for (let i = 0; i < 2000 && dropped == null; i++) dropped = stepJuggle(g, 1 / 120).dropped;
  ok(dropped === 2 && g.phase === 'dropped' && g.last === 2, `the ground ends the run (dropped ${dropped})`);
  ok(g.y >= J.R - 1e-9, 'the ball never sinks into the grass');
  ok(kickJuggle(g, g.x).reason === 'dropped', 'no kicks while it lies on the grass');
  let served = false;
  for (let i = 0; i < 400 && !served; i++) served = stepJuggle(g, 1 / 120).served;
  ok(served && g.phase === 'play' && g.count === 0 && near(g.y, J.SERVE_Y, 3), 'a new ball comes from the top after the drop');
  // a long frame (tab in the background) is cut short, never a jump through the ground
  const h = createJuggle({ rng: seeded(9) });
  stepJuggle(h, 5);
  ok(h.y >= J.R - 1e-9 && Number.isFinite(h.y), 'a huge dt is clamped');
}

{
  // best: beaten during the run, the "new best" flash once per run (from RECORD_FLASH_MIN), saved
  const store = memStorage();
  ok(loadJuggleBest(store) === 0, 'no best saved: 0');
  ok(saveJuggleBest(store, 5) === 5 && store.m.get(JUGGLE_BEST_KEY) === '5', `saved under ${JUGGLE_BEST_KEY}`);
  ok(saveJuggleBest(store, 3) === 5 && loadJuggleBest(store) === 5, 'a lower score never overwrites the best');
  store.setItem(JUGGLE_BEST_KEY, 'abc');
  ok(loadJuggleBest(store) === 0, 'garbage in storage: 0');
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  ok(loadJuggleBest(broken) === 0 && saveJuggleBest(broken, 7) === 7, 'blocked storage: no crash');
  ok(loadJuggleBest(null) === 0, 'no storage: 0');

  const g = createJuggle({ rng: seeded(2), best: 4 });
  const flashes = [];
  let newBest = 0;
  for (let i = 0; i < 20000 && g.count < 8; i++) {
    stepJuggle(g, 1 / 120);
    if (inReach(g) && g.y < 22) {
      const r = kickJuggle(g, g.x);
      if (r.newBest) newBest++;
      if (r.record) flashes.push(r.count);
    }
  }
  ok(g.best === 8 && newBest === 4, `the best follows the run past 4 (best ${g.best}, new bests ${newBest})`);
  ok(flashes.length === 1 && flashes[0] === 5, `one flash when the old best (4) falls (${flashes})`);
  const fresh = createJuggle({ rng: seeded(2), best: 0 });
  const f2 = [];
  for (let i = 0; i < 20000 && fresh.count < 5; i++) {
    stepJuggle(fresh, 1 / 120);
    if (inReach(fresh) && fresh.y < 22) {
      const r = kickJuggle(fresh, fresh.x);
      if (r.record) f2.push(r.count);
    }
  }
  ok(f2.length === 1 && f2[0] === J.RECORD_FLASH_MIN, `first ever best: the flash waits for ${J.RECORD_FLASH_MIN} kicks (${f2})`);
}

// =====================================================================================================
// MAPA GRY (matchTracker.js)
// =====================================================================================================
const C = TRACKER_TUNING.GRID_COLS;
const R = TRACKER_TUNING.GRID_ROWS;
ok(C === 12 && R === 8, 'a 12 × 8 grid');
const player = (id, team, hasBall = false, surname = id) => ({ id, team, hasBall, data: { name: surname, surname } });
const SQUAD = [player('red_0', 'red'), player('red_1', 'red'), player('red_2', 'red'), player('blue_0', 'blue'), player('blue_1', 'blue')];
const st = ({ x = 0, z = 0, owner = null, phase = 'playing', red = 1, clockSec = 10, half = 1, H = 120, lastTouch = null, extraTime = 0 } = {}) => ({
  phase,
  clockSec,
  half,
  halfDurationSec: H,
  extraTime,
  attackDir: { red, blue: -red },
  ball: { pos: { x, y: 0.2, z }, lastTouchTeam: lastTouch },
  players: SQUAD.map((p) => ({ ...p, hasBall: p.id === owner })),
});
const cellOf = (fx, fz) =>
  Math.min(R - 1, Math.floor(((fz + 19) / 38) * R)) * C + Math.min(C - 1, Math.floor(((fx + 30) / 60) * C));

{
  const tr = new MatchTracker();
  // 1st half: red attacks +X; the ball near the rival's goal with red on it
  tr.update(st({ x: 25, z: 0, owner: 'red_0' }), 0.25);
  ok(tr.samples === 1, `one sample per ${TRACKER_TUNING.SAMPLE_SEC} s (${tr.samples})`);
  ok(tr.heat.red[cellOf(25, 0)] === 1 && cellOf(25, 0) === 4 * 12 + 11, 'the ball at (25, 0) lands in cell row 4, col 11');
  ok(tr.thirds[2] === 1, 'near the rival goal: the third under the rival goal');
  // 2nd half: ends changed (red attacks -X); the same spot near the rival's goal is now at x = -25
  tr.update(st({ x: -25, z: -10, owner: 'red_1', red: -1, half: 2, clockSec: 130 }), 0.25);
  ok(tr.heat.red[cellOf(25, 10)] === 1, '2nd half: (-25, -10) folds to (25, 10), still the rival end (red attacks right on the map)');
  ok(tr.thirds[2] === 2, '2nd half: still the third under the rival goal');
  // 2nd half, red under pressure at its own goal (x = +27 now): folds to the left (red's goal)
  tr.update(st({ x: 27, z: 5, owner: 'blue_0', red: -1, half: 2, clockSec: 140 }), 0.25);
  ok(tr.heat.blue[cellOf(-27, -5)] === 1 && tr.thirds[0] === 1, "2nd half: red's own goal is on the left of the map");
  // a loose ball: the last touch decides; no touch yet: 'none'
  tr.update(st({ x: 0, z: 0, lastTouch: 'blue', red: -1, half: 2 }), 0.25);
  ok(tr.heat.blue[cellOf(0, 0)] === 1, 'a loose ball counts for the last toucher');
  tr.update(st({ x: 0, z: 18.9 }), 0.25);
  ok(tr.heat.none[cellOf(0, 18.9)] === 1, 'nobody touched it yet: neutral');
  // edges: the corner flags fold into the corner cells, past the line is clamped
  tr.update(st({ x: 40, z: -30, owner: 'red_0' }), 0.25);
  ok(tr.heat.red[0 * C + (C - 1)] === 1, 'out past the corner: clamped into the corner cell');
}

{
  // only live play: pause (dt 0), the goal celebration, half time, the shootout add nothing
  const tr = new MatchTracker();
  tr.update(st({ owner: 'red_0' }), 0);
  tr.update(st({ owner: 'red_0', phase: 'goal' }), 1);
  tr.update(st({ owner: 'red_0', phase: 'halftime' }), 1);
  tr.update(st({ owner: 'red_0', phase: 'set_piece' }), 1);
  ok(tr.samples === 0, `paused / celebrating / half time / set piece: no samples (${tr.samples})`);
  // 0.1 s frames: one sample every 0.25 s of play
  for (let i = 0; i < 100; i++) tr.update(st({ x: (i % 20) - 10, owner: 'red_0' }), 0.1);
  ok(tr.samples === 40, `10 s of play: 40 samples (${tr.samples})`);
  // a 3 s stall (a long frame) adds at most a few samples, not twelve
  tr.update(st({ owner: 'red_0' }), 3);
  ok(tr.samples <= 44, `a long frame is capped (${tr.samples})`);
  tr.handleEvent({ type: 'shootout_start' });
  const before = tr.samples;
  tr.update({ ...st({ owner: 'red_0' }), shootout: { kicks: [] } }, 1);
  ok(tr.samples === before, 'the shootout adds no samples');
}

{
  // the thirds add up to exactly 100
  ok(percentages([1, 1, 1]).join() === '34,33,33', `1/1/1 -> 34/33/33 (${percentages([1, 1, 1])})`);
  ok(percentages([0, 0, 0]).join() === '0,0,0', 'nothing counted: zeros');
  ok(percentages([2, 1]).join() === '67,33', '2:1 -> 67/33');
  const rng = seeded(77);
  for (let n = 0; n < 200; n++) {
    const c = [Math.floor(rng() * 500), Math.floor(rng() * 500), Math.floor(rng() * 500) + 1];
    const p = percentages(c);
    ok(p.reduce((a, b) => a + b, 0) === 100 && p.every((v) => v >= 0), `random thirds add up to 100 (${c} -> ${p})`);
  }
  const tr = new MatchTracker();
  for (let i = 0; i < 77; i++) tr.update(st({ x: -60 + ((i * 7.3) % 120) / 1, z: (i % 9) - 4, owner: i % 3 ? 'red_0' : 'blue_0' }), 0.25);
  const m = tr.getMap();
  ok(m.cols === 12 && m.rows === 8 && m.red.length === 96 && m.blue.length === 96 && m.none.length === 96, 'the map: 96 cells per side');
  ok(m.samples === 77 && m.zones.reduce((a, b) => a + b, 0) === 100, `the map's thirds add up to 100 (${m.zones})`);
  const cells = m.red.reduce((a, b) => a + b, 0) + m.blue.reduce((a, b) => a + b, 0) + m.none.reduce((a, b) => a + b, 0);
  ok(cells === 77, 'every sample is in exactly one cell');
  ok(m.zoneTeams.every((z) => z == null || z[0] + z[1] === 100), "each third's red / blue share adds up to 100");
  ok(new MatchTracker().getMap().zones === null, 'no play: no thirds');
}

{
  // the match's flow: per minute, + when red pushes at the rival goal, - when blue pushes at red's (both halves)
  const tr = new MatchTracker();
  for (let s = 0; s < 60; s += 0.25) tr.update(st({ x: 26, owner: 'red_0', clockSec: s }), 0.25); // 1st half: red at the rival goal
  for (let s = 120; s < 180; s += 0.25) tr.update(st({ x: 26, owner: 'blue_0', clockSec: s, half: 2, red: -1 }), 0.25); // 2nd half: x +26 is red's goal now
  const flow = tr.getTimeline().flow;
  ok(Array.isArray(flow) && flow.length > 40, `a flow point per minute with play (${flow.length})`);
  ok(flow.every((p) => p.v >= -1 && p.v <= 1 && Number.isInteger(p.m)), 'flow values in -1..1 by minute');
  const early = flow.filter((p) => p.m <= 20);
  const late = flow.filter((p) => p.m >= 46 && p.m <= 66);
  ok(early.length && early.every((p) => p.v > 0.8), `red pressing in the 1st half: up (${early[0]?.v})`);
  ok(late.length && late.every((p) => p.v < -0.8), `blue pressing at red's goal after the change of ends: down (${late[0]?.v})`);
  tr.reset();
  ok(tr.getTimeline().flow.length === 0, 'reset: no flow');
}

{
  // the timeline
  const tr = new MatchTracker();
  tr.update(st({ clockSec: 20, owner: 'red_0' }), 0.25);
  ok(tr.minute() === 8, `minute of 20 s in a 2 × 120 s match: 8 (${tr.minute()})`);
  // a shot that hits the post (no team on the post event: the shot's team), then a goal
  tr.handleEvent({ type: 'shot', team: 'red', playerId: 'red_2', pos: { x: 20, z: 1 }, kind: 'shot' });
  tr.handleEvent({ type: 'post', side: 1, pos: { x: 30, y: 1, z: 3.8 } });
  tr.handleEvent({ type: 'post', side: 1, bar: true }); // the same shot rattles the bar: one entry
  tr.update(st({ clockSec: 60, owner: 'red_0' }), 3);
  tr.handleEvent({ type: 'goal', team: 'red', minute: 23, player: { surname: 'Rodado' }, score: { red: 1, blue: 0 } });
  // online the same goal also comes as goal_scored: one entry
  tr.handleEvent({ type: 'goal_scored', team: 'red', minute: 23, player: { surname: 'Rodado' }, score: { red: 1, blue: 0 } });
  tr.handleEvent({ type: 'card', team: 'blue', playerId: 'blue_1', player: { surname: 'Kowal' }, card: 'yellow', minute: 31 });
  tr.handleEvent({ type: 'card', team: 'blue', playerId: 'blue_1', player: { surname: 'Kowal' }, card: 'red', secondYellow: true, minute: 70 });
  // a Krakoska piłka: red passes along 0 -> 1 -> 2 -> 0 ... (9 passes), then blue wins it
  const order = ['red_0', 'red_1', 'red_2'];
  for (let i = 0; i <= 9; i++) tr.update(st({ clockSec: 200 + i, half: 2, red: -1, owner: order[i % 3] }), 0.1);
  tr.update(st({ clockSec: 212, half: 2, red: -1, owner: 'blue_0' }), 0.1);
  // an own goal by blue's defender for red (team = who gets the goal)
  tr.handleEvent({ type: 'goal', team: 'red', minute: 88, isOwnGoal: true, player: { surname: 'Pech' }, score: { red: 2, blue: 0 } });
  const tl = tr.getTimeline();
  const kinds = tl.events.map((e) => `${e.kind}:${e.team}:${e.minute}`);
  ok(tl.events.filter((e) => e.kind === 'goal').length === 2, `two goals, the online twin skipped (${kinds})`);
  ok(tl.events.filter((e) => e.kind === 'woodwork').length === 1, 'one woodwork entry for the post + bar of one shot');
  const ww = tl.events.find((e) => e.kind === 'woodwork');
  ok(ww.team === 'red' && ww.player?.surname === 'red_2', "the woodwork goes to the shooter's side, with his name");
  ok(tl.events.some((e) => e.kind === 'yellow' && e.minute === 31) && tl.events.some((e) => e.kind === 'red' && e.secondYellow && e.minute === 70), 'cards with minutes');
  const combo = tl.events.find((e) => e.kind === 'combo');
  ok(combo && combo.team === 'red' && combo.n === 9, `a Krakoska piłka run on the timeline, its length kept up to date (${combo?.n})`);
  ok(combo.minute === 78, `the run's minute from the clock (the 7th pass at 207 s of 2 × 120: 78'; got ${combo.minute})`);
  ok(tl.events.find((e) => e.ownGoal)?.player?.surname === 'Pech', 'the own goal is marked');
  ok(tl.events.every((e, i, a) => i === 0 || a[i - 1].minute <= e.minute), 'sorted by minute');
  ok(tl.end === 90 && tl.halfMinute === 45 && tl.extra === 0, 'a 90-minute line with the half-time mark');
  ok(tr.streak.red === 9, 'the pass run also feeds the longest streak');

  // the analysis still has the shot map, plus the game map and the timeline
  const a = tr.getAnalysis(null);
  ok(Array.isArray(a.shots) && a.shots[0].outcome === 'woodwork' && a.map && a.timeline, 'getAnalysis: shots + map + timeline');
  ok(JSON.stringify(a).length < 20000, 'the analysis is small');
}

{
  // extra time (golden goal): the line runs to 105 / 120, the minute from the clock
  const tr = new MatchTracker();
  tr.update(st({ clockSec: 120, owner: 'red_0' }), 0.25);
  ok(tr.minute() === 45, `end of the 1st half: 45' (${tr.minute()})`);
  tr.update(st({ clockSec: 240, half: 2, red: -1, owner: 'red_0' }), 0.25);
  ok(tr.minute() === 90, `end of the 2nd half: 90' (${tr.minute()})`);
  tr.update(st({ clockSec: 270, half: 3, red: 1, extraTime: 1, owner: 'red_0' }), 0.25);
  ok(tr.minute() === 98, `30 s into the golden-goal period: 98' (${tr.minute()})`);
  tr.handleEvent({ type: 'goal', team: 'blue', player: { surname: 'Zloty' }, score: { red: 0, blue: 1 } });
  const tl = tr.getTimeline();
  ok(tl.extra === 1 && tl.end === 105, `extra time: the line ends at 105' (${tl.end})`);
  ok(tl.events[0].minute === 98, "a goal without a minute takes the clock's");
}

{
  // reset (a new match / a rematch): everything from before is gone
  const tr = new MatchTracker();
  for (let i = 0; i < 20; i++) tr.update(st({ x: i, owner: 'red_0', clockSec: 100, half: 2, red: -1 }), 0.25);
  tr.handleEvent({ type: 'goal', team: 'red', minute: 50, player: { surname: 'A' }, score: { red: 1, blue: 0 } });
  tr.handleEvent({ type: 'shootout_start' });
  ok(tr.samples > 0 && tr.events.length === 1, 'a match with data');
  tr.reset();
  const m = tr.getMap();
  const tl = tr.getTimeline();
  ok(tr.samples === 0 && m.zones === null && m.red.every((v) => v === 0) && m.blue.every((v) => v === 0), 'reset: an empty map');
  ok(tl.events.length === 0 && tl.end === 90 && !tl.shootout, 'reset: an empty timeline');
  ok(tr.attackDir.red === 1 && tr.clock.half === 1 && tr.clock.extraTime === 0, 'reset: the 1st half again');
  // the rematch's goal 1-0 again is not taken for the old match's twin
  tr.update(st({ owner: 'red_0' }), 0.25);
  tr.handleEvent({ type: 'goal', team: 'red', minute: 5, player: { surname: 'B' }, score: { red: 1, blue: 0 } });
  ok(tr.getTimeline().events.length === 1 && tr.samples === 1, 'the rematch starts its own map and timeline');
  // shootout kicks are not timeline goals
  tr.handleEvent({ type: 'shootout_start' });
  tr.handleEvent({ type: 'goal', team: 'blue', minute: 90, score: { red: 1, blue: 1 }, shootout: true });
  tr.handleEvent({ type: 'card', team: 'blue', card: 'yellow', minute: 90 });
  ok(tr.getTimeline().events.length === 1, 'nothing from the shootout on the timeline');
  ok(tr.getTimeline().shootout === true, 'the timeline notes the shootout');
}

console.log(`OK: ${checks} checks (lobby juggle + match map)`);
