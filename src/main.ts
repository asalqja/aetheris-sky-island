import * as THREE from 'three';
import './style.css';
import { GameScene, GraphicsQuality } from './game/scene';
import { GameWorld } from './game/world';
import { InstancedGrassField } from './game/grass';
import { InputManager } from './game/input';
import {
  CharacterId,
  GliderThemeId,
  PARTY_CHARACTERS,
  PARTY_ORDER,
  PlayerController,
} from './game/player';
import { ProceduralAudio } from './game/audio';
import { CRYSTAL_SPECS, CrystalManager } from './game/crystals';
import { BuildTool, SandboxBuilder } from './game/builder';
import { AtmosphericParticles, WingtipTrails } from './game/particles';
import { SpeedrunGhost } from './game/ghost';
import { CombatManager } from './game/combat';
import { ExplorationManager, NearbyInteraction } from './game/exploration';
import { updateMaterialUniforms } from './game/materials';
import { GameHud } from './ui/hud';
import {
  loadBestGhost,
  loadLocalWorld,
  saveBestGhost,
  saveLocalWorld,
} from './services/storage';
import {
  fetchTopLeaderboard,
  isSupabaseConfigured,
  loadWorldByShareCode,
  saveWorldToCloud,
  submitLeaderboardScore,
} from './services/supabase';

const TOOLS: BuildTool[] = [
  'explore',
  'tree',
  'lantern',
  'bridge',
  'ramp',
  'tent',
  'windmill',
  'fence',
  'garden_rock',
  'erase',
];

const TOOL_LABELS: Record<BuildTool, string> = {
  explore: 'Jelajah',
  tree: 'Pohon',
  lantern: 'Lentera',
  bridge: 'Jembatan',
  ramp: 'Tangga',
  tent: 'Tenda',
  windmill: 'Kincir Angin',
  fence: 'Pagar',
  garden_rock: 'Batu Taman',
  erase: 'Hapus Objek',
};

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const savedState = loadLocalWorld();

const gameScene = new GameScene(canvas);
gameScene.setQuality(savedState.quality);

const world = new GameWorld(gameScene.scene);
// Mondstadt-style wind-swaying instanced grass field across all 8 islands
new InstancedGrassField(gameScene.scene, world);

const input = new InputManager(canvas);
const audio = new ProceduralAudio();
audio.setMuted(savedState.muted);
audio.setMusicEnabled(savedState.musicEnabled);

const particles = new AtmosphericParticles(gameScene.scene);
const trails = new WingtipTrails(gameScene.scene);

const crystals = new CrystalManager(gameScene.scene);
crystals.restoreCollectedIds(savedState.collectedCrystals);
if (crystals.getCollectedCount() === crystals.totalCount) {
  world.activateBeacon();
}

const builder = new SandboxBuilder(gameScene.scene, world);
builder.loadObjects(savedState.objects, false);

const exploration = new ExplorationManager(gameScene.scene);
exploration.restoreState({
  unlockedWaypoints: savedState.unlockedWaypoints,
  openedChests: savedState.openedChests,
  aetherGems: savedState.aetherGems,
  offeredCrystals: savedState.offeredCrystals,
});

const player = new PlayerController(gameScene.scene);
player.setCharacter(savedState.activeCharacter);
player.setTheme(savedState.gliderTheme);
player.setMaxStamina(exploration.getMaxStaminaFromOffering());

