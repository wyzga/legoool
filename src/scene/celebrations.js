// Goal celebrations ("cieszynki"): after a goal the camera drops to a low, close shot of the
// scorer, who runs off and performs one of three minifig-friendly celebrations while his
// outfield teammates run in and jump around him. Then the engine kicks off as usual.
//
// - The human side (the team of the controlled player) picks the celebration in a short window:
//   keyboard S / D / A, gamepad A / B / X (Cross / Circle / Square), touch: the three prompt
//   buttons (or the touch layer's Podanie / Strzał / Lob buttons, which queue the same actions).
//   No pick within CHOICE_WINDOW, or an AI goal -> random celebration.
// - Skip: Esc / P / Start (main.js routes the pause request here while a goal sequence runs),
//   a tap / click on the screen, or the pass button once the celebration is playing.
//
// Hooks used (all small and optional): MatchEngine.setGoalPhaseRemaining(sec) stretches / cuts
// the 'goal' phase, StadiumCameraController.setShotProvider(fn) frames the close-up and
// LegoPlayerVisual.poseOverride(visual, dt) lets this module pose the minifigs after their
// procedural animation. Minifig rules: only hips, shoulders, neck (yaw) and wrists rotate;
// whole-body translate / rotate via the visual's root / yaw group / body pivot.
//
// Public API (touch layer / tests):
//   celebrations.trigger(index)        0 = Ślizg na kolanach, 1 = Samolot, 2 = Całus herbu
//   celebrations.skip()                end the goal sequence now (straight to kickoff)
//   celebrations.getStatus()           { active, choosing, humanTeam, celebration, t }
//   CELEBRATIONS                       ids / names / key / pad bindings for labels

import * as THREE from 'three';
import '../ui/celebrations.css';
import { keyCap, padGlyph, escapeHtml } from '../ui/playerHelpers.js';
import { attackDir, oppGoalX } from '../game/sides.js';
import { isRivalGoalSilence } from '../game/rivalGoalSilence.js';
import { SantaHat, wantsSantaHat } from './santaHat.js';
import { t } from '../i18n.js';

// Świąteczne cieszynki (scene/santaHat.js): the hat pops on once the camera has found the scorer
const SANTA_HAT_AT = 0.85;

export const CELEBRATIONS = Object.freeze([
  Object.freeze({ id: 'slide', name: t('Ślizg na kolanach'), key: 'S', pad: 'a', action: 'passPressed', duration: 4.5 }),
  Object.freeze({ id: 'plane', name: t('Samolot'), key: 'D', pad: 'x', action: 'shootPressed', duration: 4.6 }),
  Object.freeze({ id: 'kiss', name: t('Całus herbu'), key: 'A', pad: 'b', action: 'lobPressed', duration: 4.8 }),
]);

const TIMING = Object.freeze({
  CHOICE_WINDOW: 3.0, // human pick window (s) from the goal
  AI_PICK_AT: 0.5, // AI goals / no input: run off for a moment, then celebrate
  CAMERA_HOLD: 0.3, // keep the net-bulge goal shot this long before swooping to the scorer
  TEAMMATES_AT: 0.4, // teammates set off toward the scorer this long after the goal
  TAIL: 1.0, // hold after the celebration before the kickoff whistle
  PACE: 0.85, // celebration scripts run at this speed (<1 = slower, more time to enjoy it)
  SKIP_GRACE: 0.45, // pass presses this soon after the pick don't skip (double taps)
});

// Keep the actors inside the pitch (lines at x ±30, z ±19)
const BOUND_X = 28.4;
const BOUND_Z = 17.4;

const POSE_KEYS = ['legL', 'legR', 'armL', 'armR', 'spreadL', 'spreadR', 'lift', 'pitch', 'roll', 'headY'];

const clamp = THREE.MathUtils.clamp;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}
// yaw convention (world.js 'z_forward'): forward = (sin yaw, cos yaw)
const yawTo = (dx, dz) => Math.atan2(dx, dz);

function zeroPose() {
  const p = {};
  for (const k of POSE_KEYS) p[k] = 0;
  return p;
}

// --------------------------------------------------------------------------
// One posed minifig (scorer or teammate) driven by this module
// --------------------------------------------------------------------------
class Actor {
  constructor(visual, pState) {
    this.visual = visual;
    this.id = pState.id;
    this.x = visual.root.position.x;
    this.z = visual.root.position.z;
    this.yaw = Number.isFinite(visual.curYaw) ? visual.curYaw : pState.yaw || 0;
    this.speed = 0;
    this.turnRate = 0; // signed yaw rate of the last step (rad/s), used for banking
    this.stride = visual.stridePhase || 0;
    this.cur = {
      legL: visual.curLegL || 0,
      legR: visual.curLegR || 0,
      armL: visual.curArmL || 0,
      armR: visual.curArmR || 0,
      spreadL: visual.curArmSpreadL || 0,
      spreadR: visual.curArmSpreadR || 0,
      lift: visual.curBodyY || 0,
      pitch: visual.curBodyPitch || 0,
      roll: visual.curBodyRoll || 0,
      headY: visual.curHeadYaw || 0,
    };
    this.target = { ...this.cur };
    this.blendRate = 10;
    this.groundLock = false; // keep the lowest leg point on the turf (kneeling)
    this.engaged = false; // teammates: running in / celebrating
    this.arrived = false;
    this.phase = Math.random() * Math.PI * 2;
    this.slot = { x: 0, z: 0 };
  }

