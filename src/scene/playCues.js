// Small world-space cues over players, driven by the match state (offline engine state or the online
// snapshot), for the human side only:
//   - KLEPKA: a green badge over the team-mate making a give-and-go run for our controlled player
//     (players[].oneTwoFor, src/game/klepkaCall.js) - "give it back to him";
//   - OD TYŁU!: a yellow-card badge over our controlled defender while a slide now would go through the
//     carrier from behind (slideRiskFromBehind, src/game/foulRisk.js; the control ring turns orange too);
//   - PUŚĆ!: a short pop over the player who let the pass run through his legs (the 'dummy' event,
//     src/game/letItRun.js), for both sides (flashDummy, from world.handleBrickFxEvent).
// Square badges (canvas sprites), hidden in replays / cinematics with the rest of the decor (world.hideDecor).
import * as THREE from 'three';
import { slideRiskFromBehind } from '../game/foulRisk.js';
import { t } from '../i18n.js';

const Y = 3.85; // over the head, the height of the shot gauge (never on the same player at once)
const FONT = "900 italic 44px 'Archivo', 'Arial Narrow', system-ui, sans-serif";

/** Canvas badge: an icon area of iconW, then the label; the width follows the measured text. */
function badgeTexture(draw, label, iconW, h) {
  const cv = document.createElement('canvas');
  const m = cv.getContext('2d');
  m.font = FONT;
  const w = Math.ceil(iconW + m.measureText(label).width + 18);
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  draw(g, w, h);
  g.font = FONT;
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(label, iconW, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function klepkaTexture() {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = 'rgba(4, 12, 29, 0.92)';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#3ddc6a';
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      // return arrow (give-and-go)
      g.strokeStyle = '#7dffa4';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(22, 46);
      g.lineTo(50, 46);
      g.arc(50, 34, 12, Math.PI / 2, -Math.PI / 2, true);
      g.lineTo(30, 22);
      g.stroke();
      g.fillStyle = '#7dffa4';
      g.beginPath();
      g.moveTo(18, 22);
      g.lineTo(32, 12);
      g.lineTo(32, 32);
      g.closePath();
      g.fill();
    },
    t('KLEPKA'),
    70,
    68
  );
}

function behindTexture() {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = 'rgba(4, 12, 29, 0.92)';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff8a1c';
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      // yellow card
      g.save();
      g.translate(34, h / 2);
      g.rotate(-0.16);
      g.fillStyle = '#ffd400';
      g.fillRect(-13, -19, 26, 38);
      g.restore();
    },
    t('OD TYŁU!'),
    62,
    68
  );
}

function dummyTexture() {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = 'rgba(4, 12, 29, 0.92)';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd400';
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      // open legs (an upside-down V) with the ball running through
      g.strokeStyle = '#ffffff';
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(16, 54);
      g.lineTo(34, 16);
      g.lineTo(52, 54);
      g.stroke();
      g.fillStyle = '#ffd400';
      g.beginPath();
      g.arc(34, 50, 8, 0, Math.PI * 2);
      g.fill();
    },
    t('PUŚĆ!'),
    68,
    68
  );
}

const DUMMY_SEC = 1.0; // the PUŚĆ! pop: on screen this long, popping in over the first POP_SEC
const POP_SEC = 0.14;

function makeSprite(tex, h) {
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  const img = tex.image;
  sprite.scale.set((h * img.width) / img.height, h, 1);
  sprite.renderOrder = 12;
  sprite.visible = false;
  return sprite;
}

export class PlayCues {
  constructor(parent) {
    this.group = new THREE.Group();
    this.group.name = 'PlayCues';
    parent.add(this.group);
    this.klepka = makeSprite(klepkaTexture(), 0.62);
    this.behind = makeSprite(behindTexture(), 0.62);
    this.dummy = makeSprite(dummyTexture(), 0.62);
    this.dummyScale = this.dummy.scale.clone();
    this.group.add(this.klepka, this.behind, this.dummy);
    this._dummy = null; // { id, t } while the PUŚĆ! pop shows
    this.risk = null; // last slideRiskFromBehind() result (world passes it to the controlled player's ring)
  }

  /** findVisual(pState) -> the player's visual (root position). hidden: replay / cinematic decor off. */
  update(state, team, elapsed, findVisual, hidden = false) {
    this.risk = state && team ? slideRiskFromBehind(state, team) : null;
    let runner = null;
    let ctrl = null;
    if (state && team && state.phase === 'playing') {
      const ctrlId = state.controlledIds?.[team] ?? state.controlledId ?? null;
      for (const p of state.players || []) {
        if (p.id === ctrlId) ctrl = p;
        if (p.team === team && p.oneTwoFor != null && p.oneTwoFor === ctrlId && !p.hasBall) runner = p;
      }
    }
    // the hint is for the man on (or about to be on) the ball: not after he lost it
    const onBall = ctrl && (ctrl.hasBall || state.ball?.passTargetId === ctrl.id);
    this._place(this.klepka, !hidden && runner && onBall ? findVisual(runner) : null, elapsed, 5);
    const def = this.risk ? state.players.find((p) => p.id === this.risk.defenderId) : null;
    this._place(this.behind, !hidden && def ? findVisual(def) : null, elapsed, 9);
    this._updateDummy(state, findVisual, hidden);
  }

  /** PUŚĆ! (game/letItRun.js): pop the badge over the player who let the ball through his legs. */
  flashDummy(playerId) {
    if (playerId == null) return;
    this._dummy = { id: playerId, t: 0, last: null };
  }

  _updateDummy(state, findVisual, hidden) {
    const d = this._dummy;
    const sp = this.dummy;
    if (!d || !state) {
      sp.visible = false;
      if (!state) this._dummy = null;
      return;
    }
    // (its own clock from the frame time, so a paused match holds it)
    const now = performance.now() / 1000;
    if (d.last != null && !state.paused) d.t += Math.min(0.1, now - d.last);
    d.last = now;
    if (d.t >= DUMMY_SEC) {
      this._dummy = null;
      sp.visible = false;
      return;
    }
    const ps = state.players?.find((p) => p.id === d.id);
    const v = !hidden && ps ? findVisual(ps) : null;
    if (!v?.root) {
      sp.visible = false;
      return;
    }
    const pop = d.t < POP_SEC ? 0.55 + 0.6 * Math.sin((d.t / POP_SEC) * Math.PI * 0.5) : 1.15 - 0.15 * Math.min(1, (d.t - POP_SEC) / 0.2);
    const fade = 1 - Math.max(0, (d.t - (DUMMY_SEC - 0.25)) / 0.25);
    sp.visible = true;
    sp.scale.set(this.dummyScale.x * pop, this.dummyScale.y * pop, 1);
    sp.material.opacity = fade;
    const p = v.root.position;
    sp.position.set(p.x, p.y + Y + 0.18 + d.t * 0.35, p.z);
  }

  _place(sprite, visual, elapsed, pulseHz) {
    if (!visual?.root) {
      sprite.visible = false;
      return;
    }
    sprite.visible = true;
    const p = visual.root.position;
    sprite.position.set(p.x, p.y + Y + Math.sin(elapsed * pulseHz) * 0.06, p.z);
  }

  dispose() {
    for (const s of [this.klepka, this.behind, this.dummy]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.group.removeFromParent();
  }
}
