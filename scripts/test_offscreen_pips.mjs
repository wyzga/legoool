// STRZAŁKI DO PARTNERÓW POZA KADREM (src/ui/offscreenPipsCore.js + offscreenPips.js): when the pips show (close
// cameras, our ball, live play; never in replays / pause / cinematic cameras), where they go (the screen rim, in
// the direction of the team-mate, also when he is behind the lens; kept clear of the HUD boxes and of each
// other), which team-mate pulses green (klepka run, open space), and the same from a real offline match and
// from the online snapshot (MatchRoom → StateInterpolator) through a real three.js camera.
// Run: node scripts/test_offscreen_pips.mjs
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  PIPS,
  collectPips,
  hasPossession,
  isOpenRun,
  pipFromView,
  pipsGate,
  placePip,
  shirtNum,
  spreadPips,
} from '../src/ui/offscreenPipsCore.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';

let fails = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`  OK  ${msg}`);
  else {
    fails++;
    console.log(`  FAIL ${msg}`);
  }
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

/** A three.js camera → the projector collectPips takes (the same maths as offscreenPips.js projectView). */
function projector(cam) {
  const v = new THREE.Vector3();
  cam.updateMatrixWorld();
  return (x, y, z) => {
    v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > -0.05;
    const out = { behind, vx: v.x, vy: v.y, nx: 0, ny: 0 };
    if (!behind) {
      v.applyMatrix4(cam.projectionMatrix);
      out.nx = v.x;
      out.ny = v.y;
    }
    return out;
  };
}
function camAt(pos, look, aspect = 16 / 9, fov = 45) {
  const c = new THREE.PerspectiveCamera(fov, aspect, 0.1, 500);
  c.position.set(...pos);
  c.lookAt(new THREE.Vector3(...look));
  c.updateMatrixWorld();
  return c;
}

const pl = (id, team, x, z, extra = {}) => ({ id, team, pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, isGK: false, data: { num: String(extra.num ?? 7) }, ...extra });
function baseState() {
  return {
    phase: 'playing',
    paused: false,
    attackDir: { red: 1, blue: -1 },
    controlledIds: { red: 'r1', blue: null },
    ball: { pos: { x: 0, y: 0.44, z: 0 }, passTargetId: null },
    players: [
      pl('r0', 'red', -27, 0, { isGK: true, num: 1 }),
      pl('r1', 'red', 0, 0, { hasBall: true, num: 9 }),
      pl('r2', 'red', 3, 2, { num: 8 }),
      pl('r3', 'red', 22, -14, { num: 11 }),
      pl('r4', 'red', -20, 12, { num: 4 }),
      pl('b0', 'blue', 27, 0, { isGK: true, num: 1 }),
      pl('b1', 'blue', 5, -1, { num: 10 }),
    ],
  };
}

// ---------------------------------------------------------------------------------------------------- gate
console.log('gate');
{
  const s = baseState();
  const cam = { mode: 'action', cinematic: false };
  ok(pipsGate(s, 'red', cam), 'shows: live play, our ball, action camera');
  ok(pipsGate(s, 'red', { mode: 'pitch' }) && pipsGate(s, 'red', { mode: 'top' }), 'pitch and top-down cameras too');
  ok(!pipsGate(s, 'red', { mode: 'broadcast' }) && !pipsGate(s, 'red', { mode: 'tactical' }), 'not on the wide cameras (broadcast, tactical)');
  ok(!pipsGate(s, 'red', { mode: 'action', cinematic: { pos: 1 } }), 'not on a cinematic camera');
  ok(!pipsGate(null, 'red', cam), 'state null (replay / VAR / pause / menu in main.js) -> hidden');
  ok(!pipsGate({ ...s, paused: true }, 'red', cam) && !pipsGate({ ...s, replay: true }, 'red', cam), 'paused / replay -> hidden');
  ok(!pipsGate({ ...s, phase: 'goal' }, 'red', cam) && !pipsGate({ ...s, phase: 'kickoff' }, 'red', cam), 'only in live play');
  ok(!pipsGate({ ...s, setPiece: { type: 'corner' } }, 'red', cam) && !pipsGate({ ...s, spQte: { kind: 'wall' } }, 'red', cam), 'not at set pieces / QTEs');
  ok(!pipsGate(s, 'blue', cam), 'not while the rival has the ball');
  const pass = baseState();
  pass.players[1].hasBall = false;
  pass.ball.passTargetId = 'r3';
  ok(hasPossession(pass, 'red') && pipsGate(pass, 'red', cam), 'our pass on its way to one of ours counts as our ball');
  pass.ball.passTargetId = 'b1';
  ok(!hasPossession(pass, 'red'), "a pass to the rival's man does not");
  pass.ball.passTargetId = null;
  ok(!hasPossession(pass, 'red'), 'a loose ball does not');
}

