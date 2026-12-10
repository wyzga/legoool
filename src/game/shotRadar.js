// RADAR STRZAŁU: the TV numbers of a goal — how hard it was struck (km/h), from how far (m), what kind of
// finish (a volley, a header, a free kick, a penalty, a lob; curled or not) — and the arc it flew, read from
// the frames the goal replay already keeps (replay.js SnapshotRecorder: ball position / velocity / curve
// every frame, who stood nearest, the set piece being taken). Shown on the slow-motion replay (a strip at
// the bottom, ui/replay.css .replay-radar), drawn into the goal's video clip (goalClips.js) and the match
// reel (highlightReel.js), and the arc as a thin ribbon on the pitch (scene/shotRibbon.js).
//
// The game's ball is quicker than a real one (a hard shot leaves the boot at ~44 units/s, about 230 km/h at
// the pitch's scale), so speeds go through a curve that puts them where football has them: a normal shot
// 65–95 km/h, a thunderbolt 95–130, a header or a tap-in 35–75. Distances use the penalty spot as the
// yardstick: spot to goal line = 11.0 m.
//
// "Najszybsza bomba": the fastest goal scored by a human side on this device (localStorage), its speed,
// distance and scorer; a goal that beats it gets "NOWY REKORD!" on its strip.
//
// Pure: no three.js, no DOM (storage passed in or found lazily), so scripts/test_kit_dirt_radar.mjs runs it.
import { PITCH } from './constants.js';
import { t, isEn } from '../i18n.js';

export const SHOT_RADAR = Object.freeze({
  METERS_PER_UNIT: 11 / (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X), // penalty spot -> 11.0 m
  // ball speed (units/s) -> km/h, piecewise linear through these anchors (then capped)
  KMH_CURVE: [
    [0, 0],
    [5, 30],
    [12, 47],
    [20, 68],
    [32, 97],
    [44, 125],
    [60, 150],
  ],
  KMH_MAX: 165,
  HEADER_KMH: [32, 78], // a header stays in this range
  // the strike: a jump in the ball's velocity with a man at the ball
  IMPULSE_DV: 5, // u/s
  MIN_LAUNCH_SPEED: 6,
  MIN_GOAL_SPEED: 3, // slower than this all the way in: no radar for that goal
  NEAR: 2.2, // a player within this (horizontal) of the ball = a touch, not the post / a bounce
  KEEPER_ZONE: 7, // a keeper's touch this close to his goal line on a ball that still went in: a save attempt
  BOUNCE_Y: 0.75, // ball centre below this with vy flipping up and little change across: a bounce
  // kinds by the ball's height at the strike (centre; it rests at its radius, 0.44)
  HEADER_Y: 1.3,
  VOLLEY_Y: 0.72,
  CHIP_RISE: 0.42, // vy / horizontal speed at the strike above this…
  CHIP_APEX: 1.8, // …and the ball climbing this much: a lob
  // "Podkręcony": a real finesse curl (FINESSE_CURVE 7), or a path that visibly bends with spin behind it
  // (the computer puts a little side spin on most shots, 3-4.7 u/s², that barely bends them: not that)
  CURL_SPIN: 5.5, // side spin (ball.curve, u/s²) on its own…
  CURL_DEV_M: 0.6, // …or the path bending this far off its chord (m)…
  CURL_DEV_SPIN: 1.5, // …with at least this much spin (a deflection bends a slow ball too)
  SP_LOOKBACK: 0.6, // s before the strike in which a set piece being taken counts
  FALLBACK_SEC: 0.75, // nothing found: the strike this long before the goal
  RIBBON_POINTS: 64, // points of the ribbon (fewer on weak devices: shotRibbon.js)
  RECORD_KEY: 'legoool.fastestGoal',
});

