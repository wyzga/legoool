// RYTM MECZU: a move has a shape instead of being a pinball. A side that wins the ball either breaks at once
// (the other one is open) or settles: it keeps the ball, looks for the free man, changes sides, and waits for a
// gap; when there is one it bursts: a run behind the line, the ball into it, everybody at full pace.
//
// Two halves, both read by ai.js updateOutfieldAI when ctx.rhythm is there:
//   - the plan of the side on the ball (stepRhythm): 'settle' | 'burst' | 'counter'. The computer's carrier
//     (rhythmCarrier) plays by it; for a human's side it only tells his mates when to run;
//   - the men without the ball (rhythmSupport), the human's mates as well: one shows himself for the ball in
//     an open lane, one goes behind the line, one keeps the far side wide, one stays home. Each looks for the
//     freest spot near his place in the shape and holds it for a moment, so there is somebody to pass to.
//
// The carrier never stands over the ball with his back turned (players could not win it off him): under
// pressure he plays it, or carries it away from the man.
//
// OFFLINE ONLY for now: MatchEngine.rhythm (main.js sets it; the online server never does). Not in Rozwałka,
// blind and AMP futbol, training or the comebacks. Tested by scripts/test_rhythm.mjs, balance: sim_rhythm.mjs.
import { PITCH } from './constants.js';
import { attackDir as teamAttackDir } from './sides.js';

