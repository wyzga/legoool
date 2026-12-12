// KLOCKOWY MEDYK Z LODOWYM SPRAYEM (scene/pitchMedic.js + game/foulCam.js held limbs + playerMesh.js holdFall):
// he comes on from the nearest touchline for the man, kneels, sprays once (the limb snaps back, the man gets
// up), jogs off; a card foul calls him, a goal / new half sends him off; busy with one man he ignores another;
// a man sent off / never reached = a silent release; the replay / menu clears him; FoulCam keeps the popped
// limbs on the turf until his spray (or MEDIC_HOLD_MAX_SEC), cancel / a goal puts them back at once.
// Cosmetic only: no engine, no network here.
//   node scripts/test_pitch_medic.mjs
import * as THREE from 'three';
import { MEDIC_TUNING as M, medicData, medicEntry, medicAllowed, PitchMedic, medicEvent, attachPitchMedic } from '../src/scene/pitchMedic.js';
import { FoulCam, FOUL_CAM_TUNING as FT } from '../src/game/foulCam.js';
import { LegoPlayerVisual } from '../src/scene/playerMesh.js';
import { PITCH } from '../src/game/constants.js';

let s = 11;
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

// a stand-in PlayerVisual: a root with the four limbs and two hands, a fall that can be held
function fakeVisual(id, x = 0, z = 0) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const nodes = {};
  for (const k of ['head', 'legL', 'legR', 'armL', 'armR', 'handL', 'handR']) {
    nodes[k] = new THREE.Group();
    nodes[k].position.set(k.endsWith('L') ? -0.2 : 0.2, k.startsWith('leg') ? 0.6 : 1.2, 0);
    root.add(nodes[k]);
  }
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshStandardMaterial());
  nodes.handR.add(hand);
  return {
    id,
    team: 'red',
    root,
    nodes,
    ownedMaterials: [],
    holds: [],
    syncs: 0,
    disposed: false,
    holdFall(on) {
      this.holds.push(on);
      return true;
    },
    triggerFoulFall() {},
    triggerExpression() {},
    sync() {
      this.syncs++;
    },
    dispose() {
      this.disposed = true;
    },
  };
}
const factory = { ready: true, made: 0, createPlayerVisual: ({ id }) => (factory.made++, fakeVisual(id)) };

// ---- pure helpers
{
  const a = medicEntry(10, -6);
  ok(a.side === -1 && Math.abs(a.z + (PITCH.HALF_WIDTH + M.OUT)) < 1e-9 && a.x === 10, 'a man at z<0: he comes on from the near (negative) touchline, level with him');
  const b = medicEntry(PITCH.HALF_LENGTH + 5, 3);
  ok(b.side === 1 && b.x === PITCH.HALF_LENGTH - 1, 'by the corner flag: clamped inside the touchline');
  const roster = [
    { slug: 'a', pos: 'Obrońcy' },
    { slug: 'k', pos: 'Bramkarze' },
    { slug: 'b', pos: 'Pomocnicy' },
    { slug: 'c', pos: 'Napastnicy' },
  ];
  const d = medicData(roster, [{ slug: 'a' }], [{ slug: 'b' }]);
  ok(d.slug === 'c' && d.display && d.num === '', `his face: a roster man in neither squad, not a keeper (${d.slug}, "${d.display}")`);
  ok(typeof medicAllowed() === 'boolean', `medicAllowed() answers (${medicAllowed()}: the weakest tier does without)`);
}

// ---- medicEvent: who calls him, what sends him off
{
  const calls = [];
  const api = { summon: (i) => calls.push(['summon', i]), clear: () => calls.push(['clear']) };
  medicEvent({ type: 'foul', booking: 'yellow', victimId: 'r1', pos: { x: 3, z: 4 } }, api);
  medicEvent({ type: 'foul', booking: 'red', victimId: 'r2', pos: { x: 3, z: 4 } }, api);
  medicEvent({ type: 'foul', booking: null, victimId: 'r3', pos: { x: 3, z: 4 } }, api);
  medicEvent({ type: 'foul', booking: 'yellow', advantageBack: true, victimId: 'r4', pos: { x: 3, z: 4 } }, api);
  ok(calls.length === 2 && calls[0][1].victimId === 'r1' && calls[1][1].victimId === 'r2', 'a yellow / red card foul calls him; a plain foul and an advantage brought back do not');
  calls.length = 0;
  for (const type of ['goal', 'kickoff', 'second_half', 'halftime', 'fulltime']) medicEvent({ type }, api);
  medicEvent({ type: 'pass' }, api);
  ok(calls.length === 5 && calls.every((c) => c[0] === 'clear'), 'goal / kickoff / second half / half time / full time send him off');
}

