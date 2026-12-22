// Smart 6v6 Football AI:
// - Goalkeepers (Red & Blue): track ball Z along goal arc, narrow 1v1 angles, dive on incoming shots,
//   hold ball ~0.8s and distribute safely to an open defender/midfielder!
// - Outfield Red Teammates (5 AI): make dynamic overlapping runs into open lanes when Red attacks,
//   keep clean passing spacing, and drop into solid defensive shape when Blue attacks.
// - Outfield Blue Opponents (6 AI): strict anti-clumping role system (ONLY 1 closest defender presses
//   ball carrier while 1 covers and others mark), progressive passing upfield, dribbling around tackles,
//   and accurate shooting inside range scaled by difficulty!

import { KEEPER_LEARN_TUNING } from './keeperLearn.js';
import { AMP, FORMATIONS_AMP } from './ampRules.js';
import { PITCH, BALL_RADIUS, FORMATIONS_6V6, MATCH_TIMINGS, GK_TUNING, SHOT_TUNING, SHOT_STYLE_TUNING, PACE_TUNING, MOVE_TUNING, PRESS_TUNING, TACKLE_TUNING, ONE_TWO_TUNING, MOMENTUM_TUNING, PASS_AIM_TUNING, PASS_TUNING } from './constants.js';
import { LEGEND_TUNING } from './traits.js';
import { CAPTAIN_TUNING } from './captain.js';
import { tackleContact, tackleFoulPicture } from './fouls.js';
import { tacticOf, TACTIC_PRESS } from './tactics.js';
import { clamp, GRAVITY, predictBallCrossing } from './physics.js';
import { attackDir as teamAttackDir, ownGoalX, oppGoalX as teamOppGoalX, mirrorSpot } from './sides.js';
import { WEATHER_RULES } from './weatherRules.js';
import { pickDiveStyle, clearSaveState } from './gkSaves.js';
import { provokedLunge } from './shielding.js';
import { RHYTHM, rhythmCarrier, rhythmSupport, burstPass, cutMargin } from './rhythm.js'; // RYTM MECZU (offline)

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

// Computer teams only. At the spot both midfielders and both defenders are options.
// Prefer a short start, but make a repeat to the same player less likely.
export function chooseAiKickoff(taker, mates, previousId) {
  const options = mates.filter((m) => m !== taker && !m.isGK && !m.sentOff);
  return weightedMate(options, (m) => (m.role === 'MID' ? 3 : 1.5) * (m.id === previousId ? 0.18 : 1));
}

function weightedMate(mates, weight) {
  const weights = mates.map(weight);
  let roll = Math.random() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < mates.length; i++) {
    roll -= weights[i];
    if (roll < 0) return mates[i];
  }
  return null;
}

// Playing out from the back: look for space at the time of the pass, including
// a defender running across the lane. A marked forward isn't a mandatory outlet.
export function chooseBuildUpPass(player, mates, opponents, pressured) {
  const dir = teamAttackDir(player.team);
  const { x, z } = player.pos;
  return weightedMate(mates, (m) => {
    if (m === player || m.isGK || m.sentOff || m.stunTimer > 0 || m.tackleTimer > 0) return 0;
    const dist = Math.hypot(m.pos.x - x, m.pos.z - z);
    if (dist < 3.5 || dist > 22) return 0;
    // Short horizon: beyond about half a second a runner can change course.
    const lead = Math.min(0.55, dist / 20) * PASS_TUNING.LEAD_MULT;
    const dx = m.pos.x + m.vel.x * lead - x;
    const dz = m.pos.z + m.vel.z * lead - z;
    const length = Math.hypot(dx, dz);
    if (length < 3 || length > 24) return 0;
    const facing = (Math.sin(player.yaw) * dx + Math.cos(player.yaw) * dz) / length;
    const release = 0.1 + Math.max(0, -facing) * 0.18;
    let space = 6;
    let lane = 4;
    for (const o of opponents) {
      const rx = o.pos.x - x, rz = o.pos.z - z;
      const along = clamp((rx * dx + rz * dz) / length, 0, length);
      const t = Math.min(0.55, release + along / 20);
      const ox = rx + o.vel.x * t, oz = rz + o.vel.z * t;
      space = Math.min(space, Math.hypot(ox - dx, oz - dz));
      // The man closing from behind doesn't block a ball played away from him.
      if (ox * dx + oz * dz > 0) {
        lane = Math.min(lane, distPointToSegment(ox, oz, 0, 0, dx, dz));
      }
    }
    if (lane < PRESS_TUNING.PASS_BLOCK_RADIUS || space < 2.2) return 0;
    const gain = clamp(dir * dx, -12, 12);
    const progress = gain * (pressured ? 0.06 : 0.16);
    const safety = (lane - 4) * 1.1 + (space - 6) * 0.65;
    return Math.exp(progress + safety + facing * 0.65 - Math.abs(length - 11) * 0.07);
  });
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
  {
    allowGK = false,
    preferForward = false,
    isLob = false,
    minDist = 3.2,
    maxDist = 38.0,
    avoidBlocked = false,
    favorId = null,
    aimed = false, // the human's stick / facing picks the man (PASS_AIM_TUNING); the AI keeps the risk-first scoring
    stickyId = null, // aimed: the man already ringed keeps the pass unless somebody is clearly better
  } = {}
) {
  const aimLen = Math.hypot(aimX, aimZ);
  const dirX = aimLen > 1e-4 ? aimX / aimLen : Math.sin(passer.yaw);
  const dirZ = aimLen > 1e-4 ? aimZ / aimLen : Math.cos(passer.yaw);
  const attackDir = teamAttackDir(passer.team);

  let best = null;
  let bestScore = -Infinity;

  for (const mate of teammates) {
    if (mate.id === passer.id) continue;
    if (mate.isGK && (!allowGK || mate.diveTimer > 0 || mate.gkDownTimer > 0 || mate.stunTimer > 0)) continue;

    const dx = mate.pos.x - passer.pos.x;
    const dz = mate.pos.z - passer.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist || dist > maxDist) continue;

    const nx = dx / dist;
    const nz = dz / dist;
    const dot = nx * dirX + nz * dirZ;

    if (aimed) {
      // The human's pass goes where he points: the angle off the aim decides (in degrees: a cosine is flat
      // near the aim and cannot tell 5 deg from 20), and distance, forward gain and how open the man is
      // only separate team-mates in about the same direction.
      const A = PASS_AIM_TUNING;
      const ang = Math.acos(clamp(dot, -1, 1)) * (180 / Math.PI);
      let score = -ang * A.ANGLE_W - Math.max(0, ang - A.CONE_DEG) * A.OUT_OF_CONE_W;
      score -= (isLob ? Math.abs(dist - A.LOB_IDEAL_DIST) : Math.max(0, dist - A.IDEAL_DIST)) * A.DIST_W;
      // a rolling pass that would die before it gets there
      const reach = preferForward ? A.THROUGH_REACH : A.GROUND_REACH;
      if (!isLob && dist > reach) score -= (dist - reach) * A.OVERREACH_W;
      const gain = clamp((mate.pos.x - passer.pos.x) * attackDir, -A.FWD_CLAMP, A.FWD_CLAMP);
      score += gain * (preferForward ? A.FWD_THROUGH_W : isLob ? A.FWD_LOB_W : A.FWD_W);

      let risk = 0;
      for (const opp of opponents) {
        const dLane = distPointToSegment(opp.pos.x, opp.pos.z, passer.pos.x, passer.pos.z, mate.pos.x, mate.pos.z);
        if (dLane < 2.2) risk += (2.2 - dLane) * (isLob ? 4.0 : 13.5);
        const dMate = Math.hypot(opp.pos.x - mate.pos.x, opp.pos.z - mate.pos.z);
        if (dMate < 3.4) risk += (3.4 - dMate) * 5.2;
      }
      score -= Math.min(risk * A.RISK_W, A.RISK_MAX);

      if (mate.isGK) score -= ang < A.GK_AIM_DEG ? 5 : 22;
      if (favorId && mate.id === favorId && dot > ONE_TWO_TUNING.FAVOR_MIN_DOT) score += ONE_TWO_TUNING.FAVOR_BONUS;
      if (stickyId && mate.id === stickyId) score += A.STICKY;

      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
      continue;
    }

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
      // AI passers (avoidBlocked): a ground pass straight through a man standing in the lane is a give-away
      // (PRESS_TUNING.PASS_BLOCK_*), so build up around him instead
      if (avoidBlocked && !isLob && dLane < PRESS_TUNING.PASS_BLOCK_RADIUS) {
        const dOpp = Math.hypot(opp.pos.x - passer.pos.x, opp.pos.z - passer.pos.z);
        if (dOpp < dist) laneRisk += PRESS_TUNING.PASS_BLOCK_PENALTY * (1 - dLane / PRESS_TUNING.PASS_BLOCK_RADIUS);
      }
      const dMate = Math.hypot(opp.pos.x - mate.pos.x, opp.pos.z - mate.pos.z);
      if (dMate < 3.4) {
        markerRisk += (3.4 - dMate) * 5.2;
      }
    }
    score -= laneRisk + markerRisk;

    // Passing back to GK: natural when aiming clearly at him, penalized when aiming elsewhere
    if (mate.isGK) score -= dot > 0.78 ? 5 : 22;

    // Klepka: the mate who just played it to us is running for the return
    if (favorId && mate.id === favorId && dot > ONE_TWO_TUNING.FAVOR_MIN_DOT) score += ONE_TWO_TUNING.FAVOR_BONUS;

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
    // Eased arrival (keepers): speed follows sqrt(2 * decel * dist) down to a gentle proportional catch-up,
    // instead of the 0.3 floor + dead stop inside arrivalRadius (stop-start stutter on a drifting target)
    smoothArrive = false,
    // Keep facing facePoint whatever the speed: side-step / backpedal instead of turning to run
    faceLock = false,
    turnRate = 0, // max yaw change (rad/s); 0 = uncapped
    maxAccel = 0, // max velocity change (u/s^2) on top of the blend; 0 = uncapped
    leadVel = null, // smoothArrive: the target's own velocity { x, z }, fed forward so a drifting spot is tracked without lag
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

  // Base speeds calibrated to 60x38 pitch + player pace stat (60..95) — PACE_TUNING (constants.js)
  const P = PACE_TUNING;
  const paceNorm = clamp((player.stats.pac - 60) / 35, 0, 1);
  const gkMult = player.isGK ? P.GK_SPEED_MULT : 1.0;
  // (mayhemSpeed: ROZWAŁKA's turbo crate / scorched ground, mayhem.js)
  const counterBoost =
    (player.superCounterBoost > 0 ? 1.22 : 1.0) * (player.dopingBoost ? MOMENTUM_TUNING.SPEED_MULT : 1.0) * (player.mayhemSpeed || 1) *
    (player.legend ? LEGEND_TUNING.SPEED_MULT : 1) * // (LEGENDA, traits.js: faster than anyone)
    (player.paceMult || 1); // (AMP FUTBOL: on crutches, ampRules.js)
  const jogSpeed = (P.JOG_BASE + paceNorm * P.JOG_PACE) * speedMult * gkMult * counterBoost;
  const sprintSpeed = (P.SPRINT_BASE + paceNorm * P.SPRINT_PACE) * speedMult * gkMult * counterBoost;
  // Running with the ball is slower than without it (more so flat-out) so defenders can recover
  const dribbleFactor = player.hasBall ? (canSprint ? P.DRIBBLE_SPRINT : P.DRIBBLE_JOG) : 1.0;

  let desiredVx = 0;
  let desiredVz = 0;
  let isSprintingNow = false;

  if (smoothArrive) {
    let top = (canSprint ? sprintSpeed : jogSpeed) * dribbleFactor;
    if (faceLock && facePoint && dist > P.ARRIVE_STOP) {
      // stepping backwards / sideways (facing the ball) is slower than running forwards: no sprinting backwards
      const fx = facePoint.x - player.pos.x;
      const fz = facePoint.z - player.pos.z;
      const fl = Math.hypot(fx, fz);
      const fwd = fl > 0.3 ? (dx * fx + dz * fz) / (dist * fl) : 1;
      if (fwd < 0.3) top = Math.min(top, jogSpeed * dribbleFactor);
      top *= 1 - P.BACKPEDAL_SLOW * clamp(-fwd, 0, 1);
    }
    if (leadVel) {
      desiredVx = leadVel.x;
      desiredVz = leadVel.z;
    }
    if (dist > P.ARRIVE_STOP) {
      const nx = dx / dist;
      const nz = dz / dist;
      const maxSpeed = Math.min(top, Math.sqrt(2 * P.ARRIVE_DECEL * gkMult * dist), dist * P.ARRIVE_GAIN);
      desiredVx += nx * maxSpeed;
      desiredVz += nz * maxSpeed;
    }
    const dl = Math.hypot(desiredVx, desiredVz);
    if (dl > top) {
      desiredVx *= top / dl;
      desiredVz *= top / dl;
    }
    isSprintingNow = canSprint && Math.min(dl, top) > jogSpeed * 1.02;
  } else if (dist > arrivalRadius) {
    const nx = dx / dist;
    const nz = dz / dist;
    const slowDown = dist < arrivalRadius * 3.0 ? clamp(dist / (arrivalRadius * 3.0), 0.3, 1.0) : 1.0;
    const maxSpeed = (canSprint ? sprintSpeed : jogSpeed) * dribbleFactor * slowDown;
    desiredVx = nx * maxSpeed;
    desiredVz = nz * maxSpeed;
    isSprintingNow = canSprint && slowDown > 0.72;
  }

  const accel = (isControlled ? P.ACCEL_CONTROLLED : P.ACCEL_AI) * gkMult * WEATHER_RULES.accel * (player.paceMult ? AMP.ACCEL : 1); // snow: slower to get going
  const desSp = Math.hypot(desiredVx, desiredVz);
  const plain = smoothArrive || player.isGK; // keepers keep their old footwork (set position, rush, smother)
  if (plain) {
    // a plain blend toward the wanted velocity
    const blend = 1 - Math.exp(-accel * dt * 0.45);
    let dvx = (desiredVx - player.vel.x) * blend;
    let dvz = (desiredVz - player.vel.z) * blend;
    if (maxAccel > 0) {
      // no instant velocity snaps (a keeper re-setting his feet, not a hovercraft)
      const dv = Math.hypot(dvx, dvz);
      const cap = maxAccel * WEATHER_RULES.accel * dt;
      if (dv > cap) {
        dvx *= cap / dv;
        dvz *= cap / dv;
      }
    }
    player.vel.x += dvx;
    player.vel.z += dvz;
  } else {
    // Outfield runs carry weight: sprint build-up, speed-dependent turning, a plant before a reversal
    steerRun(player, desiredVx, desiredVz, desSp, dt, {
      startRate: accel * 0.45,
      jogSpeed,
      sprintSpeed,
      jogTop: jogSpeed * (player.hasBall ? P.DRIBBLE_JOG : 1),
      paceNorm,
      isControlled,
    });
  }

  // Integrate position
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.speed = Math.hypot(player.vel.x, player.vel.z);

  // Stamina drain / recovery
  if (isSprintingNow && player.speed > jogSpeed * 0.95) {
    const drain = (isControlled ? 0.23 : 0.18) * (player.dopingBoost ? MOMENTUM_TUNING.DRAIN_MULT : 1) * (player.legend ? LEGEND_TUNING.DRAIN_MULT : 1);
    player.stamina = clamp(player.stamina - drain * dt, 0, 1);
  } else {
    // (OPASKA KAPITANA: near his captain a man gets his breath back faster, captain.js)
    const regen =
      (player.speed < 0.8 ? 0.31 : isControlled ? 0.21 : 0.27) *
      (player.dopingBoost ? MOMENTUM_TUNING.REGEN_MULT : 1) *
      (player.captainAura ? CAPTAIN_TUNING.REGEN : 1) *
      (player.legend ? LEGEND_TUNING.REGEN_MULT : 1);
    player.stamina = clamp(player.stamina + regen * dt, 0, 1);
  }

  // Smooth facing orientation. Facing the point of interest vs the run direction switches with a little
  // hysteresis on the speed (no turning sideways and back while jogging around FACE_MOVE_*); the ball carrier
  // keeps the old crisp switch (his facing places the ball).
  const yaw0 = player.yaw;
  let faceTarget = !!facePoint;
  if (facePoint && !faceLock) {
    if (player.hasBall) faceTarget = player.speed < 2.2;
    else {
      if (player.speed > P.FACE_MOVE_ON) player.faceMoving = true;
      else if (player.speed < P.FACE_MOVE_OFF) player.faceMoving = false;
      faceTarget = !player.faceMoving;
    }
  }
  if (facePoint && faceTarget && (faceLock || player.speed < 2.6)) {
    const fy = yawFromDir(facePoint.x - player.pos.x, facePoint.z - player.pos.z, player.yaw);
    player.yaw = lerpAngle(player.yaw, fy, 1 - Math.exp(-12 * dt));
  } else if (player.speed > 0.35) {
    // He faces his run, and turns toward where he wants to go ahead of it (MOVE_TUNING.FACE_LEAD): the
    // body answers the stick at once while the momentum still carries him
    let hx = player.vel.x / player.speed;
    let hz = player.vel.z / player.speed;
    if (!plain && desSp > jogSpeed * 0.5) {
      const wx = desiredVx / desSp;
      const wz = desiredVz / desSp;
      const dot = hx * wx + hz * wz;
      const lead = MOVE_TUNING.FACE_LEAD + (1 - MOVE_TUNING.FACE_LEAD) * clamp(-dot / 0.7, 0, 1);
      hx += (wx - hx) * lead;
      hz += (wz - hz) * lead;
    }
    const moveYaw = yawFromDir(hx, hz, player.yaw);
    player.yaw = lerpAngle(player.yaw, moveYaw, 1 - Math.exp(-15 * dt));
  } else if (facePoint) {
    const fy = yawFromDir(facePoint.x - player.pos.x, facePoint.z - player.pos.z, player.yaw);
    player.yaw = lerpAngle(player.yaw, fy, 1 - Math.exp(-10 * dt));
  }
  if (turnRate > 0) {
    const maxTurn = turnRate * dt;
    player.yaw = normalizeAngle(yaw0 + clamp(normalizeAngle(player.yaw - yaw0), -maxTurn, maxTurn));
  }

  // Animation state (unless overridden by kick/tackle/dive/celebrate), with hysteresis on the thresholds so
  // the gait does not flick idle / run / sprint every other frame around them
  if (player.kickTimer <= 0 && player.tackleTimer <= 0 && player.diveTimer <= 0) {
    const prev = player.animState;
    if (player.speed < (prev === 'idle' ? 0.7 : 0.45)) {
      player.animState = 'idle';
    } else if (
      (isSprintingNow && player.speed > jogSpeed * (prev === 'sprint' ? 0.9 : 0.97)) ||
      (prev === 'sprint' && player.speed > jogSpeed * 1.03)
    ) {
      player.animState = 'sprint';
    } else {
      player.animState = 'run';
    }
  }
}