export const RHYTHM = Object.freeze({
  // the plan
  COUNTER_MAX_BEHIND: 2, // this many rivals or fewer between the ball and their goal at the win: a counter
  COUNTER_SEC: 3.4,
  SETTLE_MIN: { easy: 1.1, normal: 0.8, hard: 0.6 }, // s of settled play before a burst may start...
  SETTLE_MAX: { easy: [2.6, 5], normal: [1.8, 3.6], hard: [1.1, 2.7] }, // ...and where it starts anyway (picked per move)
  BURST_SEC: 3.8,
  CHECK_SEC: 0.18, // the gap is looked for this often
  GAP_SCORE: 0.62, // how good a gap has to be at first (it drops to GAP_LOW by SETTLE_MAX)
  GAP_LOW: 0.4,
  GAP_NEAR: 0.16,
  // the carrier
  HOLD_SEC: [0.35, 0.95], // he takes the ball for a walk at least this long unless somebody comes
  PRESS_DIST: { easy: 4.7, normal: 5.5, hard: 6.2 }, // a rival this near (or closing fast): play it
  PASS_P: 0.5, // chance per decision of a pass that is better than keeping it
  PASS_P_PRESSED: 0.86,
  KEEP: 0.52, // what keeping the ball is worth against a pass (passValue)
  BACK_AGAIN: 0.22, // passing it straight back to where it came from is worth this much less
  WALK: 0.72, // share of his speed when nobody is near
  SETTLE_SHOT: 0.04, // a shot has to be this much better while they settle...
  BURST_SHOT: -0.1, // ...and may be this much worse once they go for it
  PASS_SPEED: 18, // u/s: a rolling pass on average
  CUT_REACH: 1.0, // u: a rival's leg...
  CUT_RUN: 4.6, // u/s: ...and how fast he gets across to the ball
  BURST_PASS: 0.42, // what a pass has to be worth once they go for it
  // the men without the ball
  THINK: [0.4, 0.75], // s between two looks for a better spot
  LANE: 2.4, // an open lane: nobody this near to it
  SPACE: 6.5, // free: nobody this near to him
  BEHIND: 6.5, // how far past the last man the run goes
  SHOW_DIST: 8.5, // the one who shows himself comes this near
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const between = ([a, b]) => a + Math.random() * (b - a);

export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 < 1e-6 ? 0 : clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

/** Distance of the nearest rival (a moment ahead) from the line a-b and from the spot b. */
function openness(rivals, ax, az, bx, bz, ahead = 0.3) {
  let lane = 9;
  let space = 12;
  for (const o of rivals) {
    if (o.isGK || o.stunTimer > 0) continue;
    const ox = o.pos.x + o.vel.x * ahead;
    const oz = o.pos.z + o.vel.z * ahead;
    space = Math.min(space, Math.hypot(ox - bx, oz - bz));
    // a man on top of the passer does not block a ball played away from him
    if ((ox - ax) * (bx - ax) + (oz - az) * (bz - az) > 0) lane = Math.min(lane, segDist(ox, oz, ax, az, bx, bz));
  }
  return { lane, space };
}

export function createRhythm() {
  return { team: null, plan: 'settle', level: 'normal', t: 0, max: 6, checkT: 0, by: null, from: null, runner: null };
}

/** The last outfield man of the side defending against `team` (x along the attack), and how many are behind the ball. */
function lastLine(players, team, dir, ballX) {
  let line = -PITCH.HALF_LENGTH;
  let behind = 0;
  for (const p of players) {
    if (p.team === team || p.isGK || p.sentOff) continue;
    line = Math.max(line, p.pos.x * dir);
    if (p.pos.x * dir > ballX * dir + 1) behind++;
  }
  return { line: Math.min(line, PITCH.HALF_LENGTH - 6), behind };
}

/** Is there a gap to go for now? 0..1 and the man to run into it (null = the carrier himself). */
export function findGap(players, owner, dir) {
  const rivals = players.filter((p) => p.team !== owner.team);
  const { line } = lastLine(players, owner.team, dir, owner.pos.x);
  let best = { score: 0, runner: null };
  // the carrier's own way ahead
  const o = openness(rivals, owner.pos.x, owner.pos.z, owner.pos.x + dir * 9, owner.pos.z * 0.7, 0.35);
  if (owner.pos.x * dir > -8) {
    const own = clamp((o.lane - 1.4) / 3, 0, 1) * 0.85;
    if (own > best.score) best = { score: own, runner: null };
  }
  // a man who can go behind their line
  for (const m of players) {
    if (m.team !== owner.team || m === owner || m.isGK || m.stunTimer > 0) continue;
    const x = m.pos.x * dir;
    const dist = Math.hypot(m.pos.x - owner.pos.x, m.pos.z - owner.pos.z);
    if (x < owner.pos.x * dir + 2 || x < line - 7 || dist < 5 || dist > 22) continue;
    const tx = clamp(Math.max(x + 5, line + 3), -99, PITCH.HALF_LENGTH - 5) * dir;
    const tz = m.pos.z * 0.85;
    const g = openness(rivals, owner.pos.x, owner.pos.z, tx, tz, 0.4);
    const score = clamp((g.lane - 0.9) / 2.2, 0, 1) * 0.6 + clamp((g.space - 1.5) / 5, 0, 1) * 0.4;
    if (score > best.score) best = { score, runner: m.id };
  }
  return best;
}

/** Once per engine step: the plan of the side on the ball. */
export function stepRhythm(engine, owner, dt) {
  const R = RHYTHM;
  const r = engine._rhythm || (engine._rhythm = createRhythm());
  if (!owner) return r;
  const dir = teamAttackDir(owner.team);
  if (owner.team !== r.team) {
    r.team = owner.team;
    r.level = engine.isHumanTeam(owner.team) || !R.SETTLE_MAX[engine.difficultyKey] ? 'normal' : engine.difficultyKey;
    r.t = 0;
    r.max = longest();
    r.by = owner.id;
    r.from = null;
    r.runner = null;
    const { behind } = lastLine(engine.players, owner.team, dir, owner.pos.x);
    r.plan = behind <= R.COUNTER_MAX_BEHIND && !owner.isGK ? 'counter' : 'settle';
  }
  if (owner.id !== r.by) {
    r.from = r.by; // who had it before him
    r.by = owner.id;
    owner.keepT = between(R.HOLD_SEC);
  }
  r.t += dt;
  if (r.plan === 'counter' && r.t > R.COUNTER_SEC) set('settle');
  else if (r.plan === 'burst' && r.t > R.BURST_SEC) set(owner.pos.x * dir > PITCH.HALF_LENGTH - 14 ? 'burst' : 'settle');
  else if (r.plan === 'settle' && r.t > R.SETTLE_MIN[r.level]) {
    r.checkT -= dt;
    if (r.checkT <= 0) {
      r.checkT = R.CHECK_SEC;
      const near = clamp((owner.pos.x * dir - 6) / 10, 0, 1) * R.GAP_NEAR; // the nearer their goal the sooner he goes for it
      const need = -near + R.GAP_SCORE + (R.GAP_LOW - R.GAP_SCORE) * clamp((r.t - R.SETTLE_MIN[r.level]) / (r.max - R.SETTLE_MIN[r.level]), 0, 1);
      const gap = findGap(engine.players, owner, dir);
      if ((gap.score >= need && owner.pos.x * dir > -14) || r.t > r.max) set('burst', gap.runner);
    }
  }
  return r;

  function set(plan, runner = null) {
    r.plan = plan;
    r.t = 0;
    r.max = longest();
    r.runner = runner;
  }
  function longest() {
    return between(R.SETTLE_MAX[r.level]);
  }
}

/**
 * Room on the way of a rolling ball: for the rival who gets nearest to cutting it out, how far short of it he
 * is when it goes by (< 0 = he has it). The ball leaves after a wind-up and rolls at about PASS_SPEED.
 */
export function cutMargin(rivals, ax, az, bx, bz) {
  const R = RHYTHM;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  let m = 9;
  for (const o of rivals) {
    if (o.isGK || o.stunTimer > 0) continue;
    for (let k = 0.15; k <= 1.001; k += 0.17) {
      const t = 0.2 + (len * k) / R.PASS_SPEED;
      const px = ax + dx * k;
      const pz = az + dz * k;
      // where he will be by himself, and what he can add to it
      const c = Math.min(t, 0.3);
      const d = Math.hypot(o.pos.x + o.vel.x * c - px, o.pos.z + o.vel.z * c - pz);
      m = Math.min(m, d - R.CUT_REACH - R.CUT_RUN * Math.max(0, t - 0.25));
    }
  }
  return m;
}

/** What a pass to `m` is worth while they keep the ball: 0 = lost, about 1 = the free man further up. */
export function passValue(owner, m, rivals, dir, from) {
  const dx = m.pos.x + m.vel.x * 0.35 - owner.pos.x;
  const dz = m.pos.z + m.vel.z * 0.35 - owner.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 3.6 || dist > 25) return 0;
  const g = openness(rivals, owner.pos.x, owner.pos.z, owner.pos.x + dx, owner.pos.z + dz, 0.15 + dist / 45);
  const cut = cutMargin(rivals, owner.pos.x, owner.pos.z, owner.pos.x + dx, owner.pos.z + dz);
  if (cut < 0 || g.space < 1.9) return 0;
  const safe = clamp(cut / 2, 0, 1) * 0.5 + clamp((g.space - 1.6) / 5, 0, 1) * 0.5;
  const facing = (Math.sin(owner.yaw) * dx + Math.cos(owner.yaw) * dz) / dist;
  let v = safe * 0.72 + clamp((dx * dir) / 14, -0.5, 1) * 0.24 + facing * 0.06;
  // the other side of the pitch, where the space is
  if (Math.abs(dz) > 11 && g.space > 4.5) v += 0.16;
  if (dist > 17) v -= (dist - 17) * 0.03;
  if (m.id === from) v -= RHYTHM.BACK_AGAIN;
  return clamp(v, 0, 1.3);
}

/** The best forward pass of a burst, or null: worth playing, and not one that will be cut out. */
export function burstPass(owner, mates, rivals) {
  const dir = teamAttackDir(owner.team);
  let best = null;
  let bv = RHYTHM.BURST_PASS;
  for (const m of mates) {
    if (m === owner || m.isGK || m.sentOff || m.stunTimer > 0) continue;
    const v = passValue(owner, m, rivals, dir, null);
    if (v <= 0) continue;
    // in front of the goal is where it should end up
    const x = m.pos.x * dir;
    const s = v + clamp((x - owner.pos.x * dir) / 12, -0.6, 1) * 0.25 + (x > PITCH.HALF_LENGTH - 15 && Math.abs(m.pos.z) < 8 ? 0.2 : 0);
    if (s > bv) [bv, best] = [s, m];
  }
  return best;
}

/**
 * The computer's carrier while they settle: { pass: mate } | { steer: {x, z}, sprint, pace } .
 * decide = his decision clock has just run out (ai.js aiDecisionTimer).
 */
export function rhythmCarrier(player, mates, rivals, r, dt, decide) {
  const R = RHYTHM;
  const dir = teamAttackDir(player.team);
  let threat = null;
  let td = 99;
  for (const o of rivals) {
    if (o.isGK || o.stunTimer > 0) continue;
    const d = Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z);
    if (d < td) [td, threat] = [d, o];
  }
  const closing = threat ? ((player.pos.x - threat.pos.x) * threat.vel.x + (player.pos.z - threat.pos.z) * threat.vel.z) / (td || 1) : 0;
  const near = R.PRESS_DIST[r.level] || R.PRESS_DIST.normal;
  const pressed = td < near || (closing > 3 && td < near + closing * 0.32);
  player.keepT = Math.max(0, (player.keepT || 0) - dt);

  if (decide && (pressed || player.keepT <= 0)) {
    let best = null;
    let bv = 0;
    for (const m of mates) {
      if (m === player || m.isGK || m.sentOff || m.stunTimer > 0 || m.tackleTimer > 0) continue;
      const v = passValue(player, m, rivals, dir, pressed ? null : r.from) + Math.random() * 0.08;
      if (v > bv) [bv, best] = [v, m];
    }
    if (best && (pressed ? bv > 0.2 && Math.random() < R.PASS_P_PRESSED : bv > R.KEEP && Math.random() < R.PASS_P)) return { pass: best };
  }

  // carry it: into the freest direction, forward if it can be had
  let bx = dir;
  let bz = 0;
  let bs = -Infinity;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const x = player.pos.x + ux * 5;
    const z = player.pos.z + uz * 5;
    if (Math.abs(x) > PITCH.HALF_LENGTH - 2 || Math.abs(z) > PITCH.HALF_WIDTH - 1.6) continue;
    let room = 9;
    for (const o of rivals) if (!o.isGK) room = Math.min(room, segDist(o.pos.x + o.vel.x * 0.35, o.pos.z + o.vel.z * 0.35, player.pos.x + ux * 0.8, player.pos.z + uz * 0.8, x, z));
    const s =
      Math.min(room, 5) * (pressed ? 0.6 : 0.3) +
      ux * dir * (pressed ? 0.35 : 0.75) -
      (Math.abs(z) / PITCH.HALF_WIDTH) * 0.3 +
      ((player.steerX || 0) * ux + (player.steerZ || 0) * uz) * 0.45; // no dithering between two ways
    if (s > bs) [bs, bx, bz] = [s, ux, uz];
  }
  player.steerX = bx;
  player.steerZ = bz;
  return { steer: { x: bx, z: bz }, sprint: pressed && td > 1.6, pace: pressed ? 1 : R.WALK + 0.4 * clamp((6.5 - td) / 3, 0, 1) };
}

