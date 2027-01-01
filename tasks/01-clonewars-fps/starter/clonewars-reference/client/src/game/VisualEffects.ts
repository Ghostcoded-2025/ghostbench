import { getEnemyStats, resolvePresetConfig, type GamePresetConfig, type WorldState } from '@clonewars/shared';
import n01Url from '../../../assets/Nuke/n01.png';
import n02Url from '../../../assets/Nuke/n02.png';
import n03Url from '../../../assets/Nuke/n03.png';
import n04Url from '../../../assets/Nuke/n04.png';
import n05Url from '../../../assets/Nuke/n05.png';
import n06Url from '../../../assets/Nuke/n06.png';
import n07Url from '../../../assets/Nuke/n07.png';
import n08Url from '../../../assets/Nuke/n08.png';
import n09Url from '../../../assets/Nuke/n09.png';
import n10Url from '../../../assets/Nuke/n10.png';
import n11Url from '../../../assets/Nuke/n11.png';

const NUKE_URLS = [n01Url, n02Url, n03Url, n04Url, n05Url, n06Url, n07Url, n08Url, n09Url, n10Url, n11Url];
const EXPLOSION_FRAME_MS = 75;
const HIT_LIFE_MS = 120;
const FALLBACK_FRAME_COUNT = 11;
/** Visual px per world-unit splash radius (grenades / rockets). */
const EXPLOSION_PER_SPLASH_RADIUS = 0.8;
/** Visual px per droid sprite size when an enemy dies. */
const EXPLOSION_PER_DROID_SIZE = 2.8;

interface Explosion {
  x: number;
  y: number;
  frame: number;
  elapsed: number;
  size: number;
}

interface HitSpark {
  x: number;
  y: number;
  life: number;
  color: string;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export class VisualEffects {
  private nukeFrames: HTMLImageElement[] = [];
  private nukeReady = false;
  private presetConfig: GamePresetConfig | null = null;
  private explosions: Explosion[] = [];
  private hits: HitSpark[] = [];

  constructor() {
    void Promise.all(NUKE_URLS.map(loadImg))
      .then((frames) => {
        this.nukeFrames = frames;
        this.nukeReady = true;
      })
      .catch(() => {
        this.nukeReady = false;
      });
  }

  setPresetConfig(config: GamePresetConfig | null): void {
    this.presetConfig = config;
  }

  observe(prev: WorldState | null, curr: WorldState): void {
    if (!prev) return;

    const preset = this.presetConfig ?? resolvePresetConfig(curr.difficulty).config;
    const rocketSplash = preset.rocketWeapon.splashRadius ?? 130;

    const prevRocketBullets = prev.bullets.filter((b) => b.type === 'rocket');
    const currRocketIds = new Set(curr.bullets.filter((b) => b.type === 'rocket').map((b) => b.id));
    for (const b of prevRocketBullets) {
      if (!currRocketIds.has(b.id)) {
        this.spawnExplosion(b.x, b.y, rocketSplash * EXPLOSION_PER_SPLASH_RADIUS);
      }
    }

    const currGrenadeIds = new Set(curr.grenades.map((g) => g.id));
    for (const g of prev.grenades) {
      if (!currGrenadeIds.has(g.id)) {
        const splash = g.isRocket ? 110 : preset.grenadeExplosionRadius;
        this.spawnExplosion(g.x, g.y, splash * EXPLOSION_PER_SPLASH_RADIUS);
      }
    }

    const currEnemyIds = new Set(curr.enemies.map((e) => e.id));
    for (const e of prev.enemies) {
      if (!currEnemyIds.has(e.id)) {
        const droidSize = getEnemyStats(e.type, preset).size;
        this.spawnExplosion(e.x, e.y, droidSize * EXPLOSION_PER_DROID_SIZE);
      }
    }

    const prevEnemyMap = new Map(prev.enemies.map((e) => [e.id, e]));
    for (const e of curr.enemies) {
      const old = prevEnemyMap.get(e.id);
      if (!old) continue;
      const shieldHit =
        old.shieldActive &&
        e.shieldActive &&
        (e.shieldHealth ?? 0) < (old.shieldHealth ?? 0);
      const bodyHit = e.health < old.health;
      if (shieldHit || bodyHit) {
        this.spawnHit(e.x, e.y, shieldHit ? '#0af' : '#ff4444');
      }
    }

    const prevPlayerMap = new Map(prev.players.map((p) => [p.id, p]));
    for (const p of curr.players) {
      if (!p.alive) continue;
      const old = prevPlayerMap.get(p.id);
      if (!old || !old.alive) continue;
      if (p.health < old.health) {
        this.spawnHit(p.x, p.y, p.shieldActive ? '#0af' : '#ffaa00');
      }
    }
  }

  spawnExplosion(x: number, y: number, size = 120): void {
    this.explosions.push({ x, y, frame: 0, elapsed: 0, size });
  }

  spawnHit(x: number, y: number, color = '#fff'): void {
    this.hits.push({ x, y, life: HIT_LIFE_MS, color });
  }

  tick(dtMs: number): void {
    const frameCount = this.nukeReady ? this.nukeFrames.length : FALLBACK_FRAME_COUNT;
    for (const ex of this.explosions) {
      ex.elapsed += dtMs;
      if (ex.elapsed >= EXPLOSION_FRAME_MS) {
        ex.elapsed -= EXPLOSION_FRAME_MS;
        ex.frame++;
      }
    }
    this.explosions = this.explosions.filter((ex) => ex.frame < frameCount);

    for (const h of this.hits) h.life -= dtMs;
    this.hits = this.hits.filter((h) => h.life > 0);
  }

  draw(ctx: CanvasRenderingContext2D, cameraX: number, cameraY: number): void {
    for (const ex of this.explosions) {
      const sx = ex.x - cameraX;
      const sy = ex.y - cameraY;
      const size = ex.size;
      const img = this.nukeReady ? this.nukeFrames[ex.frame] : null;
      if (img?.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(img, sx - size / 2, sy - size / 2, size, size);
        ctx.restore();
        continue;
      }
      this.drawFallbackExplosion(ctx, sx, sy, size, ex.frame);
    }

    for (const h of this.hits) {
      const alpha = h.life / HIT_LIFE_MS;
      const sx = h.x - cameraX;
      const sy = h.y - cameraY;
      const r = 6 + (1 - alpha) * 10;
      ctx.strokeStyle = h.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.6, sy);
      ctx.lineTo(sx + r * 0.6, sy);
      ctx.moveTo(sx, sy - r * 0.6);
      ctx.lineTo(sx, sy + r * 0.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private drawFallbackExplosion(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    size: number,
    frame: number,
  ): void {
    const t = frame / FALLBACK_FRAME_COUNT;
    const radius = size * (0.35 + t * 0.55);
    const alpha = 1 - t * 0.7;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius);
    grad.addColorStop(0, `rgba(255, 240, 180, ${alpha})`);
    grad.addColorStop(0.35, `rgba(255, 120, 40, ${alpha * 0.9})`);
    grad.addColorStop(1, `rgba(120, 20, 0, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  clear(): void {
    this.explosions = [];
    this.hits = [];
  }
}