/**
 * The weight of an outfielder's run (MOVE_TUNING). desVx / desVz: the velocity he wants (desSp its length).
 *  - no target: a hard brake to a stop
 *  - below FREE_SPEED: he sets off in any direction at once (blend at startRate)
 *  - above it: the run direction turns at a rate that falls with the speed (and with the ball), the speed
 *    itself builds fast up to his jog and slower beyond it, and a sharp turn costs speed: past CUT_FULL
 *    he keeps his line and brakes until he can set off the other way
 */
function steerRun(player, desVx, desVz, desSp, dt, { startRate, jogSpeed, sprintSpeed, jogTop, paceNorm, isControlled }) {
  const M = MOVE_TUNING;
  const wx = WEATHER_RULES.accel;
  const vx = player.vel.x;
  const vz = player.vel.z;
  const cur = Math.hypot(vx, vz);
  if (desSp < 0.05) {
    brakeRun(player, dt, isControlled);
    return;
  }
  const startBlend = 1 - Math.exp(-startRate * dt);
  if (cur < M.FREE_SPEED) {
    // first step: straight toward the wanted direction (the sprint share is added once he is running)
    const k = Math.min(desSp, jogTop * 1.08) / desSp;
    player.vel.x += (desVx * k - vx) * startBlend;
    player.vel.z += (desVz * k - vz) * startBlend;
    return;
  }
  let hx = vx / cur;
  let hz = vz / cur;
  const dx = desVx / desSp;
  const dz = desVz / desSp;
  const ang = Math.acos(clamp(hx * dx + hz * dz, -1, 1));
  // Tired legs lose a little lateral grip at speed. Keep the first step
  // responsive and let a player who slows down before a cut turn tightly.
  const fatigue = clamp((0.42 - player.stamina) / 0.42, 0, 1);
  const loaded = clamp((cur - M.FREE_SPEED) / Math.max(1, sprintSpeed - M.FREE_SPEED), 0, 1);
  const agility = (M.AGILITY_MIN + paceNorm * M.AGILITY_PACE) * (1 - 0.16 * fatigue * loaded);

  // Run direction: turns toward the wanted one, tighter the slower he goes
  if (ang > 1e-4) {
    let rate;
    let ballK = 1;
    if (cur <= jogSpeed) {
      const u = clamp((cur - M.FREE_SPEED) / Math.max(0.1, jogSpeed - M.FREE_SPEED), 0, 1);
      rate = M.TURN_FREE + (M.TURN_JOG - M.TURN_FREE) * u;
      if (player.hasBall) ballK = 1 + (M.BALL_TURN_JOG - 1) * u;
    } else {
      const u = clamp((cur - jogSpeed) / Math.max(0.1, sprintSpeed - jogSpeed), 0, 1);
      rate = M.TURN_JOG + (M.TURN_SPRINT - M.TURN_JOG) * u;
      if (player.hasBall) ballK = M.BALL_TURN_JOG + (M.BALL_TURN_SPRINT - M.BALL_TURN_JOG) * u;
    }
    // planting for a reversal: he holds his line while he brakes
    const plant = 1 - clamp((ang - (M.CUT_FULL - 0.45)) / 0.45, 0, 1);
    const turn = Math.min(ang, rate * ballK * agility * wx * plant * dt);
    if (turn > 0) {
      const s = (hx * dz - hz * dx >= 0 ? 1 : -1) * Math.sin(turn);
      const c = Math.cos(turn);
      const nx = hx * c - hz * s;
      hz = hx * s + hz * c;
      hx = nx;
    }
  }

  // Speed: a sharp turn costs some of it, a reversal all of it
  const cutT = clamp((ang - M.CUT_FROM) / (M.CUT_FULL - M.CUT_FROM), 0, 1);
  const cut = cutT * cutT * (3 - 2 * cutT);
  const target = desSp * (1 - cut) * (1 - 0.32 * loaded * cut);
  let sp = cur;
  if (target > sp) {
    if (sp < jogTop) sp += (Math.min(target, jogTop * 1.08) - sp) * startBlend;
    else sp += (target - sp) * (1 - Math.exp(-M.SPRINT_RATE * agility * wx * dt));
  } else if (target > sp * 0.5) {
    sp += (target - sp) * (1 - Math.exp(-M.EASE_RATE * dt));
  } else {
    const brake = (isControlled ? M.BRAKE_CONTROLLED : M.BRAKE_AI) * wx;
    sp = Math.max(target, sp - brake * dt);
  }
  player.vel.x = hx * sp;
  player.vel.z = hz * sp;
}

/** Hard brake along his own line (stick released, arrived): a sprint takes a stride or two to stop. */
export function brakeRun(player, dt, isControlled = false) {
  const cur = Math.hypot(player.vel.x, player.vel.z);
  const drop = (isControlled ? MOVE_TUNING.BRAKE_CONTROLLED : MOVE_TUNING.BRAKE_AI) * WEATHER_RULES.accel * dt;
  if (cur <= drop || cur < 0.05) {
    player.vel.x = 0;
    player.vel.z = 0;
    return;
  }
  const k = (cur - drop) / cur;
  player.vel.x *= k;
  player.vel.z *= k;
}

/**
 * Stamina gate for an AI sprint call, with a little hysteresis: once a player drops under `min` he gets his
 * breath back (PACE_TUNING.STAMINA_REST) before he sprints again, instead of sprint / jog / sprint every few
 * frames right at the threshold.
 */
function staminaOk(player, min) {
  if (player.stamina < min) {
    player.staminaRest = true;
    return false;
  }
  if (player.staminaRest && player.stamina < min + PACE_TUNING.STAMINA_REST) return false;
  player.staminaRest = false;
  return true;
}

/**
 * Assigns non-overlapping tactical roles for AI players once per frame so teams NEVER clump!
 */
export function assignTeamAIRoles(players, ball, controlledId, prevRoles = null) {
  const redOutfield = [];
  const blueOutfield = [];
  // per team: one controlled id, or (MECZ WE CZWORO, seats.js) a list of them
  const ctrlList = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const redCtrls = ctrlList(typeof controlledId === 'object' && controlledId !== null && !Array.isArray(controlledId) ? controlledId.red : controlledId);
  const blueCtrls = ctrlList(typeof controlledId === 'object' && controlledId !== null && !Array.isArray(controlledId) ? controlledId.blue : null);

  for (const p of players) {
    if (p.isGK) continue;
    if (p.team === 'red') redOutfield.push(p);
    else blueOutfield.push(p);
  }

  const distToBall = (p) => Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z);
  // Sticky: the previous presser keeps the job until someone is PRESSER_SWAP_MARGIN nearer the ball
  // A beaten presser (stumbling / backing off after a failed lunge) hands the job to the next man (the cover steps up)
  const beaten = (p) => p.stunTimer > 0 || (p.pressRecover || 0) > 0;
  const sticky = (sorted, prevId) => {
    if (sorted.length >= 2 && beaten(sorted[0]) && !beaten(sorted[1])) {
      sorted = [sorted[1], sorted[0], ...sorted.slice(2)];
    }
    if (!prevId || sorted.length < 2 || sorted[0].id === prevId) return sorted;
    const prev = sorted.find((p) => p.id === prevId);
    if (!prev || beaten(prev) || distToBall(prev) > distToBall(sorted[0]) + PRESS_TUNING.PRESSER_SWAP_MARGIN) return sorted;
    return [prev, ...sorted.filter((p) => p !== prev)];
  };

  const blueCandidates = blueCtrls.length ? blueOutfield.filter((p) => !blueCtrls.includes(p.id)) : blueOutfield;
  blueCandidates.sort((a, b) => distToBall(a) - distToBall(b));
  const blueOrder = sticky(blueCandidates, prevRoles?.bluePresserId);
  const bluePresserId = blueOrder[0]?.id || null;
  const blueCoverId = blueOrder[1]?.id || null;
  const blueClosestAiId = bluePresserId;

  // Among non-controlled Red outfielders, designate at most one nearby helper to chase loose ball / press
  const redNonControlled = sticky(
    redOutfield.filter((p) => !redCtrls.includes(p.id)).sort((a, b) => distToBall(a) - distToBall(b)),
    prevRoles?.redClosestAiId
  );
  const redClosestAiId = redNonControlled[0]?.id || null;

  return {
    bluePresserId,
    blueCoverId,
    blueClosestAiId,
    redClosestAiId,
  };
}

