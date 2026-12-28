import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import {
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  type CommunityActionItem,
  type GameMatchItem,
  type MatchWorkspaceResponse,
} from "../../features/match-tracker/match-tracker.api";
import { getSessionToken } from "../../features/auth/session-store";
import { SubScreen } from "../../components/SubScreen";
import {
  fetchGameReportDetails,
  publishGameReport,
} from "../../features/reports/reports.api";
import type { GameReportDetailsData } from "../reports/reports.types";
import { useSignupSession } from "../../app/providers";
import { apiRequest, type ProblemDetails } from "../../shared/api/http-client";
import { ensureRussoOneFontLoaded } from "../../pages/live_match/matchPage.types";
import { timeValue, type ActionDraft, type Scores } from "./gameDetails.types";
import { GameEditorBlock } from "./GameEditorBlock";
import { GameActivityLogSection } from "./GameActivityLogSection";
import { GameReportSection } from "./GameReportSection";

interface Props {
  community: UserCommunity;
  gameId: string;
  token?: string | null;
  apiBaseUrl?: string;
  onBack: () => void;
}

type HttpMethod = "PATCH" | "DELETE";

function formatApiError(errorPrefix: string, cause: unknown): Error {
  const problem = cause as Partial<ProblemDetails> | undefined;
  const statusPart =
    typeof problem?.status === "number" && problem.status > 0
      ? ` (${problem.status})`
      : "";
  const detailPart =
    typeof problem?.detail === "string" && problem.detail.trim()
      ? `: ${problem.detail.trim()}`
      : "";

  if (statusPart || detailPart) {
    return new Error(`${errorPrefix}${statusPart}${detailPart}`);
  }

  return cause instanceof Error ? cause : new Error(errorPrefix);
}

function isNotFoundProblem(cause: unknown): boolean {
  const problem = cause as Partial<ProblemDetails> | undefined;
  return problem?.status === 404 || problem?.code === "NOT_FOUND";
}

