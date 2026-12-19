// Half-time / full-time whistle wind-down: play is over, but the picture does not freeze.
//
// At the whistle (MatchEngine._endHalf) nobody owns the ball any more and the user loses control.
// For the next couple of seconds (the 'halftime' phase timer, or WINDDOWN_FULLTIME_SEC before the
// full-time summary opens):
//   - the ball keeps its physics (flies on, bounces, rolls out, slows down) with the rules off:
//     no goals, outs, corners or events after the whistle;
//   - players brake from their current speed (no more chasing), turn toward the centre spot, and a
//     few of them walk slowly toward the middle; tackles / kicks / stumbles finish on their timers;
//   - keepers relax (a dive in progress lands and he gets up), set / block / hold poses drop;
//   - at the end of the 1st half everybody heads for the dressing room instead: a walk toward the
//     tunnel under the main stand (TUNNEL), keepers a moment later (the offline fan cam keeps the
//     pause running while they go: scene/fanCam.js, MatchEngine.holdHalftime).
// The reaction poses (hands on hips, shrug, hands on head for the losers at full time) are visual
// only: playerMesh.js picks them up from the phase change.
//
// Full time adds a short ceremony before the summary (p.ftAct / p.ftT, drawn by playerMesh.js):
//   0 .. FT.MEET_AT   the winners celebrate (hops, fists), the losers slump (hands on head / knees)
//   FT.MEET_AT ..     every outfielder is paired with the nearest rival; the two walk to meet halfway,
//                     shake hands, hug, then turn and applaud the stands; the keepers (and anyone left
//                     without a partner) walk out a few steps and applaud the fans
// main.js lets the player skip it (skipFullTimeCeremony).
import { GK_TUNING } from './constants.js';
import { stepBallPhysics, resolvePlayerCollisions } from './physics.js';
import { lerpAngle, yawFromDir, movePlayerToward } from './ai.js';

export const WINDDOWN_FULLTIME_SEC = 11.5; // full time: the ceremony before the summary screen opens

export const FT = Object.freeze({
  JOY_AT: 0.9, // winners start celebrating (after easing off)
  MEET_AT: 3.4, // pairs set off toward each other
  FORCE_SHAKE: 8.2, // a pair still apart by now shakes hands where it stands
  SHAKE: 1.7,
  HUG: 1.25,
  GAP_SHAKE: 1.38, // distance between the two at the handshake (arms reach)
  GAP_HUG: 0.92, // ...and in the hug (bodies pass PLAYER_RADIUS: no collisions for the pair then)
  SOLO_CLAP_AT: 5.0, // keepers / players without a partner: applause from here
});

const BRAKE_RATE = 2.3; // 1/s: exponential slow-down from a sprint (~7 u/s -> a walk in ~0.7 s)
const WALK_SPEED_MULT = 0.2; // movePlayerToward jog x this ~= a slow walk (1.3..1.6 u/s)
const WALK_SHARE = 0.45; // share of outfielders who stroll toward the middle
const FACE_RATE = 3.2; // turning toward the centre once (almost) stopped
// half time: the way to the dressing room, under the main stand (-Z, the cameras' side), and the pace
const TUNNEL = Object.freeze({ x: 0, z: -20.5, spread: 3.2 });
const TUNNEL_WALK_MULT = 0.3;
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
  const offToTunnel = kind === 'halftime' && engine.half === 1;
  for (const p of engine.players) {
    const r = hash01(`${p.id}:${kind}:${engine.score.red}-${engine.score.blue}:${engine.half}`);
    if (offToTunnel) {
      plans.set(p.id, { walk: true, tunnel: true, delay: (p.isGK ? 0.9 : 0.35) + r * 0.8, tx: TUNNEL.x + (r - 0.5) * TUNNEL.spread, tz: TUNNEL.z });
      continue;
    }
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
  for (const p of engine.players) {
    p.ftAct = null;
    p.ftT = 0;
  }
  if (kind === 'fulltime') engine.windDown.ceremony = { winner: engine.winner?.() || null, pairs: null, roles: null };
}

/** Full time: jump to the end of the ceremony (the summary opens on the next frame). */
export function skipFullTimeCeremony(engine) {
  const wd = engine.windDown;
  if (!wd || wd.kind !== 'fulltime' || !(wd.left > 0.05)) return false;
  wd.left = 0.001;
  return true;
}

/** Full time: end the ceremony by `sec` after the whistle (a comeback's scene after the win follows it). */
export function shortenFullTimeCeremony(engine, sec) {
  const wd = engine.windDown;
  if (!wd || wd.kind !== 'fulltime' || !(wd.left > 0)) return false;
  wd.left = Math.min(wd.left, Math.max(0.001, sec - wd.t));
  return true;
}

