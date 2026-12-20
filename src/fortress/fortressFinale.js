import { t } from '../i18n.js';
import chantUrl from '../scene/rynek/rynek.mp3';

const MATCH_FADE = 1.8;
const DARK_INTRO = 2.1;
const REVEAL = 2.6;
const MARKET_FADE = 1.8;
const TITLE_FADE = 1.35;
const SKIP_FADE = 0.3;
const fade = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

// The opaque layer lets us retire the stadium and the square independently.
// The square uses the same soundtrack clock and camera path as rynek.html.
export class FortressFinale {
  constructor(audio, leaveMatch, showTitle) {
    this.audio = audio;
    this.leaveMatch = leaveMatch;
    this.showTitle = showTitle;
    this.stage = 'match';
    this.since = performance.now() / 1000;
    this.layer = document.createElement('div');
    this.layer.className = 'fortress-finale';
    this.layer.innerHTML = `<button type="button" class="replay-skip"><span>${t('Pomiń')}</span><span class="replay-skip-arrow" aria-hidden="true">▶▶</span></button>`;
    this.button = this.layer.querySelector('button');
    this.button.onclick = () => this.skip();
    document.body.appendChild(this.layer);
    this.audio.unlock();
    this.audio.setDuck('crowd', 0);
    this.abort = new AbortController();
    this.load();
  }

  async load() {
    const { ctx } = this.audio;
    const { signal } = this.abort;
    try {
      const [module, buffer] = await Promise.all([
        import('../scene/rynek/scene.js'),
        ctx &&
          fetch(chantUrl, { signal })
            .then((r) => {
              if (!r.ok) throw new Error('Rynek audio ' + r.status);
              return r.arrayBuffer();
            })
            .then((data) => ctx.decodeAudioData(data))
            .catch(() => null),
      ]);
      if (signal.aborted) return;
      this.buffer = buffer;
      this.create = module.createRynek;
    } catch (error) {
      this.fail(error);
    }
  }

  startChant() {
    const { ctx, masterGain } = this.audio;
    this.duration = this.buffer?.duration || 67.814;
    if (this.buffer && ctx.state === 'running') {
      this.source = ctx.createBufferSource();
      this.source.buffer = this.buffer;
      this.gain = ctx.createGain();
      this.source.connect(this.gain).connect(masterGain);
      this.audioStart = ctx.currentTime;
      this.gain.gain.setValueAtTime(0, this.audioStart);
      this.gain.gain.linearRampToValueAtTime(1, this.audioStart + 0.7);
      this.gain.gain.setValueAtTime(1, this.audioStart + this.duration - MARKET_FADE);
      this.gain.gain.linearRampToValueAtTime(0, this.audioStart + this.duration);
      this.source.start(this.audioStart);
    }
  }

  async build() {
    this.stage = 'building';
    try {
      // Build the square during the opening bars, while the screen is black.
      this.startChant();
      const scene = await this.create(innerWidth, innerHeight, undefined, true, true);
      if (this.abort.signal.aborted) {
        scene.dispose();
        return;
      }
      this.scene = scene;
      this.resize();
      this.layer.prepend(scene.canvas);
      scene.draw(0);
      this.revealAt = this.source ? Math.max(DARK_INTRO, this.audio.ctx.currentTime - this.audioStart) : DARK_INTRO;
      this.stage = 'square';
      this.since = performance.now() / 1000;
    } catch (error) {
      this.fail(error);
    }
  }

  resize() {
    if (!this.scene) return;
    this.scene.camera.fov = Math.min(62, 43 / Math.min(1, innerWidth / innerHeight));
    this.scene.resize(innerWidth, innerHeight);
  }

  fail(error) {
    if (this.abort.signal.aborted) return;
    console.warn('Twierdza Reymonta', error);
    this.skip();
  }

  skip() {
    if (this.stage === 'skip' || this.stage === 'title') return;
    this.abort.abort();
    this.stage = 'skip';
    this.since = performance.now() / 1000;
    this.fromBlack = Number(this.layer.style.opacity);
    this.fromScene = Number(this.scene?.canvas.style.opacity || 0);
    if (this.gain) {
      const now = this.audio.ctx.currentTime;
      const gain = this.gain.gain;
      const level = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(level, now);
      gain.linearRampToValueAtTime(0, now + SKIP_FADE);
    }
  }

  release() {
    this.audio.setDuck('crowd', 1);
    this.abort.abort();
    this.source?.stop();
    this.source?.disconnect();
    this.gain?.disconnect();
    this.source = this.gain = this.buffer = null;
    this.scene?.dispose();
    this.scene = null;
  }

  finish(now) {
    this.release();
    this.button.remove();
    this.layer.style.opacity = '1';
    this.titleFade = this.stage === 'skip' ? 0.45 : TITLE_FADE;
    this.stage = 'title';
    this.since = now;
    this.leaveMatch?.();
    this.showTitle();
  }

  // Called instead of the stadium render, after polling the controller.
  update(now) {
    const elapsed = now - this.since;
    if (this.stage === 'match') {
      this.layer.style.opacity = fade(elapsed / MATCH_FADE);
      if (elapsed >= MATCH_FADE) {
        this.leaveMatch();
        this.leaveMatch = null;
        this.stage = 'loading';
      }
    } else if (this.stage === 'loading' || this.stage === 'building') {
      if (elapsed > 12) this.skip();
      else if (this.stage === 'loading' && this.create) this.build();
    } else if (this.stage === 'square') {
      const t = this.source ? this.audio.ctx.currentTime - this.audioStart : elapsed;
      if (t >= this.duration) {
        this.finish(now);
      } else {
        const opacity = fade((t - this.revealAt) / REVEAL) * fade((this.duration - t) / MARKET_FADE);
        this.scene.canvas.style.opacity = opacity;
        this.button.style.opacity = opacity;
        if (opacity > 0) this.scene.draw(t);
      }
    } else if (this.stage === 'skip') {
      const x = fade(elapsed / SKIP_FADE);
      this.layer.style.opacity = this.fromBlack + (1 - this.fromBlack) * x;
      if (this.scene) this.scene.canvas.style.opacity = this.fromScene * (1 - x);
      this.button.style.opacity = 0;
      if (elapsed >= SKIP_FADE) this.finish(now);
    } else if (this.stage === 'title') {
      this.layer.style.opacity = 1 - fade(elapsed / this.titleFade);
      if (elapsed >= this.titleFade) {
        this.layer.remove();
        return true;
      }
    }
    return false;
  }

  dispose() {
    this.release();
    this.layer.remove();
  }
}
