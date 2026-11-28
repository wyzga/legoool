// MatchEngine — Complete 6v6 arcade-simulation football gameplay engine.
// Ties together physics, Red-team keyboard controls, smart 6v6 teammate & opponent AI,
// goalkeeper saves, set-piece quick resets, goal celebrations, halftime, and fulltime.

import {
  PITCH,
  BALL_RADIUS,
  PLAYER_RADIUS,
  FORMATIONS_6V6,
  KICKOFF_POSITIONS_6V6,
  DIFFICULTY,
  MATCH_TIMINGS,
  GK_TUNING,
  SHOT_TUNING,
  PASS_TUNING,
  FEEL_TUNING,
  getPlayerStats,
} from './constants.js';
import {
  clamp,
  createBallState,
  resetBallAt,
  setBallTouch,
  launchBall,
  stepBallPhysics,
  resolvePlayerCollisions,
  computeLobVelocity,
  predictBallCrossing,
  segmentSegmentDistance,
  GROUND_FRICTION,
  GROUND_COULOMB,
  GRAVITY,
} from './physics.js';
import { InputController } from './controls.js';
import {
  lerpAngle,
  yawFromDir,
  findBestPassTarget,
  movePlayerToward,
  assignTeamAIRoles,
  updateGoalkeeperAI,
  updateOutfieldAI,
  gkSkillNorm,
  resetGoalkeeperState,
} from './ai.js';

