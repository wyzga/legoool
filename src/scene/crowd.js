import * as THREE from 'three';
import { MATCH_CAMERA_SIDE } from './camera.js';

function createRng(seed = 190606) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Weighted color palettes for Wisla Krakow stadium crowd
const TORSO_COLORS = [
  0xc8102e, 0xc8102e, 0xc8102e, 0xc8102e, // Wisla Red (heavy)
  0xd91e36, 0xa80b23,
  0xf1f5f9, 0xf1f5f9, 0xe8edf5, // White
  0x0a4bc4, 0x0a4bc4, 0x175cd3, // Royal Blue
  0x1d2330, 0x1e3254, // Ultras Black & Night Navy Jacket
];

const ULTRA_TORSO_COLORS = [
  0xc8102e, 0xc8102e, 0xc8102e,
  0xf1f5f9, 0xf1f5f9,
  0x1b2028, 0x141820,
];

const LEG_COLORS = [
  0x1e3a5f, 0x2b4c7e, // Denim jeans
  0x181c24, 0x232832, // Dark trousers
  0x363e4a, // Charcoal
  0xe8edf5, // White match shorts
];

const SKIN_TINTS = [
  0xffffff, // Lightest nougat (keeps base #FFF3E6 cream)
  0xf8e4d2,
  0xf0d5b8,
  0xe2bc95,
  0xc89a70,
];

const HAIR_COLORS = [
  0x241712, // Dark espresso
  0x3d281c, // Chestnut brown
  0x141418, // Jet black
  0x6b472b, // Light brown
  0xc89e52, // Blond
  0x8b929e, // Salt & pepper / silver
];

const CAP_BEANIE_COLORS = [
  0xc8102e, 0xc8102e, // Wisla Red
  0x0a4bc4, // Royal Blue
  0xf1f5f9, // White
  0x1b2028, // Black
  0x152847, // Navy
];

function buildFallbackGeometries() {
  return {
    Fan_LegsSeated: {
      geometry: new THREE.BoxGeometry(0.62, 0.28, 0.56),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }),
      pivotY: 0,
      hasOwnTextureColor: false,
    },
    Fan_Torso: {
      geometry: new THREE.BoxGeometry(0.58, 0.56, 0.32),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }),
      pivotY: 0.56,
      hasOwnTextureColor: false,
    },
    Fan_Arms: {
      geometry: new THREE.BoxGeometry(0.76, 0.42, 0.16),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }),
      pivotY: 0.74,
      hasOwnTextureColor: false,
    },
    Fan_Head: {
      geometry: new THREE.CylinderGeometry(0.22, 0.22, 0.38, 12),
      material: new THREE.MeshStandardMaterial({ color: 0xf6d0ae, roughness: 0.25 }),
      pivotY: 1.08,
      hasOwnTextureColor: true,
    },
    Fan_Hair_Short: {
      geometry: new THREE.SphereGeometry(0.24, 10, 8),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38 }),
      pivotY: 1.30,
      hasOwnTextureColor: false,
    },
    Fan_Cap: {
      geometry: new THREE.SphereGeometry(0.25, 10, 8),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }),
      pivotY: 1.28,
      hasOwnTextureColor: false,
    },
    Fan_Beanie: {
      geometry: new THREE.SphereGeometry(0.25, 10, 8),
      material: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 }),
      pivotY: 1.30,
      hasOwnTextureColor: false,
    },
    Fan_Scarf_Neck: {
      geometry: new THREE.CylinderGeometry(0.25, 0.27, 0.12, 10),
      material: new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.55 }),
      pivotY: 0.85,
      hasOwnTextureColor: true,
    },
    Fan_Raised_Scarf: {
      geometry: new THREE.BoxGeometry(1.16, 0.24, 0.04),
      material: new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.55 }),
      pivotY: 0.74,
      hasOwnTextureColor: true,
    },
  };
}

