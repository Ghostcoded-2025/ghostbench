import { TICK_MS, type WorldState } from '@clonewars/shared';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let delta = b - a;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

function lerpById<T extends { id: string; x: number; y: number; angle?: number }>(
  from: T[],
  to: T[],
  t: number,
): T[] {
  const fromMap = new Map(from.map((e) => [e.id, e]));
  return to.map((next) => {
    const prev = fromMap.get(next.id);
    if (!prev) return next;
    return {
      ...next,
      x: lerp(prev.x, next.x, t),
      y: lerp(prev.y, next.y, t),
      angle: prev.angle !== undefined && next.angle !== undefined
        ? lerpAngle(prev.angle, next.angle, t)
        : next.angle,
    };
  });
}

export function interpolateWorldState(from: WorldState, to: WorldState, alpha: number): WorldState {
  const t = Math.max(0, Math.min(1, alpha));
  return {
    ...to,
    players: lerpById(from.players, to.players, t),
    enemies: lerpById(from.enemies, to.enemies, t),
    bullets: lerpById(from.bullets, to.bullets, t),
    grenades: to.grenades.map((next) => {
      const prev = from.grenades.find((g) => g.id === next.id);
      if (!prev) return next;
      return {
        ...next,
        x: lerp(prev.x, next.x, t),
        y: lerp(prev.y, next.y, t),
      };
    }),
  };
}

/**
 * Render this many server ticks behind the newest snapshot.
 * 2 ticks @ 20 Hz = 100ms. Raise it if motion still pops on a lossy link;
 * lower it (min 1) if controls feel late. Hard cap is MAX_INTERP_DELAY_MS.
 */
export const INTERP_DELAY_TICKS = 2;
export const MIN_INTERP_DELAY_MS = TICK_MS;
export const MAX_INTERP_DELAY_MS = TICK_MS * 5;

/** At least two ticks, or half-RTT plus one tick, clamped. No extrapolation. */
export function interpDelayFromRtt(rttMs: number | null): number {
  const base = TICK_MS * INTERP_DELAY_TICKS;
  if (rttMs == null || !Number.isFinite(rttMs)) return base;
  return Math.round(Math.max(base, Math.min(MAX_INTERP_DELAY_MS, rttMs * 0.5 + TICK_MS)));
}

interface SnapshotSample {
  state: WorldState;
  receivedAt: number;
  tick: number;
}

/**
 * Classic entity interpolation buffer. The view time sits behind the newest
 * packet so one late or dropped snapshot is bridged by the samples around it.
 * If the buffer runs dry we hold the last snapshot — we do not extrapolate,
 * which is what was rubber-banding under loss.
 */
export class SnapshotBuffer {
  private samples: SnapshotSample[] = [];
  private readonly maxSamples = 12;

  clear(): void {
    this.samples = [];
  }

  push(state: WorldState, receivedAt: number): void {
    const last = this.samples[this.samples.length - 1];
    if (last && state.tick < last.tick) this.samples = [];
    this.samples.push({ state, receivedAt, tick: state.tick });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  render(now: number, delayMs: number): WorldState | null {
    const n = this.samples.length;
    if (n === 0) return null;
    if (n === 1) return this.samples[0].state;

    const renderTime = now - delayMs;
    const oldest = this.samples[0];
    const newest = this.samples[n - 1];
    if (renderTime <= oldest.receivedAt) return oldest.state;
    if (renderTime >= newest.receivedAt) return newest.state;

    let from = oldest;
    let to = newest;
    for (let i = 0; i < n - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      if (renderTime >= a.receivedAt && renderTime <= b.receivedAt) {
        from = a;
        to = b;
        break;
      }
    }
    const span = to.receivedAt - from.receivedAt;
    const alpha = span > 0 ? (renderTime - from.receivedAt) / span : 1;
    return interpolateWorldState(from.state, to.state, alpha);
  }
}
