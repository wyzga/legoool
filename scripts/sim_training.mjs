// TRENING (src/game/trainingMode.js) on the real MatchEngine, headless: a scripted "player" goes through full
// 60-second sessions of every drill and the script checks that each go is staged (only the drill's players on
// the pitch, the right ball holder / set piece), ends (goal / save / miss / lost…), and that the session ends
// on time with points that match the goals. It is a smoke test of the staging, not of the player's skill.
//
//   node scripts/sim_training.mjs [sessions=3] [seed=1]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHOOT, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE, EDGE_SKILL_PRESS } from '../src/game/remoteInput.js';
import {
  TrainingMode,
  DRILLS,
  TRAINING_TUNING,
  goalPoints,
  targetHit,
  targetSpots,
  barPoints,
  barSegment,
  slalomCourse,
  slalomPoints,
  gateCrossing,
} from '../src/game/trainingMode.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

const SESSIONS = Number(process.argv[2]) || 3;
const SEED = Number(process.argv[3]) || 1;
let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = Math.random;
const DT = 1 / 60;
const LINEUP_SIZE = { freekick: 6, volley: 4, feint: 4, crossbar: 2, slalom: 3 };

let failures = 0;
const fail = (msg) => {
  failures++;
  console.log('  FAIL', msg);
};

// pure helpers
{
  const spots = targetSpots(1);
  const c = targetHit(spots, spots[0].y, spots[0].z);
  if (c?.id !== spots[0].id) fail('targetHit: centre of corner_l not a hit');
  if (targetHit(spots, 1.5, 0)) fail('targetHit: the middle of the goal hit a target');
  const p0 = goalPoints({ target: null, streak: 0 }).points;
  const p1 = goalPoints({ target: { kind: 'corner' }, streak: 0 }).points;
  const p2 = goalPoints({ target: { kind: 'corner' }, golden: true, streak: 9 }).points;
  if (p0 !== 50 || p1 !== 150 || p2 !== 450) fail(`goalPoints ${p0}/${p1}/${p2} (want 50/150/450)`);
  // Król Poprzeczki
  const b0 = barPoints({ stage: 0, streak: 0 }).points;
  const b5 = barPoints({ stage: 5, streak: 9 }).points;
  const b9 = barPoints({ stage: 9, streak: 0 }).points;
  if (b0 !== 100 || b5 !== 600 || b9 !== 300) fail(`barPoints ${b0}/${b5}/${b9} (want 100/600/300)`);
  const segs = [-3.8, -2, 0, 2, 3.8].map(barSegment).join(',');
  if (segs !== '0,1,2,3,4') fail(`barSegment ${segs} (want 0,1,2,3,4)`);
  if (TRAINING_TUNING.BAR_DIST.join(',') !== '16,19,22,25,28,30') fail(`BAR_DIST ${TRAINING_TUNING.BAR_DIST}`);
  // SLALOM NA OŚRODKU
  const S = TRAINING_TUNING.SLALOM;
  for (const dir of [1, -1]) {
    const c = slalomCourse(dir, 1, 0.5);
    if (c.gates.length !== 4) fail(`slalomCourse: ${c.gates.length} gates`);
    const along = [c.start, ...c.gates, c.dummy].map((q) => q.x * dir);
    if (along.some((x, i) => i && x <= along[i - 1])) fail(`slalomCourse(${dir}): the course does not run towards the goal: ${along.join(',')}`);
    if (c.gates.some((g, i) => i && Math.sign(g.z) === Math.sign(c.gates[i - 1].z))) fail('slalomCourse: the gates do not zig-zag');
    if (Math.abs(c.dummy.x - dir * (PITCH.HALF_LENGTH - PITCH.PENALTY_DEPTH)) > 4 || (c.dummy.x - dir * (PITCH.HALF_LENGTH - PITCH.PENALTY_DEPTH)) * dir > 0)
      fail(`slalomCourse: the mannequin is not just before the box (x ${c.dummy.x})`);
    const g = c.gates[0];
    if (gateCrossing(g, dir, g.x - dir * 0.3, g.x + dir * 0.3, g.z) !== 'clean') fail('gateCrossing: a straight run through the middle is not clean');
    if (gateCrossing(g, dir, g.x - dir * 0.3, g.x + dir * 0.3, g.z, { knocked: true }) !== 'dirty') fail('gateCrossing: a knocked gate is clean');
    if (gateCrossing(g, dir, g.x - dir * 0.3, g.x + dir * 0.3, g.z, { ballNear: false }) !== 'dirty') fail('gateCrossing: a gate without the ball is clean');
    if (gateCrossing(g, dir, g.x - dir * 0.3, g.x + dir * 0.3, g.z + g.halfW + 0.5) !== 'round') fail('gateCrossing: a run round the cone is not "round"');
    if (gateCrossing(g, dir, g.x + dir * 0.3, g.x - dir * 0.3, g.z) !== null) fail('gateCrossing: running back through it counts');
    if (gateCrossing(g, dir, g.x - dir * 1, g.x - dir * 0.5, g.z) !== null) fail('gateCrossing: not reaching the line counts');
  }
  const sp0 = slalomPoints({ streak: 0 }).points;
  const sp1 = slalomPoints({ dummy: true, streak: 2 }).points;
  const sp2 = slalomPoints({ streak: 99 }).points;
  if (sp0 !== S.GATE_POINTS || sp1 !== Math.round(S.DUMMY_POINTS * 1.5) || sp2 !== S.GATE_POINTS * 2) fail(`slalomPoints ${sp0}/${sp1}/${sp2}`);
}

