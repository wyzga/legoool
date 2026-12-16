// POWROTY NA REYMONTA 1932: the whole match Wisła - Pasy (12.06.1932) on the timber ground of the club's park
// (game/comebackMode.js 'pasy32', fortress/clubs.js 'pasy32', scene/park1932.js, main.js startComebackMatch).
// node scripts/test_park1932.mjs
import { readFileSync } from 'node:fs';
import {
  COMEBACK_SCENARIOS,
  COMEBACK_ACTION_IDS,
  WISLA_1932,
  getComebackScenario,
  isMatchOnly,
  otherComebackScenario,
  comebackRedSquad,
} from '../src/game/comebackMode.js';
import { getClub, wislaRetroKit, CLUB_IDS } from '../src/fortress/clubs.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { HL, HW, GOAL_HW } from '../src/scene/park1932/layout.js';
import { PITCH } from '../src/game/constants.js';

let failed = 0;
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---- the entry: a match, nothing to win first
const sc = getComebackScenario('pasy32');
ok(Boolean(sc), 'the 1932 entry is in the list');
ok(COMEBACK_SCENARIOS[COMEBACK_SCENARIOS.length - 1] === sc, 'the last row of the picker (key 6)');
ok(isMatchOnly(sc) && sc.kind === 'match', 'a whole match only (kind match): no action');
ok(sc.date === '1932-06-12' && sc.dateLabel === '12.06.1932' && sc.kickoff === '17:30', 'dated 12 June 1932, 17:30');
ok(sc.result.red === 2 && sc.result.blue === 2, 'that day it ended 2:2 (shown as "Wtedy 2:2")');
ok(sc.era === 1932 && sc.venue === 'park1932' && sc.daytime === 'day', 'era 1932, the park ground, by day');
ok(!COMEBACK_ACTION_IDS.includes('pasy32') && COMEBACK_ACTION_IDS.length === COMEBACK_SCENARIOS.length - 1, 'not counted among the comebacks to win');
ok(COMEBACK_SCENARIOS.every((s) => otherComebackScenario(s.id).id !== 'pasy32'), '"another comeback" never lands on it');

// ---- Wisła 1932: the real names
const names = WISLA_1932.map((p) => `${p.firstName} ${p.surname}`);
for (const n of ['Maksymilian KOŹMIN', 'Józef KOTLARCZYK', 'Henryk REYMAN', 'Mieczysław BALCER']) ok(names.includes(n), `Wisła: ${n}`);
ok(WISLA_1932.length === 6 && WISLA_1932[0].isGK && WISLA_1932.filter((p) => p.isGK).length === 1, 'six, the keeper first (engine slots)');
ok(WISLA_1932.every((p) => p.era === 1932 && p.texKey.startsWith('w32_')), 'their own faces (texKey w32_)');
ok(new Set(WISLA_1932.map((p) => p.idx)).size === 6 && WISLA_1932.every((p) => p.idx >= 930 && p.idx < 960), 'their own ids (930+, not the 1979 960+)');
ok(comebackRedSquad(null, sc)?.length === 6, 'comebackRedSquad gives the six (no roster.json)');

// ---- the kits of the day
const kit = wislaRetroKit(false, 1932);
const gk = wislaRetroKit(true, 1932);
ok(kit.id === 'wisla1932-home' && kit.retro && kit.bare && kit.shorts === '#F4F1E8', 'Wisła: red shirt, white shorts, no numbers (bare)');
ok(gk.id === 'wisla1932-gk' && gk.jersey === '#1F2D4D' && gk.bare, 'the keeper: navy sweater (the star: no crest)');
ok(wislaRetroKit(false).id === 'wisla1979-home' && !wislaRetroKit(false).bare, '1979 unchanged');

