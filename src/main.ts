import * as THREE from 'three';
import './style.css';
import { GameScene, GraphicsQuality } from './game/scene';
import { GameWorld } from './game/world';
import { InputManager } from './game/input';
import { GliderThemeId, PlayerController } from './game/player';
import { ProceduralAudio } from './game/audio';
import { CrystalManager } from './game/crystals';
import { BuildTool, SandboxBuilder } from './game/builder';
import { AtmosphericParticles, WingtipTrails } from './game/particles';
import { SpeedrunGhost } from './game/ghost';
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

const player = new PlayerController(gameScene.scene);
player.setTheme(savedState.gliderTheme);

const ghost = new SpeedrunGhost(gameScene.scene);
ghost.setEnabled(savedState.showGhost);
ghost.loadPlayback(loadBestGhost());

let gameStarted = false;
let speedrunMs = 0;
let bestTimeMs: number | null = savedState.bestTimeMs;
let worldTitle = savedState.title;
let currentShareCode: string | null = savedState.shareCode;
let gliderTheme: GliderThemeId = savedState.gliderTheme;
let quality: GraphicsQuality = savedState.quality;
let showGhost = savedState.showGhost;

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

function togglePhotoMode(): void {
  if (!gameStarted || hud.isModalOpen()) return;
  const next = !hud.isPhotoMode();
  hud.setPhotoMode(next);
  if (next) {
    builder.setTool('explore');
    hud.setActiveTool('explore');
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
      hud.showToast('Selamat menjelajah Aetheris!');
    },
    onToolSelect: (tool) => selectTool(tool),
    onRotate: () => {
      if (builder.activeTool !== 'explore' && builder.activeTool !== 'erase') {
        builder.rotateStep();
      }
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
        return {
          ok: false,
          message: result.message,
        };
      }
      worldTitle = result.title || 'Pulau Teman';
      currentShareCode = result.shareCode;
      builder.loadObjects(result.objects, true);
      persistLocal();
      hud.showToast(`Pulau "${worldTitle}" dimuat!`);
      return {
        ok: true,
        title: worldTitle,
        synced: result.synced,
        message: result.message,
      };
    },
    onFetchLeaderboard: async () => fetchTopLeaderboard(10),
    onSubmitLeaderboard: async (name, timeMs) => submitLeaderboardScore(name, timeMs),
    onResetRun: () => {
      crystals.resetAll();
      world.deactivateBeacon();
      speedrunMs = 0;
      ghost.startRecording();
      ghost.loadPlayback(loadBestGhost());
      player.respawn('manual');
      persistLocal();
      hud.showToast('Speedrun baru dimulai!');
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
  onGliderToggle: (open) => audio.playGliderOpen(open),
  onSpeedRing: (ringPos) => {
    audio.playBoostRing();
    particles.spawnBoostBurst(ringPos, '#ffe278', 28);
    hud.showToast('⚡ Boost Angin!');
  },
  onRespawn: (reason) => {
    audio.playRespawn();
    hud.showToast(
      reason === 'fall'
        ? 'Terjatuh ke awan — kembali ke Pulau Utama'
        : 'Respawn ke Pulau Utama'
    );
  },
});

input.setCallbacks({
  onFirstInteract: () => audio.unlock(),
  onRespawn: () => player.respawn('manual'),
  onTogglePhotoMode: () => togglePhotoMode(),
  onToggleBuild: () => {
    if (builder.activeTool === 'explore') {
      selectTool('bridge');
    } else {
      selectTool('explore');
    }
  },
  onRotate: () => {
    if (builder.activeTool !== 'explore' && builder.activeTool !== 'erase') {
      builder.rotateStep();
      hud.showToast(`Rotasi: ${Math.round((builder.rotationY * 180) / Math.PI)}°`);
    }
  },
  onSelectToolIndex: (index) => {
    const tool = TOOLS[index];
    if (tool) selectTool(tool);
  },
  onCanvasClick: () => {
    if (!gameStarted || hud.isModalOpen() || hud.isPhotoMode()) return;
    if (builder.activeTool !== 'explore') {
      const fwd = player.getForwardDirection();
      builder.performAction(gameScene.camera, input.pointerNDC, player.position, fwd, input.isTouchDevice);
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
    player.update(dt, input, world.walkableMeshes, world.updrafts, world.speedRings);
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

    if (!hud.isPhotoMode()) {
      const fwd = player.getForwardDirection();
      builder.updateGhost(gameScene.camera, input.pointerNDC, player.position, fwd, input.isTouchDevice);
    }
  } else {
    player.updateCamera(dt, gameScene.camera, input, true);
    gameScene.updateShadowFocus(world.beacon.group.position);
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
    audio.updateWind(player.horizontalSpeed, player.isGliding, player.isInUpdraft);
    audio.updateMusic(dt, night);
  }

  hudSyncTimer += dt;
  if (hudSyncTimer >= 0.08) {
    hudSyncTimer = 0;

    // Compute camera-relative bearing angle for Crystal Compass
    const nearest = crystals.getNearestUncollected(player.position);
    let compass: { label: string; distance: number; angleDeg: number } | null = null;
    if (nearest) {
      const dx = nearest.spec.position[0] - player.position.x;
      const dz = nearest.spec.position[2] - player.position.z;
      const worldAngle = Math.atan2(dx, -dz); // 0 = -Z (north)
      const camForwardYaw = -input.cameraYaw; // matches camera look direction
      const relAngle = worldAngle - camForwardYaw;
      compass = {
        label: nearest.spec.label,
        distance: nearest.distance,
        angleDeg: (relAngle * 180) / Math.PI,
      };
    }

    hud.updateStats({
      crystals: crystals.getCollectedCount(),
      totalCrystals: crystals.totalCount,
      timerMs: speedrunMs,
      islandName: world.getNearestIslandName(player.position),
      beaconActive: world.beacon.active,
      objectCount: builder.getCount(),
      hour: gameScene.getTimeOfDay(),
      autoCycle: gameScene.isAutoCycle(),
      compass,
    });
  }

  input.resetTransient();
  gameScene.render();
}

requestAnimationFrame(animate);
