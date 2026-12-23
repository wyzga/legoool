// node scripts/test_frozen_pitch.mjs — MROŹNA MURAWA: Wisła – Biancocelesti Rzym (Lazio), 5.03.2003, UEFA Cup 4th round,
// 2nd leg (3:3 in Rome, that night 1:2): the scenario and its people, the visitors' club, the two-legged tie, the
// frozen pitch's ball and boots (game/winterPitch.js FROST_*), whole AI matches on it, the film before it with the
// giant flag over the east stand (game/lazioFilm2003.js, scene/giantFlag.js), the pitch's look and the wiring
import { readFileSync } from 'node:fs';
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { COMEBACK_SCENARIOS, COMEBACK_WIN_IDS, getComebackScenario, isMatchOnly, hasLiveStart, wholeMatchOpen, comebackRedSquad, WISLA_2003, WISLA_2000 } = await import('../src/game/comebackMode.js');
const { FROST_TUNING: FT, FROST_LOOK: FL, FROST_SURFACE, setFrozenSurface, frostBounce, WINTER_SURFACE } = await import('../src/game/winterPitch.js');
const { createBallState, resetBallAt, stepBallPhysics } = await import('../src/game/physics.js');
const { setWeatherRules } = await import('../src/game/weatherRules.js');
const { MatchEngine } = await import('../src/game/matchEngine.js');
const { RemoteInput } = await import('../src/game/remoteInput.js');
const { getClub, wislaRetroKit, kitClashes } = await import('../src/fortress/clubs.js');
const { tieWinner } = await import('../src/game/shootout.js');
const { hasFloodlights, seatEmpty, reymontaYear, REYMONTA_1998: R, rowY } = await import('../src/scene/reymonta1998.js');
const { LAZIO_FILM_2003, LAZIO_FLAG, lazioFlagAt, lazioShotStart } = await import('../src/game/lazioFilm2003.js');
const { MATCH_FILMS } = await import('../src/game/comebackFilm.js');
const { GiantFlag, GIANT_FLAG: GF } = await import('../src/scene/giantFlag.js');

let pass = 0;
let fail = 0;
const ok = (c, m) => {
  if (c) pass++;
  else {
    fail++;
    console.log('FAIL', m);
  }
};
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---- the scenario ------------------------------------------------------------------------------
const sc = getComebackScenario('lazio03');
ok(Boolean(sc) && isMatchOnly(sc) && !hasLiveStart(sc), 'lazio03: a whole match, nothing to win first');
ok(sc.date === '2003-03-05' && sc.dateLabel === '05.03.2003' && sc.kickoff === '18:00' && sc.competition === 'uefa', '5 March 2003, 18:00, UEFA Cup');
ok(sc.daytime === 'night' && sc.weather === 'clear' && sc.venue === 'reymonta2003' && sc.era === 2000 && sc.frozen === true, 'a clear frozen night at the Reymonta of 2003, the rules and kit of the day');
ok(sc.firstLeg.red === 3 && sc.firstLeg.blue === 3 && sc.result.red === 1 && sc.result.blue === 2, '3:3 in Rome, 1:2 that night');
ok(sc.score.red === 0 && sc.score.blue === 0 && sc.minute === '0', 'from the kickoff at 0:0');
ok(wholeMatchOpen(sc, {}) && !COMEBACK_WIN_IDS.includes('lazio03'), 'open from the start, not counted among the wins');
const order = COMEBACK_SCENARIOS.map((s) => s.id);
ok(order.indexOf('lazio03') === order.indexOf('saragossa') + 1, 'in the picker right after Saragossa 2000');
ok(reymontaYear(sc.venue) === 2003 && hasFloodlights(2003) && seatEmpty(2003, 'east', 3, 0) === null, 'the ground of 2003: floodlights up, the stands full');

