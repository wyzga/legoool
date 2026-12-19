// POWROTY NA REYMONTA 1932: the whole match Wisła - Pasy (12.06.1932) on the timber ground of the club's park
// (game/comebackMode.js 'pasy32', fortress/clubs.js 'pasy32', scene/park1932.js, main.js startComebackMatch).
// node scripts/test_park1932.mjs
import { readFileSync } from 'node:fs';
import {
  COMEBACK_SCENARIOS,
  COMEBACK_ACTION_IDS,
  WISLA_1932,
  getComebackScenario,
  isMatchOnly,
  otherComebackScenario,
  comebackRedSquad,
  wholeMatchOpen,
} from '../src/game/comebackMode.js';
import { getClub, wislaRetroKit, CLUB_IDS } from '../src/fortress/clubs.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { HL, HW, GOAL_HW, TC, TR } from '../src/scene/park1932/layout.js';
import { PARK_1932, parkPoint, parkSeats, createParkFanLook, parkQueuePlaces } from '../src/scene/park1932.js';
import { crowdPlaces } from '../src/scene/park1932/crowd.js';
import { queueWalkerAt, QUEUE_WALK } from '../src/scene/park1932/queueFans.js';
import { PARK_FILM_1932, PARK_WALK, PARK_MEET, parkMeetPose, parkShotStart, parkWalkerAt } from '../src/game/parkFilm1932.js';
import { MATCH_FILMS } from '../src/game/comebackFilm.js';
import { GATE, FG, TW } from '../src/scene/park1932/layout.js';
import { RING_STUDS } from '../src/scene/park1932/park.js';
import { PITCH, PACE_TUNING } from '../src/game/constants.js';
import { LEGEND_TUNING } from '../src/game/traits.js';

let failed = 0;
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---- the entry: a match, nothing to win first
const sc = getComebackScenario('pasy32');
ok(Boolean(sc), 'the 1932 entry is in the list');
ok(COMEBACK_SCENARIOS[0] === sc, 'the first row of the picker (key 1): the oldest');
ok(COMEBACK_SCENARIOS.every((s, i) => !i || COMEBACK_SCENARIOS[i - 1].date <= s.date), `from the oldest to the newest: ${COMEBACK_SCENARIOS.map((s) => s.date.slice(0, 4)).join(', ')}`);
ok(isMatchOnly(sc) && sc.kind === 'match', 'a whole match only (kind match): no action');
ok(sc.date === '1932-06-12' && sc.dateLabel === '12.06.1932' && sc.kickoff === '17:30', 'dated 12 June 1932, 17:30');
ok(sc.result.red === 2 && sc.result.blue === 2, 'that day it ended 2:2 (shown as "Wtedy 2:2")');
ok(sc.era === 1932 && sc.venue === 'park1932' && sc.daytime === 'day', 'era 1932, the park ground, by day');
ok(!COMEBACK_ACTION_IDS.includes('pasy32') && COMEBACK_ACTION_IDS.length === COMEBACK_SCENARIOS.filter((s) => s.kind !== 'match').length && COMEBACK_SCENARIOS.filter((s) => s.kind === 'match').length === 6, 'the whole matches (1932, 1936, 1979 on the snow, 2000, 2003 on the frozen pitch, 2026 promotion) are not ComebackMode actions');
ok(COMEBACK_SCENARIOS.every((s) => otherComebackScenario(s.id).id !== 'pasy32'), '"another comeback" never lands on it');

// ---- Wisła 1932: the real names
const names = WISLA_1932.map((p) => `${p.firstName} ${p.surname}`);
for (const n of ['Maksymilian KOŹMIN', 'Józef KOTLARCZYK', 'Henryk REYMAN', 'Mieczysław BALCER']) ok(names.includes(n), `Wisła: ${n}`);
ok(WISLA_1932.length === 6 && WISLA_1932[0].isGK && WISLA_1932.filter((p) => p.isGK).length === 1, 'six, the keeper first (engine slots)');
ok(WISLA_1932.every((p) => p.era === 1932 && p.texKey.startsWith('w32_')), 'their own faces (texKey w32_)');
ok(new Set(WISLA_1932.map((p) => p.idx)).size === 6 && WISLA_1932.every((p) => p.idx >= 930 && p.idx < 960), 'their own ids (930+, not the 1979 960+)');
ok(comebackRedSquad(null, sc)?.length === 6, 'comebackRedSquad gives the six (no roster.json)');

