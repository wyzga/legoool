#!/usr/bin/env node
// STREFA (server/venue.js): open / close the venue lobby and run the cup from the server's shell.
//   node scripts/strefa.mjs [prod|test] <command> [args]
// Commands:
//   status                 who is here, the table, the cup, the link
//   open [--keep] [--only] open the Strefa (a new evening; --keep: carry on with tonight's table; --only: as `only on`)
//   close                  close it (the link shows "Strefa jest zamknięta"); switches `only` off too
//   only on [HH:MM]        ordinary online play off for everyone outside the Strefa (quick match, private rooms,
//                          rematches); matches already being played finish. HH:MM (Warsaw time): back on by itself then
//   only off               ordinary online play back on
//   plan <DAY> <START> <CUP> <END>   the tournament runs itself (Warsaw time), e.g. plan 2026-12-13 14:00 16:30 17:00
//                          (DAY: 2026-12-13, 13.12, dzis, jutro). START: a new evening opens, online play off for the
//                          others until END; CUP: the cup is drawn (table games still on are waited for, up to 6 min;
//                          tried again while too few have 3 games); END: online play back; 30 min after END (or after
//                          the final) the Strefa closes. Survives a restart.
//   plan off               cancel the plan
//   phones on|off          only a phone without a controller may play (on by default); off: any device, any controller
//                          (if a guest's phone is wrongly refused on the day)
//   cup                    close the table, draw the top 4 into the semifinals (2–3 qualified: the final)
//   wo <sf1|sf2|third|final> <a|b>   walkover: side a / b wins that cup match
//   replay <sf1|sf2|third|final>     play a cup match again
//   undo <gameId>          take a league game off the table (ids in status)
//   token                  a new secret link (the old QR code stops working)
//   tvtoken                a new TV link (the old TV link stops working)
//   name "<text>"          the venue's name on the screen
//   link                   just the link
//   tv                     just the TV link (open it in Chrome on the computer by the big screen)
// The key comes from the state directory (/var/lib/legoool-<env>/venue-admin.key); the server answers on 127.0.0.1 only.
import fs from 'node:fs';

const ENVS = {
  prod: { port: 3222, dir: '/var/lib/legoool-prod', base: 'https://hejwislagoool.pl/' },
  test: { port: 3223, dir: '/var/lib/legoool-test', base: 'https://web.wyzga.com/hejwislagoool-test/' },
};

const args = process.argv.slice(2);
const envName = ENVS[args[0]] ? args.shift() : 'prod';
const env = { ...ENVS[envName] };
if (process.env.STREFA_PORT) env.port = Number(process.env.STREFA_PORT);
if (process.env.STREFA_DIR) env.dir = process.env.STREFA_DIR;
const cmd = args.shift() || 'status';

let key;
try {
  key = process.env.HWG_VENUE_KEY || fs.readFileSync(`${env.dir}/venue-admin.key`, 'utf8').trim();
} catch (err) {
  console.error(`Brak klucza ${env.dir}/venue-admin.key (serwer z obsługą Strefy jeszcze nie wystartował?): ${err.message}`);
  process.exit(2);
}

const q = new URLSearchParams({ key, cmd: cmd === 'link' || cmd === 'tv' ? 'status' : cmd });
if (cmd === 'open' && args.includes('--keep')) q.set('keep', '1');
if (cmd === 'open' && args.includes('--only')) q.set('only', '1');
if (cmd === 'only') {
  if (args[0] !== 'on' && args[0] !== 'off') {
    console.error('Użycie: only on [HH:MM] | only off');
    process.exit(2);
  }
  q.set('on', args[0] === 'on' ? '1' : '0');
  if (args[0] === 'on' && args[1]) q.set('until', args[1]);
}
if (cmd === 'phones') {
  if (args[0] !== 'on' && args[0] !== 'off') {
    console.error('Użycie: phones on | phones off');
    process.exit(2);
  }
  q.set('on', args[0] === 'on' ? '1' : '0');
}
if (cmd === 'plan') {
  if (args[0] === 'off') q.set('off', '1');
  else if (args.length === 4) ['day', 'start', 'cup', 'end'].forEach((k, i) => q.set(k, args[i]));
  else {
    console.error('Użycie: plan <dzień> <start> <puchar> <koniec>, np. plan 2026-12-13 14:00 16:30 17:00 | plan off');
    process.exit(2);
  }
}
if (cmd === 'wo') {
  q.set('tie', args[0] || '');
  q.set('win', args[1] || '');
}
if (cmd === 'replay') q.set('tie', args[0] || '');
if (cmd === 'undo') q.set('id', args[0] || '');
if (cmd === 'name') q.set('v', args.join(' '));