// ---------------------------------------------------------------------------------------------------- rim maths
console.log('rim');
{
  ok(pipFromView(0.2, -0.5, false) === null, 'on screen -> no pip');
  ok(pipFromView(0.94, 0.94, false) === null, 'right on the box corner -> still on screen');
  const r = pipFromView(2.0, 0.5, false);
  ok(near(r.x, PIPS.EDGE) && near(r.y, 0.5 * (PIPS.EDGE / 2.0)) && near(r.angle, Math.atan2(0.5, 2)), `off right -> on the right rim (${r.x.toFixed(2)}, ${r.y.toFixed(2)})`);
  const u = pipFromView(0.3, -3, false);
  ok(near(u.y, -PIPS.EDGE) && Math.abs(u.x) < PIPS.EDGE, 'off the bottom -> on the bottom rim');
  const b = pipFromView(5, 5, true, -2, 0.1);
  ok(near(b.x, -PIPS.EDGE) && Math.abs(b.y) < 0.1, 'behind the lens: from the view-space direction, not the mirrored NDC (left)');
  const bb = pipFromView(0, 0, true, 0, 0);
  ok(near(bb.y, -PIPS.EDGE) && near(bb.x, 0), 'right behind the lens -> bottom centre');

  const W = 1280;
  const H = 720;
  const p = placePip(PIPS.EDGE, 0, W, H);
  ok(p.side === 'right' && p.x <= W - PIPS.MARGIN && near(p.y, H / 2), `px: right edge, ${PIPS.MARGIN}px in (${p.x.toFixed(0)}, ${p.y.toFixed(0)})`);
  const c = placePip(-3, 3, W, H);
  ok(c.x === PIPS.MARGIN && c.y === PIPS.MARGIN, 'clamped into the corner margin');
  // scorebug top-centre, player card bottom-left, touch buttons bottom-right
  const avoid = [
    { left: 480, top: 8, right: 800, bottom: 64 },
    { left: 12, top: 600, right: 330, bottom: 708 },
    { left: 1050, top: 470, right: 1270, bottom: 712 },
  ];
  const top = placePip(0.05, PIPS.EDGE, W, H, avoid);
  ok(top.side === 'top' && (top.x < 480 - PIPS.AVOID_PAD || top.x > 800 + PIPS.AVOID_PAD), `slides along the top edge out of the scorebug (x ${top.x.toFixed(0)})`);
  const bl = placePip(-PIPS.EDGE, -0.8, W, H, avoid);
  ok(bl.side === 'left' && bl.y < 600 - PIPS.AVOID_PAD, `slides up the left edge out of the player card (y ${bl.y.toFixed(0)})`);
  const br = placePip(PIPS.EDGE, -0.5, W, H, avoid);
  ok(br.side === 'right' && br.y < 470 - PIPS.AVOID_PAD, `slides up the right edge out of the touch buttons (y ${br.y.toFixed(0)})`);
  const inside = (q) => avoid.some((r) => q.x >= r.left - PIPS.AVOID_PAD && q.x <= r.right + PIPS.AVOID_PAD && q.y >= r.top - PIPS.AVOID_PAD && q.y <= r.bottom + PIPS.AVOID_PAD);
  let clean = true;
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    const rim = pipFromView(Math.cos(a) * 3, Math.sin(a) * 3, false);
    const q = placePip(rim.x, rim.y, W, H, avoid);
    if (inside(q) || q.x < PIPS.MARGIN || q.x > W - PIPS.MARGIN || q.y < PIPS.MARGIN || q.y > H - PIPS.MARGIN) clean = false;
  }
  ok(clean, 'all round the rim: never on a HUD box, never off the screen');
  // phone (portrait-ish small): the same
  const ph = placePip(PIPS.EDGE, -0.9, 390, 844, [{ left: 230, top: 600, right: 385, bottom: 840 }]);
  ok(ph.y < 600 - PIPS.AVOID_PAD && ph.x <= 390 - PIPS.MARGIN, `phone: clear of the touch buttons (${ph.x.toFixed(0)}, ${ph.y.toFixed(0)})`);
  const two = spreadPips([{ x: W - 22, y: 300, side: 'right' }, { x: W - 22, y: 310, side: 'right' }, { x: W - 22, y: 305, side: 'right' }], W, H);
  const ys = two.map((q) => q.y).sort((a, b) => a - b);
  ok(ys[1] - ys[0] >= PIPS.GAP - 1e-9 && ys[2] - ys[1] >= PIPS.GAP - 1e-9, `pips on one edge spread ${PIPS.GAP}px apart`);
  const end = spreadPips([{ x: 100, y: H - 22, side: 'bottom' }, { x: W - 30, y: H - 22, side: 'bottom' }, { x: W - 25, y: H - 22, side: 'bottom' }], W, H);
  ok(Math.max(...end.map((q) => q.x)) <= W - PIPS.MARGIN, 'spread back from the end of the edge, not off it');
}

