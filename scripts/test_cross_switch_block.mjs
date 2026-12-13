// OSTRE WSTRZELENIE, PRZERZUT and OFIARNY BLOK (game/matchEngine.js, CROSS_TUNING / BLOCK_TUNING): through the
// real MatchEngine, the human on a RemoteInput (the same wire the online server reads).
//   input      A held is read from the keyboard, the touch LOB button and the wire (HOLD_LOB); an older packet
//              never sets it
//   driven     Shift + A out wide in the attacking third: a low, hard ball to the man in the box (knee to hip
//              high where it gets to him, far lower than the lob from the same spot); nobody there: across the
//              goal mouth; anywhere else on the pitch Shift + A is the ordinary lob
//   switch     A held: the power bar fills and on release a long, flat, fast ball goes to the man on the other
//              side of the pitch, sooner and lower than the lob; a tap is the ordinary lob; an input without
//              the held state plays the lob at once
//   block      D as a rival's shot comes: the tackle becomes the block and the ball comes off him (never to his
//              feet); pressed with the shot in flight past him: he throws himself into its way; a clean one
//              lifts the stands (Doping), a glancing one is still the shot, a new one for the keeper; without a
//              press a man beside the line lets it by; the computer blocks now and then
//   matches    whole matches of the computer against itself: nothing breaks, both moves and blocks happen
//
//   node scripts/test_cross_switch_block.mjs [matches=3]
import { InputController } from '../src/game/controls.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, packInputFrame, HOLD_LOB, HOLD_FINESSE, EDGE_LOB_PRESS, EDGE_SHOOT_PRESS } from '../src/game/remoteInput.js';
import { PITCH, BALL_RADIUS, CROSS_TUNING as CR, BLOCK_TUNING as BL, MOMENTUM_TUNING } from '../src/game/constants.js';
import { attackDir, oppGoalX, ownGoalX } from '../src/game/sides.js';
import { setWeatherRules } from '../src/game/weatherRules.js';

setWeatherRules('clear');
const MATCHES = Number(process.argv[2]) || 3;
const DT = 1 / 60;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

// ---------------------------------------------------------------------------------------------------- input
{
  const inp = new InputController({});
  inp.setInMatch(true);
  ok(inp.isLobHeld() === false, 'input: nothing held');
  inp.setVirtualKey('KeyA', true);
  ok(inp.isLobHeld() === true && (packInputFrame(inp).hold & HOLD_LOB) !== 0, 'input: A held is read and goes on the wire');
  inp.setVirtualKey('KeyA', false);
  ok(inp.isLobHeld() === false && (packInputFrame(inp).hold & HOLD_LOB) === 0, 'input: A let go');
  inp.setTouchButton('lob', true);
  ok(inp.isLobHeld() === true, 'input: the touch LOB button held');
  inp.setTouchButton('lob', false);
  const r = new RemoteInput();
  r.applyPacket({ seq: 1, mx: 0, mz: 0, hold: HOLD_LOB, edge: 0 });
  ok(r.isLobHeld() === true, 'input: the server reads HOLD_LOB');
  r.applyPacket({ seq: 2, mx: 0, mz: 0, hold: 0, edge: EDGE_LOB_PRESS });
  ok(r.isLobHeld() === false, 'input: an older packet never holds it');
}

