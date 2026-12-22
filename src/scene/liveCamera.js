// KAMERA „NA ŻYWO” (camera.js mode 'live', the default): a TV operator down by the touchline instead of a lens
// hung high over the pitch. The figures are a good third to a half bigger than under „Akcja” and stand up against
// the far side of the pitch; what is in the picture changes with the play:
//   - a crowded spell in midfield: a medium shot,
//   - the penalty area with the ball in it: tight and low,
//   - a counter, a long ball, a shot from far out, the keeper with the ball in his hands: pulled back and up,
//   - the frame leans the way the side in possession attacks, so there is room where the next pass goes,
//   - a very slight sway of the operator's hands (none with "reduce motion").
//
// Pure (no THREE, no DOM): local frame of the match cameras, the lens at +Z (camera.js mirrors it into the world).
// Tested by scripts/test_live_camera.mjs.

export const LIVE_CAM = Object.freeze({
  // width of the pitch in the picture at the play (m); „Akcja” shows ~38
  W_BOX: 24.5, // the ball in the penalty area
  W_MIN: 27, // the tightest shot in open play...
  W_MAX: 41, // ...and the widest
  W_KEEPER: 39, // a keeper with the ball in his hands: whoever he throws it to is in the picture
  W_SHARED: 38, // two players on one screen / several balls: nobody is favoured, everything stays in
  W_SHOT: 33, // a shot in the air
  MATES: 2, // so many of the nearest team-mates of the side in possession are kept in...
  MATE_REACH: 18, // ...as long as they are this near the ball
  MARGIN: 1.4, // m of grass past the outermost of them
  NEAR_Z: 1.0, // a man on the near side of the play leaves the picture sooner: his metres count this much as width
  RUN_FROM: 6.2, // the carrier's pace (m/s, along the pitch) where a break starts to pull the lens back...
  RUN_TO: 9.5,
  RUN_W: 5.5, // ...by this much
  DEAD: 1.6, // m: changes smaller than this do not touch the zoom (no pumping)
  OUT_OMEGA: 2.3, // 1/s: pulls back briskly...
  IN_OMEGA: 1.05, // ...and tightens slowly
  ASPECT: [1.5, 1.9], // the picture shapes the width is meant for (a longer phone sees more, not closer)
  FOV: 38,
  FOV_RANGE: [30, 58],
  EL_TIGHT: 23.5, // deg above the horizon: low when tight...
  EL_WIDE: 32, // ...higher when wide (the far side stays readable)
  LEAD: 2.2, // m the frame leans the way the side in possession attacks...
  LEAN_X: 5.5, // ...and toward the men it holds, at most this far off the ball
  LEAN_Z: 3.2,
  LEAD_OMEGA: 1.5, // 1/s: it swings over slowly when the ball changes sides
  PAST_GOAL: 5.2, // m of ground in the picture behind the goal line
  LOOK_Z: 0.8,
  LOOK_Z_MAX: 13.5, // the far side...
  LOOK_Z_NEAR: 17.2, // ...and the near one: by the near touchline the play rises clear of the minimap and the buttons
  LOOK_Y: 1.05,
  BEHIND: 2.6, // the lens stands a little behind the play, seen the human's way
  CAM_X: 0.93,
  CAM_X_MAX: 26,
  CAM_Z_MAX: 29.5, // never back into the near stand: the lens opens instead
  BOX_X: 18.5, // |x| from here on it is the penalty area...
  BOX_X_FULL: 23,
  BOX_Z: 11.5, // ...inside this |z|
  SWAY: 0.075, // m
  SWAY_ROLL: 0.0016, // rad
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Critically damped spring, exact step. */
function spring(s, target, omega, dt) {
  const e = Math.exp(-omega * dt);
  const d = s.x - target;
  const t1 = (s.v + omega * d) * dt;
  s.x = target + (d + t1) * e;
  s.v = (s.v - omega * t1) * e;
}

export function createLiveCam() {
  return { init: false, w: { x: 32, v: 0 }, want: 32, lead: { x: 0, v: 0 }, leadZ: { x: 0, v: 0 }, poss: 0, t: 0, box: 0 };
}

/**
 * The width of pitch (m) the play asks for.
 * ctx: { state, ball: {x,y,z}, controlled, long 0..1, shared }
 */
export function liveWidth(ctx) {
  const T = LIVE_CAM;
  const { state, ball, controlled, long = 0, shared = false, side = 1, poss = 0 } = ctx;
  const players = state?.players || [];
  const owner = players.find((p) => p.hasBall) || null;
  const box = smooth(T.BOX_X, T.BOX_X_FULL, Math.abs(ball.x)) * (1 - smooth(T.BOX_Z - 2, T.BOX_Z + 1.5, Math.abs(ball.z)));
  if (shared) return { w: T.W_SHARED, box: 0, owner, lean: 0, leanZ: 0 };
  let w = T.W_MIN;
  // the men the play is about: the human's man and the nearest team-mates of the side on the ball
  const team = owner?.team || state?.ball?.lastTouchTeam || null;
  let x0 = 0; // what the picture has to hold, from the ball
  let x1 = 0;
  let z0 = 0;
  let z1 = 0;
  const take = (p) => {
    const dx = clamp(p.pos.x - ball.x, -T.MATE_REACH, T.MATE_REACH);
    const dz = (p.pos.z - ball.z) * side;
    x0 = Math.min(x0, dx);
    x1 = Math.max(x1, dx);
    z0 = Math.min(z0, dz);
    z1 = Math.max(z1, dz);
  };
  if (controlled?.pos) take(controlled);
  if (team) {
    const near = [];
    for (const p of players) {
      if (p === owner || p.team !== team || p.isGK || p.hidden || p.sentOff || !p.pos) continue;
      const d = Math.hypot(p.pos.x - ball.x, p.pos.z - ball.z);
      if (d <= T.MATE_REACH) near.push([d, p]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, p] of near.slice(0, T.MATES)) take(p);
  }
  const dir = owner ? ctx.attackDir?.[owner.team] ?? (owner.team === 'red' ? 1 : -1) : poss;
  const lean = clamp((x0 + x1) / 2 + dir * T.LEAD, -T.LEAN_X, T.LEAN_X);
  const leanZ = clamp((z0 + z1) / 2, -T.LEAN_Z, T.LEAN_Z);
  w = Math.max(w, 2 * (Math.max(x1 - lean, lean - x0) + T.MARGIN), 2 * (Math.max(0, z1 - leanZ) / T.NEAR_Z + T.MARGIN));
  // a break: the carrier at full pace up or down the pitch
  if (owner?.vel) w += T.RUN_W * smooth(T.RUN_FROM, T.RUN_TO, Math.abs(owner.vel.x));
  if (state?.ball?.shotInFlight) w = Math.max(w, T.W_SHOT);
  w += (T.W_MAX - w) * clamp(long, 0, 1);
  if (owner?.isGK) w = Math.max(w, T.W_KEEPER);
  else w += (T.W_BOX - w) * box * (state?.ball?.shotInFlight ? 0.4 : 0.85); // the box: tight
  return { w: clamp(w, T.W_BOX, T.W_MAX), box, owner, lean, leanZ, dir };
}

/**
 * One frame. S: createLiveCam(); ctx: liveWidth()'s + { focusX, focusZ (local, already sprung), runLead,
 * attackX (the human's way, ±1), attackDir {red, blue}, aspect, snap, sway (0..1) }.
 * Returns { camX, camY, camZ, lookX, lookY, lookZ, fov, roll } (local frame).
 */
export function liveFrame(S, ctx, dt) {
  const T = LIVE_CAM;
  const { focusX, focusZ, runLead = 0, attackX = 1, aspect = 16 / 9, snap = false, sway = 1 } = ctx;
  const { w, lean: leadTo, leanZ: leadToZ, owner, dir } = liveWidth({ ...ctx, poss: S.poss, side: ctx.side ?? 1 });
  if (owner && dir) S.poss = dir; // (kept while the ball is loose)
  if (!S.init || snap) {
    S.want = w;
    S.w.x = w;
    S.w.v = 0;
    S.lead.x = leadTo;
    S.lead.v = 0;
    S.leadZ.x = leadToZ;
    S.leadZ.v = 0;
    S.init = true;
  } else {
    if (w > S.want + T.DEAD) S.want = w - T.DEAD;
    else if (w < S.want - T.DEAD) S.want = w + T.DEAD;
    spring(S.w, S.want, S.want > S.w.x ? T.OUT_OMEGA : T.IN_OMEGA, dt);
    spring(S.lead, leadTo, T.LEAD_OMEGA, dt);
    spring(S.leadZ, leadToZ, T.LEAD_OMEGA, dt);
  }
  S.t += dt;
  const W = clamp(S.w.x, T.W_BOX, T.W_MAX);
  const k = (W - T.W_BOX) / (T.W_MAX - T.W_BOX); // 0 tight .. 1 wide
  const H = W / clamp(aspect, T.ASPECT[0], T.ASPECT[1]); // height of the picture at the play (m)
  const real = H * aspect; // the width it really shows on this screen

  const maxLook = Math.max(0, 30 + T.PAST_GOAL - real / 2);
  const lookX = clamp(focusX + S.lead.x + runLead, -maxLook, maxLook);
  const near = smooth(6, 16, focusZ);
  const lookZ = clamp(focusZ * (T.LOOK_Z + 0.2 * near) + S.leadZ.x * (1 - 0.8 * near), -T.LOOK_Z_MAX, T.LOOK_Z_NEAR);
  const el = ((T.EL_TIGHT + (T.EL_WIDE - T.EL_TIGHT) * k) * Math.PI) / 180;
  const D = H / 2 / Math.tan((T.FOV * Math.PI) / 360);
  let camX = clamp(lookX * T.CAM_X - T.BEHIND * attackX, -T.CAM_X_MAX, T.CAM_X_MAX);
  let camY = T.LOOK_Y + D * Math.sin(el);
  const camZ = Math.min(lookZ + D * Math.cos(el), T.CAM_Z_MAX);
  // held back by the near stand: a wider lens keeps the same picture
  const d = Math.hypot(camZ - lookZ, camY - T.LOOK_Y) || 1;
  const fov = clamp((Math.atan(H / 2 / d) * 360) / Math.PI, T.FOV_RANGE[0], T.FOV_RANGE[1]);

  const a = T.SWAY * sway;
  const t = S.t;
  const sx = a * (Math.sin(t * 0.71) + 0.55 * Math.sin(t * 1.63 + 1.3));
  const sy = a * 0.6 * (Math.sin(t * 0.93 + 0.7) + 0.5 * Math.sin(t * 2.07));
  camX += sx;
  camY += sy;
  return { camX, camY, camZ, lookX: lookX - sx * 0.6, lookY: T.LOOK_Y - sy * 0.6, lookZ, fov, roll: T.SWAY_ROLL * sway * Math.sin(t * 0.57 + 2.1), width: real };
}
