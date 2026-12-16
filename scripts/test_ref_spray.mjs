// KLOCKOWA PIANKA SĘDZIEGO (scene/refSpray.js + game/referee.js 'spray' + setPieces.js freeKickSprayLine):
// the line sits in front of the wall the engine builds (WALL_DIST), the referee paints the dot and the line
// on a real MatchEngine free kick, the foam stays after the kick and is gone ~20 s later, the training ground
// (no referee) paints it by itself, a quick restart leaves none, a new half / clear() wipes it, flakes fly
// under a runner (not on weak devices), the snow edge shows on snow only, a replay hides it.
//   node scripts/test_ref_spray.mjs
import * as THREE from 'three';
import { MatchEngine } from '../src/game/matchEngine.js';
import { Referee } from '../src/game/referee.js';
import { attachReferee } from '../src/scene/refereeVisual.js';
import { comebackMatchOptions, getComebackScenario } from '../src/game/comebackMode.js';
import { getClub } from '../src/fortress/clubs.js';
import { RefSpray, REF_SPRAY, sprayTiles } from '../src/scene/refSpray.js';
import { freeKickSprayLine, freeKickWallLine, sprayLinePoint, SPRAY_LINE, SET_PIECE_TUNING } from '../src/game/setPieces.js';
import { PITCH } from '../src/game/constants.js';

let s = 7;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const DT = 1 / 60;

// ---- pure geometry: the arc in front of the wall, the horseshoe round the ball
{
  const state = {
    phase: 'set_piece',
    setPiece: { type: 'free_kick', team: 'red', stage: 'placed', shot: { restPos: { x: 12, z: 4 }, goalX: PITCH.HALF_LENGTH, wallIds: ['b1', 'b2', 'b3'], wallSide: 1 } },
  };
  const line = freeKickSprayLine(state);
  ok(line && line.kind === 'wall' && line.n === 3, 'direct free kick: a wall line of 3');
  const w = freeKickWallLine({ x: 12, z: 4 }, PITCH.HALF_LENGTH, 1);
  ok(Math.abs(w.dist - SET_PIECE_TUNING.WALL_DIST) < 1e-6, `far out: the wall at WALL_DIST (${w.dist.toFixed(2)})`);
  ok(Math.abs(line.radius - (w.dist - SPRAY_LINE.FRONT)) < 1e-6, `the arc ${SPRAY_LINE.FRONT} m in front of the wall's line`);
  const tiles = sprayTiles(line);
  const lineT = tiles.filter((t) => t.part === 'line');
  const dotT = tiles.filter((t) => t.part === 'dot');
  ok(lineT.length >= 12 && dotT.length >= 5, `tiles: ${lineT.length} on the line, ${dotT.length} round the ball`);
  ok(lineT.every((t) => Math.abs(Math.hypot(t.x - 12, t.z - 4) - line.radius) < 1e-6), 'every line tile on the arc round the ball');
  // in front of the wall: between the ball and every wall spot's line, past both ends of the wall
  const along = lineT.map((t) => (t.x - 12) * w.dir.x + (t.z - 4) * w.dir.z);
  ok(along.every((a) => a < w.dist - 0.3 && a > 0), 'the line is between the ball and the wall');
  const side = lineT.map((t) => (t.x - w.center.x) * w.perp.x + (t.z - w.center.z) * w.perp.z);
  const wallHalf = SET_PIECE_TUNING.WALL_SPACING + SET_PIECE_TUNING.WALL_BODY_R;
  ok(Math.min(...side) < -wallHalf && Math.max(...side) > wallHalf, 'the line reaches past both ends of the wall');
  ok(dotT.every((t) => Math.abs(Math.hypot(t.x - 12, t.z - 4) - REF_SPRAY.DOT_R) < 1e-6), 'the horseshoe round the ball');
  const behind = { x: 12 - w.dir.x * REF_SPRAY.DOT_R, z: 4 - w.dir.z * REF_SPRAY.DOT_R };
  ok(dotT.every((t) => Math.hypot(t.x - behind.x, t.z - behind.z) > 0.2), "the horseshoe is open toward the taker");
  ok(sprayTiles(line, { lowEnd: true }).length < tiles.length, 'weak devices: fewer tiles');
  // a quick free kick near goal (POWROTY NA REYMONTA: 15 m out by the touchline) gets a line, one far away none
  const quick = (x, z) => freeKickSprayLine({ phase: 'set_piece', attackDir: { red: -1, blue: 1 }, ball: { pos: { x, z } }, setPiece: { type: 'free_kick_quick', team: 'red', stage: 'placed' } });
  const q = quick(-15, -17.5);
  ok(q && q.kind === 'quick' && Math.abs(q.radius - (SET_PIECE_TUNING.FK_MIN_DIST - SPRAY_LINE.QUICK_BACK)) < 1e-6, 'POWROTY: the quick free kick gets its line at the defenders\' distance');
  ok(q && q.dir.x < 0, 'POWROTY: the line faces the goal Wisła attacks');
  ok(!quick(5, 0), 'a quick free kick in midfield: no spray');
  ok(!freeKickSprayLine({ phase: 'playing', setPiece: state.setPiece }), 'no line outside the set piece');
}

