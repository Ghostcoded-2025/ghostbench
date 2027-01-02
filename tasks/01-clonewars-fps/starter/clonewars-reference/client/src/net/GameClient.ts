import { io, Socket } from 'socket.io-client';
import { decodeWorldState } from '@clonewars/shared';
import type {
  BalanceAppliedNotice,
  BalanceApplyPayload,
  ClientToServerEvents,
  CreateRoomResponse,
  Difficulty,
  GameMode,
  MapId,
  GameOverResults,
  JoinRoomResponse,
  LobbyState,
  PlayerInput,
  ResumeSessionResponse,
  ServerToClientEvents,
  StartGameResponse,
  WorldState,
} from '@clonewars/shared';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
const BALANCE_RETRY_NOTE = 'Reconnecting — balance will retry';

export type NetStatus = 'connecting' | 'connected' | 'reconnecting' | 'lost';

type TransportName = 'websocket' | 'polling';

/**
 * Websocket first. Polling is only a fallback when the handshake fails
 * (`tryAllTransports`) or when VITE_SOCKET_TRANSPORTS forces it.
 * `websocket` = websocket only. `polling` = polling only. Unset / `auto` = both.
 */
function socketTransports(): TransportName[] {
  const raw = (import.meta.env.VITE_SOCKET_TRANSPORTS || 'auto').trim().toLowerCase();
  if (raw === 'websocket') return ['websocket'];
  if (raw === 'polling') return ['polling'];
  return ['websocket', 'polling'];
}