const R = SHOT_RADAR;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Ball speed (units/s) -> km/h on the football scale (kind 'header' is held to HEADER_KMH). */
export function toKmh(speed, kind = 'shot') {
  const v = Math.max(0, Number(speed) || 0);
  const C = R.KMH_CURVE;
  let kmh = C[C.length - 1][1];
  for (let i = 1; i < C.length; i++) {
    if (v <= C[i][0]) {
      const [x0, y0] = C[i - 1];
      const [x1, y1] = C[i];
      kmh = y0 + ((v - x0) / (x1 - x0)) * (y1 - y0);
      break;
    }
  }
  if (v > C[C.length - 1][0]) {
    const [x0, y0] = C[C.length - 2];
    const [x1, y1] = C[C.length - 1];
    kmh = y1 + ((v - x1) / (x1 - x0)) * (y1 - y0);
  }
  kmh = Math.min(kmh, R.KMH_MAX);
  if (kind === 'header') kmh = clamp(kmh, R.HEADER_KMH[0], R.HEADER_KMH[1]);
  return Math.round(kmh);
}

/** Units -> metres (one decimal). */
export function toMeters(units) {
  return Math.round(Math.max(0, Number(units) || 0) * R.METERS_PER_UNIT * 10) / 10;
}

const speedOf = (f) => Math.hypot(f.vx || 0, f.vy || 0, f.vz || 0);

/**
 * Index of the strike in frames (the last kick before goalIdx), or -1. end = the goal's end (+1 / -1): the
 * keeper of that goal getting a hand to it on its way in is not the strike.
 */
export function findStrike(frames, goalIdx, end = 0) {
  for (let i = Math.min(goalIdx, frames.length - 1); i >= 1; i--) {
    const a = frames[i - 1];
    const b = frames[i];
    const dv = Math.hypot((b.vx || 0) - (a.vx || 0), (b.vy || 0) - (a.vy || 0), (b.vz || 0) - (a.vz || 0));
    if (dv < R.IMPULSE_DV || speedOf(b) < R.MIN_LAUNCH_SPEED) continue;
    // a bounce off the turf: vy flips up near the ground and the run across barely changes
    const dh = Math.hypot((b.vx || 0) - (a.vx || 0), (b.vz || 0) - (a.vz || 0));
    if ((a.vy || 0) < 0 && (b.vy || 0) > 0 && (b.y || 0) < R.BOUNCE_Y && dh < 3) continue;
    // the woodwork / a body block with nobody at the ball is not a strike
    if (Number.isFinite(b.near) && b.near > R.NEAR && Number.isFinite(a.near) && a.near > R.NEAR) continue;
    // fingertips of the beaten keeper (the ball still went in): the shot is further back
    if ((b.nearGK || a.nearGK) && end && Math.sign(b.x || 0) === end && Math.abs(b.x || 0) > PITCH.HALF_LENGTH - R.KEEPER_ZONE) continue;
    return i;
  }
  return -1;
}

/** Index of the frame where the ball crossed the goal line (|x| >= HALF_LENGTH) after `from`, or -1. */
export function findGoalCross(frames, from, sign = 0) {
  for (let i = Math.max(0, from); i < frames.length; i++) {
    const x = frames[i].x || 0;
    if (Math.abs(x) >= PITCH.HALF_LENGTH && (!sign || Math.sign(x) === sign)) return i;
  }
  return -1;
}

/** Largest sideways bend (units) of the ball's ground track between frames a..b off the straight chord. */
export function pathBend(frames, a, b) {
  const p0 = frames[a];
  const p1 = frames[b];
  if (!p0 || !p1) return 0;
  const cx = p1.x - p0.x;
  const cz = p1.z - p0.z;
  const len = Math.hypot(cx, cz);
  if (len < 1e-3) return 0;
  let best = 0;
  for (let i = a + 1; i < b; i++) {
    const f = frames[i];
    const d = Math.abs((f.x - p0.x) * cz - (f.z - p0.z) * cx) / len;
    if (d > best) best = d;
  }
  return best;
}

