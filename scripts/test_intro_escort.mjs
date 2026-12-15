// KLOCKOWA ESKORTA (scene/introShots.js ESCORT, scene/introCinematic.js): a mini Klocuch kid walks out beside every
// player of both sixes, stands in a front row through the anthem facing towards the Młyn, and trots back into the inflatable
// before the final fade. Checks the geometry (arch, spacing, nobody walking through anybody), the timing (run-off
// before the fade, with and without the anthem's cue sheet, with and without the dragon finale; and that the trot
// is in frame: projected through the film's own camera), the kids' look and, in the source, the guards (low tier,
// Trening, ROZWAŁKA) and the clean-up.
// Run: node scripts/test_intro_escort.mjs
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  buildEscortPlans,
  cameraAt,
  makePose,
  buildTimeline,
  buildWalkPlans,
  escortRunSpeed,
  escortRunStart,
  escortRunWindow,
  escortState,
  escortYaw,
  walkerState,
  ESCORT,
  LINEUP,
  TUNNEL,
} from '../src/scene/introShots.js';

let fails = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`  OK  ${msg}`);
  else {
    fails++;
    console.log(`  FAIL ${msg}`);
  }
};

const REAL_CUES = JSON.parse(readFileSync(new URL('../public/assets/audio/anthem.json', import.meta.url), 'utf8'));
const walkPlans = buildWalkPlans();
const plans = buildEscortPlans(walkPlans);

console.log('plans');
ok(plans.length === 12, `twelve kids (${plans.length})`);
ok(['red', 'blue'].every((tm) => plans.filter((p) => p.team === tm && p.walker.team === tm).length === 6), 'six with each team, each beside a player of his own team');
ok(plans.every((p) => p.side === (p.team === 'red' ? -1 : 1)), 'red kids on the west half, blue on the east');
ok(new Set(plans.map((p) => p.walker.key)).size === 12 && plans.every((p) => p.walker.team !== 'ref'), 'one kid per player, none for the referee');
ok(buildEscortPlans(walkPlans, ['red']).length === 6, 'one team only on request');
ok(Math.abs(ESCORT.scale - 0.55) < 1e-9, `scale ${ESCORT.scale}`);

console.log('line');
const spots = plans.map((p) => p.spot).sort((a, b) => a.x - b.x);
let minGap = Infinity;
for (let i = 1; i < spots.length; i++) minGap = Math.min(minGap, spots[i].x - spots[i - 1].x);
ok(minGap >= LINEUP.spacing - 1e-9 && minGap > ESCORT.halfW * 2, `kids ${minGap.toFixed(2)} m apart in the front row (2 × half width ${(ESCORT.halfW * 2).toFixed(2)})`);
ok(plans.every((p) => Math.abs(p.spot.x - p.walker.spot.x) < 1e-9 && p.spot.z < p.walker.spot.z - 0.8), 'each kid right in front of his player, towards the main stand');
const yaws = plans.map(escortYaw);
ok(yaws.every((y) => y > Math.PI / 2 && y < Math.PI), `facing between the main stand and the Młyn (${yaws.map((y) => y.toFixed(2)).join(', ')})`);