// ---- PitchMedic: on, kneel, one spray, off
function runMedic({ victimMoves = null, sentOffAt = -1, maxSec = 20 } = {}) {
  const victim = fakeVisual('r7', 6, 5);
  const medic = new PitchMedic(factory, { display: 'x' });
  const sprays = [];
  medic.getVisual = (id) => (id === 'r7' ? victim : null);
  medic.onSpray = (id, reason) => sprays.push({ id, reason, t: tt });
  const p = { id: 'r7', pos: { x: 6, z: 5 }, sentOff: false };
  const match = { players: [p], ball: { pos: { x: 0, y: 0, z: 0 } } };
  let tt = 0;
  const log = { stages: [], maxMist: 0, mistAtSpray: 0, sprayStage: null, arriveDist: null, visibleIn: false };
  ok(medic.summon({ victimId: 'r7', x: 6, z: 5 }), 'summon: he is on his way');
  ok(victim.holds[0] === true, 'summon: the man stays down (holdFall(true))');
  ok(Math.abs(medic.state.pos.z - (PITCH.HALF_WIDTH + M.OUT)) < 1e-9, 'he starts off the near touchline');
  ok(medic.summon({ victimId: 'r7', x: 6, z: 5 }) === true && medic.summon({ victimId: 'b2', x: 0, z: 0 }) === false, 'busy: same man yes, another man no');
  while (tt < maxSec && medic.active) {
    if (sentOffAt >= 0 && tt >= sentOffAt) p.sentOff = true;
    if (victimMoves) victimMoves(victim, p, tt);
    medic.sync(match, DT);
    tt += DT;
    const st = medic.job?.stage || 'done';
    if (log.stages[log.stages.length - 1] !== st) {
      log.stages.push(st);
      if (st === 'treat') log.arriveDist = Math.hypot(medic.state.pos.x - victim.root.position.x, medic.state.pos.z - victim.root.position.z);
    }
    if (medic.root.visible && st === 'in') log.visibleIn = true;
    log.maxMist = Math.max(log.maxMist, medic.mist.count);
    if (sprays.length === 1 && log.sprayStage == null) log.sprayStage = { stage: st, t: medic.job?.t };
  }
  return { medic, victim, sprays, log, tt };
}
{
  const { medic, victim, sprays, log, tt } = runMedic();
  ok(log.stages.join('>') === 'in>treat>out>done', `the round: ${log.stages.join(' > ')} in ${tt.toFixed(1)} s`);
  ok(log.visibleIn, 'he is seen running on');
  ok(log.arriveDist != null && Math.abs(log.arriveDist - M.BESIDE) < 0.45, `kneels beside the man (${log.arriveDist?.toFixed(2)} m)`);
  ok(sprays.length === 1 && sprays[0].id === 'r7' && sprays[0].reason === 'card', 'one spray, for that man (reason card)');
  ok(log.sprayStage?.stage === 'treat' && Math.abs(log.sprayStage.t - M.SPRAY_AT) < 2 * DT, `the spray comes ${M.SPRAY_AT} s into the kneel`);
  ok(victim.holds.join() === 'true,false', 'the man gets up exactly at the spray (holdFall(false) once)');
  ok(log.maxMist > 10, `the white-blue mist (${log.maxMist} flecks)`);
  ok(!medic.active && !medic.root.visible, 'off the pitch: gone from the picture');
  for (let i = 0; i < 60; i++) medic.sync({ players: [] }, DT);
  ok(medic.mist.count === 0, 'the mist melts away');
  medic.dispose();
  ok(medic.visual.disposed, 'dispose frees his figure');
}
{
  const { sprays, log } = runMedic({ sentOffAt: 0.5 });
  ok(sprays.length === 1 && sprays[0].reason === 'clear' && log.stages.includes('out') && !log.stages.includes('treat'), 'the man sent off before he gets there: a silent release, he turns back');
}
{
  // the man jogs away (play goes on): he never catches him, gives up after IN_MAX_SEC
  const { sprays, log } = runMedic({
    victimMoves: (v, p, t) => {
      v.root.position.x = 6 + t * 12;
      p.pos.x = v.root.position.x;
    },
  });
  ok(sprays.length === 1 && sprays[0].reason === 'clear' && sprays[0].t >= M.IN_MAX_SEC - DT && sprays[0].t < M.IN_MAX_SEC + 0.1, `never reached: silent release after ${M.IN_MAX_SEC} s`);
  ok(log.stages.join('>').endsWith('out>done'), 'and he jogs back off');
}
{
  const victim = fakeVisual('r7', 6, 5);
  const medic = new PitchMedic(factory, {});
  const sprays = [];
  medic.getVisual = () => victim;
  medic.onSpray = (id, reason) => sprays.push(reason);
  medic.summon({ victimId: 'r7', x: 6, z: 5 });
  for (let i = 0; i < 20; i++) medic.sync({ players: [{ id: 'r7', pos: { x: 6, z: 5 } }] }, DT);
  medic.clear();
  ok(sprays.join() === 'clear' && victim.holds.join() === 'true,false' && !medic.active && !medic.root.visible, 'clear() mid-run: silent release, the man up, the medic gone');
  medic.clear();
  ok(sprays.length === 1, 'a second clear() releases nothing twice');
}

