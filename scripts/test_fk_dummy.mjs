// DWÓCH PRZY PIŁCE: Przeskok i Zmyłka na rzucie wolnym (src/game/setPieces.js startDummy / stepDummy,
// src/game/setPieceQte.js startDummyWallQte / finishDummyWallQte). Through the real MatchEngine, headless, with
// the humans' input as it travels online (RemoteInput edges):
//   - the layout: the second man stands beside the ball on the far side of the taker's line (the decoy);
//   - Zwód sends him over the ball (a hop as he crosses it) and on past it, once per free kick;
//   - an AI wall: bites (jumps at nothing -> stands for the real kick / splits -> a gap) or reads it;
//   - a human-run wall (online, both human): the same ring; a press = 'bit' (the real kick: no jump left),
//     holding firm = 'held' (the ordinary QTE);
//   - an AI taker tries it against a human-run wall and still takes the kick.
//   node scripts/test_fk_dummy.mjs
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_SKILL_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE, EDGE_PASS_PRESS, HOLD_SHOOT } from '../src/game/remoteInput.js';
import { SET_PIECE_TUNING as T, SET_PIECE_ROUTINES } from '../src/game/setPieces.js';
import { oppGoalX, attackDir } from '../src/game/sides.js';

let seed = 7;
const seeded = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
Math.random = seeded;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const DT = 1 / 60;
const byId = (e, id) => e.players.find((p) => p.id === id);
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function match(humanTeams = ['red']) {
  const inputs = { red: new RemoteInput(), blue: new RemoteInput() };
  const events = [];
  const engine = new MatchEngine({ inputs, humanTeams, onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) engine.update(DT);
  return { engine, inputs, events };
}

const press = (inp, edge = 0, hold = 0) => inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold, edge });

/** A direct free kick for `team` 16 m out, a little off-centre; stepped until it is ready (and the referee's line is painted). */
function freeKick(engine, team = 'red', inputs = null, { waitSpray = true } = {}) {
  const gx = oppGoalX(team);
  const a = attackDir(team);
  const opp = team === 'red' ? 'blue' : 'red';
  engine._setupSetPiece({ type: 'free_kick', team, pos: { x: gx - a * 16, z: 3.5 }, foul: { foulerId: `${opp}_2`, victimId: `${team}_4` } });
  const sprayed = () => !waitSpray || !(engine.getState().setPiece?.sh > 0);
  for (let i = 0; i < 60 * 10 && !(engine.setPiece?.ready && engine.setPiece?.takerSet && sprayed()); i++) {
    if (inputs) for (const k of Object.keys(inputs)) press(inputs[k]);
    if (engine.setPiece) engine.setPiece.aiTakeAt = 99; // (the AI taker waits: the test decides)
    engine.update(DT);
  }
  return engine.setPiece;
}

// ---------------------------------------------------------------- the layout
{
  const { engine } = match();
  const sp = freeKick(engine);
  ok(sp?.type === 'free_kick', 'a direct free kick 16 m out');
  const decoy = byId(engine, sp.decoyId);
  ok(Boolean(decoy) && decoy.team === 'red' && !decoy.isGK && decoy.id !== sp.takerId, `a decoy beside the ball (${sp.decoyId})`);
  const spot = sp.spots.get(sp.decoyId);
  ok(spot?.label === 'decoy', 'his set-piece spot is the decoy spot');
  const aim = sp.defaultAim;
  const rel = { x: spot.x - sp.restPos.x, z: spot.z - sp.restPos.z };
  const along = rel.x * aim.x + rel.z * aim.z;
  const side = Math.abs(rel.x * -aim.z + rel.z * aim.x);
  ok(along < -0.8 && along > -1.8 && side > 1.5 && side < 2.3, `behind the ball (${along.toFixed(2)}) and beside the taker's line (${side.toFixed(2)})`);
  const taker = byId(engine, sp.takerId);
  ok(d2(decoy.pos, taker.pos) > 1.4, `not on top of the taker (${d2(decoy.pos, taker.pos).toFixed(2)} m)`);
  const st = engine.getState();
  ok(st.setPiece?.shot?.dm?.a === 1 && st.setPiece.shot.dm.id === sp.decoyId, 'the snapshot offers the step-over (shot.dm.a)');
  ok(SET_PIECE_ROUTINES.free_kick.some((r) => r.id === 'dummy' && r.key === 'skill'), "'Zmyłka' is a free-kick routine on the Zwód key");
}

