import { BuildTool } from '../game/builder';
import {
  CharacterCombatState,
  DamagePopup,
  EnemyHudInfo,
} from '../game/combat';
import { NearbyInteraction, WaypointSpec } from '../game/exploration';
import {
  CharacterId,
  ElementType,
  GLIDER_THEMES,
  GliderThemeId,
  PARTY_CHARACTERS,
  PARTY_ORDER,
} from '../game/player';
import { GraphicsQuality } from '../game/scene';
import {
  formatClockHour,
  formatTimeMs,
  LeaderboardEntry,
} from '../services/storage';
import { IslandMeta } from '../game/world';
import { CrystalSpec } from '../game/crystals';

export interface HudCallbacks {
  onStartGame: () => void;
  onToolSelect: (tool: BuildTool) => void;
  onToggleBuildMode: () => void;
  onRotate: () => void;
  onSwitchCharacter: (id: CharacterId) => void;
  onAttack: () => void;
  onSkill: () => void;
  onBurst: () => void;
  onInteract: () => void;
  onToggleMap: () => void;
  onTeleportWaypoint: (wpId: string) => void;
  onTimeSlider: (hour: number) => void;
  onToggleAutoCycle: (enabled: boolean) => void;
  onToggleMute: () => boolean;
  onToggleMusic: () => boolean;
  onRespawn: () => void;
  onTogglePhotoMode: () => void;
  onTakeSnapshot: () => void;
  onThemeSelect: (theme: GliderThemeId) => void;
  onQualitySelect: (quality: GraphicsQuality) => void;
  onToggleGhost: (enabled: boolean) => void;
  onMobileStickChange: (x: number, y: number) => void;
  onMobileJumpDown: () => void;
  onMobileJumpUp: () => void;
  onMobileAction: () => void;
  onModalOpenChange: (open: boolean) => void;
  onSaveWorld: (title: string) => Promise<{
    shareCode: string;
    synced: boolean;
    message: string;
  }>;
  onLoadWorld: (code: string) => Promise<{
    ok: boolean;
    title?: string;
    synced?: boolean;
    message: string;
  }>;
  onFetchLeaderboard: () => Promise<{
    entries: LeaderboardEntry[];
    synced: boolean;
  }>;
  onSubmitLeaderboard: (
    name: string,
    timeMs: number
  ) => Promise<{
    ok: boolean;
    synced: boolean;
    entries: LeaderboardEntry[];
    message: string;
  }>;
  onResetRun: () => void;
  onClearBuilds: () => void;
}

const TOOL_ITEMS: { id: BuildTool; key: string; label: string; icon: string; danger?: boolean }[] = [
  { id: 'explore', key: '1', label: 'Jelajah', icon: '🧭' },
  { id: 'tree', key: '2', label: 'Pohon', icon: '🌲' },
  { id: 'lantern', key: '3', label: 'Lentera', icon: '🏮' },
  { id: 'bridge', key: '4', label: 'Jembatan', icon: '🌉' },
  { id: 'ramp', key: '5', label: 'Tangga', icon: '📐' },
  { id: 'tent', key: '6', label: 'Tenda', icon: '⛺' },
  { id: 'windmill', key: '7', label: 'Kincir', icon: '🌀' },
  { id: 'fence', key: '8', label: 'Pagar', icon: '🚧' },
  { id: 'garden_rock', key: '9', label: 'Batu', icon: '🪨' },
  { id: 'erase', key: '0', label: 'Hapus', icon: '🧹', danger: true },
];

const ELEMENT_EMOJI: Record<ElementType, string> = {
  anemo: '🍃',
  pyro: '🔥',
  hydro: '💧',
};

type ModalTab = 'save' | 'load' | 'leaderboard' | 'style';
const THEME_LIST: GliderThemeId[] = ['classic', 'sakura', 'sunset', 'night'];

export class GameHud {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private readonly isTouch: boolean;
  private readonly cloudConfigured: boolean;

  private startOverlay!: HTMLElement;
  private gameplayHud!: HTMLElement;
  private photoBar!: HTMLElement;
  private worldOverlay!: HTMLElement;

  // Minimap & World Map
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private worldMapModal!: HTMLElement;
  private worldMapPinsContainer!: HTMLElement;

  // Top stats
  private crystalText!: HTMLElement;
  private gemsText!: HTMLElement;
  private timerText!: HTMLElement;
  private islandText!: HTMLElement;
  private beaconBadge!: HTMLElement;

  private compassPill!: HTMLElement;
  private compassArrow!: SVGElement;
  private compassLabel!: HTMLElement;

  private clockIcon!: HTMLElement;
  private clockText!: HTMLElement;
  private timeSlider!: HTMLInputElement;
  private autoCycleBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private musicBtn!: HTMLButtonElement;

  // Bottom bar (Explore vs Mode Teapot)
  private exploreBottomBar!: HTMLElement;
  private teapotDockBar!: HTMLElement;
  private hpFill!: HTMLElement;
  private hpText!: HTMLElement;
  private activeCharLabel!: HTMLElement;
  private interactPrompt!: HTMLButtonElement;
  private rotateBtn!: HTMLButtonElement;
  private toolButtons = new Map<BuildTool, HTMLButtonElement>();

  // Skill / Burst & Party Roster
  private skillBtn!: HTMLButtonElement;
  private skillCdLabel!: HTMLElement;
  private skillIcon!: HTMLElement;
  private burstBtn!: HTMLButtonElement;
  private burstRing!: HTMLElement;
  private burstCdLabel!: HTMLElement;
  private burstIcon!: HTMLElement;
  private partyCards = new Map<CharacterId, HTMLButtonElement>();
  private partyBurstDots = new Map<CharacterId, HTMLElement>();

  // Mobile
  private mobileActionBtn!: HTMLButtonElement;
  private mobileJumpBtn!: HTMLButtonElement;

  // Pooled floating world overlays
  private staminaWheel!: HTMLElement;
  private staminaArc!: SVGCircleElement;
  private enemyBarPool: HTMLElement[] = [];
  private popupPool: HTMLElement[] = [];

  private toastStack!: HTMLElement;
  private modalBackdrop!: HTMLElement;
  private modalTabBtns = new Map<ModalTab, HTMLButtonElement>();
  private modalTabPanels = new Map<ModalTab, HTMLElement>();

  private titleInput!: HTMLInputElement;
  private saveStatusText!: HTMLElement;
  private shareCodeDisplay!: HTMLElement;
  private shareCodeBox!: HTMLElement;
  private saveBtn!: HTMLButtonElement;
  private copyCodeBtn!: HTMLButtonElement;

  private loadCodeInput!: HTMLInputElement;
  private loadStatusText!: HTMLElement;
  private loadBtn!: HTMLButtonElement;

  private leaderboardList!: HTMLElement;
  private leaderboardSourceBadge!: HTMLElement;
  private submitScoreCard!: HTMLElement;
  private playerNameInput!: HTMLInputElement;
  private submitScoreBtn!: HTMLButtonElement;
  private submitScoreStatus!: HTMLElement;
  private finalTimeText!: HTMLElement;

  private themeBtns = new Map<GliderThemeId, HTMLButtonElement>();
  private qualityBtns = new Map<GraphicsQuality, HTMLButtonElement>();
  private ghostToggleBtn!: HTMLButtonElement;

  private currentShareCode: string | null = null;
  private completedTimeMs: number | null = null;
  private scoreSubmitted = false;
  private modalOpen = false;
  private worldMapOpen = false;
  private photoMode = false;
  private buildMode = false;
  private stickActive = false;
  private stickPointerId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private confirmClear = false;
  private confirmReset = false;

  constructor(
    root: HTMLElement,
    options: {
      isTouch: boolean;
      initialTitle: string;
      initialShareCode: string | null;
      initialMuted: boolean;
      initialMusicEnabled: boolean;
      initialTheme: GliderThemeId;
      initialQuality: GraphicsQuality;
      initialShowGhost: boolean;
      initialCharacter: CharacterId;
      initialHour: number;
      initialAutoCycle: boolean;
      cloudConfigured: boolean;
    },
    callbacks: HudCallbacks
  ) {
    this.root = root;
    this.callbacks = callbacks;
    this.isTouch = options.isTouch;
    this.cloudConfigured = options.cloudConfigured;
    this.currentShareCode = options.initialShareCode;

    this.render(options);
    this.initPools();
    this.bindEvents();
    this.setActiveCharacter(options.initialCharacter);
  }

