// node scripts/test_ai_levels.mjs
// 0.142.0: the computer's side much stronger on every level (constants.js DIFFICULTY), the human's AI mates,
// MECZ WE DWÓCH, the online match and the comebacks on the levels as they were (MATE_DIFFICULTY).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DIFFICULTY, MATE_DIFFICULTY, VERSUS_DIFFICULTY } from '../src/game/constants.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { blendDifficulty } from '../src/game/adaptiveAi.js';
import { comebackMatchOptions, comebackTuning } from '../src/game/comebackMode.js';
import { fortressDifficulty } from '../src/fortress/fortressRun.js';

let checks = 0;
const ok = (v, msg) => {
  assert.ok(v, msg);
  checks++;
};

// every level: the computer quicker, sharper and harder to beat than the same level of the mates
const LOWER = ['aiReactionSec', 'aiDecisionInterval', 'aiTackleCooldown', 'aiEngageSec'];
const HIGHER = ['aiSpeedMult', 'aiSprintChance', 'aiPassAccuracy', 'aiShotAccuracy', 'aiShotPowerMult', 'aiPressRange', 'aiTackleRange', 'aiInterceptChance', 'gkReactionMult', 'gkSkillBonus'];
for (const k of ['easy', 'normal', 'hard']) {
  const d = DIFFICULTY[k];
  const m = MATE_DIFFICULTY[k];
  ok(JSON.stringify(Object.keys(d)) === JSON.stringify(Object.keys(m)), `${k}: the same fields`);
  for (const f of LOWER) ok(d[f] < m[f], `${k}.${f} quicker (${d[f]} < ${m[f]})`);
  for (const f of HIGHER) ok(d[f] > m[f], `${k}.${f} stronger (${d[f]} > ${m[f]})`);
  ok(d.redGkSkillBonus === m.redGkSkillBonus, `${k}: the human's keeper as before`);
  // the adaptive AI heats every level up from its base, never below it
  const hot = blendDifficulty(d, 1);
  for (const f of LOWER) ok(hot[f] <= d[f], `${k}.${f} heated: not slower than the base`);
  for (const f of HIGHER) ok(hot[f] >= d[f], `${k}.${f} heated: not weaker than the base`);
  // a match on the level: the computer plays it, the human's mates the level as it was
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ difficulty: k });
  ok(e.difficulty === d && e.mateDifficulty === m, `${k}: rival on the new level, mates on the old`);
}
// stronger level by level
for (const f of ['aiReactionSec', 'aiDecisionInterval']) ok(DIFFICULTY.easy[f] > DIFFICULTY.normal[f] && DIFFICULTY.normal[f] > DIFFICULTY.hard[f], `${f}: easy > normal > hard`);

// MECZ WE DWÓCH and the online match: Normalny as it was, the same on both sides
for (const f of [...LOWER, 'aiPassAccuracy', 'aiShotAccuracy', 'aiPressRange', 'aiInterceptChance']) ok(VERSUS_DIFFICULTY[f] === MATE_DIFFICULTY.normal[f], `versus.${f} as it was`);
const versus = new MatchEngine({ humanTeams: ['red', 'blue'] });
versus.startMatch({ difficulty: VERSUS_DIFFICULTY });
ok(versus.mateDifficulty === VERSUS_DIFFICULTY, 'versus: one tuning for both sides');
const room = readFileSync(new URL('../server/room.js', import.meta.url), 'utf8');
ok(/const PVP_DIFFICULTY = Object\.freeze\(\{\s*\.\.\.MATE_DIFFICULTY\.normal,/.test(room), 'online: PVP_DIFFICULTY builds on MATE_DIFFICULTY.normal');

// the comebacks: their set puzzles keep the rival they were balanced with
for (const k of ['easy', 'normal']) ok(comebackTuning(k) === MATE_DIFFICULTY[k], `comeback ${k}: the old rival`);
ok(comebackMatchOptions({ difficulty: 'easy' }, [], []).difficulty === MATE_DIFFICULTY.easy, 'comebackMatchOptions: the old rival');

// Twierdza: the rival blended from the new levels, the mates from the old ones at the same level
for (const [key, strength, match] of [['easy', 1, 0], ['normal', 3, 8], ['hard', 5, 16]]) {
  const f = fortressDifficulty(key, strength, match);
  ok(f.mates && f.mates.aiReactionSec > f.aiReactionSec, `Twierdza ${key}: mates on the old levels`);
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ difficulty: f });
  ok(e.difficulty === f && e.mateDifficulty === f.mates, `Twierdza ${key}: engine plays both`);
}

console.log(`ai levels: ${checks} checks ok`);
