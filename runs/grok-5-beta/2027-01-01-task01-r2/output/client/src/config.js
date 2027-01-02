// Balance inspired by the Clone Wars reference: ratios between droid types,
// shield-vs-body damage, and boss enrage on shield break.

export const ARENA_R = 48;

// hp, speed (m/s), radius/height of hitbox, fire interval (s), damage, preferred range
export const ENEMIES = {
  battle_droid: { name: 'Battle Droid', hp: 40, speed: 3.5, r: 0.55, h: 2, fire: 3.5, dmg: 4, range: 15, bolt: 22 },
  super_battle_droid: { name: 'Super Battle Droid', hp: 120, speed: 3, r: 0.75, h: 2.3, fire: 4, dmg: 3, range: 13, bolt: 24, burst: 3 },
  droideka: { name: 'Droideka', hp: 80, shield: 80, speed: 9, r: 0.9, h: 2.1, fire: 4.5, dmg: 2.5, range: 16, bolt: 26, burst: 3 },
  charging_droid: { name: 'Charging Droid', hp: 50, speed: 4.5, r: 0.6, h: 1.8, melee: 10 },
  bomber: { name: 'Bomber', hp: 45, speed: 5.5, r: 0.65, h: 1.7, blast: 6, dmg: 18 },
  crab: { name: 'Crab Droid', hp: 100, speed: 4.5, r: 1.2, h: 1.6, melee: 7 },
  sniper: { name: 'Sniper Droid', hp: 60, speed: 2.5, r: 0.55, h: 2.1, fire: 5, dmg: 12, range: 30, bolt: 80 },
  swarm: { name: 'Swarm Drone', hp: 18, speed: 7, r: 0.6, h: 1, fly: 2.6, fire: 5, dmg: 2, range: 10, bolt: 22 },
  grievous: { name: 'General Grievous', boss: true, hp: 1200, shield: 600, speed: 4.5, r: 1.6, h: 5.4, scale: 2, fire: 2.8, dmg: 5, melee: 10, range: 10, bolt: 24 },
  commander: { name: 'Droid Commander', boss: true, hp: 1100, shield: 650, speed: 3.5, r: 1.8, h: 5.6, scale: 2.2, fire: 2, dmg: 5, range: 18, bolt: 24 },
};

export const ROSTER = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].boss);
for (const k of ROSTER) {
  const d = ENEMIES[k];
  d.scale = k === 'swarm' ? 1.5 : 1.25;
  d.r *= d.scale; d.h *= d.scale;
}

export const WEAPONS = [
  { id: 'blaster', name: 'DC-15 Blaster', short: 'Blaster', model: 'blaster', clip: 30, reserve: Infinity, max: Infinity, rate: 0.16, reload: 1.2, dmg: 20, shield: 12, spread: 0.008, pellets: 1, color: 0x3aa0ff, kick: 0.04, muzzle: 0.75 },
  { id: 'shotgun', name: 'Scatter Gun', short: 'Shotgun', model: 'shotgun', clip: 6, reserve: 30, max: 48, pickup: 12, rate: 0.75, reload: 1.6, dmg: 13, shield: 16, spread: 0.07, pellets: 10, color: 0xffa040, kick: 0.14, muzzle: 0.7 },
  { id: 'sniper', name: 'Longshot Rifle', short: 'Sniper', model: 'rifle', clip: 5, reserve: 20, max: 30, pickup: 8, rate: 1.0, reload: 1.8, dmg: 160, shield: 140, spread: 0, pellets: 1, pierce: true, zoom: 22, color: 0x50ff80, kick: 0.16, muzzle: 1.15 },
  { id: 'rocket', name: 'RPS-6 Launcher', short: 'Rocket', model: 'launcher', clip: 2, reserve: 8, max: 14, pickup: 4, rate: 0.9, reload: 2.0, dmg: 220, shield: 180, splash: 7, rocket: true, color: 0xff7020, kick: 0.2, muzzle: 0.65 },
];

export const killScore = (wave, boss) => (boss ? 500 : 10) * wave;

export function waveComposition(wave) {
  if (wave % 5 === 0) {
    const boss = Math.random() < 0.5 ? 'grievous' : 'commander';
    const escort = ['battle_droid', 'battle_droid', 'swarm', 'swarm'];
    for (let i = 0; i < Math.min(6, wave / 5); i++) escort.push(ROSTER[(Math.random() * ROSTER.length) | 0]);
    return [boss, ...escort];
  }
  // Every wave fields the full roster; later waves add weight and numbers.
  // Melee rushers start at the back of the pack.
  const order = ['battle_droid', 'super_battle_droid', 'swarm', 'droideka', 'battle_droid', 'swarm', 'charging_droid', 'crab', 'sniper', 'bomber', 'swarm'];
  const list = [...order];
  const extra = Math.min(18, (wave - 1) * 2);
  for (let i = 0; i < extra; i++) {
    const t = ROSTER[(Math.random() * ROSTER.length) | 0];
    list.push(t);
    if (t === 'swarm') list.push('swarm');
  }
  return list;
}

export const hpScale = (wave) => 1 + (wave - 1) * 0.12;
export const dmgScale = (wave) => Math.min(2, 0.6 + (wave - 1) * 0.06);
