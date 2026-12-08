import { useCallback, useRef, useState } from "react";
import { saveMatchResult } from "../features/match-tracker/match-tracker.api";
import { isUuid, type MatchTeam } from "./matchPage.types";
import type { ScoreAnimState } from "./MatchScoreboardSection";

export function useLiveMatchSync({
  gameId,
  apiBaseUrl = "",
  matchNumber,
  activeMatchId,
  setActiveMatchId,
  teams,
  leftTeamId,
  setLeftTeamId,
  rightTeamId,
  setRightTeamId,
  scoreLeft,
  setScoreLeft,
  scoreRight,
  setScoreRight,
  setErrorMessage,
}: {
  gameId: string;
  apiBaseUrl?: string;
  matchNumber: number;
  activeMatchId: string | null;
  setActiveMatchId: (id: string | null) => void;
  teams: MatchTeam[];
  leftTeamId: string;
  setLeftTeamId: (id: string) => void;
  rightTeamId: string;
  setRightTeamId: (id: string) => void;
  scoreLeft: number;
  setScoreLeft: React.Dispatch<React.SetStateAction<number>>;
  scoreRight: number;
  setScoreRight: React.Dispatch<React.SetStateAction<number>>;
  setErrorMessage: (msg: string | null) => void;
}) {
  const [animLeft, setAnimLeft] = useState<ScoreAnimState>({
    dir: "none",
    tick: 0,
  });
  const [animRight, setAnimRight] = useState<ScoreAnimState>({
    dir: "none",
    tick: 0,
  });
  const [liveSyncCount, setLiveSyncCount] = useState<number>(0);

  const isSyncingLiveMatch = liveSyncCount > 0;
  const syncQueueRef = useRef<Promise<string | null>>(Promise.resolve(null));

  const resolvePairTeamIds = useCallback(
    (overrideLeft?: string, overrideRight?: string): [string, string] | null => {
      const candidateLeft = overrideLeft || leftTeamId;
      const candidateRight = overrideRight || rightTeamId;
      const validIds = teams.map((t) => t.id).filter((id) => isUuid(id));

      let resolvedLeft = isUuid(candidateLeft)
        ? candidateLeft
        : (validIds[0] ?? "");
      let resolvedRight = isUuid(candidateRight)
        ? candidateRight
        : (validIds.find((id) => id !== resolvedLeft) ?? "");

      if (!resolvedLeft || !resolvedRight || resolvedLeft === resolvedRight) {
        const pair = validIds.slice(0, 2);
        if (pair.length < 2) return null;
        resolvedLeft = pair[0];
        resolvedRight = pair[1];
      }
      return [resolvedLeft, resolvedRight];
    },
    [leftTeamId, rightTeamId, teams]
  );

  const ensureLiveMatchId = useCallback(
    async (params: {
      nextLeft: number;
      nextRight: number;
      overrideLeftTeamId?: string;
      overrideRightTeamId?: string;
      knownMatchId?: string | null;
    }): Promise<string | null> => {
      const pair = resolvePairTeamIds(
        params.overrideLeftTeamId,
        params.overrideRightTeamId
      );
      if (!pair) return params.knownMatchId ?? activeMatchId;

      const [teamAId, teamBId] = pair;
      const runTask = async (): Promise<string | null> => {
        const targetId = params.knownMatchId ?? activeMatchId;
        setLiveSyncCount((c) => c + 1);
        try {
          const saved = await saveMatchResult(
            gameId,
            {
              match_id: targetId && isUuid(targetId) ? targetId : undefined,
              team_a_id: teamAId,
              team_b_id: teamBId,
              match_order: matchNumber,
              set_number: 1,
              team_a_score: Math.max(0, params.nextLeft),
              team_b_score: Math.max(0, params.nextRight),
              match_status: "live",
            },
            { apiBaseUrl }
          );
          if (saved?.id && saved.id !== activeMatchId) {
            setActiveMatchId(saved.id);
          }
          return saved?.id ?? targetId ?? null;
        } finally {
          setLiveSyncCount((c) => Math.max(0, c - 1));
        }
      };

      const chained = syncQueueRef.current.then(runTask, runTask);
      syncQueueRef.current = chained.catch(() => null);
      return chained;
    },
    [
      activeMatchId,
      apiBaseUrl,
      gameId,
      matchNumber,
      resolvePairTeamIds,
      setActiveMatchId,
    ]
  );

  const handleChangeLeftTeam = useCallback(
    (nextLeftTeamId: string) => {
      setLeftTeamId(nextLeftTeamId);
      if (activeMatchId && isUuid(activeMatchId)) {
        void ensureLiveMatchId({
          nextLeft: scoreLeft,
          nextRight: scoreRight,
          overrideLeftTeamId: nextLeftTeamId,
          knownMatchId: activeMatchId,
        });
      }
    },
    [activeMatchId, ensureLiveMatchId, scoreLeft, scoreRight, setLeftTeamId]
  );

  const handleChangeRightTeam = useCallback(
    (nextRightTeamId: string) => {
      setRightTeamId(nextRightTeamId);
      if (activeMatchId && isUuid(activeMatchId)) {
        void ensureLiveMatchId({
          nextLeft: scoreLeft,
          nextRight: scoreRight,
          overrideRightTeamId: nextRightTeamId,
          knownMatchId: activeMatchId,
        });
      }
    },
    [activeMatchId, ensureLiveMatchId, scoreLeft, scoreRight, setRightTeamId]
  );

  const handleSwipeSide = useCallback(
    (side: "left" | "right", delta: number) => {
      setErrorMessage(null);
      if (side === "left") {
        setScoreLeft((prev) => {
          const next = Math.max(0, prev + delta);
          if (next !== prev) {
            setAnimLeft((a) => ({
              dir: next > prev ? "up" : "down",
              tick: a.tick + 1,
            }));
            void ensureLiveMatchId({
              nextLeft: next,
              nextRight: scoreRight,
            }).catch((err) => {
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : "Не удалось обновить лайв-матч"
              );
            });
          }
          return next;
        });
      } else {
        setScoreRight((prev) => {
          const next = Math.max(0, prev + delta);
          if (next !== prev) {
            setAnimRight((a) => ({
              dir: next > prev ? "up" : "down",
              tick: a.tick + 1,
            }));
            void ensureLiveMatchId({
              nextLeft: scoreLeft,
              nextRight: next,
            }).catch((err) => {
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : "Не удалось обновить лайв-матч"
              );
            });
          }
          return next;
        });
      }
    },
    [
      ensureLiveMatchId,
      scoreLeft,
      scoreRight,
      setErrorMessage,
      setScoreLeft,
      setScoreRight,
    ]
  );

  return {
    animLeft,
    setAnimLeft,
    animRight,
    setAnimRight,
    isSyncingLiveMatch,
    ensureLiveMatchId,
    handleChangeLeftTeam,
    handleChangeRightTeam,
    handleSwipeSide,
  };
}