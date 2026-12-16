// node scripts/test_park1936.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  COMEBACK_SCENARIOS, COMEBACK_ACTION_IDS, WISLA_1932, WISLA_1936, WISLA_1936_XI,
  comebackRedSquad, comebackStartScore, isMatchOnly, otherComebackScenario,
} from '../src/game/comebackMode.js';
import { CLUB_IDS, getClub, wislaRetroKit } from '../src/fortress/clubs.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { MATCH_FILMS } from '../src/game/comebackFilm.js';
import { parkShotStart, parkMeetPose, lineOrder, ParkFilmStage1932 } from '../src/game/parkFilm1932.js';
import { eraOfVenue, isParkVenue, showsCards } from '../src/game/retroEra.js';
import { crowdPlaces, climbers } from '../src/scene/park1932/crowd.js';
import { TC, TR, TW, FX, FF, GATE } from '../src/scene/park1932/layout.js';
import { Park1932, parkSeats } from '../src/scene/park1932.js';
import { grandstand1936 } from '../src/scene/park1932/stand1936.js';

const sc = COMEBACK_SCENARIOS[1];
assert.equal(sc.id, 'blues36');
assert.ok(isMatchOnly(sc));
assert.equal(sc.date, '1936-05-24');
assert.equal(sc.kickoff, '17:30');
assert.deepEqual(sc.result, { red: 1, blue: 0 });
assert.deepEqual(comebackStartScore(sc), { red: 0, blue: 0 });
assert.equal(sc.venue, 'park1936');
assert.ok(isParkVenue(sc.venue) && isParkVenue('park1932') && !isParkVenue('stadium'));
assert.equal(eraOfVenue(sc.venue), sc.era);
assert.equal(showsCards(sc.era), false);
assert.equal(COMEBACK_ACTION_IDS.length, 5);
assert.ok(!COMEBACK_ACTION_IDS.includes(sc.id));
for (const s of COMEBACK_SCENARIOS) assert.ok(!isMatchOnly(otherComebackScenario(s.id)));

const red = comebackRedSquad([], sc).map(p => ({ ...p, kit: wislaRetroKit(p.isGK, sc.era) }));
assert.deepEqual(red.map(p => p.surname), ['MADEJSKI', 'SITKO', 'SZUMILAS', 'ŁYKO', 'KOTLARCZYK', 'WOŹNIAK']);
assert.equal(WISLA_1936_XI.length, 11);
for (const p of red) assert.equal(WISLA_1936_XI[p.num - 1].toUpperCase(), (p.firstName + ' ' + p.surname).toUpperCase());
assert.equal(red.find(p => p.slug === sc.captain).firstName, 'Jan');
assert.equal(red.find(p => p.slug === sc.hero).surname, 'ŁYKO');
for (const key of ['idx', 'slug', 'texKey']) assert.equal(new Set([...WISLA_1932, ...WISLA_1936].map(p => p[key])).size, 12);
const blues = getClub(sc.clubId);
assert.equal(blues.name, 'Blues Londyn');
assert.equal(blues.crest.shape, 'round');
assert.equal(blues.crest.motif, 'pensioner');
assert.match(decodeURIComponent(blues.crestUrl), /BLUES LONDYN FOOTBALL CLUB/);
assert.ok(blues.squad.every(p => p.kit.crestUrl === blues.crestUrl));
assert.ok(!CLUB_IDS.includes(blues.id));
assert.equal(blues.matchKit.jersey, '#1749A6');
assert.equal(blues.squad.length, 6);
const names = "Woodley O'Hare Barber Mitchell Craig Miller Spence Argue Mills Burgess Barraclough Allum".toUpperCase().split(' ');
for (const p of blues.squad) assert.ok(!names.includes(p.surname.replaceAll('’', "'")));
for (const team of [red, blues.squad]) {
  assert.ok(team[0].isGK && team.filter(p => p.isGK).length === 1);
  assert.ok(team.every(p => p.kit.retro && p.kit.bare && !p.kit.sponsor));
}

const shots = MATCH_FILMS[sc.id];
assert.ok(shots.some(s => s.id === 'rail'));
const lineup = shots.find(s => s.id === 'lineup').title();
for (const name of WISLA_1936_XI) assert.ok(lineup.includes(name));
assert.doesNotMatch(shots.map(s => s.kicker() + s.title()).join(' '), /1932|derby|2:2|Pasy|Chelsea/i);

