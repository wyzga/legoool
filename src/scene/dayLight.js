// Time of day for the match: 'night' (the floodlit stadium, exactly as it is built) or 'day', a late
// afternoon: a low warm sun over the main stand (the match cameras' side), to their right, long
// shadows running away across the pitch, the main stand's roof throwing its shade onto the near side,
// blue shade against gold light.
//
//   world.setDaytime('night' | 'day' | 'sunset')
//
// 'sunset' (ZACHÓD) is the day's rig with other numbers (SUNSET_TUNING): the sun low behind the far stand, so
// the figures stand against it with long shadows coming toward the cameras, a violet sky with an orange horizon,
// the floodlights already burning at part power.
//
// Every mood also sets how the light falls off toward the edges of the pitch and the rim of light round the
// figures (MOODS).
//
// Nothing is created per mode: the stadium's own lights are re-aimed and re-coloured (the key light
// becomes the sun, the floodlight spots go out), the sky dome switches to its day shader, lamps and
// LED fittings dim, the stand grade lifts, the minifigs' plastic reflects a day sky. The light count
// stays fixed. Ultra also switches the two night-only spot shadow maps.
//
// Weather stacks on top: weather.js calls apply(cover) whenever the cloud cover changes. Under a
// rain / snow / mist deck the sun fades to a soft grey daylight (faint shadows) and the floodlights
// come back on at part power, as they do on a gloomy afternoon.
import * as THREE from 'three';
import { isParkVenue } from '../game/retroEra.js';
import { reymontaYear } from './reymonta1998.js';
import { SECTOR_LAMP_UNIFORMS } from './sectorLamps.js';
import { setKlocuchPlasticEnvDay, SHADOW_PROXY_MAT, KLOCUCH_RIM, KLOCUCH_WEATHER } from './klocuchFigure.js';

export const DAY_TUNING = {
  // the sun: bearing 0 = due west (-X, screen right for the match cameras), turning toward the main
  // stand (-Z, the cameras' own side: the sun stands over it, to the right); elevation above the horizon. 35 / 26: most of the pitch in the sun, shadows twice
  // a figure's height, the main stand's roof shading the near touchline, its glazing bars a soft grid
  SUN_AZ_DEG: 35,
  SUN_EL_DEG: 26,
  SUN_DIST: 120, // m from the centre spot (a directional light: only the shadow box cares)
  SUN_COLOR: [1.0, 0.8, 0.58],
  SUN_INTENSITY: 3.1,
  SUN_COLOR_CLOUD: [0.86, 0.89, 0.94], // what is left of it under a full deck: soft and grey
  SUN_INTENSITY_CLOUD: 0.7,
  SKY: [0.55, 0.72, 1.0], // hemisphere light: blue from above...
  GROUND: [0.3, 0.36, 0.2], // ...green bounce from below
  HEMI: 0.95,
  SKY_CLOUD: [0.8, 0.84, 0.9],
  GROUND_CLOUD: [0.3, 0.33, 0.27],
  HEMI_CLOUD: 1.5,
  FILL_COLOR: [0.6, 0.75, 1.0], // sky fill from the side away from the sun (cool shade)
  FILL: 0.32,
  FILL_COLOR_CLOUD: [0.8, 0.84, 0.9],
  FILL_CLOUD: 0.45,
  // floodlights by day: off under a clear sky, part power under cloud
  LAMPS_CLOUD: 0.6,
  LAMP_GLASS: 0.12, // an unlit lamp's glass still reads pale (share of its night emissive)
  LED_DAY: 0.35, // decorative LED strips / warm fittings by day (clear .. cloud)
  LED_DAY_CLOUD: 0.75,
  ACCENT_DAY: 0.2, // warm under-roof point lights
  ACCENT_DAY_CLOUD: 0.7,
  SECTOR_LENS: 0.14, // sodium lamps above the sectors: unlit amber glass
  STAND_LIFT: 0.86, // how far the night's stand dimming is taken back (1 = stands as bright as the pitch)
  STAND_SHADE: 1.0, // the stands with the sun behind them sit in their roof's shade
  // shadow box (light space) around the pitch: up to the stands' feet, a figure's height above the turf
  SHADOW_X: 36.5,
  SHADOW_Z: 24.5,
  SHADOW_Y: 3.4,
  SHADOW_NEAR: 12, // from SUN_DIST toward the pitch: the sun-side stands and roof stay inside
  SHADOW_BIAS: -0.0006,
  SHADOW_NORMAL_BIAS: 0.05,
  // grade over the weather's (a clear afternoon is a touch warmer and richer; cloud leaves it alone)
  GRADE: { sat: 1.05, tint: [1.03, 1.0, 0.95], exposure: 1.0, bloom: 0.85 },
  // the sun as a lens-flare source (postfx.js)
  FLARE_COLOR: [1.0, 0.86, 0.62],
  FLARE_DIST: 270, // inside the sky dome (310) and the overcast dome (290), beyond the stadium
  BACKGROUND: 0x9fb4d0,
  TABLE: [0.19, 0.2, 0.2], // the tabletop around the stadium (near black at night)
  TABLE_CLOUD: [0.15, 0.16, 0.17],
};