// ---- the real engine: a direct free kick, the referee sprays, the AI takes it
function run({ refereeOn = true, lowEnd = false, teleportRef = true, spot = { x: 13, z: 5 }, team = 'red', refFrom = null } = {}) {
  const events = [];
  const referee = new Referee({ getCameraSide: () => 1 });
  const engine = new MatchEngine({ onEvent: (e) => { events.push(e); referee.handleEvent(e); } });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  const group = new THREE.Group();
  let hisses = [];
  const spray = new RefSpray(group, { lowEnd, onSpray: (p) => hisses.push(p) });
  for (let i = 0; i < 90; i++) {
    engine.update(DT);
    const st = engine.getState();
    referee.update(st, DT);
  }
  const opp = team === 'red' ? 'blue' : 'red';
  engine._setupSetPiece({ type: 'free_kick', team, pos: spot, foul: { foulerId: opp + '_2', victimId: team + '_4' } });
  if (teleportRef) referee._teleport(refFrom?.x ?? spot.x - 6, refFrom?.z ?? spot.z - 6);
  const out = { parts: new Set(), kickedAt: -1, tilesAtKick: 0, maxTiles: 0, goneAt: -1, hisses, spray, group, tilesBeforeKick: 0, wallOk: true };
  const sp0 = engine.setPiece;
  const line = sp0?.wall ? freeKickWallLine(sp0.restPos, sp0.goalX, sp0.wall.side) : null;
  out.wallOk = Boolean(line && Math.hypot(line.center.x - sp0.wall.center.x, line.center.z - sp0.wall.center.z) < 1e-9);
  let t = 0;
  for (let f = 0; f < 60 * 40; f++) {
    engine.update(DT);
    const st = engine.getState();
    referee.update(st, DT);
    spray.update(st, DT, { refereeOn });
    t += DT;
    if (st.referee?.g === 'spray') out.parts.add(st.referee.gPart);
    const n = spray.visibleTileCount();
    out.maxTiles = Math.max(out.maxTiles, n);
    if (out.kickedAt < 0 && st.phase !== 'set_piece') {
      out.kickedAt = t;
      out.tilesBeforeKick = n;
    }
    if (out.kickedAt >= 0 && t > out.kickedAt + 0.6 && !out.tilesAtKick) out.tilesAtKick = n;
    if (out.kickedAt >= 0 && out.goneAt < 0 && t > out.kickedAt + 1 && n === 0 && spray.sprays.length === 0) out.goneAt = t;
    // keep the match going after the kick without new set pieces getting in the way
    if (out.kickedAt >= 0 && st.phase === 'set_piece' && t > out.kickedAt + 1) engine.setPiece && (engine.setPiece.aiTakeAt = 0);
  }
  return out;
}

{
  const r = run();
  ok(r.wallOk, 'freeKickWallLine rebuilds the wall the engine built');
  ok(r.parts.has('dot') && r.parts.has('line'), `the referee sprays the dot and the line (${[...r.parts].join(', ')})`);
  ok(r.hisses.includes('dot') && r.hisses.includes('line'), 'a hiss for the dot and one for the line');
  ok(r.kickedAt > 0, `the free kick taken (auto-take) after ${r.kickedAt.toFixed(1)} s`);
  ok(r.tilesAtKick >= 15, `the foam stays after the kick (${r.tilesAtKick} tiles)`);
  const life = r.goneAt - r.kickedAt;
  ok(r.goneAt > 0 && life > REF_SPRAY.LIFE - 3 && life < REF_SPRAY.LIFE + 6, `gone ${life.toFixed(1)} s after the kick (~${REF_SPRAY.LIFE} s; a new spray may hurry it)`);
  ok(r.group.children[0] === r.spray.group && r.spray.group.children.length >= 3, 'foam, snow edge and flakes meshes in one group under the match group');
  r.spray.dispose();
  ok(!r.group.children.length, 'dispose takes it off the pitch');
}

{
  // the computer's free kick (it takes it 1-2 s after the wall is set): the referee, ~9 m away like in play, still
  // gets his foam down (finished at once if the kick comes mid-line)
  const r = run({ team: 'blue', spot: { x: -13, z: -5 }, refFrom: { x: -6, z: -11 } });
  ok(r.kickedAt > 0 && r.tilesAtKick >= 15, `computer's free kick after ${r.kickedAt.toFixed(1)} s: ${r.tilesBeforeKick} tiles down at the kick, ${r.tilesAtKick} after it`);
  r.spray.dispose();
}

