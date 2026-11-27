# Architecture

## 1. System context

OUTLIER is a single Next.js app backed by Prisma and a relational database. The server owns
question selection, the accepted-answer registry, validation, timing, provisional scoring,
final crowd scoring and leaderboards. The browser is a thin client that renders prompts, sends
free text and displays feedback.

```
┌─────────────────────────────┐        ┌──────────────────────────────────────┐
│ Browser                     │        │ Next.js server                       │
│                             │        │                                      │
│ Dashboard (RSC)             │  HTTP  │ Route handlers                       │
│ Free-text play client ──────┼───────►│  auth / challenges / leaderboards    │
│ Leaderboard tabs            │        │                                      │
│                             │        │ Domain services                      │
│ server clock offset         │        │  challenges · attempts · finalization│
│ Scoring admin (ADMIN role)  │        │  leaderboards · dashboard            │
└─────────────────────────────┘        │  scoring-admin                       │
                                       │                                      │
                                       │ Prisma                               │
                                       └────────────────┬─────────────────────┘
                                                        │
                                      ┌─────────────────▼──────────────────┐
                                      │ SQLite / PostgreSQL                │
                                      │ Player                             │
                                      │ DailyChallenge · Question          │
                                      │ AcceptedAnswer · AnswerAlias       │
                                      │ ChallengeSubmission                │
                                      │ SubmissionAnswer                   │
                                      │ QuestionScoringSnapshot            │
                                      └────────────────────────────────────┘
```

Server Components query domain services directly for first render. Client interactions use JSON
endpoints that return the complete `PlayState`, so the UI never has to infer scoring or timer
state.

## 2. Request flows

### Dashboard

1. `requirePlayer()` verifies the signed cookie.
2. `currentDateKey()` derives the UTC arena day.
3. `ensureDailyChallenges(dateKey)` creates or reads all four challenges.
4. If the date is closed, `finalizeChallengesForDate` runs first; otherwise
   `finalizeDueChallenges` closes out any older arena dates after the UTC rollover.
5. Completed submissions provide provisional/final scores; leaderboards provide ranks.
6. Cards report independent status, progress, accepted count, score model and max score.
7. The combined summary counts completed, finalised challenges only.

### Start or resume

```
POST /api/challenges/:gameId/start?date=YYYY-MM-DD
  → validate session + game + date
  → ensure challenge exists
  → if closed/finalised and no submission: reject
  → read submission (playerId, challengeId)
      none  → insert with currentQuestionIndex 0, questionStartedAt = now
      exists→ leave untouched
  → return PlayState
```

The unique key `(playerId, challengeId)` guarantees one submission per player per daily challenge.
Concurrent starts race on insert; the loser catches `P2002` and reads the winner's row. A completed
submission is never reset.

### Answer

```
POST /api/challenges/:gameId/answer { questionIndex, answer }
  → validate body with Zod (free text, max 80 chars)
  → load challenge + submission + prior answer
  → reject if closed, not started, completed or out of order
  → if already answered, return current state (idempotent)
  → elapsed = serverNow - submission.questionStartedAt
  → timedOut = empty answer OR elapsed > 30s + 1.5s
  → if not confirmed: near-miss spelling hint (edit distance ≤ 2–3) returns
      { suggestion } without recording the answer; the player accepts or declines
  → normalized = normalizeAnswerText(raw)
  → accepted = exact match against canonical keys + approved aliases
  → provisionalPopularity = fixed prior share for that accepted answer
  → provisionalPoints = rarityScore(provisionalPopularity)
  → transaction: insert SubmissionAnswer, increment provisionalScore/correctCount
  → return PlayState with accepted/not-accepted feedback
```

Spelling hints are advisory only: the hint never scores, is only offered for the player's
current live question with time remaining, and the recorded answer is whatever text the player
submits. Declining the hint records the misspelling as an invalid answer.

A second concurrent answer hits the unique `(submissionId, questionId)` key; the duplicate is
ignored and the state returned includes the stored answer. Invalid and timed-out answers store
the raw text, `isCorrect = false`, zero provisional points and no accepted-answer link. They are
never counted in a crowd denominator.

### Advance / complete

```
POST /api/challenges/:gameId/advance
  → require an answer for the current question (otherwise no-op)
  → reject if the window is closed
  → if question 7 was answered: status = COMPLETED, completedAt = now, timer cleared
  → else: currentQuestionIndex += 1, questionStartedAt = now
  → return PlayState
```

Separating answer and advance keeps feedback reading time out of the next 30-second window.

### Finalisation