function generateSeatPlacements() {
  const rand = createRng(19062026);
  const seats = [];

  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  // upperSide: -1 = North upper tier (AU + NE upper corner), +1 = South upper tier (EU + SE/SW
  // upper corners), 0 = never cut. Fans on the match-camera side's upper tier are hidden in
  // Match mode together with the stadium cutaway.
  const addFan = (x, y, z, yaw, { upperSide = 0, isUltra = false } = {}) => {
    // Micro-jitter so crowd feels organic like hand-placed LEGO minifigures
    const jx = (rand() - 0.5) * 0.14;
    const jz = (rand() - 0.5) * 0.12;
    const jy = (rand() - 0.5) * 0.14;
    const scale = 0.95 + rand() * 0.10;

    const rHead = rand();
    const headgear = rHead < 0.45 ? 'hair' : rHead < 0.73 ? 'cap' : 'beanie';
    const hasRaisedScarf = rand() < (isUltra ? 0.34 : 0.14);
    const hasNeckScarf = !hasRaisedScarf && rand() < (isUltra ? 0.76 : 0.58);

    seats.push({
      x: x + jx,
      y,
      z: z + jz,
      yaw: yaw + jy,
      scale,
      upperSide,
      isUltra,
      phase: rand() * Math.PI * 2,
      bobSpeed: 1.9 + rand() * 1.6,
      jumpAmp: 0.34 + rand() * 0.26,
      torsoHex: pick(isUltra ? ULTRA_TORSO_COLORS : TORSO_COLORS),
      legHex: pick(LEG_COLORS),
      skinHex: pick(SKIN_TINTS),
      hairHex: pick(HAIR_COLORS),
      hatHex: pick(CAP_BEANIE_COLORS),
      headgear,
      hasNeckScarf,
      hasRaisedScarf,
    });
  };

  // Helper for rectangular stand tiers
  // North Lower (AL): 5 rows
  for (let r = 0; r < 5; r++) {
    const z = -25.15 - r * 1.715;
    const y = 1.28 + r * 0.835;
    for (let x = -29.6; x <= 29.65; x += 1.54) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue; // stairways
      if (rand() > 0.88) continue;
      addFan(x, y, z, 0);
    }
  }

  // North Upper (AU): 6 rows (hidden in match mode when cameras sit on the North side)
  for (let r = 0; r < 6; r++) {
    const z = -34.05 - r * 1.716;
    const y = 9.95 + r * 1.274;
    for (let x = -29.6; x <= 29.65; x += 1.58) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.84) continue;
      addFan(x, y, z, 0, { upperSide: -1 });
    }
  }

  // East Stand (C — Młyn / Ultras!): 11 rows
  for (let r = 0; r < 11; r++) {
    const x = 37.05 + r * 1.76;
    const y = 1.65 + r * 1.34;
    for (let z = -20.8; z <= 20.85; z += 1.52) {
      if (r <= 1 && Math.abs(z) < 2.2) continue; // players tunnel arch!
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue; // stairways
      if (rand() > 0.92) continue;
      addFan(x, y, z, -Math.PI / 2, { isUltra: true });
    }
  }

  // West Stand (G): 11 rows
  for (let r = 0; r < 11; r++) {
    const x = -37.05 - r * 1.76;
    const y = 1.63 + r * 1.315;
    for (let z = -20.8; z <= 20.85; z += 1.58) {
      if (Math.abs(Math.abs(z) - 10.5) < 0.82) continue;
      if (rand() > 0.82) continue;
      addFan(x, y, z, Math.PI / 2);
    }
  }

  // South Lower (EL): 5 rows (below match cutaway threshold)
  for (let r = 0; r < 5; r++) {
    const z = 25.15 + r * 1.715;
    const y = 1.28 + r * 0.835;
    for (let x = -29.6; x <= 29.65; x += 1.66) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.77) continue;
      addFan(x, y, z, Math.PI);
    }
  }

  // South Upper (EU): 6 rows (hidden in match mode when cameras sit on the South side)
  for (let r = 0; r < 6; r++) {
    const z = 34.05 + r * 1.716;
    const y = 9.95 + r * 1.274;
    for (let x = -29.6; x <= 29.65; x += 1.72) {
      if (Math.abs(x) < 0.85 || Math.abs(Math.abs(x) - 15.2) < 0.85) continue;
      if (rand() > 0.78) continue;
      addFan(x, y, z, Math.PI, { upperSide: 1 });
    }
  }

  // 3 Open Corners (NE [+1,-1], SE [+1,+1], SW [-1,+1]; NW [-1,-1] hosts Okraglak!)
  const corners = [
    { sx: 1, sz: -1 }, // NE
    { sx: 1, sz: 1 },  // SE
    { sx: -1, sz: 1 }, // SW
  ];
  for (const { sx, sz } of corners) {
    // Lower corner rows (4 tiers matching blue seats Y=1.89, 2.73, 3.56, 4.40)
    for (let r = 0; r < 4; r++) {
      const y = 1.89 + r * 0.84;
      const p0x = sx * (35.8 + r * 1.65);
      const p0z = sz * (24.5 + r * 0.45);
      const p1x = sx * (33.4 + r * 0.45);
      const p1z = sz * (25.6 + r * 1.65);
      const count = 6 + r;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        if (rand() > 0.84) continue;
        const fx = THREE.MathUtils.lerp(p0x, p1x, t);
        const fz = THREE.MathUtils.lerp(p0z, p1z, t);
        const yaw = Math.atan2(-fx, -fz);
        addFan(fx, y, fz, yaw);
      }
    }

    // Upper corner rows (5 tiers Y=10.54..15.13; camera-side corners cut cleanly in match mode)
    for (let r = 0; r < 5; r++) {
      const y = 10.54 + r * 1.15;
      const p0x = sx * (43.6 + r * 1.68);
      const p0z = sz * (28.4 + r * 1.35);
      const p1x = sx * (34.4 + r * 1.35);
      const p1z = sz * (34.4 + r * 1.68);
      const count = 8 + r * 2;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        if (rand() > 0.82) continue;
        const fx = THREE.MathUtils.lerp(p0x, p1x, t);
        const fz = THREE.MathUtils.lerp(p0z, p1z, t);
        const yaw = Math.atan2(-fx, -fz);
        addFan(fx, y, fz, yaw, { upperSide: sz });
      }
    }
  }

  return seats;
}

