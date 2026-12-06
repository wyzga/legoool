// Client-side renderer & HUD bridge for ServerSuperDirector (PvP Super Powers):
//   - Drives existing SuperShot / SuperTackle / KeeperStars meters for `myTeam`
//   - Drives 3D pitch auras (world.superShotReady & world.superTackleReady)
//   - Renders live PvP Super Shot Aim Reticle, Super Save QTE ring, Hyper Shot QTE ring,
//     and punchy broadcast impact banners synchronized across both players' screens!
import { SuperShotAudio } from '../game/superShotAudio.js';
import { t } from '../i18n.js';
import { serverText } from './onlineClient.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class OnlineSuperFx {
  constructor({ world, audio, superShot, superTackle, rivalShot, onToast = null }) {
    this.world = world;
    this.audio = audio;
    this.sfx = new SuperShotAudio(audio);
    this.superShot = superShot;
    this.superTackle = superTackle;
    this.rivalShot = rivalShot;
    this.onToast = onToast;

    this.myTeam = 'red';
    this.active = false;
    this.timeScale = 1;
    this._bannerTimer = null;

    const root = document.createElement('div');
    root.className = 'ol-super-layer';
    root.innerHTML = `
      <div class="ol-aim-box" data-ol="aim">
        <div class="ol-aim-title" data-ol="aim-title">${t('Super strzał · celuj!')}</div>
        <div class="ol-aim-hint" data-ol="aim-hint">${t('Strzałki / joystick: celownik na bramce · D / Spacja: uderz')}</div>
      </div>

      <div class="ol-warn" data-ol="warn" role="status">
        <div class="ol-warn-row">
          <span class="ol-warn-tag">${t('Uwaga')}</span>
          <span class="ol-warn-flag"><span class="ol-warn-word" data-ol="warn-word">${t('Hiper strzał rywala')}</span></span>
        </div>
        <span class="ol-warn-sub" data-ol="warn-sub"></span>
      </div>

      <div class="ol-qte-box" data-ol="qte">
        <div class="ol-qte-label" data-ol="qte-label">${t('SUPER OBRONA!')}</div>
        <div class="ol-qte-ring-wrap">
          <div class="ol-qte-target"></div>
          <div class="ol-qte-ring" data-ol="qte-ring"></div>
        </div>
        <div class="ol-qte-hint" data-ol="qte-hint">${t('Naciśnij [D] / Strzał w złotym pierścieniu!')}</div>
      </div>

      <div class="ol-banner" data-ol="banner">
        <div class="ol-banner-main" data-ol="banner-main">${t('SUPER ODBIÓR!')}</div>
        <div class="ol-banner-sub" data-ol="banner-sub"></div>
      </div>
    `;
    document.body.appendChild(root);
    this.root = root;
    this.el = {};
    root.querySelectorAll('[data-ol]').forEach((n) => {
      this.el[n.dataset.ol] = n;
    });
  }

  startMatch(myTeam = 'red') {
    this.myTeam = myTeam;
    this.active = true;
    this.timeScale = 1;
    this._hideAllOverlays();
  }

  stop() {
    this.active = false;
    this.timeScale = 1;
    this._hideAllOverlays();
    this.world.superShotReady = false;
    this.world.superTackleReady = false;
    this.superShot?.hud?.setInZone?.(false);
    this.superTackle?.hud?.setInZone?.(false);
  }

  _hideAllOverlays() {
    clearTimeout(this._bannerTimer);
    this.el.aim?.classList.remove('is-on');
    this.el.warn?.classList.remove('is-on');
    this.el.qte?.classList.remove('is-on', 'is-hyper');
    this.el.banner?.classList.remove('is-on', 'is-cyan', 'is-gold', 'is-save');
  }

  showBanner(main, sub = '', tone = 'gold', ms = 1150) {
    if (!this.el.banner) return;
    this.el['banner-main'].textContent = main;
    this.el['banner-sub'].textContent = sub;
    this.el.banner.classList.remove('is-on', 'is-cyan', 'is-gold', 'is-save');
    void this.el.banner.offsetWidth;
    this.el.banner.classList.add('is-on', `is-${tone}`);
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => {
      this.el.banner?.classList.remove('is-on');
    }, ms);
  }

  handleServerEvent(evt) {
    if (!this.active || !evt) return;
    const isMine = evt.team === this.myTeam;

    switch (evt.type) {
      case 'super_ready':
        if (!isMine) return;
        if (evt.kind === 'super_shot') this.onToast?.(t('Super Strzał gotowy! Przytrzymaj D w strefie'), 2200);
        if (evt.kind === 'super_save') this.onToast?.(t('Super Obrona bramkarza gotowa!'), 2200);
        this.sfx.whoosh(0.45, { from: 480, to: 3800, vol: 0.1 });
        break;

      case 'super_shot_start':
        // the camera / title card are staged by OnlineCinematics
        this.sfx.enter();
        if (evt.fk && !isMine) this.onToast?.(t('Uwaga: rywal bije super rzut wolny!'), 2200);
        break;

      case 'super_shot_strike':
        this.sfx.impact();
        break;

      case 'super_save_qte_start':
        this.sfx.whoosh(0.35, { from: 260, to: 2600, vol: 0.16 });
        break;

      case 'super_save_qte_result':
        if (evt.saved) {
          this.sfx.impact();
          this.showBanner(t('SUPER OBRONA!'), evt.gkName || t('Fenomenalna parada!'), 'save', 1400);
        }
        break;

      case 'super_tackle_start':
        this.sfx.whoosh(0.3, { from: 260, to: 2200, vol: 0.16 });
        break;

      case 'super_tackle_impact':
        this.sfx.impact();
        this.world.cameraController?.addShake?.(0.38);
        this.world.postfx?.pulse?.('hit', 0.9);
        this.showBanner(t('SUPER ODBIÓR!'), evt.playerName ? t('{name} · czysty odbiór!', { name: evt.playerName }) : t('Czysty odbiór!'), 'cyan', 1100);
        break;

      case 'hyper_qte_start':
        if (isMine) this.sfx.whoosh(0.3, { from: 360, to: 2800, vol: 0.14 });
        break;

      case 'hyper_shot_strike':
        this.sfx.impact();
        break;

      case 'hyper_qte_miss':
        this.showBanner(
          evt.grade === 'early' ? t('ZA WCZEŚNIE!') : evt.grade === 'late' ? t('ZA PÓŹNO!') : t('HIPER STRZAŁ PRZEPADŁ'),
          isMine ? t('Trafiaj w złoty pierścień') : t('Rywal nie trafił w rytm'),
          'cyan',
          1100
        );
        break;
    }
  }

  sync(state, inputSource = 'keyboard', isPlayStation = false) {
    if (!this.active) return;
    const sup = state?.super;
    if (!sup) {
      this.timeScale = 1;
      return;
    }
    this.timeScale = sup.timeScale ?? 1;

    const my = this.myTeam;
    const opp = my === 'red' ? 'blue' : 'red';

    // 1. Update existing meters on the player card & scorebug for `myTeam`
    const myStars = sup.superStars?.[my] ?? 0;
    const oppStars = sup.superStars?.[opp] ?? 0;
    const myKeeper = sup.keeperStars?.[my] ?? 0;
    const myShields = sup.tackleShields?.[my] ?? 0;
    const myStreak = sup.passStreak?.[my] ?? 0;

    this.superShot?.hud?.setStars?.(myStars, myStars >= 3);
    this.superTackle?.hud?.setShields?.(myShields, myShields >= 3, myStreak);
    this.rivalShot?.keeperHud?.setStars?.(myKeeper, myKeeper >= 3);
    this.rivalShot?.rivalHud?.setStars?.(oppStars, oppStars >= 3);

    // 2. Live in-zone pitch auras + top callout pills (only when no cinematic seq is active)
    const ssReady = Boolean(!sup.seq && sup.ready?.[my]?.superShot);
    const stReady = Boolean(!sup.seq && sup.ready?.[my]?.superTackle);
    // SUPER RZUT WOLNY on offer: my direct free kick, my taker on the ball, my stars (server/superDirector.js)
    const fkReady = Boolean(!sup.seq && !ssReady && sup.ready?.[my]?.superFk);
    this.world.superShotReady = ssReady || fkReady;
    this.world.superTackleReady = stReady;
    this.superShot?.hud?.setInZone?.(ssReady || fkReady, inputSource, isPlayStation, fkReady ? 'fk' : null);
    this.superTackle?.hud?.setInZone?.(stReady, inputSource, isPlayStation);

    // 3. Active PvP cinematic overlays (Reticle / Warning / Super Save QTE / Hyper QTE)
    const seq = sup.seq;
    const showAim = Boolean(seq && seq.kind === 'super_shot' && seq.phase === 'aim' && seq.team === my);
    // rival's super shot: the title card + letterbox (OnlineCinematics, like offline); this is the hyper one
    const showWarn = Boolean(seq && seq.team !== my && seq.kind === 'hyper_shot' && seq.phase === 'qte');
    const showSaveQte = Boolean(seq && seq.kind === 'super_shot' && seq.phase === 'save_qte' && seq.defTeam === my);
    const showHyperQte = Boolean(seq && seq.kind === 'hyper_shot' && seq.phase === 'qte' && seq.team === my);

    // the reticle itself is 3D on the real goal mouth (OnlineCinematics); this is the hint strip
    this.el.aim?.classList.toggle('is-on', showAim);
    this.el.aim?.classList.toggle('is-blue', my === 'blue');
    if (showAim) {
      this.el['aim-hint'].textContent =
        inputSource === 'touch'
          ? t('Przeciągnij: celownik na bramce · STRZAŁ: uderz')
          : t('Strzałki / joystick: celownik na bramce · D / Spacja: uderz');
    }

    if (showWarn && this.el.warn) {
      this.el['warn-word'].textContent = t('Hiper strzał rywala');
      this.el['warn-sub'].textContent = seq.shooterName || '';
      this.el.warn.classList.toggle('is-blue', seq.team === 'blue');
    }
    this.el.warn?.classList.toggle('is-on', showWarn);

    const qteOn = showSaveQte || showHyperQte;
    this.el.qte?.classList.toggle('is-on', qteOn);
    this.el.qte?.classList.toggle('is-hyper', showHyperQte);
    if (qteOn) {
      this.el['qte-label'].textContent = showSaveQte ? t('Super obrona!') : serverText(seq.styleLabel) || t('Hiper strzał!');
      this.el['qte-hint'].textContent =
        inputSource === 'touch'
          ? showSaveQte
            ? t('Dotknij OBRONA w złotym pierścieniu!')
            : t('Dotknij STRZAŁ w złotym pierścieniu!')
          : showSaveQte
            ? t('Naciśnij [D] / Spację w złotym pierścieniu!')
            : t('Naciśnij [D] / Spację w złotym pierścieniu!');
      const p = clamp(seq.qteProgress || 0, 0, 1);
      // Shrinking ring: starts at 2.1x scale, hits target 1.0x around sweet spot (~0.78)
      const scale = clamp(2.1 - (p / 0.78) * 1.1, 0.72, 2.1);
      this.el['qte-ring'].style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }
  }

  dispose() {
    this.stop();
    this.sfx.dispose();
    this.root.remove();
  }
}