```
finalizeChallenge(dateKey, gameId)
  → require the UTC window to be closed (or an explicit test/ops force)
  → in one transaction, for each question:
      count valid SubmissionAnswer rows by acceptedAnswerId
      totalValid excludes invalid/timeouts
      if totalValid >= minFinalSample: live pct = count / totalValid
      else: pct = normalised fixed prior share
      points = rarityScore(pct)
      write one immutable QuestionScoringSnapshot
      update every SubmissionAnswer's finalPoints/finalPopularityPct/popularityCount
  → sum each submission's finalPoints into ChallengeSubmission.finalScore
  → mark DailyChallenge FINALIZED with finalizedAt
```

The transaction reuses an existing snapshot if one is present, so repeat calls are idempotent and
never rewrite a distribution. Closed dates are finalised lazily by archive reads, by the first
dashboard/leaderboard visit after the UTC rollover, or in bulk with `npm run finalize`.

### Leaderboards

Per-game boards query completed submissions, then sort by effective score (final if present,
otherwise provisional), accepted-answer count, display name and player id. Completion time is
displayed but is not a tie-break, because ordering by time would reintroduce arrival-order
advantage. The combined board aggregates completed submissions per player in memory and applies
the same stable tie-breaks. Incomplete submissions are excluded by construction.

### Scoring admin

`/admin/scoring` is a Server Component gated by `requirePlayer()` plus `isAdminPlayer()`, which
checks the `role` column on the player record (`PLAYER` by default, `ADMIN` for operators).
Non-admins receive a 404 and the navigation link is hidden. Roles are granted or revoked by the
`scripts/admin.ts` CLI; the role update and its `AuditLog` row are written in one transaction, and
players cannot change their own role. Every scoring view also appends an audit entry.

The page accepts a UTC date and reads all four challenges.

```
GET /admin/scoring?date=YYYY-MM-DD
  → require a signed session and an ADMIN role
  → append admin.scoring.view to AuditLog
  → ensureDailyChallenges(date)
  → group valid SubmissionAnswer rows by questionId + acceptedAnswerId
  → for each question:
      if a snapshot exists: read its immutable distribution and metadata
      else: compute the projection with the same prior normalisation,
            minFinalSample threshold and rarity formula as finalisation
  → render current counts, source (LIVE/PRIOR), threshold, snapshot metadata
    and the accepted-answer distribution
```

The page is read-only for scoring state: it never writes a snapshot or finalises a date, and its
only write is the append-only access audit row. Closed questions without a snapshot are shown as
projections awaiting finalisation. Because the distribution includes the accepted-answer registry
for open questions, the admin page is not player-accessible. The page also lists the latest audit
events, including role grants and revokes.

## 3. Deterministic daily generation

`selectDailyQuestions` is pure and takes only `(gameId, dateKey)`.

- Seed: FNV-1a of `"<gameId>:<YYYY-MM-DD>"`.
- PRNG: mulberry32.
- Pool: the curated free-text bank for that game.
- Selection: deterministic Fisher–Yates shuffle, force one `CURRENT` question, fill respecting a
  two-per-category cap, then fill without the cap if necessary.
- Output: shuffle the seven. There are no options to shuffle.

Because no user, request or database value enters the function, all players receive the same
prompts and accepted-answer registry for a date. The server stores the generated set in
`Question`/`AcceptedAnswer`/`AnswerAlias` rows; later requests read those rows.

`ensureDailyChallenges` is the persistence boundary:

1. Read `(gameId, challengeDate)` with questions and accepted answers.
2. If missing, generate and insert the challenge with nested questions/answers/aliases.
3. If the insert races, catch the unique violation and read the existing row.
4. If a row exists with fewer than seven questions or an empty accepted-answer registry, repair
   deterministically by `(challengeId, order)` and re-read.
5. Abort loudly if the final challenge is still incomplete.

`challengeDate` is normalised to midnight UTC, and the unique key makes duplicate challenges
impossible at the database level.

## 4. Answer validation

`normalizeAnswerText` performs deterministic normalisation only:

- NFKD compatibility normalisation and combining-mark removal (`Ángel` → `angel`).
- Lower-casing.
- Apostrophe removal (`Newell's` → `newells`).
- `&` → `and`.
- Every remaining punctuation/whitespace run → one space.
- Trim.

Matching is exact against `AcceptedAnswer.normalizedKey` and every `AnswerAlias.normalizedKey`.
There is no edit distance, token overlap, embedding or LLM matching. Approved variants must be
authored. A question's bank entry tests for cross-answer alias collisions, so one string cannot
map to two canonical answers.

## 5. Scoring model

