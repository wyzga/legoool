// Główki i woleje w zwykłej grze (outside the HIPER STRZAŁ QTE): a cross, a corner or a long ball coming
// down through head height can now be played in the air.
//
// - Header (wyskok do główki): ball centre HEAD_BAND_MIN..HEAD_BAND_MAX when it passes a player. He takes
//   off CONTACT_T before the predicted meeting point (the leap height is solved so his forehead meets the
//   ball at the top of the jump) and nods it: at goal in the attacking zone, clear upfield in his own half,
//   a flick on to a team-mate elsewhere. Two players going up for the same ball: a duel (stats + luck).
// - Szczupak (diving header): a lower ball (DIVE_Y_*) just out of reach in the attacking zone: he dives
//   full length at it.
// - Wolej: a dropping ball at VOLLEY_Y_* within reach in the attacking zone, struck first time (before the
//   normal pickup would take it down).
// - Nożyce / przewrotka: a chest-high ball (ACRO_Y_MIN..VOLLEY_Y_MAX) he can meet in ACRO_CONTACT_T is taken
//   in the air: scissors when it comes across him, a bicycle kick when it comes from in front of him with
//   the goal at his back (BICYCLE_DOT). Struck like a volley (bicycle: less precise); he lands on his
//   back / side and gets up (SCISSOR_SEC / BICYCLE_SEC, the AI and the controls skip him meanwhile).
//
// - Prostopadła górą (lofted through ball): its receiver with a shot armed (the long first-touch buffer,
//   PASS_TUNING.LOFT_FIRST_TIME_BUF_SEC) gets a wider window (PASS_TUNING.LOFT_VOLLEY_*): a higher contact, more
//   reach (he lunges at it), a slower ball and the rising half-volley after its backspin bounce, so he strikes
//   it first time instead of trapping it. The strike itself (placement error, pace) is the plain volley's.
//
// Who goes for it: AI players decide themselves (attackers in the zone at goal, defenders clear their
// lines). The human's controlled player: D / pad X (shoot) or S / A while the ball is in the air arms the
// attempt (aerialIntent, or the first-touch buffer when it is his pass): shoot = at goal, pass = header
// pass to a team-mate in the stick direction. Without a press he still heads the opponents' crosses away
// (defensive instinct) and otherwise controls the ball as before.
//
// Engine hooks (matchEngine.js): stepAerials(engine, dt) before the ball pickup each 'playing' frame,
// players with p.aerial are skipped by the AI and the user controls (the jump moves them), snapshot
// `aerial: { kind, t, contactT, side, style }` (playerMesh.js AERIALS poses) and pos.y += airY.
// style (headers only, hdGlance redirects a cross): 'hdPower' a leap and a whip of the whole
// body at goal, 'hdNod' a short hop and a nod at goal, 'hdClear' up through it with the elbows out, 'hdFlick'
// a glance on off the side of the head, 'hdBack' a flick-on over his own head (he keeps facing the ball).
//
// ZŁOTY WOLEJ (goldenVolley.js): a volley struck from a shot press in the gold moment carries
// `volleyPerfect: true` (+ the contact point) on its 'shot' and 'aerial' events. Feedback only: the strike
// (shotAtGoal) is computed exactly as without it.
import { isGoldenVolley, markVolleyPress } from './goldenVolley.js';
import { PITCH, MATCH_TIMINGS, FEEL_TUNING, PASS_TUNING } from './constants.js';
import { advanceFlight, launchBall, predictBallCrossing, clamp, GRAVITY, AIR_DRAG } from './physics.js';
import { attackDir, oppGoalX, ownGoalX } from './sides.js';
import { yawFromDir } from './ai.js';
import { TRAIT_TUNING } from './traits.js';

