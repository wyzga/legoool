// Executive boxes between the two seating decks. The GLB has solid concrete in front
// of the original panes. Trace a room behind each new pane, so the furniture and walls
// move in perspective without cutting holes in the bowl or sorting transparent meshes.
//
// ŻYWE LOŻE: the same pass draws the guests and the life in the boxes, all in the shader (no extra draws):
//   guests      brick-built figures on the padded seats (about two in three taken), swaying with the doping;
//               more and quicker when the stands get excited (uTension > 0)
//   screens     the TVs on the back wall show the broadcast: a pitch that flickers and cuts, the ball on it
//   Wisła goal  uGoalPulse 0..1 (world.js, the light show's envelope): the guests jump up with their scarves
//               held high, a red-white-blue wave of light runs over the ceilings and through the rooms, gold
//               sparks flash over the counters
//   rival goal  uTension < 0 (world.js, rivalGoalSilence.js): the guests sink back into their seats, the rooms dim
//   uVipDetail  1 on strong devices; 0 (LOW_END, perfTier.js): the guests sit still, no screens' flicker or sparks
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HALF = 31.6, BAY = HALF / 6;
const SILL = 5.18, TOP = 8.13;

// Each run follows the inside lip of the upper deck. The three stepped corners turn
// twice, ending against the single-tier stands. The NW entrance beside the rotunda stays open.
export function suiteRuns(side) {
  const runs = [];
  function run(x1, z1, x2, z2, count) {
    const dx = x2 - x1, dz = z2 - z1, width = Math.hypot(dx, dz);
    const sign = x1 * dz - z1 * dx > 0 ? 1 : -1;
    const nx = -sign * dz / width, nz = sign * dx / width; // normal towards the pitch
    runs.push({ x: (x1 + x2) / 2, z: (z1 + z2) / 2 - 0.0286, nx, nz, width, count });
  }
  run(-HALF, side * 32.46, HALF, side * 32.46, 12);
  for (const sx of [-1, 1]) {
    if (sx < 0 && side < 0) continue;
    run(sx * HALF, side * 32.46, sx * 39.78, side * 32.46, 2);
    run(sx * 39.78, side * 32.46, sx * 44.6, side * 27.74, 2);
    run(sx * 44.6, side * 27.74, sx * 44.6, side * 23.16, 1);
  }
  return runs;
}

const glassVertex = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalWorld;
varying vec3 vRay;
varying vec2 vPane;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vNormalWorld = mat3(modelMatrix) * normal;
  vec3 ray = vWorld - cameraPosition;
  vRay = vec3(dot(ray.xz, vec2(vNormalWorld.z,-vNormalWorld.x)), ray.y, dot(ray, vNormalWorld));
  vPane = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const glassFragment = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalWorld;
