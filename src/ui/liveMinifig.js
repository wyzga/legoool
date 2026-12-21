// Live minifigs in the GUI: the static player photos in the draft cards, bench slots, the HUD
// player card, the goal pop-up and the player-of-the-match card become small animated 3D
// minifigs (same factory, kits, faces, hair and numbers as on the pitch). Click / tap -> a short
// celebration.
//
// One shared stage: a single offscreen THREE.WebGLRenderer (the game's second and last WebGL
// context) renders every visible minifig into a tile of its canvas, and each tile is copied
// into that card's own 2D <canvas> with drawImage in the same task. Minifig visuals are cached
// per player + kit, so the draft can rebuild its markup on every click without rebuilding them.
//
// Throttling: only mounts that are on screen (IntersectionObserver) render. Grid cards run their
// calm idle at 12 fps and 30 fps while the minifig fidgets, juggles or celebrates; the HUD card
// renders every frame (fps: 0). Nothing on screen -> no rAF at all, so during the match only the
// HUD card (and the goal pop-up while it shows) costs anything. A watchdog halves the rates when
// the minifigs take > 22 % of the main thread and, on a really slow device, falls back to photos.
//
// Fallback: no WebGL, ?minifigs=off, ?postfx=off, a weak device or a lost context -> mount()
// returns null and the original <img> portraits stay as they were (?minifigs=on forces them on).
// prefers-reduced-motion: calm idle only (no fidgets / keepy-uppies), celebrations = arms up.
//
// API (src/main.js calls initLiveMinifigs once the world has loaded its assets):
//   initLiveMinifigs({ factory, audio, ballModel })  -> stage | null
//   mountLiveMinifig(target, opts)                    -> handle | null  (null = keep the photo)
//     target: the portrait <img> (a canvas with the same classes is inserted after it and the
//             img is hidden once the minifig is ready) or a container element (canvas appended).
//     opts:   { player, team = 'red', isGK (default: roster pos), framing = 'full' | 'half' |
//               'bust' | 'hero', fps = 30 (busy; 0 = every frame), idleFps = 12, clickable = false
//               (click / tap celebrates), label (aria-label; none = aria-hidden), sound = true,
//               maxTile (device px per side; default 640 / 320 on phones; the start menu's big hero),
//               hat ('santa': a glittering Santa hat, scene/santaHat.js; its own cached visual),
//               kitVariant ('black': Wisła's black third kit for the red side; also read from
//               player.kitVariant) }
//             'full' in a wide box (aspect >= 1.3) is cropped knees-up like 'half'.
//   handle.setPlayer(player, team, { isGK })  swap the minifig (keeps the old one until ready)
//   handle.celebrate(kind?, { sound })         'jump' | 'plane' | 'knee' | 'kiss', default cycles;
//                                              'flex' (only on request): the pre-match stare-down, a
//                                              stern look, flexing with gritted teeth, then a roar
//   opts.yaw: extra turn (rad) for this mount only, e.g. two minifigs facing each other
//   handle.destroy()                           remove the canvas, show the photo again
//   handle.live                                true once the minifig replaced the photo
// Mounts whose canvas leaves the DOM are released automatically on the next frame; mounting the
// same player + kit + framing again before that (a re-render) moves the old canvas into place.

import * as THREE from 'three';
import './liveMinifig.css';
import { SantaHat } from '../scene/santaHat.js';
import { isLowEnd } from '../scene/perfTier.js';

const IS_MOBILE = (() => {
  try {
    if (typeof navigator === 'undefined') return false;
    if (navigator.userAgentData?.mobile) return true;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
})();

const DPR_CAP = IS_MOBILE ? 1.25 : 2;
const MAX_TILE = IS_MOBILE ? 320 : 640; // device px per side
const ATLAS_MIN = IS_MOBILE ? 512 : 1024;
const ATLAS_MAX = IS_MOBILE ? 1024 : 2048;
const MAX_ENTRIES = IS_MOBILE ? 18 : 64; // cached player + kit visuals
const TEX_TIMEOUT_MS = 4500; // show the minifig even if a texture never arrives
const FOV = 18;
const CELEB_DUR = { jump: 2.1, plane: 2.2, knee: 2.35, kiss: 2.4, flex: 3.2, subtle: 1.4 };
const JUGGLE = { contacts: [0.55, 1.08, 1.61, 2.14], end: 2.7, top: 4.6, contactY: 0.6, apex: 1.55, z: 0.72 };
const FAKE_MATCH = Object.freeze({ phase: 'kickoff', players: Object.freeze([]) });
const BRICK_COLORS = [0xc8102e, 0xf4f6f9, 0x0a1f44, 0x2563d9, 0xc8102e, 0xf4f6f9];
const CONFETTI_N = 22;

// Vertical framing in game units (Klocuch figure 2.35 tall incl. hair, big head from ~1.55 up): the frame spans
// bottom..top, the camera follows the body pivot's lift by `follow` (jumps, kneeling).
// full: head to toe (a wide box, aspect >= 1.3, gets the 'half' crop instead); half: knees up;
// bust: head and torso for small boxes. kinds = celebrations that read well in that crop.
const ALL_KINDS = ['jump', 'plane', 'knee', 'kiss'];
const FRAMING = {
  full: { top: 2.7, bottom: -0.1, rise: 0.55, follow: 0.6, minWidth: 2.2, shadow: true, kinds: ALL_KINDS },
  half: { top: 2.72, bottom: 0.4, rise: 0.4, follow: 0.75, minWidth: 1.9, shadow: false, kinds: ALL_KINDS },
  bust: { top: 2.7, bottom: 1.0, rise: 0.22, follow: 0.92, minWidth: 1.5, shadow: false, kinds: ['jump', 'kiss', 'knee'] },
  // the start menu's big player: head to thighs with some air above the hair (jumps stay in the frame)
  hero: { top: 3.3, bottom: 0.12, rise: 0.32, follow: 0.55, minWidth: 1.9, shadow: false, kinds: ALL_KINDS },
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bump = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));
const reducedMotionMQ = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
const prefersReduced = () => Boolean(reducedMotionMQ?.matches);
const POSE = ['legL', 'legR', 'armL', 'armR', 'sprL', 'sprR', 'lift', 'pitch', 'roll', 'head'];

