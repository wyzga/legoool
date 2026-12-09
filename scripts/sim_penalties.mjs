import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
const N = Number(process.argv[2]) || 200;
const FORCE = process.argv[3] || ''; // 'panenka' forces the AI plan
let goals = 0, saves = 0, other = 0, panenkas = 0, trace = [];
for (let i = 0; i < N; i++) {
  const ev = [];
  const input = new RemoteInput();
  const engine = new MatchEngine({ inputs: { red: input }, humanTeams: [], onEvent: (e) => ev.push(e) });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  for (let k = 0; k < 400 && engine.phase !== 'playing'; k++) engine.update(1 / 60);
  engine.isHumanTeam = () => false;
  engine._setupSetPiece({ type: 'penalty', team: 'red', foul: true, pos: { x: 22.5, z: 0 } });
  if (FORCE === 'panenka' && engine.setPiece) engine.setPiece.aiPlan = { kind: 'shot', panenka: true, z: 0, y: 1.55, power: 0.4 };
  const gk = engine.players.find((p) => p.team === 'blue' && p.isGK);
  let t = 0, done = null, maxZ = 0, minZ = 0, sawTaunt = 0;
  while (t < 12 && !done) {
    engine.update(1 / 60); t += 1 / 60;
    if (gk.gkTaunt) { sawTaunt = Math.max(sawTaunt, gk.gkTaunt.t); maxZ = Math.max(maxZ, gk.pos.z); minZ = Math.min(minZ, gk.pos.z); }
    if (i === 0 && Math.round(t * 60) % 15 === 0) trace.push(`${t.toFixed(2)} ph=${engine.phase} gk x=${gk.pos.x.toFixed(2)} z=${gk.pos.z.toFixed(2)} pose=${gk.gkPose} taunt=${gk.gkTaunt ? gk.gkTaunt.t.toFixed(2) : '-'} ball=${engine.ball.pos.x.toFixed(1)},${engine.ball.pos.y.toFixed(2)},${engine.ball.pos.z.toFixed(2)}`);
    for (const e of ev.splice(0)) {
      if (e.type === 'shot' && e.panenka) panenkas++;
      if (e.type === 'goal') done = 'goal';
      if (e.type === 'save' || e.type === 'gk_catch' || e.type === 'catch') done = done || 'save';
    }
    if (!done && engine.setPieceLive == null && engine.phase === 'playing' && t > 1 && engine.ball.pos.x < 15) done = 'other';
  }
  if (done === 'goal') goals++; else if (done === 'save') saves++; else other++;
  if (i < 3) console.log(`#${i} ${done} taunt=${sawTaunt.toFixed(2)} z=[${minZ.toFixed(2)},${maxZ.toFixed(2)}]`);
}
console.log(trace.slice(0, 40).join('\n'));
console.log({ N, goals, saves, other, panenkas });
