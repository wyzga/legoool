// OBRONA JAKO POJEDYNEK (src/game/duel.js). Checks:
//   - switched off nothing changes, seed for seed; Rozwałka / blind / AMP futbol ignore it, the server never sets it
//   - holding the button he stands off the carrier, goal-side, keeps up with him; the stick closes one side
//   - TERAZ! only after a moment in the stance, with the ball off the rival's foot and within reach
//   - a tackle in that moment is nearly always won and never a foul, one outside it is what it was
//   node scripts/test_duel.mjs
import fs from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_PASS, EDGE_SHOOT_PRESS } from '../src/game/remoteInput.js';
import { DUEL as D, duelPoint, stepDuel, duelWinP, duelCut, markDuelTackle } from '../src/game/duel.js';

let fails = 0;
const ok = (c, m) => {
  console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`);
  if (!c) fails++;
};
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- off = the old game (red's human holds the button all the time)
function hash(prep, opts = {}, sec = 25) {
  s = 4242;
  const inp = new RemoteInput();
  const e = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'] });
  e.startMatch({ halfDurationSec: 60, difficulty: 'normal', ...opts });
  prep(e);
  let h = 0;
  let now = false;
  for (let i = 0; i < sec * 60; i++) {
    inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold: HOLD_PASS, edge: i % 40 ? 0 : 4 });
    e.update(DT);
    h = (Math.imul(h, 31) + Math.round(e.ball.pos.x * 1e4) + Math.round(e.ball.pos.z * 1e4) * 7) | 0;
    if (i % 10 === 0 && e.getState().players.some((p) => p.duelNow)) now = true;
  }
  return { h, now };
}
const a = hash(() => {});
const b = hash((e) => (e.duel = false));
ok(new MatchEngine({ humanTeams: ['red'] }).duel === false, 'the engine starts without it');
ok(a.h === b.h && !b.now, 'switched off: the same match, no TERAZ!');
ok(hash((e) => (e.duel = true)).h !== a.h, 'switched on: another one');
for (const [name, opts] of [['Rozwałka', { mayhem: true }], ['blind futbol', { blind: true }], ['AMP futbol', { amp: true }]]) {
  ok(hash(() => {}, opts, 12).h === hash((e) => (e.duel = true), opts, 12).h, `${name}: the switch does nothing`);
}
ok(fs.readdirSync('server').filter((f) => f.endsWith('.js')).every((f) => !/engine\.duel\b/.test(fs.readFileSync(`server/${f}`, 'utf8'))), 'the online server never sets it');

// ---- the point he shuffles to
{
  const c = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const idle = { active: false, x: 0, z: 0 };
  const p = duelPoint(c, -1, 0, idle, false);
  ok(Math.abs(p.x + D.STAND_OFF) < 1e-9 && p.z === 0, 'goal-side, at arm\'s length');
  ok(Math.abs(duelPoint(c, -1, 0, idle, true).x + D.STEP_IN) < 1e-9, 'sprint: right onto him');
  const up = duelPoint(c, -1, 0, { active: true, x: 0, z: 1 }, false);
  ok(Math.abs(up.z - D.SIDE) < 1e-9 && Math.abs(up.x - p.x) < 1e-9, 'the stick to a side closes that side');
  const back = duelPoint(c, -1, 0, { active: true, x: -1, z: 0 }, false);
  ok(back.x < p.x - 1, 'the stick to his own goal: he drops off');
}

// ---- the stance itself
{
  const me = { id: 'm', team: 'red', pos: { x: -2, z: 0 } };
  const car = { id: 'c', team: 'blue', pos: { x: 0, z: 0 }, vel: { x: -7, z: 0 }, yaw: 0, speed: 7 };
  const e = { players: [me, car], ball: { pos: { x: -1, z: 0 }, touchDribble: true, touchOwner: 'c' } };
  const step = (n, hold = me) => {
    for (let i = 0; i < n; i++) stepDuel(e, hold, hold && car, 'red', DT);
  };
  step(40);
  ok(!me.duelNow, 'the ball at the boot: not yet');
  e.ball.pos.x = -1.9;
  step(1);
  ok(me.duelNow, 'the ball off the foot: TERAZ!');
  e.ball.pos.x = -1;
  step(12);
  ok(me.duelNow, 'it stays shown long enough for a finger');
  step(20);
  ok(!me.duelNow, '...and then it is over');
  me.duelT = 0;
  e.ball.pos.x = -1.9;
  step(5);
  ok(!me.duelNow, 'he has only just come: he has not read him yet');
  step(30);
  car.shield = true;
  step(1);
  ok(!me.duelNow, 'a man shielding the ball gives no such moment');
  car.shield = false;
  me.duelLatch = 0;
  step(1);
  markDuelTackle(me);
  ok(me.duelHit && duelWinP(me, 0.5) === D.WIN, 'a tackle in the moment');
  step(1, null);
  markDuelTackle(me);
  ok(!me.duelHit && duelWinP(me, 0.5) === 0.5, 'let go of the button: an ordinary one');
  ok(duelCut({ duelT: 1 }, 0.6) > 0.6 && duelCut({ duelT: 0 }, 0.6) === 0.6, 'set, he cuts out more passes');
}

// ---- whole matches: the button held, a poke on TERAZ! (after a human's reaction) or at any time in reach
function play(when) {
  const r = { won: 0, lost: 0, fouls: 0, timed: 0, cues: 0, dist: [], min: 0 };
  for (let m = 0; m < 9; m++) {
    s = m * 7919 + 11;
    const inp = new RemoteInput();
    let last = false;
    let pressed = false;
    const e = new MatchEngine({
      inputs: { red: inp },
      humanTeams: ['red'],
      onEvent: (v) => {
        const mine = v.playerId === e.controlledIds.red;
        if (v.type === 'tackle' && v.success && mine && v.tackleKind === 'poke') {
          r.won++;
          if (v.timed) r.timed++;
        } else if (v.type === 'tackle_fail' && mine) r.lost++;
        else if (v.type === 'foul' && v.team === 'red') r.fouls++;
      },
    });
    e.startMatch({ halfDurationSec: 60, difficulty: 'normal' });
    e.touchDribble = e.rhythm = e.duel = true;
    let t = 0;
    let wait = 0;
    let sw = 0;
    for (let i = 0; i < 8000 && e.phase !== 'fulltime'; i++) {
      const me = e.players.find((p) => p.id === e.controlledIds.red);
      const o = e.players.find((p) => p.id === e.ball.ownerId);
      const d = o ? Math.hypot(o.pos.x - me.pos.x, o.pos.z - me.pos.z) : 99;
      wait -= DT;
      sw -= DT;
      let edge = 0;
      t = me.duelNow ? t + DT : 0;
      if (me.duelNow && !last) r.cues++;
      last = me.duelNow;
      if (wait <= 0 && (when === 'now' ? t > 0.2 : o?.team === 'blue' && d < 2.6 && !me.duelNow)) {
        edge = EDGE_SHOOT_PRESS;
        wait = 0.7;
        pressed = true;
      } else if (o?.team === 'blue' && d > 4.5 && sw <= 0) {
        edge = 4;
        sw = 0.5;
      }
      if (e.phase === 'playing') r.min += DT / 60;
      if (me.jockey && d < 3) r.dist.push(d);
      inp.applyPacket({ mx: 0, mz: 0, mag: 0, hold: HOLD_PASS | (d > 3.2 ? 1 : 0), edge });
      e.update(DT);
    }
    void pressed;
  }
  return r;
}
const now = play('now');
const any = play('any');
const share = (r) => r.won / Math.max(1, r.won + r.lost);
console.log(`     TERAZ!: ${(now.cues / now.min).toFixed(1)} a minute; pokes on it: ${now.won} won (${now.timed} in the moment), ${now.lost} lost; at any other time: ${any.won} won, ${any.lost} lost`);
ok(now.cues / now.min > 0.8, 'the moment comes often enough to play for it');
ok(now.timed > 4, 'a human\'s reaction is quick enough for it');
ok(share(now) > 0.85 && share(now) > share(any) + 0.2, `waiting pays: ${Math.round(100 * share(now))} % against ${Math.round(100 * share(any))} %`);
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
