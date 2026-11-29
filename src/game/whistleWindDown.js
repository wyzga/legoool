// Half-time / full-time whistle wind-down: play is over, but the picture does not freeze.
//
// At the whistle (MatchEngine._endHalf) nobody owns the ball any more and the user loses control.
// For the next couple of seconds (the 'halftime' phase timer, or WINDDOWN_FULLTIME_SEC before the
// full-time summary opens):
//   - the ball keeps its physics (flies on, bounces, rolls out, slows down) with the rules off:
//     no goals, outs, corners or events after the whistle;
//   - players brake from their current speed (no more chasing), turn toward the centre spot, and a
//     few of them walk slowly toward the middle; tackles / kicks / stumbles finish on their timers;
//   - keepers relax (a dive in progress lands and he gets up), set / block / hold poses drop.
// The reaction poses (hands on hips, shrug, hands on head for the losers at full time) are visual
// only: playerMesh.js picks them up from the phase change.
import { GK_TUNING } from './constants.js';
import { stepBallPhysics, resolvePlayerCollisions } from './physics.js';
import { lerpAngle, yawFromDir, movePlayerToward } from './ai.js';

export const WINDDOWN_FULLTIME_SEC = 2.2; // full time: motion before the summary screen opens

const BRAKE_RATE = 2.3; // 1/s: exponential slow-down from a sprint (~7 u/s -> a walk in ~0.7 s)
const WALK_SPEED_MULT = 0.2; // movePlayerToward jog x this ~= a slow walk (1.3..1.6 u/s)
const WALK_SHARE = 0.45; // share of outfielders who stroll toward the middle
const FACE_RATE = 3.2; // turning toward the centre once (almost) stopped
const KEEPER_DOWN_SEC = 0.55; // a keeper still diving at the whistle: on the grass this long

// deterministic per-player 0..1 (stable for one whistle)
function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10007) / 10007;
}

/** At the whistle: release the ball (it keeps rolling) and plan each player's wind-down. */
export function beginWindDown(engine, kind) {
  const ball = engine.ball;
  const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;
  if (owner && ball.pos.y < 0.6) {
    // a dribbled ball runs on a touch ahead of the man who had it
    ball.vel.x = owner.vel.x * 1.1;
    ball.vel.z = owner.vel.z * 1.1;
  }
  ball.ownerId = null;
  ball.passTargetId = null;
  const plans = new Map();
  for (const p of engine.players) {
    const r = hash01(`${p.id}:${kind}:${engine.score.red}-${engine.score.blue}:${engine.half}`);
    const walk = !p.isGK && r < WALK_SHARE;
    // stroll a good part of the way toward the centre spot, slightly spread out
    const k = 0.45 + r * 0.25;
    plans.set(p.id, {
      walk,
      delay: 0.35 + r * 0.6,
      tx: p.pos.x * (1 - k),
      tz: p.pos.z * (1 - k) + (r - 0.5) * 3,
    });
  }
  engine.windDown = { kind, t: 0, left: kind === 'fulltime' ? WINDDOWN_FULLTIME_SEC : 0, plans };
}

function stepKeeperDive(p, dt) {
  if (p.diveTimer > 0) {
    p.diveTimer = Math.max(0, p.diveTimer - dt);
    p.gkDiveElapsed = (p.gkDiveElapsed || 0) + dt;
    p.animState = 'dive';
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    const f = Math.exp(-GK_TUNING.DIVE_DECAY * dt);
    p.vel.x *= f;
    p.vel.z *= f;
    p.speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.diveTimer === 0) {
      p.gkDownTimer = KEEPER_DOWN_SEC;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.gkPose = p.gkDiveKind === 'smother' ? 'smother' : 'down';
    }
    return;
  }
  p.gkDownTimer = Math.max(0, p.gkDownTimer - dt);
  p.animState = 'dive';
  p.vel.x = 0;
  p.vel.z = 0;
  p.speed = 0;
  if (p.gkDownTimer === 0) {
    p.diveDir = 0;
    p.gkDiveKind = null;
    p.gkDiveLift = 0;
    p.gkPose = null;
    p.animState = 'idle';
  }
}

/** One frame of the wind-down (engine phase 'halftime', or 'fulltime' while windDown.left > 0). */
export function stepWindDown(engine, dt) {
  const wd = engine.windDown;
  if (!wd || dt <= 0) return;
  wd.t += dt;
  if (wd.left > 0) wd.left = Math.max(0, wd.left - dt);

  // the ball: plain physics, rules off (posts / nets / containment still apply)
  stepBallPhysics(engine.ball, dt, { checkRules: false, owner: null });

  const centre = { x: 0, z: 0 };
  for (const p of engine.players) {
    p.hasBall = false;
    p.isPassTarget = false;
    if (p.isGK && (p.diveTimer > 0 || p.gkDownTimer > 0)) {
      stepKeeperDive(p, dt);
      continue;
    }
    if (p.isGK && p.gkPose) p.gkPose = null; // set / block / hold: he relaxes
    p.jockey = false;
    const plan = wd.plans.get(p.id);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    // full time: the strollers ease to a stop too before the summary opens
    const strolling = plan?.walk && wd.t > plan.delay && !(wd.kind === 'fulltime' && wd.left < 0.6);
    if (strolling && speed < 2.2) {
      movePlayerToward(p, plan.tx, plan.tz, dt, {
        sprint: false,
        speedMult: WALK_SPEED_MULT,
        arrivalRadius: 0.7,
        facePoint: centre,
      });
    } else {
      // stop chasing: brake from the current velocity
      const f = Math.exp(-BRAKE_RATE * dt);
      p.vel.x *= f;
      p.vel.z *= f;
      if (Math.hypot(p.vel.x, p.vel.z) < 0.4) {
        p.vel.x = 0;
        p.vel.z = 0;
      }
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      p.speed = Math.hypot(p.vel.x, p.vel.z);
      if (p.speed > 0.9) {
        p.yaw = lerpAngle(p.yaw, yawFromDir(p.vel.x, p.vel.z, p.yaw), 1 - Math.exp(-8 * dt));
      } else if (wd.t > (plan?.delay ?? 0.4) * 0.6) {
        const fy = yawFromDir(centre.x - p.pos.x, centre.z - p.pos.z, p.yaw);
        p.yaw = lerpAngle(p.yaw, fy, 1 - Math.exp(-FACE_RATE * dt));
      }
    }
    if (p.kickTimer <= 0 && p.tackleTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
  }
  resolvePlayerCollisions(engine.players);

  // full time: the engine stops after this frame (summary screen); leave everyone standing still
  if (wd.kind === 'fulltime' && wd.left <= 0) {
    for (const p of engine.players) {
      if (p.isGK && (p.diveTimer > 0 || p.gkDownTimer > 0)) {
        // still on the grass: he gets up (playerMesh plays the get-up)
        p.diveTimer = 0;
        p.gkDownTimer = 0;
        p.diveDir = 0;
        p.gkDiveKind = null;
        p.gkDiveLift = 0;
        p.gkPose = null;
      }
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.animState = 'idle';
    }
  }
}
