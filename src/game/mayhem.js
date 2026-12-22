// ROZWAŁKA (mecz bez zasad): the rules of the mode, run by the match engine while engine.mayhem is set
// (MatchEngine.startMatch({ mayhem: true })). Offline only for now; nothing here touches a normal match.
//
//   4 na 4         a goalkeeper, a defender, a midfielder and a striker a side (the keeper guards the brick
//                  wall: what he stops does not reach it); the players not needed sit out the way TRENING's
//                  do (engine.sentOff + offPitch)
//   szyba          a glass cage on the lines: the ball bounces off it, so no throw-ins, corners or goal kicks
//   bez sędziego   no fouls, cards or free kicks (fouls.js asks engine.mayhem)
//   mur w bramce   each goal mouth is bricked up (WALL_BRICKS: 6 courses, half a brick apart). A ball that
//                  hits the wall knocks bricks out, more of them the harder it is struck; it only goes in
//                  through a hole the ball fits. The wall of the side that conceded is built again for the
//                  kickoff. In extra time both walls crumble by themselves.
//   super strzał   a meter per team (time + bricks knocked out + a crate): full, the team's next shot flies
//                  flat and very fast, knocks over everybody in its way and blows a big hole in the wall.
//                  No film, no slow motion.
//   skrzynki       crates drop on the pitch; the first player to reach one gets it for his team:
//                  'bomb' (super shot ready), 'turbo' (the team runs faster), 'frost' (the rivals freeze),
//                  'mason' (own wall repaired), 'hammer' (bricks out of the rivals' wall),
//                  'shield' (TARCZA: the team's keeper gets a shield over his goal mouth: every ball bounces off
//                  it and the first shot that hits it breaks it, a super shot too), 'magnet' (MAGNES: a loose ball
//                  near the man who took it is pulled to his feet, and nobody takes it off him), the rare
//                  'multiball' (DWIE PIŁKI!: a second, burning ball drops from the roof for MULTIBALL_SEC),
//                  'swap' (ZAMIANA MURÓW: the two walls change goals, for good: the side with the holes gets
//                  the whole one. With both walls alike it is a hammer), 'rubber' (KAUCZUK: for RUBBER_SEC the
//                  ball is a bouncy ball: it keeps nearly all its pace off the grass and comes off the glass
//                  faster than it went in), 'ticking' (TYKAJĄCA PIŁKA: the match ball ticks for TICK_SEC and
//                  goes off: who has it then, and everybody close, is blown off his feet, a wall near it
//                  loses bricks and the ball flies away), 'clone' (KLON: a fifth man of the side that took
//                  it runs on for CLONE_SEC, one of the two who sit out) and the rare silver-violet 'moon'
//                  (KSIĘŻYCOWA KLATKA: for MOON_SEC gravity in the cage drops to MOON_GRAVITY for both balls:
//                  everything floats, lobs hang, the glass plays pinball; a lid at MOON_CEIL keeps it in)
//   skrzynka „?”   falls often (MYSTERY, mayhemMystery.js): a roulette over its taker's head, then something good,
//                  bad or odd happens
//   gruz           bricks knocked out of a wall lie in heaps in front of that goal for RUBBLE_SEC: a ball
//                  along the grass kicks up off a heap and changes its line, a man wading through is slower
//   dwie piłki     the second ball (m.extraBall) runs on the same physics as the match ball (physics.js
//                  stepBallPhysics + this cage): it bounces off the glass, knocks bricks out of both walls and
//                  scores. Nobody keeps it: a man who reaches it strikes it first time (at the rivals' wall,
//                  or clear), a keeper parries it. The keepers mind whichever ball is the nearer threat
//                  (mayhemKeeperCtx). A goal with either ball ends it (the second ball becomes the match ball
//                  for the celebration) and the beaten wall is built again as always.
//   smoczyca       lands on the pitch unannounced: the stadium shakes and the men nearest to her go down;
//                  she breathes fire and leaves a
//                  scorched patch: a ball on the ground dies in it (play over it), players wade through it
//   piorun         now and then lightning hits the turf where the ball is: everybody on the pitch goes down
//                  and gets up, the ball flies off and lands somewhere else
//   ślisko         the pitch is slick: the players lose their footing all the time (slips.js MAYHEM_SLIP)
//   grzybek        once a match a special crate falls at midfield: who takes it grows to twice his size for
//                  GIANT_SEC. The ball flies to him, everybody bounces off him (the rivals go down), nothing
//                  knocks him over, and at the rivals' goal he goes through the wall with the ball (OLBRZYM)
//   trzęsienie     now and then the ground shakes: bricks fall out of both walls, the players stagger (some
//                  go down) and a ball on the grass hops
//   trąba          a whirlwind wanders over the pitch: it draws the players and the ball in, throws who comes
//                  into it down and away, and spins the ball up and flings it somewhere else
//   finał          the last FINALE_SEC of the match: both walls crumble by themselves (as in extra time)
//
// The engine calls: beginMayhem (startMatch), mayhemOnKickoff (_setupKickoff), stepMayhem (every tick of open
// play; returns the side the second ball scored for), mayhemCage (the ball's physics, physics.js `cage`),
// mayhemOnShot (_executeShot), mayhemKeeperCtx (the keepers' AI), mayhemSnapshot (getState). The scene and the HUD read the snapshot and the 'mayhem_*' events (scene/mayhemFx.js,
// ui/mayhemHud.js).
import { PITCH, BALL_RADIUS, PLAYER_RADIUS } from './constants.js';
import { attackDir, oppGoalX, ownGoalX, teamDefendingEnd } from './sides.js';
import { GRAVITY, predictBallCrossing, setBallTouch, createBallState, stepBallPhysics } from './physics.js';
import { movePlayerToward } from './ai.js';
import { MYSTERY, createMystery, startRoll, stepMystery, endMystery, mysterySpeed, mysteryStick, mysterySnapshot } from './mayhemMystery.js';

const G = PITCH.GOAL_HALF_WIDTH;

export const MAYHEM = Object.freeze({
  SLOTS: Object.freeze([0, 2, 3, 5]), // GK, DEF_R, MID_L (the kickoff partner, the other flank), FWD
  // the cage
  GLASS_HEIGHT: 6.5, // (the picture's; the ball bounces at any height)
  GLASS_BOUNCE: 0.78,
  GLASS_EVENT_SPEED: 4.5,
  PLAYER_MARGIN: 0.55, // players keep this far inside the glass
  // the wall
  ROWS: 6,
  COLS: 8,
  DEPTH: 0.5, // (the picture's: the bricks stand inside the goal, flush with the line)
  FIT_R: BALL_RADIUS * 0.6, // the ball goes through a gap this much of it clears
  WALL_BOUNCE: 0.42,
  KNOCK_SPEED: 9, // slower than this the ball just comes back off the wall
  KNOCK_STEP: 9, // + one brick for every this much speed above it...
  KNOCK_MAX: 3, // ...up to this many
  KNOCK_JITTER: 0.85, // how far from the point of impact the bricks may come from ("randomowo")
  SUPER_BLAST_R: 1.25, // a super shot takes every brick within this of the impact...
  SUPER_BLAST_MIN: 7, // ...and at least this many
  CRUMBLE_SEC: 1.6, // extra time: a brick falls out of each wall this often
  // the super shot
  METER_PER_SEC: 1 / 90,
  METER_PER_BRICK: 0.015,
  SUPER_SPEED: 52,
  SUPER_SEC: 1.6,
  SUPER_KNOCK_R: 1.35,
  SUPER_KNOCK_STUN: 1.35,
  SUPER_MIN_POWER: 0.4,
  // the aim on a hole: how much of the miss to the nearest gap is steered away (the human / the computer)
  AIM_HELP_USER: 0.75,
  AIM_HELP_AI: 0.3,
  AIM_HELP_REACH: 1.5,
  // the computer shoots at the wall from range
  AI_RANGE: 24,
  AI_THINK_SEC: 0.4,
  AI_SHOOT_P: 0.2, // a think: the chance of a shot from the edge of the box (less from farther out)
  AI_SHOT_GAP_MIN: 7, // the computer's side waits this long between its shots (a full meter does not wait)
  AI_SHOT_GAP_MAX: 11,
  AI_CLOSE_DIST: 5, // this near the wall it shoots at once instead of walking the ball into the bricks...
  AI_CLOSE_GAP: 4, // ...with this much between its shots
  AI_CRATE_RANGE: 15, // a free man this near a crate runs for it
  // crates
  CRATE_FIRST_SEC: 9,
  CRATE_GAP_MIN: 11,
  CRATE_GAP_MAX: 17,
  CRATE_MAX: 2,
  CRATE_FALL_SEC: 1.15,
  CRATE_FALL_HEIGHT: 16,
  CRATE_LIFE_SEC: 16,
  CRATE_REACH: 1.45,
  CRATE_KINDS: Object.freeze([
    ['bomb', 0.16],
    ['turbo', 0.18],
    ['frost', 0.15],
    ['hammer', 0.13],
    ['mason', 0.12],
    ['shield', 0.13],
    ['magnet', 0.13],
    ['multiball', 0.17], // DWIE PIŁKI: rarer than the rest (pickKind weighs them against the sum), and one a match for sure (MULTIBALL_SURE_*)
    ['swap', 0.08], // ZAMIANA MURÓW
    ['rubber', 0.11], // KAUCZUK
    ['ticking', 0.11], // TYKAJĄCA PIŁKA
    ['clone', 0.1], // KLON
    ['moon', 0.09], // KSIĘŻYCOWA KLATKA: rare
  ]),
  TURBO_SEC: 7,
  TURBO_MULT: 1.3,
  FROST_SEC: 1.9,
  HAMMER_BRICKS: 5,
  MASON_BRICKS: 9,
  // TARCZA: the keeper's shield over the goal mouth
  SHIELD_SEC: 18,
  SHIELD_BOUNCE: 0.55,
  // MAGNES: the ball sticks to the man who took it
  MAGNET_SEC: 8,
  MAGNET_R: 7.5, // a loose ball this near (and low) is pulled to his feet...
  MAGNET_PULL: 34, // ...this hard (u/s², more the nearer it is)
  MAGNET_GRAB_R: 1.4, // ...and is his this near
  MAGNET_KICK_SEC: 1.1, // after he plays it, it is let go this long
  // DWIE PIŁKI (the 'multiball' crate): a second ball for this long
  MULTIBALL_SEC: 14,
  MULTIBALL_SURE_MIN: 70, // no DWIE PIŁKI crate yet after this much open play (random between these two)...
  MULTIBALL_SURE_MAX: 170, // ...one falls anyway (once a match)...
  MULTIBALL_SURE_LIFE: 30, // ...and lies there longer than the others
  XBALL_DROP_Y: 19, // dropped from the roof...
  XBALL_DROP_X: 9, // ...somewhere over the middle of the pitch (|x| up to this, |z| up to XBALL_DROP_Z)
  XBALL_DROP_Z: 7,
  XBALL_TOUCH: PLAYER_RADIUS + BALL_RADIUS + 0.3, // a man this near it (on the ground plane) strikes it...
  XBALL_TOUCH_H: 1.7, // ...if it is no higher than this (a header up there)
  XBALL_GK_REACH: 1.35, // a keeper's reach (diving: + XBALL_GK_DIVE)
  XBALL_GK_DIVE: 0.6,
  XBALL_GK_H: 2.7,
  XBALL_TOUCH_CD: 0.12, // between two strikes of it
  XBALL_SAME_CD: 0.5, // the same man again
  XBALL_SHOT_RANGE: 30, // nearer the rivals' goal than this: a shot at their wall...
  XBALL_SHOT_SPEED: 23, // ...this fast (+ a share of the ball's own speed, up to XBALL_SHOT_MAX)
  XBALL_SHOT_MAX: 31,
  XBALL_CLEAR_SPEED: 17, // farther out: a lofted clearance up the pitch
  XBALL_PARRY_SPEED: 11,
  XBALL_CHASE_R: 15, // the computer's nearest free man this near it goes for it
  // KAUCZUK (the 'rubber' crate): both balls are bouncy balls for this long
  RUBBER_SEC: 10,
  RUBBER_GROUND: 0.93, // what the ball keeps of its fall off the grass (physics.js ball.bouncy; 0.55 otherwise)
  RUBBER_GLASS: 1.25, // off the glass it comes back faster than it went in...
  RUBBER_WALL: 1, // ...off the bricks with all its pace
  RUBBER_MAX_SPEED: 42, // ...but never faster than this
  // KSIĘŻYCOWA KLATKA (the 'moon' crate): low gravity in the cage for this long (both balls; the players keep theirs)
  MOON_SEC: 12,
  MOON_GRAVITY: 0.42, // physics.js stepBallPhysics gravityScale
  MOON_CEIL: 15, // the cage's lid: a ball floating up to it comes back down...
  MOON_CEIL_BOUNCE: 0.62, // ...with this much of its pace
  // TYKAJĄCA PIŁKA (the 'ticking' crate): the match ball goes off after this long
  TICK_SEC: 5,
  TICK_BLAST_R: 3.6, // everybody this near it (and the man who has it) is blown off his feet...
  TICK_STUN: 1.5,
  TICK_FLING: 8.5, // ...and thrown away from it at up to this speed
  TICK_WALL_R: 9, // a goal mouth this near: that wall loses...
  TICK_BRICKS: 4, // ...this many bricks
  TICK_FLIGHT_SEC: 1.5, // the ball flies off, in the air this long...
  TICK_MIN_DIST: 11, // ...at least this far
  TICK_AI_DUMP_SEC: 1.6, // the computer's man on the ball gets rid of it with this much left
  // KLON (the 'clone' crate): a fifth man for this long
  CLONE_SEC: 12,
  // GRUZ: bricks knocked out of a wall lie in front of that goal
  RUBBLE_SEC: 15, // a heap is gone after this long
  RUBBLE_MAX: 4, // heaps a goal (a new one takes the oldest's place)
  RUBBLE_R: 1.35, // a heap's radius (each one a little more or less)
  RUBBLE_NEAR: 2.2, // this far out from the goal line...
  RUBBLE_FAR: 9.6, // ...at most (inside the box)
  RUBBLE_LAND_SEC: 0.45, // the bricks are in the air this long on their way from the wall (the picture's; no hops off it yet)
  RUBBLE_PER_HEAP: 3, // one heap for every this many bricks knocked out at once (up to three heaps)
  RUBBLE_CRUMBLE_P: 0.3, // a brick that crumbles away by itself (the finale, extra time) leaves a heap this often
  RUBBLE_BALL_H: 0.45, // a ball no higher than this over the grass...
  RUBBLE_BALL_SPEED: 2.5, // ...and at least this fast hits a heap:
  RUBBLE_TURN: 0.65, // it turns by up to this (rad, either way)...
  RUBBLE_KEEP: 0.72, // ...keeps this much of its pace...
  RUBBLE_HOP_MIN: 3.2, // ...and hops (u/s up; more the faster it came)
  RUBBLE_HOP_MAX: 6.2,
  RUBBLE_PLAYER_MULT: 0.78, // an outfield player wading through a heap
  // SMOCZYCA
  DRAGON_FIRST_MIN: 20,
  DRAGON_FIRST_MAX: 28,
  DRAGON_GAP_MIN: 30,
  DRAGON_GAP_MAX: 44,
  DRAGON_IN_SEC: 1.5,
  DRAGON_SIT_SEC: 0.65,
  DRAGON_FIRE_SEC: 1.35,
  DRAGON_OUT_SEC: 1.5,
  DRAGON_BODY_R: 2.3,
  DRAGON_LAND_FALL_R: 8, // the ground shakes when she lands: who stands this close goes down...
  DRAGON_LAND_MIN: 2, // ...and the nearest this many always do, however far they are
  DRAGON_LAND_STUN: 1.3, // on the floor and up again (the slip pose, as after the lightning)
  DRAGON_LAND_PUSH: 6.5, // thrown away from her at up to this speed (right next to her)
  DRAGON_FIRE_DIST: 6.2, // the scorched patch's centre, this far in front of her
  SCORCH_R: 5.2,
  SCORCH_SEC: 26,
  SCORCH_MAX: 3,
  SCORCH_BALL_DRAG: 9.5, // a ball on the ground in the patch: its speed dies at this rate (1/s)
  SCORCH_PLAYER_MULT: 0.62,
  // PIORUN
  BOLT_FIRST_MIN: 16,
  BOLT_FIRST_MAX: 24,
  BOLT_GAP_MIN: 30,
  BOLT_GAP_MAX: 46,
  BOLT_WARN_SEC: 0.75, // the sky rumbles this long before it strikes
  BOLT_STUN: 1.3, // everybody is on the floor this long (the slip pose: down on his backside and up again)
  BOLT_PUSH_R: 7, // ...and who stood this close is thrown away from it
  BOLT_FLIGHT_SEC: 1.7, // the ball is in the air this long on its way to a random place
  BOLT_MIN_DIST: 12, // ...at least this far from where it was
  FIRE_STUN: 1.5,
  // TRZĘSIENIE ZIEMI
  QUAKE_FIRST_MIN: 48,
  QUAKE_FIRST_MAX: 70,
  QUAKE_GAP_MIN: 60,
  QUAKE_GAP_MAX: 80,
  QUAKE_WARN_SEC: 0.9, // the ground rumbles this long first
  QUAKE_SEC: 2.6, // then it shakes this long...
  QUAKE_JOLTS: 3, // ...in this many jolts...
  QUAKE_BRICKS: 2, // ...each taking this many bricks out of each wall
  QUAKE_SLOW: 0.45, // the players stagger: this much of their speed while it shakes
  QUAKE_FALL_P: 0.4, // the first jolt: this share of them goes down
  QUAKE_STUN: 1.2,
  // TRĄBA POWIETRZNA
  TORNADO_FIRST_MIN: 32,
  TORNADO_FIRST_MAX: 50,
  TORNADO_GAP_MIN: 45,
  TORNADO_GAP_MAX: 65,
  TORNADO_IN_SEC: 0.9, // it grows (no pull yet)...
  TORNADO_SEC: 9, // ...wanders this long...
  TORNADO_OUT_SEC: 0.9, // ...and dies away
  TORNADO_SPEED: 5,
  TORNADO_PULL_R: 7.5, // players and the ball this near are drawn in...
  TORNADO_PULL: 4.2, // ...a player at up to this speed (the nearer the stronger, and round it)...
  TORNADO_BALL_R: 9.5, // ...the ball from this far...
  TORNADO_BALL_PULL: 32, // ...at up to this (u/s²)
  TORNADO_CORE_R: 1.7, // a player who gets this near goes down and is thrown out...
  TORNADO_STUN: 1.4,
  TORNADO_FLING: 8,
  TORNADO_HOLD_SEC: 1, // ...the ball spins up in it this long, then flies off...
  TORNADO_BALL_SEC: 1.3, // ...in the air this long...
  TORNADO_BALL_DIST: 11, // ...at least this far
  // FINAŁ: the last half minute of the match
  FINALE_SEC: 30,
  FINALE_CRUMBLE_SEC: 1.05, // a brick falls out of each wall this often
  // GRZYBEK: once a match, a crate at midfield that makes the man who takes it a giant (twice the size)
  MUSHROOM_MIN: 45, // seconds of open play before it falls...
  MUSHROOM_MAX: 135, // ...at the latest
  MUSHROOM_RANGE: 40, // the computer's men run for it from this far (a keeper does not)
  GIANT_SEC: 10,
  GIANT_SCALE: 2, // (the picture's)
  GIANT_SPEED: 1.18,
  GIANT_BODY_R: 1.7, // nobody comes closer than this + PLAYER_RADIUS: they bounce off him...
  GIANT_STUN: 1.1, // ...and a rival goes down this long
  GIANT_FLING: 9, // thrown off at this speed
  GIANT_CALL_SEC: 0.55, // the ball flies to him when he grows (and when a team-mate has it)
  GIANT_GRAB_R: 2.3, // a loose ball this near is his
  GIANT_GRAB_H: 3.6,
  GIANT_SMASH_DIST: 2.2, // this near the rivals' goal line in the mouth he goes through the wall...
  GIANT_HOLE_HALF: 1.4, // ...every brick within this of him (every course) goes...
  GIANT_BALL_SPEED: 20, // ...and the ball he carries goes in through the hole
  GIANT_GLASS_SEC: 1, // a rival he throws off who hits the glass this soon after: 'mayhem_giant_glass' (it cracks)
  GIANT_GLASS_SPEED: 2, // ...going at least this fast into it
});
const M = MAYHEM;