// Long-range keeper assist ramps in from LONG_SHOT_FROM to LONG_SHOT_FROM + LONG_SHOT_SPAN units from goal
const LONG_SHOT_FROM = 16;
const LONG_SHOT_SPAN = 10;
const LONG_SHOT_DIVE_WINDOW = 0.42; // s before the ball reaches him: when a long-shot dive is thrown
// Direct free kick (setPieces.js freeKickKeeperAct marks gk.gkFreeKickSeq): he has seen it set up, so he waits
// on his toes, follows the curl as it bends (FK_CURVE_READ_MIN .. 1 with his rating) and throws the dive in
// the last FK_DIVE_WINDOW s, timed to put the gloves on the ball (FK_TIMED share of the exact burst).
const FK_DIVE_WINDOW = 0.3;
const FK_CURVE_READ_MIN = 0.55;
const FK_TIMED = 0;
const FK_SHUFFLE = 0.3; // share of the usual side-step speed while he waits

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

/**
 * A keeper's dive / fall stays in front of his goal (the band [a, b]), but a keeper caught outside it (up the
 * pitch after a raid, wide of the posts) is never pulled into it: the band then reaches out to where he was,
 * so he can only come back towards it. (Clamping straight into the band teleported a keeper who dived 30 m
 * out onto the edge of his box: a second keeper appeared there, in the replays too.)
 */
function keeperBand(v, prev, a, b) {
  return clamp(v, Math.min(a, b, prev), Math.max(a, b, prev));
}

/** Clears every transient keeper action (kickoffs, set pieces). */
/**
 * No AI running (goal celebration, after a cutscene): a keeper still in the air finishes his dive, lands,
 * lies for a beat and gets up. Returns true while he is busy with that.
 */
export function settleGoalkeeperFall(gk, dt) {
  const T = GK_TUNING;
  if (gk.diveTimer > 0) {
    gk.diveTimer = Math.max(0, gk.diveTimer - dt);
    gk.gkDiveElapsed = (gk.gkDiveElapsed || 0) + dt;
    gk.animState = 'dive';
    const z0 = gk.pos.z;
    gk.pos.x += gk.vel.x * dt;
    gk.pos.z += gk.vel.z * dt;
    const decay = gk.gkDiveKind === 'smother' ? 3.6 : T.DIVE_DECAY;
    gk.vel.x *= Math.exp(-decay * dt);
    gk.vel.z *= Math.exp(-decay * dt);
    gk.pos.z = keeperBand(gk.pos.z, z0, -PITCH.GOAL_HALF_WIDTH - 2.2, PITCH.GOAL_HALF_WIDTH + 2.2);
    gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
    if (gk.diveTimer === 0) {
      gk.gkDownTimer = T.DIVE_DOWN_SEC * 1.4;
      gk.vel.x = 0;
      gk.vel.z = 0;
      gk.speed = 0;
      gk.gkPose = gk.gkDiveKind === 'smother' ? 'smother' : 'down';
    }
    return true;
  }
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
      gk.gkPose = gk.hasBall ? 'hold' : null;
      gk.animState = 'idle';
      clearSaveState(gk);
    }
    return true;
  }
  return false;
}

/**
 * Caught it in the air (matchEngine _giveBallTo keeps the dive): the flight carries on with the ball in his
 * gloves, he lands on it, lies a beat (CATCH_DOWN_SEC) and gets up holding it. The hold timer waits meanwhile
 * (the ball stays protected) and he cannot distribute. Returns true while he is busy with that.
 */
export function stepGoalkeeperCatchFall(gk, dt) {
  if (!(gk.diveTimer > 0) && !(gk.gkDownTimer > 0)) return false;
  const T = GK_TUNING;
  const goalX = ownGoalX(gk.team);
  const fwdX = teamAttackDir(gk.team);
  const inX = goalX + fwdX * 0.3;
  const outX = goalX + fwdX * PITCH.PENALTY_DEPTH;
  gk.animState = 'dive';
  if (gk.diveTimer > 0) {
    gk.diveTimer = Math.max(0, gk.diveTimer - dt);
    gk.gkDiveElapsed = (gk.gkDiveElapsed || 0) + dt;
    const decay = gk.gkDiveKind === 'smother' ? 3.6 : T.DIVE_DECAY;
    gk.vel.x *= Math.exp(-decay * dt);
    gk.vel.z *= Math.exp(-decay * dt);
    if (gk.diveTimer === 0) {
      gk.gkDownTimer = T.CATCH_DOWN_SEC * (gk.gkDiveKind === 'smother' ? 0.8 : 1);
      gk.vel.x *= 0.6;
      gk.vel.z *= 0.6;
      gk.gkPose = gk.gkDiveKind === 'smother' ? 'smother' : 'down';
    }
  } else {
    gk.gkDownTimer = Math.max(0, gk.gkDownTimer - dt);
    const slide = Math.exp(-T.LAND_SLIDE_DECAY * dt);
    gk.vel.x *= slide;
    gk.vel.z *= slide;
    if (gk.gkDownTimer === 0) {
      gk.vel.x = 0;
      gk.vel.z = 0;
      gk.diveDir = 0;
      gk.gkDiveKind = null;
      gk.gkDiveLift = 0;
      gk.gkDiveElapsed = 0;
      gk.gkPose = 'hold';
      gk.animState = 'idle';
      gk.gkRecoverT = T.RECOVER_SEC;
      clearSaveState(gk);
    }
  }
  gk.pos.x = keeperBand(gk.pos.x + gk.vel.x * dt, gk.pos.x, inX, outX);
  gk.pos.z = keeperBand(gk.pos.z + gk.vel.z * dt, gk.pos.z, -PITCH.GOAL_HALF_WIDTH - 2.2, PITCH.GOAL_HALF_WIDTH + 2.2);
  gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
  return true;
}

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
  p.gkLongShot = 0;
  p.gkPositioning = false;
  p.gkTgtX = NaN;
  p.gkTgtZ = NaN;
  p.gkFaceRun = false;
  p.gkSetLatch = 0;
  p.gkSupportT = 0;
  p.gkRecoverT = 0;
  p.gkRushT = 0;
  p.gkLobKey = null;
  p.gkHoldSpot = null;
  clearSaveState(p);
}

/**
 * Keeper footwork toward a positioning spot: the spot is low-pass filtered (no jerks from the carrier's touches or
 * possession flips), he arrives with an eased stop, faces the ball while side-stepping / backpedalling near the spot
 * and only turns to run when it is far, with capped acceleration and turn rate. Returns his distance to the spot.
 */