varying vec3 vRay;
varying vec2 vPane;
uniform float uDay;
uniform samplerCube uStadium;
uniform float uStadiumGain;
uniform vec3 uBoardColor;
uniform vec2 uAbsLight;
uniform float uTime;
uniform float uGoalPulse;
uniform float uTension;
uniform float uVipDetail;
const float bay = ${BAY.toFixed(5)};
const float height = ${(TOP - SILL).toFixed(5)};
float rect(vec2 p, vec2 halfSize) {
  vec2 d = abs(p) - halfSize;
  return 1.0 - smoothstep(-0.02, 0.02, max(d.x, d.y));
}
float vipHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
// the wave of the club's colours after a goal: red, white, blue bands running along the boxes
vec3 vipWave(float ph) {
  float k = fract(ph) * 3.0;
  return k < 1.0 ? vec3(1.0, 0.06, 0.1) : k < 2.0 ? vec3(1.0) : vec3(0.12, 0.3, 1.0);
}
void main() {
  float x = vPane.x;
  float id = floor(x);
  float seed = fract(id * 0.618 + 0.23);
  vec2 p = vec2((fract(x) - 0.5) * bay, vPane.y * height);
  vec2 slope = vRay.xy / max(-vRay.z, 0.001);
  vec2 bounds = vec2(bay * 0.5 * sign(slope.x), step(0.0, slope.y) * height);
  vec2 hit = abs(bounds - p) / max(abs(slope), vec2(0.0001));
  float depth = min(3.2, min(hit.x, hit.y));
  vec2 wall = p + slope * depth;
  bool side = depth == hit.x;
  bool ceiling = depth == hit.y && slope.y > 0.0;
  float sx = side ? depth - 1.6 : wall.x;
  float y = wall.y;
  // Slatted oak partitions, a pool of warm light, a recessed screen on the back wall.
  vec3 warm = mix(vec3(1.0,0.52,0.22), vec3(1.0,0.78,0.51), seed);
  float glow = exp(-1.3 * abs(y - 2.48)) * (0.62 + 0.38 * cos(sx * 3.2));
  vec3 room = warm * (0.09 + 0.52 * glow + 0.06 * step(1.18, y));
  if (side) room *= 0.45 + 0.17 * smoothstep(0.05, 0.12, fract(sx * 5.0));
  if (depth == 3.2) {
    room += warm * rect(vec2(wall.x, y - 2.78), vec2(2.18, 0.044)) * 2.6;
    float door = rect(vec2(abs(wall.x) - 1.81, y - 1.06), vec2(0.39, 1.06));
    room = mix(room, vec3(0.024,0.036,0.056), door);
    if (seed > 0.44) {
      vec2 tv = wall - vec2(0.0,1.77);
      room = mix(room, vec3(0.008), rect(tv, vec2(0.91,0.53)));
      vec3 screen = vec3(0.035,0.22,0.15);
      screen += vec3(0.36) * (1.0 - smoothstep(0.006,0.03,min(abs(tv.x),abs(length(tv)-0.21))));
      if (uVipDetail > 0.5) {
        // the live broadcast: it flickers, now and then the director cuts to a close-up, the ball runs over it
        float cut = vipHash(vec2(id, floor(uTime / 3.1 + seed * 7.0)));
        screen = mix(screen, cut > 0.5 ? vec3(0.22, 0.05, 0.06) : vec3(0.05, 0.08, 0.24), step(0.72, cut) * 0.8);
        vec2 ballAt = vec2(sin(uTime * 0.63 + seed * 9.0) * 0.62, sin(uTime * 0.41 + seed * 4.0) * 0.28);
        screen += vec3(0.6) * (1.0 - smoothstep(0.02, 0.045, length(tv - ballAt)));
        screen *= 0.86 + 0.14 * sin(uTime * 13.0 + id) * sin(uTime * 7.3 + seed * 5.0);
        screen += vipWave(id * 0.31 + uTime * 0.9) * 0.6 * uGoalPulse; // (the replay of the goal, in colour)
      }
      room = mix(room, screen, rect(tv, vec2(0.83,0.45)));
    } else {
      // Framed panels in the club colours between the screens.
      vec2 frame = vec2(abs(wall.x) - 0.41, y - 1.83);
      room = mix(room, vec3(0.018,0.022,0.04), rect(frame, vec2(0.34,0.54)));
      room = mix(room, wall.x > 0.0 ? vec3(0.45,0.018,0.025) : vec3(0.016,0.04,0.14),
        rect(frame, vec2(0.28,0.48)));
    }
  }
  // ŻYWE LOŻE: after a Wisła goal a red-white-blue wave runs through the rooms (the ceilings flare with it)
  float slump = clamp(-uTension, 0.0, 1.0); // after a rival goal
  vec3 wave = vipWave(vPane.x * 0.45 - uTime * 1.6) * uGoalPulse * (0.55 + 0.45 * sin(vPane.x * 2.3 - uTime * 9.0));
  if (ceiling) {
    room = warm * (0.16 + 0.27 * glow);
    room += warm * 3.5 * rect(vec2(wall.x, depth - 0.83),vec2(1.82,0.085));
    room += wave * 2.6;
  } else if (depth == hit.y) room = vec3(0.045,0.052,0.075);
  room += wave * 0.7;
  room *= 1.0 - 0.3 * slump;
  // A counter with a lit edge, then four separate padded seats closer to the glass.
  if (depth > 1.68) {
    float h = p.y + slope.y * 1.68;
    room = mix(room, vec3(0.04,0.035,0.048), step(h,1.02));
    room += warm * 1.1 * (1.0 - smoothstep(0.015,0.045,abs(h-1.02)));
    // gold sparks over the counter after a Wisła goal
    if (uGoalPulse > 0.01 && uVipDetail > 0.5 && h > 1.06 && h < 2.4) {
      vec2 c = vec2(p.x + slope.x * 1.68, h) / 0.09;
      vec2 cell = floor(c);
      float tw = vipHash(cell + vec2(id * 13.0, floor(uTime * 9.0 + vipHash(cell) * 3.0)));
      float dot_ = 1.0 - smoothstep(0.12, 0.42, length(fract(c) - 0.5));
      room += vec3(1.0, 0.72, 0.22) * 3.2 * step(0.965, tw) * dot_ * uGoalPulse;
    }
  }
  if (depth > 0.68) {
    vec2 q = p + slope * 0.68;
    float a = abs(fract(q.x * 4.0 / bay) - 0.5);
    float seat = rect(vec2(a,q.y - 0.45), vec2(0.36,0.57 - 0.08 * smoothstep(0.29,0.36,a)));
    vec3 leather = seed > 0.66 ? vec3(0.18,0.025,0.028) : vec3(0.018,0.033,0.07);
    room = mix(room, leather + warm * 0.1 * smoothstep(0.93,1.04,q.y), seat);
    // ŻYWE LOŻE: a guest on about two seats in three, brick-built (a block of a body, a square head with a stud)
    float seatId = floor(q.x * 4.0 / bay);
    float gh = vipHash(vec2(seatId, id * 3.7 + 1.0));
    if (gh < 0.66) {
      float u = (fract(q.x * 4.0 / bay) - 0.5) * bay * 0.25; // metres from the seat's middle
      float beat = uTime * (2.1 + 0.9 * max(uTension, 0.0)) + gh * 6.283;
      float amp = uVipDetail * (1.0 - slump) * (0.045 + 0.05 * max(uTension, 0.0));
      float up = uGoalPulse * (0.5 + 0.12 * abs(sin(uTime * 7.5 + gh * 9.0)) * uVipDetail); // on their feet, jumping
      float sink = 0.16 * slump; // slumped back
      float bx = u - sin(beat) * amp; // sways with the doping
      float by = q.y - up + sink - 0.06 * abs(sin(beat)) * amp * 10.0 * (1.0 - uGoalPulse);
      vec3 suit = gh < 0.3 ? vec3(0.03, 0.035, 0.06) : gh < 0.5 ? vec3(0.16, 0.02, 0.03) : vec3(0.06, 0.06, 0.07);
      suit += warm * 0.07;
      float body = rect(vec2(bx, by - 0.78), vec2(0.17, 0.27));
      float head = rect(vec2(bx + 0.05 * slump, by - 1.2 + 0.08 * slump), vec2(0.1, 0.1));
      float stud = rect(vec2(bx + 0.05 * slump, by - 1.33 + 0.08 * slump), vec2(0.05, 0.03));
      vec3 guest = mix(suit, vec3(0.42, 0.33, 0.1) * (0.55 + 0.45 * glow), max(head, stud));
      float fig = max(body, max(head, stud));
      // the scarf: held up over the head in both hands (a Wisła goal), red-white-blue stripes
      if (uGoalPulse > 0.02) {
        float arms = rect(vec2(abs(bx) - 0.2, by - 1.32), vec2(0.035, 0.26)) * step(0.5, uGoalPulse);
        float scarf = rect(vec2(bx, by - 1.56), vec2(0.27, 0.06)) * smoothstep(0.25, 0.6, uGoalPulse);
        vec3 stripes = vipWave(bx * 3.4 + 0.5);
        guest = mix(guest, suit, arms);
        guest = mix(guest, stripes * (0.5 + 0.7 * uGoalPulse), scarf);
        fig = max(fig, max(arms, scarf));
      }
      room = mix(room, guest, fig);
    }
  }
  // Tinted laminated glass. Ultra uses the stadium's existing HDR probe. The other
  // tiers keep the view-dependent sky, soft diagonal highlights and panel variation.
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 ray = reflect(-eye, vNormalWorld);
  float fresnel = pow(clamp(1.0 - dot(eye, vNormalWorld), 0.0, 1.0), 3.0);
  float panel = floor((p.x / bay + 0.5) * 3.0);
  vec3 glass = mix(vec3(0.023,0.084,0.145), vec3(0.09,0.24,0.38), uDay);
  glass *= 0.58 + 0.52 * (p.y / height) + 0.18 * fract(seed + panel * 0.38);
  float band = fract((vPane.x * bay - p.y * 0.46 - normalize(vRay).x * 7.0) * 0.128);
  float streak = smoothstep(0.18,0.22,band) * (1.0 - smoothstep(0.23,0.53,band));
  glass += vec3(0.09,0.15,0.21) * (streak + 0.4 * (1.0 - smoothstep(0.0,0.012,abs(band-0.155))));
  float inside = 1.0;
  if (uStadiumGain > 0.0) {
    float mirror = 0.31;
    if (uAbsLight.x > 0.5) {
      // Ultra 2.0: clear glass, so the room behind it has its depth: less of the stadium mirrored on it seen
      // straight on, dark corners and floor, the back of the room falling away from the lamps
      mirror = 0.1 + 0.3 * fresnel;
      glass *= 0.5;
      float corner = side ? min(3.2 - depth, 0.7) : bay * 0.5 - abs(wall.x);
      float nook = min(corner, min(y, height - y));
      room *= mix(0.3, 1.0, smoothstep(0.0, 0.55, nook));
      room *= room / (room + 0.11) * 1.55; // (more contrast: lamps and screens stay, the grey goes)
      inside = 1.5;
    }
    glass += min(textureLod(uStadium, ray, 1.35).rgb, vec3(2.5)) * mirror * uStadiumGain;
    if (uAbsLight.x > 0.5) {
      // Intersect the actual reflected ray with the opposite LED ring and the roof lamps.
      vec3 led = vWorld + ray * ((0.65 - vWorld.y) / min(-0.02, ray.y));
      float board = min(abs(abs(led.x) - 33.0) + max(0.0, abs(led.z) - 21.0),
                        abs(abs(led.z) - 21.0) + max(0.0, abs(led.x) - 33.0));
      glass += uBoardColor * 0.24 * (1.0 - smoothstep(0.35, 2.8, board)) * step(ray.y, -0.02);
      vec2 hit = vWorld.xz + ray.xz * ((33.7 - vWorld.y) / max(0.01, ray.y));
      vec2 lamp = vec2(12.54 * clamp(round(hit.x / 12.54), -2.0, 2.0), sign(hit.y) * 19.57);
      vec2 d = (hit - lamp) / vec2(3.2, 2.2);
      glass += vec3(0.6, 0.78, 1.0) * uAbsLight.y * exp(-dot(d, d)) * step(0.01, ray.y);
    }
  }
  vec3 color = glass * (0.88 + 1.5 * fresnel) + room * inside * vec3(0.76,0.84,0.95)
    * (0.63 + 0.38 * seed) * (1.0 - 0.78 * fresnel) * (1.0 - 0.52 * uDay);
  gl_FragColor = vec4(color,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Ten triangular facets meeting at a raised centre, plus a solid silver edge.
function whiteStar() {
  const points = [], colors = [];
  const front = new THREE.Color();
  const ring = Array.from({ length: 10 }, (_, i) => {
    const a = i * Math.PI / 5, r = i % 2 ? 0.29 : 0.69;
    return [-Math.sin(a) * r, Math.cos(a) * r, 0.14];
  });
  function face(a, b, c, color) {
    points.push(...a, ...b, ...c);
    front.setHex(color);
    for (let i = 0; i < 3; i++) colors.push(front.r, front.g, front.b);
  }
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % 10], backA = [a[0], a[1], 0], backB = [b[0], b[1], 0];
    face([0, 0, 0.29], a, b, i % 2 ? 0xd7e9ff : 0xffffff);
    face(a, backA, b, 0x829cbb);
    face(b, backA, backB, 0x829cbb);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const star = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.24, metalness: 0.12, emissive: 0xcad8ef, emissiveIntensity: 0.88,
  }));
  star.name = 'MainStandWhiteStar';
  star.position.set(0, 8.72, -32.46 - 0.0286 + 0.12);
  return star;
}

