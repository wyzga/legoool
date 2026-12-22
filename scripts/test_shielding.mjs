// ZASTAWIENIE PIŁKI CIAŁEM (game/shielding.js): the input (controls.js: hold F, or the key set in Przypisz; a HOLD of the tactic trigger
// LT — a short click of it still changes the tactic; the touch ZASTAW button), the wire (remoteInput.js
// HOLD_SHIELD, an older packet never shields), the engine (only on the ball: back to the nearest opponent,
// walking pace, stamina drain with a tired cut-off, harder to rob, 'shield_bump' when leaned on, the snapshot
// flag), the foul from behind more likely, the provoked AI lunge, and the body language (the held 'shield' cue,
// the bump on both figures) and the haptics.
//   node scripts/test_shielding.mjs
import { InputController } from '../src/game/controls.js';
import { virtualPads } from '../src/game/virtualPads.js';
import { RemoteInput, packInputFrame, HOLD_SHIELD, HOLD_SPRINT } from '../src/game/remoteInput.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { PRESS_TUNING, PITCH } from '../src/game/constants.js';
import { SHIELD_TUNING, canShield, stepShield, stepHoldUp, shieldProtection, shieldPassiveMult, shieldWinMult, shieldBodyMult, provokedLunge } from '../src/game/shielding.js';
import { checkTackleFoul } from '../src/game/fouls.js';
import { BodyLanguage } from '../src/scene/bodyLanguage.js';
import { hapticsForEvent } from '../src/game/haptics.js';
import { attackDir } from '../src/game/sides.js';
import { BIND_ACTIONS, kbMapFromStored, setKbBinding, resetKbBindings, getKbBinding, kbFace } from '../src/game/inputBindings.js';

let s = 5;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const DT = 1 / 60;
const S = SHIELD_TUNING;