export const AERIAL_TUNING = Object.freeze({
  HEAD_Y: 2.15, // ball centre at a standing header (forehead of the big brick head; the ball is 0.44 radius)
  JUMP_MAX: 0.9, // + the leap
  JUMP_MIN: 0.28,
  HEAD_BAND_MIN: 1.86, // below this the normal pickup (chest / feet) takes it
  HEAD_BAND_MAX: 3.1,
  HEAD_REACH: 1.1, // predicted horizontal miss (ball centre to his axis) he can still head
  CONTACT_R: 1.2, // 3D ball-centre-to-forehead distance that counts as a touch
  CONTACT_T: 0.24, // s from take-off to the top of the jump (= the contact)
  LAND_SEC: 0.14, // after touching down, before he runs again
  VOLLEY_Y_MIN: 0.55,
  VOLLEY_Y_MAX: 1.85, // up to the pickup height (a chest-high ball struck on the full)
  VOLLEY_REACH: 1.7, // >= the pass receiver's pickup reach (1.62): the volley comes first
  ACRO_Y_MIN: 1.15, // nożyce / przewrotka: ball centre this high (up to VOLLEY_Y_MAX) at the meeting point
  ACRO_REACH: 1.35,
  ACRO_CONTACT_T: 0.22, // s from take-off to the strike
  BICYCLE_DOT: 0.35, // ball travelling toward the goal behind him (cos): a bicycle kick, else scissors
  SCISSOR_SEC: 0.98, // take-off, strike, landing on his side, up again
  BICYCLE_SEC: 1.18,
  BICYCLE_ERR_MULT: 1.25,
  DIVE_Y_MIN: 0.5,
  DIVE_Y_MAX: 1.6,
  DIVE_REACH_MIN: 1.2,
  DIVE_REACH: 3.0,
  DIVE_HEAD: 1.45, // body horizontal (pivots at the boots): his head is this far in front of his feet
  DIVE_CONTACT_T: 0.26,
  DIVE_SEC: 1.05, // whole dive incl. the landing on his front and getting up
  LOOKAHEAD: 0.55, // s of ball flight predicted
  MIN_BALL_SPEED: 4.5, // horizontal: a real cross / long ball, not a bobble
  ZONE_X: 16, // attacking zone: this close to the goal line ...
  ZONE_Z: 10.5, // ... and this central
  // shots
  HEADER_SPEED: 14, // + SPEED_SHO * shooting, + SPEED_IN * incoming ball pace
  HEADER_SPEED_SHO: 5,
  VOLLEY_SPEED: 17,
  VOLLEY_SPEED_SHO: 6,
  SPEED_IN: 0.18,
  HEADER_ERR: 0.95, // placement std-dev (m) at 10 m, worst finisher x1.3, best x0.7
  VOLLEY_ERR: 1.7, // first time on the drop: harder to place than a settled shot
  DIVE_ERR: 1.25,
  // other headers
  CLEAR_SPEED: 15,
  CLEAR_VY: 6.8,
  FLICK_VY: 3.4,
  FLICK_RANGE: 20,
  KNOCK_SPEED: 3.2, // no team-mate: knocked down in front of him
  // who goes for it
  AI_ATT_HEADER: 0.85, // AI attacker in the zone, own team's ball
  AI_DEF_HEADER: 0.62, // + DEF_STAT * (def - 60) / 35: AI defending a cross
  AI_DEF_STAT: 0.3,
  AI_VOLLEY: 0.65,
  AI_DIVE: 0.55,
  INTENT_SEC: 1.1, // a press arms the attempt this long
  INTENT_RANGE: 10, // ball within this (horizontal) for a press to count as an aerial attempt
  CD_SEC: 0.4,
});

const T = AERIAL_TUNING;
const PRED_STEP = 1 / 60;
const pred = []; // ball flight samples this frame: { t, x, y, z }

function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function predictFlight(ball) {
  pred.length = 0;
  const probe = { pos: { ...ball.pos }, vel: { ...ball.vel }, curve: ball.curve, curveRise: ball.curveRise, topSpin: ball.topSpin };
  for (let t = PRED_STEP; t <= T.LOOKAHEAD + 1e-6; t += PRED_STEP) {
    advanceFlight(probe, PRED_STEP);
    if (probe.pos.y < 0.1) break;
    pred.push({ t, ...probe.pos });
  }
}

/** Where his body will be after t s of the airborne carry (velocity decays, see stepBody). */
function bodyAt(p, t, k = 2.5) {
  const f = (1 - Math.exp(-k * t)) / k;
  return { x: p.pos.x + p.vel.x * f, z: p.pos.z + p.vel.z * f };
}

/** Closest predicted pass of the ball by this player (first local minimum of the horizontal distance). */
function closestPass(p) {
  let best = null;
  for (const s of pred) {
    const b = bodyAt(p, s.t);
    const d = Math.hypot(s.x - b.x, s.z - b.z);
    if (!best || d < best.d) best = { d, t: s.t, x: s.x, y: s.y, z: s.z, bx: b.x, bz: b.z };
    else if (d > best.d + 0.4) break;
  }
  return best;
}

function inAttackZone(p) {
  const gx = oppGoalX(p.team);
  return Math.abs(gx - p.pos.x) <= T.ZONE_X && Math.abs(p.pos.z) <= T.ZONE_Z;
}

function inOwnHalf(p) {
  return (p.pos.x - ownGoalX(p.team)) * attackDir(p.team) < PITCH.HALF_LENGTH;
}

function shoNorm(p) {
  return clamp(((p.stats?.sho ?? 70) - 60) / 35, 0, 1);
}

/** One roll per player per ball flight: the AI does not re-decide every frame. */
function roll(p, ball, kind) {
  const seq = ball.flightSeq || 0;
  if (!p._aerRoll || p._aerRoll.seq !== seq) p._aerRoll = { seq };
  if (p._aerRoll[kind] === undefined) p._aerRoll[kind] = Math.random(); // header / volley / dive: separate calls
  return p._aerRoll[kind];
}

/** The human's armed attempt: an explicit press, or his first-touch buffer when the ball is his pass. */
function humanIntent(engine, p) {
  if (p.aerialIntent) return p.aerialIntent;
  const buf = engine._firstTouchBuffers?.[p.team];
  if (buf && buf.playerId === p.id) {
    const kind = buf.kind === 'shoot' ? 'shoot' : 'pass';
    return { kind, aimX: buf.aimX, aimZ: buf.aimZ, stick: Boolean(buf.stick), charge: buf.charge, fromBuffer: true };
  }
  return null;
}

