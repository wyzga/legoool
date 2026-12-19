// node scripts/test_late_start.mjs — OSTATNIA SZANSA: Wisła – Królewscy Saragossa, 28.09.2000 (game/lateStart.js):
// 88:00 at 3:1 with the ball in Sarnat's hands, a goal before the whistle, extra time without a goal, the penalties
import { readFileSync } from 'node:fs';
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const {
  COMEBACK_ACTION_IDS, COMEBACK_WIN_IDS, getComebackScenario, hasLateStart, hasPenaltyStart, isMatchOnly, wholeMatchOpen,
  comebackRedSquad, readComebackProgress, recordComebackWin, WISLA_2000,
} = await import('../src/game/comebackMode.js');
const { LateStart, LATE_START_TUNING: LT } = await import('../src/game/lateStart.js');
const { MatchEngine } = await import('../src/game/matchEngine.js');
const { RemoteInput } = await import('../src/game/remoteInput.js');
const { getClub, wislaRetroKit } = await import('../src/fortress/clubs.js');
const { tieWinner } = await import('../src/game/shootout.js');
const { hasFloodlights, seatEmpty } = await import('../src/scene/reymonta1998.js');
const { PITCH } = await import('../src/game/constants.js');

let pass = 0;
let fail = 0;
const ok = (c, m) => {
  if (c) pass++;
  else {
    fail++;
    console.log('FAIL', m);
  }
};

// ---- the scenario ------------------------------------------------------------------------------
const sc = getComebackScenario('saragossa');
ok(Boolean(sc) && hasLateStart(sc) && !hasPenaltyStart(sc) && isMatchOnly(sc), 'saragossa: a match with its last minutes to win');
ok(sc.date === '2000-09-28' && sc.kickoff === '15:00' && sc.daytime === 'day' && sc.venue === 'reymonta2000' && sc.era === 2000, '28.09.2000, 15:00, by day, the Reymonta of 2000');
ok(sc.firstLeg.red === 1 && sc.firstLeg.blue === 4 && sc.result.red === 4 && sc.result.blue === 1 && sc.pens.red === 4 && sc.pens.blue === 3, '1:4 in Zaragoza, 4:1 and 4:3 on penalties that day');
ok(sc.lateStart.minute === 88 && sc.lateStart.score.red === 3 && sc.lateStart.score.blue === 1, 'the action: 88th minute, 3:1');
ok(!COMEBACK_ACTION_IDS.includes('saragossa') && COMEBACK_WIN_IDS.includes('saragossa'), 'not a ComebackMode action, but one to win');
store.clear();
ok(!wholeMatchOpen(sc, readComebackProgress()), 'the whole match locked until the action is won');
recordComebackWin('saragossa', { hero: true });
ok(wholeMatchOpen(sc, readComebackProgress()), 'won: the whole match opens');
store.clear();
ok(wholeMatchOpen(getComebackScenario('pasy32'), {}) && wholeMatchOpen(getComebackScenario('blues36'), {}), '1932 and 1936 stay open');

// ---- Wisła of that afternoon (real names, UEFA match sheet numbers), the takers of that day --------------------
const want = [['Artur', 'Sarnat', '1'], ['Marcin', 'Baszczyński', '4'], ['Arkadiusz', 'Głowacki', '6'], ['Marek', 'Zając', '15'], ['Kazimierz', 'Moskal', '7'], ['Tomasz', 'Frankowski', '21']];
ok(WISLA_2000.length === 6 && WISLA_2000.every((p, i) => p.firstName === want[i][0] && p.surname === want[i][1].toUpperCase() && p.num === want[i][2]), 'Sarnat 1, Baszczyński 4, Głowacki 6, Zając 15, Moskal 7 (in for Żurawski), Frankowski 21');
ok(WISLA_2000[0].isGK && WISLA_2000.filter((p) => p.isGK).length === 1, 'Sarnat in goal');
ok(new Set(WISLA_2000.map((p) => p.idx)).size === 6 && WISLA_2000.every((p) => p.idx > 1000), 'their own idx');
ok(sc.lateStart.takers.join() === 'w00-moskal,w00-zajac,w00-glowacki,w00-baszczynski,w00-frankowski', 'the takers of that day in their order (Moskal in place of Żurawski)');
ok(sc.lateStart.takers.every((slug) => WISLA_2000.some((p) => p.slug === slug)), 'every taker on the pitch');
ok(sc.hero === 'w00-frankowski' && sc.lateStart.keeper === 'w00-sarnat', 'Frankowski the hero (the 4:1), the ball with Sarnat');

