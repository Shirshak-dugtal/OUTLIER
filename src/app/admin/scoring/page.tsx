import Link from "next/link";
import { notFound } from "next/navigation";
import {
  currentDateKey,
  formatArenaDate,
  parseDateKey,
  shiftDateKey,
} from "@/lib/dates";
import { requirePlayer } from "@/lib/auth";
import { isAdminPlayer } from "@/lib/admin";
import { AUDIT_ACTIONS, listAuditEvents, recordAuditEvent } from "@/server/audit";
import { getScoringAdminData } from "@/server/scoring-admin";
import { GameMark } from "@/components/GameMark";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Scoring admin",
  robots: { index: false, follow: false },
};

function formatPct(value: number): string {
  return `${value.toFixed(1)}%`;
}

function auditActionLabel(action: string): string {
  if (action === AUDIT_ACTIONS.scoringView) return "Scoring view opened";
  if (action === AUDIT_ACTIONS.roleGrant) return "Admin role granted";
  if (action === AUDIT_ACTIONS.roleRevoke) return "Admin role revoked";
  return action;
}

function formatUtc(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(iso));
}

function sourceLabel(source: "LIVE" | "PRIOR", projected: boolean): string {
  if (source === "LIVE") return projected ? "Live projection" : "Live snapshot";
  return projected ? "Prior fallback projection" : "Prior fallback snapshot";
}

