/** Shared noise. Value noise rather than simplex: cheaper, and it only drives soft plasma. */
const NOISE = /* glsl */ `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
          mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
          mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 17.0;
      a *= 0.5;
    }
    return s;
  }
`;

/* No-ops when rendering into the HDR composer; needed when effects are off. */
const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const SURFACE_VERTEX = /* glsl */ `
  varying vec3 vObject;
  varying vec3 vNormalV;
  varying vec3 vView;
  void main() {
    vObject = position;
    vNormalV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

/** Floating core: dark plasma crossed by bright filaments, so it keeps structure at full output. */
export const coreShader = {
  vertexShader: /* glsl */ `
    uniform float uTime;
    uniform float uLow;
    varying vec3 vObject;
    varying vec3 vNormalV;
    varying vec3 vView;
    ${NOISE}
    void main() {
      vObject = position;
      float swell = (vnoise(normal * 2.6 + uTime * 0.5) - 0.5) * (0.05 + uLow * 0.3);
      vNormalV = normalize(normalMatrix * normal);
      vec4 mv = modelViewMatrix * vec4(position + normal * swell, 1.0);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uEnergy;
    uniform float uThought;
    uniform float uHigh;
    uniform vec3 uColor;
    varying vec3 vObject;
    varying vec3 vNormalV;
    varying vec3 vView;
    ${NOISE}
    void main() {
      vec3 p = vObject * 4.2;
      float warp = fbm(p + vec3(0.0, uTime * 0.18, -uTime * 0.12));
      float field = fbm(p * 1.5 + warp * (2.2 + uThought * 1.6) - uTime * 0.16);
      float filament = pow(1.0 - abs(2.0 * field - 0.94), 11.0);
      float facing = clamp(dot(normalize(vNormalV), normalize(vView)), 0.0, 1.0);
      float rim = pow(1.0 - facing, 2.6);
      // Saturated on purpose: the filmic curve pulls bright light toward white by itself.
      vec3 deep = uColor * mix(uColor, vec3(1.0), 0.38);
      vec3 color = deep * (0.05 + warp * 0.3);
      color += deep * filament * (3.0 + uHigh * 4.0);
      color += uColor * pow(filament, 3.0) * 1.3;
      color += deep * rim * 1.9;
      gl_FragColor = vec4(color * uEnergy, 1.0);
      ${OUTPUT}
    }
  `,
};

/** Emitter face behind the grille. */
export const plasmaDiscShader = {
  vertexShader: SURFACE_VERTEX,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uEnergy;
    uniform float uLow;
    uniform vec3 uColor;
    varying vec3 vObject;
    ${NOISE}
    void main() {
      float r = length(vObject.xy) / 0.98;
      float a = atan(vObject.y, vObject.x);
      vec3 swirl = vec3(cos(a + r * 2.4 - uTime * 0.25), sin(a + r * 2.4 - uTime * 0.25), r * 2.5 - uTime * 0.4);
      float n = fbm(swirl * 2.4);
      float body = smoothstep(1.0, 0.25, r) * (0.35 + n * 0.9);
      float edge = smoothstep(0.86, 0.94, r) * smoothstep(1.0, 0.96, r);
      vec3 deep = uColor * mix(uColor, vec3(1.0), 0.3);
      vec3 color = deep * (body * (0.6 + uLow * 1.6) + edge * (0.9 + n));
      gl_FragColor = vec4(color * uEnergy, 1.0);
      ${OUTPUT}
    }
  `,
};

/** Light travelling along a ring's inlay: a dim base with one or more comet heads. */
export const inlayShader = {
  vertexShader: SURFACE_VERTEX,
  fragmentShader: /* glsl */ `
    uniform float uPhase;
    uniform float uHeads;
    uniform float uEnergy;
    uniform float uHover;
    uniform float uMid;
    uniform float uReveal;
    uniform vec3 uColor;
    varying vec3 vObject;
    void main() {
      float turn = atan(vObject.y, vObject.x) / 6.2831853 + 0.5;
      if (turn > uReveal) discard;
      float trail = pow(fract(turn * uHeads - uPhase), 7.0);
      float glow = 0.12 + trail * (1.5 + uMid * 2.5) + uHover * 1.1 + uMid * 0.5;
      vec3 color = mix(uColor, vec3(1.0), trail * 0.4) * glow * (0.35 + uEnergy);
      gl_FragColor = vec4(color, 1.0);
      ${OUTPUT}
    }
  `,
};