/**
 * The bricks of a goal's wall, the same for both goals: z along the goal line (−G..G), y up. Even courses are
 * 8 whole bricks, odd ones start and end on a half brick, so the joints never line up.
 */
export const WALL_BRICKS = (() => {
  const out = [];
  const h = PITCH.GOAL_HEIGHT / M.ROWS;
  const w = (G * 2) / M.COLS;
  for (let r = 0; r < M.ROWS; r++) {
    const y0 = r * h;
    const push = (z0, z1) => out.push(Object.freeze({ z0, z1, y0, y1: y0 + h, row: r, cz: (z0 + z1) / 2, cy: y0 + h / 2, half: z1 - z0 < w * 0.75 }));
    if (r % 2 === 0) {
      for (let c = 0; c < M.COLS; c++) push(-G + c * w, -G + (c + 1) * w);
    } else {
      push(-G, -G + w / 2);
      for (let c = 0; c < M.COLS - 1; c++) push(-G + w / 2 + c * w, -G + w / 2 + (c + 1) * w);
      push(G - w / 2, G);
    }
  }
  return Object.freeze(out);
})();

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const other = (team) => (team === 'red' ? 'blue' : 'red');

function emit(engine, evt) {
  engine._emitEvent(evt);
}

// ----------------------------------------------------------------------------------------------------
// The wall
// ----------------------------------------------------------------------------------------------------
/** Does the ball (centre z, y) touch a standing brick of this wall? r: the part of the ball that counts. */
function wallBlocks(wall, z, y, r = M.FIT_R) {
  const r2 = r * r;
  for (let i = 0; i < WALL_BRICKS.length; i++) {
    if (!wall[i]) continue;
    const b = WALL_BRICKS[i];
    const dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
    const dy = y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0;
    if (dz * dz + dy * dy < r2) return true;
  }
  return false;
}

/** How far the nearest standing brick is from (z, y), 0 on a brick; the posts, the bar and the grass count. */
function wallClearance(wall, z, y) {
  let best = Math.min(G - Math.abs(z), PITCH.GOAL_HEIGHT - y, y + 0.2);
  for (let i = 0; i < WALL_BRICKS.length; i++) {
    if (!wall[i]) continue;
    const b = WALL_BRICKS[i];
    const dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
    const dy = y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0;
    const d = Math.hypot(dz, dy);
    if (d < best) best = d;
    if (best <= 0) return 0;
  }
  return best;
}

/**
 * The best gap to shoot through near (z, y): the roomiest spot within `reach`, null when the wall has no gap
 * there the ball fits.
 */
function findGap(wall, z, y, reach) {
  let best = null;
  let bestScore = -Infinity;
  for (let gy = BALL_RADIUS; gy <= PITCH.GOAL_HEIGHT - 0.3; gy += 0.25) {
    for (let gz = -G + 0.3; gz <= G - 0.3; gz += 0.2375) {
      const d = Math.hypot(gz - z, (gy - y) * 1.2);
      if (d > reach) continue;
      const c = wallClearance(wall, gz, gy);
      if (c < M.FIT_R + 0.06) continue;
      const score = Math.min(c, 1.1) - d * 0.3;
      if (score > bestScore) {
        bestScore = score;
        best = { z: gz, y: gy, room: c };
      }
    }
  }
  return best;
}

/** Bricks out of `team`'s wall around (z, y): the nearest standing ones, shuffled by `jitter`. Returns their indexes. */
function knockBricks(m, team, z, y, count, jitter = M.KNOCK_JITTER) {
  const wall = m.walls[team];
  const cands = [];
  for (let i = 0; i < WALL_BRICKS.length; i++) {
    if (!wall[i]) continue;
    const b = WALL_BRICKS[i];
    cands.push({ i, d: Math.hypot(b.cz - z, b.cy - y) + Math.random() * jitter });
  }
  cands.sort((a, b) => a.d - b.d);
  const out = [];
  for (let k = 0; k < cands.length && out.length < count; k++) {
    wall[cands[k].i] = 0;
    out.push(cands[k].i);
  }
  if (out.length) m.wallSeq[team] += 1;
  return out;
}

function standing(wall) {
  let n = 0;
  for (let i = 0; i < wall.length; i++) n += wall[i];
  return n;
}

/** Bricks back into `team`'s wall (count: how many, Infinity = all), lowest courses first. Returns the indexes. */
function rebuildWall(m, team, count = Infinity) {
  const wall = m.walls[team];
  const out = [];
  for (let i = 0; i < WALL_BRICKS.length && out.length < count; i++) {
    if (wall[i]) continue;
    wall[i] = 1;
    out.push(i);
  }
  if (out.length) m.wallSeq[team] += 1;
  return out;
}

// ----------------------------------------------------------------------------------------------------
// Start / kickoff
// ----------------------------------------------------------------------------------------------------
/** startMatch({ mayhem }): the mode's state, and four outfield players a side. */
export function beginMayhem(engine) {
  const wall = () => new Uint8Array(WALL_BRICKS.length).fill(1);
  engine.mayhem = {
    walls: { red: wall(), blue: wall() },
    wallSeq: { red: 0, blue: 0 },
    rebuild: null, // the side whose wall is built again at the next kickoff
    meter: { red: 0, blue: 0 },
    superBall: null, // { team, left, hit: Set<playerId>, shooterId }
    crates: [],
    crateT: M.CRATE_FIRST_SEC,
    turbo: { red: 0, blue: 0 },
    frost: { red: 0, blue: 0 },
    shield: { red: 0, blue: 0 }, // TARCZA: seconds left
    magnet: null, // MAGNES: { id, team, t, had, kickCd }
    zones: [],
    dragon: null,
    dragonT: rand(M.DRAGON_FIRST_MIN, M.DRAGON_FIRST_MAX),
    bolt: null, // { t }: the warning runs
    boltT: rand(M.BOLT_FIRST_MIN, M.BOLT_FIRST_MAX),
    crumbleT: M.CRUMBLE_SEC,
    quake: null, // TRZĘSIENIE ZIEMI: { phase: 'warn' | 'shake', t, jolts, next }
    quakeT: rand(M.QUAKE_FIRST_MIN, M.QUAKE_FIRST_MAX),
    tornado: null, // TRĄBA POWIETRZNA: { id, phase, t, x, z, vx, vz, wander, hold, spin, ballCd, cd }
    tornadoT: rand(M.TORNADO_FIRST_MIN, M.TORNADO_FIRST_MAX),
    finale: false, // the last FINALE_SEC of the match is on
    mushroomT: rand(M.MUSHROOM_MIN, M.MUSHROOM_MAX), // null once it has fallen (once a match)
    multiballT: rand(M.MULTIBALL_SURE_MIN, M.MULTIBALL_SURE_MAX), // DWIE PIŁKI for sure: null once one has fallen
    giant: null, // { id, team, t, call, smashCd, scripted }
    aiT: 0,
    aiShotCd: { red: 0, blue: 0 },
    aiShotAge: { red: 99, blue: 99 }, // seconds since the side's last shot
    glassCd: 0,
    wallCd: 0,
    extraBall: null, // DWIE PIŁKI: { id, ball, left, glassCd, wallCd, touchCd, lastId, lastT, team, runners, cage }
    rubber: 0, // KAUCZUK: seconds left
    moonTimer: 0, // KSIĘŻYCOWA KLATKA: seconds left
    ticking: null, // TYKAJĄCA PIŁKA: { id, team, t }
    clone: null, // KLON: { id, team, t }
    rubble: [], // GRUZ: { id, team, x, z, r, left, age, n }
    rubbleCd: 0, // (the match ball: between two hops off a heap)
    myst: createMystery(), // SKRZYNKA „?” and what it has set off (mayhemMystery.js)
    seq: 0,
    cage: null,
  };
  engine.ball.bouncy = 0;
  engine.mayhem.cage = (ball, prevX, prevY, prevZ, dt, events) => mayhemCage(engine, ball, prevX, prevY, prevZ, dt, events);
  // 4 na 4: three outfield players and the keeper (as TrainingMode._lineup: the rest sit out, hidden)
  const all = [...engine.players, ...engine.sentOff];
  const keep = (p) => M.SLOTS.includes(p.slotIndex);
  engine.players = all.filter(keep);
  engine.sentOff = all.filter((p) => !keep(p));
  for (const p of engine.sentOff) {
    p.sentOff = true;
    p.benched = true; // sits out, not sent off (no red card on the scorebug: matchEngine sentOffCount)
    p.offPitch = true;
    p.hasBall = false;
    p.pos.x = 0;
    p.pos.z = -PITCH.HALF_WIDTH - 8;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
  }
  for (const p of all) {
    p.mayhemSpeed = 1;
    p.mayhemClone = false;
    p.mayhemScale = 1;
  }
}

/** _setupKickoff: after a goal the beaten wall is whole again; no super ball / crate effect is carried over the restart. */
export function mayhemOnKickoff(engine) {
  const m = engine.mayhem;
  if (!m) return;
  if (m.rebuild) {
    const bricks = rebuildWall(m, m.rebuild);
    if (bricks.length) emit(engine, { type: 'mayhem_rebuild', team: m.rebuild, bricks, all: true });
    m.rebuild = null;
  }
  endSuperBall(engine);
  endExtraBall(engine, 'kickoff');
  endGiant(engine);
  endMagnet(engine);
  endRubber(engine);
  endMoon(engine);
  endTicking(engine);
  endClone(engine);
  endMystery(engine);
  m.rubble = []; // GRUZ: the boxes are swept for the restart
  m.bolt = null;
  m.quake = null;
  m.tornado = null; // (it does not wait for the restart: the scene lets it die away)
  m.frost.red = 0;
  m.frost.blue = 0;
  for (const c of m.crates) releaseRunners(engine, c);
}

/** _handleGoalScored: the side that let it in gets its wall back for the kickoff. */
export function mayhemOnGoal(engine, scoringTeam) {
  const m = engine.mayhem;
  if (!m) return;
  m.rebuild = other(scoringTeam);
  endSuperBall(engine);
  endExtraBall(engine, 'goal');
  endTicking(engine);
  endMystery(engine);
}

/** The stick of a side, as the engine reads it (the „?” crate's NA ODWRÓT turns it round). */
export const mayhemStick = mysteryStick;

function endSuperBall(engine) {
  const m = engine.mayhem;
  if (m?.superBall) {
    m.superBall = null;
    engine.ball.superShot = false;
  }
}