// ---- the kits and the visitors -------------------------------------------------------------------
const wk = wislaRetroKit(false, 2000, '/crest.svg');
const wg = wislaRetroKit(true, 2000, '/crest.svg');
ok(wk.sponsor === 'FONIKA' && wk.jersey.toUpperCase() === '#D0142C' && wk.collar === 'polo' && wk.trim === '#FFFFFF', 'Wisła 2000: red, white polo collar, FONIKA');
ok(/^#F/i.test(wk.shorts) && /^#F/i.test(wk.socks) && !wk.retro && !wk.crestUrl && !wg.crestUrl, 'white shorts and socks, names, only the white star on the chest (no crest; not a retro kit)');
ok(wg.id === 'wisla2000-gk' && wg.sponsor === 'FONIKA', 'the keeper too');
const kr = getClub('saragossa00');
ok(kr?.name === 'Królewscy Saragossa' && kr.short === 'Królewscy', 'Królewscy Saragossa');
const real = /Juanmi|Pablo|Aguado|Jémez|Lanna|Acuña|Aragón|Garitano|Vales|Juanele|Peternac|Yordi|Ignacio|Vellisca/;
ok(kr.squad.length === 6 && kr.squad.every((p) => !real.test(`${p.firstName} ${p.surname}`)), 'their names made up');
const kk = kr.kits.home;
ok(kk.jersey === '#F5C400' && kk.pattern === 'panels' && kk.pattern2 === '#15171C' && kk.shorts === '#15171C', 'yellow with black sides, black shorts');
ok(kk.sponsorInk === '#C8102E' && kk.sponsor && kk.sponsor !== 'FONIKA', 'their own sponsor, in red');
ok(kr.matchKit === kk, 'they wear it at Reymonta');
const kt = readFileSync(new URL('../src/fortress/kitTextures.js', import.meta.url), 'utf8');
ok(/case 'panels':/.test(kt) && /fill: kit\.sponsorInk \|\| kit\.ink/.test(kt), 'the side panels and the sponsor ink drawn');

// ---- two legs ----------------------------------------------------------------------------------
const leg = { red: 1, blue: 4 };
ok(tieWinner({ red: 4, blue: 1 }, leg) === null, '4:1 after 1:4: level, away goals level -> penalties');
ok(tieWinner({ red: 3, blue: 1 }, leg) === 'blue', '3:1: Królewscy through');
ok(tieWinner({ red: 3, blue: 0 }, leg) === 'red', '3:0: Wisła through on the away goal');
ok(tieWinner({ red: 5, blue: 2 }, leg) === 'blue' && tieWinner({ red: 6, blue: 2 }, leg) === 'red', '5:2: Królewscy on away goals, 6:2: Wisła');
ok(tieWinner({ red: 2, blue: 2 }) === null && tieWinner({ red: 2, blue: 1 }) === 'red', 'no first leg: the score itself');

// ---- the engine ---------------------------------------------------------------------------------
const red = comebackRedSquad([], sc).map((p) => ({ ...p, kit: wislaRetroKit(p.isGK, sc.era) }));
const blues = kr.squad;
const events = [];
const mk = (human, half = 60) => {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: human ? ['red'] : [], onEvent: (e) => events.push(e) });
  engine.startMatch({ redSquad: red, blueSquad: blues, difficulty: 'normal', halfDurationSec: half, retro: sc.era });
  return engine;
};
const step = (engine, ls, dt = 1 / 60) => {
  engine.update(dt);
  for (const ev of events.splice(0)) ls.handleEvent(ev);
  ls.update(dt);
};