// ---- Wisła's six ------------------------------------------------------------------------------
const red = comebackRedSquad([], sc);
ok(red?.length === 6 && red[0].isGK && red.filter((p) => p.isGK).length === 1, 'six, the keeper first');
ok(red.map((p) => p.surname).join(',') === 'HUGUES,BASZCZYŃSKI,GŁOWACKI,KOSOWSKI,ŻURAWSKI,KUŹBA', `the men of that night: ${red.map((p) => p.display).join(', ')}`);
ok(red[0].firstName === 'Angelo' && red[5].firstName === 'Marcin', 'Angelo Hugues in goal, Marcin Kuźba up front');
ok(sc.squad.includes(sc.hero) && sc.hero === 'w03-kuzba', 'the hero: Kuźba (his goal in the 4th minute)');
ok(new Set(red.map((p) => p.slug)).size === 6 && red.every((p) => p.slug.startsWith('w03-') && !WISLA_2000.some((q) => q.slug === p.slug)), 'their own slugs (not the 2000 six)');
ok(new Set(red.map((p) => p.num)).size === 6 && new Set(red.map((p) => p.idx)).size === 6, 'six different numbers');
ok(red.every((p) => p.era === 2000 && p.ovr > 50 && p.stats.pac > 40), 'built as the 2000 men (era, stats)');
ok(WISLA_2003.length === 6 && Object.isFrozen(WISLA_2003[0]), 'WISLA_2003 frozen');
const kit = wislaRetroKit(false, 2000, null);
ok(kit.jersey === '#D0142C' && kit.shorts === '#F6F6F3' && kit.sponsor === 'FONIKA', 'Wisła in the kit of Saragossa 2000 (red, white shorts and socks)');

// ---- Biancocelesti Rzym ---------------------------------------------------------------------------
const bia = getClub('lazio03');
ok(bia?.name === 'Biancocelesti Rzym' && bia.short === 'Biancocelesti', 'the visitors as "Biancocelesti Rzym"');
ok(bia.squad.length === 6 && bia.squad.filter((p) => p.isGK || p.pos === 'Bramkarze').length >= 1, `six of theirs: ${bia.squad.map((p) => p.display).join(', ')}`);
const REAL = ['Marchegiani', 'Stam', 'Negro', 'Couto', 'Favalli', 'Fiore', 'Simeone', 'Stankovic', 'Stanković', 'César', 'Lopez', 'López', 'Chiesa', 'Lazetić', 'Lazetic', 'Giannichedda', 'Liverani', 'Inzaghi', 'Oddo', 'Peruzzi', 'Mihajlović', 'Mihajlovic', 'Baggio', 'Corradi', 'Concetti', 'Colonnese', 'Mancini', 'Lazio'];
ok(!bia.squad.some((p) => REAL.some((n) => `${p.firstName} ${p.surname} ${p.display}`.toLowerCase().includes(n.toLowerCase()))), 'the names made up (none of the real Lazio men)');
ok(!/lazio/i.test(JSON.stringify({ n: bia.name, s: bia.short, b: bia.board, c: bia.code })), 'no "Lazio" in the club');
ok(!bia.homeClashes && !kitClashes(bia.kits.home) && bia.matchKit?.id === 'lazio03-home' && bia.kits.home.jersey === '#1B2440', 'in the dark navy of that night beside Wisła\'s red (no clash)');
ok(Boolean(bia.crestUrl) && src('fortress/crest.js').includes('eagle: (c, k)'), 'a crest of its own (the eagle)');

// ---- the two-legged tie --------------------------------------------------------------------------
const L = sc.firstLeg;
ok(tieWinner({ red: 0, blue: 0 }, L) === 'red' && tieWinner({ red: 1, blue: 1 }, L) === 'red' && tieWinner({ red: 2, blue: 2 }, L) === 'red', 'a 0:0, 1:1 or 2:2 draw: Wisła through on away goals');
ok(tieWinner({ red: 3, blue: 3 }, L) === null, '3:3: level all round -> the penalties');
ok(tieWinner({ red: 1, blue: 2 }, L) === 'blue' && tieWinner({ red: 2, blue: 1 }, L) === 'red', '1:2 as that night: out; a win: through');