// Stub only the painting API. Build the actual park, switch seasons and probe the
// physical openings from the pitch with rays rather than relying on mesh names.
const ctx = new Proxy({}, { get: (_, k) => /^create(Radial|Linear)Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {} });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
globalThis.Path2D = class {};
const park = new Park1932({ venue: sc.venue, low: true });
assert.equal(park.stands.size, 1);
const stand = park.stands.get(sc.venue);
assert.ok(stand.getObjectByName('towarzystwo sportowe „wisła”'));
assert.ok(stand.getObjectByName('Jubileusz 1906–1936'));
const mesh = stand.children.find(c => c.material?.vertexColors);
const blocked = (x, y, z) => {
  const pos = new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld);
  return new THREE.Raycaster(pos, new THREE.Vector3(0, 0, 1), 0, 2).intersectObject(mesh).length > 0;
};
for (const x of [-6.24, -3.12, 0.3, 3.12, 6.24]) {
  assert.ok(!blocked(x, 6.52, -40));
  assert.ok(blocked(x, 7.3, -40));
}
assert.ok(!blocked(8.85, 6.48, -40) && blocked(8.85, 7.1, -40));
assert.ok(!blocked(0, 1.4, -32) && blocked(0, 2.85, -32));
const seats = crowdPlaces(sc.venue).filter(p => p.pose === 'sit');
assert.ok(seats.length > 500 && seats.every(p => Math.abs(p.x) >= 3.65 || p.z < -34));
assert.ok(seats.every(p => Math.abs(p.x) <= 13.05 || Math.abs(p.x) >= 14.45));
// A continuous standing crowd on the straight and both bends, even on a phone.
for (const density of ['low', 'high']) {
  const rail = crowdPlaces(sc.venue, density).filter(p => p.pose === 'stand');
  const rows = density === 'low' ? 3 : 5;
  for (const p of rail) {
    const r = Math.hypot(Math.max(0, Math.abs(p.x) - TC), p.z);
    assert.ok(r > TR + TW + 0.9 && p.z < FF - 0.6 && Math.abs(p.x) < FX - 0.6);
    assert.ok(p.z >= -16 || p.x < 0 || p.x >= GATE + 3.5);
    assert.ok(climbers.every(([x, z]) => Math.hypot(p.x - x, p.z - z) >= 1.4));
    assert.ok(p.x * Math.sin(p.a) + p.z * Math.cos(p.a) < 0);
  }
  for (let i = 0; i < rows; i++) {
    const line = rail.filter(p => Math.abs(p.x) < TC && Math.abs(p.z - (TR + TW + 1 + i * 0.97)) < 0.1);
    assert.ok(line.length >= 38);
    assert.ok(line.every((p, k) => !k || p.x - line[k - 1].x < 1.1));
  }
  for (const s of [-1, 1]) assert.ok(rail.filter(p => s * p.x > TC + TR + TW && Math.abs(p.z) < 12).length >= rows * 20);
  const fans = parkSeats({ hairKeys: Array(6), faceCount: 16 }, { density, venue: sc.venue });
  assert.equal(fans.filter(p => p.pose === 'stand').length, rail.length);
}
park.setStand('park1932');
assert.ok(!stand.visible && park.stands.get('park1932').visible);
park.setStand('park1936');
assert.ok(stand.visible && !park.stands.get('park1932').visible);
assert.equal(park.stands.size, 2);

