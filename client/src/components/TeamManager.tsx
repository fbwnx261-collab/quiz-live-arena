import { FormEvent, useState } from 'react';
import { AlertTriangle, Check, Crown, Edit3, Plus, Trash2, Users, X } from 'lucide-react';
import type { Participant, Team, TeamAnswerMode } from '@shared/types';

const TEAM_COLOR_PALETTE = [
  '#38bdf8',
  '#f472b6',
  '#34d399',
  '#fbbf24',
  '#a78bfa',
  '#fb923c',
  '#2dd4bf',
  '#f87171',
];

interface TeamManagerProps {
  teams: Team[];
  participants: Participant[];
  teamAnswerMode: TeamAnswerMode;
  onCreateTeam: (name: string, color?: string) => Promise<void>;
  onUpdateTeam: (teamId: string, updates: { name?: string; color?: string }) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
  onAssignParticipant: (participantId: string, teamId: string | null) => Promise<void>;
  onSetLeader: (teamId: string, participantId: string) => Promise<void>;
}

/**
 * ホスト操作画面向け：チーム作成・編集・削除・メンバー振り分け・ワンクリックリーダー交代パネル
 */
export function TeamManager({
  teams,
  participants,
  teamAnswerMode,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onAssignParticipant,
  onSetLeader,
}: TeamManagerProps) {
  const isAllMembersMode = teamAnswerMode === 'ALL_MEMBERS';
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamColor, setNewTeamColor] = useState(TEAM_COLOR_PALETTE[0]);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingColor, setEditingColor] = useState(TEAM_COLOR_PALETTE[0]);

  const unassignedParticipants = participants.filter((p) => !p.teamId);

  async function handleAddTeam(e: FormEvent) {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    await onCreateTeam(newTeamName.trim(), newTeamColor);
    setNewTeamName('');
    setNewTeamColor(TEAM_COLOR_PALETTE[(teams.length + 1) % TEAM_COLOR_PALETTE.length]);
  }

  function startEdit(team: Team) {
    setEditingTeamId(team.id);
    setEditingName(team.name);
    setEditingColor(team.color);
  }

  async function saveEdit(teamId: string) {
    if (!editingName.trim()) return;
    await onUpdateTeam(teamId, { name: editingName.trim(), color: editingColor });
    setEditingTeamId(null);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Users className="h-4 w-4 text-amber-400" />
          {isAllMembersMode
            ? `チーム編成・メンバー管理（${teams.length}チーム）`
            : `チーム管理・リーダー設定（${teams.length}チーム）`}
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          {isAllMembersMode
            ? '全員回答・チーム合算モードです。所属メンバー全員が回答でき、正解がすべてチームの得点に加算されます。'
            : '王冠ボタンでワンクリックで回答リーダーを交代できます（リロード不要で即座に権限切替）。'}
        </p>
      </div>

      {/* 新規チーム追加フォーム */}
      <form
        onSubmit={handleAddTeam}
        className="rounded-2xl border border-slate-700/70 bg-stage-950/70 p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="新しいチーム名（例：Cチーム、営業部チーム）"
            maxLength={24}
            className="quiz-input flex-1 !py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={!newTeamName.trim()}
            className="quiz-btn-primary text-sm !py-2.5 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            チームを追加
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">カラー：</span>
          {TEAM_COLOR_PALETTE.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => setNewTeamColor(color)}
              className={`h-6 w-6 rounded-full transition ${
                newTeamColor === color ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
              }`}
              style={{ backgroundColor: color }}
              aria-label={`チームカラー ${color}`}
            />
          ))}
        </div>
      </form>

      {/* チームカード一覧 */}
      <div className="grid gap-4 md:grid-cols-2">
        {teams.map((team) => {
          const members = participants.filter((p) => p.teamId === team.id);
          const isEditing = editingTeamId === team.id;
          const hasNoLeader = !isAllMembersMode && members.length > 0 && !team.leaderParticipantId;

          return (
            <div
              key={team.id}
              className="rounded-2xl border bg-stage-950/70 p-4 space-y-3"
              style={{ borderColor: `${team.color}70` }}
            >
              {/* チームヘッダー */}
              {isEditing ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="quiz-input !py-1.5 text-sm flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => saveEdit(team.id)}
                      className="rounded-lg bg-emerald-500 p-2 text-stage-950 hover:bg-emerald-400"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingTeamId(null)}
                      className="rounded-lg bg-slate-800 p-2 text-slate-300 hover:bg-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {TEAM_COLOR_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEditingColor(c)}
                        className={`h-5 w-5 rounded-full ${
                          editingColor === c ? 'ring-2 ring-white scale-110' : 'opacity-70'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: team.color }}
                    />
                    <h3 className="truncate text-base font-extrabold text-white">{team.name}</h3>
                    <span className="rounded-md bg-stage-800 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                      {team.correctCount}問
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(team)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-stage-800 hover:text-sky-300"
                      title="チーム編集"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTeam(team.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      title="チーム削除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {hasNoLeader && (
                <div className="flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  リーダー未設定：メンバーの王冠ボタンで設定してください
                </div>
              )}

              {/* メンバー一覧＆リーダー切替・チーム移動 */}
              {members.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
                  所属メンバーなし
                </p>
              ) : (
                <ul className="space-y-2">
                  {members.map((member) => {
                    const isLeader = !isAllMembersMode && team.leaderParticipantId === member.id;
                    return (
                      <li
                        key={member.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                          isLeader
                            ? 'border-amber-400/60 bg-amber-500/10'
                            : 'border-slate-800 bg-stage-900/70'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              member.isConnected ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          <span className="truncate text-sm font-bold text-white">
                            {member.displayName}
                          </span>
                          {isLeader && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200 shrink-0">
                              <Crown className="h-3 w-3" />
                              リーダー
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isAllMembersMode && !isLeader && (
                            <button
                              type="button"
                              onClick={() => onSetLeader(team.id, member.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400 hover:text-stage-950 transition"
                              title="このメンバーにリーダー権限を移譲"
                            >
                              <Crown className="h-3 w-3" />
                              リーダーにする
                            </button>
                          )}

                          <select
                            value={member.teamId ?? ''}
                            onChange={(e) =>
                              onAssignParticipant(member.id, e.target.value || null)
                            }
                            className="rounded-lg border border-slate-700 bg-stage-950 px-2 py-1 text-[11px] text-slate-300 focus:border-sky-400 focus:outline-none"
                            title="別チームへ移動"
                          >
                            <option value="">未所属</option>
                            {teams.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* 未所属メンバー */}
      {unassignedParticipants.length > 0 && (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-500/5 p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-amber-200">
            チーム未所属の参加者（{unassignedParticipants.length}名）
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {unassignedParticipants.map((member) => (
              <div
                key={member.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-stage-950/80 px-3 py-2"
              >
                <span className="truncate text-sm font-bold text-white">{member.displayName}</span>
                <select
                  value=""
                  onChange={(e) => onAssignParticipant(member.id, e.target.value || null)}
                  className="rounded-lg border border-slate-600 bg-stage-900 px-2.5 py-1 text-xs font-semibold text-sky-200"
                >
                  <option value="">チームへ配属...</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
