// node scripts/test_winter_pitch.mjs — ZIMOWA MURAWA: Wisła – Pasy on the snow, 14.01.1979 (Herbowa Tarcza Krakowa, 5:0):
// the scenario and its people, the kits, the ice patches and the snow the ball digs into (game/winterPitch.js),
// whole AI matches on it, the pitch's look and the wiring
import { readFileSync } from 'node:fs';
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { COMEBACK_SCENARIOS, COMEBACK_WIN_IDS, getComebackScenario, isMatchOnly, hasLiveStart, wholeMatchOpen, comebackRedSquad, WISLA_1979_WINTER } = await import('../src/game/comebackMode.js');
const W = await import('../src/game/winterPitch.js');
const { WINTER_TUNING: WT, WINTER_SURFACE, winterLayout, setWinterSurface, iceAt, stepWinterBall } = W;
const { createBallState, resetBallAt, stepBallPhysics, BALL_RADIUS: BR } = await import('../src/game/physics.js');
const { setWeatherRules } = await import('../src/game/weatherRules.js');
const { MatchEngine } = await import('../src/game/matchEngine.js');
const { RemoteInput } = await import('../src/game/remoteInput.js');
const { getClub, wislaRetroKit } = await import('../src/fortress/clubs.js');
const { PITCH, BALL_RADIUS } = await import('../src/game/constants.js');

let pass = 0;
let fail = 0;
const ok = (c, m) => {
  if (c) pass++;
  else {
    fail++;
    console.log('FAIL', m);
  }
};
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---- the scenario ------------------------------------------------------------------------------
const sc = getComebackScenario('tarcza79');
ok(Boolean(sc) && isMatchOnly(sc) && !hasLiveStart(sc), 'tarcza79: a whole match, nothing to win first');
ok(sc.date === '1979-01-14' && sc.dateLabel === '14.01.1979' && sc.kickoff === '12:00', '14.01.1979, 12:00');
ok(sc.result.red === 5 && sc.result.blue === 0 && sc.score.red === 0 && sc.score.blue === 0, 'that day 5:0, from 0:0');
ok(sc.venue === 'reymonta1979' && sc.era === 1979 && sc.weather === 'snow' && sc.daytime === 'day' && sc.winter === true, 'the old Reymonta by day, snow, the winter pitch');
ok(wholeMatchOpen(sc, {}) && !COMEBACK_WIN_IDS.includes('tarcza79'), 'open from the start, not counted among the wins');
const order = COMEBACK_SCENARIOS.map((s) => s.id);
ok(order.indexOf('tarcza79') === order.indexOf('malmo') - 1, 'in the picker just before Malmö (January before March 1979)');