function canAct(engine, p, ball) {
  // (a keeper up for a late corner, keeperUp.js, goes up for it like an outfielder)
  if ((p.isGK && !p.keeperUp) || p.scripted || p.sentOff || p.offPitch) return false;
  if (p.aerial || p.aerialCd > 0) return false;
  if (p.stunTimer > 0 || p.tackleTimer > 0 || p.kickTimer > 0.12 || p.skillMove) return false;
  if (ball.pickupCooldown > 0 && ball.pickupIgnoreId === p.id) return false;
  // a corner header duel is on for this ball (setPieceQte.js): the two duellists meet it, nobody else
  const duel = engine.spQte;
  if (duel?.kind === 'header' && !duel.done && duel.seq === (ball.flightSeq || 0)) return false;
  return true;
}

/**
 * What this player would do with a ball of this kind ('header' | 'dive' | 'volley'), or null if he lets it
 * be. Returns { action: 'goal' | 'clear' | 'flick', intent }.
 */
function decide(engine, p, ball, kind) {
  if ((engine.blind || engine.amp) && kind !== 'volley') return null; // BLIND FUTBOL, AMP FUTBOL: nobody heads the ball
  const ownBall = ball.lastTouchTeam === p.team;
  const zone = inAttackZone(p);
  const human = engine.isControlledId(p.id);
  if (human) {
    const intent = humanIntent(engine, p);
    if (intent) {
      if (kind === 'header') {
        if (intent.kind === 'shoot') {
          if (zone) return { action: 'goal', intent };
          // prostopadła górą out of heading range: no flick (it ate the strike and he then took the ball
          // down); he lets it drop and hits it on the (half-)volley (loftedVolley)
          if (engine.isLoftedThroughTo?.(p)) return null;
          return { action: !ownBall && inOwnHalf(p) ? 'clear' : 'flick', intent };
        }
        return { action: 'flick', intent };
      }
      if (intent.kind !== 'shoot') return null; // a pass press on a low ball: the normal first touch
      const distGoal = Math.hypot(oppGoalX(p.team) - p.pos.x, p.pos.z);
      const volleyDist = engine.isLoftedThroughTo?.(p) ? PASS_TUNING.LOFT_VOLLEY_GOAL_DIST : 24;
      if (kind === 'volley' && distGoal < volleyDist) return { action: 'goal', intent };
      if (kind === 'dive' && zone) return { action: 'goal', intent };
      return null;
    }
    // no press: head the opponents' high balls away, take your own ones down as before
    if (kind === 'header' && !ownBall) return { action: inOwnHalf(p) ? 'clear' : 'flick', intent: null };
    return null;
  }
  const r = roll(p, ball, kind);
  if (ownBall) {
    if (!zone) return null; // a team-mate's ball outside the zone: control it
    if (kind === 'header') return r < T.AI_ATT_HEADER ? { action: 'goal', intent: null } : null;
    if (kind === 'volley') return r < T.AI_VOLLEY ? { action: 'goal', intent: null } : null;
    if (kind === 'dive') return r < T.AI_DIVE ? { action: 'goal', intent: null } : null;
    return null;
  }
  if (kind !== 'header') return null;
  const defK = clamp(((p.stats?.def ?? 70) - 60) / 35, 0, 1);
  if (r >= T.AI_DEF_HEADER + T.AI_DEF_STAT * defK) return null;
  return { action: inOwnHalf(p) ? 'clear' : 'flick', intent: null };
}

// ---------------------------------------------------------------------------------------------------
// The airborne body
// ---------------------------------------------------------------------------------------------------

function startAerial(engine, p, kind, pass, plan) {
  const ball = engine.ball;
  const contactT = Math.max(0.12, pass.t);
  const dx = pass.x - pass.bx;
  const dz = pass.z - pass.bz;
  // which side of him the ball comes past (the pose leans into it)
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  const side = dx * fz - dz * fx >= 0 ? 1 : -1;
  const a = {
    kind,
    t: 0,
    contactT,
    side,
    action: plan.action,
    intent: plan.intent,
    done: false,
    seq: ball.flightSeq || 0,
    H: 0,
    headY: pass.y,
    airSec: 2 * contactT,
    dur: 2 * contactT + T.LAND_SEC,
  };
  p.yaw = yawFromDir(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z, p.yaw);
  if (kind === 'header') {
    // always a real leap (a header is never flat-footed); the touch radius covers the extra height
    a.H = clamp(pass.y - T.HEAD_Y + 0.15, T.JUMP_MIN, T.JUMP_MAX);
    a.style = headerStyle(p, plan, a.H, ball, pass.z);
    if (a.style === 'hdGlance') a.side = -Math.sign(ball.vel.z) * attackDir(p.team);
  } else if (ACRO.has(kind)) {
    // nożyce / przewrotka: off the ground, the hips up to the ball, down on his back after the strike
    a.H = clamp(pass.y - 0.85, 0.25, 0.8);
    a.airSec = contactT + 0.3;
    a.dur = kind === 'bicycle' ? T.BICYCLE_SEC : T.SCISSOR_SEC;
  } else {
    // the dive: he launches himself at where the ball will be, head first
    const d = Math.hypot(dx, dz) || 1;
    const reach = Math.max(0, d - T.DIVE_HEAD);
    const sp = reach / contactT;
    p.vel.x = (dx / d) * sp * 0.92 + p.vel.x * 0.08;
    p.vel.z = (dz / d) * sp * 0.92 + p.vel.z * 0.08;
    p.yaw = yawFromDir(dx, dz, p.yaw);
    a.H = clamp(pass.y - 0.55, 0.05, 0.85);
    a.dur = T.DIVE_SEC;
    a.airSec = contactT + 0.18;
  }
  p.aerial = a;
  p.kickTimer = 0;
  p.animState = 'run';
  if (engine.isControlledId(p.id)) {
    p.aerialIntent = null;
    if (engine._firstTouchBuffers?.[p.team]?.playerId === p.id) engine._firstTouchBuffers[p.team] = null;
    engine._resetShotCharge?.(p.team);
  }
}