// ---- Pasy: made-up names, the stripes kept
const club = getClub('pasy32');
ok(club?.name === 'Pasy' && club.short === 'Pasy', 'the visitors: "Pasy"');
ok(!CLUB_IDS.includes('pasy32'), 'not a league club (getClub only)');
ok(club.matchKit.pattern === 'stripes' && !club.homeClashes, 'they keep their stripes beside Wisła red (keepKit)');
ok([club.kits.home, club.kits.away, club.kits.gk].every((k) => k.retro && k.bare), 'their kits of the day too (no numbers)');
ok(club.squad.length === 6 && club.squad[0].isGK, 'six of them, keeper first');
const real = ['Otfinowski', 'Pająk', 'Lasota', 'Mysiak', 'Chruściński', 'Seichter', 'Sperling', 'Ciszewski', 'Malczyk', 'Zieliński', 'Kubiński'];
ok(club.squad.every((p) => !real.some((r) => p.surname === r.toUpperCase())), 'none of the real visitors of 1932');
const oldHair = ['short_side_slick', 'parted_wavy', 'side_part_swept', 'high_part_swept', 'short_crop'];
ok(club.squad.every((p) => oldHair.includes(p.hairStyle)), "1930s haircuts (no fades, no fauxhawks)");
ok(club.squad.every((p) => ['none', 'mustache_thin'].includes(p.beard)), 'clean-shaven or a thin moustache');

// ---- the ground: the makieta in the game's dimensions
ok(HL * 2 === PITCH.LENGTH && HW * 2 === PITCH.WIDTH && GOAL_HW === PITCH.GOAL_HALF_WIDTH, 'the makieta pitch is the game pitch (60 x 38, goal 7.6)');
const st = src('scene/stadium.js');
ok(/kind === 'park1932'/.test(st) && /new Park1932\(/.test(st), "stadium.setVenue('park1932') builds the park lazily");
ok(/this\.parkGround\.group\.visible = this\.venue === 'park1932'/.test(st), 'shown only at that venue');
ok(/rotation\.y = Math\.PI/.test(src('scene/park1932.js')), 'turned round: the grandstand across from the match camera');
ok(!/RoundedBoxGeometry/.test(src('scene/park1932/crowd.js')), 'the crowd in plain boxes (a ninth of the triangles)');
ok(/venue !== 'park1932'/.test(src('scene/world.js')), 'no CO2 cannons / light show in 1932');

// ---- main.js: open from the start, the rules of an old match
const mn = src('main.js');
ok(/!isMatchOnly\(sc\) && !readComebackProgress\(\)\[sc\.id\]\?\.done/.test(mn), 'the picker does not lock it');
ok(/if \(isMatchOnly\(sc\)\) return startComebackMatch\(sc\.id\)/.test(mn), 'its row (Enter, a click, key 6) starts the match');
ok(/setRetroCrt\(sc\.era === 1979\)/.test(mn), 'no old-TV picture in 1932');
ok(/retro: retro \? sc\.era : null/.test(mn), 'the engine is told the era (no spray, no bench, no VAR / legends)');
ok(/noSpray: Boolean\(engine\.retro\)/.test(src('game/setPieces.js')), 'no vanishing spray in 1932 either');

// ---- a real engine: the match plays
{
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: ['red'], onEvent: () => {} });
  engine.startMatch({ redSquad: WISLA_1932.map((p) => ({ ...p, kit })), blueSquad: club.squad.slice(0, 6), difficulty: 'normal', halfDurationSec: 60, retro: 1932 });
  let err = null;
  try {
    for (let i = 0; i < 60 * 40; i++) engine.update(1 / 60);
  } catch (e) {
    err = e;
  }
  ok(!err, `40 s of play without an error${err ? `: ${err.message}` : ''}`);
  const reds = engine.players.filter((p) => p.team === 'red').map((p) => p.data?.surname || p.name || '');
  ok(engine.retro === 1932, 'engine.retro = 1932');
  ok(engine.players.filter((p) => p.team === 'red').length === 6 && engine.players.filter((p) => p.team === 'blue').length === 6, `6 v 6 (${reds.join(', ')})`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