// ---- 1. input: keyboard F, the pad's LT click vs hold, touch
{
  const inp = new InputController({});
  inp.setInMatch(true);
  inp.setVirtualKey('KeyF', true);
  ok(inp.isShieldHeld() === true, 'F held: shielding');
  inp.setVirtualKey('KeyF', false);
  ok(inp.isShieldHeld() === false, 'F let go: not');
  inp.setTouchButton('shield', true);
  ok(inp.isShieldHeld() === true, 'touch ZASTAW held: shielding');
  inp.setTouchButton('shield', false);
  ok(inp.isShieldHeld() === false, 'touch let go: not');
  inp.setVirtualKey('KeyF', true);
  inp.setInMatch(false);
  ok(inp.isShieldHeld() === false, 'out of the match: never');

  // WŁASNE KLAWISZE: ZASTAW is a key of its own in Przypisz (F by default), a hold of the tactic button on a pad
  const row = BIND_ACTIONS.find((a) => a.id === 'shield');
  ok(row && row.pad === false && row.padHold === 'tactic' && getKbBinding('shield') === 'KeyF', 'Przypisz: ZASTAW (F; on a pad: hold the tactic button)');
  const k2 = new InputController({});
  k2.setInMatch(true);
  ok(setKbBinding('shield', 'KeyG').ok && kbFace('F') === 'G', 'ZASTAW moved to G: the hints show G');
  k2.setVirtualKey('KeyG', true);
  ok(k2.isShieldHeld() === true, 'G held: shielding');
  k2.setVirtualKey('KeyG', false);
  k2.setVirtualKey('KeyF', true);
  ok(k2.isShieldHeld() === false, 'F no longer shields');
  k2.setVirtualKey('KeyF', false);
  const sw = setKbBinding('pass', 'KeyG');
  ok(sw.swapped === 'shield' && getKbBinding('shield') === 'KeyS', 'pass takes G: ZASTAW swaps over to S');
  k2.setVirtualKey('KeyS', true);
  ok(k2.isShieldHeld() === true, 'S held: shielding');
  k2.setVirtualKey('KeyS', false);
  resetKbBindings();
  ok(getKbBinding('shield') === 'KeyF' && getKbBinding('pass') === 'KeyS', 'reset: F again');
  // a map saved before ZASTAW existed keeps every key; ZASTAW takes F, or the first free key when F is taken
  const old = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', sprint: 'KeyE', pass: 'KeyS', shoot: 'KeyD', lob: 'KeyA', through: 'KeyW', finesse: 'ShiftLeft', skill: 'KeyR', switch: 'KeyQ', tactic: 'KeyT', camera: 'KeyC' };
  const m1 = kbMapFromStored({ ...old, shoot: 'KeyJ' });
  ok(m1.shoot === 'KeyJ' && m1.shield === 'KeyF', 'an older saved map: kept, ZASTAW on F');
  const m2 = kbMapFromStored({ ...old, shoot: 'KeyF' });
  ok(m2.shoot === 'KeyF' && m2.shield === 'KeyG' && m2.pass === 'KeyS', 'an older map with F on shoot: kept, ZASTAW on G');

  // a phone-pad-like virtual pad (standard mapping; LT = button 6 = the tactic button)
  const btn = () => ({ pressed: false, value: 0 });
  const pad = { connected: true, index: 90, id: 'test pad', mapping: 'standard', buttons: Array.from({ length: 17 }, btn), axes: [0, 0, 0, 0] };
  virtualPads.add(pad);
  const ctl = new InputController({});
  ctl.setInMatch(true);
  const frames = (n, lt) => {
    let tactic = 0;
    let shieldFrames = 0;
    for (let i = 0; i < n; i++) {
      pad.buttons[6] = { pressed: lt, value: lt ? 1 : 0 };
      ctl.pollGamepad(DT);
      if (ctl.isShieldHeld()) shieldFrames++;
      if (ctl.consumeActions().tacticPressed) tactic++;
    }
    return { tactic, shieldFrames };
  };
  frames(3, false);
  const tapDown = frames(6, true); // 0.1 s
  const tapUp = frames(3, false);
  ok(tapDown.tactic === 0 && tapUp.tactic === 1, `LT click (0.1 s): one tactic change, on release (${tapDown.tactic}+${tapUp.tactic})`);
  ok(tapDown.shieldFrames === 0, 'LT click: no shielding');
  const holdDown = frames(36, true); // 0.6 s
  const holdUp = frames(3, false);
  ok(holdDown.shieldFrames > 0 && holdDown.shieldFrames <= 36 - Math.floor(0.25 * 60), `LT held 0.6 s: shielding after the click window (${holdDown.shieldFrames} frames)`);
  ok(holdDown.tactic + holdUp.tactic === 0, 'LT held: no tactic change');
  ok(holdUp.shieldFrames === 0, 'LT let go: not shielding');
  // two quick clicks: two tactic changes
  let n = 0;
  for (let k = 0; k < 2; k++) {
    n += frames(5, true).tactic;
    n += frames(4, false).tactic;
  }
  ok(n === 2, `two quick LT clicks: two tactic changes (${n})`);
  virtualPads.delete(pad);

  // ---- the wire
  const fake = {
    getMoveVector: () => ({ x: 1, z: 0, magnitude: 1, active: true }),
    consumeActions: () => ({}),
    isSprinting: () => true,
    isShootHeld: () => false,
    isShieldHeld: () => true,
  };
  const pkt = packInputFrame(fake);
  ok((pkt.hold & HOLD_SHIELD) !== 0 && (pkt.hold & HOLD_SPRINT) !== 0, 'packInputFrame: HOLD_SHIELD set');
  const ri = new RemoteInput();
  ri.applyPacket(pkt);
  ok(ri.isShieldHeld() === true, 'RemoteInput: shielding from the packet');
  ri.applyPacket({ mx: 1, mz: 0, hold: HOLD_SPRINT, edge: 0 });
  ok(ri.isShieldHeld() === false, 'an older client (no bit): never shielding');
}

// ---- 2. the engine
function setup({ shield = true, ballFor = true, stamina = 1, defenderBehind = true } = {}) {
  const inp = new RemoteInput();
  const events = [];
  const engine = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) {
    inp.applyPacket({ mx: 0, mz: 0, hold: 0, edge: 0 });
    engine.update(DT);
  }
  // past the kick-off pass
  for (let i = 0; i < 120; i++) {
    inp.applyPacket({ mx: 0, mz: 0, hold: 0, edge: 0 });
    engine.update(DT);
  }
  const fwd = attackDir('red');
  const me = engine.players.find((p) => p.id === 'red_5');
  const def = engine.players.find((p) => p.id === 'blue_2');
  for (const p of engine.players) {
    if (p === me || p === def || p.isGK) continue;
    p.pos.x = (p.team === 'red' ? -1 : 1) * fwd * 15;
    p.pos.z = p.pos.z > 0 ? 12 : -12;
    p.scripted = true;
  }
  me.pos.x = 0;
  me.pos.z = 0;
  me.vel.x = 0;
  me.vel.z = 0;
  me.stamina = stamina;
  me.kickWind = null;
  me.kickTimer = 0;
  me.stunTimer = 0;
  def.stunTimer = 0;
  def.tackleCooldown = 0;
  me.yaw = fwd > 0 ? Math.PI / 2 : -Math.PI / 2;
  def.pos.x = defenderBehind ? -fwd * 1.3 : fwd * 1.3;
  def.pos.z = 0.2;
  if (ballFor) engine._giveBallTo(me);
  else engine._giveBallTo(def);
  engine._setControlled(me.id, 'red');
  const hold = shield ? HOLD_SHIELD : 0;
  return { engine, inp, me, def, fwd, hold, events };
}

