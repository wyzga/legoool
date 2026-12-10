// POWROTY NA REYMONTA: a solo offline challenge — the last action of two 2026/27 home matches of Wisła at
// Reymonta 22, both level at 1:1 deep in added time, both won 2:1 from one free kick. The player gets exactly
// that free kick (Julius Ertlthaler takes it) and the one action that comes out of it:
//
//   'rakow'  Medaliki Częstochowa (the fictional Raków of clubs.js), 24.10.2026, 90+10'. The free kick by the
//            touchline FURTHER from the match camera (the top of the screen), halfway into the rival half;
//            Kacper Duda waits at the edge of the box for the second ball.
//   'slask'  Wojskowi Wrocław (the fictional Śląsk of clubs.js), 18.09.2026, 90+3'. The free kick by the
//            touchline NEARER the camera (the bottom of the screen), halfway into the rival half; Alan Uryga
//            attacks the cross in the box.
//
// Both: a clear night under the floodlights, Wisła attacking the goal on the RIGHT of the match camera
// (the 2nd half's ends: red attacks −X while MATCH_CAMERA_SIDE = −1, scene/camera.js).
//
// The verdict (the referee's whistle) after the free kick is taken:
//   goal for Wisła (any: header, volley, rebound, scramble, even an own goal) -> 2:1, done ('success');
//   the ball out of play (no corners / throw-ins / goal kicks any more)          -> full time ('out');
//   cleared out of the area around their box, or let run out of it              -> full time ('cleared');
//   their keeper holds it                                                        -> full time ('keeper');
//   they keep the ball                                                           -> full time ('lost');
//   a Wisła foul                                                                 -> full time ('foul');
//   nothing decided within ACTION_MAX_SEC                                        -> full time ('time').
// The free kick is taken OUTSIDE that area (halfway into the rival half), so the zone rule is only ARMED once
// the ball has been in the area (or a rival has touched it): the flight of the free kick itself never ends it.
// Before that only a ball played back towards our own half (BACK_DEPTH_EXTRA beyond the free kick) or
// a ball that never gets there (PRE_ARM_MAX_SEC) ends it. A foul by THEM goes on (a penalty / free kick for
// Wisła is still the same action).
//
// How it drives the engine (like trainingMode.js): main.js starts a real match (startMatch: the Wisła six with
// both heroes, the club's six), then _stage() sets the 2nd half's ends, the clock at 90:00 in added time
// (the engine's own whistle is held: an instance override of _whistleDue), 1:1, everybody on the free kick's
// spots, and hands the engine a 'free_kick_quick' with Ertlthaler as the named taker. The free kick plays as
// any quick free kick (aim with the stick, pass / lob / through keys); its lob is a cross into the box
// (sp.crossIn: the corner's in-swinger and the header-duel QTE, setPieces.js). The final whistle is the
// engine's own (_endHalf -> wind-down ceremony -> 'fulltime'); main.js keeps the HUD's full-time card away
// and shows this mode's result card instead. Offline only: nothing here crosses the network.
import { PITCH, BALL_RADIUS } from './constants.js';
import { attackDir, oppGoalX, setSidesSwapped } from './sides.js';
import { computeKeeperSetPosition, resetGoalkeeperState } from './ai.js';
import { resetBallAt } from './physics.js';
import { resetAerial } from './aerials.js';
import { clearLiveSetPiece } from './setPieces.js';
import { armFirstTimeShot } from './setPieceQte.js';

