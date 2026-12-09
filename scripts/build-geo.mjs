// Builds server/geo/geo-db.bin.gz — the offline IP -> location table used by server/geo.js
// (aggregate counters on the public status page; client IPs are never sent anywhere).
//
//   node scripts/build-geo.mjs            (downloads the newest DB-IP "IP to City Lite" CSV)
//   node scripts/build-geo.mjs 2026-11    (a specific release month)
//
// Source: DB-IP "IP to City Lite" (https://db-ip.com/db/download/ip-to-city-lite), CC BY 4.0 —
// the status page must show "IP Geolocation by DB-IP (YYYY-MM)". The CSV (~85 MB gz) is cached in a
// temp dir outside the repo (GEO_CACHE env var overrides it). No npm dependencies.
//
// Kept detail: Poland at city level (voivodeship + city + lat/lon), every other country as a country
// code only (adjacent ranges of the same country merged). IPv4 and IPv6.
//
// ---- File format (everything below is gzip-compressed as a whole) --------------------------------
//   0   8 bytes  magic "HWGGEO1\n"
//   8   u32 LE   H = length of the JSON header in bytes
//   12  H bytes  JSON header (UTF-8):
//                  { source: 'DB-IP', month: 'YYYY-MM', built: ISO date, licence,
//                    countries: ['AD', ...],            // value v in 1..C       -> countries[v-1]
//                    regions:   ['dolnośląskie', ...],  // the 16 voivodeships (index used by cities)
//                    cities:    [[name, regionIdx, lat, lon], ...],  // value v > C -> cities[v-C-1] (PL)
//                    n4, n6 }                           // number of IPv4 / IPv6 ranges
//                value 0 = unknown / reserved / private (lookup returns null)
//   then the IPv4 table:
//     n4 range starts, ascending, as LEB128 varint deltas from the previous start (first from 0)
//     n4 values as u16: first all low bytes, then all high bytes (byte planes compress better)
//   then the IPv6 table:
//     n6 range starts (128-bit), ascending, as LEB128 varint deltas (arbitrary length)
//     n6 values as u16 in two byte planes, as above
// Ranges are contiguous: range i covers [start[i], start[i+1]-1], the last one runs to the end of the
// address space. Gaps in the CSV get value 0. Adjacent ranges with the same value are merged.
// --------------------------------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'server', 'geo', 'geo-db.bin.gz');
const CACHE = process.env.GEO_CACHE
  || path.join(os.tmpdir(), 'hwg-geo');

// ---- download -------------------------------------------------------------------------------------
const monthStr = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
function candidateMonths() {
  if (process.argv[2]) return [process.argv[2]];
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return [monthStr(now), monthStr(prev)];
}

async function download() {
  fs.mkdirSync(CACHE, { recursive: true });
  for (const month of candidateMonths()) {
    const file = path.join(CACHE, `dbip-city-lite-${month}.csv.gz`);
    if (fs.existsSync(file) && fs.statSync(file).size > 10e6) {
      console.log(`using cached ${file}`);
      return { month, file };
    }
    const url = `https://download.db-ip.com/free/dbip-city-lite-${month}.csv.gz`;
    console.log(`downloading ${url} ...`);
    const res = await fetch(url);
    if (!res.ok) { console.log(`  ${res.status} ${res.statusText}`); continue; }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(file + '.part', buf);
    fs.renameSync(file + '.part', file);
    console.log(`  ${(buf.length / 1e6).toFixed(1)} MB -> ${file}`);
    return { month, file };
  }
  throw new Error('DB-IP download failed for ' + candidateMonths().join(', '));
}