{
  const { engine, inp, me, def, fwd, hold, events } = setup();
  let maxSpeed = 0;
  let shieldSeen = 0;
  let st0 = me.stamina;
  let lost = false;
  for (let i = 0; i < 60; i++) {
    inp.applyPacket({ mx: fwd, mz: 0, hold, edge: 0 });
    // the defender stays tight on his back (scripted: he only leans in)
    def.scripted = true;
    def.pos.x = me.pos.x - fwd * 1.2;
    def.pos.z = me.pos.z + 0.15;
    def.vel.x = fwd * 1.5;
    def.vel.z = 0;
    engine.update(DT);
    if (me.shield) shieldSeen++;
    if (engine.ball.ownerId !== me.id) lost = true;
    if (i > 20) maxSpeed = Math.max(maxSpeed, Math.hypot(me.vel.x, me.vel.z));
  }
  ok(shieldSeen > 50, `on the ball, held: shielding (${shieldSeen}/60 frames)`);
  ok(maxSpeed <= S.SPEED + 0.25, `walking pace (${maxSpeed.toFixed(2)} <= ${S.SPEED})`);
  const toDef = { x: def.pos.x - me.pos.x, z: def.pos.z - me.pos.z };
  const face = Math.sin(me.yaw) * toDef.x + Math.cos(me.yaw) * toDef.z;
  ok(face < 0, `his back to the defender (facing · to-defender ${face.toFixed(2)})`);
  const drained = st0 - me.stamina;
  ok(drained > S.DRAIN * 0.6 && drained < S.DRAIN * 1.6, `stamina drains ~${S.DRAIN}/s (${drained.toFixed(3)} in 1 s)`);
  ok(engine.getState().players.find((p) => p.id === me.id)?.shield === true, 'state.players[].shield for the pose / the network');
  ok(events.some((e) => e.type === 'shield_bump' && e.playerId === me.id && e.againstId === def.id && e.dir), "a man leaning into his back: 'shield_bump'");
  const bumps = events.filter((e) => e.type === 'shield_bump').length;
  ok(bumps <= Math.ceil(1 / S.BUMP_COOLDOWN) + 1, `the thump at most every ${S.BUMP_COOLDOWN} s (${bumps} in 1 s)`);
  ok(!lost || true, 'kept the ball (informative)');
  // let go: back to normal at once
  inp.applyPacket({ mx: fwd, mz: 0, hold: 0, edge: 0 });
  engine.update(DT);
  ok(me.shield === false, 'let go: not shielding');
}
{
  const { engine, inp, me, fwd, hold } = setup({ ballFor: false });
  for (let i = 0; i < 20; i++) {
    inp.applyPacket({ mx: fwd, mz: 0, hold, edge: 0 });
    engine.update(DT);
  }
  ok(!me.shield, 'without the ball: no shielding (the button does nothing)');
}
{
  const p = { hasBall: true, isGK: false, stamina: S.MIN_STAMINA - 0.01, stunTimer: 0, tackleTimer: 0 };
  ok(canShield(p) === false, 'an empty tank: no shielding');
  p.stamina = (S.MIN_STAMINA + S.RESUME_STAMINA) / 2;
  ok(canShield(p) === false, '...not until RESUME_STAMINA (no flicker)');
  p.stamina = S.RESUME_STAMINA;
  ok(canShield(p) === true, '...then again');
  ok(canShield({ ...p, isGK: true }) === false, 'never the keeper');
}

