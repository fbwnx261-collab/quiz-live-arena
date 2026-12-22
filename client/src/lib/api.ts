import type {
  CreateRoomRequest,
  CreateRoomResponse,
  ImportQuestionsResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  Question,
  QuestionInput,
  QuestionSet,
  RoomPublicInfoResponse,
} from '@shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const { headers, ...rest } = init ?? {};
  const response = await fetch(url, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `リクエストに失敗しました (HTTP ${response.status})`);
  }

  return payload as T;
}

export async function downloadProtectedFile(
  url: string,
  filename: string,
  hostToken?: string
): Promise<void> {
  const response = await fetch(url, {
    headers: hostToken ? { 'x-host-token': hostToken } : undefined,
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || `ダウンロードに失敗しました (HTTP ${response.status})`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

// ============================================================================
// 画像アップロード
// ============================================================================

export async function uploadQuestionImageApi(file: File): Promise<{ imageUrl: string }> {
  const formData = new FormData();
  formData.append('image', file);

  const response = await fetch('/api/uploads/image', {
    method: 'POST',
    body: formData,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || '画像のアップロードに失敗しました。');
  }
  return payload as { imageUrl: string };
}

// ============================================================================
// ルーム & 問題 CRUD
// ============================================================================

export function createRoomApi(body: CreateRoomRequest): Promise<CreateRoomResponse> {
  return requestJson<CreateRoomResponse>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getRoomPublicInfoApi(roomId: string): Promise<RoomPublicInfoResponse> {
  return requestJson<RoomPublicInfoResponse>(`/api/rooms/${encodeURIComponent(roomId.toUpperCase())}`);
}

export function joinRoomApi(roomId: string, body: JoinRoomRequest): Promise<JoinRoomResponse> {
  return requestJson<JoinRoomResponse>(`/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/join`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createQuestionApi(
  roomId: string,
  hostToken: string,
  input: QuestionInput
): Promise<{ question: Question }> {
  return requestJson<{ question: Question }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/questions`,
    {
      method: 'POST',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify(input),
    }
  );
}

export function updateQuestionApi(
  roomId: string,
  questionId: string,
  hostToken: string,
  input: QuestionInput
): Promise<{ question: Question }> {
  return requestJson<{ question: Question }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'PUT',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify(input),
    }
  );
}

export function deleteQuestionApi(
  roomId: string,
  questionId: string,
  hostToken: string
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'DELETE',
      headers: { 'x-host-token': hostToken },
    }
  );
}

export function reorderQuestionsApi(
  roomId: string,
  hostToken: string,
  questionIds: string[]
): Promise<{ questions: Question[] }> {
  return requestJson<{ questions: Question[] }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/questions/reorder`,
    {
      method: 'PUT',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify({ questionIds }),
    }
  );
}

// ============================================================================
// 問題セット管理・インポート／エクスポート
// ============================================================================

export function fetchQuestionSetsApi(): Promise<{ questionSets: QuestionSet[] }> {
  return requestJson<{ questionSets: QuestionSet[] }>('/api/question-sets');
}

export function fetchQuestionSetDetailApi(
  setId: string
): Promise<{ questionSet: QuestionSet; questions: Question[] }> {
  return requestJson<{ questionSet: QuestionSet; questions: Question[] }>(
    `/api/question-sets/${encodeURIComponent(setId)}`
  );
}

export function createQuestionSetApi(body: {
  title: string;
  description?: string;
}): Promise<{ questionSet: QuestionSet }> {
  return requestJson<{ questionSet: QuestionSet }>('/api/question-sets', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function duplicateQuestionSetApi(setId: string): Promise<{ questionSet: QuestionSet }> {
  return requestJson<{ questionSet: QuestionSet }>(
    `/api/question-sets/${encodeURIComponent(setId)}/duplicate`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export function deleteQuestionSetApi(setId: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/question-sets/${encodeURIComponent(setId)}`, {
    method: 'DELETE',
  });
}

export function importIntoQuestionSetApi(
  setId: string,
  body:
    | { format: 'json'; jsonPayload: unknown; mode: 'replace' | 'append' }
    | { format: 'csv'; csvText: string; mode: 'replace' | 'append' }
): Promise<ImportQuestionsResponse> {
  return requestJson<ImportQuestionsResponse>(
    `/api/question-sets/${encodeURIComponent(setId)}/import`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );
}

export function saveRoomAsQuestionSetApi(
  roomId: string,
  hostToken: string,
  body: { title: string; description?: string }
): Promise<{ questionSet: QuestionSet }> {
  return requestJson<{ questionSet: QuestionSet }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/save-as-question-set`,
    {
      method: 'POST',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify(body),
    }
  );
}

export function loadQuestionSetIntoRoomApi(
  roomId: string,
  hostToken: string,
  body: { questionSetId: string; mode: 'replace' | 'append' }
): Promise<{ questions: Question[] }> {
  return requestJson<{ questions: Question[] }>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/load-question-set`,
    {
      method: 'POST',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify(body),
    }
  );
}

export function importRoomQuestionsApi(
  roomId: string,
  hostToken: string,
  body:
    | { format: 'json'; jsonPayload: unknown; mode: 'replace' | 'append' }
    | { format: 'csv'; csvText: string; mode: 'replace' | 'append' }
): Promise<ImportQuestionsResponse> {
  return requestJson<ImportQuestionsResponse>(
    `/api/rooms/${encodeURIComponent(roomId.toUpperCase())}/import/questions`,
    {
      method: 'POST',
      headers: { 'x-host-token': hostToken },
      body: JSON.stringify(body),
    }
  );
}
