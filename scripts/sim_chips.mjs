// Chip (podcinka) vs keeper simulation through the real MatchEngine, online (PvP) keeper settings: the human
// chip (shoot held + lob) from 6-25 m at a set keeper, or (rush) from 9-14 m at a keeper coming out at the
// shooter; 'shot' = plain user shots for comparison. Prints goals / saves / misses per distance band and, for
// 9-21 m, per charge and what the keeper did (DIVE / BLOCK / none) with the ball height as it passed him.
// The keeper must not dive under a chip that passes him out of reach (it used to go in ~70% from 9-15 m).
//
//   node scripts/sim_chips.mjs [trials=3000] [seed=1] [chip|rush|shot]
import { MatchEngine } from "../src/game/matchEngine.js";
import { DIFFICULTY } from "../src/game/constants.js";
import { RemoteInput } from "../src/game/remoteInput.js";
import { computeKeeperSetPosition } from "../src/game/ai.js";

const TRIALS = Number(process.argv[2]) || 3000;
const SEED = Number(process.argv[3]) || 1;
const MODE = process.argv[4] || "chip";
const DIFF = {
  ...DIFFICULTY.normal,
  id: "normal",
  gkSkillBonus: 0,
  redGkSkillBonus: 0,
  gkReactionMult: 1.0,
  aiSpeedMult: 1.0,
  gkLongShotAssist: 0.5,
};

// mulberry32
let s = SEED >>> 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = (a, b) => a + Math.random() * (b - a);

const events = [];
const red = new RemoteInput();
const engine = new MatchEngine({
  inputs: { red },
  humanTeams: ["red"],
  onEvent: (e) => events.push(e),
});
engine.startMatch({ halfDurationSec: 3000, difficulty: DIFF });
const all = engine.players.slice();
const shooter = all.find((p) => p.team === "red" && p.slot === "FWD");
const gk = all.find((p) => p.team === "blue" && p.isGK);
const goalX = engine.oppGoalX("red");
const fwd = Math.sign(goalX);

const bands = {};
const det = {};
const kinds = {};
const saveKinds = {};
const tot = { n: 0, goal: 0, save: 0, miss: 0, onT: 0 };
const band = (d) =>
  d < 9 ? "close <9" : d < 15 ? "mid 9-15" : d < 21 ? "edge 15-21" : "long 21+";