// ---- parsing helpers ------------------------------------------------------------------------------
function parseCsvLine(l) {
  const o = [];
  let i = 0;
  while (i <= l.length) {
    if (l[i] === '"') {
      let s = '';
      let j = i + 1;
      for (;;) {
        const q = l.indexOf('"', j);
        if (q < 0) { s += l.slice(j); j = l.length; break; }
        if (l[q + 1] === '"') { s += l.slice(j, q + 1); j = q + 2; continue; }
        s += l.slice(j, q); j = q + 1; break;
      }
      o.push(s);
      i = j + 1;
    } else {
      let j = l.indexOf(',', i);
      if (j < 0) j = l.length;
      o.push(l.slice(i, j));
      i = j + 1;
    }
  }
  return o;
}

function v4num(s) {
  const p = s.split('.');
  return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3];
}

function v6big(s) {
  let head = s, tail = '';
  const dc = s.indexOf('::');
  if (dc >= 0) { head = s.slice(0, dc); tail = s.slice(dc + 2); }
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = dc >= 0 ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  if (groups.length !== 8) throw new Error('bad IPv6 ' + s);
  let v = 0n;
  for (const g of groups) v = (v << 16n) | BigInt(parseInt(g, 16));
  return v;
}

// ---- Polish names ---------------------------------------------------------------------------------
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, (c) => (c === 'ł' ? 'l' : 'L')).toLowerCase();
const isAscii = (s) => /^[\x00-\x7f]*$/.test(s);

const REGIONS = ['dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie', 'małopolskie',
  'mazowieckie', 'opolskie', 'podkarpackie', 'podlaskie', 'pomorskie', 'śląskie', 'świętokrzyskie',
  'warmińsko-mazurskie', 'wielkopolskie', 'zachodniopomorskie'];
// DB-IP stateprov (English) -> voivodeship; keys are fold()-ed with " voivodeship" stripped.
const REGION_ALIASES = {
  'lower silesia': 'dolnośląskie', 'lower silesian': 'dolnośląskie',
  'kuyavia-pomerania': 'kujawsko-pomorskie', 'kuyavian-pomeranian': 'kujawsko-pomorskie',
  'lublin': 'lubelskie', 'lubusz': 'lubuskie', 'lodz': 'łódzkie',
  'lesser poland': 'małopolskie', 'mazovia': 'mazowieckie', 'masovia': 'mazowieckie', 'masovian': 'mazowieckie',
  'opole': 'opolskie', 'subcarpathia': 'podkarpackie', 'subcarpathian': 'podkarpackie',
  'podlasie': 'podlaskie', 'podlachia': 'podlaskie', 'podlachian': 'podlaskie',
  'pomerania': 'pomorskie', 'pomeranian': 'pomorskie', 'silesia': 'śląskie', 'silesian': 'śląskie',
  'holy cross': 'świętokrzyskie', 'warmia-masuria': 'warmińsko-mazurskie', 'warmian-masurian': 'warmińsko-mazurskie',
  'greater poland': 'wielkopolskie', 'west pomerania': 'zachodniopomorskie', 'west pomeranian': 'zachodniopomorskie',
};
for (const r of REGIONS) REGION_ALIASES[fold(r)] = r;
function regionOf(stateprov) {
  const k = fold(stateprov).replace(/\s+voivodeship$/, '').replace(/^wojewodztwo\s+/, '').trim();
  return REGION_ALIASES[k] ?? null;
}

