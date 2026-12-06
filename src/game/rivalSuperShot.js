// Rival SUPER STRZAŁ + our keeper's SUPER OBRONA.
//
// The blue AI has a super shot too, and our (red) keeper can stop it:
//   - Blue stars (AI_SUPER): blue earns one star per WINS_PER_STAR ball wins (successful tackles +
//     interceptions by any blue player; rarer on Easy). Three stars = the threat is on: the small
//     "SUPER ☆☆☆" meter in the blue box of the scorebug glows. A blue outfielder holding the ball in
//     the zone (ZONE_*), with no red defender on top of him, then fires at a random moment (FIRE_RATE
//     per second, a bit more when the adaptive AI is heated) — never during a set piece, a red super /
//     hiper shot, a replay or a celebration; at most MAX_PER_MATCH per match, COOLDOWN between two.
//   - Keeper stars (KEEPER_STARS): every save by our keeper ('save' event, team red) = 1 star, up to 3
//     ("BRAMKARZ ★★☆" chip on the player card). They stay until used (across half time; reset per match).
//   - The shot: the red super shot's cinematic (superShot.js, this class extends it with team 'blue'),
//     blue-themed — over-the-shoulder intro with a blue "SUPER STRZAŁ!" title + the shooter's name, the
//     AI picks a corner away from our keeper, wind-up, strike, freeze, chase camera, reverse shot from
//     inside our goal.
//   - SUPER OBRONA (SUPER_SAVE): if our keeper had 3 stars when it was fired, they are spent and, right
//     after the cut to the reverse shot, the world drops into slow motion with the HIPER STRZAŁ timing
//     ring (re-labelled "SUPER OBRONA", same timing values) over the incoming ball — D / Space, pad X,
//     touch shoot button ("Obrona"). The keeper's dive waits for the press. Grade -> save odds P_SAVE
//     (perfect 95 %, good 60 %, early / late 15 %, no press 0). Save: full-stretch dive, the gloves
//     meet the ball, flash + brick sparks + crowd roar, "SUPER OBRONA!" + keeper's name, the ball
//     parried over the bar / round the post (corner) or, on a perfect press sometimes, caught (keeper's
//     ball); then the camera and control come back. Miss: his arms break into bricks and it goes in
//     (normal goal flow, no replay). Without keeper stars a save is a P_SAVE_NO_STARS fluke.
//   - SUPER RZUT WOLNY (game/superFreeKick.js, superFreeKickCore.js): on blue's direct free kick, when the shot
//     above is on (3 blue stars, MAX_PER_MATCH, COOLDOWN, MIN_CLOCK: it counts as one of them), the AI taker
//     goes for the super free kick SUPER_FK_AI.P_TAKE of the time (Easy 50 %, Normal 65 %, Hard 80 %) at the
//     moment it would take the kick (engine.onAiSuperFreeKick, setPieces.js): the run-up, our wall smashed (the
//     heads off), our keeper and the net broken. Our keeper's SUPER OBRONA ring is the only defence, at
//     SUPER_FK_SAVE (perfect 50 %, good 20 %, early / late 4 %, no press 3 %); without his stars: 95 % goal,
//     3 % a save, 2 % the post. "Uwaga: rywal bije super rzut wolny!" + the blue "Super rzut wolny!" title.
//     Its goals get the goal replay (replay.js, fkShots) like ours.
//
// main.js: new RivalSuperShot({ engine, world, audio, superShot, isBusy, onToast }); preUpdate(dt) ->
// time scale, update(state, dt), handleEvent(evt), deferCelebration(fn), resetMatch(), cancel(), active.
//
// Debug (?debug=1): window.__superSave — status(), fillKeeper(n), fillBlue(n), stage(opts) (blue
// attacker on the ball in the zone, fires at once), force() (fire at the next valid moment, ignoring
// rarity gates), forceOutcome('save' | 'goal' | null), forceCatch(true | false | null),
// autoPress(offsetSec | null), press(), cancel(), freeKick(dist, z, { keeper }) (a blue direct free kick the
// AI takes as a super free kick; also window.__superShot.rivalFreeKick(dist, z, opts)).
import * as THREE from 'three';
import { PITCH, BALL_RADIUS, GK_TUNING } from './constants.js';
import { setBallTouch } from './physics.js';
import { yawFromDir } from './ai.js';
import { attackDir } from './sides.js';
import { sequenceGapOpen } from './sequenceGap.js';
import { SuperShot, SUPER_TUNING } from './superShot.js';
import { fkEngageRival, fkReset } from './superFreeKick.js';
import { SUPER_FK_SAVE, SUPER_FK_AI, isSuperFkSetPiece } from './superFreeKickCore.js';
import { HYPER_TUNING } from './hyperShot.js';
import { KeeperStarsChip, RivalStarsMeter, SuperSaveQteHud } from '../ui/superSaveHud.js';
import { getSurname } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

export const KEEPER_STARS = Object.freeze({
  STARS: 3, // saves needed for a super save
  PER_SAVE: 1,
});

