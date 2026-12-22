// BLIND FUTBOL (game/blindFootball.js, ?blind=1): the rules on a real engine, the pure helpers, the sound's
// and the view's own functions, the wiring in main.js (source checks; the picture and the sound themselves:
// headless Chrome).
//   five a side    GK + four (MID_R sits out, hidden); a normal match keeps six
//   the boards     along the touchlines: a ball into them comes back (blind_board), a lifted one off the net
//                  above; no throw-ins. The goal lines are open: corners and goal kicks
//   the corners    two at the ball ('tap'): yours goes with it, the computer's runs round at the goal; a
//                  cross drops to volley height; a goal kick inside the keeper's area
//   penalties      6 m for a foul in the D-shaped area and a keeper outside theirs, 8 m from a team's 5th foul
//                  of a half; the count starts again at the break
//   no headers     nobody heads the ball
//   VOY!           a rival closing in calls; every tackle has a call before it; no slide tackles
//   the keeper     stays in his small area
//   the guide      calls the way for his side's carrier in reach of the goal (lewo / prawo / środek / strzelaj)
//   the squad      its draft gives each side a keeper and four; every man has his own shirt and portraits
//
//   node scripts/test_blind_football.mjs
import { existsSync, readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { BLIND, guideCall, clampKeeper, blindTeamFoul, outsideKeeperArea } from '../src/game/blindFootball.js';
import { awardFoul, foulRestartType } from '../src/game/fouls.js';
import { BLIND_PITCH } from '../src/game/constants.js';
import { createBallState, stepBallPhysics } from '../src/game/physics.js';
import { distanceLevel, rattleLevel, BLIND_AUDIO } from '../src/game/blindAudio.js';
import { guideSpot, BOARD_RUNS } from '../src/scene/blindFootballFx.js';
import { stepBlind, blindKeeperLeaves } from '../src/game/blindFootball.js';

import { ownGoalX, oppGoalX } from '../src/game/sides.js';
import { BF_COACHES, BF_PLAYERS, pickBfSquads } from '../src/game/bfSquad.js';

setWeatherRules('clear');
const dt = 1 / 60;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

function freshEngine(events = [], blind = true) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 600, difficulty: 'normal', blind });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  return engine;
}

// ---- the pure helpers
{
  ok(guideCall(20, 0.5, 1) === 'shoot' && guideCall(5, 0.5, 1) === 'center', 'in the middle: "strzelaj" close, "środek" further');
  // attacking +x his left is -z: a man at z > 0 has the goal to his left
  ok(guideCall(18, 6, 1) === 'left' && guideCall(18, -6, 1) === 'right', 'attacking +x: lewo / prawo');
  ok(guideCall(-18, 6, -1) === 'right' && guideCall(-18, -6, -1) === 'left', 'attacking -x: the other way round');
  const s = guideSpot(1);
  ok(s.x > PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH && s.x < 33.5 && s.z === 0, `the guide behind the net, before the end boards (x ${s.x.toFixed(2)})`);
  ok(Math.abs(Math.sin(s.yaw) + 1) < 1e-9 && Math.abs(Math.sin(guideSpot(-1).yaw) - 1) < 1e-9, 'he faces the pitch');
  ok(rattleLevel(0) === 0 && rattleLevel(0.2) === 0 && rattleLevel(2) > 0.15 && rattleLevel(30) === 1, 'the rattle: a still ball is silent, a fast one full');
  ok(distanceLevel(2) === 1 && Math.abs(distanceLevel(BLIND_AUDIO.FAR + 10) - BLIND_AUDIO.FLOOR) < 1e-9 && distanceLevel(20) < 1, 'far sounds quieter, never gone');
  const gk = { pos: { x: 0, z: 9 }, vel: { x: 0, z: 1 } };
  clampKeeper(gk, 'red');
  const gx = ownGoalX('red');
  ok(Math.abs(gk.pos.x - gx) <= BLIND.GK_DEPTH + 1e-9 && Math.abs(gk.pos.z) <= BLIND.GK_HALF_W, 'clampKeeper: back into his area');
}

