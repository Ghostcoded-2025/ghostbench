export const FPS = 60;
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
/** Simulation frames advanced per authoritative server tick (60 FPS sim @ 20 Hz) */
export const SIM_FRAMES_PER_SERVER_TICK = FPS / TICK_RATE;

/** Frames a spawned pickup stays on the map (5 seconds at 60 FPS) */
export const PICKUP_LIFETIME_FRAMES = FPS * 5;

/** Pickups granted per wave (wave-start spawns + enemy kills share this pool) */
export const WAVE_DROP_BUDGET_BASE = 16;
export const WAVE_DROP_BUDGET_MAX_SCALING = 4;
export const WAVE_DROP_BOSS_BONUS = 6;
/** Pre-placed on the map when a wave begins (counts toward budget) */
export const WAVE_START_DROP_COUNT = 8;
/** Seconds a pickup stays on the map before despawning */
export const PICKUP_LIFETIME_SEC = PICKUP_LIFETIME_FRAMES / FPS;

export function getWaveDropBudget(wave: number): number {
  const scaling = Math.min(
    WAVE_DROP_BUDGET_MAX_SCALING,
    Math.floor((wave - 1) / 4),
  );
  const bossBonus = wave % 5 === 0 ? WAVE_DROP_BOSS_BONUS : 0;
  return WAVE_DROP_BUDGET_BASE + scaling + bossBonus;
}

export type MapId = 0;

export const DEFAULT_MAP_ID: MapId = 0;

export const MAP_OPTIONS: { id: MapId; label: string }[] = [
  { id: 0, label: 'Battlefield' },
];

export const PLAYER_SIZE = 20;
export const PLAYER_SPEED = 5;
/** Downward acceleration per sim frame for thrown grenades */
export const GRENADE_GRAVITY = 0.28;
/** Frames a player roll/dash lasts at 60 FPS */
export const PLAYER_ROLL_FRAMES = 18;
export const BULLET_SPEED = 10;
export const BULLET_SIZE = 4;
export const DROID_SIZE = 32;
export const MAP_SIZE = 4000;
export const VIEWPORT_SIZE = 800;
export const MINI_MAP_SIZE = 200;
/** World-unit size for pillar tiles and snapped obstacle dimensions */
export const TERRAIN_TILE = 64;

export const SHOOT_COOLDOWN = 10;
export const MAX_PLAYERS = 4;
export const FFA_MATCH_DURATION_SEC = 300;

/** Preset slug — built-in values like `coop-easy` or custom admin-defined slugs */
export type Difficulty = string;
export type BuiltinDifficulty = 'easy' | 'medium' | 'hard' | 'impossible_v1' | 'impossible_v2';
export type GameMode = 'coop' | 'ffa';
export type WeaponType = 'blaster' | 'shotgun' | 'sniper' | 'dual' | 'rocket';

export const WEAPON_ORDER: WeaponType[] = ['blaster', 'shotgun', 'sniper', 'dual', 'rocket'];

export const WEAPON_LABELS: Record<WeaponType, string> = {
  blaster: 'Blaster',
  shotgun: 'Shotgun',
  sniper: 'Sniper',
  dual: 'Dual blasters',
  rocket: 'Rocket launcher',
};

export const WEAPON_HOTKEYS: Record<WeaponType, string> = {
  blaster: '1',
  shotgun: '2',
  sniper: '3',
  dual: '4',
  rocket: '5',
};
export type EnemyType =
  | 'battle_droid'
  | 'super_battle_droid'
  | 'droideka'
  | 'boss_grievous'
  | 'boss_commander'
  | 'charging_droid'
  | 'bomber_droid'
  | 'crab_droid'
  | 'sniper_droid'
  | 'kamikaze_droid'
  | 'support_droid'
  | 'swarm_droid';

export const ENEMY_TYPES: EnemyType[] = [
  'battle_droid',
  'super_battle_droid',
  'droideka',
  'boss_grievous',
  'boss_commander',
  'charging_droid',
  'bomber_droid',
  'crab_droid',
  'sniper_droid',
  'kamikaze_droid',
  'support_droid',
  'swarm_droid',
];

export const DEFAULT_DROID_SIZE_MULTIPLIERS: Record<EnemyType, number> = {
  battle_droid: 1,
  super_battle_droid: 1.3,
  droideka: 0.9,
  boss_grievous: 5,
  boss_commander: 2,
  charging_droid: 0.8,
  bomber_droid: 0.75,
  crab_droid: 0.95,
  sniper_droid: 1.1,
  kamikaze_droid: 0.7,
  support_droid: 1,
  swarm_droid: 0.6,
};

export type SessionType = 'solo' | 'coop' | 'ffa';

export type DropSlot = 0 | 1 | 2;

export type PowerUpType =
  | 'health'
  | 'shield'
  | 'grenade'
  | 'ammo_shotgun'
  | 'ammo_sniper'
  | 'ammo_rocket'
  | 'ammo_dual'
  | 'weapon_shotgun'
  | 'weapon_sniper'
  | 'weapon_rocket'
  | 'weapon_dual';