// ZACHÓD: what differs from the afternoon
export const SUNSET_TUNING = {
  ...DAY_TUNING,
  SUN_AZ_DEG: -38, // round toward the far stand: the figures are lit from behind
  SUN_EL_DEG: 18,
  SUN_COLOR: [1.0, 0.6, 0.33],
  SUN_INTENSITY: 6.4, // (it only grazes the grass)
  SUN_COLOR_CLOUD: [0.72, 0.66, 0.78],
  SUN_INTENSITY_CLOUD: 0.4,
  SKY: [0.6, 0.55, 0.92],
  GROUND: [0.34, 0.24, 0.2],
  HEMI: 0.55,
  SKY_CLOUD: [0.62, 0.62, 0.8],
  GROUND_CLOUD: [0.24, 0.24, 0.24],
  HEMI_CLOUD: 0.8,
  FILL_COLOR: [0.6, 0.62, 1.0],
  FILL: 0.5,
  FILL_COLOR_CLOUD: [0.66, 0.68, 0.9],
  FILL_CLOUD: 0.5,
  LAMPS_CLEAR: 0.34, // the lamps are on already...
  SPOT_K: 0.3, // ...but the sun still wins on the grass: the shadows stay long and dark
  LAMPS_CLOUD: 0.85,
  LED_DAY: 0.8,
  LED_DAY_CLOUD: 0.95,
  ACCENT_DAY: 0.75,
  ACCENT_DAY_CLOUD: 0.9,
  SECTOR_LENS: 0.5,
  STAND_LIFT: 0.45,
  STAND_SHADE: 0.8,
  SHADOW_X: 34,
  SHADOW_Z: 22,
  SHADOW_Y: 2.6,
  SHADOW_NORMAL_BIAS: 0.07,
  GRADE: { sat: 1.1, tint: [1.06, 0.98, 0.96], exposure: 1.0, bloom: 1.05 },
  FLARE_COLOR: [1.0, 0.62, 0.34],
  BACKGROUND: 0x6f5a72,
  TABLE: [0.09, 0.07, 0.09],
  TABLE_CLOUD: [0.07, 0.065, 0.08],
  FOG: 0xa87a72,
  CITY: 0.42, // the neighbourhood: half dark, windows lighting up
};

// The mood on the pitch: pool = [falls off toward the edges 0..1, level in the middle, level at the edges],
// rim = the light round the figures from behind, seen from the camera: its left side, its right side
export const MOODS = Object.freeze({
  night: { pool: [1, 0.8, 0.33], rimL: [0.62, 0.86, 1.3], rimR: [1.2, 1.12, 0.98] },
  nightRain: { pool: [1, 0.88, 0.38], rimL: [0.75, 1.05, 1.6], rimR: [0.95, 1.12, 1.45] },
  day: { pool: [1, 1.0, 0.86], rimL: [0.3, 0.36, 0.44], rimR: [0.55, 0.46, 0.32] },
  dayCloud: { pool: [1, 0.96, 0.74], rimL: [0.3, 0.34, 0.4], rimR: [0.34, 0.36, 0.4] },
  sunset: { pool: [1, 0.98, 0.6], rimL: [0.5, 0.42, 0.8], rimR: [2.1, 1.05, 0.42] },
  sunsetCloud: { pool: [1, 0.9, 0.5], rimL: [0.55, 0.62, 1.0], rimR: [1.1, 0.8, 0.75] },
});

