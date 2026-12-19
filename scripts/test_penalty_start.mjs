// node scripts/test_penalty_start.mjs — KARNY ŁYKI: the 1936 match's action (game/penaltyStart.js)
import { readFileSync } from 'node:fs';
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const {
  COMEBACK_SCENARIOS, COMEBACK_ACTION_IDS, COMEBACK_WIN_IDS, getComebackScenario, hasPenaltyStart, isMatchOnly,
  otherComebackScenario, comebackRedSquad, readComebackProgress, recordComebackWin,
} = await import('../src/game/comebackMode.js');
const { PenaltyStart, PENALTY_START_TUNING } = await import('../src/game/penaltyStart.js');
const { MatchEngine } = await import('../src/game/matchEngine.js');
const { RemoteInput } = await import('../src/game/remoteInput.js');
const { getClub, wislaRetroKit } = await import('../src/fortress/clubs.js');
const { oppGoalX, attackDir } = await import('../src/game/sides.js');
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
const sc = getComebackScenario('blues36');
ok(hasPenaltyStart(sc) && sc.penaltyStart.taker === sc.hero, 'blues36: the penalty start, Łyko the taker (the hero)');
ok(isMatchOnly(sc), 'still a match (no ComebackMode action): the whole match stays open');
ok(COMEBACK_SCENARIOS.filter(hasPenaltyStart).length === 1, 'only the 1936 match has it');
ok(COMEBACK_WIN_IDS.includes('blues36') && !COMEBACK_WIN_IDS.includes('pasy32'), 'counted among the things to win (1932 is not)');
ok(COMEBACK_WIN_IDS.length === COMEBACK_ACTION_IDS.length + 2, 'the actions + the penalty + the last minutes of 2000');
ok(!COMEBACK_ACTION_IDS.includes('blues36'), 'not a ComebackMode action (its default / "another comeback" never land on it)');
ok(COMEBACK_SCENARIOS.every((s) => otherComebackScenario(s.id).id !== 'blues36'), '"another comeback" skips it');

// ---- the record ---------------------------------------------------------------------------------
store.clear();
recordComebackWin('blues36', { hero: true });
const pr = readComebackProgress();
ok(pr.blues36.done && pr.blues36.wins === 1 && pr.blues36.hero, 'a win ticks the row (done, hero)');
store.clear();

// ---- the engine ---------------------------------------------------------------------------------
const red = comebackRedSquad([], sc).map((p) => ({ ...p, kit: wislaRetroKit(p.isGK, sc.era) }));
const blues = getClub(sc.clubId).squad;
const events = [];
const mk = (human) => {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: human ? ['red'] : [], onEvent: (e) => events.push(e) });
  engine.startMatch({ redSquad: red, blueSquad: blues, difficulty: 'normal', halfDurationSec: 60, retro: sc.era });
  return engine;
};

// staging (a human taker who has not kicked yet)
{
  const engine = mk(true);
  const cues = [];
  const ps = new PenaltyStart({ engine, scenario: sc, onCue: (k) => cues.push(k) });
  ps.begin();
  ok(cues[0] === 'start' && ps.stage === 'pen', 'begin: the start cue, waiting for the penalty');
  ok(readComebackProgress().blues36.tries === 1, 'a try counted');
  ok(engine.half === 1 && engine.clockSec === engine._halfEndSec(), 'the 1st half at 45:00');
  ok(engine.score.red === 0 && engine.score.blue === 0, '0:0');
  ok(engine.phase === 'set_piece' && engine.setPiece?.type === 'penalty' && engine.setPiece.team === 'red', 'a penalty for Wisła');
  const taker = engine.players.find((p) => p.id === engine.setPiece.takerId);
  ok(taker?.data?.slug === 'w36-lyko', 'Łyko takes it');
  const spotD = (oppGoalX('red') - engine.setPiece.pos.x) * attackDir('red');
  ok(Math.abs(spotD - (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X)) < 0.01 && Math.abs(engine.setPiece.pos.z) < 0.01, 'on the penalty spot of the goal Wisła attack');
  const victim = engine.players.find((p) => p.data?.slug === 'w36-wozniak');
  ok(engine.setPiece.foul?.victimId === victim?.id && engine.players.find((p) => p.id === engine.setPiece.foul.foulerId)?.team === 'blue', 'Woźniak fouled by one of theirs');
  // the human does nothing for a long time: no half-time whistle, nothing breaks
  for (let i = 0; i < 60 * 30; i++) {
    engine.update(1 / 60);
    ps.update(1 / 60);
  }
  ok(engine.half === 1 && engine.phase !== 'halftime', 'the half waits for the penalty');
  ok(engine.players.every((p) => Number.isFinite(p.pos.x + p.pos.z)), 'no NaN');
  ps.dispose();
  ok(!Object.prototype.hasOwnProperty.call(engine, '_whistleDue'), 'dispose: the engine\'s own whistle back');
}

