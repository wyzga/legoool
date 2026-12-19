import { t } from '../i18n.js';
import { AwansFilmStage2026, AWANS_FILM_SEC, AWANS_FILM_SOUND } from '../scene/awansFilm2026.js';

// POWROTY NA REYMONTA (scenario.victoryFilm, Wisła – Bolesław Głogów 2026): after a win the scene after the
// promotion, drawn by the game in the match's own stadium (scene/awansFilm2026.js) over the original recording.
// The scene is built and the recording decoded during the handshakes; the summary waits for the film's end or a
// skip. The recording plays through the game's crowd channel (its volume, the mute), and its clock drives the
// picture; without sound (no audio, a muted device, a failed load) the frame clock does.
const START_WAIT_SEC = 8; // after the handshakes: how long a scene / a recording still loading is waited for

export class ComebackVictoryFilm {
  constructor(audio, makeStage = (world) => new AwansFilmStage2026(world)) {
    this.audio = audio;
    this.makeStage = makeStage;
    this.stage = null;
    this.dialog = null;
  }

  prepare(scenario, score, world) {
    if (!scenario?.victoryFilm || !(score?.red > score?.blue) || this.stage || !world) return;
    const stage = this.makeStage(world);
    this.stage = stage;
    this.waited = 0;
    this.clock = 0;
    this.buffer = undefined; // undefined: still loading; null: no recording
    Promise.resolve(stage.build())
      .then((ok) => {
        if (!ok && this.stage === stage) this.finish();
      })
      .catch((err) => {
        console.warn('[ComebackVictoryFilm] the scene could not be built:', err);
        if (this.stage === stage) this.finish();
      });
    const load = this.audio?._loadLazy?.(AWANS_FILM_SOUND);
    if (!load) this.buffer = null;
    else
      Promise.resolve(load)
        .then((buf) => {
          if (this.stage === stage) this.buffer = buf || null;
        })
        .catch(() => {
          if (this.stage === stage) this.buffer = null;
        });
  }

  get active() {
    return Boolean(this.dialog);
  }

  /** Every frame (before the world renders): true while the film holds the match summary. */
  update(state, dt = 1 / 60) {
    if (!this.stage) return false;
    if (state?.phase !== 'fulltime' || state.whistleWindDown > 0) return false;
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    if (!this.active) {
      if (!this.stage.ready || this.buffer === undefined) {
        this.waited += step;
        if (this.waited <= START_WAIT_SEC) return true; // (the summary waits a moment more)
        if (!this.stage.ready) {
          this.finish();
          return false;
        }
      }
      this.show();
    }
    this.tick(step);
    return this.active;
  }

  show() {
    const dialog = document.createElement('dialog');
    this.dialog = dialog;
    dialog.className = 'cb-victory';
    dialog.setAttribute('aria-label', t('Po awansie'));
    const top = document.createElement('i');
    top.className = 'cb-film-bar is-top';
    const bot = document.createElement('i');
    bot.className = 'cb-film-bar is-bot';
    const skip = document.createElement('button');
    skip.textContent = t('Pomiń');
    skip.onclick = () => this.finish();
    dialog.oncancel = (e) => {
      e.preventDefault();
      this.finish();
    };
    dialog.append(top, bot, skip);
    document.body.append(dialog);
    document.body.classList.add('cb-victory-on');
    dialog.showModal();
    this.audio?.stopAmbient?.();
    this.startSound();
    this.clock = 0;
    this.stage.setOn(true);
  }

  startSound() {
    const ctx = this.audio?.ctx;
    const out = this.audio?.bus?.('crowd');
    if (!this.buffer || !ctx || !out || ctx.state !== 'running') return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(out);
      src.start();
      this.src = src;
      this.t0 = ctx.currentTime;
    } catch {
      this.src = null; // the frame clock runs the film
    }
  }

  tick(dt) {
    const ctx = this.audio?.ctx;
    if (this.src && ctx?.state === 'running') this.clock = ctx.currentTime - this.t0;
    else this.clock += dt;
    if (this.clock >= AWANS_FILM_SEC) {
      this.finish();
      return;
    }
    this.stage.update(this.clock);
  }

  finish(resume = true) {
    const stage = this.stage;
    if (!stage) return;
    this.stage = null;
    this.buffer = undefined;
    if (this.src) {
      try {
        this.src.stop();
        this.src.disconnect();
      } catch {
        /* already over */
      }
      this.src = null;
    }
    stage.dispose();
    if (this.dialog) {
      this.dialog.close();
      this.dialog.remove();
      this.dialog = null;
      document.body.classList.remove('cb-victory-on');
      if (resume) this.audio?.startAmbient?.();
    }
  }
}
