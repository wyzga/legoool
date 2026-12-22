// Small world-space cues over players, driven by the match state (offline engine state or the online
// snapshot), for the human side only:
//   - KLEPKA: a green badge over the team-mate making a give-and-go run for our controlled player
//     (players[].oneTwoFor, src/game/klepkaCall.js) - "give it back to him";
//   - OD TYŁU!: a yellow-card badge over our controlled defender while a slide now would go through the
//     carrier from behind (slideRiskFromBehind, src/game/foulRisk.js; the control ring turns orange too);
//   - PUŚĆ!: a short pop over the player who let the pass run through his legs (the 'dummy' event,
//     src/game/letItRun.js), for both sides (flashDummy, from world.handleBrickFxEvent);
//   - PRZYJĘCIE!: the same pop over the man whose first touch left his marker standing ('first_touch' event with
//     beatId, src/game/firstTouch.js);
//   - TERAZ!: over our jockeying defender while the ball is off the rival's foot (players[].duelNow,
//     src/game/duel.js; the control ring turns green too);
//   - the KLEPKA run arrow: faint green chevrons on the turf ahead of that runner, along his run.
// Square badges (canvas sprites), hidden in replays / cinematics with the rest of the decor (world.hideDecor).
import * as THREE from 'three';
import { slideRiskFromBehind } from '../game/foulRisk.js';
import { t } from '../i18n.js';
import { currentEra } from '../game/retroEra.js';
import { remapColors } from '../ui/retroTheme.js';

const Y = 3.85; // over the head, the height of the shot gauge (never on the same player at once)
const FONT = "900 italic 44px 'Archivo', 'Arial Narrow', system-ui, sans-serif";
// MECZE Z KRONIKI: the badges in the look of the day (the HUD's tones, ui/retroTheme.js; an upright period face)
const ERA_FONT = Object.freeze({
  1932: "700 42px Georgia, 'Times New Roman', 'Noto Serif', serif",
  1979: "700 40px Consolas, 'Lucida Console', 'Courier New', monospace",
});
const fontOf = (era) => ERA_FONT[era] || FONT;
const tone = (era, c) => (era ? remapColors(era, c) : c);

/** Canvas badge: an icon area of iconW, then the label; the width follows the measured text. */
function badgeTexture(draw, label, iconW, h, era = null) {
  const FONT = fontOf(era);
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
  g.fillStyle = tone(era, '#ffffff');
  g.fillText(label, iconW, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function klepkaTexture(era = null) {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = tone(era, 'rgba(4, 12, 29, 0.92)');
      g.fillRect(0, 0, w, h);
      g.fillStyle = tone(era, '#3ddc6a');
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      // return arrow (give-and-go)
      g.strokeStyle = tone(era, '#7dffa4');
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(22, 46);
      g.lineTo(50, 46);
      g.arc(50, 34, 12, Math.PI / 2, -Math.PI / 2, true);
      g.lineTo(30, 22);
      g.stroke();
      g.fillStyle = tone(era, '#7dffa4');
      g.beginPath();
      g.moveTo(18, 22);
      g.lineTo(32, 12);
      g.lineTo(32, 32);
      g.closePath();
      g.fill();
    },
    t('KLEPKA'),
    70,
    68,
    era
  );
}

function behindTexture(era = null) {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = tone(era, 'rgba(4, 12, 29, 0.92)');
      g.fillRect(0, 0, w, h);
      g.fillStyle = tone(era, '#ff8a1c');
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      g.save();
      g.translate(34, h / 2);
      g.rotate(-0.16);
      if (era === 1932) {
        // 1932 had no cards: the referee's notebook (retroEra.js), a cream page with its ruled lines
        g.fillStyle = '#efe4c8';
        g.fillRect(-14, -18, 28, 36);
        g.fillStyle = '#5b4630';
        for (let y = -10; y <= 10; y += 6) g.fillRect(-9, y, 18, 2);
      } else {
        // yellow card
        g.fillStyle = tone(era, '#ffd400');
        g.fillRect(-13, -19, 26, 38);
      }
      g.restore();
    },
    t('OD TYŁU!'),
    62,
    68,
    era
  );
}

function dummyTexture(era = null) {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = tone(era, 'rgba(4, 12, 29, 0.92)');
      g.fillRect(0, 0, w, h);
      g.fillStyle = tone(era, '#ffd400');
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      // open legs (an upside-down V) with the ball running through
      g.strokeStyle = tone(era, '#ffffff');
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(16, 54);
      g.lineTo(34, 16);
      g.lineTo(52, 54);
      g.stroke();
      g.fillStyle = tone(era, '#ffd400');
      g.beginPath();
      g.arc(34, 50, 8, 0, Math.PI * 2);
      g.fill();
    },
    t('PUŚĆ!'),
    68,
    68,
    era
  );
}

