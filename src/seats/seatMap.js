// MIEJSCA (miejsca.html): the plan of today's brick stadium. Every seat with its stand, row and number, taken from the
// places the game itself sits its fans on (scene/crowd.js), so a seat bought here is a seat of the match.
//
// Stands: A (behind the match cameras), C (the Młyn), E (opposite them), G; corners B, D, F (the fourth corner is the
// Okrąglak). A, E and the corners have a lower and an upper tier. Rows count from the pitch up, seats from left to
// right as the stand is seen from the pitch.
import { cornerSeats, generateSeatPlacements } from '../scene/crowd.js';

/** Order round the ground; dir: from the centre spot out to the stand. */
export const STANDS = Object.freeze([
  { id: 'A', name: 'Trybuna A', dir: [0, -1] },
  { id: 'B', name: 'Róg B', dir: [0.72, -0.69] },
  { id: 'C', name: 'Trybuna C', sub: 'Młyn', dir: [1, 0] },
  { id: 'D', name: 'Róg D', dir: [0.72, 0.69] },
  { id: 'E', name: 'Trybuna E', dir: [0, 1] },
  { id: 'F', name: 'Róg F', dir: [-0.72, 0.69] },
  { id: 'G', name: 'Trybuna G', dir: [-1, 0] },
]);

const UPPER_Y = 8;
/** Rows of the Młyn where people stand (crowd.js: the first nine). */
export const MLYN_STANDING_ROWS = 9;

const hash01 = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

function standOf(p) {
  const ax = Math.abs(p.x);
  if (ax > 31.9 && Math.abs(p.z) > 23.6) return p.x > 0 ? (p.z < 0 ? 'B' : 'D') : 'F';
  if (ax > 36) return p.x > 0 ? 'C' : 'G';
  return p.z < 0 ? 'A' : 'E';
}

/**
 * @returns {{ seats: object[], byId: Map<string, object>, residents: object[] }} seats: { id, stand, tier ('' | 'dół' |
 *   'góra'), row, no, x, y, z, yaw, upperSide, standing (the Młyn's rows on their feet), hidden (cut away while the
 *   match cameras play), sold (this demo's example buyers) }; residents: the fans in wheelchairs, who have their own deck
 */
export function buildSeatMap() {
  let s = 1906;
  const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const crowd = generateSeatPlacements(rand, { hairKeys: ['a'], faceCount: 16 }, { density: 'high' });
  const bald = crowd.find((f) => f.bald);
  const spots = [...crowd.places, ...cornerSeats().filter((c) => !c.buried)];

  const rows = new Map(); // `${stand}|${tier}` -> Map(y -> spots)
  for (const p of spots) {
    const stand = standOf(p);
    const tier = stand === 'C' || stand === 'G' ? '' : p.y > UPPER_Y ? 'góra' : 'dół';
    const key = `${stand}|${tier}`;
    if (!rows.has(key)) rows.set(key, new Map());
    const byY = rows.get(key);
    if (!byY.has(p.y)) byY.set(p.y, []);
    byY.get(p.y).push(p);
  }

  const seats = [];
  for (const { id: stand, dir } of STANDS) {
    for (const tier of ['', 'dół', 'góra']) {
      const byY = rows.get(`${stand}|${tier}`);
      if (!byY) continue;
      [...byY.keys()].sort((a, b) => a - b).forEach((y, r) => {
        const row = r + 1;
        // (to the right of somebody on the pitch facing the stand)
        const list = byY.get(y).sort((a, b) => (b.x - a.x) * dir[1] + (a.z - b.z) * dir[0]);
        list.forEach((p, i) => {
          const no = i + 1;
          const id = `${stand}${tier ? (tier === 'dół' ? 'D' : 'G') : ''}-${row}-${no}`;
          const crowdOfThree = hash01(`${stand}${tier}${row}/${Math.floor(i / 3)}`); // (people come in twos and threes)
          seats.push({
            id,
            stand,
            tier,
            row,
            no,
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            upperSide: p.upperSide,
            standing: stand === 'C' && row <= MLYN_STANDING_ROWS,
            hidden: p.upperSide === -1,
            sold: crowdOfThree * 0.62 + hash01(id) * 0.38 < 0.36 || (Math.abs(p.y - bald.y) < 0.1 && Math.hypot(p.x - bald.x, p.z - bald.z) < 0.7),
          });
        });
      });
    }
  }
  return { seats, byId: new Map(seats.map((p) => [p.id, p])), residents: crowd.filter((f) => f.wheel) };
}

/** A test for whoever sits / stands between `at` and a camera in front of it (up to `far` m, a widening way out). */
export function inFrontOf(at, far = 5.5) {
  const sin = Math.sin(at.yaw);
  const cos = Math.cos(at.yaw);
  return (s) => {
    const dx = s.x - at.x;
    const dz = s.z - at.z;
    const ahead = dx * sin + dz * cos;
    return ahead > 0.4 && ahead < far && Math.abs(dx * cos - dz * sin) < 0.7 + ahead * 0.5 && Math.abs(s.y - at.y) < 4;
  };
}

/** 'Trybuna E, dół' / 'Młyn' ... */
export function standName(seat) {
  const st = STANDS.find((x) => x.id === seat.stand);
  return `${st.name}${st.sub ? ` (${st.sub})` : ''}${seat.tier ? `, ${seat.tier}` : ''}`;
}

/** Example prices of the demo (zł for a season). The club sets the real ones. */
export function seatPrice(seat) {
  if (seat.hidden) return 19;
  if (seat.stand === 'E') return 59;
  return seat.stand === 'C' ? 49 : 39;
}