// ---------------------------------------------------------------------------------------------------- harness
/** A 6 v 6 match in open play: red is the human (a RemoteInput), everybody parked and still until placed. */
function scene() {
  const events = [];
  const inp = new RemoteInput();
  const engine = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 600, difficulty: 'normal' });
  for (let i = 0; i < 900 && engine.phase !== 'playing'; i++) engine.update(DT);
  engine.slipsEnabled = false;
  const dir = attackDir('red');
  const park = () => {
    let i = 0;
    for (const p of engine.players) {
      if (p.isGK) continue;
      p.scripted = true;
      p.hasBall = false;
      p.stunTimer = 0;
      p.tackleTimer = 0;
      p.tackleCooldown = 0;
      p.kickWind = null;
      p.passTurn = null;
      p.pos.x = (p.team === 'red' ? -dir : dir) * 27;
      p.pos.z = -17 + (i++ % 5) * 1.6;
      p.vel.x = p.vel.z = 0;
      p.speed = 0;
    }
    engine.ball.ownerId = null;
    engine.ball.shotInFlight = false;
    engine.ball.passTargetId = null;
    engine.ball.pos.x = 0;
    engine.ball.pos.y = BALL_RADIUS;
    engine.ball.pos.z = 0;
    engine.ball.vel.x = engine.ball.vel.y = engine.ball.vel.z = 0;
  };
  park();
  const men = (team) => engine.players.filter((p) => p.team === team && !p.isGK);
  let seq = 0;
  const send = ({ mx = 0, mz = 0, hold = 0, edge = 0 } = {}) => inp.applyPacket({ seq: ++seq, mx, mz, hold, edge });
  const place = (p, x, z, yaw = null) => {
    p.pos.x = x;
    p.pos.z = z;
    p.vel.x = p.vel.z = 0;
    p.speed = 0;
    if (yaw != null) p.yaw = yaw;
    return p;
  };
  /** The human's man with the ball (free to act). */
  const onBall = (p) => {
    p.scripted = false;
    engine._setControlled(p.id, 'red');
    engine._giveBallTo(p);
    engine.ball.pos.x = p.pos.x;
    engine.ball.pos.z = p.pos.z;
    engine.ball.pos.y = BALL_RADIUS;
    engine._resetShotCharge('red');
  };
  return { engine, events, inp, dir, park, men, send, place, onBall };
}

/**
 * Tick until the ball is launched (a 'kick' event), then follow its flight: top height, when and how high it
 * gets nearest `to` (a man, who may run to meet it, or a spot { x, z }), who it was played to and who has it.
 */
function follow(sc, to, maxSec = 2.2) {
  const { engine, events } = sc;
  const ball = engine.ball;
  let kick = null;
  for (let i = 0; i < 90 && !kick; i++) {
    const n = events.length;
    engine.update(DT);
    kick = events.slice(n).find((e) => e.type === 'kick') || null;
  }
  if (!kick) return null;
  const targetId = ball.passTargetId;
  const at = () => to.pos || to;
  const sp0 = Math.hypot(ball.vel.x, ball.vel.z);
  let top = ball.pos.y;
  let best = Infinity;
  let bestT = 0;
  let bestY = 0;
  let t = 0;
  for (let i = 0; i < maxSec * 60; i++) {
    engine.update(DT);
    t += DT;
    if (ball.ownerId) break;
    top = Math.max(top, ball.pos.y);
    const d = Math.hypot(ball.pos.x - at().x, ball.pos.z - at().z);
    if (d < best) {
      best = d;
      bestT = t;
      bestY = ball.pos.y;
    }
  }
  return { kick, sp0, top, best, bestT, bestY, targetId, ownerId: ball.ownerId };
}

