// HIPER STRZAŁ — the human side's acrobatic finish on a high ball (QTE + cinematic).
//
// Trigger: a high ball (lob / cross / corner / long throw) last touched by red is in the air, travelling
// to a red outfielder (its pass target, else the controlled player), and the predicted meeting point
// — where the ball comes down through about head height and he can get there — lies in the box or
// within ZONE_MAX_DIST of the goal red attacks at a decent angle. When the ball is TRIGGER_LEAD s (game
// time) from that point the world drops into slow motion and a QTE ring closes in on a gold sweet spot
// over the receiver (shoot: D / Space, pad X, touch STRZAŁ). Cooldown between triggers; never during
// set-piece setup, while the super shot runs, or for blue. It costs the same as the super shot: only
// with all SUPER stars lit (hasCharge), and the press spends them (spendCharge); no press keeps them.
//
// Press: graded perfect / good / early / late -> goal odds P_GOAL (≈85 / 20 / 20 %). The shot type comes
// from the meeting height and how the receiver stands to the goal (back to goal: PRZEWROTKA, side-on:
// NOŻYCE or STRZAŁ GŁOWĄ, facing: WOLEJ / STRZAŁ GŁOWĄ / GŁOWĄ SZCZUPAKIEM). Cinematic: 360° camera orbit
// while he runs in, takes off and meets the ball (time scale solved so ball and pose meet exactly), a
// freeze-frame on the strike, the ball leaves with a gold trail, a cut to a camera beside the goal for
// the outcome: goal, a spectacular (scripted) save, the post / bar, or just wide / over. All outcomes
// are real physics launches solved to cross the goal line at the chosen spot; keeper contacts / pickups
// are off while ball.hyperShot is set (the keeper is scripted). No press: slow motion ramps out and play
// carries on.
//
// Engine hooks (matchEngine.js): engine.userControlLock, player.scripted, ball.hyperShot.
// main.js: preUpdate(dt) -> time scale for engine.update, update(state, dt) before world.syncState,
// world.timeScale *= hyperShot.timeScale, handleEvent(evt), deferCelebration(fn), resetMatch(), cancel().
//
// Debug (?debug=1): window.__hyperShot — status(), stage(kind, opts), press(), forceKind(k),
// forceOutcome(o), autoPress(offsetSec | null), cancel().
import * as THREE from 'three';
import { PITCH, BALL_RADIUS, GK_TUNING } from './constants.js';
import { launchBall, predictBallCrossing, setBallTouch, AIR_DRAG, GRAVITY } from './physics.js';
import { yawFromDir } from './ai.js';
import { attackDir } from './sides.js';
import { sequenceGapOpen } from './sequenceGap.js';
import { SuperShotAudio } from './superShotAudio.js';
import { HyperShotFx } from '../scene/hyperShotFx.js';
import { HyperShotHud } from '../ui/hyperShotHud.js';
import { t } from '../i18n.js';

export const HYPER_TUNING = Object.freeze({
  // --- trigger
  ZONE_MAX_DIST: 14, // from the goal centre (outside the box)
  ZONE_MAX_ANGLE_DEG: 58, // from the goal's centre line (outside the box)
  ZONE_MIN_DX: 1.6, // not on the goal line itself
  MEET_Y_MIN: 0.88, // ball centre at the meeting point: grounded volley height (~1.0 m) up to...
  MEET_Y_MAX: 3.15, // ...a leaping header
  REACH: 1.4, // + RUN_SPEED * t: can he get there in time
  RUN_SPEED: 7.0,
  PREDICT_SEC: 1.8,
  TRIGGER_LEAD: 0.8, // s game time before the meeting point: slow motion starts
  MIN_LEAD: 0.45, // less than this left when first seen -> no QTE (too late)
  COOLDOWN: 8, // s game time between two QTEs
  CHANCE: 1, // probability a valid cross gets the QTE

  // --- QTE (real seconds)
  QTE_TIME_SCALE: 0.17,
  QTE_RAMP: 0.2,
  QTE_SEC: 0.9, // ring closes on the sweet spot
  QTE_ARM: 0.12, // presses before this are ignored (a held / mashed button)
  LATE_SEC: 0.2, // window after the sweet spot
  PERFECT: 0.045, // |error| <= -> perfect
  GOOD: 0.11, // |error| <= -> good (else early / late)
  RING_START: 2.9, // closing ring scale at the start (1 = sweet spot)
  RESUME_RAMP: 0.3, // no press: back to full speed

  // --- odds
  P_GOAL: { perfect: 0.85, good: 0.2, early: 0.2, late: 0.2 }, // only a perfect press is a real chance
  MISS_SPLIT: { save: 0.55, woodwork: 0.25, wide: 0.2 },

  // --- cinematic (real seconds)
  CINE_SEC: 2.7, // run-in, take-off, 360° orbit, contact at the end
  CINE_BLEND: 0.45, // from the match camera into the orbit
  ORBIT_R0: 6.4,
  ORBIT_R1: 5.9,
  STRIKE_FREEZE: 0.3,
  LAUNCH_SEC: 0.4,
  LAUNCH_TIME_SCALE: 0.12,
  FLIGHT_TIME_SCALE: 0.3,
  SAVE_FREEZE: 0.14,
  HOLD_GOAL: 1.45,
  HOLD_MISS: 1.2,
  POST_SEC: 0.45, // s game: strike -> body lands in its end pose
  GETUP_DELAY: 0.35,
  GETUP_SEC: 0.6,

  SHOT_SPEED: {
    bicycle: 29,
    scissors: 30,
    volley: 31,
    volley_ground: 33,
    scorpion: 28,
    kungfu: 31,
    backheel_air: 27,
    header_jump: 24,
    header_dive: 25,
  },
});

const T = HYPER_TUNING;
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.GOAL_HALF_WIDTH;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 2);
const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const wrap = (a) => {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
};
const rand = (a, b) => a + Math.random() * (b - a);

export const SHOT_NAMES = Object.freeze({
  bicycle: t('Przewrotka!'),
  scissors: t('Nożyce!'),
  volley: t('Wolej z powietrza!'),
  volley_ground: t('Wolej!'),
  scorpion: t('Skorpion!'),
  kungfu: t('Latający wolej!'),
  backheel_air: t('Piętka z powietrza!'),
  header_jump: t('Strzał głową!'),
  header_dive: t('Szczupak!'),
});

const PREF_Y = Object.freeze({
  bicycle: 2.15,
  scissors: 1.95,
  volley: 2.0,
  volley_ground: 1.05,
  scorpion: 1.55,
  kungfu: 2.05,
  backheel_air: 1.75,
  header_jump: 2.75,
  header_dive: 1.55,
});

const KIND_POOLS = Object.freeze({
  back: ['bicycle', 'scorpion', 'backheel_air', 'scissors', 'volley_ground'],
  side: ['volley_ground', 'volley_ground', 'scissors', 'kungfu', 'volley', 'backheel_air', 'header_jump', 'header_dive'],
  front: ['volley_ground', 'volley_ground', 'kungfu', 'volley', 'scorpion', 'header_jump', 'header_dive'],
});

const OUTCOME_TEXT = {
  goal: t('Gol!'),
  save: t('Fenomenalna parada!'),
  post: t('Słupek!'),
  bar: t('Poprzeczka!'),
  wide: t('Minimalnie obok!'),
  over: t('Tuż nad poprzeczką!'),
};

