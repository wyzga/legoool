// STRZAŁKI DO PARTNERÓW POZA KADREM: the pure part (no DOM, no THREE) of src/ui/offscreenPips.js: when the pips
// show, which team-mate is worth the pass, where on the screen rim his pip goes and how it keeps clear of the HUD.
// Tested by scripts/test_offscreen_pips.mjs.
export const PIPS = Object.freeze({
  CAMERAS: Object.freeze(['live', 'action', 'pitch', 'top']),
  EDGE: 0.94, // a team-mate inside this NDC box is on screen (no pip); outside, his pip sits on its rim
  MARGIN: 22, // px kept from the screen edge (the pip's centre)
  AVOID_PAD: 12, // px kept round the HUD boxes (score, player card, minimap, buttons, touch controls)
  GAP: 34, // px between two pips on the same edge
  HEAD_Y: 1.2, // projected at chest height
  // open space: running forward at pace with no rival this close
  OPEN_SPEED: 4.2,
  OPEN_FWD: 1.6, // m/s towards the rival goal
  OPEN_ROOM: 4.5,
  AVOID_EVERY_MS: 500, // HUD boxes re-measured this often (they move with the layout / touch layout)
});

/**
 * Should the pips show at all? state: the match state (null = hidden); team: the human side;
 * cam: { mode, cinematic } of the camera controller.
 */
export function pipsGate(state, team, cam) {
  if (!state || !team || state.phase !== 'playing' || state.paused || state.replay) return false;
  if (state.setPiece || state.spQte || state.duel) return false; // set pieces / QTEs / SAM NA SAM: their own views
  if (!cam || cam.cinematic || !PIPS.CAMERAS.includes(cam.mode)) return false;
  return hasPossession(state, team);
}

/** Our team has the ball: a carrier of ours, or a pass of ours on its way to one of ours. */
export function hasPossession(state, team) {
  const players = state.players || [];
  const carrier = players.find((p) => p.hasBall);
  if (carrier) return carrier.team === team;
  const tgt = state.ball?.passTargetId;
  if (tgt == null) return false;
  return players.some((p) => p.id === tgt && p.team === team);
}

/** A team-mate worth the pass: on a klepka run for our man, or running forward into open space. */
export function isOpenRun(p, state, team, ctrlId = null) {
  if (p.oneTwoFor != null && (ctrlId == null || p.oneTwoFor === ctrlId)) return true;
  const vx = p.vel?.x || 0;
  const vz = p.vel?.z || 0;
  if (Math.hypot(vx, vz) < PIPS.OPEN_SPEED) return false;
  const dir = state.attackDir?.[team] ?? (team === 'red' ? 1 : -1);
  if (vx * dir < PIPS.OPEN_FWD) return false;
  for (const o of state.players || []) {
    if (o.team === team || o.hidden || o.sentOff) continue;
    if (Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) < PIPS.OPEN_ROOM) return false;
  }
  return true;
}

/**
 * Where a team-mate's pip goes, from his position in view space projected to NDC.
 * nx, ny: NDC (meaningful only when !behind); vx, vy: view-space x / y (used when behind the lens).
 * Returns null while he is on screen, else { x, y } on the rim of the EDGE box (NDC) and the arrow's
 * angle (radians, screen space: 0 = right, PI/2 = up).
 */
export function pipFromView(nx, ny, behind, vx = 0, vy = 0, edge = PIPS.EDGE) {
  let dx;
  let dy;
  if (behind) {
    // behind the lens the projection mirrors: take the plain view-space direction (and straight down
    // when he is right behind it)
    dx = vx;
    dy = vy;
    if (Math.hypot(dx, dy) < 1e-6) {
      dx = 0;
      dy = -1;
    }
  } else {
    if (Math.abs(nx) <= edge && Math.abs(ny) <= edge) return null;
    dx = nx;
    dy = ny;
  }
  const k = edge / Math.max(Math.abs(dx), Math.abs(dy));
  return { x: dx * k, y: dy * k, angle: Math.atan2(dy, dx) };
}

