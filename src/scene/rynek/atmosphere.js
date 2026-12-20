import * as T from 'three';
import { umbrellas } from './market.js';
import { torch, torchHeight } from './clothHall.js';
import { paint, random } from '../park1932/bricks.js';

function skyDome(scene, night) {
  const sky = new T.Mesh(
    new T.SphereGeometry(218, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      defines: night ? { NIGHT: 1 } : {},
      vertexShader: `varying vec3 dir;
      void main(){dir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 dir;
      float hash(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
      }
      void main(){
        vec3 d=normalize(dir);
        #ifdef NIGHT
        // Warm light above the rooftops, fading into the clear blue sky.
        vec3 sky=mix(vec3(.073,.035,.057),vec3(.010,.019,.053),smoothstep(.0,.37,d.y));
        sky=mix(sky,vec3(.002,.004,.018),smoothstep(.32,.85,d.y));
        vec2 p=d.xz*vec2(1.7,4.2)/max(.15,d.y+.13);
        float wisps=smoothstep(.69,.93,.64*noise(p)+.26*noise(2.1*p)+.1*noise(4.5*p));
        gl_FragColor=vec4(sky+vec3(.009,.010,.014)*wisps,1.);
        #else
        vec2 p=d.xz*2.78/max(.07,d.y+.13);
        float n=0.,a=.59;
        for(int i=0;i<7;i++){n+=a*noise(p);p=mat2(1.7,-1.23,1.23,1.7)*p;a*=.5;}
        vec3 sky=mix(vec3(.33,.37,.45),vec3(.127,.45,.57),smoothstep(.0,.48,d.y));
        vec3 cloud=mix(vec3(.07,.14,.21),vec3(.39,.55,.58),smoothstep(.27,.72,n));
        gl_FragColor=vec4(mix(sky,cloud,(1.-smoothstep(.23,.72,n))*smoothstep(.02,.4,d.y)),1.);
        #endif
        #include <colorspace_fragment>
      }`,
    }),
  );
  if (night) sky.position.y = 8.55;
  sky.renderOrder = -2;
  scene.add(sky);
}

