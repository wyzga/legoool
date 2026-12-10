// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/shaders.js); keep the two in step.
// All colours here are linear and may go above 1: what exceeds 1 is what the bloom pass turns into glow.

// One light rig for the pack and the cards, so everything shines the same way.
const LIGHT = /* glsl */`
  uniform vec3 uKey;
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform float uSilver; // 1 while a Silver card is out: its foil and its light are platinum instead of gold
  const vec3 GOLD = vec3(1.0, .69, .29);
  const vec3 HOT = vec3(1.0, .80, .46);
  // As bright as GOLD and HOT, so a Silver card's glare does not wash out its white shirts.
  const vec3 SILVER = vec3(.68, .73, .82);
  const vec3 SILVER_HOT = vec3(.79, .82, .86);

  // A photo studio seen in a mirror: ceiling light and two soft boxes.
  float studio(vec3 r) {
    float s = .26 + .5 * smoothstep(-.5, .9, r.y);
    s += 1.15 * smoothstep(.62, .97, dot(r, normalize(vec3(-.62, .46, .64))));
    s += .85 * smoothstep(.74, .98, dot(r, normalize(vec3(.72, -.18, .67))));
    return s;
  }

  // Diagonal bands of reflected light that run across the surface as it tilts.
  float sheen(vec2 uv, vec3 n) {
    float p = uv.x * .72 + uv.y * .52 + n.x * 1.5 + n.y * 1.05 + uKey.x * .8 + uKey.y * .55;
    float wide = exp(-pow((fract(p) - .5) * 11., 2.));
    float thin = exp(-pow((fract(p + .29) - .5) * 36., 2.));
    return wide + thin * .6;
  }

  vec3 facets(vec2 uv) { return texture2D(uNoise, uv).xyz - .5; }

  vec3 lampHalfway(vec3 V, vec3 world) { return normalize(normalize(uKey * 3.4 - world) + V); }
`;

const SURFACE_VERT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vN, vT, vB, vW;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.);
    vW = w.xyz;
    mat3 m = mat3(modelMatrix);
    vN = normalize(m * normal);
    vT = normalize(m * vec3(1., 0., 0.));
    vB = normalize(m * vec3(0., 1., 0.));
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

export const cardShader = {
  vertexShader: SURFACE_VERT,
  fragmentShader: /* glsl */`
    ${LIGHT}
    uniform sampler2D uMap, uMask;
    uniform vec2 uMaskTexel;
    uniform float uRare, uSweep;
    varying vec2 vUv;
    varying vec3 vN, vT, vB, vW;

    void main() {
      vec3 albedo = texture2D(uMap, vUv).rgb;
      float m = texture2D(uMask, vUv).r;

      // Stamped foil stands off the card a little, so its edges catch the light.
      float dx = texture2D(uMask, vUv + vec2(uMaskTexel.x, 0.)).r - texture2D(uMask, vUv - vec2(uMaskTexel.x, 0.)).r;
      float dy = texture2D(uMask, vUv + vec2(0., uMaskTexel.y)).r - texture2D(uMask, vUv - vec2(0., uMaskTexel.y)).r;
      vec3 j = facets(vUv * vec2(3., 4.2));
      vec3 flat_ = normalize(vN);
      vec3 n = normalize(flat_ - (vT * dx + vB * dy) * 1.5 + (vT * j.x + vB * j.y) * .06 * m);

      vec3 V = normalize(cameraPosition - vW);
      // Reflected as if the card bowed a little, so reflections cross it instead of lighting it all at once.
      vec3 R = reflect(-V, normalize(n + (vT * (vUv.x - .5) + vB * (vUv.y - .5)) * .5));
      vec3 H = lampHalfway(V, vW);
      float NH = max(dot(n, H), 0.);
      float rim = pow(1. - max(dot(flat_, V), 0.), 4.);
      float bands = sheen(vUv, flat_);

      // Lacquered card stock keeps its printed colour at rest.
      vec3 stock = albedo * (.88 + .14 * max(dot(flat_, uKey), 0.))
        + vec3(1.) * (pow(NH, 90.) * .2 + bands * .03 + rim * .2);

      // Foil mirrors the studio and throws hot glints from its tiny facets.
      vec3 tone = mix(GOLD, SILVER, uSilver), hot = mix(HOT, SILVER_HOT, uSilver);
      float glint = pow(max(dot(normalize(flat_ + (vT * j.x + vB * j.y + flat_ * j.z) * .62), H), 0.), 340.);
      vec3 foil = albedo * (.7 - uRare * .12 + studio(R) * (.4 - uRare * .12))
        + tone * (bands * .44 + pow(NH, 80.) * (1.25 - uRare * .35))
        + hot * glint * (5. + uRare * 3.);

      vec3 col = mix(stock, foil, m);

      // A single band of light across the card the moment it lands.
      if (uSweep >= 0.) {
        float s = exp(-pow((vUv.x * .7 + vUv.y * .7 - uSweep * 2.3 + .4) * 5., 2.));
        col += (tone * m * 2.4 + vec3(.3) * (1. - m)) * s;
      }

      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }
  `,
};

