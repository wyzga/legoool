// PUŚĆ! (src/game/letItRun.js) and ZAMACH-ZMYŁKA (src/game/skillMoves.js startFakeShot) through the real
// MatchEngine, headless, with the human's input as it travels online (RemoteInput edges / holds). Staged
// situations, asserts, a summary; exits 1 on a failure. Deterministic per seed (seeded Math.random).
//
//   node scripts/sim_dummy_fake.mjs [trials=40] [seed=1]
import { MatchEngine } from '../src/game/matchEngine.js';
import {
  RemoteInput,
  HOLD_SHOOT,
  HOLD_FINESSE,
  EDGE_SHOOT_PRESS,
  EDGE_SHOOT_RELEASE,
  EDGE_PASS_PRESS,
  EDGE_SKILL_PRESS,
} from '../src/game/remoteInput.js';
import { LET_RUN_TUNING, letRunArrival } from '../src/game/letItRun.js';
import { SKILL_MOVE_TUNING } from '../src/game/skillMoves.js';

const TRIALS = Number(process.argv[2]) || 40;
const SEED = Number(process.argv[3]) || 1;
let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let failures = 0;
const check = (ok, msg) => {
  if (!ok) {
    failures++;
    console.log(`FAIL  ${msg}`);
  }
};
const DT = 1 / 60;

function makeMatch() {
  const inp = new RemoteInput();
  const events = [];
  const engine = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  for (let i = 0; i < 200 && engine.phase !== 'playing'; i++) engine.update(DT);
  return { engine, inp, events };
}

const byId = (engine, id) => engine.players.find((p) => p.id === id);

/** Everybody to a spot (unlisted players far away on their own half), the ball at `owner`'s feet. */
function stage(engine, spots, owner) {
  engine.phase = 'playing';
  engine.setPiece = null;
  for (const p of engine.players) {
    const sp = spots[p.id];
    const far = p.team === 'red' ? { x: -24, z: p.isGK ? 0 : -15 + p.slotIdx * 1 } : { x: p.isGK ? 28 : 24, z: 15 };
    const at = sp || (p.isGK ? { x: p.team === 'red' ? -28 : 28, z: 0 } : far);
    p.pos.x = at.x;
    p.pos.z = at.z;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.stunTimer = 0;
    p.tackleTimer = 0;
    p.tackleCooldown = 0;
    p.stamina = 1;
    p.yaw = at.yaw ?? (p.team === 'red' ? Math.PI / 2 : -Math.PI / 2);
  }
  // spread the parked ones so they do not stack
  let k = 0;
  for (const p of engine.players) if (!spots[p.id] && !p.isGK) p.pos.z = (p.team === 'red' ? -16 : 16) + (k++ % 3) * 2;
  engine._giveBallTo(owner);
  engine._setControlled(owner.id, 'red');
}

function frame(inp, { hold = 0, edge = 0, mx = 0, mz = 0 } = {}) {
  inp.applyPacket({ mx, mz, mag: mx || mz ? 1 : 0, hold, edge });
}

/** Run until an event of this type shows up (the strike winds up first: kickWind.js), at most maxF frames. */
function runUntilEvent(engine, inp, events, type, maxF = 60, hold = 0) {
  for (let f = 0; f < maxF; f++) {
    if (events.some((e) => e.type === type)) return true;
    frame(inp, { hold });
    engine.update(DT);
  }
  return events.some((e) => e.type === type);
}

