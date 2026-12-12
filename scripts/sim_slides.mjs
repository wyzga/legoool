// Slide-tackle outcomes: sim_fouls.mjs (full matches, a scripted "human" on red against the AI on blue) plus a
// tally of every slide: won (tackle or pass cut out), foul, foul with PRZYWILEJ KORZYŚCI, ridden (the carrier
// skips it / the slider stumbles), whiffed (no contact within 50 ticks), split by who slid (the human, the AI)
// and where from relative to the carrier's run (front / side / behind). Style 'slider' slides a lot.
//
//   node scripts/sim_slides.mjs [matches=30] [seed=1] [difficulties=easy,normal,hard] [halfSec=120] [style=slider]
import { MatchEngine } from '../src/game/matchEngine.js';
import {
  RemoteInput,
  HOLD_SPRINT,
  HOLD_SHOOT,
  EDGE_SHOOT_PRESS,
  EDGE_SHOOT_RELEASE,
  EDGE_PASS_PRESS,
  EDGE_LOB_PRESS,
} from '../src/game/remoteInput.js';
import { PITCH, PRESS_TUNING } from '../src/game/constants.js';
import * as ai from '../src/game/ai.js';

// in or just outside blue's penalty area (the AI defends harder there); older code: the same box, 4 m around it
const inBoxZone =
  ai.inOwnBoxZone ||
  ((team, pos) => Math.abs(pos.x - engineRef.ownGoalX(team)) <= PITCH.PENALTY_DEPTH + 4 && Math.abs(pos.z) <= PITCH.PENALTY_HALF_WIDTH + 4);
let engineRef = null;

const MATCHES = Number(process.argv[2]) || 30;
const SEED = Number(process.argv[3]) || 1;
const DIFFS = (process.argv[4] || 'easy,normal,hard').split(',');
const HALF_SEC = Number(process.argv[5]) || 120;
const STYLE = process.argv[6] || 'slider';
const VERBOSE = process.argv.includes('--fouls'); // one line per AI foul

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STYLES = {
  //         sprint jog  still cut  pass   (weights of the next thing he does on the ball)
  mixed: { w: [0.42, 0.16, 0.1, 0.14, 0.18], dodge: 0.55, press: 0.5, slide: 0.08 },
  dribbler: { w: [0.45, 0.2, 0.16, 0.16, 0.03], dodge: 0.7, press: 0.5, slide: 0.08 },
  passer: { w: [0.25, 0.15, 0.05, 0.1, 0.45], dodge: 0.4, press: 0.5, slide: 0.08 },
  slider: { w: [0.42, 0.16, 0.1, 0.14, 0.18], dodge: 0.55, press: 0.15, slide: 0.75 },
  idle: null,
};

/** The scripted human: writes one input packet per tick for red's controlled player. */
class Bot {
  constructor(rng, style) {
    this.rng = rng;
    this.style = STYLES[style] === undefined ? STYLES.mixed : STYLES[style];
    this.mode = null;
    this.modeT = 0;
    this.dir = { x: 1, z: 0 };
    this.laneZ = 0;
    this.react = 0;
    this.shotHold = 0; // > 0: shoot held this long more, then released
    this.spWait = null;
    this.tackleThink = 0;
    this.switchThink = 0;
    this.gkT = 0;
  }

  rnd(a, b) {
    return a + this.rng() * (b - a);
  }