function keeperMoveTo(gk, tx, tz, dt, wasPositioning, { sprintFrom = 2.4, speedMult = 1, facePoint = null, arrivalRadius = 0.16 } = {}) {
  const T = GK_TUNING;
  if (!wasPositioning || !Number.isFinite(gk.gkTgtX) || !Number.isFinite(gk.gkTgtZ)) {
    // (re)start from where he is going right now: no snap toward a spot he was not heading for
    gk.gkTgtX = gk.pos.x + gk.vel.x * 0.12;
    gk.gkTgtZ = gk.pos.z + gk.vel.z * 0.12;
  }
  if (!wasPositioning || !Number.isFinite(gk.gkTgtVx)) {
    gk.gkTgtVx = 0;
    gk.gkTgtVz = 0;
  }
  const a = 1 - Math.exp(-T.TARGET_SMOOTH * dt);
  const ox = gk.gkTgtX;
  const oz = gk.gkTgtZ;
  gk.gkTgtX += (tx - gk.gkTgtX) * a;
  gk.gkTgtZ += (tz - gk.gkTgtZ) * a;
  // how fast the spot itself drifts (fed forward: he moves with it instead of trailing it)
  let lvx = (gk.gkTgtX - ox) / Math.max(dt, 1e-3);
  let lvz = (gk.gkTgtZ - oz) / Math.max(dt, 1e-3);
  const ll = Math.hypot(lvx, lvz);
  if (ll > T.LEAD_MAX) {
    lvx *= T.LEAD_MAX / ll;
    lvz *= T.LEAD_MAX / ll;
  }
  gk.gkTgtVx += (lvx - gk.gkTgtVx) * a;
  gk.gkTgtVz += (lvz - gk.gkTgtVz) * a;
  gk.gkPositioning = true;
  const d = Math.hypot(gk.gkTgtX - gk.pos.x, gk.gkTgtZ - gk.pos.z);
  if (gk.gkFaceRun) {
    if (d < T.FACE_LOCK_ON) gk.gkFaceRun = false;
  } else if (d > T.FACE_LOCK_OFF) gk.gkFaceRun = true;
  // just up off the grass: the first steps are slower
  const rec = gk.gkRecoverT > 0 ? T.RECOVER_SPEED + (1 - T.RECOVER_SPEED) * (1 - gk.gkRecoverT / T.RECOVER_SEC) : 1;
  movePlayerToward(gk, gk.gkTgtX, gk.gkTgtZ, dt, {
    sprint: d > sprintFrom,
    speedMult: speedMult * rec,
    arrivalRadius,
    facePoint,
    smoothArrive: true,
    faceLock: !gk.gkFaceRun && !!facePoint,
    turnRate: T.TURN_RATE,
    maxAccel: T.MOVE_MAX_ACCEL,
    leadVel: { x: gk.gkTgtVx, z: gk.gkTgtVz },
  });
  return d;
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
  const { ball, players, actions, owner } = ctx;
  const difficulty = tuningFor(gk, ctx);
  const T = GK_TUNING;
  const isRed = gk.team === 'red';
  const goalX = ownGoalX(gk.team);
  const fwdX = teamAttackDir(gk.team);
  const teammates = players.filter((p) => p.team === gk.team);
  const opponents = players.filter((p) => p.team !== gk.team);
  const norm = gkSkillNorm(gk, difficulty);
  if (gk.gkDownTimer === undefined) resetGoalkeeperState(gk);
  const wasPositioning = gk.gkPositioning;
  const prevPose = gk.gkPose;
  gk.gkPositioning = false;
  if (gk.gkRushT > 0) gk.gkRushT = Math.max(0, gk.gkRushT - dt);
  if (gk.gkRecoverT > 0) gk.gkRecoverT = Math.max(0, gk.gkRecoverT - dt);
  if (gk.gkSetLatch > 0) gk.gkSetLatch = Math.max(0, gk.gkSetLatch - dt);
  if (gk.gkSupportT > 0) gk.gkSupportT = Math.max(0, gk.gkSupportT - dt);
  if (!gk.hasBall) {
    gk.gkHoldSpot = null;
    gk.gkFeetT = 0;
  }

  // ZAMACH-ZMYŁKA (skillMoves.js startFakeShot): he bought the fake shot and is rooted for a moment
  // (p.fakedTimer, ticked by MatchEngine._tickPlayerTimers); a dive already on its way plays out
  if (gk.fakedTimer > 0 && !gk.hasBall && !(gk.diveTimer > 0) && !(gk.gkDownTimer > 0)) {
    const brake = Math.exp(-10 * dt);
    gk.vel.x *= brake;
    gk.vel.z *= brake;
    gk.pos.x += gk.vel.x * dt;
    gk.pos.z += gk.vel.z * dt;
    gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
    gk.gkPose = 'set';
    gk.animState = 'idle';
    return;
  }

  // 1. Holding the ball after a catch/pickup -> hold briefly then distribute safely
  if (gk.hasBall) {
    // caught in the air: lands with it first
    if (stepGoalkeeperCatchFall(gk, dt)) return;
    gk.diveTimer = 0;
    gk.diveDir = 0;
    gk.gkDownTimer = 0;
    gk.gkDiveKind = null;
    gk.gkDiveLift = 0;
    gk.gkDiveAngle = 0;
    gk.gkDiveElapsed = 0;

    const target = findBestPassTarget(gk, teammates, opponents, fwdX, 0, {
      allowGK: false,
      preferForward: true,
      minDist: 6.0,
      maxDist: 36.0,
    });

    // At his feet (a back pass, a loose ball, or the human let go of him with it, Q): the back-pass rule, no
    // picking it up. He settles it, faces the pass and plays it on with his feet like an outfielder (sooner
    // with a man closing in); with nobody to find he boots it clear.
    if (!(gk.gkHoldTimer > 0) && gk.gkPose !== 'hold') {
      gk.gkFeetT = (gk.gkFeetT || 0) + dt;
      if (!gk.gkHoldSpot) gk.gkHoldSpot = { x: gk.pos.x + gk.vel.x * 0.12, z: gk.pos.z + gk.vel.z * 0.12 };
      movePlayerToward(gk, gk.gkHoldSpot.x, gk.gkHoldSpot.z, dt, {
        sprint: false,
        speedMult: 0.5,
        arrivalRadius: 0.2,
        facePoint: target ? target.pos : { x: gk.pos.x + fwdX * 10, z: 0 },
        smoothArrive: true,
        turnRate: T.TURN_RATE,
        maxAccel: T.MOVE_MAX_ACCEL * 0.6,
      });
      let oppDist = Infinity;
      for (const o of opponents) oppDist = Math.min(oppDist, Math.hypot(o.pos.x - gk.pos.x, o.pos.z - gk.pos.z));
      if (gk.gkFeetT < (oppDist < 6 ? T.FEET_SETTLE_PRESSED_SEC : T.FEET_SETTLE_SEC)) return;
      gk.gkFeetT = 0;
      const acc = difficulty?.aiPassAccuracy ?? 0.9;
      if (target) {
        const distToTarget = Math.hypot(target.pos.x - gk.pos.x, target.pos.z - gk.pos.z);
        if (oppDist < 8.5 && distToTarget > 15) actions.lobPass(gk, target, { accuracy: acc });
        else actions.groundPass(gk, target, { accuracy: acc });
      } else {
        actions.clearBall(gk, fwdX, gk.pos.z >= 0 ? 0.25 : -0.25, { feet: true });
      }
      return;
    }
    gk.gkPose = 'hold';
    gk.gkHoldTimer = Math.max(0, gk.gkHoldTimer - dt);

    // Absorb the catch: let the momentum run out over a step or two (never turn his back and trot back towards
    // his goal), stepping up a little if he caught it deep, facing the pass he is about to play
    if (!gk.gkHoldSpot) {
      // picked once, at the catch
      const fromGoal = (gk.pos.x - goalX) * fwdX;
      const stepUp = fromGoal < 2.2 ? 2.2 - fromGoal : 0;
      gk.gkHoldSpot = { x: gk.pos.x + gk.vel.x * 0.12 + fwdX * stepUp, z: gk.pos.z + gk.vel.z * 0.12 };
    }
    movePlayerToward(gk, gk.gkHoldSpot.x, gk.gkHoldSpot.z, dt, {
      sprint: false,
      speedMult: 0.5,
      arrivalRadius: 0.2,
      facePoint: target ? target.pos : { x: 0, z: 0 },
      smoothArrive: true,
      faceLock: true,
      turnRate: T.TURN_RATE,
      maxAccel: T.MOVE_MAX_ACCEL * 0.6,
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
    const x0 = gk.pos.x;
    const z0 = gk.pos.z;
    gk.pos.x += gk.vel.x * dt;
    gk.pos.z += gk.vel.z * dt;
    // leg save / star: a lunge on his feet, not a flight
    const onFeet = gk.gkDiveKind === 'leg' || gk.gkDiveKind === 'star';
    const decay = gk.gkDiveKind === 'smother' ? 3.6 : onFeet ? 7.5 : T.DIVE_DECAY;
    gk.vel.x *= Math.exp(-decay * dt);
    gk.vel.z *= Math.exp(-decay * dt);
    // stays between 0.3 and PENALTY_DEPTH in front of his own goal line
    const inX = goalX + fwdX * 0.3;
    const outX = goalX + fwdX * PITCH.PENALTY_DEPTH;
    gk.pos.x = keeperBand(gk.pos.x, x0, inX, outX);
    gk.pos.z = keeperBand(gk.pos.z, z0, -PITCH.GOAL_HALF_WIDTH - 2.2, PITCH.GOAL_HALF_WIDTH + 2.2);
    gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
    if (gk.diveTimer === 0 && onFeet) {
      // back into his stance (renderer: a quick recovery from the splits / the X)
      gk.vel.x *= 0.3;
      gk.vel.z *= 0.3;
      gk.diveDir = 0;
      gk.gkDiveKind = null;
      gk.gkPose = null;
      gk.animState = 'idle';
      gk.gkRecoverT = T.RECOVER_SEC;
      clearSaveState(gk);
      return;
    }
    if (gk.diveTimer === 0) {
      gk.gkDownTimer = T.DIVE_DOWN_SEC * (gk.gkDiveKind === 'smother' ? 0.75 : 1) * (1.15 - norm * 0.3);
      // lands and slides on (step 3 bleeds the speed off) instead of stopping dead
      gk.vel.x *= 0.7;
      gk.vel.z *= 0.7;
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.gkPose = gk.gkDiveKind === 'smother' ? 'smother' : 'down';
      actions?.gkLand?.(gk);
    }
    return;
  }

  // 3. On the grass after a dive -> get up (rebound window for attackers)
  if (gk.gkDownTimer > 0) {
    gk.gkDownTimer = Math.max(0, gk.gkDownTimer - dt);
    gk.animState = 'dive';
    const slide = Math.exp(-T.LAND_SLIDE_DECAY * dt);
    gk.vel.x *= slide;
    gk.vel.z *= slide;
    const inX = goalX + fwdX * 0.3;
    const outX = goalX + fwdX * PITCH.PENALTY_DEPTH;
    gk.pos.x = keeperBand(gk.pos.x + gk.vel.x * dt, gk.pos.x, inX, outX);
    gk.pos.z = keeperBand(gk.pos.z + gk.vel.z * dt, gk.pos.z, -PITCH.GOAL_HALF_WIDTH - 2.2, PITCH.GOAL_HALF_WIDTH + 2.2);
    gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
    if (gk.gkDownTimer === 0) {
      gk.vel.x = 0;
      gk.vel.z = 0;
      gk.speed = 0;
      gk.diveDir = 0;
      gk.gkDiveKind = null;
      gk.gkDiveLift = 0;
      gk.gkPose = null;
      gk.animState = 'idle';
      gk.gkRecoverT = T.RECOVER_SEC;
      clearSaveState(gk);
    }
    return;
  }

  // 4. Shot stopping: reaction delay -> read -> block or dive
  // a deliberate finesse curler (matchEngine ball.finesseSeq) is read a little late
  const finesseShot = ball.shotInFlight && ball.finesseSeq != null && ball.finesseSeq === ball.shotSeq;
  // Long-range assist (difficulty.gkLongShotAssist, offline presets and PvP): a shot from distance gives the keeper time to see it,
  // so the further out it was struck the quicker / truer his read (gk.gkLongShot is fixed per threat).
  const longShot = gk.gkLongShot || 0;
  const normEff = clamp(norm + 0.35 * longShot, 0, 1);
  const fkShot = ball.shotInFlight && gk.gkFreeKickSeq != null && gk.gkFreeKickSeq === ball.shotSeq;
  let curveScale =
    (T.CURVE_READ_MIN + (T.CURVE_READ_MAX - T.CURVE_READ_MIN) * normEff) *
    (finesseShot ? SHOT_STYLE_TUNING.FINESSE_GK_CURVE_READ + (1 - SHOT_STYLE_TUNING.FINESSE_GK_CURVE_READ) * longShot : 1);
  if (fkShot) curveScale = Math.max(curveScale, FK_CURVE_READ_MIN + (1 - FK_CURVE_READ_MIN) * norm);
  // BRAMKARZ SIĘ UCZY (keeperLearn.js): a finish of the human's he has already seen this match (0..1)
  const learnF =
    ball.shotInFlight && ball.learnSeq != null && ball.learnSeq === ball.shotSeq && ball.learnTeam !== gk.team ? ball.learnF || 0 : 0;
  if (learnF > 0) curveScale += (1 - curveScale) * KEEPER_LEARN_TUNING.CURVE_READ * learnF;
  // how much of the dive is timed to the gloves (long shot / free kick) and when it is thrown
  const timed = fkShot ? Math.max(longShot, FK_TIMED) : longShot;
  const diveWindow = fkShot ? FK_DIVE_WINDOW : LONG_SHOT_DIVE_WINDOW;
  // a keeper caught far up the pitch (a raid, keeper-up) does not throw saves at a shot into his empty net:
  // he is racing back (the positioning below), not diving from 30 m out
  const farOut = Math.abs(gk.pos.x - goalX) > PITCH.PENALTY_DEPTH + T.FAR_OUT_SAVE_M;
  const threat = farOut ? null : readIncomingThreat(ball, gk, curveScale);
  if (threat) {
    const key = ball.shotInFlight ? `s${ball.shotSeq}` : `t${ball.lastTouchPlayerId}`;
    if (gk.gkThreatKey !== key) {
      gk.gkThreatKey = key;
      const assist = difficulty?.gkLongShotAssist ?? 0;
      const shotDist = Math.hypot(ball.pos.x - goalX, ball.pos.z);
      gk.gkLongShot = assist > 0 ? assist * clamp((shotDist - LONG_SHOT_FROM) / LONG_SHOT_SPAN, 0, 1) : 0;
      const ls = gk.gkLongShot;
      const nRead = clamp(norm + 0.35 * ls, 0, 1);
      const reactMult = isRed ? 1 : difficulty?.gkReactionMult ?? 1;
      const unset = Math.hypot(gk.vel.x, gk.vel.z) > T.UNSET_SPEED;
      let react = (T.REACT_SLOW + (T.REACT_FAST - T.REACT_SLOW) * nRead) / Math.max(0.5, reactMult);
      if (Math.random() < T.READ_CHANCE_BASE + T.READ_CHANCE_SKILL * nRead) react = T.READ_REACT;
      react += (Math.random() * 2 - 1) * T.REACT_JITTER;
      if (unset) react += T.UNSET_REACT_PENALTY * (1 - ls);
      if (finesseShot) react += SHOT_STYLE_TUNING.FINESSE_GK_REACT_EXTRA * (1 - ls) * (1 - KEEPER_LEARN_TUNING.FINESSE_FREEZE_CUT * learnF); // the curler from outside the post freezes him (less once he knows it)
      react *= 1 - 0.4 * ls;
      react *= 1 - KEEPER_LEARN_TUNING.REACT_CUT * learnF; // he has seen this one before
      let err =
        gaussian() * T.READ_ERROR * (1.15 - 0.75 * nRead) * clamp(threat.speed / 35, 0.5, 1.4) * (1 - 0.55 * ls);
      if (Math.random() < T.MISTAKE_CHANCE * (1.4 - nRead) * (1 - 0.7 * ls)) {
        react += T.MISTAKE_EXTRA_REACT;
        err += (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6);
      }
      err *= 1 - KEEPER_LEARN_TUNING.ERR_CUT * learnF;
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

    // CHIP / LOB OVER HIM: the ball passes his plane out of reach and drops under the bar behind him. A dive
    // there only puts him on the grass under it (the chip that went in nine times out of ten): he backpedals
    // to the first plane where the drop comes into reach and saves there (block / dive below) in the last moment.
    // (a looping ball, falling between him and the line: not a high drive that is still rising, he dives at that)
    if (
      gk.gkLobKey !== gk.gkThreatKey &&
      cross.y > T.LOB_REACH_Y &&
      threat.y < PITCH.GOAL_HEIGHT + 0.4 &&
      threat.y < cross.y - 0.4 &&
      Math.hypot(ball.vel.x, ball.vel.z) < T.LOB_MAX_HSPEED
    ) {
      gk.gkLobKey = gk.gkThreatKey;
      // reading the loop over him takes a beat (the better the keeper, the shorter): rooted, then the backpedal
      const read = T.LOB_READ_DELAY * (1.25 - 0.5 * norm) * (1 - KEEPER_LEARN_TUNING.LOB_READ_CUT * learnF);
      if (read > 0.01) {
        gk.gkReactTimer = read;
        return;
      }
    }
    if (gk.gkLobKey === gk.gkThreatKey && (cross.y > T.LOB_REACH_Y || tLeft > T.LOB_SAVE_T)) {
      const lineX = goalX + fwdX * 0.35;
      let tx = lineX;
      let tz = threat.z;
      for (let k = 0; k <= 8; k++) {
        const px = gk.pos.x + (lineX - gk.pos.x) * (k / 8);
        const c = k === 0 ? cross : predictBallCrossing(ball, px, 1.9, { curveScale });
        if (c && c.y <= T.LOB_REACH_Y) {
          tx = px;
          tz = c.z;
          break;
        }
      }
      tz += gk.gkReadErr;
      const spd = T.LOB_BACK_SPEED_MIN + (T.LOB_BACK_SPEED_MAX - T.LOB_BACK_SPEED_MIN) * norm;
      const wx = tx - gk.pos.x;
      const wz = tz - gk.pos.z;
      const wd = Math.hypot(wx, wz);
      const v = Math.min(spd, wd * 5);
      const dvx = (wd > 1e-3 ? (wx / wd) * v : 0) - gk.vel.x;
      const dvz = (wd > 1e-3 ? (wz / wd) * v : 0) - gk.vel.z;
      const dl = Math.hypot(dvx, dvz);
      const sc = dl > T.LOB_BACK_ACCEL * dt ? (T.LOB_BACK_ACCEL * dt) / dl : 1;
      gk.vel.x += dvx * sc;
      gk.vel.z += dvz * sc;
      gk.pos.x += gk.vel.x * dt;
      gk.pos.z = keeperBand(gk.pos.z + gk.vel.z * dt, gk.pos.z, -PITCH.GOAL_HALF_WIDTH - 0.6, PITCH.GOAL_HALF_WIDTH + 0.6);
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.yaw = lerpAngle(gk.yaw, yawFromDir(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z, gk.yaw), 1 - Math.exp(-12 * dt));
      gk.animState = gk.speed > 0.8 ? 'run' : 'idle';
      gk.gkPose = 'set';
      return;
    }

    // a slow lob / chip dropping onto me (still within a stretch of the arms): stand tall and claim it
    const loopingAtMe = cross.y < T.STAND_TOP + 0.9 && Math.hypot(ball.vel.x, ball.vel.z) < 22;
    if (Math.abs(dz) <= T.BLOCK_REACH && (cross.y < T.STAND_TOP - 0.15 || loopingAtMe)) {
      // Ball is (nearly) at me: spread / shuffle into its path
      const vz = clamp(dz / tLeft, -T.BLOCK_SHUFFLE_SPEED, T.BLOCK_SHUFFLE_SPEED);
      gk.vel.x *= Math.exp(-10 * dt);
      gk.vel.z += (vz - gk.vel.z) * (1 - Math.exp(-T.BLOCK_VEL_RATE * dt)); // a quick side-step, not a snap
      gk.pos.x += gk.vel.x * dt;
      gk.pos.z += gk.vel.z * dt;
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.yaw = lerpAngle(gk.yaw, yawFromDir(fwdX, 0, gk.yaw), 1 - Math.exp(-14 * dt));
      gk.animState = 'idle';
      gk.gkPose = 'block';
      gk.gkSaveY = cross.y; // renderer: kneel / chest / overhead
      return;
    }

    // Long shot still far off: don't throw the dive yet (it would be over before the ball arrives).
    // Shuffle across toward the read point on the toes and only dive inside the last moment.
    if (timed > 0 && tLeft > diveWindow) {
      // (a free kick: he is set on his line behind the wall, only a step or two across before the dive)
      const shuffle = T.BLOCK_SHUFFLE_SPEED * (fkShot ? FK_SHUFFLE : 0.85);
      const vz = clamp(dz / Math.max(0.15, tLeft - diveWindow * 0.6), -shuffle, shuffle);
      gk.vel.x *= Math.exp(-8 * dt);
      gk.vel.z += (vz - gk.vel.z) * (1 - Math.exp(-14 * dt));
      gk.pos.x += gk.vel.x * dt;
      gk.pos.z = keeperBand(gk.pos.z + gk.vel.z * dt, gk.pos.z, -PITCH.GOAL_HALF_WIDTH - 0.6, PITCH.GOAL_HALF_WIDTH + 0.6);
      gk.speed = Math.hypot(gk.vel.x, gk.vel.z);
      gk.yaw = lerpAngle(gk.yaw, yawFromDir(fwdX, 0, gk.yaw), 1 - Math.exp(-12 * dt));
      gk.animState = gk.speed > 0.8 ? 'run' : 'idle';
      gk.gkPose = 'set';
      return;
    }

    // Save technique from the flight (gkSaves.js): a close-range strike with no time to get down -> the star;
    // a low ball arriving fast just beside him -> the boot goes out; otherwise a dive styled by the height
    const absDz = Math.abs(dz);
    if (ball.shotInFlight) {
      const ballDist = Math.hypot(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z);
      if (cross.y < T.LEG_SAVE_Y && tLeft < T.LEG_SAVE_T && absDz >= T.LEG_SAVE_DZ_MIN && absDz <= T.LEG_SAVE_DZ_MAX) {
        startFeetSave(gk, 'leg', dz, fwdX, cross.y, actions);
        return;
      }
      if (ballDist < T.STAR_SAVE_DIST && tLeft < T.STAR_SAVE_T && absDz < T.STAR_SAVE_DZ && cross.y < 2.15) {
        startFeetSave(gk, 'star', dz, fwdX, cross.y, actions);
        return;
      }
    }

    // Dive: choose stretch angle so the hands meet the ball height, then the lateral burst
    const L = T.BODY_REACH;
    const lift = clamp(cross.y - 1.2, 0.16, 1.05);
    const cosT = clamp((cross.y - lift * 0.85 - 0.25) / L, Math.cos(1.48), Math.cos(0.62));
    const theta = Math.acos(cosT);
    // Arms are only partly out if the ball arrives before the full stretch
    const stretchAtArrival = 0.32 + 0.68 * clamp(tLeft / T.DIVE_STRETCH_SEC, 0, 1);
    const lateralReach = Math.sin(theta * stretchAtArrival) * L;
    const need = Math.abs(dz) - lateralReach * 0.78;
    const k = T.DIVE_DECAY;
    const vmax = T.DIVE_SPEED_MIN + (T.DIVE_SPEED_MAX - T.DIVE_SPEED_MIN) * normEff;
    let v = need > 0 ? (need * k) / (1 - Math.exp(-k * Math.min(tLeft, T.DIVE_DURATION))) : 0;
    // Keepers explode off the mark: never a lazy dive
    v = clamp(v, vmax * 0.58, vmax);
    const diveDir = Math.sign(dz) || 1;
    if (timed > 0) {
      // Long shot / free kick: he has seen it all the way, so time the burst to put the gloves (not the hip) on the ball;
      // a ball coming at him high gets a short sideways push-off instead of a dive past it.
      const prog = 0.28 + 0.72 * clamp(tLeft / T.DIVE_STRETCH_SEC, 0, 1);
      const handOff = Math.sin(theta * prog) * L * 0.86;
      const disp = dz - diveDir * handOff;
      const travel = (1 - Math.exp(-k * Math.min(tLeft, T.DIVE_DURATION))) / k;
      const vExact = clamp(disp / travel, -vmax, vmax) * diveDir; // along diveDir (may be a small step back)
      v = v + (vExact - v) * timed;
    }

    // how much of what he can cover this one takes: a full-length, one-handed save beyond FULL_STRETCH
    const travelMax = (vmax * (1 - Math.exp(-k * Math.min(tLeft, T.DIVE_DURATION)))) / k;
    gk.gkSaveKind = pickDiveStyle(cross.y, absDz);
    gk.gkSaveY = cross.y;
    gk.gkSaveReach = clamp(absDz / Math.max(0.5, travelMax + lateralReach), 0, 1);
    gk.diveDir = diveDir;
    gk.diveTimer = T.DIVE_DURATION;
    gk.gkDiveDuration = T.DIVE_DURATION;
    gk.gkDiveElapsed = 0;
    gk.gkDiveTheta = theta;
    gk.gkDiveLift = lift;
    gk.gkDiveKind = 'dive';
    gk.gkPose = 'dive';
    gk.animState = 'dive';
    gk.vel.x = fwdX * 0.9;
    gk.vel.z = gk.diveDir * v;
    gk.yaw = yawFromDir(fwdX, 0, gk.yaw);
    actions?.gkDive?.(gk, cross.y > 1.65);
    return;
  }
  gk.trackingShot = false;
  gk.gkReactTimer = 0;
  if (gk.gkPose === 'set' || gk.gkPose === 'block') gk.gkPose = null;

  // 5. 1v1: attacker through on goal with nobody covering -> come off the line, smother at his feet.
  //    WYJŚCIE NA ŻĄDANIE: his human holds W / Y (ctx.keeperCall, matchEngine._stepKeeperCall) -> he comes at the
  //    carrier now, covered or not, as far as the edge of his area; let go, he is back to his own reading
  gk.gkCalled = false;
  if (owner && owner.team !== gk.team && !owner.isGK) {
    const dGoal = Math.hypot(owner.pos.x - goalX, owner.pos.z);
    const called = Boolean(ctx.keeperCall?.[gk.team]);
    if (called || (dGoal < T.RUSH_TRIGGER_DIST && Math.abs(owner.pos.z) < PITCH.PENALTY_HALF_WIDTH)) {
      const covered =
        !called &&
        teammates.some((m) => {
          if (m.isGK || m.stunTimer > 0) return false;
          const ahead = (owner.pos.x - m.pos.x) * fwdX > 0.4; // between carrier and goal
          return ahead && distPointToSegment(m.pos.x, m.pos.z, owner.pos.x, owner.pos.z, goalX, 0) < 1.4;
        });
      // once he has committed to come out he does not dither back to his line as a defender flickers across
      if (!covered) gk.gkRushT = 0.4;
      if (gk.gkRushT > 0) {
        gk.gkCalled = called;
        const dBall = Math.hypot(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z);
        // (called out: he dives at it only inside his area, out there it would be hands)
        const ballInBox =
          (ball.pos.x - goalX) * fwdX < PITCH.PENALTY_DEPTH && Math.abs(ball.pos.z) < PITCH.PENALTY_HALF_WIDTH;
        if (dBall < T.SMOTHER_RANGE && gk.tackleCooldown <= 0 && (!called || ballInBox)) {
          const nx = (ball.pos.x - gk.pos.x) / (dBall || 1);
          const nz = (ball.pos.z - gk.pos.z) / (dBall || 1);
          gk.diveDir = Math.sign(nz) || 1;
          gk.diveTimer = 0.42;
          gk.gkDiveDuration = 0.42;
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
          actions?.gkDive?.(gk, false);
          return;
        }
        const ux = (owner.pos.x - goalX) / (dGoal || 1);
        const uz = owner.pos.z / (dGoal || 1);
        let tx;
        let tz;
        if (called) {
          // at the carrier (just short of his feet: the smother above takes it from there), never out of his area
          const out = Math.max(1.5, dGoal - 1.2);
          tx = goalX + fwdX * clamp(ux * out * fwdX, 0, PITCH.PENALTY_DEPTH - T.CALL_BOX_PAD);
          tz = clamp(uz * out, -(PITCH.PENALTY_HALF_WIDTH - T.CALL_BOX_PAD), PITCH.PENALTY_HALF_WIDTH - T.CALL_BOX_PAD);
        } else {
          const out = clamp(dGoal - 2.3, 1.5, T.RUSH_MAX_OUT);
          tx = goalX + ux * out;
          tz = uz * out;
        }
        movePlayerToward(gk, tx, tz, dt, {
          sprint: true,
          speedMult: (0.98 + norm * 0.08) * (called ? T.CALL_SPEED_MULT : 1),
          arrivalRadius: 0.2,
          facePoint: ball.pos,
          smoothArrive: true,
          faceLock: Math.hypot(tx - gk.pos.x, tz - gk.pos.z) < T.FACE_LOCK_ON,
          turnRate: T.TURN_RATE * 1.3,
        });
        // the attacker right on him: he sets big (low, arms out wide), ready to spread into the star
        const onHim = Math.hypot(owner.pos.x - gk.pos.x, owner.pos.z - gk.pos.z) < T.STAR_SET_RANGE && gk.speed < 4.5;
        gk.gkPose = onHim ? 'spread' : null;
        return;
      }
    } else gk.gkRushT = 0;
  } else gk.gkRushT = 0;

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
        turnRate: T.TURN_RATE * 1.3,
      });
      gk.gkPose = null;
      return;
    }
  }

  // 7. Sweeper-keeper build-up support when own team has the ball, else angle-narrowing set position.
  // Own possession is remembered through a pass (SUPPORT_LATCH_SEC): no dash back to the line and out again
  // every time his team plays it.
  if (owner && owner.team === gk.team && !owner.isGK) gk.gkSupportT = T.SUPPORT_LATCH_SEC;
  else if (owner || (ball.shotInFlight && ball.shotTeam !== gk.team)) gk.gkSupportT = 0;
  if (gk.gkSupportT > 0) {
    const sref = owner && owner.team === gk.team ? owner.pos : ball.pos;
    const ownerFromGoal = (sref.x - goalX) * fwdX;
    const out = clamp(4.2 + ownerFromGoal * 0.14, 4.2, 8.2);
    let supportZ = clamp(sref.z * 0.35, -4.8, 4.8);
    // Gently shift away from a close pressing attacker so the back-pass lane stays clean
    let nearestOpp = null;
    let nearestOppD = Infinity;
    for (const o of opponents) {
      const d = Math.hypot(o.pos.x - gk.pos.x, o.pos.z - gk.pos.z);
      if (d < nearestOppD) {
        nearestOppD = d;
        nearestOpp = o;
      }
    }
    if (nearestOpp && nearestOppD < 11) {
      supportZ = clamp(supportZ + (gk.pos.z >= nearestOpp.pos.z ? 1.4 : -1.4), -5.2, 5.2);
    }
    const supportX = goalX + fwdX * out;
    keeperMoveTo(gk, supportX, supportZ, dt, wasPositioning, {
      sprintFrom: 4.0,
      speedMult: 0.88,
      arrivalRadius: 0.35,
      facePoint: sref,
    });
    gk.gkPose = null;
    return;
  }

  const ref = owner && owner.team !== gk.team ? owner.pos : ball.pos;
  const set = computeKeeperSetPosition(gk, ref.x, ref.z);
  // BRAMKARZ SIĘ UCZY: leaning toward the corner the human keeps beating him in (keeperLearn.js)
  if (gk.gkLearnShade && owner && owner.team !== gk.team) {
    const lim = PITCH.GOAL_HALF_WIDTH - T.POST_INSET;
    set.z = clamp(set.z + gk.gkLearnShade, -lim, lim);
  }
  const rawDist = Math.hypot(set.x - gk.pos.x, set.z - gk.pos.z);
  const threatClose = owner && owner.team !== gk.team && Math.hypot(owner.pos.x - goalX, owner.pos.z) < 24;
  if (threatClose) gk.gkSetLatch = T.SET_LATCH_SEC; // stays set through a pass / loose touch near his box
  const distToSet = keeperMoveTo(gk, set.x, set.z, dt, wasPositioning, {
    sprintFrom: 2.4,
    speedMult: T.SHUFFLE_SPEED_MULT * (gk.gkSetLatch > 0 && rawDist < 1.2 ? 0.8 : 1),
    arrivalRadius: 0.16,
    facePoint: ball.pos,
  });
  // 'set' (ready to react, gameplay stance) with hysteresis; 'ready' = on his toes while the ball is in his
  // half (visual only: a light crouch and side-steps instead of an upright jog)
  if (gk.gkSetLatch > 0 && distToSet < (prevPose === 'set' ? T.SET_EXIT_DIST : 0.6)) gk.gkPose = 'set';
  else if (!gk.gkFaceRun && Math.hypot(ball.pos.x - goalX, ball.pos.z) < T.READY_BALL_DIST) gk.gkPose = 'ready';
  else gk.gkPose = null;
}

