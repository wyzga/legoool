// Server-authoritative PvP Super Powers director for HEJ WISŁA GOOOL! Online (1v1):
//   - Symmetrical meters for BOTH human teams ('red' & 'blue'):
//       * superStars:    0..3 (controlled tackle or interception -> +1 star)
//       * keeperStars:   0..3 (GK save -> +1 star)
//       * tackleShields: 0..3 + passStreak 0..2 (Option A: 3 forward passes / skill move / shot -> +1 shield)
//         - a pass counts only when it gains PASS_GAIN m towards the rival goal; a pass to or from the keeper
//           ends the streak (no free shields from safe passing at the back)
//         - the defenders charge too: every DEF_CHAIN completed rival passes in a row -> +1 shield for them
//         - after a SUPER ODBIÓR that side charges nothing for RECHARGE_LOCK_SEC; both sides' shields and
//           streaks start from zero after half time
//   - Live PvP Cinematics (synchronized timeScale, aim reticle, and QTE windows for both clients):
//       1) SUPER STRZAŁ vs SUPER OBRONA QTE:
//            - Shooter holds D to full charge inside the shooting zone with 3 superStars.
//            - 'aim' (1.55 s @ 0.05x): shooter steers reticle { y, z } with stick/arrows; early D tap locks.
//            - 'strike' (0.34 s @ 0.22x): wind-up -> rocket curved shot toward { y, z }; or instead one of
//              the looks from superShotPaths.js ('juggle' ATOMOWE UDERZENIE / 'one2' KLEPKA Z WOLEJA):
//              ball, shooter (and team-mate) placed here in real time @ 0.03x, struck from the air.
//            - 'save_qte' (only if defender has 3 keeperStars): spends defender's 3 stars, drops to
//              0.04x slow-mo for 1.05 s with shrinking ring; defender presses D/Space/Touch!
//              Perfect timing -> 95% save (catch or acrobatic parry), Good -> 62% save!
//            - 'flight': ball rockets to goal -> goal or SUPER OBRONA save!
//       2) SUPER ODBIÓR:
//            - Defender presses D/A within 6.8 m of opponent ball carrier with 3 tackleShields.
//            - 'lunge' (0.28 s @ 0.26x) -> 'impact' (0.14 s @ 0.04x) -> clean steal (0 foul!),
//              opponent stun (1.25 s), counter boost (2.4 s, +22% speed), +1 superStar, 'burst' ramp.
//       3) HIPER STRZAŁ:
//            - High cross/lob into opponent box toward a human attacker -> 0.95 s QTE @ 0.14x slow-mo;
//              attacker presses D/Space/Touch -> random acrobatic finish (Wolej / Przewrotka / Skorpion /
//              Latający wolej / Piętka z powietrza)!
//   - The super shot's own QTEs (src/game/superQte.js), judged here and sent in the snapshot:
//       * RAJD LEGENDY: an arrow before each defender, read off the shooter's move vector through his own
//         screenBasis (RajdJudge, NET_GRACE for the trip); seq.rajdRes = per-defender 1 clean / 0 stumble /
//         null, both clients feed it into the plan (identical stumbles); the finale (legendRunFinale) sets the
//         legend's freeze length (seq.rajdFin, 'super_shot_strike'.finale).
//       * ATOMOWE UDERZENIE timing (the 'juggle', also the LEGENDA's 'atom'): the variant clock hangs at the
//         top (atomClock), the shooter's shoot press is graded against ATOM_SWEET + NET_LAG; seq.atom =
//         { g: grade, o: outcome }. perfect: no fluke save, SUPER OBRONA odds x PERFECT_SAVE_MULT; early /
//         late: P_GOAL else the post / bar ('wood' phase: it rings off the woodwork, no goal) or a save.
//   - SUPER STRZAŁ skill and risk (src/game/superShotRisk.js, not the LEGENDA): the reticle sways here (seq.aim in
//     the snapshot is the steered aim + the sway, so both clients see the server's reticle); the release
//     point rolls the outcome here — goal / save (scripted parry) / post / bar ('wood') / wide / over ('wood'
//     too: 'super_shot_woodwork'.kind) — sent as seq.risk and with the strike; the atomic volley merges it
//     with its timing (mergeAtom). A decided save / miss skips the SUPER OBRONA QTE (the stars stay).
//   4) SUPER RZUT WOLNY (src/game/superFreeKickCore.js; offline: src/game/superFreeKick.js):
//       - offered (ready[team].superFk) when that player's team has a direct free kick (not a shootout kick),
//         its taker on the ball and its 3 superStars; holding D until the free kick's power bar is full calls
//         engine.onSuperFreeKick (setPieces.js) -> tryEngageSuperFreeKick: the stars are spent, the set piece
//         ends (the ball stays on the spot, the wall players scripted), seq kind 'super_shot' with seq.fk;
//       - 'aim' (the free kick's own aim to start from, no sway / no looks, a fresh D fires) -> 'fkrun' (the
//         run-up, RUN_SEC real @ RUN_TIME_SCALE: the server places the runner, the clients pose him) -> the
//         strike from the spot ('super_shot_strike'.fk) -> 'flight': the ball reaches the wall ->
//         'super_fk_wall' (ids, the shot direction: both clients knock the wall players aside and pop their
//         heads), a hit-stop, WALL_CAM_SEC of slow motion on the wall -> on to the goal;
//       - the outcome: the defender has his 3 keeperStars -> the SUPER OBRONA ring right after the wall, at
//         SUPER_FK_SAVE (perfect 50 %, good 20 %, early / late 4 %, no press 3 %), else a goal; without them it is
//         rolled at the release: 95 % goal, 3 % a save (scripted parry), 2 % the post ('wood');
//       - a goal: 'super_fk_net' and the ball tears through the back net and comes to rest behind the goal
//         (placed here, after the engine step, until the kickoff) — the score is the engine's, as ever.
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';
import { launchBall, predictBallCrossing, GRAVITY } from '../src/game/physics.js';
import { yawFromDir } from '../src/game/ai.js';
import {
  SUPER_FK_TUNING as FK,
  SUPER_FK_SAVE,
  rollFkOutcome,
  fkClampAim,
  isSuperFkSetPiece,
  fkEndSetPiece,
  fkRunPlan,
  fkRunAt,
  fkPastWall,
} from '../src/game/superFreeKickCore.js';
import { attackDir, setSidesSwapped } from '../src/game/sides.js';
import { sequenceGapOpen } from '../src/game/sequenceGap.js';
import { swaySeed, swayAmp, swayOffset, releasePoint, riskOutcome, riskTarget, mergeAtom, isSuperMiss, pullStep } from '../src/game/superShotRisk.js';
import { LEGEND, LEGEND_TUNING as LT, LEGEND_PHASE_SEC } from '../src/game/legendPaths.js';
import { rajdOpponents, legendRunLayout, legendRunPlan, legendRunFrame, setLegendRunResults, legendRunFinale } from '../src/game/legendRun.js';
import {
  ATOM_QTE,
  ATOM_OPEN,
  ATOM_SWEET,
  atomClock,
  atomGrade,
  atomOutcome,
  woodworkTarget,
  RajdJudge,
  RAJD_QTE,
  screenDir,
} from '../src/game/superQte.js';
import {
  variantKinds,
  pickFrom,
  findVariantMate,
  variantDuration,
  variantGeometry,
  variantFrame,
  variantFallY,
  shotChoices,
  choicePressed,
} from '../src/game/superShotPaths.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

const HYPER_STYLES = [
  { id: 'volley', label: 'Wolej!' },
  { id: 'bicycle', label: 'Przewrotka!' },
  { id: 'scorpion', label: 'Skorpion!' },
  { id: 'flying_volley', label: 'Latający wolej!' },
  { id: 'heel_volley', label: 'Piętka z powietrza!' },
];

export const PVP_SUPER_TUNING = Object.freeze({
  STARS: 3,
  SHIELDS: 3,
  PASS_COMBO: 3,
  PASS_GAIN: 3, // m towards the rival goal for a pass to count in the streak
  DEF_CHAIN: 6, // rival completed passes in a row -> +1 shield for the side without the ball
  RECHARGE_LOCK_SEC: 15, // after its SUPER ODBIÓR a side charges no shields
  TACKLE_RANGE: 6.8,
  SKILL_OPP_DIST: 7.8,
  SKILL_COOLDOWN: 2.2,
  SHOT_COOLDOWN: 2.0,
  SS_ZONE_MAX_DIST: 26,
  SS_ZONE_MIN_DX: 4.5,
  SS_AIM_SEC: 3.2, // max real s to aim; a fresh shoot press (after releasing the charge) fires earlier
  SS_AIM_SCALE: 0.05,
  SS_STRIKE_SEC: 0.6, // real s of the side-on wind-up (clients pose the shooter)
  SS_FREEZE_SEC: 0.24, // real s freeze-frame right after the strike
  SS_STRIKE_SCALE: 0.22,
  SS_VARIANT_SCALE: 0.03, // the world while a variant plays (offline WINDUP_TIME_SCALE)
  SS_QTE_SEC: 0.8,
  SS_QTE_SCALE: 0.04,
  SS_QTE_SWEET: 0.78,
  SS_FLIGHT_SPEED: 40,
  ST_LUNGE_SEC: 0.28,
  ST_LUNGE_SCALE: 0.26,
  ST_IMPACT_SEC: 0.14,
  ST_IMPACT_SCALE: 0.04,
  ST_BURST_SEC: 0.34,
  ST_COUNTER_BOOST_SEC: 2.4,
  ST_CARRIER_STUN_SEC: 1.25,
  HS_QTE_SEC: 0.9,
  HS_QTE_SCALE: 0.14,
  HS_CROSS_MAX_SEC: 4.0, // a high ball stays a hyper candidate for its whole flight (long lobs take 2-3 s)
  HS_PICK_RANGE: 7.5, // attacker within this of the ball when it drops into the zone
  HS_FLIGHT_MAX_SEC: 1.4, // sim s the strike may take to reach the goal line
  HS_P_GOAL: { perfect: 0.85, good: 0.4, early: 0, late: 0, miss: 0 },
  HS_QTE_SWEET: 0.76,
  HS_COOLDOWN: 6.0,
});

