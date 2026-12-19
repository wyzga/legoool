// node scripts/test_awans26.mjs
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { getComebackScenario, comebackTab, comebackRedSquad, isMatchOnly, wholeMatchOpen } from '../src/game/comebackMode.js';
import { CLUBS, getClub } from '../src/fortress/clubs.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { ComebackVictoryFilm } from '../src/ui/comebackVictoryFilm.js';
import { AWANS_FILM_SEC, AWANS_FILM_SOUND, awansCamera, route } from '../src/scene/awansFilm2026.js';

const match = getComebackScenario('awans26');
assert.equal(comebackTab(match), 'history');
assert.ok(isMatchOnly(match) && wholeMatchOpen(match, {}) && !match.era);
assert.equal(match.date, '2026-05-08');
assert.deepEqual(match.result, { red: 2, blue: 0 });
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const redSquad = comebackRedSquad(roster, match);
assert.deepEqual(redSquad.map((p) => p.slug), ['letkiewicz', 'giger', 'lelieveld', 'duda', 'bozic', 'duarte']);
const club = getClub(match.clubId);
assert.equal(club.name, 'Bolesław Głogów');
assert.ok(!CLUBS.includes(club));
assert.equal(club.squad.length, 6);
assert.ok(club.squad[0].isGK && redSquad[0].isGK);

// The scene is the game's own: only the recording is a file (no video in the assets, the offline pack stays small).
assert.ok(match.victoryFilm && !/\.mp4$/.test(match.victoryFilm));
const sound = statSync(new URL(`../public/assets/audio/${AWANS_FILM_SOUND}.mp3`, import.meta.url)).size;
assert.ok(sound > 400e3 && sound < 1.5e6, `the recording: ${sound} bytes`);

// The camera stays on the pitch side of the Młyn's net, every pose finite; the runners end on the goal's side.
for (let t = 0; t <= AWANS_FILM_SEC; t += 0.25) {
  const c = awansCamera(t);
  for (const v of [c.x, c.y, c.z, c.tx, c.ty, c.tz, c.fov, c.roll]) assert.ok(Number.isFinite(v), `camera at ${t}`);
  assert.ok(c.x < 34.6 && c.y > 1 && c.y < 3 && Math.abs(c.z) < 20, `camera in the stadium at ${t}`);
}
for (let i = 0; i < 36; i++) {
  const end = route(i, 30);
  assert.ok(end.x > 24 && end.x < 30 && end.speed === 0, `runner ${i} at the Młyn`);
  assert.ok(route(i, 0).x < end.x, `runner ${i} runs towards the Młyn`);
}

// The engine's full-time event and handshakes, with a stand-in stage, audio and DOM.
const stages = [];
const fakeStage = () => {
  const st = { ready: false, on: false, disposed: false, times: [] };
  st.build = async () => {
    st.ready = true;
    return true;
  };
  st.setOn = (on) => (st.on = on);
  st.update = (t) => st.times.push(t);
  st.dispose = () => {
    st.disposed = true;
    st.on = false;
  };
  stages.push(st);
  return st;
};
let started = 0;
const audio = {
  ctx: {
    state: 'running',
    currentTime: 0,
    createBufferSource: () => ({
      connect() {},
      disconnect() {},
      start() {
        started++;
      },
      stop() {},
    }),
  },
  bus: () => ({}),
  _loadLazy: async (name) => (name === AWANS_FILM_SOUND ? { duration: AWANS_FILM_SEC } : null),
  stopAmbient() {},
  startAmbient() {},
};
const film = new ComebackVictoryFilm(audio, fakeStage);
const world = {};
const engine = new MatchEngine({
  inputs: { red: new RemoteInput(), blue: new RemoteInput() },
  humanTeams: [],
  onEvent: (e) => {
    if (e.type === 'fulltime') film.prepare(match, e.score, world);
  },
});
const el = () => ({ setAttribute() {}, append() {}, showModal() {}, close() {}, remove() {} });
globalThis.document = { body: { append() {}, classList: { add() {}, remove() {} } }, createElement: el };
const settle = () => new Promise((r) => setTimeout(r, 0));

film.prepare(getComebackScenario('lazio03'), { red: 1, blue: 0 }, world);
assert.equal(stages.length, 0, 'no scene for another match');
for (const [red, blue] of [
  [0, 0],
  [1, 2],
  [1, 0],
  [2, 0],
  [3, 1],
]) {
  const built = stages.length;
  engine.startMatch({ redSquad, blueSquad: club.squad });
  assert.deepEqual(engine.score, { red: 0, blue: 0 });
  engine.half = 2;
  engine.score = { red, blue };
  engine._endHalf();
  await settle();
  const won = red > blue;
  assert.equal(stages.length - built, won ? 1 : 0, 'a scene only after a win');
  assert.equal(film.update(engine.getState(), 0.016), false, 'the handshakes first');
  engine.skipFullTimeCeremony();
  engine.update(1 / 60);
  assert.equal(film.update(engine.getState(), 0.016), won);
  if (!won) continue;
  const st = stages.at(-1);
  assert.ok(film.active && st.on, 'the scene takes over the picture');
  audio.ctx.currentTime += 10;
  film.update(engine.getState(), 0.016);
  assert.ok(Math.abs(st.times.at(-1) - 10) < 1e-9, 'the recording drives the film');
  if (red === 1) film.finish();
  else if (red === 2) {
    audio.ctx.currentTime += AWANS_FILM_SEC;
    film.update(engine.getState(), 0.016);
  } else {
    // a muted / failed recording: the frame clock runs it to the end
    film.finish();
    film.prepare(match, { red, blue }, world);
    film.buffer = null;
    await settle();
    film.buffer = null;
    let frames = 0;
    while (film.update(engine.getState(), 0.1)) frames++;
    assert.ok(frames >= AWANS_FILM_SEC * 10 - 1 && frames <= AWANS_FILM_SEC * 10 + 1, `frame clock: ${frames}`);
  }
  assert.ok(!film.active && stages.at(-1).disposed && !stages.at(-1).on, 'the scene is gone');
  assert.equal(film.update(engine.getState(), 0.016), false, 'then the summary');
}
assert.equal(started, 3, 'the recording started once per film with sound');

// A scene that never finishes building gives the summary back.
const stuck = new ComebackVictoryFilm(audio, () => ({ ready: false, build: () => new Promise(() => {}), dispose() {} }));
stuck.prepare(match, { red: 1, blue: 0 }, world);
const ft = { phase: 'fulltime', whistleWindDown: 0 };
let held = 0;
while (stuck.update(ft, 0.1)) held++;
assert.ok(held >= 79 && held <= 81 && !stuck.stage, `waited ${held} frames`);
console.log('OK · Głogów 2026 · squads, full time, wins only, the scene, skip, end, no sound, a stuck build');