// staging: a human who does nothing - the whistle within the window, out at 3:1
for (const half of [60, 120, 300]) {
  store.clear();
  events.length = 0;
  const engine = mk(true, half);
  const cues = [];
  const ls = new LateStart({ engine, scenario: sc, onCue: (k) => cues.push(k) });
  ls.begin();
  ok(cues[0] === 'start' && ls.stage === 'chase', `${half}: the start cue`);
  ok(readComebackProgress().saragossa.tries === 1, `${half}: a try counted`);
  ok(engine.half === 2 && engine.matchMinute() === 88 && engine.sidesSwapped, `${half}: the 2nd half, 88:00`);
  ok(engine.score.red === 3 && engine.score.blue === 1, `${half}: 3:1`);
  ok(engine.firstLeg?.red === 1 && engine.firstLeg?.blue === 4, `${half}: the first leg in the engine`);
  ok(engine.scorers.length === 4 && engine.scorers.filter((s) => s.team === 'red').length === 3 && engine.scorers[0].isOwnGoal && engine.scorers.find((g) => g.minute === 61)?.player?.slug === 'w00-moskal', `${half}: the day's goals in the summary (Baszczyński's own goal, Iheanacho, Frankowski, Moskal)`);
  const gk = engine.players.find((p) => p.id === engine.ball.ownerId);
  ok(gk?.data?.slug === 'w00-sarnat' && gk.hasBall && gk.gkHoldTimer > 0, `${half}: the ball in Sarnat's hands`);
  ok(engine.phase === 'playing', `${half}: playing`);
  const ownD = Math.abs(gk.pos.x - -Math.sign(engine.sidesSwapped ? -1 : 1) * PITCH.HALF_LENGTH);
  ok(ownD < 8, `${half}: in his own box (${ownD.toFixed(1)} from the goal line)`);
  let t = 0;
  let play = 0; // (the clock stops at set pieces and goals: the window is the time in play)
  while (engine.phase !== 'fulltime' && t < 90) {
    if (engine.phase === 'playing' && !engine.setPiece) play += 1 / 60;
    step(engine, ls);
    t += 1 / 60;
  }
  ok(engine.phase === 'fulltime', `${half}: full time came`);
  if (engine.score.blue === 1) ok(Math.abs(play - LT.WINDOW_SEC) < 1.5, `${half}: after about ${LT.WINDOW_SEC} s in play (${play.toFixed(1)} s)`);
  else ok(engine.score.blue > 1, `${half}: (Królewscy scored: a goal in added time ends it)`);
  ok(cues.includes('out') && ls.stage === 'done' && !readComebackProgress().saragossa.done, `${half}: out, nothing ticked`);
  ok(engine.winner() === 'blue', `${half}: Królewscy through on the two legs`);
  ok(!['_whistleDue', '_setupKickoff', '_endHalf'].some((k) => Object.prototype.hasOwnProperty.call(engine, k)), `${half}: the engine's own whistle back`);
  ls.dispose();
}

