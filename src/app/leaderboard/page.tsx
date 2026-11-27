import Link from "next/link";
import {
  currentDateKey,
  formatArenaDate,
  nextUtcReset,
  parseDateKey,
  shiftDateKey,
} from "@/lib/dates";
import { requirePlayer } from "@/lib/auth";
import { getLeaderboardPayload } from "@/server/leaderboards";
import { LeaderboardTabs } from "@/components/LeaderboardTabs";
import { ResetCountdown } from "@/components/ResetCountdown";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Leaderboards",
};

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const player = await requirePlayer();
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

  const payload = await getLeaderboardPayload(dateKey, player.id);
  const previousDate = shiftDateKey(dateKey, -1);
  const nextDate = shiftDateKey(dateKey, 1);
  const canGoForward = dateKey < today;

  return (
    <main className="page">
      <div className="container">
        <section className="hero" style={{ marginBottom: 24 }}>
          <div>
            <p className="eyebrow">Daily standings</p>
            <h1>
              Five boards.
              <br />
              <span>One crowd.</span>
            </h1>
            <p>
              A standalone leaderboard for each challenge plus the combined OUTLIER board.
              Rankings use completed runs. During the open window scores are provisional; after
              the UTC close they are replaced by the same final crowd distribution for everyone.
            </p>
          </div>
          <div className="hero-meta">
            <span className="date-pill">{formatArenaDate(dateKey)}</span>
            {dateKey === today ? (
              <ResetCountdown resetAt={nextUtcReset().toISOString()} />
            ) : (
              <span className="reset-pill">
                <span className="final-dot" /> Finalised archive
              </span>
            )}
            <span className={`score-state score-state-${payload.combined.scoreStatus.toLowerCase()}`}>
              {payload.combined.scoreStatus === "FINAL" ? "Final scores" : "Provisional scores"}
            </span>
          </div>
        </section>

        <div className="date-nav">
          <Link href={`/leaderboard?date=${previousDate}`} className="btn btn-ghost btn-small">
            ← {previousDate}
          </Link>
          <form method="get" action="/leaderboard" className="date-jump">
            <label htmlFor="leaderboard-date" className="sr-only">
              Leaderboard date
            </label>
            <input
              id="leaderboard-date"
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
            <Link href={`/leaderboard?date=${nextDate}`} className="btn btn-ghost btn-small">
              {nextDate} →
            </Link>
          ) : (
            <span className="btn btn-ghost btn-small is-disabled">Today</span>
          )}
          {dateKey !== today && (
            <Link href="/leaderboard" className="link-arrow">
              Back to today
            </Link>
          )}
        </div>

        <LeaderboardTabs payload={payload} />
      </div>
    </main>
  );
}
