// Lists t('…') keys used in src/ that have no English entry in src/i18n/en.js, and EN entries
// with mismatched {placeholders}. Usage: node scripts/check_i18n.mjs [--unused]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const dictParts = readdirSync(join(root, 'src/i18n/en')).filter((f) => f.endsWith('.js'));
const EN = {};
for (const f of dictParts) Object.assign(EN, (await import(pathToFileURL(join(root, 'src/i18n/en', f)).href)).default);

const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) {
      if (n !== 'i18n') walk(p);
    } else if (/\.(js|mjs)$/.test(n) && n !== 'i18n.js') files.push(p);
  }
})(join(root, 'src'));

const re = /\bt\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
const unesc = (s) => s.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
const used = new Set();
let missing = 0;
let bad = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(re)) {
    const key = unesc(m[2]);
    if (m[1] === '`' && key.includes('${')) {
      console.log(`DYNAMIC  ${relative(root, f)}: t(\`${key.slice(0, 60)}\`)`);
      bad++;
      continue;
    }
    used.add(key);
    if (!(key in EN)) {
      console.log(`MISSING  ${relative(root, f)}: ${JSON.stringify(key)}`);
      missing++;
    }
  }
}
const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
for (const [k, v] of Object.entries(EN)) {
  if (ph(k) !== ph(v)) {
    console.log(`PLACEHOLDER  ${JSON.stringify(k)} -> ${JSON.stringify(v)}`);
    bad++;
  }
}
if (process.argv.includes('--unused')) for (const k of Object.keys(EN)) if (!used.has(k)) console.log(`UNUSED   ${JSON.stringify(k)}`);
console.log(`\n${used.size} keys used, ${Object.keys(EN).length} EN entries, ${missing} missing, ${bad} problems`);
process.exit(missing || bad ? 1 : 0);
