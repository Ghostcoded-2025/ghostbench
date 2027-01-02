import cors from 'cors';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import {
  normalizePresetConfig,
  type ClientToServerEvents,
  type MapId,
  type ServerToClientEvents,
} from '@clonewars/shared';
import { RoomManager } from './RoomManager.js';
import { activeGames, endGame, getGame, startGame } from './game/GameRoom.js';
import { getPreset, refreshPresets } from './presets.js';

const PORT = parseInt(process.env.PORT || '3001', 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

const app = express();
app.use(cors({ origin: CORS_ORIGIN === '*' ? true : CORS_ORIGIN }));
app.get('/health', (_req, res) => res.json({ ok: true }));

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: CORS_ORIGIN === '*' ? true : CORS_ORIGIN },
  perMessageDeflate: false,
  // Preset applies are larger than a game tick. Not a substitute for client debounce.
  maxHttpBufferSize: 2e6,
  pingInterval: 10_000,
  pingTimeout: 20_000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 15_000,
    skipMiddlewares: true,
  },
});

const roomManager = new RoomManager();
const socketToPlayer = new Map<string, { playerId: string; roomId: string }>();
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Covers a pingTimeout-class drop so a new socket id can remap before leaveRoom. */
const DISCONNECT_GRACE_MS = 30_000;

function cancelDisconnect(socketId: string): void {
  const timer = disconnectTimers.get(socketId);
  if (timer) clearTimeout(timer);
  disconnectTimers.delete(socketId);
}

function scheduleDisconnect(socketId: string): void {
  if (disconnectTimers.has(socketId)) return;
  const timer = setTimeout(() => {
    disconnectTimers.delete(socketId);
    handleDisconnect(socketId);
  }, DISCONNECT_GRACE_MS);
  disconnectTimers.set(socketId, timer);
}