function hash01(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function playerKeyOf(p) {
  return String(p?.texKey || p?.slug || p?.idx || p?.display || 'player');
}

// The cached visual's kit: the goalkeeper's, Wisła's black third kit (player.kitVariant or the mount's
// opts.kitVariant, red side only) or the team colour.
function kitKeyOf(player, team, gk, variant = '') {
  if (gk) return 'gk';
  if (team === 'blue') return 'blue';
  return (player?.kitVariant || variant) === 'black' ? 'black' : 'red';
}

function isGkPlayer(p) {
  return Boolean(p?.isGK || p?.pos === 'Bramkarze');
}

let STAGE = null;

/** The stage once initLiveMinifigs succeeded, else null. */
export function getLiveMinifigs() {
  return STAGE && !STAGE.disabled ? STAGE : null;
}

/** Mount a live minifig over a portrait; null when live minifigs are off (keep the photo). */
export function mountLiveMinifig(target, opts = {}) {
  return getLiveMinifigs()?.mount(target, opts) ?? null;
}

/** Create the shared stage. Safe to call once; returns null (photos stay) when unsupported. */
export function initLiveMinifigs({ factory, audio = null, ballModel = null } = {}) {
  if (STAGE) return getLiveMinifigs();
  const reason = disabledReason(factory);
  if (reason) {
    console.info(`[liveMinifig] off (${reason}): keeping the portrait photos`);
    return null;
  }
  try {
    STAGE = new MinifigStage({ factory, audio, ballModel, forced: reason === null && forcedOn() });
  } catch (err) {
    console.info('[liveMinifig] WebGL stage unavailable, keeping the portrait photos:', err?.message || err);
    STAGE = null;
    return null;
  }
  try {
    const q = new URLSearchParams(window.location.search);
    if (import.meta.env.DEV || q.has('debug')) window.__liveMinifigs = STAGE;
  } catch {
    /* no window */
  }
  return STAGE;
}

function forcedOn() {
  try {
    return /^(on|1)$/i.test(new URLSearchParams(window.location.search).get('minifigs') || '');
  } catch {
    return false;
  }
}

function disabledReason(factory) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'no DOM';
  if (!factory?.ready) return 'no minifig assets';
  if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return 'old browser';
  let q;
  try {
    q = new URLSearchParams(window.location.search);
  } catch {
    q = new URLSearchParams();
  }
  const flag = (q.get('minifigs') || '').toLowerCase();
  if (flag === 'off' || flag === '0') return '?minifigs=off';
  if (flag === 'on' || flag === '1') return null;
  if ((q.get('postfx') || '').toLowerCase() === 'off') return '?postfx=off';
  const mem = navigator.deviceMemory;
  if (Number.isFinite(mem) && mem > 0 && mem < 2) return 'low memory';
  const cores = navigator.hardwareConcurrency;
  if (Number.isFinite(cores) && cores > 0 && cores <= 2) return 'few CPU cores';
  return null;
}

// ---------------------------------------------------------------------------
// One cached minifig (player + kit) with its idle / juggle / celebration state
// ---------------------------------------------------------------------------
class Entry {
  constructor(stage, key, player, team, kit, hat = '') {
    this.stage = stage;
    this.key = key;
    this.kit = kit;
    this.player = player;
    this.seed = hash01(key);
    const isGkKit = kit === 'gk';
    this.visual = stage.factory.createPlayerVisual({
      id: `lm_${key}`,
      team,
      slot: isGkKit ? 0 : 1,
      isGK: isGkKit,
      playerData: player,
    });
    this.root = this.visual.root;
    this.root.name = `LiveMinifig_${key}`;
    this.hat = hat === 'santa' && this.visual.nodes?.head ? new SantaHat(this.visual.nodes.head, { instant: true }) : null;
    this.created = performance.now();
    this.lastUpdate = 0;
    this.lastUsed = this.created;
    this.clock = this.seed * 20;
    this._ready = false;
    this.baseYaw = 0.22 + (this.seed - 0.5) * 0.2;
    this.state = {
      id: `lm_${key}`,
      team,
      slot: isGkKit ? 0 : 1,
      isGK: isGkKit,
      data: player,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      speed: 0,
      yaw: this.baseYaw,
      animState: 'idle',
    };
    this.celeb = null;
    this.celebIndex = Math.floor(this.seed * ALL_KINDS.length);
    this.juggle = null;
    this.nextJuggle = this.clock + 3 + this.seed * 7;
    this.ball = null;
    this.confetti = null;
    this._P = {};
    this._C = {};
    this._box = new THREE.Box3();
    this._overlay = (v, step) => this._applyOverlay(v, step);
  }

  /** Moving a lot right now (worth a higher frame rate than the calm idle). */
  isBusy() {
    return Boolean(this.celeb || this.juggle || this.visual._fidget || this.confetti?.mesh.visible);
  }

  /** All print textures (face, torso, legs, sleeves) decoded, or waited long enough. */
  isReady(now) {
    if (this._ready) return true;
    let ok = true;
    for (const m of this.visual.ownedMaterials || []) {
      const img = m?.map?.image;
      if (m?.map && !(img && (img.width > 0 || img.videoWidth > 0) && img.complete !== false)) {
        ok = false;
        break;
      }
    }
    if (ok || now - this.created > TEX_TIMEOUT_MS) this._ready = true;
    return this._ready;
  }