const combat = new CombatManager(gameScene.scene, {
  onSwordSwing: (step) => {
    audio.playSwordSwing(step);
    player.triggerAttackSwing(step);
  },
  onSkill: (el) => {
    audio.playElementalSkill(el);
    player.triggerAttackSwing(1);
  },
  onBurst: (el) => {
    audio.playElementalBurst(el);
    player.triggerAttackSwing(2);
  },
  onReaction: (type, pos) => {
    audio.playReaction(type);
    particles.spawnBoostBurst(pos, type === 'swirl' ? '#5ef2d8' : '#ffd166', 18);
  },
  onEnemyHit: (pos) => {
    audio.playEnemyHit();
    particles.spawnDustPuff(pos, 5, 0.7);
  },
  onEnemyDefeated: (pos, _campId, cleared) => {
    particles.spawnBoostBurst(pos, '#ffe078', 16);
    if (cleared) {
      hud.showToast('⚔ Semua penjaga kalah! Peti harta terbuka segelnya!');
    }
  },
  onPlayerHurt: (amt) => player.takeDamage(amt),
  onPlayerHeal: (amt) => {
    player.heal(amt);
    particles.spawnBoostBurst(player.position, '#6ee7b7', 12);
  },
});

const ghost = new SpeedrunGhost(gameScene.scene);
ghost.setEnabled(savedState.showGhost);
ghost.loadPlayback(loadBestGhost());

let gameStarted = false;
let buildMode = false;
let speedrunMs = 0;
let bestTimeMs: number | null = savedState.bestTimeMs;
let worldTitle = savedState.title;
let currentShareCode: string | null = savedState.shareCode;
let gliderTheme: GliderThemeId = savedState.gliderTheme;
let quality: GraphicsQuality = savedState.quality;
let showGhost = savedState.showGhost;
let currentInteraction: NearbyInteraction | null = null;

const leftTipTmp = new THREE.Vector3();
const rightTipTmp = new THREE.Vector3();

function persistLocal(): void {
  saveLocalWorld({
    title: worldTitle,
    shareCode: currentShareCode,
    objects: builder.serialize(),
    collectedCrystals: crystals.getCollectedIds(),
    bestTimeMs,
    muted: audio.isMuted(),
    musicEnabled: audio.isMusicEnabled(),
    gliderTheme,
    quality,
    showGhost,
    activeCharacter: player.activeCharacter,
    unlockedWaypoints: exploration.getUnlockedWaypointIds(),
    openedChests: exploration.getOpenedChestIds(),
    aetherGems: exploration.aetherGems,
    offeredCrystals: exploration.offeredCrystals,
    updatedAt: new Date().toISOString(),
  });
}

function selectTool(tool: BuildTool): void {
  builder.setTool(tool);
  hud.setActiveTool(tool);
  if (tool !== 'explore') {
    hud.showToast(`Alat: ${TOOL_LABELS[tool]}`);
  }
}

function toggleBuildMode(): void {
  if (!gameStarted || hud.isModalOpen() || hud.isPhotoMode()) return;
  buildMode = !buildMode;
  hud.setBuildMode(buildMode);
  if (buildMode) {
    selectTool('bridge');
    hud.showToast('🏠 Mode Teapot aktif (Q putar, 1–0 alat)');
  } else {
    selectTool('explore');
    hud.showToast('Kembali ke Mode Jelajah & Combat');
  }
}

function switchCharacter(id: CharacterId): void {
  if (player.activeCharacter === id) return;
  player.setCharacter(id);
  hud.setActiveCharacter(id);
  audio.playCharacterSwap();
  particles.spawnBoostBurst(player.position, PARTY_CHARACTERS[id].elementColor, 14);
  persistLocal();
  hud.showToast(`${PARTY_CHARACTERS[id].name} (${PARTY_CHARACTERS[id].element.toUpperCase()})`);
}

function performInteract(): void {
  if (!currentInteraction || buildMode || hud.isModalOpen()) return;
  const res = exploration.interact(currentInteraction, combat, crystals.getCollectedCount());
  if (!res.ok) {
    if (res.message) hud.showToast(res.message);
    return;
  }
  if (res.kind === 'waypoint') {
    audio.playWaypointUnlock();
  } else if (res.kind === 'chest') {
    audio.playChestOpen();
  } else if (res.kind === 'statue' && res.newMaxStamina) {
    audio.playBeaconChord();
    player.setMaxStamina(res.newMaxStamina);
    player.heal(player.maxHp);
  }
  if (res.pos) {
    particles.spawnBoostBurst(res.pos, '#ffe078', 24);
  }
  if (res.message) hud.showToast(res.message);
  persistLocal();
}

