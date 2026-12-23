// The black "Wierność" match shirt (2026, the edition with the dog on the chest), drawn from scratch:
// the woven pattern, the lettering and the dog. Coordinates of LETTERS and DOG: units of the print, 1335 wide.

export const TRICOLOUR = ['#1446C8', '#F4F6F9', '#D3122B']; // from the edge of the collar / the arm down
const INK = '#F4F6F8';
const DARK = '#121217';

const poly = (g, pts) => {
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
};

const LETTERS = {
  W: [[65, 692, 108, 680, 145, 768, 186, 680, 214, 680, 140, 838, 94, 716], [224, 680, 250, 680, 188, 838, 166, 790, 184, 768]],
  I: [[274, 680, 306, 680, 306, 814, 292, 838, 274, 812]],
  E: [[326, 702, 340, 675, 442, 675, 428, 702], [346, 712, 374, 712, 374, 737, 420, 737, 407, 763, 374, 763, 374, 794, 448, 794, 432, 822, 346, 822]],
  R: [[444, 702, 458, 675, 562, 675, 598, 701, 598, 738, 566, 766, 602, 822, 562, 822, 514, 752, 552, 746, 568, 732, 568, 712, 552, 702], [474, 712, 502, 712, 502, 822, 474, 822]],
  N: [[842, 697, 856, 672, 906, 672, 958, 772, 958, 672, 988, 672, 988, 812, 962, 843, 892, 700], [862, 722, 890, 752, 890, 820, 862, 820]],
  O: [[1040, 672, 1106, 672, 1135, 704, 1135, 786, 1106, 818, 1040, 818, 1011, 786, 1011, 704], [1052, 700, 1041, 714, 1041, 776, 1052, 790, 1094, 790, 1105, 776, 1105, 714, 1094, 700]],
  Ś: [[1154, 699, 1170, 672, 1272, 668, 1254, 704, 1238, 697, 1208, 699, 1270, 768, 1270, 794, 1246, 817, 1138, 817, 1162, 789, 1230, 789, 1170, 722, 1170, 699], [1204, 662, 1226, 636, 1246, 636, 1232, 662]],
  Ć: [[1298, 699, 1314, 672, 1400, 666, 1382, 702, 1366, 696, 1342, 700, 1330, 714, 1330, 768, 1344, 788, 1392, 788, 1366, 817, 1328, 817, 1300, 788, 1300, 714], [1334, 662, 1356, 636, 1376, 636, 1362, 662]],
};
/** The gap between WIER and NOŚĆ, where the dog sits. */
const GAP = 212;

/** @param {CanvasRenderingContext2D} g @param {number} cx centre @param {number} cy middle of the letters @param {number} w width */
export function lettering(g, cx, cy, w, { dog = true, tall = 1.2, ink = INK } = {}) {
  const close = dog ? 0 : GAP; // (without the dog the two halves meet)
  const k = w / (1335 - close);
  g.save();
  g.translate(cx, cy);
  g.scale(k, k * tall);
  g.translate(-(65 + (1335 - close) / 2), -752);
  g.fillStyle = ink;
  for (const [ch, shapes] of Object.entries(LETTERS)) {
    g.save();
    if ('NOŚĆ'.includes(ch)) g.translate(-close, 0);
    g.beginPath();
    for (const s of shapes) poly(g, s);
    g.fill('evenodd');
    g.restore();
  }
  g.restore();
  if (dog) dogHead(g, cx + (720 - 732.5) * k, cy + 14 * k, k * 1.08);
}

