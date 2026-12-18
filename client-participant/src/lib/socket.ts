import { io, Socket } from 'socket.io-client';
import { API_BASE_URL, getStoredToken } from './api';
import type { ScoreboardPayload } from './types';

export interface SocketScoreboardUpdate {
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

export function connectEventSocket(
  eventId: string,
  onUpdate: (payload: SocketScoreboardUpdate) => void,
): () => void {
  const token = getStoredToken();
  const socket: Socket = io(API_BASE_URL || '/', {
    auth: token ? { token } : undefined,
    transports: ['websocket', 'polling'],
  });

  socket.on('connect', () => {
    socket.emit('join_event', eventId);
  });

  socket.on('UPDATE_SCOREBOARD', (payload: SocketScoreboardUpdate) => {
    if (payload.eventId === eventId) {
      onUpdate(payload);
    }
  });

  return () => {
    socket.emit('leave_event', eventId);
    socket.disconnect();
  };
}
