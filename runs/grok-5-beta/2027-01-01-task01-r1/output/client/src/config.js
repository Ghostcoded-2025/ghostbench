// Balance adapted from the Clone Wars reference (shared/src/constants.ts, enemyStats.ts).

export const WEAPONS = [
  { id: 'blaster', name: 'DC-15 Blaster', short: 'Blaster', model: 'blaster', clip: 30, reserve: Infinity, maxReserve: Infinity,
    dmg: 25, shieldMul: 0.6, rate: 0.14, reload: 1.2, spread: 0.008, pellets: 1, auto: true, color: 0x3d9bff, kick: 0.012, zoom: 60 },
  { id: 'shotgun', name: 'Scatter Gun', short: 'Shotgun', model: 'shotgun', clip: 8, reserve: 32, maxReserve: 64, pickup: 12,
    dmg: 14, shieldMul: 1.3, rate: 0.75, reload: 1.8, spread: 0.07, pellets: 10, auto: true, color: 0xffa040, kick: 0.05, zoom: 65, falloff: 30 },
  { id: 'sniper', name: 'Longshot Rifle', short: 'Sniper', model: 'sniper_rifle', clip: 5, reserve: 20, maxReserve: 40, pickup: 8,
    dmg: 160, shieldMul: 1.6, rate: 1.0, reload: 2.0, spread: 0.0, pellets: 1, auto: false, color: 0xc070ff, kick: 0.06, zoom: 22, pierce: 3 },
  { id: 'rocket', name: 'Rocket Launcher', short: 'Rocket', model: 'rocket_launcher', clip: 3, reserve: 9, maxReserve: 18, pickup: 4,
    dmg: 220, shieldMul: 1.5, rate: 0.9, reload: 2.2, spread: 0, pellets: 1, auto: false, color: 0xff6020, kick: 0.07, zoom: 60, splash: 7, speed: 55 },
];

// hp, speed (m/s), range kept from player, fire interval (s), bolt damage, hit radius/height
export const ENEMIES = {
  battle_droid: { name: 'Battle Droid', hp: 50, speed: 4.5, keep: 12, fire: 2.8, dmg: 4, bolt: 28, scale: 1.15, r: 0.6, h: 2.2, from: 1, w: 5 },
  charging_droid: { name: 'Charging Droid', hp: 60, speed: 6, keep: 0, melee: 10, r: 0.6, h: 1.8, from: 1, w: 1.2 },
  swarm: { name: 'Swarm Drone', hp: 18, speed: 8, keep: 9, fire: 3.2, dmg: 3, bolt: 30, r: 0.5, h: 0.8, fly: 2.2, group: 4, from: 2, w: 1.2 },
  super_battle_droid: { name: 'Super Battle Droid', hp: 160, speed: 3.2, keep: 11, fire: 2.8, burst: 3, dmg: 4, bolt: 30, r: 0.75, h: 2.1, from: 2, w: 2 },
  bomber: { name: 'Bomber', hp: 40, speed: 7, keep: 0, blast: 22, blastR: 6, r: 0.65, h: 1.7, from: 2, w: 1.3 },
  crab: { name: 'Crab Droid', hp: 120, speed: 5, keep: 0, melee: 8, scale: 0.8, r: 0.95, h: 1.1, from: 3, w: 1.4 },
  sniper: { name: 'Commando Sniper', hp: 80, speed: 2.5, keep: 38, fire: 4.5, dmg: 15, bolt: 110, r: 0.55, h: 2.0, from: 3, w: 1.1 },
  droideka: { name: 'Droideka', hp: 110, shield: 120, speed: 3, keep: 15, fire: 2.4, dmg: 3, bolt: 30, dual: true, r: 0.9, h: 1.9, from: 4, w: 1.1 },
  grievous: { name: 'General Grievous', boss: true, hp: 2800, shield: 2200, speed: 6, keep: 0, fire: 2.8, dmg: 6, bolt: 30, melee: 12, scale: 1.8, r: 1.6, h: 4.6 },
  commander: { name: 'The Commander', boss: true, hp: 2200, shield: 2200, speed: 3.8, keep: 18, fire: 2.4, dmg: 6, bolt: 28, melee: 12, scale: 1.8, r: 1.8, h: 5 },
};

export const ROSTER = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].boss);
export const BOSSES = ['grievous', 'commander'];

export const killScore = (wave, boss) => (boss ? 500 : 10) * wave;

export function waveComposition(wave) {
  const isBoss = wave % 5 === 0;
  const budget = isBoss ? Math.min(3 + wave * 0.2, 7) : Math.min(6 + wave * 2, 32);
  const pool = ROSTER.filter((k) => ENEMIES[k].from <= wave);
  const list = [];
  const add = (k) => { for (let i = 0; i < (ENEMIES[k].group || 1); i++) list.push(k); };
  // Guarantee each newly unlocked type, and the full roster from wave 4 on.
  for (const k of pool) if (ENEMIES[k].from === wave || (wave >= 4 && !isBoss)) add(k);
  const total = pool.reduce((s, k) => s + ENEMIES[k].w, 0);
  while (list.length < budget) {
    let r = Math.random() * total;
    const k = pool.find((k) => (r -= ENEMIES[k].w) <= 0) || 'battle_droid';
    add(k !== 'battle_droid' && list.filter((x) => x === k).length >= (ENEMIES[k].group || 1) * Math.ceil(1 + wave / 2) ? 'battle_droid' : k);
  }
  return list;
}
