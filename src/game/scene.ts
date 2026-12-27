import * as THREE from 'three';

interface SkyKeyframe {
  hour: number;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ambientIntensity: number;
  nightFactor: number;
}

const SKY_KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0,
    zenith: new THREE.Color('#0b1630'),
    mid: new THREE.Color('#15294d'),
    horizon: new THREE.Color('#274168'),
    fog: new THREE.Color('#1b2e4d'),
    fogDensity: 0.0052,
    sunColor: new THREE.Color('#a6c5ff'),
    sunIntensity: 0.65,
    hemiSky: new THREE.Color('#3b5998'),
    hemiGround: new THREE.Color('#1d2838'),
    hemiIntensity: 0.45,
    ambientIntensity: 0.22,
    nightFactor: 1,
  },
  {
    hour: 4.5,
    zenith: new THREE.Color('#112042'),
    mid: new THREE.Color('#283b66'),
    horizon: new THREE.Color('#4a4c78'),
    fog: new THREE.Color('#2e3c60'),
    fogDensity: 0.005,
    sunColor: new THREE.Color('#b8c7f5'),
    sunIntensity: 0.55,
    hemiSky: new THREE.Color('#5a6799'),
    hemiGround: new THREE.Color('#272b3d'),
    hemiIntensity: 0.48,
    ambientIntensity: 0.22,
    nightFactor: 0.9,
  },
  {
    hour: 6.2,
    zenith: new THREE.Color('#3567a8'),
    mid: new THREE.Color('#e08a7e'),
    horizon: new THREE.Color('#ffd39a'),
    fog: new THREE.Color('#f4c49c'),
    fogDensity: 0.0044,
    sunColor: new THREE.Color('#ffc98a'),
    sunIntensity: 1.55,
    hemiSky: new THREE.Color('#ffe0bd'),
    hemiGround: new THREE.Color('#6c7f68'),
    hemiIntensity: 0.85,
    ambientIntensity: 0.28,
    nightFactor: 0.22,
  },
  {
    hour: 8.5,
    zenith: new THREE.Color('#2c88d9'),
    mid: new THREE.Color('#74c2f2'),
    horizon: new THREE.Color('#daf0fb'),
    fog: new THREE.Color('#cce8f7'),
    fogDensity: 0.0036,
    sunColor: new THREE.Color('#fff4d9'),
    sunIntensity: 2.05,
    hemiSky: new THREE.Color('#bfe8ff'),
    hemiGround: new THREE.Color('#748d6d'),
    hemiIntensity: 1.0,
    ambientIntensity: 0.32,
    nightFactor: 0,
  },
  {
    hour: 12.5,
    zenith: new THREE.Color('#1f78d1'),
    mid: new THREE.Color('#62bcf2'),
    horizon: new THREE.Color('#d2eefc'),
    fog: new THREE.Color('#c7e7f7'),
    fogDensity: 0.0032,
    sunColor: new THREE.Color('#fff8e6'),
    sunIntensity: 2.25,
    hemiSky: new THREE.Color('#c8ecff'),
    hemiGround: new THREE.Color('#7d9a72'),
    hemiIntensity: 1.1,
    ambientIntensity: 0.36,
    nightFactor: 0,
  },
  {
    hour: 16.2,
    zenith: new THREE.Color('#2d77c4'),
    mid: new THREE.Color('#7fb4e0'),
    horizon: new THREE.Color('#fae2c3'),
    fog: new THREE.Color('#ebd9c5'),
    fogDensity: 0.0038,
    sunColor: new THREE.Color('#ffe1ad'),
    sunIntensity: 1.95,
    hemiSky: new THREE.Color('#ffe3bf'),
    hemiGround: new THREE.Color('#7a7d5e'),
    hemiIntensity: 0.92,
    ambientIntensity: 0.3,
    nightFactor: 0.05,
  },
  {
    hour: 18.2,
    zenith: new THREE.Color('#2f4c85'),
    mid: new THREE.Color('#d9716c'),
    horizon: new THREE.Color('#ffbe78'),
    fog: new THREE.Color('#e39c7e'),
    fogDensity: 0.0046,
    sunColor: new THREE.Color('#ff9d5c'),
    sunIntensity: 1.45,
    hemiSky: new THREE.Color('#ffb795'),
    hemiGround: new THREE.Color('#5a4e58'),
    hemiIntensity: 0.72,
    ambientIntensity: 0.26,
    nightFactor: 0.35,
  },
  {
    hour: 20.2,
    zenith: new THREE.Color('#132145'),
    mid: new THREE.Color('#23355f'),
    horizon: new THREE.Color('#423f69'),
    fog: new THREE.Color('#233052'),
    fogDensity: 0.005,
    sunColor: new THREE.Color('#9dbdff'),
    sunIntensity: 0.68,
    hemiSky: new THREE.Color('#415a8e'),
    hemiGround: new THREE.Color('#1e2638'),
    hemiIntensity: 0.48,
    ambientIntensity: 0.22,
    nightFactor: 0.92,
  },
  {
    hour: 24,
    zenith: new THREE.Color('#0b1630'),
    mid: new THREE.Color('#15294d'),
    horizon: new THREE.Color('#274168'),
    fog: new THREE.Color('#1b2e4d'),
    fogDensity: 0.0052,
    sunColor: new THREE.Color('#a6c5ff'),
    sunIntensity: 0.65,
    hemiSky: new THREE.Color('#3b5998'),
    hemiGround: new THREE.Color('#1d2838'),
    hemiIntensity: 0.45,
    ambientIntensity: 0.22,
    nightFactor: 1,
  },
];

