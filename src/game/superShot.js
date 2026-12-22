// SUPER STRZAŁ — the human side's cinematic finishing move.
//
// Stars: the human team (red) earns one SUPER star per clean ball win — a successful tackle /
// steal ('tackle' event with success) or an interception of an opponent's pass by any red player
// while the human controls the team. Loose balls, saves and set pieces don't count. Three stars
// unlock the super shot (stars pulse + "Super strzał gotowy" toast); using it spends all three.
// Stars carry over half time and reset at every new match / rematch.
//
// Trigger: the controlled player has the ball near the opponent's box (inside the penalty area,
// or anywhere within ZONE_MAX_DIST of the goal, i.e. from distance too, at a decent angle), all stars lit, and holds shoot until
// the charge is 100 % -> slow motion. Without the stars the normal (over-)charged shot happens.
//
// Sequence (real time):  aim (≤ AIM_AUTO_FIRE s, world at AIM_TIME_SCALE, over-the-shoulder camera,
// reticle on the goal mouth moved with arrows / left stick / touch drag; fire by releasing or
// pressing shoot again) -> wind-up -> strike -> freeze-frame -> ball flight (chase camera, then a
// reverse shot from inside the goal; the scripted keeper dives, his arms break into bricks) ->
// goal (front-of-goal net shot) -> normal goal flow (celebrations start when we hand back the
// camera). A real physics launch solved to cross the goal line at the chosen spot with a slight curl,
// keeper contacts / interceptions disabled (the keeper is scripted).
//
// Skill and risk (game/superShotRisk.js, red only, not the LEGENDA): the reticle is dragged out of the goal
// (pullStep, harder the longer he aims; the stick fights it) and sways a little while he
// aims (less with a higher SHO, more the longer he waits); where it is at the release decides: near the posts
// / the bar it pays off but can clip the woodwork or go wide / over, central is safe from missing but the
// keeper can save it (~75 % goals for a reasonable aim). The miss / save plays through the atomic volley's
// no-goal flow (_atomOut: _atomMissStep / _atomSave / _atomStop). The stars are spent either way.
//
// Engine hooks (small, see matchEngine.js): engine.onFullCharge(player) -> bool, engine.userControlLock,
// player.scripted (AI skips it), ball.superShot (no keeper contact / pickups).
// main.js: preUpdate(dt) -> time scale for engine.update, update(state, dt) before world.syncState,
// world.timeScale = superShot.timeScale, handleEvent(evt), deferCelebration(fn), resetMatch(), cancel().
// replay.js (SUPER RZUT WOLNY goal replay): endForReplay() ends the outro under the replay wipe; it borrows
// fx / _fkHeads and re-poses the knocked keeper with poseKeeperKnock().
//
// LEGENDA: the 3rd super shot of a match (superCount) first cuts to the brick dragon roaring and breathing fire
// on the roof (scene/legendDragon.js, LT.DRAGON_SEC; skipped when its model isn't in), then turns the shooter into Kazimierz Kmiecik (10
// KMIECIK on his back, the 1970s mop, the face: scene/legendLook.js), then the ATOMOWE UDERZENIE volley,
// its freeze-frame seen from three cameras (game/legendPaths.js: timings, poses, cameras). He stays
// Kmiecik through the goal, the replay and the celebration; the kickoff (_finish) brings the man back.
// About half the time the LEGENDA is instead the RAJD LEGENDY (game/legendRun.js, scene/legendRunFx.js):
// the same transformation (deep, at the start of the run), then a slalom dribble through every opposing
// outfield player (each one misses, falls over and loses a leg or two), a huge wind-up at the edge of the
// box and the strike off the grass, with the same three-camera freeze-frame.
//
// Interactive (game/superQte.js, HUD ui/superQteHud.js):
//   - the RAJD LEGENDY asks for an arrow before every defender (RajdJudge): clean = the trick as it was, a
//     wrong / missing push = Kmiecik stumbles after the beat (legendRun.js) and keeps going. The finale scales
//     with the result (legendRunFinale): all clean = "Rajd idealny!", a longer freeze, more rings; two or more
//     stumbles = a shorter freeze and less of everything.
//   - the ATOMOWE UDERZENIE (the 'juggle' look, also the LEGENDA's 'atom') hangs at the top of the leap with a
//     closing ring (superShotVariants.js): perfect = "Nie do obrony!" (extra FX), good = as before, early /
//     late = ATOM_QTE.P_GOAL it still goes in, else the post / the bar / the keeper's save (_atomStop: no goal,
//     the camera holds on it and hands back, play goes on); on top of the aim's outcome (mergeAtom).
//
// KUBA (game/kubaRun.js): offline against the computer, the 2nd half, once a match: their goal that puts us three
// behind arms it; at our kickoff, the moment the man the kickoff pass goes to touches the ball, the dragon roars and
// breathes fire, he turns into Kuba Błaszczykowski (scene/legendLook.js 'kuba'), runs down the right wing past them
// all (the rajd on legendRun.js kubaRunLayout, nothing to press), is brought down at the corner of their box
// ('kfoul'), and the free kick from there is the super free kick at once ('kset', then superFreeKick.js) with one
// very short press during the run-up (the ring): in the window = through the wall, the keeper and the net.
// Debug (?debug=1): window.__superShot.kubaArm() (armed: the next kickoff of ours), kubaNow() (now, the man we
// control), autoKuba(offsetSec from the sweet spot | null), forceRisk('goal' | 'save' | 'post').
//
// Debug: ?supershot=fill keeps the stars full; ?debug=1 exposes window.__superShot
// (fill(), status(), aimAt(y, z), fire(), forceVariant('classic' | 'juggle' | 'one2' | 'legend' |
// 'legend-atom' | 'legend-rajd'), autoAtom(offsetSec from the sweet spot | null), forceAtomOutcome('goal' |
// 'post' | 'bar' | 'save' | null), autoRajd('hit' | 'miss' | [true, false, ...] | null), forceRisk('goal' | 'save' |
// 'post' | 'bar' | 'wide' | 'over' | null), sway(false: the reticle holds still)).
//
// SUPER RZUT WOLNY (game/superFreeKick.js): with the stars lit at red's direct free kick, holding the free kick's
// power bar full engages this class from the set piece (engine.onSuperFreeKick): the same aim, then the 'fkrun'
// run-up, the strike from the spot, the wall smashed (heads off), the keeper and the net broken (variant 'fk').
// Debug (?debug=1): window.__superShot.freeKick(dist, z) sets one up for red, forceRisk('goal' | 'save' | 'post');
// rivalFreeKick(dist, z, { keeper }) a blue direct free kick the AI takes as its super free kick (rivalSuperShot.js).
// Online the server runs it for both players (server/superDirector.js, net/onlineCinematics.js).
//
// The class is also the base of the rival's (blue AI) super shot at our goal — rivalSuperShot.js:
// constructed with team 'blue' (+ the red instance's fx / sfx / hud shared), it overrides the stars,
// the trigger, the non-interactive aim and the keeper contact (SUPER OBRONA), via the small hooks
// _idleUpdate / _activeHud / _flightScale / _extraScale / _extraUpdate below.
import * as THREE from 'three';
import { PITCH, BALL_RADIUS, MATCH_TIMINGS, GK_TUNING, FEEL_TUNING } from './constants.js';
import { launchBall, predictBallCrossing, setBallTouch, AIR_DRAG, GRAVITY } from './physics.js';
import { yawFromDir } from './ai.js';
import { attackDir } from './sides.js';
import { SuperShotAudio } from './superShotAudio.js';
import { SuperShotFx } from '../scene/superShotFx.js';
import { SuperShotHud } from '../ui/superShotHud.js';
import { pickVariant, variantDuration, startVariant, stepVariant, variantFlight, poseVariant, cameraVariant, releaseVariant } from './superShotVariants.js';
import { LEGEND, LEGEND_TUNING as LT, legendIntroLimbs, legendIntroCamera, legendFreezeCamera, legendCut } from './legendPaths.js';
import { HEAD_POP_P, shotChoices, choicePressed, variantKinds, pickFrom } from './superShotPaths.js';
import { startLegendMorph, isLegendVisual } from '../scene/legendLook.js';
import { legendDragonFor } from '../scene/legendDragon.js';
import { RAJD, RAJD_TUNING as RJ, rajdOpponents, legendRunLayout, legendRunPlan, legendRunFrame, legendRunLimbs, legendRunCamera, legendRunKeep, storyAt, setLegendRunResults, legendRunFinale, kubaRunLayout, legendRunLineZ } from './legendRun.js';
import {
  KUBA,
  KUBA_FOUL,
  KUBA_FK,
  KUBA_OPEN,
  KUBA_SWEET,
  KUBA_STRIKE,
  kubaFoulRate,
  kubaFoulFrame,
  kubaFoulerFrame,
  kubaFallLimbs,
  kubaFoulerLimbs,
  kubaFoulCamera,
  kubaRunClock,
  kubaGrade,
  kubaOutcome,
  kubaRing,
  kubaAim,
  kubaNeutralPose,
} from './kubaRun.js';
import { RajdJudge, RAJD_QTE, screenDir, ATOM_QTE, ATOM_SWEET, woodworkTarget } from './superQte.js';
import { swaySeed, swayAmp, swayOffset, releasePoint, riskOutcome, riskTarget, riskOdds, isSuperMiss, pullStep, SUPER_RISK_TUNING } from './superShotRisk.js';
import { SuperQteHud } from '../ui/superQteHud.js';
import {
  fkReady,
  fkEngage,
  fkFire,
  fkBallSpot,
  fkStep,
  fkPose,
  fkStrikeFx,
  fkUpdate,
  fkFlightScale,
  fkWantsCut,
  fkCamera,
  fkOnGoal,
  fkStandUp,
  fkReset,
  fkStatus,
  fkEngageScripted,
} from './superFreeKick.js';
import { strikeLimbs, followThroughLimbs } from './superFreeKickCore.js';
import { LegendRunFx, applyRajdPose } from '../scene/legendRunFx.js';
import { t, t as tr } from '../i18n.js';

export const SUPER_TUNING = Object.freeze({
  STARS: 3, // ball wins needed
  ZONE_MAX_DIST: 30, // from the goal centre (outside the box) — long-range screamers up to the halfway line
  ZONE_MAX_ANGLE_DEG: 62, // from the goal's centre line (outside the box)

  AIM_TIME_SCALE: 0.04, // near-freeze while aiming, so there is time to pick the spot calmly
  AIM_RAMP: 0.3, // s real to slow down
  AIM_SWING: 0.75, // s real camera swing to over-the-shoulder
  AIM_AUTO_FIRE: 10.0, // s real — safety net only; the shot is confirmed with a fresh shoot press
  AIM_CONFIRM_DELAY: 0.35, // s real after slow-mo starts before a confirm press counts (releasing the charge never fires)
  RETICLE_SPEED: 4.6, // goal units / s at full stick
  TARGET_Z_MAX: 3.0, // reticle limits on the goal mouth (posts at ±3.8, bar 3.0, ball r 0.44)
  TARGET_Y_MIN: 0.6,
  TARGET_Y_MAX: 2.28,

  SHOT_SPEED: 40, // horizontal u/s
  SHOT_CURVE: 9, // lateral accel (launched wide, curls in)

  WINDUP_SEC: 1.0,
  WINDUP_TIME_SCALE: 0.03,
  STRIKE_SEC: 0.09,
  FREEZE_SEC: 0.32,
  CHASE_TIME_SCALE: 0.32,
  CUT_TO_REVERSE: 0.5, // fraction of the way to the keeper
  CONTACT_TIME_SCALE: 0.09,
  CONTACT_FREEZE: 0.12, // s real hit-stop when the arms break
  NET_TIME_SCALE: 0.45,
  DIVE_LEAD: 0.26, // sim s the keeper's dive starts before contact
  HOLD_AFTER_GOAL: 1.25, // s real on the net shot before celebrations take over
});

const T = SUPER_TUNING;
// The goal red attacks is at x = D · HL, D = attackDir('red'): +1 in the 1st half, −1 after the
// change of ends (sides.js). Geometry below is written with this.D / this.GX.
const HL = PITCH.HALF_LENGTH;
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
const wrap = (a) => {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
};

const CORNERS = [
  { y: T.TARGET_Y_MAX, z: T.TARGET_Z_MAX },
  { y: T.TARGET_Y_MAX, z: -T.TARGET_Z_MAX },
  { y: T.TARGET_Y_MIN, z: T.TARGET_Z_MAX },
  { y: T.TARGET_Y_MIN, z: -T.TARGET_Z_MAX },
];

const PRE_GOAL = new Set(['aim', 'legend', 'windup', 'strike', 'freeze', 'flight', 'juggle', 'one2', 'rajd', 'fkrun', 'kfoul', 'kset']);
// the shot's own build-up phases (classic wind-up, superShotVariants.js juggle / one-two, the legend's run):
// keeper scripted, world slowed
const BUILD_UP = new Set(['legend', 'windup', 'strike', 'juggle', 'one2', 'rajd', 'fkrun', 'kfoul', 'kset']);
// share of LEGENDA shots that are the RAJD LEGENDY instead of the ATOMOWE UDERZENIE
const RAJD_CHANCE = 0.5;

const LEGEND_GOLD = new THREE.Color('#ffd76a');
const LEGEND_ORANGE = new THREE.Color('#ff8a1f');
const LEGEND_WHITE = new THREE.Color('#ffffff');

// share of super shot goals that rip a hole in the net (stadium AnimatedGoal._startTear)
const NET_TEAR_CHANCE = 0.38;

/**
 * The keeper knocked into his net after the contact (his arms broken), at t sim s of the knock: spinning, lying
 * down on his side, legs flailing. k: { yaw0, roll0, spin } (SuperShot.knock; the goal replay passes its copy).
 */
export function poseKeeperKnock(v, k, t) {
  const spun = (k.spin * (1 - Math.exp(-t * 2.2))) / 2.2;
  v.yawGroup.rotation.y = k.yaw0 + spun;
  v.curYaw = v.yawGroup.rotation.y;
  const lie = smooth(0, 0.9, t);
  const rollDir = Math.sign(k.roll0) || 1;
  v.bodyPivot.rotation.z = lerp(k.roll0, rollDir * 1.5, lie);
  v.bodyPivot.rotation.x = -0.5 * Math.sin(Math.min(1, t * 2.5) * Math.PI);
  v.bodyPivot.position.y = 0.15 * (1 - lie);
  v.curBodyRoll = v.bodyPivot.rotation.z;
  const sign = v.limbSwingSign || 1;
  const flail = Math.exp(-t * 1.5);
  if (v.nodes.legL) v.nodes.legL.rotation.x = Math.sin(t * 22) * 0.7 * flail * sign;
  if (v.nodes.legR) v.nodes.legR.rotation.x = -Math.sin(t * 22 + 1) * 0.7 * flail * sign;
  if (v.teamRingMesh) v.teamRingMesh.visible = false;
}