// ---- Wisła of that day (the men by their own names), the kit of the photograph -----------------------------
const want = [['Stanisław', 'Gonet'], ['Henryk', 'Maculewicz'], ['Krzysztof', 'Budka'], ['Leszek', 'Lipka'], ['Zdzisław', 'Kapka'], ['Kazimierz', 'Kmiecik']];
ok(WISLA_1979_WINTER.length === 6 && WISLA_1979_WINTER.every((p, i) => p.firstName === want[i][0] && p.surname === want[i][1].toUpperCase()), 'Gonet, Maculewicz, Budka, Lipka, Kapka, Kmiecik');
ok(WISLA_1979_WINTER[0].isGK && WISLA_1979_WINTER.filter((p) => p.isGK).length === 1, 'Gonet in goal');
ok(['Bramkarze', 'Obrońcy', 'Obrońcy', 'Pomocnicy', 'Pomocnicy', 'Napastnicy'].every((pos, i) => WISLA_1979_WINTER[i].pos === pos), 'the engine slot order');
ok(new Set(WISLA_1979_WINTER.map((p) => p.idx)).size === 6 && new Set(WISLA_1979_WINTER.map((p) => p.slug)).size === 6, 'their own idx and slugs');
ok(sc.hero === 'kmiecik' && WISLA_1979_WINTER.some((p) => p.slug === 'kmiecik'), 'Kmiecik (two goals) the hero');
const red = comebackRedSquad([], sc);
ok(red.length === 6 && red.every(Boolean), 'the six built here (no roster.json in 1979)');
const wk = wislaRetroKit(false, 1979, '/crest.svg', sc.kit);
const wg = wislaRetroKit(true, 1979, '/crest.svg', sc.kit);
const malmoKit = wislaRetroKit(false, 1979, '/crest.svg');
ok(wk.id === 'wisla1979-winter' && wk.jersey === '#C8102E' && /^#F/i.test(wk.shorts) && wk.socks === '#C8102E', 'red shirt, white shorts, red socks');
ok(malmoKit.id === 'wisla1979-home' && malmoKit.shorts === '#C8102E', 'Malmö keeps red shorts');
ok(wg.id === 'wisla1979-gk', 'the keeper as in 1979');

// ---- the visitors: Pasy, the names made up --------------------------------------------------------
const pasy = getClub('pasy79');
ok(pasy?.name === 'Pasy' && pasy.era === 1979 && pasy.bulb === 'PASY', 'Pasy (1979), PASY on the bulb clock');
const real = /Koczwara|Wójtowicz|Bielewicz|Duda|Turecki|Surowiec|Gacek|Surma|Hefko|Konieczny|Bujak|Szczerba|Cendrowicz|Kopijka|Grzesiak/;
ok(pasy.squad.length === 6 && pasy.squad.every((p) => !real.test(`${p.firstName} ${p.surname}`)), 'none of the real Cracovia names of that day');
const pk = pasy.kits.home;
ok(pk.pattern === 'stripes' && pk.pattern2 === '#C8102E' && /^#F/i.test(pk.jersey) && /^#F/i.test(pk.shorts) && pasy.matchKit === pk, 'red and white stripes, white shorts, worn at Reymonta');
ok(pasy.squad.filter((p) => p.isGK).length === 1, 'one keeper');

// ---- the ice ------------------------------------------------------------------------------------
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;
const L1 = winterLayout(42);
const L2 = winterLayout(42);
ok(JSON.stringify(L1) === JSON.stringify(L2), 'a layout is the seed\'s');
ok(JSON.stringify(winterLayout(43)) !== JSON.stringify(L1), 'another seed, another pitch');
for (let seed = 1; seed <= 200; seed++) {
  const L = winterLayout(seed * 7919);
  if (L.ice.length < 5 || L.ice.length > WT.ICE_MAX) ok(false, `seed ${seed}: ${L.ice.length} patches`);
  if (!L.ice.every((p) => Math.abs(p.x) + p.rx < HL + 1 && Math.abs(p.z) + p.rz < HW + 1)) ok(false, `seed ${seed}: a patch off the pitch`);
  const goals = L.ice.filter((p) => Math.abs(p.x) > HL - 9.5);
  if (!(goals.some((p) => p.x < 0) && goals.some((p) => p.x > 0))) ok(false, `seed ${seed}: ice before both goals`);
  if (!L.ice.some((p) => Math.hypot(p.x, p.z) < 3.5)) ok(false, `seed ${seed}: ice round the middle`);
}
ok(true, '200 layouts: on the pitch, before both goals and round the middle');
setWinterSurface(null);
ok(!WINTER_SURFACE.on && iceAt(L1.ice[0].x, L1.ice[0].z) === 0, 'off: no ice anywhere');
setWinterSurface(L1);
const p0 = L1.ice[0];
ok(WINTER_SURFACE.on && iceAt(p0.x, p0.z) === 1, 'on: a patch\'s middle is ice');
const along = (p, k) => ({ x: p.x + Math.cos(p.a) * p.rx * k, z: p.z + Math.sin(p.a) * p.rx * k });
const edge = along(p0, 0.9);
const out = along(p0, 1.05);
ok(iceAt(edge.x, edge.z) > 0.2 && iceAt(edge.x, edge.z) < 0.8, 'the rim fades');
ok(iceAt(out.x, out.z) === 0, 'outside the ellipse: snow');

// ---- the ball on the ice and in the snow -------------------------------------------------------------
setWeatherRules('snow');
const roll = (x, z, vx, sec = 4) => {
  const b = createBallState();
  resetBallAt(b, x, z);
  b.vel.x = vx;
  let d = 0;
  for (let i = 0; i < sec * 120; i++) {
    const x0 = b.pos.x;
    stepBallPhysics(b, 1 / 120, { checkRules: false });
    d += Math.abs(b.pos.x - x0);
  }
  return { d, v: Math.hypot(b.vel.x, b.vel.z) };
};
// a patch of ice along x for the test (the whole pitch)
setWinterSurface({ ice: [{ x: 0, z: 0, rx: 28, rz: 4, a: 0 }] });
const onIce = roll(-20, 0, 9);
const onSnow = roll(-20, 12, 9);
setWinterSurface(null);
const plain = roll(-20, 12, 9);
ok(onIce.d > onSnow.d * 1.8, `on ice the ball runs on (${onIce.d.toFixed(1)} vs ${onSnow.d.toFixed(1)} in the snow)`);
ok(onIce.v > 1.5 && onSnow.v < 0.2, `after 4 s still sliding on ice (${onIce.v.toFixed(2)}), stopped in the snow (${onSnow.v.toFixed(2)})`);
ok(Math.abs(plain.d - onSnow.d) < 1e-9, 'the snow itself as the weather has it (only the ice changes the physics)');
// a bounce on ice keeps its pace
setWinterSurface({ ice: [{ x: 0, z: 0, rx: 28, rz: 6, a: 0 }] });
const bounce = (z) => {
  const b = createBallState();
  resetBallAt(b, -10, z, 3);
  b.vel.x = 10;
  b.vel.y = -6;
  for (let i = 0; i < 40; i++) stepBallPhysics(b, 1 / 120, { checkRules: false });
  return b.vel.x;
};
ok(bounce(0) > bounce(12) + 0.3, 'a bounce on ice skids on');
setWeatherRules('clear');

// ---- digging in ---------------------------------------------------------------------------------
const fakeEngine = () => {
  const ev = [];
  const b = createBallState();
  resetBallAt(b, -10, 10);
  b.vel.x = 8;
  return { ball: b, phase: 'playing', setPiece: null, setPieceLive: null, windDown: null, _emitEvent: (e) => ev.push(e), ev };
};
setWinterSurface({ ice: [{ x: 0, z: 0, rx: 3, rz: 2, a: 0 }] });
let e = fakeEngine();
stepWinterBall(e, 1 / 60, () => 0); // (the grace after a kick)
for (let i = 0; i < 20 && !e.ev.length; i++) stepWinterBall(e, 1 / 60, () => 0);
ok(e.ev.length === 1 && e.ev[0].type === 'ball_snow', 'a rolling ball digs in: ball_snow');
ok(Math.hypot(e.ball.vel.x, e.ball.vel.z) <= 8 * WT.STICK_KEEP_MAX + 1e-9, `and stops nearly dead (${Math.hypot(e.ball.vel.x, e.ball.vel.z).toFixed(2)})`);
ok(e.ev[0].dir.x === 1 && e.ev[0].speed === 8, 'the puff the way it was going');
e.ball.vel.x = 8;
for (let i = 0; i < 60; i++) stepWinterBall(e, 1 / 60, () => 0);
ok(e.ev.length === 1, 'never twice within STICK_GAP_SEC');
const never = (setup, label) => {
  const f = fakeEngine();
  setup(f);
  for (let i = 0; i < 120; i++) stepWinterBall(f, 1 / 60, () => 0);
  ok(f.ev.length === 0, label);
};
never((f) => (f.ball.ownerId = 'r3'), 'not at a player\'s feet');
never((f) => (f.ball.pos.y = 1.5), 'not in the air');
never((f) => resetBallAt(f.ball, 0, 0), 'not on the ice');
never((f) => (f.ball.vel.x = 30), 'not a hard drive');
never((f) => (f.ball.vel.x = 1), 'not a ball stopping anyway');
never((f) => (f.setPiece = { type: 'corner' }), 'not at a set piece');
never((f) => (f.phase = 'goal'), 'not out of play');
setWinterSurface(null);
never(() => {}, 'never with the winter pitch off');
// the rate: a free ball rolling in the snow, per second
setWinterSurface({ ice: [] });
let stops = 0;
let rollSec = 0;
for (let k = 0; k < 4000; k++) {
  const f = fakeEngine();
  for (let i = 0; i < 60; i++) {
    f.ball.vel.x = 8;
    if (f._snowFree >= WT.STICK_GRACE_SEC && !(f._snowGap > 0)) rollSec += 1 / 60;
    if (stepWinterBall(f, 1 / 60)) {
      stops++;
      break;
    }
  }
}
const rate = stops / rollSec;
ok(Math.abs(rate - WT.STICK_RATE) < WT.STICK_RATE * 0.15, `about ${WT.STICK_RATE} stops per second of rolling (${rate.toFixed(3)})`);
setWinterSurface(null);

// ---- whole AI matches on the winter pitch ---------------------------------------------------------
const kits = red.map((p) => ({ ...p, kit: wislaRetroKit(p.isGK, 1979, null, 'winter') }));
setWeatherRules('snow');
let allStops = 0;
let allSlips = 0;
let goals = 0;
const MATCHES = 4;
for (let m = 0; m < MATCHES; m++) {
  setWinterSurface(winterLayout(1000 + m));
  const ev = [];
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: [], onEvent: (x) => ev.push(x) });
  engine.slipsEnabled = true;
  engine.startMatch({ redSquad: kits, blueSquad: pasy.squad, difficulty: 'normal', halfDurationSec: 120, retro: 1979, weather: 'snow' });
  let t = 0;
  let bad = false;
  while (engine.phase !== 'fulltime' && t < 900) {
    engine.update(1 / 60);
    t += 1 / 60;
    const b = engine.ball.pos;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z)) bad = true;
  }
  ok(engine.phase === 'fulltime' && !bad, `match ${m + 1}: played to full time (${t.toFixed(0)} s)`);
  allStops += ev.filter((x) => x.type === 'ball_snow').length;
  allSlips += ev.filter((x) => x.type === 'slip').length;
  goals += engine.score.red + engine.score.blue;
}
setWinterSurface(null);
setWeatherRules('clear');
const perMatch = allStops / MATCHES;
ok(perMatch >= 2.5 && perMatch <= 20, `the ball digs in now and then (${perMatch.toFixed(1)} a match of 2 × 2 min)`);
ok(goals > 0, `goals still go in (${goals} in ${MATCHES})`);
console.log(`(sim: ${perMatch.toFixed(1)} stops, ${(allSlips / MATCHES).toFixed(1)} slips, ${(goals / MATCHES).toFixed(1)} goals a match)`);