// ---- five a side; a normal match untouched
{
  const engine = freshEngine();
  const on = (team) => engine.players.filter((p) => p.team === team && !p.offPitch);
  ok(on('red').length === 5 && on('blue').length === 5, 'five a side on the pitch');
  ok(on('red').filter((p) => p.isGK).length === 1 && on('blue').filter((p) => p.isGK).length === 1, 'one keeper each');
  ok(engine.sentOff.length === 2 && engine.sentOff.every((p) => p.slotIndex === 4 && p.offPitch && p.benched), 'MID_R sits out (hidden, not sent off)');
  const st = engine.getState();
  ok(st.blind?.on === true && st.players.filter((p) => p.hidden).length === 2, 'the snapshot: blind on, the two hidden');
  const plain = freshEngine([], false);
  ok(!plain.blind && plain.players.length === 12 && !plain.getState().blind, 'a normal match: six a side, no blind state');
  engine.rematch();
  ok(engine.blind && engine.players.length === 10, 'the rematch is blind football again');
  engine.returnToDraft();
  ok(engine.blind === null, 'gone with the match');
}

// ---- the boards (the cage alone)
{
  const engine = freshEngine();
  const ball = createBallState();
  const events = [];
  ball.pos = { x: 4, y: 0.44, z: 17 };
  ball.vel = { x: 1, y: 0, z: 14 };
  let outs = 0;
  for (let i = 0; i < 40; i++) {
    const r = stepBallPhysics(ball, dt, { checkRules: true, cage: engine.blind.cage });
    events.push(...r.events);
    if (r.outOfBounds) outs++;
  }
  ok(outs === 0, 'a ground ball never goes out over the touchline');
  ok(ball.vel.z < 0 && Math.abs(ball.pos.z) < PITCH.HALF_WIDTH, `a ground ball off the boards comes back (z ${ball.pos.z.toFixed(2)}, vz ${ball.vel.z.toFixed(2)})`);
  ok(events.some((e) => e.type === 'blind_board' && e.side === 1), 'blind_board: the knock');
  // ...lofted too; past the goal line there is no board
  const roll = (pos, vel, frames = 150) => {
    const b = createBallState();
    b.pos = { ...pos };
    b.vel = { ...vel };
    let out = null;
    let goal = null;
    for (let i = 0; i < frames && !goal && !out; i++) {
      const r = stepBallPhysics(b, dt, { checkRules: true, cage: engine.blind.cage });
      out = r.outOfBounds;
      goal = r.goalScored;
    }
    return { out, goal, z: b.pos.z };
  };
  const high = roll({ x: 4, y: 3, z: 17.5 }, { x: 0, y: 4, z: 20 });
  ok(!high.out && Math.abs(high.z) < PITCH.HALF_WIDTH + BLIND.BOARD_OFF, 'no way out: lofted at the touchline');
  const wide = roll({ x: 25, y: 0.44, z: 9 }, { x: 20, y: 0, z: 0 }).out;
  ok(wide && (wide.type === 'corner' || wide.type === 'goal_kick'), `beside the goal the ball goes out (${wide?.type})`);
  ok(Boolean(roll({ x: 22, y: 0.44, z: 1 }, { x: 24, y: 0, z: 0 }).goal), 'the goal mouth is open: a shot still goes in');
}

// ---- the penalties
{
  const restartOf = (engine) => engine.getState().setPiece;
  const spot = (engine) => PITCH.HALF_LENGTH - Math.abs(restartOf(engine).pos?.x ?? engine.setPiece.pos.x);
  // foulOn: a red foul on a blue man at x (attacking blue's goal or not), z
  const foulAt = (engine, depthFromRedGoal, z) => {
    const fouler = engine.players.find((p) => p.team === 'red' && !p.isGK && !p.offPitch);
    const victim = engine.players.find((p) => p.team === 'blue' && !p.isGK && !p.offPitch);
    const og = ownGoalX('red');
    const x = og - Math.sign(og) * depthFromRedGoal;
    victim.pos.x = x;
    victim.pos.z = z;
    fouler.pos.x = x + 0.2;
    fouler.pos.z = z;
    fouler.yellowCards = 0;
    engine.phase = 'playing';
    awardFoul(engine, fouler, victim, { kind: 'poke', slide: false, fromBehind: false, speed: 2, lateBy: 0, human: false });
    return engine.setPiece;
  };
  const events = [];
  const engine = freshEngine(events);
  const sp1 = foulAt(engine, 24, 3);
  ok(sp1.type !== 'penalty', '1st foul up the pitch: a free kick');
  ok(foulRestartType('red', { x: ownGoalX('red') * (1 - 8 / 30), z: 0 }, true) === 'penalty', 'inside the D: a penalty');
  const sp2 = foulAt(engine, 6, 0);
  ok(sp2.type === 'penalty' && Math.abs(PITCH.HALF_LENGTH - Math.abs(sp2.pos.x) - (PITCH.HALF_LENGTH - BLIND_PITCH.SPOT_X)) < 0.01, 'a foul in the area: the 6 m spot');
  foulAt(engine, 24, -3);
  const sp4 = foulAt(engine, 24, 2);
  ok(sp4.type !== 'penalty', '4th foul: still a free kick');
  const sp5 = foulAt(engine, 24, 2);
  ok(sp5.type === 'penalty' && Math.abs(Math.abs(sp5.pos.x) - BLIND_PITCH.SPOT2_X) < 0.01, `5th foul of the half: a penalty from 8 m (x ${sp5.pos.x})`);
  ok(sp5.team === 'blue' && Math.sign(sp5.pos.x) === Math.sign(oppGoalX('blue')), 'at the fouler\'s goal');
  const foul5 = events.filter((e) => e.type === 'foul').at(-1);
  ok(foul5.double === true && foul5.teamFouls === 5 && foul5.spotX === BLIND_PITCH.SPOT2_X, 'the foul event says so');
  const ring = Object.values(sp5.layout ? Object.fromEntries(sp5.layout) : {});
  engine.half = 2;
  ok(blindTeamFoul(engine, 'red') === 1, 'after the break the count starts again');
  ok(engine.getState().blind.fouls.red === 1, 'the snapshot carries the fouls');
  void restartOf;
  void spot;
  void ring;
}

