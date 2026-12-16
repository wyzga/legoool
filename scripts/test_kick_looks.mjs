// Kick looks (scene/animLooks.js KICK_LOOKS + scene/playerMesh.js KICKS + game/kickWind.js kickSeq): the engine's
// pass / shot / through ball / lob / clearance each come in several swings, rolled per kick from the engine's
// count of the player's kicks, so a replay and the other screen online show the same one. Checks:
//   - the table: at least 4 looks of a pass and of a shot, 2 of the rest, the first of each is the engine kind
//   - the roll: in [0, 1), the same for the same kick, the next kick lands elsewhere, few kicks repeat the last
//   - the moment: standing favours the side-foot, running the pass in the stride and the strike on the run
//   - a real figure (klocuchFigure.js, a stub canvas): every look plays with no NaN, the kicking boot is ahead of
//     the standing one after the contact, a left-footer swings the other leg, he ends upright with no kick left
//   - the renderer: the engine's kind starts one of its looks, the same kick number gives the same look on two
//     figures of the same player (replay, online), 300 kicks show every look
//   - the engine: kickSeq goes up once per kick, a wound kick (wind-up, then launch) is one kick, the snapshot
//     and the server's copy carry it
//   node scripts/test_kick_looks.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { KICK_LOOKS, KICK_LOOK_FIT, kickLook, kickRoll } from '../src/scene/animLooks.js';
import { setKickVisual, windKick, stepKickWinds, cancelKickWind, kickWindSnapshot, KICK_WIND_TUNING } from '../src/game/kickWind.js';

const noop = () => {};
const ctx2d = new Proxy(
  {},
  {
    get: (t, k) =>
      k in t
        ? t[k]
        : k === 'measureText'
          ? () => ({ width: 10 })
          : k === 'getImageData'
            ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) })
            : typeof k === 'string' && k.startsWith('create')
              ? () => ({ addColorStop: noop })
              : noop,
    set: (t, k, v) => ((t[k] = v), true),
  }
);
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }) };
const { buildKlocuchFigure } = await import('../src/scene/klocuchFigure.js');
const { LegoPlayerVisual } = await import('../src/scene/playerMesh.js');

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const DT = 1 / 60;

// ---- the table --------------------------------------------------------------------------------------------
ok(KICK_LOOKS.pass.length >= 4 && KICK_LOOKS.shot.length >= 4, `a pass has ${KICK_LOOKS.pass.length} looks and a plain shot ${KICK_LOOKS.shot.length} (at least 4 each)`);
ok(Object.values(KICK_LOOKS).every((l) => l.length >= 2), 'every kind with looks has at least 2');
ok(Object.entries(KICK_LOOKS).every(([kind, l]) => l[0][0] === kind), "the first look of each kind is the engine's own");
{
  const all = Object.values(KICK_LOOKS).flatMap((l) => l.map(([look]) => look));
  ok(new Set(all).size === all.length, `no look is listed twice (${all.length} looks)`);
  ok(Object.values(KICK_LOOKS).every((l) => Math.abs(l.reduce((s, [, w]) => s + w, 0) - 1) < 1e-9), 'the shares of each kind add up to 1');
  ok(Object.keys(KICK_LOOK_FIT).every((look) => all.includes(look)), 'every fit is of a listed look');
}

