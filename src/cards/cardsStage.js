// WISŁA CARDS: the 3D pack opening and the card on show, ported from the wislacards repo (app/src/main.js) with
// its look unchanged: the same pack, foil, card shader, light, sparks, bloom and timing. What changed is only the
// wiring: the card in the pack is the one the goal earned (not a random draw), the collection and its dialog
// live in cardsScreen.js (the game's own layout), and the stage starts / stops with the OSIĄGNIĘCIA screen.
//
// Hooks (all optional): hint(text|null), announce(text), insets() -> { top, bottom } px kept clear of the
// card, collectTarget() -> DOMRect the collected card flies into, onCollected(card), onPackReady(card).
import * as THREE from 'three';
import { Animator, clamp, damp, ease, lerp } from './anim.js';
import { Stage } from './stage.js';
import { makeBackground, makeBurst, makeFlash, makeNoiseTexture, Sparks } from './effects.js';
import { Pack3D, PACK_BODY_H, PACK_BODY_W, PACK_H } from './pack3d.js';
import { Card3D, CARD_H, CARD_W } from './card3d.js';
import { Gestures } from './gestures.js';
import { rarityName } from './catalog.js';
import { t } from '../i18n.js';

const MIN_SCALE = 0.05;
const asset = (path) => `${import.meta.env.BASE_URL}assets/wislacards/${path}`;
const touch = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
const calm = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
// Browsers refuse vibration until the first tap on the page.
const buzz = (pattern) => {
  if (!calm && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern);
};

/** The shared textures (pack, card reverse, stadium) and a new stage on the canvas. Throws 'webgl2'. */
export async function createCardsStage(canvas, hooks) {
  const stage = new Stage(canvas);
  const loader = new THREE.TextureLoader();
  const color = async (path) => {
    const texture = await loader.loadAsync(asset(path));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = stage.maxAnisotropy;
    return texture;
  };
  const plain = (path) => loader.loadAsync(asset(path));
  const [stadium, packFront, packFrontMask, packBack, packBackMask, reverse, reverseMask] = await Promise.all([
    color('scene/stadium.webp'),
    color('pack/front.webp'),
    plain('pack/front.mask.webp'),
    color('pack/back.webp'),
    plain('pack/back.mask.webp'),
    color('cards/reverse.webp'),
    plain('cards/reverse.mask.webp'),
  ]);
  return new CardsStage(stage, hooks, {
    stadium,
    packFront: { map: packFront, mask: packFrontMask },
    packBack: { map: packBack, mask: packBackMask },
    reverse: { map: reverse, mask: reverseMask },
  });
}

export class CardsStage {
  constructor(stage, hooks, textures) {
    this.stage = stage;
    this.hooks = hooks || {};
    this.anim = new Animator();
    this.state = 'idle';
    this.loader = new THREE.TextureLoader();
    this.time = 0;
    this.seenPack = false;
    this.seenCard = false;
    this.running = false;
    this.reverseMap = textures.reverse.map;
    this.reverseMask = textures.reverse.mask;

    // Where things are this frame. Tweens write here and the render loop copies it onto the meshes.
    this.P = { x: 0, y: 0, z: 0, s: 1, rx: 0, ry: 0, rz: 0 };
    this.C = { x: 0, y: 0, z: 0, s: 1, rx: 0, ry: Math.PI, rz: 0 };
    this.spin = { x: 0, y: 0, vx: 0, vy: 0, dragging: false };
    this.sway = 0;
    this.swayNow = { x: 0, y: 0 };
    this.shake = 0;
    this.zoom = { value: 1, goal: 1, x: 0, y: 0, goalX: 0, goalY: 0 };
    this.tilt = { x: 0, y: 0, goalX: 0, goalY: 0, base: null };
    // silver: 1 while a Silver card is on its way or on show, so the light around it turns platinum.
    this.fx = { glow: 0, gold: 0, dim: 0, rays: 0, rare: 0, silver: 0 };

    this.shared = {
      uKey: { value: new THREE.Vector3(-0.3, 0.5, 0.8).normalize() },
      uTime: { value: 0 },
      uNoise: { value: makeNoiseTexture() },
      uSilver: { value: 0 },
    };

    const { scene } = stage;
    this.background = makeBackground(textures.stadium);
    this.burst = makeBurst();
    this.flash = makeFlash();
    this.sparks = new Sparks();
    this.pack = new Pack3D(this.shared, textures.packFront, textures.packBack);
    this.card = new Card3D(this.shared, textures.reverse);
    scene.add(this.background, this.burst, this.pack.group, this.card.group, this.sparks.points, this.flash);
    this.pack.group.visible = false;

    stage.onResize = (view) => this.layout(view);
    this.layout(stage.view);

    this.gestures = new Gestures(stage.canvas, {
      start: () => {
        this.spin.dragging = true;
        this.spin.vx = this.spin.vy = 0;
      },
      drag: (dx, dy) => this.drag(dx, dy),
      release: (vx, vy) => this.release(vx, vy),
      tap: (x, y) => this.tap(x, y),
      pinch: (ratio, x, y, dx, dy) => this.pinch(ratio, x, y, dx, dy),
      hover: (x, y) => this.hover(x, y),
    });
    this.listenToTilt();
  }