// ----------------------------------------------------------------------------------------------------
// The ball: glass, wall, scorched ground (physics.js calls this every sub-step; with an owner once a tick)
// ----------------------------------------------------------------------------------------------------
export function mayhemCage(engine, ball, prevX, prevY, prevZ, dt, events) {
  const m = engine.mayhem;
  if (!m) return;
  const r = ball.radius || BALL_RADIUS;
  const owned = Boolean(ball.ownerId);
  // DWIE PIŁKI: the second ball keeps its own cooldowns and is never the super shot
  const main = ball === engine.ball;
  const cd = main ? m : m.extraBall || m;
  const extra = !main;
  // KAUCZUK: the glass gives the ball more than it took, the bricks nearly all of it back
  const rubber = m.rubber > 0;
  const glassK = rubber ? M.RUBBER_GLASS : M.GLASS_BOUNCE;
  const wallK = rubber ? M.RUBBER_WALL : M.WALL_BOUNCE;
  const glassEvt = (speed, nx, nz) => {
    if (owned || speed < M.GLASS_EVENT_SPEED || cd.glassCd > 0) return;
    cd.glassCd = 0.12;
    events.push({ type: 'mayhem_glass', pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, speed, n: { x: nx, z: nz }, extra, super: main && Boolean(m.superBall) });
    if (main && m.superBall) m.superBall.bounces = (m.superBall.bounces || 0) + 1;
  };

  // the side glass
  const maxZ = PITCH.HALF_WIDTH - r;
  if (Math.abs(ball.pos.z) > maxZ) {
    const s = Math.sign(ball.pos.z);
    ball.pos.z = s * maxZ;
    if (ball.vel.z * s > 0) {
      const sp = Math.abs(ball.vel.z);
      ball.vel.z = -ball.vel.z * glassK;
      ball.curve = 0;
      glassEvt(sp, 0, -s);
    }
  }

  // the ends: the wall in the goal mouth, glass beside and above it
  const side = Math.sign(ball.pos.x) || 1;
  const front = PITCH.HALF_LENGTH; // the wall's face is the goal line
  const lead = side * ball.pos.x + r;
  if (lead > front) {
    const inMouth = Math.abs(ball.pos.z) < G && ball.pos.y < PITCH.GOAL_HEIGHT;
    const wasFront = side * prevX <= front - r * 0.25; // (a ball already in the net is left to the nets)
    const inward = ball.vel.x * side > 0;
    if (!inMouth) {
      if (wasFront || side * ball.pos.x < front + r) {
        ball.pos.x = side * (front - r);
        if (inward) {
          const sp = Math.abs(ball.vel.x);
          ball.vel.x = -ball.vel.x * glassK;
          ball.curve = 0;
          glassEvt(sp, -side, 0);
        }
      }
    } else if (side * ball.pos.x < front + M.DEPTH) {
      const team = teamDefendingEnd(side);
      const wall = m.walls[team];
      if (m.shield[team] > 0) {
        // TARCZA: the whole mouth is shut; the first shot breaks it
        const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
        ball.pos.x = side * (front - r);
        if (inward) {
          ball.vel.x = -ball.vel.x * M.SHIELD_BOUNCE;
          ball.vel.z = ball.vel.z * 0.7 + (Math.random() - 0.5) * 2;
          ball.vel.y = ball.vel.y * 0.6 + 1;
          ball.curve = 0;
          ball.topSpin = 0;
          if (!owned && !cd.wallCd) {
            cd.wallCd = 0.1;
            const sup = main && Boolean(m.superBall);
            const broken = sup || speed >= M.KNOCK_SPEED;
            if (broken) m.shield[team] = 0;
            events.push({ type: 'mayhem_shield', team, side, pos: { x: side * front, y: ball.pos.y, z: ball.pos.z }, speed, super: sup, broken, by: ball.lastTouchTeam || null, extra });
            if (sup) endSuperBall(engine);
          }
        }
      } else if (wallBlocks(wall, ball.pos.z, ball.pos.y)) {
        const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
        const hit = { x: side * front, y: ball.pos.y, z: ball.pos.z };
        ball.pos.x = side * (front - r);
        if (inward) {
          ball.vel.x = -ball.vel.x * wallK;
          ball.vel.z = ball.vel.z * 0.7 + (Math.random() - 0.5) * 3;
          ball.vel.y = ball.vel.y * 0.6 + 1.5;
          ball.curve = 0;
          ball.topSpin = 0;
        }
        if (!owned && inward && !cd.wallCd) {
          cd.wallCd = 0.1;
          const sup = main && Boolean(m.superBall);
          let bricks = [];
          if (sup) {
            const near = [];
            for (let i = 0; i < WALL_BRICKS.length; i++) {
              if (wall[i] && Math.hypot(WALL_BRICKS[i].cz - hit.z, WALL_BRICKS[i].cy - hit.y) <= M.SUPER_BLAST_R) near.push(i);
            }
            for (const i of near) wall[i] = 0;
            if (near.length) m.wallSeq[team] += 1;
            bricks = near.concat(knockBricks(m, team, hit.z, hit.y, Math.max(0, M.SUPER_BLAST_MIN - near.length), 0.3));
          } else if (speed >= M.KNOCK_SPEED) {
            bricks = knockBricks(m, team, hit.z, hit.y, clamp(1 + Math.floor((speed - M.KNOCK_SPEED) / M.KNOCK_STEP), 1, M.KNOCK_MAX));
          }
          const by = ball.lastTouchTeam || null;
          if (bricks.length && by && by !== team) m.meter[by] = Math.min(1, m.meter[by] + bricks.length * M.METER_PER_BRICK * (sup ? 0.3 : 1));
          events.push({ type: 'mayhem_wall', team, side, bricks, pos: hit, speed, super: sup, by, left: standing(wall), extra });
          if (bricks.length) dropRubble(engine, team, hit.z, bricks.length, events);
          if (sup) endSuperBall(engine);
        }
      }
    }
  }

  // GRUZ: a ball along the grass kicks up off a heap of bricks and changes its line (not the super shot)
  if (!owned && m.rubble.length && !(cd.rubbleCd > 0) && ball.pos.y <= r + M.RUBBLE_BALL_H && !(main && m.superBall)) {
    const sp = Math.hypot(ball.vel.x, ball.vel.z);
    if (sp >= M.RUBBLE_BALL_SPEED) {
      for (const h of m.rubble) {
        if (h.age < M.RUBBLE_LAND_SEC || Math.hypot(ball.pos.x - h.x, ball.pos.z - h.z) > h.r) continue;
        const a = (Math.random() * 2 - 1) * M.RUBBLE_TURN;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const vx = ball.vel.x;
        const vz = ball.vel.z;
        ball.vel.x = (vx * c - vz * sn) * M.RUBBLE_KEEP;
        ball.vel.z = (vx * sn + vz * c) * M.RUBBLE_KEEP;
        ball.vel.y = Math.max(ball.vel.y, clamp(M.RUBBLE_HOP_MIN + sp * 0.16 * Math.random(), M.RUBBLE_HOP_MIN, M.RUBBLE_HOP_MAX));
        ball.curve = 0;
        ball.topSpin = 0;
        cd.rubbleCd = 0.4;
        events.push({ type: 'mayhem_rubble_hit', id: h.id, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, speed: sp, extra });
        break;
      }
    }
  }

  // scorched ground: a ball on the grass dies in it
  if (!owned && m.zones.length && ball.pos.y <= r + 0.06) {
    for (const z of m.zones) {
      const d = Math.hypot(ball.pos.x - z.x, ball.pos.z - z.z);
      if (d > z.r) continue;
      const k = Math.exp(-M.SCORCH_BALL_DRAG * dt);
      ball.vel.x *= k;
      ball.vel.z *= k;
      ball.curve = 0;
      break;
    }
  }

  // SMOCZYCA on the grass is in the way
  const dr = m.dragon;
  if (dr && !owned && (dr.phase === 'sit' || dr.phase === 'fire') && ball.pos.y < 3.2) {
    const dx = ball.pos.x - dr.x;
    const dz = ball.pos.z - dr.z;
    const d = Math.hypot(dx, dz);
    const rr = M.DRAGON_BODY_R + r;
    if (d < rr && d > 1e-3) {
      const nx = dx / d;
      const nz = dz / d;
      ball.pos.x = dr.x + nx * rr;
      ball.pos.z = dr.z + nz * rr;
      const vn = ball.vel.x * nx + ball.vel.z * nz;
      if (vn < 0) {
        ball.vel.x -= 1.6 * vn * nx;
        ball.vel.z -= 1.6 * vn * nz;
        glassEvt(-vn, nx, nz);
      }
    }
  }
}

// ----------------------------------------------------------------------------------------------------
// The shot: the super shot, or a little help onto a gap in the wall
// ----------------------------------------------------------------------------------------------------
/** _executeShot, right after the ball is launched. */
export function mayhemOnShot(engine, shooter, { ai = false, chip = false, power = 1 } = {}) {
  const m = engine.mayhem;
  if (!m || !shooter) return;
  const ball = engine.ball;
  const team = shooter.team;
  const goalX = oppGoalX(team);
  const wall = m.walls[other(team)];
  const cross = predictBallCrossing(ball, goalX, 3.0);

  if (m.meter[team] >= 1 && !chip && (ai || power >= M.SUPER_MIN_POWER)) {
    // SUPER STRZAŁ: flat, very fast, straight at where the shot was going
    m.meter[team] = 0;
    const tz = clamp(cross ? cross.z : 0, -G + 0.5, G - 0.5);
    const ty = clamp(cross ? cross.y : 1.2, 0.6, PITCH.GOAL_HEIGHT - 0.6);
    const dx = goalX - ball.pos.x;
    const dz = tz - ball.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const t = dist / M.SUPER_SPEED;
    ball.vel.x = (dx / dist) * M.SUPER_SPEED;
    ball.vel.z = (dz / dist) * M.SUPER_SPEED;
    ball.vel.y = (ty - ball.pos.y) / t - 0.5 * GRAVITY * t;
    ball.curve = 0;
    ball.topSpin = 0;
    ball.superShot = true; // (no pickups while it flies, matchEngine._resolveBallInteractions)
    m.superBall = { team, left: M.SUPER_SEC, hit: new Set([shooter.id]), shooterId: shooter.id, bounces: 0 };
    engine._hitStop?.(0.05);
    engine._requestShake?.(0.9);
    emit(engine, { type: 'mayhem_super', team, playerId: shooter.id, pos: { ...shooter.pos } });
    return;
  }

  // a gap in the wall near where the shot is going: steer most of the miss away
  if (!cross || chip) return;
  if (Math.abs(cross.z) > G + 1.2 || cross.y > PITCH.GOAL_HEIGHT + 0.8) return;
  const gap = findGap(wall, cross.z, cross.y, M.AIM_HELP_REACH);
  if (!gap) return;
  const k = ai ? M.AIM_HELP_AI : M.AIM_HELP_USER;
  const t = Math.max(0.12, cross.t);
  ball.vel.z += ((gap.z - cross.z) / t) * k;
  ball.vel.y += ((gap.y - cross.y) / t) * k;
}

/**
 * The computer wants to shoot (MatchEngine._aiActions.shoot): null = not yet (its side shot a moment ago),
 * else where on the goal line to aim: a gap in the wall, or its weakest part.
 */
export function mayhemAiShot(engine, shooter) {
  const m = engine.mayhem;
  const team = shooter.team;
  if (m.meter[team] < 1) {
    const close = Math.abs(oppGoalX(team) - shooter.pos.x) < M.AI_CLOSE_DIST;
    if (close ? m.aiShotAge[team] < M.AI_CLOSE_GAP : m.aiShotCd[team] > 0) return null;
    m.aiShotCd[team] = rand(M.AI_SHOT_GAP_MIN, M.AI_SHOT_GAP_MAX);
  }
  m.aiShotAge[team] = 0;
  return aiWallTarget(m, other(team));
}

/** Where the computer aims on `team`'s wall: a gap if there is one, else by the damage done so far. */
function aiWallTarget(m, team) {
  const wall = m.walls[team];
  const gap = findGap(wall, 0, 1.2, 9);
  if (gap) return gap.z;
  // no gap yet: at the weakest part (the fewest bricks standing around it)
  let bestZ = (Math.random() * 2 - 1) * (G - 0.8);
  let bestN = Infinity;
  for (let k = 0; k < 5; k++) {
    const z = (Math.random() * 2 - 1) * (G - 0.8);
    let n = 0;
    for (let i = 0; i < WALL_BRICKS.length; i++) if (wall[i] && Math.abs(WALL_BRICKS[i].cz - z) < 1.1) n += 1;
    if (n < bestN) {
      bestN = n;
      bestZ = z;
    }
  }
  return bestZ;
}

// ----------------------------------------------------------------------------------------------------
// Crates
// ----------------------------------------------------------------------------------------------------
function pickKind() {
  let u = Math.random() * M.CRATE_KINDS.reduce((a, k) => a + k[1], 0);
  for (const [kind, w] of M.CRATE_KINDS) {
    u -= w;
    if (u <= 0) return kind;
  }
  return M.CRATE_KINDS[0][0];
}

/** kind: this one (the sure DWIE PIŁKI crate), else a random one; returns the crate (null: no free spot). */
function spawnCrate(engine, kind = null, life = M.CRATE_LIFE_SEC) {
  const m = engine.mayhem;
  for (let tries = 0; tries < 8; tries++) {
    const x = rand(-PITCH.HALF_LENGTH + 7, PITCH.HALF_LENGTH - 7);
    const z = rand(-PITCH.HALF_WIDTH + 4, PITCH.HALF_WIDTH - 4);
    if (m.zones.some((zn) => Math.hypot(x - zn.x, z - zn.z) < zn.r + 1)) continue;
    if (m.crates.some((c) => Math.hypot(x - c.x, z - c.z) < 6)) continue;
    const crate = { id: ++m.seq, kind: kind || pickKind(), x, z, age: 0, life };
    if (crate.kind === 'multiball') m.multiballT = null; // (one has fallen: no sure one needed)
    m.crates.push(crate);
    emit(engine, { type: 'mayhem_crate', id: crate.id, kind: crate.kind, pos: { x, y: 0, z } });
    return crate;
  }
  return null;
}

/** GRZYBEK: once a match, near the centre spot; it stays until somebody takes it. */
function spawnMushroom(engine) {
  const m = engine.mayhem;
  let x = 0;
  let z = 0;
  for (let tries = 0; tries < 10; tries++) {
    x = rand(-8, 8);
    z = rand(-PITCH.HALF_WIDTH + 6, PITCH.HALF_WIDTH - 6);
    if (!m.zones.some((zn) => Math.hypot(x - zn.x, z - zn.z) < zn.r + 1) && !m.crates.some((c) => Math.hypot(x - c.x, z - c.z) < 5)) break;
  }
  const crate = { id: ++m.seq, kind: 'mushroom', x, z, age: 0, life: Infinity };
  m.crates.push(crate);
  emit(engine, { type: 'mayhem_crate', id: crate.id, kind: crate.kind, pos: { x, y: 0, z } });
}

/** Bricks out of `team`'s wall, knocked in by nobody's ball: the hammer (`by`: whose) and the „?” sabotage. */
function hammerWall(engine, team, by, count = M.HAMMER_BRICKS) {
  const m = engine.mayhem;
  const z = (Math.random() * 2 - 1) * (G - 1);
  const bricks = knockBricks(m, team, z, rand(0.5, 2.2), count, 0.5);
  if (bricks.length) {
    emit(engine, {
      type: 'mayhem_wall',
      team,
      side: Math.sign(ownGoalX(team)) || 1,
      bricks,
      pos: { x: ownGoalX(team), y: 1.4, z },
      speed: 24,
      super: false,
      by,
      hammer: true,
      left: standing(m.walls[team]),
    });
    dropRubble(engine, team, z, bricks.length);
  }
  return bricks;
}

// what mayhemMystery.js needs of this file
export const MYSTERY_API = { emit, floorPlayer, hammerWall, turboSec: M.TURBO_SEC };

