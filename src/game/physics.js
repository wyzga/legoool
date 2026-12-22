// Crisp 3D arcade-simulation football physics:
// - Gravity (-24 u/s^2), natural pitch bounce, rolling friction & air drag
// - Goalpost & crossbar cylinder collisions (with metallic "post" event)
// - Back/side/roof goal net containment inside both goal volumes
// - Out-of-bounds detection for throw-ins, corners, and goal kicks
// - Smooth dribbling magnetism ahead of feet & clean player-player collision resolution

import { PITCH, BALL_RADIUS, PLAYER_RADIUS, FEEL_TUNING } from './constants.js';
import { teamAttackingEnd, teamDefendingEnd, forwardYaw } from './sides.js';
import { WEATHER_RULES as WX } from './weatherRules.js'; // wet / snowy pitch multipliers
import { diveHipY } from './gkSaves.js';
import { divotRicochet } from './divots.js'; // KĘPKI MURAWY: a tuft torn up by a slide turns a low ball
import { WINTER_SURFACE, WINTER_TUNING, winterGrip, FROST_SURFACE, FROST_TUNING, frostBounce } from './winterPitch.js'; // ZIMOWA MURAWA: ice patches; MROŹNA MURAWA: frozen hard
import { TOUCH, touchesOn, stepDribbleTouch } from './dribbleTouch.js'; // PIŁKA ODKLEJONA OD NOGI (offline, behind a switch)
const GRIP = { friction: 1, coulomb: 1, skid: null };

export const GRAVITY = -24.0;
// Rolling resistance: exponential (per s) + constant deceleration (u/s^2). Lower = passes roll truer.
export const GROUND_FRICTION = 1.12;
export const GROUND_COULOMB = 0.95;
export const AIR_DRAG = 0.26;
export const BOUNCE_RESTITUTION = 0.55;
export const POST_RESTITUTION = 0.72;
// PŁASKI STRZAŁ POD MUREM (setPieces.js): a free kick driven along the grass skids (ball.skim): this share of the
// rolling resistance and no constant drag while it is still quick; a bounce, a new kick or a slow ball ends it
export const SKIM_FRICTION_K = 0.16;
export const SKIM_MIN_SPEED = 5;
export const DRIBBLE_OFFSET = 1.06;

