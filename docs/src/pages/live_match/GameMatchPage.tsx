import React, { useEffect, useRef, useState } from "react";
import { MatchModals } from "./MatchModals";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type GameMatchPageProps,
} from "./matchPage.types";
import { MatchPlayersAndLogSection } from "./MatchPlayersAndLogSection";
import { MatchScoreboardSection } from "./MatchScoreboardSection";
import { useMatchTrackerController } from "./useMatchTrackerController";
import {
  COMMUNITY_SETTINGS_UPDATED_EVENT,
  getScoreboardConfig,
} from "../../shared/scoreboard-settings";
import { getSessionToken } from "../../features/auth/session-store";
import { buildApiUrl, useSignupSession } from "../../app/providers";

export type { GameMatchPageProps } from "./matchPage.types";

const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

function resolvePresetUrl(baseUrl: string | undefined, communityId: string): string {
  const cleanBase = (baseUrl ?? "").trim().replace(/\/+$/, "");
  const encodedId = encodeURIComponent(communityId.trim());
  const path = `/communities/${encodedId}/presets/default`;
  const hasApiInBase = /\/api$/i.test(cleanBase);
  const normalizedPath = hasApiInBase ? path : `/api${path}`;
  return buildApiUrl(cleanBase, normalizedPath);
}

function resolveAuthToken(explicitToken?: string): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const sessionToken = getSessionToken();
  if (sessionToken && sessionToken.trim()) {
    return sessionToken.trim();
  }
  if (typeof window === "undefined") return "";
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }
  const tgInitData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  return tgInitData && tgInitData.trim() ? tgInitData.trim() : "";
}

