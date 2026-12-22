// BLIND FUTBOL's commentator: Marcin Ryszka, recorded for the game (public/assets/audio/bf/, cut from one long
// take). One voice at a time, over MatchAudio's 'voice' bus:
//   intro   one speech over the walk out (scene/blindIntro.js sets its shots by BF_INTRO_MARKS);
//   names   the surname of whoever takes the ball: calm, or tense close to the rivals' goal; a shout at his shot;
//   saves   the keeper's name with praise;
//   goals   the scorer's name and "gol!" / "i bramka!".
// A line that matters more (goal > save > shot > tense > calm) cuts a lesser one off; a name that finds the
// voice busy is dropped (by then it is old news). Offline only, like blindAudio.js.
import { PITCH } from './constants.js';
import { oppGoalX } from './sides.js';

/** Where each part of the intro speech starts, in seconds into bf/intro.mp3, and its length. */
export const BF_INTRO_MARKS = Object.freeze({
  atmosphere: 6.1, // "Jesteśmy przy R22..."
  blindfolds: 25.13, // "Opaski zaraz pójdą na oczy..."
  joke: 30.13, // "...jak usłyszycie, że Ryszka ma piłkę..."
  eyes: 35.62, // "Zamknijcie oczy, słyszycie to?"
  play: 37.67, // "To Reymonta, gramy, zaczynamy!"
  end: 39.74,
});

export const BLIND_COMMENT = Object.freeze({
  VOL: Object.freeze({ intro: 0.5, calm: 0.5, tense: 0.6, shot: 0.65, save: 0.7, goal: 0.8 }),
  RANK: Object.freeze({ calm: 1, tense: 2, shot: 3, save: 4, goal: 5 }),
  REST: 0.45, // s of quiet after a line before another name
  SAME_MAN: 6, // s before the same man's name is said again
  HOLD: 0.18, // s he must have the ball (not a ricochet off his shin)
  TENSE_AT: 15, // m from the rivals' goal line
});

const KEEPERS = { spytkowski: 5, bednarkiewicz: 4 }; // how many save lines each has
const FIELD = ['ryszka', 'zinkow', 'lukasiewicz', 'pajor', 'jung', 'domagala', 'olech', 'krzyszkowski', 'suchocki'];

/** Every file of one man's lines (no extension, from assets/audio). Pure. */
export function commentFiles(slug) {
  const kinds = KEEPERS[slug]
    ? ['calm1', 'calm2', ...Array.from({ length: KEEPERS[slug] }, (_, i) => `save${i + 1}`)]
    : FIELD.includes(slug)
      ? ['calm1', 'calm2', 'tense', 'shot', 'goal1', 'goal2']
      : [];
  return kinds.map((k) => `bf/n_${slug}_${k}`);
}

export class BlindCommentary {
  constructor(audio) {
    this.audio = audio;
    this.active = false;
    this.line = null; // { src, gain, rank, endsAt, intro, from }
    this._quietUntil = 0;
    this._said = new Map(); // slug -> when his name was last said
    this._turn = new Map(); // slug + kind -> which take is next
    this._owner = null; // who has the ball, and since when
    this._held = 0;
    this._named = true;
  }

  _ctx() {
    return this.audio?._synthCtx?.() || null;
  }

  _buffer(name) {
    const b = this.audio?.buffers?.get(name);
    if (!b) this.audio?._loadLazy?.(name);
    return b || null;
  }

  /** Fetch ahead: the intro speech, and the names of the men who play (all of the squad when not told). */
  preload(slugs = [...Object.keys(KEEPERS), ...FIELD]) {
    this.audio?._loadLazy?.('bf/intro');
    for (const slug of slugs) for (const f of commentFiles(slug)) this.audio?._loadLazy?.(f);
  }

  setActive(on) {
    this.active = Boolean(on);
    this.stop();
    this._said.clear();
    this._owner = null;
    this._quietUntil = 0;
    if (this.active) this.preload();
  }

  get introReady() {
    return Boolean(this.audio?.buffers?.get('bf/intro'));
  }

  get speaking() {
    const ctx = this._ctx();
    return Boolean(this.line && ctx && ctx.currentTime < this.line.endsAt);
  }