// ---- the kits of the day
const kit = wislaRetroKit(false, 1932);
const gk = wislaRetroKit(true, 1932);
ok(kit.id === 'wisla1932-home' && kit.retro && kit.bare && kit.shorts === '#F4F1E8', 'Wisła: red shirt, white shorts, no numbers (bare)');
ok(gk.id === 'wisla1932-gk' && gk.jersey === '#1F2D4D' && gk.bare, 'the keeper: navy sweater (the star: no crest)');
ok(wislaRetroKit(false).id === 'wisla1979-home' && !wislaRetroKit(false).bare, '1979 unchanged');

// ---- Pasy: made-up names, the stripes kept
const club = getClub('pasy32');
ok(club?.name === 'Pasy' && club.short === 'Pasy', 'the visitors: "Pasy"');
ok(!CLUB_IDS.includes('pasy32'), 'not a league club (getClub only)');
ok(club.matchKit.pattern === 'stripes' && !club.homeClashes, 'they keep their stripes beside Wisła red (keepKit)');
ok([club.kits.home, club.kits.away, club.kits.gk].every((k) => k.retro && k.bare), 'their kits of the day too (no numbers)');
ok(club.squad.length === 6 && club.squad[0].isGK, 'six of them, keeper first');
const real = ['Otfinowski', 'Pająk', 'Lasota', 'Mysiak', 'Chruściński', 'Seichter', 'Sperling', 'Ciszewski', 'Malczyk', 'Zieliński', 'Kubiński'];
ok(club.squad.every((p) => !real.some((r) => p.surname === r.toUpperCase())), 'none of the real visitors of 1932');
const oldHair = ['short_side_slick', 'parted_wavy', 'side_part_swept', 'high_part_swept', 'short_crop'];
ok(club.squad.every((p) => oldHair.includes(p.hairStyle)), "1930s haircuts (no fades, no fauxhawks)");
ok(club.squad.every((p) => ['none', 'mustache_thin'].includes(p.beard)), 'clean-shaven or a thin moustache');

// ---- the ground: the makieta in the game's dimensions
ok(HL * 2 === PITCH.LENGTH && HW * 2 === PITCH.WIDTH && GOAL_HW === PITCH.GOAL_HALF_WIDTH, 'the makieta pitch is the game pitch (60 x 38, goal 7.6)');
// the ground scaled up so its track goes round the game's pitch overlay (|x| 31.55, |z| 20.45) with room
const clear = (x, z) => TR * PARK_1932.SCALE - Math.hypot(Math.max(0, x - TC * PARK_1932.SCALE), z);
ok(clear(31.55, 20.45) > 2, `the pitch's corners clear of the track (${clear(31.55, 20.45).toFixed(2)} m)`);
ok(clear(30, 19) > 4, `the corner flags on the grass (${clear(30, 19).toFixed(2)} m from the track)`);
ok(PARK_1932.SCALE <= 1.2, "only a little bigger than the makieta (the fans stay near the players' size)");
// studs on the ring round the pitch (the grass, the track and the strip by the rail), not under the pitch
ok(RING_STUDS.pitchX * PARK_1932.SCALE >= 31.55 && RING_STUDS.pitchZ * PARK_1932.SCALE >= 20.45, "ring studs: none under the game pitch (its own studs)");
ok(RING_STUDS.pitchX * PARK_1932.SCALE < 31.55 + 0.4 && RING_STUDS.pitchZ * PARK_1932.SCALE < 20.45 + 0.4, "ring studs: they start right at the pitch edge");
ok(RING_STUDS.outer > TR + TW + 0.3, "ring studs: out past the track and its rail");
ok(src('scene/park1932/park.js').includes('if(!parent.userData.low)ringStuds('), "ring studs: left out on weaker devices (like the other studs)");
const st = src('scene/stadium.js');
ok(st.includes('isParkVenue(kind)') && /new Park1932\(/.test(st), "stadium.setVenue('park1932') builds the park lazily");
ok(st.includes('this.parkGround.group.visible = isParkVenue(this.venue)'), 'shown only at the park');
ok(/rotation\.y = Math\.PI/.test(src('scene/park1932.js')), 'turned round: the grandstand across from the match camera');
ok(!/RoundedBoxGeometry/.test(src('scene/park1932/crowd.js')) && !src('scene/park1932/crowd.js').includes('InstancedMesh'), "the crowd: only the makieta's places (the figures are the game's fans)");
ok(src('scene/world.js').split('!isParkVenue(this.stadium?.venue)').length === 3, 'no CO2 cannons / light show in the park');
ok(/uBpScatter\.value = park \? 0\.75/.test(st) && /uBpScatter \* smoothstep/.test(src('scene/brickPitch.js')), 'a pitch of its day: faded, worn through in patches all over');

// ---- main.js: open from the start, the rules of an old match
const mn = src('main.js');
ok(/!action && !wholeMatchOpen\(sc, readComebackProgress\(\)\)\) return;/.test(mn) && wholeMatchOpen(sc, {}), 'the picker does not lock it');
ok(/if \(isMatchOnly\(sc\)\) return startComebackMatch\(sc\.id\)/.test(mn), 'its row (Enter, a click, key 1) starts the match');
ok(/setRetroCrt\(sc\.era === 1979\)/.test(mn), 'no old-TV picture in 1932');
ok(/retro: retro \? sc\.era : null/.test(mn), 'the engine is told the era (no spray, no bench, no VAR / legends)');
ok(/noSpray: Boolean\(engine\.retro\)/.test(src('game/setPieces.js')), 'no vanishing spray in 1932 either');