// ---- the frozen pitch: the ball ----------------------------------------------------------------------
setWeatherRules('clear');
setFrozenSurface(false);
const roll = (frozen) => {
  setFrozenSurface(frozen);
  const b = createBallState();
  resetBallAt(b, -20, 0);
  b.vel.x = 9;
  let d = 0;
  for (let i = 0; i < 480; i++) stepBallPhysics(b, 1 / 120, { checkRules: false });
  d = b.pos.x + 20;
  setFrozenSurface(false);
  return d;
};
const rPlain = roll(false);
const rFrost = roll(true);
ok(rFrost > rPlain * 1.15, `a rolling ball runs on further (${rFrost.toFixed(1)} vs ${rPlain.toFixed(1)} m)`);
ok(Math.abs(roll(false) - rPlain) < 1e-9 && !FROST_SURFACE.on, 'off again: the turf as ever');
// a dropped ball: the height of its first bounce
const hop = (frozen) => {
  setFrozenSurface(frozen);
  const b = createBallState();
  resetBallAt(b, 0, 0, 6);
  let landed = false;
  let top = 0;
  for (let i = 0; i < 400; i++) {
    stepBallPhysics(b, 1 / 120, { checkRules: false });
    if (!landed && b.vel.y > 0) landed = true;
    if (landed) top = Math.max(top, b.pos.y);
    if (landed && b.vel.y < 0 && b.pos.y < 0.3) break;
  }
  setFrozenSurface(false);
  return top;
};
const hPlain = hop(false);
const hFrost = hop(true);
ok(hFrost > hPlain * 1.25, `a bounce off the frozen ground goes higher (${hFrost.toFixed(2)} vs ${hPlain.toFixed(2)} m)`);
// a skidding bounce keeps more of its pace
const skid = (frozen) => {
  setFrozenSurface(frozen);
  let sum = 0;
  for (let k = 0; k < 200; k++) {
    const b = createBallState();
    resetBallAt(b, -10, 0, 0.6);
    b.vel.x = 12;
    b.vel.y = -5;
    for (let i = 0; i < 30; i++) stepBallPhysics(b, 1 / 120, { checkRules: false });
    sum += Math.hypot(b.vel.x, b.vel.z);
  }
  setFrozenSurface(false);
  return sum / 200;
};
ok(skid(true) > skid(false) + 0.25, 'through a bounce the ball keeps its pace');
// the frozen bumps: frostBounce
{
  const seq = [0.1, 0.5, 0.2]; // kick, the angle's share, the side
  let i = 0;
  const b = { vel: { x: 10, y: 3, z: 0 } };
  const a = frostBounce(b, 6, () => seq[i++]);
  ok(Math.abs(a) >= FT.KICK_MIN && Math.abs(a) <= FT.KICK_MAX && a < 0, `a bump kicks it aside (${a.toFixed(3)} rad)`);
  ok(Math.abs(Math.hypot(b.vel.x, b.vel.z) - 10) < 1e-9 && Math.abs(b.vel.z) > 0.5, 'aside, not slower');
  ok(Math.abs(b.vel.y - Math.min(3 * FT.BOUNCE, 6 * FT.BOUNCE_MAX)) < 1e-9, 'and higher, within BOUNCE_MAX of the impact');
  const slow = { vel: { x: 2, y: 1, z: 0 } };
  ok(frostBounce(slow, 2, () => 0) === 0 && slow.vel.z === 0, 'never a slow ball');
  const hard = { vel: { x: 10, y: 9, z: 0 } };
  frostBounce(hard, 10, () => 0.99);
  ok(hard.vel.y <= 10 * FT.BOUNCE_MAX + 1e-9, 'never more than BOUNCE_MAX of the impact');
  let kicks = 0;
  for (let k = 0; k < 20000; k++) if (frostBounce({ vel: { x: 8, y: 1, z: 0 } }, 4) !== 0) kicks++;
  ok(Math.abs(kicks / 20000 - FT.KICK_CHANCE) < 0.02, `about ${FT.KICK_CHANCE} of the bounces kicked (${(kicks / 20000).toFixed(3)})`);
}