/** The jobs of the men without the ball: Map id -> 'behind' | 'show' | 'wide' | 'home'. */
export function supportJobs(owner, mates, r, dir) {
  const out = new Map();
  const free = mates.filter((m) => m !== owner && !m.isGK && !m.sentOff);
  if (!free.length) return out;
  const take = (job, score) => {
    let best = null;
    let bs = -Infinity;
    for (const m of free) {
      if (out.has(m.id)) continue;
      const s = score(m) + (m.supJob === job ? 2.2 : 0); // he keeps his job unless somebody is clearly better placed
      if (s > bs) [bs, best] = [s, m];
    }
    if (best) out.set(best.id, job);
  };
  take('behind', (m) => (m.id === r?.runner ? 12 : 0) + m.pos.x * dir * 0.5 + (m.role === 'FWD' ? 5 : m.role === 'DEF' ? -6 : 0));
  take('home', (m) => -m.pos.x * dir * 0.5 + (m.role === 'DEF' ? 5 : 0) - Math.abs(m.pos.z) * 0.1);
  take('show', (m) => -Math.hypot(m.pos.x - owner.pos.x, m.pos.z - owner.pos.z) + (m.role === 'MID' ? 2 : 0));
  for (const m of free) if (!out.has(m.id)) out.set(m.id, 'wide');
  return out;
}