// ---- the gate: open with the queue in the film, shut for the match with the queue inside
{
  ok(src('scene/park1932/park.js').includes('park.userData.gateDoors=gateDoors(park)'), 'the gate has leaves (gateDoors)');
  const pk = src('scene/park1932.js');
  ok(pk.includes('u.gateDoors.visible = Boolean(on)'), 'setMatchMode: the gate shut');
  ok(pk.includes('this.setMatchMode(true);'), 'built shut (a restart, a skipped film: the match state)');
  const g = parkPoint(GATE, 0, FG);
  ok(g[0] < -40 && g[2] > 34, `the gate in the game: behind the stand's end (x ${g[0].toFixed(1)}, z ${g[2].toFixed(1)})`);
}

// ---- the goals of the day: timber
{
  const st = src('scene/stadium.js');
  ok(st.includes('g.setWooden(isParkVenue(this.venue))') && st.includes('function buildWoodenGoalFrame(side)'), 'timber goals in the park (square posts, iron brackets), the white frame of today elsewhere');
  ok(st.includes('for (const m of this.frame || []) m.visible = !on;'), 'the white frame hidden, the nets kept');
}

// ---- the old film reel over the 1932 match (ui/oldFilm.js)
{
  const mn = src('main.js');
  const of = src('ui/oldFilm.js');
  ok(mn.includes('setOldFilm(sc.era === 1932)') && mn.split('setOldFilm(false)').length - 1 >= 3, 'the reel on for 1932 only, off when the match ends');
  ok(['scratches', 'hairs', 'this.burn', 'this.cue', 'dustPerFrame'].every((k) => of.includes(k)), 'flicker, scratches, dust, hairs, a cue mark, a film burn');
  ok(of.includes("audio.bus?.('sfx')") && of.includes('src.loop = true'), "the projector's crackle on the Efekty slider");
  ok(src('ui/oldFilm.css').includes('body.film-on #canvas-container > canvas'), 'the picture faded and warm (the 3D view only, under the HUD)');
}

