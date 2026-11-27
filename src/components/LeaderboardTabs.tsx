"use client";

import { useState } from "react";
import { GAMES, GAME_IDS, type GameId } from "@/lib/games";
import type {
  CombinedLeaderboard,
  CombinedLeaderboardRow,
  GameLeaderboard,
  GameLeaderboardRow,
  LeaderboardPayload,
  ScoreStatus,
} from "@/lib/types";

type TabId = "COMBINED" | GameId;

function ScoreStateChip({ status }: { status: ScoreStatus }) {
  return (
    <span className={`chip chip-score chip-score-${status.toLowerCase()}`}>
      {status === "FINAL" ? "Final scores" : "Provisional scores"}
    </span>
  );
}

function PlayerCell({
  row,
}: {
  row: GameLeaderboardRow | CombinedLeaderboardRow;
}) {
  return (
    <div className="player-cell">
      <span className="player-avatar">{row.displayName.slice(0, 1)}</span>
      <span>
        <span className="player-name">{row.displayName}</span>
        {row.isCurrentPlayer && <span className="you-tag">You</span>}
        <span className="player-handle" style={{ display: "block" }}>
          @{row.handle}
        </span>
      </span>
    </div>
  );
}

function statusNote(status: ScoreStatus): string {
  return status === "FINAL"
    ? "Finalised: every accepted answer was scored from the same immutable crowd snapshot. Ties break on accepted answers, then display name — never submission time."
    : "Provisional: scores use the fixed historical crowd while the window is open. After 00:00 UTC every player is rescored from the same actual crowd distribution.";
}

function CombinedTable({ board }: { board: CombinedLeaderboard }) {
  if (board.rows.length === 0) {
    return (
      <div className="board-empty">
        <strong>No combined results yet.</strong>
        Complete at least one challenge to enter the combined board.
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table className="board-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Player</th>
            <th className="num">Challenges</th>
            <th className="num">Score</th>
            <th className="num">Accepted</th>
          </tr>
        </thead>
        <tbody>
          {board.rows.map((row) => (
            <tr key={row.playerId} className={row.isCurrentPlayer ? "is-me" : undefined}>
              <td className={`rank-num ${row.rank <= 3 ? "top" : ""}`}>#{row.rank}</td>
              <td>
                <PlayerCell row={row} />
              </td>
              <td className="num mono">
                {row.completedCount} / {row.totalGames}
              </td>
              <td className="num mono">
                {row.score}
                <span className="text-muted"> / {board.maxScore}</span>
              </td>
              <td className="num mono">
                {row.correctCount}
                <span className="text-muted"> / {row.totalQuestions}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GameTable({ board }: { board: GameLeaderboard }) {
  if (board.rows.length === 0) {
    return (
      <div className="board-empty">
        <strong>No completed runs yet.</strong>
        Finish the {board.game.name} challenge to take the first spot.
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table className="board-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Player</th>
            <th className="num">Score</th>
            <th className="num">Accepted</th>
          </tr>
        </thead>
        <tbody>
          {board.rows.map((row) => (
            <tr key={row.playerId} className={row.isCurrentPlayer ? "is-me" : undefined}>
              <td className={`rank-num ${row.rank <= 3 ? "top" : ""}`}>#{row.rank}</td>
              <td>
                <PlayerCell row={row} />
              </td>
              <td className="num mono">{row.score}</td>
              <td className="num mono">
                {row.correctCount}
                <span className="text-muted"> / {row.totalQuestions}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardTabs({ payload }: { payload: LeaderboardPayload }) {
  const [active, setActive] = useState<TabId>("COMBINED");

  const tabs: { id: TabId; label: string }[] = [
    { id: "COMBINED", label: "Combined" },
    ...GAME_IDS.map((gameId) => ({ id: gameId, label: GAMES[gameId].name })),
  ];

  const activeGame = active === "COMBINED" ? null : payload.games[active];

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Leaderboard scopes">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            className={`tab ${active === tab.id ? "is-active" : ""}`}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {active === "COMBINED" ? (
        <section className="board-panel">
          <div className="board-head">
            <div>
              <h2>Combined OUTLIER</h2>
              <p>
                {payload.combined.totalPlayers} ranked player
                {payload.combined.totalPlayers === 1 ? "" : "s"} · max{" "}
                {payload.combined.maxScore} points · you are{" "}
                {payload.combined.currentPlayerRank
                  ? `#${payload.combined.currentPlayerRank}`
                  : "unranked"}
              </p>
            </div>
            <div className="chip-row">
              <ScoreStateChip status={payload.combined.scoreStatus} />
              <span className="chip">Completed challenges only</span>
            </div>
          </div>
          <div className="board-note">{payload.combined.rule}</div>
          <div className="board-note board-note-quiet">
            {statusNote(payload.combined.scoreStatus)}
          </div>
          <CombinedTable board={payload.combined} />
        </section>
      ) : (
        <section className="board-panel">
          <div className="board-head">
            <div>
              <h2>{activeGame?.game.name} leaderboard</h2>
              <p>
                {activeGame?.totalPlayers} completed run
                {activeGame?.totalPlayers === 1 ? "" : "s"} · you are{" "}
                {activeGame?.currentPlayerRank
                  ? `#${activeGame.currentPlayerRank}`
                  : "unranked"}
              </p>
            </div>
            <div className="chip-row">
              {activeGame && <ScoreStateChip status={activeGame.scoreStatus} />}
              <span className="chip">7 free-text questions</span>
            </div>
          </div>
          <div className="board-note">
            {activeGame ? statusNote(activeGame.scoreStatus) : ""} Only completed challenges are
            ranked.
          </div>
          {activeGame && <GameTable board={activeGame} />}
        </section>
      )}
    </>
  );
}