for (const [label, cues, finale] of [
  ['fallback timeline, no finale', null, false],
  ['fallback timeline + dragon finale', null, true],
  ['anthem cues (long tail)', { duration: 70, climax: 48, fadeOutStart: 66 }, true],
  ['anthem cues (shortest tail)', { duration: 40, climax: 30, fadeOutStart: 31 }, false],
  ['the real anthem.json + dragon finale', REAL_CUES, true],
  ['the real anthem.json, no dragon', REAL_CUES, false],
]) {
  console.log(label);
  const tl = buildTimeline(cues, { finale });
  const others = walkPlans; // the referee and both sixes
  const st = plans.map(() => ({}));
  const ws = others.map(() => ({}));
  let archOk = true;
  let minKidWalker = Infinity;
  let minKidKid = Infinity;
  let minSide = Infinity;
  let worstSide = '';
  let stepOk = true;
  const last = plans.map(() => null);
  const vRun = escortRunSpeed(plans[0], tl);
  ok(plans.every((p) => escortRunSpeed(p, tl) === vRun), `all twelve trot at the same pace (${vRun.toFixed(2)} m/s), nobody catches up`);
  let lineSeen = 0;
  let runSeen = 0;
  const goneAt = plans.map(() => null);
  for (let t = tl.walk0 - 1; t <= tl.end + 1; t += 1 / 60) {
    others.forEach((w, i) => walkerState(w, t - tl.walk0, ws[i]));
    plans.forEach((p, i) => {
      const s = escortState(p, t, tl, st[i]);
      if (s.phase === 'line') lineSeen |= 1 << i;
      if (s.phase === 'run') runSeen |= 1 << i;
      if (s.phase === 'gone' && goneAt[i] == null) goneAt[i] = t;
      if (!s.visible) {
        last[i] = null;
        return;
      }
      // in the arch (from the back wall to the mouth) the kid's shoulders stay inside the tube
      if (s.z < TUNNEL.zMouth && Math.abs(s.x - TUNNEL.x) + ESCORT.halfW > TUNNEL.radius) archOk = false;
      // no teleports: at most a running kid's step per frame
      if (last[i] && Math.hypot(s.x - last[i].x, s.z - last[i].z) > (vRun * 1.2) / 60) stepOk = false;
      last[i] = { x: s.x, z: s.z };
      others.forEach((w, j) => {
        const o = ws[j];
        if (!o.visible) return;
        const d = Math.hypot(s.x - o.x, s.z - o.z);
        minKidWalker = Math.min(minKidWalker, d);
        if (w === p.walker && s.phase === 'walk' && d < minSide) {
          minSide = d;
          worstSide = `t=${t.toFixed(1)} kid (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) player (${o.x.toFixed(2)}, ${o.z.toFixed(2)})`;
        }
      });
      plans.forEach((q, j) => {
        if (j <= i || !st[j].visible) return;
        minKidKid = Math.min(minKidKid, Math.hypot(s.x - st[j].x, s.z - st[j].z));
      });
    });
  }
  ok(archOk, 'inside the arch all the way (shoulders within TUNNEL.radius)');
  ok(stepOk, 'smooth: no jumps between frames');
  // a kid's body (~0.42 half width, ~0.3 deep) next to a player's (hands ~0.75 out from his middle)
  ok(minSide >= 0.9, `abreast of his player, never closer than 0.9 m (${minSide.toFixed(2)}; ${worstSide})`);
  ok(minKidWalker >= 0.85, `never through anybody on the pitch (closest ${minKidWalker.toFixed(2)} m)`);
  ok(minKidKid >= ESCORT.halfW * 2, `kids never through each other (closest ${minKidKid.toFixed(2)} m)`);
  ok(lineSeen === (1 << plans.length) - 1, 'every kid reached the front row');
  ok(runSeen === (1 << plans.length) - 1 && goneAt.every((g) => g != null), 'every kid trotted off and disappeared into the inflatable');
  const firstRun = Math.min(...plans.map((p) => escortRunStart(p, tl)));
  const allGone = Math.max(...goneAt);
  ok(firstRun >= tl.climax, `the run-off starts after the anthem's climax (${(firstRun - tl.climax).toFixed(1)} s after)`);
  const win = escortRunWindow(tl);
  ok(allGone <= win.deadline + 1e-6 && allGone < tl.end - 1e-6, `all in the inflatable before the final fade (${(tl.end - allGone).toFixed(1)} s to spare)`);
  if (tl.finale0 == null) ok(allGone <= tl.wideEnd + 1e-6, 'no finale: in before the anthem shot ends (the fade)');
  // in frame: some running kid projected inside the film's own camera, between the letterbox bars
  // (ui/intro.css --intro-bar 9.5vh top and bottom: |NDC y| < 0.81)
  const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500);
  const pose = makePose();
  const v = new THREE.Vector3();
  let seenRun = 0;
  for (let t = firstRun; t <= allGone; t += 0.1) {
    cameraAt(t, tl, null, pose);
    cam.fov = pose.fov;
    cam.updateProjectionMatrix();
    cam.position.copy(pose.pos);
    cam.lookAt(pose.look);
    cam.updateMatrixWorld();
    const inFrame = plans.some((p) => {
      const k = escortState(p, t, tl, {});
      if (k.phase !== 'run') return false;
      v.set(k.x, 0.8, k.z).project(cam);
      return v.z < 1 && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.81;
    });
    if (inFrame) seenRun += 0.1;
  }
  if (tl.spin1 == null) ok(seenRun >= 1.0, `no look round the bowl: the trot is in the closing wide shot (${seenRun.toFixed(1)} s in frame)`);
  else if (tl.finale0 != null) {
    // after the look round the lens never frames the front row again (the wide shot has it under the bottom bar):
    // the kids stay in line all through it and leave as the lens goes up to the dragon
    ok(firstRun >= tl.wideEnd - ESCORT.runWideLead - 1e-9, `look round + finale: in line until the wide shot, off as the lens goes to the dragon (in frame ${seenRun.toFixed(1)} s)`);
  } else ok(firstRun >= tl.spin1 - ESCORT.runSpinLead - 1e-9, `look round, no finale: off as the lens turns back, in before the fade (in frame ${seenRun.toFixed(1)} s)`);
  // (the shortest tail the timeline allows, 5 s after the climax: a quick dash, still no faster than a kid can run)
  if (tl.wideEnd - tl.climax >= 8) ok(vRun <= 5.2, `a kid's trot, not a sprint (${vRun.toFixed(2)} m/s)`);
  else ok(vRun <= 6.0, `shortest anthem tail: a quick dash (${vRun.toFixed(2)} m/s)`);
  // standing in line, the kids stay put (still enough for the anthem dolly)
  const mid = (tl.lineup0 + tl.climax) / 2;
  const a = plans.map((p) => ({ ...escortState(p, mid, tl, {}) }));
  ok(a.every((s, i) => s.phase === 'line' && s.x === plans[i].spot.x && s.z === plans[i].spot.z), 'in the front row during the anthem dolly');
}

