// ROZWAŁKA · the 'swap', 'rubber', 'ticking' and 'clone' crates and GRUZ (game/mayhem.js): through the real MatchEngine.
//   swap       ZAMIANA MURÓW: the two walls change goals (brick for brick); two walls alike: it is a hammer
//   rubber     KAUCZUK: a dropped ball comes back up much higher than a normal one, for RUBBER_SEC; then it does not
//   ticking    TYKAJĄCA PIŁKA: after TICK_SEC the man on the ball and everybody near go down, a wall near it
//              loses bricks, the ball flies off; a goal before that calls it off
//   clone      KLON: a fifth man (one of the two who sit out) for CLONE_SEC, then four again; gone at a kickoff;
//              nobody on the bench: turbo
//   rubble     GRUZ: bricks knocked out leave heaps in that goal's box (RUBBLE_MAX a goal), a ball along the
//              grass hops off one and turns, a man in one is slower, each is gone after RUBBLE_SEC (15 s)
//   matches    whole matches with the four crates dropped all the time: no NaN, the ball stays in the cage,
//              4 or 5 men a side, every clone leaves, every heap is in a box and lives RUBBLE_SEC at most
//
//   node scripts/test_mayhem_crates.mjs [matches=4] [halfSec=60]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { MAYHEM as M, WALL_BRICKS } from '../src/game/mayhem.js';
import { ownGoalX } from '../src/game/sides.js';

setWeatherRules('clear');
const MATCHES = Number(process.argv[2]) || 4;
const HALF_SEC = Number(process.argv[3]) || 60;
const dt = 1 / 60;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const standing = (w) => w.reduce((a, b) => a + b, 0);

/** A ROZWAŁKA match in open play, the computer on both sides; nothing random happens unless asked. */
function freshEngine(events = []) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  const m = engine.mayhem;
  m.crateT = 1e9;
  m.dragonT = 1e9;
  m.boltT = 1e9;
  m.quakeT = 1e9;
  m.tornadoT = 1e9;
  m.mushroomT = null;
  m.multiballT = null;
  return engine;
}

/** A landed crate under this man's feet: the next tick he takes it. */
function give(engine, kind, p) {
  const m = engine.mayhem;
  m.crates.push({ id: ++m.seq, kind, x: p.pos.x, z: p.pos.z, age: M.CRATE_FALL_SEC + 0.1, life: 16 });
  engine.update(dt);
}

/** Everybody in a corner and on the floor, so the ball is alone. */
function clearPitch(engine, stun = 30) {
  engine.ball.ownerId = null;
  let i = 0;
  for (const p of engine.players) {
    p.hasBall = false;
    p.pos.x = (p.team === 'red' ? -1 : 1) * (2 + (i++ % 4) * 1.5);
    p.pos.z = -PITCH.HALF_WIDTH + 1.2;
    p.vel.x = p.vel.z = 0;
    p.stunTimer = stun;
  }
}

const outfield = (engine, team) => engine.players.find((p) => p.team === team && !p.isGK);

// ---------------------------------------------------------------------------------------------------- swap
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  const p = outfield(engine, 'red');
  // two whole walls: nothing to swap, the crate is a hammer
  give(engine, 'swap', p);
  const pick = events.find((e) => e.type === 'mayhem_pickup');
  ok(pick?.kind === 'hammer' && standing(m.walls.blue) < WALL_BRICKS.length, 'swap: two walls alike make it a hammer');
  // red's wall badly holed, blue's nearly whole: red takes the crate
  for (let i = 0; i < WALL_BRICKS.length; i++) m.walls.red[i] = i % 3 === 0 ? 1 : 0;
  const red0 = Array.from(m.walls.red);
  const blue0 = Array.from(m.walls.blue);
  events.length = 0;
  give(engine, 'swap', p);
  const sw = events.find((e) => e.type === 'mayhem_swap');
  const same = (a, b) => a.every((v, i) => v === b[i]);
  ok(Boolean(sw) && same(Array.from(m.walls.red), blue0) && same(Array.from(m.walls.blue), red0), 'swap: the walls changed goals brick for brick');
  ok(sw && sw.got.red.length === blue0.filter((v, i) => v && !red0[i]).length && sw.left.red === standing(m.walls.red), 'swap: the event says what each goal got');
  const st = engine.getState().mayhem;
  ok(st.left.red === standing(m.walls.red) && st.left.blue === standing(m.walls.blue), 'swap: the snapshot counts the new walls');
}