// ---------------------------------------------------------------------------
// Keyframed poses. Channels: legL / legR (negative = leg swings forward / up), armL / armR (negative
// = forward / up), sprL / sprR (arm out to the side, L positive / R negative), pitch (+ leans forward),
// roll (+ head toward the player's right), spin (+ turns the chest to his left). The kicking leg is
// legR in the tables (swapped for left-footers / the top leg of a scissor kick). u: 0..1 run-in ->
// contact, w: 0..1 strike -> landed end pose. Take-off at `takeoff`.
// ---------------------------------------------------------------------------
const P = (u, o) => ({ u, legL: 0, legR: 0, armL: 0, armR: 0, sprL: 0.12, sprR: -0.12, pitch: 0, roll: 0, spin: 0, ...o });
const POSES = {
  bicycle: {
    takeoff: 0.5,
    lie: true,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.12 }),
      P(0.36, { legL: 0.5, legR: -0.25, armL: -0.2, armR: -0.2, sprL: 0.5, sprR: -0.5, pitch: 0.05 }),
      P(0.56, { legL: -1.55, legR: 0.35, armL: -0.5, armR: -0.5, sprL: 1.0, sprR: -1.0, pitch: -0.55 }),
      P(0.8, { legL: -0.9, legR: -1.7, armL: 0.2, armR: 0.2, sprL: 1.35, sprR: -1.35, pitch: -1.35, roll: 0.12 }),
      P(1, { legL: -0.2, legR: -2.35, armL: 0.6, armR: 0.6, sprL: 1.45, sprR: -1.45, pitch: -1.9, roll: 0.15 }),
    ],
    post: [
      P(0, { legL: -0.2, legR: -2.35, armL: 0.6, armR: 0.6, sprL: 1.45, sprR: -1.45, pitch: -1.9, roll: 0.15 }),
      P(0.3, { legL: -0.15, legR: -2.7, armL: 0.8, armR: 0.8, sprL: 1.4, sprR: -1.4, pitch: -1.85, roll: 0.12 }),
      P(0.75, { legL: -0.7, legR: -1.3, armL: 0.9, armR: 0.9, sprL: 1.3, sprR: -1.3, pitch: -1.62, roll: 0.08 }),
      P(1, { legL: -0.45, legR: -0.75, armL: 0.4, armR: 0.4, sprL: 1.2, sprR: -1.2, pitch: -1.57, roll: 0 }),
    ],
  },
  scissors: {
    takeoff: 0.52,
    lie: true,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.12 }),
      P(0.36, { legL: 0.45, legR: -0.2, sprL: 0.5, sprR: -0.5, pitch: 0.05 }),
      P(0.56, { legL: -1.3, legR: 0.35, armL: -0.4, armR: 0.2, sprL: 0.9, sprR: -0.9, pitch: -0.35, roll: 0.3, spin: 0.1 }),
      P(0.82, { legL: -0.35, legR: -1.5, armL: -0.6, armR: 0.3, sprL: 1.3, sprR: -1.0, pitch: -0.5, roll: 0.85, spin: 0.4 }),
      P(1, { legL: 0.5, legR: -2.0, armL: -0.7, armR: 0.4, sprL: 1.45, sprR: -1.4, pitch: -0.55, roll: 1.2, spin: 0.9 }),
    ],
    post: [
      P(0, { legL: 0.5, legR: -2.0, armL: -0.7, armR: 0.4, sprL: 1.45, sprR: -1.4, pitch: -0.55, roll: 1.2, spin: 0.9 }),
      P(0.3, { legL: 0.65, legR: -2.25, armL: -0.5, armR: 0.5, sprL: 1.4, sprR: -1.3, pitch: -0.45, roll: 1.3, spin: 1.0 }),
      P(1, { legL: 0.25, legR: -0.5, armL: -0.3, armR: 0.3, sprL: 1.1, sprR: -0.7, pitch: -0.2, roll: 1.5, spin: 0.9 }),
    ],
  },
  volley: {
    takeoff: 0.55,
    lie: true,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.12 }),
      P(0.38, { legL: 0.45, legR: -0.25, sprL: 0.5, sprR: -0.5 }),
      P(0.58, { legL: -1.0, legR: 0.4, sprL: 0.9, sprR: -0.9, pitch: -0.25, roll: -0.2 }),
      P(0.84, { legL: 0.2, legR: 0.9, armL: -0.4, armR: 0.3, sprL: 1.2, sprR: -1.0, pitch: -0.45, roll: -0.5, spin: -0.25 }),
      P(1, { legL: 0.4, legR: -1.75, armL: -0.8, armR: 0.6, sprL: 1.3, sprR: -1.2, pitch: -0.75, roll: -0.7, spin: 0.2 }),
    ],
    post: [
      P(0, { legL: 0.4, legR: -1.75, armL: -0.8, armR: 0.6, sprL: 1.3, sprR: -1.2, pitch: -0.75, roll: -0.7, spin: 0.2 }),
      P(0.3, { legL: 0.5, legR: -2.1, armL: -0.6, armR: 0.7, sprL: 1.3, sprR: -1.2, pitch: -0.9, roll: -0.75, spin: 0.3 }),
      P(1, { legL: -0.3, legR: -0.8, armL: 0.3, armR: 0.3, sprL: 1.2, sprR: -1.2, pitch: -1.45, roll: -0.35, spin: 0.2 }),
    ],
  },
  // Grounded standing volley: plants standing foot firmly on the turf (NO jump!), cocks kicking leg back and lashes cleanly through the descending ball
  volley_ground: {
    takeoff: 0.56,
    grounded: true,
    lie: false,
    pre: [
      P(0, { legL: 0.25, legR: -0.25, armL: 0.25, armR: -0.25, pitch: 0.08 }),
      P(0.45, { legL: 0.14, legR: 0.42, armL: -0.2, armR: 0.28, sprL: 0.6, sprR: -0.5, pitch: -0.06, roll: -0.1 }),
      P(0.76, { legL: 0.1, legR: 1.28, armL: -0.65, armR: 0.5, sprL: 1.15, sprR: -0.95, pitch: -0.24, roll: -0.32, spin: -0.36 }),
      P(0.92, { legL: 0.08, legR: -0.75, armL: -0.35, armR: 0.6, sprL: 1.25, sprR: -1.1, pitch: -0.26, roll: -0.3, spin: 0.16 }),
      P(1, { legL: 0.08, legR: -1.9, armL: 0.3, armR: 0.72, sprL: 1.32, sprR: -1.2, pitch: -0.26, roll: -0.28, spin: 0.48 }),
    ],
    post: [
      P(0, { legL: 0.08, legR: -1.9, armL: 0.3, armR: 0.72, sprL: 1.32, sprR: -1.2, pitch: -0.26, roll: -0.28, spin: 0.48 }),
      P(0.32, { legL: 0.14, legR: -2.2, armL: 0.5, armR: 0.78, sprL: 1.2, sprR: -1.1, pitch: -0.3, roll: -0.2, spin: 0.66 }),
      P(0.72, { legL: 0.1, legR: -0.55, armL: 0.2, armR: 0.25, sprL: 0.55, sprR: -0.55, pitch: 0.06, roll: -0.04, spin: 0.25 }),
      P(1, { legL: 0.08, legR: -0.12, armL: 0.08, armR: -0.08, sprL: 0.22, sprR: -0.22, pitch: 0.04, roll: 0, spin: 0 }),
    ],
  },
  // Scorpion kick: forward dive with arched back and twin heels snapping up overhead
  scorpion: {
    takeoff: 0.54,
    lie: true,
    pre: [
      P(0, { legL: 0.28, legR: -0.28, armL: 0.25, armR: -0.25, pitch: 0.12 }),
      P(0.42, { legL: 0.4, legR: -0.3, armL: 0.5, armR: 0.5, pitch: 0.35 }),
      P(0.66, { legL: 0.55, legR: 0.75, armL: -0.75, armR: -0.75, sprL: 0.8, sprR: -0.8, pitch: 0.95 }),
      P(0.86, { legL: 1.15, legR: 1.45, armL: -1.25, armR: -1.25, sprL: 1.05, sprR: -1.05, pitch: 1.28 }),
      P(1, { legL: 1.42, legR: 2.02, armL: -1.45, armR: -1.45, sprL: 1.15, sprR: -1.15, pitch: 1.38 }),
    ],
    post: [
      P(0, { legL: 1.42, legR: 2.02, armL: -1.45, armR: -1.45, sprL: 1.15, sprR: -1.15, pitch: 1.38 }),
      P(0.32, { legL: 1.55, legR: 2.25, armL: -1.7, armR: -1.7, sprL: 1.0, sprR: -1.0, pitch: 1.48 }),
      P(1, { legL: 0.35, legR: 0.45, armL: -2.4, armR: -2.4, sprL: 0.45, sprR: -0.45, pitch: 1.56 }),
    ],
  },
  // Zlatan-style flying karate side-volley: leaps high, snaps extended boot through ball and lands on his feet
  kungfu: {
    takeoff: 0.5,
    lie: false,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.1 }),
      P(0.38, { legL: 0.45, legR: -0.25, armL: -0.3, armR: 0.3, sprL: 0.55, sprR: -0.55 }),
      P(0.6, { legL: 0.35, legR: -0.85, armL: -0.8, armR: 0.2, sprL: 1.0, sprR: -0.9, pitch: -0.14, roll: 0.32, spin: 0.25 }),
      P(0.84, { legL: 0.55, legR: -1.65, armL: -0.95, armR: 0.45, sprL: 1.35, sprR: -1.15, pitch: -0.24, roll: 0.56, spin: 0.55 }),
      P(1, { legL: 0.48, legR: -2.18, armL: -0.85, armR: 0.65, sprL: 1.45, sprR: -1.3, pitch: -0.22, roll: 0.64, spin: 0.78 }),
    ],
    post: [
      P(0, { legL: 0.48, legR: -2.18, armL: -0.85, armR: 0.65, sprL: 1.45, sprR: -1.3, pitch: -0.22, roll: 0.64, spin: 0.78 }),
      P(0.32, { legL: 0.35, legR: -2.35, armL: -0.6, armR: 0.55, sprL: 1.3, sprR: -1.2, pitch: -0.18, roll: 0.55, spin: 0.85 }),
      P(1, { legL: 0.12, legR: -0.18, armL: 0.1, armR: -0.1, sprL: 0.35, sprR: -0.35, pitch: 0.08, roll: 0.06, spin: 0.25 }),
    ],
  },
  // Mid-air 180-degree spinning backheel flick: leaps, twists around and snaps heel back into the corner
  backheel_air: {
    takeoff: 0.5,
    lie: false,
    pre: [
      P(0, { legL: 0.28, legR: -0.28, armL: 0.28, armR: -0.28, pitch: 0.1 }),
      P(0.4, { legL: 0.45, legR: -0.2, armL: -0.35, armR: -0.35, sprL: 0.55, sprR: -0.55, pitch: 0.08 }),
      P(0.65, { legL: -0.55, legR: 0.45, armL: -0.6, armR: 0.4, sprL: 1.1, sprR: -1.1, pitch: 0.16, spin: 1.15 }),
      P(0.86, { legL: -0.35, legR: 1.08, armL: 0.3, armR: -0.5, sprL: 1.3, sprR: -1.3, pitch: 0.22, spin: 2.1 }),
      P(1, { legL: -0.2, legR: 1.54, armL: 0.55, armR: -0.6, sprL: 1.35, sprR: -1.35, pitch: 0.26, spin: 2.65 }),
    ],
    post: [
      P(0, { legL: -0.2, legR: 1.54, armL: 0.55, armR: -0.6, sprL: 1.35, sprR: -1.35, pitch: 0.26, spin: 2.65 }),
      P(0.35, { legL: -0.15, legR: 1.75, armL: 0.4, armR: -0.4, sprL: 1.15, sprR: -1.15, pitch: 0.22, spin: 2.95 }),
      P(1, { legL: 0.1, legR: -0.12, armL: 0.08, armR: -0.08, sprL: 0.3, sprR: -0.3, pitch: 0.05, spin: 3.14 }),
    ],
  },
  header_jump: {
    takeoff: 0.58,
    lie: false,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.12 }),
      P(0.42, { legL: -0.25, legR: 0.3, armL: 0.75, armR: 0.75, sprL: 0.2, sprR: -0.2, pitch: 0.28 }),
      P(0.62, { legL: -0.65, legR: 0.3, armL: -1.5, armR: -1.5, sprL: 0.5, sprR: -0.5, pitch: -0.1 }),
      P(0.86, { legL: 0.4, legR: 0.7, armL: -0.4, armR: -0.4, sprL: 1.25, sprR: -1.25, pitch: -0.5 }),
      P(1, { legL: 0.55, legR: 0.85, armL: 0.35, armR: 0.35, sprL: 1.05, sprR: -1.05, pitch: 0.38, spin: 1 }),
    ],
    post: [
      P(0, { legL: 0.55, legR: 0.85, armL: 0.35, armR: 0.35, sprL: 1.05, sprR: -1.05, pitch: 0.38, spin: 1 }),
      P(0.35, { legL: 0.35, legR: 0.5, armL: 0.5, armR: 0.5, sprL: 0.8, sprR: -0.8, pitch: 0.45, spin: 0.6 }),
      P(1, { legL: 0.1, legR: -0.1, armL: 0.1, armR: 0.1, sprL: 0.35, sprR: -0.35, pitch: 0.1 }),
    ],
  },
  header_dive: {
    takeoff: 0.6,
    lie: true,
    pre: [
      P(0, { legL: 0.3, legR: -0.3, armL: 0.3, armR: -0.3, pitch: 0.15 }),
      P(0.42, { legL: 0.4, legR: -0.4, armL: 0.6, armR: 0.6, pitch: 0.35 }),
      P(0.62, { legL: 0.55, legR: 0.3, armL: -0.6, armR: -0.6, sprL: 0.7, sprR: -0.7, pitch: 0.85 }),
      P(0.86, { legL: 0.6, legR: 0.7, armL: -1.0, armR: -1.0, sprL: 1.1, sprR: -1.1, pitch: 1.35 }),
      P(1, { legL: 0.7, legR: 0.8, armL: -1.3, armR: -1.3, sprL: 0.9, sprR: -0.9, pitch: 1.5, spin: 1 }),
    ],
    post: [
      P(0, { legL: 0.7, legR: 0.8, armL: -1.3, armR: -1.3, sprL: 0.9, sprR: -0.9, pitch: 1.5, spin: 1 }),
      P(0.5, { legL: 0.5, legR: 0.6, armL: -2.3, armR: -2.3, sprL: 0.5, sprR: -0.5, pitch: 1.55, spin: 0.5 }),
      P(1, { legL: 0.3, legR: 0.4, armL: -2.6, armR: -2.6, sprL: 0.3, sprR: -0.3, pitch: 1.57 }),
    ],
  },
};
const CHANNELS = ['legL', 'legR', 'armL', 'armR', 'sprL', 'sprR', 'pitch', 'roll', 'spin'];
const NEUTRAL = P(0, {});

function sampleKeys(keys, u, out) {
  let a = keys[0];
  let b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (u >= keys[i].u && u <= keys[i + 1].u) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  }
  const k = b.u > a.u ? smooth(a.u, b.u, u) : 1;
  for (const c of CHANNELS) out[c] = lerp(a[c], b[c], k);
  return out;
}

const PRE_RESULT = new Set(['cine', 'strike', 'launch', 'flight']);

// share of hyper shot goals that rip a hole in the net (stadium AnimatedGoal._startTear)
const NET_TEAR_CHANCE = 0.45;

export class HyperShot {
  constructor({ engine, world, audio = null, isBusy = null, hasCharge = null, spendCharge = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.isBusy = isBusy;
    this.hasCharge = hasCharge; // the super shot's stars are full (superShot.js): the only way in
    this.spendCharge = spendCharge;
    this.sfx = new SuperShotAudio(audio);
    this.matchAudio = audio;
    this.fx = new HyperShotFx(world);
    this.hud = new HyperShotHud();

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    if (params?.get('debug') === '1') window.__hyperShot = this;

    this.phase = 'idle';
    this.timeScale = 1;
    this.t = 0;
    this.cooldown = 0;
    this.deferred = null;
    this._realDt = 1 / 60;
    this._flightRand = Math.random();
    this._lastKind = null;
    this._forceKind = null;
    this._forceOutcome = null;
    this._autoPress = null;
    this._fxLinger = 0;
    this._fxLent = false; // goal replay (replay.js) drives this.fx while it plays
    this.seq = 0; // +1 per QTE: ties the goal replay's recorded frames to one sequence
    this.lastResult = null;
    this.history = [];

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._ball = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._focus = new THREE.Vector3();
    this._center = new THREE.Vector3();
    this._pose = { ...NEUTRAL };
    this._pose2 = { ...NEUTRAL };
    this._poseOut = { x: 0, z: 0, lift: 0, yaw: 0, touchdown: false };
    this._euler = new THREE.Euler();
    this._probe = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, curve: 0 };
    this._calib = new WeakMap();
    this._box = new THREE.Box3();
  }