export const AI_SUPER = Object.freeze({
  STARS: 3,
  // blue ball wins (tackles + interceptions) per star; fractions carry over. Measured ~1–2 blue ball wins
  // per minute of play, i.e. 3 stars about once a 2 x 2 min match on Normal, sooner on Hard, rarely on Easy
  WINS_PER_STAR: { easy: 4, normal: 2, hard: 1.5 },
  MAX_PER_MATCH: { easy: 1, normal: 1, hard: 2 },
  FIRE_RATE: { easy: 0.45, normal: 0.8, hard: 1.3 }, // per s of game time while a chance is on
  HEAT_FIRE_BONUS: 0.6, // FIRE_RATE x (1 + this * adaptive intensity > 0)
  MIN_CLOCK: 25, // s of match clock before the first one
  COOLDOWN: 45, // s of play between two
  ZONE_MAX_DIST: 25, // from our goal centre
  ZONE_MAX_ANGLE_DEG: 52,
  ZONE_MIN_DX: 5, // not from on top of the keeper
  MIN_POSSESSION: 0.4, // s blue has had the ball
  CLEAR_RADIUS: 1.3, // no red player closer than this to the shooter
  INTRO_SEC: 1.2, // s real: over-the-shoulder intro + title before the wind-up
  TARGET_Y_HIGH: [1.75, 2.2],
  TARGET_Y_LOW: [0.7, 1.0],
  P_HIGH: 0.6,
  TARGET_Z: [2.2, 2.85],
});

export const SUPER_SAVE = Object.freeze({
  // QTE (real seconds; ring timing shared with the HIPER STRZAŁ, hyperShot.js)
  QTE_AT: SUPER_TUNING.CUT_TO_REVERSE + 0.03, // flight progress (after the cut to the reverse shot)
  QTE_TIME_SCALE: 0.03,
  QTE_RAMP: HYPER_TUNING.QTE_RAMP,
  QTE_SEC: HYPER_TUNING.QTE_SEC,
  QTE_ARM: HYPER_TUNING.QTE_ARM,
  LATE_SEC: HYPER_TUNING.LATE_SEC,
  PERFECT: HYPER_TUNING.PERFECT,
  GOOD: HYPER_TUNING.GOOD,
  RING_START: HYPER_TUNING.RING_START,
  RESUME_SEC: 0.35, // QTE slow motion -> the flight's own slow motion
  // odds
  P_SAVE: { perfect: 0.95, good: 0.6, early: 0.15, late: 0.15, miss: 0 },
  P_SAVE_NO_STARS: 0.07, // keeper without stars (a goal ~93 % of the time)
  P_CATCH: { perfect: 0.4, good: 0.1 }, // of the saves: held instead of parried
  // after the save
  HOLD_SEC: 1.9, // s real on the keeper before the camera / control come back
  HOLD_TIME_SCALE: 0.3,
  CAM_BLEND: 0.55,
  PARRY_SPEED_Z: 13, // round the post
  TIP_SPEED_Y: 10.5, // over the bar
});

const AI = AI_SUPER;
const SV = SUPER_SAVE;
const ST = SUPER_TUNING;
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.GOAL_HALF_WIDTH;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (obj, key, fallback = 'normal') => obj[key] ?? obj[fallback];

export class RivalSuperShot extends SuperShot {
  constructor({ engine, world, audio = null, superShot = null, isBusy = null, onToast = null } = {}) {
    super({
      engine,
      world,
      audio,
      onToast,
      team: 'blue',
      fx: superShot?.fx || null,
      sfx: superShot?.sfx || null,
      hud: superShot?.hud || null,
    });
    this._sharedFx = Boolean(superShot?.fx);
    this._sharedSfx = Boolean(superShot?.sfx);
    this._sharedHud = Boolean(superShot?.hud);
    this.isBusy = isBusy;
    this.meter = new RivalStarsMeter({ maxStars: AI.STARS });
    this.keeperChip = new KeeperStarsChip({ maxStars: KEEPER_STARS.STARS });
    this.qteHud = new SuperSaveQteHud();
    this.bannerHud = superShot?.qteHud || null; // "Mur rozbity!" / "Słupek!" over the film (ours has the banner)
    if (superShot) superShot.rival = this; // window.__superShot.rivalFreeKick
    // SUPER RZUT WOLNY: the AI taker on blue's direct free kick asks first (setPieces.js)
    engine.onAiSuperFreeKick = (taker, sp) => this._tryFreeKick(taker, sp);
    this._forceFk = false;

    this.stars = 0; // blue
    this.wins = 0; // blue ball wins towards the next star
    this.kStars = 0; // our keeper
    this.used = 0;
    this.cooldown = 0;
    this.qte = null;
    this.qteDone = true;
    this.grade = null;
    this.outcome = null;
    this.lastResult = null;
    this.history = [];
    this._forceOutcome = null;
    this._forceCatch = null;
    this._autoPress = null;
    this._forceNext = false;

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    if (params?.get('debug') === '1') window.__superSave = this;
    this._syncMeters();
  }

