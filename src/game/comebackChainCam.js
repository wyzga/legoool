// POWROTY NA REYMONTA, Malmö 1979 (comebackMode.js 'lob' kind with a chain): the whole action on a film
// camera on the pitch instead of the TV one, shot by shot, each following the state of the lob:
//
//   pass     (a chain pass: carry, then the ball rolling) over the carrier's shoulder looking at the man it
//            goes to, drifting round him while he waits for the press; on the pass the camera whips after the
//            ball (a quick dolly along it with a slight Dutch tilt) and lands on the receiver
//   duel     (the feint: carry) low, over their keeper's shoulder as he closes Motyczka down, face on
//   leap     (the feint: the hurdle, comebackMode.js c.leapK) low and close, orbiting the leap in deep slow
//            motion, looking up at him over the keeper going down at his feet
//   run      (round the keeper, to the cross) pulled back behind him, Kmiecik in the frame
//   cross    (the cross in the air, the ball at his volley height) low behind Kmiecik, the goal and the man
//            on the line ahead, the ball dropping in from the left; it pushes in while time all but stops
//   strike   (the volley: the strike's slow motion) close beside him at the contact, then a cut to
//   goal     low behind the corner of the net on the side of the shot, looking back at the ball coming in
//
// Each shot is a target pose; the camera eases to it (a quicker rate on a whip / cut), so the moves are
// continuous. Hands the camera back (a glide) after the shot is settled, or to the celebration's camera.
import * as THREE from 'three';
import { PITCH } from './constants.js';
import { attackDir, oppGoalX } from './sides.js';

export const CHAIN_CAM = Object.freeze({
  RATE: 4.2, // 1/s: the ease to the shot's pose
  RATE_WHIP: 10, // ...on a whip (a pass struck, the cut to the goal)
  WHIP_SEC: 0.3,
  LOOK_RATE: 6.5,
  // pass
  PASS_BACK: 7.0,
  PASS_SIDE: 2.6,
  PASS_UP: 3.4,
  PASS_ORBIT: 0.38, // rad over a carry: the drift round him
  PASS_FOV: 42,
  ROLL_BACK: 6.6,
  ROLL_SIDE: 3.0,
  ROLL_UP: 3.7,
  ROLL_FOV: 40,
  ROLL_TILT: 0.06, // rad: the Dutch tilt on the pass, easing out
  // duel: side-on, the gap closing between them
  DUEL_R: 7.2,
  DUEL_UP: 1.7,
  DUEL_FOV: 36,
  // leap: low, side-on, orbiting
  LEAP_R: 6.4,
  LEAP_UP: 0.45,
  LEAP_ARC: 0.85, // rad of orbit over the leap
  LEAP_FOV: 35,
  // run to the cross
  RUN_AHEAD: 6.0,
  RUN_UP: 2.0,
  RUN_SIDE: 2.2,
  RUN_FOV: 40,
  // cross / wait
  CROSS_BACK: 5.6,
  CROSS_SIDE: 1.6,
  CROSS_UP: 2.9,
  CROSS_FOV: 42,
  WAIT_BACK: 4.6,
  WAIT_SIDE: 0.7,
  WAIT_UP: 3.0,
  WAIT_FOV: 36,
  // strike
  STRIKE_SEC: 0.5, // real s on the contact camera before the cut
  STRIKE_R: 4.2,
  STRIKE_UP: 1.0,
  STRIKE_FOV: 38,
  // goal: low, side-on to the goal mouth just in front of the line, beyond the post of the shot's side
  GOAL_FRONT: 1.2, // in front of the goal line (towards the pitch)
  GOAL_OUT: 6.0, // outside that post
  GOAL_UP: 1.15,
  GOAL_FOV: 40,
  HOLD_SEC: 1.0, // real s after the shot is settled
  HANDOVER_SEC: 0.75, // a goal: the net ripples on this camera, then the celebration has it
});
const C = CHAIN_CAM;

const v3 = () => new THREE.Vector3();

export class ComebackChainCam {
  constructor({ world, isBusy = null }) {
    this.world = world;
    this.isBusy = isBusy;
    this.active = false;
    this._pose = { position: v3(), lookAt: v3(), fov: C.PASS_FOV, roll: 0 };
    this._want = v3();
    this._look = v3();
    this._seq = null;
    this._shot = null;
    this._whip = 0;
    this._tilt = 0;
    this._strikeT = 0;
    this._hold = 0;
    this._busyT = 0;
    this._orbit0 = null;
    this._lastKey = '';
  }