  private render(options: {
    initialTitle: string;
    initialShareCode: string | null;
    initialMuted: boolean;
    initialMusicEnabled: boolean;
    initialTheme: GliderThemeId;
    initialQuality: GraphicsQuality;
    initialShowGhost: boolean;
    initialHour: number;
    initialAutoCycle: boolean;
  }): void {
    const cloudBadge = this.cloudConfigured
      ? `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">● Supabase Cloud</span>`
      : `<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">● Mode Lokal (localStorage)</span>`;

    this.root.innerHTML = `
      <!-- WORLD-SPACE FLOATING OVERLAY (Stamina Wheel, Enemy Bars, Damage Popups) -->
      <div id="world-overlay" class="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        <div id="stamina-wheel" class="fixed hidden -translate-x-1/2 -translate-y-1/2">
          <svg viewBox="0 0 44 44" class="h-11 w-11 -rotate-90 drop-shadow-md">
            <circle cx="22" cy="22" r="16" fill="rgba(15,23,42,0.45)" stroke="rgba(255,255,255,0.28)" stroke-width="5" />
            <circle id="stamina-arc" cx="22" cy="22" r="16" fill="none" stroke="#36d6b4" stroke-width="5" stroke-linecap="round" stroke-dasharray="100.53" stroke-dashoffset="0" />
          </svg>
        </div>
      </div>

      <!-- START SCREEN OVERLAY -->
      <div id="start-overlay" class="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-4 transition-opacity duration-500">
        <div class="glass-panel-strong w-full max-w-md rounded-3xl p-6 text-slate-800 sm:p-8">
          <div class="mb-4 flex items-center justify-between gap-2">
            <span class="rounded-full bg-teal-600/12 px-3 py-1 text-xs font-semibold text-teal-800">Genshin-Style Edition</span>
            ${cloudBadge}
          </div>
          <h1 class="font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Aetheris
          </h1>
          <p class="font-display mt-0.5 text-base font-semibold text-teal-700">
            Pulau Melayang, Elemen &amp; Glider
          </p>
          <p class="mt-3 text-sm leading-relaxed text-slate-600">
            Jelajahi 8 pulau Mondstadt-style dengan rumput bergoyang &amp; awan raymarched, panjat tebing, mainkan 3 karakter elemen (Anemo, Pyro, Hydro), kalahkan penjaga peti harta, dan bangun pulaumu di Mode Teapot!
          </p>

          <div class="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-900/[0.04] p-3 text-xs text-slate-700">
            <div><strong class="font-semibold text-slate-900">WASD / Panah</strong> — Jalan &amp; Panjat</div>
            <div><strong class="font-semibold text-slate-900">Space</strong> — Lompat / Glider</div>
            <div><strong class="font-semibold text-slate-900">Klik / E / Q</strong> — Serang / Skill / Burst</div>
            <div><strong class="font-semibold text-slate-900">1–3</strong> — Ganti Karakter</div>
            <div><strong class="font-semibold text-slate-900">F / M</strong> — Interaksi / Peta</div>
            <div><strong class="font-semibold text-slate-900">B / P</strong> — Mode Teapot / Foto</div>
          </div>

          <button
            id="btn-start-game"
            type="button"
            class="font-display mt-6 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-teal-700 px-5 py-3.5 text-base font-bold text-white shadow-lg shadow-teal-900/20 transition hover:bg-teal-800 active:scale-[0.98]"
          >
            <span>Mulai Petualangan</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <!-- PHOTO MODE FLOATING BAR -->
      <div id="photo-bar" class="pointer-events-auto fixed right-4 bottom-4 z-30 hidden items-center gap-2">
        <button
          id="btn-take-snapshot"
          type="button"
          class="cursor-pointer rounded-2xl border border-white/40 bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-lg transition hover:bg-teal-800 active:scale-95"
        >
          📸 Ambil Foto PNG
        </button>
        <button
          id="btn-exit-photo"
          type="button"
          class="glass-panel cursor-pointer rounded-2xl px-4 py-2.5 text-xs font-bold text-slate-800 shadow-lg transition hover:bg-white/95 active:scale-95"
        >
          Keluar (P)
        </button>
      </div>

      <!-- ACTIVE GAMEPLAY HUD -->
      <div id="gameplay-hud" class="pointer-events-none fixed inset-0 z-20 hidden flex-col justify-between p-3 sm:p-4">
        <!-- TOP BAR -->
        <div class="flex flex-wrap items-start justify-between gap-2.5">
          <!-- Top-Left: Circular Mini-Map + Stats -->
          <div class="pointer-events-auto flex items-start gap-2.5">
            <button
              id="btn-open-map"
              type="button"
              title="Buka Peta Dunia & Fast Travel (M)"
              class="minimap-frame relative h-[96px] w-[96px] shrink-0 cursor-pointer overflow-hidden rounded-full bg-slate-900/65 transition hover:scale-[1.03] sm:h-[112px] sm:w-[112px]"
            >
              <canvas id="minimap-canvas" width="112" height="112" class="h-full w-full"></canvas>
              <span class="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/75 px-1.5 py-0.2 text-[9px] font-bold text-white">M</span>
            </button>

            <div class="flex flex-col gap-1.5 pt-0.5">
              <div class="glass-panel flex items-center gap-2.5 rounded-2xl px-3 py-1.5">
                <div class="flex items-center gap-1" title="Kristal Cahaya">
                  <span class="text-sm">💎</span>
                  <span id="hud-crystals" class="font-display text-xs font-bold text-slate-900 sm:text-sm">0 / 8</span>
                </div>
                <div class="h-3.5 w-px bg-slate-300/80"></div>
                <div class="flex items-center gap-1" title="Aether Gems">
                  <span class="text-sm">✦</span>
                  <span id="hud-gems" class="font-display text-xs font-bold text-amber-700 sm:text-sm">0</span>
                </div>
                <div class="hidden h-3.5 w-px bg-slate-300/80 sm:block"></div>
                <div class="hidden items-center gap-1 sm:flex" title="Timer Speedrun">
                  <span class="text-xs">⏱</span>
                  <span id="hud-timer" class="font-mono text-xs font-bold tabular-nums text-slate-800">00:00.0</span>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                <span id="hud-island" class="glass-panel inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  <span class="inline-block h-1.5 w-1.5 rounded-full bg-teal-600"></span>
                  Pulau Utama
                </span>
                <span id="hud-beacon-badge" class="beacon-badge-active hidden items-center gap-1 rounded-full bg-amber-400/95 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                  ✦ Menara Aktif!
                </span>
              </div>
            </div>
          </div>

          <!-- Top-Center Crystal Compass -->
          <div id="compass-pill" class="glass-panel pointer-events-none hidden items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold text-slate-800 lg:flex">
            <svg id="compass-arrow" viewBox="0 0 24 24" class="h-4 w-4 shrink-0 text-teal-700 transition-transform duration-75" fill="currentColor">
              <path d="M12 2L19 20L12 16L5 20L12 2Z" />
            </svg>
            <span id="compass-label" class="whitespace-nowrap">Kristal Terdekat</span>
          </div>

          <!-- Top-Right Controls & Time -->
          <div class="pointer-events-auto flex flex-col items-end gap-2">
            <div class="flex items-center gap-1.5">
              <button
                id="btn-toggle-teapot"
                type="button"
                title="Mode Teapot / Bangun Sandbox (B)"
                class="glass-panel cursor-pointer rounded-xl px-2.5 py-2 text-xs font-bold text-teal-800 transition hover:bg-white/95 active:scale-95"
              >
                🏠 <span class="hidden sm:inline">Teapot (B)</span>
              </button>
              <button
                id="btn-share-modal"
                type="button"
                class="glass-panel cursor-pointer rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-white/95 active:scale-95"
              >
                ☁ <span class="hidden sm:inline">Menu</span>
              </button>
              <button id="btn-photo-mode" type="button" title="Mode Foto (P)" class="glass-panel cursor-pointer rounded-xl px-2.5 py-2 text-sm leading-none transition hover:bg-white/95 active:scale-95">📷</button>
              <button id="btn-respawn" type="button" title="Respawn (R)" class="glass-panel cursor-pointer rounded-xl px-2 py-2 text-xs font-bold text-slate-700 transition hover:bg-white/95 active:scale-95">↺</button>
              <button id="btn-music" type="button" title="Musik Ambient" class="glass-panel cursor-pointer rounded-xl px-2 py-2 text-sm leading-none transition hover:bg-white/95 active:scale-95">${options.initialMusicEnabled ? '🎵' : '🔕'}</button>
              <button id="btn-mute" type="button" title="Suara" class="glass-panel cursor-pointer rounded-xl px-2 py-2 text-sm leading-none transition hover:bg-white/95 active:scale-95">${options.initialMuted ? '🔇' : '🔊'}</button>
            </div>

            <div class="glass-panel flex items-center gap-2 rounded-2xl px-3 py-1.5">
              <span id="hud-clock-icon" class="text-sm leading-none">☀️</span>
              <span id="hud-clock-text" class="w-10 font-mono text-[11px] font-bold tabular-nums text-slate-700">${formatClockHour(options.initialHour)}</span>
              <input id="time-slider" type="range" min="0" max="24" step="0.1" value="${options.initialHour.toFixed(1)}" aria-label="Waktu Siang Malam" class="aetheris-slider w-20 sm:w-24" />
              <button
                id="btn-auto-cycle"
                type="button"
                data-active="${options.initialAutoCycle ? 'true' : 'false'}"
                class="cursor-pointer rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${options.initialAutoCycle ? 'bg-teal-700 text-white' : 'bg-slate-200/80 text-slate-600'}"
              >Auto</button>
            </div>
          </div>
        </div>

        <!-- RIGHT-SIDE PARTY ROSTER (1-3) -->
        <div id="party-roster" class="pointer-events-auto fixed top-1/2 right-3 hidden -translate-y-1/2 flex-col gap-2 sm:flex">
          ${PARTY_ORDER.map((id, idx) => {
            const c = PARTY_CHARACTERS[id];
            return `
              <button
                type="button"
                data-char="${id}"
                class="party-card glass-panel flex w-32 cursor-pointer items-center justify-between gap-2 rounded-2xl border-2 border-transparent px-2.5 py-2 text-left transition hover:bg-white/95"
              >
                <div class="flex items-center gap-2">
                  <span class="flex h-7 w-7 items-center justify-center rounded-full text-sm shadow-inner" style="background:${c.elementColor}33; color:${c.elementColor}">
                    ${ELEMENT_EMOJI[c.element]}
                  </span>
                  <div>
                    <div class="font-display text-xs font-extrabold leading-tight text-slate-900">${c.name}</div>
                    <div class="text-[9px] font-semibold uppercase tracking-wide text-slate-500">${c.element}</div>
                  </div>
                </div>
                <div class="flex flex-col items-end gap-1">
                  <span class="rounded bg-slate-900/10 px-1.5 text-[9px] font-bold text-slate-600">${idx + 1}</span>
                  <span data-burst-dot="${id}" class="hidden h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24]"></span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <!-- CENTER-BOTTOM TOASTS -->
        <div id="toast-stack" class="pointer-events-none fixed bottom-36 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5"></div>

        <!-- BOTTOM SECTION: EXPLORE/COMBAT BAR OR MODE TEAPOT DOCK -->
        <div class="flex flex-col items-center gap-2 pb-1">
          <!-- Contextual [F] Interaction Prompt -->
          <button
            id="btn-interact-prompt"
            type="button"
            class="pointer-events-auto glass-panel-strong hidden cursor-pointer items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold text-slate-900 shadow-lg transition hover:scale-105"
          >
            <span class="rounded-md bg-teal-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">F</span>
            <span id="interact-label">Interaksi</span>
          </button>

          <!-- Explore/Combat Bottom Bar -->
          <div id="explore-bottom-bar" class="pointer-events-auto flex w-full items-end justify-between gap-3">
            <div class="w-12 hidden sm:block"></div>

            <!-- Player HP Bar -->
            <div class="glass-panel mx-auto flex w-full max-w-[260px] flex-col gap-1 rounded-2xl px-3.5 py-2 sm:max-w-[300px]">
              <div class="flex items-center justify-between text-[11px] font-bold">
                <span id="hud-active-char" class="text-slate-900">Kael • Anemo</span>
                <span id="hud-hp-text" class="font-mono text-emerald-700">100 / 100</span>
              </div>
              <div class="h-2.5 w-full overflow-hidden rounded-full bg-slate-900/15">
                <div id="hud-hp-fill" class="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-150" style="width:100%"></div>
              </div>
            </div>

            <!-- Skill (E) & Burst (Q) Circular Buttons -->
            <div class="flex items-end gap-2.5">
              <button
                id="btn-attack"
                type="button"
                title="Serang (Klik Kiri)"
                class="skill-orb flex h-12 w-12 cursor-pointer flex-col items-center justify-center rounded-full bg-slate-900/55 text-white sm:hidden"
              >
                <span class="text-base leading-none">⚔</span>
              </button>

              <button
                id="btn-skill"
                type="button"
                title="Elemental Skill (E)"
                class="skill-orb relative flex h-13 w-13 cursor-pointer flex-col items-center justify-center rounded-full bg-slate-900/60 text-white"
              >
                <span id="skill-icon" class="text-lg leading-none">🍃</span>
                <span class="absolute -bottom-1 rounded bg-slate-900/90 px-1.5 font-mono text-[9px] font-bold text-white">E</span>
                <span id="skill-cd" class="absolute inset-0 hidden items-center justify-center rounded-full bg-slate-950/70 font-mono text-xs font-extrabold text-white"></span>
              </button>

              <div id="burst-ring" class="rounded-full p-[3px]" style="background: conic-gradient(#36d6b4 40%, rgba(255,255,255,0.22) 0)">
                <button
                  id="btn-burst"
                  type="button"
                  title="Elemental Burst (Q)"
                  class="skill-orb relative flex h-15 w-15 cursor-pointer flex-col items-center justify-center rounded-full bg-slate-900/70 text-white"
                >
                  <span id="burst-icon" class="text-xl leading-none">✨</span>
                  <span class="absolute -bottom-1 rounded bg-slate-900/90 px-1.5 font-mono text-[9px] font-bold text-white">Q</span>
                  <span id="burst-cd" class="absolute inset-0 hidden items-center justify-center rounded-full bg-slate-950/70 font-mono text-xs font-extrabold text-white"></span>
                </button>
              </div>
            </div>
          </div>

          <!-- Mode Teapot Sandbox Dock (Hidden until B / Teapot clicked) -->
          <div id="teapot-dock-bar" class="hidden flex-col items-center gap-2">
            <div class="pointer-events-auto flex items-center gap-2">
              <button id="btn-rotate" type="button" class="glass-panel hidden cursor-pointer items-center gap-1 rounded-full px-3.5 py-1 text-xs font-bold text-slate-800 hover:bg-white/95 active:scale-95">
                ⟳ Putar 45° (Q)
              </button>
              <button id="btn-exit-teapot" type="button" class="cursor-pointer rounded-full bg-teal-700 px-3.5 py-1 text-xs font-bold text-white shadow-md hover:bg-teal-800">
                ✕ Selesai Bangun (B)
              </button>
            </div>
            <div class="pointer-events-auto glass-panel flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1.5">
              ${TOOL_ITEMS.map(
                (item) => `
                <button
                  type="button"
                  data-tool="${item.id}"
                  data-active="${item.id === 'explore' ? 'true' : 'false'}"
                  ${item.danger ? 'data-danger="true"' : ''}
                  class="tool-btn flex shrink-0 cursor-pointer flex-col items-center rounded-xl border border-transparent px-2 py-1.5 text-slate-700 sm:min-w-[58px] sm:px-2.5"
                >
                  <span class="text-base leading-none">${item.icon}</span>
                  <span class="mt-1 whitespace-nowrap text-[10px] font-bold leading-none">${item.label}</span>
                  <span class="mt-0.5 hidden text-[9px] opacity-65 sm:inline">${item.key}</span>
                </button>
              `
              ).join('')}
            </div>
          </div>
        </div>

        <!-- MOBILE VIRTUAL CONTROLS -->
        <div id="mobile-controls" class="${this.isTouch ? 'flex' : 'hidden'} pointer-events-none fixed inset-x-0 bottom-24 z-10 items-end justify-between px-4">
          <div id="virtual-joystick" class="pointer-events-auto relative flex h-24 w-24 touch-none items-center justify-center rounded-full border border-white/70 bg-white/35 backdrop-blur-sm">
            <div id="virtual-knob" class="h-10 w-10 rounded-full border border-white/90 bg-teal-700/85 shadow-md"></div>
          </div>
          <div class="pointer-events-auto flex flex-col gap-2">
            <button id="btn-mobile-action" type="button" class="hidden h-12 rounded-2xl border border-white/70 bg-amber-500/90 px-4 text-xs font-bold text-white shadow-lg">Taruh</button>
            <button id="btn-mobile-jump" type="button" class="flex h-15 w-15 touch-none flex-col items-center justify-center rounded-full border border-white/80 bg-teal-700/90 text-[10px] font-bold text-white shadow-lg">
              <span class="text-lg leading-none">🪂</span>
              <span>Glider</span>
            </button>
          </div>
        </div>
      </div>

      <!-- WORLD FAST-TRAVEL MAP MODAL (M) -->
      <div id="world-map-modal" class="pointer-events-auto fixed inset-0 z-40 hidden items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
        <div class="glass-panel-strong flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl">
          <div class="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
            <div>
              <h2 class="font-display text-lg font-extrabold text-slate-900">Peta Kepulauan Aetheris</h2>
              <p class="text-xs text-slate-500">Klik Waypoint biru untuk Fast Travel instan</p>
            </div>
            <button id="btn-close-map" type="button" class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-slate-900/5 text-sm font-bold text-slate-600 hover:bg-slate-900/10">✕</button>
          </div>
          <div class="relative aspect-[16/10] w-full overflow-hidden bg-gradient-to-br from-sky-900 via-teal-900 to-slate-900 p-4">
            <div id="world-map-pins" class="relative h-full w-full"></div>
          </div>
        </div>
      </div>

      <!-- MENU, SIMPAN, LEADERBOARD & GAYA MODAL -->
      <div id="share-modal" class="pointer-events-auto fixed inset-0 z-40 hidden items-center justify-center bg-slate-900/35 p-4 backdrop-blur-xs">
        <div class="glass-panel-strong flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl">
          <div class="flex items-center justify-between border-b border-slate-200/80 px-5 py-4">
            <div>
              <h2 class="font-display text-lg font-extrabold text-slate-900">Menu &amp; Bagikan</h2>
              <div class="mt-0.5">${cloudBadge}</div>
            </div>
            <button id="btn-close-modal" type="button" class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-slate-900/5 text-sm font-bold text-slate-600 hover:bg-slate-900/10">✕</button>
          </div>

          <div class="flex gap-1 border-b border-slate-200/70 bg-white/40 px-3 py-2">
            <button type="button" data-tab="save" class="modal-tab-btn flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition bg-teal-700 text-white">Simpan</button>
            <button type="button" data-tab="load" class="modal-tab-btn flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition text-slate-600 hover:bg-slate-900/5">Muat</button>
            <button type="button" data-tab="leaderboard" class="modal-tab-btn flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition text-slate-600 hover:bg-slate-900/5">Leaderboard</button>
            <button type="button" data-tab="style" class="modal-tab-btn flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition text-slate-600 hover:bg-slate-900/5">Gaya &amp; Grafis</button>
          </div>

          <div class="custom-scroll flex-1 overflow-y-auto p-5">
            <div id="tab-save" class="space-y-4">
              <div>
                <label for="world-title-input" class="block text-xs font-bold text-slate-700">Nama Pulau</label>
                <input id="world-title-input" type="text" maxlength="60" value="${this.escapeHtml(options.initialTitle)}" class="mt-1.5 w-full rounded-xl border border-slate-300/90 bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20" />
              </div>
              <button id="btn-do-save" type="button" class="w-full cursor-pointer rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-800">Simpan &amp; Buat Kode 6 Digit</button>
              <div id="share-code-box" class="${options.initialShareCode ? 'flex' : 'hidden'} items-center justify-between rounded-2xl border border-teal-200 bg-teal-50/90 px-4 py-3">
                <div>
                  <div class="text-[11px] font-semibold uppercase tracking-wide text-teal-700">Share Code Pulau</div>
                  <div id="share-code-display" class="font-mono text-2xl font-extrabold tracking-widest text-teal-900">${options.initialShareCode ?? '------'}</div>
                </div>
                <button id="btn-copy-code" type="button" class="cursor-pointer rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800">Salin</button>
              </div>
              <p id="save-status-text" class="text-xs text-slate-600"></p>
            </div>

            <div id="tab-load" class="hidden space-y-5">
              <div>
                <label for="load-code-input" class="block text-xs font-bold text-slate-700">Masukkan Share Code (6 Karakter)</label>
                <div class="mt-1.5 flex gap-2">
                  <input id="load-code-input" type="text" maxlength="6" placeholder="CONTOH" class="w-full rounded-xl border border-slate-300/90 bg-white/90 px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-widest text-slate-900 outline-none focus:border-teal-600" />
                  <button id="btn-do-load" type="button" class="shrink-0 cursor-pointer rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800">Muat</button>
                </div>
                <p id="load-status-text" class="mt-2 text-xs text-slate-600"></p>
              </div>
              <div class="rounded-2xl border border-slate-200/80 bg-slate-900/[0.03] p-3.5">
                <div class="text-xs font-bold text-slate-700">Kelola Sesi</div>
                <div class="mt-2.5 flex flex-wrap gap-2">
                  <button id="btn-reset-run" type="button" class="cursor-pointer rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">↺ Ulang 8 Kristal</button>
                  <button id="btn-clear-builds" type="button" class="cursor-pointer rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100">Bersihkan Bangunan</button>
                </div>
              </div>
            </div>

            <div id="tab-leaderboard" class="hidden space-y-4">
              <div id="submit-score-card" class="hidden rounded-2xl border border-amber-200 bg-amber-50/90 p-4">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold text-amber-900">🏆 8/8 Kristal Terkumpul!</span>
                  <span id="final-time-text" class="font-mono text-sm font-extrabold text-amber-900">00:00.0</span>
                </div>
                <div class="mt-2.5 flex gap-2">
                  <input id="player-name-input" type="text" maxlength="28" placeholder="Namamu di leaderboard..." class="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none" />
                  <button id="btn-submit-score" type="button" class="shrink-0 cursor-pointer rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700">Kirim</button>
                </div>
                <p id="submit-score-status" class="mt-1.5 text-[11px] font-medium text-amber-800"></p>
              </div>
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-bold uppercase tracking-wide text-slate-600">Top 10 Waktu Tercepat</h3>
                <span id="leaderboard-source-badge" class="text-[11px] font-semibold text-slate-500"></span>
              </div>
              <div id="leaderboard-list" class="space-y-1.5 text-xs text-slate-700">
                <div class="rounded-xl bg-slate-900/[0.03] p-4 text-center text-slate-500">Memuat leaderboard...</div>
              </div>
            </div>

            <div id="tab-style" class="hidden space-y-5">
              <div>
                <h3 class="text-xs font-bold uppercase tracking-wide text-slate-600">Tema Wind Glider</h3>
                <div class="mt-2.5 grid grid-cols-2 gap-2">
                  ${THEME_LIST.map((id) => {
                    const p = GLIDER_THEMES[id];
                    const active = id === options.initialTheme;
                    return `
                      <button type="button" data-theme="${id}" class="flex cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${active ? 'border-teal-700 bg-teal-50/90 ring-2 ring-teal-700/20' : 'border-slate-200/90 bg-white/75 hover:bg-white'}">
                        <span class="text-xs font-bold text-slate-800">${p.label}</span>
                        <span class="flex items-center -space-x-1">
                          <span class="h-4 w-4 rounded-full border border-white" style="background:${p.tunic}"></span>
                          <span class="h-4 w-4 rounded-full border border-white" style="background:${p.cape}"></span>
                          <span class="h-4 w-4 rounded-full border border-white" style="background:${p.wing}"></span>
                        </span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>

              <div>
                <h3 class="text-xs font-bold uppercase tracking-wide text-slate-600">Kualitas Grafis</h3>
                <div class="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" data-quality="high" class="cursor-pointer rounded-2xl border px-3 py-2.5 text-left transition ${options.initialQuality === 'high' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'}">
                    <div class="text-xs font-bold">Tinggi</div>
                    <div class="text-[10px] opacity-80">Raymarch + Bloom + IBL</div>
                  </button>
                  <button type="button" data-quality="medium" class="cursor-pointer rounded-2xl border px-3 py-2.5 text-left transition ${options.initialQuality === 'medium' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'}">
                    <div class="text-xs font-bold">Sedang</div>
                    <div class="text-[10px] opacity-80">Hemat GPU &amp; Baterai</div>
                  </button>
                </div>
              </div>

              <div class="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/70 px-4 py-3">
                <div>
                  <div class="text-xs font-bold text-slate-800">Ghost Speedrun Rekor</div>
                  <div class="text-[11px] text-slate-500">Tampilkan siluet rekor terbaikmu</div>
                </div>
                <button id="btn-toggle-ghost" type="button" data-enabled="${options.initialShowGhost}" class="cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${options.initialShowGhost ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-600'}">
                  ${options.initialShowGhost ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.startOverlay = this.root.querySelector('#start-overlay')!;
    this.gameplayHud = this.root.querySelector('#gameplay-hud')!;
    this.photoBar = this.root.querySelector('#photo-bar')!;
    this.worldOverlay = this.root.querySelector('#world-overlay')!;
    this.staminaWheel = this.root.querySelector('#stamina-wheel')!;
    this.staminaArc = this.root.querySelector('#stamina-arc')!;

    this.minimapCanvas = this.root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.worldMapModal = this.root.querySelector('#world-map-modal')!;
    this.worldMapPinsContainer = this.root.querySelector('#world-map-pins')!;

    this.crystalText = this.root.querySelector('#hud-crystals')!;
    this.gemsText = this.root.querySelector('#hud-gems')!;
    this.timerText = this.root.querySelector('#hud-timer')!;
    this.islandText = this.root.querySelector('#hud-island')!;
    this.beaconBadge = this.root.querySelector('#hud-beacon-badge')!;

    this.compassPill = this.root.querySelector('#compass-pill')!;
    this.compassArrow = this.root.querySelector('#compass-arrow')!;
    this.compassLabel = this.root.querySelector('#compass-label')!;

    this.clockIcon = this.root.querySelector('#hud-clock-icon')!;
    this.clockText = this.root.querySelector('#hud-clock-text')!;
    this.timeSlider = this.root.querySelector('#time-slider')!;
    this.autoCycleBtn = this.root.querySelector('#btn-auto-cycle')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.musicBtn = this.root.querySelector('#btn-music')!;

    this.exploreBottomBar = this.root.querySelector('#explore-bottom-bar')!;
    this.teapotDockBar = this.root.querySelector('#teapot-dock-bar')!;
    this.hpFill = this.root.querySelector('#hud-hp-fill')!;
    this.hpText = this.root.querySelector('#hud-hp-text')!;
    this.activeCharLabel = this.root.querySelector('#hud-active-char')!;
    this.interactPrompt = this.root.querySelector('#btn-interact-prompt')!;
    this.rotateBtn = this.root.querySelector('#btn-rotate')!;

    this.skillBtn = this.root.querySelector('#btn-skill')!;
    this.skillCdLabel = this.root.querySelector('#skill-cd')!;
    this.skillIcon = this.root.querySelector('#skill-icon')!;
    this.burstBtn = this.root.querySelector('#btn-burst')!;
    this.burstRing = this.root.querySelector('#burst-ring')!;
    this.burstCdLabel = this.root.querySelector('#burst-cd')!;
    this.burstIcon = this.root.querySelector('#burst-icon')!;

    this.mobileActionBtn = this.root.querySelector('#btn-mobile-action')!;
    this.mobileJumpBtn = this.root.querySelector('#btn-mobile-jump')!;
    this.toastStack = this.root.querySelector('#toast-stack')!;

    this.modalBackdrop = this.root.querySelector('#share-modal')!;
    this.titleInput = this.root.querySelector('#world-title-input')!;
    this.saveStatusText = this.root.querySelector('#save-status-text')!;
    this.shareCodeDisplay = this.root.querySelector('#share-code-display')!;
    this.shareCodeBox = this.root.querySelector('#share-code-box')!;
    this.saveBtn = this.root.querySelector('#btn-do-save')!;
    this.copyCodeBtn = this.root.querySelector('#btn-copy-code')!;

    this.loadCodeInput = this.root.querySelector('#load-code-input')!;
    this.loadStatusText = this.root.querySelector('#load-status-text')!;
    this.loadBtn = this.root.querySelector('#btn-do-load')!;

    this.leaderboardList = this.root.querySelector('#leaderboard-list')!;
    this.leaderboardSourceBadge = this.root.querySelector('#leaderboard-source-badge')!;
    this.submitScoreCard = this.root.querySelector('#submit-score-card')!;
    this.playerNameInput = this.root.querySelector('#player-name-input')!;
    this.submitScoreBtn = this.root.querySelector('#btn-submit-score')!;
    this.submitScoreStatus = this.root.querySelector('#submit-score-status')!;
    this.finalTimeText = this.root.querySelector('#final-time-text')!;
    this.ghostToggleBtn = this.root.querySelector('#btn-toggle-ghost')!;

    this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      this.toolButtons.set(btn.dataset.tool as BuildTool, btn);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      this.modalTabBtns.set(btn.dataset.tab as ModalTab, btn);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach((btn) => {
      this.themeBtns.set(btn.dataset.theme as GliderThemeId, btn);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      this.qualityBtns.set(btn.dataset.quality as GraphicsQuality, btn);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-char]').forEach((btn) => {
      this.partyCards.set(btn.dataset.char as CharacterId, btn);
    });
    this.root.querySelectorAll<HTMLElement>('[data-burst-dot]').forEach((el) => {
      this.partyBurstDots.set(el.dataset.burstDot as CharacterId, el);
    });

    this.modalTabPanels.set('save', this.root.querySelector('#tab-save')!);
    this.modalTabPanels.set('load', this.root.querySelector('#tab-load')!);
    this.modalTabPanels.set('leaderboard', this.root.querySelector('#tab-leaderboard')!);
    this.modalTabPanels.set('style', this.root.querySelector('#tab-style')!);
  }

  private initPools(): void {
    // Pool 12 enemy HP bars
    for (let i = 0; i < 12; i++) {
      const el = document.createElement('div');
      el.className = 'fixed hidden -translate-x-1/2 -translate-y-full flex-col items-center gap-0.5';
      el.innerHTML = `
        <div class="flex items-center gap-1 rounded-full bg-slate-900/65 px-1.5 py-0.5 text-[9px] font-bold text-white">
          <span class="aura-dot"></span>
          <span class="ename"></span>
        </div>
        <div class="h-1.5 w-16 overflow-hidden rounded-full bg-slate-900/65">
          <div class="efill h-full bg-rose-500"></div>
        </div>
      `;
      this.worldOverlay.appendChild(el);
      this.enemyBarPool.push(el);
    }

    // Pool 18 floating damage/reaction popups
    for (let i = 0; i < 18; i++) {
      const el = document.createElement('div');
      el.className = 'damage-pop fixed hidden -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-extrabold';
      this.worldOverlay.appendChild(el);
      this.popupPool.push(el);
    }
  }

  private bindEvents(): void {
    this.root.querySelector('#btn-start-game')?.addEventListener('click', () => {
      this.startOverlay.classList.add('opacity-0', 'pointer-events-none');
      setTimeout(() => this.startOverlay.classList.add('hidden'), 320);
      this.gameplayHud.classList.remove('hidden');
      this.gameplayHud.classList.add('flex');
      this.callbacks.onStartGame();
    });

    this.root.querySelector('#btn-open-map')?.addEventListener('click', () => {
      this.callbacks.onToggleMap();
    });
    this.root.querySelector('#btn-close-map')?.addEventListener('click', () => {
      this.closeWorldMap();
    });
    this.worldMapModal.addEventListener('click', (e) => {
      if (e.target === this.worldMapModal) this.closeWorldMap();
    });

    this.root.querySelector('#btn-toggle-teapot')?.addEventListener('click', () => {
      this.callbacks.onToggleBuildMode();
    });
    this.root.querySelector('#btn-exit-teapot')?.addEventListener('click', () => {
      this.callbacks.onToggleBuildMode();
    });

    this.partyCards.forEach((btn, id) => {
      btn.addEventListener('click', () => this.callbacks.onSwitchCharacter(id));
    });

    this.root.querySelector('#btn-attack')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onAttack();
    });
    this.skillBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSkill();
    });
    this.burstBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onBurst();
    });
    this.interactPrompt.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onInteract();
    });

    this.toolButtons.forEach((btn, tool) => {
      btn.addEventListener('click', () => this.callbacks.onToolSelect(tool));
    });
    this.rotateBtn.addEventListener('click', () => this.callbacks.onRotate());

    this.timeSlider.addEventListener('input', () => {
      const hour = parseFloat(this.timeSlider.value);
      this.callbacks.onTimeSlider(hour);
      this.updateClockVisual(hour);
    });

    this.autoCycleBtn.addEventListener('click', () => {
      const next = this.autoCycleBtn.dataset.active !== 'true';
      this.autoCycleBtn.dataset.active = String(next);
      this.autoCycleBtn.className = next
        ? 'cursor-pointer rounded-lg bg-teal-700 px-2 py-0.5 text-[11px] font-bold text-white transition'
        : 'cursor-pointer rounded-lg bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-600 transition';
      this.callbacks.onToggleAutoCycle(next);
    });

    this.muteBtn.addEventListener('click', () => {
      this.muteBtn.textContent = this.callbacks.onToggleMute() ? '🔇' : '🔊';
    });
    this.musicBtn.addEventListener('click', () => {
      this.musicBtn.textContent = this.callbacks.onToggleMusic() ? '🎵' : '🔕';
    });

    this.root.querySelector('#btn-photo-mode')?.addEventListener('click', () => this.callbacks.onTogglePhotoMode());
    this.root.querySelector('#btn-exit-photo')?.addEventListener('click', () => this.callbacks.onTogglePhotoMode());
    this.root.querySelector('#btn-take-snapshot')?.addEventListener('click', () => this.callbacks.onTakeSnapshot());
    this.root.querySelector('#btn-respawn')?.addEventListener('click', () => this.callbacks.onRespawn());

    this.root.querySelector('#btn-share-modal')?.addEventListener('click', () => this.openModal('save'));
    this.root.querySelector('#btn-close-modal')?.addEventListener('click', () => this.closeModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this.closeModal();
    });

    this.modalTabBtns.forEach((btn, tab) => {
      btn.addEventListener('click', () => this.switchModalTab(tab));
    });

    this.themeBtns.forEach((btn, theme) => {
      btn.addEventListener('click', () => {
        this.callbacks.onThemeSelect(theme);
        this.themeBtns.forEach((b, k) => {
          const active = k === theme;
          b.className = active
            ? 'flex cursor-pointer items-center justify-between rounded-2xl border border-teal-700 bg-teal-50/90 px-3.5 py-2.5 text-left ring-2 ring-teal-700/20 transition'
            : 'flex cursor-pointer items-center justify-between rounded-2xl border border-slate-200/90 bg-white/75 px-3.5 py-2.5 text-left transition hover:bg-white';
        });
      });
    });

    this.qualityBtns.forEach((btn, q) => {
      btn.addEventListener('click', () => {
        this.callbacks.onQualitySelect(q);
        this.qualityBtns.forEach((b, k) => {
          const active = k === q;
          b.className = active
            ? 'cursor-pointer rounded-2xl border border-teal-700 bg-teal-700 px-3 py-2.5 text-left text-white transition'
            : 'cursor-pointer rounded-2xl border border-slate-200 bg-white/75 px-3 py-2.5 text-left text-slate-700 transition hover:bg-white';
        });
      });
    });

    this.ghostToggleBtn.addEventListener('click', () => {
      const next = this.ghostToggleBtn.dataset.enabled !== 'true';
      this.ghostToggleBtn.dataset.enabled = String(next);
      this.ghostToggleBtn.textContent = next ? 'Aktif' : 'Nonaktif';
      this.ghostToggleBtn.className = next
        ? 'cursor-pointer rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-bold text-white transition'
        : 'cursor-pointer rounded-xl bg-slate-200 px-3.5 py-1.5 text-xs font-bold text-slate-600 transition';
      this.callbacks.onToggleGhost(next);
    });

    this.saveBtn.addEventListener('click', async () => {
      const title = this.titleInput.value.trim() || 'Pulau Aetheris';
      this.saveBtn.disabled = true;
      this.saveBtn.textContent = 'Menyimpan...';
      try {
        const res = await this.callbacks.onSaveWorld(title);
        this.currentShareCode = res.shareCode;
        this.shareCodeDisplay.textContent = res.shareCode;
        this.shareCodeBox.classList.remove('hidden');
        this.shareCodeBox.classList.add('flex');
        this.saveStatusText.textContent = res.message;
        this.saveStatusText.className = res.synced ? 'text-xs font-semibold text-emerald-700' : 'text-xs font-medium text-amber-700';
      } finally {
        this.saveBtn.disabled = false;
        this.saveBtn.textContent = 'Simpan & Buat Kode 6 Digit';
      }
    });

    this.copyCodeBtn.addEventListener('click', async () => {
      if (!this.currentShareCode) return;
      try {
        await navigator.clipboard.writeText(this.currentShareCode);
        this.copyCodeBtn.textContent = 'Disalin!';
        setTimeout(() => { this.copyCodeBtn.textContent = 'Salin'; }, 1500);
      } catch {
        this.showToast(`Kode: ${this.currentShareCode}`);
      }
    });

    this.loadBtn.addEventListener('click', async () => {
      const code = this.loadCodeInput.value.trim().toUpperCase();
      if (code.length !== 6) {
        this.loadStatusText.textContent = 'Masukkan tepat 6 karakter Share Code.';
        this.loadStatusText.className = 'mt-2 text-xs font-semibold text-rose-600';
        return;
      }
      this.loadBtn.disabled = true;
      try {
        const res = await this.callbacks.onLoadWorld(code);
        this.loadStatusText.textContent = res.message;
        this.loadStatusText.className = res.ok ? 'mt-2 text-xs font-semibold text-emerald-700' : 'mt-2 text-xs font-semibold text-rose-600';
        if (res.ok && res.title) {
          this.titleInput.value = res.title;
          this.currentShareCode = code;
          this.shareCodeDisplay.textContent = code;
          this.shareCodeBox.classList.remove('hidden');
          this.shareCodeBox.classList.add('flex');
        }
      } finally {
        this.loadBtn.disabled = false;
      }
    });

    const resetBtn = this.root.querySelector<HTMLButtonElement>('#btn-reset-run')!;
    resetBtn.addEventListener('click', () => {
      if (!this.confirmReset) {
        this.confirmReset = true;
        resetBtn.textContent = 'Klik lagi untuk ulang 8 kristal';
        setTimeout(() => { this.confirmReset = false; resetBtn.textContent = '↺ Ulang 8 Kristal'; }, 3000);
        return;
      }
      this.confirmReset = false;
      resetBtn.textContent = '↺ Ulang 8 Kristal';
      this.completedTimeMs = null;
      this.scoreSubmitted = false;
      this.submitScoreCard.classList.add('hidden');
      this.callbacks.onResetRun();
      this.closeModal();
    });

    const clearBtn = this.root.querySelector<HTMLButtonElement>('#btn-clear-builds')!;
    clearBtn.addEventListener('click', () => {
      if (!this.confirmClear) {
        this.confirmClear = true;
        clearBtn.textContent = 'Yakin hapus semua? Klik lagi';
        setTimeout(() => { this.confirmClear = false; clearBtn.textContent = 'Bersihkan Bangunan'; }, 3000);
        return;
      }
      this.confirmClear = false;
      clearBtn.textContent = 'Bersihkan Bangunan';
      this.callbacks.onClearBuilds();
    });

    this.submitScoreBtn.addEventListener('click', async () => {
      if (this.completedTimeMs === null || this.scoreSubmitted) return;
      const name = this.playerNameInput.value.trim() || 'Penjelajah';
      this.submitScoreBtn.disabled = true;
      try {
        const res = await this.callbacks.onSubmitLeaderboard(name, this.completedTimeMs);
        this.submitScoreStatus.textContent = res.message;
        if (res.ok) {
          this.scoreSubmitted = true;
          this.playerNameInput.disabled = true;
          this.submitScoreBtn.textContent = 'Terkirim ✓';
          this.renderLeaderboard(res.entries, res.synced);
        } else {
          this.submitScoreBtn.disabled = false;
        }
      } catch {
        this.submitScoreBtn.disabled = false;
      }
    });

    // Mobile joystick
    const stick = this.root.querySelector<HTMLElement>('#virtual-joystick');
    const knob = this.root.querySelector<HTMLElement>('#virtual-knob');
    if (stick && knob) {
      const updateKnob = (clientX: number, clientY: number) => {
        const maxR = 32;
        const dx = clientX - this.stickOrigin.x;
        const dy = clientY - this.stickOrigin.y;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        const nx = dist > 0 ? Math.cos(angle) * clamped : 0;
        const ny = dist > 0 ? Math.sin(angle) * clamped : 0;
        knob.style.transform = `translate(${nx}px, ${ny}px)`;
        this.callbacks.onMobileStickChange(nx / maxR, -ny / maxR);
      };
      stick.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.stickActive = true;
        this.stickPointerId = e.pointerId;
        const rect = stick.getBoundingClientRect();
        this.stickOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        stick.setPointerCapture(e.pointerId);
        updateKnob(e.clientX, e.clientY);
      });
      stick.addEventListener('pointermove', (e) => {
        if (!this.stickActive || e.pointerId !== this.stickPointerId) return;
        e.stopPropagation();
        updateKnob(e.clientX, e.clientY);
      });
      const endStick = (e: PointerEvent) => {
        if (e.pointerId !== this.stickPointerId) return;
        this.stickActive = false;
        this.stickPointerId = null;
        knob.style.transform = 'translate(0px, 0px)';
        this.callbacks.onMobileStickChange(0, 0);
      };
      stick.addEventListener('pointerup', endStick);
      stick.addEventListener('pointercancel', endStick);
    }

    this.mobileJumpBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.callbacks.onMobileJumpDown(); });
    this.mobileJumpBtn.addEventListener('pointerup', (e) => { e.stopPropagation(); this.callbacks.onMobileJumpUp(); });
    this.mobileJumpBtn.addEventListener('pointercancel', () => this.callbacks.onMobileJumpUp());
    this.mobileActionBtn.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onMobileAction(); });
  }

  public setBuildMode(active: boolean): void {
    this.buildMode = active;
    this.exploreBottomBar.classList.toggle('hidden', active);
    this.exploreBottomBar.classList.toggle('flex', !active);
    this.teapotDockBar.classList.toggle('hidden', !active);
    this.teapotDockBar.classList.toggle('flex', active);
  }

  public isBuildMode(): boolean {
    return this.buildMode;
  }

  public setActiveCharacter(id: CharacterId): void {
    const c = PARTY_CHARACTERS[id];
    this.activeCharLabel.textContent = `${c.name} • ${c.element.toUpperCase()}`;
    this.skillIcon.textContent = ELEMENT_EMOJI[c.element];
    this.burstIcon.textContent = id === 'kael' ? '🌪' : id === 'lyra' ? '🔥' : '🌊';

    this.partyCards.forEach((btn, key) => {
      const active = key === id;
      btn.style.borderColor = active ? PARTY_CHARACTERS[key].elementColor : 'transparent';
      btn.style.transform = active ? 'translateX(-6px)' : '';
    });
  }

  public updateCombatHud(
    charId: CharacterId,
    allStates: Record<CharacterId, CharacterCombatState>,
    hp: number,
    maxHp: number
  ): void {
    const pct = Math.max(0, Math.min(100, (hp / Math.max(maxHp, 1)) * 100));
    this.hpFill.style.width = `${pct}%`;
    this.hpText.textContent = `${hp} / ${maxHp}`;

    const s = allStates[charId];
    const spec = PARTY_CHARACTERS[charId];
    if (s.skillCd > 0.05) {
      this.skillCdLabel.classList.remove('hidden');
      this.skillCdLabel.classList.add('flex');
      this.skillCdLabel.textContent = s.skillCd.toFixed(1);
    } else {
      this.skillCdLabel.classList.add('hidden');
      this.skillCdLabel.classList.remove('flex');
    }

    if (s.burstCd > 0.05) {
      this.burstCdLabel.classList.remove('hidden');
      this.burstCdLabel.classList.add('flex');
      this.burstCdLabel.textContent = s.burstCd.toFixed(1);
    } else {
      this.burstCdLabel.classList.add('hidden');
      this.burstCdLabel.classList.remove('flex');
    }
    this.burstRing.style.background = `conic-gradient(${spec.elementColor} ${s.energy}%, rgba(255,255,255,0.22) 0)`;

    PARTY_ORDER.forEach((pid) => {
      const dot = this.partyBurstDots.get(pid);
      if (dot) dot.classList.toggle('hidden', allStates[pid].energy < 100);
    });
  }

  public updateWorldOverlays(opts: {
    staminaAnchor: { x: number; y: number; visible: boolean };
    stamina: number;
    maxStamina: number;
    staminaDepleted: boolean;
    enemies: EnemyHudInfo[];
    popups: DamagePopup[];
  }): void {
    // Stamina Wheel (shown whenever < 99.5% or depleted)
    const showStam = opts.staminaAnchor.visible && !this.photoMode && !this.modalOpen && (opts.stamina < opts.maxStamina - 0.5 || opts.staminaDepleted);
    this.staminaWheel.classList.toggle('hidden', !showStam);
    if (showStam) {
      const frac = Math.max(0, Math.min(1, opts.stamina / Math.max(opts.maxStamina, 1)));
      const circ = 100.53;
      this.staminaWheel.style.left = `${opts.staminaAnchor.x}px`;
      this.staminaWheel.style.top = `${opts.staminaAnchor.y}px`;
      this.staminaArc.style.strokeDashoffset = `${(1 - frac) * circ}`;
      this.staminaArc.style.stroke = opts.staminaDepleted || frac < 0.25 ? '#f43f5e' : '#36d6b4';
    }

    // Pooled Enemy HP Bars
    for (let i = 0; i < this.enemyBarPool.length; i++) {
      const el = this.enemyBarPool[i];
      const info = opts.enemies[i];
      if (!info || !info.visible || this.photoMode || this.modalOpen) {
        el.classList.add('hidden');
        continue;
      }
      el.classList.remove('hidden');
      el.classList.add('flex');
      el.style.left = `${info.screenX}px`;
      el.style.top = `${info.screenY}px`;
      el.querySelector('.aura-dot')!.textContent = info.aura ? ELEMENT_EMOJI[info.aura] : '';
      el.querySelector('.ename')!.textContent = info.isBoss ? info.name : '';
      const fill = el.querySelector<HTMLElement>('.efill')!;
      fill.style.width = `${Math.max(0, (info.hp / Math.max(info.maxHp, 1)) * 100)}%`;
    }

    // Pooled Damage & Reaction Popups
    for (let i = 0; i < this.popupPool.length; i++) {
      const el = this.popupPool[i];
      const p = opts.popups[i];
      if (!p || this.photoMode || this.modalOpen) {
        el.classList.add('hidden');
        continue;
      }
      el.classList.remove('hidden');
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.style.color = p.color;
      el.style.fontSize = p.isReaction ? '18px' : '15px';
      el.textContent = p.text;
    }
  }

  public updateInteractPrompt(prompt: NearbyInteraction | null): void {
    if (!prompt || this.buildMode || this.photoMode) {
      this.interactPrompt.classList.add('hidden');
      this.interactPrompt.classList.remove('flex');
      return;
    }
    this.interactPrompt.classList.remove('hidden');
    this.interactPrompt.classList.add('flex');
    this.interactPrompt.querySelector('#interact-label')!.textContent = prompt.label;
  }

  public drawMinimap(opts: {
    islands: IslandMeta[];
    waypoints: { spec: WaypointSpec; unlocked: boolean }[];
    crystals: CrystalSpec[];
    collectedCrystalIds: Set<string>;
    playerPos: { x: number; z: number };
    cameraYaw: number;
  }): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 1.05;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(15, 36, 56, 0.78)';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.stroke();

    const toMap = (wx: number, wz: number) => ({
      x: cx + (wx - opts.playerPos.x) * scale,
      y: cy + (wz - opts.playerPos.z) * scale,
    });

    // Draw islands
    for (const isl of opts.islands) {
      const p = toMap(isl.center.x, isl.center.z);
      ctx.fillStyle = isl.id === 'senja' ? 'rgba(217, 157, 74, 0.65)' : isl.id === 'sakura' ? 'rgba(244, 158, 196, 0.65)' : 'rgba(110, 186, 108, 0.62)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, isl.radius * scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Waypoints
    for (const wp of opts.waypoints) {
      const p = toMap(wp.spec.position[0], wp.spec.position[2]);
      ctx.fillStyle = wp.unlocked ? '#38bdf8' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw uncollected Crystals
    for (const cr of opts.crystals) {
      if (opts.collectedCrystalIds.has(cr.id)) continue;
      const p = toMap(cr.position[0], cr.position[2]);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player directional arrow centered
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-opts.cameraYaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  public openWorldMap(
    islands: IslandMeta[],
    waypoints: { spec: WaypointSpec; unlocked: boolean }[]
  ): void {
    this.worldMapOpen = true;
    this.worldMapModal.classList.remove('hidden');
    this.worldMapModal.classList.add('flex');
    this.callbacks.onModalOpenChange(true);

    // Map coordinates range roughly x: [-58, 58], z: [-60, 42]
    const toPct = (x: number, z: number) => ({
      left: ((x + 58) / 116) * 100,
      top: ((z + 60) / 102) * 100,
    });

    const islandHtml = islands
      .map((isl) => {
        const p = toPct(isl.center.x, isl.center.z);
        const size = Math.max(26, isl.radius * 5.2);
        const color = isl.id === 'senja' ? 'rgba(217,157,74,0.45)' : isl.id === 'sakura' ? 'rgba(244,158,196,0.45)' : 'rgba(94,181,105,0.42)';
        return `<div class="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" style="left:${p.left}%;top:${p.top}%;width:${size}px;height:${size}px;background:${color}"></div>`;
      })
      .join('');

    const wpHtml = waypoints
      .map((wp) => {
        const p = toPct(wp.spec.position[0], wp.spec.position[2]);
        const cls = wp.unlocked
          ? 'cursor-pointer border-sky-200 bg-sky-500 text-white shadow-[0_0_14px_rgba(56,189,248,0.8)] hover:scale-110'
          : 'cursor-not-allowed border-slate-400 bg-slate-600/80 text-slate-200 opacity-75';
        return `
          <button
            type="button"
            data-wp="${wp.spec.id}"
            data-unlocked="${wp.unlocked}"
            class="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold transition ${cls}"
            style="left:${p.left}%;top:${p.top}%"
          >
            <span>${wp.unlocked ? '✦' : '🔒'}</span>
            <span class="whitespace-nowrap">${this.escapeHtml(wp.spec.label)}</span>
          </button>
        `;
      })
      .join('');

    this.worldMapPinsContainer.innerHTML = islandHtml + wpHtml;
    this.worldMapPinsContainer.querySelectorAll<HTMLButtonElement>('[data-wp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.unlocked !== 'true') {
          this.showToast('Buka Waypoint ini dulu dengan menekan F di dekatnya!');
          return;
        }
        const wpId = btn.dataset.wp!;
        this.closeWorldMap();
        this.callbacks.onTeleportWaypoint(wpId);
      });
    });
  }

  public closeWorldMap(): void {
    this.worldMapOpen = false;
    this.worldMapModal.classList.add('hidden');
    this.worldMapModal.classList.remove('flex');
    this.callbacks.onModalOpenChange(this.modalOpen);
  }

  public toggleWorldMap(): boolean {
    if (this.worldMapOpen) {
      this.closeWorldMap();
      return false;
    }
    return true;
  }

  public isWorldMapOpen(): boolean {
    return this.worldMapOpen;
  }

  public setPhotoMode(active: boolean): void {
    this.photoMode = active;
    this.gameplayHud.classList.toggle('hidden', active);
    this.gameplayHud.classList.toggle('flex', !active);
    this.photoBar.classList.toggle('hidden', !active);
    this.photoBar.classList.toggle('flex', active);
  }

  public isPhotoMode(): boolean {
    return this.photoMode;
  }

  public isModalOpen(): boolean {
    return this.modalOpen || this.worldMapOpen;
  }

  public openModal(tab: ModalTab = 'save'): void {
    this.modalOpen = true;
    this.modalBackdrop.classList.remove('hidden');
    this.modalBackdrop.classList.add('flex');
    this.switchModalTab(tab);
    this.callbacks.onModalOpenChange(true);
  }

  public closeModal(): void {
    this.modalOpen = false;
    this.modalBackdrop.classList.add('hidden');
    this.modalBackdrop.classList.remove('flex');
    this.callbacks.onModalOpenChange(this.worldMapOpen);
  }

  private switchModalTab(tab: ModalTab): void {
    this.modalTabBtns.forEach((btn, key) => {
      btn.className = key === tab
        ? 'modal-tab-btn flex-1 cursor-pointer rounded-xl bg-teal-700 px-2 py-1.5 text-[11px] font-bold text-white transition'
        : 'modal-tab-btn flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-900/5';
    });
    this.modalTabPanels.forEach((panel, key) => panel.classList.toggle('hidden', key !== tab));
    if (tab === 'leaderboard') void this.refreshLeaderboard();
  }

  private async refreshLeaderboard(): Promise<void> {
    const res = await this.callbacks.onFetchLeaderboard();
    this.renderLeaderboard(res.entries, res.synced);
  }

  private renderLeaderboard(entries: LeaderboardEntry[], synced: boolean): void {
    this.leaderboardSourceBadge.textContent = synced ? 'Supabase Cloud' : 'Lokal';
    if (entries.length === 0) {
      this.leaderboardList.innerHTML = `<div class="rounded-xl bg-slate-900/[0.03] p-4 text-center text-slate-500">Belum ada catatan waktu.</div>`;
      return;
    }
    this.leaderboardList.innerHTML = entries
      .map((entry, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
        return `
          <div class="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/80 px-3.5 py-2">
            <div class="flex items-center gap-2.5">
              <span class="w-6 text-center font-bold">${medal}</span>
              <span class="font-semibold text-slate-800">${this.escapeHtml(entry.playerName)}</span>
            </div>
            <span class="font-mono font-bold tabular-nums text-teal-800">${formatTimeMs(entry.completionTimeMs)}</span>
          </div>
        `;
      })
      .join('');
  }

  public showVictorySubmit(timeMs: number): void {
    this.completedTimeMs = timeMs;
    this.scoreSubmitted = false;
    this.finalTimeText.textContent = formatTimeMs(timeMs);
    this.submitScoreCard.classList.remove('hidden');
    this.playerNameInput.disabled = false;
    this.submitScoreBtn.disabled = false;
    this.submitScoreBtn.textContent = 'Kirim';
    this.submitScoreStatus.textContent = '';
  }

  public setActiveTool(tool: BuildTool): void {
    this.toolButtons.forEach((btn, key) => {
      btn.dataset.active = String(key === tool);
    });
    const isBuild = tool !== 'explore' && tool !== 'erase';
    this.rotateBtn.classList.toggle('hidden', !isBuild);
    this.rotateBtn.classList.toggle('flex', isBuild);

    if (this.isTouch) {
      if (tool === 'explore' || !this.buildMode) {
        this.mobileActionBtn.classList.add('hidden');
      } else {
        this.mobileActionBtn.classList.remove('hidden');
        this.mobileActionBtn.textContent = tool === 'erase' ? 'Hapus' : 'Taruh';
        this.mobileActionBtn.className = tool === 'erase'
          ? 'h-12 rounded-2xl border border-white/70 bg-rose-600/90 px-4 text-xs font-bold text-white shadow-lg'
          : 'h-12 rounded-2xl border border-white/70 bg-amber-500/90 px-4 text-xs font-bold text-white shadow-lg';
      }
    }
  }

  public updateStats(opts: {
    crystals: number;
    totalCrystals: number;
    aetherGems: number;
    timerMs: number;
    islandName: string;
    beaconActive: boolean;
    hour: number;
    autoCycle: boolean;
    compass?: { label: string; distance: number; angleDeg: number } | null;
  }): void {
    this.crystalText.textContent = `${opts.crystals} / ${opts.totalCrystals}`;
    this.gemsText.textContent = String(opts.aetherGems);
    this.timerText.textContent = formatTimeMs(opts.timerMs);
    this.islandText.innerHTML = `<span class="inline-block h-1.5 w-1.5 rounded-full bg-teal-600"></span>${this.escapeHtml(opts.islandName)}`;
    this.beaconBadge.classList.toggle('hidden', !opts.beaconActive);
    this.beaconBadge.classList.toggle('inline-flex', opts.beaconActive);

    if (opts.compass) {
      this.compassPill.classList.remove('opacity-50');
      this.compassArrow.style.transform = `rotate(${opts.compass.angleDeg.toFixed(1)}deg)`;
      this.compassLabel.textContent = `${Math.round(opts.compass.distance)}m • ${opts.compass.label}`;
    } else {
      this.compassPill.classList.add('opacity-50');
      this.compassLabel.textContent = 'Menara Cahaya Aktif ✦';
    }

    if (opts.autoCycle && document.activeElement !== this.timeSlider) {
      this.timeSlider.value = opts.hour.toFixed(1);
    }
    this.updateClockVisual(opts.hour);
  }

  private updateClockVisual(hour: number): void {
    this.clockText.textContent = formatClockHour(hour);
    this.clockIcon.textContent = hour >= 19.5 || hour < 5.5 ? '🌙' : hour < 7.8 || hour >= 17.2 ? '🌅' : '☀️';
  }

  public showToast(message: string): void {
    if (this.photoMode) return;
    const el = document.createElement('div');
    el.className = 'animate-toast-pop glass-panel rounded-full px-4 py-1.5 text-xs font-bold text-slate-800 shadow-md';
    el.textContent = message;
    this.toastStack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 320);
    }, 2400);
  }

  private escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
