import {
  FPS,
  MAP_SIZE,
  PLAYER_ROLL_FRAMES,
  TERRAIN_TILE,
  VIEWPORT_SIZE,
  getEnemyStats,
  resolvePresetConfig,
  type EnemyType,
  type GamePresetConfig,
  type PowerUpType,
  type Rect,
  type WorldState,
} from '@clonewars/shared';
import cloneUrl from '../../../assets/clone.png';
import droidUrl from '../../../assets/droid.png';
import droidekaUrl from '../../../assets/dekadroid.png';
import boltBlueUrl from '../../../assets/lazur_blue.png';
import boltRedUrl from '../../../assets/lazur_red.png';
import pillar1Url from '../../../assets/pillar_001.png';
import pillar2Url from '../../../assets/pillar_2.png';
import rockUrl from '../../../assets/rock.png';
import bomberUrl from '../../../assets/bomberdroid.png';
import crabUrl from '../../../assets/crabdroid.png';
import bonesUrl from '../../../assets/bones.png';
import rakketUrl from '../../../assets/rakket.png';
import roll1Url from '../../../assets/roll_animation/roll_001.png';
import roll2Url from '../../../assets/roll_animation/roll_002.png';
import roll3Url from '../../../assets/roll_animation/roll_003.png';
import roll4Url from '../../../assets/roll_animation/roll_004.png';
import roll5Url from '../../../assets/roll_animation/roll_005.png';
import bossShieldUrl from '../../../assets/new-boss-with-shield.PNG';
import bossExposedUrl from '../../../assets/new-boss-without-shield.PNG';
import type { VisualEffects } from './VisualEffects.js';
import { DEFAULT_CLONE_TINT, drawTintedClone } from './cloneTint.js';

function loadSprite(src: string): HTMLImageElement {
  const img = new Image();
  img.src = src;
  return img;
}

const BOTTOM_AIM_OFFSET = Math.PI / 2;
const PILLAR_SRC = 256;
const ROLL_FRAMES = [roll1Url, roll2Url, roll3Url, roll4Url, roll5Url];
const ROLL_RECOVERY_FRAMES = 6;

function rectHash(x: number, y: number): number {
  return ((x * 73856093) ^ (y * 19349663)) >>> 0;
}

const PICKUP_COLORS: Record<string, string> = {
  health: '#f44',
  shield: '#0af',
  grenade: '#f80',
  ammo_shotgun: '#ff0',
  ammo_sniper: '#f80',
  ammo_rocket: '#f40',
  ammo_dual: '#0ff',
  weapon_shotgun: '#ff0',
  weapon_sniper: '#f80',
  weapon_rocket: '#f40',
  weapon_dual: '#0ff',
};