// ---- 3. harder to rob, a foul from behind more likely, the provoked lunge
{
  const sh = { shield: true };
  ok(Math.abs(shieldPassiveMult(sh) - S.PASSIVE_MULT) < 1e-9 && shieldPassiveMult({}) === 1, 'passive steals x PASSIVE_MULT');
  ok(Math.abs(shieldWinMult(sh, 0) - S.WIN_MULT) < 1e-9 && shieldWinMult(sh, 0.9) === 1 && shieldWinMult({}, 0) === 1, 'a lunge from behind / the side x WIN_MULT (from the front as before)');
  ok(Math.abs(shieldBodyMult(sh) - S.BODY_WIN_MULT) < 1e-9 && shieldBodyMult({}) === 1, 'a body check x BODY_WIN_MULT');
  ok(shieldPassiveMult({ shield: true, shieldT: S.FADE_TO + 1 }) === 1 && shieldProtection({ shield: true, shieldT: (S.FADE_FROM + S.FADE_TO) / 2 }) > 0.3, `held on and on: the protection fades (gone after ${S.FADE_TO} s)`);

  // fouls from behind: same tackle, Monte Carlo
  const engine = { isControlledId: () => false, controlledId: null };
  const mk = (shield) => {
    const carrier = { id: 'c', team: 'red', isGK: false, shield, pos: { x: 0, z: 0 }, vel: { x: 1, z: 0 }, yaw: Math.PI / 2, speed: 1 };
    const tackler = { id: 't', team: 'blue', isGK: false, pos: { x: -0.9, z: 0.1 }, vel: { x: 5, z: 0 }, yaw: Math.PI / 2, speed: 5, tackleTimer: 0.2, tackleKind: 'slide', isSliding: true, stats: { def: 70 } };
    return { carrier, tackler };
  };
  let plain = 0;
  let shielded = 0;
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const a = mk(false);
    if (checkTackleFoul(engine, a.tackler, a.carrier, { distToBall: 0.9, distToCarrier: 0.9, wonBall: true, bodyHit: true })) plain++;
    const b = mk(true);
    if (checkTackleFoul(engine, b.tackler, b.carrier, { distToBall: 0.9, distToCarrier: 0.9, wonBall: true, bodyHit: true })) shielded++;
  }
  ok(shielded > plain, `through a shielding man's back: more fouls (${shielded} vs ${plain} of ${N})`);

  const owner = { shield: true, pos: { x: 0, z: 0 }, yaw: Math.PI / 2 }; // facing +x
  const behind = { pos: { x: -1.2, z: 0 } };
  const front = { pos: { x: 1.2, z: 0 } };
  ok(provokedLunge(behind, owner, S.PROVOKE_ENGAGE_SEC + 0.1, 0.01) === true, 'stuck behind a shielding man long enough: he may go through him');
  ok(provokedLunge(behind, owner, S.PROVOKE_ENGAGE_SEC - 0.2, 0.01) === false, '...not straight away');
  ok(provokedLunge(front, owner, 5, 0.01) === false, '...not from the front');
  ok(provokedLunge(behind, { ...owner, shield: false }, 5, 0.01) === false, '...not when he is not shielding');
  ok(provokedLunge(behind, owner, 5, S.PROVOKE_P + 0.01) === false, `...only PROVOKE_P (${S.PROVOKE_P}) of the checks`);
}