// ---------------------------------------------------------------------------------------------------- rubber
{
  const drop = (rubber) => {
    const engine = freshEngine();
    const m = engine.mayhem;
    if (rubber) give(engine, 'rubber', outfield(engine, 'red'));
    clearPitch(engine);
    const b = engine.ball;
    b.pos.x = 0;
    b.pos.z = 6;
    b.pos.y = 6;
    b.vel.x = b.vel.y = b.vel.z = 0;
    let landed = false;
    let top = 0;
    for (let i = 0; i < 60 * 3; i++) {
      engine.update(dt);
      if (b.pos.y <= BALL_RADIUS + 0.02) landed = true;
      else if (landed && top >= 0) {
        if (b.vel.y <= 0) break; // the top of the first bounce
        top = Math.max(top, b.pos.y);
      }
    }
    return { top, engine, m };
  };
  const plain = drop(false);
  const rub = drop(true);
  ok(rub.top > plain.top * 2 && rub.top > 3.5, `rubber: a ball dropped from 6 comes back to ${rub.top.toFixed(1)} (a normal one to ${plain.top.toFixed(1)})`);
  ok(rub.engine.getState().mayhem.rubber?.t > 0, 'rubber: the snapshot carries its clock');
  for (let i = 0; i < 60 * (M.RUBBER_SEC + 1); i++) rub.engine.update(dt);
  ok(!rub.engine.getState().mayhem.rubber && !(rub.engine.ball.bouncy > 0), `rubber: over after ${M.RUBBER_SEC} s`);
  // the glass gives it pace but never past the cap
  const ev = [];
  const engine = freshEngine(ev);
  give(engine, 'rubber', outfield(engine, 'red'));
  clearPitch(engine);
  const b = engine.ball;
  b.pos.x = -18; // (away from the men lying in the corner)
  b.pos.z = 0;
  b.pos.y = 1;
  b.vel.x = 0;
  b.vel.y = 2;
  b.vel.z = 38;
  let worst = 0;
  let hits = 0;
  for (let i = 0; i < 60 * 6; i++) {
    engine.update(dt);
    worst = Math.max(worst, Math.hypot(b.vel.x, b.vel.y, b.vel.z));
  }
  hits = ev.filter((e) => e.type === 'mayhem_glass').length;
  ok(hits >= 3 && worst <= M.RUBBER_MAX_SPEED * 1.08, `rubber: ${hits} bounces off the glass, never faster than ${worst.toFixed(1)} (cap ${M.RUBBER_MAX_SPEED})`);
}