/** Which screen edge a pixel point sits on (the one it is nearest to). */
function edgeOf(px, py, W, H) {
  const d = [px, W - px, py, H - py];
  const i = d.indexOf(Math.min(...d));
  return ['left', 'right', 'top', 'bottom'][i];
}

/**
 * The pip's pixel spot: the NDC rim point → pixels, kept MARGIN from the edges and out of the HUD boxes
 * (avoid: [{ left, top, right, bottom }] in px), sliding along its own screen edge. Returns { x, y, side }.
 */
export function placePip(ndcX, ndcY, W, H, avoid = [], margin = PIPS.MARGIN, pad = PIPS.AVOID_PAD) {
  let x = Math.min(W - margin, Math.max(margin, ((ndcX + 1) / 2) * W));
  let y = Math.min(H - margin, Math.max(margin, ((1 - ndcY) / 2) * H));
  const side = edgeOf(x, y, W, H);
  const vertical = side === 'left' || side === 'right'; // slides up / down
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const r of avoid) {
      const l = r.left - pad;
      const rt = r.right + pad;
      const t = r.top - pad;
      const b = r.bottom + pad;
      if (x < l || x > rt || y < t || y > b) continue;
      if (vertical) {
        const up = t - 1;
        const down = b + 1;
        const upOk = up >= margin;
        const downOk = down <= H - margin;
        y = upOk && (!downOk || y - up <= down - y) ? up : downOk ? down : y;
      } else {
        const lft = l - 1;
        const rgt = rt + 1;
        const lOk = lft >= margin;
        const rOk = rgt <= W - margin;
        x = lOk && (!rOk || x - lft <= rgt - x) ? lft : rOk ? rgt : x;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y, side };
}

/** Pips sharing an edge pushed apart along it (GAP px), in place. pips: [{ x, y, side }]. */
export function spreadPips(pips, W, H, gap = PIPS.GAP, margin = PIPS.MARGIN) {
  for (const side of ['left', 'right', 'top', 'bottom']) {
    const on = pips.filter((p) => p.side === side);
    if (on.length < 2) continue;
    const key = side === 'left' || side === 'right' ? 'y' : 'x';
    const max = (key === 'y' ? H : W) - margin;
    on.sort((a, b) => a[key] - b[key]);
    for (let i = 1; i < on.length; i++) on[i][key] = Math.max(on[i][key], on[i - 1][key] + gap);
    // ran off the end: pushed back from there
    if (on[on.length - 1][key] > max) {
      on[on.length - 1][key] = max;
      for (let i = on.length - 2; i >= 0; i--) on[i][key] = Math.min(on[i][key], on[i + 1][key] - gap);
    }
  }
  return pips;
}

/** Only a real shirt number gets into the markup (online, player data comes over the network). */
export function shirtNum(p) {
  const raw = String(p.data?.num ?? '').trim();
  return /^\d{1,2}$/.test(raw) ? raw : '';
}

/**
 * The pips of one frame: every outfield team-mate of `team` (not the man on the ball / under control) whom the
 * lens does not see. project(x, y, z) -> { behind, nx, ny, vx, vy } (camera view space + NDC); W, H: the screen
 * in px; avoid: the HUD boxes. Returns [{ x, y, side, angle, num, open, id }] (px, spread along the edges).
 */
export function collectPips(state, team, project, W, H, avoid = []) {
  const ctrlId = state.controlledIds?.[team] ?? state.controlledId ?? null;
  const out = [];
  for (const p of state.players || []) {
    if (p.team !== team || p.isGK || p.hidden || p.sentOff || p.hasBall || p.id === ctrlId) continue;
    const v = project(p.pos.x, (p.pos.y || 0) + PIPS.HEAD_Y, p.pos.z);
    const rim = pipFromView(v.nx, v.ny, v.behind, v.vx, v.vy);
    if (!rim) continue;
    const spot = placePip(rim.x, rim.y, W, H, avoid);
    out.push({ ...spot, angle: rim.angle, num: shirtNum(p), open: isOpenRun(p, state, team, ctrlId), id: p.id });
  }
  return spreadPips(out, W, H);
}