// ---------------------------------------------------------------------------------------------------- driven cross
{
  const setup = () => {
    const sc = scene();
    const { dir, men, place } = sc;
    const gx = oppGoalX('red');
    const [w, s] = men('red');
    place(w, gx - dir * 8, 14, Math.atan2(dir, 0));
    place(s, gx - dir * 8.5, 0.5, Math.atan2(dir, 0));
    return { sc, w, s, gx };
  };
  // Shift + A
  {
    const { sc, w, s, gx } = setup();
    sc.onBall(w);
    sc.send({ hold: HOLD_FINESSE, edge: EDGE_LOB_PRESS });
    const f = follow(sc, s, 1.2);
    ok(Boolean(f) && f.kick.driven === true && f.kick.kind === 'lob', 'driven: Shift + A out wide in the attacking third is the driven cross');
    ok(f && f.sp0 >= CR.DRIVEN_SPEED_MIN - 0.5 && f.sp0 <= CR.DRIVEN_SPEED_MAX + 0.5, `driven: struck at ${f?.sp0.toFixed(1)} u/s`);
    ok(f && f.top <= BALL_RADIUS + 0.95, `driven: never higher than ${f?.top.toFixed(2)} (the ball's centre)`);
    ok(f && f.targetId === s.id && f.ownerId === s.id && f.best < 2.6 && f.bestY >= 0.4 && f.bestY <= 1.3, `driven: it gets to the man in the box after ${f?.bestT.toFixed(2)} s, ${f?.bestY.toFixed(2)} high`);
    ok(sc.engine.controlledIds.red === s.id, 'driven: control goes to the man it is for');
    void gx;
  }
  // the lob from the same spot is far higher
  {
    const { sc, w, s } = setup();
    sc.onBall(w);
    sc.send({ hold: 0, edge: EDGE_LOB_PRESS });
    const f = follow(sc, s, 1.6);
    ok(f && !f.kick.driven && f.top > BALL_RADIUS + 1.4, `driven: the plain lob from there goes ${f?.top.toFixed(2)} high`);
  }
  // nobody in the box: across the goal mouth
  {
    const { sc, w, s, gx } = setup();
    sc.place(s, -sc.dir * 20, 10);
    sc.onBall(w);
    sc.send({ hold: HOLD_FINESSE, edge: EDGE_LOB_PRESS });
    const f = follow(sc, { x: gx - sc.dir * CR.DRIVEN_CORRIDOR_X, z: -CR.DRIVEN_CORRIDOR_Z }, 1.2);
    ok(f && f.kick.driven && f.best < 1.8 && f.top <= BALL_RADIUS + 0.95, `driven: nobody in the box: across the goal mouth (${f?.best.toFixed(1)} from the far-post spot)`);
  }
  // in midfield Shift + A is the lob
  {
    const sc = scene();
    const [w, s] = sc.men('red');
    sc.place(w, -sc.dir * 4, 14, Math.atan2(sc.dir, 0));
    sc.place(s, sc.dir * 10, 6);
    sc.onBall(w);
    sc.send({ hold: HOLD_FINESSE, edge: EDGE_LOB_PRESS });
    const f = follow(sc, s, 1.6);
    ok(f && !f.kick.driven && f.top > BALL_RADIUS + 1.4, 'driven: in midfield Shift + A is the ordinary lob');
  }
}