// English exonyms and common ASCII-only spellings DB-IP uses for the larger cities.
const CITY_FIX = {
  Warsaw: 'Warszawa', Krakow: 'Kraków', Cracow: 'Kraków', Lodz: 'Łódź', Wroclaw: 'Wrocław', Poznan: 'Poznań',
  Gdansk: 'Gdańsk', Bialystok: 'Białystok', Torun: 'Toruń', Elblag: 'Elbląg', Rzeszow: 'Rzeszów',
  Czestochowa: 'Częstochowa', 'Bielsko-Biala': 'Bielsko-Biała', 'Gorzow Wielkopolski': 'Gorzów Wielkopolski',
  'Zielona Gora': 'Zielona Góra', Wloclawek: 'Włocławek', Plock: 'Płock', Grudziadz: 'Grudziądz',
  Slupsk: 'Słupsk', 'Jastrzebie-Zdroj': 'Jastrzębie-Zdrój', 'Jastrzebie Zdroj': 'Jastrzębie-Zdrój',
  'Nowy Sacz': 'Nowy Sącz', 'Jelenia Gora': 'Jelenia Góra', Myslowice: 'Mysłowice', Pila: 'Piła',
  'Ostrow Wielkopolski': 'Ostrów Wielkopolski', Swinoujscie: 'Świnoujście', Lomza: 'Łomża',
  'Siemianowice Slaskie': 'Siemianowice Śląskie', 'Ruda Slaska': 'Ruda Śląska', Tarnow: 'Tarnów',
  Chorzow: 'Chorzów', 'Dabrowa Gornicza': 'Dąbrowa Górnicza', 'Piotrkow Trybunalski': 'Piotrków Trybunalski',
  Lowicz: 'Łowicz', Suwalki: 'Suwałki', Ostroleka: 'Ostrołęka', Przemysl: 'Przemyśl', Zamosc: 'Zamość',
  'Biala Podlaska': 'Biała Podlaska', Chelm: 'Chełm', Pruszkow: 'Pruszków', Zyrardow: 'Żyrardów',
  'Skarzysko-Kamienna': 'Skarżysko-Kamienna', 'Wodzislaw Slaski': 'Wodzisław Śląski', Zory: 'Żory',
  Raciborz: 'Racibórz', Debica: 'Dębica', Pulawy: 'Puławy', Swidnica: 'Świdnica', Walbrzych: 'Wałbrzych',
  Glogow: 'Głogów', Boleslawiec: 'Bolesławiec', Olesnica: 'Oleśnica', 'Kedzierzyn-Kozle': 'Kędzierzyn-Koźle',
  Inowroclaw: 'Inowrocław', Gizycko: 'Giżycko', Elk: 'Ełk', Ilawa: 'Iława', Ketrzyn: 'Kętrzyn',
  Kolobrzeg: 'Kołobrzeg', Swiebodzin: 'Świebodzin', Zary: 'Żary', Zagan: 'Żagań',
  'Starogard Gdanski': 'Starogard Gdański', Oswiecim: 'Oświęcim', Myslenice: 'Myślenice',
  Chrzanow: 'Chrzanów', 'Ostrowiec Swietokrzyski': 'Ostrowiec Świętokrzyski', Belchatow: 'Bełchatów',
  'Tomaszow Mazowiecki': 'Tomaszów Mazowiecki', 'Zdunska Wola': 'Zduńska Wola', Ciechanow: 'Ciechanów',
  'Minsk Mazowiecki': 'Mińsk Mazowiecki', Wolomin: 'Wołomin', Zabki: 'Ząbki', Lomianki: 'Łomianki',
  Jozefow: 'Józefów', Sulejowek: 'Sulejówek', 'Nowy Dwor Mazowiecki': 'Nowy Dwór Mazowiecki',
  'Ostrow Mazowiecka': 'Ostrów Mazowiecka', Wegrow: 'Węgrów', 'Sokolow Podlaski': 'Sokołów Podlaski',
  Lukow: 'Łuków', Swidnik: 'Świdnik', Krasnik: 'Kraśnik', Bilgoraj: 'Biłgoraj', Hrubieszow: 'Hrubieszów',
  'Tomaszow Lubelski': 'Tomaszów Lubelski', Augustow: 'Augustów', Hajnowka: 'Hajnówka', Zambrow: 'Zambrów',
  Wrzesnia: 'Września', 'Sroda Wielkopolska': 'Środa Wielkopolska', Swarzedz: 'Swarzędz', Lubon: 'Luboń',
  Koscian: 'Kościan', Kepno: 'Kępno', Ostrzeszow: 'Ostrzeszów', Kolo: 'Koło', Slupca: 'Słupca',
  Wagrowiec: 'Wągrowiec', Chodziez: 'Chodzież', Czarnkow: 'Czarnków', Zlotow: 'Złotów', Leczna: 'Łęczna',
  Swiecie: 'Świecie', Chelmno: 'Chełmno', Koscierzyna: 'Kościerzyna', Leba: 'Łeba', Lebork: 'Lębork',
  Swiebodzice: 'Świebodzice', Klodzko: 'Kłodzko', Olawa: 'Oława', Wolow: 'Wołów', Mikolow: 'Mikołów',
  Knurow: 'Knurów', Czeladz: 'Czeladź', Bedzin: 'Będzin', Zywiec: 'Żywiec', Laziska: 'Łaziska',
  'Tarnowskie Gory': 'Tarnowskie Góry', Myszkow: 'Myszków', Klobuck: 'Kłobuck', Glubczyce: 'Głubczyce',
  Lancut: 'Łańcut', Jaroslaw: 'Jarosław', Lezajsk: 'Leżajsk', Jaslo: 'Jasło', Konskie: 'Końskie',
  Jedrzejow: 'Jędrzejów', 'Busko-Zdroj': 'Busko-Zdrój', Wloszczowa: 'Włoszczowa', Staszow: 'Staszów',
  Pinczow: 'Pińczów', Opatow: 'Opatów', Grojec: 'Grójec', Plonsk: 'Płońsk', Mlawa: 'Mława', Makow: 'Maków',
  Pultusk: 'Pułtusk', Wyszkow: 'Wyszków', Mragowo: 'Mrągowo', Dzialdowo: 'Działdowo', Ostroda: 'Ostróda',
  Goldap: 'Gołdap', Goleniow: 'Goleniów', Swidwin: 'Świdwin', Walcz: 'Wałcz', Bialogard: 'Białogard',
  Mysliborz: 'Myślibórz', Szamotuly: 'Szamotuły', Gostyn: 'Gostyń', Miedzyrzecz: 'Międzyrzecz',
  Sulecin: 'Sulęcin', Slubice: 'Słubice', 'Krosno Odrzanskie': 'Krosno Odrzańskie', 'Nowa Sol': 'Nowa Sól',
  Leczyca: 'Łęczyca', Wielun: 'Wieluń', Lask: 'Łask', Ozorkow: 'Ozorków', Glowno: 'Głowno',
};

