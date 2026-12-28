import * as THREE from 'three';

export interface SkyRenderState {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  nightFactor: number;
  goldenFactor: number;
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;

varying vec3 vWorldDir;

uniform float uTime;
uniform float uNightFactor;
uniform float uGoldenFactor;
uniform float uSteps;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uFogColor;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbmCloud(vec3 p) {
  float sum = 0.0;
  float amp = 0.52;
  sum += amp * noise3(p); p = p * 2.04 + vec3(4.2, 1.3, 2.7); amp *= 0.5;
  sum += amp * noise3(p); p = p * 2.08 + vec3(1.7, 3.1, 5.1); amp *= 0.5;
  sum += amp * noise3(p); p = p * 2.12 + vec3(2.9, 2.2, 1.4); amp *= 0.5;
  sum += amp * noise3(p);
  return sum;
}

float sampleCloudDensity(vec3 p, float yMin, float yMax) {
  float h = clamp((p.y - yMin) / max(yMax - yMin, 1.0), 0.0, 1.0);
  float shape = smoothstep(0.0, 0.25, h) * (1.0 - smoothstep(0.65, 1.0, h));
  vec3 wind = vec3(uTime * 1.65, 0.0, uTime * 0.45);
  float n = fbmCloud((p + wind) * 0.022);
  float coverage = mix(0.41, 0.52, uNightFactor);
  return smoothstep(coverage, coverage + 0.30, n * shape * 1.38);
}

vec4 marchSlab(vec3 rd, float yMin, float yMax, vec3 lightDir, float hgPhase) {
  vec4 acc = vec4(0.0);
  if (abs(rd.y) < 0.03) return acc;

  float t0 = yMin / rd.y;
  float t1 = yMax / rd.y;
  float tNear = min(t0, t1);
  float tFar = max(t0, t1);
  if (tFar <= 0.0) return acc;

  tNear = max(tNear, 0.0);
  tFar = min(tFar, 340.0);
  if (tFar <= tNear) return acc;

  int steps = int(uSteps);
  float stepLen = (tFar - tNear) / max(uSteps, 1.0);

  vec3 dayLit = mix(vec3(1.0, 0.98, 0.94), uSunColor * 1.2, 0.3 + uGoldenFactor * 0.45);
  vec3 litColor = mix(dayLit, vec3(0.45, 0.56, 0.78), uNightFactor * 0.85);
  vec3 shadowCol = mix(uMid * 0.65, vec3(0.11, 0.16, 0.28), uNightFactor * 0.85);
  shadowCol = mix(shadowCol, vec3(0.68, 0.42, 0.44), uGoldenFactor * 0.45);

  float jitter = hash31(rd * 193.7) * 0.5;
  for (int i = 0; i < 12; i++) {
    if (i >= steps) break;
    float t = tNear + (float(i) + jitter) * stepLen;
    vec3 p = rd * t;
    float d = sampleCloudDensity(p, yMin, yMax);
    if (d > 0.01) {
      // Single directional shadow sample toward sun/moon for volumetric silver lining
      float dLight = sampleCloudDensity(p + lightDir * 14.0, yMin, yMax);
      float transLight = exp(-dLight * 2.1);
      vec3 c = mix(shadowCol, litColor, clamp(transLight * 0.78 + hgPhase * 0.42, 0.0, 1.35));

      float alpha = 1.0 - exp(-d * stepLen * 0.048);
      alpha = clamp(alpha, 0.0, 0.95);
      acc.rgb += (1.0 - acc.a) * c * alpha;
      acc.a += (1.0 - acc.a) * alpha;
      if (acc.a > 0.96) break;
    }
  }
  return acc;
}

void main() {
  vec3 rd = normalize(vWorldDir);
  float ny = clamp(rd.y, -1.0, 1.0);

  // Atmospheric gradient
  vec3 skyCol;
  if (ny >= 0.0) {
    if (ny < 0.34) {
      skyCol = mix(uHorizon, uMid, ny / 0.34);
    } else {
      skyCol = mix(uMid, uZenith, (ny - 0.34) / 0.66);
    }
  } else {
    skyCol = mix(uHorizon, uFogColor, clamp(-ny * 1.45, 0.0, 0.92));
  }

  vec3 sunDir = normalize(uSunDir);
  vec3 moonDir = normalize(uMoonDir);
  float sunCos = max(dot(rd, sunDir), 0.0);
  float moonCos = max(dot(rd, moonDir), 0.0);

  // Mie scattering solar glow + disc
  float dayVis = smoothstep(-0.18, 0.08, sunDir.y);
  float mie = pow(sunCos, 6.0) * 0.28 + pow(sunCos, 42.0) * 0.55;
  skyCol += uSunColor * mie * dayVis * (0.85 + uGoldenFactor * 0.6);

  float sunDisc = smoothstep(0.9965, 0.9986, sunCos) * dayVis;
  skyCol += mix(uSunColor, vec3(1.0, 0.98, 0.9), 0.55) * sunDisc * 2.2;

  // Moon glow & disc
  float moonVis = smoothstep(-0.12, 0.1, moonDir.y);
  float moonHalo = pow(moonCos, 16.0) * 0.22;
  skyCol += vec3(0.7, 0.82, 1.0) * moonHalo * moonVis * uNightFactor;
  float moonDisc = smoothstep(0.9972, 0.9988, moonCos) * moonVis;
  skyCol += vec3(0.92, 0.95, 1.0) * moonDisc * 1.5;

  // Twinkling procedural stars on upper dome at night
  if (uNightFactor > 0.05 && ny > 0.04) {
    vec3 starGrid = floor(rd * 145.0);
    float s = hash31(starGrid);
    if (s > 0.986) {
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + s * 220.0);
      float intensity = smoothstep(0.986, 0.999, s) * twinkle * uNightFactor * smoothstep(0.04, 0.25, ny);
      skyCol += vec3(0.95, 0.97, 1.0) * intensity * 1.35;
    }
  }