// ---------------------------------------------------------------------------------------------------- switch
{
  const setup = () => {
    const sc = scene();
    const { dir, men, place } = sc;
    const [m, far, near] = men('red');
    place(m, -dir * 6, -13, Math.atan2(dir, 0));
    place(far, dir * 2, 13);
    place(near, -dir * 2, -8);
    return { sc, m, far, near };
  };
  let tSwitch = null;
  let tLob = null;
  // held half a second
  {
    const { sc, m, far } = setup();
    sc.onBall(m);
    sc.send({ hold: HOLD_LOB, edge: EDGE_LOB_PRESS });
    let bar = 0;
    let early = false;
    for (let i = 0; i < 30; i++) {
      const n = sc.events.length;
      sc.engine.update(DT);
      sc.send({ hold: HOLD_LOB });
      bar = Math.max(bar, sc.engine.getState().passCharge || 0);
      if (sc.events.slice(n).some((e) => e.type === 'kick')) early = true;
    }
    ok(!early && bar > 0.3 && sc.engine.ball.ownerId === m.id, `switch: A held: the power bar fills (${bar.toFixed(2)}), the ball is still at his feet`);
    sc.send({ hold: 0 });
    const f = follow(sc, far, 2.2);
    ok(Boolean(f) && f.kick.switch === true && f.targetId === far.id, 'switch: let go: PRZERZUT to the man on the other side');
    ok(f && f.top <= BALL_RADIUS + 1.75 && f.sp0 >= CR.SWITCH_SPEED_MIN - 0.5, `switch: flat (${f?.top.toFixed(2)} high) and fast (${f?.sp0.toFixed(1)} u/s)`);
    ok(f && f.best < 2.6 && f.ownerId === far.id, `switch: he has it after ${f?.bestT.toFixed(2)} s`);
    ok(sc.engine.getState().passCharge === 0, 'switch: the bar is empty again');
    tSwitch = f?.bestT ?? null;
  }
  // the lob straight at the same man, for the comparison
  {
    const { sc, m, far } = setup();
    sc.onBall(m);
    sc.engine._playPass('lob', m, far, { accuracy: 1 });
    const f = follow(sc, far, 2.6);
    tLob = f?.bestT ?? null;
    ok(f && !f.kick.switch && f.top > BALL_RADIUS + 2.2 && tSwitch != null && tSwitch < tLob - 0.1, `switch: the lob to him goes ${f?.top.toFixed(2)} high and takes ${tLob?.toFixed(2)} s (the switch ${tSwitch?.toFixed(2)} s)`);
  }
  // a tap
  {
    const { sc, m } = setup();
    sc.onBall(m);
    sc.send({ hold: HOLD_LOB, edge: EDGE_LOB_PRESS });
    for (let i = 0; i < 5; i++) {
      sc.engine.update(DT);
      sc.send({ hold: HOLD_LOB });
    }
    sc.send({ hold: 0 });
    const f = follow(sc, { x: 0, z: 0 }, 0.6);
    ok(f && !f.kick.switch && f.kick.kind === 'lob', 'switch: a tap is the ordinary lob');
  }
  // an input that never reports the hold (an older online client)
  {
    const { sc, m } = setup();
    sc.onBall(m);
    sc.send({ hold: 0, edge: EDGE_LOB_PRESS });
    let ticks = 0;
    let kick = null;
    for (; ticks < 40 && !kick; ticks++) {
      const n = sc.events.length;
      sc.engine.update(DT);
      kick = sc.events.slice(n).find((e) => e.type === 'kick') || null;
    }
    ok(kick && !kick.switch && ticks <= 14, `switch: without the held state the lob is played at once (${ticks} ticks)`);
  }
  // nobody wide: it goes to the lob's man, still flat
  {
    const { sc, m, far, near } = setup();
    sc.place(far, -sc.dir * 27, -15);
    sc.onBall(m);
    sc.send({ hold: HOLD_LOB, edge: EDGE_LOB_PRESS });
    for (let i = 0; i < 30; i++) {
      sc.engine.update(DT);
      sc.send({ hold: HOLD_LOB });
    }
    sc.send({ hold: 0 });
    const f = follow(sc, near, 1.2);
    ok(f && f.kick.switch && f.top <= BALL_RADIUS + 1.75, 'switch: nobody on the other side: the flat ball to the nearest man the lob would find');
  }
}