// ---- whole AI matches on the frozen pitch ---------------------------------------------------------------
const reds = red.map((p) => ({ ...p, kit: wislaRetroKit(p.isGK, 2000, null) }));
const sim = (frozen, n) => {
  let slips = 0;
  let goals = 0;
  let good = 0;
  let leg = 0;
  for (let m = 0; m < n; m++) {
    setFrozenSurface(frozen);
    const ev = [];
    const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: [], onEvent: (x) => ev.push(x) });
    engine.slipsEnabled = true;
    engine.startMatch({ redSquad: reds, blueSquad: bia.squad, difficulty: 'normal', halfDurationSec: 120, retro: 2000, shootout: true, firstLeg: sc.firstLeg });
    if (engine.firstLeg?.red === 3 && engine.firstLeg?.blue === 3) leg++;
    let t = 0;
    let bad = false;
    while (engine.phase !== 'fulltime' && t < 1200) {
      engine.update(1 / 60);
      t += 1 / 60;
      const b = engine.ball.pos;
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z)) bad = true;
    }
    if (engine.phase === 'fulltime' && !bad) good++;
    slips += ev.filter((x) => x.type === 'slip').length;
    goals += engine.score.red + engine.score.blue;
  }
  setFrozenSurface(false);
  return { slips: slips / n, goals: goals / n, good, leg };
};
const M = 3;
const fz = sim(true, M);
const cl = sim(false, 2);
ok(fz.good === M && fz.leg === M, `${M} frozen matches played to full time, the first leg in the engine`);
ok(fz.slips >= 1 && fz.slips <= 12, `the men lose their footing on the frozen pitch (${fz.slips.toFixed(1)} slips a match)`);
ok(cl.slips === 0, 'a clear night without the frost: no slips');
ok(fz.goals > 0, `goals still go in (${fz.goals.toFixed(1)} a match)`);
console.log(`(sim: frozen ${fz.slips.toFixed(1)} slips, ${fz.goals.toFixed(1)} goals a match; plain ${cl.goals.toFixed(1)} goals)`);
ok(!WINTER_SURFACE.on, 'the winter pitch untouched (no snow, no ice)');

// ---- the film and the flag --------------------------------------------------------------------------------
const ids = LAZIO_FILM_2003.map((s) => s.id);
ok(ids.join(',') === 'stadium,frost,flag,rome,walkout,faces,captains,kickoff', `the shots: ${ids.join(', ')}`);
ok(LAZIO_FILM_2003.every((s) => s.sec > 0 && typeof s.pose === 'function' && typeof s.title === 'function' && (s.title() || s.id === 'faces')), 'every shot has its length, camera and title');
const txt = LAZIO_FILM_2003.map((s) => (s.kicker?.() || '') + ' ' + s.title()).join(' | ');
ok(/5 MARCA 2003/.test(txt) && /18:00/.test(txt) && /Biancocelesti/.test(txt) && /15 000/.test(txt), 'the date, the time, the visitors, the crowd');
ok(/zamarzniętego/.test(txt) && /sektorówk/.test(txt) && /W RZYMIE 3:3/.test(txt) && /Kuźba/.test(txt) && /1:2/.test(txt), 'the frost, the sektorówka, 3:3 in Rome, Kuźba and the 1:2');
ok(!/lazio/i.test(txt), 'no "Lazio" in the film');
const total = LAZIO_FILM_2003.reduce((s, x) => s + x.sec, 0);
ok(total > 28 && total < 42, `about half a minute (${total.toFixed(1)} s)`);
ok(MATCH_FILMS.lazio03 === LAZIO_FILM_2003, 'registered for the match (comebackFilm.js)');
const f0 = lazioShotStart('flag');
const w0 = lazioShotStart('walkout');
const k0 = lazioShotStart('kickoff');
ok(lazioFlagAt(0) === 0 && lazioFlagAt(f0 + LAZIO_FLAG.UP_DELAY * 0.5) === 0, 'rolled up before the flag shot');
ok(lazioFlagAt(f0 + LAZIO_FLAG.UP_DELAY + LAZIO_FLAG.UP_SEC * 0.5) > 0.3 && lazioFlagAt(f0 + LAZIO_FLAG.UP_DELAY + LAZIO_FLAG.UP_SEC * 0.5) < 0.7, 'half way up mid-shot');
ok(LAZIO_FLAG.UP_DELAY + LAZIO_FLAG.UP_SEC < LAZIO_FILM_2003[2].sec && lazioFlagAt(f0 + LAZIO_FILM_2003[2].sec - 0.01) === 1, 'over the whole stand before the flag shot ends');
ok(lazioFlagAt(w0 + 1) === 1 && lazioFlagAt(k0 - 0.01) === 1, 'up through the walkout');
ok(LAZIO_FLAG.DOWN_SEC < LAZIO_FILM_2003.at(-1).sec && lazioFlagAt(total - 0.01) === 0, 'rolled down again by the kickoff');
let mono = true;
for (let t = f0; t < f0 + 5; t += 0.05) if (lazioFlagAt(t + 0.05) < lazioFlagAt(t) - 1e-12) mono = false;
ok(mono, 'it only goes up in the flag shot');

