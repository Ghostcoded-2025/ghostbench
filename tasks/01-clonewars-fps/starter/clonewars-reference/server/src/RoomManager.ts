import type { Difficulty, GameMode, GamePresetConfig, MapId } from '@clonewars/shared';
import type { GameOverResults, LobbyState } from '@clonewars/shared';

export interface RoomPlayer {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  socketId: string;
}

export interface Room {
  id: string;
  code: string;
  mode: GameMode;
  difficulty: Difficulty;
  mapId: MapId;
  status: 'lobby' | 'playing' | 'finished';
  players: Map<string, RoomPlayer>;
  hostId: string;
  /** Live balance override. Wins over the cached preset on start and mid-match apply. */
  balanceConfig?: GamePresetConfig;
  balanceName?: string;
  balanceSlug?: string;
  hostTuning?: boolean;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private codeToRoom = new Map<string, string>();

  createRoom(opts: {
    hostId: string;
    hostName: string;
    socketId: string;
    mode: GameMode;
    difficulty: Difficulty;
    mapId: MapId;
  }): Room {
    let code = generateCode();
    while (this.codeToRoom.has(code)) code = generateCode();

    const room: Room = {
      id: `room_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      code,
      mode: opts.mode,
      difficulty: opts.difficulty,
      mapId: opts.mapId,
      status: 'lobby',
      players: new Map(),
      hostId: opts.hostId,
    };

    room.players.set(opts.hostId, {
      id: opts.hostId,
      name: opts.hostName,
      ready: false,
      isHost: true,
      socketId: opts.socketId,
    });

    this.rooms.set(room.id, room);
    this.codeToRoom.set(code, room.id);
    return room;
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getRoomByCode(code: string): Room | undefined {
    const roomId = this.codeToRoom.get(code.toUpperCase());
    return roomId ? this.rooms.get(roomId) : undefined;
  }

  joinRoom(room: Room, player: RoomPlayer): boolean {
    if (room.status !== 'lobby') return false;
    if (room.players.size >= 4) return false;
    room.players.set(player.id, player);
    return true;
  }

  leaveRoom(roomId: string, playerId: string): Room | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    room.players.delete(playerId);

    if (room.players.size === 0) {
      this.deleteRoom(room);
      return null;
    }

    if (room.hostId === playerId) {
      const nextHost = room.players.values().next().value as RoomPlayer;
      nextHost.isHost = true;
      room.hostId = nextHost.id;
    }

    return room;
  }

  deleteRoom(room: Room): void {
    this.rooms.delete(room.id);
    this.codeToRoom.delete(room.code);
  }

  toLobbyState(room: Room): LobbyState {
    return {
      roomId: room.id,
      roomCode: room.code,
      status: room.status,
      mode: room.mode,
      difficulty: room.difficulty,
      mapId: room.mapId,
      maxPlayers: 4,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        ready: p.ready,
        isHost: p.isHost,
      })),
      hostTuning: room.hostTuning ?? false,
      balanceName: room.balanceName,
    };
  }

  canStart(room: Room): boolean {
    if (room.players.size < 2) return false;
    return Array.from(room.players.values()).every((p) => p.ready);
  }

  returnToLobby(room: Room): void {
    room.status = 'lobby';
    for (const p of room.players.values()) {
      p.ready = false;
    }
  }

  buildGameOverResults(room: Room, teamScore: number, wave: number): GameOverResults {
    const players = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      score: 0,
      kills: 0,
      deaths: 0,
      wave,
    }));

    return {
      mode: room.mode,
      players,
      teamScore,
    };
  }
}