// ---------------------------------------------------------------------------------------------------- ticking
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  const red = outfield(engine, 'red');
  give(engine, 'ticking', red);
  ok(m.ticking && Math.abs(m.ticking.t - M.TICK_SEC) < 0.1 && engine.getState().mayhem.ticking?.dur === M.TICK_SEC, 'ticking: the clock starts');
  // a blue man holds it by red's goal, a red man stands by, another far away
  clearPitch(engine, 0);
  const holder = outfield(engine, 'blue');
  const gx = ownGoalX('red');
  const side = Math.sign(gx);
  holder.pos.x = gx - side * 5;
  holder.pos.z = 1;
  holder.stunTimer = 0;
  const near = red;
  near.pos.x = holder.pos.x - side * 1.5;
  near.pos.z = 2;
  const far = engine.players.find((p) => p.team === 'red' && !p.isGK && p !== near);
  far.pos.x = -gx * 0.5;
  far.pos.z = 0;
  const b = engine.ball;
  const hold = () => {
    b.ownerId = holder.id;
    holder.hasBall = true;
    holder.scripted = true; // (he just stands there with it)
    holder.pos.x = gx - side * 5;
    holder.pos.z = 1;
    holder.vel.x = holder.vel.z = 0;
    b.pos.x = holder.pos.x;
    b.pos.z = holder.pos.z;
    b.pos.y = BALL_RADIUS;
    near.pos.x = holder.pos.x - side * 1.5;
    near.pos.z = 2;
    near.vel.x = near.vel.z = 0;
    near.scripted = true;
    far.pos.x = -gx * 0.5;
    far.pos.z = 0;
    far.scripted = true;
  };
  const bricks0 = standing(m.walls.red);
  events.length = 0;
  let blast = null;
  for (let i = 0; i < 60 * (M.TICK_SEC + 1) && !blast; i++) {
    hold();
    engine.update(dt);
    blast = events.find((e) => e.type === 'mayhem_blast') || null;
  }
  ok(Boolean(blast) && blast.ownerId === holder.id && blast.team === 'blue', 'ticking: it goes off at the man who has it');
  ok(holder.stunTimer > 1 && near.stunTimer > 1 && !(far.stunTimer > 0), 'ticking: he and the man beside him go down, the far one does not');
  ok(b.ownerId == null && b.vel.y > 10, 'ticking: the ball flies off');
  ok(standing(m.walls.red) === bricks0 - M.TICK_BRICKS && events.some((e) => e.type === 'mayhem_wall' && e.blast && e.team === 'red'), `ticking: the wall near it loses ${M.TICK_BRICKS} bricks`);
  ok(m.ticking == null && m.rubble.some((h) => h.team === 'red'), 'ticking: over, and the bricks lie in the box');
  // the computer gets rid of it in time
  let dumped = 0;
  let own = 0;
  for (let k = 0; k < 12; k++) {
    const ev2 = [];
    const e2 = freshEngine(ev2);
    const m2 = e2.mayhem;
    give(e2, 'ticking', outfield(e2, 'red'));
    for (let i = 0; i < 60 * (M.TICK_SEC + 0.5) && m2.ticking; i++) e2.update(dt);
    const bl = ev2.find((e) => e.type === 'mayhem_blast');
    if (!bl) continue;
    if (bl.ownerId == null) dumped++;
    else own++;
  }
  ok(dumped + own >= 6 && dumped >= own, `ticking: the computer mostly gets rid of it (${dumped} blasts with nobody on it, ${own} at a man's feet)`);
}