// the cloth over the east stand (node: no canvas, the geometry only)
const flag = new GiantFlag({});
ok(flag.mesh.visible === false && flag.tex === null, 'rolled up: nothing shown');
flag.setProgress(1, 0);
const P = flag.pos;
let minX = Infinity;
let maxX = -Infinity;
let minZ = Infinity;
let maxZ = -Infinity;
let over = true;
for (let i = 0; i < P.length; i += 3) {
  minX = Math.min(minX, P[i]);
  maxX = Math.max(maxX, P[i]);
  minZ = Math.min(minZ, P[i + 2]);
  maxZ = Math.max(maxZ, P[i + 2]);
  // over the heads: above the step of the row it lies over by most of the lift
  const r = Math.max(0, Math.min(R.EAST_ROWS, (P[i + 2] - R.FRONT - R.ROW_D * 0.6) / R.ROW_D));
  if (P[i + 1] < rowY(r + 1) + GF.LIFT - GF.WAVE - GF.WAVE_EDGE - 0.05) over = false;
}
ok(flag.mesh.visible && Math.abs(maxX - GF.HALF) < 1e-6 && Math.abs(minX + GF.HALF) < 1e-6 && GF.HALF < R.EAST_HALF, `from tower to tower (|x| ${GF.HALF} in a stand of ±${R.EAST_HALF})`);
ok(minZ > R.FRONT - 1 && maxZ > R.FRONT + (R.EAST_ROWS - 1) * R.ROW_D, `from the front rows to the top one (z ${minZ.toFixed(1)}..${maxZ.toFixed(1)})`);
ok(over, 'over the fans\' heads everywhere');
const uvTop = flag.uv[flag.uv.length - 1];
const uvBottom = flag.uv[1];
ok(Math.abs(uvTop - 1) < 1e-9 && Math.abs(uvBottom) < 1e-9, 'unrolled: the whole cloth, its top band at the back');
flag.setProgress(0.5, 1);
ok(Math.abs(flag.uv[flag.uv.length - 1] - 1) < 1e-9 && Math.abs(flag.uv[1] - 0.5) < 1e-9, 'half way: the top edge leads, the lower half still rolled at the front');
const zTop = flag.pos[flag.pos.length - 1];
ok(zTop < R.FRONT + R.EAST_ROWS * R.ROW_D * 0.6, 'half way: its top edge half way up the stand');
flag.setProgress(0);
ok(!flag.mesh.visible, 'rolled up again: hidden');
flag.dispose();