export class GameClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingInFlight = false;
  private hasConnected = false;
  private tuningWanted = false;
  private closing = false;
  private balanceRetry: {
    data: BalanceApplyPayload;
    resolve: (res: { ok: boolean; error?: string; soft?: boolean }) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  /** Latest apply that has not been acked. Flushed once after a real resume. */
  private unackedApply: BalanceApplyPayload | null = null;
  private probeGen = 0;
  playerId: string | null = null;
  roomId: string | null = null;
  netStatus: NetStatus = 'connecting';
  rttMs: number | null = null;

  onLobbyUpdate: ((lobby: LobbyState) => void) | null = null;
  onGameState: ((state: WorldState) => void) | null = null;
  onGameOver: ((results: GameOverResults) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onNetStatus: ((status: NetStatus) => void) | null = null;
  onRtt: ((rttMs: number) => void) | null = null;
  onSessionLost: (() => void) | null = null;
  onBalanceApplied: ((notice: BalanceAppliedNotice) => void) | null = null;
  onHostTuning: ((open: boolean) => void) | null = null;
  /** Fired when a balance apply is waiting out a brief disconnect. */
  onApplyWait: ((note: string) => void) | null = null;

  constructor() {
    const transports = socketTransports();
    this.socket = io(SERVER_URL, {
      transports,
      tryAllTransports: transports.length > 1,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 400,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.25,
      timeout: 8000,
    });

    this.socket.on('connect', () => {
      this.hasConnected = true;
      this.setStatus('connected');
      // Resume first so a new socket id is mapped before any other room event.
      this.probeSession();
      this.startRtt();
    });
    this.socket.on('disconnect', (reason) => {
      this.stopRtt();
      if (reason === 'io client disconnect') {
        this.setStatus('lost');
        return;
      }
      if (reason === 'io server disconnect') {
        this.markSessionLost();
        return;
      }
      this.setStatus(this.hasConnected ? 'reconnecting' : 'connecting');
    });
    this.socket.io.on('reconnect_attempt', () => {
      this.setStatus(this.hasConnected ? 'reconnecting' : 'connecting');
    });
    this.socket.io.on('reconnect_failed', () => {
      this.setStatus('lost');
    });

    this.socket.on('lobbyUpdate', (lobby) => this.onLobbyUpdate?.(lobby));
    this.socket.on('gameStateBin', (payload) => this.onGameState?.(decodeWorldState(payload)));
    this.socket.on('gameOver', (results) => this.onGameOver?.(results));
    this.socket.on('error', (msg) => this.onError?.(msg));
    this.socket.on('balanceApplied', (notice) => this.onBalanceApplied?.(notice));
    this.socket.on('balanceHostTuning', (open) => this.onHostTuning?.(open));
    this.socket.on('joined', (data) => {
      this.playerId = data.playerId;
      this.roomId = data.roomId;
    });
  }

  get connected(): boolean {
    return this.socket.connected;
  }

  private setStatus(status: NetStatus): void {
    this.netStatus = status;
    this.onNetStatus?.(status);
  }

  private probeSession(retry = false): void {
    if (!this.roomId || !this.playerId || !this.socket.connected) return;
    const roomId = this.roomId;
    const playerId = this.playerId;
    const gen = retry ? this.probeGen : ++this.probeGen;
    this.socket.timeout(2500).emit('resumeSession', { roomId, playerId }, (err, res: ResumeSessionResponse | undefined) => {
      if (gen !== this.probeGen || this.roomId !== roomId || !this.socket.connected) return;
      if (!err && res?.ok) {
        this.setStatus('connected');
        if (res.lobby) this.onLobbyUpdate?.(res.lobby);
        if (this.tuningWanted) this.socket.emit('balanceTuning', true);
        this.flushBalanceAfterResume();
        return;
      }
      // Timeout or a dropped ack is not a dead session. Only { ok: false } is.
      if (err || !res) {
        if (!retry) this.probeSession(true);
        return;
      }
      this.markSessionLost();
    });
  }

  private markSessionLost(): void {
    this.setStatus('lost');
    this.unackedApply = null;
    this.failBalanceRetry();
    this.onSessionLost?.();
  }

  private startRtt(): void {
    this.stopRtt();
    const probe = () => {
      if (!this.socket.connected || this.pingInFlight) return;
      this.pingInFlight = true;
      const t0 = performance.now();
      this.socket.timeout(1500).emit('netPing', (err) => {
        this.pingInFlight = false;
        if (err) return;
        const rtt = Math.max(0, Math.round(performance.now() - t0));
        this.rttMs = rtt;
        this.onRtt?.(rtt);
      });
    };
    probe();
    this.pingTimer = setInterval(probe, 1000);
  }

  private stopRtt(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.pingInFlight = false;
  }

  createRoom(name: string, mode: GameMode, difficulty: Difficulty, mapId: MapId): Promise<CreateRoomResponse> {
    return this.requestConnected((ack) => {
      this.socket.timeout(5000).emit(
        'createRoom',
        { name, mode, difficulty, mapId },
        (err, res: CreateRoomResponse | undefined) => ack(err, res),
      );
    }, (res) => {
      if (res.playerId) this.playerId = res.playerId;
      if (res.lobby) this.roomId = res.lobby.roomId;
    });
  }

  joinRoom(code: string, name: string): Promise<JoinRoomResponse> {
    return this.requestConnected((ack) => {
      this.socket.timeout(5000).emit(
        'joinRoom',
        { code, name },
        (err, res: JoinRoomResponse | undefined) => ack(err, res),
      );
    }, (res) => {
      if (res.playerId) this.playerId = res.playerId;
      if (res.lobby) this.roomId = res.lobby.roomId;
    });
  }

  /**
   * Create/join often fires while the first websocket is still opening.
   * Wait until connected, and if that handshake dies, try once more.
   */
  private async requestConnected<T extends { ok: boolean }>(
    emit: (ack: (err: Error | null, res?: T) => void) => void,
    onOk: (res: T) => void,
  ): Promise<T> {
    const fail = { ok: false, error: 'Not connected to server' } as unknown as T;
    const send = () => new Promise<T>((resolve) => {
      emit((err, res) => {
        if (!err && res) {
          if (res.ok) onOk(res);
          resolve(res);
          return;
        }
        const missed = this.socket.connected
          ? { ok: false, error: 'Server did not answer' } as unknown as T
          : fail;
        resolve(missed);
      });
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const ready = await this.waitUntilConnected(4000);
      if (!ready || !this.socket.connected) continue;
      const res = await send();
      if (res.ok || this.socket.connected) return res;
    }
    return fail;
  }

  private waitUntilConnected(timeoutMs: number): Promise<boolean> {
    if (this.socket.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.socket.off('connect', onConnect);
        resolve(ok);
      };
      const onConnect = () => finish(true);
      const timer = setTimeout(() => finish(this.socket.connected), timeoutMs);
      this.socket.on('connect', onConnect);
    });
  }

  leaveRoom(): void {
    this.tuningWanted = false;
    this.unackedApply = null;
    this.clearBalanceRetry(true);
    this.socket.emit('leaveRoom');
    this.playerId = null;
    this.roomId = null;
  }

  setReady(ready: boolean): void {
    this.socket.emit('setReady', ready);
  }

  setMode(mode: GameMode): void {
    this.socket.emit('setMode', mode);
  }

  setPreset(presetSlug: Difficulty): void {
    this.socket.emit('setPreset', presetSlug);
  }

  setMap(mapId: MapId): void {
    this.socket.emit('setMap', mapId);
  }

  startGame(): Promise<StartGameResponse> {
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve({ ok: false, error: 'Not connected to server' });
        return;
      }
      this.socket.emit('startGame', (res: StartGameResponse) => resolve(res ?? { ok: false, error: 'No response from server' }));
    });
  }

  returnToLobby(): Promise<{ ok: boolean; error?: string; lobby?: LobbyState }> {
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve({ ok: false, error: 'Not connected to server' });
        return;
      }
      this.socket.emit('returnToLobby', (res) => resolve(res ?? { ok: false, error: 'No response from server' }));
    });
  }

  /** One input snapshot. Pace at ~25 Hz — the server keeps the latest only. */
  sendInput(input: PlayerInput): void {
    if (!this.socket.connected) return;
    this.socket.emit('input', input);
  }

  setBalanceTuning(open: boolean): void {
    this.tuningWanted = open;
    if (this.socket.connected) this.socket.emit('balanceTuning', open);
  }

  applyBalance(data: BalanceApplyPayload): Promise<{ ok: boolean; error?: string; soft?: boolean }> {
    return new Promise((resolve) => {
      this.unackedApply = data;
      if (!this.socket.connected) {
        this.queueBalanceRetry(data, resolve);
        return;
      }
      this.emitApply(data, resolve, true);
    });
  }

  private emitApply(
    data: BalanceApplyPayload,
    resolve: (res: { ok: boolean; error?: string; soft?: boolean }) => void,
    allowRetry: boolean,
  ): void {
    if (!this.socket.connected) {
      if (allowRetry) this.queueBalanceRetry(data, resolve);
      else resolve({ ok: false, soft: true, error: BALANCE_RETRY_NOTE });
      return;
    }
    this.socket.timeout(4000).emit('applyBalance', data, (err, res) => {
      if (!err) {
        if (res?.ok && this.unackedApply === data) this.unackedApply = null;
        resolve(res ?? { ok: false, error: 'No response from server' });
        return;
      }
      if (allowRetry && !this.socket.connected && !this.closing) {
        this.queueBalanceRetry(data, resolve);
        return;
      }
      resolve(this.socket.connected
        ? { ok: false, error: 'Server did not answer' }
        : { ok: false, soft: true, error: BALANCE_RETRY_NOTE });
    });
  }

  /** Keep only the latest payload. It is sent once after resumeSession succeeds. */
  private queueBalanceRetry(
    data: BalanceApplyPayload,
    resolve: (res: { ok: boolean; error?: string; soft?: boolean }) => void,
  ): void {
    if (this.closing) {
      resolve({ ok: false, soft: true, error: BALANCE_RETRY_NOTE });
      return;
    }
    this.clearBalanceRetry(true);
    // Loud Apply may say it will retry. Quiet slider ticks must not stick that line on screen.
    if (!data.quiet) this.onApplyWait?.(BALANCE_RETRY_NOTE);
    const timer = setTimeout(() => {
      if (this.balanceRetry?.resolve !== resolve) return;
      this.balanceRetry = null;
      resolve({ ok: false, soft: true, error: BALANCE_RETRY_NOTE });
    }, 8000);
    this.balanceRetry = { data, resolve, timer };
  }

  private flushBalanceAfterResume(): void {
    const pending = this.balanceRetry;
    const data = pending?.data ?? this.unackedApply;
    // Resume succeeded. Drop soft-wait copy even when there is nothing left to send.
    this.onApplyWait?.('Live in this room.');
    if (!data) return;
    if (pending) {
      clearTimeout(pending.timer);
      this.balanceRetry = null;
      this.emitApply(pending.data, pending.resolve, false);
      return;
    }
    if (!this.socket.connected) return;
    this.socket.timeout(4000).emit('applyBalance', data, (err, res) => {
      if (!err && res?.ok) {
        if (this.unackedApply === data) this.unackedApply = null;
        this.onApplyWait?.('Live in this room.');
        return;
      }
      if (!this.socket.connected) return;
      this.onApplyWait?.(res?.error ?? 'Apply failed');
    });
  }

  private failBalanceRetry(): void {
    const pending = this.balanceRetry;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.balanceRetry = null;
    pending.resolve({ ok: false, error: 'Lost — leave and rejoin the room.' });
  }

  private clearBalanceRetry(settleSoft: boolean): void {
    const pending = this.balanceRetry;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.balanceRetry = null;
    if (settleSoft) pending.resolve({ ok: false, soft: true, error: BALANCE_RETRY_NOTE });
  }

  disconnect(): void {
    this.closing = true;
    this.tuningWanted = false;
    this.unackedApply = null;
    this.clearBalanceRetry(true);
    this.stopRtt();
    this.socket.disconnect();
  }
}