export const COMEBACK_TUNING = Object.freeze({
  HALF_SEC: 45 * 60, // a real half: the clock reads 90:00 at the end of the 2nd
  // the screen: scene/camera.js MATCH_CAMERA_SIDE (−1) -> screen-right = world −X, the near touchline = world −Z
  CAMERA_SIDE: -1,
  FK_DEPTH: PITCH.HALF_LENGTH / 2, // halfway between the halfway line and the goal line (15 m out)
  FK_TOUCH_INSET: 1.5, // in from the touchline (setPieces clamps a restart to 1.2)
  ZONE_DEPTH: PITCH.PENALTY_DEPTH + 5, // "the area around their box": 15.5 m out...
  ZONE_HALF_W: PITCH.PENALTY_HALF_WIDTH + 4.5, // ...and 14 m either side of the goal's axis
  ZONE_OUT_SEC: 0.25, // out of that area this long (not on its way back in) -> cleared
  ZONE_LOW_Y: 2.2, // a ball of ours still higher than this may yet drop back in
  HEADING_IN: 2.0, // m/s towards the box centre: still coming in
  BACK_DEPTH_EXTRA: 6, // played back this far beyond the free kick (towards our half): over
  PRE_ARM_MAX_SEC: 8, // the ball never got near the box within this: over
  ACTION_MAX_SEC: 14, // the whole action after the kick
  KEEPER_HOLD_SEC: 0.35, // their keeper holds it this long: over
  LOST_HOLD_SEC: 1.1, // an outfielder of theirs on the ball this long: over
  INTRO_SEC: 3.2, // the scenario card before the first go (any key / tap skips)
  RETRY_SEC: 0.9, // "Jeszcze raz" before a retry
  RESULT_DELAY_FAIL: 1.6, // the whistle -> the result card
  RESULT_DELAY_WIN: 0.9,
  STORAGE_KEY: 'hwg-comebacks',
});

const T = COMEBACK_TUNING;
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;

// The Wisła six (engine slot order GK, DEF, DEF, MID, MID, FWD; roster.json slugs). Both heroes play in both.
const WISLA_SIX = ['lubik', 'uryga', 'krzyzanowski', 'duda', 'ertlthaler', 'rodado'];

/**
 * fkSide: +1 = the touchline further from the camera (top of the screen), −1 = nearer (bottom). Box spots
 * are given as depth d (metres out from their goal line) and n (metres across, + = the free kick's side).
 */
export const COMEBACK_SCENARIOS = Object.freeze([
  Object.freeze({
    id: 'rakow',
    clubId: 'medaliki', // Raków Częstochowa in the game's fictional league (clubs.js)
    date: '2026-10-24',
    dateLabel: '24.10.2026',
    season: '2026/2027',
    minute: '90+10',
    added: 10,
    fkSide: 1,
    taker: 'ertlthaler',
    hero: 'duda',
    heroRole: 'edge',
    aimAt: 'uryga',
    // Uryga wins the header and nods it down; it drops to Duda's foot on the penalty spot
    knockDownTo: 'duda',
    squad: WISLA_SIX,
    // the computer's level: on Normal their edge man smothers Duda before the knock-down drops (sim_comebacks.mjs)
    difficulty: 'easy',
    weather: 'clear',
    daytime: 'night',
    // Wisła: who stands where (the taker is at the ball)
    attack: Object.freeze({
      uryga: { d: 5.4, n: 0.3 }, // between the posts, short of the penalty spot: the cross
      krzyzanowski: { d: 2.8, n: 5.6 }, // wide of the near post (out of the header's lane)
      rodado: { d: 2.6, n: -5.4 }, // wide of the far post: anything that runs across the six-yard box
      duda: { d: 11.0, n: -1.0 }, // the penalty spot, 11 m out: Uryga's knock-down drops to him
    }),
  }),
  Object.freeze({
    id: 'slask',
    clubId: 'krasnale', // Śląsk Wrocław = "Wojskowi Wrocław" in the game's fictional league (clubs.js)
    date: '2026-09-18',
    dateLabel: '18.09.2026',
    season: '2026/2027',
    minute: '90+3',
    added: 3,
    fkSide: -1,
    taker: 'ertlthaler',
    hero: 'uryga',
    heroRole: 'box',
    aimAt: 'uryga',
    squad: WISLA_SIX,
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'night',
    attack: Object.freeze({
      uryga: { d: 5.4, n: -0.3 }, // in the box, between the posts: the header
      krzyzanowski: { d: 9.2, n: -4.2 }, // the far side of the box: the knock-down
      rodado: { d: 2.6, n: -5.4 }, // wide of the far post: anything that runs across the six-yard box
      duda: { d: 12.6, n: 0.6 }, // the edge
    }),
  }),
]);

export const COMEBACK_IDS = Object.freeze(COMEBACK_SCENARIOS.map((s) => s.id));

export function getComebackScenario(id) {
  return COMEBACK_SCENARIOS.find((s) => s.id === id) || null;
}

/** The other scenario (the result card's "next" button). */
export function otherComebackScenario(id) {
  return COMEBACK_SCENARIOS.find((s) => s.id !== id) || COMEBACK_SCENARIOS[0];
}