export class SuperShot {
  constructor({ engine, world, audio = null, onToast = null, team = 'red', fx = null, sfx = null, hud = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.onToast = onToast;
    this.team = team; // the shooting side ('red' = the human; 'blue' = rivalSuperShot.js)
    this.opp = team === 'red' ? 'blue' : 'red';
    const human = team === 'red';
    this.sfx = sfx || new SuperShotAudio(audio);
    this.matchAudio = audio;
    this.fx = fx || new SuperShotFx(world);
    this.hud = hud || new SuperShotHud({ maxStars: T.STARS });

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    this.debugFill = human && params?.get('supershot') === 'fill';
    if (human && (this.debugFill || params?.get('debug') === '1')) window.__superShot = this;

    this.stars = this.debugFill ? T.STARS : 0;
    this.superCount = 0; // super shots fired this match (the LEGEND.AT-th one: game/legendPaths.js)
    this.legend = false;
    // the 1979 match (main.js startComebackMatch): no LEGENDA (Kmiecik's own actions, the dragon) and no Kuba;
    // the super shots stay. Kept over resetMatch: main.js sets it per match.
    this.noLegends = false;
    this._dragonOn = false; // the LEGENDA's dragon cutaway is running (scene/legendDragon.js)
    this._dragonSec = 0; // its length this time (0: no dragon model, straight to the intro)
    this.phase = 'idle';
    this.timeScale = 1;
    this.t = 0;
    this.deferred = null;
    this._bluePass = false;
    this._prevOwnerId = null;
    this._realDt = 1 / 60;
    this.rajdFx = new LegendRunFx({ world, fx: this.fx, sfx: this.sfx, audio });
    // the interactive bits (rajd arrows, atomic timing ring): the human side only (online reuses it too)
    this.qteHud = human ? new SuperQteHud() : null;
    this.qteHud?.setInput(engine.input);
    this._autoAtom = null;
    this._forcedAtomOut = null;
    this._autoRajd = null;
    this._atomOut = null;
    this._atomGrade = null;
    this._risk = null; // the aim's outcome at the release (superShotRisk.js; null: the LEGENDA / the rival)
    this._forcedRisk = null;
    this._sway = null;
    this._swayOn = true;
    this._shown = { y: 0, z: 0 };
    this._fk = null; // SUPER RZUT WOLNY in progress (superFreeKick.js)
    this._fkHeads = null; // its wall heads (scene/superFreeKickFx.js), made on the first one
    // KUBA (game/kubaRun.js): armed by their goal that puts us three behind in the 2nd half, once a match
    this._kubaArmed = false;
    this._kubaUsed = false;
    this._kubaAnyHalf = false; // (debug kubaArm: whatever the half)
    this._kubaWatch = null; // our kickoff under way: { passer, t } until the receiver's first touch
    this._kuba = null; // the sequence in progress
    this._kubaKeep = false; // the goal replay is on: he stays Kuba through it
    this._kubaHeld = null; // ...his look, reverted at the kickoff
    this._kubaFr = null;
    this._autoKuba = null;
    this.kubaBusy = null; // main.js: another film, the replay or the celebration is on

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._ball = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._probe = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, curve: 0 };
    this._path = Array.from({ length: 64 }, () => new THREE.Vector3());
    this._focus = new THREE.Vector3();

    if (human) {
      engine.onFullCharge = (player) => this._tryEngage(player);
      // the free kick's power bar held full with the stars (setPieces.js; online the server's director has its own)
      engine.onSuperFreeKick = (taker, sp) => fkEngage(this, taker, sp);
      this.hud.setStars(this.stars, this.stars >= T.STARS);
    if (this.team === 'red') {
      this.world.superShotReady = false;
      this.hud.setInZone(false);
    }
    }
  }

  // ===========================================================================
  // Public
  // ===========================================================================
  get active() {
    return this.phase !== 'idle';
  }

  /** +1 / −1: the end this.team attacks (live while idle, fixed for the length of one sequence). */
  get D() {
    return this.phase === 'idle' || this._dir == null ? attackDir(this.team) : this._dir;
  }

  /** x of the goal line red shoots at. */
  get GX() {
    return this.D * HL;
  }

  /** New match / rematch: stars back to zero (or full in ?supershot=fill). */
  resetMatch() {
    this.cancel();
    this.stars = this.debugFill ? T.STARS : 0;
    this.superCount = 0;
    this._bluePass = false;
    this._prevOwnerId = null;
    this._kubaArmed = false;
    this._kubaUsed = false;
    this._kubaAnyHalf = false;
    this._kubaWatch = null;
    this._kubaHeld?.revert();
    this._kubaHeld = null;
    this.hud.setStars(this.stars, this.stars >= T.STARS);
    if (this.team === 'red') {
      this.world.superShotReady = false;
      this.hud.setInZone(false);
    }
  }

  /** Engine events (main.js forwards onEvent): stars for ball wins. */
  handleEvent(evt) {
    // the atomic volley sent at the woodwork: it rang off the post / bar
    if (evt?.type === 'post' && this.phase === 'flight' && (this._atomOut === 'post' || this._atomOut === 'bar')) this._woodHit = true;
    this._kubaEvent(evt);
    if (!evt || this.phase !== 'idle') return;
    const team = evt.team;
    // Only ball wins by the player the human controls count (AI teammates' tackles don't),
    // so the super shot stays special. _lastCtrl = controlled id before this engine step.
    const ctrl = this._lastCtrl ?? this.engine.controlledId;
    if (evt.type === 'tackle' && evt.success && team === 'red' && evt.playerId === ctrl) {
      this._award();
    } else if ((evt.type === 'pass' || (evt.type === 'kick' && evt.kind === 'lob')) && team === 'blue') {
      this._bluePass = true; // an interception of this pass would count
    } else if (evt.type === 'pass' || evt.type === 'kick' || evt.type === 'shot' || evt.type === 'save') {
      this._bluePass = false;
    }
  }

  /** main.js handleGoal: hold the celebration until our camera hands back. */
  deferCelebration(fn) {
    if (!PRE_GOAL.has(this.phase) && this.phase !== 'hold') return false;
    this.deferred = fn;
    return true;
  }

  /**
   * The goal replay (replay.js) takes the screen after a SUPER RZUT WOLNY goal: the outro ends now instead of at
   * the kickoff (wall heads, the keeper's arms / head, the debris, the ball through the net all put back), so the
   * replay re-poses everything from its own recording and nothing is left lying around after it. True if it ended.
   */
  endForReplay() {
    if (this.phase !== 'outro') return false;
    this._fxLinger = 0;
    this._kubaKeep = Boolean(this._kuba); // Kuba's goal: he is Kuba in the replay too
    this._finish();
    return true;
  }

  /** The stars are full: the super shot or the hiper strzał (hyperShot.js) may go. */
  hasCharge() {
    return this.stars >= T.STARS && this.phase === 'idle';
  }

  /** The hiper strzał was taken: it costs all the stars, like the super shot. */
  spendCharge() {
    if (this.debugFill) return;
    this.stars = 0;
    this.hud.setStars(0, false);
  }

  fill() {
    this.stars = T.STARS;
    this.hud.setStars(this.stars, true);
    return this.status();
  }

  status() {
    return {
      phase: this.phase,
      variant: this.variant || null,
      legend: Boolean(this.legend),
      legendKind: this.legend ? this.legendKind || 'atom' : null,
      superCount: this.superCount,
      t: +this.t.toFixed(3),
      stars: this.stars,
      timeScale: +this.timeScale.toFixed(3),
      aim: this.aim ? { y: +this.aim.y.toFixed(2), z: +this.aim.z.toFixed(2) } : null,
      contact: Boolean(this.contacted),
      armsBroken: Boolean(this.fx.broken),
      headOff: Boolean(this.fx.headOff),
      shooterId: this.shooter?.id || null,
      gkId: this.gk?.id || null,
      gkX: this.gkX != null ? +this.gkX.toFixed(2) : null,
      hidden: this._hidden ? this._hidden.length : 0,
      atom: this._var?.atom ? { grade: this._var.atom.grade, outcome: this._var.atom.outcome, ring: Boolean(this._var.atom.shown && !this._var.atom.grade) } : null,
      atomOut: this._atomOut,
      risk: this._risk,
      riskOdds: this._riskOdds || null,
      shown: this.phase === 'aim' && this._sway ? { y: +this._shown.y.toFixed(2), z: +this._shown.z.toFixed(2) } : null,
      rajdRes: this._rajdPlan ? this._rajdPlan.res.slice() : null,
      rajdFinale: this._rajdFinale?.tier || null,
      rajdPrompt: this._rajdJudge && this._rajdPlan ? this._rajdJudge.current(this.t) : -1,
      fk: fkStatus(this),
      kuba: this._kuba
        ? {
            fc: this._kuba.fc != null ? +this._kuba.fc.toFixed(3) : null,
            fouler: this._kuba.foulerId,
            grade: this._kuba.qte?.grade || null,
            out: this._kuba.qte?.out || null,
            ring: Boolean(this._kuba.qte?.shown && !this._kuba.qte.grade),
          }
        : null,
      kubaArmed: this._kubaArmed,
      kubaUsed: this._kubaUsed,
      kubaWatch: Boolean(this._kubaWatch),
    };
  }

  /**
   * Debug: a direct free kick for red `dist` from the goal centre, `z` across (then: fill(), hold D to the
   * full bar, confirm with D; or fire() in the aim).
   */
  freeKick(dist = 17, z = 3) {
    const e = this.engine;
    if (this.phase !== 'idle' || e.phase !== 'playing') return false;
    const D = attackDir('red');
    const x = D * (HL - Math.max(6, Math.min(21, dist)));
    const fouler = e.players.find((p) => p.team === 'blue' && !p.isGK);
    const victim = e.players.find((p) => p.team === 'red' && !p.isGK);
    e._setupSetPiece?.({ type: 'free_kick', team: 'red', pos: { x, z }, foul: { foulerId: fouler?.id, victimId: victim?.id } });
    return e.setPiece?.type || null;
  }

  /**
   * Debug: a direct free kick for blue `dist` from our goal, `z` across, that the rival AI takes as its super free
   * kick (rivalSuperShot.js freeKick; opts.keeper: true = our keeper's SUPER OBRONA ring, false = none).
   */
  rivalFreeKick(dist = 18, z = 3, opts = {}) {
    return this.rival?.freeKick(dist, z, opts) ?? null;
  }

  /** Debug: press the atomic volley automatically `off` s (real) after the sweet spot (negative = early); null = off. */
  autoAtom(off) {
    this._autoAtom = Number.isFinite(off) ? off : null;
    return this._autoAtom;
  }

  /** Debug: the atomic volley's outcome whatever the timing ('goal' | 'post' | 'bar' | 'save'; null = rolled). */
  forceAtomOutcome(o) {
    this._forcedAtomOut = ['goal', 'post', 'bar', 'save'].includes(o) ? o : null;
    return this._forcedAtomOut;
  }

  /** Debug: Kuba armed (the next kickoff of ours starts him, whatever the score / the half). */
  kubaArm() {
    this._kubaUsed = false;
    this._kubaArmed = true;
    this._kubaAnyHalf = true;
    legendDragonFor(this.world)?.preload(this.sfx);
    return this._kubaArmed;
  }

  /** Debug: Kuba now, from the man we control (the ball given to him). */
  kubaNow() {
    const e = this.engine;
    if (this.phase !== 'idle' || e.phase !== 'playing') return false;
    const p = e.players.find((x) => x.id === e.controlledId && x.team === this.team && !x.isGK);
    if (!p) return false;
    if (e.ball.ownerId !== p.id) e._giveBallTo?.(p);
    return this._kubaStart(p);
  }

  /** Debug: press Kuba's free-kick ring automatically `off` s (real) after the sweet spot (negative = early); null = off. */
  autoKuba(off) {
    this._autoKuba = Number.isFinite(off) ? off : null;
    return this._autoKuba;
  }

  /** Debug: answer the rajd's arrows automatically: 'hit' | 'miss' | [true, false, ...] per defender | null. */
  autoRajd(v) {
    this._autoRajd = v === 'hit' || v === 'miss' || Array.isArray(v) ? v : null;
    if (this._rajdJudge) this._rajdJudge.auto = this._autoRajd;
    return this._autoRajd;
  }

  /**
   * Debug: the aim's outcome whatever the release point ('goal' | 'save' | 'post' | 'bar' | 'wide' | 'over'; null =
   * rolled). The super free kick takes 'goal' / 'save' / 'post'.
   */
  forceRisk(o) {
    this._forcedRisk = ['goal', 'save', 'post', 'bar', 'wide', 'over'].includes(o) ? o : null;
    return this._forcedRisk;
  }

  /** Debug: the reticle's sway on / off. */
  sway(on = true) {
    this._swayOn = Boolean(on);
    return this._swayOn;
  }

  /** Debug: put the reticle somewhere. */
  aimAt(y, z) {
    if (!this.aim) return;
    this.aim.y = clamp(y, T.TARGET_Y_MIN, T.TARGET_Y_MAX);
    this.aim.z = clamp(z, -T.TARGET_Z_MAX, T.TARGET_Z_MAX);
  }

  fire() {
    if (this.phase === 'aim') this._fire();
  }

  /** Debug: next super shot's look ('classic' | 'juggle' | 'one2'; null = random). */
  forceVariant(k = null) {
    // 'legend': the next one is the LEGENDA whatever the count ('legend-atom' / 'legend-rajd': that look of it)
    const legend = k === 'legend' || k === 'legend-atom' || k === 'legend-rajd';
    this._forcedLegend = legend;
    this._forcedLegendKind = k === 'legend-atom' ? 'atom' : k === 'legend-rajd' ? 'rajd' : null;
    this._forcedVariant = legend ? null : k;
    return k;
  }

  /** Debug: the keeper's head on the next contact (true = it pops off, false = it stays, null = chance). */
  forceHeadPop(on = true) {
    this._forcedHead = on;
    return on;
  }

  // ===========================================================================
  // Stars
  // ===========================================================================
  _award() {
    if (this.stars >= T.STARS) return;
    this.stars += 1;
    if (this.stars >= T.STARS) {
      this.onToast?.(t('Super i hiper strzał gotowe!'), 2000);
      this.sfx.whoosh(0.5, { from: 600, to: 5000, vol: 0.12 });
    }
  }

  _trackPossession(state) {
    if (!state || state.phase !== 'playing') {
      this._bluePass = false;
      this._prevOwnerId = null;
      return;
    }
    const owner = state.players.find((p) => p.hasBall) || null;
    const id = owner?.id ?? null;
    if (id !== this._prevOwnerId && owner) {
      if (this._bluePass && owner.team === 'red' && owner.id === (this._lastCtrl ?? this.engine.controlledId)) this._award();
      this._bluePass = false;
    }
    this._prevOwnerId = id;
  }

  _inZone(p) {
    const dx = (this.GX - p.pos.x) * this.D; // distance out from the goal line red attacks
    if (dx < 0.8) return false;
    const az = Math.abs(p.pos.z);
    if (dx <= PITCH.PENALTY_DEPTH && az <= PITCH.PENALTY_HALF_WIDTH) return true;
    if (Math.hypot(dx, az) > T.ZONE_MAX_DIST) return false;
    return (Math.atan2(az, dx) * 180) / Math.PI <= T.ZONE_MAX_ANGLE_DEG;
  }

  _ready(state) {
    if (this.stars < T.STARS || this.phase !== 'idle' || state?.phase !== 'playing') return false;
    const p = this.engine.players.find((x) => x.id === this.engine.controlledId);
    return Boolean(p && p.team === 'red' && !p.isGK && p.hasBall && this._inZone(p));
  }

  // ===========================================================================
  // Engage / aim
  // ===========================================================================
  _tryEngage(player) {
    const e = this.engine;
    if (this.phase !== 'idle' || this.stars < T.STARS) return false;
    if (!player || player.team !== 'red' || player.isGK || !player.hasBall) return false;
    if (e.phase !== 'playing' || !this._inZone(player)) return false;
    // No clock check: the engine holds the half-time / full-time whistle while the sequence runs
    // (userControlLock / ball.superShot -> MatchEngine._whistleDue), so it may start in stoppage time too.
    const gk = e.players.find((p) => p.isGK && p.team === 'blue');
    if (!gk) return false;
    this._engage(player, gk);
    return true;
  }

