// POWROTY NA REYMONTA, MECZ Z 1932 (comebackMode.js 'pasy32'): the film before the match on the timber ground of
// the Park Gier TS Wisła (scene/park1932.js). The match is set up and waits under it (comebackFilm.js
// ComebackMatchFilm, as Malmö's film before its whole match): the park from above with the gate open, the queue
// going in, the boys up the trees, the onlookers at the knot holes of the fence, the grandstand of hats and
// coats, both sides trotting out of the stand behind the referee, a slow pass along Wisła's six (the name under
// each face), the captains with the referee on the centre spot (Pasy's captain bows to Reyman), then the centre
// spot. Any key / tap / pad button skips it. At the kickoff shot the walkers go, the
// gate is shut and the queue is in (Park1932.setMatchMode), the match's own figures come back.
//
// The figures here are the film's own (world.playerFactory, as the pre-match intro's walkout:
// scene/introCinematic.js): the match's group (players, ball, referee) is hidden until the kickoff shot.
import * as THREE from 'three';
import { t } from '../i18n.js';
import { parkPoint } from '../scene/park1932.js';
import { GATE, FG } from '../scene/park1932/layout.js';
import { dressReferee, pickRefereeData } from '../scene/refereeVisual.js';
import { ParkQueueFans } from '../scene/park1932/queueFans.js';
import { WISLA_1936_XI } from './comebackMode.js';

const P = parkPoint; // makieta metres -> the game's world

/** The walkout: both files out of the stand behind the referee, then a line each side of him facing the camera. */
export const PARK_WALK = Object.freeze({
  lead: 2.0, // s before the walkout shot they set off (the end of the stand shot sees them come out)
  speed: 3.4, // a trot, as the old films have them
  startZ: 22.5, // just off the touchline on the stand's side (the track)
  fileX: 1.0,
  gap: 1.3, // between the men of a file
  lineZ: 8, // the line (between the centre circle and the stand)
  inner: 1.7, // the captains' distance from the referee
  spacing: 1.3,
  turn: 0.5, // s to face the camera once there
});

/** The captains' shot: the referee between the two captains on the centre spot, the grandstand behind them. */
export const PARK_MEET = Object.freeze({
  ref: { x: 0, z: 1.0, yaw: Math.PI }, // facing the camera
  blue: { x: 1.3, z: 0, yaw: Math.atan2(-1, -0.3) }, // Pasy's captain (the screen's left), turned to Reyman
  red: { x: -1.3, z: 0, yaw: Math.atan2(1, -0.3) }, // Reyman
});

const ease = (x) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/**
 * The bow (pure: the test runs it). c: s into the captains' shot. lean: the body forward from the waist, nod: the
 * head down, look: the head turned (+ = to the figure's left). Pasy's captain bows low and holds it, Reyman nods
 * back, the referee looks from the bow to Reyman.
 */
export function parkMeetPose(role, c) {
  if (role === 'blue') {
    const b = ease((c - 1.0) / 1.4) - ease((c - 3.5) / 1.2);
    return { lean: 0.8 * b, nod: 0.22 * b, look: 0 };
  }
  if (role === 'red') {
    const n = ease((c - 1.8) / 0.8) - ease((c - 3.2) / 0.9);
    return { lean: 0.04, nod: 0.32 * n, look: 0 };
  }
  return { lean: 0, nod: 0.1, look: -0.42 * (1 - 2 * ease((c - 2.7) / 0.8)) };
}

const POS_KICKER = {
  Bramkarze: () => t('BRAMKARZ'),
  Obrońcy: () => t('OBROŃCA'),
  Pomocnicy: () => t('POMOCNIK'),
  Napastnicy: () => t('NAPASTNIK'),
};
const cap = (s) => (s ? s[0] + s.slice(1).toLocaleLowerCase('pl') : '');
const fullName = (p) => [p?.firstName, cap(p?.surname || '')].filter(Boolean).join(' ') || p?.display || '';

/** The line from the referee outwards: the captain first, the keeper at the far end. */
function lineOrder(squad, captainSlug) {
  const six = squad.filter(Boolean);
  const gk = six.find((p) => p.pos === 'Bramkarze' || p.isGK) || null;
  const capt = six.find((p) => p !== gk && String(p.slug || '').toLowerCase() === captainSlug) || six.filter((p) => p !== gk).at(-1) || null;
  const rest = six.filter((p) => p !== gk && p !== capt).reverse();
  return [capt, ...rest, gk].filter(Boolean);
}

