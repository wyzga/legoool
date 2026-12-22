// BLIND FUTBOL's commentator (src/game/blindCommentary.js): every line has its file, and who may cut whom off.
import { existsSync } from 'node:fs';
import { BF_PLAYERS } from '../src/game/bfSquad.js';
import { BF_INTRO_MARKS, BlindCommentary, commentFiles } from '../src/game/blindCommentary.js';

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
const file = (name) => `public/assets/audio/${name}.mp3`;

check(existsSync(file('bf/intro')), 'the intro speech is there');
const files = BF_PLAYERS.flatMap((p) => commentFiles(p.slug));
check(BF_PLAYERS.every((p) => commentFiles(p.slug).length >= 6), 'every man of the squad has his lines');
check(files.every((f) => existsSync(file(f))), `all ${files.length} name lines are there`);
const marks = Object.values(BF_INTRO_MARKS);
check(marks.every((m, i) => !i || m > marks[i - 1]), "the speech's parts run in order");

// a fake audio context: the clock is moved by hand, every clip lasts a second
let clock = 0;
const played = [];
const node = () => ({ gain: { value: 1, setTargetAtTime() {} }, connect() {} });
const ctx = {
  get currentTime() {
    return clock;
  },
  createGain: node,
  createBufferSource: () => ({ context: ctx, connect() {}, start() { played.push(this.buffer.name); }, stop() {} }),
};
const audio = {
  buffers: { get: (name) => ({ name, duration: 1 }) },
  _loadLazy() {},
  _synthCtx: () => ctx,
  bus: () => ({}),
};
const voice = new BlindCommentary(audio);
voice.setActive(true);
const players = [
  { id: 'a', team: 'red', data: { slug: 'jung' }, pos: { x: 0, z: 0 } },
  { id: 'b', team: 'blue', isGK: true, data: { slug: 'spytkowski' }, pos: { x: 29, z: 0 } },
  { id: 'c', team: 'red', data: { slug: 'pajor' }, pos: { x: 0, z: 0 } },
];
const have = (who) => {
  for (let i = 0; i < 20; i++) voice.update({ phase: 'playing', players: players.map((p) => ({ ...p, hasBall: p.id === who })) }, 1 / 60);
};
const last = () => played.at(-1) || '';

have('a');
check(played.length === 1 && last().startsWith('bf/n_jung_calm'), 'the man who takes the ball is named');
have('c');
check(played.length === 1, 'a name that finds the voice busy is dropped');
clock = 3;
have('a');
check(played.length === 1, 'the same man is not named again at once');
clock = 10;
have('c');
check(last().startsWith('bf/n_pajor_calm'), 'the next man is named');
voice.handleEvent({ type: 'shot', playerId: 'c' }, players);
check(last() === 'bf/n_pajor_shot', 'his shot cuts in on his name');
voice.handleEvent({ type: 'save', playerId: 'b' }, players);
check(last().startsWith('bf/n_spytkowski_save'), "the keeper's save cuts in on the shot");
voice.handleEvent({ type: 'goal', player: { slug: 'jung' } }, players);
check(last().startsWith('bf/n_jung_goal'), 'the goal comes before everything');
const n = played.length;
voice.handleEvent({ type: 'shot', playerId: 'c' }, players);
check(played.length === n, 'nothing lesser cuts the goal off');
clock = 20;
voice.playIntro();
have('c');
voice.handleEvent({ type: 'shot', playerId: 'c' }, players);
check(last() === 'bf/intro', 'nothing talks over the intro speech');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