// the computer takes it for Wisła: retakes until in, then the match to full time
let scoredRuns = 0;
let wonRuns = 0;
let retakes = 0;
for (let run = 0; run < 12; run++) {
  store.clear();
  const engine = mk(false);
  const cues = [];
  events.length = 0;
  const ps = new PenaltyStart({ engine, scenario: sc, onCue: (k) => cues.push(k) });
  ps.begin();
  let sawRetakeStage = false;
  let firstHalfGoalBlue = false;
  for (let i = 0; i < 60 * 400 && engine.phase !== 'fulltime'; i++) {
    engine.update(1 / 60);
    for (const ev of events.splice(0)) {
      ps.handleEvent(ev);
      if (ev.type === 'goal' && ev.team === 'blue' && engine.half === 1 && ps.stage !== 'play') firstHalfGoalBlue = true;
    }
    ps.update(1 / 60);
    if (ps.stage === 'retake') sawRetakeStage = true;
    if (ps.stage === 'pen' || ps.stage === 'retake') ok(engine.half === 1, 'no 2nd half before the penalty is in');
  }
  for (const ev of events.splice(0)) ps.handleEvent(ev);
  ok(!firstHalfGoalBlue, 'nobody else scores before the penalty is in');
  const misses = cues.filter((c) => c === 'miss').length;
  retakes += misses;
  if (sawRetakeStage) ok(misses > 0, 'a miss cue for each retake');
  if (cues.includes('scored')) {
    scoredRuns++;
    ok(cues.includes('second_half'), 'scored: the 2nd half follows');
    ok(engine.phase === 'fulltime', 'played to full time');
    const won = engine.score.red > engine.score.blue;
    ok(cues.includes(won ? 'won' : 'not_won'), 'the verdict at full time');
    ok(readComebackProgress().blues36.done === won, 'the tick only for a win');
    if (won) wonRuns++;
    ok(ps.tries === misses + 1, `tries = misses + 1 (${ps.tries}, ${misses})`);
  }
}
ok(scoredRuns >= 10, `the penalty goes in in the end (${scoredRuns}/12 runs within the time)`);
console.log(`runs scored ${scoredRuns}/12, won ${wonRuns}, retakes ${retakes}`);

// ---- wiring -----------------------------------------------------------------------------------------
const mn = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/ui/comebackHud.js', import.meta.url), 'utf8');
ok(/if \(hasPenaltyStart\(sc\)\) return startComebackMatch\(sc\.id, \{ penalty: true \}\)/.test(mn), 'the row / KARNY starts the match from the penalty');
ok(/penaltyStart\?\.update\(simDt\)/.test(mn) && /penaltyStart\?\.handleEvent\(eventObj\)/.test(mn), 'per frame and per event');
ok(/lastMatchConfig\?\.penaltyStart\) \{\s*penaltyStart\.begin\(\)/.test(mn), 'the rematch starts from the penalty again');
ok(/penaltyStart\?\.dispose\(\);\s*penaltyStart = null;/.test(mn), 'cleaned up with the retro match');
ok(/if \(config\.penaltyStart\) \{[\s\S]{0,200}return;\s*\}\s*if \(config\.lateStart\) \{[\s\S]{0,900}'saragossa:late'[\s\S]{0,400}return;\s*\}\s*\/\/ Malmö/.test(mn), 'no walkout film before the penalty (the last minutes of 2000: their own story film, saragossaFilm2000.js)');
ok(/\(hasPenaltyStart\(sc\) \|\| hasLateStart\(sc\)\) && col === 0\) this\.onPick/.test(hud) && /pen \? t\('Karny'\)/.test(hud), 'the picker: KARNY and the whole match');
ok(PENALTY_START_TUNING.RETAKE_SEC > 1, 'a beat before the retake');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