// ---- the keeper's area, no headers
{
  const gx = ownGoalX('red');
  const inner = (d) => gx - Math.sign(gx) * d;
  ok(!outsideKeeperArea({ x: inner(2), z: 0 }, 'red') && !outsideKeeperArea({ x: inner(BLIND.GK_DEPTH + 0.3), z: 0 }, 'red'), 'the line itself is not outside');
  ok(outsideKeeperArea({ x: inner(BLIND.GK_DEPTH + 1.2), z: 0 }, 'red') && outsideKeeperArea({ x: inner(1), z: BLIND.GK_HALF_W + 1.2 }, 'red'), 'a ball clearly past the area is');
  const events = [];
  const engine = freshEngine(events);
  engine.stepOnce?.();
  const gk = engine.players.find((p) => p.team === 'red' && p.isGK);
  for (const p of engine.players) if (p !== gk) p.pos.x = 0;
  engine.phase = 'playing';
  engine.ball.ownerId = null;
  engine.ball.lastTouchPlayerId = null;
  stepBlind(engine, dt);
  engine.ball.lastTouchTeam = 'blue'; // a rival's ball
  const past = { x: inner(BLIND.GK_DEPTH + 1.3), y: 0.44, z: 0 };
  const wild = Array.from({ length: 400 }, (_, i) => ((engine.ball.flightSeq = i + 1), blindKeeperLeaves(engine, gk, past))).filter((v) => !v).length;
  ok(wild > 2 && wild < 60, `the AI keeper leaves a ball outside his area, bar a rare mistake (${wild}/400 flights)`);
  ok(!blindKeeperLeaves(engine, gk, { x: inner(2), y: 0.44, z: 0 }), 'inside it he plays it');
  engine.ball.lastTouchTeam = 'red';
  const own = Array.from({ length: 100 }, (_, i) => ((engine.ball.flightSeq = 500 + i), blindKeeperLeaves(engine, gk, past))).every(Boolean);
  ok(own, "a team-mate's ball outside his area he never reaches for");
  engine.ball.lastTouchTeam = 'blue';
  engine.ball.pos.x = past.x;
  engine.ball.pos.z = 0;
  engine._giveBallTo(gk, { isGKCatch: true });
  stepBlind(engine, dt);
  ok(events.some((e) => e.type === 'blind_keeper_out' && e.team === 'red'), 'the keeper takes it outside his area: a foul');
  ok(engine.setPiece?.type === 'penalty' && engine.setPiece.team === 'blue' && Math.abs(Math.abs(engine.setPiece.pos.x) - BLIND_PITCH.SPOT_X) < 0.01, 'a 6 m penalty for the other side');
  const aer = readFileSync(new URL('../src/game/aerials.js', import.meta.url), 'utf8');
  ok(aer.includes("if ((engine.blind || engine.amp) && kind !== 'volley') return null;"), 'no headers (aerials.js)');
}

