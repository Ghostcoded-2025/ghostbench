import {
  BULLET_SIZE,
  BULLET_SPEED,
  DEFAULT_DROID_SIZE_MULTIPLIERS,
  DROID_BULLET_DAMAGE,
  DROID_CONTACT_DAMAGE,
  DROID_SIZE,
  DIFFICULTY_SETTINGS,
  ENEMY_TYPES,
  FFA_MATCH_DURATION_SEC,
  PICKUP_LIFETIME_SEC,
  PLAYER_SIZE,
  PLAYER_SPEED,
  SHOOT_COOLDOWN,
  WAVE_DROP_BOSS_BONUS,
  WAVE_DROP_BUDGET_BASE,
  WAVE_DROP_BUDGET_MAX_SCALING,
  WAVE_START_DROP_COUNT,
  type BuiltinDifficulty,
  type DifficultySettings,
  type EnemyType,
  type GameMode,
} from './constants.js';

/** Full tunable ruleset for a Clone Wars game mode preset */
export interface GamePresetConfig {
  droidHealth: number;
  droidShootRate: number;
  waveMultiplier: number;
  superBattleDroidRatio: number;
  droidekaRatio: number;
  chargingRatio: number;
  bomberRatio: number;
  crabRatio: number;
  sniperRatio: number;
  kamikazeRatio: number;
  supportRatio: number;
  swarmRatio: number;
  waveSpawnBase: number;
  waveSpawnCap: number;
  waveSpawnScaling: number;
  ffaMatchDurationSec: number;
  friendlyFire: boolean;
  sharedScore: boolean;
  droidBulletDamage: Record<EnemyType, number>;
  droidContactDamage: Record<EnemyType, number>;
  waveDropBudgetBase: number;
  waveDropBudgetMaxScaling: number;
  waveDropBossBonus: number;
  waveStartDropCount: number;
  /** Seconds before a pickup despawns */
  pickupLifetimeSec: number;
  /** 0–1 chance a normal enemy kill spawns loot (if budget remains) */
  enemyDropChance: number;
  /** 0–1 chance a boss kill spawns loot (if budget remains) */
  bossDropChance: number;
  /** Droideka shield HP = droidekaShieldBase + droidHealth × droidekaShieldPerHealth */
  droidekaShieldBase: number;
  droidekaShieldPerHealth: number;
  /** Boss energy shield HP (regenerates after break) */
  bossShieldHealth: number;
  /** Seconds before a boss shield comes back after breaking */
  bossShieldRechargeSec: number;
  /** Per enemy type — false disables loot drops from that droid */
  enemyLootDrop: Record<EnemyType, boolean>;
  /** Spawn wave-start loot near players instead of random map positions */
  waveStartDropNearPlayers: boolean;
  /** Droideka ms between dual-bolt volleys (slower than player dual blasters) */
  droidekaShootRateMs: number;
  /** Grenade throw speed (world units per sim frame) */
  grenadeThrowSpeed: number;
  /** Max travel distance before grenade detonates */
  grenadeMaxRange: number;
  grenadeFuseMode: 'timed' | 'impact';
  /** Seconds before detonation in timed fuse mode */
  grenadeFuseSec: number;
  grenadeExplosionRadius: number;
  grenadeDamage: number;
  /** Player roll distance in world units */
  playerRollDistance: number;
  /** Seconds of shield energy granted per pickup or drop unit */
  playerShieldDurationSec: number;
  /** Relative weight for shield loot drops (0 = never) */
  shieldLootDropWeight: number;
  /** Max shield pickup units storable (total cap = this × playerShieldDurationSec) */
  playerShieldMaxCharges: number;
  /** Bomber detonation proximity radius in world units */
  bomberProximityRadius: number;
  bomberExplosionRadius: number;
  bomberExplosionDamage: number;
  /** Crab melee contact damage per hit */
  crabContactDamage: number;
  /** Ms between crab melee hits on the same target */
  crabContactCooldownMs: number;
  /** Tunable sniper rifle (formerly "rockets" weapon slot) */
  sniperWeapon: WeaponPresetConfig;
  /** Tunable rocket launcher with splash damage */
  rocketWeapon: WeaponPresetConfig;
  /** Player collision/render radius in world units */
  playerSize: number;
  /** Player movement speed per simulation frame */
  playerSpeed: number;
  /** Base droid size before per-type multipliers */
  droidBaseSize: number;
  /** Per-type size multiplier on droidBaseSize */
  droidSizeMultipliers: Record<EnemyType, number>;
  /** Base droid movement speed before per-type multipliers */
  droidBaseSpeed: number;
  /** Projectile speed per simulation frame (player and droid bolts) */
  bulletSpeed: number;
  /** Projectile collision/render radius */
  bulletSize: number;
  /** Base shoot cooldown in sim frames (dual blasters use half) */
  shootCooldownFrames: number;
}