// ---- main -----------------------------------------------------------------------------------------
const { month, file } = await download();
console.log(`parsing ${file} ...`);
const t0 = Date.now();

const MAX4 = 0xffffffff;
const MAX6 = (1n << 128n) - 1n;
// tables of raw ranges: { s, e, v } where v = 'ZZ'/'DE'... or a PL row index (number)
const raw4 = [];
const raw6 = [];
const plRows = []; // { region, rawCity, lat, lon, n }
const countrySet = new Set();
const badRegions = new Map();
let lines = 0;

function pushRange(list, s, e, v, is6) {
  const last = list[list.length - 1];
  const prevEnd = last ? last.e : (is6 ? -1n : -1);
  if (s <= prevEnd) return; // overlapping/unsorted row: ignore (DB-IP is sorted and disjoint)
  if (s !== prevEnd + (is6 ? 1n : 1)) list.push({ s: prevEnd + (is6 ? 1n : 1), e: s - (is6 ? 1n : 1), v: 'ZZ' });
  const l2 = list[list.length - 1];
  if (l2 && l2.v === v && typeof v === 'string') { l2.e = e; return; }
  list.push({ s, e, v });
}

const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
for await (const line of rl) {
  if (!line) continue;
  lines++;
  const r = parseCsvLine(line);
  const [ss, es, , cc0, stateprov, city, lat, lon] = r;
  const cc = /^[A-Z]{2}$/.test(cc0) ? cc0 : 'ZZ';
  const is6 = ss.includes(':');
  const s = is6 ? v6big(ss) : v4num(ss);
  const e = is6 ? v6big(es) : v4num(es);
  let v = cc;
  if (cc === 'PL') {
    const region = regionOf(stateprov || '');
    if (!region) badRegions.set(stateprov, (badRegions.get(stateprov) || 0) + 1);
    v = plRows.length;
    plRows.push({ region, rawCity: (city || '').trim(), lat: +lat, lon: +lon });
  } else if (cc !== 'ZZ') countrySet.add(cc);
  pushRange(is6 ? raw6 : raw4, s, e, v, is6);
}
console.log(`  ${lines} rows, ${raw4.length} v4 / ${raw6.length} v6 pre-merged ranges, ${plRows.length} PL rows, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (badRegions.size) console.warn('  WARNING: unknown PL stateprov values (region left empty):', [...badRegions]);

// ---- canonical Polish city names --------------------------------------------------------------------
// 1) "Warsaw (Mokotów)" -> base "Warsaw", district "Mokotów"; districts are folded into the city.
// 2) exonyms / ASCII spellings fixed by CITY_FIX, then by a unique diacritic spelling of the same
//    folded name seen elsewhere in the PL data (e.g. "Wroclaw" -> "Wrocław (Stare Miasto)" -> "Wrocław").
// 3) a bare district name ("Mokotów") that also appears as "<City> (Mokotów)" in the same
//    voivodeship and lies within 15 km of that city is folded into the city.
// 4) DB-IP also lists many housing estates of the big cities as separate places ("Gajowice",
//    "Wrzeszcz Górny"). Any place in the same voivodeship closer to a big city's centre than the
//    radius below is folded into that city (radii are a bit smaller than the city limits, so that
//    suburbs like Zielonki or Mierzyn stay separate; a few outer estates stay separate too).
const BIG_CITY_RADIUS_KM = {
  'mazowieckie|Warszawa': 9, 'małopolskie|Kraków': 6, 'łódzkie|Łódź': 6, 'dolnośląskie|Wrocław': 6.2,
  'wielkopolskie|Poznań': 5.5, 'pomorskie|Gdańsk': 6, 'zachodniopomorskie|Szczecin': 5,
  'kujawsko-pomorskie|Bydgoszcz': 5, 'lubelskie|Lublin': 4.5, 'pomorskie|Gdynia': 4, 'podlaskie|Białystok': 4,
  'śląskie|Katowice': 4.5, 'podkarpackie|Rzeszów': 3.5, 'świętokrzyskie|Kielce': 3.5,
  'warmińsko-mazurskie|Olsztyn': 3.5, 'kujawsko-pomorskie|Toruń': 4, 'opolskie|Opole': 3.5,
  'śląskie|Częstochowa': 4, 'mazowieckie|Radom': 4, 'śląskie|Gliwice': 4, 'śląskie|Sosnowiec': 3,
};
const splitName = (n) => {
  const m = /^(.*?)\s*\((.*)\)$/.exec(n);
  return m ? { base: m[1].trim(), district: m[2].trim() } : { base: n, district: null };
};
const variants = new Map(); // fold(name) -> Set(non-ASCII spellings)
const addVariant = (n) => {
  if (!n || isAscii(n)) return;
  const k = fold(n);
  if (!variants.has(k)) variants.set(k, new Set());
  variants.get(k).add(n);
};
for (const p of plRows) {
  const { base, district } = splitName(p.rawCity);
  addVariant(base); addVariant(district);
}
for (const v of Object.values(CITY_FIX)) addVariant(v);
const fixName = (n) => {
  if (!n) return n;
  if (CITY_FIX[n]) return CITY_FIX[n];
  if (isAscii(n)) {
    const vs = variants.get(fold(n));
    if (vs && vs.size === 1) return [...vs][0];
  }
  return n;
};

const km = (a, b) => {
  const dx = (a.lon - b.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  const dy = (a.lat - b.lat) * 110.57;
  return Math.hypot(dx, dy);
};

// most common coordinates of each canonical (region, city), preferring rows without a district
const coordVotes = new Map(); // key -> Map("lat,lon" -> [plainVotes, anyVotes])
for (const p of plRows) {
  const { base, district } = splitName(p.rawCity);
  p.city = fixName(base);
  p.district = district ? fixName(district) : null;
  const key = `${p.region}|${p.city}`;
  if (!coordVotes.has(key)) coordVotes.set(key, new Map());
  const m = coordVotes.get(key);
  const ck = `${p.lat},${p.lon}`;
  const c = m.get(ck) || [0, 0];
  c[1]++;
  if (!district) c[0]++;
  m.set(ck, c);
}
const coordOf = new Map();
for (const [key, m] of coordVotes) {
  let best = null, bv = [-1, -1];
  for (const [ck, v] of m) if (v[0] > bv[0] || (v[0] === bv[0] && v[1] > bv[1])) { best = ck; bv = v; }
  const [lat, lon] = best.split(',').map(Number);
  coordOf.set(key, { lat, lon });
}
// district name -> parent cities (same region)
const alnum = (n) => fold(n).replace(/[^a-z0-9]/g, '');
const districtParents = new Map(); // `${region}|${alnum(district)}` -> Set(city)
for (const p of plRows) {
  if (!p.district) continue;
  const k = `${p.region}|${alnum(p.district)}`;
  if (!districtParents.has(k)) districtParents.set(k, new Set());
  districtParents.get(k).add(p.city);
}
const remap = new Map(); // `${region}|${city}` -> parent city
for (const key of coordOf.keys()) {
  const [region, city] = key.split('|');
  const parents = districtParents.get(`${region}|${alnum(city)}`);
  if (!parents) continue;
  const here = coordOf.get(key);
  let best = null, bd = 15;
  for (const par of parents) {
    if (par === city) continue;
    const pc = coordOf.get(`${region}|${par}`);
    if (!pc) continue;
    const d = km(here, pc);
    if (d < bd) { bd = d; best = par; }
  }
  if (best) remap.set(key, best);
}
const remap3 = remap.size;
for (const [key, here] of coordOf) {
  const [region, city] = key.split('|');
  if (remap.has(key) || BIG_CITY_RADIUS_KM[key]) continue;
  for (const [bigKey, r] of Object.entries(BIG_CITY_RADIUS_KM)) {
    const [bigRegion, big] = bigKey.split('|');
    const bc = bigRegion === region && coordOf.get(bigKey);
    if (bc && km(here, bc) < r) { remap.set(key, big); break; }
  }
}
if (process.env.GEO_DEBUG) for (const [k, v] of remap) console.log(`    ${k} -> ${v}`);
console.log(`  PL: ${coordOf.size} names after district split, ${remap3} bare district names + ${remap.size - remap3} estates folded into their city`);

const cityIndex = new Map(); // `${region}|${city}` -> index
const cities = [];
const regionIdx = (r) => (r ? REGIONS.indexOf(r) : 255);
for (const p of plRows) {
  let key = `${p.region}|${p.city}`;
  if (remap.has(key)) { p.city = remap.get(key); key = `${p.region}|${p.city}`; }
  if (!cityIndex.has(key)) {
    const c = coordOf.get(key);
    cityIndex.set(key, cities.length);
    cities.push([p.city || '', regionIdx(p.region), Math.round(c.lat * 1e4) / 1e4, Math.round(c.lon * 1e4) / 1e4]);
  }
  p.ci = cityIndex.get(key);
}
const asciiLeft = new Map();
for (const p of plRows) if (p.city && isAscii(p.city) && /[a-z]/.test(p.city)) asciiLeft.set(p.city, (asciiLeft.get(p.city) || 0) + 1);
console.log(`  PL: ${cities.length} cities; ASCII-only names (many are correct as-is), most frequent:`,
  [...asciiLeft].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([n, c]) => `${n}(${c})`).join(' '));

// ---- final value encoding + merge ---------------------------------------------------------------------
const countries = [...countrySet, 'PL'].filter((c, i, a) => a.indexOf(c) === i).sort();
const C = countries.length;
const ccVal = new Map(countries.map((c, i) => [c, i + 1]));
const valueOf = (v) => (typeof v === 'number' ? C + 1 + plRows[v].ci : v === 'ZZ' ? 0 : ccVal.get(v));
if (C + cities.length + 1 > 0xffff) throw new Error('too many values for u16');

function finalize(list, max, is6) {
  const starts = [];
  const vals = [];
  for (const r of list) {
    const v = valueOf(r.v);
    if (vals.length && vals[vals.length - 1] === v) continue;
    starts.push(r.s);
    vals.push(v);
  }
  const last = list[list.length - 1];
  if (last && last.e !== max) { starts.push(last.e + (is6 ? 1n : 1)); vals.push(0); }
  if (!starts.length || starts[0] !== (is6 ? 0n : 0)) { starts.unshift(is6 ? 0n : 0); vals.unshift(0); }
  return { starts, vals };
}
const t4 = finalize(raw4, MAX4, false);
const t6 = finalize(raw6, MAX6, true);
console.log(`  final: ${t4.starts.length} v4 ranges, ${t6.starts.length} v6 ranges, ${C} countries`);

// ---- write ------------------------------------------------------------------------------------------
class Out {
  constructor() { this.buf = Buffer.alloc(1 << 24); this.n = 0; }
  need(k) { if (this.n + k > this.buf.length) { const b = Buffer.alloc(Math.max(this.buf.length * 2, this.n + k)); this.buf.copy(b, 0, 0, this.n); this.buf = b; } }
  byte(b) { this.need(1); this.buf[this.n++] = b; }
  bytes(b) { this.need(b.length); b.copy ? b.copy(this.buf, this.n) : this.buf.set(b, this.n); this.n += b.length; }
  u32(v) { this.need(4); this.buf.writeUInt32LE(v, this.n); this.n += 4; }
  varint(v) { while (v >= 0x80) { this.byte((v & 0x7f) | 0x80); v = Math.floor(v / 128); } this.byte(v); }
  varbig(v) { while (v >= 0x80n) { this.byte(Number(v & 0x7fn) | 0x80); v >>= 7n; } this.byte(Number(v)); }
  u16planes(vals) { const n = vals.length; this.need(2 * n); for (let i = 0; i < n; i++) { this.buf[this.n + i] = vals[i] & 0xff; this.buf[this.n + n + i] = vals[i] >> 8; } this.n += 2 * n; }
}
const header = {
  source: 'DB-IP', month, built: new Date().toISOString().slice(0, 10),
  licence: 'IP Geolocation by DB-IP (https://db-ip.com), CC BY 4.0',
  countries, regions: REGIONS, cities, n4: t4.starts.length, n6: t6.starts.length,
};
const o = new Out();
o.bytes(Buffer.from('HWGGEO1\n', 'latin1'));
const hj = Buffer.from(JSON.stringify(header), 'utf8');
o.u32(hj.length);
o.bytes(hj);
let prev = 0;
for (const s of t4.starts) { o.varint(s - prev); prev = s; }
o.u16planes(t4.vals);
let prev6 = 0n;
for (const s of t6.starts) { o.varbig(s - prev6); prev6 = s; }
o.u16planes(t6.vals);
const rawBuf = o.buf.subarray(0, o.n);
const gz = zlib.gzipSync(rawBuf, { level: 9, memLevel: 9 });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, gz);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${(gz.length / 1e6).toFixed(2)} MB gz (${(rawBuf.length / 1e6).toFixed(2)} MB raw), DB-IP ${month}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