  get introSpeaking() {
    return this.speaking && this.line.intro;
  }

  /** Seconds into the intro speech (the film keeps to it); null when it is not running. */
  introTime() {
    const ctx = this._ctx();
    return this.introSpeaking && ctx ? ctx.currentTime - this.line.from : null;
  }

  _play(name, vol, rank, { offset = 0, intro = false } = {}) {
    const ctx = this._ctx();
    const buf = this._buffer(name);
    if (!ctx || !buf || offset >= buf.duration) return false;
    this.stop();
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(gain);
      gain.connect(this.audio.bus('voice'));
      src.start(0, offset);
      this.line = { src, gain, rank, intro, from: ctx.currentTime - offset, endsAt: ctx.currentTime + buf.duration - offset };
    } catch {
      return false; // cosmetic
    }
    this._quietUntil = this.line.endsAt + BLIND_COMMENT.REST;
    return true;
  }

  playIntro(offset = 0) {
    return this.active && this._play('bf/intro', BLIND_COMMENT.VOL.intro, 9, { offset, intro: true });
  }

  stop() {
    const l = this.line;
    this.line = null;
    if (!l) return;
    try {
      const t = l.src.context.currentTime;
      l.gain.gain.setTargetAtTime(0, t, 0.04);
      l.src.stop(t + 0.2);
    } catch {
      // already stopped
    }
  }

  /** A line about one man. kind: calm | tense | shot | save | goal. False: not said. */
  say(slug, kind) {
    const ctx = this._ctx();
    if (!this.active || !ctx) return false;
    const rank = BLIND_COMMENT.RANK[kind];
    const now = ctx.currentTime;
    if (this.speaking && (this.line.intro || rank <= this.line.rank)) return false;
    if (rank === 1 && now < this._quietUntil) return false;
    if (rank <= 2 && now - (this._said.get(slug) ?? -99) < BLIND_COMMENT.SAME_MAN) return false;
    const files = commentFiles(slug);
    const takes = files.filter((f) => f.slice(`bf/n_${slug}_`.length).startsWith(kind));
    if (!takes.length) return false;
    const key = `${slug}:${kind}`;
    const i = this._turn.get(key) ?? Math.floor(Math.random() * takes.length);
    if (!this._play(takes[i % takes.length], BLIND_COMMENT.VOL[kind], rank)) return false;
    this._turn.set(key, i + 1);
    this._said.set(slug, now);
    return true;
  }

  handleEvent(evt, players = []) {
    if (!this.active || !evt) return;
    const slugOf = (id) => players.find((p) => p.id === id)?.data?.slug;
    if (evt.type === 'shot') this.say(slugOf(evt.playerId), 'shot');
    else if (evt.type === 'save') {
      const slug = slugOf(evt.playerId);
      if (KEEPERS[slug]) this.say(slug, 'save');
    } else if (evt.type === 'goal') {
      this._owner = null;
      if (!evt.isOwnGoal && evt.player?.slug) this.say(evt.player.slug, 'goal');
    }
  }

  /** Each frame: has somebody new got the ball? */
  update(state, dt, { paused = false, cinematic = false, intro = false } = {}) {
    if (!this.active || !state) return;
    if (intro) return; // (the film speaks for itself)
    if (paused || cinematic) {
      if (paused) this.stop();
      return;
    }
    if (state.phase !== 'playing') return;
    const p = (state.players || []).find((q) => q.hasBall);
    if (!p) return; // (a loose ball or a pass on its way: the last man stays "the one who had it")
    if (p.id !== this._owner) {
      this._owner = p.id;
      this._held = 0;
      this._named = false;
    }
    this._held += dt;
    if (this._named || this._held < BLIND_COMMENT.HOLD) return;
    this._named = true; // (said now or not at all)
    const slug = p.data?.slug;
    if (!slug) return;
    const goalX = oppGoalX(p.team);
    const close = !p.isGK && Math.abs(goalX - p.pos.x) < BLIND_COMMENT.TENSE_AT && Math.abs(p.pos.z) < PITCH.HALF_WIDTH * 0.75;
    this.say(slug, close ? 'tense' : 'calm');
  }
}
