import * as THREE from 'three';
import { CharacterId, ElementType, PARTY_CHARACTERS } from './player';
import {
  addAnimeOutline,
  createAnimeCharacterMaterial,
  createGoldMaterial,
  createStoneMaterial,
} from './materials';

export interface DamagePopup {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  isReaction: boolean;
}

export interface EnemyHudInfo {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  aura: ElementType | null;
  screenX: number;
  screenY: number;
  visible: boolean;
  isBoss: boolean;
}

export interface CharacterCombatState {
  skillCd: number;
  skillMaxCd: number;
  burstCd: number;
  burstMaxCd: number;
  energy: number;
}

export interface CombatCallbacks {
  onSwordSwing?: (step: number) => void;
  onSkill?: (element: ElementType) => void;
  onBurst?: (element: ElementType) => void;
  onReaction?: (type: 'swirl' | 'vaporize', pos: THREE.Vector3) => void;
  onEnemyHit?: (pos: THREE.Vector3) => void;
  onEnemyDefeated?: (pos: THREE.Vector3, campId: string, campCleared: boolean) => void;
  onPlayerHurt?: (amount: number) => void;
  onPlayerHeal?: (amount: number) => void;
}

interface EnemyEntity {
  id: string;
  campId: string;
  name: string;
  isBoss: boolean;
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  hp: number;
  maxHp: number;
  aura: ElementType | null;
  innateAura: ElementType | null;
  auraTimer: number;
  attackCooldown: number;
  hopPhase: number;
  alive: boolean;
  hurtTimer: number;
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  telegraphMesh?: THREE.Mesh;
  telegraphTimer: number;
}

interface ActiveVfx {
  mesh: THREE.Object3D;
  life: number;
  maxLife: number;
  update: (t: number, dt: number) => void;
}

interface ActiveBurstField {
  element: ElementType;
  pos: THREE.Vector3;
  radius: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  mesh: THREE.Group;
}

interface PopupInternal {
  id: number;
  text: string;
  color: string;
  worldPos: THREE.Vector3;
  life: number;
  maxLife: number;
  isReaction: boolean;
}

const ELEMENT_HEX: Record<ElementType, string> = {
  anemo: '#36d6b4',
  pyro: '#ff6b4a',
  hydro: '#38bdf8',
};

export class CombatManager {
  public readonly group = new THREE.Group();
  public readonly popups: PopupInternal[] = [];

  public readonly charStates: Record<CharacterId, CharacterCombatState> = {
    kael: { skillCd: 0, skillMaxCd: 5.0, burstCd: 0, burstMaxCd: 10.0, energy: 40 },
    lyra: { skillCd: 0, skillMaxCd: 5.5, burstCd: 0, burstMaxCd: 10.0, energy: 40 },
    sora: { skillCd: 0, skillMaxCd: 6.0, burstCd: 0, burstMaxCd: 10.0, energy: 40 },
  };

  private readonly enemies: EnemyEntity[] = [];
  private readonly vfxList: ActiveVfx[] = [];
  private readonly burstFields: ActiveBurstField[] = [];
  private readonly projVec = new THREE.Vector3();
  private comboStep = 0;
  private comboResetTimer = 0;
  private attackCooldown = 0;
  private nextPopupId = 1;
  private elapsed = 0;
  private callbacks: CombatCallbacks;

  constructor(scene: THREE.Scene, callbacks: CombatCallbacks = {}) {
    this.callbacks = callbacks;
    scene.add(this.group);
    this.spawnAllCamps();
  }

  public setCallbacks(callbacks: CombatCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  private spawnSlime(
    id: string,
    campId: string,
    element: ElementType,
    pos: [number, number, number]
  ): EnemyEntity {
    const labelMap: Record<ElementType, string> = {
      anemo: 'Anemo Slime',
      pyro: 'Pyro Slime',
      hydro: 'Hydro Slime',
    };
    const g = new THREE.Group();
    const mat = createAnimeCharacterMaterial(ELEMENT_HEX[element], '#ffffff');
    mat.emissive.set(ELEMENT_HEX[element]);
    mat.emissiveIntensity = 0.22;
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), mat);
    body.scale.set(1.12, 0.85, 1.12);
    body.position.y = 0.56;
    body.castShadow = true;
    addAnimeOutline(body, 1.06);
    g.add(body);

