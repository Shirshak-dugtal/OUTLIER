# Development roadmap

## Current status — v2.0 (delivered)

OUTLIER is a free-text, crowd-rarity trivia game. The multiple-choice quiz engine has
been replaced end to end: data model, question banks, validation, scoring, provisional/final
lifecycle, play UI, APIs, leaderboards, tests and documentation.

### Phase 0 — Foundation ✅

- [x] Next.js 15 + TypeScript project, design system and responsive shell
- [x] Prisma schema with shared `DailyChallenge` and game identifier
- [x] SQLite migrations and environment template
- [x] Signed HTTP-only player session

### Phase 1 — Free-text question platform ✅

- [x] Curated banks for the four supported games with closed accepted-answer registries
- [x] Historical/modern/current-season metadata and category variety
- [x] Deterministic date-seeded selection with no option shuffling
- [x] Persisted accepted answers, aliases and fixed prior shares
- [x] Idempotent generation with unique `(gameId, challengeDate)` guard and repair
- [x] Public prompts that never expose the answer registry

### Phase 2 — Crowd-rarity gameplay ✅

- [x] Free-text input only; no multiple-choice rendering or fields
- [x] Exact deterministic validation with Unicode, case, whitespace, punctuation and alias rules
- [x] Configurable `rarityScore = Pmax × (1 - p)^gamma`
- [x] Prior-based provisional scoring for every accepted answer
- [x] Invalid and timed-out answers score zero and are excluded from popularity
- [x] Server-enforced 30-second timer with transport grace
- [x] Start/resume, idempotent duplicate submission and advance/complete flow
- [x] One-tap "did you mean" spelling hint for near-miss answers (never auto-accepted)

### Phase 3 — Finalisation and fairness ✅

- [x] `QuestionScoringSnapshot` with one immutable distribution per question
- [x] Live crowd counts from valid submissions only
- [x] Fixed-prior fallback when the live sample is below the configured threshold
- [x] Final rescoring of every submission from the same snapshot
- [x] Final scores independent of submission time or order
- [x] `npm run finalize` operational pass, lazy archive finalisation and rollover finalisation on dashboard/leaderboard visits
- [x] Provisional/final labels in play, dashboard and leaderboards
- [x] Historic leaderboard date navigation
- [x] Read-only scoring admin for live samples, prior fallbacks and immutable snapshots

### Phase 4 — Presentation and rankings ✅

- [x] Dashboard with four cards, scores, ranks, progress and CTAs
- [x] Combined daily progress and unlocked combined result at 4/4
- [x] Valorant, CS2, League of Legends, Football and combined leaderboards
- [x] Combined board restricted to completed challenges, with explicit explanation
- [x] Shareable result summary
- [x] Closed-window messaging and date-specific result pages

### Phase 5 — Quality ✅

- [x] 63 Vitest tests (generation, answers, spelling hints, scoring, timer, scoring admin, roles/audit and SQLite integration)
- [x] TypeScript check and production build
- [x] Live finalisation test with early/late players and immutable snapshots
- [x] README, architecture document and this roadmap

---

## Acceptance criteria mapping

