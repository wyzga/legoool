// Small world-space cues over players, driven by the match state (offline engine state or the online
// snapshot), for the human side only:
//   - KLEPKA: a green badge over the team-mate making a give-and-go run for our controlled player
//     (players[].oneTwoFor, src/game/klepkaCall.js) - "give it back to him";
//   - OD TYŁU!: a yellow-card badge over our controlled defender while a slide now would go through the
//     carrier from behind (slideRiskFromBehind, src/game/foulRisk.js; the control ring turns orange too).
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
    this.group.add(this.klepka, this.behind);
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
    for (const s of [this.klepka, this.behind]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.group.removeFromParent();
  }
}