function gaussianRand() {
  const u = Math.max(1e-6, Math.random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

export class MatchEngine {
  constructor({
    onGoal = null,
    onEvent = null,
    onStateChange = null,
    onCameraToggle = null,
    onPauseToggle = null,
    onGamepadChange = null,
    onUiNav = null,
  } = {}) {
    this.callbacks = {
      onGoal,
      onEvent,
      onStateChange,
      onCameraToggle,
      onPauseToggle,
      onGamepadChange,
      onUiNav,
    };

    this.input = new InputController({
      onCameraToggle: () => {
        if (typeof this.callbacks.onCameraToggle === 'function') {
          this.callbacks.onCameraToggle();
        }
      },
      onPauseToggle: () => {
        if (typeof this.callbacks.onPauseToggle === 'function') {
          this.callbacks.onPauseToggle();
        } else {
          this.togglePause();
        }
      },
      onGamepadChange: (info) => {
        if (typeof this.callbacks.onGamepadChange === 'function') {
          this.callbacks.onGamepadChange(info);
        }
      },
      onUiNav: (nav) => {
        if (typeof this.callbacks.onUiNav === 'function') {
          this.callbacks.onUiNav(nav);
        }
      },
    });

    this.phase = 'idle'; // 'idle' | 'kickoff' | 'playing' | 'set_piece' | 'goal' | 'halftime' | 'fulltime'
    this.phaseTimer = 0;
    this.paused = false;

    this.difficultyKey = 'normal';
    this.difficulty = DIFFICULTY.normal;
    this.halfDurationSec = 120;
    this.half = 1;
    this.clockSec = 0;
    this.kickoffTeam = 'red';

    this.redSquadData = [];
    this.blueSquadData = [];
    this.players = [];
    this.ball = createBallState();

    this.controlledId = null;
    this.passTargetId = null;

    // Shot charge state for Red user
    this.chargingShot = false;
    this.shotChargeTime = 0;
    this.shotCharge = 0;

    // Set piece state (quick 0.8s reset for throw_in, corner, goal_kick)
    this.setPiece = null;

    this.score = { red: 0, blue: 0 };
    this.scorers = [];
    this.lastGoal = null;
    this.stats = this._createEmptyStats();

    // Game-feel: hit-stop (brief slow-mo on big moments) + camera shake requests read by the camera
    this.hitStopTimer = 0;
    this.fx = { shakeSeq: 0, shake: 0 };

    // Reusable AI action bridge
    this._aiActions = {
      groundPass: (passer, target, opts) => this._executeGroundPass(passer, target, opts),
      lobPass: (passer, target, opts) => this._executeLobPass(passer, target, opts),
      shoot: (shooter, targetZ, power, opts) => this._executeShot(shooter, targetZ, power, opts),
      tackle: (player, dx, dz, cd) => this._executeTackle(player, dx, dz, cd),
      clearBall: (player, dx, dz) => this._executeClearance(player, dx, dz),
    };
  }

  pollInput(dt = 0.016) {
    this.input.pollGamepad(dt);
  }

  rumble(opts) {
    this.input.rumble(opts);
  }

  /** Forward the match camera's screen->world XZ basis so input stays screen-relative. */
  setScreenBasis(basis) {
    this.input.setScreenBasis(basis);
  }

  getGamepadInfo() {
    return this.input.getGamepadInfo();
  }

  _createEmptyStats() {
    return {
      shots: { red: 0, blue: 0 },
      onTarget: { red: 0, blue: 0 },
      possessionSec: { red: 0, blue: 0 },
      saves: { red: 0, blue: 0 },
    };
  }

  _emitEvent(evt) {
    if (typeof this.callbacks.onEvent === 'function') {
      this.callbacks.onEvent(evt);
    }
  }

  _emitStateChange() {
    if (typeof this.callbacks.onStateChange === 'function') {
      this.callbacks.onStateChange(this.getState());
    }
  }

  _createTeamPlayers(team, squadData) {
    const formation = FORMATIONS_6V6[team];
    return formation.map((anchor, idx) => {
      const data = squadData[idx] || {
        idx: idx + 1,
        num: String(idx + 1),
        display: `${team === 'red' ? 'Red' : 'Blue'} ${idx + 1}`,
        surname: `${team.toUpperCase()}${idx + 1}`,
        slug: `${team}_${idx}`,
        pos: anchor.role,
      };
      return {
        id: `${team}_${idx}`,
        team,
        slotIndex: idx,
        slot: anchor.slot,
        role: anchor.role,
        isGK: anchor.slot === 'GK',
        data,
        stats: getPlayerStats(data),
        pos: { x: anchor.x, y: 0, z: anchor.z },
        vel: { x: 0, y: 0, z: 0 },
        yaw: team === 'red' ? Math.PI / 2 : -Math.PI / 2,
        speed: 0,
        animState: 'idle',
        animTime: Math.random() * 6.0,
        kickTimer: 0,
        tackleTimer: 0,
        tackleCooldown: 0,
        stunTimer: 0,
        stealImmuneTimer: 0,
        diveTimer: 0,
        diveDir: 0,
        gkHoldTimer: 0,
        gkSaveCooldown: 0,
        gkReactTimer: 0,
        trackingShot: false,
        aiDecisionTimer: 0.15 + Math.random() * 0.15,
        aiTackleCheckTimer: 0,
        challengeTimer: 0,
        gkThreatKey: null,
        gkReadErr: 0,
        gkDownTimer: 0,
        gkDiveElapsed: 0,
        gkDiveTheta: 0,
        gkDiveLift: 0,
        gkDiveKind: null,
        gkPose: null,
        gkSmotherRolled: false,
        stamina: 1.0,
        sprintExhausted: false,
        hasBall: false,
        isControlled: false,
        isPassTarget: false,
      };
    });
  }

  startMatch({ redSquad, blueSquad, difficulty = 'normal', halfDurationSec = 120 } = {}) {
    this.redSquadData = Array.isArray(redSquad) ? redSquad.slice(0, 6) : [];
    this.blueSquadData = Array.isArray(blueSquad) ? blueSquad.slice(0, 6) : [];
    this.difficultyKey = DIFFICULTY[difficulty] ? difficulty : 'normal';
    this.difficulty = DIFFICULTY[this.difficultyKey];
    this.halfDurationSec = Math.max(30, Number(halfDurationSec) || 120);

    this.half = 1;
    this.clockSec = 0;
    this.score = { red: 0, blue: 0 };
    this.scorers = [];
    this.lastGoal = null;
    this.stats = this._createEmptyStats();
    this.paused = false;
    this.setPiece = null;
    this._resetShotCharge();

    this.players = [
      ...this._createTeamPlayers('red', this.redSquadData),
      ...this._createTeamPlayers('blue', this.blueSquadData),
    ];

    this.input.setInMatch(true);
    this.input.setPaused(false);
    this.input.reset();

    this._setupKickoff('red');
    this._emitStateChange();
  }

  rematch() {
    if (this.redSquadData.length === 0 || this.blueSquadData.length === 0) return;
    this.startMatch({
      redSquad: this.redSquadData,
      blueSquad: this.blueSquadData,
      difficulty: this.difficultyKey,
      halfDurationSec: this.halfDurationSec,
    });
  }

  returnToDraft() {
    this.phase = 'idle';
    this.paused = false;
    this.setPiece = null;
    this._resetShotCharge();
    this.input.setInMatch(false);
    this.input.setPaused(false);
    this._emitStateChange();
  }

  togglePause(forcePaused) {
    if (this.phase === 'idle' || this.phase === 'fulltime') return this.paused;
    const next = typeof forcePaused === 'boolean' ? forcePaused : !this.paused;
    if (next === this.paused) return this.paused;
    this.paused = next;
    this.input.setPaused(this.paused);
    if (this.paused) {
      this._resetShotCharge();
    }
    this._emitStateChange();
    return this.paused;
  }

  /** Goal celebrations (celebrations.js): seconds left in the 'goal' phase; 0 = kick off on the next update. */
  setGoalPhaseRemaining(sec) {
    if (this.phase !== 'goal') return false;
    this.phaseTimer = Math.max(0, Number(sec) || 0);
    return true;
  }

  switchPlayer() {
    if (this.phase !== 'playing' && this.phase !== 'kickoff') return null;
    const redOutfield = this.players.filter((p) => p.team === 'red' && !p.isGK);
    if (redOutfield.length === 0) return null;

    // Sort by proximity to ball
    redOutfield.sort(
      (a, b) =>
        Math.hypot(a.pos.x - this.ball.pos.x, a.pos.z - this.ball.pos.z) -
        Math.hypot(b.pos.x - this.ball.pos.x, b.pos.z - this.ball.pos.z)
    );

    // Pick closest; if already controlling closest, cycle to 2nd closest so Q always feels responsive
    let chosen = redOutfield[0];
    if (chosen.id === this.controlledId && redOutfield.length > 1) {
      chosen = redOutfield[1];
    }

    this._setControlled(chosen.id);
    this._resetShotCharge();
    return chosen.id;
  }

  _setControlled(playerId) {
    const target = this.players.find((p) => p.id === playerId && p.team === 'red' && !p.isGK);
    if (!target) return;
    this.controlledId = target.id;
    for (const p of this.players) {
      p.isControlled = p.id === this.controlledId;
    }
  }

  _resetShotCharge() {
    this.chargingShot = false;
    this.shotChargeTime = 0;
    this.shotCharge = 0;
  }

  _setupKickoff(team, kickoffKind = 'kickoff') {
    this.kickoffTeam = team;
    this.phase = 'kickoff';
    this.phaseTimer = MATCH_TIMINGS.KICKOFF_HOLD_SEC;
    this.setPiece = null;
    this._resetShotCharge();

    const layout = team === 'red' ? KICKOFF_POSITIONS_6V6.redKickoff : KICKOFF_POSITIONS_6V6.blueKickoff;
    for (const p of this.players) {
      const spot = layout[p.team][p.slotIndex];
      p.pos.x = spot.x;
      p.pos.y = 0;
      p.pos.z = spot.z;
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.yaw = p.team === 'red' ? Math.PI / 2 : -Math.PI / 2;
      p.animState = 'idle';
      p.kickTimer = 0;
      p.tackleTimer = 0;
      p.tackleCooldown = 0;
      p.stunTimer = 0;
      p.stealImmuneTimer = 0;
      p.diveTimer = 0;
      p.diveDir = 0;
      p.gkHoldTimer = 0;
      p.gkSaveCooldown = 0;
      p.gkReactTimer = 0;
      p.trackingShot = false;
      resetGoalkeeperState(p);
      p.hasBall = false;
      p.isPassTarget = false;
      p.stamina = Math.max(p.stamina, 0.85);
      p.sprintExhausted = false;
    }

    resetBallAt(this.ball, 0, 0, BALL_RADIUS);

    // Control Red striker on kickoff
    const redFwd = this.players.find((p) => p.team === 'red' && p.slot === 'FWD');
    this._setControlled(redFwd ? redFwd.id : 'red_5');

    this._emitEvent({ type: kickoffKind, half: this.half, team });
  }

  _setupSetPiece(oob) {
    this.phase = 'set_piece';
    this.phaseTimer = MATCH_TIMINGS.SET_PIECE_RESET_SEC;
    this._resetShotCharge();

    const team = oob.team;
    const isGoalKick = oob.type === 'goal_kick';

    // Select taker: GK for goal kicks, nearest outfielder for throw-in / corner
    let taker = null;
    if (isGoalKick) {
      taker = this.players.find((p) => p.team === team && p.isGK);
    } else {
      const candidates = this.players.filter((p) => p.team === team && !p.isGK);
      candidates.sort(
        (a, b) =>
          Math.hypot(a.pos.x - oob.pos.x, a.pos.z - oob.pos.z) -
          Math.hypot(b.pos.x - oob.pos.x, b.pos.z - oob.pos.z)
      );
      taker = candidates[0] || this.players.find((p) => p.team === team);
    }

    // Reset all players' transient timers cleanly
    for (const p of this.players) {
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.hasBall = false;
      p.tackleTimer = 0;
      p.stunTimer = 0;
      p.diveTimer = 0;
      p.diveDir = 0;
      p.gkHoldTimer = 0;
      resetGoalkeeperState(p);
      p.animState = 'idle';
    }
    this.hitStopTimer = 0;

    // Place ball cleanly at restart point
    resetBallAt(this.ball, oob.pos.x, oob.pos.z, BALL_RADIUS);

    if (taker) {
      const inwardX = oob.pos.x === 0 ? (team === 'red' ? 1 : -1) : -Math.sign(oob.pos.x);
      const inwardZ = oob.pos.z === 0 ? 0 : -Math.sign(oob.pos.z);
      const offsetDist = isGoalKick ? 1.2 : 1.05;
      const dirLen = Math.hypot(inwardX, inwardZ) || 1;
      const nx = inwardX / dirLen;
      const nz = inwardZ / dirLen;

      taker.pos.x = clamp(oob.pos.x - nx * offsetDist, -PITCH.HALF_LENGTH + 0.5, PITCH.HALF_LENGTH - 0.5);
      taker.pos.z = clamp(oob.pos.z - nz * offsetDist, -PITCH.HALF_WIDTH + 0.5, PITCH.HALF_WIDTH - 0.5);
      taker.yaw = yawFromDir(nx, nz, team === 'red' ? Math.PI / 2 : -Math.PI / 2);

      // Push any opponents at least 6.5 units away from restart spot so set pieces never jam!
      for (const p of this.players) {
        if (p.id === taker.id) continue;
        if (p.team !== team) {
          const dx = p.pos.x - oob.pos.x;
          const dz = p.pos.z - oob.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 6.8) {
            const pushX = d > 0.1 ? dx / d : nx;
            const pushZ = d > 0.1 ? dz / d : nz;
            p.pos.x = clamp(oob.pos.x + pushX * 7.2, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
            p.pos.z = clamp(oob.pos.z + pushZ * 7.2, -PITCH.HALF_WIDTH + 2.0, PITCH.HALF_WIDTH - 2.0);
          }
        }
      }

      if (team === 'red' && !taker.isGK) {
        this._setControlled(taker.id);
      }
    }

    this.setPiece = {
      type: oob.type,
      team,
      takerId: taker ? taker.id : null,
      pos: { ...oob.pos },
    };

    this._emitEvent({
      type: oob.type,
      setPieceType: oob.type,
      team,
      pos: { ...oob.pos },
    });
  }

  _releaseSetPieceIntoPlay() {
    const sp = this.setPiece;
    this.setPiece = null;
    this.phase = 'playing';

    if (!sp) return;
    const taker = this.players.find((p) => p.id === sp.takerId);
    if (!taker) return;

    const teammates = this.players.filter((p) => p.team === taker.team);
    const opponents = this.players.filter((p) => p.team !== taker.team);
    const attackDir = taker.team === 'red' ? 1 : -1;

    if (sp.type === 'corner') {
      // Whip an exciting corner cross toward the penalty area!
      const boxMates = teammates
        .filter((m) => m.id !== taker.id && !m.isGK)
        .sort(
          (a, b) =>
            Math.hypot(a.pos.x - attackDir * 22, a.pos.z) -
            Math.hypot(b.pos.x - attackDir * 22, b.pos.z)
        );
      if (boxMates[0]) {
        this._executeLobPass(taker, boxMates[0], { isCorner: true });
      } else {
        this._giveBallTo(taker);
      }
      return;
    }

    if (sp.type === 'goal_kick') {
      // Crisp goal kick distribution to open defender/midfielder
      const target = findBestPassTarget(taker, teammates, opponents, attackDir, 0, {
        allowGK: false,
        preferForward: true,
        minDist: 7.0,
        maxDist: 36.0,
      });
      if (target) {
        this._executeGroundPass(taker, target, { isGKDistribution: true });
      } else {
        this._executeClearance(taker, attackDir, 0.1);
      }
      return;
    }

    // Throw-in: give immediate possession to Red user or pass in cleanly for Blue AI
    if (taker.team === 'red') {
      this._giveBallTo(taker);
      this._setControlled(taker.id);
    } else {
      const target = findBestPassTarget(taker, teammates, opponents, attackDir, -Math.sign(sp.pos.z) * 0.4, {
        allowGK: false,
        preferForward: true,
        minDist: 4.0,
        maxDist: 26.0,
      });
      if (target) {
        this._executeGroundPass(taker, target, { accuracy: this.difficulty.aiPassAccuracy });
      } else {
        this._giveBallTo(taker);
      }
    }
  }

  _giveBallTo(player, { isGKCatch = false } = {}) {
    if (!player) return;
    for (const p of this.players) {
      p.hasBall = p.id === player.id;
    }
    this.ball.ownerId = player.id;
    this.ball.shotInFlight = false;
    this.ball.shotTeam = null;
    this.ball.passTargetId = null;
    setBallTouch(this.ball, player);

    if (player.isGK && isGKCatch) {
      player.gkHoldTimer = MATCH_TIMINGS.GK_HOLD_SEC;
    } else if (player.isGK && player.gkHoldTimer <= 0) {
      player.gkHoldTimer = MATCH_TIMINGS.GK_HOLD_SEC * 0.75;
    }

    // Auto-switch control to whichever Red outfielder receives/intercepts the ball!
    if (player.team === 'red' && !player.isGK) {
      this._setControlled(player.id);
    }
  }

  // Launch speed so a rolling pass still arrives with `arrive` (+ a bit per unit) after `dist` units of grass
  _passLaunchSpeed(dist, arrive, maxSpeed) {
    const vArr = arrive + dist * PASS_TUNING.ARRIVE_PER_UNIT;
    const v0 = vArr + GROUND_FRICTION * dist + (GROUND_COULOMB * dist) / Math.max(vArr, 6);
    return clamp(v0, PASS_TUNING.MIN_SPEED, maxSpeed);
  }

  _rollTime(v0, dist) {
    const vArr = Math.max(2.5, v0 - GROUND_FRICTION * dist);
    return dist / ((v0 + vArr) * 0.5);
  }

  _executeGroundPass(passer, target, { accuracy = 0.96, isGKDistribution = false } = {}) {
    if (!passer) return;
    const T = PASS_TUNING;

    let toX;
    let toZ;
    if (target) {
      // Lead the receiver by his velocity over the actual roll time
      const d0 = Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z);
      const tt = this._rollTime(this._passLaunchSpeed(d0, T.ARRIVE_SPEED, T.MAX_SPEED), d0);
      toX = target.pos.x + target.vel.x * tt * T.LEAD_MULT;
      toZ = target.pos.z + target.vel.z * tt * T.LEAD_MULT;
    } else {
      toX = passer.pos.x + Math.sin(passer.yaw) * 14;
      toZ = passer.pos.z + Math.cos(passer.yaw) * 14;
    }

    let dx = toX - passer.pos.x;
    let dz = toZ - passer.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist;
    dz /= dist;

    // Tiny stat-based spread
    const pasNorm = clamp((passer.stats.pas - 60) / 35, 0, 1);
    const maxAngleErr = (1 - accuracy) * 0.24 * (1.15 - pasNorm * 0.35);
    const angleErr = (Math.random() - 0.5) * maxAngleErr;
    const cosE = Math.cos(angleErr);
    const sinE = Math.sin(angleErr);
    const fx = dx * cosE - dz * sinE;
    const fz = dx * sinE + dz * cosE;

    const passSpeed = this._passLaunchSpeed(dist, T.ARRIVE_SPEED, T.MAX_SPEED);
    const vy = isGKDistribution ? 2.4 : 0.6;

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    passer.yaw = yawFromDir(fx, fz, passer.yaw);

    launchBall(this.ball, passer, fx * passSpeed, vy, fz * passSpeed, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.24,
    });

    // Immediately switch user control to target Red receiver so passing feels snappy & fluid!
    if (passer.team === 'red' && target && !target.isGK) {
      this._setControlled(target.id);
    }

    this._emitEvent({
      type: 'pass',
      kind: 'pass',
      team: passer.team,
      power: clamp(dist / 30, 0.25, 0.65),
      playerId: passer.id,
      pos: { ...passer.pos },
    });
  }

  _executeThroughPass(passer, target, { accuracy = 0.95 } = {}) {
    if (!passer) return;
    const T = PASS_TUNING;

    const attackDir = passer.team === 'red' ? 1 : -1;
    let toX;
    let toZ;
    if (target) {
      // Into the space ahead of the runner: his run direction (or straight at goal) * roll time + extra room
      const d0 = Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z);
      const tt = this._rollTime(this._passLaunchSpeed(d0 + 4, T.THROUGH_ARRIVE_SPEED, T.THROUGH_MAX_SPEED), d0 + 4);
      const runFwd = target.vel.x * attackDir > 1.5;
      const rvx = runFwd ? target.vel.x : attackDir * 9.0;
      const rvz = runFwd ? target.vel.z : 0;
      const rl = Math.hypot(rvx, rvz) || 1;
      const runDist = Math.min(rl * tt * T.LEAD_MULT, 9.5) + T.THROUGH_LEAD_EXTRA;
      toX = clamp(target.pos.x + (rvx / rl) * runDist, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(target.pos.z + (rvz / rl) * runDist, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    } else {
      toX = clamp(passer.pos.x + Math.sin(passer.yaw) * 18, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(passer.pos.z + Math.cos(passer.yaw) * 18, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    }

    let dx = toX - passer.pos.x;
    let dz = toZ - passer.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist;
    dz /= dist;

    const pasNorm = clamp((passer.stats.pas - 60) / 35, 0, 1);
    const maxAngleErr = (1 - accuracy) * 0.22 * (1.15 - pasNorm * 0.35);
    const angleErr = (Math.random() - 0.5) * maxAngleErr;
    const cosE = Math.cos(angleErr);
    const sinE = Math.sin(angleErr);
    const fx = dx * cosE - dz * sinE;
    const fz = dx * sinE + dz * cosE;

    const throughSpeed = this._passLaunchSpeed(dist, T.THROUGH_ARRIVE_SPEED, T.THROUGH_MAX_SPEED);

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    passer.yaw = yawFromDir(fx, fz, passer.yaw);

    launchBall(this.ball, passer, fx * throughSpeed, 0.6, fz * throughSpeed, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.24,
    });

    if (passer.team === 'red' && target && !target.isGK) {
      this._setControlled(target.id);
    }

    this._emitEvent({
      type: 'pass',
      kind: 'through',
      team: passer.team,
      power: clamp(dist / 28, 0.4, 0.78),
      playerId: passer.id,
      pos: { ...passer.pos },
    });
  }

  _executeLobPass(passer, target, { accuracy = 0.94, isGKDistribution = false, isCorner = false } = {}) {
    if (!passer) return;

    const attackDir = passer.team === 'red' ? 1 : -1;
    let toX, toZ;
    if (target) {
      // Lead forward into open lane for classic through-ball / cross feel
      const leadX = isCorner ? 0 : attackDir * clamp(3.6 + target.speed * 0.25, 2.2, 6.2);
      toX = clamp(target.pos.x + leadX, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(target.pos.z + target.vel.z * 0.35, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    } else {
      toX = clamp(passer.pos.x + Math.sin(passer.yaw) * 19, -PITCH.HALF_LENGTH + 3, PITCH.HALF_LENGTH - 3);
      toZ = clamp(passer.pos.z + Math.cos(passer.yaw) * 19, -PITCH.HALF_WIDTH + 2, PITCH.HALF_WIDTH - 2);
    }

    const spread = (1 - accuracy) * 3.0;
    toX += (Math.random() - 0.5) * spread;
    toZ += (Math.random() - 0.5) * spread;

    const dist = Math.hypot(toX - passer.pos.x, toZ - passer.pos.z);
    const loftVy = isGKDistribution ? 12.2 : isCorner ? 11.4 : clamp(9.2 + dist * 0.12, 9.2, 12.8);
    const { vx, vy, vz } = computeLobVelocity(passer.pos.x, passer.pos.z, toX, toZ, loftVy);

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    passer.yaw = yawFromDir(vx, vz, passer.yaw);

    launchBall(this.ball, passer, vx, vy, vz, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.26,
    });

    if (passer.team === 'red' && target && !target.isGK) {
      this._setControlled(target.id);
    }

    this._emitEvent({
      type: 'kick',
      kind: 'lob',
      team: passer.team,
      power: 0.62,
      playerId: passer.id,
      pos: { ...passer.pos },
    });
  }

  /**
   * Shot model: power (charge) sets pace + lift, aim sets placement. Placement error grows with distance,
   * over-hit power, pressure and sprinting; placed side-foot shots curl in from outside the post.
   * Options: accuracy (0..1, user ~0.95), chip (lofted finish over a rushing keeper).
   */
  _executeShot(shooter, targetZ, power, { accuracy = 0.92, chip = false, ai = false } = {}) {
    if (!shooter) return;
    const S = SHOT_TUNING;

    const p = clamp(power, 0.08, 1.0);
    const goalX = shooter.team === 'red' ? PITCH.HALF_LENGTH : -PITCH.HALF_LENGTH;
    const shoNorm = clamp((shooter.stats.sho - 60) / 35, 0, 1);
    const distToGoal = Math.hypot(goalX - shooter.pos.x, shooter.pos.z);

    let pressured = false;
    let nearestOpp = Infinity;
    for (const o of this.players) {
      if (o.team === shooter.team || o.isGK) continue;
      nearestOpp = Math.min(nearestOpp, Math.hypot(o.pos.x - shooter.pos.x, o.pos.z - shooter.pos.z));
    }
    pressured = nearestOpp < S.PRESSURE_RANGE;
    const moving = shooter.speed > 10.0;

    let sigma =
      S.ERR_BASE +
      S.ERR_ACCURACY * (1 - accuracy) +
      S.ERR_DIST * Math.pow(distToGoal / 30, 1.5) +
      S.ERR_POWER * Math.max(0, p - S.POWER_SAFE) +
      (pressured ? S.ERR_PRESSURE : 0) +
      (moving ? S.ERR_MOVING : 0);
    // AI finishing (never the user): rushed under a closing defender, snatched on the run
    if (ai) {
      if (nearestOpp < S.AI_PRESSURE_RANGE) sigma += S.AI_PRESSURE_ERR * (1 - nearestOpp / S.AI_PRESSURE_RANGE);
      if (moving) sigma += S.AI_MOVING_ERR;
      const gk = this.players.find((o) => o.isGK && o.team !== shooter.team);
      if (gk) {
        const gx = shooter.pos.x - gk.pos.x;
        const gz = shooter.pos.z - gk.pos.z;
        const gd = Math.hypot(gx, gz) || 1;
        const closing = (gk.vel.x * gx + gk.vel.z * gz) / gd;
        if (gd < S.AI_GK_RUSH_RANGE && closing > 2) sigma += S.AI_GK_RUSH_ERR * Math.min(1, closing / 8);
      }
    }
    sigma *= 1.2 - shoNorm * S.ERR_SHO_SKILL;
    if (chip) sigma *= 0.8;

    const wantedZ = clamp(targetZ, -3.4, 3.4);
    const aimZ = wantedZ + gaussianRand() * sigma;

    // Pace
    let hSpeed = (S.SPEED_MIN + (S.SPEED_MAX - S.SPEED_MIN) * p) * (0.93 + shoNorm * S.SHO_SPEED_SPREAD);
    if (chip) hSpeed = clamp(10 + distToGoal * 0.55, 13, 19);

    // Finesse curl for placed shots aimed at a side: launched outside the target, bends back in
    let curve = 0;
    let curlOffset = 0;
    const T0 = distToGoal / Math.max(8, hSpeed * 0.96);
    if (!chip && p < S.FINESSE_MAX_POWER && Math.abs(wantedZ) > 1.3) {
      const amount = S.FINESSE_CURVE * (1 - (p / S.FINESSE_MAX_POWER) * 0.55) * (0.75 + shoNorm * 0.35);
      const dirX = Math.sign(goalX - shooter.pos.x) || 1;
      curve = Math.sign(wantedZ) * dirX * amount;
      // decaying lateral accel: offset ~ 0.5 a T^2 * decay factor
      curlOffset = Math.sign(wantedZ) * 0.5 * amount * T0 * T0 * Math.exp(-FEEL_TUNING.CURVE_DECAY * T0 * 0.4);
    }

    const launchZ = aimZ + curlOffset;
    const dx = goalX - shooter.pos.x;
    const dz = launchZ - shooter.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;

    // Height at the goal line: placed shots stay low, power lifts, over-charge skies it
    let ty;
    if (chip) {
      ty = 1.7 + gaussianRand() * 0.35;
    } else {
      ty = S.HEIGHT_LOW + p * S.HEIGHT_POWER_LIFT + gaussianRand() * S.HEIGHT_ERR * (0.6 + p);
      if (p > S.OVERCHARGE_FROM) {
        ty += ((p - S.OVERCHARGE_FROM) / (1 - S.OVERCHARGE_FROM)) * S.OVERCHARGE_LIFT * (0.4 + Math.random() * 0.9);
      }
    }
    ty = Math.max(BALL_RADIUS, ty);
    const flightT = Math.max(0.12, (dist - 0.85) / (hSpeed * 0.95));
    const y0 = Math.max(BALL_RADIUS, this.ball.pos.y);
    const vy = clamp((ty - y0 - 0.5 * GRAVITY * flightT * flightT) / flightT, -3.0, 14.0);

    const vx = nx * hSpeed;
    const vz = nz * hSpeed;

    shooter.hasBall = false;
    shooter.gkHoldTimer = 0;
    shooter.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    shooter.animState = 'kick';
    shooter.yaw = yawFromDir(vx, vz, shooter.yaw);

    launchBall(this.ball, shooter, vx, vy, vz, {
      isShot: true,
      passTargetId: null,
      pickupCooldown: 0.25,
      curve,
      shotPower: p,
    });

    // Update match stats: shots & shots on target (full trajectory prediction incl. curl & dip)
    this.stats.shots[shooter.team] += 1;
    const cross = predictBallCrossing(this.ball, goalX, 3.0);
    if (cross && Math.abs(cross.z) <= PITCH.GOAL_HALF_WIDTH - 0.05 && cross.y <= PITCH.GOAL_HEIGHT) {
      this.stats.onTarget[shooter.team] += 1;
    }

    if (p >= S.HIT_STOP_POWER && !chip) {
      this._hitStop(FEEL_TUNING.HIT_STOP_SHOT);
      if (shooter.team === 'red') this._requestShake(FEEL_TUNING.SHAKE_SHOT);
    }

    this._emitEvent({
      type: 'shot',
      kind: chip ? 'chip' : curve ? 'finesse' : 'shot',
      team: shooter.team,
      power: Math.max(0.55, p),
      playerId: shooter.id,
      pos: { ...shooter.pos },
    });
  }

  _hitStop(sec) {
    this.hitStopTimer = Math.max(this.hitStopTimer, sec);
  }

  _requestShake(amount) {
    this.fx.shakeSeq += 1;
    this.fx.shake = amount;
  }

  _executeClearance(player, dirX, dirZ) {
    if (!player) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    player.hasBall = false;
    player.gkHoldTimer = 0;
    player.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    player.animState = 'kick';
    player.yaw = yawFromDir(nx, nz, player.yaw);

    launchBall(this.ball, player, nx * 24, 9.2, nz * 24, {
      isShot: false,
      passTargetId: null,
      pickupCooldown: 0.25,
    });

    this._emitEvent({
      type: 'kick',
      kind: 'clear',
      team: player.team,
      power: 0.72,
      playerId: player.id,
      pos: { ...player.pos },
    });
  }

  _executeTackle(player, dirX, dirZ, cooldown = MATCH_TIMINGS.TACKLE_COOLDOWN) {
    if (!player || player.tackleCooldown > 0 || player.tackleTimer > 0) return;

    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-4 ? dirX / len : Math.sin(player.yaw);
    const nz = len > 1e-4 ? dirZ / len : Math.cos(player.yaw);

    const lungeSpeed = 14.5 + clamp((player.stats.def - 60) / 35, 0, 1) * 2.2;
    player.vel.x = nx * lungeSpeed;
    player.vel.z = nz * lungeSpeed;
    player.yaw = yawFromDir(nx, nz, player.yaw);
    player.tackleTimer = MATCH_TIMINGS.TACKLE_DURATION;
    player.tackleCooldown = cooldown;
    player.animState = 'tackle';
    player.stamina = clamp(player.stamina - 0.08, 0, 1);

    this._emitEvent({
      type: 'tackle',
      team: player.team,
      success: false,
      playerId: player.id,
      pos: { ...player.pos },
    });
  }

  _handleUserControls(dt, actions) {
    const controlled = this.players.find((p) => p.id === this.controlledId);
    if (!controlled) return;
    // Super shot (src/game/superShot.js) owns the input while aiming / during its cinematic
    if (this.userControlLock) {
      this.passTargetId = null;
      return;
    }

    const move = this.input.getMoveVector();
    const sprinting = this.input.isSprinting();
    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;

    // Q / Tab always manually switches controlled Red outfielder
    if (actions.switchPressed) {
      this.switchPlayer();
    }

    // Re-fetch controlled in case Q switched it
    const active = this.players.find((p) => p.id === this.controlledId);
    if (!active) return;

    // Live pass target computation for visual ring when Red has possession
    const redTeammates = this.players.filter((p) => p.team === 'red');
    const blueOpponents = this.players.filter((p) => p.team === 'blue');
    if (active.hasBall) {
      const aimX = move.active ? move.x : Math.sin(active.yaw);
      const aimZ = move.active ? move.z : Math.cos(active.yaw);
      const target = findBestPassTarget(active, redTeammates, blueOpponents, aimX, aimZ, {
        allowGK: false,
      });
      this.passTargetId = target ? target.id : null;
    } else {
      this.passTargetId = null;
    }

    // If Red GK is holding ball and user presses Pass/Through/Lob/Shoot, distribute immediately!
    if (owner && owner.team === 'red' && owner.isGK) {
      if (actions.passPressed || actions.throughPressed || actions.lobPressed || actions.shootPressed) {
        const aimX = move.active ? move.x : 1;
        const aimZ = move.active ? move.z : 0;
        const target = findBestPassTarget(owner, redTeammates, blueOpponents, aimX, aimZ, {
          allowGK: false,
          preferForward: true,
        });
        if (actions.lobPressed || actions.shootPressed) {
          this._executeLobPass(owner, target, { isGKDistribution: true });
        } else if (actions.throughPressed) {
          this._executeThroughPass(owner, target, { accuracy: 0.95 });
        } else {
          this._executeGroundPass(owner, target, { isGKDistribution: true });
        }
      }
    }

    // Handle active player movement (unless mid-tackle or stunned)
    if (active.stunTimer > 0) {
      active.vel.x *= Math.exp(-8 * dt);
      active.vel.z *= Math.exp(-8 * dt);
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      active.speed = Math.hypot(active.vel.x, active.vel.z);
      active.animState = 'idle';
      this._resetShotCharge();
      return;
    }

    if (active.tackleTimer > 0) {
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      active.vel.x *= Math.exp(-4.5 * dt);
      active.vel.z *= Math.exp(-4.5 * dt);
      active.speed = Math.hypot(active.vel.x, active.vel.z);
      active.animState = 'tackle';
      return;
    }

    if (move.active) {
      const stickScale = Number.isFinite(move.magnitude) ? 0.48 + 0.52 * move.magnitude : 1.0;
      movePlayerToward(active, active.pos.x + move.x * 5.0, active.pos.z + move.z * 5.0, dt, {
        sprint: sprinting,
        speedMult: 1.02 * stickScale,
        arrivalRadius: 0.1,
        isControlled: true,
      });
    } else {
      // Crisp stop & face ball when idle
      const brake = Math.exp(-16 * dt);
      active.vel.x *= brake;
      active.vel.z *= brake;
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      active.speed = Math.hypot(active.vel.x, active.vel.z);
      if (active.speed < 0.2) {
        active.vel.x = 0;
        active.vel.z = 0;
        active.speed = 0;
      }
      if (!active.hasBall) {
        active.yaw = lerpAngle(
          active.yaw,
          yawFromDir(this.ball.pos.x - active.pos.x, this.ball.pos.z - active.pos.z, active.yaw),
          1 - Math.exp(-10 * dt)
        );
      }
      if (active.kickTimer <= 0) {
        active.animState = active.speed < 0.5 ? 'idle' : 'run';
      }
      active.stamina = clamp(active.stamina + 0.31 * dt, 0, 1);
      if (active.stamina >= 0.16) active.sprintExhausted = false;
    }

    // =========================================================================
    // OFFENSIVE ACTIONS (when active Red player has ball)
    // =========================================================================
    if (active.hasBall) {
      // S / Pad A(X) -> Ground Pass
      if (actions.passPressed) {
        this._resetShotCharge();
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        const target = findBestPassTarget(active, redTeammates, blueOpponents, aimX, aimZ, {
          allowGK: false,
        });
        this._executeGroundPass(active, target, { accuracy: 0.96 });
        return;
      }

      // W / Pad Y(Triangle) -> Through-Ball (Podanie na dobieg)
      if (actions.throughPressed) {
        this._resetShotCharge();
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        const target = findBestPassTarget(active, redTeammates, blueOpponents, aimX, aimZ, {
          allowGK: false,
          preferForward: true,
        });
        this._executeThroughPass(active, target, { accuracy: 0.95 });
        return;
      }

      // A / Pad X(Square) -> Lob / Cross
      if (actions.lobPressed) {
        this._resetShotCharge();
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        const target = findBestPassTarget(active, redTeammates, blueOpponents, aimX, aimZ, {
          allowGK: false,
          isLob: true,
        });
        this._executeLobPass(active, target, { accuracy: 0.95 });
        return;
      }

      // D / Space / Pad B(Circle) -> Charge Shot on hold, release to shoot!
      if (actions.shootPressed || (this.input.isShootHeld() && !this.chargingShot)) {
        this.chargingShot = true;
        this.shotChargeTime = 0;
        this.shotCharge = 0.08;
      }

      if (this.chargingShot) {
        this.shotChargeTime += dt;
        this.shotCharge = clamp(this.shotChargeTime / MATCH_TIMINGS.SHOT_CHARGE_DURATION, 0.08, 1.0);

        // Full charge near the box with a full SUPER meter -> the super shot takes over (human only)
        if (this.shotCharge >= 1 && this.input.isShootHeld() && this.onFullCharge?.(active)) {
          this._resetShotCharge();
          return;
        }

        const shouldFire =
          actions.shootReleased ||
          !this.input.isShootHeld() ||
          this.shotChargeTime >= MATCH_TIMINGS.SHOT_AUTO_RELEASE_DURATION;

        if (shouldFire) {
          // Aim toward Blue goal (+30) with natural stick Z bias for top/bottom corners!
          // Aim: stick picks the side of the goal (full up/down = inside of the post); no stick = where he faces
          const fx = Math.sin(active.yaw);
          const fz = Math.cos(active.yaw);
          const facingZ = fx > 0.2 ? active.pos.z + ((PITCH.HALF_LENGTH - active.pos.x) * fz) / fx : 0;
          const naturalZ = clamp(facingZ, -2.2, 2.2) * 0.7;
          const targetZ = move.active
            ? clamp(move.z * SHOT_TUNING.USER_AIM_Z + naturalZ * 0.2, -3.4, 3.4)
            : naturalZ;
          const power = this.shotCharge;
          this._resetShotCharge();
          this._executeShot(active, targetZ, power, { accuracy: SHOT_TUNING.USER_ACCURACY });
          return;
        }
      }
      return;
    }

    // Lost ball while charging -> cancel charge cleanly
    if (this.chargingShot) {
      this._resetShotCharge();
    }

    // =========================================================================
    // DEFENSIVE ACTIONS (when Red active player does NOT have ball)
    // =========================================================================
    // S / W / Pad A(X) / Pad Y(Triangle) -> Switch to nearest Red defender to ball!
    if (actions.passPressed || actions.throughPressed) {
      this.switchPlayer();
      return;
    }

    // D / A / Space / Pad B(Circle) / Pad X(Square) -> Tackle / Slide Steal Lunge!
    if ((actions.shootPressed || actions.lobPressed) && active.tackleCooldown <= 0) {
      let dirX = move.active ? move.x : Math.sin(active.yaw);
      let dirZ = move.active ? move.z : Math.cos(active.yaw);

      // Subtle magnetic lunge assist toward ball if close!
      const toBallX = this.ball.pos.x - active.pos.x;
      const toBallZ = this.ball.pos.z - active.pos.z;
      const ballDist = Math.hypot(toBallX, toBallZ);
      if (ballDist < 4.8 && ballDist > 0.1) {
        const bnx = toBallX / ballDist;
        const bnz = toBallZ / ballDist;
        const dot = bnx * dirX + bnz * dirZ;
        if (!move.active || dot > 0.25) {
          dirX = bnx;
          dirZ = bnz;
        }
      }
      this._executeTackle(active, dirX, dirZ, MATCH_TIMINGS.TACKLE_COOLDOWN);
    }
  }

  /**
   * Keeper body capsule (segment a-b + radius) for the current pose. Dive: feet -> fingertips,
   * stretching out over DIVE_STRETCH_SEC; standing: vertical body with arms.
   */
  _gkCapsule(gk) {
    const T = GK_TUNING;
    const fwdX = gk.team === 'red' ? 1 : -1;
    const x = gk.pos.x;
    const z = gk.pos.z;
    if (gk.diveTimer > 0 && gk.gkDiveKind === 'dive') {
      const prog = clamp(gk.gkDiveElapsed / T.DIVE_STRETCH_SEC, 0, 1);
      const theta = gk.gkDiveTheta * (0.3 + 0.7 * prog);
      const lift = gk.gkDiveLift * prog;
      const ay = 0.25 + lift;
      return {
        a: { x, y: ay, z },
        b: { x: x + fwdX * 0.15, y: ay + Math.cos(theta) * T.BODY_REACH, z: z + gk.diveDir * Math.sin(theta) * T.BODY_REACH },
        r: T.HAND_RADIUS,
        kind: 'dive',
      };
    }
    if (gk.diveTimer > 0 && gk.gkDiveKind === 'smother') {
      const yaw = gk.yaw;
      return {
        a: { x, y: 0.35, z },
        b: { x: x + Math.sin(yaw) * 1.8, y: 0.4, z: z + Math.cos(yaw) * 1.8 },
        r: 0.55,
        kind: 'smother',
      };
    }
    if (gk.gkDownTimer > 0) {
      return {
        a: { x, y: 0.3, z },
        b: { x, y: 0.3 + gk.gkDiveLift * 0.3, z: z + (gk.diveDir || 1) * 1.9 },
        r: 0.4,
        kind: 'down',
      };
    }
    const block = gk.gkPose === 'block' || gk.gkPose === 'set';
    return {
      a: { x, y: 0.3, z },
      b: { x, y: T.STAND_TOP, z },
      r: block ? T.BLOCK_RADIUS : T.STAND_RADIUS,
      kind: block ? 'block' : 'stand',
    };
  }

  /**
   * Swept ball-vs-keeper contact for this frame (before the ball is integrated, so a keeper on his line
   * gets first touch before goal detection). Resolves catch / parry / tip / spill / punch / claim.
   */
  _resolveGoalkeeperContacts(dt) {
    const ball = this.ball;
    if (ball.ownerId || ball.superShot) return; // super shot: unstoppable, the keeper is scripted
    const T = GK_TUNING;

    const p0 ={ x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    const p1 = {
      x: ball.pos.x + ball.vel.x * dt,
      y: Math.max(BALL_RADIUS, ball.pos.y + ball.vel.y * dt + 0.5 * GRAVITY * dt * dt),
      z: ball.pos.z + ball.vel.z * dt,
    };

    for (const gk of this.players) {
      if (!gk.isGK || gk.hasBall || gk.gkSaveCooldown > 0) continue;
      if (ball.pickupCooldown > 0 && ball.pickupIgnoreId === gk.id) continue;
      // Hands only inside (or right at the edge of) own penalty area
      const goalX = gk.team === 'red' ? -PITCH.HALF_LENGTH : PITCH.HALF_LENGTH;
      if (Math.abs(gk.pos.x - goalX) > PITCH.PENALTY_DEPTH + 0.5) continue;
      if (Math.abs(ball.pos.x - gk.pos.x) > 4.5 || Math.abs(ball.pos.z - gk.pos.z) > 4.5) continue;

      const cap = this._gkCapsule(gk);
      const hit = segmentSegmentDistance(p0, p1, cap.a, cap.b);
      if (hit.dist > cap.r + BALL_RADIUS) continue;

      // Own team's pass rolling past the keeper towards a teammate: leave it
      if (ball.lastTouchTeam === gk.team && ball.passTargetId && !ball.shotInFlight) continue;

      const contact = {
        x: p0.x + (p1.x - p0.x) * hit.s,
        y: p0.y + (p1.y - p0.y) * hit.s,
        z: p0.z + (p1.z - p0.z) * hit.s,
      };
      this._handleKeeperContact(gk, cap, hit.t, contact);
      return;
    }
  }

  _handleKeeperContact(gk, cap, alongBody, contact) {
    const T = GK_TUNING;
    const F = FEEL_TUNING;
    const ball = this.ball;
    const fwdX = gk.team === 'red' ? 1 : -1;
    const goalX = -fwdX * PITCH.HALF_LENGTH;
    const norm = gkSkillNorm(gk, this.difficulty);
    const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const towardGoal = (goalX - ball.pos.x) * ball.vel.x > 0;
    const isEnemyShot = Boolean(ball.shotInFlight && ball.shotTeam && ball.shotTeam !== gk.team);
    const dangerous = isEnemyShot || (towardGoal && speed > 15);

    const setBallFree = (vx, vy, vz, cooldown = 0.32) => {
      setBallTouch(ball, gk);
      ball.ownerId = null;
      ball.pos.x = contact.x;
      ball.pos.y = Math.max(BALL_RADIUS, contact.y);
      ball.pos.z = contact.z;
      ball.vel.x = vx;
      ball.vel.y = vy;
      ball.vel.z = vz;
      ball.curve = 0;
      ball.shotInFlight = false;
      ball.shotTeam = null;
      ball.passTargetId = null;
      ball.pickupIgnoreId = gk.id;
      ball.pickupCooldown = cooldown;
      ball.nearMissReported = false;
    };

    // Crosses / loose balls: claim, or punch clear when an attacker is challenging
    if (!dangerous) {
      let contested = false;
      for (const o of this.players) {
        if (o.team === gk.team) continue;
        if (Math.hypot(o.pos.x - ball.pos.x, o.pos.z - ball.pos.z) < T.PUNCH_CONTEST_RANGE) {
          contested = true;
          break;
        }
      }
      if (ball.pos.y > T.CLAIM_MIN_HEIGHT && contested) {
        const side = Math.sign(ball.pos.z) || (Math.random() < 0.5 ? -1 : 1);
        const l = Math.hypot(0.85, 0.55);
        const sp = 13 + Math.random() * 4;
        setBallFree((fwdX * 0.85 * sp) / l, 6.5 + Math.random() * 2, (side * 0.55 * sp) / l, 0.4);
        gk.gkSaveCooldown = T.SAVE_COOLDOWN;
        gk.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
        this._requestShake(F.SHAKE_SAVE_CATCH);
        this._emitEvent({ type: 'kick', kind: 'punch', team: gk.team, power: 0.6, playerId: gk.id, pos: { ...ball.pos } });
        return;
      }
      this._giveBallTo(gk, { isGKCatch: true });
      gk.gkSaveCooldown = 0.25;
      return;
    }

    // ---- Shot stopping ----
    if (isEnemyShot) this.stats.saves[gk.team] += 1;
    const diving = cap.kind === 'dive';
    const fingertip = diving && alongBody > 0.8;

    // Rare howler: squirms through the gloves
    if (speed > 26 && cap.kind !== 'smother' && Math.random() < T.HOWLER_CHANCE * (1.3 - norm)) {
      ball.vel.x *= 0.7;
      ball.vel.z *= 0.7;
      ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 0.8;
      ball.curve = 0;
      gk.gkSaveCooldown = 0.7;
      if (isEnemyShot) this.stats.saves[gk.team] -= 1;
      return;
    }

    let catchP = clamp((T.CATCH_SPEED_HARD - speed) / (T.CATCH_SPEED_HARD - T.CATCH_SPEED_EASY), 0, 1);
    if (cap.kind === 'smother' || cap.kind === 'down') {
      catchP = cap.kind === 'smother' ? 0.85 : 0.35;
    } else if (diving) {
      catchP *= fingertip ? 0 : 0.5 + 0.4 * norm;
    } else {
      catchP = Math.min(1, catchP * (0.75 + 0.3 * norm) + 0.2);
    }
    if (ball.pos.y > 2.3) catchP *= 0.5;

    const spectacular = diving && (fingertip || speed > 30);
    const emitSave = (caught, kind) => {
      this._emitEvent({
        type: 'save',
        team: gk.team,
        playerId: gk.id,
        pos: { ...contact },
        caught,
        kind,
        spectacular,
        shotSpeed: speed,
      });
    };

    if (Math.random() < catchP) {
      const fumbleP = T.FUMBLE_CHANCE * (1.2 - norm) * clamp(speed / 30, 0.4, 1.4);
      if (Math.random() < fumbleP) {
        // Spill: drops loose in front of goal
        const side = (Math.random() - 0.5) * 6;
        setBallFree(fwdX * (2.5 + Math.random() * 3.5), 1.6 + Math.random(), side, 0.45);
        gk.gkSaveCooldown = 0.5;
        this._hitStop(F.HIT_STOP_SAVE * 0.7);
        this._requestShake(F.SHAKE_SAVE_CATCH);
        emitSave(false, 'spill');
        return;
      }
      this._giveBallTo(gk, { isGKCatch: true });
      gk.gkSaveCooldown = 0.25;
      this._hitStop(diving ? F.HIT_STOP_SAVE : F.HIT_STOP_SAVE * 0.5);
      this._requestShake(diving ? F.SHAKE_SAVE_DIVE * 0.8 : F.SHAKE_SAVE_CATCH);
      emitSave(true, cap.kind === 'smother' ? 'smother' : 'catch');
      return;
    }

    // Parry: good keepers push it wide / over, weaker ones back into the danger zone
    const safe = Math.random() < T.SAFE_PARRY_BASE + norm * T.SAFE_PARRY_SKILL;
    const sideSign = Math.sign(contact.z - gk.pos.z) || gk.diveDir || Math.sign(contact.z) || 1;
    let kind;
    if (safe && contact.y > 2.1) {
      // Tipped over the bar
      setBallFree(ball.vel.x * 0.32, 8.0 + Math.random() * 2.0, ball.vel.z * 0.4);
      kind = 'tip';
    } else if (safe) {
      // Pushed round the post
      setBallFree(ball.vel.x * 0.22, 2.0 + Math.random() * 2.5, sideSign * (9 + Math.random() * 4));
      kind = 'parry_wide';
    } else {
      // Parried back out — rebound!
      setBallFree(fwdX * (8 + Math.random() * 6), 2.5 + Math.random() * 3, sideSign * (5 + Math.random() * 6));
      kind = 'parry';
    }
    gk.gkSaveCooldown = T.SAVE_COOLDOWN;
    this._hitStop(F.HIT_STOP_SAVE);
    this._requestShake(diving ? F.SHAKE_SAVE_DIVE : F.SHAKE_SAVE_CATCH * 1.4);
    emitSave(false, kind);
  }

  _resolveBallInteractions() {
    const ball = this.ball;
    const currentOwner = ball.ownerId ? this.players.find((p) => p.id === ball.ownerId) : null;

    // 1. Keeper saves / claims are resolved earlier each frame by _resolveGoalkeeperContacts (swept capsule test)

    // 2. Steals against the ball carrier (GK hold is protected!)
    if (currentOwner && !(currentOwner.isGK && currentOwner.gkHoldTimer > 0)) {
      if (currentOwner.stealImmuneTimer <= 0) {
        for (const p of this.players) {
          if (p.team === currentOwner.team || p.stunTimer > 0) continue;

          const distToBall = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
          const distToCarrier = Math.hypot(currentOwner.pos.x - p.pos.x, currentOwner.pos.z - p.pos.z);

          // 1v1 smother: keeper dives at the attacker's feet
          if (p.isGK && p.diveTimer > 0 && p.gkDiveKind === 'smother') {
            if (!p.gkSmotherRolled && distToBall <= GK_TUNING.SMOTHER_REACH) {
              p.gkSmotherRolled = true;
              const norm = gkSkillNorm(p, this.difficulty);
              const dribble = clamp((currentOwner.stats.pac - 60) / 35, 0, 1);
              if (Math.random() < GK_TUNING.SMOTHER_WIN_BASE + norm * 0.3 - dribble * 0.12) {
                currentOwner.hasBall = false;
                currentOwner.stunTimer = MATCH_TIMINGS.TACKLE_STUN_SEC;
                this._giveBallTo(p, { isGKCatch: true });
                this._hitStop(FEEL_TUNING.HIT_STOP_SAVE);
                this._requestShake(FEEL_TUNING.SHAKE_SAVE_DIVE * 0.8);
                this.stats.saves[p.team] += 1;
                this._emitEvent({ type: 'save', team: p.team, playerId: p.id, pos: { ...ball.pos }, caught: true, kind: 'smother', spectacular: true });
                return;
              }
              // Attacker skips past the diving keeper
              currentOwner.stealImmuneTimer = 0.55;
            }
            continue;
          }

          const isTackling = p.tackleTimer > 0.06;
          if (isTackling) {
            // Lunge reaching the ball wins it; reaching only the carrier is a 50/50-ish body tackle
            const wonBall = distToBall <= 1.85;
            const bodyHit = !wonBall && distToCarrier <= 1.75;
            if (!wonBall && !bodyHit) continue;
            if (bodyHit) {
              p.tackleTimer = 0; // the challenge is spent either way
              if (Math.random() > FEEL_TUNING.BODY_TACKLE_WIN + (p.stats.def - currentOwner.stats.pac) * 0.006) {
                p.stunTimer = 0.25;
                currentOwner.stealImmuneTimer = 0.3;
                continue;
              }
            }
          } else {
            // Passive body contact: a challenge roll at most every CHALLENGE_INTERVAL per defender
            if (distToBall > 1.05 || p.challengeTimer > 0) continue;
            p.challengeTimer = FEEL_TUNING.CHALLENGE_INTERVAL;
            const defEdge = (p.stats.def - currentOwner.stats.pac) * 0.008;
            if (Math.random() >= clamp(FEEL_TUNING.PASSIVE_STEAL_BASE + defEdge, 0.12, 0.6)) continue;
          }

          currentOwner.hasBall = false;
          currentOwner.stunTimer = MATCH_TIMINGS.TACKLE_STUN_SEC;
          p.stealImmuneTimer = 0.42;
          this._giveBallTo(p, { isGKCatch: p.isGK });

          this._emitEvent({
            type: 'tackle',
            team: p.team,
            success: true,
            playerId: p.id,
            pos: { ...ball.pos },
          });
          return;
        }
      }
      return;
    }

    // 3. Free Ball Pickup / First-Touch Reception by Outfield Players
    // (a ball still climbing out of a kick/punt cannot be plucked out of the air)
    if (!currentOwner && !ball.superShot && ball.pos.y <= 1.85 && !(ball.vel.y > 3.5 && ball.pos.y > 0.95)) {
      let bestPicker = null;
      let bestScore = Infinity;

      for (const p of this.players) {
        if (p.isGK || p.stunTimer > 0) continue;
        if (ball.pickupCooldown > 0 && ball.pickupIgnoreId === p.id) continue;

        const dist = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
        const isPassTarget = ball.passTargetId === p.id;
        const reach = isPassTarget ? 1.48 : p.tackleTimer > 0 ? 1.65 : 1.15;

        if (dist <= reach) {
          const score = dist - (isPassTarget ? 0.55 : 0);
          if (score < bestScore) {
            bestScore = score;
            bestPicker = p;
          }
        }
      }

      if (bestPicker) {
        const ballSpeed = Math.hypot(ball.vel.x, ball.vel.z);
        // Very fast enemy shot hitting a defender body -> crisp block deflection!
        if (ball.shotInFlight && ball.shotTeam !== bestPicker.team && ballSpeed > 26 && bestPicker.tackleTimer <= 0) {
          const nx = (bestPicker.pos.x - ball.pos.x) || 1;
          const nz = (bestPicker.pos.z - ball.pos.z) || 0.2;
          const l = Math.hypot(nx, nz) || 1;
          launchBall(ball, bestPicker, (-nx / l) * 9.5, 4.2, (-nz / l) * 9.5, {
            isShot: false,
            pickupCooldown: 0.22,
          });
          this._emitEvent({
            type: 'kick',
            kind: 'block',
            team: bestPicker.team,
            power: 0.48,
            playerId: bestPicker.id,
            pos: { ...ball.pos },
          });
        } else {
          this._giveBallTo(bestPicker);
        }
      }
    }
  }

  _handleGoalScored(scoringTeam) {
    this.score[scoringTeam] += 1;
    this.phase = 'goal';
    this.phaseTimer = MATCH_TIMINGS.GOAL_CELEBRATION_SEC;
    this._resetShotCharge();

    // Release ball ownership so it settles naturally in the net
    this.ball.ownerId = null;
    this.ball.shotInFlight = false;
    for (const p of this.players) {
      p.hasBall = false;
      p.isPassTarget = false;
    }

    // Determine scorer (and detect own goals cleanly)
    const isOwnGoal = Boolean(this.ball.lastTouchTeam && this.ball.lastTouchTeam !== scoringTeam);
    let scorerData = null;
    if (!isOwnGoal && this.ball.lastTouchPlayer) {
      scorerData = this.ball.lastTouchPlayer;
    } else if (scoringTeam === 'red' && this.ball.lastRedTouchPlayer) {
      scorerData = this.ball.lastRedTouchPlayer;
    } else if (scoringTeam === 'blue' && this.ball.lastBlueTouchPlayer) {
      scorerData = this.ball.lastBlueTouchPlayer;
    } else {
      const fwd = this.players.find((p) => p.team === scoringTeam && p.slot === 'FWD');
      scorerData = fwd ? fwd.data : null;
    }

    const totalMatchSec = this.halfDurationSec * 2;
    const minute = clamp(Math.ceil((Math.max(1, this.clockSec) / totalMatchSec) * 90), 1, 90);

    const goalRecord = {
      team: scoringTeam,
      minute,
      player: scorerData,
      isOwnGoal,
      pos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
      score: { ...this.score },
    };

    this.scorers.push({
      team: scoringTeam,
      minute,
      player: scorerData,
      isOwnGoal,
    });
    this.lastGoal = goalRecord;

    // Trigger celebration animations for scoring team
    for (const p of this.players) {
      if (p.team === scoringTeam) {
        p.animState = 'celebrate';
        p.vel.x *= 0.25;
        p.vel.z *= 0.25;
      } else {
        p.animState = 'idle';
        p.vel.x = 0;
        p.vel.z = 0;
        p.speed = 0;
      }
    }

    // Conceding team gets next kickoff
    this.kickoffTeam = scoringTeam === 'red' ? 'blue' : 'red';

    if (typeof this.callbacks.onGoal === 'function') {
      this.callbacks.onGoal(goalRecord);
    }
    this._emitEvent({
      type: 'goal',
      ...goalRecord,
    });
    this._emitStateChange();
  }

  _tickPlayerTimers(dt) {
    for (const p of this.players) {
      p.animTime += dt;
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - dt);
      if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
      if (p.stealImmuneTimer > 0) p.stealImmuneTimer = Math.max(0, p.stealImmuneTimer - dt);
      if (p.gkSaveCooldown > 0) p.gkSaveCooldown = Math.max(0, p.gkSaveCooldown - dt);
      if (p.challengeTimer > 0) p.challengeTimer = Math.max(0, p.challengeTimer - dt);
    }
  }

  update(rawDt) {
    if (this.phase === 'idle' || this.phase === 'fulltime' || this.paused) {
      return;
    }

    // Clamp dt strictly (max 0.05s) for rock-solid deterministic physics
    let dt = clamp(Number(rawDt) || 0, 0, MATCH_TIMINGS.MAX_DT);
    if (dt <= 0) return;

    // Hit-stop: a few frames of near-freeze on thunderous shots, saves and post hits
    if (this.hitStopTimer > 0 && this.phase === 'playing') {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      dt *= FEEL_TUNING.HIT_STOP_TIMESCALE;
    }

    this._tickPlayerTimers(dt);

    // -----------------------------------------------------------------------
    // PHASE: KICKOFF (brief anticipation -> instant break on Red input or timer)
    // -----------------------------------------------------------------------
    if (this.phase === 'kickoff') {
      this.phaseTimer -= dt;
      const userReady =
        this.kickoffTeam === 'red' &&
        this.phaseTimer < MATCH_TIMINGS.KICKOFF_HOLD_SEC - 0.18 &&
        this.input.hasAnyActiveInput();

      if (this.phaseTimer <= 0 || userReady) {
        this.phase = 'playing';
        // Give kicking team striker crisp first touch so kickoff NEVER stalls!
        const kicker = this.players.find((p) => p.team === this.kickoffTeam && p.slot === 'FWD');
        if (kicker) {
          this._giveBallTo(kicker);
          if (kicker.team === 'blue') {
            kicker.aiDecisionTimer = 0.2;
          }
        }
        this._emitStateChange();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: SET PIECE (quick 0.8s automatic reset for throw-ins / corners / goal kicks)
    // -----------------------------------------------------------------------
    if (this.phase === 'set_piece') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this._releaseSetPieceIntoPlay();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: GOAL CELEBRATION (2.8s)
    // -----------------------------------------------------------------------
    if (this.phase === 'goal') {
      this.phaseTimer -= dt;
      // Keep ball physics rolling inside goal net during celebration!
      stepBallPhysics(this.ball, dt, { checkRules: false, owner: null });

      // Gentle celebration jog/bounce for scoring team
      const scoringTeam = this.lastGoal?.team;
      for (const p of this.players) {
        if (p.team === scoringTeam) {
          p.animState = 'celebrate';
          p.speed = 0;
        }
      }

      if (this.phaseTimer <= 0) {
        this._setupKickoff(this.kickoffTeam, 'whistle');
        this._emitStateChange();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: HALFTIME (2.5s)
    // -----------------------------------------------------------------------
    if (this.phase === 'halftime') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.half = 2;
        this._setupKickoff('blue', 'second_half');
        this._emitStateChange();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: PLAYING (Live 6v6 Football!)
    // -----------------------------------------------------------------------
    this.clockSec += dt;

    // Check halftime / fulltime clock boundaries
    if (this.half === 1 && this.clockSec >= this.halfDurationSec) {
      this.clockSec = this.halfDurationSec;
      this.phase = 'halftime';
      this.phaseTimer = MATCH_TIMINGS.HALFTIME_PAUSE_SEC;
      this._resetShotCharge();
      this.ball.ownerId = null;
      for (const p of this.players) {
        p.hasBall = false;
        p.vel.x = 0;
        p.vel.z = 0;
        p.speed = 0;
        p.animState = 'idle';
      }
      this._emitEvent({ type: 'halftime', score: { ...this.score } });
      this._emitStateChange();
      return;
    }

    if (this.half === 2 && this.clockSec >= this.halfDurationSec * 2) {
      this.clockSec = this.halfDurationSec * 2;
      this.phase = 'fulltime';
      this._resetShotCharge();
      this.input.setInMatch(false);
      this.ball.ownerId = null;
      for (const p of this.players) {
        p.hasBall = false;
        p.vel.x = 0;
        p.vel.z = 0;
        p.speed = 0;
        p.animState = 'idle';
      }
      this._emitEvent({
        type: 'fulltime',
        score: { ...this.score },
        stats: this._cloneStats(),
        scorers: this.scorers.slice(),
      });
      this._emitStateChange();
      return;
    }

    // Consume keyboard edge events for this tick
    const actions = this.input.consumeActions();

    // Update Red user controlled player
    this._handleUserControls(dt, actions);

    // Assign non-overlapping team AI roles once per frame
    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    const roles = assignTeamAIRoles(this.players, this.ball, this.controlledId);
    // Team possession clock (AI builds up instead of shooting the instant it wins the ball)
    if (owner && owner.team !== this._possTeam) {
      this._possTeam = owner.team;
      this._possSec = 0;
    } else if (owner) {
      this._possSec = (this._possSec || 0) + dt;
    }
    const aiCtx = {
      ball: this.ball,
      players: this.players,
      owner,
      roles,
      possessionSec: owner ? this._possSec || 0 : 0,
      difficulty: this.difficulty,
      actions: this._aiActions,
    };

    // Update all 11 AI-driven players (both GKs + 5 Red teammates + 5 Blue outfielders)
    for (const p of this.players) {
      if (p.id === this.controlledId || p.scripted) continue; // scripted: posed by the super shot
      if (p.isGK) {
        updateGoalkeeperAI(p, aiCtx, dt);
      } else {
        updateOutfieldAI(p, aiCtx, dt);
      }
    }

    // Resolve player-player spacing & pitch clamping
    resolvePlayerCollisions(this.players);

    // Step 3D ball physics (dribble magnetism or free 3D trajectory + posts + nets + OOB)
    // Keepers get first touch on this frame's ball path (swept test, before goal-line detection)
    this._resolveGoalkeeperContacts(dt);

    const currentOwner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    const phys = stepBallPhysics(this.ball, dt, { checkRules: true, owner: currentOwner });

    for (const evt of phys.events) {
      if (evt.type === 'post') this._hitStop(FEEL_TUNING.HIT_STOP_POST);
      this._emitEvent(evt);
    }

    if (phys.goalScored) {
      this._handleGoalScored(phys.goalScored);
      return;
    }

    if (phys.outOfBounds) {
      this._setupSetPiece(phys.outOfBounds);
      return;
    }

    // Resolve GK saves, tackle steals, and free ball pickups
    this._resolveBallInteractions();

    // Track possession time
    const posOwner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    if (posOwner) {
      this.stats.possessionSec[posOwner.team] += dt;
    } else if (this.ball.lastTouchTeam) {
      this.stats.possessionSec[this.ball.lastTouchTeam] += dt * 0.4;
    }

    // Refresh per-player flags cleanly for snapshot
    for (const p of this.players) {
      p.hasBall = this.ball.ownerId === p.id;
      p.isControlled = p.id === this.controlledId;
      p.isPassTarget = p.id === this.passTargetId;
    }
  }

  _cloneStats() {
    return {
      shots: { ...this.stats.shots },
      onTarget: { ...this.stats.onTarget },
      possessionSec: {
        red: Math.round(this.stats.possessionSec.red * 10) / 10,
        blue: Math.round(this.stats.possessionSec.blue * 10) / 10,
      },
      saves: { ...this.stats.saves },
    };
  }

  getState() {
    return {
      phase: this.phase,
      setPieceType: this.setPiece ? this.setPiece.type : null,
      setPieceTeam: this.setPiece ? this.setPiece.team : null,
      clockSec: this.clockSec,
      half: this.half,
      halfDurationSec: this.halfDurationSec,
      score: { red: this.score.red, blue: this.score.blue },
      ball: {
        pos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
        vel: { x: this.ball.vel.x, y: this.ball.vel.y, z: this.ball.vel.z },
        radius: this.ball.radius,
        lastTouchTeam: this.ball.lastTouchTeam,
        lastTouchPlayer: this.ball.lastTouchPlayer,
        passTargetId: this.ball.passTargetId ?? null,
        curve: this.ball.curve || 0,
        shotInFlight: Boolean(this.ball.shotInFlight),
      },
      players: this.players.map((p) => ({
        id: p.id,
        team: p.team,
        slot: p.slot,
        isGK: p.isGK,
        data: p.data,
        pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
        vel: { x: p.vel.x, y: p.vel.y, z: p.vel.z },
        yaw: p.yaw,
        speed: p.speed,
        animState: p.animState,
        animTime: p.animTime,
        kickTimer: p.kickTimer,
        tackleTimer: p.tackleTimer,
        diveDir: p.diveDir,
        diveTimer: p.diveTimer,
        gkPose: p.gkPose || null,
        gkDiveLift: p.gkDiveLift || 0,
        gkDiveTheta: p.gkDiveTheta || 0,
        gkDiveElapsed: p.gkDiveElapsed || 0,
        stamina: p.stamina,
        hasBall: p.hasBall,
        isControlled: p.isControlled,
        isPassTarget: p.isPassTarget,
      })),
      controlledId: this.controlledId,
      shotCharge: this.shotCharge,
      scorers: this.scorers.map((s) => ({ ...s })),
      stats: this._cloneStats(),
      lastGoal: this.lastGoal ? { ...this.lastGoal, pos: { ...this.lastGoal.pos }, score: { ...this.lastGoal.score } } : null,
      paused: this.paused,
      difficulty: this.difficultyKey,
      fx: { shakeSeq: this.fx.shakeSeq, shake: this.fx.shake, hitStop: this.hitStopTimer > 0 },
    };
  }

  dispose() {
    this.input.dispose();
    this.players = [];
    this.phase = 'idle';
  }
}