/**
 * Save on his feet (gkSaves.js): 'leg' (the boot out at a low ball beside him) or 'star' (spread into an X at a
 * close-range strike). A short lunge toward the ball, no flight; he is back in his stance after it.
 */
function startFeetSave(gk, kind, dz, fwdX, y, actions) {
  const T = GK_TUNING;
  const dir = Math.sign(dz) || 1;
  const dur = kind === 'leg' ? T.LEG_SAVE_SEC : T.STAR_SAVE_SEC;
  gk.diveDir = dir;
  gk.diveTimer = dur;
  gk.gkDiveDuration = dur;
  gk.gkDiveElapsed = 0;
  gk.gkDiveTheta = 0;
  gk.gkDiveLift = 0;
  gk.gkDiveKind = kind;
  gk.gkSaveKind = kind;
  gk.gkSaveY = y;
  gk.gkSaveReach = kind === 'leg' ? clamp(Math.abs(dz) / T.LEG_REACH, 0, 1) : 0;
  gk.gkPose = 'dive';
  gk.animState = 'dive';
  const lunge = kind === 'leg' ? Math.min(Math.abs(dz) * 3, 4) : Math.min(Math.abs(dz) * 2.4, 3);
  gk.vel.x = fwdX * (kind === 'star' ? 1.6 : 0.6);
  gk.vel.z = dir * lunge;
  gk.yaw = yawFromDir(fwdX, 0, gk.yaw);
  actions?.gkDive?.(gk, false);
}

/**
 * Computes dynamic tactical support/defensive anchor for an outfield player.
 * (Also used by setPieces.js for the throw-in shape.)
 */