// ---------------------------------------------------------------------------------------------------- clone
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  const p = outfield(engine, 'red');
  ok(engine.players.length === 8 && engine.sentOff.length === 4, 'clone: four a side, two a side sit out');
  give(engine, 'clone', p);
  const c = m.clone;
  const man = c ? engine.players.find((q) => q.id === c.id) : null;
  ok(Boolean(man) && man.team === 'red' && !man.isGK && man.mayhemClone && !man.offPitch && !man.sentOff, 'clone: a fifth red man is on the pitch');
  ok(engine.players.length === 9 && engine.sentOff.length === 3 && Math.hypot(man.pos.x - p.pos.x, man.pos.z - p.pos.z) < 3.5, 'clone: he comes on beside the man who took the crate');
  const st = engine.getState();
  ok(st.mayhem.clone?.id === man.id && st.players.find((q) => q.id === man.id)?.clone === true && !st.players.find((q) => q.id === man.id)?.hidden, 'clone: the snapshot shows him');
  // he plays: he moves about in the next seconds
  const at = { x: man.pos.x, z: man.pos.z };
  let moved = 0;
  for (let i = 0; i < 60 * 4; i++) {
    engine.update(dt);
    if (m.clone) moved = Math.max(moved, Math.hypot(man.pos.x - at.x, man.pos.z - at.z));
  }
  ok(moved > 2, `clone: he joins in (moved ${moved.toFixed(1)})`);
  // taken again: the clock is wound back up, still one clone
  if (m.clone) {
    give(engine, 'clone', outfield(engine, 'red'));
    ok(m.clone && m.clone.t > M.CLONE_SEC - 0.1 && engine.players.length === 9, 'clone: taken again winds his clock back up');
  }
  // the rivals take one: theirs replaces ours (one clone at a time)
  give(engine, 'clone', outfield(engine, 'blue'));
  ok(m.clone?.team === 'blue' && engine.players.length === 9 && engine.players.filter((q) => q.team === 'red').length === 4, 'clone: the rivals take one: theirs is on, ours is gone');
  let goneAt = null;
  for (let i = 0; i < 60 * (M.CLONE_SEC + 1); i++) {
    engine.update(dt);
    if (!m.clone && goneAt == null) goneAt = i * dt;
  }
  ok(goneAt != null && goneAt <= M.CLONE_SEC + 0.5 && engine.players.length === 8 && engine.sentOff.length === 4, `clone: gone after ${goneAt?.toFixed(1)} s, four a side again`);
  ok(engine.sentOff.every((q) => q.benched && q.offPitch && !q.mayhemClone) && engine.ball.ownerId !== man.id, 'clone: back on the bench, hidden');
  ok(events.some((e) => e.type === 'mayhem_clone') && events.some((e) => e.type === 'mayhem_clone_end'), 'clone: both events came');
  // a human side's clone under control: control goes to another man when he leaves
  const e3 = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: () => {} });
  e3.startMatch({ halfDurationSec: 300, difficulty: 'normal', goldenGoal: true, mayhem: true });
  for (let i = 0; i < 600 && e3.phase !== 'playing'; i++) e3.update(dt);
  const m3 = e3.mayhem;
  m3.crateT = 1e9;
  give(e3, 'clone', outfield(e3, 'red'));
  if (m3.clone) {
    e3._setControlled(m3.clone.id, 'red');
    const id = m3.clone.id;
    m3.clone.t = 0.05;
    for (let i = 0; i < 20; i++) e3.update(dt);
    const ctrl = e3.controlledIds.red;
    ok(ctrl && ctrl !== id && e3.players.some((q) => q.id === ctrl), 'clone: the human gets another man when his clone leaves');
  } else ok(false, 'clone: the human side got none');
}

