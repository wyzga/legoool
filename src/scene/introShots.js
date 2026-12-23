// Pre-match intro cinematic — pure shot math (no DOM, no audio).
// Everything here is deterministic in time so the same functions drive the runtime
// (introCinematic.js) and offline path/clearance checks.
//
// World frame: pitch 60 x 38 centred at the origin, +X east, +Z south.
// Main stand (Stand A, players' tunnel + dugouts) = North (-Z). Okrąglak = NW corner.
import * as THREE from 'three';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------------
// Fixed set pieces
// ---------------------------------------------------------------------------
export const OKRAGLAK = new THREE.Vector3(-45.6, 9.0, -29.8);
// Main gate on the ul. Reymonta (north) side: entrance plaza x∈[-14,14], z∈[-66,-45] under the
// arched canopy, glass turnstile doors in the north facade at z≈-44.
export const MAIN_GATE = new THREE.Vector3(-5.0, 0.5, -49.0);
// Players' tunnel arch in Stand A sits at x≈0, z≈-23.3 (only ~2 high, minifigs are 2.35),
// so the intro rolls out a Wisła inflatable walkout tunnel over it onto the apron.
export const TUNNEL = Object.freeze({ x: 0, zBack: -23.9, zMouth: -18.7, radius: 1.95, wallH: 1.25 }); // arch ~3.2 m: clears 2.35 m minifigs walking two abreast
export const LINEUP = Object.freeze({ z: -8.5, inner: 1.65, spacing: 1.6 }); // Klocuch shoulders ~1.45 wide
export const WALK_SPEED = 2.5;
const PAIR_GAP_SEC = 0.78;
const REF_LEAD_SEC = 0.9;

// ---------------------------------------------------------------------------
// Timeline (fallback values are used when the anthem cue sheet is missing)
// ---------------------------------------------------------------------------
export const FALLBACK = Object.freeze({
  orbitDur: 7.0,
  fpvDur: 11.5,
  lineupMin: 12,
  climaxDefault: 44.0,
  holdAfterClimax: 9.5,
});

// Shot E: from the anthem's climax the camera lifts off the line of faces to the centre circle and
// turns a full circle with its nose up: every stand, the roof, all ten floodlight banks and the
// fireworks pass through the lens, then it pulls back into the closing wide shot.
export const SPIN = Object.freeze({
  minTail: 11, // seconds from the climax to the end needed for the turn (else: the plain crane to wide)
  rise: 2.6, // lift from the dolly to the centre circle
  back: 3.4, // pull back into the closing wide shot
  maxDur: 9,
  lead: 1.1, // the turn starts this long before the lift ends (no stop in between)
  x: 0,
  z: -1.5,
  y0: 6.0,
  y1: 8.0, // drifts up through the turn (the giant flag over the centre circle billows below)
  pitch: 0.42, // nose up: crowd in the lower half of the frame, the floodlights (40-54° up) in the top
  fov: 62,
  dist: 30,
});
// Finale: after the anthem the camera of the closing wide shot tilts up over the players' heads to
// the south roof, where the dragon sits, beats its wings and breathes fire over the pitch with a roar
// (dragon.js; the roar is 8 s long, loud for its first 5 s).
export const FINALE = Object.freeze({
  dur: 8.2,
  tilt: 1.7, // seconds of the look up
  cam: [-2, 5.4, -23.5],
  look: [-6.5, 29.5, 20],
  fov: 36,
  push: 5, // degrees of slow zoom-in through the finale
  roarAt: 1.25,
  fireAt: 1.85,
  fireEnd: 6.4,
});

// The dragon's two appearances (dragonState): the glide over the roof crown in the opening orbit
// and the perch on the south roof. (In between it stays out of sight: from inside the bowl the roof
// hides everything that flies outside its opening.)
// The Młyn's choreo (introTifo.js) before the first Twierdza match: a moment into the walkout the
// camera cuts away to sector C, close on the crest, the king and the cards, and slowly pulls back to the
// whole stand with the banner along its front, while the race go up along its top and both ends
// (TIFO_SHOT.flares s into the shot); then it cuts back to the teams fanning out into the line. The
// walkout runs on meanwhile (the cut back to it comes TIFO_SHOT.extend s later than without the choreo).
export const TIFO_SHOT = Object.freeze({
  at: 5.0, // after fpv1 (the first figure is out 1.5 s before fpv1)
  dur: 7.4,
  flares: 2.2,
  extend: 4.2,
  // high enough that the goal in front stays under the banner along the front of the stand
  from: Object.freeze({ pos: [11, 8.8, -2.0], look: [46, 10.0, 1.5], fov: 46 }),
  to: Object.freeze({ pos: [2.5, 6.4, 3.0], look: [46, 8.8, 0.5], fov: 55 }),
});

// ?lysy (game/easterEggs.js): straight after the cut away to the choreo (or in its place) the camera cuts to
// the capo on his nest at the foot of the Młyn and flies round him: from the pitch behind his back, up past
// his left side over the nest (his bald head from above), down in front of him between the empty front rows
// under the nest, looking back at his face with the pitch behind. The walkout runs on meanwhile.
export const CAPO_SHOT = Object.freeze({
  at: TIFO_SHOT.at, // without the choreo: where the choreo would be
  dur: 6.6,
  extend: 3.4,
  // the capo (scene/capo.js NEST, head ≈ 1.6 over the plate at y 3.6) faces the stand (+x)
  pos: Object.freeze([
    [27.6, 4.5, -6.6],
    [32.9, 6.6, -4.7],
    [36.9, 7.3, -3.3],
    [39.25, 6.25, -1.5],
  ]),
  look: Object.freeze({ from: [36.9, 4.9, 0.25], to: [36.85, 4.75, -0.05] }),
  fov: Object.freeze({ from: 32, to: 47 }),
});
// The fan from a Bricket link (scene/introGuest.js, ?kibic=...): the last of the cut aways. From over the rows in
// front the camera comes down to the fan on its own seat, waving, its neighbours around it. d: the way out in front
// of the seat, up: over the head, side: rad round it.
export const GUEST_SHOT = Object.freeze({
  at: TIFO_SHOT.at,
  dur: 6.2,
  extend: 3.4,
  head: 1.42, // over the seat's step (a fan on its feet)
  from: Object.freeze({ d: 7.6, up: 1.9, side: 0.42, fov: 40 }),
  to: Object.freeze({ d: 3.5, up: 0.5, side: -0.16, fov: 37 }),
});
// after the walkout's cut away: back on the teams fanning out into the line for at least this long
const AWAY_RETURN = 3.1;
const CAPO_PATH = new THREE.CatmullRomCurve3(
  CAPO_SHOT.pos.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  false,
  'centripetal'
);

export const DRAGON_PATH = Object.freeze({
  // (d0 -> d1: its bearing from the stadium centre relative to the orbiting camera's, radians)
  fly: { t0: 0.15, d0: 0.72, d1: -0.55, r0: 56, r1: 54, y0: 36, y1: 30, leave: -0.3, climb: 2.4, gone: 6.5, scale: 1.35, flapAmp: 0.62, beat: 2.3, beatAt: 0.45, climbLead: 0.9, climbBeat: 1.9, sway: 0.045 },
  // on the front edge of the south roof, facing the camera and leaning out over the pitch, in the
  // gap between the central floodlight mast (x 0, right above the scoreboard) and the next one
  // (x -13; the masts lean forward over the edge, so nothing may stand where one is). The roof deck
  // itself is hidden behind that edge from the pitch.
  perch: { x: -6.5, y: 22.9, z: 25, yaw: 3.05, pitch: -0.15, scale: 1.6, lead: 0.9 },
});