function session(drill) {
  const inp = new RemoteInput();
  let training = null;
  const events = [];
  const engine = new MatchEngine({
    inputs: { red: inp },
    humanTeams: ['red'],
    onGoal: (g) => training?.onGoal(g),
    onEvent: (e) => {
      events.push(e);
      training?.handleEvent(e);
    },
  });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  training = new TrainingMode({ engine });
  training.start(drill);
  const results = {};
  const st0 = () => engine.players.find((p) => p.id === 'red_5');
  let lastRep = null;
  let barStages = 0;
  let goalsSeen = 0;
  let pressAt = -1;
  let holdUntil = -1;
  let skillDone = false;
  let frames = 0;
  const maxFrames = 60 * (TRAINING_TUNING.DURATION_SEC + 20);
  while (training.state !== 'finished' && frames < maxFrames) {
    frames++;
    const rep = training.rep;
    if (rep !== lastRep) {
      // a new go: only the drill's players are on the pitch
      if (engine.players.length !== LINEUP_SIZE[drill]) fail(`${drill}: ${engine.players.length} players on the pitch (want ${LINEUP_SIZE[drill]})`);
      if (engine.players.some((p) => p.offPitch || p.sentOff)) fail(`${drill}: a benched player is on the pitch`);
      if (drill === 'freekick' && engine.setPiece?.type !== 'free_kick') fail(`freekick: set piece ${engine.setPiece?.type}`);
      if (drill === 'feint' && engine.ball.ownerId !== 'red_5') fail(`feint: ball owner ${engine.ball.ownerId}`);
      if (drill === 'slalom') {
        if (engine.ball.ownerId !== 'red_5') fail(`slalom: ball owner ${engine.ball.ownerId}`);
        const want = TRAINING_TUNING.SLALOM.START_D;
        const got = Math.abs(attackDir('red') * PITCH.HALF_LENGTH - (st0()?.pos.x ?? 0));
        if (Math.abs(got - want) > 0.05) fail(`slalom: the run starts ${got.toFixed(2)} m out (want ${want})`);
        if (rep.gate !== 0 || rep.down.size || rep.dummy) fail('slalom: the course is not fresh');
      }
      if (drill === 'crossbar') {
        if (engine.ball.ownerId !== 'red_5') fail(`crossbar: ball owner ${engine.ball.ownerId}`);
        const want = TRAINING_TUNING.BAR_DIST[training.barStage];
        const got = Math.abs(attackDir('red') * PITCH.HALF_LENGTH - (st0()?.pos.x ?? 0));
        if (Math.abs(got - want) > 0.05) fail(`crossbar: the go starts ${got.toFixed(2)} m out (stage ${training.barStage}: ${want} m)`);
        if (engine.players.some((p) => p.team === 'blue')) fail('crossbar: an opponent on the pitch');
      }
      lastRep = rep;
      pressAt = -1;
      holdUntil = -1;
      skillDone = false;
    }
    // the scripted player
    let mx = 0;
    let hold = 0;
    let edge = 0;
    const st = engine.players.find((p) => p.id === 'red_5');
    const dir = attackDir('red');
    let mz = 0;
    if (training.state === 'running' && rep && rep.stage !== 'setup' && rep.stage !== 'over' && st) {
      if (drill === 'freekick' && engine.setPiece && pressAt < 0) {
        pressAt = frames + 10 + Math.floor(rnd() * 30);
        holdUntil = pressAt + 18 + Math.floor(rnd() * 30);
      } else if (drill === 'volley' && rep.crossed && pressAt < 0) {
        const b = engine.ball;
        const d = Math.hypot(b.pos.x - st.pos.x, b.pos.z - st.pos.z);
        if (d < 3.2 + rnd() * 2) {
          pressAt = frames;
          holdUntil = frames + 4;
        }
      } else if (drill === 'crossbar' && pressAt < 0) {
        // stand on the spot, a full-power strike (the overcharge lifts it to the bar now and then)
        pressAt = frames + 8 + Math.floor(rnd() * 20);
        holdUntil = pressAt + 40 + Math.floor(rnd() * 25);
      } else if (drill === 'feint') {
        mx = dir;
        const def = engine.players.find((p) => p.id === 'blue_2');
        if (!skillDone && def && Math.hypot(def.pos.x - st.pos.x, def.pos.z - st.pos.z) < 3.4) {
          edge |= EDGE_SKILL_PRESS;
          skillDone = true;
        }
        if (pressAt < 0 && st.hasBall && Math.abs(dir * PITCH.HALF_LENGTH - st.pos.x) < 12) {
          pressAt = frames;
          holdUntil = frames + 14 + Math.floor(rnd() * 16);
        }
      } else if (drill === 'slalom' && training._course) {
        // through the next gate's middle, round the mannequin on its far side, then at goal
        const c = training._course;
        const g = c.gates[rep.gate];
        let tx = dir * PITCH.HALF_LENGTH;
        let tz = 0;
        if (g) {
          tx = g.x + dir * 1.2;
          tz = g.z;
        } else if (!rep.dummy && (st.pos.x - c.dummy.x) * dir < 0) {
          tx = c.dummy.x + dir * 1.5;
          tz = c.dummy.z + (c.dummy.z > 0 ? -2.4 : 2.4);
        }
        const dx = tx - st.pos.x;
        const dz = tz - st.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        mx = dx / l;
        mz = dz / l;
        if (pressAt < 0 && st.hasBall && rep.gate >= c.gates.length && Math.abs(dir * PITCH.HALF_LENGTH - st.pos.x) < 13) {
          pressAt = frames;
          holdUntil = frames + 14 + Math.floor(rnd() * 16);
        }
      }
      if (frames === pressAt) edge |= EDGE_SHOOT_PRESS;
      if (pressAt > 0 && frames >= pressAt && frames < holdUntil) hold |= HOLD_SHOOT;
      if (frames === holdUntil) edge |= EDGE_SHOOT_RELEASE;
    }
    inp.applyPacket({ mx, mz, hold, edge, sdx: dir, sdz: 0.4 });
    training.preUpdate(DT);
    engine.update(DT * training.simScale);
    training.update(engine.getState(), DT);
    if (rep?.stage === 'over' && rep.result && !rep._counted) {
      rep._counted = true;
      results[rep.result] = (results[rep.result] || 0) + 1;
      if (rep.result === 'goal') goalsSeen++;
      if (rep.result === 'bar') barStages++;
    }
  }
  const v = training._view();
  if (training.state !== 'finished') fail(`${drill}: the session did not end (state ${training.state}, ${v.timeLeft.toFixed(1)} s left)`);
  if (frames > 60 * (TRAINING_TUNING.DURATION_SEC + TRAINING_TUNING.READY_SEC + TRAINING_TUNING.OVERTIME_MAX_SEC + 1))
    fail(`${drill}: the session ran ${(frames / 60).toFixed(1)} s`);
  if (v.goals !== goalsSeen) fail(`${drill}: ${v.goals} goals counted, ${goalsSeen} gos ended in a goal`);
  if (v.goals === 0 && v.points > 0 && drill !== 'feint' && drill !== 'crossbar' && drill !== 'slalom') fail(`${drill}: points without goals`);
  if (drill === 'slalom') {
    if (v.gates === 0) fail('slalom: no clean gate in a whole session');
    const S = TRAINING_TUNING.SLALOM;
    if (v.points < v.goals * 50 + v.gates * S.GATE_POINTS + v.dummies * S.DUMMY_POINTS) fail(`slalom: ${v.points} points for ${v.goals} goals, ${v.gates} gates, ${v.dummies} mannequins`);
  }
  if (drill === 'crossbar') {
    if (v.goals !== 0) fail(`crossbar: ${v.goals} goals counted`);
    if (v.bars !== barStages) fail(`crossbar: ${v.bars} bar hits counted, ${barStages} gos ended on the bar`);
    if (v.bars === 0 && v.points > 0) fail('crossbar: points without a bar hit');
    if (v.barStage !== Math.min(5, v.bars)) fail(`crossbar: stage ${v.barStage} after ${v.bars} hits`);
    if (v.bars && v.points < v.bars * 100) fail(`crossbar: ${v.points} points for ${v.bars} hits`);
  }
  if (v.points < v.goals * 50) fail(`${drill}: ${v.points} points for ${v.goals} goals`);
  training.stop();
  if (engine.sentOff.some((p) => p.offPitch)) fail(`${drill}: players left benched after stop()`);
  return {
    drill,
    sec: +(frames / 60).toFixed(1),
    goes: v.goes,
    shots: v.shots,
    goals: v.goals + (v.bars ? ` bars ${v.bars}` : '') + (drill === 'slalom' ? ` gates ${v.gates} cones ${v.cones} dummies ${v.dummies}` : ''),
    targets: v.targetsHit,
    feints: v.feints,
    points: v.points,
    bestStreak: v.bestStreak,
    results,
  };
}

for (let i = 0; i < SESSIONS; i++) {
  for (const drill of DRILLS) {
    try {
      const r = session(drill);
      console.log(
        `${drill.padEnd(9)} ${String(r.sec).padStart(5)} s  goes ${String(r.goes).padStart(2)}  shots ${String(r.shots).padStart(2)}  goals ${String(r.goals).padStart(2)}  targets ${r.targets}  feints ${r.feints}  points ${String(r.points).padStart(4)}  streak ${r.bestStreak}  ${JSON.stringify(r.results)}`
      );
      if (r.goes < 3) fail(`${drill}: only ${r.goes} gos in a session`);
      if (r.shots === 0) fail(`${drill}: no shot in a whole session`);
    } catch (err) {
      fail(`${drill}: ${err.stack || err}`);
    }
  }
}
console.log(failures ? `\n${failures} FAILURES` : '\nall training sessions OK');
process.exit(failures ? 1 : 0);