const res = await fetch(`http://127.0.0.1:${env.port}/venue-admin?${q}`).catch((err) => {
  console.error(`Serwer ${envName} nie odpowiada: ${err.message}`);
  process.exit(2);
});
if (!res.ok) {
  console.error(`Serwer ${envName} odmówił (${res.status}): zły klucz albo stara wersja serwera.`);
  process.exit(2);
}
const out = await res.json();
const st = out.status;
const link = `${env.base}?s=${st.token}`;
const tvLink = st.tv ? `${env.base}?tv=${st.tv}` : null;
if (cmd === 'link' || cmd === 'tv') {
  console.log(cmd === 'tv' ? tvLink || 'Serwer bez obsługi telewizora (stara wersja).' : link);
  process.exit(0);
}
if (!out.ok) console.log(`BŁĄD: ${out.error}`);

const pad = (s, n) => String(s ?? '').padEnd(n);
console.log(`STREFA ${envName.toUpperCase()} · ${st.name}`);
console.log(`  ${st.open ? 'OTWARTA' : 'ZAMKNIĘTA'} · faza: ${st.phase} · obecni: ${st.members} · od: ${st.openedAt || '—'}`);
if (st.only != null) {
  const off = st.only ? `WYŁĄCZONA (tylko Strefa${st.onlyUntil ? `, sama włączy się o ${st.onlyUntil}` : ''})` : 'włączona';
  console.log(`  gra online dla pozostałych: ${off}`);
}
if (st.phoneOnly != null) console.log(`  gra w Strefie: ${st.phoneOnly ? 'tylko telefon, bez kontrolera' : 'każde urządzenie (phones off)'}`);
if (st.plan) {
  const p = st.plan;
  const mark = (done) => (done ? ' ✓' : '');
  console.log(
    `  plan: ${p.day} · start ${p.start}${mark(p.did.open)} · puchar ${p.cup}${mark(p.did.cup)} · koniec ${p.end}${mark(p.did.end)} · zamknięcie${mark(p.did.close)}`
  );
  if (p.cupErr && !p.did.cup) console.log(`  plan: puchar jeszcze nie wylosowany: ${p.cupErr}`);
}
console.log(`  link: ${link}`);
if (tvLink) console.log(`  telewizor: ${tvLink}${st.tvScreens ? ` (podłączone ekrany: ${st.tvScreens})` : ''}`);
if (st.present.length) console.log(`  w Strefie: ${st.present.map((p) => `${p.name} [${p.code}]${p.queued ? ' (szuka)' : ''}`).join(', ')}`);
if (st.table.length) {
  console.log('\n  TABELA (pkt z 6 najlepszych, min. 3 mecze)');
  for (const r of st.table) {
    console.log(`  ${pad(r.pos ? `${r.pos}.` : '–', 4)}${pad(r.name, 20)} [${r.code}]  ${pad(r.pts, 3)} pkt  ${r.n} m.  ${r.w}-${r.d}-${r.l}  ${r.gf}:${r.ga}`);
  }
}
if (st.cup) {
  console.log('\n  PUCHAR');
  const label = { sf1: 'Półfinał 1', sf2: 'Półfinał 2', third: 'O 3. miejsce', final: 'FINAŁ' };
  for (const [k, t] of Object.entries(st.cup)) {
    const res2 = t.status === 'done' ? (t.wo ? `walkower, wygrywa ${t.winner}` : `${t.score}${t.so ? ' po karnych' : ''} → ${t.winner}`) : t.status;
    console.log(`  ${pad(label[k] || k, 13)} (${k})  a: ${pad(t.a ? `${t.a} [${t.aCode}]` : '?', 24)} b: ${pad(t.b ? `${t.b} [${t.bCode}]` : '?', 24)} ${res2}`);
  }
}
if (args.includes('--games') || cmd === 'undo') {
  console.log('\n  MECZE DO TABELI');
  for (const g of st.games) console.log(`  ${g.id}  ${g.at.slice(11, 16)}  ${g.a} – ${g.b}  ${g.score}${g.so ? ` (karne: ${g.so})` : ''}${g.wo ? ` (walkower, wyszedł: ${g.wo})` : ''}`);
}
