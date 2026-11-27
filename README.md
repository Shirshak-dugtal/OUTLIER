# OUTLIER

**The answer everyone else gives is the answer that scores nothing.**

OUTLIER is a daily free-text trivia game for **Valorant**, **Counter-Strike 2**,
**League of Legends** and **Football**. You get 28 prompts a day — four challenges of seven
questions — and 30 seconds per question. There are no multiple-choice options: you type an
answer, and the rarer your accepted answer is compared with everyone else's, the more points
you earn.

Every UTC day the platform publishes exactly **28 prompts**. The same prompts and the same
accepted-answer registry are served to every player, and each challenge is generated exactly
once per date.

---

## Why "OUTLIER"

Most trivia rewards knowing the answer. OUTLIER rewards knowing the answer *nobody else
thinks of*. Pick the obvious name and you join the crowd; pick the deep cut and you stand
apart. The logo is the whole game in one mark: a tight cluster of players, and the one dot
that isn't in it.

- **One shot per day.** No retries, no grinding.
- **No options to hide behind.** If you can't spell it, you don't score it.
- **The crowd decides the value.** Your points come from the people who played, not from a
  fixed answer key.

---

## Highlights

- **Free-text only.** Every question is an input field backed by a closed registry of accepted
  answers, aliases and team-name variants.
- **Rarity is the score.** Valid answers earn `Pmax × (1 − p)^gamma`, where `p` is the answer's
  share of valid submissions. Common answers earn less; rare answers earn more.
- **Actual crowd, not database counts.** Popularity comes only from valid player submissions to
  that exact question. Invalid answers are excluded from the denominator.
- **Fair provisional → final lifecycle.** While the window is open, scores use fixed historical
  priors. After 00:00 UTC every player is rescored from the same live crowd distribution, so
  answering early never gives a scoring advantage.
- **Immutable snapshots.** Each question's final distribution is stored once and reused for every
  player's final score.
- **Four independent challenges**, five leaderboards (four games plus combined), independent
  attempts and completion.
- **Spelling assist.** A near miss offers a "did you mean …?" fix. It never scores on its own.
- **Final archive.** The leaderboard page accepts a date and lets you revisit finalised days.
- **Read-only scoring admin.** Authorised accounts can inspect live sample sizes, prior-fallback
  decisions and immutable per-question snapshots at `/admin/scoring`.
- **No external services** required for local development: Next.js + Prisma + SQLite.

## Stack

| Layer      | Choice                                        |
| ---------- | --------------------------------------------- |
| Framework  | Next.js 15 (App Router, React 19, TypeScript)  |
| Styling    | Hand-written CSS design system                 |
| Data       | Prisma 6 + SQLite (portable to PostgreSQL)     |
| Validation | Zod                                           |
| Tests      | Vitest (unit + database integration)           |
| Auth       | Signed, HTTP-only handle session cookie        |

---

## Quick start

Requirements: Node.js 20+ (22 recommended) and npm.

```bash
npm install
cp .env.example .env
# put a long random SESSION_SECRET in .env:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run db:deploy      # apply the committed migrations
npm run dev            # http://localhost:3000
```

Open `http://localhost:3000`, enter a handle, and play any of the four cards.

Useful scripts:

| Script               | Purpose                                             |
| -------------------- | --------------------------------------------------- |
| `npm run dev`        | Start the development server                        |
| `npm run build`      | Production build                                    |
| `npm start`          | Run the production build                            |
| `npm run typecheck`  | TypeScript check with no emit                       |
| `npm test`           | Run all Vitest suites                               |
| `npm run finalize`   | Finalise every closed, still-open date              |
| `npm run db:deploy`  | Apply existing Prisma migrations                    |
| `npm run db:migrate` | Create/apply a migration during development         |
| `npm run db:push`    | Push the schema without a migration (prototyping)   |
| `npm run db:studio`  | Open Prisma Studio                                  |

`DATABASE_URL` and `SESSION_SECRET` are the only environment variables. See `.env.example`.

---

## How scoring works

### The formula

For a single question:

```text
score = round(Pmax × (1 - p)^gamma)
```

- `p` — this answer's share of valid submissions to the question, as a fraction (0..1).
- `Pmax` — `1000` points.
- `gamma` — `0.5`, which makes common answers fall fast while rare answers stay high.
- The result is clamped to `0..Pmax`.

| Share of players who gave it | Points |
| ---------------------------: | -----: |
| 1%                           |    995 |
| 5%                           |    975 |
| 10%                          |    949 |
| 25%                          |    866 |
| 40%                          |    775 |
| 60%                          |    632 |
| 100%                         |      0 |

