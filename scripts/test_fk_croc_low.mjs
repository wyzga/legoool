// KROKODYL ZA MUREM i PŁASKI STRZAŁ POD MUREM na rzucie wolnym bezpośrednim (src/game/setPieces.js setCroc /
// stepCrocSetPiece / stepFkCroc / crocContact, the low drive: computeKick low + physics.js skim; the wall's jump:
// wallCapsules / aiWallJumpFor / aiWallStands; setPieceQte.js WJ_COVER). Through the real MatchEngine, headless, with
// the humans' input as it travels online (RemoteInput edges):
//   - the defending human lays the krokodyl (A / pad B / touch 'Krokodyl': the lob press) and calls him back;
//     he lies just behind the wall, pinned and scripted, and costs one marker in the box;
//   - the taker's low drive (W / pad Y / touch 'Po ziemi': the through press) goes under a jumping wall, is stopped
//     by a standing wall and by the krokodyl; a shot over the wall never touches him;
//   - he gets up after the shot (or a routine) and plays on;
//   - the AI lays one now and then (by difficulty, more after low tries), never 100%; an AI taker never goes low
//     with one down; the snapshot / server / interpolator carry it; the touch buttons and HUD keys.
//   node scripts/test_fk_croc_low.mjs
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_LOB_PRESS, EDGE_THROUGH_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE, EDGE_PASS_PRESS, HOLD_SHOOT, HOLD_SPRINT, HOLD_CURL, packInputFrame } from '../src/game/remoteInput.js';
import { SET_PIECE_TUNING as T, crocGeometry, crocAvailable, setCroc } from '../src/game/setPieces.js';
import { SP_QTE_TUNING as Q } from '../src/game/setPieceQte.js';
import { StateInterpolator } from '../src/net/stateInterpolator.js';
import { oppGoalX, attackDir } from '../src/game/sides.js';
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';

let seed = 11;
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
const fixed = (v) => () => v;

function match(humanTeams = ['red'], difficulty = 'normal') {
  const inputs = { red: new RemoteInput(), blue: new RemoteInput() };
  const events = [];
  const engine = new MatchEngine({ inputs, humanTeams, onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 900, difficulty });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) engine.update(DT);
  return { engine, inputs, events };
}

const press = (inp, edge = 0, hold = 0) => inp?.applyPacket({ mx: 0, mz: 0, mag: 0, hold, edge });
const idle = (inputs) => {
  for (const k of Object.keys(inputs || {})) press(inputs[k]);
};

/**
 * A direct free kick for `team` 16 m out, a little off-centre; stepped until it is ready (and the referee's line is
 * painted). rand: Math.random while it is set up (the AI's krokodyl dice: 0.99 = none, 0 = one).
 */
function freeKick(engine, team = 'red', inputs = null, { rand = 0.99 } = {}) {
  const gx = oppGoalX(team);
  const a = attackDir(team);
  const opp = team === 'red' ? 'blue' : 'red';
  Math.random = fixed(rand);
  engine._setupSetPiece({ type: 'free_kick', team, pos: { x: gx - a * 16, z: 3.5 }, foul: { foulerId: `${opp}_2`, victimId: `${team}_4` } });
  Math.random = seeded;
  const sp = engine.setPiece;
  for (let i = 0; i < 60 * 10 && !(sp?.ready && sp?.takerSet && !(engine.getState().setPiece?.sh > 0)); i++) {
    idle(inputs);
    if (engine.setPiece) engine.setPiece.aiTakeAt = 99; // (the AI taker waits: the test decides)
    engine.update(DT);
  }
  return engine.setPiece;
}

/** Steps until the krokodyl is fully down (or `maxSec`). */
function waitDown(engine, inputs, maxSec = 5) {
  for (let f = 0; f < 60 * maxSec && !(engine.setPiece?.croc?.u >= 1); f++) {
    idle(inputs);
    if (engine.setPiece) engine.setPiece.aiTakeAt = 99;
    engine.update(DT);
  }
  return engine.setPiece?.croc;
}

