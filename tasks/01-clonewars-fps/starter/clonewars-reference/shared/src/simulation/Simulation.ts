import {
  FPS,
  GRENADE_GRAVITY,
  MAP_SIZE,
  PLAYER_ROLL_FRAMES,
  SIM_FRAMES_PER_SERVER_TICK,
  TERRAIN_TILE,
  type MapId,
  WEAPON_CLIP_SIZE,
  WEAPON_ORDER,
  WEAPON_RESERVE,
  getBulletBodyDamage,
  getBulletShieldDamage,
  type BulletKind,
  type Difficulty,
  type EnemyType,
  type GameMode,
  type PowerUpType,
  type WeaponType,
} from '../constants.js';
import {
  applyEntitySeparation,
  canEntityOccupy,
  collectEntityCircles,
  findSpawnPosition,
  separationPenaltyAt,
} from '../entityCollision.js';
import { MapSpatialIndex } from '../spatialGrid.js';
import { getEnemyStats, pickEnemyType } from '../enemyStats.js';
import {
  getWaveDropBudgetFromConfig,
  getWaveSpawnCount,
  resolvePresetConfig,
  normalizePresetConfig,
  type GamePresetConfig,
  type WeaponPresetConfig,
} from '../gamePresets.js';
import type {
  BulletState,
  EnemyState,
  GrenadeState,
  LaserBarrierState,
  PlayerInput,
  PlayerState,
  PowerUpState,
  Rect,
  WorldState,
} from '../entities.js';

let nextId = 1;
export function uid(prefix = 'id'): string {
  return `${prefix}_${nextId++}`;
}

export function resetIdCounter(): void {
  nextId = 1;
}

function rng(seed: number): number {
  seed = (seed * 9301 + 49297) % 233280;
  return seed / 233280;
}

const SPAWN_CLEAR = 260;
const SCATTER_COVER = 55;
const RING_COVER = 24;
const SCATTER_BUILDINGS = 8;
const RING_BUILDINGS = 6;
const RING_INNER = 340;
const RING_OUTER = 1500;

function snapTile(value: number, min = TERRAIN_TILE): number {
  return Math.max(min, Math.round(value / TERRAIN_TILE) * TERRAIN_TILE);
}

function clearOfSpawn(
  x: number,
  y: number,
  w: number,
  h: number,
  centerX: number,
  centerY: number,
): boolean {
  const cx = x + w / 2;
  const cy = y + h / 2;
  return Math.hypot(cx - centerX, cy - centerY) >= SPAWN_CLEAR;
}

function pushCover(
  cover: Rect[],
  x: number,
  y: number,
  size: number,
  centerX: number,
  centerY: number,
): void {
  if (!clearOfSpawn(x, y, size, size, centerX, centerY)) return;
  cover.push({ x, y, width: size, height: size });
}

function pushBuilding(
  buildings: Rect[],
  x: number,
  y: number,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
): void {
  if (!clearOfSpawn(x, y, width, height, centerX, centerY)) return;
  buildings.push({ x, y, width, height });
}

export function generateMap(
  _mapId: MapId,
  seed: number,
  centerX: number,
  centerY: number,
): { cover: Rect[]; buildings: Rect[]; laserBarriers: LaserBarrierState[] } {
  const cover: Rect[] = [];
  const buildings: Rect[] = [];
  let seedValue = seed;

  // Ring cover — visible obstacles near spawn without clogging the center
  for (let i = 0; i < RING_COVER; i++) {
    seedValue = rng(seedValue);
    const angle = (i / RING_COVER) * Math.PI * 2 + (seedValue - 0.5) * 0.5;
    seedValue = rng(seedValue);
    const dist = RING_INNER + seedValue * (RING_OUTER - RING_INNER);
    seedValue = rng(seedValue);
    const size = snapTile(55 + seedValue * 45, TERRAIN_TILE);
    const cx = centerX + Math.cos(angle) * dist;
    const cy = centerY + Math.sin(angle) * dist;
    pushCover(cover, cx - size / 2, cy - size / 2, size, centerX, centerY);
  }

  // Scattered cover across the full map
  for (let i = 0; i < SCATTER_COVER; i++) {
    seedValue = rng(seedValue);
    const size = snapTile(48 + seedValue * 48, TERRAIN_TILE);
    seedValue = rng(seedValue);
    const x = seedValue * (MAP_SIZE - size);
    seedValue = rng(seedValue);
    const y = seedValue * (MAP_SIZE - size);
    pushCover(cover, x, y, size, centerX, centerY);
  }

  // Ring buildings — a few larger pieces of cover in the mid ring
  for (let i = 0; i < RING_BUILDINGS; i++) {
    seedValue = rng(seedValue);
    const angle = (i / RING_BUILDINGS) * Math.PI * 2 + seedValue * 0.8;
    seedValue = rng(seedValue);
    const dist = RING_INNER + 120 + seedValue * (RING_OUTER - RING_INNER - 120);
    seedValue = rng(seedValue);
    const width = snapTile(128 + seedValue * 128, TERRAIN_TILE * 2);
    seedValue = rng(seedValue);
    const height = snapTile(128 + seedValue * 128, TERRAIN_TILE * 2);
    const cx = centerX + Math.cos(angle) * dist;
    const cy = centerY + Math.sin(angle) * dist;
    pushBuilding(buildings, cx - width / 2, cy - height / 2, width, height, centerX, centerY);
  }

  // Scattered buildings toward map edges
  for (let i = 0; i < SCATTER_BUILDINGS; i++) {
    seedValue = rng(seedValue);
    const width = snapTile(128 + seedValue * 128, TERRAIN_TILE * 2);
    seedValue = rng(seedValue);
    const height = snapTile(128 + seedValue * 128, TERRAIN_TILE * 2);
    seedValue = rng(seedValue);
    const x = seedValue * (MAP_SIZE - width);
    seedValue = rng(seedValue);
    const y = seedValue * (MAP_SIZE - height);
    pushBuilding(buildings, x, y, width, height, centerX, centerY);
  }

  return { cover, buildings, laserBarriers: [] };
}

function canMoveTo(x: number, y: number, size: number, mapIndex: MapSpatialIndex): boolean {
  return !mapIndex.collidesCircle(x, y, size);
}

function canEntityMoveTo(
  x: number,
  y: number,
  size: number,
  state: WorldState,
  mapIndex: MapSpatialIndex,
  config: GamePresetConfig,
  excludeId?: string,
): boolean {
  if (!canMoveTo(x, y, size, mapIndex)) return false;
  return canEntityOccupy(x, y, size, state, config, excludeId);
}

export function createPlayer(id: string, name: string, x: number, y: number): PlayerState {
  return {
    id,
    name,
    x,
    y,
    angle: 0,
    health: 100,
    maxHealth: 100,
    score: 0,
    kills: 0,
    deaths: 0,
    weapon: 'blaster',
    weaponsUnlocked: { blaster: true, shotgun: false, sniper: false, dual: false, rocket: false },
    alive: true,
    shootCooldown: 0,
    dashCooldown: 0,
    dashInvincible: 0,
    shieldActive: false,
    shieldTime: 0,
    grenades: 2,
    energy: 100,
    reloading: false,
    reloadTime: 0,
    weaponAmmo: { blaster: WEAPON_CLIP_SIZE.blaster, shotgun: 0, sniper: 0, dual: 0, rocket: 0 },
    weaponReserve: { blaster: WEAPON_RESERVE.blaster, shotgun: 0, sniper: 0, dual: 0, rocket: 0 },
    weaponOverheat: { blaster: 0, shotgun: 0, sniper: 0, dual: 0, rocket: 0 },
    dropSlot: 0,
  };
}