Maximum per challenge: **7,000**. Maximum combined: **28,000**. The formula, `Pmax`, `gamma`,
sample threshold and scoring version are configurable per game in `SCORING_BY_GAME`
(`src/lib/games.ts`). The values are identical across games today so the combined board stays
comparable.

### Provisional scores

While a challenge is open, each valid answer is scored against that answer's **fixed historical
prior share** for the question. This is independent of arrival order: the first player and the
last player see the same baseline. The UI labels these **Provisional**.

### Final scores and fairness

Once the UTC window closes:

1. All valid submissions for each question are counted by accepted answer.
2. Invalid and timed-out submissions are not counted.
3. If at least `minFinalSample` valid submissions exist (default 10), live percentages are used;
   otherwise the fixed prior distribution is the documented fallback.
4. One immutable `QuestionScoringSnapshot` is written per question.
5. Every submission is rescored from that same snapshot, so position within the challenge and
   arrival time never affect points.
6. Leaderboards read final scores when present.

Provisional ranks can move at finalisation, but every player is treated identically. Ties are
broken by accepted-answer count and display name — **never** by completion time.

---

## Gameplay rules

- **Seven free-text questions** per challenge, **30 seconds each**, timed from a server-written
  `questionStartedAt`.
- The server accepts a **1.5 s transport grace**. A request arriving after that is stored as a
  timeout with zero points; the browser clock is irrelevant.
- Answers are matched exactly after normalisation: case, Unicode accents, whitespace,
  punctuation and apostrophes are folded; `&` becomes `and`. Approved aliases cover nicknames,
  full names, spelling variants and team abbreviations (`CR7`, `Man Utd`, `Real Madrid CF`,
  `KAYO`).
- Scoring stays exact: no fuzzy matching is used. An unregistered string is invalid, even if a
  human would recognise it as a misspelling.
- A near miss (a few character edits from a canonical label or alias) instead shows a
  **"did you mean …?"** option before the answer is locked. Accepting it autofills the corrected
  spelling and submits it; declining records the misspelling as invalid. The hint never scores on
  its own, and it is only offered on your current live question with time remaining. The clock
  keeps running while the panel is open.
- Invalid and timed-out answers earn **zero** and are excluded from popularity counts.
- One attempt per player/challenge/day. Reopening resumes; a completed run is read-only.

---

## Daily challenge model

All four challenges use the shared `DailyChallenge` model, distinguished by `gameId`, with a
compound unique key on `(gameId, challengeDate)`:

```prisma
model DailyChallenge {
  id            String   @id @default(uuid())
  gameId        String   // VALORANT | CS2 | LOL | FOOTBALL
  challengeDate DateTime // 00:00:00 UTC
  questionCount Int      @default(7)
  status        String   @default("OPEN") // OPEN | FINALIZED
  seed          String
  finalizedAt   DateTime?
  questions     Question[]
  submissions   ChallengeSubmission[]

  @@unique([gameId, challengeDate])
}
```

`challengeDate` is always normalised to midnight UTC. The unique key is the database-level guard
against duplicate generation; application code repairs a partially written challenge.

### Deterministic generation

`selectDailyQuestions(gameId, dateKey)` is a pure function:

1. Seed an FNV-1a hash with `"<gameId>:<YYYY-MM-DD>"`.
2. Deterministically shuffle the curated bank with a mulberry32 PRNG.
3. Guarantee at least one `CURRENT`-era question and prefer category variety (max two per
   category).
4. Shuffle the chosen seven.

The output depends only on the game and the date — not on the user, request order, server clock
or database state. Every selected question carries its accepted-answer registry and fixed prior
shares, which are persisted with the challenge.

Question banks live in `src/lib/questions/bank.ts`. Prompts are deliberately **closed-universe**:
a question states its scope ("a club that won the Champions League between 2000 and 2025") so a
legitimate answer is never rejected merely because it was omitted from an open-ended list.

### Daily lifecycle

- The game day is the UTC calendar day; the answer window closes at **00:00 UTC**.
- Generation is lazy and idempotent: the dashboard, play page or leaderboard ensures all four
  challenges exist for the requested date.
- A second call for the same date returns the existing challenges and question IDs unchanged.
- Attempts belong to a specific `DailyChallenge`, so yesterday's attempt is never resumed today.
- When a closed date is read, its challenges are finalised automatically. After the UTC rollover,
  a dashboard or current leaderboard visit also finalises every past open date.
  `npm run finalize` performs the same pass operationally from a scheduler.

---

## Data model

```
Player 1 ──< ChallengeSubmission >── 1 DailyChallenge 1 ──< Question
                    │                                      │
                    └──────< SubmissionAnswer >────── 1 AcceptedAnswer 1 ──< AnswerAlias
                                                                  │
                                                        QuestionScoringSnapshot
```