// ---- the pitch's look, the effects, the wiring --------------------------------------------------------
const wx = src('scene/weather.js');
ok(/uniform float uWxFull;/.test(wx) && /uniform vec4 uWxIce\[/.test(wx) && /setWinterPitch\(layout\)/.test(wx), 'weather.js: the whole pitch white, the ice patches');
ok(wx.includes('wxCover *= 1.0 - bpLineK') && wx.indexOf('if (uWxFull > 0.5)') < wx.indexOf('wxCover *= 1.0 - bpLineK'), 'the (orange) lines swept clear of the snow');
ok(wx.includes('roughnessFactor = mix(roughnessFactor, 0.06, wxIceK)'), 'the ice glassy');
ok(wx.includes("this.snowCover = this.winter ? 1"), 'the weather keeps the snow lying');
ok(src('game/physics.js').includes('winterGrip(ball.pos.x, ball.pos.z, GRIP)'), 'physics.js reads the ice');
ok(src('game/slips.js').includes('WINTER_TUNING.ICE_SLIP_MULT'), 'slips.js: more slips on ice');
ok(src('game/matchEngine.js').includes('stepWinterBall(this, dt)'), 'the engine steps the snow');
ok(src('scene/brickBurst.js').includes("type === 'ball_snow'") && src('game/audio.js').includes("case 'ball_snow':") && src('scene/world.js').includes("evt?.type === 'ball_snow'"), 'the puff, the crunch, the mark');
const main = src('main.js');
ok(main.includes('setWinterPitch(sc.winter ? winterLayout(') && /endRetroMatch = \(\) => \{[\s\S]{0,200}setWinterPitch\(null\);\s*(setFrozenPitch\(false\);\s*)?if \(!retroMatch/.test(main), 'main.js: on for the match, off whenever it ends');
ok(main.includes('wislaRetroKit(p.isGK, sc.era, crest, sc.kit || null)'), 'main.js: the kit of the day');
ok(main.includes('world.stadium?.oldGround?.setWinter?.(Boolean(layout))') && main.indexOf('setWinterPitch(sc.winter ? winterLayout(') > main.indexOf('if (sc.venue) world.setVenue?.(sc.venue);'), 'main.js: the old ground white inside the track too (after the venue is built)');
const old = src('scene/oldReymonta.js');
ok(/setWinter\(on\) \{[\s\S]{0,400}ovalBand\(0\.01, O\.TRACK_IN/.test(old),'oldReymonta.js: snow over the infield inside the track');
ok(main.includes("sc.id === 'tarcza79'"), 'main.js: its toast');
ok(src('ui/comebackHud.js').includes("sc.id === 'tarcza79'"), 'the picker row');


// heavy snowfall: the tracks (players, the ball) white again within seconds, the flakes thicker
{
  const { PitchMarks, PITCH_MARKS } = await import('../src/scene/pitchMarks.js');
  const marks = (env, sec) => {
    const m = Object.create(PitchMarks.prototype);
    Object.assign(m, { _men: new Map(), _ball: { x: 0, z: 0, has: false }, _refillT: 0, _clock: -1, _fade: 0, count: 0 });
    m.clear = () => {};
    const state = { players: [{ id: 1, pos: { x: 0, y: 0, z: 0 } }], ball: { pos: { x: 5, y: 0.44, z: 0 }, radius: 0.44 }, clockSec: 0, half: 1, halfDurationSec: 120 };
    for (let t = 0; t < sec; t += 1 / 60) { state.clockSec = t; m.update(state, 1 / 60, env); }
    return m._fade;
  };
  const winter = marks({ wet: 0, snow: 1, snowfall: 1, refillSec: WT.TRACK_REFILL_SEC }, WT.TRACK_REFILL_SEC + 0.5);
  const ordinary = marks({ wet: 0, snow: 1, snowfall: 1 }, WT.TRACK_REFILL_SEC + 0.5);
  ok(WT.TRACK_REFILL_SEC <= 10 && winter >= 0.95, `winter: a cleared track white again in ${WT.TRACK_REFILL_SEC} s (refill ${winter.toFixed(2)})`);
  ok(ordinary < 0.1 && PITCH_MARKS.SNOW_REFILL_SEC >= 100, `an ordinary snowy match still fills them slowly (${ordinary.toFixed(3)})`);
  ok(wx.includes('e.refillSec = this.winter ? WINTER_TUNING.TRACK_REFILL_SEC : 0'), 'weather.js hands the winter refill to the marks');
  ok(wx.includes('if (this.winter && look.mode === 1) f *= WINTER_TUNING.SNOWFALL_MULT') &&WT.SNOWFALL_MULT > 1 && 6500 * WT.SNOWFALL_MULT <= 10000, 'weather.js: heavier snowfall in the winter match');
}


// the opening film (tarczaFilm1979.js): the white bowl, the snow, the terraces, the clock, the walkout, the faces
{
  const { TARCZA_FILM_1979, TarczaFilmStage1979 } = await import('../src/game/tarczaFilm1979.js');
  const { MATCH_FILMS } = await import('../src/game/comebackFilm.js');
  const { ParkFilmStage1932 } = await import('../src/game/parkFilm1932.js');
  const ids = TARCZA_FILM_1979.map((s) => s.id);
  ok(['bowl', 'snow', 'terraces', 'clock', 'walkout', 'faces', 'kickoff'].every((id) => ids.includes(id)) && ids.indexOf('snow') < ids.indexOf('walkout') && ids.indexOf('walkout') < ids.indexOf('kickoff'), 'the film: the bowl, the snow, the terraces, the clock, the walkout, the faces, the kickoff (' + ids.join() + ')');
  ok(TARCZA_FILM_1979.every((s) => s.sec > 0 && typeof s.pose === 'function' && typeof s.title === 'function' && (s.title() || s.id === 'faces')), 'every shot has its length, camera and title (the faces: a name on each)');
  const txt = TARCZA_FILM_1979.map((s) => (s.kicker?.() || '') + ' ' + s.title()).join(' | ');
  ok(/14 STYCZNIA 1979/.test(txt) && /śnieg/i.test(txt), 'the day and the snow in the captions');
  ok(MATCH_FILMS.tarcza79 === TARCZA_FILM_1979, 'registered for the match (comebackFilm.js)');
  ok(Object.getPrototypeOf(TarczaFilmStage1979) === ParkFilmStage1932, 'the walkout of the 1932 film, reused');
  const ts = readFileSync(new URL('../src/game/tarczaFilm1979.js', import.meta.url), 'utf8');
  ok(/captain: 'w79-kapka'/.test(ts) && /park: false/.test(ts) && /zSign: -1/.test(ts), 'Kapka leads them out (his 500th), no park, from the main stand');
}

console.log(`winter pitch: ${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);
