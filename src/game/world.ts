import * as THREE from 'three';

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
  light?: THREE.PointLight;
  baseIntensity: number;
}

interface CloudHandle {
  group: THREE.Group;
  speed: number;
  bobPhase: number;
  baseY: number;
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
    flatShading: true,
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

export class GameWorld {
  public readonly group = new THREE.Group();
  public readonly walkableMeshes: THREE.Object3D[] = [];
  public readonly buildableSurfaces: THREE.Object3D[] = [];
  public readonly islands: IslandMeta[] = [];
  public readonly updrafts: UpdraftZone[] = [];
  public readonly beacon: BeaconHandle;

  private readonly lanterns: LanternHandle[] = [];
  private readonly clouds: CloudHandle[] = [];
  private readonly orbitingRocks: { mesh: THREE.Mesh; center: THREE.Vector3; radius: number; speed: number; phase: number; baseY: number }[] = [];
  private pondShimmer?: THREE.Mesh;
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    this.buildAllIslands();
    this.beacon = this.buildBeaconTower(new THREE.Vector3(0, 0, -5));
    this.buildUpdrafts();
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
    seed: number;
    topSegments?: number;
  }): THREE.Group {
    const islandGroup = new THREE.Group();
    islandGroup.position.copy(opts.position);
    const rand = seededRandom(opts.seed);
    const segs = opts.topSegments ?? 10;

    // Flat top plateau with subtle bevel & organic outer perimeter
    const topHeight = 1.35;
    const topGeo = new THREE.CylinderGeometry(opts.radius, opts.radius * 0.92, topHeight, segs, 1);
    const topPos = topGeo.getAttribute('position') as THREE.BufferAttribute;
    const angleOffsets = new Map<number, number>();

    for (let i = 0; i < topPos.count; i++) {
      const x = topPos.getX(i);
      const y = topPos.getY(i);
      const z = topPos.getZ(i);
      const radial = Math.hypot(x, z);
      if (radial > 0.1) {
        const angKey = Math.round(Math.atan2(z, x) * 100);
        let factor = angleOffsets.get(angKey);
        if (factor === undefined) {
          factor = 0.9 + rand() * 0.18;
          angleOffsets.set(angKey, factor);
        }
        topPos.setX(i, x * factor);
        topPos.setZ(i, z * factor);
      }
      // Keep top cap strictly flat at y = 0 for reliable walking & building
      if (y > 0) {
        topPos.setY(i, 0);
      } else {
        topPos.setY(i, -topHeight + (radial > 0.1 ? (rand() - 0.5) * 0.25 : 0));
      }
    }
    topGeo.computeVertexNormals();

    const topMat = createFlatMat(opts.grassColor, 0.92);
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    topMesh.userData = { islandId: opts.id, walkable: true, buildable: true };
    islandGroup.add(topMesh);

    this.walkableMeshes.push(topMesh);
    this.buildableSurfaces.push(topMesh);

    // Subtle rim bevel strip
    const rimGeo = new THREE.CylinderGeometry(opts.radius * 0.95, opts.radius * 0.87, 0.45, segs, 1);
    const rimPos = rimGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < rimPos.count; i++) {
      const x = rimPos.getX(i);
      const z = rimPos.getZ(i);
      const radial = Math.hypot(x, z);
      if (radial > 0.1) {
        const angKey = Math.round(Math.atan2(z, x) * 100);
        const factor = angleOffsets.get(angKey) ?? 1;
        rimPos.setX(i, x * factor);
        rimPos.setZ(i, z * factor);
      }
    }
    rimGeo.computeVertexNormals();
    const rimMesh = new THREE.Mesh(rimGeo, createFlatMat(opts.rimColor, 0.94));
    rimMesh.position.y = -topHeight + 0.05;
    rimMesh.receiveShadow = true;
    rimMesh.castShadow = true;
    islandGroup.add(rimMesh);

    // Inverted low-poly rocky cone underside
    const rockGeo = new THREE.ConeGeometry(opts.radius * 0.89, opts.depth, segs, 3);
    rockGeo.rotateX(Math.PI);
    const rockPos = rockGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < rockPos.count; i++) {
      const x = rockPos.getX(i);
      const y = rockPos.getY(i);
      const z = rockPos.getZ(i);
      const depthNorm = THREE.MathUtils.clamp((opts.depth * 0.5 - y) / opts.depth, 0, 1);
      if (depthNorm < 0.05) {
        const angKey = Math.round(Math.atan2(z, x) * 100);
        const factor = angleOffsets.get(angKey) ?? 1;
        rockPos.setX(i, x * factor);
        rockPos.setZ(i, z * factor);
      } else if (depthNorm < 0.96) {
        const jitter = 0.78 + rand() * 0.42;
        rockPos.setX(i, x * jitter);
        rockPos.setZ(i, z * jitter);
        rockPos.setY(i, y + (rand() - 0.5) * opts.depth * 0.11);
      } else {
        rockPos.setX(i, x + (rand() - 0.5) * 0.9);
        rockPos.setZ(i, z + (rand() - 0.5) * 0.9);
      }
    }
    rockGeo.computeVertexNormals();
    const rockMesh = new THREE.Mesh(rockGeo, createFlatMat(opts.rockColor, 0.95));
    rockMesh.position.y = -topHeight - opts.depth * 0.5 + 0.15;
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    islandGroup.add(rockMesh);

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

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 1.35, 6),
      createFlatMat('#7b5539', 0.95)
    );
    trunk.position.y = 0.65;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    const tiers = [
      { r: 1.35, h: 1.85, py: 1.85 },
      { r: 1.02, h: 1.65, py: 2.85 },
      { r: 0.68, h: 1.35, py: 3.72 },
    ];
    for (const tier of tiers) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(tier.r, tier.h, 7),
        createFlatMat(tint, 0.88)
      );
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

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 1.6, 6),
      createFlatMat('#825c42', 0.94)
    );
    trunk.position.y = 0.8;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    const mainCrown = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.15, 0),
      createFlatMat(color, 0.86)
    );
    mainCrown.position.y = 2.25;
    mainCrown.castShadow = true;
    mainCrown.receiveShadow = true;
    g.add(mainCrown);

    const sideA = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.75, 0),
      createFlatMat(color, 0.86)
    );
    sideA.position.set(0.78, 1.95, 0.25);
    sideA.castShadow = true;
    g.add(sideA);

    const sideB = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.68, 0),
      createFlatMat(color, 0.86)
    );
    sideB.position.set(-0.68, 2.02, -0.35);
    sideB.castShadow = true;
    g.add(sideB);

    parent.add(g);
  }

  private addBoulder(parent: THREE.Group, x: number, y: number, z: number, scale = 1, color = '#8d969e'): void {
    const mesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.72 * scale, 0),
      createFlatMat(color, 0.94)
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
      new THREE.IcosahedronGeometry(0.55 * scale, 0),
      createFlatMat(color, 0.9)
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

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.28, 0.22, 6),
      createFlatMat('#6f7782', 0.95)
    );
    base.position.y = 0.11;
    base.castShadow = true;
    g.add(base);

    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.65, 0.16),
      createFlatMat('#6e4b34', 0.92)
    );
    post.position.y = 0.92;
    post.castShadow = true;
    g.add(post);

    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.12, 0.56),
      createFlatMat('#6e4b34', 0.92)
    );
    arm.position.set(0, 1.72, 0.22);
    arm.castShadow = true;
    g.add(arm);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fff1c1',
      emissive: '#ffaa3b',
      emissiveIntensity: 0.9,
      roughness: 0.25,
      flatShading: true,
    });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), bulbMat);
    bulb.position.set(0, 1.5, 0.45);
    g.add(bulb);

    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.18, 4),
      createFlatMat('#4a5568', 0.85)
    );
    cap.rotation.y = Math.PI / 4;
    cap.position.set(0, 1.74, 0.45);
    cap.castShadow = true;
    g.add(cap);

    let light: THREE.PointLight | undefined;
    if (withLight) {
      light = new THREE.PointLight('#ffbe66', 0.8, 12, 1.6);
      light.position.set(0, 1.5, 0.45);
      g.add(light);
    }

    this.lanterns.push({ bulb, light, baseIntensity: 1.0 });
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
      grassColor: '#77c067',
      rimColor: '#9b7b57',
      rockColor: '#7a808a',
      seed: 101,
      topSegments: 12,
    });

    // Spawn stone pad at (0, 0, 6)
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.35, 0.18, 8),
      createFlatMat('#d9d4c7', 0.9)
    );
    pad.position.set(0, 0.08, 6);
    pad.receiveShadow = true;
    utama.add(pad);

    const innerPad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.35, 0.22, 8),
      createFlatMat('#89c2d9', 0.65)
    );
    innerPad.position.set(0, 0.1, 6);
    innerPad.receiveShadow = true;
    utama.add(innerPad);

    // Stepping stone path between spawn and beacon
    for (let i = 0; i < 4; i++) {
      const stone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.72, 0.12, 6),
        createFlatMat('#dfd8ca', 0.92)
      );
      stone.position.set((i % 2 === 0 ? -0.35 : 0.35), 0.05, 3.3 - i * 1.85);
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
      grassColor: '#5fa464',
      rimColor: '#7a5d47',
      rockColor: '#6f7782',
      seed: 202,
      topSegments: 10,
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
      grassColor: '#86c675',
      rimColor: '#a68265',
      rockColor: '#83838d',
      seed: 303,
      topSegments: 11,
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
      grassColor: '#a7b060',
      rimColor: '#9c6848',
      rockColor: '#9e624b',
      seed: 404,
      topSegments: 9,
    });
    // Elevated walkable canyon outcrop at world (25, -2.5, 26) => local (3, 1.5, 2)
    const outcrop = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 4.1, 1.5, 7),
      createFlatMat('#c4845a', 0.94)
    );
    outcrop.position.set(3, 0.75, 2);
    outcrop.castShadow = true;
    outcrop.receiveShadow = true;
    outcrop.userData = { islandId: 'jurang', walkable: true, buildable: true };
    jurang.add(outcrop);
    this.walkableMeshes.push(outcrop);
    this.buildableSurfaces.push(outcrop);

    // Stepping rock slab to outcrop
    const stepSlab = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.78, 2.0),
      createFlatMat('#b0724d', 0.94)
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
      grassColor: '#6fbf70',
      rimColor: '#8d755a',
      rockColor: '#76828f',
      seed: 505,
      topSegments: 12,
    });
    // Turquoise pond
    const pondOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(4.8, 4.6, 0.14, 14),
      createFlatMat('#d2c39d', 0.92)
    );
    pondOuter.position.set(0, 0.04, 0);
    pondOuter.receiveShadow = true;
    danau.add(pondOuter);

    const pondWater = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.2, 0.18, 14),
      new THREE.MeshStandardMaterial({
        color: '#38d9d9',
        emissive: '#17a3a3',
        emissiveIntensity: 0.28,
        roughness: 0.18,
        metalness: 0.12,
        transparent: true,
        opacity: 0.92,
        flatShading: true,
      })
    );
    pondWater.position.set(0, 0.06, 0);
    pondWater.receiveShadow = true;
    danau.add(pondWater);

    const shimmerGeo = new THREE.RingGeometry(1.4, 1.85, 16);
    shimmerGeo.rotateX(-Math.PI / 2);
    this.pondShimmer = new THREE.Mesh(
      shimmerGeo,
      new THREE.MeshBasicMaterial({
        color: '#c9ffff',
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
      })
    );
    this.pondShimmer.position.set(0, 0.18, 0);
    danau.add(this.pondShimmer);

    // Reeds & shore pebbles
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const rx = Math.cos(a) * 4.7;
      const rz = Math.sin(a) * 4.7;
      this.addBoulder(danau, rx, 0, rz, 0.38, '#a0aab2');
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
      grassColor: '#d7a24f',
      rimColor: '#9c6244',
      rockColor: '#7b635e',
      seed: 606,
      topSegments: 10,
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
      grassColor: '#73b37a',
      rimColor: '#7f8996',
      rockColor: '#697280',
      seed: 707,
      topSegments: 11,
    });

    // Gerbang Reruntuhan at local (0, 0, -2) => world (0, 15, -46)
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -2);
    const stoneMat = createFlatMat('#c6cbd1', 0.92);
    const mossStoneMat = createFlatMat('#89a18e', 0.92);

    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.4, 1.8), stoneMat);
    leftPillar.position.set(-2.9, 2.7, 0);
    leftPillar.castShadow = true;
    leftPillar.receiveShadow = true;
    gateGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.4, 1.8), stoneMat);
    rightPillar.position.set(2.9, 2.7, 0);
    rightPillar.castShadow = true;
    rightPillar.receiveShadow = true;
    gateGroup.add(rightPillar);

    // Walkable top lintel: top surface at local y = 6.3 => world y = 21.3
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.95, 2.3), stoneMat);
    lintel.position.set(0, 5.825, 0);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    lintel.userData = { islandId: 'puncak', walkable: true, buildable: true };
    gateGroup.add(lintel);
    this.walkableMeshes.push(lintel);
    this.buildableSurfaces.push(lintel);

    // Mossy cap trim
    const leftCap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.6), mossStoneMat);
    leftCap.position.set(-3.1, 6.45, 0);
    gateGroup.add(leftCap);

    // Broken columns beside gate
    const colA = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.6, 7), stoneMat);
    colA.position.set(-6.4, 1.3, 1.8);
    colA.castShadow = true;
    colA.receiveShadow = true;
    gateGroup.add(colA);

    const colB = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.8, 7), stoneMat);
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
      grassColor: '#81bc8c',
      rimColor: '#6f7c91',
      rockColor: '#5c667a',
      seed: 808,
      topSegments: 8,
    });

    // Rune monolith on Batu Apung
    const runeStone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.95, 3.3, 6),
      createFlatMat('#8e9bb2', 0.85)
    );
    runeStone.position.set(0, 1.65, -1.6);
    runeStone.castShadow = true;
    batu.add(runeStone);

    const runeGlow = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      createFlatMat('#69f0e8', 0.2, 0.2, '#3ad9d9', 1.2)
    );
    runeGlow.position.set(0, 3.7, -1.6);
    batu.add(runeGlow);

    // Walkable satellite stepping stones
    this.createFloatingIsland({
      id: 'batu_apung_step1',
      name: 'Batu Apung',
      position: new THREE.Vector3(37, 6.5, 4),
      radius: 3.4,
      depth: 5.5,
      grassColor: '#8bc494',
      rimColor: '#758296',
      rockColor: '#606b80',
      seed: 809,
      topSegments: 7,
    });

    this.createFloatingIsland({
      id: 'batu_apung_step2',
      name: 'Batu Apung',
      position: new THREE.Vector3(41, 11.5, 17),
      radius: 3.8,
      depth: 6.5,
      grassColor: '#89c79b',
      rimColor: '#707d94',
      rockColor: '#5c667a',
      seed: 810,
      topSegments: 7,
    });

    // Orbiting decorative mini rocklets around Batu Apung
    const rockletMat = createFlatMat('#6d7991', 0.9);
    for (let i = 0; i < 6; i++) {
      const rocklet = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.5 + (i % 2) * 0.28, 0),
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

  private buildBeaconTower(pos: THREE.Vector3): BeaconHandle {
    const group = new THREE.Group();
    group.position.copy(pos);

    const stoneMat = createFlatMat('#dedad0', 0.9);
    const accentMat = createFlatMat('#4e6478', 0.85);
    const goldMat = createFlatMat('#e4b357', 0.45, 0.4);

    // Base plinth
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.2, 0.8, 8), stoneMat);
    base.position.y = 0.4;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    // Tapered tower body
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 2.0, 5.2, 8), stoneMat);
    body.position.y = 3.4;
    body.receiveShadow = true;
    body.castShadow = true;
    group.add(body);

    // Decorative corner fins
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 0.95), accentMat);
      fin.position.set(Math.cos(angle) * 1.5, 2.9, Math.sin(angle) * 1.5);
      fin.rotation.y = -angle + Math.PI / 2;
      fin.castShadow = true;
      group.add(fin);
    }

    // Crown ring
    const crown = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.16, 6, 12), goldMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 6.2;
    group.add(crown);

    // 4 floating pillars around crystal core
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.5, 5), accentMat);
      prong.position.set(Math.cos(a) * 1.15, 7.1, Math.sin(a) * 1.15);
      prong.castShadow = true;
      group.add(prong);
    }

    // Core crystal
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#a8e9f0',
      emissive: '#38d9e8',
      emissiveIntensity: 0.6,
      roughness: 0.15,
      metalness: 0.2,
      flatShading: true,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 0), coreMat);
    core.position.y = 7.6;
    group.add(core);

    const coreLight = new THREE.PointLight('#ffe29c', 0.9, 18, 1.5);
    coreLight.position.y = 7.6;
    group.add(coreLight);

    // Sky light beam (hidden until all 8 crystals collected)
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#fff4c2',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.65, 110, 12, 1, true), beamMat);
    beam.position.y = 62;
    beam.scale.set(0.01, 1, 0.01);
    group.add(beam);

    // Expanding celebratory rings
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.0 + i * 0.9, 0.08, 6, 24),
        new THREE.MeshBasicMaterial({
          color: '#ffdf85',
          transparent: true,
          opacity: 0,
          depthWrite: false,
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
        const ringGeo = new THREE.TorusGeometry(s.r * 0.72, 0.09, 6, 20);
        ringGeo.rotateX(Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#e6fcff',
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = (i / 3) * s.h;
        container.add(ring);
        rings.push(ring);
      }

      // Rising wind streak particles
      const count = 22;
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

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#fffdf8',
      roughness: 0.95,
      metalness: 0.0,
      flatShading: true,
    });
    const rand = seededRandom(999);

    for (let i = 0; i < 28; i++) {
      const high = i >= 18;
      const g = new THREE.Group();
      const puffCount = 3 + Math.floor(rand() * 3);
      const scale = high ? 1.15 + rand() * 0.75 : 1.5 + rand() * 1.4;

      for (let p = 0; p < puffCount; p++) {
        const puff = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.7 + rand() * 1.1, 0),
          cloudMat
        );
        puff.position.set(
          (p - puffCount / 2) * 2.1,
          (rand() - 0.5) * 0.65,
          (rand() - 0.5) * 1.3
        );
        puff.scale.set(1.3, 0.55 + rand() * 0.25, 1.0);
        g.add(puff);
      }

      const x = -135 + rand() * 270;
      const y = high ? 26 + rand() * 13 : -24 + rand() * 10;
      const z = -125 + rand() * 250;
      g.position.set(x, y, z);
      g.scale.setScalar(scale);

      this.group.add(g);
      this.clouds.push({
        group: g,
        speed: high ? 2.4 + rand() * 1.8 : 1.2 + rand() * 1.4,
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

    // Lantern night glow
    for (const l of this.lanterns) {
      const mat = l.bulb.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.65 + nightFactor * 2.1;
      if (l.light) {
        l.light.intensity = l.baseIntensity * (0.45 + nightFactor * 3.1);
      }
    }

    // Pond shimmer pulse
    if (this.pondShimmer) {
      const s = 1 + Math.sin(this.elapsed * 1.6) * 0.22;
      this.pondShimmer.scale.setScalar(s);
      (this.pondShimmer.material as THREE.MeshBasicMaterial).opacity =
        0.28 + (1 - Math.sin(this.elapsed * 1.6) * 0.5) * 0.24;
    }

    // Drifting clouds
    for (const c of this.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 145) {
        c.group.position.x = -145;
      }
      c.group.position.y = c.baseY + Math.sin(this.elapsed * 0.5 + c.bobPhase) * 0.45;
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
        const mat = ring.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(progress * Math.PI) * 0.48;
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
    const coreMat = this.beacon.core.material as THREE.MeshStandardMaterial;

    if (this.beacon.active) {
      this.beacon.activationProgress = Math.min(1, this.beacon.activationProgress + dt * 0.85);
      const p = this.beacon.activationProgress;
      const beamScale = 0.1 + p * 0.95 + Math.sin(this.elapsed * 5) * 0.05;
      this.beacon.beam.scale.set(beamScale, 1, beamScale);
      (this.beacon.beam.material as THREE.MeshBasicMaterial).opacity = 0.34 * p;
      coreMat.emissive.set('#ffcf54');
      coreMat.emissiveIntensity = 1.8 + Math.sin(this.elapsed * 4) * 0.35;
      this.beacon.coreLight.intensity = 3.2 + nightFactor * 2.4;

      this.beacon.rings.forEach((ring, idx) => {
        const rp = ((this.elapsed * 0.5 + idx / 3) % 1 + 1) % 1;
        ring.position.y = 7.6 + rp * 26;
        ring.scale.setScalar(0.6 + rp * 2.4);
        (ring.material as THREE.MeshBasicMaterial).opacity = Math.sin(rp * Math.PI) * 0.65 * p;
      });
    } else {
      coreMat.emissive.set('#38d9e8');
      coreMat.emissiveIntensity = 0.55 + nightFactor * 0.9;
      this.beacon.coreLight.intensity = 0.8 + nightFactor * 1.4;
    }
  }
}