export class StadiumCrowd {
  /** @param {{ cutawaySide?: number }} [opts] long side (-1 North, +1 South) whose upper tier hides in Match mode */
  constructor({ cutawaySide = MATCH_CAMERA_SIDE } = {}) {
    this.cutawaySide = cutawaySide < 0 ? -1 : 1;
    this.mainGroup = new THREE.Group();
    this.mainGroup.name = 'StadiumCrowdMain';

    this.cutawayGroup = new THREE.Group();
    this.cutawayGroup.name = this.cutawaySide < 0 ? 'StadiumCrowdNorthCutaway' : 'StadiumCrowdSouthCutaway';

    this.buckets = [];
    this.disposables = [];

    this.elapsed = 0;
    this.celebrationTimer = 0;
    this.excitementTimer = 0;
    this.nextWaveIn = 11.0;
    this.waveTimer = 0;
    this.matchCutawayActive = false;

    this._shoulderPivotY = 0.74;
    this._scarfPivotY = 0.74;

    // Reusable scratch transform objects (zero per-frame GC churn!)
    this._tmpObj = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
  }

  async init(parentGroup, gltfLoader, manifest) {
    parentGroup.add(this.mainGroup);
    parentGroup.add(this.cutawayGroup);

    const glbPath = manifest?.paths?.fans || `${import.meta.env.BASE_URL}assets/fans.glb`;
    let parts = null;

    try {
      const gltf = await gltfLoader.loadAsync(glbPath);
      parts = this._extractParts(gltf.scene);
    } catch (err) {
      console.warn('[StadiumCrowd] Failed to load fans.glb, using fallback parts:', err);
      parts = buildFallbackGeometries();
    }

    const seats = generateSeatPlacements();
    const mainSeats = [];
    const cutawaySeats = [];
    for (const s of seats) {
      if (s.upperSide === this.cutawaySide) cutawaySeats.push(s);
      else mainSeats.push(s);
    }

    this.buckets.push(this._buildBucket(mainSeats, parts, this.mainGroup));
    this.buckets.push(this._buildBucket(cutawaySeats, parts, this.cutawayGroup));

    this.setMatchCutaway(this.matchCutawayActive);
    this._updateBucketTransforms(this.buckets[0], 0);
    this._updateBucketTransforms(this.buckets[1], 0);
  }