export function computeTacticalTarget(player, ball, owner, teammates, opponents) {
  const attackDir = teamAttackDir(player.team);
  const formation = player.paceMult ? FORMATIONS_AMP[player.team] : FORMATIONS_6V6[player.team]; // (AMP FUTBOL: seven)
  const home = mirrorSpot(formation[player.slotIndex] || formation[3]); // 1st-half anchor, turned for the 2nd

  const teamHasBall = owner && owner.team === player.team;
  const oppHasBall = owner && owner.team !== player.team;

  // Ball progress along pitch (-1 own goal .. +1 opponent goal)
  const ballProg = (ball.pos.x * attackDir) / PITCH.HALF_LENGTH;

  let tx = home.x;
  let tz = home.z;
  const tac = tacticOf(player); // the team's plan (tactics.js): line height / width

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
        // Wing/midfielder on same side makes overlapping flank run; far side crashes the cutback pocket on wide attacks!
        const sameSide = Math.sign(home.z || 1) === Math.sign(ball.pos.z || 1);
        if (sameSide && carrierProg > -5) {
          tx = clamp((carrierProg + 6.5) * attackDir, -24, 24);
          tz = Math.sign(home.z || 1) * clamp(Math.abs(home.z) + 4.5, 9.5, 15.2);
        } else if (!sameSide && Math.abs(owner.pos.z) > 7.0 && carrierProg > 5.0) {
          // Far-side midfielder arrives at the penalty-spot cutback zone for low crosses / pull-backs
          tx = clamp((PITCH.HALF_LENGTH - 9.8) * attackDir, -22.5, 22.5);
          tz = -Math.sign(owner.pos.z) * 3.6;
        } else if (myProg < carrierProg + 2.5) {
          tx = clamp((carrierProg + 3.0) * attackDir, -22, 22);
        }
      }

      // Passing-lane un-screening: if an opponent sits directly between carrier and an attacking runner,
      // shift laterally into the open passing window so teammates genuinely show for the ball!
      if (player.role === 'FWD' || player.role === 'MID') {
        const ldx = tx - owner.pos.x;
        const ldz = tz - owner.pos.z;
        const lLen = Math.hypot(ldx, ldz);
        if (lLen > 4.5 && lLen < 28) {
          let blocker = null;
          let blockDist = 1.75;
          for (const opp of opponents) {
            if (opp.isGK) continue;
            const dLane = distPointToSegment(opp.pos.x, opp.pos.z, owner.pos.x, owner.pos.z, tx, tz);
            if (dLane < blockDist) {
              const along = ((opp.pos.x - owner.pos.x) * ldx + (opp.pos.z - owner.pos.z) * ldz) / (lLen * lLen);
              if (along > 0.15 && along < 0.92) {
                blockDist = dLane;
                blocker = opp;
              }
            }
          }
          if (blocker) {
            // Perpendicular away from the screening defender (prefer space toward pitch center if near touchline)
            const px = -ldz / lLen;
            const pz = ldx / lLen;
            const sideOfBlocker = (blocker.pos.x - owner.pos.x) * px + (blocker.pos.z - owner.pos.z) * pz;
            let shiftSign = sideOfBlocker >= 0 ? -1 : 1;
            const candZ = tz + pz * shiftSign * 3.0;
            if (Math.abs(candZ) > PITCH.HALF_WIDTH - 2.2) shiftSign = -shiftSign;
            const shiftMag = 2.6 + (1.75 - blockDist) * 0.7;
            tx += px * shiftSign * shiftMag;
            tz += pz * shiftSign * shiftMag;
          }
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
    tx += attackDir * (tac.attShift[player.role] || 0);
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
    // the plan: higher / deeper line, narrower, squeezed towards the ball
    tx += attackDir * (tac.defShift[player.role] || 0);
    tz = tz * tac.defNarrow + (ball.pos.z - tz) * tac.ballPull;
    {
      const ownX = -attackDir * PITCH.HALF_LENGTH;
      if ((tx - ownX) * attackDir < 6.2) tx = ownX + attackDir * 6.2; // a deep block stays out of the 6-yard box
    }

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

// Empty net (the keeper went up for a late corner, keeperUp.js): his goal this far behind him -> shoot from
// up to RANGE when nobody stands in the lane (LANE)
const EMPTY_NET = Object.freeze({ GK_AWAY: 14, RANGE: 34, LANE: 1.4 });

const COS_LUNGE_MAX = Math.cos((PRESS_TUNING.LUNGE_MAX_ANGLE_DEG * Math.PI) / 180);
const COS_LUNGE_STILL = Math.cos((PRESS_TUNING.STILL_LUNGE_ANGLE_DEG * Math.PI) / 180);

// An AI player's lunge bleeds its burst off at these rates (updateOutfieldAI; lungeOutlook steps the same motion)
const AI_POKE_DECAY = 6.2;
const AI_SLIDE_DECAY = 3.3;
const LUNGE_STEP_SEC = 1 / 60;
const LUNGE_KINDS = ['poke', 'slide'];
// lungeOutlook scratch: the tackler mid-lunge, the carrier and the ball at his feet, stepped ahead
const _lungeMan = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: 0, tackleKind: 'poke' };
const _lungeCarrier = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: 0 };
const _lungeBall = { x: 0, z: 0 };
const _lungePick = { kind: 'poke', x: 0, z: 0 };

/**
 * How a lunge of `kind` thrown now along (dirX, dirZ) ends if the carrier keeps going as he is: the lunge
 * (the engine's burst, this file's decay) is stepped against the carrier and the ball at his feet, and the
 * first contact is read with the referee's own rules (fouls.js tackleContact / tackleFoulPicture).
 * 'clean' = the ball first with room to spare (PRESS_TUNING.LUNGE_BALL_FIRST), a fair challenge;
 * 'foul' = the man first, from behind, or a slide scything into him; 'miss' = it reaches nothing.
 */
function lungeOutlook(player, owner, ball, dirX, dirZ, kind) {
  const TT = TACKLE_TUNING;
  const slide = kind === 'slide';
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-4) return 'miss';
  const v0 =
    (PACE_TUNING.LUNGE_SPEED + clamp((player.stats.def - 60) / 35, 0, 1) * PACE_TUNING.LUNGE_SPEED_DEF) *
    (slide ? TT.SLIDE_SPEED_MULT : TT.POKE_SPEED_MULT);
  const m = _lungeMan;
  const c = _lungeCarrier;
  const b = _lungeBall;
  m.tackleKind = kind;
  m.pos.x = player.pos.x;
  m.pos.z = player.pos.z;
  m.vel.x = (dirX / len) * v0;
  m.vel.z = (dirZ / len) * v0;
  m.yaw = Math.atan2(dirX, dirZ);
  c.pos.x = owner.pos.x;
  c.pos.z = owner.pos.z;
  c.vel.x = owner.vel.x;
  c.vel.z = owner.vel.z;
  c.yaw = owner.yaw;
  b.x = ball.pos.x;
  b.z = ball.pos.z;
  const keep = Math.exp(-(slide ? AI_SLIDE_DECAY : AI_POKE_DECAY) * LUNGE_STEP_SEC);
  // (the engine reads the contact from the launch frame on, while tackleTimer > 0.05)
  const live = (slide ? TT.SLIDE_DURATION : TT.POKE_DURATION) - 0.05;
  for (let t = 0; t < live; t += LUNGE_STEP_SEC) {
    const hit = tackleContact(m, c, b);
    if (hit.wonBall || hit.bodyHit) {
      const pic = tackleFoulPicture(m, c, hit);
      return hit.wonBall && pic.p <= 0 && pic.lateBy <= -PRESS_TUNING.LUNGE_BALL_FIRST ? 'clean' : 'foul';
    }
    m.pos.x += m.vel.x * LUNGE_STEP_SEC;
    m.pos.z += m.vel.z * LUNGE_STEP_SEC;
    m.vel.x *= keep;
    m.vel.z *= keep;
    c.pos.x += c.vel.x * LUNGE_STEP_SEC;
    c.pos.z += c.vel.z * LUNGE_STEP_SEC;
    b.x += c.vel.x * LUNGE_STEP_SEC;
    b.z += c.vel.z * LUNGE_STEP_SEC;
  }
  return 'miss';
}

/**
 * The fair lunge that is on right now, or null: aimed at the ball where the carrier is taking it (not at
 * the man), a standing poke when that gets there, else a slide. { kind, x, z } (scratch, read at once).
 */
function pickCleanLunge(player, owner, ball) {
  for (const kind of LUNGE_KINDS) {
    const lead = kind === 'slide' ? PRESS_TUNING.LUNGE_LEAD_SLIDE_SEC : PRESS_TUNING.LUNGE_LEAD_SEC;
    const x = ball.pos.x + owner.vel.x * lead - player.pos.x;
    const z = ball.pos.z + owner.vel.z * lead - player.pos.z;
    if (lungeOutlook(player, owner, ball, x, z, kind) === 'clean') {
      _lungePick.kind = kind;
      _lungePick.x = x;
      _lungePick.z = z;
      return _lungePick;
    }
  }
  return null;
}

/**
 * The carrier is in or just outside `team`'s own penalty area (PRESS_TUNING.BOX_ZONE_PAD around it): there
 * the AI side defends with everything (aiPressCarrier cfg.box).
 */
export function inOwnBoxZone(team, pos) {
  const pad = PRESS_TUNING.BOX_ZONE_PAD;
  return Math.abs(pos.x - ownGoalX(team)) <= PITCH.PENALTY_DEPTH + pad && Math.abs(pos.z) <= PITCH.PENALTY_HALF_WIDTH + pad;
}

/**
 * One AI defender pressing the ball carrier (blue's presser / red's helper), PRESS_TUNING:
 * closes down goal-side, jockeys at JOCKEY_DIST (JOCKEY_DIST_CLOSE once engaged for cfg.engageSec) and
 * lunges only when engaged long enough, within cfg.range, from the front / side of the carrier's run, with
 * cfg.chance per check, and only when the lunge reads as a fair one (lungeOutlook: the ball first, not
 * through the man); otherwise he stays on his feet and keeps jockeying. Now and then he mistimes one anyway
 * (MISTIMED_CHANCE), and near his own goal a defender who has been beaten may still lunge from behind
 * (DESPERATE_CHANCE): that is where the fouls / penalties come from. Neither happens while his side is
 * on a warning after a foul (player.foulCalm, fouls.js awardFoul). Around his own penalty area an AI side
 * (cfg.box) goes in harder: it looks for the lunge more often, dives in far more readily when it is not on
 * (BOX_*: free kicks on the edge of the area, penalties) and the warning wears off sooner. After a failed lunge
 * (player.pressRecover, set by the engine) he just jockeys. cfg: { range, chance, engageSec, cooldown,
 * pressRange, speedMult, lateral?, box?, double? } (lateral: second presser's sideways offset; double:
 * PODWOJENIE, the human's team-mate goes straight round to the ball of a man holding it up). Returns true if it lunged.
 */
/**
 * A keeper with the ball in his hands: just caught it, holding it, or winding up a throw / punt. Nobody
 * challenges him then. With the ball at his feet (played out, a back pass) he is an ordinary carrier.
 */
export function keeperHoldsInHands(p) {
  return Boolean(p && p.isGK && p.hasBall && (p.gkHoldTimer > 0 || p.gkPose === 'hold' || p.kickWind?.hands));
}

