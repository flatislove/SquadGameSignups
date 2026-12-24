import { useCallback, useEffect, useRef, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import { saveMatchResult } from "../../features/match-tracker/match-tracker.api";
import { isUuid, type MatchTeam } from "./matchPage.types";
import type { ScoreAnimState } from "./MatchScoreboardSection";

export function useLiveMatchSync({
  gameId,
  apiBaseUrl = "",
  token,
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
  token?: string;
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
  const latestMatchIdRef = useRef<string | null>(activeMatchId);
  const leftTeamIdRef = useRef<string>(leftTeamId);
  const rightTeamIdRef = useRef<string>(rightTeamId);
  const scoreLeftRef = useRef<number>(scoreLeft);
  const scoreRightRef = useRef<number>(scoreRight);

  useEffect(() => {
    latestMatchIdRef.current = activeMatchId;
  }, [activeMatchId]);

  useEffect(() => {
    leftTeamIdRef.current = leftTeamId;
  }, [leftTeamId]);

  useEffect(() => {
    rightTeamIdRef.current = rightTeamId;
  }, [rightTeamId]);

  useEffect(() => {
    scoreLeftRef.current = scoreLeft;
  }, [scoreLeft]);

  useEffect(() => {
    scoreRightRef.current = scoreRight;
  }, [scoreRight]);

  const resolvePairTeamIds = useCallback(
    (overrideLeft?: string, overrideRight?: string): [string, string] | null => {
      const candidateLeft = overrideLeft || leftTeamIdRef.current;
      const candidateRight = overrideRight || rightTeamIdRef.current;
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
    [teams]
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
      const explicitMatchId =
        params.knownMatchId !== undefined
          ? params.knownMatchId
          : latestMatchIdRef.current;

      if (!pair) return explicitMatchId;

      const [teamAId, teamBId] = pair;
      const targetLeft = Math.max(0, params.nextLeft);
      const targetRight = Math.max(0, params.nextRight);

      const runTask = async (): Promise<string | null> => {
        const targetId = latestMatchIdRef.current ?? explicitMatchId;
        setLiveSyncCount((c) => c + 1);
        try {
          const sessionToken =
            (token && token.trim()) || getSessionToken() || undefined;
          const saved = await saveMatchResult(
            gameId,
            {
              match_id: targetId && isUuid(targetId) ? targetId : undefined,
              team_a_id: teamAId,
              team_b_id: teamBId,
              match_order: matchNumber,
              team_a_score: targetLeft,
              team_b_score: targetRight,
              match_status: "live",
            },
            { apiBaseUrl, token: sessionToken }
          );
          const resolvedId = saved?.id ?? targetId ?? null;
          if (resolvedId) {
            latestMatchIdRef.current = resolvedId;
            setActiveMatchId(resolvedId);
          }
          return resolvedId;
        } finally {
          setLiveSyncCount((c) => Math.max(0, c - 1));
        }
      };

      const chained = syncQueueRef.current.then(runTask, runTask);
      syncQueueRef.current = chained.catch(() => latestMatchIdRef.current);
      return chained;
    },
    [apiBaseUrl, gameId, matchNumber, resolvePairTeamIds, setActiveMatchId, token]
  );

  const handleChangeTeamSide = useCallback(
    (side: "left" | "right", nextTeamId: string) => {
      if (side === "left") {
        leftTeamIdRef.current = nextTeamId;
        setLeftTeamId(nextTeamId);

        let nextRight = rightTeamIdRef.current;
        if (nextRight === nextTeamId) {
          const validTeamIds = teams.map((t) => t.id).filter((id) => isUuid(id));
          const altRight =
            validTeamIds.find((id) => id !== nextTeamId) ??
            teams.find((t) => t.id !== nextTeamId)?.id;
          if (altRight) {
            nextRight = altRight;
            rightTeamIdRef.current = altRight;
            setRightTeamId(altRight);
          }
        }

        const currentId = latestMatchIdRef.current;
        if (currentId && isUuid(currentId)) {
          void ensureLiveMatchId({
            nextLeft: scoreLeftRef.current,
            nextRight: scoreRightRef.current,
            overrideLeftTeamId: nextTeamId,
            overrideRightTeamId: nextRight,
            knownMatchId: currentId,
          }).catch((err) => {
            setErrorMessage(
              err instanceof Error ? err.message : "Не удалось обновить команды матча"
            );
          });
        }
        return;
      }

      rightTeamIdRef.current = nextTeamId;
      setRightTeamId(nextTeamId);

      let nextLeft = leftTeamIdRef.current;
      if (nextLeft === nextTeamId) {
        const validTeamIds = teams.map((t) => t.id).filter((id) => isUuid(id));
        const altLeft =
          validTeamIds.find((id) => id !== nextTeamId) ??
          teams.find((t) => t.id !== nextTeamId)?.id;
        if (altLeft) {
          nextLeft = altLeft;
          leftTeamIdRef.current = altLeft;
          setLeftTeamId(altLeft);
        }
      }

      const currentId = latestMatchIdRef.current;
      if (currentId && isUuid(currentId)) {
        void ensureLiveMatchId({
          nextLeft: scoreLeftRef.current,
          nextRight: scoreRightRef.current,
          overrideLeftTeamId: nextLeft,
          overrideRightTeamId: nextTeamId,
          knownMatchId: currentId,
        }).catch((err) => {
          setErrorMessage(
            err instanceof Error ? err.message : "Не удалось обновить команды матча"
          );
        });
      }
    },
    [ensureLiveMatchId, setErrorMessage, setLeftTeamId, setRightTeamId, teams]
  );

  const handleChangeLeftTeam = useCallback(
    (nextLeftTeamId: string) => handleChangeTeamSide("left", nextLeftTeamId),
    [handleChangeTeamSide]
  );

  const handleChangeRightTeam = useCallback(
    (nextRightTeamId: string) => handleChangeTeamSide("right", nextRightTeamId),
    [handleChangeTeamSide]
  );

  const handleSwipeSide = useCallback(
    (side: "left" | "right", delta: number) => {
      setErrorMessage(null);
      const isLeft = side === "left";
      const prev = isLeft ? scoreLeftRef.current : scoreRightRef.current;
      const next = Math.max(0, prev + delta);
      if (next === prev) return;

      const nextLeft = isLeft ? next : scoreLeftRef.current;
      const nextRight = isLeft ? scoreRightRef.current : next;

      if (isLeft) {
        scoreLeftRef.current = next;
        setScoreLeft(next);
        setAnimLeft((a) => ({
          dir: next > prev ? "up" : "down",
          tick: a.tick + 1,
        }));
      } else {
        scoreRightRef.current = next;
        setScoreRight(next);
        setAnimRight((a) => ({
          dir: next > prev ? "up" : "down",
          tick: a.tick + 1,
        }));
      }

      void ensureLiveMatchId({ nextLeft, nextRight }).catch((err) => {
        setErrorMessage(
          err instanceof Error ? err.message : "Не удалось обновить лайв-матч"
        );
      });
    },
    [ensureLiveMatchId, setErrorMessage, setScoreLeft, setScoreRight]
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