/** The Wisła six of a scenario from roster.json (slot order); null when a player is missing. */
export function comebackRedSquad(roster, scenario) {
  if (!Array.isArray(roster) || !scenario) return null;
  const bySlug = new Map(roster.map((p) => [String(p.slug || '').toLowerCase(), p]));
  const six = scenario.squad.map((slug) => bySlug.get(slug) || null);
  return six.every(Boolean) ? six : null;
}

/** engine.startMatch options of a scenario (main.js and the sim): the squads come from comebackRedSquad / clubs.js. */
export function comebackMatchOptions(scenario, redSquad, blueSquad) {
  return { redSquad, blueSquad, difficulty: scenario?.difficulty || 'normal', halfDurationSec: T.HALF_SEC };
}

/** Ends for the comeback: red attacks the goal on the right of the match camera. */
export function comebackSidesSwapped() {
  // unswapped, red attacks +X; screen-right is world x = CAMERA_SIDE
  return Math.sign(T.CAMERA_SIDE) !== 1;
}

/** World position of a scenario's free kick (for the current ends: call after the sides are set). */
export function comebackFreeKickSpot(scenario) {
  const a = attackDir('red');
  const gx = oppGoalX('red');
  // the camera stands at z = CAMERA_SIDE · ∞: the far touchline is at z = −CAMERA_SIDE · HW
  const farSign = -Math.sign(T.CAMERA_SIDE);
  return { x: gx - a * T.FK_DEPTH, z: scenario.fkSide * farSign * (HW - T.FK_TOUCH_INSET) };
}

/** Depth of a point from the goal red attacks (0 on the goal line, + into the pitch). */
export function depthFromGoal(x) {
  return (oppGoalX('red') - x) * attackDir('red');
}

/** In "the area around their box" (2D): ZONE_DEPTH out, ZONE_HALF_W across. */
export function inComebackZone(x, z) {
  const d = depthFromGoal(x);
  return d >= -0.5 && d <= T.ZONE_DEPTH && Math.abs(z) <= T.ZONE_HALF_W;
}

// ---------------------------------------------------------------------------------------------------------
// Local record: which comebacks are done (the cards' tick), how many tries, a hero's goal
// ---------------------------------------------------------------------------------------------------------
export function readComebackProgress() {
  const out = {};
  let raw = {};
  try {
    raw = JSON.parse(localStorage.getItem(T.STORAGE_KEY) || '{}') || {};
  } catch {
    raw = {};
  }
  for (const id of COMEBACK_IDS) {
    const r = raw?.[id] || {};
    out[id] = {
      done: Boolean(r.done),
      tries: Math.max(0, Math.floor(Number(r.tries) || 0)),
      wins: Math.max(0, Math.floor(Number(r.wins) || 0)),
      hero: Boolean(r.hero),
    };
  }
  return out;
}

function writeComebackProgress(progress) {
  try {
    localStorage.setItem(T.STORAGE_KEY, JSON.stringify(progress));
  } catch {
    /* private mode: the tick lives for this visit */
  }
}

const HOOKS = ['onFullCharge', 'onSuperFreeKick', 'onAiSuperFreeKick', 'onSuperTackle'];

export class ComebackMode {
  /**
   * @param {object} opts
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {object} [opts.world] the scene (nets)
   * @param {object} [opts.hud] ui/comebackHud.js
   * @param {(res: object) => void} [opts.onResult] the whistle has gone and the card is due
   */
  constructor({ engine, world = null, hud = null, onResult = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.hud = hud;
    this.onResult = onResult;
    this.progress = readComebackProgress();
    this.scenario = COMEBACK_SCENARIOS[0];
    this.active = false;
    this.state = 'off'; // 'intro' | 'play' | 'whistle' | 'done' | 'off'
    this.rep = null;
    this.result = null;
    this._hooks = null;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) window.__comeback = this;
  }

