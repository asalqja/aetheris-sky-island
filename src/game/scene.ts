import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RaymarchedSkySystem, VolumetricLightSystem } from './volumetrics';

export type GraphicsQuality = 'high' | 'medium';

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
  goldenFactor: number;
}

const SKY_KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0,
    zenith: new THREE.Color('#09132b'),
    mid: new THREE.Color('#132548'),
    horizon: new THREE.Color('#243b61'),
    fog: new THREE.Color('#182a47'),
    fogDensity: 0.005,
    sunColor: new THREE.Color('#9fc0ff'),
    sunIntensity: 0.72,
    hemiSky: new THREE.Color('#3b5998'),
    hemiGround: new THREE.Color('#1c2636'),
    hemiIntensity: 0.5,
    ambientIntensity: 0.24,
    nightFactor: 1,
    goldenFactor: 0,
  },
  {
    hour: 4.5,
    zenith: new THREE.Color('#0f1f3f'),
    mid: new THREE.Color('#253761'),
    horizon: new THREE.Color('#474773'),
    fog: new THREE.Color('#2c395c'),
    fogDensity: 0.0048,
    sunColor: new THREE.Color('#b6c5f5'),
    sunIntensity: 0.62,
    hemiSky: new THREE.Color('#5a6799'),
    hemiGround: new THREE.Color('#272b3d'),
    hemiIntensity: 0.52,
    ambientIntensity: 0.24,
    nightFactor: 0.9,
    goldenFactor: 0.1,
  },
  {
    hour: 6.2,
    zenith: new THREE.Color('#3160a3'),
    mid: new THREE.Color('#e38572'),
    horizon: new THREE.Color('#ffd091'),
    fog: new THREE.Color('#f0bc93'),
    fogDensity: 0.004,
    sunColor: new THREE.Color('#ffc478'),
    sunIntensity: 1.75,
    hemiSky: new THREE.Color('#ffe0bd'),
    hemiGround: new THREE.Color('#6c7a64'),
    hemiIntensity: 0.92,
    ambientIntensity: 0.3,
    nightFactor: 0.2,
    goldenFactor: 1.0,
  },
  {
    hour: 8.5,
    zenith: new THREE.Color('#1157a6'),
    mid: new THREE.Color('#3592dc'),
    horizon: new THREE.Color('#a7d7f4'),
    fog: new THREE.Color('#9ed0f0'),
    fogDensity: 0.0021,
    sunColor: new THREE.Color('#fff2d2'),
    sunIntensity: 2.05,
    hemiSky: new THREE.Color('#b5e2ff'),
    hemiGround: new THREE.Color('#6f8768'),
    hemiIntensity: 0.92,
    ambientIntensity: 0.26,
    nightFactor: 0,
    goldenFactor: 0.25,
  },
  {
    hour: 12.5,
    zenith: new THREE.Color('#0e4c92'),
    mid: new THREE.Color('#2e88d4'),
    horizon: new THREE.Color('#9ed2f2'),
    fog: new THREE.Color('#96cbf0'),
    fogDensity: 0.0018,
    sunColor: new THREE.Color('#fff6e0'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#bce6ff'),
    hemiGround: new THREE.Color('#748f6a'),
    hemiIntensity: 0.96,
    ambientIntensity: 0.26,
    nightFactor: 0,
    goldenFactor: 0.04,
  },
  {
    hour: 16.2,
    zenith: new THREE.Color('#2872c0'),
    mid: new THREE.Color('#7cb2de'),
    horizon: new THREE.Color('#f7deb8'),
    fog: new THREE.Color('#e8d3bc'),
    fogDensity: 0.0036,
    sunColor: new THREE.Color('#ffdca3'),
    sunIntensity: 2.1,
    hemiSky: new THREE.Color('#ffe3bf'),
    hemiGround: new THREE.Color('#7a7d5e'),
    hemiIntensity: 0.98,
    ambientIntensity: 0.3,
    nightFactor: 0.05,
    goldenFactor: 0.45,
  },
  {
    hour: 18.1,
    zenith: new THREE.Color('#2a457c'),
    mid: new THREE.Color('#d96863'),
    horizon: new THREE.Color('#ffb76e'),
    fog: new THREE.Color('#e09474'),
    fogDensity: 0.0044,
    sunColor: new THREE.Color('#ff9652'),
    sunIntensity: 1.68,
    hemiSky: new THREE.Color('#ffb795'),
    hemiGround: new THREE.Color('#5a4e58'),
    hemiIntensity: 0.8,
    ambientIntensity: 0.28,
    nightFactor: 0.32,
    goldenFactor: 1.0,
  },
  {
    hour: 20.2,
    zenith: new THREE.Color('#101d3e'),
    mid: new THREE.Color('#20325a'),
    horizon: new THREE.Color('#3e3b66'),
    fog: new THREE.Color('#202c4d'),
    fogDensity: 0.0048,
    sunColor: new THREE.Color('#9abaff'),
    sunIntensity: 0.74,
    hemiSky: new THREE.Color('#415a8e'),
    hemiGround: new THREE.Color('#1e2638'),
    hemiIntensity: 0.52,
    ambientIntensity: 0.24,
    nightFactor: 0.92,
    goldenFactor: 0,
  },
  {
    hour: 24,
    zenith: new THREE.Color('#09132b'),
    mid: new THREE.Color('#132548'),
    horizon: new THREE.Color('#243b61'),
    fog: new THREE.Color('#182a47'),
    fogDensity: 0.005,
    sunColor: new THREE.Color('#9fc0ff'),
    sunIntensity: 0.72,
    hemiSky: new THREE.Color('#3b5998'),
    hemiGround: new THREE.Color('#1c2636'),
    hemiIntensity: 0.5,
    ambientIntensity: 0.24,
    nightFactor: 1,
    goldenFactor: 0,
  },
];

