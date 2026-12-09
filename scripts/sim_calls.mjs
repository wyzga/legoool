// POŚLIZG (src/game/slips.js): how often players slip on a wet / snowy pitch. Full matches through the real
// MatchEngine with the scripted "human" of sim_fouls.mjs on red against the AI; counts slips per match, per
// team, by the controlled man, balls lost, and the risky moves (cuts / stops at speed) behind them.
//
//   node scripts/sim_slips.mjs [matches=20] [seed=1] [weather=rain,snow] [halfSec=120] [difficulty=normal]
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
import { setWeatherRules } from '../src/game/weatherRules.js';
import { FieldCalls } from '../src/game/fieldCalls.js';

const MATCHES = Number(process.argv[2]) || 20;
const SEED = Number(process.argv[3]) || 1;
const WEATHERS = (process.argv[4] || 'rain,snow').split(',');
const HALF_SEC = Number(process.argv[5]) || 120;
const DIFF = process.argv[6] || 'normal';
const STYLE = 'mixed';
let engineRef = null;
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

const COS_LUNGE = Math.cos((PRESS_TUNING.LUNGE_MAX_ANGLE_DEG * Math.PI) / 180);


function runMatch(weather, seed) {
  Math.random = mulberry(seed);
  setWeatherRules(weather);
  const bot = new Bot(mulberry(seed ^ 0x9e3779b9), STYLE);
  const input = new RemoteInput();
  const m = { slips: 0, red: 0, blue: 0, controlled: 0, lostBall: 0, liveSec: 0, cut: 0, stop: 0, burst: 0 };
  const onEvent = (e) => {
    if (e.type !== 'slip') return;
    m.slips++;
    m[e.team]++;
    if (e.playerId === engineRef.controlledIds.red) m.controlled++;
    if (e.lostBall) m.lostBall++;
    m[e.kind]++;
  };
  const calls = { plecy: 0, czas: 0, moja: 0, red: 0, blue: 0, gk: 0 };
  const fc = new FieldCalls({ audio: { playCall: (k) => calls[k]++ }, bubble: (t, id, team) => calls[team]++ });
  const engine = new MatchEngine({ inputs: { red: input }, humanTeams: ['red'], onEvent });
  engineRef = engine;
  engine.slipsEnabled = true;
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: DIFF });
  const dt = 1 / 60;
  let tick = 0;
  while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 12) {
    bot.step(engine, input, dt);
    if (engine.phase === 'playing') m.liveSec += dt;
    engine.update(dt);
    fc.update(engine.getState(), dt);
    tick++;
  }
  Object.assign(m, calls);
  return m;
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
console.log(`matches ${MATCHES}/weather  seed ${SEED}  half ${HALF_SEC}s  ${DIFF}`);
for (const w of WEATHERS) {
  const ms = [];
  for (let i = 0; i < MATCHES; i++) ms.push(runMatch(w, SEED * 1000 + i));
  const k = (key) => mean(ms.map((m) => m[key])).toFixed(2);
  const per = ms.map((m) => m.slips);
  console.log(`${w} calls/match: plecy ${k('plecy')} czas ${k('czas')} moja ${k('moja')} (bubbles red ${k('red')} blue ${k('blue')} gk ${k('gk')})  live ${k('liveSec')} s`);
}
