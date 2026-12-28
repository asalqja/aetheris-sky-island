import * as THREE from 'three';
import { GameWorld } from './world';
import {
  createFabricMaterial,
  createFoliageMaterial,
  createStoneMaterial,
  createWoodMaterial,
} from './materials';

export type BuildTool =
  | 'explore'
  | 'tree'
  | 'lantern'
  | 'bridge'
  | 'ramp'
  | 'tent'
  | 'windmill'
  | 'fence'
  | 'garden_rock'
  | 'erase';

export type BuildableType = Exclude<BuildTool, 'explore' | 'erase'>;

export interface PlacedObject {
  id: string;
  type: BuildableType;
  position: [number, number, number];
  rotationY: number;
  variant: number;
}

interface PlacedEntry {
  data: PlacedObject;
  group: THREE.Group;
  collisionMesh?: THREE.Mesh;
  lanternBulb?: THREE.Mesh;
  lanternLight?: THREE.PointLight;
  emberMesh?: THREE.Mesh;
  windmillBlades?: THREE.Group;
  popProgress: number;
}

export interface BuilderCallbacks {
  onObjectsChanged?: (objects: PlacedObject[]) => void;
  onPlace?: (type: BuildableType, pos: THREE.Vector3) => void;
  onErase?: (pos: THREE.Vector3) => void;
}

const MAX_LANTERN_LIGHTS = 16;
const MAX_BUILD_DISTANCE = 28;
const MAX_OBJECTS = 300;
const BUILDABLE_TYPES = new Set<string>([
  'tree',
  'lantern',
  'bridge',
  'ramp',
  'tent',
  'windmill',
  'fence',
  'garden_rock',
]);

