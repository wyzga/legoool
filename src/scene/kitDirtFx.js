// BRUDNE STROJE on a figure: one man's dirt levels (game/kitDirt.js) as his own three uniforms, read by the
// dirt term every figure material carries (klocuchFigure.js KF_DIRT_FRAG). Nothing is redrawn: setting a
// level is writing four numbers, and the levels are quantized, so it happens a few times a match per man.
//
// The figure's own materials (kit prints, skin, face, the kit atlas on weak devices) get his uniforms
// directly. The plain-plastic batch (klocuchFigure.js klocuchVertexColorMaterial) is shared by every figure
// on the pitch: each match man gets his own copy of it here (same shader program, so no compile; one more
// material switch per figure, which is the price of a per-man uniform).
// Strong devices only (richFx.js): off on the weak tier and on software renderers, and switched off for the
// session when a strong device's frame rate does not hold up (world.js _applyRuntimeLowEnd -> disable()).
import * as THREE from 'three';
import { KLOCUCH_DIRT_NONE } from './klocuchFigure.js';
import { richFxOn } from './richFx.js';

function hashSeed(s) {
  let h = 2166136261;
  const str = String(s ?? '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 997) * 0.731;
}

/**
 * Give a match figure its own dirt uniforms. visual = LegoPlayerVisual, fig = buildKlocuchFigure's result.
 * Returns the controller ({ set(levels), uniforms }) or null (off on this device).
 */
export function attachKitDirt(visual, fig) {
  if (!richFxOn() || !visual || !fig?.root) return null;
  const D = fig.dims || {};
  const base = KLOCUCH_DIRT_NONE;
  const U = {
    uKdLv: { value: new THREE.Vector4(0, 0, 0, 0) },
    uKdDim: {
      value: new THREE.Vector4(
        D.kneeY ?? base.uKdDim.value.x,
        D.hipY ?? base.uKdDim.value.y,
        D.torsoTopY ?? base.uKdDim.value.z,
        D.torsoW ? D.torsoW / 2 : base.uKdDim.value.w
      ),
    },
    uKdMisc: { value: new THREE.Vector4(0, hashSeed(visual.id ?? visual.root?.name), 1, 0) },
  };
  const own = new Map(); // shared batch material -> his copy
  const tag = (m) => {
    if (!m) return;
    m.userData = m.userData || {};
    m.userData.kitDirt = U;
  };
  const dress = () => {
    fig.root.traverse((o) => {
      if (!o.isMesh || !o.userData?.klocuchSkinned || Array.isArray(o.material)) return;
      const m = o.material;
      if (m.userData?.kitDirt === U) return;
      if (m.name === 'KlocuchVertexColor' && !visual.ownedMaterials?.includes(m)) {
        // shared by every figure: his own copy (same program)
        let c = own.get(m);
        if (!c) {
          c = m.clone();
          c.name = m.name;
          c.onBeforeCompile = m.onBeforeCompile;
          c.customProgramCacheKey = m.customProgramCacheKey;
          c.userData = { kitDirt: U };
          own.set(m, c);
          visual.ownedMaterials?.push(c);
        }
        o.material = c;
        return;
      }
      tag(m);
    });
  };
  dress();
  // a re-dress rebuilds the skinned meshes from the source parts (refreshKlocuchSkin): dress them again
  const skin = fig.root.userData?.klocuchSkin;
  if (skin && typeof skin.rebuild === 'function' && !skin._kitDirt) {
    const rebuild = skin.rebuild;
    skin.rebuild = (...args) => {
      const r = rebuild(...args);
      dress();
      return r;
    };
    skin._kitDirt = true;
  }
  let rev = -1;
  let off = false;
  const ctrl = {
    uniforms: U,
    /** levels = kitDirt.levels(id): { mud, grass, snow, upper, wet, rev } (quantized). */
    set(lv) {
      if (!lv || off) return;
      if (lv === ctrl._last && lv.rev === rev) return;
      rev = lv.rev;
      ctrl._last = lv;
      U.uKdLv.value.set(lv.mud || 0, lv.grass || 0, lv.snow || 0, lv.upper || 0);
      U.uKdMisc.value.x = lv.wet || 0;
    },
    clear() {
      rev = -1;
      ctrl._last = null;
      U.uKdLv.value.set(0, 0, 0, 0);
      U.uKdMisc.value.x = 0;
    },
    enable() {
      off = false;
    },
    /** A clean kit, and the shader skips the dirt term until the high graphics profile is restored. */
    disable() {
      ctrl.clear();
      off = true;
    },
    _last: null,
  };
  return ctrl;
}