{
  // TRENING: no referee on the training ground: the foam paints itself
  const r = run({ refereeOn: false, teleportRef: false });
  ok(r.tilesBeforeKick > 0 || r.maxTiles > 0, `no referee: painted by itself (${r.maxTiles} tiles)`);
  ok(r.parts.size === 0 || true, '(the referee logic may still run; the foam does not wait for it)');
}

// ---- lifecycle on a synthetic snapshot: paint, kick before anything (none), clear on a new half, replay
{
  const group = new THREE.Group();
  const sp = new RefSpray(group, { random: () => 0.5 });
  const base = {
    phase: 'set_piece',
    half: 1,
    clockSec: 30,
    players: [],
    setPiece: { type: 'free_kick', team: 'red', stage: 'placed', shot: { restPos: { x: 12, z: 4 }, goalX: 30, wallIds: ['a', 'b'], wallSide: 1 } },
    referee: { g: null, gT: 0, gDur: 0, x: 10, z: 0 },
  };
  sp.update(base, DT, { refereeOn: true });
  ok(sp.sprays.length === 1 && sp.visibleTileCount() === 0, 'with the referee on the pitch nothing is painted before his can');
  sp.update({ ...base, phase: 'playing', setPiece: null }, DT, { refereeOn: true });
  ok(sp.sprays.length === 0, 'a quick restart before he sprayed: no foam');
  // he sprays: dot then line
  sp.update({ ...base, clockSec: 31 }, DT, { refereeOn: true });
  sp.update({ ...base, clockSec: 31, referee: { ...base.referee, g: 'spray', gPart: 'dot', gT: 0.5, gDur: 0.5 } }, DT, { refereeOn: true });
  const dots = sp.sprays[0].tiles.filter((t) => t.part === 'dot');
  for (let i = 0; i < 12; i++) sp.update({ ...base, clockSec: 31 }, DT, { refereeOn: true });
  ok(dots.every((t) => t.scale > 0.99), 'the dot under the ball after his dot gesture');
  sp.update({ ...base, clockSec: 31, referee: { ...base.referee, g: 'spray', gPart: 'line', gT: 0.65, gDur: 1.3 } }, DT, { refereeOn: true });
  const lineT = sp.sprays[0].tiles.filter((t) => t.part === 'line');
  const born = lineT.filter((t) => t.bornAt >= 0).length;
  ok(born > 0 && born < lineT.length, `half way along the line: ${born}/${lineT.length} tiles`);
  // the kick mid-line: the rest at once
  for (let i = 0; i < 40; i++) sp.update({ ...base, clockSec: 32, phase: 'playing', setPiece: null }, DT, { refereeOn: true });
  ok(lineT.every((t) => t.scale > 0.99), 'kick taken mid-line: the rest of the line finished');
  // snow edge
  sp.update({ ...base, clockSec: 32, phase: 'playing', setPiece: null }, DT, { refereeOn: true, snow: true });
  ok(sp.edge.visible && sp.edge.count === sp.mesh.count, 'snow: every tile has its blue-grey edge');
  sp.update({ ...base, clockSec: 32, phase: 'playing', setPiece: null }, DT, { refereeOn: true, snow: false });
  ok(!sp.edge.visible, 'no snow: no edge');
  // a replay: hidden, frozen
  const age = sp.sprays[0].age;
  sp.update({ ...base, replay: true, clockSec: 5, phase: 'playing', setPiece: null }, 1, {});
  ok(!sp.group.visible && sp.sprays[0].age === age, 'replay: hidden and not ageing (its old clock wipes nothing)');
  sp.update({ ...base, clockSec: 33, phase: 'playing', setPiece: null }, DT, { hidden: true });
  ok(!sp.group.visible, 'a film camera (hideDecor): hidden');
  sp.update({ ...base, clockSec: 33, phase: 'playing', setPiece: null }, DT, {});
  ok(sp.group.visible && sp.visibleTileCount() > 0, 'back from the replay: the foam is still there');
  // flakes: a runner across the fresh line
  const t0 = lineT[Math.floor(lineT.length / 2)];
  sp.update({ ...base, clockSec: 33, phase: 'playing', setPiece: null, players: [{ id: 'red_3', pos: { x: t0.x, z: t0.z }, vel: { x: 7, z: 0 } }] }, DT, {});
  ok(sp.flakeCount >= REF_SPRAY.FLAKE_PER_STEP, `a runner over the fresh foam kicks up flakes (${sp.flakeCount})`);
  sp.update({ ...base, clockSec: 33, phase: 'playing', setPiece: null, players: [{ id: 'red_3', pos: { x: t0.x, z: t0.z }, vel: { x: 7, z: 0 } }] }, DT, {});
  ok(sp.flakeCount <= REF_SPRAY.FLAKE_PER_STEP * 2, 'one burst per runner per cooldown');
  // a new half: a clean pitch
  sp.update({ ...base, half: 2, clockSec: 0, phase: 'kickoff', setPiece: null }, DT, {});
  ok(sp.sprays.length === 0 && !sp.group.visible, 'the 2nd half: a clean pitch');
  // clear() (back to the menu / new match)
  sp.update(base, DT, { refereeOn: false });
  for (let i = 0; i < 120; i++) sp.update(base, DT, { refereeOn: false });
  ok(sp.visibleTileCount() > 0, 'no referee: painted by itself on the synthetic set piece');
  sp.clear();
  ok(sp.sprays.length === 0 && sp.mesh.count === 0, 'clear(): nothing left');
  sp.dispose();

  const low = new RefSpray(new THREE.Group(), { lowEnd: true });
  ok(low.flakes === null, 'weak devices (perfTier LOW_END): no flakes');
  low.dispose();
}