// ---- a pass back to the human's keeper is never a penalty: he takes it once it is inside his area
{
  let pens = 0;
  let got = 0;
  let n = 0;
  for (const fromX of [6, 12]) {
    for (const fromZ of [-10, -2, 6]) {
      for (const stick of [null, 'out', 'side']) {
        const events = [];
        const engine = freshEngine(events);
        const gx = ownGoalX('red');
        const d = Math.sign(gx);
        const gk = engine.players.find((p) => p.team === 'red' && p.isGK);
        const def = engine.players.find((p) => p.team === 'red' && !p.isGK);
        for (const p of engine.players) {
          if (p === gk || p === def) continue;
          p.pos.x = -d * 20;
          p.pos.z = 0;
          p.stunTimer = 99;
        }
        engine.humanTeams = ['red'];
        engine._setControlled(def.id, 'red');
        gk.pos.x = gx - d * 1.5;
        gk.pos.z = 0;
        def.pos.x = gx - d * fromX;
        def.pos.z = fromZ;
        engine.phase = 'playing';
        engine.setPiece = null;
        engine._giveBallTo(def);
        engine.ball.pos.x = def.pos.x;
        engine.ball.pos.z = def.pos.z;
        engine._executeGroundPass(def, gk, { accuracy: 1 });
        for (let f = 0; f < 240 && engine.ball.ownerId !== gk.id; f++) {
          engine.update(dt);
          if (!engine.ball.ownerId && def.stunTimer <= 0) {
            def.stunTimer = 99;
            if (stick) engine.inputs.red.move = { x: stick === 'out' ? -d : 0, z: stick === 'side' ? 1 : 0, magnitude: 1, active: true };
          }
        }
        n++;
        if (events.some((e) => e.type === 'blind_keeper_out')) pens++;
        if (engine.ball.ownerId === gk.id) got++;
      }
    }
  }
  ok(pens === 0, `a pass back to the keeper gives no penalty (${pens}/${n})`);
  ok(got >= n * 0.6, `and he mostly gets it (${got}/${n})`);
}

// ---- a match: VOY!, no slides, the keepers, the guides
{
  const events = [];
  const engine = freshEngine(events);
  let gkOut = 0;
  let slides = 0;
  let maxZ = 0;
  let maxX = 0;
  let headers = 0;
  let tackles = 0;
  let unannounced = 0;
  const lastVoy = new Map();
  let clock = 0;
  for (let f = 0; f < 60 * 240; f++) {
    const n = events.length;
    engine.update(dt);
    clock += dt;
    for (let i = n; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'blind_voy') lastVoy.set(e.playerId, clock);
      if (e.type === 'tackle' && !e.success && e.playerId) {
        const p = engine.players.find((q) => q.id === e.playerId);
        if (p && !p.isGK) {
          tackles++;
          if (!(clock - (lastVoy.get(e.playerId) ?? -99) <= BLIND.VOY_TACKLE_SEC + 0.05)) unannounced++;
        }
      }
      if (e.type === 'tackle' && (e.slide || e.tackleKind === 'slide')) slides++;
    }
    for (const p of engine.players) {
      // (in play: a set piece puts him where it is taken from)
      if (!p.isGK || p.offPitch || engine.phase === 'set_piece') continue;
      const gx = ownGoalX(p.team);
      if (Math.abs(p.pos.x - gx) > BLIND.GK_DEPTH + 0.05 || Math.abs(p.pos.z) > BLIND.GK_HALF_W + 0.05) gkOut++;
    }
    if (engine.phase === 'playing') {
      maxZ = Math.max(maxZ, Math.abs(engine.ball.pos.z));
      if (Math.abs(engine.ball.pos.z) > PITCH.GOAL_HALF_WIDTH) maxX = Math.max(maxX, Math.abs(engine.ball.pos.x));
    }
    headers += events.slice(n).filter((e) => e.type === 'aerial' && e.kind !== 'volley' && e.kind !== 'scissor' && e.kind !== 'bicycle').length;
  }
  const count = (type) => events.filter((e) => e.type === type).length;
  const calls = new Set(events.filter((e) => e.type === 'blind_guide').map((e) => e.call));
  console.log(`     4 min: goals ${engine.score.red}:${engine.score.blue}, VOY ${count('blind_voy')}, guide ${count('blind_guide')} (${[...calls].join(' ')}), boards ${count('blind_board')}, tackles ${tackles}, penalties ${count('penalty')}, fouls ${count('foul')}, keeper out ${count('blind_keeper_out')}`);
  ok(count('blind_voy') >= 10, 'VOY! is called');
  ok(tackles > 0 && unannounced === 0, `no tackle without VOY! (${tackles} tackles)`);
  ok(slides === 0, 'no slide tackles');
  ok(gkOut === 0, 'the keepers stay in their areas while the ball is in play');
  ok(count('blind_guide') >= 5 && calls.size >= 3, 'the guides call the way');
  ok(events.filter((e) => e.type === 'blind_guide').every((e) => ['left', 'right', 'center', 'shoot'].includes(e.call) && Math.abs(e.end) === 1), 'the calls are well formed');
  ok(maxZ <= PITCH.HALF_WIDTH + BLIND.BOARD_OFF, `the ball stays between the side boards (|z| ${maxZ.toFixed(2)})`);
  ok(count('throw_in') === 0, 'no throw-ins');
  ok(headers === 0, `no headers (${headers})`);
  ok(BOARD_RUNS.length === 2 && BOARD_RUNS.every(([a, b]) => a[1] === b[1] && Math.abs(a[1]) >= PITCH.HALF_WIDTH), 'boards along the touchlines only, none behind the goals');
  ok(engine.players.every((p) => Number.isFinite(p.pos.x + p.pos.z)), 'no NaN');
}