  /** Engine started by main.js (startMatch with the scenario's squads + spawnMatchTeams). */
  start(scenarioId, { retry = false } = {}) {
    this.scenario = getComebackScenario(scenarioId) || COMEBACK_SCENARIOS[0];
    const e = this.engine;
    this.active = true;
    this.result = null;
    if (!this._hooks) {
      this._hooks = {};
      for (const k of HOOKS) {
        this._hooks[k] = e[k] ?? null;
        e[k] = null;
      }
    }
    // the referee's own end-of-half whistle waits for this mode's verdict (an instance override)
    e._whistleDue = () => false;
    // the kickoff formalities first (as trainingMode / the sims do), then the scene is set
    for (let i = 0; i < 300 && e.phase !== 'playing'; i++) e.update(1 / 60);
    this._stage();
    this.state = 'intro';
    this.introT = 0;
    // while the card is up the pad's buttons work it (main.js handleUiNav), not the free kick
    e.input?.setInMatch?.(false);
    this.introSec = retry ? T.RETRY_SEC : T.INTRO_SEC;
    this.progress[this.scenario.id].tries += 1;
    writeComebackProgress(this.progress);
    this.hud?.showIntro?.(this.scenario, { retry, sec: this.introSec });
  }

  /** "Spróbuj jeszcze raz": a fresh match object, the same free kick. */
  restart(scenarioId = this.scenario.id) {
    const e = this.engine;
    const sc = getComebackScenario(scenarioId) || this.scenario;
    e.startMatch({ redSquad: e.redSquadData, blueSquad: e.blueSquadData, difficulty: sc.difficulty, halfDurationSec: T.HALF_SEC });
    this.start(scenarioId, { retry: scenarioId === this.scenario.id });
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.state = 'off';
    const e = this.engine;
    if (this._hooks) {
      for (const k of HOOKS) if (e[k] == null) e[k] = this._hooks[k];
      this._hooks = null;
    }
    delete e._whistleDue; // the prototype's again
    for (const p of e.players || []) {
      p.scripted = false;
      p.knockHold = false;
    }
    this.hud?.hide?.();
  }

  /** Skip the scenario card (any key / tap / pad button). */
  skipIntro() {
    if (this.state === 'intro') this.introT = this.introSec;
  }

  /** The engine waits (0) while the scenario card is up and after the result card has opened. */
  get simScale() {
    if (!this.active) return 1;
    if (this.state === 'intro' || this.state === 'done') return 0;
    return 1;
  }

  // ----------------------------------------------------------------------------------------------
  // Staging
  // ----------------------------------------------------------------------------------------------
  _bySlug(slug) {
    return this.engine.players.find((p) => String(p.data?.slug || '').toLowerCase() === slug) || null;
  }

  _place(p, x, z, faceX, faceZ) {
    if (!p) return;
    p.pos.x = x;
    p.pos.z = z;
    p.pos.y = 0;
    p.vel.x = 0;
    p.vel.z = 0;
    p.vel.y = 0;
    p.speed = 0;
    p.stamina = 0.82; // the 100th minute
    p.sprintExhausted = false;
    p.animState = 'idle';
    p.hasBall = false;
    p.isPassTarget = false;
    p.kickTimer = 0;
    p.kickWind = null;
    p.tackleTimer = 0;
    p.tackleCooldown = 0;
    p.stunTimer = 0;
    p.slipT = 0;
    p.diveTimer = 0;
    p.diveDir = 0;
    p.gkHoldTimer = 0;
    p.gkSaveCooldown = 0;
    p.passTurn = null;
    p.oneTwo = null;
    p.skillMove = null;
    p.ftAct = null;
    p.ftT = 0;
    p.scripted = false;
    resetAerial(p);
    if (p.isGK) resetGoalkeeperState(p);
    p.yaw = Math.atan2(faceX - x, faceZ - z);
  }