const T = PVP_SUPER_TUNING;
const SIM_STEP = 1 / 60; // room.js SIM_DT: real s between two director updates
const r2 = (v) => Math.round(v * 100) / 100;
/** A variant's layout for the clients' camera (onlineCinematics.js): p0, f, M (team-mate), Vp (volley spot). */
function packGeo(st) {
  if (!st) return null;
  const pt = (p) => (p ? { x: r2(p.x), z: r2(p.z) } : null);
  return { kind: st.kind, p0: pt(st.p0), f: { x: +st.f.x.toFixed(3), z: +st.f.z.toFixed(3) }, M: pt(st.M), Vp: pt(st.Vp) };
}
/** The super free kick's layout for the clients (onlineCinematics.js). */
function packFk(fk) {
  const pt = (p) => (p ? { x: r2(p.x), z: r2(p.z) } : null);
  const run = fk.run;
  return {
    spot: pt(fk.spot),
    wall: fk.wallIds,
    wc: pt(fk.wallC),
    run: run ? { s: pt(run.start), p: pt(run.plant), d: { x: +run.dir.x.toFixed(3), z: +run.dir.z.toFixed(3) } } : null,
    sd: run ? { x: +run.shotDir.x.toFixed(3), z: +run.shotDir.z.toFixed(3) } : null,
    wa: run ? r2(run.wallAlong) : 0,
    smash: fk.smashT != null,
    done: Boolean(fk.wallDone),
  };
}
// Presses for the director: RemoteInput keeps a latch MatchEngine.update does not consume (see remoteInput.js)
const superActs = (inp) => (inp?.consumeSuperActions ? inp.consumeSuperActions() : inp?.consumeActions?.() || {});
const oppTeam = (team) => (team === 'red' ? 'blue' : 'red');
/** The super shot's decided outcome: the atomic volley's (merged with the aim's) or the aim's; null = not decided. */
const outOf = (s) => s?.atom?.outcome || s?.risk || null;
// local testing: HWG_ATOM_AUTO = s after the sweet spot the atomic volley presses itself, HWG_ATOM_OUT forces its
// outcome, HWG_RAJD_AUTO = 'hit' | 'miss' | '1,0,1' answers the rajd's arrows
const env = (k) => (typeof process !== 'undefined' ? process.env?.[k] : undefined);
function rajdAuto() {
  const v = env('HWG_RAJD_AUTO');
  if (!v) return null;
  if (v === 'hit' || v === 'miss') return v;
  return v.split(',').map((x) => x.trim() === '1');
}
// local testing: HWG_FK_TEST = red | blue | both — every ~8 s of open play the server awards that side (both:
// alternating) a direct free kick 18 m out with full Super shot stars; HWG_FK_KEEPER=1 also fills the defending
// keeper's stars (the super save ring). Combine with HWG_FK_OUT = goal | save | post.
function fkTestSetup(dir) {
  const want = env('HWG_FK_TEST');
  if (!want) return false;
  const e = dir.engine;
  dir._fkTestT = (dir._fkTestT || 0) + 1;
  if (dir._fkTestT < 8 * 60) return false;
  dir._fkTestT = 0;
  dir._fkTestN = (dir._fkTestN || 0) + 1;
  const team = want === 'both' ? (dir._fkTestN % 2 ? 'red' : 'blue') : want === 'blue' ? 'blue' : 'red';
  const def = team === 'red' ? 'blue' : 'red';
  const gk = e.players.find((p) => p.team === def && p.isGK);
  const fouler = e.players.find((p) => p.team === def && !p.isGK);
  const victim = e.players.find((p) => p.team === team && !p.isGK);
  if (!gk || !fouler || !victim) return false;
  const side = Math.sign(gk.pos.x) || 1;
  dir.superStars[team] = T.STARS;
  if (env('HWG_FK_KEEPER') === '1') dir.keeperStars[def] = T.STARS;
  e._setupSetPiece({ type: 'free_kick', team, pos: { x: side * (PITCH.HALF_LENGTH - 18), z: 3 }, foul: { foulerId: fouler.id, victimId: victim.id } });
  return true;
}

export class ServerSuperDirector {
  /** @param {{ engine: import('../src/game/matchEngine.js').MatchEngine, onEvent?: (evt: any) => void }} opts */
  constructor({ engine, onEvent = null }) {
    this.engine = engine;
    this.onEvent = onEvent;
    this._resetState();

    engine.onFullCharge = (player) => this.tryEngageSuperShot(player);
    engine.onSuperTackle = (active, owner) => this.tryEngageSuperTackle(active, owner);
    engine.onSuperFreeKick = (taker, sp) => this.tryEngageSuperFreeKick(taker, sp);
  }

  _resetState() {
    this.superStars = { red: 0, blue: 0 };
    this.keeperStars = { red: 0, blue: 0 };
    this.tackleShields = { red: 0, blue: 0 };
    this.passStreak = { red: 0, blue: 0 };
    this.passChain = { red: 0, blue: 0 }; // every completed pass in a row (the rival's DEF_CHAIN shield)
    this._shieldLockUntil = { red: -99, blue: -99 };
    this._prevOwnerX = 0;
    this.ready = {
      red: { superShot: false, superTackle: false, superFk: false },
      blue: { superShot: false, superTackle: false, superFk: false },
    };
    this._fkNet = null; // a super free kick's goal: the ball through the back net (_fkNetStep)
    this._prevOwnerId = null;
    this._prevOwnerTeam = null;
    this._lastSkillAward = { red: -99, blue: -99 };
    this._lastShotAward = { red: -99, blue: -99 };
    this._lastHyperTime = -99;
    this._bluePassFlag = { red: false, blue: false };
    this._clock = 0;
    this._lastVariant = { red: null, blue: null };
    this._superCount = { red: 0, blue: 0 }; // super shots fired per side (the LEGEND.AT-th: LEGENDA)

    // Active cinematic sequence (only one at a time)
    this.seq = null; // null | { kind, team, phase, t, ... }
    this.timeScale = 1;
    // random base: a client that kept the ids of the last match (rematch, reconnect) never mistakes a new
    // sequence for one it already played
    this._seqId = Math.floor(Math.random() * 1e6);
  }

  resetMatch() {
    this.cancel();
    this._resetState();
  }

  get active() {
    return Boolean(this.seq);
  }

  _emit(evt) {
    this.onEvent?.(evt);
  }

  _awardStar(team) {
    if (this.superStars[team] >= T.STARS) return;
    this.superStars[team] = Math.min(T.STARS, this.superStars[team] + 1);
    if (this.superStars[team] >= T.STARS) {
      this._emit({ type: 'super_ready', kind: 'super_shot', team });
    }
  }

  _awardKeeperStar(team) {
    if (this.keeperStars[team] >= T.STARS) return;
    this.keeperStars[team] = Math.min(T.STARS, this.keeperStars[team] + 1);
    if (this.keeperStars[team] >= T.STARS) {
      this._emit({ type: 'super_ready', kind: 'super_save', team });
    }
  }

  _awardShield(team) {
    if (this.tackleShields[team] >= T.SHIELDS) return;
    if (this._clock < this._shieldLockUntil[team]) return; // just used its SUPER ODBIÓR
    this.tackleShields[team] = Math.min(T.SHIELDS, this.tackleShields[team] + 1);
    if (this.tackleShields[team] >= T.SHIELDS) {
      this.passStreak[team] = 0;
      this._emit({ type: 'super_ready', kind: 'super_tackle', team });
    }
  }

  handleEvent(evt) {
    if (!evt || !evt.type) return;
    const team = evt.team;
    const e = this.engine;

    // a new half: no side carries its SUPER ODBIÓR charge over the break
    if (evt.type === 'halftime') {
      this.tackleShields = { red: 0, blue: 0 };
      this.passStreak = { red: 0, blue: 0 };
      this.passChain = { red: 0, blue: 0 };
      this._shieldLockUntil = { red: -99, blue: -99 };
      return;
    }

    if (evt.type === 'save' && (team === 'red' || team === 'blue')) {
      this._awardKeeperStar(team);
      return;
    }

    if (evt.type === 'tackle' && evt.success && (team === 'red' || team === 'blue')) {
      if (evt.human || evt.playerId === e.getControlledId(team)) {
        this._awardStar(team);
      }
      return;
    }

    if (evt.type === 'interception' && (team === 'red' || team === 'blue')) {
      if (evt.playerId === e.getControlledId(team)) {
        this._awardStar(team);
      }
      return;
    }

    if (this.seq) return;

    if (evt.type === 'skill_move' && (team === 'red' || team === 'blue')) {
      if (this._clock - this._lastSkillAward[team] < T.SKILL_COOLDOWN) return;
      const p = e.players.find((x) => x.id === evt.playerId);
      const nearOpp =
        Boolean(evt.beatId) ||
        (p &&
          e.players.some(
            (o) => o.team !== team && !o.isGK && Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) <= T.SKILL_OPP_DIST
          ));
      if (nearOpp) {
        this._lastSkillAward[team] = this._clock;
        this._awardShield(team);
      }
      return;
    }

    if (evt.type === 'shot' && (team === 'red' || team === 'blue') && (evt.power ?? 0) >= 0.35) {
      if (this._clock - this._lastShotAward[team] < T.SHOT_COOLDOWN) return;
      this._lastShotAward[team] = this._clock;
      this._awardShield(team);
      return;
    }