  _engage(p, gk) {
    const e = this.engine;
    const w = this.world;
    this._dir = attackDir('red'); // ends can't change mid-sequence (whistle held while it runs, cancel on phase change)
    this.hud.theme?.(null); // the rival's sequence may have left a blue / SUPER OBRONA title theme
    this.fx.setTheme?.('red');
    this.stars = 0;
    this.shooter = p;
    this.gk = gk;
    this.phase = 'aim';
    this.t = 0;
    legendDragonFor(w)?.preload(this.sfx); // the LEGENDA's dragon (the 3rd super shot: in by then)
    this.contacted = false;
    this.goalSeen = false;
    this.deferred = null;
    this.plan = null;
    this.knock = null;
    this.variant = null;
    this._var = null;
    this.releasedHold = false;
    this._releaseHandled = false;
    this._fxLinger = 0;
    this._atomOut = null;
    this._atomGrade = null;
    this._atomEnd = null;
    this._woodHit = false;
    this._rajdJudge = null;
    this._rajdFinale = null;
    this._risk = null;
    this._riskOdds = null;
    this._sway = null;
    this.qteHud?.reset();

    e.userControlLock = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
    p.kickTimer = 0;
    p.stealImmuneTimer = 9;
    p.yaw = yawFromDir(this.GX - p.pos.x, -p.pos.z, p.yaw);

    const side = gk.pos.z >= 0.3 ? -1 : gk.pos.z <= -0.3 ? 1 : p.pos.z > 0 ? -1 : 1;
    this.aim = { y: 1.45, z: side * 1.7 };
    e.input.consumeActions();

    // camera: start from the live match camera, swing to over-the-shoulder
    const cc = w.cameraController;
    this.camStart = {
      pos: cc.camera.position.clone(),
      look: cc.currentLook.clone(),
      fov: cc.camera.fov,
    };
    this.fx.setCamera(this.camStart.pos, this.camStart.look, this.camStart.fov, 0);
    this.fx.update(0, 0, null);
    cc.setCinematic(this.fx.pose);
    this.camSide = this._cameraSide(p);

    const pf = w.postfx;
    pf?.setGrade({ saturation: 0.32, tint: [0.94, 1.0, 1.14] }, { rate: 5 });
    pf?.setCinematic(0.9);

    this.sfx.enter();
    this.sfx.setMuffle(1, 0.12);
    this.sfx.setHeartbeat(true);
    e.rumble?.({ duration: 160, strong: 0.25, weak: 0.5 });

    const info = e.getGamepadInfo?.();
    this.hud.showAim(e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.fx.setGoalDir?.(this.D);
    this.fx.showReticle(true, CORNERS);

    this.shooterVisual = w.playerById?.get(p.id) || null;
    if (this.shooterVisual) this.shooterVisual.poseOverride = (v) => this._poseShooter(v);
    this.gkVisual = w.playerById?.get(gk.id) || null;
    this._offerChoices(p);
    // the reticle sways (superShotRisk.js): not for the LEGENDA (its own QTEs) nor the rival's shot
    this._sway = this.team === 'red' && !this._choice?.legend ? { seed: swaySeed(), sho: p.stats?.sho } : null;
    if (!this._sway && this.team === 'red') this.hud.title(true, t('Wybierz strzał')); // no drag for the LEGENDA: its own QTEs
    this._shown.y = this.aim.y;
    this._shown.z = this.aim.z;
  }

  /** Where the reticle is now (the steered aim + the sway). */
  _shownAim() {
    const a = this.aim;
    const sw = this._sway;
    const off = sw && this._swayOn ? swayOffset(sw.seed, this.t, swayAmp(sw.sho, this.t)) : null;
    this._shown.y = clamp(a.y + (off?.y || 0), 0.3, PITCH.GOAL_HEIGHT + 0.8);
    this._shown.z = clamp(a.z + (off?.z || 0), -PITCH.GOAL_HALF_WIDTH - 1.0, PITCH.GOAL_HALF_WIDTH + 1.0);
    return this._shown;
  }

  /**
   * The looks the player can pick while aiming (S / A / W, pad A / B / Y, or a tap on the option):
   * the LEGENDA's two when this one will be the LEGEND.AT-th, else the super shot's. The preselected
   * one is what the game would have rolled on its own. The rival's (blue) shot keeps its classic look.
   */
  _offerChoices(p) {
    this._choice = null;
    if (this.team !== 'red') return;
    const v = this.shooterVisual;
    const legend =
      !this._legendsOff && (this._forcedLegend || this.superCount + 1 === LEGEND.AT) && Boolean(v?.figure) && !isLegendVisual(v);
    const list = shotChoices(this.engine.players, p, this.D, legend);
    let def;
    if (legend) def = this._forcedLegendKind || (Math.random() < RAJD_CHANCE ? 'rajd' : 'atom');
    else def = this._forcedVariant && list.includes(this._forcedVariant) ? this._forcedVariant : pickFrom(list, this._lastVariant);
    this._choice = { legend, list, idx: Math.max(0, list.indexOf(def)) };
    this.hud.setChoices(list, this._choice.idx, this.engine.input);
  }

  /** Which side the side-on camera shots sit on: the match-camera side (never faces the cutaway). */
  _cameraSide(p) {
    const fx = this.GX - p.pos.x;
    const fz = (this.aim?.z ?? 0) - p.pos.z;
    const l = Math.hypot(fx, fz) || 1;
    // right of the shot direction (screen-right when looking down the shot)
    const rx = -fz / l;
    const rz = fx / l;
    const camSideZ = this.world.cameraController?.side ?? -1;
    return rz * camSideZ >= 0 ? { x: rx, z: rz } : { x: -rx, z: -rz };
  }

  _aimStep(dt) {
    const input = this.engine.input;
    const acts = input.consumeActions();
    const held = input.isShootHeld();
    if (!held) this.releasedHold = true;
    let fire = false;
    // Aim calmly, then confirm: releasing the charged shoot button only arms the confirm;
    // the shot goes on the NEXT shoot press (D / Space / pad B / touch STRZAŁ).
    if (acts.shootPressed && this.t > T.AIM_CONFIRM_DELAY && this.releasedHold) fire = true;
    if (this.t >= T.AIM_AUTO_FIRE) fire = true;
    const ch = this._choice;
    const pick = ch ? choicePressed(acts, ch.list.length) : -1;
    if (pick >= 0 && pick !== ch.idx) {
      ch.idx = pick;
      this.hud.setChoices(ch.list, pick, input);
      this.sfx.whoosh?.(0.12, { from: 900, to: 2200, vol: 0.06 });
    }

    // reticle: touch drag (position-like) or arrows / stick / touch joystick (rate)
    const a = this.aim;
    // aim camera looks down the shot (+X in the 1st half): screen-right = D · Z, screen-up = +Y
    const D = this.D;
    const drag = this.hud.takeDrag();
    if (drag.active || drag.dx || drag.dy) {
      const k = 7.6 / Math.max(320, window.innerWidth * 0.5);
      a.z += drag.dx * k * D;
      a.y -= drag.dy * k;
    } else {
      const mv = input.getMoveVector();
      if (mv.active) {
        const b = input.screenBasis || { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
        const mag = Number.isFinite(mv.magnitude) ? mv.magnitude : 1;
        let sx = (mv.x * b.right.x + mv.z * b.right.z) * mag;
        let sy = (mv.x * b.down.x + mv.z * b.down.z) * mag;
        // full tilt / two arrow keys: full speed on each axis (diagonals not slowed down)
        const m = Math.max(Math.abs(sx), Math.abs(sy));
        if (mag > 0.95 && m > 0.05) {
          sx /= m;
          sy /= m;
        }
        a.z += sx * T.RETICLE_SPEED * dt * D;
        a.y -= sy * T.RETICLE_SPEED * dt;
      }
    }
    const sw = this._sway;
    if (sw && this._swayOn) {
      // dragged out of the frame (superShotRisk.js pullStep): the stick has to fight it, harder every second
      pullStep(a, sw.seed, this.t, dt, sw.sho, { z: T.RETICLE_SPEED, y: T.RETICLE_SPEED });
      const RR = SUPER_RISK_TUNING;
      a.z = clamp(a.z, -RR.AIM_Z_OUT, RR.AIM_Z_OUT);
      a.y = clamp(a.y, RR.AIM_Y_MIN, RR.AIM_Y_OUT);
    } else {
      a.z = clamp(a.z, -T.TARGET_Z_MAX, T.TARGET_Z_MAX);
      a.y = clamp(a.y, T.TARGET_Y_MIN, T.TARGET_Y_MAX);
    }

    const sh = this._shownAim();
    let hot = 0;
    for (const c of CORNERS) hot = Math.max(hot, clamp(1 - Math.hypot(c.y - sh.y, c.z - sh.z) / 1.0, 0, 1));
    const path = this._previewPath(sh.y, sh.z);
    this.fx.setReticle(sh.y, sh.z, hot, path);
    const info = this.engine.getGamepadInfo?.();
    this.hud.setDevice(input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    if (ch) this.hud.setChoices(ch.list, ch.idx, input); // rebuilt only when the device changes
    this.hud.updateAim(1 - this.t / T.AIM_AUTO_FIRE, hot > 0.55);
    if (this.t > 1.3) this.hud.title(false);

    if (fire) this._fire();
  }

  // ===========================================================================
  // Ballistics: solve a real launch that crosses the goal line at (ty, tz)
  // ===========================================================================
  _ballFrom(out) {
    if (this._fk) return fkBallSpot(this, out); // the free kick: on its spot
    const s = this.shooter;
    const b = this.engine.ball;
    const fx = this.GX - s.pos.x;
    const fz = (this.aim?.z ?? 0) - s.pos.z;
    const l = Math.hypot(fx, fz) || 1;
    out.x = s.pos.x + (fx / l) * 0.9;
    out.y = Math.max(BALL_RADIUS, b.pos.y);
    out.z = s.pos.z + (fz / l) * 0.9;
    return out;
  }

  _solve(from, ty, tz) {
    const speed = T.SHOT_SPEED;
    const D = this.D;
    const GX = this.GX;
    // curl sign follows the travel direction too (same look in both halves: launched wide, bends in)
    const curve = T.SHOT_CURVE * (Math.sign(tz) || (from.z > 0 ? -1 : 1)) * D;
    const dx = GX - from.x;
    const dz = tz - from.z;
    const d = Math.hypot(dx, dz) || 1;
    let vx = (dx / d) * speed;
    let vz = (dz / d) * speed;
    const t0 = d / speed;
    let vy = (ty - from.y) / t0 - 0.5 * GRAVITY * t0;
    const pr = this._probe;
    let cross = null;
    for (let i = 0; i < 14; i++) {
      pr.pos.x = from.x;
      pr.pos.y = from.y;
      pr.pos.z = from.z;
      pr.vel.x = vx;
      pr.vel.y = vy;
      pr.vel.z = vz;
      pr.curve = curve;
      cross = predictBallCrossing(pr, GX, 3.0);
      if (!cross) {
        vy += 2;
        continue;
      }
      const ez = tz - cross.z;
      const ey = ty - cross.y;
      if (Math.abs(ez) < 0.008 && Math.abs(ey) < 0.008) break;
      vz += (ez / cross.t) * 0.95;
      vy += (ey / cross.t) * 0.95;
      const h = Math.hypot(vx, vz) || 1;
      vx = D * Math.abs((vx / h) * speed);
      vz = (vz / h) * speed;
    }
    return { vx, vy, vz, curve, t: cross?.t ?? t0 };
  }

  /** Sampled flight (same integrator as physics) for the dotted preview. */
  _previewPath(ty, tz) {
    const from = this._ballFrom(this._v);
    const sol = this._solve(from, ty, tz);
    const pts = this._path;
    let x = from.x;
    let y = from.y;
    let z = from.z;
    let vx = sol.vx;
    let vy = sol.vy;
    let vz = sol.vz;
    let curve = sol.curve;
    const step = 1 / 120;
    const air = Math.exp(-AIR_DRAG * step);
    const total = Math.max(1, Math.ceil(sol.t / step));
    const every = Math.max(1, Math.ceil(total / (pts.length - 1)));
    let n = 0;
    pts[n++].set(x, y, z);
    for (let i = 0; i < total && n < pts.length; i++) {
      vy += GRAVITY * step;
      vx *= air;
      vz *= air;
      const h = Math.hypot(vx, vz);
      if (curve && h > 3) {
        const ox = vx;
        vx += (vz / h) * curve * step;
        vz += (-ox / h) * curve * step;
        curve *= Math.exp(-FEEL_TUNING.CURVE_DECAY * step);
      }
      x += vx * step;
      y += vy * step;
      z += vz * step;
      if ((x - this.GX) * this.D >= 0) break;
      if (i % every === 0) pts[n++].set(x, y, z);
    }
    pts[Math.min(n, pts.length - 1)].set(this.GX, ty, tz);
    n = Math.min(n + 1, pts.length);
    return pts.slice(0, n);
  }

  // ===========================================================================
  // Fire -> wind-up -> strike
  // ===========================================================================
  /** The keeper is ours from here: on his line (or where he rushed out to), scripted until the hand-back. */
  _prepKeeper() {
    const s = this.shooter;
    const D = this.D;
    const gk = this.gk;
    gk.scripted = true;
    gk.diveTimer = 0;
    gk.gkDownTimer = 0;
    gk.gkDiveKind = null;
    gk.gkPose = 'set';
    gk.animState = 'idle';
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
    gk.yaw = yawFromDir(-D, 0, gk.yaw);
    // keeper on his line: hold the line; keeper rushing out: the ball meets him where he stands
    // (worked out along the shot axis, u = D · x, so the goal line is at u = HL in both halves)
    const gu = D * gk.pos.x;
    const rushed = gu < HL - 2.5;
    this.gkX =
      D *
      (rushed
        ? clamp(gu, Math.min(D * s.pos.x + 3.2, HL - 0.75), HL - 0.75)
        : clamp(gu, HL - 1.6, HL - 0.75));
    this.gkZ0 = rushed ? clamp(gk.pos.z, -6, 6) : 0;
    // a keeper smothering at the shooter's feet is reset to a stance a few metres out (hidden by the camera cut)
    if (rushed) gk.pos.x = this.gkX;
  }

  _fire() {
    const e = this.engine;
    const s = this.shooter;
    const shown = this._sway ? { ...this._shownAim() } : { y: this.aim.y, z: this.aim.z };
    this.phase = 'windup';
    this.t = 0;
    this.target = { y: shown.y, z: shown.z };
    this.hud.hideAim();
    this.hud.title(false);
    this.hud.cine(true);
    this.fx.showReticle(false);
    s.yaw = yawFromDir(this.GX - s.pos.x, this.target.z - s.pos.z, s.yaw);
    this.camSide = this._cameraSide(s);
    const D = this.D;

    this._prepKeeper();
    const gk = this.gk;
    if (this._fk) {
      // SUPER RZUT WOLNY: its own outcome, run-up and wall (superFreeKick.js)
      fkFire(this);
      return;
    }
    this._hideOccluders(s);

    // the look of this one (red only): classic wind-up, keepy-ups + leap, or a one-two and a volley;
    // the 3rd of the match: the LEGENDA (he becomes Kmiecik first, then the atomic volley)
    if (this.team === 'red') this.superCount += 1;
    const v = this.shooterVisual;
    this.legend =
      this.team === 'red' && !this._legendsOff && (this._forcedLegend || this.superCount === LEGEND.AT) && Boolean(v?.figure) && !isLegendVisual(v);
    this._forcedLegend = false;
    const chosen = this._choice ? this._choice.list[this._choice.idx] : null;
    const chosenLegend = this._choice?.legend ? chosen : null;
    this._choice = null;
    // skill and risk (superShotRisk.js): where the reticle was at the release decides; the LEGENDA keeps its own QTEs
    this._risk = null;
    if (this.team === 'red' && !this.legend) {
      const sho = s.stats?.sho;
      const pt = releasePoint(shown, sho);
      this._riskOdds = riskOdds(pt, { sho, gk: gk.stats?.gk });
      this._risk = this._forcedRisk || riskOutcome(pt, { sho, gk: gk.stats?.gk });
      this.target = riskTarget(this._risk, pt);
      // the save / miss plays through the atomic volley's no-goal flow (the juggle merges it with its ring)
      this._atomOut = this._risk;
    }
    if (this.legend) {
      // the ATOMOWE UDERZENIE or the RAJD LEGENDY (needs somebody to beat): the player's pick
      const want = chosenLegend || this._forcedLegendKind || (Math.random() < RAJD_CHANCE ? 'rajd' : 'atom');
      this._forcedLegendKind = null;
      this._rajdPlan = null;
      if (want === 'rajd') {
        const lay = legendRunLayout({
          p0: s.pos,
          D,
          aimZ: this.target.z,
          opponents: rajdOpponents(e.players, this.team),
          seed: Math.floor(Math.random() * 1e9),
        });
        if (lay) this._rajdPlan = legendRunPlan(lay);
      }
      this.legendKind = this._rajdPlan ? 'rajd' : 'atom';
      this.variant = this._rajdPlan ? 'rajd' : 'juggle';
      if (!this._rajdPlan) this._lastVariant = 'juggle';
      this._legendStart();
    } else {
      const pickable = chosen && !chosenLegend && variantKinds(e.players, s, D).includes(chosen);
      if (pickable) this._lastVariant = chosen;
      this.variant = this.team !== 'red' ? 'classic' : pickable ? chosen : pickVariant(this);
      if (this.variant !== 'classic') startVariant(this);
    }

    this.sfx.setHeartbeat(false);
    this.sfx.setMuffle(0.55, 0.2);
    if (!(this.legend && this._dragonOn)) this.sfx.chargeUp(this.legend ? LT.SWAP_AT : this.variant === 'classic' ? T.WINDUP_SEC + T.STRIKE_SEC : this.variant === 'juggle' ? ATOM_SWEET : variantDuration(this.variant));
    this.world.postfx?.setGrade({ saturation: 0.55, tint: [1.12, 0.9, 0.94] }, { rate: 4 });
    e.rumble?.({ duration: 900, strong: 0.15, weak: 0.45 });
    e.input.consumeActions();
  }

  // ===========================================================================
  // LEGENDA (game/legendPaths.js, scene/legendLook.js)
  // ===========================================================================
  _legendStart() {
    this.phase = 'legend';
    this.t = 0;
    this._legendMorph = startLegendMorph(this.shooterVisual, this.world.playerFactory, this._kuba ? 'kuba' : 'kmiecik');
    this._legendStage = 0;
    this._legendCut = -1;
    this._legendHidCut = -1;
    const fx = this.fx;
    this._legendFrom = { pos: fx.basePos.clone(), look: fx.baseLook.clone(), fov: fx.baseFov };
    // first the dragon on the roof (its roar and fire), then the cut back to him: the intro as before
    this._dragonOn = Boolean(legendDragonFor(this.world)?.start(this.sfx));
    this._dragonSec = this._dragonOn ? LT.DRAGON_SEC : 0;
    if (this._dragonOn) {
      this._legendFrom = null;
      this.world.postfx?.pulse('cut', 0.7);
    }
    const plan = this._rajdPlan;
    if (plan) {
      // the run needs the room: a flash cut, and he stands deep with the ball where it will start
      const s = this.shooter;
      s.pos.x = plan.D * plan.uS;
      s.pos.z = plan.zS;
      s.vel.x = 0;
      s.vel.z = 0;
      s.yaw = yawFromDir(this.GX - s.pos.x, this.target.z - s.pos.z, s.yaw);
      this._holdBall();
      this.camSide = this._cameraSide(s);
      this._legendFrom = null;
      this.world.hideReferee = true;
      this.world.postfx?.pulse('cut', 0.9);
      this.hud.flash(0.6);
    }
    this._hideNear(this.shooter, 4.6);
    this.hud.theme?.({ word: this._kuba ? KUBA.word : LEGEND.word, sub: this._kuba ? KUBA.name : LEGEND.name });
  }

  /** One real-time frame of the intro (preUpdate): the print, the flash, the title, then the keepy-ups. */
  _legendStep() {
    if (this._dragonOn) {
      if (this.t < this._dragonSec) return; // the dragon on the roof (update(): its frame; the camera)
      this._dragonOn = false;
      legendDragonFor(this.world)?.stop();
      this.world.postfx?.pulse('cut', 0.6);
      this.sfx.chargeUp(LT.SWAP_AT);
    }
    const t = this.t - this._dragonSec; // the intro's clock starts at the cut back to him
    const s = this.shooter;
    const m = this._legendMorph;
    const chest = this._v3 || (this._v3 = new THREE.Vector3());
    chest.set(s.pos.x, 1.45, s.pos.z);
    this.fx.setGather(t < LT.SWAP_AT ? smooth(0.1, LT.SWAP_AT - 0.2, t) : 0, chest);
    if (this._legendStage === 0 && t >= LT.WIPE_AT) {
      this._legendStage = 1;
      this.sfx.whoosh(LT.WIPE_SEC + 0.2, { from: 500, to: 4200, vol: 0.2, q: 2.2 });
    }
    if (this._legendStage === 1) {
      m?.wipe((t - LT.WIPE_AT) / LT.WIPE_SEC);
      if (t >= LT.SWAP_AT) {
        this._legendStage = 2;
        m?.swap();
        this.hud.flash(1);
        this.world.postfx?.pulse('flash', 1.6);
        this.fx.ring(chest, this._v.set(0, 1, 0), { from: 0.4, to: 6, dur: 0.8, color: LEGEND_GOLD });
        this.fx.ring(this._v2.set(s.pos.x, 0.06, s.pos.z), this._v.set(0, 1, 0), { from: 0.6, to: 11, dur: 1.1, color: LEGEND_ORANGE, delay: 0.06 });
        this.fx.shake(0.35);
        this.sfx.impact();
        this.matchAudio?.playCheer?.();
        this.engine.rumble?.({ duration: 600, strong: 0.8, weak: 0.8 });
      }
    }
    if (this._legendStage === 2 && t >= LT.TITLE_AT) {
      this._legendStage = 3;
      this.hud.title(true);
    }
    if (this._legendStage === 3 && t >= LT.TITLE_OFF) {
      this._legendStage = 4;
      this.hud.title(false);
    }
    if (t >= LT.INTRO_SEC && this._rajdPlan) {
      m?.finish();
      this._rajdStart();
    } else if (t >= LT.INTRO_SEC) {
      m?.finish();
      this.world.postfx?.pulse('cut', 0.6);
      this._hideOccluders(s); // the side-on keepy-up camera's own
      startVariant(this); // phase 'juggle', t = 0
      this.hud.theme?.({ word: tr('Atomowe uderzenie!'), sub: LEGEND.name }); // (tr: a local "t" is the clock here)
      this.sfx.chargeUp(ATOM_SWEET);
    }
  }

  // ===========================================================================
  // RAJD LEGENDY (game/legendRun.js, scene/legendRunFx.js)
  // ===========================================================================
  _rajdStart() {
    const plan = this._rajdPlan;
    const e = this.engine;
    const s = this.shooter;
    const b = e.ball;
    this.phase = 'rajd';
    this.t = 0;
    this._rajdStage = 0;
    this._rajdShot = -1;
    this._rajdTouch = 0;
    this._rajdRate = 1;
    this._rajdTau = 0;
    this._rajdLast = null;
    this.world.postfx?.pulse('cut', 0.6);
    // the ball leaves his feet: free (no pickups, no keeper) and placed by us until the strike
    s.hasBall = false;
    s.airY = 0;
    b.ownerId = null;
    b.superShot = true;
    b.pickupCooldown = 9;
    // the defenders are ours until the camera hands back
    this._rajdDefs = [];
    for (const d of plan.defs) {
      const p = e.players.find((x) => x.id === d.id);
      if (!p) continue;
      p.scripted = true;
      p.hasBall = false;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.animState = 'idle';
      this._rajdDefs.push(p);
    }
    const k = this._kuba;
    if (k) {
      // the one who will bring him down: waits by their box, then the slide (kubaRun.js)
      const f = e.players.find((x) => x.id === k.foulerId) || null;
      k.fouler = f;
      if (f) {
        f.scripted = true;
        f.hasBall = false;
        f.vel.x = 0;
        f.vel.z = 0;
        f.speed = 0;
        f.animState = 'idle';
        const fv = this.world.playerById?.get(f.id) || null;
        k.fv = fv;
        if (fv) {
          k.foulerPose = (vv) => this._poseKubaFouler(vv);
          fv.poseOverride = k.foulerPose;
          fv.root.visible = true;
        }
      }
    }
    this._hideRajdPath();
    this.rajdFx.start(plan, (id) => this.world.playerById?.get(id) || null);
    this.hud.theme?.({ word: k ? KUBA.rajd : RAJD.word, sub: k ? KUBA.name : LEGEND.name });
    this.hud.title(true);
    this.matchAudio?.playCheer?.();
    this.sfx.whoosh(0.8, { from: 300, to: 2200, vol: 0.2 });
    if (k) {
      // Kuba's run is his own: every trick clean, nothing to press (his one press is the free kick's)
      setLegendRunResults(plan, plan.defs.map(() => 1));
      this._rajdJudge = null;
    } else {
      // the arrows: one per defender (game/superQte.js)
      setLegendRunResults(plan, plan.defs.map(() => null));
      this._rajdJudge = new RajdJudge(plan, { grace: RAJD_QTE.GRACE, auto: this._autoRajd });
      const info = e.getGamepadInfo?.();
      this.qteHud?.showDirs(plan.defs.length, e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    }
    this._rajdPlace();
  }

  /** The run's arrows (preUpdate, real time t of the run): read the push, decide, show it. */
  _rajdQte(t) {
    const j = this._rajdJudge;
    const plan = this._rajdPlan;
    if (!j || !plan) return;
    const e = this.engine;
    const input = e.input;
    const dir = screenDir(input.getMoveVector(), input.screenBasis);
    const i = j.step(t, dir);
    if (i >= 0) {
      const ok = j.res[i] === 1;
      setLegendRunResults(plan, j.res);
      this.qteHud?.result(i, ok);
      if (ok) {
        this.sfx.whoosh(0.3, { from: 900, to: 4200, vol: 0.14 });
        e.rumble?.({ duration: 90, strong: 0.15, weak: 0.4 });
      } else {
        this.matchAudio?.playOoh?.();
        e.rumble?.({ duration: 260, strong: 0.6, weak: 0.3 });
      }
    }
    const cur = j.current(t);
    const d = cur >= 0 ? plan.defs[cur] : null;
    const info = e.getGamepadInfo?.();
    this.qteHud?.setDevice(input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.qteHud?.prompt(d ? d.dir : null, d ? 1 - (t - d.qOpen) / Math.max(0.1, d.qClose - d.qOpen) : 0);
  }

  /** Team-mates in his way (and any spare opponents) step out of the film. */
  _hideRajdPath() {
    this._showOccluders();
    this._hidden = [];
    const plan = this._rajdPlan;
    const map = this.world.playerById;
    const ids = new Set(plan.defs.map((d) => d.id));
    if (plan.foul) ids.add(plan.foul.id);
    for (const p of this.engine.players) {
      if (p === this.shooter || p === this.gk || ids.has(p.id)) continue;
      const u = p.pos.x * plan.D;
      const zc = legendRunLineZ(plan, u);
      if (u < plan.uS - 6 || u > plan.uF + 3 || Math.abs(p.pos.z - zc) > 7.5) continue;
      const v = map?.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  /** One real-time frame of the run (preUpdate): everybody where the plan says, the strike at its end. */
  _rajdStep() {
    const plan = this._rajdPlan;
    const t = this.t;
    if (this._kuba && plan.foul && t >= plan.foul.t - KUBA_FOUL.LEAD) {
      this._kubaFoulStart(); // the slide on its way: the foul's own film
      return;
    }
    if (t >= plan.strikeAt) {
      this._rajdStrike();
      return;
    }
    const tau = storyAt(plan, t);
    const d = Math.max(this._realDt, 1e-3);
    // the story clock's pace: the effects slow down round the beats with everything else
    this._rajdRate = t < plan.runEnd ? clamp((tau - this._rajdTau) / d, 0.1, 1) : 0.6;
    this._rajdTau = tau;
    this._rajdQte(t);
    if (this._rajdStage === 0 && t >= 1.15) {
      this._rajdStage = 1;
      this.hud.title(false);
    }
    // a touch of the ball every few strides
    const touch = Math.floor(tau / RJ.TOUCH);
    if (t < plan.runEnd - 0.3 && touch !== this._rajdTouch) {
      this._rajdTouch = touch;
      this.matchAudio?.playKick?.(0.14);
    }
    if (this._rajdStage === 1 && t >= plan.runEnd) {
      // the plant at the edge of the box: the big wind-up
      this._rajdStage = 2;
      this.sfx.chargeUp(plan.strikeAt - plan.runEnd);
      this.sfx.whoosh(RJ.WIND_SEC, { from: 200, to: 1600, vol: 0.18 });
      this.engine.rumble?.({ duration: 900, strong: 0.3, weak: 0.6 });
    }
    this.fx.setGather(smooth(plan.runEnd, plan.strikeAt, t), this._ballPos());
    this._rajdPlace();
  }

  _rajdPlace(t = this.t) {
    const plan = this._rajdPlan;
    const s = this.shooter;
    const b = this.engine.ball;
    const fr = legendRunFrame(plan, t);
    if (this._kuba && plan.foul) this._placeKubaFouler(t - plan.foul.t);
    this._rajdFrame = fr;
    s.pos.x = fr.shooter.x;
    s.pos.z = fr.shooter.z;
    s.airY = fr.shooter.airY;
    s.yaw = yawFromDir(fr.shooter.face.x, fr.shooter.face.z, s.yaw);
    s.vel.x = 0;
    s.vel.z = 0;
    s.speed = 0;
    s.stealImmuneTimer = 9;
    for (const df of fr.defs) {
      const p = this._rajdDefs.find((x) => x.id === df.id);
      if (!p) continue;
      p.pos.x = df.x;
      p.pos.z = df.z;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.yaw = yawFromDir(df.face.x, df.face.z, p.yaw);
    }
    // ball velocity = the scripted path's (spin / trail look right; the slowed engine barely moves it)
    const { x: bx, y: by, z: bz } = fr.ball;
    const rd = Math.max(this._realDt || 1 / 60, 1 / 240);
    const last = this._rajdLast;
    if (last) {
      b.vel.x = (bx - last.x) / rd;
      b.vel.y = (by - last.y) / rd;
      b.vel.z = (bz - last.z) / rd;
    }
    this._rajdLast = { x: bx, y: by, z: bz };
    b.pos.x = bx;
    b.pos.y = by;
    b.pos.z = bz;
    b.ownerId = null;
  }

  /** The bomb from the edge of the box: the strike plus the atomic rings, a bigger flash, the crowd. */
  _rajdStrike() {
    const b = this.engine.ball;
    const s = this.shooter;
    this.rajdFx.unocclude();
    // the finale the arrows earned (legendRun.js RAJD_FINALE): freeze length and how big the bang is
    this._rajdJudge?.closeAll();
    if (this._rajdJudge) setLegendRunResults(this._rajdPlan, this._rajdJudge.res);
    const fin = legendRunFinale(this._rajdPlan);
    this._rajdFinale = fin;
    this.qteHud?.hideDirs();
    this._launch({ x: b.pos.x, y: BALL_RADIUS, z: b.pos.z });
    this.phase = 'freeze';
    this.t = 0;
    this.hud.theme?.({ word: LEGEND.word, sub: LEGEND.name });
    this.hud.title(true, LEGEND.name);
    if (fin.tier === 'perfect') this.qteHud?.banner(fin.word, 'gold');
    const k = fin.fx;
    const dir = this._v2.set(b.vel.x, b.vel.y, b.vel.z).normalize();
    const up = this._v3 || (this._v3 = new THREE.Vector3());
    up.set(0, 1, 0);
    this.fx.ring(this._ballPos(), dir, { from: 0.5, to: 10 * k, dur: 0.9, color: LEGEND_GOLD, delay: 0.04 });
    this.fx.ring(this._v.set(s.pos.x, 0.06, s.pos.z), up, { from: 1, to: 17 * k, dur: 1.2, color: LEGEND_ORANGE, delay: 0.08 });
    if (fin.tier !== 'weak') this.fx.ring(this._v.set(s.pos.x, 0.07, s.pos.z), up, { from: 0.5, to: 24 * k, dur: 1.5, color: LEGEND_WHITE, delay: 0.16 });
    if (fin.tier === 'perfect') {
      // the flourish: a second gold shock wave round the ball and one more wide white one on the grass
      this.fx.ring(this._ballPos(), dir, { from: 0.3, to: 14, dur: 1.2, color: LEGEND_WHITE, delay: 0.22 });
      this.fx.ring(this._v.set(s.pos.x, 0.08, s.pos.z), up, { from: 0.5, to: 34, dur: 1.9, color: LEGEND_GOLD, delay: 0.3 });
    }
    this.fx.shake(1.1 * k);
    this.world.postfx?.pulse('flash', 2.2 * k);
    this.sfx.whoosh(1.8, { from: 110, to: 900, vol: 0.42 * Math.min(1, k), delay: 0.05 });
    this.matchAudio?.playShotImpact?.(Math.min(1, k));
    this.matchAudio?.playCheer?.();
    this.engine.rumble?.({ duration: Math.round(900 * k), strong: Math.min(1, k), weak: 1 });
  }

  /** The LEGENDA's freeze-frame length multiplier (the rajd's finale; 1 otherwise). */
  _freezeMult() {
    return this.legend && this.variant === 'rajd' && this._rajdFinale ? this._rajdFinale.freeze : 1;
  }

  /** The camera hands back / kickoff: the beaten defenders are players again. */
  _rajdRelease() {
    this.world.hideReferee = false;
    for (const p of this._rajdDefs || []) p.scripted = false;
    this._rajdDefs = null;
    const k = this._kuba;
    if (k?.fouler) k.fouler.scripted = false;
    if (k?.fv && k.fv.poseOverride === k.foulerPose) k.fv.poseOverride = null;
  }

  /** The freeze-frame from three cameras: every cut re-fires the strike's rings / flash / bang. */
  _legendFreezeStep() {
    const cut = legendCut(this.t / this._freezeMult());
    if (cut === this._legendCut) return;
    this._legendCut = cut;
    if (cut === 0) return; // the strike itself just fired them
    const b = this._ballPos();
    const bv = this.engine.ball.vel;
    const dir = this._v2.set(bv.x, bv.y, bv.z).normalize();
    this.world.postfx?.pulse('cut', 0.7);
    this.world.postfx?.pulse('flash', 0.35);
    this.hud.flash(0.3);
    this.fx.ring(b, dir, { from: 0.5, to: 8, dur: 0.7, color: LEGEND_GOLD });
    const up = this._v3 || (this._v3 = new THREE.Vector3());
    this.fx.ring(this._v.set(this.shooter.pos.x, 0.06, this.shooter.pos.z), up.set(0, 1, 0), { from: 1, to: 13, dur: 0.8, color: LEGEND_ORANGE });
    this.fx.shake(0.6);
    this.sfx.impact();
    this.engine.rumble?.({ duration: 300, strong: 0.9, weak: 0.9 });
  }

  /** Anyone standing right in front of a camera at pos looking at look (not the shooter / keeper). */
  _hideFromCamera(pos, look) {
    this._showOccluders();
    this._hidden = [];
    const map = this.world.playerById;
    const vx = look.x - pos.x;
    const vz = look.z - pos.z;
    const vl = Math.hypot(vx, vz) || 1;
    for (const p of this.engine.players) {
      if (p === this.shooter || p === this.gk) continue;
      const dx = p.pos.x - pos.x;
      const dz = p.pos.z - pos.z;
      const along = (dx * vx + dz * vz) / vl;
      const across = Math.abs((dx * -vz + dz * vx) / vl);
      if (!(along > -1.5 && along < 4.5 && across < 1.6 + along * 0.3)) continue;
      const v = map?.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  /** The close intro cameras circle him: anyone within r of him is hidden until the keepy-ups. */
  _hideNear(s, r) {
    this._showOccluders();
    this._hidden = [];
    const map = this.world.playerById;
    for (const p of this.engine.players) {
      if (p === s || Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z) > r) continue;
      const v = map?.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  _holdBall() {
    if (this._fk) {
      fkBallSpot(this);
      return;
    }
    const s = this.shooter;
    const b = this.engine.ball;
    s.vel.x = 0;
    s.vel.z = 0;
    s.speed = 0;
    s.stealImmuneTimer = 9;
    if (b.ownerId === s.id) {
      const from = this._ballFrom(this._v2);
      b.pos.x = from.x;
      b.pos.z = from.z;
      b.pos.y = BALL_RADIUS;
      b.vel.x = 0;
      b.vel.y = 0;
      b.vel.z = 0;
    }
  }

  /** The strike. fromAir: where a variant meets the ball in the air (default: off the grass at his feet). */
  _launch(fromAir = null) {
    const e = this.engine;
    const s = this.shooter;
    const b = e.ball;
    const from = fromAir ? { x: fromAir.x, y: Math.max(BALL_RADIUS, fromAir.y), z: fromAir.z } : this._ballFrom({ x: 0, y: 0, z: 0 });
    if (!fromAir) from.y = BALL_RADIUS;
    const sol = this._solve(from, this.target.y, this.target.z);
    s.hasBall = false;
    s.gkHoldTimer = 0;
    launchBall(b, s, sol.vx, sol.vy, sol.vz, { isShot: true, pickupCooldown: 0.6, curve: sol.curve, shotPower: 1 });
    b.pos.x = from.x;
    b.pos.y = from.y;
    b.pos.z = from.z;
    b.superShot = true;
    s.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    s.animState = 'kick';
    e.stats.shots[this.team] += 1;
    if (!isSuperMiss(this._atomOut)) e.stats.onTarget[this.team] += 1;
    e._emitEvent?.({ type: 'shot', kind: 'super', team: this.team, power: 1, playerId: s.id, pos: { ...s.pos } });
    e.rumble?.({ duration: 520, strong: 1, weak: 1 });

    // keeper plan: where the ball passes his plane -> dive so the gloves meet it
    const gk = this.gk;
    const c = predictBallCrossing(b, this.gkX, 3.0) || { t: sol.t * 0.95, y: this.target.y, z: this.target.z };
    const dir = Math.sign(c.z - gk.pos.z) || Math.sign(this.target.z) || 1;
    const lift = clamp(c.y - 1.55, 0, 1.15);
    const cosT = clamp((c.y - 0.25 - lift) / GK_TUNING.BODY_REACH, 0.06, 0.94);
    const theta = Math.acos(cosT);
    const reach = Math.sin(theta) * GK_TUNING.BODY_REACH * 0.9;
    this.plan = {
      t: 0,
      tContact: c.t,
      contactY: c.y,
      contactZ: c.z,
      dir,
      lift,
      theta,
      z0: gk.pos.z,
      zk: clamp(c.z - dir * reach, -PITCH.GOAL_HALF_WIDTH + 0.3, PITCH.GOAL_HALF_WIDTH - 0.3),
      diveStart: Math.max(0, c.t - T.DIVE_LEAD),
      diving: false,
      x0: from.x,
    };

    // FX
    const dir3 = this._v.set(sol.vx, 0, sol.vz).normalize();
    const ballPos = this._ball.set(from.x, from.y, from.z);
    this.fx.setGather(0);
    this.fx.impact(ballPos, dir3);
    this.fx.startTrail(ballPos);
    this.fx.setIgnite(1.0);
    this.hud.flash(1);
    this.hud.title(true);
    const pf = this.world.postfx;
    pf?.pulse('flash', 1.3);
    pf?.setGrade({ saturation: 1.35, tint: [1.05, 1.0, 1.08] }, { rate: 3 });
    this.sfx.setMuffle(0, 0.03);
    this.sfx.impact();
    this.matchAudio?.playOoh?.();
    this.sfx.whoosh(1.4, { from: 3200, to: 500, vol: 0.32, delay: 0.25 });
  }

  // ===========================================================================
  // Flight / keeper
  // ===========================================================================
  _scriptKeeper(simDt) {
    const gk = this.gk;
    if (!gk || this.contacted) return;
    gk.pos.x += (this.gkX - gk.pos.x) * Math.min(1, simDt * 12);
    gk.pos.y = 0;
    gk.vel.x = 0;
    const plan = this.plan;
    if (!plan) {
      gk.gkPose = 'set';
      gk.vel.z = 0;
      return;
    }
    plan.t += simDt;
    if (!plan.diving && plan.t >= plan.diveStart) {
      plan.diving = true;
      plan.z0 = gk.pos.z;
      gk.diveTimer = 3;
      gk.diveDir = plan.dir;
      gk.gkDiveKind = 'dive';
      gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
      gk.gkPose = 'dive';
      gk.animState = 'dive';
      gk.gkDiveTheta = plan.theta;
      gk.gkDiveLift = plan.lift;
      gk.gkDiveElapsed = 0;
    }
    if (plan.diving) {
      gk.gkDiveElapsed += simDt;
      const k = clamp((plan.t - plan.diveStart) / Math.max(0.05, plan.tContact - plan.diveStart), 0, 1);
      const nz = lerp(plan.z0, plan.zk, easeOut(k));
      gk.vel.z = simDt > 0 ? (nz - gk.pos.z) / simDt : 0;
      gk.pos.z = nz;
      gk.diveTimer = 3;
    }
  }

  _contact() {
    const e = this.engine;
    const gk = this.gk;
    const b = e.ball;
    this.contacted = true;
    this.contactT = 0;
    // sometimes his head goes with the arms (superShotFx.popHead)
    const head = this._forcedHead ?? Math.random() < HEAD_POP_P;
    this._forcedHead = null;
    if (this.gkVisual) this.fx.breakArms(this.gkVisual, b.vel, { head });
    b.vel.x *= 0.95;
    b.vel.z *= 0.95;
    gk.diveTimer = 0;
    gk.gkDiveKind = null;
    gk.gkPose = null;
    gk.animState = 'idle';
    gk.vel.x = 0;
    gk.vel.z = 0;
    const v = this.gkVisual;
    this.knock = {
      t: 0,
      vx: 7.5 * this.D, // knocked back into his net
      vy: 6.5,
      vz: b.vel.z * 0.12 + (this.plan?.dir || 1) * 1.8,
      y: 0,
      roll0: v?.curBodyRoll || 0,
      yaw0: v?.curYaw ?? (this.D > 0 ? -Math.PI / 2 : Math.PI / 2),
      spin: (this.plan?.dir || 1) * 11,
    };
    if (v) this._installKeeperPose(v);
    this.sfx.crunch();
    this.fx.shake(0.4);
    this.hud.flash(0.45);
    this.world.postfx?.pulse('hit', 1.4);
    e.rumble?.({ duration: 300, strong: 0.9, weak: 0.7 });
  }

  _installKeeperPose(v) {
    const mine = (vv, step) => this._poseKeeper(vv, step);
    this._gkPoseFn = mine;
    v.poseOverride = mine;
  }

  /** Celebrations replace every visual's poseOverride: chain ours after theirs. */
  _keepKeeperPose() {
    const v = this.gkVisual;
    if (!v || !this.knock || !this._gkPoseFn) return;
    const cur = v.poseOverride;
    if (cur === this._gkPoseFn || cur?._ssChained) return;
    const other = cur;
    const mine = this._gkPoseFn;
    const chained = (vv, step) => {
      other?.(vv, step);
      mine(vv, step);
    };
    chained._ssChained = true;
    v.poseOverride = chained;
  }

  _knockStep(simDt) {
    const k = this.knock;
    const gk = this.gk;
    if (!k || !gk || simDt <= 0) return;
    k.t += simDt;
    if (k.y > 0 || k.vy > 0) {
      k.vy += GRAVITY * simDt;
      k.y = Math.max(0, k.y + k.vy * simDt);
      if (k.y === 0) {
        k.vy = 0;
        k.vx *= 0.35;
        k.vz *= 0.35;
      }
    } else {
      const f = Math.exp(-6 * simDt);
      k.vx *= f;
      k.vz *= f;
    }
    gk.pos.x = this.D * Math.min(HL + PITCH.GOAL_DEPTH - 0.7, this.D * (gk.pos.x + k.vx * simDt));
    gk.pos.z = clamp(gk.pos.z + k.vz * simDt, -PITCH.GOAL_HALF_WIDTH + 0.6, PITCH.GOAL_HALF_WIDTH - 0.6);
    gk.pos.y = k.y;
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
  }

  _poseKeeper(v) {
    if (this.knock) poseKeeperKnock(v, this.knock, this.knock.t);
  }

  _poseShooter(v) {
    const ph = this.phase;
    const t = this.t;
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
    if (ph === 'kfoul') {
      this._poseKubaFall(v);
      return;
    }
    if (ph === 'aim' || ph === 'kset') {
      const k = smooth(0, 0.7, t);
      legR = 0.35 * k;
      armL = -0.45 * k;
      armR = 0.2 * k;
      spreadL = 0.1 + 0.35 * k;
      spreadR = -0.1 - 0.25 * k;
      twist = 0.12 * k;
      pitch = -0.05 * k;
    } else if (ph === 'windup') {
      const k = easeInOut(t / T.WINDUP_SEC);
      const tremble = Math.sin(this.fx.time * 70) * 0.025 * k;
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
    } else if (ph === 'strike') {
      ({ legR, legL, armL, armR, spreadL, spreadR, twist, pitch, roll, lift } = strikeLimbs(t / T.STRIKE_SEC));
    } else if (ph === 'fkrun') {
      ({ legR, legL, armL, armR, spreadL, spreadR, twist, pitch, roll, lift } = fkPose(this));
    } else if (ph === 'rajd') {
      this._poseRajdShooter(v);
      return;
    } else if (ph === 'legend') {
      ({ legR, legL, armL, armR, spreadL, spreadR, twist, pitch, roll, lift } = legendIntroLimbs(Math.max(0, t - (this._dragonSec || 0)), this.fx.time));
    } else if (ph === 'juggle' || ph === 'one2') {
      const o = poseVariant(this);
      if (o) ({ legR, legL, armL, armR, spreadL, spreadR, twist, pitch, roll, lift } = o);
    } else {
      // follow-through held through the freeze-frame, relaxing during the flight
      const r = ph === 'freeze' ? 0 : smooth(0, 1.2, this.flightReal || 0);
      ({ legR, legL, armL, armR, spreadL, spreadR, twist, pitch, roll, lift } = followThroughLimbs(r));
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
    if (v.nodes.legL) v.nodes.legL.rotation.x = legL * sign;
    if (v.nodes.legR) v.nodes.legR.rotation.x = legR * sign;
    if (v.nodes.armL) {
      v.nodes.armL.rotation.x = armL * sign;
      v.nodes.armL.rotation.z = spreadL * sign;
    }
    if (v.nodes.armR) {
      v.nodes.armR.rotation.x = armR * sign;
      v.nodes.armR.rotation.z = spreadR * sign;
    }
    v.bodyPivot.rotation.x = pitch;
    v.bodyPivot.rotation.z = roll;
    v.bodyPivot.rotation.y = twist;
    v.bodyPivot.position.y = lift;
    // face the shot in real time (the sync smoothing runs in slow motion)
    const want = this.shooter?.yaw ?? v.curYaw;
    v.curYaw += wrap(want - v.curYaw) * (1 - Math.exp(-12 * this._realDt));
    v.yawGroup.rotation.y = v.curYaw;
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
    // variants move him in real time (run-up, leap): pin the root, the renderer's smoothing runs slowed
    const s = this.shooter;
    if (s && this.variant && this.variant !== 'classic') v.root.position.set(s.pos.x, s.airY || 0, s.pos.z);
  }

  /** The run: the full Klocuch pose (knees, elbows), the facing exact (the ruletka turns him right round). */
  _poseRajdShooter(v, t = this.t) {
    const s = this.shooter;
    applyRajdPose(v, legendRunLimbs(this._rajdPlan, t, this.fx.time));
    v.curYaw = s.yaw;
    v.yawGroup.rotation.y = s.yaw;
    v.root.position.set(s.pos.x, s.airY || 0, s.pos.z);
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }

  /** Side-on wind-up shot: temporarily hide anyone standing between that camera and the shooter. */
  _hideOccluders(s) {
    this._showOccluders();
    const map = this.world.playerById;
    if (!map) return;
    const L = this.camSide;
    const fl = Math.hypot(this.GX - s.pos.x, this.target.z - s.pos.z) || 1;
    const cx = s.pos.x + L.x * 6.8 + ((this.GX - s.pos.x) / fl) * 1.2;
    const cz = s.pos.z + L.z * 6.8 + ((this.target.z - s.pos.z) / fl) * 1.2;
    const vx = s.pos.x - cx;
    const vz = s.pos.z - cz;
    const vv = vx * vx + vz * vz || 1;
    this._hidden = [];
    for (const p of this.engine.players) {
      if (p === s || this._fk?.wallSet.has(p.id)) continue;
      const t = clamp(((p.pos.x - cx) * vx + (p.pos.z - cz) * vz) / vv, 0, 1);
      if (t > 0.8) continue; // level with / behind the shooter: stays in frame naturally
      // anyone inside the (wide, letterboxed) view cone in front of the shooter
      const d = Math.hypot(cx + vx * t - p.pos.x, cz + vz * t - p.pos.z);
      if (d > 0.7 + 0.85 * t * Math.sqrt(vv)) continue;
      const v = map.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  /** Ball-chase camera: hide team-mates / opponents in the corridor it flies through (until the cut). */
  _hideChaseOccluders() {
    this._showOccluders();
    const map = this.world.playerById;
    const b = this.engine.ball;
    const h = Math.hypot(b.vel.x, b.vel.z);
    if (!map || h < 1) return;
    const vx = b.vel.x / h;
    const vz = b.vel.z / h;
    const L = this.camSide;
    const cx = b.pos.x - vx * 4.8 + L.x * 1.9;
    const cz = b.pos.z - vz * 4.8 + L.z * 1.9;
    const len = 4.8 + Math.max(0, (this.gkX - b.pos.x) * this.D) * T.CUT_TO_REVERSE;
    this._hidden = [];
    // (the juggler is still up in the air in front of this camera: he goes too)
    const hideShooter = this.variant === 'juggle';
    for (const p of this.engine.players) {
      if ((p === this.shooter && !hideShooter) || p === this.gk || this._fk?.wallSet.has(p.id)) continue;
      const u = (p.pos.x - cx) * vx + (p.pos.z - cz) * vz;
      if (u < -1 || u > len) continue;
      const d = Math.abs((p.pos.x - cx) * -vz + (p.pos.z - cz) * vx);
      if (d > 1.6) continue;
      const v = map.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  _showOccluders() {
    if (!this._hidden) return;
    for (const v of this._hidden) if (v.root) v.root.visible = true;
    this._hidden = null;
  }

  _releaseShooterPose() {
    releaseVariant(this);
    const v = this.shooterVisual;
    if (!v) return;
    if (v.poseOverride && !v.poseOverride._ssChained) v.poseOverride = null;
    v.bodyPivot.rotation.y = 0;
  }

  // ===========================================================================
  // Frame
  // ===========================================================================
  /** Before engine.update(dt * returned scale). */
  preUpdate(dt) {
    this._realDt = Math.min(Math.max(dt || 0, 0), 0.05);
    if (this.phase === 'idle') {
      this.timeScale = 1;
      return 1;
    }
    const e = this.engine;
    if (e.paused) return this.timeScale;
    if (PRE_GOAL.has(this.phase) && e.phase !== 'playing' && e.phase !== 'goal') {
      if (this.phase === 'flight' && this._atomOut && this._atomOut !== 'goal') {
        // the miss went out of play (wide / over / a parry round the post): its banner, then the restart's camera
        if (!this._atomEnd) this._atomStop(this._missText(this._atomOut));
        this._atomRelease();
        return 1;
      }
      this.cancel();
      return 1;
    }
    const d = this._realDt;
    this.t += d;
    let ts = 1;
    switch (this.phase) {
      case 'aim':
        this._holdBall();
        this._aimStep(d);
        ts = lerp(1, T.AIM_TIME_SCALE, smooth(0, T.AIM_RAMP, this.t));
        if (this.phase !== 'aim') ts = T.WINDUP_TIME_SCALE;
        break;
      case 'windup':
        this._holdBall();
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        this.fx.setGather(smooth(0, 0.3, this.t), this._ballPos());
        if (this.t >= T.WINDUP_SEC) {
          this.phase = 'strike';
          this.t = 0;
        }
        break;
      case 'strike':
        this._holdBall();
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        if (this.t >= T.STRIKE_SEC) {
          this._launch();
          if (this._fk) fkStrikeFx(this);
          this.phase = 'freeze';
          this.t = 0;
          ts = 0;
        }
        break;
      case 'legend':
        this._holdBall();
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        this._legendStep();
        break;
      case 'fkrun': {
        const acts = e.input.consumeActions();
        if (this._kuba?.qte) this._kubaQte(acts); // Kuba's one press (the ring)
        ts = fkStep(this);
        if (this.phase === 'strike') {
          ts = T.WINDUP_TIME_SCALE;
          if (this._kuba?.qte && !this._kuba.qte.grade) this._kubaResolve(null); // no press: late
        }
        break;
      }
      case 'kfoul':
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        this._kubaFoulStep();
        break;
      case 'kset':
        this._holdBall();
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        if (this.t >= KUBA_FK.SET_SEC) this._kubaFire();
        break;
      case 'rajd':
        e.input.consumeActions();
        ts = T.WINDUP_TIME_SCALE;
        this._rajdStep();
        if (this.phase === 'freeze') ts = 0; // the strike: the freeze-frame
        break;
      case 'juggle':
      case 'one2':
        ts = T.WINDUP_TIME_SCALE;
        stepVariant(this, e.input.consumeActions()); // (the atomic volley's timing press)
        if (this.phase === 'freeze') ts = 0; // met the ball: the freeze-frame
        break;
      case 'freeze':
        e.input.consumeActions();
        ts = 0;
        if (this.legend) this._legendFreezeStep();
        if (this.t >= (this.legend ? LT.FREEZE_SEC * this._freezeMult() : T.FREEZE_SEC)) {
          this.phase = 'flight';
          this.t = 0;
          this.flightReal = 0;
          this.flightSim = 0;
          this.cut = false;
          this.hud.title(false);
          this.fx.shake(0.45);
          this._hideChaseOccluders();
          ts = T.CHASE_TIME_SCALE;
        }
        break;
      case 'flight': {
        const acts = e.input.consumeActions();
        this.flightReal += d;
        if (this.variant && this.variant !== 'classic') variantFlight(this, d);
        ts = this._flightScale(d, acts);
        break;
      }
      case 'hold':
        e.input.consumeActions?.();
        ts = lerp(T.NET_TIME_SCALE, 0.85, smooth(0, T.HOLD_AFTER_GOAL, this.t));
        break;
      default:
        ts = this._extraScale(d);
    }
    const simDt = d * ts;
    if (BUILD_UP.has(this.phase) || this.phase === 'freeze' || this.phase === 'flight') {
      this._scriptKeeper(simDt);
    }
    if (this.phase === 'flight') this.flightSim += Math.min(simDt, MATCH_TIMINGS.MAX_DT);
    this.timeScale = ts;
    return ts;
  }

  /** Time scale during the ball flight (rivalSuperShot.js adds its save QTE here; acts = this frame's presses). */
  _flightScale(d) {
    const fkTs = this._fk ? fkFlightScale(this) : null; // the free kick's hit-stop / slow motion on the wall
    if (fkTs != null) return fkTs;
    if (!this.contacted) {
      const p = this._progress();
      return p < T.CUT_TO_REVERSE ? T.CHASE_TIME_SCALE : lerp(T.CHASE_TIME_SCALE, T.CONTACT_TIME_SCALE, smooth(T.CUT_TO_REVERSE, 1, p));
    }
    this.contactT += d;
    return this.contactT < T.CONTACT_FREEZE ? 0 : lerp(T.CONTACT_TIME_SCALE, T.NET_TIME_SCALE, smooth(T.CONTACT_FREEZE, T.CONTACT_FREEZE + 0.55, this.contactT));
  }

  /** Time scale of a subclass's own phases (the base class has none). */
  _extraScale() {
    return 1;
  }

  /** Per-frame logic of a subclass's own phases. */
  _extraUpdate() {}

  _progress() {
    const b = this.engine.ball;
    const plan = this.plan;
    if (!plan) return 0;
    const D = this.D;
    return clamp(((b.pos.x - plan.x0) * D) / Math.max(0.5, (this.gkX - plan.x0) * D), 0, 1.2);
  }

  _ballPos() {
    const b = this.engine.ball.pos;
    return this._ball.set(b.x, Math.max(BALL_RADIUS, b.y), b.z);
  }

  /** After engine.update(), before world.syncState(). dt = real frame time. */
  update(state, dt) {
    const d = Math.min(Math.max(dt || 0, 0), 0.05);
    if (this.phase === 'idle') {
      this._idleUpdate(state, d);
      return;
    }
    this._activeHud();
    const e = this.engine;
    const paused = e.paused;
    const simDt = paused ? 0 : d * this.timeScale;

    if (!paused) {
      if (this._fk) fkUpdate(this, d, simDt); // the wall, its heads, the ball through the net
      if (this.phase === 'flight' && this._atomOut && this._atomOut !== 'goal') {
        this._atomMissStep(d);
      } else if (this.phase === 'flight') {
        if (!this.contacted && this.plan && (e.ball.pos.x - this.gkX) * this.D >= -0.35) this._contact();
        if (this.phase !== 'flight') {
          // resolved by the contact (rival super shot: SUPER OBRONA)
        } else if (e.phase === 'goal') this._onGoal();
        else if (this.flightSim > (this.plan?.tContact ?? 0.5) + 0.8 && e.phase === 'playing') this._forceGoal();
      } else if (this.phase === 'hold') {
        if (this.t >= T.HOLD_AFTER_GOAL) this._release();
      } else if (this.phase === 'outro') {
        if (e.phase !== 'goal') {
          this._finish();
          return;
        }
      } else {
        this._extraUpdate(state, d, simDt);
      }
      if (this.phase === 'hold' || this.phase === 'outro') this._settleBallInNet();
      if (this.knock) {
        this._knockStep(simDt);
        this._keepKeeperPose();
      }
    }

    if (this.phase === 'idle') return; // the atomic volley stayed out: handed back already

    // the run's defenders / legs (they lie there through the shot; reattach() at the hand-back)
    if (this._dragonOn && !paused) legendDragonFor(this.world)?.update(d, this.t);
    if (this.rajdFx.active && !paused) {
      // (the foul's film before the contact: the run's own clock)
      const kf = this.phase === 'kfoul' && this._kuba?.fc < 0 ? this._rajdPlan.foul.t + this._kuba.fc : null;
      this.rajdFx.update(this.phase === 'rajd' ? this.t : kf ?? this.rajdFx.t + d, d);
    }
    this._updateCamera(d);
    if (this.phase === 'juggle') this._atomRingHud();
    if (this.phase === 'fkrun' && this._kuba?.qte) this._kubaRingHud();
    let fxScale = this.phase === 'freeze' ? (this.legend ? LT.FX_SCALE : 0.08) : this.phase === 'legend' ? 0.6 : Math.max(this.timeScale, 0.05);
    if (this.phase === 'rajd') fxScale = this._rajdRate;
    if (this.phase === 'kfoul') fxScale = this._kuba?.rate ?? 0.5;
    this.fx.update(d, paused ? 0 : d * fxScale, this._ballPos());
    this.sfx.update(d);
  }

  _idleUpdate(state, d) {
    this._kubaStep(state);
    if (this.phase !== 'idle') return; // Kuba started (his first frame comes from preUpdate)
    this._trackPossession(state);
    this._lastCtrl = this.engine.controlledId;
    const ready = this._ready(state);
    const fkOn = !ready && fkReady(this); // SUPER RZUT WOLNY on offer (superFreeKick.js)
    const info = ready || fkOn ? this.engine.getGamepadInfo?.() : null;
    this.world.superShotReady = Boolean(ready || fkOn);
    this.hud.setStars(this.stars, this.stars >= T.STARS);
    this.hud.setInZone(
      Boolean(ready || fkOn),
      this.engine.input?.lastInputSource || 'keyboard',
      Boolean(info?.isPlayStation),
      fkOn ? 'fk' : null
    );
    this.hud.setArmed(Boolean(ready && this.engine.chargingShot));
    if (this._fxLinger) {
      this.fx.update(d, d, null);
      this._fxLinger = Math.max(0, this._fxLinger - d);
    }
  }

  _activeHud() {
    if (this.team === 'red') {
      this.world.superShotReady = false;
      this.hud.setInZone(false);
    }
    this.hud.setStars(this.stars, false);
    this.hud.setArmed(false);
  }

  // ===========================================================================
  // ATOMOWE UDERZENIE timing (game/superQte.js; the ring itself: superShotVariants.js)
  // ===========================================================================
  /** The ring over the ball (screen px), while the juggle waits for the press. */
  _atomRingHud() {
    const q = this._var?.atom;
    const hud = this.qteHud;
    const cam = this.world.cameraController?.camera;
    if (!q?.shown || q.grade || !hud || !cam) return;
    const b = this.engine.ball.pos;
    const p = this._v.set(b.x, Math.max(BALL_RADIUS, b.y), b.z).project(cam);
    const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
    const W = rect?.width || window.innerWidth;
    const H = rect?.height || window.innerHeight;
    const x = (rect?.left || 0) + ((p.x + 1) / 2) * W;
    const y = (rect?.top || 0) + ((1 - p.y) / 2) * H;
    const r = q.ring;
    const info = this.engine.getGamepadInfo?.();
    hud.setDevice(this.engine.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    hud.updateRing(clamp(x, 70, W - 70), clamp(y, 120, H - 110), r?.k ?? 1, Boolean(r?.hot));
  }

  /**
   * The atomic volley that stays out (post / bar / save): no goal. The keeper's gloves parry it (save) or the
   * woodwork sends it back; the camera holds on it for ATOM_QTE.HOLD_MISS, then play goes on.
   */
  _atomMissStep(d) {
    const e = this.engine;
    const out = this._atomOut;
    if (e.phase === 'goal') {
      // it went in after all (a freak bounce): the usual goal flow
      this._atomOut = 'goal';
      this._onGoal();
      return;
    }
    if (!this._atomEnd) {
      const b = e.ball;
      const atKeeper = this.plan && (b.pos.x - this.gkX) * this.D >= -0.35;
      if (out === 'save' && atKeeper) this._atomSave();
      else if ((out === 'wide' || out === 'over') && (this.D * b.pos.x > HL - 0.2 || (this.plan && this.flightSim > this.plan.tContact + 0.25))) {
        this._atomStop(this._missText(out)); // past the keeper, on its way wide / over (the aim's miss)
      } else if (out === 'wide' || out === 'over') {
        // still on its way
      } else if (out !== 'save' && (this._woodHit || (this.plan && this.flightSim > this.plan.tContact + 0.5) || (this.flightSim > 0.15 && this.D * b.vel.x < 0))) {
        this._atomStop(out === 'bar' ? t('Poprzeczka!') : t('Słupek!'));
      } else if (this.flightSim > (this.plan?.tContact ?? 0.5) + 1.2) {
        this._atomStop(t('Obok!'));
      }
      return;
    }
    this._atomEnd.t += d;
    if (this._atomEnd.t >= ATOM_QTE.HOLD_MISS) this._atomRelease();
  }

  /** Banner for a super shot that stays out. */
  _missText(out) {
    if (out === 'wide') return t('Minimalnie obok!');
    if (out === 'over') return t('Tuż nad poprzeczką!');
    if (out === 'bar') return t('Poprzeczka!');
    if (out === 'save') return t('Obronił!');
    return t('Słupek!');
  }

  /** The keeper gets there: parried round the post / tipped over the bar (no arms breaking). */
  _atomSave() {
    const e = this.engine;
    const b = e.ball;
    const gk = this.gk;
    const D = this.D;
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    const side = Math.sign(b.pos.z) || this.plan?.dir || 1;
    if (gk) setBallTouch(b, gk);
    const dLine = Math.max(0.35, D * (D * HL - b.pos.x));
    let kind;
    if (b.pos.y > 1.95) {
      b.vel.y = 10.5;
      b.vel.x = D * clamp(dLine / 0.3, 2.5, 8);
      b.vel.z = b.vel.z * 0.2 + side * 1.2;
      kind = 'tip';
    } else {
      const need = Math.max(0.6, PITCH.GOAL_HALF_WIDTH + 1.3 - Math.abs(b.pos.z));
      b.vel.z = side * 13;
      b.vel.x = D * clamp(dLine / (need / 13), 2.2, 8);
      b.vel.y = 2.8;
      kind = 'parry_wide';
    }
    b.ownerId = null;
    b.curve = 0;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.passTargetId = null;
    b.pickupIgnoreId = gk?.id ?? null;
    b.pickupCooldown = 0.8;
    b.nearMissReported = true;
    if (gk) {
      gk.gkSaveCooldown = GK_TUNING.SAVE_COOLDOWN ?? 0.4;
      e.stats.saves[this.opp] += 1;
      e._emitEvent?.({ type: 'save', team: this.opp, playerId: gk.id, pos: { ...b.pos }, caught: false, kind, spectacular: true, shotSpeed: speed });
    }
    const pos = this._ballPos();
    const n = this._v2.set(-D, 0, 0);
    this.fx.ring(pos, n, { from: 0.2, to: 3.4, dur: 0.5, color: LEGEND_GOLD });
    this.fx.ring(pos, n, { from: 0.2, to: 5.2, dur: 0.7, color: LEGEND_WHITE, delay: 0.05 });
    this.sfx.crunch();
    this.world.postfx?.pulse('hit', 1.2);
    e.rumble?.({ duration: 300, strong: 0.8, weak: 0.6 });
    this._atomStop(t('Obronił!'));
  }

  /** The shot is over without a goal: hit-stop, the banner, then the hold (_atomMissStep). */
  _atomStop(text) {
    this.contacted = true;
    this.contactT = 0;
    this._atomEnd = { t: 0 };
    this.fx.stopTrail();
    this.fx.setIgnite(0.25);
    this.fx.shake(0.4);
    this.hud.flash(0.5);
    this.hud.speedLines(0);
    this.hud.title(false);
    (this.bannerHud || this.qteHud)?.banner?.(text, 'red'); // (the rival's: ours, rivalSuperShot.js)
    this.matchAudio?.playOoh?.();
    this.world.triggerCrowdExcitement?.(0.8);
    this.world.postfx?.setGrade({ saturation: 1.0, tint: [1.0, 1.0, 1.04] }, { rate: 3 });
  }

  /** Hand the camera and the controls back after a miss: the ball is live, Kmiecik (if he was) is the man again. */
  _atomRelease() {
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
    this.hud.theme?.(null);
    this.hud.speedLines(0);
    this.sfx.release();
    this.fx.setIgnite(0);
    this._fxLinger = 1.5;
    this._resetActors();
    e.input.consumeActions();
    this.deferred = null;
    this.phase = 'idle';
    this.legend = false;
    this.timeScale = 1;
    this._atomOut = null;
    this._atomEnd = null;
    this._woodHit = false;
    this._risk = null;
    this._sway = null;
    if (this.debugFill) this.stars = T.STARS;
  }

  /** Keep the ball in the net after the goal (no bounce back out onto the pitch). */
  _settleBallInNet() {
    if (this._fk?.net) return; // the super free kick tore through it: superFreeKick.js places the ball
    const b = this.engine.ball;
    const D = this.D;
    if (b.ownerId || D * b.pos.x < HL - 0.6) return;
    if (D * b.vel.x < 0) b.vel.x *= 0.2;
    b.vel.z *= 0.9;
    if (D * b.pos.x < HL + BALL_RADIUS) b.vel.x = D * Math.max(D * b.vel.x, 0.4);
  }

  _forceGoal() {
    // safety net: the super shot always counts
    const e = this.engine;
    const b = e.ball;
    b.pos.x = this.D * (HL + 0.7);
    b.pos.y = this.target.y;
    b.pos.z = this.target.z;
    e._handleGoalScored?.(this.team);
    this._onGoal();
  }

  _onGoal() {
    if (this.goalSeen) return;
    this.goalSeen = true;
    if (!this.contacted) this._contact();
    this.phase = 'hold';
    this.t = 0;
    const b = this.engine.ball.pos;
    const D = this.D;
    // (the legend's run ends in a bomb: the net always tears)
    const rajd = this.variant === 'rajd';
    const fk = Boolean(this._fk); // the super free kick: always through the net
    const gain = rajd || fk ? 3.6 : 2.8;
    this.world.stadium?.triggerNetRipple?.(D > 0 ? 'right' : 'left', { x: D * (HL + PITCH.GOAL_DEPTH), y: this.target.y, z: this.target.z }, gain, { tear: rajd || fk || Math.random() < NET_TEAR_CHANCE });
    if (fk) fkOnGoal(this);
    if (rajd) {
      this.matchAudio?.playNetSwish?.(1);
      this.fx.shake(0.6);
      this.world.postfx?.pulse('flash', 0.8);
    }
    this.fx.stopTrail();
    this.fx.setIgnite(0.5);
    this.fx.shake(0.3);
    this.hud.speedLines(0);
    this.world.postfx?.setGrade({ saturation: 1.15, tint: [1.04, 1.0, 1.02] }, { rate: 2 });
    this._netShot = {
      x0: D * (HL - 7.4),
      z: (this.camSide.z < 0 ? -1 : 1) * 4.6 + b.z * 0.25,
    };
  }

  _release() {
    const w = this.world;
    w.cameraController?.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 2.5 });
    this.hud.cine(false);
    this.hud.title(false);
    this.hud.speedLines(0);
    this.sfx.release();
    this.engine.userControlLock = false;
    this.fx.setIgnite(0);
    this._releaseShooterPose();
    // the run's beaten defenders get up, their legs zip back into the sockets
    this.rajdFx.reattach();
    fkStandUp(this); // the free kick's wall gets up (heads back at the kickoff)
    this._rajdRelease();
    this.phase = 'outro';
    this.timeScale = 1;
    const fn = this.deferred;
    this.deferred = null;
    if (fn && this.engine.phase === 'goal') fn();
  }

  _finish() {
    // kickoff: keeper's arms snap back, debris gone
    this.fx.clear();
    this._resetActors();
    this.phase = 'idle';
    this.timeScale = 1;
    if (this.debugFill) this.stars = T.STARS;
  }

  _resetActors() {
    this._showOccluders();
    fkReset(this); // the free kick's wall: up, heads back on
    const gk = this.gk;
    if (gk) {
      gk.scripted = false;
      gk.pos.y = 0;
      gk.diveTimer = 0;
      gk.diveDir = 0; // (a scripted save: he gets up, not left lying on his side with his arms up)
      gk.gkDownTimer = 0;
      gk.gkDiveKind = null;
      if (gk.animState === 'dive') gk.animState = 'idle';
      if (gk.gkPose === 'dive') gk.gkPose = null;
    }
    const gv = this.gkVisual;
    if (gv) {
      if (gv.poseOverride === this._gkPoseFn || gv.poseOverride?._ssChained) gv.poseOverride = null;
      gv.bodyPivot.rotation.y = 0;
    }
    this._releaseShooterPose();
    this.rajdFx.clear();
    this._rajdRelease();
    this._rajdPlan = null;
    // the kickoff after the goal and its celebration (or a shot cut short): Kmiecik goes, the man he was is back
    // (Kuba's goal with the replay on: he stays Kuba through it, _kubaStep reverts him at the kickoff)
    const kf = this._kuba;
    if (kf?.fouler) kf.fouler.scripted = false;
    if (kf?.fv && kf.fv.poseOverride === kf.foulerPose) kf.fv.poseOverride = null;
    if (this._legendMorph) {
      if (this._kubaKeep) this._kubaHeld = this._legendMorph;
      else this._legendMorph.revert();
    }
    this._kubaKeep = false;
    this._kuba = null;
    this.fkBallInFrame = false;
    this._kubaFr = null;
    this._legendMorph = null;
    if (this._dragonOn) legendDragonFor(this.world)?.stop(true); // (cut short mid-roar)
    this._dragonOn = false;
    this._dragonSec = 0;
    if (this.engine.ball) this.engine.ball.superShot = false;
    this.engine.userControlLock = false;
    this.knock = null;
    this._gkPoseFn = null;
    this.shooter = null;
    this.gk = null;
    this.shooterVisual = null;
    this.gkVisual = null;
    this.plan = null;
    this.aim = null;
    this._releaseHandled = false;
  }

  /** Abort without finishing (rematch, back to the draft, half time mid-aim). */
  cancel() {
    if (this.team === 'red') {
      this.world.superShotReady = false;
      this.hud.setInZone(false);
    }
    if (this.phase === 'idle') return;
    const w = this.world;
    if (w.cameraController?.cinematic === this.fx.pose) w.cameraController.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 4 });
    this.hud.reset();
    this.qteHud?.reset();
    this.sfx.release();
    this.fx.clear();
    this._resetActors();
    this.deferred = null;
    this.phase = 'idle';
    this.legend = false;
    this.timeScale = 1;
    this._atomOut = null;
    this._atomEnd = null;
    this._rajdJudge = null;
    this._risk = null;
    this._sway = null;
  }

  // ===========================================================================
  // Camera
  // ===========================================================================
  _updateCamera(dt) {
    const pf = this.world.postfx;
    const fx = this.fx;
    const s = this.shooter;
    const ph = this.phase;
    if (!s || ph === 'outro') return;
    const sx = s.pos.x;
    const sz = s.pos.z;
    const tz = this.target?.z ?? this.aim?.z ?? 0;
    const dir = this.D; // +1: shooting at +X (1st half), −1 after the change of ends
    const GX = this.GX;
    const fwdX = GX - sx;
    const fwdZ = tz - sz;
    const fl = Math.hypot(fwdX, fwdZ) || 1;
    const f = { x: fwdX / fl, z: fwdZ / fl };
    const L = this.camSide || { x: 0, z: -1 };
    const pos = this._camPos;
    const look = this._camLook;

    if (this._fk && fkCamera(this, pos, look)) {
      // superFreeKick.js placed the camera (the run-up, the wall)
    } else if (ph === 'kfoul') {
      // Kuba brought down (kubaRun.js): low, side-on, from the touchline side
      const c = kubaFoulCamera(this._rajdPlan, this._kuba.fc, this._kubaFr, { pos, look });
      fx.setCamera(pos, look, c.fov, c.roll);
      pf?.setFocus(this.shooterVisual?.root || look, 0.6);
    } else if (ph === 'kset') {
      // past him at the ball, the wall and the goal beyond, a slow push-in
      const sp = this._fk?.spot || s.pos;
      const gx = GX - sp.x;
      const gz = tz * 0.5 - sp.z;
      const gl = Math.hypot(gx, gz) || 1;
      const ux = gx / gl;
      const uz = gz / gl;
      const k = easeInOut(clamp(this.t / KUBA_FK.SET_SEC, 0, 1));
      const back = lerp(7.8, 5.4, k);
      // a step to the side of the match camera (never across the wall's line from it)
      const side = (L.x * -uz + L.z * ux >= 0 ? 1 : -1) * 2.2;
      pos.set(sp.x - ux * back - uz * side, lerp(3.3, 2.4, k), sp.z - uz * back + ux * side);
      look.set(sp.x + ux * 11, 1.25, sp.z + uz * 11);
      fx.setCamera(pos, look, lerp(50, 43, k), 0);
      pf?.setFocus(this.shooterVisual?.root || look, 0.5);
    } else if (ph === 'rajd') {
      const plan = this._rajdPlan;
      const c = legendRunCamera(plan, this.t, this._rajdFrame || legendRunFrame(plan, this.t), L, { pos, look });
      if (c.shot !== this._rajdShot) {
        // a whip pan to the next defender
        if (this._rajdShot >= 0) this.world.postfx?.pulse('cut', 0.3);
        this._rajdShot = c.shot;
      }
      fx.setCamera(pos, look, c.fov, c.roll);
      pf?.setFocus(this.shooterVisual?.root || look, 0.6);
      this.rajdFx.occlude(pos, look, legendRunKeep(plan, c.shot));
    } else if (ph === 'legend' && this._dragonOn) {
      // the dragon on the roof (scene/legendDragon.js)
      const c = legendDragonFor(this.world).camera(this.t, { pos, look });
      fx.setCamera(pos, look, c.fov, c.roll);
      pf?.setFocus(look, 0.6);
    } else if (ph === 'legend') {
      const c = legendIntroCamera(this.t - (this._dragonSec || 0), s.pos, f, L, { pos, look }, this._legendFrom);
      fx.setCamera(pos, look, c.fov, c.roll);
      pf?.setFocus(this.shooterVisual?.root || look, 0.6);
    } else if (ph === 'freeze' && this.legend) {
      const c = legendFreezeCamera(this.t / this._freezeMult(), s.pos, s.airY || 0, this._ballPos(), f, L, { pos, look }, dir);
      if (c.cut !== this._legendHidCut) {
        this._legendHidCut = c.cut;
        this._hideFromCamera(pos, look);
      }
      fx.setCamera(pos, look, c.fov, c.roll);
      pf?.setFocus(this.shooterVisual?.root || look, 0.85);
    } else if (this.variant && this.variant !== 'classic' && (ph === 'juggle' || ph === 'one2' || ph === 'freeze') && cameraVariant(this, pos, look)) {
      // superShotVariants.js placed the camera
    } else if (ph === 'aim') {
      // over the shoulder (right shoulder), looking at the goal mouth
      const a = this.aim;
      const ox = GX - sx;
      const oz = a.z * 0.35 - sz;
      const ol = Math.hypot(ox, oz) || 1;
      const dx = ox / ol;
      const dz = oz / ol;
      const rx = -dz;
      const rz = dx;
      const dGoal = Math.hypot(GX - sx, sz);
      pos.set(sx - dx * 4.6 + rx * 1.75, 3.35, sz - dz * 4.6 + rz * 1.75);
      look.set(GX, 1.15 + (a.y - 1.45) * 0.2, a.z * 0.35);
      const fov = clamp((2 * Math.atan(4.8 / (dGoal + 4.6)) * 180) / Math.PI, 24, 46);
      const k = easeInOut(this.t / T.AIM_SWING);
      if (k < 1) {
        const st = this.camStart;
        pos.lerpVectors(st.pos, pos, k);
        look.lerpVectors(st.look, look, k);
        fx.setCamera(pos, look, lerp(st.fov, fov, k), 0);
      } else {
        fx.setCamera(pos, look, fov, 0);
      }
      this._focus.set(GX, a.y, a.z);
      pf?.setFocus(this._focus, 0.4);
    } else if (ph === 'windup' || ph === 'strike' || ph === 'freeze') {
      // side-on profile of the kick, slow push-in; freeze-frame punches in with a roll
      const k = ph === 'windup' ? easeInOut(this.t / T.WINDUP_SEC) : 1;
      const dist = lerp(6.8, 5.7, k);
      pos.set(sx + L.x * dist + f.x * 1.2, lerp(1.5, 1.2, k), sz + L.z * dist + f.z * 1.2);
      look.set(sx + f.x * 0.75, 1.15, sz + f.z * 0.75);
      let fov = 40;
      let roll = 0;
      if (ph === 'freeze') {
        // hard punch-in (a single-frame snap keeps the freeze-frame crisp, no motion blur)
        fov = 30;
        roll = 0.07 * (L.z * dir < 0 ? 1 : -1);
      }
      fx.setCamera(pos, look, fov, roll);
      pf?.setFocus(this.shooterVisual?.root || look, 0.85);
    } else if (ph === 'flight') {
      const b = this._ballPos();
      const bv = this.engine.ball.vel;
      const h = Math.hypot(bv.x, bv.z) || 1;
      const p = this._progress();
      if (!this.cut && (this._fk ? fkWantsCut(this, p, T.CUT_TO_REVERSE) : p >= T.CUT_TO_REVERSE)) {
        this.cut = true;
        this.world.postfx?.pulse('cut', 0.6);
        this._releaseShooterPose();
        this._showOccluders();
        this.fx.setIgnite(0.6);
      }
      if (!this.cut) {
        const vx = bv.x / h;
        const vz = bv.z / h;
        pos.set(b.x - vx * 4.8 + L.x * 1.9, b.y + 1.95, b.z - vz * 4.8 + L.z * 1.9);
        look.set(b.x + vx * 9, b.y * 0.6 + 0.1, b.z + vz * 9);
        fx.setCamera(pos, look, 54, 0);
        pf?.setFocus(this.world.ballVisual?.ballPivot || b, 0.45);
        this.hud.speedLines(0.85);
      } else {
        // reverse shot from inside the goal, low, beside the far post of the shot
        const side = tz >= 0 ? -1 : 1;
        const push = smooth(0, 1.4, this.flightReal);
        const camX = dir * Math.min(HL + 1.55, dir * this.gkX + 4.3);
        pos.set(camX - push * 0.15 * dir, 0.95, side * 2.05 + (this.gkZ0 || 0) * 0.6);
        look.set(this.gkX - 2.8 * dir, 1.25, tz * 0.55);
        fx.setCamera(pos, look, 52 - push * 4, 0);
        pf?.setFocus(this.gkVisual?.root || look, 0.5);
        this.hud.speedLines(this.contacted ? Math.max(0, 0.45 - this.contactT) : 0.55);
      }
    } else if (ph === 'hold') {
      const n = this._netShot;
      const k = easeOut(this.t / T.HOLD_AFTER_GOAL);
      pos.set(n.x0 + k * 1.3 * dir, 1.75 - k * 0.2, n.z);
      look.set(GX + 0.9 * dir, 1.15, tz * 0.6);
      fx.setCamera(pos, look, 46 - k * 4, 0);
      this._focus.set(GX + 0.6 * dir, 1.2, tz * 0.6);
      pf?.setFocus(this._focus, 0.4);
    }
  }

  // ===========================================================================
  // KUBA (game/kubaRun.js)
  // ===========================================================================
  /** No LEGENDA and no Kuba: the matches of the old days (noLegends) and BLIND FUTBOL. */
  get _legendsOff() {
    return this.noLegends || Boolean(this.engine?.blind || this.engine?.amp);
  }

  /** Their goal that puts us three behind in the 2nd half arms him (once a match). */
  _kubaEvent(evt) {
    if (evt?.type !== 'goal' || this.team !== 'red' || this._kubaUsed || this._kubaArmed || this._legendsOff) return;
    const e = this.engine;
    if (evt.team !== this.opp || (e.half || 1) !== 2 || e.localVersus || e.mayhem) return;
    const sc = evt.score || e.score || {};
    if ((sc[this.opp] ?? 0) - (sc[this.team] ?? 0) !== 3) return;
    this._kubaArmed = true;
    legendDragonFor(this.world)?.preload(this.sfx); // the roar at our kickoff: in by then
  }

  /**
   * Idle frames: our kickoff while armed -> watch the kickoff pass; the first touch of the man it goes to
   * starts him. Theirs first (an interception), or nobody's in 6 s: wait for our next kickoff.
   */
  _kubaStep(state) {
    const e = this.engine;
    if (this._kubaHeld && e.phase !== 'goal') {
      this._kubaHeld.revert(); // the replay is over: the man he was is back for the kickoff
      this._kubaHeld = null;
    }
    if (!this._kubaArmed) return;
    if (((e.half || 1) !== 2 && !this._kubaAnyHalf) || e.localVersus || e.mayhem) {
      this._kubaWatch = null;
      if ((e.half || 1) > 2 || e.phase === 'fulltime') this._kubaArmed = false;
      return;
    }
    if (e.phase === 'kickoff') {
      this._kubaWatch = e.kickoffTeam === this.team ? { passer: null, t: 0 } : null;
      return;
    }
    const w = this._kubaWatch;
    if (!w) return;
    if (e.phase !== 'playing' || state?.phase !== 'playing') {
      this._kubaWatch = null;
      return;
    }
    const b = e.ball;
    if (!w.passer) w.passer = b.lastTouchPlayerId || b.ownerId || 'none';
    w.t += this._realDt || 1 / 60;
    if (w.t > 6) {
      this._kubaWatch = null;
      return;
    }
    if (!b.ownerId) return;
    const p = e.players.find((x) => x.id === b.ownerId);
    if (!p) return;
    if (p.id === w.passer) return; // still on it (the kickoff pass's wind-up)
    if (p.team !== this.team || p.isGK) {
      this._kubaWatch = null; // theirs first: our next kickoff
      return;
    }
    if (this.kubaBusy?.() || e.userControlLock) return; // another film on: the next frame
    this._kubaWatch = null;
    this._kubaStart(p);
  }

  /** He turns into Kuba (the dragon first), then the run (the RAJD on Kuba's layout). False if it cannot go. */
  _kubaStart(p) {
    const e = this.engine;
    const w = this.world;
    if (this.phase !== 'idle') return false;
    const v = w.playerById?.get(p.id) || null;
    const gk = e.players.find((q) => q.isGK && q.team === this.opp);
    if (!gk || !v?.figure || isLegendVisual(v)) return false;
    const D = attackDir(this.team);
    const lay = kubaRunLayout({ p0: p.pos, D, opponents: rajdOpponents(e.players, this.team), seed: Math.floor(Math.random() * 1e9) });
    if (!lay) return false;
    this._kubaArmed = false;
    this._kubaAnyHalf = false;
    this._kubaWatch = null;
    this._kubaUsed = true;
    this._dir = D;
    this.hud.theme?.(null);
    this.fx.setTheme?.('red');
    this.shooter = p;
    this.gk = gk;
    this.t = 0;
    this.contacted = false;
    this.goalSeen = false;
    this.deferred = null;
    this.plan = null;
    this.knock = null;
    this._var = null;
    this._choice = null;
    this.releasedHold = false;
    this._releaseHandled = false;
    this._fxLinger = 0;
    this._atomOut = null;
    this._atomGrade = null;
    this._atomEnd = null;
    this._woodHit = false;
    this._rajdJudge = null;
    this._rajdFinale = null;
    this._risk = null;
    this._riskOdds = null;
    this._sway = null;
    this.qteHud?.reset();
    this.hud.setChoices?.(null);

    e.userControlLock = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
    p.kickTimer = 0;
    p.stealImmuneTimer = 9;
    p.yaw = yawFromDir(this.GX - p.pos.x, -p.pos.z, p.yaw);

    const plan = legendRunPlan(lay);
    this._rajdPlan = plan;
    this.target = kubaAim(plan.foul.z);
    this.aim = { ...this.target };
    this._kuba = {
      foulerId: plan.foul.id,
      fouler: null,
      fv: null,
      foulerPose: null,
      fc: null,
      ffc: null,
      rate: 1,
      hit: false,
      whistle: false,
      banner: false,
      qte: null,
      forced: null,
    };

    // the camera: from the match camera (the dragon cuts away at once)
    const cc = w.cameraController;
    this.camStart = { pos: cc.camera.position.clone(), look: cc.currentLook.clone(), fov: cc.camera.fov };
    this.fx.setCamera(this.camStart.pos, this.camStart.look, this.camStart.fov, 0);
    this.fx.update(0, 0, null);
    cc.setCinematic(this.fx.pose);
    this.camSide = this._cameraSide(p);
    w.postfx?.setCinematic(0.9);
    this.hud.cine(true);
    this.sfx.enter();
    this.sfx.setMuffle(0.55, 0.2);

    this.shooterVisual = v;
    v.poseOverride = (vv) => this._poseShooter(vv);
    this.gkVisual = w.playerById?.get(gk.id) || null;
    this._prepKeeper();

    this.legend = true;
    this.legendKind = 'rajd';
    this.variant = 'rajd';
    this._legendStart();
    if (!this._dragonOn) this.sfx.chargeUp(LT.SWAP_AT);
    w.postfx?.setGrade({ saturation: 0.55, tint: [1.12, 0.9, 0.94] }, { rate: 4 });
    w.triggerCrowdExcitement?.(0.9);
    e.rumble?.({ duration: 600, strong: 0.3, weak: 0.6 });
    e.input.consumeActions();
    return true;
  }

  /** The fouler at foul clock fc (during the run he waits by their box). */
  _placeKubaFouler(fc) {
    const k = this._kuba;
    const f = k?.fouler;
    if (!f) return;
    const fr = kubaFoulerFrame(this._rajdPlan, fc);
    f.pos.x = fr.x;
    f.pos.z = fr.z;
    f.vel.x = 0;
    f.vel.z = 0;
    f.speed = 0;
    f.yaw = yawFromDir(fr.face.x, fr.face.z, f.yaw);
    k.ffc = fc;
  }

  /** The slide is on its way: the foul's own film (slow motion round the contact). */
  _kubaFoulStart() {
    const k = this._kuba;
    const plan = this._rajdPlan;
    this.phase = 'kfoul';
    this.t = 0;
    k.fc = -KUBA_FOUL.LEAD;
    k.rate = kubaFoulRate(k.fc);
    this.hud.title(false);
    this.rajdFx.unocclude();
    this.world.postfx?.pulse('cut', 0.6);
    this.sfx.whoosh(0.9, { from: 300, to: 1800, vol: 0.16 });
    this._kubaFoulPlace();
    // anyone between that camera and the two of them steps out (not the fouler)
    kubaFoulCamera(plan, k.fc, this._kubaFr, { pos: this._camPos, look: this._camLook });
    this._hideFromCamera(this._camPos, this._camLook);
    if (k.fv && this._hidden?.includes(k.fv)) {
      k.fv.root.visible = true;
      this._hidden = this._hidden.filter((x) => x !== k.fv);
    }
  }

  /** Everybody where the foul clock says: before the contact the run's own frame, after it the tumble. */
  _kubaFoulPlace() {
    const k = this._kuba;
    const plan = this._rajdPlan;
    const s = this.shooter;
    const b = this.engine.ball;
    if (k.fc < 0) {
      this._rajdPlace(plan.foul.t + k.fc);
      this._kubaFr = this._rajdFrame;
      return;
    }
    const fr = kubaFoulFrame(plan, k.fc);
    this._kubaFr = fr;
    s.pos.x = fr.shooter.x;
    s.pos.z = fr.shooter.z;
    s.airY = fr.shooter.airY;
    s.yaw = yawFromDir(fr.shooter.face.x, fr.shooter.face.z, s.yaw);
    s.vel.x = 0;
    s.vel.z = 0;
    s.speed = 0;
    s.stealImmuneTimer = 9;
    this._placeKubaFouler(k.fc);
    const rd = Math.max(this._realDt || 1 / 60, 1 / 240);
    const last = this._rajdLast;
    if (last) {
      b.vel.x = (fr.ball.x - last.x) / rd;
      b.vel.y = 0;
      b.vel.z = (fr.ball.z - last.z) / rd;
    }
    this._rajdLast = { x: fr.ball.x, y: fr.ball.y, z: fr.ball.z };
    b.pos.x = fr.ball.x;
    b.pos.y = fr.ball.y;
    b.pos.z = fr.ball.z;
    b.ownerId = null;
  }

  /** One real frame of the foul: the contact, the whistle, "Faul!", then the cut to the free kick. */
  _kubaFoulStep() {
    const k = this._kuba;
    const e = this.engine;
    const s = this.shooter;
    k.rate = kubaFoulRate(k.fc);
    k.fc += (this._realDt || 1 / 60) * k.rate;
    this._kubaFoulPlace();
    if (!k.hit && k.fc >= 0) {
      k.hit = true;
      const at = this._ball.set(s.pos.x, 0.06, s.pos.z);
      this.fx.ring(at, this._v2.set(0, 1, 0), { from: 0.3, to: 4.2, dur: 0.6, color: LEGEND_WHITE });
      this.fx.shake(0.55);
      this.hud.flash(0.45);
      this.world.postfx?.pulse('hit', 1.3);
      this.sfx.crunch();
      this.matchAudio?.playOoh?.();
      this.world.triggerCrowdExcitement?.(1.0);
      e.rumble?.({ duration: 420, strong: 0.9, weak: 0.7 });
    }
    if (!k.whistle && k.fc >= KUBA_FOUL.WHISTLE_AT) {
      k.whistle = true;
      this.matchAudio?.playWhistle?.('short');
    }
    if (!k.banner && k.fc >= KUBA_FOUL.BANNER_AT) {
      k.banner = true;
      this.qteHud?.banner(t('Faul!'), 'red');
    }
    if (k.fc >= KUBA_FOUL.END_AT) this._kubaFreeKick();
  }

  /** The free kick from the spot of the foul, set up at once (a cut), then superFreeKick.js has it. */
  _kubaFreeKick() {
    const e = this.engine;
    const k = this._kuba;
    const plan = this._rajdPlan;
    const s = this.shooter;
    const spot = { x: plan.D * plan.foul.u, z: plan.foul.z };
    this.qteHud?.banner('');
    // the film's people are players again: the run's legs back on, the defenders and the fouler unscripted
    this.rajdFx.clear();
    this._rajdRelease();
    this._showOccluders();
    if (k.fv) k.fv.root.visible = true;
    this._rajdPlan = null;
    s.airY = 0;
    e.ball.superShot = false;
    e._setupSetPiece?.({ type: 'free_kick', team: this.team, pos: spot, takerId: s.id, foul: { foulerId: k.foulerId, victimId: s.id } });
    const sp = e.setPiece;
    if (!sp || sp.type !== 'free_kick' || sp.takerId !== s.id) {
      this.cancel(); // (not a direct one after all: the engine's own free kick goes on)
      return;
    }
    // everybody already where the free kick wants them (setPieces.js would walk them over: seconds)
    sp.stage = 'placed';
    sp.elapsed = Math.max(sp.elapsed || 0, sp.outRoll || 0);
    const rest = sp.restPos;
    for (const p of e.players) {
      const at = p.id === sp.takerId ? sp.takerSpot : sp.spots?.get?.(p.id);
      if (!at) continue;
      p.pos.x = at.x;
      p.pos.z = at.z;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.airY = 0;
      p.yaw = yawFromDir(rest.x - p.pos.x, rest.z - p.pos.z, p.yaw);
      const pv = this.world.playerById?.get(p.id);
      if (pv) {
        pv.hasSynced = false; // (a snap, not a glide in slow motion)
        // out of the film's poses at once (the animator would ease them out in slow motion: lying for seconds)
        if (pv.poseOverride && pv !== this.shooterVisual && !pv.poseOverride._ssChained) pv.poseOverride = null;
        applyRajdPose(pv, kubaNeutralPose());
      }
    }
    sp.react?.clear?.();
    e.ball.pos.x = rest.x;
    e.ball.pos.y = BALL_RADIUS;
    e.ball.pos.z = rest.z;
    e.ball.vel.x = 0;
    e.ball.vel.y = 0;
    e.ball.vel.z = 0;
    if (!fkEngageScripted(this, sp)) {
      this.cancel();
      return;
    }
    this.phase = 'kset';
    this.t = 0;
    this.aim = kubaAim(spot.z);
    this.target = { ...this.aim };
    s.yaw = yawFromDir(this.GX - s.pos.x, this.target.z - s.pos.z, s.yaw);
    if (this.shooterVisual) this.shooterVisual.curYaw = s.yaw;
    this.camSide = this._cameraSide(s);
    this._prepKeeper();
    this.world.postfx?.pulse('cut', 0.9);
    this.hud.flash(0.7);
    this.hud.theme?.({ word: KUBA.fk, sub: KUBA.name });
    this.hud.title(true, t('Przez mur, bramkarza i siatkę!'));
    this.matchAudio?.playCheer?.();
    this.world.triggerCrowdExcitement?.(1.0);
    this.sfx.setHeartbeat(true);
    this.sfx.setMuffle(0.8, 0.2);
  }

  /** The free kick goes: the super free kick's run-up (its outcome is the ring's: _kubaResolve). */
  _kubaFire() {
    const k = this._kuba;
    k.forced = ['goal', 'save', 'post'].includes(this._forcedRisk) ? this._forcedRisk : null;
    const keep = this._forcedRisk;
    this._forcedRisk = 'goal'; // the run-up and the strike lined up on the top corner (the ring may change it)
    this._fire();
    this._forcedRisk = keep;
    k.qte = { shown: false, grade: null, out: null, autoFired: false, ring: null };
    this.fkBallInFrame = true; // the run-up's camera keeps the ball (the ring) in the frame
    this.hud.theme?.({ word: KUBA.fk, sub: KUBA.name });
    this.hud.title(false);
  }

  /** Kuba's run-up clock (superFreeKick.js fkStep / fkPose / fkCamera): it slows towards the ball for the ring. */
  fkRunTime() {
    return this._kuba?.qte && this.phase === 'fkrun' ? kubaRunClock(this.t) : this.t;
  }

  /** Run-up s per real s now (his strides slow down with it). */
  fkRunRate() {
    if (!(this._kuba?.qte && this.phase === 'fkrun')) return 1;
    return (kubaRunClock(this.t + 0.002) - kubaRunClock(this.t)) / 0.002;
  }

  /** The run-up's length in real s (its charge-up sound); null = the free kick's own. */
  fkRunLen() {
    return this._kuba ? KUBA_STRIKE : null;
  }

  /** The ring over the ball during the run-up: the press (or the auto-press of ?debug=1). */
  _kubaQte(acts) {
    const q = this._kuba.qte;
    if (q.grade) return;
    const e = this.engine;
    const rt = this.t;
    if (!q.shown && rt >= KUBA_OPEN) {
      q.shown = true;
      const info = e.getGamepadInfo?.();
      this.qteHud?.showRing(e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation), { tag: KUBA.fk });
      this.sfx.setMuffle?.(0.85, 0.08);
      e.rumble?.({ duration: 140, strong: 0.2, weak: 0.45 });
    }
    if (!q.shown) return;
    q.ring = kubaRing(rt);
    let pressed = Boolean(acts?.shootPressed) && rt >= KUBA_OPEN + KUBA_FK.ARM;
    if (this._autoKuba != null && !q.autoFired && rt >= KUBA_SWEET + this._autoKuba) {
      q.autoFired = true;
      pressed = true;
    }
    if (pressed) this._kubaResolve(rt - KUBA_SWEET);
  }

  /** The press decides: the perfect shot (the goal) or the keeper / the post. err null = no press. */
  _kubaResolve(err) {
    const k = this._kuba;
    const q = k.qte;
    q.grade = kubaGrade(err);
    const out = k.forced || kubaOutcome(q.grade);
    q.out = out;
    this._atomOut = out;
    this._risk = out;
    if (out === 'post') this.target = woodworkTarget('post', this.target);
    if (out !== 'goal' && this._fk?.headSet) {
      this._forcedHead = null;
      this._fk.headSet = false;
    }
    this.qteHud?.hideRing();
    this.qteHud?.grade(q.grade);
    this.sfx.setHeartbeat(false);
    this.sfx.setMuffle?.(0.4, 0.06);
    if (out === 'goal') {
      this.hud.flash(0.35);
      this.engine.rumble?.({ duration: 200, strong: 0.5, weak: 0.8 });
    }
  }

  /** The ring over the ball (screen px) while it waits for the press. */
  _kubaRingHud() {
    const q = this._kuba?.qte;
    const hud = this.qteHud;
    const cam = this.world.cameraController?.camera;
    if (!q?.shown || q.grade || !hud || !cam) return;
    const b = this.engine.ball.pos;
    const p = this._v.set(b.x, Math.max(BALL_RADIUS, b.y), b.z).project(cam);
    const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
    const W = rect?.width || window.innerWidth;
    const H = rect?.height || window.innerHeight;
    const x = (rect?.left || 0) + ((p.x + 1) / 2) * W;
    const y = (rect?.top || 0) + ((1 - p.y) / 2) * H;
    const r = q.ring;
    const info = this.engine.getGamepadInfo?.();
    hud.setDevice(this.engine.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    hud.updateRing(clamp(x, 70, W - 70), clamp(y, 120, H - 110), r?.k ?? 1, Boolean(r?.hot));
  }

  /** Kuba through the foul: the run's last strides, then the legs taken, the flight, the turf. */
  _poseKubaFall(v) {
    const k = this._kuba;
    const plan = this._rajdPlan;
    const s = this.shooter;
    if (!k || !plan) return;
    if (k.fc < 0) {
      this._poseRajdShooter(v, plan.foul.t + k.fc);
      return;
    }
    applyRajdPose(v, kubaFallLimbs(plan, k.fc, this.fx.time));
    v.curYaw = s.yaw;
    v.yawGroup.rotation.y = s.yaw;
    v.root.position.set(s.pos.x, s.airY || 0, s.pos.z);
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }

  /** The fouler: set, the slide, down, the arm up (kubaRun.js). */
  _poseKubaFouler(v) {
    const k = this._kuba;
    const f = k?.fouler;
    if (!f) return;
    applyRajdPose(v, kubaFoulerLimbs(k.ffc ?? -9, this.fx.time));
    v.curYaw = f.yaw;
    v.yawGroup.rotation.y = f.yaw;
    v.root.position.set(f.pos.x, 0, f.pos.z);
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
  }

  dispose() {
    this.cancel();
    if (this.engine.onFullCharge) this.engine.onFullCharge = null;
    if (this.engine.onSuperFreeKick) this.engine.onSuperFreeKick = null;
    this._fkHeads?.dispose();
    this.fx.dispose();
    this.hud.dispose();
    this.qteHud?.dispose();
    this.sfx.dispose();
    if (window.__superShot === this) delete window.__superShot;
  }
}
