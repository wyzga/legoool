// SAM NA SAM + RATUNEK NA LINII, offline (vs AI). The rules live in oneOnOneCore.js and lineClearCore.js
// (shared with the online server, server/duelDirector.js); this adds the human's buttons, the HUD
// (ui/duelHud.js), the ring over the defender, banners, the crowd and sounds. Red is the human side:
// red attackers get the SAM NA SAM choice (the blue keeper picks by his stats), red defenders get the
// line-clearance ring, blue AI defenders clear off the line now and then by their DEF rating.
//
// main.js: preUpdate(dt) before engine.update -> time scale (x the others), update(state, fxDt, simDt)
// after it, world.timeScale *= timeScale, active, touchSequence ('duel' | 'clear' | null, touch labels),
// resetMatch(), cancel(), dispose().
//
// Debug (?debug=1): window.__duel — status(), stageOne({ dist, z }), stageLine({ z }), always(on),
// forceOutcome('goal' | 'save' | 'wide' | null), forceGrade('perfect' | 'good' | 'early' | 'late' | null),
// autoChoose(index | null), autoPress(offsetSec | null).
import * as THREE from 'three';
import { PITCH } from './constants.js';
import { launchBall } from './physics.js';
import { resetGoalkeeperState } from './ai.js';
import { attackDir, ownGoalX, setSidesSwapped } from './sides.js';
import { choicePressed } from './superShotPaths.js';
import {
  OneOnOneCore,
  ONE_ON_ONE_TUNING,
  DUEL_ATTACK,
  DUEL_KEEP,
  DUEL_ATTACK_NAMES,
  DUEL_KEEP_NAMES,
  solveLaunch,
} from './oneOnOneCore.js';
import { LineClearCore, LINE_CLEAR_TUNING } from './lineClearCore.js';
import { sequenceGapLeft } from './sequenceGap.js';
import { DuelHud } from '../ui/duelHud.js';
import { getSurname } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

const HL = PITCH.HALF_LENGTH;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Toast / banner copy for a one-on-one result, from the point of view of `myTeam`. */
export function oneOnOneBanner(result, seq, myTeam, names = {}) {
  const mineAttack = seq.team === myTeam;
  const gk = names.gk || '';
  const att = names.att || '';
  switch (result) {
    case 'save':
      return { word: t('Obronił!'), sub: gk ? t('{gk} wygrywa sam na sam', { gk }) : '', tone: mineAttack ? 'bad' : 'good' };
    case 'claim':
      return { word: t('Bramkarz górą!'), sub: gk ? t('{gk} wybija mu piłkę spod nóg', { gk }) : '', tone: mineAttack ? 'bad' : 'good' };
    case 'wide':
      return { word: seq.attack === 'lob' ? t('Obok bramki!') : t('Obok słupka!'), sub: att, tone: mineAttack ? 'bad' : 'good' };
    case 'round':
      return { word: t('Minął bramkarza!'), sub: att, tone: mineAttack ? 'gold' : 'bad' };
    default:
      return null;
  }
}

/** Banner copy for a line-clearance result. */
export function lineClearBanner(result, seq, myTeam, name = '') {
  const mine = seq.team === myTeam;
  switch (result) {
    case 'clear':
      return { word: t('Wybite z linii!'), sub: name, tone: mine ? 'good' : 'bad' };
    case 'deflect':
      return { word: t('Zablokowane!'), sub: t('Rzut rożny'), tone: mine ? 'good' : 'bad' };
    case 'own':
      return { word: t('Samobój!'), sub: name, tone: mine ? 'bad' : 'gold' };
    default:
      return null;
  }
}