// (the left half; the right one is its mirror)
const DOG = {
  white: [
    [0, -84, -34, -92, -60, -84, -78, -62, -84, -30, -82, 4, -72, 22, -60, 34, -54, 60, -46, 84, -30, 100, 0, 104], // the skull and the muzzle
    [-52, -86, -66, -104, -84, -146, -100, -118, -108, -78, -104, -44, -88, -28, -84, -62, -70, -80], // the ear
    [-104, -30, -94, -20, -90, 14, -80, 34, -84, 44, -100, 18], // the jaw, beside the head
    [-80, 56, -68, 48, -62, 84, -48, 104, -54, 112, -72, 92],
  ],
  dark: [
    [-84, -122, -72, -98, -84, -74, -92, -56, -97, -80, -94, -104], // inside the ear
    [-74, -14, -50, -8, -20, 10, -16, 26, -40, 24, -62, 10], // the eye, under a heavy brow
    [-7, -40, -2, -40, -2, -6, -8, -14], // the frown
    [-46, 34, -30, 36, -26, 62, -36, 84, -48, 62], // the cheek beside the muzzle
    [0, 34, -18, 32, -26, 42, -18, 56, -4, 60, -4, 74, -26, 82, -22, 90, 0, 86], // the nose and the mouth
  ],
};
export function dogHead(g, cx, cy, k) {
  for (const side of [1, -1]) {
    g.save();
    g.translate(cx, cy);
    g.scale(k * side, k);
    for (const [fill, shapes] of [[INK, DOG.white], [DARK, DOG.dark]]) {
      g.fillStyle = fill;
      g.beginPath();
      for (const s of shapes) poly(g, s);
      g.fill();
    }
    g.restore();
  }
}

/** The tone-on-tone weave: long slanted lines, arms with feet and two short strokes in every gap. */
export function weave(g, w, h, k = 0.27) {
  g.save();
  g.scale(k, k);
  g.fillStyle = '#2B2A35';
  g.beginPath();
  for (let row = -2; row * 208 < h / k + 420; row++) {
    const shift = ((row * 180) % 540) - 540;
    for (let x = shift; x < w / k + 540; x += 540) {
      const y = row * 208;
      const at = (...p) => poly(g, p.map((v, i) => v + (i % 2 ? y : x)));
      at(-18, 4, 18, 4, -162, 420, -198, 420);
      at(-8, -14, -76, -128, -92, -154, -128, -166, -84, -180, -52, -146, 12, -34);
      at(8, 34, 76, 148, 92, 176, 128, 184, 84, 200, 52, 166, -12, 54);
      at(152, -190, 190, -190, 118, -30, 98, -38, 66, -20, 92, -58);
      at(236, -182, 262, -150, 238, -134, 176, -8, 138, -8);
    }
  }
  g.fill();
  g.restore();
}

/** The three stripes of the club, from (x0,y0) to (x1,y1), each t wide, laid below / beside one another. */
export function stripes(g, x0, y0, x1, y1, t) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  g.save();
  g.translate(x0, y0);
  g.rotate(Math.atan2(y1 - y0, x1 - x0));
  TRICOLOUR.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(0, i * t, len, t + 0.5);
  });
  g.restore();
}

/** The maker's mark, lifted off the print of the red kit (white on red). */
export function makersMark(g, img, x, y, w) {
  const [sx, sy, sw, sh] = [116, 106, 84, 46].map((v) => (v * img.width) / 512);
  const cv = document.createElement('canvas');
  cv.width = Math.round(sw);
  cv.height = Math.round(sh);
  const c = cv.getContext('2d');
  c.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  const d = c.getImageData(0, 0, cv.width, cv.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const a = Math.max(0, Math.min(1, (d.data[i + 1] - 40) / 190)); // (green: nothing in the red, full in the white)
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 245;
    d.data[i + 3] = a * 255;
  }
  c.putImageData(d, 0, 0);
  g.drawImage(cv, x, y, w, (w * sh) / sw);
}

