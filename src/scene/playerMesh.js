import * as THREE from 'three';

const TARGET_MINIFIG_HEIGHT = 2.35;

const SKIN_HEX_FALLBACK = {
  fair_nougat: '#F6D0AE',
  light_nougat: '#F2C89E',
  warm_tan: '#E7B78C',
  deep_brown: '#6A3F28',
  very_deep_brown: '#52301E',
};

const KIT_BASE_HEX = {
  red: '#A60615',
  blue: '#0340A8',
  gk: '#FF1B8D',
};

const GK_GLOVE_HEX = '#1B2028';

function createSoftShadowTex() {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.56)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNametagSprite(playerData, team, isGkKit) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const num = playerData?.num ? `#${playerData.num}` : '';
  const label = (playerData?.surname || playerData?.display || 'WISŁA').toUpperCase();
  const fullText = num ? `${num} ${label}` : label;

  ctx.font = '900 25px "Segoe UI", Arial, sans-serif';
  const textW = Math.min(220, ctx.measureText(fullText).width);
  const pillW = Math.max(112, textW + 38);
  const pillH = 42;
  const x0 = (256 - pillW) / 2;
  const y0 = 11;

  // High-contrast rounded obsidian pill so teammate tags pop cleanly over bright green turf
  const r = 11;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.lineTo(x0 + pillW - r, y0);
  ctx.quadraticCurveTo(x0 + pillW, y0, x0 + pillW, y0 + r);
  ctx.lineTo(x0 + pillW, y0 + pillH - r);
  ctx.quadraticCurveTo(x0 + pillW, y0 + pillH, x0 + pillW - r, y0 + pillH);
  ctx.lineTo(x0 + r, y0 + pillH);
  ctx.quadraticCurveTo(x0, y0 + pillH, x0, y0 + pillH - r);
  ctx.lineTo(x0, y0 + r);
  ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
  ctx.closePath();

  ctx.fillStyle = 'rgba(4, 7, 16, 0.94)';
  ctx.fill();

  const accent = team === 'red' ? '#f21f3d' : '#2e86ff';
  ctx.strokeStyle = isGkKit ? '#ff46aa' : accent;
  ctx.lineWidth = 3.0;
  ctx.stroke();

  // Left team color tab
  ctx.fillStyle = accent;
  ctx.fillRect(x0 + 5, y0 + 7, 6, pillH - 14);

  // Crisp text with subtle dark drop-shadow
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
  ctx.shadowBlur = 4;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fullText, 128 + 3, y0 + pillH / 2 + 1, pillW - 22);
  ctx.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.position.set(0, TARGET_MINIFIG_HEIGHT + 0.68, 0);
  sprite.renderOrder = 10;
  return { sprite, tex, mat };
}

function createShotArcMesh() {
  const segs = 32;
  const geo = new THREE.RingGeometry(1.18, 1.44, segs, 1, 0, Math.PI * 1.4);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffe045,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.036;
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
}

function createFacingArrow() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.52);
  shape.lineTo(0.32, 0.0);
  shape.lineTo(0, 0.14);
  shape.lineTo(-0.32, 0.0);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  // Orient in XZ plane pointing along +X (matching default gameplay yaw=0 -> +X; rotated cleanly by modelYawOffset!)
  geo.rotateX(Math.PI / 2);
  // After rotateX(+PI/2), local (0, +0.52, 0) becomes (0, 0, +0.52) -> points toward +Z!
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffdf4d,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0.038, 1.18);
  mesh.renderOrder = 4;
  return mesh;
}

function wrapAngleDiff(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function getTexKey(playerData) {
  if (playerData?.texKey) return playerData.texKey;
  const idxStr = String(playerData?.idx ?? 1).padStart(2, '0');
  return `${idxStr}_${playerData?.slug || 'player'}`;
}

function buildFallbackMinifigRig() {
  const root = new THREE.Group();
  root.name = 'FallbackMinifig';

  const makeBox = (name, w, h, d, color) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.22 })
    );
    m.name = name;
    return m;
  };

  const hips = makeBox('Hips', 0.015, 0.004, 0.008, 0xf4f5f7);
  hips.position.y = 0.014;
  root.add(hips);

  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  legL.position.set(0.004, 0.01, 0);
  const legLM = makeBox('Leg_L_Mesh', 0.0068, 0.013, 0.008, 0xf4f5f7);
  legLM.position.y = -0.0035;
  legL.add(legLM);
  root.add(legL);

  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  legR.position.set(-0.004, 0.01, 0);
  const legRM = makeBox('Leg_R_Mesh', 0.0068, 0.013, 0.008, 0xf4f5f7);
  legRM.position.y = -0.0035;
  legR.add(legRM);
  root.add(legR);

  const torso = makeBox('Torso', 0.0145, 0.0126, 0.008, 0xa60615);
  torso.position.y = 0.022;
  root.add(torso);

  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  armL.position.set(0.009, 0.0265, 0);
  const armLM = makeBox('Arm_L_Mesh', 0.0042, 0.011, 0.0042, 0xa60615);
  armLM.position.y = -0.005;
  armL.add(armLM);
  const handL = makeBox('Hand_L', 0.0035, 0.0035, 0.0035, 0xf2c89e);
  handL.position.y = -0.011;
  armL.add(handL);
  root.add(armL);

  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  armR.position.set(-0.009, 0.0265, 0);
  const armRM = makeBox('Arm_R_Mesh', 0.0042, 0.011, 0.0042, 0xa60615);
  armRM.position.y = -0.005;
  armR.add(armRM);
  const handR = makeBox('Hand_R', 0.0035, 0.0035, 0.0035, 0xf2c89e);
  handR.position.y = -0.011;
  armR.add(handR);
  root.add(armR);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.0293, 0);
  const headM = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0051, 0.0051, 0.009, 20),
    new THREE.MeshStandardMaterial({ color: 0xf2c89e, roughness: 0.22 })
  );
  headM.position.y = 0.0045;
  head.add(headM);
  root.add(head);

  return root;
}

