// Online (PvP) cinematics for the SUPER STRZAŁ and HIPER STRZAŁ — both players see the same film.
//
// The server (server/superDirector.js) owns the sequence: phases, slow motion, ball flight, keeper.
// This module only stages it on the client from the snapshot's `super.seq` (kind / phase / shooterId /
// gkId / dir / aim / outcome) plus the director's events, reusing the offline renderers:
//   - SuperShotFx (3D reticle, gather sparks, impact rings + turf, rocket trail, keeper arm bricks)
//   - HyperShotFx (swirl, strike rings + bricks, trail, landing ring)
//   - SuperShotHud / HyperShotHud (letterbox, title cards, flash, speed lines, outcome line)
// and drives the camera with StadiumCameraController.setCinematic(fx.pose).
//
// Super shot:  aim (over the shoulder, 3D reticle for the shooter) -> strike (side-on wind-up, pose)
//              or one of the looks from superShotPaths.js instead of the wind-up: 'juggle' (ATOMOWE
//              UDERZENIE, keepy-ups and a volley at the top of a leap) / 'one2' (KLEPKA Z WOLEJA, a pass to
//              a team-mate and a volley of his chip back): the server places everybody, here the poses,
//              the camera and the sounds; a side's 3rd super shot is the LEGENDA ('legend' phase first:
//              the shooter turns into Kmiecik, game/legendPaths.js + scene/legendLook.js, then the juggle,
//              struck in a long freeze-frame seen from three cameras; or, about half the time, the RAJD
//              LEGENDY, game/legendRun.js: the server sends the layout in seq.rajd, both clients rebuild
//              the same plan, stage the slalom ('rajd' phase: poses on a clock read off the snapshot,
//              cameras, scene/legendRunFx.js legs / words) and the bomb from the edge of the box)
//              -> freeze-frame punch-in -> chase cam -> reverse shot from the goal (SUPER OBRONA QTE
//              is played here too) -> net shot after a goal / hold after a save -> hand back.
// The super shot's own QTEs (game/superQte.js, HUD ui/superQteHud.js — the offline SuperShot's instance):
//   - RAJD LEGENDY: the arrow before each defender, on this client's run clock; the server judges the push and
//     sends seq.rajdRes, fed into the plan here (the same stumbles on both screens) + the pips / "Czysto!";
//     the finale (seq.rajdFin / the strike's 'finale') scales the legend's freeze and the bang.
//   - ATOMOWE UDERZENIE timing: the juggle runs on atomClock(phaseT) (the hang at the top), the closing ring
//     over the ball (tappable on touch); the server grades the press and sends the grade / outcome with the
//     strike ('super_shot_strike'.atom): the pop, "Nie do obrony!", or the post / bar ('wood' phase) / save.
//   The defending player sees the same prompts in 'watch' mode (no buttons).
//   - The aim's skill and risk (game/superShotRisk.js) is the server's: seq.aim already sways, the outcome comes
//     as seq.risk / 'super_shot_strike'.risk (a save, or the post / bar / wide / over via 'super_shot_woodwork').
// SUPER RZUT WOLNY (server: seq.fk on a 'super_shot'; game/superFreeKickCore.js, offline game/superFreeKick.js):
//   the aim -> 'fkrun' (the server places the runner; here his sprint pose, the side-on tracking camera, the
//   studs) -> the strike from the spot (a bigger bang) -> the chase camera -> seq.fk.smash: the camera holds on
//   the wall while its players are knocked aside and their heads pop off into bricks (the same helpers and
//   WallSmashFx as offline, on a copy of each wall player's place: the server leaves them standing) -> the
//   reverse shot (SUPER OBRONA ring as above) -> a goal tears the net, the server flies the ball on through it.
//   The wall and the heads are put back when the camera hands back.
// Hyper shot:  QTE (slow push-in to a low side-on view, swirl) -> strike (rings, title, acrobatic
//              pose) -> pan after the ball -> cut to beside the goal for the outcome -> hand back.
//
// main.js: update(state, dt) before world.syncState (after OnlineSuperFx.sync), handleEvent(evt),
// startMatch(myTeam), stop().
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import {
  VARIANT_TUNING as VT,
  VARIANT_WORDS,
  variantDuration,
  variantShooterLimbs,
  variantMateLimbs,
  goalDirXZ,
  headPopFor,
} from '../game/superShotPaths.js';
import { LEGEND, LEGEND_TUNING as LT, legendIntroLimbs, legendIntroCamera, legendFreezeCamera, legendCut } from '../game/legendPaths.js';
import { startLegendMorph } from '../scene/legendLook.js';
import { legendDragonFor } from '../scene/legendDragon.js';
import { RAJD, RAJD_TUNING as RJ, legendRunPlan, legendRunFrame, legendRunLimbs, legendRunCamera, legendRunKeep, legendRunClock, storyAt } from '../game/legendRun.js';
import { LegendRunFx, applyRajdPose } from '../scene/legendRunFx.js';
import { setLegendRunResults, RAJD_FINALE } from '../game/legendRun.js';
import { atomClock, atomRing, RAJD_QTE } from '../game/superQte.js';
import { SUPER_FK_TUNING as FK, fkRunLimbs, fkStrideStep } from '../game/superFreeKickCore.js';
import { knockWallPlayer, wallImpactFx, stepWallKnocks, standUpWallKnock, wallStyleStart, wallStyle } from '../game/superFreeKick.js';
import { WallSmashFx } from '../scene/superFreeKickFx.js';
import { t } from '../i18n.js';
import { serverText } from './onlineClient.js';

const HL = PITCH.HALF_LENGTH;
/** Banner for a super shot that stayed out (the post / bar / wide / over). */
const missText = (kind) =>
  kind === 'bar' ? t('Poprzeczka!') : kind === 'wide' ? t('Minimalnie obok!') : kind === 'over' ? t('Tuż nad poprzeczką!') : t('Słupek!');
const HW = PITCH.GOAL_HALF_WIDTH;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

// Must match server/superDirector.js PVP_SUPER_TUNING
const SS_STRIKE_SEC = 0.6;
const SS_FREEZE_SEC = 0.24;
const HS_QTE_SEC = 1.25;

const AIM_SWING = 0.7; // s real: match camera -> over the shoulder
const CUT_TO_REVERSE = 0.5; // fraction of the flight before the reverse shot from the goal
const HOLD_GOAL = 1.5; // s real on the net shot after a goal
const HOLD_SAVE = 1.0;
const HOLD_MISS = 0.45;
const FX_LINGER = 2.2; // s particles keep falling after the camera is handed back
const UP = new THREE.Vector3(0, 1, 0);
const GOLD = new THREE.Color('#ffd76a');
const ORANGE = new THREE.Color('#ff8a1f');
const WHITE = new THREE.Color('#ffffff');
const isVariantPhase = (ph) => ph === 'juggle' || ph === 'one2';
const reducedMotion = () => {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
};
const wrapAngle = (a) => {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
};

const RETICLE_CORNERS = [
  { y: 2.28, z: 3.0 },
  { y: 2.28, z: -3.0 },
  { y: 0.6, z: 3.0 },
  { y: 0.6, z: -3.0 },
];

// Acrobatic strike poses per hyper style: limb / body targets at the contact (see _poseHyper)
const HYPER_POSES = {
  volley: { legR: -1.75, legL: 0.2, armL: 0.9, armR: -1.2, spreadL: 1.1, spreadR: -0.9, pitch: 0.12, roll: 0.42, lift: 0.18 },
  bicycle: { legR: -2.7, legL: -1.1, armL: -0.6, armR: -0.6, spreadL: 1.4, spreadR: -1.4, pitch: -1.35, roll: 0.1, lift: 1.05 },
  scorpion: { legR: 2.5, legL: 0.6, armL: -1.2, armR: -1.2, spreadL: 1.2, spreadR: -1.2, pitch: 1.2, roll: 0, lift: 0.55 },
  flying_volley: { legR: -1.9, legL: -0.4, armL: 1.2, armR: -0.8, spreadL: 1.3, spreadR: -1.0, pitch: 0.1, roll: 1.2, lift: 0.85 },
  heel_volley: { legR: 1.5, legL: -0.15, armL: 0.5, armR: 0.5, spreadL: 0.8, spreadR: -0.8, pitch: 0.28, roll: -0.15, lift: 0.22 },
};

export class OnlineCinematics {
  constructor({ world, superShot, hyperShot, sfx = null, audio = null, getInput = null, getPadInfo = null }) {
    this.world = world;
    this.getInput = getInput; // the local controller: shot-look chooser taps + its key / pad glyphs
    this.getPadInfo = getPadInfo;
    this.audio = audio;
    this.ssFx = superShot?.fx || null;
    this.ssHud = superShot?.hud || null;
    this.hsFx = hyperShot?.fx || null;
    this.hsHud = hyperShot?.hud || null;
    this.sfx = sfx;
    this.myTeam = 'red';
    this.active = false;
    this.cur = null; // the sequence being staged (see _begin)
    this._linger = 0;
    this._lingerFx = null;
    this._hidden = [];
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._ball = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._focus = new THREE.Vector3();
    this._path = Array.from({ length: 14 }, () => new THREE.Vector3());
    this._legendMorphs = []; // LEGENDA looks waiting for the end of the goal to be reverted
    this.rajdFx = this.ssFx ? new LegendRunFx({ world, fx: this.ssFx, sfx, audio }) : null; // RAJD LEGENDY
    this.qHud = superShot?.qteHud || null; // the rajd's arrows, the atomic volley's ring
    // SUPER RZUT WOLNY: the wall's heads (scene/superFreeKickFx.js) and the knocked wall players
    this.fkHeads = this.ssFx ? new WallSmashFx(this.ssFx, { onBreak: (k) => audio?.playBrickCrunch?.(k) }) : null;
    this._fkWall = null; // { t: wall clock (real s), knocks }
  }

  get busy() {
    return Boolean(this.cur);
  }

  startMatch(myTeam = 'red') {
    this.stop();
    this.myTeam = myTeam;
    // a new match starts its sequence ids over: what the last one played must not block them
    this._ended = new Set();
    this.active = true;
  }

  stop() {
    if (this.cur) this._release(true);
    this._clearFkWall();
    this._revertLegends();
    this.rajdFx?.clear();
    this.world.hideReferee = false;
    this.ssFx?.clear();
    this.hsFx?.clear();
    this.ssHud?.reset?.();
    this.hsHud?.reset?.();
    this.qHud?.reset?.();
    this._linger = 0;
    this._lingerFx = null;
    this.active = false;
  }

