// The two takes of "GOOOL DLA WISŁY KRAKÓW" (announcer.js): node scripts/test_announcer.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(url);
  return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer };
};
const { GoalAnnouncer, GOAL_CALLS } = await import('../src/game/announcer.js');
assert.equal(GOAL_CALLS.length, 2);
for (const url of GOAL_CALLS) assert.ok(existsSync(new URL(url.slice(1), root)), `${url} is there`);

const node = () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} });
const context = () => {
  const ctx = {
    currentTime: 0, state: 'running', played: [],
    createGain: node,
    createBufferSource: () => ({ connect() {}, stop() {}, start() { ctx.played.push(this.buffer.name); } }),
    decodeAudioData: async (raw) => ({ name: new TextDecoder().decode(raw), duration: 9 }),
  };
  return ctx;
};
const engine = { paused: false, phase: 'playing', scorers: [] };
const settle = () => new Promise((r) => setTimeout(r, 5));
const goal = async (a) => {
  assert.equal(a.announceGoal({ team: 'red' }), true);
  await settle();
  a.job.remaining = 0;
  a._tick();
  assert.equal(a.job.state, 'playing');
};

const audio = { ctx: context(), masterGain: {} };
const a = new GoalAnnouncer({ audio, engine });
for (let i = 0; i < 6; i++) await goal(a);
const { played } = audio.ctx;
assert.equal(played.length, 6);
for (let i = 1; i < 6; i++) assert.notEqual(played[i], played[i - 1], 'in turn');
assert.deepEqual([...new Set(played)].sort(), [...GOAL_CALLS].sort(), 'both takes heard');
assert.equal(asked.length, 2, 'each take is fetched once');

// paused in the middle: the same take goes on
engine.paused = true;
a._tick();
assert.equal(a.job.state, 'paused');
engine.paused = false;
a._tick();
assert.equal(played.at(-1), played.at(-2));

// a new AudioContext: decoded again
audio.ctx = context();
await goal(a);
assert.equal(audio.ctx.played.length, 1);
a.dispose();

// a new visit: either take may be the first one
const starts = new Set();
for (let i = 0; i < 40; i++) starts.add(new GoalAnnouncer({ audio, engine }).next);
assert.equal(starts.size, 2, 'either take may come first');
console.log('Announcer checks passed');
process.exit(0);
