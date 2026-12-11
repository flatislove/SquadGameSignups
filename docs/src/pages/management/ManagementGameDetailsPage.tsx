import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import {
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  saveMatchResult,
  type GameMatchItem,
  type MatchWorkspaceResponse,
} from "../../features/match-tracker/match-tracker.api";
import { getSessionToken } from "../../features/auth/session-store";
import { SubScreen } from "../../components/SubScreen";
import { formatGameStatus } from "../../shared/game-status";
import { fetchGameReportDetails, publishGameReport } from "../../features/reports/reports.api";
import type { GameReportDetailsData } from "../reports/reports.types";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface Props {
  community: UserCommunity;
  gameId: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

type Scores = Record<string, { a: number; b: number }>;
const timeValue = (value: string) => value.slice(0, 5);

export const ManagementGameDetailsPage: React.FC<Props> = ({
  community,
  gameId,
  apiBaseUrl,
  onBack,
}) => {
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const baseApi = (apiBaseUrl || sessionApiBaseUrl || "").trim().replace(/\/+$/, "");

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const query = useQuery<MatchWorkspaceResponse, Error>({
    queryKey: ["match-workspace", gameId, baseApi],
    queryFn: () => fetchMatchWorkspace(gameId, baseApi ? { apiBaseUrl: baseApi } : undefined),
    enabled: Boolean(gameId),
    refetchOnMount: "always",
  });
  const data = query.data;
  const reportQuery = useQuery<GameReportDetailsData, Error>({
    queryKey: ["game-report", community.id, gameId, baseApi],
    queryFn: () =>
      fetchGameReportDetails(String(community.id), gameId, {
        ...(baseApi ? { apiBaseUrl: baseApi } : {}),
        token: getSessionToken(),
      }),
    enabled: Boolean(data && (data.status === "closed" || data.status === "cancelled")),
  });
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [scores, setScores] = useState<Scores>({});
  const [actionId, setActionId] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setTitle(data.title);
    setDate(data.game_date);
    setStart(timeValue(data.start_time));
    setEnd(timeValue(data.end_time));
    setScores(
      Object.fromEntries(
        data.matches.map((m) => [m.id, { a: m.team_a_score, b: m.team_b_score }])
      )
    );
  }, [data]);

  const request = async (
    label: string,
    job: () => Promise<void>,
    message: string
  ) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await job();
      await query.refetch();
      setNotice(message);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось сохранить изменения"
      );
    } finally {
      setBusy(null);
    }
  };

  const saveGame = (event: React.FormEvent) => {
    event.preventDefault();
    void request(
      "game",
      async () => {
        const token = getSessionToken();
        const url = buildApiUrl(baseApi, `/games/${gameId}`);
        const response = await fetch(url, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            title: title.trim() || data?.title,
            game_date: date,
            start_time: start,
            end_time: end,
          }),
        });
        if (!response.ok) {
          throw new Error(`Ошибка обновления игры (${response.status})`);
        }
      },
      "Игра обновлена"
    );
  };

  const saveScore = (match: GameMatchItem) => {
    const score = scores[match.id] ?? {
      a: match.team_a_score,
      b: match.team_b_score,
    };
    void request(
      `match:${match.id}`,
      () =>
        saveMatchResult(
          gameId,
          {
            match_id: match.id,
            team_a_id: match.team_a_id,
            team_b_id: match.team_b_id,
            match_order: match.match_order,
            team_a_score: score.a,
            team_b_score: score.b,
            match_status: "finished",
          } as Parameters<typeof saveMatchResult>[1],
          baseApi ? { apiBaseUrl: baseApi } : undefined
        ).then(() => undefined),
      "Счёт матча сохранён"
    );
  };

  const addLog = (event: React.FormEvent) => {
    event.preventDefault();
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
          gameId,
          {
            action_id: actionId,
            player_id: playerId || undefined,
            ...(activeOrFirstMatchId ? { match_id: activeOrFirstMatchId } : {}),
            details: note.trim() ? { note: note.trim() } : {},
          } as Parameters<typeof recordGameAction>[1],
          baseApi ? { apiBaseUrl: baseApi } : undefined
        ).then(() => {
          setActionId("");
          setPlayerId("");
          setNote("");
        }),
      "Активность записана"
    );
  };

  const publishReport = () => {
    void request(
      "report",
      () =>
        publishGameReport(
          String(community.id),
          gameId,
          getSessionToken()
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
        <div className="small text-body-secondary">
          Сообщество:{" "}
          <span style={{ color: ACCENT_COLOR }}>{community.title}</span>
        </div>
        {error && <div className="alert alert-danger py-2 small">{error}</div>}
        {notice && <div className="alert alert-success py-2 small">{notice}</div>}
        <div className="card bg-body-tertiary border border-secondary-subtle rounded-3">
          <div className="card-body">
            <div className="text-uppercase" style={RUSSO_ONE_STYLE}>
              {data.title}
            </div>
            <div
              className="small text-body-secondary"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {data.game_date} · {timeValue(data.start_time)}–{timeValue(data.end_time)}
            </div>
            <span
              className="badge border text-uppercase mt-2"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: ACCENT_COLOR,
                borderColor: DARK_INK_COLOR,
                color: DARK_INK_COLOR,
              }}
            >
              {formatGameStatus(data.status)}
            </span>
          </div>
        </div>
        <form
          onSubmit={saveGame}
          className="card bg-body-tertiary border border-secondary-subtle rounded-3"
        >
          <div className="card-body d-grid gap-2">
            <div
              className="small text-uppercase text-body-secondary"
              style={RUSSO_ONE_STYLE}
            >
              Редактировать игру
            </div>
            <input
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Название игры"
            />
            <div className="row g-2">
              <div className="col-12">
                <input
                  type="date"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div className="col-6">
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div className="col-6">
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </div>
            </div>
            <button
              disabled={busy !== null}
              className="btn w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
            >
              {busy === "game" ? "Сохранение..." : "Сохранить игру"}
            </button>
          </div>
        </form>
        <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
          <div className="card-body">
            <div
              className="small text-uppercase text-body-secondary mb-2"
              style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
            >
              Счёт матчей ({data.matches.length})
            </div>
            {data.matches.length === 0 ? (
              <p className="small text-body-secondary mb-0">Матчей пока нет.</p>
            ) : (
              <div className="d-grid gap-2">
                {data.matches.map((match) => {
                  const score = scores[match.id] ?? {
                    a: match.team_a_score,
                    b: match.team_b_score,
                  };
                  return (
                    <div
                      key={match.id}
                      className="border border-secondary-subtle rounded-3 p-2 bg-dark"
                    >
                      <div
                        className="small mb-2"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        #{match.match_order}:{" "}
                        {teamNames.get(match.team_a_id) ?? match.team_a_id} —{" "}
                        {teamNames.get(match.team_b_id) ?? match.team_b_id}
                      </div>
                      <div className="d-flex gap-2 align-items-center">
                        <input
                          type="number"
                          min={0}
                          className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          value={score.a}
                          onChange={(e) =>
                            setScores({
                              ...scores,
                              [match.id]: {
                                ...score,
                                a: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                        />
                        <span style={RUSSO_ONE_STYLE}>:</span>
                        <input
                          type="number"
                          min={0}
                          className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          value={score.b}
                          onChange={(e) =>
                            setScores({
                              ...scores,
                              [match.id]: {
                                ...score,
                                b: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-sm text-uppercase"
                          style={PRIMARY_BTN_STYLE}
                          disabled={busy !== null}
                          onClick={() => saveScore(match)}
                        >
                          {busy === `match:${match.id}` ? "…" : "Сохранить"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
          <div className="card-body d-grid gap-3">
            <div
              className="small text-uppercase text-body-secondary"
              style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
            >
              Лог активности ({data.action_logs.length})
            </div>
            {data.action_logs.length === 0 ? (
              <p className="small text-body-secondary mb-0">
                Записей активности пока нет.
              </p>
            ) : (
              <div className="d-grid gap-2">
                {data.action_logs.map((log) => (
                  <div
                    key={log.id}
                    className="border border-secondary-subtle rounded-3 p-2 bg-dark d-flex justify-content-between gap-2 align-items-center"
                  >
                    <div className="small">
                      <div>
                        {log.action_title}: {log.points > 0 ? "+" : ""}
                        {log.points}
                        {log.player_name ? ` · ${log.player_name}` : ""}
                      </div>
                      <div
                        className="text-body-secondary"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {new Date(log.created_at).toLocaleString("ru-RU")}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm text-uppercase"
                      style={PRIMARY_BTN_STYLE}
                      disabled={busy !== null}
                      onClick={() =>
                        void request(
                          `delete:${log.id}`,
                          () =>
                            deleteGameActionLog(
                              gameId,
                              log.id,
                              baseApi ? { apiBaseUrl: baseApi } : undefined
                            ),
                          "Запись активности удалена"
                        )
                      }
                    >
                      {busy === `delete:${log.id}` ? "…" : "Удалить"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={addLog} className="d-grid gap-2">
              <select
                className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                value={actionId}
                onChange={(e) => setActionId(e.target.value)}
              >
                <option value="">— выберите активность —</option>
                {data.actions.map((action) => (
                  <option key={action.id} value={action.id}>
                    {action.title} ({action.points > 0 ? "+" : ""}
                    {action.points})
                  </option>
                ))}
              </select>
              <select
                className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                value={playerId}
                onChange={(e) => setPlayerId(e.target.value)}
              >
                <option value="">— игрок не указан —</option>
                {data.signups.map((signup) => (
                  <option key={signup.player_id} value={signup.player_id}>
                    {signup.name}
                  </option>
                ))}
              </select>
              <input
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Заметка (необязательно)"
              />
              <button
                disabled={busy !== null || !actionId}
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
              >
                {busy === "action" ? "Запись..." : "Записать активность"}
              </button>
            </form>
          </div>
        </section>
        {(data.status === "closed" || data.status === "cancelled") && (
          <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
            <div className="card-body d-grid gap-2">
              <div className="d-flex justify-content-between align-items-center">
                <div
                  className="small text-uppercase text-body-secondary"
                  style={RUSSO_ONE_STYLE}
                >
                  Статистика игры
                </div>
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  disabled={busy !== null}
                  onClick={publishReport}
                >
                  {busy === "report" ? "…" : "Опубликовать в чат"}
                </button>
              </div>
              {reportQuery.isLoading ? (
                <div className="small text-body-secondary">
                  Загрузка статистики...
                </div>
              ) : reportQuery.error ? (
                <div className="small text-danger">
                  {reportQuery.error.message}
                </div>
              ) : (
                <>
                  <div
                    className="small text-uppercase"
                    style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                  >
                    Команды
                  </div>
                  {(reportQuery.data?.standings ?? []).map((row) => (
                    <div
                      key={row.teamId}
                      className="small"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {row.rank}. {row.teamName}: {row.wins} побед,{" "}
                      {row.pointsFor}:{row.pointsAgainst}
                    </div>
                  ))}
                  <div
                    className="small text-uppercase mt-2"
                    style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                  >
                    Игроки
                  </div>
                  {(reportQuery.data?.playerRows ?? []).map((row) => (
                    <div
                      key={row.playerId}
                      className="small"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {row.playerName} — {row.points} оч. · {row.totalActions}{" "}
                      действий
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </SubScreen>
  );
};
