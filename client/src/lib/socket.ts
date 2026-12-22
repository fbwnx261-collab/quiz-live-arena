import { io, Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/types';

export type QuizClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createQuizSocket(): QuizClientSocket {
  return io({
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
    transports: ['websocket', 'polling'],
  });
}