/** Defenders (not the wall, not the keeper, not the krokodyl) whose set-piece spot is inside their penalty box. */
function boxMarkers(engine, sp) {
  const defTeam = sp.team === 'red' ? 'blue' : 'red';
  const gx = oppGoalX(sp.team);
  let n = 0;
  for (const p of engine.players) {
    if (p.team !== defTeam || p.isGK || sp.wallIds.includes(p.id)) continue;
    const s = sp.spots.get(p.id);
    if (!s || s.label === 'croc') continue;
    if (Math.abs(gx - s.x) <= PITCH.PENALTY_DEPTH && Math.abs(s.z) <= PITCH.PENALTY_HALF_WIDTH) n++;
  }
  return n;
}

/** The taker's attackers off the shot's path (so nobody of his own collects it on the way to the wall). */
function clearAttackers(engine, sp) {
  const a = attackDir(sp.team);
  for (const p of engine.players) {
    if (p.team !== sp.team || p.isGK || p.id === sp.takerId) continue;
    const s = { x: sp.restPos.x - a * 12, z: (p.pos.z < 0 ? -1 : 1) * 20, label: 'shape' };
    sp.spots.set(p.id, s);
    p.pos.x = s.x;
    p.pos.z = s.z;
  }
  // ...and the wall exactly on its spots (an attacker at its end shoulders the men apart: a gap a ball fits through)
  for (const id of sp.wallIds) {
    const p = byId(engine, id);
    const s = sp.spots.get(id);
    p.pos.x = s.x;
    p.pos.z = s.z;
  }
}

/**
 * The taker (human `team`) strikes: low or not, aimed at the wall's side, charged for `chargeF` frames. Math.random is
 * `wallRand` on the strike frame (the AI wall's dice: 0 = it stands, 0.99 = it jumps). Returns the events after it.
 */
function strike(engine, inputs, sp, { low = false, wallRand = 0.99, chargeF = 36, z = null, y = null, defPress = null, frames = 90 } = {}) {
  if (low) {
    press(inputs[sp.team], EDGE_THROUGH_PRESS);
    engine.update(DT);
  }
  if (z !== null) sp.kick.z = z;
  if (y !== null) sp.kick.y = y;
  press(inputs[sp.team], EDGE_SHOOT_PRESS, HOLD_SHOOT);
  for (let f = 0; f < chargeF; f++) {
    press(inputs[sp.team], 0, HOLD_SHOOT);
    engine.update(DT);
  }
  Math.random = fixed(wallRand);
  press(inputs[sp.team], EDGE_SHOOT_RELEASE, 0);
  let live = null;
  let maxY = 0;
  for (let f = 0; f < frames; f++) {
    press(inputs[sp.team]);
    if (defPress) defPress(engine, f);
    engine.update(DT);
    if (engine.setPieceLive && !live) {
      live = engine.setPieceLive;
      Math.random = seeded;
    }
    if (live && live.t < 0.5) maxY = Math.max(maxY, engine.ball.pos.y);
  }
  Math.random = seeded;
  return { live, maxY };
}

const types = (events) => events.map((e) => e.type);

/** The aim (z on the goal line) of a straight shot through the middle of the wall. */
function wallAimZ(sp) {
  const w = sp.wall.center;
  const b = sp.restPos;
  return b.z + ((w.z - b.z) * (sp.goalX - b.x)) / (w.x - b.x);
}

// ---------------------------------------------------------------- geometry
{
  const { engine } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red');
  const g = crocGeometry(sp.wall);
  const gx = oppGoalX('red');
  const off = (g.center.x - sp.wall.center.x) * sp.wall.dir.x + (g.center.z - sp.wall.center.z) * sp.wall.dir.z;
  ok(Math.abs(off - T.CROC_BEHIND) < 1e-6, `his spot is ${off.toFixed(2)} behind the wall's centre (CROC_BEHIND)`);
  ok(Math.abs(gx - g.center.x) < Math.abs(gx - sp.wall.center.x), 'behind the wall = on the goal side of it');
  ok(Math.abs(d2(g.a, g.b) - 2 * T.CROC_HALF) < 1e-6 && g.a.y === T.CROC_Y, `lying along the wall line (${d2(g.a, g.b).toFixed(2)} long, axis at y ${g.a.y})`);
  ok(Math.abs(BALL_RADIUS - T.CROC_Y) < T.CROC_R + BALL_RADIUS, 'his body covers a ball along the grass');
  ok(T.CROC_Y + T.CROC_R + BALL_RADIUS < 1.3, `a ball over the wall clears him (reach ${(T.CROC_Y + T.CROC_R + BALL_RADIUS).toFixed(2)})`);
}