function persistScoreboardEnabledCache(
  targetCommunityId: string,
  enabled: boolean,
): void {
  if (typeof window === "undefined" || !targetCommunityId) return;
  const key = `community_settings_${targetCommunityId}`;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    if (parsed.scoreboardEnabled === enabled) return;
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...parsed, scoreboardEnabled: enabled }),
    );
    window.dispatchEvent(
      new CustomEvent(COMMUNITY_SETTINGS_UPDATED_EVENT, {
        detail: { communityId: targetCommunityId },
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export const GameMatchPage: React.FC<GameMatchPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  initialPlayers,
  initialWorkspace,
  onOpenLineups,
  onBack,
}) => {
  const c = useMatchTrackerController({
    gameId,
    communityId,
    apiBaseUrl,
    token,
    initialTeams,
    initialPlayers,
    initialWorkspace,
  });

  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = apiBaseUrl || sessionApiBaseUrl;
  const resolvedCommunityId = String(communityId ?? "");
  const [justPublished, setJustPublished] = useState(false);
  const [scoreboardEnabled, setScoreboardEnabled] = useState<boolean>(
    () => getScoreboardConfig(resolvedCommunityId).scoreboardEnabled,
  );
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    ensureRussoOneFontLoaded();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const syncScoreboardFlag = () => {
      setScoreboardEnabled(
        getScoreboardConfig(resolvedCommunityId).scoreboardEnabled,
      );
    };
    syncScoreboardFlag();

    const handleSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ communityId?: string }>).detail;
      if (!detail?.communityId || detail.communityId === resolvedCommunityId) {
        syncScoreboardFlag();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key.endsWith(`_${resolvedCommunityId}`)) {
        syncScoreboardFlag();
      }
    };

    window.addEventListener(COMMUNITY_SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(
        COMMUNITY_SETTINGS_UPDATED_EVENT,
        handleSettingsUpdated,
      );
      window.removeEventListener("storage", handleStorage);
    };
  }, [resolvedCommunityId]);

  useEffect(() => {
    if (!resolvedCommunityId) return;
    let cancelled = false;

    const loadPresetScoreboardFlag = async () => {
      try {
        const authToken = resolveAuthToken(token);
        const res = await fetch(
          resolvePresetUrl(effectiveBaseUrl, resolvedCommunityId),
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          },
        );
        if (!res.ok || cancelled) return;

        const data = (await res.json()) as Record<string, unknown>;
        if (cancelled) return;

        const settingsObj =
          data.settings && typeof data.settings === "object"
            ? (data.settings as Record<string, unknown>)
            : {};
        const enabled =
          typeof data.use_scoreboard === "boolean"
            ? data.use_scoreboard
            : typeof settingsObj.use_scoreboard === "boolean"
              ? settingsObj.use_scoreboard
              : undefined;

        if (typeof enabled === "boolean") {
          persistScoreboardEnabledCache(resolvedCommunityId, enabled);
          if (isMountedRef.current) {
            setScoreboardEnabled(enabled);
          }
        }
      } catch {
        // Fallback to localStorage config on network error
      }
    };

    void loadPresetScoreboardFlag();
    return () => {
      cancelled = true;
    };
  }, [effectiveBaseUrl, resolvedCommunityId, token]);

  useEffect(() => {
    if (!c.liveTableStatus || c.isPublishingLiveTable) return;
    setJustPublished(true);
    const timer = window.setTimeout(() => {
      if (isMountedRef.current) {
        setJustPublished(false);
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [c.liveTableStatus, c.isPublishingLiveTable]);

  const onPublishClick = async () => {
    if (!isMountedRef.current) return;
    setJustPublished(false);
    await c.handlePublishOrUpdateLiveTable();
    if (isMountedRef.current && !c.errorMessage) {
      setJustPublished(true);
    }
  };

  return (
    <div
      data-bs-theme="dark"
      className="container py-2 bg-body-tertiary border border-secondary-subtle text-light rounded-3 d-flex flex-column overflow-hidden"
      style={{ height: "100dvh", maxHeight: "100dvh" }}
    >
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2 flex-shrink-0">
        <button
          type="button"
          className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          <BackChevronIcon />
          <span>Назад</span>
        </button>

        <div className="d-flex align-items-center justify-content-center gap-1 flex-grow-1 min-w-0">
          <span
            className="badge border text-uppercase text-truncate"
            style={{
              ...RUSSO_ONE_STYLE,
              backgroundColor: ACCENT_COLOR,
              borderColor: DARK_INK_COLOR,
              color: DARK_INK_COLOR,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Матч №{c.matchNumber}
          </span>
          <span
            className="d-inline-flex align-items-center justify-content-center flex-shrink-0"
            style={{
              width: "20px",
              height: "20px",
              visibility: c.isSyncingLiveMatch ? "visible" : "hidden",
            }}
          >
            <span
              className="spinner-border spinner-border-sm text-warning"
              role="status"
              aria-label="Синхронизация лайв-матча"
            />
          </span>
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Составы"
            title="Составы"
            onClick={onOpenLineups}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ color: DARK_INK_COLOR }}
              aria-hidden="true"
            >
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </button>

          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Обновить"
            title="Обновить"
            disabled={c.isPublishingLiveTable || c.isSyncingLiveMatch}
            onClick={() => void onPublishClick()}
          >
            {c.isPublishingLiveTable ? (
              <span
                className="spinner-border spinner-border-sm"
                style={{ color: DARK_INK_COLOR }}
                role="status"
                aria-hidden="true"
              />
            ) : justPublished ? (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: DARK_INK_COLOR }}
                aria-hidden="true"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            ) : (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: DARK_INK_COLOR }}
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {c.statusMessage && !c.finishModalOpen && (
        <div className="alert alert-success py-1 px-2 small mb-2 flex-shrink-0">
          {c.statusMessage}
        </div>
      )}

      {c.errorMessage && !c.finishModalOpen && (
        <div className="alert alert-danger py-1 px-2 small mb-2 flex-shrink-0">
          {c.errorMessage}
        </div>
      )}

      <div className="flex-shrink-0 bg-dark border border-secondary rounded-3 p-2 mb-2">
        {scoreboardEnabled ? (
          <MatchScoreboardSection
            teams={c.teams}
            leftTeamId={c.leftTeamId}
            rightTeamId={c.rightTeamId}
            scoreLeft={c.scoreLeft}
            scoreRight={c.scoreRight}
            animLeft={c.animLeft}
            animRight={c.animRight}
            getTeamName={c.getTeamName}
            onChangeLeftTeam={c.handleChangeLeftTeam}
            onChangeRightTeam={c.handleChangeRightTeam}
            onSwipeDelta={c.handleSwipeSide}
          />
        ) : (
          <div className="row g-2">
            <div className="col-6">
              <select
                aria-label="Левая команда"
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                style={RUSSO_ONE_STYLE}
                value={c.leftTeamId}
                onChange={(e) => c.handleChangeLeftTeam(e.target.value)}
              >
                {c.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-6">
              <select
                aria-label="Правая команда"
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                style={RUSSO_ONE_STYLE}
                value={c.rightTeamId}
                onChange={(e) => c.handleChangeRightTeam(e.target.value)}
              >
                {c.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      <div
        className="flex-grow-1 d-flex flex-column overflow-hidden bg-dark border border-secondary rounded-3 p-2"
        style={{ minHeight: 0 }}
      >
        <MatchPlayersAndLogSection
          leftPlayers={c.leftPlayers}
          rightPlayers={c.rightPlayers}
          logs={c.logs}
          isUndoing={c.isUndoing}
          onSelectPlayer={(player) => {
            c.setSubMode(false);
            c.setActivePlayer(player);
          }}
          onUndoAction={() => void c.handleUndoAction()}
          onReset={c.handleReset}
          onOpenFinishModal={c.openFinishModal}
        />
      </div>

      <MatchModals
        activePlayer={c.activePlayer}
        subMode={c.subMode}
        actions={c.actions}
        actionsLoading={c.actionsLoading}
        benchPlayers={c.benchPlayers}
        substitutions={c.substitutions}
        getTeamName={c.getTeamName}
        onClosePlayerModal={() => {
          c.setSubMode(false);
          c.setActivePlayer(null);
        }}
        onEnterSubMode={() => c.setSubMode(true)}
        onExitSubMode={() => c.setSubMode(false)}
        onSelectAction={(act) => void c.handleSelectAction(act)}
        onSubstitute={(candidate) => void c.handleSubstitute(candidate)}
        onRevertSubstitution={() => void c.handleRevertSubstitution()}
        onToggleSubPlayedMostOfGame={c.handleToggleSubPlayedMostOfGame}
        finishModalOpen={c.finishModalOpen}
        matchNumber={c.matchNumber}
        leftTeamId={c.leftTeamId}
        rightTeamId={c.rightTeamId}
        finalScoreLeft={c.finalScoreLeft}
        finalScoreRight={c.finalScoreRight}
        isSubmitting={c.isSubmitting}
        errorMessage={c.errorMessage}
        onChangeFinalScoreLeft={c.setFinalScoreLeft}
        onChangeFinalScoreRight={c.setFinalScoreRight}
        onCloseFinishModal={() => c.setFinishModalOpen(false)}
        onConfirmFinish={() => void c.handleConfirmFinish()}
      />
    </div>
  );
};
