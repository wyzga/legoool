// How long can a rival hold the ball up in front of my penalty area? (ZASTAWIENIE, shielding.js; the team-mate's
// help, ai.js CASE 4.) A man of blue stands with the ball 18 m from red's goal; red's human goes for it in one of
// several ways, everybody else is the ordinary AI. Prints, per way: won back after 3 / 6 / 10 s, the median time,
// the fouls given away.
// One carrier / one way at a time (to run them side by side): the name's first letters.
//   node scripts/sim_shield_hold.mjs [trials] [trzyma|odnawia|KOMPUTER] [krycie|wokol|odbior]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SHIELD, HOLD_PASS, HOLD_SPRINT, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

const N = Number(process.argv[2]) || 80;
const ONLY = process.argv[3] || '';
const WAY = process.argv[4] || '';
const DT = 1 / 60;
const SEC = 14;
let s = 5;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const FREE = { mx: 0, mz: 0, hold: 0, edge: 0 };

// red's human: a packet per tick from the picture
const toward = (a, x, z) => {
  const dx = x - a.pos.x;
  const dz = z - a.pos.z;
  const l = Math.hypot(dx, dz) || 1;
  return { mx: dx / l, mz: dz / l, mag: 1 };
};
export const POLICIES = {
  krycie: () => ({ ...FREE, hold: HOLD_PASS }),
  'krycie+zawolaj': () => ({ ...FREE, hold: HOLD_PASS | HOLD_SHIELD }),
  wokol: ({ me, own }) => {
    // round to the front of him, where the ball is
    const f = { x: own.pos.x + Math.sin(own.yaw) * 1.1, z: own.pos.z + Math.cos(own.yaw) * 1.1 };
    return { ...FREE, ...toward(me, f.x, f.z) };
  },
  odbior: ({ me, ball, i }) => ({ ...FREE, ...toward(me, ball.pos.x, ball.pos.z), edge: i % 50 === 20 ? EDGE_SHOOT_PRESS : i % 50 === 24 ? EDGE_SHOOT_RELEASE : 0 }),
};
const CARRIERS = {
  'trzyma': (t) => (t > 0.05 ? HOLD_SHIELD : 0),
  'odnawia co 2,4 s': (t) => (t % 2.4 < 0.05 ? 0 : HOLD_SHIELD),
};

export function trial(seed, policy, holdOf, { half = 900 } = {}) {
  s = seed;
  const inR = new RemoteInput();
  const inB = new RemoteInput();
  const events = [];
  const human = Boolean(holdOf);
  const engine = new MatchEngine({ inputs: { red: inR, blue: inB }, humanTeams: human ? ['red', 'blue'] : ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: half, difficulty: 'normal' });
  for (let i = 0; i < 520; i++) {
    inR.applyPacket(FREE);
    inB.applyPacket(FREE);
    engine.update(DT);
  }
  if (engine.phase !== 'playing') return null;
  const goalX = -attackDir('red') * PITCH.HALF_LENGTH;
  const out = Math.sign(-goalX);
  const own = engine.players.find((p) => p.id === 'blue_5');
  const me = engine.players.find((p) => p.id === 'red_2');
  const z = (Math.random() - 0.5) * 12;
  const spread = { red: [[9, -5], [9, 5], [16, -7], [24, 6]], blue: [[14, -9], [15, 9], [27, 0], [36, 4]] };
  for (const team of ['red', 'blue']) {
    let k = 0;
    for (const p of engine.players) {
      if (p.team !== team || p.isGK || p === own || p === me) continue;
      const [d, pz] = spread[team][k++ % 4];
      Object.assign(p.pos, { x: goalX + out * d, z: pz });
      p.vel.x = p.vel.z = 0;
    }
  }
  for (const p of engine.players) Object.assign(p, { stunTimer: 0, tackleTimer: 0, tackleCooldown: 0, kickWind: null, kickTimer: 0, aerial: null, passTurn: null });
  Object.assign(own.pos, { x: goalX + out * 18, z });
  Object.assign(me.pos, { x: goalX + out * 15.6, z });
  own.vel.x = own.vel.z = me.vel.x = me.vel.z = 0;
  own.stamina = me.stamina = 0.9;
  engine._giveBallTo(own);
  engine._setControlled(me.id, 'red');
  if (human) engine._setControlled(own.id, 'blue');
  events.length = 0;
  for (let i = 0; i < SEC * 60; i++) {
    const t = i * DT;
    const act = engine.players.find((p) => p.id === engine.controlledIds.red);
    const carrier = engine.players.find((p) => p.id === engine.ball.ownerId) || own;
    inR.applyPacket(policy({ me: act, own: carrier, ball: engine.ball, i }));
    if (human) inB.applyPacket({ ...FREE, hold: holdOf(t) });
    engine.update(DT);
    const foul = events.find((e) => e.type === 'foul' || e.type === 'advantage');
    if (foul) return { end: 'faul', t, by: foul.playerId === me.id ? 'faul: ja' : foul.team === 'red' ? 'faul: kolega' : 'faul: rywal' };
    if (engine.phase !== 'playing') return { end: 'inne', t, by: `${engine.phase}/${engine.setPiece?.type}` };
    const o = engine.players.find((p) => p.id === engine.ball.ownerId);
    if (o && o.team === 'red') return { end: 'odbior', t, by: o.id === me.id ? 'ja' : 'kolega' };
    if (!human && engine.ball.ownerId !== own.id) return { end: 'oddal', t };
  }
  return { end: 'trzyma', t: SEC };
}

if (process.argv[1]?.endsWith('sim_shield_hold.mjs')) {
  const run = (name, hold) => {
    if (!name.includes(ONLY)) return;
    console.log(`\n${name}`);
    for (const [pn, pol] of Object.entries(POLICIES)) {
      if (!pn.startsWith(WAY)) continue;
      const r = [];
      for (let k = 0; k < N; k++) {
        const x = trial(1000 + k * 97, pol, hold);
        if (x) r.push(x);
      }
      const pc = (f) => `${Math.round((100 * r.filter(f).length) / r.length)}%`.padStart(4);
      const won = r.map((x) => (x.end === 'odbior' ? x.t : 99)).sort((a, b) => a - b);
      console.log(
        `  ${pn.padEnd(16)} odebrane do 3 s ${pc((x) => x.end === 'odbior' && x.t <= 3)}, 6 s ${pc((x) => x.end === 'odbior' && x.t <= 6)}, 10 s ${pc((x) => x.end === 'odbior' && x.t <= 10)} | mediana ${won[won.length >> 1] > 90 ? '>14' : won[won.length >> 1].toFixed(1)} s | faul ${pc((x) => x.end === 'faul')} | dalej trzyma ${pc((x) => x.end === 'trzyma')} | oddal/inne ${pc((x) => x.end === 'oddal' || x.end === 'inne')} | ${JSON.stringify(r.reduce((a, x) => (x.by ? { ...a, [x.by]: (a[x.by] || 0) + 1 } : a), {}))}`
      );
    }
  };
  for (const [n, h] of Object.entries(CARRIERS)) run(`CZLOWIEK zastawia: ${n}`, h);
  run('KOMPUTER z pilka', null);
}
