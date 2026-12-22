// ZASTAWIENIE PIŁKI CIAŁEM (Ochrona piłki / hold-up play): the human's man on the ball holds F (keyboard), the
// tactic trigger LT / L2 on a pad (a short click of it still changes the tactic, controls.js) or the touch
// ZASTAW button, and holds the ball up: he turns his back to the nearest opponent, sinks his weight (wide arms,
// bent knees: playerMesh.js CUES.shield via bodyLanguage.js) and shuffles at walking pace, the ball on his far
// side. It buys a second for the KLEPKA (any pass, shot or skill move still goes from it) or draws a foul.
//
//   - a clean challenge on a shielding man is much harder (passive steals, a lunge that reaches the ball, a
//     body check: the *_MULT below, MatchEngine._resolveBallInteractions);
//   - a lunge through his back is a foul more often (fouls.js checkTackleFoul FOUL_BEHIND_MULT), and a pressing
//     AI defender stuck behind him loses patience and goes through him now and then (ai.js aiPressCarrier,
//     PROVOKE_*): a free kick, or PRZYWILEJ KORZYŚCI;
//   - it costs breath: stamina drains while he holds it (DRAIN) and there is no shielding with an empty tank
//     (MIN_STAMINA, back from RESUME_STAMINA), so it cannot be held all match;
//   - it wears off: held for FADE_FROM..FADE_TO s his protection fades to nothing and he turns with the man
//     round him ever more slowly (TURN -> TURN_TIRED). Letting go for a blink does not refresh it: the legs come
//     back at REST a second (stepHoldUp);
//   - PODWOJENIE: a rival who holds it up like that (or just stands on the ball, holdUpT) near the goal of a
//     human's team brings the nearest AI team-mate round to the ball side of him, and the same button held
//     WITHOUT the ball calls the team-mate in at once, anywhere (ai.js CASE 4, PRESS_TUNING.DOUBLE_*);
//   - an opponent leaning into his back: a dull shoulder thump ('shield_bump' event: audio.playShieldThud,
//     haptics.js, a bump on both figures in bodyLanguage.js), at most every BUMP_COOLDOWN.
//
// Engine-side (server-authoritative online): the input is HOLD_SHIELD in remoteInput.js, the state the
// player's `shield` flag in the snapshot (the pose reads it). Offline and online alike.
import { clamp } from './physics.js';
import { lerpAngle, yawFromDir, brakeRun } from './ai.js';

export const SHIELD_TUNING = Object.freeze({
  RANGE: 4.6, // the nearest opponent this close: back to him
  SPEED: 2.3, // walking pace while holding it up (u/s; a jog is ~6.5)
  ACCEL: 7, // 1/s velocity blend
  TURN: 9, // 1/s yaw approach (back to the man)
  DRAIN: 0.075, // stamina per second while shielding (a full tank: ~11 s)
  MIN_STAMINA: 0.1, // below this he cannot hold it up any more...
  RESUME_STAMINA: 0.22, // ...until he has this much again
  // a clean challenge on a shielding man
  PASSIVE_MULT: 0.45, // passive (body contact) steal chance x
  WIN_MULT: 0.65, // a lunge that reaches the ball from behind / the side: win chance x
  WIN_FRONT: 0.35, // ("behind / the side": the tackler is less than this in front of his facing)
  BODY_WIN_MULT: 0.45, // a body check knocking him off it: x
  FOUL_BEHIND_MULT: 1.25, // a lunge through his back: foul chance x (fouls.js)
  // anti-spam: held on and on, the legs go: the protection fades back to nothing between these (s held)
  FADE_FROM: 2.5,
  FADE_TO: 6,
  REST: 0.5, // ...and come back at this many s per s once he lets go (no refreshing it with a tap)
  TURN_TIRED: 1.8, // 1/s yaw approach with the protection gone: a man running round him gets to the ball
  // drawing the foul: a pressing AI defender stuck behind him (ai.js)
  PROVOKE_ENGAGE_SEC: 0.7, // up against him this long...
  PROVOKE_P: 0.045, // ...then per tackle check he may go through the man (never in his own box: ai.js)
  PROVOKE_BEHIND_COS: 0.2, // only from behind / the side (cos vs the shielder's facing <= this)
  // the shoulder thump
  BUMP_GAP: 1.8, // an opponent this close to his back
  BUMP_CLOSING: 0.6, // ...and leaning in (closing speed u/s) or standing on him
  BUMP_COOLDOWN: 0.75,
});

