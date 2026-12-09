// Self-check of the offline IP geolocation (server/geo.js + server/geo/geo-db.bin.gz).
//   node scripts/test_geo.mjs
// The Polish addresses are in long-standing academic/NASK blocks (NASK Warszawa, Cyfronet/AGH Kraków,
// TASK Gdańsk), taken from the DB-IP CSV; if a future DB-IP release moves one, rebuild and re-pick.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lookupGeo, geoSource } from '../server/geo.js';

let n = 0;
let failed = 0;
const check = (name, ok, got) => {
  n++;
  if (!ok) { failed++; console.error(`FAIL ${name}: got ${JSON.stringify(got)}`); }
};
const city = (ip, region, name) => {
  const g = lookupGeo(ip);
  check(`${ip} -> ${name}`, g && g.cc === 'PL' && g.region === region && g.city === name
    && Number.isFinite(g.lat) && Number.isFinite(g.lon) && g.lat > 49 && g.lat < 55 && g.lon > 14 && g.lon < 24.2, g);
};
const cc = (ip, want) => {
  const g = lookupGeo(ip);
  check(`${ip} -> ${want}`, g && g.cc === want && Object.keys(g).length === 1, g);
};
const none = (ip) => check(`${ip} -> null`, lookupGeo(ip) === null, lookupGeo(ip));

const t0 = performance.now();
const src = geoSource();
const loadMs = performance.now() - t0;
check('geoSource', src && src.name === 'DB-IP' && /^\d{4}-\d{2}$/.test(src.month), src);

// Poland, city level (IPv4)
city('148.81.192.1', 'mazowieckie', 'Warszawa'); // NASK
city('148.81.46.1', 'mazowieckie', 'Warszawa'); // DB-IP: bare "Mokotów" -> folded into Warszawa
city('149.156.96.1', 'małopolskie', 'Kraków'); // Cyfronet / AGH
city('153.19.48.1', 'pomorskie', 'Gdańsk'); // TASK
// Poland, IPv6 and IPv4-mapped IPv6
city('2001:6d8::1', 'małopolskie', 'Kraków'); // Cyfronet, DB-IP "Krakow (Krowodrza)"
city('2001:6a0::1', 'mazowieckie', 'Warszawa'); // NASK
city('2001:6D8:0000:0000:0000:0000:0000:0001', 'małopolskie', 'Kraków');
city('::ffff:149.156.96.1', 'małopolskie', 'Kraków');
city('::ffff:959c:6001', 'małopolskie', 'Kraków'); // same address, hex form
city('[2001:6d8::1]', 'małopolskie', 'Kraków');
city(' 153.19.48.1 ', 'pomorskie', 'Gdańsk');

// other countries: country code only
cc('80.128.0.1', 'DE'); // Deutsche Telekom
cc('2003::1', 'DE'); // Deutsche Telekom IPv6
cc('8.8.8.8', 'US');
cc('::ffff:8.8.8.8', 'US');

// unknown / private / invalid
for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.16.5.4', '100.64.1.1', '169.254.1.1', '0.0.0.0',
  '255.255.255.255', '224.0.0.1', '::1', '::', 'fe80::1%eth0', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
  '2001:db8::1', 'garbage', '', '1.2.3', '1.2.3.256', '1.2.3.4.5', '1:2:3', '1::2::3', '12345::1', 'g::1', null,
  undefined, 42, {}]) none(ip);

// every answer is a fresh object (callers may mutate it)
const a = lookupGeo('149.156.96.1');
a.city = 'X';
check('fresh objects', lookupGeo('149.156.96.1').city === 'Kraków', lookupGeo('149.156.96.1'));

// missing database file -> null forever, no throw
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-test-'));
try {
  fs.copyFileSync(fileURLToPath(new URL('../server/geo.js', import.meta.url)), path.join(tmp, 'geo.js'));
  const m = await import(pathToFileURL(path.join(tmp, 'geo.js')).href);
  check('missing db: lookup null', m.lookupGeo('149.156.96.1') === null, null);
  check('missing db: source null', m.geoSource() === null, null);
  fs.mkdirSync(path.join(tmp, 'geo'));
  fs.writeFileSync(path.join(tmp, 'geo', 'geo-db.bin.gz'), 'not gzip');
  const m2 = await import(pathToFileURL(path.join(tmp, 'geo.js')).href + '?broken');
  check('broken db: lookup null', m2.lookupGeo('8.8.8.8') === null, null);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failed) {
  console.error(`geo: ${failed} of ${n} checks FAILED`);
  process.exit(1);
}
console.log(`geo: ${n} checks ok (DB-IP ${src.month}, load ${loadMs.toFixed(0)} ms)`);
