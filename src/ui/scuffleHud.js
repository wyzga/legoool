// HUD for the post-foul scuffle (src/game/scuffle.js offline, src/net/onlineScuffle.js online):
// "ZWARCIE!" flag, the heat bar (the clock: full = the referee books both) and RYTMICZNA PRZEPYCHANKA —
// USPOKÓJ (hold: the composure meter) on the left, the beat ring in the middle (a ring closing in on
// every beat, the grade pops inside it), ODEPCHNIJ (presses on the beat: the shove meter) on the right,
// and the rival's two meters underneath. Key / pad glyphs follow the device in use; the panel is also
// the touch / mouse control: hold USPOKÓJ, tap ODEPCHNIJ or the ring on the beat.
import './scuffle.css';
import { keyCap, actionKeyCap, actionPadGlyph, padGlyph } from './playerHelpers.js';
import { RHYTHM_TUNING, beatAt } from '../game/scuffleRhythm.js';
import { t } from '../i18n.js';

const R = RHYTHM_TUNING;
const GRADE_TEXT = {
  perfect: t('Idealnie!'),
  good: t('W rytm!'),
  early: t('Za wcześnie'),
  late: t('Za późno'),
  double: t('Raz na takt!'),
  mash: t('Nie klikaj, trzymaj!'),
};