- `Player` — handle-based identity, display name, and `role` (`PLAYER` or `ADMIN`).
- `DailyChallenge` — shared per game/date; `OPEN` or `FINALIZED`.
- `Question` — free-text prompt, category, era, explanation; no options or correct index.
- `AcceptedAnswer` — canonical label, normalized key, fixed prior share.
- `AnswerAlias` — approved spelling/nickname/team variant, with its own normalized key.
- `ChallengeSubmission` — one per player/challenge: provisional score, final score, progress and
  timer state.
- `SubmissionAnswer` — raw text, normalized text, accepted-answer ID (or null), validity, timeout,
  provisional popularity/points, final popularity/points and popularity count.
- `QuestionScoringSnapshot` — immutable JSON distribution, source (`LIVE` or `PRIOR`), valid
  sample size, scoring version and finalisation timestamp.
- `AuditLog` — append-only record of admin access and role changes.

---

## API

All endpoints return JSON. Authenticated endpoints use the `arena_session` HTTP-only cookie.

| Method | Path                                       | Purpose                                    |
| ------ | ------------------------------------------ | ------------------------------------------ |
| POST   | `/api/auth/login`                          | Create/find a player by handle, set cookie |
| POST   | `/api/auth/logout`                         | Clear the session cookie                   |
| GET    | `/api/challenges[?date=YYYY-MM-DD]`        | Four daily cards + combined progress       |
| POST   | `/api/challenges/:gameId/start[?date=…]`   | Create or resume that game's attempt       |
| POST   | `/api/challenges/:gameId/answer[?date=…]`  | Validate and score a free-text answer      |
| POST   | `/api/challenges/:gameId/advance[?date=…]` | Move to next question or complete          |
| GET    | `/api/leaderboards[?date=YYYY-MM-DD]`      | Combined + four per-game leaderboards      |

Answer request:

```json
{ "questionIndex": 0, "answer": "Cristiano Ronaldo" }
```

Send `"answer": ""` for a timeout submission. Add `"confirmSpelling": true` to bypass the
near-miss check. Responses include the full `PlayState`: status, provisional and final scores,
the current question (prompt only — never the answer registry), feedback after submission,
remaining time and the server clock. A near miss instead returns `{ "suggestion": { … } }`
without recording the answer. Invalid or out-of-order requests return a typed error and status
code.

---

## Leaderboards

Five scopes for the selected UTC day:

1. Valorant
2. Counter-Strike 2
3. League of Legends
4. Football
5. Combined OUTLIER

The UI defaults to today and offers previous/next day navigation and a date picker. Current days
show **Provisional scores**; closed days show **Final scores** (auto-finalised on read). Per-game
boards rank completed submissions by effective score, then accepted answers, then display name.
The API exposes completion time for information, but it is not a tie-break.

The combined board sums points from **completed challenges only**. An incomplete challenge
contributes zero, does not count toward the player's four-challenge total, and a player becomes
ranked as soon as one challenge is completed. When all four are complete, the combined result
panel unlocks with the total score, accepted answers and combined rank.

---

## Scoring admin

`/admin/scoring` is a read-only operational view for accounts with the `ADMIN` role. Roles live on
the player record, default to `PLAYER`, and are managed by trusted operators from the CLI:

```bash
npm run admin -- grant <handle> --by <admin_handle> --reason "why"
npm run admin -- revoke <handle> --by <admin_handle> --reason "why"
npm run admin -- list
```

The first admin is bootstrapped without `--by` and is attributed to `system`. Players cannot
change their own role. Unauthenticated visitors are redirected to login, signed-in non-admins
receive a 404, and the navigation link is only rendered for admins.

Admin access and role changes are written to an append-only `AuditLog`; the page shows the latest
25 events. Role updates and their audit row are committed in one transaction.

The page accepts `?date=YYYY-MM-DD` and shows, for all four challenges:

- current valid-answer counts per question and accepted answer;
- whether scoring uses the live crowd or the **prior fallback**, and the question threshold;
- immutable snapshot source, sample size, scoring version and finalisation time;
- expandable distributions with the fixed prior share, the share actually used and rarity points.

Open questions are clearly marked as projections. Finalised questions read the stored
`QuestionScoringSnapshot` and are labelled immutable. The view exposes canonical accepted answers
and aggregate counts only — never player identities or raw player answer text.

---

## Tests

```bash
npm test
```

- `src/tests/generation.test.ts` — game catalogue, bank integrity, closed accepted-answer
  registries, prior sums, alias collisions, deterministic daily selection, 28 questions,
  current-season coverage and category variety.