function applyCrate(engine, crate, player) {
  const m = engine.mayhem;
  const team = player.team;
  const foe = other(team);
  let kind = crate.kind;
  if (kind === 'mystery') {
    m.myst.t = rand(MYSTERY.GAP_MIN, MYSTERY.GAP_MAX);
    emit(engine, { type: 'mayhem_pickup', id: crate.id, kind, team, playerId: player.id, pos: { x: crate.x, y: 0, z: crate.z }, keeperId: null });
    startRoll(engine, player, MYSTERY_API);
    return;
  }
  // a whole wall needs no mason: he takes the hammer to theirs instead
  if (kind === 'mason' && standing(m.walls[team]) === WALL_BRICKS.length) kind = 'hammer';
  // two walls alike: nothing to swap, so it is a hammer too
  if (kind === 'swap' && sameWalls(m)) kind = 'hammer';
  // nobody on the bench to run on (he is on already: his clock is wound back up below)
  if (kind === 'clone' && !(m.clone && m.clone.team === team) && !benchMan(engine, team)) kind = 'turbo';
  let bricks = null;
  if (kind === 'bomb') {
    m.meter[team] = 1;
  } else if (kind === 'turbo') {
    m.turbo[team] = M.TURBO_SEC;
  } else if (kind === 'frost') {
    m.frost[foe] = M.FROST_SEC;
    for (const p of engine.players) {
      if (p.team !== foe || p.mayhemGiant) continue;
      p.stunTimer = Math.max(p.stunTimer || 0, M.FROST_SEC);
      if (engine.ball.ownerId === p.id) dropBall(engine, p);
    }
  } else if (kind === 'hammer') {
    bricks = hammerWall(engine, foe, team);
  } else if (kind === 'swap') {
    swapWalls(engine, team);
  } else if (kind === 'rubber') {
    m.rubber = M.RUBBER_SEC;
  } else if (kind === 'moon') {
    m.moonTimer = M.MOON_SEC; // (a second one winds the clock back up)
  } else if (kind === 'ticking') {
    m.ticking = { id: ++m.seq, team, t: M.TICK_SEC, dumpCd: 0 };
  } else if (kind === 'clone') {
    startClone(engine, player);
  } else if (kind === 'mason') {
    bricks = rebuildWall(m, team, M.MASON_BRICKS);
    if (bricks.length) emit(engine, { type: 'mayhem_rebuild', team, bricks, all: false });
  } else if (kind === 'shield') {
    m.shield[team] = M.SHIELD_SEC;
  } else if (kind === 'magnet') {
    endMagnet(engine);
    if (!player.mayhemGiant) m.magnet = { id: player.id, team, t: M.MAGNET_SEC, had: false, kickCd: 0 };
  } else if (kind === 'multiball') {
    startExtraBall(engine, team);
  }
  const gk = kind === 'shield' ? engine.players.find((q) => q.team === team && q.isGK) : null;
  emit(engine, { type: 'mayhem_pickup', id: crate.id, kind, team, playerId: player.id, pos: { x: crate.x, y: 0, z: crate.z }, keeperId: gk?.id ?? null });
  if (kind === 'mushroom') startGiant(engine, player);
}

// ----------------------------------------------------------------------------------------------------
// OLBRZYM (the mushroom crate)
// ----------------------------------------------------------------------------------------------------
function startGiant(engine, p) {
  const m = engine.mayhem;
  endGiant(engine);
  m.giant = { id: p.id, team: p.team, t: M.GIANT_SEC, call: 0, smashCd: 0, scripted: false };
  p.mayhemGiant = true;
  p.stunTimer = 0;
  p.slipT = 0;
  if (p.mayhemRun != null) {
    p.scripted = false;
    p.mayhemRun = null;
  }
  // the human's side: he is the man to play now
  if (engine.isHumanTeam(p.team)) engine._setControlled(p.id, p.team);
  callBall(engine, p);
  engine._requestShake?.(0.6);
  emit(engine, { type: 'mayhem_giant', playerId: p.id, team: p.team, pos: { ...p.pos } });
}

function endGiant(engine) {
  const m = engine.mayhem;
  const g = m?.giant;
  if (!g) return;
  m.giant = null;
  const p = engine.players.find((q) => q.id === g.id) || engine.sentOff.find((q) => q.id === g.id);
  if (!p) return;
  p.mayhemGiant = false;
  if (g.scripted) p.scripted = false;
  emit(engine, { type: 'mayhem_giant_end', playerId: p.id, team: p.team, pos: { ...p.pos } });
}

/** The ball flies to the giant (whoever has it lets go): it lands at his feet in GIANT_CALL_SEC. */
function callBall(engine, p) {
  const m = engine.mayhem;
  const ball = engine.ball;
  if (ball.ownerId === p.id) return;
  if (ball.ownerId) {
    const owner = engine.players.find((q) => q.id === ball.ownerId);
    if (owner) {
      owner.hasBall = false;
      owner.passTurn = null;
    }
    ball.ownerId = null;
  }
  endSuperBall(engine);
  ball.passTargetId = null;
  ball.shotInFlight = false;
  ball.pos.y = Math.max(ball.pos.y, BALL_RADIUS + 0.2);
  const T = M.GIANT_CALL_SEC;
  ball.vel.x = (p.pos.x - ball.pos.x) / T;
  ball.vel.z = (p.pos.z - ball.pos.z) / T;
  ball.vel.y = (BALL_RADIUS + 0.4 - ball.pos.y) / T - 0.5 * GRAVITY * T;
  ball.curve = 0;
  ball.topSpin = 0;
  ball.reservedTimer = T + 0.1; // nobody else takes it on its way
  ball.reservedFor = p.id;
  ball.reservedAlt = null;
  m.giant.call = T;
}

/** Every tick while he is a giant (after the players' moves and collisions). */
function stepGiant(engine, dt) {
  const m = engine.mayhem;
  const g = m.giant;
  if (!g) return;
  const p = engine.players.find((q) => q.id === g.id);
  g.t -= dt;
  if (!p || p.sentOff || g.t <= 0) {
    endGiant(engine);
    return;
  }
  const ball = engine.ball;
  const team = p.team;
  // nothing puts him down: no stun, no slip, no tackle takes the ball
  p.stunTimer = 0;
  p.slipT = 0;
  p.stealImmuneTimer = Math.max(p.stealImmuneTimer || 0, 0.3);
  p.mayhemSpeed = M.GIANT_SPEED;
  if (g.smashCd > 0) g.smashCd = Math.max(0, g.smashCd - dt);

  // the ball: on its way to him it homes on his feet; a loose one near him is his
  if (g.call > 0) {
    g.call = Math.max(0, g.call - dt);
    if (!ball.ownerId) {
      const left = Math.max(0.06, g.call);
      ball.vel.x = (p.pos.x - ball.pos.x) / left;
      ball.vel.z = (p.pos.z - ball.pos.z) / left;
    } else {
      g.call = 0;
    }
  }
  let has = ball.ownerId === p.id;
  if (!has && !ball.ownerId && !ball.superShot && !(ball.pickupCooldown > 0 && ball.pickupIgnoreId === p.id)) {
    if (Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z) < M.GIANT_GRAB_R && ball.pos.y < M.GIANT_GRAB_H) {
      g.call = 0;
      engine._giveBallTo(p);
      has = true;
    }
  }
  // a team-mate the computer plays has it: it goes to him
  if (!has && !g.call && ball.ownerId) {
    const owner = engine.players.find((q) => q.id === ball.ownerId);
    if (owner && owner.team === team && !engine.isControlledId(owner.id)) callBall(engine, p);
  }

  // everybody bounces off him: the rivals go down, the team-mates are shoved aside
  const reach = M.GIANT_BODY_R + PLAYER_RADIUS;
  for (const q of engine.players) {
    if (q === p || q.sentOff || q.offPitch) continue;
    const dx = q.pos.x - p.pos.x;
    const dz = q.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= reach) continue;
    const nx = d > 1e-3 ? dx / d : 1;
    const nz = d > 1e-3 ? dz / d : 0;
    q.pos.x = p.pos.x + nx * reach;
    q.pos.z = p.pos.z + nz * reach;
    if (q.team !== team) {
      if (!(q.stunTimer > 0)) {
        knockPlayer(engine, q, p.pos.x, p.pos.z, M.GIANT_STUN, 'giant');
        q.vel.x = nx * M.GIANT_FLING;
        q.vel.z = nz * M.GIANT_FLING;
        q.speed = M.GIANT_FLING;
        q.mhFlungT = M.GIANT_GLASS_SEC; // (thrown: if he hits the glass in this time, it cracks: stepMayhem)
        q.mhFlungBy = p.id;
      }
    } else {
      const vn = q.vel.x * nx + q.vel.z * nz;
      if (vn < 4) {
        q.vel.x += nx * (4 - vn);
        q.vel.z += nz * (4 - vn);
      }
    }
  }

  // GRUZ: a heap he walks over is crushed
  if (m.rubble.length) m.rubble = m.rubble.filter((h) => Math.hypot(h.x - p.pos.x, h.z - p.pos.z) > h.r + 0.7);

  // at the rivals' goal: through the wall, and the ball he carries goes in through the hole
  const goalX = oppGoalX(team);
  const side = Math.sign(goalX) || 1;
  const foe = other(team);
  if (!g.smashCd && side * p.pos.x > PITCH.HALF_LENGTH - M.GIANT_SMASH_DIST && Math.abs(p.pos.z) < G + 0.5) {
    const zc = clamp(has ? ball.pos.z : p.pos.z, -G + 0.8, G - 0.8);
    const wall = m.walls[foe];
    if (m.shield[foe] > 0) {
      // (a shield does not stop him either)
      m.shield[foe] = 0;
      emit(engine, { type: 'mayhem_shield', team: foe, side, pos: { x: side * PITCH.HALF_LENGTH, y: 1.2, z: zc }, speed: 30, super: true, broken: true, by: team, giant: true });
    }
    const bricks = [];
    for (let i = 0; i < WALL_BRICKS.length; i++) {
      const b = WALL_BRICKS[i];
      if (wall[i] && b.z1 > zc - M.GIANT_HOLE_HALF && b.z0 < zc + M.GIANT_HOLE_HALF) {
        wall[i] = 0;
        bricks.push(i);
      }
    }
    if (bricks.length) {
      m.wallSeq[foe] += 1;
      g.smashCd = 0.6;
      engine._requestShake?.(1);
      emit(engine, { type: 'mayhem_wall', team: foe, side, bricks, pos: { x: side * PITCH.HALF_LENGTH, y: 1.2, z: zc }, speed: 30, super: true, by: team, giant: true, left: standing(wall) });
      dropRubble(engine, foe, zc, bricks.length);
    }
    if (has) {
      // in it goes: flat and hard through the hole (whoever stands in the way goes down)
      p.hasBall = false;
      ball.ownerId = null;
      ball.passTargetId = null;
      ball.pos.x = side * (PITCH.HALF_LENGTH - 0.9);
      ball.pos.y = BALL_RADIUS + 0.25;
      ball.pos.z = zc;
      ball.vel.x = side * M.GIANT_BALL_SPEED;
      ball.vel.y = 1.2;
      ball.vel.z = 0;
      ball.curve = 0;
      ball.topSpin = 0;
      ball.pickupCooldown = 0.6;
      ball.pickupIgnoreId = p.id;
      setBallTouch(ball, p);
      ball.lastShotTeam = team;
      ball.lastShotPlayer = p.data;
      ball.shotInFlight = true;
      ball.shotTeam = team;
      ball.superShot = true;
      m.superBall = { team, left: 0.8, hit: new Set([p.id]), shooterId: p.id, bounces: 0, giant: true };
      g.smashCd = 1.2;
    }
  }

  // the computer's giant: straight for the goal with the ball, else after it
  const ai = !engine.isControlledId(p.id);
  if (ai) {
    let tx;
    let tz;
    if (has) {
      tx = side * (PITCH.HALF_LENGTH + 1);
      tz = clamp(p.pos.z * 0.5, -(G - 1.2), G - 1.2);
    } else if (!ball.ownerId || engine.players.find((q) => q.id === ball.ownerId)?.team !== team) {
      tx = ball.pos.x;
      tz = ball.pos.z;
    } else {
      tx = side * (PITCH.HALF_LENGTH - 7);
      tz = clamp(p.pos.z, -G, G);
    }
    p.scripted = true;
    g.scripted = true;
    movePlayerToward(p, tx, tz, dt, { sprint: true, arrivalRadius: 0.2 });
  } else if (g.scripted) {
    p.scripted = false;
    g.scripted = false;
  }
}

/**
 * The computer's men go for a crate: of each side, the nearest free man within AI_CRATE_RANGE runs to it
 * (player.scripted: the team AI leaves him to it), until it is taken, he gets the ball or he is knocked over.
 */
function runForCrate(engine, crate, dt) {
  crate.runners = crate.runners || { red: null, blue: null };
  const m = engine.mayhem;
  for (const team of ['red', 'blue']) {
    let p = crate.runners[team] ? engine.players.find((q) => q.id === crate.runners[team]) : null;
    const busy = (q) => q.hasBall || engine.ball.ownerId === q.id || engine.isControlledId(q.id) || q.stunTimer > 0 || q.aerial || q.passTurn || q.kickWind;
    // ZAMIANA MURÓW: a side whose own wall is the better one leaves that crate alone
    const unwanted = crate.kind === 'swap' && standing(m.walls[team]) > standing(m.walls[other(team)]);
    if (p && (busy(p) || unwanted)) {
      p.scripted = false;
      p.mayhemRun = null;
      crate.runners[team] = null;
      p = null;
    }
    if (!p) {
      if (unwanted) continue;
      const shroom = crate.kind === 'mushroom';
      let best = shroom ? M.MUSHROOM_RANGE : M.AI_CRATE_RANGE;
      for (const q of engine.players) {
        if (q.team !== team || q.scripted || busy(q) || (shroom && (q.isGK || q.mayhemGiant || q.mayhemClone))) continue;
        const d = Math.hypot(q.pos.x - crate.x, q.pos.z - crate.z);
        if (d < best) {
          best = d;
          p = q;
        }
      }
      if (!p) continue;
      crate.runners[team] = p.id;
      p.scripted = true;
      p.mayhemRun = crate.id;
    }
    movePlayerToward(p, crate.x, crate.z, dt, { sprint: true, arrivalRadius: 0.3 });
  }
}

function releaseRunners(engine, crate) {
  if (!crate.runners) return;
  for (const team of ['red', 'blue']) {
    const p = crate.runners[team] ? engine.players.find((q) => q.id === crate.runners[team]) : null;
    if (p && p.mayhemRun === crate.id) {
      p.scripted = false;
      p.mayhemRun = null;
    }
    crate.runners[team] = null;
  }
}

/** The ball leaves a man who is knocked over / frozen: it stays where it is, anybody's. */
function dropBall(engine, p) {
  const ball = engine.ball;
  if (ball.ownerId !== p.id || p.mayhemGiant) return;
  ball.ownerId = null;
  p.hasBall = false;
  ball.vel.x = p.vel.x * 0.4;
  ball.vel.z = p.vel.z * 0.4;
  ball.vel.y = 0;
  ball.pickupCooldown = 0.3;
  ball.pickupIgnoreId = p.id;
}

/** A man goes down on his backside and gets up (the slip pose, playerMesh.js), thrown away from (fromX, fromZ) at `push` u/s. */
function floorPlayer(engine, p, fromX, fromZ, stun, push = 0) {
  if (p.mayhemGiant) return; // (OLBRZYM: nothing puts him down)
  dropBall(engine, p);
  p.stunTimer = Math.max(p.stunTimer || 0, stun);
  p.slipT = stun;
  p.tackleTimer = 0;
  p.animState = 'idle';
  const dx = p.pos.x - fromX;
  const dz = p.pos.z - fromZ;
  const d = Math.hypot(dx, dz);
  p.vel.x = d > 0.01 ? (dx / d) * push : 0;
  p.vel.z = d > 0.01 ? (dz / d) * push : 0;
  p.speed = push;
}

function knockPlayer(engine, p, fromX, fromZ, stun, cause) {
  if ((p.stunTimer || 0) >= stun || p.mayhemGiant) return;
  dropBall(engine, p);
  p.stunTimer = stun;
  p.tackleTimer = 0;
  const dx = p.pos.x - fromX;
  const dz = p.pos.z - fromZ;
  const d = Math.hypot(dx, dz) || 1;
  p.vel.x = (dx / d) * 5;
  p.vel.z = (dz / d) * 5;
  emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause });
}

// ----------------------------------------------------------------------------------------------------
// PIORUN
// ----------------------------------------------------------------------------------------------------
function stepBolt(engine, dt) {
  const m = engine.mayhem;
  if (m.bolt) {
    m.bolt.t -= dt;
    if (m.bolt.t <= 0) {
      m.bolt = null;
      if (engine.phase === 'playing') strikeBolt(engine);
    }
    return;
  }
  m.boltT -= dt;
  if (m.boltT > 0 || engine.phase !== 'playing') return;
  if (calamity(m) || m.superBall) {
    m.boltT = 1.5; // one disaster at a time
    return;
  }
  m.boltT = rand(M.BOLT_GAP_MIN, M.BOLT_GAP_MAX);
  m.bolt = { t: M.BOLT_WARN_SEC };
  emit(engine, { type: 'mayhem_storm' });
}

