import { FormEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  Copy,
  Crown,
  Download,
  Eye,
  FileSpreadsheet,
  Monitor,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import type { Question, QuestionSet, RoomMode, TeamAnswerMode } from '@shared/types';
import {
  createQuestionSetApi,
  createRoomApi,
  deleteQuestionSetApi,
  duplicateQuestionSetApi,
  fetchQuestionSetDetailApi,
  fetchQuestionSetsApi,
  importIntoQuestionSetApi,
} from '@/lib/api';
import { saveHostToken } from '@/lib/storage';

export function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(
    () => ((location.state as { notice?: string } | null)?.notice ?? null)
  );

  // 新規ルーム作成フォーム
  const [title, setTitle] = useState('リアルタイムクイズ大会');
  const [customRoomCode, setCustomRoomCode] = useState('');
  const [mode, setMode] = useState<RoomMode>('INDIVIDUAL');
  const [teamAnswerMode, setTeamAnswerMode] = useState<TeamAnswerMode>('LEADER_ONLY');
  const [selectedSetId, setSelectedSetId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // ルームコード参加フォーム
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  // 事前問題セット管理
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [newSetTitle, setNewSetTitle] = useState('');
  const [creatingSet, setCreatingSet] = useState(false);
  const [setMessage, setSetMessage] = useState<string | null>(null);
  const [setError, setSetError] = useState<string | null>(null);
  const [previewDetail, setPreviewDetail] = useState<{
    questionSet: QuestionSet;
    questions: Question[];
  } | null>(null);

  async function refreshQuestionSets() {
    try {
      const res = await fetchQuestionSetsApi();
      setQuestionSets(res.questionSets);
    } catch {
      // 初期接続エラーはサイレントに無視
    }
  }

  useEffect(() => {
    void refreshQuestionSets();
  }, []);

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await createRoomApi({
        title: title.trim() || 'リアルタイムクイズ大会',
        mode,
        customRoomCode: customRoomCode.trim() || undefined,
        questionSetId: selectedSetId || null,
        settings: mode === 'TEAM' ? { teamAnswerMode } : undefined,
      });
      saveHostToken(res.room.id, res.hostToken);
      navigate(`/host/${res.room.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'ルームの作成に失敗しました。');
    } finally {
      setCreating(false);
    }
  }

  function handleJoinRoom(e: FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setJoinError('ルームコードを入力してください。');
      return;
    }
    setJoinError(null);
    navigate(`/play/${encodeURIComponent(code)}`);
  }

  function handleOpenMonitor() {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setJoinError('投影するルームコードを入力してください。');
      return;
    }
    setJoinError(null);
    navigate(`/monitor/${encodeURIComponent(code)}`);
  }

  async function handleCreateQuestionSet(e: FormEvent) {
    e.preventDefault();
    if (!newSetTitle.trim()) return;
    setCreatingSet(true);
    setSetError(null);
    setSetMessage(null);
    try {
      const { questionSet } = await createQuestionSetApi({ title: newSetTitle.trim() });
      setQuestionSets((prev) => [questionSet, ...prev]);
      setNewSetTitle('');
      setSetMessage(`問題セット「${questionSet.title}」を作成しました。`);
    } catch (err) {
      setSetError(err instanceof Error ? err.message : '作成に失敗しました。');
    } finally {
      setCreatingSet(false);
    }
  }

  async function handleDuplicateSet(setId: string) {
    setSetError(null);
    setSetMessage(null);
    try {
      const { questionSet } = await duplicateQuestionSetApi(setId);
      setQuestionSets((prev) => [questionSet, ...prev]);
      setSetMessage(`問題セット「${questionSet.title}」を複製しました。`);
    } catch (err) {
      setSetError(err instanceof Error ? err.message : '複製に失敗しました。');
    }
  }

  async function handleDeleteSet(set: QuestionSet) {
    if (!window.confirm(`問題セット「${set.title}」を削除しますか？`)) return;
    setSetError(null);
    setSetMessage(null);
    try {
      await deleteQuestionSetApi(set.id);
      setQuestionSets((prev) => prev.filter((s) => s.id !== set.id));
      if (selectedSetId === set.id) setSelectedSetId('');
      setSetMessage(`問題セット「${set.title}」を削除しました。`);
    } catch (err) {
      setSetError(err instanceof Error ? err.message : '削除に失敗しました。');
    }
  }

  async function handlePreviewSet(setId: string) {
    try {
      const detail = await fetchQuestionSetDetailApi(setId);
      setPreviewDetail(detail);
    } catch (err) {
      setSetError(err instanceof Error ? err.message : '詳細の取得に失敗しました。');
    }
  }

  async function handleImportIntoSet(setId: string, file: File) {
    setSetError(null);
    setSetMessage(null);
    try {
      const text = await file.text();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const res = isCsv
        ? await importIntoQuestionSetApi(setId, { format: 'csv', csvText: text, mode: 'append' })
        : await importIntoQuestionSetApi(setId, {
            format: 'json',
            jsonPayload: JSON.parse(text),
            mode: 'append',
          });
      setSetMessage(`${res.importedCount}問を問題セットへインポートしました。`);
      await refreshQuestionSets();
    } catch (err) {
      setSetError(err instanceof Error ? err.message : 'インポートに失敗しました。');
    }
  }

  return (
    <div className="min-h-screen px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* ヒーローヘッダー */}
        <header className="text-center space-y-4 py-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/10 px-4 py-1.5 text-sm font-semibold text-sky-300">
            <Sparkles className="h-4 w-4" />
            リアルタイム同期・最大30名参加対応
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight text-white">
            QUIZ{' '}
            <span className="bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300 bg-clip-text text-transparent">
              LIVE ARENA
            </span>
          </h1>
          <p className="mx-auto max-w-2xl text-sm sm:text-base text-slate-300">
            出題者PC・投影モニター・参加者のスマートフォンをリアルタイムに同期。
            個人戦・チーム戦のどちらもアプリ不要ですぐに開催できます。
          </p>
        </header>

        {/* 強制退出などの通知バナー */}
        {notice && (
          <div className="rounded-2xl border border-amber-400/60 bg-amber-500/15 px-5 py-3.5 text-sm font-bold text-amber-100 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-300 shrink-0" />
              {notice}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded-lg p-1 text-amber-200 hover:bg-amber-400/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* メインアクション（2カラム） */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* 新規ルーム作成（出題者向け） */}
          <section className="quiz-card p-6 sm:p-7 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 border border-sky-400/30">
                  <Trophy className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">新規ルームを作成</h2>
                  <p className="text-xs text-slate-400">出題者（ホスト）として大会をスタート</p>
                </div>
              </div>

              <form onSubmit={handleCreateRoom} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-200">
                    大会タイトル
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="例：社内懇親会クイズ大会 2026"
                    className="quiz-input"
                    maxLength={50}
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center justify-between text-sm font-semibold text-slate-200">
                    <span>ルームコード指定（任意）</span>
                    <span className="text-[11px] font-normal text-slate-400">
                      空欄なら自動発行
                    </span>
                  </label>
                  <input
                    type="text"
                    value={customRoomCode}
                    onChange={(e) =>
                      setCustomRoomCode(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                      )
                    }
                    placeholder="例：QUIZ01（半角英数字・ハイフン 3〜16文字）"
                    maxLength={16}
                    autoCapitalize="characters"
                    className="quiz-input font-display tracking-widest uppercase"
                  />
                  {customRoomCode.length >= 3 && (
                    <p className="mt-1 text-[11px] text-sky-300 break-all">
                      参加URL：{window.location.origin}/play/{customRoomCode}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-200">
                    参加形式
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setMode('INDIVIDUAL')}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-3.5 text-center transition ${
                        mode === 'INDIVIDUAL'
                          ? 'border-sky-400 bg-sky-500/20 text-white shadow-glow'
                          : 'border-slate-700 bg-stage-950/60 text-slate-400 hover:border-slate-500'
                      }`}
                    >
                      <User className="h-5 w-5" />
                      <span className="text-sm font-bold">個人戦</span>
                      <span className="text-[11px] opacity-80">1人ずつ回答・採点</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('TEAM')}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-3.5 text-center transition ${
                        mode === 'TEAM'
                          ? 'border-amber-400 bg-amber-500/20 text-white shadow-glow-amber'
                          : 'border-slate-700 bg-stage-950/60 text-slate-400 hover:border-slate-500'
                      }`}
                    >
                      <Users className="h-5 w-5" />
                      <span className="text-sm font-bold">チーム戦</span>
                      <span className="text-[11px] opacity-80">チーム単位でスコア管理</span>
                    </button>
                  </div>
                </div>

                {/* チーム戦の回答方式（2モード選択） */}
                {mode === 'TEAM' && (
                  <div className="rounded-xl border border-amber-400/35 bg-amber-500/5 p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-amber-200">
                      チーム戦の回答方式
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setTeamAnswerMode('LEADER_ONLY')}
                        className={`rounded-xl border p-3 text-left transition ${
                          teamAnswerMode === 'LEADER_ONLY'
                            ? 'border-amber-400 bg-amber-500/20 text-white'
                            : 'border-slate-700 bg-stage-950/70 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold">
                          <Crown className="h-4 w-4 text-amber-300 shrink-0" />
                          リーダー代表回答
                        </div>
                        <p className="mt-1 text-[11px] opacity-80 leading-snug">
                          相談して1つの答えをリーダーが入力（他は閲覧専用）
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTeamAnswerMode('ALL_MEMBERS')}
                        className={`rounded-xl border p-3 text-left transition ${
                          teamAnswerMode === 'ALL_MEMBERS'
                            ? 'border-sky-400 bg-sky-500/20 text-white'
                            : 'border-slate-700 bg-stage-950/70 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold">
                          <Users className="h-4 w-4 text-sky-300 shrink-0" />
                          全員回答・チーム合算
                        </div>
                        <p className="mt-1 text-[11px] opacity-80 leading-snug">
                          各自がスマホで回答し、正解がすべてチームの得点に加算
                        </p>
                      </button>
                    </div>
                  </div>
                )}

                {/* 事前保存問題セットの選択 */}
                {questionSets.length > 0 && (
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-200">
                      事前問題セットを読み込む（任意）
                    </label>
                    <select
                      value={selectedSetId}
                      onChange={(e) => setSelectedSetId(e.target.value)}
                      className="quiz-input !py-2.5 text-sm"
                    >
                      <option value="">空の問題リストで開始</option>
                      {questionSets.map((set) => (
                        <option key={set.id} value={set.id}>
                          {set.title}（{set.questionCount ?? 0}問）
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {createError && (
                  <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
                    {createError}
                  </p>
                )}

                <button type="submit" disabled={creating} className="quiz-btn-primary w-full py-3.5">
                  <Plus className="h-5 w-5" />
                  {creating ? 'ルームを作成中...' : 'ホストとしてルームを作成'}
                </button>
              </form>
            </div>
          </section>

          {/* ルームコードで参加 */}
          <section className="quiz-card p-6 sm:p-7 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  <Play className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">ルームに参加する</h2>
                  <p className="text-xs text-slate-400">スクリーンに表示された6桁コードを入力</p>
                </div>
              </div>

              <form onSubmit={handleJoinRoom} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-200">
                    ルームコード
                  </label>
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="例：QUIZ01"
                    maxLength={16}
                    autoCapitalize="characters"
                    className="quiz-input text-center font-display text-2xl font-extrabold tracking-[0.22em] uppercase"
                  />
                </div>

                {joinError && (
                  <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
                    {joinError}
                  </p>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-5 py-3.5 text-base font-extrabold text-stage-950 shadow-lg shadow-amber-500/20 hover:from-amber-300 hover:to-orange-400 active:scale-[0.98] transition"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    回答者として参加する
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenMonitor}
                    className="quiz-btn-secondary w-full py-3"
                  >
                    <Monitor className="h-4 w-4" />
                    投影用モニター画面を開く
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>

        {/* 事前問題セット管理（SQLite永続化・複製・削除・JSON/CSV入出力） */}
        <section className="quiz-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">事前問題セット管理</h2>
                <p className="text-xs text-slate-400">
                  問題セットの保存・複製・削除・JSON／CSV入出力ができます。ルーム作成時にそのまま読み込めます。
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/api/question-sets/sample.csv"
                download="quiz_sample_template.csv"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-1.5 text-xs font-bold text-sky-300 hover:border-sky-400"
              >
                <Download className="h-3.5 w-3.5" />
                サンプルCSV
              </a>
              <span className="rounded-full border border-indigo-400/40 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-200">
                登録済み：{questionSets.length}件
              </span>
            </div>
          </div>

          <form onSubmit={handleCreateQuestionSet} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={newSetTitle}
              onChange={(e) => setNewSetTitle(e.target.value)}
              placeholder="新しい問題セット名を入力（例：雑学クイズ第1回）"
              className="quiz-input flex-1"
            />
            <button
              type="submit"
              disabled={creatingSet || !newSetTitle.trim()}
              className="quiz-btn-secondary whitespace-nowrap px-5"
            >
              <Plus className="h-4 w-4" />
              セットを追加
            </button>
          </form>

          {setMessage && (
            <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
              {setMessage}
            </p>
          )}
          {setError && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200">
              {setError}
            </p>
          )}

          {questionSets.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {questionSets.map((set) => (
                <div
                  key={set.id}
                  className="rounded-2xl border border-slate-700/70 bg-stage-950/60 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-100">{set.title}</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        問題数：{set.questionCount ?? 0}問 • 作成：
                        {new Date(set.createdAt).toLocaleDateString('ja-JP')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedSetId(set.id)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        selectedSetId === set.id
                          ? 'bg-sky-500 text-stage-950'
                          : 'border border-slate-700 bg-stage-900 text-sky-300 hover:border-sky-400'
                      }`}
                    >
                      {selectedSetId === set.id ? '選択中' : '作成に使用'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => handlePreviewSet(set.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-slate-500"
                    >
                      <Eye className="h-3 w-3" />
                      中身を見る
                    </button>

                    <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:border-emerald-400 cursor-pointer">
                      <Upload className="h-3 w-3" />
                      インポート
                      <input
                        type="file"
                        accept=".json,.csv"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleImportIntoSet(set.id, f);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <a
                      href={`/api/question-sets/${encodeURIComponent(set.id)}/export/json`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:border-amber-400"
                    >
                      <Download className="h-3 w-3" />
                      JSON
                    </a>

                    <a
                      href={`/api/question-sets/${encodeURIComponent(set.id)}/export/csv`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:border-sky-400"
                    >
                      <FileSpreadsheet className="h-3 w-3" />
                      CSV
                    </a>

                    <button
                      type="button"
                      onClick={() => handleDuplicateSet(set.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white"
                      title="複製"
                    >
                      <Copy className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSet(set)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-stage-900 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15"
                      title="削除"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-sm text-slate-400">
              まだ問題セットがありません。上のフォームから作成するか、ホスト操作画面で作成した問題を保存できます。
            </p>
          )}
        </section>
      </div>

      {/* 問題セットプレビューモーダル */}
      {previewDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stage-950/85 backdrop-blur-md p-4"
          onClick={() => setPreviewDetail(null)}
        >
          <div
            className="quiz-card w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <h3 className="text-lg font-extrabold text-white">
                  {previewDetail.questionSet.title}
                </h3>
                <p className="text-xs text-slate-400">
                  登録問題数：{previewDetail.questions.length}問
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDetail(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-stage-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-3">
              {previewDetail.questions.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  このセットにはまだ問題が登録されていません。
                </p>
              ) : (
                previewDetail.questions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-xl border border-slate-700/70 bg-stage-950/70 p-3.5 flex items-start gap-3"
                  >
                    {q.imageUrl && (
                      <img
                        src={q.imageUrl}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-lg object-cover border border-slate-700"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-bold text-sky-300">
                        Q{idx + 1} • {q.type === 'MULTIPLE_CHOICE' ? '選択式' : '記述式'} •{' '}
                        {q.timeLimitSec > 0 ? `${q.timeLimitSec}秒` : '無制限'}
                      </p>
                      <p className="text-sm font-bold text-white">{q.prompt}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