  // ===========================================================================
  // Events (exact moments the 25 Hz snapshots would smear)
  // ===========================================================================
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const c = this.cur;
    switch (evt.type) {
      case 'super_shot_strike':
        if (c?.kind === 'super_shot') this._superLaunch(evt);
        break;
      case 'super_save_qte_result':
        if (c?.kind === 'super_shot') c.saveGrade = evt.grade;
        break;
      case 'super_shot_woodwork':
        if (c?.kind === 'super_shot' && !c.wood) {
          c.wood = evt.kind || 'post';
          this._atomMissFx(c, missText(c.wood));
        }
        break;
      case 'save':
        if (c && (evt.superSave || evt.hyperSave)) {
          if (c.kind === 'super_shot' && c.atomOut === 'save' && !c.saved) this._atomMissFx(c, t('Obronił!'));
          c.saved = true;
          c.fx?.shake?.(0.4);
          c.hud?.flash?.(0.7);
          this.world.postfx?.pulse?.('hit', 1.1);
        }
        break;
      case 'hyper_shot_strike':
        if (c?.kind === 'hyper_shot') this._hyperStrike(evt);
        break;
      case 'hyper_qte_miss':
        if (c?.kind === 'hyper_shot') {
          c.missed = true;
          this._release(false);
        }
        break;
      default:
        break;
    }
  }

  // ===========================================================================
  // Frame
  // ===========================================================================
  update(state, dt, timeScale = 1) {
    if (!this.active) return;
    const d = clamp(dt || 0, 0, 0.05);
    // sequence clocks run on the wall clock (the server is real time; main.js caps dt at 0.05 s,
    // which would make the film lag behind it on a slow device)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rt = this._lastNow ? clamp((now - this._lastNow) / 1000, 0, 0.25) : d;
    this._lastNow = now;
    this._frameDt = rt;
    const seq = state?.super?.seq || null;
    const cinematic = seq && (seq.kind === 'super_shot' || seq.kind === 'hyper_shot');
    // the goal (and its celebration) is over: the legend goes back to being the man he was
    if (this._legendMorphs.length && !this.cur && state?.phase && state.phase !== 'goal') this._revertLegends();

    if (cinematic && (!this.cur || this.cur.id !== seq.id) && !this._ended?.has(seq.id)) {
      if (this.cur) this._release(true);
      this._begin(seq, state);
    }

    const c = this.cur;
    if (c) {
      if (seq && seq.id === c.id) {
        if (seq.phase !== c.phase) {
          c.prevPhase = c.phase;
          c.phase = seq.phase;
          c.phaseT = 0;
          this._onPhase(c, state);
        }
        c.seq = seq;
        this._choices(c, seq);
        if (seq.legend) c.legend = true; // (also when the intro was missed)
        if (seq.rajd && !c.rajdPlan) c.rajdPlan = legendRunPlan(seq.rajd);
        if (seq.rajdRes && c.rajdPlan) this._rajdResults(c, seq.rajdRes);
        if (seq.rajdFin && !c.rajdFin) this._setFinale(c, seq.rajdFin);
        if (seq.atom?.o && !c.atomOut) c.atomOut = seq.atom.o;
        if (seq.risk && !c.atomOut) c.atomOut = seq.risk; // the aim's outcome (superShotRisk.js)
        if (seq.phase === 'wood' && !c.wood) {
          c.wood = ['bar', 'wide', 'over'].includes(c.atomOut) ? c.atomOut : 'post';
          this._atomMissFx(c, missText(c.wood));
        }
        // SUPER RZUT WOLNY: the ball got to the wall (on the snapshot's clock, with the ball we show)
        if (c.fk && seq.fk && !c.fk.smashed && seq.fk.smash) this._fkSmash(c, state);
        if (c.fk && seq.fk?.done && c.fk.wallT != null) c.fk.wallDone = true;
      } else if (!c.ended) {
        c.ended = true;
        c.holdT = 0;
        c.goal = state?.phase === 'goal';
        c.hold = c.goal ? HOLD_GOAL : c.saved || c.wood ? HOLD_SAVE : HOLD_MISS;
        this._onEnd(c, state);
      }
      c.t += rt;
      c.phaseT += rt;
      if (c.dragonOn && rt > 0) legendDragonFor(this.world)?.update(rt, c.phaseT);
      if (c.fk?.wallT != null && !c.fk.wallDone) {
        c.fk.wallT += rt;
        if (c.fk.wallT >= FK.WALL_CAM_SEC + 0.15) c.fk.wallDone = true; // (the server's flag got lost)
      }
      if (c.ended) {
        c.holdT += rt;
        if (c.holdT >= c.hold) this._release(false);
      }
    }

    // the super free kick's wall: knocked aside and its heads into bricks on the wall's own slow clock
    if (this._fkWall) {
      const w = this._fkWall;
      w.t += rt;
      const wd = w.t < FK.WALL_HITSTOP ? 0 : rt * FK.WALL_FX_RATE;
      stepWallKnocks(w.knocks, wd);
      this.fkHeads?.update(wd);
    }

    // the run's defenders / legs: on the run's clock, then lying there; snapping back after the hand-back
    if (this.rajdFx?.active) {
      if (this.cur?.rajdOn && this.cur.phase === 'rajd') this.rajdFx.update(this.cur.rajdT || 0, rt);
      else this.rajdFx.update(this.rajdFx.t + rt, rt);
    }

    const cc = this.cur;
    const ballPos = this._ballPos(state);
    const inFreeze = cc?.phase === 'flight' && cc.kind === 'super_shot' && cc.phaseT < this._freezeSec(cc);
    let fxScale = inFreeze ? (cc.legend ? LT.FX_SCALE : 0.06) : cc?.phase === 'legend' ? 0.6 : Math.max(timeScale, 0.05);
    if (cc?.phase === 'rajd') fxScale = cc.rajdRate ?? 0.6;
    if (cc) {
      this._bindVisuals(cc);
      if (cc.kind === 'super_shot') this._superCamera(cc, state, rt);
      else this._hyperCamera(cc, state, rt);
      if (cc.kind === 'super_shot') this._atomRingStep(cc, state);
      this._hideNearCamera(cc);
      cc.fx.update(d, d * fxScale, ballPos);
      this.sfx?.update?.(d);
    } else if (this._linger > 0 && this._lingerFx) {
      this._linger -= d;
      this._lingerFx.update(d, d, null);
      if (this._linger <= 0) {
        this._lingerFx.clear();
        this._lingerFx = null;
      }
    }
  }

  // ===========================================================================
  // Sequence lifecycle
  // ===========================================================================
  _begin(seq, state) {
    const isSuper = seq.kind === 'super_shot';
    const fx = isSuper ? this.ssFx : this.hsFx;
    const hud = isSuper ? this.ssHud : this.hsHud;
    if (!fx || !hud) return;
    const other = isSuper ? this.hsFx : this.ssFx;
    other?.clear();
    if (this._lingerFx) {
      this._lingerFx.clear();
      this._lingerFx = null;
      this._linger = 0;
    }
    fx.clear();

    const w = this.world;
    const cc = w.cameraController;
    const dir = seq.dir || 1;
    const shooter = this._player(state, seq.shooterId);
    if (seq.kind === 'super_shot') legendDragonFor(this.world)?.preload(this.sfx); // the LEGENDA's dragon
    const c = {
      id: seq.id,
      kind: seq.kind,
      seq,
      team: seq.team,
      mine: seq.team === this.myTeam,
      phase: seq.phase,
      prevPhase: null,
      phaseT: 0,
      t: 0,
      dir,
      GX: dir * HL,
      fx,
      hud,
      ended: false,
      saved: false,
      goal: false,
      hold: 0,
      holdT: 0,
      camStart: {
        pos: cc.camera.position.clone(),
        look: (cc.currentLook || this._v.set(shooter?.pos.x || 0, 1, shooter?.pos.z || 0)).clone(),
        fov: cc.camera.fov,
      },
      camSide: { x: 0, z: -1 },
      shooterVisual: null,
      gkVisual: null,
      shooterRef: { x: shooter?.pos.x ?? 0, z: shooter?.pos.z ?? 0 },
      x0: null,
      cut: false,
      armsBroken: false,
      strikeT: -1,
      style: seq.style || 'volley',
      outcome: null,
      // SUPER RZUT WOLNY (seq.fk): the run's stride, the wall shot
      fk: seq.fk ? { stride: 0, smashed: false, wallT: null, wallDone: false, camPos: null, camLook: null } : null,
    };
    this.cur = c;
    if (!this._ended) this._ended = new Set();

    fx.setCamera(c.camStart.pos, c.camStart.look, c.camStart.fov, 0);
    fx.update(0, 0, null);
    cc.setCinematic(fx.pose);
    c.camSide = this._cameraSide(c, shooter, seq.aim?.z ?? 0);

    const pf = w.postfx;
    if (isSuper) {
      fx.setTheme?.(seq.team === 'blue' ? 'blue' : 'red');
      fx.setGoalDir?.(dir);
      // flag in the shooter's colours + the name line (rivalSuperShot.js look)
      hud.theme?.({ word: seq.fk ? t('Super rzut wolny!') : t('Super strzał!'), team: seq.team === 'blue' ? 'blue' : 'red', sub: seq.shooterName || '' });
      if (c.mine) {
        fx.showReticle(true, RETICLE_CORNERS);
        if (seq.fk) hud.title(true, t('Przez mur, bramkarza i siatkę!'));
      } else {
        // the defender: the offline rival super shot warning — title card + letterbox while the rival aims
        hud.cine(true);
        hud.title(true, seq.shooterName || '');
      }
      fx.setIgnite(0.35);
      pf?.setGrade({ saturation: 0.32, tint: [0.94, 1.0, 1.14] }, { rate: 5 });
      pf?.setCinematic(0.9);
      this.sfx?.setMuffle?.(1, 0.12);

    } else {
      hud.cine(true);
      hud.vignette?.(true);
      fx.setIgnite(0.45);
      pf?.setGrade({ saturation: 0.5, tint: [1.08, 0.98, 0.9] }, { rate: 4 });
      pf?.setCinematic(0.8);
      this.sfx?.setMuffle?.(0.7, 0.12);
      this.sfx?.whoosh?.(0.5, { from: 300, to: 2600, vol: 0.16 });
    }
    this._onPhase(c, state);
  }

  /** My super shot's aim: the shot looks the server offers (seq.choices, picked with S / A / W or a tap). */
  _choices(c, seq) {
    const hud = c.hud;
    if (!hud?.setChoices) return;
    const show = c.kind === 'super_shot' && c.mine && seq.phase === 'aim' && Array.isArray(seq.choices);
    if (!show) {
      if (c.choosing) hud.setChoices(null);
      c.choosing = false;
      return;
    }
    c.choosing = true;
    const input = this.getInput?.() || null;
    hud.setDevice?.(input?.lastInputSource || 'keyboard', Boolean(this.getPadInfo?.()?.isPlayStation));
    hud.setChoices(seq.choices, seq.choice | 0, input);
  }

  _onPhase(c, state) {
    const pf = this.world.postfx;
    if (c.dragonOn && c.phase !== 'legend') this._dragonOff(c, true); // (the server moved on early)
    if (c.kind === 'super_shot') {
      if (c.phase === 'strike') {
        c.fx.showReticle(false);
        c.hud.cine(true);
        if (!c.mine) c.hud.title(false); // back with the flash on the strike
        const shooter = this._player(state, c.seq.shooterId);
        c.camSide = this._cameraSide(c, shooter, c.seq.aim?.z ?? 0);
        if (shooter) c.shooterRef = { x: shooter.pos.x, z: shooter.pos.z };
        this.sfx?.setHeartbeat?.(false);
        this.sfx?.setMuffle?.(0.55, 0.2);
        this.sfx?.chargeUp?.(SS_STRIKE_SEC);
        pf?.setGrade({ saturation: 0.55, tint: [1.12, 0.9, 0.94] }, { rate: 4 });
      } else if (c.phase === 'fkrun') {
        // SUPER RZUT WOLNY: a cut to the run-up
        c.fx.showReticle(false);
        c.hud.cine(true);
        c.hud.title(false);
        const shooter = this._player(state, c.seq.shooterId);
        c.camSide = this._cameraSide(c, shooter, c.seq.aim?.z ?? 0);
        if (shooter) c.shooterRef = { x: shooter.pos.x, z: shooter.pos.z };
        pf?.pulse?.('cut', 0.5);
        this.sfx?.setHeartbeat?.(false);
        this.sfx?.setMuffle?.(0.55, 0.2);
        this.sfx?.chargeUp?.(FK.RUN_SEC + 0.09);
        pf?.setGrade({ saturation: 0.6, tint: c.team === 'blue' ? [0.92, 0.98, 1.14] : [1.12, 0.92, 0.94] }, { rate: 4 });
      } else if (c.phase === 'legend') {
        c.legend = true;
        c.legendStage = 0;
        c.legendCut = -1;
        c.fx.showReticle(false);
        c.hud.cine(true);
        c.hud.title(false);
        c.hud.theme?.({ word: LEGEND.word, team: c.team === 'blue' ? 'blue' : 'red', sub: LEGEND.name });
        const shooter = this._player(state, c.seq.shooterId);
        c.camSide = this._cameraSide(c, shooter, c.seq.aim?.z ?? 0);
        if (shooter) c.shooterRef = { x: shooter.pos.x, z: shooter.pos.z };
        const pose = c.fx.pose;
        c.legendFrom = pose?.position
          ? { pos: pose.position.clone(), look: pose.lookAt.clone(), fov: pose.fov ?? 40 }
          : null;
        if (c.seq.rajd) {
          // the RAJD LEGENDY: the server moved him back to where the run starts
          if (!c.rajdPlan) c.rajdPlan = legendRunPlan(c.seq.rajd);
          c.legendFrom = null;
          pf?.pulse?.('cut', 0.9);
          c.hud.flash?.(0.6);
          this.world.hideReferee = true;
        }
        // first the dragon on the roof (scene/legendDragon.js): the server's phase is LT.DRAGON_SEC longer,
        // so without the model the camera just waits on him; the charge-up comes with the cut back
        c.dragonSec = LT.DRAGON_SEC;
        c.dragonOn = Boolean(legendDragonFor(this.world)?.start(this.sfx));
        if (c.dragonOn) {
          c.legendFrom = null;
          pf?.pulse?.('cut', 0.7);
        }
        this.sfx?.setHeartbeat?.(false);
        this.sfx?.setMuffle?.(0.55, 0.2);
        pf?.setGrade({ saturation: 0.55, tint: [1.12, 0.9, 0.94] }, { rate: 4 });
      } else if (c.phase === 'rajd') {
        this._rajdBegin(c, state);
      } else if (isVariantPhase(c.phase)) {
        if (c.legend) {
          c.morph?.finish();
          c.hud.title(false);
          this.world.postfx?.pulse?.('cut', 0.6);
        }
        c.variant = c.phase;
        c.vgeo = c.seq.vgeo || null;
        c.mateId = c.seq.mateId ?? null;
        c.vSounds = 0;
        c.fx.showReticle(false);
        c.hud.cine(true);
        if (!c.mine) c.hud.title(false);
        c.hud.theme?.({ word: t(VARIANT_WORDS[c.variant]), team: c.team === 'blue' ? 'blue' : 'red', sub: c.legend ? LEGEND.name : c.seq.shooterName || '' });
        const shooter = this._player(state, c.seq.shooterId);
        c.camSide = this._cameraSide(c, shooter, c.seq.aim?.z ?? 0);
        if (shooter) c.shooterRef = { x: shooter.pos.x, z: shooter.pos.z };
        c.camFrom = {
          pos: this.world.cameraController.camera.position.clone(),
          look: (this.world.cameraController.currentLook || this._v.set(c.shooterRef.x, 1, c.shooterRef.z)).clone(),
        };
        if (c.fx.pose?.position) c.camFrom.pos.copy(c.fx.pose.position);
        if (c.fx.pose?.lookAt) c.camFrom.look.copy(c.fx.pose.lookAt);
        this.sfx?.setHeartbeat?.(false);
        this.sfx?.setMuffle?.(0.55, 0.2);
        this.sfx?.chargeUp?.(variantDuration(c.variant));
        pf?.setGrade({ saturation: 0.55, tint: [1.12, 0.9, 0.94] }, { rate: 4 });
      } else if (c.phase === 'save_qte') {
        pf?.setGrade({ saturation: 0.4, tint: [0.9, 1.0, 1.18] }, { rate: 6 });
        c.hud.speedLines(0);
      } else if (c.phase === 'flight' && c.prevPhase === 'save_qte') {
        pf?.setGrade({ saturation: 1.2, tint: [1.0, 1.0, 1.05] }, { rate: 4 });
      }
    }
  }

  _onEnd(c, state) {
    const pf = this.world.postfx;
    if (c.goal) {
      const b = this._ballPos(state);
      const D = c.dir;
      c.netShot = { x0: D * (HL - 7.4), z: (c.camSide.z < 0 ? -1 : 1) * 4.6 + b.z * 0.25 };
      c.fx.stopTrail();
      c.fx.setIgnite(0.5);
      c.fx.shake(0.3);
      c.hud.speedLines?.(0);
      if (c.kind === 'super_shot') c.hud.title(false);
      pf?.setGrade({ saturation: 1.15, tint: [1.04, 1.0, 1.02] }, { rate: 2 });
      if (c.fk) {
        // the super free kick: the net always tears (the server flies the ball on through it)
        this.world.stadium?.triggerNetRipple?.(D > 0 ? 'right' : 'left', { x: D * (HL + PITCH.GOAL_DEPTH), y: clamp(b.y, 0.5, 2.0), z: b.z }, 3.6, { tear: true });
        this.audio?.playNetSwish?.(1);
        this.audio?.playBrickCrunch?.(0.7);
        c.fx.shake(reducedMotion() ? 0.2 : 0.6);
        pf?.pulse?.('flash', reducedMotion() ? 0.4 : 0.9);
      }
    } else {
      c.fx.stopTrail();
      c.fx.setIgnite(0);
      c.hud.speedLines?.(0);
      if (c.kind === 'hyper_shot') c.hud.outcome?.(c.saved ? t('Obronił!') : c.outcome === 'wide' ? t('Obok bramki!') : '');
      pf?.setGrade(null, { rate: 3 });
    }
  }

  _release(immediate) {
    const c = this.cur;
    if (!c) return;
    this._ended?.add(c.id);
    if (this._ended && this._ended.size > 24) this._ended = new Set([c.id]);
    // Kmiecik stays through the goal and the celebration; update() brings the man back after them
    if (c.morph) this._legendMorphs.push(c.morph);
    if (c.dragonOn) this._dragonOff(c, true);
    const w = this.world;
    const cc = w.cameraController;
    if (cc?.cinematic === c.fx.pose) cc.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 2.5 });
    c.hud.setChoices?.(null);
    this.qHud?.hideRing();
    this.qHud?.hideDirs();
    c.hud.cine(false);
    c.hud.title(false);
    c.hud.speedLines?.(0);
    c.hud.vignette?.(false);
    c.hud.outcome?.('');
    c.hud.theme?.(null);
    c.fx.showReticle?.(false);
    c.fx.stopTrail();
    c.fx.setIgnite(0);
    c.fx.setSwirl?.(0);
    c.fx.setGather?.(0);
    this.sfx?.setHeartbeat?.(false);
    this.sfx?.release?.();
    this._showHidden();
    if (c.rajdHidden) {
      for (const v of c.rajdHidden) if (v?.root) v.root.visible = true;
      c.rajdHidden = null;
    }
    if (c.rajdOn || c.seq?.rajd) {
      // the beaten defenders get up, their legs zip back into the sockets
      if (immediate) this.rajdFx?.clear();
      else this.rajdFx?.reattach();
      this.world.hideReferee = false;
    }
    if (c.mateVisual && c.mateVisual.poseOverride === c.matePoseFn) {
      c.mateVisual.poseOverride = null;
      c.mateVisual.bodyPivot?.rotation.set(0, 0, 0);
      if (c.mateVisual.bodyPivot) c.mateVisual.bodyPivot.position.y = 0;
    }
    this._clearFkWall(); // the wall stands up, the heads go back on
    for (const v of [c.shooterVisual, c.gkVisual]) {
      if (v && v.poseOverride === c.poseFn) v.poseOverride = null;
      if (v?.bodyPivot) {
        v.bodyPivot.rotation.set(0, 0, 0);
        v.bodyPivot.position.y = 0;
      }
    }
    this.cur = null;
    if (immediate) {
      c.fx.clear();
      this._lingerFx = null;
      this._linger = 0;
    } else {
      // debris / rings keep falling for a moment; the keeper's arms come back with the clear
      this._lingerFx = c.fx;
      this._linger = FX_LINGER;
    }
  }

  // ===========================================================================
  // SUPER STRZAŁ
  // ===========================================================================
  _superLaunch(evt) {
    const c = this.cur;
    const fx = c.fx;
    const b = this._ballPos(this._lastState);
    if (evt.ballPos) b.set(evt.ballPos.x, Math.max(0.22, evt.ballPos.y), evt.ballPos.z);
    const aimZ = evt.aim?.z ?? c.seq.aim?.z ?? 0;
    const dir3 = this._v.set(c.GX - b.x, 0, aimZ - b.z).normalize();
    c.x0 = b.x;
    c.strikeT = c.t;
    fx.setGather?.(0);
    fx.impact(b, dir3);
    fx.startTrail(b);
    fx.setIgnite(1.0);
    fx.shake(0.45);
    c.hud.flash(1);
    c.hud.title(true, c.legend ? LEGEND.name : evt.shooterName || c.seq.shooterName || '');
    const pf = this.world.postfx;
    pf?.pulse('flash', 1.3);
    pf?.setGrade({ saturation: 1.35, tint: [1.05, 1.0, 1.08] }, { rate: 3 });
    this.sfx?.setMuffle?.(0, 0.03);
    this.sfx?.whoosh?.(1.4, { from: 3200, to: 500, vol: 0.32, delay: 0.25 });
    if (evt.variant && evt.variant !== 'classic') c.variant = evt.variant;
    if (c.fk) {
      // SUPER RZUT WOLNY: full force (offline fkStrikeFx)
      const red = reducedMotion();
      const shooter = this._player(this._lastState, c.seq.shooterId);
      const d3 = new THREE.Vector3(c.GX - b.x, (c.seq.aim?.y ?? 1.5) - b.y, aimZ - b.z).normalize();
      fx.ring?.(b.clone(), d3, { from: 0.4, to: 8, dur: 0.8, color: GOLD, delay: 0.04 });
      if (shooter) fx.ring?.(new THREE.Vector3(shooter.pos.x, 0.06, shooter.pos.z), UP, { from: 0.8, to: 7, dur: 0.7, color: ORANGE, delay: 0.08 });
      fx.ring?.(b.clone(), d3, { from: 0.3, to: 6.5, dur: 0.7, color: WHITE, delay: 0.16 });
      fx.setIgnite(1.4);
      fx.shake(red ? 0.4 : 1.0);
      c.hud.flash(red ? 0.5 : 1);
      c.hud.speedLines?.(1);
      pf?.pulse('flash', red ? 0.8 : 2.0);
      this.sfx?.whoosh?.(1.6, { from: 140, to: 900, vol: 0.38, delay: 0.04 });
    }
    if (evt.finale) this._setFinale(c, evt.finale);
    const fin = c.variant === 'rajd' ? RAJD_FINALE[c.rajdFin || 'ok'] : null;
    // the atomic volley's timing (graded on the server)
    const ag = evt.atom?.grade || null;
    if (evt.risk && !evt.atom) c.atomOut = evt.risk; // the aim's outcome (superShotRisk.js)
    if (evt.atom) {
      c.atomOut = evt.atom.outcome || c.atomOut;
      c.atomGrade = ag;
      this.qHud?.hideRing();
      this.qHud?.grade(ag);
    }
    const ak = ag === 'perfect' ? 1.3 : ag === 'early' || ag === 'late' ? 0.7 : 1;
    if (c.variant === 'rajd') {
      this.qHud?.hideDirs();
      if (c.rajdFin === 'perfect') this.qHud?.banner(fin.word, 'gold');
      // the bomb from the edge of the box: the atomic rings, a wider white one, a bigger flash, the crowd
      this.rajdFx?.unocclude();
      const shooter = this._player(this._lastState, c.seq.shooterId);
      const sx = evt.pos?.x ?? shooter?.pos.x ?? b.x;
      const sz = evt.pos?.z ?? shooter?.pos.z ?? b.z;
      const d3 = new THREE.Vector3(c.GX - b.x, (c.seq.aim?.y ?? 1.5) - b.y, aimZ - b.z).normalize();
      const k = fin?.fx ?? 1;
      fx.ring?.(b.clone(), d3, { from: 0.5, to: 10 * k, dur: 0.9, color: GOLD, delay: 0.04 });
      fx.ring?.(new THREE.Vector3(sx, 0.06, sz), UP, { from: 1, to: 17 * k, dur: 1.2, color: ORANGE, delay: 0.08 });
      if (c.rajdFin !== 'weak') fx.ring?.(new THREE.Vector3(sx, 0.07, sz), UP, { from: 0.5, to: 24 * k, dur: 1.5, color: WHITE, delay: 0.16 });
      if (c.rajdFin === 'perfect') {
        fx.ring?.(b.clone(), d3, { from: 0.3, to: 14, dur: 1.2, color: WHITE, delay: 0.22 });
        fx.ring?.(new THREE.Vector3(sx, 0.08, sz), UP, { from: 0.5, to: 34, dur: 1.9, color: GOLD, delay: 0.3 });
      }
      fx.shake(1.1 * k);
      pf?.pulse('flash', 2.2 * k);
      c.hud.theme?.({ word: LEGEND.word, team: c.team === 'blue' ? 'blue' : 'red', sub: LEGEND.name });
      this.sfx?.whoosh?.(1.8, { from: 110, to: 900, vol: 0.42, delay: 0.05 });
      this.audio?.playShotImpact?.(1);
      this.audio?.playCheer?.();
    } else if (c.variant === 'juggle') {
      // ATOMOWE UDERZENIE: a shock wave in the air round the ball and a wide one on the grass under him
      const shooter = this._player(this._lastState, c.seq.shooterId);
      const sx = evt.pos?.x ?? shooter?.pos.x ?? b.x;
      const sz = evt.pos?.z ?? shooter?.pos.z ?? b.z;
      const d3 = new THREE.Vector3(c.GX - b.x, (c.seq.aim?.y ?? 1.5) - b.y, aimZ - b.z).normalize();
      fx.ring?.(b.clone(), d3, { from: 0.5, to: 9 * ak, dur: 0.9, color: GOLD, delay: 0.05 });
      fx.ring?.(new THREE.Vector3(sx, 0.06, sz), UP, { from: 1, to: 15 * ak, dur: 1.15, color: ORANGE, delay: 0.1 });
      if (ag === 'perfect') {
        fx.ring?.(b.clone(), d3, { from: 0.3, to: 13, dur: 1.1, color: WHITE, delay: 0.18 });
        fx.setIgnite(1.4);
        this.qHud?.banner(t('Nie do obrony!'), 'gold');
      }
      fx.shake(0.95 * ak);
      pf?.pulse('flash', 1.9 * ak);
      this.sfx?.whoosh?.(1.8, { from: 120, to: 900, vol: 0.4, delay: 0.05 });
    }
  }

  /** Sounds and sparks of a variant's own phase (the server moves everybody). */
  _variantStep(c, state) {
    const t = c.variant === 'juggle' ? atomClock(c.phaseT) : c.phaseT; // the atomic volley hangs at the top
    const a = this.audio;
    const fx = c.fx;
    const b = this._ballPos(state);
    if (c.variant === 'juggle') {
      if (c.vSounds === 0) {
        c.vSounds = 1;
        a?.playKick?.(0.22);
      } else if (c.vSounds === 1 && t >= VT.J_HOP1) {
        c.vSounds = 2;
        a?.playKick?.(0.42);
        this.sfx?.whoosh?.(0.9, { from: 400, to: 2600, vol: 0.16 });
      } else if (c.vSounds === 2 && t >= VT.J_TAKEOFF - 0.05) {
        c.vSounds = 3;
        const s = this._player(state, c.seq.shooterId);
        this.sfx?.whoosh?.(0.7, { from: 260, to: 1800, vol: 0.22 });
        if (s) fx.ring?.(new THREE.Vector3(s.pos.x, 0.06, s.pos.z), UP, { from: 0.3, to: 3.2, dur: 0.5, color: GOLD });
        fx.shake(0.12);
      }
      fx.setGather?.(smooth(VT.J_TAKEOFF - 0.2, VT.J_STRIKE, t), b);
      return;
    }
    const t2 = VT.O_PASS_AT + VT.O_PASS_SEC;
    if (c.vSounds === 0 && t >= VT.O_PASS_AT) {
      c.vSounds = 1;
      a?.playPass?.('pass', 0.36);
    } else if (c.vSounds === 1 && t >= t2) {
      c.vSounds = 2;
      a?.playPass?.('lob', 0.42);
      this.sfx?.whoosh?.(1.0, { from: 500, to: 2200, vol: 0.14 });
    }
    const strikeAt = t2 + VT.O_CHIP_SEC;
    fx.setGather?.(smooth(strikeAt - 0.45, strikeAt, t), b);
  }

  /** Camera for a variant's own phase and its freeze-frame (offline superShotVariants.cameraVariant). */
  _variantCamera(c, state, freeze) {
    const fx = c.fx;
    const pf = this.world.postfx;
    const seq = c.seq;
    const s = this._player(state, seq.shooterId);
    const sx = s?.pos.x ?? c.shooterRef.x;
    const sz = s?.pos.z ?? c.shooterRef.z;
    const ay = Math.max(0, s?.pos.y ?? 0);
    const aimZ = seq.aim?.z ?? 0;
    const L = c.camSide;
    const D = c.dir;
    const f = goalDirXZ(c.GX, aimZ, sx, sz);
    const b = this._ballPos(state);
    const t = c.variant === 'juggle' ? atomClock(c.phaseT) : c.phaseT;
    const pos = this._camPos;
    const look = this._camLook;
    const roll = 0.08 * (L.z * D < 0 ? 1 : -1);
    if (c.variant === 'juggle') {
      if (freeze) {
        // punch-in on the strike, up in the air, looking slightly up at him
        pos.set(sx + L.x * 5.4 + f.x * 1.3, ay + 0.6, sz + L.z * 5.4 + f.z * 1.3);
        look.set(sx + f.x * 0.7, ay + 1.15, sz + f.z * 0.7);
        fx.setCamera(pos, look, 32, roll);
        pf?.setFocus(c.shooterVisual?.root || look, 0.85);
        return;
      }
      // side-on, wide enough for the keepy-ups, then rising with the leap and the ball
      const rise = smooth(VT.J_HOP1, VT.J_STRIKE, t);
      const midY = clamp((b.y + ay + 1.0) * 0.5, 1.1, 4.6);
      const dist = lerp(6.6, 9.4, smooth(0.5, VT.J_TAKEOFF, t)) - 1.6 * smooth(VT.J_TAKEOFF + 0.2, VT.J_STRIKE, t);
      pos.set(sx + L.x * dist + f.x * 1.1, lerp(1.35, 2.2 + ay * 0.55, rise), sz + L.z * dist + f.z * 1.1);
      look.set(sx + f.x * 0.6, midY, sz + f.z * 0.6);
      this._blendFrom(c, pos, look, lerp(42, 48, rise));
      pf?.setFocus(c.shooterVisual?.root || look, 0.7);
      return;
    }
    if (freeze) {
      // the volley's freeze-frame: further out and lower than the classic one, the ball is up at his hip
      pos.set(sx + L.x * 7 + f.x * 1.8, 1.05, sz + L.z * 7 + f.z * 1.8);
      look.set(sx + f.x * 0.9, 1.05, sz + f.z * 0.9);
      fx.setCamera(pos, look, 34, roll * 0.9);
      pf?.setFocus(c.shooterVisual?.root || look, 0.85);
      return;
    }
    const g = c.vgeo;
    const t3 = VT.O_PASS_AT + VT.O_PASS_SEC + VT.O_CHIP_SEC;
    const p0 = g?.p0 || c.shooterRef;
    const M = g?.M || p0;
    const Vp = g?.Vp || p0;
    const f0 = g?.f || f;
    // high and wide behind the play: both men and the ball's trip out and back...
    const mx = (p0.x + M.x + Vp.x) / 3;
    const mz = (p0.z + M.z + Vp.z) / 3;
    const wx = mx - f0.x * 9 + L.x * 5.5;
    const wz = mz - f0.z * 9 + L.z * 5.5;
    // ...then down into the side-on profile of the volley
    const k = easeInOut(smooth(t3 - 0.6, t3 - 0.05, t));
    const vx = sx + L.x * 6.2 + f.x * 1.2;
    const vz = sz + L.z * 6.2 + f.z * 1.2;
    pos.set(lerp(wx, vx, k), lerp(5.4, 1.45, k), lerp(wz, vz, k));
    look.set(lerp(mx + f0.x * 3, sx + f.x * 0.75, k), lerp(0.9, 1.2, k), lerp(mz + f0.z * 3, sz + f.z * 0.75, k));
    this._blendFrom(c, pos, look, lerp(50, 40, k));
    pf?.setFocus(k > 0.5 ? c.shooterVisual?.root || look : this.world.ballVisual?.ballPivot || b, 0.6);
  }

  /** Swing from wherever the aim camera was into the variant's framing over the first 0.45 s. */
  _blendFrom(c, pos, look, fov) {
    const k = easeInOut(c.phaseT / 0.45);
    if (k < 1 && c.camFrom) {
      pos.lerpVectors(c.camFrom.pos, pos, k);
      look.lerpVectors(c.camFrom.look, look, k);
    }
    c.fx.setCamera(pos, look, fov, 0);
  }

  _superCamera(c, state, dt) {
    const fx = c.fx;
    const pf = this.world.postfx;
    const seq = c.seq;
    const shooter = this._player(state, seq.shooterId);
    const sx = shooter?.pos.x ?? c.shooterRef.x;
    const sz = shooter?.pos.z ?? c.shooterRef.z;
    const aim = seq.aim || { y: 1.5, z: 0 };
    const D = c.dir;
    const GX = c.GX;
    const pos = this._camPos;
    const look = this._camLook;
    const L = c.camSide;

    if (c.ended) {
      if (c.goal && c.netShot) {
        const n = c.netShot;
        const k = easeOut(c.holdT / HOLD_GOAL);
        pos.set(n.x0 + k * 1.3 * D, 1.75 - k * 0.2, n.z);
        look.set(GX + 0.9 * D, 1.15, aim.z * 0.6);
        fx.setCamera(pos, look, 46 - k * 4, 0);
        this._focus.set(GX + 0.6 * D, 1.2, aim.z * 0.6);
        pf?.setFocus(this._focus, 0.4);
      } else {
        this._reverseShot(c, aim.z, dt);
      }
      this._breakArmsIfPast(c, state);
      return;
    }

    if (c.phase === 'aim') {
      const ox = GX - sx;
      const oz = aim.z * 0.35 - sz;
      const ol = Math.hypot(ox, oz) || 1;
      const dx = ox / ol;
      const dz = oz / ol;
      const rx = -dz;
      const rz = dx;
      const dGoal = Math.hypot(GX - sx, sz);
      pos.set(sx - dx * 4.6 + rx * 1.75, 3.35, sz - dz * 4.6 + rz * 1.75);
      look.set(GX, 1.15 + (aim.y - 1.45) * 0.2, aim.z * 0.35);
      const fov = clamp((2 * Math.atan(4.8 / (dGoal + 4.6)) * 180) / Math.PI, 24, 46);
      const k = easeInOut(c.phaseT / AIM_SWING);
      if (k < 1) {
        const st = c.camStart;
        pos.lerpVectors(st.pos, pos, k);
        look.lerpVectors(st.look, look, k);
        fx.setCamera(pos, look, lerp(st.fov, fov, k), 0);
      } else {
        fx.setCamera(pos, look, fov, 0);
      }
      if (c.mine) {
        const hot = Math.max(...RETICLE_CORNERS.map((q) => clamp(1 - Math.hypot(q.y - aim.y, q.z - aim.z) / 1.3, 0, 1)));
        fx.setReticle(aim.y, aim.z, hot, this._aimPath(state, c, aim));
      }
      this._focus.set(GX, aim.y, aim.z);
      pf?.setFocus(this._focus, 0.4);
      return;
    }

    if (c.phase === 'fkrun' && c.fk) {
      this._fkRunCamera(c, state, dt);
      return;
    }

    if (c.phase === 'legend') {
      this._legendStep(c, state);
      if (c.dragonOn) {
        const dc = legendDragonFor(this.world).camera(c.phaseT, { pos, look });
        fx.setCamera(pos, look, dc.fov, dc.roll);
        pf?.setFocus(look, 0.6);
        return;
      }
      const f = this._fwd(c, sx, sz, aim.z);
      const cam = legendIntroCamera(Math.max(0, c.phaseT - (c.dragonSec || 0)), { x: sx, z: sz }, f, L, { pos, look }, c.legendFrom);
      fx.setCamera(pos, look, cam.fov, cam.roll);
      pf?.setFocus(c.shooterVisual?.root || look, 0.6);
      return;
    }

    if (c.phase === 'rajd') {
      this._rajdStep(c, state);
      return;
    }

    if (isVariantPhase(c.phase)) {
      this._variantStep(c, state);
      this._variantCamera(c, state, false);
      return;
    }

    if (c.phase === 'strike') {
      // side-on profile of the wind-up, slow push-in
      const f = this._fwd(c, sx, sz, aim.z);
      const k = easeInOut(c.phaseT / SS_STRIKE_SEC);
      const dist = lerp(6.8, 5.7, k);
      pos.set(sx + L.x * dist + f.x * 1.2, lerp(1.5, 1.2, k), sz + L.z * dist + f.z * 1.2);
      look.set(sx + f.x * 0.75, 1.15, sz + f.z * 0.75);
      fx.setCamera(pos, look, 40, 0);
      fx.setGather?.(smooth(0, 0.3, c.phaseT), this._ballPos(state));
      pf?.setFocus(c.shooterVisual?.root || look, 0.85);
      return;
    }

    // flight / save_qte
    if (c.x0 == null) c.x0 = this._ballPos(state).x;
    const freeze = c.phase === 'flight' && c.strikeT >= 0 && c.t - c.strikeT < this._freezeSec(c);
    if (freeze && c.legend) {
      this._legendFreeze(c, state, sx, sz);
      return;
    }
    if (freeze && c.variant) {
      this._variantCamera(c, state, true);
      return;
    }
    if (freeze) {
      // freeze-frame: hard punch-in on the strike, slight roll
      const f = this._fwd(c, sx, sz, aim.z);
      pos.set(sx + L.x * 5.7 + f.x * 1.2, 1.2, sz + L.z * 5.7 + f.z * 1.2);
      look.set(sx + f.x * 0.75, 1.15, sz + f.z * 0.75);
      fx.setCamera(pos, look, 30, 0.07 * (L.z * D < 0 ? 1 : -1));
      return;
    }
    if (c.strikeT >= 0 && !c.titleOff && c.t - c.strikeT > this._freezeSec(c) + 0.55) {
      c.titleOff = true;
      c.hud.title(false);
    }
    if (c.fk && c.fk.wallT != null && !c.fk.wallDone && c.fk.camPos && !c.cut) {
      this._fkWallCamera(c);
      return;
    }
    const b = this._ballPos(state);
    const gk = this._player(state, seq.gkId);
    const gkX = gk ? gk.pos.x : D * (HL - 1);
    const p = clamp(((b.x - c.x0) * D) / Math.max(0.5, (gkX - c.x0) * D), 0, 1.2);
    // (the super free kick holds the chase camera until it has been through the wall)
    const wantCut = c.fk ? c.fk.wallDone || p >= 0.92 || c.phase === 'save_qte' : p >= CUT_TO_REVERSE || c.phase === 'save_qte';
    if (!c.cut && wantCut) {
      c.cut = true;
      pf?.pulse('cut', 0.6);
      this._releaseShooterPose(c);
      fx.setIgnite(0.8);
    }
    if (!c.cut) {
      const bv = state?.ball?.vel || { x: D, z: 0 };
      const h = Math.hypot(bv.x, bv.z) || 1;
      const vx = h > 0.5 ? bv.x / h : D;
      const vz = h > 0.5 ? bv.z / h : 0;
      pos.set(b.x - vx * 4.8 + L.x * 1.9, b.y + 1.95, b.z - vz * 4.8 + L.z * 1.9);
      look.set(b.x + vx * 9, b.y * 0.6 + 0.1, b.z + vz * 9);
      fx.setCamera(pos, look, 54, 0);
      pf?.setFocus(this.world.ballVisual?.ballPivot || b, 0.45);
      c.hud.speedLines(0.85);
    } else {
      this._reverseShot(c, aim.z, dt, gkX, gk?.pos.z ?? 0);
      c.hud.speedLines(c.phase === 'save_qte' ? 0 : 0.5);
    }
    this._breakArmsIfPast(c, state);
  }

  /** Reverse shot from inside the goal, low, beside the far post of the shot. */
  _reverseShot(c, tz, dt, gkX = null, gkZ = 0) {
    const D = c.dir;
    const fx = c.fx;
    const pos = this._camPos;
    const look = this._camLook;
    if (gkX == null) gkX = c.lastGkX ?? D * (HL - 1);
    c.lastGkX = gkX;
    c.revT = (c.revT || 0) + dt;
    const push = smooth(0, 1.4, c.revT);
    // Behind the keeper's shoulder, on the side away from the shot: the keeper fills one side of the
    // frame and the ball flies in across it (the PvP keeper stands wherever the play left him, so the
    // offline fixed spot could put the lens inside him)
    if (c.revSide == null) {
      c.revSide = tz >= gkZ ? -1 : 1;
      // no room between the keeper and that post: the other side
      if (Math.abs(clamp(gkZ + c.revSide * 2.5, -HW + 0.35, HW - 0.35) - gkZ) < 1.6) c.revSide = -c.revSide;
    }
    const camX = D * Math.min(HL + 1.4, D * gkX + 2.8);
    const camZ = clamp(gkZ + c.revSide * 2.5, -HW + 0.35, HW - 0.35);
    pos.set(camX - push * 0.2 * D, 1.3, camZ);
    look.set(gkX - 7 * D, 1.15, lerp(gkZ, tz, 0.65));
    fx.setCamera(pos, look, 54 - push * 4, 0);
    this.world.postfx?.setFocus(c.gkVisual?.root || look, 0.5);
  }

  /** The ball beat the keeper: his arms break into bricks (offline look), unless he saved it. */
  _breakArmsIfPast(c, state) {
    if (c.armsBroken || c.saved || !c.gkVisual || c.x0 == null) return;
    if (c.atomOut && c.atomOut !== 'goal') return; // a decided save / miss: it never beats him
    const b = state?.ball?.pos;
    const gk = this._player(state, c.seq.gkId);
    if (!b || !gk) return;
    if ((b.x - gk.pos.x) * c.dir < -0.2) return;
    if (Math.abs(b.z - gk.pos.z) > 3.2 || b.y > 3.2) return;
    c.armsBroken = true;
    const v = state.ball.vel || { x: c.dir * 30, y: 0, z: 0 };
    // the head too on some shots: decided by the shot's id, the same on both clients
    c.fx.breakArms(c.gkVisual, this._v.set(v.x || c.dir * 30, v.y || 0, v.z || 0), { head: headPopFor(c.id) });
    c.fx.shake(0.35);
    this.sfx?.crunch?.();
  }

  _aimPath(state, c, aim) {
    const b = this._ballPos(state);
    const n = this._path.length;
    const ex = c.GX;
    const dist = Math.hypot(ex - b.x, aim.z - b.z);
    const arc = Math.min(1.2, dist * 0.02);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      this._path[i].set(lerp(b.x, ex, u), lerp(Math.max(0.3, b.y), aim.y, u) + Math.sin(u * Math.PI) * arc, lerp(b.z, aim.z, u));
    }
    return this._path;
  }

  // ===========================================================================
  // HIPER STRZAŁ
  // ===========================================================================
  _hyperStrike(evt) {
    const c = this.cur;
    const fx = c.fx;
    const st = this._lastState;
    const b = this._ballPos(st);
    const aimZ = evt.aim?.z ?? 0;
    const dir3 = this._v.set(c.GX - b.x, 0, aimZ - b.z).normalize();
    c.strikeT = c.t;
    c.outcome = evt.outcome || null;
    c.aimZ = aimZ;
    c.style = evt.style || c.style;
    c.x0 = b.x;
    fx.setSwirl?.(0);
    fx.strike(b.clone(), dir3.clone(), this.world.cameraController?.camera?.position || null);
    fx.startTrail(b);
    fx.setIgnite(1.1);
    fx.shake(0.4);
    c.hud.flash(1);
    c.hud.title(true, serverText(evt.styleLabel || c.seq.styleLabel) || t('Hiper strzał!'), evt.shooterName || c.seq.shooterName || '');
    const pf = this.world.postfx;
    pf?.pulse('flash', 1.2);
    pf?.setGrade({ saturation: 1.3, tint: [1.06, 1.0, 1.04] }, { rate: 3 });
    this.sfx?.setMuffle?.(0, 0.03);
    this.sfx?.whoosh?.(1.1, { from: 2800, to: 420, vol: 0.28, delay: 0.12 });
    // camera: pan after the ball, then cut beside the goal
    const s = aimZ >= 0 ? 1 : -1;
    const D = c.dir;
    const wide = c.outcome === 'wide';
    c.goalCam = {
      x: c.GX - D * (wide ? 4.4 : 5.6),
      z: s * (HW + (wide ? 6.4 : 4.4)),
      y: wide ? 2.0 : 1.45,
      lookX: c.GX + D * 0.3,
      lookZ: aimZ * 0.35,
    };
    if (c.shooterVisual) this._installHyperPose(c);
  }

  _hyperCamera(c, state, dt) {
    const fx = c.fx;
    const pf = this.world.postfx;
    const seq = c.seq;
    const shooter = this._player(state, seq.shooterId);
    const b = this._ballPos(state);
    const pos = this._camPos;
    const look = this._camLook;
    const D = c.dir;
    const sx = shooter?.pos.x ?? b.x;
    const sz = shooter?.pos.z ?? b.z;

    if (c.phase === 'qte' && !c.ended) {
      // slow push-in from the match camera to a low side-on view of the striker under the ball
      const ctr = this._focus.set((sx + b.x) / 2, clamp(b.y * 0.6 + 0.6, 1.0, 2.4), (sz + b.z) / 2);
      const L = c.camSide;
      const u = clamp(c.phaseT / HS_QTE_SEC, 0, 1);
      const k = easeInOut(clamp(c.phaseT / 0.9, 0, 1));
      const ang = Math.sin(u * Math.PI * 0.5) * 0.55;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // rotate the side vector a little toward the goal while the ring closes
      const ox = L.x * ca - L.z * sa * -D;
      const oz = L.z * ca + L.x * sa * -D;
      const R = lerp(9.5, 7.2, u);
      pos.set(ctr.x + ox * R - D * 1.2, 1.6 + u * 0.4, ctr.z + oz * R);
      look.set(ctr.x + D * 0.8, ctr.y, ctr.z);
      const st = c.camStart;
      if (k < 1) {
        pos.lerpVectors(st.pos, pos, k);
        look.lerpVectors(st.look, look, k);
      }
      fx.setCamera(pos, look, lerp(st.fov, 42, k), 0);
      fx.setSwirl?.(smooth(0, 0.4, c.phaseT), ctr);
      pf?.setFocus(c.shooterVisual?.root || look, 0.8);
      return;
    }

    const since = c.strikeT >= 0 ? c.t - c.strikeT : 0;
    if (since < 0.42 && !c.ended) {
      // launch: hold side-on, pan after the ball as it leaves
      const L = c.camSide;
      const k = easeOut(since / 0.42);
      pos.set(sx + L.x * 7.2 - D * 1.2, 2.0 + k * 0.4, sz + L.z * 7.2);
      look.set(sx + D * 0.8, 1.4, sz);
      look.lerp(b, k * 0.75);
      fx.setCamera(pos, look, lerp(38, 46, k), 0);
      pf?.setFocus(c.shooterVisual?.root || look, 0.4);
      return;
    }
    if (!c.goalCam) {
      // no strike seen (late join): frame the goal mouth from the pitch
      const s = (seq.aim?.z ?? 0) >= 0 ? 1 : -1;
      c.goalCam = { x: c.GX - D * 5.6, z: s * (HW + 4.4), y: 1.45, lookX: c.GX + D * 0.3, lookZ: 0 };
    }
    if (!c.cut) {
      c.cut = true;
      c.camT = 0;
      pf?.pulse('cut', 0.7);
      fx.setIgnite(0.9);
    }
    if (!c.titleOff && since > 1.4) {
      c.titleOff = true;
      if (!c.ended) c.hud.title(false);
    }
    const gc = c.goalCam;
    c.camT += dt;
    const k = easeOut(clamp(c.camT / 3, 0, 1));
    pos.set(gc.x + D * k * 1.1, gc.y + k * 0.15, gc.z * (1 - k * 0.1));
    look.set(gc.lookX, 1.35, gc.lookZ);
    const chase = !c.ended || c.goal || c.saved;
    const far = chase ? (c.camFar = clamp((D * (c.GX - b.x) - 2) / 10, 0, 1)) : c.camFar || 0;
    if (chase || !c.camBall) c.camBall = (c.camBall || new THREE.Vector3()).set(b.x, b.y, b.z);
    look.lerp(c.camBall, far * 0.55);
    fx.setCamera(pos, look, 46 - k * 5, 0);
    this._focus.set(c.GX, 1.3, gc.lookZ);
    pf?.setFocus(this._focus, 0.35);
  }

  _installHyperPose(c) {
    const v = c.shooterVisual;
    const target = HYPER_POSES[c.style] || HYPER_POSES.volley;
    c.poseFn = (vv) => this._poseHyper(c, vv, target);
    v.poseOverride = c.poseFn;
  }

  /** Acrobatic strike: snap into the style's contact pose, hold, ease back over ~1 s real. */
  _poseHyper(c, v, P) {
    const since = Math.max(0, c.t - c.strikeT);
    if (since > 1.25) {
      this._releaseShooterPose(c);
      return;
    }
    const kin = smooth(0, 0.1, since);
    const kout = 1 - smooth(0.55, 1.2, since);
    const k = kin * kout;
    const sign = v.limbSwingSign || 1;
    const set = (node, x, z) => {
      if (!node) return;
      node.rotation.x = x * sign;
      if (z != null) node.rotation.z = z * sign;
    };
    const n = v.nodes || {};
    set(n.legR, P.legR * k);
    set(n.legL, P.legL * k);
    set(n.armL, P.armL * k, P.spreadL * k);
    set(n.armR, P.armR * k, P.spreadR * k);
    v.curLegR = P.legR * k;
    v.curLegL = P.legL * k;
    v.curArmL = P.armL * k;
    v.curArmR = P.armR * k;
    v.curBodyPitch = P.pitch * k;
    v.curBodyRoll = P.roll * k;
    v.curBodyY = P.lift * k;
    v.bodyPivot.rotation.x = P.pitch * k;
    v.bodyPivot.rotation.z = P.roll * k;
    v.bodyPivot.position.y = P.lift * k;
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
  }

  // ===========================================================================
  // Super shot shooter pose (wind-up -> strike -> follow-through), offline rig values
  // ===========================================================================
  _installSuperPose(c) {
    const v = c.shooterVisual;
    if (!v || c.poseFn) return;
    c.poseFn = (vv) => this._poseSuper(c, vv);
    v.poseOverride = c.poseFn;
  }

  _poseSuper(c, v) {
    let legR = 0;
    let legL = 0;
    let armL = -0.14;
    let armR = -0.14;
    let spreadL = 0.1;
    let spreadR = -0.1;
    let twist = 0;
    let pitch = 0;
    let roll = 0;
    let lift = 0;
    const ph = c.phase;
    if (c.variant || c.fk) this._pinToState(c, v, c.seq.shooterId);
    if (ph === 'fkrun' && c.fk) {
      // SUPER RZUT WOLNY: the sprint, the kicking leg drawn back at the end (the swing lands on the strike)
      this._applyLimbs(v, fkRunLimbs(clamp(c.phaseT / FK.RUN_SEC, 0, 1), c.fk.stride));
      return;
    }
    if (ph === 'legend') {
      this._applyLimbs(v, legendIntroLimbs(Math.max(0, c.phaseT - (c.dragonSec || 0)), c.t));
      return;
    }
    if (ph === 'rajd' && c.rajdPlan && c.strikeT < 0) {
      // the run: the full Klocuch pose; the facing exact (the ruletka turns him right round)
      applyRajdPose(v, legendRunLimbs(c.rajdPlan, c.rajdT || 0, c.t));
      const sh = legendRunFrame(c.rajdPlan, c.rajdT || 0).shooter;
      const yaw = Math.atan2(sh.face.x, sh.face.z);
      v.curYaw = yaw;
      if (v.yawGroup) v.yawGroup.rotation.y = yaw;
      v.root.position.y = sh.airY || 0; // the hop over the slide
      if (v.controlRingGroup) v.controlRingGroup.visible = false;
      if (v.nametagSprite) v.nametagSprite.visible = false;
      return;
    }
    if (isVariantPhase(ph) && c.strikeT < 0) {
      // the atomic volley: cocked at the top until the server's strike (the swing is the freeze-frame)
      const vt = c.variant === 'juggle' ? Math.min(atomClock(c.phaseT), VT.J_STRIKE - 0.09) : c.phaseT;
      this._applyLimbs(v, variantShooterLimbs(c.variant, vt, c.t));
      return;
    }
    if (ph === 'aim') {
      const k = smooth(0, 0.7, c.phaseT);
      legR = 0.35 * k;
      armL = -0.45 * k;
      armR = 0.2 * k;
      spreadL = 0.1 + 0.35 * k;
      spreadR = -0.1 - 0.25 * k;
      twist = 0.12 * k;
      pitch = -0.05 * k;
    } else if (ph === 'strike' && c.strikeT < 0) {
      // wind-up across the strike phase, the swing lands on the launch event
      const k = easeInOut(c.phaseT / (SS_STRIKE_SEC * 0.85));
      const tremble = Math.sin(c.t * 70) * 0.025 * k;
      legR = lerp(0.35, 1.5, k);
      legL = -0.18 * k;
      armL = lerp(-0.45, -1.6, k);
      armR = lerp(0.2, 0.95, k);
      spreadL = lerp(0.45, 0.85, k);
      spreadR = lerp(-0.35, -0.75, k);
      twist = lerp(0.12, 0.6, k) + tremble;
      pitch = lerp(-0.05, -0.22, k);
      roll = -0.08 * k + tremble;
      lift = 0.12 * k;
    } else {
      const since = c.strikeT >= 0 ? c.t - c.strikeT : 0;
      const s = c.variant ? 1 : smooth(0, 0.07, since); // the swing itself (a variant is already through it)
      const fz = this._freezeSec(c);
      const r = smooth(fz + 0.05, fz + 1.2, since); // relax after the freeze
      legR = lerp(lerp(1.5, -1.7, s), -0.3, r);
      legL = lerp(lerp(-0.18, 0.25, s), 0, r);
      armL = lerp(lerp(-1.6, 0.7, s), -0.2, r);
      armR = lerp(lerp(0.95, -1.5, s), -0.2, r);
      spreadL = lerp(0.85, 0.2, r);
      spreadR = lerp(-0.75, -0.2, r);
      twist = lerp(lerp(0.6, -0.45, s), 0, r);
      pitch = lerp(lerp(-0.22, 0.32, s), 0.05, r);
      roll = lerp(lerp(-0.08, 0.06, s), 0, r);
      lift = lerp(lerp(0.12, 0.25, s), 0, r);
    }
    const sign = v.limbSwingSign || 1;
    v.curLegL = legL;
    v.curLegR = legR;
    v.curArmL = armL;
    v.curArmR = armR;
    v.curArmSpreadL = spreadL;
    v.curArmSpreadR = spreadR;
    v.curBodyPitch = pitch;
    v.curBodyRoll = roll;
    v.curBodyY = lift;
    const n = v.nodes || {};
    if (n.legL) n.legL.rotation.x = legL * sign;
    if (n.legR) n.legR.rotation.x = legR * sign;
    if (n.armL) {
      n.armL.rotation.x = armL * sign;
      n.armL.rotation.z = spreadL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = armR * sign;
      n.armR.rotation.z = spreadR * sign;
    }
    v.bodyPivot.rotation.x = pitch;
    v.bodyPivot.rotation.z = roll;
    v.bodyPivot.rotation.y = twist;
    v.bodyPivot.position.y = lift;
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }

  /** The team-mate in the one-two: waits, chips it back first time, watches. */
  _poseMate(c, v) {
    const t = isVariantPhase(c.phase) ? c.phaseT : 9;
    this._applyLimbs(v, variantMateLimbs(t));
    this._pinToState(c, v, c.mateId);
  }

  /** Root and facing straight from the (interpolated) server state: the renderer's smoothing runs slowed. */
  _pinToState(c, v, id) {
    const p = this._player(this._lastState, id);
    if (!p || !v?.root) return;
    v.root.position.set(p.pos.x, Math.max(0, p.pos.y || 0), p.pos.z);
    if (Number.isFinite(p.yaw) && v.yawGroup) {
      const rt = clamp(this._frameDt || 1 / 60, 0, 0.1);
      v.curYaw += wrapAngle(p.yaw - v.curYaw) * (1 - Math.exp(-14 * rt));
      v.yawGroup.rotation.y = v.curYaw;
    }
  }

  _applyLimbs(v, o) {
    const sign = v.limbSwingSign || 1;
    v.curLegL = o.legL;
    v.curLegR = o.legR;
    v.curArmL = o.armL;
    v.curArmR = o.armR;
    v.curArmSpreadL = o.spreadL;
    v.curArmSpreadR = o.spreadR;
    v.curBodyPitch = o.pitch;
    v.curBodyRoll = o.roll;
    v.curBodyY = o.lift;
    const n = v.nodes || {};
    if (n.legL) n.legL.rotation.x = o.legL * sign;
    if (n.legR) n.legR.rotation.x = o.legR * sign;
    if (n.armL) {
      n.armL.rotation.x = o.armL * sign;
      n.armL.rotation.z = o.spreadL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = o.armR * sign;
      n.armR.rotation.z = o.spreadR * sign;
    }
    v.bodyPivot.rotation.x = o.pitch;
    v.bodyPivot.rotation.z = o.roll;
    v.bodyPivot.rotation.y = o.twist;
    v.bodyPivot.position.y = o.lift;
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }

  _releaseShooterPose(c) {
    const v = c.shooterVisual;
    if (v && v.poseOverride === c.poseFn) {
      v.poseOverride = null;
      v.bodyPivot.rotation.set(0, 0, 0);
      v.bodyPivot.position.y = 0;
    }
    c.poseFn = null;
    c.poseDone = true;
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================
  _bindVisuals(c) {
    const map = this.world.playerById;
    if (!map) return;
    if (!c.shooterVisual && c.seq.shooterId != null) c.shooterVisual = map.get(c.seq.shooterId) || null;
    if (!c.gkVisual && c.seq.gkId != null) c.gkVisual = map.get(c.seq.gkId) || null;
    if (c.kind === 'super_shot' && c.shooterVisual && !c.poseFn && !c.poseDone && !c.ended) this._installSuperPose(c);
    if (c.variant === 'one2' && c.mateId != null && !c.mateVisual && !c.ended) {
      const mv = map.get(c.mateId) || null;
      if (mv) {
        c.mateVisual = mv;
        mv.root.visible = true;
        c.matePoseFn = (vv) => this._poseMate(c, vv);
        mv.poseOverride = c.matePoseFn;
      }
    }
  }

  _revertLegends() {
    for (const m of this._legendMorphs) m.revert();
    this._legendMorphs = [];
  }

  /** Real s of the freeze-frame after the strike (the LEGENDA's is long: three cameras). */
  _freezeSec(c) {
    return c?.legend ? LT.FREEZE_SEC * (c.freezeMult || 1) : SS_FREEZE_SEC;
  }

  /** The rajd's finale tier ('perfect' | 'ok' | 'weak'): the legend's freeze length (server: the same). */
  _setFinale(c, tier) {
    if (!RAJD_FINALE[tier]) return;
    c.rajdFin = tier;
    c.freezeMult = RAJD_FINALE[tier].freeze;
  }

  /** The server's verdicts on the rajd's arrows: into the plan (the stumbles), the pips and the pop. */
  _rajdResults(c, res) {
    const plan = c.rajdPlan;
    if (!plan || !Array.isArray(res)) return;
    setLegendRunResults(plan, res);
    if (!c.rajdShown) c.rajdShown = [];
    for (let i = 0; i < res.length; i++) {
      if (res[i] == null || c.rajdShown[i] != null) continue;
      c.rajdShown[i] = res[i];
      if (c.rajdOn) this.qHud?.result(i, res[i] === 1);
      if (res[i] !== 1) this.audio?.playOoh?.();
      else this.sfx?.whoosh?.(0.3, { from: 900, to: 4200, vol: 0.14 });
    }
  }

  /** The atomic volley's ring over the ball while the juggle waits for the press (the shooter's: tappable). */
  _atomRingStep(c, state) {
    const q = this.qHud;
    if (!q) return;
    const on = c.phase === 'juggle' && c.variant === 'juggle' && c.strikeT < 0 && !c.ended;
    const r = on ? atomRing(c.phaseT) : null;
    if (!r?.on) {
      if (c.ringOn) {
        c.ringOn = false;
        q.hideRing();
      }
      return;
    }
    const input = this.getInput?.() || null;
    const ps = Boolean(this.getPadInfo?.()?.isPlayStation);
    if (!c.ringOn) {
      c.ringOn = true;
      q.setInput(input);
      q.showRing(input?.lastInputSource || 'keyboard', ps, { watch: !c.mine });

    }
    const cam = this.world.cameraController?.camera;
    if (!cam) return;
    const b = this._ballPos(state);
    const p = this._v.set(b.x, b.y, b.z).project(cam);
    const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
    const W = rect?.width || window.innerWidth;
    const H = rect?.height || window.innerHeight;
    const x = (rect?.left || 0) + ((p.x + 1) / 2) * W;
    const y = (rect?.top || 0) + ((1 - p.y) / 2) * H;
    q.setDevice(input?.lastInputSource || 'keyboard', ps);
    q.updateRing(clamp(x, 70, W - 70), clamp(y, 120, H - 110), r.k, r.hot);
  }

  /** The atomic volley stayed out (the post / the bar / the keeper): the banner and a beat on it. */
  _atomMissFx(c, text) {
    c.fx.stopTrail();
    c.fx.setIgnite(0.25);
    c.fx.shake(0.4);
    c.hud.flash?.(0.5);
    c.hud.speedLines?.(0);
    c.hud.title(false);
    this.qHud?.banner(text, 'red');
    this.audio?.playOoh?.();
  }

  /** LEGENDA intro: the back print rewrites itself, the flash (hair + face), the title (the server holds him). */
  _legendStep(c, state) {
    const t = c.phaseT - (c.dragonSec || 0); // (the dragon on the roof first)
    if (t < 0) return;
    if (!c.dragonDone) {
      // the cut back to him: the intro as before
      c.dragonDone = true;
      if (c.dragonOn) {
        this._dragonOff(c);
        this.world.postfx?.pulse?.('cut', 0.6);
      }
      this.sfx?.chargeUp?.(LT.SWAP_AT);
    }
    const fx = c.fx;
    const s = this._player(state, c.seq.shooterId);
    if (!c.morph && c.shooterVisual) c.morph = startLegendMorph(c.shooterVisual, this.world.playerFactory);
    const chest = this._v.set(s?.pos.x ?? c.shooterRef.x, 1.45, s?.pos.z ?? c.shooterRef.z);
    fx.setGather?.(t < LT.SWAP_AT ? smooth(0.1, LT.SWAP_AT - 0.2, t) : 0, chest);
    if (c.legendStage === 0 && t >= LT.WIPE_AT) {
      c.legendStage = 1;
      this.sfx?.whoosh?.(LT.WIPE_SEC + 0.2, { from: 500, to: 4200, vol: 0.2, q: 2.2 });
    }
    if (c.legendStage === 1) {
      c.morph?.wipe((t - LT.WIPE_AT) / LT.WIPE_SEC);
      if (t >= LT.SWAP_AT) {
        c.legendStage = 2;
        c.morph?.swap();
        c.hud.flash(1);
        this.world.postfx?.pulse?.('flash', 1.6);
        fx.ring?.(chest.clone(), UP, { from: 0.4, to: 6, dur: 0.8, color: GOLD });
        fx.ring?.(new THREE.Vector3(chest.x, 0.06, chest.z), UP, { from: 0.6, to: 11, dur: 1.1, color: ORANGE, delay: 0.06 });
        fx.shake(0.35);
        this.sfx?.impact?.();
        this.audio?.playCheer?.();
      }
    }
    if (c.legendStage === 2 && t >= LT.TITLE_AT) {
      c.legendStage = 3;
      c.hud.title(true, LEGEND.name);
    }
    if (c.legendStage === 3 && t >= LT.TITLE_OFF) {
      c.legendStage = 4;
      c.hud.title(false);
    }
  }

  /** The dragon cutaway is over (hard: cut short, the roar faded out fast). */
  _dragonOff(c, hard = false) {
    c.dragonOn = false;
    legendDragonFor(this.world)?.stop(hard);
  }

  /** The LEGENDA's freeze-frame: three cameras, each cut re-firing the rings / flash / bang. */
  _legendFreeze(c, state, sx, sz) {
    const fx = c.fx;
    const pf = this.world.postfx;
    const s = this._player(state, c.seq.shooterId);
    const ay = Math.max(0, s?.pos.y ?? 0);
    const aimZ = c.seq.aim?.z ?? 0;
    const f = goalDirXZ(c.GX, aimZ, sx, sz);
    const b = this._ballPos(state);
    const t = (c.t - c.strikeT) / (c.freezeMult || 1); // the rajd's finale stretches / shortens the freeze
    const cut = legendCut(t);
    if (cut !== c.legendCut) {
      c.legendCut = cut;
      if (cut > 0) {
        const d3 = new THREE.Vector3(c.GX - b.x, (c.seq.aim?.y ?? 1.5) - b.y, aimZ - b.z).normalize();
        pf?.pulse?.('cut', 0.7);
        pf?.pulse?.('flash', 0.35);
        c.hud.flash(0.3);
        fx.ring?.(b.clone(), d3, { from: 0.5, to: 8, dur: 0.7, color: GOLD });
        fx.ring?.(new THREE.Vector3(sx, 0.06, sz), UP, { from: 1, to: 13, dur: 0.8, color: ORANGE });
        fx.shake(0.6);
        this.sfx?.impact?.();
      }
    }
    const cam = legendFreezeCamera(t, { x: sx, z: sz }, ay, b, f, c.camSide, { pos: this._camPos, look: this._camLook }, c.dir);
    fx.setCamera(this._camPos, this._camLook, cam.fov, cam.roll);
    pf?.setFocus(c.shooterVisual?.root || this._camLook, 0.85);
  }

  _player(state, id) {
    if (!state?.players || id == null) return null;
    for (const p of state.players) if (p.id === id) return p;
    return null;
  }

  _ballPos(state) {
    if (state) this._lastState = state;
    const b = state?.ball?.pos || this._lastState?.ball?.pos;
    if (!b) return this._ball.set(0, 0.22, 0);
    return this._ball.set(b.x, Math.max(0.22, b.y), b.z);
  }

  _fwd(c, sx, sz, tz) {
    const fx = c.GX - sx;
    const fz = tz - sz;
    const l = Math.hypot(fx, fz) || 1;
    return { x: fx / l, z: fz / l };
  }

  /** Side-on shots sit on the match-camera side of the shot line (never shoot into the cutaway). */
  _cameraSide(c, shooter, tz) {
    const sx = shooter?.pos.x ?? 0;
    const sz = shooter?.pos.z ?? 0;
    const f = this._fwd(c, sx, sz, tz);
    const rx = -f.z;
    const rz = f.x;
    const camSideZ = this.world.cameraController?.side ?? -1;
    return rz * camSideZ >= 0 ? { x: rx, z: rz } : { x: -rx, z: -rz };
  }

  /** Hide figures standing right in front of the lens (anyone but the shooter / keeper). */
  // ===========================================================================
  // RAJD LEGENDY (game/legendRun.js: the server places everybody; here the poses, cameras, legs, sounds)
  // ===========================================================================
  _rajdBegin(c, state) {
    if (c.legend) c.morph?.finish();
    if (!c.rajdPlan && c.seq.rajd) c.rajdPlan = legendRunPlan(c.seq.rajd);
    const plan = c.rajdPlan;
    if (!plan) return;
    c.variant = 'rajd';
    c.rajdOn = true;
    c.rajdT = 0;
    c.rajdTau = 0;
    c.rajdRate = 1;
    c.rajdStage = 0;
    c.rajdShot = -1;
    c.rajdTouch = 0;
    c.rajdEndAt = null;
    c.fx.showReticle(false);
    c.hud.cine(true);
    c.hud.theme?.({ word: RAJD.word, team: c.team === 'blue' ? 'blue' : 'red', sub: LEGEND.name });
    c.hud.title(true, LEGEND.name);
    this.world.postfx?.pulse?.('cut', 0.6);
    this.world.hideReferee = true;
    // team-mates in his way (and spare opponents) step out of the film
    const map = this.world.playerById;
    const ids = new Set(plan.defs.map((d) => d.id));
    c.rajdHidden = [];
    for (const p of state?.players || []) {
      if (p.id === c.seq.shooterId || p.id === c.seq.gkId || ids.has(p.id)) continue;
      const u = p.pos.x * plan.D;
      const zc = plan.zS + ((plan.zF - plan.zS) * (u - plan.uS)) / Math.max(1, plan.uF - plan.uS);
      if (u < plan.uS - 6 || u > plan.uF + 3 || Math.abs(p.pos.z - zc) > 7.5) continue;
      const v = map?.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        c.rajdHidden.push(v);
      }
    }
    this.rajdFx?.start(plan, (id) => map?.get(id) || null, {
      pinTo: (id) => this._player(this._lastState, id)?.pos || null,
    });
    // the arrows (the shooter's to answer; the defender just watches how he does)
    const input = this.getInput?.() || null;
    this.qHud?.setInput(input);
    this.qHud?.showDirs(plan.defs.length, input?.lastInputSource || 'keyboard', Boolean(this.getPadInfo?.()?.isPlayStation), { watch: !c.mine });
    if (c.rajdShown) c.rajdShown.forEach((v, i) => v != null && this.qHud?.result(i, v === 1));
    this.audio?.playCheer?.();
    this.sfx?.whoosh?.(0.8, { from: 300, to: 2200, vol: 0.2 });
    this.sfx?.setMuffle?.(0.55, 0.2);
  }

  /** One frame of the run: its clock off the snapshot, the camera, the touches, the wind-up. */
  _rajdStep(c, state) {
    const plan = c.rajdPlan;
    const fx = c.fx;
    const pf = this.world.postfx;
    if (!plan) return;
    if (!c.rajdOn) this._rajdBegin(c, state);
    const sh = this._player(state, c.seq.shooterId);
    let t = sh ? legendRunClock(plan, sh.pos.x) : c.phaseT;
    if (t >= plan.runEnd - 1e-3) {
      // stopped at the edge of the box: the wind-up runs on the wall clock from there
      if (c.rajdEndAt == null) c.rajdEndAt = c.phaseT;
      t = plan.runEnd + (c.phaseT - c.rajdEndAt);
    }
    t = Math.max(c.rajdT || 0, Math.min(t, plan.strikeAt));
    const dt = Math.max(this._frameDt || 1 / 60, 1e-3);
    const tau = storyAt(plan, t);
    c.rajdRate = t < plan.runEnd ? clamp((tau - c.rajdTau) / dt, 0.1, 1) : 0.6;
    c.rajdTau = tau;
    c.rajdT = t;
    if (c.rajdStage === 0 && t >= 1.15) {
      c.rajdStage = 1;
      c.hud.title(false);
    }
    // the arrow up on this client's clock (the server decides; its verdict comes back in seq.rajdRes)
    let cur = null;
    for (const d of plan.defs) {
      if (plan.res[d.i] != null) continue;
      if (t >= d.qOpen && t <= d.qClose + RAJD_QTE.NET_GRACE) cur = d;
      break;
    }
    const input = this.getInput?.() || null;
    this.qHud?.setDevice(input?.lastInputSource || 'keyboard', Boolean(this.getPadInfo?.()?.isPlayStation));
    this.qHud?.prompt(cur ? cur.dir : null, cur ? 1 - (t - cur.qOpen) / Math.max(0.1, cur.qClose - cur.qOpen) : 0);
    const touch = Math.floor(tau / RJ.TOUCH);
    if (t < plan.runEnd - 0.3 && touch !== c.rajdTouch) {
      c.rajdTouch = touch;
      this.audio?.playKick?.(0.14);
    }
    if (c.rajdStage === 1 && t >= plan.runEnd) {
      c.rajdStage = 2;
      this.sfx?.chargeUp?.(plan.strikeAt - plan.runEnd);
      this.sfx?.whoosh?.(RJ.WIND_SEC, { from: 200, to: 1600, vol: 0.18 });
    }
    fx.setGather?.(smooth(plan.runEnd, plan.strikeAt, t), this._ballPos(state));
    const fr = legendRunFrame(plan, t);
    const pos = this._camPos;
    const look = this._camLook;
    const cam = legendRunCamera(plan, t, fr, c.camSide, { pos, look });
    if (cam.shot !== c.rajdShot) {
      if (c.rajdShot >= 0) pf?.pulse?.('cut', 0.3);
      c.rajdShot = cam.shot;
      c.rajdKeep = legendRunKeep(plan, cam.shot).map((i) => plan.defs[i]?.id).filter((id) => id != null);
    }
    fx.setCamera(pos, look, cam.fov, cam.roll);
    pf?.setFocus(c.shooterVisual?.root || look, 0.6);
  }

  _hideNearCamera(c) {
    const map = this.world.playerById;
    const cam = c.fx.pose?.position;
    const look = c.fx.pose?.lookAt;
    if (!map || !cam || !look) return;
    const vx = look.x - cam.x;
    const vz = look.z - cam.z;
    const vl = Math.hypot(vx, vz) || 1;
    const keep = new Set([c.seq.gkId]);
    // the juggler is still up in the air in front of the ball-chase camera (offline hides him too)
    const hideJuggler = c.variant === 'juggle' && !c.cut && c.phase === 'flight' && c.strikeT >= 0 && c.t - c.strikeT > this._freezeSec(c);
    if (!hideJuggler) keep.add(c.seq.shooterId);
    if (c.mateId != null && isVariantPhase(c.phase)) keep.add(c.mateId);
    if (c.fk) for (const id of c.seq.fk?.wall || []) keep.add(id); // the super free kick's wall stays in shot
    // the run's beaten defenders stay in their shots, unless a whip drags the lens right through one
    const rajdKeep = c.phase === 'rajd' ? c.rajdKeep || [] : [];
    for (const [id, v] of map) {
      if (keep.has(id) || !v?.root || c.rajdHidden?.includes(v)) continue;
      const p = v.root.position;
      const dx = p.x - cam.x;
      const dz = p.z - cam.z;
      const along = (dx * vx + dz * vz) / vl;
      const across = Math.abs((dx * -vz + dz * vx) / vl);
      const block = rajdKeep.includes(id)
        ? along > -0.6 && along < 1.6 && across < 0.9
        : (hideJuggler && id === c.seq.shooterId) || (along > -0.6 && along < 4.2 && across < 1.1 + along * 0.25);
      if (block && v.root.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      } else if (!block && !v.root.visible && this._hidden.includes(v)) {
        v.root.visible = true;
        this._hidden = this._hidden.filter((h) => h !== v);
      }
    }
  }

  // ===========================================================================
  // SUPER RZUT WOLNY
  // ===========================================================================
  /** The run-up: establishing behind him, then tracking him side-on, low (offline superFreeKick.js fkCamera). */
  _fkRunCamera(c, state, dt) {
    const fx = c.fx;
    const pf = this.world.postfx;
    const fs = c.seq.fk || {};
    const s = this._player(state, c.seq.shooterId);
    const sx = s?.pos.x ?? c.shooterRef.x;
    const sz = s?.pos.z ?? c.shooterRef.z;
    const f = fs.run?.d || this._fwd(c, sx, sz, c.seq.aim?.z ?? 0);
    const spot = fs.spot || { x: sx, z: sz };
    const L = c.camSide || { x: 0, z: -1 };
    const u = clamp(c.phaseT / FK.RUN_SEC, 0, 1);
    const pos = this._camPos;
    const look = this._camLook;
    const ax = sx - f.x * 4.2 + L.x * 1.7;
    const az = sz - f.z * 4.2 + L.z * 1.7;
    const lx = spot.x + f.x * 6;
    const lz = spot.z + f.z * 6;
    const bx = sx + L.x * 5.0 + f.x * 1.7;
    const bz = sz + L.z * 5.0 + f.z * 1.7;
    const k = easeInOut(smooth(0.12, 0.6, u));
    pos.set(lerp(ax, bx, k), lerp(2.5, 1.2, k), lerp(az, bz, k));
    look.set(lerp(lx, sx + f.x * 1.0, k), lerp(1.1, 1.0, k), lerp(lz, sz + f.z * 1.0, k));
    fx.setCamera(pos, look, lerp(50, 42, k), 0.03 * k * (L.z * c.dir < 0 ? 1 : -1));
    pf?.setFocus(c.shooterVisual?.root || look, 0.6);
    // his studs on the turf, the cadence rising with his pace; the sparks gather on the ball
    const prev = c.fk.stride;
    c.fk.stride += fkStrideStep(u, dt);
    if (Math.floor(prev / Math.PI) !== Math.floor(c.fk.stride / Math.PI) && u < 0.9) this.audio?.playKick?.(0.05 + 0.08 * u);
    fx.setGather?.(smooth(0.55, 1, u), this._ballPos(state));
    c.hud.speedLines?.(0.75 * smooth(0.25, 1, u));
  }

  /** The ball reached the wall (seq.fk.smash): every wall player knocked aside, his head off; the camera holds. */
  _fkSmash(c, state) {
    const fs = c.seq.fk || {};
    const dir = fs.sd || { x: c.dir, z: 0 };
    const pose = c.fx.pose;
    c.fk.smashed = true;
    c.fk.wallT = 0;
    c.fk.camPos = (pose?.position || c.fx.basePos).clone();
    c.fk.camLook = (pose?.lookAt || c.fx.baseLook).clone();
    const at = this._ballPos(state).clone();
    const map = this.world.playerById;
    const reduced = reducedMotion();
    this._clearFkWall();
    const knocks = [];
    const style0 = wallStyleStart();
    for (const id of fs.wall || []) {
      const sp = this._player(state, id);
      if (!sp) continue;
      // a copy of his place: the server leaves him standing, here he flies (the visual only)
      const p = { pos: { x: sp.pos.x, z: sp.pos.z }, vel: { x: 0, z: 0 }, yaw: sp.yaw };
      knocks.push(knockWallPlayer(p, map?.get(id) || null, dir, at, { fx: c.fx, heads: this.fkHeads, reduced, style: wallStyle(style0, knocks.length) }));
    }
    this._fkWall = { t: 0, knocks };
    wallImpactFx({ fx: c.fx, hud: c.hud, world: this.world, sfx: this.sfx, audio: this.audio, at, dir, reduced });
    this.qHud?.banner?.(t('Mur rozbity!'), 'gold');
  }

  /** The wall shot: hold where the chase camera was, turn onto the wall and push in a little. */
  _fkWallCamera(c) {
    const f = c.fk;
    const pos = this._camPos;
    const look = this._camLook;
    const k = smooth(0, 0.5, f.wallT);
    const w = c.seq.fk?.wc || c.seq.fk?.spot || { x: f.camLook.x, z: f.camLook.z };
    pos.copy(f.camPos);
    pos.y = lerp(f.camPos.y, Math.max(1.6, f.camPos.y - 0.4), k);
    pos.x += (w.x - pos.x) * 0.12 * k;
    pos.z += (w.z - pos.z) * 0.12 * k;
    look.set(lerp(f.camLook.x, w.x, k), lerp(f.camLook.y, 1.5, k), lerp(f.camLook.z, w.z, k));
    c.fx.setCamera(pos, look, lerp(54, 48, k), 0);
    this.world.postfx?.setFocus(look, 0.5);
    c.hud.speedLines?.(0.35 * (1 - k));
  }

  /** The wall players back on their feet, their heads back on. */
  _clearFkWall() {
    if (this._fkWall) for (const k of this._fkWall.knocks) standUpWallKnock(k);
    this._fkWall = null;
    this.fkHeads?.restore();
  }

  _showHidden() {
    for (const v of this._hidden) if (v?.root) v.root.visible = true;
    this._hidden = [];
  }

  dispose() {
    this.stop();
    this.fkHeads?.dispose();
  }
}