// the goal comes (forced): extra time without a goal, then the shootout, Wisła first with the takers of that day
let wins = 0;
let losses = 0;
for (let run = 0; run < 16; run++) {
  store.clear();
  events.length = 0;
  const engine = mk(false);
  const cues = [];
  const ls = new LateStart({ engine, scenario: sc, onCue: (k) => cues.push(k) });
  ls.begin();
  for (let i = 0; i < 60; i++) step(engine, ls);
  engine.ball.lastTouchTeam = 'red';
  engine.ball.lastShotTeam = 'red';
  engine._handleGoalScored('red');
  for (const ev of events.splice(0)) ls.handleEvent(ev);
  ok(cues.includes('scored') && ls.stage === 'scored' && engine.score.red === 4, 'the 4:1');
  let sawEt = false;
  let firstKick = null;
  let order = [];
  const ends = [];
  const keepers = [];
  for (let i = 0; i < 60 * 240 && engine.phase !== 'fulltime'; i++) {
    engine.update(1 / 60);
    for (const ev of events.splice(0)) {
      ls.handleEvent(ev);
      if (ev.type === 'kickoff' || ev.type === 'second_half') ok(false, 'no kickoff after the 4:1');
      if (ev.type === 'shootout_kick') {
        if (!firstKick) firstKick = ev.team;
        if (ev.team === 'red') order.push(engine.players.find((p) => p.id === ev.playerId)?.data?.slug);
        ends.push(Math.sign(engine.ball.pos.x));
        const gk = engine.players.find((p) => p.isGK && p.team !== ev.team);
        keepers.push(Math.sign(gk?.pos.x || 0));
      }
    }
    ls.update(1 / 60);
    if (ls.stage === 'et') {
      sawEt = true;
      ok(engine.phase === 'halftime' && engine.displayClockSec() >= 120 * 60 - 1, 'extra time over: the clock at 120:00');
    }
  }
  ok(sawEt && cues.includes('extra_time'), 'the extra-time beat');
  ok(engine.phase === 'fulltime' && engine.shootout?.done, 'the shootout played to the end');
  ok(ends.length >= 6 && ends.every((x) => x === 1) && keepers.every((x) => x === 1), `every kick at one end, the left goal (red's at 120:00: +x), the keeper in it: ${ends.join(' ')} / ${keepers.join(' ')}`);
  ok(firstKick === 'red', 'Wisła kick first');
  const takers = sc.lateStart.takers;
  ok(order.every((s, i) => s === takers[i % takers.length] || i >= takers.length), `the takers of that day: ${order.join(' ')}`);
  ok(engine.score.red === 4 && engine.score.blue === 1, 'the score stays 4:1');
  const w = engine.shootout.winner;
  ok(engine.winner() === w, 'the winner is the shootout\'s');
  ok(readComebackProgress().saragossa.done === (w === 'red'), 'the tick only for the shootout won');
  ok(cues.includes(w === 'red' ? 'won' : 'lost_pens'), 'the verdict');
  if (w === 'red') {
    wins++;
    ok(wholeMatchOpen(sc, readComebackProgress()), 'won: the whole match opens');
  } else losses++;
  ok(engine.players.every((p) => Number.isFinite(p.pos.x + p.pos.z)), 'no NaN');
  ls.dispose();
  ok(engine.firstLeg === null && engine.shootoutPlan === null, 'dispose: the engine clean');
}
ok(wins > 0 && losses > 0, `the computer's shootouts go both ways (${wins} won, ${losses} lost)`);