export function clamp(v, min, max) {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function sanitizeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

export function createBallState() {
  return {
    pos: { x: 0, y: BALL_RADIUS, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    radius: BALL_RADIUS,
    ownerId: null,
    lastTouchTeam: null,
    lastTouchPlayer: null,
    lastTouchPlayerId: null,
    lastRedTouchPlayer: null,
    lastBlueTouchPlayer: null,
    shotInFlight: false,
    shotTeam: null,
    passTargetId: null,
    pickupCooldown: 0,
    pickupIgnoreId: null,
    reservedFor: null, // rainbow flick (skillMoves.js): only this player may pick the ball up...
    reservedTimer: 0, // ...for this long
    reservedAlt: null, // (and this one: the defender who read it)
    postHitCooldown: 0,
    nearMissReported: false,
    netRippled: false,
    curve: 0, // lateral (side-spin) acceleration, u/s^2, + bends to the left of travel direction
    topSpin: 0, // vertical Magnus acceleration, u/s^2 (+ dips down / bites forward on bounce, - backspin float / check)
    landCheck: 0, // backspin: share of the ground speed kept at the first bounce (0 = none; lofted through ball)
    shotSeq: 0, // increments on every shot so keepers can tell shots apart
    shotPower: 0,
  };
}

export function resetBallAt(ball, x, z, y = BALL_RADIUS) {
  ball.pos.x = sanitizeNum(x, 0);
  ball.pos.y = Math.max(BALL_RADIUS, sanitizeNum(y, BALL_RADIUS));
  ball.pos.z = sanitizeNum(z, 0);
  ball.vel.x = 0;
  ball.vel.y = 0;
  ball.vel.z = 0;
  ball.ownerId = null;
  ball.shotInFlight = false;
  ball.shotTeam = null;
  ball.lastShotTeam = null;
  ball.lastShotPlayer = null;
  ball.passTargetId = null;
  ball.pickupCooldown = 0;
  ball.pickupIgnoreId = null;
  ball.reservedFor = null;
  ball.reservedTimer = 0;
  ball.reservedAlt = null;
  ball.postHitCooldown = 0;
  ball.nearMissReported = false;
  ball.netRippled = false;
  ball.curve = 0;
  ball.curveRise = 0;
  ball.topSpin = 0;
  ball.landCheck = 0;
}

export function setBallTouch(ball, player) {
  if (!player) return;
  ball.lastTouchTeam = player.team;
  ball.lastTouchPlayer = player.data;
  ball.lastTouchPlayerId = player.id;
  if (player.team === 'red') {
    ball.lastRedTouchPlayer = player.data;
  } else if (player.team === 'blue') {
    ball.lastBlueTouchPlayer = player.data;
  }
}

export function launchBall(ball, player, vx, vy, vz, options = {}) {
  const {
    isShot = false,
    passTargetId = null,
    pickupCooldown = 0.24,
    startOffset = 0.85,
    startSide = 0, // to the right of the launch direction (a keeper's throwing hand)
    curve = 0,
    curveRise = 0, // a late-bending curler (lateCurl)
    topSpin = 0,
    shotPower = 0,
    landCheck = 0,
    skim = false, // PŁASKI STRZAŁ POD MUREM: a drive along the grass that skids (SKIM_FRICTION_K)
  } = options;

  const sx = sanitizeNum(vx, 0);
  const sy = sanitizeNum(vy, 0);
  const sz = sanitizeNum(vz, 0);

  if (player) {
    setBallTouch(ball, player);
    const dirLen = Math.hypot(sx, sz);
    const dx = dirLen > 1e-4 ? sx / dirLen : Math.sin(player.yaw);
    const dz = dirLen > 1e-4 ? sz / dirLen : Math.cos(player.yaw);
    // Keep ball cleanly in front of player feet without snapping across a goal post
    ball.pos.x = sanitizeNum(player.pos.x + dx * startOffset - dz * startSide, ball.pos.x);
    ball.pos.z = sanitizeNum(player.pos.z + dz * startOffset + dx * startSide, ball.pos.z);
    if (ball.pos.y < BALL_RADIUS) ball.pos.y = BALL_RADIUS;
    ball.pickupIgnoreId = player.id;
  } else {
    ball.pickupIgnoreId = null;
  }

  ball.ownerId = null;
  ball.flightSeq = (ball.flightSeq || 0) + 1; // every new flight (aerials.js: one decision per ball)
  ball.landCheck = landCheck > 0 ? landCheck : 0;
  ball.vel.x = sx;
  ball.vel.y = sy;
  ball.vel.z = sz;
  ball.shotInFlight = Boolean(isShot);
  ball.shotTeam = isShot && player ? player.team : null;
  // Remember the last shot until the other team actually takes possession (see _giveBallTo):
  // keeper parries / spills and body blocks that end in the net still count for the shooter.
  if (isShot && player) {
    ball.lastShotTeam = player.team;
    ball.lastShotPlayer = player.data;
  }
  ball.passTargetId = passTargetId;
  ball.pickupCooldown = pickupCooldown;
  ball.reservedFor = null;
  ball.reservedTimer = 0;
  ball.reservedAlt = null;
  ball.nearMissReported = false;
  ball.netRippled = false;
  ball.curve = sanitizeNum(curve, 0);
  ball.curveRise = sanitizeNum(curveRise, 0);
  ball.topSpin = sanitizeNum(topSpin, 0);
  ball.skim = Boolean(skim);
  if (isShot) {
    ball.shotSeq = (ball.shotSeq || 0) + 1;
    ball.shotPower = shotPower;
  }
}

/**
 * Keeps ball crisply magnetized ~1.05 units ahead of dribbling player's feet (or held by GK).
 * Still allows walking ball cleanly into goal mouth or out of bounds.
 */
export function updateDribbleMagnetism(ball, owner, dt) {
  if (!owner) return;

  const fx = Math.sin(owner.yaw);
  const fz = Math.cos(owner.yaw);

  // Keeper winding up a throw / roll / punt: the ball rides his hands, then drops onto his boot
  // (kickWind.js HANDS_PATH; right of him = (-fz, fx))
  const hb = owner.kickWind?.hands ? owner.handBall : null;
  if (hb) {
    ball.pos.x = owner.pos.x + fx * hb.fwd - fz * hb.right;
    ball.pos.y = hb.y;
    ball.pos.z = owner.pos.z + fz * hb.fwd + fx * hb.right;
    ball.vel.x = owner.vel.x;
    ball.vel.y = 0;
    ball.vel.z = owner.vel.z;
    return;
  }

  if (owner.isGK && owner.gkHoldTimer > 0) {
    // Goalkeeper securely cradling ball in front of torso; caught in the air (ai.js stepGoalkeeperCatchFall):
    // clutched to his chest while he flies on, lands and lies on it (his chest is out toward the dive side);
    // a smother: on his knees, the ball hugged to his chest in front of them (playerMesh.js _divePose)
    const falling = owner.diveTimer > 0 || owner.gkDownTimer > 0;
    const smother = owner.gkDiveKind === 'smother' || owner.gkPose === 'smother'; // flat out toward the ball
    const side = owner.diveDir || 0;
    const tx = owner.pos.x + fx * (falling ? (smother ? 1.15 : 0.3) : 0.82);
    const ty = falling ? (owner.diveTimer > 0 && !smother ? 0.5 + diveHipY(owner) : smother ? BALL_RADIUS : 0.42) : 1.18;
    const tz = owner.pos.z + (falling ? (smother ? fz * 1.15 : side * 0.75) : fz * 0.82);
    const alpha = 1 - Math.exp(-24 * dt);
    ball.pos.x += (tx - ball.pos.x) * alpha;
    ball.pos.y += (ty - ball.pos.y) * alpha;
    ball.pos.z += (tz - ball.pos.z) * alpha;
    ball.vel.x = owner.vel.x;
    ball.vel.y = 0;
    ball.vel.z = owner.vel.z;
    return;
  }

  // Outfield smooth responsive dribble magnetism
  const speedRatio = clamp(owner.speed / 12.0, 0, 1);
  // owner.dribbleHold { fwd, y }: a skill move holds the ball somewhere else (rainbow: up the back of the heel)
  const hold = owner.dribbleHold;
  const offset = hold ? hold.fwd : DRIBBLE_OFFSET + speedRatio * 0.14;
  const tx = owner.pos.x + fx * offset;
  const tz = owner.pos.z + fz * offset;

  // High responsiveness so quick turns & sprints feel snappy and connected
  // (PIŁKA ODKLEJONA: out ahead of him when a wind-up or a move starts, it comes back to his boot, no jump)
  const far = ball.touchDribble && !owner.isGK && Math.hypot(tx - ball.pos.x, tz - ball.pos.z) > 0.25;
  const alpha = 1 - Math.exp(-(far ? TOUCH.SETTLE : 24) * dt);
  if (ball.touchDribble) {
    if (far) {
      ball.pos.x += owner.vel.x * dt;
      ball.pos.z += owner.vel.z * dt;
    }
    ball.touchGather = true;
  }
  ball.pos.x += (tx - ball.pos.x) * alpha;
  ball.pos.z += (tz - ball.pos.z) * alpha;
  ball.pos.y += ((hold ? Math.max(BALL_RADIUS, hold.y) : BALL_RADIUS) - ball.pos.y) * Math.min(1, 22 * dt);

  // Sync ball velocity for natural visual spin in ballMesh.js
  ball.vel.x = owner.vel.x;
  ball.vel.y = 0;
  ball.vel.z = owner.vel.z;
}

// Collide sphere against a line segment (used for vertical posts and horizontal crossbar)
function collideBallWithSegment(ball, ax, ay, az, bx, by, bz, radius) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLenSq > 1e-8) {
    t =
      ((ball.pos.x - ax) * abx + (ball.pos.y - ay) * aby + (ball.pos.z - az) * abz) / abLenSq;
    t = clamp(t, 0, 1);
  }

  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;

  const dx = ball.pos.x - cx;
  const dy = ball.pos.y - cy;
  const dz = ball.pos.z - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minDist = ball.radius + radius;

  if (distSq >= minDist * minDist) return null;

  let nx, ny, nz;
  const dist = Math.sqrt(distSq);
  if (dist > 1e-5) {
    nx = dx / dist;
    ny = dy / dist;
    nz = dz / dist;
  } else {
    // Degenerate center overlap: push back toward pitch center
    nx = cx > 0 ? -1 : 1;
    ny = 0.1;
    nz = 0;
    const nl = Math.hypot(nx, ny, nz);
    nx /= nl;
    ny /= nl;
    nz /= nl;
  }

  // Separate ball out of cylinder
  const penetration = minDist - dist;
  ball.pos.x += nx * penetration;
  ball.pos.y = Math.max(ball.radius, ball.pos.y + ny * penetration);
  ball.pos.z += nz * penetration;

  // Reflect incoming velocity + transfer subtle glancing spin off the cylindrical woodwork
  const vn = ball.vel.x * nx + ball.vel.y * ny + ball.vel.z * nz;
  const impactSpeed = Math.abs(vn);
  if (vn < 0) {
    const tvx = ball.vel.x - vn * nx;
    const tvy = ball.vel.y - vn * ny;
    const tvz = ball.vel.z - vn * nz;
    const impulse = -(1 + POST_RESTITUTION) * vn;
    ball.vel.x += impulse * nx;
    ball.vel.y += impulse * ny;
    ball.vel.z += impulse * nz;
    // Glancing post / crossbar contact imparts realistic deflection spin
    const crossY = nx * tvz - nz * tvx;
    if (Math.abs(crossY) > 1.0) {
      ball.curve = clamp((ball.curve || 0) * 0.4 + crossY * 0.28, -9, 9);
      ball.curveRise = 0;
    }
    if (Math.abs(tvy) > 1.5 && Math.abs(ny) > 0.35) {
      ball.topSpin = clamp((ball.topSpin || 0) * 0.4 + Math.sign(ny) * -2.2, -6, 6);
    }
  }

  return {
    pos: { x: cx, y: cy, z: cz },
    impactSpeed,
    normal: { x: nx, y: ny, z: nz }, // from the woodwork out to the ball
  };
}

