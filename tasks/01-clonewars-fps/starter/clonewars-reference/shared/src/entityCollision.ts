import type { EnemyState, PlayerState, WorldState } from './entities.js';
import { getEnemyStats } from './enemyStats.js';
import type { GamePresetConfig } from './gamePresets.js';
import { DEFAULT_PRESET_CONFIG } from './gamePresets.js';

const ENTITY_GAP = 2;
const SPAWN_MIN_ENTITY_DIST = 60;
const SPAWN_MAX_ATTEMPTS = 40;
const SEPARATION_ITERATIONS = 2;

interface EntityCircle {
  id: string;
  kind: 'player' | 'enemy';
  x: number;
  y: number;
  r: number;
}

export function getPlayerRadius(config: GamePresetConfig = DEFAULT_PRESET_CONFIG): number {
  return config.playerSize;
}

export function getEnemyRadius(enemy: EnemyState, config: GamePresetConfig): number {
  return getEnemyStats(enemy.type, config).size / 2;
}

export function collectEntityCircles(
  state: WorldState,
  config: GamePresetConfig,
  excludeId?: string,
): EntityCircle[] {
  const circles: EntityCircle[] = [];
  for (const player of state.players) {
    if (player.id === excludeId || !player.alive) continue;
    circles.push({ id: player.id, kind: 'player', x: player.x, y: player.y, r: getPlayerRadius(config) });
  }
  for (const enemy of state.enemies) {
    if (enemy.id === excludeId) continue;
    circles.push({
      id: enemy.id,
      kind: 'enemy',
      x: enemy.x,
      y: enemy.y,
      r: getEnemyRadius(enemy, config),
    });
  }
  return circles;
}

export function overlapsAnyEntity(
  x: number,
  y: number,
  radius: number,
  circles: EntityCircle[],
): boolean {
  for (const circle of circles) {
    const minDist = radius + circle.r + ENTITY_GAP;
    if (Math.hypot(x - circle.x, y - circle.y) < minDist) return true;
  }
  return false;
}

export function canEntityOccupy(
  x: number,
  y: number,
  radius: number,
  state: WorldState,
  config: GamePresetConfig,
  excludeId?: string,
): boolean {
  return !overlapsAnyEntity(x, y, radius, collectEntityCircles(state, config, excludeId));
}

export function findSpawnPosition(
  state: WorldState,
  config: GamePresetConfig,
  radius: number,
  mapSize: number,
  border = 200,
): { x: number; y: number } | null {
  for (let attempt = 0; attempt < SPAWN_MAX_ATTEMPTS; attempt++) {
    let x: number;
    let y: number;
    const side = Math.floor(Math.random() * 4);
    if (side === 0) {
      x = Math.random() * mapSize;
      y = Math.random() * border;
    } else if (side === 1) {
      x = mapSize - Math.random() * border;
      y = Math.random() * mapSize;
    } else if (side === 2) {
      x = Math.random() * mapSize;
      y = mapSize - Math.random() * border;
    } else {
      x = Math.random() * border;
      y = Math.random() * mapSize;
    }

    x = Math.max(radius, Math.min(mapSize - radius, x));
    y = Math.max(radius, Math.min(mapSize - radius, y));

    if (canEntityOccupy(x, y, radius, state, config)) {
      return { x, y };
    }
  }
  return null;
}

function clampToMap(x: number, y: number, radius: number, mapSize: number): { x: number; y: number } {
  return {
    x: Math.max(radius, Math.min(mapSize - radius, x)),
    y: Math.max(radius, Math.min(mapSize - radius, y)),
  };
}

function resolvePairOverlap(
  a: EntityCircle & { weight: number },
  b: EntityCircle & { weight: number },
  mapSize: number,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.r + b.r + ENTITY_GAP;
  if (dist >= minDist || dist === 0) return;

  const overlap = minDist - dist;
  const nx = dist === 0 ? 1 : dx / dist;
  const ny = dist === 0 ? 0 : dy / dist;
  const totalWeight = a.weight + b.weight;
  const aPush = overlap * (b.weight / totalWeight);
  const bPush = overlap * (a.weight / totalWeight);

  const aPos = clampToMap(a.x - nx * aPush, a.y - ny * aPush, a.r, mapSize);
  const bPos = clampToMap(b.x + nx * bPush, b.y + ny * bPush, b.r, mapSize);
  a.x = aPos.x;
  a.y = aPos.y;
  b.x = bPos.x;
  b.y = bPos.y;
}

export function applyEntitySeparation(
  state: WorldState,
  config: GamePresetConfig = DEFAULT_PRESET_CONFIG,
  mapSize: number,
): void {
  const movable: Array<EntityCircle & { weight: number; ref: PlayerState | EnemyState }> = [];

  for (const player of state.players) {
    if (!player.alive) continue;
    movable.push({
      id: player.id,
      kind: 'player',
      x: player.x,
      y: player.y,
      r: getPlayerRadius(config),
      weight: 1.2,
      ref: player,
    });
  }

  for (const enemy of state.enemies) {
    movable.push({
      id: enemy.id,
      kind: 'enemy',
      x: enemy.x,
      y: enemy.y,
      r: getEnemyRadius(enemy, config),
      weight: 1,
      ref: enemy,
    });
  }

  for (let iter = 0; iter < SEPARATION_ITERATIONS; iter++) {
    for (let i = 0; i < movable.length; i++) {
      for (let j = i + 1; j < movable.length; j++) {
        resolvePairOverlap(movable[i], movable[j], mapSize);
      }
    }
  }

  for (const entity of movable) {
    entity.ref.x = entity.x;
    entity.ref.y = entity.y;
  }
}

export function separationPenaltyAt(
  x: number,
  y: number,
  radius: number,
  circles: EntityCircle[],
): number {
  let penalty = 0;
  for (const circle of circles) {
    const dist = Math.hypot(x - circle.x, y - circle.y);
    const minDist = radius + circle.r + ENTITY_GAP;
    if (dist < minDist) {
      penalty += (minDist - dist) * 0.15;
    }
  }
  return penalty;
}