  // ---------- run / stop (only while the OSIĄGNIĘCIA screen is up) ----------

  start() {
    if (this.running) return;
    this.running = true;
    this.stage.resize();
    let last = performance.now();
    this.stage.renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.frame(dt);
    });
  }

  stop() {
    this.running = false;
    this.stage.renderer.setAnimationLoop(null);
  }

  // ---------- layout ----------

  layout(view) {
    // Room for the top bar and the hint, including whatever the phone's notch and home bar take.
    const ins = this.hooks.insets?.() || { top: 70, bottom: 70 };
    const top = ins.top;
    const bottom = ins.bottom;
    const usable = (view.height - top - bottom) * view.perPixel;
    this.centerY = ((bottom - top) / 2) * view.perPixel;
    // A page starting in a tiny window has no usable room at all, which must not turn into a negative size.
    this.packScale = Math.max(MIN_SCALE, Math.min((view.worldW * 0.76) / PACK_BODY_W, (usable * 0.94) / PACK_BODY_H));
    this.cardScale = Math.max(MIN_SCALE, Math.min((view.worldW * 0.9) / CARD_W, (usable * 0.98) / CARD_H));
    // Enough zoom to reach the texture's own 1500 pixels across, and a bit beyond.
    const cardPixels = ((this.cardScale * CARD_W) / view.perPixel) * view.dpr;
    this.maxZoom = clamp((1500 / cardPixels) * 1.3, 2.4, 4);

    this.burst.scale.setScalar(Math.max(view.worldW, view.worldH) * 1.7);
    this.background.material.uniforms.uAspect.value = view.width / view.height;
    this.sparks.material.uniforms.uScale.value = view.pointScale;

    // A falling pack follows the window too, or it would land at the size of the window it started in.
    if (this.state === 'pack' || this.state === 'dropping') this.P.s = this.packScale;
    if (this.state === 'pack') this.P.y = this.centerY;
    if (this.state === 'card' || this.state === 'inspect') this.C.y = this.centerY;
  }

  relayout() {
    this.layout(this.stage.view);
  }

  // ---------- input ----------

  get interactive() {
    return this.state === 'pack' || this.state === 'card' || this.state === 'inspect';
  }

  get holdingCard() {
    return this.state === 'card' || this.state === 'inspect';
  }

  drag(dx, dy) {
    if (!this.interactive) return;
    if (this.holdingCard && this.zoom.goal > 1.12) {
      const { perPixel } = this.stage.view;
      this.zoom.goalX += dx * perPixel;
      this.zoom.goalY -= dy * perPixel;
      this.clampPan();
      return;
    }
    const perPixelTurn = (Math.PI * 1.25) / Math.min(this.stage.view.width, 520);
    this.spin.y += dx * perPixelTurn;
    this.spin.x = clamp(this.spin.x + dy * perPixelTurn * 0.7, -0.85, 0.85);
  }

  release(vx, vy) {
    this.spin.dragging = false;
    if (!this.interactive) return;
    if (this.holdingCard && this.zoom.goal > 1.12) return;
    const perPixelTurn = (Math.PI * 1.25) / Math.min(this.stage.view.width, 520);
    this.spin.vy = clamp(vx * perPixelTurn, -9, 9);
    this.spin.vx = clamp(vy * perPixelTurn * 0.7, -3, 3);
  }

  /** Arrows / d-pad / stick: a push of the held pack or card. */
  nudge(dx, dy) {
    if (!this.interactive) return;
    const step = 0.35;
    this.spin.y += dx * step;
    this.spin.x = clamp(this.spin.x + dy * step, -0.85, 0.85);
  }

  isOver(x, y, object, width, height) {
    const { perPixel, width: W, height: H } = this.stage.view;
    const wx = (x - W / 2) * perPixel - object.x;
    const wy = (H / 2 - y) * perPixel - object.y;
    return Math.abs(wx) <= ((width * object.s) / 2) * 1.04 && Math.abs(wy) <= ((height * object.s) / 2) * 1.04;
  }

  tap(x, y) {
    this.spin.dragging = false;
    if (this.state === 'pack') {
      if (this.isOver(x, y, this.P, PACK_BODY_W, PACK_BODY_H)) this.openPack();
    } else if (this.holdingCard) {
      if (this.zoom.goal > 1.12) this.resetZoom();
      else if (this.state === 'card' && this.isOver(x, y, this.C, CARD_W, CARD_H)) this.collect();
    }
  }

  /** Enter / A: open the pack, or put the card in the album. */
  confirm() {
    if (this.state === 'pack') this.openPack();
    else if (this.state === 'card') this.collect();
    else if (this.state === 'inspect' && this.zoom.goal > 1.12) this.resetZoom();
  }

  pinch(ratio, x, y, dx, dy) {
    if (!this.holdingCard) return;
    const z = this.zoom;
    const before = z.goal;
    z.goal = clamp(z.goal * ratio, 1, this.maxZoom);
    const applied = z.goal / before;
    // Keep what is under the fingers where it is.
    const at = this.stage.toWorld(x, y);
    const fromX = at.x;
    const fromY = at.y - this.centerY;
    z.goalX = fromX + (z.goalX - fromX) * applied + dx * this.stage.view.perPixel;
    z.goalY = fromY + (z.goalY - fromY) * applied - dy * this.stage.view.perPixel;
    this.clampPan();
    this.spin.vx = this.spin.vy = 0;
    this.updateHint();
  }

  zoomBy(ratio) {
    this.pinch(ratio, this.stage.view.width / 2, this.stage.view.height / 2, 0, 0);
  }

  clampPan() {
    const z = this.zoom;
    const { worldW, worldH } = this.stage.view;
    const size = this.cardScale * z.goal;
    const roomX = Math.max(0, (CARD_W * size) / 2 - worldW * 0.38);
    const roomY = Math.max(0, (CARD_H * size) / 2 - worldH * 0.36);
    z.goalX = clamp(z.goalX, -roomX, roomX);
    z.goalY = clamp(z.goalY, -roomY, roomY);
  }

  resetZoom() {
    Object.assign(this.zoom, { goal: 1, goalX: 0, goalY: 0 });
    this.updateHint();
  }

  hover(x, y) {
    const { width, height } = this.stage.view;
    this.tilt.goalX = (x / width - 0.5) * 2;
    this.tilt.goalY = (y / height - 0.5) * 2;
    this.stage.canvas.classList.toggle(
      'can-press',
      (this.state === 'pack' && this.isOver(x, y, this.P, PACK_BODY_W, PACK_BODY_H)) ||
        (this.state === 'card' && this.isOver(x, y, this.C, CARD_W, CARD_H))
    );
  }

  // Tilting the phone moves the shine, the way it would on a real card.
  listenToTilt() {
    const onOrientation = (event) => {
      if (!this.running || event.gamma == null || event.beta == null) return;
      this.tilt.base ??= { gamma: event.gamma, beta: event.beta };
      // Follow the way the phone is held, so only small moves count.
      this.tilt.base.gamma += (event.gamma - this.tilt.base.gamma) * 0.004;
      this.tilt.base.beta += (event.beta - this.tilt.base.beta) * 0.004;
      this.tilt.goalX = clamp((event.gamma - this.tilt.base.gamma) / 22, -1, 1);
      this.tilt.goalY = clamp((event.beta - this.tilt.base.beta) / 22, -1, 1);
    };
    const start = () => window.addEventListener('deviceorientation', onOrientation);
    // iOS only allows the sensor after asking during a tap.
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      this.stage.canvas.addEventListener(
        'click',
        () => {
          DeviceOrientationEvent.requestPermission()
            .then((answer) => {
              if (answer === 'granted') start();
            })
            .catch(() => {});
        },
        { once: true }
      );
    } else start();
  }

  // ---------- interface ----------

  hint(text) {
    this.hooks.hint?.(text || null, { overCard: this.holdingCard && this.zoom.goal > 1.12 });
  }

  updateHint() {
    const press = touch ? t('Stuknij') : t('Kliknij');
    if (this.state === 'pack') {
      this.hint(
        this.seenPack
          ? t('{press} paczkę, żeby ją otworzyć', { press })
          : t('{turn} i {press}, żeby ją otworzyć', {
              turn: touch ? t('Obróć paczkę palcem') : t('Obróć paczkę myszą'),
              press: press.toLowerCase(),
            })
      );
    } else if (this.state === 'card') {
      if (this.zoom.goal > 1.12) this.hint(t('{press}, żeby oddalić', { press }));
      else if (this.seenCard) this.hint(t('{press} kartę, żeby dodać ją do kolekcji', { press }));
      else
        this.hint(
          t('{how}. {press}, żeby dodać do kolekcji', {
            how: touch ? t('Obracaj palcem, przybliżaj dwoma palcami') : t('Obracaj myszą, przybliżaj kółkiem'),
            press,
          })
        );
    } else if (this.state === 'inspect') {
      this.hint(this.zoom.goal > 1.12 ? t('{press}, żeby oddalić', { press }) : null);
    } else this.hint(null);
  }

  announce(card) {
    this.hooks.announce?.(t('Nowa karta: {name}, {rarity}.', { name: `${card.first} ${card.last}`, rarity: rarityName(card) }));
  }

  // ---------- textures ----------

  async loadCard(card) {
    const [map, mask] = await Promise.all([
      this.loader.loadAsync(asset(`cards/${card.id}.webp`)),
      this.loader.loadAsync(asset(`cards/${card.id}.mask.webp`)),
    ]);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.stage.maxAnisotropy;
    // Upload now, while nothing moves, so the animation does not stutter later.
    this.stage.renderer.initTexture(map);
    this.stage.renderer.initTexture(mask);
    return { map, mask };
  }

  disposeCard(textures) {
    textures?.map.dispose();
    textures?.mask.dispose();
  }

  /** Everything off the stage (leaving the screen, or the album over it). */
  clear() {
    this.anim.items = [];
    this.pack.group.visible = false;
    this.pack.reset();
    this.card.group.visible = false;
    this.card.sandwich(false);
    this.card.show({ map: this.reverseMap, mask: this.reverseMask }, 'base');
    if (this.activeTextures) this.disposeCard(this.activeTextures);
    if (this.inspected) this.disposeCard(this.inspected);
    // a pack left before it was opened: its card's textures go too, once they are in
    this.pendingTextures?.then((tx) => this.disposeCard(tx)).catch(() => {});
    this.activeTextures = null;
    this.inspected = null;
    this.pendingCard = null;
    this.pendingTextures = null;
    this.goldenRain = 0;
    this.shake = 0;
    this.flash.visible = false;
    this.burst.material.uniforms.uRing.value = -1;
    Object.assign(this.fx, { rays: 0, glow: 0, gold: 0, dim: 0, silver: 0, rare: 0 });
    this.state = 'idle';
    this.hint(null);
  }

  // ---------- pack ----------

  /** The sealed pack with this card inside drops in. */
  async spawnPack(card) {
    this.clear();
    this.pendingCard = card;
    this.pendingTextures = this.loadCard(card);
    this.pendingTextures.catch(() => this.hooks.onError?.());

    const { pack, P, spin } = this;
    pack.reset();
    pack.group.visible = true;
    Object.assign(spin, { x: 0, y: 0, vx: 0, vy: 0 });
    Object.assign(P, { x: 0, z: 0, s: this.packScale, rx: 0, rz: 0, ry: 0 });
    this.state = 'dropping';
    this.sway = 0;

    if (calm) {
      P.y = this.centerY;
    } else {
      const from = this.stage.view.worldH / 2 + this.packScale * PACK_H * 0.6;
      this.anim.tween(
        0.5,
        (v) => {
          P.ry = (1 - v) * -1.1;
          P.rz = (1 - v) * 0.16;
        },
        { ease: ease.outCubic }
      );
      await this.anim.tween(
        0.5,
        (v) => {
          P.y = lerp(from, this.centerY, v);
        },
        { ease: ease.outBack }
      );
      if (this.pendingCard !== card) return; // left meanwhile
      this.sparks.fountain(0, this.centerY - this.packScale * PACK_BODY_H * 0.5, 0.4, this.packScale * PACK_BODY_W, 26, {
        speed: 3.2,
        life: 0.8,
        size: 0.07,
      });
      buzz(8);
    }
    P.ry = 0;
    P.rz = 0;
    this.state = 'pack';
    this.anim.tween(0.5, (v) => {
      this.sway = v;
    });
    this.updateHint();
    this.seenPack = true;
    this.hooks.onPackReady?.(card);
  }

  async openPack() {
    if (this.state !== 'pack') return;
    const card = this.pendingCard;
    const rare = card.rarity !== 'base';
    const { anim, pack, P, C, spin, sparks, burst, fx } = this;
    const { tear } = pack;
    this.state = 'opening';
    this.hint(null);
    fx.rare = rare ? 1 : 0;
    fx.silver = card.rarity === 'silver' ? 1 : 0;
    burst.material.uniforms.uRare.value = fx.rare;
    burst.position.set(0, this.centerY, -1.2);

    // Bring the pack back to face the viewer, whichever way it was turned.
    const heldY = spin.y + this.swayNow.y;
    const turnX = spin.x + this.swayNow.x;
    const turnY = heldY - Math.round(heldY / (Math.PI * 2)) * Math.PI * 2;
    Object.assign(spin, { x: 0, y: 0, vx: 0, vy: 0 });
    this.sway = 0;
    anim.tween(
      0.32,
      (v) => {
        P.rx = turnX * (1 - v);
        P.ry = turnY * (1 - v);
      },
      { ease: ease.outCubic }
    );

    let textures;
    try {
      textures = await this.pendingTextures;
    } catch (e) {
      return; // onError already told the screen
    }
    if (this.pendingCard !== card) return;

    if (calm) {
      this.showCardCalmly(card, textures);
      return;
    }

    buzz(10);

    // Tension: the seam starts to glow and the pack strains. A Golden or Silver card gives itself away here.
    const charge = rare ? 1.25 : 0.72;
    const startScale = P.s;
    await anim.tween(
      0.12,
      (v) => {
        P.s = startScale * (1 - 0.035 * v);
      },
      { ease: ease.outQuad }
    );
    let trickle = 0;
    await anim.tween(
      charge,
      (v, tt) => {
        P.s = startScale * lerp(0.965, 1.05, v);
        this.shake = v * v * (rare ? 0.05 : 0.026);
        tear.uGlow.value = v * (rare ? 0.85 : 0.55);
        fx.glow = v * (rare ? 0.55 : 0.3);
        fx.dim = v * 0.7;
        fx.rays = v * (rare ? 0.34 : 0.08);
        if (rare) fx.gold = v;
        trickle += tt * (rare ? 0.5 : 0.25);
        if (trickle > 1) {
          trickle = 0;
          const tearAt = P.y + pack.tearHeight * P.s;
          sparks.spawn((Math.random() - 0.5) * PACK_BODY_W * P.s, tearAt, 0.3, (Math.random() - 0.5) * 1.4, 1.2 + Math.random() * 1.6, 0.3, {
            life: 0.7,
            size: 0.07,
            gravity: 1.2,
          });
        }
      },
      { ease: ease.inQuad }
    );
    if (this.pendingCard !== card) return;

    this.card.show(textures, card.rarity);

    // The tear runs across the pack from left to right.
    pack.armTear();
    pack.sandwich(true);
    this.card.sandwich(true);
    buzz(18);
    const tearAt = () => P.y + pack.tearHeight * P.s;
    const halfW = (PACK_BODY_W * P.s) / 2;
    let last = 0;
    await anim.tween(
      rare ? 0.5 : 0.36,
      (v) => {
        tear.uProgress.value = v;
        tear.uGlow.value = lerp(rare ? 0.85 : 0.55, 1.1, v);
        this.shake = (rare ? 0.05 : 0.026) * (1 - v * 0.6);
        const n = Math.floor((v - last) * (rare ? 90 : 56));
        if (n > 0) {
          last = v;
          for (let i = 0; i < n; i++) {
            sparks.spawn(lerp(-halfW, halfW, v), tearAt(), 0.35, (Math.random() - 0.3) * 3.2, Math.random() * 4.6 - 0.7, Math.random() * 1.4, {
              life: 0.75,
              size: 0.1,
              gravity: 3.4,
              drag: 1.5,
            });
          }
        }
      },
      { ease: ease.inOutQuad }
    );
    if (this.pendingCard !== card) return;

    // Open. Light pours out and the strip flies away.
    buzz(rare ? [40, 30, 70] : 30);
    this.shake = rare ? 0.16 : 0.09;
    this.flashOnce(rare ? 0.8 : 0.5, rare ? 0.42 : 0.28);
    sparks.fountain(0, tearAt(), 0.1, halfW * 1.8, rare ? 170 : 90, { speed: rare ? 11 : 8, size: 0.13, life: 1.5 });

    // The torn strip tumbles off to one side. It stays in the air long enough to be seen.
    const strip = pack.stripGroup;
    const spinSign = Math.random() < 0.5 ? -1 : 1;
    anim.tween(
      1.15,
      (v, tt) => {
        strip.position.x = v * 1.75 * spinSign;
        strip.position.y = pack.tearHeight + v * 1.15 - tt * tt * 2.6;
        strip.position.z = v * 0.9;
        strip.rotation.z = (v * 0.9 + tt * 0.9) * -spinSign;
        strip.rotation.x = v * 1.5 + tt * 2.2;
        if (tt >= 1) strip.visible = false;
      },
      { ease: ease.outCubic }
    );

    anim.tween(
      0.3,
      (v) => {
        tear.uOpen.value = v;
        tear.uInner.value = v * (rare ? 1.25 : 1);
        tear.uGlow.value = lerp(1.1, 0.35, v);
        fx.dim = lerp(0.7, 1, v);
        fx.rays = lerp(rare ? 0.34 : 0.08, rare ? 1.05 : 0.72, v);
        fx.glow = lerp(rare ? 0.55 : 0.3, rare ? 1 : 0.62, v);
      },
      { ease: ease.outQuad }
    );
    anim.tween(
      0.45,
      (v) => {
        P.rx = -0.2 * v;
      },
      { ease: ease.outCubic }
    );

    // The card climbs out, back first, while the pack drops away beneath it.
    const packStartY = P.y;
    Object.assign(C, { x: 0, z: 0, s: P.s, rx: 0, rz: 0, ry: Math.PI });
    C.y = P.y + 0.08 * P.s;
    const riseStart = C.y;
    this.card.group.visible = true;
    this.card.sweep = -1;
    this.anim.tween(
      1.05,
      (v) => {
        P.y = packStartY - v * (this.stage.view.worldH * 0.7 + PACK_H * P.s);
        P.rz = v * 0.22;
        P.rx = lerp(-0.2, -0.5, v);
      },
      { ease: ease.inCubic, delay: 0.3 }
    );
    const climb = rare ? 1.0 : 0.72;
    anim.tween(
      climb,
      (v) => {
        C.y = riseStart + v * CARD_H * P.s * 0.62;
        C.rx = -0.14 * (1 - v);
      },
      { ease: ease.outQuad, delay: 0.03 }
    );
    anim.tween(
      1.6,
      (v, tt) => {
        tear.uInner.value = (1 - tt) * (rare ? 1.25 : 1);
      },
      { delay: 0.3 }
    );
    await anim.wait(climb * 0.82);
    if (this.pendingCard !== card) return;

    // A last run up, then the spin. A Golden or Silver card turns more and lands harder.
    const riseY = C.y;
    const riseScale = C.s;
    const turns = rare ? 3 : 2;
    const fromAngle = Math.PI;
    const toAngle = -Math.PI * 2 * turns;
    const flight = rare ? 1.45 : 1.05;
    if (rare) {
      this.goldenRain = 3.6;
      fx.gold = 1;
    }
    await anim.tween(
      flight,
      (v, tt) => {
        C.y = lerp(riseY, this.centerY, ease.inOutCubic(tt));
        C.s = lerp(riseScale, this.cardScale, ease.outCubic(tt));
        C.z = Math.sin(tt * Math.PI) * 1.4;
        C.ry = lerp(fromAngle, toAngle, v);
        C.rz = Math.sin(tt * Math.PI) * 0.1;
        burst.position.y = lerp(this.centerY, C.y, 0.6);
      },
      { ease: ease.outQuart }
    );
    if (this.pendingCard !== card) return;

    Object.assign(C, { ry: 0, rz: 0, z: 0 });
    this.card.sandwich(false);
    this.landCard(rare);
    pack.group.visible = false;

    this.activeTextures = textures;
    this.zoom = { value: 1, goal: 1, x: 0, y: 0, goalX: 0, goalY: 0 };
    this.announce(card);
    this.state = 'card';
    this.anim.tween(0.8, (v) => {
      this.sway = v;
    });
    this.updateHint();
    this.seenCard = true;
  }

  showCardCalmly(card, textures) {
    this.card.show(textures, card.rarity);
    this.fx.silver = card.rarity === 'silver' ? 1 : 0;
    Object.assign(this.C, { x: 0, y: this.centerY, z: 0, s: this.cardScale, rx: 0, ry: 0, rz: 0 });
    this.card.group.visible = true;
    this.pack.group.visible = false;
    this.activeTextures = textures;
    this.zoom = { value: 1, goal: 1, x: 0, y: 0, goalX: 0, goalY: 0 };
    this.announce(card);
    this.state = 'card';
    this.updateHint();
    this.seenCard = true;
  }

  flashOnce(power, duration) {
    this.flash.visible = true;
    this.anim
      .tween(
        duration,
        (v) => {
          this.flash.material.uniforms.uFlash.value = power * (1 - v);
        },
        { ease: ease.outQuad }
      )
      .then(() => {
        this.flash.visible = false;
      });
  }

  landCard(rare) {
    const { anim, burst, fx, sparks } = this;
    buzz(rare ? [30, 40, 90] : 26);
    this.shake = rare ? 0.2 : 0.08;
    this.flashOnce(rare ? 0.7 : 0.22, rare ? 0.55 : 0.3);
    burst.position.set(0, this.centerY, -1.2);
    sparks.burst(0, this.centerY, 0.6, rare ? 240 : 110, { speed: rare ? 13 : 9, size: rare ? 0.15 : 0.12, life: rare ? 1.6 : 1.15 });

    anim
      .tween(
        rare ? 1.25 : 0.9,
        (v) => {
          burst.material.uniforms.uRing.value = v;
        },
        { ease: ease.outCubic }
      )
      .then(() => {
        burst.material.uniforms.uRing.value = -1;
      });
    anim
      .tween(
        rare ? 1.15 : 0.85,
        (v) => {
          this.card.sweep = v;
        },
        { ease: ease.inOutQuad, delay: 0.05 }
      )
      .then(() => {
        this.card.sweep = -1;
      });

    // The light behind the card settles and stays, stronger for a Golden or Silver card.
    const rays = fx.rays;
    const glow = fx.glow;
    const dim = fx.dim;
    anim.tween(
      1.3,
      (v) => {
        fx.rays = lerp(rays, rare ? 0.3 : 0.17, v);
        fx.glow = lerp(glow, rare ? 0.34 : 0.14, v);
        fx.dim = lerp(dim, 0.5, v);
      },
      { ease: ease.outCubic }
    );
  }

  // ---------- into the collection ----------

  async collect() {
    if (this.state !== 'card') return;
    const card = this.pendingCard;
    const { anim, C, fx, sparks } = this;
    this.state = 'collecting';
    this.hint(null);
    this.resetZoom();
    this.sway = 0;

    const box = this.hooks.collectTarget?.() || { left: this.stage.view.width - 80, top: 20, width: 60, height: 40 };
    const canvasBox = this.stage.canvas.getBoundingClientRect();
    const target = this.stage.toWorld(box.left - canvasBox.left + box.width / 2, box.top - canvasBox.top + box.height / 2);
    const heldY = C.ry + this.spin.y + this.swayNow.y;
    const from = {
      x: this.zoom.x,
      y: this.centerY + this.zoom.y,
      s: C.s * this.zoom.value,
      rx: C.rx + this.spin.x + this.swayNow.x,
      ry: heldY - Math.round(heldY / (Math.PI * 2)) * Math.PI * 2,
    };
    const size = (box.height * 0.9 * this.stage.view.perPixel) / CARD_H;
    const rays = fx.rays;
    const glow = fx.glow;
    const gold = fx.gold;
    const dim = fx.dim;

    if (!calm) {
      let trail = 0;
      await anim.tween(
        0.62,
        (v, tt) => {
          C.x = lerp(from.x, target.x, v);
          C.y = lerp(from.y, target.y, v);
          C.s = lerp(from.s, size, v);
          C.rx = from.rx * (1 - tt);
          C.ry = lerp(from.ry, Math.PI * -2, tt);
          C.rz = Math.sin(tt * Math.PI) * -0.3;
          fx.rays = rays * (1 - tt);
          fx.glow = glow * (1 - tt);
          fx.gold = gold * (1 - tt);
          fx.dim = dim * (1 - tt);
          trail += tt;
          if (trail > 1.2) {
            trail = 0;
            sparks.spawn(C.x, C.y, 0.4, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, 0, { life: 0.55, size: 0.09, gravity: 0.6 });
          }
        },
        { ease: ease.inBack }
      );
    }
    if (this.pendingCard !== card) return;
    Object.assign(fx, { rays: 0, glow: 0, gold: 0, dim: 0, silver: 0 });
    this.card.group.visible = false;
    this.card.show({ map: this.reverseMap, mask: this.reverseMask }, 'base');
    this.disposeCard(this.activeTextures);
    this.activeTextures = null;
    this.pendingCard = null;
    this.state = 'idle';
    buzz(14);
    if (!calm) sparks.burst(target.x, target.y, 0.4, 34, { speed: 3.2, size: 0.08, life: 0.65, gravity: 0.8 });
    this.hooks.onCollected?.(card);
  }

  // ---------- a card from the album ----------

  async inspect(card) {
    this.clear();
    this.state = 'inspecting';
    const textures = await this.loadCard(card).catch(() => null);
    if (this.state !== 'inspecting') {
      this.disposeCard(textures);
      return false;
    }
    if (!textures) {
      this.state = 'idle';
      this.hooks.onError?.();
      return false;
    }
    this.inspected = textures;
    this.card.show(textures, card.rarity);
    this.fx.silver = card.rarity === 'silver' ? 1 : 0;
    Object.assign(this.spin, { x: 0, y: 0, vx: 0, vy: 0 });
    this.zoom = { value: 1, goal: 1, x: 0, y: 0, goalX: 0, goalY: 0 };
    Object.assign(this.C, { x: 0, y: this.centerY, z: 0, rx: 0, ry: 0, rz: 0, s: this.cardScale * 0.8 });
    this.card.group.visible = true;
    this.fx.rays = card.rarity === 'base' ? 0.17 : 0.3;
    this.fx.glow = 0.14;
    this.fx.dim = 0.5;
    this.burst.material.uniforms.uRare.value = card.rarity === 'base' ? 0 : 1;
    this.burst.position.set(0, this.centerY, -1.2);
    this.state = 'inspect';
    this.sway = 1;
    this.updateHint();
    return true;
  }

  // ---------- frame ----------

  applySpin(dt) {
    const s = this.spin;
    if (!s.dragging) {
      s.y += s.vy * dt;
      s.x = clamp(s.x + s.vx * dt, -0.85, 0.85);
      const friction = Math.exp(-3.2 * dt);
      s.vy *= friction;
      s.vx *= friction;
      // Comes to rest with one of its two faces towards the viewer, never edge-on.
      if (Math.abs(s.vy) < 1.1) {
        const home = Math.round(s.y / Math.PI) * Math.PI;
        s.y = damp(s.y, home, 5, dt);
      }
      if (Math.abs(s.vx) < 0.8) s.x = damp(s.x, 0, 5, dt);
    }
  }

  frame(dt) {
    this.time += dt;
    const tm = this.time;
    this.anim.update(dt);
    if (this.interactive) this.applySpin(dt);

    const tilt = this.tilt;
    tilt.x = damp(tilt.x, tilt.goalX, 7, dt);
    tilt.y = damp(tilt.y, tilt.goalY, 7, dt);

    // The key light wanders slowly by itself and follows the hand.
    const key = this.shared.uKey.value;
    key.set(-0.24 + Math.sin(tm * 0.47) * 0.34 + tilt.x * 0.55, 0.46 + Math.cos(tm * 0.37) * 0.2 - tilt.y * 0.45, 0.82).normalize();
    this.shared.uTime.value = tm;

    const swayX = (Math.cos(tm * 0.83) * 0.05 + tilt.y * 0.12) * this.sway;
    const swayY = (Math.sin(tm * 0.62) * 0.1 + tilt.x * 0.2) * this.sway;
    this.swayNow.x = swayX;
    this.swayNow.y = swayY;

    this.shake = Math.max(0, this.shake - dt * 0.34);
    const shake = this.shake;
    const jitterX = shake ? Math.sin(tm * 73) * shake : 0;
    const jitterY = shake ? Math.sin(tm * 91 + 1) * shake : 0;

    const { P, C } = this;
    const packGroup = this.pack.group;
    if (packGroup.visible) {
      const heldX = this.state === 'pack' ? this.spin.x + swayX : 0;
      const heldY = this.state === 'pack' ? this.spin.y + swayY : 0;
      packGroup.position.set(P.x + jitterX, P.y + jitterY, P.z);
      packGroup.scale.setScalar(P.s);
      packGroup.rotation.set(P.rx + heldX, P.ry + heldY, P.rz + jitterX * 0.35);
    }

    const cardGroup = this.card.group;
    if (cardGroup.visible) {
      const z = this.zoom;
      let extraX = 0;
      let extraY = 0;
      let scale = C.s;
      let x = C.x;
      let y = C.y;
      if (this.holdingCard) {
        z.value = damp(z.value, z.goal, 13, dt);
        z.x = damp(z.x, z.goalX, 13, dt);
        z.y = damp(z.y, z.goalY, 13, dt);
        C.s = damp(C.s, this.cardScale, 9, dt);
        scale = C.s * z.value;
        x = z.x;
        y = this.centerY + z.y;
        // Panning a zoomed card still moves the light over it.
        const zoomed = clamp((z.value - 1) / 0.3);
        extraX = this.spin.x + swayX * (1 - zoomed * 0.6) - z.y * 0.05 * zoomed;
        extraY = this.spin.y + swayY * (1 - zoomed * 0.6) + z.x * 0.05 * zoomed;
      }
      cardGroup.position.set(x + jitterX, y + jitterY, C.z);
      cardGroup.scale.setScalar(scale);
      cardGroup.rotation.set(C.rx + extraX, C.ry + extraY, C.rz);
    }

    const { fx } = this;
    const bg = this.background.material.uniforms;
    bg.uGlow.value = fx.glow;
    bg.uGold.value = fx.gold;
    bg.uDim.value = fx.dim;
    for (const u of [bg, this.shared, this.burst.material.uniforms, this.flash.material.uniforms, this.sparks.material.uniforms])
      u.uSilver.value = fx.silver;
    bg.uParallax.value.set(tilt.x, tilt.y);

    const burst = this.burst.material.uniforms;
    burst.uTime.value = tm;
    burst.uRays.value = fx.rays;
    this.burst.visible = fx.rays > 0.002 || burst.uRing.value >= 0;

    const { worldW, worldH } = this.stage.view;
    this.dustTimer = (this.dustTimer || 0) - dt;
    if (this.dustTimer <= 0 && !calm) {
      this.dustTimer = 0.16;
      this.sparks.dust(worldW, worldH);
    }
    if (this.goldenRain > 0) {
      this.goldenRain -= dt;
      this.rainTimer = (this.rainTimer || 0) - dt;
      if (this.rainTimer <= 0) {
        this.rainTimer = 0.05;
        this.sparks.rain(worldW, worldH, 4);
      }
    }
    this.sparks.update(dt);

    if (!this.paused) this.stage.render(dt);
  }
}