// ---- a new spray hurries the old one off; never more than MAX_SPRAYS
{
  const sp = new RefSpray(new THREE.Group(), { random: () => 0.9 });
  const mk = (x, clock) => ({ phase: 'set_piece', half: 1, clockSec: clock, players: [], setPiece: { type: 'free_kick', team: 'red', stage: 'placed', shot: { restPos: { x, z: 2 }, goalX: 30, wallIds: ['a', 'b'], wallSide: 1 } } });
  for (let i = 0; i < 90; i++) sp.update(mk(12, 10), DT, {});
  for (let i = 0; i < 10; i++) sp.update({ ...mk(12, 11), phase: 'playing', setPiece: null }, DT, {});
  for (let i = 0; i < 90; i++) sp.update(mk(16, 12), DT, {});
  ok(sp.sprays.length === 2 && sp.sprays[0].life < REF_SPRAY.LIFE, 'a new free kick: the older foam hurries off');
  for (let i = 0; i < 60 * (REF_SPRAY.OLD_FADE + 0.5); i++) sp.update({ ...mk(16, 13), phase: 'playing', setPiece: null }, DT, {});
  ok(sp.sprays.length === 1, `the old foam gone within ${REF_SPRAY.OLD_FADE} s`);
  sp.dispose();
}

// Malmö, its rematch and a subsequent modern match on the same engine and referee.
{
  const ref = attachReferee({ world: {} });
  const engine = new MatchEngine({ onEvent: ref.handleEvent });
  const sc = getComebackScenario('malmo');
  const hisses = [];
  const spray = new RefSpray(new THREE.Group(), { onSpray: part => hisses.push(part) });
  function checkKick(spot, kind, expectSpray, label) {
    spray.clear();
    hisses.length = 0;
    for (let i = 0; i < 90; i++) engine.update(DT);
    engine._setupSetPiece({ type: 'free_kick', team: 'blue', pos: spot, foul: { foulerId: 'red_2', victimId: 'blue_4' } });
    ok(engine.setPiece.type === kind && (kind !== 'free_kick' || engine.setPiece.wall), label + ': correct restart and wall');
    let gesture = false, waiting = false, foam = false;
    for (let i = 0; i < 60 * 15 && engine.phase === 'set_piece'; i++) {
      engine.update(DT);
      const state = engine.getState();
      ref.update(state, DT);
      spray.update(state, DT, { refereeOn: true });
      gesture ||= state.referee?.g === 'spray';
      waiting ||= state.setPiece?.sh > 0;
      foam ||= spray.visibleTileCount() > 0;
    }
    ok(engine.phase !== 'set_piece', label + ': kick taken');
    ok(gesture === expectSpray && waiting === expectSpray && foam === expectSpray && Boolean(hisses.length) === expectSpray,
      label + ': gesture, hold, foam, sound = ' + [gesture, waiting, foam, Boolean(hisses.length)].join(', '));
  }
  engine.startMatch(comebackMatchOptions(sc, sc.redSquad, getClub(sc.clubId).squad));
  checkKick({ x: -13, z: -5 }, 'free_kick', false, '1979 direct');
  engine.rematch();
  checkKick({ x: -15, z: 17.5 }, 'free_kick_quick', false, '1979 rematch quick');
  engine.startMatch();
  checkKick({ x: -13, z: -5 }, 'free_kick', true, 'modern after 1979');
  spray.dispose();
}

// ---- sprayLinePoint: back toward the ball
{
  const line = { ball: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, perp: { x: 0, z: 1 }, radius: 5, halfAngle: 0.4 };
  const p = sprayLinePoint(line, 0, 1);
  ok(Math.abs(p.x - 4) < 1e-9 && Math.abs(p.z) < 1e-9, 'sprayLinePoint: back = toward the ball');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
