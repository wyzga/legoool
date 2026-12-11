// AUT (setPieces.js throw-in layout): is the most advanced attacker left alone when the throw is taken?
// Real MatchEngine, AI vs AI open play to get natural positions, then a throw-in for red in a random spot.
// Red is the human: "quick" presses as soon as the taker holds the ball (QUICK_RESTARTS), "normal" waits
// until the restart is ready. The throw goes to red's most advanced outfielder (stick aimed at him).
// At the moment the ball leaves the taker's hands and ~1.2 s later (when it gets to him): the nearest
// blue outfielder to him, blue outfielders goal-side of him, and "alone" (nearest > ALONE_M and at most one
// blue outfielder goal-side). Then 4 s of play: shots by red.
//
//   node scripts/sim_throw_in.mjs [n=200] [seed=1] [mode=both|quick|normal] [kind=pass|through]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_PASS_PRESS, EDGE_THROUGH_PRESS } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { attackDir } from '../src/game/sides.js';

const N = Number(process.argv[2]) || 200;
const SEED = Number(process.argv[3]) || 1;
const MODES = (process.argv[4] || 'both') === 'both' ? ['quick', 'normal'] : [process.argv[4]];
const ALONE_M = 5;
const KIND = process.argv[5] === 'through' ? EDGE_THROUGH_PRESS : EDGE_PASS_PRESS;

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function snapshot(engine, fwd) {
  const a = attackDir('red');
  const blues = engine.players.filter((p) => p.team === 'blue' && !p.isGK && !p.sentOff);
  let near = Infinity;
  let goalSide = 0;
  for (const b of blues) {
    near = Math.min(near, Math.hypot(b.pos.x - fwd.pos.x, b.pos.z - fwd.pos.z));
    if ((b.pos.x - fwd.pos.x) * a > -0.5) goalSide++;
  }
  return { near, goalSide, alone: near > ALONE_M && goalSide <= 1 };
}

function run(mode) {
  const tot = { oneOnOne: 0, n: 0, aloneThrow: 0, aloneRecv: 0, near: 0, nearRecv: 0, goalSide: 0, shots: 0, goals: 0, received: 0, waitSec: 0 };
  for (let i = 0; i < N; i++) {
    const rng = mulberry(SEED * 7919 + i);
    Math.random = mulberry(SEED * 104729 + i);
    const input = new RemoteInput();
    let shots = 0;
    let goals = 0;
    const engine = new MatchEngine({
      inputs: { red: input },
      humanTeams: ['red'],
      onEvent: (e) => {
        if (e.type === 'shot' && e.team === 'red') shots++;
        if (e.type === 'goal' && e.team === 'red') goals++;
      },
    });
    engine.startMatch({ halfDurationSec: 600, difficulty: 'normal' });
    // open play with both sides on the AI (red's human seat parked): natural positions
    engine.humanTeams = [];
    const dt = 1 / 60;
    const warm = 6 + rng() * 14;
    for (let t = 0; t < warm * 60 && engine.phase !== 'fulltime'; t++) engine.update(dt);
    if (engine.phase !== 'playing') continue;
    engine.humanTeams = ['red'];
    // a throw-in for red, in their attacking half mostly (that is where a lone striker hurts)
    const a = attackDir('red');
    const x = a * (-6 + rng() * 26);
    const z = (rng() < 0.5 ? -1 : 1) * (PITCH.HALF_WIDTH + 0.3);
    engine._setupSetPiece({ type: 'throw_in', team: 'red', pos: { x, z } });
    let seq = 0;
    let thrown = false;
    let fwd = null;
    let atThrow = null;
    let atRecv = null;
    let throwT = 0;
    let oneOnOne = false;
    let t0 = 0;
    for (let t = 0; t < 60 * 12; t++) {
      const sp = engine.setPiece;
      let edge = 0;
      let mx = 0;
      let mz = 0;
      if (sp && sp.type === 'throw_in' && !thrown) {
        const taker = engine.players.find((p) => p.id === sp.takerId);
        const mates = engine.players.filter((p) => p.team === 'red' && !p.isGK && p.id !== sp.takerId);
        fwd = mates.slice().sort((p, q) => (q.pos.x - p.pos.x) * a)[0];
        if (taker && fwd) {
          const dx = fwd.pos.x - taker.pos.x;
          const dz = fwd.pos.z - taker.pos.z;
          const l = Math.hypot(dx, dz) || 1;
          mx = dx / l;
          mz = dz / l;
        }
        const go = mode === 'quick' ? sp.takerSet : sp.ready && sp.readyElapsed > 0.3;
        if (go) edge = KIND;
        if (go) tot.waitSec += sp.elapsed;
      }
      input.applyPacket({ seq: ++seq, mx, mz, hold: 0, edge });
      // a fixed basis: the stick is in world x / z
      input.screenBasis = { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
      const before = Boolean(engine.setPiece);
      engine.update(dt);
      if (before && !engine.setPiece && !thrown) {
        thrown = true;
        throwT = t;
        t0 = shots;
        // whoever the throw went to (the ring may have picked another man than fwd)
        const tgt = engine.ball.passTargetId ? engine.players.find((p) => p.id === engine.ball.passTargetId) : null;
        if (tgt && tgt.team === 'red') fwd = tgt;
        atThrow = snapshot(engine, fwd);
      }
      if (thrown && !atRecv && (engine.ball.ownerId || t - throwT > 90)) {
        if (engine.ball.ownerId === fwd.id) {
          tot.received++;
          atRecv = snapshot(engine, fwd);
        } else atRecv = { near: 0, goalSide: 5, alone: false, miss: true };
      }
      if (thrown && !oneOnOne && t - throwT < 60 * 3) {
        const own = engine.ball.ownerId ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
        if (own && own.team === 'red' && !own.isGK) {
          const sn = snapshot(engine, own);
          if (sn.goalSide <= 1 && sn.near > 3 && (PITCH.HALF_LENGTH - own.pos.x * a) < 22) oneOnOne = true;
        }
      }
      if (thrown && t - throwT > 60 * 4) break;
    }
    if (!atThrow || !atRecv) continue;
    tot.n++;
    tot.aloneThrow += atThrow.alone ? 1 : 0;
    tot.aloneRecv += atRecv.alone ? 1 : 0;
    tot.near += atThrow.near;
    if (!atRecv.miss) tot.nearRecv += atRecv.near;
    tot.goalSide += atThrow.goalSide;
    tot.shots += shots - t0 > 0 ? 1 : 0;
    tot.goals += goals;
    tot.oneOnOne += oneOnOne ? 1 : 0;
  }
  return tot;
}

for (const mode of MODES) {
  const r = run(mode);
  const pct = (k) => ((100 * k) / Math.max(1, r.n)).toFixed(1);
  console.log(
    `${mode.padEnd(6)} throws ${r.n}  waited ${(r.waitSec / Math.max(1, r.n)).toFixed(2)} s | at the throw: alone ${pct(r.aloneThrow)}%, ` +
      `nearest blue ${(r.near / Math.max(1, r.n)).toFixed(1)} m, blue goal-side ${(r.goalSide / Math.max(1, r.n)).toFixed(2)} | ` +
      `received ${pct(r.received)}%, alone on receiving ${pct(r.aloneRecv)}%, nearest ${(r.nearRecv / Math.max(1, r.received)).toFixed(1)} m | ` +
      `red through on goal (≤1 defender goal-side, nobody within 3 m, < 22 m out) ${pct(r.oneOnOne)}%, a shot within 4 s ${pct(r.shots)}%`
  );
}