// ---------------------------------------------------------------- the defending human lays him / calls him back
{
  const { engine, inputs, events } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red', inputs);
  ok(!sp.croc, 'both human: the AI never lays one for a human wall');
  let st = engine.getState().setPiece.shot;
  ok(st.cr?.a === 1 && st.cr.on === 0, `the snapshot offers it (shot.cr ${JSON.stringify(st.cr)})`);
  const before = boxMarkers(engine, sp);
  press(inputs.blue, EDGE_LOB_PRESS);
  engine.update(DT);
  const ev = events.filter((e) => e.type === 'free_kick_croc');
  ok(ev.length === 1 && ev[0].on && ev[0].team === 'blue' && !ev[0].ai, 'the lob press (A / pad B) lays him: free_kick_croc on');
  const c = sp.croc;
  const p = byId(engine, c?.id);
  ok(Boolean(p) && p.team === 'blue' && !p.isGK && !sp.wallIds.includes(p.id), `the man: ${c?.id} (not the keeper, not in the wall)`);
  ok(sp.spots.get(p.id)?.label === 'croc', 'his spot is now behind the wall');
  ok(c.mark && Math.abs(oppGoalX('red') - c.mark.x) <= PITCH.PENALTY_DEPTH, `he left a marking spot in the box (${c.mark?.label})`);
  ok(boxMarkers(engine, sp) === before - 1, `one marker fewer in the box (${before} -> ${boxMarkers(engine, sp)})`);
  waitDown(engine, inputs);
  ok(c.u === 1 && p.croc?.u === 1 && p.scripted, `down on the grass (u ${c.u}, scripted ${p.scripted})`);
  ok(d2(p.pos, c.geo.center) < 0.3, `on his spot behind the wall (${d2(p.pos, c.geo.center).toFixed(2)} m off)`);
  ok(Math.abs(Math.cos(p.yaw - c.geo.yaw)) > 0.98, 'facing his goal (lies along the wall line)');
  const gp = engine.getState().players.find((q) => q.id === p.id);
  ok(gp?.croc?.u === 1 && Math.abs(gp.croc.s) === 1, `getState: croc ${JSON.stringify(gp?.croc)}`);
  st = engine.getState().setPiece.shot;
  ok(st.cr?.on === 1 && st.cr.u === 1 && st.cr.id === p.id && st.cr.ai === 0, `the snapshot: ${JSON.stringify(st.cr)}`);
  // the taker side's lob press is still its routine, not the krokodyl
  ok(!events.some((e) => e.type === 'free_kick_croc' && e.team === 'red'), 'only the defending side toggles him');
  // called back
  press(inputs.blue, EDGE_LOB_PRESS);
  engine.update(DT);
  const off = events.filter((e) => e.type === 'free_kick_croc');
  ok(off.length === 2 && off[1].on === false, 'a second press calls him back: free_kick_croc off');
  ok(sp.spots.get(p.id)?.label === c.mark.label, 'back to the man he marked');
  ok(boxMarkers(engine, sp) === before, 'the marker is back in the box');
  for (let f = 0; f < 60 * (T.CROC_UP_SEC + 0.3) && p.croc; f++) {
    idle(inputs);
    sp.aiTakeAt = 99;
    engine.update(DT);
  }
  ok(!p.croc && !p.scripted, `up again and free (scripted ${p.scripted})`);
  // and down again
  press(inputs.blue, EDGE_LOB_PRESS);
  engine.update(DT);
  waitDown(engine, inputs);
  ok(sp.croc?.on && p.croc?.u === 1, 'he can be laid again');
}

