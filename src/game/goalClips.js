// KLIP GOLA: every goal replay of an offline match (replay.js) is also recorded as a short video clip, in the
// background while it plays: the 3D canvas scaled to 720p on a 2D canvas (with a score bug, the scorer and
// the game's address drawn over it) plus the game's sound (audio.js output tapped), through MediaRecorder
// (MP4 where the browser can, else WebM). The full-time card turns the minute of every goal with a clip
// into a share button: the system share sheet with the file (phones), else the file is downloaded.
// A replay cut short (skipped) or never shown leaves no clip: the goal's tape (replay.js) plays it again
// at full time, recorded then. Online matches have no replays on the client, so no clips. Nothing
// leaves the device unless shared.
// Goals scored in a cutscene (SMOCZYCA, a super shot with LEGENDA / Kazimierz Kmiecik, the computer's
// super shot) have no replay of their own: the cutscene is the replay. So the cutscene itself is recorded
// live, from its first frame to the end of the goal (paused with the game), and becomes that goal's
// clip; a cutscene with no goal leaves nothing. The match reel (highlightReel.js) plays such clips too.
// RADAR STRZAŁU: while the replay shows its strip (replay.js radar / radarK), the clip draws the same one over
// the scorer's line (drawRadarStrip; the reel uses it too).
import { TEAM_NAMES, getSurname, getShirtNumber } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';
import { radarParts } from './shotRadar.js';

export const CLIP_TUNING = Object.freeze({
  WIDTH: 1280, // the clip's width (height from the screen's aspect, even)
  FPS: 30,
  VIDEO_BPS: 5_000_000,
  AUDIO_BPS: 128_000,
  MIN_SEC: 1.5, // a replay skipped before this: no clip
  KEEP: 12, // clips kept per match (the oldest dropped)
  LIVE_TAIL_SEC: 2.5, // a cutscene goal: the recording runs on this long after the cutscene (or the goal phase) ends
  LIVE_MAX_SEC: 45, // a cutscene recording is cut here
});

const MIME_CHOICES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

