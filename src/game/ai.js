// Smart 6v6 Football AI:
// - Goalkeepers (Red & Blue): track ball Z along goal arc, narrow 1v1 angles, dive on incoming shots,
//   hold ball ~0.8s and distribute safely to an open defender/midfielder!
// - Outfield Red Teammates (5 AI): make dynamic overlapping runs into open lanes when Red attacks,
//   keep clean passing spacing, and drop into solid defensive shape when Blue attacks.
// - Outfield Blue Opponents (6 AI): strict anti-clumping role system (ONLY 1 closest defender presses
//   ball carrier while 1 covers and others mark), progressive passing upfield, dribbling around tackles,
//   and accurate shooting inside range scaled by difficulty!

import { PITCH, BALL_RADIUS, FORMATIONS_6V6, MATCH_TIMINGS, GK_TUNING, SHOT_TUNING, SHOT_STYLE_TUNING } from './constants.js';
import { clamp, GRAVITY, predictBallCrossing } from './physics.js';
import { attackDir as teamAttackDir, ownGoalX, oppGoalX as teamOppGoalX, mirrorSpot } from './sides.js';
import { WEATHER_RULES } from './weatherRules.js';

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(current, target, factor) {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * clamp(factor, 0, 1));
}

export function yawFromDir(dx, dz, fallback = 0) {
  if (Math.hypot(dx, dz) < 1e-4) return fallback;
  return Math.atan2(dx, dz);
}

// Minimum perpendicular distance from point (px, pz) to segment AB
function distPointToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/**
 * Finds the best teammate to pass to given a desired aim direction (aimX, aimZ).
 * Used both for Red user passing (+ live pass-target indicator) and AI passing.
 */
export function findBestPassTarget(
  passer,
  teammates,
  opponents,
  aimX,
  aimZ,
  { allowGK = false, preferForward = false, isLob = false, minDist = 3.2, maxDist = 38.0 } = {}
) {
  const aimLen = Math.hypot(aimX, aimZ);
  const dirX = aimLen > 1e-4 ? aimX / aimLen : Math.sin(passer.yaw);
  const dirZ = aimLen > 1e-4 ? aimZ / aimLen : Math.cos(passer.yaw);
  const attackDir = teamAttackDir(passer.team);

  let best = null;
  let bestScore = -Infinity;

  for (const mate of teammates) {
    if (mate.id === passer.id) continue;
    if (mate.isGK && !allowGK) continue;

    const dx = mate.pos.x - passer.pos.x;
    const dz = mate.pos.z - passer.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist || dist > maxDist) continue;

    const nx = dx / dist;
    const nz = dz / dist;
    const dot = nx * dirX + nz * dirZ;

    // For directional ground/lob passes, strongly prefer teammates in facing/stick cone
    if (!preferForward && dot < -0.25 && teammates.length > 2) continue;

    // Angle alignment score
    let score = dot * 42;

    // Ideal pass distance sweet spot
    const idealDist = isLob ? 19.0 : 12.5;
    score -= Math.abs(dist - idealDist) * 0.75;

    // Forward progression bonus
    const forwardGain = (mate.pos.x - passer.pos.x) * attackDir;
    if (preferForward) {
      score += forwardGain * 1.45;
    } else if (isLob) {
      score += forwardGain * 0.9;
    } else {
      score += forwardGain * 0.25;
    }

    // Penalize heavily marked receivers or clogged passing lanes (less penalty for lobbed passes!)
    let laneRisk = 0;
    let markerRisk = 0;
    for (const opp of opponents) {
      const dLane = distPointToSegment(
        opp.pos.x,
        opp.pos.z,
        passer.pos.x,
        passer.pos.z,
        mate.pos.x,
        mate.pos.z
      );
      if (dLane < 2.2) {
        laneRisk += (2.2 - dLane) * (isLob ? 4.0 : 13.5);
      }
      const dMate = Math.hypot(opp.pos.x - mate.pos.x, opp.pos.z - mate.pos.z);
      if (dMate < 3.4) {
        markerRisk += (3.4 - dMate) * 5.2;
      }
    }
    score -= laneRisk + markerRisk;

    // Slight penalty for passing back to GK unless intentional
    if (mate.isGK) score -= 18;

    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }

  // Fallback: if strict cone eliminated everyone, pick closest open outfield teammate
  if (!best) {
    let fallbackDist = Infinity;
    for (const mate of teammates) {
      if (mate.id === passer.id || (mate.isGK && !allowGK)) continue;
      const d = Math.hypot(mate.pos.x - passer.pos.x, mate.pos.z - passer.pos.z);
      if (d < fallbackDist) {
        fallbackDist = d;
        best = mate;
      }
    }
  }

  return best;
}

/**
 * Smoothly moves a player toward a world target with realistic acceleration, sprint stamina, and crisp facing.
 */
