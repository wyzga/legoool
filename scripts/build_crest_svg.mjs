// Clean vector redraw of the club crest (public/assets/brand/wisla-crest.svg, 1200x1706 frame): outline geometry
// measured from the earlier traced asset, lettering converted to outlines (Signika Bold, SIL OFL 1.1).
// Usage: FONTTOOL=<dir with `npm i opentype.js@1.3.4 @fontsource/signika@5`> node scripts/build_crest_svg.mjs public/assets/brand/wisla-crest.svg
import fs from 'node:fs';
const OUT = process.argv[2] || 'public/assets/brand/wisla-crest.svg';
const CX = 600;
const r1 = (n) => Math.round(n * 10) / 10;
const pt = (p) => `${r1(p[0])} ${r1(p[1])}`;
const mir = (p) => [2 * CX - p[0], p[1]];

/** Least-squares cubic through samples with fixed end points (chord-length parameters). */
function fitCubic(P) {
  const P0 = P[0];
  const P3 = P[P.length - 1];
  const d = [0];
  for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const t = d.map((v) => v / d[d.length - 1]);
  let a11 = 0, a12 = 0, a22 = 0;
  const bx = [0, 0], by = [0, 0];
  for (let i = 0; i < P.length; i++) {
    const u = t[i], m = 1 - u;
    const B0 = m * m * m, B1 = 3 * u * m * m, B2 = 3 * u * u * m, B3 = u * u * u;
    a11 += B1 * B1; a12 += B1 * B2; a22 += B2 * B2;
    const rx = P[i][0] - B0 * P0[0] - B3 * P3[0];
    const ry = P[i][1] - B0 * P0[1] - B3 * P3[1];
    bx[0] += B1 * rx; bx[1] += B2 * rx; by[0] += B1 * ry; by[1] += B2 * ry;
  }
  const det = a11 * a22 - a12 * a12;
  const sol = (b) => [(b[0] * a22 - b[1] * a12) / det, (a11 * b[1] - a12 * b[0]) / det];
  const [x1, x2] = sol(bx);
  const [y1, y2] = sol(by);
  return [P0, [x1, y1], [x2, y2], P3];
}

// ---- measured outline (outer edge of the gold rim), left half, top centre -> bottom point
const TOP_C = [600, 298];
const topEdge = fitCubic([[600, 298], [560, 315], [520, 331], [480, 342], [420, 351], [360, 352], [300, 347], [250, 341], [204, 334]]);
const CORNER_T = [204, 334];
const CORNER_M = [85, 540];
const waist = fitCubic([[85, 540], [104, 560], [121, 580], [135, 600], [147, 620], [158, 640], [167, 660], [174, 680], [181, 700], [185, 720], [189, 740], [191, 760], [193, 790], [192, 810], [190, 830], [186, 850], [182, 870], [176, 890], [170, 910], [162, 930], [152, 950], [141, 970], [128, 990], [112, 1010], [94, 1030], [76, 1050], [68, 1062]]);
const bottom = fitCubic([[68, 1062], [77, 1080], [85, 1100], [94, 1120], [103, 1140], [114, 1160], [124, 1180], [136, 1200], [149, 1220], [163, 1240], [177, 1260], [193, 1280], [210, 1300], [228, 1320], [248, 1340], [270, 1360], [293, 1380], [318, 1400], [345, 1420], [377, 1440], [412, 1460], [453, 1480], [500, 1500], [544, 1520], [578, 1540], [600, 1556]]);

// Whole side as one smooth Catmull-Rom spline through the measured edge (rounded shoulders like the original)
const SIDE = [[204, 334], [192, 355], [180, 376], [167, 398], [155, 419], [142, 440], [130, 461], [117, 482], [105, 503], [94, 522], [86, 537], [96, 552], [110, 568], [124, 584], [138, 604], [149, 624], [159, 644], [167, 664], [174, 684], [180, 704], [185, 724], [189, 744], [191, 764], [193, 790], [192, 814], [189, 838], [184, 862], [178, 886], [170, 910], [160, 934], [148, 958], [133, 982], [116, 1006], [98, 1028], [80, 1047], [70, 1062], [76, 1078], [85, 1100], [94, 1120], [103, 1140], [114, 1160], [124, 1180], [136, 1200], [149, 1220], [163, 1240], [177, 1260], [193, 1280], [210, 1300], [228, 1320], [248, 1340], [270, 1360], [293, 1380], [318, 1400], [345, 1420], [377, 1440], [412, 1460], [453, 1480], [500, 1500], [544, 1520], [578, 1540], [600, 1556]];
function catmull(P, tension = 0.5) {
  const segs = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const k = tension / 3;
    segs.push([p1, [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k], [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k], p2]);
  }
  return segs;
}
function shieldPath() {
  const side = catmull(SIDE, 1);
  let d = `M${pt(TOP_C)} C${pt(topEdge[1])} ${pt(topEdge[2])} ${pt(topEdge[3])}`;
  for (const s of side) d += ` C${pt(s[1])} ${pt(s[2])} ${pt(s[3])}`;
  for (let i = side.length - 1; i >= 0; i--) {
    const s = side[i];
    d += ` C${pt(mir(s[2]))} ${pt(mir(s[1]))} ${pt(mir(s[0]))}`;
  }
  d += ` C${pt(mir(topEdge[2]))} ${pt(mir(topEdge[1]))} ${pt(TOP_C)}`;
  return d + ' Z';
}

