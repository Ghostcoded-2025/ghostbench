import {
  BUILTIN_GAME_PRESETS,
  normalizePresetConfig,
  resolvePresetConfig,
  type GamePreset,
  type GamePresetConfig,
} from '@clonewars/shared';

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

let cachedPresets: GamePreset[] = BUILTIN_GAME_PRESETS;
let lastFetch = 0;
const CACHE_MS = 60_000;

function rowToPreset(row: Record<string, unknown>): GamePreset {
  const mode = row.mode as GamePreset['mode'];
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: row.description ? String(row.description) : null,
    mode,
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order ?? 0),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    config: normalizePresetConfig(row.config as Partial<GamePresetConfig>, mode),
  };
}

export async function refreshPresets(): Promise<GamePreset[]> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return cachedPresets;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/clonewars_game_presets?is_active=eq.true&archived_at=is.null&order=sort_order.asc,name.asc&select=*`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      },
    );
    if (!res.ok) return cachedPresets;
    const rows = (await res.json()) as Record<string, unknown>[];
    if (rows.length > 0) cachedPresets = rows.map(rowToPreset);
    lastFetch = Date.now();
  } catch {
    // keep cached / built-in fallback
  }
  return cachedPresets;
}

export async function getActivePresets(): Promise<GamePreset[]> {
  if (Date.now() - lastFetch > CACHE_MS) await refreshPresets();
  return cachedPresets;
}

export function getPresetConfig(slug: string): GamePresetConfig {
  return resolvePresetConfig(slug, cachedPresets).config;
}

export function getPreset(slug: string): GamePreset {
  return resolvePresetConfig(slug, cachedPresets).preset;
}

void refreshPresets();