/** Turn progress 0..1 with a soft start and stop and an even pace in between. */
function spinEase(b, e = 0.2) {
  const x = clamp01(b);
  const k = 1 / (2 * e * (1 - e));
  if (x < e) return x * x * k;
  if (x > 1 - e) return 1 - (1 - x) * (1 - x) * k;
  return (x - e / 2) / (1 - e);
}

/**
 * @param {null|{duration:number, fadeOutStart?:number, phrases?:Array, climax?:number}} cues
 * @param {{ finale?: boolean, tifo?: boolean, capo?: boolean, guest?: { x: number, y: number, z: number, yaw: number, head?: number } }} [opts] finale: the dragon's closing beat after the anthem (FINALE);
 *   tifo: the cut away to the Młyn's choreo in the walkout (TIFO_SHOT); capo: the cut away to the bald capo (?lysy, CAPO_SHOT);
 *   guest: the seat of the fan from a Bricket link, after them (GUEST_SHOT)
 */
export function buildTimeline(cues = null, { finale = false, tifo = false, capo = false, guest = null, perSide = 6 } = {}) {
  const orbit0 = 0;
  const fpv0 = FALLBACK.orbitDur;
  const fpv1 = fpv0 + FALLBACK.fpvDur;
  const walk0 = fpv1 - 1.5; // first figure (referee) appears at the inflatable's mouth as the drone settles
  const walkDone = walk0 + walkoutDuration(perSide);
  const tifo0 = tifo ? fpv1 + TIFO_SHOT.at : null;
  const tifo1 = tifo ? tifo0 + TIFO_SHOT.dur : null;
  const capo0 = capo ? (tifo ? tifo1 : fpv1 + CAPO_SHOT.at) : null;
  const capo1 = capo ? capo0 + CAPO_SHOT.dur : null;
  const guest0 = guest ? capo1 ?? tifo1 ?? fpv1 + GUEST_SHOT.at : null;
  const guest1 = guest ? guest0 + GUEST_SHOT.dur : null;
  // the walkout's cut away (choreo, capo, the fan from a link: one after the other)
  const away0 = tifo0 ?? capo0 ?? guest0;
  const away1 = guest1 ?? capo1 ?? tifo1;
  const awayExtend = (tifo ? TIFO_SHOT.extend : 0) + (capo ? CAPO_SHOT.extend : 0) + (guest ? GUEST_SHOT.extend : 0);
  const walkBase = walkDone + 1.0; // the walkout's own end (no cut away)
  // fade-through-black cut from walkout tracking to the anthem dolly; after a cut away at least
  // AWAY_RETURN s back on the walkout (choreo and capo one after the other would run past the walkout)
  const cut = Math.max(walkBase + awayExtend, away1 != null ? away1 + AWAY_RETURN : 0);
  const lineup0 = cut + 0.3;
  const climaxMin = lineup0 + 10;
  const climaxMax = lineup0 + 24;

  let anthemStart = null;
  let anthemOffset = 0;
  let climax = FALLBACK.climaxDefault;
  let end = climax + FALLBACK.holdAfterClimax;

  const dur = Number(cues?.duration);
  if (cues && Number.isFinite(dur) && dur > 3) {
    const cueClimax = Number.isFinite(Number(cues.climax)) ? Number(cues.climax) : dur * 0.7;
    const fadeOut = Number.isFinite(Number(cues.fadeOutStart)) ? Math.min(dur, Number(cues.fadeOutStart)) : dur;
    // The anthem starts somewhere between the first frame and the walkout, always on a phrase
    // boundary of the cue sheet (offset 0 = from the first note), so that its climax lands in the
    // lineup window. Prefer playing from the very beginning; skip whole phrases only if needed.
    const phraseStarts = [0];
    if (Array.isArray(cues.phrases)) {
      for (const p of cues.phrases) {
        const pt = Number(typeof p === 'object' && p ? p.t ?? p.start ?? p.time : p);
        if (Number.isFinite(pt) && pt > 0.5 && pt < cueClimax - 6) phraseStarts.push(pt);
      }
    }
    phraseStarts.sort((x, y) => x - y);
    const target = (climaxMin + climaxMax) / 2;
    let picked = false;
    for (const o of phraseStarts) {
      const toClimax = cueClimax - o;
      const start = THREE.MathUtils.clamp(target - toClimax, 0, walk0);
      const c = start + toClimax;
      if (c >= climaxMin && c <= climaxMax) {
        anthemStart = start;
        anthemOffset = o;
        climax = c;
        picked = true;
        break;
      }
    }
    if (!picked) {
      // Fallback: start at the walkout, trim into the file so the climax still fits
      anthemStart = walk0;
      climax = anthemStart + cueClimax;
      if (climax < climaxMin) {
        anthemStart = climaxMin - cueClimax;
        climax = climaxMin;
      } else if (climax > climaxMax) {
        anthemOffset = climax - climaxMax;
        climax = climaxMax;
      }
    }
    // End on the cue sheet's fade-out point, but keep the wide shot between 5 s and 14 s
    end = THREE.MathUtils.clamp(anthemStart + (fadeOut - anthemOffset), climax + 5, climax + 14);
  }

  // Look round the bowl from the centre circle on the climax (see SPIN): only when the anthem leaves
  // room for an unhurried turn before the closing wide shot.
  const tail = end - climax;
  const spinDur = tail >= SPIN.minTail ? Math.min(SPIN.maxDur, tail - SPIN.rise - SPIN.back) : 0;
  const spin0 = spinDur > 0 ? climax + SPIN.rise : null;
  const spin1 = spinDur > 0 ? spin0 + spinDur : null;

  // the anthem's last shot ends at wideEnd; the finale (when there is one) runs on from there
  const wideEnd = end;
  const finale0 = finale ? wideEnd : null;
  if (finale) end = wideEnd + FINALE.dur;

  return {
    perSide, // players of each team in the walkout and the line (AMP FUTBOL: seven)
    orbit0,
    fpv0,
    fpv1,
    walk0,
    walkDone,
    tifo0,
    tifo1,
    walkBase,
    capo0,
    capo1,
    guest,
    guest0,
    guest1,
    away0,
    away1,
    awayExtend,
    cut,
    lineup0,
    climax,
    spin0,
    spin1,
    wideEnd,
    finale0,
    end,
    total: end + 0.6,
    anthemStart,
    anthemOffset,
    hasCues: anthemStart != null,
  };
}

// ---------------------------------------------------------------------------
// Shot A — establishing orbit (high, slow, counter-clockwise from NE to NNW)
// ---------------------------------------------------------------------------
// (higher than it was: the brick city round the stadium below, its empty rim kept out by horizonTilt)
const ORBIT = { cx: 0, cz: -6, r0: 138, r1: 118, h0: 96, h1: 72, a0: -0.05, a1: -1.25 };

export function orbitPose(tau, out) {
  return orbitPoseUnclamped(clamp01(tau), out);
}
/** Same circle, not clamped to [0,1] — used to extrapolate the orbit into the FPV peel-off. */
function orbitPoseUnclamped(t, out) {
  const a = lerp(ORBIT.a0, ORBIT.a1, t);
  const r = lerp(ORBIT.r0, ORBIT.r1, t);
  out.pos.set(ORBIT.cx + Math.cos(a) * r, lerp(ORBIT.h0, ORBIT.h1, t), ORBIT.cz + Math.sin(a) * r);
  // Look slightly toward the main stand / Okrąglak side as the orbit ends, ready to peel off
  out.look.set(lerp(0, 4, t * t), lerp(4, 3, t), lerp(-2, -40, t * t));
  out.fov = lerp(42, 50, smooth(0.6, 1, t));
  out.roll = 0;
  out.bank = 0;
  return out;
}