// ---------------------------------------------------------------------------------------------------- green
console.log('worth the pass');
{
  const s = baseState();
  const r3 = s.players.find((p) => p.id === 'r3');
  ok(!isOpenRun(r3, s, 'red', 'r1'), 'standing -> not highlighted');
  r3.vel = { x: 6, y: 0, z: 0 };
  ok(isOpenRun(r3, s, 'red', 'r1'), 'running forward at pace, no rival near -> green');
  r3.vel = { x: -6, y: 0, z: 0 };
  ok(!isOpenRun(r3, s, 'red', 'r1'), 'running back to his own goal -> not');
  r3.vel = { x: 6, y: 0, z: 0 };
  s.players.push(pl('b2', 'blue', 24, -12, { num: 5 }));
  ok(!isOpenRun(r3, s, 'red', 'r1'), `a rival within ${PIPS.OPEN_ROOM} m -> not open`);
  ok(isOpenRun(r3, { ...s, attackDir: { red: -1, blue: 1 } }, 'red', 'r1') === false, 'after the change of ends "forward" turns round (attackDir)');
  const r4 = s.players.find((p) => p.id === 'r4');
  r4.oneTwoFor = 'r1';
  ok(isOpenRun(r4, s, 'red', 'r1'), 'on a klepka run for our man -> green even standing');
  ok(!isOpenRun({ ...r4, oneTwoFor: 'r2' }, s, 'red', 'r1'), 'a klepka run for somebody else -> not');
  ok(shirtNum({ data: { num: '16' } }) === '16' && shirtNum({ data: { num: '<b>' } }) === '' && shirtNum({}) === '', 'only a real shirt number gets into the markup');
}

