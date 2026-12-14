// LEGENDA (game/legendPaths.js): the shooter's minifig turns into Kazimierz Kmiecik, in place, until the
// goal and its celebration are over (revert() at the kickoff). The back print rewrites itself into
// 10 KMIECIK behind a golden scan line (wipe(k)), then swap(): the 1970s mop (long, straight, brown, a
// fringe swept to one side), the face, fair skin, the nametag. Works on both kinds of kit: the baked prints (the old name / number painted over in the
// jersey colour, the sponsor kept) and the Twierdza procedural kits (fortress/kitTextures.js redraws it).
// The same change can turn him into another star (LEGEND_STARS: startLegendMorph(visual, factory, 'kuba') makes him
// Jakub Błaszczykowski, 16 BŁASZCZYKOWSKI on the back).
import * as THREE from 'three';
import { restyleKlocuchHair } from './klocuchFigure.js';
import { createNametagSprite } from './playerMesh.js';
import { drawBackPrint, getKitTextures, contrastInk, shade } from '../fortress/kitTextures.js';
import { LEGEND } from '../game/legendPaths.js';

export const LEGEND_LOOK = Object.freeze({
  hairStyle: 'seventies_long',
  hairHex: '#5b3a21',
  browHex: '#4a2e19',
  browStyle: 'straight',
  beard: 'none',
  skin: 'light_nougat',
  skinHex: '#F2C89E',
  expr: 'confident_neutral',
});

// GWIAZDA (Jakub "Kuba" Błaszczykowski, 16): short dark-blond hair with a quiff swept up to one side, a short
// trimmed beard a shade darker, stern brows and a tight, unsmiling mouth.
export const KUBA_LOOK = Object.freeze({
  hairStyle: 'short_quiff',
  hairHex: '#86653F',
  browHex: '#5E4429',
  browStyle: 'stern',
  beard: 'short_beard',
  beardHex: '#735234',
  skin: 'light_nougat',
  skinHex: '#F2C89E',
  expr: 'focused',
});

/** Who a player can turn into: the back print, the HUD's name and the look. */
export const LEGEND_STARS = Object.freeze({
  kmiecik: Object.freeze({ surname: LEGEND.surname, num: LEGEND.num, display: 'K. Kmiecik', look: LEGEND_LOOK }),
  kuba: Object.freeze({ surname: 'BŁASZCZYKOWSKI', num: '16', display: 'J. Błaszczykowski', look: KUBA_LOOK }),
});

const GOLD = '#ffd76a';

/** Has this minifig already become the legend? */
export function isLegendVisual(v) {
  return Boolean(v?._legend?.swapped);
}

/**
 * Start the change on `visual` (a LegoPlayerVisual from PlayerMeshFactory; needs visual.figure).
 * Returns the morph: wipe(k) 0..1, swap(), finish() (both at once), or null when it cannot be done.
 */
export function startLegendMorph(visual, factory, star = 'kmiecik') {
  const fig = visual?.figure;
  if (!fig?.parts?.mTorsoB) return null;
  if (visual._legend) return visual._legend;
  const m = new LegendMorph(visual, factory, star);
  visual._legend = m;
  return m;
}

class LegendMorph {
  constructor(visual, factory, star = 'kmiecik') {
    this.v = visual;
    this.factory = factory;
    this.fig = visual.figure;
    this.starId = LEGEND_STARS[star] ? star : 'kmiecik';
    this.star = LEGEND_STARS[this.starId];
    // (Kmiecik keeps the texture key he always had)
    this.texKey = this.starId === 'kmiecik' ? `legend_${visual.id}` : `legend_${this.starId}_${visual.id}`;
    this.pd = { ...(visual.playerData || {}), num: this.star.num, surname: this.star.surname };
    this.swapped = false;
    this.k = -1;
    const parts = this.fig.parts;
    this.oldBack = parts.mTorsoB.map || null;
    const img = this.oldBack?.image;
    const W = img?.naturalWidth || img?.width || 512;
    const H = img?.naturalHeight || img?.height || Math.round((W * 1280) / 1540);
    this.W = W;
    this.H = H;
    this.finalCv = this._finalBack(img, W, H);
    // the live (wiping) back
    this.cv = document.createElement('canvas');
    this.cv.width = W;
    this.cv.height = H;
    this.ctx = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.flipY = false;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = this.oldBack?.anisotropy || 4;
    this.tex.wrapS = THREE.ClampToEdgeWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this._skinTex = this._skinTextures(); // loads now: ready by the swap
  }