// ---- the crowd: the game's Klocuch fans (as Reymonta 1979) in the makieta's places
{
  const places = crowdPlaces();
  const by = (k) => places.filter((p) => p.pose === k).length;
  ok(by('sit') > 300 && by('stand') > 200 && by('tree') === 10 && by('peek') === 10 && by('walk') > 30, `the makieta's places: ${['sit', 'stand', 'tree', 'peek', 'walk'].map((k) => k + ' ' + by(k)).join(', ')}`);
  const kit = { hairKeys: ['hair0', 'hair1', 'hair2', 'hair3', 'hair4', 'hair5'], faceCount: 16 };
  const seats = parkSeats(kit);
  ok(seats.length === places.length - by('walk') && seats.fills.length === 0, `${seats.length} fans in the stands and round the rail (the queue walks in the film; no flat fans)`);
  ok(seats.every((s) => s.standing === !(s.pose === 'sit' || s.pose === 'tree')), 'seated on the benches and the branches, on their feet elsewhere');
  ok(seats.every((s) => s.scale > 0.85 && s.scale < 1.75 && Number.isFinite(s.x + s.y + s.z + s.yaw)), 'near the players in size (fan scale)');
  const g = parkPoint(GATE, 0, FG);
  const inside = places.filter((p) => p.group === 'inside').map((p) => parkPoint(p.x, 0, p.z));
  ok(inside.length > 50 && inside.every(([x, , z]) => z < g[2]), `${inside.length} already in by the gate (inside the fence)`);
  const looks = Array.from({ length: 400 }, (_, i) => createParkFanLook(((s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296))(i + 7), kit, i % 10 === 0));
  const hats = looks.filter((l) => l.headgear === 'hat').length / looks.length;
  ok(hats > 0.4 && looks.every((l) => !l.hasRaisedScarf && l.outfit === 6), `hats of the day (${Math.round(hats * 100)} %), coats, no scarves held up`);
  ok(looks.filter((_, i) => i % 10 === 0).every((l) => l.headgear !== 'hat'), 'the boys in caps or bare-headed');
  const cr = src('scene/crowd.js');
  ok(cr.includes("return look.headgear === 'hat';") && src('scene/klocuchFan.js').includes('hat: { geometry: hatGeometry(), pivotY: 0 },'), 'the fan figure has a hat (FanKit part)');
  const st = src('scene/stadium.js');
  ok(st.includes('parkSeats(kit, { ...opts, venue: want })') && st.includes('createLook: createParkFanLook,') && st.includes('isParkVenue(next) && this.parkCrowd ? this.parkCrowd'), 'stadium: a StadiumCrowd of the park on the shared kit, the crowd in force there (goals reach it)');
  ok(!src('scene/park1932/park.js').includes('spectators(park)'), "the makieta's own figures are gone");
  // the queue walks to the gate in the film; its rows repeat only after its own shot
  const qp = parkQueuePlaces();
  const f = { ...qp[0], phase: 0 };
  const a = queueWalkerAt(f, 0);
  const b = queueWalkerAt(f, 2);
  ok(qp.length > 30 && Math.hypot(b.x - g[0], b.z - g[2]) < Math.hypot(a.x - g[0], a.z - g[2]), `${qp.length} in the queue, walking to the gate`);
  const wrap = QUEUE_WALK.cycle / QUEUE_WALK.speed;
  const q = parkShotStart('queue');
  ok(wrap > q + PARK_FILM_1932.find((s) => s.id === 'queue').sec, `the queue's cycle wraps at ${wrap.toFixed(1)} s, after its shot`);
  const fm = src('game/parkFilm1932.js');
  ok(fm.includes('new ParkQueueFans(kit, this.group)') && fm.includes('this.queue?.setVisible(!kick)'), 'the film walks the queue in until the kickoff shot');
  ok(fm.includes('this.world.stadium?.triggerCrowdExcitement?.(1)'), 'the stands rise for the teams coming out');
}

// ---- the ball of its day: brown leather (scene/ballMesh.js)
{
  const bm = src('scene/ballMesh.js');
  ok(bm.includes('function createLeatherBall()') && bm.includes('setLeather(on)') && bm.includes('if (this.leather) wrapper.visible = false;'), 'a brown leather ball in 18 panels with a lace (the modern one hidden, even if it loads later)');
  ok(src('scene/world.js').includes('this.ballVisual?.setLeather?.(isParkVenue(venue))'), 'only in the park (every other venue: the modern ball)');
  ok(src('ui/oldFilm.css').includes('sepia(0.22)'), 'a lighter touch of sepia');
}