export class Duels {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {object} o.world
   * @param {object} [o.audio]
   * @param {() => boolean} [o.isBusy]  another sequence runs (super / hiper shot, scuffle, VAR, replay...)
   * @param {(text: string, ms?: number) => void} [o.onToast]
   */
  constructor({ engine, world, audio = null, isBusy = null, onToast = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.isBusy = isBusy;
    this.onToast = onToast;
    this.hud = new DuelHud();
    this._v = new THREE.Vector3();
    this._autoChoose = null;
    this._autoPress = null;
    this.one = new OneOnOneCore({
      engine,
      humans: ['red'],
      hooks: {
        onStart: (s) => this._oneStart(s),
        onPick: (team, role, i) => {
          this.hud.lockChoice(i);
          this.audio?.playKick?.(0.25);
        },
        onReveal: (s) => this._oneReveal(s),
        onPlay: () => this.hud.hideChoice(),
        onResult: (s, r) => this._oneResult(s, r),
        onEnd: () => this.hud.hideChoice(),
      },
    });
    this.line = new LineClearCore({
      engine,
      humans: ['red'],
      aiClears: true,
      hooks: {
        onStart: (s) => this._lineStart(s),
        onGrade: (s) => this.hud.ringGrade(s.grade),
        onResult: (s, r) => this._lineResult(s, r),
        onEnd: () => this.hud.hideRing(),
      },
    });

    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (params?.get('debug') === '1') window.__duel = this._debugApi();
  }

  get active() {
    return this.one.active || this.line.active;
  }

  get timeScale() {
    return this.one.timeScale * this.line.timeScale;
  }

  /** Touch button labels while a choice is open (touchControls.js 'seq-duel' / 'seq-clear'). */
  get touchSequence() {
    if (this.one.waitingFor('red')) return 'duel';
    if (this.line.waitingFor('red')) return 'clear';
    return null;
  }

  resetMatch() {
    this.one.resetMatch();
    this.line.resetMatch();
    this.hud.reset();
  }

  cancel() {
    this.one.cancel();
    this.line.cancel();
    this.hud.reset();
  }

  /** Per frame before engine.update (real dt, 0 while paused). Returns the time scale for this frame. */
  preUpdate(dt) {
    if (!(dt > 0)) return this.timeScale;
    const e = this.engine;
    const inp = e.input;
    // the buttons while a choice is open (the engine leaves the locked side's presses alone)
    if (this.one.waitingFor('red') || this.line.waitingFor('red')) {
      const a = inp?.consumeActions?.() || {};
      if (this.one.waitingFor('red')) {
        let i = choicePressed(a, 3);
        if (i < 0 && this._autoChoose != null && this.one.seq.t >= ONE_ON_ONE_TUNING.ARM + 0.05) i = this._autoChoose;
        if (i >= 0) this.one.choose('red', i);
      }
      if (this.line.waitingFor('red')) {
        let p = Boolean(a.shootPressed || a.lobPressed);
        if (!p && this._autoPress != null && this.line.seq.t >= LINE_CLEAR_TUNING.QTE_SEC + this._autoPress) p = true;
        if (p) this.line.press('red');
      }
    }
    const busy = Boolean(this.isBusy?.());
    const s1 = this.one.preStep(dt, busy || this.line.active);
    const s2 = this.line.preStep(dt, busy || this.one.active);
    return s1 * s2;
  }

  /** After engine.update: the frame's real dt (0 while paused) and the game dt the engine stepped. */
  update(state, dt, simDt = dt) {
    this.one.postStep(dt, simDt);
    this.line.postStep(dt, simDt);
    const info = this.engine.getGamepadInfo?.();
    const device = this.engine.input?.lastInputSource || 'keyboard';
    if (this.one.choosing) {
      const s = this.one.seq;
      this.hud.setDevice(device, Boolean(info?.isPlayStation));
      this.hud.setTimer(1 - s.t / ONE_ON_ONE_TUNING.CHOOSE_SEC);
    }
    if (this.line.phase === 'qte') {
      this.hud.setDevice(device, Boolean(info?.isPlayStation));
      this._updateRing(this.line.seq);
    }
  }

  // ---------------------------------------------------------------- SAM NA SAM
  _oneStart(s) {
    const e = this.engine;
    const mine = s.team === 'red';
    this.hud.showChoice({
      role: mine ? 'attack' : 'keep',
      names: (mine ? DUEL_ATTACK : DUEL_KEEP).map((k) => (mine ? DUEL_ATTACK_NAMES[k] : DUEL_KEEP_NAMES[k])),
      input: e.input,
      isPlayStation: Boolean(e.getGamepadInfo?.()?.isPlayStation),
    });
    this.world?.triggerCrowdExcitement?.(0.75);
    this.audio?.playOoh?.();
    e.rumble?.({ duration: 160, strong: 0.25, weak: 0.5 });
  }

  _oneReveal(s) {
    this.hud.reveal(DUEL_ATTACK_NAMES[s.attack], DUEL_KEEP_NAMES[s.keep], {
      mine: s.team === 'red' ? 'attack' : 'keep',
      autoA: s.autoAttack,
      autoK: s.autoKeep,
    });
  }

  _nameOf(id) {
    const p = this.engine.players.find((x) => x.id === id);
    return p ? getSurname(p.data) || p.data?.display || '' : '';
  }

  _oneResult(s, r) {
    const b = oneOnOneBanner(r, s, 'red', { gk: this._nameOf(s.gkId), att: this._nameOf(s.attackerId) });
    if (!b) return;
    this.hud.banner(b.word, b.sub, b.tone);
    if (r === 'save' || r === 'claim') {
      this.world?.triggerCrowdExcitement?.(0.9);
      this.audio?.playOoh?.();
    }
  }

  // ---------------------------------------------------------------- RATUNEK NA LINII
  _lineStart(s) {
    const e = this.engine;
    if (!s.human) return; // the AI's clearance: just the slow motion and the banner
    this.hud.showRing({ role: 'defend', input: e.input, isPlayStation: Boolean(e.getGamepadInfo?.()?.isPlayStation) });
    this._updateRing(s);
    this.audio?.playOoh?.();
    e.rumble?.({ duration: 140, strong: 0.2, weak: 0.45 });
  }

  _lineResult(s, r) {
    const b = lineClearBanner(r, s, 'red', this._nameOf(s.defenderId));
    if (r === 'clear' || r === 'deflect') {
      this.world?.triggerCrowdExcitement?.(s.team === 'red' ? 1.15 : 0.8);
      if (s.team === 'red') this.audio?.playCheer?.();
      else this.audio?.playOoh?.();
      this.audio?.playKick?.(0.8);
      // (the pad's two pulses come with the clearance's kick event: haptics.js NEAR_MISS_HAPTICS)
    }
    if (b) this.hud.banner(b.word, b.sub, b.tone);
  }

  _updateRing(s) {
    if (!s) return;
    const T = LINE_CLEAR_TUNING;
    const cam = this.world?.cameraController?.camera;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.45;
    if (cam) {
      const v = this.world.playerById?.get(s.defenderId);
      const p = this._v;
      const pl = this.engine.players.find((q) => q.id === s.defenderId);
      if (v?.root) p.copy(v.root.position);
      else if (pl) p.set(pl.pos.x, 0, pl.pos.z);
      p.y += 2.6;
      p.project(cam);
      const rect = this.world.renderer?.domElement?.getBoundingClientRect?.();
      const W = rect?.width || window.innerWidth;
      const H = rect?.height || window.innerHeight;
      x = clamp((rect?.left || 0) + ((p.x + 1) / 2) * W, 160, W - 160); // the hint under the ring stays on screen
      y = clamp((rect?.top || 0) + ((1 - p.y) / 2) * H - 70, 140, H - 90);
    }
    const e = s.t - T.QTE_SEC;
    const k = e <= 0 ? lerp(T.RING_START, 1, s.t / T.QTE_SEC) : 1 - (e / T.LATE_SEC) * 0.3;
    this.hud.updateRing(x, y, k, Math.abs(e) <= T.GOOD);
  }

  dispose() {
    this.cancel();
    this.hud.dispose();
    if (typeof window !== 'undefined' && window.__duel?._owner === this) delete window.__duel;
  }

  // ---------------------------------------------------------------- debug
  _debugApi() {
    const e = this.engine;
    const api = {
      _owner: this,
      status: () => ({ one: this.one.status(), line: this.line.status(), timeScale: this.timeScale, gapLeft: sequenceGapLeft(e) }),
      always: (on = true) => {
        this.one.always = Boolean(on);
        this.line.always = Boolean(on);
      },
      forceOutcome: (o = null) => {
        this.one.forceOutcome = o;
      },
      forceGrade: (g = null) => {
        this.line.forceGrade = g;
      },
      autoChoose: (i = null) => {
        this._autoChoose = i;
      },
      autoPress: (sec = null) => {
        this._autoPress = sec;
      },
      /** A red attacker clear through on the blue goal, the blue outfield far behind. */
      stageOne: ({ dist = 12.5, z = 2 } = {}) => {
        setSidesSwapped(e.sidesSwapped);
        const dir = attackDir('red');
        const gx = dir * HL;
        const fwd = e.players.find((p) => p.team === 'red' && p.slot === 'FWD');
        const gk = e.players.find((p) => p.team === 'blue' && p.isGK);
        if (!fwd || !gk) return false;
        fwd.pos.x = gx - dir * dist;
        fwd.pos.z = z;
        fwd.vel.x = dir * 5;
        fwd.vel.z = 0;
        fwd.yaw = Math.atan2(dir, 0);
        let i = 0;
        for (const p of e.players) {
          if (p === fwd || p.isGK) continue;
          if (p.team === 'blue') {
            p.pos.x = gx - dir * (dist + 9 + i * 1.5);
            p.pos.z = -8 + i * 5;
            i++;
          } else {
            p.pos.x = gx - dir * (dist + 14);
            p.pos.z = -10 + (p.slot?.length || 3) * 2;
          }
        }
        resetGoalkeeperState(gk);
        gk.pos.x = gx - dir * 1.6;
        gk.pos.z = 0;
        e._giveBallTo(fwd);
        e._setControlled(fwd.id, 'red');
        this.one.always = true;
        this.one._clock = Math.max(this.one._clock, ONE_ON_ONE_TUNING.MIN_CLOCK + 1);
        return true;
      },
      /** A blue shot going in past a stranded red keeper, a red defender near the line. */
      stageLine: ({ z = 1.2, speed = 15 } = {}) => {
        setSidesSwapped(e.sidesSwapped);
        const gx = ownGoalX('red');
        const inn = -Math.sign(gx); // from the red goal into the pitch
        const shooter = e.players.find((p) => p.team === 'blue' && p.slot === 'FWD');
        const gk = e.players.find((p) => p.team === 'red' && p.isGK);
        const def = e.players.find((p) => p.team === 'red' && p.slot === 'DEF_L');
        if (!shooter || !gk || !def) return false;
        for (const p of e.players) {
          if (p === shooter || p === gk || p === def) continue;
          p.pos.x = gx + inn * (p.team === 'red' ? 16 : 12);
          p.pos.z = (p.slot?.length || 3) * 2 - 9;
        }
        shooter.pos.x = gx + inn * 11;
        shooter.pos.z = -1;
        resetGoalkeeperState(gk);
        gk.pos.x = gx + inn * 7.5;
        gk.pos.z = -5.5;
        def.pos.x = gx + inn * 1.6;
        def.pos.z = z + 1.3;
        def.vel.x = 0;
        def.vel.z = 0;
        e.ball.ownerId = null;
        for (const p of e.players) p.hasBall = false;
        e.ball.pos.x = shooter.pos.x + inn * -0.9;
        e.ball.pos.z = shooter.pos.z;
        e.ball.pos.y = 0.44;
        const v = solveLaunch(e.ball, shooter.pos, gx, z, 0.8, speed);
        launchBall(e.ball, shooter, v.vx, v.vy, v.vz, { isShot: true, pickupCooldown: 0.3 });
        this.line.always = true;
        return true;
      },
    };
    return api;
  }
}
