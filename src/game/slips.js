// POŚLIZG: on a wet (rain) or snowy pitch a player who turns hard or stops dead at full speed, or bursts into a
// sprint, now and then loses his footing (only then, never while just running): his boots go out from under him, he lands on his backside (playerMesh.js 'slip'), slides
// on a little and gets up. A carrier who slips loses the ball (it rolls on the way he was going).
//
// OFFLINE ONLY: the online server builds the same MatchEngine and never sets `slipsEnabled` (main.js sets it
// for the matches it runs itself), so online play is untouched. Clear nights and mist: never.
//
// Engine side: stepSlips(engine, dt) once per live-play frame after every player has moved (MatchEngine,
// after the collisions). Each player keeps a smoothed velocity; a frame whose velocity turns away from it by
// more than TURN_DEG (a cut) or drops under STOP_KEEP of it (a stop) while that smoothed speed is at least
// MIN_SPEED, or runs BURST_GAIN ahead of it at BURST_SPEED or more (a burst into a sprint), is one "risky
// move", counted once per RISK_REARM_SEC, and each risky move slips with the weather's chance.
// Emits { type: 'slip', ... } (world.js splash / snow spray, audio.js, brickBurst.js pop).
import { WEATHER_RULES } from './weatherRules.js';
import { WINTER_SURFACE, WINTER_TUNING, iceAt, FROST_SURFACE, FROST_TUNING } from './winterPitch.js'; // ZIMOWA MURAWA: ice; MROŹNA MURAWA

export const SLIP_TUNING = Object.freeze({
  CHANCE: Object.freeze({ rain: 0.05, snow: 0.065 }), // per risky move (scripts/sim_slips.mjs: ~4 in a match of 2 x 2 min, cuts ~2, bursts ~1)
  CONTROLLED_MULT: 0.5, // the man under the player's own control slips half as often (it is his input)
  MIN_SPEED: 6.4, // u/s smoothed speed: a fast run / sprint (jog tops out ~6.7, sprint 8.3-9.7)
  TURN_DEG: 62, // a cut sharper than this...
  STOP_KEEP: 0.4, // ...or a stop to under this share of the speed
  BURST_SPEED: 6.2, // ...or a burst into a sprint: at least this fast...
  BURST_GAIN: 2.6, // ...and this much faster than a moment ago (u/s over the smoothed speed)...
  BURST_FROM: 4.2, // ...starting from a jog or less (the smoothed speed under this)
  BURST_MULT: 0.12, // a burst trips him less often than a cut / stop
  SMOOTH_SEC: 0.2, // time constant of the smoothed velocity
  RISK_REARM_SEC: 0.6, // one cut is one roll
  PLAYER_COOLDOWN_SEC: 16, // the same man again only after this long
  MATCH_GAP_SEC: 5, // and never two slips within this of each other
  STUN_SEC: 1.15, // on the floor and getting up (the slip pose, playerMesh.js)
  SLIDE_KEEP: 0.7, // share of his speed he slides on with
  BALL_KEEP: 0.85, // a carrier's ball rolls on at this share of his speed...
  BALL_SPREAD: 1.4, // ...with this much sideways scatter (u/s)
  BALL_IGNORE_SEC: 0.5, // he cannot touch it again before this
});

const S = SLIP_TUNING;

// ROZWAŁKA (game/mayhem.js): the pitch is slick whatever the weather and the players go down all the time
// (scripts/sim_mayhem.mjs counts them)
export const MAYHEM_SLIP = Object.freeze({
  CHANCE: 0.3, // per risky move
  CONTROLLED_MULT: 0.6,
  BURST_MULT: 0.3,
  PLAYER_COOLDOWN_SEC: 5,
  MATCH_GAP_SEC: 1.2,
});

/** 'rain' | 'snow' when the pitch is slippery now, else null. */
export function slipSurface() {
  const k = WEATHER_RULES.kind;
  return k === 'rain' || k === 'snow' ? k : null;
}

function eligible(engine, p) {
  return (
    !p.isGK &&
    !p.mayhemGiant &&
    !p.sentOff &&
    !p.scripted &&
    !p.aerial &&
    !p.passTurn &&
    !p.kickWind &&
    !p.skillMove &&
    !(p.stunTimer > 0) &&
    !(p.tackleTimer > 0) &&
    !(p.kickTimer > 0) &&
    !p.oneTwo
  );
}

