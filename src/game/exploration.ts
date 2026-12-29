import * as THREE from 'three';
import { CombatManager } from './combat';
import { createCrystalMaterial, createGoldMaterial, createStoneMaterial, createWoodMaterial } from './materials';

export interface WaypointSpec {
  id: string;
  islandId: string;
  label: string;
  position: [number, number, number];
}

export const WAYPOINT_SPECS: WaypointSpec[] = [
  { id: 'wp_utama', islandId: 'utama', label: 'Pulau Utama', position: [4.5, 0, 6.2] },
  { id: 'wp_cemara', islandId: 'cemara', label: 'Pulau Cemara', position: [24.5, 3, -9.5] },
  { id: 'wp_sakura', islandId: 'sakura', label: 'Pulau Taman Sakura', position: [-22.5, 2, -13.5] },
  { id: 'wp_jurang', islandId: 'jurang', label: 'Pulau Jurang', position: [19.5, -4, 21.5] },
  { id: 'wp_danau', islandId: 'danau', label: 'Pulau Danau', position: [-19.5, -1, 18.5] },
  { id: 'wp_senja', islandId: 'senja', label: 'Pulau Senja', position: [-40.5, 7, 5.5] },
  { id: 'wp_puncak', islandId: 'puncak', label: 'Pulau Puncak', position: [-4.5, 15, -39.5] },
  { id: 'wp_batu', islandId: 'batu_apung', label: 'Batu Apung', position: [42.5, 9, 12.5] },
];

export type ChestTier = 'common' | 'exquisite' | 'precious';

export interface ChestSpec {
  id: string;
  tier: ChestTier;
  position: [number, number, number];
  rotationY: number;
  gems: number;
  campId?: string;
}

export const CHEST_SPECS: ChestSpec[] = [
  // 4 Open exploration chests
  { id: 'ch_utama', tier: 'common', position: [-7.5, 0, 2.2], rotationY: 0.6, gems: 10 },
  { id: 'ch_sakura_open', tier: 'common', position: [-28.5, 2, -12.0], rotationY: -0.4, gems: 10 },
  { id: 'ch_danau_open', tier: 'exquisite', position: [-24.0, -1, 29.8], rotationY: Math.PI, gems: 20 },
  { id: 'ch_batu_open', tier: 'precious', position: [45.2, 9, 8.2], rotationY: -0.8, gems: 40 },
  // 6 Enemy-sealed chests
  { id: 'ch_cemara', tier: 'exquisite', position: [29.8, 3, -12.0], rotationY: -1.1, gems: 20, campId: 'camp_cemara' },
  { id: 'ch_sakura', tier: 'exquisite', position: [-26.2, 2, -16.8], rotationY: 0.4, gems: 20, campId: 'camp_sakura' },
  { id: 'ch_jurang', tier: 'precious', position: [22.0, -4, 24.5], rotationY: 0.2, gems: 40, campId: 'camp_jurang' },
  { id: 'ch_danau', tier: 'exquisite', position: [-26.2, -1, 23.0], rotationY: 0.9, gems: 20, campId: 'camp_danau' },
  { id: 'ch_senja', tier: 'exquisite', position: [-45.0, 7, 3.2], rotationY: 0.6, gems: 20, campId: 'camp_senja' },
  { id: 'ch_puncak', tier: 'precious', position: [0, 15, -43.0], rotationY: 0, gems: 40, campId: 'camp_puncak' },
];

export interface NearbyInteraction {
  type: 'waypoint' | 'chest' | 'statue';
  id: string;
  label: string;
  locked?: boolean;
}

interface WaypointNode {
  spec: WaypointSpec;
  group: THREE.Group;
  diamond: THREE.Mesh;
  ring: THREE.Mesh;
  unlocked: boolean;
}

interface ChestNode {
  spec: ChestSpec;
  group: THREE.Group;
  lidPivot: THREE.Group;
  barrier: THREE.Mesh | null;
  opened: boolean;
  openProgress: number;
}

export class ExplorationManager {
  public readonly group = new THREE.Group();
  public aetherGems = 0;
  public offeredCrystals = 0;