// stadium parts that throw a shadow by day (the clear roof glazing lets the sun through)
// (not the steel trusses and lamp masts: through the glazing they hatch the whole pitch with thin bars)
const CASTER_RE = /^(03_stands|04_facades|06_roof_deck)/;
const FLOOD_LED_RE = /night_led_flood|translamp/;
const DECOR_LED_RE = /night_led_(warm|amber|cyan)/;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

export class DayLight {
  constructor(world) {
    this.world = world;
    this.kind = 'night';
    this.day = false; // (sunset counts as day: the same rig)
    this.sunset = false;
    this.T = DAY_TUNING;
    this.mood = { pool: new THREE.Vector3(0, 1, 1), rimL: new THREE.Color(0, 0, 0), rimR: new THREE.Color(0, 0, 0) };
    this.sunK = 0; // how much direct sun reaches the pitch now (0 at night / under a full deck)
    this.lampK = 1; // floodlight power now
    this.sunDir = new THREE.Vector3();
    this._setSunDir();
    // lens-flare source: a point far along the sun's bearing (hidden by whatever stands in front)
    this.sunPoint = new THREE.Object3D();
    this.sunPoint.name = 'DaySun';
    this.sunFlare = { sprite: this.sunPoint, flareK: 0, omni: true, flareColor: DAY_TUNING.FLARE_COLOR };
    this._flareList = [];
    this._attached = false;
    this._c = new THREE.Color();
    this._c2 = new THREE.Color();
    this._v = new THREE.Vector3();
  }