  /**
   * Everybody's spot for the free kick: Map id -> { x, z, label }, plus the ball spot, the taker's spot and
   * the aim (towards the scenario's target man). Pure geometry on the current ends.
   */
  layout() {
    const e = this.engine;
    const sc = this.scenario;
    const a = attackDir('red');
    const gx = oppGoalX('red');
    const ball = comebackFreeKickSpot(sc);
    const s = Math.sign(ball.z) || 1; // the free kick's side of the pitch (world z sign)
    const at = (d, n) => ({ x: gx - a * d, z: s * n });
    const spots = new Map();
    const reds = e.players.filter((p) => p.team === 'red');
    const blues = e.players.filter((p) => p.team === 'blue');
    // Wisła: the named men on their spots; anyone else (a squad change) holds the edge
    const attackers = [];
    for (const p of reds) {
      if (p.isGK) {
        const k = computeKeeperSetPosition(p, ball.x, ball.z);
        spots.set(p.id, { x: k.x, z: k.z, label: 'gk' });
        continue;
      }
      const slug = String(p.data?.slug || '').toLowerCase();
      if (slug === sc.taker) continue;
      const def = sc.attack[slug] || { d: 13.5, n: -3 + attackers.length * 2 };
      const role = slug === sc.aimAt ? 'target' : slug === sc.hero ? 'hero' : 'attack';
      const spot = { ...at(def.d, def.n), label: role, edge: def.d > PITCH.PENALTY_DEPTH };
      spots.set(p.id, spot);
      attackers.push(spot);
    }
    // theirs: the cross's target man marked goal-side (his header duel), the post runners marked from the ball's
    // side (shoulder to shoulder, not a wall in front of the goal), the edge man only half-watched (room for the
    // second ball), the fifth man on the near post, the keeper on his line
    const goal = { x: gx, z: 0 };
    const goalSide = (sp, gap) => {
      const dx = goal.x - sp.x;
      const dz = goal.z - sp.z;
      const l = Math.hypot(dx, dz) || 1;
      return { x: sp.x + (dx / l) * gap, z: sp.z + (dz / l) * gap * 0.6 + s * 0.35 };
    };
    // the box men are marked from the side the cross comes from: the marker goes for the ball (the header
    // duel's opponent), so nobody of theirs stands between the header and the goal but the keeper
    const ballSide = (sp, gap) => {
      const dx = ball.x - sp.x;
      const dz = ball.z - sp.z;
      const l = Math.hypot(dx, dz) || 1;
      return { x: sp.x + (dx / l) * gap, z: sp.z + (dz / l) * gap };
    };
    const want = [];
    for (const sp of attackers) {
      if (sp.edge) want.push({ ...goalSide(sp, 2.6), z: sp.z + s * 2.2 });
      else want.push(ballSide(sp, sp.label === 'target' ? 1.1 : 1.0));
    }
    // the fifth man guards the near post (as at a corner): out of the header's lane to the goal
    want.push(at(0.9, PITCH.GOAL_HALF_WIDTH - 0.35));
    const outfield = blues.filter((p) => !p.isGK);
    outfield.forEach((p, i) => {
      const w = want[i] || at(9 + i, -2 + i);
      spots.set(p.id, { x: w.x, z: w.z, label: 'mark' });
    });
    const gk = blues.find((p) => p.isGK);
    if (gk) {
      const k = computeKeeperSetPosition(gk, ball.x, ball.z);
      spots.set(gk.id, { x: k.x, z: k.z, label: 'gk' });
    }
    // the cross is aimed at the target man by default (a plain press of the lob key puts it in the box)
    const target = this._bySlug(sc.aimAt);
    const tSpot = target ? spots.get(target.id) : at(7, 0);
    const ax = tSpot.x - ball.x;
    const az = tSpot.z - ball.z;
    const al = Math.hypot(ax, az) || 1;
    const aim = { x: ax / al, z: az / al };
    const takerSpot = { x: ball.x - aim.x * 0.9, z: ball.z - aim.z * 0.9 };
    return { ball, aim, takerSpot, spots, side: s };
  }

