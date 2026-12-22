// node scripts/sim_rhythm.mjs [matches=24] [seed=1] [difficulty=normal]
// RYTM MECZU (src/game/rhythm.js) against the old computer, same seeds with the switch off and on:
//   ai  - the computer plays both sides
//   bot - red is a simple "human" (runs at goal, dodges, passes when pressed, shoots near the box, presses the
//         carrier): the goal difference says whether the change made the game harder or easier
// A possession = from the moment a side has the ball until the other side has it.
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, HOLD_SHOOT, EDGE_PASS_PRESS, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

const N = Number(process.argv[2]) || 24;
const SEED = Number(process.argv[3]) || 1;
const DIFF = process.argv[4] || 'normal';
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const IDLE = { mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 };

function bot() {
  const st = { shoot: 0, wait: 0 };
  return (e) => {
    const me = e.players.find((p) => p.id === e.controlledIds.red);
    if (!me) return IDLE;
    const dir = attackDir('red');
    const rivals = e.players.filter((p) => p.team === 'blue' && !p.isGK);
    st.wait = Math.max(0, st.wait - DT);
    if (st.shoot > 0) {
      st.shoot -= DT;
      return { mx: dir * 0.8, mz: me.pos.z > 0 ? -0.6 : 0.6, mag: 1, hold: st.shoot > 0 ? HOLD_SHOOT : 0, edge: st.shoot > 0 ? 0 : EDGE_SHOOT_RELEASE };
    }
    if (e.ball.ownerId === me.id) {
      const gx = dir * PITCH.HALF_LENGTH - me.pos.x;
      const d = Math.hypot(gx, me.pos.z);
      let near = null;
      let nd = 99;
      for (const r of rivals) {
        const k = Math.hypot(r.pos.x - me.pos.x, r.pos.z - me.pos.z);
        if (k < nd) [nd, near] = [k, r];
      }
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
    // off the ball: at the ball a little goal-side, a poke when he is on it
    const b = e.ball.pos;
    const tx = b.x - dir * 0.6 + e.ball.vel.x * 0.15 - me.pos.x;
    const tz = b.z + e.ball.vel.z * 0.15 - me.pos.z;
    const l = Math.hypot(tx, tz) || 1;
    let edge = 0;
    const owner = e.players.find((p) => p.id === e.ball.ownerId);
    if (owner?.team === 'blue' && l < 2 && st.wait <= 0 && Math.random() < 0.15) {
      edge = EDGE_SHOOT_PRESS;
      st.wait = 1.1;
    }
    return { mx: tx / l, mz: tz / l, mag: 1, hold: l > 3 ? HOLD_SPRINT : 0, edge };
  };
}

function run(mode, on) {
  const side = () => ({ poss: 0, sec: 0, passes: 0, comp: 0, long: 0, switches: 0, shots: 0, goals: 0, short: 0, chain: [] });
  const r = { min: 0, red: side(), blue: side(), ends: {}, goalsFrom: {}, tackles: 0, cuts: 0, fouls: 0 };
  for (let m = 0; m < N; m++) {
    s = (SEED * 7919 + m * 104729) >>> 0;
    const inp = new RemoteInput();
    const e = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'] });
    const emit = e._emitEvent.bind(e);
    let pass = null;
    let why = '-';
    e._emitEvent = (v) => {
      if (v.type === 'pass') {
        r[v.team].passes++;
        pass = { team: v.team, z: v.pos?.z ?? 0 };
      } else if (v.type === 'tackle') r.tackles++;
      else if (v.type === 'interception') r.cuts++;
      else if (v.type === 'foul') r.fouls++;
      if (v.team === 'red' || v.type === 'heavy_touch' || v.type === 'shot') why = v.type === 'tackle' || v.type === 'interception' || v.type === 'heavy_touch' || v.type === 'shot' || v.type === 'pass' ? v.type : why;
      else if (v.type === 'pass') why = 'own pass';
      if (v.type === 'goal') r.goalsFrom[`${v.team} ${e._rhythm?.plan || '-'}`] = (r.goalsFrom[`${v.team} ${e._rhythm?.plan || '-'}`] || 0) + 1;
      emit(v);
    };
    e.startMatch({ halfDurationSec: 60, difficulty: DIFF });
    e.touchDribble = true;
    e.rhythm = on;
    let drive = null;
    if (mode === 'ai') {
      e.humanTeams = [];
      e.controlledIds.red = null;
      e.mateDifficulty = e.difficulty;
    } else drive = bot();
    let team = null;
    let plan = '';
    let sec = 0;
    let n = 0;
    let last = null;
    const close = () => {
      if (!team) return;
      const t = r[team];
      t.poss++;
      t.sec += sec;
      t.chain.push(n);
      if (n >= 4) t.long++;
      if (sec < 1.5) t.short++;
      sec = 0;
      n = 0;
    };
    for (let i = 0; i < 60 * 170 && e.phase !== 'fulltime'; i++) {
      if (drive) inp.applyPacket(drive(e));
      e.update(DT);
      if (e.phase !== 'playing') {
        close();
        team = null;
        last = null;
        pass = null;
        continue;
      }
      r.min += DT / 60;
      const o = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
      if (o && o.team !== team) {
        if (team === 'blue') {
          const k = `${plan}: ${why}`;
          r.ends[k] = (r.ends[k] || 0) + 1;
        }
        close();
        team = o.team;
        pass = null;
        last = o.id;
      } else if (o && o.id !== last) {
        if (pass && pass.team === o.team) {
          r[o.team].comp++;
          n++;
          if (Math.abs(o.pos.z - pass.z) > 13) r[o.team].switches++;
        }
        pass = null;
        last = o.id;
      }
      if (team) sec += DT;
      if (o?.team === 'blue') {
        plan = e.rhythm ? e._rhythm?.plan : 'old';
        why = sec < 0.05 ? '-' : why;
      }
    }
    close();
    for (const t of ['red', 'blue']) {
      r[t].shots += e.stats.shots[t];
      r[t].goals += e.score[t];
    }
  }
  return r;
}
const f = (x, d = 2) => (Number.isFinite(x) ? x : 0).toFixed(d);
function row(name, r) {
  const pm = (v) => f(v / r.min);
  const line = (t, q) => `   ${t.padEnd(5)} possession ${f(q.sec / q.poss)} s, ${f(q.comp / q.poss)} passes in it (4+ ${Math.round((100 * q.long) / q.poss)} %, under 1.5 s ${Math.round((100 * q.short) / q.poss)} %)  passes ${pm(q.passes)}/min, ${Math.round((100 * q.comp) / q.passes)} % arrive  switches ${pm(q.switches)}  shots ${pm(q.shots)}  goals ${pm(q.goals)}`;
  console.log(`${name}: turnovers ${pm(r.red.poss + r.blue.poss)}/min  tackles ${pm(r.tackles)}  cut out ${pm(r.cuts)}  fouls ${pm(r.fouls)}\n${line('red', r.red)}\n${line('blue', r.blue)}`);
  if (process.argv[6]) console.log('   blue loses it:', Object.entries(r.ends).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '), '\n   goals:', JSON.stringify(r.goalsFrom));
}
const only = process.argv[5]; // ai | bot, ai+ | bot+ = only the new one, ai- | bot- = only the old one
for (const mode of ['ai', 'bot']) {
  if (only && !only.startsWith(mode)) continue;
  if (!only?.endsWith('+')) row(`${mode} before`, run(mode, false));
  if (!only?.endsWith('-')) row(`${mode} now   `, run(mode, true));
}