  /** Turn toward desiredYaw (rad) and ease speed toward targetSpeed, then move. */
  steer(desiredYaw, targetSpeed, dt, { turn = 5, accel = 14 } = {}) {
    const d = wrapAngle(desiredYaw - this.yaw);
    const maxTurn = turn * dt;
    const applied = clamp(d, -maxTurn, maxTurn);
    this.yaw = wrapAngle(this.yaw + applied);
    this.turnRate = dt > 0 ? applied / dt : 0;
    const ds = targetSpeed - this.speed;
    this.speed += clamp(ds, -accel * dt, accel * dt);
    this.move(dt);
  }

  move(dt) {
    this.x += Math.sin(this.yaw) * this.speed * dt;
    this.z += Math.cos(this.yaw) * this.speed * dt;
    this.x = clamp(this.x, -BOUND_X, BOUND_X);
    this.z = clamp(this.z, -BOUND_Z, BOUND_Z);
  }

  /** Procedural running legs / arms written into target (same feel as playerMesh). */
  runPose(dt, { arms = true } = {}) {
    const t = this.target;
    const sp = this.speed;
    if (sp < 0.35) {
      t.legL = 0;
      t.legR = 0;
      t.lift = 0;
      t.pitch = 0;
      if (arms) {
        t.armL = -0.12;
        t.armR = -0.12;
        t.spreadL = 0.08;
        t.spreadR = -0.08;
      }
      return;
    }
    const cadence = clamp(sp * 1.18, 4.5, 16.5);
    this.stride += dt * cadence;
    const s = Math.sin(this.stride);
    const amp = clamp(sp / 10, 0.32, 1) * (sp > 7.5 ? 1.2 : 1);
    t.legL = s * 0.88 * amp;
    t.legR = -s * 0.88 * amp;
    t.lift = Math.abs(Math.cos(this.stride)) * 0.11 * amp;
    t.pitch = 0.13 * amp;
    if (arms) {
      t.armL = -s * 0.78 * amp;
      t.armR = s * 0.78 * amp;
      t.spreadL = 0.08;
      t.spreadR = -0.08;
    }
  }

  smooth(dt) {
    const a = damp(this.blendRate, dt);
    for (const k of POSE_KEYS) {
      this.cur[k] += (this.target[k] - this.cur[k]) * a;
    }
  }
}

// --------------------------------------------------------------------------
// Turf brick spray for the knee slide
// --------------------------------------------------------------------------
class TurfSpray {
  constructor(parent, max = 90) {
    this.max = max;
    const geo = new THREE.BoxGeometry(0.13, 0.07, 0.13);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.name = 'CelebrationTurfSpray';
    const colors = [0x2f7d32, 0x3f9a3a, 0x276b2a, 0x6b4a2b, 0x4f8f3a];
    const c = new THREE.Color();
    for (let i = 0; i < max; i++) {
      c.setHex(colors[i % colors.length]);
      this.mesh.setColorAt(i, c);
    }
    this.parts = Array.from({ length: max }, () => ({
      life: 0,
      maxLife: 1,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      r: new THREE.Euler(),
      w: new THREE.Vector3(),
    }));
    this.next = 0;
    this.carry = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this.mesh.count = max;
    this._hideAll();
    parent.add(this.mesh);
  }

