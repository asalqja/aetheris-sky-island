import * as THREE from 'three';
import {
  createCrystalMaterial,
  createFoliageMaterial,
  createGoldMaterial,
  createIslandTerrainMaterial,
  createStoneMaterial,
  createWaterMaterial,
  createWoodMaterial,
} from './materials';

export interface IslandMeta {
  id: string;
  name: string;
  center: THREE.Vector3;
  radius: number;
}

export interface UpdraftZone {
  id: string;
  position: THREE.Vector3;
  radius: number;
  height: number;
  rings: THREE.Mesh[];
  streaks: THREE.Points;
  phase: number;
}

export interface SpeedRing {
  id: string;
  position: THREE.Vector3;
  direction: THREE.Vector3;
  radius: number;
  cooldown: number;
  group: THREE.Group;
  innerRing: THREE.Mesh;
}

export interface BeaconHandle {
  group: THREE.Group;
  core: THREE.Mesh;
  coreLight: THREE.PointLight;
  beam: THREE.Mesh;
  rings: THREE.Mesh[];
  active: boolean;
  activationProgress: number;
}

interface LanternHandle {
  bulb: THREE.Mesh;
  halo: THREE.Sprite;
  light?: THREE.PointLight;
  baseIntensity: number;
}

interface CloudHandle {
  group: THREE.Group;
  speed: number;
  bobPhase: number;
  baseY: number;
}

interface BirdHandle {
  group: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  center: THREE.Vector3;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  speed: number;
  phase: number;
  figure8: boolean;
}

