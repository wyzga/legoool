// KOŃCÓWKA NA STYKU (src/game/closingTension.js) and the shot-map collector (src/ui/matchTracker.js) are
// presentation only. This plays the same seeded matches twice on the real MatchEngine — once bare, once with
// both modules fed every frame and every event exactly as main.js feeds them (the vignette / camera / sound /
// haptics stubbed) — and checks that:
//   1. the two runs are identical frame by frame (players, ball, score, clock, phase: same hash),
//   2. neither module draws a single Math.random (the engine's random stream is untouched),
//   3. the effect switches on only in the last 25 s (stoppage time included) with the score level or one
//      apart, and never otherwise; and that it did switch on in these matches (the test means something).
//
//   node scripts/sim_closing_tension.mjs [matches=4] [seed=1] [halfSec=60]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { ClosingTension, isClosingTension, closingSecondsLeft, CLOSING_TENSION } from '../src/game/closingTension.js';
import { MatchTracker } from '../src/ui/matchTracker.js';

const MATCHES = Number(process.argv[2]) || 4;
const SEED = Number(process.argv[3]) || 1;
const HALF = Number(process.argv[4]) || 60;
const DT = 1 / 60;

let s = 0;
let draws = 0;
const seed = (v) => {
  s = v >>> 0;
};
Math.random = () => {
  draws++;
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// FNV-1a over the numbers that make a frame
function hashState(st) {
  let h = 0x811c9dc5;
  const mix = (v) => {
    const n = Math.round((Number(v) || 0) * 1000);
    h = Math.imul(h ^ (n & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 16777619) >>> 0;
  };
  mix(st.clockSec);
  mix(st.score?.red);
  mix(st.score?.blue);
  mix(st.ball?.pos?.x);
  mix(st.ball?.pos?.y);
  mix(st.ball?.pos?.z);
  for (const p of st.players || []) {
    mix(p.pos?.x);
    mix(p.pos?.z);
    mix(p.hasBall ? 1 : 0);
  }
  for (const c of String(st.phase)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function play(matchSeed, withFx) {
  seed(matchSeed);
  const inp = new RemoteInput();
  const tracker = withFx ? new MatchTracker() : null;
  let fxDraws = 0;
  const guarded = (fn) => {
    const before = draws;
    fn();
    fxDraws += draws - before;
  };
  const engine = new MatchEngine({
    inputs: { red: inp },
    humanTeams: ['red'],
    onEvent: (e) => {
      if (tracker) guarded(() => tracker.handleEvent(e));
    },
  });
  const beats = { n: 0 };
  const camera = { zoom: 0, setTensionZoom: (k) => (camera.zoom = k) };
  const hud = { level: 0, setTension: (l) => (hud.level = l), pulseTension: () => {} };
  const tension = withFx
    ? new ClosingTension({ audio: { playHeartbeat: () => beats.n++ }, hud, getCamera: () => camera, onBeat: () => {} })
    : null;
  if (tension) tension.setEnabled = tension.setEnabled.bind(tension);
  engine.startMatch({ halfDurationSec: HALF, difficulty: 'normal' });
  // both sides played by the AI (an idle "human" would lose every match by four and never reach a close finish)
  engine.humanTeams = [];
  const hashes = [];
  const stats = { activeFrames: 0, wrongOn: 0, missedOn: 0, maxZoom: 0, beats: 0 };
  for (let f = 0; f < 60 * (HALF * 2 + 240) && engine.phase !== 'fulltime'; f++) {
    inp.applyPacket({ mx: 0, mz: 0, hold: 0, edge: 0 });
    engine.update(DT);
    const st = engine.getState();
    if (tension) {
      guarded(() => tracker.update(st, DT));
      guarded(() => tension.update(st, DT, { hold: false }));
      const should = isClosingTension(st);
      if (tension.active) stats.activeFrames++;
      if (tension.active && !should) stats.wrongOn++;
      if (!tension.active && should) stats.missedOn++;
      // the rule itself: last WINDOW_SEC (stoppage included), level or one apart, live play
      if (tension.active) {
        const left = closingSecondsLeft(st);
        const diff = Math.abs((st.score?.red ?? 0) - (st.score?.blue ?? 0));
        if (!(left <= CLOSING_TENSION.WINDOW_SEC && diff <= CLOSING_TENSION.MAX_DIFF)) stats.wrongOn++;
      }
      stats.maxZoom = Math.max(stats.maxZoom, camera.zoom);
    }
    hashes.push(hashState(st));
  }
  stats.beats = beats.n;
  const analysis = tracker ? tracker.getAnalysis(null) : null;
  return { hashes, score: { ...engine.score }, stats, fxDraws, shots: analysis?.shots.length ?? 0, streak: analysis?.streak ?? null };
}

let failures = 0;
let anyActive = false;
for (let m = 0; m < MATCHES; m++) {
  const matchSeed = (SEED * 1000003 + m * 7919) >>> 0;
  const a = play(matchSeed, false);
  const b = play(matchSeed, true);
  let firstDiff = -1;
  const n = Math.max(a.hashes.length, b.hashes.length);
  for (let i = 0; i < n; i++) {
    if (a.hashes[i] !== b.hashes[i]) {
      firstDiff = i;
      break;
    }
  }
  const ok = firstDiff < 0 && b.fxDraws === 0 && b.stats.wrongOn === 0 && b.stats.missedOn === 0;
  if (!ok) failures++;
  if (b.stats.activeFrames > 0) anyActive = true;
  console.log(
    `match ${m + 1}: ${a.score.red}-${a.score.blue}  frames ${a.hashes.length}/${b.hashes.length}  ` +
      `${firstDiff < 0 ? 'identical' : `DIFFERS from frame ${firstDiff}`}  fx random draws ${b.fxDraws}  ` +
      `tension on ${(b.stats.activeFrames / 60).toFixed(1)} s (wrong ${b.stats.wrongOn}, missed ${b.stats.missedOn})  ` +
      `max zoom ${(b.stats.maxZoom * 100).toFixed(1)}%  heartbeats ${b.stats.beats}  tracked shots ${b.shots}  ` +
      `KP streak ${b.streak?.red}/${b.streak?.blue}  ${ok ? 'OK' : 'FAIL'}`
  );
}
if (!anyActive) {
  failures++;
  console.log('FAIL: the close finish never switched on in these matches (nothing was tested)');
}
console.log(failures ? `\n${failures} FAILURES` : '\nclosing tension + tracker: presentation only (identical matches, no random draws)');
process.exit(failures ? 1 : 0);