Per-game config (`SCORING_BY_GAME`) contains question count, time limit, grace, `Pmax`, `gamma`,
minimum final sample and scoring version. All four games currently use the same values.

```text
rarityScore(p) = clamp(round(Pmax × (1 - p)^gamma), 0, Pmax)
```

- Instant or late submission does not change the points for a given answer; only the answer's
  popularity does.
- Maximum per question: 1,000.
- Maximum per challenge: 7,000.
- Maximum combined: 28,000.
- Invalid/timeout: 0.

During the open window, `p` is the fixed prior share. At finalisation, `p` is the live valid-crowd
share if the sample meets the threshold; otherwise the prior is the explicit fallback.

## 6. Fairness lifecycle

| Phase          | Score source                         | Labelled    |
| -------------- | ------------------------------------ | ----------- |
| Open window    | Fixed historical prior per answer    | Provisional |
| Closed, sample≥ threshold | Live valid-submission distribution | Final |
| Closed, sample< threshold | Fixed prior fallback     | Final       |

Every player's answer is scored from the same per-question distribution. The system never uses
submission time, answer order within the population or who completed first. A player who answers
early and a player who answers late with the same accepted answer receive the same final points.
All seven answers are retained even when a challenge is not completed; only completed submissions
appear on leaderboards.

## 7. Timer and clock trust

The server writes `questionStartedAt` on start and advance. The client receives `serverNow` and
derives a clock offset:

```text
offset = clientNow - serverNow
serverEstimate = clientNow - offset
remaining = questionStartedAt + 30s - serverEstimate
```

The countdown is visual only. `submitAnswer` recomputes elapsed time from the persisted timestamp
and the server clock. Changing the device clock, refreshing or reopening the challenge cannot
extend the window. The only tolerance is 1.5 seconds of transport grace; later requests are
recorded as timeouts with zero points.

## 8. Data integrity and concurrency

| Risk                                  | Control                                                        |
| ------------------------------------- | -------------------------------------------------------------- |
| Duplicate daily challenge             | `@@unique([gameId, challengeDate])`, catch-and-read            |
| Partially written challenge           | Deterministic repair by `(challengeId, order)` + registry check|
| Two start requests                    | `@@unique([playerId, challengeId])` + catch-and-read           |
| Duplicate answer / double scoring     | `@@unique([submissionId, questionId])` + idempotent state      |
| Advancing past an unanswered question | Service checks for an answer and no-ops                        |
| Answer after the deadline             | Closed-window guard + server elapsed time + timeout flag       |
| Invalid answer polluting popularity   | Final counts filter `isCorrect = true`                         |
| Different final scores for same answer | One immutable snapshot per question, applied to all players    |
| Re-finalisation changing results      | Existing snapshot reused; challenge marked FINALIZED           |
| Cross-challenge completion            | Submissions are keyed by `challengeId`; no shared flag         |
| Answer-registry exposure              | Public question payload has prompt/category/era only           |

SQLite serialises writes, which is sufficient for local use. On PostgreSQL the unique keys,
transactions and snapshot uniqueness remain the correctness boundary.

## 9. Session model

`arena_session` is an HTTP-only, SameSite=Lax cookie containing
`base64url(playerId).HMAC-SHA256(payload)`. Verification uses a constant-time comparison. There is
no password, by design for the demo. The cookie is `Secure` in production and expires after 30
days. Production needs real authentication and account binding; crowd scoring is otherwise
vulnerable to multiple-handle manipulation in small samples.

## 10. UI composition

- `SiteHeader` is an async Server Component; it reads the session and renders navigation.
- The dashboard and leaderboard pages are dynamic Server Components with direct service access.
- `PlayClient` owns the countdown, free-text submission, feedback, provisional/final result and
  share action. It synchronises from every API response.
- `LeaderboardTabs` switches between five pre-fetched scopes; the page adds date navigation.
- The scoring admin is a dynamic Server Component that renders aggregate distributions and
  snapshot metadata only; it has no client-side answer registry.
- Game marks are inline SVG emblems, so no external image assets are needed.

## 11. Extension points

- **More prompts**: append to `src/lib/questions/bank.ts`; tests enforce closed answer sets,
  prior sums and alias uniqueness.
- **Different scoring per game**: edit `SCORING_BY_GAME`; the formula and services read the config.
- **PostgreSQL**: change the Prisma datasource provider and regenerate migrations.
- **Scheduled finalisation**: run `npm run finalize` at 00:05 UTC or expose the service to a worker.
- **Admin content workflow**: question review, alias approval and season refreshes are the main
  operational gaps before competitive launch. The scoring inspector is read-only for scoring
  state and uses role-based access with an append-only audit trail.