export function movePlayerToward(
  player,
  targetX,
  targetZ,
  dt,
  {
    sprint = false,
    speedMult = 1.0,
    arrivalRadius = 0.45,
    facePoint = null,
    isControlled = false,
  } = {}
) {
  const dx = targetX - player.pos.x;
  const dz = targetZ - player.pos.z;
  const dist = Math.hypot(dx, dz);

  // Stamina hysteresis so sprint never stutters on 0
  if (player.stamina <= 0.02) {
    player.sprintExhausted = true;
  } else if (player.stamina >= 0.16) {
    player.sprintExhausted = false;
  }

  const canSprint = sprint && !player.sprintExhausted && player.stamina > 0.02 && dist > arrivalRadius * 1.4;

  // Base speeds calibrated to 60x38 pitch + player pace stat (60..95)
  const paceNorm = clamp((player.stats.pac - 60) / 35, 0, 1);
  const jogSpeed = (7.6 + paceNorm * 1.35) * speedMult;
  const sprintSpeed = (11.1 + paceNorm * 1.85) * speedMult;
  // Running with the ball is slower than without it (more so flat-out) so defenders can recover
  const dribbleFactor = player.hasBall ? (canSprint ? 0.86 : 0.92) : 1.0;

  let desiredVx = 0;
  let desiredVz = 0;
  let isSprintingNow = false;

  if (dist > arrivalRadius) {
    const nx = dx / dist;
    const nz = dz / dist;
    const slowDown = dist < arrivalRadius * 3.0 ? clamp(dist / (arrivalRadius * 3.0), 0.3, 1.0) : 1.0;
    const maxSpeed = (canSprint ? sprintSpeed : jogSpeed) * dribbleFactor * slowDown;
    desiredVx = nx * maxSpeed;
    desiredVz = nz * maxSpeed;
    isSprintingNow = canSprint && slowDown > 0.72;
  }

  // Responsive arcade-sim acceleration
  const accel = (isControlled ? 38.0 : 28.0) * WEATHER_RULES.accel; // snow: slower to get going
  const blend = 1 - Math.exp(-accel * dt * 0.45);
  player.vel.x += (desiredVx - player.vel.x) * blend;
  player.vel.z += (desiredVz - player.vel.z) * blend;

  // Integrate position
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.speed = Math.hypot(player.vel.x, player.vel.z);

  // Stamina drain / recovery
  if (isSprintingNow && player.speed > jogSpeed * 0.95) {
    const drain = isControlled ? 0.23 : 0.18;
    player.stamina = clamp(player.stamina - drain * dt, 0, 1);
  } else {
    const regen = player.speed < 0.8 ? 0.31 : isControlled ? 0.21 : 0.27;
    player.stamina = clamp(player.stamina + regen * dt, 0, 1);
  }

  // Smooth facing orientation
  if (facePoint && player.speed < 2.2) {
    const fy = yawFromDir(facePoint.x - player.pos.x, facePoint.z - player.pos.z, player.yaw);
    player.yaw = lerpAngle(player.yaw, fy, 1 - Math.exp(-12 * dt));
  } else if (player.speed > 0.35) {
    const moveYaw = yawFromDir(player.vel.x, player.vel.z, player.yaw);
    player.yaw = lerpAngle(player.yaw, moveYaw, 1 - Math.exp(-15 * dt));
  } else if (facePoint) {
    const fy = yawFromDir(facePoint.x - player.pos.x, facePoint.z - player.pos.z, player.yaw);
    player.yaw = lerpAngle(player.yaw, fy, 1 - Math.exp(-10 * dt));
  }

  // Animation state (unless overridden by kick/tackle/dive/celebrate)
  if (player.kickTimer <= 0 && player.tackleTimer <= 0 && player.diveTimer <= 0) {
    if (player.speed < 0.55) {
      player.animState = 'idle';
    } else if (isSprintingNow && player.speed > jogSpeed * 0.96) {
      player.animState = 'sprint';
    } else {
      player.animState = 'run';
    }
  }
}

/**
 * Assigns non-overlapping tactical roles for AI players once per frame so teams NEVER clump!
 */
export function assignTeamAIRoles(players, ball, controlledId) {
  const redOutfield = [];
  const blueOutfield = [];

  for (const p of players) {
    if (p.isGK) continue;
    if (p.team === 'red') redOutfield.push(p);
    else blueOutfield.push(p);
  }

  const distToBall = (p) => Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z);

  blueOutfield.sort((a, b) => distToBall(a) - distToBall(b));
  const bluePresserId = blueOutfield[0]?.id || null;
  const blueCoverId = blueOutfield[1]?.id || null;

  // Among non-controlled Red outfielders, designate at most one nearby helper to chase loose ball / press
  const redNonControlled = redOutfield
    .filter((p) => p.id !== controlledId)
    .sort((a, b) => distToBall(a) - distToBall(b));
  const redClosestAiId = redNonControlled[0]?.id || null;

  return {
    bluePresserId,
    blueCoverId,
    redClosestAiId,
  };
}

/**
 * Normalized keeper quality 0..1 from the roster gk stat plus the difficulty bonus.
 */
export function gkSkillNorm(gk, difficulty) {
  const base = clamp((gk.stats.gk - 65) / 30, 0, 1);
  const bonus = gk.team === 'blue' ? difficulty?.gkSkillBonus ?? 0 : difficulty?.redGkSkillBonus ?? 0;
  return clamp(base + bonus, 0, 1);
}

