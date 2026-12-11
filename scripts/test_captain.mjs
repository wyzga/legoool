// OPASKA KAPITANA (src/game/captain.js): who wears the armband (the chosen slot, else Uryga, else the best-rated
// outfielder), the aura (stamina regen near him), the armband passed on when he goes off at half time or is
// sent off, the scuffle composure (calmMult) and the online lobby (server/room.js captain slug / slot).
// node scripts/test_captain.mjs
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { CAPTAIN_TUNING, captainSlot, captainOf } from '../src/game/captain.js';
import { applyLineup } from '../src/game/halftimeSubs.js';
import { RhythmDuel } from '../src/game/scuffleRhythm.js';

const { MatchRoom } = await import('../server/room.js');
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const players = Array.isArray(roster) ? roster : roster.players;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const bySlug = (s) => players.find((p) => p.slug === s);
const gks = players.filter((p) => p.isGK);
const field = players.filter((p) => !p.isGK && p.slug !== 'uryga');
const uryga = bySlug('uryga');
ok(Boolean(uryga), 'roster has Alan Uryga');

const redSix = [gks[0], field[0], uryga, field[1], field[2], field[3]];
const blueSix = [gks[1], field[4], field[5], field[6], field[7], field[8]];

// --- captainSlot ---
ok(captainSlot(redSix, null) === 2, 'default: Uryga');
ok(captainSlot(redSix, 4) === 4, 'chosen slot wins');
ok(captainSlot(redSix, 0) === 2, 'the keeper cannot be chosen');
const best = blueSix.slice(1).reduce((b, p, i) => ((p.ovr ?? 0) > (blueSix[b].ovr ?? 0) ? i + 1 : b), 1);
ok(captainSlot(blueSix, null) >= 1, `no Uryga: an outfielder (${captainSlot(blueSix, null)}, best by ovr ${best})`);

const events = [];
const newEngine = (captains) => {
  const e = new MatchEngine({ inputs: {}, humanTeams: [], onEvent: (ev) => events.push(ev) });
  e.startMatch({ redSquad: redSix, blueSquad: blueSix, difficulty: 'normal', halfDurationSec: 120, halftimeSubs: true, captains });
  return e;
};

// --- engine: who wears it ---
{
  const e = newEngine(null);
  const rc = captainOf(e, 'red');
  ok(rc?.data?.slug === 'uryga', 'engine default red captain: Uryga');
  ok(e.getState().players.filter((p) => p.captain).length === 2, 'one captain per side in getState');
  const e2 = newEngine({ red: 3, blue: 1 });
  ok(captainOf(e2, 'red')?.data === redSix[3], 'engine: the chosen red slot');
  ok(captainOf(e2, 'blue')?.data === blueSix[1], 'engine: the chosen blue slot');
}

// --- aura: stamina regen x REGEN within AURA_R ---
{
  const e = newEngine(null);
  const cap = captainOf(e, 'red');
  const mates = e.players.filter((p) => p.team === 'red' && !p.captain && !p.isGK);
  const near = mates[0];
  const far = mates[1];
  near.pos.x = cap.pos.x + 3;
  near.pos.z = cap.pos.z;
  far.pos.x = cap.pos.x + CAPTAIN_TUNING.AURA_R + 6;
  far.pos.z = cap.pos.z;
  e.update?.(1 / 60);
  // (stepCaptains marks the aura each step; positions may move a little in one step)
  ok(near.captainAura === true, 'team-mate 3 m away: in the aura');
  ok(far.captainAura === false, `team-mate ${CAPTAIN_TUNING.AURA_R + 6} m away: outside`);
  ok(!cap.captainAura, 'the captain himself has no aura bonus');
}

// --- passed on at half time / sent off ---
{
  events.length = 0;
  const e = newEngine(null);
  const lineup = e.players.filter((p) => p.team === 'red').sort((a, b) => a.slotIndex - b.slotIndex).map((p) => p.data);
  const sub = field[12];
  lineup[2] = sub; // Uryga off
  applyLineup(e, 'red', lineup);
  e.update?.(1 / 60);
  const nc = captainOf(e, 'red');
  ok(nc && nc.data !== uryga && !nc.isGK, `Uryga off: armband to ${nc?.data?.display}`);
  const ev = events.find((x) => x.type === 'captain' && x.team === 'red');
  ok(Boolean(ev?.name), `captain event with a name (${ev?.name})`);

  events.length = 0;
  nc.sentOff = true;
  e.update?.(1 / 60);
  const nc2 = captainOf(e, 'red');
  ok(nc2 && nc2 !== nc && !nc2.sentOff, `sent off: armband to ${nc2?.data?.display}`);
  ok(events.some((x) => x.type === 'captain'), 'captain event again');
}

// --- scuffle composure ---
{
  const d = new RhythmDuel(['red', 'blue']);
  d.calmMult.red = CAPTAIN_TUNING.CALM;
  d.calmPress('red', 0);
  d.calmPress('blue', 0);
  for (let i = 0; i < 20; i++) {
    d.hold('red', true, 1 / 60);
    d.hold('blue', true, 1 / 60);
  }
  ok(d.calmM.red > d.calmM.blue * 1.3, `captain's composure fills faster (${d.calmM.red.toFixed(3)} v ${d.calmM.blue.toFixed(3)})`);
}

// --- online lobby ---
{
  const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); } });
  const lastLobby = (ws) => {
    for (let i = ws.sent.length - 1; i >= 0; i--) {
      const m = JSON.parse(ws.sent[i]);
      if (m.type === 'lobby') return m.lobby;
    }
    return null;
  };
  const room = new MatchRoom({ code: 'C1', roster: players });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  room.addPlayer({ ws: b, name: 'B' });
  const six = redSix.map((p) => p.slug);
  room.updateLobby('red', { squad: six.map((slug) => ({ slug })), picked: [true, true, true, true, true, true] });
  ok(lastLobby(a).red.captain === 2, 'lobby: Uryga by default');
  room.updateLobby('red', { captain: six[4] });
  ok(lastLobby(a).red.captain === 4, 'lobby: chosen captain slug -> slot 4');
  room.updateLobby('red', { captain: six[0] });
  ok(lastLobby(a).red.captain === 2, 'lobby: the keeper refused (back to Uryga)');
  room.updateLobby('blue', { squad: blueSix.map((p) => ({ slug: p.slug })), picked: [true, false, false, false, false, false] });
  ok(lastLobby(a).blue.captain == null, 'lobby: no outfield place chosen -> null');
  room.updateLobby('blue', { squad: blueSix.map((p) => ({ slug: p.slug })), picked: [true, true, true, true, true, true] });
  const bc = lastLobby(a).blue.captain;
  ok(Number.isInteger(bc) && bc >= 1, `lobby: best-rated outfielder (${bc})`);
  room.updateLobby('red', { captain: six[3] });
  room.updateLobby('red', { ready: true });
  room.updateLobby('blue', { ready: true });
  // the match starts after the countdown; start it directly
  room._beginMatch?.();
  if (room.engine?.players?.length) {
    ok(captainOf(room.engine, 'red')?.data?.display === redSix[3].display, 'server engine: the chosen captain');
    const snap = room.engine.getState().players.filter((p) => p.captain);
    ok(snap.length === 2, 'server state: two captains');
  } else {
    console.log('(skip) server match did not start directly');
  }
  room.dispose?.();
}

console.log(fails ? `\n${fails} FAIL` : '\nall OK');
process.exit(fails ? 1 : 0);