export const ManagementGameDetailsPage: React.FC<Props> = ({
  community,
  gameId,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const baseApi = (apiBaseUrl || sessionApiBaseUrl || "")
    .trim()
    .replace(/\/+$/, "");
  const effectiveToken = token?.trim() || getSessionToken() || "";
  const trimmedGameId = gameId.trim();
  const encodedGameId = encodeURIComponent(trimmedGameId);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const query = useQuery<MatchWorkspaceResponse, Error>({
    queryKey: ["match-workspace", trimmedGameId, baseApi, effectiveToken],
    queryFn: () =>
      fetchMatchWorkspace(trimmedGameId, {
        ...(baseApi ? { apiBaseUrl: baseApi } : {}),
        ...(effectiveToken ? { token: effectiveToken } : {}),
      }),
    enabled: Boolean(trimmedGameId),
    refetchOnMount: "always",
  });
  const data = query.data;

  const isReportEnabled = Boolean(
    data && (data.status === "closed" || data.status === "cancelled")
  );

  const reportQuery = useQuery<GameReportDetailsData, Error>({
    queryKey: [
      "game-report",
      community.id,
      trimmedGameId,
      baseApi,
      effectiveToken,
    ],
    queryFn: () =>
      fetchGameReportDetails(String(community.id), trimmedGameId, {
        ...(baseApi ? { apiBaseUrl: baseApi } : {}),
        token: effectiveToken,
      }),
    enabled: isReportEnabled,
  });

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");

  const [actionDrafts, setActionDrafts] = useState<Record<string, ActionDraft>>(
    {}
  );
  const [editingActionIds, setEditingActionIds] = useState<
    Record<string, boolean>
  >({});
  const [deletedActionIds, setDeletedActionIds] = useState<
    Record<string, boolean>
  >({});

  const [scores, setScores] = useState<Scores>({});
  const [editingMatchIds, setEditingMatchIds] = useState<
    Record<string, boolean>
  >({});
  const [deletedMatchIds, setDeletedMatchIds] = useState<
    Record<string, boolean>
  >({});

  const [actionId, setActionId] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [note, setNote] = useState("");

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clearDraftFlags = () => {
    setEditingActionIds({});
    setDeletedActionIds({});
    setEditingMatchIds({});
    setDeletedMatchIds({});
  };

  useEffect(() => {
    clearDraftFlags();
    setActionId("");
    setPlayerId("");
    setNote("");
    setError(null);
    setNotice(null);
  }, [trimmedGameId, community.id]);

  useEffect(() => {
    if (!data) return;
    setTitle(data.title);
    setDate(data.game_date);
    setStart(timeValue(data.start_time));
    setEnd(timeValue(data.end_time));

    setActionDrafts(
      Object.fromEntries(
        data.actions.map((act: CommunityActionItem) => [
          act.id,
          { title: act.title, points: act.points },
        ])
      )
    );

    setScores(
      Object.fromEntries(
        data.matches.map((m: GameMatchItem) => [
          m.id,
          { a: m.team_a_score, b: m.team_b_score },
        ])
      )
    );

    clearDraftFlags();
  }, [data]);

  const gameRequest = async (
    method: HttpMethod,
    path: string,
    errorMessage: string,
    payload?: unknown
  ): Promise<void> => {
    try {
      await apiRequest<void>(path, {
        method,
        ...(payload !== undefined ? { body: payload } : {}),
        ...(baseApi ? { apiBaseUrl: baseApi } : {}),
        ...(effectiveToken ? { token: effectiveToken } : {}),
      });
    } catch (cause) {
      throw formatApiError(errorMessage, cause);
    }
  };

  const request = async (
    label: string,
    job: () => Promise<string | void>,
    fallbackMessage: string,
    options?: { resetDrafts?: boolean; refreshReport?: boolean }
  ) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const customMessage = await job();
      await query.refetch();
      await queryClient.invalidateQueries({
        queryKey: ["management-games", String(community.id)],
      });
      if (options?.resetDrafts) {
        clearDraftFlags();
      }
      if (options?.refreshReport && isReportEnabled) {
        await queryClient.invalidateQueries({
          queryKey: [
            "game-report",
            community.id,
            trimmedGameId,
            baseApi,
            effectiveToken,
          ],
        });
        await reportQuery.refetch();
      }
      setNotice(customMessage || fallbackMessage);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Не удалось сохранить изменения"
      );
    } finally {
      setBusy((prev) => (prev === label ? null : prev));
    }
  };

  const toggleActionEdit = (actId: string) => {
    setDeletedActionIds((prev) => ({ ...prev, [actId]: false }));
    setEditingActionIds((prev) => ({ ...prev, [actId]: !prev[actId] }));
  };

  const toggleActionDelete = (actId: string) => {
    setEditingActionIds((prev) => ({ ...prev, [actId]: false }));
    setDeletedActionIds((prev) => ({ ...prev, [actId]: !prev[actId] }));
  };

  const toggleMatchEdit = (matchId: string) => {
    setDeletedMatchIds((prev) => ({ ...prev, [matchId]: false }));
    setEditingMatchIds((prev) => ({ ...prev, [matchId]: !prev[matchId] }));
  };

  const toggleMatchDelete = (matchId: string) => {
    setEditingMatchIds((prev) => ({ ...prev, [matchId]: false }));
    setDeletedMatchIds((prev) => ({ ...prev, [matchId]: !prev[matchId] }));
  };

  const saveAllGameChanges = (event: React.FormEvent) => {
    event.preventDefault();
    if (!data || !trimmedGameId) return;

    void request(
      "save-all",
      async () => {
        await gameRequest(
          "PATCH",
          `/games/${encodedGameId}`,
          "Ошибка обновления игры",
          {
            title: title.trim() || data.title,
            game_date: date,
            start_time: start,
            end_time: end,
          }
        );

        for (const act of data.actions) {
          const encodedActId = encodeURIComponent(act.id.trim());
          if (deletedActionIds[act.id]) {
            await gameRequest(
              "DELETE",
              `/games/${encodedGameId}/actions/${encodedActId}`,
              `Ошибка удаления активности «${act.title}»`
            );
            continue;
          }

          const draft = actionDrafts[act.id];
          if (
            draft &&
            (draft.title.trim() !== act.title ||
              Number(draft.points) !== Number(act.points))
          ) {
            await gameRequest(
              "PATCH",
              `/games/${encodedGameId}/actions/${encodedActId}`,
              `Ошибка обновления активности «${act.title}»`,
              {
                title: draft.title.trim() || act.title,
                points: Number(draft.points) || 0,
              }
            );
          }
        }

        for (const match of data.matches) {
          const encodedMatchId = encodeURIComponent(match.id.trim());
          if (deletedMatchIds[match.id]) {
            await gameRequest(
              "DELETE",
              `/games/${encodedGameId}/matches/${encodedMatchId}`,
              `Ошибка удаления матча #${match.match_order}`
            );
            continue;
          }

          const score = scores[match.id];
          const scoreChanged =
            score &&
            (score.a !== match.team_a_score || score.b !== match.team_b_score);
          if (score && (scoreChanged || editingMatchIds[match.id])) {
            await gameRequest(
              "PATCH",
              `/games/${encodedGameId}/matches/${encodedMatchId}`,
              `Ошибка сохранения матча #${match.match_order}`,
              {
                team_a_id: match.team_a_id,
                team_b_id: match.team_b_id,
                match_order: match.match_order,
                team_a_score: score.a,
                team_b_score: score.b,
                match_status: "finished",
              }
            );
          }
        }
      },
      "Изменения игры, активностей и матчей сохранены",
      { resetDrafts: true, refreshReport: true }
    );
  };

  const addLog = (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmedGameId) return;
    if (!actionId) {
      setError("Выберите активность");
      return;
    }
    const activeOrFirstMatchId =
      data?.matches.find((m) => m.match_status !== "finished")?.id ??
      data?.matches[0]?.id;

    void request(
      "action",
      () =>
        recordGameAction(
          trimmedGameId,
          {
            action_id: actionId,
            player_id: playerId || undefined,
            ...(activeOrFirstMatchId ? { match_id: activeOrFirstMatchId } : {}),
            details: note.trim() ? { note: note.trim() } : {},
          },
          {
            ...(baseApi ? { apiBaseUrl: baseApi } : {}),
            ...(effectiveToken ? { token: effectiveToken } : {}),
          }
        ).then(() => {
          setActionId("");
          setPlayerId("");
          setNote("");
        }),
      "Активность записана",
      { refreshReport: true }
    );
  };

  const publishReport = () => {
    if (!trimmedGameId) return;
    void request(
      "report",
      () =>
        (
          publishGameReport as (
            communityId: string,
            targetGameId: string,
            authToken: string,
            apiUrl?: string
          ) => Promise<unknown>
        )(
          String(community.id),
          trimmedGameId,
          effectiveToken,
          baseApi || undefined
        ).then(() => undefined),
      "Статистика поставлена в очередь публикации"
    );
  };

  if (query.isLoading) {
    return (
      <SubScreen title="Игра" onBack={onBack}>
        <div data-bs-theme="dark" className="py-3 text-body-secondary">
          Загрузка игры...
        </div>
      </SubScreen>
    );
  }
  if (!data) {
    return (
      <SubScreen title="Игра" onBack={onBack}>
        <div data-bs-theme="dark" className="alert alert-danger small">
          {query.error?.message ?? "Игра не найдена"}
        </div>
      </SubScreen>
    );
  }

  const teamNames = new Map(data.teams.map((team) => [team.id, team.name]));

  return (
    <SubScreen title="Игра" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-3">
        {error && (
          <div className="alert alert-danger py-2 small" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="alert alert-success py-2 small">{notice}</div>
        )}

        <GameEditorBlock
          status={data.status}
          title={title}
          date={date}
          start={start}
          end={end}
          actions={data.actions}
          matches={data.matches}
          teamNames={teamNames}
          actionDrafts={actionDrafts}
          editingActionIds={editingActionIds}
          deletedActionIds={deletedActionIds}
          scores={scores}
          editingMatchIds={editingMatchIds}
          deletedMatchIds={deletedMatchIds}
          isSaving={busy === "save-all"}
          onTitleChange={setTitle}
          onDateChange={setDate}
          onStartChange={setStart}
          onEndChange={setEnd}
          onToggleActionEdit={toggleActionEdit}
          onToggleActionDelete={toggleActionDelete}
          onActionDraftChange={(id, next) =>
            setActionDrafts((prev) => ({ ...prev, [id]: next }))
          }
          onToggleMatchEdit={toggleMatchEdit}
          onToggleMatchDelete={toggleMatchDelete}
          onMatchScoreChange={(id, next) =>
            setScores((prev) => ({ ...prev, [id]: next }))
          }
          onSubmit={saveAllGameChanges}
        />

        <GameActivityLogSection
          actionLogs={data.action_logs}
          actions={data.actions}
          signups={data.signups}
          actionId={actionId}
          playerId={playerId}
          note={note}
          busy={busy}
          onActionIdChange={setActionId}
          onPlayerIdChange={setPlayerId}
          onNoteChange={setNote}
          onDeleteLog={(logId) =>
            void request(
              `delete:${logId}`,
              async () => {
                try {
                  await deleteGameActionLog(trimmedGameId, logId, {
                    ...(baseApi ? { apiBaseUrl: baseApi } : {}),
                    ...(effectiveToken ? { token: effectiveToken } : {}),
                  });
                  return "Запись активности удалена";
                } catch (cause) {
                  if (isNotFoundProblem(cause)) {
                    return "Запись уже была удалена, список обновлён";
                  }
                  throw formatApiError("Ошибка удаления записи активности", cause);
                }
              },
              "Запись активности удалена",
              { refreshReport: true }
            )
          }
          onSubmit={addLog}
        />

        {isReportEnabled && (
          <GameReportSection
            isLoading={reportQuery.isLoading}
            error={reportQuery.error}
            data={reportQuery.data}
            busy={busy}
            onPublish={publishReport}
          />
        )}
      </div>
    </SubScreen>
  );
};