// ---------------------------------------------------------------------------------------------------
// 1. PUŚĆ!: a ground pass to B, C free on its line 9 m behind him, D marking B
const dummy = { tries: 0, ok: 0, partnerGot: 0, dummyTouched: 0, beat: 0, control: 0, noPressB: 0, early: 0 };
for (let i = 0; i < TRIALS; i++) {
  for (const mode of ['press', 'none', 'early']) {
    const { engine, inp, events } = makeMatch();
    const A = byId(engine, 'red_3');
    const B = byId(engine, 'red_5');
    const C = byId(engine, 'red_4');
    const D = byId(engine, 'blue_2');
    const jz = (i % 5) * 0.3 - 0.6;
    stage(engine, { red_3: { x: -12, z: jz }, red_5: { x: 0, z: 0 }, red_4: { x: 9, z: 0.6 + jz * 0.5 }, blue_2: { x: 1.6, z: 1.7 } }, A);
    engine._firePass('pass', A, B, { accuracy: 1 });
    runUntilEvent(engine, inp, events, 'pass');
    check(engine.ball.passTargetId === B.id && engine.controlledIds.red === B.id, `#${i} ${mode}: the pass is B's, B controlled`);
    let pressed = false;
    let bTouched = false;
    for (let f = 0; f < 240; f++) {
      const arr = letRunArrival(engine.ball, B);
      let edge = 0;
      if (!pressed && arr) {
        if (mode === 'press' && arr.eta <= LET_RUN_TUNING.WINDOW_SEC * 0.6) edge = EDGE_SKILL_PRESS;
        if (mode === 'early' && arr.eta > LET_RUN_TUNING.WINDOW_SEC + 0.25 && arr.eta < LET_RUN_TUNING.WINDOW_SEC + 0.4) edge = EDGE_SKILL_PRESS;
        if (edge) pressed = true;
      }
      frame(inp, { edge });
      engine.update(DT);
      if (engine.ball.ownerId === B.id) bTouched = true;
      if (engine.ball.ownerId) break;
    }
    const ev = events.find((e) => e.type === 'dummy');
    if (mode === 'press') {
      dummy.tries++;
      if (ev) dummy.ok++;
      if (ev?.beatId) dummy.beat++;
      if (engine.ball.ownerId === C.id) dummy.partnerGot++;
      else if (process.env.DBG) console.log("owner", engine.ball.ownerId, "ball", engine.ball.pos.x.toFixed(1), engine.ball.pos.z.toFixed(1), "C", C.pos.x.toFixed(1), C.pos.z.toFixed(1), "ctrl", engine.controlledIds.red);
      if (bTouched) dummy.dummyTouched++;
      if (engine.controlledIds.red === C.id) dummy.control++;
      check(Boolean(ev) && ev.partnerId === C.id, `#${i} press in the window: dummy to C (${ev ? ev.partnerId : 'none'})`);
      check(!bTouched, `#${i} press: B never takes it`);
    } else if (mode === 'none') {
      if (engine.ball.ownerId === B.id) dummy.noPressB++;
      check(!ev, `#${i} no press: no dummy`);
    } else {
      if (ev) dummy.early++;
      check(!ev, `#${i} press too early (${(LET_RUN_TUNING.WINDOW_SEC + 0.3).toFixed(2)} s out): no dummy`);
    }
  }
}
// no partner on the line: the press does nothing
{
  const { engine, inp, events } = makeMatch();
  const A = byId(engine, 'red_3');
  const B = byId(engine, 'red_5');
  stage(engine, { red_3: { x: -12, z: 0 }, red_5: { x: 0, z: 0 }, red_4: { x: 2, z: 12 } }, A);
  engine._firePass('pass', A, B, { accuracy: 1 });
  runUntilEvent(engine, inp, events, 'pass');
  let pressed = false;
  for (let f = 0; f < 240 && !engine.ball.ownerId; f++) {
    const arr = letRunArrival(engine.ball, B);
    const edge = !pressed && arr && arr.eta <= 0.2 ? EDGE_SKILL_PRESS : 0;
    if (edge) pressed = true;
    frame(inp, { edge });
    engine.update(DT);
  }
  check(pressed && !events.some((e) => e.type === 'dummy') && engine.ball.ownerId === B.id, 'no man on the line: press ignored, B controls it');
}