function makeObjectId(): string {
  return `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export class SandboxBuilder {
  public readonly group = new THREE.Group();
  public activeTool: BuildTool = 'explore';
  public rotationY = 0;

  private readonly world: GameWorld;
  private readonly raycaster = new THREE.Raycaster();
  private readonly entries: PlacedEntry[] = [];
  private readonly ghostGroup = new THREE.Group();
  private ghostType: BuildableType | null = null;
  private ghostVariant = 0;
  private readonly ghostPos = new THREE.Vector3();
  private ghostValid = false;
  private hoveredEntry: PlacedEntry | null = null;
  private readonly savedEmissives = new Map<THREE.MeshStandardMaterial, { color: number; intensity: number }>();

  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly tentFabricMat: THREE.MeshStandardMaterial;
  private readonly sailFabricMat: THREE.MeshStandardMaterial;

  private readonly virtualPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly planeHit = new THREE.Vector3();
  private readonly forwardTmp = new THREE.Vector3();
  private callbacks: BuilderCallbacks;
  private nextTreeVariant = 0;
  private elapsed = 0;

  constructor(scene: THREE.Scene, world: GameWorld, callbacks: BuilderCallbacks = {}) {
    this.world = world;
    this.callbacks = callbacks;

    this.woodMat = createWoodMaterial('#b58250');
    this.darkWoodMat = createWoodMaterial('#744d30');
    this.stoneMat = createStoneMaterial('#a8b0ba');
    this.tentFabricMat = createFabricMaterial('#e7c79a', THREE.DoubleSide);
    this.sailFabricMat = createFabricMaterial('#fff7e8', THREE.DoubleSide);

    scene.add(this.group);
    scene.add(this.ghostGroup);
    this.ghostGroup.visible = false;
  }

  public setCallbacks(callbacks: BuilderCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public getActiveTool(): BuildTool {
    return this.activeTool;
  }

  public setTool(tool: BuildTool): void {
    this.clearHoverHighlight();
    this.activeTool = tool;

    if (tool === 'explore' || tool === 'erase') {
      this.ghostGroup.visible = false;
      this.ghostValid = false;
      return;
    }

    const variant = tool === 'tree' ? this.nextTreeVariant : 0;
    this.rebuildGhost(tool, variant);
  }

  public rotateStep(): void {
    this.rotationY = (this.rotationY + Math.PI / 4) % (Math.PI * 2);
    this.ghostGroup.rotation.y = this.rotationY;
  }

  public getCount(): number {
    return this.entries.length;
  }

  private getActiveLanternLightCount(): number {
    let count = 0;
    for (const e of this.entries) {
      if (e.lanternLight) count++;
    }
    return count;
  }

  private createObjectMesh(
    type: BuildableType,
    variant: number,
    isGhost: boolean,
    allowPointLight: boolean
  ): {
    root: THREE.Group;
    collisionMesh?: THREE.Mesh;
    lanternBulb?: THREE.Mesh;
    lanternLight?: THREE.PointLight;
    emberMesh?: THREE.Mesh;
    windmillBlades?: THREE.Group;
  } {
    const root = new THREE.Group();
    let collisionMesh: THREE.Mesh | undefined;
    let lanternBulb: THREE.Mesh | undefined;
    let lanternLight: THREE.PointLight | undefined;
    let emberMesh: THREE.Mesh | undefined;
    let windmillBlades: THREE.Group | undefined;

    if (type === 'tree') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.27, 1.5, 7),
        this.darkWoodMat
      );
      trunk.position.y = 0.75;
      trunk.castShadow = !isGhost;
      trunk.receiveShadow = !isGhost;
      root.add(trunk);

      if (variant % 3 === 0) {
        const leafMat = createFoliageMaterial('#2f825b', 0.82);
        const tiers = [
          { r: 1.32, h: 1.8, py: 1.85 },
          { r: 1.0, h: 1.6, py: 2.8 },
          { r: 0.65, h: 1.3, py: 3.65 },
        ];
        for (const t of tiers) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 8), leafMat);
          cone.position.y = t.py;
          cone.castShadow = !isGhost;
          cone.receiveShadow = !isGhost;
          root.add(cone);
        }
      } else {
        const foliageColor = variant % 3 === 2 ? '#ffb0d2' : '#5db05d';
        const leafMat = createFoliageMaterial(foliageColor, 0.8);
        const mainCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.12, 1), leafMat);
        mainCrown.position.y = 2.25;
        mainCrown.castShadow = !isGhost;
        mainCrown.receiveShadow = !isGhost;
        root.add(mainCrown);

        const sA = new THREE.Mesh(new THREE.DodecahedronGeometry(0.72, 1), leafMat);
        sA.position.set(0.76, 1.95, 0.22);
        sA.castShadow = !isGhost;
        root.add(sA);

        const sB = new THREE.Mesh(new THREE.DodecahedronGeometry(0.66, 1), leafMat);
        sB.position.set(-0.65, 2.02, -0.32);
        sB.castShadow = !isGhost;
        root.add(sB);
      }
    } else if (type === 'lantern') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.24, 6), this.stoneMat);
      base.position.y = 0.12;
      base.castShadow = !isGhost;
      root.add(base);

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.7, 0.16), this.darkWoodMat);
      post.position.y = 0.95;
      post.castShadow = !isGhost;
      root.add(post);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.56), this.darkWoodMat);
      arm.position.set(0, 1.76, 0.22);
      arm.castShadow = !isGhost;
      root.add(arm);

      lanternBulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.34, 0.28),
        new THREE.MeshStandardMaterial({
          color: '#fff4d0',
          emissive: '#ffaa3b',
          emissiveIntensity: 1.45,
          roughness: 0.2,
        })
      );
      lanternBulb.position.set(0, 1.52, 0.45);
      root.add(lanternBulb);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.3, 0.2, 4),
        new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.8 })
      );
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 1.78, 0.45);
      cap.castShadow = !isGhost;
      root.add(cap);

      if (!isGhost && allowPointLight) {
        lanternLight = new THREE.PointLight('#ffbf69', 1.0, 13, 1.55);
        lanternLight.position.set(0, 1.52, 0.45);
        root.add(lanternLight);
      }
    } else if (type === 'bridge') {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.35, 5.5), this.woodMat);
      deck.position.y = -0.175;
      deck.castShadow = !isGhost;
      deck.receiveShadow = !isGhost;
      deck.userData = { walkable: true, buildable: true };
      root.add(deck);
      collisionMesh = deck;

      for (let i = -2; i <= 2; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.04, 0.14), this.darkWoodMat);
        plank.position.set(0, 0.01, i * 1.05);
        root.add(plank);
      }

      const postGeo = new THREE.BoxGeometry(0.14, 0.85, 0.14);
      for (const sx of [-1.32, 1.32]) {
        for (const sz of [-2.4, 0, 2.4]) {
          const post = new THREE.Mesh(postGeo, this.darkWoodMat);
          post.position.set(sx, 0.35, sz);
          post.castShadow = !isGhost;
          root.add(post);
        }
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 5.1), this.darkWoodMat);
        rail.position.set(sx, 0.68, 0);
        rail.castShadow = !isGhost;
        root.add(rail);
      }
    } else if (type === 'ramp') {
      // Sloped walkable wooden ramp: spans 5.5m along Z and rises +2.4m
      const run = 5.5;
      const rise = 2.4;
      const slopeLen = Math.hypot(run, rise);
      const slopeAngle = Math.atan2(rise, run);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, slopeLen), this.woodMat);
      deck.position.set(0, rise * 0.5 - 0.12, 0);
      deck.rotation.x = -slopeAngle;
      deck.castShadow = !isGhost;
      deck.receiveShadow = !isGhost;
      deck.userData = { walkable: true, buildable: true };
      root.add(deck);
      collisionMesh = deck;

      // Support legs under the raised end
      const legGeo = new THREE.BoxGeometry(0.2, rise, 0.2);
      const legL = new THREE.Mesh(legGeo, this.darkWoodMat);
      legL.position.set(-1.18, rise * 0.5 - 0.15, run * 0.44);
      legL.castShadow = !isGhost;
      const legR = legL.clone();
      legR.position.x = 1.18;
      root.add(legL, legR);

      // Sloped side handrails
      const railGeo = new THREE.BoxGeometry(0.1, 0.12, slopeLen);
      for (const sx of [-1.32, 1.32]) {
        const rail = new THREE.Mesh(railGeo, this.darkWoodMat);
        rail.position.set(sx, rise * 0.5 + 0.62, 0);
        rail.rotation.x = -slopeAngle;
        rail.castShadow = !isGhost;
        root.add(rail);
      }
    } else if (type === 'tent') {
      // A-frame cozy canvas tent + small stone-ring campfire
      const roofGeo = new THREE.ConeGeometry(1.85, 2.2, 4);
      roofGeo.rotateY(Math.PI / 4);
      const tentBody = new THREE.Mesh(roofGeo, this.tentFabricMat);
      tentBody.scale.set(1.05, 0.96, 1.35);
      tentBody.position.set(0, 1.04, 0);
      tentBody.castShadow = !isGhost;
      tentBody.receiveShadow = !isGhost;
      root.add(tentBody);

      // Tent door flap & pole
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 1.05, 0.16),
        createFabricMaterial('#b86843', THREE.FrontSide)
      );
      door.position.set(0, 0.52, 1.25);
      root.add(door);

      // Warm interior glow bulb
      lanternBulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 8, 6),
        new THREE.MeshStandardMaterial({
          color: '#ffefba',
          emissive: '#ff9d3b',
          emissiveIntensity: 1.5,
          roughness: 0.25,
        })
      );
      lanternBulb.position.set(0, 0.72, 0.9);
      root.add(lanternBulb);

      // Small campfire in front
      const fireX = 0;
      const fireZ = 2.35;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), this.stoneMat);
        st.position.set(fireX + Math.cos(a) * 0.42, 0.08, fireZ + Math.sin(a) * 0.42);
        root.add(st);
      }
      const logA = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.65, 5), this.darkWoodMat);
      logA.position.set(fireX, 0.09, fireZ);
      logA.rotation.set(0, 0.5, Math.PI / 2);
      const logB = logA.clone();
      logB.rotation.y = -0.5;
      root.add(logA, logB);

      emberMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.52, 6),
        new THREE.MeshStandardMaterial({
          color: '#ffd166',
          emissive: '#ff6b2b',
          emissiveIntensity: 2.1,
          roughness: 0.2,
        })
      );
      emberMesh.position.set(fireX, 0.34, fireZ);
      root.add(emberMesh);

      if (!isGhost && allowPointLight) {
        lanternLight = new THREE.PointLight('#ff9e54', 1.1, 11, 1.6);
        lanternLight.position.set(fireX, 0.65, fireZ);
        root.add(lanternLight);
      }
    } else if (type === 'windmill') {
      // Wooden sky-windmill tower + rotating 4-blade fabric rotor
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.28, 3.8, 8), this.woodMat);
      base.position.y = 1.9;
      base.castShadow = !isGhost;
      base.receiveShadow = !isGhost;
      root.add(base);

      const stonePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.48, 0.65, 8), this.stoneMat);
      stonePlinth.position.y = 0.32;
      stonePlinth.castShadow = !isGhost;
      stonePlinth.receiveShadow = !isGhost;
      root.add(stonePlinth);

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(1.12, 1.25, 8),
        new THREE.MeshStandardMaterial({ color: '#9c4e3f', roughness: 0.85 })
      );
      roof.position.y = 4.35;
      roof.castShadow = !isGhost;
      root.add(roof);

      windmillBlades = new THREE.Group();
      windmillBlades.position.set(0, 3.4, 0.96);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 8), this.darkWoodMat);
      hub.rotation.x = Math.PI / 2;
      windmillBlades.add(hub);

      for (let i = 0; i < 4; i++) {
        const armGroup = new THREE.Group();
        armGroup.rotation.z = (i / 4) * Math.PI * 2;
        const spar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.08), this.darkWoodMat);
        spar.position.y = 1.15;
        spar.castShadow = !isGhost;
        armGroup.add(spar);

        const sail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.75, 0.03), this.sailFabricMat);
        sail.position.set(0.32, 1.38, 0.04);
        sail.rotation.y = 0.16;
        sail.castShadow = !isGhost;
        armGroup.add(sail);

        windmillBlades.add(armGroup);
      }
      root.add(windmillBlades);
    } else if (type === 'fence') {
      // Rustic wooden garden fence segment (3.6m)
      const postGeo = new THREE.BoxGeometry(0.16, 1.05, 0.16);
      for (const px of [-1.7, 0, 1.7]) {
        const post = new THREE.Mesh(postGeo, this.darkWoodMat);
        post.position.set(px, 0.52, 0);
        post.castShadow = !isGhost;
        post.receiveShadow = !isGhost;
        root.add(post);
      }
      for (const ry of [0.34, 0.72]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.12, 0.1), this.woodMat);
        rail.position.set(0, ry, 0);
        rail.castShadow = !isGhost;
        root.add(rail);
      }
    } else if (type === 'garden_rock') {
      const rockA = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 1), this.stoneMat);
      rockA.scale.set(1.25, 0.72, 1.0);
      rockA.position.set(-0.22, 0.34, 0.1);
      rockA.castShadow = !isGhost;
      rockA.receiveShadow = !isGhost;
      root.add(rockA);

      const rockB = new THREE.Mesh(new THREE.DodecahedronGeometry(0.48, 1), this.stoneMat);
      rockB.scale.set(1.15, 0.68, 0.95);
      rockB.position.set(0.55, 0.24, 0.38);
      rockB.castShadow = !isGhost;
      root.add(rockB);

      const bushA = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.52, 1),
        createFoliageMaterial('#5ca85a', 0.85)
      );
      bushA.scale.set(1.12, 0.82, 1.05);
      bushA.position.set(0.32, 0.34, -0.45);
      bushA.castShadow = !isGhost;
      root.add(bushA);

      const bushB = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.38, 1),
        createFoliageMaterial('#7bc26d', 0.85)
      );
      bushB.position.set(-0.68, 0.25, -0.42);
      bushB.castShadow = !isGhost;
      root.add(bushB);
    }

    if (isGhost) {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          obj.material = new THREE.MeshBasicMaterial({
            color: '#2dd4bf',
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          });
        }
      });
    }

    return { root, collisionMesh, lanternBulb, lanternLight, emberMesh, windmillBlades };
  }

  private rebuildGhost(type: BuildableType, variant: number): void {
    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    const built = this.createObjectMesh(type, variant, true, false);
    this.ghostGroup.add(built.root);
    this.ghostGroup.rotation.y = this.rotationY;
    this.ghostType = type;
    this.ghostVariant = variant;
  }

  public updateGhost(
    camera: THREE.PerspectiveCamera,
    pointerNDC: { x: number; y: number; active: boolean },
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    isTouchMode: boolean
  ): void {
    if (this.activeTool === 'explore') {
      this.ghostGroup.visible = false;
      this.ghostValid = false;
      return;
    }

    if (this.activeTool === 'erase') {
      this.ghostGroup.visible = false;
      this.ghostValid = false;
      this.updateEraseHover(camera, pointerNDC, isTouchMode);
      return;
    }

    if (
      this.ghostType !== this.activeTool ||
      (this.activeTool === 'tree' && this.ghostVariant !== this.nextTreeVariant)
    ) {
      this.rebuildGhost(this.activeTool, this.activeTool === 'tree' ? this.nextTreeVariant : 0);
    }

    const canFloatInAir = this.activeTool === 'bridge' || this.activeTool === 'ramp';

    if (isTouchMode || !pointerNDC.active) {
      this.forwardTmp.copy(playerForward).normalize();
      const dist = canFloatInAir ? 4.4 : 3.4;
      const targetX = playerPos.x + this.forwardTmp.x * dist;
      const targetZ = playerPos.z + this.forwardTmp.z * dist;

      if (canFloatInAir) {
        this.ghostPos.set(targetX, playerPos.y, targetZ);
        this.ghostValid = true;
      } else {
        this.raycaster.set(new THREE.Vector3(targetX, playerPos.y + 8, targetZ), new THREE.Vector3(0, -1, 0));
        this.raycaster.far = 18;
        const hits = this.raycaster.intersectObjects(this.world.buildableSurfaces, false);
        if (hits.length > 0) {
          this.ghostPos.copy(hits[0].point);
          this.ghostValid = true;
        } else {
          this.ghostValid = false;
        }
      }
    } else {
      this.raycaster.setFromCamera(new THREE.Vector2(pointerNDC.x, pointerNDC.y), camera);
      const hits = this.raycaster.intersectObjects(this.world.buildableSurfaces, false);
      if (hits.length > 0 && hits[0].point.distanceTo(playerPos) <= MAX_BUILD_DISTANCE) {
        this.ghostPos.copy(hits[0].point);
        this.ghostValid = true;
      } else if (canFloatInAir) {
        this.virtualPlane.set(new THREE.Vector3(0, 1, 0), -playerPos.y);
        const hit = this.raycaster.ray.intersectPlane(this.virtualPlane, this.planeHit);
        if (hit && hit.distanceTo(playerPos) <= MAX_BUILD_DISTANCE) {
          this.ghostPos.copy(hit);
          this.ghostValid = true;
        } else {
          this.ghostValid = false;
        }
      } else {
        this.ghostValid = false;
      }
    }

    this.ghostGroup.visible = this.ghostValid;
    if (this.ghostValid) {
      this.ghostGroup.position.copy(this.ghostPos);
      this.ghostGroup.rotation.y = this.rotationY;
    }
  }

  private findEntryFromMesh(obj: THREE.Object3D): PlacedEntry | null {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      const id = curr.userData?.placedObjectId as string | undefined;
      if (id) {
        return this.entries.find((e) => e.data.id === id) ?? null;
      }
      curr = curr.parent;
    }
    return null;
  }

  private clearHoverHighlight(): void {
    if (!this.hoveredEntry) return;
    this.savedEmissives.forEach((saved, mat) => {
      mat.emissive.setHex(saved.color);
      mat.emissiveIntensity = saved.intensity;
    });
    this.savedEmissives.clear();
    this.hoveredEntry = null;
  }

  private updateEraseHover(
    camera: THREE.PerspectiveCamera,
    pointerNDC: { x: number; y: number; active: boolean },
    isTouchMode: boolean
  ): void {
    if (this.entries.length === 0 || (isTouchMode && !pointerNDC.active)) {
      this.clearHoverHighlight();
      return;
    }

    this.raycaster.setFromCamera(new THREE.Vector2(pointerNDC.x, pointerNDC.y), camera);
    const roots = this.entries.map((e) => e.group);
    const hits = this.raycaster.intersectObjects(roots, true);
    const hitEntry = hits.length > 0 ? this.findEntryFromMesh(hits[0].object) : null;

    if (hitEntry === this.hoveredEntry) return;
    this.clearHoverHighlight();

    if (hitEntry) {
      this.hoveredEntry = hitEntry;
      hitEntry.group.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          if (!this.savedEmissives.has(child.material)) {
            this.savedEmissives.set(child.material, {
              color: child.material.emissive.getHex(),
              intensity: child.material.emissiveIntensity,
            });
          }
          child.material.emissive.set('#f43f5e');
          child.material.emissiveIntensity = 0.72;
        }
      });
    }
  }

  public performAction(
    camera: THREE.PerspectiveCamera,
    pointerNDC: { x: number; y: number; active: boolean },
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    isTouchMode: boolean
  ): boolean {
    if (this.activeTool === 'explore') return false;

    if (this.activeTool === 'erase') {
      if (!isTouchMode && pointerNDC.active) {
        this.updateEraseHover(camera, pointerNDC, false);
      } else if (!this.hoveredEntry && this.entries.length > 0) {
        let best: PlacedEntry | null = null;
        let bestDist = 6.0;
        for (const e of this.entries) {
          const d = e.group.position.distanceTo(playerPos);
          if (d < bestDist) {
            bestDist = d;
            best = e;
          }
        }
        this.hoveredEntry = best;
      }

      if (this.hoveredEntry) {
        const erasePos = this.hoveredEntry.group.position.clone();
        this.removeEntry(this.hoveredEntry);
        this.callbacks.onErase?.(erasePos);
        this.callbacks.onObjectsChanged?.(this.serialize());
        return true;
      }
      return false;
    }

    this.updateGhost(camera, pointerNDC, playerPos, playerForward, isTouchMode);
    if (!this.ghostValid || this.entries.length >= MAX_OBJECTS) return false;

    const variant = this.activeTool === 'tree' ? this.nextTreeVariant : 0;
    const placedPos = this.ghostPos.clone();
    const data: PlacedObject = {
      id: makeObjectId(),
      type: this.activeTool,
      position: [
        Math.round(placedPos.x * 100) / 100,
        Math.round(placedPos.y * 100) / 100,
        Math.round(placedPos.z * 100) / 100,
      ],
      rotationY: this.rotationY,
      variant,
    };

    this.addEntry(data, true);
    if (this.activeTool === 'tree') {
      this.nextTreeVariant = (this.nextTreeVariant + 1) % 3;
      this.rebuildGhost('tree', this.nextTreeVariant);
    }

    this.callbacks.onPlace?.(data.type, placedPos);
    this.callbacks.onObjectsChanged?.(this.serialize());
    return true;
  }

  private addEntry(data: PlacedObject, animatePop: boolean): void {
    const allowLight =
      (data.type === 'lantern' || data.type === 'tent') &&
      this.getActiveLanternLightCount() < MAX_LANTERN_LIGHTS;
    const built = this.createObjectMesh(data.type, data.variant, false, allowLight);
    built.root.position.set(data.position[0], data.position[1], data.position[2]);
    built.root.rotation.y = data.rotationY;
    built.root.userData = { placedObjectId: data.id };

    if (animatePop) {
      built.root.scale.setScalar(0.05);
    }

    this.group.add(built.root);

    if ((data.type === 'bridge' || data.type === 'ramp') && built.collisionMesh) {
      built.collisionMesh.userData = {
        ...built.collisionMesh.userData,
        placedObjectId: data.id,
      };
      this.world.walkableMeshes.push(built.collisionMesh);
      this.world.buildableSurfaces.push(built.collisionMesh);
    }

    this.entries.push({
      data,
      group: built.root,
      collisionMesh: built.collisionMesh,
      lanternBulb: built.lanternBulb,
      lanternLight: built.lanternLight,
      emberMesh: built.emberMesh,
      windmillBlades: built.windmillBlades,
      popProgress: animatePop ? 0 : 1,
    });
  }

  private removeEntry(entry: PlacedEntry): void {
    if (this.hoveredEntry === entry) {
      this.clearHoverHighlight();
    }
    this.group.remove(entry.group);
    if (entry.collisionMesh) {
      const wIdx = this.world.walkableMeshes.indexOf(entry.collisionMesh);
      if (wIdx >= 0) this.world.walkableMeshes.splice(wIdx, 1);
      const bIdx = this.world.buildableSurfaces.indexOf(entry.collisionMesh);
      if (bIdx >= 0) this.world.buildableSurfaces.splice(bIdx, 1);
    }
    const idx = this.entries.indexOf(entry);
    if (idx >= 0) this.entries.splice(idx, 1);
  }

  public clearAll(notify = true): void {
    this.clearHoverHighlight();
    while (this.entries.length > 0) {
      this.removeEntry(this.entries[this.entries.length - 1]);
    }
    if (notify) {
      this.callbacks.onObjectsChanged?.([]);
    }
  }

  public loadObjects(objects: PlacedObject[], notify = false): void {
    this.clearAll(false);
    const safeList = Array.isArray(objects) ? objects.slice(0, MAX_OBJECTS) : [];
    for (const obj of safeList) {
      if (
        obj &&
        BUILDABLE_TYPES.has(obj.type) &&
        Array.isArray(obj.position) &&
        obj.position.length === 3
      ) {
        this.addEntry(
          {
            id: typeof obj.id === 'string' && obj.id ? obj.id : makeObjectId(),
            type: obj.type,
            position: [Number(obj.position[0]) || 0, Number(obj.position[1]) || 0, Number(obj.position[2]) || 0],
            rotationY: Number(obj.rotationY) || 0,
            variant: Number(obj.variant) || 0,
          },
          false
        );
      }
    }
    if (notify) {
      this.callbacks.onObjectsChanged?.(this.serialize());
    }
  }

  public serialize(): PlacedObject[] {
    return this.entries.map((e) => ({ ...e.data, position: [...e.data.position] as [number, number, number] }));
  }

  public update(dt: number, nightFactor: number): void {
    this.elapsed += dt;

    for (const e of this.entries) {
      if (e.popProgress < 1) {
        e.popProgress = Math.min(1, e.popProgress + dt / 0.28);
        const t = e.popProgress;
        const scale =
          t < 0.7
            ? 0.05 + (t / 0.7) * 1.03
            : 1.08 - ((t - 0.7) / 0.3) * 0.08;
        e.group.scale.setScalar(scale);
      }

      if (e.lanternBulb) {
        const mat = e.lanternBulb.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.85 + nightFactor * 2.25;
      }
      if (e.lanternLight) {
        const flicker = e.emberMesh ? 0.85 + Math.sin(this.elapsed * 9.5 + e.data.position[0]) * 0.2 : 1;
        e.lanternLight.intensity = (0.65 + nightFactor * 3.0) * flicker;
      }
      if (e.emberMesh) {
        const pulse = 0.9 + Math.sin(this.elapsed * 11 + e.data.position[2]) * 0.16;
        e.emberMesh.scale.set(pulse, 0.88 + Math.sin(this.elapsed * 14) * 0.22, pulse);
      }
      if (e.windmillBlades) {
        e.windmillBlades.rotation.z -= dt * 1.15;
      }
    }
  }
}