function strikeBolt(engine) {
  const ball = engine.ball;
  const x = clamp(ball.pos.x, -PITCH.HALF_LENGTH + 1, PITCH.HALF_LENGTH - 1);
  const z = clamp(ball.pos.z, -PITCH.HALF_WIDTH + 1, PITCH.HALF_WIDTH - 1);
  // everybody goes down (the keepers too) and gets up; who stood close is thrown back
  for (const p of engine.players) {
    const d = Math.hypot(p.pos.x - x, p.pos.z - z);
    floorPlayer(engine, p, x, z, M.BOLT_STUN, d < M.BOLT_PUSH_R ? 6 * (1 - d / M.BOLT_PUSH_R) : 0);
  }
  // the ball: up and away to a random place on the pitch
  let tx = 0;
  let tz = 0;
  for (let i = 0; i < 12; i++) {
    tx = rand(-PITCH.HALF_LENGTH + 7, PITCH.HALF_LENGTH - 7);
    tz = rand(-PITCH.HALF_WIDTH + 4, PITCH.HALF_WIDTH - 4);
    if (Math.hypot(tx - x, tz - z) >= M.BOLT_MIN_DIST) break;
  }
  const T = M.BOLT_FLIGHT_SEC;
  endSuperBall(engine);
  ball.ownerId = null;
  ball.passTargetId = null;
  ball.pos.y = Math.max(ball.pos.y, BALL_RADIUS);
  ball.vel.x = (tx - ball.pos.x) / T;
  ball.vel.z = (tz - ball.pos.z) / T;
  ball.vel.y = -0.5 * GRAVITY * T;
  ball.pickupCooldown = 0.4;
  ball.pickupIgnoreId = null;
  engine._requestShake?.(1);
  emit(engine, { type: 'mayhem_bolt', pos: { x, y: 0, z }, to: { x: tx, z: tz } });
}

// ----------------------------------------------------------------------------------------------------
// SMOCZYCA
// ----------------------------------------------------------------------------------------------------
function startDragon(engine) {
  const m = engine.mayhem;
  const ball = engine.ball;
  // a few steps from the ball, on the pitch, away from the goals
  const a = Math.random() * Math.PI * 2;
  const d = rand(5.5, 9);
  const x = clamp(ball.pos.x + Math.cos(a) * d, -PITCH.HALF_LENGTH + 9, PITCH.HALF_LENGTH - 9);
  const z = clamp(ball.pos.z + Math.sin(a) * d, -PITCH.HALF_WIDTH + 5, PITCH.HALF_WIDTH - 5);
  m.dragon = { id: ++m.seq, phase: 'in', t: 0, x, z, yaw: Math.atan2(ball.pos.x - x, ball.pos.z - z), fx: x, fz: z };
  emit(engine, { type: 'mayhem_dragon', id: m.dragon.id, pos: { x, y: 0, z } });
}

function stepDragon(engine, dt) {
  const m = engine.mayhem;
  const dr = m.dragon;
  if (!dr) {
    m.dragonT -= dt;
    if (m.dragonT <= 0 && engine.phase === 'playing') {
      if (calamity(m)) {
        m.dragonT = 2; // (one disaster at a time)
        return;
      }
      m.dragonT = rand(M.DRAGON_GAP_MIN, M.DRAGON_GAP_MAX);
      startDragon(engine);
    }
    return;
  }
  dr.t += dt;
  const ball = engine.ball;
  if (dr.phase === 'in') {
    if (dr.t >= M.DRAGON_IN_SEC) {
      dr.phase = 'sit';
      dr.t = 0;
      // the stadium shakes: the men nearest to where she came down lose their feet
      const byDist = engine.players.map((p) => ({ p, d: Math.hypot(p.pos.x - dr.x, p.pos.z - dr.z) })).sort((a, b) => a.d - b.d);
      byDist.forEach(({ p, d }, i) => {
        if (d > M.DRAGON_LAND_FALL_R && i >= M.DRAGON_LAND_MIN) return;
        if (p.mayhemGiant) return;
        floorPlayer(engine, p, dr.x, dr.z, M.DRAGON_LAND_STUN, M.DRAGON_LAND_PUSH * Math.max(0, 1 - d / M.DRAGON_LAND_FALL_R));
        emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause: 'land' });
      });
      engine._requestShake?.(1);
      emit(engine, { type: 'mayhem_dragon_land', id: dr.id, pos: { x: dr.x, y: 0, z: dr.z } });
    }
    return;
  }
  if (dr.phase === 'sit') {
    // she turns her head to the ball
    const want = Math.atan2(ball.pos.x - dr.x, ball.pos.z - dr.z);
    let diff = want - dr.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    dr.yaw += diff * (1 - Math.exp(-6 * dt));
    if (dr.t >= M.DRAGON_SIT_SEC) {
      dr.phase = 'fire';
      dr.t = 0;
      dr.fx = clamp(dr.x + Math.sin(dr.yaw) * M.DRAGON_FIRE_DIST, -PITCH.HALF_LENGTH + 4, PITCH.HALF_LENGTH - 4);
      dr.fz = clamp(dr.z + Math.cos(dr.yaw) * M.DRAGON_FIRE_DIST, -PITCH.HALF_WIDTH + 3, PITCH.HALF_WIDTH - 3);
      const zone = { id: ++m.seq, x: dr.fx, z: dr.fz, r: M.SCORCH_R, left: M.SCORCH_SEC, age: 0 };
      m.zones.push(zone);
      while (m.zones.length > M.SCORCH_MAX) m.zones.shift();
      for (const p of engine.players) {
        if (Math.hypot(p.pos.x - zone.x, p.pos.z - zone.z) <= zone.r) knockPlayer(engine, p, dr.x, dr.z, M.FIRE_STUN, 'fire');
      }
      if (!ball.ownerId && Math.hypot(ball.pos.x - zone.x, ball.pos.z - zone.z) <= zone.r && ball.pos.y < 1.2) {
        ball.vel.x = 0;
        ball.vel.z = 0;
      }
      engine._requestShake?.(0.8);
      emit(engine, { type: 'mayhem_fire', id: dr.id, zone: { id: zone.id, x: zone.x, z: zone.z, r: zone.r }, pos: { x: dr.x, y: 0, z: dr.z }, yaw: dr.yaw });
    }
    return;
  }
  if (dr.phase === 'fire') {
    if (dr.t >= M.DRAGON_FIRE_SEC) {
      dr.phase = 'out';
      dr.t = 0;
    }
    return;
  }
  if (dr.t >= M.DRAGON_OUT_SEC) m.dragon = null;
}

// ----------------------------------------------------------------------------------------------------
// MAGNES (a crate): the ball sticks to the man who took it
// ----------------------------------------------------------------------------------------------------
function endMagnet(engine) {
  const m = engine.mayhem;
  const mg = m?.magnet;
  if (!mg) return;
  m.magnet = null;
  emit(engine, { type: 'mayhem_magnet_end', playerId: mg.id, team: mg.team });
}

function stepMagnet(engine, dt) {
  const m = engine.mayhem;
  const mg = m.magnet;
  if (!mg) return;
  mg.t -= dt;
  const p = engine.players.find((q) => q.id === mg.id);
  if (!p || p.sentOff || p.offPitch || mg.t <= 0) {
    endMagnet(engine);
    return;
  }
  const ball = engine.ball;
  const has = ball.ownerId === p.id;
  // he has just played it (or lost it): it is let go for a moment
  if (mg.had && !has) mg.kickCd = M.MAGNET_KICK_SEC;
  mg.had = has;
  if (mg.kickCd > 0) mg.kickCd = Math.max(0, mg.kickCd - dt);
  if (has) {
    p.stealImmuneTimer = Math.max(p.stealImmuneTimer || 0, 0.3); // nobody takes it off him
    return;
  }
  if (ball.ownerId || ball.superShot || mg.kickCd > 0 || p.stunTimer > 0 || p.aerial || ball.pos.y > 2.4) return;
  if (ball.reservedTimer > 0 && ball.reservedFor !== p.id) return;
  // (his own side's shot or pass is not pulled back)
  if (ball.shotInFlight && ball.shotTeam === p.team) return;
  if (ball.passTargetId && engine.players.find((q) => q.id === ball.passTargetId)?.team === p.team) return;
  const dx = p.pos.x - ball.pos.x;
  const dz = p.pos.z - ball.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > M.MAGNET_R) return;
  if (d < M.MAGNET_GRAB_R && ball.pos.y < 1.3 && !(ball.pickupCooldown > 0 && ball.pickupIgnoreId === p.id)) {
    engine._giveBallTo(p);
    mg.had = true;
    emit(engine, { type: 'mayhem_magnet_grab', playerId: p.id, team: p.team, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } });
    return;
  }
  // pulled in: harder the nearer, the sideways drift dies away
  const a = M.MAGNET_PULL * (1 - 0.6 * (d / M.MAGNET_R)) * dt;
  const nx = dx / (d || 1);
  const nz = dz / (d || 1);
  const vn = ball.vel.x * nx + ball.vel.z * nz;
  const k = Math.exp(-3 * dt);
  ball.vel.x = (ball.vel.x - vn * nx) * k + vn * nx + nx * a;
  ball.vel.z = (ball.vel.z - vn * nz) * k + vn * nz + nz * a;
  ball.curve = 0;
}

// ----------------------------------------------------------------------------------------------------
// TRZĘSIENIE ZIEMI
// ----------------------------------------------------------------------------------------------------
/** One disaster at a time (SMOCZYCA, PIORUN, the quake, the whirlwind). */
function calamity(m) {
  return Boolean(m.dragon || m.bolt || m.quake || m.tornado);
}

function stepQuake(engine, dt) {
  const m = engine.mayhem;
  const q = m.quake;
  if (!q) {
    m.quakeT -= dt;
    if (m.quakeT > 0 || engine.phase !== 'playing') return;
    if (calamity(m) || m.superBall) {
      m.quakeT = 2;
      return;
    }
    m.quakeT = rand(M.QUAKE_GAP_MIN, M.QUAKE_GAP_MAX);
    m.quake = { phase: 'warn', t: M.QUAKE_WARN_SEC, jolts: 0, next: 0 };
    emit(engine, { type: 'mayhem_quake_warn' });
    return;
  }
  q.t -= dt;
  if (q.phase === 'warn') {
    if (q.t > 0) return;
    q.phase = 'shake';
    q.t = M.QUAKE_SEC;
    engine._requestShake?.(0.9);
    emit(engine, { type: 'mayhem_quake', dur: M.QUAKE_SEC });
    // some lose their feet
    for (const p of engine.players) {
      if (p.sentOff || p.offPitch || p.mayhemGiant || Math.random() > M.QUAKE_FALL_P) continue;
      floorPlayer(engine, p, p.pos.x + rand(-1, 1), p.pos.z + rand(-1, 1), M.QUAKE_STUN, 1.5);
      emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause: 'quake' });
    }
  }
  // the jolts: bricks out of both walls, a ball on the grass hops
  q.next -= dt;
  if (q.next <= 0 && q.jolts < M.QUAKE_JOLTS) {
    q.next = M.QUAKE_SEC / M.QUAKE_JOLTS;
    q.jolts += 1;
    for (const t of ['red', 'blue']) {
      const z = (Math.random() * 2 - 1) * G;
      const bricks = knockBricks(m, t, z, rand(0.8, PITCH.GOAL_HEIGHT), M.QUAKE_BRICKS, 2.5);
      if (!bricks.length) continue;
      const b = WALL_BRICKS[bricks[0]];
      emit(engine, { type: 'mayhem_wall', team: t, side: Math.sign(ownGoalX(t)) || 1, bricks, pos: { x: ownGoalX(t), y: b.cy, z: b.cz }, speed: 8, super: false, by: null, quake: true, left: standing(m.walls[t]) });
      dropRubble(engine, t, b.cz, bricks.length);
    }
    const ball = engine.ball;
    if (!ball.ownerId && ball.pos.y < BALL_RADIUS + 0.3) {
      ball.vel.y = Math.max(ball.vel.y, rand(3, 5.5));
      ball.vel.x += rand(-2, 2);
      ball.vel.z += rand(-2, 2);
    }
    emit(engine, { type: 'mayhem_quake_jolt', n: q.jolts });
  }
  if (q.t <= 0) m.quake = null;
}

// ----------------------------------------------------------------------------------------------------
// TRĄBA POWIETRZNA
// ----------------------------------------------------------------------------------------------------
function startTornado(engine) {
  const m = engine.mayhem;
  const ball = engine.ball;
  // a few steps from the ball, away from the goals
  const a = Math.random() * Math.PI * 2;
  const d = rand(9, 13);
  const x = clamp(ball.pos.x + Math.cos(a) * d, -PITCH.HALF_LENGTH + 9, PITCH.HALF_LENGTH - 9);
  const z = clamp(ball.pos.z + Math.sin(a) * d, -PITCH.HALF_WIDTH + 3, PITCH.HALF_WIDTH - 3);
  m.tornado = { id: ++m.seq, phase: 'in', t: 0, x, z, vx: 0, vz: 0, wander: Math.random() * Math.PI * 2, hold: 0, spin: 0, ballCd: 0, cd: new Map() };
  emit(engine, { type: 'mayhem_tornado', id: m.tornado.id, pos: { x, y: 0, z } });
}