/** Per-weapon tuning exposed in admin presets */
export interface WeaponPresetConfig {
  clipSize: number;
  startingReserve: number;
  /** Reserve clips granted by an ammo pickup */
  ammoPickupClips: number;
  /** Reserve clips granted by a weapon pickup */
  weaponPickupClips: number;
  bodyDamage: number;
  shieldDamage: number;
  /** Multiplier on base shoot cooldown frames */
  cooldownMult: number;
  overheatPerShot: number;
  /** Relative weight in random loot pool (0 = never rolled) */
  lootDropWeight: number;
  /** Splash radius in world units (rocket launcher only) */
  splashRadius?: number;
  /** Center splash damage (rocket launcher only) */
  splashDamage?: number;
}

export const DEFAULT_SNIPER_WEAPON: WeaponPresetConfig = {
  clipSize: 5,
  startingReserve: 15,
  ammoPickupClips: 2,
  weaponPickupClips: 3,
  bodyDamage: 12,
  shieldDamage: 10,
  cooldownMult: 3.5,
  overheatPerShot: 20,
  lootDropWeight: 1,
};

export const DEFAULT_ROCKET_WEAPON: WeaponPresetConfig = {
  clipSize: 1,
  startingReserve: 6,
  ammoPickupClips: 1,
  weaponPickupClips: 2,
  bodyDamage: 18,
  shieldDamage: 12,
  cooldownMult: 5.5,
  overheatPerShot: 25,
  lootDropWeight: 0.35,
  splashRadius: 130,
  splashDamage: 14,
};

export function defaultEnemyLootDrop(): Record<EnemyType, boolean> {
  return Object.fromEntries(ENEMY_TYPES.map((type) => [type, true])) as Record<EnemyType, boolean>;
}

export function defaultDroidSizeMultipliers(): Record<EnemyType, number> {
  return { ...DEFAULT_DROID_SIZE_MULTIPLIERS };
}

export interface GamePreset {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  mode: GameMode;
  isActive: boolean;
  sortOrder: number;
  archivedAt: string | null;
  config: GamePresetConfig;
}

function difficultyToConfig(mode: GameMode, settings: DifficultySettings): GamePresetConfig {
  return {
    ...settings,
    waveSpawnBase: 5,
    waveSpawnCap: 20,
    waveSpawnScaling: 1.5,
    ffaMatchDurationSec: FFA_MATCH_DURATION_SEC,
    friendlyFire: mode === 'ffa',
    sharedScore: mode === 'coop',
    droidBulletDamage: { ...DROID_BULLET_DAMAGE },
    droidContactDamage: { ...DROID_CONTACT_DAMAGE },
    waveDropBudgetBase: WAVE_DROP_BUDGET_BASE,
    waveDropBudgetMaxScaling: WAVE_DROP_BUDGET_MAX_SCALING,
    waveDropBossBonus: WAVE_DROP_BOSS_BONUS,
    waveStartDropCount: WAVE_START_DROP_COUNT,
    pickupLifetimeSec: PICKUP_LIFETIME_SEC,
    enemyDropChance: 1,
    bossDropChance: 1,
    droidekaShieldBase: 40,
    droidekaShieldPerHealth: 10,
    bossShieldHealth: 150,
    bossShieldRechargeSec: 10,
    enemyLootDrop: defaultEnemyLootDrop(),
    waveStartDropNearPlayers: true,
    droidekaShootRateMs: 1800,
    grenadeThrowSpeed: 8,
    grenadeMaxRange: 130,
    grenadeFuseMode: 'impact',
    grenadeFuseSec: 2.5,
    grenadeExplosionRadius: 150,
    grenadeDamage: 10,
    playerRollDistance: 175,
    playerShieldDurationSec: 10,
    shieldLootDropWeight: 0.35,
    playerShieldMaxCharges: 5,
    bomberProximityRadius: 60,
    bomberExplosionRadius: 150,
    bomberExplosionDamage: 12,
    crabContactDamage: 8,
    crabContactCooldownMs: 500,
    sniperWeapon: { ...DEFAULT_SNIPER_WEAPON },
    rocketWeapon: { ...DEFAULT_ROCKET_WEAPON },
    playerSize: PLAYER_SIZE,
    playerSpeed: PLAYER_SPEED,
    droidBaseSize: DROID_SIZE,
    droidSizeMultipliers: defaultDroidSizeMultipliers(),
    droidBaseSpeed: 1.5,
    bulletSpeed: BULLET_SPEED,
    bulletSize: BULLET_SIZE,
    shootCooldownFrames: SHOOT_COOLDOWN,
  };
}