// ---- attachPitchMedic: the world hooks (spawn, events, replay / menu, draft, dispose)
{
  const vis = fakeVisual('r7', -8, -4);
  const calls = { sync: 0, fx: 0, disp: 0, sprays: [] };
  const world = {
    playerFactory: factory,
    playersGroup: new THREE.Group(),
    matchGroup: new THREE.Group(),
    playerById: new Map([['r7', vis]]),
    timeScale: 1,
    elapsed: 0,
    spawnMatchTeams() {
      return 'spawned';
    },
    syncState() {
      calls.sync++;
    },
    handleBrickFxEvent() {
      calls.fx++;
    },
    setDraftMode(on) {
      this.draftMode = on;
    },
    dispose() {
      calls.disp++;
    },
    onMedicSpray: (id, reason) => calls.sprays.push([id, reason]),
  };
  const api = attachPitchMedic({ world, roster: [{ slug: 'z', pos: 'Pomocnicy' }] });
  ok(world.pitchMedic === api && typeof api.summon === 'function', 'world.pitchMedic = { summon, clear, medic }');
  ok(world.spawnMatchTeams([], []) === 'spawned', 'spawnMatchTeams still answers as before');
  const allowed = medicAllowed();
  ok(Boolean(api.medic) === allowed, `a medic per match when the device allows (${allowed})`);
  if (api.medic) {
    ok(world.playersGroup.children.includes(api.medic.root) && world.matchGroup.children.includes(api.medic.mist), 'his figure and the mist are in the scene');
    const state = { phase: 'play', players: [{ id: 'r7', pos: { x: -8, z: -4 } }], ball: { pos: { x: 0, y: 0, z: 0 } } };
    world.handleBrickFxEvent({ type: 'foul', booking: 'yellow', victimId: 'r7', pos: { x: 0, z: 0 } });
    ok(calls.fx === 1 && api.medic.active && api.medic.state.pos.z < 0, 'a yellow-card foul (event): on he comes, from the touchline nearest the man (his figure, not evt.pos)');
    for (let i = 0; i < 600 && api.medic.active; i++) world.syncState(state, DT);
    ok(calls.sprays.length === 1 && calls.sprays[0][0] === 'r7' && calls.sprays[0][1] === 'card' && !api.medic.active, 'synced by the world: he sprays (world.onMedicSpray) and leaves');
    ok(calls.sync > 0, 'the world\'s own syncState still runs');
    api.summon({ victimId: 'r7', reason: 'limb' });
    world.syncState({ ...state, replay: true }, DT);
    ok(!api.medic.active && !api.medic.root.visible && calls.sprays[1]?.[1] === 'clear', 'a replay: no physio in the picture, the man whole (silent)');
    api.summon({ victimId: 'r7' });
    world.handleBrickFxEvent({ type: 'goal' });
    ok(!api.medic.active, 'a goal sends him off');
    api.summon({ victimId: 'r7' });
    world.syncState(null, DT);
    ok(!api.medic.active, 'the menu (no match state) clears him');
    world.setDraftMode(true);
    ok(api.summon({ victimId: 'r7' }) === false, 'the line-up draft: never on');
    world.setDraftMode(false);
    world.noReferee = true;
    ok(api.summon({ victimId: 'r7' }) === false, 'no referee (training ground): no physio either');
    world.noReferee = false;
    const m = api.medic;
    world.dispose();
    ok(calls.disp === 1 && m.visual.disposed && !api.medic, 'world.dispose disposes him');
  }
}