/** A receiver's touch past a man: an arrow bending round a dot. */
function touchTexture(era = null) {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = tone(era, 'rgba(4, 12, 29, 0.92)');
      g.fillRect(0, 0, w, h);
      g.fillStyle = tone(era, '#ffd400');
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      g.strokeStyle = tone(era, '#ffffff');
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(14, 52);
      g.quadraticCurveTo(16, 22, 46, 22);
      g.stroke();
      g.fillStyle = tone(era, '#ffffff');
      g.beginPath();
      g.moveTo(60, 22);
      g.lineTo(44, 11);
      g.lineTo(44, 33);
      g.closePath();
      g.fill();
      g.fillStyle = tone(era, '#ffd400');
      g.beginPath();
      g.arc(40, 46, 8, 0, Math.PI * 2);
      g.fill();
    },
    t('PRZYJĘCIE!'),
    72,
    68,
    era
  );
}

/** The moment to tackle: an exclamation in a ring. */
function nowTexture(era = null) {
  return badgeTexture(
    (g, w, h) => {
      g.fillStyle = tone(era, 'rgba(4, 12, 29, 0.92)');
      g.fillRect(0, 0, w, h);
      g.fillStyle = tone(era, '#3ddc6a');
      g.fillRect(0, 0, w, 6);
      g.fillRect(0, h - 6, w, 6);
      g.strokeStyle = tone(era, '#7dffa4');
      g.lineWidth = 6;
      g.beginPath();
      g.arc(34, h / 2, 17, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = tone(era, '#7dffa4');
      g.beginPath();
      g.arc(34, h / 2, 8, 0, Math.PI * 2);
      g.fill();
    },
    t('TERAZ!'),
    66,
    68,
    era
  );
}

// KLEPKA run arrow: a faint green arrow on the turf ahead of the runner, along his run (the direction is
// read off his figure's own movement, so it needs nothing new in the snapshot and works online as well)
export const RUN_ARROW = Object.freeze({
  LEN: 3.4, // m, along the run
  WIDTH: 1.25, // m
  START: 0.8, // m ahead of his feet
  Y: 0.06, // over the studs (as the switch-hint ring)
  OPACITY: 0.62,
  FADE_IN: 7, // 1/s
  FADE_OUT: 5,
  DIR_SMOOTH: 9, // 1/s: how fast the arrow swings to his running direction
  MOVING: 1.2, // m/s: slower than this he has arrived: the arrow keeps its direction and dims...
  IDLE: 0.4, // ...to this share
});

/** Three chevrons pointing to the top of the canvas, the nearest faintest. */
function runArrowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 352;
  const g = cv.getContext('2d');
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const tipY = 30 + i * 108; // i = 0: the far chevron (top), the brightest
    g.strokeStyle = `rgba(125, 255, 164, ${1 - i * 0.3})`;
    g.lineWidth = 22;
    g.beginPath();
    g.moveTo(18, tipY + 62);
    g.lineTo(64, tipY);
    g.lineTo(110, tipY + 62);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeRunArrow() {
  const A = RUN_ARROW;
  const geo = new THREE.PlaneGeometry(A.WIDTH, A.LEN);
  geo.translate(0, A.LEN / 2, 0); // base at the origin, the tip (canvas top) along local +Y...
  geo.rotateX(-Math.PI / 2); // ...flat on the turf: the tip along -Z
  const mat = new THREE.MeshBasicMaterial({
    map: runArrowTexture(),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.visible = false;
  return mesh;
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
    this.touch = makeSprite(touchTexture(), 0.62);
    this.now = makeSprite(nowTexture(), 0.62);
    this._era = null; // (the badges as drawn: null = today's)
    this.runArrow = makeRunArrow();
    this.group.add(this.klepka, this.behind, this.dummy, this.touch, this.now, this.runArrow);
    this._arrow = { id: null, k: 0, dirX: 0, dirZ: 1, lastX: 0, lastZ: 0, velX: 0, velZ: 0, last: null };
    this._dummy = null; // { id, t, sprite } while a PUŚĆ! / PRZYJĘCIE! pop shows
    this.risk = null; // last slideRiskFromBehind() result (world passes it to the controlled player's ring)
  }

  /** findVisual(pState) -> the player's visual (root position). hidden: replay / cinematic decor off. */
  update(state, team, elapsed, findVisual, hidden = false) {
    const era = currentEra();
    if (era !== this._era) this.setEra(era);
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
    const runnerVis = !hidden && runner && onBall ? findVisual(runner) : null;
    if (hidden) this._arrow.k = 0; // a replay / cinematic: gone at once, no fade
    this._place(this.klepka, runnerVis, elapsed, 5);
    this._updateRunArrow(runnerVis?.root ? runner.id : null, runnerVis, elapsed, Boolean(state?.paused));
    const def = this.risk ? state.players.find((p) => p.id === this.risk.defenderId) : null;
    this._place(this.behind, !hidden && def ? findVisual(def) : null, elapsed, 9);
    // (the card warning goes first: never both over one man)
    this._place(this.now, !hidden && !def && ctrl?.duelNow ? findVisual(ctrl) : null, elapsed, 14);
    this._updateDummy(state, findVisual, hidden);
  }

  /**
   * The KLEPKA run arrow under the runner (id / visual; null = none: it fades out where it was). Follows his
   * figure: the arrow turns with his actual run, smoothed, and his facing while he barely moves.
   */
  _updateRunArrow(id, visual, elapsed, paused) {
    const A = RUN_ARROW;
    const a = this._arrow;
    const mesh = this.runArrow;
    const dt = a.last == null ? 0 : Math.min(0.1, Math.max(0, elapsed - a.last));
    a.last = elapsed;
    const root = visual?.root;
    if (root && id !== a.id) {
      // a new run: start from his facing, the movement takes over
      a.id = id;
      if (a.k <= 0) a.k = 0;
      a.lastX = root.position.x;
      a.lastZ = root.position.z;
      a.velX = 0;
      a.velZ = 0;
      const yaw = Number.isFinite(visual.curYaw) ? visual.curYaw : 0;
      a.dirX = Math.sin(yaw);
      a.dirZ = Math.cos(yaw);
    }
    if (root) {
      if (dt > 0 && !paused) {
        const vx = (root.position.x - a.lastX) / dt;
        const vz = (root.position.z - a.lastZ) / dt;
        const s = 1 - Math.exp(-12 * dt);
        a.velX += (vx - a.velX) * s;
        a.velZ += (vz - a.velZ) * s;
      }
      a.lastX = root.position.x;
      a.lastZ = root.position.z;
      const sp = Math.hypot(a.velX, a.velZ);
      // running: the arrow follows his run; arrived and waiting (or turning back to face the ball): it keeps
      // the last run direction and dims
      const moving = sp > A.MOVING;
      if (moving) {
        const s = 1 - Math.exp(-A.DIR_SMOOTH * dt);
        a.dirX += (a.velX / sp - a.dirX) * s;
        a.dirZ += (a.velZ / sp - a.dirZ) * s;
        const l = Math.hypot(a.dirX, a.dirZ) || 1;
        a.dirX /= l;
        a.dirZ /= l;
      }
      const target = moving ? 1 : A.IDLE;
      a.k = a.k < target ? Math.min(target, a.k + A.FADE_IN * dt) : Math.max(target, a.k - A.FADE_OUT * dt);
    } else {
      a.k = Math.max(0, a.k - A.FADE_OUT * dt);
      if (a.k <= 0) a.id = null;
    }
    if (a.k <= 0 || a.id == null) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.material.opacity = A.OPACITY * a.k * (0.85 + 0.15 * Math.sin(elapsed * 6));
    mesh.position.set(a.lastX + a.dirX * A.START, A.Y, a.lastZ + a.dirZ * A.START);
    // the tip lies along local -Z: turn it onto (dirX, dirZ)
    mesh.rotation.y = Math.atan2(a.dirX, a.dirZ) + Math.PI;
  }

  /** PUŚĆ! (game/letItRun.js): pop the badge over the player who let the ball through his legs. */
  flashDummy(playerId) {
    this._pop(playerId, this.dummy);
  }

  /** PRZYJĘCIE KIERUNKOWE (game/firstTouch.js): his first touch left the marker standing. */
  flashTouch(playerId) {
    this._pop(playerId, this.touch);
  }

  _pop(playerId, sprite) {
    if (playerId == null) return;
    if (this._dummy) this._dummy.sprite.visible = false;
    this._dummy = { id: playerId, t: 0, last: null, sprite };
  }

  _updateDummy(state, findVisual, hidden) {
    const d = this._dummy;
    if (!d) return;
    const sp = d.sprite;
    if (!state) {
      sp.visible = false;
      this._dummy = null;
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
    const img = sp.material.map.image;
    sp.scale.set(((0.62 * img.width) / img.height) * pop, 0.62 * pop, 1);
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

  /** MECZE Z KRONIKI: the badges drawn again for the era (null: today's). */
  setEra(era) {
    this._era = era ?? null;
    const redraw = (sprite, tex, h) => {
      const mat = sprite.material;
      mat.map?.dispose();
      mat.map = tex;
      mat.needsUpdate = true;
      sprite.scale.set((h * tex.image.width) / tex.image.height, h, 1);
    };
    redraw(this.klepka, klepkaTexture(this._era), 0.62);
    redraw(this.behind, behindTexture(this._era), 0.62);
    redraw(this.dummy, dummyTexture(this._era), 0.62);
    redraw(this.touch, touchTexture(this._era), 0.62);
    redraw(this.now, nowTexture(this._era), 0.62);
  }

  dispose() {
    for (const s of [this.klepka, this.behind, this.dummy, this.touch, this.now]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.runArrow.geometry.dispose();
    this.runArrow.material.map?.dispose();
    this.runArrow.material.dispose();
    this.group.removeFromParent();
  }
}