// Crown band (centre line), measured
const bandL = fitCubic([[600, 212], [580, 222], [552, 238], [513, 258], [470, 276], [440, 284], [400, 288], [350, 290], [300, 289], [256, 287]]);
const band = `M${pt(bandL[3])} C${pt(bandL[2])} ${pt(bandL[1])} ${pt(bandL[0])} C${pt(mir(bandL[1]))} ${pt(mir(bandL[2]))} ${pt(mir(bandL[3]))}`;

// Side sweeps (centre line), measured
const sweep = fitCubic([[14, 1094], [21, 1120], [29, 1140], [39, 1160], [48, 1180], [59, 1200], [70, 1220], [82, 1240], [95, 1260], [109, 1280], [124, 1300], [140, 1320], [156, 1340], [175, 1360], [194, 1380], [215, 1400], [238, 1420], [261, 1440], [287, 1460], [316, 1480], [348, 1500], [384, 1520], [424, 1540], [446, 1556]]);
const sweepD = (s) => `M${pt(s[0])} C${pt(s[1])} ${pt(s[2])} ${pt(s[3])}`;

function star(cx, cy, r, ri) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? ri : r;
    const a = ((-90 + i * 36) * Math.PI) / 180;
    d += `${i ? 'L' : 'M'}${r1(cx + rr * Math.cos(a))} ${r1(cy + rr * Math.sin(a))} `;
  }
  return d + 'Z';
}


