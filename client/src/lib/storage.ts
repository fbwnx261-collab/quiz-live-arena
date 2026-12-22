import type { StoredParticipantSession } from '@shared/types';

const HOST_TOKEN_PREFIX = 'quiz_live_host_token:';
const PARTICIPANT_SESSION_PREFIX = 'quiz_live_participant_session:';
const LEGACY_SESSION_TOKEN_PREFIX = 'quiz_live_session_token:';
const DISPLAY_NAME_KEY = 'quiz_live_last_display_name';

function normalizeRoomId(roomId: string): string {
  return roomId.trim().toUpperCase();
}

export function saveHostToken(roomId: string, hostToken: string): void {
  localStorage.setItem(`${HOST_TOKEN_PREFIX}${normalizeRoomId(roomId)}`, hostToken);
}

export function loadHostToken(roomId: string): string | null {
  return localStorage.getItem(`${HOST_TOKEN_PREFIX}${normalizeRoomId(roomId)}`);
}

export function clearHostToken(roomId: string): void {
  localStorage.removeItem(`${HOST_TOKEN_PREFIX}${normalizeRoomId(roomId)}`);
}

/**
 * 回答者セッション情報を { roomId, participantId, sessionToken, nickname } 形式で localStorage へ保存
 */
export function saveParticipantSession(session: StoredParticipantSession): void {
  const normalized: StoredParticipantSession = {
    ...session,
    roomId: normalizeRoomId(session.roomId),
  };
  localStorage.setItem(
    `${PARTICIPANT_SESSION_PREFIX}${normalized.roomId}`,
    JSON.stringify(normalized)
  );
  saveLastDisplayName(normalized.nickname);
}

export function loadParticipantSession(roomId: string): StoredParticipantSession | null {
  const normalizedRoomId = normalizeRoomId(roomId);
  const raw = localStorage.getItem(`${PARTICIPANT_SESSION_PREFIX}${normalizedRoomId}`);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<StoredParticipantSession>;
      if (parsed.sessionToken && parsed.roomId) {
        return {
          roomId: normalizeRoomId(parsed.roomId),
          participantId: parsed.participantId ?? '',
          sessionToken: parsed.sessionToken,
          nickname: parsed.nickname ?? '',
        };
      }
    } catch {
      // 破損データは無視
    }
  }

  // ステップ0の旧キーからのフォールバック互換
  const legacyToken = localStorage.getItem(`${LEGACY_SESSION_TOKEN_PREFIX}${normalizedRoomId}`);
  if (legacyToken) {
    return {
      roomId: normalizedRoomId,
      participantId: '',
      sessionToken: legacyToken,
      nickname: loadLastDisplayName(),
    };
  }

  return null;
}

export function clearParticipantSession(roomId: string): void {
  const normalizedRoomId = normalizeRoomId(roomId);
  localStorage.removeItem(`${PARTICIPANT_SESSION_PREFIX}${normalizedRoomId}`);
  localStorage.removeItem(`${LEGACY_SESSION_TOKEN_PREFIX}${normalizedRoomId}`);
}

export function saveLastDisplayName(name: string): void {
  localStorage.setItem(DISPLAY_NAME_KEY, name);
}

export function loadLastDisplayName(): string {
  return localStorage.getItem(DISPLAY_NAME_KEY) ?? '';
}