const ACRO = new Set(['scissor', 'bicycle']);

// A cross still travelling across the face of goal can be redirected
// towards the far post. An explicit aim back against the flight takes priority.
export function headerStyle(p, plan, H, ball, contactZ) {
  if (plan.action === 'clear') return 'hdClear';
  if (plan.action === 'goal') {
    const vz = ball.vel.z;
    const across = Math.abs(vz) > Math.max(5, Math.abs(ball.vel.x) * 0.85);
    const against = plan.intent?.stick && plan.intent.aimZ * Math.sign(vz) < -0.3;
    if (across && contactZ * Math.sign(vz) < -0.55 && !against) return 'hdGlance';
    return H < 0.36 ? 'hdNod' : 'hdPower';
  }
  const intent = plan.intent;
  const wx = intent && Number.isFinite(intent.aimX) ? intent.aimX : attackDir(p.team);
  const wz = intent && Number.isFinite(intent.aimZ) ? intent.aimZ : 0;
  const dot = (wx * Math.sin(p.yaw) + wz * Math.cos(p.yaw)) / (Math.hypot(wx, wz) || 1);
  return dot < -0.35 ? 'hdBack' : 'hdFlick';
}

/** Scissors or a bicycle kick (the ball coming from in front of him toward the goal at his back), or null. */
function acroKind(engine, p, ball) {
  const hs = Math.hypot(ball.vel.x, ball.vel.z) || 1;
  const gx = oppGoalX(p.team) - p.pos.x;
  const gz = -p.pos.z;
  const gl = Math.hypot(gx, gz) || 1;
  const dot = (ball.vel.x * gx + ball.vel.z * gz) / (hs * gl);
  if (dot < -0.5) return null; // coming at him from the goal: a plain volley / chest control
  return dot > T.BICYCLE_DOT ? 'bicycle' : 'scissor';
}

function stepBody(p, dt) {
  const a = p.aerial;
  a.t += dt;
  const k = a.kind === 'dive' ? (a.t < a.airSec ? 0.4 : 7) : 2.5;
  const decay = Math.exp(-k * dt);
  p.vel.x *= decay;
  p.vel.z *= decay;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.speed = Math.hypot(p.vel.x, p.vel.z);
  if (a.kind === 'dive') {
    const u = clamp(a.t / a.airSec, 0, 1);
    p.airY = u < 1 ? a.H * Math.sin(u * Math.PI * 0.5 + u * Math.PI * 0.5) * (1 - u * 0.35) : 0;
  } else {
    const u = clamp(a.t / a.airSec, 0, 1);
    p.airY = u < 1 ? a.H * Math.sin(u * Math.PI) : 0;
  }
  if (a.t >= a.dur) {
    p.aerial = null;
    p.airY = 0;
    p.aerialCd = T.CD_SEC;
  }
}

/** His forehead now (header: above his axis, dive: out in front of him). */
function headPoint(p) {
  const a = p.aerial;
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  if (a.kind === 'dive') return { x: p.pos.x + fx * T.DIVE_HEAD, y: a.headY, z: p.pos.z + fz * T.DIVE_HEAD };
  if (ACRO.has(a.kind)) return { x: p.pos.x + fx * 0.3, y: a.headY, z: p.pos.z + fz * 0.3 }; // the boot
  return { x: p.pos.x + fx * 0.12, y: T.HEAD_Y + (p.airY || 0), z: p.pos.z + fz * 0.12 };
}

// ---------------------------------------------------------------------------------------------------
// The touch
// ---------------------------------------------------------------------------------------------------

function duelScore(engine, p, ball) {
  const s = p.stats || {};
  const ownBall = ball.lastTouchTeam === p.team;
  const stat = ownBall ? (s.sho ?? 70) * 0.6 + (s.pac ?? 70) * 0.4 : (s.def ?? 70);
  const human = engine.isControlledId(p.id) ? 0.06 : 0;
  return (stat - 60) / 35 * 0.45 + Math.random() * 0.8 + human;
}

