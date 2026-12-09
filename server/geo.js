// Offline IP geolocation for the public status page (aggregate counters such as "Kraków: 12").
// Purely local: the address is looked up in server/geo/geo-db.bin.gz and never leaves the server.
// The table comes from DB-IP "IP to City Lite" (CC BY 4.0, attribution: "IP Geolocation by DB-IP"),
// built by scripts/build-geo.mjs (the file format is documented there).
//
//   lookupGeo(ip) -> { cc: 'PL', region: 'małopolskie', city: 'Kraków', lat, lon }  (Poland)
//                  | { cc: 'DE' }                                                   (other countries)
//                  | null                                     (unknown, private, loopback, invalid)
//   geoSource()   -> { name: 'DB-IP', month: 'YYYY-MM' } | null
//
// The table is loaded lazily and synchronously on the first call. If the file is missing or broken,
// every lookup returns null and nothing throws.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DB_FILE = fileURLToPath(new URL('./geo/geo-db.bin.gz', import.meta.url));
const MAGIC = 'HWGGEO1\n';

let db; // undefined = not loaded yet, null = unavailable

function load() {
  try {
    const buf = zlib.gunzipSync(fs.readFileSync(DB_FILE));
    if (buf.toString('latin1', 0, 8) !== MAGIC) throw new Error('bad magic');
    const hlen = buf.readUInt32LE(8);
    const h = JSON.parse(buf.toString('utf8', 12, 12 + hlen));
    let p = 12 + hlen;
    const C = h.countries.length;
    if (!(h.n4 > 0) || !(h.n6 > 0) || C + h.cities.length + 1 > 0xffff) throw new Error('bad header');

    // IPv4 starts: varint deltas -> Uint32Array
    const s4 = new Uint32Array(h.n4);
    let acc = 0;
    for (let i = 0; i < h.n4; i++) {
      let v = 0, mul = 1, b;
      do { b = buf[p++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
      acc += v;
      s4[i] = acc;
    }
    const v4 = readPlanes(buf, p, h.n4); p += 2 * h.n4;

    // IPv6 starts: varint deltas (up to 128 bits) -> 4 big-endian u32 words per entry
    const s6 = new Uint32Array(h.n6 * 4);
    const w = [0, 0, 0, 0]; // running value, w[0] = most significant
    const d = [0, 0, 0, 0];
    for (let i = 0; i < h.n6; i++) {
      d[0] = d[1] = d[2] = d[3] = 0;
      let shift = 0, b;
      do {
        b = buf[p++];
        const chunk = b & 0x7f;
        const wi = 3 - (shift >>> 5), off = shift & 31;
        if (wi >= 0) {
          d[wi] = (d[wi] | (chunk << off)) >>> 0;
          if (off > 25 && wi > 0) d[wi - 1] = (d[wi - 1] | (chunk >>> (32 - off))) >>> 0;
        }
        shift += 7;
      } while (b & 0x80);
      let carry = 0;
      for (let k = 3; k >= 0; k--) {
        const s = w[k] + d[k] + carry;
        w[k] = s >>> 0;
        carry = s > 0xffffffff ? 1 : 0;
      }
      s6.set(w, i * 4);
    }
    const v6 = readPlanes(buf, p, h.n6); p += 2 * h.n6;
    if (p !== buf.length) throw new Error('trailing data');

    // Prebuilt (frozen) answers; lookupGeo hands out shallow copies.
    const answers = [null];
    for (const cc of h.countries) answers.push({ cc });
    for (const [city, ri, lat, lon] of h.cities) {
      answers.push({ cc: 'PL', region: h.regions[ri] ?? null, city: city || null, lat, lon });
    }
    db = { s4, v4, s6, v6, answers, month: h.month, source: h.source || 'DB-IP' };
  } catch {
    db = null;
  }
}

function readPlanes(buf, p, n) {
  const out = new Uint16Array(n);
  for (let i = 0; i < n; i++) out[i] = buf[p + i] | (buf[p + n + i] << 8);
  return out;
}

// ---- address parsing ----------------------------------------------------------------------------------
function parseV4(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return -1;
  let v = 0;
  for (let i = 1; i <= 4; i++) {
    const o = +m[i];
    if (o > 255) return -1;
    v = v * 256 + o;
  }
  return v;
}

/** IPv6 text -> 8 x 16-bit groups, or null. Accepts an embedded IPv4 tail (::ffff:1.2.3.4). */
function parseV6(s) {
  let tail4 = null;
  const lastColon = s.lastIndexOf(':');
  if (s.indexOf('.', lastColon) > 0) {
    tail4 = parseV4(s.slice(lastColon + 1));
    if (tail4 < 0) return null;
    s = s.slice(0, lastColon + 1) + '0:0';
  }
  const dc = s.indexOf('::');
  if (dc !== s.lastIndexOf('::')) return null;
  const part = (x) => (x ? x.split(':') : []);
  const head = dc >= 0 ? part(s.slice(0, dc)) : part(s);
  const tail = dc >= 0 ? part(s.slice(dc + 2)) : [];
  const missing = 8 - head.length - tail.length;
  if (dc >= 0 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array(dc >= 0 ? missing : 0).fill('0'), ...tail];
  const g = new Array(8);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(all[i])) return null;
    g[i] = parseInt(all[i], 16);
  }
  if (tail4 !== null) { g[6] = Math.floor(tail4 / 65536); g[7] = tail4 % 65536; }
  return g;
}