/**
 * The shots (comebackFilm.js format: sec, kicker, title, pose(ctx) -> { from, to }; caption(ctx, look): a
 * caption that follows the camera). Game metres; P(...) for the park's own places.
 */
export const PARK_FILM_1932 = Object.freeze([
  {
    id: 'park',
    sec: 4.2,
    dof: 0.15,
    kicker: () => t('KRAKÓW · 12 CZERWCA 1932'),
    title: () => t('Park Gier TS Wisła'),
    // from high over the park outside the gate, a slow crane over the queue to the grandstand
    pose: () => ({
      from: { p: P(54, 30, -66), l: P(12, 0, -10), fov: 50 },
      to: { p: P(42, 23, -60), l: P(6, 0, -8), fov: 46 },
    }),
  },
  {
    id: 'queue',
    sec: 3.6,
    dof: 0.35,
    kicker: () => t('PRZED BRAMĄ'),
    title: () => t('Kolejka na derby'),
    // low beside the queue, a push towards the open gate and its sign
    pose: () => ({
      from: { p: P(GATE + 8.2, 2.7, FG - 19), l: P(GATE - 0.5, 2.6, FG - 1), fov: 42 },
      to: { p: P(GATE + 7.2, 2.9, FG - 11), l: P(GATE - 0.5, 3.3, FG), fov: 40 },
    }),
  },
  {
    id: 'trees',
    sec: 3.0,
    dof: 0.35,
    kicker: () => t('BEZ BILETU'),
    title: () => t('Najlepsze miejsca są na drzewach'),
    // from the grass by the corner, up at the boys on the branches (crowd.js climbers [40.7, 23.2])
    pose: () => ({
      from: { p: P(34.4, 2.5, 15.4), l: P(40.7, 4.2, 22.2), fov: 36 },
      to: { p: P(35.6, 2.9, 16.8), l: P(40.7, 4.5, 22.2), fov: 31 },
    }),
  },
  {
    id: 'fence',
    sec: 3.0,
    dof: 0.4,
    kicker: () => t('SĘK W DESCE'),
    title: () => t('Przez płot też widać'),
    // outside, along the plank fence: the two onlookers pressed to their knot holes (crowd.js peepers at FF)
    pose: () => ({
      from: { p: P(-6.8, 1.6, 34.5), l: P(-12.4, 1.3, 33.5), fov: 32 },
      to: { p: P(-8.2, 1.5, 34.3), l: P(-12.4, 1.35, 33.5), fov: 28 },
    }),
  },
  {
    id: 'stand',
    sec: 3.4,
    dof: 0.3,
    kicker: () => t('TRYBUNA · GODZ. 17:30'),
    title: () => t('Kapelusze, płaszcze i pełne ławki'),
    // from the pitch, a long lens along the grandstand (the two sides come out of it at the end)
    pose: () => ({
      from: { p: [-18, 3.2, 12], l: [-12, 5, 38], fov: 32 },
      to: { p: [6, 3.4, 12], l: [12, 5, 38], fov: 32 },
    }),
  },
  {
    id: 'walkout',
    sec: 5.5,
    dof: 0.3,
    kicker: () => t('I LIGA · 7. KOLEJKA'),
    title: () => t('Wychodzą Wisła i Pasy'),
    // from the pitch, the two files trotting at the camera from the stand, which backs off as they fan out
    pose: () => ({
      from: { p: [5, 1.4, -3], l: [0, 1.7, 16], fov: 44 },
      to: { p: [1, 2.0, -5], l: [0, 1.4, 8], fov: 46 },
    }),
  },
  {
    id: 'faces',
    sec: 6.6,
    dof: 0.6,
    kicker: () => 'WISŁA KRAKÓW',
    title: () => '',
    // a slow pass along Wisła's six, from the keeper to the captain (the name follows the face in the middle)
    pose: ({ faces }) => {
      const a = faces?.[0]?.x ?? 8;
      const b = faces?.at(-1)?.x ?? 1.7;
      const z = PARK_WALK.lineZ - 5.4;
      const d = Math.sign(b - a) || -1;
      return {
        from: { p: [a - d * 0.6, 2.2, z], l: [a + d * 0.3, 1.6, PARK_WALK.lineZ], fov: 30 },
        to: { p: [b + d * 0.2, 2.2, z], l: [b + d * 0.6, 1.6, PARK_WALK.lineZ], fov: 30 },
      };
    },
    caption: ({ faces }, look) => {
      let best = null;
      for (const f of faces || []) if (!best || Math.abs(f.x - look.x) < Math.abs(best.x - look.x)) best = f;
      return best ? [best.kicker, best.title] : null;
    },
  },
  {
    id: 'captains',
    sec: 5.2,
    dof: 0.5,
    kicker: () => t('KAPITANOWIE I SĘDZIA'),
    title: () => t('Losowanie przed meczem'),
    // close on the three at the centre spot, the grandstand behind: a slow push in through the bow
    pose: () => ({
      from: { p: [1.6, 1.75, -7.6], l: [0.75, 1.15, 0.4], fov: 30 },
      to: { p: [1.2, 1.6, -6.5], l: [0.7, 1.1, 0.4], fov: 29 },
    }),
  },
  {
    id: 'kickoff',
    sec: 3.0,
    dof: 0.8,
    kicker: () => t('ŚRODEK BOISKA'),
    title: () => t('Wtedy było 2:2. A dziś?'),
    // low behind the ball on the centre spot (the match's own figures again), the goal Wisła attack beyond it
    pose: ({ goal: u }) => {
      const sx = -u.z;
      const sz = u.x;
      return {
        from: { p: [-u.x * 9 + sx * 4, 2.4, -u.z * 9 + sz * 4], l: [u.x * 6, 0.8, u.z * 6], fov: 40 },
        to: { p: [-u.x * 5.5 + sx * 1.6, 1.3, -u.z * 5.5 + sz * 1.6], l: [u.x * 4, 0.7, u.z * 4], fov: 34 },
      };
    },
  },
]);