function collideGoalFramesAndNets(ball, prevX, prevZ, prevY, events) {
  const halfLen = PITCH.HALF_LENGTH;
  const halfGoal = PITCH.GOAL_HALF_WIDTH;
  const goalH = PITCH.GOAL_HEIGHT;
  const goalDepth = PITCH.GOAL_DEPTH;
  const postR = PITCH.POST_RADIUS;
  const r = ball.radius;

  for (const side of [-1, 1]) {
    const gx = side * halfLen;

    // Quick broad-phase check around this goal
    if (Math.abs(ball.pos.x - gx) > goalDepth + 2.2) continue;

    // 1. Goalpost & crossbar solid cylinder collisions
    const segments = [
      // Left post
      [gx, 0, -halfGoal, gx, goalH, -halfGoal],
      // Right post
      [gx, 0, halfGoal, gx, goalH, halfGoal],
      // Crossbar
      [gx, goalH, -halfGoal, gx, goalH, halfGoal],
    ];

    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      const hit = collideBallWithSegment(ball, seg[0], seg[1], seg[2], seg[3], seg[4], seg[5], postR);
      if (hit && ball.postHitCooldown <= 0 && hit.impactSpeed > 2.2) {
        ball.postHitCooldown = 0.28;
        events.push({
          type: 'post',
          side,
          pos: hit.pos,
          speed: hit.impactSpeed,
          n: { x: Math.round(hit.normal.x * 100) / 100, y: Math.round(hit.normal.y * 100) / 100, z: Math.round(hit.normal.z * 100) / 100 },
          ...(si === 2 ? { bar: true } : {}), // the crossbar (toast, a higher ring: nearMiss.js / audio.js)
        });
      }
    }

    // 2. Goal net containment (inside goal volume) & exterior net block
    const pastGoalLine = side > 0 ? ball.pos.x > gx : ball.pos.x < gx;
    const wasInsideMouth =
      Math.abs(prevZ) < halfGoal - r * 0.25 && prevY < goalH - r * 0.15;
    const isInsideMouth =
      Math.abs(ball.pos.z) < halfGoal && ball.pos.y < goalH;

    if (pastGoalLine && (wasInsideMouth || isInsideMouth)) {
      const backX = side * (halfLen + goalDepth - r);
      // Back net
      if (side > 0 && ball.pos.x > backX) {
        ball.pos.x = backX;
        if (ball.vel.x > 0) ball.vel.x *= -0.18;
        ball.vel.z *= 0.45;
        ball.vel.y *= 0.35;
        ball.netRippled = true;
      } else if (side < 0 && ball.pos.x < backX) {
        ball.pos.x = backX;
        if (ball.vel.x < 0) ball.vel.x *= -0.18;
        ball.vel.z *= 0.45;
        ball.vel.y *= 0.35;
        ball.netRippled = true;
      }

      // Side nets inside goal depth
      const maxNetZ = halfGoal - r;
      if (Math.abs(ball.pos.z) > maxNetZ) {
        ball.pos.z = Math.sign(ball.pos.z) * maxNetZ;
        ball.vel.z *= -0.22;
        ball.vel.x *= 0.55;
        ball.netRippled = true;
      }

      // Top net inside goal depth
      const maxNetY = goalH - r;
      if (ball.pos.y > maxNetY) {
        ball.pos.y = maxNetY;
        if (ball.vel.y > 0) ball.vel.y *= -0.2;
        ball.vel.x *= 0.6;
        ball.netRippled = true;
      }
    } else if (pastGoalLine && !wasInsideMouth) {
      // Prevent ball rolling from outside through the side or back of the net
      const insideNetBoxX = Math.abs(ball.pos.x) < halfLen + goalDepth + r;
      const insideNetBoxZ = Math.abs(ball.pos.z) < halfGoal + r;
      const insideNetBoxY = ball.pos.y < goalH + r;
      if (insideNetBoxX && insideNetBoxZ && insideNetBoxY) {
        if (Math.abs(prevZ) >= halfGoal) {
          ball.pos.z = Math.sign(prevZ || 1) * (halfGoal + r);
          ball.vel.z *= -0.25;
        } else if (prevY >= goalH) {
          ball.pos.y = goalH + r;
          ball.vel.y = Math.abs(ball.vel.y) * 0.3;
        }
      }
    }
  }
}

