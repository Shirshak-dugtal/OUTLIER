import type { CSSProperties } from "react";
import Link from "next/link";
import { currentDateKey, formatArenaDate, nextUtcReset } from "@/lib/dates";
import { requirePlayer } from "@/lib/auth";
import { MAX_COMBINED_SCORE, SCORING } from "@/lib/games";
import type { ChallengeCard } from "@/lib/types";
import { getDashboardData } from "@/server/dashboard";
import { GameMark } from "@/components/GameMark";
import { ResetCountdown } from "@/components/ResetCountdown";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<ChallengeCard["status"], string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

function ChallengeCardView({ card }: { card: ChallengeCard }) {
  const percentage = Math.round((card.answeredCount / card.totalQuestions) * 100);
  const scoreLabel =
    card.status === "NOT_STARTED"
      ? "Score"
      : card.scoreStatus === "FINAL"
        ? "Final score"
        : "Provisional score";
  const cta =
    card.status === "COMPLETED"
      ? "View result"
      : card.status === "IN_PROGRESS"
        ? "Continue challenge"
        : "Play challenge";

  const style = {
    "--game-accent": card.game.accent,
    "--game-soft": card.game.accentSoft,
  } as CSSProperties;

  return (
    <Link
      href={`/play/${card.game.id}`}
      className={`challenge-card ${card.status === "COMPLETED" ? "is-done" : ""}`}
      style={style}
    >
      <div className="card-head">
        <GameMark gameId={card.game.id} />
        <span className={`status-chip status-${card.status.toLowerCase().replace("_", "-")}`}>
          {STATUS_LABELS[card.status]}
        </span>
      </div>

      <div className="card-title">
        <h2>{card.game.name}</h2>
        <p>{card.game.tagline}</p>
      </div>

      <div className="card-meta-line">
        <span>{card.totalQuestions} questions</span>
        <span className="dot" />
        <span>{SCORING.timeLimitMs / 1000}s each</span>
        <span className="dot" />
        <span>{card.game.category}</span>
      </div>

      <div className="card-stats">
        <div className="stat">
          <span className="stat-label">{scoreLabel}</span>
          <span className="stat-value">
            {card.score}
            <small> / {card.maxScore}</small>
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Daily rank</span>
          <span className="stat-value">{card.rank ? `#${card.rank}` : "—"}</span>
        </div>
      </div>

      <div className="card-progress">
        <div className="progress-labels">
          <span>
            {card.answeredCount} / {card.totalQuestions} answered
          </span>
          <span>{percentage}%</span>
        </div>
        <div className="bar-track">
          <div className="bar-fill" style={{ width: `${percentage}%` }} />
        </div>
      </div>

      <div className="card-cta">
        <span>{cta}</span>
        <span className="cta-arrow" aria-hidden="true">
          →
        </span>
      </div>
    </Link>
  );
}

export default async function DashboardPage() {
  const player = await requirePlayer();
  const dateKey = currentDateKey();
  const data = await getDashboardData(player.id, dateKey);
  const { combined, cards } = data;

  return (
    <main className="page">
      <div className="container">
        <section className="hero">
          <div>
            <p className="eyebrow">Today on OUTLIER</p>
            <h1>
              Four arenas.
              <br />
              <span>One shot per day.</span>
            </h1>
            <p>
              Seven free-text questions per challenge. Thirty seconds per question, enforced by
              the server. Type any accepted answer — the rarer your answer, the more it scores.
              Play any arena independently; the combined result unlocks when all four are complete.
            </p>
          </div>
          <div className="hero-meta">
            <span className="date-pill">{formatArenaDate(dateKey)}</span>
            <span className="score-state score-state-provisional">Provisional until 00:00 UTC</span>
            <ResetCountdown resetAt={nextUtcReset().toISOString()} />
          </div>
        </section>

        <section className={`combined-panel ${combined.allCompleted ? "is-complete" : ""}`}>
          <div className="combined-main">
            <div className="progress-pips" aria-hidden="true">
              {cards.map((card) => (
                <span
                  key={card.game.id}
                  className={`pip ${card.status === "COMPLETED" ? "done" : ""}`}
                />
              ))}
            </div>
            <div className="combined-score">
              <strong>
                {combined.completedCount} / {combined.totalGames}
              </strong>
              <span>Challenges complete</span>
            </div>
            <div className="combined-copy">
              <h2>
                {combined.allCompleted ? "Combined result unlocked" : "Your daily progress"}
              </h2>
              <p>
                {combined.allCompleted
                  ? `All four challenges complete. Combined score: ${combined.totalScore} of ${MAX_COMBINED_SCORE}, with ${combined.totalCorrect} accepted answers out of ${combined.totalQuestions}.`
                  : `${combined.totalGames - combined.completedCount} challenge${
                      combined.totalGames - combined.completedCount === 1 ? "" : "s"
                    } left today. Only completed challenges count toward the combined leaderboard.`}
              </p>
            </div>
          </div>

          <div className="combined-main">
            <div className="combined-score">
              <strong>
                {combined.totalScore}
                <span style={{ fontSize: "0.85rem" }}> / {combined.maxScore}</span>
              </strong>
              <span>
                {combined.scoreStatus === "FINAL"
                  ? "Final combined points"
                  : "Provisional combined points"}
              </span>
            </div>
            <div className="combined-score">
              <strong>{combined.rank ? `#${combined.rank}` : "—"}</strong>
              <span>Combined rank</span>
            </div>
            <Link href="/leaderboard" className="link-arrow">
              All leaderboards →
            </Link>
          </div>
        </section>

        <div className="section-head">
          <div>
            <h2>Today&apos;s challenges</h2>
            <p>Each arena has its own questions, progress, score and leaderboard.</p>
          </div>
          <span className="chip">28 questions total</span>
        </div>

        <section className="challenge-grid" aria-label="Daily challenges">
          {cards.map((card) => (
            <ChallengeCardView key={card.game.id} card={card} />
          ))}
        </section>

        <div className="section-head">
          <div>
            <h2>How rarity scoring works</h2>
          </div>
        </div>
        <p className="note-box">
          Every question is free text with a closed registry of accepted answers and aliases.
          Valid answers earn up to 1,000 points: common answers earn less, rare answers earn more.
          While the window is open, scores are provisional and use fixed historical crowd shares.
          After 00:00 UTC, all players are rescored from the same final crowd distribution —
          answering first never gives an advantage. The combined leaderboard counts completed
          challenges only; unfinished challenges contribute zero and do not count toward your
          four-challenge total.
        </p>
      </div>
    </main>
  );
}