interface EnemyNavState {
  stuckTicks: number;
  detourAngle: number;
  /** Frames until bomber picks a new shifty angle */
  shiftTicks: number;
}

export class Simulation {
  state: WorldState;
  private inputs = new Map<string, PlayerInput>();
  private seed: number;
  private enemyNav = new Map<string, EnemyNavState>();
  private frameAccumulator = 0;
  private lastEnemyCheck = 0;
  private waveDelayTicks = 0;
  /** Remaining loot spawns allowed this wave (kills + wave-start placements) */
  private waveDropsRemaining = 0;
  private presetConfig: GamePresetConfig;
  private mapIndex: MapSpatialIndex;
  private prevDashInput = new Map<string, boolean>();
  private prevUseShieldInput = new Map<string, boolean>();
  private prevDropInput = new Map<string, boolean>();
  private prevCycleDropInput = new Map<string, boolean>();
  private crabContactCooldowns = new Map<string, number>();
  paused = false;

  constructor(opts: {
    mode?: GameMode;
    difficulty: Difficulty;
    mapId?: MapId;
    players: Array<{ id: string; name: string }>;
    seed?: number;
    presetConfig?: GamePresetConfig;
  }) {
    const resolved = opts.presetConfig
      ? {
          preset: { slug: opts.difficulty, mode: opts.mode ?? 'coop', config: opts.presetConfig },
          config: normalizePresetConfig(opts.presetConfig, opts.mode ?? 'coop'),
        }
      : resolvePresetConfig(opts.difficulty);
    this.presetConfig = resolved.config;
    const mode = opts.mode ?? resolved.preset.mode;
    this.seed = opts.seed ?? Math.random();
    const mapId = opts.mapId ?? 0;
    resetIdCounter();
    const center = MAP_SIZE / 2;
    const map = generateMap(mapId, this.seed * 100000, center, center);
    const spawnOffsets = [
      { x: -100, y: -100 },
      { x: 100, y: -100 },
      { x: -100, y: 100 },
      { x: 100, y: 100 },
    ];

    this.state = {
      tick: 0,
      wave: 1,
      waveInProgress: false,
      waveComplete: false,
      teamScore: 0,
      players: opts.players.map((p, i) =>
        createPlayer(p.id, p.name, center + spawnOffsets[i].x, center + spawnOffsets[i].y),
      ),
      enemies: [],
      bullets: [],
      grenades: [],
      powerUps: [],
      deathMarkers: [],
      cover: map.cover,
      buildings: map.buildings,
      laserBarriers: map.laserBarriers,
      gameOver: false,
      matchTimeLeft: mode === 'ffa' ? this.presetConfig.ffaMatchDurationSec : undefined,
      mode,
      difficulty: resolved.preset.slug,
      mapId,
    };

    this.startWave();
    this.mapIndex = new MapSpatialIndex(map.cover, map.buildings);
  }

  /**
   * Latest input wins. Socket.io runs over ordered TCP, so a sequence buffer
   * would only add delay. Callers should send ~20–30 Hz, not every frame.
   */
  setInput(playerId: string, input: PlayerInput): void {
    this.inputs.set(playerId, input);
  }

  /** Swap balance between ticks. Safe because the tick itself is synchronous. */
  applyPresetConfig(config: GamePresetConfig): void {
    this.presetConfig = normalizePresetConfig(config, this.state.mode);
  }

  /** Authoritative server step — fixed frame count, never tied to display refresh rate */
  advanceServerTick(): void {
    if (this.state.gameOver || this.paused) return;
    for (let i = 0; i < SIM_FRAMES_PER_SERVER_TICK; i++) {
      this.simulateFrame();
    }
  }

  /** Client / local step — uses real elapsed time so 120 Hz monitors do not run 2× speed */
  tick(dtMs: number): void {
    if (this.state.gameOver || this.paused) return;

    this.frameAccumulator += dtMs;
    const frameTime = 1000 / FPS;

    while (this.frameAccumulator >= frameTime) {
      this.frameAccumulator -= frameTime;
      this.simulateFrame();
    }
  }

  getSnapshot(): WorldState {
    return this.copyState(false);
  }

  /** Lighter payload for network ticks — omit static map geometry after first send */
  getNetworkSnapshot(omitMap: boolean): WorldState {
    return this.copyState(omitMap);
  }

  private copyState(omitMap: boolean): WorldState {
    const s = this.state;
    return {
      tick: s.tick,
      wave: s.wave,
      waveInProgress: s.waveInProgress,
      waveComplete: s.waveComplete,
      teamScore: s.teamScore,
      players: s.players.map((p) => ({ ...p, weaponsUnlocked: { ...p.weaponsUnlocked }, weaponAmmo: { ...p.weaponAmmo }, weaponReserve: { ...p.weaponReserve }, weaponOverheat: { ...p.weaponOverheat } })),
      enemies: s.enemies.map((e) => ({ ...e })),
      bullets: s.bullets.map((b) => ({ ...b })),
      grenades: s.grenades.map((g) => ({ ...g })),
      powerUps: s.powerUps.map((p) => ({ ...p })),
      deathMarkers: s.deathMarkers.map((m) => ({ ...m })),
      cover: omitMap ? [] : s.cover,
      buildings: omitMap ? [] : s.buildings,
      laserBarriers: s.laserBarriers.map((b) => ({ ...b })),
      gameOver: s.gameOver,
      matchTimeLeft: s.matchTimeLeft,
      mode: s.mode,
      difficulty: s.difficulty,
      mapId: s.mapId,
    };
  }

  private simulateFrame(): void {
    const s = this.state;
    s.tick++;

    if (s.mode === 'ffa' && s.matchTimeLeft !== undefined) {
      if (s.tick % FPS === 0) {
        s.matchTimeLeft--;
        if (s.matchTimeLeft <= 0) {
          s.gameOver = true;
          return;
        }
      }
    }

    for (const player of s.players) {
      if (!player.alive) continue;
      const input = this.inputs.get(player.id);
      if (input) this.updatePlayer(player, input);
    }

    this.updatePowerUps();
    this.updateBullets();
    this.updateEnemies();
    this.tickCrabCooldowns();
    applyEntitySeparation(s, this.presetConfig, MAP_SIZE);
    this.updateGrenades();
    this.checkWaveComplete();

    if (this.waveDelayTicks > 0) {
      this.waveDelayTicks--;
      if (this.waveDelayTicks === 0 && !s.gameOver) {
        this.startWave();
      }
    }

    if (s.mode === 'ffa') {
      const alive = s.players.filter((p) => p.alive);
      if (alive.length <= 1 && s.players.length > 1) {
        s.gameOver = true;
      }
    } else {
      const allDead = s.players.every((p) => !p.alive);
      if (allDead) s.gameOver = true;
    }
  }