  update(now) {
    const dt = this.lastUpdate ? Math.min(Math.max((now - this.lastUpdate) / 1000, 0.001), 0.1) : 1 / 60;
    this.lastUpdate = now;
    this.lastUsed = now;
    const v = this.visual;
    const reduced = prefersReduced();
    this.clock += dt;

    // Slow turn about a 3/4 view; the head / fidgets come from playerMesh's idle animation
    this.state.yaw = this.baseYaw + Math.sin(this.clock * 0.21 + this.seed * 6) * (reduced ? 0.05 : 0.16);

    if (reduced) {
      v._fidget = null;
      v._idleT = 0;
      this.juggle = null;
    } else {
      // GUI cards show off more than players waiting for a kickoff: fidget every few seconds
      if (!v._fidget && Number.isFinite(v._fidgetAt) && v._fidgetAt - v._idleT > 6) {
        v._fidgetAt = v._idleT + 2.5 + Math.random() * 5;
      }
      if (!this.juggle && !this.celeb && this.clock > this.nextJuggle && this.stage.ballTemplate) {
        if (v._fidget) this.nextJuggle = this.clock + 1.2;
        else this._startJuggle();
      }
    }

    v.faceExprOverride = this.celeb ? this._celebFace(this.celeb) : this.juggle ? 'focused' : null;
    v.poseOverride = this.celeb || this.juggle ? this._overlay : null;
    v.sync(this.state, dt, { elapsed: this.clock, match: FAKE_MATCH, yawConvention: 'z_forward' });
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.passRingMesh) v.passRingMesh.visible = false;
    if (v.teamRingMesh) v.teamRingMesh.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
    if (this.ball && !this.juggle) this.ball.visible = false;
    if (this.confetti) this._updateConfetti(dt);
    this.hat?.update(dt);
  }

  celebrate(kind, kinds = ALL_KINDS) {
    // the same minifig shown twice (card + bench slot) gets one celebration, not two
    if (this.celeb && this.celeb.t < 0.15 && !kind) return this.celeb.kind;
    const reduced = prefersReduced();
    let k = kind;
    if (reduced) k = 'subtle';
    else if (!CELEB_DUR[k] || k === 'subtle') {
      k = kinds[this.celebIndex % kinds.length];
      this.celebIndex++;
    }
    this.celeb = { kind: k, t: 0, dur: CELEB_DUR[k] };
    this.juggle = null;
    this.nextJuggle = Math.max(this.nextJuggle, this.clock + 5);
    this.visual._fidget = null;
    if (!reduced && k !== 'flex') this._burstConfetti(k === 'knee' ? 0.45 : 0.25);
    return k;
  }

  /** The face during a celebration: joy, except the pre-match flex (stern, gritted teeth, a roar). */
  _celebFace(c) {
    if (c.kind !== 'flex') return 'joy';
    if (c.t < 0.55) return 'focused';
    if (c.t < 2.15) return 'effort';
    return 'shout';
  }

  // ---- Pose overlay (runs inside visual.sync after the procedural idle pose) ----
  _applyOverlay(v, step) {
    const P = this._P;
    P.legL = v.curLegL;
    P.legR = v.curLegR;
    P.armL = v.curArmL;
    P.armR = v.curArmR;
    P.sprL = v.curArmSpreadL;
    P.sprR = v.curArmSpreadR;
    P.lift = v.bodyPivot.position.y;
    P.pitch = v.curBodyPitch;
    P.roll = v.curBodyRoll;
    P.head = v.curHeadYaw;
    let spin = 0;
    let lockW = 0;
    let elbL = 0; // left elbow bend of a celebration (the badge kiss), on top of the idle pose

    if (this.juggle) this._juggle(P, step);
    if (this.celeb) {
      const c = this.celeb;
      c.t += step;
      if (c.t >= c.dur) {
        this.celeb = null;
      } else {
        const C = this._C;
        for (const k of POSE) C[k] = P[k];
        C.elbL = 0;
        const r = this._celebPose(C, c.kind, c.t, c.dur);
        const w = smoothstep(0, 0.16, c.t) * (1 - smoothstep(c.dur - 0.32, c.dur, c.t));
        for (const k of POSE) P[k] += (C[k] - P[k]) * w;
        elbL = C.elbL * w;
        spin = r.spin;
        lockW = r.lock * w;
      }
    }

    const sign = v.limbSwingSign || 1;
    const n = v.nodes || {};
    if (n.legL) n.legL.rotation.x = P.legL * sign;
    if (n.legR) n.legR.rotation.x = P.legR * sign;
    if (n.armL) {
      n.armL.rotation.x = P.armL * sign;
      n.armL.rotation.z = P.sprL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = P.armR * sign;
      n.armR.rotation.z = P.sprR * sign;
    }
    if (n.elbowL && (elbL > 0 || this._elbBent)) {
      n.elbowL.rotation.set(-elbL, 0, -0.16 * Math.min(1, elbL));
      this._elbBent = elbL > 0;
    }
    if (n.head) n.head.rotation.y = P.head;
    v.bodyPivot.position.y = P.lift;
    v.bodyPivot.rotation.x = P.pitch;
    v.bodyPivot.rotation.z = P.roll;
    v.bodyPivot.rotation.y = spin;

    if (lockW > 0.001 && n.legL && n.legR) {
      // kneeling: drop the body until the folded legs rest on the ground
      v.root.updateMatrixWorld(true);
      const box = this._box.makeEmpty();
      box.expandByObject(n.legL, true);
      box.expandByObject(n.legR, true);
      if (Number.isFinite(box.min.y)) v.bodyPivot.position.y -= box.min.y * lockW;
    }
    const lift = Math.max(0, v.bodyPivot.position.y);
    v.shadowMesh?.scale.set(1 + lift * 0.25, 1 + lift * 0.25, 1);
    if (v.shadowMat) v.shadowMat.opacity = 0.42 / (1 + lift * 0.55);
  }

  /** Writes the celebration pose into C (pre-filled with the idle pose); returns { spin, lock }. */
  _celebPose(C, kind, t, dur) {
    let spin = 0;
    let lock = 0;
    if (kind === 'jump') {
      // crouch, leap with both fists up, then fist pumps on little hops
      if (t < 0.24) {
        const k = smoothstep(0, 0.24, t);
        C.pitch = 0.2 * k;
        C.armL = 0.55 * k;
        C.armR = 0.55 * k;
        C.sprL = 0.25;
        C.sprR = -0.25;
        C.legL = -0.15 * k;
        C.legR = 0.15 * k;
      } else if (t < 0.84) {
        const u = (t - 0.24) / 0.6;
        C.lift = Math.sin(u * Math.PI) * 0.72;
        C.armL = -2.95;
        C.armR = -2.95;
        C.sprL = 0.3;
        C.sprR = -0.3;
        C.legL = -0.4 * Math.sin(u * Math.PI);
        C.legR = 0.3 * Math.sin(u * Math.PI);
        C.pitch = -0.12;
        C.head = 0;
      } else {
        const u = t - 0.84;
        const beat = Math.sin(u * 9);
        C.lift = Math.abs(Math.sin(u * 9)) * 0.16;
        C.armR = -2.55 - 0.4 * Math.max(0, beat);
        C.sprR = -0.18;
        C.armL = -0.85 + 0.25 * beat;
        C.sprL = 0.42;
        C.pitch = -0.06;
        C.head = Math.sin(u * 4) * 0.3;
        C.legL = 0;
        C.legR = 0;
      }
    } else if (kind === 'plane') {
      // arms straight out, banking, one full lap on the spot (the back shows the name and number)
      const turnEnd = dur - 0.4;
      const u = clamp01((t - 0.12) / (turnEnd - 0.12));
      spin = Math.PI * 2 * (u * u * (3 - 2 * u));
      const s = Math.sin(t * 13);
      C.armL = -0.05;
      C.armR = -0.05;
      C.sprL = 1.52;
      C.sprR = -1.52;
      C.roll = Math.sin(t * 4.6) * 0.34;
      C.pitch = 0.14;
      C.legL = s * 0.5;
      C.legR = -s * 0.5;
      C.lift = Math.abs(s) * 0.07;
      C.head = -C.roll * 0.6;
    } else if (kind === 'knee') {
      // drop onto the knees, lean back and roar with both fists to the sky
      const drop = smoothstep(0.05, 0.4, t);
      const pump = Math.sin(t * 9) * 0.16;
      C.pitch = -0.28 * drop;
      C.lift = 0;
      C.legL = (1.57 - C.pitch) * drop;
      C.legR = C.legL;
      C.armL = -2.85 + pump;
      C.armR = -2.85 - pump;
      C.sprL = 0.42;
      C.sprR = -0.42;
      C.roll = 0;
      C.head = Math.sin(t * 3.2) * 0.2;
      lock = drop;
    } else if (kind === 'kiss') {
      // hand on the crest, two kisses with a bow, then both arms up with a hop
      C.legL = 0;
      C.legR = 0;
      C.roll = 0;
      if (t < 1.4) {
        const k = Math.max(
          smoothstep(0.3, 0.52, t) * (1 - smoothstep(0.68, 0.86, t)),
          smoothstep(0.9, 1.1, t) * (1 - smoothstep(1.22, 1.4, t))
        );
        // the crest is on the LEFT chest: the left hand across onto it, up to the mouth for each kiss
        // (same pose as the match celebration, scene/celebrations.js kiss)
        C.armL = -1.05 - 0.45 * k;
        C.sprL = -0.85;
        C.elbL = 0.5 + 0.6 * k;
        C.armR = 0.04;
        C.sprR = -0.1;
        C.pitch = 0.04 + 0.16 * k;
        C.lift = 0;
        C.head = 0.32 * k;
      } else {
        const hop = Math.max(0, Math.sin(((t - 1.4) * Math.PI) / 0.55));
        C.armL = -2.95;
        C.armR = -2.95;
        C.sprL = 0.16;
        C.sprR = -0.16;
        C.pitch = -0.12;
        C.lift = hop * 0.34;
        C.head = 0;
      }
    } else if (kind === 'flex') {
      // the stare-down before kickoff: lean in with a stern look, then flex (arms out and up, trembling
      // with effort, chest out), two chest thumps, and a roar leaning in with the arms back
      C.legL = 0;
      C.legR = 0;
      C.roll = 0;
      if (t < 0.55) {
        const k = smoothstep(0, 0.45, t);
        C.pitch = 0.16 * k;
        C.armL = 0.3 * k;
        C.armR = 0.3 * k;
        C.sprL = 0.18;
        C.sprR = -0.18;
        C.head = 0;
      } else if (t < 1.6) {
        const k = smoothstep(0.55, 0.8, t);
        const shake = Math.sin(t * 38) * 0.035 * k;
        const pump = Math.max(0, Math.sin((t - 0.55) * 7.5)) * 0.18;
        C.armL = -1.35 * k - pump;
        C.armR = -1.35 * k - pump;
        C.sprL = 0.2 + 1.2 * k + shake;
        C.sprR = -0.2 - 1.2 * k - shake;
        C.pitch = -0.14 * k;
        C.roll = shake * 0.6;
        C.lift = pump * 0.12;
        C.head = 0;
      } else if (t < 2.15) {
        const u = t - 1.6;
        const thump = Math.max(0, Math.sin(u * 11.4)) ** 2;
        C.armR = -1.0 - 0.35 * thump;
        C.sprR = 1.05;
        C.armL = -1.0 - 0.35 * Math.max(0, Math.sin(u * 11.4 + Math.PI)) ** 2;
        C.sprL = -1.05;
        C.pitch = -0.1 + 0.06 * thump;
        C.head = 0;
      } else {
        const k = smoothstep(2.15, 2.4, t);
        const roar = Math.sin((t - 2.15) * 16) * 0.03;
        C.pitch = 0.24 * k;
        C.armL = 0.55 * k;
        C.armR = 0.55 * k;
        C.sprL = 0.55 * k + roar;
        C.sprR = -0.55 * k - roar;
        C.lift = Math.max(0, Math.sin((t - 2.15) * 5)) * 0.08;
        C.head = 0;
      }
    } else {
      // reduced motion: arms up, no jump, no spin
      C.armL = -2.6;
      C.armR = -2.6;
      C.sprL = 0.3;
      C.sprR = -0.3;
      C.head = 0;
    }
    return { spin, lock };
  }

  // ---- Keepy-uppies ----
  _startJuggle() {
    if (!this.ball) {
      this.ball = this.stage.makeBall();
      this.visual.yawGroup.add(this.ball);
    }
    this.juggle = { t: 0 };
    this.nextJuggle = this.clock + 9 + Math.random() * 10;
    this.visual._fidget = null;
  }

  _juggle(P, step) {
    const J = this.juggle;
    J.t += step;
    const t = J.t;
    const { contacts, end, top, contactY, apex, z } = JUGGLE;
    if (t >= end) {
      this.juggle = null;
      if (this.ball) this.ball.visible = false;
      return;
    }
    const foot = (i) => (i % 2 === 0 ? -0.24 : 0.24); // right foot (-X) first
    let y;
    let x;
    const last = contacts.length - 1;
    if (t < contacts[0]) {
      const u = t / contacts[0];
      y = top - (top - contactY) * u * u;
      x = foot(0);
    } else if (t < contacts[last]) {
      let i = 0;
      while (t >= contacts[i + 1]) i++;
      const u = (t - contacts[i]) / (contacts[i + 1] - contacts[i]);
      y = contactY + 4 * (apex - contactY) * u * (1 - u);
      x = foot(i) + (foot(i + 1) - foot(i)) * u;
    } else {
      const s = t - contacts[last];
      y = contactY + 9 * s;
      x = foot(last);
    }
    const ball = this.ball;
    if (ball) {
      ball.visible = true;
      ball.position.set(x, y, z);
      ball.rotation.x += step * 9;
    }
    const w = smoothstep(0, 0.3, t) * (1 - smoothstep(end - 0.35, end, t));
    let kickR = 0;
    let kickL = 0;
    contacts.forEach((c, i) => {
      const k = 0.85 * bump(t, c - 0.02, 0.1);
      if (i % 2 === 0) kickR += k;
      else kickL += k;
    });
    P.legR += (-kickR - P.legR) * w;
    P.legL += (-kickL - P.legL) * w;
    P.sprL += (0.38 - P.sprL) * w;
    P.sprR += (-0.38 - P.sprR) * w;
    P.armL += (-0.35 - P.armL) * w;
    P.armR += (-0.35 - P.armR) * w;
    P.pitch += 0.06 * w;
    P.head += (x * 0.6 - P.head) * w;
  }

  // ---- Brick confetti ----
  _burstConfetti(delay) {
    if (!this.confetti) {
      const mesh = new THREE.InstancedMesh(this.stage.brickGeo, this.stage.brickMat, CONFETTI_N);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      const col = new THREE.Color();
      for (let i = 0; i < CONFETTI_N; i++) mesh.setColorAt(i, col.setHex(BRICK_COLORS[i % BRICK_COLORS.length]));
      this.root.add(mesh);
      this.confetti = {
        mesh,
        parts: Array.from({ length: CONFETTI_N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0 })),
        delay: 0,
        m: new THREE.Matrix4(),
        q: new THREE.Quaternion(),
        s: new THREE.Vector3(1, 1, 1),
      };
    }
    const cf = this.confetti;
    cf.delay = delay;
    for (const p of cf.parts) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 1.6;
      p.p.set((Math.random() - 0.5) * 0.4, 2.35 + Math.random() * 0.3, 0.15 + Math.random() * 0.2);
      p.v.set(Math.cos(a) * sp, 3.4 + Math.random() * 2.6, Math.sin(a) * sp * 0.5 + 0.6);
      p.r.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      p.life = 1.25 + Math.random() * 0.4;
    }
    cf.mesh.visible = false;
  }

  _updateConfetti(dt) {
    const cf = this.confetti;
    if (cf.delay > 0) {
      cf.delay -= dt;
      return;
    }
    let any = false;
    for (let i = 0; i < CONFETTI_N; i++) {
      const p = cf.parts[i];
      if (p.life > 0) {
        any = true;
        p.life -= dt;
        p.v.y -= 9.5 * dt;
        p.p.addScaledVector(p.v, dt);
        p.r.x += p.w.x * dt;
        p.r.y += p.w.y * dt;
        p.r.z += p.w.z * dt;
      }
      const sc = p.life > 0 ? Math.min(1, p.life * 3) : 0;
      cf.s.setScalar(sc);
      cf.q.setFromEuler(p.r);
      cf.m.compose(p.p, cf.q, cf.s);
      cf.mesh.setMatrixAt(i, cf.m);
    }
    cf.mesh.instanceMatrix.needsUpdate = true;
    cf.mesh.visible = any;
  }

  dispose() {
    this.hat?.remove();
    this.hat = null;
    this.visual.poseOverride = null;
    this.root.parent?.remove(this.root);
    if (this.confetti) this.confetti.mesh.dispose?.();
    this.visual.dispose();
  }
}