// ---------------------------------------------------------------------------------------------------
// 2. ZAMACH-ZMYŁKA: shot charged at the edge of the box, a blocker 3 m in front, the keeper on his line
const fake = { tries: 0, ok: 0, keptBall: 0, beat: 0, gk: 0, shotsAfter: 0, relock: 0, passNoAud: 0, passLate: 0, passFinesse: 0 };
for (let i = 0; i < TRIALS; i++) {
  const { engine, inp, events } = makeMatch();
  const P = byId(engine, 'red_5');
  const dz = (i % 3) - 1;
  const px = i % 2 ? 20.5 : 16; // every other one close enough for the keeper to bite too
  stage(engine, { red_5: { x: px, z: dz }, blue_1: { x: px + 3.2, z: dz + 0.4, yaw: -Math.PI / 2 } }, P);
  const startStamina = P.stamina;
  // shoot pressed and held, pass at 0.2 s
  frame(inp, { hold: HOLD_SHOOT, edge: EDGE_SHOOT_PRESS });
  engine.update(DT);
  for (let f = 0; f < 11; f++) {
    frame(inp, { hold: HOLD_SHOOT });
    engine.update(DT);
  }
  frame(inp, { hold: HOLD_SHOOT, edge: EDGE_PASS_PRESS, mz: i % 2 ? 1 : 0 });
  engine.update(DT);
  fake.tries++;
  const ev = events.find((e) => e.type === 'skill_move' && e.kind === 'fakeshot');
  if (ev) fake.ok++;
  if (ev?.blockerId) fake.beat++;
  if (ev?.gkId) fake.gk++;
  check(Boolean(ev), `#${i} pass in the charge with a blocker: fake shot`);
  check(!events.some((e) => e.type === 'shot' || e.type === 'pass'), `#${i} fake: no shot, no pass`);
  check(P.skillMove?.kind === 'fakeshot', `#${i} fake: the skill move runs`);
  check(P.stamina < startStamina, `#${i} fake: stamina paid`);
  // shoot still held for 0.6 s: no new charge, no shot
  for (let f = 0; f < 36; f++) {
    frame(inp, { hold: HOLD_SHOOT });
    engine.update(DT);
  }
  if (engine._charge.red.charging) fake.relock++;
  check(!engine._charge.red.charging && !events.some((e) => e.type === 'shot'), `#${i} held shoot after the fake does not re-charge`);
  if (P.hasBall) fake.keptBall++;
  // let go, press again, release: a real shot
  frame(inp, { hold: 0, edge: EDGE_SHOOT_RELEASE });
  engine.update(DT);
  if (P.hasBall) {
    frame(inp, { hold: HOLD_SHOOT, edge: EDGE_SHOOT_PRESS });
    engine.update(DT);
    for (let f = 0; f < 10; f++) {
      frame(inp, { hold: HOLD_SHOOT });
      engine.update(DT);
    }
    frame(inp, { hold: 0, edge: EDGE_SHOOT_RELEASE });
    engine.update(DT);
    if (runUntilEvent(engine, inp, events, 'shot')) fake.shotsAfter++;
  }
}
// nobody near: still a fake (nobody to buy it); a late press / a finesse shot -> the pass as before, and the
// shoot button still held then is not the receiver's first-time shot
for (const kind of ['noAudience', 'late', 'finesse']) {
  for (let i = 0; i < 10; i++) {
    const { engine, inp, events } = makeMatch();
    const P = byId(engine, 'red_5');
    const spots = { red_5: { x: kind === 'noAudience' ? -2 : 16, z: 0 }, red_4: { x: kind === 'noAudience' ? -2 : 16, z: 8 } };
    if (kind !== 'noAudience') spots.blue_1 = { x: 19.2, z: 0.4, yaw: -Math.PI / 2 };
    stage(engine, spots, P);
    const hold = HOLD_SHOOT | (kind === 'finesse' ? HOLD_FINESSE : 0);
    frame(inp, { hold, edge: EDGE_SHOOT_PRESS });
    engine.update(DT);
    const wait = kind === 'late' ? Math.ceil((SKILL_MOVE_TUNING.FAKE_SHOT_WINDOW + 0.1) / DT) : 8;
    for (let f = 0; f < wait; f++) {
      frame(inp, { hold });
      engine.update(DT);
    }
    if (!P.hasBall) {
      fake.lostFirst = (fake.lostFirst || 0) + 1; // the blocker took it off him while he wound up: no test
      continue;
    }
    frame(inp, { hold, edge: EDGE_PASS_PRESS, mz: 1 });
    engine.update(DT);
    if (kind !== 'noAudience') runUntilEvent(engine, inp, events, 'pass', 40, hold);
    const faked = events.some((e) => e.type === 'skill_move' && e.kind === 'fakeshot');
    const passed = events.some((e) => e.type === 'pass');
    if (kind === 'noAudience') {
      const ev = events.find((e) => e.type === 'skill_move' && e.kind === 'fakeshot');
      check(Boolean(ev) && !passed && !ev.beatId, `noAudience #${i}: a fake, nobody fooled, no pass (faked ${faked}, passed ${passed})`);
      if (ev && !passed) fake.passNoAud++;
      continue;
    }
    check(!faked && passed, `${kind} #${i}: a pass, no fake (faked ${faked}, passed ${passed})`);
    if (!faked && passed) fake[kind === 'late' ? 'passLate' : 'passFinesse']++;
    // the button still held, then let go: the receiver must not strike it first time
    const n0 = events.length;
    for (let f = 0; f < Math.round(0.5 / DT); f++) {
      frame(inp, { hold });
      engine.update(DT);
    }
    frame(inp, { hold: 0, edge: EDGE_SHOOT_RELEASE });
    engine.update(DT);
    for (let f = 0; f < Math.round(1.5 / DT); f++) {
      frame(inp, { hold: 0 });
      engine.update(DT);
    }
    const shotAfter = events.slice(n0).some((e) => e.type === 'shot' && e.team === 'red');
    check(!shotAfter, `${kind} #${i}: no first-time shot by the receiver from the held button`);
    if (shotAfter) fake.carried = (fake.carried || 0) + 1;
  }
}

console.log(
  `PUŚĆ x${dummy.tries}: dummy ${dummy.ok}, partner got it ${dummy.partnerGot}, control to partner ${dummy.control}, ` +
    `dummy touched ${dummy.dummyTouched}, marker bought it ${dummy.beat}; no press -> B got it ${dummy.noPressB}/${TRIALS}; too early -> dummy ${dummy.early}`
);
console.log(
  `ZAMACH-ZMYŁKA x${fake.tries}: fake ${fake.ok}, blocker down ${fake.beat}, keeper rooted ${fake.gk}, kept the ball ${fake.keptBall}, ` +
    `re-charged while held ${fake.relock}, real shot afterwards ${fake.shotsAfter}; nobody near -> fake ${fake.passNoAud}/10; controls -> pass: late ${fake.passLate}/10, finesse ${fake.passFinesse}/10 (lost it before the press: ${fake.lostFirst || 0}), receiver shot from the held button ${fake.carried || 0}`
);
console.log(failures ? `${failures} check(s) FAILED` : 'all checks passed');
process.exit(failures ? 1 : 0);