/** Per live-play frame (MatchEngine). */
export function stepSlips(engine, dt) {
  if (!engine.slipsEnabled || dt <= 0) return;
  const mh = engine.mayhem ? MAYHEM_SLIP : null;
  // (MROŹNA MURAWA, winterPitch.js: the frozen pitch is slippery whatever the sky)
  const surface = slipSurface() || (mh ? 'rain' : FROST_SURFACE.on ? 'frost' : null);
  const live = engine.phase === 'playing' && !engine.setPiece && !engine.setPieceLive && !engine.windDown;
  const a = 1 - Math.exp(-dt / S.SMOOTH_SEC);
  const cosTurn = Math.cos((S.TURN_DEG * Math.PI) / 180);
  if (engine._slipGap > 0) engine._slipGap = Math.max(0, engine._slipGap - dt);
  for (const p of engine.players) {
    const vx = p.vel.x;
    const vz = p.vel.z;
    if (p._slipVx == null) {
      p._slipVx = vx;
      p._slipVz = vz;
    }
    if (p._slipArm > 0) p._slipArm = Math.max(0, p._slipArm - dt);
    if (p._slipCd > 0) p._slipCd = Math.max(0, p._slipCd - dt);
    const fx = p._slipVx;
    const fz = p._slipVz;
    p._slipVx += (vx - fx) * a;
    p._slipVz += (vz - fz) * a;
    if (!surface || !live || p._slipArm > 0 || !eligible(engine, p)) continue;
    const fs = Math.hypot(fx, fz);
    const vs = Math.hypot(vx, vz);
    const burst = vs >= S.BURST_SPEED && vs - fs >= S.BURST_GAIN && fs < S.BURST_FROM;
    if (fs < S.MIN_SPEED && !burst) continue;
    const fast = fs >= S.MIN_SPEED;
    const turned = fast && vs > 0.5 && (vx * fx + vz * fz) / (vs * fs) < cosTurn;
    const stopped = fast && vs < fs * S.STOP_KEEP;
    if (!turned && !stopped && !burst) continue;
    p._slipArm = S.RISK_REARM_SEC;
    if (p._slipCd > 0 || engine._slipGap > 0) continue;
    let chance = mh ? mh.CHANCE : surface === 'frost' ? FROST_TUNING.SLIP_CHANCE : S.CHANCE[surface] || 0;
    if (engine.isControlledId?.(p.id)) chance *= (mh || S).CONTROLLED_MULT;
    if (!turned && !stopped) chance *= (mh || S).BURST_MULT;
    if (WINTER_SURFACE.on) chance = Math.min(1, chance * (1 + (WINTER_TUNING.ICE_SLIP_MULT - 1) * iceAt(p.pos.x, p.pos.z))); // (on ice: far more often)
    if (Math.random() >= chance) continue;
    // the boots go the way he was going (a cut / stop) or the way he pushes off (a burst)
    const kind = turned ? 'cut' : stopped ? 'stop' : 'burst';
    if (kind === 'burst') slip(engine, p, vx / vs, vz / vs, vs, surface, kind);
    else slip(engine, p, fx / fs, fz / fs, fs, surface, kind);
  }
}

function slip(engine, p, dx, dz, speed, surface, kind = 'cut') {
  const ball = engine.ball;
  const T = engine.mayhem ? MAYHEM_SLIP : S;
  p._slipCd = T.PLAYER_COOLDOWN_SEC;
  engine._slipGap = T.MATCH_GAP_SEC;
  p.stunTimer = Math.max(p.stunTimer || 0, S.STUN_SEC);
  p.slipT = S.STUN_SEC; // the visual reads it with the stun: the slip pose, not a stumble
  p.vel.x = dx * speed * S.SLIDE_KEEP;
  p.vel.z = dz * speed * S.SLIDE_KEEP;
  p.speed = speed * S.SLIDE_KEEP;
  p.animState = 'idle';
  const lostBall = Boolean(p.hasBall && ball.ownerId === p.id);
  if (lostBall) {
    p.hasBall = false;
    ball.ownerId = null;
    ball.passTargetId = null;
    const side = (Math.random() * 2 - 1) * S.BALL_SPREAD;
    ball.vel.x = dx * speed * S.BALL_KEEP - dz * side;
    ball.vel.z = dz * speed * S.BALL_KEEP + dx * side;
    ball.vel.y = 0.8;
    ball.pickupCooldown = S.BALL_IGNORE_SEC;
    ball.pickupIgnoreId = p.id;
  }
  engine._emitEvent({
    type: 'slip',
    team: p.team,
    playerId: p.id,
    player: p.data,
    pos: { x: p.pos.x, y: 0, z: p.pos.z },
    dir: { x: dx, z: dz },
    speed,
    surface,
    kind, // 'cut' | 'stop' | 'burst' (what tripped him)
    lostBall,
  });
}

/** Tests / debug (?debug=1 window.__slip): `p` slips right now, the way he is facing or running. */
export function forceSlip(engine, p, surface = slipSurface() || 'rain') {
  if (!p) return false;
  const sp = Math.hypot(p.vel.x, p.vel.z);
  const dx = sp > 0.5 ? p.vel.x / sp : Math.sin(p.yaw || 0);
  const dz = sp > 0.5 ? p.vel.z / sp : Math.cos(p.yaw || 0);
  slip(engine, p, dx, dz, Math.max(sp, 7.5), surface);
  return true;
}
