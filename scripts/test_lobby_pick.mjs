// Online lobby: choosing the six by slug, a Twierdza club by slug (no more dropped sockets), the places
// not chosen drawn at the start, and the quick match's pick clock (room.js PICK_SEC).
// node scripts/test_lobby_pick.mjs
import { readFileSync } from 'node:fs';
process.env.HWG_PICK_SEC = '1';
const { MatchRoom } = await import('../server/room.js');
const { CLUBS } = await import('../src/fortress/clubs.js');

const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const players = Array.isArray(roster) ? roster : roster.players;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); } });
const lastLobby = (ws) => {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    const m = JSON.parse(ws.sent[i]);
    if (m.type === 'lobby') return m.lobby;
  }
  return null;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gks = players.filter((p) => p.isGK);
const field = players.filter((p) => !p.isGK);

// --- friend room: no clock, a chosen place kept, the rest drawn at the start ---
{
  const room = new MatchRoom({ code: 'T1', roster: players });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  room.addPlayer({ ws: b, name: 'B' });
  let l = lastLobby(a);
  ok(l.pickLeftMs == null, 'friend room: no pick clock');
  ok(l.red.picked.every((p) => !p) && l.red.slugs.length === 6, 'six places, none chosen yet');

  const six = [gks[0], ...field.slice(0, 5)].map((p) => p.slug);
  room.updateLobby('red', { squad: six.map((slug) => ({ slug })), picked: [true, true, false, false, false, false] });
  l = lastLobby(a);
  ok(l.red.slugs.join() === six.join() && l.red.picked[0] && l.red.picked[1] && !l.red.picked[2], 'slug-only squad accepted with its picked places');

  room.updateLobby('red', { squad: six.map((slug) => ({ slug: slug + 'x' })), picked: [true, true, true, true, true, true] });
  ok(lastLobby(a).red.slugs.join() === six.join(), 'unknown slugs refused (squad kept)');

  room.updateLobby('red', { ready: true });
  room.updateLobby('blue', { ready: true });
  l = lastLobby(a);
  ok(l.status === 'countdown', 'both ready: countdown');
  ok(l.red.picked.every(Boolean) && l.blue.picked.every(Boolean), 'every place filled at the start');
  ok(l.red.slugs[0] === six[0] && l.red.slugs[1] === six[1], 'the chosen places stay');
  ok(new Set(l.red.slugs).size === 6 && new Set(l.blue.slugs).size === 6, 'no player twice');
  ok(gks.some((p) => p.slug === l.blue.slugs[0]) && l.blue.slugs.slice(1).every((s) => field.some((p) => p.slug === s)), 'a keeper in goal, outfield elsewhere');
  ok(l.red.squad.length === 6 && l.red.squad.every((p) => p.display), 'server squad rebuilt');
  room.dispose();
}

// --- Twierdza club by slug ---
{
  const room = new MatchRoom({ code: 'T2', roster: players });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  room.addPlayer({ ws: b, name: 'B' });
  const club = CLUBS[0];
  const full = JSON.stringify({ type: 'update_lobby', blueClubId: club.id, squad: club.squad.slice(0, 6), ready: false }).length;
  const slim = JSON.stringify({ type: 'update_lobby', blueClubId: club.id, squad: club.squad.slice(0, 6).map((p) => ({ slug: p.slug })), picked: [true, true, true, true, true, true], ready: false }).length;
  ok(slim < 2048, `club message by slug: ${slim} B (with portraits it was ${Math.round(full / 1024)} KB)`);
  room.updateLobby('blue', { blueClubId: club.id, squad: club.squad.slice(0, 6).map((p) => ({ slug: p.slug })), ready: false });
  const l = lastLobby(b);
  ok(l.settings.blueClubId === club.id && l.blue.picked.every(Boolean), 'club six accepted, all places chosen (old-client style, no picked)');
  ok(l.blue.squad.map((p) => p.surname).join() === club.squad.slice(0, 6).map((p) => p.surname).join(), 'club squad is the club');
  room.dispose();
}

// --- quick match: the clock runs out, places drawn, the match starts ---
{
  const room = new MatchRoom({ code: 'T3', roster: players, isQuickMatch: true });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  ok(lastLobby(a).pickLeftMs == null, 'quick match, one seated: no clock yet');
  room.addPlayer({ ws: b, name: 'B' });
  const l0 = lastLobby(a);
  ok(l0.pickLeftMs > 500 && l0.pickLeftMs <= 1000, `clock armed with both seated (${l0.pickLeftMs} ms)`);
  await sleep(1150);
  const l = lastLobby(a);
  ok(l.status === 'countdown' || room.status === 'playing' || room.status === 'countdown', `time up: the match starts (${room.status})`);
  ok(l.red.ready && l.blue.ready && l.red.picked.every(Boolean) && l.blue.picked.every(Boolean), 'both ready, every place drawn');
  room.dispose();
}

// --- quick match: a player leaves, the clock stops ---
{
  const room = new MatchRoom({ code: 'T4', roster: players, isQuickMatch: true });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  room.addPlayer({ ws: b, name: 'B' });
  room.handleDisconnect('blue');
  ok(!room._pickTimer && room.pickDeadline == null, 'a player leaves: the clock stops');
  await sleep(1150);
  ok(room.status === 'lobby', 'no start without the rival');
  room.dispose();
}

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