// ---------------------------------------------------------------- the server snapshot and the client's interpolation
{
  const room = readFileSync(new URL('../server/room.js', import.meta.url), 'utf8');
  ok(/croc: p\.croc \|\| undefined/.test(room), 'server/room.js compactState sends a player\'s croc');
  const { engine, inputs } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red', inputs);
  press(inputs.blue, EDGE_LOB_PRESS);
  engine.update(DT);
  waitDown(engine, inputs);
  const si = new StateInterpolator();
  si.reset({ myTeam: 'blue' });
  const s1 = engine.getState();
  engine.update(DT);
  const s2 = engine.getState();
  si.push(s1, 1000);
  si.push(s2, 1033);
  const out = si.sample(1033 + 100);
  const q = out?.players?.find((x) => x.id === sp.croc.id);
  ok(q?.croc?.u === 1, `the interpolated state keeps it (${JSON.stringify(q?.croc)})`);
  ok(out?.setPiece?.shot?.cr?.on === 1, 'and the set piece snapshot\'s shot.cr');
}

// ---------------------------------------------------------------- the low drive (red human vs the blue AI wall)
{
  const { engine, inputs } = match(['red']);
  const sp = freeKick(engine, 'red', inputs);
  ok(!sp.croc, '(no AI krokodyl on this one)');
  press(inputs.red, EDGE_THROUGH_PRESS);
  engine.update(DT);
  let st = engine.getState().setPiece.shot;
  ok(st.lo === 1, 'the through press (W / pad Y) turns the low drive on (shot.lo)');
  const y0 = sp.kick.y;
  ok(sp.kick.low === true, 'sp.kick.low');
  ok(Array.isArray(st.preview) && st.preview.length > 3 && st.preview.slice(0, 6).every((pt) => pt[1] < 0.9), 'the flight preview runs along the grass');
  press(inputs.red, EDGE_THROUGH_PRESS);
  engine.update(DT);
  st = engine.getState().setPiece.shot;
  ok(st.lo === 0 && sp.kick.y === y0, 'pressed again: off (the aim height untouched)');
  // ◀ is the switch press now (Q / pad LB), not the through press
  const c0 = sp.kick.curl;
  press(inputs.red, 1 << 5); // EDGE_SWITCH_PRESS
  engine.update(DT);
  ok(sp.kick.curl === c0 - 1 || sp.kick.curl === -T.CURL_MAX, `◀ curl on the switch press (${c0} -> ${sp.kick.curl})`);
  // ▶ curl is the pair of LB (pad RB), its own bit online; the sprint trigger does not curl
  const c1 = sp.kick.curl;
  press(inputs.red, 0, HOLD_SPRINT);
  engine.update(DT);
  ok(sp.kick.curl === c1, `the sprint (pad RT) does not curl (${c1} -> ${sp.kick.curl})`);
  press(inputs.red, 0, HOLD_CURL);
  engine.update(DT);
  engine.update(DT);
  ok(sp.kick.curl === c1 + 1, `▶ one step on a press of RB / E, held it counts once (${c1} -> ${sp.kick.curl})`);
  const pkt = packInputFrame({ getMoveVector: () => ({ x: 0, z: 0, active: false }), consumeActions: () => ({}), isSprinting: () => false, isShootHeld: () => false, isCurlRightHeld: () => true });
  ok((pkt.hold & HOLD_CURL) !== 0, 'packInputFrame sends it');
  press(inputs.red);
  engine.update(DT);
}

// ---------------------------------------------------------------- the curler bends LATE, and arrives where it is aimed
{
  const { engine, inputs } = match(['red']);
  const sp = freeKick(engine, 'red', inputs);
  const gx = oppGoalX('red');
  for (const curl of [-T.CURL_MAX, T.CURL_MAX]) {
    Object.assign(sp.kick, { curl, z: 1.5, y: 2, low: false });
    sp.previewKey = null;
    idle(inputs);
    engine.update(DT);
    const p = engine.getState().setPiece.shot.preview;
    const a = p[0];
    const b = p[p.length - 1];
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const off = p.map((q) => ({ s: ((q[0] - a[0]) * (b[0] - a[0]) + (q[2] - a[2]) * (b[2] - a[2])) / (L * L), d: Math.abs((q[0] - a[0]) * (b[2] - a[2]) - (q[2] - a[2]) * (b[0] - a[0])) / L }));
    const peak = off.reduce((m, o) => (o.d > m.d ? o : m));
    ok(Math.abs(b[0] - gx) < 0.6 && Math.abs(b[2] - 1.5) < 0.45, `curl ${curl}: ends on the reticle (z ${b[2].toFixed(2)})`);
    ok(peak.d > 1 && peak.s > 0.5, `curl ${curl}: a real banana, widest past half way (${peak.d.toFixed(2)} at ${Math.round(peak.s * 100)} %)`);
  }
}