// ---------------------------------------------------------------------------
// One card / slot / HUD box showing a minifig
// ---------------------------------------------------------------------------
class Mount {
  constructor(stage, target, opts) {
    this.stage = stage;
    this.isImg = target.tagName === 'IMG';
    this.img = this.isImg ? target : null;
    this.host = this.isImg ? target.parentElement || target : target;
    this.framing = FRAMING[opts.framing] ? opts.framing : 'full';
    // fps while the minifig moves a lot (fidget, keepy-uppies, celebration); calm idle runs at
    // idleFps. 0 = every frame.
    this.fps = Number.isFinite(opts.fps) ? Math.max(0, opts.fps) : 30;
    this.idleFps = this.fps === 0 ? 0 : Number.isFinite(opts.idleFps) ? Math.max(1, opts.idleFps) : Math.min(this.fps, 12);
    this.sound = opts.sound !== false;
    this.hat = opts.hat === 'santa' ? 'santa' : '';
    this.kitVariant = opts.kitVariant || '';
    this.yaw = Number.isFinite(opts.yaw) ? opts.yaw : 0;
    this.maxTile = Number.isFinite(opts.maxTile) && opts.maxTile > 0 ? Math.round(opts.maxTile) : MAX_TILE;
    this.entry = null;
    this.pending = null; // { key, player, team, kit } waiting to become this.entry
    this.visible = false;
    this.live = false;
    this.hasFrame = false;
    this.acc = Math.random() * (this.fps > 0 ? 1000 / this.fps : 0); // stagger the grid
    this.camLift = 0;
    this.pxW = 0;
    this.pxH = 0;
    this.destroyed = false;

    const c = document.createElement('canvas');
    const cls = this.isImg ? String(target.className || '').replace(/\blm-replaced\b/g, '').trim() : '';
    c.className = `lm-canvas lm-${this.framing}${cls ? ` ${cls}` : ''}`;
    c.width = 1;
    c.height = 1;
    if (opts.label) {
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', opts.label);
    } else {
      c.setAttribute('aria-hidden', 'true');
    }
    if (opts.clickable) {
      c.classList.add('is-clickable');
      this._onClick = (e) => {
        e.stopPropagation();
        this.celebrate();
        opts.onClick?.(e);
      };
      c.addEventListener('click', this._onClick);
    }
    if (this.isImg) target.after(c);
    else target.appendChild(c);
    this.canvas = c;
    this.ctx = c.getContext('2d', { willReadFrequently: false }); // (the 3D tile every frame: GPU, canvasKeep.js)
  }

