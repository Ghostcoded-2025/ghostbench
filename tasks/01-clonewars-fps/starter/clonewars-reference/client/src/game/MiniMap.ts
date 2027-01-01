import { MAP_SIZE, VIEWPORT_SIZE, type WorldState } from '@clonewars/shared';

const MINI_MAP_SIZE = 200;

export class MiniMap {
  private ctx: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.width = MINI_MAP_SIZE;
    canvas.height = MINI_MAP_SIZE;
  }

  draw(state: WorldState, localPlayerId: string | null, cameraX: number, cameraY: number, highlightPlayerId?: string | null): void {
    const ctx = this.ctx;
    const scale = MINI_MAP_SIZE / MAP_SIZE;

    ctx.fillStyle = 'rgba(46, 34, 24, 0.94)';
    ctx.fillRect(0, 0, MINI_MAP_SIZE, MINI_MAP_SIZE);
    ctx.strokeStyle = '#8a6a48';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, MINI_MAP_SIZE, MINI_MAP_SIZE);

    ctx.fillStyle = '#3a4a58';
    for (const b of state.buildings) {
      ctx.fillRect(b.x * scale, b.y * scale, b.width * scale, b.height * scale);
    }

    ctx.fillStyle = '#7a5540';
    for (const c of state.cover) {
      ctx.fillRect(c.x * scale, c.y * scale, c.width * scale, c.height * scale);
    }

    ctx.fillStyle = '#f00';
    for (const e of state.enemies) {
      const isBoss = e.type.includes('boss');
      ctx.beginPath();
      ctx.arc(e.x * scale, e.y * scale, isBoss ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const p of state.powerUps) {
      ctx.fillStyle = '#ff0';
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    const highlightId = highlightPlayerId ?? localPlayerId;
    for (const p of state.players) {
      if (!p.alive) continue;
      const mx = p.x * scale;
      const my = p.y * scale;
      const isHighlight = p.id === highlightId;
      ctx.fillStyle = isHighlight ? '#fff' : '#8cf';
      ctx.beginPath();
      ctx.arc(mx, my, isHighlight ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (isHighlight && p.id !== localPlayerId) {
        ctx.strokeStyle = '#fa0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(mx, my, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#0af';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(p.angle) * 8, my + Math.sin(p.angle) * 8);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(cameraX * scale, cameraY * scale, VIEWPORT_SIZE * scale, VIEWPORT_SIZE * scale);
  }
}