// A single airborne substep, also used to plan runs and time jumps before a bounce.
export function advanceFlight(ball, dt, gravityScale = 1) {
  const gravity = GRAVITY * gravityScale;
  // Gravity + aerodynamic drag + vertical Magnus topspin dip / backspin float
  ball.vel.y += gravity * dt;
  const airFactor = Math.exp(-AIR_DRAG * dt);
  ball.vel.x *= airFactor;
  ball.vel.z *= airFactor;
  if (ball.pos.y > BALL_RADIUS + 0.02) {
    ball.vel.y *= Math.exp(-AIR_DRAG * 0.5 * dt);
    if (ball.topSpin) {
      const hAir = Math.hypot(ball.vel.x, ball.vel.z);
      if (hAir > 2.5) {
        ball.vel.y -= ball.topSpin * Math.min(1, hAir / 15) * dt;
        ball.topSpin *= Math.exp(-FEEL_TUNING.CURVE_DECAY * 0.85 * dt);
        if (Math.abs(ball.topSpin) < 0.05) ball.topSpin = 0;
      } else {
        ball.topSpin = 0;
      }
    }
  }

  // Side-spin curl: lateral acceleration perpendicular to horizontal travel, decaying
  if (ball.curve) {
    applyCurve(ball, dt);
  }

  // Integrate position
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;
}

/**
 * Steps 3D ball physics with sub-stepping for fast shots.
 * Returns { goalScored: 'red' | 'blue' | null, outOfBounds: { type, team, pos } | null, events: [] }
 */