  /** Each frame in the comeback branch (before world.syncState). dt: real s (0 when paused). */
  update(comeback, engine, dt) {
    const q = comeback?.lob;
    const playing = Boolean(comeback?.active && comeback.state === 'play' && q?.chain && engine);
    if (!playing) return this.cancel();
    if (this.active && q !== this._seq) this.cancel();
    if (!this.active) {
      if (this._seq === q) return; // (this go's camera has already been handed back)
      this._start(q);
    }
    const cc = this.world.cameraController;
    if (cc?.cinematic && cc.cinematic !== this._pose) {
      // a replay / the celebration took the camera: let go quietly
      this.active = false;
      this._restoreLook();
      return;
    }
    if (this.isBusy?.()) {
      this._busyT += dt || 0;
      if (this._busyT >= C.HANDOVER_SEC) return this.cancel({ handOver: true });
    }
    if (q.resolved) {
      this._hold += dt || 0;
      if (this._hold >= C.HOLD_SEC) return this.cancel();
    }
    this._frame(comeback, engine, q, dt || 0);
  }

  _start(q) {
    this.active = true;
    this._seq = q;
    this._hold = 0;
    this._busyT = 0;
    this._strikeT = 0;
    this._whip = 0;
    this._tilt = 0;
    this._camSet = false;
    this._lastKey = '';
    this._orbit0 = null;
    this.world.hideDecor = true; // no rings / name tags
    this.world.postfx?.setCinematic?.(0.7, { duration: 0.25 });
  }

  _player(engine, id) {
    return id == null ? null : engine.players.find((p) => p.id === id) || null;
  }

  _bySlug(engine, slug) {
    return engine.players.find((p) => String(p.data?.slug || '').toLowerCase() === slug) || null;
  }