// ---- the pitch's look, the effects, the wiring --------------------------------------------------------
const wx = src('scene/weather.js');
ok(/uniform float uWxFrost;/.test(wx) && /setFrozenPitch\(on\)/.test(wx) && /wxFk \*= 1\.0 - bpLineK/.test(wx), 'weather.js: the frozen turf, the lines left white');
ok(/setFrozen\(on\)/.test(src('scene/reymonta1998.js')), 'reymonta1998.js: the ground round the pitch under snow');
// the ploughed sweeps run down the pitch (along x: their bands across z, bent by x)
ok(/float wxPu = wxP\.y \+ [0-9.]+ \* wxP\.x \* wxP\.x/.test(wx) && wx.includes('FROST_LOOK.PLOUGH_DARK') && wx.includes('|wx10'), 'weather.js: the ploughed sweeps from goal line to goal line (a new shader key)');
ok(FL.PLOUGH_DARK > 0.1 && FL.PLOUGH_DARK < 0.4 && FL.RIDGE < 0.3, `the sweeps: darker by ${FL.PLOUGH_DARK}, ridges faint (${FL.RIDGE}: never read as lines)`);
// the snow round the pitch: built on a stand-in (no canvas in node), its plates and banks measured
{
  const THREE = await import('three');
  const { Reymonta1998, REYMONTA_1998: R98 } = await import('../src/scene/reymonta1998.js');
  const fake = Object.assign(Object.create(Reymonta1998.prototype), {
    mats: { top: new THREE.MeshBasicMaterial(), side: new THREE.MeshBasicMaterial() },
    group: new THREE.Group(),
    dayK: 0,
  });
  fake.setFrozen(true);
  const pos = fake.frozenMesh.geometry.attributes.position;
  let top = -Infinity;
  let onPitch = 0;
  let inWalk = 0;
  let banks = 0;
  let groundTop = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < R98.GY) groundTop = Math.max(groundTop, y);
    if (y < R98.GY + 0.05) continue;
    banks++;
    top = Math.max(top, y);
    if (Math.abs(x) < 32.4 && Math.abs(z) < 20.4) onPitch++;
    if (Math.abs(x) < 3 && z < -20) inWalk++;
  }
  ok(banks > 2000 && top <= R98.GY + FL.CORNER_H + 0.05 && top > R98.GY + 1, `the banks: ${banks} raised corners, the highest ${(top - R98.GY).toFixed(2)} (corner heaps ${FL.CORNER_H})`);
  ok(onPitch === 0, 'no snow on the pitch, its run-off or in the goals');
  // no two plates' tops in one plane where they overlap (two greys at one height flicker: the lumps of a bank,
  // the corner heaps over the banks, the ground's last row). The flat quads facing up: two triangles, one box.
  {
    const g = fake.frozenMesh.geometry;
    const nor = g.attributes.normal;
    const idx = g.index;
    const vi = (k) => (idx ? idx.getX(k) : k);
    const quads = new Map();
    for (let t = 0, n = (idx ? idx.count : pos.count) / 3; t < n; t++) {
      const v = [vi(3 * t), vi(3 * t + 1), vi(3 * t + 2)];
      if (nor.getY(v[0]) < 0.9) continue;
      const y = pos.getY(v[0]);
      if (v.some((k) => Math.abs(pos.getY(k) - y) > 1e-5)) continue;
      const xs = v.map((k) => pos.getX(k));
      const zs = v.map((k) => pos.getZ(k));
      const r = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), y];
      const key = r.map((q) => q.toFixed(4)).join();
      quads.set(key, { r, n: (quads.get(key)?.n || 0) + 1 });
    }
    const rects = [...quads.values()].filter((q) => q.n === 2 && q.r[4] > R98.GY - 0.02).map((q) => q.r).sort((a, b) => a[0] - b[0]);
    let fights = 0;
    let first = '';
    for (let i = 0; i < rects.length; i++) {
      const A = rects[i];
      for (let j = i + 1; j < rects.length && rects[j][0] < A[1]; j++) {
        const B = rects[j];
        if (Math.abs(A[4] - B[4]) >= FL.TOP_GAP - 1e-4) continue;
        if (Math.min(A[1], B[1]) - Math.max(A[0], B[0]) > 0.005 && Math.min(A[3], B[3]) - Math.max(A[2], B[2]) > 0.005) {
          fights++;
          first ||= `x ${A[0].toFixed(2)}..${A[1].toFixed(2)}, z ${A[2].toFixed(2)}..${A[3].toFixed(2)}, y ${A[4].toFixed(3)} / ${B[4].toFixed(3)}`;
        }
      }
    }
    ok(rects.length > 2000 && fights === 0, `no overlapping snow tops closer than ${FL.TOP_GAP} (${rects.length} plates, ${fights} fighting${first ? `: ${first}` : ''})`);
  }
  // the snowy ground clear of what lies under it (no flicker): the mown stripes (top GY − 0.03) and the worn track
  // behind the goals (top GY − 0.02, reymonta1998.js _openEnds) at least 0.015 below, the pitch overlay above
  ok(groundTop >= R98.GY - 0.02 + 0.015 && groundTop < R98.GY, `the snow's top ${(groundTop - R98.GY).toFixed(3)} over the ground: clear of the stripes and the track behind the goals`);
  ok(inWalk === 0, "the walkout's way out of the main stand left clear");
  ok(fake.frozenMesh.visible && fake.frozenMesh.material[0] !== fake.mats.top, 'the snow on its own plates');
  ok(Math.abs(fake.snowMats.top.color.r - FL.SNOW_NIGHT) < 1e-6 && FL.SNOW_NIGHT > R98.NIGHT_WALL, `at night the snow stays bright (${FL.SNOW_NIGHT}, the stands ${R98.NIGHT_WALL})`);
  fake._snowLight(1);
  ok(Math.abs(fake.snowMats.top.color.r - 1) < 1e-6, 'by day: full');
  fake.setFrozen(false);
  ok(!fake.frozenMesh.visible, 'off: hidden');
}
const main = src('main.js');
ok(main.includes('setFrozenPitch(Boolean(sc.frozen))') && main.includes('setFrozenPitch(false);') && main.includes('setFrozenSurface(on)'), 'main.js: on for the match, off when it ends');
ok(/firstLeg: config\.firstLeg \|\| null/.test(main), 'main.js: the first leg reaches the engine (the whole match counts both legs)');
ok(main.includes("sc.id === 'lazio03'"), 'main.js: its toast');
ok(src('ui/comebackHud.js').includes("sc.id === 'lazio03'") && /Biancocelesti Rzym \(2003\)/.test(src('ui/startScreen.js')), 'the picker row and the tile');
ok(/surface === 'frost'/.test(src('game/slips.js')) && /'frost'/.test(src('game/audio.js')) && /'frost'/.test(src('scene/brickBurst.js')), 'the slips: the frost\'s own chance, crunch and spray');
const phys = src('game/physics.js');
ok((phys.match(/FROST_SURFACE\.on/g) || []).length >= 4 && phys.includes('frostBounce(ball, impactVy)'), 'physics.js: the ball and its predictor on the frost');
ok(!src('../server/room.js').includes('setFrozenSurface'), 'online: never');

