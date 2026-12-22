// STADION, KTÓRY REAGUJE NA GRĘ — the stands live with the play, as PRESENTATION ONLY.
//
// Before this the crowd answered to events (a goal, a near miss, a whistle). This device watches the play itself:
//   rise    a home player through on goal: the stand behind that goal gets up first and it runs round the ground;
//   hush    the home penalty before it is struck (and, half as strong, a visitor through on goal): the singing
//           dies away, fans stand still, hands on their heads or clasped;
//   whistle the visitors keep the ball in their own half without going anywhere, or take their time over a dead
//           ball: whistles from the stands, louder the longer it lasts; and before a visitors' penalty;
//   swell   the home side keeps the visitors penned in: the singing grows and the stands clap along, faster and faster.
// MECZ WE DWÓCH and online have a person on each side (`neutral`): the stands get up for both, go quiet before
// every penalty and whistle whoever wastes time.
//
// It READS ONLY the frame's state and writes nothing back (no engine field, no input, no Math.random): the match,
// the online server and the replays are exactly as without it (scripts/test_crowd_play.mjs). Off in ROZWAŁKA,
// blind futbol (the hall is silent by rule), training, and with ?trybuny=0.
//
// Out: audio.setCrowdPlay (the singing's level), audio.playCrowdWhistles, StadiumCrowd.setPlay (poses).
import { PITCH } from './constants.js';

export const CROWD_PLAY = Object.freeze({
  // through on goal
  RUN_DIST: 25, // the carrier no further than this from the goal...
  RUN_WIDE: 13, // ...and no wider than this
  LANE: 3.1, // an opponent this near his way to the goal still stops him
  BEHIND: 0.8, // (goal-side by at least this much)
  RUN_SPEED: 2.2, // towards the goal, unless he is already NEAR it
  NEAR: 13,
  RUN_SEC: 0.18, // it has to look like it for this long (no twitching on every bounce)
  RUN_KEEP: 0.55, // and lasts this long after (the shot, the ball ahead of his foot)
  RIVAL_HUSH: 0.5,
  // time wasting
  WASTE_LEAD: 5.5, // s before the first whistles: the visitors lead...
  WASTE_LEVEL: 8, // ...or it is level in the 2nd half...
  WASTE_ELSE: 14, // ...or otherwise
  WASTE_FULL: 5, // s from the first whistles to all of them
  WASTE_FORGET: 3, // how many times faster it is forgotten than it builds
  WHISTLE_EVERY: 2.8, // s between bursts at first...
  WHISTLE_FAST: 1.5, // ...and at full strength
  // home pressure
  PRESS_X: 6, // the ball this far into the visitors' half
  PRESS_SEC: 2.6, // to the full swell
  PRESS_OFF: 2.5, // s to die away
  // easing, 1/s (up, down)
  RISE_RATE: [2.6, 1.5],
  HUSH_RATE: [2.2, 7], // (gone at the strike: the roar or the groan comes on top)
  WHISTLE_RATE: [2, 2.5],
  // the singing's level
  LEVEL_HUSH: 0.8, // cut by this share at the full hush
  LEVEL_SWELL: 0.35,
  LEVEL_RISE: 0.55,
  LEVEL_WHISTLE: 0.3, // (it drops a little under the whistles)
});
const C = CROWD_PLAY;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const other = (team) => (team === 'red' ? 'blue' : 'red');

const ownerOf = (state) => state?.players?.find((p) => p.hasBall && !p.sentOff) || null;

/** Which way `team` attacks in this frame's state (+1 / -1). */
export function dirOf(state, team) {
  const d = state?.attackDir?.[team];
  return Number.isFinite(d) && d !== 0 ? Math.sign(d) : team === 'red' ? 1 : -1;
}

/** The outfield player on the ball with nobody but the keeper between him and the goal, or null. Pure. */
export function throughOnGoal(state) {
  if (state?.phase !== 'playing' || state.shootout) return null;
  const c = ownerOf(state);
  if (!c || c.isGK || c.stunTimer > 0) return null;
  const d = dirOf(state, c.team);
  const dx = d * PITCH.HALF_LENGTH - c.pos.x;
  const dz = -c.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > C.RUN_DIST || Math.abs(c.pos.z) > C.RUN_WIDE || dx * d < 1) return null;
  if (dist > C.NEAR && ((c.vel?.x || 0) * dx + (c.vel?.z || 0) * dz) / dist < C.RUN_SPEED) return null;
  for (const p of state.players) {
    if (p.team === c.team || p.isGK || p.hidden || p.sentOff) continue;
    const px = p.pos.x - c.pos.x;
    const pz = p.pos.z - c.pos.z;
    const along = (px * dx + pz * dz) / dist;
    if (along < C.BEHIND || along > dist) continue;
    if (Math.abs(px * dz - pz * dx) / dist < C.LANE && !(p.stunTimer > 0.4)) return null;
  }
  return c;
}

/** The penalty waiting to be struck: the team taking it, or null. Pure. */
export function penaltyWaiting(state) {
  const sp = state?.phase === 'set_piece' ? state.setPiece : null;
  return sp?.type === 'penalty' ? sp.team : null;
}

/** Seconds the visitors may keep it before the stands have had enough. Pure. */
export function patience(state, team) {
  const mine = Number(state?.score?.[team]) || 0;
  const theirs = Number(state?.score?.[other(team)]) || 0;
  if (mine > theirs) return C.WASTE_LEAD;
  if (mine === theirs && (Number(state?.half) || 1) >= 2) return C.WASTE_LEVEL;
  return C.WASTE_ELSE;
}