// ---- the roll ---------------------------------------------------------------------------------------------
{
  let inRange = true;
  for (let i = 0; i < 5000; i++) {
    const r = kickRoll(Math.sin(i) * 0.5 + 0.5, i);
    if (!(r >= 0 && r < 1)) inRange = false;
  }
  ok(inRange, 'kickRoll: always in [0, 1)');
  ok(kickRoll(0.37, 12) === kickRoll(0.37, 12) && kickRoll(0.37, 12) !== kickRoll(0.37, 13), 'kickRoll: the same kick rolls the same, the next one differently');
  ok(Number.isFinite(kickRoll(NaN, undefined)) && Number.isFinite(kickRoll(0.2, -5)), 'kickRoll: a bad seed or count still rolls');
  ok(kickLook('volley', 0.4) === 'volley' && kickLook('punt', 0.9) === 'punt', 'a kind without looks is its own look');
  for (const kind of ['pass', 'shot']) {
    let worst = 0;
    for (let s = 0; s < 40; s++) {
      const seed = (s * 0.137) % 1;
      let rep = 0;
      let last = null;
      const N = 300;
      for (let i = 1; i <= N; i++) {
        const look = kickLook(kind, kickRoll(seed, i), { speed: 3.5, power: 0.5 });
        if (look === last) rep++;
        last = look;
      }
      worst = Math.max(worst, rep / N);
    }
    ok(worst < 0.2, `${kind}: at most ${(worst * 100).toFixed(0)}% of kicks repeat the one before (40 players, 300 kicks each)`);
  }
  for (const [kind, list] of Object.entries(KICK_LOOKS)) {
    const seen = new Set();
    for (let i = 0; i < 400; i++) seen.add(kickLook(kind, i / 400, { speed: 3.5, power: 0.5 }));
    ok(seen.size === list.length, `${kind}: every look is reachable (${[...seen].join(', ')})`);
  }
}

// ---- the moment -------------------------------------------------------------------------------------------
const share = (kind, ctx) => {
  const n = {};
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const l = kickLook(kind, i / N, ctx);
    n[l] = (n[l] || 0) + 1 / N;
  }
  return n;
};
{
  const stand = share('pass', { speed: 0, power: 0.3 });
  const run = share('pass', { speed: 7, power: 0.5 });
  ok(stand.pass > 0.35 && stand.pass > (stand.passStride || 0) * 2.5, `standing: the side-foot pass leads (${(stand.pass * 100).toFixed(0)}%, in the stride ${((stand.passStride || 0) * 100).toFixed(0)}%)`);
  ok(run.passStride > 0.35 && run.passStride > run.pass * 1.5, `running: the pass in the stride leads (${(run.passStride * 100).toFixed(0)}%, side-foot ${(run.pass * 100).toFixed(0)}%)`);
  const sStand = share('shot', { speed: 0, power: 0.5 });
  const sRun = share('shot', { speed: 7, power: 0.5 });
  ok((sStand.shotStep || 0) < 0.1 && sRun.shotStep > 0.3, `the strike on the run: ${((sStand.shotStep || 0) * 100).toFixed(0)}% standing, ${(sRun.shotStep * 100).toFixed(0)}% running`);
  ok(Object.values(stand).every((v) => v > 0.03) && Object.keys(stand).length === KICK_LOOKS.pass.length, 'no look is ever ruled out by the moment');
}

