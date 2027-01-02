// Tuning inspired by the reference game's enemyStats / constants.

export const ARENA = 46; // half-size of the square arena
export const PLAYER = { hp: 100, speed: 8.5, radius: 0.5, eye: 1.7, dodgeSpeed: 26, dodgeTime: 0.22, dodgeCooldown: 1.1 };

export const WEAPONS = [
  { id: 'blaster', name: 'BLASTER', model: 'blaster', clip: 30, reserve: Infinity, rate: 0.14, reload: 1.1,
    dmg: 20, shield: 0.8, pellets: 1, spread: 0.008, auto: true, color: 0x3aa0ff, zoom: 55, kick: 0.04 },
  { id: 'shotgun', name: 'SHOTGUN', model: 'shotgun', clip: 8, reserve: 32, rate: 0.7, reload: 1.6,
    dmg: 13, shield: 1.3, pellets: 10, spread: 0.07, auto: true, color: 0xffa040, zoom: 60, kick: 0.14 },
  { id: 'sniper', name: 'SNIPER', model: 'sniper_rifle', clip: 5, reserve: 20, rate: 1.0, reload: 1.8,
    dmg: 160, shield: 1.2, pellets: 1, spread: 0, auto: false, pierce: true, color: 0x50ff80, zoom: 20, kick: 0.16 },
  { id: 'rocket', name: 'ROCKET', model: 'rocket_launcher', clip: 2, reserve: 10, rate: 0.9, reload: 2.0,
    dmg: 200, shield: 1.2, rocket: true, splash: 7, auto: false, color: 0xff6020, zoom: 60, kick: 0.2 },
];

// hp, speed, radius, height, range (preferred), rate (s), dmg, bolt speed
export const ENEMIES = {
  battle_droid: { name: 'Battle Droid', hp: 40, speed: 3.4, r: 0.6, h: 2.0, range: 11, rate: 3.0, dmg: 2.5, bolt: 20 },
  super_battle_droid: { name: 'Super Battle Droid', hp: 110, speed: 2.8, r: 0.8, h: 2.2, range: 10, rate: 3.6, dmg: 2, bolt: 22, burst: 3 },
  droideka: { name: 'Droideka', hp: 70, shield: 70, speed: 2.4, r: 0.95, h: 2.1, range: 12, rate: 3.0, dmg: 2, bolt: 24 },
  charging_droid: { name: 'Charging Droid', hp: 55, speed: 4, r: 0.7, h: 1.9, melee: 7 },
  bomber: { name: 'Bomber', hp: 40, speed: 4.6, r: 0.65, h: 1.6, blast: 14 },
  crab: { name: 'Crab Droid', hp: 100, speed: 4.0, r: 1.2, h: 1.5, melee: 6 },
  sniper: { name: 'Sniper Droid', hp: 55, speed: 2.6, r: 0.6, h: 2.4, range: 26, rate: 5.0, dmg: 10, bolt: 80 },
  swarm: { name: 'Swarm Droid', hp: 14, speed: 6.5, r: 0.65, h: 0.8, fly: 2.4, range: 10, rate: 3.8, dmg: 1.5, bolt: 22 },
  grievous: { name: 'GENERAL GRIEVOUS', boss: true, hp: 700, shield: 300, speed: 4.2, r: 1.4, h: 4.2, rate: 3.0, dmg: 3.5, bolt: 22, melee: 7 },
  commander: { name: 'DROID COMMANDER', boss: true, hp: 800, shield: 300, speed: 3.2, r: 1.7, h: 4.6, range: 15, rate: 3.0, dmg: 3.5, bolt: 22 },
};

export const ROSTER = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].boss);

export const scoreFor = (type, wave) => (ENEMIES[type].boss ? 500 : 10) * wave;

/** Every wave fields the full roster; extra reinforcements scale with the wave number. */
export function waveComposition(wave) {
  const boss = wave % 5 === 0;
  const list = boss ? [...ROSTER] : [...ROSTER, 'swarm', 'swarm', 'battle_droid'];
  const extra = Math.min(boss ? Math.max(0, wave / 5 - 1) * 3 : (wave - 1) * 2, 18);
  const pool = ['battle_droid', 'battle_droid', 'battle_droid', 'battle_droid', 'swarm', 'swarm', 'charging_droid', 'bomber',
    'super_battle_droid', 'crab', ...(wave >= 3 ? ['droideka', 'sniper', 'super_battle_droid'] : [])];
  for (let i = 0; i < extra; i++) list.push(pool[Math.floor(Math.random() * pool.length)]);
  return list;
}