for (let i = 0; i < TRIALS; i++) {
  // fresh scene: shooter on the ball, the keeper on his set spot
  engine.players = [shooter, gk];
  engine.phase = "playing";
  engine.setPiece = null;
  engine.setPieceLive = null;
  engine.hitStopTimer = 0;
  engine.windDown = null;
  const d = MODE === "rush" ? rnd(9, 14) : rnd(6, 25);
  const ang = rnd(-0.85, 0.85) * (d < 10 ? 0.75 : 1);
  shooter.pos.x = goalX - fwd * Math.cos(ang) * d;
  shooter.pos.z = Math.sin(ang) * d;
  shooter.vel.x = shooter.vel.z = 0;
  shooter.speed = 0;
  shooter.kickWind = null;
  shooter.kickTimer = 0;
  shooter.yaw = Math.atan2(goalX - shooter.pos.x, -shooter.pos.z);
  for (const k of Object.keys(gk))
    if (k.startsWith("gk") && typeof gk[k] === "number") gk[k] = 0;
  gk.diveTimer = 0;
  gk.diveDir = 0;
  gk.gkDiveKind = null;
  gk.gkPose = null;
  gk.gkThreatKey = null;
  gk.hasBall = false;
  gk.kickTimer = 0;
  gk.kickWind = null;
  gk.tackleCooldown = 0;
  const set = computeKeeperSetPosition(gk, shooter.pos.x, shooter.pos.z);
  gk.pos.x = set.x;
  gk.pos.z = set.z;
  gk.vel.x = gk.vel.z = 0;
  engine._giveBallTo(shooter);
  engine.ball.pos.x = shooter.pos.x + Math.sin(shooter.yaw) * 1;
  engine.ball.pos.z = shooter.pos.z + Math.cos(shooter.yaw) * 1;
  engine.ball.pos.y = 0.22;
  engine.ball.vel.x = engine.ball.vel.y = engine.ball.vel.z = 0;
  // the keeper sets himself
  for (let f = 0; f < 8; f++) engine.update(1 / 60);
  if (MODE === "rush") {
    const ux = shooter.pos.x - goalX,
      uz = shooter.pos.z,
      ul = Math.hypot(ux, uz);
    const out = rnd(3.5, 6);
    gk.pos.x = goalX + (ux / ul) * out;
    gk.pos.z = (uz / ul) * out;
    gk.vel.x = (ux / ul) * 5;
    gk.vel.z = (uz / ul) * 5;
    gk.gkRushT = 0.4;
  }
  if (engine.phase !== "playing" || !shooter.hasBall) continue;

  const power = MODE !== "shot" ? rnd(0.08, 0.85) : rnd(0.3, 1);
  const stick = Math.random() < 0.6;
  const tz =
    MODE !== "shot"
      ? stick
        ? (Math.random() < 0.5 ? -1 : 1) * 1.9
        : Math.max(-1.2, Math.min(1.2, shooter.pos.z * 0.25))
      : rnd(-3.5, 3.5);
  const finesse = false;
  const before = {
    r: engine.score.red,
    sv: engine.stats.saves.blue,
    ot: engine.stats.onTarget.red,
  };
  events.length = 0;
  engine._executeShot(
    shooter,
    tz,
    power,
    MODE !== "shot"
      ? { accuracy: 0.95, chip: true }
      : { accuracy: 0.95, finesse },
  );
  let outcome = "miss";
  let dove = false,
    blockPose = false,
    yAtGk = null;
  const gkX0 = gk.pos.x;
  let prevBx = engine.ball.pos.x;
  for (let f = 0; f < 60 * 4; f++) {
    engine.update(1 / 60);
    if (gk.diveTimer > 0 && gk.gkDiveKind === "dive") dove = true;
    if (gk.gkPose === "block") blockPose = true;
    if (
      yAtGk === null &&
      (engine.ball.pos.x - gk.pos.x) * (prevBx - gk.pos.x) <= 0
    )
      yAtGk = engine.ball.pos.y;
    prevBx = engine.ball.pos.x;
    if (engine.score.red > before.r) {
      outcome = "goal";
      break;
    }
    if (engine.phase !== "playing") break;
    // caught, or the ball dead / loose after the save
    if (gk.hasBall) break;
    if (
      f > 30 &&
      !engine.ball.shotInFlight &&
      Math.hypot(engine.ball.vel.x, engine.ball.vel.z) < 2
    )
      break;
  }
  // a parry that is still rolling: let it play out a little (a parry into the net is a goal)
  if (outcome !== "goal" && engine.phase === "playing" && !gk.hasBall) {
    for (let f = 0; f < 90 && engine.phase === "playing"; f++) {
      engine.update(1 / 60);
      if (engine.score.red > before.r) outcome = "goal";
    }
  }
  if (engine.phase === "goal") {
    engine.phase = "playing";
  }
  const saved = engine.stats.saves.blue > before.sv;
  if (outcome !== "goal" && saved) outcome = "save";
  const onT =
    engine.stats.onTarget.red > before.ot || outcome === "goal" || saved;
  const b = band(d);
  if (b === "mid 9-15" || b === "edge 15-21") {
    const pb =
      b.slice(0, 4) +
      " p" +
      (Math.floor(power * 4) / 4).toFixed(2) +
      (dove ? " DIVE" : blockPose ? " BLOCK" : " none");
    det[pb] ||= { n: 0, goal: 0, save: 0, miss: 0, y: 0 };
    det[pb].n++;
    det[pb][outcome]++;
    det[pb].y += yAtGk ?? 0;
  }
  bands[b] ||= { n: 0, goal: 0, save: 0, miss: 0, onT: 0 };
  for (const o of [bands[b], tot]) {
    o.n++;
    o[outcome]++;
    if (onT) o.onT++;
  }
  for (const e of events) {
    if (e.type === "save") saveKinds[e.kind] = (saveKinds[e.kind] || 0) + 1;
    if (e.type === "save" && e.style)
      kinds[e.style] = (kinds[e.style] || 0) + 1;
  }
}

const pct = (a, b) =>
  b ? ((100 * a) / b).toFixed(1).padStart(5) + "%" : "   - ";
console.log(`trials ${tot.n}  seed ${SEED}  mode ${MODE}`);
console.log(
  "band          n     goal%   save%   miss%   goals/onTarget  saves/onTarget",
);
for (const [k, o] of [...Object.entries(bands).sort(), ["TOTAL", tot]]) {
  console.log(
    `${k.padEnd(12)} ${String(o.n).padStart(5)}  ${pct(o.goal, o.n)}  ${pct(o.save, o.n)}  ${pct(o.miss, o.n)}      ${pct(o.goal, o.goal + o.save)}         ${pct(o.save, o.goal + o.save)}`,
  );
}
console.log("save results:", saveKinds);
if (Object.keys(kinds).length) console.log("save styles:", kinds);

for (const [k, o] of Object.entries(det).sort())
  console.log(
    k.padEnd(22),
    String(o.n).padStart(4),
    "goal",
    pct(o.goal, o.n),
    "save",
    pct(o.save, o.n),
    "yAtGk",
    (o.y / o.n).toFixed(2),
  );
