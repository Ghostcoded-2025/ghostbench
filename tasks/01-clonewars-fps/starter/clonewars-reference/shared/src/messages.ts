import type { Difficulty, GameMode, MapId, SessionType } from './constants.js';
import type { LobbyState, PlayerInput, WorldState } from './entities.js';
import type { GamePresetConfig } from './gamePresets.js';

/** Client asks the server to attach this socket to an existing room member. */
export interface ResumeSessionPayload {
  roomId: string;
  playerId: string;
}

export interface ResumeSessionResponse {
  ok: boolean;
  lobby?: LobbyState;
}

/** Host pushes the open balance draft onto the live room (validated server-side). */
export interface BalanceApplyPayload {
  slug: string;
  name: string;
  mode: GameMode;
  config: GamePresetConfig;
  /** Slider preview. Room updates, but clients skip the toast. */
  quiet?: boolean;
}

export interface BalanceAppliedNotice {
  slug: string;
  name: string;
  mode: GameMode;
  config: GamePresetConfig;
  /** False when a match is running and the mode change waits for the next match. */
  modeApplied: boolean;
  note: string;
  quiet?: boolean;
}

export interface ClientToServerEvents {
  createRoom: (
    data: { name: string; mode: GameMode; difficulty: Difficulty; mapId: MapId },
    cb: (res: CreateRoomResponse) => void,
  ) => void;
  joinRoom: (data: { code: string; name: string }, cb: (res: JoinRoomResponse) => void) => void;
  leaveRoom: () => void;
  setReady: (ready: boolean) => void;
  setMode: (mode: GameMode) => void;
  setDifficulty: (difficulty: Difficulty) => void;
  setPreset: (presetSlug: Difficulty) => void;
  setMap: (mapId: MapId) => void;
  startGame: (cb?: (res: StartGameResponse) => void) => void;
  returnToLobby: (cb?: (res: ReturnToLobbyResponse) => void) => void;
  input: (input: PlayerInput) => void;
  /** Ack RTT probe. Server replies immediately; client measures the round trip. */
  netPing: (cb: () => void) => void;
  /** Rebind this socket to a player still in the room. Required after a new socket id. */
  resumeSession: (data: ResumeSessionPayload, cb: (res: ResumeSessionResponse) => void) => void;
  /** Host opened or closed the balance drawer. */
  balanceTuning: (open: boolean) => void;
  applyBalance: (data: BalanceApplyPayload, cb: (res: { ok: boolean; error?: string }) => void) => void;
}

export interface ServerToClientEvents {
  lobbyUpdate: (lobby: LobbyState) => void;
  gameState: (state: WorldState) => void;
  gameStateBin: (payload: Uint8Array) => void;
  gameOver: (results: GameOverResults) => void;
  error: (message: string) => void;
  joined: (data: { playerId: string; roomId: string }) => void;
  balanceHostTuning: (open: boolean) => void;
  balanceApplied: (notice: BalanceAppliedNotice) => void;
}

export interface CreateRoomResponse {
  ok: boolean;
  error?: string;
  lobby?: LobbyState;
  playerId?: string;
}

export interface JoinRoomResponse {
  ok: boolean;
  error?: string;
  lobby?: LobbyState;
  playerId?: string;
}

export interface StartGameResponse {
  ok: boolean;
  error?: string;
}

export interface ReturnToLobbyResponse {
  ok: boolean;
  error?: string;
  lobby?: LobbyState;
}

export interface GameOverResults {
  mode: GameMode;
  sessionType?: SessionType;
  players: Array<{
    id: string;
    name: string;
    score: number;
    kills: number;
    deaths: number;
    wave: number;
  }>;
  teamScore: number;
  winnerId?: string;
}