// The ceremony's pairs: greedy nearest red-blue outfielders, each meeting at the midpoint between them
function planCeremony(engine, cer) {
  const field = engine.players.filter((p) => !p.isGK && !p.sentOff && !p.hidden);
  const reds = field.filter((p) => p.team === 'red');
  const blues = field.filter((p) => p.team === 'blue');
  const cand = [];
  for (const a of reds) for (const b of blues) cand.push({ a, b, d: Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) });
  cand.sort((x, y) => x.d - y.d);
  const used = new Set();
  cer.pairs = [];
  cer.roles = new Map();
  for (const c of cand) {
    if (used.has(c.a.id) || used.has(c.b.id)) continue;
    used.add(c.a.id);
    used.add(c.b.id);
    let ux = c.a.pos.x - c.b.pos.x;
    let uz = c.a.pos.z - c.b.pos.z;
    const len = Math.hypot(ux, uz);
    if (len < 0.01) {
      ux = 1;
      uz = 0;
    } else {
      ux /= len;
      uz /= len;
    }
    const pair = {
      a: c.a,
      b: c.b,
      mx: Math.max(-27, Math.min(27, (c.a.pos.x + c.b.pos.x) / 2)),
      mz: Math.max(-16, Math.min(16, (c.a.pos.z + c.b.pos.z) / 2)),
      ux,
      uz,
      stage: 'walk',
      st: 0,
    };
    cer.pairs.push(pair);
    cer.roles.set(c.a.id, { pair, s: 1, mate: c.b });
    cer.roles.set(c.b.id, { pair, s: -1, mate: c.a });
  }
  for (const p of engine.players) {
    if (cer.roles.has(p.id)) continue;
    // keepers and the odd man out: a few steps out toward the middle, then applause
    const k = p.isGK ? 0.22 : 0.15;
    cer.roles.set(p.id, { solo: true, tx: p.pos.x * (1 - k), tz: p.pos.z * 0.6 });
  }
}

function stepPairs(cer, dt) {
  for (const pr of cer.pairs) {
    if (pr.stage === 'walk') {
      const gap = FT.GAP_SHAKE / 2;
      const da = Math.hypot(pr.a.pos.x - (pr.mx + pr.ux * gap), pr.a.pos.z - (pr.mz + pr.uz * gap));
      const db = Math.hypot(pr.b.pos.x - (pr.mx - pr.ux * gap), pr.b.pos.z - (pr.mz - pr.uz * gap));
      pr.st += dt;
      if ((da < 0.32 && db < 0.32) || pr.forced) {
        pr.stage = 'shake';
        pr.st = 0;
      }
      continue;
    }
    pr.st += dt;
    if (pr.stage === 'shake' && pr.st >= FT.SHAKE) {
      pr.stage = 'hug';
      pr.st = 0;
    } else if (pr.stage === 'hug' && pr.st >= FT.HUG) {
      pr.stage = 'applaud';
      pr.st = 0;
    }
  }
}

function setAct(p, act, dt) {
  if (p.ftAct !== act) {
    p.ftAct = act;
    p.ftT = 0;
  } else p.ftT += dt;
}

function brake(p, dt, rate = BRAKE_RATE) {
  const f = Math.exp(-rate * dt);
  p.vel.x *= f;
  p.vel.z *= f;
  if (Math.hypot(p.vel.x, p.vel.z) < 0.35) {
    p.vel.x = 0;
    p.vel.z = 0;
  }
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
}

function faceToward(p, x, z, dt, rate = FACE_RATE) {
  const fy = yawFromDir(x - p.pos.x, z - p.pos.z, p.yaw);
  p.yaw = lerpAngle(p.yaw, fy, 1 - Math.exp(-rate * dt));
}

// the main stand (and the match cameras) are on the -Z side: the applause goes that way
const FANS = { x: 0, z: -40 };

