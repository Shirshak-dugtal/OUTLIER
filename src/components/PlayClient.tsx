"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { PlayState } from "@/lib/types";
import { MAX_ANSWER_LENGTH } from "@/lib/answers";
import { GameMark } from "@/components/GameMark";

const ERA_LABELS: Record<string, string> = {
  HISTORICAL: "Historical",
  MODERN: "Modern era",
  CURRENT: "Current season",
};

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function statusLabel(status: PlayState["scoreStatus"]): string {
  return status === "FINAL" ? "Final" : "Provisional";
}

export function PlayClient({ initialState }: { initialState: PlayState }) {
  const [state, setState] = useState(initialState);
  const [remaining, setRemaining] = useState<number | null>(initialState.remainingMs);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  const offsetRef = useRef(0);
  const stateRef = useRef(state);
  const pendingRef = useRef(false);
  const autoSubmittedRef = useRef<string | null>(null);

  stateRef.current = state;

  const questionKey = `${state.dateKey}:${state.game.id}:${state.currentQuestionIndex}`;

  useEffect(() => {
    offsetRef.current = Date.now() - new Date(state.serverNow).getTime();
  }, [state.serverNow]);

  useEffect(() => {
    setAnswer("");
    setSuggestion(null);
  }, [questionKey]);

  function applyState(next: PlayState) {
    setState(next);
    setRemaining(next.remainingMs);
    offsetRef.current = Date.now() - new Date(next.serverNow).getTime();
  }

  async function send(
    path: string,
    body?: unknown,
  ): Promise<{ state?: PlayState; suggestion?: { canonicalAnswer: string }; error?: string }> {
    const response = await fetch(
      `/api/challenges/${stateRef.current.game.id}${path}?date=${stateRef.current.dateKey}`,
      {
        method: "POST",
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      state?: PlayState;
      suggestion?: { canonicalAnswer: string };
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error ?? "Unable to reach the arena. Please try again.");
    }
    return data;
  }

  async function post(path: string, body?: unknown): Promise<PlayState> {
    const data = await send(path, body);
    if (!data.state) {
      throw new Error("Unable to reach the arena. Please try again.");
    }
    return data.state;
  }

  async function startChallenge() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    try {
      applyState(await post("/start"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function submitFreeText(rawAnswer: string, confirmSpelling = false) {
    const current = stateRef.current;
    if (
      pendingRef.current ||
      current.status !== "IN_PROGRESS" ||
      current.feedback ||
      current.isClosed
    ) {
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setError(null);
    try {
      const data = await send("/answer", {
        questionIndex: current.currentQuestionIndex,
        answer: rawAnswer,
        confirmSpelling,
      });
      if (data.suggestion) {
        // Near miss: offer the corrected spelling without locking the answer.
        setSuggestion(data.suggestion.canonicalAnswer);
        return;
      }
      setSuggestion(null);
      if (!data.state) {
        throw new Error("Unable to reach the arena. Please try again.");
      }
      applyState(data.state);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit your answer.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  function useSuggestion() {
    if (!suggestion) return;
    const corrected = suggestion;
    setAnswer(corrected);
    setSuggestion(null);
    void submitFreeText(corrected, true);
  }

  async function advance() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    setSuggestion(null);
    try {
      applyState(await post("/advance"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the next question.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  useEffect(() => {
    if (
      state.status !== "IN_PROGRESS" ||
      !state.questionStartedAt ||
      state.feedback ||
      state.isClosed
    ) {
      return;
    }

    const deadline =
      new Date(state.questionStartedAt).getTime() + state.scoring.timeLimitMs;

    const tick = () => {
      const value = Math.max(0, deadline - (Date.now() - offsetRef.current));
      setRemaining(value);
      if (value <= 0 && autoSubmittedRef.current !== questionKey) {
        autoSubmittedRef.current = questionKey;
        void submitFreeText("");
      }
    };

    tick();
    const interval = window.setInterval(tick, 200);
    return () => window.clearInterval(interval);
    // submitFreeText reads the latest state through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.status,
    state.questionStartedAt,
    state.feedback,
    state.isClosed,
    questionKey,
  ]);

  const feedback = state.feedback;
  const question = state.question;
  const timeLimit = state.scoring.timeLimitMs;
  const secondsLeft =
    remaining === null ? null : Math.max(0, Math.ceil(remaining / 1000));
  const timerPercent =
    remaining === null ? 0 : Math.max(0, Math.min(100, (remaining / timeLimit) * 100));
  const isLow = remaining !== null && remaining <= 10_000;
  const isLastQuestion = state.currentQuestionIndex >= state.totalQuestions - 1;

  async function shareResult() {
    const text =
      `OUTLIER — ${state.game.name}\n` +
      `${state.score}/${state.scoring.maxChallengeScore} ${statusLabel(state.scoreStatus).toLowerCase()} points\n` +
      `${state.correctCount}/${state.totalQuestions} accepted · ${state.dateKey}`;
    const url = `${window.location.origin}/play/${state.game.id}?date=${state.dateKey}`;

    try {
      if (navigator.share) {
        await navigator.share({ title: "OUTLIER", text, url });
        setShareStatus("Shared.");
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setShareStatus("Result copied to clipboard.");
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setShareStatus("Could not share automatically. Copy the result from this page.");
    }
  }

  const gameTheme = {
    "--game-accent": state.game.accent,
    "--game-soft": state.game.accentSoft,
  } as CSSProperties;

  return (
    <main className="page" style={gameTheme}>
      <div className="play-shell">
        <div className="play-topbar">
          <Link href="/" className="back-link">
            ← Dashboard
          </Link>
          <div className="play-game">
            <GameMark gameId={state.game.id} />
            <div>
              <h1>{state.game.name}</h1>
              <p>
                {state.game.category} · Free-text daily · {state.totalQuestions} questions
              </p>
            </div>
          </div>
          <span className="score-chip">
            {state.scoreStatus === "FINAL" ? "Final" : "Provisional"}{" "}
            <strong>{state.score}</strong>
          </span>
        </div>

        {error && (
          <p className="form-error" role="alert" style={{ marginBottom: 16 }}>
            {error}
          </p>
        )}

        {state.status === "NOT_STARTED" && (
          <section className="intro-card">
            <div className="intro-head">
              <GameMark gameId={state.game.id} size="lg" />
              <div>
                <p className="eyebrow" style={{ color: state.game.accent }}>
                  {state.game.category}
                </p>
                <h1>{state.game.name} daily challenge</h1>
                <p>{state.game.tagline}</p>
              </div>
            </div>

            <ul className="rule-list">
              <li>
                <span className="rule-num">1</span>
                <span>
                  Seven free-text questions. There are no options: type any accepted answer from
                  the question&apos;s answer registry.
                </span>
              </li>
              <li>
                <span className="rule-num">2</span>
                <span>
                  Thirty seconds per question. The countdown runs on the server, so refreshing or
                  changing device clocks will not add time.
                </span>
              </li>
              <li>
                <span className="rule-num">3</span>
                <span>
                  Valid answers earn up to {state.scoring.maxPointsPerQuestion} rarity points. A
                  common answer earns less; a rare accepted answer earns more. Invalid answers earn
                  zero and never enter the popularity denominator.
                </span>
              </li>
              <li>
                <span className="rule-num">4</span>
                <span>
                  During the open window your score is <strong>provisional</strong>, based on the
                  fixed historical crowd. After 00:00 UTC every player is rescored from the same
                  final crowd distribution — never by who answered first.
                </span>
              </li>
              <li>
                <span className="rule-num">5</span>
                <span>
                  One attempt per challenge per day. Finishing this arena does not affect the
                  other three.
                </span>
              </li>
            </ul>

            <button
              type="button"
              className="btn btn-primary"
              onClick={startChallenge}
              disabled={pending || state.isClosed}
              style={{ background: state.game.accent }}
            >
              {state.isClosed ? (
                "Submission window closed"
              ) : pending ? (
                <>
                  <span className="spinner" aria-hidden="true" /> Starting…
                </>
              ) : (
                "Start challenge"
              )}
            </button>
          </section>
        )}

        {state.status === "IN_PROGRESS" && state.isClosed && (
          <section className="closed-card">
            <p className="eyebrow" style={{ color: state.game.accent }}>
              Window closed
            </p>
            <h1>This run can no longer be advanced.</h1>
            <p>
              The 00:00 UTC answer window has closed. Your provisional score is{" "}
              <strong>{state.provisionalScore}</strong>. Unfinished runs are not ranked on the
              combined board.
            </p>
            <div className="result-actions">
              <Link href="/" className="btn btn-primary">
                Back to dashboard
              </Link>
              <Link
                href={`/leaderboard?date=${state.dateKey}`}
                className="btn btn-ghost"
              >
                View final leaderboards
              </Link>
            </div>
          </section>
        )}

        {state.status === "IN_PROGRESS" && question && !state.isClosed && (
          <>
            <div className="timer-head">
              <span className="timer-label">
                Question {state.currentQuestionIndex + 1} of {state.totalQuestions}
              </span>
              <span className={`timer-number ${isLow && !feedback ? "is-low" : ""}`}>
                {feedback ? "Locked" : secondsLeft !== null ? `${secondsLeft}s` : "—"}
              </span>
            </div>
            <div className="timer-track" aria-hidden="true">
              <div
                className={`timer-fill ${isLow && !feedback ? "is-low" : ""}`}
                style={{ width: `${feedback ? 0 : timerPercent}%` }}
              />
            </div>

            <section className="question-card">
              <div className="question-meta">
                <span className="chip chip-game">{question.category}</span>
                <span className="chip">{ERA_LABELS[question.era] ?? question.era}</span>
                <span className="chip">
                  {state.answeredCount} / {state.totalQuestions} answered
                </span>
                <span className="chip">
                  {state.provisionalScore} provisional pts
                </span>
              </div>

              <h2>{question.prompt}</h2>

              <form
                className="answer-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitFreeText(answer);
                }}
              >
                <label className="field answer-field">
                  <span>Your answer</span>
                  <input
                    type="text"
                    value={answer}
                    onChange={(event) => {
                      setAnswer(event.target.value);
                      setSuggestion(null);
                    }}
                    placeholder="Type your answer…"
                    maxLength={MAX_ANSWER_LENGTH}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="words"
                    spellCheck={false}
                    autoFocus
                    disabled={pending || Boolean(feedback)}
                  />
                </label>
                <div className="answer-actions">
                  <span className="answer-hint">
                    Exact answers and approved aliases only — a near miss offers a one-tap
                    spelling fix. {answer.length}/{MAX_ANSWER_LENGTH}
                  </span>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={pending || Boolean(feedback)}
                    style={{ background: state.game.accent }}
                  >
                    {pending ? (
                      <>
                        <span className="spinner" aria-hidden="true" /> Checking…
                      </>
                    ) : (
                      "Submit answer"
                    )}
                  </button>
                </div>
              </form>

              {suggestion && !feedback && (
                <div className="spell-check" role="status" aria-live="polite">
                  <p className="spell-check-label">Spelling check</p>
                  <p className="spell-check-question">
                    Did you mean <strong>{suggestion}</strong>?
                  </p>
                  <div className="spell-check-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={useSuggestion}
                      disabled={pending}
                      style={{ background: state.game.accent }}
                    >
                      Yes, use “{suggestion}”
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void submitFreeText(answer, true)}
                      disabled={pending}
                    >
                      No, submit “{answer}” as written
                    </button>
                  </div>
                  <p className="spell-check-note">
                    The timer keeps running until your answer is recorded.
                  </p>
                </div>
              )}

              {feedback && (
                <div
                  className={`feedback ${feedback.isCorrect ? "is-correct" : "is-wrong"}`}
                  aria-live="polite"
                >
                  <div className="feedback-head">
                    <h3>
                      {feedback.isCorrect
                        ? "Accepted"
                        : feedback.timedOut
                          ? "Time's up"
                          : "Not in the answer registry"}
                    </h3>
                    <span className="feedback-points">
                      +{feedback.points} pts · {statusLabel(feedback.scoreStatus)}
                    </span>
                  </div>

                  {feedback.isCorrect ? (
                    <div className="feedback-metrics">
                      <span>
                        Answer: <strong>{feedback.canonicalAnswer}</strong>
                      </span>
                      <span>
                        {feedback.scoreStatus === "FINAL" ? "Final" : "Baseline"} popularity:{" "}
                        <strong>{formatPct(feedback.popularityPct)}</strong>
                      </span>
                    </div>
                  ) : (
                    <p className="feedback-raw">
                      {feedback.timedOut
                        ? "No answer was submitted before the server deadline."
                        : `“${feedback.rawAnswer}” was not an accepted answer. It scores zero and is excluded from the crowd distribution.`}
                    </p>
                  )}

                  <p>{feedback.explanation}</p>
                  {feedback.scoreStatus === "PROVISIONAL" && (
                    <p className="provisional-note">
                      Provisional points use the fixed historical crowd. Everyone is rescored
                      from the actual final crowd after 00:00 UTC.
                    </p>
                  )}
                  <div className="feedback-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={advance}
                      disabled={pending}
                      style={{ background: state.game.accent }}
                    >
                      {pending
                        ? "Loading…"
                        : isLastQuestion
                          ? "See result"
                          : "Next question →"}
                    </button>
                  </div>
                </div>
              )}

              {!feedback && remaining !== null && remaining <= 0 && !pending && (
                <p className="form-note" style={{ marginTop: 18 }}>
                  The 30-second window has closed. The submission will be recorded as a timeout.
                </p>
              )}
            </section>
          </>
        )}

        {state.status === "COMPLETED" && (
          <section className="result-card">
            <div className="result-heading">
              <div>
                <p className="eyebrow" style={{ color: state.game.accent }}>
                  Challenge complete
                </p>
                <div className="result-score">
                  <strong>{state.score}</strong>
                  <span>/ {state.scoring.maxChallengeScore} points</span>
                </div>
              </div>
              <span className={`score-state score-state-${state.scoreStatus.toLowerCase()}`}>
                {state.scoreStatus === "FINAL" ? "Final score" : "Provisional score"}
              </span>
            </div>

            <p className="result-sub">
              {state.correctCount} of {state.totalQuestions} accepted ·{" "}
              {state.rank ? `rank #${state.rank} in the ${state.game.name} leaderboard` : "unranked"}{" "}
              · {state.dateKey}
            </p>

            {state.scoreStatus === "PROVISIONAL" ? (
              <div className="note-box provisional-box">
                Final scores are calculated after the 00:00 UTC close. This result will be
                rescored from the actual crowd distribution for every question — returning to
                this page later will show the final score and rank.
              </div>
            ) : (
              <div className="note-box final-box">
                Finalised. Every player&apos;s answer was scored from the same immutable crowd
                snapshot for each question.
              </div>
            )}

            <div className="result-stats">
              <div className="stat">
                <span className="stat-label">Accepted</span>
                <span className="stat-value">
                  {state.correctCount} <small>/ {state.totalQuestions}</small>
                </span>
              </div>
              <div className="stat">
                <span className="stat-label">Provisional</span>
                <span className="stat-value">{state.provisionalScore}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Final</span>
                <span className="stat-value">{state.finalScore ?? "—"}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Rank</span>
                <span className="stat-value">{state.rank ? `#${state.rank}` : "—"}</span>
              </div>
            </div>

            <div className="section-head" style={{ margin: "0 0 10px" }}>
              <div>
                <h2>Your seven answers</h2>
                <p>Crowd popularity and points for every accepted answer.</p>
              </div>
            </div>

            <div className="review-list">
              {(state.review ?? []).map((item) => (
                <article
                  key={item.questionIndex}
                  className={`review-item ${item.isCorrect ? "is-correct" : "is-wrong"}`}
                >
                  <div className="review-top">
                    <h3>
                      {item.questionIndex + 1}. {item.prompt}
                    </h3>
                    <span className="review-badge">
                      {item.isCorrect ? "Accepted" : item.timedOut ? "Timed out" : "Invalid"} ·{" "}
                      {item.points} pts
                    </span>
                  </div>
                  <p className="review-answer">
                    Your answer: <strong>{item.rawAnswer || "—"}</strong>
                    {item.canonicalAnswer && item.canonicalAnswer !== item.rawAnswer && (
                      <> · Accepted as {item.canonicalAnswer}</>
                    )}
                  </p>
                  <div className="review-metrics">
                    <span>
                      {item.scoreStatus === "FINAL" ? "Final" : "Baseline"} popularity:{" "}
                      <strong>{formatPct(item.popularityPct)}</strong>
                    </span>
                    <span>Provisional: {item.provisionalPoints} pts</span>
                    <span>Final: {item.finalPoints ?? "—"} pts</span>
                  </div>
                  <p>{item.explanation}</p>
                </article>
              ))}
            </div>

            <div className="result-actions">
              <button type="button" className="btn btn-primary" onClick={shareResult}>
                Share result
              </button>
              <Link
                href={`/leaderboard?date=${state.dateKey}`}
                className="btn btn-ghost"
              >
                View leaderboards
              </Link>
              <Link href="/" className="btn btn-ghost">
                Back to dashboard
              </Link>
            </div>
            {shareStatus && <p className="share-status">{shareStatus}</p>}
          </section>
        )}
      </div>
    </main>
  );
}