  _extractParts(root) {
    const out = {};
    const names = [
      'Fan_LegsSeated',
      'Fan_Torso',
      'Fan_Arms',
      'Fan_Head',
      'Fan_Hair_Short',
      'Fan_Cap',
      'Fan_Beanie',
      'Fan_Scarf_Neck',
      'Fan_Raised_Scarf',
    ];

    root.updateMatrixWorld(true);
    root.traverse((node) => {
      if (!node.isMesh) return;
      const matched = names.find((n) => node.name === n || node.name.startsWith(n));
      if (!matched) return;

      const geo = node.geometry.clone();
      this.disposables.push(geo);

      const srcMat = Array.isArray(node.material) ? node.material[0] : node.material;
      const mat = srcMat ? srcMat.clone() : new THREE.MeshStandardMaterial({ color: 0xffffff });

      const keepTextureColors =
        matched === 'Fan_Scarf_Neck' || matched === 'Fan_Raised_Scarf';
      if (!keepTextureColors) {
        mat.color.setHex(0xffffff);
      }
      if (matched === 'Fan_Raised_Scarf') {
        mat.side = THREE.DoubleSide;
      }
      mat.needsUpdate = true;
      this.disposables.push(mat);

      out[matched] = {
        geometry: geo,
        material: mat,
        pivotY: node.position?.y || 0,
      };
    });

    if (out.Fan_Arms) this._shoulderPivotY = out.Fan_Arms.pivotY || 0.74;
    if (out.Fan_Raised_Scarf) this._scarfPivotY = out.Fan_Raised_Scarf.pivotY || 0.74;

    // Fill any missing part cleanly from procedural fallback
    const fallback = buildFallbackGeometries();
    for (const k of names) {
      if (!out[k]) {
        out[k] = fallback[k];
        this.disposables.push(fallback[k].geometry, fallback[k].material);
      }
    }

    return out;
  }

  _buildBucket(seats, parts, targetGroup) {
    const count = seats.length;
    const makeMesh = (partKey, indices, colorAccessor = null) => {
      const n = indices.length;
      if (n === 0) return null;
      const part = parts[partKey];
      const im = new THREE.InstancedMesh(part.geometry, part.material, n);
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.name = `${targetGroup.name}_${partKey}`;

      if (colorAccessor) {
        for (let idx = 0; idx < n; idx++) {
          this._tmpColor.setHex(colorAccessor(seats[indices[idx]]));
          im.setColorAt(idx, this._tmpColor);
        }
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }

      targetGroup.add(im);
      this.disposables.push(im);
      return { mesh: im, indices };
    };

    const allIdx = seats.map((_, i) => i);
    const hairIdx = [];
    const capIdx = [];
    const beanieIdx = [];
    const neckScarfIdx = [];
    const raisedScarfIdx = [];

    for (let i = 0; i < count; i++) {
      const s = seats[i];
      if (s.headgear === 'hair') hairIdx.push(i);
      else if (s.headgear === 'cap') capIdx.push(i);
      else beanieIdx.push(i);

      if (s.hasNeckScarf) neckScarfIdx.push(i);
      if (s.hasRaisedScarf) raisedScarfIdx.push(i);
    }

    const meshes = {
      legs: makeMesh('Fan_LegsSeated', allIdx, (s) => s.legHex),
      torso: makeMesh('Fan_Torso', allIdx, (s) => s.torsoHex),
      arms: makeMesh('Fan_Arms', allIdx, (s) => s.torsoHex),
      head: makeMesh('Fan_Head', allIdx, (s) => s.skinHex),
      hair: makeMesh('Fan_Hair_Short', hairIdx, (s) => s.hairHex),
      cap: makeMesh('Fan_Cap', capIdx, (s) => s.hatHex),
      beanie: makeMesh('Fan_Beanie', beanieIdx, (s) => s.hatHex),
      neckScarf: makeMesh('Fan_Scarf_Neck', neckScarfIdx, null),
      raisedScarf: makeMesh('Fan_Raised_Scarf', raisedScarfIdx, null),
    };

    return {
      group: targetGroup,
      seats,
      count,
      meshes,
      // Per-fan computed animation buffers to map into subset InstancedMeshes effortlessly
      fanDy: new Float32Array(count),
      fanArmRotX: new Float32Array(count),
      fanLeanX: new Float32Array(count),
      fanSwayZ: new Float32Array(count),
    };
  }