// ---------------------------------------------------------------------------------------------------- through a real camera
console.log('three.js camera');
{
  const W = 1280;
  const H = 720;
  const s = baseState();
  // action-like: low behind our man looking along the pitch towards the rival goal (+x)
  const cam = camAt([-9, 4.2, 0], [6, 1, 0]);
  const pips = collectPips(s, 'red', projector(cam), W, H);
  const ids = pips.map((p) => p.id).sort();
  ok(!ids.includes('r1') && !ids.includes('r0'), 'no pip for our man on the ball nor the keeper');
  ok(!ids.includes('r2'), 'the team-mate in frame gets none');
  ok(ids.includes('r4'), 'the team-mate behind the lens gets one');
  const r4 = pips.find((p) => p.id === 'r4');
  ok(r4 && (r4.side === 'bottom' || r4.side === 'left' || r4.side === 'right'), `...on the edge towards him (${r4?.side}, ${r4?.x.toFixed(0)}, ${r4?.y.toFixed(0)})`);
  ok(r4.num === '4', 'with his shirt number');
  // top-down: a man far down the right wing (beyond the frame)
  const top = camAt([0, 36, 0.01], [0, 0, 0], 16 / 9, 32);
  const pt = collectPips(s, 'red', projector(top), W, H);
  const r3 = pt.find((p) => p.id === 'r3');
  // camera.lookAt from straight above: screen-right is world -x or +x depending on the up vector; whichever,
  // the pip must sit on the rim in the direction of his projection
  const proj = projector(top)(22, PIPS.HEAD_Y, -14);
  ok(r3 && Math.sign(proj.nx) === Math.sign(r3.x - W / 2) && Math.sign(proj.ny) === Math.sign(H / 2 - r3.y), `top-down: the pip towards him (${r3?.side})`);
}

// ---------------------------------------------------------------------------------------------------- a real offline match
console.log('offline match state');
{
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'] });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal' });
  engine.humanTeams = []; // both sides AI: the ball changes hands, the gate opens for whoever has it
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(1 / 60);
  let seen = 0;
  let gated = 0;
  let checked = 0;
  for (let i = 0; i < 60 * 25; i++) {
    engine.update(1 / 60);
    if (i % 15) continue;
    const st = engine.getState();
    const ctrl = st.players.find((p) => p.hasBall);
    if (!ctrl || !pipsGate(st, ctrl.team, { mode: 'action' })) continue;
    gated++;
    const dir = st.attackDir[ctrl.team];
    const cam = camAt([ctrl.pos.x - 9 * dir, 4.2, ctrl.pos.z * 0.8], [ctrl.pos.x + 6 * dir, 1, ctrl.pos.z]);
    const pips = collectPips(st, ctrl.team, projector(cam), 1280, 720);
    checked++;
    seen += pips.length;
    if (pips.some((p) => !p.num || p.x < PIPS.MARGIN - 1e-9 || p.x > 1280 - PIPS.MARGIN || p.y < PIPS.MARGIN - 1e-9 || p.y > 720 - PIPS.MARGIN)) {
      ok(false, 'a pip without a number or off the screen');
      break;
    }
  }
  ok(gated > 10 && checked > 0, `the gate opens with our ball in a real match (${gated} frames)`);
  ok(seen > 0, `pips drawn from the engine's state (${seen} over ${checked} frames), all numbered, on screen`);
}