  setPlayer(player, team = 'red', { isGK } = {}) {
    if (this.destroyed || !player) return this;
    const gk = isGK ?? isGkPlayer(player);
    const kit = kitKeyOf(player, team, gk, this.kitVariant);
    // the factory reads the kit from the player data (scene/playerMesh.js bakedKitOf)
    if (kit === 'black' && player.kitVariant !== 'black') player = { ...player, kitVariant: 'black' };
    const key = `${playerKeyOf(player)}|${kit}${this.hat ? `|${this.hat}` : ''}`;
    if (this.entry?.key === key) {
      this.pending = null;
      return this;
    }
    this.pending = { key, player, team: team === 'blue' ? 'blue' : 'red', kit, hat: this.hat };
    // cached and ready: switch right away (no flash of the photo)
    const cached = this.stage.entries.get(key);
    if (cached && cached.isReady(performance.now())) this._resolve();
    this.stage.wake();
    return this;
  }

  /** Pick up the pending player once its visual exists and its textures are in. */
  _resolve() {
    const p = this.pending;
    if (!p) return;
    const e = this.stage.getEntry(p.key, p.player, p.team, p.kit, p.hat);
    if (!e) return;
    if (!this.entry || !this.live || e.isReady(performance.now())) {
      this.entry = e;
      this.pending = null;
      if (this._queuedCeleb !== undefined) {
        const k = this._queuedCeleb;
        this._queuedCeleb = undefined;
        this._celebrateNow(k, this._queuedSound);
      }
    }
  }

  celebrate(kind, { sound } = {}) {
    if (this.destroyed) return null;
    const withSound = sound ?? this.sound;
    if (this.pending || !this.entry) {
      this._queuedCeleb = kind ?? null;
      this._queuedSound = withSound;
      this.stage.wake();
      return null;
    }
    return this._celebrateNow(kind, withSound);
  }

  _celebrateNow(kind, withSound) {
    const k = this.entry.celebrate(kind ?? undefined, FRAMING[this.framing].kinds);
    if (withSound && k !== 'subtle') this.stage.playSound();
    this.stage.wake();
    return k;
  }

