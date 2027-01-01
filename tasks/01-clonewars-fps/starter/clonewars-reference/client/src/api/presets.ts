import {
  BUILTIN_GAME_PRESETS,
  normalizePresetConfig,
  type GamePreset,
  type GamePresetConfig,
} from '@clonewars/shared';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

function headers() {
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
}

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

export async function fetchActivePresets(): Promise<GamePreset[]> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return BUILTIN_GAME_PRESETS;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/clonewars_game_presets?is_active=eq.true&archived_at=is.null&order=sort_order.asc,name.asc&select=*`,
      { headers: headers() },
    );
    if (!res.ok) return BUILTIN_GAME_PRESETS;
    const rows = (await res.json()) as Record<string, unknown>[];
    return rows.length > 0 ? rows.map(rowToPreset) : BUILTIN_GAME_PRESETS;
  } catch {
    return BUILTIN_GAME_PRESETS;
  }
}

export function presetSelectHtml(
  presets: GamePreset[],
  selectedSlug: string,
  id = 'preset',
): string {
  return `<select id="${id}">${presets
    .map(
      (p) =>
        `<option value="${p.slug}" ${selectedSlug === p.slug ? 'selected' : ''}>${p.name}</option>`,
    )
    .join('')}</select>`;
}

export function findPreset(presets: GamePreset[], slug: string): GamePreset {
  return presets.find((p) => p.slug === slug) ?? presets[0] ?? BUILTIN_GAME_PRESETS[0];
}
