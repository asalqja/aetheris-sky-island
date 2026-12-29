import { PlacedObject } from '../game/builder';
import { GhostSample } from '../game/ghost';
import { CharacterId, GliderThemeId } from '../game/player';
import { GraphicsQuality } from '../game/scene';

export interface SavedWorldState {
  title: string;
  shareCode: string | null;
  objects: PlacedObject[];
  collectedCrystals: string[];
  bestTimeMs: number | null;
  muted: boolean;
  musicEnabled: boolean;
  gliderTheme: GliderThemeId;
  quality: GraphicsQuality;
  showGhost: boolean;
  activeCharacter: CharacterId;
  unlockedWaypoints: string[];
  openedChests: string[];
  aetherGems: number;
  offeredCrystals: number;
  updatedAt: string;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  completionTimeMs: number;
  createdAt: string;
  isLocal?: boolean;
}

const WORLD_KEY = 'aetheris_world_v1';
const LOCAL_SHARES_KEY = 'aetheris_local_shares_v1';
const LOCAL_LEADERBOARD_KEY = 'aetheris_local_leaderboard_v1';
const BEST_GHOST_KEY = 'aetheris_best_ghost_v1';

const VALID_THEMES = new Set<string>(['classic', 'sakura', 'sunset', 'night']);
const VALID_CHARS = new Set<string>(['kael', 'lyra', 'sora']);

const DEFAULT_STATE: SavedWorldState = {
  title: 'Pulau Aetheris',
  shareCode: null,
  objects: [],
  collectedCrystals: [],
  bestTimeMs: null,
  muted: false,
  musicEnabled: true,
  gliderTheme: 'classic',
  quality: 'high',
  showGhost: true,
  activeCharacter: 'kael',
  unlockedWaypoints: ['wp_utama'],
  openedChests: [],
  aetherGems: 0,
  offeredCrystals: 0,
  updatedAt: new Date().toISOString(),
};

export function generateShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function loadLocalWorld(): SavedWorldState {
  try {
    const raw = localStorage.getItem(WORLD_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<SavedWorldState>;
    const theme = typeof parsed.gliderTheme === 'string' && VALID_THEMES.has(parsed.gliderTheme)
      ? (parsed.gliderTheme as GliderThemeId)
      : 'classic';
    const quality: GraphicsQuality = parsed.quality === 'medium' ? 'medium' : 'high';
    const activeCharacter: CharacterId =
      typeof parsed.activeCharacter === 'string' && VALID_CHARS.has(parsed.activeCharacter)
        ? (parsed.activeCharacter as CharacterId)
        : 'kael';

    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : DEFAULT_STATE.title,
      shareCode: typeof parsed.shareCode === 'string' ? parsed.shareCode.toUpperCase() : null,
      objects: Array.isArray(parsed.objects) ? parsed.objects : [],
      collectedCrystals: Array.isArray(parsed.collectedCrystals) ? parsed.collectedCrystals : [],
      bestTimeMs: typeof parsed.bestTimeMs === 'number' && parsed.bestTimeMs > 0 ? parsed.bestTimeMs : null,
      muted: Boolean(parsed.muted),
      musicEnabled: parsed.musicEnabled === undefined ? true : Boolean(parsed.musicEnabled),
      gliderTheme: theme,
      quality,
      showGhost: parsed.showGhost === undefined ? true : Boolean(parsed.showGhost),
      activeCharacter,
      unlockedWaypoints: Array.isArray(parsed.unlockedWaypoints) ? parsed.unlockedWaypoints : ['wp_utama'],
      openedChests: Array.isArray(parsed.openedChests) ? parsed.openedChests : [],
      aetherGems: typeof parsed.aetherGems === 'number' ? Math.max(0, parsed.aetherGems) : 0,
      offeredCrystals: typeof parsed.offeredCrystals === 'number' ? Math.max(0, parsed.offeredCrystals) : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveLocalWorld(state: SavedWorldState): void {
  try {
    const payload: SavedWorldState = {
      ...state,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(WORLD_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBestGhost(): GhostSample[] {
  try {
    const raw = localStorage.getItem(BEST_GHOST_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as GhostSample[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveBestGhost(samples: GhostSample[]): void {
  try {
    localStorage.setItem(BEST_GHOST_KEY, JSON.stringify(samples.slice(0, 2400)));
  } catch {
    // Ignore storage quota errors
  }
}

interface LocalShareRecord {
  shareCode: string;
  title: string;
  objects: PlacedObject[];
  crystalsCollected: number;
  bestTimeMs: number | null;
  updatedAt: string;
}

export function saveLocalShare(record: LocalShareRecord): void {
  try {
    const raw = localStorage.getItem(LOCAL_SHARES_KEY);
    const dict: Record<string, LocalShareRecord> = raw ? (JSON.parse(raw) as Record<string, LocalShareRecord>) : {};
    dict[record.shareCode.toUpperCase()] = record;
    localStorage.setItem(LOCAL_SHARES_KEY, JSON.stringify(dict));
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalShare(code: string): LocalShareRecord | null {
  try {
    const raw = localStorage.getItem(LOCAL_SHARES_KEY);
    if (!raw) return null;
    const dict = JSON.parse(raw) as Record<string, LocalShareRecord>;
    return dict[code.toUpperCase()] ?? null;
  } catch {
    return null;
  }
}

export function loadLocalLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_LEADERBOARD_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as LeaderboardEntry[];
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => typeof item.completionTimeMs === 'number' && item.completionTimeMs > 0)
      .sort((a, b) => a.completionTimeMs - b.completionTimeMs)
      .slice(0, 10);
  } catch {
    return [];
  }
}

export function addLocalLeaderboardEntry(playerName: string, completionTimeMs: number): LeaderboardEntry[] {
  const cleanName = playerName.trim().slice(0, 32) || 'Penjelajah';
  const list = loadLocalLeaderboard();
  list.push({
    id: `local_${Date.now().toString(36)}`,
    playerName: cleanName,
    completionTimeMs: Math.round(completionTimeMs),
    createdAt: new Date().toISOString(),
    isLocal: true,
  });
  const sorted = list.sort((a, b) => a.completionTimeMs - b.completionTimeMs).slice(0, 10);
  try {
    localStorage.setItem(LOCAL_LEADERBOARD_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage errors
  }
  return sorted;
}

export function formatTimeMs(ms: number): string {
  const safe = Math.max(0, ms);
  const totalTenths = Math.floor(safe / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}

export function formatClockHour(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