  _setLive(on) {
    if (this.live === on) return;
    this.live = on;
    this.canvas.classList.toggle('is-live', on);
    this.img?.classList.toggle('lm-replaced', on);
    this.host?.classList?.toggle('has-live-minifig', on);
  }

  destroy() {
    if (this.destroyed) return;
    this.stage._drop(this);
    this.canvas.remove();
  }
}

// ---------------------------------------------------------------------------
// The shared renderer
// ---------------------------------------------------------------------------
class MinifigStage {
  constructor({ factory, audio, ballModel, forced = false }) {
    this.factory = factory;
    this.audio = audio;
    this.disabled = false;
    this.entries = new Map();
    this.mounts = [];
    this.byObserved = new Map(); // observed element -> Set<Mount>
    this.fpsScale = 1;
    this.compiled = false;
    this._compiling = false;
    this._raf = 0;
    this._lastNow = 0;
    this._due = [];
    this._statsWin = { t0: performance.now(), frames: 0, draws: 0, ms: 0 };
    this._stats = { fps: 0, drawsPerSec: 0, avgMs: 0 };
    this._slowFor = 0;
    this._graceUntil = 0;
    this._lastSound = 0;
    this.forced = Boolean(forced);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = false;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    this.atlasW = ATLAS_MIN;
    this.atlasH = ATLAS_MIN;
    renderer.setSize(this.atlasW, this.atlasH, false);
    this.renderer = renderer;
    this.glCanvas = renderer.domElement;
    this.glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.disable('WebGL context lost');
    });

    // Studio light with the night-stadium accents: warm key, cool fill, red + blue rims
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe6ecff, 0x1b2645, 1.3));
    const key = new THREE.DirectionalLight(0xfff3e2, 2.7);
    key.position.set(2.4, 4.6, 6.2);
    const fill = new THREE.DirectionalLight(0xdce6ff, 0.65);
    fill.position.set(-4.5, 1.6, 4);
    const rimRed = new THREE.DirectionalLight(0xff2b3d, 1.7);
    rimRed.position.set(-5, 3.2, -4.2);
    const rimBlue = new THREE.DirectionalLight(0x6d98ff, 1.35);
    rimBlue.position.set(5, 3.6, -4.2);
    scene.add(key, fill, rimRed, rimBlue);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(FOV, 0.8, 0.5, 60);

    this.brickGeo = new THREE.BoxGeometry(0.17, 0.1, 0.17);
    this.brickMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.02 });
    this.ballTemplate = ballModel || null;
    if (!this.ballTemplate) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.44, 20, 14), new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.4 }));
      this.ballTemplate = m;
    }

    this._tick = this._tick.bind(this);
    this.io = new IntersectionObserver((records) => this._onIntersect(records), { rootMargin: '0px' });
    this.ro = new ResizeObserver((records) => this._onResize(records));
  }

  // ---- public ----
  mount(target, opts = {}) {
    if (this.disabled || !target?.isConnected && !target?.parentElement) return null;
    const reused = this._reuseReleased(target, opts);
    if (reused) return reused;
    const m = new Mount(this, target, opts);
    this.mounts.push(m);
    this._observe(m);
    this.ro.observe(m.canvas);
    if (opts.player) m.setPlayer(opts.player, opts.team || 'red', { isGK: opts.isGK });
    this._adoptSnapshot(m);
    this.wake();
    return m;
  }

  stats() {
    let visible = 0;
    let live = 0;
    for (const m of this.mounts) {
      if (m.visible) visible++;
      if (m.live) live++;
    }
    return {
      enabled: !this.disabled,
      mounts: this.mounts.length,
      visible,
      live,
      entries: this.entries.size,
      fpsScale: this.fpsScale,
      atlas: `${this.atlasW}x${this.atlasH}`,
      calls: this.renderer?.info?.render?.calls ?? 0,
      ...this._stats,
    };
  }

  /** Turn live minifigs off for good and give every card its photo back. */
  disable(reason = '') {
    if (this.disabled) return;
    this.disabled = true;
    console.info(`[liveMinifig] off${reason ? ` (${reason})` : ''}: back to the portrait photos`);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    for (const m of [...this.mounts]) m.destroy();
    this.io.disconnect();
    this.ro.disconnect();
    for (const e of this.entries.values()) e.dispose();
    this.entries.clear();
    try {
      this.renderer.dispose();
    } catch {
      /* already gone */
    }
  }

  wake() {
    if (!this._raf && !this.disabled) this._raf = requestAnimationFrame(this._tick);
  }

  playSound() {
    const now = performance.now();
    if (now - this._lastSound < 250) return;
    this._lastSound = now;
    try {
      this.audio?.playBrickCrunch?.(0.32); // respects mute
    } catch {
      /* cosmetic */
    }
  }

  makeBall() {
    const g = new THREE.Group();
    const b = this.ballTemplate.clone(true);
    g.add(b);
    g.scale.setScalar(0.74);
    g.visible = false;
    return g;
  }

  getEntry(key, player, team, kit, hat = '') {
    let e = this.entries.get(key);
    if (!e) {
      try {
        e = new Entry(this, key, player, team, kit, hat);
      } catch (err) {
        console.info('[liveMinifig] could not build a minifig:', err?.message || err);
        return null;
      }
      this.entries.set(key, e);
      this._graceUntil = performance.now() + 2500;
      if (!this.compiled) this._warmUp(e);
      this._evict();
    }
    e.lastUsed = performance.now();
    return e;
  }

  // ---- internals ----
  _observe(m) {
    const el = m.host || m.canvas;
    m.observed = el;
    let set = this.byObserved.get(el);
    if (!set) {
      set = new Set();
      this.byObserved.set(el, set);
      this.io.observe(el);
    }
    set.add(m);
  }

  _unobserve(m) {
    const set = this.byObserved.get(m.observed);
    if (!set) return;
    set.delete(m);
    if (set.size === 0) {
      this.byObserved.delete(m.observed);
      this.io.unobserve(m.observed);
    }
  }

  /**
   * The draft rebuilds its markup on every click. A canvas released by that re-render (same
   * player, kit and framing) moves into the new card as it is: its pixels, size and the running
   * celebration carry over, so the card never shows a blank or a fresh frame.
   */
  _reuseReleased(target, opts) {
    if (!opts.player || target.tagName !== 'IMG') return null;
    const framing = FRAMING[opts.framing] ? opts.framing : 'full';
    const gk = opts.isGK ?? isGkPlayer(opts.player);
    const key = `${playerKeyOf(opts.player)}|${kitKeyOf(opts.player, opts.team, gk, opts.kitVariant)}${opts.hat === 'santa' ? '|santa' : ''}`;
    const m = this.mounts.find(
      (o) =>
        !o.destroyed &&
        o.isImg &&
        !o.canvas.isConnected &&
        o.framing === framing &&
        Boolean(o._onClick) === Boolean(opts.clickable) &&
        (o.pending?.key ?? o.entry?.key) === key
    );
    if (!m) return null;
    this._unobserve(m);
    m.img = target;
    m.host = target.parentElement || target;
    m._orphanAt = null;
    target.after(m.canvas);
    if (opts.label) m.canvas.setAttribute('aria-label', opts.label);
    if (m.live) {
      target.classList.add('lm-replaced');
      m.host.classList?.add('has-live-minifig');
    }
    this._observe(m);
    this.wake();
    return m;
  }

  _drop(m) {
    if (m.destroyed) return;
    m.destroyed = true;
    const i = this.mounts.indexOf(m);
    if (i >= 0) this.mounts.splice(i, 1);
    this._unobserve(m);
    this.ro.unobserve(m.canvas);
    if (m._onClick) m.canvas.removeEventListener('click', m._onClick);
    if (m.canvas.isConnected) {
      m.img?.classList.remove('lm-replaced');
      m.host?.classList?.remove('has-live-minifig');
    }
  }

  _onIntersect(records) {
    for (const r of records) {
      const set = this.byObserved.get(r.target);
      if (!set) continue;
      for (const m of set) m.visible = r.isIntersecting;
    }
    this.wake();
  }

  _onResize(records) {
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    for (const r of records) {
      const m = this.mounts.find((x) => x.canvas === r.target);
      if (!m) continue;
      const box = r.contentRect;
      // one scale for both sides (capping them separately would stretch a big box)
      const s = Math.min(dpr, m.maxTile / Math.max(1, box.width, box.height));
      m.pxW = Math.max(0, Math.round(box.width * s));
      m.pxH = Math.max(0, Math.round(box.height * s));
      if (m.pxW > 0 && m.pxH > 0 && (m.canvas.width !== m.pxW || m.canvas.height !== m.pxH)) {
        // resizing clears the canvas: carry the last frame over (scaled) until the next render
        const keep = m.hasFrame && m.canvas.width > 1 ? this._scratchCopy(m.canvas) : null;
        m.canvas.width = m.pxW;
        m.canvas.height = m.pxH;
        if (keep) m.ctx.drawImage(keep, 0, 0, keep.width, keep.height, 0, 0, m.pxW, m.pxH);
        else m.hasFrame = false;
        m.acc = 1e6; // redraw on the next frame
      }
    }
    this.wake();
  }

  /** Draft re-renders its markup on every click: reuse the old canvas pixels so nothing flashes. */
  _adoptSnapshot(m) {
    if (!m.entry && m.pending) m._resolve();
    if (!m.entry || !m.entry._ready) return;
    const old = this.mounts.find(
      (o) => o !== m && !o.canvas.isConnected && o.hasFrame && o.entry === m.entry && o.framing === m.framing
    );
    if (!old) return;
    try {
      // size the new canvas from its layout box right away (ResizeObserver fires later);
      // client sizes ignore transforms (the pick 'punch' scales the card)
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      const s = Math.min(dpr, m.maxTile / Math.max(1, m.canvas.clientWidth, m.canvas.clientHeight));
      const w = Math.round(m.canvas.clientWidth * s) || old.canvas.width;
      const h = Math.round(m.canvas.clientHeight * s) || old.canvas.height;
      m.canvas.width = w;
      m.canvas.height = h;
      m.pxW = w;
      m.pxH = h;
      m.ctx.drawImage(old.canvas, 0, 0, w, h);
      m.hasFrame = true;
      m.camLift = old.camLift;
      m._setLive(true);
    } catch {
      /* first real frame will draw it */
    }
    old.destroy();
  }

  _scratchCopy(src) {
    const c = this._scratch || (this._scratch = document.createElement('canvas'));
    c.width = src.width;
    c.height = src.height;
    const x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(src, 0, 0);
    return c;
  }

  _warmUp(e) {
    if (this._compiling) return;
    this._compiling = true;
    this._warmUpEntry = e;
    const extras = [];
    const ball = this.makeBall();
    ball.visible = true;
    extras.push(ball);
    const bricks = new THREE.InstancedMesh(this.brickGeo, this.brickMat, 1);
    bricks.setColorAt(0, new THREE.Color(0xffffff));
    extras.push(bricks);
    this.scene.add(e.root, ...extras);
    const done = () => {
      this._warmUpEntry = null;
      this.compiled = true;
      bricks.dispose();
      if (this._pendingPurge) {
        this._pendingPurge = false;
        this.purgeUnused();
      }
      this.wake();
    };
    try {
      const p = this.renderer.compileAsync ? this.renderer.compileAsync(this.scene, this.camera) : null;
      if (p?.then) p.then(done, done);
      else {
        this.renderer.compile(this.scene, this.camera);
        done();
      }
    } catch {
      done();
    }
    this.scene.remove(e.root, ...extras);
  }

  _evict() {
    if (this.entries.size <= MAX_ENTRIES) return;
    const used = new Set();
    if (this._warmUpEntry) used.add(this._warmUpEntry);
    for (const m of this.mounts) {
      if (m.entry) used.add(m.entry);
      if (m.pending) used.add(this.entries.get(m.pending.key));
    }
    const victims = [...this.entries.values()].filter((e) => !used.has(e)).sort((a, b) => a.lastUsed - b.lastUsed);
    while (this.entries.size > MAX_ENTRIES && victims.length) {
      const e = victims.shift();
      this.entries.delete(e.key);
      e.dispose();
    }
  }

  /** Immediately release all cached 3D minifig entries not currently mounted (frees VRAM on screen transitions). */
  purgeUnused() {
    if (this.disabled) return;
    const used = new Set();
    if (this._warmUpEntry) {
      used.add(this._warmUpEntry);
      this._pendingPurge = true;
    }
    for (const m of this.mounts) {
      if (m.destroyed) continue;
      if (m.entry) used.add(m.entry);
      if (m.pending) {
        const pe = this.entries.get(m.pending.key);
        if (pe) used.add(pe);
      }
    }
    for (const [key, e] of this.entries) {
      if (used.has(e)) continue;
      this.entries.delete(key);
      e.dispose();
    }
    // Shrink oversized atlas back down once big grids (draft / Twierdza) close
    if (this.mounts.length <= 2 && (this.atlasW > ATLAS_MIN || this.atlasH > ATLAS_MIN)) {
      this.atlasW = ATLAS_MIN;
      this.atlasH = ATLAS_MIN;
      this.renderer.setSize(this.atlasW, this.atlasH, false);
    }
  }

  _tick(now) {
    this._raf = 0;
    if (this.disabled) return;
    const frameMs = this._lastNow ? Math.min(now - this._lastNow, 250) : 16.7;
    this._lastNow = now;
    const t0 = performance.now();
    const due = this._due;
    due.length = 0;
    let anyVisible = false;

    for (let i = this.mounts.length - 1; i >= 0; i--) {
      const m = this.mounts[i];
      if (!m.canvas.isConnected) {
        // released by its owner's re-render; keep it one more frame for _adoptSnapshot
        if (m._orphanAt == null) m._orphanAt = now;
        else if (now - m._orphanAt > 0) this._drop(m);
        continue;
      }
      if (!m.visible) continue;
      anyVisible = true;
      if (m.pending) m._resolve();
      if (!m.entry || m.pxW < 2 || m.pxH < 2) continue;
      if (!m.entry.isReady(now)) continue;
      const busy = m.entry.isBusy();
      const rawFps = busy ? m.fps : m.idleFps;
      // Phones and weak GPUs: the uncapped HUD cards (fps: 0) run at 20 fps while the minifig celebrates and
      // at 8 fps while it only stands there: each frame is a second WebGL render plus a readback into the
      // card's canvas, paid for during the match
      const fps = rawFps === 0 && (IS_MOBILE || isLowEnd()) ? (busy ? 20 : 8) : rawFps;
      const interval = fps > 0 ? 1000 / (fps * this.fpsScale) : 0;
      m.acc += frameMs;
      if (m.hasFrame && m.acc + 0.5 < interval) continue;
      m.acc = interval > 0 ? Math.min(Math.max(m.acc - interval, 0), interval) : 0;
      due.push(m);
    }

    if (due.length && this.compiled) {
      for (const m of due) {
        if (m.entry.lastUpdate !== now) m.entry.update(now);
      }
      // entries can be updated with the same `now` once; mark via lastUpdate
      this._renderTiles(due);
    }

    const ms = performance.now() - t0;
    this._watchdog(ms, due.length);
    if (anyVisible || this.mounts.some((m) => m._orphanAt != null)) this.wake();
  }

  _renderTiles(due) {
    const r = this.renderer;
    // grow the atlas for a big tile (capped)
    let needW = this.atlasW;
    let needH = this.atlasH;
    for (const m of due) {
      needW = Math.max(needW, m.pxW);
      needH = Math.max(needH, m.pxH);
    }
    if (needW !== this.atlasW || needH !== this.atlasH) {
      this.atlasW = Math.min(ATLAS_MAX, needW);
      this.atlasH = Math.min(ATLAS_MAX, needH);
      r.setSize(this.atlasW, this.atlasH, false);
    }
    const W = this.atlasW;
    const H = this.atlasH;
    let batch = [];
    let x = 0;
    let y = 0;
    let rowH = 0;
    const flush = () => {
      if (!batch.length) return;
      r.setScissorTest(false);
      r.clear(true, true, false);
      r.setScissorTest(true);
      for (const tile of batch) this._renderTile(tile, H);
      r.setScissorTest(false);
      for (const tile of batch) {
        const m = tile.m;
        try {
          m.ctx.clearRect(0, 0, m.canvas.width, m.canvas.height);
          m.ctx.drawImage(this.glCanvas, tile.x, tile.y, tile.w, tile.h, 0, 0, m.canvas.width, m.canvas.height);
          m.hasFrame = true;
          m._setLive(true);
        } catch {
          /* canvas went away mid-frame */
        }
      }
      batch = [];
      x = 0;
      y = 0;
      rowH = 0;
    };
    for (const m of due) {
      const w = Math.min(m.pxW, W);
      const h = Math.min(m.pxH, H);
      if (x + w > W) {
        x = 0;
        y += rowH;
        rowH = 0;
      }
      if (y + h > H) flush();
      batch.push({ m, x, y, w, h });
      x += w;
      rowH = Math.max(rowH, h);
    }
    flush();
  }

  _renderTile(tile, atlasH) {
    const { m, x, y, w, h } = tile;
    const e = m.entry;
    const aspect = w / h;
    const F = FRAMING[m.framing === 'full' && aspect >= 1.3 ? 'half' : m.framing];
    const v = e.visual;
    const lift = v.bodyPivot.position.y;
    m.camLift += (lift - m.camLift) * 0.35;
    const halfV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const spanH = F.top - F.bottom;
    const dist = Math.max(spanH / 2 / halfV, F.minWidth / 2 / (halfV * aspect));
    const lookY = (F.top + F.bottom) / 2 + m.camLift * F.follow;
    const cam = this.camera;
    cam.aspect = aspect;
    cam.position.set(0, lookY + F.rise, dist);
    cam.lookAt(0, lookY, 0);
    cam.updateProjectionMatrix();
    if (v.shadowMesh) v.shadowMesh.visible = F.shadow;

    this.renderer.setViewport(x, atlasH - y - h, w, h);
    this.renderer.setScissor(x, atlasH - y - h, w, h);
    const yaw0 = e.root.rotation.y;
    if (m.yaw) e.root.rotation.y = yaw0 + m.yaw;
    this.scene.add(e.root);
    this.renderer.render(this.scene, cam);
    this.scene.remove(e.root);
    e.root.rotation.y = yaw0;
  }

  _watchdog(ms, draws) {
    const s = this._statsWin;
    s.frames++;
    s.draws += draws;
    s.ms += ms;
    const now = performance.now();
    const span = now - s.t0;
    if (span < 1000) return;
    const avgMs = s.ms / Math.max(1, s.frames);
    const share = s.ms / span; // fraction of the main thread spent on minifigs
    this._stats = {
      fps: +((s.frames * 1000) / span).toFixed(1),
      drawsPerSec: +((s.draws * 1000) / span).toFixed(1),
      avgMs: +avgMs.toFixed(2),
      cpuShare: +share.toFixed(3),
    };
    s.t0 = now;
    s.frames = 0;
    s.draws = 0;
    s.ms = 0;
    // Slow device: halve the grid rate, then give up and show the photos (?minifigs=on never
    // gives up). New minifigs upload textures / build visuals: no verdict right after that.
    if (now < this._graceUntil) return;
    if (share > 0.22) this._slowFor++;
    else this._slowFor = Math.max(0, this._slowFor - 1);
    if (this._slowFor >= 3) {
      this._slowFor = 0;
      if (this.fpsScale > 0.3) {
        this.fpsScale *= 0.5;
        console.info(`[liveMinifig] slow (${Math.round(share * 100)}% of the frame time): minifig rate x${this.fpsScale}`);
      } else if (!this.forced) {
        this.disable(`too slow, ${Math.round(share * 100)}% of the frame time`);
      }
    }
  }
}
