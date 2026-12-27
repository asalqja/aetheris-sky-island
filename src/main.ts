import './style.css';
import { GameScene } from './game/scene';
import { GameWorld } from './game/world';
import { InputManager } from './game/input';
import { PlayerController } from './game/player';
import { ProceduralAudio } from './game/audio';
import { CrystalManager } from './game/crystals';
import { BuildTool, SandboxBuilder } from './game/builder';
import { GameHud } from './ui/hud';
import {
  loadLocalWorld,
  saveLocalWorld,
} from './services/storage';
import {
  fetchTopLeaderboard,
  isSupabaseConfigured,
  loadWorldByShareCode,
  saveWorldToCloud,
  submitLeaderboardScore,
} from './services/supabase';

const TOOLS: BuildTool[] = ['explore', 'tree', 'lantern', 'bridge', 'garden_rock', 'erase'];

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const savedState = loadLocalWorld();

const gameScene = new GameScene(canvas);
const world = new GameWorld(gameScene.scene);
const input = new InputManager(canvas);
const audio = new ProceduralAudio();
audio.setMuted(savedState.muted);

const crystals = new CrystalManager(gameScene.scene);
crystals.restoreCollectedIds(savedState.collectedCrystals);
if (crystals.getCollectedCount() === crystals.totalCount) {
  world.activateBeacon();
}

const builder = new SandboxBuilder(gameScene.scene, world);
builder.loadObjects(savedState.objects, false);

const player = new PlayerController(gameScene.scene);

let gameStarted = false;
let speedrunMs = 0;
let bestTimeMs: number | null = savedState.bestTimeMs;
let worldTitle = savedState.title;
let currentShareCode: string | null = savedState.shareCode;

function persistLocal(): void {
  saveLocalWorld({
    title: worldTitle,
    shareCode: currentShareCode,
    objects: builder.serialize(),
    collectedCrystals: crystals.getCollectedIds(),
    bestTimeMs,
    muted: audio.isMuted(),
    updatedAt: new Date().toISOString(),
  });
}

function selectTool(tool: BuildTool): void {
  builder.setTool(tool);
  hud.setActiveTool(tool);
  if (tool !== 'explore') {
    const labelMap: Record<BuildTool, string> = {
      explore: 'Jelajah',
      tree: 'Pohon',
      lantern: 'Lentera',
      bridge: 'Jembatan',
      garden_rock: 'Batu Taman',
      erase: 'Hapus Objek',
    };
    hud.showToast(`Alat: ${labelMap[tool]}`);
  }
}

const hud = new GameHud(
  hudRoot,
  {
    isTouch: input.isTouchDevice,
    initialTitle: worldTitle,
    initialShareCode: currentShareCode,
    initialMuted: audio.isMuted(),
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
  onPlace: () => audio.playPlacePop(),
  onErase: () => audio.playErasePop(),
});

player.setCallbacks({
  onJump: () => audio.playJump(),
  onGliderToggle: (open) => audio.playGliderOpen(open),
  onRespawn: (reason) => {
    audio.playRespawn();
    if (reason === 'fall') {
      hud.showToast('Terjatuh ke awan — kembali ke Pulau Utama');
    } else {
      hud.showToast('Respawn ke Pulau Utama');
    }
  },
});

input.setCallbacks({
  onFirstInteract: () => audio.unlock(),
  onRespawn: () => player.respawn('manual'),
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
    if (!gameStarted || hud.isModalOpen()) return;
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

  if (gameStarted) {
    player.update(dt, input, world.walkableMeshes, world.updrafts);
    player.updateCamera(dt, gameScene.camera, input, false);
    if (!world.beacon.active && !hud.isModalOpen()) {
      speedrunMs += dt * 1000;
    }
    const fwd = player.getForwardDirection();
    builder.updateGhost(gameScene.camera, input.pointerNDC, player.position, fwd, input.isTouchDevice);
  } else {
    player.updateCamera(dt, gameScene.camera, input, true);
  }

  gameScene.update(dt);
  const night = gameScene.getNightFactor();
  world.update(dt, night);
  builder.update(dt, night);

  if (gameStarted) {
    crystals.update(dt, player.position, night, (count, allCollected, spec) => {
      audio.playCrystalChime(count);
      persistLocal();
      if (allCollected) {
        world.activateBeacon();
        audio.playBeaconChord();
        if (bestTimeMs === null || speedrunMs < bestTimeMs) {
          bestTimeMs = Math.round(speedrunMs);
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
  }

  hudSyncTimer += dt;
  if (hudSyncTimer >= 0.08) {
    hudSyncTimer = 0;
    hud.updateStats({
      crystals: crystals.getCollectedCount(),
      totalCrystals: crystals.totalCount,
      timerMs: speedrunMs,
      islandName: world.getNearestIslandName(player.position),
      beaconActive: world.beacon.active,
      objectCount: builder.getCount(),
      hour: gameScene.getTimeOfDay(),
      autoCycle: gameScene.isAutoCycle(),
    });
  }

  input.resetTransient();
  gameScene.render();
}

requestAnimationFrame(animate);