/** Built-in fallback presets (used when DB is unavailable) */
export const BUILTIN_GAME_PRESETS: GamePreset[] = (['easy', 'medium', 'hard', 'impossible_v1', 'impossible_v2'] as BuiltinDifficulty[]).flatMap(
  (difficulty, i) => {
    const settings = DIFFICULTY_SETTINGS[difficulty];
    const label = difficulty.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return (['coop', 'ffa'] as GameMode[]).map((mode, j) => ({
      id: `builtin-${mode}-${difficulty}`,
      slug: `${mode}-${difficulty}`,
      name: `${mode === 'coop' ? 'Co-op' : 'FFA'} — ${label}`,
      description: null,
      mode,
      isActive: true,
      sortOrder: i * 2 + j,
      archivedAt: null,
      config: difficultyToConfig(mode, settings),
    }));
  },
);

export function getWaveDropBudgetFromConfig(wave: number, config: GamePresetConfig): number {
  const scaling = Math.min(
    config.waveDropBudgetMaxScaling,
    Math.floor((wave - 1) / 4),
  );
  const bossBonus = wave % 5 === 0 ? config.waveDropBossBonus : 0;
  return config.waveDropBudgetBase + scaling + bossBonus;
}

export function getWaveSpawnCount(wave: number, config: GamePresetConfig): number {
  return Math.floor(
    config.waveSpawnBase + Math.min(wave * config.waveSpawnScaling, config.waveSpawnCap) * config.waveMultiplier,
  );
}