export class GameScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly fog: THREE.FogExp2;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly ambientLight: THREE.AmbientLight;

  private readonly skyDome: THREE.Mesh;
  private readonly skyPosAttr: THREE.BufferAttribute;
  private readonly skyColorAttr: THREE.BufferAttribute;
  private readonly sunMesh: THREE.Mesh;
  private readonly sunHalo: THREE.Mesh;
  private readonly moonMesh: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;

  private timeOfDay = 10.5;
  private autoCycle = true;
  private nightFactor = 0;
  private elapsed = 0;

  private readonly tmpZenith = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpFog = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly tmpHemiSky = new THREE.Color();
  private readonly tmpHemiGround = new THREE.Color();
  private readonly tmpVertexColor = new THREE.Color();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#c7e7f7', 0.0034);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.2,
      520
    );
    this.camera.position.set(18, 16, 28);

    // Key sun/moon directional light
    this.keyLight = new THREE.DirectionalLight('#fff8e6', 2.2);
    this.keyLight.position.set(55, 85, 35);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 260;
    const shadowBound = 92;
    this.keyLight.shadow.camera.left = -shadowBound;
    this.keyLight.shadow.camera.right = shadowBound;
    this.keyLight.shadow.camera.top = shadowBound;
    this.keyLight.shadow.camera.bottom = -shadowBound;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.035;
    this.scene.add(this.keyLight);

    this.hemiLight = new THREE.HemisphereLight('#c8ecff', '#7d9a72', 1.05);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#eef7ff', 0.34);
    this.scene.add(this.ambientLight);

    // Dynamic vertex-color sky dome
    const skyGeo = new THREE.SphereGeometry(280, 32, 20);
    this.skyPosAttr = skyGeo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(this.skyPosAttr.count * 3);
    this.skyColorAttr = new THREE.BufferAttribute(colors, 3);
    skyGeo.setAttribute('color', this.skyColorAttr);

    const skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);

    // Sun & soft halo
    const sunGeo = new THREE.IcosahedronGeometry(11, 1);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#fff3c4',
      fog: false,
      depthWrite: false,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.scene.add(this.sunMesh);

    const haloGeo = new THREE.IcosahedronGeometry(17.5, 1);
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#ffd985',
      transparent: true,
      opacity: 0.25,
      fog: false,
      depthWrite: false,
    });
    this.sunHalo = new THREE.Mesh(haloGeo, haloMat);
    this.sunMesh.add(this.sunHalo);

    // Moon
    const moonGeo = new THREE.IcosahedronGeometry(8.2, 1);
    const moonMat = new THREE.MeshBasicMaterial({
      color: '#eef4ff',
      fog: false,
      depthWrite: false,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.scene.add(this.moonMesh);

    // Starfield on upper hemisphere
    const starCount = 380;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.08 + v * 0.92); // upper sky mostly
      const r = 240;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starMaterial = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 2.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMaterial);
    this.scene.add(this.stars);

    this.applySkyState();
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public setTimeOfDay(hours: number): void {
    const wrapped = ((hours % 24) + 24) % 24;
    this.timeOfDay = wrapped;
    this.applySkyState();
  }

  public isAutoCycle(): boolean {
    return this.autoCycle;
  }

  public setAutoCycle(enabled: boolean): void {
    this.autoCycle = enabled;
  }

  public getNightFactor(): number {
    return this.nightFactor;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    if (this.autoCycle) {
      this.timeOfDay = (this.timeOfDay + dt * 0.08) % 24;
      this.applySkyState();
    } else if (this.nightFactor > 0.05) {
      // gentle star twinkle even when clock is paused at night
      this.starMaterial.opacity = Math.max(
        0,
        this.nightFactor * (0.82 + Math.sin(this.elapsed * 2.1) * 0.14)
      );
    }
    this.stars.rotation.y += dt * 0.004;
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public resize(): void {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  private applySkyState(): void {
    const h = this.timeOfDay;
    let prev = SKY_KEYFRAMES[0];
    let next = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];

    for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
      if (h >= SKY_KEYFRAMES[i].hour && h <= SKY_KEYFRAMES[i + 1].hour) {
        prev = SKY_KEYFRAMES[i];
        next = SKY_KEYFRAMES[i + 1];
        break;
      }
    }

    const span = Math.max(next.hour - prev.hour, 0.001);
    const t = THREE.MathUtils.clamp((h - prev.hour) / span, 0, 1);
    const smoothT = t * t * (3 - 2 * t);

    this.tmpZenith.copy(prev.zenith).lerp(next.zenith, smoothT);
    this.tmpMid.copy(prev.mid).lerp(next.mid, smoothT);
    this.tmpHorizon.copy(prev.horizon).lerp(next.horizon, smoothT);
    this.tmpFog.copy(prev.fog).lerp(next.fog, smoothT);
    this.tmpSunColor.copy(prev.sunColor).lerp(next.sunColor, smoothT);
    this.tmpHemiSky.copy(prev.hemiSky).lerp(next.hemiSky, smoothT);
    this.tmpHemiGround.copy(prev.hemiGround).lerp(next.hemiGround, smoothT);

    this.nightFactor = THREE.MathUtils.lerp(prev.nightFactor, next.nightFactor, smoothT);

    // Update sky dome vertex colors
    const pos = this.skyPosAttr;
    const col = this.skyColorAttr;
    for (let i = 0; i < pos.count; i++) {
      const ny = THREE.MathUtils.clamp(pos.getY(i) / 280, -1, 1);
      if (ny >= 0) {
        if (ny < 0.36) {
          this.tmpVertexColor.copy(this.tmpHorizon).lerp(this.tmpMid, ny / 0.36);
        } else {
          this.tmpVertexColor.copy(this.tmpMid).lerp(this.tmpZenith, (ny - 0.36) / 0.64);
        }
      } else {
        // Below horizon blends softly into misty fog tone
        this.tmpVertexColor.copy(this.tmpHorizon).lerp(this.tmpFog, Math.min(-ny * 1.4, 0.9));
      }
      col.setXYZ(i, this.tmpVertexColor.r, this.tmpVertexColor.g, this.tmpVertexColor.b);
    }
    col.needsUpdate = true;

    // Adaptive fog & scene background
    this.fog.color.copy(this.tmpFog);
    this.fog.density = THREE.MathUtils.lerp(prev.fogDensity, next.fogDensity, smoothT);
    this.scene.background = this.tmpFog;

    // Sun & Moon arc (6:00 sunrise, 12:00 zenith, 18:00 sunset)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const orbitRadius = 210;
    const tiltZ = 0.28;
    const sunX = Math.cos(sunAngle) * orbitRadius;
    const sunY = Math.sin(sunAngle) * orbitRadius;
    const sunZ = Math.sin(sunAngle) * orbitRadius * tiltZ - 40;
    this.sunMesh.position.set(sunX, sunY, sunZ);
    this.sunMesh.visible = sunY > -36;

    const sunMat = this.sunMesh.material as THREE.MeshBasicMaterial;
    sunMat.color.copy(this.tmpSunColor).lerp(new THREE.Color('#fff9dc'), 0.45);

    const moonAngle = sunAngle + Math.PI;
    const moonX = Math.cos(moonAngle) * orbitRadius;
    const moonY = Math.sin(moonAngle) * orbitRadius;
    const moonZ = Math.sin(moonAngle) * orbitRadius * tiltZ - 40;
    this.moonMesh.position.set(moonX, moonY, moonZ);
    this.moonMesh.visible = moonY > -36;

    // Key directional light follows active celestial body
    if (sunY >= 2) {
      this.keyLight.position.set(sunX * 0.48, Math.max(sunY * 0.52, 22), sunZ * 0.48);
    } else {
      this.keyLight.position.set(moonX * 0.48, Math.max(moonY * 0.52, 28), moonZ * 0.48);
    }

    this.keyLight.color.copy(this.tmpSunColor);
    this.keyLight.intensity = THREE.MathUtils.lerp(prev.sunIntensity, next.sunIntensity, smoothT);

    this.hemiLight.color.copy(this.tmpHemiSky);
    this.hemiLight.groundColor.copy(this.tmpHemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(prev.hemiIntensity, next.hemiIntensity, smoothT);
    this.ambientLight.intensity = THREE.MathUtils.lerp(
      prev.ambientIntensity,
      next.ambientIntensity,
      smoothT
    );

    // Stars visibility
    this.starMaterial.opacity = Math.max(
      0,
      Math.pow(this.nightFactor, 1.15) * (0.86 + Math.sin(this.elapsed * 2.1) * 0.12)
    );
  }
}