function privateV4(v) {
  const a = Math.floor(v / 16777216), b = Math.floor(v / 65536) % 256;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b < 128) // CGNAT
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b < 32)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && Math.floor(v / 256) % 256 === 0)
    || (a === 198 && (b === 18 || b === 19));
}

// ---- lookups --------------------------------------------------------------------------------------------
function find4(v) {
  const s = db.s4;
  let lo = 0, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (s[mid] <= v) lo = mid; else hi = mid - 1;
  }
  return db.v4[lo];
}

function find6(w) {
  const s = db.s6;
  const le = (i) => { // start[i] <= w ?
    const o = i * 4;
    for (let k = 0; k < 4; k++) if (s[o + k] !== w[k]) return s[o + k] < w[k];
    return true;
  };
  let lo = 0, hi = db.v6.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (le(mid)) lo = mid; else hi = mid - 1;
  }
  return db.v6[lo];
}

function answer(val) {
  const a = db.answers[val];
  return a ? { ...a } : null;
}

/** Location of an IP address (string), or null. Never throws. */
export function lookupGeo(ip) {
  try {
    if (db === undefined) load();
    if (!db || typeof ip !== 'string') return null;
    let s = ip.trim();
    if (s.startsWith('[')) s = s.slice(1, s.indexOf(']') > 0 ? s.indexOf(']') : undefined);
    const pct = s.indexOf('%');
    if (pct >= 0) s = s.slice(0, pct); // fe80::1%eth0
    if (!s || s.length > 64) return null;
    if (!s.includes(':')) {
      const v = parseV4(s);
      return v < 0 || privateV4(v) ? null : answer(find4(v));
    }
    const g = parseV6(s);
    if (!g) return null;
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible-looking addresses -> IPv4 table
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && (g[5] === 0xffff || g[5] === 0)) {
      if (g[5] === 0 && g[6] === 0) return null; // ::, ::1
      const v = g[6] * 65536 + g[7];
      return privateV4(v) ? null : answer(find4(v));
    }
    if (g[0] === 0x64 && g[1] === 0xff9b && !g[2] && !g[3] && !g[4] && !g[5]) { // NAT64 64:ff9b::a.b.c.d
      const v = g[6] * 65536 + g[7];
      return privateV4(v) ? null : answer(find4(v));
    }
    if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00) return null; // ULA, link-local, multicast
    if (g[0] === 0x2001 && g[1] === 0x0db8) return null; // documentation
    const w = [((g[0] << 16) | g[1]) >>> 0, ((g[2] << 16) | g[3]) >>> 0, ((g[4] << 16) | g[5]) >>> 0, ((g[6] << 16) | g[7]) >>> 0];
    return answer(find6(w));
  } catch {
    return null;
  }
}

/** Data source for the attribution line ("IP Geolocation by DB-IP (YYYY-MM)"), or null if unavailable. */
export function geoSource() {
  try {
    if (db === undefined) load();
    return db ? { name: db.source, month: db.month } : null;
  } catch {
    return null;
  }
}
