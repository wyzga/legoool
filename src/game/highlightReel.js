// SKRÓT MECZU: at full time of an offline match, every goal that has a tape (replay.js keeps the move of
// each ordinary goal) plays again one after another and is recorded into ONE 720p clip, like a single goal's
// clip (goalClips.js: the 3D canvas scaled on a 2D canvas + the game's sound through MediaRecorder):
//
//   intro card (the final score)  ->  goal 1 (its replay, its score bug and scorer)  ->  "GOL 2/3" card  ->
//   goal 2  ->  …  ->  outro card (the final score + every scorer with the minute)
//
// The cards are drawn on the recording canvas; while one runs that canvas is also shown on the screen
// (the full-time card has stepped aside, matchHud.setClipStudio), so what is seen is what is saved. Skipping
// a replay or Esc / a tap on a card stops the reel (no half-made file). The finished file is shared (a phone:
// the system share sheet needs a fresh tap, so the button shares it then) or saved to Downloads (a computer)
// with goalClips' share path. Nothing here touches the match: the tapes are a copy of what was shown.
// A goal scored in a cutscene (SMOCZYCA, a super shot, LEGENDA) has no tape but the cutscene's own live
// recording (goalClips.js): the reel plays that video, its sound through the game's output.
import { CLIP_TUNING, clipSharesFile, fileStamp, pickClipMime } from './goalClips.js';
import { TEAM_NAMES, getSurname, getShirtNumber } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

export const REEL_TUNING = Object.freeze({
  INTRO_SEC: 2.6,
  BETWEEN_SEC: 1.25, // the "GOL 2/3" card between two goals
  OUTRO_SEC: 4.2,
  MAX_GOALS: 12, // (replay.js keeps this many tapes at most)
  FADE_SEC: 0.35, // a card fades in from / out to black
});

const R = REEL_TUNING;