export class GameScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly fog: THREE.FogExp2;

  public readonly skySystem: RaymarchedSkySystem;
  public readonly volumetricLights: VolumetricLightSystem;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly ambientLight: THREE.AmbientLight;

  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envScene: THREE.Scene;
  private readonly envSkyMesh: THREE.Mesh;
  private readonly envGroundMesh: THREE.Mesh;
  private readonly envSunOrb: THREE.Mesh;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private lastBakedHour = -999;

  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private quality: GraphicsQuality = 'high';

  private readonly shadowBound = 62;
  private readonly shadowTexelSize = (62 * 2) / 2048;
  private readonly shadowFocus = new THREE.Vector3(0, 0, 0);

  private readonly sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
  private readonly moonDir = new THREE.Vector3(-0.4, -0.8, -0.3).normalize();

  private timeOfDay = 10.5;
  private autoCycle = true;
  private nightFactor = 0;
  private goldenFactor = 0;
  private elapsed = 0;
  private baseFov = 55;
  private currentFov = 55;

  private readonly tmpZenith = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpFog = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly tmpHemiSky = new THREE.Color();
  private readonly tmpHemiGround = new THREE.Color();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#c5e5f7', 0.0032);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.2,
      580
    );
    this.camera.position.set(18, 16, 28);

    // Key sun/moon directional light with texel-snapped target
    this.keyLight = new THREE.DirectionalLight('#fff8e6', 2.35);
    this.keyLight.position.set(45, 75, 30);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 230;
    this.keyLight.shadow.camera.left = -this.shadowBound;
    this.keyLight.shadow.camera.right = this.shadowBound;
    this.keyLight.shadow.camera.top = this.shadowBound;
    this.keyLight.shadow.camera.bottom = -this.shadowBound;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.032;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight('#c8ecff', '#7d9a72', 1.08);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#eef7ff', 0.32);
    this.scene.add(this.ambientLight);

    // Raymarched Sky Dome & Volumetric God Rays
    this.skySystem = new RaymarchedSkySystem(this.scene);
    this.volumetricLights = new VolumetricLightSystem(this.scene);

    // Dedicated compact scene for dynamic Image-Based Lighting (PMREM)
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.envScene = new THREE.Scene();

    this.envSkyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#7cc4f5', side: THREE.BackSide })
    );
    this.envScene.add(this.envSkyMesh);

    this.envGroundMesh = new THREE.Mesh(
      new THREE.SphereGeometry(18, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#5c7556', side: THREE.BackSide })
    );
    this.envScene.add(this.envGroundMesh);

    this.envSunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#fff6da' })
    );
    this.envScene.add(this.envSunOrb);

    // Post-processing composer with selective bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.22,
      0.48,
      0.94
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.applySkyState(true);
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
    this.skySystem.setQuality(q);
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public setTimeOfDay(hours: number): void {
    const wrapped = ((hours % 24) + 24) % 24;
    this.timeOfDay = wrapped;
    this.applySkyState(false);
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

  public setFovBoost(extraDeg: number, dt: number): void {
    const target = this.baseFov + extraDeg;
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, target, 1 - Math.exp(-8 * dt));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.04) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public updateShadowFocus(targetPos: THREE.Vector3): void {
    const snap = (v: number) => Math.round(v / this.shadowTexelSize) * this.shadowTexelSize;
    this.shadowFocus.set(snap(targetPos.x), snap(targetPos.y), snap(targetPos.z));

    const activeDir = this.sunDir.y >= 0.02 ? this.sunDir : this.moonDir;
    this.keyLight.target.position.copy(this.shadowFocus);
    this.keyLight.position
      .copy(this.shadowFocus)
      .addScaledVector(activeDir, 108);
    this.keyLight.position.y = Math.max(this.keyLight.position.y, this.shadowFocus.y + 24);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    if (this.autoCycle) {
      this.timeOfDay = (this.timeOfDay + dt * 0.08) % 24;
      this.applySkyState(false);
    } else {
      const activeDir = this.sunDir.y >= 0.02 ? this.sunDir : this.moonDir;
      this.skySystem.update(this.elapsed, {
        zenith: this.tmpZenith,
        mid: this.tmpMid,
        horizon: this.tmpHorizon,
        fog: this.tmpFog,
        sunColor: this.tmpSunColor,
        sunDir: this.sunDir,
        moonDir: this.moonDir,
        nightFactor: this.nightFactor,
        goldenFactor: this.goldenFactor,
      });
      this.volumetricLights.update(
        this.elapsed,
        activeDir,
        this.nightFactor,
        this.goldenFactor,
        this.tmpSunColor
      );
    }
  }

  public render(): void {
    if (this.quality === 'high') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public captureScreenshotDataUrl(): string {
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  public resize(): void {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
  }

  private bakeEnvironment(): void {
    const skyMat = this.envSkyMesh.material as THREE.MeshBasicMaterial;
    skyMat.color.copy(this.tmpMid).lerp(this.tmpHorizon, 0.35);

    const gndMat = this.envGroundMesh.material as THREE.MeshBasicMaterial;
    gndMat.color.copy(this.tmpHemiGround);

    const sunOrbMat = this.envSunOrb.material as THREE.MeshBasicMaterial;
    const activeDir = this.sunDir.y >= 0.02 ? this.sunDir : this.moonDir;
    this.envSunOrb.position.copy(activeDir).multiplyScalar(14);
    sunOrbMat.color.copy(this.tmpSunColor).multiplyScalar(this.nightFactor > 0.7 ? 1.1 : 2.1);

    const nextRT = this.pmrem.fromScene(this.envScene, 0.04);
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
    }
    this.envRenderTarget = nextRT;
    this.scene.environment = nextRT.texture;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.92, 0.36, this.nightFactor);
    this.lastBakedHour = this.timeOfDay;
  }

  private applySkyState(forceBake: boolean): void {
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
    this.goldenFactor = THREE.MathUtils.lerp(prev.goldenFactor, next.goldenFactor, smoothT);

    // Sun & Moon arc (6:00 sunrise, 12:00 zenith, 18:00 sunset)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const tiltZ = 0.28;
    this.sunDir.set(
      Math.cos(sunAngle),
      Math.sin(sunAngle),
      Math.sin(sunAngle) * tiltZ - 0.18
    ).normalize();
    this.moonDir.copy(this.sunDir).negate();

    // Update Raymarched Sky & Volumetric God Rays
    this.skySystem.update(this.elapsed, {
      zenith: this.tmpZenith,
      mid: this.tmpMid,
      horizon: this.tmpHorizon,
      fog: this.tmpFog,
      sunColor: this.tmpSunColor,
      sunDir: this.sunDir,
      moonDir: this.moonDir,
      nightFactor: this.nightFactor,
      goldenFactor: this.goldenFactor,
    });

    const activeDir = this.sunDir.y >= 0.02 ? this.sunDir : this.moonDir;
    this.volumetricLights.update(
      this.elapsed,
      activeDir,
      this.nightFactor,
      this.goldenFactor,
      this.tmpSunColor
    );

    // Adaptive fog
    this.fog.color.copy(this.tmpFog);
    this.fog.density = THREE.MathUtils.lerp(prev.fogDensity, next.fogDensity, smoothT);
    this.scene.background = this.tmpFog;

    // Light colors & intensities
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

    this.updateShadowFocus(this.shadowFocus);

    // Re-bake dynamic IBL every ~0.45 hour change
    if (forceBake || Math.abs(this.timeOfDay - this.lastBakedHour) >= 0.45) {
      this.bakeEnvironment();
    } else {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.92, 0.36, this.nightFactor);
    }
  }
}