// ---- the corners and goal kicks: two at the ball, the cross to volley height, the keeper in his area
{
  const corner = (team, events, human = false) => {
    const engine = freshEngine(events);
    engine.humanTeams = human ? ['red'] : [];
    const gx = oppGoalX(team);
    engine._setupSetPiece({ type: 'corner', team, pos: { x: gx - Math.sign(gx) * 0.9, y: 0.44, z: PITCH.HALF_WIDTH - 0.9 } });
    return engine;
  };
  const events = [];
  const engine = corner('blue', events);
  const sp = engine.setPiece;
  ok(Math.abs(PITCH.HALF_WIDTH - sp.restPos.z - BLIND.CORNER_IN) < 1e-6, `the corner's ball a step in from the boards (z ${sp.restPos.z.toFixed(2)})`);
  const partner = engine.players.find((p) => p.id === sp.partnerId);
  const spot = sp.spots.get(sp.partnerId);
  ok(partner && partner.team === 'blue' && !partner.isGK && partner.id !== sp.takerId && Math.hypot(spot.x - sp.restPos.x, spot.z - sp.restPos.z) < 2, 'a second man stands at the ball');
  // the computer's two-man corner: play on until the routine is chosen, and force the touch
  const random = Math.random;
  Math.random = () => 0.1;
  let ran = 0;
  let got = false;
  let from = null;
  let far = 0;
  for (let i = 0; i < 900; i++) {
    engine.update(dt);
    if (engine.blind.run?.id === partner.id) ran++;
    if (engine.ball.ownerId === partner.id) {
      got = true;
      from ||= { x: partner.pos.x, z: partner.pos.z };
      far = Math.max(far, Math.hypot(partner.pos.x - from.x, partner.pos.z - from.z));
    }
  }
  Math.random = random;
  ok(events.some((e) => e.type === 'set_piece_routine' && e.routine === 'tap'), 'the computer takes it two at the ball');
  ok(got && ran > 20 && far > 4, `the second man goes off with it (${ran} steps of the run, ${far.toFixed(1)} m)`);

  // yours: S touches it to him and he is yours
  const mine = corner('red', [], true);
  const input = mine.inputs.red;
  for (let i = 0; i < 600 && !mine.setPiece?.ready; i++) mine.update(dt);
  const id = mine.setPiece.partnerId;
  const press = input.consumeActions.bind(input);
  let once = true;
  input.consumeActions = () => {
    const a = press();
    if (once) {
      once = false;
      return { ...a, passPressed: true };
    }
    return a;
  };
  for (let i = 0; i < 180 && mine.ball.ownerId !== id; i++) mine.update(dt);
  ok(mine.ball.ownerId === id && mine.controlledIds.red === id && !mine.blind.run, 'yours: the man beside it has the ball and you play him');

  // a cross: it meets the runner at volley height, never a header
  const src = readFileSync(new URL('../src/game/setPieces.js', import.meta.url), 'utf8');
  ok(src.includes('const contactY = engine.blind ? T.BLIND_CONTACT_Y : T.ROUTINE_CONTACT_Y;'), 'a cross drops to volley height');

  const gk = freshEngine([]);
  const og = ownGoalX('red');
  gk._setupSetPiece({ type: 'goal_kick', team: 'red', pos: { x: og, y: 0.44, z: 4 } });
  ok(!outsideKeeperArea(gk.setPiece.restPos, 'red'), 'a goal kick from inside the keeper\'s area');
  const out = [];
  const after = freshEngine(out);
  after._setupSetPiece({ type: 'goal_kick', team: 'red', pos: { x: og, y: 0.44, z: 4 } });
  for (let i = 0; i < 600; i++) after.update(dt);
  ok(!out.some((e) => e.type === 'blind_keeper_out' && e.team === 'red'), 'and taking it is no foul');
}