// ---- the film before the match
{
  const ids = PARK_FILM_1932.map((s) => s.id);
  ok(MATCH_FILMS.pasy32 === PARK_FILM_1932, 'the 1932 match has its film (comebackFilm.js MATCH_FILMS)');
  ok(['park', 'queue', 'trees', 'fence', 'stand', 'walkout', 'faces', 'captains', 'kickoff'].every((id, i) => ids[i] === id), `the shots: ${ids.join(', ')}`);
  const total = PARK_FILM_1932.reduce((s, x) => s + x.sec, 0);
  ok(total > 25 && total < 40, `${total.toFixed(1)} s (skippable)`);
  ok(PARK_FILM_1932.every((s) => typeof s.kicker() === 'string' && typeof s.pose === 'function'), 'every shot: a caption and a camera');
  // the walkout: every man on his spot and facing the camera before the faces shot
  const walk0 = parkShotStart('walkout') - PARK_WALK.lead;
  const faces0 = parkShotStart('faces');
  let worst = 0;
  let facing = true;
  for (let j = 0; j < 6; j++) {
    for (const side of [1, -1]) {
      const plan = { from: { x: side * PARK_WALK.fileX, z: PARK_WALK.startZ + j * PARK_WALK.gap }, to: { x: side * (PARK_WALK.inner + j * PARK_WALK.spacing), z: PARK_WALK.lineZ } };
      const st = parkWalkerAt(plan, faces0 - walk0);
      worst = Math.max(worst, Math.hypot(st.x - plan.to.x, st.z - plan.to.z));
      if (!st.arrived || Math.abs(Math.cos(st.yaw) + 1) > 0.02) facing = false;
      const mid = parkWalkerAt(plan, 1.0);
      if (!mid.moving) facing = false;
    }
  }
  ok(worst < 0.01 && facing, 'both sixes trot out and stand in line facing the camera before the faces shot');
  ok(PARK_WALK.lineZ > 5.5 && PARK_WALK.startZ > 20.45, 'out of the stand (off the pitch) to a line clear of the centre circle');
  // the faces: the camera passes the six, the name follows (the keeper first, the captain last)
  const faces = [8.2, 6.9, 5.6, 4.3, 3.0, 1.7].map((x, i) => ({ x, kicker: 'K', title: `n${i}` }));
  const shot = PARK_FILM_1932.find((s) => s.id === 'faces');
  const pose = shot.pose({ faces });
  ok(pose.from.l[0] > 7.5 && pose.to.l[0] < 2.0, 'the pass goes from the keeper to the captain');
  ok(shot.caption({ faces }, { x: 8.1 })[1] === 'n0' && shot.caption({ faces }, { x: 1.4 })[1] === 'n5', 'the caption: the name of the face in the middle');
  // the captains: Pasy's captain bows low to Reyman and straightens up, Reyman nods, the referee between them
  const cap = PARK_FILM_1932.find((s) => s.id === 'captains');
  const bow = [0, 0.5, 2.6, 3.2, cap.sec].map((c) => parkMeetPose('blue', c).lean);
  ok(bow[0] < 0.01 && bow[2] > 0.7 && bow[3] > 0.7 && bow[4] < 0.05, `the bow: ${bow.map((x) => x.toFixed(2)).join(' ')}`);
  ok(parkMeetPose('red', 2.8).nod > 0.25 && parkMeetPose('red', cap.sec).nod < 0.02, 'Reyman nods back');
  ok(PARK_MEET.blue.x > 0 && PARK_MEET.red.x < 0 && PARK_MEET.ref.z > 0, "Pasy on the screen's left, Reyman on its right, the referee behind them");
  ok(Math.sin(PARK_MEET.blue.yaw) < -0.9 && Math.sin(PARK_MEET.red.yaw) > 0.9, 'the captains face each other');
  const fm = src('game/parkFilm1932.js');
  ok(fm.includes('v.root.visible = on && (!meet || Boolean(w.meet))'), 'in that shot only the three');
  ok(fm.includes('world.hideMatch = !kick') && fm.includes('this.park?.setMatchMode(kick)'), "the match's figures and the shut gate only from the kickoff shot");
  ok(src('scene/world.js').includes('this.matchGroup.visible = !this.hideMatch'), 'world.syncState lets a film hide the match');
  ok(src('main.js').includes('comebackMatchFilm?.play(sc, config)'), 'main.js plays it with the match config (the squads)');
}

// ---- a real engine: the match plays
{
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: ['red'], onEvent: () => {} });
  engine.startMatch({ redSquad: WISLA_1932.map((p) => ({ ...p, kit })), blueSquad: club.squad.slice(0, 6), difficulty: 'normal', halfDurationSec: 60, retro: 1932 });
  let err = null;
  try {
    for (let i = 0; i < 60 * 40; i++) engine.update(1 / 60);
  } catch (e) {
    err = e;
  }
  ok(!err, `40 s of play without an error${err ? `: ${err.message}` : ''}`);
  const reds = engine.players.filter((p) => p.team === 'red').map((p) => p.data?.surname || p.name || '');
  ok(engine.retro === 1932, 'engine.retro = 1932');
  ok(engine.players.filter((p) => p.team === 'red').length === 6 && engine.players.filter((p) => p.team === 'blue').length === 6, `6 v 6 (${reds.join(', ')})`);
}