  /** The 2nd half's ends, 90:00 in added time at 1:1, the free kick set up and settled. */
  _stage() {
    const e = this.engine;
    const sc = this.scenario;
    clearLiveSetPiece(e);
    this.world?.stadium?.repairNets?.();
    e.half = 2;
    e.sidesSwapped = comebackSidesSwapped();
    setSidesSwapped(e.sidesSwapped);
    e.clockSec = e._halfEndSec();
    e.stoppageSec = 0;
    e.score = { red: 1, blue: 1 };
    e.scorers = [];
    e.lastGoal = null;
    e.phase = 'playing';
    e.phaseTimer = 0;
    e.setPiece = null;
    e.setPieceLive = null;
    e.windDown = null;
    e.hitStopTimer = 0;
    e.paused = false;
    e.input?.setInMatch?.(true);
    e._resetShotCharge?.('red');
    e._resetShotCharge?.('blue');

    const L = this.layout();
    const taker = this._bySlug(sc.taker);
    for (const p of e.players) {
      const sp = p === taker ? L.takerSpot : L.spots.get(p.id);
      if (sp) this._place(p, sp.x, sp.z, L.ball.x, L.ball.z);
    }
    if (taker) taker.yaw = Math.atan2(L.aim.x, L.aim.z);
    const b = e.ball;
    resetBallAt(b, L.ball.x, L.ball.z, BALL_RADIUS);
    b.ownerId = null;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.lastShotTeam = null;
    b.lastShotPlayer = null;
    b.passTargetId = null;
    b.superShot = null;
    b.hyperShot = null;
    b.aerialShot = null;
    b.lastTouchTeam = 'red';

    // the foul that gave it: on the man nearest the spot, by theirs nearest him
    const near = (team, x, z) =>
      e.players.filter((p) => p.team === team && !p.isGK && p !== taker).sort((p, q) => Math.hypot(p.pos.x - x, p.pos.z - z) - Math.hypot(q.pos.x - x, q.pos.z - z))[0];
    const victim = near('red', L.ball.x, L.ball.z);
    const fouler = victim ? near('blue', victim.pos.x, victim.pos.z) : null;
    e._setupSetPiece({
      type: 'free_kick_quick',
      team: 'red',
      pos: { x: L.ball.x, z: L.ball.z },
      takerId: taker?.id || null,
      foul: { foulerId: fouler?.id || null, victimId: victim?.id || null },
    });
    const sp = e.setPiece;
    if (sp) {
      sp.crossIn = true; // its lob is a cross into the box (setPieces.js takeSetPiece)
      sp.spots = new Map(L.spots);
      sp.takerSpot = { ...L.takerSpot };
      sp.aim = { ...L.aim };
      sp.stage = 'placed';
      sp.elapsed = Math.max(sp.elapsed || 0, sp.outRoll || 0);
      if (sp.react?.clear) sp.react.clear();
      e.ball.pos.x = sp.restPos.x;
      e.ball.pos.z = sp.restPos.z;
      e.ball.pos.y = BALL_RADIUS;
      e.ball.vel.x = 0;
      e.ball.vel.y = 0;
      e.ball.vel.z = 0;
      if (taker) e._setControlled?.(taker.id, 'red');
    }
    this.layoutView = L;
    this.rep = {
      kicked: false,
      t: 0, // since the kick
      armed: false,
      outT: 0,
      keeperT: 0,
      lostT: 0,
      lastTouchTeam: 'red',
      redRestart: false, // a foul of theirs: our set piece, the same action
      pending: null, // a verdict met inside the engine step: whistled after it
      whistleT: 0,
      fkDepth: depthFromGoal(L.ball.x),
      // Raków: Duda waits on the penalty spot for Uryga's knock-down (_holdKnockMan)
      knockId: null,
      knockSpot: null,
      knocked: false,
    };
    const knock = sc.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
    if (knock) {
      this.rep.knockId = knock.id;
      this.rep.knockSpot = { x: knock.pos.x, z: knock.pos.z };
    }
  }

  /**
   * Raków: from the kick until the header duel is decided Duda holds the penalty spot (the AI would drift him
   * out to the edge), so Uryga's knock-down drops to his foot 11 m out.
   */
  _holdKnockMan() {
    const rep = this.rep;
    if (!rep?.knockId) return;
    const e = this.engine;
    const p = e.players.find((q) => q.id === rep.knockId);
    if (!p) return;
    const q = e.spQte;
    const duelOn = q?.kind === 'header' && !q.done;
    const hold = this.state === 'play' && rep.kicked && !rep.knocked && (duelOn || (!q && rep.t < 2.5 && rep.lastTouchTeam === 'red'));
    if (!hold) {
      if (p.scripted && p.knockHold) {
        p.scripted = false;
        p.knockHold = false;
      }
      if (q?.kind === 'header' && q.done) rep.knocked = true;
      return;
    }
    p.scripted = true;
    p.knockHold = true;
    p.pos.x = rep.knockSpot.x;
    p.pos.z = rep.knockSpot.z;
    p.vel.x = 0;
    p.vel.z = 0;
    const b = e.ball;
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
  }