// ---------------------------------------------------------------------------
// Shot B — FPV drone dive: peel off the orbit, swoop down at the Okrąglak, hop its studded
// roof, dive through the NW corner gap into the bowl, skim the pitch, settle at the tunnel.
// Control points were checked against a 0.5 m voxelisation of stadium-night.glb (≥2 m clearance
// on the smoothed path, except the deliberate low skim over the pitch at the end).
// ---------------------------------------------------------------------------
export const FPV_POINTS = [
  [37.2, 72.0, -117.8], // = orbit end (NNE), heading west
  [22.0, 46.0, -94.0], // peel off, diving left
  [12.5, 25.0, -72.0], // down toward the main gate (ul. Reymonta)
  [10.0, 26.0, -77.0], // over ul. Reymonta, the entrance plaza ahead, fans streaming to it
  [0.0, 25.0, -74.0], // out in front of the gate canopy, the queues at the turnstiles off to the left
  [-22.0, 24.0, -69.0], // along the facade plaza (out over the street: the city round it in the frame)
  [-49.0, 22.0, -52.0], // round the Okrąglak's glass drum
  [-44.5, 21.0, -32.5], // hop over the studded rotunda roof
  [-34.0, 15.5, -27.0], // slip under Stand A's roof edge in the NW corner gap
  [-27.0, 11.0, -19.0], // drop into the bowl past the corner flag
  [-18.0, 5.5, -9.5], // over the west half
  [-9.0, 3.4, -4.0], // low skim across the pitch
  [-1.8, 2.6, -8.6], // bank left toward the tunnel
  [2.6, 2.2, -12.2], // settle
];

/**
 * The hand-placed control points give the route; flown through directly they corner hard
 * (radius < 3 m at 22 m/s over the rotunda). So: sample that spline every metre, pad it with
 * the orbit's own path before (and a straight run-out after), Gaussian-smooth the positions
 * (sigma 9 m) to bound curvature, pin both ends back exactly, and refit a dense spline.
 * Result: tangent/curvature-continuous with the orbit; peak path turn rate ≈ 140°/s (was 800+).
 */
const PATH_SIGMA = 9;
function buildSmoothPath(start, orbitSpeed, points) {
  const raw = new THREE.CatmullRomCurve3(
    points.map((p, i) => (i === 0 ? start.clone() : new THREE.Vector3(p[0], p[1], p[2]))),
    false,
    'centripetal'
  );
  raw.arcLengthDivisions = 4000;
  const L = raw.getLength();
  const M = Math.ceil(L);
  const K = Math.ceil(PATH_SIGMA * 3);
  const pts = [];
  const pose = makePose();
  for (let k = K; k >= 1; k--) pts.push(orbitPose(1 - k / (orbitSpeed * FALLBACK.orbitDur), pose).pos.clone());
  for (let i = 0; i <= M; i++) pts.push(raw.getPointAt(i / M));
  const endP = pts[pts.length - 1];
  const endDir = endP.clone().sub(pts[pts.length - 2]).normalize();
  for (let k = 1; k <= K; k++) pts.push(endP.clone().addScaledVector(endDir, k * (L / M)));

  const w = [];
  for (let j = -K; j <= K; j++) w.push(Math.exp(-(j * j) / (2 * PATH_SIGMA * PATH_SIGMA)));
  const sm = [];
  for (let i = K; i <= K + M; i++) {
    const v = new THREE.Vector3();
    let ws = 0;
    for (let j = -K; j <= K; j++) {
      v.addScaledVector(pts[i + j], w[j + K]);
      ws += w[j + K];
    }
    sm.push(v.divideScalar(ws));
  }
  // Pin the tunnel end exactly (soft 20 m blend). At the start, peel off the orbit itself:
  // the extrapolated orbit circle hands over to the smoothed route with a smootherstep weight
  // over the first 45 m, so position, tangent and curvature all continue from the orbit.
  const step = L / M;
  const d1 = endP.clone().sub(sm[sm.length - 1]);
  const blend = 20 / step;
  const peel = 60;
  const ext = new THREE.Vector3();
  for (let i = 0; i < sm.length; i++) {
    sm[i].addScaledVector(d1, smooth(sm.length - 1 - blend, sm.length - 1, i));
    const si = i * step;
    if (si < peel) {
      const x = si / peel;
      const wgt = x * x * x * (x * (x * 6 - 15) + 10);
      ext.copy(orbitPoseUnclamped(1 + si / (orbitSpeed * FALLBACK.orbitDur), pose).pos);
      sm[i].lerp(ext, 1 - wgt);
    }
  }
  const curve = new THREE.CatmullRomCurve3(sm.filter((_, i) => i % 2 === 0 || i === sm.length - 1), false, 'centripetal');
  curve.arcLengthDivisions = 6000;
  return curve;
}

