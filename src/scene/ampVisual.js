// AMP FUTBOL: the match figure. The ordinary player visual (playerMesh.js LegoPlayerVisual: position,
// facing, shadow, control ring, name tag) with its two-legged animation replaced: the figure is the one of
// scene/ampFutbol.js, posed each frame from the player's state with the clips of scene/ampAnims.js.
//
// Frames are composed as ampAnims writes them (the missing limb on the figure's right; ampFutbol mirrors
// them for the other side), so "arm" below is the left one.
//
// The super strikes (superShot.js, hyperShot.js) pose two legs and two arms through `poseOverride`, the
// same as for any player: here their pose is then fitted to him (_fitCine). The one leg takes the kick
// and the crutches hold him up, push off and fly with the body.
import { createAmpFigure } from './ampFutbol.js';
import { AMP_CLIPS } from './ampAnims.js';
import { ampSkillFrame } from './ampSkills.js';
import { getAmpKitTextures, AMP_COLORS } from '../fortress/kitTextures.js';
import { AMP_KITS } from '../game/ampSquad.js';
import { attackDir } from '../game/sides.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (v) => {
  const u = clamp(v, 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a, b, w) => a + (b - a) * w;

/** Two frames blended (w: 0 = a, 1 = b). A frame without h stands on its sole (g). */
function mix(a, b, w) {
  if (w <= 0) return a;
  if (w >= 1) return b;
  const out = { p: {} };
  for (const k of new Set([...Object.keys(a.p), ...Object.keys(b.p)])) out.p[k] = lerp(a.p[k] || 0, b.p[k] || 0, w);
  for (const k of ['g', 'pitch', 'roll', 'yaw', 'x', 'z']) out[k] = lerp(a[k] || 0, b[k] || 0, w);
  out.h = lerp(a.h ?? b.h ?? 0.66, b.h ?? a.h ?? 0.66, w);
  if (a.tips && b.tips) {
    out.tips = {};
    for (const s of ['L', 'R']) out.tips[s] = a.tips[s].map((v, i) => lerp(v || 0, b.tips[s][i] || 0, w));
  }
  return out;
}

const tips = (x, y, z) => ({ L: [x, y, z], R: [-x, y, z] });

// ---- an outfield player ----
const STAND = { p: { lean: 0.07, nod: -0.05, legZL: -0.08, legR: 0.08 }, g: 1, h: 0.62, tips: tips(0.66, 0, 0.3) };
// down on his back / front after a foul, the crutches beside him
const FALLEN = { p: { legL: -0.55, kneeL: 0.6, lean: -0.1, nod: 0.3, legR: -0.2 }, g: 0, h: 0.34, pitch: -1.38, tips: tips(1.05, 0.02, -0.25) };
// a standing steal: held up on the crutches, the one leg hooks the ball away (no slide)
const POKE = { p: { legL: -1.15, kneeL: 0.12, lean: 0.22, nod: 0.08, legR: 0.18 }, g: 0, h: 0.66, tips: tips(0.72, 0, 0.42) };

// a super strike: the crutches hold him up beside the swinging leg, then travel with the body in the air
const CINE_PLANT = tips(0.68, 0, 0.36);
const CINE_FLY = tips(1.08, 0.6, -0.12);

// ---- a goal against them (or a lost match): head down, each man in his own way ----
const SORROW = [
  // hanging on the crutches, the head right down
  { p: { lean: 0.36, nod: 0.62, legZL: -0.04, legR: 0.1 }, g: 1, h: 0.6, tips: tips(0.6, 0, 0.46) },
  // down on the one knee, leaning on both crutches
  { p: { legL: 0.05, kneeL: 1.65, footL: 0.5, lean: 0.3, nod: 0.55, legR: 0.25 }, g: 0, h: 0.4, tips: tips(0.82, 0, 0.5) },
  // the eyes to the sky: how did that go in?
  { p: { lean: -0.14, nod: -0.55, legZL: -0.08, legR: 0.1 }, g: 1, h: 0.62, tips: tips(0.86, 0, 0.26) },
];
// the keeper sinks to his knees
const SORROW_GK = { p: { legL: -0.1, legR: -0.1, kneeL: 1.6, kneeR: 1.6, footL: 0.5, footR: 0.5, lean: 0.3, nod: 0.6, armL: -0.2, sprL: 0.25 }, g: 0, h: 0.4 };

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- a keeper (two legs, one arm) ----
const READY = {
  p: { legL: -0.28, legR: -0.28, kneeL: 0.55, kneeR: 0.55, footL: -0.27, footR: -0.27, legZL: 0.22, legZR: -0.22, lean: 0.22, nod: -0.2, armL: -0.55, sprL: 0.62, armR: -0.45, sprR: -0.45 },
  g: 1,
  h: 0.56,
};
const HOLD = { p: { ...READY.p, legL: -0.1, legR: -0.1, kneeL: 0.2, kneeR: 0.2, footL: -0.1, footR: -0.1, lean: 0.1, nod: 0, armL: -0.95, sprL: -0.1, elbL: -1.25 }, g: 1, h: 0.6 };