// The jubilee film shares the park's walkout and portrait shots. Leave the centre
// of the wide shot free for the new stand, then move in on its lettering and box.
const parkShot = (id) => PARK_FILM_1932.find((s) => s.id === id);
export const PARK_FILM_1936 = Object.freeze([
  {
    ...parkShot('park'),
    kicker: () => t('KRAKÓW · 24 MAJA 1936'),
    title: () => t('Wisła – Blues Londyn'),
  },
  {
    ...parkShot('queue'),
    kicker: () => t('30-LECIE TS WISŁA'),
    title: () => t('Przed bramą stadionu'),
  },
  {
    id: 'rail',
    sec: 3.2,
    dof: 0.12,
    kicker: () => t('KRAKÓW · 24 MAJA 1936'),
    title: () => t('Dziesięć tysięcy widzów'),
    // From the corner, along the standing crowd towards the far goal.
    pose: () => ({
      from: { p: P(-30, 5.9, 10), l: P(-9, 0.8, 29), fov: 40 },
      to: { p: P(-20, 4.1, 16), l: P(12, 0.5, 28), fov: 36 },
    }),
  },
  {
    ...parkShot('trees'),
    id: 'lineup',
    sec: 6.5,
    kicker: () => t('WISŁA · WYJŚCIOWA JEDENASTKA'),
    title: () => [[0, 1], [1, 3], [3, 6], [6, 9], [9, 11]].map(([a, b]) => WISLA_1936_XI.slice(a, b).join('  ·  ')).join('\n'),
  },
  {
    id: 'panorama',
    sec: 4.7,
    dof: 0.1,
    kicker: () => t('PO HURAGANIE Z 1935 ROKU'),
    title: () => t('Nowa trybuna Wisły'),
    pose: () => ({
      from: { p: P(-7, 2.4, 24), l: P(0, 1.8, -31), fov: 41 },
      to: { p: P(0, 2.7, 21), l: P(0, 2, -31), fov: 39 },
    }),
  },
  {
    id: 'stand',
    sec: 3.8,
    dof: 0.12,
    kicker: () => t('TRYBUNA · GODZ. 17:30'),
    title: () => t('Loża honorowa'),
    pose: () => ({
      from: { p: P(14, 2.4, -6), l: P(2, 5.8, -31), fov: 39 },
      to: { p: P(5, 2.9, -8), l: P(0, 5.8, -31), fov: 38 },
    }),
  },
  {
    id: 'tunnel',
    sec: 3.6,
    dof: 0.1,
    // Let the printed dates above the entrance speak for themselves.
    kicker: () => '',
    title: () => '',
    pose: () => ({
      from: { p: [0.8, 1.3, 22], l: [0, 2.85, 38], fov: 24 },
      to: { p: [-1, 1.5, 9], l: [0, 2.3, 31], fov: 32 },
    }),
  },
  {
    ...parkShot('walkout'),
    kicker: () => t('MECZ JUBILEUSZOWY'),
    title: () => t('Wychodzą Wisła i Blues Londyn'),
  },
  parkShot('faces'),
  { ...parkShot('captains'), title: () => t('Kapitan Wisły · Jan Kotlarczyk') },
  {
    ...parkShot('kickoff'),
    kicker: () => t('45′ · ANTONI ŁYKO Z KARNEGO'),
    title: () => t('Wtedy było 1:0. A dziś?'),
  },
]);