export class LegoPlayerVisual {
  constructor({
    id,
    team,
    slot,
    isGK,
    playerData,
    modelRoot,
    rigNodes,
    modelFacingYawOffset,
    limbSwingSign,
    shadowTex,
  }) {
    this.id = id;
    this.team = team;
    this.slot = slot;
    this.isGK = Boolean(isGK);
    this.isGkKit = Boolean(isGK || slot === 0 || playerData?.pos === 'Bramkarze');
    this.playerData = playerData;

    this.root = new THREE.Group();
    this.root.name = `Player_${team}_${slot}_${playerData?.slug || 'p'}`;

    // Outer yaw container (local +Z = player's forward facing direction!)
    this.yawGroup = new THREE.Group();
    this.root.add(this.yawGroup);

    // Body animation pivot (handles bobbing, tackle lunge lean, GK dive stretch)
    this.bodyPivot = new THREE.Group();
    this.yawGroup.add(this.bodyPivot);

    // Model orientation wrapper so local +Z is ALWAYS facing forward regardless of GLB export axis
    this.modelAlign = new THREE.Group();
    this.modelAlign.rotation.y = modelFacingYawOffset;
    this.modelAlign.add(modelRoot);
    this.bodyPivot.add(this.modelAlign);

    this.nodes = rigNodes;
    this.limbSwingSign = limbSwingSign;

    // Ground contact shadow
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.02;
    this.root.add(this.shadowMesh);

    // Controlled Red player ring + facing arrow + shot power arc
    this.controlRingGroup = new THREE.Group();
    this.controlRingGroup.visible = false;
    this.yawGroup.add(this.controlRingGroup);

    const ringGeo = new THREE.RingGeometry(0.92, 1.14, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.controlRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd54a,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.controlRingMesh = new THREE.Mesh(ringGeo, this.controlRingMat);
    this.controlRingMesh.position.y = 0.03;
    this.controlRingMesh.renderOrder = 3;
    this.controlRingGroup.add(this.controlRingMesh);

    this.facingArrow = createFacingArrow();
    this.controlRingGroup.add(this.facingArrow);

    this.shotArcMesh = createShotArcMesh();
    this.controlRingGroup.add(this.shotArcMesh);
    this._lastShotCharge = -1;

    // Teammate pass-target ring
    const passGeo = new THREE.RingGeometry(0.9, 1.1, 32);
    passGeo.rotateX(-Math.PI / 2);
    this.passRingMat = new THREE.MeshBasicMaterial({
      color: 0x62f2ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.passRingMesh = new THREE.Mesh(passGeo, this.passRingMat);
    this.passRingMesh.position.y = 0.028;
    this.passRingMesh.visible = false;
    this.passRingMesh.renderOrder = 3;
    this.root.add(this.passRingMesh);

    // Subtle team badge ring (always shown on GKs so Pink Red-GK vs Blue-GK is instant; also subtle on ball carrier)
    const teamGeo = new THREE.RingGeometry(0.84, 1.0, 28);
    teamGeo.rotateX(-Math.PI / 2);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      color: team === 'red' ? 0xe51937 : 0x267dff,
      transparent: true,
      opacity: this.isGkKit ? 0.72 : 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.teamRingMesh = new THREE.Mesh(teamGeo, this.teamRingMat);
    this.teamRingMesh.position.y = 0.025;
    this.teamRingMesh.visible = this.isGkKit;
    this.teamRingMesh.renderOrder = 2;
    this.root.add(this.teamRingMesh);

    // Lightweight sprite nametag
    const tag = createNametagSprite(playerData, team, this.isGkKit);
    this.nametagSprite = tag.sprite;
    this.nametagTex = tag.tex;
    this.nametagMat = tag.mat;
    this.root.add(this.nametagSprite);

    // Smoothed animation state
    this.curYaw = team === 'red' ? Math.PI / 2 : -Math.PI / 2;
    this.hasSynced = false;
    this.stridePhase = Math.random() * Math.PI * 2;
    this.curLegL = 0;
    this.curLegR = 0;
    this.curArmL = 0;
    this.curArmR = 0;
    this.curArmSpreadL = 0;
    this.curArmSpreadR = 0;
    this.curBodyY = 0;
    this.curBodyPitch = 0;
    this.curBodyRoll = 0;
    this.curHeadYaw = 0;
    this.ownedMaterials = [];
  }

  _updateShotArc(charge) {
    const c = Math.max(0, Math.min(1, charge || 0));
    if (c < 0.02) {
      this.shotArcMesh.visible = false;
      this._lastShotCharge = 0;
      return;
    }
    this.shotArcMesh.visible = true;
    if (Math.abs(c - this._lastShotCharge) > 0.025) {
      this._lastShotCharge = c;
      this.shotArcMesh.geometry.dispose();
      const span = Math.max(0.15, c * Math.PI * 1.65);
      const startAngle = -Math.PI / 2 - span * 0.5;
      const geo = new THREE.RingGeometry(1.18, 1.48, 28, 1, startAngle, span);
      geo.rotateX(-Math.PI / 2);
      this.shotArcMesh.geometry = geo;
    }
    // Shift gold -> orange -> blazing crimson as shot power fills
    if (c < 0.55) {
      this.shotArcMesh.material.color.setRGB(1.0, 0.88 - c * 0.6, 0.25 - c * 0.3);
    } else {
      const t = (c - 0.55) / 0.45;
      this.shotArcMesh.material.color.setRGB(1.0, 0.55 * (1 - t), 0.12);
    }
  }

  sync(
    state,
    dt,
    { shotCharge = 0, incomingPass = false, ballPos = null, elapsed = 0, yawConvention = 'z_forward' } = {}
  ) {
    if (!state) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    const px = state.pos?.x ?? 0;
    const py = Math.max(0, state.pos?.y ?? 0);
    const pz = state.pos?.z ?? 0;

    const jumpDist = Math.hypot(px - this.root.position.x, pz - this.root.position.z);
    if (!this.hasSynced || jumpDist > 6.5) {
      this.root.position.set(px, py, pz);
      this.hasSynced = true;
    } else {
      const posAlpha = 1 - Math.exp(-26 * step);
      this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, px, posAlpha);
      this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, py, posAlpha);
      this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, pz, posAlpha);
    }

    // Convert gameplay yaw to Three.js rotation.y where local +Z points forward:
    // If yaw=0 faces +X (vx = cos(yaw), vz = sin(yaw)), Three.js local +Z rotated by rotY points to (sin(rotY), 0, cos(rotY))
    // => sin(rotY) = cos(yaw), cos(rotY) = sin(yaw) => rotY = PI/2 - yaw!
    // If yaw=0 faces +Z (vx = sin(yaw), vz = cos(yaw)), rotY = yaw.
    const rawYaw = Number.isFinite(state.yaw) ? state.yaw : 0;
    const targetRotY = yawConvention === 'z_forward' ? rawYaw : Math.PI / 2 - rawYaw;

    const diff = wrapAngleDiff(targetRotY, this.curYaw);
    this.curYaw += diff * (1 - Math.exp(-18 * step));
    this.yawGroup.rotation.y = this.curYaw;

    // Determine procedural LEGO pose
    const speed =
      Number.isFinite(state.speed)
        ? state.speed
        : Math.hypot(state.vel?.x || 0, state.vel?.z || 0);
    const anim = (state.animState || 'idle').toLowerCase();
    const kickT = state.kickTimer || 0;
    const tackleT = state.tackleTimer || 0;
    const diveDir = state.diveDir || 0;
    const gkPose = state.gkPose || null;
    let diveSnap = false;

    let tLegL = 0;
    let tLegR = 0;
    let tArmL = 0;
    let tArmR = 0;
    let tSpreadL = 0;
    let tSpreadR = 0;
    let tBodyY = 0;
    let tPitch = 0;
    let tRoll = 0;
    let tHeadY = 0;

    if (anim === 'celebrate' || anim === 'celebration') {
      const t = (state.animTime || elapsed) * 8.2;
      const hop = Math.abs(Math.sin(t));
      tBodyY = hop * 0.56;
      tArmL = -2.65 + Math.sin(t * 2) * 0.18;
      tArmR = -2.65 - Math.sin(t * 2) * 0.18;
      tSpreadL = 0.35;
      tSpreadR = -0.35;
      tLegL = Math.sin(t) * 0.48;
      tLegR = -Math.sin(t) * 0.48;
      tHeadY = Math.sin(t * 0.5) * 0.32;
    } else if (gkPose === 'smother') {
      // Spread at the attacker's feet: thrown forward, arms out low
      tBodyY = 0.12;
      tPitch = 1.32;
      tArmL = -2.7;
      tArmR = -2.7;
      tSpreadL = 0.55;
      tSpreadR = -0.55;
      tLegL = 0.25;
      tLegR = 0.1;
      diveSnap = true;
    } else if (anim === 'dive' || Math.abs(diveDir) > 0.1) {
      const dir = Math.sign(diveDir || 1);
      // Roll toward the dive side: positive roll tips the head toward world (-cos(rotY), sin(rotY)) on XZ
      const s = Math.sin(this.curYaw);
      const rollSign = Math.abs(s) > 0.2 ? Math.sign(s * dir) : this.team === 'red' ? dir : -dir;
      const lying = gkPose === 'down';
      // Engine stretch angle (rad from vertical) ramps over the first part of the dive
      const theta = lying ? 1.5 : Math.max(0.7, state.gkDiveTheta || 1.25);
      const prog = lying ? 1 : Math.min(1, (state.gkDiveElapsed || 0) / 0.3);
      tRoll = rollSign * theta * (0.35 + 0.65 * prog);
      tBodyY = lying ? 0.08 : 0.12 + (state.gkDiveLift || 0) * prog;
      tPitch = 0.08;
      // Fully stretched: both arms reaching past the head toward the ball
      tArmL = -2.95;
      tArmR = -2.95;
      tSpreadL = 0.12;
      tSpreadR = -0.12;
      tLegL = 0.22;
      tLegR = -0.18;
      tHeadY = 0;
      diveSnap = !lying;
    } else if (gkPose === 'set' || gkPose === 'block') {
      // Keeper's set position: low centre of gravity, gloves out
      const spread = gkPose === 'block' ? 0.95 : 0.6;
      tBodyY = -0.14;
      tPitch = 0.18;
      tArmL = -0.75;
      tArmR = -0.75;
      tSpreadL = spread;
      tSpreadR = -spread;
      tLegL = 0.32;
      tLegR = -0.32;
    } else if (gkPose === 'hold' && state.hasBall) {
      // Cradling the ball after a catch
      tArmL = -1.35;
      tArmR = -1.35;
      tSpreadL = -0.12;
      tSpreadR = 0.12;
      tBodyY = 0.02;
    } else if (anim === 'tackle' || tackleT > 0.02) {
      tBodyY = -0.18;
      tPitch = -0.48;
      tLegR = -1.18;
      tLegL = 0.65;
      tArmL = 0.55;
      tArmR = -0.75;
      tSpreadL = 0.45;
      tSpreadR = -0.45;
    } else if (anim === 'kick' || anim === 'shoot' || anim === 'pass' || kickT > 0.02) {
      // Snappy kick follow-through swing
      const k = Math.min(1, kickT > 0 ? kickT / 0.28 : 0.7);
      const swing = Math.sin((1 - k) * Math.PI);
      tLegR = -1.25 * swing + 0.55 * (1 - swing);
      tLegL = 0.35 * swing;
      tArmL = -0.95 * swing;
      tArmR = 0.65 * swing;
      tPitch = 0.14 * swing;
      tBodyY = 0.08 * swing;
    } else if (speed > 0.45 || anim === 'run' || anim === 'sprint' || anim === 'dribble') {
      const sprintBoost = anim === 'sprint' || speed > 10.5 ? 1.28 : 1.0;
      const cadence = THREE.MathUtils.clamp(speed * 1.18, 4.5, 16.5);
      this.stridePhase += step * cadence;
      const s = Math.sin(this.stridePhase);
      const amp = THREE.MathUtils.clamp(speed / 10.0, 0.32, 1.0) * sprintBoost;

      tLegL = s * 0.88 * amp;
      tLegR = -s * 0.88 * amp;
      tArmL = -s * 0.78 * amp;
      tArmR = s * 0.78 * amp;
      tBodyY = Math.abs(Math.cos(this.stridePhase)) * 0.11 * amp;
      tPitch = 0.13 * amp;
      tSpreadL = 0.08;
      tSpreadR = -0.08;
    } else {
      // Idle / athletic ready stance
      const breath = Math.sin(elapsed * 2.6 + this.slot * 1.1);
      tBodyY = breath * 0.022;
      tArmL = -0.14 + breath * 0.04;
      tArmR = -0.14 - breath * 0.04;
      tSpreadL = this.isGK ? 0.24 : 0.08;
      tSpreadR = this.isGK ? -0.24 : -0.08;
      tHeadY = Math.sin(elapsed * 1.1 + this.slot * 2.3) * 0.16;
    }

    // Dives snap out faster so the stretch reads at full speed
    const jAlpha = 1 - Math.exp(-(diveSnap ? 30 : 20) * step);
    this.curLegL = THREE.MathUtils.lerp(this.curLegL, tLegL, jAlpha);
    this.curLegR = THREE.MathUtils.lerp(this.curLegR, tLegR, jAlpha);
    this.curArmL = THREE.MathUtils.lerp(this.curArmL, tArmL, jAlpha);
    this.curArmR = THREE.MathUtils.lerp(this.curArmR, tArmR, jAlpha);
    this.curArmSpreadL = THREE.MathUtils.lerp(this.curArmSpreadL, tSpreadL, jAlpha);
    this.curArmSpreadR = THREE.MathUtils.lerp(this.curArmSpreadR, tSpreadR, jAlpha);
    this.curBodyY = THREE.MathUtils.lerp(this.curBodyY, tBodyY, jAlpha);
    this.curBodyPitch = THREE.MathUtils.lerp(this.curBodyPitch, tPitch, jAlpha);
    this.curBodyRoll = THREE.MathUtils.lerp(this.curBodyRoll, tRoll, jAlpha);
    this.curHeadYaw = THREE.MathUtils.lerp(this.curHeadYaw, tHeadY, jAlpha);

    const sign = this.limbSwingSign;
    if (this.nodes.legL) this.nodes.legL.rotation.x = this.curLegL * sign;
    if (this.nodes.legR) this.nodes.legR.rotation.x = this.curLegR * sign;
    if (this.nodes.armL) {
      this.nodes.armL.rotation.x = this.curArmL * sign;
      this.nodes.armL.rotation.z = this.curArmSpreadL * sign;
    }
    if (this.nodes.armR) {
      this.nodes.armR.rotation.x = this.curArmR * sign;
      this.nodes.armR.rotation.z = this.curArmSpreadR * sign;
    }
    if (this.nodes.head) {
      this.nodes.head.rotation.y = this.curHeadYaw;
    }

    this.bodyPivot.position.y = this.curBodyY;
    this.bodyPivot.rotation.x = this.curBodyPitch;
    this.bodyPivot.rotation.z = this.curBodyRoll;

    // Ground shadow reacts gently to jumps / dives
    const lift = Math.max(0, this.curBodyY + py);
    const shScale = 1 + lift * 0.25;
    this.shadowMesh.scale.set(shScale, shScale, 1);
    this.shadowMat.opacity = 0.52 / (1 + lift * 0.55);

    // Controlled player indicator ring + shot-power arc
    const isCtrl = Boolean(state.isControlled);
    this.controlRingGroup.visible = isCtrl;
    if (isCtrl) {
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.045;
      this.controlRingMesh.scale.set(pulse, pulse, 1);
      this._updateShotArc(shotCharge);
    }

    // Teammate pass-target ring
    const isPassTgt = Boolean(state.isPassTarget) && !isCtrl;
    this.passRingMesh.visible = isPassTgt;
    if (isPassTgt) {
      const pPulse = 1 + Math.sin(elapsed * 8.0) * 0.06;
      this.passRingMesh.scale.set(pPulse, pPulse, 1);
    }

    // Team ring (always visible on GKs so pink kit teams are super clear; subtle on ball carrier)
    if (this.isGkKit) {
      this.teamRingMesh.visible = !isCtrl;
      this.teamRingMat.opacity = 0.78;
    } else if (state.hasBall && !isCtrl) {
      this.teamRingMesh.visible = true;
      this.teamRingMat.opacity = 0.65;
    } else {
      this.teamRingMesh.visible = false;
    }

    // Nametag: only over the player we control, and over the teammate a pass is
    // travelling to (so the name pops up just before we receive it). Short fades.
    const wantTag = isCtrl || incomingPass;
    const tagRate = wantTag ? 14 : 9;
    this._tagAlpha = this._tagAlpha ?? 0;
    this._tagAlpha += ((wantTag ? 1 : 0) - this._tagAlpha) * (1 - Math.exp(-tagRate * step));
    if (!wantTag && this._tagAlpha < 0.02) this._tagAlpha = 0;
    this.nametagSprite.visible = this._tagAlpha > 0;
    this.nametagMat.opacity = 0.98 * this._tagAlpha;

    // Optional external pose (goal celebrations, see celebrations.js): runs last, may replace the above
    if (typeof this.poseOverride === 'function') this.poseOverride(this, step);
  }