/** A keeper on the move: two legs stepping under him, the arm ready. */
function keeperStep(phase, k, side) {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.sin(phase * Math.PI * 2 + Math.PI);
  const swing = 0.55 * k * (1 - Math.abs(side) * 0.6);
  return {
    p: {
      ...READY.p,
      legL: READY.p.legL + swing * s,
      legR: READY.p.legR + swing * c,
      kneeL: READY.p.kneeL + 0.5 * k * Math.max(0, -Math.cos(phase * Math.PI * 2)),
      kneeR: READY.p.kneeR + 0.5 * k * Math.max(0, Math.cos(phase * Math.PI * 2)),
      legZL: READY.p.legZL + 0.3 * k * Math.abs(side) * Math.max(0, s),
      legZR: READY.p.legZR - 0.3 * k * Math.abs(side) * Math.max(0, c),
    },
    g: 1,
    h: 0.56,
  };
}

/** The clip of a kick, from what the engine says about it. */
function shotClip(state, match) {
  const kind = String(state.kickKind || '').toLowerCase();
  if (/bicycle|overhead/.test(kind)) return { clip: AMP_CLIPS.bicycle, w: 1 };
  if (/volley/.test(kind)) return { clip: AMP_CLIPS.volley, w: 1 };
  if (/finesse|curl|chip|free|corner|lob|cross/.test(kind)) return { clip: AMP_CLIPS.curl, w: 0.9 };
  if (/shot|drive|power|penalty|clear|punt/.test(kind)) return { clip: AMP_CLIPS.drive, w: 1 };
  if (match?.ball?.shotInFlight) return { clip: AMP_CLIPS.drive, w: 1 };
  return { clip: AMP_CLIPS.curl, w: 0.6 }; // a pass: the same swing, smaller
}

const classes = new WeakMap();

