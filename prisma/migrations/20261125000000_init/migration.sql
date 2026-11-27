-- CreateTable
CREATE TABLE "Player" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handle" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DailyChallenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "gameId" TEXT NOT NULL,
    "challengeDate" DATETIME NOT NULL,
    "questionCount" INTEGER NOT NULL DEFAULT 7,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "seed" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizedAt" DATETIME
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "challengeId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "era" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM',
    CONSTRAINT "Question_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "DailyChallenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AcceptedAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "canonicalLabel" TEXT NOT NULL,
    "normalizedKey" TEXT NOT NULL,
    "priorShare" REAL NOT NULL,
    CONSTRAINT "AcceptedAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AnswerAlias" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "acceptedAnswerId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "normalizedKey" TEXT NOT NULL,
    CONSTRAINT "AnswerAlias_acceptedAnswerId_fkey" FOREIGN KEY ("acceptedAnswerId") REFERENCES "AcceptedAnswer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChallengeSubmission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "playerId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "provisionalScore" INTEGER NOT NULL DEFAULT 0,
    "finalScore" INTEGER,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "currentQuestionIndex" INTEGER NOT NULL DEFAULT 0,
    "questionStartedAt" DATETIME,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "scoringVersion" TEXT NOT NULL DEFAULT 'rarity-v1',
    CONSTRAINT "ChallengeSubmission_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChallengeSubmission_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "DailyChallenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SubmissionAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "submissionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "rawAnswer" TEXT NOT NULL,
    "normalizedAnswer" TEXT,
    "acceptedAnswerId" TEXT,
    "isCorrect" BOOLEAN NOT NULL,
    "timedOut" BOOLEAN NOT NULL DEFAULT false,
    "elapsedMs" INTEGER NOT NULL,
    "provisionalPoints" INTEGER NOT NULL,
    "provisionalPopularityPct" REAL NOT NULL,
    "finalPoints" INTEGER,
    "finalPopularityPct" REAL,
    "popularityCount" INTEGER,
    "answeredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubmissionAnswer_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "ChallengeSubmission" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SubmissionAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SubmissionAnswer_acceptedAnswerId_fkey" FOREIGN KEY ("acceptedAnswerId") REFERENCES "AcceptedAnswer" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuestionScoringSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "totalValid" INTEGER NOT NULL,
    "distribution" TEXT NOT NULL,
    "scoringVersion" TEXT NOT NULL,
    "finalizedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuestionScoringSnapshot_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Player_handle_key" ON "Player"("handle");

-- CreateIndex
CREATE INDEX "DailyChallenge_challengeDate_idx" ON "DailyChallenge"("challengeDate");

-- CreateIndex
CREATE INDEX "DailyChallenge_status_challengeDate_idx" ON "DailyChallenge"("status", "challengeDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyChallenge_gameId_challengeDate_key" ON "DailyChallenge"("gameId", "challengeDate");

-- CreateIndex
CREATE UNIQUE INDEX "Question_challengeId_order_key" ON "Question"("challengeId", "order");

-- CreateIndex
CREATE INDEX "AcceptedAnswer_questionId_idx" ON "AcceptedAnswer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "AcceptedAnswer_questionId_normalizedKey_key" ON "AcceptedAnswer"("questionId", "normalizedKey");

-- CreateIndex
CREATE INDEX "AnswerAlias_normalizedKey_idx" ON "AnswerAlias"("normalizedKey");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerAlias_acceptedAnswerId_normalizedKey_key" ON "AnswerAlias"("acceptedAnswerId", "normalizedKey");

-- CreateIndex
CREATE INDEX "ChallengeSubmission_challengeId_status_provisionalScore_idx" ON "ChallengeSubmission"("challengeId", "status", "provisionalScore");

-- CreateIndex
CREATE INDEX "ChallengeSubmission_challengeId_status_finalScore_idx" ON "ChallengeSubmission"("challengeId", "status", "finalScore");

-- CreateIndex
CREATE INDEX "ChallengeSubmission_playerId_status_idx" ON "ChallengeSubmission"("playerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChallengeSubmission_playerId_challengeId_key" ON "ChallengeSubmission"("playerId", "challengeId");

-- CreateIndex
CREATE INDEX "SubmissionAnswer_submissionId_idx" ON "SubmissionAnswer"("submissionId");

-- CreateIndex
CREATE INDEX "SubmissionAnswer_questionId_isCorrect_idx" ON "SubmissionAnswer"("questionId", "isCorrect");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionAnswer_submissionId_questionId_key" ON "SubmissionAnswer"("submissionId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionScoringSnapshot_questionId_key" ON "QuestionScoringSnapshot"("questionId");

-- CreateIndex
CREATE INDEX "QuestionScoringSnapshot_source_idx" ON "QuestionScoringSnapshot"("source");

