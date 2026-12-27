import * as THREE from 'three';
import { GameWorld } from './world';

export type BuildTool =
  | 'explore'
  | 'tree'
  | 'lantern'
  | 'bridge'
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
  popProgress: number;
}

export interface BuilderCallbacks {
  onObjectsChanged?: (objects: PlacedObject[]) => void;
  onPlace?: (type: BuildableType) => void;
  onErase?: () => void;
}

const MAX_LANTERN_LIGHTS = 16;
const MAX_BUILD_DISTANCE = 28;
const MAX_OBJECTS = 300;

function flatMat(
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

  private readonly virtualPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly planeHit = new THREE.Vector3();
  private readonly forwardTmp = new THREE.Vector3();
  private callbacks: BuilderCallbacks;
  private nextTreeVariant = 0;

  constructor(scene: THREE.Scene, world: GameWorld, callbacks: BuilderCallbacks = {}) {
    this.world = world;
    this.callbacks = callbacks;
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
  } {
    const root = new THREE.Group();
    let collisionMesh: THREE.Mesh | undefined;
    let lanternBulb: THREE.Mesh | undefined;
    let lanternLight: THREE.PointLight | undefined;

    if (type === 'tree') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.27, 1.5, 6),
        flatMat('#7b5539', 0.94)
      );
      trunk.position.y = 0.75;
      trunk.castShadow = !isGhost;
      trunk.receiveShadow = !isGhost;
      root.add(trunk);

      if (variant % 3 === 0) {
        // Pine tree
        const tiers = [
          { r: 1.32, h: 1.8, py: 1.85 },
          { r: 1.0, h: 1.6, py: 2.8 },
          { r: 0.65, h: 1.3, py: 3.65 },
        ];
        for (const t of tiers) {
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(t.r, t.h, 7),
            flatMat('#2f825b', 0.88)
          );
          cone.position.y = t.py;
          cone.castShadow = !isGhost;
          cone.receiveShadow = !isGhost;
          root.add(cone);
        }
      } else {
        // Round (1) or Sakura (2)
        const foliageColor = variant % 3 === 2 ? '#ffb0d2' : '#5db05d';
        const mainCrown = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.12, 0),
          flatMat(foliageColor, 0.86)
        );
        mainCrown.position.y = 2.25;
        mainCrown.castShadow = !isGhost;
        mainCrown.receiveShadow = !isGhost;
        root.add(mainCrown);

        const sA = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.72, 0),
          flatMat(foliageColor, 0.86)
        );
        sA.position.set(0.76, 1.95, 0.22);
        sA.castShadow = !isGhost;
        root.add(sA);

        const sB = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.66, 0),
          flatMat(foliageColor, 0.86)
        );
        sB.position.set(-0.65, 2.02, -0.32);
        sB.castShadow = !isGhost;
        root.add(sB);
      }
    } else if (type === 'lantern') {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.3, 0.24, 6),
        flatMat('#6f7782', 0.94)
      );
      base.position.y = 0.12;
      base.castShadow = !isGhost;
      root.add(base);

      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 1.7, 0.16),
        flatMat('#6e4b34', 0.92)
      );
      post.position.y = 0.95;
      post.castShadow = !isGhost;
      root.add(post);

      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, 0.56),
        flatMat('#6e4b34', 0.92)
      );
      arm.position.set(0, 1.76, 0.22);
      arm.castShadow = !isGhost;
      root.add(arm);

      lanternBulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.34, 0.28),
        flatMat('#fff2c2', 0.24, 0.05, '#ffaa3b', 1.2)
      );
      lanternBulb.position.set(0, 1.52, 0.45);
      root.add(lanternBulb);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.3, 0.2, 4),
        flatMat('#475569', 0.86)
      );
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 1.78, 0.45);
      cap.castShadow = !isGhost;
      root.add(cap);

      if (!isGhost && allowPointLight) {
        lanternLight = new THREE.PointLight('#ffbf69', 1.0, 13, 1.6);
        lanternLight.position.set(0, 1.52, 0.45);
        root.add(lanternLight);
      }
    } else if (type === 'bridge') {
      // Wooden plank deck (2.8 x 0.35 x 5.5) centered at y = -0.175 so top is flush at y = 0
      const deckMat = flatMat('#b58250', 0.92);
      const railMat = flatMat('#7c5230', 0.92);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.35, 5.5), deckMat);
      deck.position.y = -0.175;
      deck.castShadow = !isGhost;
      deck.receiveShadow = !isGhost;
      deck.userData = { walkable: true, buildable: true };
      root.add(deck);
      collisionMesh = deck;

      // Subtle plank stripe reliefs
      const plankMat = flatMat('#9d6d3f', 0.94);
      for (let i = -2; i <= 2; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.04, 0.14), plankMat);
        plank.position.set(0, 0.01, i * 1.05);
        root.add(plank);
      }

      // Low side posts & railings
      const postGeo = new THREE.BoxGeometry(0.14, 0.85, 0.14);
      for (const sx of [-1.32, 1.32]) {
        for (const sz of [-2.4, 0, 2.4]) {
          const post = new THREE.Mesh(postGeo, railMat);
          post.position.set(sx, 0.35, sz);
          post.castShadow = !isGhost;
          root.add(post);
        }
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 5.1), railMat);
        rail.position.set(sx, 0.68, 0);
        rail.castShadow = !isGhost;
        root.add(rail);
      }
    } else if (type === 'garden_rock') {
      const rockA = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.75, 0),
        flatMat('#8e97a1', 0.94)
      );
      rockA.scale.set(1.25, 0.72, 1.0);
      rockA.position.set(-0.22, 0.34, 0.1);
      rockA.castShadow = !isGhost;
      rockA.receiveShadow = !isGhost;
      root.add(rockA);

      const rockB = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.48, 0),
        flatMat('#a3acb5', 0.94)
      );
      rockB.scale.set(1.15, 0.68, 0.95);
      rockB.position.set(0.55, 0.24, 0.38);
      rockB.castShadow = !isGhost;
      root.add(rockB);

      const bushA = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.52, 0),
        flatMat('#5ca85a', 0.9)
      );
      bushA.scale.set(1.12, 0.82, 1.05);
      bushA.position.set(0.32, 0.34, -0.45);
      bushA.castShadow = !isGhost;
      root.add(bushA);

      const bushB = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.38, 0),
        flatMat('#7bc26d', 0.9)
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

    return { root, collisionMesh, lanternBulb, lanternLight };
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

    if (this.ghostType !== this.activeTool || (this.activeTool === 'tree' && this.ghostVariant !== this.nextTreeVariant)) {
      this.rebuildGhost(this.activeTool, this.activeTool === 'tree' ? this.nextTreeVariant : 0);
    }

    // Mobile/touch uses placement spot directly in front of player for easy tapping
    if (isTouchMode || !pointerNDC.active) {
      this.forwardTmp.copy(playerForward).normalize();
      const dist = this.activeTool === 'bridge' ? 4.4 : 3.2;
      const targetX = playerPos.x + this.forwardTmp.x * dist;
      const targetZ = playerPos.z + this.forwardTmp.z * dist;

      if (this.activeTool === 'bridge') {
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
      } else if (this.activeTool === 'bridge') {
        // Allow bridging out from island edges into mid-air along player's Y level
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
      // Refresh target so direct clicks/taps always find the latest object
      if (!isTouchMode && pointerNDC.active) {
        this.updateEraseHover(camera, pointerNDC, false);
      } else if (!this.hoveredEntry && this.entries.length > 0) {
        // On mobile tap Erase, delete closest placed object within 6m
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
        this.removeEntry(this.hoveredEntry);
        this.callbacks.onErase?.();
        this.callbacks.onObjectsChanged?.(this.serialize());
        return true;
      }
      return false;
    }

    // Placement mode
    this.updateGhost(camera, pointerNDC, playerPos, playerForward, isTouchMode);
    if (!this.ghostValid || this.entries.length >= MAX_OBJECTS) return false;

    const variant = this.activeTool === 'tree' ? this.nextTreeVariant : 0;
    const data: PlacedObject = {
      id: makeObjectId(),
      type: this.activeTool,
      position: [
        Math.round(this.ghostPos.x * 100) / 100,
        Math.round(this.ghostPos.y * 100) / 100,
        Math.round(this.ghostPos.z * 100) / 100,
      ],
      rotationY: this.rotationY,
      variant,
    };

    this.addEntry(data, true);
    if (this.activeTool === 'tree') {
      this.nextTreeVariant = (this.nextTreeVariant + 1) % 3;
      this.rebuildGhost('tree', this.nextTreeVariant);
    }

    this.callbacks.onPlace?.(data.type);
    this.callbacks.onObjectsChanged?.(this.serialize());
    return true;
  }

  private addEntry(data: PlacedObject, animatePop: boolean): void {
    const allowLight =
      data.type === 'lantern' && this.getActiveLanternLightCount() < MAX_LANTERN_LIGHTS;
    const built = this.createObjectMesh(data.type, data.variant, false, allowLight);
    built.root.position.set(data.position[0], data.position[1], data.position[2]);
    built.root.rotation.y = data.rotationY;
    built.root.userData = { placedObjectId: data.id };

    if (animatePop) {
      built.root.scale.setScalar(0.05);
    }

    this.group.add(built.root);

    if (data.type === 'bridge' && built.collisionMesh) {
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
        (obj.type === 'tree' ||
          obj.type === 'lantern' ||
          obj.type === 'bridge' ||
          obj.type === 'garden_rock') &&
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
    for (const e of this.entries) {
      // Elastic pop-in animation (0.05 -> 1.08 -> 1.0 over ~0.28s)
      if (e.popProgress < 1) {
        e.popProgress = Math.min(1, e.popProgress + dt / 0.28);
        const t = e.popProgress;
        let scale: number;
        if (t < 0.7) {
          scale = 0.05 + (t / 0.7) * 1.03;
        } else {
          scale = 1.08 - ((t - 0.7) / 0.3) * 0.08;
        }
        e.group.scale.setScalar(scale);
      }

      // Dynamic night glow for placed lanterns
      if (e.lanternBulb) {
        const mat = e.lanternBulb.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.75 + nightFactor * 2.15;
      }
      if (e.lanternLight) {
        e.lanternLight.intensity = 0.55 + nightFactor * 3.0;
      }
    }
  }
}