function createFlatMat(
  color: string | number,
  roughness = 0.88,
  metalness = 0.04,
  emissive: string | number = 0x000000,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fbm2D(x: number, z: number, seed: number): number {
  const s1 = Math.sin(x * 0.24 + seed * 1.3) * Math.cos(z * 0.22 - seed * 0.7);
  const s2 = Math.sin(x * 0.51 - z * 0.37 + seed * 2.1) * 0.5;
  const s3 = Math.cos(x * 0.85 + z * 0.74 - seed * 1.1) * 0.25;
  return (s1 + s2 + s3) / 1.75;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 224, 150, 0.95)');
  grad.addColorStop(0.35, 'rgba(255, 175, 75, 0.45)');
  grad.addColorStop(1, 'rgba(255, 140, 40, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const WATERFALL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WATERFALL_FRAG = /* glsl */ `
precision mediump float;
varying vec2 vUv;
uniform float uTime;

float wfHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float wfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wfHash(i), wfHash(i + vec2(1.0, 0.0)), f.x),
    mix(wfHash(i + vec2(0.0, 1.0)), wfHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec2 scrollUv1 = vec2(vUv.x * 4.5, vUv.y * 3.8 + uTime * 2.1);
  vec2 scrollUv2 = vec2(vUv.x * 7.5 + 1.3, vUv.y * 6.2 + uTime * 3.2);
  float streak = wfNoise(scrollUv1) * 0.6 + wfNoise(scrollUv2) * 0.4;
  float foamTop = smoothstep(0.76, 1.0, vUv.y);
  float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
  float bottomFade = smoothstep(0.0, 0.24, vUv.y);

  vec3 waterCol = mix(vec3(0.14, 0.68, 0.78), vec3(0.55, 0.94, 0.98), streak);
  vec3 foamCol = vec3(0.95, 1.0, 1.0);
  float foamMask = clamp(smoothstep(0.62, 0.84, streak) * 0.75 + foamTop * 0.85, 0.0, 1.0);
  vec3 finalCol = mix(waterCol, foamCol, foamMask);
  float alpha = edgeFade * bottomFade * (0.68 + foamMask * 0.26);
  gl_FragColor = vec4(finalCol, alpha);
}
`;

export class GameWorld {
  public readonly group = new THREE.Group();
  public readonly walkableMeshes: THREE.Object3D[] = [];
  public readonly buildableSurfaces: THREE.Object3D[] = [];
  public readonly climbableMeshes: THREE.Object3D[] = [];
  public readonly islands: IslandMeta[] = [];
  public readonly updrafts: UpdraftZone[] = [];
  public readonly speedRings: SpeedRing[] = [];
  public readonly beacon: BeaconHandle;

  private readonly lanterns: LanternHandle[] = [];
  private readonly clouds: CloudHandle[] = [];
  private readonly birds: BirdHandle[] = [];
  private readonly orbitingRocks: { mesh: THREE.Mesh; center: THREE.Vector3; radius: number; speed: number; phase: number; baseY: number }[] = [];
  private readonly glowSpriteMat: THREE.SpriteMaterial;
  private readonly trunkMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly mossStoneMat: THREE.MeshStandardMaterial;
  private waterMat?: THREE.MeshPhysicalMaterial;
  private waterfallMat?: THREE.ShaderMaterial;
  private pondShimmer?: THREE.Mesh;
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    this.glowSpriteMat = new THREE.SpriteMaterial({
      map: createGlowSpriteTexture(),
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.trunkMat = createWoodMaterial('#7a5639');
    this.stoneMat = createStoneMaterial('#cdd2d9');
    this.mossStoneMat = createStoneMaterial('#8aa390');

    this.buildAllIslands();
    this.beacon = this.buildBeaconTower(new THREE.Vector3(0, 0, -5));
    this.buildSkyWaterfall();
    this.buildUpdrafts();
    this.buildSpeedRings();
    this.buildBirds();
    this.buildClouds();
  }

  private createFloatingIsland(opts: {
    id: string;
    name: string;
    position: THREE.Vector3;
    radius: number;
    depth: number;
    grassColor: string;
    rimColor: string;
    rockColor: string;
    strataColor?: string;
    seed: number;
    topSegments?: number;
  }): THREE.Group {
    const islandGroup = new THREE.Group();
    islandGroup.position.copy(opts.position);
    const rand = seededRandom(opts.seed);
    const segs = Math.max(opts.topSegments ?? 18, 16);

    const terrainMat = createIslandTerrainMaterial({
      grassColor: opts.grassColor,
      rimColor: opts.rimColor,
      rockColor: opts.rockColor,
      strataColor: opts.strataColor ?? '#4f5966',
    });

    // Multi-ring organic sculpted plateau with gentle outer FBM displacement
    const topHeight = 1.65;
    const topGeo = new THREE.CylinderGeometry(opts.radius, opts.radius * 0.9, topHeight, segs, 2);
    const topPos = topGeo.getAttribute('position') as THREE.BufferAttribute;
    const angleOffsets = new Map<number, number>();

    for (let i = 0; i < topPos.count; i++) {
      const x = topPos.getX(i);
      const y = topPos.getY(i);
      const z = topPos.getZ(i);
      const radial = Math.hypot(x, z);
      const rNorm = radial / Math.max(opts.radius, 0.1);

      if (radial > 0.1) {
        const angKey = Math.round(Math.atan2(z, x) * 40);
        let factor = angleOffsets.get(angKey);
        if (factor === undefined) {
          factor = 0.91 + rand() * 0.17;
          angleOffsets.set(angKey, factor);
        }
        topPos.setX(i, x * factor);
        topPos.setZ(i, z * factor);
      }

      if (y > topHeight * 0.35) {
        // Keep central walking/structure zone crisp and flat; subtle FBM undulation on outer rim
        const edgeBlend = THREE.MathUtils.smoothstep(rNorm, 0.62, 1.0);
        const disp = fbm2D(x, z, opts.seed) * 0.24 * edgeBlend;
        topPos.setY(i, disp);
      } else {
        const midDrop = y < -topHeight * 0.35 ? -topHeight : y - topHeight * 0.45;
        topPos.setY(i, midDrop + (radial > 0.1 ? (rand() - 0.5) * 0.28 : 0));
      }
    }
    topGeo.computeVertexNormals();

    const topMesh = new THREE.Mesh(topGeo, terrainMat);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    topMesh.userData = { islandId: opts.id, walkable: true, buildable: true };
    islandGroup.add(topMesh);

    this.walkableMeshes.push(topMesh);
    this.buildableSurfaces.push(topMesh);

    // Craggy FBM-displaced underside rock mass (shares slope-masked PBR terrain material!)
    const rockGeo = new THREE.ConeGeometry(opts.radius * 0.9, opts.depth, segs, 5);
    rockGeo.rotateX(Math.PI);
    const rockPos = rockGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < rockPos.count; i++) {
      const x = rockPos.getX(i);
      const y = rockPos.getY(i);
      const z = rockPos.getZ(i);
      const depthNorm = THREE.MathUtils.clamp((opts.depth * 0.5 - y) / opts.depth, 0, 1);

      if (depthNorm < 0.05) {
        const angKey = Math.round(Math.atan2(z, x) * 40);
        const factor = angleOffsets.get(angKey) ?? 1;
        rockPos.setX(i, x * factor);
        rockPos.setZ(i, z * factor);
      } else if (depthNorm < 0.96) {
        const n = fbm2D(x * 0.45, z * 0.45 + y * 0.2, opts.seed + 17);
        const radialScale = 0.8 + (n * 0.5 + 0.5) * 0.42;
        rockPos.setX(i, x * radialScale);
        rockPos.setZ(i, z * radialScale);
        rockPos.setY(i, y + n * opts.depth * 0.1);
      } else {
        rockPos.setX(i, x + (rand() - 0.5) * 0.8);
        rockPos.setZ(i, z + (rand() - 0.5) * 0.8);
      }
    }
    rockGeo.computeVertexNormals();
    const rockMesh = new THREE.Mesh(rockGeo, terrainMat);
    rockMesh.position.y = -topHeight - opts.depth * 0.5 + 0.22;
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    islandGroup.add(rockMesh);
    this.climbableMeshes.push(rockMesh);
    this.climbableMeshes.push(topMesh);

    // Extra sculpted rock spire clusters under larger islands
    if (opts.radius >= 9) {
      for (let s = 0; s < 3; s++) {
        const ang = (s / 3) * Math.PI * 2 + rand() * 1.1;
        const dist = opts.radius * (0.32 + rand() * 0.25);
        const spireH = opts.depth * (0.35 + rand() * 0.35);
        const spire = new THREE.Mesh(
          new THREE.ConeGeometry(opts.radius * 0.2, spireH, 7, 2),
          terrainMat
        );
        spire.rotation.x = Math.PI;
        spire.position.set(Math.cos(ang) * dist, -topHeight - spireH * 0.45, Math.sin(ang) * dist);
        spire.castShadow = true;
        spire.receiveShadow = true;
        islandGroup.add(spire);
      }
    }

    this.group.add(islandGroup);
    this.islands.push({
      id: opts.id,
      name: opts.name,
      center: opts.position.clone(),
      radius: opts.radius,
    });

    return islandGroup;
  }

  private addPineTree(parent: THREE.Group, x: number, y: number, z: number, scale = 1, tint = '#2e7d57'): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.29, 1.38, 7), this.trunkMat);
    trunk.position.y = 0.66;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    const leafMat = createFoliageMaterial(tint, 0.82);
    const tiers = [
      { r: 1.35, h: 1.85, py: 1.85 },
      { r: 1.02, h: 1.65, py: 2.85 },
      { r: 0.68, h: 1.35, py: 3.72 },
    ];
    for (const tier of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 8), leafMat);
      cone.position.y = tier.py;
      cone.castShadow = true;
      cone.receiveShadow = true;
      g.add(cone);
    }

    parent.add(g);
  }

  private addRoundTree(parent: THREE.Group, x: number, y: number, z: number, scale = 1, color = '#5ea85b'): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.27, 1.62, 7), this.trunkMat);
    trunk.position.y = 0.8;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    const leafMat = createFoliageMaterial(color, 0.8);
    const mainCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), leafMat);
    mainCrown.position.y = 2.25;
    mainCrown.castShadow = true;
    mainCrown.receiveShadow = true;
    g.add(mainCrown);

    const sideA = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 1), leafMat);
    sideA.position.set(0.78, 1.95, 0.25);
    sideA.castShadow = true;
    g.add(sideA);

    const sideB = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 1), leafMat);
    sideB.position.set(-0.68, 2.02, -0.35);
    sideB.castShadow = true;
    g.add(sideB);

    parent.add(g);
  }

  private addBoulder(parent: THREE.Group, x: number, y: number, z: number, scale = 1, color = '#8d969e'): void {
    const mesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.72 * scale, 1),
      createStoneMaterial(color)
    );
    mesh.scale.set(1.2, 0.72, 1.0);
    mesh.position.set(x, y + 0.34 * scale, z);
    mesh.rotation.set(Math.random() * 0.4, Math.random() * Math.PI, Math.random() * 0.3);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  private addBush(parent: THREE.Group, x: number, y: number, z: number, scale = 1, color = '#5ca156'): void {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.55 * scale, 1),
      createFoliageMaterial(color, 0.85)
    );
    mesh.scale.set(1.18, 0.78, 1.05);
    mesh.position.set(x, y + 0.3 * scale, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  private addLantern(parent: THREE.Group, x: number, y: number, z: number, withLight = true): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.22, 6), this.stoneMat);
    base.position.y = 0.11;
    base.castShadow = true;
    g.add(base);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.65, 0.16), this.trunkMat);
    post.position.y = 0.92;
    post.castShadow = true;
    g.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.56), this.trunkMat);
    arm.position.set(0, 1.72, 0.22);
    arm.castShadow = true;
    g.add(arm);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: '#ffaa3b',
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), bulbMat);
    bulb.position.set(0, 1.5, 0.45);
    g.add(bulb);

    const halo = new THREE.Sprite(this.glowSpriteMat.clone());
    halo.position.set(0, 1.5, 0.45);
    halo.scale.setScalar(2.4);
    g.add(halo);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.18, 4), createFlatMat('#4a5568', 0.8));
    cap.rotation.y = Math.PI / 4;
    cap.position.set(0, 1.74, 0.45);
    cap.castShadow = true;
    g.add(cap);

    let light: THREE.PointLight | undefined;
    if (withLight) {
      light = new THREE.PointLight('#ffbe66', 0.8, 13, 1.55);
      light.position.set(0, 1.5, 0.45);
      g.add(light);
    }

    this.lanterns.push({ bulb, halo, light, baseIntensity: 1.0 });
    parent.add(g);
  }

  private buildAllIslands(): void {
    // 1. Pulau Utama (0, 0, 0)
    const utama = this.createFloatingIsland({
      id: 'utama',
      name: 'Pulau Utama',
      position: new THREE.Vector3(0, 0, 0),
      radius: 14,
      depth: 13.5,
      grassColor: '#6cb85c',
      rimColor: '#9c7d57',
      rockColor: '#6c7480',
      strataColor: '#4e5866',
      seed: 101,
      topSegments: 22,
    });

    // Spawn stone pad at (0, 0, 6)
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.35, 0.18, 10), this.stoneMat);
    pad.position.set(0, 0.08, 6);
    pad.receiveShadow = true;
    utama.add(pad);

    const innerPad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.35, 0.22, 10),
      new THREE.MeshStandardMaterial({
        color: '#4eaec4',
        emissive: '#1e6e80',
        emissiveIntensity: 0.22,
        roughness: 0.52,
        metalness: 0.1,
      })
    );
    innerPad.position.set(0, 0.1, 6);
    innerPad.receiveShadow = true;
    utama.add(innerPad);

    for (let i = 0; i < 4; i++) {
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.12, 8), this.stoneMat);
      stone.position.set(i % 2 === 0 ? -0.35 : 0.35, 0.05, 3.3 - i * 1.85);
      stone.receiveShadow = true;
      utama.add(stone);
    }

    this.addPineTree(utama, -8.5, 0, -4.5, 1.05, '#2f825b');
    this.addPineTree(utama, -9.8, 0, -0.5, 0.85, '#3b9167');
    this.addRoundTree(utama, 8.8, 0, -6.2, 1.05, '#64b35d');
    this.addRoundTree(utama, -6.8, 0, 6.2, 0.95, '#6eb863');
    this.addRoundTree(utama, 7.6, 0, 7.4, 0.88, '#5aa555');
    this.addBush(utama, 5.2, 0, -8.2, 1.0);
    this.addBush(utama, -5.0, 0, -8.5, 0.9, '#69b562');
    this.addBoulder(utama, 10.6, 0, -1.5, 0.95);
    this.addBoulder(utama, -10.5, 0, 3.2, 0.82);
    this.addLantern(utama, -3.4, 0, 3.8, true);
    this.addLantern(utama, 3.4, 0, 3.8, true);
    this.addLantern(utama, 4.1, 0, -5.0, true);
    this.addLantern(utama, -4.1, 0, -5.0, false);

    // 2. Pulau Cemara (28, 3, -12)
    const cemara = this.createFloatingIsland({
      id: 'cemara',
      name: 'Pulau Cemara',
      position: new THREE.Vector3(28, 3, -12),
      radius: 10,
      depth: 12,
      grassColor: '#569c5b',
      rimColor: '#7a5d47',
      rockColor: '#66707c',
      strataColor: '#48515e',
      seed: 202,
      topSegments: 18,
    });
    this.addPineTree(cemara, -4.2, 0, -3.5, 1.25, '#256b4d');
    this.addPineTree(cemara, -1.2, 0, -5.8, 1.1, '#2f7c58');
    this.addPineTree(cemara, 3.8, 0, -5.2, 0.95, '#256b4d');
    this.addPineTree(cemara, -5.8, 0, 1.8, 1.0, '#368761');
    this.addPineTree(cemara, -2.6, 0, 5.1, 0.85, '#2f7c58');
    this.addPineTree(cemara, 4.8, 0, 3.6, 1.15, '#286f50');
    this.addBoulder(cemara, 0.6, 0, 2.2, 1.0);
    this.addBoulder(cemara, 5.8, 0, -0.5, 0.72);
    this.addLantern(cemara, 1.5, 0, -2.2, true);

    // 3. Pulau Taman Sakura (-26, 2, -16)
    const sakura = this.createFloatingIsland({
      id: 'sakura',
      name: 'Pulau Taman Sakura',
      position: new THREE.Vector3(-26, 2, -16),
      radius: 10.5,
      depth: 11.5,
      grassColor: '#7fc26f',
      rimColor: '#a68265',
      rockColor: '#7b7c87',
      strataColor: '#5d5f6b',
      seed: 303,
      topSegments: 20,
    });
    this.addRoundTree(sakura, -4.8, 0, -3.8, 1.18, '#ffb7d5');
    this.addRoundTree(sakura, 4.5, 0, -4.2, 1.05, '#ff9ec7');
    this.addRoundTree(sakura, -5.5, 0, 3.6, 0.95, '#ffc4de');
    this.addRoundTree(sakura, 4.2, 0, 4.6, 1.0, '#ff9ec7');
    this.addBush(sakura, -1.6, 0, -6.2, 0.95, '#ffb7d5');
    this.addBush(sakura, 1.8, 0, 6.2, 0.85, '#86cf75');
    this.addBoulder(sakura, -2.8, 0, 0.8, 0.78, '#9ea3ad');
    this.addLantern(sakura, 0.5, 0, 1.6, true);

    // 4. Pulau Jurang (22, -4, 24)
    const jurang = this.createFloatingIsland({
      id: 'jurang',
      name: 'Pulau Jurang',
      position: new THREE.Vector3(22, -4, 24),
      radius: 9.5,
      depth: 14,
      grassColor: '#9ea85a',
      rimColor: '#9c6848',
      rockColor: '#9c6148',
      strataColor: '#734232',
      seed: 404,
      topSegments: 18,
    });
    const outcrop = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 4.1, 1.5, 10),
      createStoneMaterial('#c7875d')
    );
    outcrop.position.set(3, 0.75, 2);
    outcrop.castShadow = true;
    outcrop.receiveShadow = true;
    outcrop.userData = { islandId: 'jurang', walkable: true, buildable: true };
    jurang.add(outcrop);
    this.walkableMeshes.push(outcrop);
    this.buildableSurfaces.push(outcrop);
    this.climbableMeshes.push(outcrop);

    const stepSlab = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.78, 2.0),
      createStoneMaterial('#b0724d')
    );
    stepSlab.position.set(-0.2, 0.39, 1.1);
    stepSlab.castShadow = true;
    stepSlab.receiveShadow = true;
    stepSlab.userData = { islandId: 'jurang', walkable: true, buildable: true };
    jurang.add(stepSlab);
    this.walkableMeshes.push(stepSlab);

    this.addBoulder(jurang, -4.5, 0, -2.6, 1.15, '#9d6850');
    this.addBoulder(jurang, -3.2, 0, 4.6, 0.92, '#ad785e');
    this.addRoundTree(jurang, -5.0, 0, 1.8, 0.85, '#c99346');
    this.addBush(jurang, 2.0, 0, -5.2, 0.9, '#8b9d4c');
    this.addLantern(jurang, -1.6, 0, -3.4, true);

    // 5. Pulau Danau (-24, -1, 22)
    const danau = this.createFloatingIsland({
      id: 'danau',
      name: 'Pulau Danau',
      position: new THREE.Vector3(-24, -1, 22),
      radius: 11,
      depth: 12.5,
      grassColor: '#69ba6a',
      rimColor: '#8d755a',
      rockColor: '#6d7987',
      strataColor: '#505b69',
      seed: 505,
      topSegments: 20,
    });
    const pondOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(4.8, 4.6, 0.14, 18),
      createStoneMaterial('#d6c6a1')
    );
    pondOuter.position.set(0, 0.04, 0);
    pondOuter.receiveShadow = true;
    danau.add(pondOuter);

    this.waterMat = createWaterMaterial();
    const pondWater = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.18, 18), this.waterMat);
    pondWater.position.set(0, 0.06, 0);
    pondWater.receiveShadow = true;
    danau.add(pondWater);

    // Small runoff channel connecting pond to south rim sky waterfall
    const channelWater = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 7.6), this.waterMat);
    channelWater.position.set(0, 0.07, 7.1);
    danau.add(channelWater);

    const shimmerGeo = new THREE.RingGeometry(1.4, 1.85, 18);
    shimmerGeo.rotateX(-Math.PI / 2);
    this.pondShimmer = new THREE.Mesh(
      shimmerGeo,
      new THREE.MeshBasicMaterial({
        color: '#d4ffff',
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
      })
    );
    this.pondShimmer.position.set(0, 0.18, 0);
    danau.add(this.pondShimmer);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      this.addBoulder(danau, Math.cos(a) * 4.7, 0, Math.sin(a) * 4.7, 0.38, '#a0aab2');
    }
    this.addRoundTree(danau, -6.8, 0, -4.4, 1.05, '#54a562');
    this.addRoundTree(danau, 6.8, 0, -3.8, 0.92, '#62b36a');
    this.addPineTree(danau, 5.8, 0, 5.4, 0.92, '#358567');
    this.addBush(danau, -6.2, 0, 4.8, 0.9, '#56a662');
    this.addLantern(danau, 4.5, 0, 2.2, true);

    // 6. Pulau Senja (-44, 7, 3)
    const senja = this.createFloatingIsland({
      id: 'senja',
      name: 'Pulau Senja',
      position: new THREE.Vector3(-44, 7, 3),
      radius: 9.5,
      depth: 13,
      grassColor: '#d49d4a',
      rimColor: '#9c6244',
      rockColor: '#755c57',
      strataColor: '#54403d',
      seed: 606,
      topSegments: 18,
    });
    this.addRoundTree(senja, -2.5, 0, -4.6, 1.15, '#e26d3d');
    this.addRoundTree(senja, 3.8, 0, -4.0, 0.98, '#f0a23b');
    this.addRoundTree(senja, 4.2, 0, 4.2, 1.08, '#d95b43');
    this.addBush(senja, -4.8, 0, 3.5, 0.95, '#e89d43');
    this.addBoulder(senja, -4.2, 0, -0.8, 1.05, '#8c726c');
    this.addLantern(senja, 1.8, 0, 1.5, true);
    this.addLantern(senja, -1.5, 0, 4.2, false);

    // 7. Pulau Puncak (0, 15, -44) with walkable Ruin Gate
    const puncak = this.createFloatingIsland({
      id: 'puncak',
      name: 'Pulau Puncak',
      position: new THREE.Vector3(0, 15, -44),
      radius: 11.5,
      depth: 16.5,
      grassColor: '#6faf76',
      rimColor: '#7f8996',
      rockColor: '#626b78',
      strataColor: '#48505e',
      seed: 707,
      topSegments: 20,
    });

    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -2);

    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.4, 1.8), this.stoneMat);
    leftPillar.position.set(-2.9, 2.7, 0);
    leftPillar.castShadow = true;
    leftPillar.receiveShadow = true;
    gateGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.4, 1.8), this.stoneMat);
    rightPillar.position.set(2.9, 2.7, 0);
    rightPillar.castShadow = true;
    rightPillar.receiveShadow = true;
    gateGroup.add(rightPillar);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.95, 2.3), this.stoneMat);
    lintel.position.set(0, 5.825, 0);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    lintel.userData = { islandId: 'puncak', walkable: true, buildable: true };
    gateGroup.add(lintel);
    this.walkableMeshes.push(lintel);
    this.buildableSurfaces.push(lintel);

    const leftCap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.6), this.mossStoneMat);
    leftCap.position.set(-3.1, 6.45, 0);
    gateGroup.add(leftCap);

    const colA = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.6, 8), this.stoneMat);
    colA.position.set(-6.4, 1.3, 1.8);
    colA.castShadow = true;
    colA.receiveShadow = true;
    gateGroup.add(colA);

    const colB = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.8, 8), this.stoneMat);
    colB.position.set(6.2, 0.9, 2.2);
    colB.castShadow = true;
    colB.receiveShadow = true;
    gateGroup.add(colB);

    puncak.add(gateGroup);
    this.addPineTree(puncak, -7.2, 0, -4.5, 1.1, '#2b7359');
    this.addPineTree(puncak, 7.2, 0, -4.2, 1.0, '#328265');
    this.addBoulder(puncak, 5.8, 0, 5.4, 0.92, '#8b95a1');
    this.addLantern(puncak, -2.2, 0, 4.5, true);
    this.addLantern(puncak, 2.2, 0, 4.5, false);

    // 8. Batu Apung (44, 9, 10) + 2 walkable satellite stepping stones
    const batu = this.createFloatingIsland({
      id: 'batu_apung',
      name: 'Batu Apung',
      position: new THREE.Vector3(44, 9, 10),
      radius: 6.5,
      depth: 10.5,
      grassColor: '#7eb888',
      rimColor: '#6f7c91',
      rockColor: '#566073',
      strataColor: '#3f4759',
      seed: 808,
      topSegments: 16,
    });

    const runeStone = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 3.3, 7), this.stoneMat);
    runeStone.position.set(0, 1.65, -1.6);
    runeStone.castShadow = true;
    batu.add(runeStone);
    this.climbableMeshes.push(runeStone);

    const runeGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), createCrystalMaterial('#5af2ea'));
    runeGlow.position.set(0, 3.7, -1.6);
    batu.add(runeGlow);

    this.createFloatingIsland({
      id: 'batu_apung_step1',
      name: 'Batu Apung',
      position: new THREE.Vector3(37, 6.5, 4),
      radius: 3.4,
      depth: 5.5,
      grassColor: '#88c291',
      rimColor: '#758296',
      rockColor: '#5c677d',
      strataColor: '#454e61',
      seed: 809,
      topSegments: 16,
    });

    this.createFloatingIsland({
      id: 'batu_apung_step2',
      name: 'Batu Apung',
      position: new THREE.Vector3(41, 11.5, 17),
      radius: 3.8,
      depth: 6.5,
      grassColor: '#86c497',
      rimColor: '#707d94',
      rockColor: '#586275',
      strataColor: '#424b5c',
      seed: 810,
      topSegments: 16,
    });

    const rockletMat = createStoneMaterial('#6d7991');
    for (let i = 0; i < 6; i++) {
      const rocklet = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.5 + (i % 2) * 0.28, 1),
        rockletMat
      );
      rocklet.castShadow = true;
      this.group.add(rocklet);
      this.orbitingRocks.push({
        mesh: rocklet,
        center: new THREE.Vector3(44, 9, 10),
        radius: 8.8 + (i % 3) * 1.4,
        speed: 0.22 + i * 0.04,
        phase: (i / 6) * Math.PI * 2,
        baseY: 7.5 + (i % 3) * 2.2,
      });
    }
  }

  private buildSkyWaterfall(): void {
    this.waterfallMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: WATERFALL_VERT,
      fragmentShader: WATERFALL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Curved vertical plunge sheet off south rim of Pulau Danau (-24, -1, 32.5) down to y = -27
    const height = 26.5;
    const wfGeo = new THREE.PlaneGeometry(3.2, height, 6, 12);
    const pos = wfGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const yNorm = 0.5 - pos.getY(i) / height; // 0 top, 1 bottom
      const curveZ = Math.pow(yNorm, 1.55) * 2.1;
      pos.setZ(i, curveZ);
    }
    wfGeo.computeVertexNormals();

    const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
    wfMesh.position.set(-24, -1 - height * 0.5, 32.2);
    this.group.add(wfMesh);

    // Crest foam bar right on edge
    const crest = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 3.2, 8),
      new THREE.MeshBasicMaterial({ color: '#e6ffff', transparent: true, opacity: 0.72 })
    );
    crest.rotation.z = Math.PI / 2;
    crest.position.set(-24, -0.92, 32.2);
    this.group.add(crest);
  }

  private buildBeaconTower(pos: THREE.Vector3): BeaconHandle {
    const group = new THREE.Group();
    group.position.copy(pos);

    const accentMat = createStoneMaterial('#556b80');
    const goldMat = createGoldMaterial();

    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.2, 0.8, 10), this.stoneMat);
    base.position.y = 0.4;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 2.0, 5.2, 10), this.stoneMat);
    body.position.y = 3.4;
    body.receiveShadow = true;
    body.castShadow = true;
    group.add(body);
    this.climbableMeshes.push(body);

    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 0.95), accentMat);
      fin.position.set(Math.cos(angle) * 1.5, 2.9, Math.sin(angle) * 1.5);
      fin.rotation.y = -angle + Math.PI / 2;
      fin.castShadow = true;
      group.add(fin);
    }

    const crown = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.16, 8, 20), goldMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 6.2;
    group.add(crown);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.5, 6), accentMat);
      prong.position.set(Math.cos(a) * 1.15, 7.1, Math.sin(a) * 1.15);
      prong.castShadow = true;
      group.add(prong);
    }

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 0), createCrystalMaterial('#38d9e8'));
    core.position.y = 7.6;
    group.add(core);

    const coreLight = new THREE.PointLight('#ffe29c', 0.9, 18, 1.5);
    coreLight.position.y = 7.6;
    group.add(coreLight);

    const beamMat = new THREE.MeshBasicMaterial({
      color: '#fff4c2',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.65, 115, 16, 1, true), beamMat);
    beam.position.y = 64;
    beam.scale.set(0.01, 1, 0.01);
    group.add(beam);

    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.0 + i * 0.9, 0.08, 6, 28),
        new THREE.MeshBasicMaterial({
          color: '#ffdf85',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 8.0;
      group.add(ring);
      rings.push(ring);
    }

    this.group.add(group);
    return {
      group,
      core,
      coreLight,
      beam,
      rings,
      active: false,
      activationProgress: 0,
    };
  }

  public activateBeacon(): void {
    this.beacon.active = true;
  }

  public deactivateBeacon(): void {
    this.beacon.active = false;
    this.beacon.activationProgress = 0;
    const beamMat = this.beacon.beam.material as THREE.MeshBasicMaterial;
    beamMat.opacity = 0;
    this.beacon.beam.scale.set(0.01, 1, 0.01);
    for (const r of this.beacon.rings) {
      (r.material as THREE.MeshBasicMaterial).opacity = 0;
    }
  }

  private buildUpdrafts(): void {
    const specs = [
      { id: 'u1', x: 15, y: -1, z: -6, r: 4.2, h: 16 },
      { id: 'u2', x: -14, y: -1, z: -9, r: 4.2, h: 15 },
      { id: 'u3', x: -34, y: 0, z: 12, r: 4.5, h: 18 },
      { id: 'u4', x: 33, y: -2, z: 8, r: 4.5, h: 20 },
      { id: 'u5', x: 0, y: 4, z: -27, r: 5.0, h: 24 },
    ];

    specs.forEach((s, idx) => {
      const container = new THREE.Group();
      container.position.set(s.x, s.y, s.z);

      const rings: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const ringGeo = new THREE.TorusGeometry(s.r * 0.72, 0.09, 6, 24);
        ringGeo.rotateX(Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#e6fcff',
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = (i / 3) * s.h;
        container.add(ring);
        rings.push(ring);
      }

      const count = 24;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const rad = Math.random() * s.r * 0.85;
        positions[i * 3] = Math.cos(a) * rad;
        positions[i * 3 + 1] = Math.random() * s.h;
        positions[i * 3 + 2] = Math.sin(a) * rad;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pMat = new THREE.PointsMaterial({
        color: '#f0fdff',
        size: 0.36,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const streaks = new THREE.Points(pGeo, pMat);
      container.add(streaks);

      this.group.add(container);
      this.updrafts.push({
        id: s.id,
        position: new THREE.Vector3(s.x, s.y, s.z),
        radius: s.r,
        height: s.h,
        rings,
        streaks,
        phase: idx * 0.9,
      });
    });
  }

  private buildSpeedRings(): void {
    const specs: { id: string; pos: [number, number, number]; target: [number, number, number] }[] = [
      { id: 'sr1', pos: [15, 7.5, -7], target: [28, 6, -12] },
      { id: 'sr2', pos: [36, 11.5, 0], target: [44, 12, 10] },
      { id: 'sr3', pos: [-15, 6.5, -10], target: [-26, 5, -16] },
      { id: 'sr4', pos: [-12, 16.5, -31], target: [0, 19, -44] },
    ];

    const outerMat = createGoldMaterial();
    const innerMat = new THREE.MeshBasicMaterial({
      color: '#63f5ff',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });

    for (const s of specs) {
      const group = new THREE.Group();
      const pos = new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]);
      const dir = new THREE.Vector3(
        s.target[0] - s.pos[0],
        s.target[1] - s.pos[1],
        s.target[2] - s.pos[2]
      ).normalize();

      group.position.copy(pos);
      group.lookAt(s.target[0], s.target[1], s.target[2]);

      const outer = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.16, 10, 28), outerMat);
      group.add(outer);

      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.08, 8, 24), innerMat);
      group.add(innerRing);

      // 4 golden fins around the hoop
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.7, 5), outerMat);
        fin.position.set(Math.cos(a) * 3.15, Math.sin(a) * 3.15, 0);
        fin.rotation.z = a - Math.PI / 2;
        group.add(fin);
      }

      this.group.add(group);
      this.speedRings.push({
        id: s.id,
        position: pos,
        direction: dir,
        radius: 3.1,
        cooldown: 0,
        group,
        innerRing,
      });
    }
  }

  private buildBirds(): void {
    const bodyMat = createFlatMat('#f8fafc', 0.7);
    const wingMat = createFlatMat('#cbd5e1', 0.7);
    const anchors = [
      { center: new THREE.Vector3(0, 14.5, -5), rx: 14, rz: 12, fig8: false },
      { center: new THREE.Vector3(24, 15.5, -10), rx: 11, rz: 9, fig8: true },
      { center: new THREE.Vector3(-4, 24.5, -42), rx: 13, rz: 11, fig8: false },
    ];

    for (let i = 0; i < 9; i++) {
      const a = anchors[i % anchors.length];
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 5), bodyMat);
      body.rotation.x = Math.PI / 2;
      g.add(body);

      const leftWing = new THREE.Group();
      const lw = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.24), wingMat);
      lw.position.x = -0.36;
      leftWing.add(lw);
      g.add(leftWing);

      const rightWing = new THREE.Group();
      const rw = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.24), wingMat);
      rw.position.x = 0.36;
      rightWing.add(rw);
      g.add(rightWing);

      this.group.add(g);
      this.birds.push({
        group: g,
        leftWing,
        rightWing,
        center: a.center.clone(),
        radiusX: a.rx + (i % 3) * 1.9,
        radiusZ: a.rz + (i % 2) * 1.8,
        baseY: a.center.y + (i % 3) * 1.5,
        speed: 0.36 + (i % 4) * 0.06,
        phase: (i / 9) * Math.PI * 2,
        figure8: a.fig8,
      });
    }
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#fffdf8',
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.55,
    });
    const rand = seededRandom(999);

    // Subtle mid-altitude foreground drifting cloud wisps complementing the raymarched sky clouds
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const puffCount = 3 + Math.floor(rand() * 2);
      const scale = 1.4 + rand() * 1.1;

      for (let p = 0; p < puffCount; p++) {
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 + rand() * 0.9, 1), cloudMat);
        puff.position.set(
          (p - puffCount / 2) * 2.0,
          (rand() - 0.5) * 0.55,
          (rand() - 0.5) * 1.1
        );
        puff.scale.set(1.3, 0.5 + rand() * 0.22, 1.0);
        g.add(puff);
      }

      const x = -125 + rand() * 250;
      const y = -24 + rand() * 11;
      const z = -115 + rand() * 230;
      g.position.set(x, y, z);
      g.scale.setScalar(scale);

      this.group.add(g);
      this.clouds.push({
        group: g,
        speed: 1.2 + rand() * 1.3,
        bobPhase: rand() * Math.PI * 2,
        baseY: y,
      });
    }
  }

  public getNearestIslandName(pos: THREE.Vector3): string {
    let best = this.islands[0];
    let bestDist = Infinity;
    for (const isl of this.islands) {
      const d = Math.hypot(pos.x - isl.center.x, pos.z - isl.center.z) - isl.radius;
      if (d < bestDist) {
        bestDist = d;
        best = isl;
      }
    }
    return best ? best.name : 'Pulau Utama';
  }

  public update(dt: number, nightFactor: number): void {
    this.elapsed += dt;

    // Scrolling water normal map & waterfall shader
    if (this.waterMat?.normalMap) {
      this.waterMat.normalMap.offset.x = (this.elapsed * 0.03) % 1;
      this.waterMat.normalMap.offset.y = (this.elapsed * 0.045) % 1;
    }
    if (this.waterfallMat) {
      this.waterfallMat.uniforms.uTime.value = this.elapsed;
    }

    // Lantern night glow + soft additive halo
    for (const l of this.lanterns) {
      const mat = l.bulb.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.8 + nightFactor * 2.4;
      l.halo.material.opacity = 0.14 + nightFactor * 0.62;
      const haloScale = 2.0 + nightFactor * 1.8 + Math.sin(this.elapsed * 3.1) * 0.12;
      l.halo.scale.setScalar(haloScale);
      if (l.light) {
        l.light.intensity = l.baseIntensity * (0.45 + nightFactor * 3.2);
      }
    }

    // Pond shimmer pulse
    if (this.pondShimmer) {
      const s = 1 + Math.sin(this.elapsed * 1.6) * 0.22;
      this.pondShimmer.scale.setScalar(s);
      (this.pondShimmer.material as THREE.MeshBasicMaterial).opacity =
        0.26 + (1 - Math.sin(this.elapsed * 1.6) * 0.5) * 0.22;
    }

    // Drifting clouds
    for (const c of this.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 135) {
        c.group.position.x = -135;
      }
      c.group.position.y = c.baseY + Math.sin(this.elapsed * 0.5 + c.bobPhase) * 0.45;
    }

    // Sky birds soaring & flapping
    for (const b of this.birds) {
      const t = this.elapsed * b.speed + b.phase;
      const x = b.center.x + Math.cos(t) * b.radiusX;
      const z = b.center.z + (b.figure8 ? Math.sin(t * 2) * b.radiusZ * 0.65 : Math.sin(t) * b.radiusZ);
      const y = b.baseY + Math.sin(t * 1.7) * 1.2;

      const nx = b.center.x + Math.cos(t + 0.05) * b.radiusX;
      const nz = b.center.z + (b.figure8 ? Math.sin((t + 0.05) * 2) * b.radiusZ * 0.65 : Math.sin(t + 0.05) * b.radiusZ);
      b.group.position.set(x, y, z);
      b.group.lookAt(nx, y, nz);

      const flap = Math.sin(this.elapsed * 7.8 + b.phase * 3) * 0.62;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }

    // Speed rings pulse & cooldown
    for (const sr of this.speedRings) {
      if (sr.cooldown > 0) sr.cooldown = Math.max(0, sr.cooldown - dt);
      sr.innerRing.rotation.z += dt * 1.8;
      const pulse = sr.cooldown > 0 ? 0.9 : 1.0 + Math.sin(this.elapsed * 3.5) * 0.05;
      sr.innerRing.scale.setScalar(pulse);
    }

    // Orbiting mini rocklets
    for (const r of this.orbitingRocks) {
      const angle = this.elapsed * r.speed + r.phase;
      r.mesh.position.set(
        r.center.x + Math.cos(angle) * r.radius,
        r.baseY + Math.sin(this.elapsed * 1.1 + r.phase) * 0.65,
        r.center.z + Math.sin(angle) * r.radius
      );
      r.mesh.rotation.y += dt * 0.45;
      r.mesh.rotation.x += dt * 0.2;
    }

    // Updraft animation
    for (const u of this.updrafts) {
      u.rings.forEach((ring, i) => {
        const progress = ((this.elapsed * 0.48 + i / 3 + u.phase) % 1 + 1) % 1;
        ring.position.y = progress * u.height;
        const scale = 0.72 + Math.sin(progress * Math.PI) * 0.4;
        ring.scale.setScalar(scale);
        (ring.material as THREE.MeshBasicMaterial).opacity = Math.sin(progress * Math.PI) * 0.46;
      });

      const posAttr = u.streaks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let py = posAttr.getY(i) + dt * (5.8 + (i % 4) * 1.1);
        if (py > u.height) py -= u.height;
        posAttr.setY(i, py);
      }
      posAttr.needsUpdate = true;
    }

    // Beacon core animation & victory beam
    this.beacon.core.rotation.y += dt * (this.beacon.active ? 2.4 : 0.7);
    this.beacon.core.position.y = 7.6 + Math.sin(this.elapsed * 2.1) * 0.25;
    const coreMat = this.beacon.core.material as THREE.MeshPhysicalMaterial;

    if (this.beacon.active) {
      this.beacon.activationProgress = Math.min(1, this.beacon.activationProgress + dt * 0.85);
      const p = this.beacon.activationProgress;
      const beamScale = 0.1 + p * 0.95 + Math.sin(this.elapsed * 5) * 0.05;
      this.beacon.beam.scale.set(beamScale, 1, beamScale);
      (this.beacon.beam.material as THREE.MeshBasicMaterial).opacity = 0.36 * p;
      coreMat.emissive.set('#ffcf54');
      coreMat.emissiveIntensity = 2.0 + Math.sin(this.elapsed * 4) * 0.4;
      this.beacon.coreLight.intensity = 3.4 + nightFactor * 2.4;

      this.beacon.rings.forEach((ring, idx) => {
        const rp = ((this.elapsed * 0.5 + idx / 3) % 1 + 1) % 1;
        ring.position.y = 7.6 + rp * 26;
        ring.scale.setScalar(0.6 + rp * 2.4);
        (ring.material as THREE.MeshBasicMaterial).opacity = Math.sin(rp * Math.PI) * 0.65 * p;
      });
    } else {
      coreMat.emissive.set('#38d9e8');
      coreMat.emissiveIntensity = 0.85 + nightFactor * 0.9;
      this.beacon.coreLight.intensity = 0.9 + nightFactor * 1.4;
    }
  }
}
