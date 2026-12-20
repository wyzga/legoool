// Visual extras for strong devices only: BRUDNE STROJE (the dirt on the kits, scene/kitDirtFx.js + the
// figure shader's dirt term in klocuchFigure.js) and the RADAR STRZAŁU ribbon over the pitch in the goal
// replay (scene/shotRibbon.js). The radar's numbers (DOM strip, clip / reel canvas) cost nothing and show
// everywhere.
//
// Off on the weak tier (perfTier.js LOW_END: phones without a flagship GPU, integrated / weak desktop GPUs)
// and on software renderers, from the start: the figure shader is then compiled without the dirt term at all.
// A strong device whose frame rate makes the post FX watchdog step down to 'low' (world.js
// _applyRuntimeLowEnd) switches them off until a manual Ultra 2.0 selection (setRichFxRuntimeOff): the dirt is
// cleared (its shader branch is then skipped) and the ribbon is no longer drawn. ?perf=high keeps them on.
import { LOW_END, SOFTWARE_GPU } from './perfTier.js';

let runtimeOff = false;

/** The device tier allows the extras (decides whether the dirt term is compiled into the figure shader). */
export function richFxTier() {
  return !LOW_END && !SOFTWARE_GPU;
}

/** The extras are on right now (tier, and not switched off by a slow frame rate this session). */
export function richFxOn() {
  return richFxTier() && !runtimeOff;
}

/** The frame rate is not holding up on this device: no dirt and no ribbon from here on. */
export function setRichFxRuntimeOff(off = true) {
  runtimeOff = off;
}