/** One frame of a player in the full-time ceremony (after FT.MEET_AT). */
function stepCeremonyPlayer(wd, p, dt) {
  const role = wd.ceremony.roles.get(p.id);
  if (!role) return false;
  if (role.solo) {
    const far = Math.hypot(role.tx - p.pos.x, role.tz - p.pos.z);
    if (wd.t < FT.SOLO_CLAP_AT && far > 0.4) {
      movePlayerToward(p, role.tx, role.tz, dt, { sprint: false, speedMult: WALK_SPEED_MULT, arrivalRadius: 0.35, facePoint: FANS });
      setAct(p, null, dt);
    } else {
      brake(p, dt);
      faceToward(p, FANS.x, FANS.z, dt);
      setAct(p, wd.t >= FT.SOLO_CLAP_AT ? 'applaud' : null, dt);
    }
    return true;
  }
  const pr = role.pair;
  const mate = role.mate;
  if (pr.stage === 'walk') {
    const gap = FT.GAP_SHAKE / 2;
    const tx = pr.mx + pr.ux * gap * role.s;
    const tz = pr.mz + pr.uz * gap * role.s;
    const d = Math.hypot(tx - p.pos.x, tz - p.pos.z);
    if (wd.t >= FT.FORCE_SHAKE) pr.forced = true;
    if (d > 0.3) {
      // a brisk walk from far away, a slow one for the last metres
      movePlayerToward(p, tx, tz, dt, { sprint: false, speedMult: d > 6 ? 0.5 : 0.32, arrivalRadius: 0.25, facePoint: { x: mate.pos.x, z: mate.pos.z } });
    } else {
      brake(p, dt, 6);
      faceToward(p, mate.pos.x, mate.pos.z, dt, 6);
    }
    setAct(p, 'walk', dt);
    return true;
  }
  if (pr.stage === 'shake' || pr.stage === 'hug') {
    // step in for the hug (each takes half of the difference), always square on to the other
    const gap = (pr.stage === 'hug' ? FT.GAP_HUG : FT.GAP_SHAKE) / 2;
    const cx = (p.pos.x + mate.pos.x) / 2;
    const cz = (p.pos.z + mate.pos.z) / 2;
    let ux = p.pos.x - mate.pos.x;
    let uz = p.pos.z - mate.pos.z;
    const len = Math.hypot(ux, uz) || 1;
    ux /= len;
    uz /= len;
    const k = 1 - Math.exp(-5 * dt);
    p.pos.x += (cx + ux * gap - p.pos.x) * k;
    p.pos.z += (cz + uz * gap - p.pos.z) * k;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    faceToward(p, mate.pos.x, mate.pos.z, dt, 9);
    setAct(p, pr.stage, dt);
    return true;
  }
  // applause: half a step back from each other, turn to the fans
  brake(p, dt);
  faceToward(p, FANS.x, FANS.z, dt, 2.6);
  setAct(p, 'applaud', dt);
  return true;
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
  const cer = wd.kind === 'fulltime' ? wd.ceremony : null;
  const ceremony = cer && wd.t >= FT.MEET_AT && wd.left > 0;
  if (ceremony && !cer.pairs) planCeremony(engine, cer);
  if (ceremony) stepPairs(cer, dt);
  for (const p of engine.players) {
    p.hasBall = false;
    p.isPassTarget = false;
    if (p.isGK && (p.diveTimer > 0 || p.gkDownTimer > 0)) {
      stepKeeperDive(p, dt);
      continue;
    }
    if (p.isGK && p.gkPose) p.gkPose = null; // set / block / hold: he relaxes
    p.jockey = false;
    if (ceremony && p.kickTimer <= 0 && p.tackleTimer <= 0 && stepCeremonyPlayer(wd, p, dt)) {
      p.animState = p.speed < 0.55 ? 'idle' : 'run';
      continue;
    }
    const plan = wd.plans.get(p.id);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    // full time: the strollers ease to a stop too before the summary opens
    const strolling = plan?.walk && wd.t > plan.delay && !(wd.kind === 'fulltime' && wd.left < 0.6);
    if (strolling && speed < 2.2) {
      movePlayerToward(p, plan.tx, plan.tz, dt, {
        sprint: false,
        speedMult: plan.tunnel ? TUNNEL_WALK_MULT : WALK_SPEED_MULT,
        arrivalRadius: 0.7,
        facePoint: plan.tunnel ? { x: plan.tx, z: plan.tz } : centre,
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
        const look = plan?.tunnel ? { x: plan.tx, z: plan.tz } : centre;
        const fy = yawFromDir(look.x - p.pos.x, look.z - p.pos.z, p.yaw);
        p.yaw = lerpAngle(p.yaw, fy, 1 - Math.exp(-FACE_RATE * dt));
      }
    }
    if (p.kickTimer <= 0 && p.tackleTimer <= 0) p.animState = p.speed < 0.55 ? 'idle' : 'run';
    // full time, before the pairs set off: the winners celebrate where they stand
    if (cer && cer.winner && p.team === cer.winner && wd.t >= FT.JOY_AT + (plan?.delay ?? 0) * 0.5) {
      setAct(p, 'joy', dt);
      if (p.animState === 'idle') p.animState = 'celebrate';
    }
  }
  // pairs in the handshake / hug stand closer than the collision radius allows
  if (ceremony) resolvePlayerCollisions(engine.players.filter((p) => !(cer.roles.get(p.id)?.pair && ['shake', 'hug'].includes(cer.roles.get(p.id).pair.stage))));
  else resolvePlayerCollisions(engine.players);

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
      p.ftAct = null;
      p.ftT = 0;
    }
  }
}