function gaussian() {
  const u = Math.max(1e-6, Math.random());
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Clears every transient keeper action (kickoffs, set pieces). */
export function resetGoalkeeperState(p) {
  p.diveTimer = 0;
  p.diveDir = 0;
  p.gkReactTimer = 0;
  p.trackingShot = false;
  p.gkThreatKey = null;
  p.gkReadErr = 0;
  p.gkDownTimer = 0;
  p.gkDiveElapsed = 0;
  p.gkDiveTheta = 0;
  p.gkDiveLift = 0;
  p.gkDiveKind = null;
  p.gkPose = null;
  p.gkSmotherRolled = false;
}

/**
 * Is the free ball a threat to `gk`'s goal? Returns the predicted goal-line crossing or null.
 */
export function readIncomingThreat(ball, gk, curveScale = 1) {
  if (ball.ownerId !== null) return null;
  const goalX = ownGoalX(gk.team);
  if ((goalX - ball.pos.x) * ball.vel.x <= 0) return null;
  if (Math.abs(ball.vel.x) < 5.5) return null;
  const isEnemyShot = ball.shotInFlight && ball.shotTeam !== gk.team;
  const hSpeed = Math.hypot(ball.vel.x, ball.vel.z);
  if (!isEnemyShot && hSpeed < 14) return null;
  if (Math.abs(ball.pos.x - goalX) > 34) return null;
  const cross = predictBallCrossing(ball, goalX, 1.9, { curveScale });
  if (!cross) return null;
  if (Math.abs(cross.z) > PITCH.GOAL_HALF_WIDTH + 1.2 || cross.y > PITCH.GOAL_HEIGHT + 0.9) return null;
  return cross;
}

// Back-compat helper (old API): incoming shot summary for `team`'s goal
export function predictIncomingShot(ball, team) {
  const fake = { team };
  const c = readIncomingThreat(ball, fake, 1);
  if (!c) return null;
  return {
    time: c.t,
    predZ: c.z,
    predY: c.y,
    targetZ: clamp(c.z, -PITCH.GOAL_HALF_WIDTH + 0.35, PITCH.GOAL_HALF_WIDTH - 0.35),
    speed: c.speed,
  };
}

/** Angle-narrowing set position on the bisector of the posts as seen from the ball. */
export function computeKeeperSetPosition(gk, refX, refZ) {
  const T = GK_TUNING;
  const goalX = ownGoalX(gk.team);
  const fwdX = teamAttackDir(gk.team);
  const hw = PITCH.GOAL_HALF_WIDTH;

  // Ball "in front" of goal (clamp behind-the-line positions)
  const bx = (refX - goalX) * fwdX < 0.6 ? goalX + fwdX * 0.6 : refX;
  const bz = refZ;
  const dist = Math.hypot(bx - goalX, bz);

  // Bisector of the two post directions from the ball
  let u1x = goalX - bx;
  let u1z = -hw - bz;
  let u2x = goalX - bx;
  let u2z = hw - bz;
  const l1 = Math.hypot(u1x, u1z) || 1;
  const l2 = Math.hypot(u2x, u2z) || 1;
  let bxDir = u1x / l1 + u2x / l2;
  let bzDir = u1z / l1 + u2z / l2;
  const bl = Math.hypot(bxDir, bzDir) || 1;
  bxDir /= bl;
  bzDir /= bl;

  const closeness = clamp((26 - dist) / 18, 0, 1);
  const tight = clamp(Math.abs(bz) / Math.max(dist, 0.01), 0, 1); // 0 central .. 1 on the goal line
  let out = (T.OUT_DIST_FAR + (T.OUT_DIST_NEAR - T.OUT_DIST_FAR) * closeness) * (1 - T.OUT_DIST_WIDE_SHRINK * tight);
  out = Math.min(out, Math.max(0.6, Math.abs(bx - goalX) - 1.4));

  const planeX = goalX + fwdX * out;
  let tz = 0;
  if (Math.abs(bxDir) > 1e-3) {
    const sParam = (planeX - bx) / bxDir;
    tz = bz + bzDir * sParam;
  }
  tz = clamp(tz, -(hw - T.POST_INSET), hw - T.POST_INSET);
  return { x: planeX, z: tz };
}

/**
 * Goalkeeper AI for BOTH Red and Blue GKs:
 * angle-narrowing positioning, set position, reaction delay, committed dive / block, 1v1 rush & smother,
 * loose-ball collection and distribution. Ball contact (catch / parry / tip / punch) lives in MatchEngine.
 */
export function updateGoalkeeperAI(gk, ctx, dt) {
  const { ball, players, difficulty, actions, owner } = ctx;
  const T = GK_TUNING;
  const isRed = gk.team === 'red';
  const goalX = ownGoalX(gk.team);
  const fwdX = teamAttackDir(gk.team);
  const teammates = players.filter((p) => p.team === gk.team);
  const opponents = players.filter((p) => p.team !== gk.team);
  const norm = gkSkillNorm(gk, difficulty);
  if (gk.gkDownTimer === undefined) resetGoalkeeperState(gk);

  // 1. Holding the ball after a catch/pickup -> hold briefly then distribute safely
  if (gk.hasBall) {
    gk.diveTimer = 0;
    gk.diveDir = 0;
    gk.gkDownTimer = 0;
    gk.gkPose = 'hold';
    gk.gkHoldTimer = Math.max(0, gk.gkHoldTimer - dt);

    const target = findBestPassTarget(gk, teammates, opponents, fwdX, 0, {
      allowGK: false,
      preferForward: true,
      minDist: 6.0,
      maxDist: 36.0,
    });

    const holdX = goalX + fwdX * 3.4;
    const holdZ = clamp(gk.pos.z * 0.5, -2.5, 2.5);
    movePlayerToward(gk, holdX, holdZ, dt, {
      sprint: false,
      speedMult: 0.65,
      arrivalRadius: 0.4,
      facePoint: target ? target.pos : { x: 0, z: 0 },
    });

    if (gk.gkHoldTimer <= 0) {
      gk.gkPose = null;
      if (target) {
        const distToTarget = Math.hypot(target.pos.x - gk.pos.x, target.pos.z - gk.pos.z);
        const oppClose = opponents.some((o) => Math.hypot(o.pos.x - gk.pos.x, o.pos.z - gk.pos.z) < 8.5);
        if (oppClose && distToTarget > 15) {
          actions.lobPass(gk, target, { isGKDistribution: true });
        } else {
          actions.groundPass(gk, target, { isGKDistribution: true });
        }
      } else {
        actions.clearBall(gk, fwdX, gk.pos.z >= 0 ? 0.25 : -0.25);
      }
    }
    return;
  }

  // 2. Committed dive / smother: ballistic lateral burst, no steering
  if (gk.diveTimer > 0) {
    gk.diveTimer = Math.max(0, gk.diveTimer - dt);
    gk.gkDiveElapsed += dt;
    gk.animState = 'dive';
    gk.pos.x += gk.vel.x * dt;
    gk.pos.z += gk.vel.z * dt;
    const decay = gk.gkDiveKind === 'smother' ? 3.6 : T.DIVE_DECAY;
    gk.vel.x *= Math.exp(-decay * dt);
    gk.vel.z *= Math.exp(-decay * dt);
    // stays between 0.3 and PENALTY_DEPTH in front of his own goal line
    const inX = goalX + fwdX * 0.3;
    const outX = goalX + fwdX * PITCH.PENALTY_DEPTH;
    gk.pos.x = clamp(gk.pos.x, Math.min(inX, outX), Math.max(inX, outX));
    gk.pos.z = clamp(gk.pos.z, -PITCH.GOAL_HALF_WIDTH - 2.2, PITCH.GOAL_HALF_WIDTH + 2.2);
    gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
    if (gk.diveTimer === 0) {
      gk.gkDownTimer = T.DIVE_DOWN_SEC * (gk.gkDiveKind === 'smother' ? 0.75 : 1) * (1.15 - norm * 0.3);
      gk.vel.x = 0;
      gk.vel.z = 0;
      gk.speed = 0;
      gk.gkPose = gk.gkDiveKind === 'smother' ? 'smother' : 'down';
    }
    return;
  }

  // 3. On the grass after a dive -> get up (rebound window for attackers)
  if (gk.gkDownTimer > 0) {
    gk.gkDownTimer = Math.max(0, gk.gkDownTimer - dt);
    gk.animState = 'dive';
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
    if (gk.gkDownTimer === 0) {
      gk.diveDir = 0;
      gk.gkDiveKind = null;
      gk.gkDiveLift = 0;
      gk.gkPose = null;
      gk.animState = 'idle';
    }
    return;
  }

  // 4. Shot stopping: reaction delay -> read -> block or dive
  // a deliberate finesse curler (matchEngine ball.finesseSeq) is read a little late
  const finesseShot = ball.shotInFlight && ball.finesseSeq != null && ball.finesseSeq === ball.shotSeq;
  const curveScale =
    (T.CURVE_READ_MIN + (T.CURVE_READ_MAX - T.CURVE_READ_MIN) * norm) * (finesseShot ? SHOT_STYLE_TUNING.FINESSE_GK_CURVE_READ : 1);
  const threat = readIncomingThreat(ball, gk, curveScale);
  if (threat) {
    const key = ball.shotInFlight ? `s${ball.shotSeq}` : `t${ball.lastTouchPlayerId}`;
    if (gk.gkThreatKey !== key) {
      gk.gkThreatKey = key;
      const reactMult = isRed ? 1 : difficulty?.gkReactionMult ?? 1;
      const unset = Math.hypot(gk.vel.x, gk.vel.z) > T.UNSET_SPEED;
      let react = (T.REACT_SLOW + (T.REACT_FAST - T.REACT_SLOW) * norm) / Math.max(0.5, reactMult);
      if (Math.random() < T.READ_CHANCE_BASE + T.READ_CHANCE_SKILL * norm) react = T.READ_REACT;
      react += (Math.random() * 2 - 1) * T.REACT_JITTER;
      if (unset) react += T.UNSET_REACT_PENALTY;
      if (finesseShot) react += SHOT_STYLE_TUNING.FINESSE_GK_REACT_EXTRA; // the curler from outside the post freezes him
      let err = gaussian() * T.READ_ERROR * (1.15 - 0.75 * norm) * clamp(threat.speed / 35, 0.5, 1.4);
      if (Math.random() < T.MISTAKE_CHANCE * (1.4 - norm)) {
        react += T.MISTAKE_EXTRA_REACT;
        err += (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6);
      }
      gk.gkReactTimer = Math.max(0.05, react);
      gk.gkReadErr = err;
      gk.trackingShot = true;
    }

    if (gk.gkReactTimer > 0) {
      // Set / frozen: weight on toes, eyes on the ball
      gk.gkReactTimer = Math.max(0, gk.gkReactTimer - dt);
      const brake = Math.exp(-7 * dt);
      gk.vel.x *= brake;
      gk.vel.z *= brake;
      gk.pos.x += gk.vel.x * dt;
      gk.pos.z += gk.vel.z * dt;
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.yaw = lerpAngle(gk.yaw, yawFromDir(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z, gk.yaw), 1 - Math.exp(-12 * dt));
      gk.animState = gk.speed > 0.8 ? 'run' : 'idle';
      gk.gkPose = 'set';
      return;
    }

    // Read the ball at my own plane (fall back to goal line if it is already past me)
    let cross = predictBallCrossing(ball, gk.pos.x, 1.7, { curveScale });
    if (!cross) cross = threat;
    const readZ = cross.z + gk.gkReadErr;
    const dz = readZ - gk.pos.z;
    const tLeft = Math.max(0.05, cross.t);

    // a slow lob / chip dropping onto me (still within a stretch of the arms): stand tall and claim it
    const loopingAtMe = cross.y < T.STAND_TOP + 0.9 && Math.hypot(ball.vel.x, ball.vel.z) < 22;
    if (Math.abs(dz) <= T.BLOCK_REACH && (cross.y < T.STAND_TOP - 0.15 || loopingAtMe)) {
      // Ball is (nearly) at me: spread / shuffle into its path
      const vz = clamp(dz / tLeft, -T.BLOCK_SHUFFLE_SPEED, T.BLOCK_SHUFFLE_SPEED);
      gk.vel.x *= Math.exp(-10 * dt);
      gk.vel.z = vz;
      gk.pos.x += gk.vel.x * dt;
      gk.pos.z += gk.vel.z * dt;
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.yaw = lerpAngle(gk.yaw, yawFromDir(fwdX, 0, gk.yaw), 1 - Math.exp(-14 * dt));
      gk.animState = 'idle';
      gk.gkPose = 'block';
      return;
    }

    // Dive: choose stretch angle so the hands meet the ball height, then the lateral burst
    const L = T.BODY_REACH;
    const lift = clamp(cross.y - 1.55, 0, 0.95);
    const cosT = clamp((cross.y - lift - 0.25) / L, Math.cos(1.45), Math.cos(0.68));
    const theta = Math.acos(cosT);
    // Arms are only partly out if the ball arrives before the full stretch
    const stretchAtArrival = 0.3 + 0.7 * clamp(tLeft / T.DIVE_STRETCH_SEC, 0, 1);
    const lateralReach = Math.sin(theta * stretchAtArrival) * L;
    const need = Math.abs(dz) - lateralReach * 0.8;
    const k = T.DIVE_DECAY;
    const vmax = T.DIVE_SPEED_MIN + (T.DIVE_SPEED_MAX - T.DIVE_SPEED_MIN) * norm;
    let v = need > 0 ? (need * k) / (1 - Math.exp(-k * Math.min(tLeft, T.DIVE_DURATION))) : 0;
    // Keepers explode off the mark: never a lazy dive
    v = clamp(v, vmax * 0.5, vmax);

    gk.diveDir = Math.sign(dz) || 1;
    gk.diveTimer = T.DIVE_DURATION;
    gk.gkDiveElapsed = 0;
    gk.gkDiveTheta = theta;
    gk.gkDiveLift = lift;
    gk.gkDiveKind = 'dive';
    gk.gkPose = 'dive';
    gk.animState = 'dive';
    gk.vel.x = fwdX * 0.7;
    gk.vel.z = gk.diveDir * v;
    gk.yaw = yawFromDir(fwdX, 0, gk.yaw);
    return;
  }
  gk.trackingShot = false;
  gk.gkReactTimer = 0;
  if (gk.gkPose === 'set' || gk.gkPose === 'block') gk.gkPose = null;

  // 5. 1v1: attacker through on goal with nobody covering -> come off the line, smother at his feet
  if (owner && owner.team !== gk.team && !owner.isGK) {
    const dGoal = Math.hypot(owner.pos.x - goalX, owner.pos.z);
    if (dGoal < T.RUSH_TRIGGER_DIST && Math.abs(owner.pos.z) < PITCH.PENALTY_HALF_WIDTH) {
      const covered = teammates.some((m) => {
        if (m.isGK || m.stunTimer > 0) return false;
        const ahead = (owner.pos.x - m.pos.x) * fwdX > 0.4; // between carrier and goal
        return ahead && distPointToSegment(m.pos.x, m.pos.z, owner.pos.x, owner.pos.z, goalX, 0) < 1.4;
      });
      if (!covered) {
        const dBall = Math.hypot(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z);
        if (dBall < T.SMOTHER_RANGE && gk.tackleCooldown <= 0) {
          const nx = (ball.pos.x - gk.pos.x) / (dBall || 1);
          const nz = (ball.pos.z - gk.pos.z) / (dBall || 1);
          gk.diveDir = Math.sign(nz) || 1;
          gk.diveTimer = 0.42;
          gk.gkDiveElapsed = 0;
          gk.gkDiveKind = 'smother';
          gk.gkPose = 'smother';
          gk.gkDiveTheta = 1.4;
          gk.gkDiveLift = 0;
          gk.gkSmotherRolled = false;
          gk.animState = 'dive';
          gk.vel.x = nx * T.SMOTHER_SPEED;
          gk.vel.z = nz * T.SMOTHER_SPEED;
          gk.yaw = yawFromDir(nx, nz, gk.yaw);
          gk.tackleCooldown = 1.4;
          return;
        }
        const out = clamp(dGoal - 2.3, 1.5, T.RUSH_MAX_OUT);
        const ux = (owner.pos.x - goalX) / (dGoal || 1);
        const uz = owner.pos.z / (dGoal || 1);
        movePlayerToward(gk, goalX + ux * out, uz * out, dt, {
          sprint: true,
          speedMult: 0.98 + norm * 0.08,
          arrivalRadius: 0.2,
          facePoint: ball.pos,
        });
        gk.gkPose = null;
        return;
      }
    }
  }

  // 6. Collect a loose ball inside own box when clearly first to it
  const ballInOwnBox =
    (ball.pos.x - goalX) * fwdX < PITCH.PENALTY_DEPTH && Math.abs(ball.pos.z) < PITCH.PENALTY_HALF_WIDTH;
  if (ball.ownerId === null && ballInOwnBox && ball.pos.y < 2.6) {
    const gkDist = Math.hypot(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z);
    let oppDist = Infinity;
    let mateDist = Infinity;
    for (const p of players) {
      if (p.id === gk.id) continue;
      const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      if (p.team === gk.team) mateDist = Math.min(mateDist, d);
      else oppDist = Math.min(oppDist, d);
    }
    const firstToIt = gkDist < oppDist * 0.95 + 0.4 && (gkDist < mateDist + 1.5 || oppDist < 5);
    if (firstToIt && gkDist < 10.5) {
      movePlayerToward(gk, ball.pos.x + ball.vel.x * 0.12, ball.pos.z + ball.vel.z * 0.12, dt, {
        sprint: true,
        speedMult: 0.98,
        arrivalRadius: 0.25,
        facePoint: ball.pos,
      });
      return;
    }
  }

  // 7. Angle-narrowing positioning (ball carrier preferred over ball while dribbling)
  const ref = owner && owner.team !== gk.team ? owner.pos : ball.pos;
  const set = computeKeeperSetPosition(gk, ref.x, ref.z);
  const distToSet = Math.hypot(set.x - gk.pos.x, set.z - gk.pos.z);
  const threatClose = owner && owner.team !== gk.team && Math.hypot(owner.pos.x - goalX, owner.pos.z) < 24;
  movePlayerToward(gk, set.x, set.z, dt, {
    sprint: distToSet > 2.4,
    speedMult: T.SHUFFLE_SPEED_MULT * (threatClose && distToSet < 1.2 ? 0.8 : 1),
    arrivalRadius: 0.16,
    facePoint: ball.pos,
  });
  gk.gkPose = threatClose && distToSet < 0.6 ? 'set' : null;
}

/**
 * Computes dynamic tactical support/defensive anchor for an outfield player.
 * (Also used by setPieces.js for the throw-in shape.)
 */
export function computeTacticalTarget(player, ball, owner, teammates, opponents) {
  const attackDir = teamAttackDir(player.team);
  const formation = FORMATIONS_6V6[player.team];
  const home = mirrorSpot(formation[player.slotIndex] || formation[3]); // 1st-half anchor, turned for the 2nd

  const teamHasBall = owner && owner.team === player.team;
  const oppHasBall = owner && owner.team !== player.team;

  // Ball progress along pitch (-1 own goal .. +1 opponent goal)
  const ballProg = (ball.pos.x * attackDir) / PITCH.HALF_LENGTH;

  let tx = home.x;
  let tz = home.z;

  if (teamHasBall) {
    // Dynamic attacking movement: push upfield, stretch lanes, make overlapping runs!
    const pushBase =
      player.role === 'FWD'
        ? 11.5
        : player.role === 'MID'
          ? 9.5
          : 7.2;

    tx = home.x + attackDir * (pushBase + ballProg * 6.5);
    tz = home.z * 1.12 + ball.pos.z * 0.22;

    // Make smart overlapping/box runs ahead of ball carrier!
    if (owner && owner.id !== player.id) {
      const carrierProg = owner.pos.x * attackDir;
      const myProg = tx * attackDir;

      if (player.role === 'FWD') {
        // Striker attacks space ahead of ball carrier & opposite post of ball Z
        // (clamped in the 1st-half frame, then mirrored, so each team runs exactly as deep in both halves)
        const flip = mirrorSpot({ x: 1, z: 0 }).x;
        tx =
          flip *
          clamp(
            (Math.max(carrierProg + 7.5, 11.0)) * attackDir * flip,
            -PITCH.HALF_LENGTH + 5,
            PITCH.HALF_LENGTH - 4.2
          );
        const oppositeSide = Math.abs(ball.pos.z) > 4.5 ? -Math.sign(ball.pos.z) * 4.2 : Math.sin(player.animTime * 0.6) * 3.0;
        tz = clamp(oppositeSide, -10.5, 10.5);
      } else if (player.role === 'MID') {
        // Wing/midfielder on same side makes overlapping flank run; far side trails edge of box!
        const sameSide = Math.sign(home.z || 1) === Math.sign(ball.pos.z || 1);
        if (sameSide && carrierProg > -5) {
          tx = clamp((carrierProg + 6.5) * attackDir, -24, 24);
          tz = Math.sign(home.z || 1) * clamp(Math.abs(home.z) + 4.5, 9.5, 15.2);
        } else if (myProg < carrierProg + 2.5) {
          tx = clamp((carrierProg + 3.0) * attackDir, -22, 22);
        }
      }

      // Maintain healthy passing spacing: never crowd right on top of the ball carrier!
      const dxC = tx - owner.pos.x;
      const dzC = tz - owner.pos.z;
      const distC = Math.hypot(dxC, dzC);
      if (distC < 6.8) {
        const pushAngle = distC > 0.1 ? Math.atan2(dzC, dxC) : (home.z >= 0 ? 0.9 : -0.9);
        tx = owner.pos.x + Math.cos(pushAngle) * 7.2;
        tz = owner.pos.z + Math.sin(pushAngle) * 7.2;
      }
    }
  } else if (oppHasBall) {
    // Compact defensive shape shifted toward ball without bunching
    const dropShift =
      player.role === 'DEF'
        ? -4.5
        : player.role === 'MID'
          ? -6.5
          : -5.5;
    tx = home.x + attackDir * (dropShift + ballProg * 7.5);
    tz = home.z * 0.78 + ball.pos.z * 0.42;

    // Defenders never push behind own ball when opponents attack deep
    if (player.role === 'DEF') {
      const ownGoalX = -attackDir * PITCH.HALF_LENGTH;
      const goalSideX = ball.pos.x - attackDir * 5.5;
      if ((tx - goalSideX) * attackDir > 0) {
        tx = tx * 0.35 + goalSideX * 0.65;
      }
      // Don't retreat inside own 6-yard box unless ball is right there
      const minDistFromOwnGoal = 5.8;
      if (Math.abs(tx - ownGoalX) < minDistFromOwnGoal) {
        tx = ownGoalX + attackDir * minDistFromOwnGoal;
      }

      // Mark the nearest free attacker in our half goal-side (cuts out tap-ins at the back post)
      if ((ball.pos.x - ownGoalX) * attackDir < PITCH.HALF_LENGTH + 4) {
        let mark = null;
        let markD = 9.5;
        for (const opp of opponents) {
          if (opp.isGK || opp.id === owner.id) continue;
          if ((opp.pos.x - ownGoalX) * attackDir > PITCH.HALF_LENGTH) continue;
          const d = Math.hypot(opp.pos.x - tx, opp.pos.z - tz);
          if (d < markD) {
            markD = d;
            mark = opp;
          }
        }
        if (mark) {
          const gx = ownGoalX - mark.pos.x;
          const gz = -mark.pos.z;
          const gl = Math.hypot(gx, gz) || 1;
          const mx = mark.pos.x + (gx / gl) * 1.7;
          const mz = mark.pos.z + (gz / gl) * 1.7;
          tx = tx * 0.3 + mx * 0.7;
          tz = tz * 0.3 + mz * 0.7;
        }
      }
    }
  } else {
    // Loose ball: balanced transitional shape
    tx = home.x + attackDir * (ballProg * 8.0);
    tz = home.z * 0.92 + ball.pos.z * 0.32;
  }

  // Gentle anti-clumping repulsion from same-team outfield teammates
  for (const mate of teammates) {
    if (mate.id === player.id || mate.isGK) continue;
    const dx = tx - mate.pos.x;
    const dz = tz - mate.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 5.2 && d > 0.01) {
      const rep = (5.2 - d) * 0.55;
      tx += (dx / d) * rep;
      tz += (dz / d) * rep;
    }
  }

  return {
    x: clamp(tx, -PITCH.HALF_LENGTH + 2.8, PITCH.HALF_LENGTH - 2.8),
    z: clamp(tz, -PITCH.HALF_WIDTH + 2.0, PITCH.HALF_WIDTH - 2.0),
  };
}

