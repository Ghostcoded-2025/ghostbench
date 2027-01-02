import {
  Simulation,
  TICK_MS,
  encodeWorldState,
  type GameOverResults,
  type GamePresetConfig,
  type PlayerInput,
} from '@clonewars/shared';
import type { Server as SocketServer } from 'socket.io';
import type { Room } from '../RoomManager.js';
import { getPresetConfig } from '../presets.js';

/**
 * Reliable world snapshot every N ticks (~5 Hz at 20 Hz).
 * Intermediate ticks are volatile so a slow client cannot queue-stall the room.
 * A dropped burst is still corrected by the next reliable anchor within ~200ms,
 * which the client interpolation buffer (2 ticks) can bridge.
 */
const RELIABLE_EVERY_TICKS = 4;

export class GameRoom {
  private simulation: Simulation;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private io: SocketServer;
  private room: Room;
  private mapSent = false;
  private stopped = false;
  private nextTickAt = 0;
  private emittedTicks = 0;

  constructor(io: SocketServer, room: Room) {
    this.io = io;
    this.room = room;

    const players = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
    }));

    this.simulation = new Simulation({
      mode: room.mode,
      difficulty: room.difficulty,
      mapId: room.mapId,
      players,
      presetConfig: room.balanceConfig ?? getPresetConfig(room.difficulty),
    });

    room.status = 'playing';
    this.nextTickAt = Date.now() + TICK_MS;
    this.scheduleTick();
  }

  handleInput(playerId: string, input: PlayerInput): void {
    this.simulation.setInput(playerId, input);
  }

  /** Called from the socket handler, which only runs between ticks. */
  applyPresetConfig(config: GamePresetConfig): void {
    this.simulation.applyPresetConfig(config);
  }

  /** Stop the clock without changing room status. */
  halt(): void {
    this.stopped = true;
    if (this.tickTimer) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
  }

  stop(): GameOverResults {
    this.halt();

    const snap = this.simulation.getSnapshot();
    const results: GameOverResults = {
      mode: this.room.mode,
      sessionType: this.room.mode,
      teamScore: snap.teamScore,
      players: snap.players.map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        kills: p.kills,
        deaths: p.deaths,
        wave: snap.wave,
      })),
    };

    if (this.room.mode === 'ffa') {
      const winner = [...results.players].sort((a, b) => b.score - a.score)[0];
      results.winnerId = winner?.id;
    }

    this.room.status = 'finished';
    return results;
  }

  /**
   * setTimeout chain instead of setInterval so a slow tick does not drift
   * and we do not burst catch-up frames (that would spike the sim).
   */
  private scheduleTick(): void {
    if (this.stopped) return;
    const delay = Math.max(0, this.nextTickAt - Date.now());
    this.tickTimer = setTimeout(() => this.runTick(), delay);
  }

  private runTick(): void {
    if (this.stopped) return;
    const started = Date.now();
    this.tick();
    if (this.stopped) return;
    this.nextTickAt += TICK_MS;
    if (this.nextTickAt < started) this.nextTickAt = started + TICK_MS;
    this.scheduleTick();
  }

  private tick(): void {
    try {
      this.simulation.advanceServerTick();
      const snap = this.simulation.getNetworkSnapshot(this.mapSent);
      const includeMap = !this.mapSent;
      this.mapSent = true;
      const payload = encodeWorldState(snap);
      const reliable = includeMap || this.emittedTicks % RELIABLE_EVERY_TICKS === 0;
      this.emittedTicks++;
      const target = this.io.to(this.room.id);
      if (reliable) target.emit('gameStateBin', payload);
      else target.volatile.emit('gameStateBin', payload);

      if (snap.gameOver) {
        const results = this.stop();
        this.io.to(this.room.id).emit('gameOver', results);
      }
    } catch (error) {
      console.error('Game tick failed:', error);
      this.io.to(this.room.id).emit('error', 'Game crashed — return to menu and try again');
      this.stop();
      this.room.status = 'finished';
      endGame(this.room.id);
    }
  }
}

export const activeGames = new Map<string, GameRoom>();

export function startGame(io: SocketServer, room: Room): GameRoom {
  const game = new GameRoom(io, room);
  activeGames.set(room.id, game);
  return game;
}

export function getGame(roomId: string): GameRoom | undefined {
  return activeGames.get(roomId);
}

export function endGame(roomId: string): void {
  activeGames.get(roomId)?.halt();
  activeGames.delete(roomId);
}
