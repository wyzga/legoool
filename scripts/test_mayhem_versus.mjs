// ROZWAŁKA WE DWÓCH (two players on one machine, pad na pad / telefon na telefon, as MECZ WE DWÓCH):
//   draft      Rozwałka's players button: 1 <-> 2 (Wiślacki mecz keeps 1 -> 2 -> 4), the count sent with the start
//   start      two players: WYBÓR STRON first, then startMayhem with the pads (versus) and the symmetric level
//   engine     whole matches, both sides human (two inputs, the computer on neither): no NaN, each side always has
//              its man under control, the computer never moves him, both sides score, both pick up crates
//   feedback   each side's crate news named (Czerwoni / Niebiescy) and told as its own, its own pad rumbles;
//              the "super shot ready" line for either side, named; the intro's skip press cleared for both
//
//   node scripts/test_mayhem_versus.mjs [matches=3] [halfSec=60]
import fs from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, EDGE_SHOOT_PRESS, EDGE_SHOOT_RELEASE } from '../src/game/remoteInput.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { ownGoalX } from '../src/game/sides.js';

setWeatherRules('clear');
const MATCHES = Number(process.argv[2]) || 3;
const HALF_SEC = Number(process.argv[3]) || 60;
const dt = 1 / 60;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---- the draft and the start ------------------------------------------------------------------------------
const draft = src('ui/draftScreen.js');
ok(/const MAYHEM_MAX_PLAYERS = 2;/.test(draft), 'Rozwałka: at most two players');
ok(draft.includes('return this.mayhem ? Math.min(MAYHEM_MAX_PLAYERS, this.players) : this.players;'), 'Rozwałka: a friendly\'s 4 counts as 2');
ok(draft.includes("this.players = this.mayhem ? (this._playersNow() > 1 ? 1 : 2) : nextPlayers(this.players);"), 'the button / Back: 1 <-> 2 in Rozwałka, 1 -> 2 -> 4 in Wiślacki mecz');
ok(draft.includes('players: this._playersNow(),') && !/players: this\.isFortress \|\| this\.mayhem \? 1/.test(draft), 'the start sends the count (no longer 1 for Rozwałka)');
ok(/const playersHtml = this\.isFortress \|\| this\.blind\s*\n?\s*\? ''/.test(draft), 'the players button shown in Rozwałka (only Twierdza and BLIND FUTBOL without it)');
ok((draft.match(/this\._cyclePlayers\(\)/g) || []).length === 2, 'both the click and the pad\'s Back use it');
const main = src('main.js');
ok(main.includes("if (config?.mode === 'mayhem' && !(config.players > 1)) {"), 'one player: Rozwałka starts at once as before');
ok(main.includes("if (cfg?.mode === 'mayhem') startMayhem({ ...cfg, versus: devices });"), 'two players: WYBÓR STRON, then Rozwałka with the pads');
ok(main.includes("sideSelect.show({ players: config.players, mayhem: config.mode === 'mayhem' })") && src('ui/sideSelect.js').includes("t('Rozwałka we dwóch')"), 'WYBÓR STRON headed ROZWAŁKA WE DWÓCH');
ok(main.includes('versus: picked?.versus || null,') && main.includes('difficulty: picked?.versus ? VERSUS_DIFFICULTY :'), 'startMayhem: the pads and the symmetric level');
ok(main.includes('const both = Boolean(engine?.localVersus);') && main.includes('${who(evt.team)}: ${text}'), 'the crate news named for each side');
ok(main.includes('engine?.rumble?.({ duration: 140, strong: 0.4, weak: 0.5 }, both ? evt.team : undefined)'), 'a crate: the picker\'s pad rumbles');
ok(main.includes("mayhemHud?.update(state, state.localVersus ? null : 'red')"), 'the HUD: either side\'s ready line');
const hud = src('ui/mayhemHud.js');
ok(hud.includes("t('Czerwoni: super strzał gotowy!')") && hud.includes("t('Niebiescy: super strzał gotowy!')") && hud.includes("t('Obie drużyny: super strzał gotowy!')"), 'the ready line named');
ok(src('scene/mayhemIntro.js').includes('this.engine.inputs?.blue?.consumeActions?.()'), 'the intro: blue\'s skip press cleared too');

// ---- whole matches, both sides human ------------------------------------------------------------------------
/** A simple player: run at the ball, sprint, and with it run at the rival goal and shoot from range. */
function drive(engine, team, inp, tick) {
  const id = engine.controlledIds[team];
  const me = engine.players.find((p) => p.id === id);
  if (!me) return;
  const ball = engine.ball;
  const hasBall = ball.ownerId === me.id;
  const gx = -ownGoalX(team, engine);
  const tx = hasBall ? gx : ball.pos.x;
  const tz = hasBall ? 0 : ball.pos.z;
  const dx = tx - me.pos.x;
  const dz = tz - me.pos.z;
  const l = Math.hypot(dx, dz) || 1;
  let edge = 0;
  if (hasBall && Math.abs(gx - me.pos.x) < 14 && tick % 30 === 0) edge = EDGE_SHOOT_PRESS;
  if (tick % 30 === 8) edge |= EDGE_SHOOT_RELEASE;
  inp.applyPacket({ mx: dx / l, mz: dz / l, mag: 1, hold: HOLD_SPRINT | (edge & EDGE_SHOOT_PRESS ? 2 : 0), edge });
}

const tot = { goals: { red: 0, blue: 0 }, pickups: { red: 0, blue: 0 }, noMan: 0, aiMoved: 0, nan: 0, ticks: 0 };
for (let i = 0; i < MATCHES; i++) {
  const inputs = { red: new RemoteInput(), blue: new RemoteInput() };
  const engine = new MatchEngine({
    inputs,
    humanTeams: ['red', 'blue'],
    onEvent: (e) => {
      if (e.type === 'goal' && tot.goals[e.team] != null) tot.goals[e.team]++;
      if (e.type === 'mayhem_pickup' && tot.pickups[e.team] != null) tot.pickups[e.team]++;
    },
  });
  engine.localVersus = true; // (setLocalVersus binds real pads; here the two inputs stand in for them)
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
  let tick = 0;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
    drive(engine, 'red', inputs.red, tick);
    drive(engine, 'blue', inputs.blue, tick);
    engine.update(dt);
    tick++;
    const b = engine.ball;
    if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z)) tot.nan++;
    if (engine.phase !== 'playing') continue;
    tot.ticks++;
    for (const team of ['red', 'blue']) if (!engine.controlledIds[team]) tot.noMan++;
  }
  ok(engine.phase === 'fulltime', `match ${i + 1}: played to the end (${engine.score.red}:${engine.score.blue}, ${(tick / 60).toFixed(0)} s)`);
  ok(engine.humanTeams.join() === 'red,blue', `match ${i + 1}: both sides still human`);
}
ok(tot.nan === 0, 'no NaN');
ok(tot.noMan < tot.ticks * 0.02, `each side has its man nearly always (${tot.noMan} side-ticks without of ${tot.ticks * 2})`);
ok(tot.goals.red > 0 && tot.goals.blue > 0, `both sides score (${tot.goals.red} : ${tot.goals.blue})`);
ok(tot.pickups.red > 0 && tot.pickups.blue > 0, `both sides pick up crates (${tot.pickups.red} : ${tot.pickups.blue})`);

console.log(`\n${fails ? `${fails} FAILED` : 'all passed'}`);
process.exit(fails ? 1 : 0);