export class ScuffleHud {
  /**
   * @param {object} o
   * @param {(kind: 'calm' | 'shove', down: boolean, pointerType: string) => void} [o.onPress]  the panel
   *   pressed / released (USPOKÓJ is held, ODEPCHNIJ and the ring are taps)
   */
  constructor({ onPress = null } = {}) {
    this.onPress = onPress;
    this._heatShown = -1;
    this._meters = '';
    this._device = '';
    this._hideTimer = null;
    this._gradeTimer = null;

    const el = document.createElement('div');
    el.className = 'sc-layer';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="sc-panel">
        <div class="sc-flag"><span>${t('Zwarcie!')}</span></div>
        <div class="sc-heat" role="meter" aria-label="${t('Napięcie')}" aria-valuemin="0" aria-valuemax="100">
          <span class="sc-heat-label">${t('Napięcie')}</span>
          <span class="sc-bar"><i data-sc="fill"></i></span>
        </div>
        <div class="sc-duel">
          <button type="button" class="sc-choice sc-calm" data-sc="calm">
            <span class="sc-key" data-sc="key-calm"></span>
            <span class="sc-copy"><b>${t('Uspokój')}</b><small data-sc="calm-hint">${t('Trzymaj, by ochłonąć')}</small></span>
            <span class="sc-meter" aria-hidden="true"><i data-sc="m-calm"></i></span>
          </button>
          <button type="button" class="sc-beat" data-sc="beat" aria-label="${t('Odepchnij w rytm')}">
            <i class="sc-beat-target"></i>
            <i class="sc-beat-closer" data-sc="closer"></i>
            <i class="sc-beat-core" data-sc="core"></i>
            <span class="sc-beat-grade" data-sc="grade"></span>
          </button>
          <button type="button" class="sc-choice sc-shove" data-sc="shove">
            <span class="sc-key" data-sc="key-shove"></span>
            <span class="sc-copy"><b>${t('Odepchnij')}</b><small>${t('W rytm!')}</small></span>
            <span class="sc-meter" aria-hidden="true"><i data-sc="m-shove"></i></span>
          </button>
        </div>
        <div class="sc-rival" aria-hidden="true">
          <span class="sc-rival-tag">${t('Rywal')}</span>
          <span class="sc-rival-m sc-rival-calm"><em>${t('Spokój')}</em><span class="sc-mini"><i data-sc="r-calm"></i></span></span>
          <span class="sc-rival-m sc-rival-shove"><em>${t('Pcha')}</em><span class="sc-mini"><i data-sc="r-shove"></i></span></span>
        </div>
        <div class="sc-rule">${t('Pierwszy pełny pasek decyduje')}</div>
        <div class="sc-result" data-sc="result"></div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    this.$ = {};
    el.querySelectorAll('[data-sc]').forEach((n) => {
      this.$[n.dataset.sc] = n;
    });
    const bind = (node, kind, hold) => {
      node.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        try {
          node.setPointerCapture?.(ev.pointerId);
        } catch {
          // not capturable: the up still arrives on the button in practice
        }
        this.onPress?.(kind, true, ev.pointerType || 'mouse');
      });
      const up = (ev) => this.onPress?.(kind, false, ev.pointerType || 'mouse');
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
      if (hold) node.addEventListener('lostpointercapture', up);
      node.addEventListener('contextmenu', (ev) => ev.preventDefault());
    };
    bind(this.$.calm, 'calm', true);
    bind(this.$.shove, 'shove', false);
    bind(this.$.beat, 'shove', false);
  }

  show({ input = null, isPlayStation = false } = {}) {
    clearTimeout(this._hideTimer);
    this._device = '';
    this.setDevice(input?.lastInputSource || 'keyboard', isPlayStation);
    this.$.result.textContent = '';
    this.$.grade.textContent = '';
    this.el.classList.remove('is-result', 'is-locked', 'is-calm', 'is-shove', 'is-ref', 'is-holding', 'is-hot-beat', 'g-good', 'g-miss');
    this._heatShown = -1;
    this._meters = '';
    this.setMeters({});
    this.el.classList.add('is-visible');
  }

  /** The key / pad glyphs of the device in use (cheap to call every frame). */
  setDevice(src = 'keyboard', isPlayStation = false) {
    const key = `${src}:${isPlayStation}`;
    if (key === this._device) return;
    this._device = key;
    this.el.dataset.device = src;
    if (src === 'gamepad') {
      this.$['key-calm'].innerHTML = padGlyph('a', isPlayStation);
      this.$['key-shove'].innerHTML = actionPadGlyph('x', isPlayStation);
    } else {
      this.$['key-calm'].innerHTML = actionKeyCap('S');
      this.$['key-shove'].innerHTML = actionKeyCap('D');
    }
  }

  setHeat(h) {
    const q = Math.round(Math.max(0, Math.min(1, h)) * 100);
    if (q === this._heatShown) return;
    this._heatShown = q;
    this.$.fill.style.transform = `scaleX(${q / 100})`;
    this.el.querySelector('.sc-heat').setAttribute('aria-valuenow', String(q));
    this.el.classList.toggle('is-hot', q >= 80);
  }

  /**
   * The beat ring at duel time t (s since the scuffle started, on the shared clock): the outer ring
   * closes onto the target on every beat and the core thumps; hot while inside the good window.
   */
  setBeat(t) {
    const b = beatAt(t);
    // time to the next beat (before the first one: the countdown to it)
    const toNext = t < R.FIRST_BEAT ? R.FIRST_BEAT - t : (1 - b.u) * R.BEAT_SEC;
    const k = 1 + Math.min(0.75, (toNext / R.BEAT_SEC) * 0.6);
    this.$.closer.style.transform = `translate(-50%, -50%) scale(${k.toFixed(3)})`;
    const since = t < R.FIRST_BEAT ? 9 : b.u * R.BEAT_SEC;
    const thump = 1 + 0.32 * Math.exp(-since * 9);
    this.$.core.style.transform = `translate(-50%, -50%) scale(${thump.toFixed(3)})`;
    const hot = b.started && Math.abs(b.off - R.LATE_BIAS * 0.5) <= R.GOOD;
    if (hot !== this._hotBeat) {
      this._hotBeat = hot;
      this.el.classList.toggle('is-hot-beat', hot);
    }
  }

  /** mine / rival: { shove, calm } 0..1; holding: my hold counts right now. */
  setMeters({ mine = null, rival = null, holding = false } = {}) {
    const q = (v) => Math.round(Math.max(0, Math.min(1, v || 0)) * 50) / 50;
    const m = [q(mine?.calm), q(mine?.shove), q(rival?.calm), q(rival?.shove), holding ? 1 : 0];
    const key = m.join(',');
    if (key === this._meters) return;
    this._meters = key;
    this.$['m-calm'].style.transform = `scaleX(${m[0]})`;
    this.$['m-shove'].style.transform = `scaleX(${m[1]})`;
    this.$['r-calm'].style.transform = `scaleX(${m[2]})`;
    this.$['r-shove'].style.transform = `scaleX(${m[3]})`;
    this.el.classList.toggle('is-holding', Boolean(holding));
    this.$['calm-hint'].textContent = holding ? t('Spokojnie… trzymaj') : t('Trzymaj, by ochłonąć');
  }

  /** My press was graded: 'perfect' | 'good' | 'early' | 'late' | 'double' | 'mash'. */
  grade(g) {
    const text = GRADE_TEXT[g];
    if (!text) return;
    const hit = g === 'perfect' || g === 'good';
    this.pulse(g === 'mash' ? 'calm' : 'shove');
    const n = this.$.grade;
    n.textContent = text;
    this.el.classList.remove('g-good', 'g-miss', 'g-pop');
    void n.offsetWidth;
    this.el.classList.add(hit ? 'g-good' : 'g-miss', 'g-pop');
    clearTimeout(this._gradeTimer);
    this._gradeTimer = setTimeout(() => this.el.classList.remove('g-pop'), 520);
  }

  /** Feedback on a press. */
  pulse(kind) {
    const b = this.$[kind];
    if (!b) return;
    b.classList.remove('is-hit');
    void b.offsetWidth;
    b.classList.add('is-hit');
  }

  /** The duel is decided (a shove plays): the other choice greys out. */
  lock(kind) {
    this.el.classList.add('is-locked', `is-${kind}`);
  }

  result(outcome) {
    const text = { calm: t('Spokój!'), shove: t('Odepchnięty!'), ref: t('Sędzia!') }[outcome] || '';
    this.$.result.textContent = text;
    this.el.classList.add('is-result', `is-${outcome}`);
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => this.hide(), 900);
  }

  hide() {
    clearTimeout(this._hideTimer);
    this.el.classList.remove('is-visible');
  }

  dispose() {
    clearTimeout(this._hideTimer);
    clearTimeout(this._gradeTimer);
    this.el.remove();
  }
}
