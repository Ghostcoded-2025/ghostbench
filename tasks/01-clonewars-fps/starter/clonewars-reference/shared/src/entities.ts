import type { BossPhase, Difficulty, DropSlot, EnemyType, GameMode, MapId, PowerUpType, RoomStatus, WeaponType } from './constants.js';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaserBarrierState {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  active: boolean;
  timer: number;
}

export interface PowerUpState {
  id: string;
  x: number;
  y: number;
  type: PowerUpType;
  life: number;
  /** Frames before dropOwnerId can collect this pickup */
  spawnGrace?: number;
  dropOwnerId?: string;
}

export interface PlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  angle: number;
  health: number;
  maxHealth: number;
  score: number;
  kills: number;
  deaths: number;
  weapon: WeaponType;
  weaponsUnlocked: Record<WeaponType, boolean>;
  alive: boolean;
  shootCooldown: number;
  dashCooldown: number;
  dashInvincible: number;
  shieldActive: boolean;
  /** Remaining shield energy in sim frames (stored while off, drains while on) */
  shieldTime: number;
  grenades: number;
  energy: number;
  reloading: boolean;
  reloadTime: number;
  weaponAmmo: Record<WeaponType, number>;
  weaponReserve: Record<WeaponType, number>;
  weaponOverheat: Record<WeaponType, number>;
  /** 0 = ammo clip, 1 = grenade, 2 = shield */
  dropSlot: DropSlot;
  /** Frames remaining in a directional roll */
  rollTicks?: number;
  rollVx?: number;
  rollVy?: number;
}

export interface BulletState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  angle: number;
  life: number;
  type: WeaponType | 'sniper' | 'rocket' | 'shotgun' | 'droid';
  damage: number;
}

export interface EnemyState {
  id: string;
  x: number;
  y: number;
  angle: number;
  health: number;
  maxHealth: number;
  shootCooldown: number;
  type: EnemyType;
  shieldActive?: boolean;
  shieldHealth?: number;
  maxShield?: number;
  /** Frames until boss shield regenerates (bosses only) */
  shieldRechargeTimer?: number;
  phase?: BossPhase;
}

export type GrenadeFuseMode = 'timed' | 'impact';

export interface GrenadeState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** In-flight visual size */
  radius: number;
  /** Fuse frames remaining (timed mode) */
  fuseLife: number;
  fuseMode: GrenadeFuseMode;
  /** Distance traveled since throw */
  travel: number;
  /** Skip owner collision for a few frames after throw */
  spawnGrace: number;
  isRocket?: boolean;
}

export interface DeathMarkerState {
  id: string;
  x: number;
  y: number;
  playerName: string;
}

export interface WorldState {
  tick: number;
  wave: number;
  waveInProgress: boolean;
  waveComplete: boolean;
  teamScore: number;
  players: PlayerState[];
  enemies: EnemyState[];
  bullets: BulletState[];
  grenades: GrenadeState[];
  powerUps: PowerUpState[];
  deathMarkers: DeathMarkerState[];
  cover: Rect[];
  buildings: Rect[];
  laserBarriers: LaserBarrierState[];
  gameOver: boolean;
  matchTimeLeft?: number;
  mode: GameMode;
  difficulty: Difficulty;
  mapId: MapId;
}

export interface PlayerInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  aimAngle: number;
  shoot: boolean;
  weapon: WeaponType;
  grenade: boolean;
  dash: boolean;
  reload: boolean;
  useShield: boolean;
  dropItem: boolean;
  cycleDropSlot: boolean;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
}

export interface LobbyState {
  roomId: string;
  roomCode: string;
  status: RoomStatus;
  mode: GameMode;
  difficulty: Difficulty;
  mapId: MapId;
  maxPlayers: number;
  players: LobbyPlayer[];
  /** Host has the balance drawer open. */
  hostTuning?: boolean;
  /** Name of the last balance preset applied to this room, if any. */
  balanceName?: string;
}