  private tunableWeapon(w: WeaponType): WeaponPresetConfig | null {
    if (w === 'sniper') return this.presetConfig.sniperWeapon;
    if (w === 'rocket') return this.presetConfig.rocketWeapon;
    return null;
  }

  private weaponClipSize(w: WeaponType): number {
    return this.tunableWeapon(w)?.clipSize ?? WEAPON_CLIP_SIZE[w];
  }

  private weaponOverheatPerShot(w: WeaponType): number {
    const tunable = this.tunableWeapon(w);
    if (tunable) return tunable.overheatPerShot;
    return w === 'shotgun' ? 15 : 5;
  }

  private weaponCooldownMult(w: WeaponType): number {
    const tunable = this.tunableWeapon(w);
    if (tunable) return tunable.cooldownMult;
    return w === 'shotgun' ? 1.5 : 1;
  }

  private unlockWeapon(player: PlayerState, w: WeaponType): void {
    player.weaponsUnlocked[w] = true;
    const tunable = this.tunableWeapon(w);
    if (tunable && player.weaponReserve[w] === 0) {
      player.weaponReserve[w] = tunable.startingReserve;
    }
  }

  private grantWeaponAmmo(player: PlayerState, w: WeaponType, clipCount: number): void {
    this.unlockWeapon(player, w);
    const clip = this.weaponClipSize(w);
    player.weaponReserve[w] += clip * clipCount;
    if (player.weaponAmmo[w] === 0) player.weaponAmmo[w] = clip;
  }

