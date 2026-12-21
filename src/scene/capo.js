// Gniazdowy (capo): the Młyn's chant leader on the "gniazdo" - the white platform on four posts in
// front of the first rows of the East stand (C, Młyn), behind the +X goal (stadium-night.glb, mesh
// 03_Stands_Bowl_BrightRed around x ≈ 36.9, z ≈ 0; the crowd leaves rows 0-1 empty under it).
//
// A full Klocuch fan (klocuchFigure.js) in a red Wisła shirt with a scarf, a white / red megaphone in
// the right hand at his mouth, conducting with the left. He stands on the round plate on top of the
// platform, behind the pitch-side posts, FACING THE STAND (back to the pitch).
//
// Loop (stadium clock, constant 120 BPM - doping.mp3 is a live crowd recording without a steady
// beat, see the note at CAPO_BPM): bounce on every beat, fist pumps / waves / pointing at the
// sectors in 8-second phrases, turning between sectors every 4 s, both hands up now and then.
// Wisła goal: jumping frenzy with the megaphone overhead. Rival goal: "come on!" urging. Anthem
// (intro): left fist held high. Half / full time: megaphone down, slow wave (full-time win: party).
//
// Hook-up (attachCapo, one call in main.js): rides on NightStadium.update(step) right after the
// crowd, so pause (no stadium update), slow motion (scaled step), replays and the intro behave
// exactly like the fans; goals come in through NightStadium.triggerGoalBanner(team).
// Debug (?debug=1): window.__capo.
import * as THREE from 'three';
import * as KF from './klocuchFigure.js';
import * as SL from './sectorLamps.js';
import { SILENCE_RETURN_AT, isRivalGoalSilence } from '../game/rivalGoalSilence.js';
import { isLysyEgg } from '../game/easterEggs.js';

// The nest (game units, measured from the GLB): round plate (r ≈ 0.5) on top of the platform,
// pitch-side posts at x ≈ 36.21, z ≈ -0.97 / 0.92 (tops at y ≈ 3.82).
const NEST = Object.freeze({ x: 36.91, z: -0.03, topY: 3.6, postX: 36.21, postZ: [-0.97, 0.92], postTopY: 3.82 });
const CAPO_HEIGHT = 1.76; // fans are ~1.7 (klocuchFan.js K = 0.786), he is a big lad
// doping.mp3 (Web Audio loop, audio.js) has no stable tempo: a tempogram of the 169 s loop wanders
// between ~62 and ~180 BPM with weak periodicity, so the capo keeps the brief's steady 120 BPM.
const CAPO_BPM = 120;
const FACE_STAND = Math.PI / 2; // Klocuch +Z forward -> +X (toward the East stand)
const MOUTH_HEAD_YAW = -0.18; // head turned toward the megaphone fist (relative to the torso)
const FRENZY_SEC = 7.0;
const URGE_SEC = 4.0;
// Twierdza Reymonta, rival goal: head down, a hand on the head while the stadium is silent, then the
// "dawaj!" urging starts exactly when the doping comes back (rivalGoalSilence.js)
const GLOOM_SEC = SILENCE_RETURN_AT;

const KIT_RED = '#A60615';
const WHITE = '#F4F5F7';
const BLUE = '#0A3FB0';

const CHANNELS = [
  'legL', 'legR', 'legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR',
  'armL', 'armR', 'sprL', 'sprR', 'elbL', 'elbR', 'hipYaw', 'twist', 'lean', 'head', 'nod',
  'lift', 'yaw', 'mega', // mega: 0 = megaphone aimed as at the mouth, 1 = raised (horn up)
];
const MODES = ['lead', 'frenzy', 'urge', 'anthem', 'rest', 'gloom'];
const SUBS = ['pump', 'wave', 'point', 'both'];
// Lead phrases (8 s each): what the free hand does; the last 2 bars of every 3rd phrase = both hands up
const PHRASES = ['pump', 'wave', 'pump', 'point', 'pump', 'wave', 'point', 'pump'];
// Sector yaw offsets (rad, + = toward -Z / the North side), one every 2 bars
const SECTORS = [0, -0.5, 0.1, 0.5, -0.25, 0.3, 0, -0.45, 0.45];

const blankPose = () => Object.fromEntries(CHANNELS.map((c) => [c, 0]));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // Klocuch UVs are in image space
  tex.anisotropy = 4;
  return tex;
}