  // ----------------------------------------------------------------------------------------------
  // Per frame
  // ----------------------------------------------------------------------------------------------
  /** Before engine.update (dt = real seconds, 0 while paused). */
  preUpdate(dt) {
    if (!this.active) return;
    if (this.state === 'intro') {
      this.introT += dt;
      if (this.introT >= this.introSec) {
        this.state = 'play';
        this.engine.input?.setInMatch?.(true); // the free kick is the player's
        this.hud?.showPlay?.(this.scenario);
      }
    }
  }

  /** After engine.update: the verdict, the whistle, the result card. */
  update(state, dt) {
    if (!this.active) return;
    const e = this.engine;
    // (the engine's stoppageSec keeps running: kickWind.js times every wind-up against clockSec + stoppageSec,
    // so a frozen clock would never release a shot. The whistle is ours (_whistleDue is off) and main.js
    // shows the scenario's "90+10'" instead of the engine's added seconds.)
    if (this.state === 'play') this._judge(state, dt);
    this._holdKnockMan();
    if (this.state === 'whistle') {
      this.rep.whistleT += dt;
      const wait = this.result?.success ? T.RESULT_DELAY_WIN : T.RESULT_DELAY_FAIL;
      if (this.rep.whistleT >= wait) {
        this.state = 'done';
        e.input?.setInMatch?.(false); // the pad's buttons work the card (main.js handleUiNav)
        this.onResult?.(this.result);
      }
    }
  }

  _judge(state, dt) {
    const e = this.engine;
    const rep = this.rep;
    if (!rep) return;
    if (rep.pending) {
      this._whistle(rep.pending);
      return;
    }
    if (e.phase === 'goal' || e.phase === 'fulltime' || e.phase === 'halftime') return;
    const b = e.ball;
    if (!rep.kicked) {
      if (e.phase === 'playing' && !e.setPiece) {
        rep.kicked = true;
        rep.t = 0;
      } else return;
    }
    // our own restart after a foul of theirs: the same action, wait for it to be taken
    if (e.phase === 'set_piece') {
      if (e.setPiece?.team === 'red' && rep.redRestart) return;
      this._whistle('out');
      return;
    }
    rep.t += dt;
    const owner = b.ownerId ? e.players.find((p) => p.id === b.ownerId) : null;
    if (owner) rep.lastTouchTeam = owner.team;
    else if (b.lastTouchTeam) rep.lastTouchTeam = b.lastTouchTeam;
    const inZone = inComebackZone(b.pos.x, b.pos.z);
    if (inZone || rep.lastTouchTeam === 'blue') rep.armed = true;

    // their keeper has it
    if (owner && owner.team === 'blue' && owner.isGK) {
      rep.keeperT += dt;
      if (rep.keeperT >= T.KEEPER_HOLD_SEC) return this._whistle('keeper');
    } else rep.keeperT = 0;
    // one of theirs keeps it
    if (owner && owner.team === 'blue' && !owner.isGK) {
      rep.lostT += dt;
      if (rep.lostT >= T.LOST_HOLD_SEC) return this._whistle('lost');
    } else rep.lostT = 0;

    const depth = depthFromGoal(b.pos.x);
    if (!rep.armed) {
      // still on its way (the free kick is taken outside the area): only a ball played back, or one that
      // never gets there, ends it
      if (depth > rep.fkDepth + T.BACK_DEPTH_EXTRA) return this._whistle('cleared');
      if (rep.t >= T.PRE_ARM_MAX_SEC) return this._whistle('time');
    } else {
      const gx = oppGoalX('red');
      const tz = 0;
      const tx = gx - attackDir('red') * 8;
      const dx = tx - b.pos.x;
      const dz = tz - b.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const towards = (b.vel.x * dx + b.vel.z * dz) / l;
      const ours = rep.lastTouchTeam === 'red';
      const mayDrop = ours && b.pos.y > T.ZONE_LOW_Y; // a cross of ours still up there may come back down in it
      // one of ours on the ball just outside it (a wide man, a lay-off to the edge): still the action
      const kept = owner?.team === 'red' && depth <= rep.fkDepth + T.BACK_DEPTH_EXTRA;
      if (!inZone && towards < T.HEADING_IN && !mayDrop && !kept) {
        rep.outT += dt;
        if (rep.outT >= T.ZONE_OUT_SEC) return this._whistle('cleared');
      } else rep.outT = 0;
    }
    if (rep.t >= T.ACTION_MAX_SEC) this._whistle('time');
  }