  setMatchCutaway(enabled) {
    this.matchCutawayActive = Boolean(enabled);
    this.cutawayGroup.visible = !this.matchCutawayActive;
  }

  triggerGoal() {
    this.celebrationTimer = 4.2;
    this.excitementTimer = 0;
  }

  triggerExcitement(level = 0.85) {
    this.excitementTimer = Math.max(this.excitementTimer, 1.55 * Math.min(1.2, level));
  }

  /** Pre-match anthem (intro): scarves held high & still, no wave, no ultras bouncing. */
  setAnthemMode(enabled) {
    this.anthemMode = Boolean(enabled);
    if (this.anthemMode) this.waveTimer = 0;
  }

  update(dt) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.elapsed += step;

    if (this.celebrationTimer > 0) {
      this.celebrationTimer = Math.max(0, this.celebrationTimer - step);
    }
    if (this.excitementTimer > 0) {
      this.excitementTimer = Math.max(0, this.excitementTimer - step);
    }

    // Periodic Mexican stadium wave every ~22s
    if (this.celebrationTimer <= 0 && !this.anthemMode) {
      if (this.waveTimer > 0) {
        this.waveTimer = Math.max(0, this.waveTimer - step);
      } else {
        this.nextWaveIn -= step;
        if (this.nextWaveIn <= 0) {
          this.waveTimer = 5.5;
          this.nextWaveIn = 20 + Math.random() * 8;
        }
      }
    }