  // Raymarched volumetric clouds (upper sky slab + lower sea of clouds)
  vec3 activeLight = sunDir.y >= 0.02 ? sunDir : moonDir;
  float g = 0.62;
  float cosT = dot(rd, activeLight);
  float hg = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(1.0 + g * g - 2.0 * g * cosT, 0.05), 1.5));
  float hgClamped = clamp(hg * 1.8, 0.0, 1.4);

  vec4 clouds = vec4(0.0);
  if (rd.y > 0.03) {
    clouds = marchSlab(rd, 55.0, 110.0, activeLight, hgClamped);
    // Soft horizon distance fade
    clouds.a *= smoothstep(0.03, 0.18, rd.y);
  } else if (rd.y < -0.04) {
    clouds = marchSlab(rd, -85.0, -36.0, activeLight, hgClamped);
    clouds.a *= smoothstep(-0.04, -0.22, rd.y) * 0.78;
  }

  skyCol = mix(skyCol, clouds.rgb, clamp(clouds.a, 0.0, 0.92));
  gl_FragColor = vec4(skyCol, 1.0);
}
`;

export class RaymarchedSkySystem {
  public readonly mesh: THREE.Mesh;
  private readonly uniforms: {
    uTime: { value: number };
    uNightFactor: { value: number };
    uGoldenFactor: { value: number };
    uSteps: { value: number };
    uZenith: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uMoonDir: { value: THREE.Vector3 };
  };

  constructor(scene: THREE.Scene) {
    this.uniforms = {
      uTime: { value: 0 },
      uNightFactor: { value: 0 },
      uGoldenFactor: { value: 0 },
      uSteps: { value: 12 },
      uZenith: { value: new THREE.Color('#1f78d1') },
      uMid: { value: new THREE.Color('#62bcf2') },
      uHorizon: { value: new THREE.Color('#d2eefc') },
      uFogColor: { value: new THREE.Color('#c7e7f7') },
      uSunColor: { value: new THREE.Color('#fff8e6') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      uMoonDir: { value: new THREE.Vector3(-0.4, -0.8, -0.3).normalize() },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(320, 48, 28), mat);
    this.mesh.renderOrder = -20;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  public setQuality(q: 'high' | 'medium'): void {
    this.uniforms.uSteps.value = q === 'high' ? 12 : 7;
  }

  public update(elapsed: number, state: SkyRenderState): void {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uNightFactor.value = state.nightFactor;
    this.uniforms.uGoldenFactor.value = state.goldenFactor;
    this.uniforms.uZenith.value.copy(state.zenith);
    this.uniforms.uMid.value.copy(state.mid);
    this.uniforms.uHorizon.value.copy(state.horizon);
    this.uniforms.uFogColor.value.copy(state.fog);
    this.uniforms.uSunColor.value.copy(state.sunColor);
    this.uniforms.uSunDir.value.copy(state.sunDir);
    this.uniforms.uMoonDir.value.copy(state.moonDir);
  }
}

const SHAFT_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const SHAFT_FRAG = /* glsl */ `
precision mediump float;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;

void main() {
  vec3 viewDir = normalize(vViewPos);
  float fresnel = pow(abs(dot(normalize(vNormalView), viewDir)), 1.85);
  float vertFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
  float shimmer = 0.72 + 0.28 * sin(vUv.x * 18.84 + uTime * 0.45) * cos(vUv.y * 9.0 - uTime * 0.65);
  float alpha = fresnel * vertFade * shimmer * uIntensity;
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;

export class VolumetricLightSystem {
  public readonly group = new THREE.Group();
  private readonly shafts: THREE.Mesh[] = [];
  private readonly mat: THREE.ShaderMaterial;
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly quatTmp = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#fff2c4') },
        uIntensity: { value: 0.12 },
        uTime: { value: 0 },
      },
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const positions: [number, number, number][] = [
      [0, 16, -5],     // Menara Cahaya
      [0, 32, -46],    // Pulau Puncak Ruin Gate
      [-26, 18, -16],  // Pulau Taman Sakura
      [-24, 15, 22],   // Pulau Danau
      [-44, 24, 3],    // Pulau Senja
    ];

    const geo = new THREE.CylinderGeometry(1.4, 7.5, 58, 16, 1, true);
    for (const [x, y, z] of positions) {
      const shaft = new THREE.Mesh(geo, this.mat);
      shaft.position.set(x, y, z);
      shaft.renderOrder = 4;
      this.group.add(shaft);
      this.shafts.push(shaft);
    }

    scene.add(this.group);
  }

  public update(elapsed: number, activeLightDir: THREE.Vector3, nightFactor: number, goldenFactor: number, sunColor: THREE.Color): void {
    this.mat.uniforms.uTime.value = elapsed;

    // Slight tilt toward active sun/moon direction
    const tiltDir = activeLightDir.clone();
    tiltDir.y = Math.max(0.32, Math.abs(tiltDir.y));
    tiltDir.normalize();
    this.quatTmp.setFromUnitVectors(this.upVec, tiltDir);

    for (const shaft of this.shafts) {
      shaft.quaternion.copy(this.quatTmp);
    }

    if (nightFactor > 0.72) {
      this.mat.uniforms.uColor.value.set('#8db4ff');
      this.mat.uniforms.uIntensity.value = 0.055;
    } else {
      this.mat.uniforms.uColor.value.copy(sunColor).lerp(new THREE.Color('#fff7d6'), 0.45);
      this.mat.uniforms.uIntensity.value = 0.13 + goldenFactor * 0.1;
    }
  }
}