function stars(scene) {
  // Sample the hemisphere uniformly. The seeded directions stay fixed on
  // camera turns and the soft point edges keep dim stars visible between pixels.
  const rand = random(1906);
  const positions = [], magnitudes = [];
  for (let i = 0; i < 1050; i++) {
    const azimuth = rand() * Math.PI * 2;
    const y = rand();
    const r = Math.sqrt(1 - y * y);
    positions.push(210 * r * Math.cos(azimuth), 210 * y, 210 * r * Math.sin(azimuth));
    magnitudes.push(rand() ** 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('brightness', new T.Float32BufferAttribute(magnitudes, 1));
  const field = new T.Points(geometry, new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      attribute float brightness;
      varying float intensity;
      void main(){
        float clearSky=smoothstep(.075,.36,normalize(position).y);
        intensity=(.21+.53*brightness)*clearSky;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=3.+2.*brightness;
      }`,
    fragmentShader: `
      varying float intensity;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(.76,.86,1.,intensity*exp(-20.*dot(p,p)));
        #include <colorspace_fragment>
      }`,
  }));
  field.position.y = 8.55;
  field.renderOrder = -1;
  scene.add(field);
}

function evening(scene) {
  scene.fog = new T.FogExp2(0x738391, 0.0071);
  scene.add(new T.HemisphereLight(0xa8d8f6, 0x66515b, 0.71));
  const key = new T.DirectionalLight(0xffdeba, 0.78);
  key.position.set(-30, 25, 11);
  scene.add(key);
  const rim = new T.DirectionalLight(0x78cfff, 0.62);
  rim.position.set(13, 11, -19);
  scene.add(rim);
}

function nightLights(scene) {
  stars(scene);
  scene.fog = new T.FogExp2(0x30131a, 0.0082);
  scene.add(new T.HemisphereLight(0xb8cdef, 0x563034, 0.072));
  const warm = new T.DirectionalLight(0xff3522, 0.225);
  warm.position.set(-30, 12, 16);
  scene.add(warm);
  const blue = new T.DirectionalLight(0x89eaff, 0.105);
  blue.position.set(1, 9, -28);
  scene.add(blue);
}

export function atmosphere(scene, night) {
  const low = scene.userData.low;
  skyDome(scene, night);
  if (night) nightLights(scene);
  else evening(scene);
  const rand = random(1967);
  const halo = paint('Łuna', 256, 256, (g) => {
    const radial = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [r, a] of [
      [0, 1],
      [0.045, 0.92],
      [0.11, 0.48],
      [0.23, 0.23],
      [0.5, 0.082],
      [1, 0],
    ])
      radial.addColorStop(r, 'rgba(255,255,255,' + a + ')');
    g.fillStyle = radial;
    g.fillRect(0, 0, 256, 256);
  });
  const haze = paint('Dym', 256, 256, (g) => {
    for (let i = 0; i < (night ? 135 : 85); i++) {
      const a = rand() * 6.28,
        r = rand() * 79;
      const x = 128 + r * Math.sin(a),
        y = 128 + r * Math.cos(a);
      const gradient = g.createRadialGradient(x, y, 0, x, y, night ? 9 + rand() * 21 : 23 + rand() * 27);
      gradient.addColorStop(0, 'rgba(255,255,255,.26)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 256, 256);
    }
  });
  function glow(x, y, z, color, size, opacity = 1) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: halo,
        color,
        opacity,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: T.AdditiveBlending,
      }),
    );
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    s.renderOrder = 3;
    scene.add(s);
    return s;
  }
  const beam = (night ? [7, 19, 44, 74] : [6, 14, 36]).map((size) => {
    const s = glow(10.4, 5.55, -52.48, night ? 0x8feaff : 0xfff0cc, size, size > 20 ? 0.82 : 1);
    // The light scattering in the lens is visible in front of the lamp casing.
    s.material.depthTest = false;
    return s;
  });
  const flood = new T.PointLight(night ? 0x80eaff : 0xffe6be, night ? 115 : 83, 22);
  flood.position.set(10.4, 5.56, -51.8);
  scene.add(flood);
  for (let i = 0; i < 16; i++) glow(22 + i * 3.46, 3.55, -84, 0xffae5c, 4, 0.65);
  for (let i = 0; i < 19; i++) glow(78, 3.45, -77 + i * 5.2, 0xffae5c, 6, 0.83);
  if (!night) glow(-7.21, 6.32, -9.19, 0xffa646, 2.6, 0.88);
  for (const [x, z] of umbrellas) glow(x, 1.96, z + 0.38, 0xffb05a, 1.35, 0.94);
  if (night) {
    for (let i = 0; i < 16; i++) glow(82 + i * 3, 3.8, -15, 0xffdb9c, 2.1, 1);
    for (let i = 0; i < 10; i++) glow(25 + i * 0.76, 2.64, -62, 0x2698ff, 1.63, 0.93);
    for (let i = 0; i < 9; i++) glow(-20 - i * 0.34, 2.64, -72, 0x2698ff, 1.74, 0.81);
  }
  const flash = [];
  for (let i = 0; i < (low ? 350 : night ? 1450 : 165); i++) {
    const x = rand() * 102 - 34,
      z = night ? rand() * 101 - 72 : -rand() * 66 - 8;
    if (Math.hypot(x - 42, z + 12) < 6 || x < z - 0.65 || z > Math.max(1.3, 0.49 * x - 2) || Math.hypot(x, z) < 6) continue;
    const s = glow(x, 2 + rand() * 0.32, z, 0xc3eeff, night ? 0.22 + rand() * 0.47 : 0.48 + rand() * 0.73);
    flash.push({ s, x });
  }
  // x, z, ignition, brightness, optional burnout, direction of the smoke
  const sources = night
    ? [
        [5.84, -15.8, -9, 0.92, 14, -1],
        [-12.7, -31, -7, 1.08, 43],
        [-17, -54, -6, 0.79, 45],
        [15.8, -30, -7, 1.35, 47],
        [36, -37, -10, 0.81, 26],
        [28, -56, -6, 0.86, 37],
        [50, 6, -4, 1.3, 44],
        [-25, -49, 12.7, 1.02],
        [2, -60, 14.4, 0.91],
        [18, -48, 18.3, 0.91],
        [-5.7, -17.4, 21.3, 1.14],
        [20.8, -6.8, 43.8, 1.68],
        [5.2, -15.6, 50.7, 1.2, 70, -1],
        [-7, -10.7, 54.2, 0.96],
      ]
    : [
        [-13.2, -21.5, -8, 1.33],
        [-34, -55, -7, 0.67],
        [-10, -61, 1.24, 0.82],
        [11.3, -63, 22.94, 0.9],
        [-12.6, -22, 24.3, 1.58],
      ];
  if (night) sources.push([torch.x, torch.z, 8.6, 1.65, 66, 1, true]);
  const flares = sources.map(([x, z, start, power, end = 100, wind = 1, streetOnly = false]) => {
    const light = new T.PointLight(night ? 0xff1804 : 0xff0e02, 0, night ? 18 : 23);
    light.position.set(x, 2.4, z);
    // Keep the distant fires as billboards on slower GPUs.
    if (!low || Math.hypot(x, z) < 23) scene.add(light);
    const lights = [
      glow(x, 2.35, z, 0xff2003, (night ? 10 : 16) * power),
      glow(x, 2.35, z, 0xff4105, 6),
      glow(x, 2.35, z, 0xffdf91, night ? 4.1 : 2.9),
    ];
    if (streetOnly) {
      light.color.setHex(0xff063d);
      lights[0].material.color.setHex(0xff064a);
      lights[1].material.color.setHex(0xff1961);
      lights[2].material.color.setHex(0xffefff);
    }
    const puffs = Array.from({ length: low ? 10 : 24 }, () => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: haze, depthWrite: false, transparent: true }));
      scene.add(s);
      return { s, phase: rand() * 6.28 };
    });
    const sparks = Array.from({ length: low ? 5 : 23 }, () => glow(x, 2.4, z, 0xffb258, 0.3 + rand() * 0.33));
    return { start, end, wind, power, x, z, light, lights, puffs, sparks, streetOnly };
  });
  const ember = new T.Color(0xff511c),
    smoke = new T.Color(night ? 0x51383e : 0x797581);
  const cold = new T.Color(0xa2becb);
  const ramp = T.MathUtils.smoothstep;
  return (t, street) => {
    if (night) {
      const brightness = 1.02 + 0.56 * Math.exp(-(((t - 33.8) / 2.4) ** 2)) + 0.09 * Math.sin(t * 0.85);
      beam.forEach((s, i) => (s.material.opacity = brightness * (1.34 - i * 0.22)));
    }
    const phones = night ? 0.24 + 1.23 * ramp(t, 5, 12) + 0.91 * ramp(t, 25, 32) : 0.08;
    flash.forEach(({ s, x }, i) => {
      const sway = Math.sin(t * 2.57 + i * 6.79);
      s.position.x = x + 0.24 * sway;
      s.position.y = 1.94 + 0.14 * Math.cos(i + t * 5.12);
      s.material.opacity = phones * (0.54 + 0.46 * sway) + 0.84 * Math.max(0, Math.sin(i * 19.4 + t * 2.9)) ** 16;
    });
    for (const { x, z, start, end, wind, power, light, lights, puffs, sparks, streetOnly } of flares) {
      const age = streetOnly && !street ? -1 : t - start;
      const height = streetOnly ? torchHeight(t) : 2.28;
      const amp =
        ramp(age, 0, 0.45) *
        (1 - ramp(t, end - 1.6, end)) *
        power *
        (0.94 + 0.08 * Math.sin(32 * t + x) + 0.04 * Math.sin(t * 46));
      light.intensity = amp * (night ? 82 : 318);
      light.position.y = streetOnly ? height : height + 0.18 * Math.sin(t * 4.3 + x);
      for (const s of lights) {
        s.visible = amp > 0;
        s.material.opacity = amp;
        s.position.y = light.position.y;
      }
      puffs.forEach(({ s, phase }, i) => {
        const sec = (t + i * 12 / puffs.length + 30) % 12;
        s.visible = sec <= age && t - sec < end;
        if (!s.visible) return;
        s.position.set(
          x + sec * (wind < 0 ? -1.27 : 0.54) + Math.sin(phase + sec) * sec * 0.28,
          height + 0.03 + sec * (wind < 0 ? 0.43 + 0.06 * sec : 1.29),
          z - sec * 0.41 + Math.cos(phase) * sec * 0.37,
        );
        s.scale.setScalar(1.56 + sec * (wind < 0 ? 0.64 : 1.54));
        s.material.rotation = phase + sec * 0.25;
        s.material.opacity = (1 - sec / 12) * (wind < 0 ? 0.92 : 0.48) * power * (1 - ramp(t - sec, end - 1.5, end));
        s.material.color.copy(ember).lerp(wind < 0 ? cold : smoke, ramp(sec, 0, wind < 0 ? 1.7 : night ? 3 : 5));
        if (streetOnly) {
          s.material.opacity *= 1.55;
          s.material.color.setHex(0xff6594).lerp(smoke, ramp(sec, 0, 5));
        }
      });
      sparks.forEach((s, i) => {
        s.visible = amp > 0;
        const a = (i * 0.373 + t * 1.35) % 1;
        s.position.set(x + a * Math.sin(i * 31.4 + i * 0.53), height + 0.02 + a * 2.2 - a * a, z + a * Math.cos(i * 25.4));
        s.material.opacity = (1 - a) * amp;
      });
    }
  };
}
