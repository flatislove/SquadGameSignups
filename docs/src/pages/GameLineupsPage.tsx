import React, { useState } from "react";
import type { MatchPlayer, TeamCode } from "./GameMatchPage";

export interface GameLineupsPageProps {
  gameId: string;
  communityId: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const GameLineupsPage: React.FC<GameLineupsPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  onBack,
}) => {
  const [roster, setRoster] = useState<MatchPlayer[]>([
    { id: "p1", name: "Влад В.", username: "@uladzislau_v", team: "K1" },
    { id: "p2", name: "Игрок 2", username: null, team: "K1" },
    { id: "p3", name: "Игрок 3", username: null, team: "K2" },
    { id: "p4", name: "Игрок 4", username: null, team: "K2" },
  ]);
  const [isBalancing, setIsBalancing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const movePlayer = (playerId: string, targetTeam: TeamCode) => {
    setErrorMessage(null);
    setRoster((prev) =>
      prev.map((p) => (p.id === playerId ? { ...p, team: targetTeam } : p))
    );
  };

  const handleBalance = async () => {
    setErrorMessage(null);
    setIsBalancing(true);
    try {
      const normalizedBase = apiBaseUrl.replace(/\/+$/, "");
      if (normalizedBase) {
        const res = await fetch(`${normalizedBase}/games/${gameId}/balance`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ community_id: communityId }),
        });
        if (!res.ok) {
          throw new Error("Balance request failed");
        }
      }

      setRoster((prev) =>
        prev.map((p, idx) => ({
          ...p,
          team: idx % 2 === 0 ? "K1" : "K2",
        }))
      );
    } catch {
      setErrorMessage("Не удалось автоматически распределить составы.");
    } finally {
      setIsBalancing(false);
    }
  };

  const teamK1 = roster.filter((p) => p.team === "K1");
  const teamK2 = roster.filter((p) => p.team === "K2");

  return (
    <div className="container py-3 text-light" style={{ maxWidth: 540 }}>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light"
          onClick={onBack}
        >
          ← К матчу
        </button>
        <button
          type="button"
          className="btn btn-outline-info btn-sm"
          disabled={isBalancing}
          onClick={handleBalance}
        >
          {isBalancing ? "Распределение..." : "Распределить"}
        </button>
      </div>

      <h1 className="h5 fw-bold mb-3">Составы</h1>

      {errorMessage && (
        <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
      )}

      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">K1 ({teamK1.length})</div>
        <div className="d-grid gap-2">
          {teamK1.map((player) => (
            <div
              key={player.id}
              className="d-flex align-items-center justify-content-between border border-secondary rounded p-2"
            >
              <div>
                <div className="fw-semibold">{player.name}</div>
                {player.username && (
                  <div className="small text-secondary">{player.username}</div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-warning text-light"
                onClick={() => movePlayer(player.id, "K2")}
              >
                В K2 →
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">K2 ({teamK2.length})</div>
        <div className="d-grid gap-2">
          {teamK2.map((player) => (
            <div
              key={player.id}
              className="d-flex align-items-center justify-content-between border border-secondary rounded p-2"
            >
              <div>
                <div className="fw-semibold">{player.name}</div>
                {player.username && (
                  <div className="small text-secondary">{player.username}</div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-info text-light"
                onClick={() => movePlayer(player.id, "K1")}
              >
                ← В K1
              </button>
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary w-100 py-2 fw-semibold"
        onClick={onBack}
      >
        Сохранить и вернуться к матчу
      </button>
    </div>
  );
};