// ---------------------------------------------------------------------------------------------------- online snapshot
console.log('online snapshot');
{
  const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
  const players = Array.isArray(roster) ? roster : roster.players;
  const { MatchRoom } = await import('../server/room.js');
  const { StateInterpolator } = await import('../src/net/stateInterpolator.js');
  let clock = 1_700_000_000_000;
  const realNow = Date.now;
  Date.now = () => clock;
  const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); } });
  const room = new MatchRoom({ code: 'PIPS1', roster: players, isQuickMatch: true });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'Ala' });
  room.addPlayer({ ws: b, name: 'Bartek' });
  room.updateLobby('red', { ready: true });
  room.updateLobby('blue', { ready: true });
  room._stopLoop();
  room._beginMatch();
  room._stopLoop();
  const e = room.engine;
  for (let i = 0; i < 60 * 6 && e.phase !== 'playing'; i++) {
    clock += 1000 / 60;
    room._tickLoop();
  }
  // our (blue) man on the ball, a team-mate on a klepka run for him far behind the camera
  const me = e.players.find((p) => p.team === 'blue' && !p.isGK && p.id === e.controlledIds.blue) || e.players.find((p) => p.team === 'blue' && !p.isGK);
  e._giveBallTo(me);
  const mate = e.players.find((p) => p.team === 'blue' && !p.isGK && p !== me);
  a.sent.length = 0;
  for (let i = 0; i < 6; i++) {
    clock += 1000 / 60;
    if (!me.hasBall) e._giveBallTo(me);
    mate.oneTwo = { t: 2, tx: mate.pos.x, tz: mate.pos.z, receiverId: me.id };
    room._tickLoop();
  }
  const snaps = a.sent.map((m) => JSON.parse(m)).filter((m) => m.type === 'state' && m.s);
  ok(snaps.length > 0, `snapshots reach the page (${snaps.length})`);
  const interp = new StateInterpolator();
  // (the page resolves the squads' slugs against its own roster for the HUD: numbers, portraits; main.js)
  const bySlug = new Map(players.map((p) => [p.slug, p]));
  const sq = (team) => (room.slots[team].squad || []).map((p) => bySlug.get(p?.slug) || p);
  interp.reset({ myTeam: 'blue', redSquad: sq('red'), blueSquad: sq('blue') });
  snaps.forEach((m, i) => interp.push(m.s, 1000 + i * 16));
  const st = interp.sample(1000 + snaps.length * 16 + 200);
  const sm = st?.players.find((p) => p.id === mate.id);
  ok(st && st.attackDir && sm && sm.vel && sm.data?.num != null, 'the snapshot carries what the pips read (players, vel, data.num, attackDir)');
  ok(sm?.oneTwoFor === me.id, 'oneTwoFor (klepka run) comes through');
  ok(hasPossession(st, 'blue') && pipsGate(st, 'blue', { mode: 'pitch' }), 'gate open for the blue player online');
  ok(!pipsGate(st, 'red', { mode: 'pitch' }), '...and closed for the red one (not his ball)');
  // a camera on our man looking away from the mate
  const mp = st.players.find((p) => p.id === me.id);
  const dx = Math.sign(mp.pos.x - sm.pos.x) || 1;
  const cam = camAt([mp.pos.x - 6 * dx, 3.5, mp.pos.z], [mp.pos.x + 8 * dx, 1, mp.pos.z]);
  const pips = collectPips(st, 'blue', projector(cam), 1280, 720);
  const pm = pips.find((p) => p.id === mate.id);
  ok(pm && pm.open && pm.num === shirtNum(sm), `the mate behind the camera: a pip with his number (${pm?.num}), green for the klepka`);
  Date.now = realNow;
}

// ---------------------------------------------------------------------------------------------------- the client's pieces
console.log('source');
{
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const hud = src('ui/playCuesHud.js');
  const main = src('main.js');
  const dom = src('ui/offscreenPips.js');
  ok(/this\.pips\.update\(state, team, camCtl\)/.test(hud) && /this\.pips\.dispose\(\)/.test(hud), 'PlayCuesHud drives the pips (hidden with the cues: update(null) / hide) and disposes them');
  ok(/getCameraController = \(\) => world\?\.cameraController/.test(main), 'main.js hands it the camera controller');
  ok(/collectPips\(state, team,/.test(dom) && /pipsGate\(state, team/.test(dom), 'the DOM layer uses the tested core');
  ok(/\.scorebug/.test(dom) && /\.hud-player-card/.test(dom) && /\.tc-actions/.test(dom), 'keeps clear of the scorebug, the player card and the touch buttons');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
