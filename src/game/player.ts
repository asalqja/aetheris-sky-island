import * as THREE from 'three';
import { InputManager } from './input';
import { SpeedRing, UpdraftZone } from './world';
import {
  addAnimeOutline,
  createAnimeCharacterMaterial,
  createGoldMaterial,
} from './materials';

export type ElementType = 'anemo' | 'pyro' | 'hydro';
export type CharacterId = 'kael' | 'lyra' | 'sora';
export type GliderThemeId = 'classic' | 'sakura' | 'sunset' | 'night';

export interface CharacterSpec {
  id: CharacterId;
  name: string;
  title: string;
  element: ElementType;
  elementColor: string;
  coat: string;
  trim: string;
  hair: string;
  wing: string;
  wingTip: string;
  blade: string;
  skillName: string;
  burstName: string;
}

export const PARTY_CHARACTERS: Record<CharacterId, CharacterSpec> = {
  kael: {
    id: 'kael',
    name: 'Kael',
    title: 'Pengelana Angin',
    element: 'anemo',
    elementColor: '#36d6b4',
    coat: '#257c7f',
    trim: '#f5efe2',
    hair: '#323a4f',
    wing: '#eefcf9',
    wingTip: '#36d6b4',
    blade: '#7af5e2',
    skillName: 'Gale Vortex',
    burstName: 'Tempest Eye',
  },
  lyra: {
    id: 'lyra',
    name: 'Lyra',
    title: 'Penjaga Bara',
    element: 'pyro',
    elementColor: '#ff6b4a',
    coat: '#b83232',
    trim: '#ffe8d6',
    hair: '#a84f26',
    wing: '#fff4ec',
    wingTip: '#ff6b4a',
    blade: '#ff9466',
    skillName: 'Blazing Crescent',
    burstName: 'Dawn Phoenix',
  },
  sora: {
    id: 'sora',
    name: 'Sora',
    title: 'Penyanyi Samudra',
    element: 'hydro',
    elementColor: '#38bdf8',
    coat: '#20559c',
    trim: '#e6f5ff',
    hair: '#1e3a6e',
    wing: '#f0f8ff',
    wingTip: '#38bdf8',
    blade: '#7dd3fc',
    skillName: 'Tidal Blossom',
    burstName: 'Celestial Cascade',
  },
};

export const PARTY_ORDER: CharacterId[] = ['kael', 'lyra', 'sora'];

export interface GliderThemePalette {
  id: GliderThemeId;
  label: string;
  tunic: string;
  scarf: string;
  cape: string;
  wing: string;
  stripe: string;
}

export const GLIDER_THEMES: Record<GliderThemeId, GliderThemePalette> = {
  classic: {
    id: 'classic',
    label: 'Klasik',
    tunic: '#2a8c8a',
    scarf: '#e88a4a',
    cape: '#e07a5f',
    wing: '#fff4de',
    stripe: '#36d6b4',
  },
  sakura: {
    id: 'sakura',
    label: 'Sakura',
    tunic: '#d96b98',
    scarf: '#ffe1ed',
    cape: '#ff9ec7',
    wing: '#fff5fa',
    stripe: '#f06292',
  },
  sunset: {
    id: 'sunset',
    label: 'Senja',
    tunic: '#c85a3a',
    scarf: '#ffd166',
    cape: '#f08a4b',
    wing: '#fff1d6',
    stripe: '#ff6b4a',
  },
  night: {
    id: 'night',
    label: 'Awan Malam',
    tunic: '#2b4370',
    scarf: '#63f2e8',
    cape: '#3b5998',
    wing: '#dbeafe',
    stripe: '#38bdf8',
  },
};

export interface PlayerCallbacks {
  onJump?: (pos: THREE.Vector3) => void;
  onLand?: (pos: THREE.Vector3, impactSpeed: number) => void;
  onGliderToggle?: (open: boolean) => void;
  onSpeedRing?: (ringPos: THREE.Vector3) => void;
  onRespawn?: (reason: 'fall' | 'manual') => void;
  onClimbStep?: () => void;
  onDamaged?: (hp: number, maxHp: number) => void;
}

const SPAWN_POS = new THREE.Vector3(0, 1.0, 6);
const GRAVITY = -24;
const JUMP_VELOCITY = 10.8;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.1;
const RESPAWN_Y = -36;

