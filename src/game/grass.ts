import * as THREE from 'three';
import { GameWorld } from './world';
import { windUniform } from './materials';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  // 2 crossed tapered curved blades for lush volume from every orbit angle
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const bladeAngles = [0, Math.PI / 3, (Math.PI * 2) / 3];
  const segs = 3;
  const height = 0.66;
  const baseWidth = 0.095;

  bladeAngles.forEach((angle, bIdx) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lean = 0.14 + (bIdx % 2) * 0.08;
    const baseVert = bIdx * (segs + 1) * 2;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * height * (0.9 + (bIdx % 2) * 0.16);
      const w = baseWidth * (1 - t * 0.92);
      const bend = t * t * lean;

      const cx = sin * bend;
      const cz = -cos * bend;
      positions.push(cx - cos * w, y, cz - sin * w);
      positions.push(cx + cos * w, y, cz + sin * w);
      uvs.push(0, t, 1, t);

      if (s < segs) {
        const a = baseVert + s * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const BIOME_PALETTE: Record<string, [string, string]> = {
  utama: ['#5eb555', '#8ad96c'],
  cemara: ['#468f52', '#6cb368'],
  sakura: ['#72c968', '#a3e28a'],
  jurang: ['#9ea34f', '#c7be61'],
  danau: ['#55b867', '#7dd988'],
  senja: ['#d99b38', '#f2bf52'],
  puncak: ['#5ba66a', '#87cc86'],
  batu_apung: ['#6cb382', '#95d6a0'],
  batu_apung_step1: ['#70b886', '#97dbab'],
  batu_apung_step2: ['#70b886', '#97dbab'],
};

export class InstancedGrassField {
  public readonly mesh: THREE.InstancedMesh;
  public readonly count: number;

  constructor(scene: THREE.Scene, world: GameWorld) {
    const geo = createGrassTuftGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.55,
    });

    mat.customProgramCacheKey = () => 'aetheris-instanced-grass-v1';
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
float grassH = max(0.0, position.y);
float instX = instanceMatrix[3][0];
float instZ = instanceMatrix[3][2];
float gust = sin(uWindTime * 1.9 + instX * 0.22 + instZ * 0.17);
float ripple = sin(uWindTime * 3.4 + instX * 0.55 - instZ * 0.42) * 0.35;
float bendAmt = (gust * 0.18 + ripple * 0.09 + 0.05) * grassH * grassH * 1.45;
transformed.x += bendAmt;
transformed.z += bendAmt * 0.55;`
        );
    };

    const raycaster = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const rand = seededRand(2026);

    const transforms: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();
    const colA = new THREE.Color();
    const colB = new THREE.Color();

    for (const isl of world.islands) {
      const targetPerIsland =
        isl.id === 'utama'
          ? 880
          : isl.radius >= 10
            ? 560
            : isl.radius >= 8
              ? 440
              : isl.radius >= 6
                ? 220
                : 80;
      const palette = BIOME_PALETTE[isl.id] ?? BIOME_PALETTE.utama;
      colA.set(palette[0]);
      colB.set(palette[1]);

      for (let i = 0; i < targetPerIsland; i++) {
        const ang = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (isl.radius * 0.88);
        const wx = isl.center.x + Math.cos(ang) * r;
        const wz = isl.center.z + Math.sin(ang) * r;

        // Avoid spawning grass inside key structures/ponds/pads
        if (isl.id === 'utama') {
          if (Math.hypot(wx, wz + 5) < 3.5) continue; // Menara Cahaya
          if (Math.hypot(wx, wz - 6) < 2.6) continue; // Spawn pad
        } else if (isl.id === 'danau') {
          if (Math.hypot(wx + 24, wz - 22) < 5.0) continue; // Pond
          if (Math.abs(wx + 24) < 1.9 && wz > 22) continue; // Runoff channel
        } else if (isl.id === 'puncak') {
          if (Math.abs(wx) < 4.5 && Math.abs(wz + 46) < 2.0) continue; // Ruin gate
        } else if (isl.id === 'jurang') {
          if (Math.hypot(wx - 25, wz - 26) < 4.0) continue; // Elevated stone outcrop
        }

        raycaster.set(new THREE.Vector3(wx, isl.center.y + 4.5, wz), down);
        raycaster.far = 9;
        const hits = raycaster.intersectObjects(world.walkableMeshes, false);
        if (hits.length === 0) continue;

        const wy = hits[0].point.y;
        // Skip very high structures like Ruin Gate lintel
        if (wy > isl.center.y + 1.1) continue;

        const s = 0.72 + rand() * 0.68;
        dummy.position.set(wx, wy - 0.03, wz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(s, s * (0.85 + rand() * 0.45), s);
        dummy.updateMatrix();
        transforms.push(dummy.matrix.clone());

        const c = colA.clone().lerp(colB, rand());
        if (isl.id === 'sakura' && rand() > 0.86) {
          c.set('#ffb8d6'); // scattered blossom tufts
        }
        colors.push(c);
      }
    }

    this.count = transforms.length;
    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;

    for (let i = 0; i < this.count; i++) {
      this.mesh.setMatrixAt(i, transforms[i]);
      this.mesh.setColorAt(i, colors[i]);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    scene.add(this.mesh);
  }
}
