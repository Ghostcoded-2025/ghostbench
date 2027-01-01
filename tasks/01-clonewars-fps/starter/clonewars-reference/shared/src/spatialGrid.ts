import type { LaserBarrierState, Rect } from './entities.js';

const CELL_SIZE = 128;

function cellKey(cx: number, cy: number): number {
  return cy * 1000 + cx;
}

function indexRects(rects: Rect[], cells: Map<number, number[]>): void {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const minCx = Math.floor(r.x / CELL_SIZE);
    const maxCx = Math.floor((r.x + r.width) / CELL_SIZE);
    const minCy = Math.floor(r.y / CELL_SIZE);
    const maxCy = Math.floor((r.y + r.height) / CELL_SIZE);
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cellKey(cx, cy);
        let list = cells.get(key);
        if (!list) {
          list = [];
          cells.set(key, list);
        }
        list.push(i);
      }
    }
  }
}

function rectHitsCircle(px: number, py: number, radius: number, rect: Rect): boolean {
  return (
    px + radius >= rect.x &&
    px - radius <= rect.x + rect.width &&
    py + radius >= rect.y &&
    py - radius <= rect.y + rect.height
  );
}

export class MapSpatialIndex {
  private coverCells = new Map<number, number[]>();
  private buildingCells = new Map<number, number[]>();

  constructor(
    private cover: Rect[],
    private buildings: Rect[],
  ) {
    indexRects(cover, this.coverCells);
    indexRects(buildings, this.buildingCells);
  }

  collidesCircle(x: number, y: number, radius: number): boolean {
    return this.testLayer(x, y, radius, this.cover, this.coverCells) ||
      this.testLayer(x, y, radius, this.buildings, this.buildingCells);
  }

  private testLayer(
    x: number,
    y: number,
    radius: number,
    rects: Rect[],
    cells: Map<number, number[]>,
  ): boolean {
    const seen = new Set<number>();
    const minCx = Math.floor((x - radius) / CELL_SIZE);
    const maxCx = Math.floor((x + radius) / CELL_SIZE);
    const minCy = Math.floor((y - radius) / CELL_SIZE);
    const maxCy = Math.floor((y + radius) / CELL_SIZE);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const indices = cells.get(cellKey(cx, cy));
        if (!indices) continue;
        for (const i of indices) {
          if (seen.has(i)) continue;
          seen.add(i);
          if (rectHitsCircle(x, y, radius, rects[i])) return true;
        }
      }
    }
    return false;
  }
}

export function barrierBlocksCircle(
  x: number,
  y: number,
  radius: number,
  barriers: LaserBarrierState[],
): boolean {
  for (const barrier of barriers) {
    if (!barrier.active) continue;
    if (rectHitsCircle(x, y, radius, barrier)) return true;
  }
  return false;
}