export class HighlightReel {
  /**
   * @param {object} opts
   * @param {import('./goalClips.js').GoalClips} opts.clips its canvas source, sound tap and overlay
   * @param {import('./replay.js').GoalReplay} opts.replay plays the tapes (playTape)
   * @param {object} opts.engine the match engine (score, scorers, phase)
   */
  constructor({ clips, replay, engine }) {
    this.clips = clips;
    this.replay = replay;
    this.engine = engine;
    this.run = null; // the reel being made
    this.blob = null; // the last finished reel (this match)
    this._stage = null;
    this._onKey = (e) => this._key(e);
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) window.__reel = this;
  }

  get active() {
    return Boolean(this.run);
  }

  get supported() {
    return Boolean(this.clips?.supported && pickClipMime());
  }

  /** The goals a reel would hold (indexes into engine.scorers with a tape, or a cutscene's recording). */
  goals() {
    const n = this.engine?.scorers?.length ?? 0;
    const out = [];
    for (let i = 0; i < n && out.length < R.MAX_GOALS; i++) if (this.replay?.hasTape(i) || this._liveClip(i)) out.push(i);
    return out;
  }

  /** A cutscene goal's recording (goalClips.js), when it has one. */
  _liveClip(index) {
    const c = this.clips?.clipFor?.(index);
    return c?.live ? c : null;
  }

  /** The button on the full-time card: an offline match at full time with at least one taped goal. */
  available() {
    return Boolean(this.blob) || (this.supported && this.engine?.phase === 'fulltime' && this.goals().length > 0);
  }

  /** A new match: the last reel goes. */
  reset() {
    this.cancel();
    this.blob = null;
  }

  /**
   * Start making the reel; onEnd(blob | null, { aborted }) when it is done. false = it cannot start now.
   */
  start(onEnd = null) {
    if (this.run || !this.supported || this.engine?.phase !== 'fulltime' || this.replay?.active) return false;
    const goals = this.goals();
    if (!goals.length) return false;
    const src = this.clips?.src;
    if (!src) return false;
    try {
      const W = CLIP_TUNING.WIDTH;
      const aspect = src.width && src.height ? src.height / src.width : 9 / 16;
      // 720p: 1280 wide, the screen's shape (a phone held upright still gets a landscape-ish frame at most 16:9 tall)
      const H = Math.round((W * Math.min(Math.max(aspect, 9 / 16), 1)) / 2) * 2;
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const g = cv.getContext('2d', { alpha: false, willReadFrequently: false }) // (the 3D picture every frame: GPU, canvasKeep.js);
      const stream = cv.captureStream(0);
      const video = stream.getVideoTracks()[0];
      const tap = this.clips._audioTrack?.();
      if (tap) stream.addTrack(tap);
      const mime = pickClipMime();
      const mr = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: CLIP_TUNING.VIDEO_BPS,
        audioBitsPerSecond: CLIP_TUNING.AUDIO_BPS,
      });
      const chunks = [];
      mr.ondataavailable = (e) => {
        if (e.data?.size) chunks.push(e.data);
      };
      const run = {
        mr,
        g,
        cv,
        video,
        mime,
        chunks,
        goals,
        step: 0, // the goal being played (index into goals)
        stage: 'intro', // 'intro' | 'between' | 'goal' | 'outro' | 'done'
        stageT: 0,
        last: -1e9,
        aborted: false,
        onEnd,
        score: { ...(this.engine?.score || { red: 0, blue: 0 }) },
        scorers: (this.engine?.scorers || []).map((s) => ({ ...s })),
        clipsWasOn: this.clips.enabled,
      };
      mr.onstop = () => {
        for (const tr of stream.getTracks()) tr.stop();
        const blob = !run.aborted && chunks.length ? new Blob(chunks, { type: mime.split(';')[0] }) : null;
        if (blob) {
          this.blob = blob;
          this.blobAt = new Date(); // when it was recorded: part of its file name
        }
        try {
          run.onEnd?.(blob, { aborted: run.aborted });
        } catch (err) {
          console.warn('[highlightReel] onEnd:', err);
        }
      };
      // the single-goal recorder stays quiet while the reel owns the replays
      this.clips.enabled = false;
      mr.start();
      this.run = run;
      this._showStage(true);
      window.addEventListener('keydown', this._onKey, true);
      return true;
    } catch (err) {
      console.info('[highlightReel] no reel:', err?.message || err);
      this.clips.enabled = true;
      return false;
    }
  }

  /** Stop without a file (leaving the match, a rematch, a skipped replay). */
  cancel() {
    const run = this.run;
    if (!run) return;
    run.aborted = true;
    if (this.replay?.studio) this.replay.cancel?.();
    this._finish();
  }

  _finish() {
    const run = this.run;
    if (!run) return;
    this.run = null;
    if (run.clipVideo) {
      this.run = run;
      this._endClip();
      this.run = null;
    }
    run.stage = 'done';
    this.clips.enabled = run.clipsWasOn;
    this._showStage(false);
    window.removeEventListener('keydown', this._onKey, true);
    try {
      if (run.mr.state !== 'inactive') run.mr.stop();
    } catch {
      /* already stopped */
    }
  }

  _key(e) {
    const run = this.run;
    if (!run || (run.stage === 'goal' && !run.clipVideo)) return; // a replay: its own keys (skip = the reel stops)
    const code = e.code || '';
    if (code !== 'Escape' && code !== 'Space' && code !== 'Enter' && code !== 'Backspace') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this.cancel();
  }

  /** Each frame at full time, after the world rendered (main.js, next to goalClips.frame). dt = real seconds. */
  frame(dt) {
    const run = this.run;
    if (!run) return;
    run.stageT += Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    const rp = this.replay;
    if (run.stage === 'intro' || run.stage === 'between') {
      const dur = run.stage === 'intro' ? R.INTRO_SEC : R.BETWEEN_SEC;
      if (run.stageT >= dur) this._playGoal();
      else this._draw(() => this._drawCard(run.stage, run.stageT / dur, dur));
    } else if (run.stage === 'goal' && run.clipVideo) {
      this._draw(() => this._drawClip());
    } else if (run.stage === 'goal') {
      // the replay's picture while it plays; under its wipes ('in' / the end) the card of what comes next
      const on = rp && (rp.phase === 'play' || rp.phase === 'out');
      if (on) this._draw(() => this._drawReplay());
      else this._draw(() => this._drawCard('between', 0, R.BETWEEN_SEC, true));
    } else if (run.stage === 'outro') {
      if (run.stageT >= R.OUTRO_SEC) this._finish();
      else this._draw(() => this._drawCard('outro', run.stageT / R.OUTRO_SEC, R.OUTRO_SEC));
    }
  }

  _playGoal() {
    const run = this.run;
    const index = run.goals[run.step];
    run.stage = 'goal';
    run.stageT = 0;
    if (!this.replay?.hasTape(index) && this._liveClip(index)) {
      this._playClip(this._liveClip(index));
      return;
    }
    this._showStage(false);
    const ok = this.replay?.playTape(index, (completed) => this._goalDone(completed));
    if (!ok) this._goalDone(true); // that tape will not play: on to the next goal
  }

  /** A cutscene goal: its recording plays on the reel's canvas (shown on the screen meanwhile). */
  _playClip(clip) {
    const run = this.run;
    this._showStage(true);
    const done = (ok) => {
      if (this.run !== run || run.clipVideo !== v) return;
      this._endClip();
      this._goalDone(ok);
    };
    const v = document.createElement('video');
    v.playsInline = true;
    v.preload = 'auto';
    run.clipVideo = v;
    run.clipUrl = null;
    Promise.resolve(clip.blob || clip.ready)
      .then((blob) => {
        if (this.run !== run || run.clipVideo !== v) return;
        if (!blob) return done(true);
        run.clipUrl = URL.createObjectURL(blob);
        v.src = run.clipUrl;
        // its sound into the game's output: heard, and taken by the reel's audio track
        const a = this.clips?.audio;
        try {
          if (a?.ctx && a.outputGain && a.ctx.state === 'running') {
            run.clipSrc = a.ctx.createMediaElementSource(v);
            run.clipSrc.connect(a.outputGain);
          } else v.muted = true;
        } catch {
          v.muted = true;
        }
        v.onended = () => done(true);
        v.onerror = () => done(true);
        return v.play();
      })
      .catch(() => done(true));
  }

  _endClip() {
    const run = this.run;
    if (!run?.clipVideo) return;
    try {
      run.clipVideo.pause();
    } catch {
      /* gone */
    }
    try {
      run.clipSrc?.disconnect();
    } catch {
      /* gone */
    }
    if (run.clipUrl) URL.revokeObjectURL(run.clipUrl);
    run.clipVideo = null;
    run.clipSrc = null;
    run.clipUrl = null;
  }

  /** The cutscene's recording, frame by frame (it carries its own score bug and scorer). */
  _drawClip() {
    const run = this.run;
    const { g, cv } = run;
    const v = run.clipVideo;
    if (!v || v.readyState < 2 || !v.videoWidth) return;
    const k = Math.max(cv.width / v.videoWidth, cv.height / v.videoHeight);
    const dw = v.videoWidth * k;
    const dh = v.videoHeight * k;
    g.drawImage(v, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    this._progressBar(g, cv.width, cv.height);
  }

  _goalDone(completed) {
    const run = this.run;
    if (!run || run.stage !== 'goal') return;
    if (!completed || this.replay?.lastSkipped) {
      // skipped: the viewer stopped the reel
      run.aborted = true;
      this._finish();
      return;
    }
    run.step += 1;
    run.stage = run.step < run.goals.length ? 'between' : 'outro';
    run.stageT = 0;
    this._showStage(true);
  }

  _draw(paint) {
    const run = this.run;
    const now = performance.now();
    if (now - run.last < 1000 / CLIP_TUNING.FPS - 4) return;
    run.last = now;
    try {
      paint();
    } catch {
      return;
    }
    try {
      run.video?.requestFrame?.();
    } catch {
      /* the track ended */
    }
  }

  _drawReplay() {
    const run = this.run;
    const { g, cv } = run;
    const src = this.clips.src;
    // cover: the screen's picture cropped to the reel's frame
    const sw = src.width;
    const sh = src.height;
    const k = Math.max(cv.width / sw, cv.height / sh);
    const dw = sw * k;
    const dh = sh * k;
    g.drawImage(src, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    const goal = run.scorers[run.goals[run.step]];
    const tape = this.replay?.studio?.tape;
    if (goal) {
      this.clips._overlay(g, cv.width, cv.height, {
        team: goal.team === 'blue' ? 'blue' : 'red',
        player: goal.player || null,
        minute: goal.minute ?? null,
        own: Boolean(goal.isOwnGoal),
        score: { ...(tape?.score || goal.score || run.score) },
        names: { red: TEAM_NAMES.red.full, blue: TEAM_NAMES.blue.full },
      }, this.replay?.radar && this.replay.radarK > 0 ? { radar: this.replay.radar, k: this.replay.radarK } : null); // (RADAR STRZAŁU strip)
    }
    this._progressBar(g, cv.width, cv.height);
  }

  /** The reel's progress: one segment per goal along the top edge. */
  _progressBar(g, W, H) {
    const run = this.run;
    const n = run.goals.length;
    if (n < 2) return;
    const s = H / 720;
    const gap = 6 * s;
    const w = (W - 56 * s - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i < run.step ? '#ffffff' : i === run.step ? '#c8102e' : 'rgba(255,255,255,0.28)';
      g.fillRect(28 * s + i * (w + gap), 8 * s, w, 5 * s);
    }
  }

  _drawCard(kind, k, dur, hold = false) {
    const run = this.run;
    const { g, cv } = run;
    const W = cv.width;
    const H = cv.height;
    const s = H / 720;
    const font = (px, w = 900, style = 'italic') => `${style} ${w} ${Math.round(px * s)}px Archivo, "Arial Narrow", sans-serif`;
    const fadeK = hold ? 1 : Math.min(1, (k * dur) / R.FADE_SEC, ((1 - k) * dur) / R.FADE_SEC);
    g.save();
    if ('fontStretch' in g) g.fontStretch = 'condensed';
    // navy with a red band, LEGO studs faint over it
    g.fillStyle = '#06142e';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.035)';
    const step = 26 * s;
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) g.fillRect(x - 4 * s, y - 4 * s, 8 * s, 8 * s);
    g.fillStyle = '#c8102e';
    g.beginPath();
    g.moveTo(0, H * 0.3);
    g.lineTo(W, H * 0.22);
    g.lineTo(W, H * 0.3);
    g.lineTo(0, H * 0.38);
    g.closePath();
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    const red = TEAM_NAMES.red.full || '';
    const blue = TEAM_NAMES.blue.full || '';
    const score = run.score;
    if (kind === 'intro') {
      g.font = font(30, 800);
      g.fillText(t('SKRÓT MECZU'), W / 2, H * 0.3);
      this._scoreLine(g, W / 2, H * 0.55, red, blue, score, s, font);
      g.font = font(22, 700, 'normal');
      g.fillStyle = 'rgba(255,255,255,0.7)';
      const n = run.goals.length;
      g.fillText(n === 1 ? t('1 gol') : t('Gole: {n}', { n }), W / 2, H * 0.72);
    } else if (kind === 'between') {
      const index = run.goals[run.step];
      const goal = run.scorers[index];
      g.font = font(30, 800);
      g.fillText(t('GOL {n}/{all}', { n: run.step + 1, all: run.goals.length }), W / 2, H * 0.3);
      if (goal) {
        g.font = font(64);
        g.fillStyle = goal.team === 'blue' ? '#8fb4ff' : '#ff6b7e';
        const who = goal.player ? `${getShirtNumber(goal.player)} ${getSurname(goal.player)}`.trim() : '';
        g.fillText(who.toUpperCase(), W / 2, H * 0.52);
        g.font = font(30, 800);
        g.fillStyle = '#ffffff';
        g.fillText(`${goal.minute != null ? `${goal.minute}'` : ''}${goal.isOwnGoal ? `  ${t('(sam.)')}` : ''}`, W / 2, H * 0.64);
      }
    } else {
      g.font = font(30, 800);
      g.fillText(t('KONIEC MECZU'), W / 2, H * 0.3);
      this._scoreLine(g, W / 2, H * 0.48, red, blue, score, s, font);
      // every scorer, red left, blue right
      const col = (team, x, align) => {
        const list = run.scorers.filter((x2) => x2.team === team);
        g.textAlign = align;
        g.font = font(24, 800);
        list.slice(0, 6).forEach((sc, i) => {
          const name = sc.player ? getSurname(sc.player) : t('Zawodnik');
          g.fillStyle = '#ffffff';
          g.fillText(`${name}${sc.isOwnGoal ? ` ${t('(sam.)')}` : ''}  ${sc.minute != null ? `${sc.minute}'` : ''}`.trim(), x, H * 0.62 + i * 32 * s);
        });
        if (list.length > 6) {
          g.fillStyle = 'rgba(255,255,255,0.6)';
          g.fillText(`+${list.length - 6}`, x, H * 0.62 + 6 * 32 * s);
        }
      };
      col('red', W / 2 - 40 * s, 'right');
      col('blue', W / 2 + 40 * s, 'left');
      g.textAlign = 'center';
    }
    // the game and where to play it
    const site = `${location.host}${location.pathname.replace(/[^/]*$/, '')}`.replace(/\/$/, '');
    g.textAlign = 'right';
    g.fillStyle = '#ffffff';
    g.font = font(26);
    g.fillText('HEJ WISŁA GOOOL!', W - 28 * s, H - 66 * s);
    g.font = font(17, 700, 'normal');
    g.fillText(site, W - 28 * s, H - 38 * s);
    if (fadeK < 1) {
      g.fillStyle = `rgba(0,0,0,${(1 - Math.max(0, fadeK)).toFixed(3)})`;
      g.fillRect(0, 0, W, H);
    }
    g.restore();
  }

  _scoreLine(g, cx, cy, red, blue, score, s, font) {
    g.font = font(110);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.fillText(`${score.red ?? 0}:${score.blue ?? 0}`, cx, cy);
    g.font = font(36, 800);
    g.textAlign = 'right';
    g.fillStyle = '#ff6b7e';
    g.fillText(red.toUpperCase(), cx - 140 * s, cy);
    g.textAlign = 'left';
    g.fillStyle = '#8fb4ff';
    g.fillText(blue.toUpperCase(), cx + 140 * s, cy);
    g.textAlign = 'center';
  }

  /** The recording canvas on the screen while a card runs (what is seen is what is saved). */
  _showStage(on) {
    const run = this.run;
    if (on && run) {
      if (!this._stage) {
        this._stage = document.createElement('div');
        this._stage.className = 'reel-stage';
        this._stage.setAttribute('aria-live', 'polite');
        this._stage.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.cancel();
        });
        this._stageHint = document.createElement('span');
        this._stageHint.className = 'reel-stage-hint';
        this._stage.appendChild(this._stageHint);
      }
      if (run.cv.parentNode !== this._stage) this._stage.insertBefore(run.cv, this._stageHint);
      this._stageHint.textContent = t('Nagrywam skrót meczu · Esc / dotknij, żeby przerwać');
      if (!this._stage.isConnected) document.body.appendChild(this._stage);
      this._stage.classList.add('is-on');
    } else if (this._stage) {
      this._stage.classList.remove('is-on');
      if (!run) {
        this._stage.remove();
        this._stage.querySelector('canvas')?.remove();
      }
    }
  }

  /** Share / save the finished reel: 'shared' | 'downloaded' | 'cancelled' | 'none'. */
  async share() {
    const blob = this.blob;
    if (!blob) return 'none';
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const s = this.engine?.score || { red: 0, blue: 0 };
    const name = `hej-wisla-skrot-meczu-${s.red ?? 0}-${s.blue ?? 0}-${fileStamp(this.blobAt)}.${ext}`;
    const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
    if (file && clipSharesFile() && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: t('Skrót meczu w HEJ WISŁA GOOOL!') });
        return 'shared';
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'downloaded';
  }

  dispose() {
    this.cancel();
    this._stage?.remove();
    this._stage = null;
    if (typeof window !== 'undefined' && window.__reel === this) delete window.__reel;
  }
}