  pickMode(me, goalX) {
    const w = this.style.w;
    let r = this.rng() * w.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < w.length - 1 && r >= w[i]) r -= w[i++];
    this.mode = ['sprint', 'jog', 'still', 'cut', 'pass'][i];
    const fwd = Math.sign(goalX - me.pos.x) || 1;
    if (this.mode === 'sprint' || this.mode === 'jog') {
      this.modeT = this.rnd(0.7, 2.2);
      this.laneZ = Math.max(-13, Math.min(13, me.pos.z + this.rnd(-7, 7)));
    } else if (this.mode === 'still') {
      this.modeT = this.rnd(0.8, 2.6);
    } else if (this.mode === 'cut') {
      this.modeT = this.rnd(0.45, 1.0);
      const a = this.rnd(1.2, 2.6) * (this.rng() < 0.5 ? -1 : 1); // sideways .. back
      this.dir = { x: Math.cos(a) * fwd, z: Math.sin(a) };
    } else {
      this.modeT = 0.12;
      const a = this.rnd(-1.1, 1.1);
      this.dir = { x: Math.cos(a) * fwd, z: Math.sin(a) };
    }
  }

  step(engine, input, dt) {
    const pkt = { mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 };
    const move = (x, z, sprint) => {
      const l = Math.hypot(x, z);
      if (l < 1e-4) return;
      pkt.mx = x / l;
      pkt.mz = z / l;
      pkt.mag = 1;
      if (sprint) pkt.hold |= HOLD_SPRINT;
    };
    if (!this.style) return input.applyPacket(pkt);

    const ball = engine.ball;
    const me = engine.players.find((p) => p.id === engine.controlledIds.red);
    const goalX = engine.oppGoalX('red');
    const fwd = Math.sign(goalX) || 1;

    if (engine.phase === 'kickoff') {
      if (engine.kickoffTeam === 'red' && engine._kickoffElapsed > 0.6) pkt.edge |= EDGE_PASS_PRESS;
      return input.applyPacket(pkt);
    }

    if (engine.phase === 'set_piece') {
      const sp = engine.setPiece;
      this.mode = null;
      if (this.shotHold > 0) {
        this.shotHold -= dt;
        if (this.shotHold > 0) pkt.hold |= HOLD_SHOOT;
        else pkt.edge |= EDGE_SHOOT_RELEASE;
        return input.applyPacket(pkt);
      }
      if (!sp || sp.team !== 'red' || !sp.ready || sp.runup || sp.routine) {
        this.spWait = null;
        return input.applyPacket(pkt);
      }
      if (this.spWait == null) this.spWait = this.rnd(0.4, 1.3);
      this.spWait -= dt;
      if (this.spWait <= 0) {
        this.spWait = null;
        if (sp.type === 'penalty' || sp.type === 'free_kick') {
          pkt.edge |= EDGE_SHOOT_PRESS;
          pkt.hold |= HOLD_SHOOT;
          this.shotHold = this.rnd(0.45, 0.8);
        } else {
          pkt.edge |= EDGE_PASS_PRESS;
        }
      }
      return input.applyPacket(pkt);
    }
    this.spWait = null;

    if (engine.phase !== 'playing' || !me) return input.applyPacket(pkt);
    const owner = ball.ownerId ? engine.players.find((p) => p.id === ball.ownerId) : null;

    // --- on the ball ---
    if (me.hasBall) {
      if (me.isGK) {
        this.gkT += dt;
        move(fwd, 0, false);
        if (this.gkT > 0.7) {
          pkt.edge |= EDGE_PASS_PRESS;
          this.gkT = 0;
        }
        return input.applyPacket(pkt);
      }
      this.gkT = 0;
      const dGoal = Math.hypot(goalX - me.pos.x, me.pos.z);
      // shooting
      if (this.shotHold > 0) {
        this.shotHold -= dt;
        move(goalX - me.pos.x, -me.pos.z * 0.6, false);
        if (this.shotHold > 0) pkt.hold |= HOLD_SHOOT;
        else pkt.edge |= EDGE_SHOOT_RELEASE;
        return input.applyPacket(pkt);
      }
      if (dGoal < 15 && Math.abs(me.pos.z) < 10 && this.rng() < dt * (dGoal < 9 ? 6 : 1.6)) {
        pkt.edge |= EDGE_SHOOT_PRESS;
        pkt.hold |= HOLD_SHOOT;
        this.shotHold = this.rnd(0.22, 0.5);
        move(goalX - me.pos.x, -me.pos.z * 0.6, false);
        this.mode = null;
        return input.applyPacket(pkt);
      }

      this.modeT -= dt;
      if (!this.mode || this.modeT <= 0) this.pickMode(me, goalX);

      // a defender right in front: after a human's reaction time, cut away from him / release it / carry on
      this.react -= dt;
      if (this.react <= 0 && this.mode !== 'cut' && this.mode !== 'pass') {
        let near = null;
        let nd = 3.0;
        for (const o of engine.players) {
          if (o.team === 'red' || o.isGK) continue;
          const d = Math.hypot(o.pos.x - me.pos.x, o.pos.z - me.pos.z);
          if (d < nd) {
            nd = d;
            near = o;
          }
        }
        if (near) {
          this.react = this.rnd(0.25, 0.45);
          const r = this.rng();
          if (r < this.style.dodge) {
            const ox = near.pos.x - me.pos.x;
            const oz = near.pos.z - me.pos.z;
            const side = (this.rng() < 0.5 ? -1 : 1) * (Math.abs(me.pos.z) > 14 ? -Math.sign(me.pos.z) * Math.sign(ox * fwd || 1) : 1);
            // perpendicular to the defender, leaning forward
            this.dir = { x: -oz * side * 0.8 + fwd * 0.5, z: ox * side * 0.8 };
            this.mode = 'cut';
            this.modeT = this.rnd(0.4, 0.8);
          } else if (r < this.style.dodge + 0.25 * (this.style.w[4] > 0.1 ? 1 : 0.3)) {
            const a = this.rnd(-1.3, 1.3);
            this.dir = { x: Math.cos(a) * fwd, z: Math.sin(a) };
            this.mode = 'pass';
            this.modeT = 0.1;
          }
        }
      }

      if (this.mode === 'sprint' || this.mode === 'jog') {
        // towards the goal along his lane; near the byline come inside
        const tx = goalX - fwd * 6;
        let tz = this.laneZ;
        if (Math.abs(goalX - me.pos.x) < 12) tz = this.laneZ * 0.3;
        let dx = tx - me.pos.x;
        let dz = (tz - me.pos.z) * 0.6;
        if (Math.abs(dx) < 3) dx = fwd * 0.2;
        move(dx, dz, this.mode === 'sprint');
      } else if (this.mode === 'cut') {
        let { x, z } = this.dir;
        if (Math.abs(me.pos.z) > PITCH.HALF_WIDTH - 2.5 && Math.sign(z) === Math.sign(me.pos.z)) z = -z;
        if (Math.abs(me.pos.x) > PITCH.HALF_LENGTH - 2.5 && Math.sign(x) === Math.sign(me.pos.x)) x = -x;
        move(x, z, this.rng() < 0.5);
      } else if (this.mode === 'pass') {
        move(this.dir.x, this.dir.z, false);
        pkt.edge |= EDGE_PASS_PRESS;
        this.mode = null;
      }
      // 'still': no stick at all (he stands on the ball)
      return input.applyPacket(pkt);
    }
    this.shotHold = 0;
    this.mode = null;

    // --- a pass is on its way to me: the receiver assist runs him ---
    if (!owner && ball.passTargetId === me.id && ball.lastTouchTeam === 'red') {
      pkt.hold |= HOLD_SPRINT;
      return input.applyPacket(pkt);
    }

    const dBall = Math.hypot(ball.pos.x - me.pos.x, ball.pos.z - me.pos.z);
    // --- team-mate on the ball: run upfield ---
    if (owner && owner.team === 'red') {
      move(fwd, (owner.pos.z > me.pos.z ? -1 : 1) * 0.2, false);
      return input.applyPacket(pkt);
    }

    // far from the ball: take the nearest man (pass = switch when defending)
    this.switchThink -= dt;
    if (dBall > 9 && this.switchThink <= 0) {
      this.switchThink = 0.8;
      pkt.edge |= EDGE_PASS_PRESS;
      return input.applyPacket(pkt);
    }

    // --- loose ball: go and get it ---
    if (!owner) {
      move(ball.pos.x + ball.vel.x * 0.25 - me.pos.x, ball.pos.z + ball.vel.z * 0.25 - me.pos.z, true);
      return input.applyPacket(pkt);
    }

    // --- rival on the ball: close him down, tackle now and then ---
    if (owner.isGK) {
      move(owner.pos.x - fwd * 9 - me.pos.x, -me.pos.z, false);
      return input.applyPacket(pkt);
    }
    move(ball.pos.x + owner.vel.x * 0.2 - me.pos.x, ball.pos.z + owner.vel.z * 0.2 - me.pos.z, dBall > 3.5);
    this.tackleThink -= dt;
    if (this.tackleThink <= 0 && !(me.tackleCooldown > 0) && !(me.stunTimer > 0)) {
      if (dBall < 1.9) {
        this.tackleThink = this.rnd(0.2, 0.4);
        if (this.rng() < this.style.press) pkt.edge |= EDGE_SHOOT_PRESS;
      } else if (dBall > 2.2 && dBall < 3.3) {
        this.tackleThink = this.rnd(0.3, 0.6);
        if (this.rng() < this.style.slide) pkt.edge |= EDGE_LOB_PRESS;
      }
    }
    return input.applyPacket(pkt);
  }
}