// a crude "player" (out of Sarnat's hands with a long ball, then straight at goal, a shot from 15 m): the 4:1 is
// there to be had within the window, not every time
const RI = await import('../src/game/remoteInput.js');
const { attackDir, oppGoalX } = await import('../src/game/sides.js');
let botGoals = 0;
const BOT_RUNS = 24;
for (let run = 0; run < BOT_RUNS; run++) {
  store.clear();
  events.length = 0;
  const inp = new RI.RemoteInput();
  const engine = new MatchEngine({ inputs: { red: inp, blue: new RI.RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ redSquad: red, blueSquad: blues, difficulty: 'normal', halfDurationSec: 120, retro: 2000 });
  const ls = new LateStart({ engine, scenario: sc });
  ls.begin();
  let t = 0;
  let shootT = -1;
  while (t < 60 && ls.stage === 'chase' && engine.phase !== 'fulltime') {
    const a = attackDir('red');
    const gx = oppGoalX('red');
    const own = engine.ball.ownerId ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
    const me = engine.players.find((p) => p.id === engine.controlledIds?.red);
    const pkt = { mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 };
    if (own?.team === 'red') {
      const d = (gx - own.pos.x) * a;
      if (own.isGK) {
        if (t > 0.3) Object.assign(pkt, { mx: a, mag: 1, edge: RI.EDGE_LOB_PRESS });
      } else if (shootT >= 0) {
        Object.assign(pkt, { mx: a, mz: -Math.sign(own.pos.z) * 0.3, mag: 1 });
        if (t - shootT < 0.35) pkt.hold = RI.HOLD_SHOOT;
        else {
          pkt.edge = RI.EDGE_SHOOT_RELEASE;
          shootT = -1;
        }
      } else if (d < 15 && Math.abs(own.pos.z) < 9) {
        shootT = t;
        Object.assign(pkt, { mx: a, mag: 1, hold: RI.HOLD_SHOOT, edge: RI.EDGE_SHOOT_PRESS });
      } else {
        const tz = -own.pos.z * 0.08;
        const l = Math.hypot(1, tz);
        Object.assign(pkt, { mx: a / l, mz: tz / l, mag: 1, hold: RI.HOLD_SPRINT });
      }
    } else if (me) {
      const dx = engine.ball.pos.x - me.pos.x;
      const dz = engine.ball.pos.z - me.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      Object.assign(pkt, { mx: dx / l, mz: dz / l, mag: 1, hold: RI.HOLD_SPRINT });
    }
    inp.applyPacket(pkt);
    step(engine, ls);
    t += 1 / 60;
  }
  if (ls.stage === 'scored') botGoals++;
  ls.dispose();
}
console.log(`a crude player: the 4:1 in ${botGoals}/${BOT_RUNS} tries (window ${LT.WINDOW_SEC} s in play)`);
ok(botGoals >= 2 && botGoals <= BOT_RUNS - 4, `the 4:1 can be had, not every time (${botGoals}/${BOT_RUNS})`);

// the whole match (won first): both legs at full time, level -> penalties; the rematch keeps the first leg
{
  events.length = 0;
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: [], onEvent: (e) => events.push(e) });
  engine.startMatch({ redSquad: red, blueSquad: blues, difficulty: 'normal', halfDurationSec: 30, retro: 2000, shootout: true, firstLeg: sc.firstLeg });
  ok(engine.firstLeg?.red === 1 && engine.firstLeg?.blue === 4, 'the whole match knows the first leg');
  engine.rematch();
  ok(engine.firstLeg?.red === 1 && engine.firstLeg?.blue === 4, 'the rematch too');
  engine.half = 2;
  engine.score = { red: 4, blue: 1 };
  engine._endHalf();
  ok(engine._pendingShootout === true, '4:1 at full time: penalties');
  engine.startMatch({ redSquad: red, blueSquad: blues, difficulty: 'normal', halfDurationSec: 30, shootout: true });
  engine.half = 2;
  engine.score = { red: 4, blue: 1 };
  engine._endHalf();
  ok(engine.phase === 'fulltime' && engine.firstLeg === null, 'a match without a first leg: 4:1 is a win');
}

// ---- the ground of that afternoon ----------------------------------------------------------------
ok(!hasFloodlights(2000) && !hasFloodlights(1998) && hasFloodlights(2001) && hasFloodlights(2004), 'no floodlight masts in 2000 (from 2001)');
ok(seatEmpty(2004, 'east', 0, 0) === null && seatEmpty(1998, 'main', 5, 0) === null, 'other years: the usual crowd');
ok(seatEmpty(2000, 'east', 10, 0) < 0.1 && seatEmpty(2000, 'main', 8, 0) < 0.1, '2000: the middle blocks of both stands full');
ok(seatEmpty(2000, 'east', 0, 0) > 0.4 && seatEmpty(2000, 'east', 10, 34) > 0.4 && seatEmpty(2000, 'main', 8, 42) > 0.4, '2000: the front rows and the ends thinner...');
ok(seatEmpty(2000, 'east', 0, 34) < 0.85 && seatEmpty(2000, 'main', 0, 42) < 0.75 && seatEmpty(2000, 'main', 20, 42) < 0.6, '...but never bare');
{
  // ~7 000 in a ground of ~10 000: about seven seats in ten taken, the main stand about as full as the east one
  const fill = (stand, rows, half) => { let n = 0, f = 0; for (let r = 0; r < rows; r++) for (let x = -half; x <= half; x += 1.12) { n++; f += 1 - seatEmpty(2000, stand, r, x); } return f / n; };
  const main = fill('main', 22, 43.4), east = fill('east', 16, 35.4), all = (main * 22 * 43.4 + east * 16 * 35.4) / (22 * 43.4 + 16 * 35.4);
  ok(all > 0.64 && all < 0.78, `2000: about 70 % of the seats taken (${(all * 100).toFixed(0)} %)`);
  ok(main > 0.62 && Math.abs(main - east) < 0.12, `2000: the main stand as full as the east one (${(main * 100).toFixed(0)} / ${(east * 100).toFixed(0)} %)`);
}
const r98 = readFileSync(new URL('../src/scene/reymonta1998.js', import.meta.url), 'utf8');
ok(/if \(hasFloodlights\(this\.year\)\) this\._floodlights\(far, near\);/.test(r98), 'the masts built from 2001 only');