/** The best recording format this browser has (also the match reel's: highlightReel.js). */
export function pickClipMime() {
  return pickMime();
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  return MIME_CHOICES.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

/**
 * The date and time in a saved clip's name, the player's own: '2026-12-22-2127'. Two matches ending alike no longer
 * give the same file name (the browser asked whether to download "that file" again).
 */
export function fileStamp(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`;
}

/**
 * Phones and tablets (a finger is the main pointer) get the system share sheet with the clip (WhatsApp,
 * the gallery); a computer saves the file to Downloads at once (its share sheet has no "save").
 */
export function clipSharesFile() {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * RADAR STRZAŁU in a clip / the match reel: a TV strip above the scorer's line — a red "RADAR STRZAŁU" tab,
 * the pieces ("Wolej • 96 km/h • 14,2 m", the speed large) on navy, and a gold "NOWY REKORD!" when the goal
 * beat the device's fastest. k = 0..1: slides in from the left and fades with the replay's strip.
 */
export function drawRadarStrip(g, W, H, radar, k = 1) {
  const parts = radarParts(radar);
  if (!parts.length || !(k > 0)) return;
  const s = H / 720;
  const e = 1 - Math.pow(1 - Math.min(1, k), 3);
  const font = (px, w = 900, style = 'italic') => `${style} ${w} ${Math.round(px * s)}px Archivo, "Arial Narrow", sans-serif`;
  g.save();
  if ('fontStretch' in g) g.fontStretch = 'condensed';
  g.globalAlpha = e;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  const x0 = 28 * s - (1 - e) * 40 * s;
  const h = 40 * s;
  const y0 = H - 92 * s - 12 * s - h;
  const kicker = t('Radar strzału').toUpperCase();
  g.font = font(15, 800);
  const wK = g.measureText(kicker).width + 24 * s;
  // the pieces' widths
  const gap = 12 * s;
  const dotW = 14 * s;
  let wP = 18 * s;
  const sized = parts.map((p, i) => {
    g.font = p.main ? font(27) : font(21, 800);
    const w = g.measureText(p.text).width;
    wP += w + (i ? dotW + gap : 0);
    return { ...p, w };
  });
  wP += 18 * s;
  g.fillStyle = '#c8102e';
  g.fillRect(x0, y0, wK, h);
  g.fillStyle = 'rgba(4, 12, 29, 0.88)';
  g.fillRect(x0 + wK, y0, wP, h);
  g.fillStyle = '#ffffff';
  g.font = font(15, 800);
  g.fillText(kicker, x0 + 12 * s, y0 + h / 2 + 1 * s);
  let x = x0 + wK + 18 * s;
  sized.forEach((p, i) => {
    if (i) {
      g.fillStyle = '#ff4a5f';
      g.font = font(20, 800, 'normal');
      g.fillText('•', x + (dotW - 8 * s) / 2, y0 + h / 2 + 1 * s);
      x += dotW + gap / 2;
    }
    g.fillStyle = p.main ? '#ffffff' : '#c9d4e8';
    g.font = p.main ? font(27) : font(21, 800);
    g.fillText(p.text, x, y0 + h / 2 + 1 * s);
    x += p.w + (i < sized.length - 1 ? gap / 2 : 0);
  });
  if (radar.record) {
    const rec = t('NOWY REKORD!');
    g.font = font(17);
    const wR = g.measureText(rec).width + 24 * s;
    const rx = x0 + wK + wP;
    g.fillStyle = '#ffd23f';
    g.fillRect(rx, y0, wR, h);
    g.fillStyle = '#06142e';
    g.fillText(rec, rx + 12 * s, y0 + h / 2 + 1 * s);
  }
  g.restore();
}

const slug = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

export class GoalClips {
  /**
   * @param {object} opts
   * @param {HTMLCanvasElement} opts.canvas the 3D canvas (world.renderer.domElement)
   * @param {object} [opts.audio] audio.js (its ctx / outputGain carry every game sound)
   * @param {object} opts.engine the match engine (score, scorers)
   */
  constructor({ canvas, audio = null, engine }) {
    this.src = canvas;
    this.audio = audio;
    this.engine = engine;
    this.mime = pickMime();
    this.clips = []; // { index, team, player, minute, own, ready: Promise<Blob|null>, blob }
    this.rec = null; // the recording now: { mr, chunks, clip, t0 }
    this.enabled = true;
    this._cv = null;
    this._g = null;
    this._dest = null;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) window.__clips = this;
  }

  get supported() {
    return Boolean(this.mime && typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype.captureStream);
  }

  /** A new match (or a rematch): the clips of the last one go. */
  reset() {
    this._stop(true);
    this.clips = [];
  }

  /** Scorer index (engine.scorers) -> its clip, if one was recorded. */
  clipFor(index) {
    return this.clips.find((c) => c.index === index) || null;
  }

  /**
   * Every frame of an offline match, right after the world rendered it. cine: a cutscene that may end in
   * a goal is on screen (main.js); paused: the game is paused (a live recording pauses with it).
   */
  frame(replay, { cine = false, paused = false } = {}) {
    const on = Boolean(replay && (replay.phase === 'play' || replay.phase === 'out'));
    this._replay = on ? replay : null; // (its radar strip goes into the clip)
    if (this.rec?.live) {
      if (this._liveStep(cine, paused, on)) return;
    }
    if (cine && !on && !this.rec && !replay?.studio) this._start(null, true);
    if (this.rec?.live) return;
    if (on && !this.rec && !this._done) this._start(replay.studio?.tape || null);
    if (!on) this._done = false; // the next replay may record again
    if (!this.rec) return;
    this._draw();
    // a skipped replay: only part of the goal, so no clip (the tape can make a whole one at full time)
    if (!on) this._stop(Boolean(replay?.lastSkipped));
  }

  /**
   * A cutscene being recorded (rec.live): true = this frame is handled. The goal it brings names the clip;
   * none by its end: no clip. A replay starting ends it (kept if it had its goal).
   */
  _liveStep(cine, paused, replayOn) {
    const r = this.rec;
    const L = r.live;
    const now = performance.now();
    const scorers = this.engine?.scorers || [];
    if (L.index == null && scorers.length > L.scorers0) {
      L.index = scorers.length - 1;
      this._nameClip(r.clip, L.index, this.engine.score);
      this.clips = this.clips.filter((c) => c === r.clip || c.index !== L.index);
    }
    if (replayOn) {
      this._stop(L.index == null);
      return false;
    }
    try {
      if (paused && r.mr.state === 'recording') r.mr.pause();
      else if (!paused && r.mr.state === 'paused') r.mr.resume();
    } catch {
      /* no pause in this browser: the frozen picture is kept */
    }
    if (paused) return true;
    if (!r.clip.scored) r.clip.score = { ...(this.engine?.score || r.clip.score) };
    if (!cine && L.endAt == null) L.endAt = now;
    const tail = L.endAt != null ? (now - L.endAt) / 1000 : 0;
    const over =
      (L.endAt != null && (L.index == null || tail >= CLIP_TUNING.LIVE_TAIL_SEC || (this.engine?.phase !== 'goal' && tail >= 0.4))) ||
      (now - r.t0) / 1000 >= CLIP_TUNING.LIVE_MAX_SEC;
    this._draw();
    if (over) this._stop(L.index == null);
    return true;
  }

  /** The clip's goal: who, when, the score after it. */
  _nameClip(clip, index, score) {
    const goal = (this.engine?.scorers || [])[index];
    clip.index = index;
    clip.scored = true;
    if (!goal) return;
    clip.team = goal.team === 'blue' ? 'blue' : 'red';
    clip.player = goal.player || null;
    clip.minute = goal.minute ?? null;
    clip.own = Boolean(goal.isOwnGoal);
    clip.score = { ...(score || { red: 0, blue: 0 }) };
  }

  // ------------------------------------------------------------------------------------------------
  /**
   * @param {{ index: number, score: object } | null} tape a goal played again at full time (else the newest goal)
   * @param {boolean} live a cutscene recorded as it plays (its goal, if any, comes later)
   */
  _start(tape = null, live = false) {
    if (!live) this._done = true; // one clip per replay
    if (!this.enabled || !this.supported || !this.src) return;
    const scorers = this.engine?.scorers || [];
    const index = live ? null : tape ? tape.index : scorers.length - 1;
    const goal = live ? {} : scorers[index];
    if (!goal) return;
    try {
      const W = CLIP_TUNING.WIDTH;
      const aspect = this.src.width && this.src.height ? this.src.height / this.src.width : 9 / 16;
      const H = Math.round((W * aspect) / 2) * 2;
      if (!this._cv) {
        this._cv = document.createElement('canvas');
        this._g = this._cv.getContext('2d', { alpha: false, willReadFrequently: false }) // (copies the 3D picture every frame: GPU, canvasKeep.js);
      }
      this._cv.width = W;
      this._cv.height = H;
      // frames pushed by hand after each draw (requestFrame): a canvas outside the page gets no paint
      // ticks of its own, so captureStream(fps) alone drops most of them
      const stream = this._cv.captureStream(0);
      const video = stream.getVideoTracks()[0];
      const tap = this._audioTrack();
      if (tap) stream.addTrack(tap);
      const mr = new MediaRecorder(stream, {
        mimeType: this.mime,
        videoBitsPerSecond: CLIP_TUNING.VIDEO_BPS,
        audioBitsPerSecond: CLIP_TUNING.AUDIO_BPS,
      });
      const clip = {
        index,
        team: goal.team === 'blue' ? 'blue' : 'red',
        player: goal.player || null,
        minute: goal.minute ?? null,
        own: Boolean(goal.isOwnGoal),
        score: { ...((tape ? tape.score : this.engine.score) || { red: 0, blue: 0 }) },
        names: { red: TEAM_NAMES.red.full, blue: TEAM_NAMES.blue.full },
        scored: !live, // the scorer line (a cutscene: once its goal is in)
        live,
        blob: null,
      };
      const chunks = [];
      let resolve;
      clip.ready = new Promise((r) => (resolve = r));
      mr.ondataavailable = (e) => {
        if (e.data?.size) chunks.push(e.data);
      };
      const t0 = performance.now();
      mr.onstop = () => {
        for (const tr of stream.getTracks()) tr.stop();
        const long = (performance.now() - t0) / 1000 >= CLIP_TUNING.MIN_SEC;
        clip.blob = long && chunks.length ? new Blob(chunks, { type: this.mime.split(';')[0] }) : null;
        clip.at = new Date(); // when it was recorded: part of its file name
        if (!clip.blob) this.clips = this.clips.filter((c) => c !== clip);
        resolve(clip.blob);
      };
      mr.start(); // one piece at stop (MP4 fragments from a timeslice lost their start in Chrome)
      this.rec = { mr, clip, t0, video, last: -1e9, live: live ? { scorers0: scorers.length, index: null, endAt: null } : null };
      if (!live) this.clips = this.clips.filter((c) => c.index !== index);
      this.clips.push(clip);
      while (this.clips.length > CLIP_TUNING.KEEP) this.clips.shift();
    } catch (err) {
      console.info('[goalClips] no clip:', err?.message || err);
      this.rec = null;
    }
  }

  _stop(cancel) {
    const r = this.rec;
    this.rec = null;
    if (!r) return;
    if (cancel || r.clip.index == null) this.clips = this.clips.filter((c) => c !== r.clip);
    try {
      if (r.mr.state !== 'inactive') r.mr.stop();
    } catch {
      /* already stopped */
    }
  }

  /** The game's sound as a track: audio.js output -> a MediaStream destination (made once). */
  _audioTrack() {
    const a = this.audio;
    const ctx = a?.ctx;
    const out = a?.outputGain;
    if (!ctx || !out || typeof ctx.createMediaStreamDestination !== 'function') return null;
    // a suspended context (no tap on the page yet) gives a track with no samples, and the recorder then
    // waits for sound that never comes and writes no picture either: such a clip goes without sound
    if (ctx.state !== 'running') return null;
    try {
      if (!this._dest || this._destCtx !== ctx) {
        this._dest = ctx.createMediaStreamDestination();
        this._destCtx = ctx;
        out.connect(this._dest);
      }
      const track = this._dest.stream.getAudioTracks()[0];
      return track ? track.clone() : null;
    } catch {
      return null;
    }
  }

  _draw() {
    const g = this._g;
    const c = this._cv;
    const r = this.rec;
    if (!g || !c || !r) return;
    const now = performance.now();
    if (now - r.last < 1000 / CLIP_TUNING.FPS - 4) return; // ≤ FPS frames a second
    r.last = now;
    try {
      g.drawImage(this.src, 0, 0, c.width, c.height);
    } catch {
      return;
    }
    const rp = r.live ? null : this._replay;
    this._overlay(g, c.width, c.height, r.clip, rp?.radar && rp.radarK > 0 ? { radar: rp.radar, k: rp.radarK } : null);
    try {
      r.video?.requestFrame?.();
    } catch {
      /* the track ended */
    }
  }

  /**
   * Score bug top left, the scorer bottom left, the game's name and address bottom right; radar = { radar, k }
   * (RADAR STRZAŁU: the strip over the scorer's line, k = its fade 0..1) or null.
   */
  _overlay(g, W, H, clip, radar = null) {
    if (!clip) return;
    if (clip.live && !clip.scored) {
      // a cutscene before its goal: only the score bug and the game's name
      clip = { ...clip, player: null, minute: null, own: false, noLine: true };
    }
    const s = H / 720;
    const font = (px, w = 900, style = 'italic') => `${style} ${w} ${Math.round(px * s)}px Archivo, "Arial Narrow", sans-serif`;
    g.save();
    if ('fontStretch' in g) g.fontStretch = 'condensed';
    g.textBaseline = 'middle';
    // score bug
    const x0 = 28 * s;
    const y0 = 26 * s;
    const h = 44 * s;
    const red = (TEAM_NAMES.red.short || clip.names.red || '').toUpperCase();
    const blue = (TEAM_NAMES.blue.short || clip.names.blue || '').toUpperCase();
    g.font = font(22);
    const wR = Math.max(90 * s, g.measureText(red).width + 28 * s);
    const wB = Math.max(90 * s, g.measureText(blue).width + 28 * s);
    const wS = 86 * s;
    g.fillStyle = '#c8102e';
    g.fillRect(x0, y0, wR, h);
    g.fillStyle = '#ffffff';
    g.fillRect(x0 + wR, y0, wS, h);
    g.fillStyle = '#2563d9';
    g.fillRect(x0 + wR + wS, y0, wB, h);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.fillText(red, x0 + wR / 2, y0 + h / 2 + 1 * s);
    g.fillText(blue, x0 + wR + wS + wB / 2, y0 + h / 2 + 1 * s);
    g.fillStyle = '#040c1d';
    g.font = font(28);
    g.fillText(`${clip.score.red}:${clip.score.blue}`, x0 + wR + wS / 2, y0 + h / 2 + 1 * s);
    // the scorer
    if (clip.noLine) {
      this._site(g, W, H, s, font);
      g.restore();
      return;
    }
    const name = clip.player ? `${getShirtNumber(clip.player) ? `${getShirtNumber(clip.player)} ` : ''}${getSurname(clip.player)}` : '';
    const line = `${name}${clip.minute != null ? `  ${clip.minute}'` : ''}${clip.own ? `  ${t('(sam.)')}` : ''}`;
    const by = H - 92 * s;
    g.textAlign = 'left';
    g.font = font(30);
    const tag = t('GOL!');
    const wTag = g.measureText(tag).width + 30 * s;
    g.font = font(30, 800);
    const wLine = g.measureText(line).width + 34 * s;
    g.fillStyle = clip.team === 'blue' ? '#2563d9' : '#c8102e';
    g.fillRect(x0, by, wTag, 52 * s);
    g.fillStyle = 'rgba(4, 12, 29, 0.86)';
    g.fillRect(x0 + wTag, by, wLine, 52 * s);
    g.fillStyle = '#ffffff';
    g.font = font(30);
    g.fillText(tag, x0 + 15 * s, by + 27 * s);
    g.font = font(30, 800);
    g.fillText(line, x0 + wTag + 17 * s, by + 27 * s);
    this._site(g, W, H, s, font);
    g.restore();
    if (radar?.radar && radar.k > 0) drawRadarStrip(g, W, H, radar.radar, radar.k);
  }

  /** The game and where to play it, bottom right. */
  _site(g, W, H, s, font) {
    const site = `${location.host}${location.pathname.replace(/[^/]*$/, '')}`.replace(/\/$/, '');
    g.textAlign = 'right';
    g.shadowColor = 'rgba(0, 0, 0, 0.7)';
    g.shadowBlur = 8 * s;
    g.fillStyle = '#ffffff';
    g.font = font(26);
    g.fillText('HEJ WISŁA GOOOL!', W - 28 * s, H - 66 * s);
    g.font = font(17, 700, 'normal');
    g.fillText(site, W - 28 * s, H - 38 * s);
  }

  /** The share button: the system share sheet with the file, else a download. */
  async share(index) {
    const clip = this.clipFor(index);
    if (!clip) return 'none';
    const blob = clip.blob || (await clip.ready);
    if (!blob) return 'none';
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const who = clip.player ? slug(getSurname(clip.player)) : 'gol';
    const name = `hej-wisla-gol-${who}${clip.minute != null ? `-${clip.minute}min` : ''}-${fileStamp(clip.at)}.${ext}`;
    const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
    const title = t('Gol w HEJ WISŁA GOOOL!');
    if (file && clipSharesFile() && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return 'shared';
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled';
        // the share sheet failed (desktop without one): fall through to the download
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
    this._stop(true);
    try {
      if (this._dest && this.audio?.outputGain) this.audio.outputGain.disconnect(this._dest);
    } catch {
      /* gone */
    }
    this._dest = null;
    this.clips = [];
  }
}
