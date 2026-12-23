import { io, Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/types';

export type QuizClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Chromebook・学校/職場/会場Wi-Fiなどのプロキシ・WebSocket制限環境でも確実に接続できるよう、
 * まず HTTPS polling で即接続し、可能であれば自動で WebSocket へアップグレードする設定にする。
 */
export function createQuizSocket(): QuizClientSocket {
  return io({
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
    timeout: 20000,
    transports: ['polling', 'websocket'],
    upgrade: true,
  });
}