  private readonly waypoints: WaypointNode[] = [];
  private readonly chests: ChestNode[] = [];
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildWaypoints();
    this.buildChests();
  }

  private buildWaypoints(): void {
    const stoneMat = createStoneMaterial('#cdd5df');
    for (const spec of WAYPOINT_SPECS) {
      const g = new THREE.Group();
      g.position.set(spec.position[0], spec.position[1], spec.position[2]);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 0.35, 6), stoneMat);
      base.position.y = 0.175;
      base.receiveShadow = true;
      base.castShadow = true;
      g.add(base);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 2.2, 6), stoneMat);
      pillar.position.y = 1.4;
      pillar.castShadow = true;
      g.add(pillar);

      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        createCrystalMaterial('#7a8796')
      );
      diamond.scale.set(0.75, 1.45, 0.75);
      diamond.position.y = 3.15;
      g.add(diamond);

      const ringGeo = new THREE.TorusGeometry(0.95, 0.045, 6, 20);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.position.y = 0.25;
      g.add(ring);

      this.group.add(g);
      this.waypoints.push({
        spec,
        group: g,
        diamond,
        ring,
        unlocked: spec.id === 'wp_utama',
      });
    }
  }

  private buildChests(): void {
    const woodMat = createWoodMaterial('#8f5d38');
    const goldMat = createGoldMaterial();
    const exoticMat = new THREE.MeshStandardMaterial({ color: '#4c3e5e', roughness: 0.55, metalness: 0.25 });

    for (const spec of CHEST_SPECS) {
      const g = new THREE.Group();
      g.position.set(spec.position[0], spec.position[1], spec.position[2]);
      g.rotation.y = spec.rotationY;

      const bodyMat = spec.tier === 'precious' ? exoticMat : woodMat;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.58, 0.78), bodyMat);
      body.position.y = 0.29;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.82), goldMat);
      trim.position.y = 0.54;
      g.add(trim);

      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.12), goldMat);
      clasp.position.set(0, 0.48, 0.41);
      g.add(clasp);

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.58, -0.39);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.28, 0.8), bodyMat);
      lid.position.set(0, 0.14, 0.39);
      lid.castShadow = true;
      lidPivot.add(lid);
      const lidBand = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.82), goldMat);
      lidBand.position.set(0, 0.26, 0.39);
      lidPivot.add(lidBand);
      g.add(lidPivot);

      let barrier: THREE.Mesh | null = null;
      if (spec.campId) {
        barrier = new THREE.Mesh(
          new THREE.SphereGeometry(1.38, 16, 12),
          new THREE.MeshBasicMaterial({
            color: '#ff4d4d',
            transparent: true,
            opacity: 0.28,
            wireframe: false,
            depthWrite: false,
          })
        );
        barrier.position.y = 0.65;
        g.add(barrier);
      }

      this.group.add(g);
      this.chests.push({
        spec,
        group: g,
        lidPivot,
        barrier,
        opened: false,
        openProgress: 0,
      });
    }
  }

  public restoreState(opts: {
    unlockedWaypoints: string[];
    openedChests: string[];
    aetherGems: number;
    offeredCrystals: number;
  }): void {
    const wpSet = new Set(opts.unlockedWaypoints);
    wpSet.add('wp_utama');
    for (const w of this.waypoints) {
      w.unlocked = wpSet.has(w.spec.id);
    }

    const chSet = new Set(opts.openedChests);
    for (const c of this.chests) {
      c.opened = chSet.has(c.spec.id);
      c.openProgress = c.opened ? 1 : 0;
      c.lidPivot.rotation.x = c.opened ? -1.45 : 0;
      if (c.opened && c.barrier) c.barrier.visible = false;
    }

    this.aetherGems = opts.aetherGems;
    this.offeredCrystals = opts.offeredCrystals;
  }

  public getUnlockedWaypointIds(): string[] {
    return this.waypoints.filter((w) => w.unlocked).map((w) => w.spec.id);
  }

  public getOpenedChestIds(): string[] {
    return this.chests.filter((c) => c.opened).map((c) => c.spec.id);
  }

  public getWaypointList(): { spec: WaypointSpec; unlocked: boolean }[] {
    return this.waypoints.map((w) => ({ spec: w.spec, unlocked: w.unlocked }));
  }

  public getUnopenedChests(): ChestSpec[] {
    return this.chests.filter((c) => !c.opened).map((c) => c.spec);
  }

  public getWaypointById(id: string): WaypointNode | null {
    return this.waypoints.find((w) => w.spec.id === id) ?? null;
  }

  public getMaxStaminaFromOffering(): number {
    return 100 + Math.round(this.offeredCrystals * 12.5);
  }

  public getNearbyInteraction(
    playerPos: THREE.Vector3,
    combat: CombatManager,
    collectedCrystals: number
  ): NearbyInteraction | null {
    // 1. Check Menara Cahaya / Statue offering
    if (collectedCrystals > this.offeredCrystals) {
      const dStatue = Math.hypot(playerPos.x, playerPos.z + 5);
      if (dStatue < 4.9 && Math.abs(playerPos.y) < 3.5) {
        return {
          type: 'statue',
          id: 'statue_utama',
          label: `Persembahkan Kristal (+Stamina Maks)`,
        };
      }
    }

    // 2. Check locked Waypoints
    for (const w of this.waypoints) {
      if (w.unlocked) continue;
      const d = Math.hypot(
        playerPos.x - w.spec.position[0],
        playerPos.y - w.spec.position[1],
        playerPos.z - w.spec.position[2]
      );
      if (d < 3.6) {
        return {
          type: 'waypoint',
          id: w.spec.id,
          label: `Buka Waypoint ${w.spec.label}`,
        };
      }
    }

    // 3. Check Treasure Chests
    for (const c of this.chests) {
      if (c.opened) continue;
      const d = Math.hypot(
        playerPos.x - c.spec.position[0],
        playerPos.y - c.spec.position[1],
        playerPos.z - c.spec.position[2]
      );
      if (d < 3.4) {
        const locked = Boolean(c.spec.campId && !combat.isCampCleared(c.spec.campId));
        return {
          type: 'chest',
          id: c.spec.id,
          label: locked
            ? `Tersegel (Kalahkan ${combat.getCampRemaining(c.spec.campId!)} musuh)`
            : `Buka Peti (+${c.spec.gems} Aether Gem)`,
          locked,
        };
      }
    }

    return null;
  }

  public interact(
    target: NearbyInteraction,
    combat: CombatManager,
    collectedCrystals: number
  ): { ok: boolean; kind: NearbyInteraction['type']; message: string; pos?: THREE.Vector3; newMaxStamina?: number } {
    if (target.type === 'statue') {
      this.offeredCrystals = collectedCrystals;
      const maxStam = this.getMaxStaminaFromOffering();
      return {
        ok: true,
        kind: 'statue',
        message: `Menara Cahaya diberkati! Stamina Maks naik ke ${maxStam}`,
        pos: new THREE.Vector3(0, 2, -5),
        newMaxStamina: maxStam,
      };
    }

    if (target.type === 'waypoint') {
      const wp = this.waypoints.find((w) => w.spec.id === target.id);
      if (!wp || wp.unlocked) return { ok: false, kind: 'waypoint', message: '' };
      wp.unlocked = true;
      return {
        ok: true,
        kind: 'waypoint',
        message: `Waypoint ${wp.spec.label} terbuka! Tekan M untuk Fast Travel`,
        pos: new THREE.Vector3(wp.spec.position[0], wp.spec.position[1] + 2, wp.spec.position[2]),
      };
    }

    if (target.type === 'chest') {
      const ch = this.chests.find((c) => c.spec.id === target.id);
      if (!ch || ch.opened) return { ok: false, kind: 'chest', message: '' };
      if (ch.spec.campId && !combat.isCampCleared(ch.spec.campId)) {
        return {
          ok: false,
          kind: 'chest',
          message: 'Kalahkan semua musuh penjaga terlebih dahulu!',
        };
      }
      ch.opened = true;
      this.aetherGems += ch.spec.gems;
      return {
        ok: true,
        kind: 'chest',
        message: `💎 Peti terbuka! +${ch.spec.gems} Aether Gem`,
        pos: new THREE.Vector3(ch.spec.position[0], ch.spec.position[1] + 1, ch.spec.position[2]),
      };
    }

    return { ok: false, kind: target.type, message: '' };
  }

  public update(dt: number, combat: CombatManager): void {
    this.elapsed += dt;

    for (const w of this.waypoints) {
      w.diamond.rotation.y += dt * (w.unlocked ? 2.2 : 0.65);
      w.diamond.position.y = 3.15 + Math.sin(this.elapsed * 2.4) * 0.22;
      const dMat = w.diamond.material as THREE.MeshPhysicalMaterial;
      if (w.unlocked) {
        dMat.emissive.set('#38d9f5');
        dMat.emissiveIntensity = 1.65;
        (w.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.elapsed * 3) * 0.2;
      } else {
        dMat.emissive.set('#ef4444');
        dMat.emissiveIntensity = 0.7;
        (w.ring.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }

    for (const c of this.chests) {
      if (c.opened && c.openProgress < 1) {
        c.openProgress = Math.min(1, c.openProgress + dt * 3.5);
        c.lidPivot.rotation.x = -c.openProgress * 1.45;
      }
      if (c.barrier) {
        const sealed = !c.opened && Boolean(c.spec.campId && !combat.isCampCleared(c.spec.campId));
        c.barrier.visible = sealed;
        if (sealed) {
          (c.barrier.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.elapsed * 4) * 0.08;
        }
      }
    }
  }
}