function ampClass(Base) {
  if (classes.has(Base)) return classes.get(Base);
  class AmpPlayerVisual extends Base {
    constructor(args, amp) {
      super(args);
      this.amp = amp;
      this.stumpRight = (args.playerData.stumpSide || (args.isGK ? 'L' : 'R')) === 'R';
      this.gui = Boolean(args.gui);
      // (hyperShot.js puts its kick on this leg; an outfield player has no other one)
      this.onlyLeg = args.isGK ? null : this.stumpRight ? 'L' : 'R';
      if (this.onlyLeg) this.leftFooted = this.onlyLeg === 'L';
      this._cinePhase = 0;
      this._t = Math.random() * 6;
      this._phase = Math.random();
      this._run = 0;
      this._kickWas = 0;
      this._stunWas = 0;
      this._tackleWas = 0;
      this._poke = null; // the steal's swing: { t }
      this._shot = null;
      this._fall = null;
      this._dive = null; // { clip, t, frame }
      this._up = 1; // 0..1: getting up after a dive
      this._sorrow = null; // a goal against his side: { t, kind, wait }
    }

    sync(state, dt, opts) {
      const override = this.poseOverride;
      // (a goal celebration marks its hooks and hands us whole frames: poseCelebration)
      let used = override;
      if (this.gui) used = null;
      else if (override && !override.celebrates && !this.isGK) {
        used = (v, step) => {
          override(v, step);
          this._fitCine(step);
        };
      }
      this.poseOverride = used;
      try {
        super.sync(state, dt, opts);
      } finally {
        if (this.poseOverride === used) this.poseOverride = override;
      }
    }

    /** A goal celebration's frame (celebrations.js, ampCelebrations.js). */
    poseCelebration(f) {
      if (!f) return;
      this.amp.group.updateWorldMatrix(true, false); // (frame() does the figure itself)
      this.amp.frame(f);
    }

    /** A two-legged, two-armed pose just written on the nodes and the pivot -> the one leg and the crutches. */
    _fitCine(step) {
      const n = this.nodes;
      const own = (this.stumpRight ? n.legL : n.legR).rotation.x;
      const lost = (this.stumpRight ? n.legR : n.legL).rotation.x;
      // the kick is the leg the pose swings further (continuous: no jump when they cross)
      const kick = lerp(own, lost, smooth((Math.abs(lost) - Math.abs(own)) / 0.8));
      const pivot = this.bodyPivot;
      const tilt = Math.hypot(wrapAngle(pivot.rotation.x), wrapAngle(pivot.rotation.z));
      const high = pivot.position.y + this.root.position.y;
      const air = smooth((high + tilt * 0.45 - 0.1) / 0.45);
      // the push off: the tips stay down on the grass while the body leaves it, then come along
      const down = -clamp(high, 0, 0.24);
      const at = {};
      for (const s of ['L', 'R']) at[s] = CINE_PLANT[s].map((v, i) => lerp(i === 1 ? down : v, CINE_FLY[s][i], air));
      let f = {
        p: { legL: kick, kneeL: clamp(kick, 0, 1.6) * 0.55, legR: 0.1 + lost * 0.25, lean: 0.07 * (1 - air), nod: 0 },
        g: 0,
        h: this.amp.figure.dims.hipY,
        tips: at,
      };
      // two legs striding against each other are a run-up: ours runs on the crutches
      const a = Math.abs(own);
      const b = Math.abs(lost);
      if (own * lost < 0) {
        const run = smooth((Math.min(a, b) / Math.max(a, b) - 0.6) / 0.3) * smooth((Math.max(a, b) - 0.1) / 0.25) * (1 - air);
        if (run > 0) {
          this._cinePhase += step * 1.7;
          f = mix(f, AMP_CLIPS.run.sample(this._cinePhase * AMP_CLIPS.run.duration), run);
        }
      }
      this.amp.group.updateWorldMatrix(true, false); // (frame() does the figure itself)
      this.amp.frame(f);
    }

    triggerFoulFall(dur = 1.25) {
      this._fall = { t: 0, dur: Math.max(0.9, dur), hold: false };
      this._shot = null;
    }

    holdFall(on = true) {
      if (!this._fall) return false;
      this._fall.hold = Boolean(on);
      return true;
    }

    _animate(state, step, { match = null } = {}) {
      this._t += step;
      const speed = Number.isFinite(state.speed) ? state.speed : Math.hypot(state.vel?.x || 0, state.vel?.z || 0);
      const fx = Math.sin(this.curYaw);
      const fz = Math.cos(this.curYaw);
      const vf = (state.vel?.x || 0) * fx + (state.vel?.z || 0) * fz;
      const vs = (state.vel?.x || 0) * fz - (state.vel?.z || 0) * fx;
      this._run += (smooth((speed - 0.25) / 1.3) - this._run) * (1 - Math.exp(-12 * step));
      const cadence = clamp(0.75 + speed * 0.26, 0.9, 2.6);
      this._phase += step * cadence * (vf < -0.6 ? -1 : 1) * (speed > 0.25 ? 1 : 0);

      const kickT = state.kickTimer || 0;
      const stunT = state.stunTimer || 0;
      // (state.noFall: robbed cleanly by SUPER ODBIÓR, he stays on his crutches)
      if (stunT > this._stunWas + 0.04 && !this._fall && !this.isGK && !state.noFall) this.triggerFoulFall(Math.max(0.9, Math.min(1.4, stunT + 0.4)));
      this._stunWas = stunT;

      let f = this.isGK ? this._keeperFrame(state, step, speed, vs, match) : this._fieldFrame(state, step, speed);
      if (state.skillMove && !this.isGK) f = ampSkillFrame(f, state.skillMove, this.stumpRight); // zwody
      // a volley or an overhead kick off a cross (aerials.js): the clip's contact on the engine's
      const air = state.aerial;
      if (air && !this.isGK) {
        const clip = air.kind === 'volley' ? AMP_CLIPS.volley : AMP_CLIPS.bicycle;
        const t = clamp(clip.contact + (air.t - air.contactT) * 1.2, 0, clip.duration);
        f = mix(f, clip.sample(t), smooth(air.t / 0.12));
        this._shot = null;
      }

      if (kickT > this._kickWas + 0.04 && !this._fall && !air && !(this.isGK && this._dive)) {
        if (this.isGK) this._shot = { t: 0 };
        else {
          const { clip, w } = shotClip(state, match);
          this._shot = { clip, w, t: Math.max(0, clip.contact - 0.07) }; // (the ball has just left the boot)
        }
      }
      this._kickWas = kickT;
      if (this._shot && !this.isGK) {
        const s = this._shot;
        s.t += step * 1.35;
        const d = s.clip.duration;
        if (s.t >= d) this._shot = null;
        else {
          const w = s.w * smooth((s.t - (s.clip.contact - 0.07)) / 0.06 + 0.35) * (1 - smooth((s.t - d * 0.62) / (d * 0.38)));
          f = mix(f, s.clip.sample(s.t), w);
        }
      } else if (this._shot) {
        // the keeper's kick / throw: a swing of one leg
        this._shot.t += step;
        const u = this._shot.t / 0.55;
        if (u >= 1) this._shot = null;
        else {
          const k = Math.sin(Math.PI * u);
          f = mix(f, { ...READY, p: { ...READY.p, legL: -1.25, kneeL: 0.2, legR: 0.1, lean: -0.05, armL: -0.3, sprL: 1.4 } }, k);
        }
      }

      const tackleT = state.tackleTimer || 0;
      if (!this.isGK && tackleT > this._tackleWas + 0.04 && !this._fall) this._poke = { t: 0 };
      this._tackleWas = tackleT;
      if (this._poke) {
        const t = (this._poke.t += step);
        if (t >= 0.46) this._poke = null;
        else f = mix(f, POKE, smooth(t / 0.07) * (1 - smooth((t - 0.26) / 0.2)));
      }

      if (this._fall) {
        const s = this._fall;
        if (!s.hold) s.t += step;
        else s.t = Math.min(s.t + step, s.dur * 0.55);
        const u = s.t / s.dur;
        if (u >= 1) this._fall = null;
        else f = mix(f, FALLEN, smooth(u / 0.2) * (1 - smooth((u - 0.68) / 0.32)));
      }

      f = this._sorrowFrame(f, step, match);

      // (a super strike tips the pivot: the frames below are upright)
      this.bodyPivot.rotation.set(0, 0, 0);
      this.bodyPivot.position.set(0, 0, 0);
      this.amp.group.updateWorldMatrix(true, false); // (frame() does the figure itself)
      this.amp.frame(f);
      this._updateFace(state, step, { match, speed, gkPose: state.gkPose || null, diving: Boolean(this._dive) });
      return 0;
    }

    _sorrowFrame(f, step, match) {
      const scored = match?.lastGoal?.team;
      const score = match?.score;
      const lost = match?.phase === 'fulltime' && score && score[this.team] < score[this.team === 'red' ? 'blue' : 'red'];
      if (!lost && !(match?.phase === 'goal' && scored && scored !== this.team)) {
        this._sorrow = null;
        this.sorrowKind = null; // (the camera's choice for this goal only: celebrations.js)
        return f;
      }
      const s = (this._sorrow ||= { t: 0, kind: Math.floor(Math.random() * SORROW.length), wait: Math.random() * 0.6 });
      s.t += step;
      const w = smooth((s.t - s.wait) / 0.5);
      if (w <= 0) return f;
      // standing: the whole pose; still on the move: only the head goes down
      const still = 1 - this._run;
      const sad = this.isGK ? SORROW_GK : SORROW[this.sorrowKind ?? s.kind];
      const out = mix(f, sad, w * still);
      const shake = Math.sin(s.t * 2.3 + s.wait * 9) * 0.22 * w;
      return { ...out, p: { ...out.p, nod: (out.p.nod || 0) + 0.4 * w * this._run, head: (out.p.head || 0) + shake } };
    }

    _fieldFrame(state, step, speed) {
      const breath = Math.sin(this._t * 2.1) * 0.012;
      const stand = { ...STAND, p: { ...STAND.p, lean: STAND.p.lean + breath } };
      if (this._run < 0.01) return stand;
      const run = AMP_CLIPS.run.sample(this._phase * AMP_CLIPS.run.duration);
      return mix(stand, run, this._run);
    }

    _keeperFrame(state, step, speed, vs, match) {
      const pose = state.gkPose || null;
      const anim = String(state.animState || '').toLowerCase();
      const dir = Math.sign(state.diveDir || 0);
      const diving = pose !== 'hold' && (pose === 'smother' || pose === 'down' || anim === 'dive' || Math.abs(state.diveDir || 0) > 0.1);
      let base;
      if (pose === 'hold') base = HOLD;
      else if (this._run > 0.01) base = mix(READY, keeperStep(this._phase * 1.35, clamp(speed / 3, 0.3, 1), clamp(vs / Math.max(speed, 0.5), -1, 1)), this._run);
      else base = { ...READY, p: { ...READY.p, lean: READY.p.lean + Math.sin(this._t * 3.2) * 0.02 } };

      if (diving) {
        if (!this._dive) {
          // the side of the dive against the side of the one arm: the same clip or the reach across
          const s = Math.sin(this.curYaw);
          const d = dir || 1;
          const toRight = (Math.abs(s) > 0.2 ? Math.sign(s * d) : attackDir(this.team) > 0 ? d : -d) > 0;
          const armRight = !this.stumpRight;
          const y = state.gkSaveY || 0;
          const toArm = toRight === armRight;
          const clip = !dir ? AMP_CLIPS.low : y > 2.2 ? AMP_CLIPS.tip : !toArm ? AMP_CLIPS.across : y < 0.75 ? AMP_CLIPS.low : AMP_CLIPS.far;
          this._dive = { clip, t: 0.2 };
        }
        const dv = this._dive;
        dv.t = Math.min(dv.clip.duration * 0.92, dv.t + step * 1.25);
        // (tip ends standing: hold it in the air while the engine still has him diving)
        if (dv.clip === AMP_CLIPS.tip) dv.t = Math.min(dv.t, 0.92);
        // the clip is mirrored for a missing left arm, the dive's travel is the engine's: no x of its own
        dv.frame = { ...dv.clip.sample(dv.t), x: 0 };
        this._up = 0;
        return mix(base, dv.frame, smooth((dv.t - 0.2) / 0.14));
      }
      if (this._dive) {
        // back on his feet
        this._up += step / 0.5;
        if (this._up >= 1) this._dive = null;
        else return mix(this._dive.frame, base, smooth(this._up));
      }
      return base;
    }

    /** A ball held or rolled out: in the one hand. */
    handGrip(out, radius = 0.44) {
      const hand = this.stumpRight ? this.nodes.handL : this.nodes.handR;
      if (!hand) return null;
      hand.updateWorldMatrix(true, false);
      const m = hand.matrixWorld.elements;
      out.x = m[12];
      out.y = m[13] - radius * 0.3;
      out.z = m[14];
      return out;
    }
  }
  classes.set(Base, AmpPlayerVisual);
  return AmpPlayerVisual;
}