| Requirement | Implementation | Verification |
| --- | --- | --- |
| No multiple-choice questions | `Question` has prompt/category/era only; `PlayClient` renders a text input | Generation test asserts no options/correctIndex; integration asserts no options in API state |
| Every question uses free-text input | `answerSchema.answer`, `SubmissionAnswer.rawAnswer` | API/integration tests submit strings |
| Correct answers can be common or rare | Accepted-answer registry with per-answer prior shares | Bank integrity tests; provisional score test |
| Rare valid answers earn more | `rarityScore` decreasing in popularity | Reference-value and monotonicity tests |
| Popular valid answers earn fewer | Same formula | 60% = 632 vs 1% = 995 test |
| Invalid answers earn zero | `isCorrect=false`, `provisionalPoints=0` | Integration invalid-answer test |
| Only valid submissions contribute to popularity | Finalisation groups only `isCorrect=true` | Live snapshot count = 3 while four players submitted; invalid excluded |
| Same final distribution for everyone | One snapshot per question applied to all submissions | Final points for same answer identical across early/late players |
| Final scores calculated after close | Closed-window guard; finalisation pass | Open finalisation rejected; close finalisation rescored |
| Provisional and final scores supported | Separate provisional/final fields and labels | Integration checks both phases and final state |
| All four challenges use one engine | Shared `attempts`/`finalization` services and `SCORING_BY_GAME` | Four-game combined test |
| 28 free-text questions daily | Four challenges × seven questions | Generation and integration counts |
| Four independent challenges | Per-challenge submissions; no shared completion | Dashboard/integration independence assertions |
| Five leaderboards | Four per-game plus combined | Leaderboard integration tests |
| Combined counts completed only | Query filters `status=COMPLETED`; incomplete excluded | Combined test and mechanics exclusion |
| Prevent duplicate generation | Compound unique key + catch-and-read + repair | Idempotency test |
| Identical prompts for all players | Pure deterministic generator + stored rows | Determinism and shared-ID tests |
| Current-season representation | Generator forces a `CURRENT` question | Daily-selection test |
| Only the four supported identifiers | `GAME_IDS` / `isGameId` gate the catalogue and API | Catalogue test; unknown IDs rejected |
| Answers stored with validity, timestamps, popularity, final score, version | `SubmissionAnswer`, `QuestionScoringSnapshot`, `ChallengeSubmission.scoringVersion` | Integration snapshot and answer assertions |

---

## Next milestones

### v2.1 — Competitive integrity

- [ ] Replace handle-only login with email magic links, OAuth or passkeys
- [ ] Bind one competitive identity per person and add anti-Sybil controls
- [ ] Rate-limit answer/start endpoints and add abuse monitoring
- [ ] Add a server-side uniqueness check on approved aliases across a question
- [ ] Guard finalisation against concurrent workers (advisory lock on PostgreSQL)
- [x] Replace the `ADMIN_HANDLES` allowlist with role-based admin access and audit logging
- [ ] Expose an admin-only finalisation endpoint with audit logging

### v2.2 — Content operations

- [ ] Admin question authoring, answer-registry approval and review workflow
- [ ] Per-question provenance and season-refresh playbook
- [ ] Expand banks toward a multi-week no-repeat horizon
- [ ] Calibrate priors from historical crowd data instead of editorial estimates
- [ ] Question analytics: valid rate, answer distribution, timeout rate and discrimination

### v2.3 — Scale and archive

- [ ] Switch Prisma to PostgreSQL and regenerate migrations
- [ ] Scheduled publication and finalisation at 00:05 UTC
- [ ] Season/all-time aggregate boards and personal history
- [ ] Pagination and caching for large leaderboards
- [ ] Structured logging, error tracking and uptime checks

### v2.4 — Player experience

- [ ] Daily streaks and personal rarity highlights
- [ ] Share-card image generation
- [ ] Notifications for the UTC reset and finalisation
- [ ] Installable PWA and offline shell for the dashboard
- [ ] Accessibility audit (live regions, focus management, timer announcements, contrast)

### Explicit non-goals

- No additional game categories: the product is fixed at three esports games plus football.
- No replay of a completed daily challenge: one scored attempt per challenge per UTC day.
- No client-trusted timing or client-side answer keys.
- No fuzzy or model-generated answer acceptance; aliases are curated.

---

## Operational checklist

- [ ] Set a strong `SESSION_SECRET`; never use the development fallback in production.
- [ ] Point `DATABASE_URL` at a backed-up database and run `prisma migrate deploy`.
- [ ] Keep hosts on NTP; all timing derives from the server clock.
- [ ] Run `npm run finalize` after 00:00 UTC, or rely on the lazy/rollover finalisation path.
- [ ] Grant `ADMIN` roles only through `npm run admin -- grant <handle> --by <admin>`; every grant, revoke and scoring view is appended to `AuditLog`.
- [ ] Confirm `minFinalSample` is appropriate for expected traffic; below it, priors are used.
- [ ] Review priors and current-season answer registries at the start of each season.
- [ ] Run `npm run typecheck`, `npm test` and `npm run build` before deploying.