function aimAtGoal(engine, p, intent, errBase) {
  const gx = oppGoalX(p.team);
  const dist = Math.hypot(gx - p.pos.x, p.pos.z);
  let z;
  if (intent?.stick && Number.isFinite(intent.aimZ) && Math.abs(intent.aimZ) > 0.3) {
    // aimed with the stick: towards that post (the harder he pushes, the closer to it)
    z = Math.sign(intent.aimZ) * (1.2 + Math.min(1, Math.abs(intent.aimZ)) * 1.3);
  } else {
    const gk = engine.players.find((q) => q.isGK && q.team !== p.team);
    const gz = gk ? gk.pos.z : 0;
    const sign = Math.abs(gz) < 0.25 ? (Math.random() < 0.5 ? -1 : 1) : gz > 0 ? -1 : 1;
    z = sign * (1.3 + Math.random() * 1.6);
  }
  const fin = 1.3 - 0.6 * shoNorm(p);
  const trait = p.trait === 'snajper' ? TRAIT_TUNING.SNAJPER_ERR_MULT : 1;
  const timing = Number.isFinite(intent?.errMult) ? intent.errMult : 1; // corner header duel: the press timing (setPieceQte.js)
  z += gauss() * errBase * (0.55 + dist / 22) * fin * trait * timing;
  return { gx, z, dist, fin: fin * trait };
}

function launchFrom(ball, p, vx, vy, vz, opts) {
  // A cross can arrive from either side. Preserve the point of impact
  // instead of snapping the ball to the other side of the player's body.
  const { x, y, z } = ball.pos;
  launchBall(ball, p, vx, vy, vz, opts);
  ball.pos.x = x;
  ball.pos.y = y;
  ball.pos.z = z;
}

function shotAtGoal(engine, p, kind, intent, volleyPerfect = false) {
  const ball = engine.ball;
  // (ZŁOTY WOLEJ: where the boot met it, for the sparks; read before the launch, changes nothing)
  const contact = volleyPerfect ? { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } : null;
  const inSpeed = Math.hypot(ball.vel.x, ball.vel.z);
  const acro = ACRO.has(kind);
  const header = kind !== 'volley' && !acro;
  const errBase =
    kind === 'volley' || acro
      ? T.VOLLEY_ERR * (kind === 'bicycle' ? T.BICYCLE_ERR_MULT : 1)
      : kind === 'dive'
        ? T.DIVE_ERR
        : T.HEADER_ERR;
  const style = kind === 'header' ? p.aerial?.style : null;
  const glance = style === 'hdGlance';
  const lowVolley = kind === 'volley' && ball.pos.y < 1.02;
  const rising = lowVolley && ball.vel.y > 1;
  const aim = glance && !(intent?.stick && Math.abs(intent.aimZ) > 0.3)
    ? { ...intent, stick: true, aimZ: 0.78 * Math.sign(ball.vel.z) }
    : intent;
  const { gx, z, dist, fin } = aimAtGoal(engine, p, aim, errBase);
  let hs = header
    ? T.HEADER_SPEED + T.HEADER_SPEED_SHO * shoNorm(p) + T.SPEED_IN * inSpeed
    : T.VOLLEY_SPEED + T.VOLLEY_SPEED_SHO * shoNorm(p) + T.SPEED_IN * inSpeed * 0.5;
  if (kind === 'dive') hs *= 0.82;
  if (glance) hs *= 0.88;
  if (style === 'hdNod') hs *= 0.92;
  if (lowVolley) hs *= rising ? 1.08 : 1.03;
  if (intent?.charge) hs *= 0.9 + 0.2 * clamp(intent.charge, 0, 1);
  // A glance carries across the keeper. A short nod is directed down.
  const height = Math.random();
  let ty = header ? 0.35 + height * 1.1 : 0.5 + height * 1.7;
  if (glance) ty = 1.35 + height * 0.95;
  if (style === 'hdNod') ty = 0.2 + height * 0.5;
  if (lowVolley) ty = (rising ? 0.75 : 0.35) + height * 0.85;
  ty += gauss() * (header ? 0.3 : 0.45) * fin;
  ty = Math.max(0.15, ty);
  const dx = gx - ball.pos.x;
  const dz = z - ball.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const nx = dx / d;
  const nz = dz / d;
  // Horizontal velocity decays exponentially in flight.
  const flightT = Math.max(0.12, -Math.log(Math.max(0.1, 1 - AIR_DRAG * d / hs)) / AIR_DRAG);
  const y0 = ball.pos.y;
  const vy = clamp((ty - y0 - 0.5 * GRAVITY * flightT * flightT) / flightT, -9, header ? 6 : 9);
  const vx = nx * hs;
  const vz = nz * hs;
  // a bicycle kick goes back over his head: he keeps facing away from the goal
  p.yaw = kind === 'bicycle' ? yawFromDir(-vx, -vz, p.yaw) : yawFromDir(vx, vz, p.yaw);
  if (kind === 'volley') {
    p.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    p.animState = 'kick';
    p.kickKind = lowVolley ? 'lowVolley' : 'volley';
    p.kickPower = 0.85;
  }
  launchFrom(ball, p, vx, vy, vz, {
    isShot: true, pickupCooldown: 0.25, shotPower: header ? 0.6 : 0.85,
    topSpin: lowVolley ? 2.8 : style === 'hdPower' ? 1.4 : 0,
    curve: glance ? -Math.sign(ball.vel.z) * attackDir(p.team) * 2.2 : 0,
  });
  ball.aerialShot = { seq: ball.shotSeq, kind };
  engine.stats.shots[p.team] += 1;
  const cross = predictBallCrossing(ball, gx, 3.0);
  if (cross && Math.abs(cross.z) <= PITCH.GOAL_HALF_WIDTH - 0.05 && cross.y <= PITCH.GOAL_HEIGHT) {
    engine.stats.onTarget[p.team] += 1;
  }
  engine._hitStop(FEEL_TUNING.HIT_STOP_SHOT * (header ? 0.7 : acro ? 1.25 : 1));
  if (engine.isHumanTeam(p.team)) engine._requestShake(FEEL_TUNING.SHAKE_SHOT * 0.8);
  engine._emitEvent({
    type: 'shot',
    kind, // 'header' | 'dive' | 'volley' | 'scissor' | 'bicycle'
    style: kind,
    team: p.team,
    power: header ? 0.72 : 0.9,
    playerId: p.id,
    pos: { ...p.pos },
    dist,
    // ZŁOTY WOLEJ: feedback only (where the boot met it + the strike's ground direction, for the sparks / camera)
    ...(volleyPerfect ? { volleyPerfect: true, contact, dir: { x: nx, z: nz } } : {}),
  });
}