function aiPressCarrier(player, owner, ball, dt, actions, cfg) {
  const T = PRESS_TUNING;
  const dx = owner.pos.x - player.pos.x;
  const dz = owner.pos.z - player.pos.z;
  const distToCarrier = Math.hypot(dx, dz);

  // Engage clock: time spent shadowing this carrier up close
  if (player.pressTargetId !== owner.id) {
    player.pressTargetId = owner.id;
    player.pressEngage = 0;
    player.pressStill = 0;
    player.lungeWait = 0;
  }
  if (player.lungeWait > 0) player.lungeWait = Math.max(0, player.lungeWait - dt);
  if (distToCarrier <= T.ENGAGE_RANGE) player.pressEngage = (player.pressEngage || 0) + dt;
  else player.pressEngage = Math.max(0, (player.pressEngage || 0) - T.ENGAGE_DECAY * dt);
  const recovering = (player.pressRecover || 0) > 0;
  const nearBox = Math.hypot(owner.pos.x - ownGoalX(player.team), owner.pos.z) < T.SECOND_PRESS_ZONE;
  const engaged = player.pressEngage >= cfg.engageSec * (nearBox ? T.BOX_ENGAGE_MULT : 1); // commits sooner near his goal

  // Angle vs the carrier's run: 1 = straight in front of him, -1 = right behind
  const sp = Math.hypot(owner.vel.x, owner.vel.z);
  // PODWOJENIE: a man holding it up faces where he looks (back to his man), however he shuffles
  const heldUp = Boolean(cfg.double) && !recovering && sp < T.DOUBLE_SLOW && (owner.shield || sp < T.STILL_SPEED);
  const run = sp > 1.5 && !heldUp;
  const fx = run ? owner.vel.x / sp : Math.sin(owner.yaw);
  const fz = run ? owner.vel.z / sp : Math.cos(owner.yaw);
  const cosFront = distToCarrier > 1e-3 ? -(dx * fx + dz * fz) / distToCarrier : 1;
  const myGoalX = ownGoalX(player.team);
  // Still clock: the carrier stands on the ball while this presser is engaged with him (PRESS_TUNING.STILL_*)
  const inHands = keeperHoldsInHands(owner);
  if (sp < T.STILL_SPEED && engaged && !recovering && !inHands) player.pressStill = (player.pressStill || 0) + dt;
  else player.pressStill = Math.max(0, (player.pressStill || 0) - dt * 3);
  const stepIn = heldUp ? 1 : clamp((player.pressStill - T.STILL_WAIT_SEC) / T.STILL_CLOSE_SEC, 0, 1);

  if (!inHands && owner.stealImmuneTimer <= 0 && (owner.pressGuardTimer || 0) <= 0 && player.tackleCooldown <= 0 && !recovering && distToCarrier <= cfg.range) {
    const goodAngle = cosFront >= (sp < T.STILL_SPEED || heldUp ? COS_LUNGE_STILL : COS_LUNGE_MAX);
    // (a booked man does not risk the second yellow: a slide from behind is a card, fouls.js)
    // (...nor does anyone hack at a man who is just standing there: he goes round to the ball instead)
    // (...nor right after a foul by his side: the whole team is on a warning for a while, a shorter one in front of its goal)
    const boxFight = Boolean(cfg.box) && inOwnBoxZone(player.team, owner.pos);
    // (PODWOJENIE: he comes to win the ball, not to give a free kick away in front of his own box: fair lunges only)
    const warned = (player.foulCalm || 0) > (boxFight ? T.BOX_CALM_CUT_SEC : 0) || Boolean(cfg.double);
    // (...and only a carrier who is getting away towards the goal is worth it, not one drifting wide or back out)
    const goalward = (Math.sign(myGoalX - owner.pos.x) * owner.vel.x) / Math.max(sp, 1e-3);
    const desperate =
      !goodAngle &&
      sp >= T.STILL_SPEED &&
      !warned &&
      !((player.yellowCards || 0) > 0) &&
      Math.abs(owner.pos.x - myGoalX) < T.DESPERATE_ZONE &&
      goalward >= T.DESPERATE_GOALWARD;
    // ZASTAWIENIE PIŁKI (shielding.js): a carrier holding it up with his back to this man gives him no clean
    // way in; now and then the frustrated presser goes through his back anyway (a foul from behind, often)
    if (!(engaged && goodAngle) && !desperate && owner.shield && !boxFight && !warned && !((player.yellowCards || 0) > 0)) {
      player.aiTackleCheckTimer = Math.max(0, (player.aiTackleCheckTimer || 0) - dt);
      if (player.aiTackleCheckTimer <= 0) {
        player.aiTackleCheckTimer = T.LUNGE_CHECK_SEC * (0.8 + Math.random() * 0.4);
        if (provokedLunge(player, owner, player.pressEngage || 0)) {
          player.lungeIntent = 'provoked';
          actions.tackle(player, dx, dz, cfg.cooldown);
          return true;
        }
      }
    }
    if ((engaged && goodAngle) || desperate) {
      player.aiTackleCheckTimer = Math.max(0, (player.aiTackleCheckTimer || 0) - dt);
      if (player.aiTackleCheckTimer <= 0) {
        // (he has made up his mind to go and is waiting for the ball to show: looks again every LUNGE_WAIT_STEP_SEC)
        const waiting = player.lungeWait > 0;
        player.aiTackleCheckTimer = waiting
          ? T.LUNGE_WAIT_STEP_SEC
          : T.LUNGE_CHECK_SEC * (boxFight ? T.BOX_CHECK_MULT : 1) * (0.8 + Math.random() * 0.4);
        // (player.lungeIntent: why he went, 'clean' / 'mistimed' / 'desperate'; read by scripts/sim_fouls.mjs only)
        if (desperate) {
          if (Math.random() < (boxFight ? T.BOX_DESPERATE_CHANCE : T.DESPERATE_CHANCE)) {
            player.lungeIntent = 'desperate';
            actions.tackle(player, dx, dz, cfg.cooldown);
            return true;
          }
        } else if (waiting || Math.random() < cfg.chance + (owner.animState === 'sprint' ? T.SPRINT_TOUCH_BONUS : 0) + (boxFight ? T.BOX_LUNGE_BONUS : 0)) {
          // He goes when the ball is there to be won; when it is not (the man is in the way, the carrier is
          // going away from him) he keeps his feet, stays with him and takes it the moment it shows within
          // LUNGE_WAIT_SEC. Rarely he mistimes one all the same.
          const clean = pickCleanLunge(player, owner, ball);
          if (clean) {
            player.lungeIntent = 'clean';
            player.lungeWait = 0;
            actions.tackle(player, clean.x, clean.z, cfg.cooldown, clean.kind);
            return true;
          }
          if (!waiting) {
            if (!warned && Math.random() < (boxFight ? T.BOX_MISTIMED_CHANCE : T.MISTIMED_CHANCE)) {
              player.lungeIntent = 'mistimed';
              actions.tackle(player, dx, dz, cfg.cooldown);
              return true;
            }
            player.lungeWait = T.LUNGE_WAIT_SEC;
            player.aiTackleCheckTimer = T.LUNGE_WAIT_STEP_SEC;
          }
        }
      }
    }
  }

  // Goal-side shadow point (between the carrier and our goal), a touch ahead of his run
  let gx = myGoalX - owner.pos.x;
  let gz = -owner.pos.z;
  const gl = Math.hypot(gx, gz) || 1;
  gx /= gl;
  gz /= gl;
  let stand = engaged && !recovering ? T.JOCKEY_DIST_CLOSE : T.JOCKEY_DIST;
  if (!recovering && nearBox) stand = Math.min(stand, T.JOCKEY_DIST_BOX);
  // A second presser (cfg.lateral) shadows off the goal line on the side he already is, so the two never stack
  let lx = 0;
  let lz = 0;
  if (cfg.lateral) {
    const side = Math.sign(dx * gz - dz * gx) || 1; // (player - carrier) . perp(g), perp(g) = (-gz, gx)
    lx = -gz * side * cfg.lateral;
    lz = gx * side * cfg.lateral;
  }
  const lead = engaged && !recovering ? 0 : T.JOCKEY_LEAD_SEC; // engaged: holds his line, the carrier has to come to him
  // ...unless the carrier just stands there: then he walks in on the ball (in front of the carrier's feet)
  const hold = 1 - stepIn;
  let inX = 0;
  let inZ = 0;
  if (stepIn > 0) {
    const aMe = Math.atan2(-dx, -dz); // where he is, seen from the carrier
    let dA = Math.atan2(fx, fz) - aMe; // how far round to the front of him
    dA = Math.atan2(Math.sin(dA), Math.cos(dA));
    const round = Math.abs(dA) > T.STILL_FRONT_RAD;
    const a = aMe + clamp(dA, -T.STILL_ORBIT_STEP, T.STILL_ORBIT_STEP);
    const r = round ? T.STILL_ORBIT_DIST : T.STILL_DIST;
    inX = Math.sin(a) * r;
    inZ = Math.cos(a) * r;
  }
  const sx = owner.pos.x + (gx * stand + lx) * hold + inX * stepIn;
  const sz = owner.pos.z + (gz * stand + lz) * hold + inZ * stepIn;
  const tx = clamp(sx + owner.vel.x * lead, -PITCH.HALF_LENGTH + 0.5, PITCH.HALF_LENGTH - 0.5);
  const tz = clamp(sz + owner.vel.z * lead, -PITCH.HALF_WIDTH + 0.5, PITCH.HALF_WIDTH - 0.5);
  const close = distToCarrier <= T.ENGAGE_RANGE;
  // A carrier running at him at pace: drop off at pace too (stays goal-side instead of being run over)
  const carrierFast = sp > T.MATCH_PACE_SPEED;
  movePlayerToward(player, tx, tz, dt, {
    sprint: ((!close && distToCarrier < cfg.pressRange) || (close && carrierFast)) && staminaOk(player, 0.22),
    speedMult: cfg.speedMult * (close && !carrierFast ? T.JOCKEY_SPEED_MULT : 1),
    arrivalRadius: stepIn > 0 ? 0.12 : 0.35,
    facePoint: owner.pos,
  });
  return false;
}

/**
 * Outfield AI for BOTH the 5 Red teammates and the 5 Blue outfield opponents.
 */
/**
 * The tuning an AI player plays to: the computer's side the chosen level (ctx.difficulty, with the adaptive AI),
 * the human side's AI mates the level as it was (ctx.mateDifficulty, constants.js MATE_DIFFICULTY).
 */
function tuningFor(player, ctx) {
  const human = ctx.humanTeams ? ctx.humanTeams.includes(player.team) : player.team !== 'blue';
  return (human && ctx.mateDifficulty) || ctx.difficulty;
}

/** RYTM MECZU: is the ball into this run on (nobody in the lane, he gets there first)? */
function throughOn(player, runner, opponents, dir) {
  const ahead = (runner.pos.x - player.pos.x) * dir;
  const dist = Math.hypot(runner.pos.x - player.pos.x, runner.pos.z - player.pos.z);
  if (ahead < 1.5 || dist < 4.5 || dist > 21 || runner.vel.x * dir < 1.5) return false;
  const tx = runner.pos.x + dir * 5;
  const tz = runner.pos.z + runner.vel.z * 0.4;
  if (cutMargin(opponents, player.pos.x, player.pos.z, tx, tz) < 0) return false;
  return opponents.every((o) => Math.hypot(o.pos.x - tx, o.pos.z - tz) > (o.isGK ? 5.5 : 2.4));
}