function stepTornado(engine, dt) {
  const m = engine.mayhem;
  const tw = m.tornado;
  if (!tw) {
    m.tornadoT -= dt;
    if (m.tornadoT > 0 || engine.phase !== 'playing') return;
    if (calamity(m) || m.superBall || m.giant) {
      m.tornadoT = 2;
      return;
    }
    m.tornadoT = rand(M.TORNADO_GAP_MIN, M.TORNADO_GAP_MAX);
    startTornado(engine);
    return;
  }
  tw.t += dt;
  if (tw.phase === 'in' && tw.t >= M.TORNADO_IN_SEC) {
    tw.phase = 'spin';
    tw.t = 0;
  } else if (tw.phase === 'spin' && tw.t >= M.TORNADO_SEC) {
    tw.phase = 'out';
    tw.t = 0;
  } else if (tw.phase === 'out' && tw.t >= M.TORNADO_OUT_SEC) {
    m.tornado = null;
    return;
  }
  const power = tw.phase === 'in' ? 0 : tw.phase === 'out' ? 1 - tw.t / M.TORNADO_OUT_SEC : 1;
  const ball = engine.ball;

  // it wanders, drawn lazily after the ball
  tw.wander += rand(-1.5, 1.5) * dt;
  let gx = ball.pos.x - tw.x;
  let gz = ball.pos.z - tw.z;
  const gd = Math.hypot(gx, gz) || 1;
  gx = (gx / gd) * 0.7 + Math.cos(tw.wander) * 0.3;
  gz = (gz / gd) * 0.7 + Math.sin(tw.wander) * 0.3;
  const k = 1 - Math.exp(-1.2 * dt);
  tw.vx += (gx * M.TORNADO_SPEED - tw.vx) * k;
  tw.vz += (gz * M.TORNADO_SPEED - tw.vz) * k;
  tw.x += tw.vx * dt;
  tw.z += tw.vz * dt;
  const mx = PITCH.HALF_LENGTH - 7;
  const mz = PITCH.HALF_WIDTH - 2.5;
  if (Math.abs(tw.x) > mx) {
    tw.x = Math.sign(tw.x) * mx;
    tw.vx *= -0.5;
    tw.wander = Math.PI - tw.wander;
  }
  if (Math.abs(tw.z) > mz) {
    tw.z = Math.sign(tw.z) * mz;
    tw.vz *= -0.5;
    tw.wander = -tw.wander;
  }
  if (power <= 0) return;

  // the players: drawn in and round; who reaches the middle goes down and is thrown out
  for (const [id, left] of tw.cd) {
    if (left - dt <= 0) tw.cd.delete(id);
    else tw.cd.set(id, left - dt);
  }
  for (const p of engine.players) {
    if (p.sentOff || p.offPitch || p.mayhemGiant || p.stunTimer > 0 || tw.cd.has(p.id)) continue;
    const dx = tw.x - p.pos.x;
    const dz = tw.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > M.TORNADO_PULL_R) continue;
    if (d < M.TORNADO_CORE_R && power > 0.5) {
      tw.cd.set(p.id, 2.5);
      floorPlayer(engine, p, tw.x, tw.z, M.TORNADO_STUN, M.TORNADO_FLING);
      emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause: 'tornado' });
      continue;
    }
    const nx = dx / (d || 1);
    const nz = dz / (d || 1);
    const pull = M.TORNADO_PULL * (1 - d / M.TORNADO_PULL_R) * power * dt;
    p.pos.x += (nx - nz * 0.7) * pull;
    p.pos.z += (nz + nx * 0.7) * pull;
  }

  // the ball: drawn in, spun up in it, thrown out
  if (tw.ballCd > 0) tw.ballCd = Math.max(0, tw.ballCd - dt);
  if (ball.superShot || tw.ballCd > 0) return;
  let dx = tw.x - ball.pos.x;
  let dz = tw.z - ball.pos.z;
  let d = Math.hypot(dx, dz);
  if (ball.ownerId) {
    const owner = engine.players.find((q) => q.id === ball.ownerId);
    if (!owner || owner.mayhemGiant || d > M.TORNADO_CORE_R + 0.4 || power < 0.5) return;
    dropBall(engine, owner);
    if (ball.ownerId) return;
  }
  if (d > M.TORNADO_BALL_R || ball.pos.y > 9) {
    tw.hold = 0;
    return;
  }
  ball.passTargetId = null;
  if (d > M.TORNADO_CORE_R && tw.hold <= 0) {
    const nx = dx / (d || 1);
    const nz = dz / (d || 1);
    const a = M.TORNADO_BALL_PULL * (1 - 0.5 * (d / M.TORNADO_BALL_R)) * power * dt;
    ball.vel.x += (nx - nz * 0.8) * a;
    ball.vel.z += (nz + nx * 0.8) * a;
    ball.curve = 0;
    return;
  }
  // caught: round and up
  if (tw.hold <= 0) {
    tw.spin = Math.atan2(-dz, -dx);
    endSuperBall(engine);
    ball.shotInFlight = false;
    emit(engine, { type: 'mayhem_tornado_catch', id: tw.id, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } });
  }
  tw.hold += dt;
  tw.spin += 7.5 * dt;
  const rr = 0.8 + 0.5 * Math.min(1, tw.hold / M.TORNADO_HOLD_SEC);
  const tx = tw.x + Math.cos(tw.spin) * rr;
  const tz = tw.z + Math.sin(tw.spin) * rr;
  const ty = 0.6 + 4.6 * Math.min(1, tw.hold / M.TORNADO_HOLD_SEC);
  ball.vel.x = (tx - ball.pos.x) * 10 + tw.vx;
  ball.vel.z = (tz - ball.pos.z) * 10 + tw.vz;
  ball.vel.y = (ty - ball.pos.y) * 6 - GRAVITY * dt;
  ball.curve = 0;
  ball.topSpin = 0;
  ball.pickupCooldown = 0.2; // (nobody takes it out of the air)
  ball.pickupIgnoreId = null;
  ball.reservedTimer = 0.2;
  ball.reservedFor = -1;
  ball.reservedAlt = null;
  if (tw.hold < M.TORNADO_HOLD_SEC && power > 0.3) return;
  // out it flies, somewhere on the pitch away from it
  let fx = 0;
  let fz = 0;
  for (let i = 0; i < 12; i++) {
    fx = rand(-PITCH.HALF_LENGTH + 7, PITCH.HALF_LENGTH - 7);
    fz = rand(-PITCH.HALF_WIDTH + 4, PITCH.HALF_WIDTH - 4);
    if (Math.hypot(fx - tw.x, fz - tw.z) >= M.TORNADO_BALL_DIST) break;
  }
  const T = M.TORNADO_BALL_SEC;
  ball.vel.x = (fx - ball.pos.x) / T;
  ball.vel.z = (fz - ball.pos.z) / T;
  ball.vel.y = (BALL_RADIUS - ball.pos.y) / T - 0.5 * GRAVITY * T;
  ball.reservedTimer = 0;
  ball.reservedFor = null;
  ball.pickupCooldown = 0.3;
  tw.hold = 0;
  tw.ballCd = 2.2;
  emit(engine, { type: 'mayhem_tornado_fling', id: tw.id, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, to: { x: fx, z: fz } });
}

// ----------------------------------------------------------------------------------------------------
// DWIE PIŁKI: the second ball (the 'multiball' crate)
// ----------------------------------------------------------------------------------------------------
/** The crate is taken: a second ball drops from the roof (taken again while it is in play: the clock is wound back up). */
function startExtraBall(engine, team) {
  const m = engine.mayhem;
  if (m.extraBall) {
    m.extraBall.left = M.MULTIBALL_SEC;
    m.extraBall.team = team;
    emit(engine, { type: 'mayhem_multiball', id: m.extraBall.id, team, pos: { ...m.extraBall.ball.pos }, left: M.MULTIBALL_SEC, again: true });
    return;
  }
  const ball = createBallState();
  // over the middle of the pitch, on the side away from the match ball, so both are in play at once
  const sx = Math.abs(engine.ball.pos.x) > 2 ? -Math.sign(engine.ball.pos.x) : Math.random() < 0.5 ? -1 : 1;
  ball.pos.x = sx * rand(2, M.XBALL_DROP_X);
  ball.pos.z = rand(-M.XBALL_DROP_Z, M.XBALL_DROP_Z);
  ball.pos.y = M.XBALL_DROP_Y;
  ball.vel.x = rand(-1.5, 1.5);
  ball.vel.z = rand(-1.5, 1.5);
  const xb = {
    id: ++m.seq,
    ball,
    team, // who opened the crate (the HUD's colour)
    left: M.MULTIBALL_SEC,
    glassCd: 0,
    wallCd: 0,
    rubbleCd: 0,
    touchCd: 0,
    lastId: null, // the last man to strike it...
    lastT: 9, // ...this long ago
    runners: { red: null, blue: null },
    cage: null,
  };
  xb.cage = (b, px, py, pz, dt, events) => mayhemCage(engine, b, px, py, pz, dt, events);
  m.extraBall = xb;
  emit(engine, { type: 'mayhem_multiball', id: xb.id, team, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, left: M.MULTIBALL_SEC });
}

/** The second ball is gone. why: 'time' | 'scored' (it went in itself) | 'goal' (the match ball did) | 'kickoff'. */
function endExtraBall(engine, why = 'time', pos = null) {
  const m = engine.mayhem;
  const xb = m?.extraBall;
  if (!xb) return;
  for (const team of ['red', 'blue']) {
    const p = xb.runners[team] ? engine.players.find((q) => q.id === xb.runners[team]) : null;
    if (p && p.mayhemRun === xb.id) {
      p.scripted = false;
      p.mayhemRun = null;
    }
  }
  m.extraBall = null;
  const at = pos || xb.ball.pos;
  emit(engine, { type: 'mayhem_multiball_end', id: xb.id, why, pos: { x: at.x, y: at.y, z: at.z } });
}

/**
 * The second ball went in: it becomes the match ball (the goal, the scorer, the celebration and the replay
 * all read engine.ball), the match ball goes in a puff where it was.
 */
function promoteExtraBall(engine, xb) {
  const ball = engine.ball;
  const b = xb.ball;
  const was = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
  const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
  if (owner) owner.hasBall = false;
  ball.ownerId = null;
  ball.pos.x = b.pos.x;
  ball.pos.y = b.pos.y;
  ball.pos.z = b.pos.z;
  ball.vel.x = b.vel.x;
  ball.vel.y = b.vel.y;
  ball.vel.z = b.vel.z;
  for (const k of ['lastTouchTeam', 'lastTouchPlayer', 'lastTouchPlayerId', 'lastRedTouchPlayer', 'lastBlueTouchPlayer', 'lastShotTeam', 'lastShotPlayer']) ball[k] = b[k] ?? null;
  ball.shotInFlight = false;
  ball.shotTeam = null;
  ball.passTargetId = null;
  ball.curve = 0;
  ball.topSpin = 0;
  ball.aerialShot = null;
  ball.netRippled = false;
  endSuperBall(engine);
  endExtraBall(engine, 'scored', was);
}

/** A man reaches the second ball: he strikes it first time (a keeper at his own goal parries it). */
function strikeExtraBall(engine, xb, p) {
  const m = engine.mayhem;
  const b = xb.ball;
  const team = p.team;
  const own = ownGoalX(team);
  const speedIn = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
  const fwd = attackDir(team);
  let kind;
  if (p.isGK && Math.abs(b.pos.x - own) < PITCH.PENALTY_DEPTH + 1) {
    // a parry out to the side and up, away from his goal
    kind = 'save';
    const zs = b.pos.z >= 0 ? 1 : -1;
    const sp = M.XBALL_PARRY_SPEED + Math.min(6, speedIn * 0.15);
    b.vel.x = fwd * sp * 0.75;
    b.vel.z = zs * sp * 0.65 + rand(-1.5, 1.5);
    b.vel.y = rand(5, 7.5);
    b.shotInFlight = false;
    b.shotTeam = null;
  } else {
    const gx = oppGoalX(team);
    const dist = Math.hypot(gx - b.pos.x, b.pos.z);
    if (dist < M.XBALL_SHOT_RANGE) {
      // first time at the rivals' wall: through a gap if there is one near, else at its weakest part
      kind = 'shot';
      const wall = m.walls[other(team)];
      const gap = findGap(wall, 0, 1.2, 9);
      const tz = gap ? gap.z : aiWallTarget(m, other(team));
      const ty = gap ? gap.y : rand(0.5, 1.6);
      const sp = Math.min(M.XBALL_SHOT_MAX, M.XBALL_SHOT_SPEED + speedIn * 0.25 + (engine.isControlledId?.(p.id) ? 3 : 0));
      const dx = gx - b.pos.x;
      const dz = tz + rand(-0.35, 0.35) - b.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const t = d / sp;
      b.vel.x = (dx / d) * sp;
      b.vel.z = (dz / d) * sp;
      b.vel.y = clamp((ty - b.pos.y) / t - 0.5 * GRAVITY * t, -4, 9);
      b.shotInFlight = true;
      b.shotTeam = team;
      b.lastShotTeam = team;
      b.lastShotPlayer = p.data;
      b.shotSeq = (b.shotSeq || 0) + 1;
    } else {
      // too far: a lofted clearance up the pitch
      kind = 'clear';
      b.vel.x = fwd * M.XBALL_CLEAR_SPEED;
      b.vel.z = -b.pos.z * 0.25 + rand(-3, 3);
      b.vel.y = rand(6.5, 9);
      b.shotInFlight = false;
      b.shotTeam = null;
    }
  }
  b.curve = 0;
  b.topSpin = 0;
  b.flightSeq = (b.flightSeq || 0) + 1;
  b.nearMissReported = false;
  setBallTouch(b, p);
  xb.touchCd = M.XBALL_TOUCH_CD;
  xb.lastId = p.id;
  xb.lastT = 0;
  if (!p.isGK || kind !== 'save') {
    p.kickTimer = 0.28;
    p.animState = 'kick';
  }
  p.yaw = Math.atan2(b.vel.x, b.vel.z);
  emit(engine, { type: 'mayhem_xball_kick', id: xb.id, kind, team, playerId: p.id, pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z }, speed: Math.hypot(b.vel.x, b.vel.y, b.vel.z) });
}

/** The computer's nearest free outfielder of each side goes for the second ball (as for a crate). */
function chaseExtraBall(engine, xb, dt) {
  const b = xb.ball;
  const tx = b.pos.x + b.vel.x * 0.3;
  const tz = b.pos.z + b.vel.z * 0.3;
  const busy = (q) => q.isGK || q.hasBall || engine.ball.ownerId === q.id || engine.isControlledId(q.id) || q.stunTimer > 0 || q.aerial || q.passTurn || q.kickWind;
  for (const team of ['red', 'blue']) {
    let p = xb.runners[team] ? engine.players.find((q) => q.id === xb.runners[team]) : null;
    if (p && (busy(p) || Math.hypot(p.pos.x - tx, p.pos.z - tz) > M.XBALL_CHASE_R * 1.5)) {
      p.scripted = false;
      p.mayhemRun = null;
      xb.runners[team] = null;
      p = null;
    }
    if (!p) {
      if (b.pos.y > 4) continue; // (still falling from the roof: nobody runs under it yet)
      let best = M.XBALL_CHASE_R;
      for (const q of engine.players) {
        if (q.team !== team || q.scripted || busy(q)) continue;
        const d = Math.hypot(q.pos.x - tx, q.pos.z - tz);
        if (d < best) {
          best = d;
          p = q;
        }
      }
      if (!p) continue;
      xb.runners[team] = p.id;
      p.scripted = true;
      p.mayhemRun = xb.id;
    }
    movePlayerToward(p, tx, tz, dt, { sprint: true, arrivalRadius: 0.2 });
  }
}

/** The two balls knock into each other (both free). */
function collideBalls(a, b) {
  if (a.ownerId || b.ownerId) return;
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  const dz = b.pos.z - a.pos.z;
  const d = Math.hypot(dx, dy, dz);
  const min = (a.radius || BALL_RADIUS) + (b.radius || BALL_RADIUS);
  if (d >= min || d < 1e-4) return;
  const nx = dx / d;
  const ny = dy / d;
  const nz = dz / d;
  const push = (min - d) / 2;
  a.pos.x -= nx * push;
  a.pos.y = Math.max(BALL_RADIUS, a.pos.y - ny * push);
  a.pos.z -= nz * push;
  b.pos.x += nx * push;
  b.pos.y = Math.max(BALL_RADIUS, b.pos.y + ny * push);
  b.pos.z += nz * push;
  const rel = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * ny + (b.vel.z - a.vel.z) * nz;
  if (rel >= 0) return;
  const j = -rel * 0.9; // (equal masses, a little lost)
  a.vel.x -= nx * j;
  a.vel.y -= ny * j;
  a.vel.z -= nz * j;
  b.vel.x += nx * j;
  b.vel.y += ny * j;
  b.vel.z += nz * j;
}