// ---- wiring -----------------------------------------------------------------------------------------
const mn = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/ui/comebackHud.js', import.meta.url), 'utf8');
ok(/if \(hasLateStart\(sc\)\) return startComebackMatch\(sc\.id, \{ late: true \}\)/.test(mn), 'the row starts the match from 88:00');
ok(/lateStart\?\.update\(simDt\)/.test(mn) && /lateStart\?\.handleEvent\(eventObj\)/.test(mn), 'per frame and per event');
ok(/lastMatchConfig\?\.lateStart\) \{\s*lateStart\.begin\(\)/.test(mn), 'the rematch starts from 88:00 again');
ok(/lateStart\?\.dispose\(\);\s*lateStart = null;/.test(mn), 'cleaned up with the retro match');
ok(/!wholeMatchOpen\(sc, readComebackProgress\(\)\)\) return;/.test(mn), 'the whole match locked until won');
ok(/shootout: Boolean\(sc\.firstLeg && !late\)/.test(mn) && /firstLeg: sc\.firstLeg && !late/.test(mn), 'the whole match: two legs and penalties');
ok(/if \(eventObj\.lateStart\) break;/.test(mn), 'no "Remis!" toast before its shootout');
ok(/sc\.id === 'saragossa'/.test(hud) && /late \? t\('88\. minuta'\)/.test(hud) && /wholeMatchOpen\(sc, this\._pickProgress\)/.test(hud), 'the picker: 88. minuta and the locked whole match');
const en = ['menus', 'main', 'hud'].map((n) => readFileSync(new URL(`../src/i18n/en/${n}.js`, import.meta.url), 'utf8')).join(' ');
for (const k of ['88. minuta', 'Ostatnia szansa', 'Dogrywka bez bramek. Rzuty karne!', 'Puchar UEFA 2000']) ok(en.includes(`'${k}'`), `EN: ${k}`);