/** Start (s) of a shot of the film. */
export function parkShotStart(id, shots = PARK_FILM_1932) {
  let t0 = 0;
  for (const s of shots) {
    if (s.id === id) return t0;
    t0 += s.sec;
  }
  return null;
}

/** Where a walker is at tw seconds after setting off (pure: the test runs it). */
export function parkWalkerAt(w, tw, out = {}) {
  // 1936: stay in file until clear of the tunnel and its flanking rails.
  const exit = w.exitZ ?? w.from.z;
  const speed = w.speed ?? PARK_WALK.speed;
  const run = (w.from.z - exit) / speed;
  if (tw < run) {
    out.x = w.from.x;
    out.z = w.from.z - Math.max(0, tw) * speed;
    out.moving = tw > 0;
    out.yaw = Math.PI;
    out.arrived = false;
    return out;
  }
  tw -= run;
  const dx = w.to.x - w.from.x;
  const dz = w.to.z - exit;
  const dist = Math.hypot(dx, dz) || 1;
  const d = Math.min(dist, Math.max(0, tw) * speed);
  out.x = w.from.x + (dx / dist) * d;
  out.z = exit + (dz / dist) * d;
  out.moving = tw > 0 && d < dist;
  const walkYaw = Math.atan2(dx, dz); // ('z_forward': yaw 0 looks down +z)
  const arrivedAt = dist / speed;
  const k = tw <= arrivedAt ? 0 : Math.min(1, (tw - arrivedAt) / PARK_WALK.turn);
  let turn = Math.PI - walkYaw; // to face the camera (-z)
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  out.yaw = walkYaw + turn * k * k * (3 - 2 * k);
  out.arrived = tw >= arrivedAt;
  return out;
}

/** The film's own scene: the park in its before-the-match state, the walkout's figures. */
export class ParkFilmStage1932 {
  constructor({ world, config, roster = [], captain = 'w32-reyman', shots = PARK_FILM_1932 }) {
    this.world = world;
    this.park = world.stadium?.parkGround || null;
    this.park?.setMatchMode(false); // the gate open, the queue going in
    this.group = new THREE.Group();
    this.group.name = 'ParkFilm1932';
    world.scene.add(this.group);
    // the queue walking in at the gate: the crowd's Klocuch fans (queueFans.js), until the kickoff shot
    this.queue = null;
    try {
      const kit = world.stadium?.crowd?.kit;
      if (kit) this.queue = new ParkQueueFans(kit, this.group);
    } catch (err) {
      console.warn('[ParkFilm1932] the queue is unavailable:', err);
    }
    this._cheered = false;
    const tunnel = parkShotStart('tunnel', shots);
    this.walk0 = tunnel ?? parkShotStart('walkout', shots) - PARK_WALK.lead;
    this.kick0 = parkShotStart('kickoff', shots);
    this.meet0 = parkShotStart('captains', shots);
    this.walkers = [];
    this.faces = [];
    this._st = {};
    this._matchShown = null;
    const factory = world.playerFactory;
    if (!factory?.ready) return;
    const red = Array.isArray(config?.redSquad) ? config.redSquad : [];
    const blue = Array.isArray(config?.blueSquad) ? config.blueSquad : [];
    const W = PARK_WALK;
    const startZ = tunnel === null ? W.startZ : 35.2;
    const route = tunnel === null ? {} : { exitZ: 32, speed: 4.15 };
    // Wisła on the screen's left of the referee (x > 0: the match camera looks down +z), Pasy on its right
    const sides = [
      { team: 'red', squad: red, side: 1, order: lineOrder(red, captain) },
      { team: 'blue', squad: blue, side: -1, order: lineOrder(blue, '') },
    ];
    try {
      const ref = pickRefereeData(roster, red, blue);
      const v = factory.createPlayerVisual({ id: 'park32_ref', team: 'red', slot: 3, isGK: false, playerData: ref });
      dressReferee(v, ref?.refereeKit);
      this._add(v, { ...route, from: { x: 0, z: startZ - 1.6 }, to: { x: 0, z: W.lineZ } }, 'ref');
      for (const { team, squad, side, order } of sides) {
        order.forEach((p, j) => {
          const v2 = factory.createPlayerVisual({
            id: `park32_${team}_${j}`,
            team,
            slot: Math.max(0, squad.indexOf(p)),
            isGK: p.pos === 'Bramkarze' || Boolean(p.isGK),
            playerData: p,
          });
          const x = side * (W.inner + j * W.spacing);
          this._add(v2, { ...route, from: { x: side * W.fileX, z: startZ + j * W.gap }, to: { x, z: W.lineZ } }, j === 0 ? team : null);
          if (team === 'red') {
            const role = String(p.slug || '').toLowerCase() === captain ? t('KAPITAN') : (POS_KICKER[p.pos] || (() => ''))();
            this.faces.push({ x, kicker: `WISŁA · ${role}`, title: fullName(p) });
          }
        });
      }
      this.faces.reverse(); // the pass goes from the keeper to the captain
    } catch (err) {
      console.warn('[ParkFilm1932] the walkout is unavailable:', err);
    }
  }