/** Every tick: the second ball's flight, its strikes, the clock. Returns the side it scored for, else null. */
function stepExtraBall(engine, dt) {
  const m = engine.mayhem;
  const xb = m.extraBall;
  if (!xb) return null;
  xb.left -= dt;
  xb.lastT += dt;
  if (xb.glassCd > 0) xb.glassCd = Math.max(0, xb.glassCd - dt);
  if (xb.wallCd > 0) xb.wallCd = Math.max(0, xb.wallCd - dt);
  if (xb.rubbleCd > 0) xb.rubbleCd = Math.max(0, xb.rubbleCd - dt);
  if (xb.touchCd > 0) xb.touchCd = Math.max(0, xb.touchCd - dt);
  if (xb.left <= 0) {
    endExtraBall(engine, 'time');
    return null;
  }
  const b = xb.ball;
  const phys = stepBallPhysics(b, dt, { checkRules: true, cage: xb.cage, gravityScale: mayhemGravityScale(engine) });
  // (the glass, the walls and the posts; a near miss of it is no news: the match ball's modules read engine.ball)
  for (const evt of phys.events) {
    if (evt.type === 'post') emit(engine, { ...evt, extra: true });
    else if (evt.type.startsWith('mayhem_')) emit(engine, evt);
  }
  if (phys.goalScored) {
    promoteExtraBall(engine, xb);
    return phys.goalScored;
  }
  collideBalls(engine.ball, b);

  // a man who reaches it strikes it (the keepers with their reach, a diving one farther)
  if (xb.touchCd <= 0) {
    let best = null;
    let bestD = Infinity;
    for (const p of engine.players) {
      if (p.sentOff || p.offPitch || p.stunTimer > 0) continue;
      if (p.id === xb.lastId && xb.lastT < M.XBALL_SAME_CD) continue;
      const diving = p.isGK && (p.diveTimer > 0 || p.gkPose === 'down');
      const reach = p.isGK ? M.XBALL_GK_REACH + (diving ? M.XBALL_GK_DIVE : 0) : M.XBALL_TOUCH;
      if (b.pos.y > (p.isGK ? M.XBALL_GK_H : M.XBALL_TOUCH_H)) continue;
      const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      if (d < reach && d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) strikeExtraBall(engine, xb, best);
  }
  chaseExtraBall(engine, xb, dt);
  return null;
}

/**
 * The keepers' AI (MatchEngine, updateGoalkeeperAI): with the second ball in play a keeper minds whichever
 * ball is the nearer threat to his goal (how far it is, less how fast it comes); a little stickiness so he
 * does not flick between the two.
 */
export function mayhemKeeperCtx(engine, gk, ctx) {
  const xb = engine.mayhem?.extraBall;
  if (!xb || gk.hasBall) return ctx;
  const own = ownGoalX(gk.team);
  const toward = Math.sign(own) || 1;
  const threat = (b, mine) => {
    const d = Math.hypot(b.pos.x - own, b.pos.z);
    const come = clamp(b.vel.x * toward, 0, 32) * 0.45;
    return d - come + (mine ? 12 : 0);
  };
  const owner = ctx.owner;
  const main = threat(engine.ball, owner && owner.team === gk.team);
  const second = threat(xb.ball, false) - (gk.mhThreat === xb.id ? 1.5 : 0);
  if (second < main) {
    gk.mhThreat = xb.id;
    return { ...ctx, ball: xb.ball, owner: null };
  }
  gk.mhThreat = null;
  return ctx;
}

// ----------------------------------------------------------------------------------------------------
// GRUZ: bricks knocked out of a wall lie in heaps in front of that goal
// ----------------------------------------------------------------------------------------------------
/**
 * `count` bricks came out of `team`'s wall round z: a heap (one for every RUBBLE_PER_HEAP of them, up to three)
 * lands in the box in front of that goal. events: the physics step's list (the cage), else it is emitted.
 */
function dropRubble(engine, team, z, count, events = null) {
  const m = engine.mayhem;
  const side = Math.sign(ownGoalX(team)) || 1;
  const heaps = clamp(Math.ceil(count / M.RUBBLE_PER_HEAP), 1, 3);
  for (let k = 0; k < heaps; k++) {
    let x = 0;
    let hz = 0;
    let ok = false;
    for (let tries = 0; tries < 6 && !ok; tries++) {
      x = side * (PITCH.HALF_LENGTH - rand(M.RUBBLE_NEAR, M.RUBBLE_FAR));
      hz = clamp(z + rand(-3.4, 3.4), -PITCH.PENALTY_HALF_WIDTH + 1, PITCH.PENALTY_HALF_WIDTH - 1);
      ok = !m.rubble.some((h) => Math.hypot(h.x - x, h.z - hz) < M.RUBBLE_R * 1.7);
    }
    if (!ok) continue;
    // a goal has RUBBLE_MAX heaps at most: the oldest makes room
    const mine = m.rubble.filter((h) => h.team === team);
    if (mine.length >= M.RUBBLE_MAX) m.rubble.splice(m.rubble.indexOf(mine[0]), 1);
    const heap = { id: ++m.seq, team, x, z: hz, r: M.RUBBLE_R * rand(0.85, 1.15), left: M.RUBBLE_SEC, age: 0, n: clamp(Math.ceil(count / heaps), 1, 4) };
    m.rubble.push(heap);
    const evt = { type: 'mayhem_rubble', id: heap.id, team, pos: { x, y: 0, z: hz }, from: { x: side * PITCH.HALF_LENGTH, y: 1.3, z: clamp(z, -G, G) } };
    if (events) events.push(evt);
    else emit(engine, evt);
  }
}

// ----------------------------------------------------------------------------------------------------
// ZAMIANA MURÓW (the 'swap' crate): the two walls change goals
// ----------------------------------------------------------------------------------------------------
function sameWalls(m) {
  for (let i = 0; i < WALL_BRICKS.length; i++) if (m.walls.red[i] !== m.walls.blue[i]) return false;
  return true;
}

function swapWalls(engine, team) {
  const m = engine.mayhem;
  const red = m.walls.red;
  const blue = m.walls.blue;
  // (what each goal gets and loses, for the picture: bricks pop in / fly off)
  const diff = (now, was) => {
    const got = [];
    const lost = [];
    for (let i = 0; i < WALL_BRICKS.length; i++) {
      if (now[i] && !was[i]) got.push(i);
      else if (!now[i] && was[i]) lost.push(i);
    }
    return { got, lost };
  };
  const dRed = diff(blue, red);
  const dBlue = diff(red, blue);
  m.walls.red = blue;
  m.walls.blue = red;
  m.wallSeq.red += 1;
  m.wallSeq.blue += 1;
  engine._requestShake?.(0.6);
  emit(engine, {
    type: 'mayhem_swap',
    team,
    got: { red: dRed.got, blue: dBlue.got },
    lost: { red: dRed.lost, blue: dBlue.lost },
    left: { red: standing(m.walls.red), blue: standing(m.walls.blue) },
  });
}

// ----------------------------------------------------------------------------------------------------
// KAUCZUK (the 'rubber' crate): both balls are bouncy balls
// ----------------------------------------------------------------------------------------------------
function endRubber(engine, say = false) {
  const m = engine.mayhem;
  if (!m) return;
  const was = m.rubber > 0;
  m.rubber = 0;
  engine.ball.bouncy = 0;
  if (m.extraBall) m.extraBall.ball.bouncy = 0;
  if (say && was) emit(engine, { type: 'mayhem_rubber_end' });
}

function stepRubber(engine, dt) {
  const m = engine.mayhem;
  if (!(m.rubber > 0)) return;
  m.rubber -= dt;
  if (m.rubber <= 0) {
    m.rubber = 1e-6; // (endRubber says it is over only if it was on)
    endRubber(engine, true);
    return;
  }
  for (const b of [engine.ball, m.extraBall?.ball]) {
    if (!b) continue;
    b.bouncy = M.RUBBER_GROUND;
    if (b.ownerId || b.superShot) continue;
    // (the glass gives it pace: never past RUBBER_MAX_SPEED)
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    if (sp > M.RUBBER_MAX_SPEED) {
      const k = M.RUBBER_MAX_SPEED / sp;
      b.vel.x *= k;
      b.vel.y *= k;
      b.vel.z *= k;
    }
  }
}

// ----------------------------------------------------------------------------------------------------
// KSIĘŻYCOWA KLATKA (the 'moon' crate): low gravity in the cage
// ----------------------------------------------------------------------------------------------------
/** The ball's gravity multiplier this tick (physics.js stepBallPhysics): MOON_GRAVITY while the moon crate is on, else 1. */
export function mayhemGravityScale(engine) {
  const m = engine?.mayhem;
  return m && m.moonTimer > 0 ? M.MOON_GRAVITY : 1;
}

function endMoon(engine, say = false) {
  const m = engine.mayhem;
  if (!m) return;
  const was = m.moonTimer > 0;
  m.moonTimer = 0;
  if (say && was) emit(engine, { type: 'mayhem_moon_end', pos: { x: engine.ball.pos.x, y: 0, z: engine.ball.pos.z } });
}

function stepMoon(engine, dt) {
  const m = engine.mayhem;
  if (!(m.moonTimer > 0)) return;
  m.moonTimer -= dt;
  if (m.moonTimer <= 0) {
    m.moonTimer = 1e-6; // (endMoon says it is over only if it was on)
    endMoon(engine, true);
    return;
  }
  // the lid: a floating ball does not leave the cage (and the camera)
  for (const b of [engine.ball, m.extraBall?.ball]) {
    if (!b || b.ownerId) continue;
    if (b.pos.y > M.MOON_CEIL && b.vel.y > 0) {
      b.pos.y = M.MOON_CEIL;
      b.vel.y = -b.vel.y * M.MOON_CEIL_BOUNCE;
    }
  }
}

// ----------------------------------------------------------------------------------------------------
// TYKAJĄCA PIŁKA (the 'ticking' crate): the match ball goes off
// ----------------------------------------------------------------------------------------------------
function endTicking(engine) {
  const m = engine.mayhem;
  const tk = m?.ticking;
  if (!tk) return;
  m.ticking = null;
  emit(engine, { type: 'mayhem_ticking_end', id: tk.id });
}

function stepTicking(engine, dt) {
  const m = engine.mayhem;
  const tk = m.ticking;
  if (!tk) return;
  tk.t -= dt;
  if (tk.t <= 0) {
    m.ticking = null;
    if (engine.phase === 'playing') blowBall(engine, tk);
    else emit(engine, { type: 'mayhem_ticking_end', id: tk.id });
    return;
  }
  // the computer's man on the ball gets rid of it in time: at the wall if he is near, else up the pitch
  if (tk.dumpCd > 0) tk.dumpCd = Math.max(0, tk.dumpCd - dt);
  if (tk.t > M.TICK_AI_DUMP_SEC || tk.dumpCd > 0) return;
  const ball = engine.ball;
  const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
  if (!owner || engine.isControlledId(owner.id) || owner.mayhemGiant || owner.kickWind || owner.stunTimer > 0 || owner.scripted) return;
  tk.dumpCd = 0.5;
  const gx = oppGoalX(owner.team);
  if (Math.hypot(gx - owner.pos.x, owner.pos.z) < M.AI_RANGE) {
    engine._executeShot(owner, aiWallTarget(m, other(owner.team)), 0.8, { accuracy: engine.difficulty?.aiShotAccuracy ?? 0.7, ai: true });
  } else {
    engine._executeClearance(owner, attackDir(owner.team), clamp(-owner.pos.z * 0.04, -0.5, 0.5) + rand(-0.3, 0.3), { feet: true });
  }
}

/** It goes off: who has it and everybody near is blown off his feet, a wall near it loses bricks, the ball flies away. */
function blowBall(engine, tk) {
  const m = engine.mayhem;
  const ball = engine.ball;
  const x = clamp(ball.pos.x, -PITCH.HALF_LENGTH + 1, PITCH.HALF_LENGTH - 1);
  const z = clamp(ball.pos.z, -PITCH.HALF_WIDTH + 1, PITCH.HALF_WIDTH - 1);
  const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
  const hit = [];
  for (const p of engine.players) {
    const d = Math.hypot(p.pos.x - x, p.pos.z - z);
    if (p !== owner && d > M.TICK_BLAST_R) continue;
    if (p.mayhemGiant) continue; // (OLBRZYM only loses the ball)
    floorPlayer(engine, p, x, z, M.TICK_STUN, M.TICK_FLING * (p === owner ? 1 : Math.max(0.35, 1 - d / M.TICK_BLAST_R)));
    hit.push(p.id);
    emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause: 'blast' });
  }
  // a goal mouth near it: the shield goes, else bricks out of that wall
  for (const t of ['red', 'blue']) {
    const gx = ownGoalX(t);
    if (Math.hypot(gx - x, Math.max(0, Math.abs(z) - G)) > M.TICK_WALL_R) continue;
    const side = Math.sign(gx) || 1;
    const wz = clamp(z, -G + 0.5, G - 0.5);
    if (m.shield[t] > 0) {
      m.shield[t] = 0;
      emit(engine, { type: 'mayhem_shield', team: t, side, pos: { x: gx, y: 1.2, z: wz }, speed: 30, super: true, broken: true, by: null, blast: true });
      continue;
    }
    const bricks = knockBricks(m, t, wz, rand(0.4, 1.7), M.TICK_BRICKS, 0.7);
    if (!bricks.length) continue;
    emit(engine, { type: 'mayhem_wall', team: t, side, bricks, pos: { x: gx, y: 1.2, z: wz }, speed: 26, super: false, by: null, blast: true, left: standing(m.walls[t]) });
    dropRubble(engine, t, wz, bricks.length);
  }
  // the ball: up and away to a random place on the pitch
  let tx = 0;
  let tz = 0;
  for (let i = 0; i < 12; i++) {
    tx = rand(-PITCH.HALF_LENGTH + 7, PITCH.HALF_LENGTH - 7);
    tz = rand(-PITCH.HALF_WIDTH + 4, PITCH.HALF_WIDTH - 4);
    if (Math.hypot(tx - x, tz - z) >= M.TICK_MIN_DIST) break;
  }
  const T = M.TICK_FLIGHT_SEC;
  endSuperBall(engine);
  if (owner) {
    owner.hasBall = false;
    owner.passTurn = null;
  }
  ball.ownerId = null;
  ball.passTargetId = null;
  ball.shotInFlight = false;
  ball.pos.y = Math.max(ball.pos.y, BALL_RADIUS);
  ball.vel.x = (tx - ball.pos.x) / T;
  ball.vel.z = (tz - ball.pos.z) / T;
  ball.vel.y = -0.5 * GRAVITY * T;
  ball.curve = 0;
  ball.topSpin = 0;
  ball.pickupCooldown = 0.4;
  ball.pickupIgnoreId = null;
  engine._requestShake?.(1);
  emit(engine, { type: 'mayhem_blast', id: tk.id, pos: { x, y: 0, z }, to: { x: tx, z: tz }, ownerId: owner?.id ?? null, team: owner?.team ?? null, hit });
}

// ----------------------------------------------------------------------------------------------------
// KLON (the 'clone' crate): a fifth man for the side that took it (one of the two who sit out)
// ----------------------------------------------------------------------------------------------------
function benchMan(engine, team) {
  return engine.sentOff.find((q) => q.team === team && q.benched && !q.isGK) || null;
}

function startClone(engine, picker) {
  const m = engine.mayhem;
  const team = picker.team;
  if (m.clone && m.clone.team === team) {
    m.clone.t = M.CLONE_SEC; // (taken again: his clock is wound back up)
    return;
  }
  endClone(engine);
  const p = benchMan(engine, team);
  if (!p) return;
  engine.sentOff.splice(engine.sentOff.indexOf(p), 1);
  engine.players.push(p);
  p.sentOff = false;
  p.benched = false;
  p.offPitch = false;
  p.walkOff = null;
  p.mayhemClone = true;
  p.mayhemSpeed = 1;
  p.scripted = false;
  p.mayhemRun = null;
  // beside the man who took the crate, on the side of the middle of the pitch
  const sz = picker.pos.z > 0 ? -1 : 1;
  p.pos.x = clamp(picker.pos.x, -PITCH.HALF_LENGTH + 2, PITCH.HALF_LENGTH - 2);
  p.pos.y = 0;
  p.pos.z = clamp(picker.pos.z + sz * 2.4, -PITCH.HALF_WIDTH + 2, PITCH.HALF_WIDTH - 2);
  p.vel.x = 0;
  p.vel.z = 0;
  p.speed = 0;
  p.yaw = picker.yaw;
  p.animState = 'idle';
  p.hasBall = false;
  p.stamina = 1;
  p.sprintExhausted = false;
  p.stunTimer = 0;
  p.slipT = 0;
  p.tackleTimer = 0;
  p.tackleCooldown = 0;
  p.kickTimer = 0;
  m.clone = { id: p.id, team, t: M.CLONE_SEC };
  emit(engine, { type: 'mayhem_clone', playerId: p.id, team, pos: { ...p.pos } });
}

/** He is gone: back on the bench (the ball stays where it was, the human gets his nearest man). */
function endClone(engine) {
  const m = engine.mayhem;
  const c = m?.clone;
  if (!c) return;
  m.clone = null;
  const p = engine.players.find((q) => q.id === c.id);
  if (!p) return;
  const pos = { x: p.pos.x, y: 0, z: p.pos.z };
  if (m.magnet?.id === p.id) endMagnet(engine);
  const ball = engine.ball;
  if (ball.ownerId === p.id) dropBall(engine, p);
  if (ball.passTargetId === p.id) ball.passTargetId = null;
  if (ball.reservedFor === p.id) {
    ball.reservedFor = null;
    ball.reservedTimer = 0;
  }
  engine.players.splice(engine.players.indexOf(p), 1);
  engine.sentOff.push(p);
  p.sentOff = true;
  p.benched = true;
  p.offPitch = true;
  p.mayhemClone = false;
  p.hasBall = false;
  p.isControlled = false;
  p.scripted = false;
  p.mayhemRun = null;
  p.kickWind = null;
  p.kickTimer = 0;
  p.kickKind = null;
  p.passTurn = null;
  p.aerial = null;
  p.oneTwo = null;
  p.stunTimer = 0;
  p.tackleTimer = 0;
  p.pos.x = 0;
  p.pos.z = -PITCH.HALF_WIDTH - 8;
  p.vel.x = 0;
  p.vel.z = 0;
  p.speed = 0;
  if (engine.switchHintIds?.[c.team] === p.id) engine.switchHintIds[c.team] = null;
  // the human had him: the nearest man is his now
  if (engine.isHumanTeam(c.team) && engine.controlledIds?.[c.team] === p.id) {
    engine.controlledIds[c.team] = null;
    engine._switchToNearest(c.team);
  }
  emit(engine, { type: 'mayhem_clone_end', playerId: c.id, team: c.team, pos });
}

