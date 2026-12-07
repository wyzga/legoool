// The Kappa omini for the baked kit prints (scripts/build_squad_kits.mjs, build_black_kit.mjs,
// build_gk_kit.mjs): the same traced vector mark the LED boards show (src/scene/kappaMarks.js), so the
// shirts, the shorts and the boards carry one logo.
import { KAPPA_OMINI } from "../../src/scene/kappaMarks.js";

/**
 * @param {number} cx centre of the mark
 * @param {number} cy
 * @param {number} width nominal width (the footprint of the generators' earlier hand-drawn mark)
 * @param {string} fill
 * @param {string | null} shadow a soft drop shadow in this colour (the keeper's neon print)
 */
export function kappaOminiSvg(cx, cy, width, fill = "#FFFFFF", shadow = null) {
  const w = width * 1.06;
  const s = w / KAPPA_OMINI.w;
  const h = KAPPA_OMINI.h * s;
  const at = (dx, dy, color, opacity) =>
    `<path d="${KAPPA_OMINI.d}" transform="translate(${(cx - w / 2 + dx).toFixed(1)}, ${(cy - h / 2 + dy).toFixed(1)}) scale(${s.toFixed(5)})" fill="${color}" fill-rule="evenodd"${opacity < 1 ? ` opacity="${opacity}"` : ""}/>`;
  return `${shadow ? at(3, 4, shadow, 0.42) : ""}${at(0, 0, fill, 1)}`;
}