  /** The star's name and number (10 KMIECIK, 16 BŁASZCZYKOWSKI) on this kit's back, full size. */
  _finalBack(img, W, H) {
    const fig = this.fig;
    if (fig.kit) {
      // procedural kit: drawn from scratch with the new name / number
      const t = getKitTextures(fig.kit, { ...this.pd, skin: this.star.look.skin, texKey: this.texKey });
      this._procTex = t;
      return t.torsoBack.image;
    }
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    let jersey = fig.jerseyHex || '#A60615';
    if (img && (img.complete !== false)) {
      g.drawImage(img, 0, 0, W, H);
      try {
        // a woven print (the black kit) gives its cloth colour; a plain one is read back from the print
        if (!fig.coverHex) {
          const px = g.getImageData(Math.round(W * 0.07), Math.round(H * 0.5), 1, 1).data;
          jersey = `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
        }
      } catch {
        // a tainted canvas: the manifest colour
      }
    } else {
      g.fillStyle = jersey;
      g.fillRect(0, 0, W, H);
    }
    g.save();
    g.scale(W / 1540, H / 1280);
    // paint the old name / number over (the collar above and the sponsor below stay)
    g.fillStyle = jersey;
    g.fillRect(150, 140, 1240, 845);
    // the faint seams the cover cut through
    const hex = /^#/.test(jersey) ? jersey : rgbStrToHex(jersey);
    g.beginPath();
    g.rect(150, 140, 1240, 845);
    g.clip();
    g.strokeStyle = shade(hex, -0.42);
    g.globalAlpha = 0.3;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(465, 12);
    g.quadraticCurveTo(380, 175, 245, 305);
    g.moveTo(1075, 12);
    g.quadraticCurveTo(1160, 175, 1295, 305);
    g.stroke();
    g.globalAlpha = 1;
    drawBackPrint(g, { surname: this.star.surname, num: this.star.num, ink: contrastInk(hex), polo: this.v.team === 'blue' && !fig.isGkKit });
    g.restore();
    return cv;
  }

  /** Fair skin: the kit prints that show skin (neck / legs), or null when he already has it. */
  _skinTextures() {
    const pd = this.v.playerData || {};
    const key = pd.skin || 'light_nougat';
    if (key === this.star.look.skin) return null;
    if (this._procTex) return { torsoFront: this._procTex.torsoFront, legsBack: this._procTex.legsBack };
    const parts = this.fig.parts;
    const swapUrl = (tex) => {
      const src = tex?.image?.currentSrc || tex?.image?.src;
      if (!src || !src.includes(`_${key}.`)) return null;
      return this.factory?._loadTexture?.(src.replace(`_${key}.`, `_${this.star.look.skin}.`), false) || null;
    };
    return { torsoFront: swapUrl(parts.mTorsoF?.map), legsBack: swapUrl(parts.mLegsB?.map) };
  }

  /** k 0..1: the golden scan line runs down his back, the star's print above it. */
  wipe(k) {
    const kk = Math.max(0, Math.min(1, k));
    if (kk === this.k) return;
    const first = this.k < 0;
    this.k = kk;
    const { ctx: g, W, H } = this;
    const img = this.oldBack?.image;
    if (img && img.complete !== false) g.drawImage(img, 0, 0, W, H);
    else g.drawImage(this.finalCv, 0, 0, W, H);
    const y = H * (0.06 + 0.76 * kk);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, y);
    g.clip();
    g.drawImage(this.finalCv, 0, 0, W, H);
    g.restore();
    if (kk < 1) {
      const s = H / 426;
      const grad = g.createLinearGradient(0, y - 26 * s, 0, y + 4 * s);
      grad.addColorStop(0, 'rgba(255, 215, 106, 0)');
      grad.addColorStop(0.75, 'rgba(255, 215, 106, 0.55)');
      grad.addColorStop(1, 'rgba(255, 250, 220, 1)');
      g.fillStyle = grad;
      g.fillRect(0, y - 26 * s, W, 30 * s);
      g.fillStyle = GOLD;
      for (let i = 0; i < 14; i++) {
        const x = ((i * 97 + kk * 900) % W + W) % W;
        g.fillRect(x, y - 2 * s - ((i * 13) % 9) * s, 3 * s, 3 * s);
      }
    }
    this.tex.needsUpdate = true;
    if (first) this.fig.parts.mTorsoB.map = this.tex;
  }

  /** The flash: hair, face, skin, nametag. */
  swap() {
    if (this.swapped) return;
    this.swapped = true;
    this.wipe(1);
    const v = this.v;
    const fig = this.fig;
    const parts = fig.parts;
    const L = this.star.look;
    const look = { ...(v.playerData || {}), ...L, num: this.star.num, surname: this.star.surname };
    // what revert() puts back
    this._orig = {
      skinHex: parts.mSkin ? `#${parts.mSkin.color.getHexString()}` : null,
      torsoF: parts.mTorsoF?.map || null,
      legsB: parts.mLegsB?.map || null,
      hairHex: parts.mHair ? `#${parts.mHair.color.getHexString()}` : null,
      hairStyle: v.playerData?.hairStyle,
      face: null,
      partColors: v.partColors ? { hair: v.partColors.hair, skin: v.partColors.skin } : null,
    };
    // skin + prints that show it
    if (this._skinTex) {
      parts.mSkin?.color.set(L.skinHex);
      if (this._skinTex.torsoFront && parts.mTorsoF?.map) parts.mTorsoF.map = this._skinTex.torsoFront;
      if (this._skinTex.legsBack && parts.mLegsB?.map) parts.mLegsB.map = this._skinTex.legsBack;
    }
    // hair (rebuilds the skinned meshes: the skin colour too)
    restyleKlocuchHair(fig.root, fig.head, fig.dims, L.hairStyle, L.hairHex);
    // face
    if (this.factory?._createFaceController && parts.mFace) {
      const fc = this.factory._createFaceController({ ...look, texKey: this.texKey }, v.id);
      this._orig.face = v.faceController; // kept for revert()
      parts.mFace.map = fc.texture;
      v.faceController = fc;
      if (v._face) v._face.lastExpr = null;
    }
    setNametag(v, look);
    v._legendOrig = v.playerData || null;
    // legend: Kmiecik's card (cards/catalog.js); star: who he became
    v.playerData = { ...(v.playerData || {}), ...L, num: this.star.num, surname: this.star.surname, display: this.star.display, legend: this.starId === 'kmiecik', star: this.starId };
    if (v.partColors) {
      v.partColors.hair = L.hairHex;
      v.partColors.skin = L.skinHex;
    }
  }

  finish() {
    if (this.reverted) return;
    this.wipe(1);
    this.swap();
  }

  /** Back to the man he was (after the goal and the celebration: the kickoff; or a shot cut short). */
  revert() {
    if (this.reverted) return;
    this.reverted = true;
    const v = this.v;
    const fig = this.fig;
    const parts = fig.parts;
    if (this.oldBack) parts.mTorsoB.map = this.oldBack;
    this.tex.dispose();
    const o = this._orig;
    if (this.swapped && o) {
      if (this._skinTex) {
        if (o.skinHex) parts.mSkin?.color.set(o.skinHex);
        if (o.torsoF && parts.mTorsoF) parts.mTorsoF.map = o.torsoF;
        if (o.legsB && parts.mLegsB) parts.mLegsB.map = o.legsB;
      }
      restyleKlocuchHair(fig.root, fig.head, fig.dims, o.hairStyle, o.hairHex);
      if (o.face && parts.mFace) {
        const legendFace = v.faceController;
        parts.mFace.map = o.face.texture;
        v.faceController = o.face;
        if (v._face) v._face.lastExpr = null;
        if (legendFace !== o.face) legendFace?.dispose?.();
      }
      if (v._legendOrig) v.playerData = v._legendOrig;
      setNametag(v, v.playerData || {});
      if (v.partColors && o.partColors) Object.assign(v.partColors, o.partColors);
    }
    v._legendOrig = null;
    if (v._legend === this) v._legend = null;
  }
}

/** A fresh nametag sprite for `data` in place of the visual's current one. */
function setNametag(v, data) {
  if (!v.nametagSprite) return;
  const tag = createNametagSprite(data, v.team, v.isGkKit);
  const o = v.nametagSprite;
  tag.sprite.position.copy(o.position);
  tag.sprite.scale.copy(o.scale);
  tag.sprite.visible = o.visible;
  tag.mat.opacity = v.nametagMat?.opacity ?? tag.mat.opacity;
  o.parent?.add(tag.sprite);
  o.parent?.remove(o);
  v.nametagTex?.dispose?.();
  v.nametagMat?.dispose?.();
  v.nametagSprite = tag.sprite;
  v.nametagTex = tag.tex;
  v.nametagMat = tag.mat;
}

/**
 * The HUD's view of a player (the card, the goal banner): the legend's data once his minifig has turned,
 * else `data` itself. Matched by the roster entry (offline) or by name + number (online snapshots).
 */
export function legendDataFor(world, data) {
  if (!data || !world?.playerVisuals) return data;
  for (const v of world.playerVisuals) {
    const o = v._legendOrig;
    if (!o) continue;
    if (o === data || (o.surname && o.surname === data.surname && String(o.num ?? '') === String(data.num ?? ''))) return v.playerData;
  }
  return data;
}

function rgbStrToHex(s) {
  const m = String(s).match(/(\d+)\D+(\d+)\D+(\d+)/);
  if (!m) return '#A60615';
  const h = (n) => Math.max(0, Math.min(255, +n)).toString(16).padStart(2, '0');
  return `#${h(m[1])}${h(m[2])}${h(m[3])}`;
}