- `src/tests/scoring.test.ts` — rarity curve, reference values, monotonicity, configurable
  exponent/Pmax, clamping, 30-second cutoff, transport grace and remaining-time calculation.
- `src/tests/answers.test.ts` — Unicode/case/whitespace/punctuation normalisation, aliases,
  approved variants, rejection of fuzzy or unrelated answers and near-miss spelling hints.
- `src/tests/attempts.integration.test.ts` — real SQLite database: free-text persistence,
  idempotent resume/submission, invalid answers excluded, timeouts, provisional prior scoring,
  live-crowd finalisation with equal treatment for early/late players, immutable snapshots,
  completed-only combined ranking, final dashboards, automatic rollover finalisation,
  scoring-admin live samples/snapshots, role-based admin access, transactional audit entries
  and closed-window enforcement.

The suite currently contains **63 passing tests** in four files. Integration tests use
`prisma/test.db`, created and reset automatically; they never touch `dev.db`. The suite is serial
because it shares one SQLite file.

---

## Project structure

```
prisma/
  schema.prisma                 data model
  migrations/                   committed SQLite migrations
scripts/
  finalize.ts                   operational finalisation pass
  admin.ts                      grant/revoke admin roles (audited)
src/
  app/                          App Router pages and API routes
    admin/scoring/              read-only live-sample and snapshot inspector
    icon.svg                    OUTLIER favicon
  components/
    BrandMark.tsx               OUTLIER logo mark
    SiteHeader.tsx              header and navigation
    GameMark.tsx                per-game marks
    PlayClient.tsx              free-text play experience
    LeaderboardTabs.tsx         per-game and combined boards
  lib/
    answers.ts                  normalisation, exact alias matching, spelling hints
    games.ts                    game catalogue, rarity configs
    questions/bank.ts           free-text prompts + accepted answer registries
    questions/generate.ts       deterministic daily selection
    scoring.ts                  rarity formula and timeout rules
    auth.ts                     signed session cookie
    admin.ts                    role-based admin check
  server/
    challenges.ts               idempotent generation + accepted-answer persistence
    attempts.ts                 free-text submission, timer, play state
    finalization.ts             crowd counts, snapshots, final rescoring
    scoring-admin.ts            live samples, fallback decisions, snapshot rows
    player-roles.ts             transactional role grants/revokes
    audit.ts                    append-only admin audit log
    leaderboards.ts             five scopes and provisional/final ranks
    dashboard.ts                dashboard cards and combined progress
  tests/                        Vitest suites
docs/
  ARCHITECTURE.md
  ROADMAP.md
```

---

## Production notes and known limitations

- **Authentication is demo-grade.** A handle creates or resumes a player without a password. A
  production deployment needs real authentication (email magic link, OAuth or passkeys).
- **SQLite** keeps local setup trivial. Switch the Prisma datasource to PostgreSQL for concurrent
  production traffic, then regenerate the migration.
- **The accepted registry is curated, not generated.** Extending a prompt's answer list or aliases
  is a code change followed by tests. Prompts must state their scope so the registry can be
  complete for that scope.
- **Priors are editorial estimates.** Provisional scores are only as good as the fixed historical
  shares, and finalisation rescoring exists precisely because real crowd data will differ.
- **Small samples are noisy.** Below 10 valid answers a question uses priors; at 10+ it uses live
  shares with no blending, so one extra answer can move a question's points noticeably. A
  prior-blended formula is the natural next step before competitive play.
- **Finalisation is lazy by default.** Closed dates are finalised on archive read, and the first
  dashboard/leaderboard visit after 00:00 UTC closes out due dates. Run `npm run finalize` from a
  scheduler if final scores must be ready without waiting for traffic.
- **Finalisation is per question and one-shot.** Snapshots are immutable; changing a prompt's
  answer set after a challenge has been generated requires a new challenge/date, not an edit.
- **Multiple handles are possible** under demo auth, so a determined player could try to influence
  a small live crowd. Production needs account binding and anti-Sybil controls before crowd
  scoring is used competitively.
- **Admin roles use the same demo login.** A role is only as strong as the handle session behind
  it, so production needs real authentication before trusting the `ADMIN` role. Grants are
  CLI-only and the audit trail is visible on the admin page; add a dedicated, access-controlled
  audit export and optional finalisation controls before production operations.
- **Leaderboards are daily.** Historical dates are available through the UI/API, but there is no
  season or all-time aggregate yet.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for request flows, finalisation and race
handling, and [docs/ROADMAP.md](docs/ROADMAP.md) for the delivery plan and next steps.