  // ===========================================================================
  // Public
  // ===========================================================================
  resetMatch() {
    this.cancel();
    this.stars = 0;
    this.wins = 0;
    this.kStars = 0;
    this.used = 0;
    this.cooldown = 0;
    this.history = [];
    this.lastResult = null;
    this._forceNext = false;
    this._syncMeters();
  }

  handleEvent(evt) {
    if (!evt || this.phase !== 'idle') return;
    const e = this.engine;
    if (evt.type === 'save' && evt.team === 'red' && !evt.superSave) {
      const gk = e.players.find((p) => p.id === evt.playerId);
      if (gk?.isGK) this._awardKeeper();
    } else if ((evt.type === 'tackle' && evt.success && evt.team === 'blue') || (evt.type === 'interception' && evt.team === 'blue')) {
      this._awardBlue();
    }
  }

  status() {
    const e = this.engine;
    return {
      phase: this.phase,
      t: +this.t.toFixed(3),
      timeScale: +this.timeScale.toFixed(3),
      stars: this.stars,
      wins: this.wins,
      kStars: this.kStars,
      armed: Boolean(this.armed),
      qte: this.qte?.on ? +this.qte.t.toFixed(3) : null,
      grade: this.grade,
      outcome: this.outcome,
      result: this.lastResult,
      used: this.used,
      cooldown: +this.cooldown.toFixed(2),
      shooterId: this.shooter?.id || null,
      gkId: this.gk?.id || null,
      D: this.D,
      lock: Boolean(e.userControlLock),
      ballFlag: Boolean(e.ball?.superShot),
      contact: Boolean(this.contacted),
      saved: Boolean(this.saved),
      variant: this.variant || null,
      fk: this._fk ? { wall: this._fk.wallIds.length, smashed: this._fk.smashRT != null, heads: this._fkHeads?.popped || 0, throughNet: Boolean(this._fk.net) } : null,
      fkArmed: this._forceFk,
    };
  }

  fillKeeper(n = KEEPER_STARS.STARS) {
    this.kStars = clamp(n | 0, 0, KEEPER_STARS.STARS);
    this._syncMeters();
    return this.status();
  }

  fillBlue(n = AI.STARS) {
    this.stars = clamp(n | 0, 0, AI.STARS);
    this._syncMeters();
    return this.status();
  }

  /** Debug: fire at the next valid moment (skips the rarity gates: cooldown, clock, per-match cap, chance). */
  force(on = true) {
    this._forceNext = Boolean(on);
    if (on && this.stars < AI.STARS) this.fillBlue();
    return this._forceNext;
  }

  forceOutcome(o) {
    this._forceOutcome = o === 'save' || o === 'goal' ? o : null;
    return this._forceOutcome;
  }

  forceCatch(v) {
    this._forceCatch = v == null ? null : Boolean(v);
    return this._forceCatch;
  }

  /** Debug: press automatically `offset` s (real) after the sweet spot (negative = early); null = off. */
  autoPress(offset) {
    this._autoPress = Number.isFinite(offset) ? offset : null;
    return this._autoPress;
  }

  press() {
    if (this.qte?.on) this._resolveQte(this.qte.t - SV.QTE_SEC);
  }