// ---- the squad: the draft's line-ups and the baked pictures (build_bf_kit.mjs, render_portraits.mjs)
{
  for (const random of [false, true]) {
    const { red, blue } = pickBfSquads(BLIND.SLOTS, random);
    const men = [...red, ...blue].filter(Boolean);
    ok(
      red.length === 6 && blue.length === 6 && men.length === 10 && new Set(men.map((p) => p.texKey)).size === 10
        && red[0].isGK && blue[0].isGK && men.filter((p) => p.isGK).length === 2 && !red[4] && !blue[4],
      `the ${random ? 'random' : 'auto'} squads: a keeper in goal and four outfield players a side, nobody twice`
    );
  }
  ok(new Set(BF_PLAYERS.map((p) => p.num)).size === BF_PLAYERS.length, 'no two shirts with the same number');
  const asset = (path) => existsSync(new URL(`../public/assets/${path}`, import.meta.url));
  const missing = [];
  for (const p of BF_PLAYERS) {
    for (const kit of p.isGK ? ['red', 'blue', 'gk'] : ['red', 'blue']) {
      for (const file of [`torso_back_${p.texKey}`, `legs_front_${p.texKey}`, `torso_front_${p.skin}`, `legs_back_${p.skin}`, 'sleeve_left', 'sleeve_right']) {
        if (!asset(`bf/kits/${kit}/${file}.png`)) missing.push(`${kit}/${file}`);
      }
      if (!asset(`bf/portraits/${kit}/${p.texKey}.webp`)) missing.push(`portrait ${kit}/${p.texKey}`);
    }
  }
  ok(missing.length === 0, `every shirt and portrait is there${missing.length ? `: missing ${missing.slice(0, 5).join(', ')}` : ''}`);
  ok(Boolean(BF_COACHES.red.display && BF_COACHES.blue.display), 'a coach for each side');
}

// ---- the super strikes from a high ball: every way of meeting it but the head (hyperShot.js imports its CSS,
// so read as source)
{
  const hyper = readFileSync(new URL('../src/game/hyperShot.js', import.meta.url), 'utf8');
  ok(hyper.includes("const allowed = (kind) => !(this.engine?.blind && kind.startsWith('header'));") && hyper.includes('.filter(allowed)'), 'BLIND FUTBOL: no super header, the other super strikes stay');
}

// ---- the wiring (source)
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  ok(main.includes(`get('blind') === '1'`) && main.includes('showBlindStart(openBlindDraft, ') && main.includes("config?.mode === 'blind'"), 'main.js: the start card, then the squad pick, then the match (the ?blind=1 link too)');
  ok(main.includes(`world.setVenue?.('stadium'); // the new R22`), 'the R22 stadium');
  const shot = readFileSync(new URL('../src/game/superShot.js', import.meta.url), 'utf8');
  ok(shot.includes('return this.noLegends || Boolean(this.engine?.blind || this.engine?.amp);') && (shot.match(/_legendsOff/g) || []).length === 4, 'no Kmiecik and no Kuba in BLIND FUTBOL');
  ok(main.includes('blind: Boolean(config.blind)') && main.includes('setBlind(false);'), 'the engine gets it; leaving the match ends it');
  const menu = readFileSync(new URL('../src/ui/startScreen.js', import.meta.url), 'utf8');
  ok(/id: 'blind',\s+level: 'offline'/.test(menu) && main.includes('onBlind: () => openBlindCard()'), 'in the menu, among the offline modes');
  ok(/id: 'mayhem',\s+level: 'offline'/.test(menu) && /id: 'online',\s+level: 'root'/.test(menu), 'offline and online are apart, Rozwałka with the offline ones');
  const eng = readFileSync(new URL('../src/game/matchEngine.js', import.meta.url), 'utf8');
  ok(eng.includes("if (resolvedKind === 'slide') resolvedKind = 'poke';"), 'the engine turns slides into pokes');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