/**
 * Rough chance quality 0..1 for a shot from player's spot: distance, visible goal angle, blockers in the cone.
 */
export function evaluateShotChance(player, goalX, opponents) {
  const dist = Math.hypot(goalX - player.pos.x, player.pos.z);
  const distF = clamp(1 - (dist - 6) / 17, 0, 1);
  const a1 = Math.atan2(-PITCH.GOAL_HALF_WIDTH - player.pos.z, Math.abs(goalX - player.pos.x));
  const a2 = Math.atan2(PITCH.GOAL_HALF_WIDTH - player.pos.z, Math.abs(goalX - player.pos.x));
  const angleF = clamp(Math.abs(a2 - a1) / 0.85, 0, 1);
  let blockers = 0;
  for (const o of opponents) {
    if (o.isGK) continue;
    const ahead = Math.abs(goalX - o.pos.x) < Math.abs(goalX - player.pos.x);
    if (!ahead) continue;
    const d = distPointToSegment(o.pos.x, o.pos.z, player.pos.x, player.pos.z, goalX, clamp(player.pos.z * 0.3, -2.5, 2.5));
    if (d < 1.3) blockers += 1 - d / 1.3;
  }
  return clamp(0.55 * distF + 0.45 * angleF - blockers * 0.3, 0, 1);
}