  /**
   * Debug: put a blue outfielder on the ball in the zone and fire at once.
   * opts: { dist = 17, z = 4, keeper = null (fill the keeper stars when true / empty when false) }
   */
  stage({ dist = 17, z = 4, keeper = null } = {}) {
    const e = this.engine;
    if (!e?.players?.length) return null;
    this.cancel();
    if (e.paused) e.togglePause(false);
    e.phase = 'playing';
    e.setPiece = null;
    e.setPieceLive = false;
    e.hitStopTimer = 0;
    if (keeper === true) this.kStars = KEEPER_STARS.STARS;
    else if (keeper === false) this.kStars = 0;
    const D = attackDir('blue');
    const s = e.players.find((p) => p.team === 'blue' && p.slot === 'FWD') || e.players.find((p) => p.team === 'blue' && !p.isGK);
    const gk = e.players.find((p) => p.team === 'red' && p.isGK);
    if (!s || !gk) return null;
    for (const p of e.players) {
      p.scripted = false;
      p.stunTimer = 0;
      p.diveTimer = 0;
      p.gkPose = null;
      p.hasBall = false;
      p.vel.x = 0;
      p.vel.z = 0;
    }
    s.pos.x = D * (HL - dist);
    s.pos.z = z;
    gk.pos.x = D * (HL - 1.2);
    gk.pos.z = 0;
    // nobody on top of the shooter
    for (const p of e.players) {
      if (p === s || p === gk) continue;
      if (Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z) < 3.5) p.pos.x -= D * 5;
    }
    e.ball.pos.x = s.pos.x + D * 0.6;
    e.ball.pos.y = BALL_RADIUS;
    e.ball.pos.z = s.pos.z;
    e.ball.vel.x = 0;
    e.ball.vel.y = 0;
    e.ball.vel.z = 0;
    e.ball.superShot = false;
    e.ball.hyperShot = false;
    e._giveBallTo?.(s);
    this.stars = AI.STARS;
    this._engageRival(s, gk);
    return this.status();
  }

  /**
   * Debug: a direct free kick for blue `dist` from our goal, `z` across; the AI takes it as a super free kick
   * (whatever its stars / count / cooldown / the odds). opts.keeper: true fills our keeper's stars (the SUPER
   * OBRONA ring), false empties them, null leaves them.
   */
  freeKick(dist = 18, z = 3, { keeper = null } = {}) {
    const e = this.engine;
    if (this.phase !== 'idle' || !e?.players?.length) return null;
    if (e.paused) e.togglePause(false);
    if (e.phase !== 'playing') return null;
    if (keeper === true) this.kStars = KEEPER_STARS.STARS;
    else if (keeper === false) this.kStars = 0;
    this.stars = AI.STARS;
    this._forceFk = true;
    this._syncMeters();
    const D = attackDir('blue');
    const x = D * (HL - Math.max(6, Math.min(21, dist)));
    const fouler = e.players.find((p) => p.team === 'red' && !p.isGK);
    const victim = e.players.find((p) => p.team === 'blue' && !p.isGK);
    e._setupSetPiece?.({ type: 'free_kick', team: 'blue', pos: { x, z }, foul: { foulerId: fouler?.id, victimId: victim?.id } });
    return e.setPiece?.type || null;
  }

  // ===========================================================================
  // SUPER RZUT WOLNY (game/superFreeKick.js): engine.onAiSuperFreeKick
  // ===========================================================================
  /** The AI taker is about to take blue's direct free kick: the super free kick instead? (true = taken over) */
  _tryFreeKick(taker, sp) {
    const e = this.engine;
    if (this.phase !== 'idle' || !isSuperFkSetPiece(e, sp, this.team)) return false;
    if (!taker || taker.team !== this.team || taker.isGK) return false;
    if (e.isHumanTeam ? e.isHumanTeam(this.team) : this.team === 'red') return false;
    if (!this._forceFk) {
      // its super shot's rules: the stars, the count per match, the spacing, not in the first moments
      const key = e.difficultyKey;
      if (this.stars < AI.STARS || this.isBusy?.()) return false;
      if (this.cooldown > 0 || this.used >= pick(AI.MAX_PER_MATCH, key)) return false;
      if ((e.clockSec || 0) < AI.MIN_CLOCK) return false;
      const goalX = Number.isFinite(sp.goalX) ? sp.goalX : attackDir(this.team) * HL;
      if (Math.hypot(goalX - sp.restPos.x, sp.restPos.z) > SUPER_FK_AI.MAX_DIST) return false;
      if (Math.random() >= pick(SUPER_FK_AI.P_TAKE, key)) return false;
    }
    this._forceFk = false;
    this.stars = Math.max(this.stars, AI.STARS);
    if (!fkEngageRival(this, taker, sp)) return false;
    this.onToast?.(t('Uwaga: rywal bije super rzut wolny!'), 2200);
    return true;
  }

  // ===========================================================================
  // Stars
  // ===========================================================================
  _syncMeters() {
    this.meter.set(this.stars, this.stars >= AI.STARS);
    this.keeperChip.set(this.kStars, this.kStars >= KEEPER_STARS.STARS);
  }

  _awardBlue() {
    if (this.stars >= AI.STARS) return;
    this.wins += 1;
    const per = pick(AI.WINS_PER_STAR, this.engine.difficultyKey);
    if (this.wins < per) return;
    this.wins -= per;
    this.stars += 1;
    if (this.stars >= AI.STARS) this.onToast?.(t('Uwaga: rywal ma super strzał!'), 2200);
  }

  _awardKeeper() {
    if (this.kStars >= KEEPER_STARS.STARS) return;
    this.kStars = Math.min(KEEPER_STARS.STARS, this.kStars + KEEPER_STARS.PER_SAVE);
    if (this.kStars >= KEEPER_STARS.STARS) {
      this.onToast?.(t('Bramkarz gotowy na super obronę!'), 2200);
      this.sfx.whoosh(0.5, { from: 600, to: 5000, vol: 0.1 });
    }
  }

  // ===========================================================================
  // Trigger (idle)
  // ===========================================================================
  _idleUpdate(state, d) {
    this._syncMeters();
    if (this._fxLinger) {
      this.fx.update(d, d, null);
      this._fxLinger = Math.max(0, this._fxLinger - d);
    }
    const e = this.engine;
    if (!state || e.paused || e.phase !== 'playing') return;
    // game time (red super / hiper slow motion counts at its scale; they block the trigger anyway)
    const g = d * (this.world?.timeScale ?? 1);
    this.cooldown = Math.max(0, this.cooldown - g);
    this._tryTrigger(g);
  }

  _activeHud() {
    this._syncMeters();
  }

  _inAiZone(p) {
    const dx = (this.GX - p.pos.x) * this.D; // distance out from the goal line blue attacks (ours)
    if (dx < AI.ZONE_MIN_DX) return false;
    const az = Math.abs(p.pos.z);
    if (Math.hypot(dx, az) > AI.ZONE_MAX_DIST) return false;
    return (Math.atan2(az, dx) * 180) / Math.PI <= AI.ZONE_MAX_ANGLE_DEG;
  }

  _tryTrigger(g) {
    const e = this.engine;
    if (this.stars < AI.STARS) return;
    if (e.setPiece || e.setPieceLive || e.userControlLock || e.hitStopTimer > 0) return;
    if (e.ball?.superShot || e.ball?.hyperShot) return;
    if (this.isBusy?.()) return;
    const key = e.difficultyKey;
    if (!this._forceNext) {
      if (!sequenceGapOpen(e)) return; // spaced from the last sequence (sequenceGap.js)
      if (this.cooldown > 0 || this.used >= pick(AI.MAX_PER_MATCH, key)) return;
      if ((e.clockSec || 0) < AI.MIN_CLOCK) return;
    }
    const owner = e.ball?.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!owner || owner.team !== 'blue' || owner.isGK || owner.scripted) return;
    if (e._possTeam !== 'blue' || (e._possSec || 0) < AI.MIN_POSSESSION) return;
    if (owner.kickTimer > 0 || owner.stunTimer > 0 || owner.tackleTimer > 0) return;
    if (!this._inAiZone(owner)) return;
    for (const p of e.players) {
      if (p.team !== 'red' || p.isGK) continue;
      if (Math.hypot(p.pos.x - owner.pos.x, p.pos.z - owner.pos.z) < AI.CLEAR_RADIUS) return;
    }
    const gk = e.players.find((p) => p.isGK && p.team === 'red');
    if (!gk) return;
    if (!this._forceNext) {
      const heat = Math.max(0, e.adaptive?.intensity || 0);
      const rate = pick(AI.FIRE_RATE, key) * (1 + AI.HEAT_FIRE_BONUS * heat);
      if (Math.random() >= 1 - Math.exp(-rate * g)) return;
    }
    this._forceNext = false;
    this._engageRival(owner, gk);
  }

  // ===========================================================================
  // Engage: intro (non-interactive aim) -> the base class's wind-up / strike / flight
  // ===========================================================================
  _engageRival(p, gk) {
    const e = this.engine;
    const w = this.world;
    this._dir = attackDir('blue');
    this.stars = 0;
    this.wins = 0;
    this.used += 1;
    this.cooldown = AI.COOLDOWN;
    this.shooter = p;
    this.gk = gk;
    this.phase = 'aim';
    this.t = 0;
    this.contacted = false;
    this.saved = false;
    this.goalSeen = false;
    this.deferred = null;
    this.plan = null;
    this.knock = null;
    this.qte = null;
    this._resumeT = null;
    this.grade = null;
    this.lastResult = null;
    this._fxLinger = 0;
    // our keeper's stars: spent on this shot -> the save QTE
    this.armed = this.kStars >= KEEPER_STARS.STARS;
    if (this.armed) this.kStars = 0;
    this.qteDone = !this.armed;
    this.outcome = this._forceOutcome ?? (this.armed ? null : Math.random() < SV.P_SAVE_NO_STARS ? 'save' : 'goal');

    e.userControlLock = true;
    e._resetShotCharge?.();
    e.input.consumeActions();
    p.scripted = true; // the AI leaves him alone (posed by the cinematic)
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
    p.kickTimer = 0;
    p.stealImmuneTimer = 9;
    p.yaw = yawFromDir(this.GX - p.pos.x, -p.pos.z, p.yaw);

    // the AI picks a corner away from our keeper
    const side = gk.pos.z >= 0.3 ? -1 : gk.pos.z <= -0.3 ? 1 : Math.random() < 0.5 ? -1 : 1;
    const Y = Math.random() < AI.P_HIGH ? AI.TARGET_Y_HIGH : AI.TARGET_Y_LOW;
    this.aim = { y: rand(Y[0], Y[1]), z: side * rand(AI.TARGET_Z[0], AI.TARGET_Z[1]) };

    const cc = w.cameraController;
    this.camStart = {
      pos: cc.camera.position.clone(),
      look: cc.currentLook.clone(),
      fov: cc.camera.fov,
    };
    this.fx.setTheme?.('blue');
    this.fx.setCamera(this.camStart.pos, this.camStart.look, this.camStart.fov, 0);
    this.fx.update(0, 0, null);
    cc.setCinematic(this.fx.pose);
    this.camSide = this._cameraSide(p);

    const pf = w.postfx;
    pf?.setGrade({ saturation: 0.32, tint: [0.9, 0.98, 1.2] }, { rate: 5 });
    pf?.setCinematic(0.9);

    this.sfx.enter();
    this.sfx.setMuffle(1, 0.12);
    this.sfx.setHeartbeat(true);
    e.rumble?.({ duration: 160, strong: 0.25, weak: 0.5 });

    this.hud.reset();
    this.hud.theme({ word: t('Super strzał!'), team: 'blue', sub: this._name(p) });
    this.hud.cine(true);
    this.hud.title(true);
    this.fx.setGoalDir?.(this.D);

    this.shooterVisual = w.playerById?.get(p.id) || null;
    if (this.shooterVisual) this.shooterVisual.poseOverride = (v) => this._poseShooter(v);
    this.gkVisual = w.playerById?.get(gk.id) || null;
  }

  _name(p) {
    const n = getSurname(p?.data) || '';
    const num = p?.data?.num ? `#${p.data.num} ` : '';
    return `${num}${n}`.trim();
  }

  /** The intro replaces the red aim phase: no reticle, the AI fires after INTRO_SEC. */
  _aimStep() {
    this.engine.input.consumeActions();
    if (this.t >= AI.INTRO_SEC) this._fire();
  }

  // ===========================================================================
  // Save QTE (during the flight, after the cut to the reverse shot)
  // ===========================================================================
  _flightScale(d, acts) {
    if (this.qte?.on) return this._qteStep(d, acts);
    if (!this.qteDone && !this.contacted && this.cut && this._progress() >= SV.QTE_AT) {
      this._startQte();
      return this._qteStep(0, null);
    }
    let ts = super._flightScale(d);
    if (this._resumeT != null && !this.contacted) {
      this._resumeT += d;
      ts = lerp(SV.QTE_TIME_SCALE, ts, smooth(0, SV.RESUME_SEC, this._resumeT));
    }
    return ts;
  }

  _startQte() {
    const e = this.engine;
    this.qte = { on: true, t: 0, ts0: this.timeScale || ST.CHASE_TIME_SCALE, autoFired: false };
    e.input.consumeActions();
    const info = e.getGamepadInfo?.();
    this.qteHud.showQte(e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.qteHud.vignette(true);
    this.hud.speedLines(0);
    this.sfx.setHeartbeat(true);
    this.sfx.setMuffle(0.85, 0.1);
    e.rumble?.({ duration: 140, strong: 0.2, weak: 0.45 });
  }

  _qteStep(d, acts) {
    const q = this.qte;
    q.t += d;
    let pressed = Boolean(acts?.shootPressed) && q.t >= SV.QTE_ARM;
    if (this._autoPress != null && !q.autoFired && q.t >= SV.QTE_SEC + this._autoPress) {
      q.autoFired = true;
      pressed = true;
    }
    const ts = lerp(q.ts0, SV.QTE_TIME_SCALE, smooth(0, SV.QTE_RAMP, q.t));
    if (pressed) this._resolveQte(q.t - SV.QTE_SEC);
    else if (q.t > SV.QTE_SEC + SV.LATE_SEC) this._resolveQte(null);
    return ts;
  }

  /** err = press time − sweet spot (s real); null = no press. */
  _resolveQte(err) {
    const q = this.qte;
    if (!q?.on) return;
    q.on = false;
    this.qteDone = true;
    this._resumeT = 0;
    let grade;
    if (err == null) {
      grade = 'miss';
    } else {
      const a = Math.abs(err);
      grade = a <= SV.PERFECT ? 'perfect' : a <= SV.GOOD ? 'good' : err < 0 ? 'early' : 'late';
    }
    this.grade = grade;
    this.qteHud.grade(grade === 'miss' ? 'late' : grade);
    this.qteHud.hideQte();
    this.qteHud.vignette(false);
    // (a super free kick: a foul + the super power, far harder to stop: SUPER_FK_SAVE)
    const odds = this._fk ? SUPER_FK_SAVE : SV.P_SAVE;
    this.outcome = this._forceOutcome ?? (Math.random() < odds[grade] ? 'save' : 'goal');
    const good = grade === 'perfect' || grade === 'good';
    this.engine.rumble?.({ duration: grade === 'perfect' ? 260 : 160, strong: good ? 0.7 : 0.4, weak: 0.6 });
    this.sfx.setHeartbeat(false);
    this.sfx.setMuffle(0.3, 0.1);
    this.sfx.whoosh(0.35, { from: 900, to: 5200, vol: grade === 'perfect' ? 0.3 : 0.18 });
  }

  _updateQteHud() {
    const cam = this.world.cameraController?.camera;
    const q = this.qte;
    if (!cam || !q?.on) return;
    const b = this.engine.ball.pos;
    const p = this._v.set(b.x, Math.max(BALL_RADIUS, b.y), b.z);
    p.project(cam);
    const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
    const W = rect?.width || window.innerWidth;
    const H = rect?.height || window.innerHeight;
    const x = (rect?.left || 0) + ((p.x + 1) / 2) * W;
    const y = (rect?.top || 0) + ((1 - p.y) / 2) * H;
    const e = q.t - SV.QTE_SEC;
    const k = e <= 0 ? lerp(SV.RING_START, 1, q.t / SV.QTE_SEC) : 1 - (e / SV.LATE_SEC) * 0.3;
    const info = this.engine.getGamepadInfo?.();
    this.qteHud.setDevice(this.engine.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.qteHud.updateQte(clamp(x, 70, W - 70), clamp(y, 120, H - 110), k, Math.abs(e) <= SV.GOOD);
  }

  // ===========================================================================
  // Keeper
  // ===========================================================================
  _scriptKeeper(simDt) {
    if (this.phase === 'saved') {
      this._savedKeeper(simDt);
      return;
    }
    const plan = this.plan;
    // the dive waits for the player's press (it starts the moment the QTE is answered)
    if (plan && !this.qteDone && !plan.diving) plan.diveStart = Math.max(plan.diveStart, plan.t + simDt + 1e-4);
    super._scriptKeeper(simDt);
  }

  _savedKeeper(simDt) {
    const gk = this.gk;
    if (!gk || simDt <= 0) return;
    gk.pos.y = 0;
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
    if (gk.gkDiveKind === 'dive') {
      gk.gkDiveElapsed += simDt;
      gk.diveTimer = 3;
    }
  }

  _contact() {
    if (this.qte?.on) this._resolveQte(null); // the ball got there before a press
    if (this.outcome === 'save' && this.engine.phase !== 'goal') {
      this._superSave();
      return;
    }
    super._contact();
    this.lastResult = 'goal';
  }

  /** The gloves meet the ball: parried over the bar / round the post, or held. */
  _superSave() {
    const e = this.engine;
    const b = e.ball;
    const gk = this.gk;
    const D = this.D;
    this.contacted = true;
    this.saved = true;
    this.contactT = 0;
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    const grade = this.grade;
    const heroic = this.armed && (grade === 'perfect' || grade === 'good');
    const caught = this._forceCatch ?? Math.random() < (SV.P_CATCH[grade] || 0);
    const cz = b.pos.z;
    const cy = b.pos.y;
    const side = Math.sign(cz) || this.plan?.dir || 1;
    let kind;
    setBallTouch(b, gk);
    if (caught) {
      e._giveBallTo?.(gk, { isGKCatch: true });
      b.vel.x = 0;
      b.vel.y = 0;
      b.vel.z = 0;
      b.curve = 0;
      b.superShot = false;
      kind = 'catch';
      this._parrySide = side;
    } else {
      const dLine = Math.max(0.35, D * (D * HL - b.pos.x)); // to the goal line
      let vx;
      let vy;
      let vz;
      if (cy > 1.95) {
        // tipped over the bar
        vy = SV.TIP_SPEED_Y;
        vx = D * clamp(dLine / 0.3, 2.5, 8);
        vz = b.vel.z * 0.2 + side * 1.2;
        kind = 'tip';
      } else {
        // pushed round the post: reaches the line only once it is clear of the post
        const need = Math.max(0.6, HW + 1.3 - Math.abs(cz));
        vz = side * SV.PARRY_SPEED_Z;
        vx = D * clamp(dLine / (need / SV.PARRY_SPEED_Z), 2.2, 8);
        vy = 2.8;
        kind = 'parry_wide';
      }
      b.ownerId = null;
      b.vel.x = vx;
      b.vel.y = vy;
      b.vel.z = vz;
      b.curve = 0;
      b.shotInFlight = false;
      b.shotTeam = null;
      b.passTargetId = null;
      b.pickupIgnoreId = gk.id;
      b.pickupCooldown = 0.8;
      b.nearMissReported = true;
      // ball.superShot stays on while it flies out (no pickups, no second keeper contact)
      this._parrySide = Math.sign(vz) || side;
    }
    gk.gkSaveCooldown = GK_TUNING.SAVE_COOLDOWN ?? 0.4;
    e.stats.saves.red += 1;
    e._emitEvent?.({ type: 'save', team: 'red', playerId: gk.id, pos: { ...b.pos }, caught, kind, spectacular: true, superSave: true, shotSpeed: speed });
    this.lastResult = 'save';
    this.history.push({ armed: Boolean(this.armed), grade, outcome: this.outcome, result: 'save', kind });

    // FX: flash, gold rings, brick sparks, roar
    const pos = this._ball.set(b.pos.x, Math.max(BALL_RADIUS, b.pos.y), b.pos.z);
    const n = this._v2.set(-D, 0, 0);
    const gold = new THREE.Color('#ffd76a');
    this.fx.ring(pos, n, { from: 0.2, to: 3.4, dur: 0.5, color: gold });
    this.fx.ring(pos, n, { from: 0.2, to: 5.2, dur: 0.7, color: new THREE.Color('#ffffff'), delay: 0.05 });
    this.fx.stopTrail();
    this.fx.setIgnite(0.25);
    this.fx.shake(0.45);
    this.world.brickFx?._burst?.({
      x: pos.x,
      z: pos.z,
      y: pos.y,
      count: 18,
      speed: [2, 7],
      up: [2, 6],
      palette: [[0xffd76a, 0xffe7a1], [0xc8102e, 0xff3d57], [0xf4f5f7]],
    });
    this.hud.flash(0.7);
    this.hud.speedLines(0);
    this.world.postfx?.pulse('hit', 1.4);
    this.world.postfx?.setGrade({ saturation: 1.2, tint: [1.06, 1.0, 0.98] }, { rate: 3 });
    this.world.triggerCrowdExcitement?.(1);
    this.matchAudio?.playCheer?.();
    this.sfx.crunch();
    this.sfx.setMuffle(0, 0.05);
    e.rumble?.({ duration: 320, strong: 0.9, weak: 0.7 });
    this.hud.theme({ word: heroic ? t('Super obrona!') : t('Fenomenalna parada!'), team: 'red', sub: this._name(gk) });
    this.hud.title(true);

    // camera: from the reverse shot round to the front of the goal, on the keeper
    this._svCam = {
      pos0: this.fx.basePos.clone(),
      look0: this.fx.baseLook.clone(),
      fov0: this.fx.baseFov,
      side: -(this._parrySide || 1),
    };
    this.phase = 'saved';
    this.t = 0;
  }

  _extraScale(d) {
    if (this.phase !== 'saved') return 1;
    this.engine.input.consumeActions();
    this.contactT += d;
    const ts =
      this.contactT < ST.CONTACT_FREEZE
        ? 0
        : lerp(ST.CONTACT_TIME_SCALE, SV.HOLD_TIME_SCALE, smooth(ST.CONTACT_FREEZE, ST.CONTACT_FREEZE + 0.5, this.contactT)) +
          (0.9 - SV.HOLD_TIME_SCALE) * smooth(SV.HOLD_SEC * 0.6, SV.HOLD_SEC, this.t);
    this._savedKeeper(d * ts);
    return ts;
  }

  _extraUpdate() {
    if (this.phase === 'saved' && this.t >= SV.HOLD_SEC) this._releaseSave();
  }

  _releaseSave() {
    const w = this.world;
    const e = this.engine;
    const cc = w.cameraController;
    if (cc?.cinematic === this.fx.pose) cc.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 2.5 });
    this.hud.cine(false);
    this.hud.title(false);
    this.hud.theme(null);
    this.hud.speedLines(0);
    this.qteHud.reset();
    this.sfx.release();
    this.fx.setIgnite(0);
    this._fxLinger = 1.5;
    this._showOccluders();
    this._releaseShooterPose();
    fkReset(this); // a super free kick: the wall gets up, the heads go back on
    const gk = this.gk;
    if (gk) {
      gk.scripted = false; // back to the AI: lies down for a beat and gets up (dive -> down -> idle)
      gk.pos.y = 0;
      if (gk.diveTimer > 0) gk.diveTimer = 0.05;
    }
    if (this.shooter) this.shooter.scripted = false;
    if (e.ball) e.ball.superShot = false;
    e.userControlLock = false;
    e.input.consumeActions();
    this.shooter = null;
    this.gk = null;
    this.shooterVisual = null;
    this.gkVisual = null;
    this.plan = null;
    this.aim = null;
    this.qte = null;
    this.phase = 'idle';
    this.timeScale = 1;
  }

  // ===========================================================================
  // Camera / frame
  // ===========================================================================
  _updateCamera(dt) {
    if (this.phase !== 'saved') {
      super._updateCamera(dt);
      return;
    }
    const gk = this.gk;
    const c = this._svCam;
    if (!gk || !c) return;
    const D = this.D;
    const k = easeInOut(this.t / SV.CAM_BLEND);
    const push = smooth(0, SV.HOLD_SEC, this.t);
    const pos = this._camPos.set(D * (HL - 6.4 + push * 0.8), 1.5 - push * 0.15, gk.pos.z * 0.5 + c.side * 3.8);
    const look = this._camLook.set(gk.pos.x - D * 0.4, 0.8, gk.pos.z * 0.85);
    pos.lerpVectors(c.pos0, pos, k);
    look.lerpVectors(c.look0, look, k);
    this.fx.setCamera(pos, look, lerp(c.fov0, 42 - push * 3, k), 0);
    this.world.postfx?.setFocus(this.gkVisual?.root || look, 0.5);
  }

  update(state, dt) {
    super.update(state, dt);
    if (this.qte?.on) this._updateQteHud();
  }

  _onGoal() {
    if (!this.goalSeen && this.lastResult !== 'goal') this.lastResult = 'goal';
    if (!this.goalSeen) this.history.push({ armed: Boolean(this.armed), grade: this.grade, outcome: this.outcome, result: 'goal' });
    super._onGoal();
  }

  _finish() {
    super._finish();
    this.hud.theme(null);
  }

  _resetActors() {
    if (this.shooter) this.shooter.scripted = false;
    super._resetActors();
    this.qte = null;
    this.saved = false;
  }

  cancel() {
    if (this.phase === 'idle') return;
    this.qteHud.reset();
    super.cancel();
  }

  dispose() {
    this.cancel();
    if (this.engine.onAiSuperFreeKick) this.engine.onAiSuperFreeKick = null;
    this._fkHeads?.dispose();
    this.meter.dispose();
    this.keeperChip.dispose();
    this.qteHud.dispose();
    if (!this._sharedFx) this.fx.dispose();
    if (!this._sharedHud) this.hud.dispose();
    if (!this._sharedSfx) this.sfx.dispose();
    if (window.__superSave === this) delete window.__superSave;
  }
}
