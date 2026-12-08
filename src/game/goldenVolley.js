// ZŁOTY WOLEJ — the clean strike on the volley, as GAME FEEL ONLY. A cross, a corner or a lob drops onto the
// human's controlled player: a shrinking ring under where the ball will meet him (scene/ballContact.js
// VolleyRing) turns gold in the last WINDOW_SEC before it gets into his reach, and a shot press inside that
// gold moment marks the volley he strikes with it as perfect (`volleyPerfect: true` on its 'shot' and
// 'aerial' events). That flag is all it does: the strike itself (aerials.js shotAtGoal: pace, aim, error,
// height) is the very same code with the very same random draws as any other volley, so it scores exactly as
// often as it did before (scripts/sim_golden_volley.mjs checks the outcomes against the code without it).
// What it buys is the feel: a deep instep thump (audio.js), sparks off the boot (brickBurst.js), a ~35 ms
// camera punch on this device only (camera.js; the engine, the clock and the server never see it) and a
// short hard buzz (haptics.js).
//
// Engine side (the online server marks the press itself: no protocol change): markVolleyPress at the shot
// press (MatchEngine receiving branch, aerials.js armAerialIntent), tickVolleyPress every frame,
// isGoldenVolley when the volley is struck.

export const GOLDEN_VOLLEY_TUNING = Object.freeze({
  WINDOW_SEC: 0.18, // the press at most this long before the strike (the ball entering his volley reach)
  // ball centre height at the strike (m): a real volley off the ground (the brief's ~0.6-1.5 m of boot height;
  // the engine strikes a dropping ball the frame it enters its volley band, so most centres are 1.5-1.85)
  CONTACT_Y_MIN: 0.55,
  CONTACT_Y_MAX: 1.85, // = AERIAL_TUNING.VOLLEY_Y_MAX
  // the ring (client): where / when the dropping ball gets into his reach (the engine's volley band)
  RING_LOOKAHEAD: 0.8, // s of ball flight predicted
  RING_REACH: 1.7, // = AERIAL_TUNING.VOLLEY_REACH
  RING_MIN_BALL_SPEED: 4.5, // = AERIAL_TUNING.MIN_BALL_SPEED
  RING_GOAL_DIST: 24, // he volleys at goal from this close (aerials.js decide)
});

const G = GOLDEN_VOLLEY_TUNING;

/** The human pressed shoot for a ball in the air near him (his age counter starts). */
export function markVolleyPress(p) {
  if (p) p.volleyPressAge = 0;
}

/** Per frame for every player (MatchEngine._tickPlayerTimers). */
export function tickVolleyPress(p, dt) {
  if (p.volleyPressAge != null) {
    p.volleyPressAge += dt;
    if (p.volleyPressAge > 3) p.volleyPressAge = null;
  }
}

/**
 * Was the volley `p` strikes right now pressed in the gold moment? Read-only (no random draws, no state the
 * strike uses); the press is used up by the strike.
 */
export function isGoldenVolley(engine, p, ball) {
  const age = p?.volleyPressAge;
  if (age == null) return false;
  p.volleyPressAge = null;
  if (!engine.isControlledId?.(p.id) || !engine.isHumanTeam?.(p.team)) return false;
  const y = ball.pos.y;
  return age <= G.WINDOW_SEC + 1e-6 && y >= G.CONTACT_Y_MIN && y <= G.CONTACT_Y_MAX;
}

const VOLLEY_Y_MIN = 0.55; // = AERIAL_TUNING.VOLLEY_Y_MIN / VOLLEY_Y_MAX (the engine's volley band)
const VOLLEY_Y_MAX = 1.85;
const STEP = 1 / 120;

/**
 * Presentation / test helper (reads the state, changes nothing): when and where a ball in flight gets into
 * `p`'s volley reach (horizontal RING_REACH from where he will be, height in the volley band, dropping), as
 * { t, x, y, z }, or null within RING_LOOKAHEAD. Same flight integration as aerials.js predictFlight.
 * `ball` / `p` may be engine objects or snapshot ones ({ pos, vel }).
 */
export function predictVolleyContact(ball, p, airDrag = 0.26, gravity = -24) {
  if (!ball?.pos || !ball.vel || !p?.pos) return null;
  if (ball.ownerId || ball.shotInFlight) return null;
  let x = ball.pos.x;
  let y = ball.pos.y;
  let z = ball.pos.z;
  let vx = ball.vel.x;
  let vy = ball.vel.y;
  let vz = ball.vel.z;
  if (Math.hypot(vx, vz) < G.RING_MIN_BALL_SPEED) return null;
  const pvx = p.vel?.x || 0;
  const pvz = p.vel?.z || 0;
  const inZone = (t) => {
    if (y < VOLLEY_Y_MIN || y > VOLLEY_Y_MAX || vy >= 1) return false;
    const k = 2.5; // his run eases off (aerials.js bodyAt)
    const f = (1 - Math.exp(-k * t)) / k;
    return Math.hypot(x - (p.pos.x + pvx * f), z - (p.pos.z + pvz * f)) <= G.RING_REACH;
  };
  if (inZone(0)) return { t: 0, x, y, z };
  const air = Math.exp(-airDrag * STEP);
  for (let t = STEP; t <= G.RING_LOOKAHEAD + 1e-6; t += STEP) {
    vy += gravity * STEP;
    vx *= air;
    vz *= air;
    x += vx * STEP;
    y += vy * STEP;
    z += vz * STEP;
    if (y < 0.1) return null;
    if (inZone(t)) return { t, x, y, z };
  }
  return null;
}