// ---- LEGENDA: Reyman the best of everyone at everything (traits.js LEGEND_TUNING)
{
  const rey = WISLA_1932.find((p) => p.slug === 'w32-reyman');
  ok(sc.captain === 'w32-reyman' && src('main.js').includes('captains: capSlot > 0 ? { red: capSlot, blue: null } : null'), 'Reyman wears the armband (the captain of the day)');
  const ce = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: ['red'], onEvent: () => {} });
  const six = WISLA_1932.map((p) => ({ ...p, kit }));
  ce.startMatch({ redSquad: six, blueSquad: club.squad.slice(0, 6), retro: 1932, captains: { red: six.findIndex((p) => p.slug === sc.captain), blue: null } });
  ce.update(1 / 60);
  ok(ce.players.find((p) => p.captain && p.team === 'red')?.data?.slug === 'w32-reyman', 'the engine: the armband on Reyman');
  ok(rey.legendary && !rey.legend && ['pac', 'sho', 'pas', 'def'].every((k) => rey.stats[k] === 99) && WISLA_1932.filter((p) => p.legendary).length === 1, 'Reyman: 99 everywhere, the only legend');
  const L = LEGEND_TUNING;
  ok(L.SPEED_MULT >= 1.15 && L.SHOT_SPEED_MULT > 1.1 && L.SHOT_ERR_MULT < 1 && L.DRAIN_MULT < 0.5 && L.REGEN_MULT > 2, 'faster, harder and cleaner shots, a tank that hardly empties');
  const topAny = PACE_TUNING.SPRINT_BASE + PACE_TUNING.SPRINT_PACE; // (any man at the top pace of the game)
  ok(topAny * L.SPEED_MULT > topAny * 1.15, `his sprint ${(topAny * L.SPEED_MULT).toFixed(1)} m/s, the fastest anyone else: ${topAny.toFixed(1)}`);
  const ms = src('game/matchEngine.js');
  ok(ms.includes('hSpeed *= LEGEND_TUNING.SHOT_SPEED_MULT') && ms.includes('sigma *= LEGEND_TUNING.SHOT_ERR_MULT') && ms.includes('legend: legendOf(data)'), 'the engine: his shot, his aim, the flag on the man');
  const ai = src('game/ai.js');
  ok(ai.includes('(player.legend ? LEGEND_TUNING.SPEED_MULT : 1)') && ai.includes('(player.legend ? LEGEND_TUNING.DRAIN_MULT : 1)') && ai.includes('(player.legend ? LEGEND_TUNING.REGEN_MULT : 1)'), 'ai.js: his pace, his breath');
  // a real match, both sides on the computer: nobody runs as fast as he does, his tank stays fuller
  const engine = new MatchEngine({ inputs: { red: new RemoteInput(), blue: new RemoteInput() }, humanTeams: [], onEvent: () => {} });
  engine.startMatch({ redSquad: WISLA_1932.map((p) => ({ ...p, kit })), blueSquad: club.squad.slice(0, 6), difficulty: 'normal', halfDurationSec: 120, retro: 1932 });
  const top = new Map();
  const low = new Map();
  for (let i = 0; i < 60 * 90; i++) {
    engine.update(1 / 60);
    for (const p of engine.players) {
      // (his own pace on the run: not a slide, a dive, a knock or a kick, nor the short boosts anyone may get, a SUPER
      // ODBIÓR sprint or the doping)
      const running = !p.isGK && !(p.tackleTimer > 0) && !(p.stunTimer > 0) && !(p.diveTimer > 0) && !(p.kickTimer > 0);
      if (running && !(p.superCounterBoost > 0) && !p.dopingBoost) top.set(p, Math.max(top.get(p) || 0, p.speed || 0));
      low.set(p, Math.min(low.get(p) ?? 1, p.stamina ?? 1));
    }
  }
  const me = engine.players.find((p) => p.data?.slug === 'w32-reyman');
  const others = engine.players.filter((p) => p !== me);
  const best = Math.max(...others.filter((p) => !p.isGK).map((p) => top.get(p) || 0));
  ok(me?.legend && top.get(me) > best * 1.03, `90 s: his top speed ${top.get(me).toFixed(1)}, the best of the rest ${best.toFixed(1)}`);
  const field = others.filter((p) => !p.isGK);
  const avgLow = field.reduce((s, p) => s + low.get(p), 0) / field.length;
  ok(low.get(me) > avgLow, `his lowest stamina ${low.get(me).toFixed(2)}, the rest ${avgLow.toFixed(2)} on average`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
