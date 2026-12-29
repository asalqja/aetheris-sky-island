import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export const windUniform = { value: 0 };

export function updateMaterialUniforms(dt: number): void {
  windUniform.value += dt;
}

// Lightweight deterministic 2D value noise for seamless-ish canvas PBR generation
function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % freq) + freq) % freq;
  const y0 = ((iy % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function fbmTile(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, freq, seed + i * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / Math.max(norm, 0.0001);
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel derivative
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

let cachedRock: PBRTextureSet | null = null;
let cachedWood: PBRTextureSet | null = null;
let cachedStone: PBRTextureSet | null = null;
let cachedFabric: PBRTextureSet | null = null;
let cachedWaterNormal: THREE.CanvasTexture | null = null;

export function getRockPBRTextures(): PBRTextureSet {
  if (cachedRock) return cachedRock;
  const size = 256;
  const height = new Float32Array(size * size);
  const [albedoC, aCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = fbmTile(u, v, 6, 4, 11.2);
      const strata = Math.sin((v * 8.0 + n * 1.8) * Math.PI * 2) * 0.5 + 0.5;
      const crack = Math.pow(Math.abs(fbmTile(u, v, 10, 3, 41.7) * 2 - 1), 0.65);
      const h = n * 0.52 + strata * 0.28 + crack * 0.2;
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = 0.72 + h * 0.34;
      aImg.data[idx] = Math.min(255, Math.round(shade * 228));
      aImg.data[idx + 1] = Math.min(255, Math.round(shade * 224));
      aImg.data[idx + 2] = Math.min(255, Math.round(shade * 218));
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.78 + (1 - h) * 0.18) * 255);
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = buildNormalFromHeight(height, size, 2.2);

  cachedRock = {
    map: configureTexture(albedoC, 3, 3, true),
    normalMap: configureTexture(normalC, 3, 3, false),
    roughnessMap: configureTexture(roughC, 3, 3, false),
  };
  return cachedRock;
}

export function getWoodPBRTextures(): PBRTextureSet {
  if (cachedWood) return cachedWood;
  const size = 256;
  const height = new Float32Array(size * size);
  const [albedoC, aCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbmTile(u, v, 4, 3, 7.1) * 0.25;
      const grain = Math.sin((u * 14.0 + warp * 5.0) * Math.PI * 2) * 0.5 + 0.5;
      const plankEdge = Math.abs(((u * 4.0) % 1) - 0.5) > 0.47 ? 0.12 : 1.0;
      const micro = fbmTile(u, v, 16, 2, 23.4) * 0.22;
      const h = (grain * 0.55 + micro + 0.15) * plankEdge;
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = 0.68 + h * 0.36;
      aImg.data[idx] = Math.min(255, Math.round(shade * 224));
      aImg.data[idx + 1] = Math.min(255, Math.round(shade * 188));
      aImg.data[idx + 2] = Math.min(255, Math.round(shade * 148));
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.72 + (1 - h) * 0.16) * 255);
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = buildNormalFromHeight(height, size, 1.8);

  cachedWood = {
    map: configureTexture(albedoC, 1, 1, true),
    normalMap: configureTexture(normalC, 1, 1, false),
    roughnessMap: configureTexture(roughC, 1, 1, false),
  };
  return cachedWood;
}

export function getStonePBRTextures(): PBRTextureSet {
  if (cachedStone) return cachedStone;
  const size = 256;
  const height = new Float32Array(size * size);
  const [albedoC, aCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const row = Math.floor(v * 4.0);
      const offsetU = u + (row % 2 === 0 ? 0.0 : 0.25);
      const mortarH = Math.abs(((v * 4.0) % 1) - 0.5) > 0.45;
      const mortarV = Math.abs(((offsetU * 4.0) % 1) - 0.5) > 0.46;
      const block = mortarH || mortarV ? 0.25 : 1.0;
      const grit = fbmTile(u, v, 8, 4, 59.3);
      const h = (0.35 + grit * 0.65) * block;
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = 0.65 + h * 0.35;
      aImg.data[idx] = Math.min(255, Math.round(shade * 224));
      aImg.data[idx + 1] = Math.min(255, Math.round(shade * 226));
      aImg.data[idx + 2] = Math.min(255, Math.round(shade * 230));
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.76 + (1 - grit) * 0.18) * 255);
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = buildNormalFromHeight(height, size, 2.4);

  cachedStone = {
    map: configureTexture(albedoC, 2, 2, true),
    normalMap: configureTexture(normalC, 2, 2, false),
    roughnessMap: configureTexture(roughC, 2, 2, false),
  };
  return cachedStone;
}

