// node scripts/sim_duels.mjs [matches=24] [seed=1] [difficulty=normal] [variant,variant...]
// PRZYJĘCIE KIERUNKOWE (firstTouch.js) and OBRONA JAKO POJEDYNEK (duel.js) in whole matches: red is a simple
// "human", the same seeds for every variant. variant = attack+defence of the bot, then the switches:
//   attack:  run = pushes the stick at goal all the time, touch = chooses a way past the marker as the pass comes
//   defence: rush = runs at the ball and pokes, hold = holds the contain button, cue = holds it and pokes on TERAZ
//   switches: 0 = neither, f = the first touch, d = the duel, fd = both         e.g. run/rush/0 touch/cue/fd
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, HOLD_SHOOT, HOLD_PASS, EDGE_PASS_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

const N = Number(process.argv[2]) || 24;
const SEED = Number(process.argv[3]) || 1;
const DIFF = process.argv[4] || 'normal';
const VARIANTS = (process.argv[5] || 'run/rush/0,run/rush/f,touch/rush/f,run/hold/f,run/hold/fd,run/cue/fd,touch/cue/fd').split(',');
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function bot(att, def) {
  const st = { shoot: 0, wait: 0, dir: null, dirT: 0 };
  return (e) => {
    const me = e.players.find((p) => p.id === e.controlledIds.red);
    if (!me) return { mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 };
    const dir = attackDir('red');
    let near = null;
    let nd = 99;
    for (const r of e.players) {
      if (r.team !== 'blue' || r.isGK) continue;
      const k = Math.hypot(r.pos.x - me.pos.x, r.pos.z - me.pos.z);
      if (k < nd) [nd, near] = [k, r];
    }
    st.wait = Math.max(0, st.wait - DT);
    if (st.shoot > 0) {
      st.shoot -= DT;
      return { mx: dir * 0.8, mz: me.pos.z > 0 ? -0.6 : 0.6, mag: 1, hold: st.shoot > 0 ? HOLD_SHOOT : 0, edge: st.shoot > 0 ? 0 : EDGE_SHOOT_RELEASE };
    }
    // a pass is on its way to him: a human who knows the first touch waits, then pushes the stick past the marker
    if (att === 'touch' && !e.ball.ownerId && e.ball.passTargetId === me.id) {
      const v = Math.hypot(e.ball.vel.x, e.ball.vel.z) || 1;
      const eta = (Math.hypot(e.ball.pos.x - me.pos.x, e.ball.pos.z - me.pos.z) - 1.4) / v;
      if (eta > 0.3) return { mx: -dir * 0.3, mz: 0, mag: 0.3, hold: 0, edge: 0 }; // (showing for it)
      if (!st.dir) {
        let mx = dir;
        let mz = me.pos.z > 0 ? -0.2 : 0.2;
        if (near && nd < 4) {
          const ax = (near.pos.x - me.pos.x) / nd;
          const az = (near.pos.z - me.pos.z) / nd;
          [mx, mz] = -az * dir > 0 ? [-az, ax] : [az, -ax];
          const past = ax * dir > 0.2 ? 0.75 : 0; // he stands between him and the goal: diagonally past him
          mx += ax * past + (past ? 0 : dir * 0.8);
          mz += az * past;
        }
        const l = Math.hypot(mx, mz) || 1;
        st.dir = { mx: mx / l, mz: mz / l };
      }
      st.dirT = 0.35;
      return { ...st.dir, mag: 1, hold: HOLD_SPRINT, edge: 0 };
    }
    if (st.dir && e.ball.ownerId === me.id && st.dirT > 0) {
      st.dirT -= DT;
      return { ...st.dir, mag: 1, hold: HOLD_SPRINT, edge: 0 };
    }
    st.dir = null;
    if (e.ball.ownerId === me.id) {
      const gx = dir * PITCH.HALF_LENGTH - me.pos.x;
      const d = Math.hypot(gx, me.pos.z);
      if (d < 16 && st.wait <= 0) {
        st.shoot = 0.24;
        st.wait = 0.8;
        return { mx: dir, mz: 0, mag: 1, hold: HOLD_SHOOT, edge: EDGE_SHOOT_PRESS };
      }
      if (nd < 3 && st.wait <= 0 && Math.random() < 0.12) {
        st.wait = 0.4;
        return { mx: dir * 0.7, mz: me.pos.z > 0 ? -0.7 : 0.7, mag: 1, hold: 0, edge: EDGE_PASS_PRESS };
      }
      let mx = gx / d;
      let mz = -me.pos.z / d;
      if (near && nd < 5) mz += (me.pos.z >= near.pos.z ? 1 : -1) * 0.9 * (Math.abs(me.pos.z) > 14 ? -1 : 1);
      const l = Math.hypot(mx, mz) || 1;
      return { mx: mx / l, mz: mz / l, mag: 1, hold: HOLD_SPRINT, edge: 0 };
    }
    const b = e.ball.pos;
    const owner = e.players.find((p) => p.id === e.ball.ownerId);
    if (def !== 'rush' && owner?.team === 'blue' && !owner.isGK) {
      const d = Math.hypot(owner.pos.x - me.pos.x, owner.pos.z - me.pos.z);
      let edge = 0;
      if (def === 'cue') {
        st.cueT = me.duelNow ? (st.cueT || 0) + DT : 0; // (a human's reaction)
        if (st.cueT > 0.24 && st.wait <= 0) {
          edge = EDGE_SHOOT_PRESS;
          st.wait = 0.5;
        }
      }
      // too far from him: the press that starts the hold also takes the nearest man
      st.sw = Math.max(0, (st.sw || 0) - DT);
      if (d > 4.5 && st.sw <= 0) {
        edge |= EDGE_PASS_PRESS;
        st.sw = 0.5;
      }
      return { mx: 0, mz: 0, mag: 0, hold: HOLD_PASS | (d > 3.2 ? HOLD_SPRINT : 0), edge };
    }
    const tx = b.x - dir * 0.6 + e.ball.vel.x * 0.15 - me.pos.x;
    const tz = b.z + e.ball.vel.z * 0.15 - me.pos.z;
    const l = Math.hypot(tx, tz) || 1;
    let edge = 0;
    if (owner?.team === 'blue' && l < 2 && st.wait <= 0 && Math.random() < 0.15) {
      edge = EDGE_SHOOT_PRESS;
      st.wait = 1.1;
    }
    return { mx: tx / l, mz: tz / l, mag: 1, hold: l > 3 ? HOLD_SPRINT : 0, edge };
  };
}

