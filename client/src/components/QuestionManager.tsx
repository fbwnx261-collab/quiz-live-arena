import { DragEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Play,
  Plus,
  Save,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type {
  Question,
  QuestionChoice,
  QuestionInput,
  QuestionSet,
  QuestionType,
} from '@shared/types';
import {
  createQuestionApi,
  deleteQuestionApi,
  downloadProtectedFile,
  fetchQuestionSetsApi,
  importRoomQuestionsApi,
  loadQuestionSetIntoRoomApi,
  reorderQuestionsApi,
  saveRoomAsQuestionSetApi,
  updateQuestionApi,
  uploadQuestionImageApi,
} from '@/lib/api';

const CHOICE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

const TIME_LIMIT_PRESETS = [
  { label: '15秒', value: 15 },
  { label: '30秒', value: 30 },
  { label: '45秒', value: 45 },
  { label: '60秒', value: 60 },
  { label: '90秒', value: 90 },
  { label: '無制限', value: 0 },
];

function createDefaultChoices(): QuestionChoice[] {
  return [
    { id: 'choice_1', label: 'A', text: '' },
    { id: 'choice_2', label: 'B', text: '' },
    { id: 'choice_3', label: 'C', text: '' },
    { id: 'choice_4', label: 'D', text: '' },
  ];
}

interface QuestionManagerProps {
  roomId: string;
  hostToken: string;
  questions: Question[];
  currentQuestionId: string | null;
  onSelectAndStart: (questionId: string, startImmediately: boolean) => Promise<void>;
}

export function QuestionManager({
  roomId,
  hostToken,
  questions,
  currentQuestionId,
  onSelectAndStart,
}: QuestionManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(questions.length === 0);

  // 問題作成・編集フォーム状態
  const [type, setType] = useState<QuestionType>('FREE_TEXT');
  const [prompt, setPrompt] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [acceptedRaw, setAcceptedRaw] = useState('');
  const [choices, setChoices] = useState<QuestionChoice[]>(createDefaultChoices);
  const [correctChoiceId, setCorrectChoiceId] = useState('choice_1');
  const [timeLimitSec, setTimeLimitSec] = useState<number>(30);
  const [explanation, setExplanation] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // 問題セット保存・読込・インポート／エクスポート状態
  const [toolPanel, setToolPanel] = useState<'none' | 'save' | 'load' | 'import'>('none');
  const [savedSets, setSavedSets] = useState<QuestionSet[]>([]);
  const [saveSetTitle, setSaveSetTitle] = useState('');
  const [loadMode, setLoadMode] = useState<'replace' | 'append'>('replace');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [toolMessage, setToolMessage] = useState<string | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (toolPanel === 'load') {
      fetchQuestionSetsApi()
        .then((res) => setSavedSets(res.questionSets))
        .catch(() => {
          // ignore
        });
    }
  }, [toolPanel]);

  function resetForm() {
    setEditingId(null);
    setType('FREE_TEXT');
    setPrompt('');
    setImageUrl('');
    setCorrectAnswer('');
    setAcceptedRaw('');
    setChoices(createDefaultChoices());
    setCorrectChoiceId('choice_1');
    setTimeLimitSec(30);
    setExplanation('');
    setFormError(null);
  }

  function openNewForm() {
    resetForm();
    setFormOpen(true);
  }

  function openEditForm(q: Question) {
    setEditingId(q.id);
    setType(q.type);
    setPrompt(q.prompt);
    setImageUrl(q.imageUrl ?? '');
    setTimeLimitSec(q.timeLimitSec);
    setExplanation(q.explanation);
    setFormError(null);

    if (q.type === 'MULTIPLE_CHOICE') {
      const loadedChoices = q.choices.length >= 2 ? q.choices : createDefaultChoices();
      setChoices(loadedChoices);
      setCorrectChoiceId(q.correctAnswer || loadedChoices[0].id);
      setCorrectAnswer('');
      setAcceptedRaw('');
    } else {
      setCorrectAnswer(q.correctAnswer);
      setAcceptedRaw(q.acceptedAnswers.join(', '));
      setChoices(createDefaultChoices());
      setCorrectChoiceId('choice_1');
    }
    setFormOpen(true);
  }

  async function handleImageFileUpload(file: File) {
    setFormError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormError('対応している画像形式は PNG / JPG / WebP のみです。');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFormError('画像サイズは5MB以内にしてください。');
      return;
    }

    setUploadingImage(true);
    try {
      const res = await uploadQuestionImageApi(file);
      setImageUrl(res.imageUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '画像のアップロードに失敗しました。');
    } finally {
      setUploadingImage(false);
    }
  }

  function handleImageDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDraggingImage(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleImageFileUpload(file);
    }
  }

  function handleAddChoice() {
    if (choices.length >= 6) return;
    const nextIdx = choices.length;
    setChoices((prev) => [
      ...prev,
      {
        id: `choice_${Date.now()}_${nextIdx + 1}`,
        label: CHOICE_LABELS[nextIdx] ?? String(nextIdx + 1),
        text: '',
      },
    ]);
  }

  function handleRemoveChoice(id: string) {
    if (choices.length <= 2) return;
    const next = choices
      .filter((c) => c.id !== id)
      .map((c, idx) => ({ ...c, label: CHOICE_LABELS[idx] ?? String(idx + 1) }));
    setChoices(next);
    if (correctChoiceId === id && next[0]) {
      setCorrectChoiceId(next[0].id);
    }
  }

  function handleChoiceTextChange(id: string, text: string) {
    setChoices((prev) => prev.map((c) => (c.id === id ? { ...c, text } : c)));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      let payload: QuestionInput;

      if (type === 'MULTIPLE_CHOICE') {
        const cleanedChoices = choices
          .map((c, idx) => ({
            ...c,
            label: CHOICE_LABELS[idx] ?? String(idx + 1),
            text: c.text.trim(),
          }))
          .filter((c) => c.text.length > 0);
        if (cleanedChoices.length < 2 || cleanedChoices.length > 6) {
          throw new Error('選択肢は2〜6個入力してください。');
        }
        if (!cleanedChoices.some((c) => c.id === correctChoiceId)) {
          throw new Error('入力済みの選択肢から正解を指定してください。');
        }
        payload = {
          type: 'MULTIPLE_CHOICE',
          prompt: prompt.trim(),
          imageUrl: imageUrl.trim() || null,
          choices: cleanedChoices,
          correctAnswer: correctChoiceId,
          timeLimitSec,
          explanation: explanation.trim(),
        };
      } else {
        const acceptedAnswers = acceptedRaw
          .split(/[,、\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        payload = {
          type: 'FREE_TEXT',
          prompt: prompt.trim(),
          imageUrl: imageUrl.trim() || null,
          correctAnswer: correctAnswer.trim(),
          acceptedAnswers,
          timeLimitSec,
          explanation: explanation.trim(),
        };
      }

      if (editingId) {
        await updateQuestionApi(roomId, editingId, hostToken, payload);
      } else {
        await createQuestionApi(roomId, hostToken, payload);
      }

      resetForm();
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '問題の保存に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(questionId: string) {
    setBusyId(questionId);
    try {
      await deleteQuestionApi(roomId, questionId, hostToken);
      if (editingId === questionId) {
        resetForm();
        setFormOpen(false);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= questions.length) return;
    const ids = questions.map((q) => q.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIndex, 0, moved);
    setBusyId(moved);
    try {
      await reorderQuestionsApi(roomId, hostToken, ids);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveAsQuestionSet(e: FormEvent) {
    e.preventDefault();
    if (!saveSetTitle.trim()) return;
    setToolBusy(true);
    setToolError(null);
    setToolMessage(null);
    try {
      const { questionSet } = await saveRoomAsQuestionSetApi(roomId, hostToken, {
        title: saveSetTitle.trim(),
      });
      setToolMessage(`問題セット「${questionSet.title}」（${questionSet.questionCount}問）を保存しました。`);
      setSaveSetTitle('');
      setToolPanel('none');
    } catch (err) {
      setToolError(err instanceof Error ? err.message : '保存に失敗しました。');
    } finally {
      setToolBusy(false);
    }
  }

  async function handleLoadSet(setId: string, setTitle: string) {
    setToolBusy(true);
    setToolError(null);
    setToolMessage(null);
    try {
      const res = await loadQuestionSetIntoRoomApi(roomId, hostToken, {
        questionSetId: setId,
        mode: loadMode,
      });
      setToolMessage(
        `問題セット「${setTitle}」を読み込みました（現在の問題数：${res.questions.length}問）。`
      );
      setToolPanel('none');
    } catch (err) {
      setToolError(err instanceof Error ? err.message : '読み込みに失敗しました。');
    } finally {
      setToolBusy(false);
    }
  }

  async function handleExport(format: 'json' | 'csv') {
    setToolError(null);
    setToolMessage(null);
    try {
      const url = `/api/rooms/${encodeURIComponent(roomId)}/export/questions.${format}`;
      await downloadProtectedFile(url, `questions_${roomId}.${format}`, hostToken);
      setToolMessage(`${format.toUpperCase()}ファイルをダウンロードしました。`);
    } catch (err) {
      setToolError(err instanceof Error ? err.message : 'エクスポートに失敗しました。');
    }
  }

  async function handleImportFile(file: File) {
    setToolBusy(true);
    setToolError(null);
    setToolMessage(null);
    try {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.csv')) {
        const res = await importRoomQuestionsApi(roomId, hostToken, {
          format: 'csv',
          csvText: text,
          mode: importMode,
        });
        setToolMessage(`CSVから ${res.importedCount} 問をインポートしました。`);
      } else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error('JSONファイルの構文が正しくありません。');
        }
        const res = await importRoomQuestionsApi(roomId, hostToken, {
          format: 'json',
          jsonPayload: parsed,
          mode: importMode,
        });
        setToolMessage(`JSONから ${res.importedCount} 問をインポートしました（画像も復元済み）。`);
      }
      setToolPanel('none');
    } catch (err) {
      setToolError(err instanceof Error ? err.message : 'インポートに失敗しました。');
    } finally {
      setToolBusy(false);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = '';
      }
    }
  }

  return (
    <div className="space-y-5">
      {/* 上部バー */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">問題リスト管理（{questions.length}問）</h2>
          <p className="text-xs text-slate-400">
            画像付き問題（D&amp;D／URL）・問題セット保存・JSON／CSV入出力に対応しています。
          </p>
        </div>
        {!formOpen && (
          <button type="button" onClick={openNewForm} className="quiz-btn-primary text-sm !py-2.5">
            <Plus className="h-4 w-4" />
            新しい問題を作成
          </button>
        )}
      </div>

      {/* 問題セット保存・読込・インポート／エクスポート ツールバー */}
      <div className="rounded-2xl border border-slate-700/70 bg-stage-950/60 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setToolPanel((p) => (p === 'save' ? 'none' : 'save'))}
            disabled={questions.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
              toolPanel === 'save'
                ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                : 'border-slate-700 bg-stage-900 text-slate-200 hover:border-slate-500'
            }`}
          >
            <Save className="h-3.5 w-3.5 text-sky-400" />
            セットとして保存
          </button>

          <button
            type="button"
            onClick={() => setToolPanel((p) => (p === 'load' ? 'none' : 'load'))}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
              toolPanel === 'load'
                ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                : 'border-slate-700 bg-stage-900 text-slate-200 hover:border-slate-500'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
            保存済みセット読込
          </button>

          <button
            type="button"
            onClick={() => setToolPanel((p) => (p === 'import' ? 'none' : 'import'))}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
              toolPanel === 'import'
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                : 'border-slate-700 bg-stage-900 text-slate-200 hover:border-slate-500'
            }`}
          >
            <Upload className="h-3.5 w-3.5 text-emerald-400" />
            JSON / CSV読込
          </button>

          <button
            type="button"
            disabled={questions.length === 0}
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-amber-300" />
            JSON出力
          </button>

          <button
            type="button"
            disabled={questions.length === 0}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" />
            CSV出力
          </button>
        </div>

        {/* サブパネル：セット保存 */}
        {toolPanel === 'save' && (
          <form onSubmit={handleSaveAsQuestionSet} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={saveSetTitle}
              onChange={(e) => setSaveSetTitle(e.target.value)}
              placeholder="保存する問題セット名（例：新年会クイズ本番セット）"
              className="quiz-input !py-2 text-sm flex-1"
              required
            />
            <button type="submit" disabled={toolBusy} className="quiz-btn-primary text-xs !py-2 whitespace-nowrap">
              {toolBusy ? '保存中...' : 'SQLiteへ保存'}
            </button>
          </form>
        )}

        {/* サブパネル：保存済みセット読込 */}
        {toolPanel === 'load' && (
          <div className="space-y-2.5 pt-2 border-t border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-300">読み込む問題セットを選択：</span>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="loadMode"
                    checked={loadMode === 'replace'}
                    onChange={() => setLoadMode('replace')}
                  />
                  現在の問題を置き換え
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="loadMode"
                    checked={loadMode === 'append'}
                    onChange={() => setLoadMode('append')}
                  />
                  末尾に追加
                </label>
              </div>
            </div>
            {savedSets.length === 0 ? (
              <p className="text-xs text-slate-500">保存済みの問題セットがありません。</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 max-h-52 overflow-y-auto">
                {savedSets.map((set) => (
                  <button
                    key={set.id}
                    type="button"
                    disabled={toolBusy}
                    onClick={() => handleLoadSet(set.id, set.title)}
                    className="rounded-xl border border-slate-700 bg-stage-900 p-3 text-left hover:border-indigo-400 transition"
                  >
                    <p className="truncate text-sm font-bold text-white">{set.title}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {set.questionCount ?? 0}問 • {new Date(set.createdAt).toLocaleDateString('ja-JP')}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* サブパネル：JSON / CSV インポート */}
        {toolPanel === 'import' && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'append'}
                    onChange={() => setImportMode('append')}
                  />
                  末尾に追加
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  現在の問題を置き換え
                </label>
              </div>
              <a
                href="/api/question-sets/sample.csv"
                download="quiz_sample_template.csv"
                className="inline-flex items-center gap-1 font-bold text-sky-300 hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                サンプルCSVテンプレート
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".json,.csv,application/json,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportFile(f);
                }}
                className="block text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-xs file:font-extrabold file:text-stage-950 hover:file:bg-emerald-400"
              />
              {toolBusy && <span className="text-xs text-sky-300">読み込み中...</span>}
            </div>
          </div>
        )}

        {toolMessage && (
          <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
            {toolMessage}
          </p>
        )}
        {toolError && (
          <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200">
            {toolError}
          </p>
        )}
      </div>

      {/* 作成・編集フォーム */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-sky-500/40 bg-stage-950/80 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-sky-300">
              {editingId ? '問題を編集' : '新しい問題を作成'}
            </h3>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormOpen(false);
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 問題タイプ切替 */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setType('FREE_TEXT')}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold transition ${
                type === 'FREE_TEXT'
                  ? 'border-sky-400 bg-sky-500/20 text-white'
                  : 'border-slate-700 bg-stage-900 text-slate-400 hover:border-slate-500'
              }`}
            >
              <Type className="h-4 w-4" />
              記述式（FREE_TEXT）
            </button>
            <button
              type="button"
              onClick={() => setType('MULTIPLE_CHOICE')}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold transition ${
                type === 'MULTIPLE_CHOICE'
                  ? 'border-amber-400 bg-amber-500/20 text-white'
                  : 'border-slate-700 bg-stage-900 text-slate-400 hover:border-slate-500'
              }`}
            >
              <ListChecks className="h-4 w-4" />
              選択式（MULTIPLE_CHOICE）
            </button>
          </div>

          {/* 問題文 */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-300">問題文 *</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={2}
              placeholder="例：この写真の世界遺産はどこでしょう？"
              className="quiz-input resize-none"
              required
            />
          </div>

          {/* 画像設定欄（ドラッグ＆ドロップアップロード + 外部URL指定） */}
          <div className="space-y-2.5 rounded-xl border border-slate-700/80 bg-stage-900/60 p-4">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <ImageIcon className="h-4 w-4 text-sky-400" />
              問題画像（任意・PNG / JPG / WebP・上限5MB）
            </label>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingImage(true);
              }}
              onDragLeave={() => setIsDraggingImage(false)}
              onDrop={handleImageDrop}
              onClick={() => imageFileInputRef.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed p-4 text-center transition ${
                isDraggingImage
                  ? 'border-sky-400 bg-sky-500/15'
                  : 'border-slate-700 hover:border-slate-500 bg-stage-950/60'
              }`}
            >
              <input
                ref={imageFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImageFileUpload(file);
                  e.target.value = '';
                }}
              />
              <Upload className="mx-auto h-5 w-5 text-sky-400 mb-1" />
              <p className="text-xs font-semibold text-slate-200">
                {uploadingImage
                  ? '画像をアップロード中...'
                  : 'ここに画像をドラッグ＆ドロップ、またはクリックして選択'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="または外部画像URLを直接入力（https://...）"
                className="quiz-input !py-2 text-xs flex-1"
              />
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="rounded-lg border border-slate-700 px-2.5 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/15"
                >
                  クリア
                </button>
              )}
            </div>

            {imageUrl && (
              <div className="pt-1 flex justify-center">
                <img
                  src={imageUrl}
                  alt="問題画像プレビュー"
                  className="max-h-40 rounded-xl border border-slate-700 object-contain bg-stage-950"
                />
              </div>
            )}
          </div>

          {/* 制限時間設定 */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              制限時間（0秒で無制限）
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {TIME_LIMIT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setTimeLimitSec(preset.value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    timeLimitSec === preset.value
                      ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                      : 'border-slate-700 bg-stage-900 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <div className="flex items-center gap-1.5 ml-auto">
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={timeLimitSec}
                  onChange={(e) => setTimeLimitSec(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 rounded-lg border border-slate-600 bg-stage-950 px-2.5 py-1.5 text-right text-xs font-bold text-white focus:border-sky-400 focus:outline-none"
                />
                <span className="text-xs text-slate-400">秒</span>
              </div>
            </div>
          </div>

          {/* 記述式設定 */}
          {type === 'FREE_TEXT' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  代表正解テキスト *
                </label>
                <input
                  type="text"
                  value={correctAnswer}
                  onChange={(e) => setCorrectAnswer(e.target.value)}
                  placeholder="例：東京"
                  className="quiz-input"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  別解・表記ゆれ（カンマまたは改行区切り）
                </label>
                <input
                  type="text"
                  value={acceptedRaw}
                  onChange={(e) => setAcceptedRaw(e.target.value)}
                  placeholder="例：東京都, とうきょう, Tokyo"
                  className="quiz-input"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-300">
                  選択肢（2〜6個・正解を選択） *
                </label>
                {choices.length < 6 && (
                  <button
                    type="button"
                    onClick={handleAddChoice}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-stage-800 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-stage-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    選択肢を追加
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {choices.map((choice, idx) => {
                  const isCorrect = correctChoiceId === choice.id;
                  return (
                    <div key={choice.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCorrectChoiceId(choice.id)}
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border font-display font-black transition ${
                          isCorrect
                            ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                            : 'border-slate-700 bg-stage-900 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        {CHOICE_LABELS[idx] ?? idx + 1}
                      </button>
                      <input
                        type="text"
                        value={choice.text}
                        onChange={(e) => handleChoiceTextChange(choice.id, e.target.value)}
                        placeholder={`選択肢 ${CHOICE_LABELS[idx] ?? idx + 1} の内容`}
                        className="quiz-input !py-2.5 flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => setCorrectChoiceId(choice.id)}
                        className={`shrink-0 rounded-lg px-2.5 py-2 text-xs font-bold transition ${
                          isCorrect
                            ? 'bg-emerald-500 text-stage-950'
                            : 'border border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        {isCorrect ? '正解' : '正解にする'}
                      </button>
                      {choices.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveChoice(choice.id)}
                          className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 任意解説 */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-300">解説（任意）</label>
            <input
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="正解発表時に表示する補足メモ"
              className="quiz-input"
            />
          </div>

          {formError && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormOpen(false);
              }}
              className="quiz-btn-secondary text-sm"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={saving || uploadingImage}
              className="quiz-btn-primary text-sm"
            >
              {saving ? '保存中...' : editingId ? '変更を保存' : '問題を追加'}
            </button>
          </div>
        </form>
      )}

      {/* 登録済み問題一覧 */}
      {questions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          まだ問題が登録されていません。上のフォームまたは「保存済みセット読込」「JSON / CSV読込」から追加できます。
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((q, index) => {
            const isCurrent = q.id === currentQuestionId;
            const correctChoice =
              q.type === 'MULTIPLE_CHOICE'
                ? q.choices.find((c) => c.id === q.correctAnswer)
                : null;

            return (
              <div
                key={q.id}
                className={`rounded-2xl border p-4 transition ${
                  isCurrent
                    ? 'border-sky-400 bg-sky-500/10 shadow-glow'
                    : 'border-slate-700/70 bg-stage-950/60'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {q.imageUrl && (
                      <img
                        src={q.imageUrl}
                        alt=""
                        className="h-16 w-16 shrink-0 rounded-xl border border-slate-700 object-cover bg-stage-900"
                      />
                    )}
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-stage-800 px-2 py-0.5 font-display text-xs font-black text-sky-300">
                          Q{index + 1}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            q.type === 'MULTIPLE_CHOICE'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-indigo-500/15 text-indigo-300'
                          }`}
                        >
                          {q.type === 'MULTIPLE_CHOICE' ? '選択式' : '記述式'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-300">
                          <Clock className="h-3 w-3 text-sky-400" />
                          {q.timeLimitSec > 0 ? `${q.timeLimitSec}秒` : '無制限'}
                        </span>
                        {q.imageUrl && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                            <ImageIcon className="h-3 w-3" />
                            画像あり
                          </span>
                        )}
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            選択中
                          </span>
                        )}
                      </div>

                      <p className="text-base font-bold text-white break-words">{q.prompt}</p>

                      <div className="text-xs text-slate-300">
                        <span className="font-semibold text-emerald-300">正解：</span>
                        {q.type === 'MULTIPLE_CHOICE' && correctChoice
                          ? `${correctChoice.label}. ${correctChoice.text}`
                          : q.correctAnswer}
                        {q.type === 'FREE_TEXT' && q.acceptedAnswers.length > 0 && (
                          <span className="ml-2 text-slate-400">
                            （別解: {q.acceptedAnswers.join(' / ')}）
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 操作ボタン群 */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectAndStart(q.id, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-stage-950 hover:bg-emerald-400 transition"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      出題開始
                    </button>
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => onSelectAndStart(q.id, false)}
                        className="rounded-xl border border-slate-600 bg-stage-800 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-stage-700"
                      >
                        選択
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={index === 0 || busyId === q.id}
                      onClick={() => handleMove(index, -1)}
                      className="rounded-lg border border-slate-700 bg-stage-900 p-2 text-slate-300 hover:bg-stage-800 disabled:opacity-30"
                      title="上へ移動"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === questions.length - 1 || busyId === q.id}
                      onClick={() => handleMove(index, 1)}
                      className="rounded-lg border border-slate-700 bg-stage-900 p-2 text-slate-300 hover:bg-stage-800 disabled:opacity-30"
                      title="下へ移動"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(q)}
                      className="rounded-lg border border-slate-700 bg-stage-900 p-2 text-sky-300 hover:bg-stage-800"
                      title="編集"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => handleDelete(q.id)}
                      className="rounded-lg border border-slate-700 bg-stage-900 p-2 text-rose-300 hover:bg-rose-500/15 disabled:opacity-30"
                      title="削除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