{
  // pressed while the referee still paints the line: kept, he goes once it is done
  const { engine, inputs, events } = match();
  const sp = freeKick(engine, 'red', inputs, { waitSpray: false });
  const sh0 = engine.getState().setPiece?.sh || 0;
  press(inputs.red, EDGE_SKILL_PRESS);
  engine.update(DT);
  const early = Boolean(engine.setPiece?.dummy);
  for (let f = 0; f < 60 * (sh0 + 2) && !engine.setPiece?.dummy; f++) {
    press(inputs.red);
    engine.update(DT);
  }
  ok(sh0 > 0 && !early && Boolean(engine.setPiece?.dummy) && sp === engine.setPiece, `a press during the referee's spray (${sh0.toFixed(1)} s left) waits for it, then the decoy goes`);
  void events;
}

// ---------------------------------------------------------------- human taker vs the AI wall
/** Red human presses Zwód; runs until the result; returns what happened. */
function dummyVsAiWall(seq) {
  const { engine, inputs, events } = match();
  const sp = freeKick(engine, 'red', inputs);
  const decoy = byId(engine, sp.decoyId);
  const wallPos0 = sp.wallIds.map((id) => ({ ...byId(engine, id).pos }));
  press(inputs.red, EDGE_SKILL_PRESS);
  // the wall's dice: fixed for the reaction frame
  let minBall = Infinity;
  let maxHop = 0;
  let maxWallHop = 0;
  let res = null;
  for (let f = 0; f < 60 * 2.2; f++) {
    if (f > 0) press(inputs.red);
    if (!res) {
      let k = 0;
      Math.random = () => seq[Math.min(k++, seq.length - 1)];
    }
    engine.update(DT);
    Math.random = seeded;
    const d = engine.setPiece?.dummy;
    if (!d) break;
    minBall = Math.min(minBall, d2(decoy.pos, sp.restPos));
    maxHop = Math.max(maxHop, decoy.airY || 0);
    for (const id of sp.wallIds) maxWallHop = Math.max(maxWallHop, byId(engine, id).airY || 0);
    res = d.res;
    if (res && !d.running) break; // (the real kick follows at once: the wall is still caught out)
  }
  return { engine, inputs, events, sp, decoy, minBall, maxHop, maxWallHop, res, wallPos0 };
}

{
  const r = dummyVsAiWall([0.01, 0.99]); // bites (under DUMMY_BITE), jumps (over DUMMY_SPLIT_P)
  ok(r.minBall < 0.3, `the decoy runs over the ball (closest ${r.minBall.toFixed(2)} m)`);
  ok(r.maxHop > 0.2, `a hop as he crosses it (${r.maxHop.toFixed(2)})`);
  ok(r.res === 'jump', `the AI wall bit: ${r.res}`);
  ok(r.maxWallHop > 0.5, `the wall went up at nothing (${r.maxWallHop.toFixed(2)})`);
  const ev = r.events.filter((e) => e.type === 'free_kick_dummy');
  ok(ev.length === 1 && ev[0].result === 'jump' && ev[0].team === 'red', 'one free_kick_dummy event');
  const sp = r.engine.setPiece;
  ok(Boolean(sp) && engineStillSetPiece(r.engine), 'the taker still has the ball (the kick is still to come)');
  const end = sp.spots.get(r.decoy.id);
  ok(d2(r.decoy.pos, end) < 0.6 && d2(r.decoy.pos, sp.restPos) > 2.2, 'the decoy ends past the ball, off the line');
  ok(r.engine.getState().setPiece.shot.dm.a === 0, 'once per free kick (no second step-over)');
  // a second press does nothing
  press(r.inputs.red, EDGE_SKILL_PRESS);
  r.engine.update(DT);
  ok(r.events.filter((e) => e.type === 'free_kick_dummy').length === 1, 'a second Zwód: nothing');
  // the real kick: hold D and release
  press(r.inputs.red, EDGE_SHOOT_PRESS, HOLD_SHOOT);
  for (let f = 0; f < 30; f++) {
    press(r.inputs.red, 0, HOLD_SHOOT);
    r.engine.update(DT);
  }
  press(r.inputs.red, EDGE_SHOOT_RELEASE, 0);
  let live = null;
  for (let f = 0; f < 120 && !live; f++) {
    press(r.inputs.red);
    r.engine.update(DT);
    live = r.engine.setPieceLive;
  }
  ok(Boolean(live) && live.wallMode === 'stand', `the real kick meets a flat-footed wall (wallMode ${live?.wallMode})`);
  ok(r.decoy.airY === 0, 'nobody left in the air');
}