export const packShader = {
  vertexShader: /* glsl */`
    uniform float uW, uH, uSide, uStrip, uTearY, uProgress, uOpen;
    varying vec2 vUv, vP;
    varying vec3 vN, vT, vB, vW;

    void main() {
      vec3 p = position;
      vec3 n = normal;
      vUv = uv;
      vP = vec2(p.x / uW + .5, p.y / uH + .5);
      float y0 = (uTearY - .5) * uH;

      if (uStrip > .5) {
        // The strip folds over towards the viewer as the tear runs past it.
        float s = .38;
        float l = clamp((uProgress * (1. + s) - vP.x) / s, 0., 1.);
        l = l * l * (3. - 2. * l);
        float dy = p.y - y0;
        float a = l * (.95 + dy * 1.6);
        float c = cos(a), si = sin(a);
        float z = p.z;
        p.y = y0 + dy * c - z * si + l * .05;
        p.z = dy * si + z * c;
        n = vec3(n.x, n.y * c - n.z * si, n.y * si + n.z * c);
      } else {
        // Once torn, the sheets gape apart at the top.
        p.z += uSide * uOpen * .22 * exp(-max(y0 - p.y, 0.) * 3.2);
      }

      vec4 w = modelMatrix * vec4(p, 1.);
      vW = w.xyz;
      mat3 m = mat3(modelMatrix);
      vN = normalize(m * n);
      vT = normalize(m * vec3(1., 0., 0.));
      vB = normalize(m * vec3(0., 1., 0.));
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */`
    ${LIGHT}
    uniform sampler2D uMap, uMask;
    uniform float uClip, uStrip, uTearY, uProgress, uGlow, uInner;
    varying vec2 vUv, vP;
    varying vec3 vN, vT, vB, vW;

    float luma(vec2 uv) { return dot(textureLod(uMap, uv, 3.).rgb, vec3(.3, .6, .1)); }
    float jag(float x) { return sin(x * 47.) * .0035 + sin(x * 113. + 1.7) * .0022 + sin(x * 271. + .4) * .0012; }

    void main() {
      vec4 t = texture2D(uMap, vUv);
      float alpha = clamp((t.a - .5) / max(fwidth(t.a), 1e-4) + .5, 0., 1.);
      if (alpha < .02) discard;

      float d = uTearY + jag(vP.x) - vP.y; // above zero: below the tear line
      if (uClip > .5) {
        if (uStrip > .5 ? d > 0. : d < 0.) discard;
      }

      float m = texture2D(uMask, vUv).r;
      vec3 flat_ = normalize(vN);

      // The creases are already in the picture: their shape comes from its blurred brightness.
      float e = .007;
      float gx = luma(vUv + vec2(e, 0.)) - luma(vUv - vec2(e, 0.));
      float gy = luma(vUv + vec2(0., e)) - luma(vUv - vec2(0., e));
      vec3 n = normalize(flat_ - (vT * gx + vB * gy) * 2.3);

      vec3 V = normalize(cameraPosition - vW);
      vec3 R = reflect(-V, n);
      vec3 H = lampHalfway(V, vW);
      float NH = max(dot(n, H), 0.);
      float bands = sheen(vP, n);
      float env = studio(R);
      vec3 j = facets(vUv * vec2(2.4, 3.6));
      float glint = pow(max(dot(normalize(flat_ + (vT * j.x + vB * j.y + flat_ * j.z) * .5), H), 0.), 300.);

      vec3 gold = t.rgb * (.74 + env * .36) + GOLD * (bands * .42 + pow(NH, 64.) * .95) + HOT * glint * 3.;
      vec3 print = t.rgb * (.82 + env * .32) + vec3(1., .62, .62) * (bands * .05 + pow(NH, 80.) * .16);
      vec3 col = mix(print, gold, m);

      if (!gl_FrontFacing) col = vec3(.2, .12, .05) * (.5 + env);

      // Light from inside: first a seam along the tear line, then pouring out of the opening. A Silver card shines white.
      vec3 inside = mix(HOT, SILVER_HOT, uSilver);
      float seam = exp(-d * d * 7000.) + exp(-abs(d) * 34.) * .16;
      col += inside * uGlow * seam * (uStrip > .5 ? .7 : 1.7);
      if (uStrip < .5) col += inside * uInner * exp(-max(d, 0.) * (gl_FrontFacing ? 15. : 3.)) * (gl_FrontFacing ? .95 : 2.2);

      gl_FragColor = vec4(col, alpha);
      #include <colorspace_fragment>
    }
  `,
};

const FULLSCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }
`;

export const backgroundShader = {
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D uStadium;
    uniform float uAspect, uGlow, uGold, uDim, uSilver;
    uniform vec2 uParallax, uStadiumSize;
    varying vec2 vUv;
    const vec3 GOLD = vec3(1., .69, .29);

    void main() {
      vec2 p = (vUv - .5) * vec2(uAspect, 1.);
      float r = length(p * vec2(1., .82));

      vec3 col = mix(vec3(.082, .005, .016), vec3(.007, .001, .003), smoothstep(0., .58, r));

      // The app's diamond lattice, faint, drifting a little against the foreground.
      vec2 g = (p + uParallax * .012) * vec2(6.4, 4.6);
      float line = min(abs(fract(g.x + g.y) - .5), abs(fract(g.x - g.y) - .5));
      col += vec3(.026, .007, .007) * smoothstep(.014, .002, line) * (1. - smoothstep(.12, .56, r));

      // The stand with the seats' star, engraved in the lower part of the screen.
      float width = max(uAspect * 1.5, 1.05);
      vec2 s = vec2((p.x + uParallax.x * .02) / width + .5, (p.y + .5 - .0) / (width / uStadiumSize.x * uStadiumSize.y));
      if (s.y < 1.) {
        float fade = smoothstep(0., .34, s.y) * (1. - smoothstep(.72, 1., s.y));
        col += texture2D(uStadium, s).rgb * vec3(.3, .17, .1) * fade * (.34 + uGlow * .6);
      }

      col *= 1. - uDim * .7;
      col = mix(col, mix(vec3(.085, .036, .008), vec3(.05, .055, .066), uSilver), uGold * .8 * (1. - smoothstep(.05, .62, r)));
      col += mix(vec3(1., .4, .13), vec3(.55, .62, .75), uSilver) * uGlow * exp(-r * r * 11.) * .3;

      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }
  `,
};

export const burstShader = {
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
  `,
  fragmentShader: /* glsl */`
    uniform float uTime, uRays, uRing, uRare, uSilver;
    varying vec2 vUv;
    const vec3 GOLD = vec3(1., .69, .29);

    void main() {
      vec2 p = (vUv - .5) * 2.;
      float r = length(p);
      float a = atan(p.y, p.x);

      float beams = pow(.5 + .5 * sin(a * 11. + uTime * .5) * sin(a * 7. - uTime * .33 + 1.), 2.6);
      beams += pow(.5 + .5 * sin(a * 27. - uTime * .21), 9.) * .55;
      float falloff = exp(-r * (3.4 - uRare * .9));
      vec3 tone = mix(GOLD, vec3(.8, .86, .96), uSilver);
      vec3 col = tone * beams * falloff * uRays * 1.6 + mix(vec3(1., .8, .5), vec3(.9, .94, 1.), uSilver) * exp(-r * r * 26.) * uRays * .9;

      if (uRing >= 0. && uRing < 1.) {
        float at = uRing * (.72 + uRare * .2);
        float w = .012 + uRing * .03;
        col += mix(mix(vec3(1., .85, .55), vec3(.95, .97, 1.), uSilver), tone, uRing) * exp(-pow((r - at) / w, 2.)) * (1. - uRing) * (1. - uRing) * 3.;
      }

      col *= smoothstep(1., .72, r);
      gl_FragColor = vec4(col, 1.);
    }
  `,
};

export const flashShader = {
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */`
    uniform float uFlash, uSilver;
    varying vec2 vUv;
    void main() {
      float r = length(vUv - .5);
      gl_FragColor = vec4(mix(vec3(1., .8, .5), vec3(.9, .94, 1.), uSilver) * uFlash * (1.25 - r), 1.);
    }
  `,
};

export const sparkShader = {
  vertexShader: /* glsl */`
    attribute vec3 aStart, aVelocity;
    attribute vec4 aMeta; // born, life, size, drag
    attribute float aGravity;
    uniform float uTime, uScale;
    varying float vFade;

    void main() {
      float age = uTime - aMeta.x;
      float k = age / aMeta.y;
      if (k < 0. || k > 1.) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vFade = 0.; return; }
      float drag = aMeta.w;
      vec3 p = aStart + aVelocity * (1. - exp(-drag * age)) / drag;
      p.y -= aGravity * age * age * .5;
      vec4 view = viewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * view;
      gl_PointSize = aMeta.z * uScale / -view.z * (1. - k * k * .7);
      vFade = smoothstep(0., .06, k) * (1. - k);
    }
  `,
  fragmentShader: /* glsl */`
    uniform float uSilver;
    varying float vFade;
    void main() {
      float r = length(gl_PointCoord - .5) * 2.;
      float core = exp(-r * r * 8.);
      gl_FragColor = vec4((mix(vec3(1., .69, .31), vec3(.8, .86, .96), uSilver) * core * 2.8 + vec3(1.) * pow(core, 5.) * 1.6) * vFade, 1.);
    }
  `,
};