function lowVs(kind) {
  const { engine, inputs, events } = match(['red']);
  const sp = freeKick(engine, 'red', inputs, { rand: kind === 'croc' ? 0 : 0.99 });
  clearAttackers(engine, sp);
  if (kind === 'croc') waitDown(engine, inputs);
  for (let f = 0; f < 30; f++) {
    idle(inputs);
    engine.update(DT);
  }
  const crocId = sp.croc?.id;
  const r = strike(engine, inputs, sp, { low: kind !== 'high', wallRand: kind === 'stand' ? 0 : 0.99, z: wallAimZ(sp) });
  return { engine, inputs, events, sp, crocId, ...r };
}

{
  const r = lowVs('jump');
  ok(r.live?.low === true && typeof r.live.wallMode === 'object' && r.live.wallMode.aiJump, `vs a jumping AI wall (wallMode ${JSON.stringify(r.live?.wallMode)})`);
  ok(r.maxY < 0.9, `the ball stays on the grass (max y ${r.maxY.toFixed(2)})`);
  const ev = r.events.find((e) => e.type === 'wall_under');
  ok(Boolean(ev) && ev.team === 'red' && ev.croc === false, 'under the jumping wall: wall_under');
  ok(!types(r.events).includes('wall_block'), 'not blocked by the wall');
  const shot = r.events.find((e) => e.type === 'shot');
  ok(shot?.low === true, "the 'shot' event says low");
  ok(r.engine.fkLowTries.red === 1, `the low try is remembered (fkLowTries.red ${r.engine.fkLowTries.red})`);
}

{
  const r = lowVs('stand');
  ok(r.live?.wallMode === 'stand', 'vs a standing AI wall');
  ok(types(r.events).includes('wall_block') && !types(r.events).includes('wall_under'), 'blocked by the standing wall: wall_block');
}

{
  const r = lowVs('croc');
  ok(Boolean(r.crocId), `the AI laid one (${r.crocId})`);
  const ev = r.events.find((e) => e.type === 'croc_block');
  ok(Boolean(ev) && ev.team === 'blue' && ev.playerId === r.crocId, 'the krokodyl stops it: croc_block');
  ok(!types(r.events).includes('wall_under') || r.events.find((e) => e.type === 'wall_under')?.croc === true, 'no clean wall_under past him');
  ok(r.events.some((e) => e.type === 'kick' && e.kind === 'block' && e.playerId === r.crocId), "a 'kick' block event off him (the ball's touch)");
  const p = byId(r.engine, r.crocId);
  for (let f = 0; f < 60 * 3 && p.croc; f++) {
    idle(r.inputs);
    r.engine.update(DT);
  }
  ok(!p.croc && !p.scripted && !r.engine.fkCroc, 'after the block he gets up and plays on');
}

{
  // a shot over the wall with the krokodyl down: he never touches it, and gets up after it
  const { engine, inputs, events } = match(['red']);
  const sp = freeKick(engine, 'red', inputs, { rand: 0 });
  clearAttackers(engine, sp);
  waitDown(engine, inputs);
  const id = sp.croc?.id;
  const p = byId(engine, id);
  strike(engine, inputs, sp, { low: false, wallRand: 0.99, z: wallAimZ(sp), y: 2.0, frames: 20 });
  ok(Boolean(engine.fkCroc) && engine.fkCroc.id === id && engine.fkCroc.active, 'struck: he stays down for the ball (fkCroc active)');
  let maxT = 0;
  for (let f = 0; f < 60 * 3 && p.croc; f++) {
    idle(inputs);
    engine.update(DT);
    maxT = f / 60;
  }
  ok(!events.some((e) => e.type === 'croc_block'), 'the high shot is not his');
  ok(!p.croc && !p.scripted && !engine.fkCroc, `then up (${(20 / 60 + maxT).toFixed(2)} s after the strike)`);
  ok(20 / 60 + maxT <= T.CROC_HOLD_SEC + T.CROC_UP_SEC + 0.5, 'within the hold + the rise');
}