export function createFpvRig(points = FPV_POINTS) {
  const orbitEnd = orbitPose(1, makePose());
  const orbitSpeed = orbitEnd.pos.distanceTo(orbitPose(1 - 1e-3, makePose()).pos) / (1e-3 * FALLBACK.orbitDur);
  const curve = buildSmoothPath(orbitEnd.pos, orbitSpeed, points);
  const length = curve.getLength();

  // Speed profile: starts at exactly the orbit's ground speed (no lurch at the peel-off),
  // accelerates through the dive, brakes hard in front of the tunnel. Arc-length
  // parameterised (getPointAt) and integrated once into a distance lookup table.
  const N = 600;
  const dist = new Float32Array(N + 1);
  const shape = (base, t) => (base + 0.55 * smooth(0.0, 0.32, t)) * (1 - smooth(0.66, 1.0, t));
  const integrate = (base) => {
    let acc = 0;
    dist[0] = 0;
    for (let i = 1; i <= N; i++) {
      acc += shape(base, (i - 0.5) / N) / N;
      dist[i] = acc;
    }
    return acc;
  };
  // Solve base so that v(0) = length/duration * shape(0)/∫shape = orbitSpeed
  let lo = 0.05;
  let hi = 3;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    const v0 = ((length / FALLBACK.fpvDur) * mid) / integrate(mid);
    if (v0 > orbitSpeed) hi = mid;
    else lo = mid;
  }
  const total = integrate((lo + hi) / 2);
  for (let i = 0; i <= N; i++) dist[i] /= total;
  const uAt = (tau) => {
    const f = clamp01(tau) * N;
    const i = Math.min(N - 1, Math.floor(f));
    return lerp(dist[i], dist[i + 1], f - i);
  };

  const tmpA = new THREE.Vector3();
  const lookTunnel = new THREE.Vector3(TUNNEL.x, 1.5, TUNNEL.zMouth - 1.0);
  const lookOkr = OKRAGLAK.clone();
  const lookGate = MAIN_GATE.clone();

  return {
    curve,
    length,
    uAt,
    orbitSpeed,
    /**
     * Raw camera pose at FPV progress tau ∈ [0,1]. Position is exact on the spline; look
     * direction, bank and FOV are smoothed afterwards by CameraSmoother (bank = yaw rate).
     */
    pose(tau, out) {
      const t = clamp01(tau);
      const u = uAt(t);
      curve.getPointAt(u, out.pos);

      // Look-ahead ~20 m down the path, a little below it (shrinks as the drone brakes)
      const ahead = Math.min(1, u + 20 / length);
      curve.getPointAt(ahead, tmpA);
      tmpA.y -= 3.0;
      // Gentle attractors: gate fans, the Okrąglak while passing it, the tunnel when settling
      const wGate = smooth(0.15, 0.27, t) * (1 - smooth(0.33, 0.43, t)) * 0.35;
      const wOkr = smooth(0.33, 0.45, t) * (1 - smooth(0.56, 0.64, t)) * 0.5;
      const wTun = smooth(0.76, 0.97, t);
      out.look.copy(tmpA).lerp(lookGate, wGate).lerp(lookOkr, wOkr).lerp(lookTunnel, wTun);
      // Peel-off: hand the look target over from the orbit smoothly
      const wOrbit = 1 - smooth(0.0, 0.14, t);
      if (wOrbit > 0) out.look.lerp(orbitEnd.look, wOrbit);

      out.roll = 0;
      out.bank = smooth(0.0, 0.08, t) * (1 - smooth(0.8, 0.97, t));
      out.speedRel = (uAt(Math.min(1, t + 0.005)) - uAt(Math.max(0, t - 0.005))) / 0.01;
      // FOV punch with speed, settle narrower for the tunnel
      out.fov = lerp(50, 62, smooth(0.08, 0.3, t)) * (1 - smooth(0.7, 1, t)) + 46 * smooth(0.7, 1, t);
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Horizon guard for the drone shots (orbit + FPV): the brick city round the stadium
// (surroundings.js) is a disc of radius 300 and past its edge there is nothing but the sky
// dome. A drone camera that sees the ground beyond R would show that empty rim, so it is tipped
// down just enough that every ray of its frame either lands on the city inside R, goes into
// the stadium (STADIUM box: the stands hide what is behind them) or nothing at all. Pure: the
// intro (introCinematic.js) smooths the angle it returns.
// ---------------------------------------------------------------------------
export const HORIZON = Object.freeze({
  R: 272, // the ground any ray may land on (the disc is 300: its edge stays out of the frame)
  STADIUM: { x0: -58, x1: 58, z0: -46, z1: 42, y1: 21 }, // the bowl's walls and stands (they hide the rays)
  STEP: 0.5 * (Math.PI / 180),
  MAX: 0.85, // rad
  COLS: 9,
  ROWS: 9,
});

const _hf = new THREE.Vector3();
const _hu = new THREE.Vector3();
const _hr = new THREE.Vector3();
const _hd = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);

/** The ray (pos, d) hits the stadium box before the ground (at ground distance tg). */
function hitsStadium(p, d, tg) {
  const B = HORIZON.STADIUM;
  let t0 = 0;
  let t1 = tg;
  const slab = (o, v, lo, hi) => {
    if (Math.abs(v) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / v;
    let b = (hi - o) / v;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  return slab(p.x, d.x, B.x0, B.x1) && slab(p.z, d.z, B.z0, B.z1) && slab(p.y, d.y, -1, B.y1);
}

/** Some ray of a frame looking along f (unit; up u, right r) lands past HORIZON.R. */
function seesRim(p, f, u, r, tv, th) {
  const H = HORIZON;
  for (let j = 0; j < H.ROWS; j++) {
    const v = 1 - (2 * j) / (H.ROWS - 1);
    for (let i = 0; i < H.COLS; i++) {
      const s = -1 + (2 * i) / (H.COLS - 1);
      _hd.copy(f).addScaledVector(u, v * tv).addScaledVector(r, s * th);
      if (_hd.y >= 0) {
        if (hitsStadium(p, _hd, 1e4)) continue; // (up at a stand)
        return true; // the sky: past the rim too (it shows above the empty edge)
      }
      const tg = -p.y / _hd.y;
      const x = p.x + _hd.x * tg;
      const z = p.z + _hd.z * tg;
      if (x * x + z * z <= H.R * H.R) continue;
      if (hitsStadium(p, _hd, tg)) continue;
      return true;
    }
  }
  return false;
}

/**
 * How far (rad) to tip a drone camera at pos looking at look down so its frame (vertical fov in
 * degrees, aspect w/h) shows no ground past the city's rim and no sky. 0 when it shows none already.
 */
export function horizonTilt(pos, look, fov, aspect) {
  _hf.subVectors(look, pos).normalize();
  _hr.crossVectors(_hf, _UP);
  if (_hr.lengthSq() < 1e-8) return 0; // straight down / up
  _hr.normalize();
  const tv = Math.tan((fov * Math.PI) / 360);
  const th = tv * aspect;
  const f = new THREE.Vector3();
  const u = new THREE.Vector3();
  for (let k = 0; k <= HORIZON.MAX; k += HORIZON.STEP) {
    f.copy(_hf).applyAxisAngle(_hr, -k);
    u.crossVectors(_hr, f);
    if (!seesRim(pos, f, u, _hr, tv, th)) return k;
  }
  return HORIZON.MAX;
}

/** Tip the look point of a camera at pos down by k rad (about its horizontal right axis). */
export function tiltLook(pos, look, k) {
  if (!(k > 0)) return look;
  _hf.subVectors(look, pos);
  _hr.crossVectors(_hf, _UP);
  if (_hr.lengthSq() < 1e-8) return look;
  _hr.normalize();
  _hf.applyAxisAngle(_hr, -k);
  return look.copy(pos).add(_hf);
}

// ---------------------------------------------------------------------------
// CameraSmoother — critically damped springs on look direction, bank (roll) and FOV.
// Fixed 1/240 s substeps so the result is frame-rate independent and deterministic.
// Position is never filtered (it is already C1 on the arc-length spline).
// ---------------------------------------------------------------------------
export class CameraSmoother {
  constructor() {
    this.dir = new THREE.Vector3(0, 0, 1);
    this.dirVel = new THREE.Vector3();
    this.roll = 0;
    this.rollVel = 0;
    this.fov = 45;
    this.fovVel = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.ready = false;
    this.shot = '';
    this._target = new THREE.Vector3();
    this._acc = new THREE.Vector3();
  }

  reset() {
    this.ready = false;
  }

  /** Mutates pose.look / pose.roll / pose.fov in place. */
  apply(pose, dt) {
    const target = this._target.copy(pose.look).sub(pose.pos);
    const dist = Math.max(1e-3, target.length());
    target.divideScalar(dist);
    const away = (s) => s === 'tifo' || s === 'capo' || s === 'guest'; // the walkout's cut aways
    const hardCut = (this.shot === 'walkout' && pose.shot === 'lineup') || (this.shot !== pose.shot && (away(this.shot) || away(pose.shot)));
    if (!this.ready || hardCut) {
      this.dir.copy(target);
      this.dirVel.set(0, 0, 0);
      this.roll = 0;
      this.rollVel = 0;
      this.fov = pose.fov;
      this.fovVel = 0;
      this.yaw = Math.atan2(target.x, target.z);
      this.yawRate = 0;
      this.ready = true;
    }
    this.shot = pose.shot;

    const fpv = pose.shot === 'fpv';
    const wDir = fpv ? 3.6 : pose.shot === 'orbit' ? 4.0 : 6.0;
    const bankW = pose.bank || 0;
    const h = 1 / 240;
    let steps = Math.max(1, Math.round(Math.min(0.1, Math.max(0, dt)) / h));
    const hh = Math.min(0.1, Math.max(0, dt)) / steps || 0;
    while (steps-- > 0 && hh > 0) {
      // direction spring (renormalised)
      this._acc.copy(target).sub(this.dir).multiplyScalar(wDir * wDir).addScaledVector(this.dirVel, -2 * wDir);
      this.dirVel.addScaledVector(this._acc, hh);
      this.dir.addScaledVector(this.dirVel, hh).normalize();
      // bank from the smoothed heading's yaw rate (right turn -> right wing down)
      const yaw = Math.atan2(this.dir.x, this.dir.z);
      let dy = yaw - this.yaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw = yaw;
      this.yawRate += (dy / hh - this.yawRate) * Math.min(1, hh * 8);
      const rollTarget = THREE.MathUtils.clamp(this.yawRate * 0.34, -0.36, 0.36) * bankW;
      const wR = 3.0;
      this.rollVel += ((rollTarget - this.roll) * wR * wR - 2 * wR * this.rollVel) * hh;
      this.roll += this.rollVel * hh;
      const wF = 2.6;
      this.fovVel += ((pose.fov - this.fov) * wF * wF - 2 * wF * this.fovVel) * hh;
      this.fov += this.fovVel * hh;
    }
    pose.look.copy(pose.pos).addScaledVector(this.dir, dist);
    pose.roll = this.roll + (pose.roll || 0) * (1 - bankW);
    pose.fov = this.fov;
    return pose;
  }
}

// ---------------------------------------------------------------------------
// Walkout choreography
// ---------------------------------------------------------------------------
export function walkoutDuration(perSide = 6) {
  // Last pair leaves at REF_LEAD + (perSide - 1) * gap and walks ~15 m; + turn-to-face time
  return REF_LEAD_SEC + (perSide - 1) * PAIR_GAP_SEC + 15.0 / WALK_SPEED + 1.0;
}

/** Lineup spot for team side (red = -1 / west, blue = +1 / east), walkout order k (0 = keeper, first out). */
export function lineupSpot(side, k, perSide = 6) {
  return { x: side * (LINEUP.inner + (perSide - 1 - k) * LINEUP.spacing), z: LINEUP.z };
}

/**
 * Plans for referee + 2×6 players. Each: { key, team, slot, delay, curve, length, spot }.
 * delay is seconds after timeline.walk0.
 */
export function buildWalkPlans({ perSide = 6, lane: apart = 0.5 } = {}) {
  const plans = [];
  const mk = (pts) => {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal');
    c.arcLengthDivisions = 300;
    return c;
  };
  const z0 = -21.4; // just in front of the inflatable's dark back wall (which masks the modelled arch)
  const ref = mk([
    [0, z0],
    [0, TUNNEL.zMouth + 0.5],
    [0, -13.0],
    [0, LINEUP.z],
  ]);
  plans.push({ key: 'ref', team: 'ref', slot: -1, delay: 0, curve: ref, length: ref.getLength(), spot: { x: 0, z: LINEUP.z } });

  for (const [team, side] of [['red', -1], ['blue', 1]]) {
    for (let k = 0; k < perSide; k++) {
      const spot = lineupSpot(side, k, perSide);
      const lane = side * apart; // (AMP FUTBOL: wider, there are crutches either side of a man)
      const cx = side * (apart + 0.85);
      const c = mk([
        [lane, z0],
        [lane, TUNNEL.zMouth + 0.3],
        [cx, -13.2],
        [lerp(cx, spot.x, 0.5), LINEUP.z - 1.15],
        [spot.x, spot.z],
      ]);
      plans.push({
        key: `${team}_${k}`,
        team,
        slot: k,
        delay: REF_LEAD_SEC + k * PAIR_GAP_SEC,
        curve: c,
        length: c.getLength(),
        spot,
      });
    }
  }
  return plans;
}

const _tan = new THREE.Vector3();
/**
 * Walker state at time `t` seconds after walk0. Returns { visible, x, z, yaw, speed, arrived }.
 * yaw follows the z_forward convention (0 = facing +Z / south; PI = facing the main stand).
 */
export function walkerState(plan, t, out) {
  const tl = t - plan.delay;
  const walkTime = plan.length / WALK_SPEED;
  if (tl <= 0) {
    plan.curve.getPointAt(0, _tan);
    out.x = _tan.x;
    out.z = _tan.z;
    out.yaw = 0;
    out.speed = 0;
    out.visible = false;
    out.arrived = false;
    return out;
  }
  out.visible = true;
  if (tl < walkTime) {
    // short ease-in on the first stride, constant pace after
    const s = Math.min(plan.length, WALK_SPEED * (tl < 0.4 ? (tl * tl) / 0.8 : tl - 0.2));
    const u = clamp01(s / plan.length);
    plan.curve.getPointAt(u, _tan);
    out.x = _tan.x;
    out.z = _tan.z;
    plan.curve.getTangentAt(u, _tan);
    out.yaw = Math.atan2(_tan.x, _tan.z);
    out.speed = WALK_SPEED;
    out.arrived = false;
    return out;
  }
  out.x = plan.spot.x;
  out.z = plan.spot.z;
  // Turn to face the main stand over ~0.7 s
  plan.curve.getTangentAt(1, _tan);
  const yawEnd = Math.atan2(_tan.x, _tan.z);
  let d = Math.PI - yawEnd;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  out.yaw = yawEnd + d * easeInOut((tl - walkTime) / 0.7);
  out.speed = 0;
  out.arrived = true;
  return out;
}

// ---------------------------------------------------------------------------
// KLOCKOWA ESKORTA: a mini Klocuch kid in his team's shirt walks out beside every player of both sixes (on
// the outer side of each, so the two columns still pass abreast through the arch), stands in a front row
// before him through the anthem waving to the Młyn (east stand), and trots back into the inflatable before
// the final fade. Pure geometry: introCinematic.js owns the figures.
// ---------------------------------------------------------------------------
export const ESCORT = Object.freeze({
  scale: 0.55, // of a full Klocuch (2.35 m): a ~1.3 m kid
  side: 0.98, // beside his player, on the outer side, clear of his hanging hand (in the arch: |x| 1.48 + 0.42 < 1.95)
  turn: 1.12, // ...a little wider on the way round to the line (the hands swing wider on the turn)
  front: 0.95, // in front of the player in the line (towards the main stand)
  halfW: 0.42, // half the kid's shoulder width (the full figure's 1.45 × scale, rounded up)
  mlyn: Object.freeze({ x: 38, z: 0 }), // sector C on the east stand
  toMlyn: 0.6, // how far the kid turns from the main stand towards the Młyn (0 = camera, 1 = Młyn)
  runSpeed: 3.4, // the trot back
  runLead: 6.6, // no look round the bowl: the first kid leaves this long before the anthem's last shot ends...
  runAfterClimax: 0.6, // ...but never before the climax (+ this)
  runSpinLead: 1.6, // look round (SPIN), no finale: off this long before the lens is back (in before the fade)
  runWideLead: 0.9, // look round + dragon finale: off as the closing wide shot finds the line (it is on it ~1.5 s)...
  runFadeMargin: 0.8, // ...and in the inflatable while the lens is on the dragon, this long before the fade
  runFinaleGrace: 1.2, // no look round, dragon finale: the last ones may still be on their way as the lens tilts up
  runGap: 0.2, // one after another, the nearest to the tunnel first
  hideZ: TUNNEL.zMouth - 0.9, // inside the inflatable (its dark back wall masks the rest)
});

/** The line spot of the kid in front of walker k of team side (red = -1). */
export function escortSpot(side, k) {
  const p = lineupSpot(side, k);
  return { x: p.x, z: p.z - ESCORT.front };
}

/**
 * Escort plans, one kid per player of each team (default: both): { key, team, slot, side, delay, curve, length,
 * walker (the player's plan), spot, run, runLength, runOrder, runMax }. They walk the walker's path fraction
 * for fraction (abreast of him all the way, on his outer side), then hold the front-row spot.
 * @param {Array} walkPlans buildWalkPlans() output
 * @param {string[]} [teams]
 */
export function buildEscortPlans(walkPlans, teams = ['red', 'blue']) {
  const list = Array.isArray(teams) ? teams : [teams];
  const mk = (pts) => {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal');
    c.arcLengthDivisions = 300;
    return c;
  };
  const z0 = -21.4;
  const out = [];
  for (const w of walkPlans || []) {
    if (!list.includes(w.team)) continue;
    const team = w.team;
    const side = team === 'red' ? -1 : 1;
    const k = w.slot;
    const spot = escortSpot(side, k);
    // the player's own control points, pushed out to his outer side (right of him for Wisła walking out,
    // then on the main stand's side once he turns along the line); the last one is the kid's line spot
    const wp = w.curve.points;
    const pts = wp.map((p, i) => {
      if (i === wp.length - 1) return [spot.x, spot.z];
      const a = wp[Math.max(0, i - 1)];
      const b = wp[Math.min(wp.length - 1, i + 1)];
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      const n = Math.hypot(tx, tz) || 1;
      const off = i < 2 ? ESCORT.side : ESCORT.turn;
      const x = p.x + (side * tz * off) / n;
      // (the line's inner end, where the player curls back onto his spot: the kid goes straight in front)
      if (i === wp.length - 2 && side * x > side * spot.x) return [p.x + side * 0.4, p.z - ESCORT.front - 0.45];
      return [x, p.z - (side * tx * off) / n];
    });
    const curve = mk(pts);
    // the trot back: across the front of the line to the arch, then in along the outer lane
    const back = side * 0.95;
    const run = mk([
      [spot.x, spot.z],
      [lerp(spot.x, back, 0.55), LINEUP.z - 3.6],
      [back, -15.6],
      [back, TUNNEL.zMouth + 0.2],
      [back, z0],
    ]);
    out.push({
      key: `escort_${team}_${k}`,
      team,
      slot: k,
      side,
      delay: w.delay,
      curve,
      length: curve.getLength(),
      walker: w,
      spot,
      run,
      runLength: run.getLength(),
      runOrder: 5 - k, // the one nearest the arch (k = 5) goes first
    });
  }
  // (one pace for all: nobody catches up the kid ahead)
  const runMax = Math.max(0, ...out.map((p) => p.runLength));
  for (const p of out) p.runMax = runMax;
  return out;
}

/** The facing of a kid standing in the line: between the main stand (PI) and the Młyn. */
export function escortYaw(plan) {
  const toMlyn = Math.atan2(ESCORT.mlyn.x - plan.spot.x, ESCORT.mlyn.z - plan.spot.z);
  let d = toMlyn - Math.PI;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.PI + d * ESCORT.toMlyn;
}

/** Timeline seconds (absolute) when this kid sets off back to the tunnel. */
export function escortRunStart(plan, tl) {
  return escortRunWindow(tl).first + plan.runOrder * ESCORT.runGap;
}

/**
 * When the six trot off: { first (the first kid leaves), deadline (the last one is in) }, absolute timeline
 * seconds. The lens must be on the line to see it: after the look round the bowl (SPIN) when there is one,
 * in the closing wide shot otherwise; all in before the shot leaves the players (finale) or the fade.
 */
export function escortRunWindow(tl) {
  const after = tl.climax + ESCORT.runAfterClimax;
  if (tl.spin1 != null && tl.finale0 != null) {
    // the look round the bowl leaves the line out of frame until the wide shot is nearly there: the trot
    // starts in it, the rest of the way runs on under the finale
    return { first: Math.max(after, tl.wideEnd - ESCORT.runWideLead), deadline: tl.end - ESCORT.runFadeMargin };
  }
  if (tl.spin1 != null) return { first: Math.max(after, tl.spin1 - ESCORT.runSpinLead), deadline: tl.wideEnd };
  const deadline = tl.finale0 != null ? tl.wideEnd + ESCORT.runFinaleGrace : tl.wideEnd;
  return { first: Math.max(after, tl.wideEnd - ESCORT.runLead), deadline };
}

const _et = new THREE.Vector3();
/**
 * The trot speed, the same for all six (so nobody catches up the kid ahead): ESCORT.runSpeed, quicker only
 * when the anthem's tail is too short for the last one to be in before the shot ends.
 */
export function escortRunSpeed(plan, tl) {
  const w = escortRunWindow(tl);
  const room = w.deadline - w.first - 5 * ESCORT.runGap - 0.25;
  return Math.max(ESCORT.runSpeed, plan.runMax / Math.max(1.2, room) + 0.4);
}

/**
 * Kid state at absolute timeline time t: { visible, x, z, yaw, speed (m/s), arrived, phase }.
 * phase: 'wait' | 'walk' | 'line' | 'run' | 'gone'.
 */
export function escortState(plan, t, tl, out) {
  const run0 = escortRunStart(plan, tl);
  out.arrived = false;
  if (t >= run0) {
    const v = escortRunSpeed(plan, tl);
    const r = t - run0;
    const s = Math.min(plan.runLength, v * (r < 0.35 ? (r * r) / 0.7 : r - 0.175));
    const u = clamp01(s / plan.runLength);
    plan.run.getPointAt(u, _et);
    out.x = _et.x;
    out.z = _et.z;
    plan.run.getTangentAt(u, _et);
    out.yaw = Math.atan2(_et.x, _et.z);
    out.speed = u < 1 ? v : 0;
    out.visible = u < 1 && out.z > ESCORT.hideZ;
    out.phase = out.visible ? 'run' : 'gone';
    return out;
  }
  // abreast of his player: the same share of the way at his pace (walkerState), the kid's path a little
  // shorter or longer; in the line once the whole way is walked (no snap onto the spot)
  const tl0 = t - tl.walk0 - plan.walker.delay;
  if (tl0 <= 0) {
    plan.curve.getPointAt(0, _et);
    out.x = _et.x;
    out.z = _et.z;
    out.yaw = 0;
    out.speed = 0;
    out.visible = false;
    out.phase = 'wait';
    return out;
  }
  out.visible = true;
  const sw = WALK_SPEED * (tl0 < 0.4 ? (tl0 * tl0) / 0.8 : tl0 - 0.2);
  if (sw < plan.walker.length) {
    const u = clamp01(sw / plan.walker.length);
    plan.curve.getPointAt(u, _et);
    out.x = _et.x;
    out.z = _et.z;
    plan.curve.getTangentAt(u, _et);
    out.yaw = Math.atan2(_et.x, _et.z);
    out.speed = (WALK_SPEED * plan.length) / plan.walker.length;
    out.phase = 'walk';
    return out;
  }
  out.x = plan.spot.x;
  out.z = plan.spot.z;
  plan.curve.getTangentAt(1, _et);
  const yawEnd = Math.atan2(_et.x, _et.z);
  let d = escortYaw(plan) - yawEnd;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const since = (sw - plan.walker.length) / WALK_SPEED;
  out.yaw = yawEnd + d * easeInOut(since / 0.8);
  out.speed = 0;
  out.arrived = true;
  out.phase = 'line';
  return out;
}

// ---------------------------------------------------------------------------
// Shot C — walkout tracking (low, from the blue side of the columns)
// ---------------------------------------------------------------------------
export function walkoutPose(t, tl, out) {
  // t: absolute timeline seconds
  let a = clamp01((t - tl.fpv1) / Math.max(1, tl.cut - tl.fpv1));
  if (tl.away0 != null) {
    // the cut away (the choreo TIFO_SHOT, the capo CAPO_SHOT): the tracking up to it at the usual pace, and
    // back from it to the second phase, the lines fanning out (the teams walked on meanwhile)
    const base = tl.walkBase;
    a = t < tl.away0 ? clamp01((t - tl.fpv1) / Math.max(1, base - tl.fpv1)) : lerp(0.62, 1, clamp01((t - tl.away1) / Math.max(1, tl.cut - tl.away1)));
  }
  // Phase 1 (0 → .55): low side tracking alongside the columns as they leave the tunnel
  // Phase 2 (.55 → 1): rise and drift back to watch the two lines fan out into the row
  const p1 = easeInOut(a / 0.55);
  const p2 = easeInOut((a - 0.55) / 0.45);
  // Camera backs away diagonally ahead of the columns, looking back at the faces coming out
  const lead = lerp(-18.5, -13.0, p1); // z of the front of the column being framed
  out.pos.set(lerp(2.6, 4.8, p1), lerp(2.2, 1.6, p1), lerp(-12.2, -14.4, p1));
  out.look.set(lerp(TUNNEL.x, 0.3, p1), lerp(1.5, 1.35, p1), lerp(TUNNEL.zMouth - 1.0, lead - 1.5, p1));
  if (a > 0.55) {
    out.pos.lerp(_v.set(6.8, 5.0, -19.8), p2);
    out.look.lerp(_v.set(-1.5, 1.0, LINEUP.z), p2);
  }
  out.fov = lerp(46, 40, p1) + (a > 0.55 ? 8 * p2 : 0);
  out.roll = 0;
  out.bank = 0;
  return out;
}
const _v = new THREE.Vector3();

// Shot C2 — the Młyn's choreo (TIFO_SHOT): a slow pull-back from the pitch on sector C
export function tifoPose(t, tl, out) {
  const a = easeInOut(clamp01((t - tl.tifo0) / TIFO_SHOT.dur));
  const A = TIFO_SHOT.from;
  const B = TIFO_SHOT.to;
  out.pos.set(lerp(A.pos[0], B.pos[0], a), lerp(A.pos[1], B.pos[1], a), lerp(A.pos[2], B.pos[2], a));
  out.look.set(lerp(A.look[0], B.look[0], a), lerp(A.look[1], B.look[1], a), lerp(A.look[2], B.look[2], a));
  out.fov = lerp(A.fov, B.fov, a);
  out.roll = 0;
  out.bank = 0;
  return out;
}

// Shot C3 — the bald capo (?lysy, CAPO_SHOT): round him on his nest, from behind to his face
export function capoPose(t, tl, out) {
  const a = easeInOut(clamp01((t - tl.capo0) / CAPO_SHOT.dur));
  CAPO_PATH.getPointAt(a, out.pos);
  const L = CAPO_SHOT.look;
  out.look.set(lerp(L.from[0], L.to[0], a), lerp(L.from[1], L.to[1], a), lerp(L.from[2], L.to[2], a));
  out.fov = lerp(CAPO_SHOT.fov.from, CAPO_SHOT.fov.to, a);
  out.roll = 0;
  out.bank = 0;
  return out;
}

// Shot C4 — the fan from a Bricket link on its seat (GUEST_SHOT)
export function guestPose(t, tl, out) {
  const x = clamp01((t - tl.guest0) / GUEST_SHOT.dur);
  const a = 1 - (1 - x) ** 2.4; // (in quickly, then drifting on)
  const A = GUEST_SHOT.from;
  const B = GUEST_SHOT.to;
  const at = tl.guest;
  const d = lerp(A.d, B.d, a);
  // (from the side of the pitch's middle: next to the Okrąglak its canopy would be in the way)
  const side = Math.cos(at.yaw) * at.x - Math.sin(at.yaw) * at.z > 0 ? -1 : 1;
  const yaw = at.yaw + lerp(A.side, B.side, a) * side;
  const head = at.y + (at.head ?? GUEST_SHOT.head);
  const low = 1 - smooth(12, 14.5, at.y); // (the last rows: the roof is right over their heads)
  out.pos.set(at.x + Math.sin(yaw) * d, head + lerp(A.up, B.up, a) * low, at.z + Math.cos(yaw) * d);
  out.look.set(at.x, head - 0.1, at.z);
  out.fov = lerp(A.fov, B.fov, a);
  out.roll = 0;
  out.bank = 0;
  return out;
}

// ---------------------------------------------------------------------------
// Shot D — anthem: slow dolly along the faces, then crane to a wide shot on the climax
// ---------------------------------------------------------------------------
export function lineupPose(t, tl, out) {
  const dollyEnd = tl.climax;
  // unclamped past the climax: the dolly keeps gliding while the crane takes over (no velocity step)
  const a = Math.max(0, (t - tl.lineup0) / Math.max(1, dollyEnd - tl.lineup0));
  const span = LINEUP.inner + ((tl.perSide || 6) - 1) * LINEUP.spacing + 0.6;
  const x = lerp(-span, span, a);
  const camZ = LINEUP.z - 3.9;
  out.pos.set(x, 2.05, camZ);
  out.look.set(x + 0.9, 1.78, LINEUP.z);
  out.fov = 30;
  out.roll = 0;
  out.bank = 0;
  if (t > dollyEnd && tl.spin0 != null) {
    const s = t - dollyEnd;
    const dur = tl.spin1 - tl.spin0;
    // lift to the centre circle, nose coming up
    const up = easeInOut(s / SPIN.rise);
    // the dolly looks south-south-east: the turn starts from that heading and comes back to it
    const yaw0 = Math.atan2(0.9, LINEUP.z - camZ);
    const turn = spinEase((s - (SPIN.rise - SPIN.lead)) / (dur + SPIN.lead));
    const yaw = yaw0 + turn * Math.PI * 2;
    const pitch = SPIN.pitch * smooth(0, SPIN.rise, s);
    const sy = lerp(SPIN.y0, SPIN.y1, clamp01((s - SPIN.rise) / dur));
    // (height first: the lens clears the players' heads before it crosses their line)
    out.pos.set(lerp(out.pos.x, SPIN.x, up), lerp(out.pos.y, sy, smooth(0, SPIN.rise * 0.7, s)), lerp(out.pos.z, SPIN.z, up));
    _w.set(
      out.pos.x + Math.sin(yaw) * Math.cos(pitch) * SPIN.dist,
      out.pos.y + Math.sin(pitch) * SPIN.dist,
      out.pos.z + Math.cos(yaw) * Math.cos(pitch) * SPIN.dist
    );
    out.look.lerp(_w, up);
    out.fov = lerp(30, SPIN.fov, up);
    // ...and back to the wide shot behind the line, with the slow push-in until the fade
    const sb = t - tl.spin1;
    if (sb > 0) {
      const c = easeInOut(sb / SPIN.back);
      const push = clamp01(sb / Math.max(1, tl.wideEnd - tl.spin1));
      const pe = push * push * (3 - 2 * push);
      out.pos.lerp(_v.set(0, lerp(9.5, 6.6, pe), lerp(-28.5, -21.5, pe)), c);
      out.look.lerp(_w.set(0, lerp(2.4, 1.7, pe), 2.0), c);
      out.fov = lerp(SPIN.fov, 47, c);
    }
  } else if (t > dollyEnd) {
    // Crane up & back over ~3.6 s, then a slow push-in until the fade
    const c = easeInOut((t - dollyEnd) / 3.6);
    const push = clamp01((t - dollyEnd - 3.6) / Math.max(1, tl.wideEnd - dollyEnd - 3.6));
    const pe = push * push * (3 - 2 * push);
    const wide = _v.set(0, lerp(9.5, 6.6, pe), lerp(-28.5, -21.5, pe));
    out.pos.lerp(wide, c);
    out.look.lerp(_w.set(0, lerp(2.4, 1.7, pe), 2.0), c);
    out.fov = lerp(30, 47, c);
  }
  if (tl.finale0 != null && t > tl.finale0) {
    // Finale: the lens leaves the players and climbs to the dragon on the south roof
    const f = t - tl.finale0;
    const up = easeInOut(f / FINALE.tilt);
    const push = clamp01(f / FINALE.dur);
    out.pos.lerp(_v.set(FINALE.cam[0], FINALE.cam[1], FINALE.cam[2]), up);
    out.look.lerp(_w.set(FINALE.look[0], FINALE.look[1], FINALE.look[2]), up);
    out.fov = lerp(out.fov, FINALE.fov - FINALE.push * push, up);
  }
  return out;
}
const _w = new THREE.Vector3();

// ---------------------------------------------------------------------------
// The dragon (dragon.js): where it is and what it does at timeline time t
// ---------------------------------------------------------------------------
export function makeDragonState() {
  return { visible: false, mode: 'fly', pos: new THREE.Vector3(), yaw: 0, pitch: 0, bank: 0, scale: 1, flapRate: 0.6, flapAmp: 0.5, phase: null, glide: 0, roar: 0, fire: 0, sweep: 0 };
}

/**
 * Opening glide: over the roof crown in front of the orbiting camera, the same way round and a
 * little faster, so it crosses the frame from one edge to the other; then away and up.
 */
function dragonFlyPos(t, tl, out) {
  const F = DRAGON_PATH.fly;
  const tL = tl.fpv0 + F.leave;
  const at = (tt, o) => {
    const u = tt / (tl.fpv0 - tl.orbit0);
    const th = lerp(ORBIT.a0, ORBIT.a1, u) + lerp(F.d0, F.d1, u);
    const r = lerp(F.r0, F.r1, u);
    return o.set(ORBIT.cx + Math.cos(th) * r, lerp(F.y0, F.y1, smooth(0, 1, u)) + Math.sin(tt * 0.9) * 0.8, ORBIT.cz + Math.sin(th) * r);
  };
  if (t <= tL) return at(t, out);
  // past the orbit: straight on along the tangent, climbing away from the drone's dive
  const s = t - tL;
  at(tL, out);
  at(tL - 0.05, _dv); // (own scratch vector: dragonState passes _d and _d2 in as out)
  _dv.subVectors(out, _dv).multiplyScalar(1 / 0.05);
  out.addScaledVector(_dv, s);
  out.y += F.climb * s * s;
  return out;
}

const _d = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _dv = new THREE.Vector3();

/**
 * Wing work in the opening flight: mostly a glide on spread wings, one slow deep beat on the way
 * (the wings rise slowly, drive down fast and settle), then powered strokes for the climb out.
 * Sets out.phase (wing angle follows sin(phase)), out.glide and out.flapAmp.
 */
function dragonWings(t, tl, out) {
  const F = DRAGON_PATH.fly;
  const TAU = Math.PI * 2;
  out.flapAmp = F.flapAmp;
  const climb0 = tl.fpv0 + F.leave - F.climbLead;
  if (t >= climb0) {
    const n = (t - climb0) / F.climbBeat;
    const f = n - Math.floor(n);
    out.phase = TAU * Math.floor(n) + TAU * f - 0.5 * Math.sin(TAU * f);
    out.glide = 1 - smooth(0, 0.7, t - climb0);
    return;
  }
  const b0 = F.t0 + (climb0 - F.t0) * F.beatAt - F.beat / 2;
  const f = (t - b0) / F.beat;
  if (b0 > F.t0 + 0.3 && f > 0 && f < 1) {
    out.phase = TAU * f - Math.sin(TAU * f);
    out.glide = 1 - Math.sin(Math.PI * f) ** 2;
    return;
  }
  out.phase = 0;
  out.glide = 1;
}

export function dragonState(t, tl, out) {
  const F = DRAGON_PATH.fly;
  const P = DRAGON_PATH.perch;
  out.roar = 0;
  out.fire = 0;
  out.sweep = 0;
  out.glide = 0;
  out.phase = null;
  const perchAt = tl.finale0 != null ? tl.finale0 - P.lead : Infinity;
  let pos = null;
  if (t >= perchAt) {
    const f = t - tl.finale0;
    out.visible = true;
    out.mode = 'perch';
    out.pos.set(P.x, P.y, P.z);
    out.yaw = P.yaw;
    out.pitch = P.pitch;
    out.bank = 0;
    out.scale = P.scale;
    out.flapRate = 1.15;
    out.flapAmp = 0.45;
    out.roar = smooth(FINALE.roarAt - 0.35, FINALE.roarAt + 0.45, f) * (1 - smooth(FINALE.fireEnd + 0.4, FINALE.dur + 0.4, f));
    out.fire = smooth(FINALE.fireAt, FINALE.fireAt + 0.3, f) * (1 - smooth(FINALE.fireEnd, FINALE.fireEnd + 0.45, f));
    out.sweep = Math.sin((f - FINALE.fireAt) * 1.25) * 0.42 * smooth(FINALE.fireAt - 0.4, FINALE.fireAt + 0.6, f);
    return out;
  }
  if (t >= F.t0 && t < tl.fpv0 + F.leave + F.gone) {
    pos = dragonFlyPos;
    out.scale = F.scale;
    dragonWings(t, tl, out);
  }
  out.visible = Boolean(pos);
  if (!pos) return out;
  out.mode = 'fly';
  // heading, climb and bank from the path itself
  pos(t, tl, out.pos);
  pos(t - 0.06, tl, _d);
  pos(t - 0.12, tl, _d2);
  const vx = out.pos.x - _d.x;
  const vy = out.pos.y - _d.y;
  const vz = out.pos.z - _d.z;
  const yaw = Math.atan2(vx, vz);
  let turn = yaw - Math.atan2(_d.x - _d2.x, _d.z - _d2.z);
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  out.yaw = yaw;
  out.pitch = -Math.atan2(vy, Math.hypot(vx, vz)) * 0.7;
  // (soaring: a slow roll from wing to wing on top of the bank into the turn)
  out.bank = THREE.MathUtils.clamp(-(turn / 0.06) * 0.55, -0.6, 0.6) + Math.sin(t * 0.7) * F.sway * out.glide;
  return out;
}

/** Full deterministic camera for absolute timeline time t (no shake). */
export function cameraAt(t, tl, fpv, out) {
  if (t < tl.fpv0) {
    orbitPose((t - tl.orbit0) / (tl.fpv0 - tl.orbit0), out);
    out.shot = 'orbit';
  } else if (t < tl.fpv1) {
    fpv.pose((t - tl.fpv0) / (tl.fpv1 - tl.fpv0), out);
    out.shot = 'fpv';
  } else if (tl.tifo0 != null && t >= tl.tifo0 && t < tl.tifo1) {
    tifoPose(t, tl, out);
    out.shot = 'tifo';
  } else if (tl.capo0 != null && t >= tl.capo0 && t < tl.capo1) {
    capoPose(t, tl, out);
    out.shot = 'capo';
  } else if (tl.guest0 != null && t >= tl.guest0 && t < tl.guest1) {
    guestPose(t, tl, out);
    out.shot = 'guest';
  } else if (t < tl.cut) {
    walkoutPose(t, tl, out);
    out.shot = 'walkout';
  } else {
    lineupPose(t, tl, out);
    if (tl.finale0 != null && t > tl.finale0 + FINALE.tilt * 0.3) out.shot = 'finale';
    else out.shot = t < tl.climax ? 'lineup' : tl.spin0 != null && t < tl.spin1 + SPIN.back * 0.5 ? 'spin' : 'wide';
  }
  return out;
}

export function makePose() {
  return { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0, bank: 0, speedRel: 0, shot: '' };
}