console.log('source: introCinematic.js');
const src = readFileSync(new URL('../src/scene/introCinematic.js', import.meta.url), 'utf8');
ok(/_spawnEscort\(used\)/.test(src), 'the kids are spawned with the walkers (their faces kept off the flag)');
ok(/isLowEnd\(\)/.test(src) && /config\.mayhem/.test(src) && /config\.training/.test(src), 'skipped on the low tier, in ROZWAŁKA and Trening');
ok(/visual\.root\.scale\.setScalar\(ESCORT\.scale\)/.test(src), 'built with the regular figure factory, scaled down');
ok(/_teardownScene\(\) \{[\s\S]*?this\._disposeEscort\(\);/.test(src), 'disposed with the rest of the film (skip, finish, replay)');
ok(/this\._updateEscort\(t, step\);/.test(src), 'moved every frame of the film');
ok(/'wave'/.test(src) && /applyIntroGesture\(k,/.test(src), 'waving with the intro gestures');
const kid = /function kidLook[\s\S]*?\n\}/.exec(src)?.[0] || '';
const skins = [...(/const KID_SKIN = \[([\s\S]*?)\];/.exec(src)?.[1] || '').matchAll(/'#([0-9A-Fa-f]{6})'/g)].map((m) => parseInt(m[1], 16));
const lum = (v) => (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
ok(/beard: 'none'/.test(kid) && /hairStyle: KID_HAIR\[/.test(kid) && /playerData: \{ \.\.\.kidLook\(p, i\), \.\.\.teamKit\[plan\.team\] \}/.test(src), "the kids' look: no beard, a plain cut from KID_HAIR, over every roster face");
ok(/team: plan\.team,/.test(src) && /teamKit\[team\] = \{ kit: m\?\.kit/.test(src), "each kid in his team's shirt (a Twierdza club's own kit for the visitors)");
ok(skins.length >= 1 && skins.every((v) => lum(v) > 0.75), `fair skin for all the kids (${skins.map((v) => lum(v).toFixed(2)).join(', ')})`);
const hair = /const KID_HAIR = \[([^\]]*)\]/.exec(src)?.[1] || '';
ok(hair && !/afro|high_top|fauxhawk|slicked|spiky|quiff|curly|long/.test(hair), `plain short cuts only (${hair})`);

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