/**
 * The radar of a goal.
 * @param {Array<{t:number,x:number,y:number,z:number,vx:number,vy:number,vz:number,curve?:number,shot?:boolean,sp?:string|null,near?:number,nearGK?:boolean}>} frames
 *   ball frames in time order (replay.js SnapshotRecorder.ballFrames)
 * @param {{ goalT?: number, sign?: number }} [opts] goalT = game time of the goal, sign = the goal's end (+1 / -1)
 * @returns {null | { kmh, meters, kind, curled, bend, speed, t0, t1, launch:{x,y,z}, cross:{x,y,z}, points }}
 */
export function analyzeShot(frames, { goalT = Infinity, sign = 0, maxPoints = R.RIBBON_POINTS } = {}) {
  if (!Array.isArray(frames) || frames.length < 3) return null;
  let goalIdx = frames.length - 1;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].t > goalT + 1e-6) {
      goalIdx = Math.max(0, i - 1);
      break;
    }
  }
  const end = sign || Math.sign(frames[goalIdx].x) || 0;
  // the goal itself: the ball over the line (that frame bounds the search for the strike)
  let cross = findGoalCross(frames, 0, end);
  if (cross < 0 || cross > goalIdx + 4) cross = goalIdx;
  let L = findStrike(frames, cross, end);
  if (L < 0) {
    // the shot flag going up, else a fixed time before the goal
    for (let i = cross; i >= 1; i--) {
      if (frames[i].shot && !frames[i - 1].shot) {
        L = i;
        break;
      }
    }
  }
  if (L < 0) {
    const tf = frames[cross].t - R.FALLBACK_SEC;
    L = frames.findIndex((f) => f.t >= tf);
    if (L < 0) L = 0;
  }
  if (L >= cross) L = Math.max(0, cross - 1);
  // L = the first frame of the new flight; the frame before it = the ball at the boot / the head
  const C = L > 0 ? L - 1 : L;
  const fb = frames[C]; // the contact: where, how high, when
  const f0 = frames[L];
  const f1 = frames[Math.min(L + 1, cross)];
  let speed = Math.max(speedOf(f0), speedOf(f1));
  if (speed < R.MIN_LAUNCH_SPEED) {
    // no clean strike in the frames (a scramble, a ball nudged over the line): its top speed on the way in
    for (let i = L; i <= cross; i++) speed = Math.max(speed, speedOf(frames[i]));
  }
  if (speed < R.MIN_GOAL_SPEED) return null; // nothing worth a number on screen
  // what kind of finish
  let kind = 'shot';
  let sp = null;
  for (let i = L; i >= 0 && f0.t - frames[i].t <= R.SP_LOOKBACK; i--) {
    if (frames[i].sp) {
      sp = frames[i].sp;
      break;
    }
  }
  const hs = Math.hypot(f0.vx || 0, f0.vz || 0);
  let apex = fb.y;
  for (let i = C; i <= cross; i++) apex = Math.max(apex, frames[i].y);
  if (sp === 'penalty') kind = 'penalty';
  else if (sp === 'free_kick' || sp === 'free_kick_quick') kind = 'freekick';
  else if (fb.y >= R.HEADER_Y) kind = 'header';
  else if (fb.y >= R.VOLLEY_Y) kind = 'volley';
  else if (hs > 0.5 && (f0.vy || 0) / hs >= R.CHIP_RISE && apex - fb.y >= R.CHIP_APEX) kind = 'chip';
  const bend = pathBend(frames, C, cross);
  let spin = 0;
  for (let i = L; i <= Math.min(cross, L + 4); i++) spin = Math.max(spin, Math.abs(frames[i].curve || 0));
  const curled =
    kind !== 'penalty' &&
    kind !== 'header' &&
    (spin >= R.CURL_SPIN || (bend * R.METERS_PER_UNIT >= R.CURL_DEV_M && spin >= R.CURL_DEV_SPIN));
  // from where: the contact to the middle of the goal line
  const gx = (end || Math.sign(fb.x) || 1) * PITCH.HALF_LENGTH;
  const distU = Math.hypot(gx - fb.x, fb.z);
  const fc = frames[cross];
  return {
    kmh: toKmh(speed, kind),
    meters: toMeters(distU),
    kind,
    curled,
    bend: Math.round(bend * R.METERS_PER_UNIT * 100) / 100,
    speed: Math.round(speed * 100) / 100,
    t0: fb.t,
    t1: fc.t,
    launch: { x: fb.x, y: fb.y, z: fb.z },
    cross: { x: fc.x, y: fc.y, z: fc.z },
    points: ribbonPoints(frames, C, Math.min(frames.length - 1, cross + 1), maxPoints),
  };
}