const S = SHIELD_TUNING;

/** May `p` shield now (on the ball, an outfielder, breath left)? Keeps the stamina hysteresis on p.shieldTired. */
export function canShield(p) {
  if (!p || !p.hasBall || p.isGK || p.kickWind || p.stunTimer > 0 || p.tackleTimer > 0) return false;
  if (p.stamina < S.MIN_STAMINA) p.shieldTired = true;
  else if (p.stamina >= S.RESUME_STAMINA) p.shieldTired = false;
  return !p.shieldTired;
}

/** The opponent he holds the ball up against: the nearest outfielder of the other side within RANGE, or null. */
export function shieldThreat(engine, p) {
  let best = null;
  let bd = S.RANGE;
  for (const q of engine.players) {
    if (q.team === p.team || q.isGK || q.sentOff) continue;
    const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/**
 * One tick of holding it up (the human's man; MatchEngine._handleUserControls): slow steps along the stick,
 * back to the threat (facing away from him, so the ball sits on the far side), stamina drain, the thump.
 */
export function stepShield(engine, p, move, dt) {
  const threat = shieldThreat(engine, p);
  p.shieldFromId = threat ? threat.id : null;
  // steps: the stick at walking pace, or a planted stand
  if (move?.active) {
    const k = 1 - Math.exp(-S.ACCEL * dt);
    const sp = S.SPEED * (Number.isFinite(move.magnitude) ? 0.5 + 0.5 * move.magnitude : 1);
    p.vel.x += (move.x * sp - p.vel.x) * k;
    p.vel.z += (move.z * sp - p.vel.z) * k;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    p.speed = Math.hypot(p.vel.x, p.vel.z);
  } else {
    brakeRun(p, dt, true);
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    p.speed = Math.hypot(p.vel.x, p.vel.z);
  }
  // back to the man (else: where the stick points, or as he was)
  let want = p.yaw;
  if (threat) want = yawFromDir(p.pos.x - threat.pos.x, p.pos.z - threat.pos.z, p.yaw);
  else if (move?.active) want = yawFromDir(move.x, move.z, p.yaw);
  const turn = S.TURN_TIRED + (S.TURN - S.TURN_TIRED) * shieldProtection(p);
  p.yaw = lerpAngle(p.yaw, want, 1 - Math.exp(-turn * dt));
  if (p.kickTimer <= 0) p.animState = p.speed < 0.5 ? 'idle' : 'run';
  p.shieldT = (p.shieldT || 0) + dt; // (how long he has held it: the protection fades, shieldProtection)
  p.shieldBrace = shieldProtection(p);
  p.stamina = clamp(p.stamina - S.DRAIN * dt, 0, 1);
  p.sprintExhausted = p.stamina <= 0.02 || p.sprintExhausted;
  // the shoulder thump: a man leaning into his back
  p.shieldBumpCd = Math.max(0, (p.shieldBumpCd || 0) - dt);
  if (threat && p.shieldBumpCd <= 0) {
    const dx = p.pos.x - threat.pos.x;
    const dz = p.pos.z - threat.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const closing = ((threat.vel.x - p.vel.x) * dx + (threat.vel.z - p.vel.z) * dz) / d;
    if (d <= S.BUMP_GAP && (closing >= S.BUMP_CLOSING || d <= S.BUMP_GAP * 0.92)) {
      p.shieldBumpCd = S.BUMP_COOLDOWN;
      engine._emitEvent?.({
        type: 'shield_bump',
        team: p.team,
        playerId: p.id,
        againstId: threat.id,
        pos: { x: (p.pos.x + threat.pos.x) / 2, y: 0, z: (p.pos.z + threat.pos.z) / 2 },
        dir: { x: dx / d, z: dz / d },
        k: Math.round(clamp(0.45 + closing / 6, 0.4, 1) * 100) / 100,
      });
    }
  }
}

/**
 * Once a tick (MatchEngine), before the AI: the shield clocks. shieldT rests while he is not shielding;
 * holdUpT = how long the man on the ball has been holding play up (shielding, or slower than `stillSpeed`).
 */
export function stepHoldUp(engine, owner, stillSpeed, dt) {
  for (const p of engine.players) {
    if (!p.shield && p.shieldT > 0) p.shieldT = Math.max(0, p.shieldT - S.REST * dt);
    if (p !== owner) p.holdUpT = 0;
  }
  if (!owner) return;
  const holding = !owner.isGK && (owner.shield || Math.hypot(owner.vel.x, owner.vel.z) < stillSpeed);
  owner.holdUpT = holding ? (owner.holdUpT || 0) + dt : Math.max(0, (owner.holdUpT || 0) - 2 * dt);
}

/** How much of the protection is left after holding it up shieldT s: 1 fresh, fading to 0 (FADE_FROM..FADE_TO). */
export function shieldProtection(carrier) {
  if (!carrier?.shield) return 0;
  const u = clamp(((carrier.shieldT || 0) - S.FADE_FROM) / (S.FADE_TO - S.FADE_FROM), 0, 1);
  return 1 - u * u * (3 - 2 * u);
}

const faded = (mult, carrier) => 1 - (1 - mult) * shieldProtection(carrier);

/** Passive steal chance against a shielding carrier (MatchEngine). front as below: no protection on the ball side. */
export function shieldPassiveMult(carrier, front = -1) {
  return front < S.WIN_FRONT ? faded(S.PASSIVE_MULT, carrier) : 1;
}

/** A lunge that reached the ball: its win chance multiplier. front = the tackler's cos vs the carrier's facing. */
export function shieldWinMult(carrier, front) {
  return front < S.WIN_FRONT ? faded(S.WIN_MULT, carrier) : 1;
}

/** A body check: its win chance multiplier. */
export function shieldBodyMult(carrier) {
  return faded(S.BODY_WIN_MULT, carrier);
}

/**
 * ai.js aiPressCarrier: is a pressing AI defender (`player`, up against `owner` for engageSec) provoked into
 * going through the shielding man's back on this tackle check? rnd: a 0..1 draw.
 */
export function provokedLunge(player, owner, engageSec, rnd = Math.random()) {
  if (!owner?.shield || engageSec < S.PROVOKE_ENGAGE_SEC) return false;
  const dx = player.pos.x - owner.pos.x;
  const dz = player.pos.z - owner.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const cos = (Math.sin(owner.yaw) * dx + Math.cos(owner.yaw) * dz) / d; // 1 = in front of his facing
  if (cos > S.PROVOKE_BEHIND_COS) return false;
  return rnd < S.PROVOKE_P;
}

// A standing shoulder challenge is strongest level with the carrier and
// driving across him. Coming through his back gives little leverage.
export function shoulderAdvantage(challenger, carrier, distance) {
  if (distance < 0.01) return 0;
  const nx = (challenger.pos.x - carrier.pos.x) / distance;
  const nz = (challenger.pos.z - carrier.pos.z) / distance;
  const front = nx * Math.sin(carrier.yaw) + nz * Math.cos(carrier.yaw);
  const closing = (carrier.vel.x - challenger.vel.x) * nx + (carrier.vel.z - challenger.vel.z) * nz;
  const drive = clamp(closing / 5, 0, 1);
  const stamina = (challenger.stamina ?? 1) - (carrier.stamina ?? 1);
  return 0.1 * (1 - front * front) * drive + 0.14 * Math.min(0, front) + 0.08 * stamina;
}
