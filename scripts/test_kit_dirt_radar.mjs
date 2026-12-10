// Checks for BRUDNE STROJE (src/game/kitDirt.js) and RADAR STRZAŁU (src/game/shotRadar.js).
// Usage: node scripts/test_kit_dirt_radar.mjs   (exit code 1 on any failure)
//
//   kit dirt: events per surface (rain -> mud, dry -> grass, snow -> snow + wet patches), running in the rain /
//             snowfall, quantized levels and their rev, a new match (reset / the clock going back), a man off
//             the bench clean, two men who swap keeping their own dirt, the online-like snapshot (no data)
//   radar:    km/h in football's ranges, metres (penalty spot = 11.0 m), the strike found past bounces and the
//             beaten keeper's fingertips, kinds (shot / volley / header / penalty / free kick / lob) and curl,
//             the ribbon's points, the strip's text, the "Najszybsza bomba" record in a fake storage
//   devices:  the dirt and the ribbon on strong devices only (scene/richFx.js): weak / software GPU off, and
//             off for good once the frame rate does not hold up (a figure's dirt then stays clean)
import { KitDirt, KIT_DIRT, quantizeDirt, surfaceOf } from '../src/game/kitDirt.js';
import {
  SHOT_RADAR,
  analyzeShot,
  toKmh,
  toMeters,
  ribbonPoints,
  radarLine,
  radarParts,
  readFastestGoal,
  submitFastestGoal,
} from '../src/game/shotRadar.js';
import { PITCH } from '../src/game/constants.js';
import { initPerfTier } from '../src/scene/perfTier.js';
import { richFxTier, richFxOn, setRichFxRuntimeOff } from '../src/scene/richFx.js';
import { attachKitDirt } from '../src/scene/kitDirtFx.js';