/** Where a man without the ball goes: { x, z, sprint, job }. base = his place in the shape (computeTacticalTarget). */
export function rhythmSupport(player, owner, players, r, base, dt) {
  const R = RHYTHM;
  const dir = teamAttackDir(player.team);
  const mates = players.filter((p) => p.team === player.team);
  const rivals = players.filter((p) => p.team !== player.team);
  const fast = r.plan !== 'settle' && r.team === player.team;
  player.supT = (player.supT || 0) - dt;
  const stale = !player.sup || player.sup.team !== owner.team || player.sup.by !== owner.id || player.sup.fast !== fast;
  if (player.supT <= 0 || stale) {
    player.supT = between(R.THINK);
    const job = supportJobs(owner, mates, r, dir).get(player.id) || 'wide';
    player.supJob = job;
    const { line } = lastLine(players, player.team, dir, owner.pos.x);
    const side = Math.sign(player.pos.z - owner.pos.z) || Math.sign(base.z) || 1;
    let cx = base.x;
    let cz = base.z;
    let reach = 4;
    if (job === 'behind') {
      if (fast) {
        cx = dir * Math.min(Math.max(line, owner.pos.x * dir) + R.BEHIND, PITCH.HALF_LENGTH - 4.5);
        cz = player.pos.z * 0.75;
        reach = 3.5;
      } else {
        // on the shoulder of the last man, now and then a step towards the ball
        cx = dir * Math.min(line - 0.5, owner.pos.x * dir + 15);
        cz = clamp(player.pos.z, -11, 11);
      }
    } else if (job === 'show') {
      const ang = Math.atan2(player.pos.z - owner.pos.z, player.pos.x - owner.pos.x);
      cx = owner.pos.x + Math.cos(ang) * R.SHOW_DIST;
      cz = owner.pos.z + Math.sin(ang) * R.SHOW_DIST;
      if (!fast) cx = Math.min(cx * dir, owner.pos.x * dir + 1) * dir; // an outlet, and a man goal-side if it is lost
      reach = 5;
    } else if (job === 'wide') {
      cx = owner.pos.x + dir * (fast ? 7 : 4);
      cz = side * 13.5;
      if (fast && owner.pos.x * dir > 8) {
        // they are at the box: he comes in at the far post for the ball across
        cx = dir * (PITCH.HALF_LENGTH - 7);
        cz = side * 5;
      }
      reach = 4;
    } else {
      cx = Math.min(owner.pos.x * dir - 8, 2) * dir;
      cz = owner.pos.z * 0.35 + (base.z || 0) * 0.3;
      reach = 4;
    }
    let best = null;
    let bs = -Infinity;
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI * 2;
      const k = i === 8 ? 0 : reach;
      const x = clamp(cx + Math.cos(a) * k, -PITCH.HALF_LENGTH + 3, PITCH.HALF_LENGTH - 3);
      const z = clamp(cz + Math.sin(a) * k, -PITCH.HALF_WIDTH + 2.2, PITCH.HALF_WIDTH - 2.2);
      const g = openness(rivals, owner.pos.x, owner.pos.z, x, z);
      let crowd = 0;
      for (const m of mates) if (m !== player && !m.isGK) crowd += Math.max(0, 6 - Math.hypot((m.sup?.x ?? m.pos.x) - x, (m.sup?.z ?? m.pos.z) - z));
      const s =
        (Math.min(g.lane, R.LANE) / R.LANE) * 2.4 +
        (Math.min(g.space, R.SPACE) / R.SPACE) * 2 -
        crowd * 0.35 -
        (k / 6) * 0.6 -
        Math.hypot(x - player.pos.x, z - player.pos.z) * 0.06;
      if (s > bs) {
        bs = s;
        best = { x, z };
      }
    }
    player.sup = { x: best.x, z: best.z, team: owner.team, by: owner.id, fast, job };
  }
  const d = Math.hypot(player.sup.x - player.pos.x, player.sup.z - player.pos.z);
  const run = player.sup.job === 'behind' || player.sup.job === 'wide';
  return { x: player.sup.x, z: player.sup.z, job: player.sup.job, sprint: fast ? run && d > 2 : d > 7 };
}