function stepClone(engine, dt) {
  const m = engine.mayhem;
  const c = m.clone;
  if (!c) return;
  c.t -= dt;
  if (c.t <= 0 || !engine.players.some((q) => q.id === c.id)) endClone(engine);
}

// ----------------------------------------------------------------------------------------------------
// Every tick of open play
// ----------------------------------------------------------------------------------------------------
export function stepMayhem(engine, dt) {
  const m = engine.mayhem;
  if (!m) return null;
  const ball = engine.ball;
  if (m.glassCd > 0) m.glassCd = Math.max(0, m.glassCd - dt);
  if (m.wallCd > 0) m.wallCd = Math.max(0, m.wallCd - dt);
  if (m.rubbleCd > 0) m.rubbleCd = Math.max(0, m.rubbleCd - dt);

  // the meters fill by themselves
  for (const t of ['red', 'blue']) {
    const was = m.meter[t];
    m.meter[t] = Math.min(1, was + M.METER_PER_SEC * dt);
    if (was < 1 && m.meter[t] >= 1) emit(engine, { type: 'mayhem_ready', team: t });
    if (m.turbo[t] > 0) m.turbo[t] = Math.max(0, m.turbo[t] - dt);
    if (m.aiShotCd[t] > 0) m.aiShotCd[t] = Math.max(0, m.aiShotCd[t] - dt);
    m.aiShotAge[t] += dt;
    if (m.frost[t] > 0) m.frost[t] = Math.max(0, m.frost[t] - dt);
    if (m.shield[t] > 0) m.shield[t] = Math.max(0, m.shield[t] - dt);
  }

  // scorched patches burn out
  for (const z of m.zones) {
    z.left -= dt;
    z.age += dt;
  }
  if (m.zones.length && m.zones[0].left <= 0) m.zones = m.zones.filter((z) => z.left > 0);

  // GRUZ: the heaps are cleared away after RUBBLE_SEC
  if (m.rubble.length) {
    let gone = false;
    for (const h of m.rubble) {
      h.left -= dt;
      h.age += dt;
      if (h.left <= 0) gone = true;
    }
    if (gone) m.rubble = m.rubble.filter((h) => h.left > 0);
  }

  // players: inside the glass, slower on scorched ground, faster on turbo, out of the dragon's way
  const maxX = PITCH.HALF_LENGTH - M.PLAYER_MARGIN;
  const maxZ = PITCH.HALF_WIDTH - M.PLAYER_MARGIN;
  const dr = m.dragon;
  const solid = dr && (dr.phase === 'sit' || dr.phase === 'fire');
  for (const p of engine.players) {
    // a rival the giant threw off slams into the glass (not in a goal mouth: no glass there)
    if (p.mhFlungT > 0) {
      p.mhFlungT = Math.max(0, p.mhFlungT - dt);
      const hitX = Math.abs(p.pos.x) > maxX && Math.abs(p.pos.z) > G + 0.3 && p.vel.x * Math.sign(p.pos.x) > M.GIANT_GLASS_SPEED;
      const hitZ = Math.abs(p.pos.z) > maxZ && p.vel.z * Math.sign(p.pos.z) > M.GIANT_GLASS_SPEED;
      if (hitX || hitZ) {
        const nx = hitX ? -Math.sign(p.pos.x) : 0;
        const nz = hitX ? 0 : -Math.sign(p.pos.z);
        const speed = Math.hypot(p.vel.x, p.vel.z);
        p.mhFlungT = 0;
        p.vel.x = hitX ? -p.vel.x * 0.3 : p.vel.x;
        p.vel.z = hitZ ? -p.vel.z * 0.3 : p.vel.z;
        const gx = hitX ? Math.sign(p.pos.x) * PITCH.HALF_LENGTH : clamp(p.pos.x, -PITCH.HALF_LENGTH, PITCH.HALF_LENGTH);
        const gz = hitZ ? Math.sign(p.pos.z) * PITCH.HALF_WIDTH : clamp(p.pos.z, -PITCH.HALF_WIDTH, PITCH.HALF_WIDTH);
        engine._requestShake?.(0.5);
        emit(engine, { type: 'mayhem_giant_glass', playerId: p.id, team: p.team, by: p.mhFlungBy ?? null, pos: { x: gx, y: 1.3, z: gz }, n: { x: nx, z: nz }, speed });
      }
    }
    if (p.pos.x > maxX) p.pos.x = maxX;
    else if (p.pos.x < -maxX) p.pos.x = -maxX;
    if (p.pos.z > maxZ) p.pos.z = maxZ;
    else if (p.pos.z < -maxZ) p.pos.z = -maxZ;
    let mult = m.turbo[p.team] > 0 ? M.TURBO_MULT : 1;
    mult *= mysterySpeed(m, p); // ŚLIMAK / MIKRUS
    if (m.quake?.phase === 'shake' && !p.mayhemGiant) mult *= M.QUAKE_SLOW; // (they stagger)
    for (const z of m.zones) {
      if (Math.hypot(p.pos.x - z.x, p.pos.z - z.z) <= z.r) {
        mult *= M.SCORCH_PLAYER_MULT;
        break;
      }
    }
    // GRUZ: wading through a heap of bricks (not the keepers in their own box, not the giant)
    if (m.rubble.length && !p.isGK && !p.mayhemGiant) {
      for (const h of m.rubble) {
        if (h.age >= M.RUBBLE_LAND_SEC && Math.hypot(p.pos.x - h.x, p.pos.z - h.z) <= h.r) {
          mult *= M.RUBBLE_PLAYER_MULT;
          break;
        }
      }
    }
    p.mayhemSpeed = mult;
    if (solid) {
      const dx = p.pos.x - dr.x;
      const dz = p.pos.z - dr.z;
      const d = Math.hypot(dx, dz);
      const rr = M.DRAGON_BODY_R + PLAYER_RADIUS;
      if (d < rr && d > 1e-3) {
        p.pos.x = dr.x + (dx / d) * rr;
        p.pos.z = dr.z + (dz / d) * rr;
      }
    }
  }

  // the super shot in flight: everybody in its way goes down
  const sb = m.superBall;
  if (sb) {
    sb.left -= dt;
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    if (sb.left <= 0 || speed < 16 || sb.bounces >= 2 || ball.ownerId) {
      endSuperBall(engine);
    } else if (ball.pos.y < 2.7) {
      for (const p of engine.players) {
        if (sb.hit.has(p.id)) continue;
        if (Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z) > M.SUPER_KNOCK_R) continue;
        sb.hit.add(p.id);
        knockPlayer(engine, p, ball.pos.x - ball.vel.x * 0.05, ball.pos.z - ball.vel.z * 0.05, M.SUPER_KNOCK_STUN, 'super');
      }
    }
  }

  // crates
  m.crateT -= dt;
  if (m.crateT <= 0) {
    m.crateT = rand(M.CRATE_GAP_MIN, M.CRATE_GAP_MAX);
    if (m.crates.filter((c) => c.kind !== 'mushroom' && c.kind !== 'mystery').length < M.CRATE_MAX) spawnCrate(engine);
  }
  // SKRZYNKA „?”: often, one at a time, besides the others
  if (!m.crates.some((c) => c.kind === 'mystery')) {
    m.myst.t -= dt;
    if (m.myst.t <= 0 && engine.phase === 'playing') m.myst.t = spawnCrate(engine, 'mystery') ? rand(MYSTERY.GAP_MIN, MYSTERY.GAP_MAX) : 2;
  }
  // DWIE PIŁKI: none has fallen by now, so one falls anyway (not while a second ball is in play; retried if no spot)
  if (m.multiballT != null) {
    m.multiballT -= dt;
    if (m.multiballT <= 0 && engine.phase === 'playing') {
      if (m.extraBall || !spawnCrate(engine, 'multiball', M.MULTIBALL_SURE_LIFE)) m.multiballT = 2;
    }
  }
  // GRZYBEK: once a match (not while a giant is about or SMOCZYCA is down)
  if (m.mushroomT != null) {
    m.mushroomT -= dt;
    if (m.mushroomT <= 0 && engine.phase === 'playing') {
      if (m.dragon || m.giant || m.tornado) m.mushroomT = 2;
      else {
        m.mushroomT = null;
        spawnMushroom(engine);
      }
    }
  }
  for (let i = m.crates.length - 1; i >= 0; i--) {
    const c = m.crates[i];
    c.age += dt;
    if (c.age < M.CRATE_FALL_SEC) continue;
    const shroom = c.kind === 'mushroom';
    let taker = null;
    let best = M.CRATE_REACH * (shroom ? 1.2 : 1);
    for (const p of engine.players) {
      if (p.stunTimer > 0 || (shroom && (p.isGK || p.mayhemGiant || p.mayhemClone))) continue;
      const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
      if (d < best) {
        best = d;
        taker = p;
      }
    }
    if (taker) {
      m.crates.splice(i, 1);
      releaseRunners(engine, c);
      applyCrate(engine, c, taker);
    } else if (c.age > M.CRATE_FALL_SEC + (c.life ?? M.CRATE_LIFE_SEC)) {
      m.crates.splice(i, 1);
      releaseRunners(engine, c);
      emit(engine, { type: 'mayhem_crate_gone', id: c.id, pos: { x: c.x, y: 0, z: c.z } });
    } else {
      runForCrate(engine, c, dt);
    }
  }

  stepGiant(engine, dt);
  stepMagnet(engine, dt);
  stepDragon(engine, dt);
  stepBolt(engine, dt);
  stepQuake(engine, dt);
  stepTornado(engine, dt);
  stepRubber(engine, dt);
  stepMoon(engine, dt);
  stepTicking(engine, dt);
  stepClone(engine, dt);
  stepMystery(engine, dt, MYSTERY_API);

  // FINAŁ: the last half minute of normal time
  if (!m.finale && !engine.inExtraTime && engine.half >= 2 && engine.phase === 'playing' && engine.clockSec >= engine.halfDurationSec * 2 - M.FINALE_SEC) {
    m.finale = true;
    m.crumbleT = 0.6;
    engine._requestShake?.(0.5);
    emit(engine, { type: 'mayhem_finale', sec: M.FINALE_SEC });
  }
  // the last half minute and extra time: the walls crumble by themselves until somebody scores
  if (engine.inExtraTime || m.finale) {
    m.crumbleT -= dt;
    if (m.crumbleT <= 0) {
      m.crumbleT = engine.inExtraTime ? M.CRUMBLE_SEC : M.FINALE_CRUMBLE_SEC;
      for (const t of ['red', 'blue']) {
        const bricks = knockBricks(m, t, (Math.random() * 2 - 1) * G, rand(0, PITCH.GOAL_HEIGHT), 1, 1.5);
        if (bricks.length) {
          const b = WALL_BRICKS[bricks[0]];
          emit(engine, {
            type: 'mayhem_wall',
            team: t,
            side: Math.sign(ownGoalX(t)) || 1,
            bricks,
            pos: { x: ownGoalX(t), y: b.cy, z: b.cz },
            speed: 6,
            super: false,
            by: null,
            crumble: true,
            left: standing(m.walls[t]),
          });
          if (Math.random() < M.RUBBLE_CRUMBLE_P) dropRubble(engine, t, b.cz, 1);
        }
      }
    }
  }

  // the computer on the ball: it shoots at the wall from range (ai.js only shoots at a keeper's goal)
  m.aiT -= dt;
  if (m.aiT <= 0) {
    m.aiT = M.AI_THINK_SEC * (0.8 + Math.random() * 0.4);
    const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
    if (owner && !engine.isControlledId(owner.id) && !engine.isHumanTeam(owner.team) && !owner.kickWind && !(owner.stunTimer > 0) && !owner.scripted) {
      const gx = oppGoalX(owner.team);
      const dist = Math.hypot(gx - owner.pos.x, owner.pos.z);
      const ahead = (gx - owner.pos.x) * attackDir(owner.team);
      const ready = m.meter[owner.team] >= 1;
      const close = Math.abs(gx - owner.pos.x) < M.AI_CLOSE_DIST;
      const want = ready || close ? 0.9 : M.AI_SHOOT_P * (1 - dist / (M.AI_RANGE * 1.5)) * ((engine.difficulty?.aiShotAccuracy ?? 0.7) / 0.7);
      if (ahead > 0.5 && dist < M.AI_RANGE && Math.random() < want) {
        const power = clamp(0.62 + dist * 0.012 + Math.random() * 0.15, 0.6, 0.95);
        engine._aiActions.shoot(owner, 0, power, { accuracy: engine.difficulty?.aiShotAccuracy ?? 0.7, ai: true }); // (aimed by mayhemAiShot)
      }
    }
  }

  // DWIE PIŁKI: the second ball (a goal with it: the engine celebrates it, MatchEngine.update)
  return stepExtraBall(engine, dt);
}

/** getState(): what the scene and the HUD draw (the arrays are the live ones: offline only, read at once). */
export function mayhemSnapshot(engine) {
  const m = engine.mayhem;
  if (!m) return null;
  return {
    walls: m.walls,
    wallSeq: m.wallSeq,
    left: { red: standing(m.walls.red), blue: standing(m.walls.blue) },
    total: WALL_BRICKS.length,
    meter: m.meter,
    turbo: m.turbo,
    frost: m.frost,
    shield: m.shield, // TARCZA: seconds left a side
    magnet: m.magnet ? { id: m.magnet.id, team: m.magnet.team, t: m.magnet.t, dur: M.MAGNET_SEC } : null, // MAGNES
    quake: m.quake ? { phase: m.quake.phase, t: m.quake.t } : null, // TRZĘSIENIE ZIEMI
    tornado: m.tornado ? { id: m.tornado.id, phase: m.tornado.phase, t: m.tornado.t, x: m.tornado.x, z: m.tornado.z, hold: m.tornado.hold } : null, // TRĄBA
    finale: m.finale,
    superBall: m.superBall ? m.superBall.team : null,
    crates: m.crates,
    zones: m.zones,
    dragon: m.dragon,
    giant: m.giant ? { id: m.giant.id, team: m.giant.team, t: m.giant.t, dur: M.GIANT_SEC } : null, // OLBRZYM
    rubber: m.rubber > 0 ? { t: m.rubber, dur: M.RUBBER_SEC } : null, // KAUCZUK
    moon: m.moonTimer > 0 ? { t: m.moonTimer, dur: M.MOON_SEC, g: M.MOON_GRAVITY } : null, // KSIĘŻYCOWA KLATKA (moonTimer)
    ticking: m.ticking ? { id: m.ticking.id, team: m.ticking.team, t: m.ticking.t, dur: M.TICK_SEC } : null, // TYKAJĄCA PIŁKA
    clone: m.clone ? { id: m.clone.id, team: m.clone.team, t: m.clone.t, dur: M.CLONE_SEC } : null, // KLON
    rubble: m.rubble, // GRUZ (live, like the zones)
    mystery: mysterySnapshot(m), // SKRZYNKA „?”
    // DWIE PIŁKI: the second ball (live objects, like the rest)
    extraBall: m.extraBall ? { id: m.extraBall.id, pos: m.extraBall.ball.pos, vel: m.extraBall.ball.vel, left: m.extraBall.left, total: M.MULTIBALL_SEC, team: m.extraBall.team } : null,
  };
}