  _add(visual, plan, meet = null) {
    visual.root.visible = false;
    this.group.add(visual.root);
    const w = {
      visual,
      plan,
      meet, // 'ref' | 'red' | 'blue': in the captains' shot (the rest are out of it)
      pose: null,
      state: { id: visual.id, pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false },
    };
    // (playerMesh.js poseOverride: runs after the idle pose of the frame)
    w.poseFn = (v) => {
      const p = w.pose;
      if (!p || !v.nodes?.torso) return;
      v.nodes.torso.rotation.x = p.lean;
      v.nodes.head.rotation.x = p.nod;
      v.nodes.head.rotation.y += p.look;
    };
    this.walkers.push(w);
  }

  ctx() {
    return { faces: this.faces };
  }

  /** Each frame of the film (t: its clock). */
  update(t, step) {
    const kick = t >= this.kick0;
    this.queue?.setVisible(!kick);
    this.queue?.update(t); // (the queue shuffles on to the gate)
    // the stands rise for the teams coming out (and once more as they line up)
    if (!kick && t >= this.walk0 && t < this.meet0) {
      if (!this._cheered || t - this._cheered > 1.4) {
        this.world.stadium?.triggerCrowdExcitement?.(1);
        this._cheered = t;
      }
    }
    // the match's own figures (and its ball, referee) only from the kickoff shot; the gate shut then
    const world = this.world;
    if (this._matchShown !== kick) {
      this._matchShown = kick;
      world.hideMatch = !kick; // (world.syncState shows the match's group unless a film hides it)
      if (world.matchGroup) world.matchGroup.visible = kick && !world.draftMode;
      this.park?.setMatchMode(kick);
    }
    const on = !kick && t >= this.walk0;
    const meet = on && t >= this.meet0; // the captains' shot: only the three
    const tw = t - this.walk0;
    for (const w of this.walkers) {
      const v = w.visual;
      v.root.visible = on && (!meet || Boolean(w.meet));
      if (!v.root.visible) continue;
      const s = w.state;
      if (meet) {
        const m = PARK_MEET[w.meet];
        s.pos.x = m.x;
        s.pos.z = m.z;
        s.yaw = m.yaw;
        s.speed = 0;
        s.animState = 'idle';
        w.pose = parkMeetPose(w.meet, t - this.meet0);
        v.poseOverride = w.poseFn;
      } else {
        const st = parkWalkerAt(w.plan, tw, this._st);
        s.pos.x = st.x;
        s.pos.z = st.z;
        s.yaw = st.yaw;
        s.speed = st.moving ? w.plan.speed ?? PARK_WALK.speed : 0;
        s.animState = st.moving ? 'run' : 'idle';
        if (v.poseOverride === w.poseFn) v.poseOverride = null;
      }
      v.sync(s, step, { elapsed: t, yawConvention: 'z_forward' });
      for (const key of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) {
        if (v[key]) v[key].visible = false;
      }
    }
  }

  dispose() {
    for (const w of this.walkers) {
      if (w.visual.poseOverride === w.poseFn) w.visual.poseOverride = null;
      w.visual.root.parent?.remove(w.visual.root);
      w.visual.dispose?.();
    }
    this.walkers = [];
    this.queue?.dispose();
    this.queue = null;
    this.group.removeFromParent();
    this.park?.setMatchMode(true);
    this.world.hideMatch = false;
    if (this.world.matchGroup) this.world.matchGroup.visible = !this.world.draftMode;
  }
}