// the opening film (saragossaFilm2000.js): the stadium, nobody gave Wisła a chance, the miracle, the three scorers
// up close, the scoreboard at 88' with 3:1, Sarnat with the ball: it is in your hands
{
  const { SARAGOSSA_FILM_2000, SCORER_SPOTS } = await import('../src/game/saragossaFilm2000.js');
  const { MATCH_FILMS } = await import('../src/game/comebackFilm.js');
  const { WISLA_2000_SCORERS } = await import('../src/game/comebackMode.js');
  const ids = SARAGOSSA_FILM_2000.map((s) => s.id);
  ok(ids.join() === 'stadium,empty,half,miracle,iheanacho,frankowski,moskal,board,keeper,go', 'the film: stadium, no chance, the miracle, three scorers, the board, Sarnat, the task (' + ids.join() + ')');
  ok(SARAGOSSA_FILM_2000.every((s) => s.sec > 0 && typeof s.pose === 'function' && typeof s.title === 'function' && s.title()), 'every shot has its length, camera and title');
  const total = SARAGOSSA_FILM_2000.reduce((a, s) => a + s.sec, 0);
  ok(total >= 25 && total <= 50, 'the film lasts ' + total.toFixed(1) + ' s');
  const txt = SARAGOSSA_FILM_2000.map((s) => (s.kicker?.() || '') + ' ' + s.title()).join(' | ');
  ok(/dogrywk/i.test(txt) && /1:4/.test(txt) && /cud/i.test(txt) && /88/.test(txt) && /3:1/.test(txt) && /rękach/i.test(txt) && /4:1/.test(txt) && /karn/i.test(txt) && /wyższość/i.test(txt), 'the story: 1:4 away, the miracle, 88. minuta at 3:1, in your hands, the 4:1, the penalties, Wisła better');
  ok(/Iheanacho/.test(txt) && /Frankowski/i.test(txt) && /Moskal/.test(txt), 'the earlier scorers named');
  ok(MATCH_FILMS['saragossa:late'] === SARAGOSSA_FILM_2000, 'registered for the late start (comebackFilm.js)');
  ok(SCORER_SPOTS.length === 3 && WISLA_2000_SCORERS.map((p) => p.surname).join() === 'IHEANACHO' && WISLA_2000_SCORERS.every((p) => p.surname && p.num), 'the scorer not in the six: Iheanacho (his figure for the close-up; Frankowski and Moskal from the six)');
  const kx = SARAGOSSA_FILM_2000.find((s) => s.id === 'board').pose({ board: { x: 20, y: 18, z: -46 }, keeper: { x: -26, z: 0, ax: 1 } });
  ok(kx.from && kx.to && kx.to.l[1] > 10, 'the board shot looks up at the scoreboard');
  ok(/lateStartFilm = true;[\s\S]{0,400}comebackMatchFilm\?\.play\(sc, config, 'saragossa:late'\)[\s\S]{0,300}onEnd = \(\) => \{[\s\S]{0,120}lateStartCue\('start'\)/.test(mn) && mn.includes("if (kind === 'start' && lateStartFilm) return;"), 'main.js: the film first, its toast after the film');
  ok(mn.includes("world.stadium?.setBulbMinute?.(sc.lateStart?.minute || 88)") && /kind === 'extra_time'\) \{\s*world\.stadium\?\.setBulbMinute\?\.\(120\)/.test(mn), "main.js: the board on the colonnade shows 88', then 120' before the penalties");
  // after the 4:1: the card - extra time went by without a goal, the penalties decide it all
  const { SARAGOSSA_ET_2000 } = await import('../src/game/saragossaFilm2000.js');
  const et = SARAGOSSA_ET_2000.map((s) => (s.kicker?.() || '') + ' ' + s.title()).join(' | ');
  ok(MATCH_FILMS['saragossa:et'] === SARAGOSSA_ET_2000 && /120/.test(et) && /Dogrywka bez rozstrzygnięcia/.test(et) && /zadecydują rzuty karne/.test(et), 'after the 4:1 a card: extra time settled nothing, the penalties decide it (' + et + ')');
  ok(/kind === 'extra_time'\) \{[\s\S]{0,600}comebackMatchFilm\?\.play\(sc, lastMatchConfig, 'saragossa:et'\)/.test(mn), "main.js: the card on lateStart's extra_time cue (the break before the shootout waits for it)");
  ok(mn.includes("if (engine?.phase === 'halftime' && engine._pendingShootout) engine.phaseTimer = Math.min(engine.phaseTimer, 0.4);"), 'after the card the shootout card at once (no empty beat)');
  ok(mn.includes("if (!comebackMatch && appMode !== 'comeback') audio?.updateMatch?.(state, 'red');"), 'no "Che sera sera" in the historic matches and challenges');
  const sd = readFileSync(new URL('../src/scene/stadium.js', import.meta.url), 'utf8');
  const mh = readFileSync(new URL('../src/ui/matchHud.js', import.meta.url), 'utf8');
  ok(mh.includes('if (this._clockText) clockText = this._clockText;') && mn.includes("matchHud.setClockText?.(`${sc.lateStart?.minute || 88}'`)") && mn.includes("matchHud?.setClockText?.(\"120'\")") && mn.includes('lateStart = null;\n      matchHud?.setClockText?.(null);'), "the HUD clock reads 88', then 120', and the match clock again afterwards");
  ok(sd.includes('this.r98Ground.updateBoard(score, this.bulbMinute != null ? (this.bulbMinute - 1) * 60 : clockSec') && r98.includes('Math.min(120,'), "stadium.js: the ~2000 board holds the scenario's minute");
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