    // Cute angry anime eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#1b1d2e' });
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.08), eyeMat);
    eyeL.position.set(-0.2, 0.62, 0.68);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.2;
    g.add(eyeL, eyeR);

    g.position.set(pos[0], pos[1], pos[2]);
    this.group.add(g);

    return {
      id,
      campId,
      name: labelMap[element],
      isBoss: false,
      homePos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      vel: new THREE.Vector3(),
      hp: 95,
      maxHp: 95,
      aura: element,
      innateAura: element,
      auraTimer: 99,
      attackCooldown: 1.5,
      hopPhase: Math.random() * Math.PI * 2,
      alive: true,
      hurtTimer: 0,
      group: g,
      bodyMesh: body,
      telegraphTimer: 0,
    };
  }

  private spawnRuinSentinel(
    id: string,
    campId: string,
    name: string,
    pos: [number, number, number]
  ): EnemyEntity {
    const g = new THREE.Group();
    const stoneMat = createStoneMaterial('#626d7d');
    const goldMat = createGoldMaterial();

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.05, 0), stoneMat);
    core.position.y = 2.0;
    core.castShadow = true;
    addAnimeOutline(core, 1.05);
    g.add(core);

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#ff944d' })
    );
    eye.position.set(0, 2.05, 0.92);
    g.add(eye);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.14, 8, 22), goldMat);
    ring.position.y = 2.0;
    g.add(ring);

    const telegraph = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 4.4, 28),
      new THREE.MeshBasicMaterial({
        color: '#ff4d4d',
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    telegraph.rotation.x = -Math.PI / 2;
    telegraph.position.y = 0.08;
    g.add(telegraph);

    g.position.set(pos[0], pos[1], pos[2]);
    this.group.add(g);

    return {
      id,
      campId,
      name,
      isBoss: true,
      homePos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      vel: new THREE.Vector3(),
      hp: 260,
      maxHp: 260,
      aura: null,
      innateAura: null,
      auraTimer: 0,
      attackCooldown: 2.2,
      hopPhase: Math.random() * Math.PI * 2,
      alive: true,
      hurtTimer: 0,
      group: g,
      bodyMesh: core,
      ringMesh: ring,
      telegraphMesh: telegraph,
      telegraphTimer: 0,
    };
  }

  private spawnAllCamps(): void {
    // 6 guarded chest camps across islands
    this.enemies.push(
      // Cemara camp (Pyro Slimes)
      this.spawnSlime('e_cem_1', 'camp_cemara', 'pyro', [26.8, 3, -10.5]),
      this.spawnSlime('e_cem_2', 'camp_cemara', 'pyro', [29.5, 3, -14.2]),
      // Sakura camp (Hydro Slimes)
      this.spawnSlime('e_sak_1', 'camp_sakura', 'hydro', [-25.0, 2, -14.0]),
      this.spawnSlime('e_sak_2', 'camp_sakura', 'hydro', [-27.8, 2, -17.5]),
      // Jurang camp (Ruin Sentinel + Pyro Slime)
      this.spawnRuinSentinel('e_jur_boss', 'camp_jurang', 'Ruin Sentinel Jurang', [20.5, -4, 23.0]),
      this.spawnSlime('e_jur_1', 'camp_jurang', 'pyro', [23.8, -4, 21.8]),
      // Danau camp (Hydro + Anemo Slime)
      this.spawnSlime('e_dan_1', 'camp_danau', 'hydro', [-20.5, -1, 20.0]),
      this.spawnSlime('e_dan_2', 'camp_danau', 'anemo', [-27.5, -1, 20.5]),
      // Senja camp (Pyro + Anemo Slime)
      this.spawnSlime('e_sen_1', 'camp_senja', 'pyro', [-43.0, 7, 1.8]),
      this.spawnSlime('e_sen_2', 'camp_senja', 'anemo', [-45.5, 7, 4.8]),
      // Puncak camp (Ruin Sentinel Boss)
      this.spawnRuinSentinel('e_pun_boss', 'camp_puncak', 'Ruin Sentinel Puncak', [0, 15, -41.5])
    );
  }

  public respawnAllEnemies(): void {
    for (const e of this.enemies) {
      e.alive = true;
      e.hp = e.maxHp;
      e.pos.copy(e.homePos);
      e.vel.set(0, 0, 0);
      e.aura = e.innateAura;
      e.auraTimer = e.innateAura ? 99 : 0;
      e.group.visible = true;
      e.group.position.copy(e.pos);
    }
  }

  public isCampCleared(campId: string): boolean {
    const campEnemies = this.enemies.filter((e) => e.campId === campId);
    if (campEnemies.length === 0) return true;
    return campEnemies.every((e) => !e.alive);
  }

  public getCampRemaining(campId: string): number {
    return this.enemies.filter((e) => e.campId === campId && e.alive).length;
  }

  private addPopup(worldPos: THREE.Vector3, text: string, color: string, isReaction = false): void {
    this.popups.push({
      id: this.nextPopupId++,
      text,
      color,
      worldPos: worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.8, (Math.random() - 0.5) * 0.6)),
      life: 0,
      maxLife: isReaction ? 1.15 : 0.85,
      isReaction,
    });
    if (this.popups.length > 22) this.popups.shift();
  }

  private spawnRingVfx(pos: THREE.Vector3, color: string, maxScale: number, duration = 0.52): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.0, 28), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.35, pos.z);
    this.group.add(ring);

    this.vfxList.push({
      mesh: ring,
      life: 0,
      maxLife: duration,
      update: (t) => {
        ring.scale.setScalar(0.5 + t * maxScale);
        mat.opacity = (1 - t) * 0.85;
      },
    });
  }

  private spawnSlashArc(pos: THREE.Vector3, yaw: number, color: string, step: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 2.35, 18, 1, -Math.PI * 0.38, Math.PI * 0.76),
      mat
    );
    arc.rotation.x = -Math.PI / 2;
    arc.rotation.z = yaw - Math.PI / 2 + (step % 2 === 0 ? 0.25 : -0.25);
    arc.position.set(pos.x, pos.y + 1.05, pos.z);
    this.group.add(arc);

    this.vfxList.push({
      mesh: arc,
      life: 0,
      maxLife: 0.26,
      update: (t) => {
        arc.scale.setScalar(0.9 + t * 0.55);
        mat.opacity = (1 - t) * 0.85;
      },
    });
  }

  private applyDamage(
    enemy: EnemyEntity,
    baseDmg: number,
    element: ElementType | null,
    attackerChar: CharacterId
  ): void {
    if (!enemy.alive) return;
    let finalDmg = baseDmg;
    let triggeredReaction: 'swirl' | 'vaporize' | null = null;

    if (element && enemy.aura) {
      if (
        (element === 'anemo' && (enemy.aura === 'pyro' || enemy.aura === 'hydro')) ||
        (enemy.aura === 'anemo' && (element === 'pyro' || element === 'hydro'))
      ) {
        triggeredReaction = 'swirl';
        const swirlEl: ElementType = enemy.aura === 'anemo' ? element : enemy.aura;
        this.addPopup(enemy.pos.clone().add(new THREE.Vector3(0, 0.55, 0)), 'SWIRL!', ELEMENT_HEX[swirlEl], true);
        this.spawnRingVfx(enemy.pos, ELEMENT_HEX[swirlEl], 5.8, 0.48);
        this.callbacks.onReaction?.('swirl', enemy.pos.clone());
        // Bonus AoE swirl damage
        for (const other of this.enemies) {
          if (!other.alive || other === enemy) continue;
          if (other.pos.distanceTo(enemy.pos) <= 5.5) {
            other.hp = Math.max(0, other.hp - 45);
            other.hurtTimer = 0.2;
            other.aura = swirlEl;
            other.auraTimer = 5.0;
            this.addPopup(other.pos, '45', ELEMENT_HEX[swirlEl], false);
            this.checkEnemyDeath(other);
          }
        }
        finalDmg += 22;
        enemy.aura = enemy.innateAura;
      } else if (
        (element === 'pyro' && enemy.aura === 'hydro') ||
        (element === 'hydro' && enemy.aura === 'pyro')
      ) {
        triggeredReaction = 'vaporize';
        finalDmg = Math.round(finalDmg * 1.75);
        this.addPopup(enemy.pos.clone().add(new THREE.Vector3(0, 0.55, 0)), 'VAPORIZE!', '#ffcf66', true);
        this.spawnRingVfx(enemy.pos, '#ffd98a', 3.8, 0.36);
        this.callbacks.onReaction?.('vaporize', enemy.pos.clone());
        enemy.aura = enemy.innateAura;
      }
    } else if (element && !enemy.aura) {
      enemy.aura = element;
      enemy.auraTimer = 6.0;
    }

    enemy.hp = Math.max(0, enemy.hp - finalDmg);
    enemy.hurtTimer = 0.22;
    this.addPopup(
      enemy.pos,
      String(finalDmg),
      triggeredReaction === 'vaporize' ? '#ffd166' : element ? ELEMENT_HEX[element] : '#ffffff',
      false
    );
    this.callbacks.onEnemyHit?.(enemy.pos.clone());

    // Restore energy to active character
    this.charStates[attackerChar].energy = Math.min(100, this.charStates[attackerChar].energy + 8);
    this.checkEnemyDeath(enemy);
  }

  private checkEnemyDeath(enemy: EnemyEntity): void {
    if (enemy.hp > 0 || !enemy.alive) return;
    enemy.alive = false;
    enemy.group.visible = false;
    const cleared = this.isCampCleared(enemy.campId);
    this.callbacks.onEnemyDefeated?.(enemy.pos.clone(), enemy.campId, cleared);
  }

  public triggerNormalAttack(charId: CharacterId, playerPos: THREE.Vector3, playerFwd: THREE.Vector3): boolean {
    if (this.attackCooldown > 0) return false;
    const spec = PARTY_CHARACTERS[charId];
    this.attackCooldown = 0.32;
    this.comboResetTimer = 1.25;

    const dmgList = [18, 22, 34];
    const dmg = dmgList[this.comboStep % 3];
    const step = this.comboStep;
    this.comboStep = (this.comboStep + 1) % 3;

    const yaw = Math.atan2(playerFwd.x, playerFwd.z);
    this.spawnSlashArc(playerPos, yaw, spec.elementColor, step);
    this.callbacks.onSwordSwing?.(step);

    const strikeEl: ElementType | null = step === 2 ? spec.element : null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const toE = e.pos.clone().sub(playerPos);
      const dist = Math.hypot(toE.x, toE.z);
      if (dist <= 4.35 && Math.abs(toE.y) < 3.0) {
        toE.y = 0;
        if (toE.lengthSq() < 0.01 || toE.normalize().dot(playerFwd) > -0.2) {
          this.applyDamage(e, dmg, strikeEl, charId);
        }
      }
    }
    return true;
  }

  public triggerSkill(charId: CharacterId, playerPos: THREE.Vector3, playerFwd: THREE.Vector3): boolean {
    const cs = this.charStates[charId];
    if (cs.skillCd > 0) return false;
    cs.skillCd = cs.skillMaxCd;

    const spec = PARTY_CHARACTERS[charId];
    const center = playerPos.clone().addScaledVector(playerFwd, 2.2);
    this.callbacks.onSkill?.(spec.element);
    cs.energy = Math.min(100, cs.energy + 25);

    if (charId === 'kael') {
      // Gale Vortex: pulls nearby enemies in + Anemo damage
      this.spawnRingVfx(center, '#36d6b4', 6.8, 0.55);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.pos.distanceTo(center) <= 7.5) {
          const pull = center.clone().sub(e.pos).setY(0).multiplyScalar(0.55);
          e.pos.add(pull);
          this.applyDamage(e, 38, 'anemo', charId);
        }
      }
    } else if (charId === 'lyra') {
      // Blazing Crescent: wide fiery sweep + Pyro
      this.spawnRingVfx(center, '#ff6b4a', 7.2, 0.52);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.pos.distanceTo(center) <= 7.5) {
          this.applyDamage(e, 46, 'pyro', charId);
        }
      }
    } else {
      // Tidal Blossom: hydro burst + heals player
      this.spawnRingVfx(playerPos, '#38bdf8', 6.6, 0.55);
      this.callbacks.onPlayerHeal?.(12);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.pos.distanceTo(playerPos) <= 7.0) {
          this.applyDamage(e, 40, 'hydro', charId);
        }
      }
    }
    return true;
  }

  public triggerBurst(charId: CharacterId, playerPos: THREE.Vector3, playerFwd: THREE.Vector3): boolean {
    const cs = this.charStates[charId];
    if (cs.burstCd > 0 || cs.energy < 100) return false;
    cs.burstCd = cs.burstMaxCd;
    cs.energy = 0;

    const spec = PARTY_CHARACTERS[charId];
    const center = playerPos.clone().addScaledVector(playerFwd, 3.0);
    this.callbacks.onBurst?.(spec.element);

    if (charId === 'kael') {
      // Tempest Eye: towering swirling vortex lasting 3.5s
      const vortex = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: '#5ef2d8',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      for (let i = 0; i < 4; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6 + i * 0.65, 0.14, 6, 22), mat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 1.0 + i * 1.4;
        vortex.add(ring);
      }
      vortex.position.copy(center);
      this.group.add(vortex);

      this.burstFields.push({
        element: 'anemo',
        pos: center.clone(),
        radius: 7.5,
        life: 0,
        maxLife: 3.5,
        tickTimer: 0,
        mesh: vortex,
      });
    } else if (charId === 'lyra') {
      // Dawn Phoenix: massive fiery burst ring
      this.spawnRingVfx(center, '#ff7d40', 10.2, 0.85);
      this.spawnRingVfx(center, '#ffd166', 7.4, 0.65);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.pos.distanceTo(center) <= 8.8) {
          this.applyDamage(e, 115, 'pyro', charId);
        }
      }
    } else {
      // Celestial Cascade: shimmering hydro rain zone + heal +35 HP
      this.callbacks.onPlayerHeal?.(35);
      this.spawnRingVfx(playerPos, '#38bdf8', 9.2, 0.85);
      const rainGroup = new THREE.Group();
      const rMat = new THREE.MeshBasicMaterial({
        color: '#63d2ff',
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const col = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 11, 20, 1, true), rMat);
      col.position.y = 5.5;
      rainGroup.add(col);
      rainGroup.position.copy(playerPos);
      this.group.add(rainGroup);

      this.burstFields.push({
        element: 'hydro',
        pos: playerPos.clone(),
        radius: 8.5,
        life: 0,
        maxLife: 3.2,
        tickTimer: 0,
        mesh: rainGroup,
      });
    }
    return true;
  }

  public getEnemyHudInfos(camera: THREE.PerspectiveCamera, playerPos: THREE.Vector3): EnemyHudInfo[] {
    const out: EnemyHudInfo[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dist = e.pos.distanceTo(playerPos);
      if (dist > 28) continue;

      this.projVec.set(e.pos.x, e.pos.y + (e.isBoss ? 3.55 : 1.75), e.pos.z);
      this.projVec.project(camera);
      const visible = this.projVec.z >= -1 && this.projVec.z <= 1;
      out.push({
        id: e.id,
        name: e.name,
        hp: e.hp,
        maxHp: e.maxHp,
        aura: e.aura,
        screenX: (this.projVec.x * 0.5 + 0.5) * window.innerWidth,
        screenY: (-this.projVec.y * 0.5 + 0.5) * window.innerHeight,
        visible,
        isBoss: e.isBoss,
      });
    }
    return out;
  }

  public getProjectedPopups(camera: THREE.PerspectiveCamera): DamagePopup[] {
    const out: DamagePopup[] = [];
    for (const p of this.popups) {
      this.projVec.copy(p.worldPos);
      this.projVec.project(camera);
      if (this.projVec.z < -1 || this.projVec.z > 1) continue;
      out.push({
        id: p.id,
        text: p.text,
        color: p.color,
        x: (this.projVec.x * 0.5 + 0.5) * window.innerWidth,
        y: (-this.projVec.y * 0.5 + 0.5) * window.innerHeight,
        isReaction: p.isReaction,
      });
    }
    return out;
  }

  public update(dt: number, playerPos: THREE.Vector3, activeChar: CharacterId): void {
    this.elapsed += dt;
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.comboResetTimer > 0) {
      this.comboResetTimer = Math.max(0, this.comboResetTimer - dt);
      if (this.comboResetTimer === 0) this.comboStep = 0;
    }

    for (const k of ['kael', 'lyra', 'sora'] as CharacterId[]) {
      const c = this.charStates[k];
      if (c.skillCd > 0) c.skillCd = Math.max(0, c.skillCd - dt);
      if (c.burstCd > 0) c.burstCd = Math.max(0, c.burstCd - dt);
    }

    // Update burst fields (Tempest Eye / Celestial Cascade)
    for (let i = this.burstFields.length - 1; i >= 0; i--) {
      const bf = this.burstFields[i];
      bf.life += dt;
      bf.tickTimer -= dt;
      bf.mesh.rotation.y += dt * 3.8;
      if (bf.tickTimer <= 0) {
        bf.tickTimer = 0.65;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (e.pos.distanceTo(bf.pos) <= bf.radius) {
            if (bf.element === 'anemo') {
              const pull = bf.pos.clone().sub(e.pos).setY(0).multiplyScalar(0.32);
              e.pos.add(pull);
              this.applyDamage(e, 24, 'anemo', activeChar);
            } else {
              this.applyDamage(e, 28, 'hydro', activeChar);
            }
          }
        }
      }
      if (bf.life >= bf.maxLife) {
        this.group.remove(bf.mesh);
        this.burstFields.splice(i, 1);
      }
    }

    // Update VFX rings & slash arcs
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const v = this.vfxList[i];
      v.life += dt;
      if (v.life >= v.maxLife) {
        this.group.remove(v.mesh);
        this.vfxList.splice(i, 1);
      } else {
        v.update(v.life / v.maxLife, dt);
      }
    }

    // Update floating popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life += dt;
      p.worldPos.y += dt * (p.isReaction ? 1.65 : 1.25);
      if (p.life >= p.maxLife) {
        this.popups.splice(i, 1);
      }
    }

    // Update Enemies AI
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.hurtTimer > 0) e.hurtTimer = Math.max(0, e.hurtTimer - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      if (e.aura !== e.innateAura) {
        e.auraTimer -= dt;
        if (e.auraTimer <= 0) e.aura = e.innateAura;
      }

      const toPlayer = playerPos.clone().sub(e.pos);
      const dist = Math.hypot(toPlayer.x, toPlayer.z);
      const yDiff = Math.abs(toPlayer.y);

      if (e.isBoss) {
        // Ruin Sentinel hovers, spins ring, telegraphs ground pulse attack
        e.bodyMesh.rotation.y += dt * 0.9;
        if (e.ringMesh) e.ringMesh.rotation.z += dt * 1.4;
        e.bodyMesh.position.y = 2.0 + Math.sin(this.elapsed * 2.1 + e.hopPhase) * 0.25;

        if (dist < 14 && yDiff < 5.5) {
          e.group.lookAt(playerPos.x, e.pos.y, playerPos.z);
          if (e.telegraphTimer > 0) {
            e.telegraphTimer -= dt;
            if (e.telegraphMesh) {
              (e.telegraphMesh.material as THREE.MeshBasicMaterial).opacity = 0.55;
            }
            if (e.telegraphTimer <= 0) {
              if (e.telegraphMesh) (e.telegraphMesh.material as THREE.MeshBasicMaterial).opacity = 0;
              this.spawnRingVfx(e.pos, '#ff5c47', 4.6, 0.35);
              if (dist < 4.5 && yDiff < 3.0) {
                this.callbacks.onPlayerHurt?.(16);
              }
              e.attackCooldown = 3.2;
            }
          } else if (e.attackCooldown <= 0 && dist < 5.8) {
            e.telegraphTimer = 0.9;
          } else if (dist > 3.5) {
            const step = toPlayer.setY(0).normalize().multiplyScalar(2.4 * dt);
            e.pos.add(step);
          }
        }
      } else {
        // Elemental Slime hops playfully & chases within 13m
        const hop = Math.abs(Math.sin(this.elapsed * 4.2 + e.hopPhase));
        e.bodyMesh.position.y = 0.56 + hop * 0.32;
        e.bodyMesh.scale.set(1.12 - hop * 0.08, 0.85 + hop * 0.14, 1.12 - hop * 0.08);

        if (dist < 13 && yDiff < 4.2) {
          e.group.lookAt(playerPos.x, e.pos.y, playerPos.z);
          if (dist > 1.75) {
            const step = toPlayer.setY(0).normalize().multiplyScalar(2.8 * dt);
            e.pos.add(step);
          } else if (e.attackCooldown <= 0) {
            e.attackCooldown = 1.65;
            this.callbacks.onPlayerHurt?.(9);
          }
        } else if (e.pos.distanceTo(e.homePos) > 0.5) {
          const homeDir = e.homePos.clone().sub(e.pos).setY(0);
          if (homeDir.length() > 0.3) {
            e.pos.add(homeDir.normalize().multiplyScalar(1.8 * dt));
          }
        }
      }

      // Clamp leash near home island so enemies never wander off cliffs
      const fromHome = e.pos.clone().sub(e.homePos).setY(0);
      if (fromHome.length() > 5.8) {
        fromHome.setLength(5.8);
        e.pos.x = e.homePos.x + fromHome.x;
        e.pos.z = e.homePos.z + fromHome.z;
      }

      // Hit flash feedback
      const bodyMat = e.bodyMesh.material as THREE.MeshStandardMaterial;
      if (e.hurtTimer > 0) {
        bodyMat.emissive.set('#ffffff');
        bodyMat.emissiveIntensity = 1.4;
      } else if (e.innateAura) {
        bodyMat.emissive.set(ELEMENT_HEX[e.innateAura]);
        bodyMat.emissiveIntensity = 0.22;
      } else {
        bodyMat.emissiveIntensity = 0;
      }

      e.group.position.copy(e.pos);
    }
  }
}