// ---- POWROTY: the two tabs (HISTORYCZNE / WSPÓŁCZESNE) --------------------------------------------------
{
  const cm = await import('../src/game/comebackMode.js');
  const hist = cm.COMEBACK_SCENARIOS.filter((s) => cm.comebackTab(s) === 'history').map((s) => s.id);
  const now = cm.COMEBACK_SCENARIOS.filter((s) => cm.comebackTab(s) === 'now').map((s) => s.id);
  ok(cm.COMEBACK_TABS.join() === 'history,now', 'two tabs: HISTORYCZNE first');
  ok(hist.join() === 'pasy32,blues36,tarcza79,malmo,saragossa,lazio03,awans26', `HISTORYCZNE: the club's history (${hist.join(', ')})`);
  ok(now.length >= 4 && now.every((id) => cm.getComebackScenario(id).season === cm.COMEBACK_SEASON), `WSPÓŁCZESNE: this season ${cm.COMEBACK_SEASON} (${now.join(', ')})`);
  ok(hist.length + now.length === cm.COMEBACK_SCENARIOS.length, 'every comeback in one tab');
  const hud = src('ui/comebackHud.js');
  ok(hud.includes('data-cb="tabs"') && hud.includes('data-cb-tab="${k}"') && hud.includes('this.setPickTab(tab.dataset.cbTab)'), 'the picker: the tabs, clicked');
  ok(hud.includes("code === 'KeyQ' || code === 'KeyE'") && hud.includes('nav.lb || nav.rb'), 'Q / E and LB / RB switch them');
  ok(hud.includes('this.els.cards.innerHTML = tabList.map(') && hud.includes('this._tabList()[Number(digit[2]) - 1]'), 'the rows: the open tab only, the digits counted in it');
  ok(hud.includes('this._tab = comebackTab(COMEBACK_SCENARIOS[idx])'), 'back from a match: the tab of the row just played');
  ok(/\.cb-tab\.is-on/.test(src('ui/comeback.css')), 'the open tab marked');
}

// ---- the bricks off the ground in the pitch's colour (scene/brickBurst.js TURF_PALETTES, world.js setTurf)
{
  const bb = src('scene/brickBurst.js');
  const w = src('scene/world.js');
  ok(/frost: Object\.freeze\(\[0x2f5c3a/.test(bb) && /snow: Object\.freeze\(\[0xffffff/.test(bb), 'the frozen turf with rime, the snow white');
  ok(/FROST_SURFACE\.on \? 'frost' : snow > 0\.45 \? 'snow' : snow > 0\.03 \? 'snowy' : 'grass'/.test(w) && /this\.brickFx\.setTurf\(turf\)/.test(w), 'world.js picks the ground from the pitch');
  ok(/PALETTE\.turf = TURF_PALETTES\[kind\]/.test(bb), 'setTurf swaps the ground bricks');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
