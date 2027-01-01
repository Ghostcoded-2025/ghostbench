import type { EnemyType } from './constants.js';
import { DEFAULT_DROID_SIZE_MULTIPLIERS } from './constants.js';
import type { GamePresetConfig } from './gamePresets.js';

function droidekaShield(config: GamePresetConfig): number {
  return config.droidekaShieldBase + config.droidHealth * config.droidekaShieldPerHealth;
}

function bossShield(config: GamePresetConfig) {
  return {
    shieldActive: true as const,
    shieldHealth: config.bossShieldHealth,
    maxShield: config.bossShieldHealth,
  };
}

function droidSize(config: GamePresetConfig, type: EnemyType): number {
  const mult = config.droidSizeMultipliers[type] ?? DEFAULT_DROID_SIZE_MULTIPLIERS[type] ?? 1;
  return config.droidBaseSize * mult;
}

export function getEnemyStats(type: EnemyType, config: GamePresetConfig) {
  const base = config;
  const baseSpeed = config.droidBaseSpeed;
  const size = droidSize(config, type);
  switch (type) {
    case 'battle_droid':
      return { health: base.droidHealth, speed: baseSpeed, shootRate: base.droidShootRate, size };
    case 'super_battle_droid':
      return { health: base.droidHealth * 3, speed: baseSpeed * 0.8, shootRate: base.droidShootRate * 0.7, size };
    case 'droideka': {
      const shieldHp = droidekaShield(config);
      return {
        health: base.droidHealth * 2,
        speed: baseSpeed * 0.6,
        shootRate: config.droidekaShootRateMs,
        size,
        shieldActive: true,
        shieldHealth: shieldHp,
        maxShield: shieldHp,
      };
    }
    case 'boss_grievous':
      return {
        health: base.droidHealth * 50,
        speed: baseSpeed * 1.2,
        shootRate: base.droidShootRate * 0.3,
        size,
        ...bossShield(config),
      };
    case 'boss_commander':
      return {
        health: base.droidHealth * 40,
        speed: baseSpeed * 0.9,
        shootRate: base.droidShootRate * 0.2,
        size,
        ...bossShield(config),
      };
    case 'charging_droid':
      return { health: base.droidHealth, speed: baseSpeed * 2.5, shootRate: base.droidShootRate * 2, size };
    case 'bomber_droid':
      return {
        health: Math.max(1, Math.ceil(base.droidHealth * 1.5)),
        speed: baseSpeed * 3.0,
        shootRate: 0,
        size,
      };
    case 'crab_droid':
      return {
        health: Math.max(1, Math.ceil(base.droidHealth * 2.5)),
        speed: baseSpeed * 2.2,
        shootRate: 0,
        size,
      };
    case 'sniper_droid':
      return { health: base.droidHealth * 2, speed: baseSpeed * 0.5, shootRate: base.droidShootRate * 0.3, size };
    case 'kamikaze_droid':
      return { health: Math.max(1, Math.ceil(base.droidHealth * 0.5)), speed: baseSpeed * 2.0, shootRate: 0, size };
    case 'support_droid':
      return { health: base.droidHealth * 2, speed: baseSpeed * 0.7, shootRate: base.droidShootRate * 1.5, size };
    case 'swarm_droid':
      return { health: Math.max(1, Math.ceil(base.droidHealth * 0.5)), speed: baseSpeed * 1.8, shootRate: base.droidShootRate * 1.2, size };
    default:
      return { health: base.droidHealth, speed: baseSpeed, shootRate: base.droidShootRate, size };
  }
}

export function pickEnemyType(config: GamePresetConfig): EnemyType {
  const rand = Math.random();
  let cumulative = 0;
  cumulative += config.droidekaRatio;
  if (rand < cumulative) return 'droideka';
  cumulative += config.superBattleDroidRatio;
  if (rand < cumulative) return 'super_battle_droid';
  cumulative += config.chargingRatio;
  if (rand < cumulative) return 'charging_droid';
  cumulative += config.bomberRatio;
  if (rand < cumulative) return 'bomber_droid';
  cumulative += config.crabRatio;
  if (rand < cumulative) return 'crab_droid';
  cumulative += config.sniperRatio;
  if (rand < cumulative) return 'sniper_droid';
  cumulative += config.kamikazeRatio;
  if (rand < cumulative) return 'kamikaze_droid';
  cumulative += config.supportRatio;
  if (rand < cumulative) return 'support_droid';
  cumulative += config.swarmRatio;
  if (rand < cumulative) return 'swarm_droid';
  return 'battle_droid';
}