function engineStillSetPiece(engine) {
  return engine.phase === 'set_piece' && engine.setPiece?.takerSet;
}

{
  // bites, splits: the dice under DUMMY_BITE, then under DUMMY_SPLIT_P
  const seq = [0.01, 0.01, 0.0];
  const { engine, inputs, sp } = (() => {
    const m = match();
    const s2 = freeKick(m.engine, 'red', m.inputs);
    return { ...m, sp: s2 };
  })();
  const ids = sp.wallIds.slice();
  const gapOf = () => {
    const ps = ids.map((id) => byId(engine, id).pos);
    let best = 0;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) best = Math.max(best, d2(ps[i], ps[j]));
    return best;
  };
  // (measured on the wall's spots: where it stands once set)
  const spotSpan = () => {
    const ps = ids.map((id) => engine.setPiece.spots.get(id));
    let best = 0;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) best = Math.max(best, d2(ps[i], ps[j]));
    return best;
  };
  const span0 = spotSpan();
  press(inputs.red, EDGE_SKILL_PRESS);
  let res = null;
  for (let f = 0; f < 60 * 1.6; f++) {
    if (f > 0) press(inputs.red);
    if (!res) {
      let k = 0;
      Math.random = () => seq[Math.min(k++, seq.length - 1)];
    }
    engine.update(DT);
    Math.random = seeded;
    res = engine.setPiece?.dummy?.res || res;
  }
  ok(res === 'split', `the AI wall split: ${res}`);
  const span1 = gapOf();
  ok(Math.abs(spotSpan() - span1) < 0.12, 'the wall men stand on their new spots');
  ok(span1 - span0 > T.DUMMY_SPLIT * 1.6, `half a step apart: the wall ${span0.toFixed(2)} -> ${span1.toFixed(2)} m wide`);
  // it re-sets after DUMMY_FRESH_SEC
  for (let f = 0; f < 60 * (T.DUMMY_FRESH_SEC + 1); f++) {
    press(inputs.red);
    engine.setPiece && (engine.setPiece.idleSec = 0);
    engine.update(DT);
  }
  ok(engine.setPiece?.dummy?.stale && Math.abs(gapOf() - span0) < 0.15, `then back together (${gapOf().toFixed(2)} m)`);
}

{
  const r = dummyVsAiWall([0.99]); // reads it
  ok(r.res === 'read' && r.maxWallHop < 0.01, `the AI wall read it: ${r.res}, no jump`);
}

// ---------------------------------------------------------------- online: both human (the war of nerves)
function online(blueBites) {
  const { engine, inputs, events } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red', inputs);
  press(inputs.red, EDGE_SKILL_PRESS);
  press(inputs.blue);
  let q0 = null;
  let pressed = false;
  let reveal = null;
  for (let f = 0; f < 60 * 2.5; f++) {
    const d = engine.setPiece?.dummy;
    const st = engine.getState();
    if (st.spQte?.k === 'wj' && !q0) q0 = st.spQte;
    if (st.spQte?.k === 'wj' && st.spQte.dm && !reveal) reveal = st.spQte.dm;
    const nearOver = d && d.t >= d.overT - 0.03;
    if (f > 0) press(inputs.red);
    press(inputs.blue, blueBites && nearOver && !pressed ? EDGE_PASS_PRESS : 0);
    if (blueBites && nearOver) pressed = true;
    engine.update(DT);
    if (engine.setPiece?.dummy?.res && reveal) break;
  }
  return { engine, inputs, events, sp, q0, reveal };
}