    // Track high cross / lob for HIPER STRZAŁ QTE opportunity
    if (evt.type === 'kick' && evt.kind === 'lob' && (team === 'red' || team === 'blue')) {
      this._pendingCross = { team, at: this._clock, armed: false, passerId: evt.playerId || null };
    }
  }

  _inSuperShotZone(player) {
    if (!player || player.isGK || !player.hasBall) return false;
    setSidesSwapped(this.engine.sidesSwapped);
    const dir = attackDir(player.team);
    const gx = dir * PITCH.HALF_LENGTH;
    const dx = (gx - player.pos.x) * dir;
    if (dx < T.SS_ZONE_MIN_DX) return false;
    const dist = Math.hypot(gx - player.pos.x, player.pos.z);
    return dist <= T.SS_ZONE_MAX_DIST;
  }

  _inSuperTackleRange(team) {
    if (this.tackleShields[team] < T.SHIELDS) return null;
    const e = this.engine;
    const active = e.players.find((p) => p.id === e.getControlledId(team));
    if (!active || active.isGK || active.hasBall || active.stunTimer > 0) return null;
    const carrier = e.ball?.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!carrier || carrier.team === team || carrier.isGK) return null;
    if (Math.hypot(carrier.pos.x - active.pos.x, carrier.pos.z - active.pos.z) > T.TACKLE_RANGE) return null;
    return { active, carrier };
  }

  // ===========================================================================
  // 1) SUPER STRZAŁ + SUPER OBRONA QTE (PvP)
  // ===========================================================================
  tryEngageSuperShot(player) {
    if (this.seq || !player || player.isGK) return false;
    const team = player.team;
    if (this.engine.phase !== 'playing') return false;
    if (this.superStars[team] < T.STARS) return false;
    if (!this._inSuperShotZone(player)) return false;

    setSidesSwapped(this.engine.sidesSwapped);
    const dir = attackDir(team);
    const defTeam = oppTeam(team);
    const gk = this.engine.players.find((p) => p.team === defTeam && p.isGK) || null;

    this.superStars[team] = 0;
    this.engine.userControlLock = true;
    player.scripted = true;
    player.vel.x = 0;
    player.vel.z = 0;
    player.yaw = yawFromDir(dir * PITCH.HALF_LENGTH - player.pos.x, -player.pos.z, player.yaw);

    this.seq = {
      id: ++this._seqId,
      kind: 'super_shot',
      team,
      defTeam,
      phase: 'aim',
      t: 0,
      shooterId: player.id,
      shooterName: player.data?.surname || player.data?.display || '',
      gkId: gk?.id || null,
      gkName: gk?.data?.surname || gk?.data?.display || '',
      dir,
      goalX: dir * PITCH.HALF_LENGTH,
      aim: { y: 1.55, z: clamp(-player.pos.z * 0.2, -2.2, 2.2) },
      hasSaveQte: this.keeperStars[defTeam] >= T.STARS,
      qteTriggered: false,
      qteGrade: null,
      qteProgress: 0,
      saveOutcome: null, // 'catch' | 'parry' | 'goal'
      flightTime: 0,
      flightDur: 0.65,
      flightStart: null,
      flightEnd: null,
      launchReleased: false,
      risk: null, // the aim's outcome at the release (superShotRisk.js)
      sway: null,
      swayOff: { y: 0, z: 0 },
      sho: player.stats?.sho,
      gkRating: gk?.stats?.gk,
    };
    this._offerChoices(this.seq, player);
    // the reticle sways (not before the LEGENDA: its own QTEs)
    if (!this.seq.legendNext) this.seq.sway = swaySeed();
    this.timeScale = T.SS_AIM_SCALE;
    superActs(this.engine.getInput(team));

    this._emit({
      type: 'super_shot_start',
      team,
      shooterId: player.id,
      shooterName: this.seq.shooterName,
      hasSaveQte: this.seq.hasSaveQte,
      gkId: this.seq.gkId,
      dir,
      aim: { ...this.seq.aim },
    });
    return true;
  }

  // ===========================================================================
  // 4) SUPER RZUT WOLNY (engine.onSuperFreeKick: the free kick's power bar held full)
  // ===========================================================================
  /** That team's direct free kick, its taker on the ball, its 3 stars: the pill (ready[team].superFk). */
  _superFkReady(team) {
    const e = this.engine;
    const sp = e.setPiece;
    if (this.superStars[team] < T.STARS || !isSuperFkSetPiece(e, sp, team)) return false;
    if (!sp.takerSet || sp.runup || sp.rt) return false;
    return e.getControlledId(team) === sp.takerId;
  }

  tryEngageSuperFreeKick(taker, sp) {
    const e = this.engine;
    if (this.seq || !taker || taker.isGK) return false;
    const team = taker.team;
    if (this.superStars[team] < T.STARS || !isSuperFkSetPiece(e, sp, team)) return false;
    setSidesSwapped(e.sidesSwapped);
    const dir = attackDir(team);
    const defTeam = oppTeam(team);
    const gk = e.players.find((p) => p.team === defTeam && p.isGK) || null;
    const r = fkEndSetPiece(e, sp, { keeper: gk });
    if (!r) return false;
    this.superStars[team] = 0;
    e.userControlLock = true;
    taker.scripted = true;
    taker.vel.x = 0;
    taker.vel.z = 0;
    taker.speed = 0;
    taker.yaw = yawFromDir(dir * PITCH.HALF_LENGTH - taker.pos.x, -taker.pos.z, taker.yaw);
    const k = r.kick || {};
    this.seq = {
      id: ++this._seqId,
      kind: 'super_shot',
      team,
      defTeam,
      phase: 'aim',
      t: 0,
      shooterId: taker.id,
      shooterName: taker.data?.surname || taker.data?.display || '',
      gkId: gk?.id || null,
      gkName: gk?.data?.surname || gk?.data?.display || '',
      dir,
      goalX: dir * PITCH.HALF_LENGTH,
      aim: { y: clamp(Number.isFinite(k.y) ? k.y : 1.5, 0.9, 2.1), z: clamp(Number.isFinite(k.z) ? k.z : 0, -2.8, 2.8) },
      hasSaveQte: this.keeperStars[defTeam] >= T.STARS,
      qteTriggered: false,
      qteGrade: null,
      qteProgress: 0,
      saveOutcome: null,
      flightTime: 0,
      flightDur: 0.65,
      launchReleased: false,
      risk: null,
      sway: null,
      swayOff: { y: 0, z: 0 },
      sho: taker.stats?.sho,
      gkRating: gk?.stats?.gk,
      fk: { spot: r.spot, wallIds: r.wallIds, wallC: r.wallC, run: null, smashT: null, wallDone: r.wallIds.length === 0 },
    };
    this.timeScale = T.SS_AIM_SCALE;
    superActs(e.getInput(team));
    this._emit({
      type: 'super_shot_start',
      team,
      shooterId: taker.id,
      shooterName: this.seq.shooterName,
      hasSaveQte: this.seq.hasSaveQte,
      gkId: this.seq.gkId,
      dir,
      aim: { ...this.seq.aim },
      fk: true,
    });
    return true;
  }

  /** The aim is confirmed: the outcome (no ring for the keeper: rolled now), the run-up laid out. */
  _fkFire(s, shooter) {
    s.aim = fkClampAim(s.aim);
    const forced = env('HWG_FK_OUT'); // local testing: goal / save / post (skips the ring)
    if (['goal', 'save', 'post'].includes(forced)) {
      s.risk = forced;
      s.hasSaveQte = false;
    } else if (!s.hasSaveQte) {
      s.risk = rollFkOutcome();
    }
    if (s.risk === 'post') s.aim = woodworkTarget('post', s.aim);
    const fk = s.fk;
    fk.run = fkRunPlan(fk.spot, s.goalX, s.aim.z, fk.wallC);
    shooter.pos.x = fk.run.start.x;
    shooter.pos.z = fk.run.start.z;
    shooter.vel.x = 0;
    shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.hasBall = false;
    shooter.airY = 0;
    shooter.yaw = yawFromDir(fk.run.dir.x, fk.run.dir.z, shooter.yaw);
    s.phase = 'fkrun';
    s.t = 0;
    this.timeScale = FK.RUN_TIME_SCALE;
    this._fkHoldBall(s);
  }

  _fkHoldBall(s) {
    const b = this.engine.ball;
    b.ownerId = null;
    b.superShot = true;
    b.pos.x = s.fk.spot.x;
    b.pos.y = BALL_RADIUS;
    b.pos.z = s.fk.spot.z;
    b.vel.x = 0;
    b.vel.y = 0;
    b.vel.z = 0;
  }

  /** The run-up (real time): the runner placed on the run; at the ball, the strike. */
  _fkRunStep(s, shooter) {
    const fk = s.fk;
    const u = clamp(s.t / FK.RUN_SEC, 0, 1);
    fkRunAt(fk.run, u, shooter.pos);
    shooter.vel.x = 0;
    shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.stealImmuneTimer = 9;
    shooter.animState = 'idle';
    shooter.yaw = yawFromDir(fk.run.dir.x, fk.run.dir.z, shooter.yaw);
    this._fkHoldBall(s);
    if (u < 1) return;
    shooter.yaw = yawFromDir(s.goalX - shooter.pos.x, s.aim.z - shooter.pos.z, shooter.yaw);
    this._launchSuperShot(s, shooter, { x: fk.spot.x, y: BALL_RADIUS, z: fk.spot.z });
  }

  /**
   * In the flight: the ball reaches the wall -> 'super_fk_wall', a hit-stop and the slow motion while the clients'
   * camera holds on the wall. Returns true while the wall owns the frame (no ring / arrival then).
   */
  _fkWallStep(s, dt) {
    const fk = s.fk;
    if (!fk || fk.wallDone || !fk.run) return false;
    const b = this.engine.ball.pos;
    if (fk.smashT == null) {
      if (!fkPastWall(fk.run, fk.spot, b.x, b.z)) return false;
      fk.smashT = 0;
      this._emit({
        type: 'super_fk_wall',
        team: s.team,
        defTeam: s.defTeam,
        ids: fk.wallIds.slice(),
        dir: { x: +fk.run.shotDir.x.toFixed(3), z: +fk.run.shotDir.z.toFixed(3) },
        pos: { x: r2(b.x), y: r2(b.y), z: r2(b.z) },
      });
    } else {
      fk.smashT += dt;
    }
    if (fk.smashT < FK.WALL_HITSTOP) {
      this.timeScale = 0;
    } else if (fk.smashT < FK.WALL_CAM_SEC) {
      this.timeScale = lerp(FK.WALL_SLOWMO[0], FK.WALL_SLOWMO[1], smooth(FK.WALL_HITSTOP, FK.WALL_CAM_SEC, fk.smashT));
    } else {
      fk.wallDone = true;
      this.timeScale = 0.58;
      return false;
    }
    return true;
  }

  /** The goal is given: the ball rips through the back net and flies on behind the goal (until the kickoff). */
  _fkNetStart(s) {
    const b = this.engine.ball;
    const D = s.dir;
    const sd = s.fk.run?.shotDir || { x: D, z: 0 };
    const back = PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH - 0.3;
    this._fkNet = {
      D,
      t: 0,
      x: D * Math.min(D * b.pos.x, back),
      y: clamp(b.pos.y, 0.5, PITCH.GOAL_HEIGHT - 0.5),
      z: clamp(b.pos.z, -PITCH.GOAL_HALF_WIDTH + 0.5, PITCH.GOAL_HALF_WIDTH - 0.5),
      vx: D * Math.abs(sd.x) * FK.NET_SPEED,
      vy: 1.6,
      vz: sd.z * FK.NET_SPEED * 0.35,
      rest: false,
    };
    const n = this._fkNet;
    this._emit({ type: 'super_fk_net', team: s.team, pos: { x: r2(n.x), y: r2(n.y), z: r2(n.z) } });
  }

  /** Behind the goal: on, down, to rest (sim time); the engine's net would pull it back in, so it is placed here. */
  _fkNetStep(dt) {
    const n = this._fkNet;
    const e = this.engine;
    n.t += dt;
    if (e.phase !== 'goal' || n.t > 6) {
      this._fkNet = null;
      return;
    }
    const b = e.ball;
    if (!n.rest) {
      n.vy += GRAVITY * dt;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.z += n.vz * dt;
      const lim = PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH + FK.NET_BEYOND;
      if (n.D * n.x > lim) {
        n.x = n.D * lim;
        n.vx = 0;
      }
      n.z = clamp(n.z, -PITCH.HALF_WIDTH, PITCH.HALF_WIDTH);
      if (n.y <= BALL_RADIUS) {
        n.y = BALL_RADIUS;
        n.vy = Math.abs(n.vy) > 1.5 ? Math.abs(n.vy) * 0.35 : 0;
        n.vx *= 0.7;
        n.vz *= 0.7;
      }
      if (n.y <= BALL_RADIUS && n.vy === 0 && Math.hypot(n.vx, n.vz) < 0.3) n.rest = true;
    }
    b.ownerId = null;
    b.pos.x = n.x;
    b.pos.y = n.y;
    b.pos.z = n.z;
    b.vel.x = n.rest ? 0 : n.vx;
    b.vel.y = n.rest ? 0 : n.vy;
    b.vel.z = n.rest ? 0 : n.vz;
  }

  // ===========================================================================
  // 2) SUPER ODBIÓR (Option A)
  // ===========================================================================
  tryEngageSuperTackle(active, owner) {
    if (this.seq || !active || !owner) return false;
    const team = active.team;
    if (this.engine.phase !== 'playing') return false;
    if (this.tackleShields[team] < T.SHIELDS) return false;
    if (active.isGK || active.hasBall || active.stunTimer > 0) return false;
    if (owner.team === team || owner.isGK) return false;
    if (Math.hypot(owner.pos.x - active.pos.x, owner.pos.z - active.pos.z) > T.TACKLE_RANGE) return false;

    this.tackleShields[team] = 0;
    this.passStreak[team] = 0;
    this._shieldLockUntil[team] = this._clock + T.RECHARGE_LOCK_SEC;
    this.engine.userControlLock = true;
    owner.stunTimer = Math.max(owner.stunTimer || 0, 0.24);
    owner.stealImmuneTimer = Math.max(owner.stealImmuneTimer || 0, 0.3);

    const dx = owner.pos.x - active.pos.x;
    const dz = owner.pos.z - active.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    active.yaw = yawFromDir(dx / l, dz / l, active.yaw);
    active.tackleKind = 'slide';
    active.tackleTimer = 0.65;
    active.tackleCooldown = 0.7;
    active.animState = 'tackle';

    this.seq = {
      id: ++this._seqId,
      kind: 'super_tackle',
      team,
      defTeam: oppTeam(team),
      phase: 'lunge',
      t: 0,
      tacklerId: active.id,
      tacklerName: active.data?.surname || active.data?.display || '',
      carrierId: owner.id,
      startPos: { x: active.pos.x, z: active.pos.z },
    };
    this.timeScale = T.ST_LUNGE_SCALE;

    this._emit({ type: 'super_tackle_start', team, playerId: active.id });
    return true;
  }

  // ===========================================================================
  // 3) HIPER STRZAŁ QTE (Volley / Bicycle / Scorpion / Flying Volley / Heel)
  // ===========================================================================
  _checkHyperCrossOpportunity() {
    if (this.seq || !this._pendingCross || this._pendingCross.armed) return;
    if (this.engine.spQte?.kind === 'header' && !this.engine.spQte.done) return; // a set-piece header duel owns this cross
    if (this._clock - this._lastHyperTime < T.HS_COOLDOWN) return;
    if (!sequenceGapOpen(this.engine)) return; // spaced from the last sequence (sequenceGap.js)
    const e = this.engine;
    const ball = e.ball;
    const pc = this._pendingCross;
    // The candidate lives as long as the high ball is in the air and nobody has touched it since
    if (
      this._clock - pc.at > T.HS_CROSS_MAX_SEC ||
      ball.ownerId !== null ||
      (ball.lastTouchPlayerId && ball.lastTouchPlayerId !== pc.passerId) ||
      (ball.pos.y < 0.35 && Math.abs(ball.vel.y) < 1.5)
    ) {
      this._pendingCross = null;
      return;
    }
    const team = pc.team;
    setSidesSwapped(e.sidesSwapped);
    const dir = attackDir(team);
    const gx = dir * PITCH.HALF_LENGTH;
    const dxGoal = (gx - ball.pos.x) * dir;
    // Coming down into the attacking zone at volley / header height
    if (dxGoal > 20 || dxGoal < 2.5 || Math.abs(ball.pos.z) > 14.5) return;
    if (ball.pos.y < 0.95 || ball.pos.y > 3.4 || ball.vel.y > 1.5) return;

    // Best attacker of `team` near the dropping ball (the pass target first)
    let best = null;
    let bestD = T.HS_PICK_RANGE;
    for (const p of e.players) {
      if (p.team !== team || p.isGK || p.stunTimer > 0 || p.sentOff) continue;
      if (p.id === pc.passerId) continue;
      let d = Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z);
      if (p.id === ball.passTargetId) d -= 1.5;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) return;

    pc.armed = true;
    this._lastHyperTime = this._clock;
    e._setControlled(best.id, team);
    e.userControlLocks[team] = true; // the QTE owns this human's buttons until the strike
    best.scripted = true;
    superActs(e.getInput(team)); // drop presses from before the ring opened
    const style = HYPER_STYLES[Math.floor(Math.random() * HYPER_STYLES.length)];

    this.seq = {
      id: ++this._seqId,
      kind: 'hyper_shot',
      team,
      defTeam: oppTeam(team),
      phase: 'qte',
      t: 0,
      shooterId: best.id,
      shooterName: best.data?.surname || best.data?.display || '',
      style: style.id,
      styleLabel: style.label,
      dir,
      goalX: gx,
      qteProgress: 0,
      qteGrade: null,
      outcome: null, // 'goal' | 'save' | 'wide' after the strike
      flightT: 0,
      gkId: e.players.find((p) => p.team !== team && p.isGK)?.id || null,
    };
    this.timeScale = T.HS_QTE_SCALE;

    this._emit({
      type: 'hyper_qte_start',
      team,
      shooterId: best.id,
      shooterName: this.seq.shooterName,
      style: style.id,
      styleLabel: style.label,
      dir,
      gkId: this.seq.gkId,
    });
  }

  preUpdate() {
    return this.seq ? this.timeScale : 1;
  }

  _trackPassStreaks() {
    const e = this.engine;
    if (e.phase !== 'playing') {
      this._prevOwnerId = null;
      this._prevOwnerTeam = null;
      this.passStreak.red = 0;
      this.passStreak.blue = 0;
      this.passChain.red = 0;
      this.passChain.blue = 0;
      return;
    }
    const owner = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!owner) return;
    if (owner.id === this._prevOwnerId) {
      this._prevOwnerX = owner.pos.x; // where the pass leaves from
      return;
    }

    const team = owner.team;
    const other = oppTeam(team);
    this.passStreak[other] = 0;
    this.passChain[other] = 0;

    if (this._prevOwnerTeam === team && this._prevOwnerId) {
      // a completed pass. The side without the ball charges from a long spell of it (DEF_CHAIN)
      this.passChain[team] += 1;
      if (this.passChain[team] % T.DEF_CHAIN === 0) this._awardShield(other);
      // the attack's streak: forward passes only, and a keeper in it starts it over
      const prev = e.players.find((p) => p.id === this._prevOwnerId);
      const dir = (team === 'red' ? 1 : -1) * (e.sidesSwapped ? -1 : 1);
      if (owner.isGK || prev?.isGK) this.passStreak[team] = 0;
      else if ((owner.pos.x - this._prevOwnerX) * dir >= T.PASS_GAIN) {
        this.passStreak[team] += 1;
        if (this.passStreak[team] >= T.PASS_COMBO) {
          this.passStreak[team] = 0;
          this._awardShield(team);
        }
      }
    } else {
      // won the ball: a new spell of possession
      this.passChain[team] = 0;
      this.passStreak[team] = 0;
    }
    this._prevOwnerId = owner.id;
    this._prevOwnerTeam = team;
    this._prevOwnerX = owner.pos.x;
  }

  update(realDt) {
    const dt = clamp(realDt || 0, 0, 0.05);
    this._clock += dt;
    const e = this.engine;

    if (!this.seq) {
      // a super free kick's goal: the ball through the back net (sim time: no sequence, the room's scale is 1)
      if (this._fkNet) this._fkNetStep(dt);
      if (e.phase === 'playing' && fkTestSetup(this)) return;
      if (e.phase === 'playing') {
        this._trackPassStreaks();
        this._checkHyperCrossOpportunity();
        for (const team of ['red', 'blue']) {
          const ctrl = e.players.find((p) => p.id === e.getControlledId(team));
          this.ready[team].superShot = this.superStars[team] >= T.STARS && this._inSuperShotZone(ctrl);
          this.ready[team].superTackle = Boolean(this._inSuperTackleRange(team));
          this.ready[team].superFk = false;
        }
      } else {
        for (const team of ['red', 'blue']) {
          this.ready[team].superShot = false;
          this.ready[team].superTackle = false;
          this.ready[team].superFk = e.phase === 'set_piece' && this._superFkReady(team);
        }
      }
      return;
    }

    // Abort cleanly if match left 'playing' (goal scored, halftime, set piece)
    if (e.phase !== 'playing') {
      // the super free kick went in: the ball tears on through the back net
      if (this.seq.fk && e.phase === 'goal') this._fkNetStart(this.seq);
      this._finish();
      return;
    }

    for (const team of ['red', 'blue']) {
      this.ready[team].superShot = false;
      this.ready[team].superTackle = false;
      this.ready[team].superFk = false;
    }

    const s = this.seq;
    s.t += dt;

    if (s.kind === 'super_tackle') {
      this._stepSuperTackle(s, dt);
    } else if (s.kind === 'super_shot') {
      this._stepSuperShot(s, dt);
    } else if (s.kind === 'hyper_shot') {
      this._stepHyperShot(s, dt);
    }
  }

  _stepSuperTackle(s, dt) {
    const e = this.engine;
    const p = e.players.find((x) => x.id === s.tacklerId);
    const c = e.players.find((x) => x.id === s.carrierId);
    if (!p || !c) {
      this._finish();
      return;
    }

    if (s.phase === 'lunge') {
      const u = clamp(s.t / T.ST_LUNGE_SEC, 0, 1);
      const ease = 1 - Math.pow(1 - u, 2.2);
      const bx = e.ball.pos.x;
      const bz = e.ball.pos.z;
      const dx = bx - s.startPos.x;
      const dz = bz - s.startPos.z;
      const l = Math.hypot(dx, dz) || 1;
      const stop = Math.min(0.9, l * 0.35);
      const tx = bx - (dx / l) * stop;
      const tz = bz - (dz / l) * stop;
      p.pos.x = s.startPos.x + (tx - s.startPos.x) * ease;
      p.pos.z = s.startPos.z + (tz - s.startPos.z) * ease;
      p.yaw = yawFromDir(dx / l, dz / l, p.yaw);
      p.animState = 'tackle';
      p.tackleTimer = Math.max(0.25, p.tackleTimer);

      if (u >= 1) {
        s.phase = 'impact';
        s.t = 0;
        this.timeScale = T.ST_IMPACT_SCALE;

        const ix = c.pos.x - p.pos.x;
        const iz = c.pos.z - p.pos.z;
        const il = Math.hypot(ix, iz) || 1;
        const nx = ix / il;
        const nz = iz / il;

        c.hasBall = false;
        c.stealImmuneTimer = 0;
        c.stunTimer = T.ST_CARRIER_STUN_SEC;
        c.vel.x = nx * 6.5;
        c.vel.z = nz * 6.5;
        c.animState = 'idle';

        p.tackleTimer = 0.14;
        p.vel.x = nx * 5.2;
        p.vel.z = nz * 5.2;
        p.stamina = 1.0;
        p.sprintExhausted = false;
        p.stealImmuneTimer = 1.35;
        p.pressGuardTimer = 0.9;
        p.superCounterBoost = T.ST_COUNTER_BOOST_SEC;

        e._giveBallTo(p);
        this._awardStar(s.team);

        const evt = {
          type: 'tackle',
          team: s.team,
          success: true,
          superTackle: true,
          slide: true,
          tackleKind: 'slide',
          playerId: p.id,
          playerName: s.tacklerName,
          fromId: c.id,
          pos: { x: e.ball.pos.x, y: 0.35, z: e.ball.pos.z },
          human: true,
        };
        this._emit(evt);
        this._emit({ type: 'super_tackle_impact', team: s.team, playerId: p.id, playerName: s.tacklerName });
      }
      return;
    }

    if (s.phase === 'impact') {
      if (s.t >= T.ST_IMPACT_SEC) {
        s.phase = 'burst';
        s.t = 0;
        this.engine.userControlLock = false;
      }
      return;
    }

    if (s.phase === 'burst') {
      const u = clamp(s.t / T.ST_BURST_SEC, 0, 1);
      this.timeScale = T.ST_IMPACT_SCALE + (1 - T.ST_IMPACT_SCALE) * u * u;
      if (u >= 1) this._finish();
    }
  }

  _stepSuperShot(s, dt) {
    const e = this.engine;
    const shooter = e.players.find((x) => x.id === s.shooterId);
    const gk = e.players.find((x) => x.id === s.gkId);
    if (!shooter) {
      this._finish();
      return;
    }
    const shooterInput = e.getInput(s.team);
    const defInput = e.getInput(s.defTeam);

    if (s.phase === 'aim') {
      const move = shooterInput.getMoveVector();
      const actions = superActs(shooterInput);
      if (move.active) {
        // Screen-space aim: move.z steers across goal mouth, -move.x (or screen up/down) lifts height
        const b = shooterInput.screenBasis || { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
        const sx = move.x * b.right.x + move.z * b.right.z;
        const sy = move.x * b.down.x + move.z * b.down.z;
        s.aim.z += sx * s.dir * 3.8 * dt;
        s.aim.y -= sy * 2.2 * dt;
      }
      if (s.sway) {
        // dragged out of the frame (superShotRisk.js pullStep): the stick fights it, harder every second
        pullStep(s.aim, s.sway, s.t, dt, s.sho, { z: 3.8, y: 2.2 });
        s.swayOff = swayOffset(s.sway, s.t, swayAmp(s.sho, s.t));
      } else {
        s.aim.z = clamp(s.aim.z, -3.1, 3.1);
        s.aim.y = clamp(s.aim.y, 0.35, 2.28);
      }
      const pick = s.choices ? choicePressed(actions, s.choices.length) : -1;
      if (pick >= 0) s.choice = pick;
      if (!shooterInput.isShootHeld()) s.launchReleased = true;
      // Like offline: releasing the charged shot only arms the confirm, the NEXT shoot press fires
      const fireEarly = s.launchReleased && actions.shootPressed && s.t > 0.35;
      if (s.t >= T.SS_AIM_SEC || fireEarly) {
        if (s.fk) {
          this._fkFire(s, shooter); // SUPER RZUT WOLNY: the run-up (no looks, no LEGENDA)
          return;
        }
        // the side's 3rd super shot: he becomes Kmiecik first (game/legendPaths.js), then the atomic volley
        // or (half the time, chosen here) the RAJD LEGENDY slalom through the whole team (game/legendRun.js)
        this._superCount[s.team] += 1;
        const forceLegend = typeof process !== 'undefined' && process.env?.HWG_SS_LEGEND === '1'; // local testing
        const chosen = s.choices?.[s.choice] ?? null;
        if (forceLegend || this._superCount[s.team] === LEGEND.AT) {
          this._startLegend(s, shooter, s.legendNext ? chosen : null);
          return;
        }
        // skill and risk: where the (swaying) reticle was at the release decides (superShotRisk.js)
        const shown = { y: s.aim.y + (s.sway ? s.swayOff.y : 0), z: s.aim.z + (s.sway ? s.swayOff.z : 0) };
        const pt = releasePoint(shown, s.sho);
        const forcedRisk = env('HWG_SS_RISK'); // local testing
        s.risk = ['goal', 'save', 'post', 'bar', 'wide', 'over'].includes(forcedRisk) ? forcedRisk : riskOutcome(pt, { sho: s.sho, gk: s.gkRating });
        s.aim = riskTarget(s.risk, pt);
        s.sway = null;
        const kind = this._pickVariant(s, shooter, s.legendNext ? null : chosen);
        if (kind !== 'classic') {
          this._startVariant(s, shooter, kind);
          return;
        }
        s.phase = 'strike';
        s.t = 0;
        this.timeScale = T.SS_STRIKE_SCALE;
        shooter.animState = 'kick';
        shooter.kickTimer = 0.45;
      }
      return;
    }

    if (s.phase === 'fkrun') {
      this._fkRunStep(s, shooter);
      return;
    }

    if (s.phase === 'legend') {
      // he stands with the ball at his feet while the clients play the transformation
      shooter.vel.x = 0;
      shooter.vel.z = 0;
      shooter.speed = 0;
      shooter.stealImmuneTimer = 9;
      // (the clients first cut to the dragon on the roof: LT.DRAGON_SEC, then the transformation)
      if (s.t >= LEGEND_PHASE_SEC && s.rajd) {
        this._startRajd(s, shooter);
      } else if (s.t >= LEGEND_PHASE_SEC) {
        this._lastVariant[s.team] = 'juggle';
        this._startVariant(s, shooter, 'juggle');
      }
      return;
    }

    if (s.phase === 'rajd') {
      if (s.t >= s.rplan.strikeAt) {
        // the finale the arrows earned (the legend's freeze length on both clients)
        s.rjudge.closeAll();
        s.rajdRes = s.rjudge.res.slice();
        setLegendRunResults(s.rplan, s.rajdRes);
        s.rajdFin = legendRunFinale(s.rplan);
        const b = e.ball.pos;
        this._launchSuperShot(s, shooter, { x: b.x, y: BALL_RADIUS, z: b.z });
        return;
      }
      this._rajdQte(s, shooterInput);
      this._placeRajd(s, shooter);
      return;
    }

    if (s.phase === 'juggle' || s.phase === 'one2') {
      this._stepVariant(s, shooter);
      return;
    }

    if (s.phase === 'strike') {
      if (s.t >= T.SS_STRIKE_SEC) this._launchSuperShot(s, shooter, null);
      return;
    }

    if (s.phase === 'flight') {
      // the juggler comes back down to earth (real time; the legend hangs there through his long freeze)
      const freezeSec = s.legend ? LT.FREEZE_SEC * (s.rajdFin?.freeze ?? 1) : T.SS_FREEZE_SEC;
      if (s.variant === 'juggle' && s.apexY > 0 && (!s.legend || s.freezeDone)) {
        s.fall = (s.fall || 0) + dt;
        shooter.airY = variantFallY(s.apexY, s.fall);
      }
      if (!s.freezeDone) {
        if (s.t < freezeSec) return;
        s.freezeDone = true;
        this.timeScale = 0.58;
      }
      s.flightTime += dt * this.timeScale;
      const progress = clamp(s.flightTime / Math.max(0.2, s.flightDur), 0, 1);
      // the super free kick through the wall: the wall shot owns the frame (its real seconds do not count below)
      if (this._fkWallStep(s, dt)) return;
      const ft = s.fk?.smashT != null ? s.t - Math.min(s.fk.smashT, FK.WALL_CAM_SEC) : s.t;

      // Mid-flight SUPER OBRONA QTE for defending human if they have 3 Keeper Stars!
      const decided = outOf(s) && outOf(s) !== 'goal'; // a save / miss already decided (atomic timing, the aim)
      if (s.hasSaveQte && !s.qteTriggered && !decided && progress >= 0.42 && (!s.fk || s.fk.wallDone)) {
        s.qteTriggered = true;
        this.keeperStars[s.defTeam] = 0;
        s.phase = 'save_qte';
        s.t = 0;
        s.qteProgress = 0;
        this.timeScale = T.SS_QTE_SCALE;
        superActs(defInput); // clear stale presses before QTE opens
        this._emit({
          type: 'super_save_qte_start',
          team: s.defTeam,
          shooterTeam: s.team,
          gkName: s.gkName,
        });
        return;
      }

      // Check arrival near goal line -> resolve keeper dive/save vs unstoppable goal!
      const distToGoal = (s.goalX - e.ball.pos.x) * s.dir;
      if (isSuperMiss(outOf(s))) {
        // on its way to the woodwork: the keeper goes the right way but it is past him; the physics rings it
        // off the post / bar ('wood' once it comes back out)
        if (gk && !s.gkBeaten && distToGoal <= 3.2) {
          s.gkBeaten = true;
          gk.diveDir = Math.sign(s.aim.z - gk.pos.z) || 1;
          gk.diveTimer = 0.65;
          gk.gkDiveKind = 'dive';
          gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
          gk.gkDiveElapsed = 0.2;
          gk.gkPose = 'dive';
        }
        const wide = outOf(s) === 'wide' || outOf(s) === 'over';
        if ((wide && distToGoal <= 0.4) || e.ball.vel.x * s.dir < 0 || distToGoal < -1 || ft >= 1.8) this._woodwork(s);
        return;
      }
      if (distToGoal <= 1.85 || ft >= 1.6) {
        this._resolveSuperShotArrival(s, gk);
      }
      return;
    }

    if (s.phase === 'wood') {
      this.timeScale = Math.min(0.85, 0.3 + s.t * 0.5);
      if (s.t >= ATOM_QTE.HOLD_MISS - 0.3 || e.ball.ownerId) this._finish();
      return;
    }

    if (s.phase === 'net') {
      if (s.t >= 1.4 || e.ball.ownerId) this._finish();
      return;
    }

    if (s.phase === 'save_qte') {
      s.qteProgress = clamp(s.t / T.SS_QTE_SEC, 0, 1);
      const actions = superActs(defInput);
      const pressed = actions.shootPressed || actions.passPressed || actions.lobPressed;
      if (pressed || s.qteProgress >= 1) {
        let grade = 'miss';
        if (pressed) {
          const err = Math.abs(s.qteProgress - T.SS_QTE_SWEET);
          if (err <= 0.065) grade = 'perfect'; // of the ring's progress (x SS_QTE_SEC: ±52 / ±104 ms)
          else if (err <= 0.13) grade = 'good';
          else grade = s.qteProgress < T.SS_QTE_SWEET ? 'early' : 'late';
        }
        s.qteGrade = grade;
        // (a super free kick: a foul + the super power, far harder to stop: SUPER_FK_SAVE)
        let saveOdds = (s.fk ? SUPER_FK_SAVE : { perfect: 0.95, good: 0.62, early: 0.15, late: 0.15, miss: 0 })[grade];
        if (s.atom?.grade === 'perfect') saveOdds *= ATOM_QTE.PERFECT_SAVE_MULT; // a perfectly timed atomic volley
        const saved = Math.random() < saveOdds;
        s.saveOutcome = saved ? (grade === 'perfect' && !s.fk && Math.random() < 0.4 ? 'catch' : 'parry') : 'goal';
        s.phase = 'flight';
        s.t = 0;
        s.freezeDone = true;
        this.timeScale = 0.65;
        this._emit({
          type: 'super_save_qte_result',
          team: s.defTeam,
          grade,
          saved,
          gkName: s.gkName,
        });
      }
    }
  }

  /** Rocket super shot toward the aimed { y, z }: off the grass (from = null) or from where a variant meets it. */
  _launchSuperShot(s, shooter, from) {
    const e = this.engine;
    // the mistimed atomic volley / the aim's miss: at the woodwork (aimed precisely: it must ring off it), wide /
    // over (solved through the real flight too), or at the keeper
    const out = outOf(s);
    const wood = isSuperMiss(out);
    if (out === 'post' || out === 'bar') s.aim = woodworkTarget(out, s.aim);
    if (out === 'save') s.saveOutcome = 'parry';
    const x0 = from ? from.x : shooter.pos.x;
    const z0 = from ? from.z : shooter.pos.z;
    const dx = s.goalX - x0;
    let dz = s.aim.z - z0;
    let dist = Math.hypot(dx, dz) || 1;
    const spd = T.SS_FLIGHT_SPEED;
    const flightDur = clamp(dist / spd, 0.25, 0.95);
    const y0 = Math.max(BALL_RADIUS, from ? from.y : e.ball.pos.y);
    let vy = (s.aim.y - y0 - 0.5 * GRAVITY * flightDur * flightDur) / flightDur;
    let vz = (dz / dist) * spd;
    let vx = (dx / dist) * spd;
    if (wood) ({ vx, vy, vz } = this._solveAt({ x: x0, y: y0, z: z0 }, s.goalX, s.aim, vx, vy, vz));

    shooter.hasBall = false;
    shooter.scripted = false;
    e.stats.shots[s.team] += 1;
    if (!wood) e.stats.onTarget[s.team] += 1;

    launchBall(e.ball, shooter, vx, vy, vz, {
      isShot: true,
      pickupCooldown: 0.35,
    });
    if (from) {
      // struck where the look met it (up in the air), not off his feet
      e.ball.pos.x = from.x;
      e.ball.pos.y = y0;
      e.ball.pos.z = from.z;
      shooter.animState = 'kick';
      shooter.kickTimer = 0.45;
    }
    e.ball.superShot = true;

    s.flightDur = flightDur;
    s.flightTime = 0;
    s.phase = 'flight';
    s.t = 0;
    s.freezeDone = false;
    this.timeScale = s.legend ? 0.002 : 0.02; // freeze-frame on the strike (clients punch the camera in; the legend's three cameras)
    this._emit({
      type: 'super_shot_strike',
      team: s.team,
      shooterId: shooter.id,
      shooterName: s.shooterName,
      variant: s.variant || 'classic',
      ...(s.atom ? { atom: { grade: s.atom.grade, outcome: s.atom.outcome } } : {}),
      ...(s.risk ? { risk: outOf(s) } : {}),
      ...(s.rajdFin ? { finale: s.rajdFin.tier } : {}),
      ...(s.fk ? { fk: true } : {}),
      aim: { ...s.aim },
      pos: { ...shooter.pos },
      ballPos: { x: e.ball.pos.x, y: e.ball.pos.y, z: e.ball.pos.z },
    });
  }

  /** A launch that crosses the goal line (planeX) at aim {y, z} through the real flight (drag): the woodwork. */
  _solveAt(from, planeX, aim, vx, vy, vz) {
    const probe = { pos: { ...from }, vel: { x: vx, y: vy, z: vz }, curve: 0 };
    for (let i = 0; i < 12; i++) {
      probe.pos.x = from.x;
      probe.pos.y = from.y;
      probe.pos.z = from.z;
      probe.vel.x = vx;
      probe.vel.y = vy;
      probe.vel.z = vz;
      const c = predictBallCrossing(probe, planeX, 3.0);
      if (!c) {
        vy += 2;
        continue;
      }
      const ez = aim.z - c.z;
      const ey = aim.y - c.y;
      if (Math.abs(ez) < 0.01 && Math.abs(ey) < 0.01) break;
      vz += (ez / c.t) * 0.95;
      vy += (ey / c.t) * 0.95;
    }
    return { vx, vy, vz };
  }

  /** The atomic volley rang off the post / bar: no goal, a short hold for the clients, then play on. */
  _woodwork(s) {
    if (s.phase === 'wood') return;
    s.phase = 'wood';
    s.t = 0;
    this.engine.ball.superShot = false; // the rebound is live (nobody picks it up before the hold ends: slow)
    this.timeScale = 0.3;
    this._emit({ type: 'super_shot_woodwork', team: s.team, kind: outOf(s) || 'post' });
  }

  /** RAJD LEGENDY: the shooter's push for the defender whose arrow is up (game/superQte.js RajdJudge). */
  _rajdQte(s, inp) {
    const j = s.rjudge;
    if (!j) return;
    const dir = screenDir(inp?.getMoveVector?.(), inp?.screenBasis);
    const i = j.step(s.t, dir);
    if (i < 0) return;
    s.rajdRes = j.res.slice();
    setLegendRunResults(s.rplan, s.rajdRes);
    this._emit({ type: 'rajd_prompt', team: s.team, index: i, ok: j.res[i] === 1 });
  }

  /**
   * LEGENDA: the intro phase (the clients turn him into Kmiecik), then the juggle (_startVariant) or, about
   * half the time, the RAJD LEGENDY (game/legendRun.js): the layout is picked here and sent to both clients
   * (seq.rajd), he is moved back to where the run starts (deep: it needs the room) for the intro.
   */
  _startLegend(s, shooter, chosen = null) {
    const e = this.engine;
    s.legend = true;
    s.phase = 'legend';
    s.t = 0;
    this.timeScale = T.SS_VARIANT_SCALE;
    shooter.vel.x = 0;
    shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.animState = 'idle';
    const forced = typeof process !== 'undefined' ? process.env?.HWG_SS_LEGEND_KIND : null; // local testing: rajd / atom
    const want =
      forced === 'rajd' || forced === 'atom' ? forced : chosen === 'rajd' || chosen === 'atom' ? chosen : Math.random() < 0.5 ? 'rajd' : 'atom';
    s.rajd =
      want === 'rajd'
        ? legendRunLayout({
            p0: shooter.pos,
            D: s.dir,
            aimZ: s.aim.z,
            opponents: rajdOpponents(e.players, s.team),
            seed: Math.floor(Math.random() * 1e9),
          })
        : null;
    if (s.rajd) {
      shooter.pos.x = s.dir * s.rajd.uS;
      shooter.pos.z = s.rajd.zS;
      shooter.yaw = yawFromDir(s.goalX - shooter.pos.x, s.aim.z - shooter.pos.z, shooter.yaw);
      if (e.ball.ownerId === shooter.id) {
        e.ball.pos.x = shooter.pos.x + s.dir * 0.6;
        e.ball.pos.z = shooter.pos.z;
        e.ball.vel.x = 0;
        e.ball.vel.z = 0;
      }
    }
    this._emit({ type: 'super_shot_legend', team: s.team, shooterId: shooter.id, shooterName: s.shooterName, dur: LEGEND_PHASE_SEC, rajd: s.rajd || null });
  }

  /** RAJD LEGENDY: the slalom through the defenders (everybody placed here from the shared plan). */
  _startRajd(s, shooter) {
    const e = this.engine;
    const b = e.ball;
    s.variant = 'rajd';
    s.phase = 'rajd';
    s.t = 0;
    s.rplan = legendRunPlan(s.rajd);
    s.rjudge = new RajdJudge(s.rplan, { grace: RAJD_QTE.NET_GRACE, auto: rajdAuto() });
    s.rajdRes = s.rjudge.res.slice();
    s.rajdFin = null;
    s.rajdIds = [];
    s.vlast = null;
    this.timeScale = T.SS_VARIANT_SCALE;
    shooter.hasBall = false;
    shooter.airY = 0;
    b.ownerId = null;
    b.superShot = true;
    b.pickupCooldown = 9;
    for (const d of s.rplan.defs) {
      const p = e.players.find((x) => x.id === d.id);
      if (!p) continue;
      p.scripted = true;
      p.hasBall = false;
      s.rajdIds.push(p.id);
    }
    this._placeRajd(s, shooter);
  }

  _placeRajd(s, shooter) {
    const e = this.engine;
    const b = e.ball;
    const fr = legendRunFrame(s.rplan, s.t);
    shooter.pos.x = fr.shooter.x;
    shooter.pos.z = fr.shooter.z;
    shooter.airY = fr.shooter.airY;
    shooter.yaw = yawFromDir(fr.shooter.face.x, fr.shooter.face.z, shooter.yaw);
    shooter.vel.x = 0;
    shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.stealImmuneTimer = 9;
    shooter.animState = 'idle';
    for (const df of fr.defs) {
      const p = e.players.find((x) => x.id === df.id);
      if (!p) continue;
      p.pos.x = df.x;
      p.pos.z = df.z;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.animState = 'idle';
      p.yaw = yawFromDir(df.face.x, df.face.z, p.yaw);
    }
    const { x, y, z } = fr.ball;
    if (s.vlast) {
      b.vel.x = (x - s.vlast.x) / SIM_STEP;
      b.vel.y = (y - s.vlast.y) / SIM_STEP;
      b.vel.z = (z - s.vlast.z) / SIM_STEP;
    }
    s.vlast = { x, y, z };
    b.pos.x = x;
    b.pos.y = y;
    b.pos.z = z;
    b.ownerId = null;
    b.superShot = true;
  }

  /**
   * The looks the shooter can pick while he aims (S / A / W, pad A / B / Y: presses the clients send
   * anyway): the LEGENDA's two when this one will be his side's LEGEND.AT-th, else the super shot's.
   * The preselected one is what the game would have rolled on its own.
   */
  _offerChoices(s, shooter) {
    const forceLegend = typeof process !== 'undefined' && process.env?.HWG_SS_LEGEND === '1'; // local testing
    s.legendNext = forceLegend || this._superCount[s.team] + 1 === LEGEND.AT;
    s.choices = shotChoices(this.engine.players, shooter, s.dir, s.legendNext);
    const def = s.legendNext ? (Math.random() < 0.5 ? 'rajd' : 'atom') : pickFrom(s.choices, this._lastVariant[s.team]);
    s.choice = Math.max(0, s.choices.indexOf(def));
  }

  /** classic / juggle / one2 (chosen: the shooter's pick, kept while it is still possible). */
  _pickVariant(s, shooter, chosen = null) {
    const list = variantKinds(this.engine.players, shooter, s.dir);
    const forced = typeof process !== 'undefined' ? process.env?.HWG_SS_VARIANT : null; // local testing
    if (forced && list.includes(forced)) return forced;
    const k = chosen && list.includes(chosen) ? chosen : pickFrom(list, this._lastVariant[s.team]);
    this._lastVariant[s.team] = k;
    return k;
  }

  _startVariant(s, shooter, kind) {
    const e = this.engine;
    const b = e.ball;
    const mate = kind === 'one2' ? findVariantMate(e.players, shooter) : null;
    s.variant = kind;
    s.phase = kind;
    s.t = 0;
    s.vst = variantGeometry(kind, shooter.pos, s.goalX, s.aim.z, s.dir, mate);
    s.vgeo = packGeo(s.vst);
    s.mateId = mate?.id ?? null;
    s.apexY = 0;
    s.fall = 0;
    s.vlast = null;
    // the atomic volley's timing ring (game/superQte.js): graded on the server clock
    s.atom = kind === 'juggle' ? { grade: null, outcome: null } : null;
    superActs(e.getInput(s.team)); // presses from before the ring do not count
    this.timeScale = T.SS_VARIANT_SCALE;
    // the ball leaves his feet: free (no pickups, no keeper) and placed here until the strike
    shooter.hasBall = false;
    shooter.airY = 0;
    b.ownerId = null;
    b.superShot = true;
    b.pickupCooldown = 9;
    b.vel.x = 0;
    b.vel.y = 0;
    b.vel.z = 0;
    if (mate) {
      mate.scripted = true;
      mate.hasBall = false;
    }
    this._emit({
      type: 'super_shot_variant',
      team: s.team,
      variant: kind,
      shooterId: shooter.id,
      mateId: s.mateId,
      dur: variantDuration(kind),
    });
    this._placeVariant(s, shooter);
  }

  _stepVariant(s, shooter) {
    if (s.atom) {
      // ATOMOWE UDERZENIE: the shooter's press at the top of the leap (the clients see the ring a little
      // later than this clock: the sweet spot is NET_LAG later here)
      const acts = superActs(this.engine.getInput(s.team));
      const sweet = ATOM_SWEET + ATOM_QTE.NET_LAG;
      const autoOff = env('HWG_ATOM_AUTO');
      let pressed = Boolean(acts.shootPressed) && s.t >= ATOM_OPEN + ATOM_QTE.ARM;
      if (autoOff != null && autoOff !== '' && s.t >= sweet + Number(autoOff)) pressed = true;
      if (pressed || s.t >= sweet + ATOM_QTE.LATE_SEC) {
        s.atom.grade = atomGrade(pressed ? s.t - sweet : null);
        const forced = env('HWG_ATOM_OUT');
        // on top of the aim's outcome (s.risk; null for the LEGENDA: the timing alone)
        s.atom.outcome = ['goal', 'post', 'bar', 'save'].includes(forced) ? forced : mergeAtom(s.risk, s.atom.grade, atomOutcome(s.atom.grade));
        this._placeVariant(s, shooter);
        this._launchSuperShot(s, shooter, s.vlast || this.engine.ball.pos);
        return;
      }
      this._placeVariant(s, shooter);
      return;
    }
    if (s.t >= variantDuration(s.variant)) {
      this._launchSuperShot(s, shooter, s.vlast || this.engine.ball.pos);
      return;
    }
    this._placeVariant(s, shooter);
  }

  /** Ball / shooter / team-mate where the look puts them at the sequence's real time (after the engine step). */
  _placeVariant(s, shooter) {
    const e = this.engine;
    const b = e.ball;
    const fr = variantFrame(s.vst, s.atom ? atomClock(s.t) : s.t, s.goalX, s.aim.z);
    shooter.pos.x = fr.shooter.x;
    shooter.pos.z = fr.shooter.z;
    shooter.airY = fr.shooter.airY;
    if (s.variant === 'juggle') s.apexY = fr.shooter.airY;
    shooter.yaw = yawFromDir(fr.shooter.face.x, fr.shooter.face.z, shooter.yaw);
    shooter.vel.x = 0;
    shooter.vel.z = 0;
    shooter.speed = 0;
    shooter.stealImmuneTimer = 9;
    shooter.animState = 'idle';
    const m = s.mateId != null ? e.players.find((p) => p.id === s.mateId) : null;
    if (m && fr.mate) {
      m.pos.x = fr.mate.x;
      m.pos.z = fr.mate.z;
      m.vel.x = 0;
      m.vel.z = 0;
      m.speed = 0;
      m.animState = 'idle';
      m.yaw = yawFromDir(fr.mate.face.x, fr.mate.face.z, m.yaw);
    }
    const { x, y, z } = fr.ball;
    if (s.vlast) {
      // the scripted path's velocity (ball spin / trail on the clients)
      b.vel.x = (x - s.vlast.x) / SIM_STEP;
      b.vel.y = (y - s.vlast.y) / SIM_STEP;
      b.vel.z = (z - s.vlast.z) / SIM_STEP;
    }
    s.vlast = { x, y, z };
    b.pos.x = x;
    b.pos.y = y;
    b.pos.z = z;
    b.ownerId = null;
    b.superShot = true;
  }

  _resolveSuperShotArrival(s, gk) {
    const e = this.engine;
    // (the aim's roll already holds the keeper's chance: no extra fluke then; the LEGENDA keeps it)
    const fluke = !s.risk && !s.qteTriggered && s.atom?.grade !== 'perfect' && Math.random() < 0.06; // perfect: nie do obrony
    const saved = s.saveOutcome === 'catch' || s.saveOutcome === 'parry' || fluke;
    e.ball.superShot = false;

    if (saved && gk) {
      const diveSign = Math.sign(s.aim.z - gk.pos.z) || 1;
      gk.diveDir = diveSign;
      gk.diveTimer = 0.72;
      gk.gkDiveKind = 'dive';
      gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
      gk.gkDiveElapsed = 0.15;
      gk.gkDiveDuration = 0.72;
      gk.gkPose = 'dive';
      e.stats.saves[s.defTeam] += 1;

      if (s.saveOutcome === 'catch') {
        e._giveBallTo(gk, { isGKCatch: true });
      } else {
        launchBall(e.ball, gk, -s.dir * 8.5, 5.2, diveSign * 13.0, { isShot: false, pickupCooldown: 0.25 });
      }
      this._emit({
        type: 'save',
        team: s.defTeam,
        playerId: gk.id,
        spectacular: true,
        superSave: true,
        gkName: s.gkName,
        pos: { ...e.ball.pos },
      });
      this._finish();
      return;
    }

    // Unstoppable goal -> let ball cross cleanly into net (or dive miss)
    if (gk) {
      gk.diveDir = Math.sign(s.aim.z - gk.pos.z) || 1;
      gk.diveTimer = 0.65;
      gk.gkDiveKind = 'dive';
      gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
      gk.gkDiveElapsed = 0.2;
      gk.gkPose = 'dive';
      gk.gkSaveCooldown = 1.0;
    }
    // Into the net in slow motion: the ball keeps its no-keeper-contact flag until the goal is given
    // (update() finishes the sequence as soon as the match leaves 'playing')
    s.phase = 'net';
    s.t = 0;
    s.saveOutcome = 'goal';
    e.ball.superShot = true;
    this.timeScale = 0.45;
  }

  _stepHyperShot(s, dt) {
    const e = this.engine;
    const shooter = e.players.find((x) => x.id === s.shooterId);
    if (!shooter) {
      this._finish();
      return;
    }
    const ball = e.ball;

    if (s.phase === 'qte') {
      // Run in under the dropping ball (smooth in real time while the world is in slow motion)
      const tx = ball.pos.x - s.dir * 0.55;
      const tz = ball.pos.z;
      const k = 1 - Math.exp(-5 * dt);
      shooter.vel.x = 0;
      shooter.vel.z = 0;
      shooter.pos.x += (tx - shooter.pos.x) * k;
      shooter.pos.z += (tz - shooter.pos.z) * k;
      shooter.yaw = yawFromDir(s.goalX - shooter.pos.x, -shooter.pos.z, shooter.yaw);
      shooter.animState = 'run';
      shooter.speed = 6;

      const inp = e.getInput(s.team);
      s.qteProgress = clamp(s.t / T.HS_QTE_SEC, 0, 1);
      const actions = superActs(inp);
      const pressed = s.t > 0.1 && Boolean(actions.shootPressed || actions.lobPressed);
      if (!pressed && s.qteProgress < 1) return;

      let grade = 'miss';
      if (pressed) {
        const err = s.qteProgress - T.HS_QTE_SWEET;
        if (Math.abs(err) <= 0.06) grade = 'perfect'; // of the ring's progress (x HS_QTE_SEC: ±54 / ±117 ms)
        else if (Math.abs(err) <= 0.13) grade = 'good';
        else grade = err < 0 ? 'early' : 'late';
      }
      s.qteGrade = grade;
      if (grade !== 'perfect' && grade !== 'good') {
        this._emit({ type: 'hyper_qte_miss', team: s.team, shooterId: shooter.id, grade });
        this._finish();
        return;
      }

      const roll = Math.random();
      const pGoal = T.HS_P_GOAL[grade] ?? 0;
      s.outcome = roll < pGoal ? 'goal' : Math.random() < 0.6 ? 'save' : 'wide';

      const move = inp.getMoveVector();
      const side = move.active && Math.abs(move.z) > 0.2 ? Math.sign(move.z) : Math.random() < 0.5 ? -1 : 1;
      let aimZ = side * (1.7 + Math.random() * 1.3);
      let aimY = 0.7 + Math.random() * 1.6;
      if (s.outcome === 'wide') {
        if (Math.random() < 0.5) aimZ = side * (PITCH.GOAL_HALF_WIDTH + 0.6 + Math.random() * 1.2);
        else aimY = PITCH.GOAL_HEIGHT + 0.5 + Math.random() * 0.8;
      }
      const spd = grade === 'perfect' ? 34 : 29;
      const dx = s.goalX - ball.pos.x;
      const dz = aimZ - ball.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const ft = clamp(dist / spd, 0.22, 0.95);
      const vy = (aimY - ball.pos.y - 0.5 * GRAVITY * ft * ft) / ft;

      shooter.pos.x = ball.pos.x - s.dir * 0.55;
      shooter.pos.z = ball.pos.z;
      shooter.yaw = yawFromDir(dx, dz, shooter.yaw);
      shooter.animState = 'kick';
      shooter.kickTimer = 0.48;
      e.stats.shots[s.team] += 1;
      if (s.outcome !== 'wide') e.stats.onTarget[s.team] += 1;

      launchBall(ball, shooter, (dx / dist) * spd, vy, (dz / dist) * spd, { isShot: true, pickupCooldown: 0.3 });
      ball.hyperShot = s.outcome !== 'wide'; // goal / save are scripted: no keeper contact, no pickups
      s.aim = { y: aimY, z: aimZ };
      s.phase = 'flight';
      s.t = 0;
      s.flightT = 0;
      this.timeScale = 0.3;
      e.userControlLocks[s.team] = false;
      shooter.scripted = false;
      this._emit({
        type: 'hyper_shot_strike',
        team: s.team,
        shooterId: shooter.id,
        shooterName: s.shooterName,
        style: s.style,
        styleLabel: s.styleLabel,
        grade,
        outcome: s.outcome,
        aim: { ...s.aim },
        pos: { ...ball.pos },
      });
      return;
    }

    if (s.phase === 'flight') {
      s.flightT += dt * this.timeScale;
      this.timeScale = Math.min(1, this.timeScale + dt * 0.9);
      const distToGoal = (s.goalX - ball.pos.x) * s.dir;
      const gk = e.players.find((x) => x.id === s.gkId);
      if (s.outcome === 'save' && gk && distToGoal <= 1.7) {
        this._scriptedSave(gk, s.defTeam, s.dir, s.aim.z, s.gkName || gk.data?.surname || '', { hyper: true });
        this._finish();
        return;
      }
      if (s.outcome === 'goal' && gk && !s.gkBeaten && distToGoal <= 3.2) {
        // the keeper goes the right way but can't get there
        s.gkBeaten = true;
        gk.diveDir = Math.sign(s.aim.z - gk.pos.z) || 1;
        gk.diveTimer = 0.6;
        gk.gkDiveKind = 'dive';
        gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
        gk.gkDiveElapsed = 0.1;
        gk.gkPose = 'dive';
      }
      if (ball.ownerId || s.flightT > T.HS_FLIGHT_MAX_SEC || distToGoal < -1.5) this._finish();
    }
  }

  /** Scripted parry / catch at the goal (SUPER OBRONA and a saved hyper shot). */
  _scriptedSave(gk, defTeam, dir, aimZ, gkName, { catchIt = false, hyper = false, superSave = false } = {}) {
    const e = this.engine;
    const diveSign = Math.sign(aimZ - gk.pos.z) || 1;
    gk.diveDir = diveSign;
    gk.diveTimer = 0.72;
    gk.gkDiveKind = 'dive';
    gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
    gk.gkDiveElapsed = 0.15;
    gk.gkDiveDuration = 0.72;
    gk.gkPose = 'dive';
    e.stats.saves[defTeam] += 1;
    e.ball.superShot = false;
    e.ball.hyperShot = false;
    if (catchIt) {
      e._giveBallTo(gk, { isGKCatch: true });
    } else {
      launchBall(e.ball, gk, -dir * 8.5, 5.2, diveSign * 13.0, { isShot: false, pickupCooldown: 0.25 });
    }
    this._emit({
      type: 'save',
      team: defTeam,
      playerId: gk.id,
      spectacular: true,
      superSave,
      hyperSave: hyper,
      gkName,
      pos: { ...e.ball.pos },
    });
  }

  _finish() {
    const e = this.engine;
    if (this.seq?.shooterId) {
      const p = e.players.find((x) => x.id === this.seq.shooterId);
      if (p) {
        p.scripted = false;
        if (this.seq.variant) p.airY = 0;
      }
    }
    if (this.seq?.mateId != null) {
      const m = e.players.find((x) => x.id === this.seq.mateId);
      if (m) m.scripted = false;
    }
    for (const id of [...(this.seq?.rajdIds || []), ...(this.seq?.fk?.wallIds || [])]) {
      const m = e.players.find((x) => x.id === id);
      if (m) m.scripted = false;
    }
    e.ball.superShot = false;
    e.ball.hyperShot = false;
    e.userControlLock = false;
    this.seq = null;
    this.timeScale = 1;
  }

  cancel() {
    this._finish();
    this._fkNet = null;
  }

  getSnapshot() {
    const s = this.seq;
    return {
      superStars: { ...this.superStars },
      keeperStars: { ...this.keeperStars },
      tackleShields: { ...this.tackleShields },
      passStreak: { ...this.passStreak },
      ready: {
        red: { ...this.ready.red },
        blue: { ...this.ready.blue },
      },
      timeScale: +this.timeScale.toFixed(3),
      seq: s
        ? {
            id: s.id,
            kind: s.kind,
            team: s.team,
            defTeam: s.defTeam,
            phase: s.phase,
            shooterId: s.shooterId || s.tacklerId || null,
            shooterName: s.shooterName || s.tacklerName || '',
            gkName: s.gkName || '',
            // while aiming: the reticle as it sways (the steered aim + the sway), after the release: the target
            aim: s.aim
              ? s.phase === 'aim' && s.sway
                ? { y: +(s.aim.y + s.swayOff.y).toFixed(2), z: +(s.aim.z + s.swayOff.z).toFixed(2) }
                : { y: +s.aim.y.toFixed(2), z: +s.aim.z.toFixed(2) }
              : null,
            ...(s.risk && (s.phase === 'flight' || s.phase === 'save_qte' || s.phase === 'wood' || s.phase === 'net') ? { risk: outOf(s) } : {}),
            ...(s.phase === 'aim' && s.choices ? { choices: s.choices, choice: s.choice } : {}),
            qteProgress: s.qteProgress != null ? +s.qteProgress.toFixed(3) : 0,
            qteGrade: s.qteGrade || null,
            style: s.style || null,
            styleLabel: s.styleLabel || null,
            hasSaveQte: Boolean(s.hasSaveQte),
            gkId: s.gkId || null,
            dir: s.dir || null,
            outcome: s.outcome || s.saveOutcome || null,
            t: +s.t.toFixed(3),
            ...(s.legend ? { legend: true } : {}),
            // the RAJD LEGENDY's layout (both clients rebuild the same plan from it: game/legendRun.js)
            ...(s.rajd && (s.phase === 'legend' || s.phase === 'rajd') ? { rajd: s.rajd } : {}),
            ...(s.rajdRes ? { rajdRes: s.rajdRes } : {}),
            ...(s.rajdFin ? { rajdFin: s.rajdFin.tier } : {}),
            ...(s.atom ? { atom: { g: s.atom.grade, o: s.atom.outcome } } : {}),
            ...(s.variant ? { variant: s.variant, mateId: s.mateId ?? null, vgeo: s.vgeo || null } : {}),
            // the super free kick: the spot, the wall, the run (both clients stage the run-up and the wall smash)
            ...(s.fk ? { fk: packFk(s.fk) } : {}),
          }
        : null,
    };
  }
}
