import React from "react";
import type { MatchTeam } from "./matchPage.types";
import { SwipeDigitZone } from "./SwipeDigitZone";

export interface ScoreAnimState {
  dir: "up" | "down" | "none";
  tick: number;
}

export interface MatchScoreboardSectionProps {
  teams: MatchTeam[];
  leftTeamId: string;
  rightTeamId: string;
  scoreLeft: number;
  scoreRight: number;
  animLeft: ScoreAnimState;
  animRight: ScoreAnimState;
  getTeamName: (teamId: string) => string;
  onChangeLeftTeam: (teamId: string) => void;
  onChangeRightTeam: (teamId: string) => void;
  onSwipeDelta: (side: "left" | "right", delta: number) => void;
}

export const MatchScoreboardSection: React.FC<MatchScoreboardSectionProps> = ({
  teams,
  leftTeamId,
  rightTeamId,
  scoreLeft,
  scoreRight,
  animLeft,
  animRight,
  getTeamName,
  onChangeLeftTeam,
  onChangeRightTeam,
  onSwipeDelta,
}) => {
  return (
    <>
      {/* Компактная область счёта с крупными цифрами */}
      <div className="d-flex align-items-center gap-2 mb-2">
        <div className="card bg-dark text-light border border-secondary flex-fill text-center py-1 px-2">
          <div className="small text-secondary fw-semibold text-truncate">
            {leftTeamId ? getTeamName(leftTeamId) : "—"}
          </div>
          <div style={{ fontSize: "2.6rem", lineHeight: 1.05 }} className="fw-bold">
            <SwipeDigitZone
              ariaLabel={`Счёт ${leftTeamId ? getTeamName(leftTeamId) : "левой команды"}`}
              value={scoreLeft}
              direction={animLeft.dir}
              animTick={animLeft.tick}
              onSwipeDelta={(delta) => onSwipeDelta("left", delta)}
            />
          </div>
        </div>
        <div className="fw-bold fs-4 text-secondary px-1">:</div>
        <div className="card bg-dark text-light border border-secondary flex-fill text-center py-1 px-2">
          <div className="small text-secondary fw-semibold text-truncate">
            {rightTeamId ? getTeamName(rightTeamId) : "—"}
          </div>
          <div style={{ fontSize: "2.6rem", lineHeight: 1.05 }} className="fw-bold">
            <SwipeDigitZone
              ariaLabel={`Счёт ${rightTeamId ? getTeamName(rightTeamId) : "правой команды"}`}
              value={scoreRight}
              direction={animRight.dir}
              animTick={animRight.tick}
              onSwipeDelta={(delta) => onSwipeDelta("right", delta)}
            />
          </div>
        </div>
      </div>

      {/* Выбор команд выпадающими списками слева и справа */}
      <div className="row g-2 mb-2">
        <div className="col-6">
          <select
            aria-label="Команда слева"
            className="form-select bg-dark text-light border-secondary fw-semibold"
            value={leftTeamId}
            onChange={(e) => onChangeLeftTeam(e.target.value)}
          >
            {teams.length === 0 ? (
              <option value="">Нет команд</option>
            ) : (
              teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))
            )}
          </select>
        </div>
        <div className="col-6">
          <select
            aria-label="Команда справа"
            className="form-select bg-dark text-light border-secondary fw-semibold"
            value={rightTeamId}
            onChange={(e) => onChangeRightTeam(e.target.value)}
          >
            {teams.length === 0 ? (
              <option value="">Нет команд</option>
            ) : (
              teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>
    </>
  );
};