// ---- FoulCam: the limbs wait on the turf for his spray
function foulCamCase({ medicComes = true, booking = 'yellow' } = {}) {
  const vis = fakeVisual('r7', 2, 3);
  const world = { matchGroup: new THREE.Group(), playerById: new Map([['r7', vis]]) };
  const fc = new FoulCam({ world });
  const info = [];
  fc.onLimbsOff = (i) => (info.push(i), medicComes);
  fc.handleEvent({ type: 'foul', victimId: 'r7', playerId: 'b3', booking, pos: { x: 2, z: 3 } }, { camera: false, slowMo: false });
  return { fc, vis, world, info };
}
const hidden = (vis) => ['legL', 'legR', 'armL', 'armR'].filter((k) => !vis.nodes[k].visible).length;
const play = (fc, sec, phase = 'play') => {
  for (let t = 0; t < sec; t += DT) {
    fc.preUpdate(DT);
    fc.update({ phase }, DT);
  }
};
{
  const { fc, vis, world, info } = foulCamCase();
  ok(info.length === 1 && info[0].victimId === 'r7' && info[0].reason === 'limb' && info[0].booking === 'yellow', 'limbs off: onLimbsOff asks for the physio (victim, spot, booking)');
  const off = hidden(vis);
  ok(off >= 1 && world.matchGroup.children.length === off, `${off} limb(s) on the turf`);
  play(fc, FT.ONLINE_HOLD_SEC + 0.5);
  ok(!fc.active && fc.held && hidden(vis) === off && world.matchGroup.children.length === off, 'the close-up is over, the limbs still lie there (held)');
  play(fc, 2);
  ok(fc.held && hidden(vis) === off, '...and keep waiting for the spray');
  ok(fc.snapBack('b9') === false && fc.held, 'snapBack for another man: nothing');
  ok(fc.snapBack('r7') === true, 'the spray: snapBack(victim)');
  play(fc, FT.MEDIC_SNAP_SEC + 0.1);
  ok(!fc.held && hidden(vis) === 0 && world.matchGroup.children.length === 0, `back in their sockets within ${FT.MEDIC_SNAP_SEC} s`);
}
{
  const { fc, vis } = foulCamCase();
  play(fc, FT.ONLINE_HOLD_SEC + 0.2);
  ok(fc.held, 'held...');
  play(fc, FT.MEDIC_HOLD_MAX_SEC + FT.MEDIC_SNAP_SEC + 0.2);
  ok(!fc.held && hidden(vis) === 0, `...no spray ever: they snap back by themselves after ${FT.MEDIC_HOLD_MAX_SEC} s`);
}
{
  const { fc, vis } = foulCamCase();
  play(fc, 0.3);
  ok(fc.snapBack('r7') === true && fc._holdForMedic === false, 'sprayed during the close-up: the limbs go back at its usual beat');
  play(fc, FT.ONLINE_HOLD_SEC);
  ok(!fc.held && hidden(vis) === 0, '...and are not held after it');
}
{
  const { fc, vis } = foulCamCase();
  play(fc, FT.ONLINE_HOLD_SEC + 0.2);
  play(fc, 0.1, 'goal');
  ok(!fc.held && hidden(vis) === 0, 'a goal while they wait: put back at once');
  const c2 = foulCamCase();
  play(c2.fc, FT.ONLINE_HOLD_SEC + 0.2);
  c2.fc.cancel();
  ok(!c2.fc.held && hidden(c2.vis) === 0 && c2.world.matchGroup.children.length === 0, 'cancel() (restart / menu): put back at once');
}
{
  const { fc, vis } = foulCamCase({ medicComes: false, booking: null });
  play(fc, FT.ONLINE_HOLD_SEC + 0.3);
  ok(!fc.held && hidden(vis) === 0, 'no physio (busy / weak device): the limbs snap back as before');
}

// ---- holdFall: only a foul pratfall can be held
{
  const v = { _stun: { kind: 'fall', t: 0.2 } };
  ok(LegoPlayerVisual.prototype.holdFall.call(v, true) === true && v._stun.hold === true && v._stun.holdT === 0, 'holdFall(true) on a fall');
  ok(LegoPlayerVisual.prototype.holdFall.call(v, false) === true && v._stun.hold === false, 'holdFall(false) lets him up');
  ok(LegoPlayerVisual.prototype.holdFall.call({ _stun: { kind: 'stagger' } }, true) === false && LegoPlayerVisual.prototype.holdFall.call({ _stun: null }, true) === false, 'no fall (a stagger / nothing): nothing to hold');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