// ---------------------------------------------------------------------------------------------------- rubble
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  clearPitch(engine);
  // a hard shot into blue's wall
  const gx = ownGoalX('blue');
  const side = Math.sign(gx);
  const b = engine.ball;
  b.pos.x = gx - side * 6;
  b.pos.y = 1;
  b.pos.z = 0.4;
  b.vel.x = side * 34;
  b.vel.y = 1;
  b.vel.z = 0;
  b.lastTouchTeam = 'red';
  for (let i = 0; i < 40; i++) engine.update(dt);
  const wallEvt = events.find((e) => e.type === 'mayhem_wall' && e.bricks.length);
  const heaps = m.rubble.filter((h) => h.team === 'blue');
  ok(Boolean(wallEvt) && heaps.length >= 1 && events.some((e) => e.type === 'mayhem_rubble'), `rubble: ${wallEvt?.bricks.length} bricks out, ${heaps.length} heap(s) in the box`);
  const inBox = (h) => {
    const d = PITCH.HALF_LENGTH - Math.abs(h.x);
    return Math.sign(h.x) === Math.sign(ownGoalX(h.team)) && d >= M.RUBBLE_NEAR - 0.01 && d <= M.RUBBLE_FAR + 0.01 && Math.abs(h.z) <= PITCH.PENALTY_HALF_WIDTH;
  };
  ok(heaps.every(inBox), 'rubble: in front of that goal, inside the box');
  ok(engine.getState().mayhem.rubble === m.rubble, 'rubble: the snapshot carries the heaps');
  // a ball along the grass through a heap: it hops and turns
  const h = heaps[0];
  for (let i = 0; i < 60; i++) engine.update(dt); // (landed)
  clearPitch(engine);
  events.length = 0;
  b.ownerId = null;
  b.pos.x = h.x;
  b.pos.z = h.z - 5;
  b.pos.y = BALL_RADIUS;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = 14;
  let hop = null;
  let topY = 0;
  for (let i = 0; i < 50; i++) {
    engine.update(dt);
    hop ||= events.find((e) => e.type === 'mayhem_rubble_hit') || null;
    if (hop) topY = Math.max(topY, b.pos.y);
  }
  if (!hop || !(Math.abs(b.vel.x) > 0.05)) console.log('     ', JSON.stringify({ hop, vel: b.vel, pos: b.pos, owner: b.ownerId, phase: engine.phase, h }));
  ok(Boolean(hop) && topY > BALL_RADIUS + 0.15 && Math.abs(b.vel.x) > 0.05, `rubble: the ball hops off the heap (to ${topY.toFixed(2)}) and turns`);
  // a man in a heap is slower
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  p.pos.x = h.x;
  p.pos.z = h.z;
  engine.update(dt);
  const inHeap = p.mayhemSpeed;
  p.pos.x = 0;
  p.pos.z = 0;
  engine.update(dt);
  ok(Math.abs(inHeap - M.RUBBLE_PLAYER_MULT) < 1e-6 && p.mayhemSpeed === 1, `rubble: a man in a heap runs at ${inHeap} of his pace`);
  // 15 s and it is gone
  const left0 = h.left;
  let goneAfter = null;
  for (let i = 0; i < 60 * (M.RUBBLE_SEC + 1) && goneAfter == null; i++) {
    clearPitch(engine);
    engine.update(dt);
    if (!m.rubble.includes(h)) goneAfter = i * dt;
  }
  // a kickoff sweeps the boxes
  {
    const e4 = freshEngine();
    for (let k = 0; k < 3; k++) give(e4, 'hammer', outfield(e4, 'red'));
    const had = e4.mayhem.rubble.length;
    e4._setupKickoff?.('red');
    ok(had > 0 && e4.mayhem.rubble.length === 0, 'rubble: a kickoff sweeps the boxes');
  }
  ok(M.RUBBLE_SEC === 15 && goneAfter != null && Math.abs(goneAfter - left0) < 0.2, `rubble: gone ${M.RUBBLE_SEC} s after it fell`);
  // never more than RUBBLE_MAX a goal
  const e2 = freshEngine();
  const m2 = e2.mayhem;
  for (let k = 0; k < 8; k++) give(e2, 'hammer', outfield(e2, 'red'));
  const n = m2.rubble.filter((q) => q.team === 'blue').length;
  ok(n >= 2 && n <= M.RUBBLE_MAX, `rubble: eight hammers leave ${n} heaps (${M.RUBBLE_MAX} at most)`);
}

