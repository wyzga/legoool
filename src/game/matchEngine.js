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
  MATE_DIFFICULTY,
  MATCH_TIMINGS,
  GK_TUNING,
  KEEPER_HANDS_ROOM,
  SHOT_TUNING,
  PASS_TUNING,
  PASS_FEEL_TUNING,
  PASS_CHAIN_TUNING,
  RECEIVE_TUNING,
  ONE_TWO_TUNING,
  TACKLE_TUNING,
  CROSS_TUNING,
  BLOCK_TUNING,
  CONTROL_TUNING,
  FEEL_TUNING,
  PACE_TUNING,
  MOVE_TUNING,
  PRESS_TUNING,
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
  lateCurl,
  segmentSegmentDistance,
  GROUND_FRICTION,
  GROUND_COULOMB,
  BOUNCE_RESTITUTION,
  GRAVITY,
} from './physics.js';
import { InputController } from './controls.js';
import {
  lerpAngle,
  normalizeAngle,
  yawFromDir,
  findBestPassTarget,
  chooseAiKickoff,
  movePlayerToward,
  brakeRun,
  assignTeamAIRoles,
  updateGoalkeeperAI,
  updateOutfieldAI,
  gkSkillNorm,
  resetGoalkeeperState,
  settleGoalkeeperFall,
  stepGoalkeeperCatchFall,
  keeperHoldsInHands,
} from './ai.js';
import { keeperCapsules, clearSaveState } from './gkSaves.js';
import {
  attackDir as teamAttackDir,
  ownGoalX as teamOwnGoalX,
  oppGoalX as teamOppGoalX,
  forwardYaw,
  mirrorSpot,
  setSidesSwapped,
  sidesSnapshot,
} from './sides.js';
import { beginSetPiece, updateSetPiece, setPieceSnapshot, updateLiveSetPiece, clearLiveSetPiece, holdSetPiece, stepFkCroc } from './setPieces.js';
import {
  checkTackleFoul,
  awardFoul,
  stepSentOff,
  tackleContact,
  stepAdvantage,
  advantageBallOut,
  flushPendingCards,
  clearAdvantage,
  advantageSnapshot,
  FOUL_TUNING,
  slideCutFoul,
} from './fouls.js';
import { stepRhythm } from './rhythm.js'; // RYTM MECZU
import { TOUCH, touchWinMult, touchPassiveMult, canNick } from './dribbleTouch.js'; // PIŁKA ODKLEJONA OD NOGI
import { canShield, stepShield, stepHoldUp, shieldPassiveMult, shieldWinMult, shieldBodyMult, shoulderAdvantage } from './shielding.js';
import { holdForSubs, releaseSubs, resetSubs, applyLineup, awaitingSubs } from './halftimeSubs.js';
import { initCaptains, stepCaptains } from './captain.js';
import { stepVarHold } from './varCore.js';
import { beginWindDown, stepWindDown, skipFullTimeCeremony, shortenFullTimeCeremony } from './whistleWindDown.js';
import { beginShootout, stepShootout, shootoutSnapshot, tieWinner } from './shootout.js';
import { resetMomentum, momentumOnEvent, stepMomentum, momentumSnapshot } from './momentum.js';
import { traitOf, TRAIT_TUNING, legendOf, legendSpeed, LEGEND_TUNING } from './traits.js';
import { resetTactics, cycleTactic, stepAiTactics } from './tactics.js';
import { stepAerials, armAerialIntent, resetAerial, aerialSnapshot, AERIAL_TUNING } from './aerials.js';
import { SHOT_STYLE_TUNING } from './constants.js';
import { AIR_DRAG } from './physics.js';
import { createAdaptiveAi, updateAdaptiveAi, adaptiveSnapshot } from './adaptiveAi.js';
import { createKeeperLearn, updateKeeperLearn, learnShot, learnGoal, keeperLearnSnapshot } from './keeperLearn.js';
import { updateUserSkillMove, tickSkillMove, skillMoveSnapshot, isRainbowFlying, startFakeShot, SKILL_MOVE_TUNING } from './skillMoves.js';
import { DUEL, duelOn, duelPoint, stepDuel, markDuelTackle, duelWinP, duelCut } from './duel.js'; // OBRONA JAKO POJEDYNEK
import { FIRST_TOUCH, firstTouch, firstTouchOn, armFirstTouch, stepTouchStick } from './firstTouch.js'; // PRZYJĘCIE KIERUNKOWE
import { tryLetRun, isLettingRun, tickLetRun } from './letItRun.js';
import { markVolleyPress, tickVolleyPress } from './goldenVolley.js';
import { stepSlips } from './slips.js';
import { FROST_SURFACE, stepWinterBall } from './winterPitch.js';
import { ageDivots, clearDivots, tearDivot } from './divots.js'; // KĘPKI MURAWY
import { WEATHER_RULES } from './weatherRules.js';
import { updateSweetSpot, isSweetRelease, sweetSnapshot, SWEET_SPOT_TUNING } from './shotSweetSpot.js';
import { armKlepkaHold, stepKlepkaHold } from './klepkaCall.js';
import {
  KICK_WIND_TUNING,
  windKick,
  setKickVisual,
  stepKickWinds,
  tickKickWind,
  kickWindSnapshot,
  isHandsKick,
  handsReleaseFwd,
  handsReleaseRight,
  handsWindSec,
} from './kickWind.js';
import { preSpQte, postSpQte, stepSpQteSetPiece, spQteTimeScale, cancelSpQte, spQteSnapshot } from './setPieceQte.js';
import { stepKeeperUpPlay, clearKeeperUp, keeperUpSnapshot } from './keeperUp.js';
import {
  initSeats,
  hasSeats,
  partnerIds,
  humanIds,
  allHumanInputs,
  teamInputs,
  seatSetControlled,
  seatTurns,
  consumeSeatActions,
  seatKickoff,
} from './seats.js';
import { AMP, FORMATIONS_AMP, KICKOFF_AMP_SEVENTH, beginAmp, stepAmp, ampOnBlock } from './ampRules.js';
import { beginBlind, stepBlind, blindOnTackle, blindSnapshot, blindKeeperLeaves, blindKeeperTouch, blindRunStep } from './blindFootball.js';
import { beginMayhem, stepMayhem, mayhemOnKickoff, mayhemOnGoal, mayhemOnShot, mayhemAiShot, mayhemKeeperCtx, mayhemSnapshot, mayhemGravityScale, mayhemStick } from './mayhem.js';

// Kickoff partner: the kicking team's MID_L stands beside / behind the taker (KICKOFF_POSITIONS_6V6)
const KICKOFF_PARTNER_SLOT = 3;
// Golden-goal extra time (Twierdza Reymonta: a draw cannot end the match): periods of this many
// seconds of match clock, each one 15 "minutes" on the broadcast clock, repeated until somebody scores
export const GOLDEN_GOAL_PERIOD_SEC = 60;

/**
 * A loose ball heading for the goal on goalX: moving towards that line, crossing it between the posts (with a
 * little margin) and quick enough to get there. Back-pass rule (_resolveGoalkeeperContacts): the keeper may
 * still use his hands on one of these, even off a team-mate.
 */