  // ===========================================================================
  // Public
  // ===========================================================================
  get active() {
    return this.phase !== 'idle';
  }

  /** +1 / −1: the end red attacks (fixed for the length of one sequence). */
  get D() {
    return this.phase === 'idle' || this._dir == null ? attackDir('red') : this._dir;
  }

  get GX() {
    return this.D * HL;
  }

  resetMatch() {
    this.cancel();
    this.cooldown = 0;
    this.history = [];
  }

  handleEvent(evt) {
    if (!evt) return;
    if (evt.type === 'kick' || evt.type === 'pass') this._flightRand = Math.random();
    if (evt.type === 'post' && (this.phase === 'flight' || this.phase === 'launch')) this._woodwork = true;
  }

  /** main.js handleGoal: hold the celebration until our camera hands back. */
  deferCelebration(fn) {
    if (!PRE_RESULT.has(this.phase) && this.phase !== 'result') return false;
    this.deferred = fn;
    return true;
  }

  status() {
    const e = this.engine;
    return {
      phase: this.phase,
      t: +this.t.toFixed(3),
      timeScale: +this.timeScale.toFixed(3),
      kind: this.kind || null,
      grade: this.grade || null,
      outcome: this.outcome || null,
      result: this.lastResult,
      receiverId: this.receiver?.id || null,
      meet: this.meet ? { x: +this.meet.x.toFixed(2), y: +this.meet.y.toFixed(2), z: +this.meet.z.toFixed(2), t: +this.meet.t.toFixed(2) } : null,
      cooldown: +this.cooldown.toFixed(2),
      lock: Boolean(e.userControlLock),
      hidden: this._hidden ? this._hidden.length : 0,
      ballFlag: Boolean(e.ball?.hyperShot),
      D: this.D,
    };
  }

  forceKind(k) {
    this._forceKind = k && POSES[k] ? k : null;
    return this._forceKind;
  }

  forceOutcome(o) {
    this._forceOutcome = o || null;
    return this._forceOutcome;
  }

  /** Debug: press automatically `offset` s (real) after the sweet spot (negative = early); null = off. */
  autoPress(offset) {
    this._autoPress = Number.isFinite(offset) ? offset : null;
    return this._autoPress;
  }

  /** Debug: press the button now (same as D / pad X / touch). */
  press() {
    if (this.phase === 'qte') this._press();
  }

  /**
   * Debug: stage a high ball into the box for the human side.
   * kind: 'bicycle' | 'scissors' | 'volley' | 'header_jump' | 'header_dive' (forced for this cross).
   */
  stage(kind = 'bicycle', { force = true, side = 1 } = {}) {
    const e = this.engine;
    if (!e || !e.players?.length) return null;
    this.cancel();
    this.cooldown = 0;
    if (e.paused) e.togglePause(false);
    e.phase = 'playing';
    e.setPiece = null;
    e.hitStopTimer = 0;
    const D = attackDir('red');
    const GX = D * HL;
    const s = side >= 0 ? 1 : -1;
    // meeting point + passer spot (1st-half layout, mirrored by D on x and by side on z)
    const L = {
      bicycle: { m: [7.5, 0.8 * s, 2.15], from: [24, -2 * s] },
      scissors: { m: [7.5, -1.2 * s, 1.95], from: [6, 15 * s] },
      volley: { m: [9.5, 0.5 * s, 2.0], from: [1.8, 11 * s] },
      volley_ground: { m: [9.0, 0.4 * s, 1.05], from: [3.5, 12.5 * s] },
      scorpion: { m: [8.0, 0.5 * s, 1.55], from: [16, 8 * s] },
      kungfu: { m: [8.0, -0.9 * s, 2.05], from: [5, 14 * s] },
      backheel_air: { m: [7.5, 0.6 * s, 1.75], from: [11, 12 * s] },
      header_jump: { m: [6.5, -0.8 * s, 2.75], from: [10, 16 * s] },
      header_dive: { m: [8.5, 0.6 * s, 1.55], from: [1.6, 10 * s] },
    }[kind] || { m: [7.5, 0.8 * s, 2.15], from: [24, -2 * s] };
    const M = { x: GX - D * L.m[0], y: L.m[2], z: L.m[1] };
    const F = { x: GX - D * L.from[0], z: L.from[1] };
    const reds = e.players.filter((p) => p.team === 'red' && !p.isGK);
    const recv = reds.find((p) => p.slot === 'FWD') || reds[0];
    const passer = reds.find((p) => p.slot === 'MID_R') || reds.find((p) => p !== recv);
    // receiver a step short of the spot, already facing the ball
    const fx = F.x - M.x;
    const fz = F.z - M.z;
    const fl = Math.hypot(fx, fz) || 1;
    recv.pos.x = M.x + (fx / fl) * 1.2;
    recv.pos.z = M.z + (fz / fl) * 1.2;
    recv.yaw = yawFromDir(fx, fz, recv.yaw);
    passer.pos.x = F.x;
    passer.pos.z = F.z;
    for (const p of [recv, passer]) {
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.stunTimer = 0;
      p.tackleTimer = 0;
      p.kickTimer = 0;
    }
    // everyone else out of the way-ish (a couple of defenders around, the keeper on his line)
    let i = 0;
    for (const o of e.players) {
      if (o === recv || o === passer) continue;
      o.vel.x = 0;
      o.vel.z = 0;
      if (o.team === 'blue' && o.isGK) {
        o.pos.x = GX - D * 1.2;
        o.pos.z = 0.3;
        o.diveTimer = 0;
        o.gkDownTimer = 0;
        o.gkPose = null;
      } else if (o.team === 'blue') {
        o.pos.x = GX - D * (11 + (i % 3) * 3.5);
        o.pos.z = (i % 2 ? 1 : -1) * (6 + i * 1.5);
        i++;
      } else if (!o.isGK) {
        o.pos.x = GX - D * (17 + i * 1.5);
        o.pos.z = (i % 2 ? -1 : 1) * 9;
        i++;
      }
    }
    for (const p of e.players) p.hasBall = false;
    // the cross: through M (descending) after FLIGHT s
    const b = e.ball;
    const FLIGHT = 1.05;
    const from = { x: F.x, y: BALL_RADIUS, z: F.z };
    const v = this._solveThrough(from, M, FLIGHT);
    b.pos.x = from.x;
    b.pos.y = from.y;
    b.pos.z = from.z;
    b.ownerId = null;
    launchBall(b, passer, v.x, v.y, v.z, { isShot: false, passTargetId: recv.id, pickupCooldown: 0.26, startOffset: 0 });
    passer.kickTimer = 0.28;
    passer.animState = 'kick';
    passer.yaw = yawFromDir(v.x, v.z, passer.yaw);
    e._setControlled?.(recv.id);
    e._emitEvent?.({ type: 'kick', kind: 'lob', team: 'red', power: 0.62, playerId: passer.id, pos: { ...passer.pos } });
    this._stageKind = force ? kind : null;
    this._stageForce = Boolean(force); // the staged cross skips the gap between sequences
    return { M, F, v };
  }

  /** Ball velocity that passes through `to` after `T` s (same integrator as physics, no bounce). */
  _solveThrough(from, to, Tsec) {
    let vx = (to.x - from.x) / Tsec;
    let vz = (to.z - from.z) / Tsec;
    let vy = (to.y - from.y) / Tsec - 0.5 * GRAVITY * Tsec;
    const step = 1 / 120;
    const n = Math.round(Tsec / step);
    for (let it = 0; it < 10; it++) {
      let x = from.x;
      let y = from.y;
      let z = from.z;
      let ux = vx;
      let uy = vy;
      let uz = vz;
      const air = Math.exp(-AIR_DRAG * step);
      for (let i = 0; i < n; i++) {
        uy += GRAVITY * step;
        ux *= air;
        uz *= air;
        if (y > BALL_RADIUS + 0.02) uy *= Math.exp(-AIR_DRAG * 0.5 * step);
        x += ux * step;
        y += uy * step;
        z += uz * step;
      }
      vx += (to.x - x) / Tsec;
      vy += (to.y - y) / Tsec;
      vz += (to.z - z) / Tsec;
    }
    return { x: vx, y: vy, z: vz };
  }

  // ===========================================================================
  // Trigger
  // ===========================================================================
  _inZone(x, z) {
    const dx = (this.GX - x) * this.D;
    if (dx < T.ZONE_MIN_DX) return false;
    const az = Math.abs(z);
    if (dx <= PITCH.PENALTY_DEPTH && az <= PITCH.PENALTY_HALF_WIDTH) return true;
    if (Math.hypot(dx, az) > T.ZONE_MAX_DIST) return false;
    return (Math.atan2(az, dx) * 180) / Math.PI <= T.ZONE_MAX_ANGLE_DEG;
  }