function uid(): string {
  return `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function broadcastLobby(roomId: string): void {
  const room = roomManager.getRoom(roomId);
  if (!room) return;
  io.to(roomId).emit('lobbyUpdate', roomManager.toLobbyState(room));
}

io.on('connection', (socket) => {
  if (socket.recovered) cancelDisconnect(socket.id);

  socket.on('netPing', (cb) => {
    if (typeof cb === 'function') cb();
  });

  socket.on('resumeSession', (data, cb) => {
    const respond = (res: { ok: boolean; lobby?: ReturnType<RoomManager['toLobbyState']> }) => {
      if (typeof cb === 'function') cb(res);
    };
    const room = data?.roomId ? roomManager.getRoom(data.roomId) : undefined;
    const player = data?.playerId && room ? room.players.get(data.playerId) : undefined;
    if (!room || !player) {
      respond({ ok: false });
      return;
    }

    const previousId = player.socketId;
    if (previousId !== socket.id) {
      cancelDisconnect(previousId);
      socketToPlayer.delete(previousId);
      io.sockets.sockets.get(previousId)?.leave(room.id);
    } else {
      cancelDisconnect(socket.id);
    }

    player.socketId = socket.id;
    socketToPlayer.set(socket.id, { playerId: player.id, roomId: room.id });
    socket.join(room.id);
    respond({ ok: true, lobby: roomManager.toLobbyState(room) });
  });

  socket.on('createRoom', (data, cb) => {
    const playerId = uid();
    const room = roomManager.createRoom({
      hostId: playerId,
      hostName: data.name.slice(0, 16) || 'Host',
      socketId: socket.id,
      mode: data.mode,
      difficulty: data.difficulty,
      mapId: data.mapId,
    });

    socket.join(room.id);
    socketToPlayer.set(socket.id, { playerId, roomId: room.id });

    cb({
      ok: true,
      lobby: roomManager.toLobbyState(room),
      playerId,
    });
    socket.emit('joined', { playerId, roomId: room.id });
    broadcastLobby(room.id);
  });

  socket.on('joinRoom', (data, cb) => {
    const room = roomManager.getRoomByCode(data.code);
    if (!room) {
      cb({ ok: false, error: 'Room not found' });
      return;
    }
    if (room.players.size >= 4) {
      cb({ ok: false, error: 'Room is full' });
      return;
    }

    const playerId = uid();
    const joined = roomManager.joinRoom(room, {
      id: playerId,
      name: data.name.slice(0, 16) || 'Player',
      ready: false,
      isHost: false,
      socketId: socket.id,
    });

    if (!joined) {
      cb({ ok: false, error: 'Cannot join room' });
      return;
    }

    socket.join(room.id);
    socketToPlayer.set(socket.id, { playerId, roomId: room.id });

    cb({
      ok: true,
      lobby: roomManager.toLobbyState(room),
      playerId,
    });
    socket.emit('joined', { playerId, roomId: room.id });
    broadcastLobby(room.id);
  });

  socket.on('leaveRoom', () => {
    cancelDisconnect(socket.id);
    handleDisconnect(socket.id);
  });

  socket.on('setReady', (ready) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.get(ctx.playerId);
    if (!player) return;
    player.ready = ready;
    broadcastLobby(room.id);
  });

  socket.on('setMode', (mode) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) return;
    room.mode = mode;
    broadcastLobby(room.id);
  });

  socket.on('setDifficulty', (difficulty) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) return;
    const preset = getPreset(difficulty);
    room.difficulty = preset.slug;
    room.mode = preset.mode;
    room.balanceConfig = undefined;
    room.balanceName = undefined;
    room.balanceSlug = undefined;
    broadcastLobby(room.id);
  });

  socket.on('setPreset', (presetSlug) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) return;
    const preset = getPreset(presetSlug);
    room.difficulty = preset.slug;
    room.mode = preset.mode;
    room.balanceConfig = undefined;
    room.balanceName = undefined;
    room.balanceSlug = undefined;
    broadcastLobby(room.id);
  });

  socket.on('setMap', (mapId) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) return;
    room.mapId = mapId as MapId;
    broadcastLobby(room.id);
  });

  socket.on('startGame', async (cb) => {
    const respond = (res: { ok: boolean; error?: string }) => {
      if (typeof cb === 'function') cb(res);
      if (!res.ok && res.error) socket.emit('error', res.error);
    };

    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) {
      respond({ ok: false, error: 'Not in a room — leave and rejoin' });
      return;
    }
    const room = roomManager.getRoom(ctx.roomId);
    if (!room) {
      respond({ ok: false, error: 'Room not found — leave and rejoin' });
      return;
    }
    if (room.status !== 'lobby') {
      respond({ ok: false, error: 'Game already started' });
      return;
    }
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) {
      respond({ ok: false, error: 'Only the host can start the game' });
      return;
    }
    if (!roomManager.canStart(room)) {
      respond({ ok: false, error: 'All players must be ready (minimum 2 players)' });
      return;
    }

    try {
      await refreshPresets();
      startGame(io, room);
      broadcastLobby(room.id);
      respond({ ok: true });
    } catch (error) {
      room.status = 'lobby';
      endGame(room.id);
      const message = error instanceof Error ? error.message : 'Failed to start game';
      console.error('startGame failed:', error);
      respond({ ok: false, error: message });
      broadcastLobby(room.id);
    }
  });

  socket.on('returnToLobby', (cb) => {
    const respond = (res: { ok: boolean; error?: string; lobby?: ReturnType<RoomManager['toLobbyState']> }) => {
      if (typeof cb === 'function') cb(res);
      if (!res.ok && res.error) socket.emit('error', res.error);
    };

    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) {
      respond({ ok: false, error: 'Not in a room' });
      return;
    }
    const room = roomManager.getRoom(ctx.roomId);
    if (!room) {
      respond({ ok: false, error: 'Room not found' });
      return;
    }

    endGame(room.id);
    roomManager.returnToLobby(room);
    const lobby = roomManager.toLobbyState(room);
    broadcastLobby(room.id);
    respond({ ok: true, lobby });
  });

  socket.on('input', (input) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const game = getGame(ctx.roomId);
    if (!game) return;
    game.handleInput(ctx.playerId, input);
  });

  socket.on('balanceTuning', (open) => {
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) return;
    const room = roomManager.getRoom(ctx.roomId);
    if (!room) return;
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) return;
    room.hostTuning = !!open;
    io.to(room.id).emit('balanceHostTuning', room.hostTuning);
    broadcastLobby(room.id);
  });

  socket.on('applyBalance', (data, cb) => {
    const respond = (res: { ok: boolean; error?: string }) => {
      if (typeof cb === 'function') cb(res);
    };
    const ctx = socketToPlayer.get(socket.id);
    if (!ctx) {
      respond({ ok: false, error: 'Not in a room' });
      return;
    }
    const room = roomManager.getRoom(ctx.roomId);
    if (!room) {
      respond({ ok: false, error: 'Room not found' });
      return;
    }
    const player = room.players.get(ctx.playerId);
    if (!player?.isHost) {
      respond({ ok: false, error: 'Only the host can apply balance' });
      return;
    }
    const mode = data?.mode === 'ffa' ? 'ffa' : 'coop';
    const config = normalizePresetConfig(data?.config, mode);
    if (!Number.isFinite(config.droidHealth) || config.droidHealth <= 0) {
      respond({ ok: false, error: 'Invalid balance config' });
      return;
    }

    const playing = room.status === 'playing';
    const modeApplied = !playing || mode === room.mode;
    room.balanceConfig = config;
    room.balanceName = (data.name || 'Balance').slice(0, 48);
    room.balanceSlug = (data.slug || room.difficulty).slice(0, 64);
    if (!playing) {
      room.mode = mode;
      room.difficulty = room.balanceSlug;
    }
    const game = getGame(room.id);
    if (game) game.applyPresetConfig(config);

    // Quiet ticks already live on the host draft. Echoing the full preset
    // congests the socket and drops the transport.
    if (data?.quiet) {
      respond({ ok: true });
      return;
    }

    const note = modeApplied
      ? `Balance applied · ${room.balanceName}`
      : `Stats applied · ${room.balanceName}. Mode change waits for the next match.`;
    io.to(room.id).emit('balanceApplied', {
      slug: room.balanceSlug,
      name: room.balanceName,
      mode: room.mode,
      config,
      modeApplied,
      note,
    });
    broadcastLobby(room.id);
    respond({ ok: true });
  });

  socket.on('disconnect', (reason) => {
    if (reason === 'client namespace disconnect') {
      cancelDisconnect(socket.id);
      handleDisconnect(socket.id);
      return;
    }
    // Keep hostTuning and the lobby until grace expires or resume remaps.
    scheduleDisconnect(socket.id);
  });
});

function handleDisconnect(socketId: string): void {
  cancelDisconnect(socketId);
  const ctx = socketToPlayer.get(socketId);
  if (!ctx) return;

  const existing = roomManager.getRoom(ctx.roomId);
  const player = existing?.players.get(ctx.playerId);
  if (existing && player?.isHost && existing.hostTuning) {
    existing.hostTuning = false;
    io.to(existing.id).emit('balanceHostTuning', false);
  }

  const room = roomManager.leaveRoom(ctx.roomId, ctx.playerId);
  socketToPlayer.delete(socketId);

  if (!room) {
    endGame(ctx.roomId);
    return;
  }

  broadcastLobby(room.id);
}

httpServer.listen(PORT, () => {
  console.log(`Clone Wars server listening on :${PORT}`);
  void refreshPresets();
});