function run(variant) {
  const [att, def, sw] = variant.split('/');
  const r = { min: 0, turn: 0, goals: [0, 0], shots: [0, 0], heavy: [0, 0], beat: [0, 0], perfect: 0, recv: [0, 0], won: 0, lostT: 0, passive: 0, fouls: 0, cue: 0, cues: 0, set: 0 };
  for (let m = 0; m < N; m++) {
    s = (SEED * 7919 + m * 104729) >>> 0;
    const inp = new RemoteInput();
    const e = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'] });
    const emit = e._emitEvent.bind(e);
    e._emitEvent = (v) => {
      const i = v.team === 'blue' ? 1 : 0;
      if (v.type === 'heavy_touch' && v.first) r.heavy[i]++;
      else if (v.type === 'first_touch') {
        if (v.beatId) r.beat[i]++;
        if (v.perfect) r.perfect++;
      } else if (v.type === 'foul' && v.team === 'red') r.fouls++;
      else if (v.type === 'tackle' && v.success && v.team === 'red' && v.playerId === e.controlledIds.red) r.won++;
      else if (v.type === 'tackle_fail' && v.playerId === e.controlledIds.red) r.lostT++;
      emit(v);
    };
    e.startMatch({ halfDurationSec: 60, difficulty: DIFF });
    e.touchDribble = true;
    e.rhythm = true;
    e.firstTouch = sw.includes('f');
    e.duel = sw.includes('d');
    const drive = bot(att, def);
    let team = null;
    let target = null;
    let wasNow = false;
    for (let i = 0; i < 60 * 170 && e.phase !== 'fulltime'; i++) {
      inp.applyPacket(drive(e));
      e.update(DT);
      if (e.phase !== 'playing') {
        team = null;
        continue;
      }
      r.min += DT / 60;
      const me = e.players.find((p) => p.id === e.controlledIds.red);
      if (me?.jockey) r.set += DT;
      if (me?.duelNow) {
        r.cue += DT;
        if (!wasNow) r.cues++;
      }
      wasNow = Boolean(me?.duelNow);
      const o = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
      if (o) {
        if (target === o.id) r.recv[o.team === 'blue' ? 1 : 0]++;
        if (team && team !== o.team) r.turn++;
        team = o.team;
      }
      target = o ? null : e.ball.passTargetId || (e.ball.vel && target);
    }
    for (const [i, t] of ['red', 'blue'].entries()) {
      r.shots[i] += e.stats.shots[t];
      r.goals[i] += e.score[t];
    }
  }
  return r;
}
const f = (x, d = 2) => (Number.isFinite(x) ? x : 0).toFixed(d);
for (const v of VARIANTS) {
  const r = run(v);
  const pm = (x) => f(x / r.min);
  const two = (a) => `${pm(a[0])} : ${pm(a[1])}`;
  console.log(
    `${v.padEnd(14)} ${DIFF} s${SEED}  goals ${two(r.goals)}  shots ${two(r.shots)}  turnovers ${pm(r.turn)}  bounced off ${f((100 * r.heavy[0]) / (r.recv[0] + r.heavy[0]), 1)} % : ${f((100 * r.heavy[1]) / (r.recv[1] + r.heavy[1]), 1)} %  marker beaten ${two(r.beat)}  won ${pm(r.won)} lost ${pm(r.lostT)} fouls ${pm(r.fouls)}  contain ${f(r.set / r.min, 1)} s/min, cues ${pm(r.cues)}, ${f(r.cue / Math.max(1, r.cues))} s each`
  );
}