{
  const r = online(true);
  ok(r.q0 && r.q0.team === 'blue' && !r.q0.dm, 'online: the wall gets a ring with nothing saying it is a dummy');
  ok(r.reveal === 'bit' && r.engine.setPiece?.dummy?.res === 'bit', `a press on the step-over: ${r.reveal}`);
  ok(r.events.some((e) => e.type === 'free_kick_dummy' && e.result === 'bit'), 'the event (to both clients)');
  // red strikes at once: the wall has no jump left
  press(r.inputs.red, EDGE_SHOOT_PRESS, HOLD_SHOOT);
  let q = null;
  for (let f = 0; f < 120; f++) {
    press(r.inputs.red, 0, f < 25 ? HOLD_SHOOT : 0);
    press(r.inputs.blue);
    if (f === 25) press(r.inputs.red, EDGE_SHOOT_RELEASE, 0);
    r.engine.update(DT);
    const s = r.engine.getState().spQte;
    if (s?.k === 'wj' && s.n !== r.q0.n && !q) q = s;
  }
  ok(q && q.g === 'miss' && q.dm === 'bit', `the real kick: the wall stands (${q?.g}, ${q?.dm})`);
}

{
  const r = online(false);
  ok(r.reveal === 'held' && r.engine.setPiece?.dummy?.res === 'held', `held firm: ${r.reveal}`);
  press(r.inputs.red, EDGE_SHOOT_PRESS, HOLD_SHOOT);
  let q = null;
  for (let f = 0; f < 90; f++) {
    press(r.inputs.red, 0, f < 25 ? HOLD_SHOOT : 0);
    press(r.inputs.blue);
    if (f === 25) press(r.inputs.red, EDGE_SHOOT_RELEASE, 0);
    r.engine.update(DT);
    const s = r.engine.getState().spQte;
    if (s?.k === 'wj' && s.n !== r.q0.n && !q) q = s;
  }
  ok(q && !q.g && !q.dm, 'the real kick: the ordinary wall QTE');
}

// ---------------------------------------------------------------- an AI taker against a human-run wall
{
  let dummies = 0;
  let taken = 0;
  let bits = 0;
  const N = 40;
  for (let i = 0; i < N; i++) {
    const { engine, inputs, events } = match(['red']);
    const sp = freeKick(engine, 'blue', inputs);
    if (!sp) continue;
    sp.aiTakeAt = 0;
    const bite = true; // (holding firm: the online case above)
    let pressedAt = -1;
    for (let f = 0; f < 60 * 6 && engine.phase === 'set_piece'; f++) {
      const d = engine.setPiece?.dummy;
      const want = bite && d && pressedAt < 0 && d.t >= d.overT - 0.02;
      if (want) pressedAt = f;
      press(inputs.red, want ? EDGE_PASS_PRESS : 0);
      engine.update(DT);
    }
    const ev = events.find((e) => e.type === 'free_kick_dummy');
    if (ev) {
      dummies++;
      if (ev.result === 'bit') bits++;
    }
    if (engine.phase !== 'set_piece') taken++;
    for (const p of engine.players) if (p.airY > 1.5) ok(false, `${p.id} stuck in the air (${p.airY})`);
  }
  ok(dummies > 0 && dummies < N, `the AI tries the step-over now and then (${dummies}/${N})`);
  ok(bits > 0, `a human wall that goes up for it is caught out (${bits})`);
  ok(taken === N, `every free kick is still taken (${taken}/${N})`);
}

// ---------------------------------------------------------------- AI vs AI: no step-over (the sims stay as they were)
{
  const { engine, events } = match(['red']);
  engine.humanTeams = ['red'];
  const sp = freeKick(engine, 'blue');
  // blue AI vs blue... the red wall is human here: make it AI for this check
  engine.humanTeams = [];
  sp.aiTakeAt = 0;
  for (let f = 0; f < 60 * 5 && engine.phase === 'set_piece'; f++) engine.update(DT);
  ok(!events.some((e) => e.type === 'free_kick_dummy'), 'AI taker vs AI wall: never');
}

// ---------------------------------------------------------------- HUD texts
{
  const hud = readFileSync(new URL('../src/ui/setPieceHud.js', import.meta.url), 'utf8');
  const en = readFileSync(new URL('../src/i18n/en/qte.js', import.meta.url), 'utf8');
  ok(/dummy: t\('Zmyłka'\)/.test(hud) && /Zmyłka: 'Dummy run'/.test(en), "RT_LABELS 'Zmyłka' with its English version");
  ok(/skill: 'R'/.test(hud) && /skill: 'r3'/.test(hud), 'its key (R / pad R3) on the routine button');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