  dispose() {
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    this.controlRingMesh.geometry.dispose();
    this.controlRingMat.dispose();
    this.facingArrow.geometry.dispose();
    this.facingArrow.material.dispose();
    this.shotArcMesh.geometry.dispose();
    this.shotArcMesh.material.dispose();
    this.passRingMesh.geometry.dispose();
    this.passRingMat.dispose();
    this.teamRingMesh.geometry.dispose();
    this.teamRingMat.dispose();
    this.nametagTex.dispose();
    this.nametagMat.dispose();
    for (const m of this.ownedMaterials) {
      m?.dispose?.();
    }
    this.ownedMaterials.length = 0;
  }
}

export class PlayerMeshFactory {
  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    this.texLoader = new THREE.TextureLoader();
    this.texCache = new Map();

    this.baseMinifig = null;
    this.hairLibrary = new Map();
    this.defaultHairName = null;

    this.manifest = null;
    this.gkManifest = null;
    this.shadowTex = createSoftShadowTex();

    this.scaleFactor = 58.0;
    this.soleOffsetY = 0;
    this.modelFacingYawOffset = 0;
    this.limbSwingSign = 1;
  }

  async init(gltfLoader, manifest, gkManifest = null) {
    this.manifest = manifest || {};
    this.gkManifest = gkManifest || null;

    const minifigPath =
      manifest?.paths?.minifigBase ||
      manifest?.paths?.minifig ||
      manifest?.minifig?.path ||
      `${import.meta.env.BASE_URL}assets/minifig-base.glb`;
    const hairsPath =
      manifest?.paths?.hairs ||
      manifest?.hairs?.path ||
      `${import.meta.env.BASE_URL}assets/hairs.glb`;

    // Determine facing offset so local +Z is ALWAYS player's forward facing direction
    const facing = String(
      manifest?.minifig?.facingAxis ||
        manifest?.minifig?.facing ||
        manifest?.minifigFacing ||
        '+Z'
    )
      .trim()
      .toUpperCase();

    if (facing === '+Z' || facing === 'Z') {
      this.modelFacingYawOffset = 0;
      this.limbSwingSign = 1;
    } else if (facing === '-Z') {
      this.modelFacingYawOffset = Math.PI;
      this.limbSwingSign = -1;
    } else if (facing === '+X' || facing === 'X') {
      this.modelFacingYawOffset = -Math.PI / 2;
      this.limbSwingSign = 1;
    } else if (facing === '-X') {
      this.modelFacingYawOffset = Math.PI / 2;
      this.limbSwingSign = -1;
    }

    // Load minifig-base.glb and hairs.glb in parallel
    const [minifigRes, hairsRes] = await Promise.allSettled([
      gltfLoader.loadAsync(minifigPath),
      gltfLoader.loadAsync(hairsPath),
    ]);

    if (minifigRes.status === 'fulfilled') {
      this.baseMinifig = minifigRes.value.scene;
      this.baseMinifig.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(this.baseMinifig);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (Number.isFinite(manifest?.minifig?.scaleToGame235) && manifest.minifig.scaleToGame235 > 0) {
        this.scaleFactor = manifest.minifig.scaleToGame235;
      } else {
        const measuredH =
          manifest?.minifig?.height ||
          manifest?.minifigHeight ||
          (size.y > 0.001 ? size.y : 0.0396);
        this.scaleFactor = TARGET_MINIFIG_HEIGHT / measuredH;
      }
      this.soleOffsetY = -box.min.y * this.scaleFactor;
    } else {
      console.warn('[PlayerMeshFactory] Failed to load minifig-base.glb, using fallback rig:', minifigRes.reason);
      this.baseMinifig = buildFallbackMinifigRig();
      this.scaleFactor = TARGET_MINIFIG_HEIGHT / 0.0396;
      this.soleOffsetY = 0;
    }

    if (hairsRes.status === 'fulfilled') {
      const hairScene = hairsRes.value.scene;
      hairScene.updateMatrixWorld(true);
      hairScene.children.forEach((child) => {
        const key = (child.name || '').trim();
        if (key) {
          this.hairLibrary.set(key, child);
          this.hairLibrary.set(key.toLowerCase(), child);
          if (!this.defaultHairName) this.defaultHairName = key;
        }
      });
      if (this.hairLibrary.size === 0) {
        hairScene.traverse((node) => {
          if (node !== hairScene && (node.isMesh || node.children.length > 0) && node.name) {
            const k = node.name.trim();
            if (!this.hairLibrary.has(k)) {
              this.hairLibrary.set(k, node);
              this.hairLibrary.set(k.toLowerCase(), node);
              if (!this.defaultHairName) this.defaultHairName = k;
            }
          }
        });
      }
    } else {
      console.warn('[PlayerMeshFactory] Failed to load hairs.glb:', hairsRes.reason);
    }
  }

  _getTextureExt() {
    return (
      this.manifest?.texExtension ||
      this.manifest?.textures?.ext ||
      this.manifest?.texExt ||
      'png'
    ).replace(/^\./, '');
  }

  _getTexBaseDir(kit) {
    if (kit === 'gk') {
      return (
        this.gkManifest?.basePath ||
        this.manifest?.kits?.gk?.texDir ||
        this.manifest?.paths?.texGkDir ||
        `${import.meta.env.BASE_URL}assets/gk`
      ).replace(/\/$/, '');
    }
    if (kit === 'blue') {
      return (
        this.manifest?.kits?.blue?.texDir ||
        this.manifest?.paths?.texBlueDir ||
        `${import.meta.env.BASE_URL}assets/tex/blue`
      ).replace(/\/$/, '');
    }
    return (
      this.manifest?.kits?.red?.texDir ||
      this.manifest?.paths?.texRedDir ||
      `${import.meta.env.BASE_URL}assets/tex/red`
    ).replace(/\/$/, '');
  }

  _loadTexture(url, wrapRepeat = false) {
    const cacheKey = `${url}|${wrapRepeat ? 'R' : 'C'}`;
    if (this.texCache.has(cacheKey)) {
      return this.texCache.get(cacheKey);
    }
    const tex = this.texLoader.load(
      url,
      (loaded) => {
        loaded.needsUpdate = true;
      },
      undefined,
      () => {
        // Silent fallback if an optional texture is missing
      }
    );
    // CRITICAL for Blender glTF UVs: glTF uses flipY = false!
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.wrapS = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.texCache.set(cacheKey, tex);
    return tex;
  }

  _findNode(root, candidates) {
    const lowerSet = candidates.map((c) => c.toLowerCase());
    let exactMatch = null;
    let partialMatch = null;
    root.traverse((n) => {
      if (exactMatch) return;
      const ln = (n.name || '').toLowerCase();
      for (const c of lowerSet) {
        if (ln === c) {
          exactMatch = n;
          return;
        }
        if (!partialMatch && ln.includes(c)) {
          partialMatch = n;
        }
      }
    });
    return exactMatch || partialMatch;
  }

  createPlayerVisual({ id, team, slot, isGK, playerData }) {
    const clone = this.baseMinifig.clone(true);
    clone.scale.setScalar(this.scaleFactor);
    clone.position.y = this.soleOffsetY;

    const isGkKit = Boolean(isGK || slot === 0 || playerData?.pos === 'Bramkarze');
    const kit = isGkKit ? 'gk' : team === 'blue' ? 'blue' : 'red';
    const ext = isGkKit
      ? (this.gkManifest?.texExt || this.gkManifest?.ext || 'png').replace(/^\./, '')
      : this._getTextureExt();
    const faceExt = this._getTextureExt();

    const kitDir = this._getTexBaseDir(kit);
    const faceDir = this._getTexBaseDir('red');

    const skinKey = playerData?.skin || 'light_nougat';
    const skinHex = playerData?.skinHex || SKIN_HEX_FALLBACK[skinKey] || '#F2C89E';
    const hairHex = playerData?.hairHex || '#2A1810';
    const baseHex = isGkKit
      ? this.gkManifest?.baseHex || this.manifest?.kits?.gk?.jerseyHex || KIT_BASE_HEX.gk
      : this.manifest?.kits?.[kit]?.jerseyHex || KIT_BASE_HEX[kit];
    const gloveHex =
      this.gkManifest?.gloveHex || this.manifest?.kits?.gk?.gloveHex || GK_GLOVE_HEX;
    const texKey = getTexKey(playerData);

    // Cached textures
    const texFace = this._loadTexture(`${faceDir}/face_${texKey}.${faceExt}`, true);
    const texTorsoFront = this._loadTexture(`${kitDir}/torso_front_${skinKey}.${ext}`, false);
    const texTorsoBack = this._loadTexture(`${kitDir}/torso_back_${texKey}.${ext}`, false);
    const texLegsFront = this._loadTexture(`${kitDir}/legs_front_${texKey}.${ext}`, false);
    const texLegsBack = this._loadTexture(`${kitDir}/legs_back_${skinKey}.${ext}`, false);
    const texSleeveL = this._loadTexture(`${kitDir}/sleeve_left.${ext}`, true);
    const texSleeveR = this._loadTexture(`${kitDir}/sleeve_right.${ext}`, true);

    const ownedMaterials = [];
    const makeAbsMat = (hex, roughness = 0.22, metalness = 0.03) => {
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        roughness,
        metalness,
      });
      ownedMaterials.push(m);
      return m;
    };
    const makePrintMat = (tex, roughness = 0.2) => {
      const m = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        roughness,
        metalness: 0.02,
      });
      ownedMaterials.push(m);
      return m;
    };

    const matSkin = makeAbsMat(skinHex, 0.24);
    const matHand = isGkKit ? makeAbsMat(gloveHex, 0.34, 0.06) : matSkin;
    const matJerseyBase = makeAbsMat(baseHex, 0.2);
    const matPoloWhite = makeAbsMat('#F4F6F9', 0.22);
    const matFace = makePrintMat(texFace, 0.22);
    const matTorsoFront = makePrintMat(texTorsoFront, 0.2);
    const matTorsoBack = makePrintMat(texTorsoBack, 0.2);
    const matLegsFront = makePrintMat(texLegsFront, 0.2);
    const matLegsBack = makePrintMat(texLegsBack, 0.2);
    const matSleeveL = makePrintMat(texSleeveL, 0.2);
    const matSleeveR = makePrintMat(texSleeveR, 0.2);

    // Exact material-slot lookup table matching minifig-base.glb & manifest.json!
    const byMatName = {
      mat_legs_front: matLegsFront,
      mat_legs_back: matLegsBack,
      mat_torso_base: matJerseyBase,
      mat_torso_front: matTorsoFront,
      mat_torso_back: matTorsoBack,
      mat_sleeve_left: matSleeveL,
      mat_sleeve_right: matSleeveR,
      mat_skin: matSkin,
      mat_head_face: matFace,
      mat_hand: matHand,
      mat_polo_collar: matPoloWhite,
    };

    // Locate articulated rig nodes
    const nodeHips = this._findNode(clone, ['Hips', 'Minifig_Hips']);
    const nodeLegL = this._findNode(clone, ['Leg_L', 'Minifig_Leg_Left', 'Leg_Left']);
    const nodeLegR = this._findNode(clone, ['Leg_R', 'Minifig_Leg_Right', 'Leg_Right']);
    const nodeTorso = this._findNode(clone, ['Torso', 'Minifig_Torso']);
    const nodePolo = this._findNode(clone, ['PoloCollar', 'Minifig_Polo_Collar', 'Polo_Collar']);
    const nodeArmL = this._findNode(clone, ['Arm_L', 'Minifig_Arm_Left', 'Arm_Left']);
    const nodeArmR = this._findNode(clone, ['Arm_R', 'Minifig_Arm_Right', 'Arm_Right']);
    const nodeHandL = this._findNode(clone, ['Hand_L', 'Minifig_Hand_Left', 'Hand_Left']);
    const nodeHandR = this._findNode(clone, ['Hand_R', 'Minifig_Hand_Right', 'Hand_Right']);
    const nodeHead = this._findNode(clone, ['Head', 'Minifig_Head']);

    // Show 3D PoloCollar ONLY on Blue outfield kit (never Red or Pink GK!)
    if (nodePolo) {
      nodePolo.visible = !isGkKit && team === 'blue';
    }

    // Single exact material-slot assignment pass across all glTF primitives!
    const resolveMaterial = (origMat, meshName) => {
      const mname = (origMat?.name || '').toLowerCase();
      if (byMatName[mname]) return byMatName[mname];

      const nlow = (meshName || '').toLowerCase();
      if (mname.includes('head_face') || mname.includes('face')) return matFace;
      if (mname.includes('torso_front')) return matTorsoFront;
      if (mname.includes('torso_back')) return matTorsoBack;
      if (mname.includes('torso_base')) return matJerseyBase;
      if (mname.includes('legs_front')) return matLegsFront;
      if (mname.includes('legs_back')) return matLegsBack;
      if (mname.includes('sleeve_left')) return matSleeveL;
      if (mname.includes('sleeve_right')) return matSleeveR;
      if (mname.includes('polo')) return matPoloWhite;
      if (mname.includes('hand') || nlow.includes('hand')) return matHand;
      if (mname.includes('skin') || nlow.includes('neck') || nlow.includes('head')) return matSkin;
      if (nlow.includes('leg') || nlow.includes('hip')) return matLegsFront;
      return matJerseyBase;
    };

    clone.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      if (Array.isArray(child.material)) {
        child.material = child.material.map((m) => resolveMaterial(m, child.name));
      } else {
        child.material = resolveMaterial(child.material, child.name);
      }
    });

    // Attach sculpted 3D LEGO hairpiece directly to Head node in Head_local space!
    if (nodeHead && this.hairLibrary.size > 0) {
      const styleKey = playerData?.hairStyle || this.defaultHairName;
      const hairTemplate =
        this.hairLibrary.get(styleKey) ||
        this.hairLibrary.get((styleKey || '').toLowerCase()) ||
        this.hairLibrary.get(this.defaultHairName);

      if (hairTemplate) {
        const hairClone = hairTemplate.clone(true);
        hairClone.position.set(0, 0, 0);
        hairClone.rotation.set(0, 0, 0);
        hairClone.scale.set(1, 1, 1);

        const matHair = makeAbsMat(hairHex, 0.34, 0.02);
        hairClone.traverse((c) => {
          if (c.isMesh) {
            c.material = matHair;
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        nodeHead.add(hairClone);
      }
    }

    const visual = new LegoPlayerVisual({
      id,
      team,
      slot,
      isGK,
      playerData,
      modelRoot: clone,
      rigNodes: {
        hips: nodeHips,
        legL: nodeLegL,
        legR: nodeLegR,
        torso: nodeTorso,
        polo: nodePolo,
        armL: nodeArmL,
        armR: nodeArmR,
        handL: nodeHandL,
        handR: nodeHandR,
        head: nodeHead,
      },
      modelFacingYawOffset: this.modelFacingYawOffset,
      limbSwingSign: this.limbSwingSign,
      shadowTex: this.shadowTex,
    });
    visual.ownedMaterials = ownedMaterials;
    return visual;
  }

  _isDescendant(node, ancestor) {
    let p = node.parent;
    while (p) {
      if (p === ancestor) return true;
      p = p.parent;
    }
    return false;
  }

  dispose() {
    this.shadowTex.dispose();
    for (const tex of this.texCache.values()) {
      tex?.dispose?.();
    }
    this.texCache.clear();
  }
}
