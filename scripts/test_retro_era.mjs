// MECZE Z KRONIKI, the look and sound of the day (game/retroEra.js): the 1979 (body.crt-on) and 1932 (body.film-on)
// matches' HUD (ui/retroHud.css), replay cuts and the 1932 replay's hand-cranked frame rate (game/replay.js), no
// coach / no added-time board, the physio with a bucket and a sponge, the 1932 referee without cards, the
// celebrations of the day, and the sound through the period filter (game/audio.js setEra: the band, mono in 1932,
// the hum, the wooden post, the heavy leather ball, the applause). Cosmetic only: nothing in the match changes.
//   node scripts/test_retro_era.mjs
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// the client modules import their CSS and read import.meta.env (vite): an empty module / a stand-in here
register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function load(url, ctx, next) {
  if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  const r = await next(url, ctx);
  if (url.includes('/src/') && r.source && r.format === 'module') {
    const code = String(r.source);
    if (code.includes('import.meta.env')) return { ...r, source: 'import.meta.env ??= { BASE_URL: "/", DEV: false, PROD: true }; ' + code };
  }
  return r;
}`)
);

let seed = 7;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let fails = 0;
let passes = 0;
const ok = (cond, msg) => {
  if (cond) passes++;
  else fails++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
};
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

const E = await import('../src/game/retroEra.js');

// ---- the era of a venue / a world / the picture
{
  ok(E.eraOfVenue('reymonta1979') === 1979 && E.eraOfVenue('park1932') === 1932, 'the old Reymonta is 1979, the park 1932');
  ok(E.eraOfVenue('stadium') === null && E.eraOfVenue('training') === null && E.eraOfVenue(undefined) === null, "today's stadium and the training ground: no era");
  ok(E.eraOfWorld({ stadium: { venue: 'park1932' } }) === 1932 && E.eraOfWorld(null) === null, 'a world: its stadium venue');
  const body = (cls) => ({ body: { classList: { contains: (c) => cls.includes(c) } } });
  ok(E.currentEra(body(['crt-on'])) === 1979 && E.currentEra(body(['film-on'])) === 1932 && E.currentEra(body([])) === null, 'the picture: crt-on 1979, film-on 1932');
  ok(E.currentEra(null) === null, 'no DOM: no era');
  ok(E.normEra('1932') === 1932 && E.normEra(2026) === null, 'only 1979 and 1932 are eras');
}

// ---- the replay's cuts
{
  const R = E.RETRO_REPLAY;
  ok(E.replayWipeSec(null, 'in', 0.56) === 0.56 && E.replayWipeSec(null, 'out', 0.56) === 0.56, "today: the brick wipe's own length");
  ok(E.replayWipeSec(1932, 'in', 0.56) === R.FILM_CARD_SEC && E.replayWipeSec(1932, 'out', 0.56) === R.FILM_IRIS_SEC, '1932: the title card in, the iris out');
  ok(E.replayWipeSec(1979, 'in', 0.56) === R.VCR_SEC && E.replayWipeSec(1979, 'out', 0.56) === R.VCR_SEC, '1979: the VCR jump both ways');
  const [a, b] = R.FILM_CARD_FULL;
  const fullSec = (b - a) * R.FILM_CARD_SEC;
  ok(fullSec >= 0.65 && fullSec <= 0.8, `the title card fully on for ~0.7 s (${fullSec.toFixed(2)} s)`);
  ok(E.filmCardOpacity(0.5) === 1 && E.filmCardOpacity(0) === 0 && E.filmCardOpacity(1) === 0, 'the card: full at the cut, gone at the ends');
  ok(E.filmCardOpacity(a / 2) > 0 && E.filmCardOpacity(a / 2) < 1, 'it fades in');
  ok(E.irisRadius(0.5) === 0 && E.irisRadius(0.02) > 0.9 && E.irisRadius(1) === 1, 'the iris: shut at the cut, wide open at the ends');
  ok(E.irisRadius(0.3) > E.irisRadius(0.4), 'it closes toward the cut');
  ok(E.vcrNoise(0.5) === 1 && E.vcrNoise(0) === 0 && E.vcrNoise(0.2) > 0 && E.vcrNoise(0.2) < 1, 'the static: all of it at the cut (the scene changes under it)');
  ok(E.replayFilmFps(1932) >= 16 && E.replayFilmFps(1932) <= 18 && E.replayFilmFps(1979) === 0 && E.replayFilmFps(null) === 0, '1932 only: 16-18 frames a second');
}

// ---- the title card's words
{
  const reyman = { firstName: 'Henryk', surname: 'REYMAN', display: 'H. Reyman' };
  ok(E.captionName(reyman) === 'H. REYMAN', 'the scorer as the caption had him: H. REYMAN');
  ok(E.captionName({ display: 'Kazimierz Kmiecik' }) === 'K. KMIECIK', 'from a full display name');
  ok(E.captionName({ display: 'Kmiecik' }) === 'KMIECIK' && E.captionName(null) === '', 'a surname alone / nobody');
  const w = E.filmCardText({ team: 'red', player: reyman });
  ok(w.title === 'BRAMKA DLA WISŁY!' && w.name === 'H. REYMAN', "Wisła's goal: BRAMKA DLA WISŁY! · H. REYMAN");
  ok(E.filmCardText({ team: 'blue', player: { display: 'J. Kowal' } }).title === 'BRAMKA DLA GOŚCI!', "the visitors': BRAMKA DLA GOŚCI!");
  const og = E.filmCardText({ team: 'red', player: reyman, isOwnGoal: true });
  ok(og.title === 'BRAMKA SAMOBÓJCZA!' && og.name === '', 'an own goal: no name on the card');
  ok(E.filmCardText(null).title === 'POWTÓRKA', 'no goal known: a plain title');
}

// ---- the touchline and the officials
{
  ok(E.showsCoach(null) && !E.showsCoach(1979) && !E.showsCoach(1932), 'a coach in the technical area: today only');
  ok(E.showsStoppageBoard(null) && !E.showsStoppageBoard(1979) && !E.showsStoppageBoard(1932), 'the lit board: today only');
  ok(E.showsCards(null) && E.showsCards(1979) && !E.showsCards(1932), 'cards: today and 1979 (since 1970), not 1932');
  ok(E.medicStyle(null) === 'spray' && E.medicStyle(1979) === 'sponge' && E.medicStyle(1932) === 'sponge', 'the physio: the spray today, the sponge then');
  ok(E.refereeKitOf(1932) === 'jacket1932' && E.refereeKitOf(1979) === null && E.refereeKitOf(null) === null, "1932's referee in a jacket");
  ok(E.bookingWords(null, 'yellow') === null && E.bookingWords(1979, 'red') === null, 'the cards keep their names where they exist');
  ok(E.bookingWords(1932, 'yellow') === 'Upomnienie' && E.bookingWords(1932, 'red') === 'Wykluczenie z gry', '1932: a caution, a sending-off');
  ok(E.bookingWords(1932, 'red', true) === 'Drugie upomnienie — wykluczenie', '1932: a second caution');
}

// ---- the sound profile
{
  const a79 = E.retroAudio(1979);
  const a32 = E.retroAudio(1932);
  ok(a79 && a79.lowCut === 180 && a79.highCut === 4500 && !a79.mono, '1979: 180 Hz - 4.5 kHz (a TV set), stereo as it is');
  ok(a32 && a32.lowCut === 350 && a32.highCut === 2800 && a32.mono, '1932: 350 Hz - 2.8 kHz, mono (the optical track)');
  ok(a32.crowd < 1 && a79.crowd === 1, '1932: a smaller crowd');
  ok(E.retroAudio(null) === null, 'today: untouched');
  ok(E.filmApplause('goal') === 1 && E.filmApplause('save') > 0 && E.filmApplause('post') > 0 && E.filmApplause('pass') === null, 'applause after a goal, a save, the woodwork');
}

// ---- the celebrations of the day
{
  const ids = E.RETRO_CELEBRATIONS.map((c) => c.id);
  ok(ids.length === 3 && ids.join() === 'armUp,leap,bow', 'three of the day: an arm up, a leap, a bow');
  ok(E.RETRO_CELEBRATIONS.map((c) => c.key).join() === 'S,D,A' && E.RETRO_CELEBRATIONS.map((c) => c.pad).join() === 'a,x,b', "today's keys and buttons");
  const cel = src('scene/celebrations.js');
  for (const id of ids) ok(cel.includes(`  ${id}(ctl, a, tau, dt`), `celebrations.js has the script '${id}'`);
  ok(/celebrationOptions\(scorerState\.data, eraOfWorld\(world\)\)/.test(cel), 'the scorer gets the era\'s options (the venue)');
  ok(/if \(normEra\(era\)\) return RETRO_CELEBRATIONS/.test(cel), 'no knee slide / plane / crest kiss / "Własna" in an era');
  const tc = src('game/touchControls.js');
  ok(/'seq-pick-retro': \{ shoot: t\('Skok'\), pass: t\('Ręka'\), through: '', lob: t\('Ukłon'\)/.test(tc), "the touch buttons name the day's three (pass = arm up, shoot = leap, lob = bow)");
  ok(/if \(seq === 'pick' && currentEra\(\)\) seq = 'pick-retro';/.test(tc), '...in an era only');
}

// ---- the replay: the era's cuts and the hand-cranked frame rate (GoalReplay.view on a stand-in)
{
  // three's imports in replay.js are fine in node; the HUD needs the DOM, so a stand-in replay object
  const { GoalReplay } = await import('../src/game/replay.js');
  const make = (fps) => {
    const r = Object.create(GoalReplay.prototype);
    const camDts = [];
    Object.assign(r, {
      phase: 'play',
      head: 0,
      rec: { sample: (h) => ({ head: h, score: { red: 0, blue: 0 } }) },
      engine: { score: { red: 1, blue: 0 }, clockSec: 10, half: 1, paused: false },
      studio: null,
      _snapVisuals: false,
      hy: null,
      fk: null,
      filmFps: fps,
      _filmAcc: 0,
      _filmSnap: null,
      filmHold: false,
      filmStepDt: 0,
      timeScale: 1,
      camDts,
      _updateCamera(dt) {
        camDts.push(dt);
      },
      _updateRadar() {},
    });
    return r;
  };
  const r = make(16);
  const frames = [];
  for (let i = 0; i < 60; i++) {
    r.head = i / 60;
    const snap = r.view(1 / 60);
    frames.push({ snap, hold: r.filmHold, step: r.filmStepDt });
  }
  const steps = frames.filter((f) => !f.hold).length;
  ok(steps >= 15 && steps <= 17, `1932: a second of replay at 60 Hz shows ${steps} frames (16 fps)`);
  ok(frames.filter((f) => f.hold).every((f, i, arr) => f.snap && f.step === 0), 'held frames: the same picture, no time passes for the scene');
  const held = frames.find((f, i) => f.hold && i > 0);
  const before = frames[frames.indexOf(held) - 1];
  ok(held && before && held.snap === before.snap, 'a held frame is the last frame itself');
  const stepDts = frames.filter((f, i) => !f.hold && i > 0).map((f) => f.step);
  ok(stepDts.every((d) => d > 0.05 && d < 0.08), `each new frame moves the scene on by the time since the last (${stepDts[1]?.toFixed(3)} s)`);
  ok(r.camDts.length === steps, 'the camera moves only with a new frame (the whole picture held)');
  const smooth = make(0);
  let holds = 0;
  for (let i = 0; i < 30; i++) {
    smooth.head = i / 60;
    smooth.view(1 / 60);
    if (smooth.filmHold) holds++;
  }
  ok(holds === 0 && smooth.camDts.every((d) => near(d, 1 / 60)), 'today / 1979: every frame (no stepping)');
  const hy = make(16);
  hy.hy = {};
  hy.rec.hyperAt = () => {};
  hy._updateHyperView = () => {};
  let hyHolds = 0;
  for (let i = 0; i < 20; i++) {
    hy.view(1 / 60);
    if (hy.filmHold) hyHolds++;
  }
  ok(hyHolds === 0, 'the hiper replays keep every frame (their own poses)');
  // _enter: the cut's length by era
  const e = Object.create(GoalReplay.prototype);
  e.hud = {};
  e.era = 1932;
  e._enter('in');
  ok(e._wipeSec === E.RETRO_REPLAY.FILM_CARD_SEC && e.hud.wipeKind === 'in', "1932's way in: the title card's length");
  e._enter('out');
  ok(e._wipeSec === E.RETRO_REPLAY.FILM_IRIS_SEC && e.hud.wipeKind === 'out', 'the way out: the iris');
  e._enter('reveal', 0.1);
  ok(e._wipeSec === E.RETRO_REPLAY.FILM_IRIS_SEC, 'the reveal keeps its cut');
  e.era = null;
  e._enter('in');
  ok(e._wipeSec === 0.56, "today: the brick wipe's 0.56 s");
  const rs = src('game/replay.js');
  ok(/who = lg \? \{ team: lg\.team, player: lg\.player/.test(rs), 'the goal remembers its scorer for the card (and its tape)');
  ok(/this\._begin\(tape\.goal\)/.test(rs), 'a tape at full time gets its own card');
  const main = src('main.js');
  ok(/const filmHold = Boolean\(replayView && replay\.filmHold\);\s*world\.frozen = paused \|\| filmHold;/.test(main), 'main.js holds the scene still between the frames');
  ok(/filmStep \? replay\.filmStepDt : dt/.test(main), '...and moves it on by the step');
}

// ---- the HUD and the replay's look (CSS)
{
  const css = src('ui/retroHud.css');
  ok(src('ui/matchHud.js').includes("import './retroHud.css';"), 'the HUD loads its retro look');
  ok(/body\.crt-on \.sb-crest \{\s*display: none;/.test(css) && /body\.crt-on \.gb-portrait/.test(css), '1979: no crests, no photos on the caption');
  ok(/--crt-font: 'Consolas'/.test(css) && /--crt-amber/.test(css), '1979: blocky white / amber caption letters');
  ok(!/body\.crt-on[^{]*\{[^}]*gradient/.test(css), '1979: no gradients');
  ok(/body\.film-on \.scorebug \{[^}]*border: 3px double/.test(css), '1932: the newsreel card in a double frame');
  ok(/--film-font: Georgia/.test(css), '1932: a classic serif');
  ok(/body\.film-on \.spk-card-shape/.test(css), "1932: the booking pop shows the referee's notebook");
  const rc = src('ui/replay.css');
  ok(/\.replay-wipe\[data-era\] \.rw-band \{\s*display: none;/.test(rc), 'retro: no brick bands');
  ok(/\.rw-film-frame \{[^}]*border: 3px double/.test(rc), "1932: the title card's ornamental frame");
  ok(/\.rw-iris \{[^}]*radial-gradient/.test(rc), '1932: the iris');
  ok(/this\.filmRuleEl\.hidden = !name;/.test(src('game/replay.js')) && /\.rw-film-rule\[hidden\]/.test(rc), 'an own goal: the title alone (no rule, no name)');
  ok(/body\.crt-on\.vcr-jump #canvas-container canvas/.test(rc), '1979: the picture jumps with the tape');
  const hud = src('ui/matchHud.js');
  ok(/era === 1932 \? t\('Bramka!'\) : era === 1979 \? t\('GOL!'\)/.test(hud), "the banner's word: Bramka! / GOL!");
}

// ---- the scene: a stand-in factory (as test_pitch_medic.mjs)
function fakeVisual(id) {
  const root = new THREE.Group();
  const nodes = {};
  for (const k of ['head', 'torso', 'legL', 'legR', 'armL', 'armR', 'handL', 'handR']) {
    nodes[k] = new THREE.Group();
    nodes[k].name = k;
    root.add(nodes[k]);
  }
  const torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.3), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
  torsoMesh.name = 'TorsoMesh';
  torsoMesh.position.y = 0.25;
  nodes.torso.add(torsoMesh);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshStandardMaterial());
  hand.name = 'Hand';
  nodes.handR.add(hand);
  return {
    id,
    root,
    nodes,
    modelAlign: root,
    ownedMaterials: [],
    controlRingGroup: { visible: true },
    passRingMesh: { visible: true },
    teamRingMesh: { visible: true },
    nametagSprite: { visible: true },
    curYaw: 0,
    holdFall: () => true,
    triggerExpression() {},
    sync() {},
    dispose() {},
  };
}
const factory = { ready: true, createPlayerVisual: ({ id }) => fakeVisual(id) };
const fakeWorld = (venue) => ({
  stadium: { venue },
  playerFactory: factory,
  playersGroup: new THREE.Group(),
  matchGroup: new THREE.Group(),
  spawnMatchTeams() {},
  syncState() {},
  handleBrickFxEvent() {},
  setDraftMode() {},
  dispose() {},
});
const roster = [
  { slug: 'a', pos: 'Obrońcy' },
  { slug: 'b', pos: 'Pomocnicy' },
  { slug: 'c', pos: 'Napastnicy' },
  { slug: 'd', pos: 'Napastnicy' },
];

// ---- the coach: today yes, 1979 / 1932 nobody on the touchline
{
  const { attachCoach } = await import('../src/scene/coach.js');
  const today = fakeWorld('stadium');
  attachCoach({ world: today, roster });
  today.spawnMatchTeams([], []);
  ok(Boolean(today.coaches?.red), "today: Wisła's coach in the technical area");
  for (const venue of ['reymonta1979', 'park1932']) {
    const w = fakeWorld(venue);
    attachCoach({ world: w, roster });
    w.spawnMatchTeams([], []);
    ok(!w.coaches?.red && !w.coaches?.blue, `${venue}: no coach on the touchline`);
  }
  ok(/!showsStoppageBoard\(eraOfWorld\(this\)\)\) board\.update\(null, 0\)/.test(src('scene/stoppageBoard.js')), 'the added-time board stays down in an era');
}

// ---- the physio: the sponge and the bucket
{
  const { PitchMedic, attachPitchMedic } = await import('../src/scene/pitchMedic.js');
  const spray = new PitchMedic(factory, { display: 'x' });
  ok(spray.style === 'spray' && spray.bag.name === 'MedicBag' && spray.can.name === 'MedicFreezeCan', "today's physio: the bag and the freeze can");
  const sponge = new PitchMedic(factory, { display: 'x' }, { style: 'sponge' });
  ok(sponge.style === 'sponge' && sponge.bag.name === 'MedicBucket' && sponge.can.name === 'MedicSponge', "the day's: a tin bucket and a sponge");
  ok(sponge.bag.parent === sponge.visual.nodes.handL && sponge.can.parent === sponge.visual.nodes.handR, 'the bucket in the left mitten, the sponge in the right');
  const coatHex = sponge.visual.ownedMaterials[0]?.color?.getHex();
  ok(coatHex === 0xf1eee6, `a white coat (#${coatHex?.toString(16)})`);
  // the drops fall: one fleck of water against one of mist, a second on
  const fall = (m) => {
    m._flN = 0;
    m._spawnMist(0, 1, 0, 1, 1, 0);
    const f = m._fl[0];
    f.vy = 0;
    f.vx = 0;
    for (let i = 0; i < 30; i++) m._stepMist(1 / 60);
    return 1 - m._fl[0].y;
  };
  const dropW = fall(sponge);
  const dropM = fall(spray);
  ok(dropW > dropM * 3, `water drops fall (${dropW.toFixed(2)} m in 0.5 s), the spray's puff floats (${dropM.toFixed(2)} m)`);
  const w = fakeWorld('park1932');
  const api = attachPitchMedic({ world: w, roster });
  w.spawnMatchTeams([], []);
  ok(!api.medic && api.summon({ victimId: 'x', x: 0, z: 0 }) === false, 'the 1932 park: no physio runs on');
  for (const venue of ['park1936', 'reymonta1979']) {
    const wv = fakeWorld(venue);
    const av = attachPitchMedic({ world: wv, roster });
    wv.spawnMatchTeams([], []);
    if (venue === 'park1936') ok(!av.medic, 'the 1936 park: no physio either');
    else ok(!av.medic || av.medic.style === 'sponge', '1979: the sponge (when the device shows him at all)');
  }
  ok(E.showsMedic(null) && E.showsMedic(1979) && !E.showsMedic(1932), 'the physio: today and 1979, not 1932');
}

// ---- the 1932 referee: the jacket and collar, no cards (the finger, the notebook, the arm to the touchline)
{
  const { RefereeVisual } = await import('../src/scene/refereeVisual.js');
  const today = new RefereeVisual(factory, { refereeKit: 'black' });
  ok(!today.notebook && !today.noCards, 'today: cards, no notebook');
  const ref = new RefereeVisual(factory, { refereeKit: 'black' }, { era: 1932 });
  ok(ref.noCards && Boolean(ref.notebook), '1932: no cards, a black notebook');
  let collar = null;
  ref.visual.nodes.torso.traverse((c) => {
    if (c.name === 'RefereeCollar1932') collar = c;
  });
  ok(Boolean(collar) && collar.material.color.getHex() === 0xf3f1ea, 'a white collar at the top of the jacket');
  const jacket = ref.visual.ownedMaterials[0]?.color?.getHex();
  ok(jacket === 0x1b1b20, `the black wool jacket (#${jacket?.toString(16)})`);
  const pose = (r, t, card) => {
    r._gesturePose({ g: 'card', gT: t, gDur: 2.0, card, tp: 1 });
    return { ...r.gesture.pose, card: r.card.visible, book: r.notebook?.visible };
  };
  const wag = pose(ref, 0.4, 'yellow');
  ok(!wag.card && !wag.book && wag.armR < -1.8 && wag.elbR > 0.4, 'first the finger wagged at him (no card)');
  const note = pose(ref, 1.2, 'yellow');
  ok(!note.card && note.book && note.elbL > 1.2, 'then the name in the notebook (a caution)');
  const off = pose(ref, 1.2, 'red');
  ok(!off.card && !off.book && off.sprR < -1, 'a sending-off: the arm out to the touchline');
  const lit = pose(today, 1.0, 'yellow');
  ok(lit.card, 'today: the card held up');
  ref._gesturePose({ g: 'whistle', gT: 0.2, gDur: 0.6, tp: 2 });
  ok(!ref.notebook.visible, 'the notebook away for the other signals');
  ok(src('scene/refereeVisual.js').includes("{ era: eraOfWorld(this) }"), 'the referee spawned with the venue\'s era');
}

// ---- the sound (MatchAudio on a stand-in Web Audio context)
{
  class Param {
    constructor(v = 0) {
      this.value = v;
    }
    setTargetAtTime(v) {
      this.value = v;
    }
    setValueAtTime(v) {
      this.value = v;
    }
    linearRampToValueAtTime(v) {
      this.value = v;
    }
    exponentialRampToValueAtTime(v) {
      this.value = v;
    }
    cancelScheduledValues() {}
  }
  class Node {
    constructor(kind) {
      this.kind = kind;
      this.out = [];
      this.channelCount = 2;
      this.channelCountMode = 'max';
    }
    connect(n) {
      this.out.push(n);
      return n;
    }
    disconnect() {}
  }
  const made = [];
  class FakeCtx {
    constructor() {
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.state = 'running';
      this.destination = new Node('dest');
    }
    _n(kind, extra = {}) {
      const n = Object.assign(new Node(kind), extra);
      made.push(n);
      return n;
    }
    createGain() {
      return this._n('gain', { gain: new Param(1) });
    }
    createBiquadFilter() {
      return this._n('biquad', { type: 'lowpass', frequency: new Param(350), Q: new Param(1) });
    }
    createWaveShaper() {
      return this._n('shaper', { curve: null });
    }
    createOscillator() {
      return this._n('osc', { frequency: new Param(440), type: 'sine', start() {}, stop() {} });
    }
    createBufferSource() {
      return this._n('src', { playbackRate: new Param(1), start() {}, stop() {} });
    }
    createBuffer(ch, len, rate) {
      return { duration: len / rate, getChannelData: () => new Float32Array(len) };
    }
    addEventListener() {}
    resume() {
      return Promise.resolve();
    }
  }
  globalThis.window = { AudioContext: FakeCtx, localStorage: null, addEventListener() {}, removeEventListener() {} };
  const { MatchAudio, eraSaturationCurve } = await import('../src/game/audio.js');
  const curve = eraSaturationCurve(1025);
  ok(near(curve[512], 0) && near((curve[513] - curve[511]) / (4 / 1024), 1, 0.01), 'the saturation: unity at low levels');
  ok(curve[1024] < 0.65 && curve[1024] > 0.5 && near(curve[0], -curve[1024]), 'the peaks rounded off (symmetric)');
  const a = new MatchAudio('/audio');
  a._ensureContext();
  const ch = a._eraChain;
  ok(ch?.crowd && ch?.sfx && !ch.voice, 'the period filter on the crowd and the pitch (not the voices)');
  ok(a.buses.crowd.out[0] === ch.crowd.hp && ch.crowd.shaper.out[0] === a.masterGain, 'bus -> filter -> master');
  ok(a.buses.voice.out[0] === a.masterGain, 'the voices straight to the master');
  ok(ch.sfx.hp.frequency.value === 10 && ch.sfx.lp.frequency.value === 22000 && ch.sfx.shaper.curve === null && !a._hum, 'today: wide open, linear, no hum');
  a.setEra(1979);
  ok(ch.sfx.hp.frequency.value === 180 && ch.sfx.lp.frequency.value === 4500 && ch.crowd.lp.frequency.value === 4500, '1979: 180 Hz - 4.5 kHz');
  ok(ch.sfx.shaper.curve instanceof Float32Array && ch.sfx.hp.channelCount === 2, '1979: warm, stereo');
  ok(Boolean(a._hum) && a._hum.oscs[0].frequency.value === 50 && a._hum.gain.gain.value > 0, '1979: the 50 Hz hum');
  a.setEra(1932);
  ok(ch.crowd.hp.frequency.value === 350 && ch.crowd.lp.frequency.value === 2800, '1932: 350 Hz - 2.8 kHz');
  ok(ch.crowd.hp.channelCount === 1 && ch.crowd.hp.channelCountMode === 'explicit', '1932: folded to mono');
  // what plays: spy on the synth / sample calls
  const calls = [];
  for (const k of ['playWoodKnock', 'playPostClang', 'playWoodworkBell', 'playApplause', 'playOoh', '_leatherThud', '_playSponge', '_playRoar'])
    a[k] = (...args) => calls.push([k, ...args]);
  const played = [];
  a.play = (name, o) => played.push([name, o]);
  const has = (k) => calls.some((c) => c[0] === k);
  a.handleMatchEvent({ type: 'post', speed: 30 });
  ok(has('playWoodKnock') && !has('playPostClang') && !has('playWoodworkBell'), '1932: the post knocks (wood), no metal, no bell');
  ok(has('playApplause'), '1932: and the small crowd applauds');
  calls.length = 0;
  a.playKick(0.8);
  ok(played[0] && played[0][1].rate < 0.92 && has('_leatherThud'), `1932: the heavy leather ball (rate ${played[0]?.[1].rate.toFixed(2)}, a thud under it)`);
  calls.length = 0;
  a.crowdMode = 'murmur';
  a.playCheer();
  const roar = calls.find((c) => c[0] === '_playRoar');
  ok(roar && roar[1] < 1 && has('playApplause'), '1932 goal: a smaller shout, then clear applause');
  calls.length = 0;
  a._synthCtx = () => a.ctx;
  a.playMedicSpray();
  ok(has('_playSponge'), 'the physio: the sponge, not the freeze spray');
  a.setEra(null);
  ok(ch.sfx.hp.frequency.value === 10 && ch.sfx.shaper.curve === null && ch.crowd.hp.channelCount === 2 && !a._hum, 'back to today: the filter open, stereo, the hum off');
  calls.length = 0;
  played.length = 0;
  a.handleMatchEvent({ type: 'post', speed: 30 });
  ok(has('playPostClang') && !has('playWoodKnock') && !has('playApplause'), 'today: the metal clang again');
  a.playKick(0.8);
  ok(played[0][1].rate >= 0.94, "today: the kick's own pitch");
  const main = src('main.js');
  ok((main.match(/audio\?\.setEra\?\.\(currentEra\(\)\)/g) || []).length === 2, 'main.js: the sound follows the picture (the old TV, the film)');
  delete globalThis.window;
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