function star(g, cx, cy, R, r = R * 0.42) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

const FONT = '"Arial Black", "Segoe UI", Arial, sans-serif';
function text(g, s, x, y, maxW, px, fill) {
  g.font = `900 ${px}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fill;
  const w = g.measureText(s).width;
  g.save();
  g.translate(x, y);
  if (w > maxW) g.scale(maxW / w, 1);
  g.fillText(s, 0, 0);
  g.restore();
}

/** Red Wisła fan shirt: front (star + WISŁA, white / blue band), back (big WISŁA readable from the pitch). */
function shirtTextures() {
  const front = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = KIT_RED;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.14)';
    g.beginPath();
    g.moveTo(W * 0.6, 0);
    g.lineTo(W, 0);
    g.lineTo(W, H * 0.2);
    g.lineTo(W * 0.3, H);
    g.lineTo(0, H);
    g.closePath();
    g.fill();
    g.fillStyle = WHITE;
    star(g, W * 0.3, H * 0.2, 26);
    text(g, 'WISŁA', W * 0.5, H * 0.47, W * 0.84, 54, WHITE);
    g.fillStyle = WHITE;
    g.fillRect(0, H * 0.66, W, H * 0.07);
    g.fillStyle = BLUE;
    g.fillRect(0, H * 0.73, W, H * 0.04);
  });
  const back = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = KIT_RED;
    g.fillRect(0, 0, W, H);
    text(g, 'WISŁA', W * 0.5, H * 0.3, W * 0.88, 64, WHITE);
    text(g, 'KRAKÓW', W * 0.5, H * 0.5, W * 0.6, 30, WHITE);
    g.fillStyle = WHITE;
    star(g, W * 0.5, H * 0.72, 24);
  });
  const legs = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#26354d'; // dark jeans
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#121418'; // belt in the hips band
    g.fillRect(0, H * 0.02, W, H * 0.07);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let x = 0; x < W; x += 6) g.fillRect(x, 0, 2, H);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(W * 0.448, 0, W * 0.104, H); // between the legs
  });
  return { torsoFront: front, torsoBack: back, legsFront: legs, legsBack: legs };
}

/** Red / white / blue scarf stripes along the length (image y). */
function scarfTexture() {
  return canvasTex(64, 256, (g, W, H) => {
    const bands = [KIT_RED, WHITE, BLUE, WHITE];
    const n = 8;
    for (let i = 0; i < n * 4; i++) {
      g.fillStyle = bands[i % 4];
      g.fillRect(0, (i * H) / (n * 4), W, H / (n * 4) + 1);
    }
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let y = 0; y < H; y += 10) {
      g.fillRect(0, y, W * 0.07, 5);
      g.fillRect(W * 0.93, y, W * 0.07, 5);
    }
  });
}

/**
 * Megaphone (Klocuch units), local frame: origin = grip centre (in the fist), +Z = horn axis,
 * the mouthpiece end at MOUTHPIECE.
 */
const MP = Object.freeze({ tubeY: 0.15, tubeR: 0.07, hornR0: 0.08, hornR1: 0.24, hornLen: 0.42, back: 0.03 });
const MOUTHPIECE = new THREE.Vector3(0, MP.tubeY, MP.back - 0.035);

function buildMegaphone(mats) {
  const g = new THREE.Group();
  g.name = 'CapoMegaphone';
  const add = (geo, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const alongZ = Math.PI / 2; // cylinders are along Y; rx = +90° puts the top cap toward +Z
  // pistol grip (hidden in the mitten) + trigger guard
  add(KF.roundedBox ? KF.roundedBox(0.08, 0.2, 0.1, 0.03) : new THREE.BoxGeometry(0.08, 0.2, 0.1), mats.dark, 0, 0.0, 0);
  // body tube from the mouthpiece to the horn throat
  const tubeLen = 0.36;
  add(new THREE.CylinderGeometry(MP.tubeR, MP.tubeR, tubeLen, 20), mats.white, 0, MP.tubeY, MP.back + tubeLen / 2, alongZ);
  // mouthpiece (black rubber)
  add(new THREE.CylinderGeometry(0.055, 0.062, 0.07, 18), mats.dark, 0, MP.tubeY, MP.back, alongZ);
  // horn: open cone, white outside, the inside reads through the double side
  const z0 = MP.back + tubeLen - 0.02;
  add(
    new THREE.CylinderGeometry(MP.hornR1, MP.hornR0, MP.hornLen, 28, 1, true),
    mats.horn,
    0,
    MP.tubeY,
    z0 + MP.hornLen / 2,
    alongZ
  );
  // red rim band at the mouth + dark speaker grille at the throat
  add(new THREE.CylinderGeometry(MP.hornR1 + 0.012, MP.hornR1 + 0.006, 0.07, 28, 1, true), mats.red, 0, MP.tubeY, z0 + MP.hornLen - 0.03, alongZ);
  add(new THREE.CircleGeometry(MP.hornR0 + 0.004, 20), mats.dark, 0, MP.tubeY, z0 + 0.01);
  // red band on the body (club colours)
  add(new THREE.CylinderGeometry(MP.tubeR + 0.006, MP.tubeR + 0.006, 0.06, 20), mats.red, 0, MP.tubeY, MP.back + 0.12, alongZ);
  return g;
}

export class CapoFan {
  constructor(world, { engine = null } = {}) {
    this.world = world;
    this.engine = engine;
    this.disposables = [];
    this.group = new THREE.Group();
    this.group.name = 'CapoNest';
    this.elapsed = 0;
    this.beat = 0; // beats since start
    this.frenzyT = 0;
    this.urgeT = 0;
    this.gloomT = 0;
    this.yawOff = 0;
    this.weights = Object.fromEntries(MODES.map((m) => [m, m === 'lead' ? 1 : 0]));
    this.subW = Object.fromEntries(SUBS.map((m) => [m, m === 'pump' ? 1 : 0]));
    this.modePose = Object.fromEntries(MODES.map((m) => [m, blankPose()]));
    this.subPose = Object.fromEntries(SUBS.map((m) => [m, blankPose()]));
    this.pose = blankPose();
    this.ok = false;
    this.bald = isLysyEgg();

    if (typeof KF.buildKlocuchFigure !== 'function') return;
    this._build();
    this.ok = true;
  }

  _build() {
    const nest = this._measureNest();
    this.nest = nest;
    this.group.position.set(nest.x, nest.topY, nest.z);

    this.yawPivot = new THREE.Group();
    this.yawPivot.rotation.y = FACE_STAND;
    this.group.add(this.yawPivot);
    this.body = new THREE.Group();
    this.yawPivot.add(this.body);

    const tex = shirtTextures();
    const fig = KF.buildKlocuchFigure({
      textures: tex,
      colors: {
        skin: '#E8BA92',
        hair: '#2a1a10',
        jersey: KIT_RED,
        boot: '#1C1F26',
        bootStripe: WHITE,
        bootStripe2: '#C8102E',
        sole: '#ECECEC',
      },
      // ?lysy (game/easterEggs.js): "Łysy po krakosku", shaved bald and clean-shaven
      look: { hairStyle: this.bald ? 'bald' : 'buzz', beard: this.bald ? 'none' : 'short_beard', beardHex: '#3a2518', expr: 'shout', browStyle: 'stern', skinHex: '#E8BA92', hairHex: '#2a1a10' },
      preset: 'standard',
      height: CAPO_HEIGHT,
      castShadow: true,
      maxAnisotropy: 4,
    });
    this.fig = fig;
    this.nodes = fig.nodes || {};
    this.body.add(fig.root);
    this.disposables.push(...Object.values(tex), ...(fig.materials || []));
    if (fig.faceTexture) this.disposables.push(fig.faceTexture);

    const D = fig.dims || {};
    const s = fig.scale || 1;
    // hip -> ankle leg length (world units) for keeping the soles down while the knees bend
    const rig = fig.rig || {};
    this.legLen = Number.isFinite(rig.HIP_Y) && Number.isFinite(rig.ANKLE_Y) ? rig.HIP_Y - rig.ANKLE_Y : 0.48 * s;

    // scarf: band round the shoulders + one end down the chest, one thrown over the back
    const scarfTex = scarfTexture();
    const mScarf = new THREE.MeshStandardMaterial({ map: scarfTex, roughness: 0.75 });
    this.disposables.push(scarfTex, mScarf);
    const torso = this.nodes.torso;
    if (torso && KF.roundedBox) {
      const torsoH = D.torsoH ?? 0.74;
      const torsoW = D.torsoW ?? 0.82;
      const torsoD = D.torsoD ?? 0.45;
      const band = new THREE.Mesh(KF.roundedBox(torsoW + 0.06, 0.13, torsoD + 0.09, 0.055), mScarf);
      band.position.y = torsoH - 0.035;
      const front = new THREE.Mesh(KF.roundedBox(0.17, 0.5, 0.04, 0.018), mScarf);
      front.position.set(torsoW * 0.2, torsoH - 0.3, torsoD / 2 + 0.035);
      front.rotation.z = 0.05;
      const back = new THREE.Mesh(KF.roundedBox(0.17, 0.46, 0.04, 0.018), mScarf);
      back.position.set(-torsoW * 0.22, torsoH - 0.28, -torsoD / 2 - 0.035);
      back.rotation.z = -0.06;
      for (const m of [band, front, back]) {
        m.castShadow = true;
        m.name = 'CapoScarf';
        torso.add(m);
      }
    }

    // megaphone in the right fist
    const mats = {
      white: new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.32, metalness: 0.02 }),
      horn: new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.36, metalness: 0.02, side: THREE.DoubleSide }),
      red: new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.38, side: THREE.DoubleSide }),
      dark: new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.55 }),
    };
    this.disposables.push(...Object.values(mats), mScarf);
    this.megaphone = buildMegaphone(mats);
    this._solveMegaphoneArm();

    // same stand grade as the fans (a touch brighter: he is the one in the light)
    if (typeof SL.applyStandGrade === 'function') {
      const dim = Math.min(1, (SL.SECTOR_LAMPS?.crowdDim ?? 0.76) + 0.1);
      const all = new Set([...(fig.materials || []), mScarf, ...Object.values(mats)]);
      for (const m of all) SL.applyStandGrade(m, dim);
    }

    // own geometries only: the Klocuch body shares cached geometries with the players
    this.megaphone.traverse((o) => {
      if (o.isMesh) this.disposables.push(o.geometry);
    });
    this.nodes.torso?.traverse((o) => {
      if (o.isMesh && o.name === 'CapoScarf') this.disposables.push(o.geometry);
    });
    // merged body parts own their geometry (klocuchFigure mergeRigidParts)
    fig.root.traverse((o) => {
      if (o.isMesh && o.userData.ownGeometry) this.disposables.push(o.geometry);
    });
    this.world?.scene?.add(this.group);
    this._update(0);
  }

  /** Top of the nest's round plate: ray straight down through the GLB stand mesh (fallback: NEST). */
  _measureNest() {
    const out = { ...NEST };
    const root = this.world?.stadium?.group;
    if (!root) return out;
    const targets = [];
    root.traverse((o) => {
      if (o.isMesh && !o.isInstancedMesh && /^03_Stands_Bowl/.test(o.name || '')) targets.push(o);
    });
    if (!targets.length) return out;
    root.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(NEST.x, 5.5, NEST.z), new THREE.Vector3(0, -1, 0), 0, 4);
    const hit = ray.intersectObjects(targets, false)[0];
    if (hit && Math.abs(hit.point.y - NEST.topY) < 0.6) out.topY = hit.point.y;
    out.measured = Boolean(hit);
    return out;
  }

  /**
   * Right arm (shoulder pitch / splay + elbow) that brings the megaphone's mouthpiece to the mouth with
   * the horn along the head's forward axis; the megaphone then rides in the right hand with a fixed
   * offset, so any other right-arm pose (overhead, at the chest) just carries it along.
   */
  _solveMegaphoneArm() {
    const n = this.nodes;
    const fig = this.fig;
    const hand = n.handR;
    const head = n.head;
    const D = fig.dims || {};
    this.mouthPose = { armR: -1.25, sprR: 0.3, elbR: 1.5, head: MOUTH_HEAD_YAW };
    if (!hand || !head) {
      this.body.add(this.megaphone);
      this.megaphone.position.set(-0.25, 1.35, 0.4);
      this.megaphone.scale.setScalar(fig.scale || 0.8);
      return;
    }
    // mouth on the front face (face print: mouth ~0.15 face units under the centre)
    const headH = D.headH ?? 0.64;
    const headD = D.headD ?? 0.68;
    // (a little to the right: the right fist reaches it without crossing the chest)
    const mouth = new THREE.Vector3(-0.06, headH / 2 - 0.17, headD / 2 + 0.02);
    // grip = mouth - mouthpiece offset (megaphone axis = head forward, tipped up a little)
    const tip = 0.06;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tip);
    const gripLocal = mouth.clone().sub(MOUTHPIECE.clone().applyQuaternion(q));

    const root = fig.root;
    const save = root.parent;
    const tmp = new THREE.Group();
    tmp.add(root);
    const pose = blankPose();
    pose.head = MOUTH_HEAD_YAW; // head turned a little toward the megaphone hand
    const applyPose = (p) => this._applyPose(p);
    applyPose(pose);
    tmp.updateMatrixWorld(true);
    const target = head.localToWorld(gripLocal.clone());
    const fist = new THREE.Vector3(0, -0.085, 0.0); // mitten centre under the wrist pivot
    const w = new THREE.Vector3();
    const cost = (a, sp, e) => {
      pose.armR = a;
      pose.sprR = sp;
      pose.elbR = e;
      applyPose(pose);
      n.armR.updateMatrixWorld(true);
      hand.localToWorld(w.copy(fist));
      return w.distanceTo(target);
    };
    let best = [-1.25, 0.3, 1.5];
    let bc = cost(...best);
    for (const stepSize of [0.3, 0.12, 0.05, 0.02, 0.008]) {
      let improved = true;
      let guard = 0;
      while (improved && guard++ < 40) {
        improved = false;
        for (let k = 0; k < 3; k++) {
          for (const sgn of [-1, 1]) {
            const c = best.slice();
            c[k] += sgn * stepSize;
            c[0] = THREE.MathUtils.clamp(c[0], -3.0, 0.5);
            c[1] = THREE.MathUtils.clamp(c[1], -0.6, 1.1);
            c[2] = THREE.MathUtils.clamp(c[2], 0, 2.4);
            const v = cost(...c);
            if (v < bc - 1e-5) {
              bc = v;
              best = c;
              improved = true;
            }
          }
        }
      }
    }
    this.mouthPose = { armR: best[0], sprR: best[1], elbR: best[2], head: MOUTH_HEAD_YAW };
    this.solveError = bc;
    // megaphone world transform at the solved pose -> fixed local transform in the hand
    cost(...best);
    tmp.updateMatrixWorld(true);
    const hq = head.getWorldQuaternion(new THREE.Quaternion()).multiply(q);
    const sc = root.getWorldScale(new THREE.Vector3());
    const mWorld = new THREE.Matrix4().compose(target, hq, sc);
    const local = hand.matrixWorld.clone().invert().multiply(mWorld);
    local.decompose(this.megaphone.position, this.megaphone.quaternion, this.megaphone.scale);
    hand.add(this.megaphone);
    // megaphone orientation relative to the torso: at the mouth (solved) / raised (horn up-forward);
    // the fist keeps the grip, the orientation is re-aimed every frame (_aimMegaphone)
    const tq = n.torso ? n.torso.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    this.megaMouthQ = tq.clone().invert().multiply(hq);
    this.megaUpQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.05).multiply(this.megaMouthQ);
    tmp.remove(root);
    if (save) save.add(root);
    else this.body.add(root);
  }

  /** Our `head` channel is relative to the torso (the megaphone rides on the torso via the arm). */
  _applyPose(p) {
    const q = this._kp || (this._kp = {});
    Object.assign(q, p);
    q.head = (p.head || 0) + (p.twist || 0);
    if (typeof KF.applyKlocuchPose === 'function') {
      KF.applyKlocuchPose(this.nodes, q);
      return;
    }
    const n = this.nodes;
    n.armL?.rotation.set(q.armL, 0, q.sprL);
    n.armR?.rotation.set(q.armR, 0, q.sprR);
    n.legL?.rotation.set(q.legL, 0, q.legZL);
    n.legR?.rotation.set(q.legR, 0, q.legZR);
    n.torso?.rotation.set(q.lean, q.twist, 0);
    n.head?.rotation.set(q.nod, q.head - q.twist, 0);
  }

  _aimMegaphone(k) {
    const hand = this.nodes.handR;
    const torso = this.nodes.torso;
    if (!this.megaMouthQ || !hand || !torso || this.megaphone.parent !== hand) return;
    // getWorldQuaternion() brings the torso's and the hand's chains up to date by itself (a handful
    // of nodes instead of the whole ~80-node figure every frame)
    const q = this._qa || (this._qa = new THREE.Quaternion());
    const h = this._qb || (this._qb = new THREE.Quaternion());
    q.slerpQuaternions(this.megaMouthQ, this.megaUpQ, THREE.MathUtils.clamp(k, 0, 1));
    torso.getWorldQuaternion(h);
    q.premultiply(h); // world orientation
    hand.getWorldQuaternion(h);
    this.megaphone.quaternion.copy(h.invert().multiply(q));
  }

  onGoal(team) {
    if (!this.ok) return;
    if (team === 'red') {
      this.frenzyT = FRENZY_SEC;
      this.urgeT = 0;
      this.gloomT = 0;
    } else if (isRivalGoalSilence(team)) {
      this.gloomT = GLOOM_SEC;
      this.urgeT = 0;
    } else {
      this.urgeT = URGE_SEC;
    }
  }

  update(dt) {
    if (!this.ok) return;
    const step = Math.min(Math.max(dt || 0, 0), 0.05);
    if (step <= 0) return;
    this._update(step);
  }

  // ------------------------------------------------------------------------------------------
  // Poses
  // ------------------------------------------------------------------------------------------
  _crouch(p, a) {
    // thighs forward, shins back, toes level: the hips drop, the soles stay put
    p.legL -= a;
    p.legR -= a;
    p.kneeL += 2 * a;
    p.kneeR += 2 * a;
    p.footL -= a;
    p.footR -= a;
    p.lift -= this.legLen * (1 - Math.cos(a));
  }

  _megaphoneAtMouth(p) {
    p.armR = this.mouthPose.armR;
    p.sprR = this.mouthPose.sprR;
    p.elbR = this.mouthPose.elbR;
    p.head = this.mouthPose.head;
  }

  _megaphoneAtChest(p) {
    p.armR = -0.55;
    p.sprR = 0.32;
    p.elbR = 1.25;
  }

  _leadPose(p, b) {
    const bf = b - Math.floor(b);
    const hit = Math.exp(-bf * 7); // accent on the beat
    const sway = Math.sin(Math.PI * b); // one side per beat
    const phrase = Math.floor(b / 16);
    const bar = Math.floor(b / 4) % 4;
    let sub = PHRASES[phrase % PHRASES.length];
    if (phrase % 3 === 2 && bar >= 2) sub = 'both';
    // free-hand gestures
    for (const k of SUBS) {
      const sp = this.subPose[k];
      for (const c of CHANNELS) sp[c] = 0;
      this._megaphoneAtMouth(sp);
    }
    const pump = this.subPose.pump;
    pump.armL = -2.45 - 0.35 * hit;
    pump.sprL = 0.22;
    pump.elbL = 0.15 + 1.05 * (1 - hit);
    const wave = this.subPose.wave;
    wave.armL = -2.7;
    wave.sprL = 0.3 + 0.5 * sway;
    wave.elbL = 0.3;
    wave.twist = 0.08 * sway;
    const point = this.subPose.point;
    point.armL = -1.8 - 0.18 * hit;
    point.sprL = 0.2 + 0.35 * Math.sin((Math.PI * b) / 4);
    point.elbL = 0.12;
    const both = this.subPose.both;
    both.armL = -2.85 - 0.12 * hit;
    both.sprL = 0.42;
    both.elbL = 0.35 * (1 - hit);
    both.armR = -2.75 - 0.12 * hit;
    both.sprR = -0.32;
    both.elbR = 0.3 * (1 - hit);
    both.mega = 1;
    both.lift = 0.05 * Math.max(0, Math.sin(2 * Math.PI * (bf - 0.25)));
    this.subTarget = sub;

    let wsum = 0;
    for (const c of CHANNELS) p[c] = 0;
    for (const k of SUBS) {
      const w = this.subW[k];
      if (w < 1e-4) continue;
      wsum += w;
      const sp = this.subPose[k];
      for (const c of CHANNELS) p[c] += sp[c] * w;
    }
    if (wsum > 0) for (const c of CHANNELS) p[c] /= wsum;

    // bounce: knees give on the beat, a little hop off the plate between beats
    this._crouch(p, 0.2 * Math.max(0, Math.cos(2 * Math.PI * bf)));
    p.lift += 0.035 * Math.max(0, Math.sin(2 * Math.PI * (bf - 0.25)));
    p.lean += -0.04 + 0.05 * hit;
    p.twist += 0.06 * sway;
    p.nod += -0.06 + 0.05 * hit;
    p.yaw = SECTORS[Math.floor(b / 8) % SECTORS.length];
  }

  _frenzyPose(p, t) {
    for (const c of CHANNELS) p[c] = 0;
    const ph = t * 2.3; // jumps per second
    const s = Math.sin(2 * Math.PI * ph);
    p.lift = 0.3 * Math.max(0, s);
    this._crouch(p, 0.32 * Math.max(0, -s));
    // tuck in the air
    const air = Math.max(0, s);
    p.kneeL += 0.5 * air;
    p.kneeR += 0.5 * air;
    p.legL -= 0.25 * air;
    p.legR -= 0.25 * air;
    p.legZL = 0.12 * air;
    p.legZR = -0.12 * air;
    p.armL = -2.9 + 0.22 * Math.sin(2 * Math.PI * ph + 0.6);
    p.sprL = 0.45 + 0.25 * Math.sin(Math.PI * ph);
    p.elbL = 0.25;
    p.armR = -2.85 + 0.2 * Math.sin(2 * Math.PI * ph + 1.4);
    p.sprR = -0.3 - 0.15 * Math.sin(Math.PI * ph);
    p.elbR = 0.2;
    p.mega = 1;
    p.lean = -0.12;
    p.twist = 0.18 * Math.sin(Math.PI * ph);
    p.nod = -0.32;
    p.yaw = 0.75 * Math.sin(t * 1.6);
  }

  _urgePose(p, b) {
    for (const c of CHANNELS) p[c] = 0;
    const bf = b - Math.floor(b);
    const hit = Math.exp(-bf * 6);
    this._megaphoneAtMouth(p);
    p.armL = -1.05 - 0.45 * hit;
    p.sprL = 0.7;
    p.elbL = 0.9 - 0.4 * hit;
    this._crouch(p, 0.28 * Math.max(0, Math.cos(2 * Math.PI * bf)));
    p.lean = 0.08;
    p.nod = -0.04;
    p.yaw = 0.35 * Math.sin(b * 0.4);
  }

  _anthemPose(p, t) {
    for (const c of CHANNELS) p[c] = 0;
    this._megaphoneAtChest(p);
    p.armL = -2.95;
    p.sprL = 0.12;
    p.elbL = 0.05;
    p.nod = -0.12;
    p.lean = -0.03;
    p.twist = 0.03 * Math.sin(t * 0.7);
    p.yaw = 0.25 * Math.sin(t * 0.18);
  }

  _gloomPose(p, t) {
    for (const c of CHANNELS) p[c] = 0;
    // megaphone hanging by the leg, free hand on the head, looking down at the pitch
    p.armR = -0.12;
    p.sprR = 0.12;
    p.elbR = 0.2;
    p.armL = -2.55;
    p.sprL = 0.35;
    p.elbL = 1.75;
    p.nod = 0.32;
    p.lean = 0.07;
    p.twist = 0.02 * Math.sin(t * 0.5);
  }

  _restPose(p, t) {
    for (const c of CHANNELS) p[c] = 0;
    this._megaphoneAtChest(p);
    p.armL = -2.2;
    p.sprL = 0.5 + 0.3 * Math.sin(t * 2.4);
    p.elbL = 0.45;
    p.twist = 0.05 * Math.sin(t * 1.2);
    p.nod = -0.05;
    p.yaw = 0.4 * Math.sin(t * 0.25);
  }

  _pickMode() {
    if (this.frenzyT > 0) return 'frenzy';
    if (this.gloomT > 0) return 'gloom';
    if (this.urgeT > 0) return 'urge';
    if (this.world?.stadium?.crowd?.anthemMode) return 'anthem';
    const e = this.engine;
    const phase = e?.phase;
    if (phase === 'fulltime') return (e.score?.red || 0) > (e.score?.blue || 0) ? 'frenzy' : 'rest';
    if (phase === 'halftime') return 'rest';
    return 'lead';
  }

  _update(dt) {
    this.elapsed += dt;
    this.beat += dt * (CAPO_BPM / 60);
    if (this.frenzyT > 0) this.frenzyT = Math.max(0, this.frenzyT - dt);
    if (this.urgeT > 0) this.urgeT = Math.max(0, this.urgeT - dt);
    if (this.gloomT > 0) {
      this.gloomT = Math.max(0, this.gloomT - dt);
      if (this.gloomT === 0) this.urgeT = URGE_SEC; // the doping is coming back: "dawaj!"
    }

    const mode = this._pickMode();
    this.mode = mode;
    const kM = dt > 0 ? damp(4.5, dt) : 1;
    for (const m of MODES) this.weights[m] += ((m === mode ? 1 : 0) - this.weights[m]) * kM;

    const t = this.elapsed;
    const b = this.beat;
    const W = this.weights;
    if (W.lead > 1e-3) {
      this._leadPose(this.modePose.lead, b);
      const kS = dt > 0 ? damp(5, dt) : 1;
      for (const s of SUBS) this.subW[s] += ((s === this.subTarget ? 1 : 0) - this.subW[s]) * kS;
    }
    // frenzy keeps its own clock from the goal (fresh jump on the goal)
    const fr = this.frenzyT > 0 ? FRENZY_SEC - this.frenzyT : t;
    if (W.frenzy > 1e-3) this._frenzyPose(this.modePose.frenzy, fr);
    if (W.urge > 1e-3) this._urgePose(this.modePose.urge, b);
    if (W.anthem > 1e-3) this._anthemPose(this.modePose.anthem, t);
    if (W.rest > 1e-3) this._restPose(this.modePose.rest, t);
    if (W.gloom > 1e-3) this._gloomPose(this.modePose.gloom, t);

    const p = this.pose;
    for (const c of CHANNELS) p[c] = 0;
    let wsum = 0;
    for (const m of MODES) {
      const w = W[m];
      if (w <= 1e-3) continue;
      wsum += w;
      const mp = this.modePose[m];
      for (const c of CHANNELS) p[c] += mp[c] * w;
    }
    if (wsum > 0) for (const c of CHANNELS) p[c] /= wsum;

    // turning between sectors: a smooth, slightly lazy follow (the frenzy spins faster)
    const kY = dt > 0 ? damp(W.frenzy > 0.5 ? 6 : 2.2, dt) : 1;
    this.yawOff += (p.yaw - this.yawOff) * kY;
    this.yawPivot.rotation.y = FACE_STAND + this.yawOff;
    this.body.position.y = p.lift;
    this._applyPose(p);
    this._aimMegaphone(p.mega);
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of new Set(this.disposables)) d?.dispose?.();
    this.disposables.length = 0;
    this.ok = false;
    if (typeof window !== 'undefined' && window.__capo === this) delete window.__capo;
  }
}

/**
 * Put the capo on the nest and hook him to the stadium clock / goal banner (no other wiring needed).
 * @param {import('./world.js').LegoNightWorld} world  after world.init()
 * @param {{ engine?: object }} [opts]  MatchEngine (phase / score: half / full time, win party)
 */
export function attachCapo(world, opts = {}) {
  const stadium = world?.stadium;
  if (!stadium) return null;
  let capo = null;
  try {
    capo = new CapoFan(world, opts);
  } catch (err) {
    console.warn('[capo] not built:', err);
    return null;
  }
  if (!capo.ok) return null;
  stadium.capo = capo; // stadium._applyVenue hides him away from today's stadium (old Reymonta, training)
  if (stadium.venue && stadium.venue !== 'stadium') capo.group.visible = false;
  if (world.perfTier?.lowEnd) {
    // phones / weak GPUs: the capo up in the stand casts no real-time shadow (11 draws of the shadow pass)
    capo.group.traverse((o) => {
      if (o.castShadow) o.castShadow = false;
    });
  }
  const upd = stadium.update;
  stadium.update = function capoStadiumUpdate(dt, ...rest) {
    const r = upd.call(this, dt, ...rest);
    capo.update(Math.min(Math.max(dt || 0.016, 0.001), 0.05));
    return r;
  };
  const goal = stadium.triggerGoalBanner;
  if (typeof goal === 'function') {
    stadium.triggerGoalBanner = function capoGoalBanner(team, ...rest) {
      const r = goal.call(this, team, ...rest);
      capo.onGoal(team);
      return r;
    };
  }
  const disp = stadium.dispose;
  stadium.dispose = function capoStadiumDispose(...args) {
    capo.dispose();
    return disp.call(this, ...args);
  };
  try {
    if (new URLSearchParams(window.location.search).get('debug') === '1') window.__capo = capo;
  } catch {
    // no window
  }
  return capo;
}