{
  // a routine instead (the lob press: 'Dośrodkowanie na wbiegającego'): up at once
  const { engine, inputs } = match(['red']);
  const sp = freeKick(engine, 'red', inputs, { rand: 0 });
  waitDown(engine, inputs);
  const p = byId(engine, sp.croc.id);
  press(inputs.red, EDGE_LOB_PRESS);
  let up = -1;
  for (let f = 0; f < 60 * 4; f++) {
    if (f > 0) idle(inputs);
    engine.update(DT);
    if (up < 0 && !p.croc && engine.phase === 'playing') up = f / 60;
  }
  ok(up >= 0 && !p.scripted, `after a routine he is up and playing (${up.toFixed(2)} s)`);
}

// ---------------------------------------------------------------- a human-run wall (online, both human): the QTE
function lowVsHumanWall(jump) {
  const { engine, inputs, events } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red', inputs);
  clearAttackers(engine, sp);
  let pressed = false;
  const defPress = (e) => {
    const q = e.getState().spQte;
    const want = jump && !pressed && q?.k === 'wj' && q.struck && q.t >= q.s - 0.02;
    if (want) pressed = true;
    press(inputs.blue, want ? EDGE_PASS_PRESS : 0);
  };
  const r = strike(engine, inputs, sp, { low: true, z: wallAimZ(sp), defPress, frames: 240 }); // (the ring's slow motion)
  return { engine, events, grade: r.live?.wallQte?.grade, ...r };
}

{
  const cov = Q.WJ_COVER;
  for (const g of ['perfect', 'good', 'early']) ok(cov[g].bottom - cov[g].r > 2 * BALL_RADIUS, `WJ_COVER ${g}: a ball along the grass clears under (${(cov[g].bottom - cov[g].r).toFixed(2)})`);
  for (const g of ['late', 'miss']) ok(cov[g].bottom - cov[g].r < BALL_RADIUS, `WJ_COVER ${g}: it does not`);
  const j = lowVsHumanWall(true);
  ok(j.grade === 'perfect' || j.grade === 'good', `the human wall jumps on the strike (${j.grade})`);
  ok(types(j.events).includes('wall_under') && !types(j.events).includes('wall_block'), 'the low drive goes under it');
  const s = lowVsHumanWall(false);
  ok(!s.grade || s.grade === 'miss', `the human wall stays down (${s.grade || 'no press'})`);
  ok(types(s.events).includes('wall_block') && !types(s.events).includes('wall_under'), 'and blocks the low drive');
}

// ---------------------------------------------------------------- the AI's krokodyl: by difficulty and memory, never always
let aiBad = 0;
function aiRate(difficulty, lowTries, N = 120) {
  const { engine } = match(['red'], difficulty);
  let n = 0;
  for (let i = 0; i < N; i++) {
    engine.fkLowTries.red = lowTries;
    const gx = oppGoalX('red');
    engine._setupSetPiece({ type: 'free_kick', team: 'red', pos: { x: gx - attackDir('red') * (15 + (i % 6)), z: -6 + (i % 13) }, foul: { foulerId: 'blue_2', victimId: 'red_4' } });
    if (engine.setPiece?.croc?.on) n++;
    if (engine.setPiece?.croc && !engine.setPiece.croc.ai) aiBad++;
  }
  return n / N;
}
{
  const easy = aiRate('easy', 0);
  const normal = aiRate('normal', 0);
  const hard = aiRate('hard', 0);
  const mem = aiRate('normal', 3);
  const max = aiRate('hard', 20);
  ok(aiBad === 0, 'every AI krokodyl is marked ai');
  ok(easy < hard && normal > 0.05 && normal < 0.5, `by difficulty: easy ${easy.toFixed(2)}, normal ${normal.toFixed(2)}, hard ${hard.toFixed(2)}`);
  ok(mem > normal + 0.2, `more after the taker's side tried low ones (3 tries: ${mem.toFixed(2)})`);
  ok(max < 0.95, `never every time (cap: ${max.toFixed(2)})`);
}
{
  // a human wall: the AI never decides for it
  const { engine } = match(['red']);
  let n = 0;
  for (let i = 0; i < 40; i++) {
    const gx = oppGoalX('blue');
    engine._setupSetPiece({ type: 'free_kick', team: 'blue', pos: { x: gx - attackDir('blue') * 16, z: -4 + (i % 9) }, foul: { foulerId: 'red_2', victimId: 'blue_4' } });
    if (engine.setPiece?.croc) n++;
  }
  ok(n === 0, 'the human defender decides alone (no AI krokodyl for his wall)');
}