/** Is `team` standing on the ball this frame: in its own half, or over a dead ball of its own? Pure. */
export function wastingTeam(state) {
  if (!state || state.shootout) return null;
  if (state.phase === 'set_piece') {
    const sp = state.setPiece;
    return sp && (sp.type === 'goal_kick' || sp.type === 'throw_in' || sp.type === 'corner') ? sp.team : null;
  }
  if (state.phase !== 'playing') return null;
  const team = ownerOf(state)?.team || state.ball?.lastTouchTeam;
  if (!team) return null;
  return state.ball.pos.x * dirOf(state, team) < 0 ? team : null;
}

export class CrowdPlay {
  /**
   * @param {object} o
   * @param {object} [o.audio] SoundManager: setCrowdPlay(level), playCrowdWhistles(strength, opts)
   * @param {(play:object)=>void} [o.onPlay] the poses, every frame (world.setCrowdPlay)
   */
  constructor({ audio = null, onPlay = null, enabled = true } = {}) {
    this.audio = audio;
    this.onPlay = onPlay;
    this.enabled = enabled;
    this.out = { rise: 0, endX: 0, hush: 0, whistle: 0, swell: 0 };
    this._clear();
  }

  _clear() {
    this._runT = 0;
    this._keepT = 0;
    this._runTeam = null;
    this._wasteT = 0;
    this._wasteTeam = null;
    this._whistleIn = 0;
    Object.assign(this.out, { rise: 0, hush: 0, whistle: 0, swell: 0 });
  }

  reset() {
    this._clear();
    this._push();
  }

  /** The singing's level for these moods (1 = as usual). */
  get level() {
    const o = this.out;
    return (1 + C.LEVEL_SWELL * o.swell + C.LEVEL_RISE * o.rise) * (1 - C.LEVEL_HUSH * o.hush) * (1 - C.LEVEL_WHISTLE * o.whistle);
  }

  _push() {
    this.audio?.setCrowdPlay?.(this.level);
    this.onPlay?.(this.out);
  }

  /**
   * @param {object} state the frame's state
   * @param {number} dt real seconds
   * @param {{hold?:boolean, paused?:boolean, neutral?:boolean}} [o] hold: a replay, a film or a mode without it
   * (everything eases out); neutral: a person on each side
   */
  update(state, dt, { hold = false, paused = false, neutral = false } = {}) {
    if (!this.enabled || paused || state?.paused || !(dt > 0)) return this.out;
    const step = Math.min(dt, 0.1);
    const live = !hold && state && !state.mayhem && !state.blind;
    const pen = live ? penaltyWaiting(state) : null;

    // through on goal: seen for a moment, and kept through the shot
    const run = live ? throughOnGoal(state) : null;
    if (run) {
      if (this._runTeam !== run.team) this._runT = 0;
      this._runTeam = run.team;
      this._runT += step;
      if (this._runT >= C.RUN_SEC) this._keepT = C.RUN_KEEP;
    } else {
      this._runT = 0;
      this._keepT = live && state.phase === 'playing' ? Math.max(0, this._keepT - step) : 0;
    }
    const running = this._keepT > 0 ? this._runTeam : null;
    const homeRun = running && (neutral || running === 'red');
    if (homeRun && this.out.rise < 0.05) this.out.endX = dirOf(state, running) * PITCH.HALF_LENGTH;

    // time wasting
    const w = live ? wastingTeam(state) : null;
    const slow = w && (neutral || w === 'blue') ? w : null;
    if (slow && slow !== this._wasteTeam) {
      this._wasteTeam = slow;
      this._wasteT = 0;
    }
    if (slow) this._wasteT += step;
    else this._wasteT = Math.max(0, this._wasteT - step * C.WASTE_FORGET);
    const waste = slow ? clamp01((this._wasteT - patience(state, slow)) / C.WASTE_FULL + 0.25) * (this._wasteT >= patience(state, slow) ? 1 : 0) : 0;

    // the home side pressing
    const att = live && state.phase === 'playing' ? ownerOf(state)?.team || state.ball?.lastTouchTeam : null;
    const pressing = att && (neutral || att === 'red') && state.ball.pos.x * dirOf(state, att) > C.PRESS_X;

    const o = this.out;
    const ease = (key, target, [up, down]) => {
      const r = target > o[key] ? up : down;
      o[key] += (target - o[key]) * (1 - Math.exp(-r * step));
      if (target === 0 && o[key] < 0.004) o[key] = 0;
    };
    ease('rise', homeRun ? 1 : 0, C.RISE_RATE);
    ease('hush', pen && (neutral || pen === 'red') ? 1 : running && !homeRun ? C.RIVAL_HUSH : 0, C.HUSH_RATE);
    ease('whistle', pen && !neutral && pen === 'blue' ? 1 : waste, C.WHISTLE_RATE);
    o.swell = clamp01(o.swell + (pressing ? step / C.PRESS_SEC : -step / C.PRESS_OFF));

    // bursts of whistles while the mood lasts
    if (o.whistle > 0.15 && (waste > 0 || pen)) {
      this._whistleIn -= step;
      if (this._whistleIn <= 0) {
        this.audio?.playCrowdWhistles?.(0.25 + 0.55 * o.whistle, { groan: false });
        this._whistleIn = C.WHISTLE_EVERY + (C.WHISTLE_FAST - C.WHISTLE_EVERY) * o.whistle;
      }
    } else {
      this._whistleIn = 0;
    }
    this._push();
    return o;
  }
}