// ---- a real figure ----------------------------------------------------------------------------------------
function figure(id = 'p') {
  const fig = buildKlocuchFigure({
    colors: { skin: '#f2c89e', hair: '#2a1810', jersey: '#c8102e', glove: '#1b2028', boot: '#111111', bootStripe: '#ffffff' },
    look: {},
    preset: 'standard',
    height: 2.35,
  });
  return new LegoPlayerVisual({ id, team: 'red', slot: 3, isGK: false, playerData: { name: 'Test' }, modelRoot: fig.root, rigNodes: fig.nodes, modelFacingYawOffset: 0, limbSwingSign: 1, shadowTex: null });
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
function finite(v) {
  v.root.updateMatrixWorld(true);
  let good = true;
  v.root.traverse((o) => {
    const e = o.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) good = false;
  });
  return good;
}
/** How far the right boot is ahead of the left along his facing (+x here). */
function bootLead(v) {
  v.root.updateMatrixWorld(true);
  return v.nodes.ankleR.getWorldPosition(_a).x - v.nodes.ankleL.getWorldPosition(_b).x;
}
const upright = (v) => Math.abs(v.bodyPivot.rotation.x) < 0.25 && Math.abs(v.bodyPivot.rotation.z) < 0.15 && Math.abs(v.bodyPivot.rotation.y) < 0.05;
const WIND = KICK_WIND_TUNING.GROUND_SEC ?? 0.065;
const baseState = (sp) => ({ id: 'p', team: 'red', pos: { x: 0, y: 0, z: 0 }, vel: { x: sp, y: 0, z: 0 }, yaw: Math.PI / 2, speed: sp, animState: sp > 2 ? 'run' : 'idle', stamina: 1 });
/** The engine's side of one kick, frame k (wind-up, launch, the kick timer running out). */
function kickState(kind, power, seq, k, sp = 0) {
  const s = baseState(sp);
  const t = k * DT;
  if (k < 0) return s;
  const wind = Math.max(0, WIND - t);
  const left = WIND + 0.28 - t;
  if (left > 0) Object.assign(s, { kickTimer: left, kickKind: kind, kickPower: power, kickContactIn: wind, kickSeq: seq, animState: 'kick' });
  else s.kickSeq = seq;
  return s;
}
function playKick(v, kind, power, look, { sp = 0, mirror = false } = {}) {
  const match = { phase: 'playing', ball: { pos: { x: 0.9, y: 0.44, z: 0 }, vel: { x: 0, y: 0, z: 0 }, shotInFlight: false }, players: [] };
  const opts = { match, ballPos: match.ball.pos };
  for (let k = -50; k < 0; k++) v.sync(kickState(kind, power, 1, k, sp), DT, opts);
  let bad = false;
  let started = null;
  let lead = -Infinity;
  let lost = false;
  for (let k = 0; k < 28; k++) {
    const t = k * DT - WIND;
    if (t >= 0) {
      match.ball.vel = { x: 20, y: 1, z: 0 };
      match.ball.pos.x = 0.9 + 20 * t;
    }
    v.sync(kickState(kind, power, 1, k, sp), DT, opts);
    if (k === 0 && v._kick) {
      started = { ...v._kick };
      v._kick.kind = look;
      v._kick.mirror = mirror;
    }
    if (k > 0 && k < 20 && !v._kick) lost = true;
    if (!finite(v)) bad = true;
    if (t > 0.02 && t < 0.3) lead = Math.max(lead, (mirror ? -1 : 1) * bootLead(v));
  }
  for (let k = 28; k < 110; k++) v.sync(kickState(kind, power, 1, k, sp), DT, opts);
  return { bad, started, lead, lost };
}
const POWER = { shotPower: 0.92, shotPlaced: 0.15 };
for (const [kind, list] of Object.entries(KICK_LOOKS)) {
  const engineKind = kind.startsWith('shot') ? 'shot' : kind;
  for (const [look] of list) {
    const v = figure();
    const r = playKick(v, engineKind, POWER[kind] ?? 0.6, look, { sp: /Stride|Step/.test(look) ? 6.5 : 0 });
    ok(r.started && r.started.base === kind && list.some(([l]) => l === r.started.kind), `${look}: the engine's ${engineKind} starts a look of ${kind} (${r.started?.kind})`);
    ok(!r.bad && !r.lost, `${look}: plays through with no NaN in the figure`);
    ok(r.lead > 0.25, `${look}: the kicking boot goes through ahead of the standing one (${r.lead.toFixed(2)})`);
    ok(!v._kick && upright(v), `${look}: no kick left, upright again`);
  }
}
{
  const v = figure();
  const r = playKick(v, 'pass', 0.6, 'passDrive', { mirror: true });
  ok(r.lead > 0.25 && !r.bad, `a left-footer swings the left leg (${r.lead.toFixed(2)})`);
}