// ---------------------------------------------------------------- an AI taker: never low into a krokodyl
{
  let lowWithCroc = 0;
  let lowNoCroc = 0;
  let shotsNoCroc = 0;
  let crossRun = 0;
  const N = 24;
  for (let i = 0; i < N; i++) {
    for (const croc of [true, false]) {
      const { engine, inputs, events } = match(['red']);
      const sp = freeKick(engine, 'blue', inputs);
      if (!sp) continue;
      if (croc) {
        press(inputs.red, EDGE_LOB_PRESS);
        engine.update(DT);
        waitDown(engine, inputs);
      }
      sp.aiTakeAt = 0;
      for (let f = 0; f < 60 * 6 && engine.phase === 'set_piece'; f++) {
        idle(inputs);
        engine.update(DT);
      }
      const shot = events.find((e) => e.type === 'shot' && e.team === 'blue');
      if (croc) {
        if (shot?.low) lowWithCroc++;
        if (events.some((e) => e.type === 'set_piece_routine' && e.routine === 'cross_run')) crossRun++;
      } else if (shot) {
        shotsNoCroc++;
        if (shot.low) lowNoCroc++;
      }
      for (const p of engine.players) if (p.croc && engine.phase === 'playing' && !engine.fkCroc) ok(false, `${p.id} left lying`);
    }
  }
  ok(lowWithCroc === 0, 'the AI taker never goes low with a krokodyl down');
  ok(lowNoCroc > 0 && lowNoCroc < shotsNoCroc, `without one it tries the low drive now and then (${lowNoCroc}/${shotsNoCroc} shots)`);
  ok(crossRun > 0, `with one down it looks for the man he left (cross_run ${crossRun}/${N})`);
}

// ---------------------------------------------------------------- availability
{
  const { engine, inputs } = match(['red', 'blue']);
  const sp = freeKick(engine, 'red', inputs);
  ok(crocAvailable(engine, sp), 'available on a direct free kick with a wall');
  sp.runup = true;
  ok(!crocAvailable(engine, sp) && !setCroc(engine, sp, true), 'not once the taker is on his run-up');
  sp.runup = false;
}

// ---------------------------------------------------------------- touch, HUD, controls
{
  const touch = readFileSync(new URL('../src/game/touchControls.js', import.meta.url), 'utf8');
  ok(/'sp-free_kick_def': \{[^}]*lob: t\('Krokodyl'\)/.test(touch), "touch: the rival's free kick shows 'Krokodyl' on the lob button");
  ok(/'sp-free_kick_def': \{[^}]*pass: t\('Skok'\)/.test(touch), "touch: and 'Skok' (the wall jump) on the pass button");
  ok(/this\.context === 'sp-free_kick'/.test(touch), 'touch: ◀ Podkręć goes as the switch press on a free kick');
  const hud = readFileSync(new URL('../src/ui/setPieceHud.js', import.meta.url), 'utf8');
  ok(/LOW_KEY = \{ kb: 'W', pad: 'y', touch: 'through' \}/.test(hud), 'HUD: the low toggle on W / pad Y / the through press');
  ok(/CROC_KEY = \{ kb: 'A', pad: 'b', touch: 'lob' \}/.test(hud), 'HUD: the krokodyl on A / pad B / the lob press');
  ok(/case 'croc_block'/.test(hud) && /case 'wall_under'/.test(hud) && /case 'free_kick_croc'/.test(hud), 'HUD: toasts for the block, the ball under the wall and the krokodyl');
  const audio = readFileSync(new URL('../src/game/audio.js', import.meta.url), 'utf8');
  ok(/case 'croc_block'/.test(audio) && /case 'wall_under'/.test(audio), 'audio: the block and the ball under the wall are heard');
  const mesh = readFileSync(new URL('../src/scene/playerMesh.js', import.meta.url), 'utf8');
  ok(/_crocPose\(P, state\.croc, step\)/.test(mesh), 'playerMesh: the lying pose from state.croc');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