// gravityScale: ROZWAŁKA's KSIĘŻYCOWA KLATKA (mayhem.js 'moon' crate) floats the free ball; 1 everywhere else
export function stepBallPhysics(ball, dt, { checkRules = true, owner = null, cage = null, gravityScale = 1, divots = null } = {}) {
  const result = {
    goalScored: null,
    outOfBounds: null,
    events: [],
  };

  if (ball.pickupCooldown > 0) {
    ball.pickupCooldown = Math.max(0, ball.pickupCooldown - dt);
    if (ball.pickupCooldown === 0) ball.pickupIgnoreId = null;
  }
  if (ball.reservedTimer > 0) {
    ball.reservedTimer = Math.max(0, ball.reservedTimer - dt);
    if (ball.reservedTimer === 0) {
      ball.reservedFor = null;
      ball.reservedAlt = null;
    }
  }
  if (ball.postHitCooldown > 0) {
    ball.postHitCooldown = Math.max(0, ball.postHitCooldown - dt);
  }

  // Controlled ball follows smooth dribbling magnetism
  if (owner) {
    ball.curve = 0;
    ball.topSpin = 0;
    ball.landCheck = 0;
    if (touchesOn(ball, owner)) {
      const r = stepDribbleTouch(ball, owner, dt, {
        friction: GROUND_FRICTION * WX.friction, coulomb: GROUND_COULOMB * WX.coulomb,
        halfLen: PITCH.HALF_LENGTH, halfWid: PITCH.HALF_WIDTH, radius: BALL_RADIUS,
      });
      if (r) result.dribble = r; // 'touch' | 'lost' (matchEngine.js)
    } else updateDribbleMagnetism(ball, owner, dt);
    if (cage) cage(ball, ball.pos.x, ball.pos.y, ball.pos.z, dt, result.events);
  } else {
    ball.touchOwner = null;
    // Sub-step free ball so screaming shots cannot tunnel through goalposts or nets
    const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const steps = speed > 34 ? 3 : speed > 18 ? 2 : 1;
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      const prevX = ball.pos.x;
      const prevY = ball.pos.y;
      const prevZ = ball.pos.z;

      advanceFlight(ball, subDt, gravityScale);

      // Ground bounce & rolling friction (speed-dependent restitution + wet skid / dry grip + spin bite)
      if (ball.pos.y <= BALL_RADIUS) {
        ball.pos.y = BALL_RADIUS;
        // ZIMOWA MURAWA (winterPitch.js): on a patch of ice the ball barely slows and skids on through a bounce
        const grip = WINTER_SURFACE.on ? winterGrip(ball.pos.x, ball.pos.z, GRIP) : null;
        if (ball.vel.y < -1.15) {
          const impactVy = -ball.vel.y;
          // (ball.bouncy: ROZWAŁKA's KAUCZUK crate, mayhem.js)
          const restit = ball.bouncy > 0 ? ball.bouncy : clamp(BOUNCE_RESTITUTION - Math.max(0, impactVy - 8) * 0.006, 0.45, 0.58);
          ball.vel.y = impactVy * restit * WX.bounce;
          // Tangential turf grip: dry grass slows slightly, wet rain skids faster, snow digs in
          let skidMult = ball.bouncy > 0 ? 0.985 : WX.kind === 'rain' ? 1.02 : 0.945 * WX.skid; // (a bouncy ball keeps its pace)
          if (grip?.skid) skidMult += (WINTER_TUNING.ICE_SKID - skidMult) * grip.skid;
          const frost = FROST_SURFACE.on && !(ball.bouncy > 0); // MROŹNA MURAWA (winterPitch.js): the frozen pitch
          if (frost) skidMult = FROST_TUNING.SKID;
          const hPre = Math.hypot(ball.vel.x, ball.vel.z);
          const spinBite = ball.topSpin && hPre > 1.5 ? 1 + clamp(ball.topSpin * 0.022, -0.14, 0.14) : 1;
          ball.vel.x *= skidMult * spinBite;
          ball.vel.z *= skidMult * spinBite;
          // Side-spin kicks laterally off the turf on bounce
          if (Math.abs(ball.curve) > 0.4 && hPre > 2.5) {
            const kick = clamp(ball.curve * 0.16, -2.0, 2.0);
            const ox = ball.vel.x;
            ball.vel.x += (ball.vel.z / hPre) * kick;
            ball.vel.z += (-ox / hPre) * kick;
          }
          if (frost) frostBounce(ball, impactVy); // (higher off the hard ground; a frozen bump now and then)
          ball.curve *= 0.45;
          ball.curveRise = 0; // (the turf takes the late bite out of it)
          ball.topSpin *= 0.4;
          ball.skim = false; // (a bounce: no longer skidding along the turf)
          if (ball.landCheck > 0) {
            // backspin bites on the first bounce: the ball checks up for the runner
            ball.vel.x *= ball.landCheck;
            ball.vel.z *= ball.landCheck;
            ball.landCheck = 0;
          }
        } else {
          ball.vel.y = 0;
          if (ball.topSpin) ball.topSpin *= Math.exp(-5 * subDt);
        }

        if (ball.skim && (ball.ownerId || Math.hypot(ball.vel.x, ball.vel.z) < SKIM_MIN_SPEED)) ball.skim = false;
        const groundFactor = Math.exp(-GROUND_FRICTION * WX.friction * (grip ? grip.friction : 1) * (FROST_SURFACE.on ? FROST_TUNING.FRICTION : 1) * (ball.skim ? SKIM_FRICTION_K : 1) * subDt);
        ball.vel.x *= groundFactor;
        ball.vel.z *= groundFactor;

        const hSpeed = Math.hypot(ball.vel.x, ball.vel.z);
        if (ball.skim) {
          // (skidding: no constant drag)
        } else if (hSpeed > 0.001) {
          const drop = Math.min(hSpeed, GROUND_COULOMB * WX.coulomb * (grip ? grip.coulomb : 1) * (FROST_SURFACE.on ? FROST_TUNING.COULOMB : 1) * subDt);
          const scale = (hSpeed - drop) / hSpeed;
          ball.vel.x *= scale;
          ball.vel.z *= scale;
        } else {
          ball.vel.x = 0;
          ball.vel.z = 0;
        }
      }

      // KĘPKI MURAWY (divots.js): a tuft torn up by a slide, clipped low: off at an angle and up (a rykoszet)
      if (divots?.length) {
        const hit = divotRicochet(ball, divots, subDt);
        if (hit) {
          const d = hit.divot;
          result.events.push({ type: 'divot_hit', id: d.id, x: d.x, z: d.z, turn: hit.turn, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } });
        }
      }

      // Goalposts, crossbar & nets
      collideGoalFramesAndNets(ball, prevX, prevZ, prevY, result.events);
      // ROZWAŁKA (mayhem.js mayhemCage): glass on the lines, a brick wall in each goal, scorched ground
      if (cage) cage(ball, prevX, prevY, prevZ, subDt, result.events);

      // Keep stadium containment so out-of-bounds balls never fly into infinity
      const maxOuterX = PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH + 3.0;
      const maxOuterZ = PITCH.HALF_WIDTH + 3.5;
      if (Math.abs(ball.pos.x) > maxOuterX) {
        ball.pos.x = Math.sign(ball.pos.x) * maxOuterX;
        ball.vel.x *= -0.25;
      }
      if (Math.abs(ball.pos.z) > maxOuterZ) {
        ball.pos.z = Math.sign(ball.pos.z) * maxOuterZ;
        ball.vel.z *= -0.25;
      }
    }

    // Clear shot-in-flight flag once ball slows down on ground
    const horizSpeed = Math.hypot(ball.vel.x, ball.vel.z);
    if (ball.shotInFlight && horizSpeed < 4.5 && ball.pos.y <= BALL_RADIUS + 0.08) {
      ball.shotInFlight = false;
      ball.shotTeam = null;
    }
  }

  // Final NaN guard
  ball.pos.x = sanitizeNum(ball.pos.x, 0);
  ball.pos.y = Math.max(BALL_RADIUS, sanitizeNum(ball.pos.y, BALL_RADIUS));
  ball.pos.z = sanitizeNum(ball.pos.z, 0);
  ball.vel.x = sanitizeNum(ball.vel.x, 0);
  ball.vel.y = sanitizeNum(ball.vel.y, 0);
  ball.vel.z = sanitizeNum(ball.vel.z, 0);

  if (!checkRules) return result;

  // Goal detection (ball crossed completely inside either goal mouth)
  const goalThresholdX = PITCH.HALF_LENGTH + BALL_RADIUS * 0.55;
  const inMouthZ = Math.abs(ball.pos.z) < PITCH.GOAL_HALF_WIDTH - BALL_RADIUS * 0.18;
  const inMouthY = ball.pos.y < PITCH.GOAL_HEIGHT - BALL_RADIUS * 0.12;

  if (inMouthZ && inMouthY) {
    // Credited to the team attacking that end (1st half: red -> +X; ends swap at half time, see sides.js)
    if (ball.pos.x > goalThresholdX) {
      result.goalScored = teamAttackingEnd(1);
      return result;
    }
    if (ball.pos.x < -goalThresholdX) {
      result.goalScored = teamAttackingEnd(-1);
      return result;
    }
  }

  // Near-miss detection on shots flying just wide or just over the crossbar
  if (
    ball.shotInFlight &&
    !ball.nearMissReported &&
    Math.abs(ball.pos.x) > PITCH.HALF_LENGTH + 0.25
  ) {
    const attackingRight = ball.shotTeam === teamAttackingEnd(1) && ball.pos.x > PITCH.HALF_LENGTH;
    const attackingLeft = ball.shotTeam === teamAttackingEnd(-1) && ball.pos.x < -PITCH.HALF_LENGTH;
    if (attackingRight || attackingLeft) {
      const justWide =
        Math.abs(ball.pos.z) >= PITCH.GOAL_HALF_WIDTH - 0.1 &&
        Math.abs(ball.pos.z) <= PITCH.GOAL_HALF_WIDTH + 2.2 &&
        ball.pos.y <= PITCH.GOAL_HEIGHT + 1.4;
      const justOver =
        Math.abs(ball.pos.z) <= PITCH.GOAL_HALF_WIDTH + 1.2 &&
        ball.pos.y >= PITCH.GOAL_HEIGHT - 0.1 &&
        ball.pos.y <= PITCH.GOAL_HEIGHT + 1.8;
      if (justWide || justOver) {
        ball.nearMissReported = true;
        result.events.push({
          type: 'near_miss',
          team: ball.shotTeam,
          pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
        });
      }
    }
  }

  // Out-of-bounds detection: sidelines -> throw-in; endlines -> corner / goal kick
  const sideOutZ = PITCH.HALF_WIDTH + BALL_RADIUS * 0.7;
  if (Math.abs(ball.pos.z) > sideOutZ) {
    const sideSign = Math.sign(ball.pos.z);
    const awardTeam = ball.lastTouchTeam === 'red' ? 'blue' : 'red';
    result.outOfBounds = {
      type: 'throw_in',
      team: awardTeam,
      pos: {
        x: clamp(ball.pos.x, -PITCH.HALF_LENGTH + 1.8, PITCH.HALF_LENGTH - 1.8),
        y: BALL_RADIUS,
        z: sideSign * (PITCH.HALF_WIDTH - 0.65),
      },
    };
    return result;
  }

  const endOutX = PITCH.HALF_LENGTH + BALL_RADIUS * 0.75;
  if (Math.abs(ball.pos.x) > endOutX && !inMouthZ) {
    const endSign = Math.sign(ball.pos.x); // 1st half: -1 = Red endline, +1 = Blue endline (swapped in the 2nd)
    const defendingTeam = teamDefendingEnd(endSign);
    const attackingTeam = teamAttackingEnd(endSign);

    if (ball.lastTouchTeam === defendingTeam) {
      // Corner kick for attacking team
      const cornerZSign = ball.pos.z >= 0 ? 1 : -1;
      result.outOfBounds = {
        type: 'corner',
        team: attackingTeam,
        pos: {
          x: endSign * (PITCH.HALF_LENGTH - 0.9),
          y: BALL_RADIUS,
          z: cornerZSign * (PITCH.HALF_WIDTH - 0.9),
        },
      };
    } else {
      // Goal kick for defending team
      result.outOfBounds = {
        type: 'goal_kick',
        team: defendingTeam,
        pos: {
          x: endSign * (PITCH.HALF_LENGTH - 3.8),
          y: BALL_RADIUS,
          z: clamp(ball.pos.z * 0.35, -3.5, 3.5),
        },
      };
    }
    return result;
  }

  // Ball flew over the crossbar above the goal mouth
  if (Math.abs(ball.pos.x) > endOutX && inMouthZ && !inMouthY) {
    const endSign = Math.sign(ball.pos.x);
    const defendingTeam = teamDefendingEnd(endSign);
    const attackingTeam = teamAttackingEnd(endSign);

    if (ball.lastTouchTeam === defendingTeam) {
      const cornerZSign = ball.pos.z >= 0 ? 1 : -1;
      result.outOfBounds = {
        type: 'corner',
        team: attackingTeam,
        pos: {
          x: endSign * (PITCH.HALF_LENGTH - 0.9),
          y: BALL_RADIUS,
          z: cornerZSign * (PITCH.HALF_WIDTH - 0.9),
        },
      };
    } else {
      result.outOfBounds = {
        type: 'goal_kick',
        team: defendingTeam,
        pos: {
          x: endSign * (PITCH.HALF_LENGTH - 3.8),
          y: BALL_RADIUS,
          z: clamp(ball.pos.z * 0.25, -3.0, 3.0),
        },
      };
    }
  }

  return result;
}