  _hideAll() {
    this._m.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  emit(x, z, fx, fz, speed, rate, dt) {
    this.carry += rate * dt;
    while (this.carry >= 1) {
      this.carry -= 1;
      const p = this.parts[this.next];
      this.next = (this.next + 1) % this.max;
      const side = (Math.random() - 0.5) * 2;
      // fx/fz = slide direction; px/pz = its left
      const px = fz;
      const pz = -fx;
      p.p.set(x + side * 0.35 * px + fx * 0.15, 0.05, z + side * 0.35 * pz + fz * 0.15);
      const fwd = speed * (0.35 + Math.random() * 0.35);
      const lat = side * (1.2 + Math.random() * 1.4);
      p.v.set(fx * fwd + px * lat, 1.6 + Math.random() * 2.2, fz * fwd + pz * lat);
      p.r.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      p.maxLife = 0.55 + Math.random() * 0.45;
      p.life = p.maxLife;
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.parts[i];
      if (p.life <= 0) {
        this._m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this._m);
        continue;
      }
      any = true;
      p.life -= dt;
      p.v.y -= 13 * dt;
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < 0.035) {
        p.p.y = 0.035;
        p.v.set(p.v.x * 0.35, Math.abs(p.v.y) * 0.25, p.v.z * 0.35);
      }
      p.r.x += p.w.x * dt;
      p.r.y += p.w.y * dt;
      p.r.z += p.w.z * dt;
      const k = clamp(p.life / p.maxLife, 0, 1);
      const sc = 0.35 + 0.65 * Math.min(1, k * 2.5);
      this._q.setFromEuler(p.r);
      this._s.set(sc, sc, sc);
      this._m.compose(p.p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = any;
  }

  clear() {
    for (const p of this.parts) p.life = 0;
    this.carry = 0;
    this._hideAll();
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose?.();
  }
}

// --------------------------------------------------------------------------
// Prompt overlay (broadcast style; keycaps / pad glyphs from playerHelpers)
// --------------------------------------------------------------------------
class CelebrationPrompt {
  constructor({ onPick, onSkip }) {
    this.onPick = onPick;
    this.onSkip = onSkip;
    this.root = document.createElement('div');
    this.root.className = 'celeb-layer';
    this.root.innerHTML = `
      <div class="celeb-tapcatch" data-celeb-skip></div>
      <div class="celeb-prompt" role="group" aria-label="${t('Wybierz cieszynkę')}">
        <div class="celeb-kicker"><span>${t('Cieszynka')}</span></div>
        <div class="celeb-opts">
          ${CELEBRATIONS.map(
            (c, i) => `<button type="button" class="celeb-opt" data-celeb="${i}">
              <span class="celeb-glyph"></span><span class="celeb-name">${escapeHtml(c.name)}</span>
            </button>`
          ).join('')}
        </div>
        <div class="celeb-timer"><i></i></div>
      </div>
      <button type="button" class="celeb-skip" data-celeb-skip><span class="celeb-glyph"></span><span>${t('Pomiń')}</span></button>`;
    document.body.appendChild(this.root);

    this.promptEl = this.root.querySelector('.celeb-prompt');
    this.optEls = [...this.root.querySelectorAll('.celeb-opt')];
    this.glyphEls = this.optEls.map((b) => b.querySelector('.celeb-glyph'));
    this.timerEl = this.root.querySelector('.celeb-timer i');
    this.skipEl = this.root.querySelector('.celeb-skip');
    this.skipGlyphEl = this.skipEl.querySelector('.celeb-glyph');
    this.catchEl = this.root.querySelector('.celeb-tapcatch');

    this._onPointer = (e) => {
      const opt = e.target.closest?.('[data-celeb]');
      if (opt) {
        e.preventDefault();
        e.stopPropagation();
        this.onPick?.(Number(opt.dataset.celeb), 'touch');
        return;
      }
      if (e.target.closest?.('[data-celeb-skip]')) {
        e.preventDefault();
        e.stopPropagation();
        this.onSkip?.();
      }
    };
    this.root.addEventListener('pointerdown', this._onPointer);
  }

  _device(input) {
    const src = input?.lastInputSource;
    if (src === 'gamepad') return 'gamepad';
    if (src === 'touch' || (src == null && document.body.classList.contains('is-touch'))) return 'touch';
    return 'keyboard';
  }

  _clearTimers() {
    clearTimeout(this._doneTimer);
    clearTimeout(this._skipTimer);
  }

  showChoice(input, windowSec) {
    this._clearTimers();
    const device = this._device(input);
    const isPS = Boolean(input?.getGamepadInfo?.().isPlayStation);
    CELEBRATIONS.forEach((c, i) => {
      this.glyphEls[i].innerHTML = device === 'gamepad' ? padGlyph(c.pad, isPS) : device === 'touch' ? '' : keyCap(c.key);
      this.optEls[i].classList.remove('is-picked');
    });
    this.root.dataset.device = device;
    this.timerEl.style.animationDuration = `${windowSec}s`;
    this.root.classList.remove('is-choosing', 'is-done', 'can-skip');
    void this.root.offsetWidth; // restart the CSS countdown
    this.root.classList.add('is-on', 'show-prompt', 'is-choosing');
  }

  /** Highlight the pick for a moment, then swap the prompt for the skip hint. */
  showPicked(index, input) {
    this._clearTimers();
    this.optEls.forEach((el, i) => el.classList.toggle('is-picked', i === index));
    this.root.classList.remove('is-choosing');
    this.root.classList.add('is-done');
    this._doneTimer = setTimeout(() => this.root.classList.remove('show-prompt', 'is-done'), 850);
    this._skipTimer = setTimeout(() => this.showSkip(input), 600);
  }

  showSkip(input) {
    const device = this._device(input);
    const isPS = Boolean(input?.getGamepadInfo?.().isPlayStation);
    this.root.dataset.device = device;
    this.skipGlyphEl.innerHTML = device === 'gamepad' ? padGlyph('start', isPS) : device === 'touch' ? '' : keyCap('Esc');
    this.root.classList.add('is-on', 'can-skip');
  }

  hide() {
    this._clearTimers();
    this.root.classList.remove('is-on', 'show-prompt', 'is-choosing', 'is-done', 'can-skip');
  }

