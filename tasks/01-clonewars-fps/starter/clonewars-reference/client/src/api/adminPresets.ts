import {
  DEFAULT_PRESET_CONFIG,
  ENEMY_TYPES,
  defaultEnemyLootDrop,
  normalizePresetConfig,
  type EnemyType,
  type GamePreset,
  type GamePresetConfig,
} from '@clonewars/shared';
import { getAccessToken, getSupabase, isSupabaseConfigured } from './auth.js';

export type AdminPresetRow = GamePreset & {
  created_at?: string;
  updated_at?: string;
};

function rowToPreset(row: Record<string, unknown>): AdminPresetRow {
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
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export async function listAllPresetsAdmin(): Promise<AdminPresetRow[]> {
  if (!isSupabaseConfigured()) return [];
  const sb = getSupabase();
  const { data, error } = await sb
    .from('clonewars_game_presets')
    .select('*')
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return (data ?? []).map((row) => rowToPreset(row as Record<string, unknown>));
}

export type PresetInput = {
  slug: string;
  name: string;
  description?: string | null;
  mode: GamePreset['mode'];
  is_active: boolean;
  sort_order: number;
  config: GamePresetConfig;
  archived_at?: string | null;
};

export async function createPresetAdmin(input: PresetInput): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('clonewars_game_presets').insert(input);
  if (error) throw error;
}

export async function updatePresetAdmin(id: string, patch: Partial<PresetInput>): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('clonewars_game_presets').update(patch).eq('id', id);
  if (error) throw error;
}

export async function archivePresetAdmin(id: string): Promise<void> {
  await updatePresetAdmin(id, { is_active: false, archived_at: new Date().toISOString() });
}

export async function restorePresetAdmin(id: string): Promise<void> {
  await updatePresetAdmin(id, { is_active: true, archived_at: null });
}

/** Set droidBaseSize on every preset (all difficulties / modes). Returns count updated. */
export async function applyDroidBaseSizeToAllPresets(size: number): Promise<number> {
  if (!Number.isFinite(size) || size < 8) throw new Error('Droid size must be at least 8');
  const rows = await listAllPresetsAdmin();
  await Promise.all(
    rows.map((row) =>
      updatePresetAdmin(row.id, {
        config: normalizePresetConfig({ ...row.config, droidBaseSize: size }, row.mode),
      }),
    ),
  );
  return rows.length;
}

export function defaultPresetConfig(mode: GamePreset['mode']): GamePresetConfig {
  return normalizePresetConfig(DEFAULT_PRESET_CONFIG, mode);
}

export function disabledEnemyLootDropTypes(config: GamePresetConfig): string {
  return ENEMY_TYPES.filter((type) => config.enemyLootDrop[type] === false).join(', ');
}

export function parseDisabledEnemyLootDropTypes(value: string): Record<EnemyType, boolean> {
  const disabled = new Set(
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  );
  const lootDrop = defaultEnemyLootDrop();
  for (const type of ENEMY_TYPES) {
    lootDrop[type] = !disabled.has(type);
  }
  return lootDrop;
}

export async function verifyAdminAccess(): Promise<boolean> {
  const token = await getAccessToken();
  if (!token) return false;
  const sb = getSupabase();
  const { data, error } = await sb.rpc('is_clonewars_admin_user');
  return !error && data === true;
}