/**
 * Outfield AI for BOTH the 5 Red teammates and the 5 Blue outfield opponents.
 */
export function updateOutfieldAI(player, ctx, dt) {
  const { ball, players, owner, roles, difficulty, actions } = ctx;
  const isBlue = player.team === 'blue';
  const attackDir = teamAttackDir(player.team);
  const oppGoalX = teamOppGoalX(player.team);

  const teammates = players.filter((p) => p.team === player.team);
  const opponents = players.filter((p) => p.team !== player.team);
  const oppGK = opponents.find((p) => p.isGK) || null;

  // Stunned after getting tackled -> slow down briefly
  if (player.stunTimer > 0) {
    player.vel.x *= Math.exp(-8 * dt);
    player.vel.z *= Math.exp(-8 * dt);
    player.pos.x += player.vel.x * dt;
    player.pos.z += player.vel.z * dt;
    player.speed = Math.hypot(player.vel.x, player.vel.z);
    player.animState = 'idle';
    return;
  }

  // Active tackle lunge motion
  if (player.tackleTimer > 0) {
    player.pos.x += player.vel.x * dt;
    player.pos.z += player.vel.z * dt;
    player.vel.x *= Math.exp(-4.5 * dt);
    player.vel.z *= Math.exp(-4.5 * dt);
    player.speed = Math.hypot(player.vel.x, player.vel.z);
    player.animState = 'tackle';
    return;
  }

  const aiSpeedMult = isBlue ? difficulty.aiSpeedMult : 0.98;

  // =========================================================================
  // CASE 1: THIS AI PLAYER HAS THE BALL (primarily Blue outfielders, or Red
  // briefly if control hasn't switched yet)
  // =========================================================================
  if (player.hasBall) {
    player.aiDecisionTimer = Math.max(0, player.aiDecisionTimer - dt);

    const distToGoal = Math.hypot(oppGoalX - player.pos.x, player.pos.z);
    const inShotRange =
      distToGoal < (difficulty.id === 'hard' ? 21.5 : difficulty.id === 'normal' ? 19.0 : 16.5) &&
      Math.abs(player.pos.z) < 13.5 &&
      (oppGoalX - player.pos.x) * attackDir > 2.5;

    // Nearest pressing opponent ahead
    let nearestThreat = null;
    let nearestThreatDist = Infinity;
    for (const opp of opponents) {
      if (opp.isGK) continue;
      const d = Math.hypot(opp.pos.x - player.pos.x, opp.pos.z - player.pos.z);
      if (d < nearestThreatDist) {
        nearestThreatDist = d;
        nearestThreat = opp;
      }
    }

    if (player.aiDecisionTimer <= 0) {
      player.aiDecisionTimer = difficulty.aiDecisionInterval * (0.85 + Math.random() * 0.35);

      // 1A. SHOOT when the chance is good enough (distance, angle, bodies in the way, keeper position)
      if (inShotRange) {
        const chance = evaluateShotChance(player, oppGoalX, opponents);
        // Patience: fresh possession needs a clear-cut chance; settled possession takes a good one
        const settled = (ctx.possessionSec ?? 99) >= (difficulty.aiPatienceSec ?? 1.2);
        const threshold = (difficulty.aiShotSelectivity ?? 0.36) + (settled ? 0 : 0.2);
        const pressured = nearestThreatDist < 2.6;
        const takeIt =
          chance >= threshold ||
          (pressured && chance >= threshold * 0.7 && Math.random() < 0.45) ||
          (chance >= threshold * 0.8 && Math.random() < 0.12);
        if (takeIt) {
          const gkZ = oppGK ? oppGK.pos.z : 0;
          const gkOff = oppGK ? Math.abs(oppGK.pos.x - oppGoalX) : 0;
          const gkDist = oppGK ? Math.hypot(oppGK.pos.x - player.pos.x, oppGK.pos.z - player.pos.z) : 99;
          // Far side from the keeper, placement scaled by finishing quality
          const cornerSign = Math.abs(gkZ) < 0.25 ? (Math.random() < 0.5 ? -1 : 1) : gkZ > 0 ? -1 : 1;
          const targetZ = cornerSign * (SHOT_TUNING.AI_PLACE_MIN + Math.random() * SHOT_TUNING.AI_PLACE_SPREAD);
          if (gkOff > 3.6 && gkDist < 7.5 && distToGoal > 7 && Math.random() < 0.4) {
            actions.shoot(player, cornerSign * 0.8, 0.5, { accuracy: difficulty.aiShotAccuracy, chip: true, ai: true });
            return;
          }
          const basePower = distToGoal < 10 ? 0.42 + Math.random() * 0.28 : distToGoal < 16 ? 0.48 + Math.random() * 0.3 : 0.7 + Math.random() * 0.22;
          const power = clamp(basePower * difficulty.aiShotPowerMult, 0.4, 0.97);
          actions.shoot(player, targetZ, power, { accuracy: difficulty.aiShotAccuracy, ai: true });
          return;
        }
      }

      // 1B. CROSS / LOB from wide attacking wing into the box
      const inCrossZone =
        distToGoal < 22 && Math.abs(player.pos.z) > 10.5 && (player.pos.x * attackDir) > 10;
      if (inCrossZone) {
        const boxTarget = teammates.find(
          (m) => m.id !== player.id && !m.isGK && (m.pos.x * attackDir) > 12 && Math.abs(m.pos.z) < 9.5
        );
        if (boxTarget && Math.random() < 0.65) {
          actions.lobPass(player, boxTarget, { accuracy: difficulty.aiPassAccuracy });
          return;
        }
      }

      // 1C. PASS progressively upfield or away from pressure
      const underPressure = nearestThreatDist < 4.4;
      const passTarget = findBestPassTarget(player, teammates, opponents, attackDir, 0, {
        allowGK: false,
        preferForward: true,
        minDist: 4.2,
        maxDist: 30.0,
      });

      if (passTarget) {
        const forwardGain = (passTarget.pos.x - player.pos.x) * attackDir;
        const passTrigger =
          (underPressure && Math.random() < 0.78) ||
          (forwardGain > 6.5 && Math.random() < 0.52) ||
          (player.role === 'DEF' && forwardGain > 3.5 && Math.random() < 0.68);

        if (passTrigger) {
          actions.groundPass(player, passTarget, { accuracy: difficulty.aiPassAccuracy });
          return;
        }
      }
    }

    // 1D. DRIBBLE smartly toward opponent goal while steering around the nearest defender!
    let steerX = oppGoalX - player.pos.x;
    let steerZ = -player.pos.z * 0.55; // drift inward toward goal mouth as we advance
    const steerLen = Math.hypot(steerX, steerZ) || 1;
    steerX /= steerLen;
    steerZ /= steerLen;

    if (nearestThreat && nearestThreatDist < 6.0) {
      // Smooth dodge around approaching defender
      const rx = player.pos.x - nearestThreat.pos.x;
      const rz = player.pos.z - nearestThreat.pos.z;
      const rl = Math.hypot(rx, rz) || 1;
      const avoidStrength = clamp((6.0 - nearestThreatDist) / 6.0, 0, 1) * 1.15;
      // Pick lateral evade direction that stays inside pitch
      const lateralZ = player.pos.z > 12 ? -1 : player.pos.z < -12 ? 1 : rz >= 0 ? 1 : -1;
      steerX += (rx / rl) * avoidStrength * 0.35 + attackDir * 0.35;
      steerZ += lateralZ * avoidStrength * 0.95;
    }

    const wantSprint = player.stamina > 0.28 && (nearestThreatDist > 4.2 || Math.random() < difficulty.aiSprintChance);
    movePlayerToward(player, player.pos.x + steerX * 6.0, player.pos.z + steerZ * 6.0, dt, {
      sprint: wantSprint,
      speedMult: aiSpeedMult,
      arrivalRadius: 0.25,
    });
    return;
  }

  // =========================================================================
  // CASE 1b: OPPONENT KEEPER HOLDS THE BALL -> give him room (no challenging the keeper), drop into shape
  // =========================================================================
  if (owner && owner.isGK && owner.team !== player.team) {
    const tactical = computeTacticalTarget(player, ball, owner, teammates, opponents);
    let tx = tactical.x;
    let tz = tactical.z;
    const dx = tx - owner.pos.x;
    const dz = tz - owner.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 7.5) {
      const ux = d > 0.1 ? dx / d : attackDir * -1;
      const uz = d > 0.1 ? dz / d : 0;
      tx = owner.pos.x + ux * 7.5;
      tz = owner.pos.z + uz * 7.5;
    }
    movePlayerToward(player, tx, tz, dt, {
      sprint: Math.hypot(player.pos.x - owner.pos.x, player.pos.z - owner.pos.z) < 5,
      speedMult: aiSpeedMult * 0.96,
      arrivalRadius: 0.8,
      facePoint: ball.pos,
    });
    return;
  }

  // =========================================================================
  // CASE 2: LOOSE BALL CHASE (only pass target OR single closest player per team)
  // =========================================================================
  if (ball.ownerId === null) {
    const isDesignatedReceiver = ball.passTargetId === player.id;
    const isTeamChaser = isBlue
      ? roles.bluePresserId === player.id
      : roles.redClosestAiId === player.id;

    // Predict loose ball slightly ahead so interception feels athletic and intelligent
    const leadT = clamp(Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) / 20, 0.05, 0.35);
    const interceptX = clamp(ball.pos.x + ball.vel.x * leadT, -PITCH.HALF_LENGTH + 1, PITCH.HALF_LENGTH - 1);
    const interceptZ = clamp(ball.pos.z + ball.vel.z * leadT, -PITCH.HALF_WIDTH + 1, PITCH.HALF_WIDTH - 1);

    if (isDesignatedReceiver || (isTeamChaser && (isBlue || Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) < 13.0))) {
      movePlayerToward(player, interceptX, interceptZ, dt, {
        sprint: player.stamina > 0.22,
        speedMult: aiSpeedMult,
        arrivalRadius: 0.3,
        facePoint: ball.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 3: BLUE DEFENDING AGAINST RED BALL CARRIER (Zero-Clumping Roles!)
  // =========================================================================
  if (isBlue && owner && owner.team === 'red') {
    if (roles.bluePresserId === player.id) {
      // Single designated presser closes down Red carrier with goal-side angle
      const goalSideX = owner.pos.x - attackDir * 1.15; // slightly toward Blue's own goal
      const goalSideZ = owner.pos.z * 0.96;
      const distToCarrier = Math.hypot(owner.pos.x - player.pos.x, owner.pos.z - player.pos.z);

      // Attempt timed tackle lunge if within range and cooldown ready
      if (
        !owner.isGK &&
        distToCarrier <= difficulty.aiTackleRange &&
        player.tackleCooldown <= 0 &&
        owner.stealImmuneTimer <= 0
      ) {
        player.aiTackleCheckTimer = Math.max(0, (player.aiTackleCheckTimer || 0) - dt);
        if (player.aiTackleCheckTimer <= 0) {
          player.aiTackleCheckTimer = 0.22;
          if (Math.random() < difficulty.aiTackleChance) {
            const tx = owner.pos.x - player.pos.x;
            const tz = owner.pos.z - player.pos.z;
            actions.tackle(player, tx, tz, difficulty.aiTackleCooldown);
            return;
          }
        }
      }

      movePlayerToward(player, goalSideX, goalSideZ, dt, {
        sprint: distToCarrier > 3.2 && distToCarrier < difficulty.aiPressRange && player.stamina > 0.22,
        speedMult: aiSpeedMult,
        arrivalRadius: 0.45,
        facePoint: owner.pos,
      });
      return;
    }

    if (roles.blueCoverId === player.id) {
      // Second defender holds covering lane 6.5 units goal-side to cut off shot/through-ball!
      // (authored for Blue defending +X: work in that frame, s = +1 in the 1st half)
      const s = -attackDir;
      const coverX = s * clamp(s * owner.pos.x + 6.8, -18, PITCH.HALF_LENGTH - 5.2);
      const coverZ = clamp(owner.pos.z * 0.65, -12.5, 12.5);
      movePlayerToward(player, coverX, coverZ, dt, {
        sprint: Math.hypot(coverX - player.pos.x, coverZ - player.pos.z) > 6.0 && player.stamina > 0.35,
        speedMult: aiSpeedMult * 0.96,
        arrivalRadius: 0.7,
        facePoint: owner.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 4: RED AI TEAMMATE DEFENDING (supportive shadow if user is far)
  // =========================================================================
  if (!isBlue && owner && owner.team === 'blue' && roles.redClosestAiId === player.id) {
    const controlled = players.find((p) => p.isControlled);
    const userDist = controlled
      ? Math.hypot(controlled.pos.x - owner.pos.x, controlled.pos.z - owner.pos.z)
      : 99;
    const myDist = Math.hypot(player.pos.x - owner.pos.x, player.pos.z - owner.pos.z);

    // If user is far away, nearest Red teammate steps in to contain/slow Blue carrier — and nicks it when he can
    if (userDist > 7.5 && myDist < 12.5) {
      if (myDist <= 2.1 && player.tackleCooldown <= 0 && owner.stealImmuneTimer <= 0 && !owner.isGK) {
        player.aiTackleCheckTimer = Math.max(0, (player.aiTackleCheckTimer || 0) - dt);
        if (player.aiTackleCheckTimer <= 0) {
          player.aiTackleCheckTimer = 0.3;
          if (Math.random() < 0.42) {
            actions.tackle(player, owner.pos.x - player.pos.x, owner.pos.z - player.pos.z, 1.6);
            return;
          }
        }
      }
      // (authored for Red defending −X: attackDir = +1 in the 1st half)
      const containX = attackDir * clamp(attackDir * owner.pos.x - 2.2, -PITCH.HALF_LENGTH + 4.5, 22);
      const containZ = owner.pos.z * 0.95;
      movePlayerToward(player, containX, containZ, dt, {
        sprint: myDist > 4.5 && player.stamina > 0.3,
        speedMult: 0.95,
        arrivalRadius: 0.65,
        facePoint: owner.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 5: TACTICAL FORMATION / OVERLAPPING RUNS / MARKING
  // =========================================================================
  const tactical = computeTacticalTarget(player, ball, owner, teammates, opponents);
  const distToTarget = Math.hypot(tactical.x - player.pos.x, tactical.z - player.pos.z);

  movePlayerToward(player, tactical.x, tactical.z, dt, {
    // Recovery runs: when the opponent has the ball, get back into shape at pace
    sprint: (owner && owner.team !== player.team ? distToTarget > 3.5 : distToTarget > 7.5) && player.stamina > 0.3,
    speedMult: aiSpeedMult * 0.96,
    arrivalRadius: 0.85,
    facePoint: ball.pos,
  });
}