function togglePhotoMode(): void {
  if (!gameStarted || hud.isModalOpen()) return;
  const next = !hud.isPhotoMode();
  hud.setPhotoMode(next);
  if (next && buildMode) {
    buildMode = false;
    hud.setBuildMode(false);
    selectTool('explore');
  }
}

function handleToggleMap(): void {
  if (!gameStarted) return;
  if (hud.isWorldMapOpen()) {
    hud.closeWorldMap();
  } else {
    hud.openWorldMap(world.islands, exploration.getWaypointList());
  }
}

const hud = new GameHud(
  hudRoot,
  {
    isTouch: input.isTouchDevice,
    initialTitle: worldTitle,
    initialShareCode: currentShareCode,
    initialMuted: audio.isMuted(),
    initialMusicEnabled: audio.isMusicEnabled(),
    initialTheme: gliderTheme,
    initialQuality: quality,
    initialShowGhost: showGhost,
    initialCharacter: player.activeCharacter,
    initialHour: gameScene.getTimeOfDay(),
    initialAutoCycle: gameScene.isAutoCycle(),
    cloudConfigured: isSupabaseConfigured(),
  },
  {
    onStartGame: () => {
      audio.unlock();
      gameStarted = true;
      input.isEnabled = true;
      if (crystals.getCollectedCount() < crystals.totalCount) {
        speedrunMs = 0;
        ghost.startRecording();
      }
      hud.showToast('Selamat datang di Aetheris!');
    },
    onToolSelect: (tool) => selectTool(tool),
    onToggleBuildMode: () => toggleBuildMode(),
    onRotate: () => {
      if (buildMode && builder.activeTool !== 'explore' && builder.activeTool !== 'erase') {
        builder.rotateStep();
      }
    },
    onSwitchCharacter: (id) => switchCharacter(id),
    onAttack: () => {
      if (!gameStarted || buildMode || hud.isModalOpen()) return;
      audio.unlock();
      combat.triggerNormalAttack(player.activeCharacter, player.position, player.getForwardDirection());
    },
    onSkill: () => {
      if (!gameStarted || buildMode || hud.isModalOpen()) return;
      audio.unlock();
      combat.triggerSkill(player.activeCharacter, player.position, player.getForwardDirection());
    },
    onBurst: () => {
      if (!gameStarted || buildMode || hud.isModalOpen()) return;
      audio.unlock();
      if (!combat.triggerBurst(player.activeCharacter, player.position, player.getForwardDirection())) {
        const energy = Math.round(combat.charStates[player.activeCharacter].energy);
        hud.showToast(`Energi Burst: ${energy}%`);
      }
    },
    onInteract: () => performInteract(),
    onToggleMap: () => handleToggleMap(),
    onTeleportWaypoint: (wpId) => {
      const wp = exploration.getWaypointById(wpId);
      if (!wp) return;
      player.teleportTo(new THREE.Vector3(wp.spec.position[0], wp.spec.position[1], wp.spec.position[2]));
      audio.playWaypointUnlock();
      particles.spawnBoostBurst(player.position, '#38bdf8', 22);
      hud.showToast(`Teleport ke ${wp.spec.label}`);
    },
    onTimeSlider: (hour) => gameScene.setTimeOfDay(hour),
    onToggleAutoCycle: (enabled) => gameScene.setAutoCycle(enabled),
    onToggleMute: () => {
      audio.unlock();
      const muted = audio.toggleMute();
      persistLocal();
      return muted;
    },
    onToggleMusic: () => {
      audio.unlock();
      const enabled = audio.toggleMusic();
      persistLocal();
      hud.showToast(enabled ? 'Musik ambient aktif' : 'Musik ambient dijeda');
      return enabled;
    },
    onTogglePhotoMode: () => togglePhotoMode(),
    onTakeSnapshot: () => {
      const dataUrl = gameScene.captureScreenshotDataUrl();
      const link = document.createElement('a');
      link.download = `aetheris-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    },
    onThemeSelect: (theme) => {
      gliderTheme = theme;
      player.setTheme(theme);
      persistLocal();
    },
    onQualitySelect: (q) => {
      quality = q;
      gameScene.setQuality(q);
      persistLocal();
    },
    onToggleGhost: (enabled) => {
      showGhost = enabled;
      ghost.setEnabled(enabled);
      persistLocal();
    },
    onRespawn: () => player.respawn('manual'),
    onMobileStickChange: (x, y) => input.setVirtualStick(x, y),
    onMobileJumpDown: () => input.triggerMobileJumpDown(),
    onMobileJumpUp: () => input.triggerMobileJumpUp(),
    onMobileAction: () => {
      audio.unlock();
      const fwd = player.getForwardDirection();
      builder.performAction(gameScene.camera, input.pointerNDC, player.position, fwd, true);
    },
    onModalOpenChange: (open) => {
      input.isEnabled = gameStarted && !open;
    },
    onSaveWorld: async (title) => {
      worldTitle = title;
      const result = await saveWorldToCloud({
        shareCode: currentShareCode,
        title,
        objects: builder.serialize(),
        crystalsCollected: crystals.getCollectedCount(),
        bestTimeMs,
      });
      currentShareCode = result.shareCode;
      persistLocal();
      return result;
    },
    onLoadWorld: async (code) => {
      const result = await loadWorldByShareCode(code);
      if (!result.ok || !result.objects || !result.shareCode) {
        return { ok: false, message: result.message };
      }
      worldTitle = result.title || 'Pulau Teman';
      currentShareCode = result.shareCode;
      builder.loadObjects(result.objects, true);
      persistLocal();
      hud.showToast(`Pulau "${worldTitle}" dimuat!`);
      return { ok: true, title: worldTitle, synced: result.synced, message: result.message };
    },
    onFetchLeaderboard: async () => fetchTopLeaderboard(10),
    onSubmitLeaderboard: async (name, timeMs) => submitLeaderboardScore(name, timeMs),
    onResetRun: () => {
      crystals.resetAll();
      world.deactivateBeacon();
      combat.respawnAllEnemies();
      speedrunMs = 0;
      ghost.startRecording();
      ghost.loadPlayback(loadBestGhost());
      player.respawn('manual');
      persistLocal();
      hud.showToast('Petualangan & Speedrun baru dimulai!');
    },
    onClearBuilds: () => {
      builder.clearAll(true);
      audio.playErasePop();
      persistLocal();
      hud.showToast('Semua bangunan dibersihkan.');
    },
  }
);

input.isEnabled = false;

builder.setCallbacks({
  onObjectsChanged: () => persistLocal(),
  onPlace: (_type, pos) => {
    audio.playPlacePop();
    particles.spawnDustPuff(pos, 10, 1.15);
  },
  onErase: (pos) => {
    audio.playErasePop();
    particles.spawnDustPuff(pos, 8, 0.9);
  },
});

player.setCallbacks({
  onJump: (pos) => {
    audio.playJump();
    particles.spawnDustPuff(pos, 7, 0.85);
  },
  onLand: (pos, impactSpeed) => {
    audio.playLandDust(impactSpeed);
    particles.spawnDustPuff(pos, 10, Math.min(1.4, 0.75 + impactSpeed / 22));
  },
  onClimbStep: () => audio.playClimbStep(),
  onGliderToggle: (open) => audio.playGliderOpen(open),
  onSpeedRing: (ringPos) => {
    audio.playBoostRing();
    particles.spawnBoostBurst(ringPos, '#ffe278', 28);
    hud.showToast('⚡ Boost Angin!');
  },
  onDamaged: (hp) => {
    if (hp === 0) hud.showToast('Karakter tumbang — kembali ke Pulau Utama');
  },
  onRespawn: (reason) => {
    audio.playRespawn();
    hud.showToast(reason === 'fall' ? 'Terjatuh ke awan — kembali ke Pulau Utama' : 'Respawn ke Pulau Utama');
  },
});

input.setCallbacks({
  onFirstInteract: () => audio.unlock(),
  onRespawn: () => player.respawn('manual'),
  onTogglePhotoMode: () => togglePhotoMode(),
  onToggleBuild: () => toggleBuildMode(),
  onToggleMap: () => handleToggleMap(),
  onEscape: () => {
    if (hud.isWorldMapOpen()) hud.closeWorldMap();
    else if (hud.isModalOpen()) hud.closeModal();
    else if (hud.isPhotoMode()) togglePhotoMode();
    else if (buildMode) toggleBuildMode();
  },
  onInteract: () => performInteract(),
  onSkill: () => {
    if (!gameStarted || buildMode || hud.isModalOpen() || hud.isPhotoMode()) return;
    combat.triggerSkill(player.activeCharacter, player.position, player.getForwardDirection());
  },
  onRotate: () => {
    if (!gameStarted || hud.isModalOpen() || hud.isPhotoMode()) return;
    if (buildMode) {
      if (builder.activeTool !== 'explore' && builder.activeTool !== 'erase') {
        builder.rotateStep();
        hud.showToast(`Rotasi: ${Math.round((builder.rotationY * 180) / Math.PI)}°`);
      }
    } else {
      // Q triggers Elemental Burst outside Mode Teapot!
      if (!combat.triggerBurst(player.activeCharacter, player.position, player.getForwardDirection())) {
        const energy = Math.round(combat.charStates[player.activeCharacter].energy);
        hud.showToast(`Energi Burst: ${energy}%`);
      }
    }
  },
  onSelectToolIndex: (index) => {
    if (!gameStarted || hud.isModalOpen() || hud.isPhotoMode()) return;
    if (buildMode) {
      const tool = TOOLS[index];
      if (tool) selectTool(tool);
    } else if (index >= 0 && index < PARTY_ORDER.length) {
      switchCharacter(PARTY_ORDER[index]);
    }
  },
  onCanvasClick: () => {
    if (!gameStarted || hud.isModalOpen() || hud.isPhotoMode()) return;
    if (buildMode) {
      if (builder.activeTool !== 'explore') {
        const fwd = player.getForwardDirection();
        builder.performAction(gameScene.camera, input.pointerNDC, player.position, fwd, input.isTouchDevice);
      }
    } else {
      // Left click triggers melee combo attack in Explore/Combat mode
      combat.triggerNormalAttack(player.activeCharacter, player.position, player.getForwardDirection());
    }
  },
});

let lastTime = performance.now();
let hudSyncTimer = 0;

window.addEventListener('resize', () => {
  gameScene.resize();
});

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  updateMaterialUniforms(dt);

  if (gameStarted) {
    player.update(dt, input, world.walkableMeshes, world.updrafts, world.speedRings, world.climbableMeshes);
    player.updateCamera(dt, gameScene.camera, input, false);
    gameScene.updateShadowFocus(player.position);

    const boostFov = player.getBoostFactor() * 9.5 + (player.isGliding && input.sprintHeld ? 3.5 : 0);
    gameScene.setFovBoost(boostFov, dt);

    if (!world.beacon.active && !hud.isModalOpen()) {
      speedrunMs += dt * 1000;
      const sec = speedrunMs / 1000;
      ghost.recordSample(sec, player.position, player.getFacingYaw(), player.isGliding);
      ghost.updatePlayback(sec);
    }

    if (buildMode && !hud.isPhotoMode()) {
      const fwd = player.getForwardDirection();
      builder.updateGhost(gameScene.camera, input.pointerNDC, player.position, fwd, input.isTouchDevice);
    }

    combat.update(dt, player.position, player.activeCharacter);
    exploration.update(dt, combat);
  } else {
    player.updateCamera(dt, gameScene.camera, input, true);
    gameScene.updateShadowFocus(world.beacon.group.position);
    exploration.update(dt, combat);
  }

  gameScene.update(dt);
  const night = gameScene.getNightFactor();
  world.update(dt, night);
  builder.update(dt, night);
  particles.update(dt, night);

  const glidingTips = gameStarted && player.getWingtipPositions(leftTipTmp, rightTipTmp);
  trails.update(
    dt,
    glidingTips,
    leftTipTmp,
    rightTipTmp,
    player.horizontalSpeed,
    player.getBoostFactor()
  );

  if (gameStarted) {
    crystals.update(dt, player.position, night, (count, allCollected, spec) => {
      audio.playCrystalChime(count);
      particles.spawnBoostBurst(new THREE.Vector3(spec.position[0], spec.position[1], spec.position[2]), spec.color, 22);
      persistLocal();
      if (allCollected) {
        world.activateBeacon();
        audio.playBeaconChord();
        if (bestTimeMs === null || speedrunMs < bestTimeMs) {
          bestTimeMs = Math.round(speedrunMs);
          saveBestGhost(ghost.finishRecording());
          persistLocal();
        }
        hud.showVictorySubmit(speedrunMs);
        hud.showToast('8/8 Kristal! Menara Cahaya aktif!');
        setTimeout(() => hud.openModal('leaderboard'), 1300);
      } else {
        hud.showToast(`💎 Kristal ${spec.label} (${count}/8)`);
      }
    });

    // Update smooth floating world-space overlays every frame
    hud.updateWorldOverlays({
      staminaAnchor: player.projectStaminaAnchor(gameScene.camera),
      stamina: player.stamina,
      maxStamina: player.maxStamina,
      staminaDepleted: player.staminaDepleted,
      enemies: combat.getEnemyHudInfos(gameScene.camera, player.position),
      popups: combat.getProjectedPopups(gameScene.camera),
    });

    audio.updateWind(player.horizontalSpeed, player.isGliding, player.isInUpdraft);
    audio.updateMusic(dt, night);
  }

  hudSyncTimer += dt;
  if (hudSyncTimer >= 0.08) {
    hudSyncTimer = 0;

    const nearest = crystals.getNearestUncollected(player.position);
    let compass: { label: string; distance: number; angleDeg: number } | null = null;
    if (nearest) {
      const dx = nearest.spec.position[0] - player.position.x;
      const dz = nearest.spec.position[2] - player.position.z;
      const worldAngle = Math.atan2(dx, -dz);
      const camForwardYaw = -input.cameraYaw;
      compass = {
        label: nearest.spec.label,
        distance: nearest.distance,
        angleDeg: ((worldAngle - camForwardYaw) * 180) / Math.PI,
      };
    }

    hud.updateStats({
      crystals: crystals.getCollectedCount(),
      totalCrystals: crystals.totalCount,
      aetherGems: exploration.aetherGems,
      timerMs: speedrunMs,
      islandName: world.getNearestIslandName(player.position),
      beaconActive: world.beacon.active,
      hour: gameScene.getTimeOfDay(),
      autoCycle: gameScene.isAutoCycle(),
      compass,
    });

    hud.updateCombatHud(player.activeCharacter, combat.charStates, player.hp, player.maxHp);

    currentInteraction = exploration.getNearbyInteraction(
      player.position,
      combat,
      crystals.getCollectedCount()
    );
    hud.updateInteractPrompt(currentInteraction);

    hud.drawMinimap({
      islands: world.islands,
      waypoints: exploration.getWaypointList(),
      crystals: CRYSTAL_SPECS,
      collectedCrystalIds: new Set(crystals.getCollectedIds()),
      playerPos: { x: player.position.x, z: player.position.z },
      cameraYaw: input.cameraYaw,
    });
  }

  input.resetTransient();
  gameScene.render();
}

requestAnimationFrame(animate);