  /** The shot this frame: its key (a change = a whip) and its target pose. */
  _frame(comeback, engine, q, dt) {
    const L = comeback.scenario.lob;
    const c = q.chain;
    const ball = engine.ball;
    const hero = this._player(engine, q.heroId);
    const gk = this._player(engine, q.gkId);
    const a = attackDir('red');
    const G = { x: oppGoalX('red'), z: 0 };
    const want = this._want;
    const look = this._look;
    let fov = C.PASS_FOV;
    let key = '';
    let tilt = 0;
    let focus = null; // what the lens is sharp on (the man / the ball)

    if (!c.done && !q.struck && q.phase === 'chain') {
      const step = L.chain[Math.min(c.i, L.chain.length - 1)];
      const by = this._bySlug(engine, step.by);
      const rec = this._bySlug(engine, step.to);
      const dribble = step.kind === 'dribble';
      if (c.fail) {
        // a failed pass / feint: hold the angle, watch the ball (the whistle comes)
        key = this._lastKey;
        focus = ball.pos;
        want.copy(this._pose.position);
        look.set(ball.pos.x, 0.8, ball.pos.z);
        fov = this._pose.fov;
      } else if (dribble && c.sub === 'round' && c.leapK != null && c.leapK < 1.08 && by) {
        // the leap: low, close, orbiting him in deep slow motion
        key = 'leap';
        focus = by.pos;
        const kp = gk?.pos || by.pos;
        if (this._orbit0 == null) {
          // start where the duel camera was (side-on from the pitch), then swing round the leap
          const p = this._pose.position;
          this._orbit0 = Math.atan2(p.z - by.pos.z, p.x - by.pos.x);
          this._orbitDir = Math.sign(by.pos.z || 1) * a;
        }
        const k = Math.max(0, Math.min(1, c.leapK));
        const ang = this._orbit0 + C.LEAP_ARC * (k * k * (3 - 2 * k)) * this._orbitDir;
        const cx = by.pos.x * 0.7 + kp.x * 0.3;
        const cz = by.pos.z * 0.7 + kp.z * 0.3;
        want.set(cx + Math.cos(ang) * C.LEAP_R, C.LEAP_UP, cz + Math.sin(ang) * C.LEAP_R);
        look.set(cx, 0.7 + (by.pos.y || 0) * 0.7, cz);
        fov = C.LEAP_FOV;
      } else if (dribble && c.sub === 'round' && by) {
        // round him and on to the cross: pulled back behind him, Kmiecik in the frame
        key = 'run';
        focus = by.pos;
        // ahead of him: he comes out of the leap towards the lens, their keeper sprawled behind him
        const d = gk ? this._dir(gk.pos, by.pos) : this._dir(by.pos, hero?.pos || G);
        const s = this._side(d, by.pos);
        want.set(by.pos.x + d.x * C.RUN_AHEAD + s.x * C.RUN_SIDE, C.RUN_UP, by.pos.z + d.z * C.RUN_AHEAD + s.z * C.RUN_SIDE);
        look.set(by.pos.x - d.x * 1.2, 0.8, by.pos.z - d.z * 1.2);
        fov = C.RUN_FOV;
      } else if (dribble && by && gk) {
        // the duel: over the keeper's shoulder as he closes him down
        key = 'duel';
        focus = by.pos;
        const d = this._dir(by.pos, gk.pos); // from Motyczka to the keeper
        const s = this._side(d, by.pos); // (the pitch side of them: nothing between us and the duel)
        const mx = (by.pos.x + gk.pos.x) / 2;
        const mz = (by.pos.z + gk.pos.z) / 2;
        want.set(mx + s.x * C.DUEL_R - d.x * 1.2, C.DUEL_UP, mz + s.z * C.DUEL_R - d.z * 1.2);
        look.set(mx, 0.85, mz);
        fov = C.DUEL_FOV;
      } else if (by && rec) {
        const d = this._dir(by.pos, rec.pos);
        const s = this._side(d, by.pos);
        if (c.sub === 'carry') {
          // over his shoulder, drifting round him while he waits for the press
          key = `carry${c.i}`;
          focus = by.pos;
          const k = Math.min(1, (c.pm || 0) / 0.9);
          const orb = C.PASS_ORBIT * k * (s.sign || 1);
          const bx = -d.x * Math.cos(orb) + d.z * Math.sin(orb);
          const bz = -d.z * Math.cos(orb) - d.x * Math.sin(orb);
          want.set(by.pos.x + bx * C.PASS_BACK + s.x * C.PASS_SIDE, C.PASS_UP, by.pos.z + bz * C.PASS_BACK + s.z * C.PASS_SIDE);
          look.set(by.pos.x * 0.45 + rec.pos.x * 0.55, 0.9, by.pos.z * 0.45 + rec.pos.z * 0.55);
          fov = C.PASS_FOV;
        } else {
          // the ball on its way: the camera rides along after it, on to the receiver
          key = `roll${c.i}`;
          focus = ball.pos;
          want.set(ball.pos.x - d.x * C.ROLL_BACK + s.x * C.ROLL_SIDE, C.ROLL_UP, ball.pos.z - d.z * C.ROLL_BACK + s.z * C.ROLL_SIDE);
          look.set(ball.pos.x * 0.4 + rec.pos.x * 0.6, 0.8, ball.pos.z * 0.4 + rec.pos.z * 0.6);
          fov = C.ROLL_FOV;
          tilt = C.ROLL_TILT * (s.sign || 1);
        }
      }
    } else if (!q.struck && hero) {
      // the cross in the air / at his volley height: low behind him, the goal ahead, pushing in on the wait
      const waiting = q.phase === 'wait';
      key = waiting ? 'wait' : 'cross';
      focus = hero.pos;
      const d = this._dir(hero.pos, G);
      // his right shoulder (the cross drops in from the left of the frame)
      const r = this._right(d);
      const back = waiting ? C.WAIT_BACK : C.CROSS_BACK;
      const side = waiting ? C.WAIT_SIDE : C.CROSS_SIDE;
      want.set(hero.pos.x - d.x * back + r.x * side, waiting ? C.WAIT_UP : C.CROSS_UP, hero.pos.z - d.z * back + r.z * side);
      const bw = waiting ? 0.45 : 0.25;
      look.set(hero.pos.x * (0.55 - bw * 0.5) + G.x * 0.45 + ball.pos.x * bw * 0.5, 1.0, hero.pos.z * (0.55 - bw * 0.5) + G.z * 0.45 + ball.pos.z * bw * 0.5);
      fov = waiting ? C.WAIT_FOV : C.CROSS_FOV;
    } else if (q.struck) {
      this._strikeT += dt;
      const strikeAt = q.strikeAt || hero?.pos || ball.pos;
      if (this._strikeT < C.STRIKE_SEC && !q.resolved) {
        // the contact: close beside him, low, the ball leaving his foot
        key = 'strike';
        const d = this._dir(strikeAt, G);
        const l = this._left(d);
        want.set(strikeAt.x + l.x * C.STRIKE_R + d.x * 0.6, C.STRIKE_UP, strikeAt.z + l.z * C.STRIKE_R + d.z * 0.6);
        look.set(ball.pos.x, Math.max(0.6, ball.pos.y), ball.pos.z);
        fov = C.STRIKE_FOV;
      } else {
        // the cut: low behind the corner of the net on the side of the shot, the ball coming in
        key = 'goal';
        const n = q.plan?.n ?? PITCH.GOAL_HALF_WIDTH * 0.6;
        const side = Math.sign(n) || 1;
        const z = -a * side * (PITCH.GOAL_HALF_WIDTH + C.GOAL_OUT);
        want.set(G.x - a * C.GOAL_FRONT, C.GOAL_UP, z);
        // the goal mouth and the ball: it comes in across the frame into the corner
        look.set(ball.pos.x * 0.5 + G.x * 0.5, Math.max(0.7, Math.min(1.6, ball.pos.y)), ball.pos.z * 0.5 + -a * side * PITCH.GOAL_HALF_WIDTH * 0.2);
        fov = C.GOAL_FOV;
      }
    } else {
      return;
    }

    const pose = this._pose;
    if (!this._camSet) {
      pose.position.copy(want);
      pose.lookAt.copy(look);
      pose.fov = fov;
      pose.roll = 0;
      this._camSet = true;
      this._lastKey = key;
      this.world.cameraController?.setCinematic?.(pose);
    } else {
      if (key !== this._lastKey) {
        this._lastKey = key;
        if (key !== 'leap') this._orbit0 = null;
        // a cut for the goal camera, a whip for the rest
        if (key === 'goal') {
          pose.position.copy(want);
          pose.lookAt.copy(look);
          pose.fov = fov;
          this.world.postfx?.pulse?.('cut', 1);
        } else this._whip = C.WHIP_SEC;
      }
      this._whip = Math.max(0, this._whip - dt);
      const rate = this._whip > 0 ? C.RATE_WHIP : key === 'leap' ? C.RATE * 1.6 : C.RATE;
      const pa = 1 - Math.exp(-rate * dt);
      const la = 1 - Math.exp(-(this._whip > 0 ? C.RATE_WHIP * 1.3 : C.LOOK_RATE) * dt);
      pose.position.lerp(want, pa);
      pose.lookAt.lerp(look, la);
      pose.fov += (fov - pose.fov) * pa;
      // the tilt: in on a pass, out again
      this._tilt += (tilt - this._tilt) * (1 - Math.exp(-(tilt ? 6 : 3) * dt));
      pose.roll = this._tilt;
    }
    this.world.postfx?.setFocus?.(focus || ball.pos, 1);
  }

  /** Unit vector from a to b on the ground. */
  _dir(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  }

  /** The perpendicular to d pointing in towards the middle of the pitch from p (sign: which way it turned). */
  _side(d, p) {
    let x = -d.z;
    let z = d.x;
    let sign = 1;
    if (x * -p.x + z * -p.z < 0) {
      x = -x;
      z = -z;
      sign = -1;
    }
    return { x, z, sign };
  }

  /** His right as he faces along d (y up): forward × up = (−d.z, d.x). */
  _right(d) {
    return { x: -d.z, z: d.x };
  }

  _left(d) {
    const r = this._right(d);
    return { x: -r.x, z: -r.z };
  }

  _restoreLook() {
    this.world.hideDecor = false;
    this.world.postfx?.setCinematic?.(null, { duration: 0.3 });
    this.world.postfx?.setFocus?.(null);
  }

  /** handOver: a celebration's camera takes over (no glide back to the game camera). */
  cancel({ handOver = false } = {}) {
    if (!this.active) return;
    this.active = false;
    const cc = this.world.cameraController;
    if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: !handOver });
    this._restoreLook();
  }

  /** A new go / leaving the mode. */
  reset() {
    this.cancel();
    this._seq = null;
  }
}