  _setSunDir() {
    const az = THREE.MathUtils.degToRad(this.T.SUN_AZ_DEG);
    const el = THREE.MathUtils.degToRad(this.T.SUN_EL_DEG);
    this.sunDir.set(-Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el)).normalize();
  }

  /** After the stadium has loaded (and weather.attach()): remember the night as it was built. */
  attach() {
    if (this._attached) return;
    const world = this.world;
    const stadium = world.stadium;
    const key = stadium?.keyLight;
    if (!stadium || !key) return;
    world.scene.add(this.sunPoint);

    const cam = key.shadow.camera;
    this.night = {
      background: world.scene.background?.clone?.() ?? null,
      key: {
        pos: key.position.clone(),
        target: key.target.position.clone(),
        color: key.color.clone(),
        intensity: key.intensity,
        cam: { left: cam.left, right: cam.right, top: cam.top, bottom: cam.bottom, near: cam.near, far: cam.far },
        bias: key.shadow.bias,
        normalBias: key.shadow.normalBias,
      },
      hemiSky: stadium.hemiLight.color.clone(),
      hemiGround: stadium.hemiLight.groundColor.clone(),
      fill: stadium.fillLight ? { color: stadium.fillLight.color.clone(), intensity: stadium.fillLight.intensity } : null,
      spots: (stadium.pitchSpots || []).map((l) => l.intensity),
      accents: (stadium.accentLights || []).map((l) => l.intensity),
      pool: SECTOR_LAMP_UNIFORMS.uSectorPoolColor.value.clone(),
    };

    // emissive LED / lamp-glass materials, stand-grade uniforms, shadow casters
    this.floodLeds = [];
    this.decorLeds = [];
    this.standDims = [];
    this.casters = [];
    const seenMat = new Set();
    const noteMat = (m) => {
      if (!m || seenMat.has(m)) return;
      seenMat.add(m);
      const name = (m.name || '').toLowerCase();
      if (m.emissive && FLOOD_LED_RE.test(name)) this.floodLeds.push({ m, base: m.emissiveIntensity });
      else if (m.emissive && DECOR_LED_RE.test(name)) this.decorLeds.push({ m, base: m.emissiveIntensity });
      const u = m.userData?.sectorLampGrade?.uStandDim;
      if (u) this.standDims.push({ u, night: u.value });
    };
    stadium.group.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) noteMat(m);
      const lname = (o.name || '').toLowerCase();
      if (!o.isInstancedMesh && CASTER_RE.test(lname) && !lname.includes('trans')) this.casters.push(o);
    });
    for (const p of Object.values(stadium.crowd?.kit?.parts || {})) noteMat(p.material);

    const lampMats = stadium.sectorLamps?.mats;
    this.sectorLens = lampMats?.lens ? { m: lampMats.lens, night: lampMats.lens.color.clone() } : null;
    this.sectorHalo = lampMats?.halo ? { u: lampMats.halo.uniforms.uColor, night: lampMats.halo.uniforms.uColor.value.clone() } : null;
    this.sprites = (stadium.floodlightSprites || []).map((fs) => ({ fs, opacity: fs.sprite.material.opacity }));
    const tableMat = stadium.tableFloor?.material;
    this.table = tableMat?.color ? { m: tableMat, night: tableMat.color.clone() } : null;

    // In Match mode the camera-side roof and upper stand are cut away for the cameras, and that is
    // exactly where the sun stands. Their cut triangles stay as shadow-only meshes (drawn into the
    // shadow map and nowhere else), so the roof nobody sees still shades the near side of the pitch.
    this.cutShadows = new THREE.Group();
    this.cutShadows.name = 'DayCutawayShadows';
    this.cutShadows.visible = false;
    stadium.group.updateMatrixWorld(true);
    for (const e of stadium.cutawayEntries || []) {
      const lname = (e.mesh?.name || '').toLowerCase();
      if (!e.cutIndex?.count || !CASTER_RE.test(lname) || lname.includes('trans')) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', e.geo.getAttribute('position'));
      geo.setIndex(e.cutIndex);
      const m = new THREE.Mesh(geo, SHADOW_PROXY_MAT);
      m.name = `${e.mesh.name}_DayShadow`;
      m.castShadow = true;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.matrix.copy(e.mesh.matrixWorld);
      this.cutShadows.add(m);
    }
    world.scene.add(this.cutShadows);
    stadium.onMatchCutaway = () => this._syncCutShadows();

    this._attached = true;
    this._fitShadowBox();
    if (this.day) this.refresh();
  }

  _syncCutShadows() {
    // (the cut-away main stand's shade: not at the training ground, where there is no stand)
    const stadium = this.world.stadium;
    if (this.cutShadows) this.cutShadows.visible = this.day && !this.sunset && Boolean(stadium?.matchCutawayActive) && (!stadium?.venue || stadium.venue === 'stadium');
  }

  /** 'night' | 'day' | 'sunset'. Returns the kind in force. */
  set(kind) {
    const sunset = kind === 'sunset';
    const day = sunset || kind === 'day';
    this.kind = sunset ? 'sunset' : day ? 'day' : 'night';
    if (day === this.day && sunset === this.sunset && this._applied) return this.kind;
    this.day = day;
    if (sunset !== this.sunset) {
      this.sunset = sunset;
      this.T = sunset ? SUNSET_TUNING : DAY_TUNING;
      this._setSunDir();
      this.sunFlare.flareColor = this.T.FLARE_COLOR;
      if (this._attached) this._fitShadowBox();
    }
    this.world.stadium?.setPitchDay?.(day);
    this.refresh();
    return this.kind;
  }

  /** Re-run the whole chain (weather first: its fog / deck / grade have day variants, then apply()). */
  refresh() {
    const weather = this.world.weather;
    if (weather?._attached) weather.setDay(this.day);
    else this.apply(0);
  }

  /** Sources for the lens flares (postfx.js): the lamp heads, and by day the sun in front of them. */
  flareSources() {
    const lamps = this.world.stadium?.floodlightSprites || [];
    if (!this.day) return lamps;
    const list = this._flareList;
    list.length = 0;
    list.push(this.sunFlare);
    for (const l of lamps) list.push(l);
    return list;
  }

  /**
   * Light space box of the day shadow map: the pitch up to the stands' feet, seen from the sun.
   * Anything that shades the pitch lies inside it by construction (parallel light), so the far
   * stand's roof and trusses need nothing more than a near plane that reaches them.
   */
  _fitShadowBox() {
    const T = this.T;
    const f = this._v.copy(this.sunDir).negate(); // the light looks this way
    const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, f).normalize();
    let l = Infinity;
    let r = -Infinity;
    let b = Infinity;
    let t = -Infinity;
    let far = 0;
    const p = new THREE.Vector3();
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const y of [0, T.SHADOW_Y]) {
          p.set(sx * T.SHADOW_X, y, sz * T.SHADOW_Z);
          const x = p.dot(right);
          const yy = p.dot(up);
          l = Math.min(l, x);
          r = Math.max(r, x);
          b = Math.min(b, yy);
          t = Math.max(t, yy);
          far = Math.max(far, T.SUN_DIST + p.dot(f));
        }
      }
    }
    this.dayBox = { left: l, right: r, bottom: b, top: t, near: T.SHADOW_NEAR, far: far + 6 };
  }

  /**
   * Everything that depends on the time of day and the cloud cover (0..1). Called by weather.js at
   * the end of its own apply (it has just written the beams' opacity and the weather grade, which
   * this scales), so call refresh() rather than this.
   */
  apply(cover = 0) {
    this._applied = true;
    if (!this._attached) return;
    const T = this.T;
    const world = this.world;
    const stadium = world.stadium;
    const N = this.night;
    const D = this.day;
    if (stadium.suites) stadium.suites.glass.uniforms.uDay.value = D ? 1 : 0;
    const cloud = D ? smoothstep(0.15, 0.75, cover) : 0; // 0 clear afternoon .. 1 grey daylight
    const sunK = D ? 1 - cloud : 0;
    const dim = D ? this.world.weather?.dayDim ?? 1 : 1; // dusk (weather.js look day.light)
    const lampK = D ? Math.max(T.LAMPS_CLEAR || 0, T.LAMPS_CLOUD * smoothstep(0.3, 0.8, cover), stadium?.dayLamps || 0) : 1;
    this.sunK = sunK;
    this.lampK = lampK;

    // --- the key light: the night's overhead floodlight, or the sun
    const key = stadium?.keyLight;
    if (!key || !stadium.hemiLight) return; // (the stadium is being disposed)
    const cam = key.shadow.camera;
    if (D) {
      key.position.copy(this.sunDir).multiplyScalar(T.SUN_DIST);
      key.target.position.set(0, 0, 0);
      this._c.setRGB(...T.SUN_COLOR).lerp(this._c2.setRGB(...T.SUN_COLOR_CLOUD), cloud);
      key.color.copy(this._c);
      key.intensity = lerp(T.SUN_INTENSITY, T.SUN_INTENSITY_CLOUD, cloud) * dim;
      Object.assign(cam, this.dayBox);
      key.shadow.bias = T.SHADOW_BIAS;
      key.shadow.normalBias = T.SHADOW_NORMAL_BIAS;
    } else {
      key.position.copy(N.key.pos);
      key.target.position.copy(N.key.target);
      key.color.copy(N.key.color);
      key.intensity = N.key.intensity * (world.ultra ? 1.18 : 1);
      Object.assign(cam, N.key.cam);
      key.shadow.bias = N.key.bias;
      key.shadow.normalBias = N.key.normalBias;
    }
    if (world.ultra) {
      key.shadow.bias *= 0.6;
      key.shadow.normalBias *= 0.62;
    }
    cam.updateProjectionMatrix();
    key.target.updateMatrixWorld();
    key.updateMatrixWorld();
    // (at sunset the stands would put the whole pitch in the shade: only the figures and the goals throw one)
    for (const o of this.casters) o.castShadow = D && !this.sunset;
    this._syncCutShadows();

    // --- sky light, fill, floodlight spots, warm accents
    const hemi = stadium.hemiLight;
    if (D) {
      hemi.color.setRGB(...T.SKY).lerp(this._c2.setRGB(...T.SKY_CLOUD), cloud);
      hemi.groundColor.setRGB(...T.GROUND).lerp(this._c2.setRGB(...T.GROUND_CLOUD), cloud);
      hemi.intensity = lerp(T.HEMI, T.HEMI_CLOUD, cloud) * dim;
    } else {
      hemi.color.copy(N.hemiSky);
      hemi.groundColor.copy(N.hemiGround);
      hemi.intensity = stadium._lowLighting ? 0.44 : 0.36; // stadium.setLowEndLighting()
    }
    const fill = stadium.fillLight;
    if (fill && N.fill) {
      if (D) {
        fill.color.setRGB(...T.FILL_COLOR).lerp(this._c2.setRGB(...T.FILL_COLOR_CLOUD), cloud);
        fill.intensity = lerp(T.FILL, T.FILL_CLOUD, cloud) * dim;
      } else {
        fill.color.copy(N.fill.color);
        fill.intensity = N.fill.intensity;
      }
    }
    // Narrow the three overlapping pools. Warm backlight from the far stand, cooler
    // cross-light from the near corners. The daylight rig still follows the cloud cover.
    stadium.setCrossShadows?.(Boolean(world.ultra && !D));
    (stadium.pitchSpots || []).forEach((l, i) => {
      l.angle = world.ultra ? 0.58 : Math.PI / 3.1;
      l.penumbra = world.ultra ? 0.85 : 0.62;
      l.color.setHex(world.ultra ? (i === 2 ? 0xffe6c6 : 0xcaddff) : 0xf6faff);
      l.intensity = N.spots[i] * lampK * (world.ultra ? 1.42 : 1) * (D ? lerp(T.SPOT_K ?? 1, 1, cloud) : 1);
    });
    // The cyan canopy and warm roof lights belong to the modern ground only.
    const accentK = stadium.venue === 'reymonta1979' || isParkVenue(stadium.venue) || reymontaYear(stadium.venue) ? 0 : D ? lerp(T.ACCENT_DAY, T.ACCENT_DAY_CLOUD, cloud) : 1;
    (stadium.accentLights || []).forEach((l, i) => {
      l.intensity = N.accents[i] * accentK;
    });

    // --- sky dome
    const su = stadium.skyDome?.material?.uniforms;
    if (su?.uDay) {
      su.uDay.value = D ? 1 : 0;
      su.uSunDir.value.copy(this.sunDir);
      su.uSun.value = sunK;
      if (su.uDusk) su.uDusk.value = this.sunset ? 1 : 0;
    }
    if (world.scene.background?.isColor && N.background) {
      if (D) world.scene.background.setHex(T.BACKGROUND);
      else world.scene.background.copy(N.background);
    }

    if (this.table) {
      if (D) this.table.m.color.setRGB(...T.TABLE).lerp(this._c2.setRGB(...T.TABLE_CLOUD), cloud);
      else this.table.m.color.copy(this.table.night);
    }
    // the brick neighbourhood (surroundings.js): walls lit by day, windows and street lamps by night
    const cityK = D ? (T.CITY ?? 1) * lerp(1, 0.8, cloud) : 0;
    stadium.surroundings?.setDaylight(cityK);
    stadium.trainingGround?.setDaylight(cityK);
    stadium.oldGround?.setDaylight(cityK);
    stadium.oldGround?.setLamps(lampK);
    stadium.r98Ground?.setDaylight(cityK);
    stadium.r98Ground?.setLamps(lampK);

    // --- lamps: glass, beams (weather.js has just set them for the night), lamp-head glare, flares
    const glassK = Math.max(D ? T.LAMP_GLASS : 1, lampK);
    for (const e of this.floodLeds) e.m.emissiveIntensity = e.base * glassK;
    const ledK = D ? lerp(T.LED_DAY, T.LED_DAY_CLOUD, cloud) : 1;
    for (const e of this.decorLeds) e.m.emissiveIntensity = e.base * ledK;
    const cone = stadium.coneMat?.uniforms?.uOpacity;
    if (cone) cone.value *= lampK;
    for (const s of this.sprites) {
      s.fs.sprite.material.opacity = s.opacity * lampK;
      s.fs.flareK = lampK;
    }
    const sectorK = D ? lerp(0, T.LAMPS_CLOUD, smoothstep(0.3, 0.8, cover)) : 1;
    if (this.sectorLens) this.sectorLens.m.color.copy(this.sectorLens.night).multiplyScalar(Math.max(D ? T.SECTOR_LENS : 1, sectorK));
    if (this.sectorHalo) this.sectorHalo.u.value.copy(this.sectorHalo.night).multiplyScalar(sectorK);
    SECTOR_LAMP_UNIFORMS.uSectorPoolColor.value.copy(N.pool).multiplyScalar(sectorK);

    // --- stands: the night's dimming taken back, the sun-side stands in their own roof's shade
    for (const e of this.standDims) e.u.value = D ? lerp(e.night, 1, T.STAND_LIFT) : e.night;
    const h = Math.hypot(this.sunDir.x, this.sunDir.z) || 1;
    SECTOR_LAMP_UNIFORMS.uStandSun.value.set(this.sunDir.x / h, this.sunDir.z / h, sunK * T.STAND_SHADE, 0);

    // --- the sun as a flare source; what the minifigs' plastic reflects
    this.sunPoint.position.copy(this.sunDir).multiplyScalar(T.FLARE_DIST);
    this.sunPoint.updateMatrixWorld();
    this.sunFlare.flareK = sunK;
    setKlocuchPlasticEnvDay(D, Math.atan2(this.sunDir.z, this.sunDir.x), Math.asin(this.sunDir.y), Math.round(sunK * 5) / 5);

    // --- how the light lies on the pitch, the rim round the figures
    const mA = MOODS[D ? (this.sunset ? 'sunset' : 'day') : 'night'];
    const mB = MOODS[D ? (this.sunset ? 'sunsetCloud' : 'dayCloud') : 'nightRain'];
    const mk = D ? cloud : smoothstep(0.15, 0.75, cover);
    const mood = this.mood;
    mood.pool.fromArray(mA.pool).lerp(this._v.fromArray(mB.pool), mk);
    mood.rimL.fromArray(mA.rimL).lerp(this._c.fromArray(mB.rimL), mk);
    mood.rimR.fromArray(mA.rimR).lerp(this._c.fromArray(mB.rimR), mk);
    // the old grounds and the training pitch are lit as they are: no floodlit pool of today's stadium
    const modern = !stadium.venue || stadium.venue === 'stadium';
    if (!modern) mood.pool.x *= isParkVenue(stadium.venue) || stadium.venue === 'training' ? 0 : 0.6;
    stadium.pitchUniforms?.uBpPool?.value.copy(mood.pool);
    this.syncRim();
    stadium.setPitchRain?.(KLOCUCH_WEATHER.uKfWet.value); // (weather.js: how much of the rain is here)
    if (this.sunset && world.scene.fog && T.FOG != null) world.scene.fog.color.lerp(this._c.setHex(T.FOG), 0.75 * (1 - 0.6 * cloud));

    // --- grade, over the weather's
    const wg = world.postfx?.weatherGrade;
    if (wg && D) {
      const g = T.GRADE;
      wg.sat *= lerp(1, g.sat, sunK);
      wg.tint.set(wg.tint.x * lerp(1, g.tint[0], sunK), wg.tint.y * lerp(1, g.tint[1], sunK), wg.tint.z * lerp(1, g.tint[2], sunK));
      wg.exposure *= lerp(1, g.exposure, sunK);
      wg.bloom *= g.bloom;
    }
    if (wg && world.ultra) {
      wg.sat *= D ? 1.02 : 1.07;
      wg.bloom *= 1.18;
      wg.shaft *= 1.35;
    }
  }

  /** The figures' rim is on in the match only: the menu's cards share their materials. */
  syncRim() {
    const w = this.world;
    const k = w.draftMode || w.rimOff ? 0 : (1 - (w._blackout?.k || 0)) * (w.ultra ? 0.8 : 1);
    KLOCUCH_RIM.uKfRimL.value.copy(this.mood.rimL).multiplyScalar(k);
    KLOCUCH_RIM.uKfRimR.value.copy(this.mood.rimR).multiplyScalar(k);
  }

  getStatus() {
    return { kind: this.kind, sun: +this.sunK.toFixed(2), lamps: +this.lampK.toFixed(2), sunDir: this.sunDir.toArray().map((v) => +v.toFixed(3)) };
  }

  dispose() {
    this.world?.scene?.remove(this.sunPoint);
    if (this.cutShadows) {
      this.world?.scene?.remove(this.cutShadows);
      for (const m of this.cutShadows.children) m.geometry.dispose();
      this.cutShadows = null;
    }
    if (this.world?.stadium) this.world.stadium.onMatchCutaway = null;
    KLOCUCH_RIM.uKfRimL.value.setRGB(0, 0, 0);
    KLOCUCH_RIM.uKfRimR.value.setRGB(0, 0, 0);
    setKlocuchPlasticEnvDay(false);
  }
}