function ballBoundForGoal(ball, goalX) {
  const vx = ball.vel.x;
  if (Math.abs(vx) < 0.5 || (goalX - ball.pos.x) * vx <= 0) return false;
  const t = (goalX - ball.pos.x) / vx;
  const zAt = ball.pos.z + ball.vel.z * t;
  return Math.abs(zAt) <= PITCH.GOAL_HALF_WIDTH + 0.6 && Math.hypot(vx, ball.vel.z) > 3;
}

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
    inputs = null,
    humanTeams = ['red'],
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

    this.humanTeams = Array.isArray(humanTeams) && humanTeams.length ? humanTeams.slice() : ['red'];
    this.input =
      inputs?.red ||
      new InputController({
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
    this.inputs = {
      red: this.input,
      blue: inputs?.blue || null,
    };
    // MECZ WE DWÓCH (local 2P, setLocalVersus): both teams human on this computer, each on its own pad
    // or phone; the single-player extras (super shots, the rival's, SMOCZYCA, duels...) stay off
    this.localVersus = false;
    this._versusInput = null;
    // MECZ WE CZWORO (2 na 2): a team with two humans has two seats (seats.js); null = one human a team
    this.seats = null;
    this._seatInputs = []; // the extra humans' InputControllers, kept for the next match
    this._seatActs = { red: null, blue: null };
    this._seatDevTags = null; // per team, the devices' tags over their men's names ('T1', 'P2'), 2 na 2 only

    this.divots = []; // KĘPKI MURAWY (divots.js): the tufts torn up by slides
    this.phase = 'idle'; // 'idle' | 'kickoff' | 'playing' | 'set_piece' | 'goal' | 'halftime' | 'fulltime'
    this.phaseTimer = 0;
    this.paused = false;
    this.windDown = null; // half / full-time whistle: play over, motion winds down (whistleWindDown.js)
    this.slipsEnabled = false; // POŚLIZG on a wet / snowy pitch (slips.js): offline only, main.js turns it on
    this._slipGap = 0;
    this.rhythm = false; // RYTM MECZU (rhythm.js): offline only, main.js turns it on
    this._rhythm = null;
    this.firstTouch = false; // PRZYJĘCIE KIERUNKOWE (firstTouch.js): offline only, main.js turns it on
    this.duel = false; // OBRONA JAKO POJEDYNEK (duel.js): offline only, main.js turns it on
    this.touchDribble = false; // PIŁKA ODKLEJONA OD NOGI (dribbleTouch.js): offline only, main.js turns it on

    this.difficultyKey = 'normal';
    this.difficulty = DIFFICULTY.normal;
    this.mateDifficulty = MATE_DIFFICULTY.normal;
    this.halfDurationSec = 120;
    this.half = 1;
    this.sidesSwapped = false;
    this.clockSec = 0;
    this.stoppageSec = 0; // added time played past the end of the current half
    this.kickoffTeam = 'red';

    this.redSquadData = [];
    this.blueSquadData = [];
    this.players = [];
    this.ball = createBallState();

    this.controlledIds = { red: null, blue: null };
    this.passTargetIds = { red: null, blue: null };
    this.switchHintIds = { red: null, blue: null }; // PODPOWIEDŹ ZMIANY (_updateSwitchHints)
    this._charge = {
      red: { charging: false, time: 0, value: 0, finesse: false, sweet: null },
      blue: { charging: false, time: 0, value: 0, finesse: false, sweet: null },
    };
    // the through ball's power bar (hold W / Y, release to play it; PASS_TUNING.THROUGH_*)
    this._throughCharge = {
      red: { charging: false, time: 0, value: 0, lofted: false, sweet: null, kind: 'through' },
      blue: { charging: false, time: 0, value: 0, lofted: false, sweet: null, kind: 'through' },
    }; // (kind 'switch': the same bar charges PRZERZUT, the lob button held)
    this._firstTouchBuffers = { red: null, blue: null };
    // WYJŚCIE BRAMKARZA NA ŻĄDANIE: the W / Y hold of each human (by the man he controls: MECZ WE CZWORO has several)
    this._gkCalls = new Map();
    this._ctlStep = 0;
    this._helpCallStep = { red: -1, blue: -1 }; // PODWOJENIE: the step each side last held the call
    this._receivePt = { x: 0, z: 0, t: 0 }; // receiver assist scratch (_receivePoint)
    this._passKind = { seq: -1, kind: null, toX: null, toZ: null, lofted: false }; // what the pass in flight is (ball.flightSeq), for the receiver assist
    // the move in progress (PASS_CHAIN_TUNING): whose it is, passes so far, the carrier's time on the ball
    this._passChain = { team: null, n: 0, holdSec: 0, over: 0 };
    this.userControlLocks = { red: false, blue: false };

    // Set piece state (quick 0.8s reset for throw_in, corner, goal_kick)
    this.setPiece = null;
    // After a penalty / direct free kick shot: wall jump + block, whistle hold (setPieces.js)
    this.setPieceLive = null;
    // KROKODYL ZA MUREM after the kick (setPieces.js stepFkCroc) + the low free kicks each side tried this match
    this.fkCroc = null;
    this.fkLowTries = { red: 0, blue: 0 };
    // Set-piece QTEs: corner header duel / human-run wall jump, + the short free kick's first-time shot (setPieceQte.js)
    this.spQte = null;
    this.spFollow = null;
    // A post-foul scuffle holds the restart (scuffle.js)
    this.scuffleHold = false;
    // Klockowy VAR reviews a penalty: the restart waits for the decision (varCore.js)
    this.varHold = false;
    // Fouls & cards (fouls.js): bookings this match, players sent off (walk off, then hidden)
    this.cards = [];
    this.sentOff = [];
    // PRZYWILEJ KORZYŚCI (fouls.js): the advantage running, its end flash, cards owed until the next stoppage
    // (advantageEnabled false: TRENING / POWROTY, where a foul has its own meaning)
    this.advantage = null;
    this.advantageEnd = null;
    this.pendingCards = [];
    this.advantageEnabled = true;

    this.score = { red: 0, blue: 0 };
    this.scorers = [];
    this.lastGoal = null;
    this.stats = this._createEmptyStats();

    // Game-feel: hit-stop (brief slow-mo on big moments) + camera shake requests read by the camera
    this.hitStopTimer = 0;
    this.fx = { shakeSeq: 0, shake: 0 };
    // Bramkarz w pole karne (keeperUp.js): { team, id, phase, ... } while a keeper is up the pitch
    this.keeperUp = null;
    // ROZWAŁKA (mayhem.js): the mode's state while a match without rules is on, else null
    this.mayhem = null;
    this.mayhemOn = false;
    this.blind = null; // BLIND FUTBOL (blindFootball.js): the mode's state, else null
    this.amp = null; // AMP FUTBOL (ampRules.js): the mode's state, else null
    this.blindOn = false;

    // Reusable AI action bridge
    this._aiActions = {
      groundPass: (passer, target, opts) => this._playPass('pass', passer, target, opts),
      throughPass: (passer, target, opts) => this._playPass('through', passer, target, opts),
      // (out wide in the attacking third the computer's cross is now and then the driven one: OSTRE WSTRZELENIE)
      lobPass: (passer, target, opts) => {
        const driven =
          target && !opts?.isCorner && !opts?.aimPoint && !opts?.isGKDistribution && !opts?.setPiece && this.phase === 'playing' &&
          this._inDrivenCrossZone(passer) && this._inDrivenBox(passer, target) && Math.random() < CROSS_TUNING.DRIVEN_AI_P;
        this._playPass('lob', passer, target, driven ? { ...opts, driven: true } : opts);
      },
      shoot: (shooter, targetZ, power, opts) => {
        // ROZWAŁKA: the computer's shots are spaced out and aimed at the wall's gaps (mayhem.js)
        const z = this.mayhem ? mayhemAiShot(this, shooter) : targetZ;
        if (z != null) this._executeShot(shooter, z, power, opts);
      },
      tackle: (player, dx, dz, cd, kind) => this._executeTackle(player, dx, dz, cd, kind),
      clearBall: (player, dx, dz, opts) => this._executeClearance(player, dx, dz, opts),
      gkDive: (gk, high) =>
        this._emitEvent({
          type: 'gk_dive',
          team: gk.team,
          playerId: gk.id,
          pos: { ...gk.pos },
          dir: gk.diveDir || 1,
          high: Boolean(high),
          style: gk.gkSaveKind || null, // gkSaves.js: side / top / low / tip / leg / star
        }),
      gkLand: (gk) =>
        this._emitEvent({
          type: 'gk_land',
          team: gk.team,
          playerId: gk.id,
          pos: { ...gk.pos },
          dir: gk.diveDir || 1,
        }),
    };
  }

  pollInput(dt = 0.016) {
    this.input.pollGamepad(dt);
    if (!this.localVersus) return;
    for (const inp of allHumanInputs(this)) if (inp !== this.input) inp.pollGamepad(dt);
    // a player's pad unplugged / phone dropped mid-match: the match waits on the pause menu
    if (this.paused || this.phase === 'idle' || this.phase === 'fulltime') return;
    for (const t of this.humanTeams) {
      if (teamInputs(this, t).every((inp) => inp?.gamepadState?.connected)) continue;
      this.togglePause(true);
      this._emitEvent({ type: 'pad_lost', team: t });
      return;
    }
  }

  /** A fresh controller for one more human (MECZ WE DWÓCH / WE CZWORO): pauses and menus like the first. */
  _makeHumanInput() {
    const cb = this.callbacks;
    return new InputController({
      keyboard: 'off',
      onCameraToggle: () => cb.onCameraToggle?.(),
      onPauseToggle: () => (typeof cb.onPauseToggle === 'function' ? cb.onPauseToggle() : this.togglePause()),
      onUiNav: (nav) => cb.onUiNav?.(nav),
    });
  }

  /**
   * MECZ WE DWÓCH: devices = { red, blue } pad indices (listGamepads(); a phone is 90-93): both teams
   * human, each controller bound to its device, the keyboard only pauses. MECZ WE CZWORO: { red: [a, b],
   * blue: [c, d] }, two humans a team (seats.js). null = one player again.
   */
  setLocalVersus(devices) {
    const list = (v) => (Array.isArray(v) ? v : [v]).filter((i) => Number.isInteger(i));
    const red = devices ? list(devices.red) : [];
    const blue = devices ? list(devices.blue) : [];
    if (red.length && blue.length) {
      this._versusInput ||= this._makeHumanInput();
      const extra = red.length - 1 + (blue.length - 1);
      while (this._seatInputs.length < extra) this._seatInputs.push(this._makeHumanInput());
      let e = 0;
      const redInputs = red.map((idx, k) => {
        const inp = k === 0 ? this.input : this._seatInputs[e++];
        inp.bindDevice(idx, { keyboard: k === 0 ? 'pause' : 'off' });
        return inp;
      });
      const blueInputs = blue.map((idx, k) => {
        const inp = k === 0 ? this._versusInput : this._seatInputs[e++];
        inp.bindDevice(idx, { keyboard: 'off' });
        return inp;
      });
      for (const inp of [...redInputs, ...blueInputs]) if (inp !== this.input) inp.setScreenBasis(this.input.screenBasis);
      this.inputs.red = this.input;
      this.inputs.blue = this._versusInput;
      this.humanTeams = ['red', 'blue'];
      this.localVersus = true;
      initSeats(this, { red: redInputs, blue: blueInputs });
      // the tag over each human's man: the device ('T3' = phone 3, 'P1' = the first pad)
      const pads = [...red, ...blue].filter((i) => i < 90).sort((a, b) => a - b);
      this._seatDevTags = {
        red: red.map((i) => (i >= 90 ? `T${i - 89}` : `P${pads.indexOf(i) + 1}`)),
        blue: blue.map((i) => (i >= 90 ? `T${i - 89}` : `P${pads.indexOf(i) + 1}`)),
      };
      return;
    }
    if (!this.localVersus) return;
    this.localVersus = false;
    this.humanTeams = ['red'];
    for (const inp of [this._versusInput, ...this._seatInputs]) {
      inp?.setInMatch(false);
      inp?.bindDevice(-1, { keyboard: 'off' }); // no device at all until the next match
    }
    initSeats(this, null);
    this._seatDevTags = null;
    this.inputs.red = this.input;
    this.inputs.blue = null;
    this.input.unbindDevice();
  }

  /** team: that player's pad only (MECZ WE DWÓCH); no team = every human's pad. */
  rumble(opts, team = null) {
    if (!this.localVersus) {
      this.input.rumble(opts);
      return;
    }
    for (const t of team ? [team] : this.humanTeams) for (const inp of teamInputs(this, t)) inp.rumble(opts);
  }

  /** Forward the match camera's screen->world XZ basis so input stays screen-relative. */
  setScreenBasis(basis) {
    this.input.setScreenBasis(basis);
    if (this.localVersus) for (const inp of allHumanInputs(this)) if (inp !== this.input) inp.setScreenBasis(basis);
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
      fouls: { red: 0, blue: 0 },
      yellowCards: { red: 0, blue: 0 },
      redCards: { red: 0, blue: 0 },
    };
  }

  /** Ends (src/game/sides.js): +1 if `team` attacks the +X goal now, −1 if the −X goal. Flips at half time. */
  attackDir(team) {
    return teamAttackDir(team);
  }

  /** x of the goal line `team` defends right now. */
  ownGoalX(team) {
    return teamOwnGoalX(team);
  }

  /** x of the goal line `team` attacks right now. */
  oppGoalX(team) {
    return teamOppGoalX(team);
  }

  get sidesSwapped() {
    return Boolean(this._sidesSwapped);
  }
  set sidesSwapped(v) {
    this._sidesSwapped = Boolean(v);
  }

  _emitEvent(evt) {
    // events of the penalty shootout are tagged: stats and the like leave them out
    if (this.shootout && !this.shootout.done && evt && typeof evt === 'object') evt.shootout = true;
    if (typeof this.callbacks.onEvent === 'function') {
      this.callbacks.onEvent(evt);
    }
    momentumOnEvent(this, evt); // doping meter (may emit 'doping' right after this event)
  }

  _emitStateChange() {
    if (typeof this.callbacks.onStateChange === 'function') {
      this.callbacks.onStateChange(this.getState());
    }
  }

  _createTeamPlayers(team, squadData) {
    const formation = this.ampOn ? FORMATIONS_AMP[team] : FORMATIONS_6V6[team];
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
        trait: traitOf(data), // cechy gwiazd: 'snajper' | 'drybler' | 'lider' | null (traits.js)
        legend: legendOf(data), // LEGENDA (Reyman 1932): faster, harder shots, a tank that hardly empties
        pos: { ...mirrorSpot(anchor), y: 0 },
        vel: { x: 0, y: 0, z: 0 },
        yaw: forwardYaw(team),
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
        pressRecover: 0, // AI backs off after a failed lunge (PRESS_TUNING.FAIL_RECOVER_SEC)
        foulCalm: 0, // AI: his side fouled a moment ago, no risky lunges (PRESS_TUNING.FOUL_CALM_SEC)
        pressEngage: 0,
        interceptMissTimer: 0,
        pressGuardTimer: 0, // carrier protected from AI challenges only (PRESS_TUNING.WINNER_GUARD_SEC / RECEIVE_GUARD_SEC)
        superCounterBoost: 0, // brief sprint speed boost after a SUPER ODBIÓR!
        gkThreatKey: null,
        gkReadErr: 0,
        gkDownTimer: 0,
        gkDiveElapsed: 0,
        gkDiveTheta: 0,
        gkDiveLift: 0,
        gkDiveKind: null,
        gkPose: null,
        gkSmotherRolled: false,
        // save repertoire (gkSaves.js) + the last contact, for the renderer: technique, height, stretch,
        // contact count / result / spectacular
        gkSaveKind: null,
        gkSaveY: 0,
        gkSaveReach: 0,
        gkSaveSeq: 0,
        gkSaveRes: null,
        gkSaveSpec: false,
        stamina: 1.0,
        sprintExhausted: false,
        hasBall: false,
        isControlled: false,
        isPassTarget: false,
      };
    });
  }

  startMatch({ redSquad, blueSquad, difficulty = 'normal', halfDurationSec = 120, goldenGoal = false, shootout = false, halftimeSubs = false, captains = null, mayhem = false, retro = null, blind = false, amp = false, firstLeg = null } = {}) {
    this.retro = retro;
    this.ampOn = Boolean(amp) && !mayhem && !blind; // AMP FUTBOL (ampRules.js): seven a side
    this.amp = null;
    this._lastAiKickoff = { red: null, blue: null };
    this.redSquadData = Array.isArray(redSquad) ? redSquad.slice(0, this.ampOn ? 7 : 6) : [];
    this.blueSquadData = Array.isArray(blueSquad) ? blueSquad.slice(0, this.ampOn ? 7 : 6) : [];
    // difficulty: a preset key ('easy' | 'normal' | 'hard') or a full tuning object (Twierdza Reymonta
    // blends the presets per opponent; its id names the nearest preset for the per-level lookups)
    if (difficulty && typeof difficulty === 'object') {
      this.customDifficulty = difficulty;
      this.difficultyKey = DIFFICULTY[difficulty.id] ? difficulty.id : 'normal';
      this.difficulty = difficulty;
    } else {
      this.customDifficulty = null;
      this.difficultyKey = DIFFICULTY[difficulty] ? difficulty : 'normal';
      this.difficulty = DIFFICULTY[this.difficultyKey];
    }
    // the human side's AI mates: the level as it was (constants.js MATE_DIFFICULTY), so a stronger computer
    // means a stronger rival only; a tuning object brings its own (Twierdza: .mates) or plays for both
    // sides (PvP, MECZ WE DWÓCH)
    this.mateDifficulty = this.customDifficulty ? this.customDifficulty.mates || this.customDifficulty : MATE_DIFFICULTY[this.difficultyKey];
    // golden goal: a level score at full time goes to extra time (GOLDEN_GOAL_PERIOD_SEC periods), the
    // first goal in it ends the match
    this.goldenGoal = Boolean(goldenGoal);
    // penalty shootout (shootout.js): level at full time (with golden goal: after one extra-time period)
    this.shootoutEnabled = Boolean(shootout);
    this.shootout = null;
    this._pendingShootout = false;
    // OSTATNIA SZANSA (lateStart.js): the shootout's own order, the tie's first leg (the winner over both legs)
    this.shootoutPlan = null;
    this.firstLegOpt = firstLeg && typeof firstLeg === 'object' ? { red: firstLeg.red || 0, blue: firstLeg.blue || 0 } : null;
    this.firstLeg = this.firstLegOpt ? { ...this.firstLegOpt } : null; // (a second leg: both legs decide)
    // ZMIANY W PRZERWIE (halftimeSubs.js): the 2nd half waits for the line-up board
    this.halftimeSubs = Boolean(halftimeSubs);
    resetSubs(this);
    resetMomentum(this); // doping meters (momentum.js)
    resetTactics(this); // in-match plans (tactics.js)
    // Adaptive AI (adaptiveAi.js): this.difficulty becomes the base pick blended with blue's intensity
    this.baseDifficulty = this.difficulty;
    this.adaptive = createAdaptiveAi();
    this.keeperLearn = createKeeperLearn(); // BRAMKARZ SIĘ UCZY (keeperLearn.js): a fresh memory every match
    this.halfDurationSec = Math.max(30, Number(halfDurationSec) || 120);

    this.half = 1;
    this.sidesSwapped = false;
    setSidesSwapped(false); // every new match / rematch starts with red attacking +X
    this.clockSec = 0;
    this.stoppageSec = 0;
    this.lastSequenceEndSec = null; // sequenceGap.js: play clock when the last slow-motion sequence ran
    this.score = { red: 0, blue: 0 };
    this.scorers = [];
    this.lastGoal = null;
    this.stats = this._createEmptyStats();
    this.paused = false;
    this.windDown = null;
    this.setPiece = null;
    clearLiveSetPiece(this); // (and any krokodyl up)
    this.setPieceLive = null;
    this.fkLowTries = { red: 0, blue: 0 }; // PŁASKI STRZAŁ POD MUREM: the AI walls forget it with a new match
    cancelSpQte(this);
    this.cards = [];
    this.sentOff = [];
    clearAdvantage(this);
    this._resetShotCharge('red');
    this._resetShotCharge('blue');
    this._firstTouchBuffers.red = null;
    this._firstTouchBuffers.blue = null;

    this.players = [
      ...this._createTeamPlayers('red', this.redSquadData),
      ...this._createTeamPlayers('blue', this.blueSquadData),
    ];
    // ROZWAŁKA (mayhem.js): 4 na 4 without keepers, the glass, the bricked-up goals, crates, SMOCZYCA
    this.mayhemOn = Boolean(mayhem);
    this.mayhem = null;
    this.ball.bouncy = 0; // (KAUCZUK: the ball outlives the match it was bouncy in)
    if (this.mayhemOn) beginMayhem(this);
    // BLIND FUTBOL (blindFootball.js): five a side, boards along the touchlines, VOY!, the guides
    this.blindOn = Boolean(blind) && !this.mayhemOn;
    this.blind = null;
    if (this.blindOn) beginBlind(this);
    if (this.ampOn) beginAmp(this);
    // OPASKA KAPITANA (captain.js): the chosen slots { red, blue } (none: Uryga / the best-rated outfielder)
    this.captainChoice = captains && typeof captains === 'object' ? { red: captains.red ?? null, blue: captains.blue ?? null } : null;
    initCaptains(this, this.captainChoice);

    for (const inp of allHumanInputs(this)) {
      inp?.setInMatch?.(true);
      inp?.setPaused?.(false);
      inp?.reset?.();
    }

    this._setupKickoff('red');
    this._emitStateChange();
  }

  rematch() {
    if (this.redSquadData.length === 0 || this.blueSquadData.length === 0) return;
    this.startMatch({
      redSquad: this.redSquadData,
      blueSquad: this.blueSquadData,
      difficulty: this.customDifficulty || this.difficultyKey,
      halfDurationSec: this.halfDurationSec,
      goldenGoal: this.goldenGoal,
      shootout: this.shootoutEnabled,
      halftimeSubs: this.halftimeSubs,
      captains: this.captainChoice,
      mayhem: this.mayhemOn,
      retro: this.retro,
      blind: this.blindOn,
      amp: this.ampOn,
      firstLeg: this.firstLegOpt,
    });
  }

  /** ZMIANY W PRZERWIE: put a new six (slot order) on the pitch; returns the changed slot indexes. */
  applyLineup(team, lineup) {
    return applyLineup(this, team, lineup);
  }

  /** ZMIANY W PRZERWIE: the board is closed, kick the 2nd half off. */
  finishHalftimeBoard() {
    releaseSubs(this);
  }

  returnToDraft() {
    this.sidesSwapped = false;
    setSidesSwapped(false);
    this.phase = 'idle';
    this.paused = false;
    this.windDown = null;
    this.setPiece = null;
    this._resetShotCharge('red');
    this._resetShotCharge('blue');
    for (const inp of allHumanInputs(this)) {
      inp?.setInMatch?.(false);
      inp?.setPaused?.(false);
    }
    this.setLocalVersus(null); // MECZ WE DWÓCH ends with the match: the menus are one player's again
    this.blind = null; // (BLIND FUTBOL ends with the match)
    this.blindOn = false;
    this.amp = null;
    this.ampOn = false;
    this._emitStateChange();
  }

  /** Full time: cut the handshake ceremony short and go straight to the summary. */
  skipFullTimeCeremony() {
    return skipFullTimeCeremony(this);
  }

  /** Full time: the ceremony ends `sec` after the whistle at the latest (whistleWindDown.js). */
  shortenFullTimeCeremony(sec) {
    return shortenFullTimeCeremony(this, sec);
  }

  /**
   * KAMERA KIBICA (scene/fanCam.js, offline only): the half-time pause lasts at least `sec` more, so the
   * players walk off and the board shot runs before the 2nd half (or the line-up board).
   */
  holdHalftime(sec) {
    if (this.phase !== 'halftime') return false;
    this.phaseTimer = Math.max(this.phaseTimer, sec);
    return true;
  }

  /** ...and the shot is over (or skipped): the pause ends within `sec`. */
  releaseHalftime(sec = 0) {
    if (this.phase !== 'halftime') return false;
    this.phaseTimer = Math.min(this.phaseTimer, Math.max(0.0001, sec));
    return true;
  }

  togglePause(forcePaused) {
    if (this.phase === 'idle' || this.phase === 'fulltime') return this.paused;
    if (awaitingSubs(this)) return this.paused; // the line-up board is open: no pause menu over it
    const next = typeof forcePaused === 'boolean' ? forcePaused : !this.paused;
    if (next === this.paused) return this.paused;
    this.paused = next;
    this.input.setPaused(this.paused);
    if (this.localVersus) for (const inp of allHumanInputs(this)) if (inp !== this.input) inp.setPaused(this.paused);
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

  get controlledId() {
    return this.controlledIds.red;
  }
  set controlledId(v) {
    this.controlledIds.red = v;
  }
  get passTargetId() {
    return this.passTargetIds.red;
  }
  set passTargetId(v) {
    this.passTargetIds.red = v;
  }
  get shotCharge() {
    return this._charge.red.value;
  }
  set shotCharge(v) {
    this._charge.red.value = v;
  }
  get chargingShot() {
    return this._charge.red.charging;
  }
  set chargingShot(v) {
    this._charge.red.charging = Boolean(v);
  }
  get userControlLock() {
    return this.userControlLocks.red;
  }
  set userControlLock(v) {
    const b = Boolean(v);
    this.userControlLocks.red = b;
    this.userControlLocks.blue = b;
  }

  /** MECZ WE CZWORO: the device tag of the human controlling p ('T1', 'P2'), or null. */
  _seatTagOf(p) {
    const list = this.seats?.[p.team];
    if (!list || list.length < 2) return null;
    for (let k = 0; k < list.length; k++) {
      const id = k === this._seatAt[p.team] ? this.controlledIds[p.team] : list[k].st.controlledId;
      if (id === p.id) return this._seatDevTags?.[p.team]?.[k] || `${k + 1}`;
    }
    return null;
  }

  isHumanTeam(team) {
    return this.humanTeams.includes(team);
  }

  getInput(team = 'red') {
    return this.inputs[team] || this.input;
  }

  getControlledId(team = 'red') {
    return this.controlledIds[team] ?? null;
  }

  isControlledId(id) {
    if (!id) return false;
    if (id === this.controlledIds.red || id === this.controlledIds.blue) return true;
    // MECZ WE CZWORO: the partners' men too (seats.js)
    return Boolean(this.seats) && (partnerIds(this, 'red').includes(id) || partnerIds(this, 'blue').includes(id));
  }

  /**
   * The team's outfielders, best switch target first: the man who can get to the ball soonest, not the
   * one who is nearest to it right now (CONTROL_TUNING.SWITCH_*). The ball is followed along the carrier's
   * run / its own roll, so a pass in flight picks a man near where it is going and a ball rolling at a man
   * picks him; while the other side has it, a man it has already gone past (upfield of it, chasing) ranks
   * behind one who is still goal-side; a stumbling player loses the time he cannot move.
   */
  _switchOrder(team) {
    return this._switchRanked(team).map((e) => e.p);
  }

  /** _switchOrder with each man's score ({ p, s }, s in seconds, best first). */
  _switchRanked(team) {
    const C = CONTROL_TUNING;
    const ball = this.ball;
    const owner = ball.ownerId ? this.players.find((p) => p.id === ball.ownerId) : null;
    const vx = owner ? owner.vel.x : ball.vel.x;
    const vz = owner ? owner.vel.z : ball.vel.z;
    const theirs = owner ? owner.team !== team : Boolean(ball.lastTouchTeam) && ball.lastTouchTeam !== team;
    const dir = this.attackDir(team);
    // seconds until he could meet the ball (straight run at SWITCH_RUN_SPEED), sampled along its path
    const score = (p) => {
      let t = 0;
      let bx = ball.pos.x;
      let bz = ball.pos.z;
      for (; ; t += C.SWITCH_STEP_SEC) {
        bx = clamp(ball.pos.x + vx * t, -PITCH.HALF_LENGTH, PITCH.HALF_LENGTH);
        bz = clamp(ball.pos.z + vz * t, -PITCH.HALF_WIDTH, PITCH.HALF_WIDTH);
        const gap = Math.hypot(p.pos.x - bx, p.pos.z - bz) - C.SWITCH_REACH - C.SWITCH_RUN_SPEED * t;
        if (gap <= 0) break;
        if (t >= C.SWITCH_HORIZON_SEC) {
          t += gap / C.SWITCH_RUN_SPEED; // not within the horizon: the ground still to make up
          break;
        }
      }
      const upfield = theirs ? Math.max(0, (p.pos.x - bx) * dir) : 0;
      return t + (C.SWITCH_UPFIELD_K * upfield) / C.SWITCH_RUN_SPEED + Math.max(0, p.stunTimer || 0);
    };
    const partners = partnerIds(this, team); // MECZ WE CZWORO: the partner's man is not up for grabs
    return this.players
      .filter((p) => p.team === team && !p.isGK && !partners.includes(p.id))
      .map((p) => ({ p, s: score(p) }))
      .sort((a, b) => a.s - b.s);
  }

  /**
   * PODPOWIEDŹ ZMIANY: while a human side is without the ball, the man the switch would hand it to (the best
   * placed outfielder other than the one controlled), sticky within CONTROL_TUNING.SWITCH_HINT_KEEP_SEC.
   * The faint ring under him (playerMesh.js) shows it, and switchPlayer takes him.
   */
  _updateSwitchHints(dt) {
    const C = CONTROL_TUNING;
    if (!this._hintAge) this._hintAge = { red: 0, blue: 0 };
    const ball = this.ball;
    const owner = ball.ownerId ? this.players.find((p) => p.id === ball.ownerId) : null;
    for (const team of ['red', 'blue']) {
      let id = null;
      // ours: carried by us, or our pass / shot on its way (control has already gone to the receiver)
      const ours = owner
        ? owner.team === team
        : ball.lastTouchTeam === team && (ball.passTargetId != null || Boolean(ball.shotInFlight));
      if (this.phase === 'playing' && this.isHumanTeam(team) && !ours && !this.userControlLocks[team]) {
        const ctrl = this.controlledIds[team];
        const ranked = this._switchRanked(team).filter((e) => e.p.id !== ctrl);
        if (ranked.length) {
          id = ranked[0].p.id;
          const prev = this.switchHintIds[team];
          const kept = prev && prev !== id ? ranked.find((e) => e.p.id === prev) : null;
          if (kept) {
            // a moment on him first (the score moves in SWITCH_STEP_SEC jumps as the ball turns), then he
            // keeps it while he is no more than SWITCH_HINT_KEEP_SEC worse
            const young = this._hintAge[team] < C.SWITCH_HINT_MIN_SEC;
            const gap = kept.s - ranked[0].s;
            if (gap <= C.SWITCH_HINT_KEEP_SEC || (young && gap <= C.SWITCH_HINT_YOUNG_SEC)) id = prev;
          }
        }
      }
      this._hintAge[team] = id && id === this.switchHintIds[team] ? this._hintAge[team] + dt : 0;
      this.switchHintIds[team] = id;
    }
  }

  switchPlayer(team = 'red') {
    if (this.phase !== 'playing' && this.phase !== 'kickoff') return null;
    const outfield = this._switchOrder(team);
    if (outfield.length === 0) return null;

    // Pick the best placed; if already controlling him, cycle to the 2nd so Q always feels responsive
    let chosen = outfield[0];
    if (chosen.id === this.controlledIds[team] && outfield.length > 1) {
      chosen = outfield[1];
    }
    // PODPOWIEDŹ ZMIANY: the man under the faint ring is the one the press goes to
    const hint = this.phase === 'playing' ? this.switchHintIds[team] : null;
    if (hint && hint !== this.controlledIds[team]) chosen = outfield.find((p) => p.id === hint) || chosen;
    this.switchHintIds[team] = null;

    this._setControlled(chosen.id, team);
    this._resetShotCharge(team);
    return chosen.id;
  }

  /** Control the team's outfielder best placed to get the ball (_switchOrder); stays on the current one if he already is. */
  _switchToNearest(team = 'red') {
    if (this.phase !== 'playing' && this.phase !== 'kickoff') return null;
    const best = this._switchOrder(team)[0] || null;
    if (best && best.id !== this.controlledIds[team]) {
      this._setControlled(best.id, team);
      this._resetShotCharge(team);
    }
    return best?.id ?? null;
  }

  /** Hold-pass contain / jockey toward the opponent ball carrier (see _handleUserControls). */
  _containStep(active, carrier, move, sprinting, dt) {
    const dir =
      typeof this.attackDir === 'function' ? this.attackDir(active.team) : active.team === 'red' ? 1 : -1;
    const ownGoalX = -dir * PITCH.HALF_LENGTH;
    // goal-side contain point ~1.5 m in front of the carrier (1.0 m when pressing with sprint)
    let gx = ownGoalX - carrier.pos.x;
    let gz = -carrier.pos.z;
    const gl = Math.hypot(gx, gz) || 1;
    gx /= gl;
    gz /= gl;
    const standOff = sprinting ? 1.0 : 1.5;
    let tx = carrier.pos.x + gx * standOff + carrier.vel.x * 0.25;
    let tz = carrier.pos.z + gz * standOff + carrier.vel.z * 0.25;
    if (move.active) {
      // stick nudges the contain point sideways / back (side-step, drop off)
      tx += move.x * 2.2;
      tz += move.z * 2.2;
    }
    const duel = duelOn(this);
    if (duel) ({ x: tx, z: tz } = duelPoint(carrier, gx, gz, move, sprinting)); // OBRONA JAKO POJEDYNEK: he stands off him
    const dist = Math.hypot(tx - active.pos.x, tz - active.pos.z);
    if (dist > 0.25) {
      movePlayerToward(active, tx, tz, dt, {
        sprint: sprinting,
        speedMult: sprinting ? 1.0 : duel ? (dist > DUEL.FAR ? DUEL.SPEED_FAR : DUEL.SPEED) : dist > 4 ? 0.95 : 0.72,
        arrivalRadius: 0.35,
        isControlled: true,
      });
    } else {
      const brake = Math.exp(-12 * dt);
      active.vel.x *= brake;
      active.vel.z *= brake;
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      active.speed = Math.hypot(active.vel.x, active.vel.z);
    }
    // always square up to the ball carrier (overrides the run-direction facing)
    active.yaw = lerpAngle(
      active.yaw,
      yawFromDir(carrier.pos.x - active.pos.x, carrier.pos.z - active.pos.z, active.yaw),
      1 - Math.exp(-14 * dt)
    );
    if (active.kickTimer <= 0) active.animState = active.speed < 0.5 ? 'idle' : 'run';
  }

  _setControlled(playerId, team = null) {
    const target = this.players.find((p) => p.id === playerId && (team ? p.team === team : this.isHumanTeam(p.team)));
    if (!target) return;
    // MECZ WE CZWORO: the partner's man stays his; the ball (and the active seat) goes over to him instead
    if (seatSetControlled(this, target.team, target.id)) {
      for (const p of this.players) p.isControlled = this.isControlledId(p.id);
      return;
    }
    // control moved to another player: whatever the stick holds right now was meant for the previous one
    // (_handleUserControls reads it as a stale direction, CONTROL_TUNING.STALE_STICK_COS)
    if (this.controlledIds[target.team] !== target.id) this._controlTrack(target.team).fresh = true;
    this.controlledIds[target.team] = target.id;
    for (const p of this.players) {
      p.isControlled = this.isControlledId(p.id);
    }
  }

  /** Per-team input bookkeeping for the human's player: { fresh, stale: {x, z} | null, tackle }. */
  _controlTrack(team) {
    if (!this._ctrlTrack) {
      this._ctrlTrack = { red: { fresh: false, stale: null, tackle: null }, blue: { fresh: false, stale: null, tackle: null } };
    }
    return this._ctrlTrack[team] || this._ctrlTrack.red;
  }

  _resetShotCharge(team = 'red') {
    const c = this._charge[team];
    if (!c) return;
    c.charging = false;
    c.time = 0;
    c.value = 0;
    c.finesse = false;
    c.firstTime = false;
    c.sweet = null; // IDEALNY MOMENT STRZAŁU window (shotSweetSpot.js)
    // (any other action, or the ball gone, also drops a through ball being powered up)
    const tc = this._throughCharge?.[team];
    if (tc) {
      tc.charging = false;
      tc.time = 0;
      tc.value = 0;
      tc.lofted = false;
      tc.sweet = null;
    }
  }

  /**
   * The assisted through-ball lead: the furthest spot along the runner's run (or straight at goal) that he
   * reaches no later than the ball. { lead, leadMin, leadMax, ux, uz } (ux, uz: his run's direction).
   */
  _throughLead(passer, target, lofted) {
    const T = PASS_TUNING;
    const attackDir = teamAttackDir(passer.team);
    const runFwd = target.vel.x * attackDir > 1.5;
    const rvx = runFwd ? target.vel.x : attackDir;
    const rvz = runFwd ? target.vel.z : 0;
    const rl = Math.hypot(rvx, rvz) || 1;
    const ux = rvx / rl;
    const uz = rvz / rl;
    const paceNorm = clamp(((target.stats?.pac ?? 75) - 60) / 35, 0, 1);
    const tired = target.sprintExhausted || target.stamina < 0.1;
    const top = tired
      ? PACE_TUNING.JOG_BASE + paceNorm * PACE_TUNING.JOG_PACE
      : PACE_TUNING.SPRINT_BASE + paceNorm * PACE_TUNING.SPRINT_PACE;
    const run = top * legendSpeed(target) * (target.paceMult || 1) * T.THROUGH_RUN_K;
    const going = clamp((ux * target.vel.x + uz * target.vel.z) / top, 0, 1); // already running along it
    // ...plus the time his sprint takes to build up from a jog (MOVE_TUNING.SPRINT_RATE), unless he is already going
    const jog = PACE_TUNING.JOG_BASE + paceNorm * PACE_TUNING.JOG_PACE;
    const build = tired ? 0 : (top - jog) / (MOVE_TUNING.SPRINT_RATE * top);
    const react = (T.THROUGH_REACT_SEC + build) * (1 - going);
    const minX = -PITCH.HALF_LENGTH + 2.5;
    const maxX = PITCH.HALF_LENGTH - 2.5;
    const minZ = -PITCH.HALF_WIDTH + 1.8;
    const maxZ = PITCH.HALF_WIDTH - 1.8;
    const leadMin = lofted ? T.LOFT_LEAD_MIN : T.THROUGH_LEAD_MIN;
    const leadMax = lofted ? T.LOFT_LEAD_MAX : T.THROUGH_LEAD_MAX;
    let lead = leadMin;
    for (let L = leadMin; L <= leadMax + 1e-6; L += 0.5) {
      const px = clamp(target.pos.x + ux * L, minX, maxX);
      const pz = clamp(target.pos.z + uz * L, minZ, maxZ);
      const d = Math.hypot(px - passer.pos.x, pz - passer.pos.z);
      const ballT = lofted
        ? this._loftFlightTime(d) + T.LOFT_SLACK_SEC
        : this._rollTime(this._passLaunchSpeed(d, T.THROUGH_ARRIVE_SPEED, T.THROUGH_MAX_SPEED), d) + T.THROUGH_SLACK_SEC;
      const runT = react + Math.hypot(px - target.pos.x, pz - target.pos.z) / run;
      if (runT <= ballT) lead = L;
    }
    return { lead, leadMin, leadMax, ux, uz };
  }

  /** The through ball's power -> its lead (0 = the shortest, 1 = THROUGH_OVER_LEAD past the longest). */
  _throughPowerLead(leadMin, leadMax, power) {
    return leadMin + clamp(power, 0, 1) * (leadMax + PASS_TUNING.THROUGH_OVER_LEAD - leadMin);
  }

  /** The green window on the pass power bar: the assisted lead for this runner. */
  _throughSweet(passer, target, lofted) {
    const { lead, leadMin, leadMax } = this._throughLead(passer, target, lofted);
    const p = (lead - leadMin) / (leadMax + PASS_TUNING.THROUGH_OVER_LEAD - leadMin);
    const h = PASS_TUNING.THROUGH_SWEET_HALF;
    const r = (v) => Math.round(clamp(v, 0, 1) * 1000) / 1000;
    return { lo: r(p - h), hi: r(p + h) };
  }

  /** Chip aim across the goal mouth: stick side (a little inside the post), else the middle third. */
  _userChipTargetZ(active, move) {
    if (move?.active && Math.abs(move.z) > 0.3) return Math.sign(move.z) * 1.9;
    return clamp(active.pos.z * 0.25, -1.2, 1.2);
  }

  _setupKickoff(team, kickoffKind = 'kickoff') {
    // KĘPKI MURAWY (divots.js): a new match, and at half time the groundsmen tread the tufts back in
    if (kickoffKind === 'kickoff' || kickoffKind === 'second_half') clearDivots(this);
    this.kickoffTeam = team;
    // Cover the first few passes, then go back to normal attacking decisions.
    this._aiOpeningLeft = this.isHumanTeam(team) ? 0 : 4;
    this.phase = 'kickoff';
    this.phaseTimer = MATCH_TIMINGS.KICKOFF_HOLD_SEC;
    this._kickoffElapsed = 0;
    // AI kickoff: a short beat, then the pass
    this._kickoffAiDelay =
      MATCH_TIMINGS.KICKOFF_AI_PASS_MIN + Math.random() * (MATCH_TIMINGS.KICKOFF_AI_PASS_MAX - MATCH_TIMINGS.KICKOFF_AI_PASS_MIN);
    this.setPiece = null;
    this.scuffleHold = false;
    this.varHold = false;
    this.advantage = null; // (PRZYWILEJ KORZYŚCI: settled at the goal / the half's end already)
    this.advantageEnd = null;
    clearLiveSetPiece(this);
    cancelSpQte(this);
    clearKeeperUp(this); // a keeper who went up is back in his goal for the kickoff
    this._resetShotCharge();

    const layout = team === 'red' ? KICKOFF_POSITIONS_6V6.redKickoff : KICKOFF_POSITIONS_6V6.blueKickoff;
    for (const p of this.players) {
      // (2nd half: ends changed; AMP FUTBOL's seventh man has a place of his own)
      const spot = mirrorSpot(layout[p.team][p.slotIndex] || KICKOFF_AMP_SEVENTH[team === 'red' ? 'redKickoff' : 'blueKickoff'][p.team]);
      p.pos.x = spot.x;
      p.pos.y = 0;
      p.pos.z = spot.z;
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.yaw = forwardYaw(p.team);
      p.animState = 'idle';
      p.kickTimer = 0;
      resetAerial(p); // główki (aerials.js)
      p.tackleTimer = 0;
      p.tackleCooldown = 0;
      p.stunTimer = 0;
      p.slipT = 0;
      p.gkTaunt = null;
      p.stealImmuneTimer = 0;
      p.feintedTimer = 0;
      p.fakedTimer = 0; // ZAMACH-ZMYŁKA: a keeper rooted by a fake shot (skillMoves.js)
      p.letRunCd = 0; // PUŚĆ! (letItRun.js)
      p.volleyPressAge = null; // ZŁOTY WOLEJ (goldenVolley.js)
      p.pressRecover = 0;
      p.pressEngage = 0;
      p.interceptMissTimer = 0;
      p.pressGuardTimer = 0;
      p.superCounterBoost = 0;
      p.diveTimer = 0;
      p.diveDir = 0;
      p.gkHoldTimer = 0;
      p.gkSaveCooldown = 0;
      p.gkReactTimer = 0;
      p.trackingShot = false;
      resetGoalkeeperState(p);
      p.hasBall = false;
      p.isPassTarget = false;
      p.oneTwo = null;
      p.passTurn = null;
      p.stamina = Math.max(p.stamina, 0.85);
      p.sprintExhausted = false;
      p.ftAct = null;
      p.ftT = 0;
    }

    resetBallAt(this.ball, 0, 0, BALL_RADIUS);

    // Control striker on kickoff for each human-controlled team
    for (const hTeam of this.humanTeams) {
      const fwd =
        this.players.find((p) => p.team === hTeam && p.slot === 'FWD') ||
        this.players.find((p) => p.team === hTeam && !p.isGK); // a man short (red card)
      if (hasSeats(this, hTeam)) {
        // MECZ WE CZWORO: the first human on the striker, the second on the midfielder nearest him
        seatKickoff(this, hTeam, (k, taken) => {
          if (k === 0) return fwd?.id || null;
          const mids = this.players.filter((p) => p.team === hTeam && !p.isGK && p.id !== fwd?.id && !taken.has(p.id));
          const d = (p) => (fwd ? Math.hypot(p.pos.x - fwd.pos.x, p.pos.z - fwd.pos.z) : 0) + (String(p.slot).startsWith('MID') ? 0 : 50);
          return mids.sort((a, b) => d(a) - d(b))[0]?.id || null;
        });
        continue;
      }
      this._setControlled(fwd ? fwd.id : `${hTeam}_5`, hTeam);
    }

    if (this.mayhem) mayhemOnKickoff(this); // ROZWAŁKA: the beaten wall is whole again
    this._emitEvent({ type: kickoffKind, half: this.half, team });
  }

  /**
   * Ball out: throw-in / corner / goal kick. No hard cut any more (src/game/setPieces.js): the dead ball
   * rolls on briefly and is tossed to the restart spot while everybody runs to set-piece positions; the
   * taker then plays it (human aims + pass keys, AI after a short beat).
   */
  _setupSetPiece(oob) {
    setSidesSwapped(this.sidesSwapped); // (called from outside update() too: online another match may have run last)
    // a stoppage: an advantage still on is over, a card it left owing is shown now (fouls.js)
    if (this.advantage || this.pendingCards?.length) flushPendingCards(this);
    this.advantageEnd = null; // (the whistle: no "play on" flash over the set piece)
    this.phase = 'set_piece';
    this._aiOpeningLeft = 0;
    this.phaseTimer = 0;
    this._resetShotCharge('red');
    this._resetShotCharge('blue');
    this.hitStopTimer = 0;
    this.passTargetIds.red = null;
    this.passTargetIds.blue = null;
    cancelSpQte(this); // a header duel / wall jump left over (players handed back)
    for (const p of this.players) {
      resetAerial(p); // nobody left hanging in a header jump
      p.passTurn = null;
    }
    this.setPiece = beginSetPiece(this, oob);

    // (a foul's 'free_kick' may become 'free_kick_quick' far from goal: report the real restart)
    this._emitEvent({
      type: this.setPiece.type,
      setPieceType: this.setPiece.type,
      foul: Boolean(oob.foul),
      team: oob.team,
      pos: { x: this.setPiece.pos.x, y: BALL_RADIUS, z: this.setPiece.pos.z },
    });
  }

  _giveBallTo(player, { isGKCatch = false } = {}) {
    if (!player) return;
    if (this.blind) blindKeeperTouch(this, player, this.ball.pos);
    for (const p of this.players) {
      p.hasBall = p.id === player.id;
      p.passTurn = null;
    }
    this.ball.ownerId = player.id;
    this.ball.shotInFlight = false;
    this.ball.shotTeam = null;
    if (this.ball.lastShotTeam && this.ball.lastShotTeam !== player.team) {
      this.ball.lastShotTeam = null;
      this.ball.lastShotPlayer = null;
    }
    // a team-mate's pass reaching him (STRZAŁ Z PIERWSZEJ PIŁKI: a quick tap right after it is a first-time strike)
    const fromPass = this.ball.passTargetId === player.id && this.ball.lastTouchTeam === player.team && !isGKCatch;
    this.ball.passTargetId = null;
    this.ball.reservedFor = null;
    this.ball.reservedTimer = 0;
    this.ball.reservedAlt = null;
    const prevToucherId = this.ball.lastTouchPlayerId;
    // Klepka: the runner gets the ball back from the man he gave it to; the other side winning it ends all runs
    for (const p of this.players) if (p.oneTwo && p.team !== player.team) p.oneTwo = null;
    if (player.oneTwo) {
      if (!isGKCatch && player.oneTwo.receiverId === prevToucherId) {
        this._emitEvent({ type: 'one_two', team: player.team, playerId: player.id, passerId: prevToucherId, pos: { ...player.pos } });
      }
      player.oneTwo = null;
    }
    setBallTouch(this.ball, player);
    // pass chain (PASS_CHAIN_TUNING): the other side on the ball = a new move; his time on it starts now
    if (this._passChain.team !== player.team) {
      this._passChain.team = player.team;
      this._passChain.n = 0;
    }
    this._passChain.holdSec = 0;
    this._passChain.fromPass = fromPass;

    if (player.isGK) {
      // Caught in the air (a dive / smother): the flight goes on with the ball in his gloves and he lands on it
      // (ai.js stepGoalkeeperCatchFall: AI and user keeper alike, he cannot play it until he is up).
      // Anything else clears the dive / smother / ground-recovery state so a user-controlled GK
      // never walks around holding the ball stuck in a horizontal dive pose.
      const fall =
        isGKCatch && !player.scripted && player.diveTimer > 0 && (player.gkDiveKind === 'dive' || player.gkDiveKind === 'smother');
      if (!fall) {
        player.diveTimer = 0;
        player.diveDir = 0;
        player.gkDownTimer = 0;
        player.gkDiveKind = null;
        player.gkDiveLift = 0;
        player.gkDiveAngle = 0;
        player.gkDiveElapsed = 0;
        clearSaveState(player);
        if (player.animState === 'dive') player.animState = 'idle';
      }
      if (isGKCatch) {
        player.gkHoldTimer = MATCH_TIMINGS.GK_HOLD_SEC;
        // (AI challenges only: he gets a moment to put it down before the press arrives)
        player.pressGuardTimer = Math.max(player.pressGuardTimer || 0, MATCH_TIMINGS.GK_HOLD_SEC + PRESS_TUNING.GK_RELEASE_GUARD_SEC);
        if (!fall) player.gkPose = 'hold';
      } else {
        // Received a pass or loose ball with feet: play out normally like a sweeper-keeper!
        player.gkHoldTimer = 0;
        player.gkPose = null;
      }
    }

    // Auto-switch control to whichever human-team player (including GK!) receives/catches the ball
    if (this.isHumanTeam(player.team)) {
      this._setControlled(player.id, player.team);
    }
  }

  // Launch speed so a rolling pass still arrives with `arrive` (+ a bit per unit) after `dist` units of grass
  _passLaunchSpeed(dist, arrive, maxSpeed) {
    const w = WEATHER_RULES.passSpeed; // weather: crisper passes on a wet / snowy pitch
    return clamp(this._passSpeedNeeded(dist, arrive), PASS_TUNING.MIN_SPEED, maxSpeed * w);
  }

  /** The uncapped launch speed of _passLaunchSpeed (how much a long pass is short of what it needs). */
  _passSpeedNeeded(dist, arrive) {
    if (this.amp) arrive *= AMP.PASS; // AMP FUTBOL: a gentler game
    const vArr = arrive + dist * PASS_TUNING.ARRIVE_PER_UNIT;
    const v0 = vArr + GROUND_FRICTION * dist + (GROUND_COULOMB * dist) / Math.max(vArr, 6);
    return v0 * WEATHER_RULES.passSpeed;
  }

  _rollTime(v0, dist) {
    const vArr = Math.max(2.5, v0 - GROUND_FRICTION * dist);
    return dist / ((v0 + vArr) * 0.5);
  }

  /**
   * Where `kind` would send the ball from `passer` to `target` (yaw), close enough for the facing check: a
   * through ball / lob goes into the space ahead of the man, a ground pass to his feet.
   */
  _passAimYaw(passer, target, kind) {
    let tx = target.pos.x;
    let tz = target.pos.z;
    if (kind !== 'pass') tx += teamAttackDir(passer.team) * 4;
    return yawFromDir(tx - passer.pos.x, tz - passer.pos.z, passer.yaw);
  }

  /**
   * Every open-play pass (human and AI) goes through here: struck at once when he faces where it goes, else
   * he first turns onto it with the ball (passTurn, stepped by _stepPassTurns) — nobody passes with his back
   * to the target any more. GK distribution from the hands is always immediate.
   */
  _playPass(kind, passer, target, opts = {}, faceDeg = PASS_FEEL_TUNING.FACE_DEG) {
    if (!passer) return;
    if (target && passer.hasBall && !opts.isGKDistribution && !(passer.gkHoldTimer > 0)) {
      const gap = Math.abs(normalizeAngle(this._passAimYaw(passer, target, kind) - passer.yaw));
      const face = (faceDeg * Math.PI) / 180;
      if (gap > face) {
        passer.passTurn = { kind, targetId: target.id, opts, t: 0, gap0: gap, face };
        return;
      }
    }
    this._firePass(kind, passer, target, opts);
  }

  _firePass(kind, passer, target, opts) {
    if (kind === 'through') this._executeThroughPass(passer, target, opts);
    else if (kind === 'lob') this._executeLobPass(passer, target, opts);
    else this._executeGroundPass(passer, target, opts);
  }

  /** Players turning onto a pass with the ball: rotate, slow down, strike once facing it (or out of time). */
  _stepPassTurns(dt) {
    const F = PASS_FEEL_TUNING;
    for (const p of this.players) {
      const pt = p.passTurn;
      if (!pt) continue;
      const target = this.players.find((q) => q.id === pt.targetId);
      const ok =
        target && p.hasBall && this.ball.ownerId === p.id && !(p.stunTimer > 0) && !(p.tackleTimer > 0) && !p.aerial && !p.scripted;
      if (!ok) {
        p.passTurn = null;
        continue;
      }
      const want = this._passAimYaw(p, target, pt.kind);
      const diff = normalizeAngle(want - p.yaw);
      const step = F.TURN_RATE * dt;
      p.yaw = Math.abs(diff) <= step ? want : normalizeAngle(p.yaw + Math.sign(diff) * step);
      const brake = Math.exp(-F.TURN_BRAKE * dt);
      p.vel.x *= brake;
      p.vel.z *= brake;
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      p.speed = Math.hypot(p.vel.x, p.vel.z);
      if (p.kickTimer <= 0) p.animState = p.speed < 0.5 ? 'idle' : 'run';
      pt.t += dt;
      if (Math.abs(normalizeAngle(want - p.yaw)) <= pt.face || pt.t >= F.TURN_MAX_SEC) {
        p.passTurn = null;
        this._firePass(pt.kind, p, target, { ...pt.opts, turn: clamp(pt.gap0 / Math.PI, 0, 1) });
      }
    }
  }

  /**
   * Pass chain (PASS_CHAIN_TUNING): how loose this pass is, 0 = clean, then the passes over FREE so far in
   * the move; counts the pass. `fresh`: a restart / the keeper from his hands starts a new move.
   */
  _chainBump(passer, fresh = false) {
    const C = PASS_CHAIN_TUNING;
    const ch = this._passChain;
    if (ch.team !== passer.team || fresh) {
      ch.team = passer.team;
      ch.n = 0;
    }
    const over = Math.max(0, ch.n - C.FREE);
    ch.n += !fresh && ch.holdSec < C.QUICK_SEC ? C.QUICK_STEP : 1;
    ch.over = over; // (debug / sims)
    return over;
  }

  /** Passer skill scale of the pass errors: x0.55 for the best passers .. x1.15 for the worst. */
  _passSkillK(passer) {
    return 1.15 - clamp(((passer.stats?.pas ?? 75) - 60) / 35, 0, 1) * 0.6;
  }

  /** Extra landing scatter (units, full width) of a lofted ball `chain` passes into a loose move. */
  _chainLobSpread(passer, chain) {
    const C = PASS_CHAIN_TUNING;
    return Math.min(C.LOB_MAX, C.LOB_PER * chain) * this._passSkillK(passer);
  }

  /**
   * A struck pass is not a laser: direction spread (stat-based, wider for a long ball or one played out of a
   * turn), pace +- a little and most of the time a touch of side-spin, aimed off so it bends back onto the line
   * (PASS_FEEL_TUNING). (dx, dz) unit direction to the target, `rollSec` its travel time. Returns
   * { fx, fz, speedK, curve }.
   */
  _passFeel(passer, dx, dz, dist, rollSec, accuracy, turn = 0, scale = 1, chain = 0) {
    const F = PASS_FEEL_TUNING;
    const C = PASS_CHAIN_TUNING;
    const skill = this._passSkillK(passer);
    const tri = () => Math.random() + Math.random() - 1; // -1..1, mostly near 0
    // (chain: the n-th pass of a quick move sprays wider and is under- / over-hit)
    const spread =
      ((1 - accuracy) * 0.24 + F.SPREAD * clamp(dist / 16, 0.6, 1.5)) * skill * scale +
      F.TURN_SPREAD * clamp(turn * 2, 0, 1) +
      Math.min(C.SPREAD_MAX, C.SPREAD_PER * chain) * skill;
    const speedVar = F.SPEED_VAR * scale + Math.min(C.SPEED_MAX, C.SPEED_PER * chain);
    let ang = tri() * spread * 0.5;
    let curve = 0;
    if (dist >= F.CURVE_MIN_DIST && Math.random() < F.CURVE_CHANCE) {
      curve = (Math.random() < 0.5 ? -1 : 1) * (F.CURVE_MIN + Math.random() * (F.CURVE_MAX - F.CURVE_MIN)) * scale;
      // lateral drift of a decaying accel over the roll; launched off the other way so it bends back in
      const k = FEEL_TUNING.CURVE_DECAY;
      const drift = (curve / (k * k)) * (k * rollSec - 1 + Math.exp(-k * rollSec)) * 0.9;
      ang += Math.atan2(drift, dist);
    }
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return {
      fx: dx * c - dz * s,
      fz: dx * s + dz * c,
      speedK: 1 + tri() * speedVar * 0.5 * skill,
      curve,
    };
  }

  /**
   * Kick kind of a pass for the visual (kickWind.js / playerMesh KICKS): a keeper from his hands punts (lob),
   * rolls a short one out underarm or throws a longer one overarm (ground / through), a throw-in is a
   * throw-in, a goal kick lofted long is a clearance.
   */
  _passKickKind(passer, kind, opts = {}, target = null) {
    if (opts.throwIn) return 'throwin';
    const hands =
      passer.isGK && !opts.setPiece && (passer.gkHoldTimer > 0 || passer.gkPose === 'hold' || opts.isGKDistribution);
    if (hands) {
      if (kind === 'lob') return 'punt';
      const d = target ? Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z) : 99;
      return d <= KICK_WIND_TUNING.GK_ROLL_MAX_DIST && kind === 'pass' ? 'roll' : 'throw';
    }
    if (kind === 'lob' && passer.isGK && opts.isGKDistribution) return 'clear';
    return kind;
  }

  /** Wind-up of a pass (kickWind.js): true = committed, the ball leaves on the contact frame. */
  _windPass(passer, target, kind, kickKind, power, method, opts) {
    const KW = KICK_WIND_TUNING;
    const dur =
      isHandsKick(kickKind)
        ? handsWindSec(kickKind)
        : kickKind === 'throwin'
          ? KW.THROW_IN
          : kickKind === 'clear'
            ? KW.CLEAR
            : kind === 'through'
              ? KW.THROUGH
              : kind === 'lob'
                ? KW.LOB
                : KW.PASS;
    return windKick(this, passer, method, [passer, target, opts], {
      kind: kickKind,
      power,
      dur,
      faceYaw: target ? this._passAimYaw(passer, target, kind) : passer.yaw,
      targetId: target ? target.id : null,
      deadBall: Boolean(opts.setPiece),
    });
  }

  _executeGroundPass(passer, target, opts = {}) {
    if (!passer) return;
    const { accuracy = 0.96, isGKDistribution = false, oneTwo = false, turn = 0 } = opts;
    // ZAMACH (kickWind.js): committed now, the ball leaves on the contact frame of the wind-up
    const kickKind = opts.woundKind || this._passKickKind(passer, 'pass', opts, target);
    const hands = isHandsKick(kickKind);
    const kickPow = target ? clamp((Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z) - 6) / 24, 0, 1) : 0.4;
    if (this._windPass(passer, target, 'pass', kickKind, kickPow, '_executeGroundPass', opts)) return;
    passer.passTurn = null;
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

    const speed0 = this._passLaunchSpeed(dist, T.ARRIVE_SPEED, T.MAX_SPEED);
    const chain = this._chainBump(passer, isGKDistribution || hands || Boolean(opts.setPiece || opts.throwIn));
    // natural spread / pace / side-spin (a keeper's throw from his hands stays clean)
    const feel = isGKDistribution
      ? { fx: dx, fz: dz, speedK: 1, curve: 0 }
      : this._passFeel(passer, dx, dz, dist, this._rollTime(speed0, dist), accuracy, turn, 1, chain);
    const fx = feel.fx;
    const fz = feel.fz;
    const passSpeed = speed0 * feel.speedK;
    // A long pass the speed cap leaves short is driven: struck a little off the grass it skims the first
    // metres (no rolling friction in the air) and still gets to a man 22+ units away instead of dying
    const short = this._passSpeedNeeded(dist, T.ARRIVE_SPEED) - T.MAX_SPEED * WEATHER_RULES.passSpeed;
    // (from the keeper's hands: rolled out low it hugs the grass, slung overarm it comes down flat and skips on)
    const vy = hands
      ? kickKind === 'roll'
        ? 0.4
        : 1.2
      : isGKDistribution
        ? 2.4
        : 0.6 + clamp(short / T.DRIVEN_SPAN, 0, 1) * (T.DRIVEN_VY - 0.6);

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    if (passer.isGK) passer.gkPose = null;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    setKickVisual(passer, kickKind, kickPow);
    passer.yaw = yawFromDir(fx, fz, passer.yaw);

    launchBall(this.ball, passer, fx * passSpeed, vy, fz * passSpeed, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.24,
      curve: feel.curve,
      startOffset: hands ? handsReleaseFwd(kickKind) : 0.85,
      startSide: hands ? handsReleaseRight(kickKind) : 0,
    });
    this._markPass('pass');

    if (oneTwo && target && !passer.isGK) this._startOneTwo(passer, target);

    // Immediately switch user control to target receiver (including GK!) so passing feels snappy & fluid
    if (this.isHumanTeam(passer.team) && target) {
      this._setControlled(target.id, passer.team);
    }

    this._emitEvent({
      type: 'pass',
      kind: 'pass',
      oneTwo: Boolean(passer.oneTwo),
      team: passer.team,
      power: clamp(dist / 30, 0.25, 0.65),
      playerId: passer.id,
      pos: { ...passer.pos },
    });
  }

  /** Klepka: the passer runs on into space ahead (attack direction, keeping his drift) for the return. */
  _startOneTwo(passer, receiver) {
    const T = ONE_TWO_TUNING;
    const dir = teamAttackDir(passer.team);
    const side = clamp((passer.vel?.z || 0) * 0.5, -T.RUN_SIDE_MAX, T.RUN_SIDE_MAX);
    const maxX = PITCH.HALF_LENGTH - 4;
    passer.oneTwo = {
      t: T.RUN_SEC,
      tx: clamp(passer.pos.x + dir * T.RUN_FWD, -maxX, maxX),
      tz: clamp(passer.pos.z + side, -PITCH.HALF_WIDTH + 2.5, PITCH.HALF_WIDTH - 2.5),
      receiverId: receiver.id,
    };
  }

  /** The team-mate making a give-and-go run for `receiver` (his next pass prefers him), or null. */
  _oneTwoRunnerId(receiver) {
    for (const p of this.players) {
      if (p.oneTwo && p.oneTwo.t > 0 && p.oneTwo.receiverId === receiver.id && p.team === receiver.team) return p.id;
    }
    return null;
  }

  /** Remembers what kind of pass is in flight ('pass' | 'through' | 'lob') and its intended space spot. */
  _markPass(kind, toX = null, toZ = null) {
    this._passKind.seq = this.ball.flightSeq || 0;
    this._passKind.kind = kind;
    this._passKind.toX = Number.isFinite(toX) ? toX : null;
    this._passKind.toZ = Number.isFinite(toZ) ? toZ : null;
    this._passKind.lofted = false;
  }

  /**
   * Prostopadła górą in flight to this player (still his pass, the same ball flight): his first-time strike
   * gets the long buffer and the wide volley window (PASS_TUNING.LOFT_FIRST_TIME_* / LOFT_VOLLEY_*, aerials.js).
   */
  isLoftedThroughTo(p) {
    const ball = this.ball;
    return Boolean(
      p &&
        this._passKind.lofted &&
        this._passKind.kind === 'through' &&
        this._passKind.seq === (ball.flightSeq || 0) &&
        ball.passTargetId === p.id &&
        !ball.ownerId &&
        !ball.shotInFlight
    );
  }

  /**
   * Receiver assist: the point of the ball's path where `player` takes the pass. Walks the flight ahead
   * (the stepBallPhysics integrator: drag, bounce, rolling friction) and scores every point he can be at in
   * time. For ground / lob passes the earliest reachable point wins (shifted by biasX/biasZ); for a through
   * ball with `throughTarget`, the reachable point closest to that space ahead wins so the runner sprints
   * into space instead of braking or cutting back toward the passer. `headers`: a ball dropping through head
   * height counts too (he has a header / volley armed). Writes `out` { x, z, t } and returns false when he
   * cannot make any point in time (out = the one he is least late for).
   */
  _receivePoint(player, out, biasX = 0, biasZ = 0, biasSec = 0, headers = false, throughTarget = null, maxY = null) {
    const R = RECEIVE_TUNING;
    const ball = this.ball;
    const h = R.PRED_STEP;
    let x = ball.pos.x;
    let y = ball.pos.y;
    let z = ball.pos.z;
    let vx = ball.vel.x;
    let vy = ball.vel.y;
    let vz = ball.vel.z;
    const air = Math.exp(-AIR_DRAG * h);
    const roll = Math.exp(-GROUND_FRICTION * WEATHER_RULES.friction * h);
    let check = ball.landCheck || 0;
    const drop = GROUND_COULOMB * WEATHER_RULES.coulomb * h;
    const paceNorm = clamp((player.stats.pac - 60) / 35, 0, 1);
    const tired = player.sprintExhausted || player.stamina < 0.1;
    const top = tired
      ? PACE_TUNING.JOG_BASE + paceNorm * PACE_TUNING.JOG_PACE
      : PACE_TUNING.SPRINT_BASE + paceNorm * PACE_TUNING.SPRINT_PACE;
    const run = top * (player.isGK ? PACE_TUNING.GK_SPEED_MULT : 1) * legendSpeed(player) * (player.paceMult || 1) * R.RUN_SPEED_K;
    const maxX = PITCH.HALF_LENGTH - 0.4;
    const maxZ = PITCH.HALF_WIDTH - 0.4;
    const hasGoal = Boolean(throughTarget);
    const goalX = hasGoal ? clamp(throughTarget.x + biasX * R.THROUGH_STICK_SHIFT, -maxX, maxX) : 0;
    const goalZ = hasGoal ? clamp(throughTarget.z + biasZ * R.THROUGH_STICK_SHIFT, -maxZ, maxZ) : 0;
    let found = false;
    let bestScore = Infinity;
    let leastLate = Infinity;
    out.x = clamp(x, -maxX, maxX);
    out.z = clamp(z, -maxZ, maxZ);
    out.t = 0;
    for (let t = h; t <= R.PRED_SEC; t += h) {
      vy += GRAVITY * h;
      vx *= air;
      vz *= air;
      x += vx * h;
      y += vy * h;
      z += vz * h;
      if (y <= BALL_RADIUS) {
        y = BALL_RADIUS;
        if (vy < -1.15) {
          vy = -vy * BOUNCE_RESTITUTION * WEATHER_RULES.bounce;
          vx *= WEATHER_RULES.skid * (check || 1);
          vz *= WEATHER_RULES.skid * (check || 1);
          check = 0;
        } else {
          vy = 0;
        }
        vx *= roll;
        vz *= roll;
        const hs = Math.hypot(vx, vz);
        if (hs > drop) {
          const k = (hs - drop) / hs;
          vx *= k;
          vz *= k;
        } else {
          vx = 0;
          vz = 0;
        }
      }
      if (Math.abs(x) > maxX || Math.abs(z) > maxZ) break; // running out of play: the last point inside stands
      const low = y <= (maxY ?? R.MAX_Y) && !(vy > 3.5 && y > 0.95);
      const head = headers && vy < 0 && y >= AERIAL_TUNING.HEAD_BAND_MIN + 0.1 && y <= AERIAL_TUNING.HEAD_BAND_MAX - 0.2;
      if (low || head) {
        const dx = x - player.pos.x;
        const dz = z - player.pos.z;
        const d = Math.hypot(dx, dz);
        const late = Math.max(0, d - R.REACH) / run + R.REACT_SEC - t;
        if (late <= 0) {
          if (hasGoal) {
            const score = Math.hypot(x - goalX, z - goalZ) + t * 0.15;
            if (score < bestScore) {
              bestScore = score;
              found = true;
              out.x = x;
              out.z = z;
              out.t = t;
            }
          } else {
            const along = d > 0.5 ? (dx * biasX + dz * biasZ) / d : 0;
            const score = t - biasSec * along;
            if (score < bestScore) {
              bestScore = score;
              found = true;
              out.x = x;
              out.z = z;
              out.t = t;
            } else if (t - bestScore > 2 * biasSec) {
              break; // nothing later can beat it
            }
          }
        } else if (!found && late < leastLate) {
          leastLate = late;
          out.x = x;
          out.z = z;
          out.t = t;
        }
      }
      if (vx === 0 && vz === 0 && vy === 0) break; // at rest
    }
    return found;
  }

  /**
   * Receiver assist, one frame: the human's player a pass is travelling to runs onto it (see RECEIVE_TUNING).
   * The stick does not steer him until he has the ball (it is still held wherever the pass was aimed, which
   * used to send him running away from his own pass); it picks where on the ball's path he takes it.
   */
  _receiveStep(active, move, sprinting, dt, team) {
    const R = RECEIVE_TUNING;
    const ball = this.ball;
    const isThrough =
      this._passKind.kind === 'through' &&
      this._passKind.seq === (ball.flightSeq || 0) &&
      Number.isFinite(this._passKind.toX) &&
      Number.isFinite(this._passKind.toZ);
    let bx = 0;
    let bz = 0;
    let bias = 0;
    if (move.active) {
      const ml = Math.hypot(move.x, move.z) || 1;
      bx = move.x / ml;
      bz = move.z / ml;
      bias = R.STICK_BIAS_SEC;
    } else if (this._passKind.kind === 'through' && this._passKind.seq === (ball.flightSeq || 0)) {
      bx = teamAttackDir(team);
      bias = R.THROUGH_BIAS_SEC;
    }
    const armed = Boolean(active.aerialIntent || this._firstTouchBuffers[team]?.playerId === active.id);
    const pt = this._receivePt;
    const throughTarget = isThrough ? { x: this._passKind.toX, z: this._passKind.toZ } : null;
    // prostopadła górą with a shot armed: he runs onto the drop (meets it in the air, not after the bounce)
    const ftb = this._firstTouchBuffers[team];
    const loftShotY =
      isThrough && ftb?.playerId === active.id && ftb.kind === 'shoot' && this.isLoftedThroughTo(active)
        ? PASS_TUNING.LOFT_RECEIVE_MAX_Y
        : null;
    const inTime = this._receivePoint(active, pt, bx, bz, bias, armed, throughTarget, loftShotY);
    const d = Math.hypot(pt.x - active.pos.x, pt.z - active.pos.z);
    movePlayerToward(active, pt.x, pt.z, dt, {
      sprint: (sprinting || isThrough || !inTime || d > R.SPRINT_DIST) && active.stamina > 0.1,
      speedMult: 1.02,
      arrivalRadius: 0.3,
      facePoint: ball.pos,
      isControlled: true,
    });
  }

  _executeThroughPass(passer, target, opts = {}) {
    if (!passer) return;
    const { accuracy = 0.95, turn = 0 } = opts;
    const lofted = Boolean(opts.lofted); // prostopadła górą: over the line instead of along the grass
    // the pass power bar (held W / Y): how far ahead of the runner; null = a tap, the assisted lead
    const power = Number.isFinite(opts.power) ? clamp(opts.power, 0, 1) : null;
    const kickKind = opts.woundKind || this._passKickKind(passer, lofted ? 'lob' : 'through', opts, target);
    const hands = isHandsKick(kickKind);
    const kickPow = target ? clamp((Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z) - 4) / 22, 0.3, 1) : 0.6;
    if (this._windPass(passer, target, lofted ? 'lob' : 'through', kickKind, kickPow, '_executeThroughPass', opts)) return;
    passer.passTurn = null;
    const T = PASS_TUNING;

    let toX;
    let toZ;
    if (target) {
      // Into the space ahead of the runner, along his run (or straight at goal), timed so he gets there with
      // the ball: the furthest lead where his sprint (after getting going) is no later than the ball's roll.
      // (It used to assume he was already flat out and add room on top, so a standing or deep runner never
      // caught it and the ball ran on to a defender.) With the power bar: as far as the player chose.
      const tl = this._throughLead(passer, target, lofted);
      const lead = power == null ? tl.lead : this._throughPowerLead(tl.leadMin, tl.leadMax, power);
      toX = clamp(target.pos.x + tl.ux * lead, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(target.pos.z + tl.uz * lead, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    } else {
      const far = power == null ? 18 : T.THROUGH_FREE_MIN + power * (T.THROUGH_FREE_MAX - T.THROUGH_FREE_MIN);
      toX = clamp(passer.pos.x + Math.sin(passer.yaw) * far, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(passer.pos.z + Math.cos(passer.yaw) * far, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    }

    const chain = this._chainBump(passer, hands || Boolean(opts.setPiece || opts.throwIn));
    if (lofted) {
      this._launchLoftedThrough(passer, target, toX, toZ, accuracy, kickKind, chain);
      return;
    }

    let dx = toX - passer.pos.x;
    let dz = toZ - passer.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist;
    dz /= dist;

    const speed0 = this._passLaunchSpeed(dist, T.THROUGH_ARRIVE_SPEED, T.THROUGH_MAX_SPEED);
    // into space: a little less side-spin / spread than a pass to feet
    const feel = this._passFeel(passer, dx, dz, dist, this._rollTime(speed0, dist), accuracy, turn, 0.7, chain);
    const fx = feel.fx;
    const fz = feel.fz;
    const throughSpeed = speed0 * feel.speedK;
    const short = this._passSpeedNeeded(dist, T.THROUGH_ARRIVE_SPEED) - T.THROUGH_MAX_SPEED * WEATHER_RULES.passSpeed;
    const vy = hands ? 1.2 : 0.6 + clamp(short / T.DRIVEN_SPAN, 0, 1) * (T.DRIVEN_VY - 0.6);

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    if (passer.isGK) passer.gkPose = null;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    setKickVisual(passer, kickKind, kickPow);
    passer.yaw = yawFromDir(fx, fz, passer.yaw);

    launchBall(this.ball, passer, fx * throughSpeed, vy, fz * throughSpeed, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.24,
      curve: feel.curve,
      startOffset: hands ? handsReleaseFwd(kickKind) : 0.85,
      startSide: hands ? handsReleaseRight(kickKind) : 0,
    });
    this._markPass('through', toX, toZ);

    if (this.isHumanTeam(passer.team) && target && !target.isGK) {
      this._setControlled(target.id, passer.team);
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

  /** Peak loft of a lofted through ball over distance d (PASS_TUNING.LOFT_*). */
  _loftVy(d) {
    const T = PASS_TUNING;
    return clamp(T.LOFT_VY_BASE + d * T.LOFT_VY_PER_M, T.LOFT_VY_BASE, T.LOFT_VY_MAX);
  }

  /** Air time of a lofted through ball over distance d (until it first lands). */
  _loftFlightTime(d) {
    return (2 * this._loftVy(d)) / Math.abs(GRAVITY);
  }

  /** Prostopadła górą: the ball dinked over the defence, landing on (toX, toZ) in the runner's path. */
  _launchLoftedThrough(passer, target, toX, toZ, accuracy, kickKind, chain = 0) {
    const T = PASS_TUNING;
    const spread = (1 - accuracy) * T.LOFT_SPREAD + this._chainLobSpread(passer, chain);
    const lx = clamp(toX + (Math.random() - 0.5) * spread, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
    const lz = clamp(toZ + (Math.random() - 0.5) * spread, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    const dist = Math.hypot(lx - passer.pos.x, lz - passer.pos.z);
    const { vx, vy, vz } = computeLobVelocity(passer.pos.x, passer.pos.z, lx, lz, this._loftVy(dist));

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    if (passer.isGK) passer.gkPose = null;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    setKickVisual(passer, kickKind, clamp(dist / 30, 0.45, 1));
    passer.yaw = yawFromDir(vx, vz, passer.yaw);

    launchBall(this.ball, passer, vx, vy, vz, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.26,
      landCheck: T.LOFT_LAND_CHECK,
      topSpin: -1.1, // gentle backspin float & authentic visual back-rotation
      startOffset: isHandsKick(kickKind) ? handsReleaseFwd(kickKind) : 0.85,
    });
    // a through ball for the receiver assist (he runs onto the landing spot), heard and counted as a lob
    this._markPass('through', lx, lz);
    this._passKind.lofted = true; // (his first-time strike: isLoftedThroughTo)

    if (this.isHumanTeam(passer.team) && target && !target.isGK) {
      this._setControlled(target.id, passer.team);
    }

    this._emitEvent({
      type: 'kick',
      kind: 'lob',
      through: true,
      team: passer.team,
      power: clamp(dist / 30, 0.45, 0.75),
      playerId: passer.id,
      pos: { ...passer.pos },
    });
  }

  _executeLobPass(passer, target, opts = {}) {
    if (!passer) return;
    const { accuracy = 0.94, isGKDistribution = false, isCorner = false, aimPoint = null } = opts;
    const plain = !isGKDistribution && !isCorner && !aimPoint && !opts.setPiece && !opts.throwIn && !(passer.gkHoldTimer > 0);
    // OSTRE WSTRZELENIE (low and hard along the goal mouth) / PRZERZUT (long, flat and fast across the pitch):
    // both are struck through the ball like a through pass, not scooped
    const driven = plain && Boolean(opts.driven);
    const swPower = plain && !driven && opts.switchPower != null ? clamp(opts.switchPower, 0, 1) : null;
    const flat = driven || swPower != null;
    const kickKind = opts.woundKind || (flat ? 'through' : this._passKickKind(passer, 'lob', opts, target));
    if (this._windPass(passer, target, 'lob', kickKind, flat ? 0.85 : 0.7, '_executeLobPass', opts)) return;
    const hands = isHandsKick(kickKind);
    const CR = CROSS_TUNING;
    const chain = this._chainBump(passer, isGKDistribution || isCorner || hands || Boolean(opts.setPiece || aimPoint));
    passer.passTurn = null;

    const attackDir = teamAttackDir(passer.team);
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

    if (aimPoint) {
      // a set-piece routine (setPieces.js): played to where the runner will meet it
      toX = aimPoint.x;
      toZ = aimPoint.z;
    }
    if (driven) {
      const goalX = teamOppGoalX(passer.team);
      if (target) {
        // into his run, never behind the goal line
        toX = target.pos.x + attackDir * clamp(1.6 + target.speed * 0.3, 1.2, 4.2);
        toX = attackDir > 0 ? Math.min(toX, goalX - 2.2) : Math.max(toX, goalX + 2.2);
        toZ = target.pos.z + target.vel.z * 0.3;
      } else {
        // nobody in the box: across the goal mouth to beyond the far post, for whoever gets there
        toX = goalX - attackDir * CR.DRIVEN_CORRIDOR_X;
        toZ = -(Math.sign(passer.pos.z) || 1) * CR.DRIVEN_CORRIDOR_Z;
      }
    } else if (swPower != null && target) {
      // the bar: how far ahead of him it is played
      const lead = CR.SWITCH_LEAD_MIN + (CR.SWITCH_LEAD_MAX - CR.SWITCH_LEAD_MIN) * swPower;
      toX = clamp(target.pos.x + attackDir * lead + target.vel.x * 0.4, -PITCH.HALF_LENGTH + 2.5, PITCH.HALF_LENGTH - 2.5);
      toZ = clamp(target.pos.z + target.vel.z * 0.5, -PITCH.HALF_WIDTH + 1.8, PITCH.HALF_WIDTH - 1.8);
    }
    const spread = ((1 - accuracy) * 3.0 + this._chainLobSpread(passer, chain)) * (driven ? 0.6 : 1);
    toX += (Math.random() - 0.5) * spread;
    toZ += (Math.random() - 0.5) * spread;

    const dist = Math.hypot(toX - passer.pos.x, toZ - passer.pos.z);
    let vx;
    let vy;
    let vz;
    if (flat) {
      const ux = dist > 0.01 ? (toX - passer.pos.x) / dist : Math.sin(passer.yaw);
      const uz = dist > 0.01 ? (toZ - passer.pos.z) / dist : Math.cos(passer.yaw);
      let sp;
      if (driven) {
        // hard and low: knee to hip high where it gets to him (a volley, a diving header, a tap-in)
        sp = clamp(CR.DRIVEN_SPEED_BASE + dist * CR.DRIVEN_SPEED_K, CR.DRIVEN_SPEED_MIN, CR.DRIVEN_SPEED_MAX);
        const tt = Math.max(0.2, (dist - 0.85) / sp) * 1.06;
        vy = clamp((CR.DRIVEN_Y - BALL_RADIUS) / tt - 0.5 * GRAVITY * tt, CR.DRIVEN_VY_MIN, CR.DRIVEN_VY_MAX);
      } else {
        // lifted just over a boot: it comes down SWITCH_CARRY of the way and skids on to him
        vy = clamp(CR.SWITCH_VY_BASE + dist * CR.SWITCH_VY_K, CR.SWITCH_VY_MIN, CR.SWITCH_VY_MAX);
        const air = (2 * vy) / Math.abs(GRAVITY);
        sp = clamp(((dist * CR.SWITCH_CARRY) / air) * (1 + AIR_DRAG * air * 0.42), CR.SWITCH_SPEED_MIN, CR.SWITCH_SPEED_MAX);
      }
      vx = ux * sp;
      vz = uz * sp;
    } else {
      const loftVy = isGKDistribution ? 12.2 : isCorner ? (opts.cornerLoft ?? 11.4) : clamp(9.2 + dist * 0.12, 9.2, 12.8);
      ({ vx, vy, vz } = computeLobVelocity(passer.pos.x, passer.pos.z, toX, toZ, loftVy));
    }

    passer.hasBall = false;
    passer.gkHoldTimer = 0;
    if (passer.isGK) passer.gkPose = null;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    setKickVisual(passer, kickKind, clamp(dist / 32, 0.45, 1));
    passer.yaw = yawFromDir(vx, vz, passer.yaw);

    // Subtle authentic in-swinging bend on corner kicks & gentle backspin on floated lobs
    const lobCurve = isCorner ? -Math.sign(passer.pos.z || 1) * attackDir * 2.4 : 0;
    launchBall(this.ball, passer, vx, vy, vz, {
      isShot: false,
      passTargetId: target ? target.id : null,
      pickupCooldown: 0.26,
      curve: lobCurve,
      topSpin: flat ? 0.7 : -1.0, // (the flat ones dip and skid on; a floated lob holds up)
      startOffset: hands ? handsReleaseFwd(kickKind) : 0.85,
    });
    this._markPass('lob');

    if (this.isHumanTeam(passer.team) && target) {
      this._setControlled(target.id, passer.team);
    }

    this._emitEvent({
      type: 'kick',
      kind: 'lob',
      team: passer.team,
      power: flat ? 0.82 : clamp(dist / 32, 0.45, 0.75), // (the sound: a longer ball is a fuller strike)
      playerId: passer.id,
      pos: { ...passer.pos },
      driven, // OSTRE WSTRZELENIE
      switch: swPower != null, // PRZERZUT
    });
  }

  /** OSTRE WSTRZELENIE: is the man on the ball where it is on (the attacking third, out wide)? */
  _inDrivenCrossZone(p) {
    const C = CROSS_TUNING;
    const depth = (teamOppGoalX(p.team) - p.pos.x) * teamAttackDir(p.team);
    return !p.isGK && depth >= -0.5 && depth <= C.DRIVEN_ZONE_X && Math.abs(p.pos.z) >= C.DRIVEN_MIN_Z;
  }

  /** ...and is this team-mate where it can be played to (in the box, inside of the crosser)? */
  _inDrivenBox(passer, q) {
    const C = CROSS_TUNING;
    const depth = (teamOppGoalX(passer.team) - q.pos.x) * teamAttackDir(passer.team);
    const inside = (q.pos.z - passer.pos.z) * -(Math.sign(passer.pos.z) || 1);
    return !q.isGK && depth >= 0.8 && depth <= C.DRIVEN_BOX_X && Math.abs(q.pos.z) <= C.DRIVEN_BOX_Z && inside >= C.DRIVEN_INSIDE;
  }

  /**
   * OSTRE WSTRZELENIE: who it is for: the team-mate in the box who is the most free, about six metres out
   * (the stick picks among them); null = nobody, it goes across the goal mouth.
   */
  _drivenCrossTarget(passer, move = null) {
    const dir = teamAttackDir(passer.team);
    const goalX = teamOppGoalX(passer.team);
    let best = null;
    let bestS = Infinity;
    for (const q of this.players) {
      if (q.team !== passer.team || q === passer || q.stunTimer > 0 || q.sentOff || !this._inDrivenBox(passer, q)) continue;
      let near = 9;
      for (const o of this.players) {
        if (o.team !== passer.team && !o.isGK) near = Math.min(near, Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z));
      }
      let score = Math.abs((goalX - q.pos.x) * dir - 6.5) * 0.5 - Math.min(near, 4) * 0.9 + Math.abs(q.pos.z) * 0.12;
      if (move?.active) {
        const dx = q.pos.x - passer.pos.x;
        const dz = q.pos.z - passer.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        score -= ((dx / d) * move.x + (dz / d) * move.z) * 3;
      }
      if (score < bestS) {
        bestS = score;
        best = q;
      }
    }
    return best;
  }

  /**
   * PRZERZUT: the team-mate on the other side of the pitch: far across, not far behind the ball, free (the
   * stick picks among them); null = nobody is that wide.
   */
  _switchTarget(passer, move = null) {
    const C = CROSS_TUNING;
    const dir = teamAttackDir(passer.team);
    let best = null;
    let bestS = -Infinity;
    for (const q of this.players) {
      if (q.team !== passer.team || q === passer || q.isGK || q.stunTimer > 0 || q.sentOff) continue;
      const width = Math.abs(q.pos.z - passer.pos.z);
      const fwd = (q.pos.x - passer.pos.x) * dir;
      if (width < C.SWITCH_MIN_WIDTH || fwd < -10) continue;
      let near = 9;
      for (const o of this.players) {
        if (o.team !== passer.team && !o.isGK) near = Math.min(near, Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z));
      }
      let score = width * 0.5 + clamp(fwd, -10, 16) * 0.35 + Math.min(near, 7) * 0.8;
      if (move?.active) {
        const dx = q.pos.x - passer.pos.x;
        const dz = q.pos.z - passer.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        score += ((dx / d) * move.x + (dz / d) * move.z) * 5;
      }
      if (score > bestS) {
        bestS = score;
        best = q;
      }
    }
    return best;
  }

  /**
   * Shot model: power (charge) sets pace + lift, aim sets placement. Placement error grows with distance,
   * over-hit power, pressure and sprinting; placed side-foot shots curl in from outside the post.
   * Options: accuracy (0..1, user ~0.95), chip (lofted finish over a rushing keeper; the human chip
   * solves a high arc that drops under the bar, see SHOT_STYLE_TUNING), finesse (human placed curler:
   * less pace, less error, strong bend into the corner).
   */
  _executeShot(shooter, targetZ, power, opts = {}) {
    if (!shooter) return;
    const { accuracy = 0.92, chip = false, ai = false, finesse = false, perfect = false, firstTime = false } = opts;
    // ZAMACH (kickWind.js): the strike's contact lands on the launch (a charged shot is already drawn back)
    const KW = KICK_WIND_TUNING;
    const volley = !chip && (firstTime || !shooter.hasBall) && this.ball.pos.y > KW.VOLLEY_MIN_Y;
    // first time off a ground pass: a one-timer, or a strike in full stride when he runs onto a through ball
    const oneTouch = firstTime && !chip && !volley && !finesse;
    const runOnto = this._passKind?.kind === 'through' || (shooter.speed || 0) > 5.5;
    const kickKind =
      opts.woundKind ||
      (chip ? 'chip' : volley ? 'volley' : finesse ? 'finesse' : oneTouch ? (runOnto ? 'runStrike' : 'oneTimer') : 'shot');
    const windDur = firstTime ? KW.FIRST_TIME : ai ? KW.SHOT_AI : chip ? KW.CHIP : finesse ? KW.FINESSE : KW.SHOT;
    const windYaw = yawFromDir(teamOppGoalX(shooter.team) - shooter.pos.x, clamp(targetZ, -3.4, 3.4) - shooter.pos.z, shooter.yaw);
    const windSpec = { kind: kickKind, power: clamp(power, 0.08, 1), dur: windDur, faceYaw: windYaw };
    if (windKick(this, shooter, '_executeShot', [shooter, targetZ, power, opts], windSpec)) return;
    const S = SHOT_TUNING;
    const FS = SHOT_STYLE_TUNING;

    const charge = clamp(power, 0.08, 1.0);
    // kick power: a finesse shot maps the whole charge bar onto a softer, placed range
    const p = finesse ? FS.FINESSE_POWER_MIN + (FS.FINESSE_POWER_MAX - FS.FINESSE_POWER_MIN) * charge : charge;
    const userChip = chip && !ai;
    const goalX = teamOppGoalX(shooter.team);
    const shoNorm = clamp((shooter.stats.sho - 60) / 35, 0, 1);
    const distToGoal = Math.hypot(goalX - shooter.pos.x, shooter.pos.z);

    let pressured = false;
    let nearestOpp = Infinity;
    for (const o of this.players) {
      if (o.team === shooter.team || o.isGK) continue;
      nearestOpp = Math.min(nearestOpp, Math.hypot(o.pos.x - shooter.pos.x, o.pos.z - shooter.pos.z));
    }
    pressured = nearestOpp < S.PRESSURE_RANGE;
    const moving = shooter.speed > 8.6; // [10.0] flat-out with the ball (scaled with PACE_TUNING)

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
    if (shooter.trait === 'snajper') sigma *= TRAIT_TUNING.SNAJPER_ERR_MULT; // cechy gwiazd (traits.js)
    if (shooter.legend) sigma *= LEGEND_TUNING.SHOT_ERR_MULT;
    if (chip) sigma *= 0.8;
    if (finesse) sigma *= FS.FINESSE_ERR_MULT;
    const SW = SWEET_SPOT_TUNING;
    if (perfect) sigma *= SW.ERR_MULT; // IDEALNIE: released in the sweet spot (shotSweetSpot.js)

    const wantedZ = finesse
      ? (Math.sign(targetZ) || 1) * clamp(Math.abs(targetZ), FS.FINESSE_Z_MIN, FS.FINESSE_Z_MAX)
      : clamp(targetZ, -3.4, 3.4);
    const aimZ = wantedZ + gaussianRand() * sigma;

    // Pace
    let hSpeed = (S.SPEED_MIN + (S.SPEED_MAX - S.SPEED_MIN) * p) * (0.93 + shoNorm * S.SHO_SPEED_SPREAD);
    if (chip) hSpeed = clamp(10 + distToGoal * 0.55, 13, 19);
    else if (perfect) hSpeed *= SW.SPEED_MULT;
    if (this.amp) hSpeed *= AMP.SHOT;
    if (shooter.legend && !chip && !finesse) hSpeed *= LEGEND_TUNING.SHOT_SPEED_MULT; // (the hardest shot in the game)

    // Finesse curl for placed shots aimed at a side: launched outside the target, bends back in
    let curve = 0;
    let curveRise = 0; // a finesse shot bends late
    let curlOffset = 0;
    const T0 = distToGoal / Math.max(8, hSpeed * 0.96);
    if (finesse) {
      // deliberate curler: launched outside the post, it bends back in late into the corner (aim refined below)
      const amount = FS.FINESSE_CURVE * (0.8 + shoNorm * 0.3);
      const dirX = Math.sign(goalX - shooter.pos.x) || 1;
      ({ curve, curveRise } = lateCurl(Math.sign(wantedZ) * dirX * amount, hSpeed));
      // a curl that grows: offset = a(start) T^2 / 2 + rise T^3 / 6
      curlOffset = Math.sign(wantedZ) * ((Math.abs(curve) * T0 * T0) / 2 + (curveRise * T0 * T0 * T0) / 6);
    } else if (!chip && p < S.FINESSE_MAX_POWER && Math.abs(wantedZ) > 1.3) {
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
    } else if (finesse) {
      ty = FS.FINESSE_HEIGHT + p * FS.FINESSE_HEIGHT_POWER + gaussianRand() * FS.FINESSE_HEIGHT_ERR * (perfect ? SW.HEIGHT_ERR_MULT : 1);
    } else {
      ty = S.HEIGHT_LOW + p * S.HEIGHT_POWER_LIFT + gaussianRand() * S.HEIGHT_ERR * (0.6 + p) * (perfect ? SW.HEIGHT_ERR_MULT : 1);
      if (p > S.OVERCHARGE_FROM) {
        ty += ((p - S.OVERCHARGE_FROM) / (1 - S.OVERCHARGE_FROM)) * S.OVERCHARGE_LIFT * (0.4 + Math.random() * 0.9);
      }
    }
    ty = Math.max(BALL_RADIUS, ty);
    // Topspin dip on curlers & driven sweet-spot strikes; backspin float on chips!
    let topSpin = 0;
    if (chip) {
      topSpin = -3.0;
    } else if (finesse) {
      topSpin = 3.2 + shoNorm * 1.4;
    } else if (perfect || p > 0.52) {
      topSpin = (perfect ? 3.0 : 1.8) * clamp(p, 0.5, 1.0);
    }

    const flightT = Math.max(0.12, (dist - 0.85) / (hSpeed * 0.95));
    const y0 = Math.max(BALL_RADIUS, this.ball.pos.y);
    // Compensate initial lift gently for topspin dip so driven strikes arc smoothly and dip under the bar
    const effG = GRAVITY - (topSpin > 0 ? topSpin * 0.68 : 0);
    let vy = clamp((ty - y0 - 0.5 * effG * flightT * flightT) / flightT, -3.0, 14.0);

    let vx = nx * hSpeed;
    let vz = nz * hSpeed;

    if (finesse) {
      // Aim the curler on its full predicted flight (drag, topspin dip, decaying curl): nudge the launch line and
      // the lift until it crosses the goal line at (aimZ, ty)
      let lz = launchZ;
      for (let it = 0; it < 6; it++) {
        const ddx = goalX - shooter.pos.x;
        const ddz = lz - shooter.pos.z;
        const dd = Math.hypot(ddx, ddz) || 1;
        vx = (ddx / dd) * hSpeed;
        vz = (ddz / dd) * hSpeed;
        const probe = {
          pos: { x: shooter.pos.x + (ddx / dd) * 0.85, y: y0, z: shooter.pos.z + (ddz / dd) * 0.85 },
          vel: { x: vx, y: vy, z: vz },
          curve,
          curveRise,
          topSpin,
        };
        const c = predictBallCrossing(probe, goalX, 3.0);
        if (!c) break;
        lz -= c.z - aimZ;
        vy = clamp(vy + (ty - c.y) / Math.max(0.15, c.t), -3.0, 14.0);
      }
    }

    if (userChip) {
      // Human chip: the charge sets the apex; the pace is solved so the ball drops through CHIP_GOAL_Y at
      // the goal line (effective gravity reduced slightly by backspin float). Length error grows with range.
      const g = Math.max(16, -GRAVITY + topSpin * 0.55);
      const apex = FS.CHIP_APEX_MIN + (FS.CHIP_APEX_MAX - FS.CHIP_APEX_MIN) * charge;
      const vy0 = Math.sqrt(2 * g * Math.max(0.6, apex - y0));
      const yGoal = clamp(FS.CHIP_GOAL_Y + gaussianRand() * FS.CHIP_Y_ERR, 0.6, apex - 0.3);
      const tDown = (vy0 + Math.sqrt(Math.max(0, vy0 * vy0 - 2 * g * (yGoal - y0)))) / g;
      const run = Math.max(2, dist - 0.85);
      let hs = (run * AIR_DRAG) / Math.max(1e-3, 1 - Math.exp(-AIR_DRAG * tDown));
      const lenErr = FS.CHIP_LEN_ERR + FS.CHIP_LEN_ERR_DIST * (distToGoal / 10);
      hs *= 1 + gaussianRand() * lenErr * (1.15 - shoNorm * 0.3);
      if (charge > FS.CHIP_OVERCHARGE_FROM) {
        hs *= 1 + ((charge - FS.CHIP_OVERCHARGE_FROM) / (1 - FS.CHIP_OVERCHARGE_FROM)) * FS.CHIP_OVERCHARGE_LEN;
      }
      vx = nx * hs;
      vz = nz * hs;
      vy = vy0;
    }

    shooter.hasBall = false;
    shooter.gkHoldTimer = 0;
    this._passChain.n = 0; // the move ends in a shot
    shooter.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    shooter.animState = 'kick';
    setKickVisual(shooter, kickKind, p);
    shooter.yaw = yawFromDir(vx, vz, shooter.yaw);

    launchBall(this.ball, shooter, vx, vy, vz, {
      isShot: true,
      passTargetId: null,
      pickupCooldown: 0.25,
      curve,
      curveRise,
      topSpin,
      shotPower: p,
    });
    // keepers read a deliberate curler a little late (ai.js readIncomingThreat curve read)
    this.ball.finesseSeq = finesse ? this.ball.shotSeq : -1;
    // BRAMKARZ SIĘ UCZY: a human's finish is filed; the ball carries how familiar it already was
    if (!ai) learnShot(this, shooter, { targetZ: wantedZ, chip, finesse, power: p, goalX });
    else this.ball.learnSeq = -1;
    // ROZWAŁKA: the team's super shot if its meter is full, else a little help onto a gap in the wall
    if (this.mayhem) mayhemOnShot(this, shooter, { ai, chip, power: p });
    this._shotBlockOnLaunch(shooter, chip); // OFIARNY BLOK: a tackle on in its way becomes the block

    // Update match stats: shots & shots on target (full trajectory prediction incl. curl & dip)
    this.stats.shots[shooter.team] += 1;
    const cross = predictBallCrossing(this.ball, goalX, 3.0);
    if (cross && Math.abs(cross.z) <= PITCH.GOAL_HALF_WIDTH - 0.05 && cross.y <= PITCH.GOAL_HEIGHT) {
      this.stats.onTarget[shooter.team] += 1;
    }

    // Impact: every real strike freezes for a frame or three and shakes the camera, growing with the kick
    // power (a tap or a chip stays instant); without it the ball just appears in front of the boot
    const F = FEEL_TUNING;
    if (p >= F.SHOT_FEEL_FROM && !chip) {
      const u = clamp((p - F.SHOT_FEEL_FROM) / (S.HIT_STOP_POWER - F.SHOT_FEEL_FROM), 0, 1);
      const k = u * u * (3 - 2 * u) * (this.isHumanTeam(shooter.team) && !ai ? 1 : F.SHOT_FEEL_AI);
      this._hitStop(F.HIT_STOP_SHOT_MIN + (F.HIT_STOP_SHOT_MAX - F.HIT_STOP_SHOT_MIN) * k);
      this._requestShake(F.SHAKE_SHOT_MIN + (F.SHAKE_SHOT_MAX - F.SHAKE_SHOT_MIN) * k);
    }

    this._emitEvent({
      type: 'shot',
      kind: chip ? 'chip' : curve ? 'finesse' : 'shot',
      style: chip ? 'chip' : finesse ? 'finesse' : 'normal', // human shot style (finesse = Shift / RB)
      perfect: Boolean(perfect && !chip), // IDEALNIE: released in the sweet spot (HUD flash + chime)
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

  _executeClearance(player, dirX, dirZ, opts = {}) {
    if (!player) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    // a keeper hoofing it out of his hands is a punt, everybody else a big clearance (kickWind.js);
    // opts.feet: the keeper with the ball at his feet (a back pass) kicks it like an outfielder
    const kickKind = player.isGK && player.hasBall && !player.keeperUp && !opts.feet ? 'punt' : 'clear';
    const windSpec = {
      kind: kickKind,
      power: 0.9,
      dur: kickKind === 'punt' ? KICK_WIND_TUNING.GK_PUNT : KICK_WIND_TUNING.CLEAR,
      faceYaw: yawFromDir(nx, nz, player.yaw),
    };
    if (windKick(this, player, '_executeClearance', [player, dirX, dirZ, opts], windSpec)) return;
    player.hasBall = false;
    player.gkHoldTimer = 0;
    player.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    player.animState = 'kick';
    setKickVisual(player, kickKind, 0.9);
    player.yaw = yawFromDir(nx, nz, player.yaw);

    this._passChain.n = 0; // hoofed away: whatever move there was is over
    launchBall(this.ball, player, nx * 24, 9.2, nz * 24, {
      isShot: false,
      passTargetId: null,
      pickupCooldown: 0.25,
      startOffset: kickKind === 'punt' ? handsReleaseFwd(kickKind) : 0.85,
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

  /**
   * OFIARNY BLOK: he throws himself into the shot's way (tackleKind 'block'; the pose: playerMesh.js
   * TACKLES.block), towards the point (toX, toZ) of its line.
   */
  _startBlock(p, toX, toZ) {
    const B = BLOCK_TUNING;
    const ball = this.ball;
    const dx = toX - p.pos.x;
    const dz = toZ - p.pos.z;
    const d = Math.hypot(dx, dz);
    const sp = Math.min(B.SPEED, d * 5.5); // (no farther than the line)
    p.vel.x = d > 0.05 ? (dx / d) * sp : 0;
    p.vel.z = d > 0.05 ? (dz / d) * sp : 0;
    p.yaw = yawFromDir(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z, p.yaw); // he faces the strike
    p.tackleKind = 'block';
    p.tackleTimer = B.DURATION;
    p.tackleCooldown = B.COOLDOWN;
    p.blockDone = false;
    p.passTurn = null;
    p.animState = 'tackle';
    p.stamina = clamp(p.stamina - B.STAMINA, 0, 1);
    this._emitEvent({ type: 'tackle', team: p.team, success: false, slide: false, tackleKind: 'block', playerId: p.id, pos: { ...p.pos } });
  }

  /** Where the shot's line passes him: { x, z, along (u ahead of the ball), lateral, sp } (null: the ball is not going anywhere). */
  _shotLinePoint(p) {
    const ball = this.ball;
    const sp = Math.hypot(ball.vel.x, ball.vel.z);
    if (sp < 1) return null;
    const ux = ball.vel.x / sp;
    const uz = ball.vel.z / sp;
    const rx = p.pos.x - ball.pos.x;
    const rz = p.pos.z - ball.pos.z;
    const along = rx * ux + rz * uz;
    return { x: ball.pos.x + ux * along, z: ball.pos.z + uz * along, along, lateral: Math.abs(rx * uz - rz * ux), sp };
  }

  /** D / A with a rival's shot on its way past him: the block, not the tackle. True = he went for it. */
  _tryShotBlock(p) {
    const B = BLOCK_TUNING;
    const ball = this.ball;
    if (p.isGK || ball.ownerId || !ball.shotInFlight || ball.shotTeam === p.team || ball.superShot || ball.hyperShot) return false;
    const pt = this._shotLinePoint(p);
    if (!pt || pt.sp < B.MIN_SPEED || pt.along < -0.4 || pt.along > B.FLIGHT_RANGE || pt.lateral > B.FLIGHT_LANE) return false;
    this._startBlock(p, pt.x, pt.z);
    return true;
  }

  /**
   * A shot has just left the boot. A rival's tackle already on, within BLOCK_TUNING.RANGE of the shooter and in
   * the shot's way, becomes the block (the human: D / A as the strike comes); the computer's man nearest the
   * shooter in its way (up to AI_RANGE down its line) throws himself at it now and then (AI_CHANCE by level).
   */
  _shotBlockOnLaunch(shooter, chip = false) {
    const B = BLOCK_TUNING;
    const ball = this.ball;
    if (chip || this.phase !== 'playing' || this.shootout || this.setPiece || ball.superShot || ball.hyperShot) return;
    let ai = null;
    let aiD = Infinity;
    for (const q of this.players) {
      if (q.team === shooter.team || q.isGK || q.stunTimer > 0 || q.scripted || q.aerial || q.mayhemGiant) continue;
      const d = Math.hypot(q.pos.x - shooter.pos.x, q.pos.z - shooter.pos.z);
      const pt = this._shotLinePoint(q);
      if (!pt || pt.along < 0.2 || pt.lateral > B.AI_LANE) continue;
      if (q.tackleTimer > 0) {
        if (d <= B.RANGE && pt.lateral <= B.LANE && q.tackleKind !== 'block') {
          q.tackleKind = 'block';
          q.tackleTimer = Math.max(q.tackleTimer, B.DURATION * 0.6);
          q.blockDone = false;
        }
        continue;
      }
      if (this.isControlledId(q.id) || q.tackleCooldown > 0 || q.hasBall) continue;
      if (pt.along <= B.AI_RANGE && d < aiD) {
        aiD = d;
        ai = q;
      }
    }
    if (ai && Math.random() < (B.AI_CHANCE[this.difficultyKey] ?? B.AI_CHANCE.normal)) {
      const pt = this._shotLinePoint(ai);
      this._startBlock(ai, pt.x, pt.z);
    }
  }

  /**
   * OFIARNY BLOK: a rival's shot meets a man thrown into its way. Square on him it drops back out the way it
   * came ('solid') or loops up ('loop'); off the edge of his reach it may go on goalwards on a new line
   * ('glance': still the shot, a new one for the keeper, who may already be going the other way). A clean
   * block lifts the stands ('shot_block', momentum.js). True = the ball is gone off him.
   */
  _resolveShotBlock() {
    const B = BLOCK_TUNING;
    const ball = this.ball;
    if (ball.ownerId || !ball.shotInFlight || ball.superShot || ball.hyperShot || ball.pos.y > B.HEIGHT) return false;
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    if (speed < B.MIN_SPEED) return false;
    let hit = null;
    let hitD = Infinity;
    for (const p of this.players) {
      if (p.team === ball.shotTeam || p.isGK || p.tackleKind !== 'block' || !(p.tackleTimer > 0) || p.blockDone || p.stunTimer > 0) continue;
      const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      if (d <= B.REACH && d < hitD) {
        hitD = d;
        hit = p;
      }
    }
    if (!hit) return false;
    const ux = ball.vel.x / speed;
    const uz = ball.vel.z / speed;
    // how square on him it is: how far its line passes from him (not how far the ball is right now)
    const off = Math.abs((hit.pos.x - ball.pos.x) * uz - (hit.pos.z - ball.pos.z) * ux);
    const edge = clamp(off / B.REACH, 0, 1);
    const glanceP = B.GLANCE_BASE + B.GLANCE_EDGE * edge * edge;
    const roll = Math.random();
    const outcome = roll < glanceP ? 'glance' : roll < glanceP + B.LOOP_P ? 'loop' : 'solid';
    // (which side of him it struck: it comes off that way)
    const side = Math.sign((ball.pos.x - hit.pos.x) * uz - (ball.pos.z - hit.pos.z) * ux) || (Math.random() < 0.5 ? -1 : 1);
    let ang;
    let out;
    let vy;
    let curve = 0;
    if (outcome === 'glance') {
      ang = -side * (0.22 + Math.random() * 0.4);
      out = speed * (0.55 + Math.random() * 0.17);
      vy = clamp(ball.vel.y * 0.4 + 1.5 + Math.random() * 3.5, 1, 6.5);
      curve = side * (2 + Math.random() * 3);
    } else if (outcome === 'loop') {
      ang = Math.PI + (Math.random() - 0.5) * 2.4;
      out = 3 + Math.random() * 4;
      vy = 8 + Math.random() * 3.5;
    } else {
      ang = Math.PI - side * (0.25 + Math.random() * 0.7);
      out = clamp(speed * (0.22 + Math.random() * 0.14), 5, 12);
      vy = 2.4 + Math.random() * 2.6;
    }
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    setBallTouch(ball, hit);
    ball.vel.x = (ux * c - uz * sn) * out;
    ball.vel.z = (ux * sn + uz * c) * out;
    ball.vel.y = vy;
    ball.curve = curve;
    ball.curveRise = 0;
    ball.topSpin = outcome === 'glance' ? 0 : -1.2;
    ball.flightSeq = (ball.flightSeq || 0) + 1;
    ball.landCheck = 0;
    ball.passTargetId = null;
    ball.pickupCooldown = 0.24;
    ball.pickupIgnoreId = hit.id;
    ball.nearMissReported = false;
    ball.finesseSeq = -1;
    ball.aerialShot = null;
    if (outcome === 'glance') {
      ball.shotSeq = (ball.shotSeq || 0) + 1; // (still the shooter's shot: a new one for the keeper to read)
    } else {
      ball.shotInFlight = false;
      ball.shotTeam = null;
    }
    hit.blockDone = true;
    hit.tackleTimer = Math.min(hit.tackleTimer, 0.2);
    hit.vel.x = hit.vel.x * 0.4 + ux * 1.8; // (it knocks him back)
    hit.vel.z = hit.vel.z * 0.4 + uz * 1.8;
    this._hitStop(FEEL_TUNING.HIT_STOP_BLOCK * 1.4);
    this._requestShake(FEEL_TUNING.SHAKE_BLOCK * 1.3);
    const pos = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    this._emitEvent({ type: 'kick', kind: 'block', block: true, team: hit.team, power: clamp(speed / 36, 0.45, 0.85), playerId: hit.id, pos });
    if (this.amp) ampOnBlock(this, hit); // AMP FUTBOL: it may have found a crutch
    this._emitEvent({
      type: 'shot_block',
      team: hit.team,
      playerId: hit.id,
      outcome,
      clean: outcome !== 'glance',
      human: this.isControlledId(hit.id),
      speed,
      pos,
    });
    return true;
  }

  _executeTackle(player, dirX, dirZ, cooldown = null, kind = null) {
    if (!player || player.tackleCooldown > 0 || player.tackleTimer > 0) return;
    // Distinct mechanics & silhouettes: 'slide' (sweeping long-reach slide) vs 'poke' (rapid standing stab)
    let resolvedKind =
      kind || (Math.hypot(this.ball.pos.x - player.pos.x, this.ball.pos.z - player.pos.z) > 2.25 ? 'slide' : 'poke');
    if (this.amp && resolvedKind === 'slide') resolvedKind = 'poke'; // AMP FUTBOL: no slide tackles
    // BLIND FUTBOL: no slide tackles (a standing poke), and none without "VOY!"
    if (this.blind) {
      if (resolvedKind === 'slide') resolvedKind = 'poke';
      blindOnTackle(this, player);
    }
    player.tackleKind = resolvedKind;
    markDuelTackle(player); // OBRONA JAKO POJEDYNEK: pressed in the moment the ball ran off the foot
    const isSlide = resolvedKind === 'slide';
    const TT = TACKLE_TUNING;

    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-4 ? dirX / len : Math.sin(player.yaw);
    const nz = len > 1e-4 ? dirZ / len : Math.cos(player.yaw);

    const baseLunge = PACE_TUNING.LUNGE_SPEED + clamp((player.stats.def - 60) / 35, 0, 1) * PACE_TUNING.LUNGE_SPEED_DEF;
    const lungeSpeed = baseLunge * (isSlide ? TT.SLIDE_SPEED_MULT : TT.POKE_SPEED_MULT) * (player.paceMult || 1);
    player.vel.x = nx * lungeSpeed;
    player.vel.z = nz * lungeSpeed;
    player.yaw = yawFromDir(nx, nz, player.yaw);
    player.tackleTimer = isSlide ? TT.SLIDE_DURATION : TT.POKE_DURATION;
    if (isSlide) {
      // slides in a row (fouls.js checkTackleFoul: the referee is quicker to whistle the next one)
      player.slideSeries = player.slideSeriesT > 0 ? (player.slideSeries || 0) + 1 : 0;
      player.slideSeriesT = FOUL_TUNING.SERIES_SEC;
    }
    player.tackleCooldown = cooldown != null ? cooldown : isSlide ? TT.SLIDE_COOLDOWN : TT.POKE_COOLDOWN;
    player.animState = 'tackle';
    player.stamina = clamp(player.stamina - (isSlide ? TT.SLIDE_STAMINA : TT.POKE_STAMINA), 0, 1);
    // KĘPKI MURAWY (divots.js): the slide may tear a tuft of turf out (after the tackle's own event, below)
    const divot = isSlide && !FROST_SURFACE.on ? tearDivot(this, player, nx, nz) : null;

    this._emitEvent({
      type: 'tackle',
      team: player.team,
      success: false,
      slide: isSlide,
      tackleKind: resolvedKind,
      playerId: player.id,
      pos: { ...player.pos },
    });
    if (divot) this._emitEvent(divot);
  }

  /**
   * WYJŚCIE BRAMKARZA NA ŻĄDANIE: W / Y pressed while a rival outfielder has the ball starts a hold; held past
   * GK_TUNING.CALL_HOLD_SEC it calls the keeper off his line (ai.js reads _keeperCallOn) for as long as it is held,
   * let go sooner it was the switch: returns true on that release (the caller switches).
   */
  _stepKeeperCall(team, owner, rivalOnBall, inp, actions, dt) {
    const key = this.controlledIds[team];
    let c = this._gkCalls.get(key);
    if (!c) {
      c = { team, down: false, t: 0, tap: false, on: false, step: -1 };
      this._gkCalls.set(key, c);
    }
    if (actions.throughPressed && rivalOnBall) {
      c.down = true;
      c.t = 0;
      c.tap = true;
    }
    let tapSwitch = false;
    if (c.down) {
      if (inp.isThroughHeld?.()) c.t += dt;
      else {
        c.down = false;
        tapSwitch = c.tap && c.t < GK_TUNING.CALL_HOLD_SEC && rivalOnBall;
        c.tap = false;
      }
    }
    const gk = this.players.find((p) => p.team === team && p.isGK && !p.sentOff && !p.hidden);
    const near =
      rivalOnBall && gk && Math.hypot(owner.pos.x - teamOwnGoalX(team), owner.pos.z) < GK_TUNING.CALL_MAX_DIST && !gk.keeperUp;
    c.on = Boolean(c.down && c.t >= GK_TUNING.CALL_HOLD_SEC && near);
    if (c.down && c.t >= GK_TUNING.CALL_HOLD_SEC) c.tap = false; // held: the call, never the switch
    c.step = this._ctlStep;
    return tapSwitch;
  }

  /** The rival outfielder on the ball (against this team), or null. */
  _rivalCarrier(team) {
    const o = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    return o && o.team !== team && !o.isGK ? o : null;
  }

  /** Is a human of this team holding the keeper's call this step (_stepKeeperCall)? */
  _keeperCallOn(team) {
    for (const c of this._gkCalls.values()) if (c.team === team && c.on && c.step === this._ctlStep) return true;
    return false;
  }

  _handleUserControls(dt, actions, team = 'red') {
    const inp = this.getInput(team);
    const ch = this._charge[team];
    const controlled = this.players.find((p) => p.id === this.controlledIds[team]);
    if (!controlled || !inp) return;
    if (ch.fakeLock && !inp.isShootHeld()) ch.fakeLock = false; // ZAMACH-ZMYŁKA: shoot let go after the fake
    stepKlepkaHold(this, team, inp, dt); // RĘCZNA KLEPKA: pass held a moment longer (klepkaCall.js)
    // Super shot / super tackle owns the input while aiming / during its cinematic
    if (this.userControlLocks[team]) {
      this.passTargetIds[team] = null;
      return;
    }

    const move = mayhemStick(this, team, inp.getMoveVector());
    const sprinting = inp.isSprinting();
    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    // a rival outfielder on the ball: W / Y is the keeper's call when held, the switch when tapped (on release)
    const rivalOnBall = Boolean(owner && owner.team !== team && !owner.isGK);
    const tapSwitch = this._stepKeeperCall(team, owner, rivalOnBall, inp, actions, dt);
    // PODWOJENIE: ZASTAW held while a rival has the ball calls the nearest team-mate in (ai.js CASE 4)
    if (rivalOnBall && inp.isShieldHeld?.()) this._helpCallStep[team] = this._ctlStep;

    // Q / Tab always manually switches controlled outfielder
    if (actions.switchPressed || tapSwitch) {
      this.switchPlayer(team);
    }

    // Re-fetch controlled in case Q switched it
    let active = this.players.find((p) => p.id === this.controlledIds[team]);
    if (!active) return;

    // ZAMACH: his strike is winding up (kickWind.js moves him); the ring stays on the committed receiver
    if (active.kickWind) {
      this.passTargetIds[team] = active.kickWind.targetId ?? null;
      return;
    }

    // Auto-release GK control once he no longer has the ball and isn't receiving a friendly pass,
    // so AI shot-stopping takes over immediately on defense!
    const gkReceiving =
      active.isGK &&
      !active.hasBall &&
      this.ball.ownerId === null &&
      this.ball.passTargetId === active.id &&
      this.ball.lastTouchTeam === team;
    if (active.isGK && !active.hasBall && !gkReceiving) {
      this._switchToNearest(team);
      active = this.players.find((p) => p.id === this.controlledIds[team]);
      if (!active) return;
    }

    // Stale stick: the direction that was already held when control jumped to this player. It counts as
    // "not meant for him" until the stick is let go or moves to another direction (CONTROL_TUNING).
    const track = this._controlTrack(team);
    if (track.fresh) {
      track.fresh = false;
      track.stale = move.active ? { x: move.x, z: move.z } : null;
    } else if (
      track.stale &&
      !(move.active && move.x * track.stale.x + move.z * track.stale.z >= CONTROL_TUNING.STALE_STICK_COS)
    ) {
      track.stale = null;
    }
    if (this.firstTouch) stepTouchStick(track, move, dt); // PRZYJĘCIE KIERUNKOWE: since when he points there
    // Tackle pressed a moment too early (still stumbling, or the last tackle's cooldown not quite over):
    // remembered for TACKLE_BUFFER_SEC and played the instant he can, instead of being swallowed
    if (track.tackle) {
      track.tackle.t -= dt;
      if (track.tackle.t <= 0 || track.tackle.id !== active.id || active.hasBall) track.tackle = null;
    }

    // Live pass target computation for visual ring when team has possession
    const myTeammates = this.players.filter((p) => p.team === team);
    const oppPlayers = this.players.filter((p) => p.team !== team);
    const favorId = active.hasBall ? this._oneTwoRunnerId(active) : null; // klepka: the return pass
    // ...with the stick left alone, pass simply gives it back to the runner (klepkaCall.js)
    const klepkaRunner = favorId && !move.active ? myTeammates.find((p) => p.id === favorId) || null : null;
    // the ringed man: he keeps the ring (and gets the pass, whichever pass button it is) unless another
    // team-mate is clearly nearer the aim (PASS_AIM_TUNING.STICKY)
    let ringId = this.passTargetIds[team];
    if (active.hasBall) {
      const aimX = move.active ? move.x : Math.sin(active.yaw);
      const aimZ = move.active ? move.z : Math.cos(active.yaw);
      const target = findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
        allowGK: !active.isGK,
      });
      ringId = klepkaRunner ? klepkaRunner.id : target ? target.id : null;
      this.passTargetIds[team] = ringId;
    } else {
      ringId = null;
      this.passTargetIds[team] = null;
    }

    // GK cradling ball in hands after a catch/save: tick timer, allow gentle step/aim,
    // press Pass/Through/Lob/Shoot to distribute; when timer expires he drops it to his feet to play normally!
    if (active.isGK && active.hasBall && active.gkHoldTimer > 0) {
      // caught it in the air: he lands with it and gets up first
      if (stepGoalkeeperCatchFall(active, dt)) return;
      active.gkHoldTimer = Math.max(0, active.gkHoldTimer - dt);
      active.gkPose = active.gkHoldTimer > 0 ? 'hold' : null;
      if (actions.passPressed || actions.throughPressed || actions.lobPressed || actions.shootPressed) {
        const aimX = move.active ? move.x : teamAttackDir(team);
        const aimZ = move.active ? move.z : 0;
        const target = findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
          allowGK: false,
          preferForward: true,
        });
        if (actions.lobPressed || actions.shootPressed) {
          this._executeLobPass(active, target, { isGKDistribution: true });
        } else if (actions.throughPressed) {
          this._executeThroughPass(active, target, { accuracy: 0.95 });
        } else {
          this._executeGroundPass(active, target, { isGKDistribution: true });
        }
        return;
      }
      if (move.active) {
        movePlayerToward(active, active.pos.x + move.x * 3.5, active.pos.z + move.z * 3.5, dt, {
          sprint: false,
          speedMult: 0.62,
          arrivalRadius: 0.1,
          isControlled: true,
        });
      } else {
        const brake = Math.exp(-14 * dt);
        active.vel.x *= brake;
        active.vel.z *= brake;
        active.pos.x += active.vel.x * dt;
        active.pos.z += active.vel.z * dt;
        active.speed = Math.hypot(active.vel.x, active.vel.z);
        active.animState = active.speed < 0.4 ? 'idle' : 'run';
      }
      return;
    }

    // In the air for a header / diving header (aerials.js): the jump carries him
    if (active.aerial) {
      this._resetShotCharge(team);
      return;
    }

    // Handle active player movement (unless mid-tackle or stunned)
    if (active.stunTimer > 0) {
      active.vel.x *= Math.exp(-8 * dt);
      active.vel.z *= Math.exp(-8 * dt);
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      active.speed = Math.hypot(active.vel.x, active.vel.z);
      active.animState = 'idle';
      this._resetShotCharge(team);
      if (!active.hasBall && (actions.shootPressed || actions.lobPressed)) {
        track.tackle = { id: active.id, slide: Boolean(actions.lobPressed), t: CONTROL_TUNING.TACKLE_BUFFER_SEC };
      }
      return;
    }

    if (active.tackleTimer > 0) {
      active.pos.x += active.vel.x * dt;
      active.pos.z += active.vel.z * dt;
      const decay = active.tackleKind === 'poke' ? TACKLE_TUNING.POKE_DECAY : TACKLE_TUNING.SLIDE_DECAY;
      active.vel.x *= Math.exp(-decay * dt);
      active.vel.z *= Math.exp(-decay * dt);
      active.speed = Math.hypot(active.vel.x, active.vel.z);
      active.animState = 'tackle';
      return;
    }

    // Turning onto a pass with the ball (_stepPassTurns moves him and plays it)
    if (active.passTurn) {
      this._resetShotCharge(team);
      return;
    }

    // A team-mate's pass is on its way to him (control switched to him when it was struck)
    const receiving =
      !active.hasBall && this.ball.ownerId === null && this.ball.passTargetId === active.id && this.ball.lastTouchTeam === team;

    // Queued one-touch action: it waits for the pass it was pressed for, however far that still has to
    // travel, and is dropped the moment that pass is no longer his (cut out, taken by somebody else, out of
    // play) or after FIRST_TOUCH_BUFFER_SEC at the latest
    let ftBuf = this._firstTouchBuffers[team];
    if (ftBuf) {
      ftBuf.timer -= dt;
      const bufInvalid =
        ftBuf.timer <= 0 ||
        ftBuf.playerId !== active.id ||
        !(active.hasBall || receiving || (ftBuf.loose && this.ball.ownerId === null));
      if (bufInvalid) {
        this._firstTouchBuffers[team] = null;
        ftBuf = null;
      }
    }

    // CONTAIN (hold pass while the opponent has the ball)
    const containTarget =
      !active.hasBall && owner && owner.team !== active.team && inp.isPassHeld?.() ? owner : null;
    active.jockey = Boolean(containTarget);
    // Zwód (R / right-stick flick / touch): a running skill move owns the movement (skillMoves.js)
    // (a rainbow flick keeps running while the ball is in the air: he chases it without having it)
    const skilling =
      (active.hasBall || isRainbowFlying(active)) && updateUserSkillMove(this, active, move, actions, dt, sprinting);
    if (duelOn(this)) stepDuel(this, containTarget ? active : null, containTarget, team, dt); // OBRONA JAKO POJEDYNEK
    // ZASTAWIENIE PIŁKI CIAŁEM (F / held LT·L2 / touch ZASTAW, shielding.js): back to the man, holding it up
    const shielding = !skilling && Boolean(inp.isShieldHeld?.()) && canShield(active);
    active.shield = shielding;
    if (!shielding) active.shieldFromId = null; // (shieldT rests on its own: stepHoldUp)
    if (skilling) {
      // moved by stepSkillMove
    } else if (shielding) {
      stepShield(this, active, move, dt);
    } else if (containTarget) {
      this._containStep(active, containTarget, move, sprinting, dt);
    } else if (receiving) {
      // Receiver assist: he runs onto the pass by himself, the stick takes over on his first touch;
      // ignore a stale stick still held from the pass so it does not pull the stride bias backwards
      const freshMove = track.stale ? { active: false, x: 0, z: 0 } : move;
      this._receiveStep(active, freshMove, sprinting, dt, team);
    } else if (move.active) {
      const stickScale = Number.isFinite(move.magnitude) ? 0.48 + 0.52 * move.magnitude : 1.0;
      movePlayerToward(active, active.pos.x + move.x * 5.0, active.pos.z + move.z * 5.0, dt, {
        sprint: sprinting,
        speedMult: 1.02 * stickScale,
        arrivalRadius: 0.1,
        isControlled: true,
      });
    } else {
      // Stop (a jog on the spot, a sprint takes a stride or two: MOVE_TUNING.BRAKE_*) & face the ball when idle
      brakeRun(active, dt, true);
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
    // OFFENSIVE ACTIONS (when active human player has ball)
    // =========================================================================
    if (active.hasBall) {
      // Execute queued first-touch / one-touch action the instant a pass reaches the controlled player!
      if (ftBuf && ftBuf.playerId === active.id) {
        const buf = ftBuf;
        this._firstTouchBuffers[team] = null;
        const aimX = move.active ? move.x : buf.aimX;
        const aimZ = move.active ? move.z : buf.aimZ;
        if (buf.kind === 'pass') {
          this._resetShotCharge(team);
          const target =
            klepkaRunner ||
            findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId, allowGK: !active.isGK });
          // klepka: the return to the runner goes first-time into his path
          if (target && target.id === favorId) {
            this._playPass('through', active, target, { accuracy: 0.97 }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
            return;
          }
          this._playPass('pass', active, target, { accuracy: 0.97, oneTwo: sprinting && !active.isGK }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
          armKlepkaHold(this, team, active, target);
          return;
        }
        if (buf.kind === 'through') {
          this._resetShotCharge(team);
          const target = findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
            allowGK: false,
            preferForward: true,
          });
          const lofted = Boolean(buf.lofted || inp.isFinesseHeld?.());
          this._playPass('through', active, target, { accuracy: 0.96, lofted }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
          return;
        }
        if (buf.kind === 'lob') {
          this._resetShotCharge(team);
          const target = findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
            allowGK: !active.isGK,
            isLob: true,
          });
          if ((buf.driven || inp.isFinesseHeld?.()) && this._inDrivenCrossZone(active)) {
            // OSTRE WSTRZELENIE first time
            this._playPass('lob', active, this._drivenCrossTarget(active, move), { accuracy: 0.94, driven: true }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
            return;
          }
          this._playPass('lob', active, target, { accuracy: 0.96 }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
          return;
        }
        if (buf.kind === 'shoot') {
          // STRZAŁ Z PIERWSZEJ PIŁKI: no waiting for the bar, the pass's pace goes into it (SHOT_TUNING.FIRST_TIME_*)
          const ftFloor = buf.finesse || inp.isFinesseHeld?.() ? SHOT_TUNING.FIRST_TIME_FINESSE_POWER : SHOT_TUNING.FIRST_TIME_POWER;
          const power = clamp(Math.max(buf.charge || 0.56, ftFloor), 0.35, 0.96);
          const fx = Math.sin(active.yaw);
          const fz = Math.cos(active.yaw);
          const goalX = teamOppGoalX(team);
          const facingZ = fx * teamAttackDir(team) > 0.2 ? active.pos.z + ((goalX - active.pos.x) * fz) / fx : 0;
          const naturalZ = clamp(facingZ, -2.2, 2.2) * 0.7;
          let targetZ = move.active
            ? clamp(move.z * SHOT_TUNING.USER_AIM_Z + naturalZ * 0.2, -3.4, 3.4)
            : naturalZ;
          const finesse = Boolean(buf.finesse || inp.isFinesseHeld?.());
          if (finesse) {
            const side = move.active && Math.abs(move.z) > 0.3 ? Math.sign(move.z) : -(Math.sign(active.pos.z) || 1);
            targetZ = side * SHOT_STYLE_TUNING.FINESSE_TARGET_Z;
          }
          this._resetShotCharge(team);
          this._executeShot(active, targetZ, power, { accuracy: SHOT_TUNING.USER_ACCURACY, finesse, firstTime: true });
          return;
        }
      }

      // ZAMACH-ZMYŁKA: pass pressed early in the shot charge (not a finesse shot): the strike is cancelled,
      // the leg swings through the air and the sole takes the ball aside (skillMoves.js startFakeShot; the
      // blockers / keeper in range may buy it). Shoot must then be let go before it charges again. A later
      // press, a finesse shot, too tired or on cooldown: the pass below.
      if (
        actions.passPressed &&
        ch.charging &&
        ch.time <= SKILL_MOVE_TUNING.FAKE_SHOT_WINDOW &&
        !ch.finesse &&
        !inp.isFinesseHeld?.() &&
        startFakeShot(this, active, move)
      ) {
        this._resetShotCharge(team);
        ch.fakeLock = true;
        return;
      }

      // S / Pad A(X) -> Ground Pass
      if (actions.passPressed) {
        // out of a shot charge: the shoot button still held must not become the receiver's first-time shot
        if (ch.charging) ch.fakeLock = true;
        this._resetShotCharge(team);
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        const target =
          klepkaRunner ||
          findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
            allowGK: !active.isGK,
          });
        // the receiver of a klepka gives it back: into the runner's path
        if (target && target.id === favorId) {
          this._playPass('through', active, target, { accuracy: 0.97 }, PASS_FEEL_TUNING.FIRST_TIME_FACE_DEG);
          return;
        }
        // sprint held while passing = klepka: he runs on for the return (or: pass held a moment, klepkaCall.js)
        this._playPass('pass', active, target, { accuracy: 0.96, oneTwo: sprinting && !active.isGK });
        armKlepkaHold(this, team, active, target);
        return;
      }

      // W / Pad Y(Triangle) -> Through-Ball (Podanie na dobieg). A tap: the assisted lead. Held: the power bar
      // fills (its green window = the assisted lead for the runner), released: played that far ahead of him
      // (PASS_TUNING.THROUGH_*). An input without the held state (an older online client) is always a tap.
      const tc = this._throughCharge[team];
      if (actions.throughPressed && !tc.charging) {
        if (ch.charging) ch.fakeLock = true; // (as the ground pass: no first-time shot from the held button)
        this._resetShotCharge(team);
        tc.charging = true;
        tc.kind = 'through';
        tc.lofted = Boolean(inp.isFinesseHeld?.()); // + Shift / RB / PODKRĘĆ: prostopadła górą
      }
      if (tc.charging && tc.kind !== 'switch') {
        const PT = PASS_TUNING;
        tc.time += dt;
        tc.lofted = tc.lofted || Boolean(inp.isFinesseHeld?.());
        tc.value = clamp((tc.time - PT.THROUGH_TAP_SEC) / PT.THROUGH_CHARGE_SEC, 0, 1);
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        const target = findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
          allowGK: false,
          preferForward: true,
        });
        if (!inp.isThroughHeld?.() || tc.time >= PT.THROUGH_AUTO_RELEASE_SEC) {
          const power = tc.time < PT.THROUGH_TAP_SEC ? null : tc.value;
          const lofted = tc.lofted;
          this._resetShotCharge(team);
          this._playPass('through', active, target, { accuracy: 0.95, lofted, power });
          return;
        }
        tc.sweet = target && tc.value > 0 ? this._throughSweet(active, target, tc.lofted) : null;
        return;
      }

      // Shoot held + A / Pad B (or both together) -> CHIP over the keeper (podcinka); charge = loft
      if (actions.lobPressed && (ch.charging || actions.shootPressed || inp.isShootHeld())) {
        const power = ch.charging ? ch.value : SHOT_STYLE_TUNING.CHIP_DEFAULT_POWER;
        this._resetShotCharge(team);
        this._executeShot(active, this._userChipTargetZ(active, move), power, {
          accuracy: SHOT_TUNING.USER_ACCURACY,
          chip: true,
        });
        return;
      }

      // A / Pad B(Circle) -> Lob / Cross. A tap: the lob. + Shift / RB out wide in the attacking third: OSTRE
      // WSTRZELENIE, low and hard along the goal mouth. Held: the power bar fills and on release it is PRZERZUT,
      // long, flat and fast to the man on the other side (CROSS_TUNING). An input without the held state (an
      // older online client) always plays the lob at once.
      const lobTarget = () => {
        const aimX = move.active ? move.x : Math.sin(active.yaw);
        const aimZ = move.active ? move.z : Math.cos(active.yaw);
        return findBestPassTarget(active, myTeammates, oppPlayers, aimX, aimZ, { favorId, aimed: true, stickyId: ringId,
          allowGK: !active.isGK,
          isLob: true,
        });
      };
      if (actions.lobPressed && !tc.charging) {
        if (ch.charging) ch.fakeLock = true;
        this._resetShotCharge(team);
        if (inp.isFinesseHeld?.() && this._inDrivenCrossZone(active)) {
          this._playPass('lob', active, this._drivenCrossTarget(active, move), { accuracy: 0.95, driven: true });
          return;
        }
        if (typeof inp.isLobHeld !== 'function' || active.isGK) {
          this._playPass('lob', active, lobTarget(), { accuracy: 0.95 });
          return;
        }
        tc.charging = true;
        tc.kind = 'switch';
        tc.lofted = false;
      }
      if (tc.charging && tc.kind === 'switch') {
        const C = CROSS_TUNING;
        tc.time += dt;
        tc.value = clamp((tc.time - C.SWITCH_TAP_SEC) / C.SWITCH_CHARGE_SEC, 0, 1);
        tc.sweet = null;
        if (!inp.isLobHeld() || tc.time >= C.SWITCH_AUTO_RELEASE_SEC) {
          const tap = tc.time < C.SWITCH_TAP_SEC;
          const power = tc.value;
          this._resetShotCharge(team);
          if (tap) this._playPass('lob', active, lobTarget(), { accuracy: 0.95 });
          else this._playPass('lob', active, this._switchTarget(active, move) || lobTarget(), { accuracy: 0.95, switchPower: power });
        }
        return;
      }

      // D / Space / Pad X(Square) -> Charge Shot on hold, release to shoot!
      // (after a fake shot the button still held is not a new shot: fakeLock until it is let go)
      if ((actions.shootPressed || (inp.isShootHeld() && !ch.charging)) && !ch.fakeLock) {
        ch.charging = true;
        ch.time = 0;
        ch.value = 0.08;
        ch.finesse = inp.isFinesseHeld?.() || false; // Shift / RB at the press...
        // pressed the moment a team-mate's pass reached him: a first-time strike (STRZAŁ Z PIERWSZEJ PIŁKI)
        const pc = this._passChain;
        ch.firstTime = Boolean(pc.fromPass && pc.team === team && pc.holdSec <= SHOT_TUNING.FIRST_TIME_LATE_SEC);
      }

      if (ch.charging) {
        ch.time += dt;
        ch.value = clamp(ch.time / MATCH_TIMINGS.SHOT_CHARGE_DURATION, 0.08, 1.0);
        updateSweetSpot(ch, active, inp.isFinesseHeld?.()); // IDEALNY MOMENT STRZAŁU (shotSweetSpot.js)

        // Full charge near the box with a full SUPER meter -> the super shot takes over (human only)
        if (ch.value >= 1 && inp.isShootHeld() && !this.localVersus && !this.mayhem && this.onFullCharge?.(active)) {
          this._resetShotCharge(team);
          return;
        }

        const shouldFire =
          actions.shootReleased ||
          !inp.isShootHeld() ||
          ch.time >= MATCH_TIMINGS.SHOT_AUTO_RELEASE_DURATION;

        if (shouldFire) {
          const fx = Math.sin(active.yaw);
          const fz = Math.cos(active.yaw);
          const goalX = teamOppGoalX(team);
          const facingZ = fx * teamAttackDir(team) > 0.2 ? active.pos.z + ((goalX - active.pos.x) * fz) / fx : 0;
          const naturalZ = clamp(facingZ, -2.2, 2.2) * 0.7;
          let targetZ = move.active
            ? clamp(move.z * SHOT_TUNING.USER_AIM_Z + naturalZ * 0.2, -3.4, 3.4)
            : naturalZ;
          const finesse = Boolean(ch.finesse || inp.isFinesseHeld?.());
          if (finesse) {
            const side = move.active && Math.abs(move.z) > 0.3 ? Math.sign(move.z) : -(Math.sign(active.pos.z) || 1);
            targetZ = side * SHOT_STYLE_TUNING.FINESSE_TARGET_Z;
          }
          // a first-time strike (tapped as the pass arrived): at least FIRST_TIME_POWER, and struck at once
          const firstTime = Boolean(ch.firstTime) && ch.time <= SHOT_TUNING.FIRST_TIME_LATE_SEC + 0.1;
          const ftFloor = finesse ? SHOT_TUNING.FIRST_TIME_FINESSE_POWER : SHOT_TUNING.FIRST_TIME_POWER;
          const power = firstTime ? Math.max(ch.value, ftFloor) : ch.value;
          // released inside the green window (not the auto-release at the end of the bar)
          const perfect = ch.time < MATCH_TIMINGS.SHOT_AUTO_RELEASE_DURATION && isSweetRelease(ch, power);
          this._resetShotCharge(team);
          this._executeShot(active, targetZ, power, { accuracy: SHOT_TUNING.USER_ACCURACY, finesse, perfect, firstTime });
          return;
        }
      }
      return;
    }

    // =========================================================================
    // FIRST-TOUCH BUFFERING (friendly pass travelling toward controlled player)
    // =========================================================================
    // (any distance: a press early in a long pass used to fall through to the defensive buttons below, which
    // switched player or threw a tackle at thin air)
    if (receiving) {
      const aimX = move.active ? move.x : Math.sin(active.yaw);
      const aimZ = move.active ? move.z : Math.cos(active.yaw);
      const bufSec = TACKLE_TUNING.FIRST_TOUCH_BUFFER_SEC;
      // prostopadła górą: a strike pressed early in its long flight is still on when it drops
      const shotBufSec = this.isLoftedThroughTo(active) ? Math.max(bufSec, PASS_TUNING.LOFT_FIRST_TIME_BUF_SEC) : bufSec;
      // PUŚĆ!: zwód tapped just before a ground pass gets to him, a team-mate free on its line behind him ->
      // he opens his legs and lets it run on to that man (letItRun.js; control goes with the ball)
      if (actions.skillPressed && tryLetRun(this, active, team)) {
        this._firstTouchBuffers[team] = null;
        this._resetShotCharge(team);
        return;
      }
      if (actions.shootPressed) markVolleyPress(active); // ZŁOTY WOLEJ: when the strike was pressed (goldenVolley.js)
      if (actions.passPressed) {
        this._firstTouchBuffers[team] = { playerId: active.id, kind: 'pass', aimX, aimZ, timer: bufSec };
        this._resetShotCharge(team);
        return;
      }
      if (actions.throughPressed) {
        this._firstTouchBuffers[team] = {
          playerId: active.id,
          kind: 'through',
          lofted: Boolean(inp.isFinesseHeld?.()),
          aimX,
          aimZ,
          timer: bufSec,
        };
        this._resetShotCharge(team);
        return;
      }
      if (actions.lobPressed) {
        this._firstTouchBuffers[team] = { playerId: active.id, kind: 'lob', driven: Boolean(inp.isFinesseHeld?.()), aimX, aimZ, timer: bufSec };
        this._resetShotCharge(team);
        return;
      }
      // (a shoot still held from a shot charge the passer cancelled is not his strike: fakeLock)
      if (actions.shootPressed || (inp.isShootHeld() && !ch.charging && !ch.fakeLock)) {
        ch.charging = true;
        ch.time = 0;
        ch.value = 0.25;
        ch.finesse = inp.isFinesseHeld?.() || false;
      }
      if (ch.charging) {
        ch.time += dt;
        ch.value = clamp(0.25 + (ch.time / MATCH_TIMINGS.SHOT_CHARGE_DURATION) * 0.75, 0.25, 0.96);
        this._firstTouchBuffers[team] = {
          playerId: active.id,
          kind: 'shoot',
          aimX,
          aimZ,
          stick: move.active, // aerials.js: an aimed header / volley
          charge: ch.value,
          finesse: Boolean(ch.finesse || inp.isFinesseHeld?.()),
          timer: shotBufSec,
        };
        if (actions.shootReleased || !inp.isShootHeld()) {
          // Keep the charged shot queued until the ball arrives at his boot!
          ch.charging = false;
        }
        return;
      }
      return;
    }

    // Lost ball while charging (a shot or a through ball) -> cancel the charge cleanly
    if (ch.charging || this._throughCharge[team].charging) {
      this._resetShotCharge(team);
    }

    // =========================================================================
    // DEFENSIVE ACTIONS (when active player does NOT have ball)
    // =========================================================================
    // ...not while his own rainbow flick is in the air: the buttons wait until he meets it
    if (skilling) return;
    if (actions.passPressed) {
      const nearestId = this._switchToNearest(team);
      // Already the nearest man and a loose ball is about to reach his feet: the press was a pass played a
      // moment too early, not a switch -> queue it like a first-time pass (played when he gets the ball)
      if (
        nearestId === active.id &&
        !owner &&
        Math.hypot(this.ball.pos.x - active.pos.x, this.ball.pos.z - active.pos.z) <= CONTROL_TUNING.EARLY_PASS_DIST
      ) {
        this._firstTouchBuffers[team] = {
          playerId: active.id,
          kind: 'pass',
          loose: true,
          aimX: move.active ? move.x : Math.sin(active.yaw),
          aimZ: move.active ? move.z : Math.cos(active.yaw),
          timer: CONTROL_TUNING.EARLY_PASS_SEC,
        };
      }
      return;
    }
    if (actions.throughPressed) {
      // a rival on the ball: the press may be the keeper's call (_stepKeeperCall decides on release / hold)
      if (!rivalOnBall) this.switchPlayer(team);
      return;
    }

    // D / Space / Pad X(Square) -> Rapid Standing Tackle (poke); A / Pad B(Circle) -> Sweeping Slide Tackle!
    // When SUPER ODBIÓR is charged & in range of the opponent carrier, either button triggers it cleanly!
    // a ball in the air near him (cross, corner, long ball): the press goes for it with the head / a volley
    // OFIARNY BLOK: a rival's shot on its way past him: either button throws him into its way
    if ((actions.shootPressed || actions.lobPressed) && !owner && active.tackleCooldown <= 0 && !(active.tackleTimer > 0) && this._tryShotBlock(active)) {
      track.tackle = null;
      return;
    }
    if ((actions.shootPressed || actions.lobPressed) && !owner) {
      const ax = move.active ? move.x : Math.sin(active.yaw);
      const az = move.active ? move.z : Math.cos(active.yaw);
      if (armAerialIntent(this, active, actions.shootPressed ? 'shoot' : 'pass', ax, az, move.active)) return;
    }
    const tacklePressed = actions.shootPressed || actions.lobPressed;
    if (tacklePressed && active.tackleCooldown > 0) {
      track.tackle = { id: active.id, slide: Boolean(actions.lobPressed), t: CONTROL_TUNING.TACKLE_BUFFER_SEC };
    }
    if ((tacklePressed || track.tackle) && active.tackleCooldown <= 0) {
      // (a fresh press wins over a remembered one)
      const wantSlide = tacklePressed ? Boolean(actions.lobPressed) : track.tackle.slide;
      track.tackle = null;
      if (owner && owner.team !== active.team && !this.localVersus && !this.mayhem && this.onSuperTackle?.(active, owner)) {
        return;
      }
      let dirX = move.active ? move.x : Math.sin(active.yaw);
      let dirZ = move.active ? move.z : Math.cos(active.yaw);

      // Magnetic lunge assist toward ball (or slight lead on moving carrier!) so tackles connect crisply
      // (TERAZ!, duel.js: at where the ball will be when his boot gets there)
      const timed = !wantSlide && active.duelLatch > 0;
      const leadT = wantSlide ? 0.14 : timed ? DUEL.LEAD_BALL : 0.07;
      const toBallX = this.ball.pos.x + this.ball.vel.x * leadT - active.pos.x;
      const toBallZ = this.ball.pos.z + this.ball.vel.z * leadT - active.pos.z;
      const ballDist = Math.hypot(toBallX, toBallZ);
      const assistRange = wantSlide ? 5.6 : 4.6;
      if (ballDist < assistRange && ballDist > 0.1) {
        const bnx = toBallX / ballDist;
        const bnz = toBallZ / ballDist;
        const dot = bnx * dirX + bnz * dirZ;
        if (!move.active || dot > 0.2) {
          dirX = bnx;
          dirZ = bnz;
        }
      }
      this._executeTackle(
        active,
        dirX,
        dirZ,
        wantSlide ? TACKLE_TUNING.SLIDE_COOLDOWN : TACKLE_TUNING.POKE_COOLDOWN,
        wantSlide ? 'slide' : 'poke'
      );
    }
  }

  /**
   * Room for a keeper with the ball in his hands (KEEPER_HANDS_ROOM): a rival (the human one too, the AI
   * already keeps away, ai.js CASE 1b) inside the radius is eased out and loses the part of his run that
   * points at the keeper, so the punt / throw cannot be blocked from point-blank range.
   */
  _keepRivalsOffKeeper(dt) {
    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    if (!owner || !keeperHoldsInHands(owner)) return;
    const R = KEEPER_HANDS_ROOM.RADIUS;
    const maxStep = KEEPER_HANDS_ROOM.PUSH_SPEED * dt;
    for (const p of this.players) {
      if (p.team === owner.team || p.scripted || p.sentOff) continue;
      let dx = p.pos.x - owner.pos.x;
      let dz = p.pos.z - owner.pos.z;
      let d = Math.hypot(dx, dz);
      if (d >= R) continue;
      if (d < 1e-3) {
        // right on top of him: out towards the rival's own end
        dx = -teamAttackDir(p.team);
        dz = 0;
        d = 1;
      }
      const nx = dx / d;
      const nz = dz / d;
      const step = Math.min(R - d, maxStep);
      p.pos.x += nx * step;
      p.pos.z += nz * step;
      const vIn = p.vel.x * nx + p.vel.z * nz;
      if (vIn < 0) {
        p.vel.x -= vIn * nx;
        p.vel.z -= vIn * nz;
        p.speed = Math.hypot(p.vel.x, p.vel.z);
      }
    }
  }

  /**
   * Swept ball-vs-keeper contact for this frame (before the ball is integrated, so a keeper on his line
   * gets first touch before goal detection). Every capsule of his current action (gkSaves.js keeperCapsules:
   * the dive, the boot out, the star's limbs, the body) is tested; the first one the ball meets on its path
   * takes it. Resolves catch / parry / tip / spill / punch / claim.
   */
  _resolveGoalkeeperContacts(dt) {
    const ball = this.ball;
    if (ball.ownerId || ball.superShot || ball.hyperShot) return; // super / hiper shot: the keeper is scripted

    const p0 = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    const p1 = {
      x: ball.pos.x + ball.vel.x * dt,
      y: Math.max(BALL_RADIUS, ball.pos.y + ball.vel.y * dt + 0.5 * GRAVITY * dt * dt),
      z: ball.pos.z + ball.vel.z * dt,
    };

    for (const gk of this.players) {
      // (a keeper up the pitch, keeperUp.js, is an outfielder until he is home)
      if (!gk.isGK || gk.keeperUp || gk.hasBall || gk.gkSaveCooldown > 0) continue;
      if (ball.pickupCooldown > 0 && ball.pickupIgnoreId === gk.id) continue;
      // Hands only inside (or right at the edge of) own penalty area
      const goalX = teamOwnGoalX(gk.team);
      if (Math.abs(gk.pos.x - goalX) > PITCH.PENALTY_DEPTH + 0.5) continue;
      if (Math.abs(ball.pos.x - gk.pos.x) > 4.5 || Math.abs(ball.pos.z - gk.pos.z) > 4.5) continue;

      let best = null;
      for (const cap of keeperCapsules(gk, teamAttackDir(gk.team))) {
        const hit = segmentSegmentDistance(p0, p1, cap.a, cap.b);
        if (hit.dist > cap.r + BALL_RADIUS) continue;
        if (!best || hit.s < best.hit.s) best = { cap, hit };
      }
      if (!best) continue;

      // Own team's pass rolling past the keeper towards a teammate: leave it
      if (ball.lastTouchTeam === gk.team && ball.passTargetId && !ball.shotInFlight) continue;
      // Back-pass rule: a low ball a team-mate played to him is not his to pick up, he takes it with his feet
      // (the free-ball pickup in _resolveBallInteractions); one running into his own net he may still stop
      if (
        ball.lastTouchTeam === gk.team &&
        ball.lastTouchPlayerId !== gk.id &&
        !ball.shotInFlight &&
        ball.pos.y <= 1.2 &&
        !ballBoundForGoal(ball, teamOwnGoalX(gk.team))
      ) {
        continue;
      }

      const { cap, hit } = best;
      const contact = {
        x: p0.x + (p1.x - p0.x) * hit.s,
        y: p0.y + (p1.y - p0.y) * hit.s,
        z: p0.z + (p1.z - p0.z) * hit.s,
      };
      if (this.blind && blindKeeperLeaves(this, gk, contact)) continue; // (outside his area: not his ball)
      this._handleKeeperContact(gk, cap, hit.t, contact);
      return;
    }
  }

  /**
   * The ball meets the keeper. Which part of him it meets decides what he can do with it:
   *   dive capsule (feet -> fingertips): 'body' / 'hands' (along it < 0.8) can hold it, 'fingers' (the last
   *     fifth: full stretch) only parry / tip, and on a thunderbolt a fingertip may not be enough at all;
   *   'leg' (the boot out) and 'limb' (the star's arms / legs): no catch, it comes back off him;
   *   standing / set / block, the star's or the lunge's 'body': gathers most, spills the hardest.
   * The rebound follows the contact: wide off the gloves (along the turf after a low dive), over the bar off a
   * high fingertip, back out off the boot or the body.
   */
  _handleKeeperContact(gk, cap, alongBody, contact) {
    const T = GK_TUNING;
    const F = FEEL_TUNING;
    const ball = this.ball;
    const fwdX = teamAttackDir(gk.team);
    const goalX = -fwdX * PITCH.HALF_LENGTH;
    const norm = gkSkillNorm(gk, this.difficulty);
    const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const towardGoal = (goalX - ball.pos.x) * ball.vel.x > 0;
    const isEnemyShot = Boolean(ball.shotInFlight && ball.shotTeam && ball.shotTeam !== gk.team);
    const dangerous = isEnemyShot || (towardGoal && speed > 15);
    if (this.blind) blindKeeperTouch(this, gk, contact); // BLIND FUTBOL: a foul outside his area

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
    // the contact, for the renderer (playerMesh.js: the gather / claim / reaction after it)
    const recordSave = (res, spec = false) => {
      gk.gkSaveSeq = (gk.gkSaveSeq || 0) + 1;
      gk.gkSaveRes = res;
      gk.gkSaveSpec = Boolean(spec);
      gk.gkSaveY = contact.y;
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
        setKickVisual(gk, 'punch', 0.6);
        recordSave('punch');
        this._requestShake(F.SHAKE_SAVE_CATCH);
        this._emitEvent({ type: 'kick', kind: 'punch', team: gk.team, power: 0.6, playerId: gk.id, pos: { ...ball.pos } });
        return;
      }
      const high = contact.y > 1.9 && !(gk.diveTimer > 0);
      this._giveBallTo(gk, { isGKCatch: true });
      recordSave(high ? 'claim' : 'collect');
      gk.gkSaveCooldown = 0.25;
      return;
    }

    // ---- Shot stopping ----
    if (isEnemyShot) this.stats.saves[gk.team] += 1;
    const diving = cap.kind === 'dive';
    const part = diving ? (alongBody > 0.8 ? 'fingers' : alongBody > 0.55 ? 'hands' : 'body') : cap.kind;
    const fingertip = part === 'fingers';
    const style = gk.diveTimer > 0 ? gk.gkSaveKind || (diving ? 'side' : null) : null;
    const offFeet = cap.kind === 'leg' || cap.kind === 'limb'; // the boot / the star's limbs: no catch

    // Rare howler: squirms through the gloves
    if (speed > 26 && cap.kind !== 'smother' && !offFeet && Math.random() < T.HOWLER_CHANCE * (1.3 - norm)) {
      ball.vel.x *= 0.7;
      ball.vel.z *= 0.7;
      ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 0.8;
      ball.curve = 0;
      gk.gkSaveCooldown = 0.7;
      if (isEnemyShot) this.stats.saves[gk.team] -= 1;
      return;
    }
    // A fingertip at full stretch on a thunderbolt: not always enough, it carries on, nudged toward the post
    if (
      fingertip &&
      speed > T.FINGERTIP_BEAT_FROM &&
      Math.random() < T.FINGERTIP_BEAT * clamp((speed - T.FINGERTIP_BEAT_FROM) / 14, 0, 1) * (1.15 - norm)
    ) {
      const away = Math.sign(contact.z - gk.pos.z) || gk.diveDir || 1;
      ball.vel.x *= 0.82;
      ball.vel.z = ball.vel.z * 0.8 + away * (1 + Math.random() * 1.6);
      ball.vel.y += 0.5 + Math.random() * 0.9;
      ball.curve = 0;
      gk.gkSaveCooldown = 0.6;
      if (isEnemyShot) this.stats.saves[gk.team] -= 1;
      recordSave('touch', true);
      this._requestShake(F.SHAKE_SAVE_DIVE * 0.6);
      return;
    }

    let catchP = clamp((T.CATCH_SPEED_HARD - speed) / (T.CATCH_SPEED_HARD - T.CATCH_SPEED_EASY), 0, 1);
    if (cap.kind === 'smother' || cap.kind === 'down') {
      catchP = cap.kind === 'smother' ? 0.85 : 0.35;
    } else if (offFeet) {
      catchP = 0;
    } else if (diving) {
      catchP *= fingertip ? 0 : 0.5 + 0.4 * norm;
    } else {
      catchP = Math.min(1, catchP * (0.75 + 0.3 * norm) + 0.2);
      if (cap.kind === 'body') catchP *= 0.6; // lunging / spread: it comes off him more often than it sticks
    }
    if (ball.pos.y > 2.3) catchP *= 0.5;
    catchP *= WEATHER_RULES.gkCatch; // wet / cold ball: more parries

    const spectacular = (diving && (fingertip || speed > 28 || style === 'top')) || offFeet;
    const emitSave = (caught, kind) => {
      this._emitEvent({
        type: 'save',
        team: gk.team,
        playerId: gk.id,
        pos: { ...contact },
        caught,
        kind,
        style, // gkSaves.js technique (null when standing)
        part,
        diving: Boolean(diving || offFeet),
        spectacular,
        shotSpeed: speed,
      });
    };

    if (Math.random() < catchP) {
      const fumbleP = T.FUMBLE_CHANCE * (1.2 - norm) * clamp(speed / 30, 0.4, 1.4);
      if (Math.random() < fumbleP) {
        // Spill: the shot is too hot to hold, it drops loose in front of goal
        const side = (Math.random() - 0.5) * 6;
        setBallFree(fwdX * (2.5 + Math.random() * 3.5), 1.6 + Math.random(), side, 0.45);
        gk.gkSaveCooldown = 0.5;
        recordSave('spill');
        this._hitStop(F.HIT_STOP_SAVE * 0.7);
        this._requestShake(F.SHAKE_SAVE_CATCH);
        emitSave(false, 'spill');
        return;
      }
      this._giveBallTo(gk, { isGKCatch: true });
      gk.gkSaveCooldown = 0.25;
      recordSave(cap.kind === 'smother' ? 'smother' : 'catch', spectacular);
      this._hitStop(diving ? F.HIT_STOP_SAVE : F.HIT_STOP_SAVE * 0.5);
      this._requestShake(diving ? F.SHAKE_SAVE_DIVE * 0.8 : F.SHAKE_SAVE_CATCH);
      emitSave(true, cap.kind === 'smother' ? 'smother' : 'catch');
      return;
    }

    // Parry: good keepers push it wide / over, weaker ones back into the danger zone
    const safe = Math.random() < T.SAFE_PARRY_BASE + norm * T.SAFE_PARRY_SKILL;
    const sideSign = Math.sign(contact.z - gk.pos.z) || gk.diveDir || Math.sign(contact.z) || 1;
    // ...and now and then it pops straight back to the shooter's feet: bury the rebound first time
    const shooter = isEnemyShot && contact.y < 2.1 ? this._reboundShooter(gk, contact, goalX, fwdX) : null;
    const toShooter = shooter && Math.random() < T.REBOUND_TO_SHOOTER + (1 - norm) * T.REBOUND_TO_SHOOTER_WEAK;
    let kind;
    if (toShooter) {
      // aim where he will be in a moment (a little off his feet, he still has to take it)
      const tx = shooter.pos.x + shooter.vel.x * 0.45;
      const tz = shooter.pos.z + shooter.vel.z * 0.45 + (Math.random() - 0.5) * 1.1;
      const dx = tx - contact.x;
      const dz = tz - contact.z;
      const d = Math.hypot(dx, dz) || 1;
      const sp = clamp(5 + d * 1.05, 7, 18);
      setBallFree((dx / d) * sp, 2.2 + Math.random() * 1.2, (dz / d) * sp, 0.45);
      // his ball until it has had time to reach him (ground friction slows the roll)
      ball.reservedFor = shooter.id;
      ball.reservedAlt = null;
      ball.reservedTimer = clamp(T.REBOUND_RESERVE_SEC + (d / sp) * 0.9, T.REBOUND_RESERVE_SEC, 1.6);
      kind = 'parry';
    } else if (safe && contact.y > 2.1) {
      // Tipped over the bar: the glove lifts it, it keeps a little of its pace over the top
      setBallFree(ball.vel.x * (0.28 + Math.random() * 0.1), 7.5 + Math.random() * 2.5, ball.vel.z * 0.4 + sideSign * 0.8);
      kind = 'tip';
    } else if (safe) {
      if (part === 'leg') {
        // off the boot: it flies back out and wide
        setBallFree(fwdX * (1.5 + Math.random() * 3), 1 + Math.random() * 2.2, sideSign * (8 + Math.random() * 4));
      } else if (style === 'low' || contact.y < 0.7) {
        // a low dive pushes it round the post along the turf
        setBallFree(ball.vel.x * 0.22, 0.6 + Math.random() * 1.4, sideSign * (9 + Math.random() * 4));
      } else {
        // Pushed round the post
        setBallFree(ball.vel.x * 0.22, 2.0 + Math.random() * 2.5, sideSign * (9 + Math.random() * 4));
      }
      kind = 'parry_wide';
    } else if (offFeet || part === 'body' || cap.kind === 'block' || cap.kind === 'stand') {
      // Blocked: it comes back off the boot / the body with a share of its own pace
      const out = clamp(speed * (0.3 + Math.random() * 0.2), 6, 16);
      setBallFree(fwdX * out, 1.5 + Math.random() * 3 + (contact.y > 1.4 ? 2 : 0), sideSign * (2 + Math.random() * 5) + ball.vel.z * 0.2);
      kind = 'parry';
    } else {
      // Parried back out off the gloves — rebound!
      setBallFree(fwdX * (8 + Math.random() * 6), 2.5 + Math.random() * 3, sideSign * (5 + Math.random() * 6));
      kind = 'parry';
    }
    gk.gkSaveCooldown = T.SAVE_COOLDOWN;
    recordSave(kind, spectacular);
    this._hitStop(spectacular ? F.HIT_STOP_SAVE_SPEC : F.HIT_STOP_SAVE);
    this._requestShake(spectacular ? F.SHAKE_SAVE_SPEC : diving ? F.SHAKE_SAVE_DIVE : F.SHAKE_SAVE_CATCH * 1.4);
    emitSave(false, kind);
  }

  /**
   * The player whose shot the keeper just parried, when he is placed for a rebound: on his feet, in
   * front of goal (not beside or behind the keeper), REBOUND_MIN_DIST..REBOUND_MAX_DIST from the save.
   */
  _reboundShooter(gk, contact, goalX, fwdX) {
    const T = GK_TUNING;
    const data = this.ball.lastShotPlayer;
    const team = this.ball.shotTeam;
    if (!data || !team) return null;
    const p = this.players.find((q) => q.data === data && q.team === team);
    if (!p || p.isGK || p.stunTimer > 0) return null;
    const d = Math.hypot(p.pos.x - contact.x, p.pos.z - contact.z);
    if (d < T.REBOUND_MIN_DIST || d > T.REBOUND_MAX_DIST) return null;
    // fwdX = the keeper's attacking direction: the field side of his goal line
    if ((p.pos.x - goalX) * fwdX < 2) return null;
    return p;
  }

  _resolveBallInteractions() {
    const ball = this.ball;
    const currentOwner = ball.ownerId ? this.players.find((p) => p.id === ball.ownerId) : null;

    // 1. Keeper saves / claims are resolved earlier each frame by _resolveGoalkeeperContacts (swept capsule test)

    // 2. Steals against the ball carrier (GK hold is protected! also through the throw / punt wind-up, while the
    // ball is still in his hands: kickWind.js hands — the AI keeper's hold timer has already run out by then)
    const gkInHands = currentOwner && currentOwner.isGK && (currentOwner.gkHoldTimer > 0 || currentOwner.kickWind?.hands);
    if (currentOwner && !gkInHands) {
      if (currentOwner.stealImmuneTimer <= 0) {
        for (const p of this.players) {
          // (feintedTimer: he bought a zwód, skillMoves.js: out of this duel for a moment)
          if (p.team === currentOwner.team || p.stunTimer > 0 || p.feintedTimer > 0) continue;
          if (this.blind && blindKeeperLeaves(this, p, ball.pos)) continue; // BLIND FUTBOL: the keeper outside his area
          if (p.tackleKind === 'block' && p.tackleTimer > 0) continue; // OFIARNY BLOK: thrown at a shot, not at the man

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
                p.gkSaveSeq = (p.gkSaveSeq || 0) + 1;
                p.gkSaveRes = 'smother';
                p.gkSaveSpec = true;
                p.gkSaveY = ball.pos.y;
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

          // Fresh ball winner / first touch of a pass: AI defenders leave him be for a moment (the human may still tackle)
          if (currentOwner.pressGuardTimer > 0 && !this.isControlledId(p.id)) continue;

          const isTackling = p.tackleTimer > 0.05;
          const isSlide = isTackling && p.tackleKind === 'slide';
          if (isTackling) {
            // What the lunge touches now: the ball, only the man, or nothing yet (fouls.js tackleContact)
            const contact = tackleContact(p, currentOwner, ball.pos);
            const toe = p.duelHit && p.tackleKind === 'poke' && distToBall < DUEL.TOE; // OBRONA JAKO POJEDYNEK
            const wonBall = contact.wonBall || toe;
            const { bodyHit } = contact;
            if (p.duelHit && p.tackleKind === 'poke' && !wonBall) continue; // (his boot is after the ball, not the man)
            if (!wonBall && !bodyHit) continue;
            // Foul? From behind, man-first, clumsy body hit, or reckless side slide (fouls.js) -> whistle
            // (OBRONA JAKO POJEDYNEK: a tackle in the moment takes the ball, not the man)
            const clean = Boolean(p.duelHit && wonBall && p.tackleKind === 'poke');
            const foul = clean ? null : checkTackleFoul(this, p, currentOwner, { distToBall, distToCarrier, wonBall, bodyHit });
            if (foul) {
              this._emitEvent({ type: 'tackle_fail', team: p.team, playerId: p.id, pos: { ...currentOwner.pos } }); // contact puff
              awardFoul(this, p, currentOwner, foul, { allowAdvantage: true }); // (PRZYWILEJ KORZYŚCI may play on)
              return;
            }
            const humanTackler = this.isControlledId(p.id);
            if (wonBall) {
              // Reaching the ball is not winning it (PRESS_TUNING.WIN_*): standing pokes stay reliable,
              // while slides reward clean front timing and can be ridden/skipped when attempted from bad angles
              const P = PRESS_TUNING;
              const csp = Math.hypot(currentOwner.vel.x, currentOwner.vel.z);
              const cfx = csp > 1.5 ? currentOwner.vel.x / csp : Math.sin(currentOwner.yaw);
              const cfz = csp > 1.5 ? currentOwner.vel.z / csp : Math.cos(currentOwner.yaw);
              const front =
                distToCarrier > 1e-3
                  ? ((p.pos.x - currentOwner.pos.x) * cfx + (p.pos.z - currentOwner.pos.z) * cfz) / distToCarrier
                  : 0;
              // shielding beats the AI: jogging with close control, not standing still on the ball
              const shield = humanTackler || currentOwner.animState === 'sprint' || csp < P.STILL_SPEED ? 0 : P.WIN_SHIELD;
              const baseWin = humanTackler ? (isSlide ? P.WIN_SLIDE_USER : P.WIN_USER) : P.WIN_AI;
              const angleAdj = isSlide ? front * (humanTackler ? P.WIN_SLIDE_FRONT_K_USER : P.WIN_SLIDE_FRONT_K) : Math.max(0, front) * P.WIN_FRONT_K;
              const winP =
                clamp(
                  baseWin +
                    (p.stats.def - currentOwner.stats.pac) * P.WIN_DEF_K +
                    angleAdj -
                    shield,
                  P.WIN_MIN,
                  P.WIN_MAX
                ) * shieldWinMult(currentOwner, front) * touchWinMult(ball, currentOwner); // ZASTAWIENIE: from behind / the side (shielding.js)
              if (Math.random() >= duelWinP(p, winP)) {
                // The carrier rides it: the tackler stumbles (AI: backs off for a while), the carrier gets a breath
                p.tackleTimer = 0;
                p.stunTimer = isSlide ? P.MISS_SLIDE_STUN_SEC : P.MISS_STUN_SEC;
                currentOwner.stealImmuneTimer = Math.max(currentOwner.stealImmuneTimer, P.MISS_CARRIER_IMMUNE);
                if (!humanTackler) {
                  p.pressRecover = P.FAIL_RECOVER_SEC;
                  p.tackleCooldown *= P.FAIL_COOLDOWN_MULT;
                }
                this._emitEvent({ type: 'tackle_fail', team: p.team, playerId: p.id, pos: { ...currentOwner.pos } }); // brick puff
                return;
              }
            }
            if (bodyHit && !clean) {
              p.tackleTimer = 0; // the challenge is spent either way
              const bodyWinBase = isSlide ? FEEL_TUNING.SLIDE_BODY_WIN : FEEL_TUNING.BODY_TACKLE_WIN;
              const leverage = isSlide ? 0 : shoulderAdvantage(p, currentOwner, distToCarrier);
              const win = bodyWinBase + (p.stats.def - currentOwner.stats.pac) * 0.006 + leverage;
              if (Math.random() > clamp(win, 0, 1) * shieldBodyMult(currentOwner)) {
                p.stunTimer = isSlide ? 0.45 : 0.25;
                currentOwner.stealImmuneTimer = isSlide ? 0.45 : 0.3;
                if (!humanTackler) {
                  p.pressRecover = PRESS_TUNING.FAIL_RECOVER_SEC;
                  p.tackleCooldown *= PRESS_TUNING.FAIL_COOLDOWN_MULT;
                }
                this._emitEvent({ type: 'tackle_fail', team: p.team, playerId: p.id, pos: { ...currentOwner.pos } }); // brick puff
                continue;
              }
            }
          } else {
            // Passive body contact: a challenge roll at most every PASSIVE_INTERVAL_* per defender (PRESS_TUNING)
            const P = PRESS_TUNING;
            // (the human's contain-and-press keeps the original numbers: PASSIVE_*_USER)
            const human = this.isControlledId(p.id);
            if (distToBall > (human ? P.PASSIVE_REACH_USER : P.PASSIVE_REACH) || p.challengeTimer > 0) continue;
            p.challengeTimer = human ? P.PASSIVE_INTERVAL_USER : P.PASSIVE_INTERVAL_AI;
            let stealP = human
              ? clamp(P.PASSIVE_BASE_USER + (p.stats.def - currentOwner.stats.pac) * P.PASSIVE_DEF_K_USER, P.PASSIVE_MIN_USER, P.PASSIVE_MAX_USER)
              : clamp(
                  P.PASSIVE_BASE_AI +
                    (p.stats.def - currentOwner.stats.pac) * P.PASSIVE_DEF_K +
                    (currentOwner.animState === 'sprint' ? P.PASSIVE_SPRINT_BONUS : 0),
                  P.PASSIVE_MIN,
                  P.PASSIVE_MAX
                );
            // Physical shielding: carrier jogging/controlling with their back squarely between defender and ball resists passive steals
            let dotBehind = -1; // (the tackler's cos vs the carrier's facing: -1 behind him, 1 on the ball side)
            if (distToCarrier > 0.1) {
              const cfx = Math.sin(currentOwner.yaw);
              const cfz = Math.cos(currentOwner.yaw);
              dotBehind = ((p.pos.x - currentOwner.pos.x) * cfx + (p.pos.z - currentOwner.pos.z) * cfz) / distToCarrier;
              if (dotBehind < -0.25 && currentOwner.animState !== 'sprint') stealP *= 0.62;
            }
            stealP *= shieldPassiveMult(currentOwner, dotBehind); // ZASTAWIENIE (shielding.js)
            // PIŁKA ODKLEJONA: close at his boot it is safer than it was, out ahead it is there to be taken
            stealP = canNick(ball, currentOwner, p) ? TOUCH.NICK_P : stealP * touchPassiveMult(ball, currentOwner);
            if (Math.random() >= stealP) continue;
          }

          currentOwner.hasBall = false;
          currentOwner.stunTimer = isSlide ? MATCH_TIMINGS.TACKLE_STUN_SEC * 1.25 : MATCH_TIMINGS.TACKLE_STUN_SEC;
          // Kinetic knockback on the beaten carrier so their tumble/stumble sells the tackle impact!
          const kbDx = currentOwner.pos.x - p.pos.x;
          const kbDz = currentOwner.pos.z - p.pos.z;
          const kbL = Math.hypot(kbDx, kbDz) || 1;
          const kbSpd = isSlide ? 4.4 : isTackling ? 2.6 : 1.6;
          currentOwner.vel.x = (kbDx / kbL) * kbSpd;
          currentOwner.vel.z = (kbDz / kbL) * kbSpd;

          // Smooth ball-winner counter-attack carry (exit lunge cleanly into dribble!)
          if (isTackling) {
            p.tackleTimer = Math.min(p.tackleTimer, isSlide ? 0.1 : 0.04);
            const curSp = Math.hypot(p.vel.x, p.vel.z);
            if (curSp > 7.5) {
              const s = 7.5 / curSp;
              p.vel.x *= s;
              p.vel.z *= s;
            }
            this._hitStop(isSlide ? FEEL_TUNING.HIT_STOP_SLIDE : FEEL_TUNING.HIT_STOP_TACKLE);
            this._requestShake(isSlide ? FEEL_TUNING.SHAKE_SLIDE : FEEL_TUNING.SHAKE_TACKLE);
          } else {
            this._requestShake(0.08);
          }

          p.stealImmuneTimer = PRESS_TUNING.WINNER_IMMUNE_SEC;
          p.pressGuardTimer = PRESS_TUNING.WINNER_GUARD_SEC;
          this._giveBallTo(p, { isGKCatch: p.isGK && !p.keeperUp });

          this._emitEvent({
            type: 'tackle',
            team: p.team,
            success: true,
            playerId: p.id,
            pos: { ...ball.pos },
            fromId: currentOwner.id, // brick FX: who lost it, and was it a slide
            slide: isSlide,
            tackleKind: isTackling ? p.tackleKind : 'body',
            human: this.isControlledId(p.id),
            ...(isTackling && p.duelHit ? { timed: true } : null), // OBRONA JAKO POJEDYNEK
          });
          return;
        }
      }
      return;
    }

    // OFIARNY BLOK: a shot into a man thrown in its way comes off him (never to his feet)
    if (!currentOwner && this._resolveShotBlock()) return;

    // 3. Free Ball Pickup / First-Touch Reception by Outfield Players
    // (a ball still climbing out of a kick/punt cannot be plucked out of the air)
    if (!currentOwner && !ball.superShot && !ball.hyperShot && ball.pos.y <= 1.85 &&!(ball.vel.y > 3.5 && ball.pos.y > 0.95)) {
      let bestPicker = null;
      let bestScore = Infinity;
      // The human's side: a live pass belongs to the man it was played to, his team-mates let it run past them
      // (it used to stop at whoever stood nearest the lane, and control jumped to a player he had not picked).
      // AI teams keep taking it with the nearest man, as they were balanced.
      const passLive =
        ball.passTargetId != null &&
        !ball.shotInFlight &&
        this.isHumanTeam(ball.lastTouchTeam) &&
        this._passKind.kind !== 'lob' && // a dropping lob is still for whoever is under it
        this._passKind.seq === (ball.flightSeq || 0) &&
        Math.hypot(ball.vel.x, ball.vel.z) > PASS_TUNING.LET_RUN_SPEED;

      for (const p of this.players) {
        if (p.stunTimer > 0) continue;
        if (this.blind && blindKeeperLeaves(this, p, ball.pos)) continue; // (BLIND FUTBOL: outside his area)
        // a free-kick wall in the air: a ball along the grass goes on under his boots (PŁASKI STRZAŁ POD MUREM); the
        // krokodyl lying behind it stops the ball with his own contact (setPieces.js stepFkCroc)
        if (p.croc || (p.airY > 0 && ball.pos.y + (ball.radius || 0.44) < p.airY + 0.15)) continue;
        // (...and the wall still in its jump does not pluck the shot that got past it: its capsule had the say)
        if (p.scripted && ball.shotInFlight && this.setPieceLive?.wallIds?.includes(p.id)) continue;
        if (passLive && ball.passTargetId !== p.id && ball.lastTouchTeam === p.team) continue;
        if (p.isGK) {
          // Goalkeeper can receive friendly back-passes or pick up balls with feet when targeted/controlled
          if (p.diveTimer > 0 || p.gkDownTimer > 0) continue;
          const gkFeetEligible =
            p.keeperUp || // up the pitch (keeperUp.js): any loose ball, with his feet
            ball.passTargetId === p.id ||
            this.isControlledId(p.id) ||
            (ball.lastTouchTeam === p.team && !ball.shotInFlight && ball.pos.y <= 1.2);
          if (!gkFeetEligible) continue;
        }
        if (ball.pickupCooldown > 0 && ball.pickupIgnoreId === p.id) continue;
        // PUŚĆ!: the dummy lets it run through his legs (letItRun.js)
        if (ball.letRun && isLettingRun(ball, p)) continue;
        // Rainbow flick in the air: it is the flicker's ball (skillMoves.js)
        if (ball.reservedTimer > 0 && ball.reservedFor !== p.id && ball.reservedAlt !== p.id) continue;

        const dist = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
        // (the flicker of a rainbow gets a pass receiver's reach for his own ball, unless a defender read it: a fair race)
        const isPassTarget =
          ball.passTargetId === p.id || (ball.reservedTimer > 0 && ball.reservedFor === p.id && !ball.reservedAlt);
        // An opponent's live pass: a slightly shorter reach, and no second try right after a miss (PRESS_TUNING)
        const oppPass = ball.passTargetId != null && ball.lastTouchTeam && ball.lastTouchTeam !== p.team;
        if (oppPass && p.interceptMissTimer > 0) continue;
        const reach = isPassTarget
          ? 1.62
          : p.tackleTimer > 0
            ? p.tackleKind === 'slide'
              ? 1.92
              : 1.7
            : oppPass
              ? PRESS_TUNING.INTERCEPT_REACH
              : 1.2;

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
        // Hard enemy shot hitting a defender body -> authentic physics ricochet / block deflection!
        if (ball.shotInFlight && ball.shotTeam !== bestPicker.team && ballSpeed > 18 && bestPicker.tackleTimer <= 0) {
          const rx = ball.pos.x - bestPicker.pos.x;
          const rz = ball.pos.z - bestPicker.pos.z;
          const rl = Math.hypot(rx, rz);
          const nx = rl > 0.05 ? rx / rl : -ball.vel.x / (ballSpeed || 1);
          const nz = rl > 0.05 ? rz / rl : -ball.vel.z / (ballSpeed || 1);
          const vn = ball.vel.x * nx + ball.vel.z * nz;
          // Reflect incoming shot velocity off the defender's body normal (glancing hits loop/deflect; square blocks drop shorter)
          const reflX = vn < 0 ? ball.vel.x - 1.65 * vn * nx : nx * ballSpeed * 0.45;
          const reflZ = vn < 0 ? ball.vel.z - 1.65 * vn * nz : nz * ballSpeed * 0.45;
          const reflLen = Math.hypot(reflX, reflZ) || 1;
          const glance = clamp(1 - Math.abs(vn) / Math.max(ballSpeed, 1), 0, 1);
          const outSpeed = clamp(ballSpeed * (0.34 + 0.24 * glance), 6.5, 16.5);
          const outVy = clamp(2.6 + (ballSpeed - 18) * 0.1 + glance * 1.8, 2.5, 6.2);
          const spinSign = Math.sign(nx * ball.vel.z - nz * ball.vel.x) || 1;
          launchBall(ball, bestPicker, (reflX / reflLen) * outSpeed, outVy, (reflZ / reflLen) * outSpeed, {
            isShot: false,
            pickupCooldown: 0.22,
            curve: spinSign * glance * 4.5,
            topSpin: -1.4,
          });
          // Slight physical recoil push on the blocker
          bestPicker.vel.x -= nx * 1.8;
          bestPicker.vel.z -= nz * 1.8;
          this._hitStop(FEEL_TUNING.HIT_STOP_BLOCK);
          this._requestShake(FEEL_TUNING.SHAKE_BLOCK);
          this._emitEvent({
            type: 'kick',
            kind: 'block',
            block: true,
            team: bestPicker.team,
            power: clamp(ballSpeed / 36, 0.45, 0.85),
            playerId: bestPicker.id,
            pos: { ...ball.pos },
          });
        } else {
          // A pass / shot of the other team cut out -> 'interception' (brick FX)
          const cutOut = ball.lastTouchTeam && ball.lastTouchTeam !== bestPicker.team && (ball.passTargetId != null || ball.shotInFlight);
          if (cutOut && ball.passTargetId != null && !ball.shotInFlight) {
            // Cutting out a pass: sure on a slow ball, a real chance on a firm one (PRESS_TUNING.INTERCEPT_*)
            const P = PRESS_TUNING;
            const humanSlide = this.isControlledId(bestPicker.id) && bestPicker.tackleTimer > 0 && bestPicker.tackleKind === 'slide';
            const base =
              humanSlide
                ? P.SLIDE_CUT_USER
                : this.isControlledId(bestPicker.id)
                ? duelCut(bestPicker, P.USER_INTERCEPT)
                : !this.isHumanTeam(bestPicker.team)
                  ? (this.difficulty.aiInterceptChance ?? 0.62)
                  : P.RED_INTERCEPT;
            const slowK = clamp((P.INTERCEPT_FAST_SPEED - ballSpeed) / (P.INTERCEPT_FAST_SPEED - P.INTERCEPT_SLOW_SPEED), 0, 1);
            // struck from a yard away: an AI defender has little time to react (the human's blocks stay as they were)
            const early = ball.pickupCooldown > 0 && !this.isControlledId(bestPicker.id) ? P.INTERCEPT_EARLY_MULT : 1;
            if (Math.random() >= (base + (1 - base) * slowK * (humanSlide ? P.SLIDE_CUT_SLOW_K : 1)) * early) {
              bestPicker.interceptMissTimer = P.INTERCEPT_MISS_SEC; // it runs past his boot
              return;
            }
            // ...and a slide that blocks it at the passer's feet may take him too (fouls.js slideCutFoul)
            if (humanSlide) {
              const passer = this.players.find((q) => q.id === ball.lastTouchPlayerId);
              const foul = slideCutFoul(this, bestPicker, passer);
              if (foul) {
                this._emitEvent({ type: 'tackle_fail', team: bestPicker.team, playerId: bestPicker.id, pos: { ...passer.pos } }); // contact puff
                awardFoul(this, bestPicker, passer, foul);
                return;
              }
            }
          }
          const received = !cutOut && ball.passTargetId === bestPicker.id;
          const cutVel = cutOut ? { x: ball.vel.x, z: ball.vel.z } : null;
          const slidingIntercept = Boolean(cutOut && bestPicker.tackleTimer > 0 && bestPicker.tackleKind === 'slide');
          let touch = null;
          // (a pass / shot already asked for is played first time: _firstTouchBuffers)
          if (received && firstTouchOn(this) && !bestPicker.isGK && ball.pos.y < 1.3 && this._firstTouchBuffers[bestPicker.team]?.playerId !== bestPicker.id) {
            // PRZYJĘCIE KIERUNKOWE (firstTouch.js): where the first touch goes, or whether it gets away from him
            const human = this.isControlledId(bestPicker.id);
            const tr = human ? this._controlTrack(bestPicker.team) : null;
            const inp = human ? this.getInput(bestPicker.team) : null;
            const stick = tr?.dir
              ? { ...tr.dir, held: tr.dirT, sprint: Boolean(inp?.isSprinting?.()), mag: inp?.getMoveVector?.().magnitude }
              : null;
            touch = firstTouch(this, bestPicker, stick, human);
            if (touch?.heavy) {
              const pos = { ...ball.pos };
              launchBall(ball, bestPicker, touch.vx, 1.1, touch.vz, { isShot: false, pickupCooldown: FIRST_TOUCH.BOUNCE_COOLDOWN });
              this._emitEvent({ type: 'heavy_touch', first: true, team: bestPicker.team, playerId: bestPicker.id, pos });
              return;
            }
          }
          if (touch) {
            bestPicker.yaw = lerpAngle(bestPicker.yaw, yawFromDir(touch.x, touch.z, bestPicker.yaw), 0.6);
          } else if (received && ballSpeed > 4) {
            // Directional first-touch control: controlled human holding stick/arrows cushions & turns smoothly
            // into open space (sprint = athletic knock-on touch; close control = cushioned trap!)
            const inp = this.isControlledId(bestPicker.id) ? this.getInput(bestPicker.team) : null;
            const mv = inp ? mayhemStick(this, bestPicker.team, inp.getMoveVector?.()) : null;
            const track = this.isHumanTeam(bestPicker.team) ? this._controlTrack(bestPicker.team) : null;
            const freshStick = mv?.active && !track?.stale;
            if (freshStick) {
              const spr = Boolean(inp?.isSprinting?.());
              const burst = (spr ? 2.25 : 1.35) * (Number.isFinite(mv.magnitude) ? clamp(mv.magnitude, 0.4, 1) : 1);
              bestPicker.vel.x = bestPicker.vel.x * 0.58 + mv.x * burst + ball.vel.x * (spr ? 0.14 : 0.08);
              bestPicker.vel.z = bestPicker.vel.z * 0.58 + mv.z * burst + ball.vel.z * (spr ? 0.14 : 0.08);
              bestPicker.yaw = lerpAngle(bestPicker.yaw, yawFromDir(mv.x, mv.z, bestPicker.yaw), 0.55);
            } else {
              // Silky first-touch carry: keep forward flow instead of dead-stopping on pass reception
              bestPicker.vel.x += ball.vel.x * 0.14;
              bestPicker.vel.z += ball.vel.z * 0.14;
            }
          }
          this._giveBallTo(bestPicker);
          if (touch) {
            armFirstTouch(ball, bestPicker, touch);
            if (touch.perfect || touch.beatId) {
              this._emitEvent({ type: 'first_touch', team: bestPicker.team, playerId: bestPicker.id, beatId: touch.beatId, perfect: touch.perfect, pos: { ...ball.pos } });
            }
          }
          if (received) bestPicker.pressGuardTimer = Math.max(bestPicker.pressGuardTimer || 0, PRESS_TUNING.RECEIVE_GUARD_SEC);
          if (cutOut) {
            if (slidingIntercept || ballSpeed > 13) {
              this._hitStop(slidingIntercept ? FEEL_TUNING.HIT_STOP_SLIDE : FEEL_TUNING.HIT_STOP_INTERCEPT);
              this._requestShake(slidingIntercept ? FEEL_TUNING.SHAKE_SLIDE : FEEL_TUNING.SHAKE_INTERCEPT);
            }
            if (slidingIntercept) bestPicker.tackleTimer = Math.min(bestPicker.tackleTimer, 0.1);
            this._emitEvent({
              type: 'interception',
              team: bestPicker.team,
              playerId: bestPicker.id,
              pos: { ...ball.pos },
              ballVel: cutVel,
              sliding: slidingIntercept,
              ballSpeed,
            });
          }
        }
      }
    }
  }

  _handleGoalScored(scoringTeam) {
    this.score[scoringTeam] += 1;
    if (this.mayhem) mayhemOnGoal(this, scoringTeam);
    // PRZYWILEJ KORZYŚCI: the goal is the advantage played (its card is shown at this stoppage)
    if (this.advantage || this.pendingCards?.length) flushPendingCards(this);
    this.phase = 'goal';
    this.phaseTimer = MATCH_TIMINGS.GOAL_CELEBRATION_SEC;
    this._resetShotCharge();
    for (const p of this.players) resetAerial(p);
    clearLiveSetPiece(this); // a free kick / penalty went in: the wall comes down
    cancelSpQte(this);

    // Release ball ownership so it settles naturally in the net
    this.ball.ownerId = null;
    this.ball.shotInFlight = false;
    for (const p of this.players) {
      p.hasBall = false;
      p.isPassTarget = false;
    }

    // Determine scorer (and detect own goals cleanly)
    // A keeper parry / tip / spill or a defender's block off a shot that still ends in the net is
    // the shooter's goal, not an own goal. Own goal only when the defending side put it in on its own.
    const deflectedShot = Boolean(
      this.ball.lastShotTeam === scoringTeam && this.ball.lastTouchTeam && this.ball.lastTouchTeam !== scoringTeam
    );
    const isOwnGoal = Boolean(this.ball.lastTouchTeam && this.ball.lastTouchTeam !== scoringTeam && !deflectedShot);
    let scorerData = null;
    if (deflectedShot && this.ball.lastShotPlayer) {
      scorerData = this.ball.lastShotPlayer;
    } else if (this.ball.lastTouchPlayer) {
      // regular goal: the last toucher; own goal: the defender who put it in (shown with "(sam.)")
      scorerData = this.ball.lastTouchPlayer;
    } else if (scoringTeam === 'red' && this.ball.lastRedTouchPlayer) {
      scorerData = this.ball.lastRedTouchPlayer;
    } else if (scoringTeam === 'blue' && this.ball.lastBlueTouchPlayer) {
      scorerData = this.ball.lastBlueTouchPlayer;
    } else {
      const fwd = this.players.find((p) => p.team === scoringTeam && p.slot === 'FWD');
      scorerData = fwd ? fwd.data : null;
    }

    const minute = this.matchMinute();

    const goalRecord = {
      team: scoringTeam,
      minute,
      player: scorerData,
      isOwnGoal,
      pos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
      score: { ...this.score },
      // a header / diving header / volley that went in (aerials.js): the banner says how
      style:
        !isOwnGoal && this.ball.aerialShot && this.ball.aerialShot.seq === this.ball.shotSeq && this.ball.lastShotTeam === scoringTeam
          ? this.ball.aerialShot.kind
          : null,
    };

    learnGoal(this, scoringTeam, isOwnGoal); // BRAMKARZ SIĘ UCZY: the finish that beat him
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

  /** Match clock at which the current half's regular time ends (extra-time periods after the 2nd half). */
  _halfEndSec() {
    const half = this.half || 1;
    if (half <= 2) return this.halfDurationSec * half;
    return this.halfDurationSec * 2 + GOLDEN_GOAL_PERIOD_SEC * (half - 2);
  }

  /** True during golden-goal extra time (half 3, 4, ...). */
  get inExtraTime() {
    return (this.half || 1) > 2;
  }

  /** Broadcast minute: 1..90 in normal time, 91..105, 106..120... in extra time (15 per period). */
  matchMinute() {
    const H = this.halfDurationSec;
    if (this.amp) return clamp(Math.ceil((Math.max(1, this.clockSec) / (H * 2)) * AMP.MINUTES), 1, AMP.MINUTES);
    if (!this.inExtraTime || this.clockSec <= H * 2) {
      return clamp(Math.ceil((Math.max(1, this.clockSec) / (H * 2)) * 90), 1, 90);
    }
    const n = this.half - 2;
    const into = this.clockSec - H * 2;
    return clamp(90 + Math.ceil((into / GOLDEN_GOAL_PERIOD_SEC) * 15), 91, 90 + 15 * n);
  }

  /**
   * Clock shown by the HUD and the stadium scoreboard: the match clock in normal time; in golden-goal
   * extra time the broadcast clock from 90:00 (each GOLDEN_GOAL_PERIOD_SEC period = 15 minutes:
   * 90:00-105:00, 105:00-120:00...), so it agrees with matchMinute() (goals, cards, summary).
   */
  displayClockSec() {
    // the break before extra time already reads 90:00 (level after the 2nd half, golden goal next)
    if (this.goldenGoal && this.half === 2 && this.phase === 'halftime') return 90 * 60;
    if (!this.inExtraTime) return this.clockSec;
    const into = Math.max(0, this.clockSec - this.halfDurationSec * 2);
    return 90 * 60 + into * ((15 * 60) / GOLDEN_GOAL_PERIOD_SEC);
  }

  /** Stoppage time: may the referee end the half now? Ball around the centre, nothing in flight. */
  _whistleDue() {
    // never in the middle of the super shot (its cinematic always ends in a goal; the whistle follows that)
    if (this.userControlLock || this.ball.superShot || this.ball.hyperShot) return false;
    // a penalty / free kick shot is still on (setPieces.js): it is always played out
    if (this.setPieceLive?.holdWhistle) return false;
    if (this.stoppageSec >= MATCH_TIMINGS.STOPPAGE_MAX_SEC) return true;
    if (this.setPiece || this.ball.shotInFlight) return false;
    return Math.abs(this.ball.pos.x) < MATCH_TIMINGS.WHISTLE_ZONE_X;
  }

  /** Half-time or full-time whistle (golden = a golden goal just ended extra time: the clock stays). */
  _endHalf(golden = false) {
    if (!golden) this.clockSec = this._halfEndSec();
    this.stoppageSec = 0;
    if (this.advantage || this.pendingCards?.length) flushPendingCards(this); // (PRZYWILEJ KORZYŚCI)
    this.advantageEnd = null;
    this.setPiece = null;
    clearLiveSetPiece(this);
    cancelSpQte(this);
    clearKeeperUp(this);
    this._resetShotCharge();
    // no freeze: the ball runs on and the players wind down until the half-time / full-time handoff
    // (a second leg: level over both legs, away goals too: shootout.js tieWinner)
    const level = !tieWinner(this.score, this.firstLeg);
    // penalties: level after 90 min, or (golden goal on) after the one extra-time period
    const toShootout = !golden && this.half >= 2 && level && this.shootoutEnabled && (!this.goldenGoal || this.half >= 3);
    const toExtraTime = this.half >= 2 && this.goldenGoal && level && !toShootout;
    beginWindDown(this, this.half === 1 || toExtraTime || toShootout ? 'halftime' : 'fulltime');
    for (const p of this.players) p.hasBall = false;
    if (this.half === 1) {
      this.phase = 'halftime';
      this.phaseTimer = MATCH_TIMINGS.HALFTIME_PAUSE_SEC;
      this._emitEvent({ type: 'halftime', score: { ...this.score } });
      return;
    }
    if (toShootout) {
      this.phase = 'halftime';
      this.phaseTimer = MATCH_TIMINGS.HALFTIME_PAUSE_SEC;
      this._pendingShootout = true;
      this._emitEvent({ type: 'halftime', score: { ...this.score }, shootout: true });
      return;
    }
    // Twierdza Reymonta: level after full time (or after an extra-time period) -> golden-goal extra time
    if (toExtraTime) {
      this.phase = 'halftime';
      this.phaseTimer = MATCH_TIMINGS.HALFTIME_PAUSE_SEC;
      this._emitEvent({ type: 'halftime', score: { ...this.score }, extraTime: this.half - 1 });
      return;
    }
    this._finishMatch();
  }

  /** Full time (after the last whistle or the penalty shootout): the summary follows. */
  _finishMatch() {
    this.phase = 'fulltime';
    this.input.setInMatch(false);
    if (this.localVersus) for (const inp of allHumanInputs(this)) if (inp !== this.input) inp.setInMatch(false);
    const so = shootoutSnapshot(this.shootout);
    this._emitEvent({
      type: 'fulltime',
      score: { ...this.score },
      stats: this._cloneStats(),
      scorers: this.scorers.slice(),
      ...(so ? { shootout: { red: so.red, blue: so.blue, winner: so.winner } } : {}),
    });
  }

  /** Winner of the match: more goals, or the penalty shootout; null = a draw. */
  winner() {
    // a second leg (Królewscy Saragossa 2000): both legs and the away goals (level: the shootout)
    const tie = tieWinner(this.score, this.firstLeg);
    if (tie) return tie;
    return this.shootout?.winner || null;
  }

  /**
   * Kickoff: the striker on the centre spot plays it to a team-mate; that pass puts the ball in play.
   * A human without stick input gets the usual partner. The computer varies the outlet.
   */
  _kickoffPass(taker, aim, kind = 'pass') {
    const mates = this.players.filter((p) => p.team === taker.team);
    const opps = this.players.filter((p) => p.team !== taker.team);
    const partner =
      this.players.find((p) => p.team === taker.team && p.slotIndex === KICKOFF_PARTNER_SLOT) ||
      // a man short (red card): the nearest team-mate
      mates
        .filter((p) => p.id !== taker.id && !p.isGK)
        .sort((a, b) => Math.hypot(a.pos.x - taker.pos.x, a.pos.z - taker.pos.z) - Math.hypot(b.pos.x - taker.pos.x, b.pos.z - taker.pos.z))[0];
    let target = partner || null;
    if (!this.isHumanTeam(taker.team)) {
      target = chooseAiKickoff(taker, mates, this._lastAiKickoff[taker.team]) || partner;
      this._lastAiKickoff[taker.team] = target?.id;
    } else if (aim) {
      target =
        findBestPassTarget(taker, mates, opps, aim.x, aim.z, {
          allowGK: false,
          preferForward: kind === 'through',
          isLob: kind === 'lob',
          minDist: 1.5,
        }) || partner;
    }
    this.phase = 'playing';
    this._giveBallTo(taker);
    if (kind === 'through') this._executeThroughPass(taker, target, { accuracy: 0.97 });
    else if (kind === 'lob') this._executeLobPass(taker, target, { accuracy: 0.97 });
    else this._executeGroundPass(taker, target, { accuracy: 0.98 });
    this._emitStateChange();
  }

  _tickPlayerTimers(dt) {
    for (const p of this.players) {
      p.animTime += dt;
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - dt);
      if (p.kickWind || p.kickKind) tickKickWind(this, p); // ZAMACH (kickWind.js)
      // A keeper whose dive was ended from outside (a scripted save in a super / hiper shot sets diveTimer to 0)
      // must not keep the dive's side: the visual reads diveDir and would leave him lying on his side, arms up
      if (p.isGK && !p.scripted && !(p.diveTimer > 0) && !(p.gkDownTimer > 0) && (p.diveDir || p.animState === 'dive' || p.gkPose === 'dive')) {
        p.diveDir = 0;
        p.gkDiveKind = null;
        p.gkDiveLift = 0;
        clearSaveState(p);
        if (p.animState === 'dive') p.animState = 'idle';
        if (p.gkPose === 'dive') p.gkPose = null;
      }
      if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      if (p.slideSeriesT > 0) p.slideSeriesT = Math.max(0, p.slideSeriesT - dt);
      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
      if (p.slipT > 0) p.slipT = Math.max(0, p.slipT - dt);
      if (p.gkTaunt && this.phase !== 'set_piece') p.gkTaunt = null; // the penalty keeper's dance (setPieces.js)
      if (p.stealImmuneTimer > 0) p.stealImmuneTimer = Math.max(0, p.stealImmuneTimer - dt);
      if (p.feintedTimer > 0) p.feintedTimer = Math.max(0, p.feintedTimer - dt);
      if (p.fakedTimer > 0) p.fakedTimer = Math.max(0, p.fakedTimer - dt);
      if (p.volleyPressAge != null) tickVolleyPress(p, dt);
      if (p.gkSaveCooldown > 0) p.gkSaveCooldown = Math.max(0, p.gkSaveCooldown - dt);
      if (p.challengeTimer > 0) p.challengeTimer = Math.max(0, p.challengeTimer - dt);
      if (p.pressRecover > 0) p.pressRecover = Math.max(0, p.pressRecover - dt);
      if (p.foulCalm > 0 && this.phase === 'playing') p.foulCalm = Math.max(0, p.foulCalm - dt); // live play only
      if (p.interceptMissTimer > 0) p.interceptMissTimer = Math.max(0, p.interceptMissTimer - dt);
      if (p.pressGuardTimer > 0) p.pressGuardTimer = Math.max(0, p.pressGuardTimer - dt);
      if (p.superCounterBoost > 0) p.superCounterBoost = Math.max(0, p.superCounterBoost - dt);
      if (p.skillMove || p.skillCd) tickSkillMove(p, dt); // zwody (skillMoves.js)
      if (p.oneTwo) {
        // the window runs while the receiver is on the ball, not while the pass (or the return) is rolling
        const rolling = this.ball.ownerId === null && (this.ball.passTargetId === p.oneTwo.receiverId || this.ball.passTargetId === p.id);
        if (!rolling) p.oneTwo.t -= dt;
        if (p.oneTwo.t <= 0 || this.phase !== 'playing') p.oneTwo = null;
      }
    }
    tickLetRun(this, dt); // PUŚĆ!: the ball running through the dummy's legs, his cooldown
  }

  update(rawDt) {
    // Sync per-instance sides state (safe for multi-room Node.js server running many matches in parallel)
    setSidesSwapped(this.sidesSwapped);
    // full time: still runs while the whistle wind-down plays out (then the summary opens)
    if (this.phase === 'idle' || (this.phase === 'fulltime' && !(this.windDown?.left > 0)) || this.paused) {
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
    // Set-piece QTE (corner header duel / wall jump): a short slow motion around the moment (setPieceQte.js)
    dt *= spQteTimeScale(this);

    this._tickPlayerTimers(dt);
    // KĘPKI MURAWY (divots.js): a tuft lying long enough settles back into the turf
    if (this.divots.length) {
      const gone = ageDivots(this, dt);
      if (gone) for (const id of gone) this._emitEvent({ type: 'divot_gone', id });
    }
    stepMomentum(this, dt);
    stepAiTactics(this, dt);
    if (this.sentOff.length) stepSentOff(this, dt); // red card: the walk off (fouls.js)
    stepCaptains(this); // OPASKA KAPITANA: the armband (passed on when he is gone) and his aura (captain.js)

    const consumeAllActions = () => {
      const out = {};
      for (const t of this.humanTeams) {
        if (hasSeats(this, t)) {
          // MECZ WE CZWORO: every seat's presses; the active (ball) seat's are the team's for the rest
          const bySeat = consumeSeatActions(this, t);
          this._seatActs[t] = bySeat;
          out[t] = bySeat[this._seatAt[t]] || {};
          if (bySeat.some((a) => a.tacticPressed)) cycleTactic(this, t);
          continue;
        }
        const inp = this.getInput(t);
        out[t] = inp ? inp.consumeActions() : {};
        if (out[t].tacticPressed) cycleTactic(this, t); // T / LT / HUD chip: next plan (tactics.js)
      }
      return out;
    };

    // -----------------------------------------------------------------------
    // PHASE: KICKOFF (brief anticipation -> instant break on taker's human input or AI timer)
    // -----------------------------------------------------------------------
    if (this.phase === 'kickoff') {
      this.phaseTimer -= dt;
      this._kickoffElapsed = (this._kickoffElapsed || 0) + dt;
      const allActions = consumeAllActions();
      const taker = this.players.find((p) => p.team === this.kickoffTeam && p.slot === 'FWD');
      if (!taker) {
        this.phase = 'playing';
        return;
      }
      if (this.isHumanTeam(this.kickoffTeam)) {
        const inp = this.getInput(this.kickoffTeam);
        const actions = allActions[this.kickoffTeam] || {};
        const move = inp.getMoveVector();
        if (move.active) {
          taker.yaw = lerpAngle(taker.yaw, yawFromDir(move.x, move.z, taker.yaw), 1 - Math.exp(-12 * dt));
        }
        const pressed = actions.passPressed || actions.throughPressed || actions.lobPressed || actions.shootPressed;
        const ready = this._kickoffElapsed > MATCH_TIMINGS.KICKOFF_MIN_SEC;
        if ((pressed && ready) || this._kickoffElapsed >= MATCH_TIMINGS.KICKOFF_AUTO_PASS_SEC) {
          const kind = !pressed ? 'pass' : actions.throughPressed ? 'through' : actions.lobPressed ? 'lob' : 'pass';
          this._kickoffPass(taker, move.active ? move : null, kind);
        }
      } else if (this._kickoffElapsed >= (this._kickoffAiDelay ?? 0.8)) {
        this._kickoffPass(taker, null, 'pass');
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: SET PIECE (ball tossed back, players regroup, then the taker plays it — see setPieces.js)
    // -----------------------------------------------------------------------
    if (this.phase === 'set_piece') {
      // a post-foul scuffle (scuffle.js) holds the restart and reads the buttons itself
      // (a VAR review holds it the same way, varCore.js)
      if (this.scuffleHold || this.varHold) {
        holdSetPiece(this, dt);
        if (this.varHold) stepVarHold(this, dt);
        return;
      }
      const allActions = consumeAllActions();
      preSpQte(this, dt, allActions); // wall jump press (a human runs the wall)
      updateSetPiece(this, dt, allActions);
      stepSpQteSetPiece(this, dt);
      return;
    }

    // -----------------------------------------------------------------------
    // PENALTY SHOOTOUT (shootout.js): between kicks ('shootout') and the struck ball ('playing')
    // -----------------------------------------------------------------------
    if (this.shootout && !this.shootout.done) {
      consumeAllActions();
      stepShootout(this, dt);
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: GOAL CELEBRATION (2.8s)
    // -----------------------------------------------------------------------
    if (this.phase === 'goal') {
      this.phaseTimer -= dt;
      // Leave pass/shoot/lob presses intact so GoalCelebrations._readInput() (which runs right after
      // engine.update in main.js) can read the player's celebration pick (S/D/A or pad A/X/B).
      // Still allow tactic cycling without consuming the celebration actions.
      for (const t of this.humanTeams) {
        for (const inp of teamInputs(this, t)) {
          if (inp?.pending?.tacticPressed) {
            inp.pending.tacticPressed = false;
            cycleTactic(this, t);
          }
        }
      }
      // Keep ball physics rolling inside goal net during celebration!
      stepBallPhysics(this.ball, dt, { checkRules: false, owner: null });

      // Gentle celebration jog/bounce for scoring team
      const scoringTeam = this.lastGoal?.team;
      for (const p of this.players) {
        if (p.team === scoringTeam) {
          p.animState = 'celebrate';
          p.speed = 0;
        } else if (p.isGK && !p.scripted) {
          settleGoalkeeperFall(p, dt); // a beaten keeper lands from his dive and gets up
        }
      }

      if (this.phaseTimer <= 0) {
        consumeAllActions(); // flush any unconsumed presses before kickoff / halftime
        // Golden goal: the first goal of extra time ends the match at once
        if (this.inExtraTime) this._endHalf(true);
        // Goal in stoppage time: the referee ends the half right after it (no extra kickoff)
        else if (this.clockSec >= this._halfEndSec()) this._endHalf();
        else this._setupKickoff(this.kickoffTeam, 'whistle');
        this._emitStateChange();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: HALFTIME (2.5s)
    // -----------------------------------------------------------------------
    if (this.phase === 'halftime') {
      this.phaseTimer -= dt;
      consumeAllActions(); // the user has no control after the whistle
      stepWindDown(this, dt);
      if (this.phaseTimer <= 0) {
        this.windDown = null;
        if (this._pendingShootout) {
          this._pendingShootout = false;
          beginShootout(this);
          this._emitStateChange();
          return;
        }
        if (holdForSubs(this)) return; // ZMIANY W PRZERWIE: the board is open, the 2nd half waits
        if (this.half >= 2) {
          // golden-goal extra time: a new period, ends changed again, the kickoff alternates (red first)
          this.half += 1;
          this.sidesSwapped = this.half % 2 === 0;
          setSidesSwapped(this.sidesSwapped);
          this._setupKickoff(this.half % 2 === 1 ? 'red' : 'blue', 'second_half');
          this._emitStateChange();
          return;
        }
        this.half = 2;
        // Change of ends: red now attacks −X, blue +X (keepers swap goals); blue kicks off the 2nd half
        this.sidesSwapped = true;
        setSidesSwapped(true);
        this._setupKickoff('blue', 'second_half');
        this._emitStateChange();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: FULLTIME wind-down (WINDDOWN_FULLTIME_SEC, then the summary screen; matchHud.js)
    // -----------------------------------------------------------------------
    if (this.phase === 'fulltime') {
      consumeAllActions();
      stepWindDown(this, dt);
      if (!(this.windDown?.left > 0)) this._emitStateChange();
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: PLAYING (Live 6v6 Football!)
    // -----------------------------------------------------------------------
    const halfEnd = this._halfEndSec();
    if (this.clockSec < halfEnd) {
      this.clockSec = Math.min(halfEnd, this.clockSec + dt);
      if (this.clockSec >= halfEnd) {
        this.stoppageSec = 0;
        this._emitEvent({ type: 'stoppage', half: this.half });
      }
    } else {
      this.stoppageSec += dt;
    }
    if (this.clockSec >= halfEnd && this._whistleDue()) {
      this._endHalf();
      this._emitStateChange();
      return;
    }

    // Consume input edge events for all human teams on this tick
    const allActions = consumeAllActions();
    preSpQte(this, dt, allActions); // set-piece QTE presses (header duel / wall jump) are taken first

    // Players turning onto a pass with the ball (_playPass)
    this._stepPassTurns(dt);
    // Strikes winding up: the ball leaves on the contact frame (kickWind.js)
    stepKickWinds(this, dt);

    // Update human-controlled players (Red offline; Red + Blue online!)
    this._ctlStep++; // WYJŚCIE BRAMKARZA NA ŻĄDANIE: a call counts only in the step it was held
    for (const hTeam of this.humanTeams) {
      if (hasSeats(this, hTeam)) {
        // MECZ WE CZWORO: each human of the team in turn, with his own presses (seats.js)
        seatTurns(this, hTeam, this._seatActs[hTeam] || [], (acts) => this._handleUserControls(dt, acts, hTeam));
        continue;
      }
      this._handleUserControls(dt, allActions[hTeam] || {}, hTeam);
    }

    // Assign non-overlapping team AI roles once per frame
    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    const roles = assignTeamAIRoles(this.players, this.ball, this.seats ? humanIds(this) : this.controlledIds, this._aiRoles);
    stepHoldUp(this, owner, PRESS_TUNING.STILL_SPEED, dt);
    this._aiRoles = roles; // sticky presser (PRESS_TUNING.PRESSER_SWAP_MARGIN)
    if (this._aiOpeningLeft > 0) {
      this._aiOpeningLeft = this.ball.lastTouchTeam === this.kickoffTeam ? this._aiOpeningLeft - dt : 0;
    }
    // Team possession clock (AI builds up instead of shooting the instant it wins the ball)
    if (owner && owner.team !== this._possTeam) {
      this._possTeam = owner.team;
      this._possSec = 0;
    } else if (owner) {
      this._possSec = (this._possSec || 0) + dt;
    }
    // pass chain: a man who puts his foot on the ball settles the move (PASS_CHAIN_TUNING)
    if (owner && owner.team === this._passChain.team) {
      const ch = this._passChain;
      ch.holdSec += dt;
      if (ch.holdSec > PASS_CHAIN_TUNING.CALM_AFTER_SEC && ch.n > 0) ch.n = Math.max(0, ch.n - PASS_CHAIN_TUNING.CALM_PER_SEC * dt);
    }
    // Adaptive AI: only in single-player vs AI (fair symmetric play in 2P PvP!)
    if (this.humanTeams.length <= 1) updateAdaptiveAi(this, dt);
    // RYTM MECZU (rhythm.js): the plan of the side on the ball
    const rhythm = this.rhythm && !this.mayhem && !this.blind && !this.amp ? stepRhythm(this, owner, dt) : null;
    updateKeeperLearn(this, dt); // the computer keeper's memory of the human's finishes (keeperLearn.js)
    const aiCtx = {
      ball: this.ball,
      players: this.players,
      owner,
      roles,
      humanTeams: this.humanTeams,
      openingTeam: this._aiOpeningLeft > 0 ? this.kickoffTeam : null,
      possessionSec: owner ? this._possSec || 0 : 0,
      rhythm,
      difficulty: this.difficulty,
      mateDifficulty: this.mateDifficulty, // (the human side's AI mates, ai.js tuningFor)
      actions: this._aiActions,
      // WYJŚCIE BRAMKARZA NA ŻĄDANIE: the human holding W / Y calls his keeper out (_stepKeeperCall)
      keeperCall: { red: this._keeperCallOn('red'), blue: this._keeperCallOn('blue') },
      helpCall: { red: this._helpCallStep.red === this._ctlStep, blue: this._helpCallStep.blue === this._ctlStep },
    };

    // Update all AI-driven players (skipping human-controlled and scripted players)
    for (const p of this.players) {
      if (this.isControlledId(p.id) || p.scripted || p.aerial || p.passTurn || p.kickWind) continue;
      if (this.blind && blindRunStep(this, p, dt)) continue; // BLIND FUTBOL: off a two-man corner
      if (p.isGK) {
        // a keeper up for a late corner runs his own errand (keeperUp.js), home he is a keeper again
        if (p.keeperUp) stepKeeperUpPlay(this, p, aiCtx, dt);
        else updateGoalkeeperAI(p, this.mayhem ? mayhemKeeperCtx(this, p, aiCtx) : aiCtx, dt); // (ROZWAŁKA: the nearer of two balls)
      } else {
        updateOutfieldAI(p, aiCtx, dt);
      }
    }

    // Resolve player-player spacing & pitch clamping
    resolvePlayerCollisions(this.players);
    this._keepRivalsOffKeeper(dt);
    if (this.blind) stepBlind(this, dt); // BLIND FUTBOL: VOY!, the guides, the keepers in their areas
    if (this.amp) stepAmp(this, dt); // AMP FUTBOL: the keepers in their areas, a ball off a crutch
    if (this.slipsEnabled) stepSlips(this, dt); // POŚLIZG (slips.js): offline, rain / snow
    stepWinterBall(this, dt); // ZIMOWA MURAWA (winterPitch.js): the ball digs into the snow (off but in the winter match)
    if (this.mayhem) {
      // ROZWAŁKA: crates, SMOCZYCA, the super shot in flight, the second ball (mayhem.js); a goal with the
      // second ball: it is the match ball now, celebrated as any goal
      const xGoal = stepMayhem(this, dt);
      if (xGoal) {
        this._handleGoalScored(xGoal);
        return;
      }
    }

    // Step 3D ball physics (dribble magnetism or free 3D trajectory + posts + nets + OOB)
    if (this.setPieceLive) updateLiveSetPiece(this, dt);
    stepFkCroc(this, dt); // KROKODYL ZA MUREM: down for the ball (it may stop on him), then up (setPieces.js)
    this._resolveGoalkeeperContacts(dt);

    const currentOwner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    // (ROZWAŁKA: the glass cage and the walls in the goals bounce the ball, mayhem.js mayhemCage)
    // (and KSIĘŻYCOWA KLATKA floats it: mayhemGravityScale, 1 in any other match)
    this.ball.touchDribble = this.touchDribble && !this.mayhem && !this.blind && !this.amp;
    const phys = stepBallPhysics(this.ball, dt, {
      checkRules: true,
      owner: currentOwner,
      cage: this.mayhem ? this.mayhem.cage : this.blind ? this.blind.cage : null, // (BLIND FUTBOL: the boards)
      gravityScale: this.mayhem ? mayhemGravityScale(this) : 1,
      divots: this.divots, // KĘPKI MURAWY (divots.js)
    });

    if (phys.dribble === 'lost' && currentOwner) {
      // PIŁKA ODKLEJONA: it ran too far from him: a loose ball
      currentOwner.hasBall = false;
      this.ball.ownerId = null;
      this.ball.passTargetId = null;
      this.ball.pickupIgnoreId = currentOwner.id;
      this.ball.pickupCooldown = TOUCH.LOOSE_COOLDOWN;
      this._emitEvent({ type: 'heavy_touch', team: currentOwner.team, playerId: currentOwner.id, pos: { ...this.ball.pos } });
    }

    for (const evt of phys.events) {
      if (evt.type === 'post') this._hitStop(FEEL_TUNING.HIT_STOP_POST);
      this._emitEvent(evt);
    }

    if (phys.goalScored) {
      this._handleGoalScored(phys.goalScored);
      return;
    }

    // a throw-in winding up holds the ball over the taker's head, behind the touchline he stands on: it is
    // in his hands, not out of play (it was read as out again and the same throw-in restarted forever)
    const throwInHeld = this.players.some((p) => p.kickWind?.deadBall && p.kickWind.kind === 'throwin');
    if (phys.outOfBounds && !throwInHeld && !this.mayhem) {
      // PRZYWILEJ KORZYŚCI on: out of play brings the free kick back (a corner for the fouled side stands)
      if (this.advantage && advantageBallOut(this, phys.outOfBounds)) return;
      this._setupSetPiece(phys.outOfBounds);
      return;
    }

    // Headers, diving headers and first-time volleys (aerials.js), before the normal pickup
    stepAerials(this, dt);

    // Resolve GK saves, tackle steals, and free ball pickups
    this._resolveBallInteractions();

    // Corner header duel (runs, take-off, the contact), wall-jump clock, short free kick's first-time shot
    postSpQte(this, dt);

    // Track possession time
    const posOwner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    if (posOwner) {
      this.stats.possessionSec[posOwner.team] += dt;
    } else if (this.ball.lastTouchTeam) {
      this.stats.possessionSec[this.ball.lastTouchTeam] += dt * 0.4;
    }

    // PRZYWILEJ KORZYŚCI: the window runs; the ball lost -> back to the free kick (fouls.js)
    if ((this.advantage || this.advantageEnd) && this.phase === 'playing') {
      stepAdvantage(this, dt);
      if (this.phase !== 'playing') return; // (brought back: the free kick is being set up)
    }

    // Refresh per-player flags cleanly for snapshot
    for (const p of this.players) {
      p.hasBall = this.ball.ownerId === p.id;
      p.isControlled = this.isControlledId(p.id);
      p.isPassTarget = p.id === this.passTargetIds[p.team];
      // ZASTAWIENIE: only on the ball
      if (p.shield && (!p.hasBall || !p.isControlled)) p.shield = false;
    }
    this._updateSwitchHints(dt);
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
      fouls: { ...this.stats.fouls },
      yellowCards: { ...this.stats.yellowCards },
      redCards: { ...this.stats.redCards },
    };
  }

  getState() {
    setSidesSwapped(this.sidesSwapped);
    // PODPOWIEDŹ ZMIANY: only in open play (a set piece leaves it stale), never once his side has the ball
    // again (a frame that ended early, a goal / hit stop, keeps last frame's hint)
    const hintOwner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) : null;
    const hintOn = this.phase === 'playing';
    const hintFor = (team) => {
      const id = hintOn && hintOwner?.team !== team ? this.switchHintIds[team] : null;
      return id && !this.isControlledId(id) ? id : null; // (control moved after it was worked out)
    };
    return {
      phase: this.phase,
      subsBoard: awaitingSubs(this), // ZMIANY W PRZERWIE: the line-up board holds the 2nd half
      setPieceType: this.setPiece ? this.setPiece.type : null,
      setPieceTeam: this.setPiece ? this.setPiece.team : null,
      setPiece: setPieceSnapshot(this.setPiece, this), // { type, team, takerId, stage, takerSet, ready, rt, shot.dm } | null
      spQte: spQteSnapshot(this), // corner header duel / wall jump QTE (setPieceQte.js) | null
      keeperUp: keeperUpSnapshot(this), // Bramkarz w pole karne: { team, id, ph: 'up' | 'back' } | null (keeperUp.js)
      clockSec: this.clockSec,
      displayClockSec: this.displayClockSec(), // HUD / scoreboard clock (extra time: 90:00+)
      // seconds of stoppage time played (clockSec stays at the end of the half meanwhile)
      stoppageSec: this.clockSec >= this._halfEndSec() ? this.stoppageSec : 0,
      half: this.half,
      halfDurationSec: this.halfDurationSec,
      extraTime: this.inExtraTime ? this.half - 2 : 0, // golden-goal period (1, 2, ...) or 0
      goldenGoal: Boolean(this.goldenGoal),
      firstLeg: this.firstLeg ? { ...this.firstLeg } : null, // a second leg (lateStart.js): the first leg's score
      shootout: shootoutSnapshot(this.shootout), // penalty shootout: { kicks, red, blue, next, done, winner } | null
      shootoutNext: Boolean(this._pendingShootout), // the break before it
      tactics: this.tactics ? { ...this.tactics } : null, // { red, blue } plan keys (tactics.js)
      advantage: advantageSnapshot(this), // PRZYWILEJ KORZYŚCI: { team, left, dur, mode } | { team, ended, t } | null
      momentum: momentumSnapshot(this), // doping meters { red, blue, boost: { red, blue } (sec left) }
      ...sidesSnapshot(), // sidesSwapped + attackDir { red, blue } (ends change at half time)
      score: { red: this.score.red, blue: this.score.blue },
      ball: {
        pos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
        vel: { x: this.ball.vel.x, y: this.ball.vel.y, z: this.ball.vel.z },
        radius: this.ball.radius,
        lastTouchTeam: this.ball.lastTouchTeam,
        lastTouchPlayer: this.ball.lastTouchPlayer,
        passTargetId: this.ball.passTargetId ?? null,
        curve: this.ball.curve || 0,
        topSpin: this.ball.topSpin || 0,
        shotInFlight: Boolean(this.ball.shotInFlight),
        touchSeq: this.ball.touchDribble ? this.ball.touchSeq || 0 : null, // PIŁKA ODKLEJONA: counts the touches (the drawn boot meets each one)
      },
      // + players sent off (fouls.js): walking off (sentOff), then gone (hidden: the scene hides them)
      players: [...this.players, ...this.sentOff].map((p) => ({
        id: p.id,
        team: p.team,
        slot: p.slot,
        isGK: p.isGK,
        data: p.data,
        sentOff: Boolean(p.sentOff),
        hidden: Boolean(p.offPitch),
        yellowCards: p.yellowCards || 0,
        captain: Boolean(p.captain), // OPASKA KAPITANA (captain.js): the armband
        pos: { x: p.pos.x, y: p.pos.y + (p.airY || 0), z: p.pos.z }, // airY: free-kick wall jump
        vel: { x: p.vel.x, y: p.vel.y, z: p.vel.z },
        yaw: p.yaw,
        speed: p.speed,
        animState: p.animState,
        jockey: Boolean(p.jockey),
        duelNow: Boolean(p.duelNow), // OBRONA JAKO POJEDYNEK (duel.js): the ball is off his foot, now!
        noFall: Boolean(p.noFall), // AMP FUTBOL: robbed cleanly (superTackle.js), no tumble
        shield: Boolean(p.shield), // ZASTAWIENIE PIŁKI CIAŁEM (shielding.js): back to the man, holding it up
        skillMove: skillMoveSnapshot(p), // { kind, t, dur, side } while a zwód runs (playerMesh.js poses)
        aerial: aerialSnapshot(p), // { kind, t, contactT, side } header / diving header (aerials.js)
        animTime: p.animTime,
        kickTimer: p.kickTimer,
        ...kickWindSnapshot(p), // kickKind / kickPower / kickContactIn (kickWind.js, playerMesh KICKS)
        tackleTimer: p.tackleTimer,
        tackleKind: p.tackleKind || null,
        stunTimer: p.stunTimer,
        slipT: p.slipT || 0, // POŚLIZG (slips.js): the stun is a slip (playerMesh.js pose)
        giant: Boolean(p.mayhemGiant), // ROZWAŁKA: OLBRZYM (the mushroom crate), drawn twice the size
        scale: p.mayhemScale || 1, // ROZWAŁKA: the „?” crate's big keeper / tiny man
        clone: Boolean(p.mayhemClone), // ROZWAŁKA: KLON (the fifth man, in his hologram glow)
        diveDir: p.diveDir,
        diveTimer: p.diveTimer,
        gkPose: p.gkPose || null,
        // WYJŚCIE NA ŻĄDANIE: "MOJA!" + his ring (only while a rival outfielder still has it: not on the frame he wins it)
        gkCalled: Boolean(p.isGK && p.gkCalled && this._keeperCallOn(p.team) && this._rivalCarrier(p.team)),
        gkTaunt: p.gkTaunt ? p.gkTaunt.t : 0, // the penalty keeper waving at the taker (playerMesh.js)
        croc: p.croc ? { u: p.croc.u, s: p.croc.s } : null, // KROKODYL ZA MUREM: lying behind the wall (playerMesh.js)
        gkDiveLift: p.gkDiveLift || 0,
        gkDiveTheta: p.gkDiveTheta || 0,
        gkDiveElapsed: p.gkDiveElapsed || 0,
        gkDiveDuration: p.gkDiveDuration || GK_TUNING.DIVE_DURATION,
        // save repertoire (gkSaves.js): technique while it runs, ball height, stretch, last contact
        gkSave: p.isGK && (p.diveTimer > 0 || p.gkDownTimer > 0) ? p.gkSaveKind || null : null,
        gkSaveY: p.isGK ? p.gkSaveY || 0 : 0,
        gkSaveReach: p.isGK ? p.gkSaveReach || 0 : 0,
        gkSaveSeq: p.isGK ? p.gkSaveSeq || 0 : 0,
        gkSaveRes: p.isGK ? p.gkSaveRes || null : null,
        gkSaveSpec: Boolean(p.isGK && p.gkSaveSpec),
        stamina: p.stamina,
        hasBall: p.hasBall,
        isControlled: p.isControlled,
        seatTag: this.seats && p.isControlled ? this._seatTagOf(p) : null, // MECZ WE CZWORO: whose man (the device)
        isPassTarget: p.isPassTarget,
        isSwitchHint: p.id === hintFor(p.team), // PODPOWIEDŹ ZMIANY (playerMesh.js)
        oneTwoFor: p.oneTwo && p.oneTwo.t > 0 ? p.oneTwo.receiverId : null, // klepka run: for whom (playCues.js)
        ftAct: p.ftAct || null, // full-time ceremony (whistleWindDown.js): 'joy' | 'walk' | 'shake' | 'hug' | 'applaud'
        ftT: p.ftAct ? p.ftT || 0 : 0,
      })),
      controlledId: this.controlledIds.red,
      controlledIds: { red: this.controlledIds.red, blue: this.controlledIds.blue },
      localVersus: this.localVersus, // MECZ WE DWÓCH: the camera keeps to the ball (no one player favoured)
      blind: this.blind ? blindSnapshot(this) : null, // BLIND FUTBOL
      amp: Boolean(this.amp), // AMP FUTBOL
      mayhem: this.mayhem ? mayhemSnapshot(this) : null, // ROZWAŁKA: walls, meters, crates, scorched ground, SMOCZYCA
      passTargetIds: { red: this.passTargetIds.red, blue: this.passTargetIds.blue },
      switchHintIds: hintOn ? { red: hintFor('red'), blue: hintFor('blue') } : null,
      shotCharge: this._charge.red.value,
      shotCharges: { red: this._charge.red.value, blue: this._charge.blue.value },
      // IDEALNY MOMENT STRZAŁU: the green window on the power bar while charging ({ lo, hi } | null)
      shotSweet: sweetSnapshot(this._charge.red),
      shotSweets: { red: sweetSnapshot(this._charge.red), blue: sweetSnapshot(this._charge.blue) },
      // the through ball's power bar (hold W / Y) and its green window (the assisted lead)
      passCharge: this._throughCharge.red.value,
      passCharges: { red: this._throughCharge.red.value, blue: this._throughCharge.blue.value },
      passSweet: this._throughCharge.red.sweet,
      passSweets: { red: this._throughCharge.red.sweet, blue: this._throughCharge.blue.sweet },
      scorers: this.scorers.map((s) => ({ ...s })),
      cards: this.cards.map((c) => ({ ...c })), // bookings: { team, playerId, player, card, secondYellow, minute }
      // (ROZWAŁKA: the two a side who sit out its 4 na 4 wait in sentOff, but no one is sent off; no red cards on the scorebug)
      sentOffCount: {
        red: this.sentOff.filter((p) => p.team === 'red' && !p.benched).length,
        blue: this.sentOff.filter((p) => p.team === 'blue' && !p.benched).length,
      },
      stats: this._cloneStats(),
      lastGoal: this.lastGoal ? { ...this.lastGoal, pos: { ...this.lastGoal.pos }, score: { ...this.lastGoal.score } } : null,
      paused: this.paused,
      // full time: seconds of whistle wind-down left before the summary opens (whistleWindDown.js)
      whistleWindDown: this.phase === 'fulltime' && this.windDown ? this.windDown.left : 0,
      // full time: seconds since the whistle while the ceremony runs (scene camera), else null
      fullTimeT: this.phase === 'fulltime' && this.windDown?.kind === 'fulltime' && this.windDown.left > 0 ? this.windDown.t : null,
      difficulty: this.difficultyKey,
      ...adaptiveSnapshot(this), // aiIntensity (-1..1), aiTarget, aiDominance, aiHeatSeq (HUD cue)
      ...keeperLearnSnapshot(this), // gkLearnSeq, gkLearnTeam (HUD cue: the keeper has read a finish)
      fx: { shakeSeq: this.fx.shakeSeq, shake: this.fx.shake, hitStop: this.hitStopTimer > 0 },
    };
  }

  dispose() {
    this.input.dispose();
    this.players = [];
    this.phase = 'idle';
  }
}