let fails = 0;
let passes = 0;
function check(cond, msg, extra = '') {
  if (cond) passes++;
  else {
    fails++;
    console.log(`FAIL  ${msg}${extra ? `  (${extra})` : ''}`);
  }
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// =====================================================================================================
// BRUDNE STROJE
// =====================================================================================================
const DRY = { wet: 0, snow: 0, snowfall: 0 };
const RAIN = { wet: 0.8, snow: 0, snowfall: 0 };
const SNOW = { wet: 0.2, snow: 0.6, snowfall: 0.9 };

function man(id, team, slot, extra = {}) {
  return { id, team, slot, isGK: slot === 0, pos: { x: 0, y: 0, z: 0 }, tackleTimer: 0, tackleKind: null, stunTimer: 0, slipT: 0, diveTimer: 0, aerial: null, data: { slug: id }, ...extra };
}
function state(players, extra = {}) {
  return { phase: 'playing', half: 1, clockSec: 10, players, ...extra };
}

check(surfaceOf(DRY) === 'dry' && surfaceOf(RAIN) === 'rain' && surfaceOf(SNOW) === 'snow', 'surfaceOf dry / rain / snow');
check(quantizeDirt(0) === 0 && quantizeDirt(0.001) === 0, 'quantize: nothing stays nothing');
check(quantizeDirt(0.02) === 1 / KIT_DIRT.STEPS, 'quantize: a first speck shows as one step');
check(quantizeDirt(0.55) === 0.6 || quantizeDirt(0.55) === 0.5, 'quantize: steps of 1/STEPS', quantizeDirt(0.55));
check(quantizeDirt(7) === 1, 'quantize: capped at 1');

{
  // a slide tackle in the rain: mud, wet
  const kd = new KitDirt();
  const a = man('red_3', 'red', 3);
  const b = man('blue_2', 'blue', 2);
  kd.reset([{ id: a.id, data: a.data }, { id: b.id, data: b.data }]);
  const s = state([a, b]);
  kd.update(s, 1 / 60, RAIN);
  check(kd.levels('red_3').mud === 0 && kd.levels('red_3').grass === 0, 'clean at the start of the match');
  const rev0 = kd.levels('red_3').rev;
  a.tackleTimer = 0.4;
  a.tackleKind = 'slide';
  kd.update(s, 1 / 60, RAIN);
  kd.update(s, 1 / 60, RAIN); // still down: one event, not two
  const r1 = kd.raw('red_3');
  check(near(r1.mud, KIT_DIRT.EVENTS.slide.rain.mud, 1e-6), 'rain slide: mud from ONE event', r1.mud);
  check(r1.wet === 1, 'rain slide: the mud is wet', r1.wet);
  check(kd.levels('red_3').rev !== rev0, 'rain slide: quantized levels changed (rev)');
  check(kd.levels('blue_2').mud === 0, 'rain slide: the other man stays clean');
  // a poke is not a slide
  a.tackleTimer = 0;
  kd.update(s, 1 / 60, RAIN);
  b.tackleTimer = 0.3;
  b.tackleKind = 'poke';
  kd.update(s, 1 / 60, RAIN);
  check(kd.raw('blue_2').mud === 0, 'a poke tackle leaves no dirt');
  // a second slide adds up, capped at 1
  for (let i = 0; i < 6; i++) {
    a.tackleTimer = 0.4;
    a.tackleKind = 'slide';
    kd.update(s, 1 / 60, RAIN);
    a.tackleTimer = 0;
    kd.update(s, 1 / 60, RAIN);
  }
  check(kd.raw('red_3').mud === 1 && kd.levels('red_3').mud === 1, 'many slides: capped at 1');
  check(kd.raw('red_3').upper < 0.6, 'slides keep the shirt fairly clean (upper)', kd.raw('red_3').upper);
}

{
  // dry: grass burns; a keeper's dive reaches the shirt
  const kd = new KitDirt();
  const gk = man('blue_0', 'blue', 0);
  const d = man('red_2', 'red', 2);
  kd.reset();
  const s = state([gk, d]);
  kd.update(s, 1 / 60, DRY);
  d.tackleTimer = 0.4;
  d.tackleKind = 'slide';
  kd.update(s, 1 / 60, DRY);
  const r = kd.raw('red_2');
  check(r.grass > r.mud && r.grass >= 0.2, 'dry slide: grass more than mud', JSON.stringify(r));
  check(r.wet === 0, 'dry slide: dust, not wet mud');
  gk.diveTimer = 0.5;
  gk.gkDiveKind = 'dive';
  kd.update(s, 1 / 60, DRY);
  const g = kd.raw('blue_0');
  check(g.grass >= 0.1 && g.upper >= 0.12, 'dry dive: grass, up the shirt', JSON.stringify(g));
  // a fall (stun) and a slip
  d.tackleTimer = 0;
  d.stunTimer = 0.6;
  kd.update(s, 1 / 60, DRY);
  check(kd.raw('red_2').upper >= KIT_DIRT.EVENTS.fall.dry.upper - 1e-9, 'a fall reaches the shirt');
  const before = kd.stats.events;
  kd.update(s, 1 / 60, DRY);
  check(kd.stats.events === before, 'a fall is one event while he is down');
  // knocked off the ball (0.42 s): a stumble, the boots only; a 0.25 s body bump: nothing
  const st = man('red_5', 'red', 5);
  const bump = man('red_4', 'red', 4);
  const s2 = state([st, bump]);
  kd.update(s2, 1 / 60, DRY);
  st.stunTimer = 0.42;
  bump.stunTimer = 0.25;
  kd.update(s2, 1 / 60, DRY);
  const rs = kd.raw('red_5');
  check(rs.grass > 0 && rs.grass < KIT_DIRT.EVENTS.fall.dry.grass && rs.upper === 0, 'a stumble: a little on the boots, the shirt clean', JSON.stringify(rs));
  check(kd.raw('red_4').grass === 0, 'a body bump leaves nothing');
  check(kd.stats.byKind.stumble === 1 && kd.stats.byKind.fall === 1, 'event kinds counted', JSON.stringify(kd.stats.byKind));
}

{
  // snow: snow + wet patches; snowfall and running
  const kd = new KitDirt();
  const a = man('red_4', 'red', 4);
  kd.reset();
  const s = state([a]);
  kd.update(s, 1 / 60, SNOW);
  a.tackleTimer = 0.3;
  a.tackleKind = 'slide';
  kd.update(s, 1 / 60, SNOW);
  const r = kd.raw('red_4');
  check(r.snow >= 0.2 && r.mud > 0 && r.wet === 1, 'snow slide: snow + wet patches', JSON.stringify(r));
  a.tackleTimer = 0;
  // a minute of steady snowfall standing still
  const s0 = kd.raw('red_4').snow;
  for (let i = 0; i < 60 * 60; i++) kd.update(s, 1 / 60, SNOW);
  const s1 = kd.raw('red_4').snow;
  check(s1 > s0 + 0.05 && s1 < s0 + 0.2, 'snowfall dusts him slowly', `${s0.toFixed(3)} -> ${s1.toFixed(3)}`);
}

{
  // the rain while running: socks splashed slowly, nothing during a stoppage
  const kd = new KitDirt();
  const a = man('red_5', 'red', 5);
  kd.reset();
  const s = state([a]);
  for (let i = 0; i < 60 * 120; i++) {
    a.pos.x = Math.sin(i / 240) * 20; // ~7 u/s on average
    kd.update(s, 1 / 60, RAIN);
  }
  const m = kd.raw('red_5').mud;
  check(m > 0.1 && m < 0.6, 'two minutes running in the rain: some mud', m.toFixed(3));
  const s2 = state([a], { phase: 'set_piece' });
  for (let i = 0; i < 600; i++) {
    a.pos.x += 0.1;
    kd.update(s2, 1 / 60, RAIN);
  }
  check(kd.raw('red_5').mud === m, 'no running dirt during a stoppage');
  // a teleport (restart) is not a run
  const m2 = kd.raw('red_5').mud;
  a.pos.x += 30;
  kd.update(s, 1 / 60, RAIN);
  check(kd.raw('red_5').mud === m2, 'a jump to a restart spot adds nothing');
}

{
  // a new match: reset(), and the clock going back without one
  const kd = new KitDirt();
  const a = man('red_1', 'red', 1);
  kd.reset();
  const s = state([a], { clockSec: 200 });
  kd.add('red_1', 'slide', 'rain');
  kd.update(s, 1 / 60, DRY);
  check(kd.levels('red_1').mud > 0, 'dirty before the rematch');
  kd.update(state([a], { clockSec: 0 }), 1 / 60, DRY);
  check(kd.levels('red_1').mud === 0 && kd.raw('red_1').mud === 0, 'the clock going back to 0 (new match): clean');
  kd.add('red_1', 'dive', 'rain');
  kd.reset([{ id: 'red_1', data: a.data }]);
  check(kd.levels('red_1').mud === 0, 'reset(): clean');
  kd.add('red_1', 'slide', 'dry');
  kd.clean('red_1');
  check(kd.levels('red_1').grass === 0, 'clean(): clean');
}

{
  // ZMIANY W PRZERWIE: off the bench clean, a swap keeps each man's own dirt, a man taken off and his slot
  const kd = new KitDirt();
  const A = { slug: 'A' };
  const B = { slug: 'B' };
  const C = { slug: 'C' };
  kd.reset([
    { id: 'red_1', data: A },
    { id: 'red_2', data: B },
  ]);
  kd.add('red_1', 'slide', 'rain');
  kd.add('red_2', 'dive', 'dry');
  const aMud = kd.levels('red_1').mud;
  const bGrass = kd.levels('red_2').grass;
  // C from the bench for A
  const lv = kd.replace('red_1', C);
  check(kd.levels('red_1').mud === 0 && kd.levels('red_1').grass === 0, 'a substitute from the bench comes on clean');
  check(lv && kd.levels('red_1').rev >= 0, 'replace returns his record');
  // B and C swap places
  kd.replace('red_1', B);
  kd.replace('red_2', C);
  check(kd.levels('red_1').grass === bGrass, 'swap: B keeps his grass in his new slot');
  check(kd.levels('red_2').mud === 0, 'swap: C (clean) is clean in his new slot');
  // a tape replay dresses A back for a moment (replay.js _dressTape): his dirt comes with him
  kd.replace('red_2', A);
  check(kd.levels('red_2').mud === aMud, 'A back (tape replay): his own dirt', `${kd.levels('red_2').mud} vs ${aMud}`);
}

{
  // online-like snapshot: no data on the men, ids only; a sent-off man (hidden) is skipped
  const kd = new KitDirt();
  const a = man('blue_3', 'blue', 3, { data: undefined });
  const h = man('blue_4', 'blue', 4, { hidden: true, tackleTimer: 0.5, tackleKind: 'slide' });
  kd.update(state([a, h]), 1 / 60, RAIN);
  a.stunTimer = 0.5;
  a.slipT = 0.3;
  kd.update(state([a, h]), 1 / 60, RAIN);
  check(kd.raw('blue_3').mud > 0, 'online snapshot (no data, no reset): a slip registers');
  check(kd.raw('blue_4').mud === 0, 'a hidden (sent off) man is skipped');
}

// =====================================================================================================
// RADAR STRZAŁU
// =====================================================================================================
// km/h
const k0 = toKmh(20);
const k05 = toKmh(32);
const k1 = toKmh(44);
check(k0 >= 65 && k0 <= 95, 'km/h: a weakest proper shot (20 u/s) is a normal shot', k0);
check(k05 >= 65 && k05 <= 105, 'km/h: a half-power shot', k05);
check(k1 >= 95 && k1 <= 130, 'km/h: a full-power shot is a bomb (95-130)', k1);
check(toKmh(54) <= SHOT_RADAR.KMH_MAX, 'km/h: capped');
for (const v of [8, 12, 16, 20, 26]) {
  const h = toKmh(v, 'header');
  check(h >= 32 && h <= 78, `km/h: a header at ${v} u/s stays in 35-75ish`, h);
}
let mono = true;
for (let v = 0, prev = -1; v <= 60; v += 0.5) {
  const k = toKmh(v);
  if (k < prev) mono = false;
  prev = k;
}
check(mono, 'km/h: rises with the ball speed');
// metres
check(toMeters(PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X) === 11, 'metres: penalty spot to the line is 11.0 m');

// a synthetic goal: ball frames at 64 Hz
const HZ = 64;
const GRAV = 13;
/**
 * opts: from {x, y, z}, vel {x, y, z}, curve (sideways accel, u/s²), pre (s at the boot before), sp (set piece
 * before the strike), bounceAt (y floor bounce), keeperTouch (t after the strike: a small deflection near the
 * goal, keeper nearest)
 */
function goalFrames({ from, vel, curve = 0, pre = 0.4, sp = null, keeperTouch = -1, goalSign = 1, shooterAt = null }) {
  const frames = [];
  const shooter = shooterAt || { x: from.x - goalSign * 0.6, z: from.z };
  const keeper = { x: goalSign * (PITCH.HALF_LENGTH - 0.8), z: 0 };
  let t = 0;
  const p = { ...from };
  const v = { x: 0, y: 0, z: 0 };
  const dt = 1 / HZ;
  const nearOf = () => {
    const ds = Math.hypot(shooter.x - p.x, shooter.z - p.z);
    const dk = Math.hypot(keeper.x - p.x, keeper.z - p.z);
    return ds < dk ? { near: ds, nearGK: false } : { near: dk, nearGK: true };
  };
  for (; t < pre; t += dt) frames.push({ t, ...p, vx: 0, vy: 0, vz: 0, curve: 0, shot: false, sp, ...nearOf() });
  Object.assign(v, vel);
  let flown = 0;
  let touched = false;
  while (Math.abs(p.x) < PITCH.HALF_LENGTH + 1.2 && flown < 4) {
    // sideways spin: perpendicular to the ground velocity
    const hs = Math.hypot(v.x, v.z) || 1;
    v.x += (-v.z / hs) * curve * dt;
    v.z += (v.x / hs) * curve * dt;
    v.y -= GRAV * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    if (p.y < 0.44) {
      p.y = 0.44;
      v.y = Math.abs(v.y) * 0.55;
    }
    if (keeperTouch >= 0 && !touched && flown >= keeperTouch) {
      touched = true;
      v.z += 2.5;
      v.x *= 0.8; // fingertips: a jolt of ~8 u/s
      v.y += 3;
    }
    flown += dt;
    t += dt;
    frames.push({ t, ...p, vx: v.x, vy: v.y, vz: v.z, curve, shot: true, sp: null, ...nearOf() });
  }
  return frames;
}
const goalTOf = (frames) => frames.find((f) => Math.abs(f.x) >= PITCH.HALF_LENGTH)?.t ?? frames[frames.length - 1].t;

{
  // a curled thunderbolt from ~22 m
  const fr = goalFrames({ from: { x: 15, y: 0.44, z: -4 }, vel: { x: 41, y: 3.2, z: 4.5 }, curve: 7 });
  const r = analyzeShot(fr, { goalT: goalTOf(fr), sign: 1 });
  check(r && r.kind === 'shot', 'thunderbolt: kind shot', r?.kind);
  check(r && r.kmh >= 95 && r.kmh <= 130, 'thunderbolt: 95-130 km/h', r?.kmh);
  check(r && near(r.meters, toMeters(Math.hypot(15, 4)), 0.3), 'thunderbolt: distance from the strike', `${r?.meters} m`);
  check(r && r.curled, 'thunderbolt: curled (Podkręcony)', `bend ${r?.bend} m`);
  check(r && near(r.t0, 0.4, 0.04), 'thunderbolt: strike time found', r?.t0);
  const line = radarLine(r);
  check(/^\d{2,3} km\/h • \d+,\d m • Podkręcony$/.test(line), 'strip text: "114 km/h • 21,4 m • Podkręcony"', line);
  // the ribbon
  const pts = r.points;
  check(pts.length >= 2 && pts.length <= SHOT_RADAR.RIBBON_POINTS, 'ribbon: point count in range', pts.length);
  check(near(pts[0].x, 15, 0.8) && near(pts[0].z, -4, 0.8), 'ribbon: starts at the boot', `${pts[0].x.toFixed(2)}, ${pts[0].z.toFixed(2)}`);
  check(pts[pts.length - 1].x >= PITCH.HALF_LENGTH - 0.5, 'ribbon: reaches the goal line', pts[pts.length - 1].x.toFixed(2));
  check(pts.every((p, i) => i === 0 || p.t > pts[i - 1].t), 'ribbon: points in time order');
  check(pts.every((p) => p.y >= 0.4), 'ribbon: above the turf');
  // the ribbon thins down when asked (weak devices)
  check(ribbonPoints(fr, 25, fr.length - 1, 24).length === 24, 'ribbon: resampled to a smaller budget');
  // a straight one is not curled
  const fr2 = goalFrames({ from: { x: 12, y: 0.44, z: 0 }, vel: { x: 33, y: 2, z: 0.4 } });
  const r2 = analyzeShot(fr2, { goalT: goalTOf(fr2), sign: 1 });
  check(r2 && !r2.curled && r2.kmh >= 65 && r2.kmh <= 105, 'straight shot: not curled, normal speed', `${r2?.kmh} ${r2?.curled}`);
  // the computer's light side spin (3-4.7 u/s²) on a hard shot barely bends it: not "curled"
  const fr3 = goalFrames({ from: { x: 14, y: 0.44, z: 2 }, vel: { x: 38, y: 2.5, z: -1.2 }, curve: 4.2 });
  const r3 = analyzeShot(fr3, { goalT: goalTOf(fr3), sign: 1 });
  check(r3 && !r3.curled, 'light spin on a hard shot: not curled', `bend ${r3?.bend} m`);
}
{
  // a tap-in from a crawling ball: still 35+ km/h on the strip
  const tap = goalFrames({ from: { x: 27, y: 0.44, z: 0.5 }, vel: { x: 7.4, y: 0, z: 0.2 } });
  const rt = analyzeShot(tap, { goalT: goalTOf(tap), sign: 1 });
  check(rt && rt.kmh >= 35 && rt.kmh <= 75, 'a tap-in: 35-75 km/h', rt?.kmh);
}

{
  // a low drive that bounces on its way in: the strike is still the kick, not the bounce
  const fr = goalFrames({ from: { x: 14, y: 0.44, z: 2 }, vel: { x: 30, y: 1, z: -1 } });
  const bounces = fr.filter((f, i) => i > 0 && fr[i - 1].vy < 0 && f.vy > 0).length;
  const r = analyzeShot(fr, { goalT: goalTOf(fr), sign: 1 });
  check(bounces > 0, 'bounce test really bounces');
  check(r && near(r.t0, 0.4, 0.04), 'a bounce is not the strike', r?.t0);
}

{
  // the beaten keeper's fingertips on the way in: not the strike
  const fr = goalFrames({ from: { x: 10, y: 0.44, z: -3 }, vel: { x: 36, y: 3, z: 2.4 }, keeperTouch: 0.5 });
  const r = analyzeShot(fr, { goalT: goalTOf(fr), sign: 1 });
  check(r && near(r.t0, 0.4, 0.04), 'keeper fingertips are not the strike', r?.t0);
  check(r && r.meters > 25, 'keeper fingertips: distance from the shooter', r?.meters);
}

{
  // a volley, a header, a penalty, a free kick, a lob
  const vol = goalFrames({ from: { x: 19, y: 0.95, z: 1 }, vel: { x: 32, y: 1, z: -0.5 } });
  const rv = analyzeShot(vol, { goalT: goalTOf(vol), sign: 1 });
  check(rv && rv.kind === 'volley', 'volley: kind', rv?.kind);
  check(/^Wolej • \d+ km\/h • \d+,\d m/.test(radarLine(rv)), 'volley strip: "Wolej • 96 km/h • 14,2 m"', radarLine(rv));
  const head = goalFrames({ from: { x: 25, y: 1.85, z: 0.5 }, vel: { x: 15, y: -1.5, z: 0.6 } });
  const rh = analyzeShot(head, { goalT: goalTOf(head), sign: 1 });
  check(rh && rh.kind === 'header', 'header: kind', rh?.kind);
  check(rh && rh.kmh >= 32 && rh.kmh <= 78, 'header: 35-75 km/h', rh?.kmh);
  check(rh && rh.meters < 10, 'header: from close in', rh?.meters);
  check(rh && !rh.curled, 'a header is never "curled"');
  check(radarParts(rh)[0].text === 'Główka', 'header strip starts with "Główka"');
  const pen = goalFrames({ from: { x: PITCH.PENALTY_SPOT_X, y: 0.44, z: 0 }, vel: { x: 34, y: 2.5, z: 2.6 }, sp: 'penalty', curve: 3 });
  const rp = analyzeShot(pen, { goalT: goalTOf(pen), sign: 1 });
  check(rp && rp.kind === 'penalty' && rp.meters === 11, 'penalty: kind, 11.0 m', `${rp?.kind} ${rp?.meters}`);
  check(rp && !rp.curled, 'a penalty is never "curled"');
  const fk = goalFrames({ from: { x: 12, y: 0.44, z: -6 }, vel: { x: 30, y: 6, z: 6 }, curve: 8, sp: 'free_kick' });
  const rf = analyzeShot(fk, { goalT: goalTOf(fk), sign: 1 });
  check(rf && rf.kind === 'freekick' && rf.curled, 'free kick: kind, curled', `${rf?.kind} ${rf?.curled}`);
  check(radarLine(rf).startsWith('Rzut wolny • '), 'free kick strip: "Rzut wolny • …"', radarLine(rf));
  const lob = goalFrames({ from: { x: 8, y: 0.44, z: 0 }, vel: { x: 17, y: 11, z: 0 } });
  const rl = analyzeShot(lob, { goalT: goalTOf(lob), sign: 1 });
  check(rl && rl.kind === 'chip', 'lob: kind chip', rl?.kind);
  // the other end
  const left = goalFrames({ from: { x: -16, y: 0.44, z: 3 }, vel: { x: -38, y: 3, z: -2 }, goalSign: -1 });
  const rL = analyzeShot(left, { goalT: goalTOf(left), sign: -1 });
  check(rL && near(rL.meters, toMeters(Math.hypot(14, 3)), 0.3) && rL.kmh >= 95, 'the left goal: distance and speed', `${rL?.meters} ${rL?.kmh}`);
}

{
  // nothing to read
  check(analyzeShot([], {}) === null && analyzeShot(null) === null, 'no frames: no radar');
  check(radarLine(null) === '' && radarParts(null).length === 0, 'no radar: empty strip');
  // a ball that just dribbles over the line (never 3 u/s): no radar
  const crawl = [];
  for (let i = 0; i < 80; i++) crawl.push({ t: i / 64, x: 29 + i * 0.03, y: 0.44, z: 0, vx: 1.9, vy: 0, vz: 0, curve: 0, shot: false, sp: null, near: 0.8, nearGK: false });
  check(analyzeShot(crawl, { sign: 1 }) === null, 'a crawl over the line: no radar');
}

{
  // "Najszybsza bomba"
  const mem = new Map();
  const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  check(readFastestGoal(store) === null, 'record: none at first');
  const a = submitFastestGoal({ kmh: 104, meters: 21.4, kind: 'shot' }, 'DUDA', store, 1);
  check(a.isNew && a.record.kmh === 104 && a.record.name === 'DUDA', 'record: the first goal sets it');
  const b = submitFastestGoal({ kmh: 98, meters: 12, kind: 'volley' }, 'URYGA', store, 2);
  check(!b.isNew && readFastestGoal(store).kmh === 104, 'record: a slower goal leaves it');
  const c = submitFastestGoal({ kmh: 104, meters: 25, kind: 'shot' }, 'X', store, 3);
  check(!c.isNew, 'record: an equal speed does not beat it');
  const d = submitFastestGoal({ kmh: 121, meters: 27.9, kind: 'shot' }, 'KMIECIK', store, 4);
  const kept = readFastestGoal(store);
  check(d.isNew && d.prev.kmh === 104 && kept.kmh === 121 && kept.meters === 27.9 && kept.name === 'KMIECIK', 'record: a faster goal replaces it (speed, distance, scorer)');
  mem.set(SHOT_RADAR.RECORD_KEY, '{oops');
  check(readFastestGoal(store) === null, 'record: a broken entry reads as none');
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  const e = submitFastestGoal({ kmh: 99, meters: 10, kind: 'shot' }, 'Y', broken);
  check(e.isNew && readFastestGoal(broken) === null, 'record: blocked storage does not throw');
  check(!submitFastestGoal(null, 'Z', store).isNew, 'record: no radar, no record');
}

{
  // strong devices only (scene/richFx.js): the tier from the real WebGL renderer string
  const gl = (renderer) => ({ getExtension: () => null, getParameter: () => renderer, RENDERER: 0x1f01 });
  const fig = () => ({ root: { traverse() {}, userData: {} }, dims: {} });
  const man = () => ({ id: 'red_3', ownedMaterials: [] });
  const lv = { mud: 0.5, grass: 0, snow: 0, upper: 0.2, wet: 1, rev: 7 };
  initPerfTier(gl('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)'));
  check(richFxTier() && richFxOn(), 'devices: a discrete GPU gets the dirt and the ribbon');
  const ctrl = attachKitDirt(man(), fig());
  check(ctrl !== null, 'devices: a strong device dresses a figure for dirt');
  ctrl.set(lv);
  check(ctrl.uniforms.uKdLv.value.x === 0.5 && ctrl.uniforms.uKdMisc.value.x === 1, 'devices: his levels reach the uniforms');
  check(ctrl.uniforms.uKdMisc.value.z === 1, 'devices: strong devices draw the speckles too');
  initPerfTier(gl('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0)'));
  check(!richFxTier() && !richFxOn(), 'devices: an integrated GPU: no dirt, no ribbon');
  check(attachKitDirt(man(), fig()) === null, 'devices: a weak device leaves the figure alone');
  initPerfTier(gl('Google SwiftShader'));
  check(!richFxOn() && attachKitDirt(man(), fig()) === null, 'devices: a software renderer: off');
  initPerfTier(gl('Apple M2'));
  check(richFxOn(), 'devices: back on a strong GPU');
  setRichFxRuntimeOff();
  check(richFxTier() && !richFxOn(), 'devices: a slow frame rate switches them off (the tier stays)');
  check(attachKitDirt(man(), fig()) === null, 'devices: after that no new figure gets dirt');
  ctrl.disable();
  const u = ctrl.uniforms;
  check(u.uKdLv.value.x === 0 && u.uKdMisc.value.x === 0, 'devices: a dirty figure is cleaned when they go off');
  ctrl.set({ ...lv, rev: 8 });
  check(u.uKdLv.value.x === 0, 'devices: and stays clean (new levels are ignored)');
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