  /** Orientation class of a receiver meeting a ball travelling along (bvx, bvz) at (x, z). */
  _orient(x, z, bvx, bvz) {
    const gx = this.GX - x;
    const gz = -z;
    const gl = Math.hypot(gx, gz) || 1;
    const fl = Math.hypot(bvx, bvz) || 1;
    // facing the ball = facing -velocity
    const cos = (-bvx * gx - bvz * gz) / (fl * gl);
    const alpha = (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
    return alpha > 112 ? 'back' : alpha >= 55 ? 'side' : 'front';
  }

  _plannedKindForOrient(orient) {
    // BLIND FUTBOL: nobody plays the ball with the head, the super strikes included
    const allowed = (kind) => !(this.engine?.blind && kind.startsWith('header'));
    const k = this._forceKind || this._stageKind;
    if (k && POSES[k] && allowed(k)) return k;
    const rawPool = (KIND_POOLS[orient] || KIND_POOLS.front).filter(allowed);
    // Avoid repeating the exact same animation twice in a row so every cross feels fresh!
    const pool = this._lastKind ? rawPool.filter((x) => x !== this._lastKind) : rawPool;
    const list = pool.length ? pool : rawPool;
    const idx = Math.min(list.length - 1, Math.floor(this._flightRand * list.length));
    return list[idx];
  }

  _prefY(orient) {
    const k = this._plannedKindForOrient(orient);
    return PREF_Y[k] ?? 1.95;
  }

  /** Where / when the receiver can meet the ball in the air (null = no hyper chance). */
  _predictMeet(r) {
    const b = this.engine.ball;
    let x = b.pos.x;
    let y = b.pos.y;
    let z = b.pos.z;
    let vx = b.vel.x;
    let vy = b.vel.y;
    let vz = b.vel.z;
    const step = 1 / 60;
    const air = Math.exp(-AIR_DRAG * step);
    const orient = this._orient(r.pos.x, r.pos.z, vx, vz);
    const pref = Math.min(T.MEET_Y_MAX, this._prefY(orient));
    for (let t = step; t <= T.PREDICT_SEC; t += step) {
      vy += GRAVITY * step;
      vx *= air;
      vz *= air;
      if (y > BALL_RADIUS + 0.02) vy *= Math.exp(-AIR_DRAG * 0.5 * step);
      x += vx * step;
      y += vy * step;
      z += vz * step;
      if (y <= BALL_RADIUS) return null; // lands before he gets to it
      if (vy >= 0 || y > pref) continue;
      if (y < T.MEET_Y_MIN) return null;
      const d = Math.hypot(x - r.pos.x, z - r.pos.z);
      if (d > T.REACH + T.RUN_SPEED * t) continue;
      if (!this._inZone(x, z)) return null;
      return { x, y, z, t, vx, vy, vz, orient: this._orient(x, z, vx, vz) };
    }
    return null;
  }

  _scan() {
    const e = this.engine;
    const b = e.ball;
    if (this.cooldown > 0 || e.phase !== 'playing' || e.paused || e.setPiece || e.userControlLock) return;
    if (this.isBusy?.()) return;
    if (!this._stageForce && !sequenceGapOpen(e)) return; // spaced from the last sequence (sequenceGap.js)
    if (e.spQte?.kind === 'header' && !e.spQte.done) return; // a set-piece header duel owns this ball
    if (this.hasCharge && !this.hasCharge()) return; // no SUPER stars, no hiper strzał
    if (!b || b.ownerId || b.superShot || b.shotInFlight || b.lastTouchTeam !== 'red') return;
    if (b.pos.y < 0.7 && b.vel.y <= 0.5) return;
    let r = b.passTargetId ? e.players.find((p) => p.id === b.passTargetId) : null;
    if (!r && b.passTargetId == null) r = e.players.find((p) => p.id === e.controlledId) || null;
    if (!r || r.team !== 'red' || r.isGK || r.stunTimer > 0 || r.tackleTimer > 0) return;
    if (r.id !== e.controlledId && b.passTargetId !== r.id) return;
    const meet = this._predictMeet(r);
    if (!meet || meet.t > T.TRIGGER_LEAD) return;
    const key = `${b.lastTouchPlayerId}:${this._flightRand}`;
    if (this._seenKey === key) return; // this ball flight was already judged
    this._seenKey = key;
    if (meet.t < T.MIN_LEAD) return;
    if (T.CHANCE < 1 && Math.random() > T.CHANCE) return;
    const gk = e.players.find((p) => p.isGK && p.team === 'blue');
    if (!gk) return;
    this._engage(r, gk, meet);
  }

  // ===========================================================================
  // QTE
  // ===========================================================================
  _engage(r, gk, meet) {
    const e = this.engine;
    const w = this.world;
    this._dir = attackDir('red');
    this.seq++;
    this.phase = 'qte';
    this.t = 0;
    this.receiver = r;
    this.gk = gk;
    this.meet = meet;
    this.grade = null;
    this.kind = null;
    this.outcome = null;
    this.lastResult = null;
    this.deferred = null;
    this.goalSeen = false;
    this._woodwork = false;
    this._autoFired = false;
    this.cooldown = T.COOLDOWN;
    this._stageForce = false;
    this.postSim = 0;
    e.userControlLock = true;
    e._resetShotCharge?.();
    e.input.consumeActions();
    e.ball.hyperShot = true; // nobody plucks it out of the air while the world is in slow motion
    if (e.controlledId !== r.id) e._setControlled?.(r.id);

    this.fx.showMarker(true, meet.x, meet.z);
    const info = e.getGamepadInfo?.();
    this.hud.showQte(e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.hud.vignette(true);
    const pf = w.postfx;
    pf?.setGrade({ saturation: 0.45, tint: [0.92, 0.98, 1.16] }, { rate: 6 });
    pf?.setCinematic(0.75);
    this.sfx.enter();
    this.sfx.setMuffle(0.85, 0.1);
    this.sfx.setHeartbeat(true);
    e.rumble?.({ duration: 140, strong: 0.2, weak: 0.45 });
  }

  _qteStep(d, simDt) {
    const e = this.engine;
    const acts = e.input.consumeActions();
    let pressed = Boolean(acts.shootPressed) && this.t >= T.QTE_ARM;
    if (this._autoPress != null && !this._autoFired && this.t >= T.QTE_SEC + this._autoPress) {
      this._autoFired = true;
      pressed = true;
    }
    if (pressed) {
      this._press();
      return;
    }
    if (this.t > T.QTE_SEC + T.LATE_SEC) {
      this._noPress();
      return;
    }
    // the receiver keeps running onto the ball (slow motion)
    const r = this.receiver;
    const m = this.meet;
    const R = Math.max(0.05, this._ballTimeToMeet());
    const dx = m.x - r.pos.x;
    const dz = m.z - r.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05 && simDt > 0) {
      const sp = Math.min(9.5, dist / R);
      const st = Math.min(dist, sp * simDt);
      r.pos.x += (dx / dist) * st;
      r.pos.z += (dz / dist) * st;
      r.vel.x = (dx / dist) * sp;
      r.vel.z = (dz / dist) * sp;
      r.speed = sp;
      r.animState = sp > 0.6 ? 'run' : 'idle';
    } else {
      r.vel.x = 0;
      r.vel.z = 0;
      r.speed = 0;
      r.animState = 'idle';
    }
    const b = e.ball.pos;
    r.yaw = yawFromDir(b.x - r.pos.x, b.z - r.pos.z, r.yaw);
  }

  _press() {
    const err = this.t - T.QTE_SEC;
    const a = Math.abs(err);
    const grade = a <= T.PERFECT ? 'perfect' : a <= T.GOOD ? 'good' : err < 0 ? 'early' : 'late';
    this.grade = grade;
    this.hud.grade(grade);
    this.spendCharge?.(); // the strike uses up the SUPER stars, whatever the timing
    let outcome;
    if (this._forceOutcome) {
      outcome = this._forceOutcome;
    } else if (Math.random() < T.P_GOAL[grade]) {
      outcome = 'goal';
    } else {
      const r = Math.random();
      const S = T.MISS_SPLIT;
      outcome = r < S.save ? 'save' : r < S.save + S.woodwork ? (Math.random() < 0.55 ? 'post' : 'bar') : Math.random() < 0.6 ? 'wide' : 'over';
    }
    this.outcome = outcome;
    this.engine.rumble?.({ duration: grade === 'perfect' ? 260 : 160, strong: grade === 'perfect' ? 0.7 : 0.4, weak: 0.6 });
    this.sfx.setHeartbeat(false);
    this.sfx.whoosh(0.35, { from: 900, to: 5200, vol: grade === 'perfect' ? 0.3 : 0.18 });
    this._startCine();
  }

  _noPress() {
    const e = this.engine;
    this.grade = 'miss';
    this.hud.hideQte();
    this.hud.vignette(false);
    this.fx.showMarker(false);
    e.ball.hyperShot = false;
    e.userControlLock = false;
    const r = this.receiver;
    if (r) {
      r.vel.x = 0;
      r.vel.z = 0;
    }
    const pf = this.world.postfx;
    pf?.setGrade(null, { rate: 4 });
    pf?.setCinematic(null);
    this.sfx.setHeartbeat(false);
    this.sfx.release();
    this.lastResult = 'no_press';
    this._log('no_press');
    this.phase = 'resume';
    this.t = 0;
  }

  /** s of game time until the ball reaches the meeting point (along its horizontal travel). */
  _ballTimeToMeet() {
    const b = this.engine.ball;
    const m = this.meet;
    if (!m) return 0;
    const vh2 = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
    if (vh2 < 0.25) return Math.max(0, (b.pos.y - m.y) / Math.max(1, -b.vel.y));
    return Math.max(0, ((m.x - b.pos.x) * b.vel.x + (m.z - b.pos.z) * b.vel.z) / vh2);
  }

  // ===========================================================================
  // Cinematic
  // ===========================================================================
  _pickKind() {
    const k = this._forceKind || this._stageKind;
    if (k && POSES[k] && !(this.engine?.blind && k.startsWith('header'))) return k;
    const m = this.meet;
    const planned = this._plannedKindForOrient(m.orient);
    // If ball meeting height matches the planned move (or is close), use it; else fall back cleanly by height
    if (planned && POSES[planned]) {
      if (planned === 'volley_ground' && m.y > 1.5) return 'volley';
      if (planned === 'header_jump' && m.y < 2.0) return 'volley_ground';
      return planned;
    }
    if (m.y <= 1.45) return 'volley_ground';
    return m.orient === 'back' ? 'bicycle' : 'scissors';
  }

  _startCine() {
    const e = this.engine;
    const w = this.world;
    const r = this.receiver;
    const m = this.meet;
    this.kind = this._pickKind();
    this._lastKind = this.kind;
    this.phase = 'cine';
    this.t = 0;
    this.hud.hideQte();
    this.hud.vignette(false);
    this.hud.cine(true);
    this.fx.showMarker(false);

    // goal / ball directions at the meeting point
    const gx = this.GX - m.x;
    const gz = -m.z;
    const gl = Math.hypot(gx, gz) || 1;
    this.g = { x: gx / gl, z: gz / gl };
    const bl = Math.hypot(m.vx, m.vz) || 1;
    const face = { x: -m.vx / bl, z: -m.vz / bl };
    const g = this.g;
    let yaw;
    let gs = 1;
    switch (this.kind) {
      case 'bicycle':
        yaw = yawFromDir(-g.x, -g.z);
        break;
      case 'scissors':
      case 'kungfu': {
        const p1 = { x: -g.z, z: g.x };
        const p = p1.x * face.x + p1.z * face.z >= 0 ? p1 : { x: g.z, z: -g.x };
        yaw = yawFromDir(p.x, p.z);
        // player's left (local +X) in world: (cos yaw, -sin yaw)
        gs = Math.sign(Math.cos(yaw) * g.x - Math.sin(yaw) * g.z) || 1;
        break;
      }
      case 'scorpion':
        yaw = yawFromDir(g.x, g.z);
        break;
      case 'volley_ground':
        yaw = yawFromDir(g.x * 0.9 + face.x * 0.1, g.z * 0.9 + face.z * 0.1);
        break;
      case 'backheel_air':
        yaw = yawFromDir(g.x * 0.8 + face.x * 0.2, g.z * 0.8 + face.z * 0.2);
        break;
      case 'header_jump':
        yaw = yawFromDir(g.x * 0.62 + face.x * 0.38, g.z * 0.62 + face.z * 0.38);
        break;
      case 'header_dive':
        yaw = yawFromDir(g.x * 0.85 + face.x * 0.15, g.z * 0.85 + face.z * 0.15);
        break;
      default:
        yaw = yawFromDir(g.x * 0.85 + face.x * 0.15, g.z * 0.85 + face.z * 0.15);
    }
    this.kindYaw = yaw;
    this.gs = gs;
    // header nod / volley follow-through toward the goal (spin channel = 1 in the tables)
    this.nod = clamp(wrap(yawFromDir(g.x, g.z) - yaw), -0.9, 0.9);
    const v = w.playerById?.get(r.id) || null;
    this.visual = v;
    this.yaw0 = v ? v.curYaw : r.yaw;
    this.start = { x: r.pos.x, z: r.pos.z };
    this._titled = false;
    this._saved = false;
    this.saveT = null;
    this._center.set(r.pos.x, 1.4, r.pos.z);
    this.contactRoot = null; // measured on the first posed frame
    this.contactActual = null;
    this.landed = false;
    this._runPhase = 0;
    r.scripted = true;
    r.vel.x = 0;
    r.vel.z = 0;
    r.speed = 0;
    r.stealImmuneTimer = 9;
    if (v) {
      this._poseFn = (vv) => this._poseStriker(vv);
      v.poseOverride = this._poseFn;
    }

    // keeper: scripted from now on, steps back toward his line during the orbit
    const gk = this.gk;
    gk.scripted = true;
    gk.diveTimer = 0;
    gk.gkDownTimer = 0;
    gk.gkDiveKind = null;
    gk.gkPose = 'set';
    gk.animState = 'idle';
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
    const D = this.D;
    this.gkX = D * clamp(D * gk.pos.x, HL - 1.7, HL - 0.8);
    this.gkZ = clamp(gk.pos.z, -2.2, 2.2);

    // camera: from the live match camera into the orbit
    const cc = w.cameraController;
    this.camStart = { pos: cc.camera.position.clone(), look: cc.currentLook?.clone?.() || this._v.set(m.x, 1, m.z).clone(), fov: cc.camera.fov };
    this.fx.setCamera(this.camStart.pos, this.camStart.look, this.camStart.fov, 0);
    this.fx.update(0, 0, null);
    cc.setCinematic(this.fx.pose);
    // end of the orbit: side-on to the shot from the match-camera side, a bit behind the striker
    const camSideZ = cc.side ?? -1;
    let Lx = -g.z;
    let Lz = g.x;
    if (Lz * camSideZ < 0) {
      Lx = -Lx;
      Lz = -Lz;
    }
    // bicycle: the ball comes from behind the striker's back (-g) -> lean the camera toward the goal
    const lean = this.kind === 'bicycle' ? 0.3 : -0.35;
    const ex = Lx + g.x * lean;
    const ez = Lz + g.z * lean;
    this.orbitEnd = Math.atan2(ez, ex);
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.camSideZ = camSideZ;
    this._hideAround(m.x, m.z, 7.5);

    const pf = w.postfx;
    pf?.setGrade({ saturation: 1.12, tint: [1.05, 1.0, 1.08] }, { rate: 3 });
    pf?.setCinematic(1);
    this.sfx.setMuffle(0.55, 0.2);
    this.sfx.chargeUp(T.CINE_SEC);
    this.sfx.whoosh(T.CINE_SEC * 0.6, { from: 300, to: 2600, vol: 0.16, delay: 0.2 });
    e.input.consumeActions();
  }

  _cineStep(d) {
    // time scale solved so the ball reaches the meeting point exactly when the orbit ends
    const left = Math.max(1e-3, T.CINE_SEC - this.t);
    const R = this._ballTimeToMeet();
    const ts = clamp(R / left, 0.005, 0.6);
    // keeper back-pedals onto his line (real time: he must be set by the strike)
    const gk = this.gk;
    const k = 1 - Math.exp(-3 * d);
    gk.pos.x += (this.gkX - gk.pos.x) * k;
    gk.pos.z += (this.gkZ - gk.pos.z) * k;
    gk.yaw = yawFromDir(-this.D, 0, gk.yaw);
    gk.vel.x = 0;
    gk.vel.z = 0;
    gk.speed = 0;
    gk.gkPose = 'set';
    this._runPhase += d * 11 * (1 - smooth(0.3, 0.55, this.t / T.CINE_SEC));
    const u = this.t / T.CINE_SEC;
    if (u > 0.4 && !this._titled) {
      this._titled = true;
      this.hud.title(true, SHOT_NAMES[this.kind], '');
    }
    this.fx.setSwirl(smooth(0.35, 0.6, u) * (1 - smooth(0.98, 1, u)), this._center);
    this.fx.setIgnite(smooth(0.5, 1, u) * 0.7);
    if (this.t >= T.CINE_SEC) {
      this._strike();
      return 0;
    }
    return ts;
  }

  // ===========================================================================
  // Strike / ballistics
  // ===========================================================================
  _target() {
    const o = this.outcome;
    const gk = this.gk;
    const head = this.kind === 'header_jump' || this.kind === 'header_dive';
    // away from the keeper (or a coin flip when he stands central)
    const s = gk.pos.z > 0.35 ? -1 : gk.pos.z < -0.35 ? 1 : Math.random() < 0.5 ? -1 : 1;
    switch (o) {
      case 'goal':
        return { y: head ? rand(0.7, 1.7) : rand(0.9, 2.3), z: s * rand(2.2, 3.0) };
      case 'save':
        return { y: rand(1.1, 2.3), z: s * rand(1.7, 2.8) };
      case 'post':
        return { y: rand(0.9, 2.0), z: s * (HW + 0.16) };
      case 'bar':
        return { y: PITCH.GOAL_HEIGHT + 0.16, z: s * rand(0.6, 2.6) };
      case 'over':
        return { y: PITCH.GOAL_HEIGHT + rand(0.7, 1.3), z: s * rand(0.3, 2.6) };
      default:
        // wide
        return { y: rand(0.8, 2.1), z: s * (HW + rand(0.9, 1.6)) };
    }
  }

  _solve(from, ty, tz, speed) {
    const D = this.D;
    const GX = this.GX;
    const dx = GX - from.x;
    const dz = tz - from.z;
    const d = Math.hypot(dx, dz) || 1;
    let vx = (dx / d) * speed;
    let vz = (dz / d) * speed;
    const t0 = d / speed;
    let vy = (ty - from.y) / t0 - 0.5 * GRAVITY * t0;
    const pr = this._probe;
    let cross = null;
    for (let i = 0; i < 16; i++) {
      pr.pos.x = from.x;
      pr.pos.y = from.y;
      pr.pos.z = from.z;
      pr.vel.x = vx;
      pr.vel.y = vy;
      pr.vel.z = vz;
      pr.curve = 0;
      cross = predictBallCrossing(pr, GX, 3.0);
      if (!cross) {
        vy += 2;
        continue;
      }
      const ez = tz - cross.z;
      const ey = ty - cross.y;
      if (Math.abs(ez) < 0.01 && Math.abs(ey) < 0.01) break;
      vz += (ez / cross.t) * 0.95;
      vy += (ey / cross.t) * 0.95;
      const h = Math.hypot(vx, vz) || 1;
      vx = D * Math.abs((vx / h) * speed);
      vz = (vz / h) * speed;
    }
    return { vx, vy, vz, t: cross?.t ?? t0 };
  }

  _strike() {
    const e = this.engine;
    const r = this.receiver;
    const b = e.ball;
    this.phase = 'strike';
    this.t = 0;
    this.postSim = 0;
    const from = { x: b.pos.x, y: Math.max(BALL_RADIUS + 0.2, b.pos.y), z: b.pos.z };
    this.target = this._target();
    const sol = this._solve(from, this.target.y, this.target.z, T.SHOT_SPEED[this.kind] || 28);
    r.hasBall = false;
    launchBall(b, r, sol.vx, sol.vy, sol.vz, { isShot: true, passTargetId: null, pickupCooldown: 0.8, curve: 0, shotPower: 1, startOffset: 0 });
    b.pos.x = from.x;
    b.pos.y = from.y;
    b.pos.z = from.z;
    b.hyperShot = true;
    this.shotT = sol.t;
    this.shotFrom = from;
    r.kickTimer = 0;
    e.stats.shots.red += 1;
    if (this.outcome === 'goal' || this.outcome === 'save') e.stats.onTarget.red += 1;
    e._emitEvent?.({ type: 'shot', kind: 'hyper', shotType: this.kind, team: 'red', power: 1, playerId: r.id, pos: { ...r.pos } });
    e.rumble?.({ duration: 480, strong: 1, weak: 1 });
    this._planKeeper();

    const dir = this._v.set(sol.vx, sol.vy * 0.3, sol.vz).normalize();
    const pos = this._ball.set(from.x, from.y, from.z);
    this.fx.strike(pos, dir, this.world.cameraController?.camera?.position);
    this.fx.startTrail(pos);
    this.fx.setIgnite(1.2);
    this.fx.setSwirl(0);
    this.fx.shake(0.55);
    this.hud.flash(0.5);
    const pf = this.world.postfx;
    pf?.pulse('flash', 0.6);
    pf?.setGrade({ saturation: 1.3, tint: [1.08, 1.02, 0.96] }, { rate: 3 });
    this.sfx.setMuffle(0, 0.03);
    this.sfx.impact();
    this.sfx.whoosh(1.2, { from: 3400, to: 500, vol: 0.3, delay: 0.3 });
  }

  _planKeeper() {
    const gk = this.gk;
    const b = this.engine.ball;
    gk.pos.x = this.gkX; // set on his line (any leftover distance hidden by the strike flash)
    const c = predictBallCrossing(b, this.gkX, 3.0) || { t: this.shotT * 0.9, y: this.target.y, z: this.target.z };
    let dir = Math.sign(c.z - gk.pos.z) || Math.sign(this.target.z) || 1;
    const save = this.outcome === 'save';
    const lift = clamp(c.y - 1.55, 0, 1.15);
    const cosT = clamp((c.y - 0.25 - lift) / GK_TUNING.BODY_REACH, 0.06, 0.94);
    const theta = Math.acos(cosT);
    const reach = Math.sin(theta) * GK_TUNING.BODY_REACH * 0.9;
    const z0 = gk.pos.z;
    let zk;
    let lead;
    if (save) {
      // the gloves meet the ball
      zk = c.z - dir * reach;
      lead = 0.26;
    } else if (Math.abs(c.z - z0) < reach + 0.9) {
      // close enough that a dive at it would stop it: he is wrong-footed and goes the other way
      dir = -dir;
      zk = z0 + dir * 1.4;
      lead = 0.3;
    } else {
      // a full-stretch dive at it that ends just short of the ball
      zk = c.z - dir * (reach + 0.55);
      zk = dir > 0 ? Math.max(zk, z0 + 0.9) : Math.min(zk, z0 - 0.9);
      lead = 0.24;
    }
    this.plan = {
      t: 0,
      tContact: c.t,
      contactY: c.y,
      contactZ: c.z,
      dir,
      lift: save ? lift : lift * 0.75,
      theta,
      z0,
      zk: clamp(zk, -HW + 0.35, HW - 0.35),
      diveStart: Math.max(0, c.t - lead),
      diving: false,
    };
  }

  _scriptKeeper(simDt) {
    const gk = this.gk;
    const plan = this.plan;
    if (!gk || !plan || simDt <= 0) return;
    gk.pos.x += (this.gkX - gk.pos.x) * Math.min(1, simDt * 12);
    gk.pos.y = 0;
    gk.vel.x = 0;
    plan.t += simDt;
    if (!plan.diving && plan.t >= plan.diveStart) {
      plan.diving = true;
      plan.z0 = gk.pos.z;
      gk.diveTimer = 3;
      gk.diveDir = plan.dir;
      gk.gkDiveKind = 'dive';
      gk.gkSaveKind = null; // scripted: the classic side dive (gkSaves.js)
      gk.gkPose = 'dive';
      gk.animState = 'dive';
      gk.gkDiveTheta = plan.theta;
      gk.gkDiveLift = plan.lift;
      gk.gkDiveElapsed = 0;
    }
    if (plan.diving) {
      gk.gkDiveElapsed += simDt;
      const k = clamp((plan.t - plan.diveStart) / Math.max(0.05, plan.tContact - plan.diveStart), 0, 1);
      const nz = lerp(plan.z0, plan.zk, easeOut(k));
      gk.vel.z = (nz - gk.pos.z) / simDt;
      gk.pos.z = nz;
      gk.diveTimer = 3;
    } else {
      gk.gkPose = 'set';
      gk.vel.z = 0;
    }
  }

  /** The scripted save: fingertips over the bar or round the post. */
  _save() {
    const e = this.engine;
    const b = e.ball;
    const gk = this.gk;
    this._saved = true;
    this.saveT = 0;
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    const dir = this.plan?.dir || 1;
    const tip = b.pos.y > 2.05;
    setBallTouch(b, gk);
    b.ownerId = null;
    if (tip) {
      b.vel.x = b.vel.x * 0.32;
      b.vel.y = 7.8;
      b.vel.z = b.vel.z * 0.3 + dir * 1.2;
    } else {
      b.vel.x = b.vel.x * 0.22;
      b.vel.y = 2.6;
      b.vel.z = dir * 11.5;
    }
    b.curve = 0;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.passTargetId = null;
    b.pickupIgnoreId = gk.id;
    b.pickupCooldown = 0.6;
    b.nearMissReported = true;
    b.hyperShot = false;
    gk.gkSaveCooldown = GK_TUNING.SAVE_COOLDOWN ?? 0.6;
    e.stats.saves.blue += 1;
    e._emitEvent?.({ type: 'save', team: 'blue', playerId: gk.id, pos: { ...b.pos }, caught: false, kind: tip ? 'tip' : 'parry_wide', spectacular: true, shotSpeed: speed });
    this.fx.shake(0.4);
    this.hud.flash(0.5);
    this.world.postfx?.pulse('hit', 1.3);
    this.sfx.crunch();
    this.world.brickFx?._burst?.({ x: b.pos.x, z: b.pos.z, y: b.pos.y, count: 10, speed: [2, 6], up: [2, 5], palette: [[0xff3d9a, 0xff7ab8], [0xf4f5f7]] });
    e.rumble?.({ duration: 260, strong: 0.8, weak: 0.6 });
    this._onResult('save');
  }

  _onResult(kind) {
    if (this.phase === 'result' || this.phase === 'outro') return;
    const e = this.engine;
    this.phase = 'result';
    this.t = 0;
    this.lastResult = kind;
    this._log(kind);
    this.hud.outcome(OUTCOME_TEXT[kind] || '');
    if (kind !== 'goal') {
      e.ball.hyperShot = false;
      if (kind !== 'save') {
        this.matchAudio?.playOoh?.();
        // the rebound / miss runs on without the ribbon (it would smear across the lens)
        this.fx.stopTrail();
        this.fx.setIgnite(0);
      }
    } else {
      this.goalSeen = true;
      // the keeper is no longer scripted: he finishes the dive he was in, lands and gets up (the engine's
      // goal phase settles him, ai.settleGoalkeeperFall) instead of hanging in the air through the celebration
      const gk = this.gk;
      if (gk) {
        gk.scripted = false;
        if (gk.diveTimer > 0) gk.diveTimer = clamp(GK_TUNING.DIVE_DURATION - (gk.gkDiveElapsed || 0), 0.12, 0.45);
      }
      const D = this.D;
      const b = e.ball.pos;
      this.world.stadium?.triggerNetRipple?.(D > 0 ? 'right' : 'left', { x: D * (HL + PITCH.GOAL_DEPTH), y: b.y, z: b.z }, 2.6, { tear: Math.random() < NET_TEAR_CHANCE });
      this.fx.stopTrail();
      this.fx.setIgnite(0.5);
      this.fx.shake(0.3);
    }
    this.world.postfx?.setGrade({ saturation: 1.1, tint: [1.03, 1.0, 1.02] }, { rate: 2 });
  }

  _forceGoal() {
    const e = this.engine;
    const b = e.ball;
    b.pos.x = this.D * (HL + 0.7);
    b.pos.y = clamp(this.target.y, BALL_RADIUS, 2.4);
    b.pos.z = clamp(this.target.z, -HW + 0.5, HW - 0.5);
    e._handleGoalScored?.('red');
  }

  _log(kind) {
    this.history.push({ kind: this.kind || null, grade: this.grade || null, outcome: this.outcome || null, result: kind });
  }

  // ===========================================================================
  // Release / cleanup
  // ===========================================================================
  _release() {
    const w = this.world;
    const e = this.engine;
    if (w.cameraController?.cinematic === this.fx.pose) w.cameraController.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 2.5 });
    this.hud.cine(false);
    this.hud.title(false);
    this.hud.outcome('');
    this.sfx.release();
    e.userControlLock = false;
    this.fx.setIgnite(0);
    this.fx.stopTrail();
    this._showHidden();
    this._releaseStriker();
    const gk = this.gk;
    if (gk && !this.goalSeen) {
      // back to the AI: he lies down for a beat and gets up (dive -> down -> idle)
      gk.scripted = false;
      if (gk.diveTimer > 0) gk.diveTimer = 0.05;
    }
    if (this.receiver) {
      this.receiver.scripted = false;
      if (e.controlledId !== this.receiver.id && !this.goalSeen) e._setControlled?.(this.receiver.id);
    }
    this.timeScale = 1;
    this._fxLinger = 1.5;
    const fn = this.deferred;
    this.deferred = null;
    if (this.goalSeen) {
      this.phase = 'outro';
      if (fn && e.phase === 'goal') fn();
    } else {
      this._finish();
    }
  }

  _finish() {
    this._resetActors();
    this.phase = 'idle';
    this.timeScale = 1;
  }

  _resetActors() {
    this._showHidden();
    const e = this.engine;
    const gk = this.gk;
    if (gk) {
      gk.scripted = false;
      gk.pos.y = 0;
      if (this.goalSeen || this.phase === 'cine' || this.phase === 'qte') {
        gk.diveTimer = 0;
        gk.gkDiveKind = null;
        if (gk.gkPose === 'dive' || gk.gkPose === 'set') gk.gkPose = null;
      }
    }
    if (this.receiver) this.receiver.scripted = false;
    this._releaseStriker();
    if (e.ball) e.ball.hyperShot = false;
    e.userControlLock = false;
    this.receiver = null;
    this.gk = null;
    this.visual = null;
    this.plan = null;
    this.meet = null;
    this._titled = false;
    this._saved = false;
    this._stageKind = null;
  }

  _releaseStriker() {
    const v = this.visual;
    if (!v) return;
    if (v.poseOverride === this._poseFn) v.poseOverride = null;
    v.bodyPivot.rotation.y = 0;
    v.bodyPivot.position.x = 0;
    v.bodyPivot.position.z = 0;
    this._poseFn = null;
  }

  /** Abort (rematch, back to the draft, half time, the ball went dead mid-QTE). */
  cancel() {
    if (this.phase === 'idle') return;
    const w = this.world;
    if (w.cameraController?.cinematic === this.fx.pose) w.cameraController.setCinematic(null);
    const pf = w.postfx;
    pf?.setCinematic(null);
    pf?.setFocus(null);
    pf?.setGrade(null, { rate: 4 });
    this.hud.reset();
    this.sfx.release();
    this.fx.clear();
    this._resetActors();
    const fn = this.deferred;
    this.deferred = null;
    this.phase = 'idle';
    this.timeScale = 1;
    if (fn && this.engine.phase === 'goal') fn();
  }

  _hideAround(x, z, radius) {
    this._showHidden();
    const map = this.world.playerById;
    if (!map) return;
    this._hidden = [];
    for (const p of this.engine.players) {
      if (p === this.receiver || p.isGK) continue;
      if (Math.hypot(p.pos.x - x, p.pos.z - z) > radius) continue;
      const v = map.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  /** Goal camera: hide anyone between it and the goal mouth. */
  _hideCorridor(cx, cz, tx, tz) {
    this._showHidden();
    const map = this.world.playerById;
    if (!map) return;
    const vx = tx - cx;
    const vz = tz - cz;
    const vv = vx * vx + vz * vz || 1;
    this._hidden = [];
    for (const p of this.engine.players) {
      if (p === this.gk) continue;
      const t = ((p.pos.x - cx) * vx + (p.pos.z - cz) * vz) / vv;
      if (t < 0 || t > 1.05) continue;
      const d = Math.hypot(cx + vx * t - p.pos.x, cz + vz * t - p.pos.z);
      if (d > 1.1 + t * 0.8) continue;
      const v = map.get(p.id);
      if (v?.root?.visible) {
        v.root.visible = false;
        this._hidden.push(v);
      }
    }
  }

  _showHidden() {
    if (!this._hidden) return;
    for (const v of this._hidden) if (v.root) v.root.visible = true;
    this._hidden = null;
  }

  // ===========================================================================
  // Frame
  // ===========================================================================
  /** Before engine.update(dt * returned scale). */
  preUpdate(dt) {
    this._realDt = Math.min(Math.max(dt || 0, 0), 0.05);
    const e = this.engine;
    if (this.phase === 'idle') {
      if (this.cooldown > 0 && e.phase === 'playing' && !e.paused) this.cooldown = Math.max(0, this.cooldown - this._realDt);
      this.timeScale = 1;
      return 1;
    }
    if (e.paused) return this.timeScale;
    const d = this._realDt;
    this.t += d;
    let ts = 1;
    switch (this.phase) {
      case 'qte':
        ts = lerp(1, T.QTE_TIME_SCALE, smooth(0, T.QTE_RAMP, this.t));
        this._qteStep(d, d * ts);
        if (this.phase === 'cine') ts = this._cineStep(0);
        break;
      case 'resume':
        ts = lerp(T.QTE_TIME_SCALE, 1, smooth(0, T.RESUME_RAMP, this.t));
        if (this.t >= T.RESUME_RAMP) {
          this._finish();
          ts = 1;
        }
        break;
      case 'cine':
        e.input.consumeActions();
        ts = this._cineStep(d);
        break;
      case 'strike':
        e.input.consumeActions();
        ts = 0;
        if (this.t >= T.STRIKE_FREEZE) {
          this.phase = 'launch';
          this.t = 0;
          this.hud.flash(0.25);
          ts = T.LAUNCH_TIME_SCALE;
        }
        break;
      case 'launch':
        e.input.consumeActions();
        ts = T.LAUNCH_TIME_SCALE;
        if (this.t >= T.LAUNCH_SEC) {
          this.phase = 'flight';
          this.t = 0;
          this.flightSim = 0;
          this._cutToGoal();
        }
        break;
      case 'flight':
        e.input.consumeActions();
        ts = lerp(T.LAUNCH_TIME_SCALE, T.FLIGHT_TIME_SCALE, smooth(0, 0.45, this.t));
        break;
      case 'result': {
        e.input.consumeActions();
        if (this.lastResult === 'save' && this.saveT != null && this.saveT < T.SAVE_FREEZE) {
          this.saveT += d;
          ts = 0.02;
        } else {
          ts = lerp(this.lastResult === 'goal' ? 0.42 : T.FLIGHT_TIME_SCALE, 0.85, smooth(0, this.lastResult === 'goal' ? T.HOLD_GOAL : T.HOLD_MISS, this.t));
        }
        break;
      }
      default:
        ts = 1;
    }
    const simDt = d * ts;
    if (this.phase === 'flight' || this.phase === 'launch' || (this.phase === 'result' && !this.goalSeen)) this._scriptKeeper(simDt);
    if (this.phase === 'strike' || this.phase === 'launch' || this.phase === 'flight' || this.phase === 'result') {
      this.postSim += simDt;
      if (this.phase === 'flight') this.flightSim += simDt;
    }
    this.timeScale = ts;
    return ts;
  }

  _ballPos() {
    const b = this.engine.ball.pos;
    return this._ball.set(b.x, Math.max(BALL_RADIUS, b.y), b.z);
  }

  /** After engine.update(), before world.syncState(). dt = real frame time. */
  update(state, dt) {
    const d = Math.min(Math.max(dt || 0, 0), 0.05);
    const e = this.engine;
    if (this.phase === 'idle') {
      if (state && !e.paused) this._scan();
      if (this._fxLinger && !this._fxLent) {
        this.fx.update(d, d, null);
        this._fxLinger = Math.max(0, this._fxLinger - d);
      }
      return;
    }
    const paused = e.paused;
    // the ball went dead / the half ended under us: abort cleanly (goal and set pieces after the strike are fine)
    const ph = e.phase;
    if ((this.phase === 'qte' || this.phase === 'cine' || this.phase === 'resume') && ph !== 'playing') {
      this.cancel();
      return;
    }
    if (ph === 'idle' || ph === 'halftime' || ph === 'fulltime' || ph === 'kickoff') {
      if (this.phase !== 'outro') {
        this.cancel();
        return;
      }
    }

    if (!paused) {
      if (this.phase === 'flight') this._flightCheck();
      else if (this.phase === 'result') {
        if (this.t >= (this.lastResult === 'goal' ? T.HOLD_GOAL : T.HOLD_MISS)) this._release();
      } else if (this.phase === 'outro') {
        if (ph !== 'goal') {
          this._finish();
          return;
        }
      }
      if (this.phase === 'result' && this.goalSeen) this._settleBallInNet();
    }

    if (this.phase === 'qte') this._updateQteHud();
    if (this.phase !== 'outro' && this.phase !== 'resume') this._updateCamera(d);
    const fxScale = this.phase === 'strike' ? 0.05 : Math.max(this.timeScale, 0.05);
    const showBall = this.phase !== 'qte' && this.phase !== 'resume' && this.phase !== 'outro';
    if (!this._fxLent) this.fx.update(d, paused ? 0 : d * fxScale, showBall ? this._ballPos() : null);
    this.sfx.update(d);
  }

  _flightCheck() {
    const e = this.engine;
    const b = e.ball;
    const D = this.D;
    if (e.phase === 'goal') {
      this._onResult('goal');
      return;
    }
    if (this.outcome === 'save' && !this._saved && (b.pos.x - this.gkX) * D >= -0.4) {
      this._save();
      return;
    }
    if (this._woodwork) {
      this._onResult(this.outcome === 'bar' ? 'bar' : 'post');
      return;
    }
    if (e.phase === 'set_piece' || D * b.pos.x > HL + 0.6) {
      if (this.outcome === 'goal') this._forceGoal();
      this._onResult(this.outcome === 'goal' ? 'goal' : this.outcome === 'over' ? 'over' : this.outcome === 'bar' ? 'bar' : this.outcome === 'post' ? 'post' : 'wide');
      return;
    }
    if (this.flightSim > (this.shotT || 0.5) + 0.8) {
      if (this.outcome === 'goal' && e.phase === 'playing') {
        this._forceGoal();
        this._onResult('goal');
      } else {
        this._onResult(this.outcome === 'save' ? 'save' : this.outcome);
      }
    }
  }

  _settleBallInNet() {
    const b = this.engine.ball;
    const D = this.D;
    if (b.ownerId || D * b.pos.x < HL - 0.6) return;
    if (D * b.vel.x < 0) b.vel.x *= 0.2;
    b.vel.z *= 0.9;
    if (D * b.pos.x < HL + BALL_RADIUS) b.vel.x = D * Math.max(D * b.vel.x, 0.4);
  }

  _updateQteHud() {
    const cam = this.world.cameraController?.camera;
    const r = this.receiver;
    if (!cam || !r) return;
    const v = this.world.playerById?.get(r.id);
    const p = this._v;
    if (v?.root) p.copy(v.root.position);
    else p.set(r.pos.x, 0, r.pos.z);
    p.y += 2.6;
    p.project(cam);
    const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
    const W = rect?.width || window.innerWidth;
    const H = rect?.height || window.innerHeight;
    const x = (rect?.left || 0) + ((p.x + 1) / 2) * W;
    const y = (rect?.top || 0) + ((1 - p.y) / 2) * H - 78;
    const e = this.t - T.QTE_SEC;
    const k = e <= 0 ? lerp(T.RING_START, 1, this.t / T.QTE_SEC) : 1 - (e / T.LATE_SEC) * 0.3;
    const info = this.engine.getGamepadInfo?.();
    this.hud.setDevice(this.engine.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    this.hud.updateQte(clamp(x, 60, W - 60), clamp(y, 110, H - 80), k, Math.abs(e) <= T.GOOD);
  }

  // ===========================================================================
  // Striker pose (LegoPlayerVisual.poseOverride)
  // ===========================================================================
  // k: the sequence context (kind / gs / nod / yaws / contact plan) — `this` live, a recorded clip in
  // the goal replay (replayClip()), so both run through exactly the same rig code.
  _kickNode(v, k = this) {
    const n = v.nodes || {};
    if (k.kind === 'header_jump' || k.kind === 'header_dive') return n.head || null;
    const sideKick = k.kind === 'scissors' || k.kind === 'kungfu';
    // (AMP FUTBOL: `onlyLeg`, there is no other one to kick with)
    const left = v.onlyLeg ? v.onlyLeg === 'L' : sideKick ? k.gs > 0 : Boolean(v.leftFooted);
    return (left ? n.legL : n.legR) || n.legR || n.legL || null;
  }

  /** Rig measurements in the neutral pose (cached per visual): strike points + body centre height. */
  _calibrate(v) {
    let c = this._calib.get(v);
    if (c) return c;
    const n = v.nodes || {};
    const saved = v.root.position.clone();
    v.root.position.set(0, 0, 0);
    v.yawGroup.rotation.set(0, 0, 0);
    v.bodyPivot.position.set(0, 0, 0);
    v.bodyPivot.rotation.set(0, 0, 0);
    for (const k of ['legL', 'legR', 'armL', 'armR']) if (n[k]) n[k].rotation.set(0, 0, 0);
    if (n.head) n.head.rotation.y = 0;
    if (n.torso) n.torso.rotation.y = 0;
    // (AMP FUTBOL: its run leaves the one knee bent, the boot is measured straight)
    if (v.onlyLeg) for (const k of ['kneeL', 'kneeR', 'ankleL', 'ankleR']) if (n[k]) n[k].rotation.set(0, 0, 0);
    v.root.updateWorldMatrix(true, true);
    const rootInv = v.root.matrixWorld.clone().invert();
    const box = this._box;
    const local = (node, wx, wy, wz) => node.worldToLocal(new THREE.Vector3(wx, wy, wz));
    c = { hip: 1.0, center: 1.25, head: null, legL: null, legR: null };
    for (const k of ['legL', 'legR']) {
      const node = n[k];
      if (!node) continue;
      box.setFromObject(node);
      if (box.isEmpty()) continue;
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      // instep: near the bottom, a touch forward (+Z is the facing direction)
      c[k] = local(node, cx, box.min.y + 0.14, box.max.z - 0.08);
      const hip = new THREE.Vector3();
      node.getWorldPosition(hip).applyMatrix4(rootInv);
      c.hip = hip.y;
      void cz;
    }
    if (n.head) {
      box.setFromObject(n.head);
      if (!box.isEmpty()) {
        const cx = (box.min.x + box.max.x) / 2;
        const cy = box.min.y + (box.max.y - box.min.y) * 0.62;
        c.head = local(n.head, cx, cy, box.max.z - 0.05); // forehead
      }
    }
    c.center = c.hip + 0.3;
    v.root.position.copy(saved);
    this._calib.set(v, c);
    return c;
  }

  /** Strike point (world) of the current pose. */
  _strikePoint(v, c, out, k = this) {
    const node = this._kickNode(v, k);
    const isHead = k.kind === 'header_jump' || k.kind === 'header_dive';
    const nl = v.nodes || {};
    const loc = isHead ? c.head : node === nl.legL ? c.legL : c.legR;
    if (!node || !loc) return out.set(v.root.position.x, 2, v.root.position.z);
    return node.localToWorld(out.copy(loc));
  }

  /** Apply a pose (channels in `p`) + root xz + body lift; rotation about the body centre. */
  _applyPose(v, c, p, yaw, x, z, lift, k = this) {
    const sign = v.limbSwingSign || 1;
    const n = v.nodes || {};
    const sideKick = k.kind === 'scissors' || k.kind === 'kungfu';
    const header = k.kind === 'header_jump' || k.kind === 'header_dive';
    const swap = v.onlyLeg ? v.onlyLeg === 'L' && !header : sideKick ? k.gs > 0 : Boolean(v.leftFooted) && !header;
    const legKick = p.legR;
    const legOther = p.legL;
    const legL = swap ? legKick : legOther;
    const legR = swap ? legOther : legKick;
    const roll = p.roll * (sideKick ? k.gs : swap ? -1 : 1);
    const spinScale = sideKick
      ? k.gs
      : k.kind === 'header_jump' || k.kind === 'header_dive' || k.kind === 'volley'
        ? k.nod
        : swap && k.kind === 'volley_ground'
          ? -1
          : 1;
    const spin = p.spin * spinScale;
    if (n.legL) n.legL.rotation.x = legL * sign;
    if (n.legR) n.legR.rotation.x = legR * sign;
    if (n.armL) {
      n.armL.rotation.x = p.armL * sign;
      n.armL.rotation.z = p.sprL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = p.armR * sign;
      n.armR.rotation.z = p.sprR * sign;
    }
    if (n.torso) n.torso.rotation.y = 0;
    if (n.head) n.head.rotation.y = 0;
    v.curYaw = yaw;
    v.yawGroup.rotation.y = yaw;
    const eu = this._euler.set(p.pitch, spin, roll, 'XYZ');
    v.bodyPivot.rotation.copy(eu);
    // rotate about the body centre: offset = C - R·C (yaw-local), xz part moved onto the root
    const C = c.center;
    const rc = this._v2.set(0, C, 0).applyEuler(eu);
    const ox = -rc.x;
    const oy = C - rc.y;
    const oz = -rc.z;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    v.root.position.set(x + ox * cy + oz * sy, 0, z - ox * sy + oz * cy);
    v.bodyPivot.position.set(0, oy + lift, 0);
    // hand-back values for the procedural animator (it eases from here when we let go)
    v.curLegL = legL;
    v.curLegR = legR;
    v.curArmL = p.armL;
    v.curArmR = p.armR;
    v.curArmSpreadL = p.sprL;
    v.curArmSpreadR = p.sprR;
    v.curBodyPitch = p.pitch;
    v.curBodyRoll = roll;
    v.curBodyY = oy + lift;
    v.curTwist = 0;
    v.curSpin = 0;
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
    if (v.passRingMesh) v.passRingMesh.visible = false;
  }

  /** Contact plan: where the root must be for the strike point to sit on the meeting point. */
  _contactRoot(v, c, k) {
    const K = POSES[k.kind] || POSES.bicycle;
    const pose = this._pose;
    sampleKeys(K.pre, 1, pose);
    this._applyPose(v, c, pose, k.kindYaw, 0, 0, 0, k);
    v.root.updateWorldMatrix(true, true);
    const s = this._strikePoint(v, c, this._v, k);
    const m = k.meet;
    return { x: m.x - s.x, z: m.z - s.z, lift: K.grounded ? 0 : m.y - s.y };
  }

  /** Run-in / take-off / contact at u (0..1), stride phase runPhase, strike point glued onto ballPos. */
  _poseCine(v, c, k, u, runPhase, ballPos) {
    const K = POSES[k.kind] || POSES.bicycle;
    const pose = this._pose;
    const CR = k.contactRoot;
    sampleKeys(K.pre, u, pose);
    // running stride before the take-off
    const run = 1 - smooth(K.takeoff - 0.15, K.takeoff, u);
    if (run > 0) {
      const sw = Math.sin(runPhase);
      pose.legL += sw * 0.7 * run;
      pose.legR -= sw * 0.7 * run;
      pose.armL -= sw * 0.5 * run;
      pose.armR += sw * 0.5 * run;
    }
    const yaw = k.yaw0 + wrap(k.kindYaw - k.yaw0) * smooth(0.05, K.takeoff, u);
    const kx = smooth(0, 0.92, u);
    let x = lerp(k.start.x, CR.x, kx);
    let z = lerp(k.start.z, CR.z, kx);
    const s = clamp((u - K.takeoff) / (1 - K.takeoff), 0, 1);
    let lift = K.grounded
      ? u < K.takeoff
        ? 0.03 * Math.abs(Math.sin(runPhase)) * run
        : 0
      : u < K.takeoff
        ? 0.04 * Math.abs(Math.sin(runPhase)) * run
        : CR.lift * easeOut(s);
    this._applyPose(v, c, pose, yaw, x, z, lift, k);
    // last stretch: glue the strike point onto the ball (grounded volley aligns XZ only so the player stays on the grass!)
    const kc = smooth(0.6, 0.985, u);
    if (kc > 0 && ballPos) {
      v.root.updateWorldMatrix(true, true);
      const sp = this._strikePoint(v, c, this._v, k);
      const bp = ballPos;
      const dx = bp.x - sp.x;
      const dy = bp.y - sp.y;
      const dz = bp.z - sp.z;
      const dl = Math.hypot(dx, dy, dz) || 1;
      const gap = Math.min(dl, BALL_RADIUS * 0.8);
      x += (dx - (dx / dl) * gap) * kc;
      z += (dz - (dz / dl) * gap) * kc;
      if (!K.grounded) lift += (dy - (dy / dl) * gap) * kc;
      this._applyPose(v, c, pose, yaw, x, z, lift, k);
    }
    const o = this._poseOut;
    o.x = x;
    o.z = z;
    o.lift = lift;
    o.yaw = yaw;
    o.touchdown = false;
    return o;
  }

  /** After the strike, t s of game time on: follow-through, fall, land, get up. */
  _posePost(v, c, k, t) {
    const K = POSES[k.kind] || POSES.bicycle;
    const pose = this._pose;
    const CR = k.contactRoot;
    const A = k.contactActual || { x: CR.x, z: CR.z, lift: CR.lift, yaw: k.kindYaw };
    const w = clamp(t / T.POST_SEC, 0, 1);
    sampleKeys(K.post, w, pose);
    const landLift = K.lie ? 0.42 - c.center : 0;
    // ballistic fall from the contact height (grounded volley stays planted on the turf!)
    const fall = K.grounded ? 0 : A.lift + 1.2 * t + 0.5 * GRAVITY * t * t;
    let lift = K.grounded ? 0 : Math.max(landLift, fall);
    // drift while airborne / sliding
    const g = k.g;
    const drift = {
      bicycle: [0.6, 0],
      scissors: [0.2, 0],
      volley: [-0.4, 0],
      volley_ground: [0.35, 0],
      scorpion: [1.1, 0],
      kungfu: [0.45, 0],
      backheel_air: [0.3, 0],
      header_jump: [0.35, 0],
      header_dive: [0, 1.5],
    }[k.kind] || [0, 0];
    const fy = Math.sin(A.yaw);
    const fz = Math.cos(A.yaw);
    const kd = easeOut(clamp(t / (T.POST_SEC * 1.3), 0, 1));
    const x = A.x + (g.x * drift[0] + fy * drift[1]) * kd;
    const z = A.z + (g.z * drift[0] + fz * drift[1]) * kd;
    // get up again after a beat (so the hand-back to the procedural animator is seamless)
    const up = smooth(T.POST_SEC + T.GETUP_DELAY, T.POST_SEC + T.GETUP_DELAY + T.GETUP_SEC, t);
    if (up > 0) {
      for (const ch of CHANNELS) pose[ch] = lerp(pose[ch], NEUTRAL[ch], up);
      lift = lerp(lift, 0, up);
    }
    this._applyPose(v, c, pose, A.yaw, x, z, lift, k);
    const o = this._poseOut;
    o.x = x;
    o.z = z;
    o.lift = lift;
    o.yaw = A.yaw;
    o.touchdown = !K.grounded && fall <= landLift && t > 0;
    return o;
  }

  _poseStriker(v) {
    const c = this._calibrate(v);
    const ph = this.phase;
    const r = this.receiver;
    if (!r) return;

    // contact plan (first frame): where the root must be for the strike point to sit on the ball
    if (!this.contactRoot) this.contactRoot = this._contactRoot(v, c, this);

    if (ph === 'cine') {
      const u = clamp(this.t / T.CINE_SEC, 0, 1);
      const o = this._poseCine(v, c, this, u, this._runPhase, this.engine.ball.pos);
      this.contactActual = { x: o.x, z: o.z, lift: o.lift, yaw: o.yaw };
      r.pos.x = v.root.position.x;
      r.pos.z = v.root.position.z;
      this._center.set(v.root.position.x, c.center + o.lift + 0.2, v.root.position.z);
      return;
    }

    // after the strike: follow-through, fall, land, get up
    const t = ph === 'strike' ? 0 : this.postSim;
    const o = this._posePost(v, c, this, t);
    if (o.touchdown && !this.landed) {
      this.landed = true;
      const rx = v.root.position.x;
      const rz = v.root.position.z;
      this.fx.landing(rx, rz);
      this.world.brickFx?._burst?.({ x: rx, z: rz, y: 0.1, count: 12, speed: [2, 5], up: [2.5, 5], palette: [[0x1b7a37, 0x166a2f, 0x2a8f45], [0xf4f5f7]] });
      this.fx.shake(0.15);
    }
    r.pos.x = v.root.position.x;
    r.pos.z = v.root.position.z;
    this._center.set(v.root.position.x, c.center + o.lift, v.root.position.z);
  }

  // ===========================================================================
  // Goal replay hooks (replay.js records these frames with its snapshots and re-poses the striker
  // through the same rig code above, deterministically from the recorded phase)
  // ===========================================================================
  /**
   * This frame's sequence state into out (Float32Array, REPLAY_FRAME_LEN): [stage, u, runPhase, postT,
   * trail, ignite, seq, swirl]. stage: 0 off / striker procedural, 1 QTE (procedural run-in), 2 cine
   * (keyframed run-in -> contact at u), 3 after the strike (follow-through at postT s game time).
   */
  replayFrame(out) {
    const ph = this.phase;
    const stage = ph === 'qte' ? 1 : ph === 'cine' ? 2 : ph === 'strike' || ph === 'launch' || ph === 'flight' || ph === 'result' ? 3 : 0;
    out[0] = stage;
    out[1] = stage === 2 ? clamp(this.t / T.CINE_SEC, 0, 1) : stage === 3 ? 1 : 0;
    out[2] = this._runPhase || 0;
    out[3] = stage === 3 && ph !== 'strike' ? this.postSim || 0 : 0;
    out[4] = this.fx.trailOn ? 1 : 0;
    out[5] = this.fx.igniteTarget || 0;
    out[6] = this.seq;
    out[7] = this.fx.swirlAmount || 0;
    return stage;
  }

  /** Constants of the running sequence (after the strike; null before): kind, actors, contact plan. */
  replayClip() {
    if (!this.kind || !this.meet || !this.receiver || !this.contactRoot) return null;
    const cp = (o) => (o ? { ...o } : null);
    return {
      seq: this.seq,
      kind: this.kind,
      name: SHOT_NAMES[this.kind] || '',
      receiverId: this.receiver.id,
      gkId: this.gk?.id ?? null,
      outcome: this.outcome,
      D: this.D,
      gs: this.gs,
      nod: this.nod,
      kindYaw: this.kindYaw,
      yaw0: this.yaw0,
      start: cp(this.start),
      g: cp(this.g),
      meet: { x: this.meet.x, y: this.meet.y, z: this.meet.z },
      target: cp(this.target),
      contactRoot: cp(this.contactRoot),
      contactActual: cp(this.contactActual),
    };
  }

  /** Re-pose visual v from a recorded frame (stage 2: u / runPhase, ballPos for the contact glue; 3: postT). */
  poseReplay(v, clip, stage, u, runPhase, postT, ballPos) {
    if (!v || !clip || (stage !== 2 && stage !== 3)) return false;
    const c = this._calibrate(v);
    if (!clip.contactRoot) clip.contactRoot = this._contactRoot(v, c, clip);
    if (stage === 2) this._poseCine(v, c, clip, clamp(u, 0, 1), runPhase, ballPos);
    else this._posePost(v, c, clip, Math.max(0, postT));
    return true;
  }

  /** The goal replay borrows this.fx (trail / aura / rings) while it plays; false hands it back cleared. */
  lendFx(on) {
    this._fxLent = Boolean(on);
    if (!on) this.fx.clear();
    return this.fx;
  }

  // ===========================================================================
  // Camera
  // ===========================================================================
  _cutToGoal() {
    const D = this.D;
    const GX = this.GX;
    const tz = this.target?.z ?? 0;
    const s = tz >= 0 ? 1 : -1;
    // out on the pitch on the target's side, looking across the goal mouth: ball, beaten / diving
    // keeper and net in one frame (the ball passes in front of the keeper, never behind him)
    // a post / bar hit rebounds back out toward a camera this close: watch those from wider and higher
    const wood = this.outcome === 'post' || this.outcome === 'bar';
    this.goalCam = {
      x: GX - D * (wood ? 3.4 : 5.6),
      z: s * (HW + (wood ? 7.2 : 4.4)),
      y: wood ? 2.3 : 1.45,
      lookX: GX + D * 0.3,
      lookZ: tz * 0.35,
    };
    this.flightReal = 0;
    this._camFar = 0;
    this._camBall = null;
    this.world.postfx?.pulse('cut', 0.7);
    this.fx.setIgnite(0.9);
    this._hideCorridor(this.goalCam.x, this.goalCam.z, GX, tz * 0.6);
  }

  _updateCamera(dt) {
    const pf = this.world.postfx;
    const fx = this.fx;
    const ph = this.phase;
    const pos = this._camPos;
    const look = this._camLook;
    if (ph === 'qte') return; // the match camera keeps the play framed during the QTE
    const ctr = this._center;
    if (ph === 'cine' || ph === 'strike' || ph === 'launch') {
      const u = ph === 'cine' ? clamp(this.t / T.CINE_SEC, 0, 1) : 1;
      // full turn, easing in and out, ending side-on to the shot
      const a = this.orbitEnd - this.orbitDir * Math.PI * 2 * (1 - easeInOut(u));
      const R = lerp(T.ORBIT_R0, T.ORBIT_R1, smooth(0.5, 1, u));
      const h = 1.5 + Math.sin(u * Math.PI) * 1.1 + Math.max(0, ctr.y - 1.4) * 0.5;
      pos.set(ctr.x + Math.cos(a) * R, h, ctr.z + Math.sin(a) * R);
      look.set(ctr.x, ctr.y + 0.25, ctr.z);
      const bl = this._ballPos();
      look.lerp(bl, 0.35 * smooth(0.55, 1, u));
      let fov = lerp(48, 40, smooth(0.4, 1, u));
      let roll = Math.sin(u * Math.PI * 2) * 0.04 * this.orbitDir;
      if (ph === 'cine' && this.t < T.CINE_BLEND) {
        const k = easeInOut(this.t / T.CINE_BLEND);
        pos.lerpVectors(this.camStart.pos, pos, k);
        look.lerpVectors(this.camStart.look, look, k);
        fov = lerp(this.camStart.fov, fov, k);
        roll *= k;
      }
      if (ph === 'strike') {
        // freeze-frame: a slow creep-in (no snap: a snap smears the frame with motion blur)
        fov = 40 - 4 * smooth(0, T.STRIKE_FREEZE, this.t);
        roll = 0;
      } else if (ph === 'launch') {
        // pan after the ball as it leaves
        const k = easeOut(this.t / T.LAUNCH_SEC);
        const b = this._ballPos();
        look.lerp(b, k * 0.75);
        fov = lerp(36, 46, k);
        roll = 0;
        pos.y += k * 0.4;
      }
      fx.setCamera(pos, look, fov, roll);
      pf?.setFocus(this.visual?.root || look, ph === 'launch' ? 0.4 : 0.8);
      return;
    }
    if ((ph === 'flight' || ph === 'result') && this.goalCam) {
      const gc = this.goalCam;
      const tot = this.flightReal = (this.flightReal || 0) + dt;
      const k = easeOut(clamp(tot / 3, 0, 1));
      const D = this.D;
      pos.set(gc.x + D * k * 1.1, gc.y + k * 0.15, gc.z * (1 - k * 0.1));
      const b = this._ballPos();
      // look at the goal mouth, drawn toward the ball while it is still out on the pitch
      look.set(gc.lookX, 1.35, gc.lookZ);
      // (after a miss the camera holds its framing instead of chasing the rebound into the lens)
      const chase = ph === 'flight' || this.lastResult === 'goal' || this.lastResult === 'save';
      const far = chase ? (this._camFar = clamp((D * (this.GX - b.x) - 2) / 10, 0, 1)) : (this._camFar || 0);
      if (chase || !this._camBall) this._camBall = (this._camBall || new THREE.Vector3()).set(b.x, b.y, b.z);
      look.lerp(this._camBall, far * 0.55);
      fx.setCamera(pos, look, 46 - k * 5, 0);
      this._focus.set(this.GX, 1.3, gc.lookZ);
      pf?.setFocus(this._focus, 0.35);
    }
  }

  dispose() {
    this.cancel();
    this.fx.dispose();
    this.hud.dispose();
    this.sfx.dispose();
    if (window.__hyperShot === this) delete window.__hyperShot;
  }
}
