import * as THREE from 'three';
import { createCrystalMaterial } from './materials';

export interface CrystalSpec {
  id: string;
  label: string;
  position: [number, number, number];
  color: string;
}

export const CRYSTAL_SPECS: CrystalSpec[] = [
  { id: 'c1', label: 'Pulau Utama', position: [9.5, 1.6, 3], color: '#5ef2e8' },
  { id: 'c2', label: 'Pulau Cemara', position: [31, 4.6, -14], color: '#78f0a4' },
  { id: 'c3', label: 'Pulau Taman Sakura', position: [-28, 3.6, -18], color: '#ff9fd1' },
  { id: 'c4', label: 'Pulau Jurang', position: [25, -0.9, 26], color: '#ffbe6b' },
  { id: 'c5', label: 'Pulau Danau', position: [-24, 0.9, 22], color: '#4de8ff' },
  { id: 'c6', label: 'Pulau Senja', position: [-47, 8.6, 2], color: '#ffa370' },
  { id: 'c7', label: 'Gerbang Reruntuhan', position: [0, 22.9, -46], color: '#ffe57a' },
  { id: 'c8', label: 'Batu Apung', position: [41, 13.1, 17], color: '#b8e8ff' },
];

interface CrystalNode {
  spec: CrystalSpec;
  group: THREE.Group;
  gem: THREE.Mesh;
  ring: THREE.Mesh;
  baseY: number;
  collected: boolean;
  phase: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface CrystalCollectCallback {
  (collectedCount: number, allCollected: boolean, spec: CrystalSpec): void;
}

export class CrystalManager {
  public readonly group = new THREE.Group();
  public readonly totalCount = CRYSTAL_SPECS.length;

  private readonly nodes: CrystalNode[] = [];
  private readonly bursts: BurstParticle[] = [];
  private readonly burstGeo = new THREE.OctahedronGeometry(0.18, 0);
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildCrystals();
  }

  private buildCrystals(): void {
    CRYSTAL_SPECS.forEach((spec, i) => {
      const container = new THREE.Group();
      container.position.set(spec.position[0], spec.position[1], spec.position[2]);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.58, 0),
        createCrystalMaterial(spec.color)
      );
      gem.scale.set(0.85, 1.38, 0.85);
      container.add(gem);

      const ringGeo = new THREE.TorusGeometry(0.95, 0.055, 6, 24);
      ringGeo.rotateX(Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      container.add(ring);

      const wispGeo = new THREE.CylinderGeometry(0.08, 0.34, 4.8, 10, 1, true);
      const wispMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const wisp = new THREE.Mesh(wispGeo, wispMat);
      wisp.position.y = 1.9;
      container.add(wisp);

      this.group.add(container);
      this.nodes.push({
        spec,
        group: container,
        gem,
        ring,
        baseY: spec.position[1],
        collected: false,
        phase: i * 0.85,
      });
    });
  }

  public getCollectedIds(): string[] {
    return this.nodes.filter((n) => n.collected).map((n) => n.spec.id);
  }

  public getCollectedCount(): number {
    let count = 0;
    for (const n of this.nodes) {
      if (n.collected) count++;
    }
    return count;
  }

  public getNearestUncollected(fromPos: THREE.Vector3): { spec: CrystalSpec; distance: number } | null {
    let best: CrystalSpec | null = null;
    let bestDist = Infinity;
    for (const n of this.nodes) {
      if (n.collected) continue;
      const d = Math.hypot(
        n.spec.position[0] - fromPos.x,
        n.spec.position[1] - fromPos.y,
        n.spec.position[2] - fromPos.z
      );
      if (d < bestDist) {
        bestDist = d;
        best = n.spec;
      }
    }
    return best ? { spec: best, distance: bestDist } : null;
  }

  public restoreCollectedIds(ids: string[]): void {
    const idSet = new Set(ids);
    for (const n of this.nodes) {
      const isCol = idSet.has(n.spec.id);
      n.collected = isCol;
      n.group.visible = !isCol;
    }
  }

  public resetAll(): void {
    for (const n of this.nodes) {
      n.collected = false;
      n.group.visible = true;
    }
  }

  private spawnBurst(pos: THREE.Vector3, color: string): void {
    const mat = new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(this.burstGeo, mat);
      mesh.position.copy(pos);
      const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.2 + Math.random() * 4.2;
      const vel = new THREE.Vector3(
        Math.cos(angle) * spd,
        2.5 + Math.random() * 4.4,
        Math.sin(angle) * spd
      );
      this.group.add(mesh);
      this.bursts.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.35,
      });
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    nightFactor: number,
    onCollect?: CrystalCollectCallback
  ): void {
    this.elapsed += dt;

    for (const n of this.nodes) {
      if (n.collected) continue;

      n.gem.rotation.y += dt * 1.45;
      n.gem.rotation.z = Math.sin(this.elapsed * 1.2 + n.phase) * 0.14;
      n.ring.rotation.z += dt * 1.1;
      n.ring.rotation.x = Math.sin(this.elapsed * 1.5 + n.phase) * 0.25;
      n.group.position.y = n.baseY + Math.sin(this.elapsed * 2.2 + n.phase) * 0.35;

      const mat = n.gem.material as THREE.MeshPhysicalMaterial;
      mat.emissiveIntensity = 1.15 + nightFactor * 0.85 + Math.sin(this.elapsed * 3 + n.phase) * 0.22;

      const dist = playerPos.distanceTo(n.group.position);
      const dy = Math.abs(playerPos.y + 0.9 - n.group.position.y);
      if (dist < 2.35 || (Math.hypot(playerPos.x - n.group.position.x, playerPos.z - n.group.position.z) < 1.9 && dy < 1.85)) {
        n.collected = true;
        n.group.visible = false;
        this.spawnBurst(n.group.position, n.spec.color);
        const count = this.getCollectedCount();
        onCollect?.(count, count === this.totalCount, n.spec);
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.group.remove(b.mesh);
        this.bursts.splice(i, 1);
        continue;
      }
      b.vel.y -= 9.8 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += dt * 6;
      b.mesh.rotation.y += dt * 5;
      const s = 1 - b.life / b.maxLife;
      b.mesh.scale.setScalar(Math.max(0.01, s * 1.25));
    }
  }
}