function clearHeader(engine, p) {
  const ball = engine.ball;
  const ax = attackDir(p.team);
  const zs = Math.abs(ball.pos.z) > 1 ? Math.sign(ball.pos.z) : Math.random() < 0.5 ? -1 : 1;
  let dx = ax * (0.8 + Math.random() * 0.25);
  let dz = zs * (0.45 + Math.random() * 0.4);
  const d = Math.hypot(dx, dz);
  dx /= d;
  dz /= d;
  const hs = T.CLEAR_SPEED + Math.random() * 2.5;
  launchFrom(ball, p, dx * hs, T.CLEAR_VY + Math.random() * 1.5, dz * hs, { pickupCooldown: 0.3 });
  p.yaw = yawFromDir(dx, dz, p.yaw);
  engine._emitEvent({ type: 'kick', kind: 'header', clear: true, team: p.team, power: 0.55, playerId: p.id, pos: { ...ball.pos } });
}

function flickHeader(engine, p, intent) {
  const ball = engine.ball;
  const ax = attackDir(p.team);
  let wx = intent && Number.isFinite(intent.aimX) ? intent.aimX : ax;
  let wz = intent && Number.isFinite(intent.aimZ) ? intent.aimZ : 0;
  const wl = Math.hypot(wx, wz) || 1;
  wx /= wl;
  wz /= wl;
  let best = null;
  let bestScore = -Infinity;
  for (const q of engine.players) {
    if (q.team !== p.team || q === p || q.isGK || q.sentOff || q.offPitch) continue;
    const dx = q.pos.x - p.pos.x;
    const dz = q.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 3.5 || d > T.FLICK_RANGE) continue;
    const dot = (dx * wx + dz * wz) / d;
    if (dot < 0.35) continue;
    let near = 99;
    for (const o of engine.players) if (o.team !== p.team && !o.offPitch) near = Math.min(near, Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z));
    const score = dot * 2 + Math.min(near, 5) * 0.35 - d * 0.04 + (dx * ax > 0 ? 0.3 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }
  const y0 = ball.pos.y;
  if (best) {
    const tx = best.pos.x + best.vel.x * 0.5;
    const tz = best.pos.z + best.vel.z * 0.5;
    const vy = T.FLICK_VY;
    const g = -GRAVITY;
    const t = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0.1, y0 - 0.6))) / g;
    const boost = 1 + AIR_DRAG * t * 0.5;
    const vx = ((tx - ball.pos.x) / t) * boost;
    const vz = ((tz - ball.pos.z) / t) * boost;
    launchFrom(ball, p, vx, vy, vz, { passTargetId: best.id, pickupCooldown: 0.22 });
    // (a flick-on over his head: he lands still facing where the ball came from)
    if (p.aerial?.style !== 'hdBack') p.yaw = yawFromDir(vx, vz, p.yaw);
    if (engine.isHumanTeam(p.team) && engine.isControlledId(p.id)) engine._setControlled(best.id, p.team);
  } else {
    launchFrom(ball, p, wx * T.KNOCK_SPEED, 1.8, wz * T.KNOCK_SPEED, { pickupCooldown: 0.12 });
    ball.pickupIgnoreId = null; // he can run onto his own knock-down
  }
  engine._emitEvent({ type: 'kick', kind: 'header', team: p.team, power: 0.45, playerId: p.id, pos: { ...ball.pos } });
}

function touch(engine, p) {
  const a = p.aerial;
  a.done = true;
  if (a.action === 'goal') shotAtGoal(engine, p, a.kind, a.intent);
  else if (a.action === 'clear') clearHeader(engine, p);
  else flickHeader(engine, p, a.intent);
  engine._emitEvent({ type: 'aerial', kind: a.kind, action: a.action, team: p.team, playerId: p.id, pos: { ...engine.ball.pos } });
}