/** Containment shell: invisible face-on, legible at grazing angles, with a fine graticule. */
export const shellShader = {
  vertexShader: SURFACE_VERTEX,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uEnergy;
    uniform float uVoice;
    uniform float uLevel;
    uniform float uReveal;
    uniform vec3 uColor;
    varying vec3 vObject;
    varying vec3 vNormalV;
    varying vec3 vView;
    void main() {
      vec3 n = normalize(vObject);
      float facing = abs(dot(normalize(vNormalV), normalize(vView)));
      // Fades again at the very edge, so the silhouette never reads as a hard bubble.
      float rim = pow(1.0 - facing, 3.0) * smoothstep(0.0, 0.22, facing);
      float lat = asin(clamp(n.y, -1.0, 1.0));
      float lon = atan(n.z, n.x);
      float latLine = 1.0 - smoothstep(0.0, fwidth(lat) * 1.2, abs(fract(lat * 3.8197 + 0.5) - 0.5) / 3.8197);
      float lonLine = 1.0 - smoothstep(0.0, fwidth(lon) * 1.2, abs(fract(lon * 1.9099 + 0.5) - 0.5) / 1.9099);
      float grid = max(latLine, lonLine * step(abs(lat), 1.3));
      // Rings of light leave the front pole while it speaks, scaled by real output level.
      float wave = pow(0.5 + 0.5 * sin(acos(clamp(n.z, -1.0, 1.0)) * 9.0 - uTime * 6.0), 6.0);
      float alpha = rim * 0.022 + grid * (0.005 + rim * 0.11) + wave * uVoice * uLevel * 0.12;
      gl_FragColor = vec4(uColor * alpha * (0.5 + uEnergy) * uReveal, 1.0);
      ${OUTPUT}
    }
  `,
};

/** Particle motion runs entirely on the GPU; the CPU only updates uniforms. */
export const particleShader = {
  vertexShader: /* glsl */ `
    attribute vec4 aOrbit; // radius, angle, height, speed
    attribute float aSeed;
    uniform float uTime;
    uniform float uThought;
    uniform float uVoice;
    uniform float uHigh;
    uniform float uLow;
    uniform float uReveal;
    uniform float uScale;
    varying float vAlpha;
    varying float vSeed;
    void main() {
      // Thinking draws matter inward; at rest it simply circulates.
      float infall = fract(aSeed * 7.0 - uTime * 0.09);
      float radius = mix(aOrbit.x, mix(0.9, aOrbit.x, infall), uThought * 0.85);
      radius *= 1.0 + uLow * uVoice * 0.12;
      radius = mix(0.2, radius, uReveal);
      float angle = aOrbit.y + uTime * aOrbit.w;
      float wobble = sin(uTime * 0.6 + aSeed * 40.0) * 0.07;
      vec3 p = vec3(cos(angle) * radius, aOrbit.z * mix(1.0, 0.45, uThought) + wobble, sin(angle) * radius);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uScale * (0.010 + 0.020 * aSeed * aSeed) * (1.0 + uHigh * 1.8) / -mv.z;
      float twinkle = 0.55 + 0.45 * sin(uTime * (0.7 + aSeed * 2.0) + aSeed * 90.0);
      vAlpha = twinkle * uReveal * (0.3 + 0.7 * smoothstep(-13.0, -6.0, mv.z));
      vSeed = aSeed;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uEnergy;
    uniform vec3 uColor;
    varying float vAlpha;
    varying float vSeed;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float disc = pow(max(0.0, 1.0 - d), 2.2);
      vec3 color = mix(uColor, vec3(0.62, 0.55, 0.95), step(0.86, vSeed) * 0.7);
      gl_FragColor = vec4(color * disc * vAlpha * (0.5 + uEnergy), 1.0);
      ${OUTPUT}
    }
  `,
};

/** Full-screen backdrop: graphite haze lit by the entity, dithered to avoid banding. */
export const backdropShader = {
  vertexShader: /* glsl */ `
    varying vec2 vNdc;
    void main() {
      vNdc = position.xy;
      gl_Position = vec4(position.xy, 1.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uAspect;
    uniform float uEnergy;
    uniform float uReveal;
    uniform vec2 uCentre;
    uniform vec3 uColor;
    varying vec2 vNdc;
    ${NOISE}
    void main() {
      vec2 p = vNdc - uCentre;
      p.x *= uAspect;
      float r = length(p);
      // Two octaves, not fbm: this runs on every pixel and is too soft to show more.
      vec3 q = vec3(p * 1.4, uTime * 0.03);
      float haze = vnoise(q) * 0.62 + vnoise(q * 2.1 + 9.0) * 0.32;
      float halo = exp(-r * r * 1.5) * (0.5 + haze * 0.9);
      float beam = exp(-abs(p.y) * 7.0) * exp(-r * 0.9) * (0.4 + haze);
      vec3 base = vec3(0.0034, 0.0042, 0.0058) * (1.0 + haze * 0.9);
      vec3 color = base + uColor * (halo * 0.045 + beam * 0.012) * uEnergy;
      color += (hash31(vec3(gl_FragCoord.xy, 1.0)) - 0.5) * 0.0016;
      gl_FragColor = vec4(max(color, 0.0) * uReveal, 1.0);
      ${OUTPUT}
    }
  `,
};