const SL = {}; // diff|who|geom -> {n, win, foul, adv, fail, whiff}
globalThis.__SL = SL;
const COS_LUNGE = Math.cos((PRESS_TUNING.LUNGE_MAX_ANGLE_DEG * Math.PI) / 180);

function runMatch(diff, seed) {
  Math.random = mulberry(seed);
  const bot = new Bot(mulberry(seed ^ 0x9e3779b9), STYLE);
  const input = new RemoteInput();
  const m = {
    aiFouls: 0,
    humanSideFouls: 0, // all red fouls
    humanOwnFouls: 0, // ...by the controlled player
    aiFoulsOnControlled: 0,
    aiPens: 0,
    aiBoxFouls: 0, // AI fouls in / around its own penalty area
    cards: { red: { yellow: 0, red: 0 }, blue: { yellow: 0, red: 0 } },
    advantages: 0, // PRZYWILEJ KORZYŚCI: played on / brought back
    advPlayed: 0,
    advBack: 0,
    aiLunges: 0,
    aiBoxLunges: 0,
    aiBoxWins: 0, // tackles won in / around its own penalty area
    boxSec: 0, // live seconds a red player had the ball there
    aiLungeKinds: {},
    aiWins: { poke: 0, slide: 0, body: 0, intercept: 0 },
    redWins: 0,
    foulCauses: {},
    foulTimes: [], // live-play seconds of every foul (both teams)
    aiFoulTimes: [],
    whistles: 0, // every stop in play: fouls, ball out, goals
    liveSec: 0,
    realSec: 0,
    redPossSec: 0,
    ctrlBallSec: 0,
    score: null,
    shots: null,
  };
  const lastLunge = new Map();
  let tick = 0;
  let engine = null;
  const open = new Map();
  const slKey = (o) => `${diff}|${o.who}|${o.geom}`;
  const close = (id, outcome) => {
    const o = open.get(id);
    if (!o) return;
    open.delete(id);
    for (const k of [slKey(o), `${diff}|${o.who}|ALL`]) {
      const r = (SL[k] ||= { n: 0, win: 0, foul: 0, adv: 0, fail: 0, whiff: 0 });
      r.n++;
      r[outcome]++;
    }
  };
  const onEvent = (e) => {
    if (e.shootout) return;
    if (e.type === 'tackle' && !e.success && e.slide) {
      const p = engine.players.find((q) => q.id === e.playerId);
      const owner = engine.ball.ownerId ? engine.players.find((q) => q.id === engine.ball.ownerId) : null;
      let geom = 'loose';
      if (owner && p && owner.team !== p.team) {
        const sp = Math.hypot(owner.vel.x, owner.vel.z);
        const fx = sp > 1.5 ? owner.vel.x / sp : Math.sin(owner.yaw);
        const fz = sp > 1.5 ? owner.vel.z / sp : Math.cos(owner.yaw);
        const tx = p.pos.x - owner.pos.x, tz = p.pos.z - owner.pos.z;
        const c = (tx * fx + tz * fz) / (Math.hypot(tx, tz) || 1);
        geom = c > 0.5 ? 'front' : c < -0.5 ? 'behind' : 'side';
      }
      const who = e.team === 'red' ? (e.playerId === engine.controlledIds.red ? 'human' : 'red-ai') : 'blue-ai';
      if (open.has(e.playerId)) close(e.playerId, open.get(e.playerId).out || 'whiff');
      open.set(e.playerId, { who, geom, tick, out: null });
    } else if (open.has(e.playerId)) {
      const o = open.get(e.playerId);
      if (e.type === 'tackle' && e.success) close(e.playerId, 'win');
      else if (e.type === 'interception') close(e.playerId, 'win');
      else if (e.type === 'foul' && !e.advantageBack) close(e.playerId, 'foul');
      else if (e.type === 'advantage') close(e.playerId, 'adv');
      else if (e.type === 'tackle_fail') o.out = 'fail';
    }
    // PRZYWILEJ KORZYŚCI (fouls.js): 'advantage' is the foul with play going on, its 'advantage_end' the outcome;
    // a foul brought back after it is a whistle, not a second foul
    if (e.type === 'advantage_end') {
      if (e.outcome === 'back') m.advBack++;
      else m.advPlayed++;
      return;
    }
    if (e.type === 'foul' && e.advantageBack) {
      m.whistles++;
      return;
    }
    if (e.type === 'foul' || e.type === 'advantage') {
      if (e.type === 'advantage') m.advantages++;
      else m.whistles++;
      m.foulTimes.push(m.liveSec);
      if (e.team === 'blue') {
        m.aiFouls++;
        m.aiFoulTimes.push(m.liveSec);
        if (e.restart === 'penalty') m.aiPens++;
        if (inBoxZone('blue', e.pos)) m.aiBoxFouls++;
        if (e.victimId === engine.controlledIds.red) m.aiFoulsOnControlled++;
        const l = lastLunge.get(e.playerId);
        const fresh = l && tick - l.tick < 60;
        const path = fresh ? l.path : 'unknown';
        const key = `${path} / ${e.slide ? 'slide' : 'poke'} / ${e.kind}${e.fromBehind && e.kind !== 'behind' ? ' (from behind)' : ''}`;
        m.foulCauses[key] = (m.foulCauses[key] || 0) + 1;
        if (VERBOSE) {
          console.log(
            `  [${diff} s${seed} ${m.liveSec.toFixed(1)}s] ${e.playerId} -> ${e.victimId} ${key} restart ${e.restart} booking ${e.booking || '-'}` +
              (fresh ? ` | launch: d ${l.d.toFixed(2)} dBall ${l.dBall.toFixed(2)} cosFront ${l.cos.toFixed(2)} carrierSp ${l.sp.toFixed(1)} ${l.anim} ownGoal ${l.goalDist.toFixed(1)}` : '')
          );
        }
      } else {
        m.humanSideFouls++;
        if (e.human) m.humanOwnFouls++;
      }
    } else if (e.type === 'card') {
      if (m.cards[e.team]) m.cards[e.team][e.card]++;
    } else if (e.type === 'tackle' && e.success) {
      if (e.team === 'blue') {
        m.aiWins[e.tackleKind] = (m.aiWins[e.tackleKind] || 0) + 1;
        if (inBoxZone('blue', e.pos)) m.aiBoxWins++;
      }
      else m.redWins++;
    } else if (e.type === 'interception') {
      if (e.team === 'blue') m.aiWins.intercept++;
    } else if (e.type === 'goal' || e.type === 'throw_in' || e.type === 'corner' || e.type === 'goal_kick') {
      m.whistles++;
    }
  };
  engine = new MatchEngine({ inputs: { red: input }, humanTeams: ['red'], onEvent });
  engineRef = engine;
  // every AI lunge, with the picture it was launched from (to name the decision path behind a foul)
  const origTackle = engine._aiActions.tackle;
  engine._aiActions.tackle = (player, dx, dz, cd, kind) => {
    if (player.team === 'blue' && !(player.tackleCooldown > 0) && !(player.tackleTimer > 0)) {
      const owner = engine.players.find((p) => p.id === engine.ball.ownerId);
      if (owner) {
        const cx = owner.pos.x - player.pos.x;
        const cz = owner.pos.z - player.pos.z;
        const d = Math.hypot(cx, cz);
        const sp = Math.hypot(owner.vel.x, owner.vel.z);
        const fx = sp > 1.5 ? owner.vel.x / sp : Math.sin(owner.yaw);
        const fz = sp > 1.5 ? owner.vel.z / sp : Math.cos(owner.yaw);
        const cos = d > 1e-3 ? -(cx * fx + cz * fz) / d : 1;
        const still = sp < PRESS_TUNING.STILL_SPEED;
        const role = engine._aiRoles?.bluePresserId === player.id ? 'presser' : engine._aiRoles?.blueCoverId === player.id ? 'second' : 'other';
        // why he went: the AI's own tag (clean = read as a fair lunge / mistimed / desperate), + the carrier's state
        const why = player.lungeIntent || (cos < COS_LUNGE ? 'desperate' : 'engaged');
        const path = `${role}:${why}${owner.isGK ? ' (keeper)' : still ? ' (standing)' : ''}`;
        const dBall = Math.hypot(engine.ball.pos.x - player.pos.x, engine.ball.pos.z - player.pos.z);
        lastLunge.set(player.id, {
          tick,
          path,
          d,
          dBall,
          cos,
          sp,
          anim: owner.animState,
          goalDist: Math.hypot(owner.pos.x - engine.ownGoalX('blue'), owner.pos.z),
        });
        m.aiLunges++;
        if (inBoxZone('blue', owner.pos)) m.aiBoxLunges++;
        const k = `${path} / ${kind || (dBall > 2.25 ? 'slide' : 'poke')}`;
        m.aiLungeKinds[k] = (m.aiLungeKinds[k] || 0) + 1;
      }
    }
    return origTackle(player, dx, dz, cd, kind);
  };
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: diff });
  const dt = 1 / 60;
  const maxTicks = 60 * (HALF_SEC * 2) * 6;
  while (engine.phase !== 'fulltime' && tick < maxTicks) {
    bot.step(engine, input, dt);
    const playing = engine.phase === 'playing';
    engine.update(dt);
    tick++;
    for (const [id, o] of [...open]) if (tick - o.tick > 50) close(id, o.out || 'whiff');
    if (playing) {
      m.liveSec += dt;
      const owner = engine.ball.ownerId ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
      if (owner?.team === 'red') {
        m.redPossSec += dt;
        if (owner.id === engine.controlledIds.red) m.ctrlBallSec += dt;
        if (inBoxZone('blue', owner.pos)) m.boxSec += dt;
      }
    }
  }
  m.realSec = tick * dt;
  m.score = { ...engine.score };
  m.shots = { ...engine.stats.shots };
  m.timedOut = engine.phase !== 'fulltime';
  return m;
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a) => {
  if (a.length < 2) return 0;
  const mu = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - mu) ** 2, 0) / (a.length - 1));
};
const med = (a) => {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const f = (v, n = 2) => v.toFixed(n);
const stat = (a, n = 2) => `${f(mean(a), n)} ±${f(sd(a), n)} (med ${f(med(a), 1)}, ${f(Math.min(...a), 0)}..${f(Math.max(...a), 0)})`;

console.log(`matches ${MATCHES}/difficulty  seed ${SEED}  half ${HALF_SEC}s  bot '${STYLE}'`);
for (const diff of DIFFS) {
  const ms = [];
  for (let i = 0; i < MATCHES; i++) ms.push(runMatch(diff, SEED * 1000 + i));
  const sum = (fn) => ms.reduce((a, m) => a + fn(m), 0);
  const aiFouls = ms.map((m) => m.aiFouls);
  const wins = ms.map((m) => m.aiWins.poke + m.aiWins.slide + m.aiWins.body + m.aiWins.intercept);
  const tackleWins = ms.map((m) => m.aiWins.poke + m.aiWins.slide + m.aiWins.body);
  // gaps of live play between consecutive fouls of either side inside a match
  const gaps = [];
  let quick = 0;
  for (const m of ms) {
    for (let i = 1; i < m.foulTimes.length; i++) gaps.push(m.foulTimes[i] - m.foulTimes[i - 1]);
  }
  for (const g of gaps) if (g < 10) quick++;
  const live = sum((m) => m.liveSec);
  const causes = {};
  const lunges = {};
  for (const m of ms) {
    for (const [k, v] of Object.entries(m.foulCauses)) causes[k] = (causes[k] || 0) + v;
    for (const [k, v] of Object.entries(m.aiLungeKinds)) lunges[k] = (lunges[k] || 0) + v;
  }
  console.log(`\n=== ${diff} ===`);
  console.log(`AI fouls / match          ${stat(aiFouls)}   matches with 6+: ${ms.filter((m) => m.aiFouls >= 6).length}/${ms.length}`);
  console.log(
    `  ...around its own box    ${f(sum((m) => m.aiBoxFouls) / ms.length)}   elsewhere ${f(sum((m) => m.aiFouls - m.aiBoxFouls) / ms.length)}   penalties given away ${f(sum((m) => m.aiPens) / ms.length)}`
  );
  console.log(`human side fouls / match  ${stat(ms.map((m) => m.humanSideFouls))}   (controlled player: ${f(sum((m) => m.humanOwnFouls) / ms.length)})`);
  console.log(
    `cards / match             AI ${f(sum((m) => m.cards.blue.yellow) / ms.length)} Y ${f(sum((m) => m.cards.blue.red) / ms.length)} R   human side ${f(sum((m) => m.cards.red.yellow) / ms.length)} Y ${f(sum((m) => m.cards.red.red) / ms.length)} R`
  );
  console.log(
    `live sec per AI foul      ${sum((m) => m.aiFouls) ? f(live / sum((m) => m.aiFouls), 1) : '-'}   per any foul ${f(live / Math.max(1, sum((m) => m.aiFouls + m.humanSideFouls)), 1)}   per any whistle ${f(live / Math.max(1, sum((m) => m.whistles)), 1)}`
  );
  console.log(`gap between fouls (live)  median ${f(med(gaps), 1)} s   under 10 s: ${quick}/${gaps.length} (${f(quick / ms.length)} / match)`);
  console.log(`AI clean ball wins / match ${stat(wins)}   tackles only ${f(mean(tackleWins))}`);
  console.log(
    `  poke ${f(sum((m) => m.aiWins.poke) / ms.length)}  slide ${f(sum((m) => m.aiWins.slide) / ms.length)}  body ${f(sum((m) => m.aiWins.body) / ms.length)}  cut-out pass ${f(sum((m) => m.aiWins.intercept) / ms.length)}   (human side tackles won ${f(sum((m) => m.redWins) / ms.length)})`
  );
  console.log(`AI lunges / match         ${f(sum((m) => m.aiLunges) / ms.length)}   fouls per lunge ${f(sum((m) => m.aiFouls) / Math.max(1, sum((m) => m.aiLunges)), 3)}`);
  console.log(
    `advantage / match         ${f(sum((m) => m.advantages) / ms.length)}   played on ${f(sum((m) => m.advPlayed) / ms.length)}   brought back ${f(sum((m) => m.advBack) / ms.length)}`
  );
  const boxSec = sum((m) => m.boxSec);
  const outSec = sum((m) => m.redPossSec) - boxSec;
  console.log(
    `around the AI's box       red on the ball there ${f(boxSec / ms.length, 1)} s / match   per minute of that: lunges ${f((60 * sum((m) => m.aiBoxLunges)) / Math.max(1, boxSec), 1)}  tackles won ${f((60 * sum((m) => m.aiBoxWins)) / Math.max(1, boxSec), 1)}  fouls ${f((60 * sum((m) => m.aiBoxFouls)) / Math.max(1, boxSec), 1)}`
  );
  console.log(
    `rest of the pitch         per minute of red on the ball: lunges ${f((60 * sum((m) => m.aiLunges - m.aiBoxLunges)) / Math.max(1, outSec), 1)}  tackles won ${f((60 * sum((m) => m.aiWins.poke + m.aiWins.slide + m.aiWins.body - m.aiBoxWins)) / Math.max(1, outSec), 1)}  fouls ${f((60 * sum((m) => m.aiFouls - m.aiBoxFouls)) / Math.max(1, outSec), 1)}`
  );
  console.log(
    `score red:blue ${f(sum((m) => m.score.red) / ms.length)} : ${f(sum((m) => m.score.blue) / ms.length)}   shots ${f(sum((m) => m.shots.red) / ms.length, 1)} : ${f(sum((m) => m.shots.blue) / ms.length, 1)}   red possession ${f((100 * sum((m) => m.redPossSec)) / live, 0)}% (controlled man on the ball ${f((100 * sum((m) => m.ctrlBallSec)) / live, 0)}%)   real ${f(sum((m) => m.realSec) / ms.length, 0)} s / match${ms.some((m) => m.timedOut) ? '   TIMED OUT: ' + ms.filter((m) => m.timedOut).length : ''}`
  );
  console.log('AI lunges by decision path / kind (per match):');
  for (const [k, v] of Object.entries(lunges).sort((a, b) => b[1] - a[1])) {
    const fouls = Object.entries(causes)
      .filter(([c]) => c.startsWith(k + ' /'))
      .reduce((a, [, n]) => a + n, 0);
    console.log(`  ${k.padEnd(34)} ${f(v / ms.length).padStart(6)}   fouls ${f(fouls / ms.length).padStart(5)}  (${f((100 * fouls) / v, 0)}%)`);
  }
  console.log('AI fouls by cause (per match):');
  for (const [k, v] of Object.entries(causes).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(52)} ${f(v / ms.length).padStart(6)}`);
}

const pc = (a, b) => (b ? ((100 * a) / b).toFixed(0).padStart(3) + '%' : '   –');
console.log('SLIDES  (who | where the slider started relative to the carrier facing)');
console.log('diff    who      geom     n    win   foul  adv  ridden whiff | of contacts: win foul+adv ridden');
for (const k of Object.keys(SL).sort()) {
  const [d, who, g] = k.split('|'); const r = SL[k];
  const c = r.win + r.foul + r.adv + r.fail;
  console.log(`${d.padEnd(7)} ${who.padEnd(8)} ${g.padEnd(7)} ${String(r.n).padStart(4)}  ${pc(r.win, r.n)}  ${pc(r.foul, r.n)}  ${pc(r.adv, r.n)}  ${pc(r.fail, r.n)}  ${pc(r.whiff, r.n)} |  ${pc(r.win, c)}  ${pc(r.foul + r.adv, c)}  ${pc(r.fail, c)}`);
}
