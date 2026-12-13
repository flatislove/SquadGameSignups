import { useCallback, useMemo, useState } from "react";
import { ensureSessionToken } from "../../features/auth/session-store";
import { createSubstitution } from "../../features/match-tracker/match-tracker.api";
import {
  isUuid,
  type MatchPlayer,
  type SubstitutionRecord,
} from "./matchPage.types";

interface UseMatchSubstitutionsParams {
  gameId: string;
  apiBaseUrl: string;
  token?: string;
  matchNumber: number;
  scoreLeft: number;
  scoreRight: number;
  players: MatchPlayer[];
  setPlayers: React.Dispatch<React.SetStateAction<MatchPlayer[]>>;
  activePlayer: MatchPlayer | null;
  setActivePlayer: React.Dispatch<React.SetStateAction<MatchPlayer | null>>;
  setSubMode: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveMatchId: (id: string | null) => void;
  ensureLiveMatchId: (params: {
    nextLeft: number;
    nextRight: number;
    overrideLeftTeamId?: string;
    overrideRightTeamId?: string;
    knownMatchId?: string | null;
  }) => Promise<string | null>;
  setErrorMessage: (msg: string | null) => void;
}

export function useMatchSubstitutions({
  gameId,
  apiBaseUrl,
  token,
  matchNumber,
  scoreLeft,
  scoreRight,
  players,
  setPlayers,
  activePlayer,
  setActivePlayer,
  setSubMode,
  setActiveMatchId,
  ensureLiveMatchId,
  setErrorMessage,
}: UseMatchSubstitutionsParams) {
  const [substitutions, setSubstitutions] = useState<SubstitutionRecord[]>([]);

  const benchPlayers = useMemo(() => {
    if (!activePlayer) return [];
    const currentRosterIds = new Set(
      players
        .filter((p) => p.teamId === activePlayer.teamId)
        .map((p) => p.id)
    );
    return players.filter(
      (p) => p.id !== activePlayer.id && !currentRosterIds.has(p.id)
    );
  }, [players, activePlayer]);

  const activePlayerSubstitution = useMemo(() => {
    if (!activePlayer?.isSubstitute || !activePlayer.replacedPlayerId) {
      return null;
    }
    return (
      substitutions.find(
        (s) =>
          s.incomingPlayerId === activePlayer.id &&
          s.outgoingPlayerId === activePlayer.replacedPlayerId
      ) ?? {
        id: `sub-${activePlayer.id}-${activePlayer.replacedPlayerId}`,
        teamId: activePlayer.teamId,
        outgoingPlayerId: activePlayer.replacedPlayerId,
        outgoingPlayerName: activePlayer.replacedPlayerName ?? "Игрок основы",
        incomingPlayerId: activePlayer.id,
        incomingPlayerName: activePlayer.name,
        playedMostOfGame: Boolean(activePlayer.playedMostOfGameAsSub),
      }
    );
  }, [activePlayer, substitutions]);

  const handleSubstitute = useCallback(
    async (replacement: MatchPlayer) => {
      if (!activePlayer) return;
      const outgoing = activePlayer;
      const targetTeamId = outgoing.teamId;

      const subRecord: SubstitutionRecord = {
        id: `sub-${crypto.randomUUID()}`,
        teamId: targetTeamId,
        outgoingPlayerId: outgoing.id,
        outgoingPlayerName: outgoing.name,
        incomingPlayerId: replacement.id,
        incomingPlayerName: replacement.name,
        playedMostOfGame: false,
      };

      setPlayers((prev) =>
        prev.map((p) => {
          if (p.id === outgoing.id) {
            return {
              ...p,
              teamId: replacement.teamId,
              isSubstitute: false,
              replacedPlayerId: null,
              replacedPlayerName: null,
              playedMostOfGameAsSub: false,
            };
          }
          if (p.id === replacement.id) {
            return {
              ...p,
              teamId: targetTeamId,
              isSubstitute: true,
              replacedPlayerId: outgoing.id,
              replacedPlayerName: outgoing.name,
              playedMostOfGameAsSub: false,
            };
          }
          return p;
        })
      );

      setSubstitutions((prev) => [
        ...prev.filter(
          (s) =>
            s.incomingPlayerId !== outgoing.id &&
            s.incomingPlayerId !== replacement.id &&
            s.outgoingPlayerId !== replacement.id
        ),
        subRecord,
      ]);

      setActivePlayer(null);
      setSubMode(false);

      if (
        isUuid(targetTeamId) &&
        isUuid(outgoing.id) &&
        isUuid(replacement.id)
      ) {
        try {
          const authToken = await ensureSessionToken(token);
          const resolvedMatchId = await ensureLiveMatchId({
            nextLeft: scoreLeft,
            nextRight: scoreRight,
          });
          const createdSub = await createSubstitution(
            gameId,
            {
              match_id:
                resolvedMatchId && isUuid(resolvedMatchId)
                  ? resolvedMatchId
                  : undefined,
              match_order: matchNumber,
              team_id: targetTeamId,
              outgoing_player_id: outgoing.id,
              incoming_player_id: replacement.id,
              played_full_set: false,
              credit_player_id: outgoing.id,
            },
            { apiBaseUrl, token: authToken || undefined }
          );
          if (createdSub.match_id) {
            setActiveMatchId(createdSub.match_id);
          }
        } catch (err) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Не удалось сохранить замену в БД"
          );
        }
      }
    },
    [
      activePlayer,
      apiBaseUrl,
      ensureLiveMatchId,
      gameId,
      matchNumber,
      scoreLeft,
      scoreRight,
      setActiveMatchId,
      setActivePlayer,
      setErrorMessage,
      setPlayers,
      setSubMode,
      token,
    ]
  );

  const handleRevertSubstitution = useCallback(() => {
    if (
      !activePlayer?.isSubstitute ||
      !activePlayer.replacedPlayerId
    ) {
      return;
    }
    const substitutePlayer = activePlayer;
    const starterId = substitutePlayer.replacedPlayerId;
    const starterPlayer = players.find((p) => p.id === starterId);
    const starterTeamId = starterPlayer?.teamId ?? substitutePlayer.teamId;

    setPlayers((prev) =>
      prev.map((p) => {
        if (p.id === substitutePlayer.id) {
          return {
            ...p,
            teamId: starterTeamId,
            isSubstitute: false,
            replacedPlayerId: null,
            replacedPlayerName: null,
            playedMostOfGameAsSub: false,
          };
        }
        if (p.id === starterId) {
          return {
            ...p,
            teamId: substitutePlayer.teamId,
            isSubstitute: false,
            replacedPlayerId: null,
            replacedPlayerName: null,
            playedMostOfGameAsSub: false,
          };
        }
        return p;
      })
    );

    setSubstitutions((prev) =>
      prev.filter(
        (s) =>
          !(
            s.incomingPlayerId === substitutePlayer.id &&
            s.outgoingPlayerId === starterId
          )
      )
    );

    setActivePlayer(null);
    setSubMode(false);
  }, [activePlayer, players, setActivePlayer, setPlayers, setSubMode]);

  const handleToggleSubPlayedMostOfGame = useCallback(
    (subId: string, playedMostOfGame: boolean) => {
      setSubstitutions((prev) => {
        const target = prev.find((s) => s.id === subId);
        if (target) {
          setPlayers((playersPrev) =>
            playersPrev.map((p) =>
              p.id === target.incomingPlayerId
                ? { ...p, playedMostOfGameAsSub: playedMostOfGame }
                : p
            )
          );
        }
        return prev.map((s) =>
          s.id === subId ? { ...s, playedMostOfGame } : s
        );
      });
    },
    [setPlayers]
  );

  const resetSubstitutions = useCallback(() => {
    setSubstitutions([]);
  }, []);

  return {
    substitutions,
    benchPlayers,
    activePlayerSubstitution,
    handleSubstitute,
    handleRevertSubstitution,
    handleToggleSubPlayedMostOfGame,
    resetSubstitutions,
  };
}
