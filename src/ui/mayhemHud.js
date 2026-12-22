// ROZWAŁKA's HUD (game/mayhem.js; read from the engine's snapshot state.mayhem every frame): for each side
// how much of its wall still stands and its SUPER STRZAŁ meter, the crate powers running (turbo, frost, giant, shield,
// magnet, clone), a line for the human side when its next shot is the super shot, DWIE PIŁKI's countdown (both
// sides play the second ball: in the middle, with a burning bar that runs down), and under it the powers that
// change the ball for everybody: KAUCZUK and TYKAJĄCA PIŁKA with their seconds.
import './mayhem.css';
import { t } from '../i18n.js';

const BALLS = '<svg viewBox="0 0 28 18" aria-hidden="true"><circle cx="8" cy="9" r="6.5"/><circle cx="20" cy="9" r="6.5"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6l3.1 6.9 7.5.8-5.6 5 1.6 7.4L12 17.9l-6.6 3.8 1.6-7.4-5.6-5 7.5-.8z"/></svg>';

export class MayhemHud {
  constructor() {
    const layer = document.createElement('div');
    layer.className = 'mh-layer';
    const side = (team) => `
      <div class="mh-side mh-${team}" data-mh="${team}">
        <div class="mh-row mh-wall" title="${t('Mur')}">
          <span class="mh-lab">${t('Mur')}</span>
          <span class="mh-bar"><i data-mh="${team}-wall"></i></span>
          <b data-mh="${team}-left">0</b>
        </div>
        <div class="mh-row mh-super" title="${t('Super strzał')}">
          <span class="mh-star">${STAR}</span>
          <span class="mh-bar"><i data-mh="${team}-meter"></i></span>
        </div>
        <div class="mh-chips">
          <span class="mh-chip mh-turbo" data-mh="${team}-turbo">${t('Turbo')}</span>
          <span class="mh-chip mh-frost" data-mh="${team}-frost">${t('Mróz')}</span>
          <span class="mh-chip mh-giant" data-mh="${team}-giant">${t('Olbrzym')}</span>
          <span class="mh-chip mh-shield" data-mh="${team}-shield">${t('Tarcza')}</span>
          <span class="mh-chip mh-magnet" data-mh="${team}-magnet">${t('Magnes')}</span>
          <span class="mh-chip mh-clone" data-mh="${team}-clone">${t('Klon')}</span>
          <span class="mh-chip mh-keeper" data-mh="${team}-keeper">${t('Wielki bramkarz')}</span>
          <span class="mh-chip mh-mini" data-mh="${team}-mini">${t('Mikrus')}</span>
          <span class="mh-chip mh-slug" data-mh="${team}-slug">${t('Ślimak')}</span>
          <span class="mh-chip mh-reverse" data-mh="${team}-reverse">${t('Na odwrót')}</span>
        </div>
      </div>`;
    layer.innerHTML = `${side('red')}${side('blue')}
      <div class="mh-ready" data-mh="ready" role="status" aria-live="polite">${STAR}<span data-mh="ready-text">${t('Super strzał gotowy: strzelaj!')}</span></div>
      <div class="mh-multi" data-mh="multi" role="status">
        <span class="mh-multi-ico">${BALLS}</span>
        <b>${t('Dwie piłki!')}</b>
        <span class="mh-multi-sec" data-mh="multi-sec" aria-label="${t('Sekundy do końca')}">0</span>
        <span class="mh-multi-bar"><i data-mh="multi-bar"></i></span>
      </div>
      <div class="mh-globals" role="status">
        <span class="mh-pill mh-ticking" data-mh="ticking">${t('Tykająca piłka')} <b data-mh="ticking-sec">0</b></span>
        <span class="mh-pill mh-rubber" data-mh="rubber">${t('Kauczuk')} <b data-mh="rubber-sec">0</b></span>
        <span class="mh-pill mh-cube" data-mh="cube">${t('Klocek')} <b data-mh="cube-sec">0</b></span>
        <span class="mh-pill mh-blackout" data-mh="blackout">${t('Awaria prądu')} <b data-mh="blackout-sec">0</b></span>
        <span class="mh-pill mh-moon" data-mh="moon">${t('Księżycowa klatka')} <b data-mh="moon-sec" aria-label="${t('Sekundy do końca')}">0</b></span>
      </div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.el = {};
    layer.querySelectorAll('[data-mh]').forEach((n) => {
      this.el[n.dataset.mh] = n;
    });
    this._shown = {};
  }

  show() {
    this.layer.classList.add('is-on');
  }

  hide() {
    this.layer.classList.remove('is-on');
    this._shown = {};
  }

  _set(key, value, apply) {
    if (this._shown[key] === value) return;
    this._shown[key] = value;
    apply(value);
  }

  /** Per frame. myTeam: the human side (its "ready" line); null: two players (ROZWAŁKA WE DWÓCH), either side's, named. */
  update(state, myTeam = 'red') {
    const m = state?.mayhem;
    const live = Boolean(m) && state.phase !== 'idle' && state.phase !== 'fulltime';
    this.layer.classList.toggle('is-live', live);
    if (!m) return;
    for (const team of ['red', 'blue']) {
      const left = m.left[team];
      this._set(`${team}-left`, left, (v) => {
        this.el[`${team}-left`].textContent = String(v);
        this.el[`${team}-wall`].style.width = `${Math.round((v / m.total) * 100)}%`;
        this.el[team].classList.toggle('is-breached', v < m.total * 0.7);
      });
      const pct = Math.round(Math.min(1, m.meter[team]) * 100);
      this._set(`${team}-meter`, pct, (v) => {
        this.el[`${team}-meter`].style.width = `${v}%`;
        this.el[team].classList.toggle('is-ready', v >= 100);
      });
      this._set(`${team}-turbo`, m.turbo[team] > 0, (on) => this.el[`${team}-turbo`].classList.toggle('is-on', on));
      this._set(`${team}-frost`, m.frost[team] > 0, (on) => this.el[`${team}-frost`].classList.toggle('is-on', on));
      // OLBRZYM: the seconds he has left
      const g = m.giant && m.giant.team === team ? Math.ceil(m.giant.t) : 0;
      this._set(`${team}-giant`, g, (v) => {
        this.el[`${team}-giant`].classList.toggle('is-on', v > 0);
        if (v > 0) this.el[`${team}-giant`].textContent = `${t('Olbrzym')} ${v}`;
      });
      // TARCZA / MAGNES: the seconds left
      const sh = m.shield?.[team] > 0 ? Math.ceil(m.shield[team]) : 0;
      this._set(`${team}-shield`, sh, (v) => {
        this.el[`${team}-shield`].classList.toggle('is-on', v > 0);
        if (v > 0) this.el[`${team}-shield`].textContent = `${t('Tarcza')} ${v}`;
      });
      const mg = m.magnet && m.magnet.team === team ? Math.ceil(m.magnet.t) : 0;
      this._set(`${team}-magnet`, mg, (v) => {
        this.el[`${team}-magnet`].classList.toggle('is-on', v > 0);
        if (v > 0) this.el[`${team}-magnet`].textContent = `${t('Magnes')} ${v}`;
      });
      // KLON: the seconds the fifth man has left
      const cl = m.clone && m.clone.team === team ? Math.ceil(m.clone.t) : 0;
      this._set(`${team}-clone`, cl, (v) => {
        this.el[`${team}-clone`].classList.toggle('is-on', v > 0);
        if (v > 0) this.el[`${team}-clone`].textContent = `${t('Klon')} ${v}`;
      });
      // SKRZYNKA „?”: the seconds its effects on this side have left
      const my = m.mystery;
      for (const [key, label, sec] of [
        ['keeper', t('Wielki bramkarz'), my?.keeper?.[team]],
        ['mini', t('Mikrus'), my?.mini?.team === team ? my.mini.t : 0],
        ['slug', t('Ślimak'), my?.slug?.[team]],
        ['reverse', t('Na odwrót'), my?.reverse?.[team]],
      ]) {
        this._set(`${team}-${key}`, sec > 0 ? Math.ceil(sec) : 0, (v) => {
          this.el[`${team}-${key}`].classList.toggle('is-on', v > 0);
          if (v > 0) this.el[`${team}-${key}`].textContent = `${label} ${v}`;
        });
      }
    }
    for (const key of ['cube', 'blackout']) {
      const sec = live && m.mystery?.[key] > 0 ? Math.ceil(m.mystery[key]) : 0;
      this._set(key, sec, (v) => {
        this.el[key].classList.toggle('is-on', v > 0);
        if (v > 0) this.el[`${key}-sec`].textContent = String(v);
      });
    }
    const readyOf = (team) => live && state.phase === 'playing' && m.meter[team] >= 1;
    const readyKey = myTeam ? (readyOf(myTeam) ? 'me' : '') : `${readyOf('red') ? 'r' : ''}${readyOf('blue') ? 'b' : ''}`;
    this._set('ready-who', readyKey, (k) => {
      if (this.el['ready-text']) {
        this.el['ready-text'].textContent = k === 'r' ? t('Czerwoni: super strzał gotowy!') : k === 'b' ? t('Niebiescy: super strzał gotowy!') : k === 'rb' ? t('Obie drużyny: super strzał gotowy!') : t('Super strzał gotowy: strzelaj!');
      }
    });
    this._set('ready', Boolean(readyKey), (on) => this.el.ready.classList.toggle('is-on', on));
    // DWIE PIŁKI: the seconds the second ball has left, and its bar burning down
    const xb = live ? m.extraBall : null;
    this._set('multi', Boolean(xb), (on) => {
      this.el.multi.classList.toggle('is-on', on);
      this.layer.classList.toggle('has-multi', on); // (the pills below move down)
    });
    // KAUCZUK / TYKAJĄCA PIŁKA: the seconds left (for both sides: in the middle)
    const tick = live && m.ticking ? Math.max(1, Math.ceil(m.ticking.t)) : 0;
    this._set('ticking', tick, (v) => {
      this.el.ticking.classList.toggle('is-on', v > 0);
      this.el.ticking.classList.toggle('is-low', v > 0 && v <= 2);
      if (v > 0) this.el['ticking-sec'].textContent = String(v);
    });
    const rub = live && m.rubber ? Math.max(1, Math.ceil(m.rubber.t)) : 0;
    this._set('rubber', rub, (v) => {
      this.el.rubber.classList.toggle('is-on', v > 0);
      if (v > 0) this.el['rubber-sec'].textContent = String(v);
    });
    // KSIĘŻYCOWA KLATKA: the seconds of low gravity left
    const moon = live && m.moon ? Math.max(1, Math.ceil(m.moon.t)) : 0;
    this._set('moon', moon, (v) => {
      this.el.moon.classList.toggle('is-on', v > 0);
      this.el.moon.classList.toggle('is-low', v > 0 && v <= 2);
      if (v > 0) this.el['moon-sec'].textContent = String(v);
    });
    if (xb) {
      this._set('multi-sec', Math.max(0, Math.ceil(xb.left)), (v) => {
        this.el['multi-sec'].textContent = String(v);
        this.el.multi.classList.toggle('is-low', v <= 3);
      });
      this._set('multi-bar', Math.round((Math.max(0, xb.left) / (xb.total || 14)) * 200) / 2, (v) => {
        this.el['multi-bar'].style.width = `${v}%`;
      });
    }
  }

  /** The engine's events: a wall that takes a hit shakes. */
  handleEvent(evt) {
    if (evt?.type !== 'mayhem_wall' || !evt.bricks?.length) return;
    const el = this.el[evt.team];
    if (!el) return;
    el.classList.remove('is-hit');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('is-hit');
  }
}
