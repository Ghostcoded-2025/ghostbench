// shieldMult scales damage dealt to shields (blasters chip slowly, heavy weapons punch through).
export const WEAPONS = [
  { id: 'blaster', name: 'DC-15 Blaster', clip: 30, reserve: Infinity, maxReserve: Infinity, damage: 20, shieldMult: 0.6,
    rate: 0.13, reload: 1.2, pellets: 1, spread: 0.008, auto: true, color: 0x3aa0ff, kick: 0.03 },
  { id: 'shotgun', name: 'Scattergun', clip: 8, reserve: 32, maxReserve: 48, damage: 16, shieldMult: 1.2,
    rate: 0.7, reload: 1.6, pellets: 10, spread: 0.07, auto: false, color: 0xffa040, kick: 0.12, range: 40 },
  { id: 'sniper', name: 'Longshot Rifle', clip: 5, reserve: 20, maxReserve: 30, damage: 160, shieldMult: 1.25,
    rate: 1.0, reload: 1.8, pellets: 1, spread: 0, auto: false, color: 0x40e0ff, kick: 0.14, pierce: true, zoom: 22 },
  { id: 'rocket', name: 'RPS-6 Launcher', clip: 3, reserve: 6, maxReserve: 12, damage: 200, shieldMult: 1.2,
    rate: 1.1, reload: 2.2, pellets: 1, spread: 0, auto: false, color: 0xff6020, kick: 0.16, splash: 7 },
];

// range: preferred engagement distance. unlock: first wave the type appears.
export const ENEMIES = {
  battle: { model: 'battle_droid', name: 'Battle Droid', hp: 50, speed: 4, radius: 0.45, height: 1.9, scale: 1.1,
    range: 14, fire: 2.6, damage: 4, boltSpeed: 22, unlock: 1, weight: 10 },
  charger: { model: 'charger', name: 'Commando Charger', hp: 60, speed: 6.5, radius: 0.45, height: 1.9, scale: 1.1,
    range: 2, fire: 3.5, damage: 4, boltSpeed: 24, melee: 10, unlock: 1, weight: 3 },
  swarm: { model: 'swarm', name: 'Swarm Drone', hp: 18, speed: 7, radius: 0.55, height: 0.9, scale: 1.3, hover: 2.4,
    range: 10, fire: 3.8, damage: 2, boltSpeed: 22, unlock: 1, weight: 3, pack: 4 },
  super: { model: 'super_droid', name: 'Super Battle Droid', hp: 160, speed: 3.2, radius: 0.7, height: 2.4, scale: 1.2,
    range: 11, fire: 2.8, burst: 3, damage: 4, boltSpeed: 28, unlock: 2, weight: 5 },
  bomber: { model: 'bomber', name: 'Bomber Droid', hp: 45, speed: 8, radius: 0.6, height: 1.7, scale: 1.2,
    range: 0, blast: 6, damage: 20, unlock: 2, weight: 3 },
  crab: { model: 'crab', name: 'Crab Droid', hp: 130, speed: 7.5, radius: 1.0, height: 1.4, scale: 1.2,
    range: 2.2, melee: 9, unlock: 3, weight: 3 },
  sniper: { model: 'sniper_droid', name: 'Sniper Droid', hp: 80, speed: 2.6, radius: 0.45, height: 2.3, scale: 1.1,
    range: 30, fire: 4, damage: 15, boltSpeed: 90, unlock: 3, weight: 3 },
  droideka: { model: 'droideka', name: 'Droideka', hp: 110, shield: 120, speed: 3, radius: 0.9, height: 2.1, scale: 1.15,
    range: 15, fire: 3, burst: 4, damage: 3, boltSpeed: 30, unlock: 4, weight: 3 },
  grievous: { model: 'grievous', name: 'General Grievous', boss: true, hp: 2600, shield: 1600, speed: 5,
    radius: 1.5, height: 4.6, scale: 1.9, range: 4, fire: 2.6, damage: 6, boltSpeed: 24, melee: 10 },
  commander: { model: 'commander', name: 'Droid Commander', boss: true, hp: 2400, shield: 1600, speed: 3.5,
    radius: 1.7, height: 4.8, scale: 1.8, range: 16, fire: 2.4, burst: 5, damage: 4, boltSpeed: 28 },
};

export const ARENA_RADIUS = 46;
export const killScore = (wave, boss) => (boss ? 500 : 10) * wave;
export const isBossWave = (wave) => wave % 5 === 0;
export const pickBoss = () => (Math.random() < 0.5 ? 'grievous' : 'commander');

export function waveComposition(wave) {
  const count = isBossWave(wave) ? 2 + Math.floor(wave / 2) : Math.min(8 + wave * 3, 45);
  const pool = Object.entries(ENEMIES).filter(([, e]) => !e.boss && e.unlock <= wave);
  const total = pool.reduce((s, [, e]) => s + e.weight, 0);
  const list = [];
  // Guarantee each newly unlocked type shows up.
  for (const [id, e] of pool) if (e.unlock === wave && wave > 1) list.push(id, id);
  if (wave === 1) list.push('charger', 'swarm');
  let n = list.reduce((s, id) => s + (ENEMIES[id].pack || 1), 0);
  while (n < count) {
    let r = Math.random() * total;
    const [id, e] = pool.find(([, d]) => (r -= d.weight) < 0) || pool[0];
    list.push(id);
    n += e.pack || 1;
  }
  return list.sort(() => Math.random() - 0.5);
}
