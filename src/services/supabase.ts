import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PlacedObject } from '../game/builder';
import {
  addLocalLeaderboardEntry,
  generateShareCode,
  LeaderboardEntry,
  loadLocalLeaderboard,
  loadLocalShare,
  saveLocalShare,
} from './storage';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

const configured = Boolean(supabaseUrl && supabaseAnonKey && !supabaseUrl.includes('YOUR_PROJECT_REF'));
const client: SupabaseClient | null = configured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export function isSupabaseConfigured(): boolean {
  return client !== null;
}

export async function saveWorldToCloud(payload: {
  shareCode: string | null;
  title: string;
  objects: PlacedObject[];
  crystalsCollected: number;
  bestTimeMs: number | null;
}): Promise<{
  shareCode: string;
  synced: boolean;
  message: string;
}> {
  const cleanTitle = payload.title.trim().slice(0, 80) || 'Pulau Aetheris';
  const safeObjects = payload.objects.slice(0, 300);
  const desiredCode = payload.shareCode?.trim().toUpperCase().length === 6
    ? payload.shareCode.trim().toUpperCase()
    : generateShareCode();

  // Always save a local copy first
  saveLocalShare({
    shareCode: desiredCode,
    title: cleanTitle,
    objects: safeObjects,
    crystalsCollected: payload.crystalsCollected,
    bestTimeMs: payload.bestTimeMs,
    updatedAt: new Date().toISOString(),
  });

  if (!client) {
    return {
      shareCode: desiredCode,
      synced: false,
      message: 'Tersimpan lokal (localStorage). Tambahkan env Supabase untuk sinkronisasi cloud.',
    };
  }

  try {
    // Check if current authenticated user owns desiredCode for update; otherwise insert fresh code
    const { data: sessionData } = await client.auth.getSession();
    const userId = sessionData.session?.user?.id ?? null;

    if (userId) {
      const { data: updated, error: updErr } = await client
        .from('saved_worlds')
        .update({
          title: cleanTitle,
          objects: safeObjects,
          crystals_collected: payload.crystalsCollected,
          best_time_ms: payload.bestTimeMs,
        })
        .eq('share_code', desiredCode)
        .eq('owner_id', userId)
        .select('share_code')
        .maybeSingle();

      if (!updErr && updated?.share_code) {
        return {
          shareCode: updated.share_code as string,
          synced: true,
          message: 'Pulau berhasil diperbarui di Supabase Cloud!',
        };
      }
    }

    // Try inserting with desiredCode; retry once with fresh code on duplicate conflict
    let candidateCode = desiredCode;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await client
        .from('saved_worlds')
        .insert({
          share_code: candidateCode,
          title: cleanTitle,
          objects: safeObjects,
          crystals_collected: payload.crystalsCollected,
          best_time_ms: payload.bestTimeMs,
        })
        .select('share_code')
        .single();

      if (!error && data?.share_code) {
        const finalCode = String(data.share_code).toUpperCase();
        saveLocalShare({
          shareCode: finalCode,
          title: cleanTitle,
          objects: safeObjects,
          crystalsCollected: payload.crystalsCollected,
          bestTimeMs: payload.bestTimeMs,
          updatedAt: new Date().toISOString(),
        });
        return {
          shareCode: finalCode,
          synced: true,
          message:
            finalCode === desiredCode
              ? 'Berhasil disimpan ke Supabase Cloud!'
              : `Tersimpan di cloud dengan kode baru ${finalCode}!`,
        };
      }

      if (error?.code === '23505') {
        candidateCode = generateShareCode();
        continue;
      }

      throw error ?? new Error('Gagal menyimpan ke Supabase');
    }

    throw new Error('Tidak dapat membuat kode unik');
  } catch {
    return {
      shareCode: desiredCode,
      synced: false,
      message: 'Koneksi cloud gagal — tersimpan aman di localStorage.',
    };
  }
}

export async function loadWorldByShareCode(rawCode: string): Promise<{
  ok: boolean;
  shareCode?: string;
  title?: string;
  objects?: PlacedObject[];
  synced?: boolean;
  message: string;
}> {
  const code = rawCode.trim().toUpperCase();
  if (code.length !== 6) {
    return { ok: false, message: 'Share Code harus terdiri dari 6 karakter.' };
  }

  if (client) {
    try {
      const { data, error } = await client
        .from('saved_worlds')
        .select('share_code, title, objects')
        .eq('share_code', code)
        .maybeSingle();

      if (!error && data) {
        const objects = Array.isArray(data.objects) ? (data.objects as PlacedObject[]) : [];
        const title = String(data.title || 'Pulau Teman');
        return {
          ok: true,
          shareCode: String(data.share_code),
          title,
          objects,
          synced: true,
          message: `Pulau "${title}" berhasil dimuat dari Supabase Cloud!`,
        };
      }
    } catch {
      // Fall through to local share lookup
    }
  }

  const local = loadLocalShare(code);
  if (local) {
    return {
      ok: true,
      shareCode: local.shareCode,
      title: local.title,
      objects: local.objects,
      synced: false,
      message: `Pulau "${local.title}" dimuat dari penyimpanan lokal.`,
    };
  }

  return {
    ok: false,
    message: client
      ? `Kode "${code}" tidak ditemukan di cloud maupun lokal.`
      : `Kode "${code}" belum ditemukan di penyimpanan lokal.`,
  };
}

export async function fetchTopLeaderboard(limit = 10): Promise<{
  entries: LeaderboardEntry[];
  synced: boolean;
}> {
  if (client) {
    try {
      const { data, error } = await client
        .from('leaderboard')
        .select('id, player_name, completion_time_ms, created_at')
        .order('completion_time_ms', { ascending: true })
        .limit(limit);

      if (!error && Array.isArray(data)) {
        const entries: LeaderboardEntry[] = data.map((row) => ({
          id: String(row.id),
          playerName: String(row.player_name),
          completionTimeMs: Number(row.completion_time_ms),
          createdAt: String(row.created_at),
        }));
        return { entries, synced: true };
      }
    } catch {
      // Fallback to local leaderboard
    }
  }

  return {
    entries: loadLocalLeaderboard().slice(0, limit),
    synced: false,
  };
}

export async function submitLeaderboardScore(
  playerName: string,
  completionTimeMs: number
): Promise<{
  ok: boolean;
  synced: boolean;
  entries: LeaderboardEntry[];
  message: string;
}> {
  const cleanName = playerName.trim().slice(0, 32) || 'Penjelajah';
  const roundedMs = Math.max(5000, Math.round(completionTimeMs));

  // Always save locally too so offline view stays responsive
  const localEntries = addLocalLeaderboardEntry(cleanName, roundedMs);

  if (!client) {
    return {
      ok: true,
      synced: false,
      entries: localEntries,
      message: 'Skor tersimpan di leaderboard lokal.',
    };
  }

  try {
    const { error } = await client.from('leaderboard').insert({
      player_name: cleanName,
      completion_time_ms: roundedMs,
    });

    if (error) throw error;

    const latest = await fetchTopLeaderboard(10);
    return {
      ok: true,
      synced: true,
      entries: latest.entries,
      message: 'Skor berhasil masuk ke Leaderboard Cloud!',
    };
  } catch {
    return {
      ok: true,
      synced: false,
      entries: localEntries,
      message: 'Cloud gagal dijangkau — skor tersimpan di lokal.',
    };
  }
}