// ---------------------------------------------------------------------------------------------------- block
{
  const gxRed = ownGoalX('red');
  const blueDir = attackDir('blue');
  /** A blue man 14 from red's goal, red's man `ahead` in front of him and `lateral` off the line to the middle of the goal. */
  const setup = (ahead, lateral) => {
    const sc = scene();
    const b = sc.men('blue')[0];
    const d = sc.men('red')[0];
    sc.place(b, gxRed - blueDir * 14, 0, Math.atan2(blueDir, 0));
    sc.place(d, b.pos.x + blueDir * ahead, lateral, Math.atan2(-blueDir, 0));
    d.scripted = false;
    sc.engine._setControlled(d.id, 'red');
    sc.engine._giveBallTo(b);
    sc.engine.ball.pos.x = b.pos.x;
    sc.engine.ball.pos.z = b.pos.z;
    return { sc, b, d };
  };
  const shoot = (sc, b) => sc.engine._executeShot(b, 0, 0.8, { ai: true, accuracy: 1, wound: true });

  // D as he shoots: the tackle becomes the block
  const N = 60;
  const out = { solid: 0, loop: 0, glance: 0 };
  let blocked = 0;
  let toFeet = 0;
  let keptShot = 0;
  let badState = 0;
  let gain = 0;
  let goals = 0;
  for (let k = 0; k < N; k++) {
    const { sc, b, d } = setup(2.4, 0.3);
    const m0 = sc.engine.momentum.red;
    // (the press goes in, the shot leaves on the same tick: a strike from a yard and a half)
    d.tackleKind = 'poke';
    d.tackleTimer = 0.2;
    d.animState = 'tackle';
    const seq0 = sc.engine.ball.shotSeq || 0;
    shoot(sc, b);
    let evt = null;
    for (let i = 0; i < 40 && !evt; i++) {
      const n = sc.events.length;
      sc.engine.update(DT);
      evt = sc.events.slice(n).find((e) => e.type === 'shot_block') || null;
      if (evt) {
        const ball = sc.engine.ball;
        if (ball.ownerId === d.id) toFeet++;
        if (evt.outcome === 'glance') {
          if (!(ball.shotInFlight && ball.shotTeam === 'blue' && ball.shotSeq === seq0 + 2)) badState++;
          keptShot++;
        } else if (ball.shotInFlight) badState++;
        if (evt.clean !== (evt.outcome !== 'glance')) badState++;
      }
    }
    if (evt) {
      blocked++;
      out[evt.outcome]++;
      if (evt.clean) gain += sc.engine.momentum.red - m0;
    }
    for (let i = 0; i < 90; i++) sc.engine.update(DT);
    if (sc.events.some((e) => e.type === 'goal')) goals++;
  }
  ok(blocked >= N * 0.9, `block: a tackle on as he shoots, in the shot's way: blocked ${blocked} of ${N}`);
  ok(toFeet === 0 && badState === 0, 'block: the ball comes off him, never to his feet; a glancing one is still the shot (a new one for the keeper)');
  ok(out.solid > out.glance && out.solid > out.loop && out.loop > 0 && out.glance > 0, `block: ${out.solid} dropped back out, ${out.loop} looped up, ${out.glance} glanced on goalwards`);
  const clean = out.solid + out.loop;
  ok(clean > 0 && Math.abs(gain / clean - MOMENTUM_TUNING.GAIN.BLOCK) < 0.03, `block: a clean one lifts the stands by ${(gain / clean).toFixed(3)} (Doping)`);
  console.log(`     (${goals} of the ${N} still ended in a goal)`);

  // the press with the shot in flight past him
  {
    let hit = 0;
    let started = 0;
    const M2 = 40;
    for (let k = 0; k < M2; k++) {
      const { sc, b, d } = setup(7, k % 2 ? 1.9 : -1.9);
      shoot(sc, b);
      sc.send({ edge: EDGE_SHOOT_PRESS });
      let evt = null;
      for (let i = 0; i < 40 && !evt; i++) {
        const n = sc.events.length;
        sc.engine.update(DT);
        if (d.tackleKind === 'block' && d.tackleTimer > 0) started = started + (i === 0 ? 1 : 0);
        evt = sc.events.slice(n).find((e) => e.type === 'shot_block') || null;
      }
      if (evt && evt.human) hit++;
    }
    ok(started >= M2 * 0.95, `block: D with the shot on its way past him: he throws himself into its way (${started} of ${M2})`);
    ok(hit >= M2 * 0.8, `block: ...and gets to it (${hit} of ${M2})`);
  }
  // no press: a man beside the line lets it by
  {
    let any = 0;
    for (let k = 0; k < 20; k++) {
      const { sc, b } = setup(7, k % 2 ? 1.9 : -1.9);
      shoot(sc, b);
      for (let i = 0; i < 40; i++) sc.engine.update(DT);
      if (sc.events.some((e) => e.type === 'shot_block')) any++;
    }
    ok(any === 0, 'block: no press, no block');
  }
  // far from the line: the press is the ordinary tackle
  {
    const { sc, b, d } = setup(7, 6);
    shoot(sc, b);
    sc.send({ edge: EDGE_SHOOT_PRESS });
    for (let i = 0; i < 3; i++) sc.engine.update(DT);
    ok(d.tackleKind !== 'block', 'block: far from the shot the button is the tackle it always was');
  }
  // the computer's man in the way
  {
    let n = 0;
    const T = 400;
    const sc = scene();
    const r = sc.men('red')[0];
    const bd = sc.men('blue')[0];
    const gxBlue = ownGoalX('blue');
    const redDir = attackDir('red');
    sc.engine.humanTeams = [];
    sc.engine.controlledIds.red = null;
    for (let k = 0; k < T; k++) {
      sc.park();
      sc.place(r, gxBlue - redDir * 14, 0, Math.atan2(redDir, 0));
      sc.place(bd, r.pos.x + redDir * 2.2, 0.2);
      bd.scripted = false;
      sc.engine._giveBallTo(r);
      sc.engine.ball.pos.x = r.pos.x;
      sc.engine.ball.pos.z = r.pos.z;
      sc.engine._executeShot(r, 0, 0.8, { ai: true, accuracy: 1, wound: true });
      if (bd.tackleKind === 'block' && bd.tackleTimer > 0) n++;
      bd.tackleTimer = 0;
      bd.tackleKind = null;
    }
    const p = n / T;
    ok(Math.abs(p - BL.AI_CHANCE.normal) < 0.07, `block: the computer's man in the way goes for ${(p * 100).toFixed(0)}% of them (normal: ${BL.AI_CHANCE.normal * 100}%)`);
  }
}