export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3().copy(SPAWN_POS);
  public readonly velocity = new THREE.Vector3();

  public isGrounded = true;
  public isGliding = false;
  public isClimbing = false;
  public isInUpdraft = false;
  public horizontalSpeed = 0;

  // Stamina & HP
  public stamina = 100;
  public maxStamina = 100;
  public staminaDepleted = false;
  public hp = 100;
  public maxHp = 100;
  public activeCharacter: CharacterId = 'kael';

  private staminaRegenDelay = 0;
  private dashTimer = 0;
  private wasSprintHeld = false;
  private climbStepTimer = 0;
  private hurtFlashTimer = 0;
  private attackSwingTimer = 0;
  private attackComboDir = 1;

  private readonly bodyTiltGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly weaponPivot = new THREE.Group();
  private readonly capeSegments: THREE.Group[] = [];
  private readonly gliderGroup = new THREE.Group();
  private readonly ponytailGroup = new THREE.Group();
  private readonly visionOrbMat!: THREE.MeshStandardMaterial;

  private readonly leftWingTipAnchor = new THREE.Object3D();
  private readonly rightWingTipAnchor = new THREE.Object3D();

  private coatMat!: THREE.MeshStandardMaterial;
  private trimMat!: THREE.MeshStandardMaterial;
  private hairMat!: THREE.MeshStandardMaterial;
  private capeMat!: THREE.MeshStandardMaterial;
  private wingBaseMat!: THREE.MeshStandardMaterial;
  private wingTipMat!: THREE.MeshStandardMaterial;
  private bladeMat!: THREE.MeshStandardMaterial;
  private gliderThemeOverride: GliderThemeId | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly downVec = new THREE.Vector3(0, -1, 0);
  private readonly rayOrigin = new THREE.Vector3();
  private readonly climbRayDir = new THREE.Vector3();
  private readonly climbNormal = new THREE.Vector3(0, 0, 1);
  private readonly footOffsets = [
    [0, 0],
    [0.32, 0],
    [-0.32, 0],
    [0, 0.32],
    [0, -0.32],
  ];

  private readonly camTarget = new THREE.Vector3(0, 2.2, 6);
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();

  private facingYaw = Math.PI;
  private bankAngle = 0;
  private divePitch = 0;
  private gliderOpenFactor = 0;
  private walkCycle = 0;
  private coyoteTimer = COYOTE_TIME;
  private jumpBufferTimer = 0;
  private airTime = 0;
  private boostTimer = 0;
  private elapsed = 0;
  private callbacks: PlayerCallbacks;

  constructor(scene: THREE.Scene, callbacks: PlayerCallbacks = {}) {
    this.callbacks = callbacks;
    this.visionOrbMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#36d6b4',
      emissiveIntensity: 1.9,
      roughness: 0.15,
    });
    this.buildCharacterMesh();
    this.setCharacter('kael');
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    scene.add(this.group);
  }

  public setCallbacks(callbacks: PlayerCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public setMaxStamina(max: number): void {
    const clamped = Math.max(100, Math.min(200, Math.round(max)));
    const delta = Math.max(0, clamped - this.maxStamina);
    this.maxStamina = clamped;
    this.stamina = Math.min(this.maxStamina, this.stamina + delta + 40);
  }

  public setCharacter(id: CharacterId): void {
    this.activeCharacter = id;
    const spec = PARTY_CHARACTERS[id] ?? PARTY_CHARACTERS.kael;
    this.coatMat.color.set(spec.coat);
    this.trimMat.color.set(spec.trim);
    this.hairMat.color.set(spec.hair);
    this.capeMat.color.set(spec.coat).offsetHSL(0, 0.08, -0.04);
    this.visionOrbMat.emissive.set(spec.elementColor);
    this.bladeMat.emissive.set(spec.elementColor);
    this.bladeMat.color.set(spec.blade);
    this.ponytailGroup.visible = id === 'lyra' || id === 'sora';

    if (this.gliderThemeOverride) {
      this.applyGliderThemeColors(this.gliderThemeOverride);
    } else {
      this.wingBaseMat.color.set(spec.wing);
      this.wingTipMat.color.set(spec.wingTip);
    }
  }

  public setTheme(themeId: GliderThemeId): void {
    this.gliderThemeOverride = themeId;
    this.applyGliderThemeColors(themeId);
  }

  private applyGliderThemeColors(themeId: GliderThemeId): void {
    const p = GLIDER_THEMES[themeId] ?? GLIDER_THEMES.classic;
    this.wingBaseMat.color.set(p.wing);
    this.wingTipMat.color.set(p.stripe);
    this.capeMat.color.set(p.cape);
  }

  public triggerAttackSwing(comboStep: number): void {
    this.attackSwingTimer = 0.28;
    this.attackComboDir = comboStep % 2 === 0 ? 1 : -1;
  }

  public takeDamage(amount: number): void {
    if (this.hurtFlashTimer > 0) return;
    this.hp = Math.max(0, Math.round(this.hp - amount));
    this.hurtFlashTimer = 0.45;
    this.callbacks.onDamaged?.(this.hp, this.maxHp);
    if (this.hp <= 0) {
      this.hp = this.maxHp;
      this.respawn('manual');
    }
  }

  public heal(amount: number): void {
    this.hp = Math.min(this.maxHp, Math.round(this.hp + amount));
  }

  public teleportTo(target: THREE.Vector3): void {
    this.position.set(target.x, target.y + 0.85, target.z);
    this.velocity.set(0, 0, 0);
    this.isGrounded = false;
    this.isClimbing = false;
    this.setGliding(false, false);
    this.boostTimer = 0;
    this.stamina = this.maxStamina;
    this.group.position.copy(this.position);
  }

  public getFacingYaw(): number {
    return this.facingYaw;
  }

  public getBoostFactor(): number {
    return Math.min(1, this.boostTimer / 1.4);
  }

  public getWingtipPositions(leftOut: THREE.Vector3, rightOut: THREE.Vector3): boolean {
    if (!this.isGliding || this.gliderOpenFactor < 0.25) return false;
    this.group.updateMatrixWorld(true);
    this.leftWingTipAnchor.getWorldPosition(leftOut);
    this.rightWingTipAnchor.getWorldPosition(rightOut);
    return true;
  }

  public projectStaminaAnchor(camera: THREE.PerspectiveCamera): { x: number; y: number; visible: boolean } {
    this.projVec.set(this.position.x, this.position.y + 1.5, this.position.z);
    this.projVec.project(camera);
    const visible = this.projVec.z >= -1 && this.projVec.z <= 1;
    const x = (this.projVec.x * 0.5 + 0.5) * window.innerWidth + 46;
    const y = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight - 10;
    return { x, y, visible };
  }

  private buildCharacterMesh(): void {
    this.group.add(this.bodyTiltGroup);

    this.coatMat = createAnimeCharacterMaterial('#257c7f', '#fff6df');
    this.trimMat = createAnimeCharacterMaterial('#f5efe2', '#fff9ed');
    this.hairMat = createAnimeCharacterMaterial('#323a4f', '#dbeafe');
    this.capeMat = createAnimeCharacterMaterial('#206b6e', '#fff6df', THREE.DoubleSide);
    this.wingBaseMat = createAnimeCharacterMaterial('#eefcf9', '#ffffff', THREE.DoubleSide);
    this.wingTipMat = createAnimeCharacterMaterial('#36d6b4', '#e0fffa', THREE.DoubleSide);
    this.bladeMat = new THREE.MeshStandardMaterial({
      color: '#7af5e2',
      emissive: '#36d6b4',
      emissiveIntensity: 0.75,
      roughness: 0.16,
      metalness: 0.6,
    });
    const skinMat = createAnimeCharacterMaterial('#fae0c8', '#fff4e8');
    const bootMat = createAnimeCharacterMaterial('#4a352b', '#d9c5b2');
    const goldMat = createGoldMaterial();

    // Boots / Legs
    const legGeo = new THREE.BoxGeometry(0.22, 0.56, 0.22);
    const leftLeg = new THREE.Mesh(legGeo, bootMat);
    leftLeg.position.y = -0.28;
    leftLeg.castShadow = true;
    addAnimeOutline(leftLeg, 1.08);
    this.leftLegPivot.position.set(-0.16, 0.56, 0);
    this.leftLegPivot.add(leftLeg);
    this.bodyTiltGroup.add(this.leftLegPivot);

    const rightLeg = new THREE.Mesh(legGeo, bootMat);
    rightLeg.position.y = -0.28;
    rightLeg.castShadow = true;
    addAnimeOutline(rightLeg, 1.08);
    this.rightLegPivot.position.set(0.16, 0.56, 0);
    this.rightLegPivot.add(rightLeg);
    this.bodyTiltGroup.add(this.rightLegPivot);

    // Coat / Tunic Torso with flared anime skirt
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.86, 10), this.coatMat);
    torso.position.y = 0.94;
    torso.castShadow = true;
    torso.receiveShadow = true;
    addAnimeOutline(torso, 1.06);
    this.bodyTiltGroup.add(torso);

    const skirtTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.47, 0.12, 10), this.trimMat);
    skirtTrim.position.y = 0.56;
    this.bodyTiltGroup.add(skirtTrim);

    // Sash & gold buckle
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.37, 0.1, 10), bootMat);
    belt.position.y = 0.77;
    this.bodyTiltGroup.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), goldMat);
    buckle.position.set(0, 0.77, 0.35);
    this.bodyTiltGroup.add(buckle);

    // Glowing Elemental Vision orb on back/waist
    const visionRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 14), goldMat);
    visionRing.position.set(0, 0.88, -0.4);
    this.bodyTiltGroup.add(visionRing);

    const visionOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.visionOrbMat);
    visionOrb.position.set(0, 0.88, -0.4);
    this.bodyTiltGroup.add(visionOrb);

    // Shoulder collar mantle
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 12), this.trimMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.34;
    this.bodyTiltGroup.add(collar);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.16, 0.5, 0.16);
    const leftArm = new THREE.Mesh(armGeo, this.trimMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    addAnimeOutline(leftArm, 1.09);
    this.leftArmPivot.position.set(-0.38, 1.24, 0);
    this.leftArmPivot.add(leftArm);
    this.bodyTiltGroup.add(this.leftArmPivot);

    const rightArm = new THREE.Mesh(armGeo, this.trimMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    addAnimeOutline(rightArm, 1.09);
    this.rightArmPivot.position.set(0.38, 1.24, 0);
    this.rightArmPivot.add(rightArm);

    // Melee elemental blade in right hand
    this.weaponPivot.position.set(0.06, -0.44, 0.16);
    this.weaponPivot.rotation.set(Math.PI / 2 - 0.25, 0, 0);
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.34, 6), bootMat);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.08), goldMat);
    guard.position.y = 0.16;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.15, 0.03), this.bladeMat);
    blade.position.y = 0.76;
    const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 4), this.bladeMat);
    bladeTip.position.y = 1.44;
    bladeTip.rotation.y = Math.PI / 4;
    this.weaponPivot.add(hilt, guard, blade, bladeTip);
    this.rightArmPivot.add(this.weaponPivot);
    this.bodyTiltGroup.add(this.rightArmPivot);

    // Anime Head & expressive eyes
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 12), skinMat);
    head.position.y = 1.62;
    head.castShadow = true;
    addAnimeOutline(head, 1.05);
    this.bodyTiltGroup.add(head);

    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const pupilMat = new THREE.MeshBasicMaterial({ color: '#1b2438' });
    for (const side of [-1, 1]) {
      const ew = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.04), eyeWhiteMat);
      ew.position.set(side * 0.115, 1.61, 0.275);
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.085, 0.045), pupilMat);
      ep.position.set(side * 0.115, 1.605, 0.282);
      this.bodyTiltGroup.add(ew, ep);
    }

    // Layered anime hair cap + spiky front bangs + rear ponytail
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.335, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      this.hairMat
    );
    hairCap.position.set(0, 1.65, -0.02);
    hairCap.rotation.x = -0.18;
    addAnimeOutline(hairCap, 1.06);
    this.bodyTiltGroup.add(hairCap);

    // Front bangs
    for (let i = -2; i <= 2; i++) {
      const bang = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 5), this.hairMat);
      bang.position.set(i * 0.095, 1.77, 0.27 - Math.abs(i) * 0.03);
      bang.rotation.x = Math.PI - 0.32;
      bang.rotation.z = -i * 0.14;
      this.bodyTiltGroup.add(bang);
    }

    // Top ahoge / hair crest
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 5), this.hairMat);
    crest.position.set(0.03, 2.02, 0.04);
    crest.rotation.z = -0.35;
    this.bodyTiltGroup.add(crest);

    // Rear ponytail (visible on Lyra & Sora)
    this.ponytailGroup.position.set(0, 1.62, -0.32);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.66, 6), this.hairMat);
    tail.position.set(0, -0.22, -0.18);
    tail.rotation.x = -2.45;
    addAnimeOutline(tail, 1.07);
    this.ponytailGroup.add(tail);
    this.bodyTiltGroup.add(this.ponytailGroup);

    // 3-segment flowing coat cape
    let parentObj: THREE.Object3D = this.bodyTiltGroup;
    for (let i = 0; i < 3; i++) {
      const segPivot = new THREE.Group();
      segPivot.position.set(0, i === 0 ? 1.32 : -0.34, i === 0 ? -0.26 : 0);
      const width = 0.56 + i * 0.14;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.36, 0.035), this.capeMat);
      seg.position.y = -0.18;
      seg.castShadow = true;
      segPivot.add(seg);
      parentObj.add(segPivot);
      this.capeSegments.push(segPivot);
      parentObj = segPivot;
    }

    // Layered 3-feather Genshin Wind Glider
    this.gliderGroup.position.set(0, 2.15, -0.18);
    this.gliderGroup.scale.set(0.01, 0.01, 0.01);
    this.gliderGroup.visible = false;

    const crestHub = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), goldMat);
    crestHub.scale.set(1.2, 0.45, 1.6);
    this.gliderGroup.add(crestHub);

    for (const side of [-1, 1]) {
      const wingRoot = new THREE.Group();
      // 3 fanned overlapping feather panels per side
      const feathers = [
        { len: 2.35, w: 0.65, zOff: 0.18, yOff: 0.14, rotY: -0.12, mat: this.wingBaseMat },
        { len: 2.05, w: 0.58, zOff: -0.14, yOff: 0.06, rotY: -0.32, mat: this.wingTipMat },
        { len: 1.55, w: 0.5, zOff: -0.42, yOff: -0.02, rotY: -0.55, mat: this.wingBaseMat },
      ];
      for (const f of feathers) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(f.len, 0.045, f.w), f.mat);
        panel.position.set(side * (f.len * 0.5 + 0.15), f.yOff, f.zOff);
        panel.rotation.y = side * f.rotY;
        panel.rotation.z = side * 0.12;
        panel.castShadow = true;
        wingRoot.add(panel);
      }
      // Gold leading-edge trim bar
      const edge = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.06, 0.09), goldMat);
      edge.position.set(side * 1.32, 0.16, 0.44);
      edge.rotation.y = side * -0.12;
      edge.rotation.z = side * 0.12;
      wingRoot.add(edge);

      this.gliderGroup.add(wingRoot);
    }

    this.leftWingTipAnchor.position.set(-2.45, 0.25, -0.05);
    this.rightWingTipAnchor.position.set(2.45, 0.25, -0.05);
    this.gliderGroup.add(this.leftWingTipAnchor, this.rightWingTipAnchor);

    this.bodyTiltGroup.add(this.gliderGroup);
  }

  public getForwardDirection(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw)).normalize();
  }

  public respawn(reason: 'fall' | 'manual' = 'manual'): void {
    this.position.copy(SPAWN_POS);
    this.velocity.set(0, 0, 0);
    this.isGrounded = false;
    this.isClimbing = false;
    this.setGliding(false, false);
    this.isInUpdraft = false;
    this.boostTimer = 0;
    this.stamina = this.maxStamina;
    this.staminaDepleted = false;
    this.coyoteTimer = COYOTE_TIME;
    this.airTime = 0;
    this.facingYaw = Math.PI;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    this.callbacks.onRespawn?.(reason);
  }

  private setGliding(next: boolean, notify = true): void {
    if (this.isGliding === next) return;
    this.isGliding = next;
    if (notify) {
      this.callbacks.onGliderToggle?.(next);
    }
  }

  private consumeStamina(amount: number): void {
    this.stamina = Math.max(0, this.stamina - amount);
    this.staminaRegenDelay = 0.6;
    if (this.stamina <= 0.1) {
      this.staminaDepleted = true;
    }
  }

  public update(
    dt: number,
    input: InputManager,
    walkableMeshes: THREE.Object3D[],
    updrafts: UpdraftZone[],
    speedRings: SpeedRing[] = [],
    climbableMeshes: THREE.Object3D[] = []
  ): void {
    this.elapsed += dt;
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - dt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    if (this.attackSwingTimer > 0) this.attackSwingTimer = Math.max(0, this.attackSwingTimer - dt);

    input.updateMoveVector();

    const wasGrounded = this.isGrounded;
    if (input.jumpJustPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    // Camera-relative horizontal desired direction
    const forwardX = -Math.sin(input.cameraYaw);
    const forwardZ = -Math.cos(input.cameraYaw);
    const rightX = Math.cos(input.cameraYaw);
    const rightZ = -Math.sin(input.cameraYaw);

    let desiredDirX = rightX * input.moveVec.x + forwardX * input.moveVec.y;
    let desiredDirZ = rightZ * input.moveVec.x + forwardZ * input.moveVec.y;
    const inputLen = Math.hypot(desiredDirX, desiredDirZ);
    if (inputLen > 0.001) {
      desiredDirX /= inputLen;
      desiredDirZ /= inputLen;
    }

    // Regenerate stamina when not draining
    if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
    } else if (!this.isGliding && !this.isClimbing) {
      this.stamina = Math.min(this.maxStamina, this.stamina + 34 * dt);
      if (this.staminaDepleted && this.stamina >= 20) {
        this.staminaDepleted = false;
      }
    }

    // Check forward wall for Climbing
    let wallHit: THREE.Intersection | null = null;
    if (climbableMeshes.length > 0 && !this.staminaDepleted) {
      const checkDirX = inputLen > 0.2 ? desiredDirX : Math.sin(this.facingYaw);
      const checkDirZ = inputLen > 0.2 ? desiredDirZ : Math.cos(this.facingYaw);
      this.climbRayDir.set(checkDirX, 0, checkDirZ).normalize();
      this.rayOrigin.set(this.position.x, this.position.y + 0.95, this.position.z);
      this.raycaster.set(this.rayOrigin, this.climbRayDir);
      this.raycaster.near = 0.05;
      this.raycaster.far = 0.88;
      const hits = this.raycaster.intersectObjects(climbableMeshes, false);
      if (hits.length > 0 && hits[0].face) {
        const n = hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld);
        if (Math.abs(n.y) < 0.45) {
          wallHit = hits[0];
          this.climbNormal.set(n.x, 0, n.z).normalize();
        }
      }
    }

    // Enter / maintain Climbing state
    if (!this.isClimbing && wallHit && input.moveVec.y > 0.35 && this.stamina > 6) {
      this.isClimbing = true;
      this.isGrounded = false;
      this.setGliding(false, false);
      this.velocity.set(0, 0, 0);
    }

    if (this.isClimbing) {
      if (this.stamina <= 0.2 || (input.moveVec.y < -0.5 && input.jumpJustPressed)) {
        this.isClimbing = false;
        this.velocity.y = -2;
      } else if (!wallHit) {
        // Reached top of wall -> smooth ledge vault!
        this.isClimbing = false;
        this.position.y += 0.95;
        this.position.x -= this.climbNormal.x * 0.72;
        this.position.z -= this.climbNormal.z * 0.72;
        this.velocity.set(0, 3.8, 0);
      } else {
        // Face into wall
        this.facingYaw = Math.atan2(-this.climbNormal.x, -this.climbNormal.z);

        const wallRightX = this.climbNormal.z;
        const wallRightZ = -this.climbNormal.x;
        const climbSpeed = 4.2;

        if (input.jumpJustPressed && this.stamina > 12) {
          this.consumeStamina(18);
          this.position.y += 2.35;
          this.callbacks.onClimbStep?.();
        }

        const moving = Math.hypot(input.moveVec.x, input.moveVec.y) > 0.1;
        if (moving) {
          this.consumeStamina(14 * dt);
          this.position.y += input.moveVec.y * climbSpeed * dt;
          this.position.x += wallRightX * input.moveVec.x * climbSpeed * 0.75 * dt;
          this.position.z += wallRightZ * input.moveVec.x * climbSpeed * 0.75 * dt;
          this.climbStepTimer += dt;
          if (this.climbStepTimer >= 0.38) {
            this.climbStepTimer = 0;
            this.callbacks.onClimbStep?.();
          }
        }

        // Stick flush against wall surface
        this.position.x = wallHit.point.x + this.climbNormal.x * 0.42;
        this.position.z = wallHit.point.z + this.climbNormal.z * 0.42;
        this.horizontalSpeed = moving ? climbSpeed : 0;

        this.group.position.copy(this.position);
        this.group.rotation.y = this.facingYaw;
        this.bodyTiltGroup.rotation.set(0.05, 0, 0);
        this.animateCharacter(dt);
        this.wasSprintHeld = input.sprintHeld;
        return;
      }
    }

    // Standard Ground / Air / Glide movement
    if (this.isGrounded) {
      this.coyoteTimer = COYOTE_TIME;
      this.airTime = 0;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.airTime += dt;
    }

    // Dash burst on fresh Shift press on ground
    const canSprint = input.sprintHeld && !this.staminaDepleted && this.stamina > 1;
    if (canSprint && !this.wasSprintHeld && this.isGrounded && inputLen > 0.1) {
      this.dashTimer = 0.22;
      this.consumeStamina(12);
    }
    this.wasSprintHeld = input.sprintHeld;

    if (canSprint && this.isGrounded && inputLen > 0.1) {
      this.consumeStamina(16 * dt);
    }

    let consumedJump = false;
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = JUMP_VELOCITY;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.airTime = 0.01;
      consumedJump = true;
      this.setGliding(false, false);
      this.callbacks.onJump?.(this.position.clone());
    }

    if (!this.isGrounded && !consumedJump && !this.staminaDepleted) {
      if (input.jumpJustPressed && this.airTime > 0.14) {
        this.setGliding(!this.isGliding, true);
      } else if (
        input.jumpHeld &&
        !this.isGliding &&
        this.velocity.y < 1.5 &&
        this.airTime > 0.22
      ) {
        this.setGliding(true, true);
      }
    }

    // Glider stamina drain
    if (this.isGliding) {
      const drainRate = input.sprintHeld ? 9.0 : 5.5;
      this.consumeStamina(drainRate * dt);
      if (this.staminaDepleted) {
        this.setGliding(false, true);
      }
    }

    // Check Speed Ring pass-through boost
    for (const sr of speedRings) {
      if (sr.cooldown > 0) continue;
      const centerDist = Math.hypot(
        this.position.x - sr.position.x,
        this.position.y + 1.0 - sr.position.y,
        this.position.z - sr.position.z
      );
      if (centerDist < sr.radius) {
        sr.cooldown = 3.0;
        this.boostTimer = 2.2;
        this.stamina = Math.min(this.maxStamina, this.stamina + 30);
        this.velocity.x += sr.direction.x * 10.5;
        this.velocity.z += sr.direction.z * 10.5;
        this.velocity.y = Math.max(this.velocity.y, 4.8);
        if (!this.isGliding && !this.isGrounded) {
          this.setGliding(true, false);
        }
        this.callbacks.onSpeedRing?.(sr.position.clone());
      }
    }

    const boostBonus = this.boostTimer > 0 ? 7.5 : 0;
    const dashBonus = this.dashTimer > 0 ? 5.2 : 0;
    const maxSpeed = this.isGliding
      ? (canSprint ? 15.5 : 11.2) + boostBonus
      : (canSprint ? 10.6 : 6.8) + boostBonus * 0.4 + dashBonus;

    const accel = this.isGrounded ? 14.0 : this.isGliding ? 3.8 : 6.0;
    const targetVx = desiredDirX * maxSpeed * Math.min(inputLen, 1);
    const targetVz = desiredDirZ * maxSpeed * Math.min(inputLen, 1);

    if (this.boostTimer <= 1.65 || inputLen > 0.05) {
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, 1 - Math.exp(-accel * dt));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, 1 - Math.exp(-accel * dt));
    }

    this.horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    let insideUpdraft = false;
    for (const u of updrafts) {
      const dx = this.position.x - u.position.x;
      const dz = this.position.z - u.position.z;
      if (
        dx * dx + dz * dz <= u.radius * u.radius &&
        this.position.y >= u.position.y - 2 &&
        this.position.y <= u.position.y + u.height + 2.5
      ) {
        insideUpdraft = true;
        break;
      }
    }
    this.isInUpdraft = insideUpdraft;

    if (insideUpdraft && !this.isGrounded) {
      const liftTarget = this.isGliding ? 9.5 : 3.0;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, liftTarget, 1 - Math.exp(-4.8 * dt));
    } else if (this.isGliding) {
      const sinkTarget = canSprint ? -5.8 : this.boostTimer > 0 ? -0.6 : -2.1;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, sinkTarget, 1 - Math.exp(-6.0 * dt));
    } else {
      this.velocity.y += GRAVITY * dt;
      if (this.velocity.y < -36) this.velocity.y = -36;
    }

    const prevY = this.position.y;
    const prevVy = this.velocity.y;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    let highestHitY: number | null = null;
    if (this.velocity.y <= 0.15) {
      const rayStartY = prevY + 1.18;
      const rayMaxDist = Math.max(2.4, rayStartY - this.position.y + 0.42);

      for (const [ox, oz] of this.footOffsets) {
        this.rayOrigin.set(this.position.x + ox, rayStartY, this.position.z + oz);
        this.raycaster.set(this.rayOrigin, this.downVec);
        this.raycaster.near = 0;
        this.raycaster.far = rayMaxDist;

        const hits = this.raycaster.intersectObjects(walkableMeshes, false);
        if (hits.length > 0) {
          const hitY = hits[0].point.y;
          if (prevY >= hitY - 0.78 && (highestHitY === null || hitY > highestHitY)) {
            highestHitY = hitY;
          }
        }
        if (ox === 0 && oz === 0 && highestHitY !== null) break;
      }
    }

    if (highestHitY !== null && this.position.y <= highestHitY + 0.1) {
      this.position.y = highestHitY;
      this.velocity.y = 0;
      this.isGrounded = true;
      if (!wasGrounded && prevVy < -4.2) {
        this.callbacks.onLand?.(this.position.clone(), Math.abs(prevVy));
      }
      if (this.isGliding) {
        this.setGliding(false, true);
      }
    } else {
      this.isGrounded = false;
    }

    if (this.position.y < RESPAWN_Y) {
      this.respawn('fall');
    }

    let turnDiff = 0;
    if (this.horizontalSpeed > 0.35) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      turnDiff = Math.atan2(
        Math.sin(targetYaw - this.facingYaw),
        Math.cos(targetYaw - this.facingYaw)
      );
      const turnRate = this.isGliding ? 5.8 : 11.5;
      this.facingYaw += turnDiff * Math.min(1, turnRate * dt);
    }

    const targetBank = this.isGliding
      ? THREE.MathUtils.clamp(-turnDiff * 0.65, -0.48, 0.48)
      : 0;
    this.bankAngle = THREE.MathUtils.lerp(this.bankAngle, targetBank, 1 - Math.exp(-8 * dt));

    const targetPitch = this.isGliding
      ? canSprint
        ? 0.28
        : this.boostTimer > 0
          ? 0.18
          : 0.08
      : this.isGrounded
        ? Math.min(this.horizontalSpeed * 0.012, 0.08)
        : 0;
    this.divePitch = THREE.MathUtils.lerp(this.divePitch, targetPitch, 1 - Math.exp(-8 * dt));

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    this.bodyTiltGroup.rotation.z = this.bankAngle;
    this.bodyTiltGroup.rotation.x = this.divePitch;

    this.animateCharacter(dt);
  }

  private animateCharacter(dt: number): void {
    // Limb animations
    if (this.isClimbing) {
      const c = this.elapsed * (this.horizontalSpeed > 0.1 ? 9 : 1.5);
      this.leftArmPivot.rotation.x = -2.2 + Math.sin(c) * 0.45;
      this.rightArmPivot.rotation.x = -2.2 - Math.sin(c) * 0.45;
      this.leftLegPivot.rotation.x = -Math.sin(c) * 0.35;
      this.rightLegPivot.rotation.x = Math.sin(c) * 0.35;
    } else if (this.attackSwingTimer > 0) {
      const p = 1 - this.attackSwingTimer / 0.28;
      this.rightArmPivot.rotation.x = -1.35 + Math.sin(p * Math.PI) * 1.4;
      this.rightArmPivot.rotation.z = this.attackComboDir * (p * 1.6 - 0.8);
      this.weaponPivot.rotation.x = 1.2 + Math.sin(p * Math.PI) * 0.6;
    } else {
      this.rightArmPivot.rotation.z = THREE.MathUtils.lerp(this.rightArmPivot.rotation.z, 0, dt * 10);
      this.weaponPivot.rotation.x = THREE.MathUtils.lerp(this.weaponPivot.rotation.x, Math.PI / 2 - 0.25, dt * 10);
      if (this.isGrounded && this.horizontalSpeed > 0.3) {
        this.walkCycle += dt * (this.horizontalSpeed * 1.65);
        const swing = Math.sin(this.walkCycle) * Math.min(this.horizontalSpeed / 7, 1) * 0.62;
        this.leftLegPivot.rotation.x = swing;
        this.rightLegPivot.rotation.x = -swing;
        this.leftArmPivot.rotation.x = -swing * 0.72;
        this.rightArmPivot.rotation.x = swing * 0.65;
      } else if (this.isGliding) {
        this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.38, dt * 8);
        this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0.48, dt * 8);
        this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -2.35, dt * 9);
        this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -2.35, dt * 9);
      } else if (!this.isGrounded) {
        this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.35, dt * 8);
        this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, -0.25, dt * 8);
        this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -0.6, dt * 8);
        this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -0.6, dt * 8);
      } else {
        this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0, dt * 10);
        this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0, dt * 10);
        this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, 0, dt * 10);
        this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, 0, dt * 10);
      }
    }

    // Flowing cape flutter
    const windSpeed = this.horizontalSpeed + (this.isGliding ? 8 : 0) + (this.isInUpdraft ? 6 : 0);
    const capeAngleBase = THREE.MathUtils.clamp(0.14 + windSpeed * 0.055, 0.14, 1.15);
    this.capeSegments.forEach((seg, idx) => {
      const flutter = Math.sin(this.elapsed * (6 + windSpeed * 0.45) - idx * 1.15) * (0.08 + windSpeed * 0.012);
      seg.rotation.x = idx === 0 ? capeAngleBase + flutter : flutter * 1.4;
    });

    // Wind Glider unfold
    const targetOpen = this.isGliding ? 1 : 0;
    this.gliderOpenFactor = THREE.MathUtils.lerp(
      this.gliderOpenFactor,
      targetOpen,
      1 - Math.exp(-12 * dt)
    );
    if (this.gliderOpenFactor > 0.015) {
      this.gliderGroup.visible = true;
      const elastic = targetOpen === 1
        ? this.gliderOpenFactor + Math.sin(this.gliderOpenFactor * Math.PI) * 0.08
        : this.gliderOpenFactor;
      this.gliderGroup.scale.set(elastic, elastic, elastic);
    } else {
      this.gliderGroup.visible = false;
    }

    // Brief hurt pulse
    if (this.hurtFlashTimer > 0) {
      this.coatMat.emissive.set('#ff3b30');
      this.coatMat.emissiveIntensity = (this.hurtFlashTimer / 0.45) * 0.65;
    } else {
      this.coatMat.emissiveIntensity = 0;
    }
  }

  public updateCamera(dt: number, camera: THREE.PerspectiveCamera, input: InputManager, idleOrbit = false): void {
    if (idleOrbit) {
      const angle = this.elapsed * 0.14 + 0.6;
      this.desiredCamPos.set(
        Math.cos(angle) * 32,
        15.5 + Math.sin(angle * 0.7) * 2.5,
        Math.sin(angle) * 32 - 3
      );
      this.desiredLookAt.set(0, 2.5, -5);
      camera.position.lerp(this.desiredCamPos, 1 - Math.exp(-2.8 * dt));
      this.camTarget.lerp(this.desiredLookAt, 1 - Math.exp(-2.8 * dt));
      camera.lookAt(this.camTarget);
      return;
    }

    const focusY = this.position.y + 1.65;
    this.desiredLookAt.set(this.position.x, focusY, this.position.z);

    const cosP = Math.cos(input.cameraPitch);
    const sinP = Math.sin(input.cameraPitch);
    this.desiredCamPos.set(
      this.desiredLookAt.x + Math.sin(input.cameraYaw) * cosP * input.cameraDistance,
      Math.max(this.desiredLookAt.y + sinP * input.cameraDistance, -28),
      this.desiredLookAt.z + Math.cos(input.cameraYaw) * cosP * input.cameraDistance
    );

    const smooth = 1 - Math.exp(-9.5 * dt);
    camera.position.lerp(this.desiredCamPos, smooth);
    this.camTarget.lerp(this.desiredLookAt, smooth);
    camera.lookAt(this.camTarget);
  }
}