function buildRow(side, glass, metal) {
  const row = new THREE.Group();
  row.name = 'ExecutiveBoxes';
  const parts = [], panes = [];
  const pose = new THREE.Matrix4();
  const box = (x, y, z, w, h, d, hex) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).applyMatrix4(pose);
    const color = new THREE.Color(hex);
    const c = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < c.count; i++) c.setXYZ(i, color.r, color.g, color.b);
    g.setAttribute('color', c);
    parts.push(g);
  };
  const navy = 0x102549, steel = 0x25394d, silver = 0x94a9bb;
  let first = 0;
  for (const { x, z, nx, nz, width, count } of suiteRuns(side)) {
    pose.makeRotationY(Math.atan2(nx, nz)).setPosition(x, 0, z);
    box(0, 8.62, -0.21, width, 1.05, 0.67, navy);
    box(0, 8.97, 0.14, width, 0.15, 0.06, 0xe01736);
    box(0, 8.84, 0.14, width, 0.065, 0.06, 0xf2f6ff);
    box(0, 8.12, 0.05, width, 0.12, 0.29, steel);
    box(0, 5.17, -0.12, width, 0.24, 0.62, steel);
    box(0, 5.3, 0.12, width, 0.045, 0.16, silver);
    for (let i = 0; i <= count * 3; i++) {
      const u = width * (i / (count * 3) - 0.5), major = i % 3 === 0;
      box(u, 6.64, 0.05, major ? 0.23 : 0.078, 2.93, major ? 0.21 : 0.10, steel);
      if (major) box(u, 6.64, 0.16, 0.042, 2.94, 0.025, silver);
    }
    const pane = new THREE.PlaneGeometry(width, TOP - SILL).translate(0, (SILL + TOP) / 2, 0);
    const uv = pane.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, first + uv.getX(i) * count);
    panes.push(pane.applyMatrix4(pose));
    first += count;
  }
  // Two draws per side including its corners, plus the single badge on the north stand.
  row.add(new THREE.Mesh(mergeGeometries(parts), metal), new THREE.Mesh(mergeGeometries(panes), glass));
  parts.forEach(g => g.dispose());
  panes.forEach(g => g.dispose());
  if (side < 0) row.add(whiteStar());
  return row;
}

export function buildSkyboxes(cutawaySide) {
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.36 });
  const glass = new THREE.ShaderMaterial({
    vertexShader: glassVertex, fragmentShader: glassFragment,
    uniforms: {
      uDay: { value: 0 },
      uStadium: { value: null },
      uStadiumGain: { value: 0 },
      uBoardColor: { value: new THREE.Color(0) },
      uAbsLight: { value: new THREE.Vector2() },
      // ŻYWE LOŻE (fed by world.js _syncSuites)
      uTime: { value: 0 },
      uGoalPulse: { value: 0 },
      uTension: { value: 0 },
      uVipDetail: { value: 1 },
    },
  });
  return { main: buildRow(-cutawaySide, glass, metal), cutaway: buildRow(cutawaySide, glass, metal), glass };
}