    for (const bucket of this.buckets) {
      if (!bucket.group.visible) continue;
      this._updateBucketTransforms(bucket, this.elapsed);
    }
  }

  _updateBucketTransforms(bucket, t) {
    const { seats, count, meshes, fanDy, fanArmRotX, fanLeanX, fanSwayZ } = bucket;
    const isGoal = this.celebrationTimer > 0;
    const isExcited = !isGoal && this.excitementTimer > 0;
    const isWave = !isGoal && this.waveTimer > 0;

    const goalFade = isGoal ? Math.min(1, this.celebrationTimer / 0.8) : 0;
    const excFade = isExcited ? Math.min(1, this.excitementTimer / 0.6) : 0;
    const waveAngleHead = isWave ? (5.5 - this.waveTimer) * 1.45 : 0;

    const obj = this._tmpObj;
    const armPivotY = this._shoulderPivotY;
    const scarfPivotY = this._scarfPivotY;

    // 1. Compute animation parameters per fan once
    for (let i = 0; i < count; i++) {
      const s = seats[i];
      let dy = Math.sin(t * s.bobSpeed + s.phase) * (s.isUltra ? 0.036 : 0.018);
      let armRotX = -0.10 + Math.sin(t * 2.2 + s.phase) * 0.06;
      let leanX = Math.sin(t * s.bobSpeed + s.phase) * 0.03;
      let swayZ = Math.sin(t * 2.8 + s.phase) * 0.04;

      if (this.anthemMode) {
        // Anthem: scarves stretched overhead and held still, everyone else stands calm
        if (s.hasRaisedScarf) armRotX = -2.5 + Math.sin(t * 0.8 + s.phase) * 0.04;
      } else if (s.hasRaisedScarf) {
        // Fans holding up Wisla scarves raise arms & sway scarf rhythmically
        armRotX = -2.38 + Math.sin(t * 3.1 + s.phase) * 0.14;
        dy += Math.max(0, Math.sin(t * 3.8 + s.phase)) * 0.08;
      } else if (s.isUltra && Math.sin(t * 0.45 + s.phase * 0.25) > 0.2) {
        armRotX = -1.65 - Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.65;
        dy += Math.abs(Math.sin(t * 5.2 + s.phase)) * 0.09;
      }

      if (isWave) {
        const theta = Math.atan2(s.z, s.x);
        let delta = theta - (waveAngleHead - Math.PI);
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const waveEnv = Math.exp(-delta * delta * 3.8);
        if (waveEnv > 0.04) {
          dy += waveEnv * 0.34;
          armRotX = THREE.MathUtils.lerp(armRotX, -2.55, waveEnv);
          leanX -= waveEnv * 0.08;
        }
      }

      if (isExcited) {
        const bounce = Math.abs(Math.sin(t * 8.5 + s.phase));
        dy += bounce * 0.24 * excFade;
        armRotX = THREE.MathUtils.lerp(armRotX, -2.15 - bounce * 0.35, excFade);
      }

      if (isGoal) {
        const hop = Math.abs(Math.sin(t * 9.8 + s.phase));
        dy += hop * s.jumpAmp * goalFade;
        armRotX = THREE.MathUtils.lerp(armRotX, -2.42 - Math.sin(t * 11 + s.phase) * 0.28, goalFade);
        leanX = Math.sin(t * 9.8 + s.phase) * 0.10 * goalFade;
        swayZ = Math.cos(t * 7.5 + s.phase) * 0.09 * goalFade;
      }

      fanDy[i] = dy;
      fanArmRotX[i] = armRotX;
      fanLeanX[i] = leanX;
      fanSwayZ[i] = swayZ;
    }

    // 2. Write transforms cleanly per InstancedMesh
    // Legs stay grounded on seat (tiny lift when jumping for goals)
    if (meshes.legs) {
      const im = meshes.legs.mesh;
      for (let i = 0; i < count; i++) {
        const s = seats[i];
        obj.position.set(s.x, s.y + Math.max(0, fanDy[i]) * 0.35, s.z);
        obj.rotation.set(0, s.yaw, 0, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(i, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    // Upper body parts share (x, y + dy, z) & gentle cheer lean
    const bodyKeys = ['torso', 'head', 'hair', 'cap', 'beanie', 'neckScarf'];
    for (const key of bodyKeys) {
      const entry = meshes[key];
      if (!entry) continue;
      const im = entry.mesh;
      const idxs = entry.indices;
      for (let k = 0; k < idxs.length; k++) {
        const i = idxs[k];
        const s = seats[i];
        obj.position.set(s.x, s.y + fanDy[i], s.z);
        obj.rotation.set(fanLeanX[i], s.yaw, fanSwayZ[i] * 0.5, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(k, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    // Arms rotate cleanly around shoulder axle pivot!
    if (meshes.arms) {
      const im = meshes.arms.mesh;
      for (let i = 0; i < count; i++) {
        const s = seats[i];
        obj.position.set(s.x, s.y + fanDy[i] + armPivotY * s.scale, s.z);
        obj.rotation.set(fanArmRotX[i], s.yaw, 0, 'YXZ');
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(i, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    // Raised Wisla scarves sway gently overhead between hands
    if (meshes.raisedScarf) {
      const im = meshes.raisedScarf.mesh;
      const idxs = meshes.raisedScarf.indices;
      for (let k = 0; k < idxs.length; k++) {
        const i = idxs[k];
        const s = seats[i];
        obj.position.set(s.x, s.y + fanDy[i] + scarfPivotY * s.scale, s.z);
        obj.rotation.set(
          Math.sin(t * 3.1 + s.phase) * 0.10,
          s.yaw,
          fanSwayZ[i] * 1.4,
          'YXZ'
        );
        obj.scale.setScalar(s.scale);
        obj.updateMatrix();
        im.setMatrixAt(k, obj.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const d of this.disposables) {
      d?.dispose?.();
    }
    this.disposables.length = 0;
    this.buckets.length = 0;
    this.mainGroup.parent?.remove(this.mainGroup);
    this.cutawayGroup.parent?.remove(this.cutawayGroup);
  }
}