const world = {
  scene: new THREE.Scene(), stadium: { parkGround: park }, matchGroup: new THREE.Group(),
  playerFactory: {
    ready: true,
    createPlayerVisual: ({ id, isGK }) => {
      const root = new THREE.Group();
      const nodes = {};
      for (const k of ['torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'handL', 'handR']) root.add(nodes[k] = new THREE.Object3D());
      nodes.handL.position.set(0.2, 1.2, 0.2);
      nodes.handR.position.set(-0.2, 1.2, 0.2);
      return { id, isGK, root, nodes, ownedMaterials: [], sync(s) { root.position.set(s.pos.x, 0, s.pos.z); } };
    },
  },
};
const config = { redSquad: red, blueSquad: blues.squad };
const stage = new ParkFilmStage1932({ world, shots, captain: sc.captain, config });
assert.equal(stage.walkers.length, 13);
assert.equal(stage.faces.at(-1).title, 'Jan Kotlarczyk');
assert.equal(stage.walk0, parkShotStart('tunnel', shots));
assert.equal(stage.kick0, parkShotStart('kickoff', shots));
stage.update(parkShotStart('stand', shots), 1 / 60);
assert.ok(world.hideMatch && !park.group.userData.gateDoors.visible);
assert.ok(stage.walkers.every(w => !w.visual.root.visible));
stage.update(stage.walk0 + 0.1, 1 / 60);
assert.ok(stage.walkers.every(w => w.visual.root.visible && Math.abs(w.state.pos.x) <= 1 && w.state.pos.z > 32));
// the Blues come out behind their captain with the leather ball, the keeper (all in black) right behind him
const bluesGk = blues.squad.find(p => p.isGK);
assert.equal(bluesGk.kit.jersey, '#1D1C21');
assert.deepEqual(lineOrder(blues.squad, '', true).slice(0, 2).map(p => Boolean(p.isGK)), [false, true]);
assert.equal(lineOrder(red, sc.captain).at(-1).isGK, true); // (Wisła: the keeper last, as in 1932)
const blueWalk = stage.walkers.filter(w => w.visual.id.startsWith('park32_blue_'));
assert.ok(!blueWalk[0].visual.isGK && blueWalk[1].visual.isGK);
assert.equal(stage.carrier, blueWalk[0]);
assert.ok(stage.ball.visible && stage.ball.parent === stage.group);
assert.ok(blueWalk[0].carry && blueWalk[0].visual.poseOverride === blueWalk[0].poseFn);
const bp = stage.ball.position, cp = blueWalk[0].state.pos;
assert.ok(Math.hypot(bp.x - cp.x, bp.z - cp.z) < 1 && bp.y > 0.5 && bp.y < 1.4, "the ball in the captain's hands");
stage.update(parkShotStart('faces', shots), 1 / 60);
assert.ok(stage.walkers.every(w => w.state.speed === 0 && w.state.pos.z === 8));
// the toss: nobody bows (the Blues did not bow to Wisła), all three look down; the ball on the centre spot
assert.equal(stage.bow, false);
stage.update(stage.meet0 + 2, 1 / 60);
for (const w of stage.walkers.filter(x => x.meet)) assert.ok(w.pose.lean < 0.15 && w.pose.nod > 0.3 && w.pose.look === 0);
assert.ok(!stage.carrier.carry && stage.ball.visible && Math.hypot(stage.ball.position.x, stage.ball.position.z) < 0.5);
for (const c of [0, 1, 2, 3, 4]) for (const role of ['blue', 'red', 'ref']) assert.ok(parkMeetPose(role, c, false).lean < 0.15);
assert.ok(parkMeetPose('blue', 2.6).lean > 0.7); // (1932: Pasy's captain still bows to Reyman)
stage.update(stage.kick0 + 0.1, 1 / 60);
assert.ok(!stage.ball.visible);
const walkBall = stage.ball;
stage.dispose();
assert.ok(!walkBall.parent && stage.ball === null);
assert.ok(!world.hideMatch && park.group.userData.gateDoors.visible);
const full = grandstand1936(new THREE.Group());
assert.ok(full.children.some(c => c.isInstancedMesh && c.count >= 1900));
assert.ok(!stand.children.some(c => c.isInstancedMesh));
park.dispose();
delete globalThis.document;
delete globalThis.Path2D;

const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: ['red'], onEvent() {} });
engine.startMatch({
  redSquad: red, blueSquad: blues.squad, difficulty: 'normal', halfDurationSec: 60, retro: sc.era,
  captains: { red: red.findIndex(p => p.slug === sc.captain), blue: null },
});
for (let frame = 0; frame < 60 * 40; frame++) engine.update(1 / 60);
assert.equal(engine.players.length, 12);
assert.equal(engine.players.find(p => p.data.slug === sc.hero).slot, 'MID_L');
assert.equal(engine.players.find(p => p.captain && p.team === 'red').data.slug, sc.captain);
assert.ok(engine.players.every(p => Number.isFinite(p.pos.x + p.pos.z)));
console.log('OK · Wisła – Blues Londyn 1936 · XI, 6v6, film, arcade, seating, venue change, 40 s of play');