export function updateOutfieldAI(player, ctx, dt) {
  const { ball, players, owner, roles, actions } = ctx;
  const difficulty = tuningFor(player, ctx);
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

    // Active tackle lunge motion (distinct slide vs poke drag)
  if (player.tackleTimer > 0) {
    player.pos.x += player.vel.x * dt;
    player.pos.z += player.vel.z * dt;
    const decay = player.tackleKind === 'poke' ? AI_POKE_DECAY : AI_SLIDE_DECAY;
    player.vel.x *= Math.exp(-decay * dt);
    player.vel.z *= Math.exp(-decay * dt);
    player.speed = Math.hypot(player.vel.x, player.vel.z);
    player.animState = 'tackle';
    return;
  }

  const aiSpeedMult = isBlue ? difficulty.aiSpeedMult : 0.98;
  const isHumanTeam = ctx.humanTeams ? ctx.humanTeams.includes(player.team) : !isBlue;
  const opening = ctx.openingTeam === player.team;

  // KLEPKA RUN: just played a give-and-go pass (matchEngine sets player.oneTwo) -> sprint into the space
  // for the return ball; a pass already rolling to him is picked up by CASE 2 instead
  const oneTwo = player.oneTwo;
  if (oneTwo && oneTwo.t > 0 && !player.hasBall) {
    if (owner && owner.team !== player.team) {
      player.oneTwo = null;
    } else if (!(ball.ownerId === null && ball.passTargetId === player.id)) {
      const d = Math.hypot(oneTwo.tx - player.pos.x, oneTwo.tz - player.pos.z);
      movePlayerToward(player, oneTwo.tx, oneTwo.tz, dt, {
        sprint: d > 1.6 && staminaOk(player, 0.1),
        speedMult: aiSpeedMult,
        arrivalRadius: 0.6,
        facePoint: ball.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 1: THIS AI PLAYER HAS THE BALL (primarily Blue outfielders, or Red
  // briefly if control hasn't switched yet)
  // =========================================================================
  const rhythm = ctx.rhythm && !opening ? ctx.rhythm : null;
  const carryOn = (act) =>
    movePlayerToward(player, player.pos.x + act.steer.x * 6, player.pos.z + act.steer.z * 6, dt, {
      sprint: act.sprint && staminaOk(player, 0.2),
      speedMult: aiSpeedMult * act.pace,
      arrivalRadius: 0.25,
    });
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

      // 1Z. EMPTY NET: their keeper is far from his goal (up for a late corner): shoot from distance
      const gkAway = oppGK ? Math.hypot(oppGK.pos.x - oppGoalX, oppGK.pos.z) : 99;
      if (gkAway > EMPTY_NET.GK_AWAY && distToGoal < EMPTY_NET.RANGE && (oppGoalX - player.pos.x) * attackDir > 4) {
        const laneClear = opponents.every(
          (o) => o.isGK || Math.abs(oppGoalX - o.pos.x) >= Math.abs(oppGoalX - player.pos.x) ||
            distPointToSegment(o.pos.x, o.pos.z, player.pos.x, player.pos.z, oppGoalX, 0) > EMPTY_NET.LANE
        );
        if (laneClear) {
          const power = clamp(0.55 + distToGoal * 0.012, 0.55, 0.92);
          actions.shoot(player, (Math.random() * 2 - 1) * 1.4, power, { accuracy: difficulty.aiShotAccuracy, ai: true });
          return;
        }
      }

      // 1A. SHOOT when the chance is good enough (distance, angle, bodies in the way, keeper position)
      if (inShotRange) {
        const chance = evaluateShotChance(player, oppGoalX, opponents);
        // Patience: fresh possession needs a clear-cut chance; settled possession takes a good one
        const settled = (ctx.possessionSec ?? 99) >= (difficulty.aiPatienceSec ?? 1.2);
        const threshold = (difficulty.aiShotSelectivity ?? 0.36) + (settled ? 0 : 0.2) + (rhythm ? (rhythm.plan === 'settle' ? RHYTHM.SETTLE_SHOT : RHYTHM.BURST_SHOT) : 0);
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

      // 1A'. KLEPKA: the mate who just gave it to us is sprinting into space -> play it back into his run
      if (actions.throughPass) {
        const runner = teammates.find((m) => m.oneTwo && m.oneTwo.t > 0 && m.oneTwo.receiverId === player.id);
        if (runner && (runner.pos.x - player.pos.x) * attackDir > ONE_TWO_TUNING.AI_RETURN_MIN_GAIN) {
          const laneClear = opponents.every(
            (o) =>
              distPointToSegment(o.pos.x, o.pos.z, player.pos.x, player.pos.z, runner.pos.x, runner.pos.z) >
              ONE_TWO_TUNING.AI_LANE_CLEAR
          );
          if (laneClear) {
            actions.throughPass(player, runner, { accuracy: difficulty.aiPassAccuracy });
            return;
          }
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

      // 1C'. RYTM MECZU (rhythm.js): keeping the ball until there is a gap
      if (rhythm?.plan === 'settle') {
        const act = rhythmCarrier(player, teammates, opponents, rhythm, dt, true);
        if (act.pass) actions.groundPass(player, act.pass, { accuracy: difficulty.aiPassAccuracy });
        else carryOn(act);
        return;
      }
      // ...and there it is: into the run behind their line
      if (rhythm && actions.throughPass) {
        const runner = teammates.find((m) => m !== player && m.sup?.job === 'behind' && m.sup.fast && !m.stunTimer);
        if (runner && throughOn(player, runner, opponents, attackDir) && Math.random() < 0.6) {
          actions.throughPass(player, runner, { accuracy: difficulty.aiPassAccuracy });
          return;
        }
      }

      // 1C. PASS progressively upfield or away from pressure
      const building = opening && player.pos.x * attackDir < 8;
      // Read the approach, not the tackle button. Leave time to turn and wind up.
      const closing = building && nearestThreat && nearestThreatDist > 0
        ? ((player.pos.x - nearestThreat.pos.x) * nearestThreat.vel.x +
           (player.pos.z - nearestThreat.pos.z) * nearestThreat.vel.z) / nearestThreatDist : 0;
      const rushed = closing > 3 && nearestThreatDist < 4.4 + Math.min(3, closing * 0.38);
      const underPressure = nearestThreatDist < 4.4 || rushed;
      const passTarget = building
        ? chooseBuildUpPass(player, teammates, opponents, underPressure)
        : rhythm
        ? burstPass(player, teammates, opponents)
        : findBestPassTarget(player, teammates, opponents, attackDir, 0, {
            allowGK: false,
            preferForward: true,
            avoidBlocked: true,
            minDist: 4.2,
            maxDist: 30.0,
          });

      if (passTarget) {
        const forwardGain = (passTarget.pos.x - player.pos.x) * attackDir;
        const passTrigger =
          (underPressure && Math.random() < (rushed ? 0.9 : 0.78)) ||
          (forwardGain > 6.5 && Math.random() < 0.52) ||
          (player.role === 'DEF' && forwardGain > 3.5 && Math.random() < 0.68);

        if (passTrigger) {
          // sometimes a give-and-go: pass and go past the man (not from our own third, not to a long ball)
          const oneTwo =
            !player.isGK &&
            player.pos.x * attackDir > -PITCH.HALF_LENGTH / 3 &&
            Math.hypot(passTarget.pos.x - player.pos.x, passTarget.pos.z - player.pos.z) < 16 &&
            Math.random() < ONE_TWO_TUNING.AI_CHANCE;
          actions.groundPass(player, passTarget, { accuracy: difficulty.aiPassAccuracy, oneTwo });
          return;
        }
      }
    }

    if (rhythm?.plan === 'settle') {
      carryOn(rhythmCarrier(player, teammates, opponents, rhythm, dt, false));
      return;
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

    // the burst-past-a-defender coin is flipped a few times a second, not every frame (no sprint / jog flicker)
    if (player.aiSprintRollT > 0) player.aiSprintRollT -= dt;
    else {
      player.aiSprintRollT = PACE_TUNING.SPRINT_ROLL_SEC;
      player.aiSprintRoll = Math.random() < difficulty.aiSprintChance;
    }
    const wantSprint = staminaOk(player, 0.28) && (nearestThreatDist > 4.2 || player.aiSprintRoll);
    movePlayerToward(player, player.pos.x + steerX * 6.0, player.pos.z + steerZ * 6.0, dt, {
      sprint: wantSprint,
      speedMult: aiSpeedMult,
      arrivalRadius: 0.25,
    });
    return;
  }

  // =========================================================================
  // CASE 1b: OPPONENT KEEPER HOLDS THE BALL IN HIS HANDS -> give him room (no challenging the keeper), drop
  // into shape. Once it is at his feet (he plays out from the back) he is pressed like anyone: CASE 3 / 4.
  // =========================================================================
  if (owner && owner.team !== player.team && keeperHoldsInHands(owner)) {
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
  const myClosestAiId = isBlue ? roles.blueClosestAiId ?? roles.bluePresserId : roles.redClosestAiId;

  if (ball.ownerId === null) {
    const isDesignatedReceiver = ball.passTargetId === player.id;
    const isTeamChaser = isHumanTeam ? myClosestAiId === player.id : roles.bluePresserId === player.id;

    // Predict loose ball slightly ahead so interception feels athletic and intelligent
    const leadT = clamp(Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) / 20, 0.05, 0.35);
    const interceptX = clamp(ball.pos.x + ball.vel.x * leadT, -PITCH.HALF_LENGTH + 1, PITCH.HALF_LENGTH - 1);
    const interceptZ = clamp(ball.pos.z + ball.vel.z * leadT, -PITCH.HALF_WIDTH + 1, PITCH.HALF_WIDTH - 1);

    // Let the intended receiver go for it. Chasing our own pass collapses the
    // triangle and leaves nobody behind the ball if the first touch goes wrong.
    const matesPass =
      (isHumanTeam || opening) &&
      !isDesignatedReceiver &&
      ball.passTargetId != null &&
      ball.lastTouchTeam === player.team &&
      Math.hypot(ball.vel.x, ball.vel.z) > PASS_TUNING.LET_RUN_SPEED;

    if (isDesignatedReceiver || (isTeamChaser && !matesPass && (!isHumanTeam || Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) < 13.0))) {
      movePlayerToward(player, interceptX, interceptZ, dt, {
        sprint: staminaOk(player, 0.22),
        speedMult: aiSpeedMult,
        arrivalRadius: 0.3,
        facePoint: ball.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 3: AI-ONLY TEAM DEFENDING (offline Blue vs Red — Zero-Clumping Roles!)
  // =========================================================================
  const plan = player.tactic || 'balanced';
  const carrierToOwnGoal = owner ? Math.hypot(owner.pos.x - ownGoalX(player.team), owner.pos.z) : 99;
  // 'bus': nobody steps out to the carrier until he is near our box (CASE 5 keeps the block instead)
  const holdBlock = plan === 'bus' && carrierToOwnGoal > TACTIC_PRESS.BUS_PRESS_ZONE;
  if (!isHumanTeam && owner && owner.team !== player.team && !holdBlock) {
    const pressRange = difficulty.aiPressRange * (plan === 'press' ? TACTIC_PRESS.PRESS_RANGE_MULT : 1);
    if (roles.bluePresserId === player.id) {
      // Single designated presser: closes down goal-side, jockeys, and lunges only when it's on (PRESS_TUNING)
      aiPressCarrier(player, owner, ball, dt, actions, {
        range: difficulty.aiTackleRange,
        chance: difficulty.aiLungeChance ?? 0.36,
        engageSec: difficulty.aiEngageSec ?? 1.0,
        cooldown: difficulty.aiTackleCooldown,
        pressRange,
        speedMult: aiSpeedMult,
        box: true,
      });
      return;
    }

    if (roles.blueCoverId === player.id) {
      // Near our box the cover becomes a second presser (the only time two close the carrier down), a bit
      // more patient than the first one (PRESS_TUNING.SECOND_*)
      const distOwnGoal = carrierToOwnGoal;
      // high press: the second man hunts too, anywhere on the pitch
      if (!owner.isGK && (distOwnGoal < PRESS_TUNING.SECOND_PRESS_ZONE || plan === 'press')) {
        aiPressCarrier(player, owner, ball, dt, actions, {
          range: difficulty.aiTackleRange,
          chance: (difficulty.aiLungeChance ?? 0.4) * PRESS_TUNING.SECOND_LUNGE_MULT,
          engageSec: (difficulty.aiEngageSec ?? 0.6) * PRESS_TUNING.SECOND_ENGAGE_MULT,
          cooldown: difficulty.aiTackleCooldown,
          pressRange,
          speedMult: aiSpeedMult * 0.96,
          lateral: PRESS_TUNING.SECOND_LATERAL,
          box: true,
        });
        return;
      }
      // Second defender holds covering lane 6.5 units goal-side to cut off shot/through-ball!
      // (authored for Blue defending +X: work in that frame, s = +1 in the 1st half)
      const s = -attackDir;
      const coverX = s * clamp(s * owner.pos.x + 6.8, -18, PITCH.HALF_LENGTH - 5.2);
      const coverZ = clamp(owner.pos.z * 0.65, -12.5, 12.5);
      movePlayerToward(player, coverX, coverZ, dt, {
        sprint: Math.hypot(coverX - player.pos.x, coverZ - player.pos.z) > 6.0 && staminaOk(player, 0.35),
        speedMult: aiSpeedMult * 0.96,
        arrivalRadius: 0.7,
        facePoint: owner.pos,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 4: HUMAN TEAM AI TEAMMATE DEFENDING (supportive shadow if human is far)
  // =========================================================================
  if (isHumanTeam && owner && owner.team !== player.team && myClosestAiId === player.id) {
    const controlled = players.find((p) => p.team === player.team && p.isControlled);
    const userDist = controlled
      ? Math.hypot(controlled.pos.x - owner.pos.x, controlled.pos.z - owner.pos.z)
      : 99;
    const myDist = Math.hypot(player.pos.x - owner.pos.x, player.pos.z - owner.pos.z);

    // PODWOJENIE: a rival holding it up in front of our goal, or the human calling for help: he comes in with the
    // human right there, round to the side the ball is on (a man can only turn his back on one of the two)
    const called = Boolean(ctx.helpCall?.[player.team]) && myDist < PRESS_TUNING.DOUBLE_CALL_RANGE;
    const heldUp =
      (owner.holdUpT || 0) >= PRESS_TUNING.DOUBLE_AFTER_SEC && carrierToOwnGoal < PRESS_TUNING.DOUBLE_ZONE && myDist < PRESS_TUNING.DOUBLE_RANGE;
    if (!owner.isGK && (called || (heldUp && !holdBlock))) {
      aiPressCarrier(player, owner, ball, dt, actions, {
        range: PRESS_TUNING.RED_TACKLE_RANGE,
        chance: PRESS_TUNING.DOUBLE_LUNGE_CHANCE,
        engageSec: PRESS_TUNING.DOUBLE_ENGAGE_SEC,
        cooldown: PRESS_TUNING.RED_TACKLE_COOLDOWN,
        pressRange: PRESS_TUNING.DOUBLE_CALL_RANGE,
        speedMult: 1,
        lateral: PRESS_TUNING.SECOND_LATERAL,
        double: true,
      });
      return;
    }

    // If user is far away, nearest teammate steps in to contain/slow opponent carrier — and nicks it when he can
    // (high press: he joins in from further and even next to the user; the bus: only near our box)
    const helpRange = PRESS_TUNING.RED_HELP_RANGE * (plan === 'press' ? TACTIC_PRESS.HUMAN_HELP_RANGE_MULT : 1);
    const userFar = plan === 'press' ? userDist > 2.2 : userDist > PRESS_TUNING.RED_HELP_USER_DIST;
    if (userFar && myDist < helpRange && !holdBlock) {
      aiPressCarrier(player, owner, ball, dt, actions, {
        range: PRESS_TUNING.RED_TACKLE_RANGE,
        chance: PRESS_TUNING.RED_LUNGE_CHANCE,
        engageSec: PRESS_TUNING.RED_ENGAGE_SEC,
        cooldown: PRESS_TUNING.RED_TACKLE_COOLDOWN,
        pressRange: helpRange,
        speedMult: 0.95,
      });
      return;
    }
  }

  // =========================================================================
  // CASE 5: TACTICAL FORMATION / OVERLAPPING RUNS / MARKING
  // =========================================================================
  const tactical = computeTacticalTarget(player, ball, owner, teammates, opponents);
  if (rhythm && owner && owner.team === player.team && owner !== player && !owner.isGK) {
    // RYTM MECZU: he makes himself free (rhythm.js)
    const sup = rhythmSupport(player, owner, players, rhythm, tactical, dt);
    movePlayerToward(player, sup.x, sup.z, dt, {
      sprint: sup.sprint && staminaOk(player, 0.25),
      speedMult: aiSpeedMult,
      arrivalRadius: 0.7,
      facePoint: ball.pos,
    });
    return;
  }
  if (rhythm && !owner && player.sup?.team === player.team && ball.passTargetId && ball.lastTouchTeam === player.team) {
    // our pass is on its way: he keeps going where he was going
    movePlayerToward(player, player.sup.x, player.sup.z, dt, {
      sprint: player.sup.fast && player.sup.job === 'behind' && staminaOk(player, 0.25),
      speedMult: aiSpeedMult,
      arrivalRadius: 0.7,
      facePoint: ball.pos,
    });
    return;
  }
  // During build-up the near defender offers width. The far one stays deeper
  // and tucks in, including while a pass is travelling, to cover a turnover.
  if (opening && player.role === 'DEF' && ball.pos.x * attackDir < 8 &&
      (owner ? owner.team === player.team : ball.passTargetId && ball.lastTouchTeam === player.team)) {
    const farSide = player.slot === (ball.pos.z * attackDir > 0 ? 'DEF_L' : 'DEF_R');
    if (farSide) {
      const depth = clamp(13 - ball.pos.x * attackDir * 0.6, 10, 22);
      tactical.x = -attackDir * Math.max(depth, -attackDir * tactical.x);
      tactical.z = 0.25 * tactical.z + 0.22 * ball.pos.z;
    }
  }
  const distToTarget = Math.hypot(tactical.x - player.pos.x, tactical.z - player.pos.z);

  movePlayerToward(player, tactical.x, tactical.z, dt, {
    // Recovery runs: when the opponent has the ball, get back into shape at pace
    sprint: (owner && owner.team !== player.team ? distToTarget > 3.5 : distToTarget > 7.5) && staminaOk(player, 0.3),
    speedMult: aiSpeedMult * 0.96,
    arrivalRadius: 0.85,
    facePoint: ball.pos,
  });
}