// ---- the renderer's choice --------------------------------------------------------------------------------
{
  const a = figure('same');
  const b = figure('same');
  const c = figure('other');
  let same = true;
  let differs = false;
  const seen = { pass: new Set(), shot: new Set() };
  const seq = [];
  for (let i = 1; i <= 300; i++) {
    for (const kind of ['pass', 'shot']) {
      const st = { ...baseState(i % 3 === 0 ? 6.5 : 1), kickKind: kind, kickPower: 0.55, kickContactIn: 0.065, kickSeq: i, kickTimer: 0.3 };
      a._startKick(null, st);
      b._startKick(null, st);
      c._startKick(null, st);
      if (a._kick.kind !== b._kick.kind || a._kick.vary.arm !== b._kick.vary.arm) same = false;
      if (a._kick.kind !== c._kick.kind) differs = true;
      seen[kind].add(a._kick.kind);
      if (kind === 'pass') seq.push(a._kick.kind);
    }
  }
  ok(same, 'the same player and kick number: the same look and the same measure on two figures (replay, online)');
  ok(differs, 'another player rolls his own');
  ok(seen.pass.size === KICK_LOOKS.pass.length && seen.shot.size === KICK_LOOKS.shot.length, `300 kicks: all ${seen.pass.size} passes and all ${seen.shot.size} shots turn up`);
  ok(new Set(seq.slice(0, 12)).size >= 3, `the first 12 passes already show ${new Set(seq.slice(0, 12)).size} looks`);
  const v = figure('old');
  const looks = new Set();
  for (let i = 0; i < 60; i++) {
    v._startKick(null, { ...baseState(1), kickKind: 'pass', kickPower: 0.5, kickContactIn: 0.065, kickTimer: 0.3 });
    looks.add(v._kick.kind);
  }
  ok(looks.size >= 3, `without the engine's count (an old server) he still varies (${looks.size} looks)`);
  v._startKick(null, { ...baseState(1), kickKind: 'shot', kickPower: 0.95, kickSeq: 4, kickTimer: 0.3 });
  ok(v._kick.base === 'shotPower' && KICK_LOOKS.shotPower.some(([l]) => l === v._kick.kind), `a hard shot is a look of the power strike (${v._kick.kind})`);
  v._startKick(null, { ...baseState(1), kickKind: 'volley', kickPower: 0.7, kickSeq: 5, kickTimer: 0.3 });
  ok(v._kick.kind === 'volley' && v._kick.base === 'volley', 'a volley keeps its own animation');
  const vr = v._kick.vary;
  ok(vr.arm >= 0.86 && vr.arm <= 1.16 && vr.coil >= 0.9 && vr.coil <= 1.1 && Math.abs(vr.lean) <= 0.04, 'the measure of a kick stays small (arms 0.86–1.16, coil 0.9–1.1, lean ±0.04)');
}

// ---- the engine's count -----------------------------------------------------------------------------------
{
  const p = { id: 'a', hasBall: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: 0 };
  setKickVisual(p, 'pass', 0.5);
  setKickVisual(p, 'shot', 0.7);
  ok(p.kickSeq === 2, 'two kicks: the count is 2');
  const launched = [];
  const engine = {
    phase: 'playing',
    clockSec: 0,
    ball: { ownerId: 'a', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } },
    players: [p],
    _go(...args) {
      launched.push(args);
      setKickVisual(p, 'pass', 0.6);
    },
    _fail() {},
  };
  const wound = windKick(engine, p, '_go', [{}], { kind: 'pass', dur: 0.065, power: 0.6 });
  ok(wound && p.kickSeq === 3 && kickWindSnapshot(p).kickSeq === 3 && kickWindSnapshot(p).kickContactIn > 0, 'a wind-up counts the kick at once (3) and the snapshot carries it');
  for (let i = 0; i < 12 && p.kickWind; i++) {
    engine.clockSec += DT;
    stepKickWinds(engine, DT);
  }
  ok(launched.length === 1 && p.kickSeq === 3, 'its launch is the same kick (still 3)');
  setKickVisual(p, 'pass', 0.5);
  ok(p.kickSeq === 4, 'the next kick is 4');
  windKick(engine, p, '_go', [{}], { kind: 'pass', dur: 0.065, power: 0.6 });
  cancelKickWind(p);
  setKickVisual(p, 'pass', 0.5);
  ok(p.kickSeq === 6, 'a wind-up called off was a kick of its own (5), the one after is 6');
  windKick(engine, p, '_fail', [{}], { kind: 'pass', dur: 0.065, power: 0.6 });
  for (let i = 0; i < 12 && p.kickWind; i++) {
    engine.clockSec += DT;
    stepKickWinds(engine, DT);
  }
  setKickVisual(p, 'pass', 0.5);
  ok(p.kickSeq === 8, 'a launch that gave up does not hold the count (7, then 8)');
  const room = fs.readFileSync(new URL('../server/room.js', import.meta.url), 'utf8');
  ok(/kickSeq:\s*p\.kickSeq/.test(room), "the server's snapshot sends kickSeq");
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
