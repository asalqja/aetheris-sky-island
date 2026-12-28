import * as THREE from 'three';

export interface GhostSample {
  t: number; // seconds
  x: number;
  y: number;
  z: number;
  yaw: number;
  g: boolean; // gliding
}

export class SpeedrunGhost {
  public readonly group = new THREE.Group();
  private readonly gliderMesh: THREE.Group;
  private recording: GhostSample[] = [];
  private playback: GhostSample[] = [];
  private lastSampleTime = -1;
  private enabled = true;

  constructor(scene: THREE.Scene) {
    const holoMat = new THREE.MeshBasicMaterial({
      color: '#63f5ee',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wingMat = new THREE.MeshBasicMaterial({
      color: '#ffe58a',
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.15, 7), holoMat);
    body.position.y = 0.92;
    this.group.add(body);

    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), holoMat);
    head.position.y = 1.62;
    this.group.add(head);

    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.65, 0.08, 9), wingMat);
    hat.position.y = 1.84;
    this.group.add(hat);

    this.gliderMesh = new THREE.Group();
    this.gliderMesh.position.y = 2.38;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.06, 1.1), wingMat);
    this.gliderMesh.add(wings);
    this.group.add(this.gliderMesh);

    this.group.visible = false;
    scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.group.visible = false;
  }

  public startRecording(): void {
    this.recording = [];
    this.lastSampleTime = -1;
  }

  public recordSample(timeSec: number, pos: THREE.Vector3, yaw: number, gliding: boolean): void {
    if (this.recording.length >= 2400) return; // cap at ~10 mins @ 4Hz
    if (this.lastSampleTime < 0 || timeSec - this.lastSampleTime >= 0.25) {
      this.lastSampleTime = timeSec;
      this.recording.push({
        t: Math.round(timeSec * 100) / 100,
        x: Math.round(pos.x * 100) / 100,
        y: Math.round(pos.y * 100) / 100,
        z: Math.round(pos.z * 100) / 100,
        yaw: Math.round(yaw * 100) / 100,
        g: gliding,
      });
    }
  }

  public finishRecording(): GhostSample[] {
    return this.recording.slice();
  }

  public loadPlayback(samples: GhostSample[]): void {
    this.playback = Array.isArray(samples) ? samples.slice() : [];
    if (this.playback.length < 2) {
      this.group.visible = false;
    }
  }

  public hasPlayback(): boolean {
    return this.playback.length >= 2;
  }

  public updatePlayback(timeSec: number): void {
    if (!this.enabled || this.playback.length < 2) {
      this.group.visible = false;
      return;
    }

    const last = this.playback[this.playback.length - 1];
    if (timeSec < 0 || timeSec > last.t) {
      this.group.visible = false;
      return;
    }

    let idx = 0;
    for (let i = 0; i < this.playback.length - 1; i++) {
      if (this.playback[i + 1].t >= timeSec) {
        idx = i;
        break;
      }
    }

    const a = this.playback[idx];
    const b = this.playback[idx + 1] ?? a;
    const span = Math.max(b.t - a.t, 0.001);
    const f = THREE.MathUtils.clamp((timeSec - a.t) / span, 0, 1);

    this.group.visible = true;
    this.group.position.set(
      THREE.MathUtils.lerp(a.x, b.x, f),
      THREE.MathUtils.lerp(a.y, b.y, f),
      THREE.MathUtils.lerp(a.z, b.z, f)
    );
    const yawDiff = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    this.group.rotation.y = a.yaw + yawDiff * f;
    this.gliderMesh.visible = a.g || b.g;
  }
}