const PICKUP_LABELS: Record<PowerUpType, string> = {
  health: '+HP',
  shield: 'SHD',
  grenade: 'GRN',
  ammo_shotgun: 'A-SG',
  ammo_sniper: 'A-SN',
  ammo_rocket: 'A-RK',
  ammo_dual: 'A-DL',
  weapon_shotgun: 'W-SG',
  weapon_sniper: 'W-SN',
  weapon_rocket: 'W-RK',
  weapon_dual: 'W-DL',
};

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private cloneTint = DEFAULT_CLONE_TINT;
  private presetConfig: GamePresetConfig | null = null;
  private sprites = {
    clone: loadSprite(cloneUrl),
    droid: loadSprite(droidUrl),
    droideka: loadSprite(droidekaUrl),
    boltBlue: loadSprite(boltBlueUrl),
    boltRed: loadSprite(boltRedUrl),
    pillar1: loadSprite(pillar1Url),
    pillar2: loadSprite(pillar2Url),
    rock: loadSprite(rockUrl),
    bomber: loadSprite(bomberUrl),
    crab: loadSprite(crabUrl),
    bones: loadSprite(bonesUrl),
    rakket: loadSprite(rakketUrl),
    roll: ROLL_FRAMES.map(loadSprite),
    bossShield: loadSprite(bossShieldUrl),
    bossExposed: loadSprite(bossExposedUrl),
  };

  setCloneTint(color: string): void {
    this.cloneTint = color;
  }

  setPresetConfig(config: GamePresetConfig | null): void {
    this.presetConfig = config;
  }

  private resolveConfig(state: WorldState): GamePresetConfig {
    return this.presetConfig ?? resolvePresetConfig(state.difficulty).config;
  }

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.width = VIEWPORT_SIZE;
    canvas.height = VIEWPORT_SIZE;
  }

  private spriteReady(img: HTMLImageElement): boolean {
    return img.complete && img.naturalWidth > 0;
  }

  private drawSprite(img: HTMLImageElement, sx: number, sy: number, diameter: number, angle = 0): boolean {
    if (!this.spriteReady(img)) return false;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);
    ctx.drawImage(img, -diameter / 2, -diameter / 2, diameter, diameter);
    ctx.restore();
    return true;
  }

  private aimRotation(aimAngle: number): number {
    return aimAngle - BOTTOM_AIM_OFFSET;
  }

  private drawCloneSprite(sx: number, sy: number, diameter: number, angle: number): boolean {
    return drawTintedClone(this.ctx, this.sprites.clone, sx, sy, diameter, this.cloneTint, angle);
  }

  private enemySprite(type: EnemyType, shieldActive?: boolean): HTMLImageElement {
    if (type.includes('boss')) {
      return shieldActive ? this.sprites.bossShield : this.sprites.bossExposed;
    }
    if (type === 'droideka') return this.sprites.droideka;
    if (type === 'bomber_droid') return this.sprites.bomber;
    if (type === 'crab_droid') return this.sprites.crab;
    return this.sprites.droid;
  }

  private rollFrameIndex(p: { rollTicks?: number; dashInvincible: number }): number | null {
    if (p.rollTicks && p.rollTicks > 0) {
      const progress = 1 - p.rollTicks / PLAYER_ROLL_FRAMES;
      return Math.min(4, Math.floor(progress * 5));
    }
    if (p.dashInvincible > 0 && p.dashInvincible <= ROLL_RECOVERY_FRAMES) {
      const progress = 1 - p.dashInvincible / ROLL_RECOVERY_FRAMES;
      return Math.max(0, 4 - Math.floor(progress * 5));
    }
    return null;
  }

  getCamera(state: WorldState, localPlayerId: string | null, cameraPlayerId?: string | null): { cameraX: number; cameraY: number } {
    const camId = cameraPlayerId ?? localPlayerId;
    const cameraPlayer =
      state.players.find((p) => p.id === camId && p.alive) ??
      state.players.find((p) => p.id === localPlayerId) ??
      state.players.find((p) => p.alive) ??
      state.players[0];
    let cameraX = (cameraPlayer?.x ?? MAP_SIZE / 2) - VIEWPORT_SIZE / 2;
    let cameraY = (cameraPlayer?.y ?? MAP_SIZE / 2) - VIEWPORT_SIZE / 2;
    cameraX = Math.max(0, Math.min(MAP_SIZE - VIEWPORT_SIZE, cameraX));
    cameraY = Math.max(0, Math.min(MAP_SIZE - VIEWPORT_SIZE, cameraY));
    return { cameraX, cameraY };
  }

  draw(
    state: WorldState,
    localPlayerId: string | null,
    cameraPlayerId?: string | null,
    effects?: VisualEffects,
  ): { cameraX: number; cameraY: number } {
    const { cameraX, cameraY } = this.getCamera(state, localPlayerId, cameraPlayerId);

    const ctx = this.ctx;
    this.drawFloor(cameraX, cameraY);
    this.drawBuildings(state, cameraX, cameraY);
    this.drawCover(state, cameraX, cameraY);
    this.drawPowerUps(state, cameraX, cameraY);
    this.drawDeathMarkers(state, cameraX, cameraY);
    this.drawGrenades(state, cameraX, cameraY);
    this.drawBullets(state, cameraX, cameraY);
    this.drawEnemies(state, cameraX, cameraY);
    this.drawPlayers(state, cameraX, cameraY, localPlayerId, cameraPlayerId ?? localPlayerId);
    if (effects) effects.draw(ctx, cameraX, cameraY);

    return { cameraX, cameraY };
  }

  private inView(x: number, y: number, size: number, cx: number, cy: number): boolean {
    return x + size >= cx && x - size <= cx + VIEWPORT_SIZE && y + size >= cy && y - size <= cy + VIEWPORT_SIZE;
  }

  private drawFloor(cx: number, cy: number): void {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, VIEWPORT_SIZE);
    grad.addColorStop(0, '#4a3828');
    grad.addColorStop(1, '#2e2218');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);

    const patch = TERRAIN_TILE * 2;
    const startX = Math.floor(cx / patch) * patch;
    const startY = Math.floor(cy / patch) * patch;
    for (let wx = startX; wx < cx + VIEWPORT_SIZE; wx += patch) {
      for (let wy = startY; wy < cy + VIEWPORT_SIZE; wy += patch) {
        const h = rectHash(wx, wy);
        if ((h & 7) !== 0) continue;
        ctx.fillStyle = `rgba(90, 68, 48, ${0.08 + (h % 5) * 0.02})`;
        ctx.fillRect(wx - cx, wy - cy, patch, patch);
      }
    }

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.lineWidth = 1;
    const grid = TERRAIN_TILE;
    const gx = Math.floor(cx / grid) * grid;
    const gy = Math.floor(cy / grid) * grid;
    for (let x = gx; x < cx + VIEWPORT_SIZE; x += grid) {
      ctx.beginPath();
      ctx.moveTo(x - cx, 0);
      ctx.lineTo(x - cx, VIEWPORT_SIZE);
      ctx.stroke();
    }
    for (let y = gy; y < cy + VIEWPORT_SIZE; y += grid) {
      ctx.beginPath();
      ctx.moveTo(0, y - cy);
      ctx.lineTo(VIEWPORT_SIZE, y - cy);
      ctx.stroke();
    }
  }

  private rectVisible(r: Rect, cx: number, cy: number): boolean {
    return r.x + r.width >= cx && r.x <= cx + VIEWPORT_SIZE && r.y + r.height >= cy && r.y <= cy + VIEWPORT_SIZE;
  }

  private drawTiledPillars(rect: Rect, cx: number, cy: number): void {
    const ctx = this.ctx;
    const tile = TERRAIN_TILE;
    ctx.fillStyle = 'rgba(12, 10, 8, 0.35)';
    ctx.fillRect(rect.x - cx, rect.y - cy, rect.width, rect.height);

    for (let ty = rect.y; ty < rect.y + rect.height; ty += tile) {
      for (let tx = rect.x; tx < rect.x + rect.width; tx += tile) {
        const tw = Math.min(tile, rect.x + rect.width - tx);
        const th = Math.min(tile, rect.y + rect.height - ty);
        const tileX = Math.floor(tx / tile);
        const tileY = Math.floor(ty / tile);
        const img = (tileX + tileY) & 1 ? this.sprites.pillar2 : this.sprites.pillar1;
        if (!this.spriteReady(img)) {
          ctx.fillStyle = (tileX + tileY) & 1 ? '#3a4a58' : '#3a5238';
          ctx.fillRect(tx - cx, ty - cy, tw, th);
          continue;
        }
        const srcW = (tw / tile) * PILLAR_SRC;
        const srcH = (th / tile) * PILLAR_SRC;
        ctx.drawImage(img, 0, 0, srcW, srcH, tx - cx, ty - cy, tw, th);
      }
    }

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.x - cx + 1, rect.y - cy + 1, rect.width - 2, rect.height - 2);
  }

  private drawDebrisCover(c: Rect, cx: number, cy: number): void {
    const ctx = this.ctx;
    const hash = rectHash(Math.round(c.x), Math.round(c.y));
    const img = this.sprites.rock;
    const size = Math.min(c.width, c.height) * 0.92;
    const sx = c.x + c.width / 2 - cx;
    const sy = c.y + c.height / 2 - cy;

    ctx.save();
    ctx.translate(sx, sy);
    if (hash & 2) ctx.scale(-1, 1);
    if (hash & 4) ctx.rotate(((hash % 16) - 8) * 0.012);

    if (this.spriteReady(img)) {
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
    } else {
      ctx.fillStyle = '#7a5540';
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x - cx + 0.5, c.y - cy + 0.5, c.width - 1, c.height - 1);
  }

  private drawBuildings(state: WorldState, cx: number, cy: number): void {
    for (const b of state.buildings) {
      if (!this.rectVisible(b, cx, cy)) continue;
      this.drawTiledPillars(b, cx, cy);
    }
  }

  private drawCover(state: WorldState, cx: number, cy: number): void {
    for (const c of state.cover) {
      if (!this.rectVisible(c, cx, cy)) continue;
      this.drawDebrisCover(c, cx, cy);
    }
  }

  private drawPowerUps(state: WorldState, cx: number, cy: number): void {
    const ctx = this.ctx;
    for (const p of state.powerUps) {
      if (!this.inView(p.x, p.y, 14, cx, cy)) continue;
      const sx = p.x - cx;
      const sy = p.y - cy;
      const color = PICKUP_COLORS[p.type] ?? '#ff0';
      const label = PICKUP_LABELS[p.type] ?? '?';

      ctx.fillStyle = color;
      ctx.shadowBlur = 12;
      ctx.shadowColor = color;
      ctx.beginPath();
      ctx.arc(sx, sy, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#000';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sx, sy);
    }
  }

  private drawDeathMarkers(state: WorldState, cx: number, cy: number): void {
    for (const marker of state.deathMarkers ?? []) {
      if (!this.inView(marker.x, marker.y, 24, cx, cy)) continue;
      const sx = marker.x - cx;
      const sy = marker.y - cy;
      if (!this.drawSprite(this.sprites.bones, sx, sy, 48)) {
        this.ctx.fillStyle = '#ccc';
        this.ctx.font = '10px monospace';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('X', sx, sy);
      }
    }
  }

  private drawEnemies(state: WorldState, cx: number, cy: number): void {
    const ctx = this.ctx;
    for (const e of state.enemies) {
      const stats = getEnemyStats(e.type, this.resolveConfig(state));
      if (!this.inView(e.x, e.y, stats.size / 2 + 8, cx, cy)) continue;
      const sx = e.x - cx;
      const sy = e.y - cy;
      const isBoss = e.type.includes('boss');

      if (!this.drawSprite(this.enemySprite(e.type, e.shieldActive && (e.shieldHealth ?? 0) > 0), sx, sy, stats.size, this.aimRotation(e.angle))) {
        ctx.fillStyle = isBoss ? '#a00' : '#c44';
        ctx.beginPath();
        ctx.arc(sx, sy, stats.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (e.shieldActive && e.shieldHealth && e.shieldHealth > 0) {
        ctx.strokeStyle = '#0ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, stats.size / 2 + 5, 0, Math.PI * 2);
        ctx.stroke();
        const shPct = e.shieldHealth / (e.maxShield ?? e.shieldHealth);
        ctx.fillStyle = '#066';
        ctx.fillRect(sx - 15, sy - stats.size / 2 - 14, 30 * shPct, 3);
      } else if (e.shieldRechargeTimer !== undefined && e.shieldRechargeTimer > 0) {
        const preset = this.resolveConfig(state);
        const total = preset.bossShieldRechargeSec * FPS;
        const pct = 1 - e.shieldRechargeTimer / total;
        ctx.strokeStyle = 'rgba(255, 160, 0, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, stats.size / 2 + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
        ctx.stroke();
      }

      const hpPct = e.health / e.maxHealth;
      ctx.fillStyle = '#333';
      ctx.fillRect(sx - 15, sy - stats.size / 2 - 10, 30, 4);
      ctx.fillStyle = '#f00';
      ctx.fillRect(sx - 15, sy - stats.size / 2 - 10, 30 * hpPct, 4);
    }
  }

  private drawBullets(state: WorldState, cx: number, cy: number): void {
    const ctx = this.ctx;
    const bulletSize = this.resolveConfig(state).bulletSize;
    for (const b of state.bullets) {
      if (!this.inView(b.x, b.y, bulletSize, cx, cy)) continue;
      const sx = b.x - cx;
      const sy = b.y - cy;
      const isDroid = b.type === 'droid';
      const isRocket = b.type === 'rocket';
      if (isRocket) {
        if (this.drawSprite(this.sprites.rakket, sx, sy, 22, this.aimRotation(b.angle))) continue;
        ctx.fillStyle = '#f40';
      } else {
        const bolt = isDroid ? this.sprites.boltRed : this.sprites.boltBlue;
        if (this.drawSprite(bolt, sx, sy, 14, this.aimRotation(b.angle))) continue;
        if (isDroid) ctx.fillStyle = '#f00';
        else if (b.type === 'sniper') ctx.fillStyle = '#f90';
        else if (b.type === 'shotgun') ctx.fillStyle = '#fff';
        else ctx.fillStyle = '#0af';
      }
      ctx.beginPath();
      ctx.arc(sx, sy, bulletSize, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawGrenades(state: WorldState, cx: number, cy: number): void {
    const ctx = this.ctx;
    for (const g of state.grenades) {
      if (!this.inView(g.x, g.y, 12, cx, cy)) continue;
      const sx = g.x - cx;
      const sy = g.y - cy;
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f80';
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffcc66';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawPlayers(state: WorldState, cx: number, cy: number, localId: string | null, cameraId: string | null): void {
    const ctx = this.ctx;
    const playerSize = this.resolveConfig(state).playerSize;
    for (const p of state.players) {
      if (!p.alive) continue;
      if (!this.inView(p.x, p.y, playerSize, cx, cy)) continue;
      const sx = p.x - cx;
      const sy = p.y - cy;
      const isLocal = p.id === localId;
      const isCameraTarget = p.id === cameraId;

      if (p.shieldActive) {
        ctx.strokeStyle = 'rgba(0, 170, 255, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, playerSize + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (isCameraTarget && !isLocal) {
        ctx.strokeStyle = '#fa0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, playerSize + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      let drewBody = false;
      const rollIdx = this.rollFrameIndex(p);
      if (rollIdx !== null) {
        const rollImg = this.sprites.roll[rollIdx];
        if (this.drawSprite(rollImg, sx, sy, playerSize * 2.4, this.aimRotation(p.angle))) {
          drewBody = true;
        }
      }
      if (!drewBody && p.rollTicks && p.rollTicks > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, playerSize + 3, 0, Math.PI * 2);
        ctx.stroke();
        drewBody = true;
      }
      if (!drewBody) {
        if (!this.drawCloneSprite(sx, sy, playerSize * 2.4, this.aimRotation(p.angle))) {
          ctx.fillStyle = isLocal || isCameraTarget ? '#fff' : '#8cf';
          ctx.beginPath();
          ctx.arc(sx, sy, playerSize, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#0af';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.cos(p.angle) * 25, sy + Math.sin(p.angle) * 25);
          ctx.stroke();
        }
      }

      ctx.fillStyle = '#fff';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(p.name, sx, sy - playerSize - 8);

      const hpPct = p.health / p.maxHealth;
      ctx.fillStyle = '#333';
      ctx.fillRect(sx - 15, sy + playerSize + 4, 30, 4);
      ctx.fillStyle = '#0f0';
      ctx.fillRect(sx - 15, sy + playerSize + 4, 30 * hpPct, 4);
    }
  }
}