// ---------------------------------------------------------------------------------------------------
// Per frame
// ---------------------------------------------------------------------------------------------------

/** Called every 'playing' frame after the ball physics and the keeper, before the normal pickup. */
export function stepAerials(engine, dt) {
  const ball = engine.ball;
  for (const p of engine.players) {
    if (p.aerialCd > 0) p.aerialCd = Math.max(0, p.aerialCd - dt);
    if (p.aerialIntent) {
      p.aerialIntent.t -= dt;
      if (p.aerialIntent.t <= 0 || ball.ownerId) p.aerialIntent = null;
    }
    if (p.aerial) stepBody(p, dt);
  }
  if (ball.ownerId || ball.superShot || ball.hyperShot || engine.shootout || engine.setPiece) return;
  if (ball.reservedTimer > 0) return; // a rainbow flick in the air is the flicker's ball

  // 1. players in the air: the touch (a duel when two meet it in the same moment)
  let contenders = null;
  for (const p of engine.players) {
    const a = p.aerial;
    if (!a || a.done || a.duel) continue; // a corner header duel is resolved by setPieceQte.js
    if (a.seq !== (ball.flightSeq || 0)) {
      a.done = true; // someone else touched it: he jumps at nothing
      continue;
    }
    if (a.t < a.contactT - 0.12) continue;
    if (a.t > a.contactT + 0.12) {
      a.done = true; // missed it
      continue;
    }
    const h = headPoint(p);
    const d = Math.hypot(ball.pos.x - h.x, ball.pos.y - h.y, ball.pos.z - h.z);
    if (d <= T.CONTACT_R) (contenders ||= []).push(p);
  }
  if (contenders) {
    let winner = contenders[0];
    if (contenders.length > 1) {
      let best = -Infinity;
      for (const p of contenders) {
        const s = duelScore(engine, p, ball);
        if (s > best) {
          best = s;
          winner = p;
        }
      }
      for (const p of contenders) if (p !== winner) p.aerial.done = true;
      engine._emitEvent({ type: 'aerial_duel', team: winner.team, playerId: winner.id, pos: { ...ball.pos } });
    }
    touch(engine, winner);
    return;
  }

  // 2. take-offs and first-time volleys
  const hs = Math.hypot(ball.vel.x, ball.vel.z);
  // prostopadła górą: its receiver with a shot armed (a slow ball after the backspin bounce still counts)
  const loft = loftedStriker(engine, ball);
  if ((hs < T.MIN_BALL_SPEED && !loft) || ball.pos.y < T.VOLLEY_Y_MIN - 0.1) return;
  if (ball.shotInFlight && hs > 24) return; // a hard shot: blocks are the pickup's job
  if (loft && loftedVolley(engine, loft, ball, hs)) return;
  if (hs < T.MIN_BALL_SPEED) return;
  predictFlight(ball);
  if (!pred.length) return;
  for (const p of engine.players) {
    if (!canAct(engine, p, ball)) continue;
    const near = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
    if (near > 12) continue;

    // nożyce / przewrotka: a chest-high ball he meets in the air in ACRO_CONTACT_T (before the plain volley)
    const acroPass = closestPass(p);
    const acro = acroPass ? acroKind(engine, p, ball) : null;
    if (
      acro &&
      !ball.shotInFlight &&
      acroPass.d <= T.ACRO_REACH &&
      acroPass.y >= T.ACRO_Y_MIN &&
      acroPass.y <= T.VOLLEY_Y_MAX &&
      acroPass.t >= 0.1 &&
      acroPass.t <= T.ACRO_CONTACT_T + dt * 0.5
    ) {
      const plan = decide(engine, p, ball, 'volley');
      if (plan?.action === 'goal') {
        startAerial(engine, p, acro, acroPass, plan);
        continue;
      }
    }

    // volley: the ball is dropping into his reach right now
    if (
      near <= T.VOLLEY_REACH &&
      ball.pos.y >= T.VOLLEY_Y_MIN &&
      ball.pos.y <= T.VOLLEY_Y_MAX &&
      ball.vel.y < 1.0 &&
      !ball.shotInFlight
    ) {
      const plan = decide(engine, p, ball, 'volley');
      if (plan) {
        const golden = isGoldenVolley(engine, p, ball); // ZŁOTY WOLEJ: the press timing, nothing else
        if (engine.isControlledId(p.id)) {
          p.aerialIntent = null;
          if (engine._firstTouchBuffers?.[p.team]?.playerId === p.id) engine._firstTouchBuffers[p.team] = null;
          engine._resetShotCharge?.(p.team);
        }
        const at = golden ? { ...ball.pos } : null;
        shotAtGoal(engine, p, 'volley', plan.intent, golden);
        p.aerialCd = T.CD_SEC;
        engine._emitEvent({
          type: 'aerial',
          kind: 'volley',
          action: 'goal',
          team: p.team,
          playerId: p.id,
          pos: { ...ball.pos },
          ...(golden ? { volleyPerfect: true, contact: at } : {}),
        });
        return;
      }
    }

    const pass = closestPass(p);
    if (!pass) continue;
    // header: the ball comes past his head in CONTACT_T
    if (
      pass.d <= T.HEAD_REACH &&
      pass.y >= T.HEAD_BAND_MIN &&
      pass.y <= T.HEAD_BAND_MAX &&
      pass.t <= T.CONTACT_T + dt * 0.5
    ) {
      const plan = decide(engine, p, ball, 'header');
      if (plan) startAerial(engine, p, 'header', pass, plan);
      continue;
    }
    // diving header: lower and just out of reach, in the attacking zone
    if (
      pass.d >= T.DIVE_REACH_MIN &&
      pass.d <= T.DIVE_REACH &&
      pass.y >= T.DIVE_Y_MIN &&
      pass.y <= T.DIVE_Y_MAX &&
      pass.t <= T.DIVE_CONTACT_T + dt * 0.5 &&
      !ball.shotInFlight &&
      inAttackZone(p)
    ) {
      const plan = decide(engine, p, ball, 'dive');
      if (plan) startAerial(engine, p, 'dive', pass, plan);
    }
  }
}