// ---------------------------------------------------------------------------------------------------- matches
{
  const KINDS = ['swap', 'rubber', 'ticking', 'clone'];
  const tot = { swap: 0, rubber: 0, ticking: 0, clone: 0, blasts: 0, cloneEnds: 0, heaps: 0, hops: 0, goals: 0 };
  let bad = 0;
  const note = (msg) => {
    if (bad++ < 12) console.log('     ' + msg);
  };
  for (let i = 0; i < MATCHES; i++) {
    let engine;
    engine = new MatchEngine({
      inputs: { red: new RemoteInput() },
      humanTeams: ['red'],
      onEvent: (e) => {
        if (e.type === 'mayhem_pickup' && tot[e.kind] != null) tot[e.kind]++;
        if (e.type === 'mayhem_blast') tot.blasts++;
        if (e.type === 'mayhem_clone_end') tot.cloneEnds++;
        if (e.type === 'mayhem_rubble') tot.heaps++;
        if (e.type === 'mayhem_rubble_hit') tot.hops++;
        if (e.type === 'goal') tot.goals++;
      },
    });
    engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
    engine.humanTeams = [];
    engine.controlledIds.red = null;
    const m = engine.mayhem;
    let dropT = 3;
    let tick = 0;
    while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
      engine.update(dt);
      tick++;
      const ball = engine.ball;
      if (!Number.isFinite(ball.pos.x + ball.pos.y + ball.pos.z + ball.vel.x + ball.vel.y + ball.vel.z)) note(`#${i + 1}: ball NaN at tick ${tick}`);
      for (const p of engine.players) if (!Number.isFinite(p.pos.x + p.pos.z + p.vel.x + p.vel.z)) note(`#${i + 1}: ${p.id} NaN at tick ${tick}`);
      if (engine.phase !== 'playing') continue;
      const inGoal = Math.abs(ball.pos.z) < PITCH.GOAL_HALF_WIDTH && ball.pos.y < PITCH.GOAL_HEIGHT;
      const out = Math.max(Math.abs(ball.pos.z) - PITCH.HALF_WIDTH, inGoal ? 0 : Math.abs(ball.pos.x) - PITCH.HALF_LENGTH);
      if (out > 0.3) note(`#${i + 1}: ball out of the cage ${ball.pos.x.toFixed(1)},${ball.pos.z.toFixed(1)}`);
      const want = 8 + (m.clone ? 1 : 0);
      if (engine.players.length !== want || engine.sentOff.length !== 12 - want) note(`#${i + 1}: ${engine.players.length} on the pitch, ${engine.sentOff.length} off (clone ${Boolean(m.clone)})`);
      for (const team of ['red', 'blue']) {
        const n = engine.players.filter((p) => p.team === team).length;
        if (n !== 4 + (m.clone?.team === team ? 1 : 0)) note(`#${i + 1}: ${team} has ${n} men`);
        if (m.rubble.filter((h) => h.team === team).length > M.RUBBLE_MAX) note(`#${i + 1}: too many heaps for ${team}`);
      }
      if (engine.players.filter((p) => p.mayhemClone).length !== (m.clone ? 1 : 0)) note(`#${i + 1}: clone flag out of step`);
      for (const h of m.rubble) {
        if (h.age > M.RUBBLE_SEC + 0.05 || Math.abs(h.age + h.left - M.RUBBLE_SEC) > 0.01) note(`#${i + 1}: a heap older than ${M.RUBBLE_SEC} s`);
        const d = PITCH.HALF_LENGTH - Math.abs(h.x);
        if (d < M.RUBBLE_NEAR - 0.01 || d > M.RUBBLE_FAR + 0.01 || Math.abs(h.z) > PITCH.PENALTY_HALF_WIDTH || Math.sign(h.x) !== Math.sign(ownGoalX(h.team))) note(`#${i + 1}: a heap outside its box`);
      }
      dropT -= dt;
      if (dropT <= 0 && m.crates.length < 3) {
        dropT = 3 + Math.random() * 3;
        const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
        const x = (Math.random() * 2 - 1) * (PITCH.HALF_LENGTH - 10);
        const z = (Math.random() * 2 - 1) * (PITCH.HALF_WIDTH - 5);
        m.crates.push({ id: ++m.seq, kind, x, z, age: 0, life: 16 });
      }
    }
    if (engine.phase !== 'fulltime') note(`#${i + 1}: the match never ended (${engine.phase})`);
    console.log(`     #${i + 1} ${engine.score.red}:${engine.score.blue}`);
  }
  console.log(`     ${MATCHES} matches: ${JSON.stringify(tot)}`);
  ok(bad === 0, `matches: ${MATCHES} whole matches with the four crates falling all the time, nothing broke`);
  ok(tot.swap > 0 && tot.rubber > 0 && tot.ticking > 0 && tot.clone > 0, 'matches: every one of the four was taken');
  ok(tot.blasts > 0 && tot.cloneEnds > 0 && tot.heaps > 0, `matches: ${tot.blasts} blasts, ${tot.cloneEnds} clones left, ${tot.heaps} heaps, ${tot.hops} hops off them`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