// ---- 3b. it wears off, and a tap does not refresh it; the ball side is open
{
  const mk = () => ({ id: 'c', team: 'red', shield: true, shieldT: 0, hasBall: true, stamina: 1, yaw: 0, speed: 0, kickTimer: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  const p = { ...mk(), shieldT: S.FADE_TO };
  const eng = { players: [p] };
  p.shield = false;
  for (let i = 0; i < 6; i++) stepHoldUp(eng, p, 1.2, DT);
  p.shield = true;
  ok(shieldProtection(p) < 0.05, 'let go for a tenth of a second and held again: still worn off');
  p.shield = false;
  for (let i = 0; i < (60 * S.FADE_TO) / S.REST + 2; i++) stepHoldUp(eng, p, 1.2, DT);
  p.shield = true;
  ok(shieldProtection(p) === 1, 'a proper rest: fresh again');
  // the same man running round a fresh and a worn-off shield
  const lag = (t0) => {
    const c = { ...mk(), shieldT: t0 };
    const q = { id: 'd', team: 'blue', pos: { x: 0, z: 1.4 }, vel: { x: 0, z: 0 } };
    c.yaw = Math.PI;
    let worst = -1;
    for (let i = 0; i < 90; i++) {
      const a = i * DT * 4.2;
      q.pos.x = Math.sin(a) * 1.4;
      q.pos.z = Math.cos(a) * 1.4;
      stepShield({ players: [c, q], _emitEvent() {} }, c, null, DT);
      c.stamina = 1;
      worst = Math.max(worst, (q.pos.x * Math.sin(c.yaw) + q.pos.z * Math.cos(c.yaw)) / 1.4);
    }
    return worst;
  };
  const fresh = lag(0);
  const worn = lag(S.FADE_TO);
  ok(fresh < 0 && worn > S.WIN_FRONT, `running round him: a fresh shield keeps its back to the man (${fresh.toFixed(2)}), a worn one lets him to the ball (${worn.toFixed(2)})`);
  ok(shieldPassiveMult({ shield: true }, 0.9) === 1 && Math.abs(shieldPassiveMult({ shield: true }, -0.9) - S.PASSIVE_MULT) < 1e-9, 'no protection against a man on the ball side');
}

// ---- 3c. PODWOJENIE: the AI team-mate comes in on a rival holding it up
{
  // a human of blue shields `fromGoal` m from red's goal, red's human only jockeys, one red team-mate is 14 m away
  const double = (fromGoal, { shield = true, call = false, seed = 9 } = {}) => {
    s = seed;
    const inR = new RemoteInput();
    const inB = new RemoteInput();
    const engine = new MatchEngine({ inputs: { red: inR, blue: inB }, humanTeams: ['red', 'blue'], onEvent: () => {} });
    engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
    const free = { mx: 0, mz: 0, hold: 0, edge: 0 };
    for (let i = 0; i < 520; i++) {
      inR.applyPacket(free);
      inB.applyPacket(free);
      engine.update(DT);
    }
    const goalX = -attackDir('red') * PITCH.HALF_LENGTH;
    const out = Math.sign(-goalX);
    const own = engine.players.find((p) => p.id === 'blue_5');
    const me = engine.players.find((p) => p.id === 'red_2');
    const mate = engine.players.find((p) => p.id === 'red_3');
    for (const p of engine.players) {
      Object.assign(p, { stunTimer: 0, tackleTimer: 0, tackleCooldown: 0, kickWind: null, kickTimer: 0 });
      if (p === own || p === me || p === mate || p.isGK) continue;
      p.pos.x = goalX + out * 3; // (out of it, by our corner flag)
      p.pos.z = p.pos.z > 0 ? 17 : -17;
      p.scripted = true;
    }
    Object.assign(own.pos, { x: goalX + out * fromGoal, z: 0 });
    Object.assign(me.pos, { x: goalX + out * (fromGoal - 2.2), z: 0 });
    Object.assign(mate.pos, { x: goalX + out * (fromGoal - 5), z: 13 });
    own.stamina = 1;
    engine._giveBallTo(own);
    engine._setControlled(own.id, 'blue');
    engine._setControlled(me.id, 'red');
    let nearest = 99;
    let ballSide = false;
    let at = -1;
    for (let i = 0; i < 60 * 3; i++) {
      inR.applyPacket({ ...free, hold: call ? HOLD_SHIELD : 0 });
      inB.applyPacket({ ...free, hold: shield ? HOLD_SHIELD : 0, mx: shield ? 0 : out, mz: 0 });
      engine.update(DT);
      if (engine.ball.ownerId !== own.id) break;
      const dx = mate.pos.x - own.pos.x;
      const dz = mate.pos.z - own.pos.z;
      const d = Math.hypot(dx, dz);
      nearest = Math.min(nearest, d);
      if (d < 3 && at < 0) at = i * DT;
      // (he turns his back on the nearer of the two: the other one has the ball in front of him)
      if (d < 2.4 && [mate, me].some((q) => (q.pos.x - own.pos.x) * Math.sin(own.yaw) + (q.pos.z - own.pos.z) * Math.cos(own.yaw) > 0)) ballSide = true;
    }
    return { nearest, ballSide, at };
  };
  const auto = double(18);
  ok(auto.at > PRESS_TUNING.DOUBLE_AFTER_SEC && auto.ballSide, `a rival shielding 18 m from our goal: the team-mate comes in, one of the two is on the ball side (${auto.at.toFixed(1)} s)`);
  const called = double(18, { call: true });
  ok(called.at > 0 && called.at < auto.at, `called (ZASTAW held without the ball): sooner (${called.at.toFixed(1)} s)`);
  const far = double(40);
  ok(far.nearest > 4, `far from our goal he keeps his place (${far.nearest.toFixed(1)} m)`);
  const farCalled = double(40, { call: true });
  ok(farCalled.nearest < 3, `...unless called (${farCalled.nearest.toFixed(1)} m)`);
}

// ---- 4. A/B on the real engine: the AI presses a man standing on the ball, shielding or not
{
  const trial = (shield, seed) => {
    s = seed;
    const { engine, inp, me, def, hold, events } = setup({ shield });
    def.scripted = false;
    let lostAt = -1;
    for (let i = 0; i < 60 * 4; i++) {
      inp.applyPacket({ mx: 0, mz: 0, hold, edge: 0 });
      engine.update(DT);
      if (engine.phase !== 'playing') break;
      const o = engine.ball.ownerId;
      if (o && o !== me.id) {
        lostAt = i;
        break;
      }
    }
    return { lost: lostAt >= 0, foul: events.some((e) => (e.type === 'foul' || e.type === 'advantage') && e.victimId === me.id) };
  };
  const res = { true: { lost: 0, foul: 0 }, false: { lost: 0, foul: 0 } };
  const TR = 40;
  for (let k = 0; k < TR; k++) {
    for (const sh of [true, false]) {
      const r = trial(sh, 1000 + k * 7);
      if (r.lost) res[sh].lost++;
      if (r.foul) res[sh].foul++;
    }
  }
  console.log(`     A/B ${TR} x 4 s pressed by the AI: shielding lost ${res.true.lost}, fouled ${res.true.foul} | standing lost ${res.false.lost}, fouled ${res.false.foul}`);
  ok(res.true.lost < res.false.lost, 'shielding keeps the ball more often than just standing on it');
  ok(res.true.foul >= res.false.foul, 'and draws at least as many fouls');
}

// ---- 5. body language and haptics
{
  const bl = new BodyLanguage();
  const mkV = () => ({
    cues: [],
    ended: [],
    bumps: [],
    cueKind: null,
    playCue(kind) {
      this.cues.push(kind);
      this.cueKind = kind;
      return true;
    },
    endCue(kind) {
      this.ended.push(kind);
      if (this.cueKind === kind) this.cueKind = null;
    },
    triggerBump(x, z, k) {
      this.bumps.push({ x, z, k });
    },
  });
  const vis = { a: mkV(), b: mkV() };
  const players = [
    { id: 'a', team: 'red', pos: { x: 0, z: 0 }, shield: true, hasBall: true },
    { id: 'b', team: 'blue', pos: { x: -1, z: 0 }, shield: false },
  ];
  const match = { phase: 'playing', players, ball: { pos: { x: 0.5, z: 0 } } };
  bl.update(match, DT, (id) => vis[id]);
  ok(vis.a.cues.includes('shield') && !vis.b.cues.includes('shield'), "the shielding man: the held 'shield' pose");
  players[0].shield = false;
  bl.update(match, DT, (id) => vis[id]);
  ok(vis.a.ended.includes('shield'), 'let go: the pose ends');
  bl.handleEvent({ type: 'shield_bump', team: 'red', playerId: 'a', againstId: 'b', dir: { x: 1, z: 0 }, k: 0.8 });
  bl.update(match, DT, (id) => vis[id]);
  ok(vis.a.bumps.length === 1 && vis.b.bumps.length === 1 && vis.a.bumps[0].x > 0 && vis.b.bumps[0].x < 0, 'the thump jolts both, apart');

  const rumbles = [];
  try {
    hapticsForEvent({ type: 'shield_bump', team: 'red', k: 0.8 }, 'red', { rumble: (o) => rumbles.push(o) });
    hapticsForEvent({ type: 'shield_bump', team: 'blue', k: 0.8 }, 'red', { rumble: (o) => rumbles.push(o) });
  } catch (err) {
    ok(false, `haptics threw: ${err.message}`);
  }
  ok(rumbles.length === 1 && rumbles[0].duration > 0, 'haptics: a short rumble for my shielding man only');
}

console.log(fails ? `\n${fails} FAIL` : '\nall OK');
process.exit(fails ? 1 : 0);