// ---- the T-shirt "Wierność Pies" -----------------------------------------------------------------
// Half a dog's head with cracked paint and a red eye; it ends at x = 323 with a straight cut. y: 37 - 845.
const HALF = {
  white: [
    [128, 148, 165, 134, 215, 125, 290, 126, 323, 134, 323, 594, 296, 592, 270, 606, 256, 640, 262, 664, 280, 674, 323, 676, 323, 744, 296, 752, 264, 785, 242, 765, 234, 728,
      240, 690, 216, 672, 236, 664, 228, 646, 202, 652, 202, 626, 218, 614, 196, 598, 168, 592, 152, 556, 118, 552, 122, 484, 160, 500, 232, 488, 246, 498, 252, 516, 264, 512,
      268, 478, 258, 458, 215, 440, 176, 430, 124, 418, 112, 392, 118, 345, 108, 368, 88, 362, 76, 300, 72, 250, 78, 205, 96, 215, 112, 180], // the skull and the muzzle
    [100, 64, 72, 112, 46, 160, 44, 220, 66, 300, 72, 260, 62, 200, 70, 150, 90, 112], [117, 37, 104, 58, 104, 120, 110, 170, 100, 205, 132, 152, 122, 110], // the ear
    [214, 676, 232, 694, 234, 722, 222, 702], [304, 640, 323, 636, 323, 662, 292, 660],
    [50, 342, 60, 352, 60, 390, 70, 410, 62, 494, 50, 492, 54, 430, 48, 380], [92, 546, 104, 552, 134, 590, 144, 616, 168, 636, 162, 666, 136, 654, 132, 628, 104, 604, 100, 574],
    [130, 736, 150, 730, 164, 745, 166, 780, 186, 815, 212, 845, 196, 843, 170, 815, 156, 785, 152, 752],
  ],
  dark: [[292, 358, 310, 366, 318, 400, 296, 408, 288, 384], [270, 428, 296, 428, 306, 446, 300, 474, 288, 478, 284, 454]], // the frown
  red: [[145, 432, 176, 437, 214, 452, 242, 464, 204, 477, 168, 469, 152, 452]],
  cracks: [
    [158, 136, 190, 180, 240, 225, 262, 170, 290, 126], [240, 225, 250, 320, 215, 375, 190, 385, 150, 350, 116, 344], [215, 375, 250, 392, 290, 362], [250, 320, 288, 292, 323, 270],
    [72, 250, 130, 236, 190, 180], [262, 170, 323, 196], [190, 385, 172, 430], [122, 520, 176, 536, 232, 490], [176, 536, 200, 600], [232, 540, 276, 520, 323, 530], [250, 700, 300, 690, 323, 706],
  ],
};
/** @param {number} cut where the straight edge stands @param {number} side 1: the half left of it, -1: its mirror @param {number} h height */
function halfDog(g, cut, y, h, side, cracked) {
  const k = h / 808;
  g.save();
  g.translate(cut, y);
  g.scale(k * 1.08 * side, k);
  g.translate(-323, -37);
  for (const [fill, shapes] of [[INK, HALF.white], ['#0E0F12', HALF.dark], ['#E0142C', HALF.red]]) {
    g.fillStyle = fill;
    g.beginPath();
    for (const s of shapes) poly(g, s);
    g.fill();
  }
  if (cracked) {
    g.strokeStyle = '#15171C';
    g.lineWidth = 4;
    g.lineJoin = 'bevel';
    g.beginPath();
    for (const c of HALF.cracks) for (let i = 0; i < c.length; i += 2) g[i ? 'lineTo' : 'moveTo'](c[i], c[i + 1]);
    g.stroke();
  }
  g.restore();
}
/** The whole head, small on the chest. */
export function dogBadge(g, cx, y, h) {
  halfDog(g, cx + 0.4, y, h, 1, false);
  halfDog(g, cx - 0.4, y, h, -1, false);
}
/** The back: half the head, the word down its cut edge and, with a number, the number beside it. */
export function dogBack(g, w, y, h, number = null) {
  const dog = h * 0.375;
  const word = h * 0.2;
  const gap = h * 0.035;
  const x = number ? 46 : (w - dog - gap - word) / 2;
  halfDog(g, x + dog, y, h, 1, true);
  g.save();
  g.translate(x + dog + gap + word * 0.46, y + h / 2);
  g.rotate(Math.PI / 2);
  lettering(g, 0, 0, h, { dog: false, tall: 1.32 });
  g.restore();
  const left = x + dog + gap + word;
  number?.((left + w - 34) / 2 + 6, y + h / 2, w - left - 54);
}
/** Two rows of red stitches round the neck. */
export function stitches(g, w, dip) {
  g.save();
  g.strokeStyle = '#C4162C';
  g.lineWidth = 3;
  g.setLineDash([9, 5]);
  for (const d of [0, 10]) {
    g.beginPath();
    g.moveTo(w / 2 - 96 - d, 0);
    g.quadraticCurveTo(w / 2, (dip + d) * 2, w / 2 + 96 + d, 0);
    g.stroke();
  }
  g.restore();
}