/** Fill missing/partial DB config so simulation never receives undefined fields */
export function normalizePresetConfig(
  partial: Partial<GamePresetConfig> | null | undefined,
  mode: GameMode = 'coop',
): GamePresetConfig {
  const defaults = difficultyToConfig(mode, DIFFICULTY_SETTINGS.easy);
  if (!partial || typeof partial !== 'object') return defaults;
  return {
    ...defaults,
    ...partial,
    droidBulletDamage: { ...defaults.droidBulletDamage, ...partial.droidBulletDamage },
    droidContactDamage: { ...defaults.droidContactDamage, ...partial.droidContactDamage },
    enemyLootDrop: { ...defaults.enemyLootDrop, ...partial.enemyLootDrop },
    droidSizeMultipliers: { ...defaults.droidSizeMultipliers, ...partial.droidSizeMultipliers },
    waveDropBudgetBase: Number(partial.waveDropBudgetBase ?? defaults.waveDropBudgetBase),
    waveDropBudgetMaxScaling: Number(partial.waveDropBudgetMaxScaling ?? defaults.waveDropBudgetMaxScaling),
    waveDropBossBonus: Number(partial.waveDropBossBonus ?? defaults.waveDropBossBonus),
    waveStartDropCount: Number(partial.waveStartDropCount ?? defaults.waveStartDropCount),
    pickupLifetimeSec: Number(partial.pickupLifetimeSec ?? defaults.pickupLifetimeSec),
    enemyDropChance: Number(partial.enemyDropChance ?? defaults.enemyDropChance),
    bossDropChance: Number(partial.bossDropChance ?? defaults.bossDropChance),
    droidekaShieldBase: Number(partial.droidekaShieldBase ?? defaults.droidekaShieldBase),
    droidekaShieldPerHealth: Number(partial.droidekaShieldPerHealth ?? defaults.droidekaShieldPerHealth),
    bossShieldHealth: Number(partial.bossShieldHealth ?? defaults.bossShieldHealth),
    bossShieldRechargeSec: Number(partial.bossShieldRechargeSec ?? defaults.bossShieldRechargeSec),
    waveStartDropNearPlayers: partial.waveStartDropNearPlayers ?? defaults.waveStartDropNearPlayers,
    droidekaShootRateMs: Number(partial.droidekaShootRateMs ?? defaults.droidekaShootRateMs),
    grenadeThrowSpeed: Number(partial.grenadeThrowSpeed ?? defaults.grenadeThrowSpeed),
    grenadeMaxRange: Number(partial.grenadeMaxRange ?? defaults.grenadeMaxRange),
    grenadeFuseMode: partial.grenadeFuseMode === 'timed' ? 'timed' : defaults.grenadeFuseMode,
    grenadeFuseSec: Number(partial.grenadeFuseSec ?? defaults.grenadeFuseSec),
    grenadeExplosionRadius: Number(partial.grenadeExplosionRadius ?? defaults.grenadeExplosionRadius),
    grenadeDamage: Number(partial.grenadeDamage ?? defaults.grenadeDamage),
    playerRollDistance: Number(partial.playerRollDistance ?? defaults.playerRollDistance),
    playerShieldDurationSec: Number(partial.playerShieldDurationSec ?? defaults.playerShieldDurationSec),
    shieldLootDropWeight: Number(partial.shieldLootDropWeight ?? defaults.shieldLootDropWeight),
    playerShieldMaxCharges: Number(partial.playerShieldMaxCharges ?? defaults.playerShieldMaxCharges),
    bomberProximityRadius: Number(partial.bomberProximityRadius ?? defaults.bomberProximityRadius),
    bomberExplosionRadius: Number(partial.bomberExplosionRadius ?? defaults.bomberExplosionRadius),
    bomberExplosionDamage: Number(partial.bomberExplosionDamage ?? defaults.bomberExplosionDamage),
    crabContactDamage: Number(partial.crabContactDamage ?? defaults.crabContactDamage),
    crabContactCooldownMs: Number(partial.crabContactCooldownMs ?? defaults.crabContactCooldownMs),
    sniperWeapon: { ...defaults.sniperWeapon, ...(partial.sniperWeapon ?? {}) },
    rocketWeapon: { ...defaults.rocketWeapon, ...(partial.rocketWeapon ?? {}) },
    playerSize: Number(partial.playerSize ?? defaults.playerSize),
    playerSpeed: Number(partial.playerSpeed ?? defaults.playerSpeed),
    droidBaseSize: Number(partial.droidBaseSize ?? defaults.droidBaseSize),
    droidBaseSpeed: Number(partial.droidBaseSpeed ?? defaults.droidBaseSpeed),
    bulletSpeed: Number(partial.bulletSpeed ?? defaults.bulletSpeed),
    bulletSize: Number(partial.bulletSize ?? defaults.bulletSize),
    shootCooldownFrames: Number(partial.shootCooldownFrames ?? defaults.shootCooldownFrames),
  };
}

export function resolvePresetConfig(
  slug: string,
  presets: GamePreset[] = BUILTIN_GAME_PRESETS,
): { preset: GamePreset; config: GamePresetConfig } {
  const preset = presets.find((p) => p.slug === slug && p.isActive && !p.archivedAt);
  if (preset) return { preset, config: normalizePresetConfig(preset.config, preset.mode) };

  const legacyDifficulty = slug as BuiltinDifficulty;
  if (DIFFICULTY_SETTINGS[legacyDifficulty]) {
    const coopSlug = `coop-${legacyDifficulty}`;
    const fallback =
      presets.find((p) => p.slug === coopSlug) ??
      BUILTIN_GAME_PRESETS.find((p) => p.slug === coopSlug);
    if (fallback) return { preset: fallback, config: normalizePresetConfig(fallback.config, fallback.mode) };
  }

  const defaultPreset = presets.find((p) => p.isActive && !p.archivedAt) ?? BUILTIN_GAME_PRESETS[0];
  return { preset: defaultPreset, config: normalizePresetConfig(defaultPreset.config, defaultPreset.mode) };
}

export function configFromDifficultySettings(
  mode: GameMode,
  settings: DifficultySettings,
): GamePresetConfig {
  return difficultyToConfig(mode, settings);
}

export const DEFAULT_PRESET_CONFIG: GamePresetConfig = difficultyToConfig('coop', DIFFICULTY_SETTINGS.easy);