// Effective resistance along the line of contact. Planted feet and a shield
// with the opponent behind the hips give leverage. An exposed ball offers none.
function contactMass(p, nx, nz, duel) {
  if (p.mayhemGiant) return 40;
  const base = 0.86 + clamp(((p.stats?.def ?? 70) - 55) / 40, 0, 1) * 0.28;
  if (!duel) return base;
  const front = Math.sin(p.yaw || 0) * nx + Math.cos(p.yaw || 0) * nz;
  const side = 1 - front * front;
  const planted = 1 - clamp(Math.hypot(p.vel.x, p.vel.z) / 9, 0, 1);
  const brace = p.shield && p.hasBall ? (p.shieldBrace ?? 1) * clamp(0.55 - front, 0, 1) : 0;
  const balance = 0.78 + 0.22 * clamp(p.stamina ?? 1, 0, 1);
  return base * balance * (1 + 0.18 * side + 0.22 * planted + 0.85 * brace);
}

/**
 * Resolves physical mass-weighted circle-circle collisions between all players (position separation
 * plus damped normal momentum transfer on rival collisions) and keeps them within pitch bounds.
 */
export function resolvePlayerCollisions(players) {
  const minDist = PLAYER_RADIUS * 1.82;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    // (KROKODYL ZA MUREM, setPieces.js: lying on the grass behind the wall, out of the shoving: stepped over)
    if (a.croc) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (b.croc) continue;
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDistSq) {
        const dist = Math.sqrt(distSq);
        // Coincident centres need a normal, but the overlap is still the full diameter.
        const nx = dist > 1e-6 ? dx / dist : (i + j) % 2 ? -1 : 1;
        const nz = dist > 1e-6 ? dz / dist : 0;
        const overlap = minDist - dist;
        const locked = a.tackleTimer > 0 || b.tackleTimer > 0 || a.diveTimer > 0 || b.diveTimer > 0 || a.aerial || b.aerial;
        const rivals = a.team !== b.team;
        const duel = rivals && !locked && !a.mayhemGiant && !b.mayhemGiant;
        const massA = contactMass(a, nx, nz, duel);
        const massB = contactMass(b, -nx, -nz, duel);
        const shareA = massB / (massA + massB);
        const shareB = 1 - shareA;

        a.pos.x -= nx * overlap * shareA;
        a.pos.z -= nz * overlap * shareA;
        b.pos.x += nx * overlap * shareB;
        b.pos.z += nz * overlap * shareB;

        // Momentum transfer along the contact normal so sprinting rivals actually jostle instead of ghosting
        if (!locked) {
          const rvx = (b.vel?.x || 0) - (a.vel?.x || 0);
          const rvz = (b.vel?.z || 0) - (a.vel?.z || 0);
          const vn = rvx * nx + rvz * nz;
          if (vn < (duel ? -0.02 : -0.5)) {
            // Absorb a sustained push. Only a fast impact rebounds. Friction
            // opposes sliding past each other and is capped by the normal impulse.
            const impulse = -vn * (duel ? 1 + 0.1 * clamp((-vn - 4) / 7, 0, 1) : rivals ? 0.986 : 0.35);
            const slip = rvz * nx - rvx * nz;
            const friction = duel ? clamp(-slip * 0.32, -0.24 * impulse, 0.24 * impulse) : 0;
            const ix = nx * impulse - nz * friction;
            const iz = nz * impulse + nx * friction;
            a.vel.x -= ix * shareA;
            a.vel.z -= iz * shareA;
            b.vel.x += ix * shareB;
            b.vel.z += iz * shareB;
            a.speed = Math.hypot(a.vel.x, a.vel.z);
            b.speed = Math.hypot(b.vel.x, b.vel.z);
          }
        }
      }
    }
  }

  // Clamp players neatly to field envelope (allowing slight touchline runout)
  const maxX = PITCH.HALF_LENGTH + 0.65;
  const maxZ = PITCH.HALF_WIDTH + 0.75;
  for (const p of players) {
    // (boundsPad: a corner taker waits for his run-up further off the pitch, setPieces.js)
    const pad = p.boundsPad > 0 ? p.boundsPad : 0;
    p.pos.x = clamp(p.pos.x, -maxX - pad, maxX + pad);
    p.pos.y = 0;
    p.pos.z = clamp(p.pos.z, -maxZ - pad, maxZ + pad);
    p.vel.x = sanitizeNum(p.vel.x, 0);
    p.vel.y = 0;
    p.vel.z = sanitizeNum(p.vel.z, 0);
    if (!Number.isFinite(p.yaw)) p.yaw = forwardYaw(p.team);
  }
}