/** The human's receiver of a lofted through ball with a shot armed (press / buffer), or null. */
function loftedStriker(engine, ball) {
  if (ball.ownerId || ball.shotInFlight || ball.passTargetId == null) return null;
  const p = engine.players.find((q) => q.id === ball.passTargetId);
  if (!p || p.isGK || !engine.isControlledId(p.id) || !engine.isLoftedThroughTo?.(p)) return null;
  if (!canAct(engine, p, ball)) return null;
  return humanIntent(engine, p)?.kind === 'shoot' ? p : null;
}

/**
 * Prostopadła górą struck first time (PASS_TUNING.LOFT_VOLLEY_*): on the full as it drops (a higher contact
 * than the plain volley) or on the half-volley as it rises off the bounce, from a little further away (he
 * lunges onto it). Returns true when he struck it.
 */
function loftedVolley(engine, p, ball, hs) {
  const P = PASS_TUNING;
  const y = ball.pos.y;
  const near = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
  if (near > P.LOFT_VOLLEY_REACH || hs < P.LOFT_VOLLEY_MIN_SPEED) return false;
  if (y < T.VOLLEY_Y_MIN || y > P.LOFT_VOLLEY_Y_MAX) return false;
  const dropping = ball.vel.y < 1.0;
  const halfVolley = !dropping && y <= P.LOFT_HALF_VOLLEY_Y_MAX;
  if (!dropping && !halfVolley) return false;
  const plan = decide(engine, p, ball, 'volley');
  if (plan?.action !== 'goal') return false;
  // the lunge: he stretches onto it (the strike launches the ball from where it is, at most ~1 m off his boot)
  if (near > 1.0) {
    const k = (near - 0.95) / near;
    p.pos.x += (ball.pos.x - p.pos.x) * k;
    p.pos.z += (ball.pos.z - p.pos.z) * k;
  }
  const golden = isGoldenVolley(engine, p, ball); // ZŁOTY WOLEJ (feedback only)
  p.aerialIntent = null;
  if (engine._firstTouchBuffers?.[p.team]?.playerId === p.id) engine._firstTouchBuffers[p.team] = null;
  engine._resetShotCharge?.(p.team);
  const at = golden ? { ...ball.pos } : null;
  shotAtGoal(engine, p, 'volley', plan.intent, golden);
  p.aerialCd = T.CD_SEC;
  engine._emitEvent({
    type: 'aerial',
    kind: 'volley',
    action: 'goal',
    team: p.team,
    playerId: p.id,
    pos: { ...ball.pos },
    ...(golden ? { volleyPerfect: true, contact: at } : {}),
  });
  return true;
}

/**
 * The human pressed shoot / lob without the ball while it is in the air near him: arm an aerial attempt
 * instead of a tackle into thin air. Returns true when the press was taken.
 */
export function armAerialIntent(engine, p, kind, aimX, aimZ, stick = false) {
  const ball = engine.ball;
  if (ball.ownerId || p.isGK) return false;
  const airborne = ball.pos.y > 0.9 || ball.vel.y > 2;
  if (!airborne) return false;
  if (Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z) > T.INTENT_RANGE) return false;
  p.aerialIntent = { kind, aimX, aimZ, stick, t: T.INTENT_SEC };
  if (kind === 'shoot') markVolleyPress(p); // ZŁOTY WOLEJ: when the strike was pressed
  return true;
}

/** setPieceQte.js: the winner of a corner header duel meets the ball now (his p.aerial is set up). */
export function aerialDuelTouch(engine, p) {
  if (p?.aerial) touch(engine, p);
}

export function resetAerial(p) {
  p.hdDuel = false;
  p.aerial = null;
  p.aerialIntent = null;
  p.aerialCd = 0;
  p.airY = 0;
}

export function aerialSnapshot(p) {
  const a = p.aerial;
  if (!a) return null;
  return { kind: a.kind, t: Math.round(a.t * 100) / 100, contactT: Math.round(a.contactT * 100) / 100, side: a.side, style: a.style || null };
}