// ---------------------------------------------------------------------------------------------------- matches
{
  const tot = { goals: 0, shots: 0, blocks: 0, clean: 0, driven: 0, lobs: 0 };
  let bad = 0;
  for (let i = 0; i < MATCHES; i++) {
    const engine = new MatchEngine({
      inputs: { red: new RemoteInput() },
      humanTeams: ['red'],
      onEvent: (e) => {
        if (e.type === 'goal') tot.goals++;
        if (e.type === 'shot') tot.shots++;
        if (e.type === 'shot_block') {
          tot.blocks++;
          if (e.clean) tot.clean++;
        }
        if (e.type === 'kick' && e.kind === 'lob') {
          tot.lobs++;
          if (e.driven) tot.driven++;
        }
      },
    });
    engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
    engine.humanTeams = [];
    engine.controlledIds.red = null;
    let tick = 0;
    while (engine.phase !== 'fulltime' && tick < 60 * 120 * 12) {
      engine.update(DT);
      tick++;
      const b = engine.ball;
      if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.vel.x + b.vel.y + b.vel.z)) bad++;
      for (const p of engine.players) if (!Number.isFinite(p.pos.x + p.pos.z + p.vel.x + p.vel.z)) bad++;
    }
    if (engine.phase !== 'fulltime') bad++;
    console.log(`     #${i + 1} ${engine.score.red}:${engine.score.blue}`);
  }
  console.log(`     ${MATCHES} matches: ${JSON.stringify(tot)}`);
  ok(bad === 0, `matches: ${MATCHES} whole matches of the computer against itself, nothing broke`);
  ok(tot.shots > 0 && tot.goals >= 0, `matches: ${tot.shots} shots, ${tot.goals} goals, ${tot.blocks} blocks (${tot.clean} clean), ${tot.driven} driven crosses of ${tot.lobs} lobs`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