/**
 * Computes ballistic launch vector from origin to target point with specified peak loft Vy.
 * Guarantees crisp, accurate lobbed passes & crosses that land right in the target's stride.
 */
export function computeLobVelocity(fromX, fromZ, toX, toZ, loftVy = 10.5) {
  const vy = clamp(loftVy, 6.5, 14.0);
  const flightTime = Math.max(0.45, (2 * vy) / Math.abs(GRAVITY));
  // Compensate gently for air drag during flight
  const dragBoost = 1 + AIR_DRAG * flightTime * 0.42;
  const vx = ((toX - fromX) / flightTime) * dragBoost;
  const vz = ((toZ - fromZ) / flightTime) * dragBoost;

  // Cap horizontal speed to realistic football loft
  const hSpeed = Math.hypot(vx, vz);
  const maxH = 26.5;
  if (hSpeed > maxH) {
    const scale = maxH / hSpeed;
    return { vx: vx * scale, vy, vz: vz * scale };
  }
  return { vx, vy, vz };
}

/** A late-bending curler of this strength (lateral accel u/s^2, signed) struck at hSpeed: launchBall's { curve, curveRise }. */
export function lateCurl(amount, hSpeed) {
  const k = clamp(hSpeed / FEEL_TUNING.LATE_CURL_SPEED, 0.65, 1.1);
  return {
    curve: amount * FEEL_TUNING.LATE_CURL_START * k * k,
    curveRise: Math.abs(amount) * FEEL_TUNING.LATE_CURL_RISE * k * k * k,
  };
}

/** The side-spin one step on: a late curler (rise > 0) bites harder as it flies, any other one dies away. */
export function stepCurve(curve, rise, dt) {
  if (rise > 0) return Math.sign(curve) * Math.min(Math.abs(curve) + rise * dt, FEEL_TUNING.LATE_CURL_MAX);
  return curve * Math.exp(-FEEL_TUNING.CURVE_DECAY * dt);
}

function applyCurve(ball, dt) {
  const h = Math.hypot(ball.vel.x, ball.vel.z);
  if (h < 3.0) {
    ball.curve = 0;
    return;
  }
  // Left-perpendicular of travel direction (rotate +90deg around Y): (vz, -vx)/h
  const px = ball.vel.z / h;
  const pz = -ball.vel.x / h;
  ball.vel.x += px * ball.curve * dt;
  ball.vel.z += pz * ball.curve * dt;
  ball.curve = stepCurve(ball.curve, ball.curveRise || 0, dt);
  if (Math.abs(ball.curve) < 0.05) ball.curve = 0;
}