export function getFabricPBRTextures(): PBRTextureSet {
  if (cachedFabric) return cachedFabric;
  const size = 128;
  const height = new Float32Array(size * size);
  const [albedoC, aCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weaveX = Math.sin(x * 0.9) * 0.5 + 0.5;
      const weaveY = Math.sin(y * 0.9) * 0.5 + 0.5;
      const weave = (x % 4 < 2 ? weaveX : weaveY) * 0.6 + 0.2;
      const fold = fbmTile(x / size, y / size, 4, 2, 91.5) * 0.2;
      const h = weave * 0.75 + fold;
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = 0.88 + h * 0.14;
      aImg.data[idx] = Math.min(255, Math.round(shade * 255));
      aImg.data[idx + 1] = Math.min(255, Math.round(shade * 255));
      aImg.data[idx + 2] = Math.min(255, Math.round(shade * 255));
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.68 + (1 - weave) * 0.2) * 255);
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = buildNormalFromHeight(height, size, 1.35);

  cachedFabric = {
    map: configureTexture(albedoC, 3, 3, true),
    normalMap: configureTexture(normalC, 3, 3, false),
    roughnessMap: configureTexture(roughC, 3, 3, false),
  };
  return cachedFabric;
}

export function getWaterNormalTexture(): THREE.CanvasTexture {
  if (cachedWaterNormal) return cachedWaterNormal;
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const w1 = fbmTile(u, v, 6, 3, 13.7);
      const w2 = Math.sin((u * 5 + v * 3 + w1 * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      height[y * size + x] = w1 * 0.65 + w2 * 0.35;
    }
  }
  const normalC = buildNormalFromHeight(height, size, 1.7);
  cachedWaterNormal = configureTexture(normalC, 2, 2, false);
  return cachedWaterNormal;
}

export interface TerrainMaterialOptions {
  grassColor: string;
  rimColor: string;
  rockColor: string;
  strataColor: string;
}

export function createIslandTerrainMaterial(opts: TerrainMaterialOptions): THREE.MeshStandardMaterial {
  const rock = getRockPBRTextures();
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    normalMap: rock.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: rock.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.92,
  });

  const grassCol = new THREE.Color(opts.grassColor);
  const rimCol = new THREE.Color(opts.rimColor);
  const rockCol = new THREE.Color(opts.rockColor);
  const strataCol = new THREE.Color(opts.strataColor);

  mat.customProgramCacheKey = () => 'aetheris-terrain-slope-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassColor = { value: grassCol };
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRockColor = { value: rockCol };
    shader.uniforms.uStrataColor = { value: strataCol };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
uniform vec3 uGrassColor;
uniform vec3 uRimColor;
uniform vec3 uRockColor;
uniform vec3 uStrataColor;

float terHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float terNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(terHash(i + vec3(0.0,0.0,0.0)), terHash(i + vec3(1.0,0.0,0.0)), f.x),
        mix(terHash(i + vec3(0.0,1.0,0.0)), terHash(i + vec3(1.0,1.0,0.0)), f.x), f.y),
    mix(mix(terHash(i + vec3(0.0,0.0,1.0)), terHash(i + vec3(1.0,0.0,1.0)), f.x),
        mix(terHash(i + vec3(0.0,1.0,1.0)), terHash(i + vec3(1.0,1.0,1.0)), f.x), f.y),
    f.z
  );
}

float terFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * terNoise(p);
    p = p * 2.05 + vec3(3.1, 1.7, 2.3);
    a *= 0.5;
  }
  return v;
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float terSlope = clamp(dot(normalize(vTerrainWorldNormal), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
float terN = terFbm(vTerrainWorldPos * 0.16);
float terDetail = terNoise(vTerrainWorldPos * 0.72);
float terStrata = sin(vTerrainWorldPos.y * 1.45 + terN * 3.0) * 0.5 + 0.5;
float terGrassMask = smoothstep(0.64, 0.85, terSlope + (terN - 0.5) * 0.16);
float terRimMask = smoothstep(0.36, 0.68, terSlope) * (1.0 - terGrassMask);
vec3 terRock = mix(uRockColor, uStrataColor, terStrata * 0.48) * (0.86 + terDetail * 0.24);
vec3 terRim = uRimColor * (0.88 + terN * 0.22);
vec3 terGrass = uGrassColor * (0.92 + terN * 0.24 + (terDetail - 0.5) * 0.1);
vec3 terCol = mix(terRock, terRim, terRimMask);
terCol = mix(terCol, terGrass, terGrassMask);
diffuseColor.rgb *= terCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float terRoughSlope = clamp(dot(normalize(vTerrainWorldNormal), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
roughnessFactor = mix(0.84, 0.94, smoothstep(0.62, 0.86, terRoughSlope));`
      );
  };

  return mat;
}

export function createFoliageMaterial(
  color: string | number,
  roughness = 0.82
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.02,
    envMapIntensity: 0.85,
  });

  mat.customProgramCacheKey = () => 'aetheris-foliage-sway-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float foliageH = max(0.0, position.y);
float swayPhase = uWindTime * 1.45 + position.x * 0.85 + position.z * 0.65;
transformed.x += sin(swayPhase) * 0.055 * foliageH;
transformed.z += cos(swayPhase * 0.82) * 0.04 * foliageH;`
      );
  };

  return mat;
}

export function createWaterMaterial(): THREE.MeshPhysicalMaterial {
  const normalMap = getWaterNormalTexture();
  return new THREE.MeshPhysicalMaterial({
    color: '#2ad4d8',
    emissive: '#0e6d74',
    emissiveIntensity: 0.22,
    roughness: 0.12,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.5,
    normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    transparent: true,
    opacity: 0.9,
  });
}

export function createCrystalMaterial(color: string | number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#f8ffff',
    emissive: color,
    emissiveIntensity: 1.25,
    roughness: 0.08,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ior: 1.52,
    envMapIntensity: 1.8,
  });
}

export function createGoldMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#f2c15a',
    emissive: '#8f5900',
    emissiveIntensity: 0.12,
    roughness: 0.24,
    metalness: 0.88,
    clearcoat: 0.6,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.75,
  });
}

export function createWoodMaterial(tint: string | number = '#c89b6e'): THREE.MeshStandardMaterial {
  const wood = getWoodPBRTextures();
  return new THREE.MeshStandardMaterial({
    color: tint,
    map: wood.map,
    normalMap: wood.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: wood.roughnessMap,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });
}

export function createStoneMaterial(tint: string | number = '#d3d7dc'): THREE.MeshStandardMaterial {
  const stone = getStonePBRTextures();
  return new THREE.MeshStandardMaterial({
    color: tint,
    map: stone.map,
    normalMap: stone.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: stone.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.8,
  });
}

export function createFabricMaterial(
  color: string | number,
  side: THREE.Side = THREE.DoubleSide
): THREE.MeshStandardMaterial {
  const fabric = getFabricPBRTextures();
  return new THREE.MeshStandardMaterial({
    color,
    normalMap: fabric.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: fabric.roughnessMap,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.65,
    side,
  });
}

export function createAnimeCharacterMaterial(
  color: string | number,
  rimColor: string | number = '#fff6df',
  side: THREE.Side = THREE.FrontSide
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.04,
    envMapIntensity: 0.72,
    side,
  });

  const rim = new THREE.Color(rimColor);
  mat.customProgramCacheKey = () => `aetheris-anime-cel-v1-${side}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rim };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;`
      )
      .replace(
        '#include <transmission_fragment>',
        `#include <transmission_fragment>
float celLum = dot(totalDiffuse, vec3(0.299, 0.587, 0.114));
float celBand = 1.0;
if (celLum > 0.002) {
  float stepped = mix(0.42, 0.72, smoothstep(0.08, 0.24, celLum));
  stepped = mix(stepped, 1.08, smoothstep(0.48, 0.68, celLum));
  celBand = clamp(stepped / max(celLum, 0.05), 0.72, 1.38);
}
totalDiffuse = mix(totalDiffuse, totalDiffuse * celBand, 0.62);
float rimDot = 1.0 - max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0);
float rimLight = pow(clamp(rimDot, 0.0, 1.0), 3.0) * 0.44;
totalSpecular += uRimColor * rimLight;`
      );
  };

  return mat;
}

export function addAnimeOutline(
  mesh: THREE.Mesh,
  scale = 1.055,
  color: string | number = '#241e30'
): THREE.Mesh {
  const outlineMat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(scale);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}

