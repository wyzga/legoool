// Runs in the game page (dev server). Defines globalThis.__stage(cfg): a frozen, hand-staged scene
// of the real game (stadium, crowd, Klocuch players, ball, super shot trail, bricks, sparks).
(async () => {
  const T = globalThis.__THREE;
  const W = globalThis.__world;
  const fx = await import('/src/scene/superShotFx.js');
  const roster = await (await fetch('/assets/roster.json')).json();
  const MATCH = { phase: 'playing', players: [], ball: null };
  const glowTex = fx.makeGlowTexture();
  const brickGeo = fx.makeBrickGeometry();
  let rng = 1;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };
  const V = (a) => new T.Vector3(a[0], a[1], a[2]);

  function applyPose(v, P) {
    const n = v.nodes;
    const s = v.limbSwingSign || 1;
    const g = (k) => P[k] || 0;
    n.legL.rotation.x = g('legL') * s;
    n.legR.rotation.x = g('legR') * s;
    n.armL.rotation.x = g('armL') * s;
    n.armL.rotation.z = g('sprL') * s;
    n.armR.rotation.x = g('armR') * s;
    n.armR.rotation.z = g('sprR') * s;
    if (n.torso) n.torso.rotation.y = g('twist');
    if (n.head) n.head.rotation.y = g('head') - g('twist');
    if (n.head && P.nod) n.head.rotation.x = P.nod;
    v.bodyPivot.position.y = g('lift');
    v.bodyPivot.rotation.x = g('pitch');
    v.bodyPivot.rotation.z = g('roll');
    v.bodyPivot.rotation.y = g('spin');
  }

  async function makeActor(a, G) {
    const p = roster.find((r) => r.slug === a.slug) || roster[0];
    const gk = Boolean(a.gk);
    const playerData = gk ? p : { ...p, pos: p.pos === 'Bramkarze' ? 'Pomocnicy' : p.pos };
    if (a.expr) playerData.expr = a.expr;
    const v = W.playerFactory.createPlayerVisual({ id: `stage_${a.slug}_${a.team}`, team: a.team, slot: gk ? 0 : 3, isGK: gk, playerData });
    const t0 = performance.now();
    for (;;) {
      const ok = (v.ownedMaterials || []).every((m) => !m?.map || (m.map.image && m.map.image.width > 0 && m.map.image.complete !== false));
      if (ok || performance.now() - t0 > 8000) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    v._fidgetAt = 1e9;
    v.poseOverride = (vv) => applyPose(vv, a.pose || {});
    const state = { id: 'stage', team: a.team, slot: gk ? 0 : 3, isGK: gk, data: playerData, pos: { x: a.pos[0], y: 0, z: a.pos[1] }, vel: { x: 0, y: 0, z: 0 }, speed: 0, yaw: 0, animState: 'idle' };
    for (let i = 0; i < 3; i++) v.sync(state, 1 / 60, { elapsed: 2 + i / 60, match: MATCH, yawConvention: 'z_forward' });
    for (const k of ['controlRingGroup', 'passRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[k]) v[k].visible = false;
    if (v.shadowMesh && a.noShadow) v.shadowMesh.visible = false;
    v.root.position.set(a.pos[0], a.y || 0, a.pos[1]);
    // yaw: direction the figure faces, degrees from +Z toward +X
    const yaw = T.MathUtils.degToRad(a.yaw || 0);
    if (v.yawGroup) v.yawGroup.rotation.y = yaw;
    else v.root.rotation.y = yaw;
    if (a.scale) v.root.scale.setScalar(a.scale);
    G.add(v.root);
    v.root.updateMatrixWorld(true);
    return v;
  }

  function ribbonTrail(G, pts, widthMul, intensity, theme = 'red') {
    // pts: head first (at the ball) .. tail; resampled smooth
    const curve = new T.CatmullRomCurve3(pts.map(V));
    const N = 46;
    const samples = curve.getSpacedPoints(N - 1);
    const C = theme === 'blue'
      ? [[0.12, 0.38, 1.25], [1, 1, 1], [0.7, 1.25, 1.6], [0.3, 0.6, 1.5], [1, 1, 1]]
      : [[1.0, 0.1, 0.2], [1, 1, 1], [0.25, 0.55, 1.6], [1.2, 0.25, 0.3], [1, 1, 1]];
    const defs = [
      { width: 0.95, power: 1.1 },
      { width: 0.42, power: 1.6 },
      { width: 0.2, power: 0.9 },
      { width: 0.11, spiral: 0.55, phase: 0, power: 1.3 },
      { width: 0.09, spiral: 0.55, phase: Math.PI, power: 1.3 },
    ];
    const cam = W.cameraController.camera;
    return defs.map((d, i) => {
      const r = new fx.Ribbon(G, N, { ...d, width: d.width * widthMul, spiral: (d.spiral || 0) * widthMul, color: new T.Color(...C[i]) });
      r.update(samples, N, cam.position, 0.37, intensity);
      return r;
    });
  }

  function glow(G, pos, color, scale, opacity) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
    s.position.copy(V(pos));
    s.scale.setScalar(scale);
    s.renderOrder = 7;
    G.add(s);
    return s;
  }

  function sparks(G, cfg) {
    const n = cfg.count || 80;
    const arr = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c0 = V(cfg.center);
    const dir = V(cfg.dir || [0, 1, 0]).normalize();
    const pal = (cfg.colors || ['#ffd76a', '#ffffff', '#ff3a52']).map((h) => new T.Color(h));
    for (let i = 0; i < n; i++) {
      const u = rand();
      if (cfg.helix) {
        // sparks spiralling up around the striker (hyper shot energy swirl)
        const { r = 1.6, h = 3, turns = 1.5 } = cfg.helix;
        const a = u * turns * Math.PI * 2;
        const rr = r * (0.85 + rand() * 0.3);
        arr[i * 3] = c0.x + Math.cos(a) * rr + (rand() - 0.5) * 0.25;
        arr[i * 3 + 1] = c0.y + u * h + (rand() - 0.5) * 0.25;
        arr[i * 3 + 2] = c0.z + Math.sin(a) * rr + (rand() - 0.5) * 0.25;
        const c = pal[Math.floor(rand() * pal.length)];
        col[i * 3] = c.r * 1.6;
        col[i * 3 + 1] = c.g * 1.6;
        col[i * 3 + 2] = c.b * 1.6;
        continue;
      }
      const len = (cfg.len || 3) * Math.pow(u, 0.7);
      const sp = cfg.spread || 1.2;
      arr[i * 3] = c0.x + dir.x * len + (rand() - 0.5) * sp * (0.3 + u);
      arr[i * 3 + 1] = c0.y + dir.y * len + (rand() - 0.5) * sp * (0.3 + u);
      arr[i * 3 + 2] = c0.z + dir.z * len + (rand() - 0.5) * sp * (0.3 + u);
      const c = pal[Math.floor(rand() * pal.length)];
      col[i * 3] = c.r * 1.6;
      col[i * 3 + 1] = c.g * 1.6;
      col[i * 3 + 2] = c.b * 1.6;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(arr, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const pts = new T.Points(geo, new T.PointsMaterial({ map: glowTex, vertexColors: true, size: cfg.size || 0.35, sizeAttenuation: true, transparent: true, opacity: 1, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
    pts.renderOrder = 8;
    G.add(pts);
  }

  function bricks(G, cfg) {
    const n = cfg.count || 30;
    const mat = new T.MeshStandardMaterial({ roughness: 0.3, metalness: 0.02 });
    const mesh = new T.InstancedMesh(brickGeo, mat, n);
    const pal = (cfg.colors || ['#c8102e', '#f4f6f9', '#0a1f44', '#2563d9', '#c8102e', '#f4f6f9']).map((h) => new T.Color(h));
    const m = new T.Matrix4();
    const q = new T.Quaternion();
    const e = new T.Euler();
    const c0 = V(cfg.center);
    const dir = V(cfg.dir || [0, 1, 0]).normalize();
    for (let i = 0; i < n; i++) {
      const u = rand();
      const len = (cfg.len || 3) * Math.pow(u, 0.8);
      const sp = (cfg.spread || 1.5) * (0.25 + u);
      const p = new T.Vector3(c0.x + dir.x * len + (rand() - 0.5) * sp, c0.y + dir.y * len + (rand() - 0.5) * sp, c0.z + dir.z * len + (rand() - 0.5) * sp);
      if (p.y < 0.12) p.y = 0.12 + rand() * 0.1;
      // keep faces clear: skip bricks inside an avoid sphere
      if ((cfg.avoid || []).some((a) => p.distanceTo(V(a.p)) < a.r)) {
        m.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, m);
        continue;
      }
      q.setFromEuler(e.set(rand() * 6.3, rand() * 6.3, rand() * 6.3));
      const s = (cfg.size || 0.3) * (0.55 + rand() * 0.9);
      // 1x1, 1x2 and 2x2 bricks: stretch along x / z
      const kind = rand();
      const sx = kind < 0.45 ? 1 : kind < 0.8 ? 2 : 2;
      const sz = kind < 0.8 ? 1 : 2;
      m.compose(p, q, new T.Vector3(s * sx, s, s * sz));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, pal[Math.floor(rand() * pal.length)]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    G.add(mesh);
  }

  globalThis.__stage = async (cfg) => {
    rng = cfg.seed || 7;
    if (globalThis.__stageG) {
      W.scene.remove(globalThis.__stageG);
      for (const v of globalThis.__stageVisuals || []) v.dispose?.();
    }
    const G = new T.Group();
    G.name = 'KeyartStage';
    W.scene.add(G);
    globalThis.__stageG = G;
    W.frozen = true;
    W.weather?.set?.(cfg.weather || 'clear');
    // big blocky procedural stars read as snow in a large still: keep only a few faint ones
    W.scene.traverse((o) => {
      const m = o.material;
      if (m?.fragmentShader?.includes('Crisp procedural starry sky') && !m.__keyart) {
        m.fragmentShader = m.fragmentShader.replace('r1 > 0.9945', 'r1 > 0.9992').replace('r2 > 0.9968', 'r2 > 2.0');
        m.__keyart = true;
        m.needsUpdate = true;
      }
    });
    for (const v of W.playerVisuals) v.root.visible = false;
    W.ballVisual.group.visible = false;
    if (W.ballVisual.shadowMesh) W.ballVisual.shadowMesh.visible = false;

    const cam = W.cameraController.camera;
    cam.position.copy(V(cfg.camera.pos));
    cam.up.set(0, 1, 0);
    cam.lookAt(V(cfg.camera.at));
    if (cfg.camera.roll) cam.rotateZ(cfg.camera.roll);
    cam.fov = cfg.camera.fov || 30;
    cam.aspect = innerWidth / innerHeight;
    cam.near = 0.1;
    cam.far = 900;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    const visuals = [];
    for (const a of cfg.actors || []) visuals.push(await makeActor(a, G));
    globalThis.__stageVisuals = visuals;

    if (cfg.ball) {
      const b = W.ballVisual.ballPivot.clone(true);
      b.position.copy(V(cfg.ball.pos));
      b.rotation.set(1.1, 0.4, 0.3);
      b.visible = true;
      b.traverse((o) => (o.visible = true));
      G.add(b);
      if (cfg.ball.trail) ribbonTrail(G, [cfg.ball.pos, ...cfg.ball.trail], cfg.ball.trailWidth || 1, cfg.ball.trailIntensity || 1, cfg.ball.theme);
      if (cfg.ball.aura) {
        const k = cfg.ball.aura;
        glow(G, cfg.ball.pos, 0xff2440, 2.2 * k, 0.75);
        glow(G, cfg.ball.pos, 0xffffff, 1.35 * k, 0.6);
        glow(G, cfg.ball.pos, 0x4a90ff, 0.85 * k, 0.5);
      }
    }
    for (const t of cfg.trails || []) ribbonTrail(G, t.pts, t.width || 1, t.intensity || 1, t.theme);
    for (const b of cfg.bricks || []) bricks(G, b);
    for (const s of cfg.sparks || []) sparks(G, s);
    for (const g of cfg.glows || []) glow(G, g.pos, g.color ?? 0xffffff, g.scale || 2, g.opacity ?? 0.6);
    // cinematic hero lights (local point lights / spots around the striker)
    for (const l of cfg.lights || []) {
      let L;
      if (l.type === 'spot') {
        L = new T.SpotLight(l.color ?? 0xffffff, l.intensity ?? 40, l.distance ?? 30, l.angle ?? 0.4, l.penumbra ?? 0.6, l.decay ?? 1.2);
        L.target.position.copy(V(l.target));
        G.add(L.target);
      } else {
        L = new T.PointLight(l.color ?? 0xffffff, l.intensity ?? 20, l.distance ?? 12, l.decay ?? 1.2);
      }
      L.position.copy(V(l.pos));
      G.add(L);
    }

    // crowd on its feet
    const st = W.stadium;
    if (cfg.crowd !== false) {
      st.triggerCrowdExcitement?.(1);
      for (let i = 0; i < (cfg.crowdSteps || 40); i++) st.update(1 / 30);
    }
    if (cfg.exposure && W.renderer) W.renderer.toneMappingExposure = cfg.exposure;
    // hide every DOM layer above the canvas
    for (const el of document.body.children) {
      if (!el.contains(W.renderer.domElement)) el.style.visibility = 'hidden';
    }
    let p = W.renderer.domElement;
    while (p && p !== document.body) {
      for (const sib of p.parentElement?.children || []) if (sib !== p) sib.style.visibility = 'hidden';
      p = p.parentElement;
    }
    for (let i = 0; i < 4; i++) W.postfx.render(W.scene, cam, 1 / 60);
    return { ok: true, n: visuals.length };
  };
  globalThis.__render = () => {
    const cam = W.cameraController.camera;
    W.postfx.render(W.scene, cam, 1 / 60);
  };
})();