  /** Engine events (main.js passes every one while this mode runs). */
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const rep = this.rep;
    switch (evt.type) {
      case 'set_piece_taken':
        if (rep && evt.team === 'red' && !rep.kicked) {
          rep.kicked = true;
          rep.t = 0;
        }
        if (rep) rep.redRestart = false;
        break;
      case 'header_duel_start': {
        // Raków: Uryga does not go for goal, he nods it down to Duda on the penalty spot (setPieceQte.js q.knockTo)
        const sc = this.scenario;
        const mate = sc?.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
        if (mate && evt.attTeam === 'red' && this.engine.spQte?.kind === 'header') this.engine.spQte.knockTo = mate.id;
        break;
      }
      case 'header_duel': {
        // won it: the ball drops to Duda, who hits it first time (or volleys it, with the shoot key)
        const sc = this.scenario;
        const mate = sc?.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
        if (this.rep) this.rep.knocked = true;
        if (mate?.knockHold) {
          mate.scripted = false;
          mate.knockHold = false;
        }
        if (mate && evt.winnerTeam === 'red' && evt.attTeam === 'red' && this.state === 'play') {
          if (!this.engine.isControlledId?.(mate.id)) this.engine._setControlled?.(mate.id, 'red');
          armFirstTimeShot(this.engine, mate, { human: true });
        }
        break;
      }
      case 'foul':
        if (this.state !== 'play' || !rep) break;
        if (evt.team === 'red') rep.pending = rep.pending || 'foul';
        else rep.redRestart = true; // their foul: a penalty / free kick for Wisła, the action goes on
        break;
      case 'corner':
      case 'goal_kick':
      case 'throw_in':
        if (this.state === 'play' && rep?.kicked) rep.pending = rep.pending || 'out';
        break;
      case 'fulltime':
        if (this.state === 'play' || this.state === 'whistle') {
          if (!this.result) this.result = this._makeResult(rep?.pending || 'time');
          this.state = 'whistle';
          if (rep) rep.whistleT = 0;
        }
        break;
      default:
        break;
    }
  }

  /** The engine's goal (main.js handleGoal while this mode runs). */
  onGoal(goal) {
    if (!this.active || this.state !== 'play' || !this.rep) return;
    if (goal?.team !== 'red') {
      this.rep.pending = null;
      this.result = this._makeResult('conceded');
      return; // the engine's goal phase ends in its own full-time whistle
    }
    this.result = this._makeResult('success', goal);
    const p = this.progress[this.scenario.id];
    p.done = true;
    p.wins += 1;
    if (this.result.heroGoal) p.hero = true;
    writeComebackProgress(this.progress);
  }

  /** The referee ends it: the engine's own final whistle (wind-down ceremony, 'fulltime' event). */
  _whistle(reason) {
    const e = this.engine;
    if (this.state !== 'play') return;
    this.result = this._makeResult(reason);
    if (this.rep) this.rep.pending = null;
    if (e.phase !== 'fulltime') {
      e.clockSec = e._halfEndSec();
      e._endHalf(); // level, no golden goal / shootout: full time
    }
    this.state = 'whistle';
    if (this.rep) this.rep.whistleT = 0;
  }

  _makeResult(reason, goal = null) {
    const sc = this.scenario;
    const success = reason === 'success';
    const scorer = goal?.player || null;
    const slug = String(scorer?.slug || '').toLowerCase();
    const own = Boolean(goal?.isOwnGoal);
    return {
      scenario: sc.id,
      success,
      reason,
      score: { red: success ? 2 : 1, blue: reason === 'conceded' ? 2 : 1 },
      scorer: success
        ? { name: scorer?.display || scorer?.surname || '', surname: scorer?.surname || '', num: scorer?.num ?? '', own, style: goal?.style || null }
        : null,
      heroGoal: success && !own && slug === sc.hero,
      hero: sc.hero,
      firstWin: success && (this.progress[sc.id]?.wins || 0) === 0,
      progress: this.progress,
    };
  }

  dispose() {
    this.stop();
    if (typeof window !== 'undefined' && window.__comeback === this) delete window.__comeback;
  }
}
