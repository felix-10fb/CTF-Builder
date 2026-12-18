import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { config } from '../config.js';
import { DatabaseClient } from '../db/client.js';
import { AuthTokenPayload, verifyAuthToken } from '../lib/auth.js';
import type { ScoreboardPayload } from '../cache/leaderboard.js';

export interface ScoreboardUpdateEvent {
  eventId: string;
  scoreboard: ScoreboardPayload;
  latestSolve?: {
    challengeId: string;
    challengeTitle: string;
    teamId: string;
    teamName: string;
    suitColor: string;
    solverUserId: string;
    solverUsername: string;
    pointsAwarded: number;
    isFirstBlood: boolean;
    createdAt: string;
  };
}

export function createSocketServer(httpServer: HttpServer, db: DatabaseClient): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.corsOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
    if (token) {
      try {
        (socket.data as { user?: AuthTokenPayload }).user = verifyAuthToken(token);
      } catch {
        // Anonymous viewers can still subscribe to published public scoreboards
      }
    }
    next();
  });

  io.on('connection', (socket) => {
    socket.on('join_event', async (rawEventId: unknown) => {
      if (typeof rawEventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(rawEventId)) {
        return;
      }
      const user = (socket.data as { user?: AuthTokenPayload }).user;
      const res = await db.query<{ id: string; is_published: boolean }>(
        'SELECT id, is_published FROM events WHERE id = $1',
        [rawEventId],
      );
      const evt = res.rows[0];
      if (!evt) return;
      if (!evt.is_published && user?.role !== 'admin') return;

      await socket.join(`event:${rawEventId}`);
      socket.emit('joined_event', { eventId: rawEventId });
    });

    socket.on('leave_event', async (rawEventId: unknown) => {
      if (typeof rawEventId !== 'string') return;
      await socket.leave(`event:${rawEventId}`);
    });
  });

  return io;
}

export function emitScoreboardUpdate(
  io: SocketIOServer | null | undefined,
  eventId: string,
  payload: ScoreboardUpdateEvent,
): void {
  if (!io) return;
  io.to(`event:${eventId}`).emit('UPDATE_SCOREBOARD', payload);
}