export default async function ScoringAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const player = await requirePlayer();
  if (!isAdminPlayer(player)) notFound();

  const today = currentDateKey();
  const { date } = await searchParams;

  let dateKey = today;
  if (date) {
    try {
      parseDateKey(date);
      dateKey = date > today ? today : date;
    } catch {
      dateKey = today;
    }
  }

  const data = await getScoringAdminData(dateKey);
  await recordAuditEvent({
    actorId: player.id,
    actorHandle: player.handle,
    action: AUDIT_ACTIONS.scoringView,
    target: dateKey,
    metadata: { path: "/admin/scoring" },
  });
  const auditEvents = await listAuditEvents(25);
  const previousDate = shiftDateKey(dateKey, -1);
  const nextDate = shiftDateKey(dateKey, 1);
  const canGoForward = dateKey < today;

  return (
    <main className="page">
      <div className="container">
        <section className="hero" style={{ marginBottom: 24 }}>
          <div>
            <p className="eyebrow">Scoring operations</p>
            <h1>
              Every crowd.
              <br />
              <span>Every snapshot.</span>
            </h1>
            <p>
              Inspect the valid-answer sample behind each question, see whether scoring uses the
              live crowd or the prior fallback, and read the immutable distribution written at
              finalisation. Counts include valid accepted answers only.
            </p>
          </div>
          <div className="hero-meta">
            <span className="date-pill">{formatArenaDate(dateKey)}</span>
            <span
              className={`score-state score-state-${data.isClosed ? "final" : "provisional"}`}
            >
              {data.isClosed ? "Closed window" : "Open window"}
            </span>
          </div>
        </section>

        <div className="date-nav">
          <Link
            href={`/admin/scoring?date=${previousDate}`}
            className="btn btn-ghost btn-small"
          >
            ← {previousDate}
          </Link>
          <form method="get" action="/admin/scoring" className="date-jump">
            <label htmlFor="scoring-admin-date" className="sr-only">
              Scoring date
            </label>
            <input
              id="scoring-admin-date"
              type="date"
              name="date"
              defaultValue={dateKey}
              max={today}
            />
            <button type="submit" className="btn btn-ghost btn-small">
              Go
            </button>
          </form>
          {canGoForward ? (
            <Link
              href={`/admin/scoring?date=${nextDate}`}
              className="btn btn-ghost btn-small"
            >
              {nextDate} →
            </Link>
          ) : (
            <span className="btn btn-ghost btn-small is-disabled">Today</span>
          )}
          {dateKey !== today && (
            <Link href="/admin/scoring" className="link-arrow">
              Back to today
            </Link>
          )}
        </div>

        <section className="admin-summary" aria-label="Scoring summary">
          <div className="stat">
            <span className="stat-label">Valid answers</span>
            <span className="stat-value">{data.totals.liveValid}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Snapshotted questions</span>
            <span className="stat-value">
              {data.totals.snapshotted} <small>/ {data.totals.questions}</small>
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Live source</span>
            <span className="stat-value">{data.totals.liveSource}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Prior fallback</span>
            <span className="stat-value">{data.totals.priorSource}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Finalized challenges</span>
            <span className="stat-value">
              {data.totals.finalizedChallenges} <small>/ 4</small>
            </span>
          </div>
        </section>

        <p className="note-box admin-note">
          Each question needs at least 10 valid answers to use the live crowd. Below that
          threshold the fixed prior shares are used, while the raw valid-answer count is still
          recorded. Open questions show a projection and are not immutable until the UTC window
          closes and finalisation writes the snapshot.
        </p>

        <section className="admin-challenge admin-audit" aria-label="Recent audit events">
          <div className="admin-challenge-head">
            <div>
              <h2>Audit trail</h2>
              <p>Append-only record of admin access and role changes.</p>
            </div>
            <span className="chip">Latest {auditEvents.length}</span>
          </div>
          <div className="admin-question-body">
            {auditEvents.length === 0 ? (
              <p className="admin-question-meta">No audit events recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="board-table audit-table">
                  <thead>
                    <tr>
                      <th>Time (UTC)</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditEvents.map((event) => (
                      <tr key={event.id}>
                        <td>{formatUtc(event.createdAt.toISOString())}</td>
                        <td>{event.actorHandle}</td>
                        <td title={event.action}>{auditActionLabel(event.action)}</td>
                        <td className="admin-muted">{event.target ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <div className="admin-challenges">
          {data.challenges.map((challenge) => (
            <section className="admin-challenge" key={challenge.gameId}>
              <div className="admin-challenge-head">
                <div className="play-game">
                  <GameMark gameId={challenge.gameId} />
                  <div>
                    <h2>{challenge.game.name}</h2>
                    <p>
                      {challenge.questionCount} questions ·{" "}
                      {challenge.finalizedAt
                        ? `Finalized ${formatUtc(challenge.finalizedAt)}`
                        : "Open — awaiting close"}
                    </p>
                  </div>
                </div>
                <div className="chip-row">
                  <span
                    className={`status-chip ${
                      challenge.status === "FINALIZED"
                        ? "status-completed"
                        : "status-in-progress"
                    }`}
                  >
                    {challenge.status === "FINALIZED" ? "Finalized" : "Open"}
                  </span>
                  <span className="chip">
                    {challenge.snapshotCount} / {challenge.questionCount} snapshots
                  </span>
                  <span className="chip">{challenge.liveValid} valid answers</span>
                  <span className="chip chip-score-final">
                    LIVE {challenge.liveSourceCount}
                  </span>
                  <span className="chip chip-score-provisional">
                    PRIOR {challenge.priorSourceCount}
                  </span>
                </div>
              </div>

              <div className="admin-question-list">
                {challenge.questions.map((question) => (
                  <details
                    className="admin-question"
                    key={`${challenge.gameId}-${question.index}`}
                    open={question.index === 0}
                  >
                    <summary className="admin-question-summary">
                      <div className="admin-question-title">
                        <span className="admin-question-number">Q{question.index + 1}</span>
                        <div>
                          <h3>{question.prompt}</h3>
                          <p>
                            {question.category} · {question.era} · current valid sample:{" "}
                            {question.liveValid} / {question.minSample} minimum
                          </p>
                        </div>
                      </div>
                      <div className="chip-row">
                        <span
                          className={`source-badge source-${
                            question.source === "LIVE" ? "live" : "prior"
                          }`}
                        >
                          {sourceLabel(question.source, question.isProjected)}
                        </span>
                        <span className="chip">
                          {question.snapshot
                            ? `Snapshot ${question.snapshot.totalValid} valid`
                            : "Not snapshotted"}
                        </span>
                        {question.snapshot && (
                          <span className="chip">
                            {question.snapshot.scoringVersion}
                          </span>
                        )}
                      </div>
                    </summary>

                    <div className="admin-question-body">
                      <div className="admin-question-meta">
                        {question.snapshot ? (
                          <span>
                            Immutable snapshot written{" "}
                            {formatUtc(question.snapshot.finalizedAt)}
                          </span>
                        ) : data.isClosed ? (
                          <span>
                            Closed window — this projection has not been written to a snapshot.
                          </span>
                        ) : (
                          <span>
                            Projection only. Counts and points can change until the UTC close.
                          </span>
                        )}
                        {question.snapshot && (
                          <span>
                            Snapshot count: {question.snapshot.totalValid} valid · Source:{" "}
                            {question.snapshot.source}
                          </span>
                        )}
                      </div>

                      <div className="table-wrap">
                        <table className="board-table admin-table">
                          <thead>
                            <tr>
                              <th>Accepted answer</th>
                              <th className="num">Valid count</th>
                              <th className="num">Prior share</th>
                              <th className="num">Share used</th>
                              <th className="num">Points</th>
                            </tr>
                          </thead>
                          <tbody>
                            {question.answers.map((answer) => (
                              <tr key={answer.acceptedAnswerId}>
                                <td>{answer.canonicalLabel}</td>
                                <td className="num">
                                  {answer.count}
                                  {answer.liveCount !== answer.count && (
                                    <small className="admin-live-diff">
                                      {" "}
                                      live {answer.liveCount}
                                    </small>
                                  )}
                                </td>
                                <td className="num admin-muted">
                                  {formatPct(answer.priorSharePct)}
                                </td>
                                <td className="num">
                                  <strong>{formatPct(answer.popularityPct)}</strong>
                                </td>
                                <td className="num">
                                  <strong>{answer.points}</strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