export type BossPhase = 'normal' | 'enraged' | 'final';
export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface DifficultySettings {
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
}

export const DIFFICULTY_SETTINGS: Record<BuiltinDifficulty, DifficultySettings> = {
  easy: {
    droidHealth: 1,
    droidShootRate: 3500,
    waveMultiplier: 0.8,
    superBattleDroidRatio: 0,
    droidekaRatio: 0,
    chargingRatio: 0,
    bomberRatio: 0,
    crabRatio: 0,
    sniperRatio: 0,
    kamikazeRatio: 0,
    supportRatio: 0,
    swarmRatio: 0,
  },
  medium: {
    droidHealth: 1,
    droidShootRate: 2500,
    waveMultiplier: 1.2,
    superBattleDroidRatio: 0.2,
    droidekaRatio: 0,
    chargingRatio: 0.1,
    bomberRatio: 0.08,
    crabRatio: 0.06,
    sniperRatio: 0.05,
    kamikazeRatio: 0.05,
    supportRatio: 0.05,
    swarmRatio: 0.1,
  },
  hard: {
    droidHealth: 2,
    droidShootRate: 1800,
    waveMultiplier: 1.8,
    superBattleDroidRatio: 0.3,
    droidekaRatio: 0.1,
    chargingRatio: 0.15,
    bomberRatio: 0.1,
    crabRatio: 0.08,
    sniperRatio: 0.1,
    kamikazeRatio: 0.1,
    supportRatio: 0.1,
    swarmRatio: 0.15,
  },
  impossible_v1: {
    droidHealth: 3,
    droidShootRate: 1200,
    waveMultiplier: 2.5,
    superBattleDroidRatio: 0.4,
    droidekaRatio: 0.2,
    chargingRatio: 0.2,
    bomberRatio: 0.12,
    crabRatio: 0.1,
    sniperRatio: 0.15,
    kamikazeRatio: 0.15,
    supportRatio: 0.15,
    swarmRatio: 0.2,
  },
  impossible_v2: {
    droidHealth: 4,
    droidShootRate: 900,
    waveMultiplier: 3.0,
    superBattleDroidRatio: 0.45,
    droidekaRatio: 0.25,
    chargingRatio: 0.22,
    bomberRatio: 0.14,
    crabRatio: 0.12,
    sniperRatio: 0.18,
    kamikazeRatio: 0.18,
    supportRatio: 0.18,
    swarmRatio: 0.25,
  },
};

export const WEAPON_CLIP_SIZE: Record<WeaponType, number> = {
  blaster: 999,
  shotgun: 8,
  sniper: 5,
  dual: 40,
  rocket: 1,
};

export const WEAPON_RESERVE: Record<WeaponType, number> = {
  blaster: 9999,
  shotgun: 24,
  sniper: 15,
  dual: 120,
  rocket: 6,
};

export type BulletKind = WeaponType | 'sniper' | 'rocket' | 'shotgun' | 'droid';

/** Damage per droid shot (stored on bullet.damage at spawn) */
export const DROID_BULLET_DAMAGE: Record<EnemyType, number> = {
  battle_droid: 2,
  swarm_droid: 1,
  charging_droid: 2,
  bomber_droid: 0,
  crab_droid: 0,
  support_droid: 2,
  super_battle_droid: 3,
  droideka: 4,
  sniper_droid: 5,
  boss_commander: 10,
  boss_grievous: 14,
  kamikaze_droid: 0,
};

/** Melee / explosion damage when a droid touches the player */
export const DROID_CONTACT_DAMAGE: Record<EnemyType, number> = {
  battle_droid: 2,
  swarm_droid: 1,
  charging_droid: 4,
  bomber_droid: 12,
  crab_droid: 8,
  support_droid: 2,
  super_battle_droid: 3,
  droideka: 3,
  sniper_droid: 2,
  boss_commander: 12,
  boss_grievous: 16,
  kamikaze_droid: 10,
};

/** Per-shot damage shown in HUD (shotgun = per pellet, dual = per bolt) */
export const WEAPON_DAMAGE: Record<WeaponType, number> = {
  blaster: 2,
  shotgun: 3,
  sniper: 12,
  dual: 2,
  rocket: 18,
};

/** Body damage when shield is down */
export function getBulletBodyDamage(type: BulletKind): number {
  switch (type) {
    case 'sniper':
      return 12;
    case 'rocket':
      return 18;
    case 'shotgun':
      return 3;
    case 'dual':
    case 'blaster':
      return 2;
    case 'droid':
      return 2;
    default:
      return 1;
  }
}

/** Shield damage — blasters chip shields slowly, snipers/rockets punch through */
export function getBulletShieldDamage(type: BulletKind): number {
  switch (type) {
    case 'sniper':
      return 10;
    case 'rocket':
      return 12;
    case 'shotgun':
      return 4;
    case 'dual':
      return 2;
    case 'blaster':
      return 1;
    case 'droid':
      return 1;
    default:
      return 0;
  }
}

export function isPlayerBullet(type: BulletKind): boolean {
  return type !== 'droid';
}