// ---- Type as outlines (renders the same everywhere, also inside <img>): Signika Bold (SIL OFL 1.1)
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
// FONTTOOL: a folder with `npm i opentype.js@1.3.4 @fontsource/signika@5` (defaults to ./fonttool/ next to this script)
const FT = (process.env.FONTTOOL || fileURLToPath(new URL('./fonttool/', import.meta.url))).replace(/[\\/]?$/, '/');
const opentype = require(FT + 'node_modules/opentype.js');
const ld = (f) => { const b = fs.readFileSync(FT + 'node_modules/@fontsource/signika/files/' + f); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const FONTS = [ld('signika-latin-700-normal.woff'), ld('signika-latin-ext-700-normal.woff')];
const fontFor = (ch) => FONTS.find((f) => f.charToGlyphIndex(ch) > 0) || FONTS[0];
function glyphD(ch, size, tf) {
  const f = fontFor(ch);
  const p = f.getPath(ch, 0, 0, size);
  let d = '';
  for (const c of p.commands) {
    if (c.type === 'Z') { d += 'Z'; continue; }
    const P = (x, y) => { const q = tf(x, y); return r1(q[0]) + ' ' + r1(q[1]); };
    if (c.type === 'M' || c.type === 'L') d += c.type + P(c.x, c.y);
    else if (c.type === 'Q') d += 'Q' + P(c.x1, c.y1) + ' ' + P(c.x, c.y);
    else if (c.type === 'C') d += 'C' + P(c.x1, c.y1) + ' ' + P(c.x2, c.y2) + ' ' + P(c.x, c.y);
  }
  return d;
}
const adv = (ch, size) => { const f = fontFor(ch); return f.charToGlyph(ch).advanceWidth * size / f.unitsPerEm; };
/** Straight line of type centred on cx, baseline y, total width forced to width (extra letter spacing). */
function lineText(str, cx, y, size, width) {
  const chars = [...str];
  const nat = chars.reduce((a, c) => a + adv(c, size), 0);
  const sp = chars.length > 1 ? Math.max(size * 0.03, (width - nat) / (chars.length - 1)) : 0; // never tighter than the font
  let x = cx - (nat + sp * (chars.length - 1)) / 2;
  let d = '';
  for (const c of chars) { const x0 = x; d += glyphD(c, size, (gx, gy) => [x0 + gx, y + gy]); x += adv(c, size) + sp; }
  return d;
}
/** Type along a quadratic arc (p0, p1, p2): glyphs centred on the arc's midpoint, upright to the tangent. */
function arcText(str, p0, p1, p2, size, width) {
  const N = 400; const pts = []; let L = 0; const acc = [0];
  for (let i = 0; i <= N; i++) { const t = i / N, m = 1 - t; pts.push([m * m * p0[0] + 2 * m * t * p1[0] + t * t * p2[0], m * m * p0[1] + 2 * m * t * p1[1] + t * t * p2[1]]); if (i) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(L); } }
  const at = (s) => { let i = acc.findIndex((v) => v >= s); if (i < 1) i = 1; const k = (s - acc[i - 1]) / (acc[i] - acc[i - 1] || 1); const a = pts[i - 1], b = pts[i]; return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
  const chars = [...str];
  const nat = chars.reduce((a, c) => a + adv(c, size), 0);
  const sp = (width - nat) / (chars.length - 1);
  let s0 = L / 2 - width / 2;
  let d = '';
  for (const c of chars) {
    const w = adv(c, size);
    const q = at(s0 + w / 2);
    const ca = Math.cos(q.ang), sa = Math.sin(q.ang);
    d += glyphD(c, size, (gx, gy) => { const x = gx - w / 2; return [q.x + x * ca - gy * sa, q.y + x * sa + gy * ca]; });
    s0 += w + sp;
  }
  return d;
}

const GOLD = '#D7B061';
const shield = shieldPath();

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<!-- TS Wisła crest: vector redraw (symmetric outline measured from the original, geometric stars, lettering as outlines: Signika Bold, SIL OFL 1.1) -->
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1706" viewBox="0 0 1200 1706">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="#EDCF86"/>
      <stop offset="0.5" stop-color="${GOLD}"/>
      <stop offset="1" stop-color="#C39A4B"/>
    </linearGradient>
    <radialGradient id="r" cx="0.4" cy="0.28" r="0.9">
      <stop offset="0" stop-color="#D81A38"/>
      <stop offset="0.65" stop-color="#C8102E"/>
      <stop offset="1" stop-color="#B10C28"/>
    </radialGradient>
    <clipPath id="shield"><path d="${shield}"/></clipPath>
  </defs>
  <!-- top star -->
  <path class="cr-topstar" d="${star(600, 96, 80, 33)}" fill="url(#g)"/>
  <!-- crown band -->
  <path class="cr-crown" d="${band}" fill="none" stroke="url(#g)" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- shield: red field, 28-unit gold rim inside the outline -->
  <path class="cr-field" d="${shield}" fill="url(#r)"/>
  <path d="${shield}" class="cr-rim" fill="none" stroke="url(#g)" stroke-width="56" stroke-linejoin="miter" stroke-miterlimit="8" clip-path="url(#shield)"/>
  <!-- TS WISŁA -->
  <path class="cr-name" d="${arcText('TS WISŁA', [216, 620], [600, 494], [984, 620], 176, 772)}" fill="url(#g)"/>
  <!-- the star -->
  <path class="cr-star" d="${star(600, 946, 300, 125)}" fill="#FFFFFF" stroke="url(#g)" stroke-width="24" stroke-linejoin="miter" stroke-miterlimit="12"/>
  <!-- • 1906 • -->
  <circle class="cr-year" cx="342" cy="1300" r="22" fill="url(#g)"/>
  <circle class="cr-year" cx="858" cy="1300" r="22" fill="url(#g)"/>
  <path class="cr-year" d="${lineText('1906', 600, 1372, 150, 318)}" fill="url(#g)"/>
  <!-- side sweeps -->
  <path class="cr-sweep" d="${sweepD(sweep)}" fill="none" stroke="url(#g)" stroke-width="27" stroke-linecap="round"/>
  <path class="cr-sweep" d="${sweepD(sweep.map(mir))}" fill="none" stroke="url(#g)" stroke-width="27" stroke-linecap="round"/>
  <!-- 120 -->
  <path class="cr-120" d="${lineText('120', 600, 1696, 150, 214)}" fill="url(#g)"/>
</svg>
`;
fs.writeFileSync(OUT, svg);
console.log('wrote', OUT, svg.length);