/**
 * The ribbon's points: the ball's centre from the strike to just past the goal line, resampled evenly in
 * time to at most maxPoints ({ x, y, z, t }; t = game time, for drawing it as the ball flies).
 */
export function ribbonPoints(frames, a, b, maxPoints = R.RIBBON_POINTS) {
  const out = [];
  if (!frames?.length || a < 0 || b <= a) return out;
  const n = Math.max(2, Math.min(maxPoints | 0, 256));
  const t0 = frames[a].t;
  const t1 = frames[b].t;
  if (!(t1 > t0)) return out;
  let j = a;
  for (let k = 0; k < n; k++) {
    const tt = t0 + ((t1 - t0) * k) / (n - 1);
    while (j < b - 1 && frames[j + 1].t < tt) j++;
    const p = frames[j];
    const q = frames[Math.min(j + 1, b)];
    const u = q.t > p.t ? clamp((tt - p.t) / (q.t - p.t), 0, 1) : 0;
    out.push({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, z: p.z + (q.z - p.z) * u, t: tt });
  }
  return out;
}

const KIND_LABEL = {
  volley: () => t('Wolej'),
  header: () => t('Główka'),
  freekick: () => t('Rzut wolny'),
  penalty: () => t('Rzut karny'),
  chip: () => t('Lob'),
};

/** "21,4" (PL) / "21.4" (EN). */
export function formatMeters(m) {
  const s = (Math.round((Number(m) || 0) * 10) / 10).toFixed(1);
  return isEn ? s : s.replace('.', ',');
}

/**
 * The strip's pieces in order: [{ text, main }] — the kind first ("Wolej"), the speed (main), the distance,
 * "Podkręcony" last. E.g. "Wolej • 96 km/h • 14,2 m", "114 km/h • 21,4 m • Podkręcony".
 */
export function radarParts(radar) {
  if (!radar) return [];
  const parts = [];
  const kind = KIND_LABEL[radar.kind];
  if (kind) parts.push({ text: kind(), main: false });
  parts.push({ text: `${radar.kmh} km/h`, main: true });
  parts.push({ text: `${formatMeters(radar.meters)} m`, main: false });
  if (radar.curled) parts.push({ text: t('Podkręcony'), main: false });
  return parts;
}

/** The strip as one line ("114 km/h • 21,4 m • Podkręcony"). */
export function radarLine(radar) {
  return radarParts(radar)
    .map((p) => p.text)
    .join(' • ');
}

// ------------------------------------------------------------------------------------------------
// "Najszybsza bomba": the local record
// ------------------------------------------------------------------------------------------------
function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** The record kept on this device ({ kmh, meters, name, kind, at }) or null. */
export function readFastestGoal(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(R.RECORD_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw);
    return r && Number.isFinite(r.kmh) ? r : null;
  } catch {
    return null;
  }
}

/**
 * A goal's radar against the record: a faster one replaces it. Returns { isNew, record, prev }.
 * name = the scorer's surname (kept with the record).
 */
export function submitFastestGoal(radar, name = '', storage = defaultStorage(), now = Date.now()) {
  const prev = readFastestGoal(storage);
  if (!radar || !Number.isFinite(radar.kmh) || radar.kmh <= 0) return { isNew: false, record: prev, prev };
  if (prev && radar.kmh <= prev.kmh) return { isNew: false, record: prev, prev };
  const record = { kmh: radar.kmh, meters: radar.meters, name: String(name || '').slice(0, 40), kind: radar.kind, at: now };
  try {
    storage?.setItem(R.RECORD_KEY, JSON.stringify(record));
  } catch {
    /* storage full / blocked: the record just is not kept */
  }
  return { isNew: true, record, prev };
}
