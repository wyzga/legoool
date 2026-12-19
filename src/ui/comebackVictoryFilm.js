import { t } from '../i18n.js';
import { AwansFilmStage2026, AWANS_FILM_SEC, AWANS_FILM_SOUND } from '../scene/awansFilm2026.js';

// POWROTY NA REYMONTA (scenario.victoryFilm, Wisła – Bolesław Głogów 2026): after a win the scene after the
// promotion, drawn by the game in the match's own stadium (scene/awansFilm2026.js) over the original recording.
// The scene is built and the recording decoded during the handshakes; the summary waits for the film's end or a
// skip. The recording plays through the game's crowd channel (its volume, the mute), and its clock drives the
// picture; without sound (no audio, a muted device, a failed load) the frame clock does.
// After a win the handshakes are cut short (CEREMONY_SEC) and the picture goes through black both ways: the
// handshakes fade out, the scene fades in, and at its end (or a skip) it fades out and the summary fades in.
const START_WAIT_SEC = 8; // after the handshakes: how long a scene / a recording still loading is waited for
export const VICTORY_FADE = Object.freeze({
  CEREMONY_SEC: 7.2, // the handshakes after the whistle (instead of whistleWindDown.js WINDDOWN_FULLTIME_SEC)
  OUT_SEC: 0.9, // the handshakes' last seconds -> black
  IN_SEC: 1.1, // black -> the scene
  END_SEC: 1.2, // the scene's last seconds -> black (the recording fades with it)
  SUMMARY_SEC: 0.7, // black -> the summary
});
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export class ComebackVictoryFilm {
  constructor(audio, makeStage = (world) => new AwansFilmStage2026(world)) {
    this.audio = audio;
    this.makeStage = makeStage;
    this.stage = null;
    this.dialog = null;
    this.veil = null; // the black between the handshakes, the scene and the summary
    this.fadeLeft = 0; // after the scene: seconds of black -> summary left
  }

  prepare(scenario, score, world, engine = null) {
    if (!scenario?.victoryFilm || !(score?.red > score?.blue) || this.stage || !world) return;
    const stage = this.makeStage(world);
    this.stage = stage;
    this.dropVeil();
    engine?.shortenFullTimeCeremony?.(VICTORY_FADE.CEREMONY_SEC);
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
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    if (!this.stage) {
      if (this.fadeLeft > 0) {
        this.fadeLeft = Math.max(0, this.fadeLeft - step);
        if (this.fadeLeft > 0) this.setVeil(this.fadeLeft / VICTORY_FADE.SUMMARY_SEC);
        else this.dropVeil();
      }
      return false;
    }
    if (state?.phase !== 'fulltime') return false;
    if (state.whistleWindDown > 0) {
      // the handshakes' last moment goes to black
      if (state.whistleWindDown < VICTORY_FADE.OUT_SEC) this.setVeil(1 - state.whistleWindDown / VICTORY_FADE.OUT_SEC);
      return false;
    }
    if (!this.active) {
      this.setVeil(1); // (black while the scene / the recording still loads)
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
    dialog.append(top, bot);
    if (this.veil) dialog.append(this.veil); // (the black over the scene and its bars, under the button)
    dialog.append(skip);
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
      const gain = ctx.createGain();
      src.connect(gain);
      gain.connect(out);
      src.start();
      this.src = src;
      this.gain = gain;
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
    const { IN_SEC, END_SEC } = VICTORY_FADE;
    const end = clamp01((this.clock - (AWANS_FILM_SEC - END_SEC)) / END_SEC);
    this.setVeil(Math.max(1 - this.clock / IN_SEC, end));
    if (this.gain) this.gain.gain.value = 1 - end;
    this.stage.update(this.clock);
  }

  /** The black over the picture (0..1): made on the first use, over everything but the film's button. */
  setVeil(opacity) {
    const o = clamp01(opacity);
    if (!this.veil) {
      if (o <= 0 || typeof document === 'undefined') return;
      const veil = document.createElement('i');
      veil.className = 'cb-veil';
      veil.setAttribute('aria-hidden', 'true');
      (this.dialog || document.body).append(veil);
      this.veil = veil;
    }
    this.veil.style.opacity = o.toFixed(3);
  }

  dropVeil() {
    this.veil?.remove();
    this.veil = null;
    this.fadeLeft = 0;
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
    this.gain?.disconnect();
    this.gain = null;
    stage.dispose();
    if (this.veil && resume) {
      // the summary comes out of black (a skip cuts to it)
      this.setVeil(1);
      document.body.append(this.veil);
      this.fadeLeft = VICTORY_FADE.SUMMARY_SEC;
    } else this.dropVeil();
    if (this.dialog) {
      this.dialog.close();
      this.dialog.remove();
      this.dialog = null;
      document.body.classList.remove('cb-victory-on');
      if (resume) this.audio?.startAmbient?.();
    }
  }
}
