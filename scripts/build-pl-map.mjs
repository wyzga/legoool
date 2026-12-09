// Builds public/status-pl-map.json from Natural Earth 10m admin-1 (public domain).
//   node scripts/build-pl-map.mjs <ne_10m_admin_1_states_provinces.geojson> <out.json> [tolerance]
import fs from 'node:fs';
const [, , src, out, tolArg] = process.argv;
const TOL = +(tolArg || 0.6); // Douglas-Peucker tolerance in viewBox units
const g = JSON.parse(fs.readFileSync(src, 'utf8'));
const feats = g.features.filter((f) => f.properties.iso_a2 === 'PL');
if (feats.length !== 16) throw new Error('expected 16 voivodeships, got ' + feats.length);
const NAMES = ['dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie', 'małopolskie', 'mazowieckie', 'opolskie',
  'podkarpackie', 'podlaskie', 'pomorskie', 'śląskie', 'świętokrzyskie', 'warmińsko-mazurskie', 'wielkopolskie', 'zachodniopomorskie'];
const regions = feats.map((f) => {
  const name = f.properties.name_pl.replace(/^województwo\s+/, '').trim();
  if (!NAMES.includes(name)) throw new Error('unknown ' + name);
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return { name, rings: polys.flat() };
});
// projection
let minLon = 99, maxLon = -99, minLat = 99, maxLat = -99;
for (const r of regions) for (const ring of r.rings) for (const [lon, lat] of ring) {
  minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon); minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
}
const W0 = 600, PAD = 8, COS = Math.cos(52 * Math.PI / 180);
const ky = +((W0 - 2 * PAD) / ((maxLon - minLon) * COS)).toFixed(3);
const kx = +(ky * COS).toFixed(3);
const lon0 = +(minLon - PAD / kx).toFixed(4);
const lat0 = +(maxLat + PAD / ky).toFixed(4);
const W = Math.ceil((maxLon - lon0) * kx + PAD);
const H = Math.ceil((lat0 - minLat) * ky + PAD);
const proj = ([lon, lat]) => [(lon - lon0) * kx, (lat0 - lat) * ky];

// shared-arc simplification: vertices where the set of owning regions changes are fixed,
// the runs between them are simplified once and reused by both neighbours.
const owners = new Map();
regions.forEach((r, i) => { for (const ring of r.rings) for (const p of ring) { const k = p.join(','); if (!owners.has(k)) owners.set(k, new Set()); owners.get(k).add(i); } });
const ownKey = (p) => [...owners.get(p.join(','))].sort().join('/');
function dp(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const arcCache = new Map();
function simplifyRun(run) { // run: lon/lat points, both ends fixed
  const k1 = run[0].join(','), k2 = run[run.length - 1].join(',');
  const fwd = k1 < k2 || (k1 === k2 && run.length > 2 && run[1].join(',') < run[run.length - 2].join(','));
  const canon = fwd ? run : [...run].reverse();
  const key = canon.map((p) => p.join(',')).join(';');
  let res = arcCache.get(key);
  if (!res) { res = dp(canon.map(proj), TOL); arcCache.set(key, res); }
  return fwd ? res : [...res].reverse();
}
const r1 = (v) => Math.round(v * 10) / 10;
const fmt = (v) => { const s = String(r1(v)); return s.replace(/^(-?)0\./, '$1.'); };
const paths = {}, labels = {};
let nPts = 0;
for (const r of regions) {
  let d = '';
  let A = 0, cx = 0, cy = 0;
  for (const ring0 of r.rings) {
    const ring = ring0.slice(0, -1); // drop closing duplicate
    const n = ring.length;
    const fixed = ring.map((p, i) => { const o = owners.get(p.join(',')); return o.size >= 3 || ownKey(p) !== ownKey(ring[(i + n - 1) % n]) || ownKey(p) !== ownKey(ring[(i + 1) % n]); });
    let start = fixed.indexOf(true);
    if (start < 0) { start = 0; fixed[0] = true; let far = 0, fd = -1; ring.forEach((p, i) => { const dd = (p[0] - ring[0][0]) ** 2 + (p[1] - ring[0][1]) ** 2; if (dd > fd) { fd = dd; far = i; } }); fixed[far] = true; }
    const pts = [];
    let run = [ring[start]];
    for (let j = 1; j <= n; j++) {
      const i = (start + j) % n;
      run.push(ring[i]);
      if (fixed[i]) { const s = simplifyRun(run); pts.push(...s.slice(0, -1)); run = [ring[i]]; }
    }
    // round, drop consecutive duplicates
    const rp = [];
    for (const [x, y] of pts) { const q = [r1(x), r1(y)]; const l = rp[rp.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) rp.push(q); }
    if (rp.length < 3) continue;
    nPts += rp.length;
    d += `M${fmt(rp[0][0])} ${fmt(rp[0][1])}`;
    let px = rp[0][0], py = rp[0][1], seg = 'l';
    for (let i = 1; i < rp.length; i++) {
      const dx = r1(rp[i][0] - px), dy = r1(rp[i][1] - py);
      const sx = fmt(dx), sy = fmt(dy);
      d += (i === 1 ? 'l' : (sx[0] === '-' ? '' : ' ')) + sx + (sy[0] === '-' ? '' : ' ') + sy;
      px = rp[i][0]; py = rp[i][1];
    }
    d += 'z';
    // area-weighted centroid (largest contribution wins for multi-ring)
    for (let i = 0; i < rp.length; i++) { const [x0, y0] = rp[i], [x1, y1] = rp[(i + 1) % rp.length]; const c = x0 * y1 - x1 * y0; A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  }
  paths[r.name] = d;
  labels[r.name] = [r1(cx / (3 * A)), r1(cy / (3 * A))];
}
const sorted = (o) => Object.fromEntries(NAMES.map((n) => [n, o[n]]));
const json = {
  source: 'Natural Earth 1:10m admin-1 states/provinces (public domain), Poland, simplified',
  viewBox: `0 0 ${W} ${H}`,
  width: W,
  height: H,
  projection: {
    type: 'equirectangular, x scaled by cos(52°)',
    lon0, lat0, kx, ky,
    formula: 'x = (lon - lon0) * kx; y = (lat0 - lat) * ky   (viewBox units; kx = ky * cos(52°))',
  },
  regions: sorted(paths),
  labels: sorted(labels),
};
const txt = JSON.stringify(json, null, 1).replace(/\[\n\s+([\d.-]+),\n\s+([\d.-]+)\n\s+\]/g, '[$1, $2]');
fs.writeFileSync(out, txt + '\n');
console.log(`tol ${TOL}: ${nPts} points, ${Buffer.byteLength(txt)} bytes, viewBox ${json.viewBox}, shared vertices ${[...owners.values()].filter((s) => s.size > 1).length}`);