/**
 * playerMesh.js createPlayerVisual for an AMP FUTBOL player (playerData.amp: 'red' | 'blue', his side).
 * o: { id, team, slot, isGK, playerData, face, modelFacingYawOffset, limbSwingSign, shadowTex,
 * maxAnisotropy, height, gui }
 */
export function createAmpVisual(Base, o) {
  const { id, team, slot, isGK, playerData, face, maxAnisotropy, height, gui } = o;
  const keeper = Boolean(isGK || playerData.isGK);
  const side = playerData.stumpSide || (keeper ? 'L' : 'R');
  const kits = AMP_KITS[playerData.amp] || AMP_KITS.red;
  const color = keeper ? kits.keeper : kits.field;
  const hex = AMP_COLORS[color] || color;
  const rivals = playerData.amp === 'blue';
  const shorts = (!keeper && kits.shorts) || null; // (Calcio's white shorts)
  const textures = getAmpKitTextures(color, playerData, { logoLeg: !keeper && side === 'L' ? 'R' : 'L', maxAnisotropy, plain: rivals, shorts, wordmark: rivals && !keeper ? 'CALCIO' : null });
  textures.face = face.texture;
  const field = AMP_COLORS[kits.field] || kits.field;
  const amp = createAmpFigure({
    role: keeper ? 'keeper' : 'player',
    side,
    textures,
    colors: { skin: playerData.skinHex, hair: playerData.hairHex, jersey: hex, glove: '#1B2028', bootStripe: hex },
    look: playerData,
    preset: 'standard',
    height,
    crutch: { lower: field }, // (the rule: the crutches in the colour of the socks)
    maxAnisotropy,
  });
  const Visual = ampClass(Base);
  const visual = new Visual(
    {
      id,
      team,
      slot,
      isGK: keeper,
      playerData,
      modelRoot: amp.group,
      rigNodes: amp.figure.nodes,
      modelFacingYawOffset: o.modelFacingYawOffset,
      limbSwingSign: o.limbSwingSign,
      shadowTex: o.shadowTex,
      faceController: face,
      gui,
    },
    amp
  );
  visual.ownedMaterials = amp.figure.materials;
  visual.kitColor = amp.figure.materials[1]?.color?.clone?.() || visual.kitColor;
  visual.kitColor?.set?.(hex);
  visual.partColors = { jersey: hex, shorts: shorts || hex, socks: hex, skin: playerData.skinHex, hair: playerData.hairHex, boot: '#181C22', bootStripe: hex, glove: keeper ? '#1B2028' : null, longSleeves: keeper };
  visual.ampFrameInit = () => amp.pose(keeper ? 'ready' : 'stand');
  visual.ampFrameInit();
  return visual;
}