  private updatePlayer(player: PlayerState, input: PlayerInput): void {
    const s = this.state;
    player.angle = input.aimAngle;

    if (input.weapon !== player.weapon && player.weaponsUnlocked[input.weapon]) {
      player.weapon = input.weapon;
    }

    if (player.shootCooldown > 0) player.shootCooldown--;
    if (player.dashCooldown > 0) player.dashCooldown--;
    if (player.dashInvincible > 0) player.dashInvincible--;
    if (player.shieldActive) {
      player.shieldTime--;
      if (player.shieldTime <= 0) {
        player.shieldTime = 0;
        player.shieldActive = false;
      }
    }

    if (input.useShield && !this.prevUseShieldInput.get(player.id)) {
      if (player.shieldActive) {
        player.shieldActive = false;
      } else if (player.shieldTime > 0) {
        player.shieldActive = true;
      }
    }
    this.prevUseShieldInput.set(player.id, input.useShield);

    if (input.cycleDropSlot && !this.prevCycleDropInput.get(player.id)) {
      player.dropSlot = ((player.dropSlot + 1) % 3) as 0 | 1 | 2;
    }
    this.prevCycleDropInput.set(player.id, input.cycleDropSlot);

    if (input.dropItem && !this.prevDropInput.get(player.id)) {
      this.tryDropItem(player);
    }
    this.prevDropInput.set(player.id, input.dropItem);

    if (player.energy < 100) player.energy = Math.min(100, player.energy + 0.5);

    if (player.reloading) {
      player.reloadTime--;
      if (player.reloadTime <= 0) {
        player.reloading = false;
        const w = player.weapon;
        const needed = this.weaponClipSize(w) - player.weaponAmmo[w];
        const transfer = Math.min(needed, player.weaponReserve[w]);
        player.weaponAmmo[w] += transfer;
        player.weaponReserve[w] -= transfer;
      }
    }

    for (const w of WEAPON_ORDER) {
      if (player.weaponOverheat[w] > 0) {
        player.weaponOverheat[w] = Math.max(0, player.weaponOverheat[w] - 2);
      }
    }

    let moveX = 0;
    let moveY = 0;
    if (input.up) moveY -= 1;
    if (input.down) moveY += 1;
    if (input.left) moveX -= 1;
    if (input.right) moveX += 1;
    let moveLen = Math.hypot(moveX, moveY);
    if (moveX !== 0 && moveY !== 0) {
      moveX *= 0.707;
      moveY *= 0.707;
      moveLen = Math.hypot(moveX, moveY);
    }

    if (player.rollTicks && player.rollTicks > 0) {
      const nx = player.x + (player.rollVx ?? 0);
      const ny = player.y + (player.rollVy ?? 0);
      if (canEntityMoveTo(nx, ny, this.presetConfig.playerSize, s, this.mapIndex, this.presetConfig, player.id)) {
        player.x = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, nx));
        player.y = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, ny));
      }
      player.rollTicks--;
    } else if (
      input.dash &&
      !this.prevDashInput.get(player.id) &&
      player.dashCooldown <= 0 &&
      player.energy >= 30
    ) {
      let rollAngle = player.angle;
      if (moveLen > 0) rollAngle = Math.atan2(moveY, moveX);
      const rollFrames = PLAYER_ROLL_FRAMES;
      const rollDist = this.presetConfig.playerRollDistance;
      player.rollTicks = rollFrames;
      player.rollVx = Math.cos(rollAngle) * (rollDist / rollFrames);
      player.rollVy = Math.sin(rollAngle) * (rollDist / rollFrames);
      player.dashInvincible = rollFrames + 6;
      player.dashCooldown = 120;
      player.energy -= 30;
    } else {
      const speedX = moveX * this.presetConfig.playerSpeed;
      const speedY = moveY * this.presetConfig.playerSpeed;
      const newX = player.x + speedX;
      const newY = player.y + speedY;
      if (canEntityMoveTo(newX, player.y, this.presetConfig.playerSize, s, this.mapIndex, this.presetConfig, player.id)) {
        player.x = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, newX));
      }
      if (canEntityMoveTo(player.x, newY, this.presetConfig.playerSize, s, this.mapIndex, this.presetConfig, player.id)) {
        player.y = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, newY));
      }
    }

    this.collectPowerUps(player);

    if (input.reload) this.reloadWeapon(player);
    if (input.shoot && player.shootCooldown <= 0 && !player.reloading) this.shoot(player);
    if (input.grenade && player.grenades > 0) {
      player.grenades--;
      const throwAngle = player.angle;
      const speed = this.presetConfig.grenadeThrowSpeed;
      const fuseFrames = Math.max(FPS, Math.round(this.presetConfig.grenadeFuseSec * FPS));
      const spawnDist = this.presetConfig.playerSize + 6;
      const lift = speed * 0.45;
      s.grenades.push({
        id: uid('grn'),
        ownerId: player.id,
        x: player.x + Math.cos(throwAngle) * spawnDist,
        y: player.y + Math.sin(throwAngle) * spawnDist,
        vx: Math.cos(throwAngle) * speed,
        vy: Math.sin(throwAngle) * speed - lift,
        radius: 8,
        fuseLife: fuseFrames,
        fuseMode: this.presetConfig.grenadeFuseMode,
        travel: 0,
        spawnGrace: 10,
      });
    }

    this.prevDashInput.set(player.id, input.dash);
  }

  private collectPowerUps(player: PlayerState): void {
    const s = this.state;
    s.powerUps = s.powerUps.filter((p) => {
      if (p.spawnGrace && p.spawnGrace > 0 && p.dropOwnerId === player.id) return true;
      if (Math.hypot(player.x - p.x, player.y - p.y) > this.presetConfig.playerSize + 14) return true;
      this.applyPowerUp(player, p.type);
      return false;
    });
  }

  private applyPowerUp(player: PlayerState, type: PowerUpType): void {
    switch (type) {
      case 'health':
        player.health = Math.min(player.maxHealth, player.health + 30);
        break;
      case 'shield':
        player.shieldTime = Math.min(
          this.playerShieldMaxFrames(),
          player.shieldTime + this.playerShieldPickupFrames(),
        );
        break;
      case 'grenade':
        player.grenades = Math.min(8, player.grenades + 2);
        break;
      case 'ammo_shotgun':
        this.grantWeaponAmmo(player, 'shotgun', 2);
        break;
      case 'ammo_sniper':
        this.grantWeaponAmmo(player, 'sniper', this.presetConfig.sniperWeapon.ammoPickupClips);
        break;
      case 'ammo_rocket':
        this.grantWeaponAmmo(player, 'rocket', this.presetConfig.rocketWeapon.ammoPickupClips);
        break;
      case 'ammo_dual':
        this.grantWeaponAmmo(player, 'dual', 2);
        break;
      case 'weapon_shotgun':
        this.grantWeaponAmmo(player, 'shotgun', 3);
        player.weaponAmmo.shotgun = this.weaponClipSize('shotgun');
        player.weapon = 'shotgun';
        break;
      case 'weapon_sniper':
        this.grantWeaponAmmo(player, 'sniper', this.presetConfig.sniperWeapon.weaponPickupClips);
        player.weaponAmmo.sniper = this.weaponClipSize('sniper');
        player.weapon = 'sniper';
        break;
      case 'weapon_rocket':
        this.grantWeaponAmmo(player, 'rocket', this.presetConfig.rocketWeapon.weaponPickupClips);
        player.weaponAmmo.rocket = this.weaponClipSize('rocket');
        player.weapon = 'rocket';
        break;
      case 'weapon_dual':
        this.grantWeaponAmmo(player, 'dual', 3);
        player.weaponAmmo.dual = this.weaponClipSize('dual');
        player.weapon = 'dual';
        break;
    }
  }

  private ammoPickupForWeapon(w: WeaponType): PowerUpType | null {
    switch (w) {
      case 'shotgun':
        return 'ammo_shotgun';
      case 'sniper':
        return 'ammo_sniper';
      case 'rocket':
        return 'ammo_rocket';
      case 'dual':
        return 'ammo_dual';
      default:
        return null;
    }
  }

  private tryDropItem(player: PlayerState): void {
    const slot = player.dropSlot;
    if (slot === 0) {
      const w = player.weapon;
      const pickupType = this.ammoPickupForWeapon(w);
      if (!pickupType || !player.weaponsUnlocked[w]) return;
      const clipSize = this.weaponClipSize(w);
      if (player.weaponReserve[w] < clipSize) return;
      player.weaponReserve[w] -= clipSize;
      this.spawnDroppedPickup(player, pickupType);
      return;
    }
    if (slot === 1) {
      if (player.grenades < 1) return;
      player.grenades--;
      this.spawnDroppedPickup(player, 'grenade');
      return;
    }
    const unit = this.playerShieldPickupFrames();
    if (player.shieldTime < unit) return;
    player.shieldTime -= unit;
    if (player.shieldActive && player.shieldTime <= 0) player.shieldActive = false;
    this.spawnDroppedPickup(player, 'shield');
  }

  private playerShieldPickupFrames(): number {
    return Math.max(FPS, Math.round(this.presetConfig.playerShieldDurationSec * FPS));
  }

  private playerShieldMaxFrames(): number {
    return this.playerShieldPickupFrames() * this.presetConfig.playerShieldMaxCharges;
  }

  private spawnDroppedPickup(player: PlayerState, type: PowerUpType): void {
    const offset = this.presetConfig.playerSize + 36;
    const x = player.x + Math.cos(player.angle) * offset;
    const y = player.y + Math.sin(player.angle) * offset;
    this.spawnPowerUp(x, y, type, this.pickupLifetimeFrames(), player.id);
  }

  private updatePowerUps(): void {
    const s = this.state;
    s.powerUps.forEach((p) => {
      p.life--;
      if (p.spawnGrace && p.spawnGrace > 0) p.spawnGrace--;
    });
    s.powerUps = s.powerUps.filter((p) => p.life > 0);
  }

  private pickupLifetimeFrames(): number {
    return Math.max(FPS, Math.round(this.presetConfig.pickupLifetimeSec * FPS));
  }

  private trySpawnWaveDrop(x: number, y: number): boolean {
    if (this.waveDropsRemaining <= 0) return false;
    this.spawnPowerUp(x, y, undefined, this.pickupLifetimeFrames());
    this.waveDropsRemaining--;
    return true;
  }

  private spawnWaveStartPickups(count: number): void {
    const spawnCount = Math.min(count, this.waveDropsRemaining);
    if (spawnCount <= 0) return;

    const alivePlayers = this.state.players.filter((p) => p.alive);
    for (let i = 0; i < spawnCount; i++) {
      if (this.waveDropsRemaining <= 0) break;

      if (this.presetConfig.waveStartDropNearPlayers && alivePlayers.length > 0) {
        const anchor = alivePlayers[i % alivePlayers.length];
        const angle = Math.random() * Math.PI * 2;
        const dist = 80 + Math.random() * 140;
        const x = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, anchor.x + Math.cos(angle) * dist));
        const y = Math.max(this.presetConfig.playerSize, Math.min(MAP_SIZE - this.presetConfig.playerSize, anchor.y + Math.sin(angle) * dist));
        this.spawnPowerUp(x, y, undefined, this.pickupLifetimeFrames());
      } else {
        this.spawnAmbientPickup();
      }
      this.waveDropsRemaining--;
    }
  }

  private spawnAmbientPickup(): void {
    this.spawnPowerUp(
      this.presetConfig.playerSize + Math.random() * (MAP_SIZE - this.presetConfig.playerSize * 2),
      this.presetConfig.playerSize + Math.random() * (MAP_SIZE - this.presetConfig.playerSize * 2),
      undefined,
      this.pickupLifetimeFrames(),
    );
  }

  private isBossEnemy(type: EnemyType): boolean {
    return type === 'boss_grievous' || type === 'boss_commander';
  }

  private shouldEnemyDropLoot(enemy: EnemyState): boolean {
    if (this.presetConfig.enemyLootDrop[enemy.type] === false) return false;
    const chance = this.isBossEnemy(enemy.type)
      ? this.presetConfig.bossDropChance
      : this.presetConfig.enemyDropChance;
    return Math.random() < chance;
  }

  private reloadWeapon(player: PlayerState): void {
    if (player.reloading) return;
    const w = player.weapon;
    if (!player.weaponsUnlocked[w]) return;
    if (player.weaponAmmo[w] >= this.weaponClipSize(w)) return;
    player.reloading = true;
    player.reloadTime = w === 'rocket' ? 60 : 45;
  }

  private shoot(player: PlayerState): void {
    const w = player.weapon;
    if (!player.weaponsUnlocked[w]) return;
    if (w !== 'blaster' && player.weaponAmmo[w] <= 0) {
      this.reloadWeapon(player);
      return;
    }
    if (player.weaponOverheat[w] >= 100) return;

    if (w !== 'blaster') player.weaponAmmo[w]--;
    player.weaponOverheat[w] += this.weaponOverheatPerShot(w);

    const baseCooldown = w === 'dual'
      ? this.presetConfig.shootCooldownFrames / 2
      : this.presetConfig.shootCooldownFrames;
    player.shootCooldown = baseCooldown * this.weaponCooldownMult(w);

    const s = this.state;
    const tunable = this.tunableWeapon(w);
    const spawnBullet = (angle: number, type: BulletState['type'], damage?: number) => {
      s.bullets.push({
        id: uid('bul'),
        ownerId: player.id,
        x: player.x,
        y: player.y,
        angle,
        life: type === 'rocket' ? 80 : type === 'sniper' ? 80 : type === 'shotgun' ? 50 : 60,
        type,
        damage: damage ?? getBulletBodyDamage(type as BulletKind),
      });
    };

    switch (w) {
      case 'blaster':
        spawnBullet(player.angle, 'blaster');
        break;
      case 'shotgun':
        for (let i = 0; i < 5; i++) {
          spawnBullet(player.angle + (i - 2) * 0.2, 'shotgun');
        }
        break;
      case 'sniper':
        spawnBullet(
          player.angle,
          'sniper',
          tunable?.bodyDamage ?? getBulletBodyDamage('sniper'),
        );
        break;
      case 'rocket':
        spawnBullet(
          player.angle,
          'rocket',
          tunable?.bodyDamage ?? getBulletBodyDamage('rocket'),
        );
        break;
      case 'dual':
        spawnBullet(player.angle - 0.1, 'blaster');
        spawnBullet(player.angle + 0.1, 'blaster');
        break;
    }
  }


  private bulletShieldDamage(bullet: BulletState): number {
    if (bullet.type === 'sniper') return this.presetConfig.sniperWeapon.shieldDamage;
    if (bullet.type === 'rocket') return this.presetConfig.rocketWeapon.shieldDamage;
    return getBulletShieldDamage(bullet.type as BulletKind);
  }

  private damageEnemy(enemy: EnemyState, bullet: BulletState, ownerId: string): boolean {
    const shieldDmg = this.bulletShieldDamage(bullet);
    const bodyDmg = bullet.damage;

    if (enemy.shieldActive && enemy.shieldHealth !== undefined && enemy.shieldHealth > 0) {
      if (shieldDmg <= 0) return true;
      enemy.shieldHealth -= shieldDmg;
      if (enemy.shieldHealth <= 0) {
        this.breakEnemyShield(enemy);
      }
      return true;
    }

    enemy.health -= bodyDmg;
    if (enemy.health <= 0) {
      this.killEnemy(enemy, ownerId);
    }
    return true;
  }

  private breakEnemyShield(enemy: EnemyState): void {
    enemy.shieldActive = false;
    enemy.shieldHealth = 0;
    if (this.isBossEnemy(enemy.type)) {
      enemy.shieldRechargeTimer = FPS * this.presetConfig.bossShieldRechargeSec;
      enemy.phase = 'enraged';
    }
  }

  private tickBossShieldRecharge(enemy: EnemyState): void {
    if (!this.isBossEnemy(enemy.type) || enemy.shieldActive) return;
    if (enemy.shieldRechargeTimer === undefined) return;
    enemy.shieldRechargeTimer--;
    if (enemy.shieldRechargeTimer > 0) return;
    enemy.shieldActive = true;
    enemy.shieldHealth = enemy.maxShield ?? this.presetConfig.bossShieldHealth;
    enemy.shieldRechargeTimer = undefined;
    enemy.phase = 'normal';
  }

  private fireEnemyWeapon(enemy: EnemyState): void {
    const s = this.state;
    const isBoss = this.isBossEnemy(enemy.type);
    const shieldDown = isBoss && !enemy.shieldActive;
    const damage = this.presetConfig.droidBulletDamage[enemy.type];

    if (enemy.type === 'droideka') {
      s.bullets.push({
        id: uid('bul'),
        ownerId: 'droid',
        x: enemy.x,
        y: enemy.y,
        angle: enemy.angle - 0.12,
        life: 90,
        type: 'droid',
        damage: damage,
      });
      s.bullets.push({
        id: uid('bul'),
        ownerId: 'droid',
        x: enemy.x,
        y: enemy.y,
        angle: enemy.angle + 0.12,
        life: 90,
        type: 'droid',
        damage: damage,
      });
      return;
    }

    if (shieldDown) {
      for (let i = 0; i < 5; i++) {
        s.bullets.push({
          id: uid('bul'),
          ownerId: 'droid',
          x: enemy.x,
          y: enemy.y,
          angle: enemy.angle + (i - 2) * 0.22,
          life: 50,
          type: 'droid',
          damage: damage,
        });
      }
      return;
    }

    s.bullets.push({
      id: uid('bul'),
      ownerId: 'droid',
      x: enemy.x,
      y: enemy.y,
      angle: enemy.angle,
      life: 90,
      type: 'droid',
      damage: damage,
    });
  }

  private explodeRocket(x: number, y: number, ownerId: string, directEnemyId?: string): void {
    const s = this.state;
    const cfg = this.presetConfig.rocketWeapon;
    const radius = cfg.splashRadius ?? 130;
    const centerDmg = cfg.splashDamage ?? 14;

    for (const enemy of [...s.enemies]) {
      const dist = Math.hypot(x - enemy.x, y - enemy.y);
      if (dist > radius) continue;
      if (enemy.id === directEnemyId) continue;
      const falloff = 1 - (dist / radius) * 0.5;
      const dmg = Math.ceil(centerDmg * falloff);
      if (enemy.shieldActive && enemy.shieldHealth !== undefined && enemy.shieldHealth > 0) {
        enemy.shieldHealth -= dmg;
        if (enemy.shieldHealth <= 0) this.breakEnemyShield(enemy);
      } else {
        enemy.health -= dmg;
        if (enemy.health <= 0) this.killEnemy(enemy, ownerId);
      }
    }

    for (const player of s.players) {
      if (!player.alive || player.id === ownerId || player.dashInvincible > 0) continue;
      const dist = Math.hypot(x - player.x, y - player.y);
      if (dist > radius) continue;
      const falloff = 1 - (dist / radius) * 0.5;
      const dmg = Math.ceil(centerDmg * falloff * 0.6);
      if (!player.shieldActive) {
        player.health -= dmg;
        if (player.health <= 0) this.killPlayer(player, ownerId);
      }
    }

    if (this.presetConfig.friendlyFire) {
      const owner = s.players.find((p) => p.id === ownerId);
      if (owner?.alive && owner.dashInvincible <= 0) {
        const dist = Math.hypot(x - owner.x, y - owner.y);
        if (dist < radius * 0.5 && !owner.shieldActive) {
          owner.health -= Math.ceil(centerDmg * 0.25);
          if (owner.health <= 0) this.killPlayer(owner);
        }
      }
    }
  }

  private updateBullets(): void {
    const s = this.state;
    const enemyHitRadius = new Map<string, number>();
    s.bullets = s.bullets.filter((b) => {
      b.x += Math.cos(b.angle) * this.presetConfig.bulletSpeed;
      b.y += Math.sin(b.angle) * this.presetConfig.bulletSpeed;
      b.life--;

      const outOfBounds = b.x < 0 || b.x > MAP_SIZE || b.y < 0 || b.y > MAP_SIZE;
      const expired = b.life <= 0;
      const hitTerrain = this.mapIndex.collidesCircle(b.x, b.y, this.presetConfig.bulletSize);

      if (b.type === 'rocket') {
        if (outOfBounds || expired || hitTerrain) {
          this.explodeRocket(b.x, b.y, b.ownerId);
          return false;
        }

        for (const enemy of s.enemies) {
          let hitRadius = enemyHitRadius.get(enemy.id);
          if (hitRadius === undefined) {
            hitRadius = getEnemyStats(enemy.type, this.presetConfig).size / 2 + this.presetConfig.bulletSize;
            enemyHitRadius.set(enemy.id, hitRadius);
          }
          if (Math.hypot(b.x - enemy.x, b.y - enemy.y) < hitRadius) {
            this.damageEnemy(enemy, b, b.ownerId);
            this.explodeRocket(b.x, b.y, b.ownerId, enemy.id);
            return false;
          }
        }

        if (this.presetConfig.friendlyFire) {
          for (const target of s.players) {
            if (!target.alive || target.id === b.ownerId || target.dashInvincible > 0) continue;
            if (Math.hypot(b.x - target.x, b.y - target.y) < this.presetConfig.playerSize + this.presetConfig.bulletSize) {
              if (!target.shieldActive) {
                target.health -= b.damage;
                if (target.health <= 0) this.killPlayer(target, b.ownerId);
              }
              this.explodeRocket(b.x, b.y, b.ownerId);
              return false;
            }
          }
        }

        return true;
      }

      if (outOfBounds || expired) return false;

      if (hitTerrain) return false;

      if (b.type === 'droid') {
        for (const player of s.players) {
          if (!player.alive || player.dashInvincible > 0) continue;
          if (Math.hypot(b.x - player.x, b.y - player.y) < this.presetConfig.playerSize + this.presetConfig.bulletSize) {
            if (!player.shieldActive) {
              player.health -= b.damage;
              if (player.health <= 0) this.killPlayer(player);
            }
            return false;
          }
        }
        return true;
      }

      for (const enemy of s.enemies) {
        let hitRadius = enemyHitRadius.get(enemy.id);
        if (hitRadius === undefined) {
          hitRadius = getEnemyStats(enemy.type, this.presetConfig).size / 2 + this.presetConfig.bulletSize;
          enemyHitRadius.set(enemy.id, hitRadius);
        }
        if (Math.hypot(b.x - enemy.x, b.y - enemy.y) < hitRadius) {
          this.damageEnemy(enemy, b, b.ownerId);
          return false;
        }
      }

      if (this.presetConfig.friendlyFire) {
        for (const target of s.players) {
          if (!target.alive || target.id === b.ownerId || target.dashInvincible > 0) continue;
          if (Math.hypot(b.x - target.x, b.y - target.y) < this.presetConfig.playerSize + this.presetConfig.bulletSize) {
            if (!target.shieldActive) {
              target.health -= getBulletBodyDamage(b.type as BulletKind);
              if (target.health <= 0) this.killPlayer(target, b.ownerId);
            }
            return false;
          }
        }
      }

      return true;
    });
  }

  private tickCrabCooldowns(): void {
    for (const [key, ticks] of this.crabContactCooldowns) {
      if (ticks <= 1) this.crabContactCooldowns.delete(key);
      else this.crabContactCooldowns.set(key, ticks - 1);
    }
  }

  private updateEnemies(): void {
    const s = this.state;

    for (const enemy of s.enemies) {
      this.tickBossShieldRecharge(enemy);
      const stats = getEnemyStats(enemy.type, this.presetConfig);
      let target: PlayerState | null = null;
      let nearestDist = Infinity;

      for (const player of s.players) {
        if (!player.alive) continue;
        const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (dist < nearestDist) {
          nearestDist = dist;
          target = player;
        }
      }

      if (!target) continue;

      enemy.angle = Math.atan2(target.y - enemy.y, target.x - enemy.x);

      if (enemy.type === 'kamikaze_droid') {
        this.moveEnemyTowardTarget(enemy, stats, target, 1.5);
        if (Math.hypot(enemy.x - target.x, enemy.y - target.y) < stats.size + this.presetConfig.playerSize) {
          if (!target.shieldActive && target.dashInvincible <= 0) {
            target.health -= this.presetConfig.droidContactDamage[enemy.type];
            if (target.health <= 0) this.killPlayer(target);
          }
          enemy.health = 0;
          this.killEnemy(enemy);
        }
        continue;
      }

      if (enemy.type === 'bomber_droid') {
        this.moveBomberShifty(enemy, stats, target);
        const dist = Math.hypot(enemy.x - target.x, enemy.y - target.y);
        if (dist < this.presetConfig.bomberProximityRadius) {
          this.explodeBomber(enemy.x, enemy.y);
          enemy.health = 0;
          this.killEnemy(enemy);
        }
        continue;
      }

      if (enemy.type === 'crab_droid') {
        this.moveEnemyTowardTarget(enemy, stats, target, 1.4);
        if (Math.hypot(enemy.x - target.x, enemy.y - target.y) < stats.size + this.presetConfig.playerSize) {
          const key = `${enemy.id}:${target.id}`;
          const cooldown = this.crabContactCooldowns.get(key) ?? 0;
          if (cooldown <= 0 && !target.shieldActive && target.dashInvincible <= 0) {
            target.health -= this.presetConfig.crabContactDamage;
            if (target.health <= 0) this.killPlayer(target);
            this.crabContactCooldowns.set(
              key,
              Math.max(1, Math.round((this.presetConfig.crabContactCooldownMs / 1000) * FPS)),
            );
          }
        }
        continue;
      }

      if (nearestDist > 50) {
        this.moveEnemyTowardTarget(enemy, stats, target);
      }

      enemy.shootCooldown -= 1000 / FPS;
      if (enemy.shootCooldown <= 0 && nearestDist < 500) {
        this.fireEnemyWeapon(enemy);
        enemy.shootCooldown = stats.shootRate;
      }
    }

    s.enemies = s.enemies.filter((e) => {
      if (e.health > 0) return true;
      this.enemyNav.delete(e.id);
      return false;
    });
  }

  private getEnemyNav(enemyId: string): EnemyNavState {
    let nav = this.enemyNav.get(enemyId);
    if (!nav) {
      nav = {
        stuckTicks: 0,
        detourAngle: Math.random() * Math.PI * 2,
        shiftTicks: 0,
      };
      this.enemyNav.set(enemyId, nav);
    }
    return nav;
  }

  private moveBomberShifty(
    enemy: EnemyState,
    stats: ReturnType<typeof getEnemyStats>,
    target: { x: number; y: number },
  ): void {
    const nav = this.getEnemyNav(enemy.id);
    nav.shiftTicks--;
    if (nav.shiftTicks <= 0) {
      nav.shiftTicks = 20;
      const direct = Math.atan2(target.y - enemy.y, target.x - enemy.x);
      nav.detourAngle = direct + (Math.random() - 0.5) * Math.PI * 0.5;
    }
    const size = stats.size / 2;
    const speed = stats.speed * 1.3;
    this.tryEnemyMove(enemy, size, nav.detourAngle, speed);
    const directAngle = Math.atan2(target.y - enemy.y, target.x - enemy.x);
    this.tryEnemyMove(enemy, size, directAngle, stats.speed * 0.45);
  }

  private explodeBomber(x: number, y: number): void {
    const s = this.state;
    const radius = this.presetConfig.bomberExplosionRadius;
    const dmg = this.presetConfig.bomberExplosionDamage;

    for (const enemy of [...s.enemies]) {
      if (Math.hypot(x - enemy.x, y - enemy.y) < radius) {
        if (enemy.shieldActive && enemy.shieldHealth && enemy.shieldHealth > 0) {
          enemy.shieldHealth -= dmg;
          if (enemy.shieldHealth <= 0) this.breakEnemyShield(enemy);
        } else {
          enemy.health -= dmg;
          if (enemy.health <= 0) this.killEnemy(enemy);
        }
      }
    }

    for (const player of s.players) {
      if (!player.alive || player.dashInvincible > 0) continue;
      if (Math.hypot(x - player.x, y - player.y) < radius) {
        if (!player.shieldActive) {
          player.health -= Math.ceil(dmg * 0.6);
          if (player.health <= 0) this.killPlayer(player);
        }
      }
    }
  }

  private tryEnemyMove(enemy: EnemyState, size: number, angle: number, speed: number): boolean {
    const s = this.state;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed;
    let moved = false;
    const nx = enemy.x + dx;
    if (canEntityMoveTo(nx, enemy.y, size, s, this.mapIndex, this.presetConfig, enemy.id)) {
      enemy.x = nx;
      moved = true;
    }
    const ny = enemy.y + dy;
    if (canEntityMoveTo(enemy.x, ny, size, s, this.mapIndex, this.presetConfig, enemy.id)) {
      enemy.y = ny;
      moved = true;
    }
    return moved;
  }

  private moveEnemyTowardTarget(
    enemy: EnemyState,
    stats: ReturnType<typeof getEnemyStats>,
    target: { x: number; y: number },
    speedMul = 1,
  ): void {
    const s = this.state;
    const size = stats.size / 2;
    const speed = stats.speed * speedMul;
    const nav = this.getEnemyNav(enemy.id);
    const distBefore = Math.hypot(enemy.x - target.x, enemy.y - target.y);
    const directAngle = Math.atan2(target.y - enemy.y, target.x - enemy.x);
    const sampleCount = nav.stuckTicks >= 8 ? 24 : 16;
    const nearbyEntities = collectEntityCircles(s, this.presetConfig, enemy.id);

    let bestAngle: number | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < sampleCount; i++) {
      const angle = (i / sampleCount) * Math.PI * 2;
      const nx = enemy.x + Math.cos(angle) * speed;
      const ny = enemy.y + Math.sin(angle) * speed;
      if (!canEntityMoveTo(nx, ny, size, s, this.mapIndex, this.presetConfig, enemy.id)) continue;

      const distAfter = Math.hypot(nx - target.x, ny - target.y);
      const progress = distBefore - distAfter;
      const angleDiff = Math.abs(
        Math.atan2(Math.sin(angle - directAngle), Math.cos(angle - directAngle)),
      );
      const wanderPenalty = nav.stuckTicks < 6 ? angleDiff * 0.35 : angleDiff * 0.08;
      const crowdPenalty = separationPenaltyAt(nx, ny, size, nearbyEntities);
      const score = progress - wanderPenalty - crowdPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestAngle = angle;
      }
    }

    if (bestAngle !== null && bestScore > 0.05) {
      this.tryEnemyMove(enemy, size, bestAngle, speed);
      nav.stuckTicks = 0;
      return;
    }

    // No forward progress — flank along walls (prefer perpendicular openings)
    let flankAngle: number | null = null;
    let flankScore = -Infinity;
    for (let i = 0; i < sampleCount; i++) {
      const angle = (i / sampleCount) * Math.PI * 2;
      const nx = enemy.x + Math.cos(angle) * speed;
      const ny = enemy.y + Math.sin(angle) * speed;
      if (!canEntityMoveTo(nx, ny, size, s, this.mapIndex, this.presetConfig, enemy.id)) continue;

      const angleDiff = Math.abs(
        Math.atan2(Math.sin(angle - directAngle), Math.cos(angle - directAngle)),
      );
      const flankBias = Math.abs(angleDiff - Math.PI / 2) < 0.6 ? 0.5 : 0;
      const score = flankBias - angleDiff * 0.2;
      if (score > flankScore) {
        flankScore = score;
        flankAngle = angle;
      }
    }

    if (flankAngle !== null) {
      this.tryEnemyMove(enemy, size, flankAngle, speed);
      nav.stuckTicks++;
      return;
    }

    // Fully boxed in — backup / rotate detour with extra step
    nav.detourAngle += 0.75;
    const escapeAngles = [
      directAngle + Math.PI,
      directAngle + Math.PI / 2,
      directAngle - Math.PI / 2,
      directAngle + Math.PI * 0.75,
      directAngle - Math.PI * 0.75,
      nav.detourAngle,
    ];
    for (const angle of escapeAngles) {
      const nx = enemy.x + Math.cos(angle) * speed * 1.4;
      const ny = enemy.y + Math.sin(angle) * speed * 1.4;
      if (canEntityMoveTo(nx, ny, size, s, this.mapIndex, this.presetConfig, enemy.id)) {
        enemy.x = nx;
        enemy.y = ny;
        nav.stuckTicks = Math.max(0, nav.stuckTicks - 1);
        return;
      }
    }

    nav.stuckTicks++;
  }

  private explodeGrenade(g: GrenadeState): void {
    const s = this.state;
    const explosionRadius = g.isRocket ? 110 : this.presetConfig.grenadeExplosionRadius;
    const dmg = g.isRocket ? 12 : this.presetConfig.grenadeDamage;

    for (const enemy of [...s.enemies]) {
      if (Math.hypot(g.x - enemy.x, g.y - enemy.y) < explosionRadius) {
        if (enemy.shieldActive && enemy.shieldHealth && enemy.shieldHealth > 0) {
          enemy.shieldHealth -= dmg;
          if (enemy.shieldHealth <= 0) this.breakEnemyShield(enemy);
        } else {
          enemy.health -= dmg;
          if (enemy.health <= 0) this.killEnemy(enemy, g.ownerId);
        }
      }
    }

    for (const player of s.players) {
      if (!player.alive || player.id === g.ownerId) continue;
      if (player.dashInvincible > 0) continue;
      if (Math.hypot(g.x - player.x, g.y - player.y) < explosionRadius) {
        if (!player.shieldActive) {
          player.health -= Math.ceil(dmg * 0.6);
          if (player.health <= 0) this.killPlayer(player, g.ownerId);
        }
      }
    }

    if (this.presetConfig.friendlyFire) {
      const owner = s.players.find((p) => p.id === g.ownerId);
      if (owner?.alive && owner.dashInvincible <= 0) {
        if (Math.hypot(g.x - owner.x, g.y - owner.y) < explosionRadius * 0.5) {
          if (!owner.shieldActive) {
            owner.health -= Math.ceil(dmg * 0.25);
            if (owner.health <= 0) this.killPlayer(owner);
          }
        }
      }
    }
  }

  private updateGrenades(): void {
    const s = this.state;
    s.grenades = s.grenades.filter((g) => {
      if (g.spawnGrace > 0) g.spawnGrace--;

      const prevX = g.x;
      const prevY = g.y;
      g.x += g.vx;
      g.y += g.vy;
      g.vy += GRENADE_GRAVITY;
      g.travel += Math.hypot(g.x - prevX, g.y - prevY);

      if (g.x < 0 || g.x > MAP_SIZE || g.y < 0 || g.y > MAP_SIZE) {
        this.explodeGrenade(g);
        return false;
      }

      if (this.mapIndex.collidesCircle(g.x, g.y, g.radius)) {
        if (g.fuseMode === 'impact') {
          this.explodeGrenade(g);
          return false;
        }
        g.vx *= -0.35;
        g.vy *= -0.35;
        g.x = prevX;
        g.y = prevY;
      }

      if (g.travel >= this.presetConfig.grenadeMaxRange) {
        this.explodeGrenade(g);
        return false;
      }

      g.fuseLife--;
      if (g.fuseMode === 'timed' && g.fuseLife <= 0) {
        this.explodeGrenade(g);
        return false;
      }
      if (g.fuseMode === 'impact' && g.fuseLife <= 0) {
        this.explodeGrenade(g);
        return false;
      }

      return true;
    });
  }

  private pickRandomPowerUpType(): PowerUpType {
    const cfg = this.presetConfig;
    const entries: { type: PowerUpType; weight: number }[] = [
      { type: 'health', weight: 1 },
      { type: 'shield', weight: cfg.shieldLootDropWeight },
      { type: 'grenade', weight: 1 },
      { type: 'ammo_shotgun', weight: 1 },
      { type: 'ammo_sniper', weight: cfg.sniperWeapon.lootDropWeight },
      { type: 'ammo_rocket', weight: cfg.rocketWeapon.lootDropWeight },
      { type: 'ammo_dual', weight: 1 },
      { type: 'weapon_shotgun', weight: 1 },
      { type: 'weapon_sniper', weight: cfg.sniperWeapon.lootDropWeight },
      { type: 'weapon_rocket', weight: cfg.rocketWeapon.lootDropWeight },
      { type: 'weapon_dual', weight: 1 },
    ];
    const weighted = entries.filter((e) => e.weight > 0);
    const total = weighted.reduce((sum, e) => sum + e.weight, 0);
    let roll = Math.random() * total;
    for (const entry of weighted) {
      roll -= entry.weight;
      if (roll <= 0) return entry.type;
    }
    return weighted[weighted.length - 1]?.type ?? 'health';
  }

  private spawnPowerUp(x: number, y: number, type?: PowerUpType, life?: number, dropOwnerId?: string): void {
    const pickupLife = life ?? this.pickupLifetimeFrames();
    this.state.powerUps.push({
      id: uid('pickup'),
      x,
      y,
      type: type ?? this.pickRandomPowerUpType(),
      life: pickupLife,
      spawnGrace: dropOwnerId ? 45 : undefined,
      dropOwnerId,
    });
  }

  private killEnemy(enemy: EnemyState, killerId?: string): void {
    const s = this.state;
    const isBoss = this.isBossEnemy(enemy.type);
    const points = isBoss ? 500 * s.wave : 10 * s.wave;

    if (this.shouldEnemyDropLoot(enemy)) {
      this.trySpawnWaveDrop(enemy.x, enemy.y);
    }

    if (this.presetConfig.sharedScore) {
      s.teamScore += points;
      for (const p of s.players) {
        if (p.alive) p.score += points;
      }
    } else if (killerId) {
      const killer = s.players.find((p) => p.id === killerId);
      if (killer) {
        killer.score += points;
        killer.kills++;
      }
    }

    s.enemies = s.enemies.filter((e) => e.id !== enemy.id);
    this.enemyNav.delete(enemy.id);
  }

  private killPlayer(player: PlayerState, killerId?: string): void {
    player.alive = false;
    player.health = 0;
    player.deaths++;

    this.state.deathMarkers.push({
      id: uid('death'),
      x: player.x,
      y: player.y,
      playerName: player.name,
    });

    if (this.state.mode === 'ffa' && killerId) {
      const killer = this.state.players.find((p) => p.id === killerId);
      if (killer) {
        killer.score += 100;
        killer.kills++;
      }
    }
  }

  startWave(): void {
    const s = this.state;
    if (s.waveInProgress) return;
    s.waveInProgress = true;
    s.waveComplete = false;
    this.lastEnemyCheck = Date.now();

    const spawnCount = getWaveSpawnCount(s.wave, this.presetConfig);
    this.waveDropsRemaining = getWaveDropBudgetFromConfig(s.wave, this.presetConfig);
    this.spawnDroids(spawnCount);
    this.spawnWaveStartPickups(this.presetConfig.waveStartDropCount);

    if (s.wave % 5 === 0) {
      this.spawnBoss();
    }
  }

  private spawnDroids(count: number): void {
    const s = this.state;

    for (let i = 0; i < count; i++) {
      const enemyType = pickEnemyType(this.presetConfig);
      const stats = getEnemyStats(enemyType, this.presetConfig);
      const radius = stats.size / 2;
      const pos = findSpawnPosition(s, this.presetConfig, radius, MAP_SIZE);
      if (!pos) continue;

      s.enemies.push({
        id: uid('enemy'),
        x: pos.x,
        y: pos.y,
        angle: 0,
        health: stats.health,
        maxHealth: stats.health,
        shootCooldown: Math.random() * stats.shootRate,
        type: enemyType,
        shieldActive: (stats as { shieldActive?: boolean }).shieldActive,
        shieldHealth: (stats as { shieldHealth?: number }).shieldHealth,
        maxShield: (stats as { maxShield?: number }).maxShield,
      });
    }
  }

  private spawnBoss(): void {
    const s = this.state;
    const bossType: EnemyType = Math.random() < 0.5 ? 'boss_grievous' : 'boss_commander';
    const stats = getEnemyStats(bossType, this.presetConfig);
    s.enemies.push({
      id: uid('boss'),
      x: MAP_SIZE / 2,
      y: MAP_SIZE / 2,
      angle: 0,
      health: stats.health,
      maxHealth: stats.health,
      shootCooldown: 0,
      type: bossType,
      phase: 'normal',
      shieldActive: (stats as { shieldActive?: boolean }).shieldActive,
      shieldHealth: (stats as { shieldHealth?: number }).shieldHealth,
      maxShield: (stats as { maxShield?: number }).maxShield,
    });
  }

  private checkWaveComplete(): void {
    const s = this.state;
    if (!s.waveInProgress) return;

    if (s.enemies.length === 0) {
      const now = Date.now();
      if (this.lastEnemyCheck === 0) this.lastEnemyCheck = now;
      if (now - this.lastEnemyCheck > 500) {
        s.waveComplete = true;
        s.waveInProgress = false;
        s.wave++;
        this.waveDelayTicks = FPS * 2;
        this.lastEnemyCheck = 0;
      }
    } else {
      this.lastEnemyCheck = Date.now();
    }
  }
}