  dispose() {
    this.root.removeEventListener('pointerdown', this._onPointer);
    this.root.remove();
  }
}

// --------------------------------------------------------------------------
// Celebration scripts: (ctl, actor, tau, dt) -> drives movement + target pose
// --------------------------------------------------------------------------
const SCRIPTS = {
  // Sprint toward the corner flag / camera, drop to the knees (legs back at the hips) and slide
  // with arms spread, turf bricks flying; then a roar with both arms up.
  slide(ctl, a, tau, dt) {
    const t = a.target;
    const RUN = 0.72;
    a.groundLock = true;
    if (tau < RUN) {
      a.steer(ctl.runYaw(a), 8.8, dt, { turn: 3.2, accel: 12 });
      a.runPose(dt);
      a.blendRate = 16;
      t.armL = Math.min(t.armL, 0.4);
      return;
    }
    // slide: keep heading, decelerate on the knees
    const nearLine = Math.max(Math.abs(a.x) - (BOUND_X - 3), Math.abs(a.z) - (BOUND_Z - 3), 0);
    a.speed = Math.max(0, a.speed - (6.2 + nearLine * 4) * dt);
    a.turnRate = 0;
    a.move(dt);
    const drop = smoothstep(RUN, RUN + 0.22, tau);
    a.blendRate = 11;
    t.lift = 0;
    if (a.speed > 0.5 || tau < 2.25) {
      // gliding: chest out, arms spread wide and a little forward
      t.pitch = -0.2 * drop;
      t.roll = Math.sin(tau * 3.1) * 0.05;
      t.armL = -0.55;
      t.armR = -0.55;
      t.spreadL = 1.2;
      t.spreadR = -1.2;
      t.headY = Math.sin(tau * 5.5) * 0.22;
      if (a.speed > 0.8 && !ctl.noTurf) {
        ctl.turf.emit(a.x, a.z, Math.sin(a.yaw), Math.cos(a.yaw), a.speed, 26 + a.speed * 9, dt);
      }
    } else {
      // stopped on the knees: roar with both fists to the sky
      const pump = Math.sin((tau - 2.25) * 9) * 0.16;
      t.pitch = -0.3;
      t.roll = 0;
      t.armL = -2.85 + pump;
      t.armR = -2.85 - pump;
      t.spreadL = 0.42;
      t.spreadR = -0.42;
      t.headY = Math.sin(tau * 3.2) * 0.18;
    }
    // legs folded back at the hips so the shins lie flat on the turf whatever the lean
    t.legL = (1.57 - t.pitch) * drop;
    t.legR = t.legL;
  },

  // Run a wide weaving curve with both arms straight out, banking into each turn like a plane.
  plane(ctl, a, tau, dt, dur) {
    const t = a.target;
    a.groundLock = false;
    a.blendRate = 9;
    const ending = smoothstep(dur - 0.8, dur - 0.15, tau);
    if (ctl.planeBase == null) {
      // fly back toward midfield along the camera-side touchline, so the camera sees him head-on
      const tx = clamp(a.x - ctl.goalSign * 12, -20, 20);
      ctl.planeBase = yawTo(tx - a.x, ctl.side * 11.5 - a.z);
    }
    let desired = ctl.planeBase + Math.sin((tau / 1.8) * Math.PI * 2) * 0.85;
    // steer back inside when close to the lines
    const edge = Math.max(Math.abs(a.x) - (BOUND_X - 4), Math.abs(a.z) - (BOUND_Z - 3), 0);
    if (edge > 0) {
      const inward = yawTo(-a.x * 0.5, -a.z);
      desired += wrapAngle(inward - desired) * Math.min(1, edge * 0.5);
    }
    if (ending > 0) desired = a.yaw; // glide straight into the stop
    a.steer(desired, 6.6 * (1 - ending * 0.95), dt, { turn: 2.8, accel: 9 });
    a.runPose(dt, { arms: false });
    const bank = clamp(-a.turnRate * 0.34, -0.48, 0.48) * (1 - ending);
    t.roll = bank;
    t.pitch = 0.2 * (1 - ending) + 0.04;
    t.armL = -0.05;
    t.armR = -0.05;
    t.spreadL = 1.52;
    t.spreadR = -1.52;
    t.headY = clamp(-bank * 0.6, -0.4, 0.4);
  },

  // Stop facing the camera, grab the crest (hand to chest), kiss it twice, then both arms to the
  // sky and finally point at the crowd.
  kiss(ctl, a, tau, dt) {
    const t = a.target;
    a.groundLock = false;
    const faceYaw = ctl.faceCameraYaw(a);
    if (tau < 0.6) {
      a.steer(faceYaw, 0, dt, { turn: 6, accel: 15 });
      a.runPose(dt);
      a.blendRate = 12;
      return;
    }
    a.speed = 0;
    a.turnRate = 0;
    a.blendRate = 9;
    t.legL = 0;
    t.legR = 0;
    t.roll = 0;
    if (tau < 2.45) {
      // hand on the crest (left chest), kisses = shirt up to the mouth + small bow
      a.yaw += wrapAngle(faceYaw - a.yaw) * damp(4, dt);
      const k1 = smoothstep(1.0, 1.25, tau) * (1 - smoothstep(1.45, 1.65, tau));
      const k2 = smoothstep(1.7, 1.95, tau) * (1 - smoothstep(2.1, 2.35, tau));
      const k = Math.max(k1, k2);
      t.armR = -1.05 - 0.55 * k; // crest up to the mouth without the mitten sinking into the big head
      t.spreadR = 1.0;
      t.armL = -0.15;
      t.spreadL = 0.12;
      t.pitch = 0.06 + 0.3 * k;
      t.lift = 0;
      t.headY = -0.2 * k; // turn toward the hand on the crest
    } else if (tau < 3.0) {
      // both arms to the sky with a small hop
      const hop = Math.max(0, Math.sin((tau - 2.45) * Math.PI / 0.55));
      t.armL = -2.95;
      t.armR = -2.95;
      t.spreadL = 0.16;
      t.spreadR = -0.16;
      t.pitch = -0.12;
      t.lift = hop * 0.34;
      t.headY = 0;
    } else {
      // point at the crowd behind the camera, pumping
      const pump = Math.sin((tau - 3.0) * 10) * 0.12;
      a.yaw += wrapAngle(faceYaw + ctl.crowdTurn - a.yaw) * damp(5, dt);
      t.armL = -2.05 + pump;
      t.armR = -2.05 - pump;
      t.spreadL = 0.2;
      t.spreadR = -0.2;
      t.pitch = -0.04;
      t.lift = 0;
      t.headY = -ctl.crowdTurn * 0.3;
    }
  },
};

// --------------------------------------------------------------------------
// Controller
// --------------------------------------------------------------------------
export class GoalCelebrations {
  /**
   * @param {object} opts
   * @param {import('./world.js').LegoNightWorld} opts.world
   * @param {import('../game/matchEngine.js').MatchEngine} opts.engine
   * @param {() => void} [opts.onSkip] called when the player skips (e.g. hide the goal banner)
   */
  constructor({ world, engine, onSkip = null } = {}) {
    this.world = world;
    this.engine = engine;
    this.onSkip = onSkip;
    this.active = false;
    this.lastPick = -1;
    this.turf = new TurfSpray(world.matchGroup || world.scene);
    this.prompt = new CelebrationPrompt({
      onPick: (i, src) => this.trigger(i, src),
      onSkip: () => this._requestSkip(true),
    });
    this._box = new THREE.Box3();
    this._v = new THREE.Vector3();
    this._camYaw = 0;
    this._camDist = 7;
    this._shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), posRate: 3, lookRate: 8 };
    this._resetRun();
  }

  _resetRun() {
    this.hat?.remove();
    this.hat = null;
    this.active = false;
    this.t = 0;
    this.goal = null;
    this.scorer = null;
    this.mates = [];
    this.others = [];
    this.humanTeam = null;
    this.choosing = false;
    this.pick = -1;
    this.pickT = 0;
    this.pickSource = null;
    this.endT = Infinity;
    this.planeBase = null;
    this.side = this.world?.cameraController?.side ?? -1;
  }

  getStatus() {
    return {
      active: this.active,
      choosing: this.choosing,
      humanTeam: this.humanTeam,
      scorerId: this.scorer?.id || null,
      celebration: this.pick >= 0 ? CELEBRATIONS[this.pick].id : null,
      pickSource: this.pickSource,
      t: this.t,
    };
  }

  /** Start the goal sequence; call from the engine's onGoal callback. */
  start(goalInfo) {
    const engine = this.engine;
    const world = this.world;
    if (!engine || !world) return;
    if (this.active) this._finish(false);
    const state = engine.getState();
    if (!state || state.phase !== 'goal') return;
    this._resetRun();

    const team = goalInfo?.team || state.lastGoal?.team;
    const players = state.players || [];
    let scorerState =
      (goalInfo?.player && players.find((p) => p.data === goalInfo.player && p.team === team)) ||
      players.find((p) => p.team === team && p.slot === 'FWD') ||
      players.find((p) => p.team === team);
    const visual = scorerState ? world.playerById?.get(scorerState.id) : null;
    if (!visual) return;

    const controlled = players.find((p) => p.id === state.controlledId);
    this.humanTeam = controlled?.team || 'red';
    this.goal = { team, x: goalInfo?.pos?.x ?? oppGoalX(team) }; // ends change at half time
    this.noTurf = isRivalGoalSilence(team); // Twierdza: no flying bricks for the visitors' goals
    this.goalSign = Math.sign(this.goal.x) || attackDir(team);

    this.scorer = new Actor(visual, scorerState);
    // a snowy match in the Christmas season: he celebrates in a Santa hat
    if (wantsSantaHat(world.weather?.kind) && visual.nodes?.head) this.hat = new SantaHat(visual.nodes.head);
    // Run-off target: toward the corner on the camera side of the scoring end
    const tx = this.goalSign * 22;
    const tz = this.side * 10.5;
    const far = Math.hypot(tx - this.scorer.x, tz - this.scorer.z) > 5;
    this.target = far ? { x: tx, z: tz } : { x: this.goalSign * 12, z: this.side * 12 };
    // plane: curve toward the middle of the pitch
    this.crowdTurn = (this.scorer.x >= 0 ? -1 : 1) * 0.55 * -this.side;

    for (const p of players) {
      const v = world.playerById?.get(p.id);
      if (!v || p.id === scorerState.id) continue;
      if (p.team === team && !p.isGK) this.mates.push(new Actor(v, p));
      else this.others.push(v);
    }

    this.active = true;
    this.isHuman = team === this.humanTeam;
    this.choosing = this.isHuman;
    engine.input?.consumeActions?.(); // only fresh presses count
    engine.setGoalPhaseRemaining?.(TIMING.CHOICE_WINDOW + 4.8 / TIMING.PACE + TIMING.TAIL + 0.1);

    // pose hooks + camera
    this.scorer.visual.poseOverride = (v, dt) => this._applyActor(this.scorer, dt);
    for (const m of this.mates) m.visual.poseOverride = (v, dt) => (m.engaged ? this._applyActor(m, dt) : this._hideDecor(v));
    for (const v of this.others) v.poseOverride = (vv) => this._hideDecor(vv);
    this._camYaw = this._initialCamYaw();
    this._camDist = 8.5;
    world.cameraController?.setShotProvider?.((ms, dt) => this._cameraShot(ms, dt));
    document.body.classList.add('celeb-on');

    if (this.isHuman) this.prompt.showChoice(engine.input, TIMING.CHOICE_WINDOW);
  }

  /** Pick celebration `index` (0..2). Works for the human side while the choice window is open. */
  trigger(index, source = 'api') {
    if (!this.active || !this.choosing) return false;
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= CELEBRATIONS.length) return false;
    this._begin(i, source);
    return true;
  }

  /** End the goal sequence now and go straight to the kickoff. */
  skip() {
    return this._requestSkip(true);
  }

  /** main.js: Esc / P / Start while a goal sequence runs skips it instead of pausing. */
  handlePauseRequest() {
    if (!this.active || this.engine?.paused) return false; // paused: Esc / Start resumes
    return this._requestSkip(true);
  }

  _requestSkip(force) {
    if (!this.active) return false;
    if (!force && (this.pick < 0 || this.t - this.pickT < TIMING.SKIP_GRACE)) return false;
    this.engine?.setGoalPhaseRemaining?.(0);
    this.prompt.hide();
    this.choosing = false;
    this.onSkip?.();
    return true;
  }

  _begin(index, source) {
    this.pick = index;
    this.pickT = this.t;
    this.pickSource = source;
    this.choosing = false;
    this.lastPick = index;
    this.scorer.blendRate = 10;
    const dur = CELEBRATIONS[index].duration / TIMING.PACE;
    this.endT = this.t + dur + TIMING.TAIL;
    this.engine?.setGoalPhaseRemaining?.(dur + TIMING.TAIL);
    if (this.isHuman && source !== 'auto') {
      this.prompt.showPicked(index, this.engine?.input);
    } else {
      this.prompt.hide();
      this.prompt.showSkip(this.engine?.input);
    }
  }

  _randomPick() {
    let i = Math.floor(Math.random() * CELEBRATIONS.length);
    if (i === this.lastPick) i = (i + 1 + Math.floor(Math.random() * (CELEBRATIONS.length - 1))) % CELEBRATIONS.length;
    return i;
  }

  _readInput() {
    const input = this.engine?.input;
    if (!input?.pending) return;
    const p = input.pending;
    const pressed = CELEBRATIONS.map((c) => Boolean(p[c.action]));
    const anyPass = Boolean(p.passPressed);
    input.consumeActions();
    if (this.choosing) {
      const i = pressed.findIndex(Boolean);
      if (i >= 0) this.trigger(i, input.lastInputSource || 'keyboard');
    } else if (anyPass && this.pick >= 0) {
      this._requestSkip(false);
    }
  }

  /** Per frame, after engine.update() and before world.syncState(). */
  update(state, dt) {
    if (!this.active) return;
    if (!state || state.phase !== 'goal') {
      this._finish(true);
      return;
    }
    if (state.paused) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.t += step;
    this._readInput();
    if (!this.active) return;
    if (this.hat && this.t >= SANTA_HAT_AT) this.hat.update(step);

    // automatic pick: AI goal after a short run-off, human after the window
    if (this.pick < 0) {
      const due = this.isHuman ? TIMING.CHOICE_WINDOW : TIMING.AI_PICK_AT;
      if (this.t >= due) {
        if (this.isHuman) this.prompt.hide();
        this._begin(this._randomPick(), 'auto');
      }
    }

    const a = this.scorer;
    if (this.pick < 0) {
      // run-off: sprint toward the corner, right fist up
      a.groundLock = false;
      a.blendRate = 14;
      a.steer(this.runYaw(a), 7.6, step, { turn: 4.2, accel: 13 });
      a.runPose(step);
      a.target.armR = -2.8;
      a.target.spreadR = -0.18;
    } else {
      const c = CELEBRATIONS[this.pick];
      const tau = (this.t - this.pickT) * TIMING.PACE;
      SCRIPTS[c.id](this, a, Math.min(tau, c.duration), step, c.duration);
      if (tau > c.duration) {
        a.speed = 0;
      }
    }
    a.smooth(step);

    // teammates run in and jump around the scorer, on the far side from the camera
    if (this.t > TIMING.TEAMMATES_AT) {
      const camYaw = this._camYaw;
      const cx = Math.sin(camYaw);
      const cz = Math.cos(camYaw);
      this.mates.forEach((m, i) => {
        m.engaged = true;
        const n = this.mates.length;
        const ang = (n > 1 ? (i / (n - 1) - 0.5) : 0) * 3.0; // fan out behind / beside the scorer
        const rad = 2.1 + (i % 2) * 0.7;
        const bx = -cx;
        const bz = -cz;
        const sx = bx * Math.cos(ang) - bz * Math.sin(ang);
        const sz = bx * Math.sin(ang) + bz * Math.cos(ang);
        m.slot.x = clamp(a.x + sx * rad, -BOUND_X, BOUND_X);
        m.slot.z = clamp(a.z + sz * rad, -BOUND_Z, BOUND_Z);
        this._updateMate(m, step);
      });
    }

    this.turf.update(step);
  }

  _updateMate(m, dt) {
    const dx = m.slot.x - m.x;
    const dz = m.slot.z - m.z;
    const d = Math.hypot(dx, dz);
    const t = m.target;
    if (m.arrived && d > 2.6) m.arrived = false; // the scorer moved on: chase again
    if (!m.arrived && d > 0.7) {
      const sp = clamp(d * 2.2, 2.5, 10.5);
      m.blendRate = 14;
      m.steer(yawTo(dx, dz), sp, dt, { turn: 7, accel: 16 });
      m.runPose(dt);
      t.roll = 0;
      t.headY = 0;
      if (d < 3) {
        t.armL = -2.4;
        t.armR = -2.4;
      }
      m.smooth(dt);
      return;
    }
    m.arrived = true;
    // follow the slot gently while bouncing, facing the scorer
    if (d > 0.25) {
      m.x += dx * damp(3, dt);
      m.z += dz * damp(3, dt);
    }
    m.speed = 0;
    m.yaw += wrapAngle(yawTo(this.scorer.x - m.x, this.scorer.z - m.z) - m.yaw) * damp(6, dt);
    m.blendRate = 12;
    const ph = this.t * 7.2 + m.phase;
    const hop = Math.max(0, Math.sin(ph));
    t.lift = hop * 0.62;
    t.legL = -hop * 0.35;
    t.legR = hop * 0.2;
    t.armL = -2.7 + Math.sin(ph * 2) * 0.2;
    t.armR = -2.7 - Math.sin(ph * 2) * 0.2;
    t.spreadL = 0.36;
    t.spreadR = -0.36;
    t.pitch = -0.05;
    t.roll = 0;
    t.headY = Math.sin(ph * 0.5) * 0.25;
    m.smooth(dt);
  }

  // Run-off heading toward the target corner area, bending inside when near the lines
  runYaw(a) {
    return yawTo(this.target.x - a.x, this.target.z - a.z);
  }

  faceCameraYaw(a) {
    const cam = this.world?.cameraController?.camera?.position;
    if (!cam) return yawTo(0, this.side);
    return yawTo(cam.x - a.x, cam.z - a.z);
  }

  _initialCamYaw() {
    // look at the scorer from the camera side, slightly ahead of his run
    const a = this.scorer;
    const ry = this.runYaw(a);
    return this._clampCamYaw(ry);
  }

  // Keep the shot on the camera side so it never looks into the stadium cutaway
  _clampCamYaw(yaw) {
    const minZ = 0.32;
    let x = Math.sin(yaw);
    let z = Math.cos(yaw) * this.side; // >0 = toward the camera side
    if (z < minZ) {
      z = minZ;
      x = Math.sign(x || 1) * Math.sqrt(1 - minZ * minZ);
    }
    return yawTo(x, z * this.side);
  }

  _applyActor(a, dt) {
    const v = a.visual;
    const c = a.cur;
    const sign = v.limbSwingSign || 1;
    const n = v.nodes || {};
    v.root.position.set(a.x, 0, a.z);
    v.curYaw = a.yaw;
    v.yawGroup.rotation.y = a.yaw;
    if (n.legL) n.legL.rotation.x = c.legL * sign;
    if (n.legR) n.legR.rotation.x = c.legR * sign;
    if (n.armL) {
      n.armL.rotation.x = c.armL * sign;
      n.armL.rotation.z = c.spreadL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = c.armR * sign;
      n.armR.rotation.z = c.spreadR * sign;
    }
    if (n.head) n.head.rotation.y = c.headY;
    v.bodyPivot.rotation.x = c.pitch;
    v.bodyPivot.rotation.z = c.roll;
    v.bodyPivot.position.y = c.lift;

    if (a.groundLock && n.legL && n.legR) {
      // drop the body until the lowest leg point touches the turf (knee slide / kneeling)
      v.root.updateMatrixWorld(true);
      this._box.makeEmpty();
      this._box.expandByObject(n.legL, true);
      this._box.expandByObject(n.legR, true);
      if (Number.isFinite(this._box.min.y)) {
        v.bodyPivot.position.y -= this._box.min.y;
      }
    }

    // hand the pose back to the procedural animator smoothly once we let go
    v.curLegL = c.legL;
    v.curLegR = c.legR;
    v.curArmL = c.armL;
    v.curArmR = c.armR;
    v.curArmSpreadL = c.spreadL;
    v.curArmSpreadR = c.spreadR;
    v.curBodyY = v.bodyPivot.position.y;
    v.curBodyPitch = c.pitch;
    v.curBodyRoll = c.roll;
    v.curHeadYaw = c.headY;

    const lift = Math.max(0, v.bodyPivot.position.y);
    const sh = 1 + lift * 0.25;
    v.shadowMesh?.scale.set(sh, sh, 1);
    if (v.shadowMat) v.shadowMat.opacity = 0.52 / (1 + lift * 0.55);
    this._hideDecor(v);
  }

  // Clean TV look during the sequence: no rings / name pills on anyone
  _hideDecor(v) {
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.passRingMesh) v.passRingMesh.visible = false;
    if (v.teamRingMesh) v.teamRingMesh.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
  }

  _cameraShot(matchState, dt) {
    if (!this.active || this.t < TIMING.CAMERA_HOLD) return null;
    const a = this.scorer;
    const v = a.visual;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    // subject: between head and chest
    const head = this._v;
    if (v.nodes?.head) v.nodes.head.getWorldPosition(head);
    else head.set(a.x, 2.0, a.z);
    const lookY = head.y - 0.32;

    const pick = this.pick >= 0 ? CELEBRATIONS[this.pick].id : 'runoff';
    const tau = this.pick >= 0 ? (this.t - this.pickT) * TIMING.PACE : 0;
    const dur = this.pick >= 0 ? CELEBRATIONS[this.pick].duration : 1;

    // camera direction (from scorer) and framing per stage
    let wantYaw = a.yaw;
    let dist = 7.2;
    let height = 2.1;
    let lat = 1.2;
    if (pick === 'slide') {
      const kneel = smoothstep(0.7, 2.2, tau);
      dist = THREE.MathUtils.lerp(7.0, 3.9, kneel);
      height = THREE.MathUtils.lerp(1.9, 1.05, kneel);
      lat = THREE.MathUtils.lerp(1.3, -0.9, smoothstep(1.4, dur, tau));
    } else if (pick === 'plane') {
      // wider, steadier: blend heading with the run-off direction
      wantYaw = a.yaw;
      dist = 7.6;
      height = 2.0;
      lat = 0.6;
    } else if (pick === 'kiss') {
      wantYaw = this.faceCameraYaw(a);
      if (tau > 0.6) wantYaw = this._camYaw;
      const push = smoothstep(0.5, 2.3, tau);
      dist = THREE.MathUtils.lerp(6.0, 3.3, push);
      height = THREE.MathUtils.lerp(2.0, 1.75, push);
      lat = THREE.MathUtils.lerp(1.0, -0.45, smoothstep(0.6, dur, tau));
      if (tau > 2.45) {
        // open up for the arms-to-the-sky / pointing
        const open = smoothstep(2.45, 3.0, tau);
        dist += 1.4 * open;
        height += 0.35 * open;
      }
    }
    // let the arriving teammates into the frame at the end
    if (this.pick >= 0) {
      const group = smoothstep(dur - 1.1, dur + 0.2, tau);
      dist += 1.6 * group;
      height += 0.45 * group;
    }

    const targetYaw = this._clampCamYaw(wantYaw);
    const yawRate = pick === 'plane' ? 1.2 : pick === 'kiss' && tau > 0.6 ? 0.6 : 2.0;
    this._camYaw = wrapAngle(this._camYaw + wrapAngle(targetYaw - this._camYaw) * damp(yawRate, step));
    this._camYaw = this._clampCamYaw(this._camYaw);
    this._camDist += (dist - this._camDist) * damp(2.4, step);

    const fx = Math.sin(this._camYaw);
    const fz = Math.cos(this._camYaw);
    // lateral = camera's right/left of the scorer
    const px = fz;
    const pz = -fx;
    const shot = this._shot;
    shot.pos.set(a.x + fx * this._camDist + px * lat, height, a.z + fz * this._camDist + pz * lat);
    shot.pos.x = clamp(shot.pos.x, -33, 33);
    shot.pos.z = clamp(shot.pos.z, -20.2, 20.2);
    shot.look.set(head.x, lookY, head.z);
    const swoop = smoothstep(TIMING.CAMERA_HOLD, TIMING.CAMERA_HOLD + 0.9, this.t);
    shot.posRate = THREE.MathUtils.lerp(2.4, 4.6, swoop);
    shot.lookRate = THREE.MathUtils.lerp(4.5, 9, swoop);
    return shot;
  }

  _finish(phaseEnded) {
    const cam = this.world?.cameraController;
    if (cam?.shotProvider) {
      cam.setShotProvider?.(null);
      if (phaseEnded) {
        // TV cut back to the match camera at the kickoff
        cam.goalFocusTimer = 0;
        cam.snapNext = true;
      }
    }
    const release = (v) => {
      if (!v) return;
      v.poseOverride = null;
      if (v.bodyPivot) v.bodyPivot.position.z = 0;
    };
    release(this.scorer?.visual);
    this.mates.forEach((m) => release(m.visual));
    this.others.forEach(release);
    this.turf.clear();
    this.prompt.hide();
    document.body.classList.remove('celeb-on');
    this._resetRun();
  }

  /** Abort without side effects (rematch / back to the draft). */
  cancel() {
    if (this.active) this._finish(false);
  }

  dispose() {
    this.cancel();
    this.turf.dispose();
    this.prompt.dispose();
  }
}
