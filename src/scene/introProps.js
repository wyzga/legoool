// Intro-only props: the inflatable (blue, like the real one) Wisła walkout tunnel rolled out over the Stand A tunnel arch.
// (The modelled arch is ~2 m tall while minifigs are 2.35 — the inflatable hides that and gives
// the walkout a proper dark mouth to emerge from.) Everything here is owned and disposed.
import * as THREE from 'three';

function makeBannerTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d');
  // Navy panel, white piping, a thin red pinstripe as the only red detail
  g.fillStyle = '#0a1f44';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 12, c.width, 10);
  g.fillRect(0, c.height - 22, c.width, 10);
  g.fillStyle = '#c8102e';
  g.fillRect(0, 22, c.width, 4);
  g.fillRect(0, c.height - 26, c.width, 4);
  g.fillStyle = '#ffffff';
  g.font = 'italic 900 64px Archivo, "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('★  WISŁA KRAKÓW  ★', c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * @param {{x:number, zBack:number, zMouth:number, radius:number, wallH:number}} T
 */
export function createInflatableTunnel(T) {
  const group = new THREE.Group();
  group.name = 'IntroInflatableTunnel';
  const owned = [];
  const own = (o) => {
    owned.push(o);
    return o;
  };

  const len = T.zMouth - T.zBack;
  const zMid = (T.zMouth + T.zBack) / 2;
  const R = T.radius;
  const H = T.wallH;

  // Wisła blue body. A faint blue emissive keeps it reading as blue (not black) under the
  // night floodlights, whose key light comes from high above and behind the stand.
  const blue = own(
    new THREE.MeshStandardMaterial({ color: 0x1b3f8f, roughness: 0.5, metalness: 0.0, emissive: 0x0b1d4a, emissiveIntensity: 0.55 })
  );
  const white = own(new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.5 }));
  // Inflated mouth tube: a brighter royal blue so the front reads blue head-on
  const royal = own(
    new THREE.MeshStandardMaterial({ color: 0x2452b0, roughness: 0.42, emissive: 0x0e2766, emissiveIntensity: 0.6 })
  );
  const inner = own(new THREE.MeshBasicMaterial({ color: 0x05070d, side: THREE.BackSide }));
  const dark = own(new THREE.MeshBasicMaterial({ color: 0x030408 }));
  const bannerTex = own(makeBannerTexture());
  const banner = own(
    new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.5, emissive: 0xffffff, emissiveMap: bannerTex, emissiveIntensity: 0.18 })
  );

  // Arched roof: half cylinder along Z
  const roofGeo = own(new THREE.CylinderGeometry(R, R, len, 28, 1, true, -Math.PI / 2, Math.PI));
  roofGeo.rotateX(-Math.PI / 2); // half shell on top (+Y), axis along Z
  const roof = new THREE.Mesh(roofGeo, blue);
  roof.position.set(T.x, H, zMid);
  roof.castShadow = true;
  group.add(roof);
  const roofIn = new THREE.Mesh(roofGeo, inner);
  roofIn.position.copy(roof.position);
  roofIn.scale.setScalar(0.97);
  group.add(roofIn);

  // Side walls with the club banner
  const wallGeo = own(new THREE.BoxGeometry(0.12, H, len));
  const bannerGeo = own(new THREE.PlaneGeometry(len * 0.92, H * 0.78));
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, blue);
    wall.position.set(T.x + s * (R - 0.06), H / 2, zMid);
    wall.castShadow = true;
    group.add(wall);
    const wallIn = new THREE.Mesh(wallGeo, dark);
    wallIn.position.set(T.x + s * (R - 0.16), H / 2, zMid);
    wallIn.scale.set(0.3, 0.999, 0.999);
    group.add(wallIn);
    const b = new THREE.Mesh(bannerGeo, banner);
    b.position.set(T.x + s * (R + 0.005), H * 0.5, zMid);
    b.rotation.y = s * Math.PI / 2;
    group.add(b);
  }

  // Thin white piping ribs + a fat royal-blue inflated mouth rim with white piping
  const ribGeo = own(new THREE.TorusGeometry(R + 0.02, 0.06, 8, 28, Math.PI));
  const n = 4;
  for (let i = 0; i < n; i++) {
    const rib = new THREE.Mesh(ribGeo, white);
    rib.position.set(T.x, H, T.zBack + (len * (i + 0.5)) / n);
    group.add(rib);
  }
  const rimGeo = own(new THREE.TorusGeometry(R + 0.08, 0.24, 10, 32, Math.PI));
  const rim = new THREE.Mesh(rimGeo, royal);
  rim.position.set(T.x, H, T.zMouth);
  rim.castShadow = true;
  group.add(rim);
  const pipeGeo = own(new THREE.TorusGeometry(R - 0.14, 0.045, 6, 32, Math.PI));
  const pipe = new THREE.Mesh(pipeGeo, white);
  pipe.position.set(T.x, H, T.zMouth + 0.2);
  group.add(pipe);
  const postGeo = own(new THREE.CylinderGeometry(0.24, 0.26, H, 12));
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, royal);
    post.position.set(T.x + s * (R + 0.08), H / 2, T.zMouth);
    group.add(post);
  }

  // Dark back wall, placed just in front of the modelled Stand A arch (its face sits at
  // z ≈ -22.0), so neither the arch's white frame nor the stand shows through the mouth
  // Cut to the tunnel's own profile (walls + half-round roof) so no corner pokes out.
  const prof = new THREE.Shape();
  const r = R - 0.03;
  prof.moveTo(-r, 0);
  prof.lineTo(r, 0);
  prof.lineTo(r, H);
  prof.absarc(0, H, r, 0, Math.PI, false);
  prof.lineTo(-r, 0);
  const backGeo = own(new THREE.ShapeGeometry(prof, 24));
  const back = new THREE.Mesh(backGeo, dark);
  back.position.set(T.x, 0, Math.max(T.zBack + 0.02, -21.9));
  group.add(back);

  return {
    group,
    dispose() {
      group.parent?.remove(group);
      for (const o of owned) o.dispose?.();
      owned.length = 0;
    },
  };
}