/**
 * Predicts where a free ball crosses the vertical plane x = planeX (same integrator as stepBallPhysics,
 * without goal frames/players). curveScale < 1 models a keeper misreading the bend.
 * Returns { t, x, y, z, speed } or null if it does not get there within maxT.
 */
export function predictBallCrossing(ball, planeX, maxT = 1.6, { curveScale = 1, step = 1 / 120 } = {}) {
  let x = ball.pos.x;
  let y = ball.pos.y;
  let z = ball.pos.z;
  let vx = ball.vel.x;
  let vy = ball.vel.y;
  let vz = ball.vel.z;
  let curve = (ball.curve || 0) * curveScale;
  let rise = (ball.curveRise || 0) * curveScale;
  let topSpin = ball.topSpin || 0;
  let skim = Boolean(ball.skim); // PŁASKI STRZAŁ POD MUREM: skidding along the grass
  const side = Math.sign(planeX - x) || 1;
  if (vx * side <= 0.5) return null;
  const air = Math.exp(-AIR_DRAG * step);
  const airY = Math.exp(-AIR_DRAG * 0.5 * step);
  const topDecay = Math.exp(-FEEL_TUNING.CURVE_DECAY * 0.85 * step);
  for (let t = 0; t < maxT; t += step) {
    vy += GRAVITY * step;
    vx *= air;
    vz *= air;
    if (y > BALL_RADIUS + 0.02) {
      vy *= airY;
      if (topSpin) {
        const hAir = Math.hypot(vx, vz);
        if (hAir > 2.5) {
          vy -= topSpin * Math.min(1, hAir / 15) * step;
          topSpin *= topDecay;
          if (Math.abs(topSpin) < 0.05) topSpin = 0;
        } else {
          topSpin = 0;
        }
      }
    }
    if (curve) {
      const h = Math.hypot(vx, vz);
      if (h > 3) {
        const ox = vx;
        vx += (vz / h) * curve * step;
        vz += (-ox / h) * curve * step;
        curve = stepCurve(curve, rise, step);
      }
    }
    const nx = x + vx * step;
    const ny = y + vy * step;
    const nz = z + vz * step;
    if ((nx - planeX) * side >= 0) {
      const f = Math.abs(vx) > 1e-4 ? (planeX - x) / (nx - x) : 0;
      return {
        t: t + step * f,
        x: planeX,
        y: Math.max(BALL_RADIUS, y + (ny - y) * f),
        z: z + (nz - z) * f,
        speed: Math.hypot(vx, vy, vz),
      };
    }
    x = nx;
    y = ny;
    z = nz;
    if (y <= BALL_RADIUS) {
      y = BALL_RADIUS;
      if (vy < -1.15) {
        const impactVy = -vy;
        const restit = ball.bouncy > 0 ? ball.bouncy : clamp(BOUNCE_RESTITUTION - Math.max(0, impactVy - 8) * 0.006, 0.45, 0.58);
        vy = impactVy * restit * WX.bounce;
        const frost = FROST_SURFACE.on && !(ball.bouncy > 0); // (MROŹNA MURAWA: as the ball's own, without the bumps)
        if (frost) vy = Math.min(vy * FROST_TUNING.BOUNCE, impactVy * FROST_TUNING.BOUNCE_MAX);
        const skidMult = frost ? FROST_TUNING.SKID : ball.bouncy > 0 ? 0.985 : WX.kind === 'rain' ? 1.02 : 0.945 * WX.skid; // (a bouncy ball keeps its pace)
        const hPre = Math.hypot(vx, vz);
        const spinBite = topSpin && hPre > 1.5 ? 1 + clamp(topSpin * 0.022, -0.14, 0.14) : 1;
        vx *= skidMult * spinBite;
        vz *= skidMult * spinBite;
        if (Math.abs(curve) > 0.4 && hPre > 2.5) {
          const kick = clamp(curve * 0.16, -2.0, 2.0);
          const ox = vx;
          vx += (vz / hPre) * kick;
          vz += (-ox / hPre) * kick;
        }
        curve *= 0.45;
        rise = 0;
        topSpin *= 0.4;
        skim = false;
      } else {
        vy = 0;
      }
      if (skim && Math.hypot(vx, vz) < SKIM_MIN_SPEED) skim = false;
      const g = Math.exp(-GROUND_FRICTION * WX.friction * (FROST_SURFACE.on ? FROST_TUNING.FRICTION : 1) * (skim ? SKIM_FRICTION_K : 1) * step);
      vx *= g;
      vz *= g;
    }
    if (vx * side <= 0.5) return null;
  }
  return null;
}

/**
 * Closest distance between segments P0-P1 and Q0-Q1 (3D). Returns { dist, s, t } with s,t in [0,1].
 */
export function segmentSegmentDistance(p0, p1, q0, q1) {
  const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
  const vx = q1.x - q0.x, vy = q1.y - q0.y, vz = q1.z - q0.z;
  const wx = p0.x - q0.x, wy = p0.y - q0.y, wz = p0.z - q0.z;
  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  let s;
  let t;
  if (a < 1e-9 && c < 1e-9) {
    s = 0;
    t = 0;
  } else if (a < 1e-9) {
    s = 0;
    t = clamp(e / c, 0, 1);
  } else if (c < 1e-9) {
    t = 0;
    s = clamp(-d / a, 0, 1);
  } else {
    s = D > 1e-9 ? clamp((b * e - c * d) / D, 0, 1) : 0;
    t = (b * s + e) / c;
    if (t < 0) {
      t = 0;
      s = clamp(-d / a, 0, 1);
    } else if (t > 1) {
      t = 1;
      s = clamp((b - d) / a, 0, 1);
    }
  }
  const dx = wx + ux * s - vx * t;
  const dy = wy + uy * s - vy * t;
  const dz = wz + uz * s - vz * t;
  return { dist: Math.hypot(dx, dy, dz), s, t };
}
